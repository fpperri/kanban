'use strict';
// The Time view's counting (the notes' durations as hours), pure: one day's notes and the day's work
// ranges in, the lines of the day out, then rows by card and the split by a filter. Minutes are minutes
// from midnight; a range is [from, to]. Summary, Calendar and Audit all draw from timeCountDay, so they
// agree on every number. Same dual-environment pattern as ids.js: loaded as a plain <script> in the
// browser (one global, window.kanbanTimeCount) AND required directly by node --test.

const timeCountModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const durations = node ? require('./durations') : window.kanbanDurations;
  const ids = node ? require('./ids') : window.kanbanIds;

  const DAY_MIN = 24 * 60;
  const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

  const sum = (ranges) => ranges.reduce((n, r) => n + r[1] - r[0], 0);

  // The ranges, sorted, with the ones that touch or overlap joined and the empty ones dropped.
  function joined(ranges) {
    const out = [];
    for (const r of ranges.map((x) => x.slice()).filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0])) {
      const last = out[out.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else out.push(r);
    }
    return out;
  }

  // What is left of `ranges` once every range of `taken` is cut out.
  function minus(ranges, taken) {
    let left = ranges.map((r) => r.slice());
    for (const [a, b] of taken) {
      left = left.flatMap(([f, t]) => (b <= f || a >= t ? [[f, t]] : [[f, Math.min(t, a)], [Math.max(f, b), t]].filter((r) => r[1] > r[0])));
    }
    return left;
  }

  const within = (ranges, from, to) => ranges.map(([f, t]) => [Math.max(f, from), Math.min(t, to)]).filter((r) => r[1] > r[0]);

  // A note's time as minutes from midnight, null for none or one that does not read.
  function startOf(note) {
    const m = TIME_RE.exec(typeof note.at === 'string' ? note.at : '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  // The lines of one day. `notes` are the day's note records; `o`: { ranges, by, marks, fill, mode, now }.
  // `ranges` the day's work ranges, null with work time off; `by` the one handle whose notes count (none:
  // every note counts); `marks` handles whose notes only mark the card (open ended, no duration of their
  // own, but they take part in filling); `fill` 'open' | 'all' (else never); `mode` 'before' | 'both' (else
  // after); `now` minutes for today, else null. One line per note that takes part, in time order, untimed
  // last: { note, start, logged, filled, spans, outside, marksOnly }. Every minute a fill takes goes to
  // one note: forward first (a note grows to the next note), then back (a note grows back to the end of
  // the one before), so the earlier note wins a gap two notes could claim.
  function timeCountDay(notes, o = {}) {
    const marks = Array.isArray(o.marks) ? o.marks : [];
    const fill = o.fill === 'open' || o.fill === 'all' ? o.fill : 'never';
    const mode = o.mode === 'before' || o.mode === 'both' ? o.mode : 'after';
    const ranges = Array.isArray(o.ranges) ? o.ranges : null;
    const limit = Number.isFinite(o.now) ? o.now : DAY_MIN;

    const lines = [];
    for (const note of Array.isArray(notes) ? notes : []) {
      if (note.audit === 'ignored') continue;
      const marksOnly = marks.includes(note.by);
      if (!marksOnly && o.by && note.by !== o.by) continue;
      const start = startOf(note);
      let length = marksOnly || !note.duration ? null : durations.parseDuration(note.duration);
      if (!(length >= 1)) length = null;
      if (start !== null && length !== null) length = Math.min(length, DAY_MIN - start);
      lines.push({ note, start, length, logged: length || 0, filled: 0, spans: [], outside: false, marksOnly });
    }
    lines.sort((a, b) => (a.start === null) - (b.start === null) || (a.start === null ? 0 : a.start - b.start));

    const timed = lines.filter((l) => l.start !== null);
    if (timed.length) {
      const last = Math.max(...timed.map((l) => l.start + (l.length || 0)));
      const open = within(ranges || [[timed[0].start, last]], 0, limit);
      let free = minus(open, timed.filter((l) => l.length).map((l) => [l.start, l.start + l.length]));
      const grows = (l) => fill === 'all' || (fill === 'open' && !l.length);
      const take = (l, from, to) => {
        const got = within(free, from, to);
        l.spans.push(...got);
        free = minus(free, got);
      };
      const endOf = (l) => l.start + (l.length || 0);
      if (fill !== 'never' && mode !== 'before') {
        timed.forEach((l, i) => grows(l) && take(l, endOf(l), i + 1 < timed.length ? timed[i + 1].start : DAY_MIN));
      }
      if (fill !== 'never' && mode !== 'after') {
        timed.forEach((l, i) => grows(l) && take(l, i ? endOf(timed[i - 1]) : 0, l.start));
      }
      for (const l of timed) {
        l.spans = joined(l.spans);
        l.filled = sum(l.spans);
        l.outside = !!ranges && !ranges.some(([f, t]) => l.start >= f && l.start + (l.length || 0) <= t && l.start < t);
      }
    }
    return lines.map(({ note, start, logged, filled, spans, outside, marksOnly }) => ({ note, start, logged, filled, spans, outside, marksOnly }));
  }

  const targetOf = (line) => {
    const raw = line.note && line.note.target;
    if (raw === undefined || raw === null || raw === '') return '';
    const text = String(raw).trim();
    return ids.idKey(text) || text;
  };

  const KIND_ORDER = { card: 0, group: 1, loose: 2 };

  // The Summary's rows from `[{ day, lines }]`: one per target, { target, kind: 'card' | 'group' |
  // 'loose', days: { day: { logged, filled } }, logged, filled }. A target that is no card is a group when
  // `kindOf(target)` says 'group' (the caller knows the board's groups; every target is a card otherwise);
  // the notes about nothing are the loose row, target ''. Cards come first, then groups, then the loose
  // row, each by id.
  function timeRows(daysLines, kindOf) {
    const rows = new Map();
    for (const { day, lines } of Array.isArray(daysLines) ? daysLines : []) {
      for (const line of lines || []) {
        const target = targetOf(line);
        if (!rows.has(target)) {
          const kind = target === '' ? 'loose' : (kindOf && kindOf(target) === 'group' ? 'group' : 'card');
          rows.set(target, { target, kind, days: {}, logged: 0, filled: 0 });
        }
        const row = rows.get(target);
        const cell = row.days[day] || (row.days[day] = { logged: 0, filled: 0 });
        cell.logged += line.logged;
        cell.filled += line.filled;
        row.logged += line.logged;
        row.filled += line.filled;
      }
    }
    return [...rows.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
      || (a.target === b.target ? 0 : ids.parseId(a.target) && ids.parseId(b.target) ? ids.compareIds(a.target, b.target) : (a.target < b.target ? -1 : 1)));
  }

  // The rows split by a filter: `shownIds` the targets of the rows still shown (cards and groups by id, the
  // loose row by ''), null for no filter. { shown, outside: { logged, filled } }, outside the hours of the
  // rows hidden. The count always comes first: hiding a row takes its hours with it and gives them to no one.
  function timeSplit(rows, shownIds) {
    if (shownIds === null || shownIds === undefined) return { shown: rows.slice(), outside: { logged: 0, filled: 0 } };
    const keep = new Set([...shownIds].map((id) => (id === '' ? '' : ids.idKey(id) || String(id))));
    const out = { shown: [], outside: { logged: 0, filled: 0 } };
    for (const row of rows) {
      if (keep.has(row.target)) out.shown.push(row);
      else { out.outside.logged += row.logged; out.outside.filled += row.filled; }
    }
    return out;
  }

  // The lines of the targets a filter leaves (a Set of keys, '' the loose row; null for no filter). The day was
  // counted whole first, so a note that is not shown still stops a fill and keeps its place in `lines`.
  function timeShownLines(lines, shown) {
    const list = Array.isArray(lines) ? lines : [];
    return shown ? list.filter((line) => shown.has(targetOf(line))) : list;
  }

  // A day's counted lines in minutes: what was logged, what was filled, and both together.
  function timeDayTotal(lines) {
    const list = Array.isArray(lines) ? lines : [];
    const logged = list.reduce((n, l) => n + l.logged, 0);
    const filled = list.reduce((n, l) => n + l.filled, 0);
    return { logged, filled, total: logged + filled };
  }

  return { timeCountDay, timeRows, timeSplit, timeShownLines, timeDayTotal };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timeCountModule;
} else {
  window.kanbanTimeCount = timeCountModule;
}
