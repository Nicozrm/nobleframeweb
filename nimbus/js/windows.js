/* ============================================================================
   NIMBUS — window manager

   Windows are absolutely positioned and moved with `transform: translate3d()`
   so a drag never triggers layout. Each one keeps a `rect` in CSS pixels; the
   DOM is written from it, never read back.

   Snapping comes in two forms, both from Windows 11:
     · Aero snap  — drag a window to an edge or corner, a preview appears,
                    release to fill that region.
     · Snap layouts — hover the maximise button and pick a zone from a menu of
                    layouts. This is the better interaction and the one most
                    people never discover.
   ========================================================================== */

import { h, on, clamp, uid, drag, raf, icon, bus, prefs } from './core.js';
import { play } from './sound.js';

const MIN_W = 320;
const MIN_H = 200;
const CASCADE = 28;
const EDGE = 12;            // px from a screen edge that arms Aero snap

let root = null;
const wins = [];
let focused = null;
let zTop = 100;
let cascade = 0;
let preview = null;         // the translucent snap target
let compact = false;

export const isCompact = () => compact;
export function setCompact(v) {
  if (compact === v) return;
  compact = v;
  document.getElementById('shell')?.toggleAttribute('data-compact', v);
  wins.forEach((win) => {
    if (compact) {
      win.deskRect = win.deskRect || { ...win.rect };
      win.rect = workArea();
      win.state = 'max';
    } else {
      win.rect = win.deskRect ? clampRect(win.deskRect) : defaultRect(win.app);
      win.deskRect = null;
      win.state = 'normal';
    }
    apply(win, true);
    win.api.onResize?.(win.rect);
  });
  bus.emit('wm:change');
}

/* ---------------------------------------------------------------------------
   Geometry
   -------------------------------------------------------------------------*/

/** Everything above the taskbar. */
export function workArea() {
  const bar = parseFloat(getComputedStyle(document.documentElement)
    .getPropertyValue('--taskbar-h')) || 48;
  return { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight - bar };
}

function clampRect(r) {
  const a = workArea();
  const w = clamp(r.w, MIN_W, a.w);
  const hh = clamp(r.h, MIN_H, a.h);
  return {
    w, h: hh,
    // The title bar must stay grabbable: never let it leave the work area.
    x: clamp(r.x, -w + 140, a.w - 140),
    y: clamp(r.y, 0, a.h - 40),
  };
}

function defaultRect(app) {
  const a = workArea();
  const [dw, dh] = app.size || [900, 600];
  const w = Math.min(dw, a.w - 48);
  const hgt = Math.min(dh, a.h - 48);
  const off = (cascade++ % 6) * CASCADE;
  return clampRect({
    x: Math.round((a.w - w) / 2 + off - CASCADE * 2),
    y: Math.round((a.h - hgt) / 2 + off - CASCADE * 2),
    w, h: hgt,
  });
}

function apply(win, animate = false) {
  const { el, rect } = win;
  el.classList.toggle('animating', animate && prefs.get('animations'));
  el.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  el.style.width = rect.w + 'px';
  el.style.height = rect.h + 'px';
  if (animate) {
    clearTimeout(win._animTimer);
    win._animTimer = setTimeout(() => el.classList.remove('animating'), 340);
  }
}

/* ---------------------------------------------------------------------------
   Snap zones

   Each layout is a set of fractional rectangles over the work area. The same
   descriptions drive the snap-layout menu, the Aero previews and the result.
   -------------------------------------------------------------------------*/

