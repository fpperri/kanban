const { test } = require('node:test');
const assert = require('node:assert');
const count = require('../../plugin/skills/web/web/time-count');
const audit = require('../../plugin/skills/web/web/time-audit');

const note = (target, at, duration, extra = {}) => ({ target, at, duration: duration || null, by: '@human', audit: null, note: `note on ${target}`, day: '2026-12-14', ...extra });
const DAYS = ['2026-12-14', '2026-12-15'];
const DAY = [[9 * 60, 12 * 60], [13 * 60, 17 * 60]];
const opts = (over = {}) => ({ ranges: DAY, fill: 'never', mode: 'after', by: '', marks: [], now: null, ...over });
const lines = (notes, over = {}) => count.timeCountDay(notes, opts(over));

const only7 = (looks) => looks.filter((k) => k.line.note.target === '7');

test('a note stretched past 2 hours by filling needs a look, a written duration of any length does not', () => {
  const l = { '2026-12-14': lines([note('7', '09:00'), note('3', '13:00', '3h')], { fill: 'open' }) };
  assert.strictEqual(l['2026-12-14'][0].filled, 180, 'the first note fills 09:00 to 12:00 and goes on after the break to 13:00');
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], l, null).map((k) => [k.line.note.target, k.why]), [['7', ['stretched past 2h']]]);
});

test('logged and filled time together decide the stretch, and exactly 2 hours is not past it', () => {
  const exact = { '2026-12-14': lines([note('7', '09:00', '1h'), note('3', '11:00', '15m')], { fill: 'all' }) };
  assert.strictEqual(exact['2026-12-14'][0].logged + exact['2026-12-14'][0].filled, 120);
  assert.deepStrictEqual(only7(audit.timeLooks(['2026-12-14'], exact, null)), [], '1h written then 1h filled is 2h');
  const more = { '2026-12-14': lines([note('7', '09:00', '1h'), note('3', '12:00', '15m')], { fill: 'all' }) };
  assert.deepStrictEqual(only7(audit.timeLooks(['2026-12-14'], more, null)).map((k) => k.why), [['stretched past 2h']], '1h written then 2h filled is 3h');
  const none = { '2026-12-14': lines([note('7', '09:00'), note('3', '10:00', '15m')], { fill: 'open' }) };
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], none, null), []);
});

test('the reasons come in one order: no card, outside work time, stretched', () => {
  const day = { '2026-12-14': count.timeCountDay([note('', '08:00', '15m'), note('3', '18:00', '15m')], opts()) };
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], day, null).map((k) => k.why), [['no card', 'outside work time'], ['outside work time']]);
  const wide = { '2026-12-14': lines([note('', '09:00'), note('3', '16:30')], { fill: 'open' }) };
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], wide, null).map((k) => k.why), [['no card', 'stretched past 2h']]);
});

test('the notes that need a look: one about no card and one outside work time, each once, in day order', () => {
  const l = {
    '2026-12-14': lines([note('3', '09:00', '1h'), note('', '10:00', '30m'), note('7', '03:45', '15m')]),
    '2026-12-15': lines([note('9', '18:00', '1h'), note('', '18:30', '15m')]),
  };
  const looks = audit.timeLooks(DAYS, l, null);
  assert.deepStrictEqual(looks.map((k) => [k.day, k.line.note.at, k.why]), [
    ['2026-12-14', '03:45', ['outside work time']],
    ['2026-12-14', '10:00', ['no card']],
    ['2026-12-15', '18:00', ['outside work time']],
    ['2026-12-15', '18:30', ['no card', 'outside work time']],
  ]);
});

test('a note marked fine has its warnings dismissed, and an ignored one is no line at all', () => {
  const l = { '2026-12-14': lines([note('', '10:00', '30m', { audit: 'fine' }), note('', '11:00', '30m', { audit: 'ignored' }), note('7', '03:45', '15m', { audit: 'fine' })]) };
  assert.deepStrictEqual(audit.timeLooks(DAYS, l, null), []);
});

