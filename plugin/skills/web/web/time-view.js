'use strict';
// The Time view on the page: the shell (the range control, the filter's header line and warning, the part
// switch) and the Summary part (hours by card and day, the totals, filled time apart from logged time, a
// copy as Markdown). It shows only while time tracking is on (settings.time.on, the gear's Time tracking
// page): the header button, the phone's view bar button, and the view itself, which falls back to the
// Board while it is off. The counting is time-count.js, the range time-range.js, what a filter leaves and
// the table as Markdown time-model.js; the parts plug in through the registry and the context of
// time-parts.js, so Calendar and Audit are added without another change to app.js.
//
// The count comes first and the filter after it: a status pill that is off, the search box while it
// isolates and the header's iteration take a card's hours out of the selection, and the header says how
// many are outside. The warning stays until Got it (kept in this page's memory only) and returns when the
// filter changes.
//
// This script reads app.js's and the other page scripts' globals at the moment it runs, never when it
// loads: $, state, api, toast, loadBoard, escapeHtml, localTodayStr, prefsStorage, loadStatusFilter,
// currentSearchMatch, withIterationCut, iterationPickNow, intersectVisibleIds, mapFilterVisibleIds,
// groupsList, openDetailModal, fallbackCopy, cardTitleDisplay, noteRef, and the time-*.js modules.

// What the view holds in this page: the board it was read for, what the browser kept (the part and the
// kind of range), the range showing, the part showing and the day a part was sent to, the filter the
// warning was acknowledged for, and whether a draw was skipped over an open field.
const timeUi = { project: null, prefs: null, range: null, part: 'summary', focusDay: null, acknowledged: '', skipped: false, dateNote: '' };

function timeTrackingOn() {
  return !!(state.settings && state.settings.time && state.settings.time.on);
}

function timeNowMinutes() {
  const at = kanbanDays.now();
  return at.getHours() * 60 + at.getMinutes();
}

// The view's own memory follows the board: a board the page was pointed at anew starts over from what its
// browser kept.
function timeEnsure() {
  if (timeUi.project === state.projectName && timeUi.range) return;
  timeUi.project = state.projectName;
  timeUi.prefs = kanbanTimeRange.timePrefsLoad(prefsStorage(), state.projectName);
  timeUi.part = timeUi.prefs.part || 'summary';
  timeUi.range = kanbanTimeRange.timeRangeStart(timeUi.prefs.kind, localTodayStr(), groupsList(), iterationPickNow());
  timeUi.focusDay = null;
  timeUi.acknowledged = '';
  timeUi.dateNote = '';
}

function timeSavePrefs() {
  timeUi.prefs = { part: timeUi.part, kind: timeUi.range ? timeUi.range.kind : (timeUi.prefs && timeUi.prefs.kind) };
  kanbanTimeRange.timePrefsSave(prefsStorage(), state.projectName, timeUi.prefs);
}

function timeCardOf(target) {
  const key = kanbanIds.idKey(target) || target;
  return state.active.concat(state.archived).find((c) => kanbanIds.idKey(c.id) === key) || null;
}

function timeGroupOf(target) {
  return groupsList().find((g) => kanbanIds.idKey(g.id) === target) || null;
}

const timeKindOf = (target) => (timeGroupOf(target) ? 'group' : 'card');

// A row's name in words, the same in the table and in the Markdown.
function timeRowLabel(row) {
  if (row.kind === 'loose') return 'No card';
  if (row.kind === 'group') {
    const group = timeGroupOf(row.target);
    return group ? groupLabel(group) : `#${row.target}`;
  }
  const card = timeCardOf(row.target);
  return card ? `#${card.id} ${cardTitleDisplay(card).text}` : `#${row.target}`;
}

function timeTargetLabel(target) {
  return timeRowLabel({ kind: timeGroupOf(target) ? 'group' : 'card', target });
}

// What the filter reads as now, for the warning's `Got it`: the status pills, the search text while the box
// narrows, and the iteration the header has picked.
function timeFilterNow() {
  const match = currentSearchMatch();
  return {
    pills: loadStatusFilter(),
    search: match.ids ? $('#search-input').value : '',
    pick: iterationPickNow(),
  };
}

