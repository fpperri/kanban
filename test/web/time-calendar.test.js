const { test } = require('node:test');
const assert = require('node:assert');
const cal = require('../../plugin/skills/web/web/time-calendar');
const count = require('../../plugin/skills/web/web/time-count');
const work = require('../../plugin/skills/web/web/work-time');

const h = (hh, mm = 0) => hh * 60 + mm;
const DAY = '2026-12-16';
const USUAL = [[h(9), h(12)], [h(13), h(17)]];
const note = (target, at, duration, extra = {}) => ({ day: DAY, target, at, duration: duration || null, by: '@human', note: `note on ${target}`, index: 0, file: `logbook/${DAY}.${target}.md`, audit: null, ...extra });
const linesOf = (notes, o = {}) => count.timeCountDay(notes, { ranges: USUAL, by: '', marks: [], fill: 'open', mode: 'after', now: null, ...o });
const days = (n, from = 14) => Array.from({ length: n }, (_, i) => `2026-12-${String(from + i).padStart(2, '0')}`);

// ---------- the window of days ----------

test('seven days at a time on the desk, one on the phone, each page its own step', () => {
  assert.strictEqual(cal.tcSize(false), 7);
  assert.strictEqual(cal.tcSize(true), 1);
  const range = days(12);
  const first = cal.tcWindow(range, 0, 7);
  assert.deepStrictEqual(first.days, range.slice(0, 7));
  assert.strictEqual(first.prev, null);
  assert.strictEqual(first.next, 7);
  const second = cal.tcWindow(range, 7, 7);
  assert.deepStrictEqual(second.days, range.slice(7), 'the last page is up to seven days, here five');
  assert.strictEqual(second.prev, 0);
  assert.strictEqual(second.next, null);
  const phone = cal.tcWindow(range, 4, 1);
  assert.deepStrictEqual(phone.days, [range[4]]);
  assert.strictEqual(phone.prev, 3);
  assert.strictEqual(phone.next, 5);
});

test('a window starts inside the range whatever it was asked for, and a range of one day has no step', () => {
  const range = days(5);
  assert.strictEqual(cal.tcWindow(range, 99, 7).from, 0);
  assert.strictEqual(cal.tcWindow(range, -3, 7).from, 0);
  assert.strictEqual(cal.tcWindow(range, 99, 1).from, 4, 'on the phone it stays on the last day');
  const one = cal.tcWindow(['2026-12-16'], 0, 1);
  assert.strictEqual(one.prev, null);
  assert.strictEqual(one.next, null);
  assert.deepStrictEqual(cal.tcWindow([], 0, 7).days, []);
});

test('the window opens on the page of the day a part was sent to, else of today, else the first', () => {
  const range = days(12);
  assert.strictEqual(cal.tcWindowStart(range, '2026-12-16', '2026-12-23', 7), 7, 'the day sent to, on its page');
  assert.strictEqual(cal.tcWindowStart(range, '2026-12-23', null, 7), 7, 'today');
  assert.strictEqual(cal.tcWindowStart(range, '2027-02-01', null, 7), 0, 'neither in the range');
  assert.strictEqual(cal.tcWindowStart(range, '2026-12-20', null, 1), 6, 'on the phone the day itself');
  assert.strictEqual(cal.tcWindowStart(range, '2026-12-20', '2026-12-15', 1), 1, 'the day sent to wins over today');
});

// ---------- the day's layout ----------

test('a note with a length is a block from its time to its end, one without is a chip, both in the card\'s lane', () => {
  const scale = cal.tcScale();
  const lines = linesOf([note('3', '09:00', '1h30m'), note('7', '11:00')]);
  const items = cal.tcLayout(lines, scale);
  assert.strictEqual(items.length, 2);
  const [a, b] = items;
  assert.strictEqual(a.line.note.target, '3');
  assert.strictEqual(a.top, scale.yOf(h(9)));
  assert.strictEqual(a.height, scale.yOf(h(10, 30)) - scale.yOf(h(9)));
  assert.strictEqual(b.top, scale.yOf(h(11)));
  assert.strictEqual(b.height, 20, 'a note with no length is a chip tall');
  assert.deepStrictEqual([a.lanes, b.lanes], [1, 1]);
});

