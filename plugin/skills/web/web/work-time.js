'use strict';
// The hours a person works, pure: which ranges of a day filling may use (the Time view's work time), read
// from the usual week, the weekdays that differ and the days that were changed, and the rules for
// editing, writing and reading a day's ranges. Minutes are minutes from midnight, a range is
// [from, to], weekdays are 0 = Sunday. The model is the payload of scripts/work-time-store.js:
//   { hours: [{ from, usual, days, own: { weekday: ranges } }], changed: { day: ranges } }
// `hours` is oldest first and an entry holds from the week (Monday to Sunday) that `from` is in until the
// next entry's, the oldest also for every week before it, so a change of the usual hours leaves earlier
// weeks as they were. A day's own change beats its weekday's own hours, which beat the usual hours.
// Same dual-environment pattern as ids.js: loaded as a plain <script> in the browser (one global,
// window.kanbanWorkTime) AND required directly by node --test.

const workTimeModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const days = node ? require('./days') : window.kanbanDays;
  const durations = node ? require('./durations') : window.kanbanDurations;

  const DAY_MIN = 24 * 60;
  const SNAP = 15;
  const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

  const copy = (ranges) => ranges.map((r) => r.slice());
  const isRange = (r) => Array.isArray(r) && r.length === 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]);

  // Whole minutes inside the day, sorted, empty ones dropped, ranges that touch or overlap joined; what is
  // not a range is left out.
  function workTidy(ranges) {
    const out = [];
    const clean = (Array.isArray(ranges) ? ranges : []).filter(isRange)
      .map(([f, t]) => [Math.min(DAY_MIN, Math.max(0, Math.round(f))), Math.min(DAY_MIN, Math.max(0, Math.round(t)))])
      .filter((r) => r[1] > r[0])
      .sort((a, b) => a[0] - b[0]);
    for (const r of clean) {
      const last = out[out.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else out.push(r);
    }
    return out;
  }

  // What is left of `ranges` once every one of `taken` is cut out.
  function minus(ranges, taken) {
    let left = copy(ranges);
    for (const [a, b] of taken) {
      left = left.flatMap(([f, t]) => (b <= f || a >= t ? [[f, t]] : [[f, Math.min(t, a)], [Math.max(f, b), t]].filter((r) => r[1] > r[0])));
    }
    return left;
  }

  // ---------- reading the hours ----------

  const DEFAULT_ENTRY = { from: '', usual: [[9 * 60, 12 * 60], [13 * 60, 17 * 60]], days: [1, 2, 3, 4, 5], own: {} };

  const weekdayOf = (number) => (((number + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  const weekStartOf = (number) => number - ((weekdayOf(number) + 6) % 7);

  // An entry as the model holds it, null for one that does not read (no day to start from, no usual hours).
  function entryOf(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const from = days.parseDay(raw.from);
    const usual = workTidy(raw.usual);
    if (!from || !usual.length) return null;
    const list = Array.isArray(raw.days) ? [...new Set(raw.days.map(Number).filter((d) => WEEKDAYS.includes(d)))] : DEFAULT_ENTRY.days.slice();
    const own = {};
    for (const [key, value] of Object.entries(raw.own && typeof raw.own === 'object' ? raw.own : {})) {
      const weekday = Number(key);
      const ranges = workTidy(value);
      if (WEEKDAYS.includes(weekday) && ranges.length) own[weekday] = ranges;
    }
    return { start: weekStartOf(from.number), days: list, usual, own };
  }

  // The entry that holds for a day (a number of days), the default one when there is none.
  function entryFor(workTime, number) {
    const entries = (workTime && Array.isArray(workTime.hours) ? workTime.hours : []).map(entryOf).filter(Boolean)
      .map((e, i) => ({ e, i })).sort((a, b) => a.e.start - b.e.start || a.i - b.i).map((x) => x.e);
    if (!entries.length) return { ...DEFAULT_ENTRY, start: -Infinity };
    const week = weekStartOf(number);
    let held = entries[0];
    for (const e of entries) if (e.start <= week) held = e;
    return held;
  }

  function usualOn(workTime, day) {
    const d = days.parseDay(day);
    if (!d) return [];
    const entry = entryFor(workTime, d.number);
    const weekday = weekdayOf(d.number);
    if (!entry.days.includes(weekday)) return [];
    return copy(entry.own[weekday] || entry.usual);
  }

  // The ranges of a day without the changes people made to single days.
  const workUsual = (workTime, day) => usualOn(workTime, day);

  // The day's ranges: the change made to that day, else its weekday's own hours, else the usual hours of
  // the entry that holds for its week.
  function workRanges(workTime, day) {
    const changed = workTime && workTime.changed && typeof workTime.changed === 'object' && Object.prototype.hasOwnProperty.call(workTime.changed, day) ? workTime.changed[day] : undefined;
    if (days.parseDay(day) && Array.isArray(changed)) return workTidy(changed);
    return usualOn(workTime, day);
  }

  // ---------- editing a day ----------

  // Moving one line of a day: its end (1) or its start (0) to `to`, on the 15 minutes nearest. A line stops
  // at its neighbours; the two lines of a break may meet (workTidy then joins the two ranges), and a range
  // keeps at least one step. Not tidied, so a drag keeps the indexes of the ranges it holds.
  function workMove(ranges, i, end, to) {
    const next = copy(ranges);
    if (!next[i]) return next;
    const e = end ? 1 : 0;
    const at = Math.round(to / SNAP) * SNAP;
    const low = e ? next[i][0] + SNAP : (i ? next[i - 1][1] : 0);
    const high = e ? (i + 1 < next.length ? next[i + 1][0] : DAY_MIN) : next[i][1] - SNAP;
    next[i][e] = Math.min(high, Math.max(low, at));
    return next;
  }

  // One more range where there is room, inside the limits `from` and `to`: an hour after the last range, else
  // an hour before the first, else a step in the middle of the widest break. A day with none gets 09:00 to
  // 12:00. Null when there is no room.
  function workAdd(ranges, from, to) {
    if (!ranges.length) return [[9 * 60, 12 * 60]];
    const end = ranges[ranges.length - 1][1];
    const start = ranges[0][0];
    if (end + 120 <= to) return [...copy(ranges), [end + 60, end + 120]];
    if (start - 120 >= from) return [[start - 120, start - 60], ...copy(ranges)];
    const gap = ranges.slice(1).map((r, i) => [ranges[i][1], r[0]]).sort((a, b) => b[1] - b[0] - a[1] + a[0])[0];
    if (!gap || gap[1] - gap[0] < 3 * SNAP) return null;
    const at = Math.floor((gap[0] + (gap[1] - gap[0]) / 3) / SNAP) * SNAP;
    return workTidy([...ranges, [at, at + SNAP]]);
  }

  // ---------- the quick form: start, end and lunch ----------

  // A day as the form reads it: { from, to, lunch, lunchFrom, lunchTo }, its first start, its last end and
  // the first break as the lunch.
  function workQuick(ranges) {
    if (!ranges.length) return { from: 9 * 60, to: 17 * 60, lunch: false, lunchFrom: 12 * 60, lunchTo: 13 * 60 };
    const lunch = ranges.length > 1;
    return { from: ranges[0][0], to: ranges[ranges.length - 1][1], lunch, lunchFrom: lunch ? ranges[0][1] : 12 * 60, lunchTo: lunch ? ranges[1][0] : 13 * 60 };
  }

  // The day the form says: from the start to the end, without the lunch.
  function workQuickRanges({ from, to, lunch, lunchFrom, lunchTo }) {
    return workTidy(lunch ? minus([[from, to]], [[lunchFrom, lunchTo]]) : [[from, to]]);
  }

  // ---------- writing and reading ranges ----------

  const hhmm = (min) => durations.hhmm(min);

  // `09:00-12:00, 13:00-17:00`, and `none` for a day with no work time.
  const workText = (ranges) => (ranges.length ? ranges.map(([f, t]) => `${hhmm(f)}-${hhmm(t)}`).join(', ') : 'none');

  // `09:00 to 12:00, 13:00 to 17:00`, for a message.
  const workSay = (ranges) => (ranges.length ? ranges.map(([f, t]) => `${hhmm(f)} to ${hhmm(t)}`).join(', ') : 'no work time');

  // What breaks the rules of a day's ranges, '' for nothing: whole minutes from 00:00 to 24:00, each ending
  // after it starts, in order and not touching. `needsOne`: the usual hours have at least one range.
  function workProblem(ranges, needsOne = false) {
    if (!Array.isArray(ranges)) return 'The hours are a list of ranges.';
    if (needsOne && !ranges.length) return 'There must be at least one range.';
    let last = -1;
    for (const r of ranges) {
      if (!isRange(r) || !Number.isInteger(r[0]) || !Number.isInteger(r[1])) return 'A range is a start and an end in whole minutes.';
      if (r[0] < 0 || r[1] > DAY_MIN) return 'A range lies between 00:00 and 24:00.';
      if (r[1] <= r[0]) return `${hhmm(r[0])} to ${hhmm(r[1])} ends before it starts.`;
      if (r[0] <= last) return `${hhmm(r[0])} is not after the range before it ends: ranges are in order and do not touch.`;
      last = r[1];
    }
    return '';
  }

  const RANGE_TEXT = /^(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})$/;
  const minutesIn = (hh, mm) => (Number(mm) > 59 || Number(hh) > 24 || (Number(hh) === 24 && Number(mm) > 0) ? null : Number(hh) * 60 + Number(mm));

  // Ranges from the text a person types, `none` for no work time; null for text that is not hours or whose
  // ranges break the rules.
  function workParse(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (/^none$/i.test(trimmed)) return [];
    if (!trimmed) return null;
    const ranges = [];
    for (const piece of trimmed.split(',')) {
      const m = RANGE_TEXT.exec(piece.trim());
      if (!m) return null;
      const from = minutesIn(m[1], m[2]);
      const to = minutesIn(m[3], m[4]);
      if (from === null || to === null) return null;
      ranges.push([from, to]);
    }
    return workProblem(ranges) ? null : ranges;
  }

  return { workRanges, workUsual, workTidy, workMove, workAdd, workQuick, workQuickRanges, workText, workParse, workSay, workProblem };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = workTimeModule;
} else {
  window.kanbanWorkTime = workTimeModule;
}
