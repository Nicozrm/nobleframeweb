/* ============================================================================
   Flyouts — quick settings, notification centre, widgets

   The three panels that come out of the taskbar. They share one host so that
   opening any of them closes the others, which is the behaviour that keeps the
   bottom-right corner of the screen from turning into a stack of panels.

   Every control writes to the same preference store the rest of the system
   reads, so dragging brightness here really does dim the screen and the value
   is already correct when the Settings app opens.
   ========================================================================== */

import { h, fill, on, clamp, fmtRelative } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs } from '../core/store.js';
import { glyph, appIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { notificationList, clearNotifications, dismissNotification } from './control.js';

let open = null;          // { kind, el, off[] }

/* ---------------------------------------------------------------------------
   Shared building blocks
   -------------------------------------------------------------------------*/

/** A Fluent slider: a filled track, a round grip, and a glyph on the left. */
function slider(prefKey, icon, { min = 0, onInput } = {}) {
  const value = clamp(Number(prefs.get(prefKey)) || 0, 0, 100);
  const track = h('div.fl-track', h('div.fl-fill'), h('div.fl-grip'));
  const row = h('div.fl-slider', { style: { '--p': value + '%' } }, glyph(icon, 16), track);

  const setFrom = (clientX) => {
    const r = track.getBoundingClientRect();
    const pct = clamp(Math.round(((clientX - r.left) / r.width) * 100), min, 100);
    prefs.set(prefKey, pct);
    row.style.setProperty('--p', pct + '%');
    onInput?.(pct);
  };

  track.addEventListener('pointerdown', (e) => {
    track.setPointerCapture(e.pointerId);
    setFrom(e.clientX);
    const move = (ev) => setFrom(ev.clientX);
    const up = () => {
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', up);
      play('tick');
    };
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up);
  });
  return row;
}

/** One of the square quick-action buttons. Accent-filled when it is on. */
function quickButton({ icon, label, sub, on: isOn, action, expand }) {
  return h('button.qs-btn' + (isOn ? '.on' : ''), {
    'aria-pressed': String(!!isOn),
    onclick: () => { action?.(); play(isOn ? 'toggleOff' : 'toggleOn'); refresh(); },
  },
    h('span.qs-ico', glyph(icon, 17)),
    h('span.qs-lab', label, sub ? h('small', sub) : null),
    expand ? h('span.qs-more', {
      onclick: (e) => { e.stopPropagation(); expand(); },
    }, glyph('chevronR', 11, { weight: 2 })) : null,
  );
}

/* ---------------------------------------------------------------------------
   Quick settings
   -------------------------------------------------------------------------*/
function quickSettings() {
  const theme = document.documentElement.dataset.theme;
  return h('div.fl-body',
    h('div.qs-grid',
      quickButton({
        icon: prefs.get('wifi') ? 'wifi' : 'eyeOff',
        label: 'Wi-Fi',
        sub: prefs.get('wifi') ? 'Atelier-5G' : 'Off',
        on: prefs.get('wifi'),
        action: () => prefs.toggle('wifi'),
        expand: () => bus.emit('open:app', { id: 'settings', arg: 'network' }),
      }),
      quickButton({
        icon: 'bluetooth',
        label: 'Bluetooth',
        sub: prefs.get('bluetooth') ? 'On' : 'Off',
        on: prefs.get('bluetooth'),
        action: () => prefs.toggle('bluetooth'),
      }),
      quickButton({
        icon: 'moon',
        label: 'Focus assist',
        on: prefs.get('focusMode'),
        action: () => prefs.toggle('focusMode'),
      }),
      quickButton({
        icon: theme === 'dark' ? 'moon' : 'sun',
        label: theme === 'dark' ? 'Dark mode' : 'Light mode',
        on: theme === 'dark',
        action: () => prefs.set('theme', theme === 'dark' ? 'light' : 'dark'),
      }),
      quickButton({
        icon: 'eye',
        label: 'Accessibility',
        on: prefs.get('contrast'),
        action: () => prefs.toggle('contrast'),
        expand: () => bus.emit('open:app', { id: 'settings', arg: 'accessibility' }),
      }),
      quickButton({
        icon: 'display',
        label: 'Project',
        on: false,
        action: () => bus.emit('display:fullscreen'),
      }),
    ),

    slider('brightness', 'sun', { min: 25 }),
    slider('volume', 'volume', {}),

    h('div.fl-foot',
      h('button.fl-foot-btn', {
        onclick: () => { closeAll(); bus.emit('open:app', { id: 'activity' }); },
      }, glyph('battery', 15), h('span', batteryLabel())),
      h('span.fl-spacer'),
      h('button.fl-icon-btn', {
        'aria-label': 'Edit quick settings',
        title: 'Edit quick settings',
        onclick: () => { closeAll(); bus.emit('open:app', { id: 'settings', arg: 'taskbar' }); },
      }, glyph('brush', 15)),
      h('button.fl-icon-btn', {
        'aria-label': 'All settings',
        title: 'All settings',
        onclick: () => { closeAll(); bus.emit('open:app', { id: 'settings' }); },
      }, glyph('gear', 15)),
    ),
  );
}

