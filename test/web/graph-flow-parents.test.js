const { test } = require('node:test');
const assert = require('node:assert');

const { graphBuild, graphLayout, graphLayoutCacheClear, graphSignature, graphPlan, graphNeighbours, graphLit } = require('../../plugin/skills/web/web/graph-model');
const { graphFlowPlace, graphFlowMarks } = require('../../plugin/skills/web/web/graph-flow');

// The Flow's Parents switch at its own seam: with it on a parent link joins a child to its parent
// and reads child to parent, "the parent finishes after the child". The links kept, the columns they
// give, the headings, the strip, the arrows that are drawn (the last children only) and the readiness
// that stays as it is. With the switch off the Flow is what it was.

const CTX = { board: 'kanban', priorities: ['High', 'Normal', 'Low'] };
const HIERARCHY = ['goal', 'strategy'];
const card = (id, extra = {}) => ({
  id: String(id), title: `card ${id}`, status: 'todo', archived: false, parent: null, waiting_for: [], blocked: false, review: false, ...extra,
});
const waits = (id, on, extra = {}) => card(id, { waiting_for: [].concat(on).map(String), ...extra });
const kid = (id, parent, extra = {}) => card(id, { parent: String(parent), ...extra });
const build = (cards, visibleIds = null) => graphBuild(cards, { ctx: CTX, hierarchy: HIERARCHY, visibleIds });
const place = (cards, deps = 'all', parents = true, lanes = false, visibleIds = null) => graphFlowPlace(build(cards, visibleIds), { deps, lanes, parents });
const columnsOf = (flow) => flow.columns.map((c) => [c.label, c.ids.slice().sort((a, b) => a - b)]);
const colIndex = (flow, id) => flow.columns.findIndex((c) => c.ids.includes(String(id)));
const pairs = (list) => list.map((l) => `${l.from}>${l.to}`).sort();
const plain = (f) => JSON.stringify({ ...f, pos: [...f.pos], radius: [...f.radius] });

// --- the switch off ------------------------------------------------------------------

test('parents off: the Flow is what it was, the parent links ignored, and no parent data comes out', () => {
  const cards = [
    card(1, { type: 'goal' }), kid(2, 1), waits(3, 2, { parent: '1' }), kid(4, 1, { type: 'strategy' }), waits(5, 3, { parent: '4' }), kid(6, 4), card(7), card(8),
  ];
  const noParents = cards.map((c) => ({ ...c, parent: null }));
  for (const deps of ['frontier', 'all']) {
    for (const lanes of [false, true]) {
      const off = graphFlowPlace(build(cards), { deps, lanes });
      assert.strictEqual(off.parents, false);
      assert.deepStrictEqual([off.parentLinks, off.parentArrows], [[], []]);
      assert.strictEqual(plain({ ...off, parents: 0 }), plain({ ...graphFlowPlace(build(cards), { deps, lanes, parents: false }), parents: 0 }), `${deps} ${lanes}: parents false is the same as no option`);
      assert.strictEqual(plain({ ...off, parents: 0 }), plain({ ...graphFlowPlace(build(cards), { deps, lanes, parents: 'yes' }), parents: 0 }), `${deps} ${lanes}: only true turns it on`);
      const bare = graphFlowPlace(build(noParents), { deps, lanes });
      if (!lanes) assert.deepStrictEqual([...off.pos], [...bare.pos], `${deps}: the same places as cards with no parent`);
      assert.deepStrictEqual(columnsOf(off).map((c) => c[0]), columnsOf(bare).map((c) => c[0]));
    }
  }
});

test('parents on with no parent link drawn gives the same places as off, and says so', () => {
  const cards = [card(1), waits(2, 1), waits(3, 2), card(4)];
  for (const deps of ['frontier', 'all']) {
    const on = place(cards, deps, true);
    const off = place(cards, deps, false);
    assert.deepStrictEqual([...on.pos], [...off.pos]);
    assert.strictEqual(on.parents, true);
    assert.deepStrictEqual([on.parentLinks, on.parentArrows], [[], []]);
  }
});

// --- placing -------------------------------------------------------------------------

