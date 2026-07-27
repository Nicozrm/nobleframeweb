/* ============================================================================
   Menu bar

   The bar always describes the focused application: its name in bold, then its
   own menus. With nothing focused it describes the desktop itself, so the bar
   is never empty and never lies about what ⌘W would close.
   ========================================================================== */

import { h, fill, on, raf } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs } from '../core/store.js';
import { glyph } from '../core/icons.js';
import { openMenu, closeAll, menuIsOpen } from './menus.js';
import { wm } from './windows.js';
import { registry, desktopMenus, systemMenu } from '../apps/registry.js';

let bar = null;
let leftEl = null;
let rightEl = null;
let clockEl = null;
let battery = { level: 0.82, charging: false, supported: false };
let openIndex = -1;
let dragOpen = false;

/* ---------------------------------------------------------------------------
   Left side: system menu + the focused app's menus
   -------------------------------------------------------------------------*/
function currentApp() {
  const win = wm.focusedWindow();
  if (win && win.state !== 'min') return { def: registry[win.appId], win };
  return { def: null, win: null };
}

function menusFor() {
  const { def, win } = currentApp();
  if (!def) return { name: 'Desktop', menus: desktopMenus() };
  const custom = def.menus?.(win) || [];
  return { name: def.name, menus: [...custom, windowMenu(win), helpMenu(def)] };
}

/** Every app gets the same Window menu — it lists that app's windows. */
function windowMenu(win) {
  return {
    label: 'Window',
    items: () => {
      const list = wm.allWindows();
      return [
        { label: 'Minimise', key: '⌘M', disabled: !win, action: () => win && wm.minimize(win) },
        { label: 'Zoom', disabled: !win, action: () => win && wm.zoom(win) },
        {
          label: win?.state === 'fullscreen' ? 'Exit Full Screen' : 'Enter Full Screen',
          key: '⌃⌘F', disabled: !win, action: () => win && wm.toggleFullscreen(win),
        },
        '-',
        { label: 'Tile Windows', disabled: !list.length, action: () => wm.tileAll() },
        { label: 'Cascade Windows', disabled: !list.length, action: () => wm.cascade() },
        { label: 'Minimise All', disabled: !list.length, action: () => wm.minimizeAll() },
        '-',
        {
          label: 'Move to Space',
          disabled: !win || wm.spaceCount() < 2,
          submenu: () => Array.from({ length: wm.spaceCount() }, (_, i) => ({
            label: 'Space ' + (i + 1),
            checked: win?.space === i,
            action: () => wm.moveToSpace(win, i),
          })),
        },
        '-',
        { title: 'Open Windows' },
        ...(list.length
          ? list.map((w) => ({
              label: w.title,
              checked: w === win,
              action: () => wm.focus(w),
            }))
          : [{ label: 'No open windows', disabled: true }]),
      ];
    },
  };
}

function helpMenu(def) {
  return {
    label: 'Help',
    items: [
      { label: (def?.name || 'Omega') + ' Help', action: () => bus.emit('open:app', { id: 'about', tab: 'help' }) },
      '-',
      { label: 'Keyboard Shortcuts', key: '⌘/', action: () => bus.emit('open:shortcuts') },
      { label: 'About This System', action: () => bus.emit('open:app', { id: 'about' }) },
    ],
  };
}

function renderLeft() {
  const { name, menus } = menusFor();
  const items = [];

  // Ω — the system menu.
  items.push(h('button.mb-item.brand', {
    'aria-label': 'System menu',
    onpointerdown: (e) => pressMenu(e, 0),
    onpointerenter: () => hoverMenu(0),
  }, h('span.glyph', glyph('omega', 15, { weight: 2.2 }))));

  items.push(h('button.mb-item.app-name', {
    onpointerdown: (e) => pressMenu(e, 1),
    onpointerenter: () => hoverMenu(1),
  }, name));

  menus.forEach((menu, i) => {
    items.push(h('button.mb-item', {
      onpointerdown: (e) => pressMenu(e, i + 2),
      onpointerenter: () => hoverMenu(i + 2),
    }, menu.label));
  });

  fill(leftEl, ...items);
  leftEl._menus = [
    { label: 'Ω', items: systemMenu },
    { label: name, items: appMenu() },
    ...menus,
  ];
  collapseOverflow();
}

