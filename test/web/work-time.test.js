const { test } = require('node:test');
const assert = require('node:assert');
const w = require('../../plugin/skills/web/web/work-time');
const c = require('../../plugin/skills/web/web/time-count');

const h = (hh, mm = 0) => hh * 60 + mm;
const USUAL = [[h(9), h(12)], [h(13), h(17)]];
const FRIDAY = [[h(9), h(12)]];
// 2026-12-14 is a Monday.
const WEEK = { mon: '2026-12-14', tue: '2026-12-15', wed: '2026-12-16', thu: '2026-12-17', fri: '2026-12-18', sat: '2026-12-19', sun: '2026-12-20', nextMon: '2026-12-21' };
const one = (extra = {}) => ({ hours: [{ from: '2026-12-14', usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: FRIDAY }, ...extra }], changed: {} });

test('no work time at all, or none that reads, means 09:00-12:00 and 13:00-17:00, Monday to Friday', () => {
  for (const wt of [null, undefined, {}, { hours: [] }, { hours: [{ from: 'soon', usual: USUAL }] }, { hours: [{ from: WEEK.mon, usual: [] }] }, 'text']) {
    assert.deepStrictEqual(w.workRanges(wt, WEEK.wed), USUAL, JSON.stringify(wt));
    assert.deepStrictEqual(w.workRanges(wt, WEEK.fri), USUAL);
    assert.deepStrictEqual(w.workRanges(wt, WEEK.sat), []);
    assert.deepStrictEqual(w.workRanges(wt, WEEK.sun), []);
  }
});

test('a weekday reads its own hours, else the usual hours; a weekday not worked has none', () => {
  const wt = one();
  assert.deepStrictEqual(w.workRanges(wt, WEEK.mon), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.thu), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.fri), FRIDAY);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.sat), []);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.sun), []);
});

test('hours of a weekday that is not worked are not read, even when it has its own', () => {
  const wt = one({ days: [1, 2, 3, 4], own: { 5: FRIDAY } });
  assert.deepStrictEqual(w.workRanges(wt, WEEK.fri), []);
});

test('a day a person changed reads the change, none is no work time, and a change can open a day off', () => {
  const wt = { ...one(), changed: { [WEEK.thu]: [[h(9), h(12)], [h(13), h(16)]], [WEEK.mon]: [], [WEEK.sat]: [[h(11), h(15)]] } };
  assert.deepStrictEqual(w.workRanges(wt, WEEK.thu), [[h(9), h(12)], [h(13), h(16)]]);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.mon), []);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.sat), [[h(11), h(15)]]);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.tue), USUAL);
});

test('workUsual is the same hours without the changes', () => {
  const wt = { ...one(), changed: { [WEEK.thu]: [[h(9), h(12)]], [WEEK.sat]: [[h(11), h(15)]] } };
  assert.deepStrictEqual(w.workUsual(wt, WEEK.thu), USUAL);
  assert.deepStrictEqual(w.workUsual(wt, WEEK.sat), []);
  assert.deepStrictEqual(w.workUsual(wt, WEEK.fri), FRIDAY);
});

test('a day reads the hours that held in its week, so a change of the usual hours leaves earlier weeks as they were', () => {
  const later = [[h(8), h(16)]];
  const wt = {
    hours: [
      { from: '2026-12-14', usual: USUAL, days: [1, 2, 3, 4, 5, 6], own: {} },
      { from: '2026-12-21', usual: later, days: [1, 2, 3, 4, 5], own: {} },
    ],
    changed: {},
  };
  assert.deepStrictEqual(w.workRanges(wt, WEEK.sun), []);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.sat), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.nextMon), later);
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-26'), []);
  assert.deepStrictEqual(w.workRanges(wt, '2027-03-02'), later);
});

test('the oldest entry holds for every week before it too', () => {
  const wt = one();
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-07'), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, '2024-01-03'), USUAL);
});

