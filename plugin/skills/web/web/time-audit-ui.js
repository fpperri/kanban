'use strict';
// The Time view's Audit part on the page: a strip of the range's days, then what needs a look in the whole range, or
// in the one day pressed in the strip until it is pressed again (the warnings, then the loose notes with Assign to a card and Don't count), the picked day's ledger with where
// each number came from, and Already looked at with Put back. A click on a listed note opens the notes palette
// on its card with that note selected. The rules are time-audit.js; the saves are the view's own (ctx.save.note,
// time-parts.js), so each one says what it did to the day's total and can be undone; only an assign is sent here,
// as the notes palette sends one.
//
// This script reads the page's globals at the moment it runs, never when it loads: state, api, toast, loadBoard,
// noteRef, openNotes, attachCombobox, groupsList, and time-view.js's timeEl, timeSay, timeCardOf, timeGroupOf and
// timeTargetLabel, and the time-*.js modules.

// What the part holds in this page: the note being assigned (its file and place), whether Already looked at is
// open, and whether an assign is on its way.
const timeAuditUi = { assigning: '', openDone: false, busy: false, shownDay: null };

const auditKey = (note) => `${note.file}|${note.index}`;
const auditTarget = (note) => {
  const raw = note.target;
  return raw === undefined || raw === null || raw === '' ? '' : kanbanIds.idKey(String(raw).trim()) || String(raw).trim();
};

// What the day was counted with, as time-count.js was given it.
function auditOptions(ctx, day) {
  return {
    ranges: ctx.rangesOf(day), by: ctx.time.by, marks: ctx.time.marks, fill: ctx.time.fill, mode: ctx.time.mode,
    now: day === ctx.today ? ctx.now : null,
  };
}

function auditButton(className, text, title, onclick) {
  const b = timeEl('button', `cal-nav ${className}`, text);
  b.type = 'button';
  b.dataset.keepsSelection = '';
  b.dataset.holdsPoll = '';
  if (title) b.title = title;
  b.addEventListener('click', onclick);
  return b;
}

// A click on a note: the notes palette on its card with the note selected; a group's note on the group; a note
// about nothing on the day it was written, where such notes are listed.
function auditOpenNote(note) {
  const focus = { file: note.file, index: note.index };
  const target = auditTarget(note);
  if (target === '') openNotes({ day: note.day, range: { mode: 'day', anchor: note.day }, focus });
  else openNotes({ target, focus });
}

async function auditMark(ctx, day, note, audit) {
  const { before, after } = kanbanTimeAudit.timeAfter(ctx.notesByDay[day] || [], note, audit, auditOptions(ctx, day), ctx.shown);
  await ctx.save.note(note, { audit }, kanbanTimeAudit.timeSaid(audit, kanbanTimeRange.timeDayLong(day), before, after));
}

// An assign, sent as the notes palette sends it, said with the hours that moved out of the loose row and an Undo
// that assigns the note back to no card.
async function auditAssign(ctx, note, to, label, hours) {
  if (timeAuditUi.busy) return;
  timeAuditUi.busy = true;
  timeAuditUi.assigning = '';
  try {
    const answer = await api('POST', '/api/notes/assign', { ref: noteRef(note), to });
    await loadBoard().catch(() => {});
    const moved = answer && answer.note;
    const words = hours ? ` Its ${kanbanTimeModel.timeHours(hours)} moves from No card to it.` : '';
    timeSay(`Assigned to ${label}.${words}`, moved ? async () => {
      try {
        await api('POST', '/api/notes/assign', { ref: noteRef(moved), to: '' });
        await loadBoard().catch(() => {});
        timeSay('Undone.', null);
      } catch (e) {
        toast(e.message);
        await loadBoard().catch(() => {});
      }
    } : null);
  } catch (e) {
    toast(e.message || 'That was not saved.');
    await loadBoard().catch(() => {});
  } finally {
    timeAuditUi.busy = false;
    ctx.redraw();
  }
}

// The card picker's choices, as the notes palette's assign lists them: every card, then every group.
function auditChoices() {
  const cards = state.active.concat(state.archived).slice().sort((a, b) => kanbanIds.compareIds(String(a.id), String(b.id)));
  const groups = (groupsList() || []).map((g) => ({ value: String(g.id), label: timeTargetLabel(kanbanIds.idKey(String(g.id)) || String(g.id)) }));
  return cards.map((c) => ({ value: String(c.id), label: timeTargetLabel(kanbanIds.idKey(String(c.id)) || String(c.id)) })).concat(groups);
}