// The cards the pills, the iteration and the box leave, and the cards the box alone leaves (null where it
// narrows nothing); what timeShownTargets turns into the targets of the rows. `allIterations` leaves the
// iteration's cut out.
function timeCardFilter(allIterations) {
  const pool = state.active.concat(state.archived);
  const match = currentSearchMatch();
  const statusIds = mapFilterVisibleIds(pool, loadStatusFilter(), state.statuses);
  return {
    cardIds: allIterations ? intersectVisibleIds(match.ids, statusIds) : withIterationCut(intersectVisibleIds(match.ids, statusIds)),
    searchIds: match.ids,
    cardsOf: (target) => { const group = timeGroupOf(target); return group ? group.cards : []; },
  };
}

// What the saves tell the gear's hours editor (work-time-ui.js), which shows the same hours: a save went in, a
// refusal with its words, the board read again.
function timeTellGear(what, message) {
  if (typeof workTimeEditorHeard === 'function') workTimeEditorHeard(what, message);
}

// The hooks the saves use. A save takes the answer into this page and draws again. The gear's hours editor
// makes its saves with this one object too, so the Time view and the gear post, say and undo the hours the same way.
function timeSaves() {
  return kanbanTimeParts.makeTimeSaves({
    api: (method, path, body) => api(method, path, body),
    reload: () => loadBoard().catch(() => {}).then(() => timeTellGear('read')),
    noteRef: (note) => noteRef(note),
    workTime: () => state.workTime,
    take: (workTime) => { state.workTime = workTime; renderTimeView(true); timeTellGear('saved'); },
    say: timeSay,
    fail: (message) => { toast(message); timeTellGear('refused', message); },
    inTurn: (run) => workTimeInTurn(run),
  });
}

// The page's toast with an Undo on it: a click on Undo sends the opposite request and says so.
function timeSay(message, undo) {
  const el = $('#toast');
  el.textContent = message;
  if (undo) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-undo';
    button.textContent = 'Undo';
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      el.classList.add('hidden');
      undo();
    });
    el.append(' ', button);
  }
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), undo ? 10000 : 3500);
}

// The context every part reads (time-parts.js), made from the board as it is now.
function timeContext() {
  timeEnsure();
  const days = kanbanTimeRange.timeRangeDays(timeUi.range);
  const notes = state.logbook ? state.logbook.notes : [];
  const input = {
    days, today: localTodayStr(), nowMin: timeNowMinutes(), time: state.settings.time, workTime: state.workTime, notes,
    kindOf: timeKindOf, shown: null,
    goTo: timeGoTo, focusDay: timeUi.focusDay, redraw: () => renderTimeView(true), save: timeSaves(),
  };
  const first = kanbanTimeParts.buildTimeContext(input);
  const filter = timeCardFilter();
  const shown = kanbanTimeModel.timeShownTargets(first.rows, filter);
  return shown ? kanbanTimeParts.buildTimeContext({ ...input, shown }) : first;
}

function timeGoTo(part, day) {
  if (!kanbanTimeParts.get(part)) return false;
  timeUi.part = part;
  timeUi.focusDay = day || null;
  timeSavePrefs();
  renderTimeView(true);
  return true;
}

// ---------- drawing ----------

const TIME_KIND_LABELS = { week: 'Week', iteration: 'Iteration', dates: 'Dates' };

// What the page says when it was built without part of the board, '' for the desk's page and a whole one.
function timeBuiltWords() {
  return kanbanTimeModel.timeBuiltWords({ query: snapshotQueryNow, archiveHeld: state.archiveHeld });
}

