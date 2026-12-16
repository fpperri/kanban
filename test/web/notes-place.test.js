const { test } = require('node:test');
const assert = require('node:assert');
const p = require('../../plugin/skills/web/web/notes-place');

const memory = (start = {}) => {
  const store = new Map(Object.entries(start));
  return { store, getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
};
const WIN = { w: 1800, h: 900 };

// --- the place -------------------------------------------------------------------------------------------

test('the places are Right, Left and Floating, and Right is the place with nothing kept', () => {
  assert.deepStrictEqual(p.NOTE_PLACES, ['right', 'left', 'float']);
  assert.strictEqual(p.notePlaceLoad(memory(), 'plan'), 'right');
});

test('a place is kept per board in this browser and read back', () => {
  const s = memory();
  p.notePlaceSave(s, 'plan', 'left');
  assert.strictEqual(s.store.get('kanban.plan.notes.place'), 'left');
  assert.strictEqual(p.notePlaceLoad(s, 'plan'), 'left');
  assert.strictEqual(p.notePlaceLoad(s, 'other'), 'right', 'another board keeps its own');
  p.notePlaceSave(s, 'plan', 'float');
  assert.strictEqual(p.notePlaceLoad(s, 'plan'), 'float');
});

test('a saved place that is none of the three falls to Right', () => {
  for (const bad of ['', 'top', 'RIGHT', 'null', '{"a":1}', 'float ']) {
    assert.strictEqual(p.notePlaceLoad(memory({ 'kanban.plan.notes.place': bad }), 'plan'), 'right', JSON.stringify(bad));
  }
});

test('a place that is not one is not saved, and storage that throws is no failure', () => {
  const s = memory();
  p.notePlaceSave(s, 'plan', 'sideways');
  assert.strictEqual(s.store.size, 0);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.strictEqual(p.notePlaceLoad(blocked, 'plan'), 'right');
  assert.doesNotThrow(() => p.notePlaceSave(blocked, 'plan', 'left'));
});

// --- the saved box ---------------------------------------------------------------------------------------

test('a floating box is kept per board as its position and size, and read back whole', () => {
  const s = memory();
  p.notePlaceBoxSave(s, 'plan', { x: 120, y: 80, w: 500, h: 400 });
  assert.deepStrictEqual(p.notePlaceBoxLoad(s, 'plan'), { x: 120, y: 80, w: 500, h: 400 });
  assert.strictEqual(p.notePlaceBoxLoad(s, 'other'), null);
});

test('a saved box with a bad value reads as none', () => {
  const key = 'kanban.plan.notes.box';
  for (const bad of ['', 'x', '[]', 'null', '{}', '{"x":1,"y":2,"w":300}', '{"x":"1","y":2,"w":300,"h":300}', '{"x":1,"y":2,"w":null,"h":300}', '{"x":1,"y":2,"w":300,"h":1e999}', '{"x":1,"y":2,"w":-5,"h":300}', '{"x":1,"y":2,"w":0,"h":300}']) {
    assert.strictEqual(p.notePlaceBoxLoad(memory({ [key]: bad }), 'plan'), null, JSON.stringify(bad));
  }
});

test('a box that is not a box is not saved, and null takes a saved one away', () => {
  const s = memory();
  p.notePlaceBoxSave(s, 'plan', { x: 1, y: 2, w: NaN, h: 300 });
  p.notePlaceBoxSave(s, 'plan', 'big');
  assert.strictEqual(s.store.size, 0);
  p.notePlaceBoxSave(s, 'plan', { x: 1, y: 2, w: 320, h: 300 });
  assert.strictEqual(s.store.size, 1);
  p.notePlaceBoxSave(s, 'plan', null);
  assert.strictEqual(s.store.size, 0);
});

test('a saved box is whole pixels', () => {
  const s = memory();
  p.notePlaceBoxSave(s, 'plan', { x: 10.6, y: 20.2, w: 480.5, h: 300.49 });
  assert.deepStrictEqual(p.notePlaceBoxLoad(s, 'plan'), { x: 11, y: 20, w: 481, h: 300 });
});

// --- the first box ---------------------------------------------------------------------------------------

test('the first box is bottom-right, 480 px wide and 70% of the window tall, 16 px in from the edges', () => {
  assert.deepStrictEqual(p.notePlaceBoxFirst(WIN), { x: 1800 - 480 - 16, y: 900 - 630 - 16, w: 480, h: 630 });
});

test('on a narrower window the first box is narrower, and always at least the smallest size', () => {
  const box = p.notePlaceBoxFirst({ w: 400, h: 900 });
  assert.strictEqual(box.w, 400 - 32);
  assert.strictEqual(box.x, 16);
  assert.ok(p.notePlaceBoxFirst({ w: 340, h: 900 }).w >= 300);
  assert.ok(p.notePlaceBoxFirst({ w: 1800, h: 300 }).h >= 260);
});

// --- the clamp into the window ---------------------------------------------------------------------------

test('a box inside the window is left as it is', () => {
  const box = { x: 100, y: 50, w: 500, h: 400 };
  assert.deepStrictEqual(p.notePlaceBoxClamp(box, WIN), box);
});

test('a position outside the window, as from a larger window, is pulled back in', () => {
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: 2500, y: 1200, w: 480, h: 400 }, WIN), { x: 1320, y: 500, w: 480, h: 400 });
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: -300, y: -40, w: 480, h: 400 }, WIN), { x: 0, y: 0, w: 480, h: 400 });
});

