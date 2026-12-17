const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { describeChange, ROUTES } = require('../../plugin/skills/web/web/tray-describe');

// One plain-words row per queued change, written from its route and body. Every write route route.js
// answers has a description here: the guard lines of route.js are held against the table, so a write
// route added without one fails this test.

const ROUTE_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'scripts', 'route.js'), 'utf8');
const NOTE_REF = { day: '2026-10-16', target: '7', index: 0, file: '2026.10.16.0007.logbook.md', expect: { at: '09:10', by: '@human', note: 'first' } };

// key of a ROUTES entry -> [path, body, record extras, the words]
const SAMPLES = {
  'POST /api/cards': ['/api/cards', { title: 'Made in the page', status: 'todo' }, { temp: 'n1' }, 'created card n1 "Made in the page"'],
  'PATCH /api/cards/:id': ['/api/cards/412', { status: 'doing' }, {}, 'moved #412 to doing'],
  'POST /api/cards/:id/archive': ['/api/cards/412/archive', {}, {}, 'archived #412'],
  'POST /api/cards/:id/rename': ['/api/cards/412/rename', { title: 'New title', fixLinks: true }, {}, 'renamed #412 to "New title", its file and note folders following and the links to it fixed'],
  'POST /api/cards/:id/restore': ['/api/cards/412/restore', {}, {}, 'restored #412'],
  'POST /api/cards/:id/reorder': ['/api/cards/412/reorder', { prev: '3', next: '7' }, {}, 'reordered #412 between #3 and #7'],
  'DELETE /api/cards/:id': ['/api/cards/412', { logbook: true, todos: true }, {}, 'deleted #412 with its notes and todos'],
  'POST /api/notes': ['/api/notes', { day: '2026-10-16', target: '7', note: 'third' }, {}, 'added a note to #7'],
  'PATCH /api/notes': ['/api/notes', { ref: NOTE_REF, note: 'x' }, {}, 'edited a note on #7'],
  'DELETE /api/notes': ['/api/notes', { ref: NOTE_REF }, {}, 'deleted a note on #7'],
  'POST /api/notes/assign': ['/api/notes/assign', { ref: NOTE_REF, to: '3' }, {}, 'moved a note from #7 to #3'],
  'PUT /api/scratchpad/:id': ['/api/scratchpad/7', { body: 'x' }, {}, 'saved the scratchpad page of #7'],
  'POST /api/scratchpad/:id/file': ['/api/scratchpad/7/file', { path: 'made.md', text: 'x' }, {}, 'created made.md in the scratchpad of #7'],
  'PUT /api/scratchpad/:id/file': ['/api/scratchpad/7/file', { path: 'notes.md', text: 'x', version: 'v' }, {}, 'saved notes.md in the scratchpad of #7'],
  'DELETE /api/scratchpad/:id/file': ['/api/scratchpad/7/file', { path: 'log.txt', version: 'v' }, {}, 'deleted log.txt from the scratchpad of #7'],
  'POST /api/scratchpad/:id/move': ['/api/scratchpad/7/move', { from: 'a.md', to: 'sub/b.md' }, {}, 'moved a.md to sub/b.md in the scratchpad of #7'],
  'POST /api/scratchpad/:id/folder': ['/api/scratchpad/7/folder', { path: 'newsub' }, {}, 'made the folder newsub in the scratchpad of #7'],
  'POST /api/todos/:id': ['/api/todos/7', { text: 'buy milk', version: 'v' }, {}, 'added a todo to #7: "buy milk"'],
  'PATCH /api/todos/:id': ['/api/todos/7', { index: 2, done: true, version: 'v' }, {}, 'ticked a todo on #7'],
  'DELETE /api/todos/:id': ['/api/todos/7', { index: 1, version: 'v' }, {}, 'deleted a todo on #7'],
  'PUT /api/todos/:id': ['/api/todos/7', { text: '- [ ] a\n', version: 'v' }, {}, 'edited the todo list of #7'],
  'POST /api/todos/:id/move': ['/api/todos/7/move', { index: 3, by: -1, version: 'v' }, {}, 'moved a todo on #7'],
  'POST /api/todos/:id/indent': ['/api/todos/7/indent', { index: 3, version: 'v' }, {}, 'indented a todo on #7'],
  'POST /api/todos/:id/carry': ['/api/todos/_iteration-I2/carry', { from: '_iteration-I1', version: 'v' }, {}, 'carried the open todos of iteration I1 to iteration I2'],
  'POST /api/todos/:id/outdent': ['/api/todos/7/outdent', { index: 2, version: 'v' }, {}, 'outdented a todo on #7'],
  'POST /api/config': ['/api/config', { key: 'typesOn', value: false }, {}, 'changed the setting typesOn (a desk job)'],
  'POST /api/work-time': ['/api/work-time', { from: '2026-12-14', usual: [[540, 720]] }, {}, 'changed the usual work time (a desk job)'],
  'POST /api/groups': ['/api/groups', { name: 'zephyr 3' }, { temp: 'n2' }, 'created group n2 "zephyr 3"'],
  'PATCH /api/groups/:id': ['/api/groups/I2', { name: 'zephyr-2b' }, {}, 'renamed group I2 to "zephyr-2b"'],
  'POST /api/groups/:id/members': ['/api/groups/I2/members', { add: ['15'], remove: ['3'] }, {}, 'changed the members of group I2: added #15, removed #3'],
  'DELETE /api/groups/:id': ['/api/groups/I2', {}, {}, 'deleted group I2'],
  'POST /api/notifications/mark-read': ['/api/notifications/mark-read', {}, {}, 'marked notifications read (a desk job)'],
  'DELETE /api/notifications/:id': ['/api/notifications/1', {}, {}, 'removed a notification (a desk job)'],
  'DELETE /api/notifications': ['/api/notifications', {}, {}, 'cleared notifications (a desk job)'],
};

