const { test } = require('node:test');
const assert = require('node:assert');
const t = require('../../plugin/skills/web/web/time-count');

const h = (hh, mm = 0) => hh * 60 + mm;
const note = (target, at, duration, extra = {}) => ({ target, at, duration: duration || null, by: '@human', audit: null, ...extra });
const DAY = [[h(8), h(12)], [h(13), h(17)]];
const totals = (lines) => Object.fromEntries(lines.map((l) => [l.note.target + (l.note.at || ''), l.logged + l.filled]));
const sum = (lines) => lines.reduce((n, l) => n + l.logged + l.filled, 0);

// The spec's check day: card A at 08:30 and card B at 10:00, both open ended, a standup at 09:00 for 15m,
// ranges 08:00 to 12:00 and 13:00 to 17:00.
const checkDay = () => [note('A', '08:30'), note('standup', '09:00', '15m'), note('B', '10:00')];

test('the check day of the spec gives its five rows', () => {
  const rows = [
    ['never', 'after', 0, 15, 0, 15],
    ['open', 'after', 30, 15, 360, 405],
    ['open', 'before', 30, 15, 45, 90],
    ['open', 'both', 60, 15, 405, 480],
    ['all', 'both', 60, 60, 360, 480],
  ];
  for (const [fill, mode, a, standup, b, total] of rows) {
    const lines = t.timeCountDay(checkDay(), { ranges: DAY, fill, mode });
    const by = Object.fromEntries(lines.map((l) => [l.note.target, l.logged + l.filled]));
    assert.deepStrictEqual([by.A, by.standup, by.B, sum(lines)], [a, standup, b, total], `${fill} ${mode}`);
  }
});

test('the lines come in time order, untimed last, each with its start', () => {
  const lines = t.timeCountDay([note('u', null, '30m'), note('b', '10:00'), note('a', '09:00'), note('v', null)], { ranges: null });
  assert.deepStrictEqual(lines.map((l) => l.note.target), ['a', 'b', 'u', 'v']);
  assert.deepStrictEqual(lines.map((l) => l.start), [h(9), h(10), null, null]);
});

test('fill never counts exactly what the notes say', () => {
  const lines = t.timeCountDay([note('a', '09:00', '1h'), note('b', '11:00')], { ranges: DAY, fill: 'never', mode: 'both' });
  assert.deepStrictEqual(lines.map((l) => [l.logged, l.filled, l.spans]), [[60, 0, []], [0, 0, []]]);
});

test('an unknown fill or mode reads as never and after', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '10:00')], { ranges: DAY, fill: 'sometimes', mode: 'sideways' });
  assert.deepStrictEqual(lines.map((l) => l.filled), [0, 0]);
  const after = t.timeCountDay([note('a', '09:00'), note('b', '10:00')], { ranges: DAY, fill: 'open', mode: 'sideways' });
  assert.deepStrictEqual(after.map((l) => l.filled), [60, 120 + 240]);
});

test('a written duration counts as written and filling never shortens it', () => {
  const lines = t.timeCountDay([note('a', '09:00', '2h'), note('b', '10:00', '30m')], { ranges: DAY, fill: 'all', mode: 'after' });
  assert.strictEqual(lines[0].logged, 120);
  assert.strictEqual(lines[1].logged, 30);
  assert.ok(lines.every((l) => l.logged + l.filled >= (l.note.duration === '2h' ? 120 : 30)));
});

