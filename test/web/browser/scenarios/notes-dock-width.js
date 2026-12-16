'use strict';
// The docked notes palette's inner edge, on the notes board: dragging it sets the dock's width and the board
// follows (--np-dock-w); docked right the edge is the palette's left, docked left its right. The width is
// held between 300 px and 70% of the window, kept for the board across a reload, and a double-click on the
// edge puts the default back. Floating has no edge and full screen has none. The unit side is
// test/web/notes-place.test.js.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const RECT = (el) => `(()=>{const r=${el}.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height)}})()`;
const BOARD = `document.getElementById('board')`;
const EDGE = `document.querySelector('#notes-palette .np-edge')`;
const EDGE_SHOWN = `getComputedStyle(${EDGE}).display!=='none'`;

module.exports = {
  name: 'notes-dock-width',
  board: 'notes',
  timeoutMs: 120000,
  async run(page) {
    const { ev, open, waitFor, centre, click, key, mouse, check } = page;
    const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
    const pal = () => ev(RECT(PAL));
    const board = () => ev(RECT(BOARD));
    const edgeAt = async () => { const r = await ev(RECT(EDGE)); return { x: r.l + r.w / 2, y: Math.round((r.t + r.b) / 2) }; };
    const drag = async (from, dx) => {
      await mouse('mousePressed', from.x, from.y);
      for (let i = 1; i <= 5; i++) await mouse('mouseMoved', from.x + (dx * i) / 5, from.y, { buttons: 1 });
      await mouse('mouseReleased', from.x + dx, from.y);
    };
    const dbl = async (at) => {
      await mouse('mousePressed', at.x, at.y);
      await mouse('mouseReleased', at.x, at.y);
      await mouse('mousePressed', at.x, at.y, { clickCount: 2 });
      await mouse('mouseReleased', at.x, at.y, { clickCount: 2 });
    };

    await open('/', 'notes');
    check('width: the Board draws', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('width: the palette opens', await waitFor(PAL_UP, 3000));
    const win = await ev(`({w:innerWidth,h:innerHeight})`);
    const first = await pal();
    check('width: docked right it opens at the default, 340 to 480 px', first.w >= 340 && first.w <= 480, first);
    check('width: the edge is a column-resize handle on the palette\'s left', await ev(`${EDGE_SHOWN}&&getComputedStyle(${EDGE}).cursor==='col-resize'`) && near((await ev(RECT(EDGE))).l, first.l, 1));

    await drag(await edgeAt(), -150);
    const wider = await pal();
    check('right: dragging the edge left makes the palette wider by the move', near(wider.w, first.w + 150) && near(wider.r, win.w), { first, wider });
    check('right: the board follows: it ends where the palette begins', (await board()).r <= wider.l + 1, { board: await board(), wider });
    await drag(await edgeAt(), 300);
    const narrower = await pal();
    check('right: dragging it right makes it narrower', near(narrower.w, wider.w - 300) && narrower.w >= 300, { wider, narrower });
    await drag(await edgeAt(), 600);
    check('right: it stops at 300 px', near((await pal()).w, 300), await pal());
    await drag(await edgeAt(), -3000);
    const widest = await pal();
    check('right: it stops at 70% of the window, and the board keeps the rest', near(widest.w, win.w * 0.7, 2) && (await board()).r <= widest.l + 1, { widest, board: await board() });

    await drag(await edgeAt(), 200);
    const kept = await pal();
    await open('/', 'notes');
    check('reload: the Board draws again', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('reload: the palette opens as wide as it was', await waitFor(PAL_UP, 3000) && near((await pal()).w, kept.w), { kept, again: await pal() });

    await dbl(await edgeAt());
    const reset = await pal();
    check('reset: a double-click on the edge goes back to the default width', await waitFor(`${PAL}.getBoundingClientRect().width>=340&&${PAL}.getBoundingClientRect().width<=480`, 2000) && near(reset.w, first.w, 2), { first, reset });
    await open('/', 'notes');
    await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000);
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    await waitFor(PAL_UP, 3000);
    check('reset: and after a reload it is still the default', near((await pal()).w, first.w, 2), await pal());

    await drag(await edgeAt(), -100);
    const set = await pal();
    await send_resize(page, 900);
    check('resize: a window narrower than the kept width pulls it inside 70%', await waitFor(`${PAL}.getBoundingClientRect().width<=innerWidth*0.7+2`, 3000), { set, now: await pal() });
    await send_resize(page, win.w);
    check('resize: and the window growing again gives the kept width back', await waitFor(`Math.abs(${PAL}.getBoundingClientRect().width-${set.w})<=2`, 3000));

    // --- Left ---------------------------------------------------------------------------------------------
    check('left: the palette is still up after the resizes', await waitFor(`${PAL_UP}&&!document.querySelector('#notes-fullscreen-btn').hidden`, 3000));
    // The window was just resized: a late resize event closes an open Place menu (notesFullscreenChanged), so wait
    // for the size to settle and two frames, and open again if a straggler closed it.
    await waitFor(`innerWidth===${win.w}`, 3000);
    await ev(`new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))`);
    let menuUp = false;
    for (let i = 0; i < 3 && !menuUp; i++) {
      await ev(`document.querySelector('#notes-fullscreen-btn').focus()`);
      await key('ArrowDown');
      menuUp = await waitFor(`!!document.querySelector('.np-place-menu')`, 800) && await waitFor(`!document.querySelector('.np-place-menu')`, 300) === false;
    }
    check('left: ArrowDown on the full screen button opens the Place menu', menuUp);
    const item = await centre('.np-place-menu [data-place="left"]');
    await click(item.x, item.y);
    await waitFor(`${PAL}.classList.contains('np-left')`, 3000);
    const left = await pal();
    check('left: the kept width holds on the left too, and the edge is on the palette\'s right', near(left.w, set.w) && near((await ev(RECT(EDGE))).r, left.r, 1), { set, left });
    await drag(await edgeAt(), 100);
    const lw = await pal();
    check('left: dragging the edge right makes it wider and the board follows', near(lw.w, left.w + 100) && lw.l === 0 && (await board()).l >= lw.r - 1, { left, lw, board: await board() });
    await drag(await edgeAt(), -3000);
    check('left: it stops at 300 px', near((await pal()).w, 300), await pal());

    // --- no edge elsewhere --------------------------------------------------------------------------------
    await ev(`document.getElementById('notes-fullscreen-btn').click()`);
    check('full screen: the edge is not shown', await waitFor(`${PAL}.classList.contains('fullscreen')`, 3000) && await ev(`!(${EDGE_SHOWN})`));
    await key('Escape');
  },
};

async function send_resize(page, width) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
}