test('notes that overlap go side by side, every one of a run sharing the width', () => {
  const scale = cal.tcScale();
  const lines = linesOf([note('3', '09:00', '2h'), note('7', '09:30', '30m'), note('15', '10:00', '30m'), note('22', '13:00', '15m')]);
  const items = cal.tcLayout(lines, scale);
  const by = Object.fromEntries(items.map((i) => [i.line.note.target, i]));
  assert.deepStrictEqual([by['3'].lane, by['3'].lanes], [0, 2]);
  assert.deepStrictEqual([by['7'].lane, by['7'].lanes], [1, 2]);
  assert.deepStrictEqual([by['15'].lane, by['15'].lanes], [1, 2], 'a lane an item has left is taken again');
  assert.deepStrictEqual([by['22'].lane, by['22'].lanes], [0, 1]);
});

test('a note by a handle that only marks the card is a mark: a chip tall, whatever its duration says', () => {
  const scale = cal.tcScale();
  const lines = linesOf([note('3', '09:00', '3h', { by: '@afk' })], { marks: ['@afk'] });
  const [item] = cal.tcLayout(lines, scale);
  assert.strictEqual(item.line.marksOnly, true);
  assert.strictEqual(item.height, 20);
  assert.strictEqual(item.mark, true);
});

test('a note with no time is not in the grid, and an ignored one is not in the lines at all', () => {
  const lines = linesOf([note('3', null, '30m'), note('7', '10:00', '1h', { audit: 'ignored' }), note('15', '10:00', '1h')]);
  assert.deepStrictEqual(cal.tcLayout(lines, cal.tcScale()).map((i) => i.line.note.target), ['15']);
  assert.deepStrictEqual(cal.tcUntimed(lines).map((l) => l.note.target), ['3']);
});

test('a note near the end of the day keeps its chip inside the grid', () => {
  const scale = cal.tcScale();
  const [item] = cal.tcLayout(linesOf([note('3', '23:55')], { ranges: null }), scale);
  assert.ok(item.top + item.height <= scale.total);
});

// ---------- an edge of a note ----------

test('the top edge of a note moves its time and keeps its end, the bottom edge sets its duration', () => {
  const [line] = linesOf([note('3', '10:00', '1h')]);
  assert.deepStrictEqual(cal.tcEdgeFields(line, 'start', h(9, 30)), { at: '09:30', duration: '1h30m' });
  assert.deepStrictEqual(cal.tcEdgeFields(line, 'end', h(11, 30)), { duration: '1h30m' });
  assert.strictEqual(cal.tcEdgeFields(line, 'end', h(11)), null, 'an edge back where it was writes nothing');
  assert.deepStrictEqual(cal.tcEdgeFields(line, 'end', h(10, 5)), { duration: '15m' }, 'a note keeps at least a quarter hour');
});

test('a note with no length gets one from its bottom edge, and from its top edge when that goes up', () => {
  const [line] = linesOf([note('3', '10:00')]);
  assert.deepStrictEqual(cal.tcEdgeFields(line, 'end', h(11)), { duration: '1h' });
  assert.deepStrictEqual(cal.tcEdgeFields(line, 'start', h(9)), { at: '09:00', duration: '1h' });
  assert.strictEqual(cal.tcEdgeFields(line, 'start', h(10, 30)), null);
});

test('a dragged edge lands where the regular Calendar would put it', () => {
  const [line] = linesOf([note('3', '10:00', '1h')]);
  assert.strictEqual(cal.tcEdgeTarget(line, 'end', h(12)), h(12));
  assert.strictEqual(cal.tcEdgeTarget(line, 'end', h(10)), h(10, 15), 'a quarter hour at least');
  assert.strictEqual(cal.tcEdgeTarget(line, 'start', h(11)), h(10, 45), 'its top edge stops a quarter hour above its end');
  const [mark] = linesOf([note('3', '10:00', null, { by: '@afk' })], { marks: ['@afk'] });
  assert.strictEqual(cal.tcEdgeTarget(mark, 'end', h(12)), null);
});