test('only open ended grows notes with no duration; all grows every note', () => {
  const day = () => [note('a', '09:00', '30m'), note('b', '10:00')];
  const open = t.timeCountDay(day(), { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(open.map((l) => l.filled), [0, 120 + 240]);
  const all = t.timeCountDay(day(), { ranges: DAY, fill: 'all', mode: 'after' });
  assert.deepStrictEqual(all.map((l) => l.filled), [30, 120 + 240]);
});

test('after grows a note forward to the next note; before grows it back to the end of the one before', () => {
  const day = () => [note('a', '09:00'), note('b', '10:00'), note('c', '11:00')];
  const after = t.timeCountDay(day(), { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(after.map((l) => l.spans), [[[h(9), h(10)]], [[h(10), h(11)]], [[h(11), h(12)], [h(13), h(17)]]]);
  const before = t.timeCountDay(day(), { ranges: DAY, fill: 'open', mode: 'before' });
  assert.deepStrictEqual(before.map((l) => l.spans), [[[h(8), h(9)]], [[h(9), h(10)]], [[h(10), h(11)]]]);
});

test('both grows forward first, then back over time no earlier note can claim; the earlier note wins a gap', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '11:00')], { ranges: DAY, fill: 'open', mode: 'both' });
  assert.deepStrictEqual(lines[0].spans, [[h(8), h(11)]]);
  assert.deepStrictEqual(lines[1].spans, [[h(11), h(12)], [h(13), h(17)]]);
  const beforeOnly = t.timeCountDay([note('a', '09:00'), note('b', '11:00')], { ranges: DAY, fill: 'open', mode: 'before' });
  assert.deepStrictEqual(beforeOnly[1].spans, [[h(9), h(11)]]);
});

test('a note with a duration and no time counts as written and takes no part in filling', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('u', null, '45m'), note('b', '10:00')], { ranges: DAY, fill: 'all', mode: 'both' });
  const u = lines.find((l) => l.note.target === 'u');
  assert.deepStrictEqual([u.logged, u.filled, u.spans, u.start, u.outside], [45, 0, [], null, false]);
  assert.deepStrictEqual(lines.filter((l) => l !== u).map((l) => l.filled), [120, 360]);
});

test('an untimed note with no duration is a line of zero hours', () => {
  const lines = t.timeCountDay([note('u', null)], { ranges: DAY, fill: 'all', mode: 'both' });
  assert.deepStrictEqual(lines.map((l) => [l.logged, l.filled]), [[0, 0]]);
});

test('a note whose time or duration does not read counts as the notes before it say', () => {
  const lines = t.timeCountDay([note('a', '25:00', '1h'), note('b', '09:00', '1h60'), note('c', '10:00', '0m')], { ranges: null, fill: 'never' });
  assert.deepStrictEqual(lines.map((l) => [l.note.target, l.start, l.logged]), [['b', h(9), 0], ['c', h(10), 0], ['a', null, 60]]);
});

test('with work time off only notes stop a fill: nothing before the first note or after the last', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '10:00'), note('c', '11:00')], { ranges: null, fill: 'open', mode: 'both' });
  assert.deepStrictEqual(lines.map((l) => l.spans), [[[h(9), h(10)]], [[h(10), h(11)]], []]);
});

test('with work time off a last note that has a duration ends the fill at its end', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '10:00', '30m')], { ranges: null, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(lines.map((l) => [l.logged, l.filled]), [[0, 60], [30, 0]]);
});

test('with work time on filling stops at the edges of the ranges, and no note is outside when it is in one', () => {
  const lines = t.timeCountDay([note('a', '07:00'), note('b', '16:30')], { ranges: DAY, fill: 'open', mode: 'both' });
  assert.deepStrictEqual(lines[0].spans, [[h(8), h(12)], [h(13), h(16, 30)]]);
  assert.deepStrictEqual(lines[1].spans, [[h(16, 30), h(17)]]);
  assert.deepStrictEqual(lines.map((l) => l.outside), [true, false]);
});

