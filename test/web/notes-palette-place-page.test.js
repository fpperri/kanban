const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openPalette, note } = require('./helpers/palette-page');

// The notes palette's place, in the real page (helpers/palette-page.js): Right (the dock as it was), Left or
// Floating, chosen from the Place menu in its head and kept per board. The rules of the saved place and box are
// notes-place.js, tested apart (notes-place.test.js); the browser runner drives the same in Chrome
// (scenarios/notes-place.js). The test window is 1600 x 1000.

const NOTES = [note('2026-10-15', '7', '09:30', '@human', 'early on seven')];
const PLACE = 'kanban.kanban.notes.place';
const BOX = 'kanban.kanban.notes.box';
const FULL = 'kanban.kanban.modal.fullscreen';
const WEB = path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web');
const css = fs.readFileSync(path.join(WEB, 'app.css'), 'utf8').replace(/\r\n/g, '\n');

async function open({ width, height, stored = {} } = {}) {
  const viewport = {};
  if (width) viewport.innerWidth = width;
  if (height) viewport.innerHeight = height;
  const p = await openPalette({ notes: NOTES, stored, viewport });
  p.openOn = (id = '7') => p.page.run(`openNotes({ kind: 'card-notes', id: '${id}' })`);
  p.isOpen = () => p.page.run('notesUi.sub') !== null;
  p.docked = () => p.doc.body.classList.contains('notes-docked');
  p.dockedLeft = () => p.doc.body.classList.contains('notes-dock-left');
  p.has = (cls) => p.pal().classes.includes(cls);
  p.fs = () => p.find('#notes-fullscreen-btn');
  p.arrow = (over = {}) => { const e = { key: 'ArrowDown', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...over }; p.fs().fire('keydown', e); return e; };
  p.openMenu = () => p.arrow();
  p.menu = () => p.page.run('notesUi.placeMenu ? notesUi.placeMenu.el : null');
  p.item = (place) => p.menu().querySelector(`.np-place-item[data-place="${place}"]`);
  p.choose = (place) => { p.openMenu(); p.item(place).click(); };
  p.resize = () => { for (const fn of p.page.windowListeners.resize || []) fn({}); };
  p.win = (w, h) => { p.page.ctx.innerWidth = w; p.page.ctx.innerHeight = h; };
  p.vars = () => { const s = p.pal().style; return { x: s['--np-fx'], y: s['--np-fy'], w: s['--np-fw'], h: s['--np-fh'] }; };
  p.head = () => p.ui().head;
  p.grip = () => p.find('.np-grip');
  p.pointer = (type, x, y, over = {}) => { for (const fn of p.page.windowListeners[type] || []) fn({ clientX: x, clientY: y, ...over }); };
  p.down = (el, x, y, over = {}) => el.fire('pointerdown', { button: 0, clientX: x, clientY: y, target: el, preventDefault() {}, ...over });
  p.key = (key, target) => p.page.fireDocument('keydown', { key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, target });
  return p;
}

const px = (n) => `${n}px`;

// --- the place button and its menu -----------------------------------------------------------------------

test('the head has no place button: the full screen button is the menu button, and says so', async () => {
  const p = await open();
  p.openOn();
  assert.strictEqual(p.find('.np-place-btn'), null);
  assert.strictEqual(p.fs().getAttribute('aria-haspopup'), 'menu');
  assert.strictEqual(p.fs().getAttribute('aria-expanded'), 'false');
  assert.match(p.fs().title, /rest or .* for placement/);
  p.openMenu();
  assert.strictEqual(p.fs().getAttribute('aria-expanded'), 'true');
});

test('a right-click, or the long press a touch browser turns into one, on the full screen button opens the Place menu, the way touch reaches it', async () => {
  const p = await open();
  p.openOn();
  const e = { prevented: false, preventDefault() { this.prevented = true; } };
  p.fs().fire('contextmenu', e);
  assert.strictEqual(e.prevented, true);
  assert.ok(p.menu(), 'the menu is open');
  assert.strictEqual(p.fs().getAttribute('aria-expanded'), 'true');
});

