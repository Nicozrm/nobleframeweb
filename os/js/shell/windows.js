/* ============================================================================
   Window manager

   Windows are absolutely positioned inside a per-space layer and moved with
   `transform: translate3d()` rather than top/left — the browser can then keep
   them on their own compositor layer and a drag never triggers layout.

   Responsibilities:
     · create / focus / close / minimise / zoom / full-screen
     · pointer drag with edge tiling previews
     · eight-way resize with live constraints
     · spaces (virtual desktops) and the animation between them
     · the genie warp into and out of the dock
   ========================================================================== */

import { h, clamp, uid, drag, on, afterAnim } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, isWin } from '../core/store.js';
import { glyph, appIcon, captionGlyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { contextMenu, openMenu } from './menus.js';
import { isCompact } from './compact.js';

const MENUBAR = 26;
const MIN_W = 260;
const MIN_H = 150;
const CASCADE = 26;
const COMPACT_DOCK = 74;  // dock strip height reserved on phones

/* The Windows-style shell snaps flush to the work area and to its neighbours;
   the Omega shell leaves a margin so tiled windows still read as objects. */
const gap = () => (isWin() ? 0 : 8);
const topInset = () => (isWin() ? 0 : menubarHeight());

/** How much of the bottom edge the taskbar is holding. */
const taskbarInset = () =>
  (prefs.get('taskbarAutohide') ? 2 : Number(prefs.get('taskbarSize')) || 48);

let root = null;                 // #windows
const layers = [];               // one element per space
const wins = [];                 // every open window, oldest first
let focused = null;
let zTop = 100;
let cascadeStep = 0;
let activeSpace = 0;
let ghost = null;

/* ---------------------------------------------------------------------------
   Geometry
   -------------------------------------------------------------------------*/
export function workArea() {
  const w = window.innerWidth;
  const hgt = window.innerHeight;

  // Windows shell: the taskbar owns the bottom strip and there is no menu bar,
  // so a maximised window starts at y = 0 and ends where the taskbar begins.
  if (isWin()) {
    return { x: 0, y: 0, w, h: hgt - taskbarInset() };
  }

  const bar = menubarHeight();

  // Compact mode always parks the dock along the bottom, so the work area is
  // simply what is left between the two bars.
  if (isCompact()) {
    const reserve = prefs.get('dockAutohide') ? 4 : COMPACT_DOCK;
    return { x: 0, y: bar, w, h: hgt - bar - reserve };
  }

  const edge = prefs.get('dockEdge');
  const hidden = prefs.get('dockAutohide');
  const reserve = hidden ? 4 : Number(prefs.get('dockSize')) + 26;
  return {
    x: edge === 'left' ? reserve : 0,
    y: bar,
    w: w - (edge === 'left' || edge === 'right' ? reserve : 0),
    h: hgt - bar - (edge === 'bottom' ? reserve : 0),
  };
}

/** Read the bar height from the stylesheet rather than assuming the desktop
    value — compact mode makes it shorter. */
function menubarHeight() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--h-menubar');
  return parseFloat(v) || MENUBAR;
}

/** The rectangle a window occupies in compact mode: the whole work area. */
function compactRect() {
  const a = workArea();
  return { x: a.x, y: a.y, w: a.w, h: a.h };
}

/** A window's natural desktop rectangle, centred in the work area. */
function defaultRect(def, offset = 0) {
  const a = workArea();
  const [dw, dh] = def.size || [720, 480];
  const w = Math.min(dw, a.w - 40);
  const hgt = Math.min(dh, a.h - 40);
  return clampRect({
    x: Math.round(a.x + (a.w - w) / 2 + offset),
    y: Math.round(a.y + Math.max(10, (a.h - hgt) / 2 - 20) + offset),
    w, h: hgt,
  });
}

/** Keep a window reachable: never let the title bar leave the screen. */
function clampRect(r) {
  const a = workArea();
  const w = clamp(r.w, MIN_W, window.innerWidth);
  const hh = clamp(r.h, MIN_H, window.innerHeight - topInset());
  return {
    w, h: hh,
    x: clamp(r.x, -w + 120, window.innerWidth - 120),
    y: clamp(r.y, a.y, window.innerHeight - 44),
  };
}

/* ---------------------------------------------------------------------------
   Spaces
   -------------------------------------------------------------------------*/
function ensureLayers() {
  const want = Math.max(1, Number(prefs.get('spaces')) || 1);
  while (layers.length < want) {
    const layer = h('div.space-layer', { dataset: { space: layers.length } });
    root.appendChild(layer);
    layers.push(layer);
  }
  while (layers.length > want) {
    const layer = layers.pop();
    // Re-home any windows living on a space that no longer exists.
    wins.filter((w) => w.space >= layers.length).forEach((w) => {
      w.space = layers.length - 1;
      layers[w.space].appendChild(w.el);
    });
    layer.remove();
  }
  positionLayers(false);
}

