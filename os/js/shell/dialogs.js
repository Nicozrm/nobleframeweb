/* ============================================================================
   Transient system surfaces: Quick Look, the shortcut sheet, Force Quit and
   the modal alert/confirm/prompt used by apps.
   ========================================================================== */

import { h, fill, on } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { glyph, appIcon, fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { wm } from './windows.js';
import { registry } from '../apps/registry.js';

/* ---------------------------------------------------------------------------
   QUICK LOOK — press Space on a selection to peek without launching an app
   -------------------------------------------------------------------------*/
let ql = null;

export function quickLook(path) {
  if (ql) return closeQuickLook();
  const parts = fs.toParts(path);
  const name = parts[parts.length - 1];
  const node = fs.resolve(parts);
  if (!node) return;

  let body;
  if (node.kind === 'dir') {
    const items = fs.list(parts);
    body = h('div.ql-body',
      h('div', { style: { color: 'var(--text-2)', marginBottom: '12px' } },
        items.length + (items.length === 1 ? ' item' : ' items')),
      ...items.slice(0, 60).map((it) => h('div.row', { style: { padding: '5px 0' } },
        h('span', { style: { display: 'flex' } }, fileIcon(it.name, it.kind, 20)),
        h('span', it.name))),
    );
  } else if (fs.isText(name)) {
    body = h('div.ql-body.scroll', h('pre.selectable', fs.readFile(parts) ?? ''));
  } else {
    body = h('div.ql-body', { style: { display: 'grid', placeItems: 'center' } },
      h('div', { style: { textAlign: 'center' } },
        fileIcon(name, 'file', 120),
        h('div', { style: { marginTop: '14px', color: 'var(--text-2)' } }, 'No preview available')));
  }

  const panel = h('div.ql-panel', { onpointerdown: (e) => e.stopPropagation() },
    h('div.ql-bar',
      h('button.tb-btn', { 'aria-label': 'Close preview', onclick: () => closeQuickLook() }, glyph('x', 14)),
      h('span.ql-name', name),
      h('span.spacer'),
      node.kind === 'file'
        ? h('button.btn', { onclick: () => { closeQuickLook(); bus.emit('open:file', { path: parts }); } }, 'Open')
        : null,
    ),
    body,
  );

  ql = h('div#quicklook', { onpointerdown: () => closeQuickLook() }, panel);
  document.getElementById('screen').appendChild(ql);
  play('open');
  ql._off = on(window, 'keydown', (e) => {
    if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); closeQuickLook(); }
  }, true);
}

export function closeQuickLook() {
  if (!ql) return;
  const el = ql;
  el._off?.();
  ql = null;
  el.classList.add('closing');
  setTimeout(() => el.remove(), 160);
}

export const quickLookOpen = () => !!ql;

/* ---------------------------------------------------------------------------
   MODAL ALERTS
   Rendered as a sheet attached to a window when one is given, or centred on
   the screen when it is a system-level question.
   -------------------------------------------------------------------------*/
export function alertSheet({
  title,
  body = '',
  icon = 'info',
  app = null,
  actions = [{ label: 'OK', primary: true }],
  win = null,
  input = null,
} = {}) {
  return new Promise((resolve) => {
    const host = win?.el || document.getElementById('screen');

    let field = null;
    if (input) {
      field = h('input.field', {
        value: input.value || '',
        placeholder: input.placeholder || '',
        style: { marginBottom: '14px' },
      });
    }

    const scrim = h('div.sheet-scrim', {
      onpointerdown: (e) => { if (e.target === scrim && actions.some((a) => a.cancel)) done(null); },
    });

    const done = (value) => {
      scrim.remove();
      resolve(value);
    };

    const sheet = h('div.sheet',
      h('div.sh-icon', app ? appIcon(app, 52) : glyph(icon, 46)),
      h('div.sh-title', title),
      body ? h('div.sh-body', body) : null,
      field,
      h('div.sh-actions', ...actions.map((a) =>
        h('button.btn' + (a.primary ? '.primary' : '') + (a.danger ? '.danger' : ''), {
          onclick: () => done(field && !a.cancel ? field.value : (a.value ?? a.label)),
        }, a.label))),
    );

    scrim.appendChild(sheet);
    host.appendChild(scrim);
    play('notify');

    setTimeout(() => (field || sheet.querySelector('.btn.primary'))?.focus(), 60);

    const off = on(window, 'keydown', (e) => {
      if (!scrim.isConnected) { off(); return; }
      if (e.key === 'Escape') {
        e.preventDefault();
        const cancel = actions.find((a) => a.cancel);
        if (cancel) { off(); done(null); }
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const primary = actions.find((a) => a.primary);
        if (primary) { off(); done(field ? field.value : (primary.value ?? primary.label)); }
      }
    }, true);
  });
}

export const confirmSheet = (title, body, { danger = false, confirmLabel = 'OK', win = null } = {}) =>
  alertSheet({
    title, body, win, icon: danger ? 'info' : 'info',
    actions: [
      { label: confirmLabel, primary: !danger, danger, value: true },
      { label: 'Cancel', cancel: true, value: null },
    ],
  }).then((v) => v === true || v === confirmLabel);

export const promptSheet = (title, { value = '', placeholder = '', win = null } = {}) =>
  alertSheet({
    title, win, input: { value, placeholder },
    actions: [{ label: 'OK', primary: true }, { label: 'Cancel', cancel: true, value: null }],
  });