test('a stretched note marked fine is not listed, and is listed again when it stops being fine', () => {
  const day = (extra) => ({ '2026-12-14': lines([note('7', '09:00', null, extra), note('3', '16:00')], { fill: 'open' }) });
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], day({ audit: 'fine' }), null), []);
  assert.deepStrictEqual(audit.timeLooks(['2026-12-14'], day({}), null).map((k) => k.why), [['stretched past 2h']]);
});

test('with work time off nothing is outside, so only the loose notes need a look', () => {
  const l = { '2026-12-14': count.timeCountDay([note('7', '03:45', '15m'), note('', '10:00', '30m')], { ranges: null }) };
  assert.deepStrictEqual(audit.timeLooks(DAYS, l, null).map((k) => k.why), [['no card']]);
});

test('the looks follow the rows a filter leaves', () => {
  const l = { '2026-12-14': lines([note('', '10:00', '30m'), note('7', '03:45', '15m')]) };
  assert.strictEqual(audit.timeLooks(DAYS, l, new Set(['7'])).length, 1);
  assert.strictEqual(audit.timeLooks(DAYS, l, new Set(['3'])).length, 0);
  assert.strictEqual(audit.timeLooks(DAYS, l, new Set([''])).length, 1);
});

test('the notes already looked at are the fine and the ignored ones, in day and time order, under the same filter', () => {
  const by = {
    '2026-12-14': [note('7', '14:00', '15m', { audit: 'fine' }), note('3', '09:00', '15m'), note('', '10:00', '15m', { audit: 'ignored' })],
    '2026-12-15': [note('9', '08:00', '15m', { audit: 'fine' }), note('3', '', '15m', { audit: 'fine' }), note('3', '07:00', '15m', { audit: 'bogus' })],
  };
  const done = audit.timeLooked(DAYS, by, null);
  assert.deepStrictEqual(done.map((d) => [d.day, d.note.at, d.audit]), [
    ['2026-12-14', '10:00', 'ignored'], ['2026-12-14', '14:00', 'fine'], ['2026-12-15', '08:00', 'fine'], ['2026-12-15', '', 'fine'],
  ]);
  assert.deepStrictEqual(audit.timeLooked(DAYS, by, new Set(['7'])).map((d) => d.note.target), ['7']);
});

test('the badge counts what needs a look in the range, and nothing else', () => {
  const l = { '2026-12-14': lines([note('', '10:00', '30m'), note('7', '03:45', '15m', { audit: 'fine' })]) };
  assert.strictEqual(audit.timeBadge(audit.timeLooks(DAYS, l, null)), 1);
  assert.strictEqual(audit.timeBadge([]), 0);
});

test('the loose notes are the looks that name no card, and the warnings the rest', () => {
  const l = { '2026-12-14': lines([note('', '10:00', '30m'), note('', '03:45', '15m'), note('7', '04:00', '15m'), note('3', '10:00', '15m')]) };
  const looks = audit.timeLooks(DAYS, l, null);
  assert.deepStrictEqual(audit.timeLoose(looks).map((k) => k.line.note.at), ['03:45', '10:00']);
  assert.deepStrictEqual(audit.timeWarnings(looks).map((k) => k.line.note.at), ['04:00']);
});

// ---------- where a number came from ----------

const ledger = (notes, over = {}) => {
  const o = opts(over);
  return audit.timeLedger(notes, count.timeCountDay(notes, o), o);
};
const words = (entries) => entries.map((e) => e.words);

test('a written duration says so', () => {
  const [e] = ledger([note('3', '09:00', '1h30m')]);
  assert.strictEqual(e.words, 'Written duration, 1h30m.');
  assert.deepStrictEqual([e.logged, e.filled, e.counted], [90, 0, true]);
});

