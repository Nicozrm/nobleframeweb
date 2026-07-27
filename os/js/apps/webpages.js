/* ============================================================================
   Built-in pages for the Web app.

   These double as the system's documentation, so the legal notice and the
   design notes are readable from inside the simulation itself rather than
   only in a repository file nobody opens.
   ========================================================================== */

import { h } from '../core/dom.js';
import { glyph, appIcon } from '../core/icons.js';
import { APP_ORDER, registry } from './registry.js';

const p = (...kids) => h('p', ...kids);
const li = (...kids) => h('li', ...kids);

export const PAGES = {
  start: {
    title: 'New Tab',
    render: ({ go }) => h('div.pg.pg-start',
      h('div.pg-hero',
        h('div.pg-mark', glyph('omega', 56, { weight: 1.7 })),
        h('h1', 'Omega'),
        h('p.pg-lede', 'Everything here runs locally. Nothing is fetched, nothing is sent.'),
      ),
      h('div.pg-tiles',
        ...Object.entries(PAGES)
          .filter(([, page]) => page.bookmark)
          .map(([key, page]) => h('button.pg-tile', { onclick: () => go('omega://' + key) },
            h('span.pg-tile-ico', glyph(page.icon || 'file', 22)),
            h('span.pg-tile-name', page.title),
            h('span.pg-tile-sub', page.blurb || ''),
          )),
      ),
    ),
  },

  welcome: {
    title: 'Welcome', bookmark: true, icon: 'sparkle',
    blurb: 'What this is, and how to drive it',
    render: () => h('div.pg',
      h('h1', 'Welcome to Omega OS'),
      p('This is a desktop environment written for the browser. It is not a ',
        'front-end for something else: the window manager, the compositing ',
        'model, the icon artwork, the sound design and every application you ',
        'can open were built for this project.'),

      h('h2', 'The parts worth finding'),
      h('ul',
        li(h('b', 'Search '), '— ⌘Space. It ranks apps, documents and system actions together, and answers arithmetic, unit conversions and colour codes inline.'),
        li(h('b', 'Overview '), '— F3. Every window on the space, scaled down. These are the live windows, not screenshots — a running animation keeps running. Drag one onto a space in the strip to move it.'),
        li(h('b', 'App grid '), '— F4. Paginated, searchable, keyboard-navigable.'),
        li(h('b', 'Tiling '), '— drag a window to an edge for half, a corner for a quarter, the top to maximise.'),
        li(h('b', 'Quick Look '), '— select a file and press Space.'),
        li(h('b', 'Spaces '), '— ⌃1…⌃6, or a two-finger horizontal swipe on the desktop.'),
      ),

      h('h2', 'It works offline'),
      p('Install it and the whole system is cached: the shell, the apps, the ',
        'fonts it borrows from your device, everything. There is no server ',
        'component, so there is nothing to be offline from. Your documents and ',
        'preferences live in this browser\'s local storage.'),
    ),
  },

  design: {
    title: 'Design notes', bookmark: true, icon: 'sparkle',
    blurb: 'Why it feels the way it does',
    render: () => h('div.pg',
      h('h1', 'Design notes'),
      p('A convincing desktop is mostly a pile of small decisions that are ',
        'individually invisible and collectively the entire effect. A few of ',
        'the ones that mattered most here.'),

      h('h2', 'Materials'),
      p('Translucent surfaces are not blur alone. Real vibrancy also raises ',
        'saturation, so colour bleeds through from whatever is behind. Every ',
        'panel in this system blurs ', h('em', 'and'), ' saturates, and each ',
        'one carries a lit top edge — a half-pixel highlight that reads as a ',
        'surface catching light from above. Remove it and everything ',
        'immediately looks flat.'),

      h('h2', 'Dock magnification'),
      p('Scaling each icon where it stands is the easy version and it looks ',
        'wrong, because the real behaviour also widens the strip and pushes ',
        'neighbours outward. Here the scale comes from a raised-cosine falloff ',
        'on the pointer distance — smooth, with zero slope at both ends so ',
        'there is no visible kink where the influence radius stops — and then ',
        'the tiles are laid out cumulatively from their ', h('em', 'scaled'),
        ' widths. That is why the icon under your cursor stays under your cursor.'),

      h('h2', 'Corners'),
      p('App tiles are drawn on a superellipse, not a rounded rectangle. A ',
        'rounded rectangle has a curvature discontinuity where the arc meets ',
        'the straight edge; your eye catches it even when you cannot name it. ',
        'The superellipse has none, which is why these tiles read as designed ',
        'rather than as CSS.'),

      h('h2', 'Minimising'),
      p('A true genie effect is a mesh deformation, which the web cannot do ',
        'cheaply. The approximation here animates a perspective squeeze along ',
        'a curved path with an animated clip-path, so the window narrows ',
        'toward the dock while its edges pinch inward. It is not the same ',
        'mathematics. At 460 milliseconds, it reads the same.'),

      h('h2', 'Sound'),
      p('Every cue is synthesised at play time from oscillators and filtered ',
        'noise — there is not a single audio file in the project. Pitch rises ',
        'for things that are created or confirmed and falls for things ',
        'dismissed or removed, cues stay under 140 milliseconds, and nothing ',
        'makes a sound before you have interacted with the page.'),
    ),
  },

  legal: {
    title: 'Legal notice', bookmark: true, icon: 'shield',
    blurb: 'Originality and attribution',
    render: () => h('div.pg',
      h('h1', 'Legal notice'),

      h('div.pg-callout',
        h('b', 'This project is not affiliated with, endorsed by, or connected to Apple Inc. ',
          'or any other operating-system vendor.'),
        p('“Omega OS” is an original work. It is a desktop-metaphor environment ',
          'in the same broad tradition as Xerox Star, the Amiga, Windows, GNOME, ',
          'KDE and macOS — a tradition of shared interaction conventions, not of ',
          'copied material.'),
      ),

      h('h2', 'What is original here'),
      h('ul',
        li('All icon artwork, drawn as SVG from geometry defined in this repository.'),
        li('All wallpapers, generated from gradient fields and a canvas aurora.'),
        li('All colour values, spacing, radii and motion curves.'),
        li('All sound, synthesised at runtime with the Web Audio API.'),
        li('All source code.'),
      ),

      h('h2', 'What is deliberately not included'),
      h('ul',
        li('No vendor trademarks or product names are used to name this system or its features.'),
        li('No vendor logos, glyph sets or symbol libraries.'),
        li('No vendor fonts are bundled or served. The interface asks for the ',
           'native UI font of whatever device you are on, via the standard ',
           h('code', 'system-ui'), ' stack — so it renders in your platform\'s own ',
           'typeface, installed by your platform, and nothing is redistributed.'),
        li('No vendor wallpapers, sounds, icons or other assets, in any form.'),
        li('No claim of compatibility with, or ability to run software from, any other system.'),
      ),

      h('h2', 'On interface conventions'),
      p('Menu bars, dock strips, window controls, virtual desktops, overview ',
        'gestures and translucent panels are functional interface conventions ',
        'used across many systems. This project implements those conventions ',
        'with its own code and its own artwork. It does not reproduce any ',
        'other system\'s assets, and it does not present itself as that system.'),

      h('h2', 'Licence'),
      p('The source is available in the repository this system was built in, ',
        'together with a fuller written notice in ', h('code', 'LEGAL.md'), '.'),
    ),
  },

  shortcuts: {
    title: 'Shortcuts', bookmark: true, icon: 'keyboard',
    blurb: 'The whole keyboard map',
    render: () => {
      const group = (name, rows) => h('div.pg-keys',
        h('h2', name),
        h('table', h('tbody', ...rows.map(([k, v]) => h('tr', h('td', h('span.kbd', k)), h('td', v))))));
      return h('div.pg',
        h('h1', 'Keyboard'),
        p('⌘ and ⌃ are interchangeable throughout, so every shortcut works on a keyboard without a Command key.'),
        group('System', [
          ['⌘Space', 'Search'],
          ['⌘Tab', 'Switch application'],
          ['⌘`', 'Cycle windows within the application'],
          ['F3 / ⌃↑', 'Overview'],
          ['F4', 'App grid'],
          ['⌃1 … ⌃6', 'Switch to a space'],
          ['⌃← / ⌃→', 'Previous / next space'],
          ['⌘,', 'Settings'],
          ['⌘/', 'Shortcut sheet'],
          ['⌥⌘⎋', 'Force quit'],
          ['⌃⌘Q', 'Lock the screen'],
          ['⌘⇧3', 'Screenshot'],
          ['F11', 'Fill the display'],
        ]),
        group('Windows', [
          ['⌘W', 'Close the window'],
          ['⌘Q', 'Quit the application'],
          ['⌘M', 'Minimise'],
          ['⌘H', 'Hide the application'],
          ['⌃⌘F', 'Full screen'],
          ['Double-click title', 'Zoom'],
          ['⌥ + drag an edge', 'Resize about the centre'],
        ]),
        group('Files', [
          ['Space', 'Quick Look'],
          ['↵', 'Rename'],
          ['⌘↓ / ⌘↑', 'Open / enclosing folder'],
          ['⌘⌫', 'Move to Trash'],
          ['⇧⌘N', 'New folder'],
          ['⌥ + drag', 'Copy instead of move'],
        ]),
      );
    },
  },

  apps: {
    title: 'Applications', bookmark: true, icon: 'grid',
    blurb: 'What ships with the system',
    render: () => h('div.pg',
      h('h1', 'Applications'),
      h('div.pg-applist', ...APP_ORDER.map((id) => {
        const def = registry[id];
        if (!def) return null;
        return h('div.pg-app',
          h('span', appIcon(id, 44)),
          h('span', h('b', def.name), h('span.dim', DESCRIPTIONS[id] || '')),
        );
      })),
    ),
  },
};