test('all: a parent stands right of its children, and a card that waits for the parent right of that', () => {
  const flow = place([card(1), kid(2, 1), kid(3, 1), waits(4, 3, { parent: '1' }), waits(5, 1)], 'all');
  assert.deepStrictEqual(columnsOf(flow), [
    ['nothing before it', ['2', '3']], ['chain 1', ['4']], ['chain 2', ['1']], ['chain 3', ['5']],
  ]);
  assert.deepStrictEqual(pairs(flow.parentLinks), ['2>1', '3>1', '4>1']);
});

test('a chain of seven tickets ending in three: the parent stands after the chain and three arrows point to it', () => {
  const cards = [card(10), kid(1, 10), waits(2, 1, { parent: '10' }), waits(3, 2, { parent: '10' }), waits(4, 3, { parent: '10' }),
    waits(5, 4, { parent: '10' }), waits(6, 4, { parent: '10' }), waits(7, 4, { parent: '10' })];
  const all = place(cards, 'all');
  assert.deepStrictEqual(columnsOf(all).map((c) => c[0]), ['nothing before it', 'chain 1', 'chain 2', 'chain 3', 'chain 4', 'chain 5']);
  assert.strictEqual(colIndex(all, 10), 5);
  assert.strictEqual(all.parentLinks.length, 7);
  assert.deepStrictEqual(pairs(all.parentArrows), ['5>10', '6>10', '7>10']);
  const frontier = place(cards, 'frontier');
  assert.strictEqual(colIndex(frontier, 10), 5);
  assert.deepStrictEqual(pairs(frontier.parentArrows), ['5>10', '6>10', '7>10']);
  assert.ok(all.parentLinks.every((l) => typeof l.from === 'string' && typeof l.to === 'string'));
});

test('nested parents: each stands right of its children, and a parent is a child of the next', () => {
  const cards = [card(1, { type: 'goal' }), kid(2, 1, { type: 'strategy' }), kid(3, 2), waits(4, 3, { parent: '2' }), kid(5, 1)];
  const flow = place(cards, 'all');
  assert.deepStrictEqual(columnsOf(flow), [
    ['nothing before it', ['3', '5']], ['chain 1', ['4']], ['chain 2', ['2']], ['chain 3', ['1']],
  ]);
  assert.deepStrictEqual(pairs(flow.parentArrows), ['2>1', '4>2', '5>1']);
});

test('a hidden parent leaves no parent link, and the child stays where it was', () => {
  const cards = [card(1), kid(2, 1), waits(3, 2, { parent: '1' })];
  const hidden = place(cards, 'all', true, false, new Set(['2', '3']));
  const bare = place([card(2), waits(3, 2)], 'all', false);
  assert.deepStrictEqual([hidden.parentLinks, hidden.parentArrows], [[], []]);
  assert.deepStrictEqual([...hidden.pos], [...bare.pos]);
  const grand = place([card(1), kid(2, 1), kid(3, 2)], 'all', true, false, new Set(['1', '3']));
  assert.deepStrictEqual(grand.parentLinks, [], 'a card whose parent is hidden is a root');
  assert.strictEqual(grand.strip.count, 2);
});

test('with frontier a done child holds nothing up, and with all it counts', () => {
  const cards = [card(1), kid(2, 1, { status: 'done' }), waits(3, 2, { parent: '1' })];
  assert.deepStrictEqual(columnsOf(place(cards, 'frontier')), [['done', ['2']], ['nothing left before it', ['3']], ['1 step before it', ['1']]]);
  assert.deepStrictEqual(columnsOf(place(cards, 'all')), [['nothing before it', ['2']], ['chain 1', ['3']], ['chain 2', ['1']]]);
  const finished = [card(1), kid(2, 1, { status: 'done' }), kid(3, 1, { archived: true })];
  const flow = place(finished, 'frontier');
  assert.deepStrictEqual(columnsOf(flow), [['done', ['2', '3']], ['nothing left before it', ['1']]]);
  assert.deepStrictEqual(flow.columns.map((c) => c.faded), [true, false]);
  assert.deepStrictEqual(pairs(flow.parentArrows), ['2>1', '3>1'], 'the parent link of a done child is still drawn');
});

