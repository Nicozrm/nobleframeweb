/* ============================================================================
   Files — the document browser

   Sidebar, back/forward history, icon and list views, in-place rename,
   rubber-band selection, drag-and-drop between windows, and Quick Look.
   ========================================================================== */

import { h, fill, on, drag, fmtBytes, clamp } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { vault } from '../core/store.js';
import { glyph, fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { contextMenu } from '../shell/menus.js';
import { quickLook, promptSheet, confirmSheet } from '../shell/dialogs.js';

const PLACES = [
  { name: 'Documents', path: ['Documents'], icon: 'file' },
  { name: 'Desktop', path: ['Desktop'], icon: 'display' },
  { name: 'Downloads', path: ['Downloads'], icon: 'download' },
  { name: 'Pictures', path: ['Pictures'], icon: 'image' },
  { name: 'Music', path: ['Music'], icon: 'music' },
];

export function launch(win) {
  const state = {
    path: fs.toParts(win.arg || 'Documents'),
    history: [],
    future: [],
    view: vault.get('files-view', 'icon'),
    selection: new Set(),
    query: '',
    renaming: null,
  };
  if (!fs.exists(state.path)) state.path = ['Documents'];

  /* --- chrome ---------------------------------------------------------- */
  const backBtn = h('button.tb-btn', { 'aria-label': 'Back', onclick: () => back() }, glyph('chevronL', 16));
  const fwdBtn = h('button.tb-btn', { 'aria-label': 'Forward', onclick: () => forward() }, glyph('chevronR', 16));
  const upBtn = h('button.tb-btn', { 'aria-label': 'Enclosing folder', onclick: () => go(state.path.slice(0, -1)) }, glyph('arrowU', 16));

  const viewSeg = h('div.seg',
    h('button', { onclick: () => setView('icon') }, glyph('grid', 13), 'Icons'),
    h('button', { onclick: () => setView('list') }, glyph('list', 13), 'List'),
  );

  const searchInput = h('input.field', {
    placeholder: 'Search',
    style: { width: '150px' },
    oninput: (e) => { state.query = e.target.value; paint(); },
  });

  fill(win.toolbarEl,
    backBtn, fwdBtn, upBtn,
    h('div.tb-sep'),
    h('button.tb-btn', { 'aria-label': 'New folder', title: 'New folder', onclick: () => newFolder() }, glyph('plus', 16)),
    h('button.tb-btn', {
      'aria-label': 'Move to Trash', title: 'Move to Trash',
      onclick: () => trashSelection(),
    }, glyph('trash', 16)),
    h('div.tb-spacer'),
    viewSeg,
    h('div.searchfield', { style: { marginLeft: '8px' } },
      searchInput, h('span.sf-ico', glyph('search', 13))),
  );

  const sidebar = h('aside.sidebar');
  const grid = h('div.fx-grid.scroll', { tabindex: 0 });
  const status = h('div.fx-status');
  const main = h('div.fx-main', grid, status);

  fill(win.bodyEl, sidebar, main);

  /* --- navigation ------------------------------------------------------ */
  function go(next, { record = true } = {}) {
    const target = fs.toParts(next);
    if (!fs.isDir(target) && target.length) return;
    if (record) { state.history.push(state.path); state.future.length = 0; }
    state.path = target;
    state.selection.clear();
    state.query = '';
    searchInput.value = '';
    paint();
  }
  function back() {
    if (!state.history.length) return;
    state.future.push(state.path);
    state.path = state.history.pop();
    state.selection.clear();
    paint();
  }
  function forward() {
    if (!state.future.length) return;
    state.history.push(state.path);
    state.path = state.future.pop();
    state.selection.clear();
    paint();
  }
  function setView(v) {
    state.view = v;
    vault.set('files-view', v);
    paint();
  }

  win.api.setArg = (arg) => { if (arg) go(fs.toParts(arg)); };

  /* --- sidebar --------------------------------------------------------- */
  function paintSidebar() {
    const item = (label, path, icon) => h('button.sb-item' + (state.path.join('/') === path.join('/') ? '.on' : ''), {
      onclick: () => go(path),
      ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('drop'); },
      ondragleave: (e) => e.currentTarget.classList.remove('drop'),
      ondrop: (e) => { e.currentTarget.classList.remove('drop'); handleDrop(e, path); },
    },
      h('span.sb-ico', glyph(icon, 15)),
      h('span.sb-label', label),
    );

    fill(sidebar,
      h('div.sb-title', 'Favourites'),
      item('Home', [], 'home'),
      ...PLACES.filter((p) => fs.exists(p.path)).map((p) => item(p.name, p.path, p.icon)),
      fs.exists(['Trash']) ? h('div.sb-title', 'Locations') : null,
      fs.exists(['Trash']) ? item('Trash', ['Trash'], 'trash') : null,
    );
  }

  /* --- listing --------------------------------------------------------- */
  function entries() {
    let items = fs.list(state.path);
    if (state.query.trim()) {
      const q = state.query.trim().toLowerCase();
      items = fs.walk(state.path)
        .filter((f) => f.name.toLowerCase().includes(q))
        .map((f) => ({
          name: f.name, kind: f.kind, node: f.node, path: f.path,
          size: (f.node.body || '').length, modified: f.node.modified || 0,
        }));
    }
    return items;
  }

  function openEntry(item) {
    if (item.kind === 'dir') go(item.path);
    else bus.emit('open:file', { path: item.path });
  }

  function selectOnly(name) {
    state.selection.clear();
    state.selection.add(name);
    paint();
  }

  function selectedItems() {
    return entries().filter((i) => state.selection.has(i.name));
  }

  function beginRename(item) {
    state.renaming = item.name;
    paint();
  }

  async function commitRename(item, value) {
    state.renaming = null;
    const next = (value || '').trim();
    if (next && next !== item.name) {
      if (fs.exists([...item.path.slice(0, -1), next])) {
        bus.emit('notify', { title: 'Name already taken', body: `“${next}” already exists here.`, app: 'files' });
      } else {
        fs.rename(item.path, next);
        state.selection.delete(item.name);
        state.selection.add(next);
        play('click');
      }
    }
    paint();
  }

  async function newFolder() {
    const name = await promptSheet('New folder', { value: 'untitled folder', win });
    if (!name) return;
    fs.mkdir([...state.path, fs.uniqueName(state.path, name)]);
    play('click');
  }

  async function trashSelection() {
    const items = selectedItems();
    if (!items.length) return;
    if (state.path[0] === 'Trash') {
      const ok = await confirmSheet('Delete permanently?',
        `${items.length} item${items.length === 1 ? '' : 's'} will be removed for good.`,
        { danger: true, confirmLabel: 'Delete', win });
      if (!ok) return;
      items.forEach((i) => fs.remove(i.path));
    } else {
      if (!fs.exists(['Trash'])) fs.mkdir(['Trash']);
      items.forEach((i) => fs.move(i.path, ['Trash']));
    }
    state.selection.clear();
    play('trash');
  }

  function itemMenu(item) {
    return [
      { label: 'Open', action: () => openEntry(item) },
      { label: 'Quick Look', key: 'Space', action: () => quickLook(item.path) },
      '-',
      { label: 'Rename…', key: '↵', action: () => beginRename(item) },
      { label: 'Duplicate', action: () => { fs.move(item.path, state.path, { copy: true }); play('click'); } },
      { label: 'Copy Path', action: () => navigator.clipboard?.writeText(fs.toPath(item.path)).catch(() => {}) },
      '-',
      { label: state.path[0] === 'Trash' ? 'Delete Permanently' : 'Move to Trash', key: '⌘⌫', action: () => { selectOnly(item.name); trashSelection(); } },
    ];
  }

  const emptyMenu = () => [
    { label: 'New Folder', key: '⇧⌘N', action: newFolder },
    { label: 'New Note', action: async () => {
      const name = await promptSheet('New note', { value: 'untitled.md', win });
      if (!name) return;
      const full = [...state.path, fs.uniqueName(state.path, name)];
      fs.writeFile(full, '');
      bus.emit('open:file', { path: full });
    } },
    '-',
    { label: 'Show as Icons', checked: () => state.view === 'icon', action: () => setView('icon') },
    { label: 'Show as List', checked: () => state.view === 'list', action: () => setView('list') },
  ];

  /* --- rendering ------------------------------------------------------- */
  function tileFor(item) {
    const renaming = state.renaming === item.name;
    const nameNode = renaming
      ? h('input.fx-rename', {
          value: item.name,
          onblur: (e) => commitRename(item, e.target.value),
          onkeydown: (e) => {
            if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
            if (e.key === 'Escape') { state.renaming = null; paint(); }
            e.stopPropagation();
          },
        })
      : h('span.fx-name', item.name);

    const el = h('div.fx-item' + (state.selection.has(item.name) ? '.selected' : ''), {
      dataset: { name: item.name },
      draggable: !renaming,
      tabindex: 0,
      ondblclick: () => openEntry(item),
      onclick: (e) => {
        if (e.metaKey || e.ctrlKey) {
          state.selection.has(item.name) ? state.selection.delete(item.name) : state.selection.add(item.name);
          paint();
        } else if (e.shiftKey) {
          const list = entries().map((i) => i.name);
          const last = Array.from(state.selection).pop();
          const a = list.indexOf(last);
          const b = list.indexOf(item.name);
          if (a > -1) list.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((n) => state.selection.add(n));
          else state.selection.add(item.name);
          paint();
        } else selectOnly(item.name);
      },
      oncontextmenu: (e) => {
        if (!state.selection.has(item.name)) selectOnly(item.name);
        contextMenu(e, itemMenu(item));
      },
      ondragstart: (e) => {
        e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData('text/omega-path', JSON.stringify(
          state.selection.size > 1 ? selectedItems().map((i) => i.path) : [item.path]));
      },
      ondragover: item.kind === 'dir' ? (e) => { e.preventDefault(); el.classList.add('drop'); } : null,
      ondragleave: item.kind === 'dir' ? () => el.classList.remove('drop') : null,
      ondrop: item.kind === 'dir' ? (e) => { el.classList.remove('drop'); handleDrop(e, item.path); } : null,
    },
      h('span.fx-art', fileIcon(item.name, item.kind, state.view === 'icon' ? 54 : 18)),
      nameNode,
      state.view === 'list'
        ? [h('span.fx-col', item.kind === 'dir' ? '—' : fmtBytes(item.size * 2)),
           h('span.fx-col', item.modified ? new Date(item.modified).toLocaleDateString() : '—')]
        : null,
    );

    if (renaming) setTimeout(() => { nameNode.focus(); nameNode.select(); }, 0);
    return el;
  }

  function handleDrop(e, destPath) {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/omega-path');
    if (!raw) return;
    try {
      const paths = JSON.parse(raw);
      paths.forEach((p) => fs.move(p, destPath, { copy: e.altKey }));
      play('click');
    } catch { /* malformed payload — ignore */ }
  }

  function paint() {
    paintSidebar();

    viewSeg.children[0].classList.toggle('on', state.view === 'icon');
    viewSeg.children[1].classList.toggle('on', state.view === 'list');
    backBtn.disabled = !state.history.length;
    fwdBtn.disabled = !state.future.length;
    upBtn.disabled = !state.path.length;

    const items = entries();
    grid.className = 'fx-grid scroll ' + (state.view === 'list' ? 'as-list' : 'as-icons');

    const header = state.view === 'list'
      ? h('div.fx-head', h('span', 'Name'), h('span.fx-col', 'Size'), h('span.fx-col', 'Modified'))
      : null;

    fill(grid, header, ...(items.length
      ? items.map(tileFor)
      : [h('div.fx-empty', state.query ? 'No matches' : 'This folder is empty')]));

    const label = state.path.length ? state.path[state.path.length - 1] : 'Omega';
    win.setTitle(label);

    fill(status,
      h('span', items.length + ' item' + (items.length === 1 ? '' : 's')),
      state.selection.size ? h('span.dim', ' · ' + state.selection.size + ' selected') : null,
      h('span.spacer'),
      h('span.dim', fs.toPath(state.path)),
    );
  }

  /* --- desktop-style rubber band inside the grid ----------------------- */
  on(grid, 'pointerdown', (e) => {
    if (e.target.closest('.fx-item')) return;
    state.selection.clear();
    paint();
    const band = h('div#marquee', { style: { position: 'fixed' } });
    document.body.appendChild(band);
    const ox = e.clientX;
    const oy = e.clientY;
    drag(e, {
      onMove: (dx, dy) => {
        const x = Math.min(ox, ox + dx);
        const y = Math.min(oy, oy + dy);
        Object.assign(band.style, { left: x + 'px', top: y + 'px', width: Math.abs(dx) + 'px', height: Math.abs(dy) + 'px' });
        const box = { left: x, top: y, right: x + Math.abs(dx), bottom: y + Math.abs(dy) };
        state.selection.clear();
        grid.querySelectorAll('.fx-item').forEach((node) => {
          const r = node.getBoundingClientRect();
          const hit = !(r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom);
          node.classList.toggle('selected', hit);
          if (hit) state.selection.add(node.dataset.name);
        });
      },
      onEnd: () => { band.remove(); paint(); },
    });
  });

  on(grid, 'contextmenu', (e) => {
    if (e.target.closest('.fx-item')) return;
    contextMenu(e, emptyMenu());
  });

  on(grid, 'dragover', (e) => { e.preventDefault(); });
  on(grid, 'drop', (e) => handleDrop(e, state.path));

  /* --- keyboard -------------------------------------------------------- */
  on(win.el, 'keydown', (e) => {
    if (e.target.matches('input')) return;
    const items = entries();
    const names = items.map((i) => i.name);
    const current = Array.from(state.selection).pop();
    const idx = names.indexOf(current);

    if (e.key === ' ') {
      e.preventDefault();
      const item = items[idx];
      if (item) quickLook(item.path);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[idx];
      if (item) beginRename(item);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowDown') { e.preventDefault(); const it = items[idx]; if (it) openEntry(it); return; }
    if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowUp') { e.preventDefault(); go(state.path.slice(0, -1)); return; }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); trashSelection(); return; }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); newFolder(); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      names.forEach((n) => state.selection.add(n));
      paint();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const perRow = state.view === 'list' ? 1 : Math.max(1, Math.floor(grid.clientWidth / 108));
      const step = e.key === 'ArrowDown' ? perRow : e.key === 'ArrowUp' ? -perRow : e.key === 'ArrowRight' ? 1 : -1;
      const next = clamp(idx === -1 ? 0 : idx + step, 0, names.length - 1);
      if (names[next]) selectOnly(names[next]);
    }
  });

  const off = fs.onChange(paint);
  paint();
  return () => off();
}

export function menus(win) {
  return [
    {
      label: 'File',
      items: [
        { label: 'New Folder', key: '⇧⌘N', action: () => win?.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', metaKey: true, shiftKey: true, bubbles: true })) },
        { label: 'New Window', key: '⌘N', action: () => bus.emit('open:app', { id: 'files', fresh: true }) },
        '-',
        { label: 'Move to Trash', key: '⌘⌫', action: () => win?.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true })) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'as Icons', action: () => win?.el.querySelector('.seg button:first-child')?.click() },
        { label: 'as List', action: () => win?.el.querySelector('.seg button:last-child')?.click() },
      ],
    },
    {
      label: 'Go',
      items: [
        { label: 'Back', key: '⌘[', action: () => win?.el.querySelector('.toolbar .tb-btn')?.click() },
        '-',
        ...PLACES.map((p) => ({ label: p.name, action: () => win?.api.setArg?.(p.path.join('/')) })),
      ],
    },
  ];
}
