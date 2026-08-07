/* ============================================================================
   NIMBUS — shell

   The desktop, the taskbar, Start, the two tray flyouts, Task View, toasts
   and the context menu. Everything that is not a window and not an app.
   ========================================================================== */

import {
  h, fill, $, on, bus, prefs, fs, icon, appTile, fileIcon, clamp, raf,
  formatSize, formatDate,
} from './core.js';
import { play } from './sound.js';
import {
  contextMenu, closeContextMenu, clipboard, setClipboard, pasteInto,
  renameItem, shareItem, showProperties, sheet, promptSheet,
} from './ui.js';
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
  let sortBy = 'name';

  const order = {
    name: (a, b) => 0,                                    // fs.list already sorts by name
    type: (a, b) => fs.extname(a.name).localeCompare(fs.extname(b.name)),
    date: (a, b) => (b.modified || 0) - (a.modified || 0),
  };

  const render = () => {
    if (prefs.get('showDesktopIcons') === false) return void fill(el);
    const items = fs.list('Desktop').sort(order[sortBy]);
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
            {
              row: [
                { label: 'Cut', glyph: 'cut', action: () => setClipboard(item, true) },
                { label: 'Copy', glyph: 'copy', action: () => setClipboard(item, false) },
                { label: 'Rename', glyph: 'rename', action: () => renameItem(item, render) },
                { label: 'Share', glyph: 'share', action: () => shareItem(item) },
                { label: 'Delete', glyph: 'trash', danger: true, action: () => { fs.remove(item.path); selected = null; } },
              ],
            },
            { label: 'Open', glyph: 'plus', action: () => bus.emit('open:file', { path: item.path }) },
            {
              label: 'Open with',
              glyph: 'apps',
              submenu: ['notepad', 'browser', 'photos'].map((id) => ({
                label: registry[id].name,
                glyph: registry[id].icon,
                action: () => bus.emit('open:app', { id, arg: item.path, fresh: true }),
              })),
            },
            { label: 'Show in File Explorer', glyph: 'folder', action: () => bus.emit('open:app', { id: 'explorer', arg: 'Desktop' }) },
            '-',
            { label: 'Properties', glyph: 'info', action: () => showProperties(item) },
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
        label: 'View',
        glyph: 'eye',
        submenu: [
          { label: 'Large icons', glyph: 'grid', action: () => setIconSize('large') },
          { label: 'Medium icons', glyph: 'grid', action: () => setIconSize('medium') },
          { label: 'Small icons', glyph: 'grid', action: () => setIconSize('small') },
          '-',
          {
            label: prefs.get('showDesktopIcons') === false ? 'Show desktop icons' : 'Hide desktop icons',
            glyph: 'eye',
            action: () => { prefs.set('showDesktopIcons', prefs.get('showDesktopIcons') === false); render(); },
          },
        ],
      },
      {
        label: 'Sort by',
        glyph: 'sort',
        submenu: [
          { label: 'Name', glyph: 'list', action: () => { sortBy = 'name'; render(); } },
          { label: 'Type', glyph: 'apps', action: () => { sortBy = 'type'; render(); } },
          { label: 'Date modified', glyph: 'clock', action: () => { sortBy = 'date'; render(); } },
        ],
      },
      { label: 'Refresh', glyph: 'refresh', action: render },
      '-',
      {
        label: 'New',
        glyph: 'plus',
        submenu: [
          { label: 'Folder', glyph: 'folder', action: () => fs.mkdir('Desktop/' + fs.uniqueName('Desktop', 'New folder')) },
          { label: 'Text Document', glyph: 'notepad', action: () => fs.write('Desktop/' + fs.uniqueName('Desktop', 'New Text Document.txt'), '') },
        ],
      },
      '-',
      { label: 'Next desktop background', glyph: 'photos', action: () => prefs.set('wallpaper', (Number(prefs.get('wallpaper')) + 1) % WALLPAPERS.length) },
      { label: 'Display settings', glyph: 'monitor', action: () => bus.emit('open:app', { id: 'settings', arg: 'system' }) },
      { label: 'Personalise', glyph: 'palette', action: () => bus.emit('open:app', { id: 'settings', arg: 'personalisation' }) },
      '-',
      { label: 'Open in Terminal', glyph: 'terminal', action: () => bus.emit('open:app', { id: 'terminal' }) },
    ]);
  });

  const setIconSize = (size) => { prefs.set('iconSize', size); el.dataset.icons = size; render(); };
  el.dataset.icons = prefs.get('iconSize') || 'medium';

  render();
  bus.on('fs:change', render);
  bus.on('pref:showDesktopIcons', render);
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
        oncontextmenu: (e) => contextMenu(e, appMenu(id), { more: false }),
        onpointerenter: () => {
          clearTimeout(previewTimer);
          previewTimer = setTimeout(() => showPreview(button, id), 480);
        },
        onpointerleave: () => {
          clearTimeout(previewTimer);
          previewTimer = setTimeout(() => {
            if (!previewEl?.matches(':hover')) hidePreview();
          }, 200);
        },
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

  /* A taskbar jump list: the app's own windows first, then the verbs. */
  function appMenu(id) {
    const app = registry[id];
    const open = wm.ofApp(id);
    const pinned = pins.includes(id);
    return [
      ...(open.length > 1
        ? [...open.map((w) => ({ label: w.title, glyph: app.icon, action: () => wm.focus(w) })), '-']
        : []),
      { label: app.name, glyph: app.icon, action: () => bus.emit('open:app', { id }) },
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
      {
        label: open.length > 1 ? 'Close all windows' : 'Close window',
        glyph: 'close',
        disabled: !open.length,
        danger: true,
        action: () => wm.closeApp(id),
      },
    ];
  }

  /* ── Hover previews ─────────────────────────────────────────────────────
     Windows shows a live thumbnail card above the taskbar button. There is no
     way to rasterise a live DOM subtree cheaply, so the card shows the window's
     real title and app colour rather than pretending to be a screenshot. */
  let previewEl = null;
  let previewTimer = 0;

  function showPreview(button, id) {
    const open = wm.ofApp(id);
    if (!open.length || wm.isCompact()) return;

    hidePreview();
    previewEl = h('div.tb-preview.acrylic',
      ...open.map((win) =>
        h('button.tbp-card', {
          type: 'button',
          onclick: () => {
            hidePreview();
            if (win.state === 'min') wm.restore(win);
            else wm.focus(win);
          },
        },
          h('span.tbp-head',
            appTile(win.app, 14),
            h('span.tbp-title', win.title),
            h('span.tbp-x', {
              role: 'button',
              'aria-label': 'Close ' + win.title,
              onclick: (e) => { e.stopPropagation(); wm.close(win); hidePreview(); },
            }, icon('close', 10)),
          ),
          h('span.tbp-body', { style: { background: win.app.colour } }),
        )),
    );

    document.getElementById('shell').appendChild(previewEl);

    const r = button.getBoundingClientRect();
    const p = previewEl.getBoundingClientRect();
    previewEl.style.left = Math.round(clamp(r.left + r.width / 2 - p.width / 2, 6, window.innerWidth - p.width - 6)) + 'px';
    previewEl.style.bottom = Math.round(window.innerHeight - r.top + 6) + 'px';

    on(previewEl, 'pointerleave', hidePreview);
  }

  function hidePreview() {
    clearTimeout(previewTimer);
    previewEl?.remove();
    previewEl = null;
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
  on($('#tb-widgets'), 'click', () => showFlyout('widgets'));
  on($('#tb-tray'), 'click', () => showFlyout('quick'));
  on($('#tb-bell'), 'click', () => showFlyout('notifications'));

  on(bar, 'contextmenu', (e) => {
    if (e.target.closest('.tb-app')) return;
    contextMenu(e, [
      { label: 'Task View', glyph: 'taskview', key: 'Win+Tab', action: () => showFlyout('taskview') },
      { label: 'Widgets', glyph: 'widgets', action: () => showFlyout('widgets') },
      { label: 'Show the desktop', glyph: 'monitor', key: 'Win+D', action: () => wm.toggleDesktop() },
      '-',
      {
        label: 'Taskbar alignment',
        glyph: 'apps',
        submenu: [
          { label: 'Centre', glyph: prefs.get('taskbarAlign') === 'center' ? 'check' : null, action: () => prefs.set('taskbarAlign', 'center') },
          { label: 'Left', glyph: prefs.get('taskbarAlign') === 'left' ? 'check' : null, action: () => prefs.set('taskbarAlign', 'left') },
        ],
      },
      { label: 'Taskbar settings', glyph: 'settings', action: () => bus.emit('open:app', { id: 'settings', arg: 'taskbar' }) },
    ], { more: false });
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
  const dotsEl = $('#start-dots');
  const recentEl = $('#start-recent');
  const searchEl = $('#start-search');
  let showingAll = false;

  /* The pinned grid is 6 across and 3 down, paged, with dots down the right —
     the actual Windows 11 geometry. All-apps replaces it with an A–Z list. */
  const PER_PAGE = 18;
  let page = 0;

  const appButton = (app) => h('button.start-app', {
    type: 'button',
    onclick: () => { closeFlyout(); bus.emit('open:app', { id: app.id }); },
    oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', glyph: 'plus', action: () => { closeFlyout(); bus.emit('open:app', { id: app.id }); } },
      {
        label: pins.includes(app.id) ? 'Unpin from taskbar' : 'Pin to taskbar',
        glyph: 'pin',
        action: () => {
          pins = pins.includes(app.id) ? pins.filter((p) => p !== app.id) : [...pins, app.id];
          writePins(pins);
          bus.emit('wm:change');
        },
      },
      '-',
      { label: 'App settings', glyph: 'settings', action: () => { closeFlyout(); bus.emit('open:app', { id: 'settings' }); } },
    ], { more: false }),
  }, appTile(app, 44), h('span', app.name));

  const renderPinned = () => {
    pinnedEl.classList.toggle('as-list', showingAll);
    dotsEl.hidden = showingAll;

    if (showingAll) {
      // Grouped by initial, the way the All apps list is.
      const sorted = APPS.slice().sort((a, b) => a.name.localeCompare(b.name));
      const groups = new Map();
      for (const app of sorted) {
        const letter = app.name[0].toUpperCase();
        if (!groups.has(letter)) groups.set(letter, []);
        groups.get(letter).push(app);
      }
      fill(pinnedEl, ...[...groups].flatMap(([letter, list]) => [
        h('div.start-letter', letter),
        ...list.map((app) => h('button.start-row', {
          type: 'button',
          onclick: () => { closeFlyout(); bus.emit('open:app', { id: app.id }); },
        }, appTile(app, 28), h('span', app.name))),
      ]));
      return;
    }

    const ids = START_PINS.filter((id) => registry[id]);
    const pages = Math.max(1, Math.ceil(ids.length / PER_PAGE));
    page = clamp(page, 0, pages - 1);

    fill(pinnedEl, ...ids
      .slice(page * PER_PAGE, (page + 1) * PER_PAGE)
      .map((id) => appButton(registry[id])));

    fill(dotsEl, ...Array.from({ length: pages }, (_, i) =>
      h('button.start-dot' + (i === page ? '.on' : ''), {
        type: 'button',
        'aria-label': `Page ${i + 1} of ${pages}`,
        'aria-current': i === page ? 'true' : null,
        onclick: () => { page = i; renderPinned(); },
      })));
    dotsEl.hidden = pages < 2;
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
      page = 0;
      play('tap');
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
    onOpen() { play('tap'); input.value = ''; render(); setTimeout(() => input.focus(), 80); },
  });

  el.setAttribute('inert', '');
}

