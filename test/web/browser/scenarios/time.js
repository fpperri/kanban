'use strict';
// The Time view, on the time board (the iterations board with time tracking on and a logbook of made-up notes),
// at the desk and on a 390 px phone. The page's today is set to Thu 15 Oct 2026 at 10:30, so the scenario does not
// depend on the clock: zephyr-2 (12 to 23 Oct) is the running iteration, and the view opens on it.
//
// The Time button shows only while time tracking is on. The Summary draws a row for each card with notes in the
// range, the group's row and the loose row, a column for each day, the logged time apart from the filled time
// (a note with no length fills to the next note, and to now on today), totals for the rows, the days and the range, and the
// notes that need a look. The header's iteration and the status pills cut the card rows: what they leave out is
// said in the header ("outside the selection") and in a warning with Got it, which returns when the filter changes.
// A day's header goes to the Audit part, in Summary and in the Calendar, on that day; a card opens its
// details; Copy as Markdown puts the table on the clipboard's way. The range steps (Week, Iteration, Dates, previous, Today,
// next) and the part and kind of range are kept across a reload. The three parts work together: a change of hours in the
// gear moves the Calendar's red lines and the Summary's filled time, and a note not counted in Audit moves the Summary's
// totals and comes back with its Undo. With the switch off (the plan board) the header, the phone's
// view bar and the Calendar are as they were, and a saved or linked Time view is the Board.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// state, localTodayStr, renderBoard, timeUi, writeSearch, loadViewMode, currentDetailId, closeCard, workTimeUi.

const { tap } = require('../steps');

const TODAY = '2026-10-15';
const SHOWN = (id) => `(()=>{const e=document.getElementById('${id}');return !!e&&!e.classList.contains('hidden')})()`;
const READY = `${SHOWN('time-view')}&&document.querySelectorAll('#time-view .tv-table .tv-row').length>0`;
const clockAt = `window.kanbanDays.setClock(()=>new Date(2026,9,15,10,30,10))`;
const rowsOf = `[...document.querySelectorAll('#time-view .tv-row')].map((r)=>r.dataset.target).join()`;
const dayCols = `document.querySelectorAll('#time-view .tv-day').length`;
const cellOf = (target, day) => `(()=>{const r=document.querySelector('#time-view .tv-row[data-target="${target}"]');if(!r)return null;const i=[...document.querySelectorAll('#time-view .tv-day')].findIndex((b)=>b.dataset.day==='${day}');const c=r.children[i+1];if(!c)return null;const l=c.querySelector('.tv-hours'),f=c.querySelector('.tv-filled');return (l?l.textContent:'')+'|'+(f?f.textContent:'')})()`;
const totalOf = (target) => `(()=>{const r=document.querySelector('#time-view .tv-row[data-target="${target}"]');const c=r.lastElementChild;const l=c.querySelector('.tv-hours'),f=c.querySelector('.tv-filled');return (l?l.textContent:'')+'|'+(f?f.textContent:'')})()`;
const footTotal = `(()=>{const c=document.querySelector('#time-view .tv-totals').lastElementChild;const l=c.querySelector('.tv-hours'),f=c.querySelector('.tv-filled');return (l?l.textContent:'')+'|'+(f?f.textContent:'')})()`;
const label = `(document.querySelector('#time-view .tv-label')||{textContent:''}).textContent`;
const outside = `(document.querySelector('#time-view .tv-outside')||{textContent:''}).textContent`;
const warned = `!!document.querySelector('#time-view .tv-warn')`;
const KEY = 'kanban.time.time.view';
const AUDIT = `${SHOWN('time-view')}&&!!document.querySelector('#time-view .tv-audit')`;
const ledgerHead = `(document.querySelector('#time-view .tv-aud-ledger .tv-aud-head')||{textContent:''}).textContent`;
const badge = `(()=>{const b=document.querySelector('#time-view .tv-part[data-part="audit"] .tv-badge');return b?b.textContent:''})()`;
const lineMin = (day, i, end) => `(()=>{const e=document.querySelector('#time-view .tc-line[data-line="${day}:${i}:${end}"]');return e?Number(e.getAttribute('aria-valuenow')):null})()`;
const EDITOR = '#work-time-editor';

