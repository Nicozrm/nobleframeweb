/* ============================================================================
   NIMBUS — shared UI primitives

   The context menu, the modal sheets and the file verbs behind them. These are
   used by both the shell and the applications, so they live in neither: having
   apps.js import shell.js while shell.js imports apps.js put `pins` in a
   temporal dead zone at module-evaluation time. This module depends only on
   core, which keeps the graph acyclic.

   Nothing here calls `notify` directly — it emits `toast` on the bus, which
   main.js wires to the notification centre. That is what keeps the dependency
   pointing one way.
   ========================================================================== */

import { h, fill, on, bus, fs, icon, clamp, formatSize, formatDate } from './core.js';
import { play } from './sound.js';

/* ---------------------------------------------------------------------------
   Context menu
   -------------------------------------------------------------------------*/

let menuEl = null;

/**
 * The Windows 11 context menu.
 *
 * Its defining feature is that the common verbs are not menu rows at all —
 * they are a single row of icon buttons across the top (cut, copy, rename,
 * share, delete), with the labelled items below and "Show more options" at the
 * bottom. Callers pass those verbs as `{ row: [...] }` and everything else as
 * ordinary items.
 *
 * @param {MouseEvent} event
 * @param {Array} items  entries, '-' for a separator, or { row: [...] }
 * @param {object} [opts]
 * @param {boolean} [opts.more]  append the "Show more options" row
 */
export function contextMenu(event, items, { more = true } = {}) {
  event.preventDefault();
  event.stopPropagation();
  closeContextMenu();

  // Submenus are opened lazily on hover, and only one at a time.
  let openSub = null;
  const closeSub = () => { openSub?.remove(); openSub = null; };

  const renderItem = (item) => {
    if (item === '-') return h('div.ctx-sep');

    if (item.row) {
      return h('div.ctx-row', { role: 'group' },
        ...item.row.map((verb) =>
          h('button.ctx-verb' + (verb.danger ? '.danger' : ''), {
            type: 'button',
            role: 'menuitem',
            title: verb.label,
            'aria-label': verb.label,
            disabled: !!verb.disabled,
            onclick: () => { closeContextMenu(); verb.action?.(); },
          }, icon(verb.glyph, 17, { weight: 1.5 }))));
    }

    const hasSub = Array.isArray(item.submenu) && item.submenu.length;

    const row = h('button.ctx-item' + (item.danger ? '.danger' : ''), {
      type: 'button',
      role: 'menuitem',
      disabled: !!item.disabled,
      'aria-haspopup': hasSub ? 'menu' : null,
      onclick: () => {
        if (hasSub) return;
        closeContextMenu();
        item.action?.();
      },
      onpointerenter: () => {
        closeSub();
        if (!hasSub || item.disabled) return;
        openSub = h('div.ctx-menu.ctx-sub.acrylic', { role: 'menu' },
          ...item.submenu.map(renderItem));
        document.getElementById('shell').appendChild(openSub);

        // Prefer opening to the right; flip left when there is no room.
        const anchor = row.getBoundingClientRect();
        const box = openSub.getBoundingClientRect();
        const right = anchor.right + box.width + 4 <= window.innerWidth;
        openSub.style.left = Math.round(right ? anchor.right - 2 : anchor.left - box.width + 2) + 'px';
        openSub.style.top = Math.round(clamp(anchor.top - 5, 4, window.innerHeight - box.height - 4)) + 'px';
      },
    },
      item.glyph ? icon(item.glyph, 16) : h('span.ctx-gap'),
      h('span', item.label),
      hasSub ? icon('chevronRight', 13, { weight: 1.8 })
             : item.key ? h('span.ctx-key', item.key) : null,
    );
    return row;
  };

  menuEl = h('div.ctx-menu.acrylic', { role: 'menu' },
    ...items.map(renderItem),
    more ? h('div.ctx-sep') : null,
    more ? h('button.ctx-item.ctx-more', {
      type: 'button',
      role: 'menuitem',
      onclick: () => {
        closeContextMenu();
        bus.emit('toast', {
          title: 'That is as far as it goes',
          body: 'Nimbus has no legacy shell behind this menu — everything it can do is already on it.',
          app: 'settings',
        });
      },
    }, h('span.ctx-gap'), h('span', 'Show more options'), h('span.ctx-key', 'Shift+F10')) : null,
  );

  // Closing a submenu when the pointer moves back to a plain row keeps only
  // one branch open, which is what a real menu does.
  on(menuEl, 'pointerleave', closeSub);

  const shell = document.getElementById('shell');
  shell.appendChild(menuEl);

  // Flip the menu back inside the viewport rather than letting it hang off.
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.round(clamp(event.clientX, 4, window.innerWidth - r.width - 4)) + 'px';
  menuEl.style.top = Math.round(clamp(event.clientY, 4, window.innerHeight - r.height - 4)) + 'px';

  play('tap');
  menuEl.querySelector('.ctx-verb:not([disabled]), .ctx-item:not([disabled])')?.focus();
}

