/* ============================================================================
   NIMBUS — sound

   Every cue is synthesised at play time from oscillators and filtered noise.
   There is not a single audio file in the project.

   The design brief is the Windows 11 sound family: soft, short, marimba-ish
   attacks with a long-ish tail, tuned to a pentatonic set so overlapping cues
   never beat against each other. Nothing is louder than it needs to be, and
   everything is gated behind a real user gesture — browsers suspend an
   AudioContext created before one, and a desktop that pops a noise before the
   user has touched anything is obnoxious anyway.
   ========================================================================== */

import { prefs, bus } from './core.js';

let ctx = null;
let master = null;
let armed = false;

/** Lazily build the graph. Returns null until the user has interacted. */
function audio() {
  if (!armed) return null;
  if (ctx) return ctx;

  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;

  try {
    ctx = new Ctx();
  } catch {
    return null;
  }

  master = ctx.createGain();
  master.gain.value = 0.5;

  // A gentle shelf keeps the synthesised tones from sounding brittle on
  // laptop speakers, which over-emphasise 2–5 kHz.
  const tame = ctx.createBiquadFilter();
  tame.type = 'highshelf';
  tame.frequency.value = 4200;
  tame.gain.value = -5;

  master.connect(tame).connect(ctx.destination);
  return ctx;
}

/** One enveloped partial. */
function tone(at, { freq, dur = 0.4, gain = 0.2, type = 'sine', detune = 0 }) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;

  // Percussive: near-instant attack, exponential decay. setValueAtTime(0) then
  // exponentialRamp would be illegal, so the ramp starts from a tiny value.
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);

  osc.connect(env).connect(master);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Filtered noise, for the clicks and the soft "air" under a chime. */
function noise(at, { dur = 0.09, gain = 0.06, freq = 2400, q = 1.1, type = 'bandpass' } = {}) {
  const frames = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;

  const env = ctx.createGain();
  env.gain.setValueAtTime(gain, at);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);

  src.connect(filter).connect(env).connect(master);
  src.start(at);
  src.stop(at + dur);
}

/* A pentatonic set in Hz — C5 D5 E5 G5 A5 C6 D6 E6 G6. Chords drawn from it
   are consonant in any combination, which is what lets cues overlap. */
const N = {
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.00,
  C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98, A6: 1760.00,
};

const CUES = {
  /* The startup chime: a rising fourth resolving up an octave, with a bloom
     of air underneath. Deliberately the longest thing in the set. */
  startup(t) {
    noise(t, { dur: 0.5, gain: 0.03, freq: 900, q: 0.6 });
    [[N.C5, 0], [N.G5, 0.10], [N.C6, 0.20], [N.E6, 0.30]].forEach(([f, d], i) => {
      tone(t + d, { freq: f, dur: 1.5 - i * 0.15, gain: 0.16 - i * 0.02, type: 'triangle' });
      tone(t + d, { freq: f * 2, dur: 0.5, gain: 0.03, type: 'sine' });
    });
  },

  /* Notification: two notes up, the shape everyone reads as "something new". */
  notify(t) {
    tone(t, { freq: N.E6, dur: 0.5, gain: 0.14, type: 'triangle' });
    tone(t + 0.09, { freq: N.A6, dur: 0.7, gain: 0.11, type: 'triangle' });
    tone(t + 0.09, { freq: N.A6 * 2, dur: 0.22, gain: 0.02 });
    noise(t, { dur: 0.05, gain: 0.02, freq: 5200 });
  },

  /* Two notes down — an acknowledgement, not an alarm. */
  error(t) {
    tone(t, { freq: N.G5, dur: 0.36, gain: 0.15, type: 'triangle' });
    tone(t + 0.13, { freq: 415.30, dur: 0.6, gain: 0.13, type: 'triangle' });
  },

  open(t) {
    tone(t, { freq: N.D6, dur: 0.26, gain: 0.075, type: 'triangle' });
    noise(t, { dur: 0.045, gain: 0.02, freq: 3800 });
  },

  close(t) {
    tone(t, { freq: N.G5, dur: 0.2, gain: 0.06, type: 'triangle' });
  },

  minimise(t) {
    tone(t, { freq: N.C6, dur: 0.14, gain: 0.05, type: 'sine' });
    tone(t + 0.05, { freq: N.G5, dur: 0.18, gain: 0.045, type: 'sine' });
  },

  restore(t) {
    tone(t, { freq: N.G5, dur: 0.14, gain: 0.045, type: 'sine' });
    tone(t + 0.05, { freq: N.C6, dur: 0.2, gain: 0.05, type: 'sine' });
  },

  /* Snapping is the one gesture that deserves a satisfying mechanical click. */
  snap(t) {
    noise(t, { dur: 0.06, gain: 0.075, freq: 1700, q: 1.6 });
    tone(t, { freq: N.A5, dur: 0.13, gain: 0.055, type: 'triangle' });
  },

  /* A flyout opening — barely there, but the absence is noticeable. */
  tap(t) {
    noise(t, { dur: 0.035, gain: 0.028, freq: 3000, q: 1.3 });
  },

  toggle(t) {
    noise(t, { dur: 0.03, gain: 0.03, freq: 2200, q: 1.5 });
    tone(t, { freq: N.D6, dur: 0.08, gain: 0.035, type: 'sine' });
  },

  lock(t) {
    tone(t, { freq: N.C6, dur: 0.3, gain: 0.08, type: 'triangle' });
    tone(t + 0.11, { freq: N.G5, dur: 0.45, gain: 0.07, type: 'triangle' });
  },

  unlock(t) {
    tone(t, { freq: N.G5, dur: 0.3, gain: 0.07, type: 'triangle' });
    tone(t + 0.11, { freq: N.D6, dur: 0.5, gain: 0.08, type: 'triangle' });
  },
};

/** Play a named cue. Unknown names and a muted system are both no-ops. */
export function play(name) {
  if (prefs.get('sounds') === false) return;
  const cue = CUES[name];
  if (!cue) return;
  if (!audio()) return;

  // A context can be suspended by the browser at any point (tab hidden, or
  // created just before the gesture landed). Resuming is cheap and idempotent.
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  try {
    cue(ctx.currentTime + 0.005);
  } catch (err) {
    console.warn('[sound]', name, err);
  }
}

/**
 * Arm the audio graph on the first real user gesture, and play the startup
 * chime once per session at that moment — the closest a web page can honestly
 * get to a boot sound.
 */
export function initSound() {
  const arm = () => {
    if (armed) return;
    armed = true;
    const first = !sessionStorage.getItem('nimbus:chimed');
    if (audio() && first) {
      try { sessionStorage.setItem('nimbus:chimed', '1'); } catch { /* blocked */ }
      play('startup');
    }
  };

  ['pointerdown', 'keydown'].forEach((type) =>
    window.addEventListener(type, arm, { once: true, capture: true }));

  // Wire the cues the shell and window manager announce, so no other module
  // has to know that sound exists.
  bus.on('sound', play);
}
