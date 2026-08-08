/* ============================================================================
   Icon system — all artwork original to this project.

   Two families:
     glyph(name)      line symbols for menus, toolbars and the status bar
     appIcon(id)      the coloured tiles used in the dock, grid and desktop

   App tiles are drawn on a superellipse rather than a rounded rectangle. A
   rounded rect has a visible curvature discontinuity where the arc meets the
   straight edge; a superellipse doesn't, which is why tiles drawn this way
   read as "designed" rather than "CSS'd". The exponent below is ours.
   ========================================================================== */

const NS = 'http://www.w3.org/2000/svg';

/* ---------------------------------------------------------------------------
   Superellipse |x|^n + |y|^n = 1, sampled and emitted as a smooth path.
   -------------------------------------------------------------------------*/
function superellipsePath(size = 100, n = 4.6, steps = 96) {
  const r = size / 2;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = Math.sign(c) * Math.abs(c) ** (2 / n) * r + r;
    const y = Math.sign(s) * Math.abs(s) ** (2 / n) * r + r;
    pts.push([x, y]);
  }
  // Centripetal-ish smoothing: emit quadratics through midpoints.
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [cx, cy] = pts[i];
    const mx = (cx + pts[i + 1][0]) / 2;
    const my = (cy + pts[i + 1][1]) / 2;
    d += `Q${cx.toFixed(2)},${cy.toFixed(2)} ${mx.toFixed(2)},${my.toFixed(2)}`;
  }
  return d + 'Z';
}

export const SQUIRCLE = superellipsePath(100);

/* ---------------------------------------------------------------------------
   LINE GLYPHS
   24×24 grid, 1.7 stroke, round joins. Keys are stable — apps reference them
   by name, so renaming one is a breaking change.
   -------------------------------------------------------------------------*/
