/* ============================================================================
   Notes — the text editor

   Edits the same files everything else sees. Saves are debounced rather than
   explicit: a document editor that can lose work because you forgot ⌘S is a
   document editor with a bug.
   ========================================================================== */

import { h, fill, on, debounce, fmtBytes } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { glyph, fileIcon } from '../core/icons.js';
import { play } from '../core/sound.js';
import { fs } from '../core/fs.js';
import { contextMenu } from '../shell/menus.js';
import { promptSheet, confirmSheet } from '../shell/dialogs.js';

const ROOT = ['Documents'];

export function launch(win) {
  const state = {
    path: win.arg ? fs.toParts(win.arg) : null,
    preview: false,
    dirty: false,
  };

  const list = h('aside.sidebar');
  const editor = h('textarea.nt-editor.selectable', {
    spellcheck: 'false',
    placeholder: 'Write something…',
    'aria-label': 'Document body',
  });
  const previewEl = h('div.nt-preview.scroll.selectable.hidden');
  const status = h('div.nt-status');
  const main = h('div.nt-main', editor, previewEl, status);

  fill(win.bodyEl, list, main);

  const previewBtn = h('button.tb-btn', {
    'aria-label': 'Toggle preview', title: 'Preview',
    onclick: () => togglePreview(),
  }, glyph('eye', 16));

  fill(win.toolbarEl,
    h('button.tb-btn', { 'aria-label': 'New note', title: 'New note', onclick: () => newNote() }, glyph('plus', 16)),
    h('button.tb-btn', { 'aria-label': 'Delete note', title: 'Delete', onclick: () => deleteNote() }, glyph('trash', 16)),
    h('div.tb-sep'),
    previewBtn,
    h('div.tb-spacer'),
  );

  /* --- documents ------------------------------------------------------- */
  function documents() {
    if (!fs.exists(ROOT)) fs.mkdir(ROOT);
    return fs.walk(ROOT).filter((f) => fs.isText(f.name));
  }

  function paintList() {
    const docs = documents();
    fill(list,
      h('div.sb-title', 'Documents'),
      ...(docs.length
        ? docs.map((doc) => h('button.sb-item' + (state.path?.join('/') === doc.path.join('/') ? '.on' : ''), {
            onclick: () => openDoc(doc.path),
            oncontextmenu: (e) => contextMenu(e, [
              { label: 'Open', action: () => openDoc(doc.path) },
              { label: 'Rename…', action: () => renameDoc(doc.path) },
              '-',
              { label: 'Move to Trash', action: () => { openDoc(doc.path); deleteNote(); } },
            ]),
          },
            h('span.sb-ico', fileIcon(doc.name, 'file', 15)),
            h('span.sb-label', doc.name),
          ))
        : [h('div', { style: { padding: '10px 8px', color: 'var(--text-3)', fontSize: 'var(--t-sm)' } }, 'No documents yet')]),
    );
  }

  function openDoc(path) {
    flush();
    state.path = fs.toParts(path);
    const body = fs.readFile(state.path);
    editor.value = body ?? '';
    win.setTitle(state.path[state.path.length - 1]);
    state.dirty = false;
    paintList();
    paintStatus();
    renderPreview();
    editor.focus();
  }

  async function newNote() {
    const name = await promptSheet('New note', { value: 'untitled.md', win });
    if (!name) return;
    const path = [...ROOT, fs.uniqueName(ROOT, name)];
    fs.writeFile(path, '');
    openDoc(path);
    play('click');
  }

  async function renameDoc(path) {
    const parts = fs.toParts(path);
    const next = await promptSheet('Rename document', { value: parts[parts.length - 1], win });
    if (!next) return;
    fs.rename(parts, next);
    if (state.path?.join('/') === parts.join('/')) {
      state.path = [...parts.slice(0, -1), next];
      win.setTitle(next);
    }
    paintList();
  }

  async function deleteNote() {
    if (!state.path) return;
    const name = state.path[state.path.length - 1];
    const ok = await confirmSheet('Move “' + name + '” to Trash?', 'You can restore it from the Trash.', { danger: true, confirmLabel: 'Move to Trash', win });
    if (!ok) return;
    if (!fs.exists(['Trash'])) fs.mkdir(['Trash']);
    fs.move(state.path, ['Trash']);
    state.path = null;
    editor.value = '';
    win.setTitle('Notes');
    play('trash');
    paintList();
    paintStatus();
  }

  /* --- saving ---------------------------------------------------------- */
  const save = debounce(() => {
    if (!state.path) return;
    fs.writeFile(state.path, editor.value);
    state.dirty = false;
    paintStatus();
  }, 450);

  function flush() {
    if (state.path && state.dirty) fs.writeFile(state.path, editor.value);
    state.dirty = false;
  }

  on(editor, 'input', () => {
    state.dirty = true;
    save();
    paintStatus();
    if (state.preview) renderPreview();
  });

  // Tab inserts a tab rather than leaving the field — expected in an editor.
  on(editor, 'keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b, value } = editor;
      editor.value = value.slice(0, a) + '  ' + value.slice(b);
      editor.selectionStart = editor.selectionEnd = a + 2;
      state.dirty = true;
      save();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      flush();
      paintStatus();
      play('click');
    }
  });

  /* --- markdown preview ------------------------------------------------ */
  /* A deliberately small renderer: headings, bold, italic, inline code,
     fenced code, lists, quotes, rules and links. Everything is escaped first,
     so a document can never inject markup into the app. */
  function markdown(src) {
    const esc = (s) => s.replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const lines = esc(src).split('\n');
    const out = [];
    let inCode = false;
    let listType = null;

    const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };

    for (const raw of lines) {
      if (/^```/.test(raw)) {
        closeList();
        out.push(inCode ? '</code></pre>' : '<pre><code>');
        inCode = !inCode;
        continue;
      }
      if (inCode) { out.push(raw + '\n'); continue; }

      if (/^\s*$/.test(raw)) { closeList(); continue; }
      if (/^---+$/.test(raw)) { closeList(); out.push('<hr>'); continue; }

      const heading = raw.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        closeList();
        const level = heading[1].length;
        out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
        continue;
      }
      const quote = raw.match(/^&gt;\s?(.*)$/);
      if (quote) { closeList(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }

      const ul = raw.match(/^\s*[-*+]\s+(.*)$/);
      const ol = raw.match(/^\s*\d+\.\s+(.*)$/);
      if (ul || ol) {
        const want = ul ? 'ul' : 'ol';
        if (listType !== want) { closeList(); out.push(`<${want}>`); listType = want; }
        const text = (ul || ol)[1];
        const task = text.match(/^\[([ xX])\]\s+(.*)$/);
        out.push(task
          ? `<li class="task"><input type="checkbox" disabled ${task[1].toLowerCase() === 'x' ? 'checked' : ''}> ${inline(task[2])}</li>`
          : `<li>${inline(text)}</li>`);
        continue;
      }

      closeList();
      out.push(`<p>${inline(raw)}</p>`);
    }
    closeList();
    if (inCode) out.push('</code></pre>');
    return out.join('');

    function inline(s) {
      return s
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|\W)\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, label, href) =>
          /^(https?:|omega:|#)/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>` : label);
    }
  }

  function renderPreview() {
    if (!state.preview) return;
    previewEl.innerHTML = markdown(editor.value);
  }

  function togglePreview() {
    state.preview = !state.preview;
    previewBtn.classList.toggle('on', state.preview);
    previewEl.classList.toggle('hidden', !state.preview);
    editor.classList.toggle('split', state.preview);
    renderPreview();
  }

  /* --- status ---------------------------------------------------------- */
  function paintStatus() {
    const text = editor.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    fill(status,
      h('span', state.path ? fs.toPath(state.path) : 'No document'),
      h('span.spacer'),
      h('span.dim', `${words} words · ${text.length} chars · ${fmtBytes(text.length * 2)}`),
      h('span.dim', { style: { marginLeft: '10px' } }, state.dirty ? 'Saving…' : 'Saved'),
    );
  }

  win.api.setArg = (arg) => { if (arg) openDoc(fs.toParts(arg)); };

  const off = fs.onChange(paintList);
  paintList();

  if (state.path && fs.exists(state.path)) openDoc(state.path);
  else {
    const first = documents()[0];
    if (first) openDoc(first.path);
    else paintStatus();
  }

  return () => { flush(); off(); };
}

export function menus(win) {
  const editor = () => win?.el.querySelector('.nt-editor');
  return [
    {
      label: 'File',
      items: [
        { label: 'New Note', key: '⌘N', action: () => win?.toolbarEl.querySelector('.tb-btn')?.click() },
        { label: 'Save', key: '⌘S', action: () => editor()?.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true })) },
        '-',
        { label: 'Open in Files', action: () => bus.emit('open:app', { id: 'files', arg: 'Documents' }) },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', key: '⌘Z', action: () => { editor()?.focus(); document.execCommand('undo'); } },
        { label: 'Redo', key: '⇧⌘Z', action: () => { editor()?.focus(); document.execCommand('redo'); } },
        '-',
        { label: 'Select All', key: '⌘A', action: () => editor()?.select() },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Preview', action: () => win?.toolbarEl.querySelectorAll('.tb-btn')[2]?.click() },
      ],
    },
  ];
}
