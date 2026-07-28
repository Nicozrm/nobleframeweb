/* ============================================================================
   NIMBUS — shell

   The desktop, the taskbar, Start, the two tray flyouts, Task View, toasts
   and the context menu. Everything that is not a window and not an app.
   ========================================================================== */

import {
  h, fill, $, on, bus, prefs, fs, icon, appTile, fileIcon, clamp, raf,
} from './core.js';
import { wm } from './windows.js';
import { registry, APPS, DEFAULT_PINS, START_PINS, WALLPAPERS } from './apps.js';

/* ---------------------------------------------------------------------------
   Flyout coordination

   Only one of Start, Search, Quick Settings, Notifications and Task View may
   be open. They all register here so opening one closes the rest and a single
   Escape or click-away closes whatever is showing.
   -------------------------------------------------------------------------*/

const flyouts = new Map();
let openFlyout = null;

function registerFlyout(name, { el, onOpen, onClose }) {
  flyouts.set(name, { el, onOpen, onClose });
}

export function showFlyout(name) {
  if (openFlyout === name) return closeFlyout();
  closeFlyout();
  const f = flyouts.get(name);
  if (!f) return;
  openFlyout = name;
  f.el.classList.add('open');
  f.el.removeAttribute('inert');
  f.onOpen?.();
  document.getElementById('shell').dataset.flyout = name;
}

export function closeFlyout() {
  if (!openFlyout) return;
  const f = flyouts.get(openFlyout);
  f?.el.classList.remove('open');
  f?.el.setAttribute('inert', '');
  f?.onClose?.();
  openFlyout = null;
  delete document.getElementById('shell').dataset.flyout;
}

export const currentFlyout = () => openFlyout;

/* ---------------------------------------------------------------------------
   Wallpaper
   -------------------------------------------------------------------------*/

export function initWallpaper() {
  const el = document.getElementById('wallpaper');
  const paint = () => {
    const w = WALLPAPERS[clamp(Number(prefs.get('wallpaper')) || 0, 0, WALLPAPERS.length - 1)];
    el.style.background = w.css;
  };
  paint();
  bus.on('pref:wallpaper', paint);
}

/* ---------------------------------------------------------------------------
   Desktop icons
   -------------------------------------------------------------------------*/

export function initDesktop() {
  const el = document.getElementById('desktop');
  let selected = null;

  const render = () => {
    const items = fs.list('Desktop');
    fill(el, ...items.map((item) =>
      h('button.desk-icon' + (selected === item.name ? '.on' : ''), {
        type: 'button',
        onclick: (e) => { e.stopPropagation(); selected = item.name; render(); },
        ondblclick: () => bus.emit('open:file', { path: item.path }),
        onkeydown: (e) => { if (e.key === 'Enter') bus.emit('open:file', { path: item.path }); },
        oncontextmenu: (e) => {
          selected = item.name;
          render();
          contextMenu(e, [
            { label: 'Open', action: () => bus.emit('open:file', { path: item.path }) },
            { label: 'Show in Explorer', action: () => bus.emit('open:app', { id: 'explorer', arg: 'Desktop' }) },
            '-',
            { label: 'Delete', action: () => { fs.remove(item.path); selected = null; } },
          ]);
        },
      },
        h('span.di-art', fileIcon(item.name, item.kind, 42)),
        h('span.di-name', item.name),
      )));
  };

  on(el, 'pointerdown', (e) => {
    if (e.target === el) { selected = null; render(); }
  });

  on(el, 'contextmenu', (e) => {
    if (e.target !== el) return;
    contextMenu(e, [
      {
        label: 'New folder',
        action: () => fs.mkdir('Desktop/' + fs.uniqueName('Desktop', 'New folder')),
      },
      {
        label: 'New text document',
        action: () => fs.write('Desktop/' + fs.uniqueName('Desktop', 'New Text Document.txt'), ''),
      },
      '-',
      { label: 'Next background', action: () => prefs.set('wallpaper', (Number(prefs.get('wallpaper')) + 1) % WALLPAPERS.length) },
      { label: 'Personalise', action: () => bus.emit('open:app', { id: 'settings', arg: 'personalisation' }) },
    ]);
  });

  render();
  bus.on('fs:change', render);
}