function positionLayers(animate = true) {
  layers.forEach((layer, i) => {
    layer.style.transition = animate ? 'transform var(--d-slow) var(--e-standard)' : 'none';
    layer.style.transform = `translateX(${(i - activeSpace) * 100}%)`;
    // Off-screen spaces stop hit-testing but stay rendered so the slide reads.
    layer.style.pointerEvents = i === activeSpace ? '' : 'none';
  });
}

export function spaceCount() { return layers.length; }
export function currentSpace() { return activeSpace; }

export function gotoSpace(index, { silent = false } = {}) {
  const i = clamp(index, 0, layers.length - 1);
  if (i === activeSpace) return;
  activeSpace = i;
  positionLayers(true);
  bus.emit('space:change', { index: i });
  if (!silent) play('snap');
  // Focus the top-most window that lives here.
  const here = wins.filter((w) => w.space === i && w.state !== 'min');
  focus(here[here.length - 1] || null);
}

export function addSpace() {
  prefs.set('spaces', Math.min(6, layers.length + 1));
  ensureLayers();
  return layers.length - 1;
}

export function removeSpace(index) {
  if (layers.length <= 1) return;
  wins.filter((w) => w.space === index).forEach((w) => moveToSpace(w, Math.max(0, index - 1)));
  wins.filter((w) => w.space > index).forEach((w) => { w.space -= 1; layers[w.space]?.appendChild(w.el); });
  prefs.set('spaces', layers.length - 1);
  ensureLayers();
  if (activeSpace >= layers.length) activeSpace = layers.length - 1;
  positionLayers(false);
}

export function moveToSpace(win, index) {
  const i = clamp(index, 0, layers.length - 1);
  if (win.space === i) return;
  win.space = i;
  layers[i].appendChild(win.el);
  bus.emit('win:update', { win });
}

/* ---------------------------------------------------------------------------
   Tiling
   Drag a window against an edge and a preview appears; release to tile. The
   zones intentionally have generous corners so quarter-tiling is easy to hit.
   -------------------------------------------------------------------------*/
function zoneAt(px, py) {
  const a = workArea();
  const edgeX = 26;
  const edgeY = isWin() ? 8 : 22;
  const cornerX = Math.min(220, a.w * 0.22);
  const cornerY = Math.min(160, a.h * 0.24);

  const nearTop = py <= a.y + edgeY;
  const nearLeft = px <= a.x + edgeX;
  const nearRight = px >= a.x + a.w - edgeX;
  const nearBottom = py >= a.y + a.h - edgeY;

  if (nearTop && px < a.x + cornerX) return 'tl';
  if (nearTop && px > a.x + a.w - cornerX) return 'tr';
  if (nearBottom && px < a.x + cornerX) return 'bl';
  if (nearBottom && px > a.x + a.w - cornerX) return 'br';
  if (nearLeft && py < a.y + cornerY) return 'tl';
  if (nearLeft && py > a.y + a.h - cornerY) return 'bl';
  if (nearRight && py < a.y + cornerY) return 'tr';
  if (nearRight && py > a.y + a.h - cornerY) return 'br';
  if (nearTop) return 'max';
  if (nearLeft) return 'left';
  if (nearRight) return 'right';
  return null;
}

/**
 * Where a snap zone lands. Halves and quarters exist in both shells; the
 * thirds and the wide-plus-narrow pairs come from the Windows layout picker,
 * which is the only place that can ask for them.
 */
export function zoneRect(zone) {
  const a = workArea();
  const g = gap();
  const halfW = (a.w - g * 3) / 2;
  const halfH = (a.h - g * 3) / 2;
  const thirdW = (a.w - g * 4) / 3;
  const wideW = thirdW * 2 + g;
  const full = { x: a.x + g, y: a.y + g, w: a.w - g * 2, h: a.h - g * 2 };
  const col = (i, width) => ({ ...full, x: a.x + g + i * (thirdW + g), w: width ?? thirdW });

  switch (zone) {
    case 'max': return full;
    case 'left': return { ...full, w: halfW };
    case 'right': return { ...full, x: a.x + g * 2 + halfW, w: halfW };
    case 'top': return { ...full, h: halfH };
    case 'bottom': return { ...full, y: a.y + g * 2 + halfH, h: halfH };
    case 'tl': return { x: a.x + g, y: a.y + g, w: halfW, h: halfH };
    case 'tr': return { x: a.x + g * 2 + halfW, y: a.y + g, w: halfW, h: halfH };
    case 'bl': return { x: a.x + g, y: a.y + g * 2 + halfH, w: halfW, h: halfH };
    case 'br': return { x: a.x + g * 2 + halfW, y: a.y + g * 2 + halfH, w: halfW, h: halfH };

    /* three columns */
    case 'l3': return col(0);
    case 'c3': return col(1);
    case 'r3': return col(2);
    /* two thirds beside one third, in both directions */
    case 'l23': return col(0, wideW);
    case 'r23': return { ...full, x: a.x + g + thirdW + g, w: wideW };
    /* a wide left column with the right column split in two */
    case 'lwide': return { ...full, w: wideW };
    case 'rtop': return { x: a.x + g + wideW + g, y: a.y + g, w: thirdW, h: halfH };
    case 'rbot': return { x: a.x + g + wideW + g, y: a.y + g * 2 + halfH, w: thirdW, h: halfH };
    default: return null;
  }
}

