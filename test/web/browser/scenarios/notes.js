'use strict';
// The notes palette, on the notes board (the plan board with a logbook: notes on cards 7, 22
// and 3 and on nothing) and, for the board that keeps no logbook, the plan board. The count a
// card with notes wears opens its notes, newest day first, each with its time (and its author
// when it is not the human); the filter field narrows them and leaves the note box alone. n on
// the hovered card, on the one selected card and on nothing, and the right-click Add note...,
// open the palette aimed at a card, and with nothing aimed at it starts on no card.
// Enter writes the note at the time field's time, keeps the palette open and clears the box;
// Shift+Enter starts a new line; a leading HH:MM, the untimed tick and a leading - each set the
// time, and the preview line says exactly what Enter will write; a duration picked from its menu makes a
// range (listed as 08:05–08:50), or with the untimed tick a length (listed as 45m), and a leading 45m, 09:00-10:30 or - 20m types one; e shows and fixes a note's duration in the edit row; a bare #22 then Enter aims the
// palette at that card and Backspace on the empty box clears the chip. Ctrl+F in an empty note box with
// no card aimed puts # there, and the id typed after it narrows the list to that card until the # is
// erased; a #id typed by hand narrows nothing, and with a draft in the box Ctrl+F leaves it alone. e, a and d d work on a
// listed note: edit its text and time, assign it to another card, delete it. Keys typed in the
// palette reach none of the board's own shortcuts, and Esc closes it from the filter field too. The
// subject row's date and card picker retarget the note (a note written to another day lands in that
// day's file), and the range row limits the list to a day, 3 days, a week or a month: a card opens
// on All and still lists its notes from several days.
// e with a card's details open opens its edit form with the focus in the title, and the palette over the details keeps its e, on a note row too. Esc and Ctrl+S in that form return to the details; a New card form closes to the board.
// With no logbook line nothing shows and n says why. Each step waits on the page, never on a fixed
// sleep.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// state, selectedIds, hoveredId, noteClock, toast (the page's #toast element, by its id).

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const PAL_GONE = `!${PAL}||${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(`#notes-palette ${sel}`)})`;
// The subject: the card picker, as long as the clear button beside it shows (the palette is aimed at something).
const CHIP = `(()=>{const x=${q('.np-chip-x')};return x&&!x.hidden?${q('.np-pick-input')}.value:''})()`;
const PREVIEW = `${q('.np-prev-text')}.textContent`;
const BOX = `${q('.np-input')}.value`;
const SECTIONS = `[...document.querySelectorAll('#notes-palette .np-ngroup')].map((g)=>[g.dataset.day,g.dataset.target,g.querySelectorAll('.np-note').length].join('|'))`;
const ROW_TEXTS = `[...document.querySelectorAll('#notes-palette .np-note')].map((r)=>r.querySelector('.np-note-text').textContent)`;
const TODAY = `(()=>{const d=new Date();const p=(n)=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())})()`;
const NOTES = `state.logbook.notes`;
const notesOf = (target) => `${NOTES}.filter((n)=>n.target===${JSON.stringify(target)}).map((n)=>[n.day===${TODAY}?'today':n.day,n.at,n.by,n.note].join('|')).sort()`;

