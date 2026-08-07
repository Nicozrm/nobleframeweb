/* ============================================================================
   NIMBUS — entry point

   Boots the shell, resolves the "open this app" / "open this file" intents
   every module emits, owns the keyboard layer, and registers the service
   worker.
   ========================================================================== */

import { h, on, bus, prefs, fs, applyChrome } from './core.js';
import { wm, initWindows, setCompact, closeSnapMenu, snapTo, workArea } from './windows.js';
import { registry } from './apps.js';
import {
  initWallpaper, initDesktop, initTaskbar, initStart, initSearch,
  initQuickSettings, initNotifications, initTaskView, initLock, initDismiss,
  initWidgets, showFlyout, closeFlyout, currentFlyout, closeContextMenu, notify,
  altTabStep, altTabCommit, altTabOpen,
} from './shell.js';
import { initSound, play } from './sound.js';

/* ---------------------------------------------------------------------------
   Intents
   -------------------------------------------------------------------------*/

function openApp({ id, arg, fresh = false }) {
  const app = registry[id];
  if (!app) {
    console.warn('[nimbus] unknown app', id);
    return null;
  }

  if (!fresh) {
    const open = wm.ofApp(id);
    if (open.length && (app.singleton || arg == null)) {
      const win = open[0];
      if (win.state === 'min') wm.restore(win);
      else wm.focus(win);
      if (arg != null) win.api.setArg?.(arg);
      return win;
    }
  }

  return wm.open(app, { arg });
}

function openFile({ path }) {
  const node = fs.resolve(path);
  if (!node) return;

  if (node.kind === 'dir') return openApp({ id: 'explorer', arg: path });

  const ext = fs.extname(fs.basename(path));
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return openApp({ id: 'photos', arg: path });
  }
  return openApp({ id: 'notepad', arg: path, fresh: true });
}

/* ---------------------------------------------------------------------------
   Keyboard

   The Windows key arrives as `event.metaKey` on most platforms and as
   `event.key === 'Meta'` on its own when tapped. A bare tap opens Start; held
   with another key it is a shortcut.
   -------------------------------------------------------------------------*/

function initKeyboard() {
  let metaAlone = false;

  const editing = (target) =>
    target?.matches?.('input, textarea, select, [contenteditable="true"]');

  on(window, 'keydown', (e) => {
    // Track whether Meta was pressed on its own, so a tap can open Start.
    if (e.key === 'Meta' || e.key === 'OS') { metaAlone = true; return; }
    if (e.metaKey || e.ctrlKey || e.altKey) metaAlone = false;

    const meta = e.metaKey;

    if (e.key === 'Escape') {
      if (altTabOpen()) { altTabCommit(); e.preventDefault(); }
      if (currentFlyout()) { closeFlyout(); e.preventDefault(); }
      closeContextMenu();
      closeSnapMenu();
      return;
    }

    if (meta) {
      const k = e.key.toLowerCase();
      const shortcuts = {
        d: () => wm.toggleDesktop(),
        e: () => openApp({ id: 'explorer' }),
        a: () => showFlyout('quick'),
        n: () => showFlyout('notifications'),
        w: () => showFlyout('widgets'),
        s: () => showFlyout('search'),
        l: () => bus.emit('session:lock'),
        tab: () => showFlyout('taskview'),
        arrowleft: () => snapActive([0, 0, .5, 1]),
        arrowright: () => snapActive([.5, 0, .5, 1]),
        arrowup: () => { const w = wm.focusedWindow(); if (w && w.state !== 'max') wm.toggleMax(w); },
        arrowdown: () => {
          const w = wm.focusedWindow();
          if (!w) return;
          if (w.state === 'max' || w.state === 'snapped') wm.toggleMax(w);
          else wm.minimise(w);
        },
      };
      const fn = shortcuts[k];
      if (fn) { e.preventDefault(); metaAlone = false; fn(); }
      return;
    }

    if (e.altKey && e.key === 'Tab') {
      e.preventDefault();
      altTabStep(e.shiftKey ? -1 : 1);
      return;
    }

    if (e.altKey && e.key === 'F4') {
      e.preventDefault();
      const w = wm.focusedWindow();
      if (w) wm.close(w);
      return;
    }

    // A plain character with nothing focused starts a search, the way the
    // real Start menu does.
    if (!editing(e.target) && !currentFlyout() && e.key.length === 1 && /\S/.test(e.key)) {
      showFlyout('search');
      const input = document.getElementById('search-input');
      if (input) { input.value = e.key; input.dispatchEvent(new Event('input')); }
      e.preventDefault();
    }
  });

  on(window, 'keyup', (e) => {
    // Releasing Alt commits whatever Alt+Tab landed on.
    if (e.key === 'Alt' && altTabOpen()) { altTabCommit(); return; }

    if ((e.key === 'Meta' || e.key === 'OS') && metaAlone) {
      metaAlone = false;
      showFlyout('start');
      e.preventDefault();
    }
  });

  function snapActive(zone) {
    const w = wm.focusedWindow();
    if (w) snapTo(w, zone);
  }
}

