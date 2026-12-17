'use strict';
// The seam between the Time view and its parts. The view (time-view.js) owns the header button, the range
// control, the filter, the warning and the part switch; a part (Summary, Calendar, Audit) is drawn into a
// container the view gives it and reads one context, so the three agree on every number and none needs a
// change to app.js. Pure, no DOM:
//   - the registry, window.kanbanTimeParts.register(key, { label, render(container, ctx), badge(ctx) }), keys
//     summary, calendar and audit, listed in that order; a part that is not registered has no button;
//   - buildTimeContext(input), the context a part reads: the days, the counted lines, the rows and the split by
//     the filter, the work ranges, and the three saves;
//   - makeTimeSaves(deps), the three saves (a note, one work day, the usual hours) that send the request, take
//     the answer in, redraw and say what happened with an Undo that sends the opposite request.
// Same dual-environment pattern as ids.js: loaded as a plain <script> in the browser (the module is
// window.kanbanTimeParts) AND required directly by node --test.

const timePartsModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const count = node ? require('./time-count') : window.kanbanTimeCount;
  const work = node ? require('./work-time') : window.kanbanWorkTime;
  const dayLib = node ? require('./days') : window.kanbanDays;

  const ORDER = ['summary', 'calendar', 'audit'];

  function makeTimeParts() {
    const parts = new Map();
    return {
      register(key, part) {
        if (!ORDER.includes(key)) throw new TypeError(`A Time view part is one of ${ORDER.join(', ')}, not ${key}.`);
        if (!part || typeof part.label !== 'string' || typeof part.render !== 'function') throw new TypeError(`The ${key} part needs a label and a render(container, ctx).`);
        if (part.badge !== undefined && typeof part.badge !== 'function') throw new TypeError(`The ${key} part's badge is a function of the context.`);
        parts.set(key, { key, label: part.label, render: part.render, badge: part.badge || null });
      },
      get: (key) => parts.get(key) || null,
      list: () => ORDER.filter((key) => parts.has(key)).map((key) => parts.get(key)),
    };
  }

  // ---------- the context ----------

  // What a part reads. `input`: { days, today, nowMin (minutes into today), time (settings.time), workTime (the
  // payload's), notes (every note record), kindOf(target), shown (the Set of targets a filter leaves, null for
  // none), focusDay, goTo, redraw, save }. A line is counted by the board's own settings; today fills only up to
  // now; `rangesOf` is null while work time is off (the raw switch and time tracking both on, as the payload's
  // `time.workTime` and `time.on` say).
  function buildTimeContext(input) {
    const days = Array.isArray(input.days) ? input.days : [];
    const time = input.time || { on: false, by: '', marks: [], fill: 'never', mode: 'after', workTime: false };
    const workOn = !!time.on && time.workTime === true;
    const rangesOf = (day) => (workOn ? work.workRanges(input.workTime, day) : null);
    const usualOf = (day) => (workOn ? work.workUsual(input.workTime, day) : null);
    const notesByDay = {};
    for (const day of days) notesByDay[day] = [];
    for (const note of Array.isArray(input.notes) ? input.notes : []) if (notesByDay[note.day]) notesByDay[note.day].push(note);
    const linesByDay = {};
    for (const day of days) {
      linesByDay[day] = count.timeCountDay(notesByDay[day], {
        ranges: rangesOf(day), by: time.by, marks: time.marks, fill: time.fill, mode: time.mode,
        now: day === input.today && Number.isFinite(input.nowMin) ? input.nowMin : null,
      });
    }
    const rows = count.timeRows(days.map((day) => ({ day, lines: linesByDay[day] })), input.kindOf);
    return {
      days, today: input.today, now: Number.isFinite(input.nowMin) ? input.nowMin : null, time, workTime: input.workTime || null,
      linesByDay, notesByDay, rows, split: count.timeSplit(rows, input.shown || null), shown: input.shown || null,
      shownLinesOf: (day) => count.timeShownLines(linesByDay[day], input.shown || null),
      rangesOf, usualOf, goTo: input.goTo, focusDay: input.focusDay || null, redraw: input.redraw, save: input.save,
    };
  }

  // ---------- the saves ----------

  // What undoes an edit of a note: the values it had for every key the edit changed, and its audit put back when
  // the edit would have taken `fine` away (a change of its time, duration or day does).
  function noteBefore(note, changes) {
    const before = {};
    for (const key of Object.keys(changes)) before[key] = note[key] === undefined ? null : note[key];
    const dropsFine = note.audit === 'fine' && !('audit' in changes) && ['at', 'duration', 'day'].some((key) => key in changes);
    if (dropsFine) before.audit = 'fine';
    return before;
  }

  // The week (the number of its Monday) a day text is in, null for text that is no day: an entry holds from its
  // week, so two entries are the same week whatever day of it each was written from.
  function weekOf(text) {
    const d = dayLib.parseDay(text);
    return d ? d.number - ((((d.number + 4) % 7) + 7) % 7 + 6) % 7 : null;
  }

  // The body that gives an entry of the hours as it was: the entry of the same week when there is one (found by
  // week, as the store holds it, not by the text of its day), else the entry before it written under the new week
  // (the server drops an entry equal to the one before it), else the default week. A weekday's own hours for a day
  // the entry does not work are left out: they count for nothing and the server refuses them.
  function hoursBefore(workTime, entry) {
    const hours = workTime && Array.isArray(workTime.hours) ? workTime.hours : [];
    const week = weekOf(entry.from);
    const weeks = hours.map((h) => weekOf(h.from));
    const same = hours.filter((h, i) => weeks[i] === week).pop();
    const earlier = hours.filter((h, i) => weeks[i] !== null && week !== null && weeks[i] < week).pop();
    const held = same || earlier || { usual: [[9 * 60, 12 * 60], [13 * 60, 17 * 60]], days: [1, 2, 3, 4, 5], own: {} };
    const own = {};
    for (const [weekday, ranges] of Object.entries(held.own || {})) if (held.days.includes(Number(weekday))) own[weekday] = ranges;
    return { from: entry.from, usual: held.usual, days: held.days, own };
  }

  // The three saves. `deps`: api(method, path, body) answering the parsed reply, reload() reading the board again,
  // noteRef(note), workTime() (the hours the page holds now, with their version), take(workTime) (put the answer in
  // the page and redraw), say(message, undo) (the page's toast; `undo` null for none), fail(message). Each
  // answers true once saved. A refusal says its reason in words and reads the board again, so what is on the
  // screen is what is on disk. inTurn(run), when given, runs an Undo of the hours after the changes made before it
  // and ahead of the ones made after, so each starts from the hours the last one left.
  function makeTimeSaves(deps) {
    const inTurn = deps.inTurn || ((run) => run());
    const refused = async (e) => {
      deps.fail(e && e.message ? e.message : 'That was not saved.');
      await deps.reload();
      return false;
    };

    async function patchNote(note, body) {
      const answer = await deps.api('PATCH', '/api/notes', { ref: deps.noteRef(note), ...body });
      await deps.reload();
      return answer && answer.note ? answer.note : { ...note, ...body };
    }

    async function sendWork(body) {
      const answer = await deps.api('POST', '/api/work-time', { ...body, version: deps.workTime() ? deps.workTime().version : undefined });
      if (answer && answer.workTime) deps.take(answer.workTime);
      return answer && answer.workTime ? answer.workTime : null;
    }

    function undoable(run, message, turn = (f) => f()) {
      deps.say(message, () => turn(async () => {
        try {
          await run();
          deps.say('Undone.', null);
        } catch (e) {
          await refused(e);
        }
      }));
    }

    return {
      // A note's fields changed ({ at, duration, day, note, audit }): `message` says what was done.
      async note(note, changes, message) {
        const before = noteBefore(note, changes);
        let saved;
        try { saved = await patchNote(note, changes); } catch (e) { return refused(e); }
        undoable(() => patchNote(saved, before), message);
        return true;
      },

      // One day's hours, `ranges` null to put its weekday's hours back, [] for no work time that day.
      async workDay(day, ranges, message) {
        const held = deps.workTime();
        const previous = held && held.changed && Object.prototype.hasOwnProperty.call(held.changed, day) ? held.changed[day] : null;
        try { await sendWork({ day, ranges }); } catch (e) { return refused(e); }
        undoable(() => sendWork({ day, ranges: previous }), message, inTurn);
        return true;
      },

      // The usual hours from the week of entry.from on: { from, usual, days, own }.
      async workHours(entry, message) {
        const body = { from: entry.from, usual: entry.usual, days: entry.days, own: entry.own || {} };
        const back = hoursBefore(deps.workTime(), entry);
        try { await sendWork(body); } catch (e) { return refused(e); }
        undoable(() => sendWork(back), message, inTurn);
        return true;
      },
    };
  }

  const registry = makeTimeParts();
  return { TIME_PART_ORDER: ORDER, makeTimeParts, buildTimeContext, makeTimeSaves, ...registry };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timePartsModule;
} else {
  window.kanbanTimeParts = timePartsModule;
}
