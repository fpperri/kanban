'use strict';
// The Time view's Calendar part on the page: up to seven days of the range at a time with a step of their own (one
// day on the phone), each day a column of the 24 hours with its notes as chips and blocks in the card's colour,
// the filled time behind them (dashed and fainter, tied to its note), and, while work time is on, the day's
// ranges as red lines. A drag of a note's edge sets its time or its duration; a drag of the far edge of a filled
// span makes the time logged; a red line is dragged with the pointer, by touch or by the arrow keys and changes
// that day only. The rules are time-calendar.js (and, under them, the regular Calendar's pure rules); this file
// draws them and never touches the regular Calendar's drawing or its drag code. Every save goes through
// ctx.save (time-parts.js), so each one says what it did and has its Undo.
//
// This script reads app.js's and the other page scripts' globals at the moment it runs, never when it loads: $,
// state, onPhoneLayout, isDragging, pendingDrops, openNotes, notesMenuOnLift, noteStartMin, noteChipRequest,
// noteUntimedRequest, noteHourRequest, noteQuarterMin, noteMoveTarget, noteMoveFields,
// hourLinesCss, timeTargetLabel, timeUi, renderTimeView, and time-view.js's timeEl and the time-*.js modules.

// What the part holds in this page: the board and range its window was made for, the first day showing, the day a
// part was sent to that the window has gone to, the grid's scroll, the context of the last draw, the drag in
// hand, the finger held on a note until it may move it, the line to focus once drawn, the saves of the keys in line
// and whether the click after a drag is to be swallowed.
const tcUi = { key: '', from: 0, seenDay: null, scrollTop: null, ctx: null, root: null, phone: null, drag: null, hold: null, escaped: null, refocus: null, chain: Promise.resolve(), suppress: false };

const TC_SCALE = kanbanTimeCalendar.tcScale();

function tcTargetKey(note) {
  return note.target ? (kanbanIds.idKey(note.target) || String(note.target)) : '';
}

function tcNoteName(note) {
  return note.target ? timeTargetLabel(tcTargetKey(note)) : 'No card';
}

function tcColorOf(note) {
  const slot = kanbanTimeCalendar.tcColorSlot(note.target);
  return slot ? `var(--hash-${slot})` : 'var(--mut)';
}

function tcLong(day) {
  return kanbanTimeRange.timeDayLong(day);
}

// ---------- the palette ----------

// What a click on a note opens the notes palette on, and a right-click its menu (notesOnCalendarMenu reads it off the
// element): that note selected, as a chip of the regular Calendar does.
function tcNoteRequest(note) {
  const focus = { file: note.file, index: note.index };
  if (noteStartMin(note) === null) return note.target ? { target: note.target, day: note.day, focus } : { ...noteUntimedRequest(note.day), focus };
  const from = Math.floor(noteStartMin(note) / 30) * 30;
  return noteChipRequest(note, { fromMin: from, toMin: from + 30 });
}

const tcOpenNote = (note) => openNotes(tcNoteRequest(note));

// ---------- drawing ----------

// `covered` is a line with a note over the place it is taken by: there the note is taken, and the line by the grip at
// its right end.
function tcLineEl(day, l, long, covered) {
  const side = l.end ? 'end' : 'start';
  const el = timeEl('div', `tc-line${l.end ? ' up' : ''}${l.moved ? ' moved' : ''}${covered ? ' covered' : ''}`);
  el.tabIndex = 0;
  el.dataset.line = `${day}:${l.i}:${l.end}`;
  el.dataset.holdsPoll = '';
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', `${long} work time, range ${l.i + 1} ${side}`);
  el.setAttribute('aria-orientation', 'vertical');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '1440');
  el.setAttribute('aria-valuenow', String(l.min));
  el.setAttribute('aria-valuetext', kanbanDurations.hhmm(l.min));
  el.title = `Work time ${side} ${kanbanDurations.hhmm(l.min)}: drag it, or use the arrow keys, to change this day only`;
  el.style.top = `${TC_SCALE.yOf(l.min)}px`;
  el.append(timeEl('span', 'tc-line-time', kanbanDurations.hhmm(l.min)));
  if (covered) el.append(timeEl('span', 'tc-line-grip'));
  return el;
}

function tcOffEls(off) {
  return off.map(([from, to]) => {
    const el = timeEl('div', 'tc-off');
    el.style.top = `${TC_SCALE.yOf(from)}px`;
    el.style.height = `${TC_SCALE.span(from, to)}px`;
    return el;
  });
}

function tcGhostEl(g) {
  const el = timeEl('div', 'tc-ghost');
  el.style.top = `${TC_SCALE.yOf(g.min)}px`;
  el.append(timeEl('span', 'tc-ghost-time', `usual ${kanbanDurations.hhmm(g.min)}`));
  return el;
}

