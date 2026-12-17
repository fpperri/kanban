const { test } = require('node:test');
const assert = require('node:assert');
const count = require('../../plugin/skills/web/web/time-count');
const m = require('../../plugin/skills/web/web/time-model');
const audit = require('../../plugin/skills/web/web/time-audit');

const kindOf = (t) => (t === 'I2' ? 'group' : 'card');
const note = (target, at, duration, extra = {}) => ({ target, at, duration: duration || null, by: '@human', audit: null, ...extra });
const DAYS = ['2026-12-14', '2026-12-15'];
const DAY = [[8 * 60, 12 * 60], [13 * 60, 17 * 60]];
const lines = (notes, opts = {}) => count.timeCountDay(notes, { ranges: DAY, fill: 'never', ...opts });

function board() {
  const linesByDay = {
    '2026-12-14': lines([note('3', '09:00', '1h'), note('7', '10:00', '30m'), note('I2', '11:00', '15m'), note('', '11:30', '45m')]),
    '2026-12-15': lines([note('3', '09:00', '2h'), note('7', '14:00', '1h')]),
  };
  const rows = count.timeRows(DAYS.map((day) => ({ day, lines: linesByDay[day] })), kindOf);
  return { linesByDay, rows };
}

test('hours are written the way a duration is, and 0m for none', () => {
  assert.strictEqual(m.timeHours(0), '0m');
  assert.strictEqual(m.timeHours(45), '45m');
  assert.strictEqual(m.timeHours(90), '1h30m');
  assert.strictEqual(m.timeHours(-5), '0m');
});

test('no filter leaves no set at all', () => {
  const { rows } = board();
  assert.strictEqual(m.timeShownTargets(rows, {}), null);
  assert.strictEqual(m.timeShownTargets(rows, { cardIds: null, searchIds: null }), null);
});

test('cards stay when the pills, the iteration and the box leave them, and go otherwise', () => {
  const { rows } = board();
  const shown = m.timeShownTargets(rows, { cardIds: new Set([3]) });
  assert.deepStrictEqual([...shown].sort(), ['', '3', 'I2']);
});

test('group rows and the loose row stay under the pills and the iteration cut', () => {
  const { rows } = board();
  const shown = m.timeShownTargets(rows, { cardIds: new Set(), searchIds: null });
  assert.deepStrictEqual([...shown].sort(), ['', 'I2'], 'every card is cut and the other two rows stay');
});

test('an isolating search takes the loose row out and keeps a group that has a card it matches', () => {
  const { rows } = board();
  const cardsOf = (g) => (g === 'I2' ? [7, 9] : []);
  const matches = m.timeShownTargets(rows, { cardIds: new Set([7]), searchIds: new Set([7]), cardsOf });
  assert.deepStrictEqual([...matches].sort(), ['7', 'I2']);
  const none = m.timeShownTargets(rows, { cardIds: new Set([3]), searchIds: new Set([3]), cardsOf });
  assert.deepStrictEqual([...none].sort(), ['3'], 'the group lists no card the box matches');
});

test('ids are read as the board reads them, numbers or text', () => {
  const { rows } = board();
  assert.deepStrictEqual([...m.timeShownTargets(rows, { cardIds: ['3', 7] })].sort(), ['', '3', '7', 'I2']);
});

test('the split puts the hours of the rows a filter hides outside, and the shown rows keep their own', () => {
  const { rows } = board();
  const shown = m.timeShownTargets(rows, { cardIds: new Set([3]) });
  const summary = m.timeSummary(DAYS, count.timeSplit(rows, shown));
  assert.deepStrictEqual(summary.rows.map((r) => r.target), ['3', 'I2', '']);
  assert.deepStrictEqual(summary.outside, { logged: 90, filled: 0 }, 'card 7: 30m and 1h');
  assert.strictEqual(summary.filtered, true);
  assert.deepStrictEqual(summary.total, { logged: 60 + 120 + 15 + 45, filled: 0 });
});

test('the day totals add up what the shown rows say, a day with none is zero', () => {
  const { rows } = board();
  const summary = m.timeSummary([...DAYS, '2026-12-16'], count.timeSplit(rows, null));
  assert.deepStrictEqual(summary.dayTotals['2026-12-14'], { logged: 60 + 30 + 15 + 45, filled: 0 });
  assert.deepStrictEqual(summary.dayTotals['2026-12-15'], { logged: 180, filled: 0 });
  assert.deepStrictEqual(summary.dayTotals['2026-12-16'], { logged: 0, filled: 0 });
  assert.deepStrictEqual(summary.total, { logged: 330, filled: 0 });
  assert.strictEqual(summary.filtered, false);
});