/* ---------------------------------------------------------------------------
   Context menu
   -------------------------------------------------------------------------*/

let menuEl = null;

export function contextMenu(event, items) {
  event.preventDefault();
  event.stopPropagation();
  closeContextMenu();

  menuEl = h('div.ctx-menu.acrylic', { role: 'menu' },
    ...items.map((item) => {
      if (item === '-') return h('div.ctx-sep');
      return h('button.ctx-item' + (item.danger ? '.danger' : ''), {
        type: 'button', role: 'menuitem', disabled: !!item.disabled,
        onclick: () => { closeContextMenu(); item.action?.(); },
      },
        item.glyph ? icon(item.glyph, 15) : h('span.ctx-gap'),
        h('span', item.label),
        item.key ? h('span.ctx-key', item.key) : null,
      );
    }),
  );

  document.getElementById('shell').appendChild(menuEl);

  // Flip the menu back inside the viewport rather than letting it hang off.
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.round(clamp(event.clientX, 4, window.innerWidth - r.width - 4)) + 'px';
  menuEl.style.top = Math.round(clamp(event.clientY, 4, window.innerHeight - r.height - 4)) + 'px';

  menuEl.querySelector('.ctx-item:not([disabled])')?.focus();
}

export function closeContextMenu() {
  menuEl?.remove();
  menuEl = null;
}

/* ---------------------------------------------------------------------------
   Taskbar
   -------------------------------------------------------------------------*/

const PIN_KEY = 'nimbus:pins';

function readPins() {
  try {
    const saved = JSON.parse(localStorage.getItem(PIN_KEY) || 'null');
    if (Array.isArray(saved)) return saved.filter((id) => registry[id]);
  } catch { /* fall through */ }
  return DEFAULT_PINS.slice();
}

function writePins(list) {
  try { localStorage.setItem(PIN_KEY, JSON.stringify(list)); } catch { /* blocked */ }
}

let pins = readPins();

export function initTaskbar() {
  const bar = document.getElementById('taskbar');
  const apps = $('#tb-apps');
  const clockEl = $('#tb-clock');
  const trayBadge = $('#tb-bell .tb-badge');

  const alignBar = () => { bar.dataset.align = prefs.get('taskbarAlign'); };
  alignBar();
  bus.on('pref:taskbarAlign', alignBar);

  /* --- app buttons ------------------------------------------------------ */
  const renderApps = raf(() => {
    const running = wm.all();
    const ids = [...new Set([...pins, ...running.map((w) => w.appId)])];

    fill(apps, ...ids.map((id) => {
      const app = registry[id];
      if (!app) return null;

      const open = running.filter((w) => w.appId === id);
      const active = open.some((w) => w === wm.focusedWindow() && w.state !== 'min');

      const button = h('button.tb-app', {
        type: 'button',
        title: app.name,
        'aria-label': app.name,
        dataset: { app: id, state: !open.length ? 'idle' : active ? 'active' : 'open' },
        onclick: () => activate(id),
        oncontextmenu: (e) => contextMenu(e, appMenu(id)),
      },
        appTile(app, 24),
        h('span.tb-indicator'),
      );
      return button;
    }));
  });

  function activate(id) {
    const open = wm.ofApp(id);
    closeFlyout();
    if (!open.length) return bus.emit('open:app', { id });

    const front = wm.focusedWindow();
    if (open.length === 1) {
      const w = open[0];
      if (w.state === 'min') wm.restore(w);
      else if (w === front) wm.minimise(w);
      else wm.focus(w);
      return;
    }
    // Several windows: cycle through them.
    const i = open.indexOf(front);
    const next = open[(i + 1) % open.length];
    if (next.state === 'min') wm.restore(next);
    else wm.focus(next);
  }

  function appMenu(id) {
    const app = registry[id];
    const open = wm.ofApp(id);
    const pinned = pins.includes(id);
    return [
      ...(open.length > 1
        ? [...open.map((w) => ({ label: w.title, action: () => wm.focus(w) })), '-']
        : []),
      { label: 'Open new window', glyph: 'plus', action: () => bus.emit('open:app', { id, fresh: true }) },
      {
        label: pinned ? 'Unpin from taskbar' : 'Pin to taskbar',
        glyph: 'pin',
        action: () => {
          pins = pinned ? pins.filter((p) => p !== id) : [...pins, id];
          writePins(pins);
          renderApps();
        },
      },
      '-',
      { label: 'Close all windows', glyph: 'close', disabled: !open.length, danger: true, action: () => wm.closeApp(id) },
    ];
  }

  /* --- clock ------------------------------------------------------------ */
  const tickClock = () => {
    const now = new Date();
    fill(clockEl,
      h('span', now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })),
      h('span', now.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' })),
    );
  };
  tickClock();
  setInterval(tickClock, 15000);

  /* --- fixed buttons ---------------------------------------------------- */
  on($('#tb-start'), 'click', () => showFlyout('start'));
  on($('#tb-search'), 'click', () => showFlyout('search'));
  on($('#tb-taskview'), 'click', () => showFlyout('taskview'));
  on($('#tb-widgets'), 'click', () => bus.emit('open:app', { id: 'clock' }));
  on($('#tb-tray'), 'click', () => showFlyout('quick'));
  on($('#tb-bell'), 'click', () => showFlyout('notifications'));

  on(bar, 'contextmenu', (e) => {
    if (e.target.closest('.tb-app')) return;
    contextMenu(e, [
      { label: 'Task View', glyph: 'taskview', action: () => showFlyout('taskview') },
      { label: 'Show the desktop', glyph: 'monitor', action: () => wm.toggleDesktop() },
      '-',
      { label: 'Taskbar settings', glyph: 'settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'taskbar' }) },
    ]);
  });

  bus.on('wm:change', renderApps);
  bus.on('notifications:count', (n) => {
    trayBadge.textContent = n > 9 ? '9+' : String(n);
    trayBadge.classList.toggle('on', n > 0);
  });

  renderApps();
}

