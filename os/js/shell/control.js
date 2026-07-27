/* ============================================================================
   Control panel + notification centre

   Both hang off the menu bar, both are dismissed by clicking away, and both
   read and write the same preference store the rest of the system uses — so
   dragging the brightness slider here really does dim the screen, and the
   Settings app shows the new value the moment you open it.
   ========================================================================== */

import { h, fill, on, clamp, fmtRelative } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, isWin } from '../core/store.js';
import { glyph, appIcon } from '../core/icons.js';
import { play } from '../core/sound.js';

let panel = null;
let notif = null;
const notifications = [];

/* ---------------------------------------------------------------------------
   Screen brightness is applied as a filter over the whole screen. It never
   goes fully black — a completely dark UI with no way back would be a trap.
   -------------------------------------------------------------------------*/
export function applyBrightness() {
  const v = clamp(Number(prefs.get('brightness')) || 100, 25, 100);
  const screen = document.getElementById('screen');
  screen.style.filter = v >= 100 ? '' : `brightness(${(0.35 + (v / 100) * 0.65).toFixed(3)})`;
}

/* ---------------------------------------------------------------------------
   Control panel
   -------------------------------------------------------------------------*/
function tile(cls, ...kids) { return h('div.cp-tile' + (cls ? '.' + cls : ''), ...kids); }

function orbToggle(prefKey, iconOn, iconOff, title, subOn, subOff) {
  const render = () => {
    const on_ = !!prefs.get(prefKey);
    return h('div.cp-row', {
      onclick: () => {
        prefs.toggle(prefKey);
        play(prefs.get(prefKey) ? 'toggleOn' : 'toggleOff');
        refreshPanel();
      },
    },
      h('div.cp-orb' + (on_ ? '.on' : ''), glyph(on_ ? iconOn : iconOff, 15)),
      h('div.cp-lab', h('b', title), h('span', on_ ? subOn : subOff)),
    );
  };
  return render();
}

function capsule(prefKey, icon, min = 25) {
  const value = clamp(Number(prefs.get(prefKey)) || 0, 0, 100);
  const cap = h('div.cp-capsule', {
    role: 'slider',
    'aria-label': prefKey,
    'aria-valuenow': value,
    style: { '--p': value + '%' },
  },
    h('div.fillbar'),
    h('span.cap-ico', glyph(icon, 13)),
  );

  const setFrom = (clientX) => {
    const r = cap.getBoundingClientRect();
    const pct = clamp(Math.round(((clientX - r.left) / r.width) * 100), min, 100);
    prefs.set(prefKey, pct);
    cap.style.setProperty('--p', pct + '%');
    if (prefKey === 'brightness') applyBrightness();
  };

  cap.addEventListener('pointerdown', (e) => {
    cap.setPointerCapture(e.pointerId);
    setFrom(e.clientX);
    const move = (ev) => setFrom(ev.clientX);
    const up = () => {
      cap.removeEventListener('pointermove', move);
      cap.removeEventListener('pointerup', up);
      play('tick');
    };
    cap.addEventListener('pointermove', move);
    cap.addEventListener('pointerup', up);
  });
  return cap;
}

function refreshPanel() {
  if (!panel) return;
  fill(panel,
    tile('wide',
      orbToggle('wifi', 'wifi', 'eyeOff', 'Wi-Fi', 'Atelier-5G', 'Off'),
      orbToggle('bluetooth', 'bluetooth', 'bluetooth', 'Bluetooth', 'On', 'Off'),
    ),
    tile('',
      orbToggle('focusMode', 'focus', 'moon', 'Focus', 'Do Not Disturb', 'Off'),
    ),
    tile('',
      h('div.cp-row', {
        onclick: () => {
          const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
          prefs.set('theme', next);
          play('toggleOn');
          refreshPanel();
        },
      },
        h('div.cp-orb' + (document.documentElement.dataset.theme === 'dark' ? '.on' : ''),
          glyph(document.documentElement.dataset.theme === 'dark' ? 'moon' : 'sun', 15)),
        h('div.cp-lab', h('b', 'Appearance'),
          h('span', document.documentElement.dataset.theme === 'dark' ? 'Dark' : 'Light')),
      ),
    ),
    tile('wide',
      h('div.cp-head', 'Display'),
      capsule('brightness', 'sun', 25),
    ),
    tile('wide',
      h('div.cp-head', 'Sound'),
      capsule('volume', 'volume', 0),
    ),
    tile('wide',
      h('div.cp-head', 'Now Playing'),
      h('div.cp-np',
        h('div.np-art', appIcon('studio', 34)),
        h('div.np-txt', h('b', bus.nowPlaying?.title || 'Nothing playing'),
          h('span', bus.nowPlaying?.artist || 'Open Studio to make something')),
        h('button.tb-btn', {
          'aria-label': 'Play or pause',
          onclick: () => bus.emit('transport:toggle'),
        }, glyph(bus.nowPlaying?.playing ? 'pause' : 'play', 16)),
      ),
    ),
    tile('wide',
      h('div.cp-row', { onclick: () => { closePanel(); bus.emit('open:app', { id: 'settings' }); } },
        h('div.cp-orb', glyph('gear', 15)),
        h('div.cp-lab', h('b', 'System Settings'), h('span', 'All preferences')),
      ),
    ),
  );
}

