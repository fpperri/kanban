const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeRoute } = require('../../plugin/skills/web/scripts/route');
const { describeChange } = require('../../plugin/skills/web/web/tray-describe');

// A note's optional `audit` key, kept in the note's own entry of its day file (the Time view's Audit):
// `audit: ignored` counts the note as if it were not there, `audit: fine` dismisses its warnings. Every
// other byte of the file is kept as today.

const CARD = (id) => `---\nid: ${id}\nstatus: todo\npriority: Normal\nwaiting_for: []\ntags: []\n---\n\n# Card ${id}\n`;
const DAY7 = '2026.11.03.0007.logbook.md';

function board(files = {}, eol = '\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-audit-'));
  fs.writeFileSync(path.join(dir, 'config.yaml'), 'name: t\nlogbook: logbook\n');
  fs.writeFileSync(path.join(dir, '0007.seven.card.md'), CARD(7));
  fs.writeFileSync(path.join(dir, '0022.twenty-two.card.md'), CARD(22));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, 'logbook'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'logbook', name), eol === '\n' ? text : text.replace(/\n/g, eol));
  }
  const route = makeRoute(dir);
  const file = (name) => fs.readFileSync(path.join(dir, 'logbook', name), 'utf8');
  const notes = () => route('GET', '/api/board').body.logbook.notes;
  return { dir, route, file, notes };
}

const refOf = (n) => ({ day: n.day, target: n.target, index: n.index, file: n.file, expect: { at: n.at, duration: n.duration, by: n.by, note: n.note } });
const patch = (b, n, body) => b.route('PATCH', '/api/notes', { ref: refOf(n), ...body });

const FILE = [
  '---',
  'entries:',
  '  - at: "09:00"',
  '    duration: "45m"',
  '    by: "@human"',
  '    note: first',
  '  - at: "10:00"',
  '    by: "@human"',
  '    note: second',
  '    audit: fine',
  '  - at: "11:00"',
  '    by: "@human"',
  '    note: third',
  '    audit: ignored',
  '---',
  '',
].join('\n');

test('the note record carries its audit key, null when it has none', () => {
  const b = board({ [DAY7]: FILE });
  assert.deepStrictEqual(b.notes().map((n) => [n.note, n.audit]), [['first', null], ['second', 'fine'], ['third', 'ignored']]);
});

test('a key that is neither ignored nor fine reads as none and is kept as written', () => {
  const text = '---\nentries:\n  - at: "09:00"\n    by: "@human"\n    note: a\n    audit: maybe\n  - at: "10:00"\n    by: "@human"\n    note: b\n    audit: "fine"   # looked\n  - at: "11:00"\n    by: "@human"\n    note: c\n    audit: Ignored\n  - at: "12:00"\n    by: "@human"\n    note: d\n    audit:\n---\n';
  const b = board({ [DAY7]: text });
  assert.deepStrictEqual(b.notes().map((n) => n.audit), [null, 'fine', null, null]);
  assert.strictEqual(patch(b, b.notes()[0], { note: 'a2' }).status, 200);
  assert.ok(b.file(DAY7).includes('    note: a2\n    audit: maybe\n'), 'the unknown value stays on an edited entry');
  assert.ok(b.file(DAY7).includes('  - at: "11:00"\n    by: "@human"\n    note: c\n    audit: Ignored\n'), 'and on one nobody touched');
});

test('an old day file with no audit key is written back byte for byte outside the touched entry', () => {
  const old = '---\ncolour: blue   # a key of the file\nentries:\n  # first\n  - at: "09:00"\n    duration: "45m"\n    by: "@human"\n    note: first\n    label: kept\n  - at: "10:00"\n    by: "@afk"\n    note: |-\n      two\n      lines\n    future: [1, 2]\n---\nbody stays\n';
  const b = board({ [DAY7]: old });
  assert.deepStrictEqual(b.notes().map((n) => n.audit), [null, null]);
  const touched = patch(b, b.notes()[1], { audit: 'fine' });
  assert.strictEqual(touched.status, 200);
  assert.strictEqual(touched.body.note.audit, 'fine');
  assert.strictEqual(b.file(DAY7), old.replace('    future: [1, 2]\n', '    future: [1, 2]\n    audit: fine\n'));
  assert.strictEqual(patch(b, b.notes()[1], { audit: null }).status, 200);
  assert.strictEqual(b.file(DAY7), old);
});