test('with frontier the parent of children that wait on a done card is one step after them', () => {
  const flow = place([card(1), kid(2, 1, { status: 'done' }), waits(3, 2, { parent: '1' }), waits(4, 3, { parent: '1' })], 'frontier');
  assert.deepStrictEqual(columnsOf(flow), [['done', ['2']], ['nothing left before it', ['3']], ['1 step before it', ['4']], ['2 steps before it', ['1']]]);
});

test('a parent that is done stands in the done column and its open children are not held up by it', () => {
  const flow = place([card(1, { status: 'done' }), kid(2, 1), waits(3, 2, { parent: '1' })], 'frontier');
  assert.deepStrictEqual(columnsOf(flow), [['done', ['1']], ['nothing left before it', ['2']], ['1 step before it', ['3']]]);
  assert.deepStrictEqual(pairs(flow.parentArrows), ['3>1']);
});

// --- loops ---------------------------------------------------------------------------

test('a child that waits for its own parent keeps the dependency, with no parent link and no loop column', () => {
  const direct = [card(1), waits(2, 1, { parent: '1' })];
  const through = [card(1), waits(2, 3, { parent: '1' }), waits(3, 1)];
  const long = [card(1), waits(2, 3, { parent: '1' }), waits(3, 4), waits(4, 1)];
  for (const cards of [direct, through, long]) {
    for (const deps of ['frontier', 'all']) {
      const on = place(cards, deps, true);
      const off = place(cards, deps, false);
      assert.deepStrictEqual([on.parentLinks, on.parentArrows], [[], []], `${deps}: no parent link`);
      assert.ok(!on.columns.some((c) => c.label === 'loop'), `${deps}: no loop column`);
      assert.deepStrictEqual([...on.pos], [...off.pos], `${deps}: the places are those of the dependencies alone`);
    }
  }
  assert.deepStrictEqual(columnsOf(place(direct, 'all')), [['nothing before it', ['1']], ['chain 1', ['2']]]);
});

test('the link of one child is left out and the link of its sibling is kept', () => {
  const cards = [card(1), waits(2, 1, { parent: '1' }), kid(3, 1)];
  const all = place(cards, 'all');
  assert.deepStrictEqual(pairs(all.parentLinks), ['3>1']);
  assert.deepStrictEqual(columnsOf(all), [['nothing before it', ['3']], ['chain 1', ['1']], ['chain 2', ['2']]]);
  const frontier = place(cards, 'frontier');
  assert.deepStrictEqual(columnsOf(frontier), [['nothing left before it', ['3']], ['1 step before it', ['1']], ['2 steps before it', ['2']]]);
});

test('a real dependency loop beside the parent links is still a loop', () => {
  const cards = [card(1), kid(2, 1), waits(3, 2, { parent: '1' }), waits(4, 5), waits(5, 4), waits(6, 5)];
  const frontier = place(cards, 'frontier');
  assert.deepStrictEqual(columnsOf(frontier).slice(-1), [['loop', ['4', '5', '6']]]);
  const all = place(cards, 'all');
  assert.strictEqual(colIndex(all, 4), colIndex(all, 5), 'the members of a loop share one column');
  assert.ok(colIndex(all, 6) > colIndex(all, 4));
  const waitsForChild = place([waits(1, 2), kid(2, 1)], 'all');
  assert.deepStrictEqual(waitsForChild.parentLinks.length, 1, 'a parent that waits for its child is no loop');
});

test('a parent behind a dependency loop of its children is behind the loop', () => {
  const flow = place([card(1), waits(2, 3, { parent: '1' }), waits(3, 2, { parent: '1' })], 'frontier');
  assert.deepStrictEqual(columnsOf(flow).slice(-1), [['loop', ['1', '2', '3']]]);
});

// --- the arrows ----------------------------------------------------------------------

test('only the last children point to the parent, through any path of dependencies', () => {
  const cards = [card(1), kid(2, 1), kid(3, 1), card(4), waits(5, 4), waits(6, [3, 5]), waits(7, 6, { parent: '1' })];
  const flow = place(cards, 'all');
  assert.deepStrictEqual(pairs(flow.parentLinks), ['2>1', '3>1', '7>1']);
  assert.deepStrictEqual(pairs(flow.parentArrows), ['2>1', '7>1'], 'card 3 reaches card 7 through card 6');
});

