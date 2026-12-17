'use strict';
// The hours editor in the gear, on the time board (time tracking and work time on, no work-time.yaml yet), at the desk and on a 390 px
// phone. The page's today is set to Thu 15 Oct 2026, so the Monday every save is made from is 2026-10-12 whatever the clock says.
//
// Under the Work time switch the gear draws Usual hours, every week, as Steps (start, end and lunch, the days you work, different
// hours on some weekdays with their typed ranges, + range and Back to usual hours) or as a Week strip (a row for Usual and for each
// weekday, bars on an hour scale, a + on each row, a click on a bar for its times with a ×, Delete, a drag of a red end and the
// arrow keys on it). Both are one set of hours, and the look is kept across a reload. Every change is written to work-time.yaml at
// once and said in the page's toast with an Undo; the first hours ever set say that past weeks use them too, later ones do not.
// The file is what each step waits on and reads. A time that is no time, the usual hours' last range, and a save the file refuses
// (a later entry written by hand) show their words under the editor with the fields drawn from what is on disk.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): localTodayStr, loadBoard.

const fs = require('fs');
const path = require('path');
const { tap } = require('../steps');

const TODAY = '2026-10-15';
const MONDAY = '2026-10-12';
const SHEET = `document.getElementById('prefs-sheet')`;
const SHEET_UP = `!${SHEET}.classList.contains('hidden')`;
const EDITOR = '#work-time-editor';
const KEY = 'kanban.time.work-time.look';
const FIRST = 'These are the first hours you set, so past weeks use them too.';
const shown = (sel) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0})()`;
const field = (name) => `document.querySelector('${EDITOR} input[aria-label="${name}"]')`;
const valueOf = (name) => `(()=>{const e=${field(name)};return e?e.value:null})()`;
const toastText = `document.getElementById('toast').firstChild?document.getElementById('toast').firstChild.textContent:''`;
const toastUp = `!document.getElementById('toast').classList.contains('hidden')`;
const errorText = `(()=>{const e=document.querySelector('${EDITOR} [data-wt-error]');return e?e.textContent:''})()`;
const count = (sel) => `document.querySelectorAll('${EDITOR} ${sel}').length`;
const pressed = (sel) => `(()=>{const e=document.querySelector('${EDITOR} ${sel}');return !!e&&e.getAttribute('aria-pressed')==='true'})()`;
const bar = (key, i) => `.wt-bar[data-key="${key}"][data-i="${i}"]`;
const grab = (key, i, end) => `.wt-grab[data-key="${key}"][data-i="${i}"][data-end="${end}"]`;

module.exports = {
  name: 'time-hours',
  board: 'time',
  expectedErrors: [/status of 400 \(Bad Request\).*\/api\/work-time/],
  timeoutMs: 120000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, mouse, key, check } = page;
    const clickOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'nearest',inline:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const boardDir = await (async () => { await open('/'); await waitFor(`document.querySelectorAll('#board .card-el').length>5`, 10000); return ev(`fetch('/api/board').then((r)=>r.json()).then((d)=>d.boardDir)`); })();
    const hoursPath = path.join(boardDir, 'work-time.yaml');
    const file = () => (fs.existsSync(hoursPath) ? fs.readFileSync(hoursPath, 'utf8').replace(/\r\n/g, '\n') : '');
    // The file as the page's own change left it: written, and the editor's queue run to its end (the answer taken in,
    // the editor drawn again, the message shown), so the next press lands on what is drawn.
    const waitFile = async (pred, ms = 4000) => {
      const until = Date.now() + page.scaled(ms);
      while (Date.now() < until) {
        if (pred(file())) { await ev(`workTimeUi.tail.then(()=>true)`); return true; }
        await new Promise((r) => setTimeout(r, 50));
      }
      return false;
    };
    const usualIs = (text) => (f) => f.includes(`    usual: "${text}"`);
    const setToday = () => ev(`(()=>{localTodayStr=()=>${JSON.stringify(TODAY)};return true})()`);
    const settled = () => waitFor(`document.querySelector('.prefs-sheet').getAnimations().length===0`, 2500);
    const openGear = async (narrow) => {
      if (narrow) { await clickOn('#more-btn'); await clickOn('#more-prefs'); }
      else await clickOn('#prefs-btn');
      if (!(await waitFor(SHEET_UP, 2500))) return false;
      await settled();
      await clickOn('.prefs-menu-item[data-page="board:time"]');
      return waitFor(`${shown(`${EDITOR} .wt-box`)}`, 3000);
    };
    // A time typed into a field and committed by leaving it.
    const typeInto = async (name, text) => {
      await clickOn(`${EDITOR} input[aria-label="${name}"]`);
      await ev(`${field(name)}.select()`);
      await send('Input.insertText', { text });
      await key('Tab');
    };
    const reopen = async (look) => {
      await open('/');
      await waitFor(`document.querySelectorAll('#board .card-el').length>5`, 10000);
      await setToday();
      if (look) await ev(`localStorage.setItem(${JSON.stringify(KEY)},${JSON.stringify(look)})`);
      return openGear(false);
    };
    const reload = () => ev(`loadBoard().then(()=>true)`);
    const closeGear = async () => { await key('Escape'); return waitFor(`${SHEET}.classList.contains('hidden')`, 2500); };

    // --- Steps -----------------------------------------------------------------------------------------------
    await setToday();
    check('there is no work-time.yaml to start from', !fs.existsSync(hoursPath));
    check('the gear\'s Time tracking page draws the editor under the Work time switch', await openGear(false));
    check('the editor opens on Week strip, and Steps is a click away', await ev(pressed('[data-wt="look"][data-v="strip"]')) && await ev(count('.wt-track')) === 8);
    await clickOn(`${EDITOR} [data-wt="look"][data-v="steps"]`);
    await waitFor(pressed('[data-wt="look"][data-v="steps"]'), 2000);
    check('it names the hours and offers Steps and Week strip, Steps pressed', await ev(`document.querySelector('${EDITOR} .wt-title').textContent`) === 'Usual hours, every week'
      && await ev(pressed('[data-wt="look"][data-v="steps"]')) && !(await ev(pressed('[data-wt="look"][data-v="strip"]'))));
    check('it says what repeats and that these are the first hours, and where one day is changed', await ev(`[...document.querySelectorAll('${EDITOR} .prefs-hint')].map((p)=>p.textContent).slice(0,2).join('|')`)
      === `What you set here repeats every week, from this week on. ${FIRST}|To change one day only, drag its red line on the calendar.`);
    check('the quick form shows 09:00 to 17:00 with a lunch from 12:00 to 13:00', await ev(valueOf('Work starts')) === '09:00' && await ev(valueOf('Work ends')) === '17:00'
      && await ev(valueOf('Lunch starts')) === '12:00' && await ev(valueOf('Lunch ends')) === '13:00');
    check('the two folds are shut', await ev(`[...document.querySelectorAll('${EDITOR} .wt-fold')].map((b)=>b.getAttribute('aria-expanded')).join()`) === 'false,false');

    await typeInto('Work starts', '8:30');
    check('a typed start is written at once, from this week\'s Monday', await waitFile((f) => f.includes(`- from: ${MONDAY}`) && usualIs('08:30-12:00, 13:00-17:00')(f)), file());
    check('it is said with the first-hours sentence and an Undo', await waitFor(`${toastUp}&&${toastText}==='Usual hours: 08:30 to 12:00, 13:00 to 17:00. Repeats every week. ${FIRST}'&&!!document.querySelector('#toast .toast-undo')`, 3000), await ev(toastText));
    check('the field shows the saved time', await waitFor(`${valueOf('Work starts')}==='08:30'`, 2000));
    await clickOn('#toast .toast-undo');
    check('Undo puts the hours back and says so', await waitFile(usualIs('09:00-12:00, 13:00-17:00')) && await waitFor(`${toastText}==='Undone.'&&${valueOf('Work starts')}==='09:00'`, 3000), await ev(toastText));

    const before = file();
    await typeInto('Work ends', 'late');
    check('a time that is no time shows its words and the field shows what is on disk', await waitFor(`/is not a time/.test(${errorText})&&${valueOf('Work ends')}==='17:00'`, 3000) && file() === before, await ev(errorText));
    await clickOn(`${EDITOR} input[aria-label="Lunch ends"]`);
    await ev(`${field('Lunch ends')}.select()`);
    await send('Input.insertText', { text: '18:00' });
    await key('Tab');
    check('a lunch outside the hours is refused in words, nothing is written', await waitFor(`/Lunch sits inside your hours/.test(${errorText})`, 3000) && file() === before, await ev(errorText));

    await clickOn(`${EDITOR} input[data-quick="lunch"]`);
    check('Lunch off makes one range, and its fields go', await waitFile(usualIs('09:00-17:00')) && await waitFor(`!${field('Lunch starts')}&&!${field('Lunch ends')}&&${count('.wt-time')}===2`, 3000));
    await clickOn(`${EDITOR} input[data-quick="lunch"]`);
    check('Lunch on puts 12:00 to 13:00 back', await waitFile(usualIs('09:00-12:00, 13:00-17:00')) && await waitFor(`${valueOf('Lunch starts')}==='12:00'`, 3000));

    await clickOn(`${EDITOR} [data-wk="fold:days"]`);
    check('Days you work opens to seven weekdays, Monday to Friday on', await waitFor(`${count('.wt-chip')}===7`, 2000) && await ev(`[...document.querySelectorAll('${EDITOR} .wt-chip')].map((b)=>b.getAttribute('aria-pressed')==='true'?'1':'0').join('')`) === '1111100');
    await clickOn(`${EDITOR} .wt-chip[data-v="6"]`);
    check('Saturday on is written, and said as the days you work', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu, fri, sat]')) && await waitFor(`${toastText}==='Days you work: Mon, Tue, Wed, Thu, Fri, Sat. Repeats every week. ${FIRST}'`, 3000), await ev(toastText));
    await clickOn(`${EDITOR} .wt-chip[data-v="6"]`);
    check('Saturday off takes it away again', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu, fri]')), file());

    await clickOn(`${EDITOR} [data-wk="fold:weekdays"]`);
    check('Different hours on some weekdays opens to a row for each weekday worked, each following the usual hours', await waitFor(`${count('.wt-wd')}===5`, 2000) && !(await ev(`!!document.querySelector('${EDITOR} .wt-link')`)));
        await typeInto('Every Friday range 2 ends', '16:00');
    check('a Friday of its own is written as that weekday\'s line', await waitFile((f) => f.includes('    fri: "09:00-12:00, 13:00-16:00"')), file());
    check('it is said as Every Friday, and Back to usual hours shows for that weekday', await waitFor(`${toastText}==='Every Friday: 09:00 to 12:00, 13:00 to 16:00. Repeats every week. ${FIRST}'&&${count('.wt-link')}===1`, 3000), await ev(toastText));
    check('the fold names the weekday that differs', (await ev(`document.querySelector('${EDITOR} [data-wk="fold:weekdays"]').textContent`)).includes('(Fri)'));
    await clickOn(`${EDITOR} .wt-link`);
    check('Back to usual hours drops the weekday\'s line', await waitFile((f) => !f.includes('fri:')) && await waitFor(`${count('.wt-link')}===0&&${toastText}==='Every Friday: back to usual hours, 09:00 to 12:00, 13:00 to 17:00. Repeats every week. ${FIRST}'`, 3000), await ev(toastText));

    await clickOn(`${EDITOR} [data-wk="add:usual"]`);
    check('+ range on the usual hours adds an hour after the last range, and the form becomes a list of ranges', await waitFile(usualIs('09:00-12:00, 13:00-17:00, 18:00-19:00')) && await waitFor(`${count('.wt-row [data-quick]')}===0&&!!${field('Usual hours range 3 ends')}`, 3000));
    await clickOn(`${EDITOR} button[aria-label="Remove Usual hours range 3"]`);
    check('a range of the list goes with its ×', await waitFile(usualIs('09:00-12:00, 13:00-17:00')) && await waitFor(`!${field('Usual hours range 3 ends')}&&!!${field('Work starts')}`, 3000));
    await ev(`document.querySelector('${EDITOR} .wt-box').scrollIntoView({block:'start'})`);
    await page.shot('steps');

    // --- hours from an earlier week: past weeks stay -----------------------------------------------------------
    await closeGear();
    fs.writeFileSync(hoursPath, '# The hours you work. The Time view stops filling at these.\nhours:\n  - from: 2026-10-05\n    usual: "08:00-12:00, 13:00-17:00"\n    days: [mon, tue, wed, thu, fri]\n  - from: 2026-10-12\n    usual: "09:00-12:00, 13:00-17:00"\n    days: [mon, tue, wed, thu, fri]\n');
    await reload();
    check('with an earlier week\'s hours the page says past weeks stay as they were', await openGear(false) && await ev(`document.querySelectorAll('${EDITOR} .prefs-hint')[0].textContent`) === 'What you set here repeats every week, from this week on. Past weeks stay as they were.');
    await typeInto('Work ends', '16:30');
    check('a change replaces this week\'s entry, keeps the earlier one, and does not say the first-hours sentence', await waitFile((f) => f.includes('  - from: 2026-10-05\n    usual: "08:00-12:00, 13:00-17:00"') && f.includes(`  - from: ${MONDAY}\n    usual: "09:00-12:00, 13:00-16:30"`)) && await waitFor(`${toastText}==='Usual hours: 09:00 to 12:00, 13:00 to 16:30. Repeats every week.'`, 3000), `${await ev(toastText)}\n${file()}`);

    // --- a refusal by the file ---------------------------------------------------------------------------------
    await closeGear();
    fs.appendFileSync(hoursPath, '  - from: 2026-10-26\n    usual: "10:00-14:00"\n    days: [mon]\n');
    await reload();
    await openGear(false);
    const refused = page.expectRefusedRequest(400, '/api/work-time');
    await typeInto('Work starts', '08:00');
    check('a save the file refuses shows its words under the editor', await waitFor(`/The hours already change from 2026-10-26/.test(${errorText})`, 4000), await ev(errorText));
    check('the refusal is one the server made, and nothing was written', await refused && !file().includes('08:00-12:00, 13:00-16:30'), file());
    check('the fields show what is on disk', await ev(valueOf('Work starts')) === '09:00' && await ev(valueOf('Work ends')) === '16:30');
    check('the page\'s toast says it too, with no Undo', await waitFor(`/already change from 2026-10-26/.test(${toastText})&&!document.querySelector('#toast .toast-undo')`, 2000), await ev(toastText));
    await closeGear();
    fs.writeFileSync(hoursPath, file().replace(/  - from: 2026-10-26[\s\S]*$/, ''));
    fs.writeFileSync(hoursPath, file().replace(/hours:\n  - from: 2026-10-05\n[^\n]*\n[^\n]*\n/, 'hours:\n'));
    await reload();

    // --- Week strip --------------------------------------------------------------------------------------------
    check('the look is Steps after the reload, and Week strip is a click away', await reopen(null) && await ev(pressed('[data-wt="look"][data-v="steps"]')));
    await clickOn(`${EDITOR} [data-wt="look"][data-v="strip"]`);
    check('Week strip draws a row for Usual and one for each weekday, a bar for each range', await waitFor(`${count('.wt-track')}===8&&${count('.wt-bar')}===2+5*2`, 3000), await ev(count('.wt-bar')));
    check('the look is the one a browser starts with, so nothing is kept for it', await ev(`localStorage.getItem(${JSON.stringify(KEY)})`) === null);
    check('both looks are the same hours: the strip shows the usual hours the steps wrote', await ev(`document.querySelector('${EDITOR} ${bar('usual', 1)}').getAttribute('aria-label')`) === 'Usual hours 13:00 to 16:30');
    await ev(`document.querySelector('${EDITOR} .wt-box').scrollIntoView({block:'start'})`);
    await page.shot('strip');
    check('after a reload the gear opens on the strip', await reopen(null) && await ev(pressed('[data-wt="look"][data-v="strip"]')) && await ev(count('.wt-track')) === 8);
    check('Saturday and Sunday are off: a row with no bar', await ev(`[...document.querySelectorAll('${EDITOR} .wt-srow[data-row="6"] .wt-bar, ${EDITOR} .wt-srow[data-row="0"] .wt-bar')].length`) === 0);

    await clickOn(`${EDITOR} ${bar(5, 0)}`);
    await ev(`document.querySelector('${EDITOR} .wt-box').scrollIntoView({block:'start'})`);
    await page.shot('picked');
    check('a click on a bar opens its two times over it, with a ×', await waitFor(`${shown(`${EDITOR} .wt-tag`)}`, 2000) && await ev(`document.querySelector('${EDITOR} .wt-tag').firstChild.textContent`) === '09:00 to 12:00' && await ev(`!!document.querySelector('${EDITOR} .wt-tag .wt-x-tag')`));
    await clickOn(`${EDITOR} .wt-tag .wt-x-tag`);
    check('× removes the range: Friday has its own hours then', await waitFile((f) => f.includes('    fri: "13:00-16:30"')) && await waitFor(`${count('.wt-tag')}===0&&${count('.wt-srow[data-row="5"] .wt-bar')}===1`, 3000), file());
    check('it is said as Every Friday', await waitFor(`${toastText}==='Every Friday: 13:00 to 16:30. Repeats every week.'||/^Every Friday: 13:00 to 16:30/.test(${toastText})`, 3000), await ev(toastText));
    await clickOn(`${EDITOR} ${bar(5, 0)}`);
    await key('Delete');
    check('Delete removes the last range of a weekday: it is a day off', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu]') && !f.includes('fri:')) && await waitFor(`${count('.wt-srow[data-row="5"] .wt-bar')}===0&&${pressed('.wt-srow[data-row="5"] .wt-chip')}===false`, 3000), file());
    check('the day off is said', await waitFor(`/^Every Friday: no work time\\. Repeats every week\\./.test(${toastText})`, 2000), await ev(toastText));
    await clickOn(`${EDITOR} .wt-srow[data-row="5"] .wt-plus`);
    check('+ on a day off turns it on with 09:00 to 12:00', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu, fri]') && f.includes('    fri: "09:00-12:00"')), file());
    await clickOn('#toast .toast-undo');
    check('Undo takes that range away again', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu]') && !f.includes('fri:')), file());
    await clickOn(`${EDITOR} .wt-srow[data-row="5"] .wt-plus`);
    await waitFile((f) => f.includes('    fri: "09:00-12:00"'));
    await clickOn(`${EDITOR} .wt-srow[data-row="6"] .wt-plus`);
    check('+ on Saturday makes it a day worked', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu, fri, sat]') && f.includes('    sat: "09:00-12:00"')), file());
    await clickOn(`${EDITOR} .wt-srow[data-row="6"] .wt-chip`);
    check('a weekday\'s name turns it off, and its hours with it', await waitFile((f) => f.includes('    days: [mon, tue, wed, thu, fri]') && !f.includes('sat:')), file());
    check('a weekday with hours of its own has Back to usual hours under its row', await ev(count('.wt-back .wt-link')) === 1);
    await clickOn(`${EDITOR} .wt-back .wt-link`);
    check('it puts the weekday back on the usual hours', await waitFile((f) => !f.includes('fri:')) && await waitFor(`${count('.wt-back')}===0`, 3000));

    await ev(`document.querySelector('${EDITOR} ${bar(2, 0)}').focus()`);
    await key('Enter');
    check('Enter on a focused bar picks it, like a click', await waitFor(`${count('.wt-tag')}===1`, 2000));
    await key('Escape');
    check('Escape lets go of the pick and leaves the gear open', await waitFor(`${count('.wt-tag')}===0`, 2000) && await ev(SHEET_UP));
    check('a bar is a button with its hours in its name, a red end a slider with its time', await ev(`document.querySelector('${EDITOR} ${bar(2, 0)}').getAttribute('aria-label')`) === 'Every Tuesday 09:00 to 12:00'
      && await ev(`document.querySelector('${EDITOR} ${grab(2, 0, 0)}').getAttribute('role')`) === 'slider');

    // the usual hours keep one range
    await clickOn(`${EDITOR} ${bar('usual', 1)}`);
    await key('Delete');
    check('Delete on a range of the usual hours removes it while another is left', await waitFile(usualIs('09:00-12:00')) && await waitFor(`${count('.wt-srow.wt-usual .wt-bar')}===1`, 3000), file());
    const keptUsual = file();
    await clickOn(`${EDITOR} ${bar('usual', 0)}`);
    check('the last range of the usual hours shows its times and no ×', await waitFor(`${count('.wt-tag')}===1&&${count('.wt-tag .wt-x-tag')}===0`, 2000));
    await key('Delete');
    check('Delete on it is refused in words, and the file is as it was', await waitFor(`/usual hours need one range/.test(${errorText})`, 2000) && file() === keptUsual, await ev(errorText));
    await clickOn(`${EDITOR} .wt-srow.wt-usual .wt-plus`);
    check('+ on the usual row adds an hour after the last range', await waitFile(usualIs('09:00-12:00, 13:00-14:00')), file());

    // dragging an end
    const rect = await ev(`(()=>{const r=document.querySelector('${EDITOR} .wt-srow.wt-usual .wt-track').getBoundingClientRect();return {w:r.width}})()`);
    const hour = rect.w / 16;
    const dragEnd = async (sel, dx, cancel) => {
      const p = await centre(sel);
      await mouse('mousePressed', p.x, p.y);
      for (let step = 1; step <= 4; step++) await mouse('mouseMoved', p.x + (dx * step) / 4, p.y, { buttons: 1 });
      if (cancel) await key('Escape');
      await mouse('mouseReleased', p.x + dx, p.y);
    };
    await dragEnd(`${EDITOR} ${grab('usual', 0, 1)}`, -hour, false);
    check('dragging a red end moves it to the hour, and writes it once', await waitFile(usualIs('09:00-11:00, 13:00-14:00')), file());
    check('it is said as the usual hours', await waitFor(`/^Usual hours: 09:00 to 11:00, 13:00 to 14:00\\. Repeats every week\\./.test(${toastText})`, 3000), await ev(toastText));
    const afterDrag = file();
    await dragEnd(`${EDITOR} ${grab('usual', 0, 1)}`, hour * 2, true);
    check('Escape in a drag puts the end back and writes nothing', await waitFor(`${valueOfAria(grab('usual', 0, 1))}===11*60`, 2000) && file() === afterDrag, file());
    await ev(`document.querySelector('${EDITOR} ${grab('usual', 0, 1)}').focus()`);
    await key('ArrowRight');
    check('an arrow key on a red end moves it a quarter hour, and writes it', await waitFile(usualIs('09:00-11:15, 13:00-14:00')), file());
    await key('ArrowLeft');
    await key('ArrowLeft');
    check('and back, each press from where the end is', await waitFile(usualIs('09:00-10:45, 13:00-14:00')), file());
    check('the red end is a slider with its time', await ev(`document.querySelector('${EDITOR} ${grab('usual', 0, 1)}').getAttribute('aria-valuetext')`) === '10:45');

    // the range and its neighbours: two ends that meet are one range
    await dragEnd(`${EDITOR} ${grab('usual', 1, 0)}`, -hour * 5, false);
    check('dragging the lunch\'s far end over the near one joins the two ranges', await waitFile(usualIs('09:00-14:00')), file());

    // --- a phone ---------------------------------------------------------------------------------------------------
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await open('/');
    await waitFor(`document.querySelectorAll('#board .card-el').length>5`, 10000);
    await setToday();
    const touch = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center',inline:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await tap(page, p.x, p.y);
    };
    await touch('#more-btn');
    await touch('#more-prefs');
    await waitFor(SHEET_UP, 2500);
    await settled();
    await touch('.prefs-menu-item[data-page="board:time"]');
    check('phone: the strip is drawn inside the sheet, which does not scroll sideways', await waitFor(`${count('.wt-track')}===8`, 3000) && await ev(`(()=>{const p=document.getElementById('prefs-board-page');return p.scrollWidth<=p.clientWidth+1})()`));
    check('phone: a red end is a finger wide', await ev(`document.querySelector('${EDITOR} ${grab('usual', 0, 1)}').getBoundingClientRect().width`) >= 28);
    await ev(`document.querySelector('${EDITOR} .wt-box').scrollIntoView({block:'start'})`);
    await page.shot('phone-strip');
    await touch(`${EDITOR} ${bar(2, 0)}`);
    check('phone: a tap on a bar shows its times and ×', await waitFor(`${count('.wt-tag')}===1`, 2000));
    await touch(`${EDITOR} .wt-tag .wt-x-tag`);
    check('phone: a tap on × takes the weekday\'s only range, so it is a day off', await waitFile((f) => f.includes('    days: [mon, wed, thu, fri]')), file());
    await touch(`${EDITOR} [data-wt="look"][data-v="steps"]`);
    check('phone: Steps are drawn too, and the page still does not scroll sideways', await waitFor(`${count('.wt-time')}>=2`, 3000) && await ev(`(()=>{const p=document.getElementById('prefs-board-page');return p.scrollWidth<=p.clientWidth+1})()`));
    check('phone: a time field is a finger tall', await ev(`document.querySelector('${EDITOR} .wt-time').getBoundingClientRect().height`) >= 36);
    await ev(`document.querySelector('${EDITOR} .wt-box').scrollIntoView({block:'start'})`);
    await page.shot('phone-steps');
  },
};

function valueOfAria(sel) {
  return `Number(document.querySelector('${EDITOR} ${sel}').getAttribute('aria-valuenow'))`;
}