function auditAssignField(ctx, note, hours) {
  const wrap = timeEl('span', 'tv-aud-pick');
  const input = timeEl('input', 'tv-aud-input');
  Object.assign(input, { type: 'text', placeholder: '#id or a title', autocomplete: 'off' });
  input.setAttribute('aria-label', 'Assign the note to a card');
  input.dataset.keepsSelection = '';
  input.dataset.holdsPoll = '';
  wrap.append(input);
  const cancel = auditButton('tv-aud-cancel', 'Cancel', '', () => { timeAuditUi.assigning = ''; ctx.redraw(); });
  const holder = timeEl('span', 'tv-aud-assign');
  holder.append(wrap, cancel);
  const choose = (choice) => {
    if (!choice || timeAuditUi.busy) return;
    auditAssign(ctx, note, choice.value, choice.label, hours);
  };
  const options = () => auditChoices();
  attachCombobox(input, options, { onPick: choose });
  setTimeout(() => { if (input.isConnected) input.focus(); }, 0);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); timeAuditUi.assigning = ''; ctx.redraw(); return; }
    if (e.key !== 'Enter' || timeAuditUi.busy) return;
    const id = kanbanIds.idKey(input.value.trim().replace(/^#/, ''));
    const found = id === null ? null : options().find((o) => kanbanIds.idKey(o.value) === id);
    if (found) { e.preventDefault(); choose(found); }
  });
  return holder;
}

// ---------- drawing ----------

// A day's button shows only that day in the lists below; pressed again, they show the whole range.
function auditDayStrip(ctx, chosen, looks) {
  const strip = timeEl('div', 'tv-aud-strip');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Day');
  for (const day of ctx.days) {
    const parts = kanbanTimeRange.timeDayParts(day);
    const count = looks.filter((k) => k.day === day).length;
    const b = timeEl('button', `cal-nav tv-aud-day${day === chosen ? ' active' : ''}${day === ctx.today ? ' tv-now' : ''}`);
    b.type = 'button';
    b.dataset.day = day;
    b.dataset.keepsSelection = '';
    b.dataset.holdsPoll = '';
    b.setAttribute('aria-pressed', String(day === chosen));
    b.title = `${kanbanTimeRange.timeDayLong(day, true)}: ${day === chosen ? 'show every day again' : 'show this day only'}`;
    b.append(timeEl('span', 'tv-wd', parts.weekday), timeEl('span', 'tv-dn', parts.date));
    if (count) b.append(timeEl('span', 'tv-badge', String(count)));
    b.addEventListener('click', () => ctx.goTo('audit', day === chosen ? null : day));
    strip.append(b);
  }
  return strip;
}

const auditExcerpt = (note) => {
  const text = String(note.note || '').trim().replace(/\s+/g, ' ');
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
};

function auditNoteButton(note, text) {
  const b = timeEl('button', 'tv-aud-note', text);
  b.type = 'button';
  b.dataset.keepsSelection = '';
  b.dataset.holdsPoll = '';
  b.dataset.noteFile = note.file;
  b.dataset.noteIndex = String(note.index);
  b.title = 'Open this note in the notes palette';
  b.addEventListener('click', () => auditOpenNote(note));
  return b;
}

// What the note's own words and who wrote it, under its line.
const auditSub = (note) => `${auditExcerpt(note)}${note.by ? ` · ${note.by}` : ''}`;

function auditLookItem(ctx, look, entryOf) {
  const { note } = look.line;
  const loose = look.why.includes('no card');
  const item = timeEl('li', `tv-aud-item${loose ? ' tv-aud-loose' : ''}`);
  item.dataset.day = look.day;
  item.dataset.noteFile = note.file;
  item.dataset.noteIndex = String(note.index);
  item.append(auditNoteButton(note, kanbanTimeModel.timeLookText(look, timeTargetLabel)));
  item.append(timeEl('div', 'tv-aud-sub', auditSub(note)));
  const entry = entryOf(look.day, note);
  if (entry) item.append(timeEl('div', 'tv-aud-words', entry.words));
  const acts = timeEl('div', 'tv-aud-acts');
  const others = look.why.filter((w) => w !== 'no card');
  if (!loose || others.length) acts.append(auditButton('tv-aud-fine', "It's fine", `It's fine: the warning goes and the hours stay`, () => auditMark(ctx, look.day, note, 'fine')));
  if (loose) {
    const mine = auditKey(note) === timeAuditUi.assigning;
    if (mine) acts.append(auditAssignField(ctx, note, entry ? entry.total : 0));
    else acts.append(auditButton('tv-aud-assign-btn', 'Assign to a card', 'Give the note a card', () => { timeAuditUi.assigning = auditKey(note); ctx.redraw(); }));
  }
  acts.append(auditButton('tv-aud-ignore', "Don't count", "Don't count: the note is left out of the hours, and the note before it fills on", () => auditMark(ctx, look.day, note, 'ignored')));
  item.append(acts);
  return item;
}

