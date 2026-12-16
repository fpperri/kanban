const { test, after } = require('node:test');
const assert = require('node:assert');

const scenario = require('./browser/scenarios/graph-flow-parents');
const scenarios = require('./browser/scenarios');
const { graphBuild } = require('../../plugin/skills/web/web/graph-model');
const { graphFlowPlace, graphFlowMarks } = require('../../plugin/skills/web/web/graph-flow');
const { loadBoard, cleanUp } = require('./helpers/fan-boards');

// The graph-flow-parents scenario only runs in a browser (in CI). Here its lists are held to the Flow layout over
// the plan board's own cards, so a wrong expectation fails in the unit suite and not only in a slow browser run.

after(cleanUp);

const board = loadBoard('plan');
const CASE = scenario.CASES.plan;
const sorted = (list) => [...list].map(Number).sort((a, b) => a - b);
const modelOf = (cards = board.all) => graphBuild(cards, { ctx: board.ctx, hierarchy: board.config.hierarchy, types: board.config.types, visibleIds: new Set(board.live.map((c) => c.id)) });
const flowOf = (deps, lanes = false, model = modelOf()) => graphFlowPlace(model, { deps, lanes, parents: true });
const pairs = (list) => list.map((l) => `${l.from}>${l.to}`).sort();

test('the scenario is in the runner, on the plan board', () => {
  assert.strictEqual(scenarios.find((s) => s.name === 'graph-flow-parents'), scenario);
  assert.strictEqual(scenario.board, 'plan');
  assert.ok(scenario.timeoutMs >= 60000 && scenario.timeoutMs <= 120000);
});

test('the columns, their headings and the strip are the Flow layout\'s with Parents on, in frontier and in all', () => {
  for (const deps of ['frontier', 'all']) {
    const flow = flowOf(deps);
    assert.deepStrictEqual(flow.columns.map((c) => sorted(c.ids)), CASE[deps].columns, deps);
    assert.deepStrictEqual(graphFlowMarks(flow).texts.map((t) => t.text), CASE[deps].heads, deps);
    assert.strictEqual(flow.strip.count, CASE.strip, deps);
  }
});

test('the arrows are the last children, and the lanes hold their own cards as dots with the counts the scenario says', () => {
  const flow = flowOf('all', true);
  assert.deepStrictEqual(pairs(flow.parentArrows), CASE.arrows.slice().sort());
  assert.deepStrictEqual(flow.lanes.map((l) => sorted(l.ids)), CASE.lanes.ids);
  assert.deepStrictEqual(flow.lanes.map((l) => `${l.header.count} card${l.header.count === 1 ? '' : 's'} \u00b7 ${l.header.ready} ready`), CASE.lanes.counts);
  for (const [id, kids] of Object.entries(CASE.lanes.kids)) {
    assert.strictEqual(flow.lanes.find((l) => l.key === id).head, id);
    for (const k of kids) assert.ok(flow.pos.get(id).x > flow.pos.get(String(k)).x, `${id} is right of ${k}`);
  }
  assert.strictEqual(flow.lanes.find((l) => l.key === '27').head, null);
});

test('a click on the parent lights it with its children and the two arrows between lit cards', () => {
  const model = modelOf();
  const flow = flowOf('all');
  const { graphNeighbours } = require('../../plugin/skills/web/web/graph-model');
  assert.deepStrictEqual(sorted(graphNeighbours(model, String(CASE.lone.card), ['wait', 'parent'])), CASE.lone.lit);
  const lit = new Set(CASE.lone.lit.map(String));
  assert.deepStrictEqual(pairs(flow.parentArrows.filter((l) => lit.has(l.from) && lit.has(l.to))), CASE.lone.parentLit.slice().sort());
});

test('a child made to wait for its own parent keeps the dependency and loses the parent link, and no loop column appears', () => {
  const lw = CASE.loopWait;
  const cards = board.all.map((c) => (c.id === String(lw.card) ? { ...c, waiting_for: lw.waits.map(String) } : c));
  assert.deepStrictEqual(board.all.find((c) => c.id === String(lw.card)).waiting_for.map(Number).sort(), lw.wasWaits, 'the board is what the scenario says');
  const flow = flowOf('frontier', false, modelOf(cards));
  assert.ok(!pairs(flow.parentLinks).includes(lw.left));
  assert.ok(pairs(flow.parentArrows).includes(lw.kept[0]));
  assert.ok(!flow.columns.some((c) => c.label === 'loop'));
  assert.ok(modelOf(cards).links.some((l) => l.kind === 'wait' && l.from === '1' && l.to === String(lw.card)));
});
