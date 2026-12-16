'use strict';
// The AI prompt sparkle, on the fixture board. The card's details carry the same sparkle the edit form has:
// while the card has no prompt it shows and hides an AI prompt field, and typing there and leaving the field
// saves `prompt:` through the edit form's route (quoted; a blank removes the line). Once the card has a
// prompt the field is always shown, in the details and in the edit form, and the sparkle no longer hides it
// (it reads pressed); it toggles again once the text is cleared. A new card still starts with the row
// collapsed, and turning it on there still sets @afk. Each step waits on the page, never on a fixed sleep.

const D_BTN = `document.getElementById('detail-ai-btn')`;
const D_ROW = `document.getElementById('detail-prompt-row')`;
const D_IN = `document.getElementById('detail-prompt')`;
const E_BTN = `document.getElementById('modal-ai-btn')`;
const E_ROW = `document.getElementById('row-prompt')`;
const E_IN = `document.getElementById('f-prompt')`;
const rowUp = (row) => `!${row}.classList.contains('hidden')`;
const rowGone = (row) => `${row}.classList.contains('hidden')`;
const pressed = (btn) => `(${btn}.getAttribute('aria-pressed')==='true')`;
const TILES = `[...new Set([...document.querySelectorAll('#board .card-el')].filter((e)=>e.querySelector('.card-head .card-prompt')).map((e)=>Number(e.dataset.id)))].sort((a,b)=>a-b)`;
const lit = (el) => `(getComputedStyle(${el}).borderColor===getComputedStyle(${D_BTN}).borderColor&&getComputedStyle(${el}).backgroundColor===getComputedStyle(${D_BTN}).backgroundColor)`;
const saved = (id) => `fetch('/api/cards/${id}/detail').then((r)=>r.json()).then((d)=>d.prompt||'')`;