/* The browser only tells us about the battery behind a permission-free but
   patchily supported API, so the label degrades to the plain truth. */
let battery = null;
navigator.getBattery?.().then((b) => { battery = b; }).catch(() => {});
function batteryLabel() {
  if (!battery) return 'Balanced power mode';
  const pct = Math.round((battery.level || 0) * 100);
  return pct + '%' + (battery.charging ? ' — charging' : '');
}

/* ---------------------------------------------------------------------------
   Notification centre
   -------------------------------------------------------------------------*/
function monthGrid(base = new Date()) {
  const year = base.getFullYear();
  const month = base.getMonth();
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;      // Monday first
  const today = new Date();
  const isThisMonth = today.getFullYear() === year && today.getMonth() === month;

  const cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span.nc-wd', d));
  for (let i = 0; i < lead; i++) cells.push(h('span.nc-day.pad'));
  for (let d = 1; d <= days; d++) {
    cells.push(h('span.nc-day' + (isThisMonth && d === today.getDate() ? '.today' : ''), String(d)));
  }
  return h('div.nc-cal', ...cells);
}

function notificationCentre() {
  const list = notificationList();
  const now = new Date();
  let shown = new Date();

  const cal = h('div.nc-calwrap');
  const head = h('div.nc-calhead');
  const paint = () => {
    fill(head,
      h('button.fl-icon-btn', {
        'aria-label': 'Previous month',
        onclick: () => { shown = new Date(shown.getFullYear(), shown.getMonth() - 1, 1); paint(); },
      }, glyph('chevronL', 13, { weight: 2 })),
      h('span.nc-month', shown.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
      h('button.fl-icon-btn', {
        'aria-label': 'Next month',
        onclick: () => { shown = new Date(shown.getFullYear(), shown.getMonth() + 1, 1); paint(); },
      }, glyph('chevronR', 13, { weight: 2 })),
    );
    fill(cal, head, monthGrid(shown));
  };
  paint();

  return h('div.fl-body',
    h('div.nc-head',
      h('b', 'Notifications'),
      list.length
        ? h('button.fl-text-btn', { onclick: () => { clearNotifications(); refresh(); } }, 'Clear all')
        : null,
    ),
    h('div.nc-list.scroll', ...(list.length
      ? list.map((n) => h('div.nc-note', {
          onclick: () => { n.action?.(); dismissNotification(n); refresh(); },
        },
          h('span.nn-art', n.app ? appIcon(n.app, 26) : glyph('bell', 20)),
          h('span.nn-main', h('b', n.title), h('span', n.body || '')),
          h('span.nn-time', fmtRelative(n.at)),
          h('button.nn-x', {
            'aria-label': 'Dismiss',
            onclick: (e) => { e.stopPropagation(); dismissNotification(n); refresh(); },
          }, glyph('x', 9, { weight: 2.2 })),
        ))
      : [h('div.nc-empty', glyph('bell', 26), h('span', 'No new notifications'))])),

    h('div.nc-clock',
      h('b', now.toLocaleTimeString(undefined, {
        hour: prefs.get('clock24') ? '2-digit' : 'numeric',
        minute: '2-digit',
        hour12: !prefs.get('clock24'),
      })),
      h('span', now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })),
    ),
    cal,
  );
}

/* ---------------------------------------------------------------------------
   Widgets
   -------------------------------------------------------------------------*/