test('a child with a path to a sibling that has no arrow of its own still has none', () => {
  const flow = place([card(1), kid(2, 1), waits(3, 2, { parent: '1' }), waits(4, 3, { parent: '1' })], 'all');
  assert.deepStrictEqual(pairs(flow.parentArrows), ['4>1']);
});

test('siblings in a dependency loop with each other all count as last, and none is last when the loop leads on to a sibling', () => {
  const loop = [card(1), waits(2, 3, { parent: '1' }), waits(3, 2, { parent: '1' })];
  for (const deps of ['frontier', 'all']) assert.deepStrictEqual(pairs(place(loop, deps).parentArrows), ['2>1', '3>1'], deps);
  const onward = [...loop, waits(4, 3, { parent: '1' })];
  for (const deps of ['frontier', 'all']) assert.deepStrictEqual(pairs(place(onward, deps).parentArrows), ['4>1'], deps);
});

test('the other children of other parents never count as siblings', () => {
  const flow = place([card(1), card(2), kid(3, 1), waits(4, 3, { parent: '2' })], 'all');
  assert.deepStrictEqual(pairs(flow.parentArrows), ['3>1', '4>2']);
});

test('with frontier an open child\'s path counts only through cards that are not done, with all it counts through every card', () => {
  const cards = [card(1), kid(2, 1), waits(3, 2, { parent: '1', status: 'done' }), waits(4, 3, { parent: '1' })];
  assert.deepStrictEqual(pairs(place(cards, 'frontier').parentArrows), ['2>1', '4>1'], 'card 3 is done: card 2 no longer leads to card 4, and card 3 does');
  assert.deepStrictEqual(pairs(place(cards, 'all').parentArrows), ['4>1']);
  const open = [card(1), kid(2, 1), waits(3, 2, { parent: '1' }), waits(4, 3, { parent: '1' })];
  assert.deepStrictEqual(pairs(place(open, 'frontier').parentArrows), ['4>1']);
});

test('with frontier a done child follows the rule on the whole graph, and a done sibling is no last child for an open one', () => {
  const cards = [card(1), kid(2, 1), waits(3, 2, { parent: '1', status: 'done' })];
  assert.deepStrictEqual(pairs(place(cards, 'frontier').parentArrows), ['2>1', '3>1']);
  const before = [card(1), kid(2, 1, { status: 'done' }), waits(3, 2, { parent: '1' })];
  assert.deepStrictEqual(pairs(place(before, 'frontier').parentArrows), ['3>1']);
});

test('the arrows are drawing only: the places do not depend on which child has the arrow', () => {
  const cards = [card(1), kid(2, 1), waits(3, 2, { parent: '1' }), kid(4, 1)];
  const flow = place(cards, 'all');
  assert.deepStrictEqual(pairs(flow.parentLinks), ['2>1', '3>1', '4>1']);
  assert.deepStrictEqual(pairs(flow.parentArrows), ['3>1', '4>1']);
  assert.strictEqual(colIndex(flow, 1), 2);
});

// --- the headings and the strip ------------------------------------------------------

test('the headings with parents on: frontier counts the steps before a card, all names its first column', () => {
  const cards = [card(1, { status: 'done' }), waits(2, 1), waits(3, 2), waits(4, 3), card(5), kid(6, 5)];
  assert.deepStrictEqual(place(cards, 'frontier').columns.map((c) => c.label), ['done', 'nothing left before it', '1 step before it', '2 steps before it']);
  assert.deepStrictEqual(place(cards, 'frontier', false).columns.map((c) => c.label), ['done', 'ready now', '1 step', '2 steps']);
  assert.deepStrictEqual(place(cards, 'all').columns.map((c) => c.label), ['nothing before it', 'chain 1', 'chain 2', 'chain 3']);
  assert.deepStrictEqual(place(cards, 'all', false).columns.map((c) => c.label), ['waits for nothing', 'chain 1', 'chain 2', 'chain 3']);
  assert.deepStrictEqual(place([card(1, { status: 'done' }), card(2, { status: 'done' }), kid(3, 2, { status: 'done' }), waits(4, 1, { status: 'done' })], 'frontier').columns.map((c) => [c.label, c.count]), [['done', 4], ['nothing left before it', 0]]);
});

