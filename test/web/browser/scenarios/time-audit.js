'use strict';
// The Time view's Audit part, on the time board, at the desk and on a 390 px phone. The page's today is set to Thu 15 Oct
// 2026 at 10:30, so the iteration zephyr-2 (12 to 23 Oct) is the range. What needs a look there: two loose notes (the
// standup on the 12th and the inbox on the 15th), a note outside work time (03:45 on the 13th) and three notes that
// filling stretched past 2 hours (card 7 and card 15 on the 12th, card 22 on the 14th). The warnings list the four, the
// loose notes are listed with Assign to a card and Don't count, and the day's ledger says where each number came from.
// A click on a listed note opens the notes palette on its card (a loose note where such notes live) with that note
// selected. It's fine and Don't count save through the view's own save, say what they did to the day's total and
// are undone from the toast; Already looked at lists them with Put back. A day's header in Summary opens that day.
// The badge on the Audit button counts what needs a look. On the phone it is a list.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): state, localTodayStr, renderBoard,
// timeUi, notesUi.

const { tap } = require('../steps');

const TODAY = '2026-10-15';
const SHOWN = (id) => `(()=>{const e=document.getElementById('${id}');return !!e&&!e.classList.contains('hidden')})()`;
const SUMMARY = `${SHOWN('time-view')}&&document.querySelectorAll('#time-view .tv-table .tv-row').length>0`;
const AUDIT = `${SHOWN('time-view')}&&!!document.querySelector('#time-view .tv-audit')`;
const clockAt = `window.kanbanDays.setClock(()=>new Date(2026,9,15,10,30,10))`;
const count = (sel) => `document.querySelectorAll(${JSON.stringify(`#time-view ${sel}`)}).length`;
const badge = `(()=>{const b=document.querySelector('#time-view .tv-part[data-part="audit"] .tv-badge');return b?b.textContent:''})()`;
const toastText = `document.getElementById('toast').textContent`;
const ledgerHead = `(document.querySelector('#time-view .tv-aud-ledger .tv-aud-head')||{textContent:''}).textContent`;
const within = (scope, text) => `[...document.querySelectorAll(${JSON.stringify(`#time-view ${scope}`)})].find((e)=>e.textContent.includes(${JSON.stringify(text)}))`;
const palette = `${SHOWN('notes-palette')}`;