test('a mark and a note with no time have no edges', () => {
  const [mark] = linesOf([note('3', '10:00', null, { by: '@afk' })], { marks: ['@afk'] });
  assert.strictEqual(cal.tcEdgeFields(mark, 'end', h(11)), null);
  assert.strictEqual(cal.tcEdges(mark), false);
  const [untimed] = linesOf([note('3', null, '30m')]);
  assert.strictEqual(cal.tcEdgeFields(untimed, 'end', h(11)), null);
  const [plain] = linesOf([note('3', '10:00', '30m')]);
  assert.strictEqual(cal.tcEdges(plain), true);
});

// ---------- the filled spans ----------

test('a filled span after its note has its far edge at the bottom, one before it at the top', () => {
  const [after] = linesOf([note('3', '09:00'), note('7', '11:00')]);
  const spans = cal.tcSpans(after);
  assert.deepStrictEqual(spans.map((s) => [s.from, s.to, s.side, s.edge, s.far]), [[h(9), h(11), 'after', 'end', h(11)]]);
  const [, before] = linesOf([note('3', '09:00'), note('7', '11:00')], { mode: 'before' });
  assert.deepStrictEqual(cal.tcSpans(before).map((s) => [s.from, s.to, s.side, s.edge, s.far]), [[h(9), h(11), 'before', 'start', h(9)]]);
});

test('with both, a note has a span after it and one before it, and work time cuts a span into pieces', () => {
  const lines = linesOf([note('3', '10:00'), note('7', '14:00')], { mode: 'both', fill: 'all' });
  const sides = (line) => cal.tcSpans(line).map((s) => `${s.side}:${s.from}-${s.to}`);
  assert.deepStrictEqual(sides(lines[0]), [`before:${h(9)}-${h(10)}`, `after:${h(10)}-${h(12)}`, `after:${h(13)}-${h(14)}`]);
  assert.deepStrictEqual(sides(lines[1]), [`after:${h(14)}-${h(17)}`]);
});

test('dragging the far edge of a span after its note gives the note a duration up to there', () => {
  const [line] = linesOf([note('3', '09:00'), note('7', '11:00')]);
  const [span] = cal.tcSpans(line);
  assert.deepStrictEqual(cal.tcSpanFields(line, span, h(11, 30)), { duration: '2h30m' });
  assert.deepStrictEqual(cal.tcSpanFields(line, span, h(10)), { duration: '1h' }, 'dragged back inside the span, the note logs part of it');
  assert.strictEqual(cal.tcSpanFields(line, span, h(9)), null, 'an edge back at the note\'s time writes nothing');
});

test('dragging the far edge of a span before its note moves the note\'s time up to there and keeps its end', () => {
  const lines = linesOf([note('3', '09:00'), note('7', '11:00')], { mode: 'before' });
  const [span] = cal.tcSpans(lines[1]);
  assert.deepStrictEqual(cal.tcSpanFields(lines[1], span, h(10)), { at: '10:00', duration: '1h' });
  assert.deepStrictEqual(cal.tcSpanFields(lines[1], span, h(9)), { at: '09:00', duration: '2h' });
});

test('a written duration with a span after it grows or shrinks from the far edge of that span', () => {
  const lines = linesOf([note('3', '09:00', '1h'), note('7', '12:00')], { fill: 'all' });
  const [span] = cal.tcSpans(lines[0]);
  assert.strictEqual(span.from, h(10));
  assert.deepStrictEqual(cal.tcSpanFields(lines[0], span, h(11)), { duration: '2h' });
});

test('a mark\'s filled span is not logged by a drag: its duration would be ignored', () => {
  const lines = linesOf([note('3', '09:00', null, { by: '@afk' }), note('7', '11:00')], { marks: ['@afk'] });
  const spans = cal.tcSpans(lines[0]);
  assert.strictEqual(spans.length, 1);
  assert.strictEqual(spans[0].logs, false);
  assert.strictEqual(cal.tcSpanFields(lines[0], spans[0], h(10)), null);
});

