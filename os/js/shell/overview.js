/* ============================================================================
   Overview  (F3 / ⌃↑)

   Shows every window of the current space at once, plus a strip of spaces you
   can switch to or drag windows onto.

   The windows you see are the *real* windows, transformed down in place — not
   screenshots. A canvas keeps animating, a video keeps playing, and returning
   is a transform back rather than a repaint. Rasterising DOM would have been
   easier and would have looked immediately fake.
   ========================================================================== */

import { h, fill, on, clamp, drag } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { isWin } from '../core/store.js';
import { glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { wm } from './windows.js';
import { wallpaperThumb } from './wallpaper.js';

let overlay = null;
let staged = [];        // { win, prevTransform, prevZ, label }
let stageEl = null;
let spacesEl = null;

const GAP = 22;

/* ---------------------------------------------------------------------------
   Layout: a grid sized so every window fits, biased toward wide cells because
   windows are wider than they are tall.
   -------------------------------------------------------------------------*/
function computeLayout(count, area) {
  let best = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cw = (area.w - GAP * (cols + 1)) / cols;
    const ch = (area.h - GAP * (rows + 1)) / rows;
    if (cw <= 40 || ch <= 40) continue;
    // Prefer cells closest to 16:10, and penalise very unbalanced grids.
    const ratio = cw / ch;
    const score = -Math.abs(Math.log(ratio / 1.6)) - Math.abs(cols - rows) * 0.06;
    if (!best || score > best.score) best = { cols, rows, cw, ch, score };
  }
  return best || { cols: count, rows: 1, cw: area.w / count, ch: area.h };
}

function layoutWindows() {
  const wins = wm.visibleWindows();
  const stageRect = stageEl.getBoundingClientRect();
  const area = { x: stageRect.left, y: stageRect.top, w: stageRect.width - 20, h: stageRect.height - 20 };

  if (!wins.length) {
    fill(stageEl, h('div.ov-empty', isWin() ? 'No open windows' : 'No windows on this space'));
    return;
  }

  const { cols, cw, ch } = computeLayout(wins.length, area);

  wins.forEach((win, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    // Fit the window inside its cell, never scaling above 1:1.
    const scale = Math.min(cw / win.rect.w, ch / win.rect.h, 1);
    const w = win.rect.w * scale;
    const hgt = win.rect.h * scale;
    const cellX = area.x + GAP + col * (cw + GAP) + (cw - w) / 2;
    const cellY = area.y + GAP + row * (ch + GAP) + (ch - hgt) / 2;

    const entry = staged.find((s) => s.win === win);
    if (!entry) return;
    win.el.style.transition = 'transform var(--d-slow) var(--e-decel)';
    win.el.style.transform = `translate3d(${cellX}px, ${cellY}px, 0) scale(${scale})`;
    win.el.style.zIndex = 7100 + i;

    Object.assign(entry.label.style, {
      left: cellX + 'px',
      top: (cellY + hgt + 6) + 'px',
      width: w + 'px',
    });
  });
}

/* ---------------------------------------------------------------------------
   Spaces strip
   -------------------------------------------------------------------------*/
function renderSpaces() {
  const count = wm.spaceCount();
  const active = wm.currentSpace();
  const kids = [];

  for (let i = 0; i < count; i++) {
    const thumb = h('div.ov-space' + (i === active ? '.on' : ''), {
      style: { backgroundImage: `url(${wallpaperThumb()})` },
      dataset: { space: i },
      onclick: () => { wm.gotoSpace(i); refresh(); },
      onpointerenter: (e) => e.currentTarget.classList.add('hovering'),
      onpointerleave: (e) => e.currentTarget.classList.remove('hovering'),
    },
      h('div.ovs-label', (isWin() ? 'Desktop ' : 'Space ') + (i + 1)),
      count > 1 ? h('button.ovs-close', {
        'aria-label': (isWin() ? 'Close desktop ' : 'Close space ') + (i + 1),
        onclick: (e) => { e.stopPropagation(); wm.removeSpace(i); refresh(); },
      }, glyph('x', 10, { weight: 2.4 })) : null,
    );
    kids.push(thumb);
  }

  if (count < 6) {
    kids.push(h('div.ov-add', {
      'aria-label': isWin() ? 'New desktop' : 'Add space',
      onclick: () => { wm.addSpace(); refresh(); play('snap'); },
    }, glyph('plus', 22)));
  }

  fill(spacesEl, ...kids);
}

/** Which space thumbnail is under this point, if any. */
function spaceAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest('.ov-space');
  return el ? Number(el.dataset.space) : null;
}

/* ---------------------------------------------------------------------------
   Staging: pull windows into the overview, and put them back afterwards
   -------------------------------------------------------------------------*/