const DESCRIPTIONS = {
  files: 'Browse, rename, move and preview documents.',
  web: 'The tabbed reader you are using now.',
  notes: 'A plain-text editor with a live Markdown preview.',
  terminal: 'A shell over the same filesystem the Files window shows.',
  studio: 'A step sequencer and synthesiser with a sample-accurate scheduler.',
  forge: 'A live-reloading editor for a small declarative UI language.',
  photos: 'The generated wallpapers and anything you have saved.',
  calendar: 'Month and week views with local events.',
  calc: 'Arithmetic with a keyboard-first layout.',
  activity: 'Live frame timing, memory and window statistics.',
  settings: 'Appearance, dock, sound, spaces, storage and accessibility.',
  about: 'What this is, what it is made of, and the legal position.',
};

/* ---------------------------------------------------------------------------
   Router
   -------------------------------------------------------------------------*/
export function renderPage(url, ctx) {
  if (url.startsWith('external:')) return externalPage(url.slice(9));

  const [key, query] = url.replace('omega://', '').split('?');
  if (key === 'search') {
    const q = decodeURIComponent((query || '').replace(/^q=/, ''));
    return searchPage(q, ctx);
  }

  const page = PAGES[key];
  if (!page) return notFoundPage(url, ctx);
  return page.render(ctx);
}

