'use strict';
// A board's default duration, on the notes board: the gear's This board > Logbook page saves the
// Default duration (noteDuration:) as one line of config.yaml and the write bar's duration field starts
// at it, so a note is written with its length by one Enter. The save is waited on in the file and in
// the page's own state; a refused text writes nothing; clearing the field writes that one note with none.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const fs = require('fs');
const path = require('path');

const SHEET = `document.getElementById('prefs-sheet')`;
const SHEET_UP = `!${SHEET}.classList.contains('hidden')`;
const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(`#notes-palette ${sel}`)})`;
const item = (page) => `.prefs-menu-item[data-page="${page}"]`;
const written = (text, at, duration) => `state.logbook.notes.some((n)=>n.note===${JSON.stringify(text)}&&n.at===${JSON.stringify(at)}&&n.duration===${JSON.stringify(duration)})`;

module.exports = {
  name: 'notes-default-duration',
  board: 'notes',
  expectedErrors: [/status of 400 \(Bad Request\).*\/api\/config/],
  timeoutMs: 80000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, key, check } = page;
    const clickOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const setBox = (text) => ev(`(()=>{const i=${q('.np-input')};i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    const setField = (sel, text) => ev(`(()=>{const f=${q(sel)};f.value=${JSON.stringify(text)};f.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);

    await open('/?view=board');
    check('the board is drawn with its logbook', await waitFor(`document.querySelectorAll('#board .card-el').length>20&&state.logbook&&state.logbook.notes.length>0`, 10000));
    const boardDir = await ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.boardDir)`);
    const configPath = path.join(boardDir, 'config.yaml');
    const config = () => fs.readFileSync(configPath, 'utf8').replace(/\r\n/g, '\n');
    const waitConfig = async (pred, ms = 4000) => {
      const until = Date.now() + page.scaled(ms);
      while (Date.now() < until) {
        if (pred(config())) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      return false;
    };
    const original = config();
    check('the board has no default duration to start', !/^noteDuration:/m.test(original));

    // --- the gear page ----------------------------------------------------------------------------
    await clickOn('#prefs-btn');
    check('the gear opens the sheet', await waitFor(SHEET_UP, 2500) && await waitFor(`document.querySelector('.prefs-sheet').getAnimations().length===0`, 2500));
    await clickOn(item('board:logbook'));
    check('the Logbook page has the Default duration field, empty', await waitFor(`!!document.getElementById('pf-noteDuration')&&document.getElementById('pf-noteDuration').value===''`, 3000));
    const type = async (text) => {
      await clickOn('#pf-noteDuration');
      await ev(`document.getElementById('pf-noteDuration').select()`);
      await send('Input.insertText', { text });
      await clickOn('[data-fk="save:noteDuration"]');
      await waitFor(`settingsUi.sending===0`, 4000);
    };
    await type('soon');
    check('text that is not a duration is refused on the page and writes nothing', await waitFor(`!!document.querySelector('#prefs-board-page .prefs-error')`, 3000) && config() === original);
    await type('15m');
    check('a duration is written as one line of config.yaml', await waitConfig((c) => /^noteDuration: 15m$/m.test(c)) && config().replace(/^noteDuration: 15m\n/m, '') === original);
    check('and the page holds it', await waitFor(`state.settings.noteDuration==='15m'`, 3000));
    await key('Escape');
    check('Esc closes the sheet', await waitFor(`!(${SHEET_UP})`, 2500));

    // --- the write bar ----------------------------------------------------------------------------
    await ev(`openNotes({})`);
    check('the palette opens with the duration field at the default', await waitFor(PAL_UP, 3000) && await waitFor(`${q('.np-duration')}.value==='15m'`, 3000));
    await setField('.np-time', '10:30');
    await setBox('#7 one enter, with the default');
    await key('Enter');
    check('one Enter writes the note with the default duration', await waitFor(written('one enter, with the default', '10:30', '15m'), 5000));
    check('the field is at the default again for the next note', await waitFor(`${q('.np-duration')}.value==='15m'`, 3000));
    await setField('.np-duration', '');
    await setBox('#7 emptied field');
    await key('Enter');
    check('an emptied field writes that one note with no duration', await waitFor(written('emptied field', '10:30', null), 5000));
    check('and the next note starts at the default again', await waitFor(`${q('.np-duration')}.value==='15m'`, 3000));
  },
};
