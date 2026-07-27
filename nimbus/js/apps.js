/* ============================================================================
   NIMBUS — applications

   Every app is a plain object: identity, a default size, and a `launch(win)`
   that fills `win.bodyEl` and may return a cleanup function. Nothing here
   knows about the window manager beyond that contract.
   ========================================================================== */

import {
  h, fill, on, bus, prefs, fs, icon, appTile, fileIcon,
  formatSize, formatDate, applyChrome, clamp,
} from './core.js';
import { wm } from './windows.js';

/* ---------------------------------------------------------------------------
   Shared controls
   -------------------------------------------------------------------------*/

const toolbarButton = (label, glyph, fn, { disabled = false } = {}) =>
  h('button.tb-btn', {
    type: 'button', title: label, 'aria-label': label, disabled,
    onclick: fn,
  }, icon(glyph, 16), h('span.tb-label', label));

const iconButton = (label, glyph, fn) =>
  h('button.icon-btn', { type: 'button', title: label, 'aria-label': label, onclick: fn },
    icon(glyph, 16));

function toggle(label, description, get, set) {
  const knob = h('span.sw-knob');
  const sw = h('button.switch', {
    type: 'button',
    role: 'switch',
    'aria-checked': String(!!get()),
    'aria-label': label,
    onclick() {
      set(!get());
      this.setAttribute('aria-checked', String(!!get()));
      this.classList.toggle('on', !!get());
    },
  }, knob);
  sw.classList.toggle('on', !!get());

  return h('div.setting-row',
    h('div.setting-text', h('span', label), description && h('small', description)),
    sw,
  );
}

/* ---------------------------------------------------------------------------
   File Explorer
   -------------------------------------------------------------------------*/

const QUICK = [
  { name: 'Desktop', path: 'Desktop', glyph: 'monitor' },
  { name: 'Documents', path: 'Documents', glyph: 'notepad' },
  { name: 'Downloads', path: 'Downloads', glyph: 'arrowUp' },
  { name: 'Pictures', path: 'Pictures', glyph: 'photos' },
  { name: 'Music', path: 'Music', glyph: 'volume' },
  { name: 'Videos', path: 'Videos', glyph: 'monitor' },
];

