'use strict';
// The notes palette's place, on the notes board in the runner's 1600 x 1000 window: the Place menu in the
// palette's head (opened from the keyboard and the pointer) switches it from Right to Left, where the board
// shrinks from the left, and to Floating, a panel over the board that nothing shrinks for. Floating's head
// drags it and its corner grip sizes it, both held in the window; after a reload the palette opens where it
// was left, and full screen from Floating goes back to Floating. Esc closes the menu and not the palette.
// The unit side is test/web/notes-place.test.js and notes-palette-place-page.test.js.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const PAL_GONE = `!${PAL}||${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const RECT = (el) => `(()=>{const r=${el}.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height)}})()`;
const FS_ON = `${PAL}.classList.contains('fullscreen')`;
const BODY_HAS = (cls) => `document.body.classList.contains(${JSON.stringify(cls)})`;
const BOARD = `document.getElementById('board')`;
const MENU = '.np-place-menu';
const ITEM = (place) => `${MENU} [data-place="${place}"]`;

module.exports = {
  name: 'notes-place',
  board: 'notes',
  alsoBoards: ['todos'],
  timeoutMs: 120000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, key, mouse, check, shot } = page;
    const palUp = (ms) => waitFor(PAL_UP, ms || 3000);
    const openCard = async () => { await ev(`openNotes({ kind: 'card-notes', id: '7' })`); return palUp(); };
    const menuUp = (ms) => waitFor(`!!${q(MENU)}`, ms || 2500);
    const menuGone = (ms) => waitFor(`!${q(MENU)}`, ms || 2500);
    const pal = () => ev(RECT(PAL));
    const board = () => ev(RECT(BOARD));
    const FS = '#notes-fullscreen-btn';
    const pressPlaceButton = async () => { await ev(`${q(FS)}.focus()`); await key('ArrowDown'); };
    const choose = async (place) => {
      await pressPlaceButton();
      if (!(await menuUp())) return false;
      const it = await centre(ITEM(place));
      await click(it.x, it.y);
      return menuGone();
    };
    // A drag with the real pointer: pressed, moved in steps with the button down, lifted.
    const drag = async (from, dx, dy) => {
      await mouse('mousePressed', from.x, from.y);
      for (let i = 1; i <= 5; i++) await mouse('mouseMoved', from.x + (dx * i) / 5, from.y + (dy * i) / 5, { buttons: 1 });
      await mouse('mouseReleased', from.x + dx, from.y + dy);
    };
    const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
    // A point on the head that is none of its buttons or tabs: scanned over the head's whole box, from the left and the top, for the
    // first one whose element is the head or its tab row and not a control; ok is false only where there is none.
    const grabPoint = () => ev(`(()=>{const h=${q('#notes-palette .np-head')}.getBoundingClientRect();const stop=${q(FS)}.getBoundingClientRect().left-4;for(let y=h.bottom-4;y>h.top+2;y-=4){for(let x=h.left+6;x<stop;x+=6){const t=document.elementFromPoint(x,y);if(t&&${PAL}.contains(t)&&!t.closest('button,input,select,textarea,a'))return {x,y,ok:true}}}return {x:h.left+8,y:h.bottom-6,ok:false}})()`);

    await open('/', 'notes');
    check('place: the Board draws', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    const before = await board();
    await openCard();
    const win = await ev(`({w:innerWidth,h:innerHeight})`);

    // --- Right is the dock as it was, and the head has no place button -------------------------------------
    const right = await pal();
    check('place: it opens on the right, as a dock', near(right.r, win.w) && await ev(BODY_HAS('notes-docked')) && !(await ev(BODY_HAS('notes-dock-left'))), right);
    check('place: the head has no place button, and the full screen button is the menu button', await ev(`!document.querySelector('.np-place-btn')&&${q(FS)}.getAttribute('aria-haspopup')==='menu'&&${q(FS)}.getAttribute('aria-expanded')==='false'&&/for placement/.test(${q(FS)}.title)`));

    // --- the menu, by keyboard ----------------------------------------------------------------------------
    await ev(`${q(FS)}.focus()`);
    await key('ArrowDown');
    check('menu: ArrowDown on the full screen button opens the Place menu', await menuUp() && await ev(`${q(FS)}.getAttribute('aria-expanded')==='true'`));
    check('menu: it lists Dock right, Dock left and Floating, with a check on the current place, then Full screen with its key', await ev(`(()=>{const m=${q(MENU)};const r=[...m.querySelectorAll('[role=menuitemradio]')];return r.map((b)=>b.dataset.place+':'+b.getAttribute('aria-checked')).join()==='right:true,left:false,float:false'&&r.every((b)=>b.querySelector('svg'))&&!!m.querySelector('[role=separator]')&&m.querySelector('.np-place-full').dataset.hint==='Alt+Enter'&&/Full screen/.test(m.querySelector('.np-place-full').textContent)})()`));
    check('menu: the focus is on the current place', await ev(`document.activeElement===${q(ITEM('right'))}`));
    await key('Escape');
    check('menu: Esc closes the menu and not the palette, and the focus is back on the button', await menuGone() && await ev(PAL_UP) && await ev(`document.activeElement===${q(FS)}`));
    await key('ArrowDown', { alt: true });
    check('menu: Alt+ArrowDown on the button opens it too', await menuUp());
    await key('Escape');
    await menuGone();
    await key('Enter');
    check('menu: Enter on the button only toggles full screen, with no menu', !(await ev(`!!${q(MENU)}`)) && await ev(`${PAL}.classList.contains('fullscreen')`));
    await key('Enter');
    await waitFor(`!${PAL}.classList.contains('fullscreen')`, 2500);
    await ev(`${q(FS)}.focus()`);
    await key('ArrowDown');
    await menuUp();
    await key('ArrowDown');
    check('menu: the down arrow moves to Dock left', await ev(`document.activeElement===${q(ITEM('left'))}`));
    await key('Enter');
    check('menu: Enter chooses it, and the menu goes', await menuGone());

    // --- Left ---------------------------------------------------------------------------------------------
    const left = await pal();
    check('left: the palette is docked on the left edge, under the header, running to the bottom', left.l === 0 && near(left.b, win.h) && left.t > 0 && left.w >= 340 && left.w <= 480, left);
    check('left: the page is told, and the palette is not full screen', await ev(`${BODY_HAS('notes-docked')}&&${BODY_HAS('notes-dock-left')}&&!(${FS_ON})`));
    const shrunk = await board();
    check('left: the board shrinks from the left: it begins where the dock ends, ends where it did, and is narrower', shrunk.l >= left.r - 1 && near(shrunk.r, before.r) && shrunk.w < before.w, { shrunk, left, before });
    check('left: no card is behind the dock', await ev(`[...document.querySelectorAll('#board .card-el')].every((c)=>{const r=c.getBoundingClientRect();return r.width===0||r.left>=${left.r}-1})`));
    await shot('place-left');
    const head = await centre('#board .column-header');
    await click(head.x, head.y);
    check('left: a click on the board leaves the palette open', await ev(PAL_UP));

    // --- Floating -----------------------------------------------------------------------------------------
    check('float: the menu chooses Floating', await choose('float'));
    const first = await pal();
    check('float: nothing shrinks and the page no longer docks', await ev(`!${BODY_HAS('notes-docked')}&&!${BODY_HAS('notes-dock-left')}`) && near((await board()).w, before.w) && near((await board()).l, before.l));
    check('float: it opens bottom-right, about 480 px wide and 70% of the window tall', near(first.w, 480) && near(first.h, Math.round(win.h * 0.7), 2) && near(first.r, win.w - 16) && near(first.b, win.h - 16), first);
    check('float: it has a shadow, a corner grip and a head that moves', await ev(`getComputedStyle(${PAL}).boxShadow!=='none'&&getComputedStyle(${q('.np-grip')}).display==='block'&&getComputedStyle(${q('#notes-palette .np-head')}).cursor==='move'`));
    await shot('place-float');

    // --- drag by the head ---------------------------------------------------------------------------------
    const grab = await grabPoint();
    check('drag: the point on the head is no button', grab.ok, grab);
    await drag(grab, -200, -150);
    const moved = await pal();
    check('drag: the head moves the palette by the pointer\'s move, and its size stays', near(moved.l, first.l - 200) && near(moved.t, first.t - 150) && near(moved.w, first.w) && near(moved.h, first.h), { first, moved });
    check('drag: and it selected no text', await ev(`window.getSelection().toString()===''`));
    const edge = await grabPoint();
    await drag(edge, -3000, -3000);
    const corner = await pal();
    check('drag: it is held in the window: never left outside it', corner.l === 0 && corner.t === 0, corner);
    const back = await grabPoint();
    await drag(back, 340 - corner.l, 260 - corner.t);
    const placed = await pal();
    check('drag: and moved again from there', near(placed.l, 340) && near(placed.t, 260), placed);
    await ev(`${q(FS)}.focus()`);
    const btn = await centre(FS);
    await mouse('mousePressed', btn.x, btn.y);
    await mouse('mouseMoved', btn.x - 120, btn.y + 80, { buttons: 1 });
    await mouse('mouseReleased', btn.x - 120, btn.y + 80);
    check('drag: a press on a button of the head does not move it', near((await pal()).l, placed.l) && near((await pal()).t, placed.t));
    check('drag: and it opened no menu', !(await ev(`!!${q(MENU)}`)));

    // --- size by the corner -------------------------------------------------------------------------------
    const grip = await centre('.np-grip');
    await drag(grip, 100, 30);
    const grown = await pal();
    check('size: the corner grip sizes it, the top-left stays', near(grown.l, placed.l) && near(grown.t, placed.t) && near(grown.w, placed.w + 100) && near(grown.h, placed.h + 30), { placed, grown });
    const grip2 = await centre('.np-grip');
    await drag(grip2, -3000, -3000);
    const least = await pal();
    check('size: it stops at 300 x 260', near(least.w, 300) && near(least.h, 260), least);
    const grip3 = await centre('.np-grip');
    await drag(grip3, 3000, 3000);
    const most = await pal();
    check('size: and at the window\'s edges', near(most.r, win.w) && near(most.b, win.h), most);
    const grip4 = await centre('.np-grip');
    await drag(grip4, -300, -200);
    const kept = await pal();
    await shot('place-float-sized');

    // --- reload: the place and the box are kept for the board --------------------------------------------
    await open('/', 'notes');
    check('reload: the Board draws again', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    await openCard();
    const again = await pal();
    check('reload: the palette opens Floating where it was, as big as it was', await ev(`${PAL}.classList.contains('np-float')`) && near(again.l, kept.l) && near(again.t, kept.t) && near(again.w, kept.w) && near(again.h, kept.h), { kept, again });

    // --- the board stays in use; full screen and back; Esc ------------------------------------------------
    const cardHead = await centre('#board .column-header .column-name'); // the name, never the header's sort dropdown, which would keep the next key
    await click(cardHead.x, cardHead.y);
    check('float: a click on the board leaves the palette open', await ev(PAL_UP));
    await key('Enter', { alt: true });
    check('full: Alt+Enter makes it full screen from Floating', await waitFor(`${FS_ON}`, 2500) && await ev(`(()=>{const r=${PAL}.getBoundingClientRect();return r.left===0&&r.top===0&&Math.round(r.width)===innerWidth&&Math.round(r.height)===innerHeight})()`));
    check('full: the grip is gone', await ev(`getComputedStyle(${q('.np-grip')}).display==='none'`));
    await key('Enter', { alt: true });
    const backAgain = await waitFor(`!(${FS_ON})`, 2500) && await pal();
    check('full: and back to Floating where it was', !!backAgain && near(backAgain.l, kept.l) && near(backAgain.t, kept.t) && near(backAgain.w, kept.w) && near(backAgain.h, kept.h), { kept, backAgain });

    // --- a place chosen from full screen leaves full screen ------------------------------------------------
    await key('Enter', { alt: true });
    await waitFor(`${FS_ON}`, 2500);
    check('full: Right chosen from full screen leaves it and docks on the right', await choose('right') && await waitFor(`!(${FS_ON})&&${BODY_HAS('notes-docked')}`, 2500) && near((await pal()).r, win.w));

    check('esc: Esc closes the palette', await (async () => {
      for (let i = 0; i < 3; i++) {
        await key('Escape');
        if (await waitFor(PAL_GONE, i < 2 ? 700 : 2500)) return true;
      }
      return false;
    })());
    check('esc: and the board has its room back', await waitFor(`!${BODY_HAS('notes-docked')}`, 2500) && near((await board()).w, before.w));

    // --- the head of a group's palette, with four tabs and two buttons, in the narrowest dock and the least floating box --------
    await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
    await open('/?view=board', 'todos');
    check('tabs: the todos board draws', await waitFor(`document.querySelectorAll('#board .card-el').length>20`, 10000));
    await ev(`openNotes({ kind: 'group', gid: 'I2' })`);
    check('tabs: the group opens its palette with four tabs', await palUp() && await ev(`[...document.querySelectorAll('#notes-palette .np-tab')].map((b)=>b.textContent).join()`) === 'Notes,Group,Scratchpad,Todos');
    const HEAD = `(()=>{const r=(e)=>{const b=e.getBoundingClientRect();return {l:Math.round(b.left),t:Math.round(b.top),r:Math.round(b.right),b:Math.round(b.bottom)}};const row=${q('#notes-palette .np-tabs')};return {w:Math.round(${PAL}.getBoundingClientRect().width),row:r(row),rowScroll:[row.scrollWidth,row.clientWidth],tabs:[...row.children].map(r),fs:r(${q('#notes-fullscreen-btn')}),close:r(${q('#notes-palette .np-close-btn')}),head:r(${q('#notes-palette .np-head')})}})()`;
    const headFits = (m, scrolls) => m.tabs.length === 4 && m.tabs.every((t) => t.t === m.tabs[0].t && t.b === m.tabs[0].b) && m.tabs.every((t, i) => i === 0 || t.l >= m.tabs[i - 1].r) && m.row.r <= m.fs.l && m.fs.r <= m.close.l && m.close.r <= m.head.r && (scrolls ? m.rowScroll[0] > m.rowScroll[1] : m.tabs[3].r <= m.row.r);
    const right4 = await ev(HEAD);
    check('tabs: in the 340 px Right dock the four tabs stand on one line, apart from each other and from the buttons, full screen and close buttons', near(right4.w, 340) && headFits(right4), right4);
    await choose('left');
    const left4 = await ev(HEAD);
    check('tabs: and in the 340 px Left dock', near(left4.w, 340) && headFits(left4), left4);
    await choose('float');
    const grip5 = await centre('.np-grip');
    await drag(grip5, -grip5.x, -grip5.y);
    const least4 = await ev(HEAD);
    check('tabs: and in Floating at its least width, 300 px, where they still fit beside the buttons and not under them', near(least4.w, 300) && headFits(least4), least4);
  },
};