/** The zone that fills the rest of the screen after `zone` was taken. */
const COMPLEMENT = {
  left: ['right', 'tr', 'br'], right: ['left', 'tl', 'bl'],
  top: ['bottom'], bottom: ['top'],
  tl: ['right', 'bl', 'tr'], tr: ['left', 'br', 'tl'],
  bl: ['right', 'tl', 'br'], br: ['left', 'tr', 'bl'],
  l3: ['r23', 'c3', 'r3'], c3: ['l3', 'r3'], r3: ['l23', 'l3', 'c3'],
  l23: ['r3'], r23: ['l3'],
  lwide: ['rtop', 'rbot'], rtop: ['rbot'], rbot: ['rtop'],
};
export const complementZones = (zone) => COMPLEMENT[zone] || [];

function showGhost(zone) {
  if (!ghost) return;
  const r = zoneRect(zone);
  if (!r) { ghost.classList.remove('on'); return; }
  Object.assign(ghost.style, {
    transform: `translate3d(${r.x}px, ${r.y}px, 0)`,
    width: r.w + 'px',
    height: r.h + 'px',
  });
  ghost.classList.add('on');
}

const hideGhost = () => ghost?.classList.remove('on');

/* ---------------------------------------------------------------------------
   Window construction
   -------------------------------------------------------------------------*/
function applyRect(win, { animate = false } = {}) {
  const { el, rect } = win;
  el.classList.toggle('animate', animate);
  el.style.setProperty('--x', rect.x + 'px');
  el.style.setProperty('--y', rect.y + 'px');
  el.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  el.style.width = rect.w + 'px';
  el.style.height = rect.h + 'px';
  syncChrome(win);
}

/**
 * Keep the chrome in step with the window's state: the maximise button becomes
 * a restore button, and the frame drops its rounding when it is flush with the
 * screen. `data-state` is what the stylesheet reads.
 */