const explorer = {
  id: 'explorer',
  name: 'File Explorer',
  icon: 'folder',
  colour: 'linear-gradient(160deg,#ffd166,#e8a33d)',
  size: [940, 620],

  launch(win, arg) {
    let path = typeof arg === 'string' ? arg : 'Documents';
    let view = 'icons';
    let selected = null;

    const crumbs = h('div.crumbs');
    const grid = h('div.ex-items.scroll', { tabindex: 0 });
    const status = h('div.ex-status');
    const side = h('nav.ex-side.scroll', { 'aria-label': 'Quick access' });

    const history = [path];
    let at = 0;

    const go = (next, record = true) => {
      if (fs.resolve(next)?.kind !== 'dir') return;
      path = next;
      if (record) {
        history.splice(at + 1);
        history.push(next);
        at = history.length - 1;
      }
      selected = null;
      render();
    };

    const back = () => { if (at > 0) { at--; go(history[at], false); } };
    const forward = () => { if (at < history.length - 1) { at++; go(history[at], false); } };
    const up = () => go(fs.dirname(path) || '');

    const backBtn = iconButton('Back', 'chevronLeft', back);
    const fwdBtn = iconButton('Forward', 'chevronRight', forward);
    const upBtn = iconButton('Up', 'arrowUp', up);

    const openItem = (item) => {
      if (item.kind === 'dir') return go(item.path);
      bus.emit('open:file', { path: item.path });
    };

    function renderSide() {
      fill(side,
        h('div.side-title', 'Quick access'),
        ...QUICK.map((q) =>
          h('button.side-item' + (path === q.path ? '.on' : ''), {
            type: 'button',
            onclick: () => go(q.path),
          }, icon(q.glyph, 16), h('span', q.name))),
        h('div.side-title', 'This PC'),
        h('button.side-item' + (path === '' ? '.on' : ''), {
          type: 'button', onclick: () => go(''),
        }, icon('monitor', 16), h('span', 'Local Disk (C:)')),
      );
    }

    function renderCrumbs() {
      const parts = fs.parts(path);
      fill(crumbs,
        h('button.crumb', { type: 'button', onclick: () => go('') }, 'This PC'),
        ...parts.flatMap((p, i) => [
          icon('chevronRight', 12, { weight: 2 }),
          h('button.crumb', {
            type: 'button',
            onclick: () => go(fs.join(parts.slice(0, i + 1))),
          }, p),
        ]),
      );
    }

    function render() {
      renderSide();
      renderCrumbs();

      backBtn.disabled = at === 0;
      fwdBtn.disabled = at >= history.length - 1;
      upBtn.disabled = !path;

      win.setTitle(fs.basename(path) || 'This PC');

      const items = fs.list(path);
      grid.className = 'ex-items scroll as-' + view;

      if (!items.length) {
        fill(grid, h('div.empty', icon('folder', 40, { weight: 1.2 }), h('p', 'This folder is empty')));
      } else if (view === 'list') {
        fill(grid,
          h('div.list-head', h('span', 'Name'), h('span', 'Date modified'), h('span', 'Size')),
          ...items.map((item) => h('div.list-row' + (selected === item.name ? '.on' : ''), {
            tabindex: 0,
            onclick: () => { selected = item.name; render(); },
            ondblclick: () => openItem(item),
            onkeydown: (e) => { if (e.key === 'Enter') openItem(item); },
          },
            h('span.lr-name', fileIcon(item.name, item.kind, 18), h('span', item.name)),
            h('span', formatDate(item.modified)),
            h('span', item.kind === 'dir' ? '' : formatSize(item.size)),
          )),
        );
      } else {
        fill(grid, ...items.map((item) => h('button.ex-tile' + (selected === item.name ? '.on' : ''), {
          type: 'button',
          onclick: () => { selected = item.name; render(); },
          ondblclick: () => openItem(item),
          onkeydown: (e) => { if (e.key === 'Enter') openItem(item); },
        },
          h('span.ex-art', fileIcon(item.name, item.kind, 40)),
          h('span.ex-name', item.name),
        )));
      }

      const folders = items.filter((i) => i.kind === 'dir').length;
      fill(status,
        h('span', `${items.length} item${items.length === 1 ? '' : 's'}`),
        folders ? h('span', `${folders} folder${folders === 1 ? '' : 's'}`) : null,
        h('span.grow'),
        h('span', '/' + path),
      );
    }

    const newFolder = () => {
      const name = fs.uniqueName(path, 'New folder');
      fs.mkdir(fs.join([...fs.parts(path), name]));
      selected = name;
      render();
    };

    const newFile = () => {
      const name = fs.uniqueName(path, 'New Text Document.txt');
      fs.write(fs.join([...fs.parts(path), name]), '');
      selected = name;
      render();
    };

    const removeSelected = () => {
      if (!selected) return;
      fs.remove(fs.join([...fs.parts(path), selected]));
      selected = null;
      render();
    };

    const viewBtn = iconButton('Switch view', 'grid', () => {
      view = view === 'icons' ? 'list' : 'icons';
      viewBtn.replaceChildren(icon(view === 'icons' ? 'list' : 'grid', 16));
      render();
    });

    fill(win.bodyEl,
      h('div.ex-bar',
        h('div.ex-nav', backBtn, fwdBtn, upBtn),
        crumbs,
        h('span.grow'),
        viewBtn,
      ),
      h('div.ex-actions',
        toolbarButton('New folder', 'plus', newFolder),
        toolbarButton('New file', 'file', newFile),
        h('span.tb-sep'),
        toolbarButton('Delete', 'trash', removeSelected),
      ),
      h('div.ex-main', side, h('div.ex-content', grid, status)),
    );

    grid.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace') { e.preventDefault(); up(); }
      if (e.key === 'Delete') { e.preventDefault(); removeSelected(); }
    });

    win.api.setArg = (next) => go(String(next));
    render();

    return bus.on('fs:change', render);
  },
};

/* ---------------------------------------------------------------------------
   Notepad
   -------------------------------------------------------------------------*/

