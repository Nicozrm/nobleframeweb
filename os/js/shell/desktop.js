/* ============================================================================
   Desktop

   Icons for whatever lives in /Desktop, rubber-band selection, drag to
   rearrange with saved positions, a context menu, and hot corners.
   ========================================================================== */

import { h, fill, on, clamp, drag } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault, isWin } from '../core/store.js';
import { fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { contextMenu } from './menus.js';
import { wm } from './windows.js';
import { quickLook } from './dialogs.js';
import { promptSheet, confirmSheet } from './dialogs.js';

const CELL_W = 92;
const CELL_H = 96;
const TOP = 8;

let deskEl = null;
let marquee = null;
let selection = new Set();
let positions = vault.get('desktop-positions', {}) || {};

const savePositions = () => vault.set('desktop-positions', positions);

/* ---------------------------------------------------------------------------
   Auto-placement: fill the right-hand column first, top to bottom, the way a
   desktop has always done it.
   -------------------------------------------------------------------------*/
function autoPosition(index) {
  const rows = Math.max(1, Math.floor((window.innerHeight - 26 - 90) / CELL_H));
  const col = Math.floor(index / rows);
  const row = index % rows;
  // The two shells fill from opposite corners, and getting this backwards is
  // one of those details that reads as wrong before you can say why.
  return {
    x: isWin() ? 6 + col * CELL_W : window.innerWidth - CELL_W - 10 - col * CELL_W,
    y: TOP + row * CELL_H,
  };
}

function render() {
  if (!deskEl) return;
  if (!prefs.get('showDesktopIcons')) { fill(deskEl); return; }

  const items = fs.list(['Desktop']);
  const kids = items.map((item, i) => {
    const key = item.name;
    const pos = positions[key] || autoPosition(i);
    const el = h('div.desk-icon' + (selection.has(key) ? '.selected' : ''), {
      dataset: { name: key },
      style: { left: pos.x + 'px', top: pos.y + 'px' },
      tabindex: 0,
      ondblclick: () => openItem(item),
      onkeydown: (e) => {
        if (e.key === 'Enter') openItem(item);
        if (e.key === ' ') { e.preventDefault(); quickLook(item.path); }
      },
      onpointerdown: (e) => onIconPointerDown(e, item),
      oncontextmenu: (e) => {
        select(key, e.shiftKey || e.metaKey);
        contextMenu(e, itemMenu(item));
      },
    },
      h('span.di-art', fileIcon(item.name, item.kind, 52)),
      h('span.di-name', item.name),
    );
    return el;
  });

  fill(deskEl, ...kids);
}

function select(name, additive = false) {
  if (!additive) selection.clear();
  if (name) selection.add(name);
  render();
}

function openItem(item) {
  if (item.kind === 'dir') bus.emit('open:app', { id: 'files', arg: item.path.join('/') });
  else bus.emit('open:file', { path: item.path });
}

function itemMenu(item) {
  return [
    { label: 'Open', action: () => openItem(item) },
    { label: 'Quick Look', key: 'Space', action: () => quickLook(item.path) },
    '-',
    { label: 'Rename…', action: async () => {
      const next = await promptSheet('Rename “' + item.name + '”', { value: item.name });
      if (next && next !== item.name) {
        fs.rename(item.path, next);
        positions[next] = positions[item.name];
        delete positions[item.name];
        savePositions();
      }
    } },
    { label: 'Duplicate', action: () => { fs.move(item.path, ['Desktop'], { copy: true }); play('click'); } },
    '-',
    { label: 'Move to Trash', key: '⌘⌫', danger: true, action: () => trash(item) },
  ];
}

async function trash(item) {
  if (!fs.exists(['Trash'])) fs.mkdir(['Trash']);
  fs.move(item.path, ['Trash']);
  delete positions[item.name];
  savePositions();
  selection.delete(item.name);
  play('trash');
}

/* ---------------------------------------------------------------------------
   Dragging icons
   -------------------------------------------------------------------------*/
function onIconPointerDown(e, item) {
  if (e.button !== 0) return;
  e.stopPropagation();

  const additive = e.shiftKey || e.metaKey;
  if (!selection.has(item.name)) select(item.name, additive);
  else if (additive) { selection.delete(item.name); render(); return; }

  const moving = Array.from(selection).map((name) => ({
    name,
    el: deskEl.querySelector(`.desk-icon[data-name="${CSS.escape(name)}"]`),
    start: positions[name] || { x: 0, y: 0 },
  })).filter((m) => m.el);

  moving.forEach((m) => {
    m.start = { x: parseFloat(m.el.style.left) || 0, y: parseFloat(m.el.style.top) || 0 };
  });

  drag(e, {
    onMove: (dx, dy) => {
      moving.forEach((m) => {
        m.el.classList.add('dragging');
        m.el.style.left = (m.start.x + dx) + 'px';
        m.el.style.top = (m.start.y + dy) + 'px';
      });
    },
    onEnd: (moved) => {
      moving.forEach((m) => {
        m.el.classList.remove('dragging');
        if (!moved) return;
        positions[m.name] = {
          x: clamp(parseFloat(m.el.style.left), 0, window.innerWidth - CELL_W),
          y: clamp(parseFloat(m.el.style.top), 0, window.innerHeight - CELL_H - 40),
        };
      });
      if (moved) { savePositions(); play('tick'); }
    },
  });
}

/* ---------------------------------------------------------------------------
   Rubber-band selection
   -------------------------------------------------------------------------*/
function onDeskPointerDown(e) {
  if (e.button !== 0) return;
  if (e.target !== deskEl) return;
  select(null);
  wm.focus(null);

  const originX = e.clientX;
  const originY = e.clientY;
  marquee.classList.remove('hidden');

  drag(e, {
    onMove: (dx, dy) => {
      const x = Math.min(originX, originX + dx);
      const y = Math.min(originY, originY + dy);
      const w = Math.abs(dx);
      const hgt = Math.abs(dy);
      Object.assign(marquee.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hgt + 'px' });

      const box = { left: x, top: y, right: x + w, bottom: y + hgt };
      selection.clear();
      deskEl.querySelectorAll('.desk-icon').forEach((icon) => {
        const r = icon.getBoundingClientRect();
        const hit = !(r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom);
        icon.classList.toggle('selected', hit);
        if (hit) selection.add(icon.dataset.name);
      });
    },
    onEnd: () => { marquee.classList.add('hidden'); marquee.style.width = '0px'; marquee.style.height = '0px'; },
  });
}