function auditSection(title, hint, cls) {
  const section = timeEl('section', `tv-aud-section ${cls}`);
  section.append(timeEl('h3', 'tv-aud-head', title));
  if (hint) section.append(timeEl('p', 'tv-aud-hint', hint));
  return section;
}

function auditLedger(ctx, day, entries) {
  const section = auditSection(`Ledger, ${kanbanTimeRange.timeDayLong(day, true)}`, '', 'tv-aud-ledger');
  section.dataset.day = day;
  const shown = ctx.shown;
  const listed = entries.filter((e) => !shown || shown.has(auditTarget(e.note)));
  const hidden = entries.length - listed.length;
  if (!listed.length) {
    section.append(timeEl('p', 'tv-aud-none', entries.length ? 'Every note of this day is outside the selection.' : 'No notes on this day.'));
    return section;
  }
  const list = timeEl('ol', 'tv-aud-lines');
  for (const e of listed) {
    const { note } = e;
    const li = timeEl('li', `tv-aud-line${e.counted ? '' : ' tv-aud-off'}`);
    li.dataset.noteFile = note.file;
    li.dataset.noteIndex = String(note.index);
    const target = auditTarget(note);
    const top = timeEl('div', 'tv-aud-top');
    top.append(timeEl('span', 'tv-aud-at', note.at ? (note.duration ? durationRangeText(note) : note.at) : 'untimed'));
    top.append(auditNoteButton(note, target === '' ? 'No card' : timeTargetLabel(target)));
    top.append(timeEl('span', 'tv-aud-hours', e.counted ? (kanbanTimeModel.timeCellText(e) || '0m') : 'not counted'));
    li.append(top);
    li.append(timeEl('div', 'tv-aud-sub', auditSub(note)));
    li.append(timeEl('div', 'tv-aud-words', e.words));
    const tags = timeEl('div', 'tv-aud-tags');
    for (const why of e.why) tags.append(timeEl('span', 'tv-aud-tag', why));
    if (e.audit === 'fine') tags.append(timeEl('span', 'tv-aud-tag tv-aud-tag-fine', 'fine'));
    if (e.audit === 'ignored') tags.append(auditButton('tv-aud-back', 'Put back', 'Count the note again', () => auditMark(ctx, day, note, null)));
    if (tags.children.length) li.append(tags);
    list.append(li);
  }
  section.append(list);
  const total = kanbanTimeCount.timeDayTotal(listed.filter((e) => e.counted).map((e) => e.line));
  section.append(timeEl('p', 'tv-aud-total', `Total ${kanbanTimeModel.timeHours(total.total)}${total.logged && total.filled ? `: ${kanbanTimeModel.timeCellText(total)}` : ''}${hidden ? ` · ${hidden} outside the selection` : ''}`));
  return section;
}

function durationRangeText(note) {
  const length = kanbanDurations.parseDuration(note.duration);
  return length ? kanbanDurations.durationRange(note.at, Math.min(length, 24 * 60 - kanbanDurations.minutesOf(note.at))) : note.at;
}

function auditLooked(ctx, done) {
  const wrap = timeEl('section', 'tv-aud-section tv-aud-done');
  const fold = timeEl('button', 'cal-nav tv-aud-fold', `${timeAuditUi.openDone ? '▾' : '▸'} Already looked at (${done.length})`);
  fold.type = 'button';
  fold.dataset.keepsSelection = '';
  fold.dataset.holdsPoll = '';
  fold.setAttribute('aria-expanded', String(timeAuditUi.openDone));
  fold.addEventListener('click', () => { timeAuditUi.openDone = !timeAuditUi.openDone; ctx.redraw(); });
  wrap.append(fold);
  if (!timeAuditUi.openDone) return wrap;
  const list = timeEl('ul', 'tv-aud-list');
  for (const { day, note, audit } of done) {
    const item = timeEl('li', 'tv-aud-item tv-aud-looked');
    item.dataset.day = day;
    item.dataset.noteFile = note.file;
    item.dataset.noteIndex = String(note.index);
    const target = auditTarget(note);
    const label = `${kanbanTimeRange.timeDayLong(day)} ${note.at || 'untimed'} · ${target === '' ? 'no card' : timeTargetLabel(target)}`;
    item.append(auditNoteButton(note, label));
    item.append(timeEl('div', 'tv-aud-sub', auditSub(note)));
    item.append(timeEl('div', 'tv-aud-words', audit === 'fine' ? 'Fine: its warnings are dismissed and its hours count.' : "Not counted: it counts as if it were not there."));
    const acts = timeEl('div', 'tv-aud-acts');
    acts.append(auditButton('tv-aud-back', 'Put back', 'Look at the note again', () => auditMark(ctx, day, note, null)));
    item.append(acts);
    list.append(item);
  }
  wrap.append(list);
  return wrap;
}

