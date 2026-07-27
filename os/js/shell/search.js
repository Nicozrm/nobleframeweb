/* ============================================================================
   Search  (⌘Space)

   Ranks apps, files, settings and system actions with the same fuzzy scorer,
   and answers arithmetic, unit conversions and colour queries inline before
   any of that. The top hit is pre-selected and Return runs it, so the common
   case is three keys: ⌘Space, "te", Return.
   ========================================================================== */

import { h, fill, fuzzy, highlight, clamp, on, fmtBytes } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, ACCENTS } from '../core/store.js';
import { appIcon, glyph, fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { registry, APP_ORDER } from '../apps/registry.js';
import { fs } from '../core/fs.js';
import { wm } from './windows.js';

let overlay = null;
let input = null;
let resultsEl = null;
let previewEl = null;
let rows = [];
let selected = 0;

/* ---------------------------------------------------------------------------
   Instant answers
   -------------------------------------------------------------------------*/

/** A deliberately small arithmetic evaluator — no eval, no globals reachable. */
function calculate(expr) {
  const src = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.').trim();
  if (!/^[-+*/%^().\d\s]*$/.test(src)) return null;
  if (!/\d/.test(src) || !/[-+*/%^]/.test(src)) return null;

  let i = 0;
  const ws = () => { while (src[i] === ' ') i++; };
  const peek = () => { ws(); return src[i]; };

  function primary() {
    ws();
    if (src[i] === '(') { i++; const v = expression(); ws(); if (src[i] === ')') i++; return v; }
    if (src[i] === '-') { i++; return -primary(); }
    if (src[i] === '+') { i++; return primary(); }
    const start = i;
    while (i < src.length && /[\d.]/.test(src[i])) i++;
    if (start === i) throw new Error('bad');
    return parseFloat(src.slice(start, i));
  }
  function power() {
    let base = primary();
    if (peek() === '^') { i++; base **= power(); }
    return base;
  }
  function term() {
    let v = power();
    for (;;) {
      const op = peek();
      if (op === '*' || op === '/' || op === '%') {
        i++;
        const r = power();
        v = op === '*' ? v * r : op === '/' ? v / r : v % r;
      } else return v;
    }
  }
  function expression() {
    let v = term();
    for (;;) {
      const op = peek();
      if (op === '+' || op === '-') { i++; const r = term(); v = op === '+' ? v + r : v - r; }
      else return v;
    }
  }

  try {
    const value = expression();
    ws();
    if (i < src.length) return null;
    if (!isFinite(value)) return null;
    return { expr: expr.trim(), value: formatNumber(value) };
  } catch { return null; }
}

const formatNumber = (n) =>
  Math.abs(n) >= 1e12 || (Math.abs(n) < 1e-6 && n !== 0)
    ? n.toExponential(6)
    : String(Math.round(n * 1e10) / 1e10);

const UNITS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254, yd: 0.9144, nmi: 1852 },
  mass: { kg: 1, g: 0.001, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.028349523 },
  data: { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 },
  time: { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400, wk: 604800 },
};

function convert(query) {
  const m = query.trim().toLowerCase().match(/^(-?[\d.]+)\s*([a-z°]+)\s*(?:to|in|as|→)\s*([a-z°]+)$/);
  if (!m) return null;
  const [, rawValue, from, to] = m;
  const value = parseFloat(rawValue);
  if (!isFinite(value)) return null;

  // Temperature needs offsets, so it is handled apart from the ratio table.
  const temp = { c: 'c', celsius: 'c', '°c': 'c', f: 'f', fahrenheit: 'f', '°f': 'f', k: 'k', kelvin: 'k' };
  if (temp[from] && temp[to]) {
    const c = temp[from] === 'c' ? value : temp[from] === 'f' ? (value - 32) * 5 / 9 : value - 273.15;
    const out = temp[to] === 'c' ? c : temp[to] === 'f' ? c * 9 / 5 + 32 : c + 273.15;
    return { expr: `${value}°${temp[from].toUpperCase()} → °${temp[to].toUpperCase()}`, value: formatNumber(Math.round(out * 100) / 100) + '°' + temp[to].toUpperCase() };
  }

  for (const table of Object.values(UNITS)) {
    if (table[from] && table[to]) {
      const out = (value * table[from]) / table[to];
      return { expr: `${value} ${from} → ${to}`, value: formatNumber(Math.round(out * 1e6) / 1e6) + ' ' + to };
    }
  }
  return null;
}

function colourAnswer(query) {
  const q = query.trim();
  const hex = q.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!hex) return null;
  let v = hex[1];
  if (v.length === 3) v = v.split('').map((c) => c + c).join('');
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return { expr: '#' + v.toUpperCase(), value: `rgb(${r}, ${g}, ${b})`, swatch: '#' + v };
}

/* ---------------------------------------------------------------------------
   Result sources
   -------------------------------------------------------------------------*/
