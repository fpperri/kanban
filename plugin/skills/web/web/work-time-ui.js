'use strict';
// The hours editor in the gear: the usual hours of the week, drawn into #work-time-editor under the Work
// time switch (settings-ui.js calls workTimeEditorFill while the switch is on), as Steps or as a Week
// strip behind a toggle. Both set the same hours: the start, the end and the lunch, the weekdays worked,
// and the hours of single weekdays, or a bar for each range of each weekday that is dragged, added with
// + and removed on the bar. The rules (which week, each edit, its words, typed times) are
// work-time-edit.js, pure; this script draws them and sends each change at once, through the Time view's
// own saves (timeSaves in time-view.js: the one place that posts the hours and says what was done with an
// Undo), from the Monday of this week. A refusal shows its words under the editor and the fields are drawn
// again from what the board holds.
//
// Every change goes through one queue, so a second change made before the first was saved starts from
// the hours the first left. The step the page keeps in memory is only which fold is open, which range is
// picked on the strip and the words of the last refusal; the look (Steps or Week strip) is kept in the
// browser per board.
//
// This script reads app.js's and the other page scripts' globals at the moment it runs, never when it
// loads: $, state, escapeHtml, localTodayStr, prefsStorage, timeSaves, and the work-time*.js modules.

const workTimeUi = { project: null, look: 'strip', openDays: false, openWd: false, picked: null, error: '', drag: null, tail: Promise.resolve() };

const WORK_TIME_STEP = 15;

function workTimeEnsure() {
  if (workTimeUi.project === state.projectName) return;
  workTimeUi.project = state.projectName;
  workTimeUi.look = kanbanWorkTimeEdit.hoursLookLoad(prefsStorage(), state.projectName);
  workTimeUi.picked = null;
  workTimeUi.error = '';
}

const workTimeMonday = () => kanbanWorkTimeEdit.hoursMonday(localTodayStr());
const workTimeHeld = () => kanbanWorkTimeEdit.hoursHeld(state.workTime, workTimeMonday());
const workTimeLocked = () => !!(state.settings && state.settings.lock);
const workTimeEditorEl = () => document.getElementById('work-time-editor');

// ---------- drawing ----------

const workTimeAttrs = (extra) => `data-keeps-selection data-holds-poll${extra ? ` ${extra}` : ''}`;

// One time field: typed, saved when it is left or Enter is pressed.
function workTimeFieldHtml(wk, value, name, dead, extra) {
  return `<input type="text" class="wt-time" inputmode="numeric" autocomplete="off" spellcheck="false" size="5" maxlength="5" value="${kanbanDurations.hhmm(value)}" aria-label="${escapeHtml(name)}" data-wk="${wk}" ${extra || ''} ${dead ? 'disabled' : ''} ${workTimeAttrs()}>`;
}

function workTimeButtonHtml(wt, wk, text, o = {}) {
  const attrs = Object.entries(o.data || {}).map(([k, v]) => `data-${k}="${escapeHtml(String(v))}"`).join(' ');
  const pressed = o.pressed === undefined ? '' : ` aria-pressed="${o.pressed}"`;
  const label = o.label ? ` aria-label="${escapeHtml(o.label)}"` : '';
  return `<button type="button" class="${o.cls || 'wt-btn'}" data-wt="${wt}" data-wk="${wk}" ${attrs}${pressed}${label} ${o.dead ? 'disabled' : ''} ${workTimeAttrs()}>${text}</button>`;
}

// The rows of one key's ranges, each a start and an end to type, and a × when there is more than one.
function workTimeRangeRows(edit, key, ranges, dead) {
  const name = edit.hoursLabel(key);
  return ranges.map((r, i) => `<div class="wt-row">${workTimeFieldHtml(`r:${key}:${i}:0`, r[0], `${name} range ${i + 1} starts`, dead, `data-key="${key}" data-i="${i}" data-end="0"`)}<span>to</span>${workTimeFieldHtml(`r:${key}:${i}:1`, r[1], `${name} range ${i + 1} ends`, dead, `data-key="${key}" data-i="${i}" data-end="1"`)}${ranges.length > 1 ? workTimeButtonHtml('drop', `x:${key}:${i}`, '&times;', { data: { key, i }, label: `Remove ${name} range ${i + 1}`, dead, cls: 'wt-btn wt-x' }) : ''}</div>`).join('');
}

