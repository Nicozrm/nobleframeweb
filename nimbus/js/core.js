/* ============================================================================
   NIMBUS — core

   The small pieces everything else is built on: DOM construction, an event
   bus, persisted preferences, an in-memory file system and the icon set.
   No dependencies, no build step.
   ========================================================================== */

/* ---------------------------------------------------------------------------
   DOM
   -------------------------------------------------------------------------*/

/**
 * Build an element from an emmet-ish tag string.
 *
 *   h('div.card.wide#main', { onclick: f }, child, 'text')
 *
 * Attributes: `style` and `dataset` take objects, `on*` take listeners,
 * everything else is set as an attribute unless it is a known property.
 */
export function h(spec, props, ...children) {
  const [head, ...classes] = String(spec).split('.');
  const [tag, id] = head.split('#');
  const el = document.createElement(tag || 'div');

  if (id) el.id = id;
  for (const c of classes) {
    // A class may itself carry the id, as in 'div.card#main'.
    const [name, cid] = c.split('#');
    if (name) el.classList.add(name);
    if (cid) el.id = cid;
  }

  if (props && (props.nodeType || Array.isArray(props) || typeof props === 'string')) {
    children.unshift(props);
    props = null;
  }

  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }

  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

/** Replace an element's contents. */
export function fill(el, ...children) {
  el.textContent = '';
  append(el, children);
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Add a listener and return a function that removes it. */
export function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

let seq = 0;
export const uid = (p = 'id') => `${p}-${++seq}-${Math.random().toString(36).slice(2, 7)}`;

/** Coalesce repeated calls into one per animation frame. */
export function raf(fn) {
  let queued = false;
  let lastArgs;
  return (...args) => {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fn(...lastArgs); });
  };
}

/**
 * Pointer drag with capture, so the gesture survives the pointer leaving the
 * element — the single most common bug in hand-rolled drag code.
 */
export function drag(e, { onMove, onEnd, cursor }) {
  e.preventDefault();
  const target = e.currentTarget || e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not capturable */ }

  const start = { x: e.clientX, y: e.clientY };
  const prevCursor = document.body.style.cursor;
  if (cursor) document.body.style.cursor = cursor;
  document.body.classList.add('dragging');

  const move = (ev) => onMove?.(ev.clientX - start.x, ev.clientY - start.y, ev);
  const end = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    document.body.style.cursor = prevCursor;
    document.body.classList.remove('dragging');
    onEnd?.(ev.clientX - start.x, ev.clientY - start.y, ev);
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/* ---------------------------------------------------------------------------
   Event bus
   -------------------------------------------------------------------------*/

const listeners = new Map();

export const bus = {
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type)?.delete(fn);
  },
  emit(type, detail) {
    for (const fn of listeners.get(type) || []) {
      try { fn(detail); } catch (err) { console.error(`[bus:${type}]`, err); }
    }
  },
};

/* ---------------------------------------------------------------------------
   Preferences

   Persisted to localStorage, which can throw in private browsing or when the
   quota is full. Every access is guarded: a system that will not boot because
   it could not save a colour preference is a broken system.
   -------------------------------------------------------------------------*/

const STORE_KEY = 'nimbus:prefs';

const DEFAULTS = {
  theme: 'system',          // system | light | dark
  accent: '0,120,212',
  wallpaper: 0,
  transparency: true,
  taskbarAlign: 'center',   // center | left
  animations: true,
  firstRun: true,
  wallpaperFit: 'fill',
  sounds: true,
  showDesktopIcons: true,
  iconSize: 'medium',
};

function readStore() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

let state = readStore();

export const prefs = {
  get: (k) => state[k],
  all: () => ({ ...state }),
  set(k, v) {
    if (state[k] === v) return;
    state[k] = v;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* full or blocked */ }
    bus.emit('pref:' + k, v);
    bus.emit('pref', { key: k, value: v });
  },
  toggle(k) { this.set(k, !state[k]); },
  reset() {
    state = { ...DEFAULTS };
    try { localStorage.removeItem(STORE_KEY); } catch { /* blocked */ }
    bus.emit('pref', { key: '*', value: null });
  },
};