function timeBarHtml(ctx, outside) {
  const built = timeBuiltWords();
  const iterations = kanbanTimeRange.timeHasIterations(groupsList());
  const kinds = ['week', ...(iterations ? ['iteration'] : []), 'dates'];
  const range = timeUi.range;
  const dates = range && range.kind === 'dates';
  const label = dates
    ? `<span class="tv-dates"><input type="text" class="tv-date" data-end="from" value="${escapeHtml(range.from)}" placeholder="YYYY-MM-DD" aria-label="From" data-keeps-selection data-holds-poll><span class="tv-to">to</span><input type="text" class="tv-date" data-end="to" value="${escapeHtml(range.to)}" placeholder="YYYY-MM-DD" aria-label="To" data-keeps-selection data-holds-poll></span>`
    : `<span class="tv-label">${escapeHtml(kanbanTimeRange.timeRangeLabel(range, groupsList()))}</span>`;
  return `<div class="tv-head">` +
    `<span class="tv-kinds" role="group" aria-label="Range">${kinds.map((k) => `<button type="button" class="cal-nav tv-kind${range && range.kind === k ? ' active' : ''}" data-kind="${k}" aria-pressed="${!!range && range.kind === k}" data-keeps-selection data-holds-poll>${TIME_KIND_LABELS[k]}</button>`).join('')}</span>` +
    `<span class="tv-step"><button type="button" class="cal-nav tv-prev" aria-label="Previous" title="Previous" data-keeps-selection data-holds-poll>&#8249;</button>` +
    `<button type="button" class="cal-nav tv-today-btn" title="Back to today" data-keeps-selection data-holds-poll>Today</button>` +
    `<button type="button" class="cal-nav tv-next" aria-label="Next" title="Next" data-keeps-selection data-holds-poll>&#8250;</button></span>` +
    `${label}` +
    `${outside ? `<span class="tv-outside">${escapeHtml(outside)}</span>` : ''}` +
    `</div>` +
    `${built ? `<div class="tv-built" role="status">${escapeHtml(built)}</div>` : ''}` +
    `<div class="tv-date-note${timeUi.dateNote ? '' : ' hidden'}" role="alert">${escapeHtml(timeUi.dateNote)}</div>`;
}

// The iteration that hides some of the hours outside the selection, and whether the pills or the box hide some
// too: what the split says once more without the iteration's cut. `name` is '' when the iteration hides none.
function timeIterationHides(ctx, summary) {
  const group = timeGroupOf(iterationPickNow());
  if (!group || !summary.filtered) return { name: '', others: summary.filtered };
  const shown = kanbanTimeModel.timeShownTargets(ctx.rows, timeCardFilter(true));
  const rest = kanbanTimeCount.timeSplit(ctx.rows, shown).outside;
  const left = rest.logged + rest.filled;
  const hides = summary.outside.logged + summary.outside.filled > left;
  return { name: hides ? groupLabel(group) : '', others: left > 0 };
}

function timeWarnHtml(ctx, summary, hidden) {
  if (!summary.filtered || hidden) return '';
  const hours = kanbanTimeModel.timeHours(summary.outside.logged + summary.outside.filled);
  const by = timeIterationHides(ctx, summary);
  const all = by.name ? '<button type="button" class="cal-nav tv-all-cards" title="Set the iteration in the header to All cards, in every view" data-keeps-selection data-holds-poll>Show all cards</button> ' : '';
  return `<div class="tv-warn" role="status"><span>${escapeHtml(kanbanTimeModel.timeWarnText(hours, by.name, by.others))}</span> ${all}<button type="button" class="cal-nav tv-got-it" data-keeps-selection data-holds-poll>Got it</button></div>`;
}

function timePartsHtml(ctx, parts, active) {
  return `<div class="tv-parts" role="group" aria-label="Part">${parts.map((p) => {
    const count = p.badge ? p.badge(ctx) : null;
    const badge = count ? ` <span class="tv-badge">${escapeHtml(String(count))}</span>` : '';
    return `<button type="button" class="cal-nav tv-part${p.key === active ? ' active' : ''}" data-part="${p.key}" aria-pressed="${p.key === active}" data-keeps-selection data-holds-poll>${escapeHtml(p.label)}${badge}</button>`;
  }).join('')}</div>`;
}

