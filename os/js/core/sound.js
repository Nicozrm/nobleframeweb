/* ============================================================================
   Interface sound design

   Every cue is synthesised at play time from oscillators and shaped noise —
   there are no audio files in this project. That keeps the install tiny, makes
   the whole set tunable from one place, and means nothing here is sampled from
   anyone else's work.

   The design rules:
     · UI feedback lives in 400–2500 Hz and lasts under 140 ms
     · pitch rises for "created / confirmed", falls for "removed / dismissed"
     · nothing plays until the user has interacted (autoplay policy, and taste)
   ========================================================================== */

import { prefs } from './store.js';

let ctx = null;
let master = null;
let unlocked = false;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.4;
    // A gentle shelf keeps the cues from sounding brittle on laptop speakers.
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 6000;
    shelf.gain.value = -6;
    master.connect(shelf).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** Called on the first real user gesture. */
export function unlock() {
  if (unlocked) return;
  unlocked = true;
  ensure();
}

function gainFor() {
  return prefs.get('sound') ? Number(prefs.get('soundVolume')) || 0 : 0;
}

/** A single shaped sine/triangle blip. */
function tone(freq, { at = 0, dur = 0.09, type = 'sine', vol = 1, to = null, curve = 'exp' } = {}) {
  const c = ensure();
  if (!c) return;
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) {
    if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    else osc.frequency.linearRampToValueAtTime(to, t + dur);
  }
  const peak = Math.max(0.0001, 0.22 * vol * gainFor());
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

let noiseBuf = null;
function noise({ at = 0, dur = 0.12, vol = 1, hp = 800, lp = 9000, q = 0.7 } = {}) {
  const c = ensure();
  if (!c) return;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const hpf = c.createBiquadFilter();
  hpf.type = 'highpass'; hpf.frequency.value = hp; hpf.Q.value = q;
  const lpf = c.createBiquadFilter();
  lpf.type = 'lowpass'; lpf.frequency.value = lp;
  const g = c.createGain();
  const peak = Math.max(0.0001, 0.16 * vol * gainFor());
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(hpf).connect(lpf).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/* ---------------------------------------------------------------------------
   The cue library
   -------------------------------------------------------------------------*/
const CUES = {
  /* window + app lifecycle */
  open:      () => { tone(520, { dur: 0.1, to: 880, vol: 0.5 }); tone(1320, { at: 0.03, dur: 0.08, vol: 0.2 }); },
  close:     () => { tone(680, { dur: 0.09, to: 380, vol: 0.42 }); },
  minimize:  () => { tone(760, { dur: 0.18, to: 220, vol: 0.36, type: 'triangle' }); noise({ dur: 0.16, vol: 0.22, hp: 400, lp: 2600 }); },
  restore:   () => { tone(240, { dur: 0.18, to: 800, vol: 0.36, type: 'triangle' }); },
  snap:      () => { tone(880, { dur: 0.055, vol: 0.32 }); noise({ dur: 0.05, vol: 0.3, hp: 2200 }); },
  maximize:  () => { tone(440, { dur: 0.12, to: 660, vol: 0.34 }); },

  /* discrete interactions */
  click:     () => { noise({ dur: 0.026, vol: 0.34, hp: 2400, lp: 9000 }); },
  tick:      () => { noise({ dur: 0.018, vol: 0.22, hp: 3400, lp: 11000 }); },
  toggleOn:  () => { tone(880, { dur: 0.06, vol: 0.3 }); tone(1318, { at: 0.045, dur: 0.06, vol: 0.22 }); },
  toggleOff: () => { tone(660, { dur: 0.06, vol: 0.3 }); tone(440, { at: 0.045, dur: 0.07, vol: 0.22 }); },

  /* system events */
  notify:    () => { tone(880, { dur: 0.11, vol: 0.4 }); tone(1174, { at: 0.09, dur: 0.14, vol: 0.34 }); },
  error:     () => { tone(200, { dur: 0.16, vol: 0.5, type: 'square' }); tone(150, { at: 0.1, dur: 0.2, vol: 0.4, type: 'square' }); },
  trash:     () => { noise({ dur: 0.26, vol: 0.5, hp: 900, lp: 7000 }); tone(320, { dur: 0.2, to: 120, vol: 0.24 }); },
  screenshot:() => { noise({ dur: 0.035, vol: 0.5, hp: 1800 }); noise({ at: 0.07, dur: 0.06, vol: 0.4, hp: 1200 }); },
  unlock:    () => { tone(523.25, { dur: 0.12, vol: 0.32 }); tone(783.99, { at: 0.07, dur: 0.14, vol: 0.28 }); tone(1046.5, { at: 0.14, dur: 0.22, vol: 0.24 }); },
  lock:      () => { tone(660, { dur: 0.1, vol: 0.3 }); tone(440, { at: 0.08, dur: 0.16, vol: 0.26 }); },

  /* the startup chime: a wide, slightly detuned major chord with a long tail */
  boot: () => {
    const c = ensure();
    if (!c) return;
    const root = 146.83;                       // D3
    const partials = [1, 1.5, 2, 2.5, 3, 4];   // a stack of just intervals
    partials.forEach((p, i) => {
      const t = c.currentTime + i * 0.012;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(root * p * (1 + (i % 2 ? 0.0016 : -0.0016)), t);
      const peak = Math.max(0.0001, (0.2 / (i + 1.4)) * gainFor());
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + 2.7);
    });
    noise({ dur: 1.4, vol: 0.14, hp: 300, lp: 3200 });
  },
};

let lastPlay = 0;

/** Play a named cue. Rapid repeats of the same cue are thinned automatically. */
export function play(name) {
  if (!unlocked || !prefs.get('sound')) return;
  const cue = CUES[name];
  if (!cue) return;
  const now = performance.now();
  if (name !== 'boot' && now - lastPlay < 18) return;   // avoid machine-gun clicks
  lastPlay = now;
  try { cue(); } catch { /* audio is never worth throwing over */ }
}

/** Used by Settings to audition the volume slider. */
export function preview() {
  unlock();
  play('toggleOn');
}

export const sound = { play, unlock, preview };