const LAYOUTS = [
  { id: 'halves', zones: [[0, 0, .5, 1], [.5, 0, .5, 1]] },
  { id: 'wide-left', zones: [[0, 0, 2 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { id: 'thirds', zones: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
  { id: 'quarters', zones: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]] },
  // The last two are offered only on a wide display, the way Windows does it —
  // a 1366px panel has no business being split into a 25% column.
  { id: 'left-stack', wide: true, zones: [[0, 0, .5, 1], [.5, 0, .5, .5], [.5, .5, .5, .5]] },
  { id: 'centre-wide', wide: true, zones: [[0, 0, .25, 1], [.25, 0, .5, 1], [.75, 0, .25, 1]] },
];

/** Layouts worth offering at the current width. */
const layoutsForScreen = () =>
  LAYOUTS.filter((l) => !l.wide || window.innerWidth >= 1600);

const GAP = 4;

function zoneRect([fx, fy, fw, fh]) {
  const a = workArea();
  return {
    x: Math.round(a.x + fx * a.w) + (fx > 0 ? GAP / 2 : GAP),
    y: Math.round(a.y + fy * a.h) + (fy > 0 ? GAP / 2 : GAP),
    w: Math.round(fw * a.w) - (fx > 0 && fx + fw < 1 ? GAP : GAP * 1.5),
    h: Math.round(fh * a.h) - (fy > 0 && fy + fh < 1 ? GAP : GAP * 1.5),
  };
}

/** Which Aero region, if any, a pointer at (x, y) is arming. */
function aeroZone(x, y) {
  const a = workArea();
  const top = y <= EDGE;
  const left = x <= EDGE;
  const right = x >= a.w - EDGE;
  const bottom = y >= a.h - EDGE;

  if (top && left) return [0, 0, .5, .5];
  if (top && right) return [.5, 0, .5, .5];
  if (bottom && left) return [0, .5, .5, .5];
  if (bottom && right) return [.5, .5, .5, .5];
  if (top) return 'max';
  if (left) return [0, 0, .5, 1];
  if (right) return [.5, 0, .5, 1];
  return null;
}

function showPreview(rect) {
  if (!preview) return;
  preview.classList.add('on');
  preview.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  preview.style.width = rect.w + 'px';
  preview.style.height = rect.h + 'px';
}

function hidePreview() {
  preview?.classList.remove('on');
}

/* ---------------------------------------------------------------------------
   Lifecycle
   -------------------------------------------------------------------------*/

export function open(app, opts = {}) {
  if (app.singleton) {
    const existing = wins.find((w) => w.appId === app.id);
    if (existing) {
      if (existing.state === 'min') restore(existing);
      else focus(existing);
      if (opts.arg != null) existing.api.setArg?.(opts.arg);
      return existing;
    }
  }

  const win = {
    id: uid('win'),
    appId: app.id,
    app,
    title: opts.title || app.name,
    rect: compact ? workArea() : defaultRect(app),
    restoreRect: null,
    deskRect: null,
    state: compact ? 'max' : 'normal',
    api: {},
  };

  /* --- chrome ----------------------------------------------------------- */
  const caption = h('div.caption',
    h('div.caption-icon', icon(app.icon, 16, { weight: 1.6 })),
    h('div.caption-title', win.title),
  );

  const btn = (cls, glyph, label, fn, extra) =>
    h('button.cap-btn.' + cls, {
      type: 'button',
      'aria-label': label,
      title: label,
      onclick: (e) => { e.stopPropagation(); fn(); },
      onpointerdown: (e) => e.stopPropagation(),
      ...extra,
    }, icon(glyph, 12, { weight: 1.3 }));

  const maxBtn = btn('max', 'maximise', 'Maximise', () => toggleMax(win));
  const controls = h('div.cap-controls',
    btn('min', 'minimise', 'Minimise', () => minimise(win)),
    maxBtn,
    btn('close', 'close', 'Close', () => close(win)),
  );

  const bar = h('div.titlebar', caption, h('div.cap-drag'), controls);
  const body = h('div.win-body' + (app.plainBody ? '.plain' : ''));

  const el = h('div.window' + (app.mica === false ? '' : '.mica'), {
    dataset: { app: app.id, win: win.id },
    role: 'dialog',
    'aria-label': win.title,
  },
    bar, body,
    ...['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((d) =>
      h('div.grip.' + d, { dataset: { dir: d } })),
  );

  Object.assign(win, { el, bodyEl: body, barEl: bar, captionEl: caption, maxBtn });

  win.setTitle = (t) => {
    win.title = t;
    caption.querySelector('.caption-title').textContent = t;
    el.setAttribute('aria-label', t);
    bus.emit('wm:change');
  };

  /* --- interaction ------------------------------------------------------ */
  on(el, 'pointerdown', () => focus(win), true);

  bar.addEventListener('pointerdown', (e) => {
    if (compact || e.button !== 0 || e.target.closest('.cap-btn')) return;
    beginDrag(win, e);
  });
  bar.addEventListener('dblclick', (e) => {
    if (compact || e.target.closest('.cap-btn')) return;
    toggleMax(win);
  });

  el.querySelectorAll('.grip').forEach((g) => {
    g.addEventListener('pointerdown', (e) => {
      if (compact || win.state !== 'normal') return;
      beginResize(win, e, g.dataset.dir);
    });
  });

  attachSnapMenu(win, maxBtn);

  apply(win);
  el.classList.add('opening');
  root.appendChild(el);
  wins.push(win);
  focus(win);

  try {
    win.cleanup = app.launch?.(win, opts.arg) || null;
  } catch (err) {
    console.error('[app:' + app.id + ']', err);
    body.appendChild(h('div.app-crash',
      h('h3', 'This app did not start'),
      h('p', String(err && err.message || err)),
    ));
  }

  play('open');
  bus.emit('wm:open', { win });
  bus.emit('wm:change');
  return win;
}

export function close(win) {
  const i = wins.indexOf(win);
  if (i < 0) return;
  wins.splice(i, 1);

  try { win.cleanup?.(); } catch (err) { console.error('[app cleanup]', err); }

  play('close');
  win.el.classList.add('closing');
  const done = () => win.el.remove();
  if (prefs.get('animations')) setTimeout(done, 150);
  else done();

  if (focused === win) {
    focused = null;
    const next = wins.filter((w) => w.state !== 'min').pop();
    if (next) focus(next);
  }
  bus.emit('wm:close', { win });
  bus.emit('wm:change');
}

export function focus(win) {
  if (!win || win === focused) return;
  focused?.el.classList.remove('key');
  focused = win;
  win.el.classList.add('key');
  win.el.style.zIndex = ++zTop;
  bus.emit('wm:focus', { win });
  bus.emit('wm:change');
}

export function minimise(win) {
  if (win.state === 'min') return;
  play('minimise');
  win.beforeMin = win.state;
  win.state = 'min';
  win.el.classList.add('minimised');
  if (focused === win) {
    focused = null;
    win.el.classList.remove('key');
    const next = wins.filter((w) => w.state !== 'min').pop();
    if (next) focus(next);
  }
  bus.emit('wm:change');
}

export function restore(win) {
  play('restore');
  win.state = win.beforeMin || 'normal';
  win.el.classList.remove('minimised');
  apply(win, true);
  focus(win);
  bus.emit('wm:change');
}

export function toggleMax(win) {
  if (win.state === 'max' || win.state === 'snapped') {
    if (compact) return;
    win.state = 'normal';
    win.rect = clampRect(win.restoreRect || win.rect);
  } else {
    win.restoreRect = { ...win.rect };
    win.state = 'max';
    win.rect = workArea();
  }
  win.el.classList.toggle('maximised', win.state === 'max');
  win.maxBtn.replaceChildren(icon(win.state === 'max' ? 'restore' : 'maximise', 12, { weight: 1.3 }));
  win.maxBtn.title = win.state === 'max' ? 'Restore' : 'Maximise';
  apply(win, true);
  win.api.onResize?.(win.rect);
  bus.emit('wm:change');
}

/** Put a window into one of the layout zones. */
export function snapTo(win, zone) {
  if (win.state === 'normal') win.restoreRect = { ...win.rect };
  win.state = 'snapped';
  win.rect = zoneRect(zone);
  play('snap');
  win.el.classList.remove('maximised');
  win.maxBtn.replaceChildren(icon('restore', 12, { weight: 1.3 }));
  apply(win, true);
  win.api.onResize?.(win.rect);
  focus(win);
  bus.emit('wm:change');
}

/* ---------------------------------------------------------------------------
   Drag, with Aero snap
   -------------------------------------------------------------------------*/

function beginDrag(win, e) {
  // Dragging a maximised window tears it off, keeping the grab point at the
  // same fraction along the title bar it started at.
  let start = { ...win.rect };
  if (win.state === 'max' || win.state === 'snapped') {
    const ratio = (e.clientX - win.rect.x) / win.rect.w;
    const r = win.restoreRect || defaultRect(win.app);
    start = { ...r, x: Math.round(e.clientX - ratio * r.w), y: Math.max(0, e.clientY - 18) };
    win.state = 'normal';
    win.rect = start;
    win.el.classList.remove('maximised');
    win.maxBtn.replaceChildren(icon('maximise', 12, { weight: 1.3 }));
    apply(win);
  }

  let armed = null;
  focus(win);

  drag(e, {
    onMove(dx, dy, ev) {
      win.rect = { ...start, x: start.x + dx, y: Math.max(0, start.y + dy) };
      apply(win);

      const zone = aeroZone(ev.clientX, ev.clientY);
      if (JSON.stringify(zone) !== JSON.stringify(armed)) {
        armed = zone;
        if (!zone) hidePreview();
        else showPreview(zone === 'max' ? workArea() : zoneRect(zone));
      }
    },
    onEnd() {
      hidePreview();
      if (armed === 'max') {
        win.restoreRect = { ...start };
        win.state = 'normal';
        toggleMax(win);
      } else if (armed) {
        win.restoreRect = { ...start };
        snapTo(win, armed);
      } else {
        win.rect = clampRect(win.rect);
        apply(win);
      }
      win.api.onResize?.(win.rect);
      bus.emit('wm:change');
    },
  });
}

/* ---------------------------------------------------------------------------
   Resize
   -------------------------------------------------------------------------*/

function beginResize(win, e, dir) {
  const start = { ...win.rect };
  focus(win);

  drag(e, {
    cursor: getComputedStyle(e.currentTarget).cursor,
    onMove(dx, dy) {
      const r = { ...start };
      if (dir.includes('e')) r.w = start.w + dx;
      if (dir.includes('s')) r.h = start.h + dy;
      if (dir.includes('w')) { r.w = start.w - dx; r.x = start.x + dx; }
      if (dir.includes('n')) { r.h = start.h - dy; r.y = start.y + dy; }

      // Clamp against the minimum without letting the far edge drift.
      if (r.w < MIN_W) { if (dir.includes('w')) r.x = start.x + start.w - MIN_W; r.w = MIN_W; }
      if (r.h < MIN_H) { if (dir.includes('n')) r.y = start.y + start.h - MIN_H; r.h = MIN_H; }
      if (r.y < 0) { r.h += r.y; r.y = 0; }

      win.rect = r;
      apply(win);
    },
    onEnd() {
      win.api.onResize?.(win.rect);
      bus.emit('wm:change');
    },
  });
}

/* ---------------------------------------------------------------------------
   Snap layouts — the flyout under the maximise button
   -------------------------------------------------------------------------*/

let snapMenu = null;
let snapTimer = 0;

function attachSnapMenu(win, button) {
  const show = () => {
    clearTimeout(snapTimer);
    if (compact) return;
    snapTimer = setTimeout(() => openSnapMenu(win, button), 380);
  };
  const hide = () => {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      if (!snapMenu?.matches(':hover')) closeSnapMenu();
    }, 240);
  };
  on(button, 'pointerenter', show);
  on(button, 'pointerleave', hide);
}