// A field of this view that has the focus, or a selection of its text, is not drawn over.
function timeViewBusy(container) {
  const a = document.activeElement;
  if (a && a.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && container.contains(a)) return true;
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
  return !!(sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.anchorNode && container.contains(sel.anchorNode));
}

// Draws the view. `force` is a draw the view asked for itself (a click, a save): it goes ahead over a
// field. Any other draw (the poll, a pill, the box) waits while a field of the view is open or its text is
// selected, and the view is drawn when it closes.
function renderTimeView(force) {
  const container = $('#time-view');
  if (!container || !timeTrackingOn()) return;
  if (!force && timeViewBusy(container)) { timeUi.skipped = true; return; }
  timeUi.skipped = false;
  const ctx = timeContext();
  const parts = kanbanTimeParts.list();
  const part = parts.find((p) => p.key === timeUi.part) || parts[0] || null;
  const summary = kanbanTimeModel.timeSummary(ctx.days, ctx.split);
  const signature = kanbanTimeModel.timeFilterSignature(timeFilterNow());
  const outside = summary.filtered ? `${kanbanTimeModel.timeHours(summary.outside.logged + summary.outside.filled)} outside the selection` : '';
  const kept = container.querySelector('.tv-scroll');
  const keep = kept ? { left: kept.scrollLeft, top: kept.scrollTop } : null;
  container.innerHTML = timeBarHtml(ctx, outside) + timeWarnHtml(ctx, summary, timeUi.acknowledged === signature) + timePartsHtml(ctx, parts, part ? part.key : '') + '<div class="tv-body"></div>';
  const body = container.querySelector('.tv-body');
  if (part) {
    try { part.render(body, { ...ctx, focusDay: timeUi.focusDay }); }
    catch (e) { body.textContent = `The ${part.label} part could not be drawn: ${e.message}`; }
  } else {
    body.textContent = 'No part of the Time view is loaded.';
  }
  const again = container.querySelector('.tv-scroll');
  if (keep && again) { again.scrollLeft = keep.left; again.scrollTop = keep.top; }
}

// ---------- Summary ----------

// One element with a class and a text, shared by every part of the view.
const timeEl = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

// Hours drawn into `el`, the same in a Summary cell and in the Calendar's totals: logged and filled time together, then a bar and how
// much of it was filled, small. The bar shows the share of each; hours that are all filled are italic and say so.
function timeHoursInto(el, cell) {
  const words = kanbanTimeModel.timeCellText(cell);
  el.title = words;
  el.append(timeEl('span', `tv-hours${cell.logged ? '' : ' tv-all-filled'}`, kanbanTimeModel.timeHours(cell.logged + cell.filled)));
  const bar = timeEl('span', 'tv-bar');
  for (const [name, n] of [['tv-bar-logged', cell.logged], ['tv-bar-filled', cell.filled]]) {
    if (!n) continue;
    const seg = timeEl('i', name);
    seg.dataset.n = String(n);
    seg.style.flexGrow = String(n);
    bar.append(seg);
  }
  el.append(bar);
  if (cell.filled) el.append(timeEl('span', 'tv-filled', cell.logged ? `${kanbanTimeModel.timeHours(cell.filled)} filled` : 'all filled'));
  return el;
}

function timeCellEl(tag, cell, extra) {
  const el = timeEl(tag, `tv-cell${extra ? ` ${extra}` : ''}`);
  if (!cell || (!cell.logged && !cell.filled)) { el.classList.add('tv-empty'); return el; }
  return timeHoursInto(el, cell);
}

function timeSummaryMarkdown(ctx) {
  const summary = kanbanTimeModel.timeSummary(ctx.days, ctx.split);
  const looks = kanbanTimeAudit.timeLooks(ctx.days, ctx.linesByDay, ctx.shown);
  return kanbanTimeModel.timeMarkdown(summary, {
    title: `Time, ${kanbanTimeRange.timeRangeLabel(timeUi.range, groupsList())}`,
    dayLabel: (day) => kanbanTimeRange.timeDayLong(day),
    labelOf: timeRowLabel,
    built: timeBuiltWords(),
    looks,
    lookLabel: (look) => kanbanTimeModel.timeLookText(look, timeTargetLabel),
  });
}

