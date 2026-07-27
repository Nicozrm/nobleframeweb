/* ============================================================================
   Wallpaper

   All wallpapers are generated — layered gradient fields, optionally with a
   slow drifting aurora rendered to a canvas. Nothing is a photograph and
   nothing is shipped as an image file, which keeps the install under a
   few hundred kilobytes and every pixel original.

   The aurora uses a pre-rendered radial sprite blitted with `lighter`
   compositing. Drawing forty soft blobs per frame with real gradients is
   expensive; blitting one cached sprite forty times is nearly free.
   ========================================================================== */

import { prefs } from '../core/store.js';
import { setBarContrast } from './menubar.js';

export const WALLPAPERS = [
  {
    id: 'solstice', name: 'Solstice', tone: 'dark', accentHint: 'gold',
    css: `radial-gradient(120% 110% at 78% 6%, rgba(214,178,96,.30), transparent 48%),
          radial-gradient(95% 95% at 8% 100%, rgba(150,110,50,.16), transparent 58%),
          linear-gradient(158deg, #16130d, #0c0a08 58%, #070605)`,
    aurora: '201,168,76',
  },
  {
    id: 'abyss', name: 'Abyss', tone: 'dark', accentHint: 'azur',
    css: `radial-gradient(110% 100% at 68% -4%, rgba(60,120,220,.34), transparent 52%),
          radial-gradient(90% 90% at 4% 96%, rgba(24,52,110,.34), transparent 60%),
          linear-gradient(168deg, #0a1020, #070b16 60%, #04060d)`,
    aurora: '82,140,240',
  },
  {
    id: 'ember', name: 'Ember', tone: 'dark', accentHint: 'ember',
    css: `radial-gradient(120% 100% at 24% 8%, rgba(226,96,60,.28), transparent 50%),
          radial-gradient(100% 100% at 92% 88%, rgba(120,36,72,.34), transparent 58%),
          linear-gradient(150deg, #1a0f0d, #120909 62%, #0a0505)`,
    aurora: '226,110,70',
  },
  {
    id: 'verdant', name: 'Verdant', tone: 'dark', accentHint: 'verde',
    css: `radial-gradient(120% 100% at 82% 10%, rgba(64,180,120,.26), transparent 50%),
          radial-gradient(100% 90% at 10% 94%, rgba(20,70,60,.36), transparent 60%),
          linear-gradient(160deg, #08140f, #06100c 62%, #040a08)`,
    aurora: '80,190,140',
  },
  {
    id: 'nebula', name: 'Nebula', tone: 'dark', accentHint: 'violet',
    css: `conic-gradient(from 214deg at 74% 16%, rgba(150,90,220,.30), transparent 34%),
          radial-gradient(100% 100% at 20% 100%, rgba(60,40,120,.34), transparent 62%),
          linear-gradient(170deg, #0d0a18, #0a0813 60%, #060410)`,
    aurora: '160,110,230',
  },
  {
    id: 'linen', name: 'Linen', tone: 'light', accentHint: 'azur',
    css: `radial-gradient(110% 100% at 76% 4%, rgba(255,255,255,.9), transparent 52%),
          radial-gradient(100% 100% at 12% 96%, rgba(178,198,228,.7), transparent 62%),
          linear-gradient(158deg, #e8eef7, #dde5f0 56%, #ccd7e6)`,
    aurora: '255,255,255',
  },
  {
    id: 'dawn', name: 'Dawn', tone: 'light', accentHint: 'rose',
    css: `radial-gradient(110% 100% at 70% 0%, rgba(255,214,186,.92), transparent 54%),
          radial-gradient(100% 100% at 8% 98%, rgba(196,178,224,.66), transparent 62%),
          linear-gradient(160deg, #fbeee6, #f2e3e6 54%, #dfd3e4)`,
    aurora: '255,196,170',
  },
  {
    id: 'graphite', name: 'Graphite', tone: 'dark', accentHint: 'graphite',
    css: `radial-gradient(120% 100% at 50% -6%, rgba(150,158,172,.20), transparent 54%),
          linear-gradient(176deg, #1a1c20, #131519 58%, #0c0d10)`,
    aurora: '150,158,172',
  },

  /* ---- Bloom: the pair the Windows-style shell opens on --------------------
     A lit centre with petals of light folding away from it. Built out of one
     radial core and two conic sweeps at different angles, so the overlaps make
     the soft creases — there is no photograph and no image file involved. */
  {
    id: 'bloom', name: 'Bloom', tone: 'dark', accentHint: 'azur',
    css: `radial-gradient(38% 34% at 50% 47%, rgba(184,226,255,.55), rgba(120,186,255,.18) 48%, transparent 72%),
          conic-gradient(from 196deg at 50% 48%,
            rgba(58,120,238,.50), rgba(24,58,168,0) 22%,
            rgba(128,92,232,.44) 44%, rgba(18,40,140,0) 66%,
            rgba(62,146,255,.46) 86%, rgba(24,58,168,0)),
          conic-gradient(from 24deg at 50% 52%,
            rgba(96,196,255,.34), rgba(12,30,110,0) 26%,
            rgba(70,110,240,.32) 54%, rgba(12,30,110,0) 82%),
          radial-gradient(130% 120% at 50% 128%, rgba(3,8,26,.94), transparent 58%),
          linear-gradient(162deg, #061029, #030815 58%, #01030c)`,
    aurora: '132,190,255',
    mica: '40,62,116',
  },
  {
    id: 'bloomLight', name: 'Bloom Light', tone: 'light', accentHint: 'azur',
    css: `radial-gradient(36% 32% at 50% 46%, rgba(255,255,255,.96), rgba(214,236,255,.5) 50%, transparent 74%),
          conic-gradient(from 196deg at 50% 48%,
            rgba(126,178,255,.46), rgba(226,238,252,0) 24%,
            rgba(178,164,246,.40) 46%, rgba(226,238,252,0) 68%,
            rgba(140,200,255,.44) 88%, rgba(226,238,252,0)),
          radial-gradient(130% 120% at 50% 126%, rgba(178,198,228,.68), transparent 60%),
          linear-gradient(160deg, #eef4fd, #dfe8f6 58%, #cdd9ec)`,
    aurora: '255,255,255',
    mica: '206,222,244',
  },
];