test('an entry holds from the week that its `from` is in, whatever day of it that is', () => {
  const wt = { hours: [{ from: '2026-12-01', usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }, { from: '2026-12-16', usual: [[h(8), h(12)]], days: [1, 2, 3, 4, 5], own: {} }], changed: {} };
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-11'), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.mon), [[h(8), h(12)]]);
});

test('entries are read oldest first whatever order a hand left them in, and one that does not read is left out', () => {
  const wt = {
    hours: [
      { from: '2026-12-21', usual: [[h(8), h(16)]], days: [1], own: {} },
      { from: 'never', usual: [[h(1), h(2)]] },
      { from: '2026-12-14', usual: USUAL, days: [1, 2, 3, 4, 5], own: {} },
      { from: '2026-12-28', usual: [] },
      null,
    ],
  };
  assert.deepStrictEqual(w.workRanges(wt, WEEK.tue), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-22'), []);
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-28'), [[h(8), h(16)]]);
  assert.deepStrictEqual(w.workRanges(wt, '2026-12-21'), [[h(8), h(16)]]);
});

test('ranges that do not read are tidied or left out, and a bad changed day is left out', () => {
  const wt = { hours: [{ from: WEEK.mon, usual: [[h(13), h(17)], [h(9), h(12)], [h(12), h(12, 30)], 'x', [5]], days: [1, 'x', 9, 1], own: { 1: 'x', 2: [] } }], changed: { 'not a day': [[1, 2]], [WEEK.thu]: 'x', [WEEK.fri]: [[h(9), h(10)]] } };
  assert.deepStrictEqual(w.workRanges(wt, WEEK.mon), [[h(9), h(12, 30)], [h(13), h(17)]]);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.tue), []);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.thu), []);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.fri), [[h(9), h(10)]]);
});

test('a day that is not a day has no ranges', () => {
  assert.deepStrictEqual(w.workRanges(one(), '2026-13-40'), []);
  assert.deepStrictEqual(w.workRanges(one(), ''), []);
});

test('hours from the file as payload strings read the same as numbers', () => {
  const wt = { hours: [{ from: WEEK.mon, usual: USUAL, days: ['1', '2'], own: { '2': FRIDAY } }] };
  assert.deepStrictEqual(w.workRanges(wt, WEEK.mon), USUAL);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.tue), FRIDAY);
  assert.deepStrictEqual(w.workRanges(wt, WEEK.wed), []);
});

test('workTidy sorts, joins ranges that touch or overlap, drops empty ones and keeps whole minutes in the day', () => {
  assert.deepStrictEqual(w.workTidy([[780, 1020], [540, 720], [720, 750], [600, 600], [900, 800]]), [[540, 750], [780, 1020]]);
  assert.deepStrictEqual(w.workTidy([[-30, 60], [1400, 1500], [10.4, 20.6]]), [[0, 60], [1400, 1440]]);
  assert.deepStrictEqual(w.workTidy([[0, 100], [50, 70]]), [[0, 100]]);
  assert.deepStrictEqual(w.workTidy([]), []);
  assert.deepStrictEqual(w.workTidy(null), []);
  const given = [[540, 600]];
  w.workTidy(given).push([1, 2]);
  assert.deepStrictEqual(given, [[540, 600]]);
});

test('workMove moves one line to the 15 minutes nearest, and stops at its neighbours', () => {
  const r = [[h(9), h(12)], [h(13), h(17)]];
  const rows = [
    [0, 0, h(8, 40), [[h(8, 45), h(12)], r[1]]],
    [0, 0, h(11, 55), [[h(11, 45), h(12)], r[1]]],
    [0, 1, h(12, 40), [[h(9), h(12, 45)], r[1]]],
    [0, 1, h(14), [[h(9), h(13)], r[1]]],
    [1, 0, h(8), [r[0], [h(12), h(17)]]],
    [1, 0, h(12), [r[0], [h(12), h(17)]]],
    [1, 1, h(23), [r[0], [h(13), h(23)]]],
    [1, 1, h(26), [r[0], [h(13), h(24)]]],
    [0, 0, -50, [[0, h(12)], r[1]]],
  ];
  for (const [i, end, to, want] of rows) assert.deepStrictEqual(w.workMove(r, i, end, to), want, `${i} ${end} ${to}`);
  assert.deepStrictEqual(r, [[h(9), h(12)], [h(13), h(17)]]);
});