const G = {
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.8 15.8 20 20',
  x: 'M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.6 9.8 17.4 19 6.9',
  chevronR: 'M9.5 5 16.5 12 9.5 19',
  chevronL: 'M14.5 5 7.5 12 14.5 19',
  chevronU: 'M5 14.5 12 7.5 19 14.5',
  chevronD: 'M5 9.5 12 16.5 19 9.5',
  arrowL: 'M19 12H5M11 6 5 12l6 6',
  arrowR: 'M5 12h14M13 6l6 6-6 6',
  arrowU: 'M12 19V5M6 11l6-6 6 6',
  arrowD: 'M12 5v14M6 13l6 6 6-6',
  wifi: 'M2.6 9.1a15 15 0 0 1 18.8 0M5.9 12.6a10 10 0 0 1 12.2 0M9.2 16a5 5 0 0 1 5.6 0M12 19.4h.01',
  battery: 'M2.5 8.2h14.2a1.8 1.8 0 0 1 1.8 1.8v4a1.8 1.8 0 0 1-1.8 1.8H2.5A1.8 1.8 0 0 1 .7 14v-4a1.8 1.8 0 0 1 1.8-1.8ZM20.4 10.6v2.8',
  bluetooth: 'M7 8.2 17 15.8 12 19V5l5 3.2L7 15.8',
  moon: 'M20 14.2A8.4 8.4 0 0 1 9.8 4 8.6 8.6 0 1 0 20 14.2Z',
  sun: 'M12 7.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2M12 1.8v2.4M12 19.8v2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M1.8 12h2.4M19.8 12h2.4M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7',
  volume: 'M11 5.5 6.5 9.2H3.2v5.6h3.3L11 18.5ZM14.6 9.4a3.6 3.6 0 0 1 0 5.2M17.6 6.8a7.6 7.6 0 0 1 0 10.4',
  volumeLow: 'M11 5.5 6.5 9.2H3.2v5.6h3.3L11 18.5ZM14.6 9.4a3.6 3.6 0 0 1 0 5.2',
  volumeOff: 'M11 5.5 6.5 9.2H3.2v5.6h3.3L11 18.5ZM15.4 9.6l5.2 4.8M20.6 9.6l-5.2 4.8',
  folder: 'M3 7.4a2 2 0 0 1 2-2h3.6l2 2.4H19a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  file: 'M13.4 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.6ZM13.4 3v5.6H19',
  terminal: 'M5 7.5 9.5 12 5 16.5M12.5 16.8H19',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3.2 12h17.6M12 3c2.3 2.4 3.5 5.6 3.5 9s-1.2 6.6-3.5 9c-2.3-2.4-3.5-5.6-3.5-9S9.7 5.4 12 3Z',
  music: 'M9 18.2V6.4l10-2v11.4M9 18.2a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0ZM19 15.8a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0Z',
  gear: 'M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4M19.1 14.4a1.6 1.6 0 0 0 .3 1.8l.1.1a1.9 1.9 0 1 1-2.7 2.7l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.2a1.9 1.9 0 1 1-3.8 0v-.1a1.6 1.6 0 0 0-2.8-1.1l-.1.1a1.9 1.9 0 1 1-2.7-2.7l.1-.1a1.6 1.6 0 0 0-1.1-2.7h-.2a1.9 1.9 0 1 1 0-3.8h.1a1.6 1.6 0 0 0 1.1-2.8l-.1-.1a1.9 1.9 0 1 1 2.7-2.7l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5v-.2a1.9 1.9 0 1 1 3.8 0v.1a1.6 1.6 0 0 0 2.8 1.1l.1-.1a1.9 1.9 0 1 1 2.7 2.7l-.1.1a1.6 1.6 0 0 0 1.1 2.8h.2a1.9 1.9 0 1 1 0 3.8h-.1a1.6 1.6 0 0 0-1.5 1Z',
  calc: 'M6.4 2.6h11.2a1.8 1.8 0 0 1 1.8 1.8v15.2a1.8 1.8 0 0 1-1.8 1.8H6.4a1.8 1.8 0 0 1-1.8-1.8V4.4a1.8 1.8 0 0 1 1.8-1.8ZM8 6.6h8M8 11h.01M12 11h.01M16 11h.01M8 14.6h.01M12 14.6h.01M16 14.6h.01M8 18.2h.01M12 18.2h.01M16 18.2h.01',
  pulse: 'M2.5 12h4l2.5-7 4 14 2.5-7h6',
  mail: 'M3 6.6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10.8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3.4 7 12 12.8 20.6 7',
  calendar: 'M4.5 6.6a1.8 1.8 0 0 1 1.8-1.8h11.4a1.8 1.8 0 0 1 1.8 1.8v12a1.8 1.8 0 0 1-1.8 1.8H6.3a1.8 1.8 0 0 1-1.8-1.8ZM8.4 2.8v3.8M15.6 2.8v3.8M4.5 10.4h15',
  image: 'M4 5.4a1.8 1.8 0 0 1 1.8-1.8h12.4A1.8 1.8 0 0 1 20 5.4v13.2a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18.6ZM8.6 10.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2M4 16.4l4.6-4.2 5 4.6M13.4 15.4l2.8-2.4L20 16',
  trash: 'M3.8 6.4h16.4M8.6 6.4V4.6a1.6 1.6 0 0 1 1.6-1.6h3.6a1.6 1.6 0 0 1 1.6 1.6v1.8M6 6.4l.9 13a1.8 1.8 0 0 0 1.8 1.6h6.6a1.8 1.8 0 0 0 1.8-1.6l.9-13M10 10.6v6.4M14 10.6v6.4',
  lock: 'M6.4 10.4h11.2a1.6 1.6 0 0 1 1.6 1.6v7.2a1.6 1.6 0 0 1-1.6 1.6H6.4a1.6 1.6 0 0 1-1.6-1.6V12a1.6 1.6 0 0 1 1.6-1.6ZM8 10.4V7.2a4 4 0 0 1 8 0v3.2',
  power: 'M12 3.4v8.8M17.4 6.2a7.6 7.6 0 1 1-10.8 0',
  refresh: 'M20.2 5.4v5.2H15M3.8 18.6v-5.2H9M5.5 10.2a7 7 0 0 1 11.6-2.6l3.1 3M18.5 13.8a7 7 0 0 1-11.6 2.6l-3.1-3',
  play: 'M7.4 4.6 19 12 7.4 19.4Z',
  pause: 'M8.6 4.8h2.8v14.4H8.6zM12.6 4.8h2.8v14.4h-2.8z',
  stop: 'M6.5 6.5h11v11h-11z',
  next: 'M5.6 5.2 15 12l-9.4 6.8ZM17.4 5v14',
  prev: 'M18.4 5.2 9 12l9.4 6.8ZM6.6 5v14',
  shuffle: 'M17 3.6 20.4 7 17 10.4M17 13.6 20.4 17 17 20.4M3.6 7h3.2l9.6 10h4M3.6 17h3.2l2.6-2.8M13.4 9.6 16.4 7h4',
  repeat: 'M17 2.6 20.4 6 17 9.4M20.4 6H6.6A3 3 0 0 0 3.6 9v1.4M7 21.4 3.6 18 7 14.6M3.6 18h13.8a3 3 0 0 0 3-3v-1.4',
  heart: 'M12 20.4S3.4 15.4 3.4 9.4a4.8 4.8 0 0 1 8.6-2.9 4.8 4.8 0 0 1 8.6 2.9c0 6-8.6 11-8.6 11Z',
  grid: 'M4 4.6h6v6H4zM14 4.6h6v6h-6zM4 13.4h6v6H4zM14 13.4h6v6h-6z',
  layers: 'M12 2.8 21.4 7.6 12 12.4 2.6 7.6ZM2.6 12.4 12 17.2l9.4-4.8M2.6 16.8 12 21.6l9.4-4.8',
  bell: 'M17.6 10.4a5.6 5.6 0 1 0-11.2 0c0 6.2-2.4 7.6-2.4 7.6h16s-2.4-1.4-2.4-7.6M13.7 21a2 2 0 0 1-3.4 0',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 16.4v-4.8M12 7.8h.01',
  star: 'M12 3.2 14.7 9l6.3.8-4.6 4.4 1.2 6.2L12 17.4l-5.6 3 1.2-6.2L3 9.8 9.3 9Z',
  eye: 'M1.8 12S5.6 5.2 12 5.2 22.2 12 22.2 12 18.4 18.8 12 18.8 1.8 12 1.8 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff: 'M9.6 5.6A8.7 8.7 0 0 1 12 5.2c6.4 0 10.2 6.8 10.2 6.8a17 17 0 0 1-3.2 4M6.1 7.4A17 17 0 0 0 1.8 12S5.6 18.8 12 18.8a8.9 8.9 0 0 0 4-.9M3 3l18 18',
  home: 'M3.4 10.4 12 3.2l8.6 7.2v9.2a1.6 1.6 0 0 1-1.6 1.6H5a1.6 1.6 0 0 1-1.6-1.6Z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 6.8V12l3.4 2',
  sliders: 'M4 6.6h10M18 6.6h2M4 12h2M10 12h10M4 17.4h8M16 17.4h4M16 4.6v4M8 9.8v4.4M14 15.2v4.4',
  keyboard: 'M3 7a1.6 1.6 0 0 1 1.6-1.6h14.8A1.6 1.6 0 0 1 21 7v10a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 17ZM6.6 9.4h.01M10 9.4h.01M13.4 9.4h.01M16.8 9.4h.01M6.6 12.6h.01M10 12.6h.01M13.4 12.6h.01M16.8 12.6h.01M8 15.6h8',
  display: 'M2.8 5.4a1.6 1.6 0 0 1 1.6-1.6h15.2a1.6 1.6 0 0 1 1.6 1.6v9.6a1.6 1.6 0 0 1-1.6 1.6H4.4a1.6 1.6 0 0 1-1.6-1.6ZM8.4 20.2h7.2M12 16.6v3.6',
  brush: 'M18.6 3.4a2.6 2.6 0 0 1 0 3.7l-9 9-4.4 1.3 1.3-4.4 9-9a2.6 2.6 0 0 1 3.1-.6ZM5.6 16.4c-1.6 1.6-1.4 4.6-1.4 4.6s3-.2 4.6-1.8',
  code: 'M8.4 17.4 3 12l5.4-5.4M15.6 6.6 21 12l-5.4 5.4M13.4 3.6l-2.8 16.8',
  book: 'M3.4 4.6A1.6 1.6 0 0 1 5 3h5.4a2.6 2.6 0 0 1 2.6 2.6v14a2 2 0 0 0-2-2H5a1.6 1.6 0 0 1-1.6-1.6ZM20.6 4.6A1.6 1.6 0 0 0 19 3h-5.4A2.6 2.6 0 0 0 11 5.6v14a2 2 0 0 1 2-2h6a1.6 1.6 0 0 0 1.6-1.6Z',
  download: 'M12 3.4v11.4M7.4 10.4 12 15l4.6-4.6M4 19.4h16',
  upload: 'M12 15V3.6M7.4 8.2 12 3.6l4.6 4.6M4 19.4h16',
  share: 'M12 3.4v12M8 7.4 12 3.4l4 4M4.6 13.4v5.4a1.6 1.6 0 0 0 1.6 1.6h11.6a1.6 1.6 0 0 0 1.6-1.6v-5.4',
  copy: 'M9 9a1.8 1.8 0 0 1 1.8-1.8h8.4A1.8 1.8 0 0 1 21 9v8.4a1.8 1.8 0 0 1-1.8 1.8h-8.4A1.8 1.8 0 0 1 9 17.4ZM5.4 15H4.8A1.8 1.8 0 0 1 3 13.2V4.8A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8v.6',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  sidebar: 'M3 5.6a1.6 1.6 0 0 1 1.6-1.6h14.8A1.6 1.6 0 0 1 21 5.6v12.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 18.4ZM9.4 4v16',
  list: 'M8.4 6.4H21M8.4 12H21M8.4 17.6H21M3.6 6.4h.01M3.6 12h.01M3.6 17.6h.01',
  columns: 'M3 5.6a1.6 1.6 0 0 1 1.6-1.6h14.8A1.6 1.6 0 0 1 21 5.6v12.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 18.4ZM12 4v16',
  expand: 'M8.6 3.4H4.4a1 1 0 0 0-1 1v4.2M15.4 3.4h4.2a1 1 0 0 1 1 1v4.2M20.6 15.4v4.2a1 1 0 0 1-1 1h-4.2M3.4 15.4v4.2a1 1 0 0 0 1 1h4.2',
  collapse: 'M9.4 3.4v4.2a1 1 0 0 1-1 1H4.2M14.6 3.4v4.2a1 1 0 0 0 1 1h4.2M19.8 15.4h-4.2a1 1 0 0 0-1 1v4.2M4.2 15.4h4.2a1 1 0 0 1 1 1v4.2',
  user: 'M19.4 20.4v-2a4 4 0 0 0-4-4H8.6a4 4 0 0 0-4 4v2M12 10.6a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6Z',
  cloud: 'M17.6 18.4H7a4.6 4.6 0 0 1-.6-9.2 6.4 6.4 0 0 1 12.3 1.8 3.8 3.8 0 0 1-1.1 7.4Z',
  zap: 'M12.8 2.6 4.4 13.4h6.2l-.4 8 8.4-10.8h-6.2Z',
  flask: 'M9.6 3v6.2L4.2 18a2 2 0 0 0 1.7 3h12.2a2 2 0 0 0 1.7-3l-5.4-8.8V3M8.2 3h7.6M6.9 14.2h10.2',
  pin: 'M15.4 3.2 20.8 8.6 17.6 9.8l-5 5-1.2 4.4-6.6-6.6 4.4-1.2 5-5Z',
  tag: 'M20.4 12.6 12.8 20.2a1.8 1.8 0 0 1-2.6 0L3 13v-8a1.8 1.8 0 0 1 1.8-1.8h8l7.6 7.6a1.8 1.8 0 0 1 0 1.8ZM7.8 7.8h.01',
  mic: 'M12 2.6a3 3 0 0 0-3 3v6.4a3 3 0 0 0 6 0V5.6a3 3 0 0 0-3-3ZM18.4 11.2a6.4 6.4 0 0 1-12.8 0M12 18.4v3',
  camera: 'M3 8.6a1.8 1.8 0 0 1 1.8-1.8h2.6l1.4-2.4h6.4l1.4 2.4h2.6A1.8 1.8 0 0 1 21 8.6v9.2a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 17.8ZM12 16.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8Z',
  link: 'M10 13.4a4 4 0 0 0 6 .4l2.4-2.4a4 4 0 0 0-5.6-5.6L11.4 7.2M14 10.6a4 4 0 0 0-6-.4L5.6 12.6a4 4 0 0 0 5.6 5.6l1.4-1.4',
  filter: 'M3.4 4.6h17.2l-6.6 8v6.2l-4-2.4v-3.8Z',
  type: 'M5 6.4V4.6h14v1.8M12 4.6v14.8M9 19.4h6',
  save: 'M19.4 20.4H4.6A1.6 1.6 0 0 1 3 18.8V5.2a1.6 1.6 0 0 1 1.6-1.6h11.2L21 8.8v10a1.6 1.6 0 0 1-1.6 1.6ZM7.4 20.4v-6.6h9.2v6.6M7.4 3.6v4.6h6.6',
  undo: 'M3.4 8.6h6V2.6M3.9 14.4a8.4 8.4 0 1 0 2-8.8l-2.5 2.4',
  redo: 'M20.6 8.6h-6V2.6M20.1 14.4a8.4 8.4 0 1 1-2-8.8l2.5 2.4',
  window: 'M3 5.6a1.6 1.6 0 0 1 1.6-1.6h14.8A1.6 1.6 0 0 1 21 5.6v12.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 18.4ZM3 8.8h18',
  minimize: 'M5 12.6h14',
  focus: 'M20 14.2A8.4 8.4 0 0 1 9.8 4 8.6 8.6 0 1 0 20 14.2ZM17.4 3.2v3.6M15.6 5h3.6',
  airplay: 'M6 17.2H4.6A1.6 1.6 0 0 1 3 15.6V6.4a1.6 1.6 0 0 1 1.6-1.6h14.8A1.6 1.6 0 0 1 21 6.4v9.2a1.6 1.6 0 0 1-1.6 1.6H18M12 14l4.4 6.4H7.6Z',
  headphones: 'M3.4 17v-5a8.6 8.6 0 0 1 17.2 0v5M20.6 18a2.4 2.4 0 0 1-2.4 2.4h-1.2a1.6 1.6 0 0 1-1.6-1.6v-3.2a1.6 1.6 0 0 1 1.6-1.6h3.6ZM3.4 18a2.4 2.4 0 0 0 2.4 2.4H7a1.6 1.6 0 0 0 1.6-1.6v-3.2A1.6 1.6 0 0 0 7 14H3.4Z',
  cpu: 'M6.6 6.6h10.8v10.8H6.6ZM9.6 2.6v4M14.4 2.6v4M9.6 17.4v4M14.4 17.4v4M17.4 9.6h4M17.4 14.4h4M2.6 9.6h4M2.6 14.4h4',
  drive: 'M3 12.6h18M5.8 12.6 3.4 6.4A1.6 1.6 0 0 1 5 4.6h14a1.6 1.6 0 0 1 1.6 1.8l-2.4 6.2v5.2a1.6 1.6 0 0 1-1.6 1.6H7.4a1.6 1.6 0 0 1-1.6-1.6ZM7 16.2h.01M11 16.2h.01',
  network: 'M12 8.6a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6M5.4 21a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6M18.6 21a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6M12 8.6v4.2M12 12.8 6.6 15.6M12 12.8l5.4 2.8',
  sparkle: 'M12 2.6 14 9l6.4 2-6.4 2-2 6.4-2-6.4L3.6 11 10 9Z',
  omega: 'M6.2 20.4h3.6v-1.8a7 7 0 1 1 4.4 0v1.8h3.6',
  scissors: 'M6.4 8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6M6.4 21.6a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6M8.6 6.8 20 19M20 5 8.6 17.2',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M15.8 8.2l-2 5.6-5.6 2 2-5.6Z',
  key: 'M14.6 3.4a6 6 0 1 0-4 10.4l-.2.2-2.4 2.4H6v2H4v2H2v-2.6l7-7A6 6 0 0 1 14.6 3.4ZM16.2 7.4h.01',
  shield: 'M12 2.6 4.4 6v6c0 4.6 3.2 8.8 7.6 9.8 4.4-1 7.6-5.2 7.6-9.8V6Z',
  wand: 'M6 21 20 7M17.4 3.6l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8ZM6.6 3l.5 1.4 1.4.5-1.4.5L6.6 7l-.5-1.6-1.4-.5 1.4-.5Z',
  hammer: 'M14.6 8.4 3.6 19.4a2 2 0 0 0 2.8 2.8l11-11M12.4 6.2l4.4-4.4 5.6 5.6-4.4 4.4ZM11 9.8l3.2 3.2',
  gauge: 'M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8M12 12l4-4M12 12v.01',
  waveform: 'M2.6 12h2.8M8 6v12M13 3.4v17.2M18 8.4v7.2M21.4 11v2',
  dice: 'M4.6 5.4a1.8 1.8 0 0 1 1.8-1.8h11.2a1.8 1.8 0 0 1 1.8 1.8v13.2a1.8 1.8 0 0 1-1.8 1.8H6.4a1.8 1.8 0 0 1-1.8-1.8ZM9 8.6h.01M15 8.6h.01M12 12h.01M9 15.4h.01M15 15.4h.01',
  plug: 'M9 2.6v6M15 2.6v6M6.4 8.6h11.2v3.2a5.6 5.6 0 0 1-11.2 0ZM12 17.4v4',
  bulb: 'M9.4 18.4h5.2M10 21.4h4M12 2.6a6.4 6.4 0 0 0-3.6 11.7c.6.4 1 1.1 1 1.9v.2h5.2v-.2c0-.8.4-1.5 1-1.9A6.4 6.4 0 0 0 12 2.6Z',
};