test('an entry nobody touched keeps its own lines when another entry is edited or a note is added', () => {
  const b = board({ [DAY7]: FILE });
  assert.strictEqual(patch(b, b.notes()[0], { note: 'first, edited' }).status, 200);
  assert.strictEqual(b.file(DAY7), FILE.replace('note: first', 'note: first, edited'));
  assert.strictEqual(b.route('POST', '/api/notes', { day: '2026-11-03', target: '7', at: '12:00', note: 'later' }).status, 201);
  assert.ok(b.file(DAY7).includes('    note: second\n    audit: fine\n  - at: "11:00"\n    by: "@human"\n    note: third\n    audit: ignored\n'));
});

test('PATCH sets, changes and removes the key, and answers the note with it', () => {
  const b = board({ [DAY7]: FILE });
  const first = b.notes()[0];
  const set = patch(b, first, { audit: 'ignored' });
  assert.strictEqual(set.status, 200);
  assert.strictEqual(set.body.note.audit, 'ignored');
  assert.strictEqual(b.file(DAY7), FILE.replace('    note: first\n', '    note: first\n    audit: ignored\n'));
  const second = b.notes()[1];
  assert.strictEqual(patch(b, second, { audit: 'ignored' }).body.note.audit, 'ignored');
  assert.ok(b.file(DAY7).includes('    note: second\n    audit: ignored\n  - at: "11:00"'), 'replaced in place, one key only');
  const third = b.notes()[2];
  const removed = patch(b, third, { audit: null });
  assert.strictEqual(removed.body.note.audit, null);
  assert.ok(b.file(DAY7).endsWith('    note: third\n---\n'));
  assert.strictEqual((b.file(DAY7).match(/audit:/g) || []).length, 2);
});

test('PATCH refuses a value that is not ignored, fine or null, and writes nothing', () => {
  const b = board({ [DAY7]: FILE });
  const n = b.notes()[0];
  for (const audit of ['', 'Fine', 'maybe', 5, true, [], {}, 'ignored ']) {
    const r = patch(b, n, { audit });
    assert.strictEqual(r.status, 400, JSON.stringify(audit));
    assert.match(r.body.error, /audit/);
  }
  assert.strictEqual(b.file(DAY7), FILE);
});

test('POST takes no audit: a new note has none', () => {
  const b = board();
  const r = b.route('POST', '/api/notes', { day: '2026-11-03', target: '7', at: '09:00', note: 'x', audit: 'fine' });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.note.audit, null);
  assert.ok(!b.file(DAY7).includes('audit'));
});

test('a changed time, duration or day drops audit: fine, and keeps audit: ignored', () => {
  const b = board({ [DAY7]: FILE });
  const [, fine, ignored] = b.notes();
  assert.strictEqual(patch(b, fine, { at: '10:15' }).body.note.audit, null);
  assert.ok(!b.file(DAY7).includes('audit: fine'));
  assert.strictEqual(patch(b, ignored, { at: '11:15' }).body.note.audit, 'ignored');
  const again = board({ [DAY7]: FILE });
  assert.strictEqual(patch(again, again.notes()[1], { duration: '30m' }).body.note.audit, null);
  const moved = board({ [DAY7]: FILE });
  const m = patch(moved, moved.notes()[1], { day: '2026-11-04' });
  assert.strictEqual(m.status, 200);
  assert.strictEqual(m.body.note.audit, null);
  assert.ok(!moved.file(DAY7).includes('second'));
  assert.ok(!moved.file('2026.11.04.0007.logbook.md').includes('audit'));
  const movedIgnored = board({ [DAY7]: FILE });
  assert.strictEqual(patch(movedIgnored, movedIgnored.notes()[2], { day: '2026-11-04' }).body.note.audit, 'ignored');
  assert.ok(movedIgnored.file('2026.11.04.0007.logbook.md').includes('    audit: ignored\n'));
});