test('the same card goes on in the next range until a new note, and a mode before takes time back across lunch', () => {
  const after = t.timeCountDay([note('a', '11:00'), note('b', '15:00')], { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(after[0].spans, [[h(11), h(12)], [h(13), h(15)]]);
  const before = t.timeCountDay([note('a', '11:00'), note('b', '15:00')], { ranges: DAY, fill: 'open', mode: 'before' });
  assert.deepStrictEqual(before[1].spans, [[h(11), h(12)], [h(13), h(15)]]);
  assert.deepStrictEqual(before[0].spans, [[h(8), h(11)]]);
});

test('a day with no ranges is not filled, and its timed notes are outside', () => {
  const lines = t.timeCountDay([note('a', '09:00', '30m'), note('b', '10:00')], { ranges: [], fill: 'all', mode: 'both' });
  assert.deepStrictEqual(lines.map((l) => [l.logged, l.filled, l.outside]), [[30, 0, true], [0, 0, true]]);
});

test('a note is outside when it is not wholly in one range; its written duration still counts', () => {
  const lines = t.timeCountDay([note('a', '11:30', '1h'), note('b', '12:00'), note('c', '12:30', '15m'), note('d', '16:00', '1h'), note('e', '17:00')], { ranges: DAY, fill: 'never' });
  assert.deepStrictEqual(lines.map((l) => [l.note.target, l.outside, l.logged]), [['a', true, 60], ['b', true, 0], ['c', true, 15], ['d', false, 60], ['e', true, 0]]);
});

test('today fills only up to now', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '13:30')], { ranges: DAY, fill: 'open', mode: 'after', now: h(14) });
  assert.deepStrictEqual(lines[0].spans, [[h(9), h(12)], [h(13), h(13, 30)]]);
  assert.deepStrictEqual(lines[1].spans, [[h(13, 30), h(14)]]);
  const late = t.timeCountDay([note('a', '09:00')], { ranges: DAY, fill: 'open', mode: 'after', now: h(7) });
  assert.deepStrictEqual(late[0].spans, []);
});

test('today with work time off fills up to the last note and no further than now', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('b', '12:00')], { ranges: null, fill: 'open', mode: 'after', now: h(10) });
  assert.deepStrictEqual(lines[0].spans, [[h(9), h(10)]]);
});

test('a written duration past now counts in full', () => {
  const lines = t.timeCountDay([note('a', '09:00', '3h')], { ranges: DAY, fill: 'all', mode: 'after', now: h(10) });
  assert.deepStrictEqual([lines[0].logged, lines[0].filled], [180, 0]);
});

test('overlapping notes both count in full, and what is written is never filled over', () => {
  const lines = t.timeCountDay([note('a', '09:00', '2h'), note('b', '10:00', '2h'), note('c', '10:30')], { ranges: DAY, fill: 'all', mode: 'both' });
  assert.deepStrictEqual(lines.map((l) => l.logged), [120, 120, 0]);
  assert.deepStrictEqual(lines.map((l) => l.spans), [[[h(8), h(9)]], [], [[h(13), h(17)]]]);
});

