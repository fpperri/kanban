const { test } = require('node:test');
const assert = require('node:assert');
const r = require('../../plugin/skills/web/web/time-range');

const iter = (id, name, start, end) => ({ id, name, start_date: start, end_date: end, folder: 'iteration' });
const GROUPS = [
  iter('I1', 'zephyr-1', '2026-11-30', '2026-12-11'),
  iter('I2', 'zephyr-2', '2026-12-14', '2026-12-25'),
  iter('I3', 'zephyr-3', '', ''),
];

test('a week runs Monday to Sunday, whichever day of it is asked for', () => {
  const week = { kind: 'week', from: '2026-12-14', to: '2026-12-20' };
  for (const day of ['2026-12-14', '2026-12-16', '2026-12-20']) assert.deepStrictEqual(r.timeWeekOf(day), week, day);
  assert.deepStrictEqual(r.timeWeekOf('2026-12-21'), { kind: 'week', from: '2026-12-21', to: '2026-12-27' });
  assert.strictEqual(r.timeWeekOf('soon'), null);
});

test('a week across a month and a year edge keeps every day', () => {
  assert.deepStrictEqual(r.timeRangeDays(r.timeWeekOf('2026-12-30')), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
});

test('an iteration is the range of its two dates; one without both, or backwards, is none', () => {
  assert.deepStrictEqual(r.timeIterationRange(GROUPS[1]), { kind: 'iteration', from: '2026-12-14', to: '2026-12-25', id: 'I2' });
  assert.strictEqual(r.timeIterationRange(GROUPS[2]), null);
  assert.strictEqual(r.timeIterationRange(iter('I9', 'x', '2026-12-10', '2026-12-01')), null);
  assert.strictEqual(r.timeIterationRange(iter('I9', 'x', '2026-12-10', '')), null);
  assert.strictEqual(r.timeIterationRange(null), null);
});

test('two typed days make a range that has both, in order and at most a year long', () => {
  assert.deepStrictEqual(r.timeDatesRange('2026-12-01', '2026-12-03'), { kind: 'dates', from: '2026-12-01', to: '2026-12-03' });
  assert.deepStrictEqual(r.timeRangeDays(r.timeDatesRange('2026-12-01', '2026-12-03')), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepStrictEqual(r.timeDatesRange('2026-12-01', '2026-12-01'), { kind: 'dates', from: '2026-12-01', to: '2026-12-01' });
  assert.strictEqual(r.timeDatesRange('2026-12-03', '2026-12-01'), null);
  assert.strictEqual(r.timeDatesRange('2026-12-01', 'later'), null);
  assert.strictEqual(r.timeDatesRange('2026-02-30', '2026-03-01'), null);
  assert.strictEqual(r.timeDatesRange('2026-01-01', '2027-01-02'), null);
  assert.ok(r.timeDatesRange('2026-01-01', '2027-01-01'));
});

test('a range that does not read has no days', () => {
  assert.deepStrictEqual(r.timeRangeDays(null), []);
  assert.deepStrictEqual(r.timeRangeDays({ from: '2026-12-03', to: '2026-12-01' }), []);
});

test('it opens on the iteration that holds today, else this week', () => {
  assert.deepStrictEqual(r.timeRangeStart(null, '2026-12-16', GROUPS), { kind: 'iteration', from: '2026-12-14', to: '2026-12-25', id: 'I2' });
  assert.deepStrictEqual(r.timeRangeStart('iteration', '2026-12-16', GROUPS).id, 'I2');
  assert.deepStrictEqual(r.timeRangeStart(null, '2026-12-12', GROUPS), { kind: 'week', from: '2026-12-07', to: '2026-12-13' }, 'between two iterations: this week');
  assert.deepStrictEqual(r.timeRangeStart(null, '2026-12-16', []), { kind: 'week', from: '2026-12-14', to: '2026-12-20' });
});

test('a kept kind opens on its own kind: Week on this week even in an iteration, Dates on this week\'s days', () => {
  assert.deepStrictEqual(r.timeRangeStart('week', '2026-12-16', GROUPS), { kind: 'week', from: '2026-12-14', to: '2026-12-20' });
  assert.deepStrictEqual(r.timeRangeStart('dates', '2026-12-16', GROUPS), { kind: 'dates', from: '2026-12-14', to: '2026-12-20' });
});

test('of two iterations that hold a day, the one that started last wins, as the dropdown opens on', () => {
  const both = [iter('A', 'a', '2026-12-01', '2026-12-31'), iter('B', 'b', '2026-12-14', '2026-12-18')];
  assert.strictEqual(r.timeRangeStart(null, '2026-12-16', both).id, 'B');
});

test('a press of a kind button keeps the day showing: Week the week of today when in it, else of its first day', () => {
  const iterRange = r.timeRangeStart(null, '2026-12-16', GROUPS);
  assert.deepStrictEqual(r.timeRangeOfKind('week', iterRange, '2026-12-16', GROUPS), { kind: 'week', from: '2026-12-14', to: '2026-12-20' });
  const old = r.timeRangeStart('iteration', '2026-12-02', GROUPS);
  assert.strictEqual(old.id, 'I1');
  assert.deepStrictEqual(r.timeRangeOfKind('week', old, '2026-12-16', GROUPS), { kind: 'week', from: '2026-11-30', to: '2026-12-06' });
});

test('Iteration gives the iteration holding the day showing, else today\'s, else the newest; none with no dated iteration', () => {
  assert.strictEqual(r.timeRangeOfKind('iteration', { kind: 'week', from: '2026-12-07', to: '2026-12-13' }, '2026-12-16', GROUPS).id, 'I1');
  assert.strictEqual(r.timeRangeOfKind('iteration', { kind: 'week', from: '2026-12-12', to: '2026-12-13' }, '2026-12-16', GROUPS).id, 'I2');
  assert.strictEqual(r.timeRangeOfKind('iteration', { kind: 'week', from: '2027-02-01', to: '2027-02-07' }, '2027-02-03', GROUPS).id, 'I2');
  assert.strictEqual(r.timeRangeOfKind('iteration', { kind: 'week', from: '2026-12-14', to: '2026-12-20' }, '2026-12-16', [GROUPS[2]]), null);
});

test('Dates takes the range showing as two days', () => {
  assert.deepStrictEqual(r.timeRangeOfKind('dates', { kind: 'week', from: '2026-12-14', to: '2026-12-20' }, '2026-12-16', GROUPS), { kind: 'dates', from: '2026-12-14', to: '2026-12-20' });
});

test('the board has iterations for the Iteration button only when one has both dates', () => {
  assert.strictEqual(r.timeHasIterations(GROUPS), true);
  assert.strictEqual(r.timeHasIterations([GROUPS[2]]), false);
  assert.strictEqual(r.timeHasIterations([]), false);
  assert.strictEqual(r.timeHasIterations(null), false);
});

test('stepping a week moves it by seven days either way', () => {
  const week = r.timeWeekOf('2026-12-16');
  assert.deepStrictEqual(r.timeRangeStep(week, 1, GROUPS), { kind: 'week', from: '2026-12-21', to: '2026-12-27' });
  assert.deepStrictEqual(r.timeRangeStep(week, -1, GROUPS), { kind: 'week', from: '2026-12-07', to: '2026-12-13' });
});

test('stepping typed days moves them by their own length', () => {
  const dates = r.timeDatesRange('2026-12-01', '2026-12-03');
  assert.deepStrictEqual(r.timeRangeStep(dates, 1), { kind: 'dates', from: '2026-12-04', to: '2026-12-06' });
  assert.deepStrictEqual(r.timeRangeStep(dates, -1), { kind: 'dates', from: '2026-11-28', to: '2026-11-30' });
});

test('stepping an iteration goes to the dated iteration before or after, and stays at the end', () => {
  const second = r.timeIterationRange(GROUPS[1]);
  assert.strictEqual(r.timeRangeStep(second, -1, GROUPS).id, 'I1');
  assert.strictEqual(r.timeRangeStep(second, 1, GROUPS), second);
  const first = r.timeIterationRange(GROUPS[0]);
  assert.strictEqual(r.timeRangeStep(first, -1, GROUPS), first);
  assert.strictEqual(r.timeRangeStep(first, 1, GROUPS).id, 'I2');
  const gone = { kind: 'iteration', from: '2026-01-01', to: '2026-01-14', id: 'I99' };
  assert.strictEqual(r.timeRangeStep(gone, 1, GROUPS), gone, 'an iteration the board lost stays put');
});

test('a step that is not one way or the other changes nothing', () => {
  const week = r.timeWeekOf('2026-12-16');
  assert.strictEqual(r.timeRangeStep(week, 0, GROUPS), week);
  assert.strictEqual(r.timeRangeStep(null, 1, GROUPS), null);
});

test('Today: the week of today, the iteration that holds it (else the week), typed days starting today', () => {
  assert.deepStrictEqual(r.timeRangeToday(r.timeWeekOf('2026-11-02'), '2026-12-16', GROUPS), { kind: 'week', from: '2026-12-14', to: '2026-12-20' });
  assert.strictEqual(r.timeRangeToday(r.timeIterationRange(GROUPS[0]), '2026-12-16', GROUPS).id, 'I2');
  assert.deepStrictEqual(r.timeRangeToday(r.timeIterationRange(GROUPS[0]), '2026-12-12', GROUPS), { kind: 'week', from: '2026-12-07', to: '2026-12-13' });
  assert.deepStrictEqual(r.timeRangeToday(r.timeDatesRange('2026-11-02', '2026-11-04'), '2026-12-16', GROUPS), { kind: 'dates', from: '2026-12-16', to: '2026-12-18' });
});

test('a column head reads the weekday and the date, the title the whole day', () => {
  assert.deepStrictEqual(r.timeDayParts('2026-12-16'), { weekday: 'Wed', date: '16' });
  assert.deepStrictEqual(r.timeDayParts('2026-12-20'), { weekday: 'Sun', date: '20' });
  assert.strictEqual(r.timeDayLong('2026-12-16'), 'Wed 16 Dec');
  assert.strictEqual(r.timeDayLong('2026-12-16', true), 'Wed 16 Dec 2026');
  assert.strictEqual(r.timeDayLong('nope'), 'nope');
});

test('the label says the span, with the iteration\'s name in front, and the year where it changes', () => {
  assert.strictEqual(r.timeRangeLabel(r.timeWeekOf('2026-12-16')), 'Mon 14 Dec to Sun 20 Dec 2026');
  assert.strictEqual(r.timeRangeLabel(r.timeWeekOf('2026-12-30')), 'Mon 28 Dec 2026 to Sun 3 Jan 2027');
  assert.strictEqual(r.timeRangeLabel(r.timeIterationRange(GROUPS[1]), GROUPS), '#I2 zephyr-2 · Mon 14 Dec to Fri 25 Dec 2026');
  assert.strictEqual(r.timeRangeLabel(null), '');
});

test('the part and the kind are kept per board, and what is not one of the choices reads as none', () => {
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.deepStrictEqual(r.timePrefsLoad(storage, 'demo'), { part: null, kind: null });
  r.timePrefsSave(storage, 'demo', { part: 'audit', kind: 'week' });
  assert.deepStrictEqual(r.timePrefsLoad(storage, 'demo'), { part: 'audit', kind: 'week' });
  assert.deepStrictEqual(r.timePrefsLoad(storage, 'other'), { part: null, kind: null });
  store.set('kanban.demo.time.view', JSON.stringify({ part: 'nothing', kind: 'iteration' }));
  assert.deepStrictEqual(r.timePrefsLoad(storage, 'demo'), { part: null, kind: 'iteration' });
  store.set('kanban.demo.time.view', '{not json');
  assert.deepStrictEqual(r.timePrefsLoad(storage, 'demo'), { part: null, kind: null });
  r.timePrefsSave(storage, 'demo', { part: 'x', kind: 'y' });
  assert.strictEqual(store.has('kanban.demo.time.view'), false, 'nothing to keep takes the key away');
});

test('a storage that refuses reads and writes nothing, and never throws', () => {
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  assert.deepStrictEqual(r.timePrefsLoad(broken, 'demo'), { part: null, kind: null });
  assert.doesNotThrow(() => r.timePrefsSave(broken, 'demo', { part: 'summary', kind: 'week' }));
});

test('the view opens on the iteration the header has picked, and Iteration goes to it', () => {
  assert.strictEqual(r.timeRangeStart(null, '2026-12-16', GROUPS, 'I1').id, 'I1');
  assert.strictEqual(r.timeRangeStart('iteration', '2026-12-16', GROUPS, '').id, 'I2', 'All cards: the one that holds today');
  assert.strictEqual(r.timeRangeStart('week', '2026-12-16', GROUPS, 'I1').from, '2026-12-14', 'Week stays this week');
  assert.strictEqual(r.timeRangeOfKind('iteration', r.timeWeekOf('2026-12-16'), '2026-12-16', GROUPS, 'I1').id, 'I1');
  assert.strictEqual(r.timeRangeStart(null, '2026-12-16', GROUPS, 'I99').id, 'I2', 'a pick that is gone moves nothing');
});

test('an iteration picked in the header takes the range to its days, the kind kept', () => {
  const one = r.timeRangeStart(null, '2026-12-16', GROUPS, 'I1');
  const two = r.timeRangeStart(null, '2026-12-16', GROUPS, 'I2');
  assert.deepStrictEqual(r.timeRangeFollow(two, 'I1', GROUPS), one);
  assert.strictEqual(r.timeRangeFollow(two, '', GROUPS), two, 'All cards moves nothing');
  assert.strictEqual(r.timeRangeFollow(null, 'I1', GROUPS), null);
  const week = r.timeWeekOf('2026-12-16');
  assert.strictEqual(r.timeRangeFollow(week, 'I2', GROUPS), week, 'a week with a day of it stays');
  assert.deepStrictEqual(r.timeRangeFollow(r.timeWeekOf('2027-02-03'), 'I1', GROUPS), r.timeWeekOf(one.from));
  assert.deepStrictEqual(r.timeRangeFollow(r.timeDatesRange('2027-02-01', '2027-02-03'), 'I1', GROUPS), { kind: 'dates', from: one.from, to: one.to });
});