/** The bold app menu: About / Settings / Hide / Quit, plus app extras. */
function appMenu() {
  const { def, win } = currentApp();
  const name = def?.name || 'Desktop';
  return () => [
    { label: 'About ' + name, action: () => bus.emit('open:app', { id: 'about', arg: def?.id }) },
    '-',
    { label: 'Settings…', key: '⌘,', action: () => bus.emit('open:app', { id: 'settings' }) },
    ...(def?.appMenuExtras?.(win) || []),
    '-',
    { label: 'Hide ' + name, key: '⌘H', disabled: !def, action: () => def && wm.hideApp(def.id) },
    { label: 'Hide Others', key: '⌥⌘H', action: () => wm.allWindows().filter((w) => w.appId !== def?.id).forEach((w) => wm.minimize(w)) },
    { label: 'Show All', action: () => wm.allWindows().filter((w) => w.state === 'min').forEach((w) => wm.restore(w)) },
    '-',
    { label: 'Quit ' + name, key: '⌘Q', disabled: !def, action: () => def && wm.closeApp(def.id) },
  ];
}

/**
 * Very narrow screens can't show every menu. Rather than let the bar wrap or
 * scroll, we fold the trailing menus into a "»" item.
 */
function collapseOverflow() {
  const avail = bar.clientWidth - rightEl.offsetWidth - 24;
  const children = Array.from(leftEl.children);
  children.forEach((c) => c.classList.remove('hidden'));

  let used = 0;
  const overflow = [];
  children.forEach((child, i) => {
    used += child.offsetWidth;
    if (i > 1 && used > avail) {
      child.classList.add('hidden');
      overflow.push(i);
    }
  });

  if (!overflow.length) return;
  const more = h('button.mb-item', {
    onpointerdown: (e) => {
      e.preventDefault();
      openMenu(overflow.map((i) => ({
        label: leftEl._menus[i].label,
        submenu: leftEl._menus[i].items,
      })), { anchor: more });
    },
  }, '»');
  leftEl.appendChild(more);
}

/* ---------------------------------------------------------------------------
   Press / hover behaviour: once a menu is open, sliding along the bar swaps to
   the neighbouring menu without a second click.
   -------------------------------------------------------------------------*/
function pressMenu(e, index) {
  e.preventDefault();
  if (openIndex === index && menuIsOpen()) { closeAll(); openIndex = -1; return; }
  dragOpen = true;
  showMenu(index);
  const stop = on(window, 'pointerup', () => { dragOpen = false; stop(); }, { once: true });
}

function hoverMenu(index) {
  if (openIndex >= 0 && menuIsOpen() && openIndex !== index) showMenu(index);
}

function showMenu(index) {
  const entry = leftEl._menus?.[index];
  const anchor = Array.from(leftEl.children)[index];
  if (!entry || !anchor) return;
  // Order matters here. openMenu() dismisses whatever is already open, and that
  // dismissal dispatches `menu:closed` *synchronously* — the same event this
  // module listens for to clear the highlight and reset openIndex. Marking the
  // new title first meant every open immediately erased its own state: the
  // title never lit up, openIndex went back to -1, and with it went both
  // hover-to-switch across the bar and click-again-to-close. Open first, then
  // record what is open.
  openMenu(entry.items, { anchor, gap: 1, dragOpen });
  openIndex = index;
  leftEl.querySelectorAll('.mb-item.open').forEach((n) => n.classList.remove('open'));
  anchor.classList.add('open');
}

/* ---------------------------------------------------------------------------
   Right side: status items
   -------------------------------------------------------------------------*/