const notepad = {
  id: 'notepad',
  name: 'Notepad',
  icon: 'notepad',
  colour: 'linear-gradient(160deg,#7fd1ff,#3b8fd4)',
  size: [820, 580],

  launch(win, arg) {
    let path = typeof arg === 'string' ? arg : null;
    let dirty = false;

    const area = h('textarea.np-area.selectable', {
      spellcheck: false,
      'aria-label': 'Document text',
      value: path ? (fs.read(path) ?? '') : '',
      oninput: () => { dirty = true; retitle(); updateStatus(); },
      onkeydown: (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
        if (e.key === 'Tab') {
          e.preventDefault();
          const { selectionStart: s, selectionEnd: t } = area;
          area.setRangeText('\t', s, t, 'end');
          dirty = true; retitle();
        }
      },
    });

    const status = h('div.np-status');

    const retitle = () => win.setTitle((dirty ? '*' : '') + (path ? fs.basename(path) : 'Untitled') + ' — Notepad');

    const updateStatus = () => {
      const text = area.value;
      const upto = text.slice(0, area.selectionStart);
      const line = upto.split('\n').length;
      const col = upto.length - upto.lastIndexOf('\n');
      fill(status,
        h('span', `Ln ${line}, Col ${col}`),
        h('span.grow'),
        h('span', `${text.length} characters`),
        h('span', `${text.split(/\s+/).filter(Boolean).length} words`),
      );
    };

    function save() {
      if (!path) {
        const name = fs.uniqueName('Documents', 'Untitled.txt');
        path = 'Documents/' + name;
      }
      fs.write(path, area.value);
      dirty = false;
      retitle();
      bus.emit('toast', { title: 'Saved', body: path, app: 'notepad' });
    }

    fill(win.bodyEl,
      h('div.np-bar',
        toolbarButton('New', 'plus', () => {
          path = null; area.value = ''; dirty = false; retitle(); updateStatus();
        }),
        toolbarButton('Save', 'check', save),
        h('span.tb-sep'),
        toolbarButton('Open', 'folder', () => bus.emit('open:app', { id: 'explorer', arg: 'Documents' })),
      ),
      area,
      status,
    );

    on(area, 'click', updateStatus);
    on(area, 'keyup', updateStatus);

    win.api.setArg = (next) => {
      path = String(next);
      area.value = fs.read(path) ?? '';
      dirty = false;
      retitle();
      updateStatus();
    };

    retitle();
    updateStatus();
    setTimeout(() => area.focus(), 60);
  },
};

/* ---------------------------------------------------------------------------
   Terminal
   -------------------------------------------------------------------------*/

const terminal = {
  id: 'terminal',
  name: 'Terminal',
  icon: 'terminal',
  colour: 'linear-gradient(160deg,#3c3c46,#1e1e26)',
  size: [860, 520],
  mica: false,

  launch(win) {
    let cwd = '';
    const out = h('div.term-out.scroll.selectable');
    const input = h('input.term-in', {
      spellcheck: false, autocomplete: 'off', 'aria-label': 'Command',
    });
    const promptEl = h('span.term-prompt');

    const history = [];
    let at = -1;

    const setPrompt = () => { promptEl.textContent = `C:\\${cwd.replace(/\//g, '\\')}>`; };

    const print = (text, cls = '') => {
      out.appendChild(h('div.term-line' + (cls ? '.' + cls : ''), text));
      out.scrollTop = out.scrollHeight;
    };

    const resolveArg = (arg) => (arg?.startsWith('/') ? arg.slice(1) : fs.join([...fs.parts(cwd), ...fs.parts(arg)]));

    const COMMANDS = {
      help: () => [
        'Available commands:',
        '  help              this list',
        '  dir, ls           list the current directory',
        '  cd <dir>          change directory (.. to go up)',
        '  type, cat <file>  print a file',
        '  echo <text>       print text',
        '  mkdir <name>      create a directory',
        '  del, rm <name>    delete a file or directory',
        '  write <f> <text>  write text to a file',
        '  tree              show the directory tree',
        '  date              current date and time',
        '  ver               version information',
        '  cls, clear        clear the screen',
      ],

      dir: () => {
        const items = fs.list(cwd);
        if (!items.length) return ['  (empty)'];
        return [
          ` Directory of C:\\${cwd.replace(/\//g, '\\')}`,
          '',
          ...items.map((i) =>
            `${new Date(i.modified).toLocaleDateString()}  ` +
            (i.kind === 'dir' ? '<DIR>         ' : String(i.size ?? 0).padStart(10) + '    ') +
            i.name),
          '',
          `${items.filter((i) => i.kind === 'file').length} File(s)  ${items.filter((i) => i.kind === 'dir').length} Dir(s)`,
        ];
      },

      cd: (arg) => {
        if (!arg || arg === '\\' || arg === '/') { cwd = ''; setPrompt(); return []; }
        if (arg === '..') { cwd = fs.dirname(cwd); setPrompt(); return []; }
        const next = resolveArg(arg);
        if (fs.resolve(next)?.kind !== 'dir') return ['The system cannot find the path specified.'];
        cwd = next;
        setPrompt();
        return [];
      },

      type: (arg) => {
        if (!arg) return ['The syntax of the command is incorrect.'];
        const body = fs.read(resolveArg(arg));
        return body == null ? ['The system cannot find the file specified.'] : body.split(/\r?\n/);
      },

      echo: (arg) => [arg ?? ''],

      mkdir: (arg) => {
        if (!arg) return ['The syntax of the command is incorrect.'];
        return fs.mkdir(resolveArg(arg)) ? [] : ['A subdirectory or file already exists.'];
      },

      del: (arg) => {
        if (!arg) return ['The syntax of the command is incorrect.'];
        return fs.remove(resolveArg(arg)) ? [] : ['Could not find the file specified.'];
      },

      write: (arg) => {
        const at = (arg || '').indexOf(' ');
        if (at < 1) return ['Usage: write <file> <text>'];
        fs.write(resolveArg(arg.slice(0, at)), arg.slice(at + 1));
        return [];
      },

      tree: () => {
        const lines = [`C:\\${cwd.replace(/\//g, '\\')}`];
        const walk = (p, prefix) => {
          const items = fs.list(p);
          items.forEach((item, i) => {
            const last = i === items.length - 1;
            lines.push(prefix + (last ? '└── ' : '├── ') + item.name);
            if (item.kind === 'dir') walk(item.path, prefix + (last ? '    ' : '│   '));
          });
        };
        walk(cwd, '');
        return lines;
      },

      date: () => [new Date().toString()],
      ver: () => ['', 'Nimbus [Version 1.0.0]', ''],
    };

    COMMANDS.ls = COMMANDS.dir;
    COMMANDS.cat = COMMANDS.type;
    COMMANDS.rm = COMMANDS.del;

    function run(line) {
      const trimmed = line.trim();
      print(promptEl.textContent + ' ' + line, 'echo');
      if (!trimmed) return;

      history.unshift(trimmed);
      at = -1;

      const space = trimmed.indexOf(' ');
      const name = (space < 0 ? trimmed : trimmed.slice(0, space)).toLowerCase();
      const arg = space < 0 ? '' : trimmed.slice(space + 1).trim();

      if (name === 'cls' || name === 'clear') { out.textContent = ''; return; }
      if (name === 'exit') { wm.close(win); return; }

      const command = COMMANDS[name];
      if (!command) {
        print(`'${name}' is not recognised as an internal or external command.`, 'err');
        return;
      }
      try {
        for (const l of command(arg)) print(l);
      } catch (err) {
        print(String(err && err.message || err), 'err');
      }
    }

    on(input, 'keydown', (e) => {
      if (e.key === 'Enter') {
        const line = input.value;
        input.value = '';
        run(line);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (at < history.length - 1) input.value = history[++at] || '';
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        input.value = at > 0 ? history[--at] : (at = -1, '');
      } else if (e.key === 'l' && e.ctrlKey) {
        e.preventDefault();
        out.textContent = '';
      }
    });

    fill(win.bodyEl,
      h('div.term-root', out, h('div.term-row', promptEl, input)),
    );

    setPrompt();
    print('Nimbus [Version 1.0.0]');
    print('Everything here lives in your browser. Type help for commands.');
    print('');

    on(win.bodyEl, 'click', () => input.focus());
    setTimeout(() => input.focus(), 60);
  },
};