test('a line with nothing filled has no spans', () => {
  const [line] = linesOf([note('3', '09:00', '1h')], { fill: 'never' });
  assert.deepStrictEqual(cal.tcSpans(line), []);
});

// ---------- the red lines ----------

test('a day\'s lines are the start and the end of each of its ranges, and what is outside them is off', () => {
  const lines = cal.tcWorkLines(USUAL, USUAL, false);
  assert.deepStrictEqual(lines.lines.map((l) => [l.i, l.end, l.min, l.moved]), [[0, 0, h(9), false], [0, 1, h(12), false], [1, 0, h(13), false], [1, 1, h(17), false]]);
  assert.deepStrictEqual(lines.ghosts, []);
  assert.deepStrictEqual(lines.off, [[0, h(9)], [h(12), h(13)], [h(17), h(24)]]);
});

test('a changed day marks the lines that differ and keeps the usual ones it left as dashed ghosts', () => {
  const changed = [[h(9), h(12)], [h(13), h(16)]];
  const out = cal.tcWorkLines(changed, USUAL, true);
  assert.deepStrictEqual(out.lines.filter((l) => l.moved).map((l) => l.min), [h(16)]);
  assert.deepStrictEqual(out.ghosts.map((g) => g.min), [h(17)]);
  assert.strictEqual(cal.tcWorkLines(USUAL, USUAL, true).ghosts.length, 0, 'a usual line another line sits on is no ghost');
});

test('a day with no work time has no lines, and all of it is off', () => {
  const out = cal.tcWorkLines([], USUAL, true);
  assert.deepStrictEqual(out.lines, []);
  assert.deepStrictEqual(out.off, [[0, h(24)]]);
  assert.deepStrictEqual(out.ghosts.map((g) => g.min), [h(9), h(12), h(13), h(17)]);
});

test('a dragged line stops at its neighbours on the quarter hour, and the two lunch lines may meet', () => {
  assert.deepStrictEqual(cal.tcLineDrag(USUAL, 1, 1, h(16, 40)), [[h(9), h(12)], [h(13), h(16, 45)]]);
  assert.deepStrictEqual(cal.tcLineDrag(USUAL, 1, 1, h(12, 20)), [[h(9), h(12)], [h(13), h(13, 15)]], 'a range keeps a step');
  assert.deepStrictEqual(cal.tcLineDrag(USUAL, 0, 1, h(14)), [[h(9), h(13)], [h(13), h(17)]], 'the end of the morning stops at the start of the afternoon');
});

test('a drop joins ranges that meet, and a day equal to its usual hours is no change at all', () => {
  const met = cal.tcLineDrag(USUAL, 0, 1, h(14));
  assert.deepStrictEqual(cal.tcLineDrop(met, USUAL), { ranges: [[h(9), h(17)]], send: [[h(9), h(17)]] }, 'no lunch');
  assert.deepStrictEqual(cal.tcLineDrop(cal.tcLineDrag(USUAL, 1, 1, h(16)), USUAL).send, [[h(9), h(12)], [h(13), h(16)]]);
  assert.deepStrictEqual(cal.tcLineDrop(USUAL, USUAL), { ranges: USUAL, send: null });
});