function workTimeQuickHtml(edit, held, dead) {
  if (held.usual.length > 2) return workTimeRangeRows(edit, 'usual', held.usual, dead);
  const q = kanbanWorkTime.workQuick(held.usual);
  return `<div class="wt-row">${workTimeFieldHtml('q:from', q.from, 'Work starts', dead, 'data-quick="from"')}<span>to</span>${workTimeFieldHtml('q:to', q.to, 'Work ends', dead, 'data-quick="to"')}</div>`
    + `<div class="wt-row"><label class="wt-check"><input type="checkbox" data-wk="q:lunch" data-quick="lunch" ${q.lunch ? 'checked' : ''} ${dead ? 'disabled' : ''} ${workTimeAttrs()}> Lunch</label>`
    + `${q.lunch ? `${workTimeFieldHtml('q:lunchFrom', q.lunchFrom, 'Lunch starts', dead, 'data-quick="lunchFrom"')}<span>to</span>${workTimeFieldHtml('q:lunchTo', q.lunchTo, 'Lunch ends', dead, 'data-quick="lunchTo"')}` : ''}</div>`;
}

function workTimeFoldHtml(name, open, text, body) {
  return `<div class="wt-step"><button type="button" class="wt-fold" data-wt="fold" data-wk="fold:${name}" data-v="${name}" aria-expanded="${open}" ${workTimeAttrs()}>${open ? '&#9662;' : '&#9656;'} ${escapeHtml(text)}</button>${open ? body : ''}</div>`;
}

function workTimeDaysHtml(edit, held, dead) {
  return `<div class="wt-days" role="group" aria-label="Days you work">${edit.HOURS_WEEK.map((d) => workTimeButtonHtml('day', `day:${d}`, edit.HOURS_SHORT[d], { cls: 'wt-chip', pressed: held.days.includes(d), data: { v: d }, label: `Work every ${edit.HOURS_LONG[d]}`, dead })).join('')}</div>`;
}

function workTimeWeekdayHtml(edit, held, weekday, dead) {
  const own = held.own[weekday];
  const name = edit.hoursLabel(weekday);
  const head = `<div class="wt-row"><b class="wt-wdname">${name}</b>${own ? workTimeButtonHtml('back', `back:${weekday}`, 'Back to usual hours', { cls: 'wt-link', data: { v: weekday }, label: `${name}: back to usual hours`, dead }) : '<span class="prefs-hint">usual hours</span>'}</div>`;
  return `<div class="wt-wd">${head}${workTimeRangeRows(edit, weekday, edit.hoursRanges(held, weekday), dead)}<div class="wt-row">${workTimeButtonHtml('add', `add:${weekday}`, '+ range', { data: { key: weekday }, label: `Add a range to ${name}`, dead })}</div></div>`;
}

function workTimeStepsHtml(edit, held, dead) {
  const worked = edit.HOURS_WEEK.filter((d) => held.days.includes(d));
  const own = worked.filter((d) => held.own[d]).map((d) => edit.HOURS_SHORT[d]);
  return `${workTimeQuickHtml(edit, held, dead)}`
    + `<div class="wt-row">${workTimeButtonHtml('add', 'add:usual', '+ range', { data: { key: 'usual' }, label: 'Add a range to the usual hours', dead })}<span class="prefs-hint">${escapeHtml(edit.hoursDaysWords(held.days))}</span></div>`
    + workTimeFoldHtml('days', workTimeUi.openDays, 'Days you work', workTimeDaysHtml(edit, held, dead))
    + workTimeFoldHtml('weekdays', workTimeUi.openWd, `Different hours on some weekdays${own.length ? ` (${own.join(', ')})` : ''}`, worked.length ? worked.map((d) => workTimeWeekdayHtml(edit, held, d, dead)).join('') : '<p class="prefs-hint">No weekday is worked.</p>');
}

const workTimePct = (min) => {
  const [from, to] = kanbanWorkTimeEdit.HOURS_SCALE;
  return `${((Math.min(to, Math.max(from, min)) - from) / (to - from)) * 100}%`;
};

// Where a piece of a row sits along its track. The page's CSP allows no style attribute, so the markup says
// the minutes (data-pl="bar:from:to", "grab:at", "tag:middle", "mark:at") and these set the styles once it
// is drawn, the way a drag moves them.
function workTimeSetBar(bar, from, to) {
  bar.style.left = workTimePct(from);
  bar.style.width = `calc(${workTimePct(to)} - ${workTimePct(from)})`;
}