module.exports = {
  name: 'notes',
  board: 'notes',
  alsoBoards: ['plan'],
  timeoutMs: 100000,
  async run(page) {
    const { send, sleep, ev, open, waitFor, centre, click, mouse, key, rightClick, check, shot } = page;
    const boardReady = (ms) => waitFor(`document.querySelectorAll('#board .card-el').length>20`, ms || 10000);
    const palUp = (ms) => waitFor(PAL_UP, ms || 3000);
    const setBox = (text) => ev(`(()=>{const i=${q('.np-input')};i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    const setTime = (text) => ev(`(()=>{const i=${q('.np-time')};i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    const preview = () => ev(PREVIEW);
    const chip = () => ev(CHIP);
    const hoverCard = async (id) => {
      const p = await centre(`#board .card-el[data-id="${id}"] .card-title`);
      await mouse('mouseMoved', p.x, p.y, { button: 'none', clickCount: 0 });
      return waitFor(`hoveredId===${JSON.stringify(id)}`, 2000);
    };
    // Esc clears a card chip before it closes the palette: press it until the palette is gone.
    const closePalette = async () => {
      for (let i = 0; i < 3; i++) {
        await key('Escape');
        if (await waitFor(PAL_GONE, i < 2 ? 700 : 2500)) return true;
      }
      return false;
    };
    const noteCount = (id) => ev(`(()=>{const b=document.querySelector('#board .card-el[data-id="${id}"] .card-notes');return b?b.textContent:null})()`);
    const focusedRow = () => ev(`!!document.activeElement&&document.activeElement.classList.contains('np-note')`);
    const rowTextFocused = () => ev(`document.activeElement.querySelector('.np-note-text').textContent`);
    const written = (target, text) => waitFor(`${NOTES}.some((n)=>n.target===${JSON.stringify(target)}&&n.note===${JSON.stringify(text)})`, 4000);

    // --- the board that keeps no logbook: nothing shows, and n says why -------------------------------------
    await open('/?view=board', 'plan');
    check('plan: the board is drawn', await boardReady());
    check('plan: the payload carries no logbook and no card wears a note count', await ev(`state.logbook===null&&document.querySelectorAll('.card-notes').length===0`));
    await key('n');
    check('plan: n says the logbook is off and builds no palette', await waitFor(`/logbook/.test(document.getElementById('toast').textContent)&&!document.getElementById('toast').classList.contains('hidden')`, 2500) && await ev(`!document.getElementById('notes-palette')`));
    await rightClick('#board .card-el[data-id="7"]');
    check('plan: the card menu has no Add note entry', await waitFor(`!document.getElementById('context-menu').classList.contains('hidden')`, 2500) && await ev(`document.getElementById('ctx-note').classList.contains('hidden')`));
    await key('Escape');

    // --- the count on a card opens its notes -----------------------------------------------------------------
    await open('/?view=board');
    check('notes: the board is drawn with its logbook', await boardReady() && await ev(`state.logbook&&state.logbook.notes.length===6`));
    check('notes: the cards with notes wear their count and no other does', await waitFor(`[...document.querySelectorAll('#board .card-notes')].map((b)=>b.closest('.card-el').dataset.id+':'+b.textContent).sort().join()==='22:1,3:1,7:3'`, 4000));
    const count = await centre('#board .card-el[data-id="7"] .card-notes');
    await click(count.x, count.y);
    check('notes: a click on the count opens the palette aimed at that card', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    check('notes: its notes are listed newest day first', JSON.stringify(await ev(SECTIONS)) === JSON.stringify(['2026-10-15|7|2', '2026-10-14|7|1']), await ev(SECTIONS));
    await shot('palette-on-card');
    check('notes: each note shows its time and its author, the human\'s too', await ev(`${q('.np-ngroup .np-note')}.textContent.startsWith('14:10')&&[...document.querySelectorAll('#notes-palette .np-note-by')].map((b)=>b.textContent).join()==='@afk,@human,@human'&&document.querySelector('#notes-palette .np-note-time.untimed').textContent==='untimed'`));
    check('notes: with no time given the time field starts on Now', await ev(`${q('.np-time')}.value`) === 'Now');

    // --- the filter narrows the list and leaves the note box alone -------------------------------------------
    await setBox('half-typed note');
    await ev(`(()=>{const f=${q('.np-filter')};f.value='enum';f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    check('notes: the filter narrows the list to the notes that match', await waitFor(`${ROW_TEXTS}.length===1&&${ROW_TEXTS}[0].includes('enum renames')`, 2500), await ev(ROW_TEXTS));
    check('notes: and the note box keeps what was typed', await ev(BOX) === 'half-typed note');
    await ev(`(()=>{const f=${q('.np-filter')};f.value='';f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    check('notes: clearing the filter brings every note back', await waitFor(`${ROW_TEXTS}.length===3`, 2500));
    check('notes: Esc closes the palette', await closePalette());

    // --- n on the hovered card, the selected card, and on nothing -------------------------------------------
    check('notes: the pointer rests on card 22', await hoverCard('22'));
    await key('n');
    check('notes: n opens the palette on the hovered card', await palUp() && await chip() === '#22 Cut over the data layer', await chip());
    await closePalette();
    await ev(`document.body.focus()`);
    await mouse('mouseMoved', 5, 5, { button: 'none', clickCount: 0 });
    check('notes: the pointer leaves the cards', await waitFor(`hoveredId===null`, 2000));
    const three = await centre('#board .card-el[data-id="3"] .card-title');
    await click(three.x, three.y, { modifiers: 2 });
    check('notes: card 3 is the one selected card', await waitFor(`[...selectedIds].join()==='3'`, 2500));
    await mouse('mouseMoved', 5, 5, { button: 'none', clickCount: 0 });
    await key('n');
    check('notes: n opens the palette on the one selected card when none is hovered', await palUp() && await chip() === '#3 Write the cutover plan', await chip());
    await closePalette();

    // --- Enter writes at the time field's time and keeps the palette open ------------------------------------
    check('notes: the pointer rests on card 7', await hoverCard('7'));
    await key('n');
    check('notes: n aims the palette at card 7', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    await setTime('09:45');
    await setBox('renamed order_state');
    check('notes: the preview line says what Enter will write', await preview() === 'Note at 09:45 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: Enter writes the note at the time field\'s time into the card\'s day file', await written('7', 'renamed order_state') && (await ev(notesOf('7'))).some((n) => n === `today|09:45|@human|renamed order_state`), await ev(notesOf('7')));
    check('notes: the palette stays open, the box is empty and the new note is listed first', await ev(`${PAL_UP}&&${BOX}===''`) && await waitFor(`${ROW_TEXTS}[0]==='renamed order_state'`, 3000), await ev(ROW_TEXTS));
    check('notes: the card\'s count went up', await waitFor(`document.querySelector('#board .card-el[data-id="7"] .card-notes').textContent==='4'`, 3000));

    // --- the author switch and by:@handle narrow the list; a note written here stays ---------------------------
    const BY_BTNS = `[...document.querySelectorAll('#notes-palette .np-by-btn[data-by]')].map((b)=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':''))`;
    const setFilter = (text) => ev(`(()=>{const f=${q('.np-filter')};f.value=${JSON.stringify(text)};f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    // In the dock the switches are dropdowns (the toolbar is under 520px): a choice is the select's value and its change event.
    const choose = (sel, value) => ev(`(()=>{const s=${q(sel)};s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const pickBy = (by) => choose('.np-sel-by', by);
    const isRows = (texts, ms) => waitFor(`JSON.stringify(${ROW_TEXTS}.slice().sort())===${JSON.stringify(JSON.stringify(texts.slice().sort()))}`, ms || 2500);
    check('notes: the filter row holds an All, Human and AI switch, All pressed', JSON.stringify(await ev(BY_BTNS)) === JSON.stringify(['All*', 'Human', 'AI']), await ev(BY_BTNS));
    await pickBy('ai');
    check('notes: AI lists the notes of the other authors, and the note written here stays', await isRows(['schema diff reviewed, two enum renames left', 'renamed order_state']), await ev(ROW_TEXTS));
    await shot('palette-author-switch');
    check('notes: the pressed button follows', JSON.stringify(await ev(BY_BTNS)) === JSON.stringify(['All', 'Human', 'AI*']), await ev(BY_BTNS));
    await pickBy('human');
    check('notes: Human lists only the human authors\' notes', await waitFor(`${ROW_TEXTS}.length===3&&!${ROW_TEXTS}.some((t)=>t.includes('enum renames'))`, 2500), await ev(ROW_TEXTS));
    await pickBy('all');
    check('notes: All lists every note again', await waitFor(`${ROW_TEXTS}.length===4`, 2500));
    await setFilter('by:@afk');
    check('notes: by:@afk narrows to that handle, and the note written here stays', await isRows(['schema diff reviewed, two enum renames left', 'renamed order_state']), await ev(ROW_TEXTS));
    await setFilter('by:@afk nomatchword');
    check('notes: by:@afk with another filter word narrows by both, the fresh note still listed', await isRows(['renamed order_state']), await ev(ROW_TEXTS));
    await pickBy('human');
    await setFilter('by:@afk');
    check('notes: by:@afk with the Human switch lists no matching note, only the fresh one', await isRows(['renamed order_state']), await ev(ROW_TEXTS));
    await pickBy('all');
    await setFilter('');
    check('notes: the switch back on All with an empty filter lists every note', await waitFor(`${ROW_TEXTS}.length===4`, 2500));
    await ev(`${q('.np-input')}.focus()`);

    // --- Shift+Enter starts a new line -----------------------------------------------------------------------
    await setBox('first line');
    await key('Enter', { shift: true });
    check('notes: Shift+Enter starts a new line and writes nothing', await ev(BOX) === 'first line\n' && await ev(`${NOTES}.length===7`), await ev(BOX));
    await setBox('first line\nsecond line');
    await key('Enter');
    check('notes: Enter then writes both lines as one note', await written('7', 'first line\nsecond line'));
    check('notes: and the list shows the note on two lines', await waitFor(`${ROW_TEXTS}.includes('first line\\nsecond line')`, 3000), await ev(ROW_TEXTS));

    // --- the line's own time, the untimed tick and a leading dash -------------------------------------------
    await setBox('10:30 line time wins');
    check('notes: a leading HH:MM beats the time field and is cut from the text', await preview() === 'Note at 10:30 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: it is written at 10:30 with the text after it', await written('7', 'line time wins') && (await ev(notesOf('7'))).includes('today|10:30|@human|line time wins'));
    await ev(`(()=>{const u=${q('.np-untimed')};u.checked=true;u.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await setBox('ticked untimed');
    check('notes: the untimed tick makes an untimed note and the preview says so', await preview() === 'Untimed note on #7 Port the zephyr schema' && await ev(`${q('.np-time')}.disabled`), await preview());
    await key('Enter');
    check('notes: it is written with no time', await written('7', 'ticked untimed') && (await ev(notesOf('7'))).includes('today||@human|ticked untimed'));
    await ev(`(()=>{const u=${q('.np-untimed')};u.checked=false;u.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await setBox('- dashed untimed');
    check('notes: a leading dash makes an untimed note too', await preview() === 'Untimed note on #7 Port the zephyr schema', await preview());
    await setBox('25:00 not a time');
    check('notes: a time that is not a time is said, not written', await preview() === '25:00 is not a time; a time reads HH:MM.', await preview());
    await key('Enter');
    check('notes: Enter on it writes nothing', await ev(`${NOTES}.length===10`) && await ev(`${BOX}!==''`));
    await setBox('blocked by #22');
    check('notes: a mention later in the text stays text, and the note stays on the chip\'s card', (await preview()).endsWith('on #7 Port the zephyr schema'), await preview());
    await setBox('');

    // --- a bare mention aims the palette; Backspace clears the chip -------------------------------------------
    await setBox('#22');
    check('notes: a bare #22 previews the move, not a note', await preview() === 'Open #22 Cut over the data layer, then type the note', await preview());
    await key('Enter');
    check('notes: Enter aims the palette at card 22 and writes nothing', await waitFor(`${CHIP}==='#22 Cut over the data layer'`, 2500) && await ev(`${BOX}===''&&${NOTES}.length===10`), await chip());
    check('notes: card 22\'s notes are listed', JSON.stringify(await ev(SECTIONS)) === JSON.stringify(['2026-10-15|22|1']), await ev(SECTIONS));
    await key('Backspace');
    check('notes: Backspace on the empty box clears the chip', await waitFor(`${CHIP}===''`, 2500), await chip());
    check('notes: with no chip the notes written today are listed and the line names no card, not the card last noted', / on no card · type the note$/.test(await preview())&&!/last noted/.test(await preview()) && (await ev(SECTIONS))[0].startsWith(await ev(TODAY)), await preview());
    await setBox('#22 from the line');
    check('notes: a leading mention before the text aims that one note', /^Note at \d\d:\d\d on #22 Cut over the data layer$/.test(await preview()), await preview());
    await key('Enter');
    check('notes: it is written on card 22 with the mention cut from its text', await written('22', 'from the line'));

    // --- Ctrl+F in an empty note box with no card aimed puts # there, and an id narrows the list ---------------
    const TARGETS = `[...new Set([...document.querySelectorAll('#notes-palette .np-ngroup')].map((g)=>g.dataset.target))].sort().join()`;
    const BOX_CARET = `${q('.np-input')}.selectionStart+','+${q('.np-input')}.selectionEnd`;
    check('notes: with no card aimed the list holds the notes of cards 22 and 7', await waitFor(`${TARGETS}==='22,7'&&${CHIP}===''&&${BOX}===''`, 3000), await ev(TARGETS));
    const OLDER = `[...document.querySelectorAll('#notes-palette .np-note-text')].some((t)=>t.textContent==='an older note on 22')`;
    const older = await ev(`fetch('/api/notes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({day:'2026-01-05',target:'22',at:'09:00',note:'an older note on 22'})}).then((r)=>r.status)`);
    await ev(`(async()=>{await autoRefreshTick();})()`);
    check('notes: a note on card 22 from an earlier day is written and outside today\'s list', older === 201 && await written('22', 'an older note on 22') && !(await ev(OLDER)), older);
    await key('f', { ctrl: true });
    check('notes: Ctrl+F puts # in the empty note box with the caret after it and the list unchanged', await waitFor(`${BOX}==='#'&&${BOX_CARET}==='1,1'`, 2500) && await ev(TARGETS) === '22,7', await ev(BOX));
    await key('2');
    await key('2');
    check('notes: typing 22 narrows the list to card 22, as it is typed', await waitFor(`${BOX}==='#22'&&${TARGETS}==='22'`, 2500), await ev(TARGETS));
    check('notes: the narrowed list looks across every date, as Enter\'s aim does', await waitFor(OLDER, 2500));
    check('notes: the filter field is left alone', await ev(`${q('.np-filter')}.value===''`));
    await key('Backspace');
    await key('Backspace');
    await key('Backspace');
    check('notes: erasing the # puts the whole list back', await waitFor(`${BOX}===''&&${TARGETS}==='22,7'`, 2500) && !(await ev(OLDER)), await ev(TARGETS));
    await key('f', { ctrl: true });
    await key('2');
    await key('2');
    await key('Enter');
    check('notes: Enter on # and an id aims the palette at that card', await waitFor(`${CHIP}==='#22 Cut over the data layer'&&${BOX}===''`, 2500), await chip());
    await key('Backspace');
    check('notes: Backspace on the empty box clears the chip again', await waitFor(`${CHIP}===''`, 2500));
    await setBox('#22');
    check('notes: a #22 typed by hand, with no Ctrl+F, leaves the list whole', await ev(`${TARGETS}==='22,7'`), await ev(TARGETS));
    await setBox('');
    await setBox('a draft');
    await key('f', { ctrl: true });
    check('notes: with a draft in the box Ctrl+F leaves the draft untouched', await ev(`${BOX}==='a draft'&&${TARGETS}==='22,7'`), await ev(BOX));
    await setBox('');

    // --- e, a and d d on a listed note --------------------------------------------------------------------------
    check('notes: Esc closes the palette', await closePalette());
    check('notes: the pointer rests on card 7 again', await hoverCard('7'));
    await key('n');
    check('notes: n reopens it on card 7', await palUp() && await chip() === '#7 Port the zephyr schema');
    await key('ArrowDown');
    check('notes: the down arrow moves into the list, onto its first note', await waitFor(`document.activeElement.classList.contains('np-note')`, 2000) && await rowTextFocused() === 'line time wins', await rowTextFocused());
    await ev(`(()=>{const rows=[...document.querySelectorAll('#notes-palette .np-note')];rows.find((r)=>r.querySelector('.np-note-text').textContent==='line time wins').focus()})()`);
    check('notes: a listed note takes focus', await focusedRow() && await rowTextFocused() === 'line time wins');
    await key('i');
    check('notes: i typed on a note goes to the note box, not to the board\'s isolate key', await waitFor(`${BOX}==='i'`, 2500) && await ev(`!/i$/.test(document.getElementById('search-input').value)&&document.getElementById('isolate-switch').getAttribute('aria-checked')==='false'`), await ev(BOX));
    await setBox('');
    await ev(`[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent==='line time wins').focus()`);
    await key('e');
    await shot('before-edit');
    check('notes: e opens the note for editing, text and time', await waitFor(`!!${q('.np-edit-text')}&&${q('.np-edit-text')}.value==='line time wins'&&${q('.np-edit-time')}.value==='10:30'`, 2500));
    await ev(`(()=>{const x=${q('.np-edit-text')};x.value='line time lost';const t=${q('.np-edit-time')};t.value='11:05';x.focus()})()`);
    await key('Enter');
    check('notes: Enter saves the new text and the new time', await written('7', 'line time lost') && (await ev(notesOf('7'))).includes('today|11:05|@human|line time lost') && !(await ev(notesOf('7'))).some((n) => n.endsWith('|line time wins')), await ev(notesOf('7')));
    check('notes: the list shows the edited note and no form is left open', await waitFor(`${ROW_TEXTS}.includes('line time lost')&&!${q('.np-edit-text')}`, 3000));
    await ev(`[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent==='line time lost').focus()`);
    await key('a');
    await shot('assign-picker');
    check('notes: a opens the picker to move the note', await waitFor(`!!${q('.np-assign-input')}`, 2500));
    await ev(`(()=>{const i=${q('.np-assign-input')};i.value='cut over';i.dispatchEvent(new Event('input',{bubbles:true}));i.focus()})()`);
    check('notes: the picker offers the cards that match what is typed', await waitFor(`[...document.querySelectorAll('#notes-palette .np-assign-item')].some((o)=>o.textContent==='#22 Cut over the data layer')`, 2500));
    await ev(`(()=>{const i=${q('.np-assign-input')};i.value='22 cut';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await key('Enter');
    check('notes: Enter moves the note to card 22, in the same day', await written('22', 'line time lost') && (await ev(notesOf('22'))).includes('today|11:05|@human|line time lost') && !(await ev(notesOf('7'))).some((n) => n.endsWith('|line time lost')), await ev(notesOf('22')));
    check('notes: it leaves card 7\'s list', await waitFor(`!${ROW_TEXTS}.includes('line time lost')`, 3000));
    await ev(`[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent==='ticked untimed').focus()`);
    const before = await ev(`${NOTES}.length`);
    await key('d');
    check('notes: the first d only asks', await ev(`${q('.np-sure')}.textContent==='Sure?'`) && await ev(`${NOTES}.length`) === before);
    await key('d');
    check('notes: the second d deletes the note', await waitFor(`${NOTES}.length===${before - 1}&&!${NOTES}.some((n)=>n.note==='ticked untimed')`, 4000));
    check('notes: and focus stays in the list', await waitFor(`${PAL_UP}&&${PAL}.contains(document.activeElement)`, 2500));
    await closePalette();

    // --- right-click Add note... -----------------------------------------------------------------------------
    await rightClick('#board .card-el[data-id="3"]');
    check('notes: the card menu has an Add note entry for one card', await waitFor(`!document.getElementById('context-menu').classList.contains('hidden')&&!document.getElementById('ctx-note').classList.contains('hidden')`, 2500));
    await ev(`document.getElementById('ctx-note').click()`);
    check('notes: Add note opens the palette on that card and closes the menu', await palUp() && await chip() === '#3 Write the cutover plan' && await ev(`document.getElementById('context-menu').classList.contains('hidden')`), await chip());
    await ev(`document.activeElement.blur()`);
    check('notes: Esc closes the palette with focus outside it, and leaves the selection alone', await closePalette() && await ev(`[...selectedIds].join()==='3'`));

    // --- with nothing aimed at it, the palette starts on no card --
    await open('/?view=board');
    check('notes: the board is drawn again', await boardReady());
    await mouse('mouseMoved', 5, 5, { button: 'none', clickCount: 0 });
    await ev(`document.body.focus()`);
    await key('n');
    check('notes: n with nothing hovered or selected opens on no card, after a reload too', await palUp() && await chip() === '' && (await preview()).includes('on no card') && !/last noted/.test(await preview()), await preview());
    check('notes: the day\'s notes are listed when there is no chip', (await ev(SECTIONS)).length >= 1 && (await ev(SECTIONS)).every((s) => s.startsWith('20')));
    await closePalette();

    // --- Now is worked out when Enter is pressed, and a time the person typed stays -----------------------------
    await ev(`noteClock=()=>'10:11'`);
    check('notes: the pointer rests on card 7 again', await hoverCard('7'));
    await key('n');
    check('notes: the time field opens on Now', await palUp() && await ev(`${q('.np-time')}.value`) === 'Now');
    await ev(`noteClock=()=>'10:12'`);
    await setBox('followed the clock');
    check('notes: the preview says the time of now', await preview() === 'Note at 10:12 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: the note is written at the time of Enter, not the time the palette opened', await written('7', 'followed the clock') && (await ev(notesOf('7'))).includes('today|10:12|@human|followed the clock'), await ev(notesOf('7')));
    check('notes: and the field is still on Now after the write', await ev(`${q('.np-time')}.value`) === 'Now', await ev(`${q('.np-time')}.value`));
    await setTime('08:05');
    await ev(`noteClock=()=>'10:13'`);
    await setBox('typed a time');
    await key('Enter');
    check('notes: a note is written at the typed time', await written('7', 'typed a time') && (await ev(notesOf('7'))).includes('today|08:05|@human|typed a time'), await ev(notesOf('7')));
    check('notes: and a time the person typed stays after the write', await ev(`${q('.np-time')}.value`) === '08:05');

    // --- a duration picked in the palette makes a range, or with the untimed tick a length ------------------------
    // The duration menu: focus the field and choose a row, as the combobox's own rows are chosen (on mousedown).
    const pickDuration = async (length) => {
      await ev(`(()=>{const t=${q('.np-duration')};t.blur();t.focus()})()`);
      const rows = `[...document.querySelectorAll('.np-duration-menu .combobox-item')]`;
      if (!(await waitFor(`${rows}.some((r)=>r.textContent===${JSON.stringify(length)})`, 3000))) return false;
      await ev(`${rows}.find((r)=>r.textContent===${JSON.stringify(length)}).dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);
      return waitFor(`${q('.np-duration')}.value===${JSON.stringify(length)}`, 3000);
    };
    const rowOf = (text) => `[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent===${JSON.stringify(text)})`;
    const timeOf = (text) => `(()=>{const r=${rowOf(text)};return r?r.querySelector('.np-note-time').textContent:null})()`;
    // The label's text ends inside its own cell: the time column is wide enough for a range.
    const timeWhole = (text) => `(()=>{const t=${rowOf(text)}.querySelector('.np-note-time');const r=document.createRange();r.selectNodeContents(t);return r.getBoundingClientRect().right<=t.getBoundingClientRect().right+0.5})()`;
    check('notes: the duration field starts empty', await ev(`${q('.np-duration')}.value`) === '');
    check('notes: its menu offers 45m, which a pick puts in the field', await pickDuration('45m'));
    await setBox('logged a range');
    check('notes: the preview names the range Enter will write', await preview() === 'Note 08:05–08:50 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: the note is written with its time and its duration', await waitFor(`${NOTES}.some((n)=>n.note==='logged a range'&&n.at==='08:05'&&n.duration==='45m')`, 4000), await ev(notesOf('7')));
    check('notes: the list shows it as its range, whole in its time column', await waitFor(`${timeOf('logged a range')}==='08:05–08:50'`, 3000) && await ev(timeWhole('logged a range')), await ev(timeOf('logged a range')));
    await ev(`(()=>{const u=${q('.np-untimed')};u.checked=true;u.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    check('notes: the untimed tick keeps the duration', await ev(`${q('.np-duration')}.value`) === '45m' && !(await ev(`${q('.np-duration')}.disabled`)));
    await setBox('logged a length');
    check('notes: the preview names the length Enter will write', await preview() === 'Note 45m untimed on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: it is written with no time and its duration', await waitFor(`${NOTES}.some((n)=>n.note==='logged a length'&&n.at===null&&n.duration==='45m')`, 4000), await ev(notesOf('7')));
    check('notes: the list shows it as its length', await waitFor(`${timeOf('logged a length')}==='45m'`, 3000), await ev(timeOf('logged a length')));
    await shot('palette-durations');
    await ev(`(()=>{const u=${q('.np-untimed')};u.checked=false;u.dispatchEvent(new Event('change',{bubbles:true}));const d=${q('.np-duration')};d.value='';d.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await ev(`${q('.np-input')}.focus()`);

    // --- a duration typed before the note, and fixed in the edit row -------------------------------------------
    const noteWith = (text, at, duration) => `${NOTES}.some((n)=>n.note===${JSON.stringify(text)}&&n.at===${JSON.stringify(at)}&&n.duration===${JSON.stringify(duration)})`;
    const toastText = `document.getElementById('toast').textContent`;
    await setBox('45m typed a length');
    check('notes: a leading length is previewed as a range from the time field', await preview() === 'Note 08:05–08:50 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: it is written with the length, and the length is cut from the text', await waitFor(noteWith('typed a length', '08:05', '45m'), 4000), await ev(notesOf('7')));
    await setBox('09:00-10:30 typed a range');
    check('notes: a leading range is previewed with both its ends', await preview() === 'Note 09:00–10:30 on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: it is written as its start and a duration of 1h30m', await waitFor(noteWith('typed a range', '09:00', '1h30m'), 4000), await ev(notesOf('7')));
    await setBox('- 20m typed untimed length');
    check('notes: a leading - and a length is previewed as an untimed length', await preview() === 'Note 20m untimed on #7 Port the zephyr schema', await preview());
    await key('Enter');
    check('notes: it is written with no time and its duration', await waitFor(noteWith('typed untimed length', null, '20m'), 4000), await ev(notesOf('7')));
    await setBox('12:00-11:00 backwards');
    check('notes: a range that ends before it starts is refused in the preview', await preview() === '12:00-11:00: the end is not after the start.', await preview());
    await key('Enter');
    check('notes: Enter says so and writes nothing', await waitFor(`/the end is not after the start/.test(${toastText})`, 3000) && await ev(`!${NOTES}.some((n)=>n.note==='backwards')`), await ev(toastText));
    await setBox('');
    await ev(`${rowOf('typed a length')}.focus()`);
    await key('e');
    check('notes: e shows the note\'s duration beside its time, in the edit row', await waitFor(`!!${q('.np-edit-duration')}&&${q('.np-edit-time')}.value==='08:05'&&${q('.np-edit-duration')}.value==='45m'`, 2500));
    await ev(`(()=>{const d=${q('.np-edit-duration')};d.blur();d.focus()})()`);
    const EDIT_ITEMS = `[...document.querySelectorAll('.np-edit-duration-menu .combobox-item')]`;
    check('notes: its menu lists 15m to 4h under the field', await waitFor(`${EDIT_ITEMS}.length===16&&${EDIT_ITEMS}[0].textContent==='15m'&&${EDIT_ITEMS}[15].textContent==='4h'`, 3000)
      && await ev(`(()=>{const m=document.querySelector('.np-edit-duration-menu').getBoundingClientRect();const f=${q('.np-edit-duration')}.getBoundingClientRect();return m.top>=f.bottom-1&&Math.abs(m.left-f.left)<=2&&m.height>0})()`));
    await shot('edit-row-duration');
    await ev(`${EDIT_ITEMS}.find((r)=>r.textContent==='1h').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);
    check('notes: a pick puts the length in the field and closes the menu', await waitFor(`${q('.np-edit-duration')}.value==='1h'&&document.querySelector('.np-edit-duration-menu').hidden`, 3000));
    await key('Enter');
    check('notes: Enter saves the new duration, and the time and the text stay', await waitFor(noteWith('typed a length', '08:05', '1h'), 4000) && await waitFor(`!${q('.np-edit-text')}`, 3000), await ev(notesOf('7')));
    check('notes: the list reads the new range and the row leaves no menu on the page', await waitFor(`${timeOf('typed a length')}==='08:05–09:05'`, 3000) && await ev(`document.querySelectorAll('.np-edit-duration-menu').length===0`), await ev(timeOf('typed a length')));
    const editDuration = async () => {
      await ev(`${rowOf('typed a length')}.focus()`);
      await key('e');
      await waitFor(`!!${q('.np-edit-duration')}`, 2500);
      await ev(`${q('.np-edit-duration')}.focus()`);
      return waitFor(`${EDIT_ITEMS}.length>0&&!document.querySelector('.np-edit-duration-menu').hidden`, 3000);
    };
    check('notes: the row\'s duration menu opens when its field takes the focus', await editDuration());
    await key('ArrowDown');
    await key('Enter');
    check('notes: one Enter with the menu open saves the highlighted length', await waitFor(noteWith('typed a length', '08:05', '15m'), 4000) && await waitFor(`!${q('.np-edit-text')}`, 3000), await ev(notesOf('7')));
    await editDuration();
    await send('Input.insertText', { text: '1h' });
    check('notes: a length typed keeps the menu open on the lengths it matches', await waitFor(`${q('.np-edit-duration')}.value==='1h'&&!document.querySelector('.np-edit-duration-menu').hidden`, 3000), await ev(`${q('.np-edit-duration')}.value`));
    await key('Enter');
    check('notes: one Enter with the menu open saves the length typed', await waitFor(noteWith('typed a length', '08:05', '1h'), 4000) && await waitFor(`!${q('.np-edit-text')}`, 3000), await ev(notesOf('7')));
    const EDIT_MENU_HIDDEN = `document.querySelector('.np-edit-duration-menu').hidden`;
    await editDuration();
    await ev(`${q('.np-body')}.dispatchEvent(new Event('scroll'))`);
    check('notes: a scroll of the list closes the row\'s duration menu', await waitFor(EDIT_MENU_HIDDEN, 2000));
    await ev(`(()=>{const d=${q('.np-edit-duration')};d.blur();d.focus()})()`);
    check('notes: the field taking the focus again opens its menu again', await waitFor(`!${EDIT_MENU_HIDDEN}`, 2000));
    // A tall block above the rows pushes the field out of the list's view with no scroll (anchoring off).
    await ev(`(()=>{const b=${q('.np-body')};window.__npScrolls=0;b.addEventListener('scroll',()=>{window.__npScrolls+=1});b.style.overflowAnchor='none';const s=document.createElement('div');s.id='np-push';s.style.height='3000px';b.prepend(s);return true})()`);
    check('notes: the field leaving the list\'s view closes the menu, with no scroll', await waitFor(EDIT_MENU_HIDDEN, 3000) && await ev(`window.__npScrolls===0`), await ev(`window.__npScrolls`));
    await ev(`(()=>{document.getElementById('np-push').remove();${q('.np-body')}.style.overflowAnchor='';return true})()`);
    await key('Escape');
    await waitFor(`!${q('.np-edit-text')}`, 2000);
    await ev(`${rowOf('typed a length')}.focus()`);
    await key('e');
    check('notes: e shows the new duration', await waitFor(`!!${q('.np-edit-duration')}&&${q('.np-edit-duration')}.value==='1h'`, 2500));
    await ev(`(()=>{const d=${q('.np-edit-duration')};d.value='';d.dispatchEvent(new Event('input',{bubbles:true}));${q('.np-edit-text')}.focus()})()`);
    await key('Enter');
    check('notes: clearing the duration and saving makes the note a point in time again', await waitFor(noteWith('typed a length', '08:05', null), 4000) && await waitFor(`${timeOf('typed a length')}==='08:05'`, 3000), await ev(notesOf('7')));
    await ev(`${rowOf('typed untimed length')}.focus()`);
    await key('e');
    check('notes: a length with no time shows its duration and an empty time', await waitFor(`!!${q('.np-edit-duration')}&&${q('.np-edit-time')}.value===''&&${q('.np-edit-duration')}.value==='20m'`, 2500));
    await ev(`(()=>{const d=${q('.np-edit-duration')};d.value='soon';d.dispatchEvent(new Event('input',{bubbles:true}));${q('.np-edit-text')}.focus()})()`);
    await key('Enter');
    check('notes: a duration that is no length is said and the row stays open', await waitFor(`/soon is not a duration/.test(${toastText})`, 3000) && await ev(`!!${q('.np-edit-text')}&&${NOTES}.some((n)=>n.note==='typed untimed length'&&n.duration==='20m')`), await ev(toastText));
    await key('Escape');
    check('notes: Esc leaves the edit row and nothing of its menu stays on the page', await waitFor(`!${q('.np-edit-text')}&&document.querySelectorAll('.np-edit-duration-menu').length===0`, 3000));
    await ev(`${rowOf('typed untimed length')}.focus()`);
    await key('e');
    await waitFor(`!!${q('.np-edit-time')}`, 2500);
    let tp = await centre('#notes-palette .np-edit-time');
    await click(tp.x, tp.y);
    const TIME_ITEMS = `[...document.querySelectorAll('.np-edit-time-menu .combobox-item')]`;
    check('notes: the time field of the edit row opens the time menu under it, Now first', await waitFor(`${TIME_ITEMS}.length===97&&${TIME_ITEMS}[0].textContent==='Now'&&${TIME_ITEMS}[1].textContent==='00:00'`, 3000)
      && await ev(`(()=>{const m=document.querySelector('.np-edit-time-menu').getBoundingClientRect();const f=${q('.np-edit-time')}.getBoundingClientRect();return m.top>=f.bottom-1&&Math.abs(m.left-f.left)<=2&&m.height>0})()`));
    await shot('edit-row-time');
    tp = await centre('.np-edit-time-menu .combobox-item');
    await click(tp.x, tp.y);
    check('notes: picking Now puts Now in the field and closes the menu', await waitFor(`${q('.np-edit-time')}.value==='Now'&&document.querySelector('.np-edit-time-menu').hidden`, 3000), await ev(`${q('.np-edit-time')}.value`));
    await key('Enter');
    const CLOCK = await ev('noteClock()');
    const AT_CLOCK = `${NOTES}.some((n)=>n.note==='typed untimed length'&&n.duration==='20m'&&n.at===${JSON.stringify(CLOCK)})`;
    check('notes: Enter saves the note at the time of the clock, its length kept', await waitFor(AT_CLOCK, 4000) && await waitFor(`!${q('.np-edit-text')}&&document.querySelectorAll('.np-edit-time-menu').length===0`, 3000), await ev(notesOf('7')));
    await ev(`${rowOf('typed untimed length')}.focus()`);
    await key('e');
    await waitFor(`!!${q('.np-edit-time')}`, 2500);
    await ev(`(()=>{const t=${q('.np-edit-time')};t.value='';t.dispatchEvent(new Event('input',{bubbles:true}));${q('.np-edit-text')}.focus()})()`);
    await key('Enter');
    check('notes: a blank time saves the note untimed again', await waitFor(noteWith('typed untimed length', null, '20m'), 4000) && await waitFor(`!${q('.np-edit-text')}`, 3000), await ev(notesOf('7')));
    await ev(`${q('.np-input')}.focus()`);

    // --- the Grouped | Timeline switch-------------------------------------------------------------------------
    const LAYOUT_BTNS = `[...document.querySelectorAll('#notes-palette .np-layout-slot .np-by-btn')].map((b)=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':''))`;
    const pickLayout = (layout) => choose('.np-sel-layout', layout);
    check('notes: the filter row holds a Grouped and Timeline switch, Grouped pressed', JSON.stringify(await ev(LAYOUT_BTNS)) === JSON.stringify(['Grouped*', 'Timeline']), await ev(LAYOUT_BTNS));
    const rowsBefore = await ev(ROW_TEXTS);
    await pickLayout('timeline');
    check('notes: Timeline presses its button and lists the same notes', await waitFor(`JSON.stringify(${LAYOUT_BTNS})===${JSON.stringify(JSON.stringify(['Grouped', 'Timeline*']))}`, 2500) && (await ev(ROW_TEXTS)).length === rowsBefore.length, await ev(LAYOUT_BTNS));
    await shot('palette-timeline');
    check('notes: aimed at one card, each day of Timeline is headed with the name of the card, as Grouped is', await ev(`(()=>{const h=[...document.querySelectorAll('#notes-palette .np-tgroup .np-nhead')];return h.length>0&&h.every((x)=>{const l=x.querySelector('.np-nhead-label');return l&&l.textContent==='#7 Port the zephyr schema'})})()`), await ev(`[...document.querySelectorAll('#notes-palette .np-tgroup .np-nhead')].map((x)=>x.textContent)`));
    check('notes: it is a flat list, one block per day, newest day first', await ev(`(()=>{const g=[...document.querySelectorAll('#notes-palette .np-ngroup')];const days=g.map((x)=>x.dataset.day);return g.length>=2&&g.every((x)=>x.classList.contains('np-tgroup'))&&days.every((d,i)=>i===0||days[i-1]>d)})()`));
    check('notes: inside a day the timed notes come newest first and the untimed ones last', await ev(`[...document.querySelectorAll('#notes-palette .np-tgroup')].every((g)=>{const t=[...g.querySelectorAll('.np-note-time')].map((e)=>e.classList.contains('untimed')||!e.textContent.includes(':')?'':e.textContent.slice(0,5));return t.every((v,i)=>i===0||(t[i-1]===''?v==='':v===''||t[i-1]>=v))})`));
    const ROW1 = '#notes-palette .np-tgroup .np-note';
    const MENU = `document.querySelector('.np-menu')`;
    const MENU_ITEMS = `[...document.querySelectorAll('.np-menu button')].map((b)=>b.textContent)`;
    const hoverAt = async (sel) => { const p = await centre(sel); await mouse('mouseMoved', p.x, p.y, { button: 'none', clickCount: 0 }); };
    const menuItem = async (name) => { const p = await centre(`.np-menu button[data-act="${name}"]`); await click(p.x, p.y); };
    check('notes: with every note on card 7 a row names no card', await ev(`document.querySelectorAll('#notes-palette .np-note').length>0&&!document.querySelector('#notes-palette .np-note-card')`));
    await hoverAt(`${ROW1} .np-note-text`);
    check('notes: a row has no action buttons, not even with the pointer on it', await ev(`!document.querySelector('#notes-palette .np-act, #notes-palette .np-note-acts')`));
    check('notes: so the text runs to the right edge of the row', await ev(`(()=>{const r=document.querySelector(${JSON.stringify(ROW1)});const t=r.querySelector('.np-note-text').getBoundingClientRect();return r.getBoundingClientRect().right-t.right<=8})()`));
    await rightClick(`${ROW1} .np-note-text`);
    check('notes: a right-click on a row opens a menu of Edit, Assign, Day, Clone note and Delete', await waitFor(`!!${MENU}`, 2000) && JSON.stringify(await ev(MENU_ITEMS)) === JSON.stringify(['Edit', 'Assign…', 'Day…', 'Clone note', 'Delete']), await ev(MENU_ITEMS));
    await key('Escape');
    check('notes: Esc closes the menu and leaves the palette up, the focus back on the row', await waitFor(`!${MENU}`, 2000) && await ev(PAL_UP) && await ev(`document.activeElement===document.querySelector(${JSON.stringify(ROW1)})`));
    await rightClick(`${ROW1} .np-note-text`);
    await waitFor(`!!${MENU}`, 2000);
    await menuItem('remove');
    check('notes: Delete in the menu asks first, and the menu stays', await waitFor(`${MENU}&&${MENU}.querySelector('[data-act="remove"]').textContent==='Sure?'&&!!${q('.np-sure')}`, 2000));
    await key('Escape');
    await rightClick(`${ROW1} .np-note-text`);
    await waitFor(`!!${MENU}`, 2000);
    await menuItem('assign');
    check('notes: Assign in the menu opens the picker', await waitFor(`!${MENU}&&!!${q('.np-assign-input')}`, 2500));
    let p = await centre('#notes-palette .np-edit-cancel');
    await click(p.x, p.y);
    check('notes: Cancel puts the row back', await waitFor(`!${q('.np-assign-input')}&&!!document.querySelector(${JSON.stringify(ROW1)})`, 2500));
    await rightClick(`${ROW1} .np-note-text`);
    await waitFor(`!!${MENU}`, 2000);
    await menuItem('edit');
    check('notes: Edit in the menu opens the edit form', await waitFor(`!${MENU}&&!!${q('.np-edit-text')}`, 2500));
    p = await centre('#notes-palette .np-edit-cancel');
    await click(p.x, p.y);
    check('notes: and Cancel puts it back', await waitFor(`!${q('.np-edit-text')}`, 2500));
    await ev(`document.querySelector(${JSON.stringify(ROW1)}).focus()`);
    await key('ContextMenu');
    check('notes: the Menu key opens it on the focused row', await waitFor(`!!${MENU}`, 2000));
    await key('Escape');
    await ev(`document.querySelector(${JSON.stringify(ROW1)}).focus()`);
    await key('F10', { shift: true });
    check('notes: so does Shift+F10, and the arrows move through its entries', await waitFor(`!!${MENU}`, 2000) && await ev(`document.activeElement.textContent==='Edit'`));
    await key('ArrowDown');
    check('notes: the down arrow moves to Assign', await ev(`document.activeElement.textContent==='Assign…'`));
    await key('Escape');
    check('notes: Esc closes it again', await waitFor(`!${MENU}`, 2000));
    const TXT = `${ROW1} .np-note-text`;
    const openMenu = async (sel = TXT) => { await rightClick(sel); return waitFor(`!!${MENU}`, 2000); };
    const CARD_MENU_UP = `!document.getElementById('context-menu').classList.contains('hidden')`;
    const arrowReaches = async () => {
      await ev(`document.querySelector(${JSON.stringify(ROW1)}).focus()`);
      await key('ArrowDown');
      return waitFor(`(()=>{const r=[...document.querySelectorAll('#notes-palette .np-note')];return r.length>1&&document.activeElement===r[1]})()`, 2000);
    };
    await rightClick('#board .card-el');
    check('notes: the card menu is up to start', await waitFor(CARD_MENU_UP, 2000));
    await openMenu();
    check('notes: a right-click on a row closes the card menu: only one menu is open', await ev(`!!${MENU}&&!(${CARD_MENU_UP})`));
    await rightClick('#board .card-el');
    check('notes: and a right-click on a card closes the row menu', await waitFor(`!${MENU}&&${CARD_MENU_UP}`, 2000));
    await key('Escape');
    check('notes: Esc closes the card menu and leaves the palette up', await waitFor(`!(${CARD_MENU_UP})`, 2000) && await ev(PAL_UP));
    await openMenu();
    check('notes: a contextmenu on the menu itself (the Menu key on Windows) is kept from the browser, the menu staying', await ev(`(()=>{const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});document.querySelector('.np-menu button').dispatchEvent(e);return e.defaultPrevented&&!!${MENU}})()`));
    p = await centre('#notes-palette .np-prev');
    await click(p.x, p.y);
    check('notes: a click outside closes the menu', await waitFor(`!${MENU}`, 2000));
    check('notes: and a key then reaches the list', await arrowReaches());
    await openMenu();
    await key('Tab');
    check('notes: Tab closes the menu', await waitFor(`!${MENU}`, 2000));
    check('notes: and a key then reaches the list', await arrowReaches());
    await openMenu();
    await ev(`loadBoard()`);
    check('notes: a board refresh closes the menu', await waitFor(`!${MENU}`, 4000));
    check('notes: and a key then reaches the list', await arrowReaches());
    const SAC = `#notes-palette .np-note[data-sac="1"] .np-note-text`;
    const tagSac = (text) => ev(`(()=>{document.querySelectorAll('[data-sac]').forEach((e)=>e.removeAttribute('data-sac'));const r=[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent===${JSON.stringify(text)});if(r)r.setAttribute('data-sac','1');return !!r})()`);
    const sacrifice = async (text) => { await setBox(text); await key('Enter'); await written('7', text); await tagSac(text); };
    const openSac = async (text) => { await tagSac(text); return openMenu(SAC); };
    const DEL = `${MENU}.querySelector('[data-act="remove"]').textContent`;
    await sacrifice('sacrifice one');
    await openSac('sacrifice one');
    await menuItem('remove');
    check('notes: Delete in the menu says Sure? after one press', await waitFor(`${DEL}==='Sure?'`, 2000));
    await key('Escape');
    await openSac('sacrifice one');
    check('notes: reopened within the timeout it still says Sure?', await ev(`${DEL}==='Sure?'`));
    await menuItem('remove');
    check('notes: and one press then deletes the note', await waitFor(`!${NOTES}.some((n)=>n.note==='sacrifice one')`, 4000));
    await sacrifice('sacrifice two');
    await openSac('sacrifice two');
    await menuItem('remove');
    await waitFor(`${DEL}==='Sure?'`, 2000);
    await key('Escape');
    check('notes: past the timeout the Sure? mark is gone', await waitFor(`!document.querySelector('#notes-palette .np-sure')`, 8000));
    await openSac('sacrifice two');
    check('notes: and the menu reads Delete again', await ev(`${DEL}==='Delete'`));
    await menuItem('remove');
    await menuItem('remove');
    check('notes: two presses delete the second note', await waitFor(`!${NOTES}.some((n)=>n.note==='sacrifice two')`, 4000));
    const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    p = await centre(TXT);
    await touch('touchStart', [{ x: p.x, y: p.y, id: 0 }]);
    check('notes: a long press on a row opens the menu', await waitFor(`!!${MENU}`, 3000));
    await touch('touchEnd', []);
    await ev(`${MENU}.dataset.seen='1'`);
    // The browser's own long press echoes: a contextmenu, and the lifted finger's mouse events where the menu sits.
    // They are fired here on purpose, so the check never depends on when the browser's gesture lands.
    await ev(`(()=>{const t=document.querySelector(${JSON.stringify(TXT)});const r=t.getBoundingClientRect();const o={bubbles:true,cancelable:true,clientX:r.left+5,clientY:r.top+5};t.dispatchEvent(new MouseEvent('contextmenu',o));t.dispatchEvent(new MouseEvent('mousedown',o));const m=${MENU};const b=m&&m.querySelector('[data-act="edit"]');if(b)b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));})()`);
    check('notes: and lifting the finger leaves it open, through the echo of the long press', await ev(`!!${MENU}&&${MENU}.dataset.seen==='1'&&!document.querySelector('#notes-palette .np-note.editing')`), await ev(`String(!!${MENU})`));
    await sleep(900);
    await ev(`document.querySelector(${JSON.stringify(TXT)}).dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);
    check('notes: once the echo is over a press elsewhere closes it', await waitFor(`!${MENU}`, 2000));
    // A press that moves, and a tap, run inside the page in one go, so the long press's timer can never fire between
    // their steps on a slow machine.
    const swipe = (dy, lift) => ev(`(()=>{const t=document.querySelector(${JSON.stringify(TXT)});const r=t.getBoundingClientRect();const x=r.left+5,y=r.top+5;const pt=(yy)=>new Touch({identifier:7,target:t,clientX:x,clientY:yy});t.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[pt(y)],targetTouches:[pt(y)],changedTouches:[pt(y)]}));if(${dy})t.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,cancelable:true,touches:[pt(y+${dy})],targetTouches:[pt(y+${dy})],changedTouches:[pt(y+${dy})]}));if(${lift})t.dispatchEvent(new TouchEvent('touchend',{bubbles:true,cancelable:true,touches:[],targetTouches:[],changedTouches:[pt(y+${dy})]}));})()`);
    await swipe(40, false);
    await sleep(900);
    check('notes: a press that moves opens no menu', await ev(`!${MENU}`));
    await swipe(0, true);
    await sleep(900);
    check('notes: a tap opens no menu either', await ev(`!${MENU}`));
    // A poll that lands under the finger: called here on purpose, before the menu opens and again after, so the check
    // never depends on when the 5-second poll falls in the run.
    p = await centre(TXT);
    await ev(`window.npPressed=document.querySelector(${JSON.stringify(TXT)})`);
    await touch('touchStart', [{ x: p.x, y: p.y, id: 0 }]);
    await ev(`notesOnBoard()`);
    check('notes: a board poll under the finger leaves the row it is pressing', await ev(`window.npPressed.isConnected`));
    check('notes: and the long press still opens the menu', await waitFor(`!!${MENU}`, 3000));
    await ev(`notesOnBoard()`);
    check('notes: a board poll with the finger still down leaves the menu', await ev(`!!${MENU}`));
    await touch('touchEnd', []);
    await sleep(900);
    await ev(`document.querySelector(${JSON.stringify(TXT)}).dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`);
    check('notes: and the lift still ends the echo, so a press elsewhere closes it', await waitFor(`!${MENU}`, 2000));
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await ev(`${q('.np-input')}.focus()`);
    await ev(`document.getElementById('notes-palette').style.width='360px'`);
    check('notes: a narrow list puts the text under the time', await waitFor(`(()=>{const r=document.querySelector(${JSON.stringify(ROW1)});const t=r.querySelector('.np-note-time').getBoundingClientRect();const x=r.querySelector('.np-note-text').getBoundingClientRect();return x.top>=t.bottom-1&&Math.abs(x.left-t.left)<=2})()`, 2500));
    await ev(`document.getElementById('notes-palette').style.width=''`);
    check('notes: and a wider list puts the text beside the time again', await waitFor(`(()=>{const r=document.querySelector(${JSON.stringify(ROW1)});const t=r.querySelector('.np-note-time').getBoundingClientRect();const x=r.querySelector('.np-note-text').getBoundingClientRect();return x.left>t.right})()`, 2500));
    await key('Escape');
    check('notes: Esc clears the chip', await waitFor(`${CHIP}===''`, 2500));
    await choose('.np-sel-range', 'all');
    check('notes: with notes on several cards each row names its card again, by id, with the title on hover', await waitFor(`(()=>{const c=[...document.querySelectorAll('#notes-palette .np-note')].map((r)=>r.querySelector('.np-note-card'));return c.length>1&&c.every(Boolean)&&new Set(c.map((e)=>e.textContent)).size>1&&c.every((e)=>e.textContent==='no card'||(e.textContent[0]==='#'&&e.textContent.indexOf(' ')<0)&&e.title.startsWith(e.textContent+' '))})()`, 2500), await ev(`[...document.querySelectorAll('#notes-palette .np-note-card')].map((e)=>e.textContent+'|'+e.title).join()`));
    await setBox('#7');
    await key('Enter');
    check('notes: a bare #7 aims the palette at card 7 again', await waitFor(`${CHIP}==='#7 Port the zephyr schema'`, 2500));
    await ev(`${q('.np-input')}.focus()`);
    await key('ArrowDown');
    check('notes: the down arrow still moves from the note box into the list', await waitFor(`document.activeElement.classList.contains('np-note')`, 2000));
    await ev(`(()=>{const f=${q('.np-filter')};f.value='enum';f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    check('notes: the filter narrows the flat list too', await waitFor(`${ROW_TEXTS}.includes('schema diff reviewed, two enum renames left')&&${ROW_TEXTS}.length<${rowsBefore.length}`, 2500), await ev(ROW_TEXTS)); // the notes written in this palette stay listed, as they do past any filter
    await ev(`${q('.np-filter')}.focus()`);
    check('notes: the filter field has the focus and holds its text', await ev(`document.activeElement===${q('.np-filter')}&&${q('.np-filter')}.value==='enum'`));
    check('notes: Esc in the filter field closes the palette at once, text and all', await closePalette());
    await open('/?view=board');
    check('notes: the board is drawn again after a reload', await boardReady());
    check('notes: the pointer rests on card 7 once more', await hoverCard('7'));
    await key('n');
    check('notes: the board remembers Timeline across a reload', await palUp() && JSON.stringify(await ev(LAYOUT_BTNS)) === JSON.stringify(['Grouped', 'Timeline*']), await ev(LAYOUT_BTNS));
    await pickLayout('grouped');
    check('notes: Grouped brings the sections back', await waitFor(`document.querySelectorAll('#notes-palette .np-tgroup').length===0&&document.querySelectorAll('#notes-palette .np-ngroup').length>=2`, 2500));
    await closePalette();

    // --- the card picker, the date and the range ---------------------------------------------------------------------
    const PICK = q('.np-pick-input');
    const DATE = q('.np-date');
    const PICK_MENU = `[...document.querySelectorAll('.np-pick-menu .combobox-item')].map((e)=>e.textContent)`;
    const RANGE_BTNS = `[...document.querySelectorAll('#notes-palette .np-range-slot .np-by-btn')].map((b)=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':''))`;
    const RANGE_LABEL = `document.querySelector('#notes-palette .np-range-label').textContent`;
    const DAYS = `[...document.querySelectorAll('#notes-palette .np-ngroup')].map((g)=>g.dataset.day)`;
    const pickRange = (mode) => choose('.np-sel-range', mode);
    const stepRange = async (dir) => { const p = await centre(`#notes-palette .np-range-step[data-step="${dir}"]`); await click(p.x, p.y); };
    const chooseCard = async (text) => {
      // A screenshot or any lost focus shuts the menu (the combobox closes on blur), and a focus that was never lost opens nothing: blur, then focus, and wait for the row to be drawn.
      await ev(`${PICK}.blur();${PICK}.focus()`);
      if (!(await waitFor(`[...document.querySelectorAll('.np-pick-menu .combobox-item')].some((x)=>x.textContent===${JSON.stringify(text)}&&x.getBoundingClientRect().width>0)`, 2500))) return false;
      const at = await ev(`(()=>{const e=[...document.querySelectorAll('.np-pick-menu .combobox-item')].find((x)=>x.textContent===${JSON.stringify(text)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      await mouse('mouseMoved', at.x, at.y, { button: 'none', clickCount: 0 });
      await click(at.x, at.y);
      return true;
    };
    check('notes: the pointer rests on card 7 for the picker', await hoverCard('7'));
    await key('n');
    check('notes: n opens the palette on card 7', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    check('notes: a card opens on All, so its notes from several days are all listed', JSON.stringify(await ev(RANGE_BTNS)) === JSON.stringify(['All*', 'Month', 'Week', '3 days', 'Day']) && (await ev(DAYS)).includes('2026-10-15') && (await ev(DAYS)).includes('2026-10-14'), JSON.stringify(await ev(DAYS)));
    check('notes: the date starts on Today, beside the time', await ev(`${DATE}.value`) === 'Today');
    check('notes: the picker names the card', await ev(`${PICK}.value`) === '#7 Port the zephyr schema');
    await setBox('kept text');
    check('notes: the picker\'s menu lists no card first and then the cards', await (async () => { await ev(`${PICK}.focus()`); return waitFor(`${PICK_MENU}[0]==='no card'&&${PICK_MENU}.includes('#22 Cut over the data layer')&&${PICK_MENU}.includes('#7 Port the zephyr schema')`, 2500); })(), JSON.stringify(await ev(PICK_MENU)));
    await shot('card-picker');
    check('notes: choosing #22 aims the palette at it, as a bare #22 and Enter does', await chooseCard('#22 Cut over the data layer') && await waitFor(`${CHIP}==='#22 Cut over the data layer'`, 2500), await chip());
    check('notes: the picker names the new card, the note box keeps what was typed, and card 22\'s notes are listed', await ev(`${PICK}.value`) === '#22 Cut over the data layer' && await ev(BOX) === 'kept text' && (await ev(SECTIONS)).includes('2026-10-15|22|1') && (await ev(SECTIONS)).every((g) => g.split('|')[1] === '22'), JSON.stringify(await ev(SECTIONS)));
    check('notes: and the preview line says the card', (await preview()).endsWith('on #22 Cut over the data layer'), await preview());
    await setBox('#7 the line wins');
    check('notes: a #7 typed at the start of the note wins over the picker, and the preview says so', (await preview()).endsWith('on #7 Port the zephyr schema'), await preview());
    await setBox('kept text');
    await ev(`(()=>{const f=${PICK};f.focus();f.value='3';f.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await key('Enter');
    check('notes: a card id typed in the picker aims the palette on Enter, as a choice from its menu does', await waitFor(`${CHIP}==='#3 Write the cutover plan'`, 2500) && await ev(BOX) === 'kept text', await chip());
    check('notes: choosing no card makes the note about nothing', await chooseCard('no card') && await waitFor(`${PICK}.value==='no card'`, 2500) && (await preview()).endsWith('on no card'), await preview());
    await setBox('');
    await ev(`(()=>{const d=${DATE};d.value='2026-10-12';d.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await setBox('written to another day');
    check('notes: the preview names the day when it is not today', (await preview()).includes('Mon 12'), await preview());
    await key('Enter');
    check('notes: Enter writes the note to the day in the date field, in that day\'s file', await waitFor(`${NOTES}.some((n)=>n.day==='2026-10-12'&&n.target===''&&n.note==='written to another day'&&/2026\\.10\\.12/.test(n.file))`, 4000), JSON.stringify(await ev(`${NOTES}.filter((n)=>n.note==='written to another day')`)));
    check('notes: the date stays for the next note', await ev(`${DATE}.value`) === '2026-10-12');
    await ev(`(()=>{const u=${q('.np-untimed')};u.checked=true;u.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await setBox('no time on the same day');
    await key('Enter');
    check('notes: the untimed tick drops the time and keeps that day', await waitFor(`${NOTES}.some((n)=>n.day==='2026-10-12'&&!n.at&&n.note==='no time on the same day')`, 4000));
    check('notes: Esc closes the palette', await closePalette());
    await ev(`openNotes({ kind: 'card-notes', id: '7', day: '2026-10-15' })`);
    check('notes: card 7 again, on All', await palUp() && JSON.stringify(await ev(RANGE_BTNS)) === JSON.stringify(['All*', 'Month', 'Week', '3 days', 'Day']) && await ev(RANGE_LABEL) === 'All dates');
    check('notes: with All the previous and next buttons are off', await ev(`[...document.querySelectorAll('#notes-palette .np-range-step')].every((b)=>b.disabled)`));
    await pickRange('week');
    check('notes: Week lists that card\'s notes from 12 to 18 October only', await waitFor(`${RANGE_LABEL}==='12–18 Oct'`, 2500) && JSON.stringify(await ev(DAYS)) === JSON.stringify(['2026-10-15', '2026-10-14']), JSON.stringify(await ev(DAYS)));
    await shot('palette-range-week');
    await pickRange('day');
    check('notes: Day lists the notes of 15 October', await waitFor(`${RANGE_LABEL}==='Thu 15 Oct'`, 2500) && JSON.stringify(await ev(DAYS)) === JSON.stringify(['2026-10-15']), JSON.stringify(await ev(DAYS)));
    await stepRange(-1);
    check('notes: the previous button steps to 14 October', await waitFor(`${RANGE_LABEL}==='Wed 14 Oct'`, 2500) && JSON.stringify(await ev(DAYS)) === JSON.stringify(['2026-10-14']), JSON.stringify(await ev(DAYS)));
    await stepRange(1);
    await stepRange(1);
    check('notes: the next button reaches a day with no note, and the list says so', await waitFor(`${RANGE_LABEL}==='Fri 16 Oct'`, 2500) && await ev(`!!document.querySelector('#notes-palette .np-empty')&&/No notes in Fri 16 Oct yet\\./.test(document.querySelector('#notes-palette .np-empty').textContent)`));
    await pickRange('all');
    check('notes: All brings every day back', await waitFor(`${DAYS}.includes('2026-10-14')&&${DAYS}.includes('2026-10-15')`, 2500));
    check('notes: Esc closes the palette', await closePalette());
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('notes: the range is set again each time the palette opens: All', await palUp() && JSON.stringify(await ev(RANGE_BTNS)) === JSON.stringify(['All*', 'Month', 'Week', '3 days', 'Day']));
    check('notes: Esc closes the palette', await closePalette());

    // --- the note boxes grow with their text -----------------------------------------------------------------------
    const BOX_H = `${q('.np-input')}.getBoundingClientRect().height`;
    const CAP = `Math.min(innerHeight*0.4, 12*parseFloat(getComputedStyle(${q('.np-input')}).lineHeight)+parseFloat(getComputedStyle(${q('.np-input')}).paddingTop)+parseFloat(getComputedStyle(${q('.np-input')}).paddingBottom)+2)`;
    const heightIs = (cmp, ms) => waitFor(cmp, ms || 2500);
    check('notes: the pointer rests on card 7 for the next palette', await hoverCard('7'));
    await key('n');
    check('notes: n opens the palette on card 7', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    await setBox('');
    const oneLine = await ev(BOX_H);
    check('notes: the note box starts one line high', oneLine > 20 && oneLine < 50, String(oneLine));
    check('notes: and has no resize grip', await ev(`getComputedStyle(${q('.np-input')}).resize`) === 'none');
    await setBox('one\ntwo\nthree\nfour\nfive');
    check('notes: five typed lines make it about five lines high', await heightIs(`${BOX_H}>${oneLine}*3`), String(await ev(BOX_H)));
    await setBox('x'.repeat(400));
    check('notes: a long line that wraps grows it too', await heightIs(`${BOX_H}>${oneLine}*2`), String(await ev(BOX_H)));
    await setBox('line\n'.repeat(60));
    check('notes: past the cap (12 lines or 40% of the window) it stops growing and scrolls inside', await heightIs(`${BOX_H}<=${CAP}+1`) && await ev(`${q('.np-input')}.scrollHeight>${q('.np-input')}.clientHeight`), String(await ev(BOX_H)));
    await setBox('one\ntwo');
    check('notes: deleting text shrinks it again', await heightIs(`${BOX_H}<${oneLine}*3&&${BOX_H}>${oneLine}*1.5`), String(await ev(BOX_H)));
    await setBox('');
    check('notes: and an empty box is one line again', await heightIs(`Math.abs(${BOX_H}-${oneLine})<1`), String(await ev(BOX_H)));
    await ev(`[...document.querySelectorAll('#notes-palette .np-note')].find((r)=>r.querySelector('.np-note-text').textContent==='first line\\nsecond line').focus()`);
    await key('e');
    const EDIT_H = `${q('.np-edit-text')}.getBoundingClientRect().height`;
    const editText = (text) => ev(`(()=>{const x=${q('.np-edit-text')};x.value=${JSON.stringify(text)};x.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    check('notes: e opens the two-line note for editing', await waitFor(`!!${q('.np-edit-text')}&&${q('.np-edit-text')}.value==='first line\\nsecond line'`, 2500));
    const twoLines = await ev(EDIT_H);
    check('notes: the edit box is sized to its two lines at once, with no resize grip', twoLines > 30 && await ev(`getComputedStyle(${q('.np-edit-text')}).resize`) === 'none', String(twoLines));
    await editText('line\n'.repeat(60));
    check('notes: the edit box stops at the cap and scrolls inside', await waitFor(`${EDIT_H}>${twoLines}&&${EDIT_H}<=innerHeight*0.4+1&&${q('.np-edit-text')}.scrollHeight>${q('.np-edit-text')}.clientHeight`, 2500), String(await ev(EDIT_H)));
    await editText('short');
    check('notes: and shrinks below two lines when the text does', await waitFor(`${EDIT_H}<${twoLines}-5`, 2500), String(await ev(EDIT_H)));
    await key('Escape');
    check('notes: Esc cancels the edit and leaves the palette up', await waitFor(`!${q('.np-edit-text')}`, 2500) && await ev(PAL_UP));
    await closePalette();

    // --- Esc clears the card chip before it closes the palette -------------------------------------------------------
    const ESC_HINT = `[...document.querySelectorAll('#notes-palette .np-foot kbd')].find((k)=>k.textContent==='Esc').parentElement.textContent.replace('Esc','').trim()`;
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('notes: a palette aimed at a card says Esc clears the chip', await palUp() && await chip() === '#7 Port the zephyr schema' && await ev(ESC_HINT) === 'clear the chip', await ev(ESC_HINT));
    await key('Escape');
    check('notes: Esc clears the chip, exactly as the backspace does, and the palette stays up on Day, today', await waitFor(`${CHIP}===''`, 2500) && await ev(PAL_UP) && JSON.stringify(await ev(RANGE_BTNS)) === JSON.stringify(['All', 'Month', 'Week', '3 days', 'Day*']), JSON.stringify(await ev(RANGE_BTNS)));
    check('notes: with no chip the footer says Esc closes', await ev(ESC_HINT) === 'close', await ev(ESC_HINT));
    check('notes: after the Esc the picker reads no card and the line under the box names no card', await ev(`${q('.np-pick-input')}.value`) === 'no card' && !/#\d/.test(await preview()) && !/last noted/.test(await preview()), await preview());
    await setBox('esc wrote about nothing');
    await key('Enter');
    check('notes: Enter writes a note about nothing', await waitFor(`${NOTES}.some((n)=>n.note==='esc wrote about nothing'&&n.target==='')`, 4000), JSON.stringify(await ev(`${NOTES}.filter((n)=>n.note==='esc wrote about nothing')`)));
    await setBox('');
    await key('Escape');
    check('notes: the next Esc closes the palette', await waitFor(PAL_GONE, 2500));
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    await ev(`${q('.np-filter')}.focus()`);
    await key('Escape');
    check('notes: Esc in the filter field closes the palette at once, chip and all', await waitFor(PAL_GONE, 2500));

    // --- Tab and the Markdown keys in the note box ---------------------------------------------------------------
    const IN_BOX = `document.activeElement===${q('.np-input')}`;
    check('notes: the pointer rests on card 7 for the next palette', await hoverCard('7'));
    await key('n');
    check('notes: n opens the palette on card 7', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    await setBox('word');
    await ev(`${q('.np-input')}.setSelectionRange(0,4)`);
    await key('b', { ctrl: true });
    check('notes: Ctrl+B wraps the selected word in the note box, and keeps it selected', await waitFor(`${BOX}==='**word**'&&${q('.np-input')}.selectionStart===2&&${q('.np-input')}.selectionEnd===6`, 2500), await ev(BOX));
    check('notes: the box still has the focus, and the preview line follows the new text', await ev(IN_BOX) && (await preview()).includes('on #7'));
    await key('b', { ctrl: true });
    check('notes: Ctrl+B on the wrapped word takes the stars off again', await waitFor(`${BOX}==='word'`, 2500), await ev(BOX));
    await setBox('');
    await key('Tab');
    check('notes: Tab in the note box indents two spaces and focus stays in the box', await waitFor(`${BOX}==='  '`, 2500) && await ev(IN_BOX), await ev(BOX));
    await key('Tab', { shift: true });
    check('notes: Shift+Tab takes them off again', await waitFor(`${BOX}===''`, 2500) && await ev(IN_BOX), await ev(BOX));
    await key('m', { ctrl: true });
    check('notes: Ctrl+M switches Tab to moving focus, and a hint says so', await waitFor(`!!document.getElementById('text-edit-hint')&&!document.getElementById('text-edit-hint').hidden`, 2500));
    await key('Tab');
    check('notes: Tab then leaves the note box, and the box is as it was', await waitFor(`!(${IN_BOX})`, 2500) && await ev(BOX) === '');
    await ev(`${q('.np-input')}.focus()`);
    await key('m', { ctrl: true });
    await key('Tab');
    check('notes: Ctrl+M again and Tab indents', await waitFor(`${BOX}==='  '`, 2500) && await ev(IN_BOX), await ev(BOX));
    await setBox('');
    await closePalette();

    // --- n with the card details open notes that card ----------------------------------------------------------
    const DETAIL_UP = `!document.getElementById('detail-modal').classList.contains('hidden')`;
    const DETAIL_SHUT = `document.getElementById('detail-modal').classList.contains('hidden')`;
    const title7 = await centre('#board .card-el[data-id="7"] .card-title');
    await click(title7.x, title7.y);
    check('notes: a click on card 7 opens its details', await waitFor(`${DETAIL_UP}&&document.getElementById('detail-title').textContent.startsWith('#7')`, 4000));
    await ev(`(()=>{hoveredId='22';if(document.activeElement)document.activeElement.blur()})()`);
    await key('n');
    check('notes: n with the details open opens the palette on the open card, whatever is hovered behind them', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    check('notes: the palette draws above the details', await ev(`(()=>{const r=${PAL}.getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+12);return !!e&&${PAL}.contains(e)})()`));
    await key('Escape');
    check('notes: the first Esc clears the card chip and leaves the palette and the details up', await waitFor(`${CHIP}===''`, 2500) && await ev(PAL_UP) && await ev(DETAIL_UP), await chip());
    await key('Escape');
    check('notes: the next Esc closes the palette and leaves the details open', await waitFor(PAL_GONE, 2500) && await ev(DETAIL_UP));
    await key('Escape');
    check('notes: the one after that closes the details, as it does today', await waitFor(DETAIL_SHUT, 2500));

    // --- e with the card details open edits that card; the palette over them keeps its e ------------------------
    const FORM_UP = `!document.getElementById('modal').classList.contains('hidden')`;
    const FORM_SHUT = `document.getElementById('modal').classList.contains('hidden')`;
    await click(title7.x, title7.y);
    check('notes: card 7\'s details open again', await waitFor(`${DETAIL_UP}&&document.getElementById('detail-title').textContent.startsWith('#7')`, 4000));
    check('notes: the details\' Edit button names the key', await ev(`document.getElementById('detail-edit-btn').title==='Edit card fields (e)'`));
    await ev(`(()=>{if(document.activeElement)document.activeElement.blur()})()`);
    await key('n');
    check('notes: n opens the palette over the details', await palUp() && await chip() === '#7 Port the zephyr schema', await chip());
    await key('e');
    check('notes: e in the palette\'s box types an e: it neither edits the card nor leaves the palette', await waitFor(`${BOX}==='e'`, 2500) && await ev(FORM_SHUT) && await ev(DETAIL_UP) && await ev(PAL_UP), await ev(BOX));
    await setBox('');
    await key('ArrowDown');
    check('notes: the down arrow moves onto a note of card 7, with the details still behind', await waitFor(`document.activeElement.classList.contains('np-note')`, 2000) && await ev(DETAIL_UP));
    await key('e');
    check('notes: e on a note row edits the note and does not open the edit form of the card', await waitFor(`!!${q('.np-edit-text')}`, 2500) && await ev(FORM_SHUT) && await ev(DETAIL_UP) && await ev(PAL_UP));
    await key('Escape');
    check('notes: Esc leaves the note edit and the palette stays up over the details', await waitFor(`!${q('.np-edit-text')}`, 2500) && await ev(PAL_UP) && await ev(DETAIL_UP));
    await key('Escape');
    await key('Escape');
    check('notes: the palette closes and leaves the details up', await waitFor(PAL_GONE, 2500) && await ev(DETAIL_UP));
    await ev(`(()=>{if(document.activeElement)document.activeElement.blur()})()`);
    await key('e');
    check('notes: e then opens the card\'s edit form and puts the details away', await waitFor(`${FORM_UP}&&${DETAIL_SHUT}&&document.getElementById('modal-title').textContent==='Edit #7'`, 3000), await ev(`document.getElementById('modal-title').textContent`));
    check('notes: the title field of the form has the focus and the key typed nothing in it', await ev(`document.activeElement===document.getElementById('f-title')&&document.getElementById('f-title').value==='Port the zephyr schema'`), await ev(`document.activeElement.id+'|'+document.getElementById('f-title').value`));
    const DETAIL_FOCUSED = `document.activeElement===document.querySelector('#detail-modal .modal')`;
    const ON_CARD_7 = `(new URLSearchParams(location.search).get('card')==='7')`;
    await key('Escape');
    check('notes: Esc leaves the edit form and returns to the details of card 7, with the focus on them and the address still naming the card', await waitFor(`${FORM_SHUT}&&${DETAIL_UP}&&${DETAIL_FOCUSED}&&${ON_CARD_7}&&document.getElementById('detail-title').textContent.startsWith('#7')`, 3000), await ev(`location.search+'|'+document.activeElement.className`));
    await key('e');
    check('notes: e opens the form again from the returned details', await waitFor(`${FORM_UP}&&${DETAIL_SHUT}`, 3000));
    await ev(`(()=>{const t=document.getElementById('f-title');t.value='Port the zephyr schema, reviewed';t.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await key('s', { ctrl: true });
    // the new title changes the file name, so the page offers a rename: Keep file name saves the title alone
    check('notes: the rename offer shows after the title edit', await waitFor(`!document.getElementById('group-dialog').classList.contains('hidden')&&!!document.querySelector('[data-rename="keep"]')`, 5000));
    await ev(`document.querySelector('[data-rename="keep"]').click()`);
    check('notes: Ctrl+S saves and returns to the details, showing what was saved, with the card still open', await waitFor(`${FORM_SHUT}&&${DETAIL_UP}&&${DETAIL_FOCUSED}&&${ON_CARD_7}&&document.getElementById('detail-title').textContent==='#7 Port the zephyr schema, reviewed'`, 5000), await ev(`document.getElementById('detail-title').textContent`));
    await key('Escape');
    check('notes: Esc on the returned details closes the card, as it does today', await waitFor(`${DETAIL_SHUT}&&!${ON_CARD_7}`, 3000), await ev('location.search'));
    await ev(`document.getElementById('new-btn').click()`);
    check('notes: New card opens a form that comes from no details', await waitFor(`${FORM_UP}&&${DETAIL_SHUT}`, 3000));
    await key('Escape');
    check('notes: Esc on it closes it and shows no details', await waitFor(FORM_SHUT, 2500) && await ev(DETAIL_SHUT));

    // --- the palette goes full screen, as the card details do ----------------------------------------------------
    const FS_BTN = `document.getElementById('notes-fullscreen-btn')`;
    const FS_ON = `${PAL}.classList.contains('fullscreen')`;
    const FILLS = `(()=>{const r=${PAL}.getBoundingClientRect();return r.left===0&&r.top===0&&Math.round(r.width)===window.innerWidth&&Math.round(r.height)===window.innerHeight})()`;
    await ev(`openNotes({ kind: 'card-notes', id: '7' })`);
    check('notes: the palette header has the full screen button, expanded to begin with', await palUp() && await ev(`${FS_BTN}.title==='Expand to full screen · rest or ↓ for placement'&&${FS_BTN}.getAttribute('aria-pressed')==='false'&&!(${FS_ON})`));
    const fsBtn = await centre('#notes-fullscreen-btn');
    await click(fsBtn.x, fsBtn.y);
    check('notes: the button fills the window with the palette and turns into Exit full screen', await waitFor(`${FS_ON}&&${FS_BTN}.title==='Exit full screen · rest or ↓ for placement'&&${FS_BTN}.getAttribute('aria-pressed')==='true'`, 2500) && await ev(FILLS));
    check('notes: the list takes the height the bars leave, down to the note box pinned above the footer', await ev(`(()=>{const b=${q('.np-body')}.getBoundingClientRect();const bar=${q('.np-bar')}.getBoundingClientRect();const prev=${q('.np-prev')};const under=prev.offsetParent?prev.getBoundingClientRect():bar;const f=${q('.np-foot')}.getBoundingClientRect();return Math.abs(b.bottom-bar.top)<=1&&Math.abs(under.bottom-f.top)<=1&&b.height>200})()`));
    check('notes: the choice is kept for the board', await ev(`JSON.parse(localStorage.getItem('kanban.'+state.projectName+'.modal.fullscreen')).notes===true`));
    await shot('palette-fullscreen');
    await setBox('kept');
    const noteTotal = await ev(`${NOTES}.length`);
    await key('Enter', { alt: true });
    check('notes: Alt+Enter in the note box leaves full screen, writes no note and keeps the box and its focus', await waitFor(`!(${FS_ON})`, 2500) && await ev(BOX) === 'kept' && await ev(`document.activeElement===${q('.np-input')}`) && await ev(`${NOTES}.length===${noteTotal}`));
    await key('Enter', { alt: true });
    check('notes: Alt+Enter again goes full screen', await waitFor(`${FS_ON}`, 2500) && await ev(FILLS));
    await closePalette();
    await ev(`openNotes({ kind: 'card-notes', id: '22' })`);
    check('notes: a palette opened again opens full screen', await palUp() && await ev(`${FS_ON}&&${FS_BTN}.getAttribute('aria-pressed')==='true'`));
    await key('Escape');
    check('notes: Esc behaves as it did on a full screen palette', await waitFor(`${CHIP}===''`, 2500) && await ev(PAL_UP));
    await closePalette();
    const title3 = await centre('#board .card-el[data-id="3"] .card-title');
    await click(title3.x, title3.y);
    check('notes: card 3 opens its details', await waitFor(`${DETAIL_UP}&&document.getElementById('detail-title').textContent.startsWith('#3')`, 4000));
    await ev(`document.activeElement&&document.activeElement.blur()`);
    await key('n');
    check('notes: n over the details opens the full screen palette', await palUp() && await ev(FS_ON));
    await key('Enter', { alt: true });
    check('notes: Alt+Enter over the details toggles the palette and leaves the details as they were', await waitFor(`!(${FS_ON})`, 2500) && await ev(`!document.querySelector('#detail-modal .modal').classList.contains('fullscreen')`));
    await key('Escape');
    await key('Escape');
    await key('Escape');
    check('notes: Esc closes the chip, the palette, then the details', await waitFor(`${PAL_GONE}&&${DETAIL_SHUT}`, 3500));
  },
};
