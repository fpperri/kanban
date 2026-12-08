'use strict';
// Shift+left drag draws a box in the Graph, and the card marks inside it join the selection, on the plan
// board: in the 2D Hierarchy, in the Flow and in the 3D Hierarchy. The box shows while the button is down;
// on release every dot whose centre is inside it joins after the cards already selected (the anchor stays,
// nothing is taken out), the search box names them as a click's selection does, and the dots are painted
// selected. Esc while the button is down drops the box and changes nothing, and a release over no dot changes
// nothing. A Shift+click with no drag still adds one card. In 3D the box is tested on the marks' projected
// centres: the camera does not move while it draws, a mark the camera has culled never joins, and Shift+right
// still looks round.
//
// Every gesture is a real input event (Input.dispatchMouseEvent, Input.dispatchKeyEvent).
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// selectedIds, isDragging, graph3dCur.

const ROOT = `document.querySelector('#graph-view .graph-3d')`;
// Every card dot drawn, at its middle on the screen, by card id (a mark 3D has culled is not drawn).
const DOTS = `(()=>{const o={};for(const g of document.querySelectorAll('#graph-view .graph-node:not(.graph-flow-lane-head)')){const d=g.querySelector('.graph-dot');if(!d||getComputedStyle(g).display==='none')continue;const r=d.getBoundingClientRect();o[g.dataset.id]={x:r.left+r.width/2,y:r.top+r.height/2}}return o})()`;
const STAGE = `(()=>{const r=document.querySelector('#graph-view .graph-stage').getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}})()`;
const SELECTED = `[...selectedIds].map(String)`;
const PAINTED = `[...new Set([...document.querySelectorAll('#graph-view .graph-node.selected')].map((g)=>g.dataset.id))]`;
const BOX = `(()=>{const b=document.querySelector('#graph-view rect.graph-box');if(!b)return null;const r=b.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}})()`;
const CAM = `${ROOT}&&${ROOT}.dataset.cam`;
const SHIFT = 8;
// A box is kept this far from every dot, so a centre on its edge never decides a check.
const MARGIN = 4;

const inside = (p, a, b) => p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
const nearEdge = (p, a, b) => {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const inX = p.x > x0 - MARGIN && p.x < x1 + MARGIN, inY = p.y > y0 - MARGIN && p.y < y1 + MARGIN;
  return (inX && inY) && (Math.abs(p.x - x0) < MARGIN || Math.abs(p.x - x1) < MARGIN || Math.abs(p.y - y0) < MARGIN || Math.abs(p.y - y1) < MARGIN);
};

// A box inside the stage holding at least `min` dots (none of `skip`), and no dot near its edge: corners `a`
// and `b`, dragged from bottom right to top left, and the ids inside it.
function findBox(dots, stage, skip, min, size) {
  const ids = Object.keys(dots);
  for (const id of ids) {
    if (skip.includes(id)) continue;
    for (const [dx, dy] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3]]) {
      const a = { x: dots[id].x + size * dx, y: dots[id].y + size * dy };
      const b = { x: a.x - size, y: a.y - size };
      if (Math.min(a.x, b.x) < stage.l + 10 || Math.max(a.x, b.x) > stage.r - 10 || Math.min(a.y, b.y) < stage.t + 10 || Math.max(a.y, b.y) > stage.b - 10) continue;
      const ins = ids.filter((k) => inside(dots[k], a, b));
      if (ins.length < min || ins.some((k) => skip.includes(k)) || ids.some((k) => nearEdge(dots[k], a, b))) continue;
      return { a, b, ids: ins };
    }
  }
  return null;
}