// The work time of a day, drawn into its column: the time outside the ranges, the usual lines a change left, and
// the red lines.
function tcDrawWork(col, day, work, items) {
  const long = tcLong(day);
  for (const el of tcOffEls(work.off)) col.append(el);
  for (const g of work.ghosts) col.append(tcGhostEl(g));
  for (const l of work.lines) col.append(tcLineEl(day, l, long, kanbanTimeCalendar.tcLineCovered(items, l, TC_SCALE, tcUi.phone ? 29 : 13)));
}

function tcFilledLabel(line, span, height) {
  if (height < 30) return '';
  const next = span.side === 'after' ? line.start + (line.marksOnly ? 0 : line.logged) : line.start;
  const close = span.side === 'after' ? span.from === next : span.to === next;
  const filled = `${kanbanTimeModel.timeHours(span.to - span.from)} filled`;
  if (close) return filled;
  const name = line.note.target ? `#${tcTargetKey(line.note)}` : 'No card';
  return `${name} ${span.side === 'after' ? 'goes on' : 'before its note'} · ${filled}`;
}

// A fill of today covers the column's hour lines (app.css), so it carries them itself, moved up by where it starts.
function tcGround(el, top) {
  el.style.backgroundImage = hourLinesCss(TC_SCALE, 'var(--line-soft)');
  el.style.backgroundSize = `100% ${TC_SCALE.total}px`;
  el.style.backgroundRepeat = 'no-repeat';
  el.style.backgroundPosition = `0 ${-(top + 1)}px`;
}

function tcSpanEl(line, index, span, spanIndex, color, today) {
  const under = span.side === 'after' && span.from === line.start;
  const el = timeEl('div', `tc-span ${span.side}${under ? ' tc-under' : ''}`);
  const height = TC_SCALE.span(span.from, span.to);
  el.style.setProperty('--c', color);
  el.style.top = `${TC_SCALE.yOf(span.from)}px`;
  if (today) tcGround(el, TC_SCALE.yOf(span.from));
  el.style.height = `${height}px`;
  el.dataset.tie = String(index);
  el.title = `${tcNoteName(line.note)}, filled ${kanbanDurations.hhmm(span.from)} to ${kanbanDurations.hhmm(span.to)}${span.logs ? ': drag its far edge to log it' : ''}`;
  const label = tcFilledLabel(line, span, height - (under ? 20 : 0));
  if (label) el.append(timeEl('span', 'tc-span-label', label));
  if (span.logs) {
    const handle = timeEl('span', `tc-span-handle ${span.side === 'before' ? 'top' : 'bottom'}`);
    handle.dataset.lineIndex = String(index);
    handle.dataset.span = String(spanIndex);
    el.append(handle);
  }
  return el;
}

function tcNoteEl(item, index, work) {
  const { line } = item;
  const note = line.note;
  const el = timeEl('div', `tc-note np-trigger${item.mark ? ' tc-mark' : ''}${work && line.outside ? ' tc-out' : ''}`);
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  if (item.height < 30) el.classList.add('tc-chip');
  el.dataset.keepsSelection = '';
  el.dataset.noteFile = note.file;
  el.dataset.noteIndex = String(note.index);
  el.dataset.lineIndex = String(index);
  el.dataset.tie = String(index);
  el.npReq = tcNoteRequest(note);
  el.style.setProperty('--c', tcColorOf(note));
  el.style.top = `${item.top + 1}px`;
  el.style.height = `${item.height - 2}px`;
  el.style.left = `calc(${item.lane} * (100% / ${item.lanes}) + 2px)`;
  el.style.width = `calc(100% / ${item.lanes} - 4px)`;
  const from = line.start;
  const to = from + (item.mark ? 0 : line.logged);
  const when = item.mark || !line.logged ? kanbanDurations.hhmm(from) : `${kanbanDurations.hhmm(from)}–${kanbanDurations.hhmm(to)}`;
  el.title = `${when} · ${tcNoteName(note)}${item.mark ? ' (marks the card: no time of its own)' : ''}${work && line.outside ? '. Outside work time.' : ''}\n${note.note}`;
  el.setAttribute('aria-label', `${when}, ${tcNoteName(note)}: ${note.note}`);
  const words = timeEl('span', 'tc-words');
  if (item.mark) words.append(timeEl('span', 'tc-glyph', '◆'), ' ');
  words.append(timeEl('span', 'tc-time', kanbanDurations.hhmm(from)), ' ', timeEl('span', 'tc-name', tcNoteName(note)));
  if (!item.mark && line.logged) words.append(' ', timeEl('span', 'tc-len', kanbanDurations.formatDuration(line.logged)));
  el.append(words);
  if (kanbanTimeCalendar.tcEdges(line)) {
    for (const edge of ['top', 'bottom']) {
      const handle = timeEl('span', `tc-handle ${edge}`);
      handle.dataset.edge = edge === 'top' ? 'start' : 'end';
      el.append(handle);
    }
  }
  return el;
}

