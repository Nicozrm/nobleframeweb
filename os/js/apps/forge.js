/* ============================================================================
   Forge — a live editor for omega-script

   A small declarative UI language with reactive state. The editor recompiles
   on every keystroke and keeps the last program that parsed, so a half-typed
   line never blanks the preview. State is reconciled rather than reset: values
   already on screen survive an edit, and only newly-declared variables get
   initialised — which is what makes editing a running program feel live.
   ========================================================================== */

import { h, fill, on, debounce } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { vault } from '../core/store.js';
import { glyph } from '../core/icons.js';
import { fs } from '../core/fs.js';
import { notify } from '../shell/control.js';

/* ---------------------------------------------------------------------------
   Lexer
   -------------------------------------------------------------------------*/
function lex(src) {
  const toks = [];
  let i = 0;
  const isIdStart = (c) => /[A-Za-z_]/.test(c);
  const isId = (c) => /[A-Za-z0-9_]/.test(c);

  while (i < src.length) {
    const c = src[i];
    if (c === '\n' || c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"') {
      let s = ''; i++;
      while (i < src.length && src[i] !== '"') s += src[i++];
      i++;
      toks.push({ t: 'str', v: s });
      continue;
    }
    if (/[0-9]/.test(c)) {
      let n = '';
      while (i < src.length && /[0-9.]/.test(src[i])) n += src[i++];
      toks.push({ t: 'num', v: parseFloat(n) });
      continue;
    }
    if (isIdStart(c)) {
      let s = '';
      while (i < src.length && isId(src[i])) s += src[i++];
      toks.push({ t: 'id', v: s });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['->', '>=', '<=', '==', '!=', '&&', '||'].includes(two)) { toks.push({ t: 'op', v: two }); i += 2; continue; }
    if ('{}()+-*/=<>:,.;'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    i++;
  }
  toks.push({ t: 'eof' });
  return toks;
}

/* ---------------------------------------------------------------------------
   Parser
   -------------------------------------------------------------------------*/
const PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6 };