function workTimeSetGrab(grab, at) {
  grab.style.left = `calc(${workTimePct(at)} - var(--wt-grab-half))`;
  grab.setAttribute('aria-valuenow', String(at));
  grab.setAttribute('aria-valuetext', kanbanDurations.hhmm(at));
}

function workTimeSetTag(tag, from, to) {
  tag.style.left = `clamp(66px, ${workTimePct((from + to) / 2)}, calc(100% - 66px))`;
  tag.firstChild.textContent = `${kanbanDurations.hhmm(from)} to ${kanbanDurations.hhmm(to)}`;
}

function workTimePlace(root) {
  for (const el of root.querySelectorAll('[data-pl]')) {
    const [kind, a, b] = el.dataset.pl.split(':');
    if (kind === 'bar') workTimeSetBar(el, Number(a), Number(b));
    else if (kind === 'grab') workTimeSetGrab(el, Number(a));
    else if (kind === 'tag') workTimeSetTag(el, Number(a), Number(b));
    else if (kind === 'mark') el.style.left = workTimePct(Number(a));
  }
}

// One bar of a row: the bar itself, then the two red ends a drag takes hold of, then, on the picked one, its
// times with a × over it.
function workTimeBarHtml(edit, key, ranges, i, dead) {
  const [r0, r1] = ranges[i];
  const name = edit.hoursLabel(key);
  const said = `${kanbanDurations.hhmm(r0)} to ${kanbanDurations.hhmm(r1)}`;
  const id = `${key}:${i}`;
  const on = workTimeUi.picked === id;
  const last = ranges.length === 1;
  const grabs = [0, 1].map((end) => `<div class="wt-grab" role="slider" tabindex="0" aria-label="${name} range ${i + 1} ${end ? 'end' : 'start'}" aria-valuemin="0" aria-valuemax="1440" aria-valuenow="${ranges[i][end]}" aria-valuetext="${kanbanDurations.hhmm(ranges[i][end])}" data-wk="g:${id}:${end}" data-key="${key}" data-i="${i}" data-end="${end}" data-pl="grab:${ranges[i][end]}" ${dead ? 'aria-disabled="true"' : ''} ${workTimeAttrs()}></div>`).join('');
  const tag = on ? `<span class="wt-tag" data-pl="tag:${r0}:${r1}">${said}${key === 'usual' && last ? '' : workTimeButtonHtml('drop', `x:${id}`, '&times;', { data: { key, i }, label: `Remove ${name} ${said}`, dead, cls: 'wt-x-tag' })}</span>` : '';
  return `<div class="wt-bar${on ? ' on' : ''}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${name} ${said}" data-wt="pick" data-wk="bar:${id}" data-key="${key}" data-i="${i}" data-pl="bar:${r0}:${r1}" ${workTimeAttrs()}></div>${grabs}${tag}`;
}

function workTimeRowHtml(edit, held, key, dead) {
  const ranges = edit.hoursRanges(held, key);
  const name = edit.hoursLabel(key);
  const label = key === 'usual'
    ? '<b class="wt-sname">Usual</b>'
    : workTimeButtonHtml('day', `day:${key}`, edit.HOURS_SHORT[key], { cls: 'wt-chip wt-sname', pressed: held.days.includes(key), data: { v: key }, label: `Work every ${edit.HOURS_LONG[key]}`, dead });
  const off = key !== 'usual' && !held.days.includes(key);
  const back = key !== 'usual' && held.own[key] ? `<div class="wt-back">${workTimeButtonHtml('back', `back:${key}`, 'Back to usual hours', { cls: 'wt-link', data: { v: key }, label: `${name}: back to usual hours`, dead })}</div>` : '';
  return `<div class="wt-srow${key === 'usual' ? ' wt-usual' : ''}${key !== 'usual' && !held.own[key] ? ' wt-same' : ''}${off ? ' wt-off' : ''}" data-row="${key}">${label}`
    + `<div class="wt-track" data-key="${key}">${ranges.map((_, i) => workTimeBarHtml(edit, key, ranges, i, dead)).join('')}</div>`
    + `${workTimeButtonHtml('add', `add:${key}`, '+', { cls: 'wt-btn wt-plus', data: { key }, label: `Add a range to ${name}`, dead })}</div>${back}`;
}