/* ---------------------------------------------------------------------------
   Start
   -------------------------------------------------------------------------*/

export function initStart() {
  const el = document.getElementById('start');
  const pinnedEl = $('#start-pinned');
  const recentEl = $('#start-recent');
  const searchEl = $('#start-search');
  let showingAll = false;

  const renderPinned = () => {
    const list = showingAll ? APPS.map((a) => a.id) : START_PINS;
    fill(pinnedEl, ...list.map((id) => {
      const app = registry[id];
      if (!app) return null;
      return h('button.start-app', {
        type: 'button',
        onclick: () => { closeFlyout(); bus.emit('open:app', { id }); },
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'Open', glyph: 'plus', action: () => { closeFlyout(); bus.emit('open:app', { id }); } },
          {
            label: pins.includes(id) ? 'Unpin from taskbar' : 'Pin to taskbar',
            glyph: 'pin',
            action: () => {
              pins = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
              writePins(pins);
              bus.emit('wm:change');
            },
          },
        ]),
      }, appTile(app, 44), h('span', app.name));
    }));
  };

  const renderRecent = () => {
    // Most recently modified files, wherever they live.
    const found = [];
    const walk = (path, depth = 0) => {
      if (depth > 4) return;
      for (const item of fs.list(path)) {
        if (item.kind === 'file') found.push(item);
        else walk(item.path, depth + 1);
      }
    };
    walk('');
    found.sort((a, b) => b.modified - a.modified);

    fill(recentEl, ...found.slice(0, 6).map((item) =>
      h('button.start-recent', {
        type: 'button',
        onclick: () => { closeFlyout(); bus.emit('open:file', { path: item.path }); },
      },
        fileIcon(item.name, item.kind, 28),
        h('span.sr-text',
          h('b', item.name),
          h('small', '/' + (fs.dirname(item.path) || 'This PC')),
        ),
      )));
  };

  const allBtn = h('button.start-all', {
    type: 'button',
    onclick: () => {
      showingAll = !showingAll;
      allBtn.replaceChildren(document.createTextNode(showingAll ? 'Back' : 'All apps'),
        icon(showingAll ? 'chevronLeft' : 'chevronRight', 14));
      $('#start-pinned-title').textContent = showingAll ? 'All apps' : 'Pinned';
      renderPinned();
    },
  }, 'All apps', icon('chevronRight', 14));

  $('#start-pinned-head').appendChild(allBtn);

  on(searchEl, 'input', () => {
    const q = searchEl.value.trim();
    if (!q) return renderPinned();
    const hits = APPS.filter((a) => a.name.toLowerCase().includes(q.toLowerCase()));
    fill(pinnedEl, ...(hits.length
      ? hits.map((app) => h('button.start-app', {
          type: 'button',
          onclick: () => { closeFlyout(); bus.emit('open:app', { id: app.id }); },
        }, appTile(app, 44), h('span', app.name)))
      : [h('p.start-empty', 'No apps match that.')]));
  });

  on(searchEl, 'keydown', (e) => {
    if (e.key !== 'Enter') return;
    pinnedEl.querySelector('.start-app')?.click();
  });

  on($('#start-power'), 'click', (e) => contextMenu(e, [
    { label: 'Sleep', glyph: 'moon', action: () => bus.emit('session:lock') },
    { label: 'Restart', glyph: 'refresh', action: () => location.reload() },
    { label: 'Sign out', glyph: 'power', action: () => bus.emit('session:lock') },
  ]));

  on($('#start-user'), 'click', () => {
    closeFlyout();
    bus.emit('open:app', { id: 'settings', arg: 'about' });
  });

  registerFlyout('start', {
    el,
    onOpen() {
      showingAll = false;
      searchEl.value = '';
      $('#start-pinned-title').textContent = 'Pinned';
      allBtn.replaceChildren(document.createTextNode('All apps'), icon('chevronRight', 14));
      renderPinned();
      renderRecent();
      setTimeout(() => searchEl.focus(), 80);
    },
  });

  bus.on('fs:change', () => { if (currentFlyout() === 'start') renderRecent(); });
  el.setAttribute('inert', '');
}

