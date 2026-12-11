const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openPalette, note } = require('./helpers/palette-page');
const { control } = require('./helpers/page-vm');

// The notes palette's subject row and range in the real page (helpers/palette-page.js): the date beside
// the time, the card picker beside the untimed tick, and the range control over the list. The rules are
// notes.js, tested apart (notes-range.test.js); the browser runner drives the same in Chrome
// (scenarios/notes.js).

const WEB = path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web');
const css = fs.readFileSync(path.join(WEB, 'app.css'), 'utf8').replace(/\r\n/g, '\n');

const TODAY = (p) => p.page.run('localTodayStr()');
const NOTES = [
  note('2026-10-14', '7', '09:10', '@human', 'wed seven'),
  note('2026-10-19', '7', '10:00', '@afk', 'mon seven'),
  note('2026-10-21', '22', '09:40', '@human', 'wed twenty-two'),
  note('2026-10-21', '', null, '@human', 'wed free'),
  note('2026-10-22', '7', '10:20', '@human', 'thu seven'),
  note('2026-10-30', '7', '08:00', '@human', 'fri seven'),
];

// A page whose network is the test's: notes written come back as the server would answer them, and
// the board is the board. `calls` lists what was written.
async function open(extra = {}) {
  const p = await openPalette({ notes: NOTES.map((n) => ({ ...n })), ...extra });
  p.calls = [];
  const realFetch = p.page.ctx.fetch;
  p.page.ctx.fetch = async (url, opts = {}) => {
    if (opts.method && opts.method !== 'GET') {
      const body = JSON.parse(opts.body);
      p.calls.push({ method: opts.method, url, body });
      const made = { day: body.day, target: body.target, at: body.at || null, by: '@human', note: body.note, index: 0, file: 'f' };
      p.board.logbook.notes.push(made);
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ note: made }) };
    }
    return realFetch(url, opts);
  };
  p.settle = () => p.page.settle();
  return p;
}
const setBox = (p, text) => { p.ui().input.value = text; p.ui().input.fire('input', {}); p.ui().input.focus(); };

// --- the date beside the time ------------------------------------------------------------------

test('the subject row holds the card picker, then a date, a time, a duration and the untimed tick, in that order', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  const names = p.find('.np-subject-row').children.flatMap((c) => (c.classes.includes('np-when') ? c.children : [c]).map((k) => k.classes.find((n) => /^np-(subject|date-wrap|time-wrap|duration-wrap|untimed-label)$/.test(n))).filter(Boolean));
  assert.deepStrictEqual(names, ['np-subject', 'np-date-wrap', 'np-time-wrap', 'np-duration-wrap', 'np-untimed-label']);
  assert.ok(p.find('.np-subject').contains(p.ui().pick), 'the picker is the subject');
});

test('the date starts on Today and the time on Now, which Enter works out when it is pressed', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  assert.strictEqual(p.ui().date.value, 'Today');
  assert.strictEqual(p.ui().time.value, 'Now');
  setBox(p, 'x');
  assert.match(p.text(p.find('.np-prev-text')), /^Note at \d\d:\d\d on #7/);
});

test('opened on an hour or the untimed box of another day, the date starts at that day', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'slot', day: '2026-10-14', fromMin: 540, toMin: 600 })");
  assert.strictEqual(p.ui().date.value, '2026-10-14');
  assert.strictEqual(p.ui().time.value, '09:00');
  p.page.run("openNotes({ kind: 'untimed', day: '2026-10-15' })");
  assert.strictEqual(p.ui().date.value, '2026-10-15');
  assert.strictEqual(p.ui().untimed.checked, true);
});

test('the date field is the date picker\'s: a button that opens it, a day only', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  const btn = p.find('.np-date-btn');
  assert.ok(btn.classes.includes('date-pick-btn'), 'the click-away rule of the picker knows it');
  assert.strictEqual(btn.type, 'button');
  assert.ok(p.ui().date.hasAttribute('data-date-only'), 'no clock row: a note\'s time is its own field');
  const wired = [];
  p.page.ctx.openDatePicker = (input, button) => wired.push([input.uid, button.uid]);
  btn.click();
  assert.deepStrictEqual(wired, [[p.ui().date.uid, btn.uid]]);
});

test('Enter writes the note to the day in the date field, and says the day in the preview when it is not today', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '2026-10-19';
  p.ui().date.fire('input', {});
  setBox(p, 'wrote on monday');
  assert.match(p.text(p.find('.np-prev-text')), /^Note at \d\d:\d\d, Mon 19, on #7/);
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.deepStrictEqual(p.calls.map((c) => [c.method, c.body.day, c.body.target, c.body.note]), [['POST', '2026-10-19', '7', 'wrote on monday']]);
});

test('a day that is not a date is said in the preview and Enter writes nothing', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '19/10';
  p.ui().date.fire('input', {});
  setBox(p, 'x');
  assert.match(p.text(p.find('.np-prev-text')), /19\/10 is not a date; a date reads YYYY-MM-DD\./);
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.deepStrictEqual(p.calls, []);
});

test('the untimed tick drops the time and keeps the day the date field holds', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '2026-10-19';
  p.ui().date.fire('input', {});
  p.ui().untimed.checked = true;
  p.ui().untimed.fire('change', {});
  setBox(p, 'untimed on monday');
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.deepStrictEqual(p.calls.map((c) => [c.body.day, c.body.at]), [['2026-10-19', '']]);
});