/* ---------------------------------------------------------------------------
   Quick settings
   -------------------------------------------------------------------------*/

export function initQuickSettings() {
  const el = document.getElementById('quick');
  const grid = $('#quick-grid');
  const subEl = $('#quick-sub');

  /* Wi-Fi and Bluetooth are split buttons: the tile toggles, the chevron opens
     a list of things to connect to. That split is the detail that makes this
     panel recognisable. */
  const NETWORKS = [
    { name: 'Nimbus-Local', secure: true, bars: 3, connected: true },
    { name: 'This device only', secure: false, bars: 3 },
  ];
  const DEVICES = [
    { name: 'No paired devices', muted: true },
  ];

  const toggles = [
    {
      id: 'wifi', label: 'Wi-Fi', glyph: 'wifi', on: true,
      sub: () => ({
        title: 'Wi-Fi',
        rows: NETWORKS.map((n) => ({
          label: n.name,
          detail: n.connected ? 'Connected, no internet' : (n.secure ? 'Secured' : 'Open'),
          glyph: 'wifi',
          on: !!n.connected,
        })),
      }),
    },
    {
      id: 'bluetooth', label: 'Bluetooth', glyph: 'bluetooth', on: false,
      sub: () => ({ title: 'Bluetooth', rows: DEVICES.map((d) => ({ label: d.name, muted: true })) }),
    },
    { id: 'airplane', label: 'Aeroplane mode', glyph: 'airplane', on: false },
    {
      id: 'nightlight', label: 'Night light', glyph: 'nightlight', on: false,
      apply(on) {
        // A warm overlay is the honest version of a colour-temperature shift.
        document.getElementById('shell').classList.toggle('night', on);
      },
    },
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

  let openSub = null;

  const renderSub = () => {
    if (!openSub) { subEl.hidden = true; return void fill(subEl); }
    const { title, rows } = openSub.sub();
    subEl.hidden = false;
    fill(subEl,
      h('div.qs-sub-head',
        h('button.icon-btn', {
          type: 'button', 'aria-label': 'Back',
          onclick: () => { openSub = null; renderSub(); },
        }, icon('chevronLeft', 16)),
        h('b', title),
      ),
      ...rows.map((r) => h('div.qs-sub-row' + (r.muted ? '.muted' : '') + (r.on ? '.on' : ''),
        r.glyph ? icon(r.glyph, 16) : h('span.ctx-gap'),
        h('span.qsr-text', h('b', r.label), r.detail ? h('small', r.detail) : null),
        r.on ? icon('check', 14, { weight: 2 }) : null,
      )),
    );
  };

  const render = () => {
    fill(grid, ...toggles.map((t) => {
      const tile = h('button.qs-tile' + (t.on ? '.on' : ''), {
        type: 'button',
        'aria-pressed': String(!!t.on),
        onclick: () => {
          if (t.id === 'theme') {
            prefs.set('theme', t.on ? 'light' : 'dark');
            bus.emit('chrome:apply');
          } else {
            t.on = !t.on;
            t.apply?.(t.on);
          }
          play('toggle');
          render();
        },
      }, icon(t.glyph, 18), h('span', t.label));

      if (!t.sub) return tile;

      return h('div.qs-split' + (t.on ? '.on' : ''),
        tile,
        h('button.qs-chevron', {
          type: 'button',
          'aria-label': `${t.label} settings`,
          onclick: () => { openSub = t; renderSub(); },
        }, icon('chevronRight', 14, { weight: 2 })),
      );
    }));
    renderSub();
  };

  const slider = (label, glyph, initial, onInput) => {
    const value = h('span.qs-value', initial + '%');
    const range = h('input.slider', {
      type: 'range', min: 0, max: 100, value: initial, 'aria-label': label,
      oninput: (e) => {
        value.textContent = e.target.value + '%';
        onInput(Number(e.target.value));
      },
    });
    return h('div.qs-slider', icon(glyph, 16), range, value);
  };

  fill($('#quick-sliders'),
    slider('Brightness', 'brightness', 100, (v) => {
      // A real brightness control is not available to a web page; dimming the
      // desktop is the honest approximation, and it is reversible.
      document.getElementById('shell').style.setProperty('--screen-dim', String(1 - (100 - v) / 180));
    }),
    slider('Volume', 'volume', 50, (v) => prefs.set('sounds', v > 0)),
  );

  on($('#quick-settings-link'), 'click', () => {
    closeFlyout();
    bus.emit('open:app', { id: 'settings' });
  });

  on($('#quick-edit'), 'click', () => {
    notify({
      title: 'Quick settings are fixed',
      body: 'This panel ships with the six toggles it has; there is no editor behind the pencil.',
      app: 'settings',
    });
  });

  registerFlyout('quick', {
    el,
    onOpen() { openSub = null; play('tap'); render(); },
  });
  el.setAttribute('inert', '');
  render();
}

/* ---------------------------------------------------------------------------
   Widgets board

   Windows 11 slides a board of cards in from the left. There is no weather
   service behind this one, so every card reports on something the page can
   actually know — the system itself, the file system, the clock.
   -------------------------------------------------------------------------*/

export function initWidgets() {
  const el = document.getElementById('widgets');
  const board = $('#widgets-board');

  const card = (title, glyph, body, action) =>
    h('article.widget' + (action ? '.tappable' : ''), {
      onclick: action ? () => { closeFlyout(); action(); } : null,
    },
      h('header.widget-head', icon(glyph, 15), h('span', title),
        action ? icon('chevronRight', 13, { weight: 2 }) : null),
      h('div.widget-body', body),
    );

  const render = () => {
    const now = new Date();

    // Every file in the tree, newest first — the "recent" card has real data.
    const recent = [];
    const walk = (path, depth = 0) => {
      if (depth > 4) return;
      for (const item of fs.list(path)) {
        if (item.kind === 'file') recent.push(item);
        else walk(item.path, depth + 1);
      }
    };
    walk('');
    recent.sort((a, b) => b.modified - a.modified);

    const files = recent.length;
    const bytes = recent.reduce((n, f) => n + (f.size || 0), 0);

    fill(board,
      card('Clock', 'clock',
        h('div.w-clock',
          h('b', now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })),
          h('span', now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })),
        ),
        () => bus.emit('open:app', { id: 'clock' })),

      card('Your files', 'folder',
        h('div.w-files',
          h('div.w-stat', h('b', String(files)), h('span', files === 1 ? 'file' : 'files')),
          h('div.w-stat', h('b', formatSize(bytes)), h('span', 'stored on this device')),
        ),
        () => bus.emit('open:app', { id: 'explorer', arg: 'Documents' })),

      card('Recently changed', 'edit',
        recent.length
          ? h('div.w-list', ...recent.slice(0, 4).map((item) =>
              h('div.w-row', fileIcon(item.name, item.kind, 18),
                h('span.w-name', item.name),
                h('span.w-when', new Date(item.modified).toLocaleDateString()))))
          : h('p.w-empty', 'Nothing yet.')),

      card('Tips', 'tips',
        h('ul.w-tips',
          h('li', 'Hover a window’s maximise button for snap layouts.'),
          h('li', 'Drag a window to a screen edge to fill half of it.'),
          h('li', 'Start typing on the desktop to search.'),
        )),

      card('This device', 'monitor',
        h('div.w-list',
          h('div.w-row', h('span.w-name', 'Display'), h('span.w-when', `${window.innerWidth} × ${window.innerHeight}`)),
          h('div.w-row', h('span.w-name', 'Network'), h('span.w-when', navigator.onLine ? 'Online' : 'Offline')),
          h('div.w-row', h('span.w-name', 'Storage'), h('span.w-when', 'This browser')),
        ),
        () => bus.emit('open:app', { id: 'settings', arg: 'system' })),
    );
  };

  registerFlyout('widgets', { el, onOpen() { play('tap'); render(); } });
  el.setAttribute('inert', '');
}

