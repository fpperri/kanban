const { test } = require('node:test');
const assert = require('node:assert');
const e = require('../../plugin/skills/web/web/work-time-edit');

// The rules of the gear's hours editor (work-time-edit.js), pure: which week the editor shows and saves
// from, each edit of the usual hours as a rule on one entry, the words each change says, how typed times
// read, and the look a browser keeps. The editor drawn is the `time-hours` scenario.

const h = (hh, mm = 0) => hh * 60 + mm;
const USUAL = [[h(9), h(12)], [h(13), h(17)]];
const FRIDAY = [[h(9), h(12)]];
const entry = (over = {}) => ({ usual: USUAL, days: [1, 2, 3, 4, 5], own: {}, ...over });
const apply = (en, op) => e.hoursApply(en, op);

test('the week an editor saves from is the Monday of the day it is on', () => {
  assert.strictEqual(e.hoursMonday('2026-12-16'), '2026-12-14');
  assert.strictEqual(e.hoursMonday('2026-12-14'), '2026-12-14');
  assert.strictEqual(e.hoursMonday('2026-12-20'), '2026-12-14');
  assert.strictEqual(e.hoursMonday('2026-12-21'), '2026-12-21');
  assert.strictEqual(e.hoursMonday('soon'), null);
});

test('the entry shown is the one that holds this week: the last that started by then, the oldest when none had', () => {
  const wt = { hours: [
    { from: '2026-11-30', usual: [[h(8), h(16)]], days: [1, 2, 3], own: { 3: [[h(8), h(12)]] } },
    { from: '2026-12-14', usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: FRIDAY } },
    { from: '2026-12-28', usual: [[h(7), h(15)]], days: [1], own: {} },
  ] };
  assert.deepStrictEqual(e.hoursHeld(wt, '2026-12-14'), { usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: FRIDAY } });
  assert.deepStrictEqual(e.hoursHeld(wt, '2026-12-21'), { usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: FRIDAY } });
  assert.deepStrictEqual(e.hoursHeld(wt, '2026-12-07'), { usual: [[h(8), h(16)]], days: [1, 2, 3], own: { 3: [[h(8), h(12)]] } });
  assert.deepStrictEqual(e.hoursHeld(wt, '2026-11-02'), { usual: [[h(8), h(16)]], days: [1, 2, 3], own: { 3: [[h(8), h(12)]] } }, 'the oldest holds for earlier weeks too');
  assert.deepStrictEqual(e.hoursHeld(wt, '2026-12-28'), { usual: [[h(7), h(15)]], days: [1], own: {} });
});

test('with no hours, or none that read, the entry shown is the default week', () => {
  for (const wt of [null, undefined, {}, { hours: [] }, { hours: [{ from: 'soon', usual: USUAL }] }]) {
    assert.deepStrictEqual(e.hoursHeld(wt, '2026-12-14'), { usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }, JSON.stringify(wt));
  }
});

test('the entry shown is a copy: editing it leaves the page\'s hours as they were', () => {
  const wt = { hours: [{ from: '2026-12-14', usual: USUAL, days: [1, 2, 5], own: { 5: FRIDAY } }] };
  const held = e.hoursHeld(wt, '2026-12-14');
  held.usual[0][0] = 1;
  held.days.push(4);
  held.own[5][0][0] = 2;
  assert.deepStrictEqual(wt.hours[0], { from: '2026-12-14', usual: USUAL, days: [1, 2, 5], own: { 5: FRIDAY } });
});

test('the page says past weeks stay as they were only when hours from an earlier week exist', () => {
  const none = e.hoursPastLine({ hours: [] }, '2026-12-14');
  const same = e.hoursPastLine({ hours: [{ from: '2026-12-14', usual: USUAL }] }, '2026-12-14');
  const later = e.hoursPastLine({ hours: [{ from: '2026-12-21', usual: USUAL }] }, '2026-12-14');
  const earlier = e.hoursPastLine({ hours: [{ from: '2026-12-07', usual: USUAL }] }, '2026-12-14');
  const midWeek = e.hoursPastLine({ hours: [{ from: '2026-12-10', usual: USUAL }] }, '2026-12-14');
  assert.strictEqual(earlier, 'What you set here repeats every week, from this week on. Past weeks stay as they were.');
  assert.strictEqual(midWeek, earlier, 'an entry written for a day of the week before holds from that week\'s Monday');
  for (const line of [none, same, later]) assert.strictEqual(line, 'What you set here repeats every week, from this week on. These are the first hours you set, so past weeks use them too.');
  assert.strictEqual(e.hoursPastLine(null, '2026-12-14'), none);
});