test('the count comes first: the totals of the shown and the hours outside make the whole', () => {
  const { rows } = board();
  const all = m.timeSummary(DAYS, count.timeSplit(rows, null)).total;
  const part = m.timeSummary(DAYS, count.timeSplit(rows, m.timeShownTargets(rows, { cardIds: new Set([7]) })));
  assert.strictEqual(part.total.logged + part.outside.logged, all.logged);
});

test('filled time is its own number beside the logged time', () => {
  const l = lines([note('3', '09:00'), note('7', '10:00', '30m')], { fill: 'open' });
  const rows = count.timeRows([{ day: DAYS[0], lines: l }], kindOf);
  const summary = m.timeSummary(DAYS, count.timeSplit(rows, null));
  const three = summary.rows.find((r) => r.target === '3');
  assert.deepStrictEqual([three.logged, three.filled], [0, 60]);
});

test('a cell reads logged time, filled time or both, and nothing for none', () => {
  assert.strictEqual(m.timeCellText(null), '');
  assert.strictEqual(m.timeCellText({ logged: 0, filled: 0 }), '');
  assert.strictEqual(m.timeCellText({ logged: 90, filled: 0 }), '1h30m');
  assert.strictEqual(m.timeCellText({ logged: 0, filled: 45 }), '45m filled');
  assert.strictEqual(m.timeCellText({ logged: 90, filled: 45 }), '1h30m + 45m filled');
});

function markdownOf(summary, extra = {}) {
  return m.timeMarkdown(summary, {
    title: 'Time, Mon 14 Dec to Sun 20 Dec 2026',
    dayLabel: (d) => d.slice(5),
    labelOf: (row) => (row.kind === 'loose' ? 'No card' : row.kind === 'group' ? `Group ${row.target}` : `#${row.target}`),
    ...extra,
  });
}

test('the Markdown holds the table with a column per day, the totals and the legend of filled time', () => {
  const { rows } = board();
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)));
  assert.strictEqual(text, [
    '## Time, Mon 14 Dec to Sun 20 Dec 2026',
    '',
    '| Card | 12-14 | 12-15 | Total |',
    '| --- | ---: | ---: | ---: |',
    '| #3 | 1h | 2h | 3h |',
    '| #7 | 30m | 1h | 1h30m |',
    '| Group I2 | 15m |  | 15m |',
    '| No card | 45m |  | 45m |',
    '| **Total** | 2h30m | 3h | 5h30m |',
    '',
    'Filled time is counted from the gaps between notes; logged time is a duration written on a note.',
    '',
  ].join('\n'));
});

test('the Markdown writes filled time apart from logged time', () => {
  const l = lines([note('3', '09:00'), note('7', '10:00', '30m')], { fill: 'open' });
  const rows = count.timeRows([{ day: DAYS[0], lines: l }], kindOf);
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)));
  assert.match(text, /\| #3 \| 1h filled \|  \| 1h filled \|/);
  assert.match(text, /\| #7 \| 30m \|  \| 30m \|/);
});

test('a filter that took hours away says how many in the Markdown, under the table', () => {
  const { rows } = board();
  const shown = m.timeShownTargets(rows, { cardIds: new Set([3]) });
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, shown)));
  assert.match(text, /\*\*A filter is on:\*\* 1h30m outside the selection, so this total is a part of the whole\./);
  const whole = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)));
  assert.doesNotMatch(whole, /outside the selection/);
});

test('the notes that need a look are listed after the table, and a pipe in a name does not break a cell', () => {
  const { rows } = board();
  const looks = [{ day: DAYS[0], line: { note: note('', '10:00', '30m') }, why: ['no card'] }];
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)), {
    looks,
    lookLabel: (k) => `${k.day} 10:00: ${k.why.join(', ')}`,
    labelOf: (row) => `a|b ${row.target}`,
  });
  assert.match(text, /Needs a look \(1\):\n- 2026-12-14 10:00: no card\n$/);
  assert.match(text, /\| a\\\|b 3 \|/);
});

test('the same filter has the same signature, another has another', () => {
  const a = m.timeFilterSignature({ pills: { todo: true, archive: false }, search: '', pick: '' });
  assert.strictEqual(a, m.timeFilterSignature({ pills: { todo: true, archive: false }, search: '', pick: '' }));
  assert.notStrictEqual(a, m.timeFilterSignature({ pills: { todo: true, archive: true }, search: '', pick: '' }));
  assert.strictEqual(m.timeFilterSignature(undefined), 'null');
});