test('a card with a parent link and no dependency leaves the strip, and the strip then says no link either way', () => {
  const cards = [card(1), kid(2, 1), card(3), card(4), waits(5, 4)];
  const off = place(cards, 'all', false);
  assert.deepStrictEqual([off.strip.ids, off.strip.label], [['1', '2', '3'], 'no dependency either way']);
  for (const deps of ['frontier', 'all']) {
    const on = place(cards, deps, true);
    assert.deepStrictEqual([on.strip.ids, on.strip.label, on.strip.count], [['3'], 'no link either way', 1], deps);
    assert.ok(colIndex(on, 1) >= 0 && colIndex(on, 2) >= 0, `${deps}: both are in a column`);
  }
  assert.strictEqual(place([card(1), kid(2, 1)], 'all').strip, null, 'no strip when every card has a link');
});

test('with frontier and lanes the strip label is the one it has today', () => {
  const cards = [card(1), kid(2, 1), card(3)];
  assert.strictEqual(place(cards, 'frontier', true, true).strip.label, 'no open dependency');
  assert.strictEqual(place(cards, 'all', true, true).strip.label, 'no link either way');
  assert.strictEqual(place(cards, 'frontier', false, true).strip.label, 'no open dependency');
});

// --- readiness and the lanes ---------------------------------------------------------

const forest = () => [
  card(1, { type: 'goal' }), kid(2, 1), waits(3, 2, { parent: '1' }), kid(4, 1, { type: 'strategy' }),
  waits(5, 3, { parent: '4' }), waits(6, 5, { parent: '4' }), card(7), waits(8, 7, { parent: '7' }), card(9),
  waits(10, 11, { parent: '7' }), card(11, { status: 'done' }), kid(12, 7), waits(13, 12, { parent: '4' }),
];

const laneOf = (flow, id) => flow.lanes.find((l) => l.ids.includes(String(id)));

test('the lanes\' ready counts and their order read the dependencies alone, with the switch on and off, in both Dependencies modes', () => {
  const cards = forest();
  for (const deps of ['frontier', 'all']) {
    const off = place(cards, deps, false, true);
    const on = place(cards, deps, true, true);
    // Card 7 is ready by its dependencies and heads its lane; with the switch on its dot is left out of the count.
    const lead = new Map([['7', 1]]);
    for (const lane of off.lanes) {
      const there = on.lanes.find((l) => l.key === lane.key);
      assert.strictEqual(there.header.ready, lane.header.ready - (lead.get(lane.key) || 0), `${deps}: lane ${lane.key}`);
    }
    const offKeys = off.lanes.map((l) => l.key);
    assert.deepStrictEqual(on.lanes.map((l) => l.key).slice().sort(), offKeys.slice().sort());
    if (deps === 'frontier') assert.deepStrictEqual(on.lanes.map((l) => l.header.ready), on.lanes.map((l) => l.header.ready).slice().sort((a, b) => b - a), 'the most ready lane first');
  }
});

test('a parent that is ready by its dependencies is still counted ready though it stands further right', () => {
  const cards = [card(1, { type: 'goal' }), kid(2, 1), waits(3, 2, { parent: '1' }), waits(4, 9, { parent: '1' }), card(9, { status: 'done' })];
  for (const deps of ['frontier', 'all']) {
    const off = place(cards, deps, false, true);
    const on = place(cards, deps, true, true);
    assert.deepStrictEqual(on.lanes.map((l) => l.header.ready), off.lanes.map((l) => l.header.ready), deps);
    assert.ok(on.lanes[0].header.ready >= 2, `${deps}: card 2 and card 4 are ready`);
  }
  const flow = place([card(1), kid(2, 1), waits(3, 9, { parent: '1' }), card(9, { status: 'done' })], 'frontier', true, true);
  assert.strictEqual(flow.lanes[0].header.ready, 1, 'card 3 waits only on a done card, and the parent link adds nothing');
});

