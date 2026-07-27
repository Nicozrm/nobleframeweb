/* ============================================================================
   Virtual filesystem

   One tree, shared live by Files, Terminal, Notes, Search and Quick Look. Any
   mutation notifies every subscriber and persists, so creating a file in the
   terminal makes it appear in the Files window in the same frame.

   Paths are arrays of segments (['Documents', 'notes.txt']) internally and
   POSIX-ish strings at the edges, because that is what a terminal wants.
   ========================================================================== */

import { emitter } from './dom.js';
import { vault } from './store.js';

const bus = emitter();

const now = () => Date.now();
const dir = (children = {}) => ({ kind: 'dir', children, created: now(), modified: now() });
const file = (body = '', extra = {}) => ({ kind: 'file', body, created: now(), modified: now(), ...extra });

/* The starting disk. Deliberately small but not empty — an OS with nothing in
   it feels like a demo; an OS with a few real documents feels used. */
function seed() {
  return dir({
    Documents: dir({
      'welcome.md': file(
        `# Welcome to Omega OS\n\n` +
        `This is a desktop environment that runs entirely in your browser —\n` +
        `no server, no account, no network round-trips. Everything you see is\n` +
        `drawn from scratch: the icons, the sounds, the window physics.\n\n` +
        `## Try this\n\n` +
        `- **⌘Space** opens search. Type an app name, a sum ("18*7.5"), or a\n` +
        `  conversion ("40 c to f").\n` +
        `- **F3** shows every open window at once. Drag one onto another space.\n` +
        `- **F4** opens the app grid.\n` +
        `- Drag a window to a screen edge to tile it.\n` +
        `- **Space** on a selected file previews it without opening an app.\n` +
        `- Right-click almost anything.\n\n` +
        `Your files, notes and preferences are stored locally in this browser.\n`
      ),
      'shortcuts.txt': file(
        `KEYBOARD\n` +
        `========\n\n` +
        `⌘Space      Search\n` +
        `⌘Tab        Switch app\n` +
        `⌘\`          Cycle windows of the app\n` +
        `⌘W / ⌘Q     Close window / quit app\n` +
        `⌘M          Minimise\n` +
        `⌘H          Hide app\n` +
        `⌘,          Settings\n` +
        `⌃↑ or F3    Overview\n` +
        `F4          App grid\n` +
        `⌘⌃F         Full screen\n` +
        `⌘⇧3         Screenshot\n` +
        `⌘⌃Q         Lock\n` +
        `⌥ + drag    Duplicate a file\n`
      ),
      Projects: dir({
        'atelier.md': file('# Atelier\n\nNotes for the studio build.\n\n- [ ] Sequencer patterns\n- [x] Window physics\n- [ ] Export stems\n'),
      }),
    }),
    Pictures: dir({}),
    Music: dir({}),
    Downloads: dir({}),
    Desktop: dir({
      'read me.txt': file('Files on the Desktop show up on the desktop.\n\nDrag them around. Double-click to open.\n'),
    }),
  });
}

let tree = vault.get('fs', null) || seed();

/* ---------------------------------------------------------------------------
   Path helpers
   -------------------------------------------------------------------------*/