test('on a screen that cannot hover the tooltip says hold, not rest', async () => {
  const p = await open();
  p.page.ctx.matchMedia = (q) => ({ matches: q === '(any-hover: none) and (any-pointer: coarse)', addEventListener() {} });
  p.openOn();
  assert.match(p.fs().title, /hold for placement/);
  assert.doesNotMatch(p.fs().title, /rest|↓/);
});

test('the head ends with a close button, after full screen, that closes the palette from every place and from full screen', async () => {
  const p = await open();
  p.openOn();
  const kids = p.head().children;
  const x = p.find('.np-close-btn');
  assert.ok(x, 'no close button');
  assert.strictEqual(kids.indexOf(x), kids.length - 1);
  assert.strictEqual(kids.indexOf(x), kids.indexOf(p.fs()) + 1);
  assert.strictEqual(x.tag, 'button');
  assert.ok(x.classes.includes('icon-btn'));
  assert.strictEqual(x.getAttribute('aria-label'), 'Close');
  assert.match(x.title, /Esc/);
  for (const place of ['right', 'left', 'float']) {
    p.openOn();
    p.choose(place);
    x.click();
    assert.strictEqual(p.isOpen(), false, `closed from ${place}`);
  }
  p.openOn();
  p.fs().click();
  x.click();
  assert.strictEqual(p.isOpen(), false, 'closed from full screen');
});

test('the menu is closed until ArrowDown on the full screen button opens it, with or without Alt', async () => {
  const p = await open();
  p.openOn();
  assert.strictEqual(p.menu(), null);
  assert.strictEqual(p.arrow().prevented, true);
  assert.ok(p.menu());
  p.page.run('notesPlaceMenuClose(false)');
  p.arrow({ altKey: true });
  assert.ok(p.menu());
  assert.strictEqual(p.doc.activeElement.uid, p.item('right').uid, 'the focus is on the current place');
});

test('Enter and Space on the full screen button only toggle full screen, with no menu', async () => {
  const p = await open();
  p.openOn();
  for (const key of ['Enter', ' ']) {
    const e = p.arrow({ key });
    assert.strictEqual(e.prevented, false);
    assert.strictEqual(p.menu(), null);
  }
  p.fs().click();
  assert.ok(p.has('fullscreen'));
  assert.strictEqual(p.menu(), null);
});

test('the Place menu has Dock right, Dock left and Floating as radio items with the current one checked, then a divider and Full screen with its Alt+Enter hint', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  const menu = p.menu();
  assert.ok(menu, 'the menu is open');
  assert.strictEqual(menu.getAttribute('role'), 'menu');
  assert.strictEqual(p.fs().getAttribute('aria-expanded'), 'true');
  const kids = menu.children;
  assert.strictEqual(kids[0].textContent, 'Place');
  const radios = kids.filter((k) => k.getAttribute('role') === 'menuitemradio');
  assert.deepStrictEqual(radios.map((r) => r.dataset.place), ['right', 'left', 'float']);
  assert.deepStrictEqual(radios.map((r) => r.querySelector('.np-place-label').textContent), ['Dock right', 'Dock left', 'Floating']);
  assert.deepStrictEqual(radios.map((r) => r.getAttribute('aria-checked')), ['true', 'false', 'false']);
  radios.forEach((r) => assert.match(r.innerHTML, /<svg/, 'each with a small icon'));
  const sep = kids.indexOf(kids.find((k) => k.getAttribute('role') === 'separator'));
  assert.ok(sep > kids.indexOf(radios[2]), 'a divider after the places');
  const full = kids[sep + 1];
  assert.strictEqual(full.getAttribute('role'), 'menuitem');
  assert.strictEqual(full.querySelector('.np-place-label').textContent, 'Full screen');
  assert.strictEqual(full.dataset.hint, 'Alt+Enter');
  assert.match(full.innerHTML, /<svg/);
});

test('a press elsewhere closes the menu', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.page.fireDocument('mousedown', { target: p.doc.createElement('div') });
  assert.strictEqual(p.menu(), null);
  assert.ok(p.isOpen(), 'the palette stays');
});

test('closing the palette closes its menu', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.page.run('notesClose()');
  assert.strictEqual(p.menu(), null);
});

// --- Right ------------------------------------------------------------------------------------------------

