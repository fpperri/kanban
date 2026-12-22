'use strict';
// The notes palette on the page (docs/adr/0016): the one surface for a board's notes. n on the
// card whose details are open, else the hovered or selected card, a card's note count and the
// right-click Add note... open it aimed at a card; with nothing aimed at it opens on no card. Over the card details it draws above them and Esc closes it before them. Rows, top down:
// the head (the tabs, the full screen button), one toolbar (the filter field, the Grouped or Timeline
// switch, the All, Human and AI switch on a note's author, and the range: All, Month, Week, 3 days or Day,
// with previous and next buttons and the range's label; each switch a dropdown where the toolbar is
// narrow), the notes list, newest day first: Grouped by day and card, or Timeline, one flat list per day by
// time with each row naming its card, and the note bar pinned at the bottom: the subject line (the card
// picker, which is the one subject control, with its clear button, the date, time and duration fields and
// the untimed tick) while focus is in the bar, the note box, and the preview line that says what Enter will
// write while the box has focus. From 760 px the palette has a place, chosen from the menu of the full screen button
// in its head: a dock on the right or on the left under the header, with the board shrinking beside it
// (notesDockSync), or a floating panel over the board that its head drags and its corner sizes; full screen
// (from any place) and a phone are the whole window. The range is
// set each time the palette opens (notes.js noteRangeFor) and is no memory: a card, a group or
// several cards open on All, nothing aimed at on Day today or on what the Calendar asked for. The filter field reads `by:@handle`
// too; a note written in this palette stays listed whatever the filter and the switches say.
//
// A group is a subject too (docs/adr/0015): a badge on a card, a mention of a group's id and the
// right-click Add note... on a selection aim the palette at it. A group's palette has a tab row, Notes
// and Group; the Group tab (groups-ui.js groupPanel) edits the group and lists its members and,
// like the notes list, belongs to the same surface. With the logbook off a group still opens, on its
// Group tab alone. A card or group of a board that keeps scratchpads has a third tab, Scratchpad
// (scratchpad-ui.js scratchPanel), and a Todos tab after it on a board that keeps todo lists (todos-ui.js
// todosPanel); a card opens on those alone when the logbook is off. Several
// cards at once are the subject "each": one note is written on every card.
//
// Keys. In the box: Enter writes the note and keeps the palette open for the next, Shift+Enter
// starts a new line, a bare mention (#22) then Enter aims the palette at that card, Backspace
// on an empty box clears the chip, the down arrow moves into the list. On a listed note:
// the arrows move, e edits, a assigns, d twice deletes. Esc closes. Every key typed in
// the palette stays in it: none reaches the board's own single-key shortcuts.
//
// The palette is no modal: it takes no backdrop, so the board keeps refreshing behind it, and
// each refresh repaints the list from the new board payload (notesOnBoard) unless a note is
// being edited. It reads the board payload's logbook (state.logbook); with none, nothing of it
// shows. The rules (reading the line, planning the write, ordering the list) are notes.js.
//
// This script reads app.js's and the other page scripts' globals at the moment it runs, never
// when it loads: $, state, api, toast, loadBoard, openCard, localTodayStr, hoveredId, selectedIds, currentDetailId,
// prefsStorage, keyGuardOff, scratchpadOn, scratchpadTargets, scratchPanel, scratchPreviewKey, todosOn, todosPanel, todosHints, todosOnBoard, todosPreviewKey, wireDatePickButton, attachCombobox, loadViewMode,
// loadCalendarSubview, currentCalendarAnchor, calendarHoverDay, kanbanDurations, and notes.js's and groups.js's functions.

const notesUi = {
  el: null, input: null, time: null, untimed: null, subject: null, clearBtn: null, prev: null,
  date: null, dateBtn: null, dateWrap: null, dateTyped: false, todayBtn: null, timeWrap: null, timeMenu: null, nowBtn: null, pick: null, pickWrap: null,
  duration: null, durationDefault: '', durationWrap: null, durationMenu: null, listMenus: new Map(),
  range: { mode: 'day', anchor: '' }, rangeTouched: false, rangeRow: null, rangeBtns: [], rangeStepBtns: [], rangeLabel: null, rangeLive: null,
  filter: null, filterRow: null, when: null, tabsEl: null, bySlot: null, byBtns: [], by: 'all', layoutSlot: null, layoutBtns: [], layout: 'grouped', layoutFor: null, body: null, foot: null,
  head: null, fsBtn: null, grip: null, place: 'right', box: null, placeFor: null, placeMenu: null, bar: null, selects: [], leaveTimers: { typing: 0, focus: 0 },
  menu: null, sub: null, scoped: null, finding: false, tab: 'notes', groupSig: '', hi: -1, written: [], editing: 0, writing: false, cloning: false, opener: null,
};

let notesCountsOf = null;
let notesCountsMap = new Map();

function notesOn() {
  return !!state.logbook;
}

function notesAll() {
  return state.logbook ? state.logbook.notes : [];
}

function notesCard(id) {
  return state.active.find((c) => c.id === id) || state.archived.find((c) => c.id === id) || null;
}

function notesGroup(id) {
  return state.groups ? groupById(state.groups.list, id) : null;
}

// A card or a group as the chip and the list read it; '' is a note about nothing.
function notesLabel(id) {
  if (id === '') return NOTE_NO_CARD;
  if (id === '_board') return 'Board';
  if (id.startsWith('_iteration-')) {
    const group = notesGroup(id.slice(11));
    return `Iteration ${group && group.name ? group.name : `#${id.slice(11)}`}`;
  }
  const card = notesCard(id);
  if (card) return `#${id} ${card.title}`;
  const group = notesGroup(id);
  return group ? groupLabel(group) : `#${id}`;
}

// Who keeps the Scratchpad and Todos tabs of the subject: its own id for a card or group; for no card, the
// picked iteration or the board (notes.js noteOwnerOf), by the folder each tab's path names.
function notesPanelTarget(tab) {
  const sub = notesUi.sub;
  if (sub.kind !== 'none') return sub.id;
  const folder = tab === 'todos' ? (state.todos && state.todos.folder) : (state.scratchpad && state.scratchpad.folder);
  return noteOwnerOf(iterationPickNow(), folder || '');
}

// The palette may stay open on no card where the board keeps Scratchpad or Todos, whatever the logbook.
const notesOwnsPads = (sub) => sub.kind === 'none' && (scratchpadOn() || todosOn());

const notesKnown = () => ({ board: state.projectName, isTarget: (id) => notesCard(id) !== null || notesGroup(id) !== null });

// The list's layout, kept in this browser per board.
function notesLayout() {
  const u = notesUi;
  if (u.layoutFor !== state.projectName) {
    const storage = prefsStorage();
    u.layout = storage ? noteLayoutLoad(storage, state.projectName) : 'grouped';
    u.layoutFor = state.projectName;
  }
  return u.layout;
}

const notesNow = () => noteClock(kanbanDays.now());
const notesCtx = () => ({ today: localTodayStr(), now: notesNow() });
// The date and time fields as they read: Today and Now, which Enter works out from the clock at that
// moment, or a picked or typed value, which it uses as it is (notes.js noteWritePlan).
const notesField = () => ({ value: notesUi.time.value, untimed: notesUi.untimed.checked, day: notesUi.date.value, duration: notesUi.duration.value, fromDefault: notesUi.durationDefault !== '' && notesUi.duration.value === notesUi.durationDefault });
const notesBoardDuration = () => { const held = state.settings && state.settings.noteDuration; return typeof held === 'string' && kanbanDurations.parseDuration(held) !== null ? held : ''; };
const NOTES_LAYOUTS = [['grouped', 'Grouped', 'The notes grouped by day and card'], ['timeline', 'Timeline', 'One list of the notes by day and time, each naming its card']];
const NOTES_RANGES = [['all', 'All', 'Every day'], ['month', 'Month', 'A month at a time'], ['week', 'Week', 'A week at a time, from Monday'], ['3day', '3 days', 'Three days at a time'], ['day', 'Day', 'A day at a time']];
const NOTES_BY = [['all', 'All', 'Every note'], ['human', 'Human', 'Notes by a human'], ['ai', 'AI', 'Notes by an AI, or by a handle the board does not list']];
// What the Today and Now fields' reset reads: it shows only while its field says something else.
const NOTES_RESET = '↺';
const notesKey = (n) => `${n.day}|${n.target}|${n.at || ''}|${n.duration || ''}|${n.note}|${n.by}`;

function notesEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// A dropdown for a switch that has no room on a narrow toolbar (the stylesheet shows one or the other by the
// toolbar's width); notesSyncSelects keeps it saying what the switch beside it says.
function notesSelect(className, name, options, set) {
  const sel = notesEl('select', `np-sel ${className}`);
  sel.setAttribute('aria-label', name);
  for (const [value, text, title] of options) {
    const o = notesEl('option', '', text);
    o.value = value;
    o.title = title;
    sel.append(o);
  }
  sel.addEventListener('change', () => set(sel.value));
  return sel;
}

function notesSyncSelects() {
  for (const [sel, value] of notesUi.selects) sel.value = value();
}

function notesButton(className, text, title, onclick) {
  const b = notesEl('button', className, text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); onclick(b, e); });
  return b;
}

// The note's text with a mention of a card of this board as a chip that opens it.
function notesTextNodes(text) {
  const nodes = [];
  let at = 0;
  for (const m of kanbanIds.findMentions(text)) {
    const id = kanbanIds.idKey(`${m.prefix}${m.number}`);
    if (id === null || (m.board !== null && m.board !== state.projectName)) continue;
    if (m.start > at) nodes.push(document.createTextNode(text.slice(at, m.start)));
    const chip = notesEl('code', 'mention same', m.match);
    if (notesCard(id) === null && notesGroup(id) !== null) chip.dataset.groupId = id;
    else chip.dataset.cardId = id;
    chip.tabIndex = 0;
    chip.setAttribute('role', 'link');
    nodes.push(chip);
    at = m.end;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}

// A note's text in its row. A note with no Markdown in it is drawn as it was written; any other is drawn as
// Markdown (markdown-ui.js), its own line breaks kept. In both a mention of a card of this board is a chip.
function notesTextInto(el, text) {
  if (mdIsPlain(text)) { el.append(...notesTextNodes(text)); return; }
  el.classList.add('np-rich', 'detail-body');
  markdownInto(el, text, { breaks: true });
  notesChipMentions(el);
}

// The chips of a note drawn as Markdown. The renderer makes one of a mention in a code span, as a card's: one
// that names a group opens the group. A mention written bare is a chip as well, as in a plain note, wherever it
// is not inside code or a link.
function notesChipMentions(el) {
  for (const chip of el.querySelectorAll('code.mention.same')) {
    const id = chip.dataset.cardId;
    if (notesCard(id) !== null || notesGroup(id) === null) continue;
    delete chip.dataset.cardId;
    chip.dataset.groupId = id;
  }
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    if (node.parentElement.closest('code, a, pre, button')) continue;
    const nodes = notesTextNodes(node.data);
    if (nodes.some((n) => n.nodeType === 1)) node.replaceWith(...nodes);
  }
}

// ---------- the count on a card ----------

function notesCounts() {
  const notes = notesAll();
  if (notesCountsOf !== notes) {
    notesCountsMap = noteCounts(notes);
    notesCountsOf = notes;
  }
  return notesCountsMap;
}

// The small count on a card's tile, or null when the board keeps no logbook or the card has no
// note. A button: it opens the card's notes.
function noteCountButton(id) {
  if (!notesOn()) return null;
  const count = notesCounts().get(id);
  if (!count) return null;
  const b = notesEl('button', 'card-notes np-trigger');
  b.type = 'button';
  b.dataset.noteTarget = id;
  b.title = `${count} note${count === 1 ? '' : 's'}; open them`;
  b.setAttribute('aria-label', b.title);
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h7l3 3v8H3z M5.5 7h5 M5.5 9.5h5 M5.5 12h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  b.append(document.createTextNode(String(count)));
  return b;
}

// The small page icon on a card's tile, a group's badge or the card details' header, or null when the
// board keeps no scratchpad or the target has no page (text or not). A button: it opens the Scratchpad tab.
function scratchpadIconButton(id) {
  if (!scratchpadOn() || !scratchpadTargets().includes(id)) return null;
  const b = notesEl('button', 'card-scratch np-trigger');
  b.type = 'button';
  b.dataset.scratchTarget = id;
  b.title = 'Has a scratchpad page; open it';
  b.setAttribute('aria-label', `${notesLabel(id)}: ${b.title}`);
  b.append(notesIcon('M3 2.5h10v11H3z M5.5 5.5h5 M5.5 8h5 M5.5 10.5h2.5', '2 1.4'));
  return b;
}

// ---------- the Calendar's notes ----------

const NOTES_SVG_NS = 'http://www.w3.org/2000/svg';