test('workMove lets the two lines of a break meet and keeps a range at least 15 minutes', () => {
  const r = [[h(9), h(12)], [h(13), h(17)]];
  assert.deepStrictEqual(w.workMove(r, 0, 1, h(13)), [[h(9), h(13)], [h(13), h(17)]]);
  assert.deepStrictEqual(w.workTidy(w.workMove(r, 0, 1, h(13))), [[h(9), h(17)]]);
  assert.deepStrictEqual(w.workMove([[h(9), h(10)]], 0, 1, h(8)), [[h(9), h(9, 15)]]);
  assert.deepStrictEqual(w.workMove([[h(9), h(10)]], 0, 0, h(11)), [[h(9, 45), h(10)]]);
  assert.deepStrictEqual(w.workMove(r, 5, 0, h(10)), r);
});

test('workAdd adds an hour after the last range, else before the first, else in the widest break, else nothing', () => {
  assert.deepStrictEqual(w.workAdd([], h(6), h(22)), [[h(9), h(12)]]);
  assert.deepStrictEqual(w.workAdd(USUAL, h(6), h(22)), [...USUAL, [h(18), h(19)]]);
  assert.deepStrictEqual(w.workAdd([[h(9), h(12)], [h(18), h(21)]], h(6), h(22)), [[h(7), h(8)], [h(9), h(12)], [h(18), h(21)]]);
  assert.deepStrictEqual(w.workAdd([[h(7), h(12)], [h(14), h(21)]], h(6), h(22)), [[h(7), h(12)], [h(12, 30), h(12, 45)], [h(14), h(21)]]);
  assert.strictEqual(w.workAdd([[h(7), h(12)], [h(12, 30), h(21)]], h(6), h(22)), null);
});

test('workQuick reads a day as start, end and lunch, and workQuickRanges makes the day from them', () => {
  assert.deepStrictEqual(w.workQuick(USUAL), { from: h(9), to: h(17), lunch: true, lunchFrom: h(12), lunchTo: h(13) });
  assert.deepStrictEqual(w.workQuick([[h(8), h(16)]]), { from: h(8), to: h(16), lunch: false, lunchFrom: h(12), lunchTo: h(13) });
  assert.deepStrictEqual(w.workQuick([]), { from: h(9), to: h(17), lunch: false, lunchFrom: h(12), lunchTo: h(13) });
  assert.deepStrictEqual(w.workQuickRanges({ from: h(9), to: h(17), lunch: true, lunchFrom: h(12), lunchTo: h(13) }), USUAL);
  assert.deepStrictEqual(w.workQuickRanges({ from: h(8), to: h(16), lunch: false, lunchFrom: h(12), lunchTo: h(13) }), [[h(8), h(16)]]);
  assert.deepStrictEqual(w.workQuickRanges({ from: h(9), to: h(17), lunch: true, lunchFrom: h(8), lunchTo: h(10) }), [[h(10), h(17)]]);
  assert.deepStrictEqual(w.workQuickRanges({ from: h(9), to: h(17), lunch: true, lunchFrom: h(9), lunchTo: h(17) }), []);
  assert.deepStrictEqual(w.workQuickRanges({ from: h(17), to: h(9), lunch: false }), []);
});

test('workText writes ranges as a person types them, none for no work time, and workParse reads them back', () => {
  assert.strictEqual(w.workText(USUAL), '09:00-12:00, 13:00-17:00');
  assert.strictEqual(w.workText([[0, 1440]]), '00:00-24:00');
  assert.strictEqual(w.workText([]), 'none');
  for (const ranges of [USUAL, [[0, 1440]], [], [[h(9), h(9, 5)]]]) assert.deepStrictEqual(w.workParse(w.workText(ranges)), ranges);
});

