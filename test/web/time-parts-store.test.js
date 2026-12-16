const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeRoute } = require('../../plugin/skills/web/scripts/route');
const p = require('../../plugin/skills/web/web/time-parts');

// The usual hours saved and then undone through the page's saves, over the real store: what the undo writes
// is accepted and leaves the hours as they were.

function page(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-time-undo-'));
  fs.writeFileSync(path.join(dir, 'config.yaml'), 'name: t\nlogbook: logbook\ntimeTracking: true\n');
  fs.writeFileSync(path.join(dir, 'work-time.yaml'), file);
  const route = makeRoute(dir);
  let held = route('GET', '/api/board').body.workTime;
  const said = [];
  const failed = [];
  const deps = {
    api: async (method, url, body) => {
      const answer = route(method, url, body);
      if (answer.status >= 400) throw new Error(answer.body.error);
      return answer.body;
    },
    reload: async () => { held = route('GET', '/api/board').body.workTime; },
    noteRef: (n) => n,
    workTime: () => held,
    take: (wt) => { held = wt; },
    say: (message, undo) => said.push({ message, undo }),
    fail: (message) => failed.push(message),
  };
  return { deps, said, failed, saves: p.makeTimeSaves(deps), hours: () => route('GET', '/api/board').body.workTime.hours, file: () => fs.readFileSync(path.join(dir, 'work-time.yaml'), 'utf8') };
}

const NEW = { from: '2026-12-14', usual: [[540, 1020]], days: [1, 2, 3, 4, 5], own: {} };

test('undoing the usual hours keeps a later entry of the same week that was written by hand', async () => {
  const w = page('hours:\n  - from: 2026-11-04\n    usual: "08:00-16:00"\n  - from: 2026-12-16\n    usual: "10:00-14:00"\n');
  const before = w.hours();
  await w.saves.workHours(NEW, 'x');
  assert.deepStrictEqual(w.failed, []);
  await w.said[0].undo();
  assert.deepStrictEqual(w.failed, []);
  const after = w.hours();
  assert.strictEqual(after.length, 2, w.file());
  assert.deepStrictEqual(after[0], before[0]);
  assert.deepStrictEqual(after[1].usual, [[600, 840]]);
  assert.deepStrictEqual(after[1].days, before[1].days);
});

test('undoing the usual hours is accepted when the entry has a weekday line for a day it does not work', async () => {
  const w = page('hours:\n  - from: 2026-12-14\n    usual: "10:00-14:00"\n    days: [mon, tue, wed, thu]\n    fri: "09:00-12:00"\n');
  await w.saves.workHours(NEW, 'x');
  await w.said[0].undo();
  assert.deepStrictEqual(w.failed, []);
  const [entry] = w.hours();
  assert.deepStrictEqual(entry.usual, [[600, 840]]);
  assert.deepStrictEqual(entry.days, [1, 2, 3, 4]);
});
