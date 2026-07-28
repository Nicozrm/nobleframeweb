/* ============================================================================
   Dock

   Magnification is the part everyone gets wrong. Scaling each tile in place is
   easy and looks nothing like the real thing, because the real thing also
   *widens the strip* and pushes neighbours outward — the tile under the cursor
   stays under the cursor while everything else slides away from it.

   So each frame we:
     1. give every tile a scale from a raised-cosine falloff on its distance to
        the pointer (smooth, with zero derivative at both ends — no visible
        kink as the influence radius is crossed),
     2. lay the tiles out cumulatively using their *scaled* widths,
     3. size the strip to the total.

   Because the strip is centre-anchored, growing it is automatically symmetric.
   ========================================================================== */

import { h, on, clamp, raf, drag } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault } from '../core/store.js';
import { appIcon, glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { openMenu, contextMenu } from './menus.js';
import { wm } from './windows.js';
import { isCompact } from './compact.js';
import { registry, DEFAULT_DOCK } from '../apps/registry.js';

const GAP = 6;
const PAD = 6;
const SEP_W = 11;
const INFLUENCE = 2.6;      // in tile-widths, to each side

let dockEl = null;
let triggerEl = null;
let tiles = [];             // { kind, el, appId?, win?, base }
let pointer = null;         // local coordinate along the dock axis, or null
let hideTimer = 0;

/* Compact mode pins the dock to the bottom regardless of the stored
   preference: a vertical strip would eat a third of a phone's width. */
const dockEdge = () => (isCompact() ? 'bottom' : prefs.get('dockEdge'));
const isVertical = () => dockEdge() !== 'bottom';
const tileSize = () => (isCompact() ? 48 : Number(prefs.get('dockSize')) || 54);

/* ---------------------------------------------------------------------------
   Persistence of the user's arrangement
   -------------------------------------------------------------------------*/
function dockApps() {
  const saved = vault.get('dock', null);
  const list = Array.isArray(saved) ? saved : DEFAULT_DOCK.slice();
  return list.filter((id) => registry[id]);
}
const saveDockApps = (list) => vault.set('dock', list);

/* ---------------------------------------------------------------------------
   Building
   -------------------------------------------------------------------------*/
function makeTile({ kind, appId, win, label, art, onClick, onContext }) {
  const el = h('div.dock-item', {
    dataset: { app: appId || '', kind },
    role: 'button',
    'aria-label': label,
    tabindex: 0,
    onclick: onClick,
    oncontextmenu: onContext,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.(e); } },
    onpointerenter: () => el.classList.add('tip-on'),
    onpointerleave: () => el.classList.remove('tip-on'),
  },
    h('span.di-art', art),
    h('span.dock-dot'),
    h('span.dock-tip', label),
  );
  return { kind, el, appId, win, label };
}

function build() {
  const size = tileSize();
  dockEl.style.setProperty('--dock-tile', size + 'px');
  dockEl.dataset.edge = dockEdge();
  dockEl.dataset.magnify = prefs.get('dockMagnify') ? '1' : '0';
  dockEl.textContent = '';
  tiles = [];

  const apps = dockApps();
  const running = new Set(wm.allWindows().map((w) => w.appId));

  for (const id of apps) {
    const def = registry[id];
    if (!def) continue;
    const tile = makeTile({
      kind: 'app',
      appId: id,
      label: def.name,
      art: appIcon(id, size),
      onClick: () => activate(id),
      onContext: (e) => contextMenu(e, appContextItems(id)),
    });
    if (running.has(id)) tile.el.classList.add('running');
    enableReorder(tile);
    tiles.push(tile);
    dockEl.appendChild(tile.el);
  }

  // Minimised windows live past the separator, as they should.
  const minimised = wm.allWindows().filter((w) => w.state === 'min');
  if (minimised.length) {
    const sep = h('div.dock-sep');
    tiles.push({ kind: 'sep', el: sep });
    dockEl.appendChild(sep);

    for (const win of minimised) {
      const tile = makeTile({
        kind: 'min',
        appId: win.appId,
        win,
        label: win.title,
        art: appIcon(win.appId, size),
        onClick: () => wm.restore(win),
        onContext: (e) => contextMenu(e, [
          { label: 'Restore', action: () => wm.restore(win) },
          { label: 'Close', action: () => wm.close(win) },
        ]),
      });
      tile.el.classList.add('mini');
      tiles.push(tile);
      dockEl.appendChild(tile.el);
    }
  }

  // Trash always sits at the end, behind its own separator.
  const sep2 = h('div.dock-sep');
  tiles.push({ kind: 'sep', el: sep2 });
  dockEl.appendChild(sep2);

  const trash = makeTile({
    kind: 'trash',
    appId: 'trash',
    label: 'Trash',
    art: appIcon('trash', size),
    onClick: () => bus.emit('open:app', { id: 'files', arg: 'Trash' }),
    onContext: (e) => contextMenu(e, [
      { label: 'Open', action: () => bus.emit('open:app', { id: 'files', arg: 'Trash' }) },
      '-',
      { label: 'Empty Trash…', action: () => bus.emit('trash:empty') },
    ]),
  });
  tiles.push(trash);
  dockEl.appendChild(trash.el);

  layout();
}

