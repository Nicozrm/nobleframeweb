/* ============================================================================
   Snapping — layout picker, drag zones, snap assist, snap groups

   Three separate affordances lead to the same place, which is why snapping
   feels like a system feature rather than a trick:

     · hover the maximise button and a picker drops out of it,
     · drag a window to the top of the screen and the same picker meets it,
     · once a window has taken a zone, the space that is left over offers to be
       filled by another window.

   The geometry itself belongs to the window manager — this module only ever
   decides *which* zone, then asks. LAYOUTS is therefore pure description: each
   cell is a fractional rectangle for drawing plus the zone it stands for.
   ========================================================================== */

import { h, on, clamp } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, isWin } from '../core/store.js';
import { appIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { wm } from './windows.js';

/* cell = [x, y, w, h, zone] in fractions of the work area */
export const LAYOUTS = [
  { id: 'halves', cells: [[0, 0, 0.5, 1, 'left'], [0.5, 0, 0.5, 1, 'right']] },
  { id: 'thirds', cells: [[0, 0, 1 / 3, 1, 'l3'], [1 / 3, 0, 1 / 3, 1, 'c3'], [2 / 3, 0, 1 / 3, 1, 'r3']] },
  { id: 'wide-left', cells: [[0, 0, 2 / 3, 1, 'l23'], [2 / 3, 0, 1 / 3, 1, 'r3']] },
  { id: 'wide-right', cells: [[0, 0, 1 / 3, 1, 'l3'], [1 / 3, 0, 2 / 3, 1, 'r23']] },
  { id: 'quarters', cells: [[0, 0, 0.5, 0.5, 'tl'], [0.5, 0, 0.5, 0.5, 'tr'], [0, 0.5, 0.5, 0.5, 'bl'], [0.5, 0.5, 0.5, 0.5, 'br']] },
  { id: 'left-plus-stack', cells: [[0, 0, 2 / 3, 1, 'lwide'], [2 / 3, 0, 1 / 3, 0.5, 'rtop'], [2 / 3, 0.5, 1 / 3, 0.5, 'rbot']] },
];

/* Narrow displays get the subset that still leaves usable columns. */
const availableLayouts = () =>
  (window.innerWidth < 1100
    ? LAYOUTS.filter((l) => ['halves', 'quarters'].includes(l.id))
    : LAYOUTS);

let picker = null;          // the flyout element, when open
let pickerFor = null;       // the window it belongs to
let hoverZone = null;       // cell under the pointer while dragging
let hoverTimer = 0;
let assist = null;
let groups = [];            // [{ id, members: [{ win, zone }] }]

/* ---------------------------------------------------------------------------
   Drawing one layout option
   -------------------------------------------------------------------------*/
function layoutTile(layout, { onPick, onPreview }) {
  const cells = layout.cells.map((c, i) =>
    h('span.sl-cell', {
      dataset: { zone: c[4], index: i },
      style: {
        left: (c[0] * 100) + '%',
        top: (c[1] * 100) + '%',
        width: (c[2] * 100) + '%',
        height: (c[3] * 100) + '%',
      },
      onpointerenter: () => onPreview?.(c[4]),
      onclick: (e) => { e.stopPropagation(); onPick?.(c[4]); },
    }));
  return h('div.sl-tile', { dataset: { layout: layout.id } }, ...cells);
}

/* ---------------------------------------------------------------------------
   The picker that drops out of the maximise button
   -------------------------------------------------------------------------*/
export function openPicker(win, anchor) {
  if (!isWin() || !prefs.get('snapLayouts')) return null;
  closePicker();
  pickerFor = win;

  picker = h('div.snap-picker.acrylic', {
    onpointerenter: cancelClose,
    onpointerleave: () => scheduleClose(220),
  },
    ...availableLayouts().map((layout) => layoutTile(layout, {
      onPreview: (zone) => preview(zone),
      onPick: (zone) => { closePicker(); hidePreview(); wm.tile(win, zone); },
    })),
  );
  picker.addEventListener('pointerleave', hidePreview);

  document.getElementById('screen').appendChild(picker);

  const r = anchor.getBoundingClientRect();
  const w = picker.offsetWidth;
  picker.style.left = Math.round(clamp(r.left + r.width / 2 - w / 2, 8, window.innerWidth - w - 8)) + 'px';
  picker.style.top = Math.round(r.bottom) + 'px';
  requestAnimationFrame(() => picker?.classList.add('in'));

  picker._off = [
    on(window, 'keydown', (e) => { if (e.key === 'Escape') { closePicker(); hidePreview(); } }, true),
    on(window, 'pointerdown', (e) => {
      if (!picker?.contains(e.target) && !e.target.closest('.cap.max')) { closePicker(); hidePreview(); }
    }, true),
  ];
  return picker;
}

/* Closing is deliberately slow to trigger. The pointer has to travel from the
   maximise button into the flyout, and on the way it crosses the window's own
   title bar — a short fuse there would snatch the picker away mid-reach, which
   is the single most common way this control is got wrong. */
function scheduleClose(delay = 520) {
  if (!picker) return;
  clearTimeout(picker._leave);
  picker._leave = setTimeout(() => { closePicker(); hidePreview(); }, delay);
}

function cancelClose() {
  if (picker) clearTimeout(picker._leave);
}

export function closePicker() {
  if (!picker) return;
  const el = picker;
  el._off?.forEach((off) => off());
  clearTimeout(el._leave);
  picker = null;
  pickerFor = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 140);
}

