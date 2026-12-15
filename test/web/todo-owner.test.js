const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const td = require('../../plugin/skills/web/scripts/todo-store');
const sp = require('../../plugin/skills/web/scripts/scratchpad-store');

// What the palette aimed at no card keeps (docs/adr/0019): a list and a page of the picked iteration, in the
// iteration's own folder, or board-wide when no iteration applies.

function tmpBoard(config = 'name: t\ntodos: lists/<iteration>/<card>\nscratchpad: pads/<iteration>/<card>\ngroups: .groups\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-owner-'));
  fs.writeFileSync(path.join(dir, 'config.yaml'), config);
  return dir;
}

function iteration(dir, id, fileName, start, end) {
  const folder = path.join(dir, '.groups', 'iteration');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${fileName}.md`), `---\nid: ${id}\nname: x\nstart_date: ${start}\nend_date: ${end}\ncards: []\n---\n`);
}

const add = (dir, target, text) => td.addTodo(dir, target, { text, version: td.readTodos(dir, target).version });
const tmpWith2 = () => {
  const dir = tmpBoard();
  iteration(dir, '5', '0005.sprint-496', '2026-10-12', '2026-10-23');
  iteration(dir, '6', '0006.sprint-497', '2026-10-26', '2026-11-06');
  return dir;
};

test('an iteration\'s list is in the iteration\'s folder as _iteration.todo.md', () => {
  const dir = tmpWith2();
  const made = add(dir, '_iteration-6', 'ship it');
  assert.strictEqual(made.target, '_iteration-6');
  assert.strictEqual(made.file, '_iteration.todo.md');
  assert.strictEqual(made.folder, 'lists/0006.sprint-497');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'lists', '0006.sprint-497')), ['_iteration.todo.md']);
});

test('the board-wide list drops both placeholders', () => {
  const dir = tmpWith2();
  const made = add(dir, '_board', 'anything');
  assert.strictEqual(made.file, '_board.todo.md');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'lists')), ['_board.todo.md']);
});

test('an iteration\'s page is in the iteration\'s folder', () => {
  const dir = tmpWith2();
  const page = sp.writePad(dir, '_iteration-5', 'notes');
  assert.strictEqual(page.file, '_iteration.scratchpad.md');
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'pads', '0005.sprint-496')), ['_iteration.scratchpad.md']);
  assert.strictEqual(sp.readPad(dir, '_iteration-5').body, 'notes');
  assert.strictEqual(sp.readPad(dir, '_iteration-6').exists, false);
});

test('an iteration the board does not have is refused, and so is a bad owner', () => {
  const dir = tmpWith2();
  assert.throws(() => td.readTodos(dir, '_iteration-9'), (e) => e.status === 404);
  assert.throws(() => td.readTodos(dir, '_iteration-x'), (e) => e.status === 400);
  assert.throws(() => td.readTodos(dir, '_boards'), (e) => e.status === 400);
  assert.throws(() => td.readTodos(dir, '../_board'), (e) => e.status === 400);
});

test('a path without <iteration> has an iteration refused and one board-wide list', () => {
  const dir = tmpBoard('name: t\ntodos: .todo\ngroups: .groups\n');
  iteration(dir, '5', '0005.sprint-496', '2026-10-12', '2026-10-23');
  assert.throws(() => td.readTodos(dir, '_iteration-5'), (e) => e.status === 404);
  assert.strictEqual(add(dir, '_board', 'x').file, '_board.todo.md');
});

test('an owner list is no card\'s: targets list none, counts carry the owners', () => {
  const dir = tmpWith2();
  add(dir, '_iteration-6', 'a');
  add(dir, '_board', 'b');
  td.setTodo(dir, '_board', { index: 0, done: true, version: td.readTodos(dir, '_board').version });
  add(dir, '7', 'card');
  assert.deepStrictEqual(td.listTargets(dir), ['7']);
  const counts = td.counts(dir);
  assert.deepStrictEqual(counts['_iteration-6'], { open: 1, total: 1 });
  assert.deepStrictEqual(counts._board, { open: 0, total: 1 });
  assert.strictEqual(counts['_iteration-5'], undefined);
});

test('carry moves the open items, children along, and leaves the done ones', () => {
  const dir = tmpWith2();
  fs.mkdirSync(path.join(dir, 'lists', '0005.sprint-496'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lists', '0005.sprint-496', '_iteration.todo.md'),
    '- [ ] one\n  - [x] done child\n  - [ ] open child\n- [x] done\n  - [ ] open under done\n- [ ] two\n');
  add(dir, '_iteration-6', 'already');
  const got = td.carryOpen(dir, '_iteration-6', { from: '_iteration-5', version: td.readTodos(dir, '_iteration-6').version });
  assert.strictEqual(got.moved, 4);
  assert.strictEqual(got.text, '- [ ] already\n- [ ] one\n  - [x] done child\n  - [ ] open child\n- [ ] open under done\n- [ ] two\n');
  assert.strictEqual(td.readTodos(dir, '_iteration-5').text, '- [x] done\n');
});

test('carry with nothing open changes nothing, and a stale version is a 409', () => {
  const dir = tmpWith2();
  add(dir, '_iteration-5', 'a');
  td.setTodo(dir, '_iteration-5', { index: 0, done: true, version: td.readTodos(dir, '_iteration-5').version });
  const none = td.carryOpen(dir, '_iteration-6', { from: '_iteration-5', version: td.readTodos(dir, '_iteration-6').version });
  assert.strictEqual(none.moved, 0);
  add(dir, '_iteration-5', 'b');
  assert.throws(() => td.carryOpen(dir, '_iteration-6', { from: '_iteration-5', version: 'stale' }), (e) => e.status === 409);
  assert.throws(() => td.carryOpen(dir, '_iteration-6', { from: '_iteration-6', version: td.readTodos(dir, '_iteration-6').version }), (e) => e.status === 400);
  assert.strictEqual(td.readTodos(dir, '_iteration-5').lines.filter((l) => l.item && !l.done).length, 1);
});

test('carry keeps a destination with no final line ending intact', () => {
  const dir = tmpWith2();
  fs.mkdirSync(path.join(dir, 'lists', '0005.sprint-496'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lists', '0005.sprint-496', '_iteration.todo.md'), '- [ ] x');
  fs.mkdirSync(path.join(dir, 'lists', '0006.sprint-497'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lists', '0006.sprint-497', '_iteration.todo.md'), '- [ ] y');
  const got = td.carryOpen(dir, '_iteration-6', { from: '_iteration-5', version: td.readTodos(dir, '_iteration-6').version });
  assert.strictEqual(got.text, '- [ ] y\n- [ ] x\n');
});