function parse(src) {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const eat = (v) => {
    const t = toks[p];
    if (t && (t.v === v || t.t === v)) { p++; return t; }
    throw new Error(`expected “${v}” but found “${t ? (t.v ?? t.t) : 'end of input'}”`);
  };

  const prog = { title: 'App', states: [], nodes: [] };

  function expr() { return binary(0); }
  function binary(min) {
    let left = unary();
    while (peek() && peek().t === 'op' && PREC[peek().v] && PREC[peek().v] >= min) {
      const op = next().v;
      left = { k: 'bin', op, left, right: binary(PREC[op] + 1) };
    }
    return left;
  }
  function unary() {
    if (peek() && peek().t === 'op' && peek().v === '-') { next(); return { k: 'un', e: unary() }; }
    return primary();
  }
  function primary() {
    const t = peek();
    if (!t || t.t === 'eof') throw new Error('unexpected end of input');
    if (t.t === 'num') { next(); return { k: 'lit', v: t.v }; }
    if (t.t === 'str') { next(); return { k: 'lit', v: t.v }; }
    if (t.t === 'op' && t.v === '(') { next(); const e = expr(); eat(')'); return e; }
    if (t.t === 'id') {
      next();
      if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
      if (peek() && peek().t === 'op' && peek().v === '(') {
        next();
        const args = [];
        while (peek() && !(peek().t === 'op' && peek().v === ')')) {
          args.push(expr());
          if (peek() && peek().v === ',') next();
        }
        eat(')');
        return { k: 'call', name: t.v, args };
      }
      return { k: 'var', name: t.v };
    }
    throw new Error(`unexpected “${t.v ?? t.t}”`);
  }

  function statement() {
    const t = peek();
    if (t.t === 'id' && t.v === 'set') { next(); const name = eat('id').v; eat('='); return { s: 'set', name, e: expr() }; }
    if (t.t === 'id' && toks[p + 1] && toks[p + 1].v === '=') { const name = next().v; eat('='); return { s: 'set', name, e: expr() }; }
    return { s: 'expr', e: expr() };
  }

  function handlerBody() {
    if (peek() && peek().v === '{') {
      next();
      const stmts = [];
      while (peek() && !(peek().t === 'op' && peek().v === '}')) {
        stmts.push(statement());
        if (peek() && peek().v === ';') next();
      }
      eat('}');
      return stmts;
    }
    return [statement()];
  }

  function node() {
    const t = peek();
    if (t.t !== 'id') { next(); return null; }
    const kind = next().v;
    const n = { kind, props: {}, children: [], events: {} };

    if (peek() && peek().t === 'str') n.props.label = { k: 'lit', v: next().v };
    else if (peek() && peek().t === 'op' && peek().v === '(') { next(); n.props.label = expr(); eat(')'); }

    for (;;) {
      const q = peek();
      if (!q || q.t === 'eof') break;
      if (q.t === 'op' && q.v === '{') {
        next();
        while (peek() && !(peek().t === 'op' && peek().v === '}')) {
          const child = node();
          if (child) n.children.push(child);
        }
        eat('}');
        break;
      }
      if (q.t === 'id' && q.v === 'on') {
        next();
        const ev = eat('id').v;
        eat('->');
        n.events[ev] = handlerBody();
        continue;
      }
      if (q.t === 'id' && toks[p + 1] && toks[p + 1].t === 'op' && toks[p + 1].v === ':') {
        const key = next().v;
        eat(':');
        n.props[key] = peek().t === 'str' ? { k: 'lit', v: next().v } : expr();
        continue;
      }
      break;
    }
    return n;
  }

  while (peek() && peek().t !== 'eof') {
    const t = peek();
    if (t.t === 'id' && t.v === 'app') { next(); if (peek().t === 'str') prog.title = next().v; continue; }
    if (t.t === 'id' && t.v === 'state') { next(); const name = eat('id').v; eat('='); prog.states.push({ name, init: expr() }); continue; }
    const n = node();
    if (n) prog.nodes.push(n);
  }
  return prog;
}

/* ---------------------------------------------------------------------------
   Evaluator
   -------------------------------------------------------------------------*/
const FNS = {
  min: Math.min, max: Math.max, round: Math.round, floor: Math.floor,
  ceil: Math.ceil, abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow,
  random: () => Math.random(),
  str: (x) => String(x),
  len: (x) => (x == null ? 0 : String(x).length),
  upper: (x) => String(x).toUpperCase(),
  lower: (x) => String(x).toLowerCase(),
};

function evaluate(node, scope) {
  if (!node) return undefined;
  switch (node.k) {
    case 'lit': return node.v;
    case 'var': return scope[node.name];
    case 'un': return -evaluate(node.e, scope);
    case 'call': {
      const args = node.args.map((a) => evaluate(a, scope));
      if (node.name === 'notify') { scope.__notify?.(String(args[0]), args[1] != null ? String(args[1]) : ''); return null; }
      const fn = FNS[node.name];
      return fn ? fn(...args) : undefined;
    }
    case 'bin': {
      const l = evaluate(node.left, scope);
      const r = evaluate(node.right, scope);
      switch (node.op) {
        case '+': return (typeof l === 'string' || typeof r === 'string') ? String(l) + String(r) : l + r;
        case '-': return l - r;
        case '*': return l * r;
        case '/': return l / r;
        case '==': return l === r;
        case '!=': return l !== r;
        case '<': return l < r;
        case '>': return l > r;
        case '<=': return l <= r;
        case '>=': return l >= r;
        case '&&': return l && r;
        case '||': return l || r;
        default: return undefined;
      }
    }
    default: return undefined;
  }
}

/* ---------------------------------------------------------------------------
   Renderer
   -------------------------------------------------------------------------*/