export const pickerOpen = () => !!picker;

/* ---------------------------------------------------------------------------
   Zone preview
   A ghost of the target zone, drawn with the window manager's own geometry so
   the preview and the result cannot disagree.
   -------------------------------------------------------------------------*/
let ghost = null;

function preview(zone) {
  const r = wm.zoneRect(zone);
  if (!r) return hidePreview();
  if (!ghost) {
    ghost = h('div#zone-ghost');
    document.getElementById('screen').appendChild(ghost);
  }
  Object.assign(ghost.style, {
    transform: `translate3d(${r.x}px, ${r.y}px, 0)`,
    width: r.w + 'px',
    height: r.h + 'px',
  });
  requestAnimationFrame(() => ghost?.classList.add('on'));
}

function hidePreview() {
  ghost?.classList.remove('on');
}

/* ---------------------------------------------------------------------------
   The bar that meets a window dragged to the top edge
   -------------------------------------------------------------------------*/
let dragBar = null;

function showDragBar() {
  if (dragBar || !prefs.get('snapLayouts')) return;
  dragBar = h('div.snap-dragbar.acrylic',
    ...availableLayouts().map((layout) => layoutTile(layout, {
      onPreview: (zone) => { hoverZone = zone; preview(zone); },
    })),
  );
  document.getElementById('screen').appendChild(dragBar);
  requestAnimationFrame(() => dragBar?.classList.add('in'));
}

function hideDragBar() {
  hoverZone = null;
  if (!dragBar) return;
  const el = dragBar;
  dragBar = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}

/**
 * While a window is being dragged, the bar appears once the pointer reaches the
 * top of the screen and disappears when it leaves — but only after a short
 * grace period, so a hand that overshoots by a few pixels does not lose it.
 */
function onWindowDrag({ x, y }) {
  if (!isWin() || !prefs.get('snapLayouts')) return;
  const inReach = y <= 6 || (dragBar && y <= dragBar.getBoundingClientRect().bottom + 24);

  if (inReach) {
    clearTimeout(hoverTimer);
    showDragBar();
    if (dragBar) {
      const cell = document.elementFromPoint(x, y)?.closest('.sl-cell');
      const zone = cell?.dataset.zone || null;
      if (zone !== hoverZone) {
        hoverZone = zone;
        dragBar.querySelectorAll('.sl-cell').forEach((n) => n.classList.toggle('hot', n === cell));
        if (zone) preview(zone); else hidePreview();
      }
    }
    return;
  }

  if (dragBar && !hoverTimer) {
    hoverTimer = setTimeout(() => { hoverTimer = 0; hideDragBar(); hidePreview(); }, 220);
  }
}

/* ---------------------------------------------------------------------------
   Snap assist
   The window that just snapped left half of the screen empty. Offer to fill it
   with any other window, in the shape it would actually take.
   -------------------------------------------------------------------------*/
function candidates(exclude) {
  return wm.allWindows()
    .filter((w) => w !== exclude && w.space === wm.currentSpace())
    .filter((w) => w.state !== 'fullscreen')
    .slice()
    .reverse();
}