/* ---------------------------------------------------------------------------
   Calculator
   -------------------------------------------------------------------------*/

const calculator = {
  id: 'calc',
  name: 'Calculator',
  icon: 'calc',
  colour: 'linear-gradient(160deg,#8fd5a6,#3f9f6a)',
  size: [360, 540],
  singleton: true,

  launch(win) {
    let current = '0';
    let stored = null;
    let pending = null;
    let fresh = true;

    const display = h('div.calc-display', h('div.calc-expr'), h('div.calc-value', '0'));

    const show = () => {
      display.querySelector('.calc-value').textContent = current;
      display.querySelector('.calc-expr').textContent =
        pending ? `${trim(stored)} ${SYMBOL[pending]}` : '';
    };

    const SYMBOL = { add: '+', sub: '−', mul: '×', div: '÷' };
    const trim = (n) => {
      if (!isFinite(n)) return 'Cannot divide by zero';
      const s = Number(n.toPrecision(12)).toString();
      return s.length > 16 ? Number(n).toExponential(8) : s;
    };

    const digit = (d) => {
      if (fresh) { current = d === '.' ? '0.' : d; fresh = false; }
      else if (d === '.' && current.includes('.')) return;
      else if (current === '0' && d !== '.') current = d;
      else current += d;
      show();
    };

    const evaluate = () => {
      const a = parseFloat(stored);
      const b = parseFloat(current);
      switch (pending) {
        case 'add': return a + b;
        case 'sub': return a - b;
        case 'mul': return a * b;
        case 'div': return b === 0 ? Infinity : a / b;
        default: return b;
      }
    };

    const operator = (op) => {
      if (pending && !fresh) current = trim(evaluate());
      stored = parseFloat(current);
      pending = op;
      fresh = true;
      show();
    };

    const equals = () => {
      if (!pending) return;
      current = trim(evaluate());
      stored = null;
      pending = null;
      fresh = true;
      show();
    };

    const unary = (fn) => { current = trim(fn(parseFloat(current))); fresh = true; show(); };
    const clearAll = () => { current = '0'; stored = null; pending = null; fresh = true; show(); };

    const key = (label, action, cls = '') =>
      h('button.calc-key' + (cls ? '.' + cls : ''), { type: 'button', onclick: action }, label);

    fill(win.bodyEl,
      h('div.calc-root',
        display,
        h('div.calc-pad',
          key('%', () => unary((n) => n / 100)),
          key('CE', () => { current = '0'; fresh = true; show(); }),
          key('C', clearAll),
          key('⌫', () => {
            current = current.length > 1 ? current.slice(0, -1) : '0';
            if (current === '-') current = '0';
            show();
          }),

          key('¹⁄ₓ', () => unary((n) => 1 / n)),
          key('x²', () => unary((n) => n * n)),
          key('√x', () => unary(Math.sqrt)),
          key('÷', () => operator('div'), 'op'),

          key('7', () => digit('7'), 'num'),
          key('8', () => digit('8'), 'num'),
          key('9', () => digit('9'), 'num'),
          key('×', () => operator('mul'), 'op'),

          key('4', () => digit('4'), 'num'),
          key('5', () => digit('5'), 'num'),
          key('6', () => digit('6'), 'num'),
          key('−', () => operator('sub'), 'op'),

          key('1', () => digit('1'), 'num'),
          key('2', () => digit('2'), 'num'),
          key('3', () => digit('3'), 'num'),
          key('+', () => operator('add'), 'op'),

          key('±', () => unary((n) => -n), 'num'),
          key('0', () => digit('0'), 'num'),
          key('.', () => digit('.'), 'num'),
          key('=', equals, 'eq'),
        ),
      ),
    );

    const keys = { '/': 'div', '*': 'mul', '-': 'sub', '+': 'add' };
    const onKey = (e) => {
      if (wm.focusedWindow() !== win) return;
      if (/^[0-9.]$/.test(e.key)) { digit(e.key); e.preventDefault(); }
      else if (keys[e.key]) { operator(keys[e.key]); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === '=') { equals(); e.preventDefault(); }
      else if (e.key === 'Backspace') {
        current = current.length > 1 ? current.slice(0, -1) : '0';
        show(); e.preventDefault();
      } else if (e.key === 'Escape') { clearAll(); e.preventDefault(); }
    };

    show();
    return on(window, 'keydown', onKey);
  },
};

