/* ============================================================================
   DOM + timing helpers
   A very small vocabulary, used everywhere. `h` is the only element factory in
   the system: everything else in this project builds UI by calling it.
   ========================================================================== */

/**
 * Create an element.
 *   h('div.card', { onclick: fn }, 'text', childEl)
 * The tag accepts `tag.class.class#id` shorthand. Attributes starting with
 * `on` bind listeners; everything else is set as an attribute, except for a
 * few special keys handled below.
 */
export function h(tag, attrs, ...kids) {
  const [name, ...classes] = String(tag).split('.');
  let id = null;
  let tagName = name;
  if (tagName.includes('#')) [tagName, id] = tagName.split('#');

  const el = document.createElement(tagName || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (id) el.id = id;

  if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'value' || k === 'checked' || k === 'disabled') {
        el[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : v);
      }
    }
  } else if (attrs != null) {
    kids.unshift(attrs);
  }

  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const kid of kids.flat(4)) {
    if (kid == null || kid === false) continue;
    el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/** Replace all children in one shot. */
export function fill(el, ...kids) {
  el.textContent = '';
  append(el, kids);
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** addEventListener that returns its own unsubscriber. */
export function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const uid = (p = 'id') => p + '-' + Math.random().toString(36).slice(2, 9);

/** Run fn on the next frame, coalescing repeated calls within the same frame. */
export function raf(fn) {
  let pending = 0;
  return (...args) => {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      fn(...args);
    });
  };
}

export function debounce(fn, ms = 150) {
  let t = 0;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/** Wait for an element's running animations to finish (or a timeout). */
export function afterAnim(el, fallback = 500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const t = setTimeout(finish, fallback);
    Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished))
      .then(() => { clearTimeout(t); finish(); });
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Pointer drag helper. Handles capture, prevents text selection, and cleans up
 * on cancel — the three things every hand-rolled drag gets wrong.
 */
export function drag(startEvent, { onMove, onEnd, cursor }) {
  startEvent.preventDefault();
  const startX = startEvent.clientX;
  const startY = startEvent.clientY;
  const prevCursor = document.body.style.cursor;
  if (cursor) document.body.style.cursor = cursor;

  let moved = false;
  const move = (e) => {
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < 2) return;
    moved = true;
    onMove?.(dx, dy, e);
  };
  const end = (e) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    document.body.style.cursor = prevCursor;
    onEnd?.(moved, e);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/* ---- formatting ---------------------------------------------------------- */

export function fmtBytes(n) {
  if (n < 1024) return n + ' bytes';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return (n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + units[i];
}

export function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

export function fmtRelative(ts) {
  const d = Math.floor((Date.now() - ts) / 1000);
  if (d < 60) return 'now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  return Math.floor(d / 86400) + 'd ago';
}

/**
 * Subsequence fuzzy match used by search and the app grid.
 * Returns null for no match, otherwise a score plus the matched indices so the
 * caller can bold them. Consecutive runs and word-boundary hits score higher,
 * which is what makes "ac" rank "Activity" above "Calculator".
 */
export function fuzzy(needle, haystack) {
  const n = needle.toLowerCase();
  const hRaw = haystack;
  const hay = haystack.toLowerCase();
  if (!n) return { score: 0, hits: [] };
  if (n.length > hay.length) return null;

  let score = 0;
  let hi = 0;
  let run = 0;
  const hits = [];

  for (let i = 0; i < n.length; i++) {
    const idx = hay.indexOf(n[i], hi);
    if (idx === -1) return null;
    hits.push(idx);

    if (idx === 0) score += 12;                                    // starts the string
    else if (/[\s\-_/.]/.test(hay[idx - 1])) score += 9;            // starts a word
    else if (hRaw[idx] === hRaw[idx].toUpperCase() && /[a-z]/i.test(hRaw[idx])) score += 6; // camelCase hump

    if (idx === hi && i > 0) { run++; score += 5 + run * 2; }       // consecutive
    else run = 0;

    score -= Math.min(idx - hi, 8) * 0.6;                           // gap penalty
    hi = idx + 1;
  }
  score -= (hay.length - n.length) * 0.12;                          // prefer tight matches
  return { score, hits };
}

/** Render a fuzzy match with <b> around the hit characters. */
export function highlight(text, hits) {
  if (!hits?.length) return document.createTextNode(text);
  const frag = document.createDocumentFragment();
  const set = new Set(hits);
  let buf = '';
  let bold = false;
  const flush = () => {
    if (!buf) return;
    frag.appendChild(bold ? h('b', buf) : document.createTextNode(buf));
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    const isHit = set.has(i);
    if (isHit !== bold) { flush(); bold = isHit; }
    buf += text[i];
  }
  flush();
  return frag;
}

/* ---- tiny event bus ------------------------------------------------------ */
export function emitter() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, payload) {
      map.get(type)?.forEach((fn) => {
        try { fn(payload); } catch (err) { console.error('[bus:' + type + ']', err); }
      });
    },
  };
}