/**
 * A line symbol. Returns an <svg> element sized to `size`.
 * `fill: true` renders the path solid instead of stroked (used for play/pause).
 */
export function glyph(name, size = 16, opts = {}) {
  const d = G[name];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  svg.style.flex = '0 0 auto';
  if (!d) return svg;

  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  // Most glyphs are stroked. A few read better filled; `opts.fill` overrides.
  const SOLID = ['play', 'pause', 'stop', 'next', 'prev', 'heart', 'star', 'zap', 'sparkle'];
  const solid = opts.fill !== undefined ? opts.fill : SOLID.includes(name);
  if (solid) {
    p.setAttribute('fill', 'currentColor');
  } else {
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', opts.weight ?? 1.7);
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  svg.appendChild(p);
  return svg;
}

export const hasGlyph = (name) => Object.prototype.hasOwnProperty.call(G, name);

/* ---------------------------------------------------------------------------
   CAPTION MARKS
   The window buttons of the Windows-style shell are hairlines, and a hairline
   only looks right if it lands on a device pixel. These are drawn on their own
   10×10 grid with a 1-unit stroke so that at the size they are actually used
   the geometry is exact — scaling a 24-grid glyph down to 10px would give a
   0.42px stroke and a soft, obviously-web look.
   -------------------------------------------------------------------------*/
const CAP = {
  min: '<path d="M0 5.5h10"/>',
  max: '<rect x="0.5" y="0.5" width="9" height="9"/>',
  restore: '<path d="M2.5 2.5V0.5h7v7h-2"/><rect x="0.5" y="2.5" width="7" height="7"/>',
  close: '<path d="M0.5 0.5 9.5 9.5M9.5 0.5 0.5 9.5"/>',
};

/**
 * The mark on the Start button: four panes with a hairline gap, drawn solid so
 * it holds up at 20px where a stroked glyph would go grey and vanish. Four
 * squares on a 2x2 grid is the oldest idea in a window manager; this one is
 * drawn to our own radius and spacing.
 */
export function startMark(size = 20) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  const pane = (x, y) =>
    `<rect x="${x}" y="${y}" width="8.4" height="8.4" rx="1.1" fill="currentColor"/>`;
  svg.innerHTML = pane(1.2, 1.2) + pane(10.4, 1.2) + pane(1.2, 10.4) + pane(10.4, 10.4);
  return svg;
}