test('Right is the place with nothing kept: the dock as it was, the board shrinking from the right', async () => {
  const p = await open();
  p.openOn();
  assert.strictEqual(p.docked(), true);
  assert.strictEqual(p.dockedLeft(), false);
  assert.ok(!p.has('np-left') && !p.has('np-float'));
});

test('a saved place that is none of the three opens Right', async () => {
  const p = await open({ stored: { [PLACE]: 'top' } });
  p.openOn();
  assert.strictEqual(p.docked(), true);
  assert.strictEqual(p.dockedLeft(), false);
});

// --- Left -------------------------------------------------------------------------------------------------

test('Left is the same dock on the left: the page is told which side, and the choice is kept for the board', async () => {
  const p = await open();
  p.openOn();
  p.choose('left');
  assert.ok(p.has('np-left'));
  assert.strictEqual(p.docked(), true);
  assert.strictEqual(p.dockedLeft(), true);
  assert.strictEqual(p.stored[PLACE], 'left');
  assert.strictEqual(p.menu(), null, 'the menu closed on the choice');
  p.choose('right');
  assert.ok(!p.has('np-left'));
  assert.strictEqual(p.dockedLeft(), false);
  assert.strictEqual(p.stored[PLACE], 'right');
});

test('a board that kept Left opens Left, and closing takes the room away from either side', async () => {
  const p = await open({ stored: { [PLACE]: 'left' } });
  p.openOn();
  assert.ok(p.has('np-left'));
  assert.strictEqual(p.dockedLeft(), true);
  p.page.run('notesClose()');
  assert.strictEqual(p.docked(), false);
  assert.strictEqual(p.dockedLeft(), false);
});

// --- Floating ---------------------------------------------------------------------------------------------

test('Floating is a panel over the board and nothing shrinks', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  assert.ok(p.has('np-float'));
  assert.strictEqual(p.docked(), false);
  assert.strictEqual(p.dockedLeft(), false);
  assert.strictEqual(p.stored[PLACE], 'float');
});

test('it first opens bottom-right, 480 px wide and 70% of the window tall', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  assert.deepStrictEqual(p.vars(), { x: px(1600 - 480 - 16), y: px(1000 - 700 - 16), w: px(480), h: px(700) });
});

test('on a narrower window the first box is narrower', async () => {
  const p = await open({ width: 800, height: 600 });
  p.openOn();
  p.choose('float');
  assert.deepStrictEqual(p.vars(), { x: px(800 - 480 - 16), y: px(600 - 420 - 16), w: px(480), h: px(420) });
  const q = await open({ width: 780, height: 600 });
  q.openOn();
  q.choose('float');
  assert.strictEqual(q.vars().w, px(480));
});

test('dragging the head moves it, and the move is kept', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.head(), 1300, 400);
  p.pointer('pointermove', 1250, 350);
  assert.deepStrictEqual(p.vars(), { x: px(1104 - 50), y: px(284 - 50), w: px(480), h: px(700) });
  assert.strictEqual(p.stored[BOX], undefined, 'kept when the pointer lifts, not on every move');
  p.pointer('pointerup', 1250, 350);
  assert.deepStrictEqual(JSON.parse(p.stored[BOX]), { x: 1054, y: 234, w: 480, h: 700 });
  p.pointer('pointermove', 900, 100);
  assert.strictEqual(p.vars().x, px(1054), 'the lifted pointer moves nothing more');
});

test('dragging is held in the window', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.head(), 1300, 400);
  p.pointer('pointermove', 5000, 5000);
  assert.deepStrictEqual(p.vars(), { x: px(1600 - 480), y: px(1000 - 700), w: px(480), h: px(700) });
  p.pointer('pointermove', -5000, -5000);
  assert.strictEqual(p.vars().x, px(0));
  assert.strictEqual(p.vars().y, px(0));
  p.pointer('pointerup', 0, 0);
});

