const { test } = require('node:test');
const assert = require('node:assert');
const { mapRowPositions, mapDependencyPaths, mapParentLinePaths, MAP_HEAD } = require('../../plugin/skills/web/web/map-relations');

const DIMS = { nodeW: 176, nodeH: 58, gapX: 24, gapY: 60, pad: 24 };

// Cards laid out as the Map does: `rows` is a list of rows of ids, all 58 tall.
function layout(rows) {
  const layers = new Map(rows.map((ids, i) => [i, ids]));
  const heights = new Map(rows.flat().map((id) => [id, 58]));
  const layer = new Map(rows.flatMap((ids, i) => ids.map((id) => [id, i])));
  return { pos: mapRowPositions(layers, heights, 'left', DIMS).pos, layer };
}

const nums = (d) => d.match(/-?\d+(?:\.\d+)?/g).map(Number);

// The box of the head at one end of a path: its tip on the end, MAP_HEAD back along the line, MAP_HEAD tall.
function headBox(d, atStart) {
  const n = nums(d);
  const [tx, ty, bx, by] = atStart ? [n[0], n[1], n[2], n[3]] : [n[n.length - 2], n[n.length - 1], n[n.length - 4], n[n.length - 3]];
  const len = Math.hypot(bx - tx, by - ty);
  const ux = (bx - tx) / len, uy = (by - ty) / len;
  const corners = [];
  for (const back of [0, MAP_HEAD]) for (const side of [-MAP_HEAD / 2, MAP_HEAD / 2]) corners.push([tx + ux * back - uy * side, ty + uy * back + ux * side]);
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys), tip: [tx, ty], ux };
}

// Whether any stretch of the line runs through a card's box.
function underCard(d, pos) {
  const n = nums(d);
  const pts = [];
  for (let i = 0; i < n.length; i += 2) pts.push([n[i], n[i + 1]]);
  for (const [id, p] of pos) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      for (let t = 0; t <= 1; t += 0.05) {
        const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        if (x > p.x + 0.5 && x < p.x + DIMS.nodeW - 0.5 && y > p.y + 0.5 && y < p.y + p.h - 0.5) return id;
      }
    }
  }
  return null;
}

function assertOutside(box, pos, what) {
  for (const [id, p] of pos) {
    const apart = box.x2 <= p.x + 0.01 || box.x1 >= p.x + DIMS.nodeW - 0.01 || box.y2 <= p.y + 0.01 || box.y1 >= p.y + p.h - 0.01;
    assert.ok(apart || box.x1 >= p.x + DIMS.nodeW - 0.01, `${what}: the head lies under card ${id}`);
  }
}

const loopHeads = (rows, edges) => {
  const { pos, layer } = layout(rows);
  const { paths } = mapDependencyPaths({ edges }, pos, layer, DIMS);
  return { pos, paths, heads: paths.filter((p) => p.back).map((p) => headBox(p.d, false)) };
};

test('a 2-card loop: the closing line ends level at the right side of its target, the head wholly outside and pointing in', () => {
  const { pos, paths, heads } = loopHeads([[1], [2]], [{ from: 1, to: 2 }, { from: 2, to: 1 }]);
  assert.strictEqual(heads.length, 1);
  assert.strictEqual(paths.filter((p) => p.back).length, 1);
  assert.deepStrictEqual(heads[0].tip, [pos.get(1).x + DIMS.nodeW, pos.get(1).y + 29]);
  assert.ok(heads[0].ux > 0.999, 'it arrives going left, into the card');
  assertOutside(heads[0], pos, '2-card loop');
});

test('a 3-card loop: every closing head is wholly outside every card', () => {
  const { pos, heads } = loopHeads([[1], [2], [3]], [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 1 }]);
  assert.strictEqual(heads.length, 1);
  heads.forEach((h) => assertOutside(h, pos, '3-card loop'));
});

test('a loop between cards in one row: the head is outside its card and clear of the neighbour', () => {
  for (const edges of [[{ from: 1, to: 2 }, { from: 2, to: 1 }], [{ from: 2, to: 1 }, { from: 1, to: 2 }]]) {
    const { pos, heads } = loopHeads([[1, 2, 3]], edges);
    assert.ok(heads.length >= 1);
    heads.forEach((h) => assertOutside(h, pos, 'one-row loop'));
  }
  const { pos, heads } = loopHeads([[1, 2]], [{ from: 2, to: 1 }]);
  assert.ok(heads[0].x2 <= pos.get(2).x, 'it fits in the gap before the next card');
});