let layerA = null;
let layerB = null;
let usingA = true;
let canvas = null;
let ctx = null;
let stopLoop = null;
let current = 0;

export const wallpaperAt = (i) => WALLPAPERS[((i % WALLPAPERS.length) + WALLPAPERS.length) % WALLPAPERS.length];
export const currentWallpaper = () => wallpaperAt(current);

/* ---------------------------------------------------------------------------
   Aurora field
   -------------------------------------------------------------------------*/
function startAurora(rgb) {
  stopAurora();
  if (!prefs.get('wallpaperMotion')) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches && prefs.get('motion') !== 'full') return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = 0;
  let hgt = 0;

  // Cached glow sprite.
  const S = 180;
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = S;
  const sx = sprite.getContext('2d');
  const grad = sx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, `rgba(${rgb},0.85)`);
  grad.addColorStop(0.28, `rgba(${rgb},0.26)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  sx.fillStyle = grad;
  sx.fillRect(0, 0, S, S);

  const fit = () => {
    w = canvas.clientWidth;
    hgt = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();

  const N = window.innerWidth < 800 ? 16 : 34;
  const orbs = Array.from({ length: N }, () => ({
    x: Math.random() * w,
    y: Math.random() * hgt,
    r: 70 + Math.random() * 240,
    vx: (Math.random() - 0.5) * 0.14,
    vy: (Math.random() - 0.5) * 0.14,
    a: 0.05 + Math.random() * 0.16,
    phase: Math.random() * Math.PI * 2,
    speed: 0.0003 + Math.random() * 0.0008,
  }));

  let running = true;
  let raf = 0;
  const draw = (t) => {
    if (!running) return;
    raf = requestAnimationFrame(draw);
    if (document.hidden) return;                 // no work in a background tab

    ctx.clearRect(0, 0, w, hgt);
    ctx.globalCompositeOperation = 'lighter';
    for (const o of orbs) {
      o.x += o.vx;
      o.y += o.vy;
      if (o.x < -o.r) o.x = w + o.r;
      if (o.x > w + o.r) o.x = -o.r;
      if (o.y < -o.r) o.y = hgt + o.r;
      if (o.y > hgt + o.r) o.y = -o.r;
      const pulse = o.a * (0.7 + 0.3 * Math.sin(t * o.speed + o.phase));
      ctx.globalAlpha = pulse;
      ctx.drawImage(sprite, o.x - o.r, o.y - o.r, o.r * 2, o.r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
  raf = requestAnimationFrame(draw);

  const onResize = () => fit();
  window.addEventListener('resize', onResize);

  stopLoop = () => {
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  };
}

function stopAurora() {
  stopLoop?.();
  stopLoop = null;
}

/* ---------------------------------------------------------------------------
   Applying a wallpaper (cross-faded)
   -------------------------------------------------------------------------*/
export function setWallpaper(index, { animate = true } = {}) {
  const wp = wallpaperAt(index);
  current = ((index % WALLPAPERS.length) + WALLPAPERS.length) % WALLPAPERS.length;

  const incoming = usingA ? layerB : layerA;
  const outgoing = usingA ? layerA : layerB;
  incoming.style.background = wp.css;
  incoming.style.transition = animate ? '' : 'none';

  // Force a style flush so the transition actually runs.
  void incoming.offsetWidth;
  incoming.classList.add('on');
  outgoing.classList.remove('on');
  usingA = !usingA;

  startAurora(wp.aurora);
  setBarContrast(wp.tone === 'light');
  document.documentElement.dataset.wallTone = wp.tone;
  applyMica(wp);
  prefs.set('wallpaper', current);
}

/* ---------------------------------------------------------------------------
   Mica
   Window chrome in the Windows-style shell is tinted by the wallpaper rather
   than being neutral grey — that faint colour cast under every title bar is
   most of what makes the material read as part of the desktop. The tint is
   published as a custom property; the stylesheet decides how much to use.
   -------------------------------------------------------------------------*/
export const wallpaperTint = (index = current) => {
  const wp = wallpaperAt(index);
  return wp.mica || wp.aurora;
};

function applyMica(wp) {
  document.documentElement.style.setProperty('--mica-rgb', wp.mica || wp.aurora);
}

/** A small raster of the current wallpaper, for the lock screen and overview. */
export function wallpaperThumb(index = current, w = 320, h = 200) {
  const wp = wallpaperAt(index);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');

  // Canvas cannot parse CSS gradient syntax, so thumbnails are approximated
  // from the same palette: a base ramp plus two soft accent pools.
  const base = wp.tone === 'light' ? ['#eef2f8', '#ccd7e6'] : ['#14161c', '#05060a'];
  const lin = g.createLinearGradient(0, 0, w * 0.4, h);
  lin.addColorStop(0, base[0]);
  lin.addColorStop(1, base[1]);
  g.fillStyle = lin;
  g.fillRect(0, 0, w, h);

  // The bloom pair is lit from the middle, so its thumbnail needs the pools
  // centred — the corner-lit approximation would look like a different image.
  const pools = wp.id.startsWith('bloom')
    ? [
        { x: w * 0.5, y: h * 0.47, r: w * 0.34, a: 0.85 },
        { x: w * 0.5, y: h * 0.47, r: w * 0.62, a: 0.3 },
      ]
    : [
        { x: w * 0.76, y: h * 0.08, r: w * 0.7, a: 0.4 },
        { x: w * 0.08, y: h * 0.96, r: w * 0.62, a: 0.26 },
      ];
  g.globalCompositeOperation = 'lighter';
  for (const p of pools) {
    const rg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    rg.addColorStop(0, `rgba(${wp.aurora},${p.a})`);
    rg.addColorStop(1, `rgba(${wp.aurora},0)`);
    g.fillStyle = rg;
    g.fillRect(0, 0, w, h);
  }
  g.globalCompositeOperation = 'source-over';
  return c.toDataURL('image/png');
}

export function initWallpaper() {
  const host = document.getElementById('wallpaper');
  layerA = host.querySelector('.wall-layer:nth-of-type(1)');
  layerB = host.querySelector('.wall-layer:nth-of-type(2)');
  canvas = document.getElementById('wall-canvas');
  ctx = canvas.getContext('2d');

  setWallpaper(Number(prefs.get('wallpaper')) || 0, { animate: false });

  prefs.on('wallpaperMotion', () => {
    if (prefs.get('wallpaperMotion')) startAurora(currentWallpaper().aurora);
    else stopAurora();
  });
  prefs.on('motion', () => {
    stopAurora();
    startAurora(currentWallpaper().aurora);
  });

  // Stop burning frames while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAurora();
    else startAurora(currentWallpaper().aurora);
  });
}
