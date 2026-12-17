'use strict';
// The Time view's Calendar, the rules apart from the DOM (time-calendar-ui.js draws them): which days show at a
// time and how a page steps, a day's notes laid out as chips and blocks with their filled spans behind them,
// what a drag of a note's edge or of a span's far edge writes, the red lines of a day's work time and what a
// drag or a key does to them, and the words a save says. It reuses the regular Calendar's pure rules
// (notes-calendar.js: the layout in lanes and the edges' limits; hour-scale.js: minutes to pixels; work-time.js:
// where a red line may go) and never its DOM code. Minutes are minutes from midnight, a range is [from, to].
// Same dual-environment pattern as ids.js: loaded as a plain <script> in the browser (one global,
// window.kanbanTimeCalendar) AND required directly by node --test.

const timeCalendarModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const scales = node ? require('./hour-scale') : window;
  const noteRules = node ? require('./notes-calendar') : window;
  const work = node ? require('./work-time') : window.kanbanWorkTime;
  const range = node ? require('./time-range') : window.kanbanTimeRange;
  const colors = node ? require('./status-colors') : window;
  const durations = node ? require('./durations') : window.kanbanDurations;

  const DAY_MIN = 24 * 60;
  const DESK_DAYS = 7;
  const HOUR_PX = 48;
  const STEP = 15;
  const KEY_STEPS = { ArrowUp: -STEP, ArrowLeft: -STEP, ArrowDown: STEP, ArrowRight: STEP };

  const copy = (ranges) => ranges.map((r) => r.slice());
  const sameRanges = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---------- the days showing ----------

  const tcSize = (phone) => (phone ? 1 : DESK_DAYS);

  // The page that starts at `from` and holds up to `size` days of the range: { from, days, size, prev, next }, `prev`
  // and `next` the first index of the page before and after, null where there is none. A page steps by its size.
  function tcWindow(allDays, from, size) {
    const list = Array.isArray(allDays) ? allDays : [];
    const lastPage = Math.floor(Math.max(0, list.length - 1) / size) * size;
    const at = Math.max(0, Math.min(lastPage, Number.isFinite(from) ? Math.floor(from) : 0));
    return {
      from: at, size, days: list.slice(at, at + size),
      prev: at > 0 ? Math.max(0, at - size) : null,
      next: at + size < list.length ? at + size : null,
    };
  }

  // Where a Calendar opens: the page of the day a part was sent to, else the page of today, else the first.
  function tcWindowStart(allDays, today, focusDay, size) {
    const list = Array.isArray(allDays) ? allDays : [];
    const at = [focusDay, today].map((day) => (day ? list.indexOf(day) : -1)).find((i) => i >= 0);
    return at === undefined ? 0 : Math.floor(at / size) * size;
  }

  // ---------- a day's notes ----------

  const tcScale = () => scales.hourScale(Array.from({ length: 24 }, () => HOUR_PX));

  // The timed lines of a day as items of the grid, in the lanes the regular Calendar gives overlapping ones:
  // { line, top, height, lane, lanes, mark }. A note with a length is a block from its time to its end; one
  // with none, and a mark (a note by a handle that only marks the card, whose duration is ignored), is a
  // chip tall.
  function tcLayout(lines, scale) {
    const timed = (Array.isArray(lines) ? lines : []).filter((l) => l.start !== null);
    const byNote = new Map(timed.map((l) => [l.note, l]));
    const ranges = timed.map((l) => ({ note: l.note, startMin: l.start, endMin: l.start + (l.marksOnly ? 0 : l.logged) }));
    return noteRules.noteStripLayout({ slots: [], untimed: [], ranges }, false, scale)
      .map((i) => ({ line: byNote.get(i.note), top: i.top, height: i.height, lane: i.lane, lanes: i.lanes, mark: byNote.get(i.note).marksOnly }));
  }

  const tcUntimed = (lines) => (Array.isArray(lines) ? lines : []).filter((l) => l.start === null);

  // Whether a line has edges to drag: a timed note that is not a mark.
  const tcEdges = (line) => line.start !== null && !line.marksOnly;

  // The minute a dragged edge lands on (the drag's quarter hour, kept inside the rules of the regular Calendar's
  // edges), null for a line with no edges.
  function tcEdgeTarget(line, edge, min) {
    return tcEdges(line) ? noteRules.noteResizeTarget(line.note, edge, min) : null;
  }

  // The fields one PATCH writes for a drag of a note's top ('start') or bottom ('end') edge to `min`, on the
  // regular Calendar's rules (a quarter hour at least, inside the day); null for no change.
  function tcEdgeFields(line, edge, min) {
    if (!tcEdges(line)) return null;
    return noteRules.noteResizeFields(line.note, edge, min);
  }

  // The filled spans of a line, each cut where the note starts so that one is wholly before it or after it:
  // { from, to, side: 'before' | 'after', edge, far, logs }. `far` is the span's edge away from the note, the
  // one a drag makes logged time, `edge` the note's edge that writes ('start' for a span before, 'end' after).
  // A mark's duration is ignored, so its spans cannot be logged by a drag (`logs` false).
  function tcSpans(line) {
    const out = [];
    for (const [from, to] of line.spans || []) {
      const pieces = from < line.start && to > line.start ? [[from, line.start], [line.start, to]] : [[from, to]];
      for (const [a, b] of pieces) {
        const side = b <= line.start ? 'before' : 'after';
        out.push({ from: a, to: b, side, edge: side === 'before' ? 'start' : 'end', far: side === 'before' ? a : b, logs: !line.marksOnly });
      }
    }
    return out;
  }

  // What a drag of a span's far edge to `min` writes: the note takes a written duration that holds the filled time
  // up to there and no more. Time outside work time between two spans is no filled time, so it is not logged by
  // the drag: the duration is what the note logged plus the filled minutes of its spans on that side, up to `min`.
  // The edge's own rules (a quarter hour at least, inside the day) decide whether and where it lands.
  function tcSpanFields(line, span, min) {
    if (!span.logs) return null;
    const fields = tcEdgeFields(line, span.edge, min);
    if (!fields) return null;
    const to = tcEdgeTarget(line, span.edge, min);
    const own = line.note ? durations.parseDuration(line.note.duration || '') || 0 : 0;
    const end = line.start + own;
    if (span.side === 'after' ? to <= end : to >= line.start) return fields;
    const taken = tcSpans(line).filter((s) => s.side === span.side)
      .reduce((n, s) => n + (span.side === 'after' ? Math.max(0, Math.min(s.to, to) - s.from) : Math.max(0, s.to - Math.max(s.from, to))), 0)
      + (span.side === 'after' ? Math.max(0, to - span.to) : Math.max(0, span.from - to));
    const duration = durations.formatDuration(own + taken);
    if (span.side === 'after') return own + taken === own ? null : { duration };
    return { ...fields, duration };
  }

  // A card's colour: one slot of the page's palette (--hash-a to --hash-h), the same every time; none for a note
  // about nothing.
  function tcColorSlot(target) {
    const text = String(target === undefined || target === null ? '' : target).trim().replace(/^#/, '');
    return text ? colors.HASH_SLOTS[colors.statusHash(text) % colors.HASH_SLOTS.length] : null;
  }

  // ---------- the red lines ----------

  const tcDayChanged = (workTime, day) => !!(workTime && workTime.changed && Object.prototype.hasOwnProperty.call(workTime.changed, day));

  // What is left of [0, 24:00] outside the ranges.
  function outside(ranges) {
    const out = [];
    let at = 0;
    for (const [from, to] of ranges) {
      if (from > at) out.push([at, from]);
      at = Math.max(at, to);
    }
    if (at < DAY_MIN) out.push([at, DAY_MIN]);
    return out;
  }

  // What a day draws of its work time: `lines` (one for the start and one for the end of each range, `moved`
  // where the day differs from its usual hours), `ghosts` (the usual hours' lines that a changed day left
  // where they were, drawn dashed) and `off` (the time outside the ranges).
  function tcWorkLines(ranges, usual, changed) {
    const usualEnds = usual.flat();
    const ends = ranges.flat();
    const lines = [];
    ranges.forEach((r, i) => [0, 1].forEach((end) => lines.push({ i, end, min: r[end], moved: !!changed && !usualEnds.includes(r[end]) })));
    return { lines, ghosts: changed ? usualEnds.filter((m) => !ends.includes(m)).map((min) => ({ min })) : [], off: outside(ranges) };
  }

  // Whether a note is drawn over the place a red line is taken by: `reach` pixels on the side outside the work time,
  // below an end line and above a start line, so a note that ends or starts on the line is clear of it. `items` is
  // tcLayout's answer.
  function tcLineCovered(items, l, scale, reach) {
    const y = scale.yOf(l.min);
    const [from, to] = l.end ? [y, y + reach] : [y - reach, y];
    return items.some((i) => i.top < to && i.top + i.height > from);
  }

  // A line of a day dragged to `min`: the ranges as the drag leaves them, not joined yet, so two lunch lines
  // that meet can still be pulled apart.
  const tcLineDrag = (ranges, i, end, min) => work.workMove(ranges, i, end, min);

  // The drop of a drag: the ranges joined, and what to send: those, or null when they are the day's usual hours
  // (a day like its usual is no change at all).
  function tcLineDrop(ranges, usual) {
    const tidy = work.workTidy(ranges);
    return { ranges: tidy, send: sameRanges(tidy, usual) ? null : tidy };
  }

  // An arrow key on a line: the ranges a step of a quarter hour makes, joined; null for any other key or for a
  // line that is where it can go no further.
  function tcLineKey(ranges, i, end, key) {
    if (!Object.prototype.hasOwnProperty.call(KEY_STEPS, key) || !ranges[i]) return null;
    const next = work.workMove(ranges, i, end, ranges[i][end] + KEY_STEPS[key]);
    return sameRanges(next, ranges) ? null : work.workTidy(next);
  }

  // The usual hours of the week a day is in, whichever weekday it is: what a day with none is given.
  function tcUsualHours(workTime, day) {
    const hours = workTime && Array.isArray(workTime.hours) ? workTime.hours : [];
    const everyDay = { hours: hours.map((e) => ({ ...e, days: [0, 1, 2, 3, 4, 5, 6], own: {} })), changed: {} };
    const usual = work.workUsual(everyDay, day);
    return usual.length ? usual : [[9 * 60, 12 * 60], [13 * 60, 17 * 60]];
  }

  // ---------- the words ----------

  const tcSayDay = (day, ranges) => `${range.timeDayLong(day)}: ${work.workSay(ranges)}. This day only.`;
  const tcSayBack = (day, usual) => `${range.timeDayLong(day)} is back to its usual hours: ${work.workSay(usual)}.`;
  const tcSayAdd = (day) => `${range.timeDayLong(day)} has your usual hours. This day only.`;

  // A note saved with `changes` ({ day, at, duration }): its day and its time as they read now.
  function tcSayNote(note, changes) {
    const at = changes.at || note.at;
    const length = durations.parseDuration(changes.duration || note.duration || '') || 0;
    const start = durations.minutesOf(at);
    return `Note saved: ${range.timeDayLong(changes.day || note.day)} ${at}${length ? ` to ${durations.hhmm(start + length)}` : ''}.`;
  }

  return {
    tcSize, tcWindow, tcWindowStart, tcScale, tcLayout, tcUntimed, tcEdges, tcEdgeTarget, tcEdgeFields, tcSpans, tcSpanFields, tcColorSlot,
    tcDayChanged, tcWorkLines, tcLineCovered, tcLineDrag, tcLineDrop, tcLineKey, tcUsualHours, tcSayDay, tcSayBack, tcSayAdd, tcSayNote,
    TC_HOUR_PX: HOUR_PX, TC_STEP: STEP,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timeCalendarModule;
} else {
  window.kanbanTimeCalendar = timeCalendarModule;
}