function workTimeStripHtml(edit, held, dead) {
  const [from, to] = edit.HOURS_SCALE;
  const hours = [];
  for (let h = Math.ceil(from / 180) * 3; h * 60 < to; h += 3) hours.push(h);
  return `<div class="wt-strip"><div class="wt-srow wt-sscale"><span></span><div class="wt-scale" aria-hidden="true">${hours.map((h) => `<span data-pl="mark:${h * 60}">${h}</span>`).join('')}</div><span></span></div>`
    + [workTimeRowHtml(edit, held, 'usual', dead), ...edit.HOURS_WEEK.map((d) => workTimeRowHtml(edit, held, d, dead))].join('')
    + '</div><p class="prefs-hint" id="wt-strip-help">Drag a red end to move it. + adds a range. Click a range to see its times and remove it with &times; or Delete. A weekday you change stops following Usual.</p>';
}

function workTimeHtml() {
  const edit = kanbanWorkTimeEdit;
  const held = workTimeHeld();
  const dead = workTimeLocked();
  const look = workTimeUi.look;
  const seg = ['steps', 'strip'].map((v) => workTimeButtonHtml('look', `look:${v}`, v === 'steps' ? 'Steps' : 'Week strip', { cls: 'wt-btn prefs-opt', pressed: look === v, data: { v } })).join('');
  return `<div class="wt-box"><div class="wt-top"><h4 class="wt-title">Usual hours, every week</h4><span class="prefs-seg" role="group" aria-label="Show the usual hours as">${seg}</span></div>`
    + `<p class="prefs-hint">${escapeHtml(edit.hoursPastLine(state.workTime, workTimeMonday()))}</p>`
    + '<p class="prefs-hint">To change one day only, drag its red line on the calendar.</p>'
    + `<div class="wt-body" data-look="${look}">${look === 'strip' ? workTimeStripHtml(edit, held, dead) : workTimeStepsHtml(edit, held, dead)}</div>`
    + `${workTimeUi.error ? `<p class="prefs-error" role="alert" data-wt-error>${escapeHtml(workTimeUi.error)}</p>` : ''}</div>`;
}

// Draws the editor again from what the board holds, the focused control found again by its key. A draw that
// would change nothing leaves the controls as they are (a press that began on one still ends on it), unless
// `force`: a field a person typed into is drawn again from the board even when the board holds what it held.
function workTimeDraw(editor, force) {
  if (workTimeUi.drag) return;
  const html = workTimeHtml();
  if (!force && editor.wtHtml === html) return;
  editor.wtHtml = html;
  const active = document.activeElement;
  const keep = active && active.dataset && editor.contains(active) ? active.dataset.wk || null : null;
  editor.innerHTML = html;
  workTimePlace(editor);
  if (!keep) return;
  const again = [...editor.querySelectorAll('[data-wk]')].find((el) => el.dataset.wk === keep);
  if (again && !again.disabled) again.focus({ preventScroll: true });
}

// ---------- changes ----------

// One change, after the ones before it. The edit is worked out from the hours the board holds when its
// turn comes, sent at once from this week's Monday, and said with an Undo.
function workTimeChange(op) {
  workTimeInTurn(() => workTimeRun(op));
}

// The queue itself, which an Undo of the hours joins too (timeSaves).
function workTimeInTurn(run) {
  workTimeUi.tail = workTimeUi.tail.then(run).catch(() => {});
  return workTimeUi.tail;
}

async function workTimeRun(op) {
  const edit = kanbanWorkTimeEdit;
  if (workTimeLocked() || !state.workTime) return;
  const monday = workTimeMonday();
  const held = workTimeHeld();
  const out = edit.hoursApply(held, op);
  workTimeUi.error = '';
  const stays = out.entry && ['move', 'time'].includes(op.do) && edit.hoursRanges(out.entry, op.key).length === edit.hoursRanges(held, op.key).length;
  if (!stays) workTimeUi.picked = null;
  if (out.problem) workTimeUi.error = out.problem;
  else if (!out.same) { await timeSaves().workHours(edit.hoursBody(monday, out.entry), edit.hoursSay(out.said, edit.hoursFirst(state.workTime, monday))); return; }
  workTimeEditorRedraw(true);
}

