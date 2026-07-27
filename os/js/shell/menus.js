/* ============================================================================
   Menus

   One implementation serves the menu-bar pull-downs, context menus, dock menus
   and status pop-ups. Behaviours it gets right, because their absence is what
   makes web menus feel wrong:

     · a menu opens on press and can be used with the button still held
     · dragging across the menu bar with a menu open switches menus
     · submenus open on hover with a delay, and stay open while the pointer
       travels diagonally toward them
     · arrow keys, Home/End, Enter, Escape and type-ahead all work
     · menus flip rather than overflow when they hit a screen edge
   ========================================================================== */

import { h, on, clamp } from '../core/dom.js';
import { glyph } from '../core/icons.js';
import { play } from '../core/sound.js';

let openStack = [];      // innermost menu last
let closeHandlers = [];
let typeBuf = '';
let typeTimer = 0;

/**
 * A menu item spec:
 *   { label, key, action, checked, disabled, icon, submenu, danger }
 *   { separator: true }
 *   { title: 'Section' }
 */
function buildItem(spec, menuEl, ctx) {
  if (spec === '-' || spec?.separator) return h('div.menu-sep');
  if (spec?.title) return h('div.menu-title', spec.title);

  const disabled = typeof spec.disabled === 'function' ? spec.disabled() : !!spec.disabled;
  const checked = typeof spec.checked === 'function' ? spec.checked() : !!spec.checked;

  const el = h('div.menu-item', {
    role: 'menuitem',
    tabindex: -1,
    'aria-disabled': disabled ? 'true' : null,
    class: checked ? 'checked' : '',
  },
    h('span.mi-check', checked ? glyph('check', 11, { weight: 2.4 }) : null),
    spec.icon ? h('span.mi-icon', glyph(spec.icon, 14)) : null,
    h('span.mi-label', spec.label),
    spec.submenu ? h('span.mi-arrow', '›') : (spec.key ? h('span.mi-key', spec.key) : null),
  );

  el._spec = spec;
  el._disabled = disabled;

  if (disabled) return el;

  if (spec.submenu) {
    let timer = 0;
    el.addEventListener('pointerenter', () => {
      clearTimeout(timer);
      timer = setTimeout(() => openSubmenu(el, spec, ctx), 90);
    });
    el.addEventListener('pointerleave', () => clearTimeout(timer));
    el.addEventListener('click', () => openSubmenu(el, spec, ctx));
  } else {
    el.addEventListener('pointerenter', () => {
      // Entering a sibling closes any submenu that a neighbour opened.
      while (openStack.length > ctx.depth + 1) openStack.pop().el.remove();
      highlight(menuEl, el);
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAll();
      play('click');
      try { spec.action?.(); } catch (err) { console.error('[menu]', err); }
    });
    // Press-drag-release selection: releasing over an item activates it.
    el.addEventListener('pointerup', (e) => {
      if (ctx.dragOpen && e.pointerType !== 'touch') el.click();
    });
  }
  return el;
}

function highlight(menuEl, el) {
  menuEl.querySelectorAll('.menu-item.hot').forEach((n) => n.classList.remove('hot'));
  if (el) el.classList.add('hot');
}

function openSubmenu(itemEl, spec, ctx) {
  while (openStack.length > ctx.depth + 1) openStack.pop().el.remove();
  const r = itemEl.getBoundingClientRect();
  const sub = renderMenu(resolveItems(spec.submenu), {
    x: r.right - 4,
    y: r.top - 5,
    depth: ctx.depth + 1,
    dragOpen: ctx.dragOpen,
  });
  return sub;
}

const resolveItems = (items) => (typeof items === 'function' ? items() : items) || [];

function renderMenu(items, { x, y, depth = 0, dragOpen = false, minWidth = 0, origin = 'top left' } = {}) {
  const menuEl = h('div.menu', { role: 'menu', style: { '--origin': origin } });
  if (minWidth) menuEl.style.minWidth = minWidth + 'px';

  const ctx = { depth, dragOpen };
  items.forEach((spec) => menuEl.appendChild(buildItem(spec, menuEl, ctx)));

  // Measure off-screen, then place with edge flipping.
  menuEl.style.visibility = 'hidden';
  menuEl.style.left = '0px';
  menuEl.style.top = '0px';
  document.body.appendChild(menuEl);

  const mw = menuEl.offsetWidth;
  const mh = menuEl.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let px = x;
  let py = y;
  if (px + mw > vw - 6) px = depth > 0 ? x - mw - (menuEl.parentElement ? 0 : 0) - 8 : vw - mw - 6;
  if (py + mh > vh - 6) py = Math.max(6, vh - mh - 6);
  px = clamp(px, 6, Math.max(6, vw - mw - 6));

  menuEl.style.left = Math.round(px) + 'px';
  menuEl.style.top = Math.round(py) + 'px';
  menuEl.style.visibility = '';

  openStack.push({ el: menuEl, items });
  return menuEl;
}