function tcUntimedEl(line, index) {
  const note = line.note;
  const el = timeEl('button', 'tc-untimed-note np-trigger', `${note.target ? `#${tcTargetKey(note)}` : 'no card'} ${line.logged ? kanbanDurations.formatDuration(line.logged) : ''}`.trim());
  el.type = 'button';
  el.dataset.keepsSelection = '';
  el.dataset.noteFile = note.file;
  el.dataset.noteIndex = String(note.index);
  el.dataset.lineIndex = String(index);
  el.npReq = tcNoteRequest(note);
  el.style.setProperty('--c', tcColorOf(note));
  el.title = `No time of day · ${tcNoteName(note)}\n${note.note}`;
  return el;
}

function tcHeadEl(ctx, day, workOn) {
  const parts = kanbanTimeRange.timeDayParts(day);
  const all = ctx.linesByDay[day] || [];
  const lines = ctx.shownLinesOf(day);
  const head = timeEl('div', `tc-dayhead${day === ctx.today ? ' tc-now' : ''}`);
  head.dataset.day = day;
  const open = timeEl('button', 'tc-day');
  open.type = 'button';
  open.dataset.day = day;
  open.dataset.keepsSelection = '';
  open.title = `${kanbanTimeRange.timeDayLong(day, true)}: open this day in Audit`;
  open.append(timeEl('span', 'tc-wd', parts.weekday), timeEl('span', 'tc-dn', parts.date));
  head.append(open);
  const hours = kanbanTimeCount.timeDayTotal(lines);
  const sum = timeEl('span', 'tc-sum');
  if (hours.total) timeHoursInto(sum, hours);
  head.append(sum);
  if (workOn) {
    const ranges = ctx.rangesOf(day);
    if (kanbanTimeCalendar.tcDayChanged(ctx.workTime, day)) {
      const tag = timeEl('span', 'tc-changed');
      tag.title = 'Only this day is changed. Your usual hours are the same.';
      tag.append(timeEl('span', 'tc-tag', 'changed'), ' ');
      const undo = timeEl('button', 'tc-undo', 'Undo');
      undo.type = 'button';
      undo.dataset.day = day;
      undo.dataset.keepsSelection = '';
      undo.setAttribute('aria-label', `Undo the change to ${tcLong(day)}`);
      tag.append(undo);
      head.append(tag);
    } else if (!ranges.length) {
      const add = timeEl('button', 'tc-add', '+ hours');
      add.type = 'button';
      add.dataset.day = day;
      add.dataset.keepsSelection = '';
      add.setAttribute('aria-label', `Add work time to ${tcLong(day)}`);
      head.append(add);
    }
  }
  const untimed = kanbanTimeCalendar.tcUntimed(lines);
  if (untimed.length) {
    const box = timeEl('div', 'tc-untimed');
    for (const line of untimed) box.append(tcUntimedEl(line, all.indexOf(line)));
    head.append(box);
  }
  return head;
}

function tcColEl(ctx, day, workOn) {
  const col = timeEl('div', `tc-col${day === ctx.today ? ' tc-today' : ''}`);
  col.dataset.day = day;
  col.style.height = `${TC_SCALE.total}px`;
  col.style.backgroundImage = hourLinesCss(TC_SCALE, 'var(--line-soft)');
  const all = ctx.linesByDay[day] || [];
  const lines = ctx.shownLinesOf(day);
  const items = kanbanTimeCalendar.tcLayout(lines, TC_SCALE);
  if (workOn) {
    const ranges = ctx.rangesOf(day);
    tcDrawWork(col, day, kanbanTimeCalendar.tcWorkLines(ranges, ctx.usualOf(day), kanbanTimeCalendar.tcDayChanged(ctx.workTime, day)), items);
  }
  for (const line of lines) {
    kanbanTimeCalendar.tcSpans(line).forEach((span, i) => col.append(tcSpanEl(line, all.indexOf(line), span, i, tcColorOf(line.note), day === ctx.today)));
  }
  for (const item of items) col.append(tcNoteEl(item, all.indexOf(item.line), workOn));
  if (day === ctx.today && ctx.now !== null) {
    const now = timeEl('div', 'tc-nowline');
    now.style.top = `${TC_SCALE.yOf(ctx.now)}px`;
    now.title = `Now, ${kanbanDurations.hhmm(ctx.now)}`;
    col.append(now);
  }
  return col;
}

// Where the grid is scrolled to when it first opens: an hour before the first work time of the days showing, or, with
// no work time, before their first note.
function tcFirstScroll(ctx, days) {
  let first = Infinity;
  for (const day of days) {
    const ranges = ctx.rangesOf(day);
    if (ranges && ranges.length) first = Math.min(first, ranges[0][0]);
  }
  if (!Number.isFinite(first)) {
    for (const day of days) for (const l of ctx.shownLinesOf(day)) if (l.start !== null) first = Math.min(first, l.start);
  }
  return TC_SCALE.yOf(Number.isFinite(first) ? Math.max(0, first - 60) : 7 * 60);
}

function tcWindowOf(ctx, phone) {
  const size = kanbanTimeCalendar.tcSize(phone);
  const key = `${state.projectName}|${ctx.days[0] || ''}|${ctx.days.length}|${size}`;
  const fresh = tcUi.key !== key;
  if (fresh || (ctx.focusDay && ctx.focusDay !== tcUi.seenDay)) {
    tcUi.from = kanbanTimeCalendar.tcWindowStart(ctx.days, ctx.today, ctx.focusDay, size);
    tcUi.seenDay = ctx.focusDay || null;
  }
  if (fresh) tcUi.scrollTop = null;
  tcUi.key = key;
  const window = kanbanTimeCalendar.tcWindow(ctx.days, tcUi.from, size);
  tcUi.from = window.from;
  return window;
}

function renderTimeCalendar(container, ctx) {
  tcCancelDrag();
  tcUi.ctx = ctx;
  const phone = onPhoneLayout();
  tcUi.phone = phone;
  const page = tcWindowOf(ctx, phone);
  const workOn = ctx.rangesOf(page.days[0] || ctx.today) !== null;

  const root = timeEl('div', 'tc');
  root.dataset.keepsSelection = '';
  tcUi.root = root;

  const tools = timeEl('div', 'tc-tools');
  const step = (cls, label, text, to) => {
    const b = timeEl('button', `cal-nav ${cls}`, text);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.dataset.keepsSelection = '';
    b.dataset.holdsPoll = '';
    if (to === null) b.disabled = true; else b.dataset.from = String(to);
    return b;
  };
  tools.append(step('tc-prev', phone ? 'Day before' : 'Earlier days', '‹', page.prev));
  const first = page.days[0];
  const last = page.days[page.days.length - 1];
  tools.append(timeEl('span', 'tc-range', !first ? 'No days' : first === last ? kanbanTimeRange.timeDayLong(first, true) : `${kanbanTimeRange.timeDayLong(first)} to ${kanbanTimeRange.timeDayLong(last, true)}`));
  tools.append(step('tc-next', phone ? 'Day after' : 'Later days', '›', page.next));
  const legend = timeEl('span', 'tv-legend');
  legend.append(timeEl('i', 'tv-swatch tv-bar-logged'), ' logged with a duration ', timeEl('i', 'tv-swatch tv-bar-filled'), ' filled from the gap until the next note');
  tools.append(legend);
  const total = kanbanTimeModel.timeSummary(ctx.days, ctx.split).total;
  if (total.logged || total.filled) {
    const whole = timeEl('span', 'tc-whole');
    whole.append(timeEl('span', 'tc-whole-name', `Total, ${ctx.days.length} ${ctx.days.length === 1 ? 'day' : 'days'}`), timeHoursInto(timeEl('span', 'tc-sum'), total));
    tools.append(whole);
  }
  root.append(tools);
  if (workOn) {
    const hint = timeEl('p', 'tc-hint');
    hint.append('Drag a red line to change ', timeEl('b', '', 'that day only'), '. The hours that repeat every week are in Settings.');
    root.append(hint);
  }

  const scroll = timeEl('div', 'tc-scroll');
  scroll.style.setProperty('--n', String(page.days.length));
  const head = timeEl('div', 'tc-head');
  head.append(timeEl('span', 'tc-corner'));
  for (const day of page.days) head.append(tcHeadEl(ctx, day, workOn));
  const body = timeEl('div', 'tc-body');
  const gutter = timeEl('div', 'tc-gutter');
  gutter.style.height = `${TC_SCALE.total}px`;
  for (let h = 1; h < 24; h++) {
    const label = timeEl('span', 'tc-hour', kanbanDurations.hhmm(h * 60));
    label.style.top = `${TC_SCALE.top(h)}px`;
    gutter.append(label);
  }
  body.append(gutter);
  for (const day of page.days) body.append(tcColEl(ctx, day, workOn));
  scroll.append(head, body);
  root.append(scroll);
  container.append(root);

  scroll.scrollTop = tcUi.scrollTop === null ? tcFirstScroll(ctx, page.days) : tcUi.scrollTop;
  tcUi.scrollTop = scroll.scrollTop;
  scroll.addEventListener('scroll', () => { tcUi.scrollTop = scroll.scrollTop; });

  root.addEventListener('click', tcOnSwallow, true);
  root.addEventListener('click', tcOnClick);
  root.addEventListener('keydown', tcOnKey);
  root.addEventListener('pointerdown', tcOnDown);
  root.addEventListener('pointermove', tcOnMove);
  root.addEventListener('pointerup', (e) => tcOnUp(e, true));
  root.addEventListener('pointercancel', (e) => tcOnUp(e, false));
  root.addEventListener('mousemove', tcOnHover);
  root.addEventListener('mouseleave', () => tcUnhover(root));
  root.addEventListener('contextmenu', (e) => { if (tcUi.drag) e.preventDefault(); });
  // A held finger moves its note and not the page; any other swipe scrolls.
  root.addEventListener('touchmove', (e) => { if (tcUi.drag && tcUi.drag.kind === 'move') e.preventDefault(); }, { passive: false });
  root.addEventListener('mouseover', (e) => tcTie(e.target, true));
  root.addEventListener('mouseout', (e) => tcTie(e.target, false));
  root.addEventListener('focusin', (e) => tcTie(e.target, true));
  root.addEventListener('focusout', (e) => tcTie(e.target, false));

  if (tcUi.refocus) {
    const at = tcUi.refocus;
    tcUi.refocus = null;
    const el = root.querySelector(`.tc-line[data-line="${at}"]`);
    if (el) el.focus({ preventScroll: true });
  }
}

// A note and the filled time that belongs to it light together, where the pointer or the focus is on either.
function tcTie(target, on) {
  const el = target && target.closest ? target.closest('[data-tie]') : null;
  if (!el) return;
  for (const other of el.parentElement.querySelectorAll(`[data-tie="${el.dataset.tie}"]`)) other.classList.toggle('tc-tied', on);
}

// The place a click writes a new note at: a day's column where no note and no red line is. Filled time counts as
// empty, for it is no note.
function tcEmptyCol(target) {
  const col = target && target.closest ? target.closest('.tc-col') : null;
  return col && !target.closest('.tc-note, .tc-line') ? col : null;
}

const tcMinIn = (col, e) => TC_SCALE.minOf(e.clientY - col.getBoundingClientRect().top);

function tcUnhover(root) {
  for (const el of root.querySelectorAll('.cal-quarter-hover')) el.remove();
}

// The quarter hour a click would take is outlined under the pointer. Over filled time the outline lies inside the fill,
// so that it passes behind the label and never through its words.
function tcOnHover(e) {
  const col = isDragging ? null : tcEmptyCol(e.target);
  let el = col && col.querySelector('.cal-quarter-hover');
  if (!el) {
    tcUnhover(tcUi.root);
    if (!col) return;
    el = timeEl('div', 'cal-quarter-hover');
  }
  const span = e.target.closest('.tc-span');
  const home = span || col;
  if (el.parentElement !== home) home.append(el);
  const q = noteQuarterMin(tcMinIn(col, e));
  el.style.top = `${TC_SCALE.yOf(q) - (span ? parseFloat(span.style.top) + 1 : 0)}px`;
  el.style.height = `${TC_SCALE.span(q, q + 15)}px`;
}

// ---------- clicks ----------

function tcOnSwallow(e) {
  if (!tcUi.suppress) return;
  tcUi.suppress = false;
  e.preventDefault();
  e.stopPropagation();
}

// The line a note, a handle or an untimed chip belongs to.
function tcLineOf(el) {
  const holder = el.closest('[data-line-index]');
  const col = el.closest('.tc-col, .tc-dayhead');
  if (!holder || !col) return null;
  return (tcUi.ctx.linesByDay[col.dataset.day] || [])[Number(holder.dataset.lineIndex)] || null;
}

function tcOnClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const ctx = tcUi.ctx;
  const step = t.closest('.tc-prev, .tc-next');
  if (step) {
    if (step.dataset.from !== undefined) { tcUi.from = Number(step.dataset.from); ctx.redraw(); }
    return;
  }
  const undo = t.closest('.tc-undo');
  if (undo) {
    ctx.save.workDay(undo.dataset.day, null, kanbanTimeCalendar.tcSayBack(undo.dataset.day, ctx.usualOf(undo.dataset.day) || []));
    return;
  }
  const add = t.closest('.tc-add');
  if (add) {
    const day = add.dataset.day;
    ctx.save.workDay(day, kanbanTimeCalendar.tcUsualHours(ctx.workTime, day), kanbanTimeCalendar.tcSayAdd(day));
    return;
  }
  const noteEl = t.closest('.tc-note, .tc-untimed-note');
  if (noteEl) {
    const line = tcLineOf(noteEl);
    if (line) tcOpenNote(line.note);
    return;
  }
  const head = t.closest('.tc-dayhead');
  if (head) { ctx.goTo('audit', head.dataset.day); return; }
  const col = tcEmptyCol(t);
  if (col) openNotes(noteHourRequest(col.dataset.day, tcMinIn(col, e)));
}