/* ---------------------------------------------------------------------------
   Search
   -------------------------------------------------------------------------*/

export function initSearch() {
  const el = document.getElementById('search');
  const input = $('#search-input');
  const results = $('#search-results');

  const render = () => {
    const q = input.value.trim();
    if (!q) {
      fill(results,
        h('p.sr-title', 'Top apps'),
        ...APPS.slice(0, 5).map((app) => row(appTile(app, 28), app.name, 'App', () => {
          closeFlyout();
          bus.emit('open:app', { id: app.id });
        })),
      );
      return;
    }

    const apps = APPS.filter((a) => a.name.toLowerCase().includes(q.toLowerCase()));
    const files = fs.search(q).slice(0, 12);

    fill(results,
      apps.length ? h('p.sr-title', 'Apps') : null,
      ...apps.map((app) => row(appTile(app, 28), app.name, 'App', () => {
        closeFlyout();
        bus.emit('open:app', { id: app.id });
      })),
      files.length ? h('p.sr-title', 'Files') : null,
      ...files.map((item) => row(
        fileIcon(item.name, item.kind, 24),
        item.name,
        '/' + (fs.dirname(item.path) || 'This PC'),
        () => { closeFlyout(); bus.emit('open:file', { path: item.path }); },
      )),
      (!apps.length && !files.length)
        ? h('p.start-empty', `Nothing on this device matches “${q}”.`)
        : null,
    );
  };

  const row = (art, title, sub, action) =>
    h('button.sr-row', { type: 'button', onclick: action },
      h('span.sr-art', art),
      h('span.sr-text', h('b', title), h('small', sub)),
    );

  on(input, 'input', render);
  on(input, 'keydown', (e) => {
    if (e.key === 'Enter') results.querySelector('.sr-row')?.click();
  });

  registerFlyout('search', {
    el,
    onOpen() { input.value = ''; render(); setTimeout(() => input.focus(), 80); },
  });

  el.setAttribute('inert', '');
}

/* ---------------------------------------------------------------------------
   Quick settings
   -------------------------------------------------------------------------*/