function statusButton(className, contents, onOpen, label) {
  const btn = h('button.mb-status' + (className ? '.' + className : ''), {
    'aria-label': label,
    onpointerdown: (e) => {
      e.preventDefault();
      if (btn.classList.contains('open')) { closeAll(); return; }
      btn.classList.add('open');
      onOpen(btn);
      const off = on(document, 'menu:closed', () => { btn.classList.remove('open'); off(); });
    },
  }, contents);
  return btn;
}

function batteryGlyph() {
  const pct = Math.round(battery.level * 100);
  const wrap = h('span.mb-battery');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 26 13');
  svg.setAttribute('width', '25');
  svg.setAttribute('height', '13');
  const fillW = Math.max(1.5, (pct / 100) * 17.5);
  const colour = battery.charging ? '#2fae55' : pct <= 15 ? '#e2453c' : 'currentColor';
  svg.innerHTML = `
    <rect x="0.6" y="0.6" width="21.8" height="11.8" rx="3.4" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.1"/>
    <rect x="2.2" y="2.2" width="${fillW}" height="8.6" rx="2" fill="${colour}"/>
    <path d="M24 4.6v3.8a2.6 2.6 0 0 0 0-3.8Z" fill="currentColor" fill-opacity=".45"/>`;
  wrap.appendChild(svg);
  if (battery.charging) wrap.appendChild(glyph('zap', 10));
  return wrap;
}

function renderRight() {
  const kids = [];

  if (prefs.get('focusMode')) {
    kids.push(statusButton('', glyph('focus', 15), (btn) => openMenu([
      { title: 'Focus' },
      { label: 'Do Not Disturb', checked: true, action: () => prefs.set('focusMode', false) },
    ], { anchor: btn, align: 'right' }), 'Focus'));
  }

  kids.push(statusButton('', batteryGlyph(), (btn) => openMenu([
    { title: 'Battery' },
    { label: Math.round(battery.level * 100) + '%' + (battery.charging ? ' — Charging' : ''), disabled: true },
    '-',
    { label: battery.supported ? 'Reading from this device' : 'Simulated', disabled: true },
    '-',
    { label: 'Energy Settings…', action: () => bus.emit('open:app', { id: 'settings', arg: 'energy' }) },
  ], { anchor: btn, align: 'right' }), 'Battery'));

  kids.push(statusButton('', glyph(prefs.get('wifi') ? 'wifi' : 'eyeOff', 16), (btn) => openMenu([
    { title: 'Network' },
    { label: 'Wi-Fi', checked: () => prefs.get('wifi'), action: () => prefs.toggle('wifi') },
    '-',
    { label: navigator.onLine ? 'Atelier-5G' : 'Offline', checked: navigator.onLine && prefs.get('wifi'), disabled: !prefs.get('wifi') },
    { label: 'Guest', disabled: !prefs.get('wifi') },
    '-',
    { label: 'Network Settings…', action: () => bus.emit('open:app', { id: 'settings', arg: 'network' }) },
  ], { anchor: btn, align: 'right' }), 'Wi-Fi'));

  kids.push(statusButton('', glyph('sliders', 16), () => bus.emit('open:control'), 'Control panel'));

  // Search and the clock open a surface rather than toggling a device, so they
  // take the neutral highlight instead of the filled accent chip the hardware
  // controls above use.
  kids.push(statusButton('plain', glyph('search', 16), () => bus.emit('open:search'), 'Search'));

  clockEl = h('span.mb-clock', formatClock());
  kids.push(statusButton('plain', clockEl, () => bus.emit('open:notifications'), 'Clock and notifications'));

  fill(rightEl, ...kids);
}

function formatClock() {
  const now = new Date();
  const use24 = prefs.get('clock24');
  const time = now.toLocaleTimeString(undefined, {
    hour: use24 ? '2-digit' : 'numeric',
    minute: '2-digit',
    second: prefs.get('clockSeconds') ? '2-digit' : undefined,
    hour12: !use24,
  });
  if (!prefs.get('clockDate')) return time;
  return `${formatClockDate(now)} ${time}`;
}

