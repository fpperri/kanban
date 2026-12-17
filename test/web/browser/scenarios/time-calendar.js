'use strict';
// The Time view's Calendar part, on the time board (time tracking on, work time on, fill open ended, a logbook of
// made-up notes), at the desk and on a 390 px phone. The page's today is set to Thu 15 Oct 2026 at 10:30, so the
// scenario does not depend on the clock; the view opens on the iteration that holds today (12 to 23 Oct), and the
// Calendar on its first page, Mon 12 to Sun 18 Oct. With no work-time.yaml the hours are 09:00 to 12:00 and 13:00
// to 17:00, Monday to Friday.
//
// Every gesture is a real input event (Input.dispatchMouseEvent, Input.dispatchKeyEvent, Input.dispatchTouchEvent).
// The Calendar draws up to seven days, a note as a chip or a block in its card's colour (overlapping ones side by
// side), the filled time behind it tied to its note, and the day's work time as red lines. A drag of a note's edge
// sets its duration and a drag of the far edge of a filled span makes that time logged, each with an Undo; a red
// line dragged, moved by the arrow keys, or put back by Undo changes that day only (its usual line stays as a
// dashed one, the day says changed); the two lunch lines dragged together mean no lunch; "+ hours" gives a day with
// none the usual hours; Escape drops a drag; a drag survives the poll; a click on a note opens the notes palette, a
// click on a day's head goes to Audit. A note is written, moved, cloned and deleted here as on the regular Calendar: a
// click on an empty quarter or on filled time, a drag of the note, a right-click. On the phone one day shows, a finger
// drags a red line, a swipe on a note scrolls, and a finger held on a note moves it or opens its menu.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// state, localTodayStr, renderBoard, timeUi, tcUi, isDragging, autoRefreshTick, notesUi, iterationSaveChoice, noteQuarterMin,
// api, loadBoard, noteRef.

const { holdDown, moveHeld, liftUp, longPress } = require('../steps');

const TODAY = '2026-10-15';
const SHOWN = (id) => `(()=>{const e=document.getElementById('${id}');return !!e&&!e.classList.contains('hidden')})()`;
const READY = `${SHOWN('time-view')}&&document.querySelectorAll('#time-view .tc-col').length>0`;
const clockAt = `window.kanbanDays.setClock(()=>new Date(2026,9,15,10,30,10))`;
const cols = `document.querySelectorAll('#time-view .tc-col').length`;
const colDays = `[...document.querySelectorAll('#time-view .tc-col')].map((c)=>c.dataset.day).join()`;
const noteOf = (day, target) => `state.logbook.notes.find((n)=>n.day==='${day}'&&String(n.target)==='${target}')`;
const durationOf = (day, target) => `(${noteOf(day, target)}||{}).duration||null`;
const changedOf = (day) => `JSON.stringify((state.workTime.changed||{})['${day}']===undefined?null:state.workTime.changed['${day}'])`;
const lineAt = (day, i, end) => `[data-line="${day}:${i}:${end}"]`;
const lineMin = (day, i, end) => `(()=>{const e=document.querySelector('#time-view .tc-line${lineAt(day, i, end)}');return e?Number(e.getAttribute('aria-valuenow')):null})()`;
const toastText = `document.getElementById('toast').textContent`;

