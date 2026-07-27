/* ============================================================================
   Web — a tabbed browser over the system's own document space

   It renders `omega://` pages that ship with the system. Typing a real URL is
   handled honestly: the page says it cannot be embedded (browsers refuse to
   frame most sites, and the whole system is designed to work offline) and
   offers to hand the address to the actual browser instead.
   ========================================================================== */

import { h, fill, on, uid } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { contextMenu } from '../shell/menus.js';
import { PAGES, renderPage } from './webpages.js';

export function launch(win) {
  const tabs = [];
  let active = null;

  const tabstrip = h('div.wb-tabs');
  const addr = h('input.field.wb-addr', {
    spellcheck: 'false',
    autocomplete: 'off',
    'aria-label': 'Address',
    placeholder: 'Search or enter an address',
  });
  const viewport = h('div.wb-view.scroll');

  const backBtn = h('button.tb-btn', { 'aria-label': 'Back', onclick: () => back() }, glyph('chevronL', 16));
  const fwdBtn = h('button.tb-btn', { 'aria-label': 'Forward', onclick: () => forward() }, glyph('chevronR', 16));
  const reloadBtn = h('button.tb-btn', { 'aria-label': 'Reload', onclick: () => paint() }, glyph('refresh', 15));

  fill(win.toolbarEl,
    backBtn, fwdBtn, reloadBtn,
    h('div.wb-addr-wrap',
      h('span.wb-lock', glyph('lock', 12)),
      addr,
    ),
    h('button.tb-btn', { 'aria-label': 'New tab', onclick: () => newTab() }, glyph('plus', 16)),
  );

  fill(win.bodyEl, h('div.wb-root', tabstrip, viewport));

  /* --- tab model ------------------------------------------------------- */
  function newTab(url = 'omega://start', { focus = true } = {}) {
    const tab = { id: uid('tab'), history: [url], index: 0 };
    tabs.push(tab);
    if (focus) active = tab;
    paint();
    return tab;
  }

  function closeTab(tab) {
    const i = tabs.indexOf(tab);
    if (i < 0) return;
    tabs.splice(i, 1);
    if (!tabs.length) { newTab(); return; }
    if (active === tab) active = tabs[Math.min(i, tabs.length - 1)];
    paint();
  }

  const current = () => active?.history[active.index] || 'omega://start';

  function go(url) {
    if (!active) return;
    const target = normalise(url);
    active.history = active.history.slice(0, active.index + 1);
    active.history.push(target);
    active.index = active.history.length - 1;
    play('click');
    paint();
  }

  function back() { if (active && active.index > 0) { active.index--; paint(); } }
  function forward() { if (active && active.index < active.history.length - 1) { active.index++; paint(); } }

  function normalise(raw) {
    const value = String(raw).trim();
    if (!value) return 'omega://start';
    if (value.startsWith('omega://')) return value;
    // A bare word that names a page goes straight there.
    if (PAGES[value]) return 'omega://' + value;
    if (/^https?:\/\//i.test(value) || /^[\w-]+(\.[\w-]+)+/.test(value)) {
      return 'external:' + (/^https?:\/\//i.test(value) ? value : 'https://' + value);
    }
    return 'omega://search?q=' + encodeURIComponent(value);
  }

  /* --- rendering ------------------------------------------------------- */
  function paintTabs() {
    fill(tabstrip,
      ...tabs.map((tab) => {
        const url = tab.history[tab.index];
        return h('div.wb-tab' + (tab === active ? '.on' : ''), {
          onclick: () => { active = tab; paint(); },
          oncontextmenu: (e) => contextMenu(e, [
            { label: 'Reload', action: () => paint() },
            { label: 'Duplicate Tab', action: () => newTab(url) },
            '-',
            { label: 'Close Tab', action: () => closeTab(tab) },
            { label: 'Close Other Tabs', disabled: tabs.length < 2, action: () => { tabs.length = 0; tabs.push(tab); active = tab; paint(); } },
          ]),
        },
          h('span.wb-tab-title', titleFor(url)),
          h('button.wb-tab-x', {
            'aria-label': 'Close tab',
            onclick: (e) => { e.stopPropagation(); closeTab(tab); },
          }, glyph('x', 10, { weight: 2.2 })),
        );
      }),
      h('button.wb-tab-add', { 'aria-label': 'New tab', onclick: () => newTab() }, glyph('plus', 13)),
    );
  }

  function titleFor(url) {
    if (url.startsWith('external:')) return url.replace('external:', '').replace(/^https?:\/\//, '').split('/')[0];
    const key = url.replace('omega://', '').split('?')[0];
    return PAGES[key]?.title || 'New Tab';
  }

  function paint() {
    if (!active && tabs.length) active = tabs[0];
    paintTabs();

    const url = current();
    addr.value = url.startsWith('external:') ? url.slice(9) : url;
    backBtn.disabled = !active || active.index === 0;
    fwdBtn.disabled = !active || active.index >= active.history.length - 1;
    win.setTitle(titleFor(url));

    viewport.scrollTop = 0;
    fill(viewport, renderPage(url, { go, newTab }));
  }

  on(addr, 'keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); go(addr.value); addr.blur(); }
    if (e.key === 'Escape') { addr.value = current(); addr.blur(); }
  });
  on(addr, 'focus', () => addr.select());

  on(win.el, 'keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (e.key.toLowerCase() === 't') { e.preventDefault(); newTab(); }
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); addr.focus(); }
    if (e.key.toLowerCase() === 'w' && tabs.length > 1) { e.preventDefault(); e.stopPropagation(); closeTab(active); }
    if (e.key === '[') { e.preventDefault(); back(); }
    if (e.key === ']') { e.preventDefault(); forward(); }
  });

  win.api.setArg = (arg) => arg && go(arg);

  newTab(win.arg || 'omega://start');
  return () => {};
}

export function menus(win) {
  const addr = () => win?.el.querySelector('.wb-addr');
  return [
    {
      label: 'File',
      items: [
        { label: 'New Tab', key: '⌘T', action: () => win?.toolbarEl.querySelector('.tb-btn:last-child')?.click() },
        { label: 'New Window', key: '⌘N', action: () => bus.emit('open:app', { id: 'web', fresh: true }) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Reload', key: '⌘R', action: () => win?.toolbarEl.querySelectorAll('.tb-btn')[2]?.click() },
        { label: 'Focus Address Bar', key: '⌘L', action: () => addr()?.focus() },
      ],
    },
    {
      label: 'Bookmarks',
      items: Object.entries(PAGES)
        .filter(([, p]) => p.bookmark)
        .map(([key, p]) => ({
          label: p.title,
          action: () => win?.api.setArg?.('omega://' + key),
        })),
    },
  ];
}