/* ---------------------------------------------------------------------------
   Photos — a gallery of generated gradients, so it has something to show
   without shipping image files.
   -------------------------------------------------------------------------*/

export const WALLPAPERS = [
  { name: 'Bloom', css: 'radial-gradient(120% 90% at 22% 18%, #3f6bd8 0%, #23408f 42%, #101a3c 100%)' },
  { name: 'Ember', css: 'radial-gradient(120% 100% at 78% 14%, #f0834a 0%, #a33b4e 46%, #2a1030 100%)' },
  { name: 'Meadow', css: 'radial-gradient(110% 90% at 30% 80%, #58c08a 0%, #1f7a63 45%, #0c2b32 100%)' },
  { name: 'Dusk', css: 'linear-gradient(160deg, #6a4fd0 0%, #3c2c7a 45%, #16122e 100%)' },
  { name: 'Glacier', css: 'linear-gradient(155deg, #a8d8f0 0%, #5b93c4 45%, #24405e 100%)' },
  { name: 'Graphite', css: 'linear-gradient(150deg, #4a4a52 0%, #2a2a30 50%, #141418 100%)' },
];

const photos = {
  id: 'photos',
  name: 'Photos',
  icon: 'photos',
  colour: 'linear-gradient(160deg,#c88ce8,#7a45b8)',
  size: [900, 620],

  launch(win) {
    let index = 0;
    const stage = h('div.ph-stage');
    const strip = h('div.ph-strip.scroll');

    const show = () => {
      const w = WALLPAPERS[index];
      fill(stage, h('div.ph-image', { style: { background: w.css } }));
      win.setTitle(w.name + ' — Photos');
      strip.querySelectorAll('.ph-thumb').forEach((t, i) => t.classList.toggle('on', i === index));
    };

    const step = (d) => { index = (index + d + WALLPAPERS.length) % WALLPAPERS.length; show(); };

    fill(strip, ...WALLPAPERS.map((w, i) =>
      h('button.ph-thumb', {
        type: 'button', 'aria-label': w.name,
        style: { background: w.css },
        onclick: () => { index = i; show(); },
      })));

    fill(win.bodyEl,
      h('div.ph-bar',
        toolbarButton('Previous', 'chevronLeft', () => step(-1)),
        toolbarButton('Next', 'chevronRight', () => step(1)),
        h('span.grow'),
        toolbarButton('Set as wallpaper', 'palette', () => {
          prefs.set('wallpaper', index);
          bus.emit('toast', { title: 'Wallpaper changed', body: WALLPAPERS[index].name, app: 'photos' });
        }),
      ),
      stage,
      strip,
    );

    show();
  },
};

