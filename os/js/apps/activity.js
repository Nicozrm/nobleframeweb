/* ============================================================================
   Activity — what the system is actually doing

   Frame timing is measured, not invented: a rAF loop records real frame
   intervals and the graph plots them. If the desktop stutters, this shows it.
   ========================================================================== */

import { h, fill, fmtBytes } from '../core/dom.js';
import { prefs, vault } from '../core/store.js';
import { glyph, appIcon } from '../core/icons.js';
import { fs } from '../core/fs.js';
import { wm } from '../shell/windows.js';
import { registry } from './registry.js';

const HISTORY = 120;

export function launch(win) {
  const frames = new Array(HISTORY).fill(16.7);
  let last = performance.now();
  let raf = 0;
  let alive = true;

  const canvas = h('canvas.ac-graph', { width: 600, height: 120 });
  const fpsEl = h('div.ac-stat-value');
  const frameEl = h('div.ac-stat-value');
  const memEl = h('div.ac-stat-value');
  const winEl = h('div.ac-stat-value');
  const table = h('div.ac-table');
  const systemEl = h('div.ac-system');

  const stat = (label, valueEl, hint) => h('div.ac-stat',
    h('div.ac-stat-label', label), valueEl, hint ? h('div.ac-stat-hint', hint) : null);

  fill(win.bodyEl, h('div.ac-root.scroll',
    h('div.ac-stats',
      stat('Frames per second', fpsEl, 'measured'),
      stat('Frame time', frameEl, '16.7 ms is 60 fps'),
      stat('Heap in use', memEl, 'where the browser reports it'),
      stat('Open windows', winEl),
    ),
    h('section.ac-panel',
      h('h3', 'Frame timing'),
      canvas,
      h('div.ac-legend',
        h('span', h('i', { style: { background: 'rgb(var(--accent-rgb))' } }), 'frame interval'),
        h('span', h('i', { style: { background: 'var(--text-3)' } }), '16.7 ms budget'),
      ),
    ),
    h('section.ac-panel', h('h3', 'Processes'), table),
    h('section.ac-panel', h('h3', 'System'), systemEl),
  ));

  /* --- graph ----------------------------------------------------------- */
  function drawGraph() {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 600;
    const hgt = 120;
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = hgt * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);

    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue('--accent').trim() || '#3b7df7';
    const maxMs = 50;
    const y = (ms) => hgt - Math.min(ms, maxMs) / maxMs * hgt;

    // The 60 fps budget line.
    ctx.strokeStyle = style.getPropertyValue('--text-4').trim() || 'rgba(128,128,128,.3)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y(16.7));
    ctx.lineTo(w, y(16.7));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    frames.forEach((ms, i) => {
      const x = (i / (HISTORY - 1)) * w;
      i === 0 ? ctx.moveTo(x, y(ms)) : ctx.lineTo(x, y(ms));
    });
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.lineTo(w, hgt);
    ctx.lineTo(0, hgt);
    ctx.closePath();
    ctx.fillStyle = accent + '22';
    ctx.fill();
  }

  /* --- processes ------------------------------------------------------- */
  function paintTable() {
    const byApp = new Map();
    wm.allWindows().forEach((window_) => {
      const entry = byApp.get(window_.appId) || { count: 0, minimised: 0 };
      entry.count++;
      if (window_.state === 'min') entry.minimised++;
      byApp.set(window_.appId, entry);
    });

    fill(table,
      h('div.ac-tr.ac-th', h('span', 'Application'), h('span', 'Windows'), h('span', 'State'), h('span', '')),
      ...(byApp.size
        ? Array.from(byApp.entries()).map(([id, info]) => h('div.ac-tr',
            h('span.ac-app', appIcon(id, 18), registry[id]?.name || id),
            h('span', String(info.count)),
            h('span.dim', info.minimised ? info.minimised + ' minimised' : 'active'),
            h('span', h('button.btn', { onclick: () => wm.closeApp(id) }, 'Quit')),
          ))
        : [h('div.ac-tr', h('span.dim', 'Nothing running'))]),
    );
  }

  function paintSystem() {
    const rows = [
      ['System', 'Omega OS 1.0'],
      ['Renderer', navigator.userAgentData?.brands?.map((b) => b.brand).join(', ') || navigator.vendor || 'Browser'],
      ['Platform', navigator.platform || '—'],
      ['Logical cores', String(navigator.hardwareConcurrency || '—')],
      ['Viewport', `${window.innerWidth} × ${window.innerHeight} @ ${window.devicePixelRatio || 1}×`],
      ['Colour scheme', document.documentElement.dataset.theme],
      ['Spaces', String(wm.spaceCount())],
      ['Documents', String(fs.walk([]).length)],
      ['Local storage', fmtBytes(vault.usage())],
      ['Transparency', prefs.get('transparency') ? 'On' : 'Off'],
      ['Animation', prefs.get('motion')],
      ['Service worker', 'serviceWorker' in navigator ? 'Available' : 'Unavailable'],
      ['Connection', navigator.onLine ? 'Online' : 'Offline'],
    ];
    fill(systemEl, ...rows.map(([k, v]) => h('div.ac-kv', h('span', k), h('span.dim', v))));
  }

  /* --- loop ------------------------------------------------------------ */
  function tick(now) {
    if (!alive) return;
    raf = requestAnimationFrame(tick);
    const delta = now - last;
    last = now;
    if (delta > 0 && delta < 500) {
      frames.push(delta);
      frames.shift();
    }
  }
  raf = requestAnimationFrame(tick);

  const refresh = setInterval(() => {
    if (!alive) return;
    const recent = frames.slice(-30);
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    fpsEl.textContent = String(Math.round(1000 / avg));
    frameEl.textContent = avg.toFixed(1) + ' ms';
    memEl.textContent = performance.memory
      ? fmtBytes(performance.memory.usedJSHeapSize)
      : 'not reported';
    winEl.textContent = String(wm.allWindows().length);
    drawGraph();
    paintTable();
    paintSystem();
  }, 500);

  win.api.onResize = () => drawGraph();

  drawGraph();
  paintTable();
  paintSystem();

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    clearInterval(refresh);
  };
}

export function menus() {
  return [
    {
      label: 'View',
      items: [
        { label: 'All Processes', checked: true, disabled: true },
      ],
    },
  ];
}
