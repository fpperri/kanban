'use strict';
// The Time view's date range, pure: a week, an iteration or two typed days, as { kind, from, to, id }
// (the first and last day, both inside it; `id` the iteration's group id), the days in it, how it steps,
// what it opens on, and how it reads. Weeks run Monday to Sunday, as the Calendar's do. The kind and the
// part a person last had open are kept per board in the browser (the range itself is not: it opens on
// the iteration that holds today, else this week). Same dual-environment pattern as ids.js: loaded as a
// plain <script> in the browser (one global, window.kanbanTimeRange) AND required directly by node --test.

const timeRangeModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const days = node ? require('./days') : window.kanbanDays;
  const columnState = node ? require('./column-state') : window;

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_DAYS = 366;
  const KINDS = ['week', 'iteration', 'dates'];
  const PARTS = ['summary', 'calendar', 'audit'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const numberOf = (day) => { const d = days.parseDay(day); return d ? d.number : null; };
  const dayOf = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
  const weekdayOf = (number) => (((number + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday, 0 = Sunday

  // The week (Monday to Sunday) a day is in; null for text that is no day.
  function timeWeekOf(day) {
    const n = numberOf(day);
    if (n === null) return null;
    const from = n - ((weekdayOf(n) + 6) % 7);
    return { kind: 'week', from: dayOf(from), to: dayOf(from + 6) };
  }

  // The range an iteration spans, null for one without both its dates or whose end comes before its start.
  function timeIterationRange(group) {
    const from = group ? numberOf(group.start_date) : null;
    const to = group ? numberOf(group.end_date) : null;
    if (from === null || to === null || to < from || to - from + 1 > MAX_DAYS) return null;
    return { kind: 'iteration', from: group.start_date, to: group.end_date, id: group.id };
  }

  // The range of two typed days, null when either is no day, the end comes before the start or it is longer
  // than a year.
  function timeDatesRange(from, to) {
    const a = numberOf(from);
    const b = numberOf(to);
    if (a === null || b === null || b < a || b - a + 1 > MAX_DAYS) return null;
    return { kind: 'dates', from, to };
  }

  // Every day of a range, oldest first; none for a range that does not read.
  function timeRangeDays(range) {
    const a = range ? numberOf(range.from) : null;
    const b = range ? numberOf(range.to) : null;
    if (a === null || b === null || b < a || b - a + 1 > MAX_DAYS) return [];
    const out = [];
    for (let n = a; n <= b; n += 1) out.push(dayOf(n));
    return out;
  }

  // The dated iterations (both days, in order), oldest start first, as ranges.
  function datedIterations(groups) {
    return (Array.isArray(groups) ? groups : []).map(timeIterationRange).filter(Boolean)
      .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || String(a.id).localeCompare(String(b.id)));
  }

  // The iteration range that holds a day: the one that started last of those that do (the newest start, as
  // the header's dropdown opens on), null when none does.
  function runningIteration(groups, day) {
    const held = datedIterations(groups).filter((r) => r.from <= day && day <= r.to);
    return held.length ? held[held.length - 1] : null;
  }

  // Whether the board has an iteration the Iteration range can show.
  const timeHasIterations = (groups) => datedIterations(groups).length > 0;

  // The range of the iteration with this id, null for none or for one that spans no days.
  const timeRangeOfIteration = (id, groups) => (id ? datedIterations(groups).find((r) => r.id === id) || null : null);

  // What the view opens on for a kind a browser kept (or none): an iteration kind, or no kind, opens on the
  // iteration the header has picked (`picked`, its id), else on the one that holds `today`, else on this week;
  // Week on this week; Dates on this week's two days.
  function timeRangeStart(kind, today, groups, picked) {
    const week = timeWeekOf(today);
    if (kind === 'week') return week;
    if (kind === 'dates') return week && { ...week, kind: 'dates' };
    return timeRangeOfIteration(picked, groups) || runningIteration(groups, today) || week;
  }

  // The range after an iteration is picked in the header, so the days showing are the picked cards' days. The
  // kind stays: an Iteration range becomes that iteration, and a Week or Dates range with no day of it moves to
  // its first week or its two days. A pick of All cards, or of an iteration that spans no days, moves nothing.
  function timeRangeFollow(range, picked, groups) {
    const to = timeRangeOfIteration(picked, groups);
    if (!range || !to) return range;
    if (range.kind === 'iteration') return to;
    if (range.from <= to.to && to.from <= range.to) return range;
    return range.kind === 'week' ? timeWeekOf(to.from) : { kind: 'dates', from: to.from, to: to.to };
  }

  // The range a press of a kind button gives, from the range showing now: Week the week of today when it is
  // in the range, else of its first day; Iteration the one the header has picked, else the one that holds that
  // day, else the one that holds today, else the newest (null when the board has none); Dates the range as two days.
  function timeRangeOfKind(kind, current, today, groups, picked) {
    const anchor = current && current.from <= today && today <= current.to ? today : (current ? current.from : today);
    if (kind === 'week') return timeWeekOf(anchor);
    if (kind === 'dates') return current ? { kind: 'dates', from: current.from, to: current.to } : timeStartDates(today);
    if (kind === 'iteration') {
      const list = datedIterations(groups);
      return timeRangeOfIteration(picked, groups) || runningIteration(groups, anchor) || runningIteration(groups, today) || list[list.length - 1] || null;
    }
    return null;
  }

  const timeStartDates = (today) => { const w = timeWeekOf(today); return w && { ...w, kind: 'dates' }; };

  const shift = (range, by) => {
    const a = numberOf(range.from);
    const b = numberOf(range.to);
    return { ...range, from: dayOf(a + by), to: dayOf(b + by) };
  };

  // One step back (-1) or forward (1): a week by a week, an iteration to the one before or after it (the same
  // range when there is none), typed days by as many days as they span.
  function timeRangeStep(range, dir, groups) {
    if (!range || (dir !== -1 && dir !== 1)) return range;
    if (range.kind === 'iteration') {
      const list = datedIterations(groups);
      const at = list.findIndex((r) => r.id === range.id);
      if (at === -1) return range;
      return list[at + dir] || range;
    }
    const length = numberOf(range.to) - numberOf(range.from) + 1;
    return shift(range, dir * (range.kind === 'week' ? 7 : length));
  }

  // The range Today gives: this week; the iteration that holds today (else this week); typed days starting
  // today with the same length.
  function timeRangeToday(range, today, groups) {
    if (range && range.kind === 'iteration') return runningIteration(groups, today) || timeWeekOf(today);
    if (range && range.kind === 'dates') {
      const length = numberOf(range.to) - numberOf(range.from);
      return { kind: 'dates', from: today, to: dayOf(numberOf(today) + length) };
    }
    return timeWeekOf(today);
  }

  // `Mon`, `14`: a column head's two lines, and `Mon 14 Dec 2026` for its title.
  function timeDayParts(day) {
    const n = numberOf(day);
    if (n === null) return { weekday: '', date: day };
    return { weekday: WEEKDAYS[weekdayOf(n)], date: String(days.parseDay(day).day) };
  }

  function timeDayLong(day, withYear) {
    const d = days.parseDay(day);
    if (!d) return String(day);
    return `${WEEKDAYS[weekdayOf(d.number)]} ${d.day} ${MONTHS[d.month - 1]}${withYear ? ` ${d.year}` : ''}`;
  }

  // `Mon 14 Dec to Sun 20 Dec 2026`; an iteration puts its name in front (`#I2 zephyr-2 · ...`).
  function timeRangeLabel(range, groups) {
    if (!range) return '';
    const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
    const span = `${timeDayLong(range.from, !sameYear)} to ${timeDayLong(range.to, true)}`;
    if (range.kind !== 'iteration') return span;
    const group = (Array.isArray(groups) ? groups : []).find((g) => g.id === range.id);
    const name = group ? (group.name ? `#${group.id} ${group.name}` : `#${group.id}`) : `#${range.id}`;
    return `${name} · ${span}`;
  }

  // ---------- what a browser keeps ----------

  const FEATURE = 'time.view';

  // { part, kind } kept for a board, each null when none is kept or it is not one of the choices.
  function timePrefsLoad(storage, projectName) {
    const raw = columnState.boardPrefLoad(storage, projectName, FEATURE);
    let saved = null;
    try { saved = raw ? JSON.parse(raw) : null; } catch (e) { saved = null; }
    const own = saved && typeof saved === 'object' ? saved : {};
    return { part: PARTS.includes(own.part) ? own.part : null, kind: KINDS.includes(own.kind) ? own.kind : null };
  }

  function timePrefsSave(storage, projectName, prefs) {
    const part = prefs && PARTS.includes(prefs.part) ? prefs.part : null;
    const kind = prefs && KINDS.includes(prefs.kind) ? prefs.kind : null;
    columnState.boardPrefSave(storage, projectName, FEATURE, part || kind ? JSON.stringify({ part, kind }) : null);
  }

  return {
    TIME_PARTS: PARTS, TIME_RANGE_KINDS: KINDS, TIME_RANGE_MAX_DAYS: MAX_DAYS,
    timeWeekOf, timeIterationRange, timeDatesRange, timeRangeDays, timeHasIterations, timeRangeStart, timeRangeFollow, timeRangeOfKind,
    timeRangeStep, timeRangeToday, timeDayParts, timeDayLong, timeRangeLabel, timePrefsLoad, timePrefsSave,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timeRangeModule;
} else {
  window.kanbanTimeRange = timeRangeModule;
}