module.exports = {
  name: 'time',
  board: 'time',
  alsoBoards: ['plan'],
  timeoutMs: 100000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, check } = page;
    const clickOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'nearest',inline:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const setToday = async () => {
      await ev(`(()=>{localTodayStr=()=>${JSON.stringify(TODAY)};${clockAt};timeUi.range=null;renderBoard();return true})()`);
    };
    const toTime = async () => {
      await clickOn('#time-toggle-btn');
      return waitFor(READY, 10000);
    };
    const boardReady = (ms = 10000) => waitFor(`document.querySelectorAll('#board .card-el').length>5`, ms);

    // --- with the switch off nothing of the view shows -----------------------------------------------------------
    await open('/', 'plan');
    check('plan: the Board draws', await boardReady());
    check('plan: the header has no Time button', await ev(`document.getElementById('time-toggle-btn').classList.contains('hidden')`));
    check('plan: the header\'s other view buttons are there', await ev(`['calendar','gantt','map','graph'].every((v)=>{const b=document.querySelector('[data-view-toggle][data-view="'+v+'"]');return !!b&&!b.classList.contains('hidden')})`));
    await ev(`localStorage.setItem('kanban.plan.view.mode','time')`);
    await open('/?view=time', 'plan');
    check('plan: a linked view=time is the Board while the switch is off', await boardReady() && await ev(`loadViewMode()`) === 'board' && !(await ev(SHOWN('time-view'))));
    await ev(`localStorage.setItem('kanban.plan.view.mode','calendar')`);
    await open('/', 'plan');
    check('plan: the Calendar draws as it did', await waitFor(`${SHOWN('calendar-view')}&&document.querySelectorAll('#calendar-view .cal-day').length>=28`, 10000));

    // --- the view at the desk ---------------------------------------------------------------------------------
    await open('/?view=board');
    check('time: the Board draws', await boardReady());
    check('time: the header shows the Time button', await ev(`!document.getElementById('time-toggle-btn').classList.contains('hidden')`));
    await setToday();
    check('time: the Typing isolates list has a Time box', await ev(`!!document.querySelector('[data-typing-view="time"]')`));
    check('time: the Time button opens the view', await toTime());
    check('time: it opens on the iteration that holds today', await ev(label) === 'I2 zephyr-2 · Mon 12 Oct to Fri 23 Oct 2026' || (await ev(label)).includes('zephyr-2'), await ev(label));
    check('time: twelve day columns', await ev(dayCols) === 12, await ev(dayCols));
    check('time: the rows are the cards of the iteration with notes, the group and the loose notes', await ev(rowsOf) === '3,7,15,22,I2,', await ev(rowsOf));
    check('time: a note with a length is logged time', await ev(cellOf('3', '2026-10-12')) === '1h30m|', await ev(cellOf('3', '2026-10-12')));
    check('time: an open-ended note is filled time', await ev(cellOf('7', '2026-10-12')) === '2h30m|all filled', await ev(cellOf('7', '2026-10-12')));
    check('time: a cell that is all filled is italic, one that is logged is not', await ev(`(()=>{const h=(t)=>document.querySelector('#time-view .tv-row[data-target="'+t+'"] .tv-hours');return h('7').classList.contains('tv-all-filled')&&getComputedStyle(h('7')).fontStyle==='italic'&&getComputedStyle(h('3')).fontStyle==='normal'})()`));
    check('time: today fills to now', await ev(cellOf('15', TODAY)) === '30m|all filled', await ev(cellOf('15', TODAY)));
    check('time: the group has a row of its own', await ev(cellOf('I2', '2026-10-14')) === '30m|', await ev(cellOf('I2', '2026-10-14')));
    check('time: the loose notes have a row of their own', await ev(cellOf('', '2026-10-12')) === '15m|', await ev(cellOf('', '2026-10-12')));
    check('time: a card\'s total', await ev(totalOf('7')) === '4h45m|2h30m filled', await ev(totalOf('7')));
    check('time: the range\'s total', await ev(footTotal) === '18h35m|12h30m filled', await ev(footTotal));
    check('time: the first column is pinned', await ev(`getComputedStyle(document.querySelector('#time-view .tv-rowhead')).position`) === 'sticky');
    check('time: the notes that need a look are listed: the loose ones, the one outside work time and the three that filling stretched past 2 hours', await ev(`(document.querySelector('#time-view .tv-looks-head')||{textContent:''}).textContent`) === 'Needs a look · 6', await ev(`(document.querySelector('#time-view .tv-looks-head')||{textContent:''}).textContent`));

    // --- outside the selection ---------------------------------------------------------------------------------
    check('time: the iteration cut leaves card 5 and the archived card 19 outside, and says so', await ev(outside) === '1h20m outside the selection', await ev(outside));
    check('time: and warns', await ev(warned));
    await clickOn('.tv-got-it');
    check('time: Got it takes the warning away, the header text stays', await waitFor(`!${warned}`, 3000) && await ev(outside) === '1h20m outside the selection');
    const pickIteration = (id) => ev(`(()=>{const s=document.getElementById('iter-select');s.value='${id}';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const warnText = `(document.querySelector('#time-view .tv-warn span')||{textContent:''}).textContent`;
    await pickIteration('I1');
    check('time: an iteration picked in the header takes the range to its days', await waitFor(`/zephyr-1/.test(${label})`, 4000), await ev(label));
    await clickOn('#time-view .tv-next');
    check('time: stepping on leaves the header\'s pick, and the warning names the iteration whose cards are shown', await waitFor(`/zephyr-2/.test(${label})&&${warnText}.startsWith('Only the cards of #I1 zephyr-1 are shown')`, 4000) && await ev(`document.getElementById('iter-select').value`) === 'I1', await ev(warnText));
    await clickOn('#time-view .tv-all-cards');
    check('time: Show all cards sets the header to All cards and the days stay', await waitFor(`document.getElementById('iter-select').value===''&&/zephyr-2/.test(${label})&&${rowsOf}.split(',').includes('3')`, 4000), await ev(rowsOf));
    await pickIteration('I2');
    check('time: the running iteration picked again brings its rows back', await waitFor(`/zephyr-2/.test(${label})&&${rowsOf}==='3,7,15,22,I2,'`, 4000), await ev(rowsOf));
    await ev(`(()=>{const b=document.querySelector('#time-view .tv-got-it');if(b)b.click();return true})()`);
    await ev(`(()=>{const p=document.querySelector('#search-statuses .status-pill[data-col=doing]');if(p)p.click();return !!p})()`);
    check('time: a status pill that goes off takes its cards out and the warning is back', await waitFor(`${warned}&&!${rowsOf}.split(',').includes('15')`, 4000), await ev(rowsOf));
    await ev(`(()=>{const p=document.querySelector('#search-statuses .status-pill[data-col=doing]');if(p)p.click();return !!p})()`);
    check('time: the pill back on puts the card back', await waitFor(`${rowsOf}==='3,7,15,22,I2,'`, 4000));
    await ev(`writeSearch('schema', 'typing')`);
    check('time: a search that isolates leaves the matching card and the group that lists it, and no loose row', await waitFor(`${rowsOf}==='7,I2'`, 4000), await ev(rowsOf));
    await ev(`writeSearch('', 'typing')`);
    check('time: clearing the box puts the rows back', await waitFor(`${rowsOf}==='3,7,15,22,I2,'`, 4000));

    // --- a day and a card --------------------------------------------------------------------------------------
    check('time: the three parts have their buttons, in the order Summary, Calendar, Audit', await ev(`[...document.querySelectorAll('#time-view .tv-part')].map((b)=>b.dataset.part).join()`) === 'summary,calendar,audit');
    await clickOn('#time-view .tv-day[data-day="2026-10-13"]');
    check('time: a day\'s header in Summary opens Audit on that day', await waitFor(`${AUDIT}&&/Tue 13 Oct/.test(${ledgerHead})`, 4000), await ev(ledgerHead));
    await clickOn('#time-view .tv-part[data-part="summary"]');
    check('time: the Summary part comes back', await waitFor(READY, 4000));
    await clickOn('#time-view .tv-card[data-card="7"]');
    check('time: a card opens its details', await waitFor(`String(currentDetailId)==='7'`, 4000), await ev('currentDetailId'));
    await ev('closeCard()');
    await waitFor('currentDetailId==null', 3000);
    await ev(`window.__copied=null;navigator.clipboard.writeText=(t)=>{window.__copied=t;return Promise.resolve()}`);
    check('time: the Copy button is there', await ev(`!!document.querySelector('#time-view .tv-copy')`));
    await clickOn('#time-view .tv-copy');
    check('time: Copy as Markdown puts the table on the clipboard', await waitFor(`!!window.__copied&&window.__copied.startsWith('## Time, ')&&window.__copied.includes('| **Total** |')&&window.__copied.includes('Needs a look')`, 4000), await ev('String(window.__copied)'));

    // --- the three parts together -------------------------------------------------------------------------------
    await clickOn('#time-view .tv-part[data-part="calendar"]');
    check('time: the Calendar draws its first week', await waitFor(`document.querySelectorAll('#time-view .tc-col').length===7&&${lineMin('2026-10-13', 1, 1)}===1020`, 6000), await ev(lineMin('2026-10-13', 1, 1)));
    await clickOn('#time-view .tc-day[data-day="2026-10-14"]');
    check('time: a day\'s header in the Calendar opens Audit on that day', await waitFor(`${AUDIT}&&/Wed 14 Oct/.test(${ledgerHead})`, 4000), await ev(ledgerHead));
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(READY, 4000);
    const totalBefore = await ev(footTotal);
    const sevenBefore = await ev(cellOf('7', '2026-10-12'));

    await clickOn('#prefs-btn');
    await waitFor(`!document.getElementById('prefs-sheet').classList.contains('hidden')`, 3000);
    await waitFor(`document.querySelector('.prefs-sheet').getAnimations().length===0`, 3000);
    await clickOn('.prefs-menu-item[data-page="board:time"]');
    await waitFor(`!!document.querySelector('${EDITOR} [data-wt="look"][data-v="steps"]')`, 4000);
    await clickOn(`${EDITOR} [data-wt="look"][data-v="steps"]`);
    check('time: the gear shows the hours editor', await waitFor(`!!document.querySelector('${EDITOR} input[aria-label="Work ends"]')`, 4000));
    await clickOn(`${EDITOR} input[aria-label="Work ends"]`);
    await ev(`document.querySelector('${EDITOR} input[aria-label="Work ends"]').select()`);
    await send('Input.insertText', { text: '16:00' });
    await page.key('Tab');
    await waitFor(`/^Usual hours: 09:00 to 12:00, 13:00 to 16:00\\./.test(document.getElementById('toast').textContent)`, 5000);
    await ev(`workTimeUi.tail.then(()=>true)`);
    await page.key('Escape');
    await waitFor(`document.getElementById('prefs-sheet').classList.contains('hidden')`, 3000);
    check('time: a change of hours in the gear moves the Summary\'s filled time', await waitFor(`${footTotal}!==${JSON.stringify(totalBefore)}`, 4000), `${totalBefore} then ${await ev(footTotal)}`);
    await clickOn('#time-view .tv-part[data-part="calendar"]');
    check('time: and the Calendar\'s red lines', await waitFor(`${lineMin('2026-10-13', 1, 1)}===960&&${lineMin('2026-10-14', 1, 1)}===960`, 5000), await ev(lineMin('2026-10-13', 1, 1)));
    check('time: the lines before lunch stay', await ev(lineMin('2026-10-13', 0, 0)) === 540);
    await ev(`document.getElementById('toast').classList.add('hidden')`);

    await clickOn('#time-view .tv-part[data-part="audit"]');
    await waitFor(AUDIT, 4000);
    const looksBefore = await ev(badge);
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(READY, 4000);
    const totalHours = await ev(footTotal);
    await clickOn('#time-view .tv-part[data-part="audit"]');
    await waitFor(AUDIT, 4000);
    const stretched = `[...document.querySelectorAll('#time-view .tv-aud-warnings .tv-aud-item')].find((e)=>e.textContent.includes('started on the schema port'))`;
    await ev(`${stretched}.querySelector('.tv-aud-ignore').scrollIntoView({block:'center'})`);
    const ignoreAt = await ev(`(()=>{const r=${stretched}.querySelector('.tv-aud-ignore').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await click(ignoreAt.x, ignoreAt.y);
    check('time: Don\'t count in Audit says what it did', await waitFor(`/^Not counted\\./.test(document.getElementById('toast').textContent)`, 5000), await ev(`document.getElementById('toast').textContent`));
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(READY, 4000);
    check('time: and the Summary\'s totals move', await ev(footTotal) !== totalHours && await ev(cellOf('7', '2026-10-12')) !== sevenBefore, `${totalHours} then ${await ev(footTotal)}`);
    await clickOn('#toast .toast-undo');
    check('time: Undo in the message gives the hours back to the Summary', await waitFor(`${footTotal}===${JSON.stringify(totalHours)}`, 5000), await ev(footTotal));
    await ev(`document.getElementById('toast').classList.add('hidden')`);
    check('time: the Audit badge is what it was', await ev(`(()=>{const b=document.querySelector('#time-view .tv-part[data-part="audit"] .tv-badge');return b?b.textContent:''})()`) === looksBefore, looksBefore);

    // --- the range --------------------------------------------------------------------------------------------
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(READY, 4000);
    await clickOn('#time-view .tv-kind[data-kind="week"]');
    check('time: Week is Monday to Sunday', await waitFor(`${dayCols}===7`, 3000) && await ev(`document.querySelector('#time-view .tv-day').dataset.day`) === '2026-10-12');
    await clickOn('#time-view .tv-prev');
    check('time: previous is the week before', await waitFor(`document.querySelector('#time-view .tv-day').dataset.day==='2026-10-05'`, 3000));
    await clickOn('#time-view .tv-next');
    await clickOn('#time-view .tv-next');
    check('time: next goes on', await waitFor(`document.querySelector('#time-view .tv-day').dataset.day==='2026-10-19'`, 3000));
    await clickOn('#time-view .tv-today-btn');
    check('time: Today is back to this week', await waitFor(`document.querySelector('#time-view .tv-day').dataset.day==='2026-10-12'`, 3000));
    await clickOn('#time-view .tv-kind[data-kind="iteration"]');
    check('time: Iteration is the iteration with today', await waitFor(`${dayCols}===12`, 3000));
    await clickOn('#time-view .tv-prev');
    check('time: previous is the iteration before', await waitFor(`/zephyr-1/.test(${label})`, 3000) && await ev(dayCols) === 12, await ev(label));
    await clickOn('#time-view .tv-kind[data-kind="dates"]');
    check('time: Dates has two typed days', await waitFor(`document.querySelectorAll('#time-view .tv-date').length===2`, 3000));
    await ev(`(()=>{const [a,b]=document.querySelectorAll('#time-view .tv-date');a.value='2026-10-12';b.value='2026-10-14';b.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    check('time: typed days make the range', await waitFor(`${dayCols}===3`, 3000));
    await ev(`(()=>{const [a,b]=document.querySelectorAll('#time-view .tv-date');a.value='2026-10-14';b.value='2026-10-12';b.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    check('time: an end before the start is refused with a line, the range stays', await waitFor(`!document.querySelector('#time-view .tv-date-note').classList.contains('hidden')`, 3000) && await ev(dayCols) === 3);

    // --- kept across a reload ----------------------------------------------------------------------------------
    await open('/?view=time');
    check('time: ?view=time opens the view', await waitFor(`${SHOWN('time-view')}&&!!document.querySelector('#time-view .tv-table')`, 10000));
    check('time: the kind of range is kept', await ev(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})).kind`) === 'dates');

    // --- a phone ------------------------------------------------------------------------------------------------
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await open('/?view=board');
    check('phone: the Board draws', await boardReady());
    check('phone: the view bar has six tabs with Time last', await ev(`[...document.querySelectorAll('#view-bar [data-view]')].filter((b)=>!b.classList.contains('hidden')).map((b)=>b.dataset.view).join()`) === 'board,calendar,gantt,map,graph,time');
    await setToday();
    const tapOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'nearest',inline:'nearest'})`);
      const p = await centre(sel);
      await tap(page, p.x, p.y);
    };
    await tapOn('#view-bar [data-view="time"]');
    check('phone: a tap on Time draws the view', await waitFor(READY, 10000));
    check('phone: the view ends above the bar', await ev(`document.getElementById('time-view').getBoundingClientRect().bottom<=document.getElementById('view-bar').getBoundingClientRect().top+1`));
    check('phone: the table scrolls inside the view, the page does not', await ev(`(()=>{const s=document.querySelector('#time-view .tv-scroll');return s.scrollWidth>s.clientWidth&&document.documentElement.scrollWidth<=window.innerWidth+1})()`));
    check('phone: the first column stays pinned', await ev(`getComputedStyle(document.querySelector('#time-view .tv-rowhead')).position`) === 'sticky');
    await tapOn('#time-view .tv-day[data-day="2026-10-14"]');
    check('phone: a day\'s header goes to Audit and draws that day', await waitFor(`${AUDIT}&&/Wed 14 Oct/.test(${ledgerHead})`, 4000), await ev(ledgerHead));
    await open('/', 'plan');
    check('phone: with the switch off the bar has five tabs', await boardReady() && await ev(`[...document.querySelectorAll('#view-bar [data-view]')].filter((b)=>!b.classList.contains('hidden')&&getComputedStyle(b).display!=='none').map((b)=>b.dataset.view).join()`) === 'board,calendar,gantt,map,graph');
  },
};