function externalPage(target) {
  return h('div.pg.pg-center',
    h('div.pg-mark', glyph('globe', 46)),
    h('h1', 'Outside the system'),
    h('p.pg-lede', target),
    h('p', 'This browser only renders pages that ship with Omega OS. Almost no ',
      'site permits being embedded in a frame, and the whole system is built ',
      'to work with no network at all — so rather than show you a blank box, ',
      'it says so.'),
    h('div.row', { style: { justifyContent: 'center', marginTop: '18px' } },
      h('button.btn.primary', {
        onclick: () => window.open(target, '_blank', 'noopener'),
      }, 'Open in your real browser'),
    ),
  );
}

function notFoundPage(url, ctx) {
  return h('div.pg.pg-center',
    h('div.pg-mark', glyph('compass', 46)),
    h('h1', 'No such page'),
    h('p.pg-lede', url),
    h('div.row', { style: { justifyContent: 'center', marginTop: '18px' } },
      h('button.btn', { onclick: () => ctx.go('omega://start') }, 'Back to start')),
  );
}

function searchPage(q, ctx) {
  const hits = Object.entries(PAGES).filter(([key, page]) =>
    key.includes(q.toLowerCase()) || page.title.toLowerCase().includes(q.toLowerCase()));
  return h('div.pg',
    h('h1', 'Results for “' + q + '”'),
    hits.length
      ? h('div.pg-tiles', ...hits.map(([key, page]) =>
          h('button.pg-tile', { onclick: () => ctx.go('omega://' + key) },
            h('span.pg-tile-ico', glyph(page.icon || 'file', 22)),
            h('span.pg-tile-name', page.title),
            h('span.pg-tile-sub', page.blurb || ''))))
      : h('p', 'Nothing in the built-in pages matches that. This browser does ',
          'not reach the network — try ⌘Space to search your documents instead.'),
  );
}