function widgetBoard() {
  const now = new Date();
  // No network is involved anywhere in this system, so the weather card shows a
  // deterministic day derived from the date rather than pretending to know.
  const seed = now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate();
  const temp = 12 + (seed % 14);
  const conditions = ['Clear', 'Light cloud', 'Overcast', 'Showers', 'Bright'][seed % 5];

  const card = (cls, ...kids) => h('div.wg-card' + (cls ? '.' + cls : ''), ...kids);

  return h('div.fl-body.wg-board.scroll',
    card('wg-weather',
      h('div.wg-head', h('b', 'Weather'), h('span', 'Local')),
      h('div.wg-temp', temp + '°', h('small', conditions)),
      h('div.wg-week', ...Array.from({ length: 5 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
        return h('span.wgw-day',
          h('b', d.toLocaleDateString(undefined, { weekday: 'short' })),
          h('span', (temp - 2 + ((seed + i) % 5)) + '°'),
        );
      })),
    ),

    card('wg-cal',
      h('div.wg-head', h('b', 'Calendar'),
        h('button.fl-text-btn', { onclick: () => { closeAll(); bus.emit('open:app', { id: 'calendar' }); } }, 'Open')),
      h('div.wg-date',
        h('b', String(now.getDate())),
        h('span', now.toLocaleDateString(undefined, { weekday: 'long', month: 'long' })),
      ),
    ),

    card('',
      h('div.wg-head', h('b', 'Quick actions')),
      h('div.wg-actions',
        ...[['notes', 'New note'], ['terminal', 'Terminal'], ['calc', 'Calculator'], ['files', 'Files']]
          .map(([id, label]) => h('button.wg-action', {
            onclick: () => { closeAll(); bus.emit('open:app', { id }); },
          }, appIcon(id, 26), label)),
      ),
    ),

    card('',
      h('div.wg-head', h('b', 'Tips')),
      h('ul.wg-tips',
        h('li', 'Hover a maximise button to pick a snap layout.'),
        h('li', 'Win + ← or → snaps the focused window to a side.'),
        h('li', 'Win + Tab opens task view and your desktops.'),
        h('li', 'Win + A opens quick settings, Win + N notifications.'),
      ),
    ),
  );
}

/* ---------------------------------------------------------------------------
   Host
   -------------------------------------------------------------------------*/
const BUILDERS = {
  quick: { title: 'Quick settings', build: quickSettings, corner: 'right' },
  notifications: { title: 'Notifications', build: notificationCentre, corner: 'right' },
  widgets: { title: 'Widgets', build: widgetBoard, corner: 'left' },
};

function refresh() {
  if (!open) return;
  const spec = BUILDERS[open.kind];
  const body = spec.build();
  const host = open.el.querySelector('.fl-body');
  if (host) host.replaceWith(body);
  else open.el.appendChild(body);
}

export function openFlyout(kind) {
  const spec = BUILDERS[kind];
  if (!spec) return;
  if (open?.kind === kind) return closeAll();
  closeAll();

  const el = h('div.flyout.acrylic', {
    dataset: { kind, corner: spec.corner },
    role: 'dialog',
    'aria-label': spec.title,
    onpointerdown: (e) => e.stopPropagation(),
  }, spec.build());

  document.getElementById('screen').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  play('open');

  open = {
    kind,
    el,
    off: [
      on(window, 'pointerdown', (e) => {
        if (!el.contains(e.target) && !e.target.closest('.tb-tray-group, .tb-clock, .tb-widgets')) closeAll();
      }, true),
      on(window, 'keydown', (e) => { if (e.key === 'Escape') closeAll(); }, true),
      on(window, 'resize', () => closeAll()),
      prefs.on('*', () => refresh()),
    ],
  };

  if (kind === 'notifications') bus.emit('notifications:seen');
}

export function closeAll() {
  if (!open) return;
  const { el, off } = open;
  off.forEach((fn) => fn());
  open = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}

export const flyoutOpen = (kind) => (kind ? open?.kind === kind : !!open);

export function initFlyouts() {
  bus.on('open:quick', () => openFlyout('quick'));
  bus.on('open:widgets', () => openFlyout('widgets'));
  bus.on('flyout:notifications', () => openFlyout('notifications'));
  bus.on('notify', () => { if (open?.kind === 'notifications') refresh(); });
  prefs.on('shell', () => closeAll());
}