test('a note ignored by audit counts as if it were not there, so the note before it fills through', () => {
  const day = (audit) => [note('a', '09:00'), note('x', '10:00', null, { audit }), note('b', '11:00')];
  const kept = t.timeCountDay(day(null), { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(kept.map((l) => l.note.target), ['a', 'x', 'b']);
  assert.strictEqual(kept[0].filled, 60);
  const ignored = t.timeCountDay(day('ignored'), { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(ignored.map((l) => l.note.target), ['a', 'b']);
  assert.strictEqual(ignored[0].filled, 120);
  const fine = t.timeCountDay(day('fine'), { ranges: DAY, fill: 'open', mode: 'after' });
  assert.deepStrictEqual(fine.map((l) => l.filled), kept.map((l) => l.filled));
});

test('with a handle set only its notes count; with none every note does', () => {
  const day = () => [note('a', '09:00', '1h'), note('b', '10:00', '2h', { by: '@afk' }), note('c', '10:00', '30m', { by: '@hitl' })];
  const only = t.timeCountDay(day(), { ranges: null, by: '@human' });
  assert.deepStrictEqual(only.map((l) => l.note.target), ['a']);
  const every = t.timeCountDay(day(), { ranges: null });
  assert.deepStrictEqual(every.map((l) => l.note.target), ['a', 'b', 'c']);
  const blank = t.timeCountDay(day(), { ranges: null, by: '' });
  assert.strictEqual(blank.length, 3);
});

test('a handle that only marks the card is an open ended note whose duration is ignored, and it takes part in filling', () => {
  const day = () => [note('a', '09:00', '4h', { by: '@afk' }), note('b', '11:00')];
  const lines = t.timeCountDay(day(), { ranges: DAY, by: '@human', marks: ['@afk'], fill: 'open', mode: 'after' });
  assert.deepStrictEqual(lines.map((l) => [l.note.target, l.marksOnly, l.logged, l.filled]), [['a', true, 0, 120], ['b', false, 0, 60 + 240]]);
  const never = t.timeCountDay(day(), { ranges: DAY, by: '@human', marks: ['@afk'], fill: 'never' });
  assert.deepStrictEqual(never.map((l) => [l.logged, l.filled]), [[0, 0], [0, 0]]);
});

test('a mark note stops the fill of the note before it, and grows only when fill says so', () => {
  const lines = t.timeCountDay([note('a', '09:00'), note('m', '10:00', null, { by: '@afk' })], { ranges: DAY, by: '@human', marks: ['@afk'], fill: 'open', mode: 'after' });
  assert.deepStrictEqual(lines.map((l) => l.filled), [60, 120 + 240]);
});

test('a marking handle marks even when no handle is set, and an untimed mark is a line of zero hours', () => {
  const lines = t.timeCountDay([note('a', '09:00', '1h', { by: '@afk' }), note('u', null, '1h', { by: '@afk' })], { ranges: null, marks: ['@afk'], fill: 'never' });
  assert.deepStrictEqual(lines.map((l) => [l.marksOnly, l.logged]), [[true, 0], [true, 0]]);
});

test('an empty day, and a day of ignored notes, has no lines', () => {
  assert.deepStrictEqual(t.timeCountDay([], { ranges: DAY, fill: 'all', mode: 'both' }), []);
  assert.deepStrictEqual(t.timeCountDay([note('a', '09:00', null, { audit: 'ignored' })], { ranges: DAY }), []);
  assert.deepStrictEqual(t.timeCountDay(undefined, {}), []);
});

test('a note that would end past midnight counts up to 24:00', () => {
  const lines = t.timeCountDay([note('a', '23:00', '3h')], { ranges: null });
  assert.strictEqual(lines[0].logged, 60);
});

test('every line carries its note, and the minutes are the sum of the spans', () => {
  const day = checkDay();
  const lines = t.timeCountDay(day, { ranges: DAY, fill: 'all', mode: 'both' });
  for (const l of lines) {
    assert.ok(day.includes(l.note));
    assert.strictEqual(l.filled, l.spans.reduce((n, [f, to]) => n + to - f, 0));
  }
});

const L = (target, logged, filled) => ({ note: { target }, start: 600, logged, filled, spans: [], outside: false, marksOnly: false });

test('rows: one per target, with the days it has and its totals; cards, then groups, then the loose notes', () => {
  const rows = t.timeRows([
    { day: '2026-12-14', lines: [L('7', 30, 0), L('G3', 15, 0), L('', 10, 0), L('7', 0, 60)] },
    { day: '2026-12-15', lines: [L('0007', 20, 10), L(null, 5, 0), L('12', 45, 0)] },
  ], (id) => (id === 'G3' ? 'group' : 'card'));
  assert.deepStrictEqual(rows.map((r) => [r.target, r.kind, r.logged, r.filled]), [['7', 'card', 50, 70], ['12', 'card', 45, 0], ['G3', 'group', 15, 0], ['', 'loose', 15, 0]]);
  assert.deepStrictEqual(rows[0].days, { '2026-12-14': { logged: 30, filled: 60 }, '2026-12-15': { logged: 20, filled: 10 } });
  assert.deepStrictEqual(rows[3].days, { '2026-12-14': { logged: 10, filled: 0 }, '2026-12-15': { logged: 5, filled: 0 } });
});

test('rows: every target is a card unless it is told which ids are groups', () => {
  const rows = t.timeRows([{ day: '2026-12-14', lines: [L('G3', 15, 0)] }]);
  assert.strictEqual(rows[0].kind, 'card');
});

test('rows: a day with no lines adds no cell, and nothing at all is no rows', () => {
  assert.deepStrictEqual(t.timeRows([{ day: '2026-12-14', lines: [] }]), []);
  assert.deepStrictEqual(t.timeRows([]), []);
  assert.deepStrictEqual(t.timeRows(undefined), []);
});

test('rows built from counted days add up to the day totals', () => {
  const days = ['2026-12-14', '2026-12-15'].map((day) => ({ day, lines: t.timeCountDay(checkDay(), { ranges: DAY, fill: 'open', mode: 'both' }) }));
  const rows = t.timeRows(days);
  const all = rows.reduce((n, r) => n + r.logged + r.filled, 0);
  assert.strictEqual(all, 2 * 480);
});

test('split: null shows every row and nothing is outside', () => {
  const rows = t.timeRows([{ day: 'd', lines: [L('7', 30, 30), L('8', 60, 0)] }]);
  const s = t.timeSplit(rows, null);
  assert.strictEqual(s.shown.length, 2);
  assert.deepStrictEqual(s.outside, { logged: 0, filled: 0 });
});

test('split: hiding a row takes its hours with it and hands them to no one', () => {
  const rows = t.timeRows([{ day: 'd', lines: [L('7', 30, 30), L('8', 60, 15), L('', 5, 0), L('G3', 10, 0)] }], (id) => (id === 'G3' ? 'group' : 'card'));
  const s = t.timeSplit(rows, new Set(['7', 'G3']));
  assert.deepStrictEqual(s.shown.map((r) => r.target), ['7', 'G3']);
  assert.deepStrictEqual(s.shown.map((r) => [r.logged, r.filled]), [[30, 30], [10, 0]]);
  assert.deepStrictEqual(s.outside, { logged: 65, filled: 15 });
});

test('split: ids are read as the board reads them, from a list or a set, and an empty selection hides every row', () => {
  const rows = t.timeRows([{ day: 'd', lines: [L('7', 30, 0), L('8', 60, 0)] }]);
  assert.deepStrictEqual(t.timeSplit(rows, ['0007']).shown.map((r) => r.target), ['7']);
  const none = t.timeSplit(rows, []);
  assert.deepStrictEqual([none.shown.length, none.outside], [0, { logged: 90, filled: 0 }]);
});

test('a day total adds the logged and the filled time of the counted lines', () => {
  assert.deepStrictEqual(t.timeDayTotal([L('7', 30, 0), L('3', 15, 60), L('5', 0, 0)]), { logged: 45, filled: 60, total: 105 });
  assert.deepStrictEqual(t.timeDayTotal([]), { logged: 0, filled: 0, total: 0 });
  assert.deepStrictEqual(t.timeDayTotal(null), { logged: 0, filled: 0, total: 0 });
});

test('the lines of the cards a filter leaves: the count came first, so a hidden note still stops a fill, and the loose row is ""', () => {
  const lines = [L('3', 60, 0), L('7', 0, 30), L('', 15, 0), L('0009', 5, 0)];
  assert.deepStrictEqual(t.timeShownLines(lines, null), lines);
  assert.deepStrictEqual(t.timeShownLines(lines, new Set(['7', ''])).map((l) => l.logged + l.filled), [30, 15]);
  assert.deepStrictEqual(t.timeShownLines(lines, new Set(['9'])).map((l) => l.logged), [5]);
  assert.deepStrictEqual(t.timeShownLines(lines, new Set()), []);
  assert.deepStrictEqual(t.timeShownLines(null, new Set(['7'])), []);
});