/* ---------------------------------------------------------------------------
   Hot corners
   -------------------------------------------------------------------------*/
function initHotCorners() {
  let armed = true;
  on(window, 'pointermove', (e) => {
    if (!prefs.get('hotCorners')) return;
    const m = 4;
    const atTopRight = e.clientX > window.innerWidth - m && e.clientY < m;
    const atBottomLeft = e.clientX < m && e.clientY > window.innerHeight - m;
    const atBottomRight = e.clientX > window.innerWidth - m && e.clientY > window.innerHeight - m;

    if (!(atTopRight || atBottomLeft || atBottomRight)) { armed = true; return; }
    if (!armed) return;
    armed = false;

    if (atTopRight) bus.emit('open:notifications');
    else if (atBottomLeft) bus.emit('open:overview');
    else if (atBottomRight) bus.emit('desktop:show');
  });
}

/** Slide every window off-screen to reveal the desktop, and back again. */
let peeking = false;
function showDesktop() {
  peeking = !peeking;
  wm.visibleWindows().forEach((win) => {
    win.el.style.transition = 'transform var(--d-slow) var(--e-standard), opacity var(--d-base) var(--e-standard)';
    if (peeking) {
      win.el.style.transform = `translate3d(${win.rect.x}px, ${window.innerHeight + 40}px, 0)`;
      win.el.style.opacity = '0.4';
    } else {
      win.el.style.transform = `translate3d(${win.rect.x}px, ${win.rect.y}px, 0)`;
      win.el.style.opacity = '';
    }
  });
  play('minimize');
}

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export function initDesktop() {
  deskEl = document.getElementById('desktop');
  marquee = document.getElementById('marquee');

  render();
  fs.onChange(render);
  prefs.on('showDesktopIcons', render);
  prefs.on('shell', () => { positions = {}; savePositions(); render(); });
  on(window, 'resize', render);

  on(deskEl, 'pointerdown', onDeskPointerDown);
  on(deskEl, 'contextmenu', (e) => {
    if (e.target.closest('.desk-icon')) return;
    contextMenu(e, [
      { label: 'New Folder', key: '⇧⌘N', action: () => newFolder() },
      { label: 'New Note', action: () => bus.emit('open:app', { id: 'notes', fresh: true }) },
      '-',
      { label: 'Clean Up Icons', action: () => { positions = {}; savePositions(); render(); play('snap'); } },
      { label: 'Show Desktop Icons', checked: () => prefs.get('showDesktopIcons'), action: () => prefs.toggle('showDesktopIcons') },
      '-',
      { label: 'Overview', action: () => bus.emit('open:overview') },
      { label: 'App Grid', action: () => bus.emit('open:grid') },
      '-',
      { label: 'Change Wallpaper…', action: () => bus.emit('open:app', { id: 'settings', arg: 'appearance' }) },
    ]);
  });

  // Space previews the selection, ⌘⌫ trashes it — but only when the desktop
  // itself has focus, never while an app is typing.
  on(window, 'keydown', (e) => {
    if (wm.focusedWindow()) return;
    if (document.activeElement?.matches('input, textarea, [contenteditable]')) return;
    if (!selection.size) return;

    const first = Array.from(selection)[0];
    const item = fs.list(['Desktop']).find((i) => i.name === first);
    if (!item) return;

    if (e.key === ' ') { e.preventDefault(); quickLook(item.path); }
    if (e.key === 'Enter') { e.preventDefault(); openItem(item); }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') {
      e.preventDefault();
      Array.from(selection).forEach((name) => {
        const it = fs.list(['Desktop']).find((x) => x.name === name);
        if (it) trash(it);
      });
    }
  });

  bus.on('desktop:new-folder', newFolder);
  bus.on('desktop:cleanup', () => { positions = {}; savePositions(); render(); });
  bus.on('desktop:show', showDesktop);
  bus.on('trash:empty', emptyTrash);

  initHotCorners();
}

async function newFolder() {
  const name = await promptSheet('New folder name', { value: 'untitled folder' });
  if (!name) return;
  fs.mkdir(['Desktop', fs.uniqueName(['Desktop'], name)]);
  play('click');
}

async function emptyTrash() {
  const items = fs.exists(['Trash']) ? fs.list(['Trash']) : [];
  if (!items.length) {
    return bus.emit('notify', { title: 'Trash is empty', body: 'Nothing to remove.' });
  }
  const ok = await confirmSheet(
    'Empty the Trash?',
    `${items.length} item${items.length === 1 ? '' : 's'} will be deleted permanently.`,
    { danger: true, confirmLabel: 'Empty Trash' },
  );
  if (!ok) return;
  items.forEach((i) => fs.remove(i.path));
  play('trash');
}