export function syncChrome(win) {
  if (!win?.el) return;
  win.el.dataset.state = win.state;
  const filled = win.state === 'max' || win.state === 'fullscreen';
  const btn = win.maxBtn;
  if (!btn) return;
  const label = filled ? 'Restore' : 'Maximize';
  btn.textContent = '';
  btn.appendChild(captionGlyph(filled ? 'restore' : 'max', 10));
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

/**
 * Open a window for an app definition.
 * `def` comes from the app registry; `opts.arg` is handed to the app's launch.
 */
export function open(def, opts = {}) {
  const existing = opts.reuse === false ? null : wins.find((w) => w.appId === def.id && def.singleton);
  if (existing) {
    if (existing.state === 'min') restore(existing);
    focus(existing);
    return existing;
  }

  const a = workArea();
  let rect;

  if (isCompact()) {
    // One window, filling the screen. Cascading and centring a 720pt default
    // inside a 390pt viewport is how windows ended up hanging off the edge.
    rect = compactRect();
  } else {
    const [dw, dh] = def.size || [720, 480];
    const w = Math.min(dw, a.w - 40);
    const hgt = Math.min(dh, a.h - 40);

    // Cascade successive windows so they never land exactly on top of each other.
    const offset = (cascadeStep++ % 6) * CASCADE;
    rect = clampRect({
      x: opts.x ?? Math.round(a.x + (a.w - w) / 2 + offset - CASCADE * 2),
      y: opts.y ?? Math.round(a.y + Math.max(10, (a.h - hgt) / 2 - 20) + offset - CASCADE),
      w, h: hgt,
    });
  }

  const win = {
    id: uid('win'),
    appId: def.id,
    def,
    title: opts.title || def.name,
    rect,
    prevRect: null,
    state: 'normal',
    space: opts.space ?? activeSpace,
    arg: opts.arg,
    meta: {},
    api: {},
  };

  /* --- chrome ---------------------------------------------------------- */
  const tl = (cls, sym, label, fn) =>
    h('button.tl.' + cls, {
      'aria-label': label, title: label,
      onpointerdown: (e) => e.stopPropagation(),
      onclick: (e) => { e.stopPropagation(); fn(); },
    }, glyph(sym, 8, { weight: 2.1 }));

  const traffic = h('div.traffic',
    tl('close', 'x', 'Close', () => close(win)),
    tl('min', 'minus', 'Minimise', () => minimize(win)),
    tl('zoom', def.fullscreenable === false ? 'plus' : 'expand', 'Zoom', () => zoom(win)),
  );

  /* --- caption buttons (Windows-style shell) ----------------------------
     Right-aligned, full-height, no rounding: a caption button reaches into
     the very corner of the window so the pointer can be thrown there. The
     maximise button also owns the snap-layout picker, which snap.js attaches
     to the element we hand it below. */
  const cap = (cls, kind, label, fn) =>
    h('button.cap.' + cls, {
      'aria-label': label, title: label, tabindex: -1,
      onpointerdown: (e) => e.stopPropagation(),
      onclick: (e) => { e.stopPropagation(); fn(); },
    }, captionGlyph(kind, 10));

  const maxBtn = cap('max', 'max', 'Maximize', () => zoom(win));
  const caption = h('div.caption',
    cap('min', 'min', 'Minimize', () => minimize(win)),
    maxBtn,
    cap('close', 'close', 'Close', () => close(win)),
  );

  // A window with a toolbar has no room for a centred title — it would sit
  // underneath the controls. Those windows get an inline title beside the
  // traffic lights instead, and the toolbar flows after it.
  const titleEl = h('div.win-title' + (def.toolbar ? '.inline' : ''),
    def.hideTitleIcon ? null : h('span.wt-icon', appIcon(def.id, 15)),
    h('span.wt-text', win.title),
  );

  const toolbar = h('div.toolbar');
  const bar = h('div.win-bar' + (def.toolbar ? '.tall' : ''),
    traffic, titleEl, toolbar,
    h('div.win-bar-actions'),
    caption,
  );

  const body = h('div.win-body' + (def.plainBody ? '.plain' : ''));

  const el = h('div.window', { dataset: { app: def.id, win: win.id } },
    bar, body,
    ...['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((d) => h('div.rz.' + d, { dataset: { dir: d } })),
  );

  win.el = el;
  win.bodyEl = body;
  win.barEl = bar;
  win.toolbarEl = toolbar;
  win.actionsEl = bar.querySelector('.win-bar-actions');
  win.titleEl = titleEl.querySelector('.wt-text');
  win.captionEl = caption;
  win.maxBtn = maxBtn;

  /** Apps call this to rename their window (document title, current folder…). */
  win.setTitle = (t) => {
    win.title = t;
    win.titleEl.textContent = t;
    bus.emit('win:update', { win });
  };

  applyRect(win);
  el.classList.add('opening');

  /* --- interaction ------------------------------------------------------ */
  on(el, 'pointerdown', () => focus(win), true);
  // A window that fills the screen has nowhere to be dragged or resized to.
  bar.addEventListener('pointerdown', (e) => {
    if (isCompact() || e.target.closest('.tl, .cap, button, input, .toolbar')) return;
    beginDrag(win, e);
  });
  bar.addEventListener('dblclick', (e) => {
    if (isCompact() || e.target.closest('.tl, .cap, button, input, .toolbar')) return;
    zoom(win);
  });
  bar.addEventListener('contextmenu', (e) => {
    if (e.target.closest('button, input, .toolbar')) return;
    systemMenu(win, e);
  });
  el.querySelectorAll('.rz').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      if (isCompact()) return;
      beginResize(win, e, handle.dataset.dir);
    });
  });

  ensureLayers();
  layers[clamp(win.space, 0, layers.length - 1)].appendChild(el);
  wins.push(win);
  focus(win);

  // Let the app build its contents. It may return a cleanup function.
  try {
    win.cleanup = def.launch?.(win) || null;
  } catch (err) {
    console.error('[app:' + def.id + ']', err);
    body.appendChild(h('div', { style: { padding: '24px', color: 'var(--text-2)' } },
      'This app failed to start.'));
  }

  play('open');
  bus.emit('win:open', { win });
  afterAnim(el, 400).then(() => el.classList.remove('opening'));
  return win;
}

/* ---------------------------------------------------------------------------
   Focus + z-order
   -------------------------------------------------------------------------*/
export function focus(win) {
  if (win && win.state === 'min') return restore(win);
  if (focused === win) {
    if (win) win.el.style.zIndex = ++zTop;
    return win;
  }
  if (focused) focused.el.classList.remove('key');
  focused = win || null;
  if (focused) {
    focused.el.classList.add('key');
    focused.el.style.zIndex = ++zTop;
    // Keep the ordering array in sync — it drives ⌘Tab recency.
    const i = wins.indexOf(focused);
    if (i > -1) { wins.splice(i, 1); wins.push(focused); }
    if (focused.space !== activeSpace) gotoSpace(focused.space, { silent: true });
  }
  bus.emit('win:focus', { win: focused });
  return focused;
}

export const focusedWindow = () => focused;
export const allWindows = () => wins.slice();
export const windowsOf = (appId) => wins.filter((w) => w.appId === appId);
export const visibleWindows = () => wins.filter((w) => w.state !== 'min' && w.space === activeSpace);

/* ---------------------------------------------------------------------------
   Close / minimise / zoom / full screen
   -------------------------------------------------------------------------*/
export async function close(win) {
  if (!win || win.closing) return;
  win.closing = true;
  play('close');
  try { win.cleanup?.(); } catch (err) { console.error(err); }

  win.el.classList.remove('animate');
  win.el.classList.add('closing');
  await afterAnim(win.el, 260);

  win.el.remove();
  const i = wins.indexOf(win);
  if (i > -1) wins.splice(i, 1);
  if (focused === win) {
    focused = null;
    const next = wins.filter((w) => w.space === activeSpace && w.state !== 'min').pop();
    focus(next || null);
  }
  bus.emit('win:close', { win });
  if (!wins.some((w) => w.appId === win.appId)) bus.emit('app:quit', { id: win.appId });
}