export function initQuickSettings() {
  const el = document.getElementById('quick');
  const grid = $('#quick-grid');

  const toggles = [
    { id: 'wifi', label: 'Wi-Fi', glyph: 'wifi', on: true },
    { id: 'bluetooth', label: 'Bluetooth', glyph: 'bluetooth', on: false },
    { id: 'airplane', label: 'Aeroplane mode', glyph: 'airplane', on: false },
    { id: 'nightlight', label: 'Night light', glyph: 'nightlight', on: false },
    { id: 'cast', label: 'Cast', glyph: 'cast', on: false },
    {
      id: 'theme',
      label: 'Dark mode',
      glyph: 'moon',
      get on() {
        const t = prefs.get('theme');
        return t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      },
    },
  ];

  const render = () => {
    fill(grid, ...toggles.map((t) =>
      h('button.qs-tile' + (t.on ? '.on' : ''), {
        type: 'button',
        'aria-pressed': String(!!t.on),
        onclick: () => {
          if (t.id === 'theme') {
            const dark = t.on;
            prefs.set('theme', dark ? 'light' : 'dark');
            bus.emit('chrome:apply');
          } else {
            t.on = !t.on;
          }
          render();
        },
      }, icon(t.glyph, 18), h('span', t.label))));
  };

  const slider = (label, glyph, initial, onInput) => {
    const range = h('input.slider', {
      type: 'range', min: 0, max: 100, value: initial, 'aria-label': label,
      oninput: (e) => onInput(Number(e.target.value)),
    });
    return h('div.qs-slider', icon(glyph, 16), range);
  };

  fill($('#quick-sliders'),
    slider('Brightness', 'brightness', 100, (v) => {
      // A real brightness control is not available to a web page; dimming the
      // desktop is the honest approximation, and it is reversible.
      document.getElementById('shell').style.setProperty('--screen-dim', String(1 - (100 - v) / 180));
    }),
    slider('Volume', 'volume', 60, () => { /* nothing here makes sound */ }),
  );

  on($('#quick-settings-link'), 'click', () => {
    closeFlyout();
    bus.emit('open:app', { id: 'settings' });
  });

  registerFlyout('quick', { el, onOpen: render });
  el.setAttribute('inert', '');
  render();
}

/* ---------------------------------------------------------------------------
   Notification centre
   -------------------------------------------------------------------------*/

const notifications = [];

export function initNotifications() {
  const el = document.getElementById('notifications');
  const list = $('#notif-list');
  const cal = $('#notif-calendar');

  const renderList = () => {
    if (!notifications.length) {
      fill(list, h('div.notif-empty', icon('bell', 32, { weight: 1.2 }), h('p', 'No new notifications')));
    } else {
      fill(list, ...notifications.map((n) =>
        h('article.notif', { onclick: () => { n.action?.(); closeFlyout(); } },
          h('span.notif-art', registry[n.app] ? appTile(registry[n.app], 26) : icon('info', 20)),
          h('div.notif-text', h('b', n.title), h('p', n.body)),
          h('button.notif-x', {
            type: 'button', 'aria-label': 'Dismiss',
            onclick: (e) => {
              e.stopPropagation();
              notifications.splice(notifications.indexOf(n), 1);
              renderList();
              bus.emit('notifications:count', notifications.length);
            },
          }, icon('close', 12)),
        )));
    }
    $('#notif-clear').disabled = !notifications.length;
  };

  const renderCalendar = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const first = new Date(year, month, 1);
    // Monday-first, like most of the world.
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();

    fill(cal,
      h('div.cal-head',
        h('b', now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
      ),
      h('div.cal-grid',
        ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => h('span.cal-dow', d)),
        ...Array.from({ length: lead }, () => h('span')),
        ...Array.from({ length: days }, (_, i) =>
          h('span.cal-day' + (i + 1 === now.getDate() ? '.today' : ''), String(i + 1))),
      ),
    );
  };

  on($('#notif-clear'), 'click', () => {
    notifications.length = 0;
    renderList();
    bus.emit('notifications:count', 0);
  });

  registerFlyout('notifications', {
    el,
    onOpen() { renderList(); renderCalendar(); },
  });

  el.setAttribute('inert', '');
  renderList();
  renderCalendar();
}