/* ---------------------------------------------------------------------------
   FORCE QUIT
   -------------------------------------------------------------------------*/
export async function forceQuit() {
  const running = Array.from(new Set(wm.allWindows().map((w) => w.appId)));
  if (!running.length) {
    return alertSheet({ title: 'Nothing to quit', body: 'No applications are running.', icon: 'info' });
  }

  let selected = running[0];
  const list = h('div.col', { style: { gap: '2px', margin: '4px 0 16px', textAlign: 'left' } });

  const paint = () => fill(list, ...running.map((id) => h('button.sb-item' + (id === selected ? '.on' : ''), {
    onclick: () => { selected = id; paint(); },
  },
    h('span.sb-ico', appIcon(id, 16)),
    h('span.sb-label', registry[id]?.name || id),
    h('span.sb-badge', wm.windowsOf(id).length + ' window' + (wm.windowsOf(id).length === 1 ? '' : 's')),
  )));
  paint();

  const scrim = h('div.sheet-scrim', { style: { alignItems: 'center' } });
  const done = () => scrim.remove();
  const panel = h('div.sheet', {
    style: { borderRadius: 'var(--r-panel)', width: 'min(360px, 86%)', textAlign: 'left' },
  },
    h('div.sh-title', { style: { textAlign: 'center' } }, 'Force Quit Applications'),
    h('div.sh-body', { style: { textAlign: 'center' } },
      'If an app is not responding, select it and force quit.'),
    list,
    h('div.sh-actions',
      h('button.btn.danger', {
        onclick: () => { wm.closeApp(selected); done(); play('close'); },
      }, 'Force Quit'),
      h('button.btn', { onclick: done }, 'Cancel'),
    ),
  );
  scrim.appendChild(panel);
  document.getElementById('screen').appendChild(scrim);
  on(window, 'keydown', (e) => { if (e.key === 'Escape' && scrim.isConnected) done(); }, true);
  return null;
}

/* ---------------------------------------------------------------------------
   SHORTCUT SHEET  (⌘/)
   -------------------------------------------------------------------------*/
const SHORTCUTS = [
  ['System', [
    ['⌘Space', 'Search'],
    ['⌘Tab / ⇧⌘Tab', 'Switch app'],
    ['⌘`', 'Cycle windows of the app'],
    ['F3 or ⌃↑', 'Overview'],
    ['F4', 'App grid'],
    ['⌃1 … ⌃6', 'Go to space'],
    ['⌃← / ⌃→', 'Previous / next space'],
    ['⌘,', 'Settings'],
    ['⌘/', 'This sheet'],
    ['⌥⌘⎋', 'Force quit'],
    ['⌃⌘Q', 'Lock screen'],
    ['⌘⇧3', 'Screenshot'],
  ]],
  ['Windows', [
    ['⌘W', 'Close window'],
    ['⌘Q', 'Quit app'],
    ['⌘M', 'Minimise'],
    ['⌘H', 'Hide app'],
    ['⌃⌘F', 'Full screen'],
    ['Drag to edge', 'Tile left / right / maximise'],
    ['Drag to corner', 'Quarter tile'],
    ['Double-click title', 'Zoom'],
    ['⌥ + resize', 'Resize about the centre'],
  ]],
  ['Files', [
    ['Space', 'Quick Look'],
    ['↵', 'Rename'],
    ['⌘↓', 'Open'],
    ['⌘↑', 'Enclosing folder'],
    ['⌘⌫', 'Move to Trash'],
    ['⇧⌘N', 'New folder'],
    ['⌥ + drag', 'Copy instead of move'],
  ]],
];

let shortcutsEl = null;

export function showShortcuts() {
  if (shortcutsEl) return hideShortcuts();

  const columns = SHORTCUTS.map(([group, rows]) => h('div',
    h('div.wg-title', group),
    ...rows.map(([keys, label]) => h('div.row', { style: { padding: '4px 0', gap: '10px' } },
      h('span.kbd', { style: { minWidth: '76px', justifyContent: 'flex-start', padding: '0 7px' } }, keys),
      h('span', { style: { fontSize: 'var(--t-sm)', color: 'var(--text-2)' } }, label),
    )),
  ));

  const panel = h('div.sheet', {
    style: {
      borderRadius: 'var(--r-panel)', width: 'min(760px, 92%)', textAlign: 'left',
      maxHeight: '80vh', overflow: 'auto',
    },
    onpointerdown: (e) => e.stopPropagation(),
  },
    h('div.sh-title', { style: { textAlign: 'center', marginBottom: '14px' } }, 'Keyboard Shortcuts'),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '22px' } }, ...columns),
    h('div.sh-actions', { style: { marginTop: '18px' } },
      h('button.btn.primary', { onclick: () => hideShortcuts() }, 'Done')),
  );

  shortcutsEl = h('div.sheet-scrim', { style: { alignItems: 'center' }, onpointerdown: () => hideShortcuts() }, panel);
  document.getElementById('screen').appendChild(shortcutsEl);
  shortcutsEl._off = on(window, 'keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); hideShortcuts(); }
  }, true);
}

export function hideShortcuts() {
  shortcutsEl?._off?.();
  shortcutsEl?.remove();
  shortcutsEl = null;
}

export function initDialogs() {
  bus.on('open:shortcuts', showShortcuts);
  bus.on('open:forcequit', forceQuit);
  bus.on('quicklook', ({ path }) => quickLook(path));
}