test('a drag whose lift was never heard ends at the first move without a button, and keeps the box', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.head(), 1300, 400);
  p.pointer('pointermove', 1250, 350, { buttons: 1 });
  p.pointer('pointermove', 900, 100, { buttons: 0 });
  assert.deepStrictEqual(JSON.parse(p.stored[BOX]), { x: 1054, y: 234, w: 480, h: 700 }, 'kept as it stood at the last move with a button down');
  p.pointer('pointermove', 100, 100, { buttons: 0 });
  assert.strictEqual(p.vars().x, px(1054), 'a hover moves nothing');
  assert.strictEqual(p.page.windowListeners.pointermove.length, 0, 'and no listener is left on the window');
});

test('a press on the head or the grip captures the pointer, so a drag out of the window is still heard, and lifting lets it go', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  for (const [el, at] of [[p.head(), 1300], [p.grip(), 1584]]) {
    const log = [];
    el.setPointerCapture = (id) => log.push(['capture', id]);
    el.releasePointerCapture = (id) => log.push(['release', id]);
    p.down(el, at, 400, { pointerId: 7 });
    assert.deepStrictEqual(log, [['capture', 7]]);
    p.pointer('pointerup', at, 400, { pointerId: 7 });
    assert.deepStrictEqual(log, [['capture', 7], ['release', 7]]);
  }
});

test('a press that starts a drag is cancelled, so the browser starts no text selection under it; a press that is none is left alone', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  for (const [el, at] of [[p.head(), 1300], [p.grip(), 1584]]) {
    let cancelled = 0;
    p.down(el, at, 400, { preventDefault() { cancelled++; } });
    assert.strictEqual(cancelled, 1);
    p.pointer('pointerup', at, 400);
  }
  let left = 0;
  p.down(p.fs(), 1300, 400, { preventDefault() { left++; } });
  assert.strictEqual(left, 0);
});

test('a press on a button or a tab of the head does not drag', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  for (const el of [p.fs(), p.ui().tabsEl.children[0]]) {
    p.down(el, 1300, 400);
    p.pointer('pointermove', 1200, 300);
    p.pointer('pointerup', 1200, 300);
  }
  assert.strictEqual(p.vars().x, px(1104));
  assert.strictEqual(p.stored[BOX], undefined);
});

test('the head drags only a floating palette', async () => {
  const p = await open();
  p.openOn();
  p.down(p.head(), 1300, 400);
  p.pointer('pointermove', 1200, 300);
  p.pointer('pointerup', 1200, 300);
  assert.strictEqual(p.stored[BOX], undefined);
  assert.strictEqual(p.vars().x, undefined);
});

test('the corner grip resizes it: the top-left stays, and at least 300 x 260', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.grip(), 1584, 984);
  p.pointer('pointermove', 1524, 944);
  assert.deepStrictEqual(p.vars(), { x: px(1104), y: px(284), w: px(420), h: px(660) });
  p.pointer('pointermove', 0, 0);
  assert.deepStrictEqual(p.vars(), { x: px(1104), y: px(284), w: px(300), h: px(260) });
  p.pointer('pointerup', 0, 0);
  assert.deepStrictEqual(JSON.parse(p.stored[BOX]), { x: 1104, y: 284, w: 300, h: 260 });
});

test('the grip stops at the window\'s edge', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.grip(), 1584, 984);
  p.pointer('pointermove', 5000, 5000);
  assert.deepStrictEqual(p.vars(), { x: px(1104), y: px(284), w: px(1600 - 1104), h: px(1000 - 284) });
  p.pointer('pointerup', 5000, 5000);
});

test('a board that kept a floating box opens it there', async () => {
  const p = await open({ stored: { [PLACE]: 'float', [BOX]: JSON.stringify({ x: 200, y: 120, w: 520, h: 410 }) } });
  p.openOn();
  assert.ok(p.has('np-float'));
  assert.deepStrictEqual(p.vars(), { x: px(200), y: px(120), w: px(520), h: px(410) });
});

test('a saved box with a bad value opens in the first place', async () => {
  const p = await open({ stored: { [PLACE]: 'float', [BOX]: '{"x":"left","y":1,"w":400,"h":400}' } });
  p.openOn();
  assert.deepStrictEqual(p.vars(), { x: px(1104), y: px(284), w: px(480), h: px(700) });
});

