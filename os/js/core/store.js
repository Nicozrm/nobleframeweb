/* ============================================================================
   Preferences store

   A flat, observable settings object persisted to localStorage. Writes are
   debounced because sliders fire continuously; reads are synchronous because
   every render path needs them.
   ========================================================================== */

import { emitter } from './dom.js';

const KEY = 'omega.os.prefs.v1';

export const DEFAULTS = {
  shell: 'win11',           // win11 | omega — which chrome the desktop wears
  theme: 'auto',            // auto | light | dark
  accent: 'azur',
  wallpaper: 8,
  wallpaperMotion: true,
  mica: true,               // tint window chrome from the wallpaper (win11)

  /* taskbar (win11 shell) */
  taskbarAlign: 'center',   // center | left
  taskbarSize: 48,
  taskbarAutohide: false,
  taskbarLabels: false,     // show titles beside running-app buttons
  taskbarSearch: true,
  taskbarTaskView: true,
  taskbarWidgets: true,
  snapLayouts: true,
  snapAssist: true,

  dockEdge: 'bottom',       // bottom | left | right
  dockSize: 54,
  dockMagnify: true,
  dockMagnifyMax: 1.9,
  dockAutohide: false,
  minimizeEffect: 'genie',  // genie | scale
  transparency: true,
  contrast: false,
  motion: 'auto',           // auto | reduced | full
  sound: true,
  soundVolume: 0.4,
  clockSeconds: false,
  clock24: true,
  clockDate: true,
  menubarAutohide: false,
  focusMode: false,
  brightness: 100,
  volume: 65,
  wifi: true,
  bluetooth: true,
  userName: 'Omega User',
  passcode: '',             // empty = no passcode required
  hotCorners: true,
  naturalScroll: true,
  showDesktopIcons: true,
  spaces: 2,
  firstRun: true,
  bootAnimation: true,
};

const bus = emitter();

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

const state = read();

let flushTimer = 0;
function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch { /* private mode / quota — the session still works, it just won't persist */ }
  }, 220);
}

export const prefs = {
  get(key) { return state[key]; },
  all() { return { ...state }; },

  set(key, value) {
    if (state[key] === value) return value;
    state[key] = value;
    scheduleFlush();
    bus.emit(key, value);
    bus.emit('*', { key, value });
    return value;
  },

  toggle(key) { return this.set(key, !state[key]); },

  /** Subscribe to one key, or '*' for every change. */
  on(key, fn) { return bus.on(key, fn); },

  reset() {
    Object.assign(state, DEFAULTS);
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    bus.emit('*', { key: null, value: null });
  },
};

/* ---------------------------------------------------------------------------
   Namespaced blob storage for apps (notes bodies, the filesystem, playlists).
   Kept apart from prefs so a settings reset doesn't wipe a user's documents.
   -------------------------------------------------------------------------*/
export const vault = {
  get(ns, fallback = null) {
    try {
      const raw = localStorage.getItem('omega.os.' + ns);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(ns, value) {
    try { localStorage.setItem('omega.os.' + ns, JSON.stringify(value)); return true; }
    catch { return false; }
  },
  remove(ns) {
    try { localStorage.removeItem('omega.os.' + ns); } catch { /* ignore */ }
  },
  /** Rough footprint, shown in Settings → Storage. */
  usage() {
    let bytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith('omega.os.')) bytes += (localStorage.getItem(k) || '').length * 2;
      }
    } catch { /* ignore */ }
    return bytes;
  },
};

/* ---------------------------------------------------------------------------
   Theme + accent application. One function owns the <html> attributes so the
   CSS never has to guess which mode it is in.
   -------------------------------------------------------------------------*/
export const ACCENTS = {
  azur:     { label: 'Azur',     hex: '#3b7df7', rgb: '59, 125, 247',  onDark: '#ffffff' },
  violet:   { label: 'Violet',   hex: '#9a55d8', rgb: '154, 85, 216',  onDark: '#ffffff' },
  rose:     { label: 'Rose',     hex: '#ef4e86', rgb: '239, 78, 134',  onDark: '#ffffff' },
  ember:    { label: 'Ember',    hex: '#e04a3c', rgb: '224, 74, 60',   onDark: '#ffffff' },
  amber:    { label: 'Amber',    hex: '#f0951f', rgb: '240, 149, 31',  onDark: '#1a1a1a' },
  citrine:  { label: 'Citrine',  hex: '#e8bc16', rgb: '232, 188, 22',  onDark: '#1a1a1a' },
  verde:    { label: 'Verde',    hex: '#2fae55', rgb: '47, 174, 85',   onDark: '#ffffff' },
  gold:     { label: 'Gold',     hex: '#c9a84c', rgb: '201, 168, 76',  onDark: '#1a1a1a' },
  graphite: { label: 'Graphite', hex: '#8a8a92', rgb: '138, 138, 146', onDark: '#ffffff' },
};

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

/**
 * Which shell is running. Every module that draws chrome asks this instead of
 * comparing strings, so adding a third shell later touches one line.
 */
export const isWin = () => prefs.get('shell') === 'win11';

export function resolvedTheme() {
  const t = prefs.get('theme');
  if (t === 'light' || t === 'dark') return t;
  return darkQuery.matches ? 'dark' : 'light';
}

export function applyChrome() {
  const root = document.documentElement;
  const theme = resolvedTheme();
  root.dataset.theme = theme;
  root.dataset.shell = isWin() ? 'win11' : 'omega';

  const accent = ACCENTS[prefs.get('accent')] || ACCENTS.azur;
  root.style.setProperty('--accent', accent.hex);
  root.style.setProperty('--accent-rgb', accent.rgb);
  root.style.setProperty('--accent-text', accent.onDark);

  root.dataset.transparency = prefs.get('transparency') ? 'on' : 'off';
  root.dataset.contrast = prefs.get('contrast') ? 'high' : 'normal';
  root.dataset.motion = prefs.get('motion');
  root.dataset.mica = prefs.get('mica') ? 'on' : 'off';
  root.style.setProperty('--dock-tile', prefs.get('dockSize') + 'px');
  root.style.setProperty('--taskbar-h', (prefs.get('taskbarSize') || 48) + 'px');

  // Colour the browser chrome + the PWA status bar to match the desktop.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0d12' : '#e9eef6');
}

// Follow the system when the user hasn't pinned a mode.
darkQuery.addEventListener('change', () => { if (prefs.get('theme') === 'auto') applyChrome(); });
prefs.on('*', ({ key }) => {
  if (['theme', 'accent', 'transparency', 'contrast', 'motion', 'dockSize',
       'shell', 'mica', 'taskbarSize'].includes(key) || key === null) {
    applyChrome();
  }
});