export function captionGlyph(kind, size = 10) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.style.display = 'block';
  svg.innerHTML = CAP[kind] || CAP.min;
  return svg;
}

/**
 * A miniature of a snap layout: the cells of `zones` drawn inside a frame.
 * Used by the layout picker that drops out of the maximise button, where each
 * option has to be legible at 40×30.
 */
export function layoutGlyph(cells, { w = 44, h = 32, active = -1 } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  svg.innerHTML = cells.map((c, i) => {
    const x = 1 + c[0] * (w - 2);
    const y = 1 + c[1] * (h - 2);
    const cw = c[2] * (w - 2) - 1.5;
    const ch = c[3] * (h - 2) - 1.5;
    const on = i === active;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cw.toFixed(1)}"
             height="${ch.toFixed(1)}" rx="2"
             fill="${on ? 'currentColor' : 'currentColor'}"
             opacity="${on ? 0.95 : 0.42}"/>`;
  }).join('');
  return svg;
}

/* ---------------------------------------------------------------------------
   APP TILES
   Each spec is: two gradient stops, a glyph, and optional per-icon tweaks.
   The palette is deliberately its own thing — deep, slightly desaturated
   duotones rather than the candy-bright ramps you see elsewhere.
   -------------------------------------------------------------------------*/
const TILES = {
  files:    { from: '#5aa9ff', to: '#1f61d8', mark: 'folder', weight: 1.55 },
  terminal: { from: '#4a4f5c', to: '#1c1f27', mark: 'terminal', weight: 1.8 },
  notes:    { from: '#ffd873', to: '#f0a323', mark: 'type', weight: 1.7 },
  web:      { from: '#5fd2e8', to: '#2274c9', mark: 'globe', weight: 1.5 },
  music:    { from: '#ff7aa8', to: '#e0245e', mark: 'music', weight: 1.6 },
  studio:   { from: '#b78bf0', to: '#6a35c4', mark: 'waveform', weight: 1.9 },
  forge:    { from: '#ffa45c', to: '#d2481f', mark: 'hammer', weight: 1.6 },
  settings: { from: '#b9bfcc', to: '#6d7482', mark: 'gear', weight: 1.5 },
  calc:     { from: '#8d94a3', to: '#33383f', mark: 'calc', weight: 1.6 },
  activity: { from: '#6ee6a0', to: '#159c56', mark: 'pulse', weight: 1.8 },
  mail:     { from: '#7cc4ff', to: '#2a6fe0', mark: 'mail', weight: 1.5 },
  photos:   { from: '#ffd08a', to: '#e0568a', mark: 'image', weight: 1.5 },
  preview:  { from: '#dfe4ec', to: '#98a2b4', mark: 'search', weight: 1.7 },
  about:    { from: '#c9a84c', to: '#8a6d20', mark: 'omega', weight: 2.1 },
  grimoire: { from: '#9aa8c8', to: '#4b5878', mark: 'book', weight: 1.5 },
  clock:    { from: '#5b6472', to: '#1e242e', mark: 'clock', weight: 1.6 },
  weather:  { from: '#7fc8ff', to: '#3a7ad4', mark: 'cloud', weight: 1.5 },
  trash:    { from: '#c8cdd6', to: '#8c94a2', mark: 'trash', weight: 1.5, glass: true },
};

/* Wallpaper thumbnails and the calendar tile need dated/dynamic content, so
   those are built by dedicated functions below. */

/* Every icon instance needs its own gradient ids. SVG references resolve
   document-wide, so two icons sharing an id means the second paints with the
   first one's gradient — and when that first instance leaves the DOM, whatever
   still points at it simply stops painting. That is why icons could look right
   until an unrelated panel closed. */
let idSeq = 0;
const nextId = (base) => base + '-' + (idSeq++).toString(36);

function gradientDefs(id, from, to) {
  return `
    <linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
    <linearGradient id="s${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".38"/>
      <stop offset=".55" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>`;
}

/**
 * Build an app tile as an <svg> element.
 * The tile gets: gradient body, a top gloss, a hairline rim, and the glyph.
 */
export function appIcon(id, size = 56) {
  const spec = TILES[id];
  if (id === 'calendar') return calendarIcon(size);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';

  if (!spec) {
    // Unknown app: a neutral tile with the first letter. Never render nothing.
    const uidn = nextId('gen');
    svg.innerHTML = `
      <defs>${gradientDefs(uidn, '#9aa1ad', '#5b626e')}</defs>
      <path d="${SQUIRCLE}" fill="url(#g${uidn})"/>
      <path d="${SQUIRCLE}" fill="url(#s${uidn})"/>
      <path d="${SQUIRCLE}" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1"/>
      <text x="50" y="50" text-anchor="middle" dominant-baseline="central"
            font-family="system-ui,sans-serif" font-size="46" font-weight="600"
            fill="#fff" opacity=".92">${(id || '?')[0].toUpperCase()}</text>`;
    return svg;
  }

  const key = nextId(id.replace(/[^a-z0-9]/gi, '') || 'app');
  const markPath = G[spec.mark] || G.file;
  const scale = 52 / 24;
  const off = (100 - 52) / 2;

  svg.innerHTML = `
    <defs>${gradientDefs(key, spec.from, spec.to)}</defs>
    <path d="${SQUIRCLE}" fill="url(#g${key})"/>
    <path d="${SQUIRCLE}" fill="url(#s${key})"/>
    <g transform="translate(${off} ${off}) scale(${scale})">
      <path d="${markPath}" fill="none" stroke="#fff" stroke-width="${spec.weight}"
            stroke-linecap="round" stroke-linejoin="round"
            opacity="${spec.glass ? 0.9 : 0.97}"/>
    </g>
    <path d="${SQUIRCLE}" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="1"/>`;
  return svg;
}

/** The calendar tile shows the real date — a small thing people notice. */
function calendarIcon(size = 56) {
  const clip = nextId('calclip');
  const now = new Date();
  const day = now.getDate();
  const wd = now.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase();
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  svg.innerHTML = `
    <defs>
      <clipPath id="${clip}"><path d="${SQUIRCLE}"/></clipPath>
    </defs>
    <g clip-path="url(#${clip})">
      <rect width="100" height="100" fill="#fbfbfd"/>
      <rect width="100" height="27" fill="#e2453c"/>
      <text x="50" y="15.5" text-anchor="middle" dominant-baseline="central"
            font-family="system-ui,sans-serif" font-size="15" font-weight="600"
            letter-spacing="1" fill="#fff">${wd}</text>
      <text x="50" y="63" text-anchor="middle" dominant-baseline="central"
            font-family="system-ui,sans-serif" font-size="52" font-weight="300"
            fill="#1c1c1e">${day}</text>
    </g>
    <path d="${SQUIRCLE}" fill="none" stroke="rgba(0,0,0,.12)" stroke-width="1"/>`;
  return svg;
}

/** Circular user portrait, generated from initials + a stable hue. */
export function avatar(name = 'Ω', size = 84) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'Ω';
  const grad = nextId('av');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.style.display = 'block';
  svg.innerHTML = `
    <defs>
      <linearGradient id="${grad}" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stop-color="hsl(${hue} 62% 62%)"/>
        <stop offset="1" stop-color="hsl(${(hue + 40) % 360} 58% 40%)"/>
      </linearGradient>
    </defs>
    <circle cx="50" cy="50" r="50" fill="url(#${grad})"/>
    <text x="50" y="53" text-anchor="middle" dominant-baseline="central"
          font-family="system-ui,sans-serif" font-size="38" font-weight="500"
          fill="#fff" opacity=".95">${initials}</text>`;
  return svg;
}

/** File-type icon for the Files app and Quick Look. */
export function fileIcon(name, kind, size = 48) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const tint = {
    txt: '#8e97a6', md: '#7f8ea8', js: '#e0bb3c', json: '#8bbf5a',
    css: '#5aa0e8', html: '#e2833c', png: '#c07fd8', jpg: '#c07fd8',
    wav: '#e05a8a', mp3: '#e05a8a', osx: '#5aa9ff', omega: '#c9a84c',
  }[ext] || '#9aa2b0';

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.style.display = 'block';

  if (kind === 'dir') {
    const dirGrad = nextId('fd');
    svg.innerHTML = `
      <defs><linearGradient id="${dirGrad}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6fb4ff"/><stop offset="1" stop-color="#2a70dd"/>
      </linearGradient></defs>
      <path d="M8 30a7 7 0 0 1 7-7h20l7 8h43a7 7 0 0 1 7 7v39a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7Z" fill="url(#${dirGrad})"/>
      <path d="M8 38h84v3H8Z" fill="rgba(255,255,255,.22)"/>`;
    return svg;
  }

  svg.innerHTML = `
    <path d="M18 12a6 6 0 0 1 6-6h34l24 24v52a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6Z"
          fill="#fdfdfe" stroke="rgba(0,0,0,.16)" stroke-width="1.5"/>
    <path d="M58 6v18a6 6 0 0 0 6 6h18Z" fill="${tint}" opacity=".3"/>
    <rect x="18" y="58" width="52" height="20" rx="5" fill="${tint}"/>
    <text x="44" y="69" text-anchor="middle" dominant-baseline="central"
          font-family="system-ui,sans-serif" font-size="12" font-weight="700"
          letter-spacing=".5" fill="#fff">${(ext || 'FILE').slice(0, 4).toUpperCase()}</text>`;
  return svg;
}

export const APP_TILE_IDS = Object.keys(TILES);