function systemActions() {
  return [
    { title: 'Overview', kind: 'Action', icon: 'grid', run: () => bus.emit('open:overview') },
    { title: 'App Grid', kind: 'Action', icon: 'layers', run: () => bus.emit('open:grid') },
    { title: 'Control Panel', kind: 'Action', icon: 'sliders', run: () => bus.emit('open:control') },
    { title: 'Notifications', kind: 'Action', icon: 'bell', run: () => bus.emit('open:notifications') },
    { title: 'Lock Screen', kind: 'Action', icon: 'lock', run: () => bus.emit('session:lock') },
    { title: 'Sleep', kind: 'Action', icon: 'moon', run: () => bus.emit('session:sleep') },
    { title: 'Take Screenshot', kind: 'Action', icon: 'camera', run: () => bus.emit('screenshot') },
    { title: 'Tile Windows', kind: 'Action', icon: 'columns', run: () => wm.tileAll() },
    { title: 'Cascade Windows', kind: 'Action', icon: 'layers', run: () => wm.cascade() },
    { title: 'Minimise All Windows', kind: 'Action', icon: 'minimize', run: () => wm.minimizeAll() },
    { title: 'New Space', kind: 'Action', icon: 'plus', run: () => { wm.addSpace(); wm.gotoSpace(wm.spaceCount() - 1); } },
    { title: 'Keyboard Shortcuts', kind: 'Action', icon: 'keyboard', run: () => bus.emit('open:shortcuts') },
    { title: 'Toggle Dark Mode', kind: 'Action', icon: 'moon', run: () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      prefs.set('theme', next);
    } },
    { title: 'Toggle Sound', kind: 'Action', icon: 'volume', run: () => prefs.toggle('sound') },
    { title: 'Next Wallpaper', kind: 'Action', icon: 'image', run: () => bus.emit('wallpaper:next') },
    ...Object.entries(ACCENTS).map(([key, a]) => ({
      title: 'Accent: ' + a.label, kind: 'Appearance', icon: 'sparkle',
      run: () => prefs.set('accent', key),
    })),
  ];
}

