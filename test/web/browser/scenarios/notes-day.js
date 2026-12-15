'use strict';
// A note written on the wrong day is moved to the right one from its row, on the notes board. y on a row, or
// Day… in its menu, opens a row with one field holding the note's day; a date typed, or picked in the date
// picker, and Enter move the note to that day with its time, its text and its card as they were, and a toast
// names the day. A text that is not a date is refused and the row stays open; the note's own day changes
// nothing; Esc puts the row back. The page's clock is set (window.kanbanDays.setClock), so the note is
// written on Wed 21 Oct 2026 at 12:00 whatever the day of the run.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(`#notes-palette ${sel}`)})`;
const clockAt = (y, m, d, h, min) => `window.kanbanDays.setClock(()=>new Date(${y},${m - 1},${d},${h},${min},10))`;
const NOTES = `state.logbook.notes`;
const on = (text, day) => `${NOTES}.filter((n)=>n.note===${JSON.stringify(text)}).map((n)=>[n.target,n.day,n.at].join('|')).join()===${JSON.stringify(`7|${day}|12:00`)}`;
const ROW = (text) => `[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text')&&r.querySelector('.np-note-text').textContent===${JSON.stringify(text)})`;
const TOAST = `document.getElementById('toast').textContent`;
const MENU = `document.querySelector('.np-menu')`;
const DAY = q('.np-day-input');
const PICKER_UP = `(()=>{const p=document.querySelector('.date-picker-pop');return !!p&&!p.hidden})()`;

module.exports = {
  name: 'notes-day',
  board: 'notes',
  timeoutMs: 80000,
  async run(page) {
    const { ev, open, waitFor, key, check } = page;
    const setDay = (text) => ev(`(()=>{const i=${DAY};i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    const focusRow = (text) => ev(`(()=>{const r=${ROW(text)};if(!r)return false;r.focus();return document.activeElement===r})()`);

    await open('/?view=board');
    check('notes-day: the board is drawn with its logbook', await waitFor(`document.querySelectorAll('#board .card-el').length>20&&state.logbook&&state.logbook.notes.length>0`, 10000));
    await ev(clockAt(2026, 10, 21, 12, 0));
    await ev(`openNotes({})`);
    await waitFor(PAL_UP, 3000);
    await ev(`(()=>{const i=${q('.np-input')};i.value='#7 wrong day';i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    await key('Enter');
    check('notes-day: a note is written on card 7 on the 21st at 12:00', await waitFor(on('wrong day', '2026-10-21'), 5000));

    // --- y opens the Day row ------------------------------------------------------------------------------
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('notes-day: card 7\'s notes list it', await waitFor(`!!${ROW('wrong day')}`, 4000) && await focusRow('wrong day'));
    await key('y');
    check('notes-day: y on the row opens one field with the note\'s day, and the focus is in it', await waitFor(`!!${DAY}`, 2500) && await ev(`${DAY}.value==='2026-10-21'&&document.activeElement===${DAY}`), await ev(`${DAY}&&${DAY}.value`));
    check('notes-day: the row has the date picker\'s button, Move and Cancel, and no edit box', await ev(`!!${q('.np-day .date-pick-btn')}&&[...document.querySelectorAll('#notes-palette .np-day button')].map((b)=>b.textContent).filter((t)=>t!=='📅').join()==='Move,Cancel'&&!${q('.np-edit-text')}`));

    // --- what is not a date is refused --------------------------------------------------------------------
    await setDay('2026-02-30');
    await key('Enter');
    check('notes-day: a text that is not a date is said, the row stays open and the note stays', await waitFor(`/2026-02-30 is not a date/.test(${TOAST})`, 3000) && await ev(`!!${DAY}`) && await ev(on('wrong day', '2026-10-21')), await ev(TOAST));

    // --- a day picked in the date picker, then Enter ------------------------------------------------------
    await setDay('2026-10-21');
    await ev(`${q('.np-day .date-pick-btn')}.click()`);
    const pickable = await waitFor(`!!document.querySelector('.date-picker-pop .dp-day[data-day="2026-10-14"]')`, 3000);
    if (pickable) await ev(`document.querySelector('.date-picker-pop .dp-day[data-day="2026-10-14"]').click()`);
    check('notes-day: a day picked in the date picker fills the field', pickable && await waitFor(`${DAY}.value==='2026-10-14'`, 3000), await ev(`${DAY}&&${DAY}.value`));
    await ev(`${DAY}.focus()`);
    await key('Enter');
    check('notes-day: Enter moves the note to the 14th, with its time and its card as they were', await waitFor(on('wrong day', '2026-10-14'), 5000), await ev(`${NOTES}.filter((n)=>n.note==='wrong day').map((n)=>[n.target,n.day,n.at].join('|')).join()`));
    check('notes-day: a toast names the day it went to', await waitFor(`/Moved to 2026-10-14\\./.test(${TOAST})`, 3000), await ev(TOAST));
    check('notes-day: the row is closed, the palette is up and the date picker is gone', await waitFor(`!${DAY}`, 3000) && await ev(PAL_UP) && !(await ev(PICKER_UP)));

    // --- Day… in the row's menu ---------------------------------------------------------------------------
    check('notes-day: the note is still in card 7\'s list', await waitFor(`!!${ROW('wrong day')}`, 4000) && await focusRow('wrong day'));
    await key('ContextMenu');
    check('notes-day: the row\'s menu holds Edit, Assign, Day and Delete', await waitFor(`!!${MENU}`, 2000) && await ev(`[...document.querySelectorAll('.np-menu button')].map((b)=>b.textContent).join()==='Edit,Assign…,Day…,Delete'`), await ev(`[...document.querySelectorAll('.np-menu button')].map((b)=>b.textContent).join()`));
    await ev(`document.querySelector('.np-menu button[data-act="day"]').click()`);
    check('notes-day: Day in the menu opens the same row, on the day the note has now', await waitFor(`!${MENU}&&!!${DAY}`, 2500) && await ev(`${DAY}.value==='2026-10-14'`));

    // --- the note's own day changes nothing; Esc puts the row back ----------------------------------------
    await ev(`${q('.np-day .date-pick-btn')}.click()`);
    const up = await waitFor(PICKER_UP, 3000);
    await ev(`${DAY}.focus()`);
    await key('Enter');
    check('notes-day: Enter on the note\'s own day closes the row and the open date picker, and moves nothing', up && await waitFor(`!${DAY}`, 2500) && !(await ev(PICKER_UP)) && await ev(on('wrong day', '2026-10-14')));
    await focusRow('wrong day');
    await key('y');
    await waitFor(`!!${DAY}`, 2500);
    await setDay('2026-10-01');
    await key('Escape');
    check('notes-day: Esc puts the row back, leaves the palette up and moves nothing', await waitFor(`!${DAY}`, 2500) && await ev(PAL_UP) && await ev(on('wrong day', '2026-10-14')));
  },
};
