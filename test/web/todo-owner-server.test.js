const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../plugin/skills/web/scripts/server');

// The todo list and the scratchpad of what the palette aimed at no card: `_board`, and `_iteration-<id>` for a
// iteration, through the server's HTTP API, with POST .../carry moving an iteration's open todos to the next.

const CONFIG = ['name: t', 'nextId: 30', 'groups: .groups', 'iterations: true', 'scratchpad: pads/<iteration>/<card>', 'todos: lists/<iteration>/<card>', 'prefixes:', '  I: .groups/iteration', ''].join('\n');
const iteration = (id, name, start) => `---\nid: ${id}\nname: ${name}\nstart_date: ${start}\nend_date: ${start}\ncards: []\n---\n`;

function tmpBoard(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-owner-srv-'));
  fs.writeFileSync(path.join(dir, 'config.yaml'), CONFIG);
  const all = { '.groups/iteration/I0001.one.md': iteration('I1', 'one', '2026-10-01'), '.groups/iteration/I0002.two.md': iteration('I2', 'two', '2026-10-15'), ...files };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

async function withServer(dir, fn) {
  const srv = createServer(dir);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.close(); }
}

async function req(base, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* an unmatched route answers plain text */ }
  return { status: res.status, json };
}

const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

test('an iteration\'s list and page are read and written through their owner path', async () => {
  const dir = tmpBoard();
  await withServer(dir, async (base) => {
    const got = await req(base, 'GET', '/api/todos/_iteration-I2');
    assert.strictEqual(got.status, 200);
    assert.strictEqual(got.json.todos.exists, false);
    const added = await req(base, 'POST', '/api/todos/_iteration-I2', { text: 'ship', version: got.json.todos.version });
    assert.strictEqual(added.status, 201);
    assert.strictEqual(read(dir, 'lists/I0002.two/_iteration.todo.md'), '- [ ] ship\n');
    assert.strictEqual((await req(base, 'PUT', '/api/scratchpad/_iteration-I2', { body: 'a pad' })).status, 200);
    assert.strictEqual(read(dir, 'pads/I0002.two/_iteration.scratchpad.md'), 'a pad');
    assert.strictEqual((await req(base, 'PUT', '/api/scratchpad/_board', { body: 'board pad' })).status, 200);
    assert.strictEqual(read(dir, 'pads/_board.scratchpad.md'), 'board pad');
    assert.strictEqual((await req(base, 'GET', '/api/todos/_iteration-I9')).status, 404);
    assert.strictEqual((await req(base, 'GET', '/api/todos/_nothing')).status, 404);
  });
});

test('the board payload counts the owners and lists no owner as a card', async () => {
  const dir = tmpBoard({ 'lists/I0001.one/_iteration.todo.md': '- [ ] a\n- [x] b\n', 'lists/_board.todo.md': '- [ ] c\n' });
  await withServer(dir, async (base) => {
    const todos = (await req(base, 'GET', '/api/board')).json.todos;
    assert.deepStrictEqual(todos.targets, []);
    assert.deepStrictEqual(todos.counts, { _board: { open: 1, total: 1 }, '_iteration-I1': { open: 1, total: 2 } });
  });
});

test('POST .../carry moves the open todos of the earlier iteration to this one', async () => {
  const dir = tmpBoard({ 'lists/I0001.one/_iteration.todo.md': '- [ ] a\n- [x] b\n- [ ] c\n' });
  await withServer(dir, async (base) => {
    const here = await req(base, 'GET', '/api/todos/_iteration-I2');
    const moved = await req(base, 'POST', '/api/todos/_iteration-I2/carry', { from: '_iteration-I1', version: here.json.todos.version });
    assert.strictEqual(moved.status, 200);
    assert.strictEqual(moved.json.todos.moved, 2);
    assert.strictEqual(read(dir, 'lists/I0002.two/_iteration.todo.md'), '- [ ] a\n- [ ] c\n');
    assert.strictEqual(read(dir, 'lists/I0001.one/_iteration.todo.md'), '- [x] b\n');
    const stale = await req(base, 'POST', '/api/todos/_iteration-I2/carry', { from: '_iteration-I1', version: here.json.todos.version });
    assert.strictEqual(stale.status, 409);
  });
});

test('an owner has no folder browser', async () => {
  await withServer(tmpBoard(), async (base) => {
    assert.strictEqual((await req(base, 'GET', '/api/scratchpad/_iteration-I2/files')).status, 404);
  });
});

test('the docs name the owner files and the carry route the code uses', () => {
  const docs = fs.readFileSync(path.join(__dirname, '../../docs/web.md'), 'utf8');
  const api = fs.readFileSync(path.join(__dirname, '../../plugin/skills/web/references/api.md'), 'utf8');
  const kit = fs.readFileSync(path.join(__dirname, '../../plugin/skills/kanban/references/notes-kit.md'), 'utf8');
  for (const name of ['_iteration.todo.md', '_iteration.scratchpad.md', '_board.todo.md', '_board.scratchpad.md']) {
    for (const [what, text] of [['web.md', docs], ['api.md', api], ['notes-kit.md', kit]]) assert.ok(text.includes(name), `${what} names ${name}`);
  }
  assert.ok(api.includes('POST /api/todos/<owner>/carry'));
});