test('the first hours ever set add their own sentence to what a change says, and later ones do not', () => {
  assert.strictEqual(e.hoursSay('Every Friday: 09:00 to 12:00', false), 'Every Friday: 09:00 to 12:00. Repeats every week.');
  assert.strictEqual(e.hoursSay('Usual hours: 08:00 to 12:00, 13:00 to 17:00', true), 'Usual hours: 08:00 to 12:00, 13:00 to 17:00. Repeats every week. These are the first hours you set, so past weeks use them too.');
  assert.strictEqual(e.hoursFirst({ hours: [] }, '2026-12-14'), true);
  assert.strictEqual(e.hoursFirst({ hours: [{ from: '2026-12-07', usual: USUAL }] }, '2026-12-14'), false);
});

test('the start, the end and the lunch set the usual ranges', () => {
  let r = apply(entry(), { do: 'quick', set: { from: h(8) } });
  assert.deepStrictEqual(r.entry.usual, [[h(8), h(12)], [h(13), h(17)]]);
  assert.strictEqual(r.said, 'Usual hours: 08:00 to 12:00, 13:00 to 17:00');
  r = apply(entry(), { do: 'quick', set: { to: h(18) } });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(12)], [h(13), h(18)]]);
  r = apply(entry(), { do: 'quick', set: { lunch: false } });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(17)]]);
  assert.strictEqual(r.said, 'Usual hours: 09:00 to 17:00');
  r = apply(entry({ usual: [[h(9), h(17)]] }), { do: 'quick', set: { lunch: true } });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(12)], [h(13), h(17)]]);
  r = apply(entry(), { do: 'quick', set: { lunchFrom: h(12, 30), lunchTo: h(13, 30) } });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(12, 30)], [h(13, 30), h(17)]]);
});

test('a start after the end, or a lunch outside the hours, is refused in words and changes nothing', () => {
  const en = entry();
  assert.match(apply(en, { do: 'quick', set: { from: h(18) } }).problem, /Lunch sits inside your hours, and each end is after its start/);
  assert.match(apply(en, { do: 'quick', set: { lunchTo: h(18) } }).problem, /Lunch sits inside your hours/);
  assert.match(apply(en, { do: 'quick', set: { lunchFrom: h(13), lunchTo: h(12) } }).problem, /Lunch sits inside your hours/);
  assert.match(apply(entry({ usual: [[h(9), h(17)]] }), { do: 'quick', set: { to: h(8) } }).problem, /The end is after the start/);
  assert.deepStrictEqual(en, entry());
});

test('an edit that changes nothing says so, so nothing is saved', () => {
  assert.deepStrictEqual(apply(entry(), { do: 'quick', set: { from: h(9) } }), { same: true });
  assert.deepStrictEqual(apply(entry(), { do: 'day', weekday: 3, on: true }), { same: true });
  assert.deepStrictEqual(apply(entry(), { do: 'back', weekday: 3 }), { same: true });
});

