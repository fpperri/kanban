'use strict';
// What the Time view's Summary shows, pure: which rows a filter leaves, the totals of the rows left per day
// and for the range, the cell's words and the table as Markdown. The count comes
// first and the filter after it (time-count.js): hiding a row takes its hours with it and hands them to no
// one, and the hours that go are said as the hours outside the selection. Same dual-environment pattern as
// ids.js: loaded as a plain <script> in the browser (one global, window.kanbanTimeModel) AND required
// directly by node --test.

const timeModelModule = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const durations = node ? require('./durations') : window.kanbanDurations;
  const ids = node ? require('./ids') : window.kanbanIds;
  const range = node ? require('./time-range') : window.kanbanTimeRange;

  const keyOf = (id) => (id === '' || id === null || id === undefined ? '' : ids.idKey(id) || String(id));

  // The hours as the board writes a length: 0m, 45m, 1h, 1h30m.
  const timeHours = (minutes) => durations.formatDuration(Math.max(0, Math.round(minutes)));

  // The targets of the rows a filter leaves in the selection, as a Set of keys, null when nothing filters.
  // `f.cardIds` the cards the status pills, the iteration and the search box leave (null: no card is cut),
  // `f.searchIds` the cards the box alone leaves while it narrows (null: it does not narrow), `f.cardsOf(target)`
  // the card ids a group lists. A card row stays when its card is left; a group row stays under the pills and
  // the iteration and goes under a narrowing search that leaves none of its cards; the loose row stays under
  // the pills and the iteration and goes under a narrowing search, which matches no note about nothing.
  function timeShownTargets(rows, f = {}) {
    const cardIds = f.cardIds ? new Set([...f.cardIds].map(keyOf)) : null;
    const searchIds = f.searchIds ? new Set([...f.searchIds].map(keyOf)) : null;
    if (!cardIds && !searchIds) return null;
    const shown = new Set();
    for (const row of Array.isArray(rows) ? rows : []) {
      let keep;
      if (row.kind === 'loose') keep = !searchIds;
      else if (row.kind === 'group') keep = !searchIds || [...(f.cardsOf ? f.cardsOf(row.target) || [] : [])].some((id) => searchIds.has(keyOf(id)));
      else keep = !cardIds || cardIds.has(row.target);
      if (keep) shown.add(row.target);
    }
    return shown;
  }

  // What one filter reads as: the same text for the same filter, so a person's `Got it` holds until it
  // changes. `parts` is whatever the filter is made of (the pills' set, the search text that narrows, the
  // iteration picked).
  const timeFilterSignature = (parts) => JSON.stringify(parts === undefined ? null : parts);

  // The warning over the totals while a filter hides hours. `iteration` is the header's picked iteration in words
  // when it hides some of them ('' when it hides none), `others` whether the pills or the box hide some too.
  function timeWarnText(hours, iteration, others) {
    if (!iteration) return `A filter is on, so these totals are a part of the whole: ${hours} is outside the selection.`;
    return `Only the cards of ${iteration} are shown${others ? ', and another filter is on too' : ''}: ${hours} is outside the selection.`;
  }

  const sum = (cells) => cells.reduce((n, c) => ({ logged: n.logged + c.logged, filled: n.filled + c.filled }), { logged: 0, filled: 0 });

  // The rows a summary draws and its totals: `split` is timeSplit's answer ({ shown, outside }), `days` the
  // range's days. { rows, dayTotals: { day: { logged, filled } }, total, outside, filtered }: totals count the
  // rows shown only, `outside` the hours the filter took away, `filtered` true when any hour is out.
  function timeSummary(days, split) {
    const rows = split.shown;
    const dayTotals = {};
    for (const day of days) dayTotals[day] = sum(rows.map((row) => row.days[day] || { logged: 0, filled: 0 }));
    const total = sum(rows);
    const outside = { logged: split.outside.logged, filled: split.outside.filled };
    return { days, rows, dayTotals, total, outside, filtered: outside.logged + outside.filled > 0 };
  }

  // What a built page (the Board artifact, the downloaded file) says when it was built without part of the board:
  // '' for a page that holds the whole board. `built` is { query, archiveHeld: { carried, total } | null } as the
  // build recorded it; the hours of the cards it left out are not in the page, so no total can show them.
  function timeBuiltWords(built) {
    const query = built && typeof built.query === 'string' ? built.query.trim() : '';
    const held = built && built.archiveHeld ? built.archiveHeld : null;
    const parts = [];
    if (query) parts.push(`only the cards that match "${query}"`);
    if (held) parts.push(held.carried === 0 ? 'no archived cards' : `${held.carried} of ${held.total} archived cards`);
    return parts.length ? `This page was built without part of the board (${parts.join('; ')}), so these hours count only the notes it carries.` : '';
  }

  // `1h30m`, `45m filled`, `1h30m + 45m filled`, '' for no hours: a cell in words, logged time and filled time apart.
  function timeCellText(cell) {
    if (!cell || (!cell.logged && !cell.filled)) return '';
    const logged = cell.logged ? timeHours(cell.logged) : '';
    const filled = cell.filled ? `${timeHours(cell.filled)} filled` : '';
    return logged && filled ? `${logged} + ${filled}` : logged || filled;
  }

  // One look in words (time-audit.js timeLooks): `Wed 16 Dec 03:45 · #9 Replace the flaky vendor sdk · outside work time`; a note with no card
  // shows its first words where the reason would be, as the reason is plain from its row.
  // `targetLabel(target)` names the card or group, '' for the loose notes.
  function timeLookText(look, targetLabel) {
    const note = look.line.note || {};
    const target = note.target === undefined || note.target === null || note.target === '' ? '' : keyOf(String(note.target).trim());
    const reasons = look.why.filter((w) => !(target === '' && w === 'no card'));
    const words = String(note.note || '').trim().split(/\s+/).filter(Boolean);
    const excerpt = words.length ? `"${words.slice(0, 6).join(' ')}${words.length > 6 ? '…' : ''}"` : '';
    const label = target === '' ? 'no card' : (targetLabel ? targetLabel(target) : `#${target}`);
    return [`${range.timeDayLong(look.day)} ${note.at || 'untimed'}`, label, [...reasons, ...(target === '' ? [excerpt] : [])].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  }

  // A cell shows its text as written: a tag is shown, not run, and a written entity stays as typed.
  const plain = (text) => String(text).replace(/&(?=#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, ' ');
  const cell = (text) => plain(text).replace(/\|/g, '\\|');

  // The Summary as Markdown to paste into a report. `o`: { title, dayLabel(day) (a column head), labelOf(row) (a
  // row's name), looks (timeLooks's answer), lookLabel(look) (one look in words), cardCounts }. The table has
  // a column per day and the Total; filled time reads `45m filled` beside the logged time; the last row is
  // the totals of the rows shown. A filter that took hours away says so under the table, with the hours, and
  // the notes that need a look are listed after it.
  function timeMarkdown(summary, o = {}) {
    const heads = ['Card', ...summary.days.map((d) => (o.dayLabel ? o.dayLabel(d) : d)), 'Total'];
    const lines = [];
    if (o.title) lines.push(`## ${plain(o.title)}`, '');
    lines.push(`| ${heads.map(cell).join(' | ')} |`, `| ${['---', ...summary.days.map(() => '---:'), '---:'].join(' | ')} |`);
    for (const row of summary.rows) {
      lines.push(`| ${[o.labelOf ? o.labelOf(row) : row.target, ...summary.days.map((d) => timeCellText(row.days[d])), timeCellText(row)].map(cell).join(' | ')} |`);
    }
    lines.push(`| ${['**Total**', ...summary.days.map((d) => timeCellText(summary.dayTotals[d])), timeCellText(summary.total)].map(cell).join(' | ')} |`);
    lines.push('', 'Filled time is counted from the gaps between notes; logged time is a duration written on a note.');
    if (o.built) lines.push('', `**${o.built}**`);
    if (summary.filtered) {
      lines.push('', `**A filter is on:** ${timeHours(summary.outside.logged + summary.outside.filled)} outside the selection, so this total is a part of the whole.`);
    }
    const looks = o.looks || [];
    if (looks.length) {
      lines.push('', `Needs a look (${looks.length}):`);
      for (const look of looks) lines.push(`- ${plain(o.lookLabel ? o.lookLabel(look) : `${look.day}: ${look.why.join(', ')}`)}`);
    }
    return `${lines.join('\n')}\n`;
  }

  return { timeHours, timeShownTargets, timeFilterSignature, timeWarnText, timeSummary, timeCellText, timeBuiltWords, timeLookText, timeMarkdown };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = timeModelModule;
} else {
  window.kanbanTimeModel = timeModelModule;
}