// A 16-px line icon of one path, drawn as the note icon is.
function notesIcon(d, dashed) {
  const svg = document.createElementNS(NOTES_SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NOTES_SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('stroke-linecap', 'round');
  if (dashed) path.setAttribute('stroke-dasharray', dashed);
  svg.append(path);
  return svg;
}

function notesGlyph() {
  const svg = document.createElementNS(NOTES_SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NOTES_SVG_NS, 'path');
  path.setAttribute('d', 'M3 2.5h7l3 3v8H3z M5.5 7h5 M5.5 9.5h5 M5.5 12h3');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

// A button the Calendar draws for notes: it opens the palette on `req` and, like the count on a
// card, is no click away from the palette (np-trigger) and none from the board's selection.
function notesCalendarButton(className, title, req) {
  const b = notesButton(`cal-note np-trigger ${className}`, undefined, title, () => openNotes(req));
  b.setAttribute('aria-label', title.replace(/\n/g, '; '));
  b.setAttribute('data-keeps-selection', '');
  b.npReq = req;
  return b;
}

// What a drag of a chip or a block needs to find its note again (notesCalendarNoteOf): the note's file and
// its place in it, which the board's payload gives a note once.
function notesCalendarMark(el, note) {
  el.dataset.noteFile = note.file;
  el.dataset.noteIndex = String(note.index);
}

function notesCalendarNoteOf(el) {
  return notesAll().find((n) => n.file === el.dataset.noteFile && String(n.index) === el.dataset.noteIndex) || null;
}

// One half hour's notes in a day's column: a chip for one note (the card's id and the first
// words), a count bubble for two or more. `top` is the half hour's offset in pixels. `only`, in Each
// note mode, is the one note of the slot to draw as a chip whatever else the slot holds.
function notesCalendarSlot(day, slot, top, only) {
  let el;
  if (only || slot.notes.length === 1) {
    const note = only || slot.notes[0];
    el = notesCalendarButton('cal-note-chip', noteTip(note, notesLabel), noteChipRequest(note, slot));
    if (note.target) el.append(notesEl('span', 'cal-note-id', `#${note.target}`));
    else el.append(notesGlyph());
    el.append(document.createTextNode(noteFirstWords(note.note, noteChipWords(calendarNotesStrip()))));
    for (const edge of ['top', 'bottom']) el.append(notesEl('span', `cal-resize-handle ${edge}`)); // dragged, they give the note a length (onCalNoteDown)
  } else {
    el = notesCalendarButton('cal-note-bubble', noteSlotTip(slot), noteSlotRequest(day, slot));
    el.append(notesEl('b', 'cal-note-count', String(slot.notes.length)), notesEl('span', 'cal-note-ids', noteSlotTargets(slot.notes).join(' ')));
  }
  el.dataset.slot = `${day}|${slot.fromMin}`;
  el.style.top = `${top}px`;
  if (only || slot.notes.length === 1) notesCalendarMark(el, only || slot.notes[0]);
  return el;
}

// A range's block (notes-calendar.js noteStripLayout), from its start to its end less a pixel each
// side, as a chip sits in its row: its times, the card's id and as much of its text as fits. A click
// opens what the note's chip would.
function notesCalendarBlock(day, item) {
  const note = item.note;
  const el = notesCalendarButton('cal-note-block', noteTip(note, notesLabel), noteChipRequest(note, item.slot));
  // One box, so the words start at the block's top and wrap down it, a space between each part to break at.
  const words = notesEl('span', 'cal-note-block-words');
  words.append(notesEl('span', 'cal-note-range', noteTimeLabel(note)), document.createTextNode(' '));
  if (note.target) words.append(notesEl('span', 'cal-note-id', `#${note.target}`), document.createTextNode(' '));
  else words.append(notesGlyph());
  words.append(document.createTextNode(note.note));
  el.append(words);
  for (const edge of ['top', 'bottom']) el.append(notesEl('span', `cal-resize-handle ${edge}`));
  notesCalendarMark(el, note);
  el.dataset.range = `${day}|${item.startMin}|${item.endMin}`;
  el.style.top = `${item.top + 1}px`;
  el.style.height = `${item.height - 2}px`;
  return el;
}

// One item of a day's notes strip, a block or a half hour's chip or bubble. One in an overlapping run
// takes its lane's share of the strip; alone it keeps the stylesheet's whole width.
function notesCalendarItem(day, item) {
  const el = item.kind === 'block' ? notesCalendarBlock(day, item) : notesCalendarSlot(day, item.slot, item.top + 1, item.note);
  if (item.lanes > 1) {
    el.style.right = `calc(${item.lanes - 1 - item.lane} * var(--cal-note-strip) / ${item.lanes} + 2px)`;
    el.style.width = `calc(var(--cal-note-strip) / ${item.lanes} - 4px)`;
  }
  return el;
}

// The handle on the left edge of a day's notes strip (app.js sets the width it drags): a focusable
// separator, so the arrow keys step it as well as a pointer.
function notesCalendarDivider(day) {
  const d = notesEl('div', 'cal-note-divider');
  d.tabIndex = 0;
  d.setAttribute('role', 'separator');
  d.setAttribute('aria-orientation', 'vertical');
  d.setAttribute('aria-label', `Width of the notes on ${noteDayName(day)}`); // aria-valuenow/min/max: app.js paintCalendarNotesAria
  d.title = 'Drag to change the width of the notes, for every day. Double-click for the default width. Left and Right arrows step it.';
  d.setAttribute('data-holds-poll', '');
  d.setAttribute('data-keeps-selection', '');
  return d;
}

// The "N untimed" box in a day's all-day cell.
function notesCalendarUntimed(day, untimed) {
  const el = notesCalendarButton('cal-note-untimed', noteUntimedTip(untimed), noteUntimedRequest(day));
  el.append(notesEl('b', 'cal-note-count', String(untimed.length)), document.createTextNode(' untimed'));
  el.dataset.untimed = day;
  return el;
}

// ---------- building ----------

function notesBuild() {
  if (notesUi.el) return;
  const u = notesUi;
  u.clearBtn = notesButton('np-chip-x', '✕', 'Clear the subject (Backspace on an empty box)', () => notesClearChip());
  u.clearBtn.tabIndex = -1;
  u.clearBtn.setAttribute('aria-label', 'Clear the subject');
  u.date = notesEl('input', 'np-date');
  Object.assign(u.date, { type: 'text', maxLength: 10, placeholder: 'YYYY-MM-DD', autocomplete: 'off', inputMode: 'numeric' });
  u.date.setAttribute('aria-label', 'Day of the note');
  u.date.setAttribute('data-date-only', ''); // the picker's grid without its clock row: the time is the next field
  u.dateBtn = notesButton('np-date-btn date-pick-btn', '📅', 'Pick the day', () => {});
  u.dateBtn.setAttribute('aria-label', 'Pick the day of the note');
  wireDatePickButton(u.dateBtn, u.date); // app.js: the one date picker serves this field as it does the card form's
  u.todayBtn = notesButton('np-mode-btn np-today-btn', NOTES_RESET, 'Back to Today, the day of the moment Enter is pressed', () => notesChoose(u.date, NOTE_TODAY));
  u.dateWrap = notesEl('span', 'np-date-wrap');
  u.dateWrap.append(u.date, u.dateBtn, u.todayBtn);
  u.time = notesEl('input', 'np-time');
  Object.assign(u.time, { type: 'text', maxLength: 5, placeholder: 'HH:MM', autocomplete: 'off', inputMode: 'numeric' });
  u.time.setAttribute('aria-label', 'Time of the note');
  u.nowBtn = notesButton('np-mode-btn np-now-btn', NOTES_RESET, 'Back to Now, the time of the moment Enter is pressed', () => notesChoose(u.time, NOTE_NOW));
  u.timeWrap = notesEl('span', 'np-time-wrap');
  u.timeWrap.append(u.time, u.nowBtn);
  u.duration = notesEl('input', 'np-duration');
  Object.assign(u.duration, { type: 'text', maxLength: 6, placeholder: 'duration', autocomplete: 'off' });
  u.duration.setAttribute('aria-label', 'Duration of the note');
  u.durationWrap = notesEl('span', 'np-duration-wrap');
  u.durationWrap.append(u.duration);
  u.untimed = notesEl('input', 'np-untimed');
  u.untimed.type = 'checkbox';
  const untimedLabel = notesEl('label', 'np-untimed-label');
  untimedLabel.append(u.untimed, document.createTextNode(' untimed'));
  const when = notesEl('span', 'np-when');
  u.pick = notesEl('input', 'np-pick-input');
  Object.assign(u.pick, { type: 'text', autocomplete: 'off', placeholder: 'Card' });
  u.pick.setAttribute('aria-label', 'Card the note is about');
  u.pickWrap = notesEl('span', 'np-pick');
  u.pickWrap.append(u.pick);
  u.subject = notesEl('span', 'np-subject');
  u.subject.append(u.pickWrap, u.clearBtn);
  when.append(u.dateWrap, notesEl('span', '', 'at'), u.timeWrap, u.durationWrap, untimedLabel);
  u.pickMenu = notesHangMenu(u.pick, notesPickOptions, '', { minWidth: 320, onPick: notesPicked }); // app.js: the form's suggest-never-validate menu
  u.timeMenu = notesHangMenu(u.time, notesTimeOptions, 'np-time-menu'); // the same menu picks the time: Now, then every 15 minutes
  u.durationMenu = notesHangMenu(u.duration, notesDurationOptions, 'np-duration-menu'); // and the duration: 15m to 4h, to what ends by midnight
  u.when = when;
  const subjectRow = notesEl('div', 'np-subject-row');
  subjectRow.append(u.subject, when);
  u.tabsEl = notesEl('div', 'np-tabs');
  u.tabsEl.setAttribute('role', 'tablist');
  u.tabsEl.hidden = true;
  u.input = notesEl('textarea', 'np-input');
  u.input.rows = 1;
  textEditAttach(u.input);
  u.input.spellcheck = true;
  u.input.setAttribute('aria-label', 'Note');
  const bar = notesEl('div', 'np-bar');
  bar.append(subjectRow, u.input);
  u.bar = bar;
  u.prev = notesEl('div', 'np-prev');
  u.prev.setAttribute('aria-live', 'polite');
  u.filter = notesEl('input', 'np-filter');
  Object.assign(u.filter, { type: 'search', autocomplete: 'off', placeholder: 'Filter these notes; by:@handle' });
  u.filter.setAttribute('aria-label', 'Filter the notes below');
  u.bySlot = notesEl('span', 'np-by-slot np-who-slot');
  u.bySlot.setAttribute('role', 'group');
  u.bySlot.setAttribute('aria-label', 'Notes by');
  u.byBtns = NOTES_BY.map(([by, text, title]) => {
    const b = notesButton('np-by-btn', text, title, () => notesSetBy(by));
    b.dataset.by = by;
    return b;
  });
  u.bySlot.append(...u.byBtns);
  u.layoutSlot = notesEl('span', 'np-by-slot np-layout-slot');
  u.layoutSlot.setAttribute('role', 'group');
  u.layoutSlot.setAttribute('aria-label', 'List layout');
  u.layoutBtns = NOTES_LAYOUTS.map(([layout, text, title]) => {
    const b = notesButton('np-by-btn', text, title, () => notesSetLayout(layout));
    b.dataset.layout = layout;
    return b;
  });
  u.layoutSlot.append(...u.layoutBtns);
  const filterRow = notesEl('div', 'np-filter-row');
  const layoutSel = notesSelect('np-sel-layout', 'List layout', NOTES_LAYOUTS, (v) => notesSetLayout(v));
  const bySel = notesSelect('np-sel-by', 'Notes by', NOTES_BY, (v) => notesSetBy(v));
  filterRow.append(u.filter, u.layoutSlot, layoutSel, u.bySlot, bySel);
  u.filterRow = filterRow;
  u.rangeRow = notesEl('span', 'np-range-row');
  const rangeSlot = notesEl('span', 'np-by-slot np-range-slot');
  rangeSlot.setAttribute('role', 'group');
  rangeSlot.setAttribute('aria-label', 'Dates shown');
  u.rangeBtns = NOTES_RANGES.map(([mode, text, title]) => {
    const b = notesButton('np-by-btn', text, title, () => notesSetRangeMode(mode));
    b.dataset.range = mode;
    return b;
  });
  rangeSlot.append(...u.rangeBtns);
  u.rangeStepBtns = [-1, 1].map((dir) => {
    const b = notesButton('np-range-step', dir < 0 ? '‹' : '›', dir < 0 ? 'Previous' : 'Next', () => notesStepRange(dir));
    b.setAttribute('aria-label', dir < 0 ? 'Previous range' : 'Next range');
    b.dataset.step = String(dir);
    return b;
  });
  u.rangeLabel = notesButton('np-range-label', '', 'Back to today', () => notesRangeToday());
  u.rangeLabel.setAttribute('aria-label', 'Back to today');
  u.rangeLive = notesEl('span', 'np-range-live'); // what a change of range lists, for a screen reader
  u.rangeLive.setAttribute('role', 'status');
  u.rangeLive.setAttribute('aria-live', 'polite');
  const rangeSel = notesSelect('np-sel-range', 'Dates shown', NOTES_RANGES, (v) => notesSetRangeMode(v));
  u.rangeRow.append(rangeSlot, rangeSel, u.rangeStepBtns[0], u.rangeLabel, u.rangeStepBtns[1], u.rangeLive);
  filterRow.append(u.rangeRow);
  u.selects = [[layoutSel, () => notesLayout()], [bySel, () => u.by], [rangeSel, () => u.range.mode]];
  u.body = notesEl('div', 'np-body');
  u.foot = notesEl('div', 'np-foot');
  u.fsBtn = notesButton('icon-btn np-fs-btn', '', '', () => toggleModalFullscreen('notes')); // app.js applyModalFullscreen gives it its icon, label and pressed state
  u.fsBtn.id = 'notes-fullscreen-btn';
  notesFsHoverWire();
  u.closeBtn = notesButton('icon-btn np-close-btn', '✕', 'Close (Esc)', () => notesClose());
  u.closeBtn.setAttribute('aria-label', 'Close');
  u.head = notesEl('div', 'np-head');
  u.head.append(u.tabsEl, u.fsBtn, u.closeBtn);
  u.head.addEventListener('pointerdown', (e) => notesDragStart(e, 'move', u.head));
  u.edge = notesEl('div', 'np-edge');
  u.edge.setAttribute('aria-hidden', 'true');
  u.edge.addEventListener('pointerdown', notesEdgeStart);
  u.edge.addEventListener('dblclick', notesEdgeReset);
  u.grip = notesEl('div', 'np-grip');
  u.grip.setAttribute('aria-hidden', 'true');
  u.grip.addEventListener('pointerdown', (e) => notesDragStart(e, 'size', u.grip));
  u.el = notesEl('section', 'notes-palette hidden');
  u.el.id = 'notes-palette';
  u.el.setAttribute('role', 'dialog');
  u.el.setAttribute('aria-label', 'Notes');
  u.el.dataset.keepsSelection = '';
  u.el.append(u.head, filterRow, u.body, bar, u.prev, u.foot, u.grip, u.edge);
  document.body.append(u.el);

  u.input.addEventListener('input', () => {
    notesGrow();
    notesPaintPreview();
    if (u.finding && !notesFindHolds(u.input.value)) u.finding = false;
    if (notesScope() !== u.scoped) { u.hi = -1; notesPaintBody(); }
  });
  u.filter.addEventListener('input', () => { u.hi = -1; notesPaintBody(); });
  u.time.addEventListener('input', () => { notesPaintMode(); notesPaintPreview(); });
  u.date.addEventListener('input', () => { u.dateTyped = true; notesPaintMode(); notesPaintPreview(); });
  u.date.addEventListener('focus', () => u.date.select()); // typing over Today, or over a day, replaces it
  u.date.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); u.input.focus(); } });
  u.duration.addEventListener('input', notesPaintPreview);
  u.duration.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === 'ArrowDown') && u.durationMenu.hidden) { e.preventDefault(); u.input.focus(); } });
  u.pick.addEventListener('blur', notesCommitPick);
  u.pick.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); notesCommitPick(); } });
  u.untimed.addEventListener('change', () => { notesPaintMode(); notesPaintPreview(); u.input.focus(); });
  u.time.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === 'ArrowDown') && u.timeMenu.hidden) { e.preventDefault(); u.input.focus(); } }); // an open menu takes the arrows and Enter first
  u.filter.addEventListener('keydown', notesOnFilterKey);
  u.input.addEventListener('keydown', notesOnInputKey);
  u.input.addEventListener('focus', () => notesFocusHeld('typing', true));
  u.input.addEventListener('blur', () => notesFocusHeld('typing', false));
  bar.addEventListener('focusin', () => notesFocusHeld('focus', true));
  bar.addEventListener('focusout', () => notesFocusHeld('focus', false));
  u.body.addEventListener('keydown', notesOnBodyKey);
  u.body.addEventListener('contextmenu', notesOnRowMenu);
  u.body.addEventListener('touchstart', notesOnPressStart, { passive: true });
  u.body.addEventListener('touchmove', notesOnPressMove, { passive: true });
  u.body.addEventListener('touchend', notesOnPressEnd);
  u.body.addEventListener('touchcancel', notesOnPressEnd, { passive: true });
  u.body.addEventListener('scroll', notesPressCancel, { passive: true });
  u.body.addEventListener('focusin', (e) => {
    const row = e.target.closest && e.target.closest('.np-note');
    if (row) u.hi = notesRows().indexOf(row);
  });
  u.body.addEventListener('click', (e) => {
    const chip = e.target.closest && e.target.closest('code.mention.same');
    if (chip && chip.dataset.groupId) openNotes({ kind: 'group', gid: chip.dataset.groupId });
    else if (chip) { notesClose(); openCard(chip.dataset.cardId); }
  });
  u.el.addEventListener('keydown', notesOnFullscreenKey, true); // ahead of the boxes' own Enter
  u.el.addEventListener('keydown', notesOnPaletteKey);
}