test('a leading time in the note still sets the time, on the day of the date field', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '2026-10-19';
  p.ui().date.fire('input', {});
  setBox(p, '10:30 early start');
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.deepStrictEqual(p.calls.map((c) => [c.body.day, c.body.at]), [['2026-10-19', '10:30']]);
});

test('a blank date field writes to the subject\'s day', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'slot', day: '2026-10-14', fromMin: 540, toMin: 600 })");
  p.ui().date.value = '';
  setBox(p, '#7 slot day');
  p.press(p.ui().input, 'Enter');
  p.ui().input.value = '';
  setBox(p, '#7 slot day');
  await p.settle();
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.ok(p.calls.length >= 1);
  assert.ok(p.calls.every((c) => c.body.day === '2026-10-14'));
});

test('a date picked stays for the next note, and one never picked follows the subject', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '2026-10-19';
  p.ui().date.fire('input', {});
  setBox(p, 'first');
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.strictEqual(p.ui().date.value, '2026-10-19', 'the next note is for the same day');
  p.page.run("openNotes({ kind: 'card-notes', id: '22' })");
  assert.strictEqual(p.ui().date.value, 'Today', 'a palette opened again starts on its own day');
});

test('the date field in the card is not narrowed by the list: a note written to another day stays listed', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.value = '2026-11-02';
  p.ui().date.fire('input', {});
  setBox(p, 'next month');
  p.press(p.ui().input, 'Enter');
  await p.settle();
  assert.ok(p.rows().includes('next month'));
});

test('Enter or the down arrow in the date field moves to the note box', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  p.ui().date.focus();
  p.press(p.ui().date, 'Enter');
  assert.strictEqual(p.doc.activeElement.uid, p.ui().input.uid);
});

test('the stylesheet gives the date a field of its own', () => {
  assert.match(css, /^\.np-date \{/m);
  assert.match(css, /^\.np-date-btn \{/m);
});

// --- a note just written lands at the top of its day -------------------------------------------

for (const layout of ['grouped', 'timeline']) {
  test(`${layout}: a note written at a later time on a day with notes is the first row of that day`, async () => {
    const p = await open({ stored: { 'kanban.kanban.notes.layout': layout } });
    p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
    p.ui().date.value = '2026-10-19';
    p.ui().date.fire('input', {});
    p.ui().time.value = '23:00';
    p.ui().time.fire('input', {});
    setBox(p, 'wrote late');
    p.press(p.ui().input, 'Enter');
    await p.settle();
    const rows = p.rows();
    assert.ok(rows.indexOf('wrote late') >= 0 && rows.indexOf('wrote late') < rows.indexOf('mon seven'), rows.join(' | '));
    assert.ok(p.all('.np-note').find((r) => p.text(r.querySelector('.np-note-text')) === 'wrote late').classes.includes('np-new'));
  });
}

// --- an empty hour keeps the card ---------------------------------------------------------------------

const HOUR = (day, h) => `openNotes(noteHourRequest('${day}', ${h * 60}))`;
const writeNote = async (p, text) => { setBox(p, text); p.page.run('notesWrite()'); await p.settle(); };

test('aimed at a card from an hour, the next empty hour clicked keeps the card: each note goes to it at its own hour', async () => {
  const p = await open();
  p.page.run(HOUR('2026-10-21', 10));
  p.page.run("notesAim('7')");
  await writeNote(p, 'first');
  p.page.run(HOUR('2026-10-21', 11));
  assert.deepStrictEqual([p.ui().sub.kind, p.ui().sub.id], ['card', '7']);
  await writeNote(p, 'second');
  assert.deepStrictEqual(p.calls.map((c) => [c.body.target, c.body.day, c.body.at, c.body.note]), [['7', '2026-10-21', '10:00', 'first'], ['7', '2026-10-21', '11:00', 'second']]);
});

test('opened on a card with n, an empty hour clicked keeps the card and takes the hour\'s day and time', async () => {
  const p = await open();
  p.page.run("openNotes({ kind: 'card-notes', id: '22' })");
  p.page.run(HOUR('2026-10-22', 9));
  await writeNote(p, 'kept');
  assert.deepStrictEqual(p.calls.map((c) => [c.body.target, c.body.day, c.body.at]), [['22', '2026-10-22', '09:00']]);
});

test('closed, the palette lets the card go: the next empty hour opens on no card', async () => {
  const p = await open();
  p.page.run(HOUR('2026-10-21', 10));
  p.page.run("notesAim('7')");
  p.page.run('notesClose()');
  p.page.run(HOUR('2026-10-21', 11));
  assert.strictEqual(p.ui().sub.kind, 'slot');
});

test('the card cleared from its chip stays cleared: the next empty hour opens on no card', async () => {
  const p = await open();
  p.page.run(HOUR('2026-10-21', 10));
  p.page.run("notesAim('7')");
  p.page.run('notesClearChip()');
  p.page.run(HOUR('2026-10-21', 11));
  assert.strictEqual(p.ui().sub.kind, 'slot');
});

test('another card aimed at replaces the kept one, and the next empty hour keeps the new card', async () => {
  const p = await open();
  p.page.run(HOUR('2026-10-21', 10));
  p.page.run("notesAim('7')");
  p.page.run("notesAim('22')");
  p.page.run(HOUR('2026-10-21', 12));
  assert.deepStrictEqual([p.ui().sub.kind, p.ui().sub.id, p.ui().sub.at], ['card', '22', '12:00']);
});