test('a look reads as when, which card and why; a note with no card shows its first words instead of the reason', () => {
  const l = { '2026-12-14': lines([note('9', '03:45', '15m', { note: 'vm patch window confirmed' }), note('', '10:00', '30m', { note: 'standup ran long and then some more words here' })]) };
  const [outside, loose] = audit.timeLooks(DAYS, l, null);
  assert.strictEqual(m.timeLookText(outside, (t) => `#${t} Replace the flaky vendor sdk`), 'Mon 14 Dec 03:45 · #9 Replace the flaky vendor sdk · outside work time');
  assert.strictEqual(m.timeLookText(loose), 'Mon 14 Dec 10:00 · no card · "standup ran long and then some…"');
});

test('a loose note outside work time says that too', () => {
  const l = { '2026-12-14': lines([note('', '03:45', '15m', { note: 'oops' })]) };
  assert.strictEqual(m.timeLookText(audit.timeLooks(DAYS, l, null)[0]), 'Mon 14 Dec 03:45 · no card · outside work time, "oops"');
});

// ---------- a page built without part of the board ----------

test('a page built with the whole board says nothing, and one built without part of it says what it left out', () => {
  assert.strictEqual(m.timeBuiltWords(null), '');
  assert.strictEqual(m.timeBuiltWords({ query: '', archiveHeld: null }), '');
  assert.strictEqual(m.timeBuiltWords({ query: 'tags:ui', archiveHeld: null }), 'This page was built without part of the board (only the cards that match "tags:ui"), so these hours count only the notes it carries.');
  assert.strictEqual(m.timeBuiltWords({ query: '', archiveHeld: { carried: 0, total: 40 } }), 'This page was built without part of the board (no archived cards), so these hours count only the notes it carries.');
  assert.strictEqual(m.timeBuiltWords({ query: 'tags:ui', archiveHeld: { carried: 12, total: 40 } }), 'This page was built without part of the board (only the cards that match "tags:ui"; 12 of 40 archived cards), so these hours count only the notes it carries.');
});

test('the Markdown of a page built without part of the board says so', () => {
  const { rows } = board();
  const words = m.timeBuiltWords({ query: '', archiveHeld: { carried: 0, total: 3 } });
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)), { built: words });
  assert.ok(text.includes(`**${words}**`));
  assert.ok(!markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)), { built: '' }).includes('built without'));
});

test('a title with HTML tags in it is pasted as its literal text, and an ordinary title is unchanged', () => {
  const { rows } = board();
  const text = markdownOf(m.timeSummary(DAYS, count.timeSplit(rows, null)), { labelOf: (row) => (row.target === '3' ? '#3 Fix <img src=x onerror=alert(1)> & <b>bold</b> | pipe' : '#7 R&D (plan) 3 > 2') });
  assert.doesNotMatch(text, /<img|<b>/);
  assert.match(text, /\| #3 Fix &lt;img src=x onerror=alert\(1\)&gt; & &lt;b&gt;bold&lt;\/b&gt; \\\| pipe \|/);
  assert.match(text, /\| #7 R&D \(plan\) 3 &gt; 2 \|/);
});

test('the range heading and the Needs a look list paste a title as its literal text too', () => {
  const { rows } = board();
  const summary = m.timeSummary(DAYS, count.timeSplit(rows, null));
  const text = m.timeMarkdown(summary, { title: 'Time, <i>sprint</i> | a', looks: [{ day: DAYS[0], why: ['x'] }], lookLabel: () => '#7 Fix <b>bold</b> & <script>x</script>' });
  assert.doesNotMatch(text, /<i>|<b>|<script>/);
  assert.match(text, /^## Time, &lt;i&gt;sprint&lt;\/i&gt; \| a$/m);
  assert.match(text, /^- #7 Fix &lt;b&gt;bold&lt;\/b&gt; & &lt;script&gt;x&lt;\/script&gt;$/m);
});

test('the warning names the iteration that hides hours, and says when another filter hides some too', () => {
  assert.strictEqual(m.timeWarnText('2h', '', true), 'A filter is on, so these totals are a part of the whole: 2h is outside the selection.');
  assert.strictEqual(m.timeWarnText('2h', '#I1 zephyr-1', false), 'Only the cards of #I1 zephyr-1 are shown: 2h is outside the selection.');
  assert.strictEqual(m.timeWarnText('2h', '#I1 zephyr-1', true), 'Only the cards of #I1 zephyr-1 are shown, and another filter is on too: 2h is outside the selection.');
});
