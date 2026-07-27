/* ============================================================================
   Global keyboard handling

   One capture-phase listener owns every system shortcut. Two rules keep it out
   of the way of applications:

     · shortcuts that use a modifier always win, because that is what a system
       shortcut is for;
     · bare keys (Space, F3, arrows) are ignored whenever a text field, a
       textarea or a contenteditable has focus.

   `⌘` and `⌃` are treated as the same modifier so the whole system is usable
   on a keyboard that has no Command key.
   ========================================================================== */

import { on } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs } from '../core/store.js';
import { wm } from './windows.js';
import * as search from './search.js';
import * as overview from './overview.js';
import * as appgrid from './appgrid.js';
import * as switcher from './switcher.js';
import { closePanel, closeNotifications } from './control.js';
import { closeQuickLook, quickLookOpen, hideShortcuts } from './dialogs.js';
import { closeAll as closeMenus, menuIsOpen } from './menus.js';

const isTyping = () => {
  const el = document.activeElement;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

function closeTopOverlay() {
  if (menuIsOpen()) return closeMenus();
  if (quickLookOpen()) return closeQuickLook();
  if (search.isOpen()) return search.close();
  if (appgrid.isOpen()) return appgrid.close();
  if (overview.isOpen()) return overview.close();
  hideShortcuts();
  closePanel();
  closeNotifications();
}

export function initKeyboard() {
  on(window, 'keydown', (e) => {
    const cmd = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = typeof key === 'string' ? key.toLowerCase() : '';

    /* ---- switcher, while its modifier is held ------------------------- */
    if (cmd && key === 'Tab') {
      e.preventDefault();
      switcher.step(e.shiftKey ? -1 : 1);
      return;
    }
    if (switcher.isOpen()) {
      if (key === 'Escape') { e.preventDefault(); return switcher.cancel(); }
      if (lower === 'q') { e.preventDefault(); return switcher.quitHighlighted(); }
      if (key === 'ArrowRight') { e.preventDefault(); return switcher.step(1); }
      if (key === 'ArrowLeft') { e.preventDefault(); return switcher.step(-1); }
      if (key === 'Enter') { e.preventDefault(); return switcher.commit(); }
    }

    /* ---- escape closes the top-most transient surface ----------------- */
    if (key === 'Escape') {
      if (menuIsOpen() || quickLookOpen() || search.isOpen() || appgrid.isOpen() || overview.isOpen()) {
        e.preventDefault();
      }
      closeTopOverlay();
      return;
    }

    /* ---- modifier shortcuts ------------------------------------------ */
    if (cmd) {
      // Search: ⌘Space. Chrome on Windows reserves ⌃Space for IME, so ⌃⌥Space
      // is accepted as an alias there.
      if (key === ' ' && !e.shiftKey) { e.preventDefault(); return search.toggle(); }

      if (key === '`') { e.preventDefault(); return switcher.step(e.shiftKey ? -1 : 1, { windowsOfApp: true }); }
      if (key === ',') { e.preventDefault(); return bus.emit('open:app', { id: 'settings' }); }
      if (key === '/') { e.preventDefault(); return bus.emit('open:shortcuts'); }

      if (lower === 'w' && !e.altKey) {
        const win = wm.focusedWindow();
        if (win) { e.preventDefault(); wm.close(win); }
        return;
      }
      if (lower === 'q' && !e.altKey) {
        const win = wm.focusedWindow();
        if (win) { e.preventDefault(); wm.closeApp(win.appId); }
        return;
      }
      if (lower === 'm' && !e.shiftKey) {
        const win = wm.focusedWindow();
        if (win) { e.preventDefault(); wm.minimize(win); }
        return;
      }
      if (lower === 'h' && !e.shiftKey) {
        const win = wm.focusedWindow();
        if (win) { e.preventDefault(); wm.hideApp(win.appId); }
        return;
      }
      if (lower === 'f' && e.ctrlKey && e.metaKey) {
        const win = wm.focusedWindow();
        if (win) { e.preventDefault(); wm.toggleFullscreen(win); }
        return;
      }
      if (e.shiftKey && key === '3') { e.preventDefault(); return bus.emit('screenshot'); }
      if (e.ctrlKey && lower === 'q') { e.preventDefault(); return bus.emit('session:lock'); }
      if (e.altKey && key === 'Escape') { e.preventDefault(); return bus.emit('open:forcequit'); }
    }

    /* ---- spaces ------------------------------------------------------- */
    if (e.ctrlKey && !e.metaKey) {
      if (key === 'ArrowUp') { e.preventDefault(); return bus.emit('open:overview'); }
      if (key === 'ArrowRight') { e.preventDefault(); return wm.gotoSpace(wm.currentSpace() + 1); }
      if (key === 'ArrowLeft') { e.preventDefault(); return wm.gotoSpace(wm.currentSpace() - 1); }
      if (/^[1-6]$/.test(key)) { e.preventDefault(); return wm.gotoSpace(Number(key) - 1); }
    }

    /* ---- bare keys: never while typing -------------------------------- */
    if (isTyping()) return;

    if (key === 'F3') { e.preventDefault(); return bus.emit('open:overview'); }
    if (key === 'F4') { e.preventDefault(); return bus.emit('open:grid'); }
    if (key === 'F11') { e.preventDefault(); return toggleBrowserFullscreen(); }
  }, true);

  // The browser's own full screen, so the simulation can fill the display.
  function toggleBrowserFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
  bus.on('display:fullscreen', toggleBrowserFullscreen);

  // Trackpad: a two-finger horizontal swipe on the desktop changes space, the
  // same gesture the overview uses. Guarded so it cannot fire mid-scroll.
  let swipeLock = 0;
  on(window, 'wheel', (e) => {
    if (!prefs.get('hotCorners')) return;
    if (e.target.closest('.window, .panel, #notif-center, #search-overlay')) return;
    if (Math.abs(e.deltaX) < 42 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 2) return;
    const now = Date.now();
    if (now - swipeLock < 600) return;
    swipeLock = now;
    wm.gotoSpace(wm.currentSpace() + Math.sign(e.deltaX));
  }, { passive: true });
}