// ---------- keys ----------

// An arrow key on a red line moves it a quarter hour and saves at once. The keys are taken in line, each reading
// the hours the one before it left, so a key held down never sends a day the page has not yet taken in.
function tcLineByKey(day, i, end, key) {
  tcUi.chain = tcUi.chain.then(async () => {
    const ctx = tcUi.ctx;
    const ranges = ctx && ctx.rangesOf(day);
    if (!ranges) return;
    const next = kanbanTimeCalendar.tcLineKey(ranges, i, end, key);
    if (!next) return;
    const usual = ctx.usualOf(day);
    const drop = kanbanTimeCalendar.tcLineDrop(next, usual);
    tcUi.refocus = `${day}:${i}:${end}`;
    pendingDrops++;
    try {
      await ctx.save.workDay(day, drop.send, drop.send ? kanbanTimeCalendar.tcSayDay(day, drop.ranges) : kanbanTimeCalendar.tcSayBack(day, usual));
    } finally {
      pendingDrops--;
    }
  }).catch(() => {});
}

function tcOnKey(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const line = e.target.closest && e.target.closest('.tc-line');
  if (line && Object.prototype.hasOwnProperty.call({ ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1 }, e.key)) {
    e.preventDefault();
    const [day, i, end] = line.dataset.line.split(':');
    tcLineByKey(day, Number(i), Number(end), e.key);
    return;
  }
  const noteEl = e.target.closest && e.target.closest('.tc-note');
  if (noteEl && noteEl === e.target && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    const found = tcLineOf(noteEl);
    if (found) tcOpenNote(found.note);
  }
}