export function closeContextMenu() {
  document.querySelectorAll('.ctx-menu').forEach((m) => m.remove());
  menuEl = null;
}

/* ---------------------------------------------------------------------------
   File actions shared by the desktop and Explorer context menus
   -------------------------------------------------------------------------*/

/** A cut/copy holding area. Cut is only committed when a paste lands. */
export const clipboard = { item: null, cut: false };

export function setClipboard(item, cut) {
  clipboard.item = item;
  clipboard.cut = cut;
  bus.emit('clipboard:change');
}

export function pasteInto(dirPath) {
  const { item, cut } = clipboard;
  if (!item) return false;

  const name = fs.uniqueName(dirPath, item.name);
  const target = fs.join([...fs.parts(dirPath), name]);

  if (item.kind === 'dir') {
    // Copying a tree means walking it; the file system has no deep copy.
    const copyTree = (from, to) => {
      fs.mkdir(to);
      for (const child of fs.list(from)) {
        const dest = fs.join([...fs.parts(to), child.name]);
        if (child.kind === 'dir') copyTree(child.path, dest);
        else fs.write(dest, fs.read(child.path) ?? '');
      }
    };
    copyTree(item.path, target);
  } else {
    fs.write(target, fs.read(item.path) ?? '');
  }

  if (cut) {
    fs.remove(item.path);
    clipboard.item = null;
  }
  return true;
}

/** Rename in place, using the system's own prompt rather than the browser's. */
export function renameItem(item, after) {
  promptSheet({
    title: 'Rename',
    label: 'New name',
    value: item.name,
    confirm: 'Rename',
    onConfirm: (next) => {
      const trimmed = next.trim();
      if (!trimmed || trimmed === item.name) return;
      if (!fs.rename(item.path, trimmed)) {
        bus.emit('toast', { title: 'Could not rename', body: `“${trimmed}” already exists here.`, app: 'explorer' });
        play('error');
        return;
      }
      after?.();
    },
  });
}

export function shareItem(item) {
  bus.emit('toast', {
    title: 'Nothing to share with',
    body: `Nimbus has no network, so “${item.name}” can only be opened on this device.`,
    app: 'explorer',
  });
}

export function showProperties(item) {
  const lines = [
    ['Type', item.kind === 'dir' ? 'File folder' : (fs.extname(item.name).toUpperCase() || 'File') + ' file'],
    ['Location', '/' + (fs.dirname(item.path) || 'This PC')],
    ['Size', item.kind === 'dir' ? `${fs.list(item.path).length} items` : formatSize(item.size)],
    ['Modified', formatDate(item.modified)],
  ];

  sheet({
    title: item.name,
    body: h('div.prop-list', ...lines.map(([k, v]) =>
      h('div.prop-row', h('span', k), h('b', v)))),
    actions: [{ label: 'Close', primary: true }],
  });
}

/* ---------------------------------------------------------------------------
   Modal sheets

   `window.prompt` and `window.confirm` are the two fastest ways to break the
   illusion — they are chrome from a different operating system. These are the
   system's own, and they trap focus properly.
   -------------------------------------------------------------------------*/

export function sheet({ title, body, actions = [] }) {
  const scrim = h('div.sheet-scrim');
  let done = null;

  const close = () => {
    scrim.classList.add('out');
    setTimeout(() => scrim.remove(), 160);
    document.removeEventListener('keydown', onKey);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter' && done) { e.preventDefault(); done(); }
  };

  const panel = h('div.sheet.acrylic', {
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': title,
    onpointerdown: (e) => e.stopPropagation(),
  },
    h('h2.sheet-title', title),
    h('div.sheet-body', body),
    h('div.sheet-actions', ...actions.map((a) =>
      h('button.btn' + (a.primary ? '.accent' : ''), {
        type: 'button',
        onclick: () => { close(); a.action?.(); },
      }, a.label))),
  );

  scrim.appendChild(panel);
  on(scrim, 'pointerdown', close);
  document.getElementById('shell').appendChild(scrim);
  document.addEventListener('keydown', onKey);

  const primary = panel.querySelector('.btn.accent');
  if (primary) done = () => primary.click();
  setTimeout(() => (panel.querySelector('input') || primary || panel).focus(), 60);

  return close;
}

/** A sheet with a single text field. */
export function promptSheet({ title, label, value = '', confirm = 'OK', onConfirm }) {
  const input = h('input.text-field', {
    type: 'text', value, 'aria-label': label, spellcheck: false,
  });

  const close = sheet({
    title,
    body: h('label.field', h('span', label), input),
    actions: [
      { label: 'Cancel' },
      { label: confirm, primary: true, action: () => onConfirm?.(input.value) },
    ],
  });

  setTimeout(() => { input.focus(); input.select(); }, 70);
  return close;
}