/** Push the appearance preferences onto the document. */
export function applyChrome() {
  const root = document.documentElement;
  const theme = prefs.get('theme');
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.dataset.theme = theme;

  root.style.setProperty('--accent-rgb', prefs.get('accent'));
  root.dataset.transparency = prefs.get('transparency') ? 'on' : 'off';
  root.dataset.animations = prefs.get('animations') ? 'on' : 'off';

  // Keep the browser UI in step with the desktop.
  const dark = theme === 'dark'
    || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#202020' : '#f3f3f3');
}

/* ---------------------------------------------------------------------------
   File system

   A tree in memory, mirrored to localStorage. Enough of one for Explorer,
   Notepad and the Terminal to be telling the truth to each other.
   -------------------------------------------------------------------------*/

const FS_KEY = 'nimbus:fs';

const dir = (children = {}) => ({ kind: 'dir', children, modified: Date.now() });
const file = (body = '') => ({ kind: 'file', body, modified: Date.now() });

function seedTree() {
  return dir({
    Desktop: dir({
      'Welcome.txt': file(
        'Welcome to Nimbus.\r\n\r\n' +
        'This is a desktop environment that runs entirely in your browser.\r\n' +
        'There is no server and no account. Everything you create here is\r\n' +
        'stored on this device and nowhere else.\r\n\r\n' +
        'Try: the Start button, Win to open it from the keyboard, Win+D to\r\n' +
        'show the desktop, and dragging a window to a screen edge to snap it.\r\n'
      ),
    }),
    Documents: dir({
      'Notes.txt': file('Ideas\r\n=====\r\n\r\n- Snap layouts are the good part\r\n- Keep the taskbar centred\r\n'),
      Projects: dir({
        'readme.md': file('# Projects\n\nNothing here yet.\n'),
      }),
    }),
    Downloads: dir({}),
    Pictures: dir({}),
    Music: dir({}),
    Videos: dir({}),
  });
}

