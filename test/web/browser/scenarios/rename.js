'use strict';
// The rename offer after a title edit, on the padfolder board (card 7 with its folder under .pads: eight
// files). The card details have no rename button. A title edit whose file name stays the same saves with
// no question. A title edit that would change the file name opens a popup with the plan of a dry run
// (title and file before and after, the folder move with its file count): Esc and Keep file name save the
// title alone, the file and the folder stay and nothing is notified; Rename moves the file and the folder
// with every file, the card keeps its place, and the bell holds one notification naming both titles. Each
// step waits on the page or on the file, never on a fixed sleep.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): state.

const fs = require('fs');
const path = require('path');

const DLG = `document.getElementById('group-dialog')`;
const DLG_UP = `!${DLG}.classList.contains('hidden')`;
const DLG_GONE = `${DLG}.classList.contains('hidden')`;
const BODY = `document.getElementById('group-dialog-body')`;
const PLAN = `(${BODY}.querySelector('[data-rename="plan"]')||{textContent:''}).textContent`;
const FORM_UP = `!document.getElementById('card-form').classList.contains('hidden')`;
const OLD = '0007.port-the-zephyr-schema';
const NEW = '0007.port-the-schema-to-zephyr';

module.exports = {
  name: 'rename',
  board: 'padfolder',
  timeoutMs: 90000,
  async run(page) {
    const { ev, open, waitFor, key, check } = page;
    const press = (sel) => ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return false;b.click();return true})()`);
    const card = (id) => `state.active.find((c)=>c.id==='${id}')`;
    const editTitle = async (title) => {
      await press('#detail-edit-btn');
      if (!(await waitFor(`${FORM_UP}&&document.getElementById('f-id').value==='7'`, 4000))) return false;
      return ev(`(()=>{const t=document.getElementById('f-title');t.value=${JSON.stringify(title)};t.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('card-form').requestSubmit();return true})()`);
    };
    const titleIs = (t) => waitFor(`${card(7)}!==undefined&&${card(7)}.title===${JSON.stringify(t)}`, 6000);

    await open('/?card=7');
    check('rename: the card opens', await waitFor(`document.querySelector('#detail-modal:not(.hidden)')!==null&&${card(7)}!==undefined`, 10000));
    check('rename: the card details have no rename button', await ev(`!document.getElementById('detail-rename-btn')`));
    const boardDir = await ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.boardDir)`);
    const cardFile = (stem) => path.join(boardDir, `${stem}.card.md`);
    const folder = (stem) => path.join(boardDir, '.pads', stem);
    const oldTitle = await ev(`${card(7)}.title`);
    const notes = () => ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.notifications.length)`);
    const before = await notes();
    const untouched = async () => fs.existsSync(cardFile(OLD)) && !fs.existsSync(cardFile(NEW)) && fs.existsSync(folder(OLD)) && (await notes()) === before;
    check('rename: the card file and its folder start under the old name', fs.existsSync(cardFile(OLD)) && fs.existsSync(path.join(folder(OLD), '0007.scratchpad.md')));

    const sameSlug = oldTitle.toUpperCase();
    await editTitle(sameSlug);
    check('rename: a title edit that keeps the file name saves with no popup', await titleIs(sameSlug) && await ev(DLG_GONE) && await untouched());

    await editTitle('Something else entirely');
    check('rename: a title edit that changes the file name opens the popup', await waitFor(`${DLG_UP}&&${PLAN}.includes('something-else-entirely')`, 6000), await ev(PLAN));
    check('rename: the popup asks whether to rename', await ev(`${BODY}.textContent.includes('Title changed. Rename the file and note folders to match?')`));
    check('rename: the title waits for the answer', await ev(`${card(7)}.title===${JSON.stringify(sameSlug)}`) && await untouched());
    await key('Escape');
    check('rename: Esc saves the title alone', await waitFor(DLG_GONE, 3000) && await titleIs('Something else entirely') && await untouched());
    check('rename: the card details are still open', await ev(`!document.getElementById('detail-modal').classList.contains('hidden')`));

    await editTitle('Something two');
    await waitFor(DLG_UP, 6000);
    check('rename: Keep file name saves the title alone', await press('[data-rename="keep"]') && await waitFor(DLG_GONE, 3000) && await titleIs('Something two') && await untouched());

    await editTitle('Port the schema to Zephyr');
    check('rename: the popup offers Rename', await waitFor(`${DLG_UP}&&!${BODY}.querySelector('[data-confirm="rename"]').hidden`, 6000), await ev(PLAN));
    check('rename: the plan names the title before and after', await ev(`${PLAN}.includes(${JSON.stringify('"Something two" -> "Port the schema to Zephyr"')})`), await ev(PLAN));
    check('rename: the plan names the file move', await ev(`${PLAN}.includes('${OLD}.card.md -> ${NEW}.card.md')`), await ev(PLAN));
    check('rename: the plan names the folder move with its file count', await ev(`${PLAN}.includes('.pads/${OLD} -> .pads/${NEW} (8 files')`), await ev(PLAN));
    check('rename: Rename applies', await press('[data-confirm="rename"]') && await waitFor(DLG_GONE, 6000));
    check('rename: the card file moved to the new name', await titleIs('Port the schema to Zephyr') && fs.existsSync(cardFile(NEW)) && !fs.existsSync(cardFile(OLD)));
    check('rename: the folder moved with all eight files', fs.existsSync(folder(NEW)) && !fs.existsSync(folder(OLD)) && fs.existsSync(path.join(folder(NEW), 'sub', 'deep.txt')) && fs.readdirSync(folder(NEW)).length === 8);
    check('rename: the card keeps its place, one card with id 7', await ev(`state.active.filter((c)=>c.id==='7').length===1&&${card(7)}.status==='todo'`));
    check('rename: the details show the new title', await waitFor(`/Port the schema to Zephyr/.test(document.getElementById('detail-modal').textContent)`, 4000));
    check('rename: the toast names both titles', await waitFor(`/Something two.*Port the schema to Zephyr/.test(document.getElementById('toast').textContent)`, 4000), await ev(`document.getElementById('toast').textContent`));

    check('rename: one notification is added', await waitFor(`state.notifications.length===${before + 1}`, 6000), String(await notes()));
    check('rename: it names both titles and the new file', await ev(`(()=>{const n=state.notifications[state.notifications.length-1]||{};const t=JSON.stringify(n);return t.includes('Port the schema to Zephyr')&&t.includes('Something two')&&t.includes('${NEW}')})()`), await ev(`JSON.stringify(state.notifications.slice(-1))`));
    await press('#detail-close');
    check('rename: the bell shows it', await press('#notif-btn') && await waitFor(`!document.getElementById('notif-modal').classList.contains('hidden')&&/Port the schema to Zephyr/.test(document.getElementById('notif-modal').textContent)&&/Something two/.test(document.getElementById('notif-modal').textContent)`, 4000));
  },
};