export function closeApp(appId) {
  windowsOf(appId).forEach((w) => close(w));
}

/** The genie warp. Target is the dock tile the window collapses into. */
async function warp(win, direction) {
  const style = prefs.get('minimizeEffect');
  const tile = document.querySelector(`.dock-item[data-app="${win.appId}"]`)
            || document.querySelector('#dock .dock-item:last-of-type');
  const t = tile?.getBoundingClientRect();
  const target = t
    ? { x: t.left + t.width / 2 - win.rect.w / 2, y: t.top + t.height / 2 }
    : { x: win.rect.x, y: window.innerHeight };

  const el = win.el;
  el.classList.remove('animate');
  el.style.setProperty('--x0', win.rect.x + 'px');
  el.style.setProperty('--y0', win.rect.y + 'px');
  el.style.setProperty('--x1', target.x + 'px');
  el.style.setProperty('--y1', target.y + 'px');
  el.style.setProperty('--genie-dur', style === 'genie' ? '460ms' : '280ms');

  const cls = style === 'genie'
    ? (direction === 'in' ? 'suck' : 'blow')
    : (direction === 'in' ? 'scale-in' : 'scale-out');

  el.classList.add('genie', cls);
  await afterAnim(el, 640);
  el.classList.remove('genie', cls);
  el.style.removeProperty('--genie-dur');
}

export async function minimize(win) {
  if (!win || win.state === 'min') return;
  if (win.state === 'fullscreen') await exitFullscreen(win);
  win.state = 'min';
  play('minimize');
  bus.emit('win:minimize', { win });

  await warp(win, 'in');
  win.el.style.visibility = 'hidden';

  if (focused === win) {
    focused = null;
    const next = wins.filter((w) => w.space === activeSpace && w.state !== 'min').pop();
    focus(next || null);
  }
  bus.emit('win:update', { win });
}

export async function restore(win) {
  if (!win || win.state !== 'min') return;
  win.state = 'normal';
  win.el.style.visibility = '';
  if (win.space !== activeSpace) gotoSpace(win.space, { silent: true });

  focused?.el.classList.remove('key');
  focused = win;
  win.el.classList.add('key');
  win.el.style.zIndex = ++zTop;

  play('restore');
  await warp(win, 'out');
  applyRect(win);
  bus.emit('win:restore', { win });
  bus.emit('win:focus', { win });
  bus.emit('win:update', { win });
}

export function toggleMinimize(win) {
  return win.state === 'min' ? restore(win) : minimize(win);
}

/** Fill the work area. */
export function maximize(win) {
  if (!win || win.state === 'max') return;
  if (win.state !== 'tiled') win.prevRect = { ...win.rect };
  win.state = 'max';
  win.snapZone = 'max';
  win.rect = zoneRect('max');
  applyRect(win, { animate: true });
  play('maximize');
  bus.emit('win:update', { win });
}

/** Back to the floating geometry the window had before it was filled. */
export function restoreDown(win) {
  if (!win) return;
  win.state = 'normal';
  win.snapZone = null;
  win.rect = clampRect(win.prevRect || win.rect);
  applyRect(win, { animate: true });
  play('maximize');
  bus.emit('win:update', { win });
}

/** Give a snapped window its floating size back without moving it home. */
export function unsnap(win) {
  if (!win || (win.state !== 'tiled' && win.state !== 'max')) return;
  restoreDown(win);
}

/** Zoom = the title-bar double click and the maximise button: a toggle. */
export function zoom(win) {
  if (win.state === 'fullscreen') return exitFullscreen(win);
  // In compact mode the window is already the work area, so the button does the
  // only thing left that changes anything: go properly full screen.
  if (isCompact()) return enterFullscreen(win);
  if (win.state === 'max' || win.state === 'tiled') return restoreDown(win);
  return maximize(win);
}

export function enterFullscreen(win) {
  if (win.state === 'fullscreen') return;
  win.prevRect = { ...win.rect };
  win.prevState = win.state;
  win.state = 'fullscreen';
  win.el.classList.add('fullscreen');
  win.rect = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
  applyRect(win, { animate: true });
  win.el.style.zIndex = 900;
  document.getElementById('screen').dataset.menubar = 'hidden';
  play('maximize');
  bus.emit('win:update', { win });
}

export async function exitFullscreen(win) {
  if (win.state !== 'fullscreen') return;
  win.state = win.prevState === 'max' ? 'max' : 'normal';
  win.el.classList.remove('fullscreen');
  win.rect = clampRect(win.prevRect || win.rect);
  applyRect(win, { animate: true });
  win.el.style.zIndex = ++zTop;
  if (!wins.some((w) => w.state === 'fullscreen')) {
    document.getElementById('screen').dataset.menubar = prefs.get('menubarAutohide') ? 'hidden' : 'shown';
  }
  bus.emit('win:update', { win });
}

