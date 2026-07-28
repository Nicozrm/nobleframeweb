/* ============================================================================
   Omega OS — entry point

   Wires the shell together, resolves the intent events every module emits
   ("open this app", "open this file"), and registers the service worker.
   ========================================================================== */

import { h, on } from './core/dom.js';
import { bus } from './core/bus.js';
import { prefs, applyChrome, vault, isWin } from './core/store.js';
import { fs } from './core/fs.js';
import { play } from './core/sound.js';

import { initCompact } from './shell/compact.js';
import { initWallpaper, setWallpaper, wallpaperThumb, WALLPAPERS } from './shell/wallpaper.js';
import { wm, initWindows } from './shell/windows.js';
import { initMenubar } from './shell/menubar.js';
import { initDock, bounce } from './shell/dock.js';
import { initTaskbar, togglePin as togglePinTaskbar } from './shell/taskbar.js';
import { initStart } from './shell/start.js';
import { initFlyouts } from './shell/flyouts.js';
import { initSnap } from './shell/snap.js';
import { initDesktop } from './shell/desktop.js';
import { initSearch } from './shell/search.js';
import { initOverview } from './shell/overview.js';
import { initAppGrid } from './shell/appgrid.js';
import { initControl, notify } from './shell/control.js';
import { initDialogs } from './shell/dialogs.js';
import { initKeyboard } from './shell/keyboard.js';
import { initSession, runBoot } from './shell/session.js';
import { registry } from './apps/registry.js';

/* ---------------------------------------------------------------------------
   Intents
   -------------------------------------------------------------------------*/

/** Open an app, reusing an existing window unless `fresh` is set. */
function openApp({ id, arg, fresh = false, tab }) {
  const def = registry[id];
  if (!def) {
    console.warn('[os] unknown app', id);
    return null;
  }

  if (!fresh) {
    const open = wm.windowsOf(id);
    if (open.length && (def.singleton || arg == null)) {
      const win = open[0];
      if (win.state === 'min') wm.restore(win);
      else wm.focus(win);
      if (arg != null || tab != null) win.api.setArg?.(arg ?? tab);
      return win;
    }
  }

  bounce(id);
  const win = wm.open(def, { arg: arg ?? tab });
  recordRecent(def.name, () => openApp({ id }));
  return win;
}

/** Open a document with whichever app claims it. */
function openFile({ path }) {
  const parts = fs.toParts(path);
  const node = fs.resolve(parts);
  if (!node) return;

  if (node.kind === 'dir') return openApp({ id: 'files', arg: parts.join('/') });

  const ext = fs.extname(parts[parts.length - 1]);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    return openApp({ id: 'photos', arg: parts.join('/'), fresh: true });
  }
  if (ext === 'omega') return openApp({ id: 'forge', arg: parts.join('/'), fresh: true });
  return openApp({ id: 'notes', arg: parts.join('/'), fresh: true });
}

/* Recent items, surfaced in the Ω menu. */
bus.recent = [];
function recordRecent(label, action) {
  bus.recent = [{ label, action }, ...bus.recent.filter((r) => r.label !== label)].slice(0, 10);
}

/* ---------------------------------------------------------------------------
   Screenshot
   The flash and the shutter are real; the saved image is a rendering of the
   current wallpaper rather than a pixel capture of the page, because capturing
   the live DOM would need either a screen-capture permission prompt or a
   rasteriser far heavier than the whole system. It is saved as a genuine PNG.
   -------------------------------------------------------------------------*/
function screenshot() {
  const flash = h('div#flash');
  document.getElementById('screen').appendChild(flash);
  play('screenshot');
  setTimeout(() => flash.remove(), 340);

  const stamp = new Date().toLocaleString(undefined, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).replace(/[/:]/g, '-').replace(', ', ' at ');

  const name = fs.uniqueName(['Desktop'], `Screen ${stamp}.png`);
  fs.writeFile(['Desktop', name], wallpaperThumb(prefs.get('wallpaper'), 1280, 800));
  notify({ title: 'Screenshot saved', body: name + ' — on your Desktop', app: 'photos' });
}

/* ---------------------------------------------------------------------------
   Service worker
   -------------------------------------------------------------------------*/
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .then((reg) => {
        // Tell the user once when a new build is ready, rather than swapping
        // the running system out from under them.
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          sw?.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              notify({
                title: 'Update available',
                body: 'A newer version is ready. Click to restart.',
                app: 'settings',
                action: () => window.location.reload(),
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
  bus.emit('install:available');
});
bus.installAvailable = () => !!installPrompt;
bus.on('install:request', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') {
    notify({ title: 'Installed', body: 'Omega OS is now available as an app.', app: 'about' });
  }
  installPrompt = null;
});

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
function boot() {
  applyChrome();

  // Before anything measures the screen: geometry depends on the mode.
  initCompact();

  initSession();
  initWallpaper();
  initWindows();
  initSnap();
  initMenubar();
  initDock();
  initTaskbar();
  initStart();
  initFlyouts();
  initDesktop();
  initSearch();
  initOverview();
  initAppGrid();
  initControl();
  initDialogs();
  initKeyboard();

  bus.on('open:app', openApp);
  bus.on('open:file', openFile);
  bus.on('screenshot', screenshot);
  bus.on('wallpaper:next', () => setWallpaper((Number(prefs.get('wallpaper')) + 1) % WALLPAPERS.length));
  bus.on('taskbar:pin', ({ id }) => togglePinTaskbar(id));

  // Suppress the browser's own context menu everywhere the system provides one.
  on(document, 'contextmenu', (e) => {
    if (e.target.closest('input, textarea, [contenteditable], .allow-native-menu')) return;
    e.preventDefault();
  });

  // A drag that ends outside a drop target should not navigate the page away.
  on(window, 'dragover', (e) => e.preventDefault());
  on(window, 'drop', (e) => e.preventDefault());

  runBoot();

  // Manifest shortcuts arrive as ?app=<id>; open it once the desktop is up.
  const wanted = new URLSearchParams(location.search).get('app');
  if (wanted && registry[wanted]) {
    const off = bus.on('session', ({ phase }) => {
      if (phase !== 'desktop') return;
      off();
      setTimeout(() => openApp({ id: wanted }), 260);
    });
    // Tidy the address bar so a reload doesn't reopen it forever.
    history.replaceState(null, '', location.pathname);
  }

  // A first-run tour, once.
  if (prefs.get('firstRun')) {
    prefs.set('firstRun', false);
    setTimeout(() => {
      notify({
        title: 'Welcome to Omega OS',
        body: isWin()
          ? 'Press Win to search, Win+Tab for task view, Win+A for quick settings.'
          : 'Press ⌘Space to search, F3 for the overview, F4 for all apps.',
        app: 'about',
        action: () => openApp({ id: 'about' }),
      });
    }, 2600);
    setTimeout(() => openApp({ id: 'files' }), 3400);
  }

  vault.set('last-session', Date.now());
  window.addEventListener('beforeunload', () => vault.set('last-session', Date.now()));
}

registerServiceWorker();

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

// Exposed for debugging from the console; nothing in the system reads it.
window.OmegaOS = { wm, fs, prefs, bus, openApp, openFile };