test('a box larger than the window is cut to the window', () => {
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: 0, y: 0, w: 3000, h: 2000 }, { w: 1000, h: 700 }), { x: 0, y: 0, w: 1000, h: 700 });
});

test('a box smaller than the least size is raised to it, where the window has the room', () => {
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: 10, y: 10, w: 100, h: 100 }, WIN), { x: 10, y: 10, w: 300, h: 260 });
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: 1700, y: 850, w: 100, h: 100 }, WIN), { x: 1500, y: 640, w: 300, h: 260 });
});

test('a window smaller than the least size gets a box that fits it', () => {
  assert.deepStrictEqual(p.notePlaceBoxClamp({ x: 50, y: 50, w: 400, h: 400 }, { w: 280, h: 200 }), { x: 0, y: 0, w: 280, h: 200 });
});

// --- moving and sizing -----------------------------------------------------------------------------------

test('moving shifts the box and stops it at the window\'s edges', () => {
  const box = { x: 100, y: 100, w: 400, h: 300 };
  assert.deepStrictEqual(p.notePlaceBoxMove(box, 50, -20, WIN), { x: 150, y: 80, w: 400, h: 300 });
  assert.deepStrictEqual(p.notePlaceBoxMove(box, -500, -500, WIN), { x: 0, y: 0, w: 400, h: 300 });
  assert.deepStrictEqual(p.notePlaceBoxMove(box, 5000, 5000, WIN), { x: 1400, y: 600, w: 400, h: 300 });
});

test('sizing moves the bottom-right corner, keeps the top-left, and stops at the least size and the window', () => {
  const box = { x: 100, y: 100, w: 400, h: 300 };
  assert.deepStrictEqual(p.notePlaceBoxResize(box, 60, 40, WIN), { x: 100, y: 100, w: 460, h: 340 });
  assert.deepStrictEqual(p.notePlaceBoxResize(box, -900, -900, WIN), { x: 100, y: 100, w: 300, h: 260 });
  assert.deepStrictEqual(p.notePlaceBoxResize(box, 9000, 9000, WIN), { x: 100, y: 100, w: 1700, h: 800 });
});

// --- the dock's width ------------------------------------------------------------------------------------

test('the dock width is kept per board in this browser and read back, and null puts the default back', () => {
  const s = memory();
  assert.strictEqual(p.notePlaceWidthLoad(s, 'plan'), null);
  p.notePlaceWidthSave(s, 'plan', 412.4);
  assert.strictEqual(s.store.get('kanban.plan.notes.dockw'), '412');
  assert.strictEqual(p.notePlaceWidthLoad(s, 'plan'), 412);
  assert.strictEqual(p.notePlaceWidthLoad(s, 'other'), null, 'another board keeps its own');
  p.notePlaceWidthSave(s, 'plan', null);
  assert.strictEqual(p.notePlaceWidthLoad(s, 'plan'), null);
});

test('a saved dock width that does not read is none, and a bad one is not saved', () => {
  for (const bad of ['', 'wide', '0', '-5', 'NaN', 'Infinity']) {
    assert.strictEqual(p.notePlaceWidthLoad(memory({ 'kanban.plan.notes.dockw': bad }), 'plan'), null, JSON.stringify(bad));
  }
  const s = memory();
  p.notePlaceWidthSave(s, 'plan', 'x');
  p.notePlaceWidthSave(s, 'plan', 0);
  assert.strictEqual(s.store.size, 0);
});

test('the dock width is held between 300 px and 70% of the window', () => {
  assert.strictEqual(p.notePlaceDockClamp(100, WIN), 300);
  assert.strictEqual(p.notePlaceDockClamp(500, WIN), 500);
  assert.strictEqual(p.notePlaceDockClamp(5000, WIN), 1260);
  assert.strictEqual(p.notePlaceDockClamp(900, { w: 1000, h: 800 }), 700, 'a smaller window pulls a kept width back inside');
  assert.strictEqual(p.notePlaceDockClamp(300.4, { w: 760, h: 800 }), 300);
});

test('the right dock widens as its left edge moves left, the left dock as its right edge moves right', () => {
  assert.strictEqual(p.notePlaceDockResize(400, -100, 'right', WIN), 500);
  assert.strictEqual(p.notePlaceDockResize(400, 100, 'right', WIN), 300);
  assert.strictEqual(p.notePlaceDockResize(400, 100, 'left', WIN), 500);
  assert.strictEqual(p.notePlaceDockResize(400, -250, 'left', WIN), 300);
  assert.strictEqual(p.notePlaceDockResize(400, -5000, 'right', WIN), 1260);
});