test('a weekday is turned on or off; off, it forgets its own hours', () => {
  let r = apply(entry(), { do: 'day', weekday: 6, on: true });
  assert.deepStrictEqual(r.entry.days, [1, 2, 3, 4, 5, 6]);
  assert.strictEqual(r.said, 'Days you work: Mon, Tue, Wed, Thu, Fri, Sat');
  r = apply(entry({ own: { 5: FRIDAY } }), { do: 'day', weekday: 5, on: false });
  assert.deepStrictEqual(r.entry.days, [1, 2, 3, 4]);
  assert.deepStrictEqual(r.entry.own, {});
  assert.strictEqual(r.said, 'Days you work: Mon, Tue, Wed, Thu');
  r = apply(entry({ days: [1] }), { do: 'day', weekday: 1, on: false });
  assert.deepStrictEqual(r.entry.days, []);
  assert.strictEqual(r.said, 'Days you work: no days');
  r = apply(entry({ days: [1, 3, 5] }), { do: 'day', weekday: 0, on: true });
  assert.deepStrictEqual(r.entry.days, [1, 3, 5, 0]);
  assert.strictEqual(r.said, 'Days you work: Mon, Wed, Fri, Sun', 'a week runs Monday to Sunday');
  assert.strictEqual(apply(entry({ days: [1, 2, 3, 4, 5] }), { do: 'day', weekday: 6, on: true }).entry.days.join(), '1,2,3,4,5,6');
});

test('Monday to Friday is said as a range of days, and any other set of weekdays by name, a week running Monday to Sunday', () => {
  assert.strictEqual(e.hoursDaysWords([1, 2, 3, 4, 5]), 'Monday to Friday');
  assert.strictEqual(e.hoursDaysWords([5, 1, 4, 3, 2]), 'Monday to Friday');
  assert.strictEqual(e.hoursDaysWords([0, 6, 1]), 'Mon, Sat, Sun');
  assert.strictEqual(e.hoursDaysWords([]), 'no days');
});

test('typing a time into a range changes that one end, and a weekday that followed the usual hours gets hours of its own', () => {
  let r = apply(entry(), { do: 'time', key: 'usual', i: 0, end: 0, to: h(8, 30) });
  assert.deepStrictEqual(r.entry.usual, [[h(8, 30), h(12)], [h(13), h(17)]]);
  assert.strictEqual(r.said, 'Usual hours: 08:30 to 12:00, 13:00 to 17:00');
  r = apply(entry(), { do: 'time', key: 5, i: 1, end: 1, to: h(16) });
  assert.deepStrictEqual(r.entry.own, { 5: [[h(9), h(12)], [h(13), h(16)]] });
  assert.deepStrictEqual(r.entry.usual, USUAL);
  assert.strictEqual(r.said, 'Every Friday: 09:00 to 12:00, 13:00 to 16:00');
  r = apply(entry({ own: { 5: FRIDAY } }), { do: 'time', key: 5, i: 0, end: 1, to: h(13) });
  assert.deepStrictEqual(r.entry.own, { 5: [[h(9), h(13)]] });
});

test('a typed time that breaks the rules of a day is refused with the rule\'s words', () => {
  const en = entry();
  assert.match(apply(en, { do: 'time', key: 'usual', i: 0, end: 1, to: h(8) }).problem, /ends before it starts/);
  assert.match(apply(en, { do: 'time', key: 'usual', i: 0, end: 1, to: h(13) }).problem, /not after the range before it ends/);
  assert.match(apply(en, { do: 'time', key: 'usual', i: 1, end: 0, to: h(11) }).problem, /not after the range before it ends/);
  assert.match(apply(en, { do: 'time', key: 'usual', i: 1, end: 1, to: h(25) }).problem, /between 00:00 and 24:00/);
  assert.deepStrictEqual(en, entry());
});

test('a drag or an arrow key moves one end on the fifteen minutes nearest, stopping at its neighbours', () => {
  assert.deepStrictEqual(apply(entry(), { do: 'move', key: 'usual', i: 0, end: 1, to: h(11, 55) }), { same: true }, 'the nearest quarter is where it was');
  let r = apply(entry(), { do: 'move', key: 'usual', i: 0, end: 1, to: h(11) });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(11)], [h(13), h(17)]]);
  assert.strictEqual(r.said, 'Usual hours: 09:00 to 11:00, 13:00 to 17:00');
  r = apply(entry(), { do: 'move', key: 'usual', i: 1, end: 0, to: h(6) });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(17)]], 'the lunch closes: the two ranges are one');
  r = apply(entry(), { do: 'move', key: 5, i: 1, end: 1, to: h(16) });
  assert.deepStrictEqual(r.entry.own, { 5: [[h(9), h(12)], [h(13), h(16)]] });
});

