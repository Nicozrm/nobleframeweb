/* ============================================================================
   Calendar — month and week views with locally stored events
   ========================================================================== */

import { h, fill, on } from '../core/dom.js';
import { vault } from '../core/store.js';
import { glyph } from '../core/icons.js';
import { play } from '../core/sound.js';
import { contextMenu } from '../shell/menus.js';
import { promptSheet, confirmSheet } from '../shell/dialogs.js';

const KEY = 'calendar-events';
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfWeek = (d) => {
  const out = new Date(d);
  out.setDate(out.getDate() - ((out.getDay() + 6) % 7));   // Monday-first
  out.setHours(0, 0, 0, 0);
  return out;
};
const sameDay = (a, b) => dayKey(a) === dayKey(b);

export function launch(win) {
  const state = {
    cursor: new Date(),
    selected: new Date(),
    view: 'month',
    events: vault.get(KEY, {}) || {},
  };

  const titleEl = h('div.ca-title');
  const gridEl = h('div.ca-grid');
  const listEl = h('div.ca-list.scroll');

  fill(win.bodyEl, h('div.ca-root',
    h('div.ca-main', titleEl, gridEl),
    h('aside.ca-side', listEl),
  ));

  const seg = h('div.seg',
    h('button', { onclick: () => setView('month') }, 'Month'),
    h('button', { onclick: () => setView('week') }, 'Week'),
  );

  fill(win.toolbarEl,
    h('button.tb-btn', { 'aria-label': 'Previous', onclick: () => shift(-1) }, glyph('chevronL', 16)),
    h('button.tb-btn', { 'aria-label': 'Next', onclick: () => shift(1) }, glyph('chevronR', 16)),
    h('button.btn', { onclick: () => { state.cursor = new Date(); state.selected = new Date(); paint(); } }, 'Today'),
    h('div.tb-spacer'),
    seg,
    h('button.tb-btn', { 'aria-label': 'New event', onclick: () => addEvent(state.selected) }, glyph('plus', 16)),
  );

  const save = () => vault.set(KEY, state.events);

  function setView(v) { state.view = v; paint(); play('click'); }

  function shift(delta) {
    const d = new Date(state.cursor);
    if (state.view === 'month') d.setMonth(d.getMonth() + delta);
    else d.setDate(d.getDate() + delta * 7);
    state.cursor = d;
    paint();
  }

  async function addEvent(date) {
    const text = await promptSheet('New event on ' + date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }), {
      placeholder: 'e.g. 14:00 Studio session', win,
    });
    if (!text) return;
    const key = dayKey(date);
    state.events[key] = [...(state.events[key] || []), { id: Date.now(), text }];
    save();
    play('click');
    paint();
  }

  async function removeEvent(date, id) {
    const key = dayKey(date);
    const ok = await confirmSheet('Delete this event?', '', { danger: true, confirmLabel: 'Delete', win });
    if (!ok) return;
    state.events[key] = (state.events[key] || []).filter((e) => e.id !== id);
    if (!state.events[key].length) delete state.events[key];
    save();
    paint();
  }

  const eventsOn = (d) => state.events[dayKey(d)] || [];

  /* --- grids ----------------------------------------------------------- */
  function monthGrid() {
    const year = state.cursor.getFullYear();
    const month = state.cursor.getMonth();
    const first = startOfWeek(new Date(year, month, 1));
    const today = new Date();

    const cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      .map((d) => h('div.ca-dow', d));

    for (let i = 0; i < 42; i++) {
      const date = new Date(first);
      date.setDate(first.getDate() + i);
      const outside = date.getMonth() !== month;
      const items = eventsOn(date);

      cells.push(h('div.ca-cell'
        + (outside ? '.out' : '')
        + (sameDay(date, today) ? '.today' : '')
        + (sameDay(date, state.selected) ? '.sel' : ''), {
        onclick: () => { state.selected = new Date(date); paint(); },
        ondblclick: () => addEvent(date),
        oncontextmenu: (e) => contextMenu(e, [
          { label: 'New Event…', action: () => addEvent(date) },
        ]),
      },
        h('span.ca-num', String(date.getDate())),
        h('div.ca-chips', ...items.slice(0, 3).map((ev) => h('span.ca-chip', ev.text))),
        items.length > 3 ? h('span.ca-more', '+' + (items.length - 3)) : null,
      ));
    }
    return cells;
  }

  function weekGrid() {
    const start = startOfWeek(state.cursor);
    const today = new Date();
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const items = eventsOn(date);
      cells.push(h('div.ca-wday'
        + (sameDay(date, today) ? '.today' : '')
        + (sameDay(date, state.selected) ? '.sel' : ''), {
        onclick: () => { state.selected = new Date(date); paint(); },
        ondblclick: () => addEvent(date),
      },
        h('div.ca-wday-head',
          h('span', date.toLocaleDateString(undefined, { weekday: 'short' })),
          h('b', String(date.getDate())),
        ),
        h('div.ca-wday-body', ...items.map((ev) => h('div.ca-chip.block', ev.text))),
      ));
    }
    return cells;
  }

  function paint() {
    seg.children[0].classList.toggle('on', state.view === 'month');
    seg.children[1].classList.toggle('on', state.view === 'week');

    if (state.view === 'month') {
      titleEl.textContent = state.cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      gridEl.className = 'ca-grid as-month';
      fill(gridEl, ...monthGrid());
    } else {
      const start = startOfWeek(state.cursor);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      titleEl.textContent = start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
        + ' – ' + end.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      gridEl.className = 'ca-grid as-week';
      fill(gridEl, ...weekGrid());
    }

    const items = eventsOn(state.selected);
    fill(listEl,
      h('div.ca-side-head',
        h('b', state.selected.toLocaleDateString(undefined, { weekday: 'long' })),
        h('span.dim', state.selected.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })),
      ),
      ...(items.length
        ? items.map((ev) => h('div.ca-event', {
            oncontextmenu: (e) => contextMenu(e, [
              { label: 'Delete', action: () => removeEvent(state.selected, ev.id) },
            ]),
          },
            h('span.ca-dot'),
            h('span', ev.text),
            h('button.tb-btn', {
              'aria-label': 'Delete event',
              onclick: () => removeEvent(state.selected, ev.id),
            }, glyph('x', 12)),
          ))
        : [h('div.ca-empty', 'Nothing planned')]),
      h('button.btn', { style: { marginTop: '12px' }, onclick: () => addEvent(state.selected) },
        glyph('plus', 13), 'Add event'),
    );

    win.setTitle('Calendar — ' + titleEl.textContent);
  }

  on(win.el, 'keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    const d = new Date(state.selected);
    if (e.key === 'ArrowRight') { d.setDate(d.getDate() + 1); }
    else if (e.key === 'ArrowLeft') { d.setDate(d.getDate() - 1); }
    else if (e.key === 'ArrowDown') { d.setDate(d.getDate() + 7); }
    else if (e.key === 'ArrowUp') { d.setDate(d.getDate() - 7); }
    else if (e.key === 'Enter') { e.preventDefault(); addEvent(state.selected); return; }
    else return;
    e.preventDefault();
    state.selected = d;
    state.cursor = d;
    paint();
  });

  paint();
  return () => {};
}

export function menus(win) {
  return [
    {
      label: 'View',
      items: [
        { label: 'Month', action: () => win?.toolbarEl.querySelector('.seg button:first-child')?.click() },
        { label: 'Week', action: () => win?.toolbarEl.querySelector('.seg button:last-child')?.click() },
        '-',
        { label: 'Today', action: () => win?.toolbarEl.querySelector('.btn')?.click() },
      ],
    },
  ];
}