function stage() {
  staged = wm.visibleWindows().map((win) => {
    const label = h('div.ovt-label', win.title);
    const entry = {
      win,
      prevTransform: win.el.style.transform,
      prevZ: win.el.style.zIndex,
      prevTransition: win.el.style.transition,
      label,
    };

    win.el.classList.add('ov-staged');
    win.el.style.pointerEvents = 'none';

    // A transparent hit layer over each window: clicking selects, dragging
    // throws the window onto another space.
    const hit = h('div.ov-hit', {
      onclick: () => selectWindow(win),
      onpointerdown: (e) => beginThrow(e, win),
    });
    entry.hit = hit;
    stageEl.appendChild(hit);
    stageEl.appendChild(label);
    return entry;
  });

  // Hit layers track their window each frame while the layout settles.
  requestAnimationFrame(syncHits);
}

function syncHits() {
  if (!overlay) return;
  staged.forEach(({ win, hit }) => {
    const r = win.el.getBoundingClientRect();
    Object.assign(hit.style, {
      left: r.left + 'px', top: r.top + 'px',
      width: r.width + 'px', height: r.height + 'px',
    });
  });
  requestAnimationFrame(syncHits);
}

function beginThrow(e, win) {
  const startRect = win.el.getBoundingClientRect();
  let dragging = false;
  let dropSpace = null;

  drag(e, {
    onMove: (dx, dy, ev) => {
      dragging = true;
      win.el.style.transition = 'none';
      const base = win.el.style.transform;
      win.el.style.transform = base.includes('translate3d')
        ? base.replace(/translate3d\(([^)]+)\)/, (_, args) => {
            const [x, y, z] = args.split(',').map((s) => parseFloat(s));
            return `translate3d(${x + dx}px, ${y + dy}px, ${z || 0}px)`;
          })
        : `translate3d(${dx}px, ${dy}px, 0)`;
      win.el._dragBase ??= base;
      win.el.style.transform = win.el._dragBase.replace(
        /translate3d\(([^)]+)\)/,
        (_, args) => {
          const parts = args.split(',').map((s) => parseFloat(s));
          return `translate3d(${parts[0] + dx}px, ${parts[1] + dy}px, 0)`;
        });

      const over = spaceAt(ev.clientX, ev.clientY);
      if (over !== dropSpace) {
        dropSpace = over;
        spacesEl.querySelectorAll('.ov-space').forEach((n) =>
          n.classList.toggle('drop', Number(n.dataset.space) === over));
      }
    },
    onEnd: () => {
      win.el._dragBase = null;
      spacesEl.querySelectorAll('.ov-space').forEach((n) => n.classList.remove('drop'));
      if (dragging && dropSpace != null && dropSpace !== win.space) {
        wm.moveToSpace(win, dropSpace);
        play('snap');
        refresh();
      } else {
        layoutWindows();
      }
      if (!dragging) selectWindow(win);
    },
  });
  void startRect;
}

function unstage() {
  staged.forEach(({ win, prevTransform, prevZ, prevTransition, label, hit }) => {
    win.el.classList.remove('ov-staged');
    win.el.style.pointerEvents = '';
    win.el.style.transition = 'transform var(--d-slow) var(--e-decel)';
    win.el.style.transform = prevTransform;
    win.el.style.zIndex = prevZ;
    setTimeout(() => { win.el.style.transition = prevTransition || ''; }, 420);
    label.remove();
    hit.remove();
  });
  staged = [];
}

function selectWindow(win) {
  close();
  wm.focus(win);
}

function refresh() {
  unstage();
  renderSpaces();
  stage();
  requestAnimationFrame(layoutWindows);
}

/* ---------------------------------------------------------------------------
   Open / close
   -------------------------------------------------------------------------*/
export const isOpen = () => !!overlay;

export function open() {
  if (overlay) return close();

  spacesEl = h('div.ov-spaces');
  stageEl = h('div.ov-stage');
  overlay = h('div#overview', {
    onclick: (e) => { if (e.target === overlay || e.target === stageEl) close(); },
  }, spacesEl, stageEl);

  const screen = document.getElementById('screen');
  screen.appendChild(overlay);
  screen.dataset.overview = '1';
  renderSpaces();
  stage();
  requestAnimationFrame(layoutWindows);
  play('maximize');

  overlay._off = [
    on(window, 'resize', () => { renderSpaces(); layoutWindows(); }),
    on(window, 'keydown', onKey, true),
  ];
}

function onKey(e) {
  if (!overlay) return;
  if (e.key === 'Escape' || e.key === 'F3') { e.preventDefault(); close(); }
  if (e.key === 'ArrowRight' && e.ctrlKey) { e.preventDefault(); wm.gotoSpace(wm.currentSpace() + 1); refresh(); }
  if (e.key === 'ArrowLeft' && e.ctrlKey) { e.preventDefault(); wm.gotoSpace(wm.currentSpace() - 1); refresh(); }
}

export function close() {
  if (!overlay) return;
  const el = overlay;
  el._off?.forEach((off) => off());
  unstage();
  overlay = null;
  const screen = document.getElementById('screen');
  // Hold the stage above the scrim until the windows have flown home, or the
  // last frame of the return animation snaps behind the fading overlay.
  setTimeout(() => { delete screen.dataset.overview; }, 240);
  el.classList.add('closing');
  setTimeout(() => el.remove(), 220);
}

export function toggle() { return overlay ? close() : open(); }

export function initOverview() {
  bus.on('open:overview', () => toggle());
}
