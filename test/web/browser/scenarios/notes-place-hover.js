'use strict';
// The notes palette's full screen button as Windows' maximize button, on the notes board in the runner's
// 1600 x 1000 window: a click toggles full screen with no menu; a mouse resting on the button shows the Place
// menu under it (600 ms), which stays while the pointer travels into it (under 200 ms) and goes after it
// leaves; a pointer that leaves early, a touch tap and a phone width show nothing. The waits' own numbers
// are tested with fake timers in test/web/notes-place-hover.test.js.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const FS_ON = `${PAL}.classList.contains('fullscreen')`;
const MENU = '.np-place-menu';
const ITEM = (place) => `${MENU} [data-place="${place}"]`;

module.exports = {
  name: 'notes-place-hover',
  board: 'notes',
  timeoutMs: 120000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, mouse, key, check, sleep } = page;
    const menuUp = (ms) => waitFor(`!!${q(MENU)}`, ms || 3000);
    const menuGone = (ms) => waitFor(`!${q(MENU)}`, ms || 3000);
    const hasMenu = () => ev(`!!${q(MENU)}`);
    const openCard = async () => { await ev(`openNotes({ kind: 'card-notes', id: '7' })`); return waitFor(PAL_UP, 3000); };
    const move = (x, y) => mouse('mouseMoved', x, y);
    const fsBtn = () => centre('#notes-fullscreen-btn');
    const away = async () => move(5, 500);

    await open('/', 'notes');
    check('hover: the Board draws', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    await openCard();

    // --- a rest of 600 ms opens the menu under the button --------------------------------------------------
    const fs = await fsBtn();
    await move(fs.x, fs.y);
    check('hover: nothing shows the moment the pointer arrives', !(await hasMenu()));
    check('hover: a rest opens the Place menu', await menuUp());
    check('hover: it stands just under the full screen button', await ev(`(()=>{const m=${q(MENU)}.getBoundingClientRect();const b=${q('#notes-fullscreen-btn')}.getBoundingClientRect();return m.top>=b.bottom&&m.top-b.bottom<16&&m.left<=b.right&&m.right>=b.left})()`));
    check('hover: it has Dock right, Dock left, Floating and Full screen', await ev(`${q(MENU)}.querySelectorAll('.np-place-item').length===4&&!!${q(MENU + ' .np-place-full')}`));

    // --- the pointer travels into the menu: it stays ------------------------------------------------------
    const it = await centre(ITEM('left'));
    await move(fs.x, fs.y + 30);
    await move(it.x, it.y);
    await sleep(500);
    check('hover: the menu stays while the pointer is in it', await hasMenu());

    // --- choosing an entry places the palette as the place menu does ---------------------------------------
    await click(it.x, it.y);
    check('choose: Dock left closes the menu and docks the palette on the left', await menuGone() && await ev(`document.body.classList.contains('notes-dock-left')`));

    // --- leaving closes it ----------------------------------------------------------------------------------
    const fs2 = await fsBtn();
    await move(fs2.x, fs2.y);
    check('leave: the menu opens again on a rest', await menuUp());
    await away();
    check('leave: and goes after the pointer leaves it', await menuGone());

    // --- moving off before the wait opens nothing -----------------------------------------------------------
    await move(fs2.x, fs2.y);
    await away();
    await sleep(900);
    check('early: a pointer that left at once opened nothing', !(await hasMenu()));

    // --- a click toggles full screen and shows no menu, even after a hover ----------------------------------
    await move(fs2.x, fs2.y);
    check('click: after a rest the menu is up', await menuUp());
    await click(fs2.x, fs2.y);
    check('click: the click toggles full screen', await waitFor(FS_ON, 3000));
    await sleep(900);
    check('click: and no menu is showing, nor opens while the pointer stays', !(await hasMenu()));
    await away();
    const fs3 = await fsBtn();
    await move(fs3.x, fs3.y);
    await click(fs3.x, fs3.y);
    check('click: a click before the wait leaves full screen, with no menu', await waitFor(`!(${FS_ON})`, 3000));
    await sleep(900);
    check('click: and none opens after it', !(await hasMenu()));
    await away();

    // --- a hover-opened menu that closes under Alt+Enter leaves the focus where the typing is -------------------
    const fs5 = await fsBtn();
    await ev(`${q('.np-input')}.focus()`);
    await move(fs5.x, fs5.y);
    check('refocus: a rest opens the menu', await menuUp());
    check('refocus: the typing stayed in the note box', await ev(`document.activeElement===${q('.np-input')}`));
    await key('Enter', { alt: true });
    check('refocus: Alt+Enter closes the menu', await menuGone());
    check('refocus: and the focus is still in the note box', await ev(`document.activeElement===${q('.np-input')}`));
    await away();
    await ev(`toggleModalFullscreen('notes')`);
    await waitFor(`!(${FS_ON})`, 3000);

    // --- touch: a tap only toggles ---------------------------------------------------------------------------
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const fs4 = await fsBtn();
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fs4.x, y: fs4.y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('touch: a tap toggles full screen', await waitFor(FS_ON, 3000));
    await sleep(900);
    check('touch: and opens no menu', !(await hasMenu()));
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await ev(`toggleModalFullscreen('notes')`);
    await waitFor(`!(${FS_ON})`, 3000);
    const fs6 = await fsBtn();
    await move(fs6.x, fs6.y);
    check('touch: a mouse resting on the button after a tap still opens the menu', await menuUp());
    await away();
    await menuGone();

    // --- a phone width: no menu ------------------------------------------------------------------------------
    await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 800, deviceScaleFactor: 1, mobile: false });
    await open('/', 'notes');
    check('phone: the Board draws', await waitFor(`document.querySelectorAll('#board .card-el').length>5`, 10000));
    await openCard();
    const spot = await ev(`(()=>{const r=${q('#notes-fullscreen-btn')}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await move(spot.x, spot.y);
    await sleep(900);
    check('phone: a rest opens no menu', !(await hasMenu()));
  },
};