/** Raise a toast, and keep it in the notification centre. */
export function notify({ title, body, app, action }) {
  const record = { title, body, app, action, at: Date.now() };
  notifications.unshift(record);
  if (notifications.length > 20) notifications.length = 20;
  bus.emit('notifications:count', notifications.length);

  const host = document.getElementById('toasts');
  const el = h('div.toast.acrylic', {
    role: 'status',
    onclick: () => { action?.(); dismiss(); },
  },
    h('span.toast-art', registry[app] ? appTile(registry[app], 28) : icon('info', 22)),
    h('div.toast-text', h('b', title), h('p', body)),
    h('button.toast-x', {
      type: 'button', 'aria-label': 'Dismiss',
      onclick: (e) => { e.stopPropagation(); dismiss(); },
    }, icon('close', 12)),
  );

  let done = false;
  function dismiss() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }

  host.appendChild(el);
  const timer = setTimeout(dismiss, 5200);
}

/* ---------------------------------------------------------------------------
   Task View
   -------------------------------------------------------------------------*/

export function initTaskView() {
  const el = document.getElementById('taskview');
  const grid = $('#tv-grid');

  const render = () => {
    const list = wm.all();
    if (!list.length) {
      fill(grid, h('div.tv-empty',
        icon('taskview', 44, { weight: 1.1 }),
        h('p', 'No open windows'),
        h('button.btn.accent', {
          type: 'button',
          onclick: () => { closeFlyout(); showFlyout('start'); },
        }, 'Open Start'),
      ));
      return;
    }

    fill(grid, ...list.map((win) =>
      h('button.tv-card', {
        type: 'button',
        onclick: () => {
          closeFlyout();
          if (win.state === 'min') wm.restore(win);
          else wm.focus(win);
        },
      },
        h('span.tv-thumb',
          h('span.tv-thumb-bar', appTile(win.app, 14), h('span', win.title)),
          h('span.tv-thumb-body', { style: { background: win.app.colour } }),
        ),
        h('span.tv-label', appTile(win.app, 16), h('span', win.title)),
        h('span.tv-close', {
          role: 'button',
          'aria-label': 'Close ' + win.title,
          onclick: (e) => { e.stopPropagation(); wm.close(win); render(); },
        }, icon('close', 11)),
      )));
  };

  registerFlyout('taskview', { el, onOpen: render });
  el.setAttribute('inert', '');
  bus.on('wm:change', () => { if (currentFlyout() === 'taskview') render(); });
}

/* ---------------------------------------------------------------------------
   Lock screen
   -------------------------------------------------------------------------*/

export function initLock() {
  const el = document.getElementById('lock');
  const clockEl = $('#lock-clock');
  const dateEl = $('#lock-date');

  const tick = () => {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    dateEl.textContent = now.toLocaleDateString(undefined, {
      weekday: 'long', day: 'numeric', month: 'long',
    });
  };

  const unlock = () => {
    el.classList.remove('on');
    el.setAttribute('inert', '');
  };

  const lock = () => {
    closeFlyout();
    tick();
    el.classList.add('on');
    el.removeAttribute('inert');
  };

  on(el, 'click', unlock);
  on(el, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') unlock(); });

  bus.on('session:lock', lock);
  tick();
  setInterval(tick, 10000);
  el.setAttribute('inert', '');
}

/* ---------------------------------------------------------------------------
   Global dismiss
   -------------------------------------------------------------------------*/

export function initDismiss() {
  on(window, 'pointerdown', (e) => {
    if (!e.target.closest('.ctx-menu')) closeContextMenu();

    if (!openFlyout) return;
    const f = flyouts.get(openFlyout);
    // A click inside the flyout, or on the taskbar button that owns it, is
    // not a dismissal — the button's own handler decides.
    if (f?.el.contains(e.target) || e.target.closest('#taskbar')) return;
    closeFlyout();
  }, true);

  on(window, 'blur', () => closeContextMenu());
}