/* ---------------------------------------------------------------------------
   Browser — a chrome-only browser. There is no network here and no iframe to
   a real site; it renders a small set of built-in pages so the app is honest
   about what it is rather than showing a broken frame.
   -------------------------------------------------------------------------*/

const PAGES = {
  'nimbus://home': {
    title: 'Home',
    render: () => h('div.page',
      h('h1', 'Nimbus'),
      h('p.lede', 'A desktop environment that runs entirely in your browser.'),
      h('div.page-cards',
        ...[
          ['About Nimbus', 'What this is and how it is put together.', 'nimbus://about'],
          ['Keyboard shortcuts', 'Every key the shell listens for.', 'nimbus://keys'],
          ['Privacy', 'What is stored and where.', 'nimbus://privacy'],
        ].map(([title, body, href]) => h('a.page-card', {
          href: '#', onclick: (e) => { e.preventDefault(); bus.emit('browser:go', href); },
        }, h('h3', title), h('p', body))),
      ),
    ),
  },

  'nimbus://about': {
    title: 'About',
    render: () => h('div.page',
      h('h1', 'About Nimbus'),
      h('p', 'Nimbus is an original desktop environment built for the browser. ' +
             'No framework, no build step, no dependencies and no server.'),
      h('h2', 'What is in it'),
      h('p', 'A window manager with drag, eight-way resize, Aero snap and snap ' +
             'layouts. A centred taskbar with running indicators and a system ' +
             'tray. A Start menu, quick settings, a notification centre and ' +
             'Task View. Seven applications over a file system that persists ' +
             'to this device.'),
      h('h2', 'Not affiliated'),
      h('p', 'Nimbus is not affiliated with, endorsed by or connected to ' +
             'Microsoft Corporation or any other operating-system vendor. It ' +
             'is an independent piece of work that takes visual inspiration ' +
             'from contemporary desktop design. Every icon, layout and line of ' +
             'code here was written for this project.'),
    ),
  },

  'nimbus://keys': {
    title: 'Keyboard shortcuts',
    render: () => h('div.page',
      h('h1', 'Keyboard shortcuts'),
      h('table.page-table',
        h('tbody', ...[
          ['Win', 'Open or close Start'],
          ['Win + D', 'Show the desktop'],
          ['Win + E', 'File Explorer'],
          ['Win + A', 'Quick settings'],
          ['Win + N', 'Notification centre'],
          ['Win + Tab', 'Task View'],
          ['Win + ← / →', 'Snap the active window left or right'],
          ['Win + ↑ / ↓', 'Maximise or restore'],
          ['Alt + Tab', 'Switch window'],
          ['Alt + F4', 'Close the active window'],
          ['Esc', 'Dismiss whatever is open'],
        ].map(([k, d]) => h('tr', h('td', h('kbd', k)), h('td', d)))),
      ),
    ),
  },

  'nimbus://privacy': {
    title: 'Privacy',
    render: () => h('div.page',
      h('h1', 'Privacy'),
      h('p', 'There is no server. Nothing you do here is transmitted anywhere.'),
      h('h2', 'What is stored'),
      h('p', 'Your preferences and your files are kept in this browser\'s local ' +
             'storage, under the keys nimbus:prefs and nimbus:fs. Clearing site ' +
             'data removes both. Nothing is stored anywhere else.'),
      h('h2', 'What is not'),
      h('p', 'No analytics, no cookies, no accounts, no network requests to ' +
             'anything other than the files that make up this page.'),
    ),
  },
};