module.exports = {
  name: 'time-audit',
  board: 'time',
  timeoutMs: 100000,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, key, check } = page;
    const clickEl = async (expr) => {
      const p = await ev(`(()=>{const e=${expr};if(!e)return null;e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      if (!p) throw new Error(`nothing matches ${expr}`);
      await click(p.x, p.y);
    };
    const clickOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center',inline:'nearest'})`);
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const boardReady = (ms = 10000) => waitFor(`document.querySelectorAll('#board .card-el').length>5`, ms);
    const onToday = async () => {
      await ev(`(()=>{localTodayStr=()=>${JSON.stringify(TODAY)};${clockAt};timeUi.range=null;renderBoard();return true})()`);
    };
    const closePalette = async () => {
      for (let i = 0; i < 3 && await ev(palette); i++) { await key('Escape'); await waitFor(`!${palette}`, 800); }
      return waitFor(`!${palette}`, 3000);
    };
    const notesOf = (text) => `state.logbook.notes.filter((n)=>n.note.includes(${JSON.stringify(text)}))`;

    await open('/?view=board');
    check('time-audit: the Board draws', await boardReady());
    await onToday();
    await clickOn('#time-toggle-btn');
    check('time-audit: the Time view draws, with Audit beside Summary and Calendar', await waitFor(SUMMARY, 10000) && await ev(`!!document.querySelector('#time-view .tv-part[data-part="audit"]')`));
    check('time-audit: the Audit button carries what needs a look in the range', await ev(badge) === '6', await ev(badge));
    await clickOn('#time-view .tv-part[data-part="audit"]');
    check('time-audit: Audit draws', await waitFor(AUDIT, 6000));
    check('time-audit: a button for each day of the range', await ev(count('.tv-aud-day')) === 12, String(await ev(count('.tv-aud-day'))));
    check('time-audit: it opens on the first day with a look', await ev(count('.tv-aud-day.active')) === 0 && /Mon 12 Oct/.test(await ev(ledgerHead)), await ev(ledgerHead));
    check('time-audit: a day with looks shows how many', await ev(`document.querySelector('#time-view .tv-aud-day[data-day="2026-10-12"] .tv-badge').textContent`) === '3');
    check('time-audit: four warnings and two loose notes', await ev(count('.tv-aud-warnings .tv-aud-item')) === 4 && await ev(count('.tv-aud-loose-box .tv-aud-item')) === 2, `${await ev(count('.tv-aud-warnings .tv-aud-item'))} ${await ev(count('.tv-aud-loose-box .tv-aud-item'))}`);
    check('time-audit: a warning says when, which card and why', await ev(`${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}.querySelector('.tv-aud-note').textContent`) === 'Tue 13 Oct 03:45 · #7 Replace the flaky vendor sdk · outside work time' || /Tue 13 Oct 03:45 · #7 .* · outside work time/.test(await ev(`${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}.querySelector('.tv-aud-note').textContent`)));
    check('time-audit: a stretched note says so and how much it was filled', /stretched past 2h/.test(await ev(`${within('.tv-aud-warnings .tv-aud-item', 'started on the schema port')}.textContent`)) && /Filled 2h30m, 10:30 to 12:00 and 13:00 to 14:00, up to the next note at 14:00\./.test(await ev(`${within('.tv-aud-warnings .tv-aud-item', 'started on the schema port')}.textContent`)));
    check('time-audit: the ledger says where each number came from', /Written duration, 1h30m\./.test(await ev(`${within('.tv-aud-line', 'outlined the cutover plan')}.textContent`)) && /Filled 3h, 14:00 to 17:00, stopped by the end of work time, 17:00\./.test(await ev(`${within('.tv-aud-line', 'looked at the invoice rounding')}.textContent`)));

    // --- a click on a note opens the palette on it -----------------------------------------------------------------
    await clickEl(`${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}.querySelector('.tv-aud-note')`);
    check('time-audit: a click on a warning opens the notes palette on its card', await waitFor(`${palette}&&notesUi.sub&&notesUi.sub.kind==='card'&&String(notesUi.sub.id)==='7'`, 5000), await ev(`JSON.stringify(notesUi.sub)`));
    check('time-audit: with that note selected', await waitFor(`document.activeElement&&document.activeElement.classList.contains('np-note')&&document.activeElement.textContent.includes('vm patch window')`, 4000), await ev(`document.activeElement.className+' '+document.activeElement.textContent`));
    check('time-audit: Escape closes the palette', await closePalette());
    await clickEl(`${within('.tv-aud-loose-box .tv-aud-item', 'standup')}.querySelector('.tv-aud-note')`);
    check('time-audit: a loose note opens the palette where such notes live, on its day', await waitFor(`${palette}&&notesUi.sub&&notesUi.sub.kind==='none'&&document.activeElement.classList.contains('np-note')&&document.activeElement.textContent.includes('standup')`, 5000), await ev(`JSON.stringify(notesUi.sub)`));
    await closePalette();

    // --- It's fine, and its undo -----------------------------------------------------------------------------
    await clickEl(`${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}.querySelector('.tv-aud-fine')`);
    check('time-audit: It\'s fine says what it did to the day', await waitFor(`/^Marked as fine\\. Tue 13 Oct stays at 3h\\./.test(${toastText})`, 5000), await ev(toastText));
    check('time-audit: the warning leaves and the badge counts one less', await waitFor(`${badge}==='5'&&!${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}`, 5000), await ev(badge));
    check('time-audit: the note is kept as fine, its hours stay', await ev(`${notesOf('vm patch window')}[0].audit`) === 'fine' && await ev(`document.querySelector('#time-view .tv-aud-fold').textContent.includes('Already looked at (1)')`));
    await ev(`document.getElementById('toast').classList.add('hidden')`);
    await clickOn('#time-view .tv-aud-fold');
    check('time-audit: Already looked at lists it with Put back', await waitFor(`!!${within('.tv-aud-looked', 'vm patch window')}&&!!${within('.tv-aud-looked', 'vm patch window')}.querySelector('.tv-aud-back')`, 4000));
    await clickEl(`${within('.tv-aud-looked', 'vm patch window')}.querySelector('.tv-aud-back')`);
    check('time-audit: Put back brings the warning back', await waitFor(`${badge}==='6'&&!!${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}`, 5000) && await ev(`${notesOf('vm patch window')}[0].audit`) === null);
    await clickEl(`${within('.tv-aud-warnings .tv-aud-item', 'vm patch window')}.querySelector('.tv-aud-fine')`);
    await waitFor(`${badge}==='5'`, 5000);
    await clickOn('#toast .toast-undo');
    check('time-audit: Undo on the message puts the note back', await waitFor(`${badge}==='6'&&/Undone/.test(${toastText})`, 5000) && await ev(`${notesOf('vm patch window')}[0].audit`) === null);

    // --- Don't count -----------------------------------------------------------------------------------------
    await clickEl(`${within('.tv-aud-warnings .tv-aud-item', 'started on the schema port')}.querySelector('.tv-aud-ignore')`);
    check('time-audit: Don\'t count says what it did to the day\'s total, the cards the filter leaves (the archived card 19\'s 20m is outside the selection)', await waitFor(`/^Not counted\\. Mon 12 Oct goes from 7h15m to 4h45m\\./.test(${toastText})`, 5000), await ev(toastText));
    check('time-audit: the note is kept as not counted and the warning leaves', await waitFor(`${badge}==='5'`, 5000) && await ev(`${notesOf('started on the schema port')}[0].audit`) === 'ignored');
    check('time-audit: the ledger lists it as not counted, with Put back', await ev(`/Not counted: you chose Don't count\\./.test(${within('.tv-aud-line', 'started on the schema port')}.textContent)`) && await ev(`!!${within('.tv-aud-line', 'started on the schema port')}.querySelector('.tv-aud-back')`));
    await clickOn('#toast .toast-undo');
    check('time-audit: Undo counts the note again', await waitFor(`${badge}==='6'`, 5000) && await ev(`${notesOf('started on the schema port')}[0].audit`) === null);
    const cellOf7 = `(()=>{const r=document.querySelector('#time-view .tv-row[data-target="7"]');const i=[...document.querySelectorAll('#time-view .tv-day')].findIndex((b)=>b.dataset.day==='2026-10-12');return r&&r.children[i+1]?r.children[i+1].textContent:'none'})()`;
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(SUMMARY, 5000);
    const withIt = await ev(cellOf7);
    await clickOn('#time-view .tv-part[data-part="audit"]');
    await waitFor(AUDIT, 4000);
    await clickEl(`${within('.tv-aud-warnings .tv-aud-item', 'started on the schema port')}.querySelector('.tv-aud-ignore')`);
    await waitFor(`${badge}==='5'`, 5000);
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(SUMMARY, 5000);
    check('time-audit: the Summary has taken the hours out of the card', withIt.includes('2h30m') && await ev(cellOf7) === '', `${withIt} then ${await ev(cellOf7)}`);
    await clickOn('#time-view .tv-part[data-part="audit"]');
    await waitFor(AUDIT, 4000);
    await clickEl(`${within('.tv-aud-line', 'started on the schema port')}.querySelector('.tv-aud-back')`);
    check('time-audit: Put back on the ledger line counts it again', await waitFor(`${badge}==='6'`, 5000) && await ev(`${notesOf('started on the schema port')}[0].audit`) === null);

    // --- a loose note ----------------------------------------------------------------------------------------
    await clickEl(`${within('.tv-aud-loose-box .tv-aud-item', 'inbox')}.querySelector('.tv-aud-assign-btn')`);
    check('time-audit: Assign to a card opens the card picker with the focus in it', await waitFor(`document.activeElement&&document.activeElement.classList.contains('tv-aud-input')`, 4000));
    await send('Input.insertText', { text: '#7' });
    check('time-audit: the picker suggests cards', await waitFor(`document.querySelectorAll('#time-view .tv-aud-pick .combobox-item').length>0&&!document.querySelector('#time-view .tv-aud-pick .combobox-menu').hidden`, 4000));
    await clickOn('#time-view .tv-aud-pick .combobox-item');
    check('time-audit: a pick assigns the note and says so', await waitFor(`/^Assigned to #7 /.test(${toastText})&&${notesOf('inbox')}.length===1&&String(${notesOf('inbox')}[0].target)==='7'`, 5000), await ev(toastText));
    check('time-audit: it leaves the loose notes', await waitFor(`${count('.tv-aud-loose-box .tv-aud-item')}===1&&${badge}==='5'`, 5000));
    await clickOn('#toast .toast-undo');
    check('time-audit: Undo gives the note no card again', await waitFor(`${count('.tv-aud-loose-box .tv-aud-item')}===2&&${notesOf('inbox')}[0].target===''`, 5000));
    await clickEl(`${within('.tv-aud-loose-box .tv-aud-item', 'standup')}.querySelector('.tv-aud-ignore')`);
    check('time-audit: a loose note is not counted from its own row', await waitFor(`/^Not counted\\. Mon 12 Oct goes from 7h15m to 7h\\./.test(${toastText})&&${badge}==='5'`, 5000), await ev(toastText));
    await clickOn('#toast .toast-undo');
    await waitFor(`${badge}==='6'`, 5000);
    await clickEl(`${within('.tv-aud-loose-box .tv-aud-item', 'inbox')}.querySelector('.tv-aud-assign-btn')`);
    await waitFor(`document.activeElement&&document.activeElement.classList.contains('tv-aud-input')`, 4000);
    await key('Escape');
    check('time-audit: Escape leaves the picker without assigning', await waitFor(`!document.querySelector('#time-view .tv-aud-input')`, 4000) && await ev(`${notesOf('inbox')}[0].target`) === '');

    // --- a day ----------------------------------------------------------------------------------------------
    await clickOn('#time-view .tv-aud-day[data-day="2026-10-14"]');
    check('time-audit: a day button draws that day\'s ledger', await waitFor(`/Wed 14 Oct/.test(${ledgerHead})&&!!${within('.tv-aud-line', 'iteration planning')}`, 5000), await ev(ledgerHead));
    const itemDays = `[...new Set([...document.querySelectorAll('#time-view .tv-aud-item')].map((e)=>e.dataset.day))].join()`;
    check('time-audit: the lists hold that day only, and say which', await ev(itemDays) === '2026-10-14' && /^Needs a look, Wed 14 Oct · 1/.test(await ev(`document.querySelector('#time-view .tv-aud-warnings .tv-aud-head').textContent`)), await ev(itemDays));
    check('time-audit: the Audit button still counts the whole range', await ev(badge) === '6', await ev(badge));
    await clickOn('#time-view .tv-aud-day[data-day="2026-10-14"]');
    check('time-audit: pressed again, the lists hold every day', await waitFor(`${count('.tv-aud-item')}===6&&${count('.tv-aud-day.active')}===0`, 5000), await ev(itemDays));
    await clickOn('#time-view .tv-aud-day[data-day="2026-10-16"]');
    check('time-audit: a day with nothing to look at says so', await waitFor(`${count('.tv-aud-item')}===0&&/Nothing needs a look on this day/.test(document.querySelector('#time-view .tv-aud-warnings').textContent)`, 5000));
    await clickOn('#time-view .tv-aud-all');
    check('time-audit: Show every day brings the lists back', await waitFor(`${count('.tv-aud-item')}===6`, 5000));
    await clickOn('#time-view .tv-aud-day[data-day="2026-10-14"]');
    await waitFor(`/Wed 14 Oct/.test(${ledgerHead})`, 5000);
    await clickEl(`${within('.tv-aud-line', 'iteration planning')}.querySelector('.tv-aud-note')`);
    check('time-audit: a group\'s note opens the palette on the group', await waitFor(`${palette}&&notesUi.sub&&notesUi.sub.kind==='group'&&document.activeElement.textContent.includes('iteration planning')`, 5000), await ev(`JSON.stringify(notesUi.sub)`));
    await closePalette();
    await clickOn('#time-view .tv-part[data-part="summary"]');
    await waitFor(SUMMARY, 5000);
    await clickOn('#time-view .tv-day[data-day="2026-10-13"]');
    check('time-audit: a day\'s header in Summary opens that day in Audit', await waitFor(`${AUDIT}&&/Tue 13 Oct/.test(${ledgerHead})`, 5000), await ev(ledgerHead));
    check('time-audit: the filled-through note of that day says it stops at the next note', /Filled 1h30m, 09:30 to 11:00, up to the next note at 11:00\./.test(await ev(`${within('.tv-aud-line', 'agent ran')}.textContent`)));

    // --- a phone ---------------------------------------------------------------------------------------------
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await open('/?view=board');
    check('phone: the Board draws', await boardReady());
    await onToday();
    const tapOn = async (sel) => {
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center',inline:'nearest'})`);
      const p = await centre(sel);
      await tap(page, p.x, p.y);
    };
    await tapOn('#view-bar [data-view="time"]');
    check('phone: the Time view draws, on the part it was left on', await waitFor(`${SHOWN('time-view')}&&!!document.querySelector('#time-view .tv-part[data-part="audit"]')`, 10000));
    await tapOn('#time-view .tv-part[data-part="audit"]');
    check('phone: Audit is a list', await waitFor(`${AUDIT}&&${count('.tv-aud-warnings .tv-aud-item')}===4`, 6000));
    check('phone: the page does not scroll sideways', await ev(`document.documentElement.scrollWidth<=window.innerWidth+1&&document.getElementById('time-view').scrollWidth<=document.getElementById('time-view').clientWidth+1`));
    check('phone: the day strip scrolls inside itself', await ev(`(()=>{const s=document.querySelector('#time-view .tv-aud-strip');return s.scrollWidth>s.clientWidth})()`));
    await tapOn(`${'#time-view .tv-aud-day[data-day="2026-10-15"]'}`);
    check('phone: a tap on a day draws its ledger', await waitFor(`/Thu 15 Oct/.test(${ledgerHead})`, 5000));
    await tapOn('#time-view .tv-aud-loose-box .tv-aud-ignore');
    check('phone: a tap on Don\'t count saves and says so', await waitFor(`/^Not counted\\./.test(${toastText})`, 5000), await ev(toastText));
  },
};