function loadTree() {
  try {
    const raw = localStorage.getItem(FS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through to a fresh tree */ }
  return seedTree();
}

let tree = loadTree();

const persist = raf(() => {
  try { localStorage.setItem(FS_KEY, JSON.stringify(tree)); } catch { /* full or blocked */ }
});

export const fs = {
  /** 'Documents/Projects' → ['Documents', 'Projects'] */
  parts: (path) => String(path || '').split('/').filter(Boolean),
  join: (parts) => parts.filter(Boolean).join('/'),
  basename: (path) => fs.parts(path).pop() || '',
  dirname: (path) => fs.join(fs.parts(path).slice(0, -1)),
  extname: (name) => {
    const i = String(name).lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  },

  resolve(path) {
    let node = tree;
    for (const p of fs.parts(path)) {
      if (node?.kind !== 'dir') return null;
      node = node.children[p];
    }
    return node || null;
  },

  /** Directory entries, folders first then names, both case-insensitive. */
  list(path) {
    const node = fs.resolve(path);
    if (node?.kind !== 'dir') return [];
    return Object.entries(node.children)
      .map(([name, n]) => ({
        name,
        kind: n.kind,
        modified: n.modified,
        size: n.kind === 'file' ? (n.body?.length || 0) : null,
        path: fs.join([...fs.parts(path), name]),
      }))
      .sort((a, b) => (a.kind === b.kind
        ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        : a.kind === 'dir' ? -1 : 1));
  },

  read(path) {
    const node = fs.resolve(path);
    return node?.kind === 'file' ? node.body : null;
  },

  write(path, body) {
    const parts = fs.parts(path);
    const name = parts.pop();
    const parent = fs.resolve(fs.join(parts));
    if (parent?.kind !== 'dir' || !name) return false;
    const existing = parent.children[name];
    parent.children[name] = existing?.kind === 'file'
      ? { ...existing, body, modified: Date.now() }
      : file(body);
    persist();
    bus.emit('fs:change', { path });
    return true;
  },

  mkdir(path) {
    const parts = fs.parts(path);
    const name = parts.pop();
    const parent = fs.resolve(fs.join(parts));
    if (parent?.kind !== 'dir' || !name || parent.children[name]) return false;
    parent.children[name] = dir();
    persist();
    bus.emit('fs:change', { path });
    return true;
  },

  remove(path) {
    const parts = fs.parts(path);
    const name = parts.pop();
    const parent = fs.resolve(fs.join(parts));
    if (parent?.kind !== 'dir' || !parent.children[name]) return false;
    delete parent.children[name];
    persist();
    bus.emit('fs:change', { path: fs.join(parts) });
    return true;
  },

  rename(path, next) {
    const parts = fs.parts(path);
    const name = parts.pop();
    const parent = fs.resolve(fs.join(parts));
    if (parent?.kind !== 'dir' || !parent.children[name]) return false;
    if (next === name) return true;
    if (parent.children[next]) return false;
    parent.children[next] = parent.children[name];
    delete parent.children[name];
    persist();
    bus.emit('fs:change', { path: fs.join(parts) });
    return true;
  },

  /** 'note.txt' in a folder that already has one → 'note (2).txt' */
  uniqueName(path, wanted) {
    const node = fs.resolve(path);
    if (node?.kind !== 'dir' || !node.children[wanted]) return wanted;
    const dot = wanted.lastIndexOf('.');
    const stem = dot > 0 ? wanted.slice(0, dot) : wanted;
    const ext = dot > 0 ? wanted.slice(dot) : '';
    for (let i = 2; ; i++) {
      const candidate = `${stem} (${i})${ext}`;
      if (!node.children[candidate]) return candidate;
    }
  },

  /** Depth-first name search, for the taskbar search box. */
  search(query, path = '', out = [], depth = 0) {
    if (depth > 6 || out.length >= 40) return out;
    const q = query.toLowerCase();
    for (const item of fs.list(path)) {
      if (item.name.toLowerCase().includes(q)) out.push(item);
      if (item.kind === 'dir') fs.search(query, item.path, out, depth + 1);
    }
    return out;
  },

  reset() {
    tree = seedTree();
    persist();
    bus.emit('fs:change', { path: '' });
  },
};

/* ---------------------------------------------------------------------------
   Icons

   Drawn as SVG paths on a 24-unit grid, in the Fluent line style: 1.5px
   strokes, round caps, no fills except where a shape reads better solid.
   -------------------------------------------------------------------------*/

const PATHS = {
  start: 'M3 5.5 10.2 4.6v6.6H3zM11.6 4.4 21 3.2v7.9h-9.4zM3 12.8h7.2v6.6L3 18.5zM11.6 12.8H21v7.9l-9.4-1.2z',
  search: 'M10.5 4a6.5 6.5 0 1 0 4.1 11.6l4.4 4.4M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z',
  taskview: 'M3 6a2 2 0 0 1 2-2h5v16H5a2 2 0 0 1-2-2zM14 4h5a2 2 0 0 1 2 2v5h-7zM14 13h7v5a2 2 0 0 1-2 2h-5z',
  widgets: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  folder: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.1c.6 0 1.2.25 1.7.7l1 1a1 1 0 0 0 .7.3h6.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z',
  file: 'M6 3.5h7l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1zM13 3.5V8a1 1 0 0 0 1 1h4',
  terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 9.5l3 2.5-3 2.5M12.5 15h4',
  calc: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 7h8M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01',
  settings: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 15a1.6 1.6 0 0 0 .32 1.77l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-.97 1.47V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.77.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-.97H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.32-1.77l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 .97-1.47V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47.97H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.47.97z',
  notepad: 'M6 3.5h12a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM8.5 8h7M8.5 12h7M8.5 16h4',
  photos: 'M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM8.5 11a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zM3.5 16l4.7-4.2a1.5 1.5 0 0 1 2 0l3.4 3.1M13 15.5l2.6-2.4a1.5 1.5 0 0 1 2 0l2.9 2.6',
  browser: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.2V12l3.2 2',
  weather: 'M7.5 18.5h9.2a3.8 3.8 0 0 0 .3-7.6 5.3 5.3 0 0 0-10.2-1.2A3.9 3.9 0 0 0 7.5 18.5z',
  close: 'M5 5l14 14M19 5L5 19',
  minimise: 'M5 12h14',
  maximise: 'M5.5 5.5h13v13h-13z',
  restore: 'M8 8V6.5h10V17h-1.5M5.5 8.5h11v10h-11z',
  chevronDown: 'M5 9l7 7 7-7',
  chevronUp: 'M5 15l7-7 7 7',
  chevronRight: 'M9 5l7 7-7 7',
  chevronLeft: 'M15 5l-7 7 7 7',
  arrowUp: 'M12 20V4M5 11l7-7 7 7',
  wifi: 'M2.5 8.8a15 15 0 0 1 19 0M5.8 12.4a10 10 0 0 1 12.4 0M9.1 16a5 5 0 0 1 5.8 0M12 19.6h.01',
  bluetooth: 'M7.5 7.5l9 9-4.5 4v-17l4.5 4-9 9',
  volume: 'M11 5.5 6.5 9H3.5v6h3l4.5 3.5zM15 9.5a3.5 3.5 0 0 1 0 5M17.8 6.8a7.5 7.5 0 0 1 0 10.4',
  battery: 'M3 8.5h14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zM20.5 11v2',
  bell: 'M12 3.5a5.5 5.5 0 0 1 5.5 5.5v4l1.5 3H5l1.5-3V9A5.5 5.5 0 0 1 12 3.5zM9.8 19.5a2.4 2.4 0 0 0 4.4 0',
  power: 'M12 3.5v8M17.7 6.8a8 8 0 1 1-11.4 0',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7M6.5 6.5l.8 12.2a1 1 0 0 0 1 .8h7.4a1 1 0 0 0 1-.8l.8-12.2M10 10v6M14 10v6',
  moon: 'M20.5 13.4A8.5 8.5 0 1 1 10.6 3.5a6.8 6.8 0 0 0 9.9 9.9z',
  sun: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2v2.2M12 19.8V22M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2 12h2.2M19.8 12H22M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6',
  copy: 'M9 9V5.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3.5M5 9h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3.5V9h-5.5',
  grid: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z',
  list: 'M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01',
  pin: 'M9 3.5h6l-.6 5.2 3.1 3.1v1.7H6.5v-1.7l3.1-3.1zM12 13.5V21',
  brightness: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M5 5l1.5 1.5M17.5 17.5L19 19M3 12h2M19 12h2M5 19l1.5-1.5M17.5 6.5L19 5',
  airplane: 'M10.5 3.8a1.5 1.5 0 0 1 3 0V9l7 4v2l-7-2v4l2.5 2v1.5L12 19.6l-4 .9V19l2.5-2v-4l-7 2v-2l7-4z',
  cast: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H16M3 12a7 7 0 0 1 7 7M3 16a3 3 0 0 1 3 3M3.5 19.5h.01',
  nightlight: 'M17 12a5 5 0 1 1-5-5M15 3.5v4M13 5.5h4M19.5 9.5v3M18 11h3',
  edit: 'M5 19h2.5l9.4-9.4a1.8 1.8 0 0 0 0-2.5l-1-1a1.8 1.8 0 0 0-2.5 0L4 15.5V19zM13 6.5l3.5 3.5',
  check: 'M5 12.5l4.5 4.5L19 7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.6h.01',
  monitor: 'M3.5 5h17a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 20.5h7M12 16.5v4',
  palette: 'M12 21a9 9 0 1 1 0-18c4.7 0 8.5 3.3 8.5 7.3 0 2-1.7 3.7-3.8 3.7h-2a2 2 0 0 0-1.4 3.4c.4.4.6.9.6 1.4 0 1.2-1 2.2-1.9 2.2zM7.5 11.5h.01M10 7.6h.01M14.5 7.6h.01',
  shield: 'M12 3.2 5 6v5.5c0 4.2 2.9 7.6 7 9.3 4.1-1.7 7-5.1 7-9.3V6z',
  apps: 'M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01',

  /* Command-bar and context-menu verbs. The Windows 11 context menu leads with
     a row of these instead of labels, so they have to read at 16px. */
  cut: 'M7.5 4.5 15 15M16.5 4.5 9 15M7 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM17 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  paste: 'M9 4.5h6v2H9zM7 5.5H5.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-13a1 1 0 0 0-1-1H17M8.5 12h7M8.5 16h4',
  rename: 'M4 19h3l10-10a1.9 1.9 0 0 0 0-2.7l-.8-.8a1.9 1.9 0 0 0-2.7 0L4 15.5zM13.5 6.5l3.5 3.5M14 20h6',
  share: 'M8.5 13.5 15 9.8M8.5 10.5 15 14.2M17.5 8.8a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8zM6.5 14.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8zM17.5 20a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z',
  sort: 'M4 6.5h11M4 12h8M4 17.5h5M17 8.5V19M14 16l3 3 3-3',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  undo: 'M4 9h9.5a4.5 4.5 0 1 1 0 9H8M4 9l4-4M4 9l4 4',
  desktopAdd: 'M3.5 5.5h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM19 8v8M15.5 12h7',
  eye: 'M12 5.5c4.5 0 8 4 9 6.5-1 2.5-4.5 6.5-9 6.5S4 14.5 3 12c1-2.5 4.5-6.5 9-6.5zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  news: 'M4 5.5h13a1 1 0 0 1 1 1v11a2 2 0 0 0 2 2H5a1 1 0 0 1-1-1zM7 9h7M7 12.5h7M7 16h4',
  tips: 'M12 3.5a5.5 5.5 0 0 1 3.3 9.9c-.5.4-.8 1-.8 1.6v.5h-5v-.5c0-.6-.3-1.2-.8-1.6A5.5 5.5 0 0 1 12 3.5zM10 18.5h4M10.8 21h2.4',
  stocks: 'M4 19.5h16M5.5 16V9M10 16V5.5M14.5 16v-5M19 16V7',
};

/**
 * An icon.
 * @param {string} name  key in PATHS
 * @param {number} size  px
 */
export function icon(name, size = 16, { weight = 1.5, fill = 'none' } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name] || PATHS.file);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', weight);
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('fill', fill);
  svg.appendChild(path);
  return svg;
}

/* App tiles are a rounded square in the app's own colour with its glyph on
   top — recognisable at 24px on a taskbar and at 48px in the Start menu. */
export function appTile(app, size = 32) {
  const box = h('span.app-tile', {
    style: {
      width: size + 'px',
      height: size + 'px',
      background: app.colour || 'linear-gradient(160deg,#4a86d8,#2f5fa8)',
      borderRadius: Math.round(size * 0.22) + 'px',
    },
  }, icon(app.icon, Math.round(size * 0.58), { weight: 1.7 }));
  return box;
}

/** Pick an icon for a file by extension. */
export function fileIcon(name, kind, size = 32) {
  if (kind === 'dir') return icon('folder', size, { weight: 1.4 });
  const ext = fs.extname(name);
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return icon('photos', size, { weight: 1.4 });
  if (['txt', 'md', 'log'].includes(ext)) return icon('notepad', size, { weight: 1.4 });
  return icon('file', size, { weight: 1.4 });
}

/* ---------------------------------------------------------------------------
   Formatting
   -------------------------------------------------------------------------*/

export function formatSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

export function formatDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString(undefined, {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}