// ---------- drags ----------

const tcSnap = (min) => Math.round(min / kanbanTimeCalendar.TC_STEP) * kanbanTimeCalendar.TC_STEP;

function tcPointerMin(d, e) {
  return TC_SCALE.minOf(e.clientY - d.col.getBoundingClientRect().top);
}

// A finger takes a note once it has been held still this long, so a swipe that starts on a note scrolls.
const TC_HOLD_MS = 400;
const TC_HOLD_SLOP = 10;

function tcDropHold() {
  if (tcUi.hold) clearTimeout(tcUi.hold.timer);
  tcUi.hold = null;
}

function tcPickNote(e) {
  const el = e.target.closest('.tc-note');
  if (!el) return;
  if (e.pointerType !== 'touch') { tcTakeNote(el, e); e.preventDefault(); return; }
  const at = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, touch: true };
  tcUi.hold = { ...at, timer: setTimeout(() => { tcUi.hold = null; if (el.isConnected && !tcUi.drag) tcTakeNote(el, at); }, TC_HOLD_MS) };
}

// The whole note held: it moves to another time, or to another day showing, by the point it was taken at.
function tcTakeNote(el, at) {
  const found = tcLineOf(el);
  const start = found ? noteStartMin(found.note) : null;
  if (start === null) return;
  const col = el.closest('.tc-col');
  const d = {
    kind: 'move', el, shown: el, col, day: col.dataset.day, pointerId: at.pointerId, touch: !!at.touch, originX: at.clientX, originY: at.clientY, moved: false,
    note: found.note, to: { col, min: start }, base: { top: el.style.top, height: el.style.height },
  };
  d.grab = start - tcPointerMin(d, at);
  tcHold(d);
  if (d.touch) el.classList.add('dragging');
}

