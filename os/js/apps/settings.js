/* ============================================================================
   Settings

   Every control here writes to the same preference store the shell reads, so
   changes take effect immediately rather than on a save button.
   ========================================================================== */

import { h, fill, on, fmtBytes } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault, ACCENTS, DEFAULTS, isWin } from '../core/store.js';
import { glyph, avatar, appIcon } from '../core/icons.js';
import { play, preview as previewSound } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { WALLPAPERS, setWallpaper, wallpaperThumb } from '../shell/wallpaper.js';
import { wm } from '../shell/windows.js';
import { confirmSheet, promptSheet } from '../shell/dialogs.js';

const PANES = [
  { id: 'appearance', name: 'Appearance', icon: 'sparkle' },
  { id: 'taskbar', name: 'Taskbar', icon: 'window', when: () => isWin() },
  { id: 'desktop', name: 'Desktop & Dock', icon: 'grid', when: () => !isWin() },
  { id: 'sound', name: 'Sound', icon: 'volume' },
  { id: 'display', name: 'Display', icon: 'display' },
  { id: 'spaces', name: 'Spaces', icon: 'layers' },
  { id: 'accessibility', name: 'Accessibility', icon: 'eye' },
  { id: 'account', name: 'Account', icon: 'user' },
  { id: 'storage', name: 'Storage', icon: 'drive' },
  { id: 'network', name: 'Network', icon: 'wifi' },
  { id: 'energy', name: 'Energy', icon: 'zap' },
];

/* ---------------------------------------------------------------------------
   Row helpers — a tiny form vocabulary so every pane looks the same
   -------------------------------------------------------------------------*/
const group = (title, ...rows) => h('section.se-group',
  title ? h('h3.se-group-title', title) : null,
  h('div.se-card', ...rows.filter(Boolean)));

const row = (label, control, hint) => h('div.se-row',
  h('div.se-label', h('span', label), hint ? h('small', hint) : null),
  h('div.se-control', control));

function toggleRow(label, key, hint, onChange) {
  const sw = h('button.switch', {
    role: 'switch',
    'aria-checked': String(!!prefs.get(key)),
    'aria-label': label,
    onclick: () => {
      const v = prefs.toggle(key);
      sw.setAttribute('aria-checked', String(!!v));
      play(v ? 'toggleOn' : 'toggleOff');
      onChange?.(v);
    },
  });
  return row(label, sw, hint);
}

function sliderRow(label, key, { min = 0, max = 100, step = 1, format = (v) => v, onChange } = {}) {
  const out = h('span.se-num', format(prefs.get(key)));
  const input = h('input.slider', {
    type: 'range', min, max, step,
    value: prefs.get(key),
    'aria-label': label,
    style: { '--p': ((prefs.get(key) - min) / (max - min)) * 100 + '%' },
    oninput: (e) => {
      const v = Number(e.target.value);
      e.target.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%');
      prefs.set(key, v);
      out.textContent = format(v);
      onChange?.(v);
    },
  });
  return row(label, h('div.se-slider', input, out));
}

function segRow(label, key, options, onChange) {
  const seg = h('div.seg');
  options.forEach(([value, text]) => {
    const btn = h('button' + (prefs.get(key) === value ? '.on' : ''), {
      onclick: () => {
        prefs.set(key, value);
        seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', options[i][0] === value));
        play('click');
        onChange?.(value);
      },
    }, text);
    seg.appendChild(btn);
  });
  return row(label, seg);
}

/* ---------------------------------------------------------------------------
   Panes
   -------------------------------------------------------------------------*/