// A note box is as high as its text, up to a cap (notes.js noteBoxSize); the box is measured at its
// own width, so wrapped lines count. A box that is not shown has no height to measure: it keeps
// auto and is sized when it is next painted.
function notesGrowBox(box) {
  box.style.height = 'auto';
  if (!box.scrollHeight) return;
  const css = getComputedStyle(box);
  const px = (v) => parseFloat(v) || 0;
  const border = px(css.borderTopWidth) + px(css.borderBottomWidth);
  const size = noteBoxSize({
    content: box.scrollHeight + border,
    line: px(css.lineHeight) || px(css.fontSize) * 1.4,
    chrome: px(css.paddingTop) + px(css.paddingBottom) + border,
    windowHeight: window.innerHeight,
    ...(notesUi.el && notesUi.el.classList.contains('fullscreen') && notesFullscreenLocked() === null ? NOTES_FULLSCREEN_BOX : {}),
  });
  box.style.height = `${size.height}px`;
  box.style.overflowY = size.scroll ? 'auto' : 'hidden';
}

// The subject line shows while focus is in the note bar, and the hint line (what Enter will write) while the
// box has it. Both go a moment after the focus leaves, so a click that took the focus lands before the
// list and the box move under it.
const NOTES_FOCUS_CLASS = { typing: 'np-typing', focus: 'np-focus' };
const NOTES_FOCUS_LINGER_MS = 250;

function notesFocusHeld(kind, on) {
  const u = notesUi;
  clearTimeout(u.leaveTimers[kind]);
  if (on) { u.el.classList.add(NOTES_FOCUS_CLASS[kind]); return; }
  u.leaveTimers[kind] = setTimeout(() => {
    const at = document.activeElement;
    if (!(kind === 'typing' ? at === u.input : u.bar.contains(at))) u.el.classList.remove(NOTES_FOCUS_CLASS[kind]);
  }, NOTES_FOCUS_LINGER_MS);
}

// The two classes read at once from where the focus is: when the palette opens or closes, which the focus
// events of a box focused by a script need not say in time.
function notesFocusSync() {
  const u = notesUi;
  const at = document.activeElement;
  clearTimeout(u.leaveTimers.typing);
  clearTimeout(u.leaveTimers.focus);
  u.el.classList.toggle(NOTES_FOCUS_CLASS.typing, at === u.input);
  u.el.classList.toggle(NOTES_FOCUS_CLASS.focus, !!at && u.bar.contains(at));
}

const notesGrow = () => notesGrowBox(notesUi.input);

// Fullscreen is room: a note box may grow to this many lines, and to this share of the window, before it
// scrolls inside (notes.js noteBoxSize).
const NOTES_FULLSCREEN_BOX = { lines: 30, share: 0.7 };

// The one place that decides where the palette has a choice: from this window width up. Under it (a
// phone) the palette is always full screen, as the card details are: whatever was saved, the button is
// hidden, Alt+Enter does nothing and the note boxes keep their ordinary cap.
const NOTES_FULLSCREEN_MIN_WIDTH = 760;
const notesFullscreenLocked = () => (window.innerWidth < NOTES_FULLSCREEN_MIN_WIDTH ? true : null);

// The palette is the popup Alt+Enter and the fullscreen button answer for when it is open and nothing but the
// card details is up besides it (the key guard names that one popup, as for the other notes keys).
function notesOnTop() {
  return !!notesUi.el && !!notesUi.sub && keyGuardSurface(document, NOTES_DETAIL) === null;
}

// From the width the palette has a choice (NOTES_FULLSCREEN_MIN_WIDTH), the open palette that is not full screen
// has its place (notes-place.js): a dock on the right or on the left, under the header, and the page is told so
// that the board gives it the room (body.notes-docked, with body.notes-dock-left for the left; app.css), or a
// floating panel over the board, from which nothing shrinks. A phone never docks or floats: its palette is
// always full screen, and has no menu.
function notesDockSync() {
  const u = notesUi;
  const open = notesIsOpen();
  const place = open ? notesPlace() : 'right';
  const full = open && u.el.classList.contains('fullscreen');
  document.body.classList.toggle('notes-docked', open && !full && place !== 'float');
  document.body.classList.toggle('notes-dock-left', open && !full && place === 'left');
  if (!open || full || place === 'float') document.documentElement.style.removeProperty('--np-dock-w');
  else notesPaintDockWidth();
  if (!open) return;
  u.el.classList.toggle('np-left', place === 'left');
  u.el.classList.toggle('np-float', place === 'float');
  if (notesFullscreenLocked() !== null) notesPlaceMenuClose(false);
  notesPaintBox();
}

// ---------- the place ----------