// Variant A: with Parents and Lanes on, a card that heads a lane stands as a dot at the right end of its
// own lane, after its last children; its header stays, and the header's counts leave that dot out.

test('with lanes a card that heads a lane stands in its own lane, right of the other cards of it', () => {
  const cards = forest();
  for (const deps of ['frontier', 'all']) {
    const on = place(cards, deps, true, true);
    assert.strictEqual(laneOf(on, 1).key, '1', 'the goal is in its own lane');
    assert.strictEqual(laneOf(on, 4).key, '4', 'a strategy leaves the lane of its goal for its own');
    assert.strictEqual(laneOf(on, 7).key, '7');
    assert.deepStrictEqual(on.lanes.map((l) => l.head).filter(Boolean).sort(), ['1', '4', '7']);
    for (const lane of on.lanes.filter((l) => l.head)) {
      assert.strictEqual(lane.head, lane.key, 'the head is the lane\'s card');
      for (const link of on.parentLinks.filter((l) => l.to === lane.head)) {
        assert.ok(on.pos.get(lane.head).x > on.pos.get(link.from).x, `${deps}: ${lane.head} is right of its child ${link.from}`);
      }
    }
    for (const lane of on.lanes) for (const id of lane.ids) {
      const col = on.columns.find((c) => c.ids.includes(id));
      const p = on.pos.get(id);
      assert.ok(p.x > col.x && p.x < col.x + col.w, `${deps}: card ${id} stands in the frame of its column`);
    }
    const placed = on.lanes.flatMap((l) => l.ids).concat(on.strip ? on.strip.ids : []);
    assert.deepStrictEqual(placed.slice().sort(), cards.map((c) => c.id).sort(), `${deps}: every card is placed once`);
  }
});

test('a lane\'s header counts the cards and the ready cards without its head dot', () => {
  const cards = forest();
  const on = place(cards, 'all', true, true);
  const lane4 = on.lanes.find((l) => l.key === '4');
  assert.deepStrictEqual(lane4.ids.slice().sort(), ['13', '4', '5', '6']);
  assert.deepStrictEqual([lane4.header.count, lane4.header.ready], [3, 0]);
  const lane7 = on.lanes.find((l) => l.key === '7');
  assert.deepStrictEqual(lane7.ids.slice().sort(), ['10', '12', '7', '8']);
  assert.strictEqual(lane7.header.count, 3);
  assert.strictEqual(lane7.header.ready, 2, 'cards 10 and 12 are ready; card 7 is ready too but is the head dot, and card 8 waits for it');
  const off = place(cards, 'all', false, true);
  assert.deepStrictEqual([off.lanes.find((l) => l.key === '7').header.count, off.lanes.find((l) => l.key === '7').header.ready], [4, 3], 'with the switch off the head is one of its lane\'s cards');
  const text = graphFlowMarks(on, { titleOf: (id) => `t${id}` }).heads.find((h) => h.id === '4').text;
  assert.strictEqual(text, 'strategy · #4 t4 · 3 cards · 0 ready');
});

test('a lane whose cards all head lanes of their own keeps its head alone', () => {
  const cards = [card(1, { type: 'goal' }), kid(2, 1, { type: 'strategy' }), kid(3, 1, { type: 'strategy' }), kid(4, 2), waits(5, 4, { parent: '2' }), kid(6, 3), waits(7, 6, { parent: '3' })];
  const on = place(cards, 'all', true, true);
  const lane1 = on.lanes.find((l) => l.key === '1');
  assert.deepStrictEqual([lane1.ids, lane1.head, lane1.header.count, lane1.header.ready], [['1'], '1', 0, 0]);
  assert.strictEqual(colIndex(on, 1), on.columns.length - 1, 'the goal stands after the last strategies');
  assert.ok(on.pos.get('1').x > on.pos.get('2').x && on.pos.get('1').x > on.pos.get('3').x);
});