function tcHold(d) {
  tcUi.drag = d;
  isDragging = true;
  tcUnhover(tcUi.root);
  try { d.el.setPointerCapture(d.pointerId); } catch (err) { /* a pointer the browser no longer holds */ }
  // key-guard: exempt (acts only while a drag is held, and then Escape drops that drag and does nothing else)
  window.addEventListener('keydown', tcOnEscape, true);
}

function tcOnDown(e) {
  if (e.button !== 0 || tcUi.drag || !tcUi.ctx) return;
  tcUi.escaped = null;
  tcDropHold();
  const line = e.target.closest('.tc-line');
  const grip = e.target.closest('.tc-handle, .tc-span-handle');
  const el = line || grip;
  if (!el) { tcPickNote(e); return; }
  const col = el.closest('.tc-col');
  const day = col.dataset.day;
  const d = { el, col, day, pointerId: e.pointerId, originY: e.clientY, moved: false };
  d.baseMin = tcPointerMin(d, e);
  if (line) {
    const ranges = tcUi.ctx.rangesOf(day);
    const [, i, end] = line.dataset.line.split(':').map(Number);
    if (!ranges || !ranges[i]) return;
    Object.assign(d, { kind: 'line', i, end, ranges: ranges.map((r) => r.slice()), usual: tcUi.ctx.usualOf(day), was: ranges[i][end], now: null });
  } else {
    const found = tcLineOf(grip);
    if (!found) return;
    const spans = kanbanTimeCalendar.tcSpans(found);
    const shown = el.parentElement;
    Object.assign(d, { kind: grip.classList.contains('tc-span-handle') ? 'span' : 'edge', line: found, target: null, shown, base: { top: shown.style.top, height: shown.style.height } });
    if (d.kind === 'span') d.span = spans[Number(grip.dataset.span)];
    else d.edge = grip.dataset.edge;
    if (d.kind === 'span' && !d.span) return;
  }
  tcHold(d);
  if (line) el.focus({ preventScroll: true });
  e.preventDefault();
}