export const toggleFullscreen = (win) =>
  win.state === 'fullscreen' ? exitFullscreen(win) : enterFullscreen(win);

export function tile(win, zone, { assist = true } = {}) {
  const r = zoneRect(zone);
  if (!r) return;
  if (win.state !== 'max' && win.state !== 'tiled') win.prevRect = { ...win.rect };
  win.state = zone === 'max' ? 'max' : 'tiled';
  win.snapZone = zone;
  win.rect = r;
  applyRect(win, { animate: true });
  play('snap');
  bus.emit('win:update', { win });
  // Snap Assist offers to fill the space that is now free. It is deliberately
  // fired as an event: the window manager should not know that the feature
  // exists, only that a window took a zone.
  if (assist && zone !== 'max') bus.emit('win:snap', { win, zone });
}

/**
 * Win+arrow. The order matters: from a half you go to a quarter, from a quarter
 * back to the half, and only from a floating window does Up maximise and Down
 * minimise. That progression is the whole reason the shortcut feels usable.
 */
const MIRROR = { tl: 'tr', tr: 'tl', bl: 'br', br: 'bl' };

export function snapDirection(win, dir) {
  if (!win) return;
  const z = win.state === 'max' ? 'max' : (win.state === 'tiled' ? win.snapZone : null);

  if (dir === 'up') {
    if (z === 'left') return tile(win, 'tl');
    if (z === 'right') return tile(win, 'tr');
    if (z === 'bl') return tile(win, 'left');
    if (z === 'br') return tile(win, 'right');
    if (z === 'max') return;
    return maximize(win);
  }
  if (dir === 'down') {
    if (z === 'max') return restoreDown(win);
    if (z === 'left') return tile(win, 'bl');
    if (z === 'right') return tile(win, 'br');
    if (z === 'tl') return tile(win, 'left');
    if (z === 'tr') return tile(win, 'right');
    return minimize(win);
  }

  const side = dir === 'left' ? 'left' : 'right';
  if (MIRROR[z]) {
    const onLeft = z === 'tl' || z === 'bl';
    return (dir === 'right') === onLeft ? tile(win, MIRROR[z]) : unsnap(win);
  }
  if (z === side) return;                       // already there
  if (z === 'left' || z === 'right') return unsnap(win);
  return tile(win, side);
}

/* ---------------------------------------------------------------------------
   Drag + resize
   -------------------------------------------------------------------------*/
function beginDrag(win, e) {
  focus(win);
  const start = { ...win.rect };
  const wasZoomed = win.state === 'max' || win.state === 'tiled';
  // Grabbing a zoomed window restores it under the cursor, proportionally —
  // so the pointer keeps its relative position along the title bar.
  const grabRatio = (e.clientX - start.x) / start.w;
  let zone = null;
  let restored = false;

  win.el.classList.remove('animate');
  win.el.classList.add('dragging');

  drag(e, {
    onMove: (dx, dy, ev) => {
      if (wasZoomed && !restored && Math.hypot(dx, dy) > 6) {
        restored = true;
        const prev = win.prevRect || { w: 720, h: 480 };
        win.rect = { ...win.rect, w: prev.w, h: prev.h };
        win.state = 'normal';
        win.snapZone = null;
        syncChrome(win);
        win.el.style.width = prev.w + 'px';
        win.el.style.height = prev.h + 'px';
        start.w = prev.w;
        start.h = prev.h;
        start.x = ev.clientX - prev.w * grabRatio;
        start.y = ev.clientY - 19;
      }

      win.rect.x = start.x + (restored || !wasZoomed ? dx : dx);
      win.rect.y = Math.max(MENUBAR - 0, start.y + dy);
      if (restored) { win.rect.x = start.x + dx; win.rect.y = start.y + dy; }
      win.el.style.transform = `translate3d(${win.rect.x}px, ${win.rect.y}px, 0)`;

      // The layout picker at the top edge gets first refusal on the drop: if
      // the pointer is inside it, its cell wins over the plain edge zones.
      const picked = pickedZone();
      const next = picked || zoneAt(ev.clientX, ev.clientY);
      if (next !== zone) {
        zone = next;
        showGhost(zone);
      }
      bus.emit('win:drag', { win, x: ev.clientX, y: ev.clientY, zone });
    },
    onEnd: (moved) => {
      win.el.classList.remove('dragging');
      hideGhost();
      const drop = pickedZone() || zone;
      if (drop) {
        tile(win, drop);
      } else if (moved) {
        win.snapZone = null;
        win.rect = clampRect(win.rect);
        applyRect(win, { animate: true });
      }
      zone = null;
      bus.emit('win:dragend', { win });
      bus.emit('win:update', { win });
    },
  });
}

/* snap.js publishes the cell the pointer is hovering in its drag-time layout
   picker. Reading it through a hook keeps the two modules independent. */
let zonePicker = () => null;
export const setZonePicker = (fn) => { zonePicker = fn || (() => null); };
const pickedZone = () => {
  try { return zonePicker(); } catch { return null; }
};