const NOTES_PLACES = [['right', 'Dock right'], ['left', 'Dock left'], ['float', 'Floating']];
const nplSvg = (view, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const NPL_FRAME = '<rect x="1" y="1.5" width="20" height="13" rx="1.5"/>';
const NOTES_PLACE_MENU_ICON = {
  right: nplSvg('0 0 22 16', `${NPL_FRAME}<rect x="13.5" y="1.5" width="7.5" height="13" fill="currentColor" stroke="none"/>`),
  left: nplSvg('0 0 22 16', `${NPL_FRAME}<rect x="1" y="1.5" width="7.5" height="13" fill="currentColor" stroke="none"/>`),
  float: nplSvg('0 0 22 16', `${NPL_FRAME}<rect x="10.5" y="5.5" width="8" height="7" rx="1" fill="currentColor" stroke="none"/>`),
  full: nplSvg('0 0 22 16', '<rect x="1" y="1.5" width="20" height="13" rx="1.5" fill="currentColor"/>'),
};
const NOTES_BOX_VARS = [['--np-fx', 'x'], ['--np-fy', 'y'], ['--np-fw', 'w'], ['--np-fh', 'h']];

const notesWindow = () => ({ w: window.innerWidth, h: window.innerHeight });

// The board's place and floating box, kept in this browser (notes-place.js); read once per board, like the layout.
function notesPlace() {
  const u = notesUi;
  if (u.placeFor !== state.projectName) {
    const storage = prefsStorage();
    u.place = storage ? notePlaceLoad(storage, state.projectName) : 'right';
    u.box = storage ? notePlaceBoxLoad(storage, state.projectName) : null;
    u.dockW = storage ? notePlaceWidthLoad(storage, state.projectName) : null;
    u.placeFor = state.projectName;
  }
  return u.place;
}

// The floating box as it is drawn: the kept one, or the first, held inside the window as it is now. What is kept
// stays as it was saved, so a window that grows again gives the box back its place.
const notesBox = () => notePlaceBoxClamp(notesUi.box || notePlaceBoxFirst(notesWindow()), notesWindow());

function notesPaintBox() {
  const style = notesUi.el.style;
  if (notesPlace() !== 'float') {
    for (const [name] of NOTES_BOX_VARS) style.removeProperty(name);
    return;
  }
  const box = notesBox();
  for (const [name, key] of NOTES_BOX_VARS) style.setProperty(name, `${box[key]}px`);
}

// The dock's width as it is drawn: the kept one held inside the window as it is now (what is kept stays as it was
// saved, so a window that grows again gives the width back), or app.css's default where none is kept.
function notesPaintDockWidth() {
  const root = document.documentElement.style;
  const kept = notesUi.dockW;
  if (kept) root.setProperty('--np-dock-w', `${notePlaceDockClamp(kept, notesWindow())}px`);
  else root.removeProperty('--np-dock-w');
}

// A drag of the docked palette's inner edge sets the dock's width; a double-click on it goes back to the default.
function notesEdgeStart(e) {
  const u = notesUi;
  const place = notesPlace();
  if (!u.sub || e.button || place === 'float' || u.el.classList.contains('fullscreen') || notesFullscreenLocked() !== null) return;
  notesPlaceMenuClose(false);
  const from = { x: e.clientX, w: u.el.getBoundingClientRect().width };
  if (e.preventDefault) e.preventDefault();
  try { u.edge.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic pointer can't be captured */ }
  const move = (ev) => {
    if (ev.buttons === 0) { end(); return; }
    u.dockW = notePlaceDockResize(from.w, ev.clientX - from.x, place, notesWindow());
    notesPaintDockWidth();
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    try { u.edge.releasePointerCapture(e.pointerId); } catch (err) { /* it was let go already */ }
    const storage = prefsStorage();
    if (storage && u.dockW) notePlaceWidthSave(storage, state.projectName, u.dockW);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function notesEdgeReset() {
  const u = notesUi;
  notesPlace();
  u.dockW = null;
  const storage = prefsStorage();
  if (storage) notePlaceWidthSave(storage, state.projectName, null);
  notesPaintDockWidth();
}

function notesSetPlace(place) {
  const u = notesUi;
  if (!NOTE_PLACES.includes(place)) return;
  notesPlace();
  notesPlaceMenuClose(false);
  u.place = place;
  const storage = prefsStorage();
  if (storage) notePlaceSave(storage, state.projectName, place);
  if (u.el.classList.contains('fullscreen')) toggleModalFullscreen('notes'); // a place is chosen to be seen: it leaves full screen
  else notesDockSync();
}

// A drag of the head moves a floating palette, a drag of the corner grip sizes it; both are held inside the
// window, and the box is kept when the pointer lifts. A press on a button or a field of the head is theirs. The
// pressed element captures the pointer, so a drag past the window's edge is still heard; a move that finds no
// button down means the lift was missed (let go outside the page), and ends the drag as the lift would.
function notesDragStart(e, mode, holder) {
  const u = notesUi;
  if (!u.sub || e.button || notesPlace() !== 'float' || u.el.classList.contains('fullscreen') || notesFullscreenLocked() !== null) return;
  if (mode === 'move' && e.target && e.target.closest && e.target.closest('button, input, select, textarea, a')) return;
  notesPlaceMenuClose(false); // the cancelled press below never becomes the mousedown that closes it
  const from = { x: e.clientX, y: e.clientY, box: notesBox() };
  if (e.preventDefault) e.preventDefault(); // no text selection begins under the drag
  try { holder.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic pointer can't be captured */ }
  const move = (ev) => {
    if (ev.buttons === 0) { end(); return; }
    const dx = ev.clientX - from.x;
    const dy = ev.clientY - from.y;
    u.box = mode === 'move' ? notePlaceBoxMove(from.box, dx, dy, notesWindow()) : notePlaceBoxResize(from.box, dx, dy, notesWindow());
    notesPaintBox();
  };
  const end = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    try { holder.releasePointerCapture(e.pointerId); } catch (err) { /* it was let go already */ }
    const storage = prefsStorage();
    if (storage && u.box) notePlaceBoxSave(storage, state.projectName, u.box);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

// The Place menu (the card menu's look: .context-menu): the three places as radio items with a check on the
// current one, a divider, and Full screen with its key. It opens with the focus on the current place; the
// arrows move, Enter or Space press the item, Esc closes the menu and not the palette.
// The full screen button's rest shows the Place menu under it (notes-place-hover.js has the waits): a mouse or
// a pen only, from the width the palette has a choice, and never over a menu the keyboard opened. A press
// on the button is the click that toggles full screen, with no menu.
const notesPlaceHover = notePlaceHover({
  show: () => {
    const u = notesUi;
    if (u.placeMenu || u.fsBtn.hidden || notesFullscreenLocked() !== null || !notesOnTop()) return;
    notesPlaceMenuOpen(true);
  },
  hide: () => { if (notesUi.placeMenu && notesUi.placeMenu.hover) notesPlaceMenuClose(false); },
  isOpen: () => !!notesUi.placeMenu && notesUi.placeMenu.hover,
});

function notesFsHoverWire() {
  const b = notesUi.fsBtn;
  const mouse = (e) => e.pointerType === 'mouse' || e.pointerType === 'pen';
  b.addEventListener('pointerenter', (e) => { if (mouse(e)) notesPlaceHover.enter(); });
  b.addEventListener('pointerleave', (e) => { if (mouse(e)) notesPlaceHover.leave(); });
  b.addEventListener('pointerdown', (e) => { if (mouse(e)) notesPlaceHover.press(); });
  b.setAttribute('aria-haspopup', 'menu');
  notesPlaceMenuExpanded(false);
  b.addEventListener('contextmenu', (e) => { // a touch long press, where the browser fires one, and a right-click
    if (b.hidden || notesFullscreenLocked() !== null) return;
    e.preventDefault();
    notesPlaceMenuClose(false);
    notesPlaceMenuOpen();
  });
  b.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' || e.ctrlKey || e.metaKey || e.shiftKey || b.hidden || notesFullscreenLocked() !== null) return;
    e.preventDefault();
    notesPlaceMenuClose(false);
    notesPlaceMenuOpen();
  });
}

function notesPlaceMenuExpanded(open) {
  const b = notesUi.fsBtn;
  b.setAttribute('aria-expanded', String(open));
}

function notesPlaceMenuClose(refocus) {
  const u = notesUi;
  const m = u.placeMenu;
  if (!m) return;
  u.placeMenu = null;
  notesPlaceHover.cancel();
  const typing = m.hover && !m.el.contains(document.activeElement); // a menu the pointer opened leaves the typing where it is
  m.el.remove();
  notesPlaceMenuExpanded(false);
  if (refocus && !typing && !u.fsBtn.hidden) u.fsBtn.focus();
}

function notesPlaceMenuOpen(hover) {
  const u = notesUi;
  notesMenuClose();
  hideContextMenu(); // app.js: the card menu closes on a click, which a right-click never makes
  const place = notesPlace();
  const el = notesEl('div', 'context-menu np-place-menu');
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', 'Place');
  el.tabIndex = -1;
  const item = (cls, text, icon, onclick) => {
    const b = notesEl('button', `np-place-item ${cls}`.trim());
    b.type = 'button';
    b.innerHTML = icon;
    b.append(notesEl('span', 'np-place-label', text));
    b.addEventListener('click', (e) => { e.stopPropagation(); onclick(); });
    return b;
  };
  const places = NOTES_PLACES.map(([name, label]) => {
    const b = item('', label, NOTES_PLACE_MENU_ICON[name], () => { notesPlaceMenuClose(true); notesSetPlace(name); });
    b.dataset.place = name;
    b.setAttribute('role', 'menuitemradio');
    b.setAttribute('aria-checked', String(name === place));
    return b;
  });
  const full = item('np-place-full', 'Full screen', NOTES_PLACE_MENU_ICON.full, () => { notesPlaceMenuClose(true); toggleModalFullscreen('notes'); });
  full.setAttribute('role', 'menuitem');
  full.dataset.hint = 'Alt+Enter';
  const sep = notesEl('div', 'ctx-sep');
  sep.setAttribute('role', 'separator');
  el.append(notesEl('div', 'np-place-title', 'Place'), ...places, sep, full);
  document.body.append(el);
  const items = [...places, full];
  u.placeMenu = { el, items, hover: !!hover };
  notesPlaceMenuExpanded(true);
  if (hover) {
    el.addEventListener('pointerenter', () => notesPlaceHover.enter());
    el.addEventListener('pointerleave', () => notesPlaceHover.leave());
  }
  const at = u.fsBtn.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - rect.width - 8))}px`;
  el.style.top = `${Math.max(4, Math.min(at.bottom + 4, window.innerHeight - rect.height - 8))}px`;
  if (!hover) items[NOTES_PLACES.findIndex(([name]) => name === place)].focus(); // a menu the pointer opened leaves the typing where it is
}

function onNotesPlaceMenuKey(e) {
  const m = notesUi.placeMenu;
  if (!m || (m.hover && !m.el.contains(document.activeElement))) return;
  if (e.key === 'Enter' && e.altKey) return; // Alt+Enter is the page's full screen key, whatever has the focus
  if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; } // the focused item's own press
  e.preventDefault();
  e.stopImmediatePropagation();
  const at = m.items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') m.items[(at + 1) % m.items.length].focus();
  else if (e.key === 'ArrowUp') m.items[(at <= 0 ? m.items.length : at) - 1].focus();
  else if (e.key === 'Escape' || e.key === 'Tab') notesPlaceMenuClose(true);
}

// The boxes are measured at the width fullscreen changed, and the room they may take has changed too.
function notesFullscreenChanged() {
  const u = notesUi;
  notesPlaceMenuClose(true); // a menu open under Alt+Enter would stand at the old box's button
  notesDockSync();
  if (!u.sub) return;
  notesGrow();
  u.body.querySelectorAll('.np-edit-text').forEach(notesGrowBox);
}

// Alt+Enter inside the palette toggles its fullscreen, from any box of it, and never reaches the box's own
// Enter (which writes a note). Read in the capture phase, ahead of the target's handlers.
function notesOnFullscreenKey(e) {
  if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !notesUi.sub) return;
  e.preventDefault();
  e.stopPropagation();
  if (notesOnTop()) toggleModalFullscreen('notes');
}

// ---------- opening and closing ----------

// Open the palette. `req` is what asks for it (notes.js, noteSubjectFrom): a card's notes
// ({ kind: 'card-notes', id }), a day's slot or untimed box, a card or group to write on
// ({ target }), or nothing ({}) to start on no card. A `focus` ({ file, index }, a Calendar chip's
// note) focuses that note's row instead of the write box, when the list holds it.
function openNotes(req) {
  if (!notesOn() && !state.groups && !scratchpadOn() && !todosOn()) return;
  notesBuild();
  const u = notesUi;
  const ctx = notesCtx();
  const sub = noteSubjectKept(u.sub, noteSubjectFrom(req || {}, { today: ctx.today, isGroup: (id) => notesGroup(id) !== null }), req);
  if (sub.kind === 'card' && !notesCard(sub.id)) return;
  if (sub.kind === 'group' && !notesGroup(sub.id)) return;
  if (!notesOn() && sub.kind !== 'group' && !(sub.kind === 'card' && (scratchpadOn() || todosOn())) && !notesOwnsPads(sub)) return;
  const same = u.sub && JSON.stringify(u.sub) === JSON.stringify(sub);
  if (!u.sub && document.activeElement && !u.el.contains(document.activeElement)) u.opener = document.activeElement;
  u.sub = sub;
  u.finding = false;
  u.tab = req && req.kind === 'group' ? 'group' : req && req.kind === 'scratchpad' ? 'scratch' : req && req.kind === 'todos' ? 'todos' : same ? u.tab : 'notes';
  if (!notesTabs().includes(u.tab)) u.tab = notesTabs()[0];
  if (!same) {
    u.written = [];
    u.input.value = '';
    u.filter.value = '';
    u.by = 'all';
    u.dateTyped = false;
    notesGrow();
    notesResetTime();
  } else notesFollowDay();
  u.range = noteRangeFor(sub, req, ctx.today);
  u.rangeTouched = false;
  u.hi = -1;
  u.el.classList.toggle('np-over-detail', notesDetailId() !== null);
  applyModalFullscreen('notes'); // the board's saved choice, on every open
  u.el.classList.remove('hidden');
  notesDockSync();
  notesPaint();
  const row = u.tab === 'notes' && req && req.focus ? notesRowOf(req.focus) : -1;
  if (row >= 0) notesFocusRow(row);
  else if (u.tab !== 'notes') notesFocusGroupPanel(); else u.input.focus();
  notesFocusSync();
  scheduleBackSync(); // over the card details a Back closes it, so the page keeps an entry for it
}

// The tabs a subject has (notes.js noteTabs): Notes (when the board keeps a logbook), a group's
// Group tab, the Scratchpad of a card or group (when the board keeps scratchpads) and its Todos (when
// the board keeps todo lists).
function notesTabs() {
  return noteTabs(notesUi.sub, { notesOn: notesOn(), scratchpadOn: scratchpadOn(), todosOn: todosOn() });
}

function notesSetTab(tab) {
  const u = notesUi;
  if (!u.sub || !notesTabs().includes(tab)) return;
  u.tab = tab;
  u.hi = -1;
  u.groupSig = '';
  notesPaint();
  if (tab !== 'notes') notesFocusGroupPanel(); else u.input.focus();
}

function notesFocusGroupPanel() {
  const first = notesUi.body.querySelector('input, button');
  if (first) first.focus({ preventScroll: true });
}

function notesClose() {
  const u = notesUi;
  notesMenuClose();
  notesPlaceMenuClose(false);
  notesDropListMenus();
  if (!u.sub) return false;
  u.sub = null;
  u.finding = false;
  u.tab = 'notes';
  u.groupSig = '';
  u.written = [];
  u.hi = -1;
  u.editing = 0;
  u.el.classList.add('hidden');
  u.body.replaceChildren();
  u.input.value = '';
  u.filter.value = '';
  u.by = 'all';
  u.dateTyped = false;
  u.pickMenu.hidden = true;
  u.timeMenu.hidden = true;
  u.durationMenu.hidden = true;
  const back = u.opener;
  u.opener = null;
  if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  if (u.el.contains(document.activeElement)) document.activeElement.blur(); // never leave the focus in the hidden palette
  notesFocusSync();
  notesDockSync();
  scheduleBackSync();
  return true;
}

// The clock moved on: a subject and a range that took their day from it move to the new today (what
// the request gave, and what the person stepped to, stays). -> whether either moved.
function notesFollowDay() {
  const u = notesUi;
  const today = localTodayStr();
  const sub = noteSubjectOnDay(u.sub, today);
  const range = noteRangeOnDay(u.range, today);
  const moved = sub !== u.sub || range !== u.range;
  u.sub = sub;
  u.range = range;
  return moved;
}

// The page's clock ticked, or the page became visible again: the fields say Today and Now, or a value
// the person picked, so only the preview, which resolves them, is drawn again; when the day turned,
// the list, chip and range are repainted around the new today.
function notesFollowClock() {
  const u = notesUi;
  if (!u.sub) return;
  const day = u.sub.day;
  const anchor = u.range.anchor;
  notesFollowDay();
  notesPaintPreview();
  if (u.sub.day !== day || u.range.anchor !== anchor) {
    u.groupSig = ''; // a group's tab says whether it is running today
    notesOnBoard();
  }
}

// The fields go back to what they start as: Today and Now, or the day and time the request gave. A day
// the person chose (typed, picked or Today pressed) is kept while the palette is aimed elsewhere.
function notesResetTime() {
  const u = notesUi;
  if (u.sub) notesFollowDay();
  const sub = u.sub || { clockDay: true };
  u.untimed.checked = sub.kind === 'untimed' || !!sub.untimed;
  u.time.value = noteTimeField(sub);
  notesStartDuration();
  if (!u.dateTyped) u.date.value = noteDayField(sub);
  notesPaintMode();
}

// The duration field as a new note starts it: the board's default duration (config.yaml noteDuration),
// else empty. A value the person types or picks differs from it, and is then written as it stands.
function notesStartDuration() {
  const u = notesUi;
  u.durationDefault = notesBoardDuration();
  u.duration.value = u.durationDefault;
}

// The fields' state as the person sees it: the time is off under the untimed tick, and Today and Now
// read as pressed while their field says so.
function notesPaintMode() {
  const u = notesUi;
  u.time.disabled = u.untimed.checked;
  u.nowBtn.disabled = u.untimed.checked;
  u.todayBtn.setAttribute('aria-pressed', String(noteIsToday(u.date.value)));
  u.nowBtn.setAttribute('aria-pressed', String(noteIsNow(u.time.value)));
}

// Today or Now pressed: the field says the word again, and Enter works it out when it is pressed.
function notesChoose(field, word) {
  const u = notesUi;
  if (!u.sub) return;
  field.value = word;
  if (field === u.date) u.dateTyped = true;
  notesPaintMode();
  notesPaintPreview();
  u.input.focus();
}

// The time menu: Now first, then every 15 minutes.
function notesTimeOptions() {
  const options = [{ value: NOTE_NOW }];
  for (let min = 0; min < 24 * 60; min += 15) options.push({ value: kanbanDurations.hhmm(min) });
  return options;
}

// The duration menu: 15m to 4h, only what ends by midnight from the time Enter would write now. Every
// keystroke opens it again, so it reads that time from the line's start and the fields alone, never the
// whole write plan.
function notesDurationOptions() {
  const u = notesUi;
  const at = u.sub ? noteWriteTime(noteLineTime(u.input.value.trim().split('\n')[0]), u.sub, notesField(), { now: notesNow() }).at : null;
  return noteDurationOptions(at).map((value) => ({ value }));
}

// The palette has a new subject: back to its Notes tab with nothing written yet, nothing highlighted
// and the range the opening rule gives that subject (on the Calendar, for a subject aimed at nothing,
// the Calendar's own range).
function notesRetargeted() {
  const u = notesUi;
  u.finding = false;
  u.tab = 'notes';
  u.written = [];
  u.hi = -1;
  u.range = noteRangeFor(u.sub, notesCalendarOpening(), localTodayStr());
  u.rangeTouched = false;
}

function notesClearChip() {
  const u = notesUi;
  if (!u.sub || u.sub.kind === 'none') return;
  if (!notesOn()) { notesClose(); return; }
  u.sub = noteSubjectCleared(u.sub, localTodayStr());
  notesRetargeted();
  notesResetTime();
  notesPaint();
  u.input.focus();
}

// ---------- painting ----------

function notesPlan() {
  return noteWritePlan(noteParseLine(notesUi.input.value, notesKnown()), notesUi.sub, notesField(), notesCtx());
}

function notesPaintPreview() {
  const u = notesUi;
  if (!u.sub) return;
  const plan = notesPlan();
  const text = notePreview(plan, { label: notesLabel, dayName: noteDayName, today: localTodayStr() });
  u.prev.className = `np-prev${plan.bad ? ' bad' : !plan.text && plan.scopeTo === null ? ' idle' : ''}`;
  u.prev.replaceChildren(notesEl('span', 'np-prev-key', '↵'), notesEl('span', 'np-prev-text', text), notesEl('span', 'np-prev-hint', 'Shift+↵ new line'));
}

// One key of the palette's foot: the key, then what it does. The Todos tab repaints its own with it.
function notesHint(key, what) {
  const s = notesEl('span');
  s.append(notesEl('kbd', '', key), document.createTextNode(` ${what}`));
  return s;
}

function notesPaint() {
  const u = notesUi;
  if (!u.sub) return;
  const chipOn = u.sub.kind !== 'none';
  u.clearBtn.hidden = !chipOn;
  u.input.placeholder = noteIsTarget(u.sub) ? 'Write a note' : 'Write a note; #7 picks the card';
  notesPaintTabs();
  const panel = u.tab !== 'notes';
  for (const el of [u.when, u.input, u.prev, u.filterRow]) el.hidden = panel;
  u.el.classList.toggle('np-panel', panel); // a panel tab keeps the subject, so it still says which card or group it is about
  notesPaintPick();
  if (!panel) { notesGrow(); notesPaintRange(); }
  const hint = notesHint;
  if (panel) {
    notesPaintBody();
    const hints = u.tab === 'scratch' ? [hint('Ctrl+↵', 'save'), hint('Esc', 'close')] : u.tab === 'todos' ? todosHints().map(([key, what]) => hint(key, what)) : [hint('Esc', 'close')];
    u.foot.replaceChildren(...hints);
    return;
  }
  notesPaintPreview();
  notesPaintBody();
  u.foot.replaceChildren(hint('↵', 'write'), hint('↓', 'notes'), hint('e', 'edit'), hint('a', 'assign'), hint('d d', 'delete'), ...(chipOn ? [hint('⌫', 'clear the chip')] : []), hint('Esc', notesChipClearable() ? 'clear the chip' : 'close'));
}

// The tab row: shown only when the subject has more than one tab.
function notesPaintTabs() {
  const u = notesUi;
  const tabs = notesTabs();
  u.tabsEl.hidden = tabs.length < 2;
  const names = { notes: 'Notes', group: 'Group', scratch: 'Scratchpad', todos: 'Todos' };
  u.tabsEl.replaceChildren(...tabs.map((t) => {
    const key = `Alt+${tabs.indexOf(t) + 1}`;
    const b = notesButton(`np-tab${t === u.tab ? ' on' : ''}`, names[t], `${names[t]} (${key})`, () => notesSetTab(t));
    b.dataset.key = key; // drawn after the name by the stylesheet, with an empty alternative text: the button's name stays its text
    b.setAttribute('aria-keyshortcuts', key);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(t === u.tab));
    b.dataset.tab = t;
    return b;
  }));
}

function notesSetBy(by) {
  const u = notesUi;
  u.by = by;
  u.hi = -1;
  notesPaintBody();
}

function notesSetLayout(layout) {
  const u = notesUi;
  u.layout = layout;
  u.layoutFor = state.projectName;
  const storage = prefsStorage();
  if (storage) noteLayoutSave(storage, state.projectName, layout);
  u.hi = -1;
  notesPaintBody();
}

function notesPaintBody() {
  const u = notesUi;
  notesMenuClose();
  notesDropListMenus();
  if (!u.sub) return;
  for (const b of u.byBtns) b.setAttribute('aria-pressed', String(b.dataset.by === u.by));
  for (const b of u.layoutBtns) b.setAttribute('aria-pressed', String(b.dataset.layout === notesLayout()));
  notesSyncSelects();
  const scroll = u.body.scrollTop;
  u.editing = 0; // the rows are built anew: none is being edited
  if (u.tab === 'group') {
    u.groupSig = groupSignature(notesGroup(u.sub.id));
    u.body.replaceChildren(groupPanel(u.sub.id));
  } else if (u.tab === 'scratch') {
    u.owner = notesPanelTarget('scratch');
    u.body.replaceChildren(scratchPanel(u.owner));
  } else if (u.tab === 'todos') {
    u.owner = notesPanelTarget('todos');
    u.body.replaceChildren(todosPanel(u.owner));
  } else {
    u.body.replaceChildren(notesList());
  }
  u.body.scrollTop = scroll;
}

// The card the note box narrows the list to: Ctrl+F started a find (`finding`), the box holds `#` and an id,
// and the palette is aimed at no card. A `#id` typed by hand starts none. The filter field is not written to; this rides on the list beside it.
function notesScope() {
  return notesUi.sub && !noteIsAboutCards(notesUi.sub) ? notesFindScope(notesUi.finding, notesUi.input.value) : null;
}

function notesList() {
  const u = notesUi;
  const sub = u.sub;
  const scope = notesScope();
  u.scoped = scope;
  const fresh = new Set(u.written);
  const all = notesAll();
  const group = sub.kind === 'group' ? notesGroup(sub.id) : null;
  // A scope looks across every date, the range Enter's aim gives the card; the range row is left as it is.
  const range = scope === null ? { ...u.range, touched: u.rangeTouched } : { mode: 'all', anchor: u.range.anchor, touched: true };
  const mine = noteListNotes(all, sub, range, { members: () => (group ? group.cards : []) });
  const shown = new Set(noteFilter(mine, u.filter.value, notesLabel, { by: u.by, assignees: state.assignees }).filter((n) => scope === null || NOTE_IDS.idKey(n.target) === scope));
  const notes = mine.filter((n) => shown.has(n) || fresh.has(notesKey(n)));
  for (const n of all) if (fresh.has(notesKey(n)) && !notes.includes(n)) notes.push(n);
  if (!notes.length) {
    const typed = u.filter.value.trim();
    const ranged = u.range.mode !== 'all' && !(sub.kind === 'none' && u.range.mode === 'day' && u.range.anchor === localTodayStr());
    const none = sub.kind === 'none' ? 'No notes today yet.' : 'No notes here yet. Enter writes the first one.';
    const text = scope !== null ? `No note here is on #${scope}.` : mine.length ? (typed ? `No note here matches “${typed}”${u.by === 'all' ? '' : ` by ${u.by === 'human' ? 'a human' : 'an AI'}`}.` : `No note here is by ${u.by === 'human' ? 'a human' : 'an AI'}.`) : ranged ? `No notes in ${noteRangeLabel(u.range.mode, u.range.anchor)} yet.` : none;
    return notesEl('p', 'np-empty', text);
  }
  const today = localTodayStr();
  const multiDay = new Set(notes.map((n) => n.day)).size > 1;
  const wrap = notesEl('div', `np-notes${notes.some((n) => n.at && n.duration) ? ' np-ranges' : ''}`); // a range is wider than a time: every row's time column widens with it
  const first = noteIsTarget(sub) ? sub.id : null;
  if (notesLayout() === 'timeline') {
    const one = noteOneTarget(notes);
    for (const day of noteTimeline(notes, { first })) {
      const block = notesEl('section', 'np-ngroup np-tgroup');
      block.dataset.day = day.day;
      if (one) {
        block.append(notesDayHead(day.notes[0].target, day.day, day.notes.length, today, multiDay));
      } else if (multiDay || day.day !== today) {
        const head = notesEl('div', 'np-nhead');
        head.append(notesEl('span', 'np-nday np-nday-only', notesDayText(day.day, today)), notesEl('span', 'np-nhead-count', String(day.notes.length)));
        block.append(head);
      }
      for (const n of day.notes) {
        const row = notesRow(n, true, one);
        if (fresh.has(notesKey(n))) row.classList.add('np-new');
        block.append(row);
      }
      wrap.append(block);
    }
    return wrap;
  }
  for (const section of noteGroups(notes, { first })) {
    const head = notesDayHead(section.target, section.day, section.notes.length, today, multiDay);
    const block = notesEl('section', 'np-ngroup');
    block.dataset.day = section.day;
    block.dataset.target = section.target;
    block.append(head);
    for (const n of section.notes) {
      const row = notesRow(n);
      if (fresh.has(notesKey(n))) row.classList.add('np-new');
      block.append(row);
    }
    wrap.append(block);
  }
  return wrap;
}

// The head of one day's notes about one card or group: its name, the day where the list spans days or the
// day is not today, then the count. Grouped heads every section so; Timeline does when one target is listed.
function notesDayHead(target, day, count, today, multiDay) {
  const head = notesEl('div', 'np-nhead');
  head.append(notesTargetLabel(target, 'np-nhead-label'));
  if (multiDay || day !== today) head.append(notesEl('span', 'np-nday', notesDayText(day, today)));
  head.append(notesEl('span', 'np-nhead-count', String(count)));
  return head;
}

const notesDayText = (day, today) => `${noteDayName(day)}${day === today ? ' · today' : ''}`;

// A card or group as a heading or a row names it: a link that opens the card (or the group's notes),
// plain text for a note about nothing or about an id the board no longer has.
function notesTargetLabel(target, className, short = false) {
  const known = notesCard(target) || notesGroup(target);
  const shown = short && known ? (notesCard(target) ? `#${target}` : target) : notesLabel(target);
  if (!known) { const span = notesEl('span', className, shown); span.title = shown; return span; }
  return notesButton(className, shown, notesLabel(target), () => {
    if (notesCard(target)) { notesClose(); openCard(target); } else openNotes({ kind: 'group', gid: target });
  });
}

// ---------- one note ----------

// `named`: the timeline's row, which says which card or group it is about, unless `one`: every listed note
// is about the same one, so the column would repeat it.
function notesRow(note, named = false, one = false) {
  const row = notesEl('div', `np-note${named ? ' np-tl' : ''}${named && one ? ' np-one' : ''}`);
  row.tabIndex = -1;
  row.dataset.day = note.day;
  row.dataset.target = note.target;
  row.dataset.noteFile = note.file;
  row.dataset.noteIndex = String(note.index);
  let sureTimer = 0;
  let sure = false;
  const sureMark = () => notesEl('span', 'np-sure', 'Sure?');
  const remove = () => {
    if (!sure) {
      sure = true;
      row.append(sureMark());
      clearTimeout(sureTimer);
      sureTimer = setTimeout(() => {
        sure = false;
        const mark = row.querySelector('.np-sure');
        if (mark) mark.remove();
        if (row.npActs.onSure) row.npActs.onSure();
      }, 3500);
      if (row.npActs.onSure) row.npActs.onSure();
      return;
    }
    clearTimeout(sureTimer);
    notesDo('DELETE', '/api/notes', { ref: noteRef(note) }, row);
  };
  let editMenus = [];
  let dayField = null; // the day field of the edit box or of the Day row, while one is open
  const dropEditMenus = () => { for (const m of editMenus) notesDropListMenus(m); editMenus = []; };
  const dropDayPicker = () => { if (dayField && datePickerFor === dayField) closeDatePicker(); dayField = null; };
  // A day field with the date picker's button (app.js: the one date picker). Where the row has no room for the
  // button it is hidden, and a click in the field opens the picker; a turn later, because the page's own click
  // handler closes the picker on any click outside it and its buttons.
  const dayInput = (className, label) => {
    const input = notesEl('input', className);
    Object.assign(input, { type: 'text', value: note.day, maxLength: 10, placeholder: 'YYYY-MM-DD', autocomplete: 'off', inputMode: 'numeric' });
    input.setAttribute('aria-label', label);
    input.setAttribute('data-date-only', ''); // the picker's grid without its clock row
    const pick = notesButton('np-date-btn date-pick-btn', '📅', 'Pick the day', () => {});
    pick.setAttribute('aria-label', 'Pick the day');
    wireDatePickButton(pick, input);
    input.addEventListener('click', () => {
      if (pick.offsetParent !== null) return;
      const was = datePickerFor === input;
      setTimeout(() => { if (!was && input.isConnected) openDatePicker(input, input); }, 0);
    });
    dayField = input;
    return { input, pick };
  };
  const view = () => {
    if (row.classList.contains('editing')) { notesUi.editing -= 1; row.classList.remove('editing'); }
    dropEditMenus();
    dropDayPicker();
    const time = notesEl('span', `np-note-time${note.at || note.duration ? '' : ' untimed'}`, noteTimeLabel(note));
    const by = notesEl('span', 'np-note-by', note.by || '');
    by.title = note.by || '';
    const text = notesEl('div', 'np-note-text');
    notesTextInto(text, note.note);
    row.replaceChildren(...(named && !one ? [time, by, notesTargetLabel(note.target, 'np-note-card', true), text] : [time, by, text]));
    if (sure) row.append(sureMark());
  };
  const enter = () => {
    if (!row.classList.contains('editing')) { row.classList.add('editing'); notesUi.editing += 1; }
  };
  // The edit box: one strip of fields and buttons above the text, which so has the row's whole width.
  const edit = () => {
    enter();
    const { input: dy, pick } = dayInput('np-edit-day', 'Day of the note');
    const t = notesEl('input', 'np-edit-time');
    Object.assign(t, { type: 'text', value: note.at || '', placeholder: 'untimed', maxLength: 5, autocomplete: 'off' });
    t.setAttribute('aria-label', 'Time, blank for untimed');
    const tWrap = notesEl('span', 'np-edit-time-wrap');
    tWrap.append(t);
    const d = notesEl('input', 'np-edit-duration');
    Object.assign(d, { type: 'text', value: note.duration || '', placeholder: 'duration', maxLength: 6, autocomplete: 'off' });
    d.setAttribute('aria-label', 'Duration, blank for none');
    const dWrap = notesEl('span', 'np-edit-duration-wrap');
    dWrap.append(d);
    dropEditMenus();
    const timeAt = () => (noteIsNow(t.value) ? notesNow() : noteFieldTime(t.value)); // Now is the clock's time, as the write bar reads it
    editMenus = [
      notesHangMenu(t, notesTimeOptions, 'np-edit-time-menu', { inList: true }), // the write bar's menu: Now, then every 15 minutes
      notesHangMenu(d, () => noteDurationOptions(timeAt()).map((value) => ({ value })), 'np-edit-duration-menu', { inList: true }), // the create row's menu, to what ends by midnight from the time in this row
    ];
    const x = notesEl('textarea', 'np-edit-text');
    x.value = note.note;
    x.rows = 1;
    textEditAttach(x);
    x.addEventListener('input', () => notesGrowBox(x));
    x.setAttribute('aria-label', 'Note');
    const save = notesButton('np-edit-save', 'Save', '', () => submit());
    const cancel = notesButton('np-edit-cancel', 'Cancel', '', () => { view(); row.focus(); });
    const strip = notesEl('div', 'np-edit-strip');
    strip.append(dy, pick, tWrap, dWrap, notesEl('span', 'np-edit-gap'), save, cancel);
    const form = notesEl('div', 'np-edit np-edit-box');
    form.append(strip, x);
    const submit = () => {
      const to = noteDayMove(dy.value, note.day);
      if (to.bad) { toast(to.bad); return; }
      const at = t.value.trim() === '' ? '' : timeAt();
      if (at === null) { toast(`${t.value.trim()} is not a time; a time reads HH:MM or Now.`); return; }
      const length = noteEditDuration(d.value, at || null, note.duration);
      if (length.bad) { toast(length.bad); return; }
      notesDo('PATCH', '/api/notes', { ref: noteRef(note), ...(to.day ? { day: to.day } : {}), at, ...(length.change ? { duration: length.duration } : {}), note: x.value }, row)
        .then((saved) => { if (saved && to.day) toast(`Moved to ${to.day}.`); }); // the row may have left the days the list shows
    };
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); view(); row.focus(); }
      else if (e.key === 'Enter' && !e.shiftKey && e.target !== cancel && e.target !== save && e.target !== pick) { e.preventDefault(); submit(); } // an open menu has already put its highlighted time or length in the field
    });
    row.replaceChildren(form);
    x.focus();
    notesGrowBox(x);
  };
  const assign = () => {
    enter();
    const input = notesEl('input', 'np-assign-input');
    Object.assign(input, { type: 'text', placeholder: '#id, a title, or no card', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Move the note to');
    const list = notesEl('div', 'np-assign-list');
    let options = [];
    let at = 0;
    const choose = (id) => {
      if (id === note.target) { view(); row.focus(); return; }
      notesDo('POST', '/api/notes/assign', { ref: noteRef(note), to: id }, row);
    };
    const paintOptions = () => {
      const q = input.value.trim().toLowerCase().replace(/^#/, '');
      options = [{ id: '', label: 'No card' }]
        .concat(state.active.concat(state.archived).map((c) => ({ id: c.id, label: `#${c.id} ${c.title}` })))
        .concat(state.groups ? state.groups.list.map((g) => ({ id: g.id, label: groupLabel(g) })) : [])
        .filter((o) => o.id !== note.target && (q === '' || o.label.toLowerCase().replace(/^#/, '').includes(q)))
        .slice(0, 8);
      at = Math.min(at, Math.max(0, options.length - 1));
      list.replaceChildren(...options.map((o, i) => {
        const item = notesEl('div', `np-assign-item${i === at ? ' on' : ''}`, o.label);
        item.addEventListener('mousedown', (e) => { e.preventDefault(); choose(o.id); });
        return item;
      }));
    };
    input.addEventListener('input', () => { at = 0; paintOptions(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); view(); row.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(at + 1, options.length - 1); paintOptions(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(at - 1, 0); paintOptions(); }
      else if (e.key === 'Enter' && options[at]) { e.preventDefault(); choose(options[at].id); }
    });
    const cancel = notesButton('np-edit-cancel', 'Cancel', '', () => { view(); row.focus(); });
    const form = notesEl('div', 'np-edit np-assign');
    form.append(notesEl('span', 'np-muted', 'Move to'), input, cancel, list);
    row.replaceChildren(form);
    paintOptions();
    input.focus();
  };
  // Day…: the note moves to another day and keeps its time, its length, its text and its card. One field, the
  // write bar's day field with its date picker.
  const day = () => {
    enter();
    const { input, pick } = dayInput('np-day-input', 'Day to move the note to');
    const leave = () => { view(); row.focus(); };
    const submit = () => {
      const to = noteDayMove(input.value, note.day);
      if (to.bad) { toast(to.bad); return; }
      if (to.same) { leave(); return; }
      dropDayPicker();
      notesDo('PATCH', '/api/notes', { ref: noteRef(note), day: to.day }, row).then((moved) => { if (moved) toast(`Moved to ${to.day}.`); }); // the row may have left the days the list shows
    };
    const move = notesButton('np-edit-save', 'Move', '', () => submit());
    const cancel = notesButton('np-edit-cancel', 'Cancel', '', () => leave());
    const form = notesEl('div', 'np-edit np-day');
    form.append(notesEl('span', 'np-muted', 'Move to day'), input, pick, move, cancel);
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); }
      else if (e.key === 'Enter' && e.target === input) { e.preventDefault(); submit(); }
    });
    row.replaceChildren(form);
    input.focus();
    input.select();
  };
  const clone = () => notesClone(note);
  row.npActs = { edit, assign, day, clone, remove, sure: () => sure, onSure: null };
  view();
  return row;
}

// ---------- a row's menu ----------

// Edit, Assign, Day, Clone note and Delete live in a small menu (the card menu's look: .context-menu) that a right-click, a long
// press, the Menu key or Shift+F10 opens on a row. Delete asks twice, in the menu as on the d key.
//
// The Scratchpad tab's file list (scratchpad-folder-ui.js) uses the same menu and the same press handling. A row
// of either kind carries `npActs`: its functions by name, `sure()` and `onSure` for a two-press Delete, and for a
// menu of its own `menu` (a list of [name, label, hint]) and `off(name)` (an entry that is greyed). An entry is
// called with { x, y }, where the menu was, so an entry can open a second menu there (notesMenuOpen's fourth
// argument is that second menu's actions).
const NOTES_MENU_ITEMS = [['edit', 'Edit', 'e'], ['assign', 'Assign…', 'a'], ['day', 'Day…', 'y'], ['clone', 'Clone note', ''], ['remove', 'Delete', 'd d']];
const NOTES_MENU_ROW = '.np-note, .spf-row';

function notesMenuClose() {
  const m = notesUi.menu;
  if (!m) return;
  notesUi.menu = null;
  if (m.acts) m.acts.onSure = null;
  const had = m.el.contains(document.activeElement);
  m.el.remove();
  if (had && m.row.isConnected && !m.row.classList.contains('editing')) m.row.focus();
}

function notesMenuOpen(row, x, y, over) {
  notesMenuClose();
  hideContextMenu(); // app.js: the card menu closes on a click, which a right-click never makes
  const acts = over || row.npActs;
  if (!acts) return;
  const el = notesEl('div', 'context-menu np-menu');
  el.setAttribute('data-holds-poll', ''); // the 5s poll would repaint the list and close the menu while it is read
  el.setAttribute('role', 'menu');
  el.tabIndex = -1;
  const items = (acts.menu || NOTES_MENU_ITEMS).map(([name, label, hint]) => {
    const b = notesEl('button', name === 'remove' ? 'danger' : '', label);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (hint) b.dataset.hint = hint;
    b.dataset.act = name;
    b.disabled = !!(acts.off && acts.off(name));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail > 0 && notesPressEcho()) return; // the lifted finger's click, not a choice
      if (name === 'remove' && !acts.sure()) { acts.remove(); return; }
      const at = el.getBoundingClientRect();
      notesMenuClose();
      acts[name]({ x: at.left, y: at.top });
    });
    return b;
  });
  const del = items.find((b) => b.dataset.act === 'remove');
  if (del) {
    del.textContent = acts.sure() ? 'Sure?' : 'Delete';
    acts.onSure = () => { del.textContent = acts.sure() ? 'Sure?' : 'Delete'; };
  }
  el.append(...items);
  document.body.append(el);
  notesUi.menu = { el, row, items, acts };
  const rect = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - rect.height - 8))}px`;
  (items.find((b) => !b.disabled) || el).focus();
}

function onNotesMenuKey(e) {
  const m = notesUi.menu;
  if (!m) return;
  const live = m.items.filter((b) => !b.disabled);
  const at = live.indexOf(document.activeElement);
  if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; }
  e.preventDefault();
  e.stopImmediatePropagation();
  if (live.length === 0) { if (e.key === 'Escape' || e.key === 'Tab') notesMenuClose(); return; }
  if (e.key === 'ArrowDown') live[(at + 1) % live.length].focus();
  else if (e.key === 'ArrowUp') live[(at <= 0 ? live.length : at) - 1].focus();
  else if (e.key === 'Escape' || e.key === 'Tab') notesMenuClose();
}

// A contextmenu while the menu is open: on the menu itself (Windows fires one at the focused button when the Menu key
// is released) it is ours, and the browser's menu stays down; anywhere else it closes the menu, and the row's own
// listener may open it again.
function onNotesMenuContext(e) {
  const m = notesUi.menu;
  if (!m) return;
  if (notesPressEcho()) { e.preventDefault(); e.stopPropagation(); return; }
  if (m.el.contains(e.target)) { e.preventDefault(); e.stopPropagation(); return; }
  notesMenuClose();
}

// A long press on a row opens its menu, for the touch screens that fire no contextmenu for one (iOS Safari). The
// press is cancelled by a move past a few pixels, by the finger lifting and by a scroll; the listeners that
// start and move it are passive, so scrolling is never held up.
const NOTES_LONG_PRESS_MS = 500;
const NOTES_LONG_PRESS_SLOP = 10;
// A press that opened the menu has an echo: the browser's own long press may fire a contextmenu, during the press
// or after it, and the lifted finger may fire a mouse click where the menu now sits. Until the echo is over, those
// neither close nor reopen the menu nor choose an entry.
const NOTES_PRESS_ECHO_MS = 800;
const NOTES_PRESS_HELD_MS = 5000;
const notesPress = { timer: 0, x: 0, y: 0, fired: false, echoUntil: 0 };
const notesPressEcho = () => performance.now() < notesPress.echoUntil;
const notesPressHeld = () => notesPress.timer !== 0 || notesPress.fired; // a finger is down on a row, from the press to the lift

function notesPressCancel() {
  clearTimeout(notesPress.timer);
  notesPress.timer = 0;
}

function notesOnPressStart(e) {
  notesPressCancel();
  notesPress.fired = false;
  notesPress.echoUntil = 0;
  const row = e.target.closest && e.target.closest(NOTES_MENU_ROW);
  const t = e.touches && e.touches.length === 1 ? e.touches[0] : null;
  if (!row || !t || row.classList.contains('editing') || !row.npActs || e.target.closest('a, img, button')) return;
  notesPress.x = t.clientX;
  notesPress.y = t.clientY;
  notesPress.timer = setTimeout(() => {
    notesPress.timer = 0;
    notesPress.fired = true;
    notesPress.echoUntil = performance.now() + NOTES_PRESS_HELD_MS;
    notesMenuOpen(row, notesPress.x, notesPress.y);
  }, NOTES_LONG_PRESS_MS);
}

function notesOnPressMove(e) {
  const t = e.touches && e.touches[0];
  if (!notesPress.timer || !t) return;
  if (Math.abs(t.clientX - notesPress.x) > NOTES_LONG_PRESS_SLOP || Math.abs(t.clientY - notesPress.y) > NOTES_LONG_PRESS_SLOP) notesPressCancel();
}

function notesOnPressEnd(e) {
  notesPressCancel();
  if (notesPress.fired) {
    if (e.cancelable) e.preventDefault(); // the click that would follow lands on the menu under the finger
    notesPress.echoUntil = performance.now() + NOTES_PRESS_ECHO_MS;
  }
  notesPress.fired = false;
}

function notesOnRowMenu(e) {
  if (notesPressEcho()) { e.preventDefault(); return; }
  const row = e.target.closest && e.target.closest(NOTES_MENU_ROW);
  if (!row || row.classList.contains('editing') || !row.npActs) return;
  if (e.target.closest('a, img')) return;
  const picked = window.getSelection();
  if (picked && !picked.isCollapsed && row.contains(picked.anchorNode)) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.clientX || e.clientY) { notesMenuOpen(row, e.clientX, e.clientY); return; }
  const at = row.getBoundingClientRect();
  notesMenuOpen(row, at.left + 24, at.bottom);
}

// A right-click on a note of a calendar (the Calendar's chip or block, a note of the Time view's) opens the palette on
// that note's row and its menu at the pointer, the menu a right-click on the row itself opens. A note the list does not
// hold even with its filters cleared keeps the browser's menu; the count bubble and the untimed box are no one note and
// never get here.
function notesOnCalendarMenu(e) {
  if (notesPressEcho()) { e.preventDefault(); return; }
  if (isDragging || calNoteDrag || calTimeDrag || ganttDrag) return; // a chorded right-click mid-drag must not re-render under the gesture
  const el = e.target.closest && e.target.closest('.cal-note-chip, .cal-note-block, .tc-note, .tc-untimed-note');
  const note = el && el.npReq ? notesCalendarNoteOf(el) : null;
  if (!note || !notesMenuOfNote(note, el.npReq, e.clientX, e.clientY)) return;
  e.preventDefault();
  e.stopPropagation();
}

// The same menu from a finger held on a note and lifted. What the browser still makes of that press chooses nothing in it.
function notesMenuOnLift(note, req, x, y) {
  if (notesMenuOfNote(note, req, x, y)) notesPress.echoUntil = performance.now() + NOTES_PRESS_ECHO_MS;
}

function notesMenuOfNote(note, req, x, y) {
  const known = () => notesRowOf({ file: note.file, index: note.index });
  openNotes(req);
  if (notesUi.tab !== 'notes') { notesUi.tab = 'notes'; notesPaint(); }
  let at = known();
  if (at < 0 && notesUi.sub) {
    notesUi.filter.value = '';
    notesUi.by = 'all';
    notesPaint();
    at = known();
  }
  if (at < 0) return false;
  notesMenuOpen(notesRows()[at], x, y);
  return true;
}

// One write on a note, then the board is read again so the list shows what the file now holds;
// a note that changed under us (409) reads again too, and says so.
// Answers whether the request went through; after a refusal for a note that changed (409) the list is still read again.
async function notesDo(method, path, body, row) {
  const keep = notesRows().indexOf(row);
  let done = true;
  try {
    await api(method, path, body);
  } catch (e) {
    toast(e.message);
    if (e.status !== 409) return false;
    done = false;
  }
  notesUi.editing = 0;
  await loadBoard();
  notesPaintBody();
  const rows = notesRows();
  if (rows.length && notesUi.sub) notesFocusRow(Math.min(Math.max(keep, 0), rows.length - 1));
  else if (notesUi.sub) notesUi.input.focus();
  return done;
}

// A copy of a note, written beside it (same card, day, time, length, author and text), then opened in its edit row.
async function notesClone(note) {
  const u = notesUi;
  if (u.cloning || !u.sub) return;
  u.cloning = true;
  let made;
  try {
    made = await api('POST', '/api/notes', { day: note.day, target: note.target, at: note.at || '', ...(note.duration ? { duration: note.duration } : {}), ...(note.by ? { by: note.by } : {}), note: note.note });
  } catch (e) {
    toast(e.message);
    return;
  } finally {
    u.cloning = false;
  }
  u.editing = 0;
  await loadBoard();
  notesPaintBody();
  const i = notesRowOf(made.note);
  if (i < 0) return;
  notesFocusRow(i);
  notesRows()[i].npActs.edit();
}

// ---------- writing ----------

async function notesWrite() {
  const u = notesUi;
  if (u.writing || !u.sub) return; // a second Enter while the first is on its way would write the note twice
  const plan = notesPlan();
  if (plan.bad) { toast(plan.bad); return; }
  if (!plan.text) { toast('Write the note first.'); return; }
  const targets = plan.targets || [plan.target];
  const made = [];
  u.writing = true;
  try {
    for (const target of targets) made.push(await api('POST', '/api/notes', { day: plan.day, target, at: plan.at || '', ...(plan.duration ? { duration: plan.duration } : {}), note: plan.text }));
  } catch (e) {
    toast(made.length ? `${e.message} (${made.length} of ${targets.length} notes written)` : e.message);
    if (!made.length) return;
  } finally {
    u.writing = false;
  }
  for (const m of made) u.written.push(notesKey(m.note));
  u.input.value = '';
  if (notesBoardDuration()) notesStartDuration();
  notesGrow();
  try { await loadBoard(); } catch (e) { toast(e.message); }
  if (u.sub) { notesFollowDay(); notesPaint(); u.input.focus(); }
}

// Enter on a line that is only a mention: the palette moves to that card or group.
// `keepText`: the card picker aims the palette without losing what was typed; a bare mention is the line.
function notesAim(id, keepText = false) {
  const u = notesUi;
  u.sub = noteSubjectAimed(u.sub, id, notesCard(id) === null && notesGroup(id) !== null ? 'group' : 'card');
  notesRetargeted();
  if (!keepText) u.input.value = '';
  notesGrow();
  if (!u.sub.when) notesResetTime();
  else { u.untimed.checked = !!u.sub.untimed; notesPaintMode(); }
  notesPaint();
  notesPaintPick(true);
  u.input.focus();
}

// ---------- the card picker ----------

// The picker's options: no card, then every live card. The value of a card is its id, which the
// menu writes into the field and notesOnPickInput reads back.
function notesPickOptions() {
  const cards = state.active.slice().sort((a, b) => kanbanIds.compareIds(String(a.id), String(b.id)));
  return [{ value: NOTE_NO_CARD, label: NOTE_NO_CARD }].concat(cards.map((c) => ({ value: String(c.id), label: `#${c.id} ${c.title}` })));
}