test('filled time says where it began and what stopped it: the next note, the end of work time, now', () => {
  const toNext = ledger([note('7', '10:00'), note('3', '11:00', '15m')], { fill: 'open' });
  assert.strictEqual(toNext[0].words, 'Filled 1h, 10:00 to 11:00, up to the next note at 11:00.');
  const toEnd = ledger([note('7', '10:00')], { fill: 'open', ranges: [[9 * 60, 12 * 60]] });
  assert.strictEqual(toEnd[0].words, 'Filled 2h, 10:00 to 12:00, stopped by the end of work time, 12:00.');
  const toNow = ledger([note('7', '10:00')], { fill: 'open', now: 10 * 60 + 40 });
  assert.strictEqual(toNow[0].words, 'Filled 40m, 10:00 to 10:40, stopped by now, 10:40.');
});

test('filled time that crosses a break in work time says it left the break out', () => {
  const [a] = ledger([note('7', '10:30'), note('3', '14:00', '15m')], { fill: 'open' });
  assert.strictEqual(a.filled, 150);
  assert.strictEqual(a.words, 'Filled 2h30m, 10:30 to 12:00 and 13:00 to 14:00, up to the next note at 14:00. Time outside work time is left out.');
});

test('a note with a duration that is also filled says both', () => {
  const [a] = ledger([note('7', '10:00', '30m'), note('3', '11:30', '15m')], { fill: 'all' });
  assert.strictEqual(a.words, 'Written duration, 30m, and 1h filled: 10:30 to 11:30, up to the next note at 11:30.');
});

test('a filled note that stops where work time ends says so', () => {
  const [a] = ledger([note('7', '10:30'), note('3', '17:30', '15m')], { fill: 'open' });
  assert.strictEqual(a.words, 'Filled 5h30m, 10:30 to 12:00 and 13:00 to 17:00, stopped by the end of work time, 17:00. Time outside work time is left out.');
});

test('a note that fills backwards says what it grew back over', () => {
  const [, b] = ledger([note('7', '09:00', '30m'), note('3', '11:00')], { fill: 'open', mode: 'before' });
  assert.strictEqual(b.words, 'Filled 1h30m, 09:30 to 11:00, back to the end of the note before it at 09:30.');
});

test('a note that marks the card has no hours of its own', () => {
  const [m] = ledger([note('7', '10:00', '1h', { by: '@afk' })], { marks: ['@afk'], fill: 'never' });
  assert.strictEqual(m.words, 'Marks the card. It has no hours of its own.');
  const [f] = ledger([note('7', '10:00', '1h', { by: '@afk' }), note('3', '11:00', '15m')], { marks: ['@afk'], fill: 'open' });
  assert.strictEqual(f.words, 'Marks the card. Filled 1h, 10:00 to 11:00, up to the next note at 11:00.');
});

test('a note with nothing to count says why it counts nothing', () => {
  const [a, b] = ledger([note('7', '10:00'), note('3', '', null)], { fill: 'never' });
  assert.strictEqual(a.words, 'No duration, and Fill is off, so it counts 0.');
  assert.strictEqual(b.words, 'No time of day and no duration, so it counts 0.');
  const [c] = ledger([note('7', '10:00'), note('3', '11:00', '15m')], { fill: 'open', ranges: [[11 * 60, 12 * 60]] });
  assert.strictEqual(c.words, 'No duration. It lies outside work time, so nothing was filled and it counts 0.');
});

test('a note with a duration and no time of day counts as written and takes no part in filling', () => {
  const [a] = ledger([note('7', '', '20m')], { fill: 'all' });
  assert.strictEqual(a.words, 'Written duration, 20m. It has no time of day, so it takes no part in filling.');
});

test('the notes that are not counted come after the counted ones, each with its reason', () => {
  const notes = [note('7', '10:00', '30m'), note('3', '09:00', '30m', { audit: 'ignored' }), note('5', '09:30', '30m', { by: '@afk' })];
  const out = ledger(notes, { by: '@human' });
  assert.deepStrictEqual(out.map((e) => [e.note.target, e.counted]), [['7', true], ['3', false], ['5', false]]);
  assert.strictEqual(out[1].words, "Not counted: you chose Don't count.");
  assert.strictEqual(out[2].words, "Not counted: only @human's notes count.");
});