export function openPanel() {
  if (panel) return closePanel();
  panel = h('div.panel.mat-thick#control-panel', { onpointerdown: (e) => e.stopPropagation() });
  document.getElementById('screen').appendChild(panel);
  refreshPanel();

  const r = document.getElementById('menubar').getBoundingClientRect();
  panel.style.top = (r.bottom + 4) + 'px';
  panel.style.right = '8px';

  panel._off = [
    on(window, 'pointerdown', (e) => {
      if (!panel?.contains(e.target) && !e.target.closest('.mb-status')) closePanel();
    }, true),
    on(window, 'keydown', (e) => { if (e.key === 'Escape') closePanel(); }, true),
    prefs.on('*', () => refreshPanel()),
  ];
}

export function closePanel() {
  if (!panel) return;
  const el = panel;
  el._off?.forEach((off) => off());
  panel = null;
  el.classList.add('closing');
  setTimeout(() => el.remove(), 120);
}

/* ---------------------------------------------------------------------------
   Notification centre
   -------------------------------------------------------------------------*/
function clockWidget() {
  const now = new Date();
  return h('div.nc-card',
    h('div.wg-clock',
      h('div.wc-time', now.toLocaleTimeString(undefined, {
        hour: prefs.get('clock24') ? '2-digit' : 'numeric',
        minute: '2-digit',
        hour12: !prefs.get('clock24'),
      })),
      h('div.wc-date', now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })),
    ));
}

function calendarWidget() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  // Monday-first, which matches most of the world.
  const lead = (first.getDay() + 6) % 7;

  const cells = [];
  ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((d, i) => cells.push(h('div.wcd', { key: i }, d)));
  for (let i = 0; i < lead; i++) cells.push(h('div.wcn.pad', ''));
  for (let d = 1; d <= days; d++) {
    cells.push(h('div.wcn' + (d === now.getDate() ? '.today' : ''), String(d)));
  }

  return h('div.nc-card',
    h('div.wg-title', now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).toUpperCase()),
    h('div.wg-cal', ...cells),
  );
}

function refreshNotifications() {
  if (!notif) return;
  fill(notif,
    h('div.nc-head',
      h('b', 'Notifications'),
      notifications.length ? h('button', { onclick: () => { notifications.length = 0; refreshNotifications(); } }, 'Clear all') : null,
    ),
    ...(notifications.length
      ? notifications.map((n) => h('div.nc-card.nc-note', {
          onclick: () => { n.action?.(); dismiss(n); },
        },
          h('span.nn-art', n.app ? appIcon(n.app, 30) : glyph('bell', 24)),
          h('span.nn-main', h('div.nn-title', n.title), h('div.nn-body', n.body || '')),
          h('span.nn-time', fmtRelative(n.at)),
        ))
      : [h('div.nc-empty', 'No new notifications')]),
    clockWidget(),
    calendarWidget(),
  );
}

function dismiss(n) {
  const i = notifications.indexOf(n);
  if (i > -1) notifications.splice(i, 1);
  refreshNotifications();
}

/* The notification store is shared: the Windows-style notification centre in
   flyouts.js renders the same records in its own shape. */
export const notificationList = () => notifications.slice();
export const dismissNotification = dismiss;
export function clearNotifications() {
  notifications.length = 0;
  refreshNotifications();
}

export function openNotifications() {
  if (notif) return closeNotifications();
  notif = h('div#notif-center.scroll', { onpointerdown: (e) => e.stopPropagation() });
  document.getElementById('screen').appendChild(notif);
  refreshNotifications();

  notif._off = [
    on(window, 'pointerdown', (e) => {
      if (!notif?.contains(e.target) && !e.target.closest('.mb-status')) closeNotifications();
    }, true),
    on(window, 'keydown', (e) => { if (e.key === 'Escape') closeNotifications(); }, true),
  ];
}

export function closeNotifications() {
  if (!notif) return;
  const el = notif;
  el._off?.forEach((off) => off());
  notif = null;
  el.classList.add('closing');
  setTimeout(() => el.remove(), 240);
}

/* ---------------------------------------------------------------------------
   Banners
   -------------------------------------------------------------------------*/
export function notify({ title, body = '', app = null, action = null, timeout = 5200 }) {
  const record = { title, body, app, action, at: Date.now() };
  notifications.unshift(record);
  if (notifications.length > 40) notifications.length = 40;
  refreshNotifications();

  if (prefs.get('focusMode')) return record;   // Focus silences banners, not the list

  const host = document.getElementById('toasts');
  const el = h('div.toast.mat', {
    onclick: () => { action?.(); remove(); },
  },
    h('span.to-art', app ? appIcon(app, 34) : glyph('bell', 28)),
    h('span.to-main', h('div.to-title', title), body ? h('div.to-body', body) : null),
    h('span.to-time', 'now'),
  );

  let timer = 0;
  const remove = () => {
    clearTimeout(timer);
    el.classList.add('out');
    setTimeout(() => el.remove(), 200);
  };
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => { timer = setTimeout(remove, 1600); });

  host.appendChild(el);
  play('notify');
  timer = setTimeout(remove, timeout);
  return record;
}

export function initControl() {
  applyBrightness();

  // Both shells answer the same intents; which panel appears depends on which
  // chrome is running. The Windows panels live in flyouts.js and are reached
  // through the bus so neither module has to import the other.
  bus.on('open:control', () => {
    if (isWin()) return bus.emit('open:quick');
    closeNotifications();
    openPanel();
  });
  bus.on('open:notifications', () => {
    if (isWin()) return bus.emit('flyout:notifications');
    closePanel();
    openNotifications();
  });

  bus.on('notify', (payload) => notify(payload));
  prefs.on('brightness', applyBrightness);
  prefs.on('shell', () => { closePanel(); closeNotifications(); });
}