/* ---------------------------------------------------------------------------
   Alt+Tab

   A centred grid of window cards over a dimmed acrylic field, cycled by
   repeated Tab presses while Alt is held, committed on release.
   -------------------------------------------------------------------------*/

let altTabEl = null;
let altIndex = 0;
let altList = [];

export function altTabStep(dir) {
  const list = wm.all();
  if (list.length < 2) return;

  if (!altTabEl) {
    altList = list;
    // Start from the window after the focused one, which is what Alt+Tab does.
    const from = list.indexOf(wm.focusedWindow());
    altIndex = (from + (dir > 0 ? 1 : -1) + list.length) % list.length;

    altTabEl = h('div#alt-tab.acrylic', { role: 'dialog', 'aria-label': 'Switch window' },
      h('div.at-grid'));
    document.getElementById('shell').appendChild(altTabEl);
  } else {
    altIndex = (altIndex + dir + altList.length) % altList.length;
  }

  fill(altTabEl.querySelector('.at-grid'), ...altList.map((win, i) =>
    h('button.at-card' + (i === altIndex ? '.on' : ''), {
      type: 'button',
      onclick: () => { altIndex = i; altTabCommit(); },
    },
      h('span.at-thumb', { style: { background: win.app.colour } }),
      h('span.at-label', appTile(win.app, 15), h('span', win.title)),
    )));
}