function appContextItems(id) {
  const def = registry[id];
  const openWins = wm.windowsOf(id);
  const inDock = dockApps().includes(id);
  return [
    ...(openWins.length
      ? [{ title: 'Windows' },
         ...openWins.map((w) => ({ label: w.title, checked: w === wm.focusedWindow(), action: () => wm.focus(w) })),
         '-']
      : []),
    { label: 'New Window', action: () => bus.emit('open:app', { id, fresh: true }) },
    { label: 'Show All Windows', disabled: !openWins.length, action: () => bus.emit('open:overview', { app: id }) },
    '-',
    {
      label: 'Keep in Dock',
      checked: inDock,
      action: () => {
        const list = dockApps();
        saveDockApps(inDock ? list.filter((x) => x !== id) : [...list, id]);
        build();
      },
    },
    { label: 'Options', submenu: [
      { label: 'Open at Login', disabled: true },
      { label: 'Show in Files', action: () => bus.emit('open:app', { id: 'files' }) },
    ] },
    '-',
    { label: 'Quit ' + (def?.name || id), disabled: !openWins.length, action: () => wm.closeApp(id) },
  ];
}

function activate(id) {
  const open = wm.windowsOf(id);
  if (!open.length) {
    bounce(id);
    bus.emit('open:app', { id });
    return;
  }
  const focused = wm.focusedWindow();
  if (focused && focused.appId === id && open.length === 1 && focused.state !== 'min') {
    // Clicking the active app's tile hides it — the standard toggle.
    wm.minimize(focused);
    return;
  }
  const target = open.find((w) => w.state !== 'min') || open[0];
  if (target.state === 'min') wm.restore(target);
  else wm.focus(target);
}

export function bounce(id) {
  const tile = tiles.find((t) => t.kind === 'app' && t.appId === id);
  if (!tile) return;
  tile.el.classList.remove('launching');
  void tile.el.offsetWidth;                 // restart the animation
  tile.el.classList.add('launching');
  setTimeout(() => tile.el.classList.remove('launching'), 1300);
}

/* ---------------------------------------------------------------------------
   Layout + magnification
   -------------------------------------------------------------------------*/
function falloff(distance, radius) {
  if (distance >= radius) return 0;
  // Raised cosine: 1 at the centre, 0 at the radius, flat at both ends.
  return 0.5 * (1 + Math.cos((distance / radius) * Math.PI));
}