export function openAssist(win, zone) {
  closeAssist();
  if (!isWin() || !prefs.get('snapAssist')) return;

  const free = wm.complementZones(zone).find((z) => wm.zoneRect(z));
  if (!free) return;
  const list = candidates(win);
  if (!list.length) return;

  const r = wm.zoneRect(free);
  assist = h('div.snap-assist', {
    style: {
      transform: `translate3d(${r.x}px, ${r.y}px, 0)`,
      width: r.w + 'px',
      height: r.h + 'px',
    },
  },
    // Its own material, not the shared acrylic: this sheet is a dimmed scrim
    // over the free half of the screen, not a light panel floating on it.
    h('div.sa-inner',
      h('div.sa-title', 'Fill this space'),
      h('div.sa-grid.scroll', ...list.map((other) => h('button.sa-item', {
        onclick: () => {
          const target = free;
          closeAssist();
          wm.tile(other, target, { assist: false });
          wm.focus(other);
          rememberGroup([{ win, zone }, { win: other, zone: target }]);
        },
      },
        h('span.sa-thumb', appIcon(other.appId, 46)),
        h('span.sa-name', other.title),
      ))),
    ),
  );

  document.getElementById('screen').appendChild(assist);
  requestAnimationFrame(() => assist?.classList.add('in'));

  assist._off = [
    on(window, 'keydown', (e) => { if (e.key === 'Escape') closeAssist(); }, true),
    on(window, 'pointerdown', (e) => { if (!assist?.contains(e.target)) closeAssist(); }, true),
  ];
  // Note: no 'win:snap' subscription here. This function runs *from* that
  // event, and a listener added while the bus is iterating its own set is
  // still visited in the same pass — the panel would close itself the
  // instant it opened. The next snap closes it via openAssist() instead.
  // It is an offer, not a modal: it steps aside on its own.
  assist._timer = setTimeout(closeAssist, 7000);
}

export function closeAssist() {
  if (!assist) return;
  const el = assist;
  el._off?.forEach((off) => off());
  clearTimeout(el._timer);
  assist = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}

/* ---------------------------------------------------------------------------
   Snap groups
   Windows that were snapped together are remembered as a set, so the pair can
   be brought back in one go from the taskbar or the window menu.
   -------------------------------------------------------------------------*/
function rememberGroup(members) {
  const ids = members.map((m) => m.win.id);
  groups = groups.filter((g) => !g.members.some((m) => ids.includes(m.win.id)));
  groups.push({ id: 'grp-' + Date.now(), members: members.map((m) => ({ ...m })) });
  if (groups.length > 8) groups.shift();
}

/** The group a window belongs to, if it is still intact. */
export function groupOf(win) {
  const open = new Set(wm.allWindows());
  groups = groups.filter((g) => g.members.every((m) => open.has(m.win)));
  return groups.find((g) => g.members.some((m) => m.win === win)) || null;
}

export function restoreGroup(group) {
  if (!group) return;
  group.members.forEach(({ win, zone }) => {
    if (win.state === 'min') wm.restore(win);
    wm.tile(win, zone, { assist: false });
  });
  wm.focus(group.members[group.members.length - 1].win);
  play('snap');
}

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export function initSnap() {
  wm.setZonePicker(() => hoverZone);

  bus.on('win:drag', onWindowDrag);
  bus.on('win:dragend', () => {
    clearTimeout(hoverTimer);
    hoverTimer = 0;
    hideDragBar();
    hidePreview();
  });
  bus.on('win:snap', ({ win, zone }) => openAssist(win, zone));
  bus.on('snap:picker', ({ win }) => {
    if (win?.maxBtn) openPicker(win, win.maxBtn);
  });

  /* Hovering the maximise button is the discoverable path to the picker, so it
     is bound once at the document level rather than per window. */
  let armTimer = 0;
  on(document, 'pointerover', (e) => {
    const btn = e.target.closest?.('.cap.max');
    const inPicker = !!e.target.closest?.('.snap-picker');
    if (btn || inPicker) cancelClose();
    clearTimeout(armTimer);
    if (!btn) {
      if (picker && !inPicker) scheduleClose();
      return;
    }
    if (!isWin() || !prefs.get('snapLayouts')) return;
    const winEl = btn.closest('.window');
    const win = wm.allWindows().find((w) => w.el === winEl);
    if (!win || win === pickerFor) return;
    armTimer = setTimeout(() => openPicker(win, btn), 420);
  });
  on(document, 'pointerout', (e) => {
    if (e.target.closest?.('.cap.max')) clearTimeout(armTimer);
  });

  on(window, 'resize', () => { closePicker(); closeAssist(); hideDragBar(); hidePreview(); });
  prefs.on('shell', () => { closePicker(); closeAssist(); hideDragBar(); hidePreview(); });
}

export const snap = { initSnap, openPicker, closePicker, openAssist, closeAssist, groupOf, restoreGroup, LAYOUTS };