module.exports = {
  name: 'time-calendar',
  board: 'time',
  timeoutMs: 120000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, check, mouse, key, sleep, shot } = page;
    const clickOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'nearest',inline:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const setToday = async () => {
      await ev(`(()=>{localTodayStr=()=>${JSON.stringify(TODAY)};${clockAt};timeUi.range=null;renderBoard();return true})()`);
    };
    const boardReady = (ms = 10000) => waitFor(`document.querySelectorAll('#board .card-el').length>5`, ms);
    const toCalendar = async () => {
      await clickOn('#time-toggle-btn');
      await waitFor(`${SHOWN('time-view')}&&document.querySelectorAll('#time-view .tv-part').length>0`, 10000);
      await clickOn('#time-view .tv-part[data-part="calendar"]');
      return waitFor(READY, 10000);
    };
    // The grid scrolled so that `min` of the day is in the middle of what shows, and the middle of its column.
    // The page notes a scroll in the frame after it, so a scroll made by the scenario is waited out before anything else is read.
    const frames = () => ev(`new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))`);
    const pointAt = async (day, min, fx = 0.5) => {
      await ev(`(()=>{const s=document.querySelector('#time-view .tc-scroll');s.scrollTop=kanbanTimeCalendar.tcScale().yOf(${min})-(s.clientHeight-60)/2;return true})()`);
      await frames();
      return ev(`(()=>{const col=document.querySelector('#time-view .tc-col[data-day="${day}"]');const r=col.getBoundingClientRect();return {x:r.left+r.width*${fx},y:r.top+kanbanTimeCalendar.tcScale().yOf(${min})}})()`);
    };
    const centreOf = async (sel) => {
      await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});const s=document.querySelector('#time-view .tc-scroll');const r=e.getBoundingClientRect();const sr=s.getBoundingClientRect();s.scrollTop+=r.top-sr.top-(s.clientHeight-60)/2;return true})()`);
      await frames();
      return centre(sel);
    };
    const drag = async (from, to, { steps = 5, whileHeld = null, release = true } = {}) => {
      await mouse('mouseMoved', from.x, from.y, { button: 'none', clickCount: 0 });
      await mouse('mousePressed', from.x, from.y, { buttons: 1 });
      for (let i = 1; i <= steps; i++) {
        await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, { buttons: 1, clickCount: 0 });
      }
      if (whileHeld) await whileHeld();
      if (release) await mouse('mouseReleased', to.x, to.y, { buttons: 0 });
    };
    // A red line to take hold of: just outside its work time (above a start line, below an end line), as a hand does, and
    // where the line has to go to land on `min` of the day.
    const grabLine = async (day, i, end) => {
      const was = await ev(lineMin(day, i, end));
      const p = await pointAt(day, was);
      return { x: p.x, y: p.y + (end ? 5 : -5), was };
    };
    const lineTo = async (grab, min) => ev(`${grab.y}+kanbanTimeCalendar.tcScale().span(${grab.was},${min})`);

    // --- the part at the desk -------------------------------------------------------------------------------------
    await open('/?view=board');
    check('time-calendar: the Board draws', await boardReady());
    await setToday();
    check('time-calendar: the Calendar part opens', await toCalendar());
    check('time-calendar: seven days, Monday 12 to Sunday 18 Oct, on the first page', await ev(colDays) === '2026-10-12,2026-10-13,2026-10-14,2026-10-15,2026-10-16,2026-10-17,2026-10-18', await ev(colDays));
    check('time-calendar: the earlier page has no days before the range', await ev(`document.querySelector('#time-view .tc-prev').disabled`));
    check('time-calendar: the hint says a red line changes that day only', await ev(`/Drag a red line to change that day only\\. The hours that repeat every week are in Settings\\./.test(document.querySelector('#time-view .tc-hint').textContent)`));
    check('time-calendar: a day has four red lines, two ranges', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-14"] .tc-line').length`) === 4);
    check('time-calendar: a weekend day has none and offers + hours', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-17"] .tc-line').length`) === 0 && await ev(`!!document.querySelector('#time-view .tc-add[data-day="2026-10-17"]')`));
    check('time-calendar: no day is changed to start with', await ev(`document.querySelectorAll('#time-view .tc-changed').length`) === 0);

    // --- notes: chips, blocks, side by side, marks, untimed, outside work time ----------------------------------------
    check('time-calendar: Monday has its four notes as chips and blocks, the archived card 19\'s is outside the selection and not drawn', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-note').length`) === 4 && await ev(`!document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-note[data-note-file$="2026.10.12.0019.logbook.md"]')`));
    check('time-calendar: a day\'s head adds up the notes drawn only, as Summary does: Monday 7h15m, Saturday none (card 5 is outside the selection)', await ev(`document.querySelector('#time-view .tc-dayhead[data-day="2026-10-12"] .tc-sum .tv-hours').textContent`) === '7h15m' && await ev(`document.querySelector('#time-view .tc-dayhead[data-day="2026-10-17"] .tc-sum').textContent`) === '' && await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-17"] .tc-note').length`) === 0, await ev(`document.querySelector('#time-view .tc-dayhead[data-day="2026-10-12"] .tc-sum .tv-hours').textContent`));
    check('time-calendar: notes that overlap are side by side', await ev(`(()=>{const n=[...document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-note')].map((e)=>e.getBoundingClientRect());
      const over=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom&&b.top<a.bottom;
      for(let i=0;i<n.length;i++)for(let j=i+1;j<n.length;j++)if(over(n[i],n[j]))return false;return n.length===4})()`));
    check('time-calendar: a note wears its card\'s colour and name', await ev(`(()=>{const e=document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-note');return /^var\\(--hash-[a-h]\\)$/.test(e.style.getPropertyValue('--c'))&&/#\\d+ /.test(e.querySelector('.tc-name').textContent)})()`));
    check('time-calendar: the mark by a mark-only handle has no edges', await ev(`(()=>{const m=document.querySelectorAll('#time-view .tc-col[data-day="2026-10-13"] .tc-mark');return m.length===1&&m[0].querySelectorAll('.tc-handle').length===0})()`));
    check('time-calendar: a note with no time is in the day\'s head', await ev(`document.querySelectorAll('#time-view .tc-dayhead[data-day="2026-10-13"] .tc-untimed-note').length`) === 1);
    // every card, so that card 5's note on the Saturday is drawn
    await ev(`(()=>{iterationSaveChoice('');renderBoard();return true})()`);
    await waitFor(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-17"] .tc-note').length===1`, 6000);
    check('time-calendar: a note outside work time is outlined', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-13"] .tc-out').length>=1&&document.querySelectorAll('#time-view .tc-col[data-day="2026-10-17"] .tc-out').length===1`));
    await shot('calendar-desk');
    check('time-calendar: a day\'s head says how much of it was filled, and the bar shows it', await ev(`(()=>{const e=document.querySelector('#time-view .tc-dayhead[data-day="2026-10-12"] .tc-sum');return e.querySelector('.tv-filled').textContent+'|'+e.querySelectorAll('.tv-bar i').length})()`) === '5h30m filled|2');
    check('time-calendar: the total of the whole range is the Summary\'s', await ev(`(()=>{const days=tcUi.ctx.days;const t=kanbanTimeModel.timeSummary(days,tcUi.ctx.split).total;const w=document.querySelector('#time-view .tc-whole');return w.textContent.startsWith('Total, '+days.length+' days'+kanbanTimeModel.timeHours(t.logged+t.filled))})()`));
    check('time-calendar: a day says what it adds up to', await ev(`document.querySelector('#time-view .tc-dayhead[data-day="2026-10-14"] .tc-sum .tv-hours').textContent.length>0`));

    // --- filled time, tied to its note -------------------------------------------------------------------------------
    check('time-calendar: filled time is behind its note, dashed, and tied to it', await ev(`(()=>{const sp=document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-span');if(!sp.length)return false;
      const tie=sp[0].dataset.tie;return !!document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-note[data-tie="'+tie+'"]')&&getComputedStyle(sp[0]).borderTopStyle==='dashed'})()`));
    await ev(`(()=>{const sp=document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-span');sp.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));return true})()`);
    check('time-calendar: pointing at the filled time lights its note', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-tied').length>=2`));
    await ev(`(()=>{const sp=document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-span');sp.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}));return true})()`);

    // --- the edge of a note sets its duration -------------------------------------------------------------------------
    const planNote = `#time-view .tc-col[data-day="2026-10-12"] .tc-note[data-note-file$="2026.10.12.0003.logbook.md"]`;
    check('time-calendar: card 3\'s note on Monday is 1h30m', await ev(durationOf('2026-10-12', '3')) === '1h30m');
    const bottom = await centreOf(`${planNote} .tc-handle.bottom`);
    const to = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(planNote)});const r=e.getBoundingClientRect();return {x:${bottom.x},y:${bottom.y}+kanbanTimeCalendar.tcScale().span(0,30)}})()`);
    await drag(bottom, to);
    check('time-calendar: dragging the bottom edge down half an hour sets 2h', await waitFor(`${durationOf('2026-10-12', '3')}==='2h'`, 8000), await ev(durationOf('2026-10-12', '3')));
    check('time-calendar: the save says what it did and has an Undo', await waitFor(`/Note saved: Mon 12 Oct 09:00 to 11:00\\./.test(${toastText})&&!!document.querySelector('#toast .toast-undo')`, 4000), await ev(toastText));
    await clickOn('#toast .toast-undo');
    check('time-calendar: Undo puts the duration back', await waitFor(`${durationOf('2026-10-12', '3')}==='1h30m'`, 8000), await ev(durationOf('2026-10-12', '3')));
    await waitFor(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-note').length===4`, 4000);

    // --- the far edge of filled time makes it logged -----------------------------------------------------------------
    check('time-calendar: card 7\'s note on Monday has no duration', await ev(durationOf('2026-10-12', '7')) === null);
    check('time-calendar: the filled time of open-ended notes has a far edge to drag', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-span-handle.bottom').length`) >= 1);
    const tieOf7 = await ev(`document.querySelector('#time-view .tc-col[data-day="2026-10-12"] .tc-note[data-note-file$="2026.10.12.0007.logbook.md"]').dataset.tie`);
    const handle7 = `#time-view .tc-col[data-day="2026-10-12"] .tc-span[data-tie="${tieOf7}"] .tc-span-handle.bottom`;
    check('time-calendar: card 7\'s note has filled time with a far edge', await ev(`document.querySelectorAll(${JSON.stringify(handle7)}).length`) >= 1);
    const far = await centreOf(handle7);
    const eleven30 = await ev(`${far.y}+kanbanTimeCalendar.tcScale().span(12*60,11*60+30)`);
    await drag(far, { x: far.x, y: eleven30 }, { whileHeld: async () => {
      check('time-calendar: while it is held, the edge shows the time it would land on', await ev(`(document.querySelector('#time-view .tc-drag-label')||{textContent:''}).textContent`) === '11:30', await ev(`(document.querySelector('#time-view .tc-drag-label')||{textContent:''}).textContent`));
    } });
    check('time-calendar: dragging the far edge of filled time to 11:30 makes it a 1h duration on the note', await waitFor(`${durationOf('2026-10-12', '7')}==='1h'`, 8000), await ev(durationOf('2026-10-12', '7')));
    check('time-calendar: ... and it says so', await waitFor(`/Note saved: Mon 12 Oct 10:30 to 11:30\\./.test(${toastText})`, 4000), await ev(toastText));
    await clickOn('#toast .toast-undo');
    check('time-calendar: Undo makes it open ended again', await waitFor(`${durationOf('2026-10-12', '7')}===null`, 8000));
    // the filled time goes on after lunch: dragging its far edge logs the filled time up to there, and not the lunch hour
    await waitFor(`document.querySelectorAll(${JSON.stringify(handle7)}).length>=2`, 4000);
    await ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(handle7)})[1];const s=document.querySelector('#time-view .tc-scroll');const r=e.getBoundingClientRect();const sr=s.getBoundingClientRect();s.scrollTop+=r.top-sr.top-(s.clientHeight-60)/2;return true})()`);
    await frames();
    const afterLunch = await ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(handle7)})[1];const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    const half1 = await ev(`${afterLunch.y}-kanbanTimeCalendar.tcScale().span(13*60+30,14*60)`);
    await drag(afterLunch, { x: afterLunch.x, y: half1 });
    check('time-calendar: dragging the far edge of the filled time after lunch to 13:30 logs 2h, the lunch hour is not logged', await waitFor(`${durationOf('2026-10-12', '7')}==='2h'`, 8000), await ev(durationOf('2026-10-12', '7')));
    await clickOn('#toast .toast-undo');
    check('time-calendar: Undo makes it open ended again after lunch too', await waitFor(`${durationOf('2026-10-12', '7')}===null`, 8000));

    // --- a click on a note opens the notes palette ---------------------------------------------------------------
    await waitFor(`document.querySelectorAll('#time-view .tc-col[data-day="2026-10-14"] .tc-note').length>=3`, 4000);
    const schema = '#time-view .tc-col[data-day="2026-10-14"] .tc-note[data-note-file$="2026.10.14.0007.logbook.md"]';
    const aim = await centreOf(schema);
    await click(aim.x, aim.y + 4);
    check('time-calendar: a click on a note opens the notes palette on its card', await waitFor(`(()=>{const p=document.getElementById('notes-palette');return !!p&&!p.classList.contains('hidden')&&notesUi.sub&&String(notesUi.sub.id)==='7'})()`, 6000));
    check('time-calendar: with that note selected', await waitFor(`(()=>{const a=document.activeElement;return !!a&&document.getElementById('notes-palette').contains(a)&&/schema port/.test(a.textContent)})()`, 4000), await ev(`(document.activeElement||{}).className+' '+(document.activeElement||{textContent:''}).textContent.slice(0,60)`));
    await key('Escape');
    await waitFor(`document.getElementById('notes-palette').classList.contains('hidden')`, 4000);

    // --- a day's head goes to Audit ------------------------------------------------------------------------------
    await ev(`(()=>{window.kanbanTimeParts.register('audit',{label:'Audit',render:(el,ctx)=>{el.className+=' stub-audit';el.textContent='audit '+ctx.focusDay}});renderBoard();return true})()`);
    await waitFor(`!!document.querySelector('#time-view .tv-part[data-part="audit"]')`, 3000);
    await clickOn('#time-view .tc-day[data-day="2026-10-13"]');
    check('time-calendar: a click on a day\'s head goes to Audit with that day', await waitFor(`!!document.querySelector('#time-view .stub-audit')&&document.querySelector('#time-view .stub-audit').textContent==='audit 2026-10-13'`, 4000));
    await clickOn('#time-view .tv-part[data-part="calendar"]');
    await waitFor(READY, 4000);
    check('time-calendar: the Calendar part comes back on the page that holds the day it was sent to', await ev(colDays) === '2026-10-12,2026-10-13,2026-10-14,2026-10-15,2026-10-16,2026-10-17,2026-10-18');

    // --- a red line dragged changes that day only -----------------------------------------------------------------
    const D = '2026-10-14';
    check('time-calendar: Wednesday ends at 17:00', await ev(lineMin(D, 1, 1)) === 17 * 60);
    const end = await grabLine(D, 1, 1);
    await drag(end, { x: end.x, y: await lineTo(end, 16 * 60) }, { whileHeld: async () => {
      check('time-calendar: while it is dragged the line is on the move and the page holds off its poll', await ev(`isDragging===true&&document.querySelector('#time-view .tc-line.drag')!==null&&${lineMin(D, 1, 1)}===16*60`), await ev(lineMin(D, 1, 1)));
    } });
    check('time-calendar: dropped at 16:00, only that day is changed', await waitFor(`${changedOf(D)}==='[[540,720],[780,960]]'`, 8000), await ev(changedOf(D)));
    check('time-calendar: the other days are not', await ev(changedOf('2026-10-13')) === 'null' && await ev(changedOf('2026-10-15')) === 'null');
    check('time-calendar: it says which day and that it is this day only', await waitFor(`/Wed 14 Oct: 09:00 to 12:00, 13:00 to 16:00\\. This day only\\./.test(${toastText})`, 4000), await ev(toastText));
    check('time-calendar: the day says changed, with Undo', await waitFor(`!!document.querySelector('#time-view .tc-dayhead[data-day="${D}"] .tc-tag')&&!!document.querySelector('#time-view .tc-dayhead[data-day="${D}"] .tc-undo')`, 4000));
    check('time-calendar: the moved line is marked, the usual 17:00 stays as a dashed line with its label', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="${D}"] .tc-line.moved').length===1&&[...document.querySelectorAll('#time-view .tc-col[data-day="${D}"] .tc-ghost')].map((g)=>g.textContent).join()==='usual 17:00'`));
    await shot('changed-day');
    await clickOn(`#time-view .tc-dayhead[data-day="${D}"] .tc-undo`);
    check('time-calendar: Undo on the day puts its usual hours back', await waitFor(`${changedOf(D)}==='null'&&document.querySelectorAll('#time-view .tc-dayhead[data-day="${D}"] .tc-tag').length===0`, 8000), await ev(changedOf(D)));
    check('time-calendar: ... and says so', await waitFor(`/Wed 14 Oct is back to its usual hours: 09:00 to 12:00, 13:00 to 17:00\\./.test(${toastText})`, 4000), await ev(toastText));

    // --- Escape drops a drag ------------------------------------------------------------------------------------------
    const E = '2026-10-16';
    const eStart = await grabLine(E, 1, 1);
    const eTo = { x: eStart.x, y: await lineTo(eStart, 15 * 60) };
    await drag(eStart, eTo, { release: false, whileHeld: async () => {
      check('time-calendar: a held line follows the pointer', await ev(lineMin(E, 1, 1)) === 15 * 60, await ev(lineMin(E, 1, 1)));
      await key('Escape');
    } });
    check('time-calendar: Escape drops the drag: the line is back and nothing is held', await waitFor(`${lineMin(E, 1, 1)}===17*60&&isDragging===false`, 4000), await ev(lineMin(E, 1, 1)));
    await mouse('mouseReleased', eTo.x, eTo.y, { buttons: 0 });
    await sleep(300);
    check('time-calendar: ... and nothing was saved', await ev(changedOf(E)) === 'null');

    // --- Escape drops the drag of a note's edge too -------------------------------------------------------------------
    const heldNote = '#time-view .tc-col[data-day="2026-10-14"] .tc-note[data-note-file$="2026.10.14.0007.logbook.md"] .tc-handle.bottom';
    const hold = await centreOf(heldNote);
    await drag(hold, { x: hold.x, y: hold.y + 48 }, { release: false, whileHeld: async () => {
      check('time-calendar: a held edge shows where it would land', await ev(`!!document.querySelector('#time-view .tc-drag-label')`));
      await key('Escape');
    } });
    check('time-calendar: Escape puts the note\'s edge back', await waitFor(`isDragging===false&&!document.querySelector('#time-view .tc-drag-label')&&${durationOf('2026-10-14', '7')}==='2h'`, 4000));
    await mouse('mouseReleased', hold.x, hold.y + 48, { buttons: 0 });
    await sleep(300);
    check('time-calendar: ... and the note was not saved', await ev(durationOf('2026-10-14', '7')) === '2h' && await ev(`document.querySelector('#toast').classList.contains('hidden')||!/Note saved/.test(${toastText})`));

    // --- a note with no time of day opens the palette from the day's head ----------------------------------------------
    await clickOn('#time-view .tc-dayhead[data-day="2026-10-13"] .tc-untimed-note');
    check('time-calendar: a click on the note with no time opens the palette on its card', await waitFor(`(()=>{const p=document.getElementById('notes-palette');return !!p&&!p.classList.contains('hidden')&&notesUi.sub&&String(notesUi.sub.id)==='3'})()`, 6000));
    await key('Escape');
    await waitFor(`document.getElementById('notes-palette').classList.contains('hidden')`, 4000);

    // --- a drag survives the poll -------------------------------------------------------------------------------------
    const P = '2026-10-15';
    const pStart = await grabLine(P, 1, 0);
    const pTo = { x: pStart.x, y: await lineTo(pStart, 13 * 60 + 30) };
    await drag(pStart, pTo, { release: false, whileHeld: async () => {
      await ev(`(()=>{document.querySelector('#time-view .tc-line.drag').__kept=true;return true})()`);
      await ev('autoRefreshTick().then(()=>true)');
      await sleep(400);
      check('time-calendar: a poll tick in the middle of a drag leaves it where it is', await ev(`!!document.querySelector('#time-view .tc-line.drag')&&document.querySelector('#time-view .tc-line.drag').__kept===true&&tcUi.drag!==null&&isDragging===true`));
    } });
    await mouse('mouseReleased', pTo.x, pTo.y, { buttons: 0 });
    check('time-calendar: the drag then drops where it was left: 13:00 to 13:30, a day changed', await waitFor(`${changedOf(P)}==='[[540,720],[810,1020]]'`, 8000), await ev(changedOf(P)));
    await clickOn(`#time-view .tc-dayhead[data-day="${P}"] .tc-undo`);
    await waitFor(`${changedOf(P)}==='null'`, 8000);

    // --- the keys --------------------------------------------------------------------------------------------------------
    await ev(`document.querySelector('#time-view .tc-line${lineAt(P, 0, 0)}').focus()`);
    await key('ArrowDown');
    await key('ArrowDown');
    check('time-calendar: two presses of the down arrow on a focused line move it half an hour and save', await waitFor(`${changedOf(P)}==='[[570,720],[780,1020]]'`, 10000), await ev(changedOf(P)));
    check('time-calendar: and the line keeps the focus after the draw', await waitFor(`document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.line==='${P}:0:0'`, 4000), await ev(`(document.activeElement.dataset||{}).line`));
    await key('ArrowUp');
    await key('ArrowUp');
    check('time-calendar: the up arrow takes it back, which is no change at all', await waitFor(`${changedOf(P)}==='null'`, 10000), await ev(changedOf(P)));

    // --- the lunch lines dragged together mean no lunch --------------------------------------------------------------
    const L = '2026-10-16';
    const lunch = await grabLine(L, 0, 1);
    await drag(lunch, { x: lunch.x, y: await lineTo(lunch, 13 * 60) });
    check('time-calendar: the two lunch lines dragged together mean no lunch', await waitFor(`${changedOf(L)}==='[[540,1020]]'`, 8000), await ev(changedOf(L)));
    check('time-calendar: the day then has two red lines', await waitFor(`document.querySelectorAll('#time-view .tc-col[data-day="${L}"] .tc-line').length===2`, 4000));
    await clickOn(`#time-view .tc-dayhead[data-day="${L}"] .tc-undo`);
    await waitFor(`${changedOf(L)}==='null'`, 8000);

    // --- a note is written, moved, cloned and deleted here as on the regular Calendar ---------------------------------
    const W = '2026-10-16';
    const PAL = `document.querySelector('#notes-palette')`;
    const palUp = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
    const madeAll = `state.logbook.notes.filter((n)=>n.note==='made in the Time view')`;
    const madeNow = `${madeAll}.map((n)=>n.day.slice(8)+' '+n.at).sort().join()`;
    const madeEl = (n = 0) => `(()=>{const m=${madeAll}[${n}];return m?document.querySelector('#time-view .tc-col[data-day="'+m.day+'"] .tc-note[data-note-file="'+CSS.escape(m.file)+'"][data-note-index="'+m.index+'"]'):null})()`;
    const hover = `document.querySelector('#time-view .cal-quarter-hover')`;
    const empty = await pointAt(W, 10 * 60 + 20);
    await mouse('mouseMoved', empty.x, empty.y, { button: 'none', clickCount: 0 });
    check('time-calendar: the quarter hour under the pointer is outlined on an empty place', await waitFor(`!!${hover}&&${hover}.style.top===kanbanTimeCalendar.tcScale().yOf(615)+'px'&&getComputedStyle(${hover}).boxShadow.includes('inset')`, 3000));
    await click(empty.x, empty.y);
    check('time-calendar: a click there opens the palette on that day and quarter hour', await waitFor(`${palUp}&&${PAL}.querySelector('.np-time').value==='10:15'`, 4000), await ev(`(${PAL}.querySelector('.np-time')||{}).value`));
    await ev(`(()=>{const i=${PAL}.querySelector('.np-input');i.value='made in the Time view';i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    await key('Enter');
    check('time-calendar: the note written there is drawn there', await waitFor(`${madeNow}==='16 10:15'&&!!${madeEl()}`, 8000), await ev(madeNow));
    await key('Escape');
    await waitFor(`!(${palUp})`, 4000);

    const filled = await ev(`(()=>{const e=document.querySelectorAll('#time-view .tc-col[data-day="2026-10-12"] .tc-span')[0];return e?noteQuarterMin(kanbanTimeCalendar.tcScale().minOf(parseFloat(e.style.top)+parseFloat(e.style.height)/2))+7:null})()`);
    const onFill = await pointAt('2026-10-12', filled);
    await mouse('mouseMoved', onFill.x, onFill.y, { button: 'none', clickCount: 0 });
    check('time-calendar: over filled time the outline has no ground, so the words keep theirs', await waitFor(`!!${hover}&&getComputedStyle(${hover}).backgroundColor==='rgba(0, 0, 0, 0)'`, 3000));
    check('time-calendar: over filled time the outline marks its quarter hour across the whole column', await ev(`(()=>{const q=${hover},c=q.closest('.tc-col'),a=q.getBoundingClientRect(),b=c.getBoundingClientRect();return Math.abs(a.top-b.top-kanbanTimeCalendar.tcScale().yOf(noteQuarterMin(${filled})))<1&&Math.abs(a.left-b.left-c.clientLeft)<1&&Math.abs(a.right-b.right)<1})()`), await ev(`(()=>{const q=${hover},a=q.getBoundingClientRect(),b=q.closest('.tc-col').getBoundingClientRect();return JSON.stringify([a.top-b.top,a.left-b.left,a.right-b.right])})()`));
    const onLabel = await ev(`(()=>{const l=[...document.querySelectorAll('#time-view .tc-span-label')].find((e)=>{const r=e.getBoundingClientRect();return r.top>0&&r.bottom<innerHeight&&document.elementFromPoint(r.left+r.width/2,r.bottom-4)===e});if(!l)return null;const r=l.getBoundingClientRect();return {x:r.left+r.width/2,y:r.bottom-4,fits:r.width<l.parentElement.clientWidth}})()`);
    check('time-calendar: a fill\'s label is only as wide as its words', !!onLabel && onLabel.fits, JSON.stringify(onLabel));
    if (onLabel) {
      await mouse('mouseMoved', onLabel.x, onLabel.y, { button: 'none', clickCount: 0 });
      check('time-calendar: the outline passes behind a fill\'s label', await waitFor(`(()=>{const q=${hover};if(!q||!q.parentElement.matches('.tc-span'))return false;q.style.pointerEvents='auto';const top=document.elementFromPoint(${onLabel.x},${onLabel.y});q.style.pointerEvents='';return !!top&&top.matches('.tc-span-label')})()`, 3000));
    }
    await mouse('mouseMoved', onFill.x, onFill.y, { button: 'none', clickCount: 0 });
    await click(onFill.x, onFill.y);
    check('time-calendar: a click on filled time opens the palette at that quarter hour too', await waitFor(`${palUp}&&${PAL}.querySelector('.np-time').value===kanbanDurations.hhmm(noteQuarterMin(${filled}))`, 4000), await ev(`(${PAL}.querySelector('.np-time')||{}).value`));
    await key('Escape');
    await waitFor(`!(${palUp})`, 4000);

    const grabNote = async (n = 0) => { await pointAt(W, 11 * 60); return ev(`(()=>{const r=${madeEl(n)}.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`); };
    const colShift = await ev(`(()=>{const x=(d)=>document.querySelector('#time-view .tc-col[data-day="'+d+'"]').getBoundingClientRect().left;return x('2026-10-15')-x('${W}')})()`);
    const hour = await ev(`kanbanTimeCalendar.tcScale().span(600,660)`);
    let at = await grabNote();
    await drag(at, { x: at.x, y: at.y + hour }, { whileHeld: async () => {
      check('time-calendar: a held note says the time it would land on', await ev(`(document.querySelector('#time-view .tc-drag-label')||{textContent:''}).textContent`) === '11:15');
    } });
    check('time-calendar: a note dragged by its middle moves to that time', await waitFor(`${madeNow}==='16 11:15'`, 8000), await ev(madeNow));
    check('time-calendar: ... and the palette stays shut, for a drag is no click', await ev(`!(${palUp})`));
    await waitFor(`!!${madeEl()}&&!isDragging`, 4000);
    at = await grabNote();
    await drag(at, { x: at.x + colShift, y: at.y }, { whileHeld: async () => {
      check('time-calendar: over another day the held note is drawn in that day', await ev(`(()=>{const r=${madeEl()}.getBoundingClientRect();const c=document.querySelector('#time-view .tc-col[data-day="2026-10-15"]').getBoundingClientRect();return r.left>=c.left&&r.right<=c.right+1&&getComputedStyle(document.querySelector('#time-view .tc-col[data-day="${W}"]')).overflow==='visible'})()`));
    } });
    check('time-calendar: dropped on another day it is that day\'s', await waitFor(`${madeNow}==='15 11:15'`, 8000), await ev(madeNow));
    check('time-calendar: the save names the new day', await waitFor(`/Note saved: Thu 15 Oct 11:15\\./.test(${toastText})`, 4000), await ev(toastText));
    await clickOn('#toast .toast-undo');
    check('time-calendar: Undo takes it back to its day', await waitFor(`${madeNow}==='16 11:15'&&!!${madeEl()}`, 8000), await ev(madeNow));
    at = await grabNote();
    await drag(at, { x: at.x + colShift, y: at.y + hour }, { release: false, whileHeld: () => key('Escape') });
    check('time-calendar: Escape puts a held note back', await waitFor(`isDragging===false&&!document.querySelector('#time-view .tc-moving')&&${madeEl()}.style.transform===''`, 4000));
    await mouse('mouseReleased', at.x + colShift, at.y + hour, { buttons: 0 });
    await sleep(300);
    check('time-calendar: ... and nothing is saved', await ev(madeNow) === '16 11:15', await ev(madeNow));

    // A note over a red line is the one the pointer takes; the line is taken by the grip at its right end.
    const putNote = (time) => ev(`(async()=>{await api('PATCH','/api/notes',{ref:noteRef(${madeAll}[0]),at:'${time}'});await loadBoard();return true})()`);
    await putNote('11:52');
    const covered = `#time-view .tc-line${lineAt(W, 0, 1)}.covered`;
    check('time-calendar: the end line with a note over it has a grip', await waitFor(`${madeNow}==='16 11:52'&&!!document.querySelector(${JSON.stringify(covered)}+' .tc-line-grip')`, 8000), await ev(madeNow));
    at = await grabNote();
    await drag(at, { x: at.x, y: at.y + hour });
    check('time-calendar: the note over the line moves', await waitFor(`${madeNow}!=='16 11:52'`, 8000), await ev(madeNow));
    check('time-calendar: ... and the day\'s work time does not', await ev(changedOf(W)) === 'null', await ev(changedOf(W)));
    await putNote('11:52');
    await waitFor(`!!document.querySelector(${JSON.stringify(covered)})`, 8000);
    const grip = await centreOf(`${covered} .tc-line-grip`);
    await drag(grip, { x: grip.x, y: grip.y - hour });
    check('time-calendar: the grip drags the line', await waitFor(`${changedOf(W)}==='[[540,660],[780,1020]]'`, 8000), await ev(changedOf(W)));
    await clickOn(`#time-view .tc-dayhead[data-day="${W}"] .tc-undo`);
    await waitFor(`${changedOf(W)}==='null'`, 8000);
    await putNote('11:15');
    await waitFor(`${madeNow}==='16 11:15'&&!!${madeEl()}`, 8000);

    const menu = async (act) => {
      const m = await grabNote();
      await mouse('mousePressed', m.x, m.y, { button: 'right', buttons: 2 });
      await mouse('mouseReleased', m.x, m.y, { button: 'right' });
      const up = await waitFor(`!!document.querySelector('.np-menu')`, 4000);
      if (up && act) await ev(`document.querySelector('.np-menu button[data-act="${act}"]').click()`);
      return up;
    };
    check('time-calendar: a right-click on a note opens its menu', await menu(null) && await ev(`[...document.querySelectorAll('.np-menu button')].map((b)=>b.dataset.act).join()`) === 'edit,assign,day,clone,remove');
    await ev(`document.querySelector('.np-menu button[data-act="clone"]').click()`);
    check('time-calendar: Clone note makes a second one', await waitFor(`${madeAll}.length===2`, 8000), await ev(madeNow));
    await key('Escape');
    await waitFor(`!(${palUp})`, 4000);
    await menu('edit');
    check('time-calendar: Edit opens the note\'s edit row', await waitFor(`!!${PAL}.querySelector('.np-edit-text')&&${PAL}.querySelector('.np-edit-text').value==='made in the Time view'`, 4000));
    await key('Escape');
    await key('Escape');
    await waitFor(`!(${palUp})`, 4000);
    for (const left of [1, 0]) {
      await menu('remove');
      await ev(`document.querySelector('.np-menu button[data-act="remove"]').click()`);
      check(`time-calendar: Delete, pressed twice, removes a note: ${left} left`, await waitFor(`${madeAll}.length===${left}`, 8000), await ev(madeNow));
      await key('Escape');
      await waitFor(`!(${palUp})`, 4000);
    }

    // --- + hours on a day with none ----------------------------------------------------------------------------------
    const S = '2026-10-17';
    await clickOn(`#time-view .tc-add[data-day="${S}"]`);
    check('time-calendar: + hours gives a day with none the usual hours', await waitFor(`${changedOf(S)}==='[[540,720],[780,1020]]'`, 8000), await ev(changedOf(S)));
    check('time-calendar: ... says so, and the day has its lines and its change', await waitFor(`/Sat 17 Oct has your usual hours\\. This day only\\./.test(${toastText})&&document.querySelectorAll('#time-view .tc-col[data-day="${S}"] .tc-line').length===4&&!!document.querySelector('#time-view .tc-dayhead[data-day="${S}"] .tc-tag')`, 4000), await ev(toastText));
    check('time-calendar: the note outside work time is inside it now', await ev(`document.querySelectorAll('#time-view .tc-col[data-day="${S}"] .tc-out').length`) === 0);
    await clickOn(`#time-view .tc-dayhead[data-day="${S}"] .tc-undo`);
    check('time-calendar: Undo takes the hours away again', await waitFor(`${changedOf(S)}==='null'&&!!document.querySelector('#time-view .tc-add[data-day="${S}"]')`, 8000), await ev(changedOf(S)));

    // --- the step of the page ------------------------------------------------------------------------------------------
    await clickOn('#time-view .tc-next');
    check('time-calendar: the next page holds the rest of the range', await waitFor(`${colDays}==='2026-10-19,2026-10-20,2026-10-21,2026-10-22,2026-10-23'`, 4000), await ev(colDays));
    check('time-calendar: and the next of it is none', await ev(`document.querySelector('#time-view .tc-next').disabled`));
    await clickOn('#time-view .tc-prev');
    check('time-calendar: previous goes back', await waitFor(`${colDays}.startsWith('2026-10-12')`, 4000));

    // --- the regular Calendar is as it was ------------------------------------------------------------------------------
    await ev(`localStorage.setItem('kanban.time.view.mode','calendar')`);
    await open('/', 'time');
    check('time-calendar: the regular Calendar draws as it did', await waitFor(`${SHOWN('calendar-view')}&&document.querySelectorAll('#calendar-view .cal-day').length>=7&&document.querySelectorAll('#calendar-view .tc-col').length===0`, 10000));

    // --- the phone --------------------------------------------------------------------------------------------------------
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await ev(`localStorage.setItem('kanban.time.view.mode','time')`);
    await open('/', 'time');
    await waitFor(`${SHOWN('time-view')}`, 10000);
    await setToday();
    await waitFor(`document.querySelectorAll('#time-view .tv-part').length>0`, 10000);
    await ev(`(()=>{window.kanbanTimeParts.register('audit',{label:'Audit',render:(el)=>{el.textContent='audit'}});return true})()`);
    await ev(`document.querySelector('#time-view .tv-part[data-part="calendar"]').click()`);
    await shot('calendar-phone');
    check('time-calendar: on the phone one day shows, the one with today', await waitFor(`${cols}===1&&${colDays}==='${TODAY}'`, 8000), await ev(colDays));
    check('time-calendar: the page does not scroll sideways', await ev(`document.documentElement.scrollWidth<=window.innerWidth+1`));
    await clickOn('#time-view .tc-next');
    check('time-calendar: the next step is the next day', await waitFor(`${colDays}==='2026-10-16'`, 4000), await ev(colDays));
    await clickOn('#time-view .tc-prev');
    await waitFor(`${colDays}==='${TODAY}'`, 4000);
    // A font that wraps the range's title pushes the grid down, so it is scrolled clear of the bottom bar before the finger goes down.
    await ev(`(()=>{document.querySelector('#time-view .tc-scroll').scrollIntoView({block:'end'});return true})()`);
    await frames();
    const finger = await grabLine(TODAY, 1, 1);
    check('time-calendar: a red line is a big enough thing to hit with a finger', await ev(`document.querySelector('#time-view .tc-line${lineAt(TODAY, 1, 1)}').getBoundingClientRect().height>=28`));
    await holdDown(page, finger.x, finger.y);
    const fingerTo = await lineTo(finger, 16 * 60);
    for (let i = 1; i <= 4; i++) await moveHeld(page, finger.x, finger.y + ((fingerTo - finger.y) * i) / 4);
    check('time-calendar: a finger drags the line', await waitFor(`${lineMin(TODAY, 1, 1)}===16*60`, 4000), await ev(lineMin(TODAY, 1, 1)));
    await liftUp(page);
    check('time-calendar: and lifted, the day is changed', await waitFor(`${changedOf(TODAY)}==='[[540,720],[780,960]]'`, 8000), await ev(changedOf(TODAY)));

    // A swipe that starts on a note scrolls; a finger held on it takes the note, or opens its menu when lifted in place.
    const held = `[...document.querySelectorAll('#time-view .tc-col .tc-note')].find((e)=>e.getBoundingClientRect().height>=40)||document.querySelector('#time-view .tc-col .tc-note')`;
    const heldFile = await ev(`(${held}).dataset.noteFile`);
    const heldAt = `state.logbook.notes.find((n)=>n.file===${JSON.stringify(heldFile)}&&String(n.index)===${JSON.stringify(await ev(`(${held}).dataset.noteIndex`))}).at`;
    const wasAt = await ev(heldAt);
    const onHeld = async () => {
      await pointAt(TODAY, await ev(`kanbanDurations.minutesOf(${heldAt})`));
      return ev(`(()=>{const r=(${held}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    };
    const gridTop = `document.querySelector('#time-view .tc-scroll').scrollTop`;
    let on = await onHeld();
    const topWas = await ev(gridTop);
    await holdDown(page, on.x, on.y);
    for (let i = 1; i <= 5; i++) await moveHeld(page, on.x, on.y - i * 16);
    await liftUp(page);
    check('time-calendar: a swipe that starts on a note scrolls the grid and leaves the note', await waitFor(`${gridTop}>${topWas}+20`, 3000) && await ev(heldAt) === wasAt, await ev(gridTop));
    await sleep(600);
    on = await onHeld();
    await holdDown(page, on.x, on.y);
    check('time-calendar: a finger held on a note takes it', await waitFor(`!!tcUi.drag&&tcUi.drag.kind==='move'`, 4000));
    const topHeld = await ev(gridTop);
    for (let i = 1; i <= 4; i++) await moveHeld(page, on.x, on.y + (hour * i) / 4);
    check('time-calendar: the note moves and the grid does not', await ev(`${gridTop}===${topHeld}&&!!document.querySelector('#time-view .tc-drag-label')`));
    await liftUp(page);
    check('time-calendar: lifted an hour lower, the note is an hour later', await waitFor(`kanbanDurations.minutesOf(${heldAt})-kanbanDurations.minutesOf(${JSON.stringify(wasAt)})===60`, 8000), await ev(heldAt));
    await waitFor(`!isDragging&&!!(${held})`, 4000);
    on = await onHeld();
    await longPress(page, on.x, on.y, { until: `!!tcUi.drag` });
    check('time-calendar: held and lifted in place, its menu opens', await waitFor(`!!document.querySelector('.np-menu')`, 4000));
    await sleep(400);
    check('time-calendar: ... and stays open', await ev(`!!document.querySelector('.np-menu')`));
  },
};
