const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { STATUS_FILTERS, statusFilterTitle } = require('../../plugin/skills/web/web/status-filters');
const { loadPage } = require('./helpers/page-vm');

// The status-filter registry: one entry per view that has status pills (the Map, the Gantt, the
// Calendar, the Graph; the Board has none). It holds each view's pill titles, pinned here as literal
// strings. The set is one for every view: the page tests below pin it.

test('the registry has the Map, the Gantt, the Calendar, the Graph and the Time view, and no entry for the Board', () => {
  assert.deepStrictEqual(Object.keys(STATUS_FILTERS).sort(), ['calendar', 'gantt', 'graph', 'map', 'time']);
  assert.strictEqual(STATUS_FILTERS.board, undefined);
});

test('Map pill titles: a status and Archive name the Map', () => {
  assert.strictEqual(statusFilterTitle('map', 'todo', 'Todo', true),
    'Hide Todo cards on the map');
  assert.strictEqual(statusFilterTitle('map', 'todo', 'Todo', false),
    'Show Todo cards on the map');
  assert.strictEqual(statusFilterTitle('map', 'archive', 'Archive', true),
    'Hide Archive cards on the map');
  assert.strictEqual(statusFilterTitle('map', 'archive', 'Archive', false),
    'Show Archive cards on the map');
});

test('Gantt pill titles', () => {
  assert.strictEqual(statusFilterTitle('gantt', 'doing', 'Doing', true),
    "Hide Doing cards on the timeline (the visible window re-derives from what's left)");
  assert.strictEqual(statusFilterTitle('gantt', 'doing', 'Doing', false),
    "Show Doing cards on the timeline (the visible window re-derives from what's left)");
  assert.strictEqual(statusFilterTitle('gantt', 'archive', 'Archive', true),
    'Hide archived cards on the timeline (dated archived cards render in their own Archive group, muted grey)');
  assert.strictEqual(statusFilterTitle('gantt', 'archive', 'Archive', false),
    'Show archived cards on the timeline (dated archived cards render in their own Archive group, muted grey)');
});

test('Calendar pill titles', () => {
  assert.strictEqual(statusFilterTitle('calendar', 'doing', 'Doing', true), 'Hide Doing cards on the calendar');
  assert.strictEqual(statusFilterTitle('calendar', 'doing', 'Doing', false), 'Show Doing cards on the calendar');
  assert.strictEqual(statusFilterTitle('calendar', 'archive', 'Archive', true),
    'Hide archived cards on the calendar (dated archived cards render read-only, with the archived ball)');
  assert.strictEqual(statusFilterTitle('calendar', 'archive', 'Archive', false),
    'Show archived cards on the calendar (dated archived cards render read-only, with the archived ball)');
});

test('Time view pill titles', () => {
  assert.strictEqual(statusFilterTitle('time', 'doing', 'Doing', true), 'Hide the hours of Doing cards in the Time view');
  assert.strictEqual(statusFilterTitle('time', 'doing', 'Doing', false), 'Show the hours of Doing cards in the Time view');
  assert.strictEqual(statusFilterTitle('time', 'archive', 'Archive', true), 'Hide the hours of archived cards in the Time view');
  assert.strictEqual(statusFilterTitle('time', 'archive', 'Archive', false), 'Show the hours of archived cards in the Time view');
});

test('Graph pill titles', () => {
  assert.strictEqual(statusFilterTitle('graph', 'doing', 'Doing', true), 'Hide Doing cards on the graph');
  assert.strictEqual(statusFilterTitle('graph', 'doing', 'Doing', false), 'Show Doing cards on the graph');
  assert.strictEqual(statusFilterTitle('graph', 'archive', 'Archive', true), 'Hide archived cards on the graph');
  assert.strictEqual(statusFilterTitle('graph', 'archive', 'Archive', false), 'Show archived cards on the graph');
});


const card = (id, over = {}) => ({
  id, title: `Card ${id}`, body: '', status: 'todo', priority: 'Normal', waiting_for: [], blocked: null,
  review: null, tags: [], assignee: null, type: null, start_date: null, end_date: null, due_date: null,
  parent: null, rank: null, file: `/board/${id}.card.md`, archived: false, ...over,
});
const board = () => ({
  projectName: 'kanban', statuses: ['backlog', 'todo', 'doing', 'done'], priorities: ['High', 'Normal', 'Low'],
  hierarchy: [], assignees: [], tags: [], types: [], notifications: [], active: [card(1), card(2)], archived: [],
});