test('a parent that heads no lane stays a card of its lane, and a head has a link kept to it', () => {
  const plainParent = [card(1), kid(2, 1), waits(3, 2, { parent: '1' }), kid(4, 2), waits(5, 4, { parent: '2' })];
  const on = place(plainParent, 'all', true, true);
  assert.deepStrictEqual(on.lanes.map((l) => [l.key, l.head, l.ids.slice().sort()]), [['1', '1', ['1', '2', '3', '4', '5']]]);
  assert.strictEqual(on.lanes[0].header.count, 4, 'card 2 is a parent, not a lane head, and stays a card of the lane');
  const looped = place([card(1, { type: 'goal' }), waits(2, 1, { parent: '1' }), kid(3, 1), waits(4, 3, { parent: '1' })], 'all', true, true);
  assert.deepStrictEqual(pairs(looped.parentLinks), ['3>1', '4>1']);
  assert.strictEqual(looped.lanes[0].head, '1', 'the link of the card that waits for it is left out, the others keep it a head');
  const cut = place([card(1, { type: 'goal' }), waits(2, 1, { parent: '1' })], 'all', true, true);
  assert.deepStrictEqual([cut.parentLinks, cut.lanes[0].head, cut.lanes[0].header.count], [[], null, 2], 'no link kept to it: it is no head and stays a card of its lane');
});

test('with the switch off there is no head, and a lane is what it was; without lanes there is no lane to lead', () => {
  const cards = forest();
  for (const deps of ['frontier', 'all']) {
    assert.ok(place(cards, deps, false, true).lanes.every((l) => l.head === null && l.header.count === l.ids.length));
    assert.ok(place(cards, deps, true, false).lanes.every((l) => !l.head));
  }
});

test('with frontier a lane folds when every card of it, its head included, is done', () => {
  const done = (c) => ({ ...c, status: 'done' });
  const cards = [done(card(1, { type: 'goal' })), done(kid(2, 1)), done(waits(3, 2, { parent: '1' })), card(10, { type: 'goal' }), kid(11, 10), waits(12, 11, { parent: '10' })];
  const on = place(cards, 'frontier', true, true);
  assert.deepStrictEqual(on.lanes.map((l) => l.key), ['10']);
  assert.deepStrictEqual(on.strip.ids.slice().sort(), ['1', '2', '3']);
  const open = place([card(1, { type: 'goal' }), done(kid(2, 1)), done(waits(3, 2, { parent: '1' }))], 'frontier', true, true);
  assert.deepStrictEqual(open.lanes.map((l) => [l.key, l.header.count, l.header.ready]), [['1', 2, 0]], 'an open head keeps a lane of done cards');
});

test('the places are the same every time, and the model is left alone', () => {
  const cards = forest();
  const model = build(cards);
  const before = JSON.stringify(model.links);
  for (const deps of ['frontier', 'all']) {
    assert.strictEqual(plain(graphFlowPlace(model, { deps, lanes: true, parents: true })), plain(graphFlowPlace(model, { deps, lanes: true, parents: true })));
  }
  assert.strictEqual(JSON.stringify(model.links), before);
});

// --- long chains ---------------------------------------------------------------------

test('a chain of thousands of cards under one parent is laid out without a deep recursion, with one arrow', () => {
  const n = 6000;
  const cards = [card(1), kid(2, 1)];
  for (let i = 3; i <= n + 1; i++) cards.push(waits(i, i - 1, { parent: '1' }));
  for (const deps of ['frontier', 'all']) {
    for (const lanes of [false, true]) {
      const flow = place(cards, deps, true, lanes);
      assert.strictEqual(flow.columns.length, n + 1, `${deps} ${lanes}`);
      assert.strictEqual(colIndex(flow, 1), n);
      assert.strictEqual(flow.parentLinks.length, n);
      assert.deepStrictEqual(pairs(flow.parentArrows), [`${n + 1}>1`]);
    }
  }
});

test('a ring of thousands of children under one parent and nested parents thousands deep finish', () => {
  const n = 5000;
  const ring = [card(1)];
  for (let i = 0; i < n; i++) ring.push(waits(i + 2, ((i + 1) % n) + 2, { parent: '1' }));
  const looped = place(ring, 'frontier');
  assert.strictEqual(looped.parentArrows.length, n, 'a ring of siblings are all last');
  const deep = [card(1)];
  for (let i = 2; i <= n; i++) deep.push(kid(i, i - 1));
  const nested = place(deep, 'all');
  assert.strictEqual(nested.columns.length, n);
  assert.strictEqual(nested.parentArrows.length, n - 1);
});