const RENDER = {
  appearance() {
    const swatches = h('div.se-accents', ...Object.entries(ACCENTS).map(([key, a]) =>
      h('button.se-swatch' + (prefs.get('accent') === key ? '.on' : ''), {
        style: { background: a.hex },
        title: a.label,
        'aria-label': 'Accent ' + a.label,
        onclick: (e) => {
          prefs.set('accent', key);
          e.currentTarget.parentElement.querySelectorAll('.se-swatch')
            .forEach((n, i) => n.classList.toggle('on', Object.keys(ACCENTS)[i] === key));
          play('click');
        },
      })));

    const walls = h('div.se-walls', ...WALLPAPERS.map((wp, i) =>
      h('button.se-wall' + (Number(prefs.get('wallpaper')) === i ? '.on' : ''), {
        style: { backgroundImage: `url(${wallpaperThumb(i, 240, 150)})` },
        title: wp.name,
        'aria-label': 'Wallpaper ' + wp.name,
        onclick: (e) => {
          setWallpaper(i);
          e.currentTarget.parentElement.querySelectorAll('.se-wall')
            .forEach((n, k) => n.classList.toggle('on', k === i));
          play('click');
        },
      }, h('span', wp.name))));

    return [
      group('Shell',
        segRow('Desktop style', 'shell', [['win11', 'Windows'], ['omega', 'Omega']], () => {
          bus.emit('settings:refresh');
        }),
        h('div.se-note', isWin()
          ? 'A taskbar, Start menu and window chrome in the Windows style — a different skin over the same desktop.'
          : 'The original Omega shell: a menu bar, a dock, and space gestures.'),
        toggleRow('Tint chrome from the wallpaper', 'mica',
          'Windows chrome only. Pulls a little colour from the wallpaper into every window and panel — the Mica material.'),
      ),
      group('Theme',
        segRow('Appearance', 'theme', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']]),
        row('Accent colour', swatches),
      ),
      group('Wallpaper',
        h('div.se-row.se-row-block', walls),
        toggleRow('Animate the wallpaper', 'wallpaperMotion',
          'A slow drifting light. Turning this off also saves a little battery.'),
      ),
      ...(isWin() ? [] : [group('Menu bar',
        toggleRow('24-hour clock', 'clock24'),
        toggleRow('Show seconds', 'clockSeconds'),
        toggleRow('Show the date', 'clockDate'),
        toggleRow('Hide the menu bar automatically', 'menubarAutohide'),
      )]),
    ];
  },

  taskbar() {
    return [
      group('Taskbar',
        segRow('Align icons', 'taskbarAlign', [['center', 'Center'], ['left', 'Left']]),
        sliderRow('Taskbar size', 'taskbarSize', { min: 40, max: 64, format: (v) => v + ' px' }),
        toggleRow('Automatically hide the taskbar', 'taskbarAutohide'),
        toggleRow('Show window titles', 'taskbarLabels',
          'Running apps become wide buttons with their window title next to the icon.'),
      ),
      group('Taskbar items',
        toggleRow('Search', 'taskbarSearch'),
        toggleRow('Task view', 'taskbarTaskView'),
        toggleRow('Widgets', 'taskbarWidgets'),
      ),
      group('Snap',
        toggleRow('Snap layouts', 'snapLayouts',
          'Hover a maximise button, or drag a window to the top of the screen, to pick a layout.'),
        toggleRow('Snap assist', 'snapAssist',
          'After snapping a window, offer to fill the rest of the screen with another one.'),
      ),
      group('Clock',
        toggleRow('24-hour clock', 'clock24'),
        toggleRow('Show seconds', 'clockSeconds'),
        toggleRow('Show the date', 'clockDate'),
      ),
    ];
  },

  desktop() {
    return [
      group('Dock',
        sliderRow('Icon size', 'dockSize', { min: 36, max: 76, format: (v) => v + ' px' }),
        segRow('Position', 'dockEdge', [['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']]),
        toggleRow('Magnification', 'dockMagnify',
          'Tiles grow toward the pointer and push their neighbours aside.'),
        sliderRow('Magnification amount', 'dockMagnifyMax', {
          min: 1.2, max: 2.6, step: 0.05, format: (v) => Number(v).toFixed(2) + '×',
        }),
        toggleRow('Hide the dock automatically', 'dockAutohide'),
      ),
      group('Windows',
        segRow('Minimise using', 'minimizeEffect', [['genie', 'Genie'], ['scale', 'Scale']]),
      ),
      group('Desktop',
        toggleRow('Show desktop icons', 'showDesktopIcons'),
        toggleRow('Hot corners and swipe gestures', 'hotCorners',
          'Bottom-left opens the overview, top-right the notifications, bottom-right shows the desktop.'),
        row('', h('button.btn', { onclick: () => bus.emit('desktop:cleanup') }, 'Tidy desktop icons')),
      ),
    ];
  },

  sound() {
    return [
      group('Interface sound',
        toggleRow('Play interface sounds', 'sound',
          'Every cue is synthesised at runtime — there are no audio files.'),
        sliderRow('Sound volume', 'soundVolume', {
          min: 0, max: 1, step: 0.05,
          format: (v) => Math.round(v * 100) + '%',
          onChange: () => previewSound(),
        }),
        row('', h('button.btn', { onclick: () => previewSound() }, 'Play a test sound')),
      ),
      group('Output',
        sliderRow('Output volume', 'volume', { format: (v) => v + '%' }),
      ),
    ];
  },

  display() {
    return [
      group('Display',
        sliderRow('Brightness', 'brightness', { min: 25, max: 100, format: (v) => v + '%' }),
        row('Resolution', h('span.dim', `${window.innerWidth} × ${window.innerHeight}`)),
        row('Pixel ratio', h('span.dim', String(window.devicePixelRatio || 1))),
        row('', h('button.btn', { onclick: () => bus.emit('display:fullscreen') }, 'Fill the display')),
      ),
      group('Materials',
        toggleRow('Transparency', 'transparency',
          'Turning this off replaces every translucent surface with a solid one. It also removes the most expensive thing the system draws.'),
        toggleRow('Increase contrast', 'contrast'),
      ),
    ];
  },

  spaces() {
    return [
      group('Spaces',
        sliderRow('Number of spaces', 'spaces', { min: 1, max: 6, format: (v) => String(v) }),
        row('Current space', h('span.dim', 'Space ' + (wm.currentSpace() + 1))),
        row('', h('button.btn', { onclick: () => bus.emit('open:overview') }, 'Open the overview')),
      ),
      group('Shortcuts',
        row('Overview', h('span.kbd', 'F3')),
        row('App grid', h('span.kbd', 'F4')),
        row('Switch space', h('span.kbd', '⌃1 … ⌃6')),
        row('', h('button.btn', { onclick: () => bus.emit('open:shortcuts') }, 'Show all shortcuts')),
      ),
    ];
  },

  accessibility() {
    return [
      group('Motion',
        segRow('Animation', 'motion', [['auto', 'Follow system'], ['reduced', 'Reduced'], ['full', 'Always full']],
          () => play('click')),
        h('div.se-note', 'With “Follow system”, the interface honours the reduced-motion setting of your device.'),
      ),
      group('Vision',
        toggleRow('Increase contrast', 'contrast'),
        toggleRow('Reduce transparency', 'transparency'),
      ),
      group('Input',
        toggleRow('Natural scrolling', 'naturalScroll'),
      ),
    ];
  },

  account() {
    const nameField = h('input.field', {
      value: prefs.get('userName'),
      style: { width: '190px' },
      onchange: (e) => prefs.set('userName', e.target.value.trim() || 'Omega User'),
    });

    return [
      group('',
        h('div.se-account',
          h('div.se-avatar', avatar(prefs.get('userName'), 76)),
          h('div', h('div.se-account-name', prefs.get('userName')),
            h('div.dim', { style: { fontSize: 'var(--t-sm)' } }, 'Local account · this browser only')),
        ),
      ),
      group('Details',
        row('Name', nameField),
        row('Passcode', h('div.row',
          h('span.dim', prefs.get('passcode') ? 'Set' : 'None'),
          h('button.btn', {
            onclick: async () => {
              if (prefs.get('passcode')) {
                const ok = await confirmSheet('Remove the passcode?', 'The lock screen will unlock with Return.');
                if (ok) prefs.set('passcode', '');
              } else {
                const v = await promptSheet('Choose a passcode', { placeholder: 'Anything you will remember' });
                if (v) prefs.set('passcode', v);
              }
              bus.emit('settings:refresh');
            },
          }, prefs.get('passcode') ? 'Remove' : 'Set…'),
        ), 'Used only by this system\'s lock screen. It is stored in this browser and protects nothing else.'),
      ),
      group('Session',
        row('', h('div.row',
          h('button.btn', { onclick: () => bus.emit('session:lock') }, 'Lock now'),
          h('button.btn', { onclick: () => bus.emit('session:sleep') }, 'Sleep'),
        )),
      ),
    ];
  },

  storage() {
    const used = vault.usage();
    const docs = fs.walk([]).length;
    const quota = 5 * 1024 * 1024;
    const pct = Math.min(100, (used / quota) * 100);

    return [
      group('Local storage',
        h('div.se-row.se-row-block',
          h('div.se-bar', h('i', { style: { width: pct.toFixed(1) + '%' } })),
          h('div.se-bar-legend',
            h('span', fmtBytes(used) + ' used'),
            h('span.dim', 'of roughly ' + fmtBytes(quota) + ' available'),
          ),
        ),
        row('Documents', h('span.dim', docs + ' file' + (docs === 1 ? '' : 's'))),
        row('Where', h('span.dim', 'This browser, on this device')),
      ),
      group('Reset',
        row('Preferences',
          h('button.btn', {
            onclick: async () => {
              const ok = await confirmSheet('Reset all settings?', 'Your documents are not affected.', { danger: true, confirmLabel: 'Reset' });
              if (ok) { prefs.reset(); bus.emit('settings:refresh'); play('trash'); }
            },
          }, 'Reset settings')),
        row('Documents',
          h('button.btn.danger', {
            onclick: async () => {
              const ok = await confirmSheet('Erase all documents?',
                'Every file in this system will be deleted and the starting set restored. This cannot be undone.',
                { danger: true, confirmLabel: 'Erase' });
              if (ok) { fs.resetDisk(); play('trash'); }
            },
          }, 'Erase documents')),
      ),
    ];
  },

  network() {
    return [
      group('Network',
        toggleRow('Wi-Fi', 'wifi'),
        toggleRow('Bluetooth', 'bluetooth'),
        row('Connection', h('span.dim', navigator.onLine ? 'Online' : 'Offline')),
      ),
      group('',
        h('div.se-note',
          'This system makes no network requests of its own. Once installed it ',
          'runs entirely from the cache on your device — the Wi-Fi switch here ',
          'changes the indicator in the menu bar, nothing more.'),
      ),
    ];
  },

  energy() {
    return [
      group('Energy',
        toggleRow('Animate the wallpaper', 'wallpaperMotion'),
        toggleRow('Transparency', 'transparency', 'Blur is the most expensive effect the system draws.'),
        segRow('Animation', 'motion', [['auto', 'Follow system'], ['reduced', 'Reduced'], ['full', 'Always full']]),
      ),
      group('',
        h('div.se-note',
          'The wallpaper stops rendering when the tab is hidden, and window ',
          'motion runs on the compositor rather than in layout, so an idle ',
          'desktop costs close to nothing.'),
      ),
    ];
  },
};

/* ---------------------------------------------------------------------------
   App
   -------------------------------------------------------------------------*/
/** Panes can hide themselves depending on which shell is running. */
const visiblePanes = () => PANES.filter((p) => !p.when || p.when());

export function launch(win) {
  let pane = visiblePanes().some((p) => p.id === win.arg) ? win.arg : 'appearance';

  const sidebar = h('aside.sidebar');
  const content = h('div.se-content.scroll');
  fill(win.bodyEl, sidebar, content);

  const searchInput = h('input.field', {
    placeholder: 'Search settings',
    style: { width: '170px' },
    oninput: () => paint(),
  });
  fill(win.toolbarEl,
    h('div.tb-spacer'),
    h('div.searchfield', searchInput, h('span.sf-ico', glyph('search', 13))),
  );

  function paintSidebar() {
    const q = searchInput.value.trim().toLowerCase();
    const all = visiblePanes();
    const list = q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all;
    if (!all.some((p) => p.id === pane)) pane = 'appearance';
    fill(sidebar,
      h('div.sb-title', 'System'),
      ...list.map((p) => h('button.sb-item' + (p.id === pane ? '.on' : ''), {
        onclick: () => { pane = p.id; paint(); play('click'); },
      },
        h('span.sb-ico', glyph(p.icon, 15)),
        h('span.sb-label', p.name),
      )),
    );
  }

  function paint() {
    paintSidebar();
    const def = visiblePanes().find((p) => p.id === pane);
    win.setTitle(def ? def.name : 'Settings');
    content.scrollTop = 0;
    fill(content,
      h('h2.se-title', def?.name || 'Settings'),
      ...(RENDER[pane]?.() || [h('div.dim', 'Nothing here yet.')]),
      h('div.se-footer',
        h('span', appIcon('about', 22)),
        h('span.dim', isWin()
          ? 'A Windows-style shell over the same original desktop environment. Not affiliated with Microsoft.'
          : 'Omega OS 1.0 — an original desktop environment. Not affiliated with any operating-system vendor.'),
      ),
    );
  }

  win.api.setArg = (arg) => { if (visiblePanes().some((p) => p.id === arg)) { pane = arg; paint(); } };

  const off = bus.on('settings:refresh', paint);
  const offPrefs = prefs.on('*', ({ key }) => {
    // Repaint only for the settings that change other rows on the same pane.
    if (['theme', 'accent', 'wallpaper', 'spaces', 'passcode', 'shell'].includes(key) || key === null) paint();
  });

  paint();
  return () => { off(); offPrefs(); };
}

export function menus(win) {
  return [
    {
      label: 'View',
      items: () => visiblePanes().map((p) => ({
        label: p.name,
        action: () => win?.api.setArg?.(p.id),
      })),
    },
  ];
}
