'use strict';
// The Time view's Audit rules, pure: which notes need a look (one about no card, one outside work time, one that
// filling stretched past 2 hours), which were already looked at (marked fine or not counted), the day's ledger
// with where each number came from in words, and what a save did to the day's total. Same dual-environment
// pattern as ids.js: loaded as a plain <script> in the browser (one global, window.kanbanTimeAudit) AND required
// directly by node --test. The parts that draw it are time-audit-ui.js.

const timeAuditModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const durations = node ? require('./durations') : window.kanbanDurations;
  const ids = node ? require('./ids') : window.kanbanIds;
  const count = node ? require('./time-count') : window.kanbanTimeCount;

  // A note stretched by filling needs a look when its logged and filled time together pass this many minutes.
  const STRETCH_MIN = 120;
  const STRETCH_WHY = `stretched past ${durations.formatDuration(STRETCH_MIN)}`;

  const hhmm = durations.hhmm;
  const hours = (minutes) => durations.formatDuration(Math.max(0, Math.round(minutes)));

  const keyOf = (raw) => (raw === undefined || raw === null || raw === '' ? '' : ids.idKey(String(raw).trim()) || String(raw).trim());
  const targetOf = (note) => keyOf(note && note.target);

  // Why a counted line needs a look, in one order: no card, outside work time, stretched. [] for none. The
  // person's `fine` is not read here: it dismisses the warnings, it does not make them untrue.
  function timeWhy(line) {
    const why = [];
    if (targetOf(line.note) === '') why.push('no card');
    if (line.outside) why.push('outside work time');
    if (line.filled > 0 && line.logged + line.filled > STRETCH_MIN) why.push(STRETCH_WHY);
    return why;
  }

  // The notes that need a look among the lines of the days, in day and time order: [{ day, line, why }]. A note
  // marked fine has had its warnings dismissed and is left out; an ignored note is no line at all. Lines of a
  // target not in `shown` (a Set of keys, null for every target) are left out as their row is.
  function timeLooks(days, linesByDay, shown) {
    const out = [];
    for (const day of days) {
      for (const line of (linesByDay && linesByDay[day]) || []) {
        if (line.note && line.note.audit === 'fine') continue;
        if (shown && !shown.has(targetOf(line.note))) continue;
        const why = timeWhy(line);
        if (why.length) out.push({ day, line, why });
      }
    }
    return out;
  }

  const timeBadge = (looks) => looks.length;
  const timeLoose = (looks) => looks.filter((k) => k.why.includes('no card'));
  const timeWarnings = (looks) => looks.filter((k) => !k.why.includes('no card'));

  const atOrder = (a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || (a.at || '').localeCompare(b.at || '');

  // The notes already looked at, `audit: fine` or `audit: ignored`, in day and time order, untimed last:
  // [{ day, note, audit }]. The same filter as the looks.
  function timeLooked(days, notesByDay, shown) {
    const out = [];
    for (const day of days) {
      const notes = ((notesByDay && notesByDay[day]) || []).filter((n) => (n.audit === 'fine' || n.audit === 'ignored') && (!shown || shown.has(targetOf(n))));
      for (const note of notes.slice().sort(atOrder)) out.push({ day, note, audit: note.audit });
    }
    return out;
  }

  // The day the Audit part draws its ledger for: the one asked for, else the first with a look, else today, else
  // the first with notes, else the first of the range; null for a range of no days. `withNotes` the days that have
  // a note, `looks` timeLooks's answer.
  function timeAuditDay({ days, today, looks, withNotes, focusDay }) {
    if (!days.length) return null;
    if (focusDay && days.includes(focusDay)) return focusDay;
    const looked = days.find((d) => looks.some((k) => k.day === d));
    if (looked) return looked;
    if (days.includes(today)) return today;
    return days.find((d) => withNotes.includes(d)) || days[0];
  }

  // ---------- where a number came from ----------

  const spansText = (spans) => spans.map(([f, t]) => `${hhmm(f)} to ${hhmm(t)}`).join(' and ');

  // What stopped a fill that went on from the note: the next note, the end of the day's work time, now.
  function stoppedBy(end, next, o) {
    if (next !== null && end === next) return `up to the next note at ${hhmm(end)}`;
    if (Number.isFinite(o.now) && end === o.now) return `stopped by now, ${hhmm(end)}`;
    if (Array.isArray(o.ranges) && o.ranges.some((r) => r[1] === end)) return `stopped by the end of work time, ${hhmm(end)}`;
    return `up to ${hhmm(end)}`;
  }

  // What stopped a fill that went back from the note: the end of the note before it, or the day's work time.
  function backTo(start, before, o) {
    if (before !== null && start === before) return `back to the end of the note before it at ${hhmm(start)}`;
    if (Array.isArray(o.ranges) && o.ranges.some((r) => r[0] === start)) return `back to the start of work time at ${hhmm(start)}`;
    return `back to ${hhmm(start)}`;
  }

  // A counted line's number in words. `o`: { fill, ranges, now, next, before }: the board's fill, the day's work
  // ranges and now, and the starts and ends of the notes either side that could have stopped a fill (`next` the
  // start of the next timed note, `before` the end of the one before, null for none).
  function timeSource(line, o = {}) {
    const next = Number.isFinite(o.next) ? o.next : null;
    const before = Number.isFinite(o.before) ? o.before : null;
    const filledWords = () => {
      const start = line.start === null ? 0 : line.start;
      const back = line.spans.filter(([, t]) => t <= start);
      const forward = line.spans.filter((s) => !back.includes(s));
      const parts = [];
      if (forward.length) parts.push(`${spansText(forward)}, ${stoppedBy(forward[forward.length - 1][1], next, o)}`);
      if (back.length) parts.push(`${spansText(back)}, ${backTo(back[0][0], before, o)}`);
      const left = Array.isArray(o.ranges) && line.spans.length > 1 ? ' Time outside work time is left out.' : '';
      return `${parts.join('; ')}.${left}`;
    };
    if (line.marksOnly) return line.filled ? `Marks the card. Filled ${hours(line.filled)}, ${filledWords()}` : 'Marks the card. It has no hours of its own.';
    if (line.logged && line.filled) return `Written duration, ${hours(line.logged)}, and ${hours(line.filled)} filled: ${filledWords()}`;
    if (line.logged) return `Written duration, ${hours(line.logged)}.${line.start === null ? ' It has no time of day, so it takes no part in filling.' : ''}`;
    if (line.filled) return `Filled ${hours(line.filled)}, ${filledWords()}`;
    if (line.start === null) return 'No time of day and no duration, so it counts 0.';
    if (o.fill !== 'open' && o.fill !== 'all') return 'No duration, and Fill is off, so it counts 0.';
    if (line.outside) return 'No duration. It lies outside work time, so nothing was filled and it counts 0.';
    return 'No duration, and no time was left to fill, so it counts 0.';
  }

  // One day's ledger: a line for each note of the day, the counted ones in time order (untimed last) and then the
  // ones that are not counted, each with where its number came from. `notes` the day's note records, `lines`
  // timeCountDay's answer for them, `o` the options it was given ({ ranges, by, marks, fill, mode, now }).
  // [{ note, line, counted, logged, filled, total, words, why, audit }].
  function timeLedger(notes, lines, o = {}) {
    const timed = lines.filter((l) => l.start !== null);
    const entries = lines.map((line) => {
      const at = timed.indexOf(line);
      const next = at >= 0 && at + 1 < timed.length ? timed[at + 1].start : null;
      const before = at > 0 ? timed[at - 1].start + timed[at - 1].logged : null;
      return {
        note: line.note, line, counted: true, logged: line.logged, filled: line.filled, total: line.logged + line.filled,
        words: timeSource(line, { ...o, next, before }), why: timeWhy(line), audit: line.note.audit || null,
      };
    });
    const counted = new Set(lines.map((l) => l.note));
    const left = notes.filter((n) => !counted.has(n)).sort(atOrder).map((note) => ({
      note, line: null, counted: false, logged: 0, filled: 0, total: 0,
      words: note.audit === 'ignored' ? "Not counted: you chose Don't count." : `Not counted: only ${o.by}'s notes count.`,
      why: [], audit: note.audit || null,
    }));
    return entries.concat(left);
  }

  // The hours of a day's counted lines.
  function timeDayTotal(lines) {
    const logged = lines.reduce((n, l) => n + l.logged, 0);
    const filled = lines.reduce((n, l) => n + l.filled, 0);
    return { logged, filled, total: logged + filled };
  }

  // What the day's total was and would be with `note` marked `audit` (`fine`, `ignored` or null for none).
  function timeAfter(notes, note, audit, o) {
    const total = (list) => timeDayTotal(count.timeCountDay(list, o)).total;
    return { before: total(notes), after: total(notes.map((n) => (n === note ? { ...n, audit } : n))) };
  }

  // A save in words: what was done to the note and what it did to the day's total.
  function timeSaid(audit, dayLabel, before, after) {
    const what = audit === 'fine' ? 'Marked as fine.' : audit === 'ignored' ? 'Not counted.' : 'Put back.';
    const total = before === after ? `${dayLabel} stays at ${hours(after)}.` : `${dayLabel} goes from ${hours(before)} to ${hours(after)}.`;
    return `${what} ${total}`;
  }

  return {
    STRETCH_MIN, timeWhy, timeLooks, timeBadge, timeLoose, timeWarnings, timeLooked, timeAuditDay,
    timeSource, timeLedger, timeDayTotal, timeAfter, timeSaid,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timeAuditModule;
} else {
  window.kanbanTimeAudit = timeAuditModule;
}
