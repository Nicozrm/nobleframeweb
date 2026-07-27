/* ============================================================================
   Photos

   Shows the generated wallpapers alongside anything image-shaped saved in the
   filesystem (screenshots land here). Grid, single view, arrow-key navigation.
   ========================================================================== */

import { h, fill, on, clamp } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs } from '../core/store.js';
import { glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { WALLPAPERS, wallpaperThumb, setWallpaper } from '../shell/wallpaper.js';
import { contextMenu } from '../shell/menus.js';
import { confirmSheet } from '../shell/dialogs.js';

export function launch(win) {
  const state = { mode: 'grid', index: 0, filter: 'all' };

  const gridEl = h('div.ph-grid.scroll');
  const singleEl = h('div.ph-single.hidden');
  const sidebar = h('aside.sidebar');
  fill(win.bodyEl, sidebar, h('div.ph-main', gridEl, singleEl));

  const backBtn = h('button.tb-btn.hidden', {
    'aria-label': 'Back to grid', onclick: () => showGrid(),
  }, glyph('chevronL', 16));

  fill(win.toolbarEl,
    backBtn,
    h('div.tb-spacer'),
    h('button.tb-btn', { 'aria-label': 'Previous', onclick: () => step(-1) }, glyph('arrowL', 15)),
    h('button.tb-btn', { 'aria-label': 'Next', onclick: () => step(1) }, glyph('arrowR', 15)),
  );

  /* --- library --------------------------------------------------------- */
  function library() {
    const generated = WALLPAPERS.map((wp, i) => ({
      kind: 'wallpaper',
      id: 'wp' + i,
      index: i,
      name: wp.name,
      sub: wp.tone === 'light' ? 'Light' : 'Dark',
      src: wallpaperThumb(i, 640, 400),
    }));

    const saved = fs.walk([])
      .filter((f) => ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(fs.extname(f.name)))
      .map((f) => {
        const body = f.node.body || '';
        return {
          kind: 'file',
          id: f.path.join('/'),
          name: f.name,
          sub: '/' + f.path.slice(0, -1).join('/'),
          path: f.path,
          src: body.startsWith('data:image') ? body : null,
        };
      });

    if (state.filter === 'wallpapers') return generated;
    if (state.filter === 'saved') return saved;
    return [...saved, ...generated];
  }

  function paintSidebar() {
    const item = (label, key, icon, count) => h('button.sb-item' + (state.filter === key ? '.on' : ''), {
      onclick: () => { state.filter = key; paint(); },
    },
      h('span.sb-ico', glyph(icon, 15)),
      h('span.sb-label', label),
      h('span.sb-badge', String(count)),
    );

    const savedCount = fs.walk([]).filter((f) => ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(fs.extname(f.name))).length;
    fill(sidebar,
      h('div.sb-title', 'Library'),
      item('All', 'all', 'image', savedCount + WALLPAPERS.length),
      item('Saved', 'saved', 'download', savedCount),
      item('Wallpapers', 'wallpapers', 'display', WALLPAPERS.length),
    );
  }

  /* --- rendering ------------------------------------------------------- */
  function tile(item, i) {
    return h('figure.ph-tile', {
      onclick: () => { state.index = i; showSingle(); },
      oncontextmenu: (e) => contextMenu(e, itemMenu(item)),
    },
      item.src
        ? h('img', { src: item.src, alt: item.name, loading: 'lazy', draggable: false })
        : h('div.ph-missing', glyph('image', 28)),
      h('figcaption', h('b', item.name), h('span', item.sub)),
    );
  }

  function itemMenu(item) {
    return [
      { label: 'Open', action: () => { state.index = library().indexOf(item); showSingle(); } },
      item.kind === 'wallpaper'
        ? { label: 'Set as Wallpaper', action: () => { setWallpaper(item.index); play('click'); } }
        : null,
      item.kind === 'file' ? '-' : null,
      item.kind === 'file'
        ? { label: 'Show in Files', action: () => bus.emit('open:app', { id: 'files', arg: item.path.slice(0, -1).join('/') }) }
        : null,
      item.kind === 'file'
        ? {
            label: 'Move to Trash',
            action: async () => {
              const ok = await confirmSheet('Move “' + item.name + '” to Trash?', '', { danger: true, confirmLabel: 'Move to Trash', win });
              if (!ok) return;
              if (!fs.exists(['Trash'])) fs.mkdir(['Trash']);
              fs.move(item.path, ['Trash']);
              play('trash');
              paint();
            },
          }
        : null,
    ].filter(Boolean);
  }

  function showGrid() {
    state.mode = 'grid';
    gridEl.classList.remove('hidden');
    singleEl.classList.add('hidden');
    backBtn.classList.add('hidden');
    paint();
  }

  function showSingle() {
    state.mode = 'single';
    gridEl.classList.add('hidden');
    singleEl.classList.remove('hidden');
    backBtn.classList.remove('hidden');
    paint();
  }

  function step(delta) {
    const items = library();
    if (!items.length) return;
    state.index = clamp(state.index + delta, 0, items.length - 1);
    if (state.mode === 'single') paint();
  }

  function paint() {
    paintSidebar();
    const items = library();
    state.index = clamp(state.index, 0, Math.max(0, items.length - 1));

    if (state.mode === 'grid') {
      fill(gridEl, ...(items.length
        ? items.map(tile)
        : [h('div.ph-empty', 'No pictures yet. Press ⌘⇧3 to save a screenshot here.')]));
      win.setTitle('Photos');
    } else {
      const item = items[state.index];
      if (!item) return showGrid();
      fill(singleEl,
        h('div.ph-stage',
          item.src
            ? h('img', { src: item.src, alt: item.name, draggable: false })
            : h('div.ph-missing', glyph('image', 60))),
        h('div.ph-bar',
          h('div', h('b', item.name), h('span.dim', { style: { marginLeft: '8px' } }, item.sub)),
          h('span.spacer'),
          h('span.dim', `${state.index + 1} of ${items.length}`),
          item.kind === 'wallpaper'
            ? h('button.btn', { onclick: () => { setWallpaper(item.index); play('click'); } }, 'Set as wallpaper')
            : null,
        ),
      );
      win.setTitle(item.name);
    }
  }

  on(win.el, 'keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'Escape' && state.mode === 'single') { e.preventDefault(); showGrid(); }
    if (e.key === 'Enter' && state.mode === 'grid') { e.preventDefault(); showSingle(); }
  });

  win.api.setArg = (arg) => {
    const items = library();
    const i = items.findIndex((it) => it.id === fs.toParts(arg).join('/'));
    if (i > -1) { state.index = i; showSingle(); }
  };

  const off = fs.onChange(() => paint());
  const offWall = prefs.on('wallpaper', () => paint());
  paint();
  if (win.arg) win.api.setArg(win.arg);

  return () => { off(); offWall(); };
}

export function menus(win) {
  return [
    {
      label: 'View',
      items: [
        { label: 'Grid', action: () => win?.el.querySelector('.tb-btn')?.click() },
        '-',
        { label: 'Next', key: '→', action: () => win?.toolbarEl.querySelectorAll('.tb-btn')[2]?.click() },
        { label: 'Previous', key: '←', action: () => win?.toolbarEl.querySelectorAll('.tb-btn')[1]?.click() },
      ],
    },
  ];
}