test('an arrow key moves an end by a quarter hour from where it is when the change is made', () => {
  const r = apply(entry(), { do: 'move', key: 'usual', i: 0, end: 1, by: -15 });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(11, 45)], [h(13), h(17)]]);
  assert.deepStrictEqual(apply(r.entry, { do: 'move', key: 'usual', i: 0, end: 1, by: -15 }).entry.usual, [[h(9), h(11, 30)], [h(13), h(17)]]);
  assert.deepStrictEqual(apply(entry(), { do: 'move', key: 'usual', i: 0, end: 0, by: -15 }).entry.usual, [[h(8, 45), h(12)], [h(13), h(17)]]);
});

test('a range of the usual hours cannot shrink to nothing: it keeps a quarter hour', () => {
  const r = apply(entry({ usual: [[h(9), h(10)]] }), { do: 'move', key: 'usual', i: 0, end: 1, to: h(8) });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(9, 15)]]);
});

test('+ adds a range where there is room: an hour after the last, else before the first, else in the widest break', () => {
  let r = apply(entry({ usual: [[h(9), h(12)]] }), { do: 'add', key: 'usual' });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(12)], [h(13), h(14)]]);
  assert.strictEqual(r.said, 'Usual hours: 09:00 to 12:00, 13:00 to 14:00');
  r = apply(entry({ usual: [[h(6), h(22)]] }), { do: 'add', key: 'usual' });
  assert.match(r.problem, /no room for another range/i);
  r = apply(entry(), { do: 'add', key: 5 });
  assert.deepStrictEqual(r.entry.own, { 5: [[h(9), h(12)], [h(13), h(17)], [h(18), h(19)]] });
  assert.strictEqual(r.said, 'Every Friday: 09:00 to 12:00, 13:00 to 17:00, 18:00 to 19:00');
});

