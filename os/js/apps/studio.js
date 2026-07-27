/* ============================================================================
   Studio — drum machine, piano roll and transport

   The important part is the clock. Sequencing with setInterval means every
   step lands wherever the event loop happens to be, and the result audibly
   wobbles. Instead a 25 ms timer runs a *scheduler* that queues notes up to
   100 ms ahead against the audio hardware clock, so playback is sample
   accurate no matter what the main thread is doing. A separate rAF loop reads
   a queue of already-scheduled steps to move the playhead, so the visuals
   follow the audio rather than guessing at it.

   Every voice is synthesised. There are no samples.
   ========================================================================== */

import { h, fill, on, clamp } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { vault } from '../core/store.js';
import { glyph } from '../core/icons.js';

const STEPS = 16;
const empty = () => Array(STEPS).fill(false);
const hits = (...idx) => { const a = empty(); idx.forEach((i) => (a[i] = true)); return a; };

const SCALE = [
  { n: 'A2', f: 110.00 }, { n: 'C3', f: 130.81 }, { n: 'D3', f: 146.83 }, { n: 'E3', f: 164.81 },
  { n: 'G3', f: 196.00 }, { n: 'A3', f: 220.00 }, { n: 'C4', f: 261.63 }, { n: 'D4', f: 293.66 },
  { n: 'E4', f: 329.63 }, { n: 'G4', f: 392.00 }, { n: 'A4', f: 440.00 },
];

const DRUMS = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hat', label: 'Hat' },
  { id: 'clap', label: 'Clap' },
  { id: 'tom', label: 'Tom' },
];

function defaultPattern() {
  const lead = SCALE.map(() => empty());
  [[5, 0], [6, 3], [8, 4], [7, 6], [5, 8], [9, 10], [8, 11], [6, 14]]
    .forEach(([row, step]) => { lead[row][step] = true; });
  return {
    drums: {
      kick: hits(0, 4, 8, 12, 14),
      snare: hits(4, 12),
      hat: hits(0, 2, 4, 6, 8, 10, 12, 14),
      clap: empty(),
      tom: empty(),
    },
    lead,
  };
}

/* ---------------------------------------------------------------------------
   Voices
   -------------------------------------------------------------------------*/
function makeNoise(ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

const VOICES = {
  kick(ctx, t, out, vol) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.connect(g).connect(out);
    osc.start(t); osc.stop(t + 0.42);
  },
  snare(ctx, t, out, vol, noise) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 1200;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.8, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(hp).connect(ng).connect(out);
    src.start(t); src.stop(t + 0.2);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle'; osc.frequency.value = 180;
    og.gain.setValueAtTime(vol * 0.5, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(og).connect(out);
    osc.start(t); osc.stop(t + 0.13);
  },
  hat(ctx, t, out, vol, noise) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp).connect(g).connect(out);
    src.start(t); src.stop(t + 0.06);
  },
  clap(ctx, t, out, vol, noise) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * 0.7, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    src.connect(bp).connect(g).connect(out);
    src.start(t); src.stop(t + 0.14);
  },
  tom(ctx, t, out, vol) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(80, t + 0.2);
    g.gain.setValueAtTime(vol * 0.85, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(g).connect(out);
    osc.start(t); osc.stop(t + 0.32);
  },
};

function synthNote(ctx, t, out, freq, vol) {
  const osc = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.value = freq;
  lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.7;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol * 0.5, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
  osc.connect(lp).connect(g).connect(out);
  osc.start(t); osc.stop(t + 0.36);
}

/* ---------------------------------------------------------------------------
   App
   -------------------------------------------------------------------------*/
