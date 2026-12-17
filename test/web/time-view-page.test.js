const { test } = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./helpers/page-vm');

// The real page, run in a vm (helpers/page-vm.js): the Time view's seams with the page. The view shows only
// while time tracking is on, a saved or linked view `time` is the Board while it is off, the view's filter is
// the one every other view has (the pills, the box while it isolates, the header's iteration), and the context
// every part reads counts the board's notes. The pure rules are pinned in time-range, time-model and
// time-parts tests; the view drawn in a browser is scenarios/time.js.

const card = (id, over = {}) => ({
  id, title: `Card ${id}`, body: '', status: 'todo', priority: 'Normal', waiting_for: [], blocked: null,
  review: null, tags: [], assignee: null, type: null, start_date: null, end_date: null, due_date: null,
  parent: null, rank: null, file: `/board/${id}.card.md`, archived: false, ...over,
});
const group = (id, name, folder, start, end, cards) => ({ id, name, folder, start_date: start, end_date: end, auto_join: true, cards, extra: {}, file: `.groups/${folder}/${id}.md` });
const note = (day, target, at, duration, extra = {}) => ({ day, target, index: 0, at, duration: duration || null, by: '@human', note: `note on ${target}`, audit: null, file: `logbook/${day}.${target}.md`, ...extra });
const TIME_VIEW = { 'kanban.plan.view.mode': 'time' };
const TIME_ON = { on: true, by: '', marks: [], fill: 'never', mode: 'after', workTime: false };

function boardWith({ time = TIME_ON, iterations = false } = {}) {
  return {
    projectName: 'plan',
    statuses: ['backlog', 'todo', 'doing', 'done'],
    priorities: ['High', 'Normal', 'Low'],
    assignees: [], tags: [], types: [], notifications: [],
    active: [card('3'), card('7', { status: 'doing' }), card('15', { status: 'done' })],
    archived: [card('9', { archived: true, status: 'done' })],
    iterations,
    groups: {
      folder: '.groups', folders: ['', 'iteration'], prefixes: { iteration: 'I' }, skipped: [],
      list: [
        group('I1', 'zephyr-1', 'iteration', '2026-12-07', '2026-12-11', ['3', '9']),
        group('I2', 'zephyr-2', 'iteration', '2026-12-14', '2026-12-25', ['7', '15']),
      ],
    },
    logbook: {
      folder: 'logbook',
      notes: [
        note('2026-12-14', '3', '09:00', '1h'),
        note('2026-12-14', '7', '10:00', '30m'),
        note('2026-12-15', '15', '09:00', '2h'),
        note('2026-12-15', '9', '09:00', '45m'),
        note('2026-12-15', 'I2', '11:00', '15m'),
        note('2026-12-15', '', '11:30', '30m'),
        note('2026-12-09', '3', '09:00', '3h'),
      ],
    },
    settings: { time },
    workTime: time.on ? { hours: [], changed: {}, version: 'v1' } : null,
  };
}

async function pageOn({ today = '2026-12-16', stored = {}, board = boardWith(), search = '' } = {}) {
  const page = loadPage({ board, stored, search });
  page.ctx.localTodayStr = () => today;
  await page.start();
  assert.deepStrictEqual(page.failures.map((e) => e.message), [], 'the page starts without an error');
  return page;
}

const run = (page, code) => JSON.parse(page.run(`JSON.stringify(${code})`));

test('with the switch off a saved view time is the Board, and the views are the five there were', async () => {
  const page = await pageOn({ board: boardWith({ time: { ...TIME_ON, on: false } }), stored: { 'kanban.plan.view.mode': 'time' } });
  assert.strictEqual(page.run('loadViewMode()'), 'board');
  assert.deepStrictEqual(run(page, 'viewsShown().map((v) => v.id)'), ['board', 'calendar', 'gantt', 'map', 'graph']);
  assert.strictEqual(page.run('state.workTime'), null);
});

test('with the switch off a linked view=time is the Board too, and nothing is written over what was saved', async () => {
  const stored = { 'kanban.plan.view.mode': 'map' };
  const page = await pageOn({ board: boardWith({ time: { ...TIME_ON, on: false } }), stored, search: '?view=time' });
  assert.strictEqual(page.run('loadViewMode()'), 'board');
  assert.strictEqual(stored['kanban.plan.view.mode'], 'map');
});

test('with the switch on the saved view time is the Time view, and it is offered as a view', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.view.mode': 'time' } });
  assert.strictEqual(page.run('loadViewMode()'), 'time');
  assert.deepStrictEqual(run(page, 'viewsShown().map((v) => v.id)'), ['board', 'calendar', 'gantt', 'map', 'graph', 'time']);
  assert.deepStrictEqual(run(page, 'viewButtonsModel("time").find((r) => r.id === "time")'), { id: 'time', label: 'Board view', icon: 'board', pressed: true });
});