function tcLabelAt(d, min) {
  const col = d.kind === 'move' ? d.to.col : d.col;
  const label = tcUi.root.querySelector('.tc-drag-label') || timeEl('div', 'tc-drag-label');
  if (label.parentElement !== col) col.append(label);
  label.style.top = `${TC_SCALE.yOf(min)}px`;
  label.textContent = kanbanDurations.hhmm(min);
}

function tcOnMove(e) {
  const d = tcUi.drag;
  const hold = tcUi.hold;
  if (hold && hold.pointerId === e.pointerId && Math.hypot(e.clientX - hold.clientX, e.clientY - hold.clientY) > TC_HOLD_SLOP) tcDropHold();
  if (!d || e.pointerId !== d.pointerId) return;
  if (!d.moved && (d.kind === 'move' ? Math.hypot(e.clientX - d.originX, e.clientY - d.originY) : Math.abs(e.clientY - d.originY)) < 4) return;
  d.moved = true;
  if (d.kind === 'move') { tcMoveNote(d, e); return; }
  const raw = tcPointerMin(d, e);
  if (d.kind === 'line') tcMoveLine(d, d.was + raw - d.baseMin);
  else if (d.kind === 'edge') tcMoveEdge(d, tcSnap(raw));
  else tcMoveSpan(d, tcSnap(raw));
}

// A held note follows the pointer to the column it is over, its start on the quarter hour nearest to where it is.
function tcMoveNote(d, e) {
  const cols = [...tcUi.root.querySelectorAll('.tc-col')];
  const over = cols.find((col) => { const r = col.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; });
  if (over) d.to.col = over;
  d.to.min = noteMoveTarget(d.note, tcSnap(tcPointerMin(d, e) + d.grab));
  const left = (col) => col.getBoundingClientRect().left;
  d.shown.style.transform = `translateX(${left(d.to.col) - left(d.col)}px)`;
  d.shown.style.top = `${TC_SCALE.yOf(d.to.min) + 1}px`;
  d.shown.classList.add('dragging');
  tcUi.root.classList.add('tc-moving');
  tcLabelAt(d, d.to.min);
}

function tcMoveLine(d, min) {
  d.now = kanbanTimeCalendar.tcLineDrag(d.ranges, d.i, d.end, min);
  const at = d.now[d.i][d.end];
  d.el.style.top = `${TC_SCALE.yOf(at)}px`;
  d.el.setAttribute('aria-valuenow', String(at));
  d.el.setAttribute('aria-valuetext', kanbanDurations.hhmm(at));
  d.el.firstChild.textContent = kanbanDurations.hhmm(at);
  d.el.classList.add('drag');
  const work = kanbanTimeCalendar.tcWorkLines(d.now, d.usual, true);
  d.el.classList.toggle('moved', !d.usual.flat().includes(at));
  for (const old of d.col.querySelectorAll('.tc-off, .tc-ghost')) old.remove();
  for (const el of tcOffEls(work.off)) d.col.append(el);
  for (const g of work.ghosts) d.col.append(tcGhostEl(g));
}

// A dragged edge of a note is drawn where it would land, as the note will be after it is saved.
function tcMoveEdge(d, min) {
  const to = kanbanTimeCalendar.tcEdgeTarget(d.line, d.edge, min);
  d.target = min;
  if (to === null) return;
  const start = d.edge === 'start' ? to : d.line.start;
  const end = d.edge === 'end' ? to : d.line.start + d.line.logged;
  const top = TC_SCALE.yOf(start);
  d.shown.style.top = `${top + 1}px`;
  d.shown.style.height = `${Math.max(HSCALE_CHIP_PX, TC_SCALE.yOf(end) - top) - 2}px`;
  d.shown.classList.add('dragging');
  tcLabelAt(d, to);
}

// The far edge of a filled span is drawn where it would land: the time up to there is logged time.
function tcMoveSpan(d, min) {
  d.target = min;
  const fields = kanbanTimeCalendar.tcSpanFields(d.line, d.span, min);
  const to = fields ? kanbanTimeCalendar.tcEdgeTarget(d.line, d.span.edge, min) : null;
  if (to === null) return;
  const [from, till] = d.span.side === 'after' ? [d.span.from, Math.max(d.span.from, to)] : [Math.min(d.span.to, to), d.span.to];
  d.shown.style.top = `${TC_SCALE.yOf(from)}px`;
  if (d.kind === 'span' && d.day === tcUi.ctx.today) tcGround(d.shown, TC_SCALE.yOf(from));
  d.shown.style.height = `${Math.max(2, TC_SCALE.span(from, till))}px`;
  d.shown.classList.add('dragging');
  tcLabelAt(d, to);
}