function renderProgram(prog, state, setState, notifyFn) {
  const val = (e) => (e == null ? undefined : evaluate(e, state));

  const run = (stmts) => {
    const scope = { ...state, __notify: notifyFn };
    const patch = {};
    stmts.forEach((st) => {
      if (st.s === 'set') patch[st.name] = evaluate(st.e, { ...scope, ...patch });
      else evaluate(st.e, { ...scope, ...patch });
    });
    if (Object.keys(patch).length) setState(patch);
  };

  function build(n) {
    const label = n.props.label != null ? val(n.props.label) : undefined;
    const bound = n.props.bind != null ? val(n.props.bind) : undefined;
    const bindName = n.props.bind?.k === 'var' ? n.props.bind.name : null;
    const kids = () => n.children.map(build);

    switch (n.kind) {
      case 'app': case 'window': case 'column': case 'col':
        return h('div.fg-col', ...kids());
      case 'row':
        return h('div.fg-row', ...kids());
      case 'card': case 'noircard':
        return h('div.fg-card', ...kids());
      case 'grid': case 'reactivegrid': {
        const cols = n.props.cols != null ? Math.max(1, Math.round(val(n.props.cols))) : 2;
        return h('div.fg-grid', { style: { gridTemplateColumns: `repeat(${cols}, 1fr)` } }, ...kids());
      }
      case 'title': return h('div.fg-title', label != null ? String(label) : '');
      case 'text': return h('div.fg-text', label != null ? String(label) : (bound != null ? String(bound) : ''));
      case 'value': case 'big': return h('div.fg-big', bound != null ? String(bound) : String(label ?? ''));
      case 'livingvalue': {
        const el = h('div.fg-big.living', String(bound ?? label ?? ''));
        // Flash when the value changes between renders.
        queueMicrotask(() => {
          const prev = el.parentElement?.dataset.prev;
          if (prev !== undefined && prev !== el.textContent) {
            el.classList.add('pulse');
            setTimeout(() => el.classList.remove('pulse'), 420);
          }
        });
        return el;
      }
      case 'gauge': {
        const max = n.props.max != null ? val(n.props.max) : 100;
        const pct = Math.max(0, Math.min(100, max ? ((bound ?? 0) / max) * 100 : 0));
        return h('div.fg-gauge', h('i', { style: { width: pct + '%' } }));
      }
      case 'button': case 'goldbutton': case 'primary':
        return h('button.btn' + (n.kind === 'button' ? '' : '.primary'), {
          onclick: () => n.events.click && run(n.events.click),
        }, label != null ? String(label) : 'Button');
      case 'slider': {
        if (!bindName) return h('div.fg-warn', 'slider needs bind: <variable>');
        const min = n.props.min != null ? val(n.props.min) : 0;
        const max = n.props.max != null ? val(n.props.max) : 100;
        const stepSize = n.props.step != null ? val(n.props.step) : 1;
        const cur = state[bindName] ?? min;
        return h('div.fg-slider',
          h('input.slider', {
            type: 'range', min, max, step: stepSize, value: cur,
            style: { '--p': (((cur - min) / ((max - min) || 1)) * 100) + '%' },
            oninput: (e) => setState({ [bindName]: parseFloat(e.target.value) }),
          }),
          h('span.fg-num', (label != null ? String(label) + ' ' : '') + String(cur)),
        );
      }
      case 'toggle': {
        if (!bindName) return h('div.fg-warn', 'toggle needs bind: <variable>');
        const isOn = !!state[bindName];
        return h('label.fg-toggle',
          h('button.switch', {
            role: 'switch', 'aria-checked': String(isOn),
            onclick: () => setState({ [bindName]: !isOn }),
          }),
          h('span', label != null ? String(label) : ''),
        );
      }
      case 'spacer': return h('div', { style: { height: '10px' } });
      default: return h('div.fg-warn', 'unknown element: ' + n.kind);
    }
  }

  return h('div.fg-app', ...prog.nodes.map(build));
}

