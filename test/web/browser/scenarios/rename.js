'use strict';
// The Rename action on the card details, on the padfolder board (card 7 with its folder under .pads:
// eight files). Rename in the details opens a popup that asks for the new title, shows the plan of a dry
// run (title and file before and after, the folder move with its file count) and applies only on Rename.
// Cancel and Esc write nothing: the file, the folder and the notification list stay as they were. After
// Rename the card keeps its place and its details show the new title, the card file and the folder carry
// the new name with every file, and the bell holds one notification naming both titles. Each step waits
// on the page or on the file, never on a fixed sleep.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): state.

const fs = require('fs');
const path = require('path');

const DLG = `document.getElementById('group-dialog')`;
const DLG_UP = `!${DLG}.classList.contains('hidden')`;
const DLG_GONE = `${DLG}.classList.contains('hidden')`;
const BODY = `document.getElementById('group-dialog-body')`;
const PLAN = `(${BODY}.querySelector('[data-rename="plan"]')||{textContent:''}).textContent`;
const OLD = '0007.port-the-zephyr-schema';
const NEW = '0007.port-the-schema-to-zephyr';

module.exports = {
  name: 'rename',
  board: 'padfolder',
  timeoutMs: 90000,
  async run(page) {
    const { ev, open, waitFor, key, check } = page;
    const press = (sel) => ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)return false;b.click();return true})()`);
    const typeTitle = (text) => ev(`(()=>{const i=${BODY}.querySelector('[data-rename="title"]');i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    const card = (id) => `state.active.find((c)=>c.id==='${id}')`;

    await open('/?card=7');
    check('rename: the card opens', await waitFor(`!!document.getElementById('detail-rename-btn')&&document.querySelector('#detail-modal:not(.hidden)')!==null&&${card(7)}!==undefined`, 10000));
    const boardDir = await ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.boardDir)`);
    const cardFile = (stem) => path.join(boardDir, `${stem}.card.md`);
    const folder = (stem) => path.join(boardDir, '.pads', stem);
    const oldTitle = await ev(`${card(7)}.title`);
    const notes = () => ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.notifications.length)`);
    const before = await notes();

    check('rename: the card file and its folder start under the old name', fs.existsSync(cardFile(OLD)) && fs.existsSync(path.join(folder(OLD), '0007.scratchpad.md')));
    check('rename: Rename opens a popup holding the title', await press('#detail-rename-btn') && await waitFor(DLG_UP, 3000) && await ev(`${BODY}.querySelector('[data-rename="title"]').value===${JSON.stringify(oldTitle)}`));

    await typeTitle('Port the schema to Zephyr');
    check('rename: Show plan draws the plan and offers Rename', await press('[data-rename="show"]') && await waitFor(`${PLAN}.includes('${NEW}.card.md')&&!${BODY}.querySelector('[data-confirm="rename"]').hidden`, 5000), await ev(PLAN));
    check('rename: the plan names the title before and after', await ev(`${PLAN}.includes(${JSON.stringify(`"${oldTitle}" -> "Port the schema to Zephyr"`)})`), await ev(PLAN));
    check('rename: the plan names the file move', await ev(`${PLAN}.includes('${OLD}.card.md -> ${NEW}.card.md')`), await ev(PLAN));
    check('rename: the plan names the folder move with its file count', await ev(`${PLAN}.includes('.pads/${OLD} -> .pads/${NEW} (8 files')`), await ev(PLAN));
    check('rename: a plan writes nothing', fs.existsSync(cardFile(OLD)) && !fs.existsSync(cardFile(NEW)) && fs.existsSync(folder(OLD)) && !fs.existsSync(folder(NEW)) && (await notes()) === before);

    await press('#group-dialog-body button:not([data-confirm]):not([data-rename])');
    check('rename: Cancel closes the popup and writes nothing', await waitFor(DLG_GONE, 3000) && fs.existsSync(cardFile(OLD)) && !fs.existsSync(cardFile(NEW)) && (await notes()) === before);

    await press('#detail-rename-btn');
    await waitFor(DLG_UP, 3000);
    await typeTitle('Something else entirely');
    await press('[data-rename="show"]');
    await waitFor(`${PLAN}.includes('something-else-entirely')`, 5000);
    await key('Escape');
    check('rename: Esc closes the popup after a plan and writes nothing', await waitFor(DLG_GONE, 3000) && fs.existsSync(cardFile(OLD)) && !fs.existsSync(folder('0007.something-else-entirely')) && (await notes()) === before);
    check('rename: the card details are still open on the old title', await ev(`!document.getElementById('detail-modal').classList.contains('hidden')&&${card(7)}.title===${JSON.stringify(oldTitle)}`));

    await press('#detail-rename-btn');
    await waitFor(DLG_UP, 3000);
    await typeTitle('Port the schema to Zephyr');
    await press('[data-rename="show"]');
    await waitFor(`!${BODY}.querySelector('[data-confirm="rename"]').hidden`, 5000);
    check('rename: Rename applies', await press('[data-confirm="rename"]') && await waitFor(DLG_GONE, 6000));
    check('rename: the card file moved to the new name', await waitFor(`${card(7)}!==undefined&&${card(7)}.title==='Port the schema to Zephyr'`, 6000) && fs.existsSync(cardFile(NEW)) && !fs.existsSync(cardFile(OLD)));
    check('rename: the folder moved with all eight files', fs.existsSync(folder(NEW)) && !fs.existsSync(folder(OLD)) && fs.existsSync(path.join(folder(NEW), 'sub', 'deep.txt')) && fs.readdirSync(folder(NEW)).length === 8);
    check('rename: the card keeps its place, one card with id 7', await ev(`state.active.filter((c)=>c.id==='7').length===1&&${card(7)}.status==='todo'`));
    check('rename: the details show the new title', await waitFor(`/Port the schema to Zephyr/.test(document.getElementById('detail-modal').textContent)`, 4000));
    check('rename: the toast names both titles', await waitFor(`/Port the zephyr schema.*Port the schema to Zephyr/.test(document.getElementById('toast').textContent)`, 4000), await ev(`document.getElementById('toast').textContent`));

    check('rename: one notification is added', await waitFor(`state.notifications.length===${before + 1}`, 6000), String(await notes()));
    await ev(`autoRefreshTick&&0`);
    check('rename: it names both titles', await ev(`(()=>{const n=state.notifications[state.notifications.length-1]||{};const t=JSON.stringify(n);return t.includes('Port the schema to Zephyr')&&t.includes('Port the zephyr schema')&&t.includes('${NEW}')})()`), await ev(`JSON.stringify(state.notifications.slice(-1))`));
    await press('#detail-close');
    check('rename: the bell shows it', await press('#notif-btn') && await waitFor(`!document.getElementById('notif-modal').classList.contains('hidden')&&/Port the schema to Zephyr/.test(document.getElementById('notif-modal').textContent)&&/Port the zephyr schema/.test(document.getElementById('notif-modal').textContent)`, 4000));
  },
};
