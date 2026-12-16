const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeRoute } = require('../../plugin/skills/web/scripts/route');
const { readWorkTime } = require('../../plugin/skills/web/scripts/work-time-store');
const work = require('../../plugin/skills/web/web/work-time');

// work-time.yaml and POST /api/work-time over a real board folder: the tolerant reader, the surgical writes
// (one entry of hours: or one day of changed:, every other byte kept), the version check and the refusals.

const ON = 'name: t\nlogbook: logbook\ntimeTracking: true\n';
const AM = [[540, 720]];
const FULL_DAY = [[540, 720], [780, 1020]];

function board({ config = ON, file = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-work-time-'));
  if (config !== null) fs.writeFileSync(path.join(dir, 'config.yaml'), config);
  if (file !== null) fs.writeFileSync(path.join(dir, 'work-time.yaml'), file);
  return { dir, route: makeRoute(dir), file: () => fs.readFileSync(path.join(dir, 'work-time.yaml'), 'utf8'), exists: () => fs.existsSync(path.join(dir, 'work-time.yaml')) };
}
const post = (b, body) => b.route('POST', '/api/work-time', body);
const hours = (b) => b.route('GET', '/api/board').body.workTime;

const SAMPLE = [
  '# The hours you work. The Time view stops filling at these.',
  'hours:',
  '  - from: 2026-12-14',
  '    usual: "09:00-12:00, 13:00-17:00"',
  '    days: [mon, tue, wed, thu, fri]',
  '    fri: "09:00-12:00"',
  'changed:',
  '  2026-12-17: "09:00-12:00, 13:00-16:00"',
  '  2026-12-19: none',
  '',
].join('\n');

// --- reading ---------------------------------------------------------------------------

test('the board payload carries the hours of work, null while time tracking is off', () => {
  const on = board({ file: SAMPLE });
  assert.deepStrictEqual(Object.keys(hours(on)), ['hours', 'changed', 'version']);
  assert.deepStrictEqual(hours(on).hours, [{ from: '2026-12-14', usual: FULL_DAY, days: [1, 2, 3, 4, 5], own: { 5: AM } }]);
  assert.deepStrictEqual(hours(on).changed, { '2026-12-17': [[540, 720], [780, 960]], '2026-12-19': [] });
  assert.strictEqual(typeof hours(on).version, 'string');
  assert.strictEqual(board({ config: 'name: t\nlogbook: logbook\n', file: SAMPLE }).route('GET', '/api/board').body.workTime, null);
  assert.strictEqual(board({ config: 'name: t\ntimeTracking: true\n', file: SAMPLE }).route('GET', '/api/board').body.workTime, null, 'no logbook, no Time view');
  assert.strictEqual(board({ config: null, file: SAMPLE }).route('GET', '/api/board').body.workTime, null);
});

test('no file, or one with nothing in it, reads as no entries and no changed days', () => {
  for (const file of [null, '', '# only a comment\n', 'hours:\nchanged:\n']) {
    const b = board({ file });
    assert.deepStrictEqual(hours(b).hours, [], JSON.stringify(file));
    assert.deepStrictEqual(hours(b).changed, {}, JSON.stringify(file));
  }
});

test('the payload feeds web/work-time.js: the entry holds from its week and the changed day beats it', () => {
  const model = hours(board({ file: SAMPLE }));
  assert.deepStrictEqual(work.workRanges(model, '2026-12-15'), FULL_DAY);
  assert.deepStrictEqual(work.workRanges(model, '2026-12-18'), AM, 'Friday has its own hours');
  assert.deepStrictEqual(work.workRanges(model, '2026-12-17'), [[540, 720], [780, 960]]);
  assert.deepStrictEqual(work.workRanges(model, '2026-12-19'), []);
  assert.deepStrictEqual(work.workRanges(model, '2026-12-20'), [], 'Sunday is not a day worked');
});

test('a hand-written file is read tolerantly: unquoted values, comments, odd spacing, full weekday names', () => {
  const b = board({ file: [
    'hours:  # mine',
    '- from: "2026-12-14"   # a Monday',
    '  usual: 09:00-12:00,13:00-17:00',
    '  days: [Mon, tuesday, WED]   # three days',
    '  wed: 09:00 - 11:00',
    '',
    '# between',
    '- usual: "08:00-12:00"',
    '  from: 2026-12-21',
    'changed:',
    '    "2026-12-17": 09:00-10:00   # short',
    '    2026-12-18:    none',
  ].join('\n') });
  assert.deepStrictEqual(hours(b).hours, [
    { from: '2026-12-14', usual: FULL_DAY, days: [1, 2, 3], own: { 3: [[540, 660]] } },
    { from: '2026-12-21', usual: [[480, 720]], days: [1, 2, 3, 4, 5], own: {} },
  ]);
  assert.deepStrictEqual(hours(b).changed, { '2026-12-17': [[540, 600]], '2026-12-18': [] });
});

test('an entry, a weekday line or a day that does not read is left out and never throws', () => {
  const b = board({ file: [
    'hours:',
    '  - from: 2026-12-14',
    '    usual: "09:00-12:00"',
    '    days: mon',
    '    tue: "25:00-26:00"',
    '    wed: "12:00-09:00"',
    '    thu: none',
    '    fri: "09:00-12:00"',
    '  - from: not a day',
    '    usual: "09:00-12:00"',
    '  - from: 2026-12-28',
    '    usual: none',
    '  - from: 2027-02-30',
    '    usual: "09:00-12:00"',
    '  - nonsense',
    'changed:',
    '  2026-12-17: later',
    '  2026-12-18: "10:00-09:00"',
    '  2026-12-19: "09:00-12:00, 11:00-13:00"',
    '  2026-13-01: none',
    '  soon: none',
    '  2026-12-20: "09:00-12:00"',
  ].join('\n') });
  assert.deepStrictEqual(hours(b).hours, [{ from: '2026-12-14', usual: AM, days: [1, 2, 3, 4, 5], own: { 5: AM } }]);
  assert.deepStrictEqual(hours(b).changed, { '2026-12-20': AM });
});

test('two entries for one week: the later line holds', () => {
  const b = board({ file: 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n  - from: 2026-12-16\n    usual: "10:00-12:00"\n' });
  assert.deepStrictEqual(hours(b).hours.map((e) => e.usual), [[[600, 720]]]);
});

test('a file that cannot be read as a file answers no hours, and a save is refused without touching it', () => {
  const b = board();
  fs.mkdirSync(path.join(b.dir, 'work-time.yaml'));
  const answer = b.route('GET', '/api/board');
  assert.strictEqual(answer.status, 200);
  assert.deepStrictEqual(answer.body.workTime.hours, []);
  const refused = post(b, { day: '2026-12-17', ranges: AM });
  assert.strictEqual(refused.status, 409);
  assert.match(refused.body.error, /cannot be read/);
  assert.ok(fs.statSync(path.join(b.dir, 'work-time.yaml')).isDirectory());
});

test('binary or odd bytes never throw', () => {
  const b = board({ file: '\u0000\u0001hours:\n\t- from:\n  - - -\nchanged: [\n' });
  assert.strictEqual(b.route('GET', '/api/board').status, 200);
  assert.deepStrictEqual(readWorkTime(b.dir).hours, []);
});

// --- the usual hours from a week on ----------------------------------------------------

test('the first entry makes the file, with its comment, and holds for the weeks before it too', () => {
  const b = board();
  const saved = post(b, { from: '2026-12-14', usual: FULL_DAY, days: [1, 2, 3, 4, 5], own: { 5: AM } });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(b.file(), '# The hours you work. The Time view stops filling at these.\nhours:\n  - from: 2026-12-14\n    usual: "09:00-12:00, 13:00-17:00"\n    days: [mon, tue, wed, thu, fri]\n    fri: "09:00-12:00"\n');
  assert.deepStrictEqual(saved.body.workTime.hours, [{ from: '2026-12-14', usual: FULL_DAY, days: [1, 2, 3, 4, 5], own: { 5: AM } }]);
  assert.strictEqual(saved.body.workTime.version, hours(b).version);
  assert.deepStrictEqual(work.workRanges(saved.body.workTime, '2026-11-02'), FULL_DAY, 'the oldest entry holds for the weeks before it');
});

test('an entry from a later week leaves the earlier weeks as they read, and the entry before it as it was', () => {
  const b = board({ file: SAMPLE });
  const before = hours(b);
  const saved = post(b, { from: '2026-12-21', usual: [[480, 720]], days: [1, 2, 3, 4], own: {} });
  assert.strictEqual(saved.status, 200);
  const after = saved.body.workTime;
  assert.strictEqual(after.hours.length, 2);
  assert.deepStrictEqual(after.hours[0], before.hours[0]);
  for (const day of ['2026-12-01', '2026-12-14', '2026-12-15', '2026-12-18', '2026-12-20']) {
    assert.deepStrictEqual(work.workRanges(after, day), work.workRanges(before, day), day);
  }
  assert.deepStrictEqual(work.workRanges(after, '2026-12-22'), [[480, 720]]);
  assert.deepStrictEqual(work.workRanges(after, '2026-12-25'), [], 'Friday is not worked from that week');
  assert.deepStrictEqual(after.changed, before.changed);
  assert.strictEqual(b.file(), SAMPLE.replace('changed:', '  - from: 2026-12-21\n    usual: "08:00-12:00"\n    days: [mon, tue, wed, thu]\nchanged:'));
});

test('a day in the middle of a week is saved from the Monday of its week', () => {
  const b = board();
  const saved = post(b, { from: '2026-12-17', usual: AM });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(saved.body.workTime.hours[0].from, '2026-12-14');
  assert.deepStrictEqual(saved.body.workTime.hours[0].days, [1, 2, 3, 4, 5], 'days left out are Monday to Friday');
});

test('an entry for a week that has one replaces it, keeping the comments and keys it does not know', () => {
  const file = [
    '# mine',
    'hours:',
    '  # the winter hours',
    '  - from: 2026-12-14   # a Monday',
    '    usual: "09:00-12:00, 13:00-17:00"',
    '    note: kept',
    '    days: [mon, tue, wed, thu, fri]',
    '    fri: "09:00-12:00"',
    '    # tail',
    'extra: 1',
    'changed:',
    '  2026-12-17: none',
    '',
  ].join('\n');
  const b = board({ file });
  const saved = post(b, { from: '2026-12-14', usual: [[480, 720]], days: [1, 2, 3, 4], own: { 2: AM } });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(b.file(), [
    '# mine',
    'hours:',
    '  # the winter hours',
    '  - from: 2026-12-14',
    '    usual: "08:00-12:00"',
    '    days: [mon, tue, wed, thu]',
    '    tue: "09:00-12:00"',
    '    note: kept',
    '    # tail',
    'extra: 1',
    'changed:',
    '  2026-12-17: none',
    '',
  ].join('\n'));
});

test('an entry equal to the one before it is dropped, and a replaced one that becomes equal goes', () => {
  const b = board({ file: SAMPLE });
  const same = post(b, { from: '2026-12-28', usual: FULL_DAY, days: [1, 2, 3, 4, 5], own: { 5: AM } });
  assert.strictEqual(same.status, 200);
  assert.strictEqual(b.file(), SAMPLE, 'nothing written');
  post(b, { from: '2026-12-28', usual: [[480, 720]] });
  assert.strictEqual(hours(b).hours.length, 2);
  const back = post(b, { from: '2026-12-28', usual: FULL_DAY, days: [1, 2, 3, 4, 5], own: { 5: AM } });
  assert.strictEqual(back.status, 200);
  assert.strictEqual(b.file(), SAMPLE, 'the entry is gone and the file is as it was');
});

test('the first entry is kept even when it equals the usual week', () => {
  const b = board();
  post(b, { from: '2026-12-14', usual: FULL_DAY });
  assert.strictEqual(hours(b).hours.length, 1);
});

test('a save for a week before the latest entry is refused and writes nothing', () => {
  const b = board({ file: `${SAMPLE.replace('changed:', '  - from: 2026-12-28\n    usual: "08:00-12:00"\nchanged:')}` });
  const before = b.file();
  const refused = post(b, { from: '2026-12-21', usual: AM });
  assert.strictEqual(refused.status, 400);
  assert.match(refused.body.error, /2026-12-28/);
  assert.strictEqual(post(b, { from: '2026-12-14', usual: AM }).status, 400);
  assert.strictEqual(b.file(), before);
});

test('a block with no entry, an inline one and a file without hours: all take the first entry in place', () => {
  const noEntries = board({ file: '# c\nhours:\nchanged:\n  2026-12-17: none\n' });
  post(noEntries, { from: '2026-12-14', usual: AM });
  assert.strictEqual(noEntries.file(), '# c\nhours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days: [mon, tue, wed, thu, fri]\nchanged:\n  2026-12-17: none\n');
  const inline = board({ file: 'hours: []\nchanged:\n  2026-12-17: none\n' });
  post(inline, { from: '2026-12-14', usual: AM });
  assert.strictEqual(inline.file(), 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days: [mon, tue, wed, thu, fri]\nchanged:\n  2026-12-17: none\n');
  const onlyChanged = board({ file: 'changed:\n  2026-12-17: none\n' });
  post(onlyChanged, { from: '2026-12-14', usual: AM });
  assert.strictEqual(onlyChanged.file(), 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days: [mon, tue, wed, thu, fri]\nchanged:\n  2026-12-17: none\n');
  const foreign = board({ file: 'colour: red' });
  post(foreign, { from: '2026-12-14', usual: AM });
  assert.strictEqual(foreign.file(), 'colour: red\nhours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days: [mon, tue, wed, thu, fri]');
});

// --- one day ----------------------------------------------------------------------------

test('a day is one line of changed:, in date order, none for no work time, and null puts it back', () => {
  const b = board({ file: SAMPLE });
  assert.strictEqual(post(b, { day: '2026-12-18', ranges: [[600, 660]] }).status, 200);
  assert.strictEqual(b.file(), SAMPLE.replace('  2026-12-19: none', '  2026-12-18: "10:00-11:00"\n  2026-12-19: none'));
  assert.strictEqual(post(b, { day: '2026-12-16', ranges: [] }).status, 200);
  assert.strictEqual(post(b, { day: '2026-12-30', ranges: AM }).status, 200);
  assert.strictEqual(b.file(), SAMPLE.replace('  2026-12-17:', '  2026-12-16: none\n  2026-12-17:').replace('  2026-12-19: none', '  2026-12-18: "10:00-11:00"\n  2026-12-19: none\n  2026-12-30: "09:00-12:00"'));
  assert.strictEqual(post(b, { day: '2026-12-17', ranges: [[540, 600]] }).status, 200, 'a day that has a line is replaced in place');
  assert.match(b.file(), /^  2026-12-17: "09:00-10:00"$/m);
  for (const day of ['2026-12-16', '2026-12-18', '2026-12-30', '2026-12-17']) assert.strictEqual(post(b, { day, ranges: null }).status, 200);
  assert.strictEqual(b.file(), SAMPLE.replace('  2026-12-17: "09:00-12:00, 13:00-16:00"\n', ''));
  assert.deepStrictEqual(work.workRanges(hours(b), '2026-12-17'), FULL_DAY);
});

test('the answer holds the day just saved, [] for none', () => {
  const b = board();
  const saved = post(b, { day: '2026-12-17', ranges: [[540, 720], [780, 960]] });
  assert.deepStrictEqual(saved.body.workTime.changed, { '2026-12-17': [[540, 720], [780, 960]] });
  assert.deepStrictEqual(post(b, { day: '2026-12-18', ranges: [] }).body.workTime.changed['2026-12-18'], []);
  assert.strictEqual(b.file(), '# The hours you work. The Time view stops filling at these.\nchanged:\n  2026-12-17: "09:00-12:00, 13:00-16:00"\n  2026-12-18: none\n');
});

test('putting back the last changed day takes the changed: line with it, putting back a day that was never changed writes nothing', () => {
  const b = board({ file: 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\nchanged:\n  2026-12-17: none\n' });
  post(b, { day: '2026-12-17', ranges: null });
  assert.strictEqual(b.file(), 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n');
  const before = b.file();
  const none = post(b, { day: '2026-12-18', ranges: null });
  assert.strictEqual(none.status, 200);
  assert.strictEqual(b.file(), before);
  const missing = board();
  assert.strictEqual(post(missing, { day: '2026-12-18', ranges: null }).status, 200);
  assert.strictEqual(missing.exists(), false, 'no file is made for nothing');
});

test('a day line whose value does not read is replaced, and put back removes it', () => {
  const b = board({ file: 'changed:\n  # mine\n  2026-12-17: later\n  2026-12-18: none\n' });
  post(b, { day: '2026-12-17', ranges: AM });
  assert.strictEqual(b.file(), 'changed:\n  # mine\n  2026-12-17: "09:00-12:00"\n  2026-12-18: none\n');
  const c = board({ file: 'changed:\n  2026-12-17: later\n  2026-12-18: none\n' });
  post(c, { day: '2026-12-17', ranges: null });
  assert.strictEqual(c.file(), 'changed:\n  2026-12-18: none\n');
});

test('a quoted day key and a changed: with an inline value are written in place', () => {
  const b = board({ file: 'changed: {}\nhours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n' });
  post(b, { day: '2026-12-17', ranges: AM });
  assert.strictEqual(b.file(), 'changed:\n  2026-12-17: "09:00-12:00"\nhours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n');
  const q = board({ file: 'changed:\n  "2026-12-17": none\n' });
  post(q, { day: '2026-12-17', ranges: AM });
  assert.strictEqual(q.file(), 'changed:\n  2026-12-17: "09:00-12:00"\n');
});

// --- what a write keeps -----------------------------------------------------------------

test('an old file with keys the web does not know is the same byte for byte outside the touched entry', () => {
  const file = [
    '# my hours',
    'version: 2',
    'colour: "red"   # not read',
    'hours:',
    '  - from: 2026-11-02',
    '    usual: "09:00-12:00, 13:00-17:00"',
    '    days: [mon, tue, wed, thu, fri]',
    '    label: autumn',
    '  - from: 2026-12-14',
    '    usual: "09:00-12:00"',
    '    days: [mon, tue, wed]',
    '    label: winter',
    '    wed: "09:00-11:00"',
    '',
    '# the changed days',
    'changed:',
    '  2026-12-17: none   # sick',
    '  # holiday',
    '  2026-12-24: "09:00-12:00"',
    'trailer: [1, 2]',
    '',
  ].join('\n');
  const b = board({ file });
  post(b, { day: '2026-12-18', ranges: AM });
  assert.strictEqual(b.file(), file.replace('  2026-12-17: none   # sick\n', '  2026-12-17: none   # sick\n  2026-12-18: "09:00-12:00"\n'));
  post(b, { day: '2026-12-18', ranges: null });
  assert.strictEqual(b.file(), file);
  post(b, { from: '2026-12-14', usual: [[600, 720]], days: [1, 2, 3], own: { 3: [[540, 660]] } });
  assert.strictEqual(b.file(), file.replace('    usual: "09:00-12:00"\n    days: [mon, tue, wed]\n    label: winter\n    wed: "09:00-11:00"\n', '    usual: "10:00-12:00"\n    days: [mon, tue, wed]\n    wed: "09:00-11:00"\n    label: winter\n'));
});

test('a CRLF file keeps its line endings through every kind of save', () => {
  const crlf = SAMPLE.replace(/\n/g, '\r\n');
  const b = board({ file: crlf });
  post(b, { day: '2026-12-18', ranges: AM });
  post(b, { from: '2026-12-21', usual: [[480, 720]] });
  post(b, { day: '2026-12-19', ranges: null });
  const out = b.file();
  assert.strictEqual(out.replace(/\r\n/g, ''), out.replace(/\r\n/g, '').replace(/[\r\n]/g, ''), 'no bare line feed or carriage return');
  assert.ok(!/(^|[^\r])\n/.test(out), 'no line ends with a bare LF');
  assert.strictEqual(out, crlf.replace('changed:', '  - from: 2026-12-21\r\n    usual: "08:00-12:00"\r\n    days: [mon, tue, wed, thu, fri]\r\nchanged:').replace('  2026-12-19: none\r\n', '').replace('  2026-12-17:', '  2026-12-17:').replace('"09:00-12:00, 13:00-16:00"\r\n', '"09:00-12:00, 13:00-16:00"\r\n  2026-12-18: "09:00-12:00"\r\n'));
});

test('a file with no final line ending keeps none', () => {
  const b = board({ file: 'changed:\n  2026-12-17: none' });
  post(b, { day: '2026-12-18', ranges: AM });
  assert.strictEqual(b.file(), 'changed:\n  2026-12-17: none\n  2026-12-18: "09:00-12:00"');
});

test('a save leaves no temporary file behind', () => {
  const b = board();
  post(b, { day: '2026-12-17', ranges: AM });
  post(b, { from: '2026-12-14', usual: AM });
  assert.deepStrictEqual(fs.readdirSync(b.dir).sort(), ['config.yaml', 'work-time.yaml']);
});

// --- the version and the refusals -------------------------------------------------------

test('a save that read the file before it changed on disk is a 409 and writes nothing, for both kinds of save', () => {
  const b = board({ file: SAMPLE });
  const stale = hours(b).version;
  fs.writeFileSync(path.join(b.dir, 'work-time.yaml'), `${SAMPLE}# edited by hand\n`);
  const edited = b.file();
  for (const body of [{ day: '2026-12-18', ranges: AM }, { day: '2026-12-17', ranges: null }, { from: '2026-12-21', usual: AM }]) {
    const refused = post(b, { ...body, version: stale });
    assert.strictEqual(refused.status, 409, JSON.stringify(body));
    assert.match(refused.body.error, /changed on disk/);
  }
  assert.strictEqual(b.file(), edited);
  assert.deepStrictEqual(fs.readdirSync(b.dir).sort(), ['config.yaml', 'work-time.yaml']);
  const fresh = hours(b).version;
  assert.strictEqual(post(b, { day: '2026-12-18', ranges: AM, version: fresh }).status, 200);
  assert.strictEqual(post(b, { day: '2026-12-19', ranges: AM }).status, 200, 'no version, no check');
});

test('a file that appears after the page read none is a 409, and so is one that is gone', () => {
  const b = board();
  const v = hours(b).version;
  fs.writeFileSync(path.join(b.dir, 'work-time.yaml'), 'changed:\n  2026-12-17: none\n');
  assert.strictEqual(post(b, { day: '2026-12-18', ranges: AM, version: v }).status, 409);
  const c = board({ file: SAMPLE });
  const w = hours(c).version;
  fs.unlinkSync(path.join(c.dir, 'work-time.yaml'));
  assert.strictEqual(post(c, { day: '2026-12-18', ranges: AM, version: w }).status, 409);
  assert.strictEqual(c.exists(), false);
});

test('a version that is not text is a 400', () => {
  const b = board();
  assert.strictEqual(post(b, { day: '2026-12-18', ranges: AM, version: 5 }).status, 400);
  assert.strictEqual(b.exists(), false);
});

test('time tracking off is a 409 for every save and writes nothing', () => {
  for (const config of ['name: t\nlogbook: logbook\n', 'name: t\ntimeTracking: true\n', null]) {
    const b = board({ config });
    for (const body of [{ day: '2026-12-18', ranges: AM }, { from: '2026-12-14', usual: AM }]) {
      const refused = post(b, body);
      assert.strictEqual(refused.status, 409, JSON.stringify(config));
      assert.match(refused.body.error, /off/);
    }
    assert.strictEqual(b.exists(), false);
  }
});

test('hours that break the rules are a 400 that says why, and write nothing', () => {
  const b = board({ file: SAMPLE });
  const bad = [
    [{ from: '2026-12-21', usual: [] }, /at least one range/],
    [{ from: '2026-12-21', usual: [[600, 540]] }, /ends before it starts/],
    [{ from: '2026-12-21', usual: [[540, 600], [600, 660]] }, /do not touch/],
    [{ from: '2026-12-21', usual: [[660, 720], [540, 600]] }, /in order/],
    [{ from: '2026-12-21', usual: [[540.5, 600]] }, /whole minutes/],
    [{ from: '2026-12-21', usual: [[-5, 60]] }, /between 00:00 and 24:00/],
    [{ from: '2026-12-21', usual: [[0, 1441]] }, /between 00:00 and 24:00/],
    [{ from: '2026-12-21', usual: 'none' }, /list of ranges/],
    [{ from: '2026-12-21', usual: [['9', '12']] }, /whole minutes/],
    [{ from: '2026-12-21' }, /list of ranges/],
    [{ from: 'monday', usual: AM }, /YYYY-MM-DD/],
    [{ from: '2026-02-30', usual: AM }, /YYYY-MM-DD/],
    [{ from: 20261221, usual: AM }, /YYYY-MM-DD/],
    [{ from: '2026-12-21', usual: AM, days: 'mon' }, /list of weekdays/],
    [{ from: '2026-12-21', usual: AM, days: [7] }, /from 0/],
    [{ from: '2026-12-21', usual: AM, days: ['mon'] }, /from 0/],
    [{ from: '2026-12-21', usual: AM, own: [] }, /map/],
    [{ from: '2026-12-21', usual: AM, own: { 9: AM } }, /from 0/],
    [{ from: '2026-12-21', usual: AM, days: [1], own: { 5: AM } }, /not a day you work/],
    [{ from: '2026-12-21', usual: AM, own: { 5: [] } }, /at least one range/],
    [{ from: '2026-12-21', usual: AM, own: { 5: [[700, 600]] } }, /ends before it starts/],
    [{ day: '2026-12-18', ranges: [[600, 540]] }, /ends before it starts/],
    [{ day: '2026-12-18', ranges: [[0, 1500]] }, /between 00:00 and 24:00/],
    [{ day: '2026-12-18', ranges: 'none' }, /list of ranges/],
    [{ day: '2026-12-18' }, /ranges/],
    [{ day: '18 December', ranges: [] }, /YYYY-MM-DD/],
    [{ day: '2026-13-01', ranges: [] }, /YYYY-MM-DD/],
    [{ day: ['2026-12-18'], ranges: [] }, /YYYY-MM-DD/],
    [{}, /one day/],
    [{ from: '2026-12-21', usual: AM, day: '2026-12-18', ranges: [] }, /one day/],
    [{ ranges: AM }, /one day/],
  ];
  for (const [body, why] of bad) {
    const refused = post(b, body);
    assert.strictEqual(refused.status, 400, JSON.stringify(body));
    assert.match(refused.body.error, why, JSON.stringify(body));
  }
  assert.strictEqual(b.file(), SAMPLE);
  assert.strictEqual(b.route('POST', '/api/work-time', null).status, 400);
  assert.strictEqual(b.route('POST', '/api/work-time', []).status, 400);
  assert.strictEqual(b.file(), SAMPLE);
});

test('a ranges list may reach the day edges: 00:00 to 24:00', () => {
  const b = board();
  assert.strictEqual(post(b, { day: '2026-12-18', ranges: [[0, 1440]] }).status, 200);
  assert.deepStrictEqual(hours(b).changed['2026-12-18'], [[0, 1440]]);
  assert.match(b.file(), /2026-12-18: "00:00-24:00"/);
});

test('only POST reaches the route', () => {
  const b = board();
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) assert.strictEqual(b.route(method, '/api/work-time', {}), null, method);
});

// --- files written in other styles ------------------------------------------------------

test('changed: and hours: written in flow style are read, and a save keeps what they hold', () => {
  const b = board({ file: 'changed: {2026-12-17: none, "2026-12-18": "09:00-12:00"}\nhours: [{from: 2026-11-02, usual: "08:00-16:00", days: [mon, tue], tue: "09:00-12:00"}]\n' });
  assert.deepStrictEqual(hours(b).changed, { '2026-12-17': [], '2026-12-18': AM });
  assert.deepStrictEqual(hours(b).hours, [{ from: '2026-11-02', usual: [[480, 960]], days: [1, 2], own: { 2: AM } }]);
  post(b, { day: '2026-12-19', ranges: null });
  assert.strictEqual(b.file(), 'changed: {2026-12-17: none, "2026-12-18": "09:00-12:00"}\nhours: [{from: 2026-11-02, usual: "08:00-16:00", days: [mon, tue], tue: "09:00-12:00"}]\n', 'a save that changes nothing writes nothing');
  post(b, { day: '2026-12-19', ranges: [] });
  assert.deepStrictEqual(hours(b).changed, { '2026-12-17': [], '2026-12-18': AM, '2026-12-19': [] });
  post(b, { from: '2026-12-14', usual: AM, days: [1], own: {} });
  assert.deepStrictEqual(hours(b).hours.map((e) => [e.from, e.usual]), [['2026-11-02', [[480, 960]]], ['2026-12-14', AM]]);
  assert.deepStrictEqual(hours(b).hours[0].own, { 2: AM });
});

test('a flow-style entry list on several lines is read and kept the same way', () => {
  const b = board({ file: 'hours: [\n  {from: 2026-11-02, usual: "08:00-16:00"},\n  {from: 2026-12-07, usual: "09:00-17:00"}\n]\n' });
  assert.deepStrictEqual(hours(b).hours.map((e) => e.from), ['2026-11-02', '2026-12-07']);
  post(b, { from: '2026-12-14', usual: AM });
  assert.deepStrictEqual(hours(b).hours.map((e) => e.from), ['2026-11-02', '2026-12-07', '2026-12-14']);
});

test('a flow value that cannot be read is not rewritten: the save is refused and the file is untouched', () => {
  const file = 'changed: {2026-12-17: none\nhours: []\n';
  const b = board({ file });
  const refused = post(b, { day: '2026-12-18', ranges: AM });
  assert.strictEqual(refused.status, 409);
  assert.match(refused.body.error, /changed/);
  assert.strictEqual(b.file(), file);
});

test('a file that starts with a byte order mark is read, and a save keeps the mark and adds no second hours:', () => {
  const file = '\uFEFFhours:\r\n  - from: 2026-11-02\r\n    usual: "07:00-15:00"\r\n';
  const b = board({ file });
  assert.deepStrictEqual(hours(b).hours, [{ from: '2026-11-02', usual: [[420, 900]], days: [1, 2, 3, 4, 5], own: {} }]);
  post(b, { from: '2026-12-14', usual: [[540, 1020]] });
  const out = b.file();
  assert.ok(out.startsWith('\uFEFFhours:\r\n'));
  assert.strictEqual(out.match(/hours:/g).length, 1);
  assert.deepStrictEqual(hours(b).hours.map((e) => [e.from, e.usual]), [['2026-11-02', [[420, 900]]], ['2026-12-14', [[540, 1020]]]]);
});

test('a days list in block style is read, and a save for the same week leaves one valid days line', () => {
  const b = board({ file: 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days:\n      - mon\n      - tue\n    label: x\n' });
  assert.deepStrictEqual(hours(b).hours[0].days, [1, 2]);
  post(b, { from: '2026-12-14', usual: AM, days: [1, 2, 3] });
  assert.strictEqual(b.file(), 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\n    days: [mon, tue, wed]\n    label: x\n');
  assert.deepStrictEqual(hours(b).hours[0].days, [1, 2, 3]);
});

test('a days list in block style at the key\'s own column, with a comment after the key, is read', () => {
  const b = board({ file: 'hours:\n- from: 2026-12-14\n  usual: "09:00-12:00"\n  days:   # three\n  - mon\n  - wed\n  - fri\n' });
  assert.deepStrictEqual(hours(b).hours[0].days, [1, 3, 5]);
});
