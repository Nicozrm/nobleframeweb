/* ============================================================================
   About — what this system is, what it is made of, and where it stands legally
   ========================================================================== */

import { h, fill, fmtBytes } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault } from '../core/store.js';
import { glyph, appIcon } from '../core/icons.js';
import { fs } from '../core/fs.js';
import { wm } from '../shell/windows.js';

const TABS = [
  { id: 'overview', name: 'Overview' },
  { id: 'built', name: 'How it is built' },
  { id: 'legal', name: 'Legal' },
  { id: 'help', name: 'Help' },
];

export function launch(win) {
  let tab = TABS.some((t) => t.id === win.arg) ? win.arg : 'overview';

  const tabsEl = h('div.ab-tabs');
  const bodyEl = h('div.ab-body.scroll');
  fill(win.bodyEl, h('div.ab-root',
    h('div.ab-head',
      h('div.ab-mark', glyph('omega', 54, { weight: 1.7 })),
      h('div.ab-name', 'Omega OS'),
      h('div.ab-ver', 'Version 1.0 — build ' + BUILD),
    ),
    tabsEl,
    bodyEl,
  ));

  function paintTabs() {
    fill(tabsEl, ...TABS.map((t) => h('button.ab-tab' + (t.id === tab ? '.on' : ''), {
      onclick: () => { tab = t.id; paint(); },
    }, t.name)));
  }

  const kv = (k, v) => h('div.ab-kv', h('span', k), h('span.dim', v));

  const RENDER = {
    overview: () => [
      h('p.ab-lede',
        'A desktop environment that runs entirely in a browser tab. No server, ',
        'no account, no network requests. Everything you see was drawn, ',
        'synthesised or computed by the code in this page.'),
      h('div.ab-card',
        kv('Windows open', String(wm.allWindows().length)),
        kv('Spaces', String(wm.spaceCount())),
        kv('Documents', String(fs.walk([]).length)),
        kv('Local storage', fmtBytes(vault.usage())),
        kv('Display', `${window.innerWidth} × ${window.innerHeight} @ ${window.devicePixelRatio || 1}×`),
        kv('Appearance', document.documentElement.dataset.theme),
        kv('Installed', window.matchMedia('(display-mode: standalone)').matches ? 'Yes — running as an app' : 'No — running in a tab'),
      ),
      bus.installAvailable?.()
        ? h('button.btn.primary', { style: { width: '100%' }, onclick: () => bus.emit('install:request') },
            glyph('download', 14), 'Install Omega OS')
        : h('p.ab-note',
            'To install: use your browser\'s “Install app” or “Add to Home Screen” ',
            'action. Once installed it opens in its own window and works offline.'),
    ],

    built: () => [
      h('p.ab-lede', 'Roughly six thousand lines of plain JavaScript, CSS and SVG. No framework, no build step, no dependencies.'),
      h('div.ab-card',
        kv('Windowing', 'Transform-based, compositor-friendly'),
        kv('Spaces', 'One layer per space, translated as a stack'),
        kv('Icons', 'SVG generated from superellipse geometry'),
        kv('Wallpapers', 'Gradient fields plus a sprite-blitted canvas aurora'),
        kv('Sound', 'Web Audio, synthesised per cue — no audio files'),
        kv('Sequencer', 'Lookahead scheduler on the audio clock'),
        kv('Storage', 'localStorage, namespaced'),
        kv('Offline', 'Service worker, cache-first for the shell'),
      ),
      h('h3', 'Things that took the longest'),
      h('ul.ab-list',
        h('li', h('b', 'Dock magnification. '),
          'The scale is the easy half. Laying the tiles out from their scaled ',
          'widths — so the strip grows and the icon under the pointer stays ',
          'under the pointer — is the half that makes it read correctly.'),
        h('li', h('b', 'The overview. '),
          'It transforms the real window elements rather than screenshots, so ',
          'animations keep running while they are scaled down and returning is ',
          'a transform rather than a repaint.'),
        h('li', h('b', 'The minimise warp. '),
          'A genuine genie is a mesh deformation. This is a perspective ',
          'squeeze along a curved path with an animated clip-path — different ',
          'mathematics, close enough at 460 ms.'),
        h('li', h('b', 'Menu behaviour. '),
          'Press-drag-release selection, hover-to-switch across the bar, ',
          'submenu delays, type-ahead. Individually trivial; collectively the ',
          'difference between a menu and a dropdown.'),
      ),
    ],

    legal: () => [
      h('div.ab-callout',
        h('b', 'Not affiliated with Apple Inc. or any other operating-system vendor.'),
        h('p', 'Omega OS is an original work in the shared tradition of ',
          'desktop-metaphor interfaces — menu bars, dock strips, window ',
          'controls, virtual desktops. Those are functional conventions used ',
          'across many systems. This project implements them with its own ',
          'code and its own artwork.'),
      ),
      h('h3', 'Original to this project'),
      h('ul.ab-list',
        h('li', 'Every icon, drawn as SVG from geometry in this repository'),
        h('li', 'Every wallpaper, generated at runtime'),
        h('li', 'Every colour, radius, spacing value and motion curve'),
        h('li', 'Every sound, synthesised by the Web Audio API'),
        h('li', 'All source code'),
      ),
      h('h3', 'Deliberately absent'),
      h('ul.ab-list',
        h('li', 'Any vendor trademark, product name or logo'),
        h('li', 'Any vendor icon set or symbol library'),
        h('li', 'Any vendor font. The interface requests the native UI font of ',
          'your own device through the standard ', h('code', 'system-ui'),
          ' stack, so nothing is bundled or redistributed'),
        h('li', 'Any vendor wallpaper, sound or other asset'),
        h('li', 'Any claim of compatibility with another system'),
      ),
      h('p.ab-note', 'The full notice is in LEGAL.md in the repository, and at ',
        h('a', { href: '#', onclick: (e) => { e.preventDefault(); bus.emit('open:app', { id: 'web', arg: 'omega://legal' }); } },
          'omega://legal'), '.'),
    ],

    help: () => [
      h('p.ab-lede', 'The short version.'),
      h('div.ab-card',
        kv('Search', '⌘Space'),
        kv('Overview', 'F3'),
        kv('App grid', 'F4'),
        kv('Switch app', '⌘Tab'),
        kv('Quick Look', 'Space, on a selected file'),
        kv('Tile a window', 'Drag it to a screen edge'),
        kv('All shortcuts', '⌘/'),
      ),
      h('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
        h('button.btn', { onclick: () => bus.emit('open:shortcuts') }, 'Shortcut sheet'),
        h('button.btn', { onclick: () => bus.emit('open:app', { id: 'web', arg: 'omega://welcome' }) }, 'Read the guide'),
        h('button.btn', { onclick: () => bus.emit('open:app', { id: 'settings' }) }, 'Open Settings'),
      ),
      h('h3', 'Where your data lives'),
      h('p', 'Documents, preferences and app state are stored in this browser ',
        'on this device. Clearing site data removes them. Nothing is ',
        'transmitted anywhere — there is no server to transmit to.'),
      h('div.row', { style: { marginTop: '10px' } },
        h('button.btn.danger', {
          onclick: () => bus.emit('open:app', { id: 'settings', arg: 'storage' }),
        }, 'Manage storage'),
      ),
    ],
  };

  function paint() {
    paintTabs();
    bodyEl.scrollTop = 0;
    fill(bodyEl, ...(RENDER[tab]?.() || []));
    win.setTitle('About');
  }

  win.api.setArg = (arg) => { if (TABS.some((t) => t.id === arg)) { tab = arg; paint(); } };

  paint();
  return () => {};
}

const BUILD = (() => {
  // A stable-ish build tag derived from the day the page was loaded.
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

export function menus(win) {
  return [
    {
      label: 'View',
      items: TABS.map((t) => ({ label: t.name, action: () => win?.api.setArg?.(t.id) })),
    },
  ];
}

// Referenced by the About header; kept out of the render path.
export { BUILD };