export function launch(win) {
  const saved = vault.get('studio', null);
  const state = {
    pattern: saved?.pattern || defaultPattern(),
    bpm: saved?.bpm || 112,
    master: saved?.master ?? 0.75,
    swing: saved?.swing ?? 0,
    mutes: saved?.mutes || {},
    playing: false,
    drawStep: -1,
  };

  let ctx = null;
  let masterGain = null;
  let noiseBuf = null;
  let nextNoteTime = 0;
  let step = 0;
  let timer = 0;
  let raf = 0;
  let queue = [];

  const save = () => vault.set('studio', {
    pattern: state.pattern, bpm: state.bpm, master: state.master,
    swing: state.swing, mutes: state.mutes,
  });

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = state.master;
      masterGain.connect(ctx.destination);
      noiseBuf = makeNoise(ctx);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /* --- the scheduler ---------------------------------------------------- */
  function scheduleStep(index, time) {
    for (const d of DRUMS) {
      if (!state.mutes[d.id] && state.pattern.drums[d.id][index]) {
        VOICES[d.id](ctx, time, masterGain, 0.9, noiseBuf);
      }
    }
    if (!state.mutes.lead) {
      SCALE.forEach((note, row) => {
        if (state.pattern.lead[row][index]) synthNote(ctx, time, masterGain, note.f, 0.85);
      });
    }
  }

  function tick() {
    const lookahead = 0.1;
    while (nextNoteTime < ctx.currentTime + lookahead) {
      scheduleStep(step, nextNoteTime);
      queue.push({ step, time: nextNoteTime });
      const secondsPerBeat = 60 / state.bpm;
      // Swing delays every second sixteenth, which is what makes a straight
      // pattern suddenly feel played rather than programmed.
      const base = 0.25 * secondsPerBeat;
      const swung = step % 2 === 0 ? base * (1 + state.swing / 100) : base * (1 - state.swing / 100);
      nextNoteTime += swung;
      step = (step + 1) % STEPS;
    }
  }

  function draw() {
    raf = requestAnimationFrame(draw);
    if (!ctx) return;
    let current = -1;
    while (queue.length && queue[0].time < ctx.currentTime) current = queue.shift().step;
    if (current !== -1 && current !== state.drawStep) {
      state.drawStep = current;
      paintPlayhead();
    }
  }

  function start() {
    audio();
    nextNoteTime = ctx.currentTime + 0.06;
    step = 0;
    queue = [];
    timer = setInterval(tick, 25);
    raf = requestAnimationFrame(draw);
    state.playing = true;
    bus.nowPlaying = { title: 'Studio pattern', artist: state.bpm + ' BPM', playing: true };
    paintTransport();
  }

  function stop() {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    timer = 0; raf = 0; queue = [];
    state.playing = false;
    state.drawStep = -1;
    bus.nowPlaying = { title: 'Studio pattern', artist: 'Stopped', playing: false };
    paintTransport();
    paintPlayhead();
  }

  const toggle = () => (state.playing ? stop() : start());
  bus.on('transport:toggle', toggle);

  /* --- auditioning ------------------------------------------------------ */
  function audition(fn) {
    const c = audio();
    fn(c, c.currentTime, masterGain);
  }

  /* --- UI --------------------------------------------------------------- */
  const playBtn = h('button.st-play', { 'aria-label': 'Play or stop', onclick: toggle });
  const bpmVal = h('span.st-bpm');
  const stepVal = h('span.st-step');
  const drumsEl = h('div.st-drums');
  const rollEl = h('div.st-roll');

  const slider = (label, min, max, value, onInput, format) => {
    const out = h('span.st-num');
    const input = h('input.slider', {
      type: 'range', min, max, value,
      style: { '--p': ((value - min) / (max - min)) * 100 + '%' },
      oninput: (e) => {
        const v = Number(e.target.value);
        e.target.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%');
        out.textContent = format ? format(v) : v;
        onInput(v);
      },
    });
    out.textContent = format ? format(value) : value;
    return h('div.st-ctl', h('span.st-lab', label), input, out);
  };

  const transport = h('div.st-transport',
    playBtn,
    h('div.st-group',
      h('button.tb-btn', { 'aria-label': 'Slower', onclick: () => setBpm(state.bpm - 2) }, glyph('minus', 14)),
      h('div.st-bpm-wrap', bpmVal, h('span.st-lab', 'BPM')),
      h('button.tb-btn', { 'aria-label': 'Faster', onclick: () => setBpm(state.bpm + 2) }, glyph('plus', 14)),
    ),
    h('div.st-group', h('span.st-lab', 'Step'), stepVal),
    slider('Swing', 0, 40, state.swing, (v) => { state.swing = v; save(); }, (v) => v + '%'),
    slider('Volume', 0, 100, Math.round(state.master * 100), (v) => {
      state.master = v / 100;
      if (masterGain && ctx) masterGain.gain.setTargetAtTime(state.master, ctx.currentTime, 0.02);
      save();
    }, (v) => v + '%'),
    h('div.tb-spacer'),
    h('button.btn', { onclick: () => randomise() }, glyph('shuffle', 13), 'Random'),
    h('button.btn', { onclick: () => clearAll() }, glyph('trash', 13), 'Clear'),
  );

  fill(win.bodyEl, h('div.st-root.scroll',
    transport,
    h('section.st-panel', h('div.st-panel-h', glyph('waveform', 13), 'Drum machine'), drumsEl),
    h('section.st-panel', h('div.st-panel-h', glyph('music', 13), 'Piano roll'), rollEl),
    h('p.st-foot', 'Every sound is synthesised live — no samples. Timing comes from a Web Audio lookahead scheduler, so the groove holds even while the interface is busy.'),
  ));

  function setBpm(v) {
    state.bpm = clamp(Math.round(v), 60, 200);
    bpmVal.textContent = state.bpm;
    save();
  }

  function paintTransport() {
    fill(playBtn, glyph(state.playing ? 'pause' : 'play', 20, { fill: true }));
    playBtn.classList.toggle('on', state.playing);
    bpmVal.textContent = state.bpm;
  }

  function paintPlayhead() {
    win.bodyEl.querySelectorAll('[data-step]').forEach((cell) => {
      cell.classList.toggle('cur', Number(cell.dataset.step) === state.drawStep);
    });
    stepVal.textContent = state.drawStep >= 0 ? String(state.drawStep + 1).padStart(2, '0') + ' / 16' : '— / 16';
  }

  function paintDrums() {
    fill(drumsEl, ...DRUMS.map((d) => h('div.st-row',
      h('div.st-row-head',
        h('button.st-mute' + (state.mutes[d.id] ? '' : '.on'), {
          'aria-label': 'Mute ' + d.label,
          onclick: () => { state.mutes[d.id] = !state.mutes[d.id]; save(); paintDrums(); },
        }),
        h('span.st-name', d.label),
      ),
      h('div.st-cells', ...state.pattern.drums[d.id].map((onNow, i) =>
        h('button.st-pad' + (onNow ? '.on' : '') + (i % 4 === 0 ? '.beat' : ''), {
          dataset: { step: i },
          'aria-label': d.label + ' step ' + (i + 1),
          onclick: () => {
            state.pattern.drums[d.id][i] = !onNow;
            if (!onNow) audition((c, t, out) => VOICES[d.id](c, t, out, 0.9, noiseBuf));
            save();
            paintDrums();
          },
        }))),
    )));
    paintPlayhead();
  }

  function paintRoll() {
    fill(rollEl, ...SCALE.slice().reverse().map((note, ri) => {
      const row = SCALE.length - 1 - ri;
      return h('div.st-row',
        h('div.st-row-head', h('span.st-note', note.n)),
        h('div.st-cells', ...state.pattern.lead[row].map((onNow, i) =>
          h('button.st-cell' + (onNow ? '.on' : '') + (i % 4 === 0 ? '.beat' : ''), {
            dataset: { step: i },
            'aria-label': note.n + ' step ' + (i + 1),
            onclick: () => {
              state.pattern.lead[row][i] = !onNow;
              if (!onNow) audition((c, t, out) => synthNote(c, t, out, note.f, 0.85));
              save();
              paintRoll();
            },
          }))),
      );
    }));
    paintPlayhead();
  }

  function clearAll() {
    state.pattern = { drums: Object.fromEntries(DRUMS.map((d) => [d.id, empty()])), lead: SCALE.map(() => empty()) };
    save(); paintDrums(); paintRoll();
  }

  function randomise() {
    const chance = (p) => empty().map(() => Math.random() < p);
    state.pattern = {
      drums: {
        kick: empty().map((_, i) => i % 4 === 0 || Math.random() < 0.12),
        snare: empty().map((_, i) => i % 8 === 4),
        hat: chance(0.55),
        clap: chance(0.1),
        tom: chance(0.08),
      },
      lead: SCALE.map(() => chance(0.08)),
    };
    save(); paintDrums(); paintRoll();
  }

  win.api.transport = { start, stop, toggle };
  win.api.randomise = randomise;
  win.api.clear = clearAll;

  on(win.el, 'keydown', (e) => {
    if (e.target.matches('input')) return;
    if (e.key === ' ') { e.preventDefault(); toggle(); }
  });

  paintTransport();
  paintDrums();
  paintRoll();

  return () => {
    stop();
    if (ctx) ctx.close().catch(() => {});
    bus.nowPlaying = null;
  };
}

export function menus(win) {
  return [
    {
      label: 'Transport',
      items: [
        { label: 'Play / Stop', key: 'Space', action: () => win?.api.transport?.toggle() },
      ],
    },
    {
      label: 'Pattern',
      items: [
        { label: 'Randomise', action: () => win?.api.randomise?.() },
        { label: 'Clear', action: () => win?.api.clear?.() },
      ],
    },
  ];
}