test('a ledger entry carries what made the note need a look, for the tag beside it', () => {
  const out = ledger([note('', '07:00', '15m'), note('7', '10:00', '15m')]);
  assert.deepStrictEqual(out.map((e) => e.why), [['no card', 'outside work time'], []]);
});

// ---------- what a save did to the day ----------

test('a day goes from one total to another when a note is not counted, and keeps it when a note is fine', () => {
  const notes = [note('7', '09:00'), note('3', '10:00', '15m'), note('5', '11:00')];
  const o = opts({ fill: 'open', ranges: [[9 * 60, 12 * 60]] });
  const before = count.timeDayTotal(count.timeCountDay(notes, o));
  assert.strictEqual(before.total, 60 + 15 + 60);
  const ignored = audit.timeAfter(notes, notes[1], 'ignored', o);
  assert.deepStrictEqual([ignored.before, ignored.after], [135, 120 + 60]);
  const fine = audit.timeAfter(notes, notes[1], 'fine', o);
  assert.deepStrictEqual([fine.before, fine.after], [135, 135]);
  assert.strictEqual(audit.timeAfter(notes, notes[1], null, o).after, 135);
});

test('a save says the day\'s total of the cards the filter leaves, not the whole day\'s', () => {
  const notes = [note('7', '09:00', '1h'), note('3', '10:00', '15m'), note('5', '11:00', '20m')];
  const o = opts({ fill: 'open', ranges: [[9 * 60, 12 * 60]] });
  const all = audit.timeAfter(notes, notes[1], 'ignored', o);
  assert.deepStrictEqual([all.before, all.after], [95, 80]);
  const cut = audit.timeAfter(notes, notes[1], 'ignored', o, new Set(['7', '3']));
  assert.deepStrictEqual([cut.before, cut.after], [75, 60]);
  const fine = audit.timeAfter(notes, notes[1], 'fine', o, new Set(['7', '3']));
  assert.deepStrictEqual([fine.before, fine.after], [75, 75]);
});

test('what a save says: the note as it now stands, and what the day\'s total did', () => {
  assert.strictEqual(audit.timeSaid('fine', 'Wed 16 Dec', 135, 135), "Marked as fine. Wed 16 Dec stays at 2h15m.");
  assert.strictEqual(audit.timeSaid('ignored', 'Wed 16 Dec', 135, 180), "Not counted. Wed 16 Dec goes from 2h15m to 3h.");
  assert.strictEqual(audit.timeSaid('ignored', 'Wed 16 Dec', 135, 75), "Not counted. Wed 16 Dec goes from 2h15m to 1h15m.");
  assert.strictEqual(audit.timeSaid(null, 'Wed 16 Dec', 75, 135), 'Put back. Wed 16 Dec goes from 1h15m to 2h15m.');
  assert.strictEqual(audit.timeSaid(null, 'Wed 16 Dec', 135, 135), 'Put back. Wed 16 Dec stays at 2h15m.');
});

test('a day to open: the one asked for, else the first with a look, else today, else the first with notes, else the first', () => {
  const looks = (...days) => days.map((day) => ({ day }));
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'];
  const day = (o) => audit.timeAuditDay({ days, today: '2026-12-16', looks: [], withNotes: [], focusDay: null, ...o });
  assert.strictEqual(day({ focusDay: '2026-12-15' }), '2026-12-15');
  assert.strictEqual(day({ focusDay: '2026-12-30', looks: looks('2026-12-17') }), '2026-12-17');
  assert.strictEqual(day({ looks: looks('2026-12-15', '2026-12-17') }), '2026-12-15');
  assert.strictEqual(day({}), '2026-12-16');
  assert.strictEqual(day({ today: '2026-12-30', withNotes: ['2026-12-17'] }), '2026-12-17');
  assert.strictEqual(day({ today: '2026-12-30' }), '2026-12-14');
  assert.strictEqual(audit.timeAuditDay({ days: [], today: 'x', looks: [], withNotes: [], focusDay: null }), null);
});
