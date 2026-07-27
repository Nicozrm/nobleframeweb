/* ============================================================================
   Calculator

   Full keyboard support, a running tape, and correct chained-operator
   behaviour: pressing "=" repeatedly repeats the last operation, which is what
   every physical calculator does and most software ones get wrong.
   ========================================================================== */

import { h, fill, on } from '../core/dom.js';
import { play } from '../core/sound.js';

const KEYS = [
  ['clear', 'sign', 'percent', 'divide'],
  ['7', '8', '9', 'multiply'],
  ['4', '5', '6', 'subtract'],
  ['1', '2', '3', 'add'],
  ['0', 'decimal', 'equals'],
];

const GLYPHS = {
  clear: 'AC', sign: '+/−', percent: '%', divide: '÷',
  multiply: '×', subtract: '−', add: '+', equals: '=', decimal: '.',
};

const OPS = {
  add: (a, b) => a + b,
  subtract: (a, b) => a - b,
  multiply: (a, b) => a * b,
  divide: (a, b) => a / b,
};

export function launch(win) {
  const state = {
    display: '0',
    accumulator: null,
    pending: null,
    lastOperand: null,
    lastOp: null,
    fresh: true,
  };

  const tape = [];
  const displayEl = h('div.cl-display', { 'aria-live': 'polite' });
  const tapeEl = h('div.cl-tape');
  const padEl = h('div.cl-pad');

  fill(win.bodyEl, h('div.cl-root', tapeEl, displayEl, padEl));

  const format = (n) => {
    if (!isFinite(n)) return 'Error';
    const abs = Math.abs(n);
    if (abs >= 1e12 || (abs < 1e-9 && n !== 0)) return n.toExponential(6);
    const rounded = Math.round(n * 1e10) / 1e10;
    return String(rounded);
  };

  function paint() {
    displayEl.textContent = state.display;
    // Shrink the type as the number grows so it never overflows the window.
    const len = state.display.length;
    displayEl.style.fontSize = len > 12 ? '26px' : len > 9 ? '32px' : '42px';
    fill(tapeEl, ...tape.slice(-4).map((line) => h('div', line)));
    padEl.querySelectorAll('.cl-key.op').forEach((k) => {
      k.classList.toggle('armed', state.pending === k.dataset.key && state.fresh);
    });
  }

  function digit(d) {
    if (state.fresh) { state.display = d === '.' ? '0.' : d; state.fresh = false; }
    else if (d === '.') { if (!state.display.includes('.')) state.display += '.'; }
    else state.display = state.display === '0' ? d : state.display + d;
    paint();
  }

  function applyPending(value) {
    if (state.pending && state.accumulator != null) {
      const result = OPS[state.pending](state.accumulator, value);
      tape.push(`${format(state.accumulator)} ${GLYPHS[state.pending]} ${format(value)} = ${format(result)}`);
      return result;
    }
    return value;
  }

  function operator(op) {
    const value = parseFloat(state.display);
    if (state.pending && !state.fresh) {
      const result = applyPending(value);
      state.accumulator = result;
      state.display = format(result);
    } else {
      state.accumulator = value;
    }
    state.pending = op;
    state.fresh = true;
    paint();
  }

  function equals() {
    const value = parseFloat(state.display);
    if (state.pending) {
      state.lastOp = state.pending;
      state.lastOperand = value;
      const result = applyPending(value);
      state.display = format(result);
      state.accumulator = result;
      state.pending = null;
    } else if (state.lastOp && state.lastOperand != null) {
      // Repeat the previous operation, like a desk calculator.
      const result = OPS[state.lastOp](parseFloat(state.display), state.lastOperand);
      tape.push(`${state.display} ${GLYPHS[state.lastOp]} ${format(state.lastOperand)} = ${format(result)}`);
      state.display = format(result);
    }
    state.fresh = true;
    paint();
  }

  function press(key) {
    play('tick');
    if (/^\d$/.test(key)) return digit(key);
    switch (key) {
      case 'decimal': return digit('.');
      case 'clear':
        Object.assign(state, { display: '0', accumulator: null, pending: null, lastOp: null, lastOperand: null, fresh: true });
        tape.length = 0;
        return paint();
      case 'sign':
        state.display = state.display.startsWith('-') ? state.display.slice(1) : '-' + state.display;
        return paint();
      case 'percent':
        state.display = format(parseFloat(state.display) / 100);
        return paint();
      case 'backspace':
        state.display = state.display.length > 1 ? state.display.slice(0, -1) : '0';
        if (state.display === '-') state.display = '0';
        return paint();
      case 'equals': return equals();
      default:
        if (OPS[key]) return operator(key);
    }
    return undefined;
  }

  KEYS.forEach((rowKeys) => {
    rowKeys.forEach((key) => {
      const isOp = !!OPS[key] || key === 'equals';
      const isMod = ['clear', 'sign', 'percent'].includes(key);
      const el = h('button.cl-key' + (isOp ? '.op' : '') + (isMod ? '.mod' : '') + (key === '0' ? '.wide' : ''), {
        dataset: { key },
        'aria-label': GLYPHS[key] || key,
        onclick: () => press(key),
      }, GLYPHS[key] || key);
      padEl.appendChild(el);
    });
  });

  const KEYMAP = {
    '/': 'divide', '*': 'multiply', 'x': 'multiply', '-': 'subtract', '+': 'add',
    '=': 'equals', 'Enter': 'equals', '.': 'decimal', ',': 'decimal',
    'Backspace': 'backspace', 'Escape': 'clear', 'c': 'clear', '%': 'percent',
  };

  on(win.el, 'keydown', (e) => {
    const key = /^\d$/.test(e.key) ? e.key : KEYMAP[e.key];
    if (!key) return;
    e.preventDefault();
    press(key);
    // Flash the on-screen key so typing has visible feedback.
    const el = padEl.querySelector(`[data-key="${key}"]`);
    if (el) { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 110); }
  });

  paint();
  return () => {};
}

export function menus(win) {
  return [
    {
      label: 'Edit',
      items: [
        {
          label: 'Copy Result', key: '⌘C',
          action: () => navigator.clipboard?.writeText(win?.el.querySelector('.cl-display')?.textContent || '').catch(() => {}),
        },
        { label: 'Clear', key: '⎋', action: () => win?.el.querySelector('[data-key="clear"]')?.click() },
      ],
    },
  ];
}