function collect(query) {
  const q = query.trim();
  const out = [];

  if (!q) {
    // Empty query: a launcher for the apps you'd most likely want.
    APP_ORDER.slice(0, 8).forEach((id) => {
      const def = registry[id];
      out.push({ group: 'Applications', title: def.name, kind: 'Application', appId: id, run: () => bus.emit('open:app', { id }) });
    });
    return out;
  }

  const scored = [];

  for (const id of APP_ORDER) {
    const def = registry[id];
    const m = fuzzy(q, def.name);
    if (m) scored.push({ group: 'Applications', title: def.name, hits: m.hits, score: m.score + 24, kind: 'Application', appId: id, run: () => bus.emit('open:app', { id }) });
  }

  for (const a of systemActions()) {
    const m = fuzzy(q, a.title);
    if (m) scored.push({ group: a.kind === 'Appearance' ? 'Appearance' : 'Actions', title: a.title, hits: m.hits, score: m.score + 6, kind: a.kind, glyphName: a.icon, run: a.run });
  }

  for (const f of fs.walk([])) {
    const full = f.path.join('/');
    const m = fuzzy(q, f.name) || fuzzy(q, full);
    if (m) {
      scored.push({
        group: 'Documents',
        title: f.name,
        sub: '/' + f.path.slice(0, -1).join('/'),
        hits: fuzzy(q, f.name)?.hits || [],
        score: m.score,
        kind: (fs.extname(f.name) || 'file').toUpperCase(),
        file: f,
        run: () => bus.emit('open:file', { path: f.path }),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  out.push(...scored.slice(0, 24));
  return out;
}

/* ---------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------*/
function rowArt(r) {
  if (r.appId) return appIcon(r.appId, 26);
  if (r.file) return fileIcon(r.file.name, r.file.kind, 26);
  return h('span', { style: { color: 'var(--text-2)', display: 'flex' } }, glyph(r.glyphName || 'sparkle', 20));
}

function render(query) {
  const answer = calculate(query) || convert(query) || colourAnswer(query);
  const list = collect(query);
  rows = list;
  selected = clamp(selected, 0, Math.max(0, list.length - 1));

  const kids = [];
  if (answer) {
    kids.push(h('div.answer-card',
      h('div.ac-expr', answer.expr),
      h('div.ac-val', answer.value),
      answer.swatch ? h('div.ac-swatch', { style: { background: answer.swatch } }) : null,
    ));
  }

  let lastGroup = null;
  list.forEach((r, i) => {
    if (r.group !== lastGroup) {
      lastGroup = r.group;
      kids.push(h('div.search-group', r.group));
    }
    kids.push(h('div.search-row' + (i === selected ? '.sel' : ''), {
      onpointerenter: () => { selected = i; paintSelection(); },
      onclick: () => runRow(i),
    },
      h('span.sr-art', rowArt(r)),
      h('span.sr-main',
        h('span.sr-title', r.hits?.length ? highlight(r.title, r.hits) : r.title),
        r.sub ? h('span.sr-sub', r.sub) : null,
      ),
      h('span.sr-kind', r.kind),
    ));
  });

  if (!list.length && !answer) {
    kids.push(h('div.search-empty', 'No results for “' + query + '”'));
  }

  fill(resultsEl, ...kids);
  paintPreview();
}

function paintSelection() {
  const nodes = resultsEl.querySelectorAll('.search-row');
  nodes.forEach((n, i) => n.classList.toggle('sel', i === selected));
  nodes[selected]?.scrollIntoView({ block: 'nearest' });
  paintPreview();
}

function paintPreview() {
  const r = rows[selected];
  if (!r) { fill(previewEl); return; }

  const meta = [];
  if (r.file) {
    const body = fs.readFile(r.file.path) ?? '';
    meta.push(['Kind', fs.extname(r.file.name).toUpperCase() || 'Document']);
    meta.push(['Size', fmtBytes(body.length * 2)]);
    meta.push(['Where', '/' + r.file.path.slice(0, -1).join('/')]);
    if (r.file.node?.modified) meta.push(['Modified', new Date(r.file.node.modified).toLocaleDateString()]);
  } else if (r.appId) {
    const def = registry[r.appId];
    meta.push(['Kind', 'Application']);
    meta.push(['Windows', String(wm.windowsOf(r.appId).length)]);
    meta.push(['Size', def.size.join(' × ')]);
  } else {
    meta.push(['Kind', r.kind]);
  }

  fill(previewEl,
    h('div.sp-art', r.appId ? appIcon(r.appId, 92) : r.file ? fileIcon(r.file.name, r.file.kind, 92) : glyph(r.glyphName || 'sparkle', 72)),
    h('div.sp-title', r.title),
    h('div.sp-kind', r.kind),
    h('div.sp-meta', ...meta.map(([k, v]) => h('div', h('span', k), h('span', v)))),
  );
}

function runRow(i) {
  const r = rows[i];
  if (!r) return;
  close();
  play('click');
  try { r.run(); } catch (err) { console.error('[search]', err); }
}

/* ---------------------------------------------------------------------------
   Open / close
   -------------------------------------------------------------------------*/
export function isOpen() { return !!overlay; }

export function open(initial = '') {
  if (overlay) { input.select(); return; }

  input = h('input', {
    type: 'text',
    autocomplete: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    placeholder: 'Search apps, files and actions',
    'aria-label': 'Search',
    value: initial,
  });
  resultsEl = h('div.search-results.scroll', { role: 'listbox' });
  previewEl = h('div.search-preview');

  const panel = h('div.search-panel.mat-thick', { onpointerdown: (e) => e.stopPropagation() },
    h('div.search-input', h('span.si-ico', glyph('search', 22)), input),
    h('div.search-split', resultsEl, previewEl),
    h('div.search-foot',
      h('span', h('span.kbd', '↑'), ' ', h('span.kbd', '↓'), ' navigate'),
      h('span', h('span.kbd', '↵'), ' open'),
      h('span', h('span.kbd', 'esc'), ' dismiss'),
      h('span', { style: { marginLeft: 'auto' } }, 'Apps · Documents · Actions'),
    ),
  );

  overlay = h('div#search-overlay', { onpointerdown: () => close() }, panel);
  document.getElementById('screen').appendChild(overlay);
  document.getElementById('screen').dataset.recessed = '1';

  input.addEventListener('input', () => { selected = 0; render(input.value); });
  input.addEventListener('keydown', onKey);
  input.focus();
  render(initial);
}

function onKey(e) {
  switch (e.key) {
    case 'Escape': e.preventDefault(); return close();
    case 'ArrowDown': e.preventDefault(); selected = clamp(selected + 1, 0, rows.length - 1); return paintSelection();
    case 'ArrowUp': e.preventDefault(); selected = clamp(selected - 1, 0, rows.length - 1); return paintSelection();
    case 'Home': if (e.metaKey) { e.preventDefault(); selected = 0; paintSelection(); } return;
    case 'End': if (e.metaKey) { e.preventDefault(); selected = rows.length - 1; paintSelection(); } return;
    case 'Enter': e.preventDefault(); return runRow(selected);
    case 'Tab': {
      // Tab completes to the selected result's name.
      e.preventDefault();
      const r = rows[selected];
      if (r) { input.value = r.title; render(input.value); }
      return;
    }
    default: break;
  }
}

export function close() {
  if (!overlay) return;
  const el = overlay;
  overlay = null;
  el.classList.add('closing');
  document.getElementById('screen').dataset.recessed = '0';
  setTimeout(() => el.remove(), 140);
}

export function toggle() { return overlay ? close() : open(); }

export function initSearch() {
  bus.on('open:search', () => toggle());
}