test('many children with no dependency each point to the parent', () => {
  const cards = [card(1)];
  for (let i = 2; i <= 3001; i++) cards.push(kid(i, 1));
  const flow = place(cards, 'all');
  assert.strictEqual(flow.parentArrows.length, 3000);
  assert.deepStrictEqual(flow.columns.map((c) => c.count), [3000, 1]);
});

// --- the Graph model -----------------------------------------------------------------

test('the Graph model hands the switch to the Flow, and keeps a layout with it apart from one without', () => {
  graphLayoutCacheClear();
  const m = build([card(1), kid(2, 1), waits(3, 2, { parent: '1' })]);
  const off = graphLayout(m, 'flow', { deps: 'all' });
  const on = graphLayout(m, 'flow', { deps: 'all', parents: true });
  assert.notStrictEqual(on, off);
  assert.strictEqual(graphLayout(m, 'flow', { deps: 'all', parents: true }), on, 'the same switch is the same layout');
  assert.strictEqual(graphLayout(m, 'flow', { deps: 'all', parents: false }), off);
  assert.deepStrictEqual([off.flow.parents, on.flow.parents], [false, true]);
  assert.deepStrictEqual(pairs(on.flow.parentArrows), ['3>1']);
  assert.notStrictEqual(graphSignature(m, 'flow', { parents: true }), graphSignature(m, 'flow', {}));
  assert.strictEqual(graphSignature(m, 'flow', { parents: false }), graphSignature(m, 'flow', {}));
  assert.strictEqual(graphSignature(m, 'hierarchy', { parents: true }), graphSignature(m, 'hierarchy', {}));
});

// --- the plan ------------------------------------------------------------------------

test('the plan draws a parent arrow from each last child to its parent, after the dependencies\' own, and none with the switch off', () => {
  const m = build([card(1), kid(2, 1), waits(3, 2, { parent: '1' }), kid(4, 1), waits(5, 9), card(9)]);
  const plan = (parents) => graphPlan(m, graphLayout(m, 'flow', { deps: 'all', parents }), { kind: 'flow' });
  assert.deepStrictEqual(plan(false).links.map((l) => l.kind), ['wait', 'wait']);
  const on = plan(true);
  const arrows = on.links.filter((l) => l.kind === 'parent');
  assert.deepStrictEqual(arrows.map((l) => `${l.from}>${l.to}`).sort(), ['3>1', '4>1']);
  assert.ok(arrows.every((l) => l.arrow && l.cls === 'graph-link graph-link-parent graph-link-flow-parent'));
  assert.ok(on.links.filter((l) => l.kind === 'wait').every((l) => l.cls === 'graph-link graph-link-wait' && l.arrow));
  const flow = graphLayout(m, 'flow', { deps: 'all', parents: true }).flow;
  const a = arrows.find((l) => l.from === '3');
  const from = flow.pos.get('3');
  assert.ok(a.d.startsWith(`M${Math.round(from.x * 100) / 100} ${Math.round(from.y * 100) / 100}C`), 'it leaves the child to the right');
  assert.strictEqual(new Set(on.links.map((l) => l.d)).size, on.links.length, 'each line has a path of its own');
});

test('a lone card lights with its parent links too when the Graph asks for both kinds, and a line lights with its two cards', () => {
  const m = build([card(1), kid(2, 1), waits(3, 2, { parent: '1' })]);
  assert.deepStrictEqual([...graphNeighbours(m, '1', 'wait')].sort(), ['1']);
  assert.deepStrictEqual([...graphNeighbours(m, '1', ['wait', 'parent'])].sort(), ['1', '2', '3']);
  assert.deepStrictEqual([...graphNeighbours(m, '2', ['wait', 'parent'])].sort(), ['1', '2', '3']);
  const plan = graphPlan(m, graphLayout(m, 'flow', { deps: 'all', parents: true }), { kind: 'flow' });
  const lit = graphLit(m, ['1', '3'], plan.links);
  assert.deepStrictEqual([...lit.links].map((i) => `${plan.links[i].from}>${plan.links[i].to}`), ['3>1']);
});
