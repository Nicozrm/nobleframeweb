/* ============================================================================
   Compact mode

   A phone is not a small desktop. Below the breakpoint there is no room to
   place, drag, cascade or resize free-floating windows, and a window manager
   that lets you push a window half off a 390-point screen is worse than one
   that does not try.

   So the shell switches to a single-window presentation: each window fills the
   work area, the chrome that only makes sense with a pointer steps aside, and
   the dock and menu bar tighten up. Everything else — apps, the file system,
   search, the app grid, spaces — behaves exactly as it does on a desktop.

   The mode is a single attribute on #screen. CSS keys off it, and the modules
   that compute geometry ask `isCompact()`.
   ========================================================================== */

import { bus } from '../core/bus.js';

const QUERY = '(max-width: 820px), (pointer: coarse) and (max-width: 1024px)';

const mq = window.matchMedia(QUERY);
let compact = mq.matches;

export function isCompact() { return compact; }

function apply() {
  const screen = document.getElementById('screen');
  if (!screen) return;
  if (compact) screen.dataset.compact = '';
  else delete screen.dataset.compact;
}

export function initCompact() {
  apply();
  mq.addEventListener('change', (e) => {
    compact = e.matches;
    apply();
    bus.emit('compact:change', { compact });
  });
}
