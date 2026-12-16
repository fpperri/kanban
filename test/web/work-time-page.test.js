const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPage } = require('../../plugin/skills/web/scripts/artifact-build');
const { routeSources } = require('../../plugin/skills/web/scripts/route-sources');
const { boot } = require('../../plugin/skills/web/scripts/page-source');
const { pageData: dataOf } = require('./helpers/page-data');

// The hours of work in a built page: work-time.yaml comes along with the board's files, the route code that
// reads it runs in the page, and a save of it is a desk job there, as a setting is.

const HOURS = 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00, 13:00-17:00"\n    days: [mon, tue, wed, thu, fri]\nchanged:\n  2026-12-17: none\n';
const memoryStorage = () => {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); } };
};

function tmpBoard(config = 'name: timed\nlogbook: logbook\ntimeTracking: true\nworkTime: true\n') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-work-time-page-'));
  const dir = path.join(root, 'proj', '.kanban');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.yaml'), config);
  fs.writeFileSync(path.join(dir, 'work-time.yaml'), HOURS);
  fs.writeFileSync(path.join(dir, '0001.one.card.md'), '---\nid: 1\nstatus: todo\npriority: Normal\ntags: []\n---\n\n# One\n');
  return { root, dir };
}

test('the route code the page runs includes the work-time store and the pure module it reads with', () => {
  const sources = routeSources();
  assert.ok('scripts/work-time-store.js' in sources);
  assert.ok('web/work-time.js' in sources);
  assert.ok('web/days.js' in sources);
});

test('the built page carries work-time.yaml and answers the hours from it', async () => {
  const { root, dir } = tmpBoard();
  try {
    const { html } = buildPage({ boardDir: dir });
    const data = dataOf(html);
    const name = Object.keys(data.files).find((f) => f.endsWith('/proj/.kanban/work-time.yaml'));
    assert.ok(name, Object.keys(data.files).join('\n'));
    assert.strictEqual(data.files[name], HOURS);
    const src = boot(data, { storage: memoryStorage(), device: 'd' });
    const load = (await src.request('GET', '/api/board')).json;
    assert.deepStrictEqual(load.settings.time, { on: true, by: '', marks: [], fill: 'never', mode: 'after', workTime: true });
    assert.deepStrictEqual(load.workTime.hours, [{ from: '2026-12-14', usual: [[540, 720], [780, 1020]], days: [1, 2, 3, 4, 5], own: {} }]);
    assert.deepStrictEqual(load.workTime.changed, { '2026-12-17': [] });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a built page of a board with time tracking off carries no hours', async () => {
  const { root, dir } = tmpBoard('name: timed\nlogbook: logbook\n');
  try {
    const src = boot(dataOf(buildPage({ boardDir: dir }).html), { storage: memoryStorage(), device: 'd' });
    assert.strictEqual((await src.request('GET', '/api/board')).json.workTime, null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the built page refuses a save of the hours as a desk job and queues nothing', async () => {
  const { root, dir } = tmpBoard();
  try {
    const src = boot(dataOf(buildPage({ boardDir: dir }).html), { storage: memoryStorage(), device: 'd' });
    const refused = await src.request('POST', '/api/work-time', { day: '2026-12-18', ranges: [[540, 720]] });
    assert.strictEqual(refused.status, 403);
    assert.match(refused.json.error, /desk job/);
    const setting = await src.request('POST', '/api/config', { key: 'timeFill', value: 'all' });
    assert.deepStrictEqual(refused.json, setting.json, 'the same words as a setting');
    assert.deepStrictEqual(src.records(), []);
    assert.strictEqual((await src.request('GET', '/api/board')).json.source.queued, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a page built over part of the board still carries the hours, which no card owns', async () => {
  const { root, dir } = tmpBoard('name: timed\nlogbook: logbook\ntimeTracking: true\nsnapshotQuery: tags:keep\n');
  fs.writeFileSync(path.join(dir, '0002.two.card.md'), '---\nid: 2\nstatus: todo\npriority: Normal\ntags: [keep]\n---\n\n# Two\n');
  try {
    const data = dataOf(buildPage({ boardDir: dir }).html);
    assert.ok(Object.keys(data.files).some((f) => f.endsWith('/work-time.yaml')));
    assert.ok(!Object.keys(data.files).some((f) => f.endsWith('0001.one.card.md')), 'the card the query leaves out is not carried');
    const src = boot(data, { storage: memoryStorage(), device: 'd' });
    assert.strictEqual((await src.request('GET', '/api/board')).json.workTime.hours.length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