test('a backward parent line, parent below or above: the head is on the parent, wholly outside every card', () => {
  const rows = [[2], [1]];
  const { pos, layer } = layout(rows);
  const graph = { lines: [{ child: 1, parent: 2 }], ghosts: [], edges: [] };
  const below = mapParentLinePaths(graph, pos, layer, 'below', DIMS).paths[0];
  const hb = headBox(below.d, false);
  assert.deepStrictEqual(hb.tip, [pos.get(2).x + DIMS.nodeW, pos.get(2).y + 29]);
  assertOutside(hb, pos, 'parent below');
  const flipped = layout([[1], [2]]);
  const above = mapParentLinePaths(graph, flipped.pos, flipped.layer, 'above', DIMS).paths[0];
  const ha = headBox(above.d, true);
  assert.deepStrictEqual(ha.tip, [flipped.pos.get(2).x + DIMS.nodeW, flipped.pos.get(2).y + 29]);
  assert.ok(ha.ux > 0.999, 'the head at the start points back into the parent');
  assertOutside(ha, flipped.pos, 'parent above');
});

test('a loop line and a backward parent line ending on one side keep their heads apart', () => {
  const { pos, layer } = layout([[1], [2]]);
  const slots = new Map();
  const dep = mapDependencyPaths({ edges: [{ from: 1, to: 2 }, { from: 2, to: 1 }] }, pos, layer, DIMS, slots).paths.find((p) => p.back);
  const par = mapParentLinePaths({ lines: [{ child: 2, parent: 1 }], ghosts: [], edges: [] }, pos, layer, 'below', DIMS, slots).paths[0];
  const a = headBox(dep.d, false), b = headBox(par.d, false);
  assert.ok(a.y2 <= b.y1 + 0.01 || b.y2 <= a.y1 + 0.01, 'the two heads do not overlap');
  assertOutside(a, pos, 'loop');
  assertOutside(b, pos, 'parent');
});

test('the canvas is the width the first Map drew, and every line stays inside it', () => {
  const { pos, layer } = layout([[1], [2]]);
  const { maxX, paths } = mapDependencyPaths({ edges: [{ from: 1, to: 2 }, { from: 2, to: 1 }] }, pos, layer, DIMS);
  assert.strictEqual(maxX, 24 + 88 + 176 * 0.9);
  const xs = nums(paths.find((p) => p.back).d).filter((v, i) => i % 2 === 0);
  assert.ok(Math.max(...xs) <= maxX);
});

test('a loop line in a row of cards never runs under a card', () => {
  const { pos, layer } = layout([[1], [2, 3, 4]]);
  const deps = mapDependencyPaths({ edges: [{ from: 1, to: 2 }, { from: 2, to: 1 }, { from: 3, to: 1 }] }, pos, layer, DIMS).paths;
  deps.filter((p) => p.back).forEach((p) => assert.strictEqual(underCard(p.d, pos), null));
  const parents = mapParentLinePaths({ lines: [{ child: 2, parent: 1 }, { child: 3, parent: 1 }], ghosts: [], edges: [] }, pos, layer, 'above', DIMS).paths;
  parents.forEach((p) => assert.strictEqual(underCard(p.d, pos), null));
});

test('a dependency head and a parent head on one card top do not touch', () => {
  const { pos, layer } = layout([[1], [2]]);
  const graph = { lines: [{ child: 1, parent: 2 }], ghosts: [], edges: [{ from: 2, to: 1 }] };
  const dep = mapDependencyPaths(graph, pos, layer, DIMS).paths[0];
  const par = mapParentLinePaths(graph, pos, layer, 'below', DIMS).paths[0];
  const tipOf = (d) => nums(d).slice(-2)[0];
  assert.ok(Math.abs(tipOf(dep.d) - tipOf(par.d)) >= MAP_HEAD + 0.01);
});

test('a loop line and a backward parent line between the same cards keep to lanes of their own', () => {
  const { pos, layer } = layout([['1'], ['2']]);
  const graph = { edges: [{ from: '1', to: '2' }, { from: '2', to: '1' }], lines: [{ child: '2', parent: '1' }], ghosts: [] };
  const slots = new Map();
  const loop = mapDependencyPaths(graph, pos, layer, DIMS, slots).paths.find((p) => p.back).d;
  const parent = mapParentLinePaths(graph, pos, layer, 'below', DIMS, slots).paths[0].d;
  const xs = (d) => nums(d).filter((_, i) => i % 2 === 0);
  const right = pos.get('1').x + DIMS.nodeW;
  assert.ok(Math.max(...xs(parent)) - Math.max(...xs(loop)) >= 4, 'the dots do not run over the red');
  assert.ok(Math.max(...xs(parent)) <= right + DIMS.gapX - 2, 'the parent lane stays off the next card');
});
