'use strict';
// The rules of the gear's hours editor (work-time-ui.js), pure: which week the editor shows and saves from,
// each edit of the usual hours as a rule on one entry, the words a change says, how a typed time reads, and
// the look (Steps or Week strip) a browser keeps. An entry is the part of work-time.yaml's `hours` that one
// week holds: { usual, days, own } in minutes from midnight, weekdays 0 = Sunday, `own` a map from a weekday to
// its ranges. An edit takes an entry and answers a new one with the words of what it did, a refusal with
// its reason, or that nothing changed; it never touches the entry it was given. The ranges themselves are
// moved, added and tidied by work-time.js, which the Time view's Calendar uses for a day.
// Same dual-environment pattern as ids.js: loaded as a plain <script> in the browser (one global,
// window.kanbanWorkTimeEdit) AND required directly by node --test.

const workTimeEditModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const days = node ? require('./days') : window.kanbanDays;
  const work = node ? require('./work-time') : window.kanbanWorkTime;
  const columnState = node ? require('./column-state') : window;

  const DAY_MS = 24 * 60 * 60 * 1000;
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DEFAULT_ENTRY = { usual: [[9 * 60, 12 * 60], [13 * 60, 17 * 60]], days: [1, 2, 3, 4, 5], own: {} };
  // The hours a strip draws, and where a range added or dragged may go.
  const SCALE = [6 * 60, 22 * 60];
  const FIRST_LINE = 'These are the first hours you set, so past weeks use them too.';
  const REPEATS = 'What you set here repeats every week, from this week on.';

  const copy = (ranges) => ranges.map((r) => r.slice());
  const weekdayOf = (number) => (((number + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  const weekNumberOf = (number) => number - ((weekdayOf(number) + 6) % 7);
  const weekNumber = (day) => { const d = days.parseDay(day); return d ? weekNumberOf(d.number) : null; };
  const dayText = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
  const inWeekOrder = (list) => WEEK.filter((d) => list.includes(d));

  // The Monday of the week a day is in; null for text that is no day.
  function hoursMonday(day) {
    const n = weekNumber(day);
    return n === null ? null : dayText(n);
  }

  // ---------- the entry an editor shows ----------

  function tidyEntry(raw) {
    const usual = work.workTidy(raw.usual);
    const list = Array.isArray(raw.days) ? inWeekOrder(raw.days.map(Number)) : DEFAULT_ENTRY.days.slice();
    const own = {};
    for (const [key, value] of Object.entries(raw.own && typeof raw.own === 'object' ? raw.own : {})) {
      const ranges = work.workTidy(value);
      if (list.includes(Number(key)) && ranges.length) own[Number(key)] = ranges;
    }
    return { usual, days: list, own };
  }

  const entriesOf = (workTime) => (workTime && Array.isArray(workTime.hours) ? workTime.hours : [])
    .map((h) => ({ h, week: h && typeof h === 'object' ? weekNumber(h.from) : null }))
    .filter((x) => x.week !== null && work.workTidy(x.h.usual).length)
    .sort((a, b) => a.week - b.week);

  // The entry that holds for the week that starts on `monday`, as a copy: the last that started by then, the
  // oldest for a week before them all, the default week when there is none.
  function hoursHeld(workTime, monday) {
    const week = weekNumber(monday);
    const entries = entriesOf(workTime);
    let held = entries[0] || null;
    for (const x of entries) if (week !== null && x.week <= week) held = x;
    return tidyEntry(held ? held.h : DEFAULT_ENTRY);
  }

  // Whether hours set now are the first: no entry starts in a week before this one, so a save also holds
  // for the weeks behind it.
  function hoursFirst(workTime, monday) {
    const week = weekNumber(monday);
    return !entriesOf(workTime).some((x) => week === null || x.week < week);
  }

  const hoursPastLine = (workTime, monday) => `${REPEATS} ${hoursFirst(workTime, monday) ? FIRST_LINE : 'Past weeks stay as they were.'}`;

  // What a change says: `said` is what it did, then that it repeats, and the first hours ever set say what that
  // means for the weeks behind them.
  const hoursSay = (said, first) => `${said}. Repeats every week.${first ? ` ${FIRST_LINE}` : ''}`;

  // ---------- reading an entry ----------

  const hoursLabel = (key) => (key === 'usual' ? 'Usual hours' : `Every ${LONG[Number(key)]}`);

  // The ranges of `key` ('usual' or a weekday): a weekday's own, else the usual hours, none while it is off.
  function hoursRanges(entry, key) {
    if (key === 'usual') return copy(entry.usual);
    const weekday = Number(key);
    if (!entry.days.includes(weekday)) return [];
    return copy(entry.own[weekday] || entry.usual);
  }

  const hoursDaysWords = (list) => {
    const set = inWeekOrder(list);
    if (set.join() === '1,2,3,4,5') return 'Monday to Friday';
    return set.length ? set.map((d) => SHORT[d]).join(', ') : 'no days';
  };

  // The body of the save: the hours from the Monday on.
  function hoursBody(monday, entry) {
    const list = inWeekOrder(entry.days);
    const own = {};
    for (const weekday of list) if (entry.own[weekday]) own[weekday] = copy(entry.own[weekday]);
    return { from: monday, usual: copy(entry.usual), days: list, own };
  }

  // ---------- editing an entry ----------

  const LUNCH_PROBLEM = 'Lunch sits inside your hours, and each end is after its start.';
  const NO_ROOM = 'There is no room for another range.';

  function put(entry, key, ranges) {
    if (key === 'usual') entry.usual = ranges;
    else entry.own[Number(key)] = ranges;
  }

  // Every edit is { do, ... } on an entry:
  //   quick { set: { from, to, lunch, lunchFrom, lunchTo } }  the start, the end and the lunch of the usual hours
  //   day { weekday, on }                                      a weekday worked, or not
  //   time { key, i, end, to }                                 a typed time for one end of one range
  //   move { key, i, end, to | by }                            a drag or an arrow key: the nearest quarter hour, `by` minutes from where the end is
  //   add { key }                                              one more range
  //   drop { key, i }                                          one range less
  //   back { weekday }                                         a weekday follows the usual hours again
  // `key` is 'usual' or a weekday. Answers { entry, said }, { problem } or { same: true }.
  function hoursApply(entry, op) {
    const next = tidyEntry(entry);
    const before = JSON.stringify(next);
    const done = (said) => (JSON.stringify(tidyEntry(next)) === before ? { same: true } : { entry: tidyEntry(next), said });
    const key = op.key;
    const ranges = key === undefined ? [] : hoursRanges(next, key);
    const says = (list) => `${hoursLabel(key)}: ${work.workSay(list)}`;

    if (op.do === 'quick') {
      const q = { ...work.workQuick(next.usual), ...op.set };
      const ok = q.lunch ? q.from < q.lunchFrom && q.lunchFrom < q.lunchTo && q.lunchTo < q.to : q.from < q.to;
      if (!ok) return { problem: q.lunch ? LUNCH_PROBLEM : 'The end is after the start.' };
      next.usual = work.workQuickRanges(q);
      return done(`Usual hours: ${work.workSay(next.usual)}`);
    }

    if (op.do === 'day') {
      const on = !!op.on;
      const list = next.days.filter((d) => d !== op.weekday);
      if (on) list.push(op.weekday);
      next.days = inWeekOrder(list);
      if (!on) delete next.own[op.weekday];
      return done(`Days you work: ${hoursDaysWords(next.days)}`);
    }

    if (op.do === 'back') {
      delete next.own[op.weekday];
      return done(`${hoursLabel(op.weekday)}: back to usual hours, ${work.workSay(next.usual)}`);
    }

    if (op.do === 'time') {
      if (!ranges[op.i]) return { same: true };
      ranges[op.i][op.end] = op.to;
      const problem = work.workProblem(ranges, key === 'usual');
      if (problem) return { problem };
      put(next, key, ranges);
      return done(says(ranges));
    }

    if (op.do === 'move') {
      if (!ranges[op.i]) return { same: true };
      const to = op.by === undefined ? op.to : ranges[op.i][op.end] + op.by;
      const moved = work.workTidy(work.workMove(ranges, op.i, op.end, to));
      put(next, key, moved);
      return done(says(moved));
    }

    if (op.do === 'add') {
      if (key !== 'usual' && !next.days.includes(Number(key))) {
        const added = work.workAdd([], SCALE[0], SCALE[1]);
        next.days = inWeekOrder([...next.days, Number(key)]);
        put(next, key, added);
        return done(says(added));
      }
      const added = work.workAdd(ranges, SCALE[0], SCALE[1]);
      if (!added) return { problem: NO_ROOM };
      put(next, key, added);
      return done(says(added));
    }

    if (op.do === 'drop') {
      if (!ranges[op.i]) return { same: true };
      const left = ranges.filter((_, i) => i !== op.i);
      if (left.length) {
        put(next, key, left);
        return done(says(left));
      }
      if (key === 'usual') return { problem: 'The usual hours need one range. To stop using them, switch Work time off.' };
      next.days = next.days.filter((d) => d !== Number(key));
      delete next.own[Number(key)];
      return done(says([]));
    }

    return { same: true };
  }

  // ---------- typed times and a place on the strip ----------

  // Minutes from midnight for what a person types: 9:30, 09:30, 930, 9.30, 9h30, a bare hour; 24:00 is the end of
  // the day. Null for anything else.
  function hoursParseTime(text) {
    if (typeof text !== 'string') return null;
    const t = text.trim();
    let hh;
    let mm = 0;
    let m;
    if ((m = /^(\d{1,2})[:.h](\d{2})$/.exec(t))) { hh = Number(m[1]); mm = Number(m[2]); }
    else if ((m = /^(\d{1,2})$/.exec(t))) hh = Number(m[1]);
    else if ((m = /^(\d{1,2})(\d{2})$/.exec(t))) { hh = Number(m[1]); mm = Number(m[2]); }
    else return null;
    if (mm > 59 || hh > 24 || (hh === 24 && mm > 0)) return null;
    return hh * 60 + mm;
  }

  // The minute under a place `fraction` of the way along a strip that shows `from` to `to`, kept inside it.
  const hoursAtX = (fraction, from, to) => Math.round(from + Math.min(1, Math.max(0, fraction)) * (to - from));

  // ---------- the look a browser keeps ----------

  const LOOKS = ['steps', 'strip'];
  const LOOK_FEATURE = 'work-time.look';

  const hoursLookLoad = (storage, projectName) => {
    const raw = columnState.boardPrefLoad(storage, projectName, LOOK_FEATURE);
    return LOOKS.includes(raw) ? raw : 'strip';
  };

  const hoursLookSave = (storage, projectName, look) => {
    columnState.boardPrefSave(storage, projectName, LOOK_FEATURE, look === 'steps' ? 'steps' : null);
  };

  return {
    HOURS_WEEK: WEEK, HOURS_SCALE: SCALE, HOURS_SHORT: SHORT, HOURS_LONG: LONG,
    hoursMonday, hoursHeld, hoursFirst, hoursPastLine, hoursSay, hoursLabel, hoursRanges, hoursDaysWords, hoursBody,
    hoursApply, hoursParseTime, hoursAtX, hoursLookLoad, hoursLookSave,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = workTimeEditModule;
} else {
  window.kanbanWorkTimeEdit = workTimeEditModule;
}
