/* ============================================================================
   Taskbar

   The bottom strip of the Windows-style shell. What makes a taskbar read as a
   taskbar rather than as a row of icons:

     · the buttons are centred, and the group grows out from the middle,
     · a running app carries an indicator under it — short when it is merely
       running, wide and accent-coloured when it is the focused one,
     · a button with several windows shows a stack behind it, and hovering it
       lists those windows,
     · pressing the focused app's button minimises it, which is what makes the
       taskbar a toggle rather than a launcher,
     · the tray is one hover target that opens quick settings, the clock is
       another that opens the notification centre,
     · and there is a sliver of nothing at the very end that peeks the desktop.
   ========================================================================== */

import { h, fill, on, raf } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault, isWin } from '../core/store.js';
import { appIcon, glyph, startMark } from '../core/icons.js';
import { play } from '../core/sound.js';
import { contextMenu } from './menus.js';
import { wm } from './windows.js';
import { groupOf, restoreGroup } from './snap.js';
import { registry, DEFAULT_DOCK } from '../apps/registry.js';

let bar = null;
let midEl = null;
let trayEl = null;
let clockEl = null;
let previewTimer = 0;
let preview = null;
let clockTick = 0;

/* ---------------------------------------------------------------------------
   Pinned apps — kept apart from the dock's list so the two shells can be
   arranged differently without fighting over one key.
   -------------------------------------------------------------------------*/
function pins() {
  const saved = vault.get('taskbar-pins', null);
  const list = Array.isArray(saved) ? saved : DEFAULT_DOCK.slice(0, 7);
  return list.filter((id) => registry[id]);
}
const savePins = (list) => vault.set('taskbar-pins', list);

export function isPinned(id) { return pins().includes(id); }

export function togglePin(id) {
  const list = pins();
  savePins(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  build();
}

/* ---------------------------------------------------------------------------
   Buttons
   -------------------------------------------------------------------------*/
function shellButton({ cls, label, art, onClick, onContext }) {
  return h('button.tb-item.' + cls, {
    'aria-label': label,
    title: label,
    onclick: onClick,
    oncontextmenu: onContext,
  }, h('span.tb-art', art), h('span.tb-tip', label));
}

function appButton(id) {
  const def = registry[id];
  if (!def) return null;

  const open = wm.windowsOf(id);
  const focused = wm.focusedWindow();
  const active = !!focused && focused.appId === id;

  const el = h('button.tb-item.tb-app', {
    dataset: { app: id, windows: String(open.length) },
    'aria-label': def.name,
    class: [open.length ? 'running' : '', active ? 'active' : ''].filter(Boolean).join(' '),
    onclick: () => activate(id),
    oncontextmenu: (e) => contextMenu(e, jumpList(id)),
    onpointerenter: () => queuePreview(id, el),
    onpointerleave: () => cancelPreview(),
  },
    h('span.tb-art', appIcon(id, 24)),
    h('span.tb-ind'),
    prefs.get('taskbarLabels') && open.length
      ? h('span.tb-label', open[0].title)
      : h('span.tb-tip', def.name),
  );
  return el;
}

/**
 * Clicking a taskbar button: launch if nothing is running, focus if something
 * is running but not focused, minimise if it is already the front window, and
 * cycle if the app owns several windows.
 */
function activate(id) {
  const open = wm.windowsOf(id);
  if (!open.length) {
    bus.emit('open:app', { id });
    return;
  }
  const focused = wm.focusedWindow();
  if (focused && focused.appId === id) {
    if (open.length > 1) {
      const visible = open.filter((w) => w.state !== 'min');
      const i = visible.indexOf(focused);
      const next = visible[(i + 1) % visible.length];
      if (next && next !== focused) return wm.focus(next);
    }
    return wm.minimize(focused);
  }
  const target = open.find((w) => w.state !== 'min') || open[0];
  if (target.state === 'min') wm.restore(target);
  else wm.focus(target);
}

function jumpList(id) {
  const def = registry[id];
  const open = wm.windowsOf(id);
  const pinned = isPinned(id);
  const group = open.length ? groupOf(open[0]) : null;

  return [
    ...(open.length
      ? [{ title: def?.name || id },
         ...open.map((w) => ({
           label: w.title,
           checked: w === wm.focusedWindow(),
           action: () => (w.state === 'min' ? wm.restore(w) : wm.focus(w)),
         })),
         '-']
      : []),
    ...(group ? [{ label: 'Restore snap group', icon: 'grid', action: () => restoreGroup(group) }, '-'] : []),
    { label: 'New window', icon: 'plus', action: () => bus.emit('open:app', { id, fresh: true }) },
    { label: pinned ? 'Unpin from taskbar' : 'Pin to taskbar', icon: 'pin', action: () => togglePin(id) },
    ...(open.length
      ? ['-', { label: 'Close all windows', icon: 'x', danger: true, action: () => wm.closeApp(id) }]
      : []),
  ];
}

/* ---------------------------------------------------------------------------
   Window previews on hover
   -------------------------------------------------------------------------*/
function queuePreview(id, anchor) {
  cancelPreview();
  const open = wm.windowsOf(id);
  if (!open.length) return;
  previewTimer = setTimeout(() => showPreview(id, anchor, open), 380);
}

function showPreview(id, anchor, open) {
  const r = anchor.getBoundingClientRect();
  preview = h('div.tb-preview.acrylic', {
    onpointerenter: () => clearTimeout(preview?._leave),
    onpointerleave: () => cancelPreview(),
  },
    ...open.map((w) => h('button.tbp-card', {
      onclick: () => { cancelPreview(); w.state === 'min' ? wm.restore(w) : wm.focus(w); },
      onpointerenter: () => w.el.classList.add('peek'),
      onpointerleave: () => w.el.classList.remove('peek'),
    },
      h('span.tbp-head',
        h('span.tbp-icon', appIcon(id, 14)),
        h('span.tbp-title', w.title),
        h('span.tbp-close', {
          'aria-label': 'Close',
          onclick: (e) => { e.stopPropagation(); wm.close(w); cancelPreview(); },
        }, glyph('x', 9, { weight: 2.2 })),
      ),
      h('span.tbp-body', appIcon(id, 34)),
    )),
  );

  document.getElementById('screen').appendChild(preview);
  const w = preview.offsetWidth;
  preview.style.left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8))) + 'px';
  preview.style.bottom = (barHeight() + 8) + 'px';
  requestAnimationFrame(() => preview?.classList.add('in'));
}

