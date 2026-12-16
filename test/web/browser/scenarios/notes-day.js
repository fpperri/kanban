'use strict';
// A note written on the wrong day is moved to the right one from its row, on the notes board. y on a row, or
// Day… in its menu, opens a row with one field holding the note's day; a date typed, or picked in the date
// picker, and Enter move the note to that day with its time, its text and its card as they were, and a toast
// names the day. A text that is not a date is refused and the row stays open; the note's own day changes
// nothing; Esc puts the row back. The edit box (e) holds the day too, in one strip with the time, the duration,
// Save and Cancel above a text as wide as the row, in the wide dock and at 340 px. The page's clock is set (window.kanbanDays.setClock), so the note is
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
    const { ev, open, waitFor, key, check, shot } = page;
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
    check('notes-day: the row\'s menu holds Edit, Assign, Day, Clone note and Delete', await waitFor(`!!${MENU}`, 2000) && await ev(`[...document.querySelectorAll('.np-menu button')].map((b)=>b.textContent).join()==='Edit,Assign…,Day…,Clone note,Delete'`), await ev(`[...document.querySelectorAll('.np-menu button')].map((b)=>b.textContent).join()`));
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

    // --- the edit box: one strip above the text, which has the row's width ----------------------------------
    // The row's own geometry: the text as wide as the row, the strip above it and on one line, the picker's
    // button shown or not, and how wide Save is drawn.
    const GEO = `(()=>{const el=(s)=>document.querySelector('#notes-palette '+s);const r=(s)=>el(s).getBoundingClientRect();const row=r('.np-note.editing'),strip=r('.np-edit-strip'),text=r('.np-edit-text'),day=r('.np-edit-day'),save=r('.np-edit-save'),cancel=r('.np-edit-cancel');return{full:row.width-text.width<=12,above:strip.bottom<=text.top+1,line:Math.abs(day.top-cancel.top)<8&&cancel.right<=row.right+1,pick:getComputedStyle(el('.np-edit-strip .np-date-btn')).display!=='none',save:Math.round(save.width),list:Math.round(r('.np-notes').width)}})()`;
    await focusRow('wrong day');
    await key('e');
    check('notes-day: e opens the edit box with the note\'s day in its day field', await waitFor(`!!${q('.np-edit-box')}`, 2500) && await ev(`${q('.np-edit-day')}.value==='2026-10-14'&&document.activeElement===${q('.np-edit-text')}`));
    let g = await ev(GEO);
    await shot('edit-box-wide');
    check('notes-day: in the wide dock the fields, Save and Cancel are one strip above the text, the text has the row\'s width and the picker\'s button shows', g.full && g.above && g.line && g.pick && g.save > 40, JSON.stringify(g));
    await ev(`document.documentElement.style.setProperty('--np-dock-w','340px')`);
    await waitFor(`${PAL}.getBoundingClientRect().width<=341`, 3000);
    g = await ev(GEO);
    await shot('edit-box-340');
    check('notes-day: at 340 px the strip is still one line above a full-width text, the picker\'s button is gone and Save and Cancel are drawn small', g.full && g.above && g.line && !g.pick && g.save < 40 && await ev(`${q('.np-edit-save')}.textContent==='Save'&&${q('.np-edit-cancel')}.textContent==='Cancel'`), JSON.stringify(g));
    await ev(`${q('.np-edit-day')}.click()`);
    const opened = await waitFor(PICKER_UP, 3000);
    if (opened) await ev(`document.querySelector('.date-picker-pop .dp-day[data-day="2026-10-13"]').click()`);
    check('notes-day: there a click in the day field opens the date picker, and a day picked fills the field', opened && await waitFor(`${q('.np-edit-day')}.value==='2026-10-13'`, 3000));
    await ev(`(()=>{const f=${q('.np-edit-time')};f.value='09:45';f.dispatchEvent(new Event('input',{bubbles:true}));${q('.np-edit-text')}.focus();return true})()`);
    await key('Enter');
    const MOVED = `${NOTES}.filter((n)=>n.note==='wrong day').map((n)=>[n.target,n.day,n.at].join('|')).join()`;
    check('notes-day: Enter saves the day and the time together', await waitFor(`${MOVED}==='7|2026-10-13|09:45'`, 5000) && await waitFor(`/Moved to 2026-10-13\\./.test(${TOAST})`, 3000), await ev(MOVED));
    check('notes-day: the box is closed and the date picker is gone', await waitFor(`!${q('.np-edit-box')}`, 3000) && !(await ev(PICKER_UP)));
    await ev(`document.documentElement.style.removeProperty('--np-dock-w')`);
  },
};
