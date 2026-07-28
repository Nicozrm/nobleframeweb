/* ============================================================================
   Start menu

   A panel above the taskbar with three bands: a search field, a page of pinned
   apps, and a list of what you were last working on. It is not a launcher grid
   with a title — the details are what sell it:

     · typing anywhere in the panel goes to the search field,
     · the pinned grid pages rather than scrolls, and the dots are clickable,
     · "All apps" slides the same panel sideways instead of opening a new one,
     · Escape and a second press of the Start button both close it,
     · the footer carries the account on the left and power on the right.
   ========================================================================== */

import { h, fill, on, fuzzy, highlight, fmtRelative } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault } from '../core/store.js';
import { appIcon, glyph, avatar, fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { contextMenu } from './menus.js';
import { registry, APP_ORDER } from '../apps/registry.js';

const PER_PAGE = 18;        // 6 across, 3 down

let panel = null;
let page = 0;
let view = 'pinned';        // pinned | all
let query = '';

/* ---------------------------------------------------------------------------
   Pinned apps
   -------------------------------------------------------------------------*/
function pinned() {
  const saved = vault.get('start-pins', null);
  const list = Array.isArray(saved) ? saved : APP_ORDER.slice();
  return list.filter((id) => registry[id]);
}
const savePinned = (list) => vault.set('start-pins', list);

function unpin(id) {
  savePinned(pinned().filter((x) => x !== id));
  render();
}

function pin(id) {
  const list = pinned();
  if (!list.includes(id)) savePinned([...list, id]);
  render();
}

/* ---------------------------------------------------------------------------
   Recommended — the documents and apps most recently touched
   -------------------------------------------------------------------------*/
function recommended() {
  const files = [];
  const walk = (parts, depth) => {
    if (depth > 2) return;
    for (const item of fs.list(parts)) {
      if (item.kind === 'dir') walk(item.path, depth + 1);
      else files.push(item);
    }
  };
  try { walk([], 0); } catch { /* an empty filesystem is fine */ }

  const docs = files
    .filter((f) => f.name && !f.name.startsWith('.'))
    .sort((a, b) => (b.modified || 0) - (a.modified || 0))
    .slice(0, 6)
    .map((f) => ({
      kind: 'file',
      name: f.name,
      sub: f.modified ? fmtRelative(f.modified) : 'Document',
      art: fileIcon(f.name, f.kind, 28),
      action: () => bus.emit('open:file', { path: f.path }),
    }));

  const apps = (bus.recent || []).slice(0, 6 - docs.length).map((r) => ({
    kind: 'app',
    name: r.label,
    sub: 'Recently opened',
    art: glyph('clock', 22),
    action: r.action,
  }));

  return [...docs, ...apps].slice(0, 6);
}

/* ---------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------*/
function appTile(id, hits = null) {
  const def = registry[id];
  return h('button.st-tile', {
    'aria-label': def.name,
    onclick: () => { close(); bus.emit('open:app', { id }); },
    oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', icon: 'arrowR', action: () => { close(); bus.emit('open:app', { id }); } },
      { label: 'Open new window', icon: 'plus', action: () => { close(); bus.emit('open:app', { id, fresh: true }) } },
      '-',
      pinned().includes(id)
        ? { label: 'Unpin from Start', icon: 'pin', action: () => unpin(id) }
        : { label: 'Pin to Start', icon: 'pin', action: () => pin(id) },
      { label: 'Pin to taskbar', icon: 'pin', action: () => bus.emit('taskbar:pin', { id }) },
    ]),
  },
    h('span.st-art', appIcon(id, 34)),
    h('span.st-name', hits ? highlight(def.name, hits) : def.name),
  );
}

function pinnedBand() {
  const list = pinned();
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  page = Math.min(page, pages - 1);
  const slice = list.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);

  return [
    h('div.st-band',
      h('span.st-band-title', 'Pinned'),
      h('button.st-band-btn', {
        onclick: () => { view = 'all'; render(); play('click'); },
      }, 'All apps', glyph('chevronR', 12, { weight: 2 })),
    ),
    h('div.st-grid', ...slice.map((id) => appTile(id))),
    pages > 1
      ? h('div.st-dots', ...Array.from({ length: pages }, (_, i) =>
          h('button.st-dot' + (i === page ? '.on' : ''), {
            'aria-label': 'Page ' + (i + 1),
            onclick: () => { page = i; render(); },
          })))
      : null,
    h('div.st-band',
      h('span.st-band-title', 'Recommended'),
      h('button.st-band-btn', {
        onclick: () => { close(); bus.emit('open:app', { id: 'files' }); },
      }, 'More', glyph('chevronR', 12, { weight: 2 })),
    ),
    h('div.st-reco', ...(recommended().length
      ? recommended().map((r) => h('button.st-reco-item', {
          onclick: () => { close(); r.action?.(); },
        },
          h('span.sr-art', r.art),
          h('span.sr-main', h('b', r.name), h('span', r.sub)),
        ))
      : [h('div.st-empty', 'Nothing recent yet — open something and it shows up here.')])),
  ];
}