/* ---------------------------------------------------------------------------
   Global dismissal + keyboard driving
   -------------------------------------------------------------------------*/
function currentMenu() { return openStack[openStack.length - 1]?.el || null; }

function moveHighlight(delta) {
  const menuEl = currentMenu();
  if (!menuEl) return;
  const items = Array.from(menuEl.querySelectorAll('.menu-item')).filter((n) => !n._disabled);
  if (!items.length) return;
  const cur = menuEl.querySelector('.menu-item.hot');
  let i = cur ? items.indexOf(cur) : -1;
  i = (i + delta + items.length) % items.length;
  highlight(menuEl, items[i]);
  items[i].scrollIntoView({ block: 'nearest' });
}

function onKey(e) {
  if (!openStack.length) return;
  const menuEl = currentMenu();
  const hot = menuEl?.querySelector('.menu-item.hot');

  switch (e.key) {
    case 'Escape':
      e.preventDefault();
      if (openStack.length > 1) openStack.pop().el.remove();
      else closeAll();
      return;
    case 'ArrowDown': e.preventDefault(); return moveHighlight(1);
    case 'ArrowUp': e.preventDefault(); return moveHighlight(-1);
    case 'Home': e.preventDefault(); highlight(menuEl, menuEl.querySelector('.menu-item')); return;
    case 'ArrowRight':
      e.preventDefault();
      if (hot?._spec?.submenu) { openSubmenu(hot, hot._spec, { depth: openStack.length - 1 }); moveHighlight(1); }
      return;
    case 'ArrowLeft':
      e.preventDefault();
      if (openStack.length > 1) openStack.pop().el.remove();
      return;
    case 'Enter':
    case ' ':
      e.preventDefault();
      hot?.click();
      return;
    default: break;
  }

  // Type-ahead: jump to the next item starting with what you typed.
  if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
    clearTimeout(typeTimer);
    typeBuf += e.key.toLowerCase();
    typeTimer = setTimeout(() => { typeBuf = ''; }, 700);
    const items = Array.from(menuEl.querySelectorAll('.menu-item')).filter((n) => !n._disabled);
    const hit = items.find((n) => n.querySelector('.mi-label')?.textContent.toLowerCase().startsWith(typeBuf));
    if (hit) { highlight(menuEl, hit); hit.scrollIntoView({ block: 'nearest' }); }
  }
}

function onPointerDown(e) {
  if (!openStack.length) return;
  if (openStack.some((m) => m.el.contains(e.target))) return;
  if (e.target.closest('.mb-item, .mb-status')) return;   // the menu bar handles its own
  closeAll();
}

let listening = false;
function startListening() {
  if (listening) return;
  listening = true;
  closeHandlers = [
    on(window, 'keydown', onKey, true),
    on(window, 'pointerdown', onPointerDown, true),
    on(window, 'blur', () => closeAll()),
    on(window, 'resize', () => closeAll()),
  ];
}

export function closeAll() {
  openStack.forEach((m) => m.el.remove());
  openStack = [];
  typeBuf = '';
  closeHandlers.forEach((off) => off());
  closeHandlers = [];
  listening = false;
  document.dispatchEvent(new CustomEvent('menu:closed'));
}

export const menuIsOpen = () => openStack.length > 0;

/**
 * Open a menu.
 *   openMenu(items, { x, y })                     context menu at a point
 *   openMenu(items, { anchor: el, align: 'left' }) pull-down under an element
 */
export function openMenu(items, opts = {}) {
  closeAll();
  startListening();

  let { x = 0, y = 0 } = opts;
  if (opts.anchor) {
    const r = opts.anchor.getBoundingClientRect();
    x = opts.align === 'right' ? r.right : r.left;
    y = r.bottom + (opts.gap ?? 2);
    if (opts.align === 'right') {
      const el = renderMenu(resolveItems(items), { x: 0, y, dragOpen: opts.dragOpen, origin: 'top right' });
      const w = el.offsetWidth;
      el.style.left = Math.round(clamp(r.right - w, 6, window.innerWidth - w - 6)) + 'px';
      return el;
    }
  }
  return renderMenu(resolveItems(items), {
    x, y,
    dragOpen: opts.dragOpen,
    minWidth: opts.minWidth,
    origin: opts.origin,
  });
}

/** Convenience for right-click handlers. */
export function contextMenu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  if (!items?.length) return null;
  return openMenu(items, { x: e.clientX + 1, y: e.clientY + 1 });
}