function workTimeEditorRedraw(force) {
  const editor = workTimeEditorEl();
  if (editor && editor.dataset.wired === 'yes' && state.workTime) workTimeDraw(editor, force);
}

// What the Time view's saves tell the editor: a save went in (the hours are the board's now), a refusal
// (its words show under the editor), the board read again. Each draws the fields from what is on disk.
function workTimeEditorHeard(what, message) {
  if (what === 'refused') workTimeUi.error = message || 'That was not saved.';
  else if (what === 'saved') workTimeUi.error = '';
  workTimeEditorRedraw();
}

// ---------- the controls ----------

const workTimeNumber = (v) => (v === 'usual' ? v : Number(v));

function workTimeBad(editor, text) {
  workTimeUi.error = `"${text}" is not a time. Type it like 09:00.`;
  workTimeDraw(editor, true);
}

function workTimeOnChange(editor, e) {
  const el = e.target;
  if (!el || !el.dataset || el.dataset.wk === undefined || workTimeLocked()) return;
  if (el.dataset.quick === 'lunch') { workTimeChange({ do: 'quick', set: { lunch: el.checked } }); return; }
  if (el.type !== 'text') return;
  const minutes = kanbanWorkTimeEdit.hoursParseTime(el.value);
  if (minutes === null) { workTimeBad(editor, el.value); return; }
  if (el.dataset.quick) workTimeChange({ do: 'quick', set: { [el.dataset.quick]: minutes } });
  else workTimeChange({ do: 'time', key: workTimeNumber(el.dataset.key), i: Number(el.dataset.i), end: Number(el.dataset.end), to: minutes });
}

function workTimeOnClick(editor, e) {
  const el = e.target && e.target.closest ? e.target.closest('[data-wt]') : null;
  const inTrack = e.target && e.target.closest && e.target.closest('.wt-track');
  if (!el) {
    if (workTimeUi.picked && !inTrack) { workTimeUi.picked = null; workTimeDraw(editor); }
    return;
  }
  const what = el.dataset.wt;
  if (what === 'look') {
    workTimeUi.look = el.dataset.v === 'strip' ? 'strip' : 'steps';
    workTimeUi.picked = null;
    kanbanWorkTimeEdit.hoursLookSave(prefsStorage(), state.projectName, workTimeUi.look);
    workTimeDraw(editor);
  } else if (what === 'fold') {
    if (el.dataset.v === 'days') workTimeUi.openDays = !workTimeUi.openDays;
    else workTimeUi.openWd = !workTimeUi.openWd;
    workTimeDraw(editor);
  } else if (what === 'pick') {
    const id = `${el.dataset.key}:${el.dataset.i}`;
    workTimeUi.picked = workTimeUi.picked === id ? null : id;
    workTimeDraw(editor);
  } else if (workTimeLocked()) {
    return;
  } else if (what === 'day') {
    workTimeChange({ do: 'day', weekday: Number(el.dataset.v), on: el.getAttribute('aria-pressed') !== 'true' });
  } else if (what === 'add') {
    workTimeChange({ do: 'add', key: workTimeNumber(el.dataset.key) });
  } else if (what === 'drop') {
    workTimeChange({ do: 'drop', key: workTimeNumber(el.dataset.key), i: Number(el.dataset.i) });
  } else if (what === 'back') {
    workTimeChange({ do: 'back', weekday: Number(el.dataset.v) });
  }
}

function workTimeOnKey(editor, e) {
  const el = e.target;
  if (!el || !el.closest || e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = el.tagName === 'INPUT';
  if (e.key === 'Escape') {
    if (workTimeUi.drag) { workTimeDragEnd(editor, true); e.preventDefault(); e.stopPropagation(); }
    else if (workTimeUi.picked) { workTimeUi.picked = null; workTimeDraw(editor); e.preventDefault(); e.stopPropagation(); }
    return;
  }
  const part = el.closest('.wt-bar, .wt-grab');
  if (!part || typing || workTimeLocked()) return;
  const key = workTimeNumber(part.dataset.key);
  const i = Number(part.dataset.i);
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    workTimeChange({ do: 'drop', key, i });
  } else if (part.classList.contains('wt-bar') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    part.click();
  } else if (part.classList.contains('wt-grab') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    const by = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -WORK_TIME_STEP : WORK_TIME_STEP;
    workTimeChange({ do: 'move', key, i, end: Number(part.dataset.end), by });
  }
}