test('a linked view=time opens the Time view while the switch is on', async () => {
  const page = await pageOn({ search: '?view=time' });
  assert.strictEqual(page.run('loadViewMode()'), 'time');
});

test('setView goes to the Time view only while it is on', async () => {
  const on = await pageOn();
  on.run("setView('time')");
  assert.strictEqual(on.run('loadViewMode()'), 'time');
  const off = await pageOn({ board: boardWith({ time: { ...TIME_ON, on: false } }) });
  off.run("setView('time')");
  assert.strictEqual(off.run('loadViewMode()'), 'board');
});

test('the page keeps the hours of work the payload carries, null while time tracking is off', async () => {
  const page = await pageOn();
  assert.deepStrictEqual(run(page, 'state.workTime'), { hours: [], changed: {}, version: 'v1' });
});

test('it opens on the iteration that holds today, else this week', async () => {
  const page = await pageOn();
  assert.deepStrictEqual(run(page, 'timeContext().days').length, 12);
  assert.strictEqual(run(page, 'timeUi.range.id'), 'I2');
  const between = await pageOn({ today: '2026-12-12' });
  assert.deepStrictEqual(run(between, 'timeContext().days'), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.strictEqual(run(between, 'timeUi.range.kind'), 'week');
});

test('the context counts the notes of the range with the board\'s settings and keeps the others out', async () => {
  const page = await pageOn();
  assert.deepStrictEqual(run(page, 'timeContext().rows.map((r) => [r.target, r.kind, r.logged])'), [['3', 'card', 60], ['7', 'card', 30], ['9', 'card', 45], ['15', 'card', 120], ['I2', 'group', 15], ['', 'loose', 30]]);
});

const outside = (page) => run(page, '(() => { const c = timeContext(); return { shown: c.shown && [...c.shown].sort(), outside: c.split.outside }; })()');

test('Archive is off to start, so the archived card\'s hours are outside the selection, and with it on nothing is', async () => {
  const page = await pageOn();
  assert.deepStrictEqual(outside(page), { shown: ['', '15', '3', '7', 'I2'], outside: { logged: 45, filled: 0 } });
  page.run("loadStatusFilter().archive = true");
  assert.deepStrictEqual(outside(page), { shown: null, outside: { logged: 0, filled: 0 } });
});

test('a status pill that is off takes the hours of its cards with it, to the outside and to no other card', async () => {
  const page = await pageOn();
  page.run("loadStatusFilter().archive = true; loadStatusFilter().done = false");
  const { shown, outside: out } = JSON.parse(page.run('JSON.stringify((() => { const c = timeContext(); return { shown: [...c.shown].sort(), outside: c.split.outside }; })())'));
  assert.deepStrictEqual(shown, ['', '3', '7', '9', 'I2'], 'card 15 is done; card 9 is done too, but archived cards answer to the Archive pill');
  assert.deepStrictEqual(out, { logged: 120, filled: 0 });
  assert.strictEqual(run(page, 'timeContext().split.shown.find((r) => r.target === "7").logged'), 30, 'the card that stays keeps its own hours');
});

test('the header\'s iteration cuts the cards and leaves the group row and the loose row', async () => {
  const page = await pageOn({ board: boardWith({ iterations: true }) });
  page.run("loadStatusFilter().archive = true");
  assert.strictEqual(page.run('iterationPickNow()'), 'I2');
  assert.deepStrictEqual(outside(page), { shown: ['', '15', '7', 'I2'], outside: { logged: 60 + 45, filled: 0 } });
});

test('a search that isolates cuts the cards to its matches and takes out the loose row and a group with none of them', async () => {
  const page = await pageOn({ stored: TIME_VIEW });
  page.run("loadStatusFilter().archive = true");
  page.input.typed('title:"Card 7"');
  assert.notStrictEqual(page.run('isolateNow()'), null, 'typing isolates in the Time view to start');
  assert.deepStrictEqual(outside(page).shown, ['7', 'I2'], 'the group lists card 7');
  page.input.typed('title:"Card 3"');
  assert.deepStrictEqual(outside(page).shown, ['3'], 'the group lists none of what the box matches, and the loose row goes');
  page.input.typed('group:I2');
  assert.deepStrictEqual(outside(page).shown, ['15', '7', 'I2']);
});

test('a search that does not isolate cuts nothing', async () => {
  const page = await pageOn({ stored: { ...TIME_VIEW, 'kanban.plan.typing.isolates': JSON.stringify({ time: false }) } });
  page.run("loadStatusFilter().archive = true");
  page.input.typed('title:"Card 7"');
  assert.strictEqual(page.run('isolateNow()'), null);
  assert.strictEqual(outside(page).shown, null);
});

test('the Markdown holds the table, the totals, the filter\'s hours and the notes that need a look', async () => {
  const page = await pageOn();
  const text = page.run('timeSummaryMarkdown(timeContext())');
  assert.match(text, /^## Time, #I2 zephyr-2 · Mon 14 Dec to Fri 25 Dec 2026\n\n\| Card \| Mon 14 Dec \|/);
  assert.match(text, /^\| #3 Card 3 \| 1h \|.* \| 1h \|$/m);
  assert.match(text, /^\| #I2 zephyr-2 \| {2}\| 15m \|.* \| 15m \|$/m);
  assert.match(text, /^\| No card \| {2}\| 30m \|.* \| 30m \|$/m);
  assert.match(text, /^\| \*\*Total\*\* \| 1h30m \| 2h45m \|.* \| 4h15m \|$/m);
  assert.match(text, /45m outside the selection, so this total is a part of the whole\./);
  assert.match(text, /Needs a look \(1\):\n- Tue 15 Dec 11:30 · no card · "note on"\n$/);
});

test('the filter\'s signature changes with a pill, so Got it holds only until the filter changes', async () => {
  const page = await pageOn();
  const sign = () => page.run('kanbanTimeModel.timeFilterSignature(timeFilterNow())');
  const first = sign();
  assert.strictEqual(sign(), first);
  page.run('loadStatusFilter().todo = false');
  assert.notStrictEqual(sign(), first);
});

test('the Time view draws on a page with its switch on without an error, with its Summary, Calendar and Audit parts', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.view.mode': 'time' } });
  assert.deepStrictEqual(page.failures, []);
  const keys = run(page, 'kanbanTimeParts.list().map((p) => p.key)');
  assert.ok(['summary', 'calendar', 'audit'].every((k) => keys.includes(k)), keys.join());
});

test('a page built without part of the board says so in the header and the Markdown, and the desk\'s page says nothing', async () => {
  const desk = await pageOn();
  assert.strictEqual(run(desk, 'timeBuiltWords()'), '');
  assert.ok(!run(desk, 'timeBarHtml(timeContext(), "")').includes('tv-built'));
  const built = { ...boardWith(), snapshot: { query: 'tags:ui', archive: false, label: 'tags:ui · live cards only', archiveHeld: { carried: 0, total: 4 } } };
  const page = await pageOn({ board: built });
  const words = 'This page was built without part of the board (only the cards that match "tags:ui"; 1 of 5 archived cards), so these hours count only the notes it carries.';
  assert.strictEqual(run(page, 'timeBuiltWords()'), words);
  assert.ok(run(page, 'timeBarHtml(timeContext(), "")').includes(`<div class="tv-built" role="status">${words.replace(/"/g, '&quot;')}</div>`));
  assert.ok(run(page, 'timeSummaryMarkdown(timeContext())').includes(`**${words}**`));
});

test('an iteration picked in the header takes the Time view to its days, on the pick and on the next visit', async () => {
  const stored = { ...TIME_VIEW };
  const page = await pageOn({ board: boardWith({ iterations: true }), stored });
  assert.strictEqual(page.run('timeUi.range.id'), 'I2');
  page.run("iterationSaveChoice('I1'); timeFollowIteration('I1')");
  assert.strictEqual(page.run('timeUi.range.id'), 'I1');
  const again = await pageOn({ board: boardWith({ iterations: true }), stored });
  assert.strictEqual(again.run('timeUi.range.id'), 'I1', 'the pick is kept, and the range with it');
});

test('the warning knows the iteration that hides hours from a pill that does', async () => {
  const page = await pageOn({ board: boardWith({ iterations: true }), stored: { ...TIME_VIEW } });
  const hides = () => run(page, '(() => { const ctx = timeContext(); return timeIterationHides(ctx, kanbanTimeModel.timeSummary(ctx.days, ctx.split)); })()');
  assert.deepStrictEqual(hides(), { name: '#I2 zephyr-2', others: true }, 'card 3 by the iteration, the archived card 9 by the Archive pill');
  page.run("toggleStatusFilter('archive')");
  assert.deepStrictEqual(hides(), { name: '#I2 zephyr-2', others: false });
  page.run("toggleStatusFilter('archive'); iterationSaveChoice('')");
  assert.deepStrictEqual(hides(), { name: '', others: true });
});