// What the picker shows: the note's target as the chip would name it. A field being typed in is not
// painted over (the board refresh repaints the palette) unless `force`.
function notesPaintPick(force = false) {
  const u = notesUi;
  if (!u.sub || !u.pick) return;
  if (!force && document.activeElement === u.pick) return;
  const target = noteSubjectTarget(u.sub);
  u.pick.value = target.each ? `${target.each} cards` : notesLabel(target.id);
  u.pick.title = u.pick.value;
}

// A menu is fixed under its field, or above it when there is no room below.
function notesPlaceMenu(input, menu, minWidth) {
  const r = input.getBoundingClientRect();
  const height = menu.getBoundingClientRect().height || 180;
  const below = r.bottom + 2;
  menu.style.left = `${Math.round(r.left)}px`;
  menu.style.top = `${Math.round(below + height > window.innerHeight && r.top - height - 2 > 0 ? r.top - height - 2 : below)}px`;
  menu.style.minWidth = `${Math.max(Math.round(r.width), minWidth)}px`;
}

// A field's menu (app.js attachCombobox, given `opts`), hung off the page with the class `cls` and placed
// under its field (at least `minWidth` wide) each time it opens: the palette clips what overflows it.
// A field in the list (`inList`, an edit row's) moves when the list scrolls and its fixed menu would
// not, so the menu closes then and when the field leaves the list's view; it is kept only while its row
// is (notesDropListMenus). -> the menu.
function notesHangMenu(input, getOptions, cls, { minWidth = 0, inList = false, ...opts } = {}) {
  attachCombobox(input, getOptions, opts);
  const menu = input.parentElement.querySelector('.combobox-menu');
  menu.classList.add('np-pick-menu');
  if (cls) menu.classList.add(cls);
  document.body.append(menu);
  const place = () => notesPlaceMenu(input, menu, minWidth);
  input.addEventListener('focus', place);
  input.addEventListener('input', place);
  if (inList) {
    const list = notesUi.body;
    const hide = () => { menu.hidden = true; };
    list.addEventListener('scroll', hide, { passive: true });
    const watch = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((seen) => { if (!seen[seen.length - 1].isIntersecting) hide(); }, { root: list });
    if (watch) watch.observe(input);
    notesUi.listMenus.set(menu, () => {
      list.removeEventListener('scroll', hide);
      if (watch) watch.disconnect();
      menu.remove();
    });
  }
  return menu;
}

