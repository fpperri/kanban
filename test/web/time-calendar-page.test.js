const { test } = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./helpers/page-vm');

// The real page, run in a vm (helpers/page-vm.js): the Time view's Calendar part registers itself, is the part a
// browser kept, and draws a board with work time on, a changed day, a note with no length, a mark and a note with no
// time, without an error. The rules are in time-calendar.test.js; the part drawn and dragged in a browser is
// scenarios/time-calendar.js.

const card = (id) => ({
  id, title: `Card ${id}`, body: '', status: 'todo', priority: 'Normal', waiting_for: [], blocked: null,
  review: null, tags: [], assignee: null, type: null, start_date: null, end_date: null, due_date: null,
  parent: null, rank: null, file: `/board/${id}.card.md`, archived: false,
});
const note = (day, target, at, duration, extra = {}) => ({ day, target, index: 0, at, duration: duration || null, by: '@human', note: `note on ${target}`, audit: null, file: `logbook/${day}.${target}.md`, ...extra });
const TIME = { on: true, by: '', marks: ['@afk'], fill: 'open', mode: 'after', workTime: true };

const board = {
  projectName: 'plan',
  statuses: ['backlog', 'todo', 'doing', 'done'],
  priorities: ['High', 'Normal', 'Low'],
  assignees: [], tags: [], types: [], notifications: [],
  active: [card('3'), card('7')],
  archived: [],
  iterations: false,
  groups: { folder: '.groups', folders: [''], prefixes: {}, skipped: [], list: [] },
  logbook: {
    folder: 'logbook',
    notes: [
      note('2026-12-14', '3', '09:00', '1h'),
      note('2026-12-14', '7', '11:00'),
      note('2026-12-15', '3', '09:30', null, { by: '@afk' }),
      note('2026-12-15', '7', null, '30m'),
      note('2026-12-16', '7', '10:00', '30m'),
    ],
  },
  settings: { time: TIME },
  workTime: { hours: [], changed: { '2026-12-15': [[9 * 60, 12 * 60], [13 * 60, 16 * 60]] }, version: 'v1' },
};

async function pageOn(part = 'calendar') {
  const stored = { 'kanban.plan.view.mode': 'time', 'kanban.plan.time.view': JSON.stringify({ part, kind: 'week' }) };
  const page = loadPage({ board, stored, search: '' });
  page.ctx.localTodayStr = () => '2026-12-16';
  await page.start();
  assert.deepStrictEqual(page.failures.map((e) => e.message), [], 'the page starts without an error');
  return page;
}

test('the Calendar registers as a part, between Summary and the rest, with its own label', async () => {
  const page = await pageOn('summary');
  assert.deepStrictEqual(JSON.parse(page.run('JSON.stringify(kanbanTimeParts.list().map((p) => [p.key, p.label]))')).slice(0, 2), [['summary', 'Summary'], ['calendar', 'Calendar']]);
});

test('the part a browser kept is the Calendar, and it draws a board with work time on and a changed day without an error', async () => {
  const page = await pageOn();
  assert.strictEqual(page.run('timeUi.part'), 'calendar');
  assert.deepStrictEqual(page.failures, []);
  assert.strictEqual(page.run('tcUi.ctx.days.length'), 7);
  assert.strictEqual(page.run('tcUi.drag'), null);
});

test('the context the part reads has the changed day\'s ranges and the usual ones beside them', async () => {
  const page = await pageOn();
  assert.strictEqual(page.run("JSON.stringify(tcUi.ctx.rangesOf('2026-12-15'))"), '[[540,720],[780,960]]');
  assert.strictEqual(page.run("JSON.stringify(tcUi.ctx.usualOf('2026-12-15'))"), '[[540,720],[780,1020]]');
  assert.strictEqual(page.run("kanbanTimeCalendar.tcDayChanged(tcUi.ctx.workTime, '2026-12-15')"), true);
});

test('with work time off the part draws the notes and no red line, and the hours are none', async () => {
  const off = { ...board, settings: { time: { ...TIME, workTime: false } } };
  const stored = { 'kanban.plan.view.mode': 'time', 'kanban.plan.time.view': JSON.stringify({ part: 'calendar', kind: 'week' }) };
  const page = loadPage({ board: off, stored, search: '' });
  page.ctx.localTodayStr = () => '2026-12-16';
  await page.start();
  assert.deepStrictEqual(page.failures, []);
  assert.strictEqual(page.run("tcUi.ctx.rangesOf('2026-12-15')"), null);
  assert.strictEqual(page.run("tcUi.ctx.usualOf('2026-12-15')"), null);
});

test('a draw while a drag is held drops it and lets the poll go', async () => {
  const page = await pageOn();
  page.run("tcUi.drag = { el: { releasePointerCapture() {} }, col: { querySelector: () => null }, pointerId: 1 }; isDragging = true;");
  page.run('tcCancelDrag()');
  assert.strictEqual(page.run('tcUi.drag'), null);
  assert.strictEqual(page.run('isDragging'), false);
});

const heldEdge = (moved) => `tcUi.drag = { kind: 'edge', moved: ${moved}, el: { releasePointerCapture() {} }, col: { querySelector: () => null }, shown: { classList: { remove() {} }, style: {} }, base: { top: '', height: '' }, pointerId: 1 }; isDragging = true;`;
const swallowed = (page) => page.run("(() => { let stopped = false; tcOnSwallow({ preventDefault() {}, stopPropagation() { stopped = true; } }); return stopped; })()");

test('Escape during an edge drag, then the release, swallows the click that follows; the next click is its own', async () => {
  const page = await pageOn();
  page.run(heldEdge(true));
  page.run("tcOnEscape({ key: 'Escape', preventDefault() {}, stopPropagation() {} })");
  assert.strictEqual(page.run('tcUi.drag'), null);
  page.run('tcOnUp({ pointerId: 1 }, true)');
  assert.strictEqual(swallowed(page), true, 'the click after the release opens nothing');
  assert.strictEqual(swallowed(page), false, 'the next click is a real one');
});

test('Escape before the drag moved leaves the click alone, and a later press forgets an Escape that was never released', async () => {
  const page = await pageOn();
  page.run(heldEdge(false));
  page.run("tcOnEscape({ key: 'Escape', preventDefault() {}, stopPropagation() {} })");
  page.run('tcOnUp({ pointerId: 1 }, true)');
  assert.strictEqual(swallowed(page), false);
  page.run(heldEdge(true));
  page.run("tcOnEscape({ key: 'Escape', preventDefault() {}, stopPropagation() {} })");
  page.run("tcOnDown({ button: 0, target: { closest: () => null } })");
  page.run('tcOnUp({ pointerId: 1 }, true)');
  assert.strictEqual(swallowed(page), false);
});

test('the words on filled time name its card, or say No card for a loose note', async () => {
  const page = await pageOn();
  const words = (target) => page.run(`tcFilledLabel({ note: { target: ${JSON.stringify(target)} }, start: 600, logged: 0, marksOnly: false }, { side: 'after', from: 780, to: 1020 }, 100)`);
  assert.strictEqual(words('7'), '#7 goes on · 4h filled');
  assert.strictEqual(words(''), 'No card goes on · 4h filled');
});