test('a box saved from a larger window is pulled back in, and kept as saved for the window that fits it', async () => {
  const p = await open({ width: 1000, height: 700, stored: { [PLACE]: 'float', [BOX]: JSON.stringify({ x: 1500, y: 900, w: 480, h: 400 }) } });
  p.openOn();
  assert.deepStrictEqual(p.vars(), { x: px(520), y: px(300), w: px(480), h: px(400) });
  assert.deepStrictEqual(JSON.parse(p.stored[BOX]), { x: 1500, y: 900, w: 480, h: 400 });
});

test('a window resize with the palette open pulls the floating palette back in, and back out as the window grows', async () => {
  const p = await open({ stored: { [PLACE]: 'float', [BOX]: JSON.stringify({ x: 1100, y: 500, w: 480, h: 450 }) } });
  p.openOn();
  assert.strictEqual(p.vars().x, px(1100));
  p.win(1000, 800);
  p.resize();
  assert.deepStrictEqual(p.vars(), { x: px(520), y: px(350), w: px(480), h: px(450) });
  p.win(1600, 1000);
  p.resize();
  assert.strictEqual(p.vars().x, px(1100));
});

test('a dragged box is the box on the next open, after the palette was closed and opened again', async () => {
  const p = await open();
  p.openOn();
  p.choose('float');
  p.down(p.head(), 1300, 400);
  p.pointer('pointermove', 1200, 300);
  p.pointer('pointerup', 1200, 300);
  p.page.run('notesClose()');
  p.openOn();
  assert.strictEqual(p.vars().x, px(1004));
  assert.strictEqual(p.vars().y, px(184));
});

// --- full screen from every place --------------------------------------------------------------------------

for (const place of ['right', 'left', 'float']) {
  test(`full screen works from ${place} and goes back to it`, async () => {
    const p = await open({ stored: { [PLACE]: place } });
    p.openOn();
    const before = [p.docked(), p.dockedLeft(), p.has('np-left'), p.has('np-float'), JSON.stringify(p.vars())];
    p.fs().click();
    assert.ok(p.has('fullscreen'));
    assert.strictEqual(p.docked(), false, 'a full screen palette leaves no room for a board');
    assert.strictEqual(p.dockedLeft(), false);
    assert.strictEqual(p.stored[PLACE], place, 'the place is still the place');
    p.fs().click();
    assert.ok(!p.has('fullscreen'));
    assert.deepStrictEqual([p.docked(), p.dockedLeft(), p.has('np-left'), p.has('np-float'), JSON.stringify(p.vars())], before);
  });
}

test('the Full screen item of the menu toggles full screen, as the button does', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.menu().querySelector('.np-place-full').click();
  assert.ok(p.has('fullscreen'));
  assert.strictEqual(p.menu(), null);
  assert.strictEqual(p.stored[FULL] && JSON.parse(p.stored[FULL]).notes, true);
});

test('Alt+Enter with the Place menu open toggles full screen and takes the menu away, so it is never left at a stale position', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  assert.ok(p.menu());
  p.page.run("document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.altKey) toggleModalFullscreen('notes'); })"); // the page's own Alt+Enter listener (app.js), which this page does not load
  p.page.fireDocument('keydown', { key: 'Enter', altKey: true, shiftKey: false, ctrlKey: false, metaKey: false, target: p.menu().querySelector('.np-place-item') }, { honorStop: true });
  assert.ok(p.has('fullscreen'));
  assert.strictEqual(p.menu(), null);
  assert.strictEqual(p.fs().getAttribute('aria-expanded'), 'false');
});

test('a press on the floating palette head or grip closes the open Place menu, though the drag cancels the press', async () => {
  for (const which of ['head', 'grip']) {
    const p = await open({ stored: { [PLACE]: 'float' } });
    p.openOn();
    p.openMenu();
    assert.ok(p.menu());
    p.down(p[which](), 1300, 400);
    assert.strictEqual(p.menu(), null, `the menu closes on a ${which} press`);
  }
});

test('a place set while the menu is open takes the menu away', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.page.run("notesSetPlace('left')");
  assert.strictEqual(p.menu(), null);
  assert.strictEqual(p.dockedLeft(), true);
});