// The menus of fields in the list go with their rows: `only` that one, or every one when the list is
// built anew or the palette closes.
function notesDropListMenus(only) {
  for (const [menu, drop] of notesUi.listMenus) {
    if (only && menu !== only) continue;
    drop();
    notesUi.listMenus.delete(menu);
  }
}

// Free text stays legal: a card id typed in the field (`22`, `#22`) that names a card aims the palette
// when Enter or leaving the field commits it, as a choice from the menu does; anything else puts the
// card the palette is on back.
function notesCommitPick() {
  const u = notesUi;
  if (!u.sub) return;
  const target = noteSubjectTarget(u.sub);
  const shown = target.each ? `${target.each} cards` : notesLabel(target.id);
  const typed = u.pick.value.trim();
  const id = typed === shown ? null : kanbanIds.idKey(typed.replace(/^#/, ''));
  if (id !== null && notesCard(id) !== null) notesAim(id, true);
  else notesPaintPick(true);
}

// A choice from the menu (the combobox's onPick): a card aims the palette at it, as a bare mention and
// Enter does, and "no card" makes the note about nothing.
function notesPicked(choice) {
  const u = notesUi;
  if (!u.sub) return;
  const value = choice.value;
  if (value === NOTE_NO_CARD) {
    u.sub = noteSubjectNoCard(u.sub);
    notesRetargeted();
    notesResetTime();
    notesPaint();
    notesPaintPick(true);
    u.input.focus();
    return;
  }
  const id = kanbanIds.idKey(value);
  if (id !== null && notesCard(id) !== null) notesAim(id, true);
  else notesPaintPick(true);
}

// ---------- the range ----------

function notesPaintRange() {
  const u = notesUi;
  if (!u.sub) return;
  for (const b of u.rangeBtns) b.setAttribute('aria-pressed', String(b.dataset.range === u.range.mode));
  const all = u.range.mode === 'all';
  for (const b of u.rangeStepBtns) b.disabled = all;
  u.rangeLabel.disabled = all;
  u.rangeLabel.textContent = noteRangeLabel(u.range.mode, u.range.anchor);
  notesSyncSelects();
}

// Any change of the range, by the buttons, lists the range's notes and no longer only the hour or
// the untimed box the palette was opened on.
function notesRangeChanged() {
  const u = notesUi;
  u.rangeTouched = true;
  u.hi = -1;
  notesPaintRange();
  notesPaintBody();
  const count = u.body.querySelectorAll('.np-note').length;
  u.rangeLive.textContent = `${noteRangeLabel(u.range.mode, u.range.anchor)}: ${count === 0 ? 'no notes' : count === 1 ? '1 note' : `${count} notes`}`;
}

function notesSetRangeMode(mode) {
  notesUi.range = { mode, anchor: notesUi.range.anchor };
  notesRangeChanged();
}

function notesStepRange(dir) {
  const u = notesUi;
  if (u.range.mode === 'all') return;
  u.range = { mode: u.range.mode, anchor: noteRangeStep(u.range.mode, u.range.anchor, dir) };
  notesRangeChanged();
}

function notesRangeToday() {
  const u = notesUi;
  if (u.range.mode === 'all') return;
  u.range = { mode: u.range.mode, anchor: localTodayStr() };
  notesRangeChanged();
}

// ---------- keys ----------

function notesRows() {
  return notesUi.body ? [...notesUi.body.querySelectorAll('.np-note')] : [];
}

// The index of the listed row of the note in `focus.file` at `focus.index`, or -1 when the list does not hold it.
function notesRowOf(focus) {
  return notesRows().findIndex((r) => r.dataset.noteFile === focus.file && r.dataset.noteIndex === String(focus.index));
}

function notesFocusRow(i) {
  const rows = notesRows();
  if (!rows.length || i < 0) { notesUi.hi = -1; notesUi.input.focus(); return; }
  const row = rows[Math.min(i, rows.length - 1)];
  notesUi.hi = rows.indexOf(row);
  row.focus();
  if (row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
}

function notesOnInputKey(e) {
  const u = notesUi;
  if (e.isComposing) return;
  if (e.key === 'Enter' && e.shiftKey) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!u.sub) return;
    const plan = notesPlan();
    if (plan.scopeTo !== null) notesAim(plan.scopeTo);
    else notesWrite();
    return;
  }
  if (e.key === 'Backspace' && u.input.value === '' && u.input.selectionStart === 0 && u.sub && u.sub.kind !== 'none') {
    e.preventDefault();
    notesClearChip();
    return;
  }
  if (e.key === 'ArrowDown' && !u.input.value.slice(u.input.selectionEnd).includes('\n')) {
    e.preventDefault();
    notesFocusRow(0);
  }
}

function notesOnFilterKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); notesFocusRow(0); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); notesUi.input.focus(); }
}

