/* ============================================================================
   Terminal

   A small shell over the virtual filesystem: real path resolution, history,
   tab completion and a command set that actually mutates the same tree the
   Files window is showing.
   ========================================================================== */

import { h, fill, on } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, ACCENTS } from '../core/store.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { registry } from './registry.js';
import { wm } from '../shell/windows.js';

const BANNER = [
  'Omega Shell 1.0 — type `help` for the command list.',
  '',
];

export function launch(win) {
  let cwd = fs.toParts(win.arg || 'Documents');
  if (!fs.isDir(cwd)) cwd = [];

  const history = [];
  let historyIndex = -1;
  let draft = '';

  const output = h('div.tm-out');
  const input = h('input.tm-input', {
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
    'aria-label': 'Terminal input',
  });
  const promptEl = h('span.tm-prompt');
  const line = h('div.tm-line', promptEl, input);
  const root = h('div.tm-root.scroll', { onclick: () => input.focus() }, output, line);

  fill(win.bodyEl, root);

  const prompt = () => `omega:${fs.toPath(cwd).replace(/^\/$/, '~')} $`;
  const refreshPrompt = () => { promptEl.textContent = prompt(); };

  function write(text, cls = '') {
    const el = h('div.tm-row' + (cls ? '.' + cls : ''));
    el.textContent = text;
    output.appendChild(el);
    root.scrollTop = root.scrollHeight;
    return el;
  }
  const writeAll = (lines, cls) => lines.forEach((l) => write(l, cls));

  BANNER.forEach((l) => write(l, 'dim'));

  /* ---- path helpers -------------------------------------------------- */
  function resolveArg(arg) {
    if (!arg) return cwd.slice();
    if (arg === '~') return [];
    if (arg.startsWith('/')) return fs.toParts(arg);
    const parts = cwd.slice();
    for (const seg of arg.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return parts;
  }

  /* ---- commands ------------------------------------------------------- */
  const COMMANDS = {
    help() {
      const names = Object.keys(COMMANDS).sort();
      write('Available commands:');
      // Three columns, aligned — a wall of one-per-line is unreadable.
      for (let i = 0; i < names.length; i += 4) {
        write('  ' + names.slice(i, i + 4).map((n) => n.padEnd(12)).join(''));
      }
      write('');
      write('Paths accept ~, .. and absolute forms. Tab completes.', 'dim');
    },

    ls(args) {
      const showAll = args.includes('-a');
      const long = args.includes('-l');
      const target = resolveArg(args.find((a) => !a.startsWith('-')));
      if (!fs.exists(target)) return write('ls: no such directory: ' + fs.toPath(target), 'err');
      if (!fs.isDir(target)) return write(target[target.length - 1]);

      const items = fs.list(target).filter((i) => showAll || !i.name.startsWith('.'));
      if (!items.length) return;
      if (long) {
        items.forEach((i) => write(
          (i.kind === 'dir' ? 'd' : '-') +
          '  ' + String(i.kind === 'dir' ? i.size + ' items' : i.size * 2 + ' B').padEnd(12) +
          new Date(i.modified).toLocaleDateString().padEnd(12) +
          i.name));
      } else {
        write(items.map((i) => i.name + (i.kind === 'dir' ? '/' : '')).join('   '));
      }
    },

    cd(args) {
      const target = resolveArg(args[0] || '~');
      if (!fs.isDir(target)) return write('cd: not a directory: ' + fs.toPath(target), 'err');
      cwd = target;
      refreshPrompt();
    },

    pwd() { write(fs.toPath(cwd) || '/'); },

    cat(args) {
      if (!args[0]) return write('cat: missing file', 'err');
      const body = fs.readFile(resolveArg(args[0]));
      if (body == null) return write('cat: no such file: ' + args[0], 'err');
      body.split('\n').forEach((l) => write(l));
    },

    echo(args) {
      const text = args.join(' ');
      const m = text.match(/^(.*?)\s*>\s*(\S+)$/);
      if (m) {
        const path = resolveArg(m[2]);
        fs.writeFile(path, m[1].replace(/^["']|["']$/g, '') + '\n');
        return;
      }
      write(text.replace(/^["']|["']$/g, ''));
    },

    mkdir(args) {
      if (!args[0]) return write('mkdir: missing name', 'err');
      const path = resolveArg(args[0]);
      if (fs.exists(path)) return write('mkdir: already exists', 'err');
      fs.mkdir(path);
    },

    touch(args) {
      if (!args[0]) return write('touch: missing name', 'err');
      const path = resolveArg(args[0]);
      if (!fs.exists(path)) fs.writeFile(path, '');
    },

    rm(args) {
      const targets = args.filter((a) => !a.startsWith('-'));
      if (!targets.length) return write('rm: missing operand', 'err');
      targets.forEach((t) => {
        const path = resolveArg(t);
        if (!fs.exists(path)) return write('rm: no such file: ' + t, 'err');
        if (fs.isDir(path) && !args.includes('-r')) return write('rm: ' + t + ' is a directory (use -r)', 'err');
        fs.remove(path);
      });
    },

    mv(args) {
      if (args.length < 2) return write('mv: usage: mv <src> <dest>', 'err');
      const src = resolveArg(args[0]);
      const dest = resolveArg(args[1]);
      if (!fs.exists(src)) return write('mv: no such file', 'err');
      if (fs.isDir(dest)) fs.move(src, dest);
      else fs.rename(src, args[1].split('/').pop());
    },

    cp(args) {
      if (args.length < 2) return write('cp: usage: cp <src> <dest-dir>', 'err');
      const src = resolveArg(args[0]);
      const dest = resolveArg(args[1]);
      if (!fs.exists(src)) return write('cp: no such file', 'err');
      if (!fs.isDir(dest)) return write('cp: destination must be a directory', 'err');
      fs.move(src, dest, { copy: true });
    },

    tree(args) {
      const target = resolveArg(args[0]);
      const rec = (path, depth, prefix) => {
        if (depth > 4) return;
        const items = fs.list(path);
        items.forEach((item, i) => {
          const last = i === items.length - 1;
          write(prefix + (last ? '└── ' : '├── ') + item.name + (item.kind === 'dir' ? '/' : ''));
          if (item.kind === 'dir') rec(item.path, depth + 1, prefix + (last ? '    ' : '│   '));
        });
      };
      write(fs.toPath(target) || '/');
      rec(target, 0, '');
    },

    open(args) {
      if (!args[0]) return write('open: missing target', 'err');
      const name = args[0].replace(/^-a\s*/, '');
      if (registry[name]) { bus.emit('open:app', { id: name }); return write('Opening ' + registry[name].name + '…', 'dim'); }
      const path = resolveArg(args[0]);
      if (!fs.exists(path)) return write('open: not found: ' + args[0], 'err');
      bus.emit('open:file', { path });
      write('Opening ' + args[0] + '…', 'dim');
    },

    apps() { write(Object.keys(registry).join('   ')); },

    theme(args) {
      const v = args[0];
      if (!['light', 'dark', 'auto'].includes(v)) return write('theme: use light | dark | auto', 'err');
      prefs.set('theme', v);
      write('Theme set to ' + v, 'dim');
    },

    accent(args) {
      const v = (args[0] || '').toLowerCase();
      if (!ACCENTS[v]) return write('accent: one of ' + Object.keys(ACCENTS).join(', '), 'err');
      prefs.set('accent', v);
      write('Accent set to ' + ACCENTS[v].label, 'dim');
    },

    date() { write(new Date().toString()); },
    whoami() { write(prefs.get('userName')); },
    uname() { write('OmegaOS 1.0 (browser) — ' + navigator.platform); },

    df() {
      const used = fs.totalSize();
      write('Filesystem      Used      Type');
      write('omega:local     ' + (used / 1024).toFixed(1).padEnd(10) + 'KB  localStorage');
    },

    sysinfo() {
      const rows = [
        ['OS', 'Omega OS 1.0'],
        ['Host', navigator.platform || 'Browser'],
        ['Shell', 'omega-sh 1.0'],
        ['Engine', (navigator.userAgentData?.brands?.[0]?.brand) || navigator.vendor || 'Unknown'],
        ['Resolution', `${window.innerWidth}×${window.innerHeight}`],
        ['Theme', document.documentElement.dataset.theme],
        ['Accent', ACCENTS[prefs.get('accent')]?.label || '—'],
        ['Windows', String(wm.allWindows().length)],
        ['Spaces', String(wm.spaceCount())],
        ['Files', String(fs.walk([]).length)],
      ];
      write('');
      rows.forEach(([k, v]) => write('  ' + (k + ':').padEnd(13) + v));
      write('');
    },

    clear() { fill(output); },

    exit() { wm.close(win); },
  };

  COMMANDS.dir = COMMANDS.ls;
  COMMANDS.cls = COMMANDS.clear;

  /* ---- input handling -------------------------------------------------- */
  function run(raw) {
    const text = raw.trim();
    write(prompt() + ' ' + raw, 'echo');
    if (!text) return;

    history.unshift(raw);
    historyIndex = -1;

    // Support `a && b` chaining, which people try immediately.
    for (const segment of text.split('&&')) {
      const parts = segment.trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [];
      const cmd = parts.shift();
      if (!cmd) continue;
      const args = parts.map((p) => p.replace(/^"|"$/g, ''));
      const fn = COMMANDS[cmd];
      if (!fn) { write(cmd + ': command not found', 'err'); play('error'); break; }
      try { fn(args); } catch (err) { write(String(err.message || err), 'err'); }
    }
    root.scrollTop = root.scrollHeight;
  }

  function complete() {
    const value = input.value;
    const parts = value.split(' ');
    const token = parts[parts.length - 1];

    let options;
    if (parts.length === 1) {
      options = Object.keys(COMMANDS).filter((c) => c.startsWith(token));
    } else {
      const slash = token.lastIndexOf('/');
      const dirPart = slash > -1 ? token.slice(0, slash) : '';
      const namePart = slash > -1 ? token.slice(slash + 1) : token;
      const base = resolveArg(dirPart || '.');
      options = fs.list(base)
        .filter((i) => i.name.startsWith(namePart))
        .map((i) => (dirPart ? dirPart + '/' : '') + i.name + (i.kind === 'dir' ? '/' : ''));
    }

    if (!options.length) return;
    if (options.length === 1) {
      parts[parts.length - 1] = options[0];
      input.value = parts.join(' ');
    } else {
      // Extend to the longest shared prefix, then list the candidates.
      let prefix = options[0];
      for (const o of options) {
        while (!o.startsWith(prefix)) prefix = prefix.slice(0, -1);
      }
      if (prefix.length > token.length) {
        parts[parts.length - 1] = prefix;
        input.value = parts.join(' ');
      } else {
        write(prompt() + ' ' + value, 'echo');
        write(options.join('   '));
      }
    }
  }

  on(input, 'keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const value = input.value;
      input.value = '';
      run(value);
      return;
    }
    if (e.key === 'Tab') { e.preventDefault(); return complete(); }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (historyIndex === -1) draft = input.value;
      historyIndex = Math.min(historyIndex + 1, history.length - 1);
      if (history[historyIndex] != null) input.value = history[historyIndex];
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      historyIndex = Math.max(historyIndex - 1, -1);
      input.value = historyIndex === -1 ? draft : history[historyIndex];
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); fill(output); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'c') { write(prompt() + ' ' + input.value + '^C', 'echo'); input.value = ''; }
  });

  refreshPrompt();
  setTimeout(() => input.focus(), 60);
  win.setTitle('Terminal — ' + (cwd[cwd.length - 1] || 'omega'));
  return () => {};
}

export function menus(win) {
  return [
    {
      label: 'Shell',
      items: [
        { label: 'New Window', key: '⌘N', action: () => bus.emit('open:app', { id: 'terminal', fresh: true }) },
        { label: 'Clear', key: '⌃L', action: () => win?.el.querySelector('.tm-out') && fill(win.el.querySelector('.tm-out')) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Larger Text', action: () => bumpFont(win, 1) },
        { label: 'Smaller Text', action: () => bumpFont(win, -1) },
      ],
    },
  ];
}

function bumpFont(win, delta) {
  const root = win?.el.querySelector('.tm-root');
  if (!root) return;
  const size = parseFloat(getComputedStyle(root).fontSize) + delta;
  root.style.fontSize = Math.max(9, Math.min(22, size)) + 'px';
}