export function altTabCommit() {
  if (!altTabEl) return;
  altTabEl.remove();
  altTabEl = null;

  const win = altList[altIndex];
  altList = [];
  if (!win) return;
  if (win.state === 'min') wm.restore(win);
  else wm.focus(win);
}

export const altTabOpen = () => !!altTabEl;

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
    onOpen() { play('tap'); renderList(); renderCalendar(); },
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
  play('notify');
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

  /* The desktop strip along the bottom. Nimbus has one desktop; the strip is
     there because Task View without it is not Task View, and the "New desktop"
     button says plainly that there is only one rather than pretending. */
  const renderDesktops = () => {
    fill($('#tv-desktops'),
      h('button.tv-desk.on', { type: 'button', onclick: () => closeFlyout() },
        h('span.tv-desk-thumb', { style: { background: currentWallpaper() } }),
        h('span', 'Desktop 1'),
      ),
      h('button.tv-desk.tv-desk-new', {
        type: 'button',
        onclick: () => notify({
          title: 'One desktop',
          body: 'Nimbus runs a single desktop — its windows all live on this one.',
          app: 'settings',
        }),
      }, h('span.tv-desk-thumb', icon('plus', 20)), h('span', 'New desktop')),
    );
  };

  registerFlyout('taskview', {
    el,
    onOpen() { play('tap'); render(); renderDesktops(); },
  });
  el.setAttribute('inert', '');
  bus.on('wm:change', () => { if (currentFlyout() === 'taskview') render(); });
}