const KEY = 'kanban.kanban.statusFilter';
const VIEWS = ['map', 'gantt', 'calendar', 'graph'];

test('nothing saved: every view starts with every status on and Archive off, and nothing is written', async () => {
  for (const view of VIEWS) {
    const stored = { 'kanban.kanban.view.mode': view };
    const page = await loadPage({ board: board(), stored }).start();
    assert.deepStrictEqual(page.failures.map((e) => e.message), [], 'the page starts without an error');
    assert.deepStrictEqual(JSON.parse(page.run('JSON.stringify(loadStatusFilter())')),
      { backlog: true, todo: true, doing: true, done: true, archive: false }, view);
    assert.strictEqual(stored[KEY], undefined, 'a default is not written');
  }
});

test('a toggle or a solo is one set: it is written under the shared key, and every view reads it', async () => {
  const stored = { 'kanban.kanban.view.mode': 'map' };
  const page = await loadPage({ board: board(), stored }).start();
  page.run("toggleStatusFilter('todo')");
  assert.strictEqual(JSON.parse(stored[KEY]).todo, false);
  page.run("toggleStatusFilter('archive')");
  assert.strictEqual(JSON.parse(stored[KEY]).archive, true);
  page.run("soloStatusPill('doing')");
  const after = JSON.parse(stored[KEY]);
  assert.deepStrictEqual(after, { backlog: false, todo: false, doing: true, done: false, archive: false });
  for (const view of VIEWS) {
    const again = await loadPage({ board: board(), stored: { ...stored, 'kanban.kanban.view.mode': view } }).start();
    assert.deepStrictEqual(JSON.parse(again.run('JSON.stringify(loadStatusFilter())')), after, view);
  }
});

test('a browser with sets per view starts from the set of the view open last, writes it as the shared set, then reads only that', async () => {
  const stored = {
    'kanban.kanban.view.mode': 'calendar',
    'kanban.kanban.gantt.statusFilter': JSON.stringify({ doing: false }),
    'kanban.kanban.calendar.statusFilter': JSON.stringify({ done: false, archive: true }),
  };
  const page = await loadPage({ board: board(), stored }).start();
  assert.deepStrictEqual(JSON.parse(page.run('JSON.stringify(loadStatusFilter())')),
    { backlog: true, todo: true, doing: true, done: false, archive: true });
  assert.deepStrictEqual(JSON.parse(stored[KEY]), { backlog: true, todo: true, doing: true, done: false, archive: true });
  stored['kanban.kanban.calendar.statusFilter'] = JSON.stringify({ todo: false });
  const again = await loadPage({ board: board(), stored }).start();
  assert.strictEqual(JSON.parse(again.run('JSON.stringify(loadStatusFilter())')).todo, true, 'the old sets are not read again');
});

test('a browser whose view open last has no old set starts from the first found: Map, Gantt, Calendar, Graph', async () => {
  const stored = {
    'kanban.kanban.view.mode': 'map',
    'kanban.kanban.calendar.statusFilter': JSON.stringify({ todo: false }),
    'kanban.kanban.graph.statusFilter': JSON.stringify({ doing: false }),
  };
  const page = await loadPage({ board: board(), stored }).start();
  const f = JSON.parse(page.run('JSON.stringify(loadStatusFilter())'));
  assert.strictEqual(f.todo, false);
  assert.strictEqual(f.doing, true);
});

test('the Board has no status filter entry and no pill is shown there', async () => {
  const page = await loadPage({ board: board(), stored: { 'kanban.kanban.view.mode': 'board' } }).start();
  assert.strictEqual(page.run('searchStatusesChipNames().length'), 0);
});

test('status-filters.js loads from one script tag right after search-panel.js', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', 'app.html'), 'utf8');
  const tags = [...html.matchAll(/<script src="\/([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(tags.filter((t) => t === 'status-filters.js').length, 1);
  assert.strictEqual(tags[tags.indexOf('search-panel.js') + 1], 'status-filters.js');
});

test('the Statuses section takes its titles from the registry; no view builds a status row', () => {
  const web = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', f), 'utf8');
  assert.ok(!web('graph-view.js').includes('statusFilterTitle('), 'the Graph builds no titled pill any more');
  assert.ok(web('search-statuses.js').includes('statusFilterTitle(view, col'));
  assert.doesNotMatch(web('app.js'), /buildMapFilterRow|buildGanttFilterRow|buildCalendarFilterRow/);
});