function tcEndDrag(d) {
  tcUi.drag = null;
  isDragging = false;
  window.removeEventListener('keydown', tcOnEscape, true);
  try { d.el.releasePointerCapture(d.pointerId); } catch (err) { /* already let go */ }
  const label = tcUi.root.querySelector('.tc-drag-label');
  if (label) label.remove();
}

// Putting the day back as it was drawn: a drop that changes nothing, Escape, a draw over a drag.
function tcUndraw(d) {
  if (d.kind === 'line') {
    d.col.querySelectorAll('.tc-off, .tc-ghost, .tc-line').forEach((el) => el.remove());
    const ctx = tcUi.ctx;
    tcDrawWork(d.col, d.day, kanbanTimeCalendar.tcWorkLines(ctx.rangesOf(d.day), ctx.usualOf(d.day), kanbanTimeCalendar.tcDayChanged(ctx.workTime, d.day)), kanbanTimeCalendar.tcLayout(ctx.shownLinesOf(d.day), TC_SCALE));
  } else if (d.shown) {
    d.shown.classList.remove('dragging');
    d.shown.style.transform = '';
    tcUi.root.classList.remove('tc-moving');
    d.shown.style.top = d.base.top;
    if (d.kind === 'span' && d.day === tcUi.ctx.today) tcGround(d.shown, parseFloat(d.base.top));
    d.shown.style.height = d.base.height;
  }
}

// A draw while a drag is held drops it (the poll never makes one: isDragging holds it).
function tcCancelDrag() {
  tcDropHold();
  const d = tcUi.drag;
  if (d) tcEndDrag(d);
}

function tcOnEscape(e) {
  const d = tcUi.drag;
  if (e.key !== 'Escape' || !d) return;
  e.preventDefault();
  e.stopPropagation();
  tcEndDrag(d);
  if (d.moved || d.touch) { tcUndraw(d); tcUi.escaped = d.pointerId; }
}

// The click that follows the release of a drag that moved opens nothing.
function tcHoldClick() {
  tcUi.suppress = true;
  setTimeout(() => { tcUi.suppress = false; }, 50);
}

function tcOnUp(e, commit) {
  const d = tcUi.drag;
  if (tcUi.hold && tcUi.hold.pointerId === e.pointerId) tcDropHold();
  if (!d && tcUi.escaped !== null && e.pointerId === tcUi.escaped) {
    tcUi.escaped = null;
    tcHoldClick();
    return;
  }
  if (!d || e.pointerId !== d.pointerId) return;
  tcEndDrag(d);
  if (!d.moved) {
    if (!d.touch) return;
    tcUndraw(d); // a finger held and lifted in place asks for the note's menu, as a right-click does
    tcHoldClick();
    if (commit) notesMenuOnLift(d.note, d.el.npReq, e.clientX, e.clientY);
    return;
  }
  tcHoldClick();
  if (!commit) { tcUndraw(d); return; }
  const ctx = tcUi.ctx;
  const saved = d.kind === 'line' ? tcDropLine(ctx, d) : d.kind === 'move' ? tcDropNote(ctx, d) : tcDropEdge(ctx, d);
  if (!saved) { tcUndraw(d); return; }
  pendingDrops++;
  saved.then((ok) => { if (!ok) ctx.redraw(); }).finally(() => { pendingDrops--; });
}

function tcDropLine(ctx, d) {
  if (!d.now) return null;
  const drop = kanbanTimeCalendar.tcLineDrop(d.now, d.usual);
  if (JSON.stringify(drop.ranges) === JSON.stringify(d.ranges)) return null;
  return ctx.save.workDay(d.day, drop.send, drop.send ? kanbanTimeCalendar.tcSayDay(d.day, drop.ranges) : kanbanTimeCalendar.tcSayBack(d.day, d.usual));
}

function tcDropNote(ctx, d) {
  const fields = noteMoveFields(d.note, d.to.col.dataset.day, d.to.min);
  return fields ? ctx.save.note(d.note, fields, kanbanTimeCalendar.tcSayNote(d.note, fields)) : null;
}

function tcDropEdge(ctx, d) {
  if (d.target === null) return null;
  const fields = d.kind === 'span' ? kanbanTimeCalendar.tcSpanFields(d.line, d.span, d.target) : kanbanTimeCalendar.tcEdgeFields(d.line, d.edge, d.target);
  return fields ? ctx.save.note(d.line.note, fields, kanbanTimeCalendar.tcSayNote(d.line.note, fields)) : null;
}

kanbanTimeParts.register('calendar', { label: 'Calendar', render: renderTimeCalendar });

// A window that crosses the phone's width shows the other number of days.
window.addEventListener('resize', () => {
  if (tcUi.phone === null || !tcUi.root || !tcUi.root.isConnected || tcUi.drag) return;
  if (tcUi.phone !== onPhoneLayout()) renderTimeView();
});