module.exports = {
  name: 'prompt-sparkle',
  board: 'fixture',
  timeoutMs: 90000,
  async run(page) {
    const { ev, open, waitFor, check } = page;
    const type = (input, text) => ev(`(()=>{const i=${input};i.focus();i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    const leave = (input) => ev(`(()=>{const i=${input};i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();return true})()`);
    const click = (btn) => ev(`${btn}.click()`);

    await open('/?view=board&card=3');
    check('prompt-sparkle: the details open on card 3', await waitFor(`!document.getElementById('detail-modal').classList.contains('hidden')&&/^#3 /.test(document.getElementById('detail-title').textContent)`, 10000));
    check('prompt-sparkle: the details show the sparkle', await ev(`getComputedStyle(${D_BTN}).display!=='none'&&${D_BTN}.getBoundingClientRect().width>0`));
    check('prompt-sparkle: a card without a prompt has the field hidden and the sparkle not pressed', await ev(`${rowGone(D_ROW)}&&!${pressed(D_BTN)}`));

    await click(D_BTN);
    check('prompt-sparkle: the sparkle shows the field, focused, and reads pressed', await waitFor(`${rowUp(D_ROW)}&&${pressed(D_BTN)}&&document.activeElement===${D_IN}`, 3000));
    await click(D_BTN);
    check('prompt-sparkle: empty, the sparkle hides the field again', await waitFor(`${rowGone(D_ROW)}&&!${pressed(D_BTN)}`, 3000));
    await click(D_BTN);
    check('prompt-sparkle: an empty field is not highlighted', await ev(`!${D_IN}.classList.contains('has-text')&&!${lit(D_IN)}`));
    await type(D_IN, 'Say: "go" # now');
    check('prompt-sparkle: the field is highlighted as the pressed sparkle while it holds text, live as typed', await ev(`${D_IN}.classList.contains('has-text')&&${lit(D_IN)}`));
    await click(D_BTN);
    check('prompt-sparkle: with text typed, the sparkle does not hide the field', await ev(`${rowUp(D_ROW)}&&${pressed(D_BTN)}`));
    await leave(D_IN);
    check('prompt-sparkle: leaving the field saves the prompt, quoted, through the edit form route', await waitFor(`/^Say: "go" # now$/.test(${D_IN}.value)`, 3000) && await ev(`fetch('/api/cards/3/detail').then((r)=>r.json()).then((d)=>/^prompt: ".*"$/m.test(d.frontmatter)&&d.prompt==='Say: "go" # now')`), await ev(saved(3)));
    check('prompt-sparkle: the frontmatter table in the details shows the saved line', await waitFor(`/Say:/.test(document.getElementById('detail-frontmatter').textContent)`, 4000));
    check('prompt-sparkle: after the save the field stays highlighted', await ev(`${lit(D_IN)}`));
    check('prompt-sparkle: card 3 alone wears the sparkle on its tile, its tooltip the prompt', await waitFor(`JSON.stringify(${TILES})==='[3]'`, 4000) && await ev(`document.querySelector('#board .card-el[data-id="3"] .card-prompt').title==='Say: "go" # now'`), await ev(TILES));
    await ev(`(()=>{const i=document.getElementById('search-input');i.focus();i.value='prompt:';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    check('prompt-sparkle: prompt: shows only the card with a prompt', await waitFor(`JSON.stringify([...new Set([...document.querySelectorAll('#board .card-el')].filter((e)=>!e.classList.contains('hidden')&&e.offsetParent!==null).map((e)=>Number(e.dataset.id)))])==='[3]'`, 5000));
    await ev(`(()=>{const i=document.getElementById('search-input');i.value='prompt:go';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    check('prompt-sparkle: prompt:go finds card 3 by its prompt text', await waitFor(`JSON.stringify([...new Set([...document.querySelectorAll('#board .card-el')].filter((e)=>e.offsetParent!==null).map((e)=>Number(e.dataset.id)))])==='[3]'`, 5000));
    await ev(`(()=>{const i=document.getElementById('search-input');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    check('prompt-sparkle: the field stays shown with its text and the sparkle does not hide it', await ev(`${rowUp(D_ROW)}&&${D_IN}.value==='Say: "go" # now'`) && (await click(D_BTN), await ev(`${rowUp(D_ROW)}&&${pressed(D_BTN)}`)));

    await ev(`document.getElementById('detail-close').click()`);
    check('prompt-sparkle: the details close', await waitFor(`document.getElementById('detail-modal').classList.contains('hidden')`, 3000));
    await open('/?view=board&card=3');
    check('prompt-sparkle: reopened, a card with a prompt shows the field with its text', await waitFor(`${rowUp(D_ROW)}&&${D_IN}.value==='Say: "go" # now'&&${pressed(D_BTN)}`, 10000));

    await ev(`document.getElementById('detail-edit-btn').click()`);
    check('prompt-sparkle: the edit form shows the prompt row with the text', await waitFor(`!document.getElementById('modal-backdrop')?.classList.contains('hidden')&&${rowUp(E_ROW)}&&${E_IN}.value==='Say: "go" # now'`, 4000)
      || await waitFor(`${rowUp(E_ROW)}&&${E_IN}.value==='Say: "go" # now'`, 4000));
    await click(E_BTN);
    check('prompt-sparkle: in the edit form, text keeps the row shown and the sparkle pressed', await ev(`${rowUp(E_ROW)}&&${pressed(E_BTN)}`));
    await type(E_IN, '');
    await click(E_BTN);
    check('prompt-sparkle: in the edit form, once the text is cleared the sparkle hides the row', await waitFor(`${rowGone(E_ROW)}&&!${pressed(E_BTN)}`, 3000));
    await click(E_BTN);
    check('prompt-sparkle: and shows it again, assignee left alone while editing', await waitFor(`${rowUp(E_ROW)}`, 3000) && await ev(`document.getElementById('f-assignee').value!=='@afk'`));
    await ev(`document.getElementById('modal-save').click()`);
    check('prompt-sparkle: saving the form with a cleared prompt removes the line', await waitFor(`fetch('/api/cards/3/detail').then((r)=>r.json()).then((d)=>!d.prompt&&!/^prompt:/m.test(d.frontmatter))`, 5000), await ev(saved(3)));

    await open('/?view=board&card=3');
    check('prompt-sparkle: reopened, the field is hidden again', await waitFor(`${rowGone(D_ROW)}&&!${pressed(D_BTN)}`, 10000));
    await click(D_BTN);
    await type(D_IN, 'only a draft');
    await type(D_IN, '');
    await leave(D_IN);
    check('prompt-sparkle: a blank leaves no prompt line and no tile sparkle', await ev(`fetch('/api/cards/3/detail').then((r)=>r.json()).then((d)=>!/^prompt:/m.test(d.frontmatter))`) && await waitFor(`${TILES}.length===0`, 4000));

    await waitFor(`!document.getElementById('detail-modal').classList.contains('hidden')`, 10000);
    await click(D_BTN);
    await type(D_IN, 'kept on esc');
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    check('prompt-sparkle: Esc closes the details', await waitFor(`document.getElementById('detail-modal').classList.contains('hidden')`, 3000));
    check('prompt-sparkle: a draft typed before Esc is saved', await waitFor(`fetch('/api/cards/3/detail').then((r)=>r.json()).then((d)=>d.prompt==='kept on esc')`, 5000), await ev(saved(3)));

    await open('/?view=board&card=3');
    await waitFor(`${rowUp(D_ROW)}&&${D_IN}.value==='kept on esc'`, 10000);
    await type(D_IN, 'edited then Edit');
    await ev(`document.getElementById('detail-edit-btn').click()`);
    check('prompt-sparkle: Edit straight after typing opens the form with the typed prompt', await waitFor(`${E_IN}.value==='edited then Edit'`, 4000), await ev(`${E_IN}.value`));
    await ev(`document.getElementById('modal-save').click()`);
    check('prompt-sparkle: saving that form keeps the typed prompt', await waitFor(`fetch('/api/cards/3/detail').then((r)=>r.json()).then((d)=>d.prompt==='edited then Edit')`, 5000), await ev(saved(3)));
    await open('/?view=board&card=3');
    await waitFor(`!document.getElementById('detail-modal').classList.contains('hidden')`, 10000);

    await ev(`document.getElementById('detail-close').click()`);
    await waitFor(`document.getElementById('detail-modal').classList.contains('hidden')`, 3000);
    await ev(`document.getElementById('new-btn').click()`);
    check('prompt-sparkle: a new card starts with the row collapsed', await waitFor(`${rowGone(E_ROW)}&&!${pressed(E_BTN)}`, 4000));
    await click(E_BTN);
    check('prompt-sparkle: turning it on for a new card sets @afk', await waitFor(`${rowUp(E_ROW)}&&document.getElementById('f-assignee').value==='@afk'`, 3000));
    await click(E_BTN);
    check('prompt-sparkle: empty, it hides again on a new card', await waitFor(`${rowGone(E_ROW)}`, 3000));
  },
};