/**
 * A menu-bar date, not a sentence. `toLocaleDateString` punctuates for prose —
 * en-US returns "Mon, Jul 27" — but a status bar wants the same fields with the
 * commas dropped and single spaces between them. Walking the parts keeps each
 * locale's own field *order* (en-GB stays "Mon 27 Jul") while discarding only
 * the punctuation literals, which is why this is not a string .replace().
 */
function formatClockDate(now) {
  const fmt = new Intl.DateTimeFormat(undefined, {
    weekday: 'short', day: 'numeric', month: 'short',
  });
  return fmt.formatToParts(now)
    .filter((p) => p.type !== 'literal')
    .map((p) => p.value)
    .join(' ');
}

/* ---------------------------------------------------------------------------
   Wallpaper-aware contrast
   The bar samples the wallpaper behind it once per change and flips its text
   colour if the backdrop is bright. Cheap, and it stops white-on-white.
   -------------------------------------------------------------------------*/
export function setBarContrast(isLight) {
  bar?.classList.toggle('on-light', !!isLight);
}

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export function initMenubar() {
  bar = document.getElementById('menubar');
  leftEl = bar.querySelector('.mb-left');
  rightEl = bar.querySelector('.mb-right');

  renderLeft();
  renderRight();

  const relayoutLeft = raf(renderLeft);
  bus.on('win:focus', relayoutLeft);
  bus.on('win:open', relayoutLeft);
  bus.on('win:close', relayoutLeft);
  bus.on('win:update', relayoutLeft);
  bus.on('space:change', relayoutLeft);
  on(window, 'resize', raf(() => { renderLeft(); }));
  on(document, 'menu:closed', () => {
    openIndex = -1;
    leftEl.querySelectorAll('.mb-item.open').forEach((n) => n.classList.remove('open'));
  });

  prefs.on('*', ({ key }) => {
    if (['focusMode', 'wifi', 'clock24', 'clockSeconds', 'clockDate'].includes(key)) renderRight();
  });

  // Tick the clock on the minute (or second) boundary rather than by interval
  // drift, so it never shows a stale minute.
  const tick = () => {
    if (clockEl) clockEl.textContent = formatClock();
    const ms = prefs.get('clockSeconds') ? 1000 - (Date.now() % 1000) : 60000 - (Date.now() % 60000);
    setTimeout(tick, ms + 20);
  };
  tick();

  // Real battery where the browser exposes it; a slow simulated drain elsewhere
  // so the indicator is never a static prop.
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      battery = { level: b.level, charging: b.charging, supported: true };
      renderRight();
      ['levelchange', 'chargingchange'].forEach((ev) =>
        b.addEventListener(ev, () => {
          battery = { level: b.level, charging: b.charging, supported: true };
          renderRight();
        }));
    }).catch(() => {});
  } else {
    setInterval(() => {
      battery.level = Math.max(0.05, battery.level - 0.0012);
      if (battery.level < 0.1 && !battery.charging) battery.charging = true;
      if (battery.charging) battery.level = Math.min(1, battery.level + 0.004);
      if (battery.level >= 1) battery.charging = false;
      renderRight();
    }, 30000);
  }

  // Full-screen reveal: nudging the very top of the screen slides the bar down.
  const screen = document.getElementById('screen');
  on(window, 'pointermove', (e) => {
    if (screen.dataset.menubar !== 'hidden') return;
    if (e.clientY <= 2) bar.classList.add('reveal');
    else if (e.clientY > 34) bar.classList.remove('reveal');
  });

  prefs.on('menubarAutohide', (v) => {
    if (wm.allWindows().some((w) => w.state === 'fullscreen')) return;
    screen.dataset.menubar = v ? 'hidden' : 'shown';
  });
}

export const menubar = { initMenubar, setBarContrast };