function openSnapMenu(win, button) {
  closeSnapMenu();

  snapMenu = h('div.snap-menu.acrylic', { role: 'menu', 'aria-label': 'Snap layouts' },
    ...layoutsForScreen().map((layout) =>
      h('div.snap-layout', { dataset: { layout: layout.id } },
        ...layout.zones.map((zone) =>
          h('button.snap-zone', {
            type: 'button',
            'aria-label': 'Snap to this position',
            style: {
              left: (zone[0] * 100) + '%',
              top: (zone[1] * 100) + '%',
              width: (zone[2] * 100) + '%',
              height: (zone[3] * 100) + '%',
            },
            onclick: () => { snapTo(win, zone); closeSnapMenu(); },
          }))),
    ),
  );

  document.getElementById('shell').appendChild(snapMenu);

  const r = button.getBoundingClientRect();
  const m = snapMenu.getBoundingClientRect();
  snapMenu.style.left = Math.round(clamp(r.left + r.width / 2 - m.width / 2, 8, window.innerWidth - m.width - 8)) + 'px';
  snapMenu.style.top = Math.round(r.bottom + 6) + 'px';

  on(snapMenu, 'pointerleave', () => closeSnapMenu());
}

export function closeSnapMenu() {
  clearTimeout(snapTimer);
  snapMenu?.remove();
  snapMenu = null;
}