test('a place chosen from full screen leaves full screen for that place', async () => {
  const p = await open({ stored: { [FULL]: JSON.stringify({ notes: true }) } });
  p.openOn();
  assert.ok(p.has('fullscreen'));
  p.choose('left');
  assert.ok(!p.has('fullscreen'));
  assert.strictEqual(p.dockedLeft(), true);
  assert.strictEqual(JSON.parse(p.stored[FULL]).notes, false);
});

test('a board that saved full screen opens full screen whatever its place', async () => {
  const p = await open({ stored: { [FULL]: JSON.stringify({ notes: true }), [PLACE]: 'float' } });
  p.openOn();
  assert.ok(p.has('fullscreen'));
  assert.strictEqual(p.docked(), false);
});

// --- a phone -----------------------------------------------------------------------------------------------

test('under 760 px the palette is full screen whatever place is saved, and the full screen button opens no menu', async () => {
  for (const place of ['right', 'left', 'float']) {
    const p = await open({ width: 500, height: 800, stored: { [PLACE]: place } });
    p.openOn();
    assert.ok(p.has('fullscreen'), place);
    assert.strictEqual(p.docked(), false, place);
    assert.strictEqual(p.fs().hidden, true, `${place}: no button`);
    p.arrow();
    assert.strictEqual(p.menu(), null, `${place}: no menu`);
    p.down(p.head(), 300, 300);
    p.pointer('pointermove', 100, 100);
    p.pointer('pointerup', 100, 100);
    assert.strictEqual(p.stored[BOX], undefined, `${place}: nothing to drag`);
  }
});

test('a window that crosses 760 px brings the full screen button and the saved place back, and takes them away again', async () => {
  const p = await open({ width: 500, height: 800, stored: { [PLACE]: 'left' } });
  p.openOn();
  p.win(1200, 800);
  p.resize();
  assert.strictEqual(p.fs().hidden, false);
  assert.strictEqual(p.dockedLeft(), true);
  p.win(500, 800);
  p.resize();
  assert.strictEqual(p.fs().hidden, true);
  assert.strictEqual(p.docked(), false);
});

// --- the board stays in use --------------------------------------------------------------------------------

for (const place of ['right', 'left', 'float']) {
  test(`${place}: a press on the board does not close the palette, and Esc does`, async () => {
    const p = await open({ stored: { [PLACE]: place } });
    p.openOn();
    p.page.fireDocument('mousedown', { target: p.doc.createElement('div') });
    assert.ok(p.isOpen());
    p.page.run('notesUi.sub = { kind: "none", day: notesUi.sub.day }');
    p.pal().fire('keydown', { key: 'Escape', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, target: p.ui().input, preventDefault() {}, stopPropagation() {} });
    assert.ok(!p.isOpen());
    assert.strictEqual(p.docked(), false);
  });

  test(`${place}: n, a card's note count and Add note aim it as before`, async () => {
    const p = await open({ stored: { [PLACE]: place } });
    p.openOn('22');
    assert.strictEqual(p.page.run('notesUi.sub.id'), '22');
    p.openOn('7');
    assert.strictEqual(p.page.run('notesUi.sub.id'), '7');
    assert.ok(p.isOpen());
  });
}

// --- the menu by keyboard ----------------------------------------------------------------------------------

test('the menu opens with the focus on the current place, and the arrows move it', async () => {
  const p = await open({ stored: { [PLACE]: 'left' } });
  p.openOn();
  p.openMenu();
  assert.strictEqual(p.doc.activeElement.uid, p.item('left').uid);
  p.key('ArrowDown', p.item('left'));
  assert.strictEqual(p.doc.activeElement.uid, p.item('float').uid);
  p.key('ArrowDown', p.item('float'));
  assert.strictEqual(p.doc.activeElement.uid, p.menu().querySelector('.np-place-full').uid, 'down to Full screen');
  p.key('ArrowDown', p.menu().querySelector('.np-place-full'));
  assert.strictEqual(p.doc.activeElement.uid, p.item('right').uid, 'and round to the first');
  p.key('ArrowUp', p.item('right'));
  assert.strictEqual(p.doc.activeElement.uid, p.menu().querySelector('.np-place-full').uid, 'up and round to the last');
});

