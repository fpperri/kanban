const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeRoute } = require('../../plugin/skills/web/scripts/route');
const { applyTray } = require('../../plugin/skills/web/scripts/apply-tray');
const { readNotifications } = require('../../plugin/skills/web/scripts/notifications-store');

// The one rename module, reached three ways: the route, the tray's replay and the kanban skill's script.

const SCRIPT = path.join(__dirname, '..', '..', 'plugin', 'skills', 'kanban', 'scripts', 'rename_card.js');
const CONFIG = 'name: t\nnextId: 40\nlogbook: .logbook/<card>\nscratchpad: .scratchpad/<card>\ntodos: .todo/<card>\n';
const card = (id, title) => `---\nid: ${id}\nstatus: todo\npriority: Normal\nwaiting_for: []\ntags: []\n---\n\n# ${title}\n\nbody\n`;
const SEED = {
  'config.yaml': CONFIG,
  '0007.old-title.card.md': card(7, 'Old title'),
  '0003.three.card.md': card(3, 'Three'),
  '.logbook/0007.old-title/2026.12.01.0007.logbook.md': '---\nentries:\n  - at: "09:10"\n    by: "@human"\n    note: n\n---\n',
  '.todo/0007.old-title/0007.todo.md': '- [ ] a\n',
};

function board() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-rename-route-'));
  for (const [rel, text] of Object.entries(SEED)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const tree = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); out.push(path.relative(dir, f)); if (e.isDirectory()) walk(f); } };
  walk(dir);
  return out.sort();
};

test('the route answers the plan for a dry run, and renames for real', () => {
  const dir = board();
  const route = makeRoute(dir);
  const before = tree(dir);
  const dry = route('POST', '/api/cards/7/rename', { title: 'New title', dryRun: true });
  assert.strictEqual(dry.status, 200);
  assert.deepStrictEqual(dry.body.plan.file, { from: '0007.old-title.card.md', to: '0007.new-title.card.md' });
  assert.strictEqual(dry.body.plan.folders.length, 2);
  assert.deepStrictEqual(tree(dir), before);
  const done = route('POST', '/api/cards/7/rename', { title: 'New title', version: dry.body.plan.version });
  assert.strictEqual(done.status, 200);
  assert.strictEqual(done.body.ok, true);
  assert.ok(fs.existsSync(path.join(dir, '.logbook/0007.new-title')));
  assert.strictEqual(readNotifications(dir)[0].from, 'web:rename');
  const board2 = route('GET', '/api/board').body;
  assert.strictEqual(board2.active.find((c) => c.id === '7').file, '0007.new-title.card.md');
});

test('the route refuses what it cannot rename, with the status of the refusal', () => {
  const dir = board();
  const route = makeRoute(dir);
  assert.strictEqual(route('POST', '/api/cards/99/rename', { title: 'x' }).status, 404);
  assert.strictEqual(route('POST', '/api/cards/7/rename', { title: '' }).status, 400);
  assert.strictEqual(route('POST', '/api/cards/7/rename', { title: 'Old title' }).status, 409);
  assert.strictEqual(route('POST', '/api/cards/7/rename', { title: 'New', version: 'old' }).status, 409);
  assert.strictEqual(route('PATCH', '/api/cards/7', { title: 'Only the H1' }).status, 200);
  assert.ok(fs.existsSync(path.join(dir, '0007.old-title.card.md')), 'a plain title edit keeps the file name');
  assert.ok(fs.existsSync(path.join(dir, '.logbook/0007.old-title')), 'and the folders');
});

const rec = (id, change, extra = {}) => ({ id, at: '2026-12-17T09:00:00', device: 'phone', change, ...extra });

test('a tray replays a rename through the same route, and refuses one whose title moved at the desk', () => {
  const dir = board();
  const report = applyTray({ dir, records: [rec('r1', { method: 'POST', path: '/api/cards/7/rename', body: { title: 'New title' } }, { before: { title: 'Old title' } })] });
  assert.deepStrictEqual(report.refused, []);
  assert.strictEqual(report.applied.length, 1);
  assert.ok(fs.existsSync(path.join(dir, '0007.new-title.card.md')) && fs.existsSync(path.join(dir, '.todo/0007.new-title')));

  const stale = board();
  fs.writeFileSync(path.join(stale, '0007.old-title.card.md'), card(7, 'Retitled at the desk'));
  const r = applyTray({ dir: stale, records: [rec('r2', { method: 'POST', path: '/api/cards/7/rename', body: { title: 'New title' } }, { before: { title: 'Old title' } })] });
  assert.strictEqual(r.refused.length, 1);
  assert.match(r.refused[0].reason, /title changed at the desk since/);
  assert.ok(fs.existsSync(path.join(stale, '0007.old-title.card.md')));
});

const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('the skill script is a dry run until --apply, then --verify, --undo and --resume work from its journal', () => {
  const dir = board();
  const before = tree(dir);
  const dry = run(dir, '--id', '7', '--title', 'New title');
  assert.strictEqual(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /file {3}0007\.old-title\.card\.md -> 0007\.new-title\.card\.md/);
  assert.match(dry.stdout, /dry run: nothing written/);
  assert.deepStrictEqual(tree(dir), before);

  const applied = run(dir, '--id', '7', '--title', 'New title', '--apply');
  assert.strictEqual(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /verify ok/);
  assert.strictEqual(readNotifications(dir)[0].from, 'skill:kanban-rename');
  assert.strictEqual(run(dir, '--id', '7', '--verify', '--title', 'New title').status, 0);
  assert.strictEqual(run(dir, '--id', '7', '--verify', '--title', 'Other').status, 1);
  assert.strictEqual(run(dir, '--id', '7', '--undo').status, 1, 'nothing to undo once it finished');

  const same = run(dir, '--id', '7', '--title', 'New title');
  assert.strictEqual(same.status, 1);
  assert.match(same.stdout, /REFUSED nothing to rename/);
});

test('the skill script answers a usage mistake with 2', () => {
  const dir = board();
  assert.strictEqual(run(dir).status, 2);
  assert.strictEqual(run(dir, '--id', '7').status, 2);
  assert.strictEqual(run(dir, '--id', '7', '--undo', '--verify').status, 2);
  assert.strictEqual(run(path.join(dir, 'nope'), '--id', '7', '--title', 'x').status, 2);
  assert.strictEqual(run(dir, '--id', '99', '--title', 'x', '--apply').status, 1);
});
