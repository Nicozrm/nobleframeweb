/* ============================================================================
   App switcher  (⌘Tab / ⌘`)

   The subtlety is the hold: the panel appears only while the modifier is down,
   Tab advances, Shift-Tab goes back, and releasing the modifier commits. Arrow
   keys work too, and pressing Q while an app is highlighted quits it.
   ========================================================================== */

import { h, fill, on } from '../core/dom.js';
import { appIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { isWin } from '../core/store.js';
import { registry } from '../apps/registry.js';
import { wm } from './windows.js';

let el = null;
let order = [];
let index = 0;
let releaseOff = null;

/**
 * What the switcher walks through. The two shells disagree about this, and it
 * is not a detail: ⌘Tab moves between *applications* and shows one card per
 * app, while Alt+Tab moves between *windows* and shows every window it can
 * reach, titles and all.
 */
function switchList() {
  const recent = wm.allWindows().slice().reverse();

  if (isWin()) {
    return recent.map((win) => ({
      id: win.appId,
      win,
      def: registry[win.appId],
      label: win.title,
    }));
  }

  const seen = new Map();
  recent.forEach((w) => { if (!seen.has(w.appId)) seen.set(w.appId, w); });
  return Array.from(seen.entries()).map(([id, win]) => ({
    id, win, def: registry[id], label: registry[id]?.name || id,
  }));
}

function render() {
  fill(el, ...order.map((entry, i) =>
    h('div.sw-item' + (i === index ? '.on' : ''), {
      onpointerenter: () => { index = i; render(); },
      onclick: () => commit(),
    },
      appIcon(entry.id, 66),
      h('span.sw-name', entry.label || entry.def?.name || entry.id),
    )));
}

export const isOpen = () => !!el;

/** Open the switcher (or advance it if it is already up). */
export function step(delta, { windowsOfApp = false } = {}) {
  if (windowsOfApp) return cycleWindows(delta);

  if (!el) {
    order = switchList();
    if (order.length < 2) {
      // Nothing to switch between — just raise whatever there is.
      if (order.length === 1) wm.focus(order[0].win);
      return;
    }
    index = 0;
    el = h('div#switcher');
    document.getElementById('screen').appendChild(el);
    play('tick');

    releaseOff = on(window, 'keyup', (e) => {
      // Committing on the modifier release is what makes ⌘Tab feel native.
      if (e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') commit();
    }, true);
  }

  index = (index + delta + order.length) % order.length;
  render();
}

/** ⌘` — cycle the focused app's own windows without leaving it. */
function cycleWindows(delta) {
  const focused = wm.focusedWindow();
  if (!focused) return;
  const list = wm.windowsOf(focused.appId).filter((w) => w.state !== 'min');
  if (list.length < 2) return;
  const i = list.indexOf(focused);
  const next = list[(i + delta + list.length) % list.length];
  wm.focus(next);
  play('tick');
}

export function commit() {
  if (!el) return;
  const entry = order[index];
  close();
  if (!entry) return;
  if (entry.win.state === 'min') wm.restore(entry.win);
  else wm.focus(entry.win);
}

export function cancel() { close(); }

/** Quit the highlighted app without leaving the switcher. */
export function quitHighlighted() {
  const entry = order[index];
  if (!entry) return;
  wm.closeApp(entry.id);
  order = switchList();
  if (!order.length) return close();
  index = Math.min(index, order.length - 1);
  render();
}

function close() {
  releaseOff?.();
  releaseOff = null;
  el?.remove();
  el = null;
  order = [];
}