function beginResize(win, e, dir) {
  focus(win);
  e.stopPropagation();
  const start = { ...win.rect };
  const a = workArea();
  win.el.classList.remove('animate');
  win.el.classList.add('resizing');

  drag(e, {
    cursor: getComputedStyle(e.target).cursor,
    onMove: (dx, dy, ev) => {
      const r = { ...start };
      // Holding ⌥ resizes symmetrically about the centre.
      const sym = ev.altKey;
      const kx = sym ? 2 : 1;
      const ky = sym ? 2 : 1;

      if (dir.includes('e')) r.w = start.w + dx * kx;
      if (dir.includes('s')) r.h = start.h + dy * ky;
      if (dir.includes('w')) { r.w = start.w - dx * kx; r.x = start.x + dx; }
      if (dir.includes('n')) { r.h = start.h - dy * ky; r.y = start.y + dy; }

      const minW = win.def.min?.[0] ?? MIN_W;
      const minH = win.def.min?.[1] ?? MIN_H;
      if (r.w < minW) { if (dir.includes('w')) r.x = start.x + start.w - minW; r.w = minW; }
      if (r.h < minH) { if (dir.includes('n')) r.y = start.y + start.h - minH; r.h = minH; }
      if (r.y < a.y) { r.h += r.y - a.y; r.y = a.y; }
      if (sym) { r.x = start.x - (r.w - start.w) / 2; r.y = start.y - (r.h - start.h) / 2; }

      win.rect = r;
      win.state = 'normal';
      win.snapZone = null;
      win.el.style.transform = `translate3d(${r.x}px, ${r.y}px, 0)`;
      win.el.style.width = r.w + 'px';
      win.el.style.height = r.h + 'px';
      win.api.onResize?.(r);
    },
    onEnd: () => {
      win.el.classList.remove('resizing');
      win.rect = clampRect(win.rect);
      applyRect(win);
      bus.emit('win:update', { win });
    },
  });
}

/* ---------------------------------------------------------------------------
   The window menu — right-click the title bar, or Alt+Space
   -------------------------------------------------------------------------*/
export function systemMenu(win, e) {
  if (!win) return;
  const filled = win.state === 'max' || win.state === 'fullscreen';
  const snapped = filled || win.state === 'tiled';
  const items = [
    { label: 'Restore', icon: 'collapse', disabled: !snapped, action: () => zoom(win) },
    { label: 'Move', icon: 'arrowR', disabled: filled, action: () => keyboardAdjust(win, 'move') },
    { label: 'Size', icon: 'expand', disabled: filled, action: () => keyboardAdjust(win, 'size') },
    { label: 'Minimize', icon: 'minimize', action: () => minimize(win) },
    { label: 'Maximize', icon: 'window', disabled: filled, action: () => maximize(win) },
    '-',
    { label: 'Snap left', key: 'Win+←', action: () => tile(win, 'left') },
    { label: 'Snap right', key: 'Win+→', action: () => tile(win, 'right') },
    { label: 'Full screen', key: 'F11', action: () => toggleFullscreen(win) },
    '-',
    { label: 'Close', key: 'Alt+F4', icon: 'x', danger: true, action: () => close(win) },
  ];
  if (e) return contextMenu(e, items);
  const r = win.el.getBoundingClientRect();
  return openMenu(items, { x: r.left + 8, y: r.top + 34 });
}

/**
 * Keyboard move and size, as the window menu has always offered them: the
 * arrows nudge, Shift nudges by one pixel, Enter keeps the result and Escape
 * puts the window back where it started.
 */
export function keyboardAdjust(win, mode = 'move') {
  if (!win || win.el.dataset.adjust) return;
  const start = { ...win.rect };
  win.el.dataset.adjust = mode;
  focus(win);

  const off = on(window, 'keydown', (ev) => {
    const step = ev.shiftKey ? 1 : 12;
    const r = { ...win.rect };
    switch (ev.key) {
      case 'ArrowLeft': mode === 'move' ? (r.x -= step) : (r.w -= step); break;
      case 'ArrowRight': mode === 'move' ? (r.x += step) : (r.w += step); break;
      case 'ArrowUp': mode === 'move' ? (r.y -= step) : (r.h -= step); break;
      case 'ArrowDown': mode === 'move' ? (r.y += step) : (r.h += step); break;
      case 'Enter': ev.preventDefault(); return finish(true);
      case 'Escape': ev.preventDefault(); return finish(false);
      default: return;
    }
    ev.preventDefault();
    win.state = 'normal';
    win.snapZone = null;
    win.rect = clampRect(r);
    applyRect(win);
    win.api.onResize?.(win.rect);
  }, true);

  function finish(keep) {
    off();
    delete win.el.dataset.adjust;
    if (!keep) {
      win.rect = start;
      applyRect(win, { animate: true });
      win.api.onResize?.(win.rect);
    }
    play(keep ? 'snap' : 'click');
    bus.emit('win:update', { win });
  }
}