/** The current wallpaper's CSS, for thumbnails that need to match it. */
export function currentWallpaper() {
  return WALLPAPERS[clamp(Number(prefs.get('wallpaper')) || 0, 0, WALLPAPERS.length - 1)].css;
}

/* ---------------------------------------------------------------------------
   Lock screen
   -------------------------------------------------------------------------*/

export function initLock() {
  const el = document.getElementById('lock');
  const clockEl = $('#lock-clock');
  const dateEl = $('#lock-date');
  const pinField = $('#lock-pin');
  const hintEl = $('#lock-hint');

  const tick = () => {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    dateEl.textContent = now.toLocaleDateString(undefined, {
      weekday: 'long', day: 'numeric', month: 'long',
    });
  };

  /* Two stages, like the real thing: the clock, then the sign-in card. Any PIN
     is accepted — there is no account behind it, and a lock screen that could
     actually shut you out of your own files would be a bug, not a feature. */
  const reveal = () => {
    if (el.dataset.stage === 'signin') return;
    el.dataset.stage = 'signin';
    setTimeout(() => pinField?.focus(), 260);
  };

  const unlock = () => {
    play('unlock');
    el.classList.remove('on');
    el.setAttribute('inert', '');
    el.dataset.stage = 'clock';
    if (pinField) pinField.value = '';
    if (hintEl) hintEl.textContent = '';
  };

  const lock = () => {
    closeFlyout();
    closeContextMenu();
    tick();
    el.dataset.stage = 'clock';
    el.classList.add('on');
    el.removeAttribute('inert');
    play('lock');
  };

  on(el, 'pointerdown', (e) => {
    if (el.dataset.stage === 'signin') return;   // the card handles its own clicks
    if (e.target.closest('.lock-card')) return;
    reveal();
  });

  on(el, 'keydown', (e) => {
    if (el.dataset.stage !== 'signin') {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); reveal(); }
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); unlock(); }
  });

  on($('#lock-submit'), 'click', unlock);
  on($('#lock-options'), 'click', () => {
    if (hintEl) hintEl.textContent = 'There is only a PIN here, and it accepts anything.';
  });

  bus.on('session:lock', lock);
  tick();
  setInterval(tick, 10000);
  el.setAttribute('inert', '');
  el.dataset.stage = 'clock';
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


/* The shared primitives live in ui.js so the module graph stays acyclic; they
   are re-exported here because callers reach for them as part of the shell. */
export {
  contextMenu, closeContextMenu, clipboard, setClipboard, pasteInto,
  renameItem, shareItem, showProperties, sheet, promptSheet,
};