/* ---------------------------------------------------------------------------
   Queries, used by the taskbar and Task View
   -------------------------------------------------------------------------*/

export const all = () => wins.slice();
export const ofApp = (id) => wins.filter((w) => w.appId === id);
export const focusedWindow = () => focused;

export function closeApp(id) {
  ofApp(id).forEach(close);
}

/** Win+D — minimise everything, or bring it all back. */
let peeked = [];
export function toggleDesktop() {
  const visible = wins.filter((w) => w.state !== 'min');
  if (visible.length) {
    peeked = visible;
    visible.forEach(minimise);
  } else {
    peeked.forEach((w) => wins.includes(w) && restore(w));
    peeked = [];
  }
}

/* ---------------------------------------------------------------------------
   Init
   -------------------------------------------------------------------------*/

export function initWindows() {
  root = document.getElementById('windows');
  preview = document.getElementById('snap-preview');

  const reflow = raf(() => {
    const a = workArea();
    wins.forEach((win) => {
      if (compact || win.state === 'max') win.rect = a;
      else if (win.state === 'snapped') win.rect = clampRect(win.rect);
      else win.rect = clampRect(win.rect);
      apply(win);
      win.api.onResize?.(win.rect);
    });
  });

  on(window, 'resize', reflow);
  bus.on('taskbar:resize', reflow);
}

export const wm = {
  open, close, focus, minimise, restore, toggleMax, snapTo,
  all, ofApp, focusedWindow, closeApp, toggleDesktop, workArea, isCompact,
};