function renderTimeAudit(container, ctx) {
  const audit = kanbanTimeAudit;
  const allLooks = audit.timeLooks(ctx.days, ctx.linesByDay, ctx.shown);
  const chosen = ctx.days.includes(ctx.focusDay) ? ctx.focusDay : null;
  const looks = chosen ? allLooks.filter((k) => k.day === chosen) : allLooks;
  const done = audit.timeLooked(chosen ? [chosen] : ctx.days, ctx.notesByDay, ctx.shown);
  const withNotes = ctx.days.filter((d) => (ctx.notesByDay[d] || []).length);
  const picked = audit.timeAuditDay({ days: ctx.days, today: ctx.today, looks: allLooks, withNotes, focusDay: ctx.focusDay });
  const root = timeEl('div', 'tv-audit');

  const ledgers = new Map();
  const ledgerOf = (day) => {
    if (!ledgers.has(day)) ledgers.set(day, audit.timeLedger(ctx.notesByDay[day] || [], ctx.linesByDay[day] || [], auditOptions(ctx, day)));
    return ledgers.get(day);
  };
  const entryOf = (day, note) => ledgerOf(day).find((e) => e.note === note) || null;

  if (picked) root.append(auditDayStrip(ctx, chosen, allLooks));

  const warnings = audit.timeWarnings(looks);
  const loose = audit.timeLoose(looks);
  const first = auditSection(`Needs a look${chosen ? `, ${kanbanTimeRange.timeDayLong(chosen)}` : ''} · ${looks.length}`, "Click a note to open it in the notes palette. It's fine clears the warning and the hours stay. Don't count takes the note's hours out, and the note before it fills on.", 'tv-aud-warnings');
  if (!ctx.time.workTime) first.append(timeEl('p', 'tv-aud-hint', 'Work time is off, so no note is outside it.'));
  if (warnings.length) {
    const list = timeEl('ul', 'tv-aud-list');
    for (const look of warnings) list.append(auditLookItem(ctx, look, entryOf));
    first.append(list);
  } else if (!loose.length) {
    first.append(timeEl('p', 'tv-aud-none', chosen ? 'Nothing needs a look on this day.' : 'Nothing needs a look in this range.'));
  }
  if (chosen) first.querySelector('.tv-aud-head').append(' ', auditButton('tv-aud-all', 'Show every day', '', () => ctx.goTo('audit', null)));
  root.append(first);

  if (loose.length) {
    const second = auditSection(`Notes about no card · ${loose.length}`, 'Their hours stay in the No card row until you give them a card or leave them out.', 'tv-aud-loose-box');
    const list = timeEl('ul', 'tv-aud-list');
    for (const look of loose) list.append(auditLookItem(ctx, look, entryOf));
    second.append(list);
    root.append(second);
  }

  if (picked) root.append(auditLedger(ctx, picked, ledgerOf(picked)));
  if (done.length) root.append(auditLooked(ctx, done));
  container.append(root);

  // The strip is centred on the pressed day on every draw (it moves nothing but the strip); the page scrolls to the strip
  // only when the day changed, so a save or a poll that redraws the same day leaves the reader where they are.
  const active = root.querySelector('.tv-aud-day.active');
  const strip = root.querySelector('.tv-aud-strip');
  if (active && strip && active.getBoundingClientRect) {
    const a = active.getBoundingClientRect();
    const s = strip.getBoundingClientRect();
    strip.scrollLeft += a.left + a.width / 2 - (s.left + s.width / 2);
  }
  if (active && chosen !== timeAuditUi.shownDay && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'center' });
  timeAuditUi.shownDay = chosen;
}

kanbanTimeParts.register('audit', {
  label: 'Audit',
  render: renderTimeAudit,
  badge: (ctx) => kanbanTimeAudit.timeBadge(kanbanTimeAudit.timeLooks(ctx.days, ctx.linesByDay, ctx.shown)),
});
