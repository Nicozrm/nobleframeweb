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
import { prefs, isWin } from '../core/store.js';
import { wm } from './windows.js';
import * as search from './search.js';
import * as overview from './overview.js';
import * as appgrid from './appgrid.js';
import * as switcher from './switcher.js';
import { closePanel, closeNotifications } from './control.js';
import { closeQuickLook, quickLookOpen, hideShortcuts } from './dialogs.js';
import { closeAll as closeMenus, menuIsOpen } from './menus.js';
import * as start from './start.js';
import { closeAll as closeFlyouts, flyoutOpen } from './flyouts.js';
import { closePicker, pickerOpen } from './snap.js';

const isTyping = () => {
  const el = document.activeElement;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

function closeTopOverlay() {
  if (menuIsOpen()) return closeMenus();
  if (pickerOpen()) return closePicker();
  if (flyoutOpen()) return closeFlyouts();
  if (start.isOpen()) return start.close();
  if (quickLookOpen()) return closeQuickLook();
  if (search.isOpen()) return search.close();
  if (appgrid.isOpen()) return appgrid.close();
  if (overview.isOpen()) return overview.close();
  hideShortcuts();
  closePanel();
  closeNotifications();
}

/**
 * The Windows-style shell's own binding table. Handled first and returns
 * `true` when it owns the key, so the Omega bindings below never see a key
 * that this shell has already claimed — the two tables would otherwise fight
 * over ⌘/Ctrl since Windows uses the Windows key for what the Mac-style shell
 * puts on the same modifier as Ctrl.
 */
function winBinding(e) {
  const win = e.metaKey;         // the Windows key (⊞), reported as Meta
  const key = e.key;
  const lower = typeof key === 'string' ? key.toLowerCase() : '';

  if (win && key === 'Tab') { e.preventDefault(); bus.emit('open:overview'); return true; }
  if (e.altKey && key === 'Tab') { e.preventDefault(); switcher.step(e.shiftKey ? -1 : 1); return true; }
  if (e.altKey && key === 'F4') {
    const w = wm.focusedWindow();
    if (w) { e.preventDefault(); wm.close(w); }
    return true;
  }
  if (e.ctrlKey && e.shiftKey && key === 'Escape') { e.preventDefault(); bus.emit('open:app', { id: 'activity' }); return true; }

  if (win) {
    // Win+Shift+S: the real Snipping shortcut, so it is the natural home for
    // the screenshot intent in this shell too.
    if (e.shiftKey && lower === 's') { e.preventDefault(); bus.emit('screenshot'); return true; }
    if (lower === 'd' && !e.ctrlKey) { e.preventDefault(); bus.emit('desktop:show'); return true; }
    if (lower === 'e') { e.preventDefault(); bus.emit('open:app', { id: 'files' }); return true; }
    if (lower === 'i') { e.preventDefault(); bus.emit('open:app', { id: 'settings' }); return true; }
    if (lower === 'l') { e.preventDefault(); bus.emit('session:lock'); return true; }
    if (lower === 'a') { e.preventDefault(); bus.emit('open:quick'); return true; }
    if (lower === 'n') { e.preventDefault(); bus.emit('open:notifications'); return true; }
    if (lower === 's' || lower === 'q') { e.preventDefault(); bus.emit('open:search'); return true; }
    if (lower === 'm' && !e.shiftKey) { e.preventDefault(); wm.minimizeAll(); return true; }
    if (lower === 'q' && e.ctrlKey) { e.preventDefault(); bus.emit('session:lock'); return true; }

    if (e.ctrlKey && key === 'ArrowRight') { e.preventDefault(); wm.gotoSpace(wm.currentSpace() + 1); return true; }
    if (e.ctrlKey && key === 'ArrowLeft') { e.preventDefault(); wm.gotoSpace(wm.currentSpace() - 1); return true; }
    if (e.ctrlKey && lower === 'd') { e.preventDefault(); wm.addSpace(); return true; }
    if (e.ctrlKey && key === 'F4') { e.preventDefault(); wm.removeSpace(wm.currentSpace()); return true; }

    const w = wm.focusedWindow();
    if (key === 'ArrowLeft') { e.preventDefault(); if (w) wm.snapDirection(w, 'left'); return true; }
    if (key === 'ArrowRight') { e.preventDefault(); if (w) wm.snapDirection(w, 'right'); return true; }
    if (key === 'ArrowUp') { e.preventDefault(); if (w) wm.snapDirection(w, 'up'); return true; }
    if (key === 'ArrowDown') { e.preventDefault(); if (w) wm.snapDirection(w, 'down'); return true; }
    if (lower === 'w' || lower === 'x') return true;   // reserved, swallow silently
  }

  // Alt+Space: the window's own system menu, exactly like the title-bar icon.
  if (e.altKey && key === ' ') {
    const w = wm.focusedWindow();
    if (w) { e.preventDefault(); wm.systemMenu(w); }
    return true;
  }

  return false;
}

/* ---------------------------------------------------------------------------
   The Windows key on its own opens Start — but only if it was a *lone* press.
   Holding it as a modifier for anything else must not leave Start open behind
   the shortcut, so the press is armed on keydown and disarmed the moment any
   other key or a pointer joins in.
   -------------------------------------------------------------------------*/
let loneWin = false;

function initStartKey() {
  on(window, 'keydown', (e) => {
    if (e.key === 'Meta') { loneWin = !e.altKey && !e.ctrlKey && !e.shiftKey; return; }
    loneWin = false;
  }, true);
  on(window, 'keyup', (e) => {
    if (e.key !== 'Meta') return;
    if (!loneWin || !isWin()) { loneWin = false; return; }
    loneWin = false;
    bus.emit('open:start');
  }, true);
  on(window, 'pointerdown', () => { loneWin = false; }, true);
  on(window, 'blur', () => { loneWin = false; });
}

export function initKeyboard() {
  initStartKey();

  on(window, 'keydown', (e) => {
    if (isWin() && winBinding(e)) return;

    const cmd = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = typeof key === 'string' ? key.toLowerCase() : '';

    /* ---- switcher, while its modifier is held ------------------------- */
    if (cmd && key === 'Tab' && !isWin()) {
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

    /* ---- modifier shortcuts (Omega shell — Windows has its own table above) */
    if (cmd && !isWin()) {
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