const browser = {
  id: 'browser',
  name: 'Browser',
  icon: 'browser',
  colour: 'linear-gradient(160deg,#5ac8f0,#1c7fbf)',
  size: [980, 660],

  launch(win) {
    let url = 'nimbus://home';
    const history = [url];
    let at = 0;

    const bar = h('input.br-url', {
      value: url, spellcheck: false, 'aria-label': 'Address',
      onkeydown: (e) => { if (e.key === 'Enter') go(bar.value.trim()); },
    });
    const view = h('div.br-view.scroll.selectable');

    const backBtn = iconButton('Back', 'chevronLeft', () => { if (at > 0) { at--; render(history[at]); } });
    const fwdBtn = iconButton('Forward', 'chevronRight', () => { if (at < history.length - 1) { at++; render(history[at]); } });

    function render(next) {
      url = next;
      bar.value = url;
      backBtn.disabled = at === 0;
      fwdBtn.disabled = at >= history.length - 1;

      const page = PAGES[url];
      if (page) {
        fill(view, page.render());
        win.setTitle(page.title + ' — Browser');
      } else {
        fill(view, h('div.page.page-error',
          icon('info', 40, { weight: 1.3 }),
          h('h1', 'This page cannot be reached'),
          h('p', `Nimbus has no network. ${url} is not one of its built-in pages.`),
          h('p.muted', 'Try nimbus://home.'),
          h('button.btn.accent', { type: 'button', onclick: () => go('nimbus://home') }, 'Go home'),
        ));
        win.setTitle('Cannot reach this page — Browser');
      }
      view.scrollTop = 0;
    }

    function go(next) {
      if (!next) return;
      if (!next.includes('://')) next = 'nimbus://' + next.replace(/^\/+/, '');
      history.splice(at + 1);
      history.push(next);
      at = history.length - 1;
      render(next);
    }

    fill(win.bodyEl,
      h('div.br-bar',
        backBtn, fwdBtn,
        iconButton('Reload', 'refresh', () => render(url)),
        h('div.br-field', icon('shield', 14), bar),
      ),
      view,
    );

    win.api.setArg = (next) => go(String(next));
    render(url);

    return bus.on('browser:go', go);
  },
};

/* ---------------------------------------------------------------------------
   Settings
   -------------------------------------------------------------------------*/

const ACCENTS = [
  ['Blue', '0,120,212'], ['Teal', '0,153,153'], ['Green', '16,137,62'],
  ['Purple', '135,100,184'], ['Pink', '227,0,140'], ['Red', '218,59,1'],
  ['Orange', '202,80,16'], ['Gold', '169,124,20'],
];

const settings = {
  id: 'settings',
  name: 'Settings',
  icon: 'settings',
  colour: 'linear-gradient(160deg,#9aa4b2,#5c6675)',
  size: [960, 660],
  singleton: true,

  launch(win, arg) {
    let page = typeof arg === 'string' ? arg : 'personalisation';

    const nav = h('nav.set-nav.scroll', { 'aria-label': 'Settings sections' });
    const content = h('div.set-content.scroll');

    const PAGES_ = {
      personalisation: {
        name: 'Personalisation', glyph: 'palette',
        render: () => [
          h('h1', 'Personalisation'),

          h('section.card',
            h('h2', 'Colour mode'),
            h('div.seg', ...[['System', 'system'], ['Light', 'light'], ['Dark', 'dark']].map(([label, v]) =>
              h('button.seg-btn' + (prefs.get('theme') === v ? '.on' : ''), {
                type: 'button',
                onclick: () => { prefs.set('theme', v); applyChrome(); render(); },
              }, label))),
          ),

          h('section.card',
            h('h2', 'Accent colour'),
            h('div.swatches', ...ACCENTS.map(([name, rgb]) =>
              h('button.swatch' + (prefs.get('accent') === rgb ? '.on' : ''), {
                type: 'button', title: name, 'aria-label': name,
                style: { background: `rgb(${rgb})` },
                onclick: () => { prefs.set('accent', rgb); applyChrome(); render(); },
              }))),
          ),

          h('section.card',
            h('h2', 'Background'),
            h('div.wall-grid', ...WALLPAPERS.map((w, i) =>
              h('button.wall' + (Number(prefs.get('wallpaper')) === i ? '.on' : ''), {
                type: 'button', 'aria-label': w.name,
                style: { background: w.css },
                onclick: () => { prefs.set('wallpaper', i); render(); },
              }, h('span', w.name)))),
          ),

          h('section.card',
            toggle('Transparency effects', 'Blur behind windows, menus and the taskbar',
              () => prefs.get('transparency'),
              (v) => { prefs.set('transparency', v); applyChrome(); }),
            toggle('Animation effects', 'Motion when windows open, close and snap',
              () => prefs.get('animations'),
              (v) => { prefs.set('animations', v); applyChrome(); }),
          ),
        ],
      },

      taskbar: {
        name: 'Taskbar', glyph: 'apps',
        render: () => [
          h('h1', 'Taskbar'),
          h('section.card',
            h('h2', 'Alignment'),
            h('div.seg', ...[['Centre', 'center'], ['Left', 'left']].map(([label, v]) =>
              h('button.seg-btn' + (prefs.get('taskbarAlign') === v ? '.on' : ''), {
                type: 'button',
                onclick: () => { prefs.set('taskbarAlign', v); render(); },
              }, label))),
          ),
          h('section.card',
            h('p.muted', 'The taskbar shows every running app and pins the ones you ' +
              'use most. Right-click a taskbar button to pin or unpin it.'),
          ),
        ],
      },

      system: {
        name: 'System', glyph: 'monitor',
        render: () => [
          h('h1', 'System'),
          h('section.card',
            h('div.about-row', h('span', 'Edition'), h('b', 'Nimbus')),
            h('div.about-row', h('span', 'Version'), h('b', '1.0.0')),
            h('div.about-row', h('span', 'Renderer'), h('b', 'Your browser')),
            h('div.about-row', h('span', 'Backend'), h('b', 'None — everything is local')),
            h('div.about-row', h('span', 'Display'), h('b', `${screen.width} × ${screen.height}`)),
          ),
          h('section.card',
            h('h2', 'Storage'),
            h('p.muted', 'Files and preferences are kept in this browser under ' +
              'nimbus:fs and nimbus:prefs. Nothing leaves this device.'),
            h('div.btn-row',
              h('button.btn', {
                type: 'button',
                onclick: () => {
                  fs.reset();
                  bus.emit('toast', { title: 'Files reset', body: 'The starter files are back.', app: 'settings' });
                },
              }, 'Reset files'),
              h('button.btn', {
                type: 'button',
                onclick: () => {
                  prefs.reset();
                  applyChrome();
                  render();
                  bus.emit('toast', { title: 'Settings reset', body: 'Defaults restored.', app: 'settings' });
                },
              }, 'Reset settings'),
            ),
          ),
        ],
      },

      about: {
        name: 'About', glyph: 'info',
        render: () => [
          h('h1', 'About Nimbus'),
          h('section.card',
            h('p', 'An original desktop environment that runs entirely in the ' +
                   'browser. No framework, no build step, no dependencies, no server.'),
            h('p.muted', 'Not affiliated with, endorsed by or connected to Microsoft ' +
                         'Corporation or any other operating-system vendor.'),
            h('div.btn-row',
              h('button.btn.accent', {
                type: 'button',
                onclick: () => bus.emit('open:app', { id: 'browser', arg: 'nimbus://about' }),
              }, 'Read more'),
            ),
          ),
        ],
      },
    };

    function render() {
      fill(nav, ...Object.entries(PAGES_).map(([id, p]) =>
        h('button.set-nav-item' + (page === id ? '.on' : ''), {
          type: 'button',
          onclick: () => { page = id; render(); },
        }, icon(p.glyph, 16), h('span', p.name))));

      fill(content, ...PAGES_[page].render());
      content.scrollTop = 0;
      win.setTitle(PAGES_[page].name + ' — Settings');
    }

    fill(win.bodyEl, h('div.set-root', nav, content));
    win.api.setArg = (next) => { if (PAGES_[next]) { page = next; render(); } };
    render();
  },
};

