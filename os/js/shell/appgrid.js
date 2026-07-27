/* ============================================================================
   App grid  (F4)

   A paginated launcher over a blurred desktop. Typing filters live; arrows and
   Return drive it without the mouse; wheel and swipe change pages.
   ========================================================================== */

import { h, fill, fuzzy, clamp, on } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { appIcon, glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { registry, APP_ORDER } from '../apps/registry.js';
import { contextMenu } from './menus.js';
import { wm } from './windows.js';

const PER_PAGE = 21;   // 7 × 3

let overlay = null;
let trackEl = null;
let dotsEl = null;
let searchInput = null;
let page = 0;
let pages = [];
let selected = 0;

function visibleApps(query) {
  const q = query.trim();
  if (!q) return APP_ORDER.map((id) => registry[id]).filter(Boolean);
  return APP_ORDER
    .map((id) => registry[id])
    .filter(Boolean)
    .map((def) => ({ def, m: fuzzy(q, def.name) }))
    .filter((x) => x.m)
    .sort((a, b) => b.m.score - a.m.score)
    .map((x) => x.def);
}

function paginate(apps) {
  const out = [];
  for (let i = 0; i < apps.length; i += PER_PAGE) out.push(apps.slice(i, i + PER_PAGE));
  return out.length ? out : [[]];
}

function render(query = '') {
  const apps = visibleApps(query);
  pages = paginate(apps);
  page = clamp(page, 0, pages.length - 1);
  selected = clamp(selected, 0, Math.max(0, apps.length - 1));

  fill(trackEl, ...pages.map((group, pi) =>
    h('div.ag-page', ...group.map((def, gi) => {
      const index = pi * PER_PAGE + gi;
      return h('div.ag-item' + (index === selected && query ? '.sel' : ''), {
        style: { animationDelay: (gi * 12) + 'ms' },
        onclick: () => launch(def.id),
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'Open', action: () => launch(def.id) },
          { label: 'Show All Windows', disabled: !wm.windowsOf(def.id).length, action: () => { close(); bus.emit('open:overview'); } },
          '-',
          { label: 'App Info', action: () => { close(); bus.emit('open:app', { id: 'about', arg: def.id }); } },
        ]),
      },
        h('span.agi-art', appIcon(def.id, 66)),
        h('span.agi-name', def.name),
      );
    })),
  ));

  fill(dotsEl, ...pages.map((_, i) =>
    h('span.ag-dot' + (i === page ? '.on' : ''), { onclick: () => goPage(i) })));
  dotsEl.classList.toggle('hidden', pages.length < 2);

  trackEl.style.transform = `translateX(${-page * 100}%)`;
  paintSelection();
}

function paintSelection() {
  const nodes = overlay?.querySelectorAll('.ag-item') || [];
  nodes.forEach((n, i) => n.classList.toggle('sel', i === selected && !!searchInput.value.trim()));
}

function goPage(i) {
  page = clamp(i, 0, pages.length - 1);
  trackEl.style.transform = `translateX(${-page * 100}%)`;
  fill(dotsEl, ...pages.map((_, k) => h('span.ag-dot' + (k === page ? '.on' : ''), { onclick: () => goPage(k) })));
}

function launch(id) {
  close();
  play('click');
  bus.emit('open:app', { id });
}

/* ---------------------------------------------------------------------------
   Open / close
   -------------------------------------------------------------------------*/
export const isOpen = () => !!overlay;

export function open() {
  if (overlay) return close();
  page = 0;
  selected = 0;

  searchInput = h('input.field', {
    placeholder: 'Search',
    'aria-label': 'Search apps',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  trackEl = h('div.ag-track');
  dotsEl = h('div.ag-dots');

  overlay = h('div#appgrid', { onclick: (e) => { if (e.target === overlay) close(); } },
    h('div.ag-search.searchfield', searchInput, h('span.sf-ico', glyph('search', 14))),
    h('div.ag-pages', trackEl),
    dotsEl,
  );

  document.getElementById('screen').appendChild(overlay);
  render('');
  searchInput.focus();

  searchInput.addEventListener('input', () => { page = 0; selected = 0; render(searchInput.value); });

  overlay._off = [
    on(window, 'keydown', onKey, true),
    on(overlay, 'wheel', (e) => {
      // Horizontal intent (trackpad swipe) pages; vertical is ignored so a
      // stray scroll doesn't teleport you across the launcher.
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 20) {
        e.preventDefault();
        goPage(page + Math.sign(e.deltaX));
      }
    }, { passive: false }),
  ];
}

function onKey(e) {
  if (!overlay) return;
  const apps = visibleApps(searchInput.value);

  if (e.key === 'Escape' || e.key === 'F4') { e.preventDefault(); return close(); }
  if (e.key === 'Enter') {
    e.preventDefault();
    const def = apps[selected];
    if (def) launch(def.id);
    return;
  }
  if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 7 : -7;
    selected = clamp(selected + step, 0, apps.length - 1);
    goPage(Math.floor(selected / PER_PAGE));
    paintSelection();
  }
}

export function close() {
  if (!overlay) return;
  const el = overlay;
  el._off?.forEach((off) => off());
  overlay = null;
  el.classList.add('closing');
  setTimeout(() => el.remove(), 180);
}

export function toggle() { return overlay ? close() : open(); }

export function initAppGrid() {
  bus.on('open:grid', () => toggle());
}