function allAppsBand() {
  const list = APP_ORDER.filter((id) => registry[id]);
  const groups = new Map();
  list.forEach((id) => {
    const letter = registry[id].name[0].toUpperCase();
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(id);
  });

  return [
    h('div.st-band',
      h('button.st-back', {
        onclick: () => { view = 'pinned'; render(); play('click'); },
      }, glyph('chevronL', 13, { weight: 2 })),
      h('span.st-band-title', 'All apps'),
    ),
    h('div.st-list.scroll', ...Array.from(groups.entries()).flatMap(([letter, ids]) => [
      h('div.st-letter', letter),
      ...ids.map((id) => h('button.st-row', {
        onclick: () => { close(); bus.emit('open:app', { id }); },
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'Pin to Start', icon: 'pin', action: () => pin(id) },
          { label: 'Pin to taskbar', icon: 'pin', action: () => bus.emit('taskbar:pin', { id }) },
        ]),
      }, h('span.st-row-art', appIcon(id, 24)), registry[id].name)),
    ])),
  ];
}

function searchBand() {
  const list = APP_ORDER
    .map((id) => ({ id, m: fuzzy(query, registry[id].name) }))
    .filter((r) => r.m)
    .sort((a, b) => b.m.score - a.m.score);

  return [
    h('div.st-band', h('span.st-band-title', list.length ? 'Best match' : 'No results')),
    list.length
      ? h('div.st-grid', ...list.slice(0, PER_PAGE).map((r) => appTile(r.id, r.m.hits)))
      : h('div.st-empty',
          'Nothing here matches “' + query + '”. ',
          h('button.st-link', {
            onclick: () => { close(); bus.emit('open:search', { query }); },
          }, 'Search everything instead'),
        ),
  ];
}

function render() {
  if (!panel) return;
  const body = panel.querySelector('.st-body');
  const bands = query ? searchBand() : (view === 'all' ? allAppsBand() : pinnedBand());
  fill(body, ...bands.filter(Boolean));
}

/* ---------------------------------------------------------------------------
   Open / close
   -------------------------------------------------------------------------*/
export const isOpen = () => !!panel;

export function open({ query: initial = '' } = {}) {
  if (panel) return close();
  query = initial;
  view = 'pinned';
  page = 0;

  const field = h('input.st-field', {
    type: 'search',
    placeholder: 'Search for apps, settings and documents',
    'aria-label': 'Search',
    value: initial,
    oninput: (e) => { query = e.target.value.trim(); render(); },
    onkeydown: (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key === 'Enter') {
        const first = panel?.querySelector('.st-tile, .st-row');
        if (first) first.click();
        else if (query) { close(); bus.emit('open:search', { query }); }
      }
    },
  });

  panel = h('div#start.acrylic', { onpointerdown: (e) => e.stopPropagation() },
    h('div.st-search', glyph('search', 15), field),
    h('div.st-body.scroll'),
    h('div.st-foot',
      h('button.st-user', {
        onclick: () => { close(); bus.emit('open:app', { id: 'settings', arg: 'account' }); },
      },
        h('span.st-avatar', avatar(prefs.get('userName'), 26)),
        prefs.get('userName'),
      ),
      h('button.st-power', {
        'aria-label': 'Power',
        title: 'Power',
        onclick: (e) => contextMenu(e, [
          { label: 'Sleep', icon: 'moon', action: () => { close(); bus.emit('session:sleep'); } },
          { label: 'Shut down', icon: 'power', action: () => { close(); bus.emit('session:shutdown'); } },
          { label: 'Restart', icon: 'refresh', action: () => { close(); bus.emit('session:restart'); } },
          '-',
          { label: 'Lock', icon: 'lock', key: 'Win+L', action: () => { close(); bus.emit('session:lock'); } },
        ]),
      }, glyph('power', 17)),
    ),
  );

  const screen = document.getElementById('screen');
  screen.appendChild(panel);
  render();
  requestAnimationFrame(() => panel?.classList.add('in'));
  play('open');
  setTimeout(() => field.focus(), 120);

  panel._off = [
    on(window, 'pointerdown', (e) => {
      if (!panel?.contains(e.target) && !e.target.closest('.tb-start')) close();
    }, true),
    on(window, 'keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      // Any printable key belongs to the search field, wherever focus happens
      // to be — that is how a start menu behaves.
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && document.activeElement !== field) {
        field.focus();
      }
    }, true),
    on(window, 'resize', () => close()),
  ];
}

export function close() {
  if (!panel) return;
  const el = panel;
  el._off?.forEach((off) => off());
  panel = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}

export function toggle(opts) { return panel ? close() : open(opts); }

export function initStart() {
  bus.on('open:start', (payload) => toggle(payload || {}));
  bus.on('close:start', close);
}