function layout() {
  const size = tileSize();
  const vertical = isVertical();
  // Magnification tracks a pointer the user can see. A finger covers the tile
  // it is over, so on touch it only makes the dock jump around.
  const magnify = prefs.get('dockMagnify') && pointer != null && !isCompact();
  const maxScale = Number(prefs.get('dockMagnifyMax')) || 1.9;
  const radius = (size + GAP) * INFLUENCE;

  // Pass 1 — scales.
  let cursor = PAD;
  const geo = tiles.map((t) => {
    const base = t.kind === 'sep' ? SEP_W : size;
    const centre = cursor + base / 2;
    cursor += base + GAP;
    return { t, base, restCentre: centre };
  });

  geo.forEach((g) => {
    g.scale = (magnify && g.t.kind !== 'sep')
      ? 1 + (maxScale - 1) * falloff(Math.abs(pointer - g.restCentre), radius)
      : 1;
  });

  // Pass 2 — cumulative placement using the scaled widths.
  cursor = PAD;
  geo.forEach((g) => {
    const w = g.base * g.scale;
    g.centre = cursor + w / 2;
    cursor += w + GAP;
  });
  const total = cursor - GAP + PAD;

  // Pass 3 — commit. Tiles are anchored on their far edge (bottom for a
  // horizontal dock), so scaling grows them out of the strip, not through it.
  geo.forEach(({ t, scale, centre, base }) => {
    if (t.kind === 'sep') {
      if (vertical) { t.el.style.top = (centre - 0.5) + 'px'; t.el.style.left = ''; }
      else { t.el.style.left = (centre - 0.5) + 'px'; t.el.style.top = ''; }
      return;
    }
    const offset = centre - base / 2;
    if (vertical) {
      t.el.style.top = offset + 'px';
      t.el.style.transformOrigin = dockEdge() === 'left' ? 'left center' : 'right center';
    } else {
      t.el.style.left = offset + 'px';
      t.el.style.transformOrigin = 'bottom center';
    }
    t.el.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`;
  });

  const thickness = size + PAD * 2;
  if (vertical) {
    dockEl.style.height = Math.round(total) + 'px';
    dockEl.style.width = thickness + 'px';
  } else {
    dockEl.style.width = Math.round(total) + 'px';
    dockEl.style.height = thickness + 'px';
  }
}

const layoutNow = raf(layout);

/* ---------------------------------------------------------------------------
   Reordering by drag
   -------------------------------------------------------------------------*/
function enableReorder(tile) {
  tile.el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const startIndex = tiles.filter((t) => t.kind === 'app').indexOf(tile);
    let moved = false;

    drag(e, {
      onMove: (dx, dy) => {
        if (!moved) { moved = true; tile.el.classList.add('dragging'); pointer = null; layout(); }
        const along = isVertical() ? dy : dx;
        tile.el.style.transform = `translate${isVertical() ? 'Y' : 'X'}(${along}px)`;

        const step = tileSize() + GAP;
        const shift = Math.round(along / step);
        const apps = dockApps();
        const target = clamp(startIndex + shift, 0, apps.length - 1);
        if (target !== tile._preview) {
          tile._preview = target;
        }
      },
      onEnd: () => {
        tile.el.classList.remove('dragging');
        tile.el.style.transform = '';
        if (moved && tile._preview != null && tile._preview !== startIndex) {
          const apps = dockApps();
          const [id] = apps.splice(startIndex, 1);
          apps.splice(tile._preview, 0, id);
          saveDockApps(apps);
          play('snap');
          build();
        }
        tile._preview = null;
      },
    });
  });
}

/* ---------------------------------------------------------------------------
   Auto-hide
   -------------------------------------------------------------------------*/
function applyAutohide() {
  const hide = prefs.get('dockAutohide');
  triggerEl.dataset.edge = dockEdge();
  triggerEl.classList.toggle('hidden', !hide);
  dockEl.classList.toggle('hidden', hide);
}

function reveal() {
  clearTimeout(hideTimer);
  dockEl.classList.remove('hidden');
}

function unreveal() {
  if (!prefs.get('dockAutohide')) return;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => dockEl.classList.add('hidden'), 320);
}

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export function initDock() {
  dockEl = document.getElementById('dock');
  triggerEl = document.getElementById('dock-trigger');

  build();
  applyAutohide();

  on(dockEl, 'pointermove', (e) => {
    if (!prefs.get('dockMagnify')) return;
    const r = dockEl.getBoundingClientRect();
    pointer = isVertical() ? e.clientY - r.top : e.clientX - r.left;
    layoutNow();
  });
  on(dockEl, 'pointerleave', () => { pointer = null; layoutNow(); unreveal(); });
  on(dockEl, 'pointerenter', reveal);
  on(triggerEl, 'pointerenter', reveal);

  on(dockEl, 'contextmenu', (e) => {
    if (e.target.closest('.dock-item')) return;
    contextMenu(e, [
      { label: 'Magnification', checked: () => prefs.get('dockMagnify'), action: () => { prefs.toggle('dockMagnify'); build(); } },
      { label: 'Automatically Hide', checked: () => prefs.get('dockAutohide'), action: () => { prefs.toggle('dockAutohide'); applyAutohide(); } },
      '-',
      { title: 'Position on Screen' },
      ...['bottom', 'left', 'right'].map((edge) => ({
        label: edge[0].toUpperCase() + edge.slice(1),
        checked: () => prefs.get('dockEdge') === edge,
        action: () => prefs.set('dockEdge', edge),
      })),
      '-',
      { label: 'Dock Settings…', action: () => bus.emit('open:app', { id: 'settings', arg: 'dock' }) },
    ]);
  });

  const rebuild = raf(build);
  bus.on('compact:change', rebuild);
  bus.on('win:open', rebuild);
  bus.on('win:close', rebuild);
  bus.on('win:minimize', rebuild);
  bus.on('win:restore', rebuild);
  bus.on('win:update', rebuild);
  bus.on('dock:changed', rebuild);

  prefs.on('dockEdge', () => { build(); applyAutohide(); });
  prefs.on('dockSize', rebuild);
  prefs.on('dockMagnify', () => { dockEl.dataset.magnify = prefs.get('dockMagnify') ? '1' : '0'; layout(); });
  prefs.on('dockAutohide', applyAutohide);
  on(window, 'resize', layoutNow);
}

export const dock = { initDock, bounce, rebuild: () => build() };