test('+ on a weekday that is off turns it on with 09:00 to 12:00', () => {
  const r = apply(entry(), { do: 'add', key: 6 });
  assert.deepStrictEqual(r.entry.days, [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(r.entry.own, { 6: [[h(9), h(12)]] });
  assert.strictEqual(r.said, 'Every Saturday: 09:00 to 12:00');
});

test('removing a range leaves the others, a weekday\'s last one makes it a day off, and the usual hours keep one', () => {
  let r = apply(entry(), { do: 'drop', key: 'usual', i: 1 });
  assert.deepStrictEqual(r.entry.usual, [[h(9), h(12)]]);
  assert.strictEqual(r.said, 'Usual hours: 09:00 to 12:00');
  r = apply(entry({ usual: [[h(9), h(12)]] }), { do: 'drop', key: 'usual', i: 0 });
  assert.match(r.problem, /usual hours need one range/);
  r = apply(entry(), { do: 'drop', key: 3, i: 1 });
  assert.deepStrictEqual(r.entry.own, { 3: [[h(9), h(12)]] });
  assert.strictEqual(r.said, 'Every Wednesday: 09:00 to 12:00');
  r = apply(entry({ own: { 5: FRIDAY } }), { do: 'drop', key: 5, i: 0 });
  assert.deepStrictEqual(r.entry.days, [1, 2, 3, 4]);
  assert.deepStrictEqual(r.entry.own, {});
  assert.strictEqual(r.said, 'Every Friday: no work time');
  assert.deepStrictEqual(apply(entry(), { do: 'drop', key: 2, i: 7 }), { same: true });
});

test('back to usual hours drops a weekday\'s own hours and says what the hours are now', () => {
  const r = apply(entry({ own: { 5: FRIDAY } }), { do: 'back', weekday: 5 });
  assert.deepStrictEqual(r.entry.own, {});
  assert.strictEqual(r.said, 'Every Friday: back to usual hours, 09:00 to 12:00, 13:00 to 17:00');
});

test('every edit leaves a copy: the entry that came in is as it was', () => {
  const en = entry({ own: { 5: FRIDAY } });
  const was = JSON.stringify(en);
  for (const op of [
    { do: 'quick', set: { from: h(8) } }, { do: 'day', weekday: 6, on: true }, { do: 'time', key: 5, i: 0, end: 1, to: h(11) },
    { do: 'move', key: 'usual', i: 0, end: 1, to: h(11) }, { do: 'add', key: 'usual' }, { do: 'drop', key: 5, i: 0 }, { do: 'back', weekday: 5 },
  ]) apply(en, op);
  assert.strictEqual(JSON.stringify(en), was);
});

test('the request an entry makes is the hours from the Monday, in the shape the route takes', () => {
  assert.deepStrictEqual(e.hoursBody('2026-12-14', entry({ own: { 5: FRIDAY }, days: [5, 1, 2, 3, 4] })), { from: '2026-12-14', usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: FRIDAY } });
  assert.deepStrictEqual(e.hoursBody('2026-12-14', entry({ days: [1, 2], own: { 5: FRIDAY } })).own, {}, 'hours of a weekday that is not worked are not sent');
});

test('the ranges of a weekday are its own, else the usual hours, and none while it is off', () => {
  const en = entry({ own: { 5: FRIDAY }, days: [1, 2, 3, 4, 5, 0] });
  assert.deepStrictEqual(e.hoursRanges(en, 5), FRIDAY);
  assert.deepStrictEqual(e.hoursRanges(en, 2), USUAL);
  assert.deepStrictEqual(e.hoursRanges(en, 6), []);
  assert.deepStrictEqual(e.hoursRanges(en, 'usual'), USUAL);
  assert.strictEqual(e.hoursLabel('usual'), 'Usual hours');
  assert.strictEqual(e.hoursLabel(5), 'Every Friday');
  assert.deepStrictEqual(e.HOURS_WEEK, [1, 2, 3, 4, 5, 6, 0]);
});

test('a time a person types reads as hours and minutes, on a phone\'s number pad too', () => {
  const cases = { '09:00': 540, '9:30': 570, '930': 570, '0930': 570, '9': 540, '17': 1020, '24:00': 1440, '24': 1440, '00:00': 0, ' 8:05 ': 485, '9.30': 570, '9h30': 570 };
  for (const [text, minutes] of Object.entries(cases)) assert.strictEqual(e.hoursParseTime(text), minutes, text);
  for (const text of ['', 'late', '25:00', '24:30', '9:75', '12345', '-1', null, undefined]) assert.strictEqual(e.hoursParseTime(text), null, String(text));
});

test('the look, Steps or Week strip, is kept for a board in the browser and starts as Steps', () => {
  const seen = {};
  const storage = { getItem: (k) => (k in seen ? seen[k] : null), setItem: (k, v) => { seen[k] = v; }, removeItem: (k) => { delete seen[k]; } };
  assert.strictEqual(e.hoursLookLoad(storage, 'plan'), 'steps');
  e.hoursLookSave(storage, 'plan', 'strip');
  assert.deepStrictEqual(Object.keys(seen), ['kanban.plan.work-time.look']);
  assert.strictEqual(e.hoursLookLoad(storage, 'plan'), 'strip');
  assert.strictEqual(e.hoursLookLoad(storage, 'other'), 'steps');
  seen['kanban.plan.work-time.look'] = 'carousel';
  assert.strictEqual(e.hoursLookLoad(storage, 'plan'), 'steps');
  e.hoursLookSave(storage, 'plan', 'steps');
  assert.strictEqual(e.hoursLookLoad(storage, 'plan'), 'steps');
  assert.strictEqual(e.hoursLookLoad({ getItem() { throw new Error('blocked'); } }, 'plan'), 'steps');
});

test('a place along the strip reads as minutes of the day, inside the strip\'s scale', () => {
  assert.strictEqual(e.hoursAtX(0.5, 6 * 60, 22 * 60), 14 * 60);
  assert.strictEqual(e.hoursAtX(-1, 6 * 60, 22 * 60), 6 * 60);
  assert.strictEqual(e.hoursAtX(2, 6 * 60, 22 * 60), 22 * 60);
  assert.strictEqual(e.hoursAtX(0.51, 6 * 60, 22 * 60), 850);
});