test('what does not change the time, the length or the day keeps audit: fine', () => {
  const b = board({ [DAY7]: FILE });
  const fine = b.notes()[1];
  assert.strictEqual(patch(b, fine, { note: 'second, reworded' }).body.note.audit, 'fine');
  assert.strictEqual(patch(b, b.notes()[1], { at: '10:00' }).body.note.audit, 'fine', 'the same time sent again is no change');
  assert.strictEqual(patch(b, b.notes()[1], { day: '2026-11-03' }).body.note.audit, 'fine', 'nor is the same day');
  const assigned = b.route('POST', '/api/notes/assign', { ref: refOf(b.notes()[1]), to: '22' });
  assert.strictEqual(assigned.status, 200);
  assert.strictEqual(assigned.body.note.audit, 'fine', 'assigning to another card keeps it');
  assert.ok(b.file('2026.11.03.0022.logbook.md').includes('    audit: fine\n'));
  const ignored = b.route('POST', '/api/notes/assign', { ref: refOf(b.notes().find((n) => n.audit === 'ignored')), to: '' });
  assert.strictEqual(ignored.body.note.audit, 'ignored');
});

test('an audit sent with a changed time wins over the rule that drops fine', () => {
  const b = board({ [DAY7]: FILE });
  assert.strictEqual(patch(b, b.notes()[1], { at: '10:30', audit: 'fine' }).body.note.audit, 'fine');
  assert.strictEqual(patch(b, b.notes()[1], { at: '10:45', audit: 'ignored' }).body.note.audit, 'ignored');
  assert.strictEqual(patch(b, b.notes()[1], { at: '10:50', audit: null }).body.note.audit, null);
});

test('a CRLF day file keeps its line endings through every audit change', () => {
  const b = board({ [DAY7]: FILE }, '\r\n');
  assert.strictEqual(patch(b, b.notes()[0], { audit: 'fine' }).status, 200);
  assert.strictEqual(patch(b, b.notes()[1], { audit: null }).status, 200);
  assert.strictEqual(patch(b, b.notes()[2], { at: '11:30' }).status, 200);
  const out = b.file(DAY7);
  assert.ok(!/(^|[^\r])\n/.test(out), 'no bare LF');
  assert.strictEqual(out, FILE.replace(/\n/g, '\r\n').replace('note: first\r\n', 'note: first\r\n    audit: fine\r\n').replace('    audit: fine\r\n  - at: "11:00"', '  - at: "11:00"').replace('"11:00"', '"11:30"'));
});

test('the tray says an audit change in words', () => {
  const ref = { day: '2026-11-03', target: '7', index: 0, file: DAY7, expect: { at: '09:00', by: '@human', note: 'first' } };
  const say = (body) => describeChange({ id: 'd-1', change: { method: 'PATCH', path: '/api/notes', body: { ref, ...body } } });
  assert.strictEqual(say({ audit: 'ignored' }), 'set a note on #7 not to count');
  assert.strictEqual(say({ audit: 'fine' }), 'marked a note on #7 as fine');
  assert.strictEqual(say({ audit: null }), 'put back a note on #7');
  assert.strictEqual(say({ note: 'x', audit: 'fine' }), 'edited a note on #7 (marked as fine)');
  assert.strictEqual(say({ note: 'x' }), 'edited a note on #7');
  const noCard = { ...ref, target: '' };
  assert.strictEqual(describeChange({ id: 'd-1', change: { method: 'PATCH', path: '/api/notes', body: { ref: noCard, audit: 'fine' } } }), 'marked a note of 2026-11-03 as fine');
});