/* ---------------------------------------------------------------------------
   Compact mode

   Below the breakpoint there is no room to place, drag or resize free-floating
   windows, so each one fills the work area instead — the same decision the
   sibling project makes, for the same reason.
   -------------------------------------------------------------------------*/

function initCompact() {
  const mq = window.matchMedia('(max-width: 820px), (pointer: coarse) and (max-width: 1024px)');
  const apply = () => setCompact(mq.matches);
  mq.addEventListener('change', apply);
  setCompact(mq.matches);
}

/* ---------------------------------------------------------------------------
   Service worker
   -------------------------------------------------------------------------*/

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          sw?.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              notify({
                title: 'Update available',
                body: 'A newer version is ready. Select to restart.',
                app: 'settings',
                action: () => location.reload(),
              });
            }
          });
        });
      })
      .catch((err) => console.warn('[sw]', err));
  });
}

/* ---------------------------------------------------------------------------
   Install prompt
   -------------------------------------------------------------------------*/

let installPrompt = null;

on(window, 'beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
});

bus.on('install:request', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') {
    notify({ title: 'Installed', body: 'Nimbus is now available as an app.', app: 'settings' });
  }
  installPrompt = null;
});

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/

function boot() {
  applyChrome();

  initSound();
  initWindows();
  initCompact();
  initWallpaper();
  initDesktop();
  initTaskbar();
  initStart();
  initSearch();
  initQuickSettings();
  initWidgets();
  initNotifications();
  initTaskView();
  initLock();
  initDismiss();
  initKeyboard();

  bus.on('open:app', openApp);
  bus.on('open:file', openFile);
  bus.on('chrome:apply', applyChrome);
  bus.on('toast', notify);

  // The system provides its own context menus everywhere but text fields.
  on(document, 'contextmenu', (e) => {
    if (e.target.closest('input, textarea, [contenteditable], .selectable')) return;
    if (e.target.closest('.ctx-menu')) return;
    e.preventDefault();
  });

  // Following the system colour scheme means reacting when it changes.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (prefs.get('theme') === 'system') applyChrome();
  });

  // Take the boot veil down only once the desktop is actually built, and
  // unconditionally — a shell behind a permanent black screen is the one
  // failure mode worth engineering against.
  const veil = document.getElementById('boot');
  const lift = () => {
    veil?.classList.add('done');
    setTimeout(() => veil?.remove(), 500);
  };
  requestAnimationFrame(() => setTimeout(lift, 220));
  setTimeout(lift, 2500);

  // A deep link from the manifest shortcuts: ?app=explorer
  const wanted = new URLSearchParams(location.search).get('app');
  if (wanted && registry[wanted]) {
    setTimeout(() => openApp({ id: wanted }), 320);
    history.replaceState(null, '', location.pathname);
  } else if (prefs.get('firstRun')) {
    prefs.set('firstRun', false);
    setTimeout(() => notify({
      title: 'Welcome to Nimbus',
      body: 'Press the Windows key for Start, or drag a window to a screen edge to snap it.',
      app: 'settings',
      action: () => openApp({ id: 'browser', arg: 'nimbus://home' }),
    }), 1400);
  }
}

registerServiceWorker();

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

// Exposed for debugging from the console; nothing in the system reads it.
window.Nimbus = { wm, fs, prefs, bus, openApp, openFile };