const record = (extra, [p, body], method) => ({ id: 'd1-1', at: '2026-10-31T10:00:00.000Z', device: 'd1', change: { method, path: p, body }, ...extra });

test('every route in the table has a sample and says its words', () => {
  for (const route of ROUTES) {
    const sample = SAMPLES[route.key];
    assert.ok(sample, `no sample for ${route.key}`);
    const [p, body, extra, words] = sample;
    assert.strictEqual(describeChange(record(extra, [p, body], route.method)), words, route.key);
  }
  for (const key of Object.keys(SAMPLES)) assert.ok(ROUTES.some((r) => r.key === key), `${key} is sampled but not in the table`);
});

test('every write route in route.js has a description', () => {
  const guards = ROUTE_JS.split('\n').filter((line) => /method === '(?:POST|PUT|PATCH|DELETE)'/.test(line) && !/^\s*\/\//.test(line));
  assert.ok(guards.length >= 20, `found ${guards.length} write guard lines`);
  for (const line of guards) {
    assert.ok(ROUTES.some((r) => line.includes(r.marker)), `a write route has no description: ${line.trim()}`);
  }
  for (const route of ROUTES) assert.ok(guards.some((line) => line.includes(route.marker)), `${route.key} names a guard that route.js no longer has: ${route.marker}`);
});

test('a card edit names its fields; a status alone is a move', () => {
  const edit = (body) => describeChange(record({}, ['/api/cards/412', body], 'PATCH'));
  assert.strictEqual(edit({ title: 'T', priority: 'High' }), 'edited #412: title, priority');
  assert.strictEqual(edit({ status: 'done', title: 'T' }), 'edited #412: status, title');
});

test('a temporary id reads as it is, a real one with its hash', () => {
  assert.strictEqual(describeChange(record({}, ['/api/cards/n1/archive', {}], 'POST')), 'archived n1');
  assert.strictEqual(describeChange(record({}, ['/api/cards/G7/archive', { package: 'q4' }], 'POST')), 'archived #G7 into the package q4');
});

test('a route nobody described says so plainly, never blank', () => {
  assert.strictEqual(describeChange(record({}, ['/api/surprise', {}], 'POST')), 'POST /api/surprise');
});

test('a card without its temporary id still reads as a created card', () => {
  assert.strictEqual(describeChange(record({}, ['/api/cards', { title: 'T' }], 'POST')), 'created a card "T"');
});

test('a note with a duration says its range, or its length when it has no time', () => {
  const add = (body) => describeChange(record({}, ['/api/notes', { day: '2026-10-16', note: 'x', ...body }], 'POST'));
  assert.strictEqual(add({ target: '7', at: '10:30', duration: '45m' }), 'added a note to #7 at 10:30–11:15');
  assert.strictEqual(add({ target: '7', at: '', duration: '1h30' }), 'added a 1h30m note to #7');
  assert.strictEqual(add({ duration: '2h' }), 'added a 2h note for 2026-10-16');
  assert.strictEqual(add({ target: '7', at: '10:30' }), 'added a note to #7');
});

test('a note save that changes the time, the day or the length says what the note is now', () => {
  const ref = { ...NOTE_REF, expect: { ...NOTE_REF.expect, duration: '45m' } };
  const edit = (body, r = ref) => describeChange(record({}, ['/api/notes', { ref: r, ...body }], 'PATCH'));
  assert.strictEqual(edit({ day: '2026-11-04', at: '10:30', duration: '45m' }, { ...ref, day: '2026-11-03', expect: { ...ref.expect, at: '10:00', duration: '45m' } }), 'edited a note on #7, now 2026-11-04 10:30–11:15');
  assert.strictEqual(edit({ at: '10:30' }), 'edited a note on #7, now 2026-10-16 10:30–11:15');
  assert.strictEqual(edit({ duration: '1h' }), 'edited a note on #7, now 2026-10-16 09:10–10:10');
  assert.strictEqual(edit({ day: '2026-10-17' }), 'edited a note on #7, now 2026-10-17 09:10–09:55');
  assert.strictEqual(edit({ at: '' }), 'edited a note on #7, now 2026-10-16 untimed, 45m');
  assert.strictEqual(edit({ duration: null }), 'edited a note on #7, now 2026-10-16 09:10');
  assert.strictEqual(edit({ at: '09:10', note: 'x' }), 'edited a note on #7');
  assert.strictEqual(edit({ day: '2026-10-16', note: 'x' }), 'edited a note on #7');
  assert.strictEqual(edit({ at: '08:00' }, NOTE_REF), 'edited a note on #7, now 2026-10-16 08:00');
});

test('a note with no card reads with its day, never with an empty #', () => {
  const noCard = { ...NOTE_REF, target: '' };
  const send = (method, p, body) => describeChange(record({}, [p, body], method));
  assert.strictEqual(send('POST', '/api/notes', { day: '2026-11-03', target: '', note: 'x' }), 'added a note for 2026-11-03');
  assert.strictEqual(send('POST', '/api/notes', { day: '2026-11-03', target: '', note: 'x', at: '10:30', duration: '45m' }), 'added a note for 2026-11-03 at 10:30–11:15');
  assert.strictEqual(send('POST', '/api/notes', { day: '2026-11-03', target: '7', note: 'x' }), 'added a note to #7');
  assert.strictEqual(send('PATCH', '/api/notes', { ref: noCard, note: 'x' }), 'edited a note of 2026-10-16');
  assert.strictEqual(send('PATCH', '/api/notes', { ref: noCard, day: '2026-10-17' }), 'edited a note of 2026-10-16, now 2026-10-17 09:10');
  assert.strictEqual(send('DELETE', '/api/notes', { ref: noCard }), 'deleted a note of 2026-10-16');
  assert.strictEqual(send('DELETE', '/api/notes', { ref: NOTE_REF }), 'deleted a note on #7');
});

test('an assign names the board\'s day for either end that is no card', () => {
  const assign = (ref, to) => describeChange(record({}, ['/api/notes/assign', { ref, to }], 'POST'));
  const noCard = { ...NOTE_REF, target: '' };
  assert.strictEqual(assign(NOTE_REF, '3'), 'moved a note from #7 to #3');
  assert.strictEqual(assign(noCard, '3'), "moved a note from the board's 2026-10-16 to #3");
  assert.strictEqual(assign(NOTE_REF, ''), "moved a note from #7 to the board's 2026-10-16");
  assert.strictEqual(assign(NOTE_REF, undefined), "moved a note from #7 to the board's 2026-10-16");
  assert.strictEqual(assign(noCard, ''), "moved a note from the board's 2026-10-16 to the board's 2026-10-16");
});

test('a saved day of work time is named by its day, the usual hours are not', () => {
  assert.strictEqual(describeChange(record({}, ['/api/work-time', { day: '2026-12-17', ranges: [[540, 720]] }], 'POST')), 'changed the work time of 2026-12-17 (a desk job)');
  assert.strictEqual(describeChange(record({}, ['/api/work-time', { day: '2026-12-17', ranges: null }], 'POST')), 'changed the work time of 2026-12-17 (a desk job)');
});