function notesOnBodyKey(e) {
  const fileRow = e.target.classList && e.target.classList.contains('spf-row') ? e.target : null;
  if (fileRow) { // a row of the Scratchpad tab's file list: the menu keys only; the list's own keys are its own
    if (fileRow.npActs && !fileRow.classList.contains('editing') && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      e.stopPropagation();
      const at = fileRow.getBoundingClientRect();
      notesMenuOpen(fileRow, at.left + 24, at.bottom);
    }
    return;
  }
  const row = e.target.classList && e.target.classList.contains('np-note') ? e.target : null;
  if (!row || row.classList.contains('editing') || e.altKey || e.ctrlKey || e.metaKey) return;
  const rows = notesRows();
  const i = rows.indexOf(row);
  const act = (name) => { if (row.npActs) row.npActs[name](); };
  const own = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === 'ArrowDown') { own(); notesFocusRow(Math.min(i + 1, rows.length - 1)); }
  else if (e.key === 'ArrowUp') { own(); if (i <= 0) { notesUi.hi = -1; notesUi.input.focus(); } else notesFocusRow(i - 1); }
  else if (e.key === 'e' || e.key === 'Enter') { own(); act('edit'); }
  else if (e.key === 'a') { own(); act('assign'); }
  else if (e.key === 'y') { own(); act('day'); }
  else if (e.key === 'd') { own(); act('remove'); }
  else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { own(); const at = row.getBoundingClientRect(); notesMenuOpen(row, at.left + 24, at.bottom); }
  else if (e.key === 'Backspace') { own(); notesUi.input.focus(); }
  else if (e.key.length === 1 && e.key !== ' ') { notesUi.hi = -1; notesUi.input.focus(); }
}