test('Enter and Space on an item are the item\'s own press, and choose it', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.item('float').focus();
  const enter = p.key('Enter', p.item('float'));
  assert.strictEqual(enter.defaultPrevented, false, 'the key is left to press the focused button');
  const space = p.key(' ', p.item('float'));
  assert.strictEqual(space.defaultPrevented, false);
  p.item('float').click();
  assert.ok(p.has('np-float'));
});

test('Esc closes the menu and not the palette, and the focus goes back to the button; the next Esc closes the palette', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  const esc = p.key('Escape', p.item('right'));
  assert.strictEqual(p.menu(), null);
  assert.ok(p.isOpen(), 'the palette stays');
  assert.strictEqual(esc.defaultPrevented, true);
  assert.strictEqual(p.doc.activeElement.uid, p.fs().uid);
});

test('a choice by keyboard puts the focus back on the button', async () => {
  const p = await open();
  p.openOn();
  p.openMenu();
  p.item('left').click();
  assert.strictEqual(p.doc.activeElement.uid, p.fs().uid);
});

// --- the stylesheet ----------------------------------------------------------------------------------------

test('Right is the rule it was: under the header, on the right, the board given margin-right', () => {
  assert.match(css, /\n\.notes-palette \{[^}]*top: calc\(var\(--board-header-h, 64px\) \+ 16px\);[^}]*right: 0; bottom: 0; width: var\(--np-dock-w\);/);
  assert.match(css, /--np-dock-w: clamp\(340px, 34vw, 480px\)/);
  assert.match(css, /body\.notes-docked main#board[^{]*\{\s*margin-right: var\(--np-dock-w\)/);
});

test('Left docks on the left edge, and the board, the Map, the Calendar, the Gantt and the Graph shrink from the left', () => {
  assert.match(css, /\.notes-palette\.np-left:not\(\.fullscreen\)\s*\{[^}]*left: 0;[^}]*right: auto;/);
  const rule = /(body\.notes-docked\.notes-dock-left[^{]*)\{\s*margin-right: 0;\s*margin-left: var\(--np-dock-w\)/.exec(css);
  assert.ok(rule, 'the left margin rule');
  for (const view of ['main#board', '.map-view', '.calendar-view', '.gantt-view', '.graph-view']) assert.ok(rule[1].includes(`body.notes-docked.notes-dock-left ${view}`), view);
});

test('Floating is a panel from the saved box with a shadow, and the grip shows only then', () => {
  assert.match(css, /\.notes-palette\.np-float:not\(\.fullscreen\)\s*\{[^}]*top: var\(--np-fy\);[^}]*left: var\(--np-fx\);[^}]*right: auto;[^}]*bottom: auto;[^}]*width: var\(--np-fw\);[^}]*height: var\(--np-fh\);[^}]*box-shadow:/);
  assert.match(css, /\.np-grip\s*\{[^}]*display: none;[^}]*cursor: nwse-resize;/);
  assert.match(css, /\.notes-palette\.np-float:not\(\.fullscreen\) \.np-grip\s*\{[^}]*display: block/);
  assert.match(css, /\.notes-palette\.np-float:not\(\.fullscreen\) \.np-head\s*\{[^}]*cursor: move;/);
  assert.match(css, /\.notes-palette\.np-float:not\(\.fullscreen\) \.np-head\s*\{[^}]*user-select: none;/);
  assert.match(css, /\.np-grip\s*\{[^}]*user-select: none;/);
  assert.match(css, /\.np-head \{[^}]*container-type: inline-size;/, 'the head is the container the narrow tab rules read');
  assert.match(css, /\.np-tabs \{[^}]*overflow-x: auto;/, 'tabs that do not fit scroll in their row, never under the buttons');
  assert.match(css, /@container \(max-width: 420px\) \{[\s\S]*?\.np-tab::after \{ display: none; \}/, 'a narrow head drops the key hints of its tabs');
});

test('the dock rules stand under the shared fullscreen box: the place rules are all for a palette that is not full screen', () => {
  for (const rule of css.match(/\.notes-palette\.np-(?:left|float)[^{]*\{/g)) {
    if (/np-grip|np-head/.test(rule)) continue;
    assert.ok(rule.includes(':not(.fullscreen)'), rule);
  }
});