/* ---------------------------------------------------------------------------
   Clock
   -------------------------------------------------------------------------*/

const clock = {
  id: 'clock',
  name: 'Clock',
  icon: 'clock',
  colour: 'linear-gradient(160deg,#6ab0f5,#2b62b8)',
  size: [520, 480],
  singleton: true,

  launch(win) {
    const face = h('div.clk-face');
    const digits = h('div.clk-digits');
    const date = h('div.clk-date');

    const hand = (cls) => h('div.clk-hand.' + cls);
    const hours = hand('h');
    const minutes = hand('m');
    const seconds = hand('s');

    fill(face,
      ...Array.from({ length: 12 }, (_, i) =>
        h('span.clk-tick', { style: { transform: `rotate(${i * 30}deg)` } })),
      hours, minutes, seconds,
      h('span.clk-pin'),
    );

    const tick = () => {
      const now = new Date();
      const s = now.getSeconds() + now.getMilliseconds() / 1000;
      const m = now.getMinutes() + s / 60;
      const hr = (now.getHours() % 12) + m / 60;
      seconds.style.transform = `rotate(${s * 6}deg)`;
      minutes.style.transform = `rotate(${m * 6}deg)`;
      hours.style.transform = `rotate(${hr * 30}deg)`;
      digits.textContent = now.toLocaleTimeString();
      date.textContent = now.toLocaleDateString(undefined, {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
      });
    };

    fill(win.bodyEl, h('div.clk-root', face, digits, date));
    tick();
    const timer = setInterval(tick, 1000 / 4);
    return () => clearInterval(timer);
  },
};

/* ---------------------------------------------------------------------------
   Registry
   -------------------------------------------------------------------------*/

export const APPS = [explorer, browser, notepad, terminal, calculator, photos, settings, clock];

export const registry = Object.fromEntries(APPS.map((a) => [a.id, a]));

/** Taskbar pins, in order. */
export const DEFAULT_PINS = ['explorer', 'browser', 'notepad', 'terminal', 'settings'];

/** The Start menu's pinned grid. */
export const START_PINS = ['explorer', 'browser', 'notepad', 'terminal', 'calc', 'photos', 'settings', 'clock'];

export { toolbarButton, iconButton, toggle };