test('the arrow keys move a line a quarter hour, and a line already at its limit moves no more', () => {
  assert.deepStrictEqual(cal.tcLineKey(USUAL, 1, 1, 'ArrowUp'), [[h(9), h(12)], [h(13), h(16, 45)]]);
  assert.deepStrictEqual(cal.tcLineKey(USUAL, 1, 1, 'ArrowLeft'), [[h(9), h(12)], [h(13), h(16, 45)]]);
  assert.deepStrictEqual(cal.tcLineKey(USUAL, 1, 1, 'ArrowDown'), [[h(9), h(12)], [h(13), h(17, 15)]]);
  assert.deepStrictEqual(cal.tcLineKey(USUAL, 0, 0, 'ArrowRight'), [[h(9, 15), h(12)], [h(13), h(17)]]);
  assert.strictEqual(cal.tcLineKey(USUAL, 1, 1, 'a'), null);
  assert.strictEqual(cal.tcLineKey([[0, h(1)]], 0, 0, 'ArrowUp'), null, 'the start of the day');
  assert.strictEqual(cal.tcLineKey([[h(23), h(24)]], 0, 1, 'ArrowDown'), null, 'the end of the day');
  assert.deepStrictEqual(cal.tcLineKey([[h(9), h(12)], [h(12, 15), h(17)]], 0, 1, 'ArrowDown'), [[h(9), h(17)]], 'the lunch lines met: no lunch');
});

test('a day with none gets the usual hours of the week it is in, whatever weekday it is', () => {
  const workTime = { hours: [{ from: '2026-12-14', usual: [[h(8), h(16)]], days: [1, 2, 3, 4, 5], own: { 5: [[h(8), h(12)]] } }], changed: {} };
  assert.deepStrictEqual(cal.tcUsualHours(workTime, '2026-12-19'), [[h(8), h(16)]], 'a Saturday is not worked, the usual hours are the entry\'s');
  assert.deepStrictEqual(cal.tcUsualHours(workTime, '2026-12-18'), [[h(8), h(16)]], 'a Friday with its own hours: the usual ones, not those');
  assert.deepStrictEqual(cal.tcUsualHours(null, '2026-12-19'), USUAL, 'no hours kept: the default ones');
  const later = { hours: [{ from: '2026-12-14', usual: [[h(8), h(16)]], days: [1, 2, 3, 4, 5], own: {} }, { from: '2026-12-21', usual: [[h(10), h(18)]], days: [1, 2, 3, 4, 5], own: {} }], changed: {} };
  assert.deepStrictEqual(cal.tcUsualHours(later, '2026-12-19'), [[h(8), h(16)]]);
  assert.deepStrictEqual(cal.tcUsualHours(later, '2026-12-20'), [[h(8), h(16)]], 'the Sunday that ends the week of the 14th');
  assert.deepStrictEqual(cal.tcUsualHours(later, '2026-12-26'), [[h(10), h(18)]], 'the week of the 21st');
});

// ---------- the words ----------

test('a day\'s messages say which day, what it reads now and that it is this day only', () => {
  assert.strictEqual(cal.tcSayDay('2026-12-17', [[h(9), h(12)]]), 'Thu 17 Dec: 09:00 to 12:00. This day only.');
  assert.strictEqual(cal.tcSayDay('2026-12-17', USUAL), 'Thu 17 Dec: 09:00 to 12:00, 13:00 to 17:00. This day only.');
  assert.strictEqual(cal.tcSayDay('2026-12-17', []), 'Thu 17 Dec: no work time. This day only.');
  assert.strictEqual(cal.tcSayBack('2026-12-17', USUAL), 'Thu 17 Dec is back to its usual hours: 09:00 to 12:00, 13:00 to 17:00.');
  assert.strictEqual(cal.tcSayBack('2026-12-19', []), 'Sat 19 Dec is back to its usual hours: no work time.');
  assert.strictEqual(cal.tcSayAdd('2026-12-19'), 'Sat 19 Dec has your usual hours. This day only.');
});

test('a note saved says its day and its time, and its length when it has one', () => {
  assert.strictEqual(cal.tcSayNote({ day: DAY, at: '09:00', duration: '1h' }, { duration: '1h30m' }), 'Note saved: Wed 16 Dec 09:00 to 10:30.');
  assert.strictEqual(cal.tcSayNote({ day: DAY, at: '09:00', duration: '1h' }, { at: '08:30', duration: '1h30m' }), 'Note saved: Wed 16 Dec 08:30 to 10:00.');
  assert.strictEqual(cal.tcSayNote({ day: DAY, at: '09:00', duration: null }, { day: '2026-12-17', at: '10:15' }), 'Note saved: Thu 17 Dec 10:15.', 'a note moved to another day says that day');
});

