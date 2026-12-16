const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../plugin/skills/web/scripts/server');

// The Time view's six config lines through the server: each is one top-level line of config.yaml
// (docs/adr/0017), a default removes its line, and the board payload carries them as settings.time.

const BASE = 'name: t\nlogbook: logbook\ngroups: .groups\n';

function tmpBoard(text = BASE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-time-settings-'));
  if (text !== null) fs.writeFileSync(path.join(dir, 'config.yaml'), text);
  return dir;
}

async function withServer(dir, fn) {
  const srv = createServer(dir);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try { return await fn(base); } finally { srv.close(); }
}

async function req(base, method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

const set = (base, key, value, version) => req(base, 'POST', '/api/config', { key, value, ...(version === undefined ? {} : { version }) });
const config = (dir) => fs.readFileSync(path.join(dir, 'config.yaml'), 'utf8');
const time = async (base) => (await req(base, 'GET', '/api/board')).json.settings.time;

const OFF = { on: false, by: '', marks: [], fill: 'never', mode: 'after', workTime: false };

test('the payload carries settings.time with every default filled in', async () => {
  await withServer(tmpBoard(), async (base) => assert.deepStrictEqual(await time(base), OFF));
  await withServer(tmpBoard(null), async (base) => assert.deepStrictEqual(await time(base), OFF));
});

test('the six lines are read into settings.time, and on is false while the logbook is off', async () => {
  const lines = 'timeTracking: true\ntimeBy: "@human"\ntimeMarks: ["@afk", "@hitl"]\ntimeFill: all\ntimeFillMode: both\nworkTime: true\n';
  await withServer(tmpBoard(`${BASE}${lines}`), async (base) => {
    assert.deepStrictEqual(await time(base), { on: true, by: '@human', marks: ['@afk', '@hitl'], fill: 'all', mode: 'both', workTime: true });
  });
  await withServer(tmpBoard(`name: t\n${lines}`), async (base) => {
    assert.deepStrictEqual(await time(base), { on: false, by: '@human', marks: ['@afk', '@hitl'], fill: 'all', mode: 'both', workTime: true });
  });
});

test('a line that does not read is absent in the payload and never throws', async () => {
  const dir = tmpBoard(`${BASE}timeTracking: maybe\ntimeBy: [[\ntimeMarks: {{\ntimeFill: [all\ntimeFillMode: "sideways\nworkTime: \x00\n`);
  await withServer(dir, async (base) => {
    const answer = await req(base, 'GET', '/api/board');
    assert.strictEqual(answer.status, 200);
    assert.deepStrictEqual(answer.json.settings.time, OFF);
  });
});

test('each line saves on its own, in the config order below noteDuration, and a default removes its line', async () => {
  const dir = tmpBoard('name: t\nlogbook: logbook\nnoteDuration: 15m\ngroups: .groups\n');
  await withServer(dir, async (base) => {
    assert.strictEqual((await set(base, 'workTime', true)).status, 200);
    assert.strictEqual((await set(base, 'timeFillMode', 'both')).status, 200);
    assert.strictEqual((await set(base, 'timeFill', 'open')).status, 200);
    assert.strictEqual((await set(base, 'timeMarks', ['@afk', '@hitl'])).status, 200);
    assert.strictEqual((await set(base, 'timeBy', ' @human ')).status, 200);
    const saved = await set(base, 'timeTracking', true);
    assert.strictEqual(saved.status, 200);
    assert.deepStrictEqual(saved.json.settings.time, { on: true, by: '@human', marks: ['@afk', '@hitl'], fill: 'open', mode: 'both', workTime: true });
    assert.strictEqual(config(dir), 'name: t\nlogbook: logbook\nnoteDuration: 15m\ntimeTracking: true\ntimeBy: "@human"\ntimeMarks: ["@afk", "@hitl"]\ntimeFill: open\ntimeFillMode: both\nworkTime: true\ngroups: .groups\n');
    assert.strictEqual((await set(base, 'timeFill', 'never')).status, 200);
    assert.strictEqual((await set(base, 'timeFillMode', 'after')).status, 200);
    assert.strictEqual((await set(base, 'timeMarks', [])).status, 200);
    assert.strictEqual((await set(base, 'timeBy', '')).status, 200);
    assert.strictEqual((await set(base, 'timeTracking', false)).status, 200);
    assert.strictEqual((await set(base, 'workTime', false)).status, 200);
    assert.strictEqual(config(dir), 'name: t\nlogbook: logbook\nnoteDuration: 15m\ngroups: .groups\n');
    assert.deepStrictEqual(await time(base), OFF);
  });
});

test('null and an empty value remove a line, and removing one that is not there changes nothing', async () => {
  const dir = tmpBoard(`${BASE}timeBy: "@a"\ntimeMarks: ["@b"]\n`);
  await withServer(dir, async (base) => {
    assert.strictEqual((await set(base, 'timeBy', null)).status, 200);
    assert.strictEqual((await set(base, 'timeMarks', null)).status, 200);
    assert.strictEqual(config(dir), BASE);
    for (const key of ['timeBy', 'timeMarks', 'timeFill', 'timeFillMode', 'timeTracking', 'workTime']) assert.strictEqual((await set(base, key, null)).status, 200, key);
    assert.strictEqual(config(dir), BASE);
  });
});

test('a save keeps every other byte of config.yaml, comments, unknown keys and CRLF line endings included', async () => {
  const raw = '# mine\r\nname: t\r\nlogbook: logbook   # notes\r\nfuture: 1\r\nassignees:\r\n  - handle: "@a"\r\n';
  const dir = tmpBoard(raw);
  await withServer(dir, async (base) => {
    assert.strictEqual((await set(base, 'timeTracking', true)).status, 200);
    assert.strictEqual((await set(base, 'timeMarks', ['@x'])).status, 200);
    assert.strictEqual(config(dir), '# mine\r\nname: t\r\nlogbook: logbook   # notes\r\ntimeTracking: true\r\ntimeMarks: ["@x"]\r\nfuture: 1\r\nassignees:\r\n  - handle: "@a"\r\n');
    assert.strictEqual((await set(base, 'timeMarks', null)).status, 200);
    assert.strictEqual((await set(base, 'timeTracking', null)).status, 200);
    assert.strictEqual(config(dir), raw);
  });
});

test('a line that is already there, hand-written or odd, is replaced in place', async () => {
  const dir = tmpBoard(`${BASE}timeFill: sometimes   # mine\ntimeMarks: [broken\nworkTime: yes\n`);
  await withServer(dir, async (base) => {
    assert.strictEqual((await set(base, 'timeFill', 'all')).status, 200);
    assert.strictEqual((await set(base, 'timeMarks', ['@a'])).status, 200);
    assert.strictEqual((await set(base, 'workTime', true)).status, 200);
    assert.strictEqual(config(dir), `${BASE}timeFill: all\ntimeMarks: ["@a"]\nworkTime: true\n`);
  });
});

test('time tracking needs the logbook: turning it on without one is a 409 that writes nothing, turning it off always works', async () => {
  const dir = tmpBoard('name: t\n');
  await withServer(dir, async (base) => {
    const refused = await set(base, 'timeTracking', true);
    assert.strictEqual(refused.status, 409);
    assert.match(refused.json.error, /logbook/);
    assert.strictEqual(config(dir), 'name: t\n');
    assert.strictEqual((await set(base, 'timeTracking', false)).status, 200);
    assert.strictEqual((await set(base, 'timeFill', 'all')).status, 200, 'the other lines do not need it');
  });
  const outside = tmpBoard('name: t\ntimeTracking: true\nlogbook: ../elsewhere\n');
  await withServer(outside, async (base) => {
    assert.strictEqual((await set(base, 'timeTracking', false)).status, 200);
    assert.strictEqual(config(outside), 'name: t\nlogbook: ../elsewhere\n');
  });
});

test('a value a line does not take is a 400 that writes nothing', async () => {
  const dir = tmpBoard(`${BASE}timeFill: open\n`);
  const before = config(dir);
  await withServer(dir, async (base) => {
    const bad = [
      ['timeTracking', 'true'], ['timeTracking', 1], ['timeTracking', undefined],
      ['timeBy', 'human'], ['timeBy', '@a b'], ['timeBy', 5], ['timeBy', ['@a']], ['timeBy', '@a\n@b'], ['timeBy', '@'],
      ['timeMarks', '@afk'], ['timeMarks', ['afk']], ['timeMarks', ['@a', 5]], ['timeMarks', [['@a']]], ['timeMarks', ['@a\n@b']], ['timeMarks', true],
      ['timeFill', 'sometimes'], ['timeFill', true], ['timeFill', 'OPEN'],
      ['timeFillMode', 'sideways'], ['timeFillMode', 2],
      ['workTime', 'yes'], ['workTime', 1],
    ];
    for (const [key, value] of bad) {
      const refused = await set(base, key, value);
      assert.strictEqual(refused.status, 400, `${key} ${JSON.stringify(value)}`);
      assert.ok(refused.json.error.length > 0);
    }
    assert.strictEqual(config(dir), before);
  });
});

test('a handle is kept once and in order, whatever the page sent', async () => {
  const dir = tmpBoard();
  await withServer(dir, async (base) => {
    const saved = await set(base, 'timeMarks', ['@afk', ' @hitl ', '@afk']);
    assert.strictEqual(saved.status, 200);
    assert.deepStrictEqual(saved.json.settings.time.marks, ['@afk', '@hitl']);
    assert.match(config(dir), /timeMarks: \["@afk", "@hitl"\]\n/);
  });
});

test('a save that read config.yaml before it changed on disk is a 409 and writes nothing, for every time line', async () => {
  const dir = tmpBoard();
  await withServer(dir, async (base) => {
    const stale = (await req(base, 'GET', '/api/board')).json.settings.version;
    fs.writeFileSync(path.join(dir, 'config.yaml'), `${BASE}# edited by hand\n`);
    const edited = config(dir);
    const tries = [['timeTracking', true], ['timeBy', '@a'], ['timeMarks', ['@a']], ['timeFill', 'all'], ['timeFillMode', 'both'], ['workTime', true]];
    for (const [key, value] of tries) {
      const refused = await set(base, key, value, stale);
      assert.strictEqual(refused.status, 409, key);
      assert.match(refused.json.error, /changed on disk/);
    }
    assert.strictEqual(config(dir), edited);
    const fresh = (await req(base, 'GET', '/api/board')).json.settings.version;
    assert.strictEqual((await set(base, 'timeFill', 'all', fresh)).status, 200);
  });
});
