'use strict';
// A note's text in the notes palette's list, on the notes board. A note with Markdown in it is drawn by the
// renderer of a card's body: bold, a list, a link, a code block with its Copy button. A note with none is drawn
// as it was written. A line break of the note is a line break in both, a mention of a card is a chip that opens
// it (written bare or in a code span), and the edit box holds the text as written. Each note is written through
// the note box, and each step waits on the page.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js):
// openNotes, state.

const PAL = `document.getElementById('notes-palette')`;
const PAL_UP = `!!${PAL}&&!${PAL}.classList.contains('hidden')`;
const q = (sel) => `document.querySelector(${JSON.stringify(`#notes-palette ${sel}`)})`;
const TEXT = (has) => `[...document.querySelectorAll('#notes-palette .np-note-text')].find((t)=>t.textContent.includes(${JSON.stringify(has)}))`;

module.exports = {
  name: 'notes-markdown',
  board: 'notes',
  timeoutMs: 60000,
  async run(page) {
    const { ev, open, waitFor, click, key, check } = page;
    const setBox = (text) => ev(`(()=>{const i=${q('.np-input')};i.value=${JSON.stringify(text)};i.dispatchEvent(new Event('input',{bubbles:true}));i.focus();return true})()`);
    // Writes a note on card 7 and waits for its row; `has` is a piece of the text the row shows.
    const write = async (text, has) => {
      await setBox(`#7 ${text}`);
      await key('Enter');
      return await waitFor(`state.logbook.notes.some((n)=>n.target==='7'&&n.note===${JSON.stringify(text)})`, 5000) && await waitFor(`!!${TEXT(has)}`, 4000);
    };
    const is = (has, expr) => ev(`(()=>{const t=${TEXT(has)};return !!t&&(${expr})})()`);

    await open('/?view=board');
    check('the board is drawn with its logbook', await waitFor(`document.querySelectorAll('#board .card-el').length>20&&state.logbook&&state.logbook.notes.length>0`, 10000));
    await ev(`openNotes({})`);
    check('the palette opens', await waitFor(PAL_UP, 3000));

    check('a note with a bold word is written', await write('**done** with #22', 'done with'));
    check('the word is drawn bold and the marks are gone', await is('done with', `t.classList.contains('np-rich')&&t.querySelector('strong').textContent==='done'&&t.textContent==='done with #22'`), await ev(`(${TEXT('done with')}||{}).innerHTML`));
    check('a bare mention in it is a chip of its card', await is('done with', `t.querySelectorAll('code.mention.same').length===1&&t.querySelector('code.mention.same').dataset.cardId==='22'`));
    check('its first block starts at the top of the row, beside the time', await is('done with', `getComputedStyle(t.firstElementChild).marginTop==='0px'&&getComputedStyle(t.lastElementChild).marginBottom==='0px'&&Math.abs(t.getBoundingClientRect().top-t.closest('.np-note').querySelector('.np-note-time').getBoundingClientRect().top)<6`));

    check('a note with a list is written', await write('steps\n- one\n- two\n- three', 'steps'));
    check('the list is drawn as three items under its line', await is('steps', `t.querySelector('p').textContent==='steps'&&[...t.querySelectorAll('ul > li')].map((l)=>l.textContent).join('|')==='one|two|three'`), await ev(`(${TEXT('steps')}||{}).innerHTML`));

    check('a plain note of two lines is written', await write('plain one\nplain two', 'plain one'));
    check('it is drawn as written, on its two lines', await is('plain one', `!t.classList.contains('np-rich')&&t.children.length===0&&t.textContent==='plain one\\nplain two'&&getComputedStyle(t).whiteSpace==='pre-wrap'`));
    check('a note of two lines with a mark in it is written', await write('*rich* one\nrich two', 'rich two'));
    check('it keeps its two lines', await is('rich two', `t.querySelectorAll('p').length===1&&t.querySelectorAll('br').length===1&&t.querySelector('em').textContent==='rich'`), await ev(`(${TEXT('rich two')}||{}).innerHTML`));
    check('and the two notes are as high as each other', await ev(`Math.abs(${TEXT('plain one')}.getBoundingClientRect().height-${TEXT('rich two')}.getBoundingClientRect().height)<3`), await ev(`[${TEXT('plain one')}.getBoundingClientRect().height,${TEXT('rich two')}.getBoundingClientRect().height].join(' ')`));

    check('a note with a link and a mention in a code span is written', await write('see [the site](https://example.test/x) and `notes#3`', 'the site'));
    check('the link opens in a new tab', await is('the site', `t.querySelector('a').getAttribute('href')==='https://example.test/x'&&t.querySelector('a').target==='_blank'&&t.querySelector('a').textContent==='the site'`));
    check('the mention in the code span is a chip of its card', await is('the site', `t.querySelector('code.mention.same').dataset.cardId==='3'&&t.querySelector('code.mention.same').textContent==='notes#3'`));

    check('a note with a typed code block is written', await write('ran\n```js\nlet a = 1;\n```', 'ran'));
    check('the block is drawn with its label and its Copy button', await is('ran', `t.querySelector('.md-code pre code').textContent==='let a = 1;'&&t.querySelector('.md-code-lang').textContent==='js'&&!!t.querySelector('.md-code-copy')`), await ev(`(${TEXT('ran')}||{}).innerHTML`));

    // --- the edit box holds the text as written ---------------------------------------------------
    await ev(`${TEXT('done with')}.closest('.np-note').focus()`);
    await key('e');
    check('e on a drawn note opens its text as written', await waitFor(`!!${q('.np-edit-text')}&&${q('.np-edit-text')}.value==='**done** with #22'`, 2500), await ev(`(${q('.np-edit-text')}||{}).value`));
    await key('Escape');
    check('Esc leaves the edit and the note is drawn again', await waitFor(`!${q('.np-edit-text')}&&!!${TEXT('done with')}&&!!${TEXT('done with')}.querySelector('strong')`, 2500));

    // --- the chip opens its card ------------------------------------------------------------------
    const chip = await ev(`(()=>{const c=${TEXT('done with')}.querySelector('code.mention.same');c.scrollIntoView({block:'nearest'});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await click(chip.x, chip.y);
    check('a click on the chip opens card 22', await waitFor(`!document.getElementById('detail-modal').classList.contains('hidden')&&document.getElementById('detail-title').textContent.startsWith('#22')`, 4000), await ev(`document.getElementById('detail-title').textContent`));
  },
};