// Alt+1 to Alt+4 switch to the palette's first to fourth tab, as the tab row shows
// them; a number past the last tab does nothing. The keys type nothing, so they work from the note
// box too, and they are the palette's own while it is open.
function notesTabKey(e) {
  const at = noteTabKey(e);
  if (at === -1 || !notesUi.sub) return false;
  const tab = notesTabs()[at];
  if (at === 3 && !tab) return false; // Alt+4 is the palette's only when there is a fourth tab; before it existed it was never caught
  e.preventDefault();
  e.stopPropagation();
  if (tab) notesSetTab(tab);
  return true;
}

// With focus outside the palette the keys are the page's: they act only when a field is not being typed
// in and no surface but the card details is up. Inside the palette the palette's own handler has them.
function onNotesTabKey(e) {
  if (!notesUi.el || notesUi.el.contains(e.target) || keyGuardOff(document, NOTES_DETAIL)) return;
  notesTabKey(e);
}

// Esc: while the palette is aimed at a card, a group or several cards, on its Notes tab, it clears the chip
// as the backspace does and the palette stays up; with no chip to clear it closes. The filter field is
// the exception: Esc there closes at once.
function notesChipClearable() {
  return !!notesUi.sub && notesUi.tab === 'notes' && noteIsAboutCards(notesUi.sub);
}

function notesIsOpen() {
  return !!notesUi.sub;
}

function notesEscape(fromFilter = false) {
  if (notesChipClearable() && !fromFilter) notesClearChip();
  else notesClose();
}

function notesOnPaletteKey(e) {
  if (!notesUi.sub) return; // a palette that has closed keeps no keys: a box that still holds the focus must not swallow the page's Esc
  if (notesTabKey(e) || scratchPreviewKey(e) || todosPreviewKey(e)) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    notesEscape(e.target === notesUi.filter);
    return;
  }
  if (notesFindKey(e)) return;
  e.stopPropagation();
}

// Ctrl+F (Cmd+F) with the note box empty and no card aimed: `#` in the note box, caret after it, and the id
// typed next narrows the list (notesScope). Otherwise the chord is the browser's find bar.
function notesFindKey(e) {
  const u = notesUi;
  const put = notesFindPrefill(e, { tab: u.tab, subjectKind: u.sub.kind, boxValue: u.input.value });
  if (!put) return false;
  e.preventDefault();
  e.stopPropagation();
  u.input.value = put.value;
  u.finding = true;
  u.input.dispatchEvent(new Event('input'));
  u.input.focus();
  u.input.setSelectionRange(put.selectionStart, put.selectionEnd);
  return true;
}

// The one popup the notes keys work over, through the key guard's `except`: n, t and Alt+1 to Alt+4 act with
// the card details up and no other surface, and Esc closes the palette ahead of the details.
const NOTES_DETAIL = '#detail-modal';

// The card whose details are open, else null.
function notesDetailId() {
  return currentDetailId != null && !$(NOTES_DETAIL).classList.contains('hidden') ? currentDetailId : null;
}

// The card a key means: the one whose details are open, else the hovered card, else the one selected card;
// null when there is none. `n` and `t` both read it.
function notesAimedCard() {
  const detail = notesDetailId();
  return detail !== null && notesCard(detail) ? detail : hoveredId !== null && notesCard(hoveredId) ? hoveredId : selectedIds.size === 1 ? [...selectedIds][0] : null;
}

// n opens the palette on the aimed card (notesAimedCard), else on no card. `t` (todos-ui.js) opens
// the Todos tab of the same card. Keys that type nothing but read a letter, so they
// read the key guard: off while a field has focus and while a menu, a dialog, the notifications
// panel or the preferences sheet is up. The card details are the one popup they work over.
function onNotesKey(e) {
  if (!e.key || e.key.toLowerCase() !== 'n' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (keyGuardOff(document, NOTES_DETAIL)) return;
  e.preventDefault();
  if (!notesOn()) { toast('The logbook is off: config.yaml has no logbook: line.'); return; }
  const aimed = notesAimedCard();
  openNotes(aimed === null ? notesCalendarOpening() : { kind: 'card-notes', id: aimed });
}

// n with no card on the Calendar: the Calendar's own mode and range, or, with the pointer on a day,
// that one day as the range. The range only chooses what is listed: the note still goes to today.
// Elsewhere nothing: Day, today.
function notesCalendarOpening() {
  if (loadViewMode() !== 'calendar') return {};
  if (calendarHoverDay) return { range: { mode: 'day', anchor: calendarHoverDay } };
  return { range: { mode: loadCalendarSubview(), anchor: currentCalendarAnchor() } };
}

// Esc with focus outside the palette (a click on its empty space took it) closes it, unless a menu or a
// popup is up: those take the Esc first. The card details are no exception to the palette: it draws
// above them, so it closes first and a second Esc closes the details. In the palette Esc is read by
// the palette itself.
function onNotesEscape(e) {
  if (e.key !== 'Escape' || !notesIsOpen() || notesUi.el.contains(e.target)) return;
  if (keyGuardSurface(document, NOTES_DETAIL) !== null) return;
  e.preventDefault();
  e.stopPropagation();
  notesEscape();
}

// A mouse press outside the palette closes a note's menu or the Place menu and nothing else: the palette's
// place leaves the board in use beside it, so a press there does not close the palette (Esc does).
function onNotesPointer(e) {
  const u = notesUi;
  if (u.menu && !u.menu.el.contains(e.target) && !notesPressEcho()) notesMenuClose();
  if (u.placeMenu && !u.placeMenu.el.contains(e.target) && !u.fsBtn.contains(e.target)) notesPlaceMenuClose(false);
}

// ---------- the board payload ----------

// Called after every board payload has been applied: the palette's list, chip and preview
// follow the file, unless a note is being edited or a finger is pressing a row (a touch's events go to the
// element it began on, so a rebuilt row would never hear the lift), and a palette on a card that is gone closes.
function notesOnBoard() {
  const u = notesUi;
  if (!u.sub) return;
  const sub = u.sub;
  const missing = (sub.kind === 'card' && !notesCard(sub.id)) || (sub.kind === 'group' && !notesGroup(sub.id));
  if (missing || (!notesOn() && sub.kind !== 'group' && !(sub.kind === 'card' && (scratchpadOn() || todosOn())) && !notesOwnsPads(sub))) { notesClose(); return; }
  if (!notesTabs().includes(u.tab)) u.tab = notesTabs()[0];
  if ((u.tab === 'scratch' || u.tab === 'todos') && sub.kind === 'none' && u.owner !== notesPanelTarget(u.tab)) { notesPaint(); return; } // another iteration was picked
  if (u.tab === 'scratch') return; // the page being written is not redrawn under the person's hands
  if (u.tab === 'todos') { todosOnBoard(); return; } // the list is read again, and redrawn only when it changed
  if (u.tab === 'group') {
    if (groupSignature(notesGroup(sub.id)) === u.groupSig) return;
    const typing = document.activeElement && u.body.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (!typing) notesPaint(); // a field being typed in keeps its text until the poll finds it free
    return;
  }
  if (u.editing > 0 || notesPressHeld()) return;
  const row = document.activeElement && document.activeElement.closest && document.activeElement.closest('.np-note');
  const at = row ? notesRows().indexOf(row) : -1;
  notesPaint();
  if (at >= 0) notesFocusRow(at);
}

window.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('keydown', onNotesKey);
  document.addEventListener('contextmenu', onNotesMenuContext, true);
  document.addEventListener('contextmenu', notesOnCalendarMenu, true);
  document.addEventListener('keydown', onNotesMenuKey, true); // key-guard: exempt (acts only while a note's menu is open, and then owns every key)
  document.addEventListener('keydown', onNotesPlaceMenuKey, true); // key-guard: exempt (acts only while the Place menu is open, and then owns every key)
  document.addEventListener('keydown', onNotesEscape, true);
  document.addEventListener('keydown', onNotesTabKey);
  window.addEventListener('resize', () => {
    if (!notesUi.sub || !notesUi.input) return;
    applyModalFullscreen('notes'); // a window that crosses the width goes between the saved choice and always full screen
    notesFullscreenChanged();
  });
  document.addEventListener('mousedown', onNotesPointer, true);
  document.addEventListener('click', (e) => {
    const count = e.target.closest && e.target.closest('.card-notes');
    if (!count) return;
    e.preventDefault();
    const id = count.dataset.noteTarget;
    openNotes(groupsList().some((g) => g.id === id) ? { kind: 'group', gid: id } : { kind: 'card-notes', id });
  });
  $('#ctx-note').addEventListener('click', () => {
    hideContextMenu();
    const ids = menuSubject.ids.slice();
    if (ids.length === 1) openNotes({ kind: 'card-notes', id: ids[0] });
    else groupsAskNote(ids);
  });
});