/* ---------------------------------------------------------------------------
   Samples
   -------------------------------------------------------------------------*/
const SAMPLES = {
  'Counter': `app "Counter"
state count = 0
state glow = 50
state live = true

card {
  title "Reactive components"
  livingvalue bind: count
  row {
    button "−" on click -> set count = count - 1
    primary "+ add" on click -> set count = count + 1
  }
  spacer
  text "glow"
  slider bind: glow min: 0 max: 100
  gauge bind: glow max: 100
  spacer
  toggle bind: live "live updates"
  text bind: str("live is ") + str(live)
}

grid cols: 3 {
  card { title "one" big bind: count }
  card { title "two" big bind: count * 2 }
  card { title "three" big bind: count * 3 }
}`,

  'Live edit': `# Edit this while it runs.
# The number below keeps its value; add a new
# state line and only that one initialises.
app "Live"
state taps = 0

card {
  title "Tap, then edit the source"
  livingvalue bind: taps
  primary "+1" on click -> set taps = taps + 1
  text "Change this label — taps survive."
}`,

  'Tip split': `app "Tip split"
state bill = 50
state tip = 18
state people = 2

card {
  title "Split the bill"
  text "Bill"
  slider bind: bill min: 0 max: 300 step: 5
  text "Tip %"
  slider bind: tip min: 0 max: 40
  text "People"
  slider bind: people min: 1 max: 12
  spacer
  title "Each pays"
  livingvalue bind: round((bill + bill * tip / 100) / people)
}`,

  'Reactor': `app "Reactor"
state energy = 30
state armed = false

card {
  title "Core"
  gauge bind: energy max: 100
  livingvalue bind: energy
  row {
    button "vent" on click -> set energy = max(0, energy - 10)
    primary "charge" on click -> { set energy = min(100, energy + 10); notify("Charged", str(energy)) }
  }
  spacer
  toggle bind: armed "containment"
  text bind: str("status: ") + str(armed)
}`,
};

const REFERENCE = [
  ['state x = 0', 'a reactive value'],
  ['card { … }', 'a panel container'],
  ['row { } / col { }', 'layout'],
  ['grid cols: 3 { }', 'grid layout'],
  ['title / text', 'headings and copy'],
  ['big bind: x', 'a large readout'],
  ['livingvalue bind: x', 'flashes when it changes'],
  ['gauge bind: x max: m', 'progress'],
  ['slider bind: x min: a max: b', 'two-way input'],
  ['toggle bind: flag "label"', 'boolean switch'],
  ['button / primary', 'actions'],
  ['on click -> set x = …', 'event handler'],
  ['notify("title", "body")', 'system notification'],
  ['min max round abs sqrt', 'built-in functions'],
];

/* ---------------------------------------------------------------------------
   App
   -------------------------------------------------------------------------*/