/* ---------------------------------------------------------------------------
   Bulk layout commands, offered in the Window menu
   -------------------------------------------------------------------------*/
export function tileAll() {
  const list = visibleWindows();
  if (!list.length) return;
  const a = workArea();
  const g = 8;
  const cols = Math.ceil(Math.sqrt(list.length));
  const rows = Math.ceil(list.length / cols);
  const cw = (a.w - g * (cols + 1)) / cols;
  const ch = (a.h - g * (rows + 1)) / rows;

  list.forEach((win, i) => {
    win.state = 'tiled';
    win.rect = {
      x: a.x + g + (i % cols) * (cw + g),
      y: a.y + g + Math.floor(i / cols) * (ch + g),
      w: cw, h: ch,
    };
    applyRect(win, { animate: true });
  });
  play('snap');
}

export function cascade() {
  const list = visibleWindows();
  const a = workArea();
  list.forEach((win, i) => {
    win.state = 'normal';
    win.rect = clampRect({
      x: a.x + 30 + i * CASCADE,
      y: a.y + 20 + i * CASCADE,
      w: Math.min(760, a.w - 80),
      h: Math.min(520, a.h - 80),
    });
    applyRect(win, { animate: true });
    win.el.style.zIndex = ++zTop;
  });
  play('snap');
}

export function minimizeAll() { visibleWindows().forEach((w) => minimize(w)); }

export function hideApp(appId) {
  windowsOf(appId).filter((w) => w.state !== 'min').forEach((w) => minimize(w));
}

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export function initWindows() {
  root = document.getElementById('windows');
  ghost = document.getElementById('snap-ghost');
  ensureLayers();

  prefs.on('spaces', ensureLayers);
  prefs.on('dockEdge', () => reflow());
  prefs.on('dockSize', () => reflow());
  prefs.on('dockAutohide', () => reflow());
  // Switching shells changes what the work area is, so everything has to be
  // re-derived: a window flush with the taskbar must not stay flush with a dock.
  prefs.on('shell', () => { wins.forEach(syncChrome); reflow(); });
  prefs.on('taskbarSize', () => reflow());
  prefs.on('taskbarAutohide', () => reflow());

  // Crossing the breakpoint re-lays every window: entering compact mode they
  // all fill the screen, leaving it they get a real rectangle back.
  bus.on('compact:change', () => {
    wins.forEach((win, i) => {
      if (isCompact()) {
        // Remember where it was so widening the window puts it back.
        win.deskRect = win.deskRect || { ...win.rect };
        win.rect = compactRect();
      } else {
        // A window opened on a phone has no desktop geometry to return to;
        // give it the size its app asks for rather than leaving it maximised.
        win.rect = win.deskRect
          ? clampRect(win.deskRect)
          : defaultRect(win.def, (i % 6) * CASCADE - CASCADE * 2);
        win.deskRect = null;
      }
      applyRect(win, { animate: true });
      win.api.onResize?.(win.rect);
    });
  });

  let last = { w: window.innerWidth, h: window.innerHeight };
  window.addEventListener('resize', () => {
    const now = { w: window.innerWidth, h: window.innerHeight };
    const sx = now.w / last.w;
    const sy = now.h / last.h;
    last = now;
    wins.forEach((win) => {
      if (isCompact() && win.state !== 'fullscreen') {
        win.rect = compactRect();
      } else if (win.state === 'fullscreen') {
        win.rect = { x: 0, y: 0, w: now.w, h: now.h };
      } else if (win.state === 'max' || win.state === 'tiled') {
        // Re-derive snapped geometry rather than scaling it: a window that was
        // filling the left half must still fill the left half afterwards.
        win.rect = zoneRect(win.snapZone || 'max') || zoneRect('max');
      } else {
        win.rect = clampRect({
          x: Math.round(win.rect.x * sx),
          y: Math.round(win.rect.y * sy),
          w: win.rect.w, h: win.rect.h,
        });
      }
      applyRect(win);
      win.api.onResize?.(win.rect);
    });
    positionLayers(false);
  });
}

/** Re-clamp everything after the work area changes (dock or taskbar moved). */
export function reflow() {
  wins.forEach((win) => {
    if (win.state === 'max' || win.state === 'tiled') {
      win.rect = zoneRect(win.snapZone || 'max') || zoneRect('max');
    } else {
      win.rect = clampRect(win.rect);
    }
    applyRect(win, { animate: true });
    win.api.onResize?.(win.rect);
  });
}

export const wm = {
  open, close, closeApp, focus, minimize, restore, toggleMinimize, zoom,
  maximize, restoreDown, unsnap, snapDirection, systemMenu, keyboardAdjust,
  enterFullscreen, exitFullscreen, toggleFullscreen, tile, tileAll, cascade,
  minimizeAll, hideApp, gotoSpace, addSpace, removeSpace, moveToSpace,
  currentSpace, spaceCount, focusedWindow, allWindows, windowsOf,
  visibleWindows, workArea, zoneRect, complementZones, reflow, syncChrome,
  setZonePicker, initWindows, layersOf: () => layers,
};