// A box inside the stage with no dot in it, clear of every dot by MARGIN.
function findEmpty(dots, stage, size) {
  const pts = Object.values(dots);
  for (let y = stage.t + 30; y < stage.b - size - 30; y += 17) {
    for (let x = stage.l + 30; x < stage.r - size - 30; x += 17) {
      const a = { x, y }, b = { x: x + size, y: y + size };
      if (!pts.some((p) => p.x > a.x - MARGIN && p.x < b.x + MARGIN && p.y > a.y - MARGIN && p.y < b.y + MARGIN)) return { a, b };
    }
  }
  return null;
}

module.exports = {
  name: 'graph-box',
  board: 'plan',
  timeoutMs: 120000,
  async run(page) {
    const { ev, open, waitFor, centre, mouse, click, key, check, shot } = page;
    const sel = () => ev(SELECTED);
    const same = (x, y) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
    // A Shift+left drag from `a` to `b`; `onHeld` runs once it has dragged, before the button comes up.
    const boxDrag = async (a, b, onHeld) => {
      await mouse('mouseMoved', a.x, a.y, { button: 'none', modifiers: SHIFT });
      await mouse('mousePressed', a.x, a.y, { button: 'left', modifiers: SHIFT });
      for (let k = 1; k <= 8; k++) await mouse('mouseMoved', a.x + ((b.x - a.x) * k) / 8, a.y + ((b.y - a.y) * k) / 8, { button: 'left', buttons: 1, modifiers: SHIFT });
      if (onHeld) await onHeld();
      await mouse('mouseReleased', b.x, b.y, { button: 'left', modifiers: SHIFT });
      await waitFor('isDragging===false');
    };
    // The box drawn while the button is down covers the drag's corners, to a pixel and a half.
    const boxCovers = (box, a, b) => !!box && Math.abs(box.l - Math.min(a.x, b.x)) < 1.5 && Math.abs(box.r - Math.max(a.x, b.x)) < 1.5
      && Math.abs(box.t - Math.min(a.y, b.y)) < 1.5 && Math.abs(box.b - Math.max(a.y, b.y)) < 1.5;
    const boxText = () => ev(`document.getElementById('search-input').value`);

    // --- 2D Hierarchy ---
    await open('/?view=graph&graph=hierarchy');
    check('the 2D Hierarchy draws', await waitFor(`document.querySelectorAll('#graph-view .graph-stage .graph-node').length>20&&!${ROOT}`, 10000));
    await page.sleep(300);
    let dots = await ev(DOTS);
    let stage = await ev(STAGE);
    const first = Object.keys(dots).sort((x, y) => dots[x].x - dots[y].x)[0];
    await click(dots[first].x, dots[first].y);
    check('a click selects one card', await waitFor(`selectedIds.size===1&&selectedIds.has(${JSON.stringify(first)})`));

    let box = findBox(dots, await ev(STAGE), [first], 2, 110) || findBox(dots, stage, [first], 2, 160);
    check('the plan board has a box of dots to draw', !!box, { dots: Object.keys(dots).length });
    let during = null;
    await boxDrag(box.a, box.b, async () => { during = await ev(BOX); await shot('2d-box'); });
    check('the 2D Hierarchy draws the box from the press to the pointer while the button is down', boxCovers(during, box.a, box.b), { during, box });
    check('the box is gone once the button is up', await ev(BOX) === null);
    let want = [first, ...box.ids];
    check('the dots inside the box join the selection, and the card selected before stays', await waitFor(`(()=>{const s=${SELECTED};return s.length===${want.length}&&${JSON.stringify(want)}.every((id)=>s.includes(id))})()`), { got: await sel(), want });
    check('the dots are painted selected', same(await ev(PAINTED), want), await ev(PAINTED));
    const text = await boxText();
    const terms = text.split('|').map((t) => t.trim());
    check('the search box names the selection, the earlier card first', terms[0] === `#${first}` && box.ids.every((id) => terms.includes(`#${id}`)), text);

    // Esc during the drag drops the box and changes nothing.
    const before = await sel();
    const other = findBox(dots, stage, want, 1, 110) || findBox(dots, stage, want, 1, 160);
    check('there is a second box of unselected dots', !!other);
    let gone = null;
    await boxDrag(other.a, other.b, async () => {
      during = await ev(BOX);
      await key('Escape', { shift: true });
      gone = await ev(BOX);
    });
    check('Esc drops the box while the button is down', !!during && gone === null, { during, gone });
    check('a box Esc dropped changes nothing', same(await sel(), before), await sel());
    check('Esc during the box leaves the search box as it was', await boxText() === text, await boxText());

    // A box over no dot changes nothing.
    const empty = findEmpty(dots, stage, 40);
    check('the stage has empty ground for a box', !!empty);
    await boxDrag(empty.a, empty.b);
    check('a box over no dot changes nothing', same(await sel(), before), await sel());

    // A Shift+click with no drag still adds one card.
    await mouse('mouseMoved', dots[other.ids[0]].x, dots[other.ids[0]].y, { button: 'none', modifiers: SHIFT });
    await click(dots[other.ids[0]].x, dots[other.ids[0]].y, { modifiers: SHIFT });
    want = [...before, other.ids[0]];
    check('a Shift+click with no drag adds its card', await waitFor(`(()=>{const s=${SELECTED};return s.length===${want.length}&&s.includes(${JSON.stringify(other.ids[0])})})()`), await sel());

    // A box over cards already selected takes none out.
    await boxDrag(box.a, box.b);
    check('a box over selected cards takes none out', same(await sel(), want), await sel());

    // --- Flow ---
    await ev(`document.querySelector('.graph-kind-btn[data-graph-kind=flow]').click()`);
    check('the Flow draws', await waitFor(`(document.querySelector('.graph-kind-btn[aria-pressed=true]')||{dataset:{}}).dataset.graphKind==='flow'&&document.querySelectorAll('#graph-view .graph-node').length>0`));
    await page.sleep(300);
    dots = await ev(DOTS);
    stage = await ev(STAGE);
    const held = await sel();
    box = findBox(dots, stage, held, 1, 110) || findBox(dots, stage, held, 1, 200);
    check('the Flow has a box of unselected dots', !!box);
    await boxDrag(box.a, box.b, async () => { during = await ev(BOX); });
    check('the Flow draws the box', boxCovers(during, box.a, box.b), { during, box });
    want = [...held, ...box.ids];
    check('in the Flow the dots inside the box join the selection', same(await sel(), want), { got: await sel(), want });

    // --- 3D Hierarchy ---
    await ev(`document.querySelector('.graph-kind-btn[data-graph-kind=hierarchy]').click()`);
    await waitFor(`document.querySelectorAll('#graph-view .graph-stage .graph-node').length>20`);
    const btn = await centre('.graph-kinds .graph-3d-btn');
    await click(btn.x, btn.y);
    check('3D turns on and three.js draws', await waitFor(`(()=>{const r=${ROOT};return !!r&&!r.classList.contains('graph-3d-loading')&&!!r.dataset.cam})()`, 20000));
    const settled = async () => {
      let last = null, n = 0;
      for (let i = 0; i < 80; i++) {
        const now = await ev(CAM);
        n = now && now === last ? n + 1 : 0;
        if (n >= 5) return now;
        last = now;
        await page.sleep(80);
      }
      return last;
    };
    // Tilted, so the marks have depth and are seen where the camera projects them, not where 2D drew them.
    stage = await ev(STAGE);
    const spot = { x: stage.l + 120, y: stage.b - 140 };
    await mouse('mouseMoved', spot.x, spot.y, { button: 'none' });
    await mouse('mousePressed', spot.x, spot.y, { button: 'right' });
    for (let k = 1; k <= 8; k++) await mouse('mouseMoved', spot.x + 5 * k, spot.y - 8 * k, { button: 'right', buttons: 2 });
    await page.sleep(250);
    await mouse('mouseReleased', spot.x + 40, spot.y - 64, { button: 'right' });
    const cam0 = await settled();
    dots = await ev(DOTS);
    const held3 = await sel();
    box = findBox(dots, stage, held3, 2, 110) || findBox(dots, stage, held3, 1, 160);
    check('the 3D Hierarchy has a box of unselected marks', !!box);
    await boxDrag(box.a, box.b, async () => { during = await ev(BOX); await shot('3d-box'); });
    check('in 3D Shift+left drag draws the box, not a look', boxCovers(during, box.a, box.b), { during, box });
    check('the camera does not move while the box draws', await settled() === cam0, { cam0, now: await ev(CAM) });
    want = [...held3, ...box.ids];
    check('in 3D the marks whose projected centre is inside the box join the selection', same(await sel(), want), { got: await sel(), want });
    check('in 3D the marks are painted selected', same(await ev(PAINTED), want), await ev(PAINTED));

    // Esc drops the 3D box too.
    const before3 = await sel();
    const other3 = findBox(dots, stage, before3, 1, 110) || findBox(dots, stage, before3, 1, 200) || box;
    await boxDrag(other3.a, other3.b, async () => { await key('Escape', { shift: true }); gone = await ev(BOX); });
    check('Esc drops the 3D box and changes nothing', gone === null && same(await sel(), before3), await sel());

    // Flown in close, some marks are culled; a box over the whole stage adds only the marks drawn.
    const mid = { x: (stage.l + stage.r) / 2, y: (stage.t + stage.b) / 2 };
    for (let i = 0; i < 30 && !(await ev(`${ROOT}.querySelectorAll('.graph-node.graph-3d-off').length>0`)); i++) {
      await mouse('mouseWheel', mid.x, mid.y, { button: 'none', deltaX: 0, deltaY: -300 });
      await page.sleep(60);
    }
    await settled();
    const off = await ev(`[...${ROOT}.querySelectorAll('.graph-node.graph-3d-off')].map((g)=>g.dataset.id)`);
    check('flown in close, some marks are culled', off.length > 0, off.length);
    const drawn = await ev(`graph3dCur.vis.map((o)=>String(o.id))`);
    const whole = { a: { x: stage.r - 6, y: stage.b - 6 }, b: { x: stage.l + 6, y: stage.t + 6 } };
    const visIn = await ev(`(()=>{const r=${ROOT}.getBoundingClientRect();return graph3dCur.vis.filter((o)=>{const x=r.left+o.x,y=r.top+o.y;return x>=${whole.b.x}&&x<=${whole.a.x}&&y>=${whole.b.y}&&y<=${whole.a.y}}).map((o)=>String(o.id))})()`);
    const before4 = await sel();
    await boxDrag(whole.a, whole.b);
    const after4 = await sel();
    check('a culled mark never joins', !after4.some((id) => off.includes(id) && !before4.includes(id)), { off, after4 });
    check('every mark drawn in the box joins', visIn.every((id) => after4.includes(id)) && drawn.length > 0, { visIn, after4 });

    // Shift+right still looks round, and draws no box.
    const camA = await settled();
    await mouse('mouseMoved', spot.x, spot.y, { button: 'none', modifiers: SHIFT });
    await mouse('mousePressed', spot.x, spot.y, { button: 'right', modifiers: SHIFT });
    let boxed = false;
    for (let k = 1; k <= 8; k++) {
      await mouse('mouseMoved', spot.x + 15 * k, spot.y - 6 * k, { button: 'right', buttons: 2, modifiers: SHIFT });
      if (await ev(BOX)) boxed = true;
    }
    await page.sleep(250);
    await mouse('mouseReleased', spot.x + 120, spot.y - 48, { button: 'right', modifiers: SHIFT });
    const camB = await settled();
    check('Shift+right still looks round in 3D, and draws no box', camB !== camA && !boxed, { camA, camB });
    check('Shift+right changes no selection', same(await sel(), after4));
  },
};