function cancelPreview() {
  clearTimeout(previewTimer);
  previewTimer = 0;
  if (!preview) return;
  const el = preview;
  preview = null;
  document.querySelectorAll('.window.peek').forEach((n) => n.classList.remove('peek'));
  el.classList.remove('in');
  setTimeout(() => el.remove(), 120);
}

/* ---------------------------------------------------------------------------
   Tray + clock
   -------------------------------------------------------------------------*/
const barHeight = () => (prefs.get('taskbarAutohide') ? 2 : Number(prefs.get('taskbarSize')) || 48);

function volumeGlyph() {
  const v = Number(prefs.get('volume')) || 0;
  if (v === 0) return 'volumeOff';
  return v < 45 ? 'volumeLow' : 'volume';
}

function buildTray() {
  const stack = h('button.tb-tray-group', {
    'aria-label': 'Network, sound and battery',
    title: 'Network · Sound · Battery',
    onclick: () => bus.emit('open:quick'),
    oncontextmenu: (e) => contextMenu(e, [
      { label: 'Network settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'network' }) },
      { label: 'Sound settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'sound' }) },
      { label: 'Power settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'energy' }) },
    ]),
  },
    glyph(prefs.get('wifi') ? 'wifi' : 'eyeOff', 15),
    glyph(volumeGlyph(), 15),
    glyph('battery', 15),
  );

  const hidden = h('button.tb-tray-more', {
    'aria-label': 'Hidden icons',
    title: 'Show hidden icons',
    onclick: (e) => contextMenu(e, [
      { title: 'Background' },
      { label: 'Studio', icon: 'waveform', action: () => bus.emit('open:app', { id: 'studio' }) },
      { label: 'Activity', icon: 'pulse', action: () => bus.emit('open:app', { id: 'activity' }) },
      { label: prefs.get('focusMode') ? 'Focus assist: on' : 'Focus assist: off', icon: 'moon', action: () => prefs.toggle('focusMode') },
    ]),
  }, glyph('chevronU', 13));

  fill(trayEl, hidden, stack);
}

function buildClock() {
  const render = () => {
    const now = new Date();
    const time = now.toLocaleTimeString(undefined, {
      hour: prefs.get('clock24') ? '2-digit' : 'numeric',
      minute: '2-digit',
      second: prefs.get('clockSeconds') ? '2-digit' : undefined,
      hour12: !prefs.get('clock24'),
    });
    const date = now.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' });
    fill(clockEl,
      h('span.tb-time', time),
      prefs.get('clockDate') ? h('span.tb-date', date) : null,
      unread() ? h('span.tb-badge', String(Math.min(9, unread()))) : null,
    );
  };
  render();
  clearInterval(clockTick);
  clockTick = setInterval(render, 1000);
  return render;
}

let unreadCount = 0;
const unread = () => unreadCount;

/* ---------------------------------------------------------------------------
   Assembly
   -------------------------------------------------------------------------*/
function build() {
  if (!bar) return;
  bar.dataset.align = prefs.get('taskbarAlign');
  bar.style.setProperty('--tb-h', (Number(prefs.get('taskbarSize')) || 48) + 'px');

  const running = wm.allWindows().map((w) => w.appId);
  const ids = [...pins()];
  running.forEach((id) => { if (!ids.includes(id)) ids.push(id); });

  const left = [
    shellButton({
      cls: 'tb-start',
      label: 'Start',
      art: startMark(20),
      onClick: () => bus.emit('open:start'),
      onContext: (e) => contextMenu(e, startContextItems()),
    }),
    // Search is a field, not an icon: it is the one taskbar control that says
    // in words what it does, and leaving it as a magnifier is the single
    // biggest tell that a taskbar was drawn from memory.
    prefs.get('taskbarSearch') ? h('button.tb-item.tb-search', {
      'aria-label': 'Search',
      onclick: () => bus.emit('open:search'),
      oncontextmenu: (e) => contextMenu(e, [
        { label: 'Search box', checked: true, action: () => {} },
        { label: 'Hide search', action: () => { prefs.set('taskbarSearch', false); build(); } },
      ]),
    },
      h('span.tb-art', glyph('search', 16)),
      h('span.tb-search-label', 'Search'),
    ) : null,
    prefs.get('taskbarTaskView') ? shellButton({
      cls: 'tb-taskview',
      label: 'Task view',
      art: glyph('layers', 18),
      onClick: () => bus.emit('open:overview'),
    }) : null,
    prefs.get('taskbarWidgets') ? shellButton({
      cls: 'tb-widgets',
      label: 'Widgets',
      art: glyph('columns', 18),
      onClick: () => bus.emit('open:widgets'),
    }) : null,
  ].filter(Boolean);

  fill(midEl, ...left, ...ids.map(appButton).filter(Boolean));
  buildTray();
}

function startContextItems() {
  return [
    { label: 'Task Manager', icon: 'pulse', key: 'Ctrl+Shift+Esc', action: () => bus.emit('open:app', { id: 'activity' }) },
    { label: 'File Explorer', icon: 'folder', key: 'Win+E', action: () => bus.emit('open:app', { id: 'files' }) },
    { label: 'Terminal', icon: 'terminal', action: () => bus.emit('open:app', { id: 'terminal' }) },
    '-',
    { label: 'Settings', icon: 'gear', key: 'Win+I', action: () => bus.emit('open:app', { id: 'settings' }) },
    { label: 'Taskbar settings', icon: 'sliders', action: () => bus.emit('open:app', { id: 'settings', arg: 'taskbar' }) },
    '-',
    { label: 'Show desktop', icon: 'display', key: 'Win+D', action: () => bus.emit('desktop:show') },
    '-',
    { label: 'Lock', icon: 'lock', key: 'Win+L', action: () => bus.emit('session:lock') },
    { label: 'Shut down', icon: 'power', action: () => bus.emit('session:shutdown') },
  ];
}

function barContextItems() {
  return [
    { title: 'Taskbar' },
    {
      label: 'Align icons to centre',
      checked: () => prefs.get('taskbarAlign') === 'center',
      action: () => { prefs.set('taskbarAlign', prefs.get('taskbarAlign') === 'center' ? 'left' : 'center'); build(); },
    },
    { label: 'Automatically hide', checked: () => prefs.get('taskbarAutohide'), action: () => prefs.toggle('taskbarAutohide') },
    { label: 'Show window titles', checked: () => prefs.get('taskbarLabels'), action: () => { prefs.toggle('taskbarLabels'); build(); } },
    '-',
    { label: 'Search', checked: () => prefs.get('taskbarSearch'), action: () => { prefs.toggle('taskbarSearch'); build(); } },
    { label: 'Task view', checked: () => prefs.get('taskbarTaskView'), action: () => { prefs.toggle('taskbarTaskView'); build(); } },
    { label: 'Widgets', checked: () => prefs.get('taskbarWidgets'), action: () => { prefs.toggle('taskbarWidgets'); build(); } },
    '-',
    { label: 'Show the desktop', key: 'Win+D', action: () => bus.emit('desktop:show') },
    { label: 'Cascade windows', action: () => wm.cascade() },
    { label: 'Show windows side by side', action: () => wm.tileAll() },
    { label: 'Minimise all windows', key: 'Win+M', action: () => wm.minimizeAll() },
    '-',
    { label: 'Task Manager', key: 'Ctrl+Shift+Esc', action: () => bus.emit('open:app', { id: 'activity' }) },
    { label: 'Taskbar settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'taskbar' }) },
  ];
}

/* ---------------------------------------------------------------------------
   Auto-hide
   -------------------------------------------------------------------------*/
function applyAutohide() {
  const hide = prefs.get('taskbarAutohide');
  bar.classList.toggle('autohide', hide);
  if (!hide) bar.classList.remove('hidden');
  else bar.classList.add('hidden');
}

export function initTaskbar() {
  bar = document.getElementById('taskbar');
  if (!bar) return;

  midEl = bar.querySelector('.tb-mid');
  trayEl = bar.querySelector('.tb-tray');
  clockEl = bar.querySelector('.tb-clock');

  clockEl.addEventListener('click', () => bus.emit('open:notifications'));
  clockEl.addEventListener('contextmenu', (e) => contextMenu(e, [
    { label: 'Adjust date and time', action: () => bus.emit('open:app', { id: 'settings', arg: 'display' }) },
    { label: '24-hour clock', checked: () => prefs.get('clock24'), action: () => prefs.toggle('clock24') },
    { label: 'Show seconds', checked: () => prefs.get('clockSeconds'), action: () => prefs.toggle('clockSeconds') },
    { label: 'Show date', checked: () => prefs.get('clockDate'), action: () => prefs.toggle('clockDate') },
    '-',
    { label: 'Open Calendar', action: () => bus.emit('open:app', { id: 'calendar' }) },
  ]));

  const peek = bar.querySelector('.tb-peek');
  peek?.addEventListener('click', () => bus.emit('desktop:show'));

  on(bar, 'contextmenu', (e) => {
    if (e.target.closest('.tb-item, .tb-tray, .tb-clock')) return;
    contextMenu(e, barContextItems());
  });

  build();
  const refreshClock = buildClock();
  applyAutohide();

  const rebuild = raf(build);
  ['win:open', 'win:close', 'win:focus', 'win:minimize', 'win:restore', 'win:update', 'dock:changed']
    .forEach((evt) => bus.on(evt, rebuild));

  bus.on('notify', () => {
    unreadCount += 1;
    refreshClock();
  });
  bus.on('notifications:seen', () => { unreadCount = 0; refreshClock(); });

  prefs.on('taskbarAutohide', () => { applyAutohide(); wm.reflow(); });
  prefs.on('taskbarAlign', rebuild);
  prefs.on('taskbarSize', () => { build(); wm.reflow(); });
  prefs.on('volume', () => buildTray());
  prefs.on('wifi', () => buildTray());
  prefs.on('clock24', refreshClock);
  prefs.on('clockSeconds', refreshClock);
  prefs.on('clockDate', refreshClock);
  prefs.on('shell', () => { cancelPreview(); build(); });

  // Reveal an auto-hidden taskbar when the pointer reaches the bottom edge.
  on(window, 'pointermove', (e) => {
    if (!isWin() || !prefs.get('taskbarAutohide')) return;
    const near = e.clientY >= window.innerHeight - 3;
    if (near) bar.classList.remove('hidden');
    else if (!bar.contains(e.target)) bar.classList.add('hidden');
  });

  on(window, 'resize', rebuild);
}

export const taskbar = { initTaskbar, rebuild: () => build(), isPinned, togglePin, barHeight };