test('workParse is forgiving about spaces, case, a single digit hour and the dash, and null for anything that is not hours', () => {
  assert.deepStrictEqual(w.workParse(' 9:00 - 12:00 ,13:00–17:00 '), USUAL);
  assert.deepStrictEqual(w.workParse('NONE'), []);
  assert.deepStrictEqual(w.workParse(' none '), []);
  for (const bad of ['', '   ', 'soon', '09:00', '09:00-', '09:60-10:00', '25:00-26:00', '09:00-25:00', '24:30-24:45', '12:00-09:00', '09:00-09:00', '09:00-12:00,', '09:00-12:00 13:00-17:00', '13:00-17:00, 09:00-12:00', '09:00-12:00, 11:00-13:00', '09:00-12:00, 12:00-13:00', null, undefined, 5]) {
    assert.strictEqual(w.workParse(bad), null, String(bad));
  }
});

test('workSay says ranges in words', () => {
  assert.strictEqual(w.workSay(USUAL), '09:00 to 12:00, 13:00 to 17:00');
  assert.strictEqual(w.workSay([[0, 1440]]), '00:00 to 24:00');
  assert.strictEqual(w.workSay([]), 'no work time');
});

test('workProblem names what breaks the rules of ranges, and is empty for ranges that keep them', () => {
  for (const ok of [USUAL, [], [[0, 1440]], [[h(9), h(9, 1)]]]) assert.strictEqual(w.workProblem(ok), '', JSON.stringify(ok));
  const bad = [
    [[h(12), h(9)]], [[h(9), h(9)]], [[h(13), h(17)], [h(9), h(12)]], [[h(9), h(12)], [h(11), h(14)]], [[h(9), h(12)], [h(12), h(14)]],
    [[-1, 60]], [[0, 1441]], [[9.5, 600]], [[NaN, 600]], [[600]], ['x'], 'x', null, undefined,
  ];
  for (const ranges of bad) assert.notStrictEqual(w.workProblem(ranges), '', JSON.stringify(ranges));
  assert.strictEqual(typeof w.workProblem([[h(12), h(9)]]), 'string');
});

test('workProblem can ask for at least one range, as the usual hours must have', () => {
  assert.strictEqual(w.workProblem([], true), 'There must be at least one range.');
  assert.strictEqual(w.workProblem(USUAL, true), '');
});

test('the check day counts the same through a work time as through its ranges', () => {
  const wt = { hours: [{ from: WEEK.mon, usual: [[h(8), h(12)], [h(13), h(17)]], days: [1, 2, 3, 4, 5], own: {} }], changed: {} };
  const notes = [{ target: 'A', at: '08:30', duration: null, by: '@human' }, { target: 'S', at: '09:00', duration: '15m', by: '@human' }, { target: 'B', at: '10:00', duration: null, by: '@human' }];
  const lines = c.timeCountDay(notes, { ranges: w.workRanges(wt, WEEK.tue), fill: 'open', mode: 'both' });
  assert.strictEqual(lines.reduce((n, l) => n + l.logged + l.filled, 0), 480);
});

test('the totals of a past week do not move when the usual hours change from a later week', () => {
  const notes = [{ target: 'A', at: '09:00', duration: null, by: '@human' }];
  const count = (wt, day) => c.timeCountDay(notes, { ranges: w.workRanges(wt, day), fill: 'open', mode: 'after' })[0].filled;
  const before = { hours: [{ from: WEEK.mon, usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }], changed: {} };
  const after = { hours: [...before.hours, { from: WEEK.nextMon, usual: [[h(9), h(11)]], days: [1, 2, 3, 4, 5], own: {} }], changed: {} };
  assert.strictEqual(count(before, WEEK.wed), 420);
  assert.strictEqual(count(after, WEEK.wed), 420);
  assert.strictEqual(count(after, WEEK.nextMon), 120);
});