// ---------- colour and totals ----------

test('a card has one colour from the page\'s palette, the same every time, and a note about nothing has none', () => {
  const slot = cal.tcColorSlot('7');
  assert.match(slot, /^[a-h]$/);
  assert.strictEqual(cal.tcColorSlot('7'), slot);
  assert.strictEqual(cal.tcColorSlot('#7'), slot, 'with or without its #');
  assert.strictEqual(cal.tcColorSlot(''), null);
  assert.strictEqual(cal.tcColorSlot(null), null);
});

test('a day that is changed is one with a change on file, however alike its hours are to the usual', () => {
  const workTime = { hours: [], changed: { '2026-12-17': USUAL } };
  assert.strictEqual(cal.tcDayChanged(workTime, '2026-12-17'), true);
  assert.strictEqual(cal.tcDayChanged(workTime, '2026-12-16'), false);
  assert.strictEqual(cal.tcDayChanged(null, '2026-12-16'), false);
  assert.ok(work.workRanges(workTime, '2026-12-17'));
});

test('dragging the far edge of a span that goes on after lunch logs the filled time up to there, not the lunch hour', () => {
  const [line] = linesOf([note('7', '10:30')]);
  assert.deepStrictEqual(cal.tcSpans(line).map((s) => [s.from, s.to]), [[h(10, 30), h(12)], [h(13), h(17)]]);
  const after = cal.tcSpans(line)[1];
  assert.deepStrictEqual(cal.tcSpanFields(line, after, h(13, 30)), { duration: '2h' }, '1h30m before lunch and half an hour after it');
  assert.deepStrictEqual(cal.tcSpanFields(line, after, h(14)), { duration: '2h30m' });
  assert.deepStrictEqual(cal.tcSpanFields(line, cal.tcSpans(line)[0], h(11, 30)), { duration: '1h' }, 'before lunch nothing is skipped');
  assert.deepStrictEqual(cal.tcSpanFields(line, after, h(12, 30)), { duration: '1h30m' }, 'a drop in the lunch hour logs up to the start of it');
});

test('a note that logged time already adds the filled time after it, and a span before it adds what lies after the drop', () => {
  const [line] = linesOf([note('7', '11:00', '30m')], { fill: 'all' });
  const after = cal.tcSpans(line).find((s) => s.side === 'after' && s.from >= h(13));
  assert.deepStrictEqual(cal.tcSpanFields(line, after, h(14)), { duration: '2h' }, '30m written, 30m filled before lunch, 1h after it');
  const lines = linesOf([note('3', '09:00'), note('7', '14:00')], { mode: 'before' });
  const before = cal.tcSpans(lines[1]);
  assert.deepStrictEqual(cal.tcSpanFields(lines[1], before[0], h(11)), { at: '11:00', duration: '2h' }, '11:00 to 12:00 and 13:00 to 14:00');
});

test('a red line is covered by a note over the place it is taken by, on the side outside the work time only', () => {
  const scale = cal.tcScale();
  const end = { end: 1, min: 720 };
  const start = { end: 0, min: 780 };
  const item = (from, to) => ({ top: scale.yOf(from), height: scale.yOf(to) - scale.yOf(from) });
  assert.strictEqual(cal.tcLineCovered([item(712, 735)], end, scale, 13), true, 'a note across the line');
  assert.strictEqual(cal.tcLineCovered([item(660, 720)], end, scale, 13), false, 'a note that ends on the end line');
  assert.strictEqual(cal.tcLineCovered([item(722, 740)], end, scale, 13), true, 'a note just below the end line');
  assert.strictEqual(cal.tcLineCovered([item(780, 840)], start, scale, 13), false, 'a note that starts on the start line');
  assert.strictEqual(cal.tcLineCovered([item(750, 772)], start, scale, 13), true, 'a note just above the start line');
  assert.strictEqual(cal.tcLineCovered([], end, scale, 13), false);
});
