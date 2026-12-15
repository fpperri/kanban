'use strict';
// What the notes palette keeps when it is aimed at no card, on the sprintpad board (the groups board with
// iterations: true, and logbook, scratchpad and todos on, the last two naming <iteration> and <card>):
// with zephyr-2 picked (it runs on the day the scenario sets, 2026-10-15) the Todos tab is zephyr-2's own
// list, `.todo/I0002.zephyr-2/_iteration.todo.md`, headed Iteration zephyr-2 and offering the two open todos
// of zephyr-1 to move here; Move here appends them and leaves the done one behind, an added item lands in
// the same file, and the Scratchpad tab saves zephyr-2's page. With All cards picked the same tabs are the
// board's, `.todo/_board.todo.md`. Each step waits on the page or on the file, never on a fixed sleep.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): state, localTodayStr,
// renderBoard, todosUi.

const fs = require('fs');
const path = require('path');

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const PAL_GONE = `!${PAL}||${PAL}.classList.contains('hidden')`;
const TABS = `[...document.querySelectorAll('#notes-palette .np-tab')].map((b)=>b.textContent+(b.classList.contains('on')?'*':'')).join()`;
const ADD = `document.querySelector('#notes-palette .td-add')`;
const READY = `(()=>{const a=${ADD};return !!a&&!a.disabled})()`;
const TITLE = `(document.querySelector('#notes-palette .td-title')||{textContent:''}).textContent`;
const CARRY = `(()=>{const c=document.querySelector('#notes-palette .td-carry');return c&&!c.hidden?c.textContent:''})()`;
const SEL = `document.getElementById('iter-select')`;

module.exports = {
  name: 'sprint-pad',
  board: 'sprintpad',
  timeoutMs: 90000,
  async run(page) {
    const { ev, open, waitFor, key: rawKey, check } = page;
    const key = async (name, mods) => {
      await waitFor(`todosUi.pending===0`, 8000);
      await rawKey(name, mods);
    };
    const setToday = (day) => ev(`(()=>{localTodayStr=()=>${JSON.stringify(day)};renderBoard();return true})()`);
    const pick = (value) => ev(`(()=>{const s=${SEL};s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));return s.value===${JSON.stringify(value)}})()`);
    const tab = (name) => ev(`(()=>{const b=document.querySelector('#notes-palette .np-tab[data-tab="${name}"]');if(!b)return false;b.click();return true})()`);
    const closePalette = async () => {
      for (let i = 0; i < 3; i++) {
        await key('Escape');
        if (await waitFor(PAL_GONE, i < 2 ? 700 : 2500)) return true;
      }
      return false;
    };
    const typeIn = (sel, text) => ev(`(()=>{const t=document.querySelector(${JSON.stringify(sel)});t.focus();t.value=${JSON.stringify(text)};t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);

    await open('/?view=board');
    check('sprint-pad: the board is drawn', await waitFor(`document.querySelectorAll('#board .card-el').length>5&&!!state`, 10000));
    const boardDir = await ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.boardDir)`);
    const at = (...parts) => path.join(boardDir, ...parts);
    const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
    const waitFile = async (p, text, ms = 24000) => {
      for (let i = 0; i < ms / 50; i++) { if (read(p) === text) return true; await new Promise((r) => setTimeout(r, 50)); }
      return false;
    };
    await setToday('2026-10-15');
    check('sprint-pad: zephyr-2 is picked', await waitFor(`${SEL}.value==='I2'`, 3000), await ev(`${SEL}.value`));

    // --- an iteration picked: its own list, and the carry -------------------------------------------------------------------------
    await key('n');
    check('sprint-pad: n with no card opens the palette on Notes, Scratchpad and Todos', await waitFor(PAL_UP, 3000) && await ev(TABS) === 'Notes*,Scratchpad,Todos', await ev(TABS));
    await tab('todos');
    check('sprint-pad: the Todos tab is headed with the iteration and offers zephyr-1\'s open todos', await waitFor(READY, 4000) && await ev(TITLE) === 'Iteration zephyr-2' && await waitFor(`${CARRY}==='2 open todos from zephyr-1: Move here'`, 3000), `${await ev(TITLE)} | ${await ev(CARRY)}`);
    await ev(`document.querySelector('#notes-palette .td-carry-go').click()`);
    check('sprint-pad: Move here appends the open ones here and leaves the done one behind', await waitFile(at('.todo', 'I0002.zephyr-2', '_iteration.todo.md'), '- [ ] freeze the schema\n- [ ] write the runbook\n') && await waitFile(at('.todo', 'I0001.zephyr-1', '_iteration.todo.md'), '- [x] book the review\n'), JSON.stringify([read(at('.todo', 'I0002.zephyr-2', '_iteration.todo.md')), read(at('.todo', 'I0001.zephyr-1', '_iteration.todo.md'))]));
    check('sprint-pad: the offer is gone', await waitFor(`${CARRY}===''`, 4000), await ev(CARRY));
    await typeIn('#notes-palette .td-add', 'ship it');
    await key('Enter');
    check('sprint-pad: an added item lands in the iteration\'s list', await waitFile(at('.todo', 'I0002.zephyr-2', '_iteration.todo.md'), '- [ ] freeze the schema\n- [ ] write the runbook\n- [ ] ship it\n'));
    await tab('scratch');
    check('sprint-pad: the Scratchpad tab is the iteration\'s too', await waitFor(`(()=>{const t=document.querySelector('#notes-palette .sp-text');return !!t&&!t.disabled})()`, 4000) && await ev(`(document.querySelector('#notes-palette .sp-title')||{}).textContent`) === 'Iteration zephyr-2');
    await typeIn('#notes-palette .sp-text', 'iteration words');
    await key('Enter', { ctrl: true });
    check('sprint-pad: Ctrl+Enter saves the iteration\'s page beside its list', await waitFile(at('.pads', 'I0002.zephyr-2', '_iteration.scratchpad.md'), 'iteration words'));
    await closePalette();

    // --- no iteration picked: the board's own list -------------------------------------------------------------------------------
    check('sprint-pad: All cards is picked', await pick(''));
    await key('n');
    await waitFor(PAL_UP, 3000);
    await tab('todos');
    check('sprint-pad: with All cards the Todos tab is the board\'s', await waitFor(READY, 4000) && await ev(TITLE) === 'Board' && await ev(CARRY) === '', await ev(TITLE));
    await typeIn('#notes-palette .td-add', 'for the whole board');
    await key('Enter');
    check('sprint-pad: the board\'s item is in _board.todo.md, outside the iteration folders', await waitFile(at('.todo', '_board.todo.md'), '- [ ] for the whole board\n'), JSON.stringify([read(at('.todo', '_board.todo.md')), fs.readdirSync(at('.todo'))]));
    await closePalette();
  },
};