export function launch(win) {
  let source = win.arg && fs.exists(fs.toParts(win.arg))
    ? fs.readFile(fs.toParts(win.arg))
    : vault.get('forge-source', null) || SAMPLES.Counter;

  let program = safeParse(source) || { title: 'App', states: [], nodes: [] };
  let state = {};
  let error = null;

  const editor = h('textarea.fg-code.selectable.mono', {
    spellcheck: 'false',
    value: source,
    'aria-label': 'omega-script source',
  });
  const stage = h('div.fg-stage.scroll');
  const statusDot = h('span.fg-dot');
  const statusText = h('span', 'live');
  const errorBar = h('div.fg-error.hidden');
  const titleEl = h('span.fg-preview-title');

  const chips = h('div.fg-chips', ...Object.keys(SAMPLES).map((name) =>
    h('button.fg-chip', { onclick: () => load(SAMPLES[name]) }, name)));

  const reference = h('div.fg-ref.scroll',
    h('div.fg-ref-h', glyph('book', 13), 'Language reference'),
    ...REFERENCE.map(([code, desc]) => h('div.fg-ref-row', h('code.mono', code), h('span', desc))),
  );

  fill(win.bodyEl, h('div.fg-root',
    h('div.fg-editor',
      h('div.fg-bar',
        h('span.fg-brand', glyph('hammer', 15), 'Forge'),
        h('span.dim', { style: { marginLeft: 'auto', fontSize: 'var(--t-xs)' } }, 'omega-script · live reload'),
      ),
      chips,
      editor,
      reference,
    ),
    h('div.fg-preview',
      h('div.fg-bar',
        titleEl,
        h('span.spacer'),
        h('button.tb-btn', { title: 'Reset state', onclick: () => resetState() }, glyph('refresh', 14)),
        h('span.fg-status', statusDot, statusText),
      ),
      errorBar,
      stage,
    ),
  ));

  function safeParse(src) {
    try { return parse(src); } catch { return null; }
  }

  function reconcile(next) {
    // Preserve values already on screen; initialise only new declarations.
    const merged = {};
    for (const decl of next.states || []) {
      merged[decl.name] = decl.name in state
        ? state[decl.name]
        : (() => { try { return evaluate(decl.init, {}); } catch { return 0; } })();
    }
    state = merged;
  }

  function setState(patch) {
    state = { ...state, ...patch };
    paint();
  }

  function resetState() {
    state = {};
    reconcile(program);
    paint();
  }

  function paint() {
    titleEl.textContent = program.title;
    fill(stage, renderProgram(program, state, setState, (t, b) => notify({ title: t, body: b, app: 'forge' })));
  }

  const compile = debounce(() => {
    source = editor.value;
    vault.set('forge-source', source);
    try {
      program = parse(source);
      error = null;
      reconcile(program);
      paint();
      statusDot.classList.remove('bad');
      statusText.textContent = 'live';
      errorBar.classList.add('hidden');
      statusDot.classList.add('flash');
      setTimeout(() => statusDot.classList.remove('flash'), 300);
    } catch (err) {
      error = err.message;
      statusDot.classList.add('bad');
      statusText.textContent = 'syntax';
      errorBar.textContent = '⚠ ' + error + ' — still running the last version that parsed';
      errorBar.classList.remove('hidden');
    }
  }, 140);

  function load(text) {
    editor.value = text;
    state = {};
    compile();
  }

  on(editor, 'input', compile);
  on(editor, 'keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b, value } = editor;
      editor.value = value.slice(0, a) + '  ' + value.slice(b);
      editor.selectionStart = editor.selectionEnd = a + 2;
      compile();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveToDisk();
    }
  });

  function saveToDisk() {
    const name = (program.title || 'program').toLowerCase().replace(/\s+/g, '-') + '.omega';
    if (!fs.exists(['Documents'])) fs.mkdir(['Documents']);
    const path = ['Documents', fs.exists(['Documents', name]) ? name : fs.uniqueName(['Documents'], name)];
    fs.writeFile(path, editor.value);
    notify({ title: 'Saved', body: fs.toPath(path), app: 'forge' });
  }

  win.api.setArg = (arg) => {
    const parts = fs.toParts(arg);
    if (fs.exists(parts)) load(fs.readFile(parts) ?? '');
  };
  win.api.save = saveToDisk;
  win.api.load = load;

  reconcile(program);
  paint();
  win.setTitle('Forge — ' + program.title);
  return () => {};
}

export function menus(win) {
  return [
    {
      label: 'File',
      items: [
        { label: 'Save to Documents', key: '⌘S', action: () => win?.api.save?.() },
        '-',
        { label: 'Open in Files', action: () => bus.emit('open:app', { id: 'files', arg: 'Documents' }) },
      ],
    },
    {
      label: 'Samples',
      items: Object.keys(SAMPLES).map((name) => ({
        label: name,
        action: () => win?.api.load?.(SAMPLES[name]),
      })),
    },
  ];
}