export const toParts = (p) => (Array.isArray(p) ? p.slice() : String(p).split('/')).filter(Boolean);
export const toPath = (parts) => '/' + toParts(parts).join('/');
export const basename = (p) => toParts(p).pop() || '/';
export const dirname = (p) => toParts(p).slice(0, -1);
export const extname = (name) => {
  const i = String(name).lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

/** Resolve a path to its node, or null. */
export function resolve(p) {
  let node = tree;
  for (const seg of toParts(p)) {
    if (!node || node.kind !== 'dir') return null;
    node = node.children[seg];
  }
  return node || null;
}

export const exists = (p) => resolve(p) != null;
export const isDir = (p) => resolve(p)?.kind === 'dir';

/** Directory listing, sorted folders-first then case-insensitively by name. */
export function list(p = []) {
  const node = resolve(p);
  if (!node || node.kind !== 'dir') return [];
  return Object.entries(node.children)
    .map(([name, n]) => ({
      name,
      kind: n.kind,
      node: n,
      path: [...toParts(p), name],
      size: n.kind === 'file' ? (n.body || '').length : Object.keys(n.children).length,
      modified: n.modified || n.created || 0,
    }))
    .sort((a, b) => (a.kind === b.kind
      ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      : a.kind === 'dir' ? -1 : 1));
}

function commit() {
  vault.set('fs', tree);
  bus.emit('change', tree);
}

/** Mutate the parent directory of `p` in place, then persist + notify. */
function withParent(p, fn) {
  const parts = toParts(p);
  const parent = resolve(parts.slice(0, -1));
  if (!parent || parent.kind !== 'dir') return false;
  const result = fn(parent, parts[parts.length - 1]);
  if (result !== false) {
    parent.modified = now();
    commit();
  }
  return result;
}

/** Pick a non-colliding name: "note.txt" → "note 2.txt". */
export function uniqueName(parentPath, desired) {
  const parent = resolve(parentPath);
  if (!parent || parent.kind !== 'dir') return desired;
  if (!parent.children[desired]) return desired;
  const dot = desired.lastIndexOf('.');
  const stem = dot > 0 ? desired.slice(0, dot) : desired;
  const ext = dot > 0 ? desired.slice(dot) : '';
  let i = 2;
  while (parent.children[`${stem} ${i}${ext}`]) i++;
  return `${stem} ${i}${ext}`;
}

/* ---------------------------------------------------------------------------
   Mutations
   -------------------------------------------------------------------------*/
export function writeFile(p, body) {
  return withParent(p, (parent, name) => {
    const existing = parent.children[name];
    if (existing && existing.kind === 'dir') return false;
    if (existing) { existing.body = body; existing.modified = now(); }
    else parent.children[name] = file(body);
    return true;
  });
}

export function readFile(p) {
  const node = resolve(p);
  return node && node.kind === 'file' ? node.body ?? '' : null;
}

export function mkdir(p) {
  return withParent(p, (parent, name) => {
    if (parent.children[name]) return false;
    parent.children[name] = dir();
    return true;
  });
}

export function remove(p) {
  return withParent(p, (parent, name) => {
    if (!parent.children[name]) return false;
    delete parent.children[name];
    return true;
  });
}

export function rename(p, nextName) {
  return withParent(p, (parent, name) => {
    const node = parent.children[name];
    if (!node || !nextName || nextName === name) return false;
    if (parent.children[nextName]) return false;
    delete parent.children[name];
    node.modified = now();
    parent.children[nextName] = node;
    return true;
  });
}

/** Move (or copy, with `{ copy: true }`) a node to a destination directory. */
export function move(from, toDir, { copy = false } = {}) {
  const src = resolve(from);
  const dest = resolve(toDir);
  if (!src || !dest || dest.kind !== 'dir') return false;

  const fromParts = toParts(from);
  const toParts_ = toParts(toDir);
  // Refuse to move a directory into itself or its own descendant.
  if (src.kind === 'dir' && toParts_.slice(0, fromParts.length).join('/') === fromParts.join('/')) return false;

  const name = uniqueName(toParts_, fromParts[fromParts.length - 1]);
  dest.children[name] = copy ? structuredClone(src) : src;
  dest.children[name].modified = now();
  if (!copy) {
    const parent = resolve(fromParts.slice(0, -1));
    if (parent) delete parent.children[fromParts[fromParts.length - 1]];
  }
  commit();
  return [...toParts_, name];
}

/** Depth-first walk yielding every file with its full path. */
export function walk(startPath = [], { filesOnly = true } = {}) {
  const out = [];
  const rec = (node, prefix) => {
    if (!node || node.kind !== 'dir') return;
    for (const [name, child] of Object.entries(node.children)) {
      const path = [...prefix, name];
      if (child.kind === 'dir') {
        if (!filesOnly) out.push({ name, path, kind: 'dir', node: child });
        rec(child, path);
      } else {
        out.push({ name, path, kind: 'file', node: child });
      }
    }
  };
  rec(resolve(startPath), toParts(startPath));
  return out;
}

/** Total bytes, used by the Files status bar and Settings → Storage. */
export function totalSize() {
  return walk([]).reduce((n, f) => n + (f.node.body || '').length * 2, 0);
}

export function resetDisk() {
  tree = seed();
  commit();
}

export const onChange = (fn) => bus.on('change', fn);
export const getTree = () => tree;

/** Recognised text-ish types get opened in Notes and previewed inline. */
export const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'js', 'json', 'css', 'html', 'csv', 'log', 'omega', 'sh', 'yml', 'yaml']);
export const isText = (name) => TEXT_EXT.has(extname(name));

export const fs = {
  resolve, exists, isDir, list, readFile, writeFile, mkdir, remove, rename,
  move, walk, uniqueName, onChange, getTree, totalSize, resetDisk,
  toParts, toPath, basename, dirname, extname, isText,
};