function timeCopyMarkdown(ctx) {
  const text = timeSummaryMarkdown(ctx);
  const done = (ok) => toast(ok ? 'Copied the Summary as Markdown.' : 'Copy failed.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(fallbackCopy(text)));
  else done(fallbackCopy(text));
}

function renderTimeSummary(container, ctx) {
  const summary = kanbanTimeModel.timeSummary(ctx.days, ctx.split);
  const tools = timeEl('div', 'tv-tools');
  const copy = timeEl('button', 'cal-nav tv-copy', 'Copy as Markdown');
  copy.type = 'button';
  copy.dataset.keepsSelection = '';
  copy.title = 'Copy this table, its totals and the notes that need a look, to paste into a report';
  copy.addEventListener('click', () => timeCopyMarkdown(ctx));
  tools.append(copy);
  const legend = timeEl('span', 'tv-legend');
  legend.append(timeEl('i', 'tv-swatch tv-bar-logged'), ' logged with a duration ', timeEl('i', 'tv-swatch tv-bar-filled'), ' filled from the gap until the next note');
  tools.append(legend);
  container.append(tools);

  const wrap = timeEl('div', 'tv-scroll');
  const table = timeEl('table', 'tv-table');
  const head = table.createTHead().insertRow();
  head.append(timeEl('th', 'tv-rowhead', 'Card'));
  for (const day of ctx.days) {
    const parts = kanbanTimeRange.timeDayParts(day);
    const th = timeEl('th', `tv-dayhead${day === ctx.today ? ' tv-now' : ''}`);
    const button = timeEl('button', 'tv-day');
    button.type = 'button';
    button.dataset.day = day;
    button.dataset.keepsSelection = '';
    button.title = `${kanbanTimeRange.timeDayLong(day, true)}: open this day in Audit`;
    button.append(timeEl('span', 'tv-wd', parts.weekday), timeEl('span', 'tv-dn', parts.date));
    button.addEventListener('click', () => ctx.goTo('audit', day));
    th.append(button);
    head.append(th);
  }
  head.append(timeEl('th', 'tv-total-head', 'Total'));

  const body = table.createTBody();
  for (const row of summary.rows) {
    const tr = body.insertRow();
    tr.dataset.target = row.target;
    tr.className = `tv-row tv-row-${row.kind}`;
    const first = timeEl('th', 'tv-rowhead');
    first.scope = 'row';
    const card = row.kind === 'card' ? timeCardOf(row.target) : null;
    if (card) {
      const open = timeEl('button', 'tv-card', timeRowLabel(row));
      open.type = 'button';
      open.dataset.card = String(card.id);
      open.dataset.keepsSelection = '';
      open.title = 'Open the card';
      open.addEventListener('click', () => openDetailModal(card.id));
      first.append(open);
    } else {
      first.append(timeEl('span', 'tv-name', timeRowLabel(row)));
      if (row.kind !== 'card') first.append(timeEl('span', 'tv-kind-tag', row.kind === 'group' ? 'group' : 'loose notes'));
    }
    tr.append(first);
    for (const day of ctx.days) tr.append(timeCellEl('td', row.days[day], day === ctx.today ? 'tv-now' : ''));
    tr.append(timeCellEl('td', row, 'tv-total'));
  }
  if (!summary.rows.length) {
    const tr = body.insertRow();
    const td = timeEl('td', 'tv-none', summary.filtered ? 'Every row in this range is outside the selection.' : 'No notes in this range.');
    td.colSpan = ctx.days.length + 2;
    tr.append(td);
  }
  const foot = table.createTFoot().insertRow();
  foot.className = 'tv-totals';
  const label = timeEl('th', 'tv-rowhead', 'Total');
  label.scope = 'row';
  foot.append(label);
  for (const day of ctx.days) foot.append(timeCellEl('td', summary.dayTotals[day], day === ctx.today ? 'tv-now' : ''));
  foot.append(timeCellEl('td', summary.total, 'tv-total'));
  wrap.append(table);
  container.append(wrap);

  const looks = kanbanTimeAudit.timeLooks(ctx.days, ctx.linesByDay, ctx.shown);
  if (looks.length) {
    const box = timeEl('div', 'tv-looks');
    box.append(timeEl('div', 'tv-looks-head', `Needs a look · ${looks.length}`));
    for (const look of looks) {
      const item = timeEl('button', 'tv-look', kanbanTimeModel.timeLookText(look, timeTargetLabel));
      item.type = 'button';
      item.dataset.day = look.day;
      item.dataset.keepsSelection = '';
      item.addEventListener('click', () => ctx.goTo('audit', look.day));
      box.append(item);
    }
    container.append(box);
  }
}

kanbanTimeParts.register('summary', { label: 'Summary', render: renderTimeSummary });

// ---------- wiring ----------

function timeSetRange(range) {
  if (!range) return;
  timeUi.range = range;
  timeUi.dateNote = '';
  timeSavePrefs();
  renderTimeView(true);
}

// An iteration picked in the header takes the range to its days, as it takes the regular Calendar there. The
// picker draws the views after it.
function timeFollowIteration(picked) {
  if (!timeTrackingOn() || !timeUi.range || timeUi.project !== state.projectName) return;
  const range = kanbanTimeRange.timeRangeFollow(timeUi.range, picked, groupsList());
  if (range === timeUi.range) return;
  timeUi.range = range;
  timeUi.focusDay = null;
  timeUi.dateNote = '';
}

// All cards, by the header's own picker, so every view and the picker itself follow.
function timeShowAllCards() {
  const pick = $('#iter-select');
  pick.value = '';
  pick.dispatchEvent(new Event('change', { bubbles: true }));
}

function timeOnDates() {
  const box = $('#time-view');
  const [from, to] = ['from', 'to'].map((end) => box.querySelector(`.tv-date[data-end="${end}"]`).value.trim());
  const range = kanbanTimeRange.timeDatesRange(from, to);
  if (!range) {
    timeUi.dateNote = 'A date reads YYYY-MM-DD, the end is not before the start, and the range is at most a year.';
    const note = box.querySelector('.tv-date-note');
    note.textContent = timeUi.dateNote;
    note.classList.remove('hidden');
    return;
  }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  timeSetRange(range);
}

function onTimeViewClick(e) {
  const target = e.target && e.target.closest ? e.target : null;
  if (!target) return;
  const kind = target.closest('.tv-kind');
  if (kind) {
    timeSetRange(kanbanTimeRange.timeRangeOfKind(kind.dataset.kind, timeUi.range, localTodayStr(), groupsList(), iterationPickNow()));
    return;
  }
  if (target.closest('.tv-prev')) { timeSetRange(kanbanTimeRange.timeRangeStep(timeUi.range, -1, groupsList())); return; }
  if (target.closest('.tv-next')) { timeSetRange(kanbanTimeRange.timeRangeStep(timeUi.range, 1, groupsList())); return; }
  if (target.closest('.tv-today-btn')) { timeSetRange(kanbanTimeRange.timeRangeToday(timeUi.range, localTodayStr(), groupsList())); return; }
  const part = target.closest('.tv-part');
  if (part) { timeGoTo(part.dataset.part, null); return; }
  if (target.closest('.tv-all-cards')) { timeShowAllCards(); return; }
  if (target.closest('.tv-got-it')) {
    timeUi.acknowledged = kanbanTimeModel.timeFilterSignature(timeFilterNow());
    renderTimeView(true);
  }
}

function onTimeViewChange(e) {
  if (e.target && e.target.closest && e.target.closest('.tv-date')) timeOnDates();
}

window.addEventListener('DOMContentLoaded', () => {
  const view = $('#time-view');
  if (!view) return;
  view.addEventListener('click', onTimeViewClick);
  view.addEventListener('change', onTimeViewChange);
  view.addEventListener('focusout', () => {
    if (timeUi.skipped) setTimeout(() => { if (timeUi.skipped) renderTimeView(); }, 0);
  });
});