// ---------- dragging an end ----------

// Where the ranges of a row are drawn while an end is dragged: only the styles move, so the pointer stays
// with the element that holds it. The save is made when the end is let go.
function workTimePaintRow(track, ranges) {
  ranges.forEach((r, i) => {
    const bar = track.querySelector(`.wt-bar[data-i="${i}"]`);
    if (bar) workTimeSetBar(bar, r[0], r[1]);
    [0, 1].forEach((end) => {
      const grab = track.querySelector(`.wt-grab[data-i="${i}"][data-end="${end}"]`);
      if (grab) workTimeSetGrab(grab, r[end]);
    });
  });
  const tag = track.querySelector('.wt-tag');
  const r = tag && workTimeUi.picked ? ranges[Number(workTimeUi.picked.split(':')[1])] : null;
  if (r) workTimeSetTag(tag, r[0], r[1]);
}

function workTimeDragStart(editor, e) {
  const grab = e.target && e.target.closest ? e.target.closest('.wt-grab') : null;
  if (!grab || e.button || workTimeLocked() || workTimeUi.drag) return;
  const track = grab.closest('.wt-track');
  const key = workTimeNumber(grab.dataset.key);
  const i = Number(grab.dataset.i);
  const end = Number(grab.dataset.end);
  const ranges = kanbanWorkTimeEdit.hoursRanges(workTimeHeld(), key);
  if (!track || !ranges[i]) return;
  e.preventDefault();
  grab.focus({ preventScroll: true });
  try { track.setPointerCapture(e.pointerId); } catch (_) { /* a pointer the browser no longer holds */ }
  workTimeUi.drag = { track, key, i, end, ranges, pointerId: e.pointerId, at: e.clientX, moved: false, to: null };
}

function workTimeDragMove(editor, e) {
  const d = workTimeUi.drag;
  if (!d || e.pointerId !== d.pointerId) return;
  if (!d.moved && Math.abs(e.clientX - d.at) < 4) return;
  d.moved = true;
  const rect = d.track.getBoundingClientRect();
  const [from, to] = kanbanWorkTimeEdit.HOURS_SCALE;
  d.to = kanbanWorkTimeEdit.hoursAtX(rect.width ? (e.clientX - rect.left) / rect.width : 0, from, to);
  workTimePaintRow(d.track, kanbanWorkTime.workMove(d.ranges, d.i, d.end, d.to));
}

// The end let go: a save when it moved, the row drawn again from the board when it did not or the drag was
// cancelled.
function workTimeDragEnd(editor, cancel) {
  const d = workTimeUi.drag;
  if (!d) return;
  workTimeUi.drag = null;
  try { d.track.releasePointerCapture(d.pointerId); } catch (_) { /* already let go */ }
  if (cancel || !d.moved) { workTimeDraw(editor, true); return; }
  workTimeChange({ do: 'move', key: d.key, i: d.i, end: d.end, to: d.to });
}

// ---------- the place in the gear ----------

function workTimeWire(editor) {
  editor.dataset.wired = 'yes';
  editor.addEventListener('click', (e) => workTimeOnClick(editor, e));
  editor.addEventListener('change', (e) => workTimeOnChange(editor, e));
  editor.addEventListener('keydown', (e) => workTimeOnKey(editor, e));
  editor.addEventListener('pointerdown', (e) => workTimeDragStart(editor, e));
  editor.addEventListener('pointermove', (e) => workTimeDragMove(editor, e));
  editor.addEventListener('pointerup', (e) => { if (workTimeUi.drag && e.pointerId === workTimeUi.drag.pointerId) workTimeDragEnd(editor, false); });
  editor.addEventListener('pointercancel', (e) => { if (workTimeUi.drag && e.pointerId === workTimeUi.drag.pointerId) workTimeDragEnd(editor, true); });
}

// settings-ui.js hands over the empty place while the Work time switch is on. Time tracking off, there
// are no hours (state.workTime is null) and nothing is drawn.
function workTimeEditorFill(editor) {
  if (!state.workTime) return;
  workTimeEnsure();
  if (editor.dataset.wired !== 'yes') workTimeWire(editor);
  editor.wtHtml = workTimeHtml();
  editor.innerHTML = editor.wtHtml;
  workTimePlace(editor);
}
