const { test } = require('node:test');
const assert = require('node:assert');
const { openPalette, note } = require('./helpers/palette-page');

// A note's Day row in the real page (helpers/palette-page.js): y on a row, or Day… in its menu, opens one
// field holding the note's day, and Enter or Move sends the one PATCH that moves the note to the day typed.
// What the field's text means is notes.js (noteDayMove), tested apart; the server's move is logbook-store's.

// A board with no card, so the reload after a save draws no tile; the notes are about no card.
const NOTES = [
  note('2026-10-15', '', '09:30', '@human', 'early one', 0),
  note('2026-10-15', '', '16:00', '@afk', 'late one', 1),
];

async function open() {
  const p = await openPalette({ notes: NOTES, cards: [] });
  const wrapped = p.page.ctx.fetch;
  p.patches = [];
  p.page.ctx.fetch = async (url, opts = {}) => {
    if (opts.method !== 'PATCH') return wrapped(url, opts);
    p.patches.push(JSON.parse(opts.body));
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ note: {} }) };
  };
  p.toasts = [];
  p.page.ctx.toasted = p.toasts;
  p.page.run('toast = (m) => { toasted.push(m); }');
  p.page.run("openNotes({ kind: 'slot', day: '2026-10-15', fromMin: 0, toMin: 1440 })");
  p.day = (i = 0) => {
    p.press(p.ui().body, 'y', { target: p.all('.np-note')[i] });
    return p.find('.np-day-input');
  };
  p.enter = async (input) => {
    p.find('.np-day').fire('keydown', { key: 'Enter', shiftKey: false, target: input, preventDefault() {}, stopPropagation() {} });
    await p.page.settle();
  };
  return p;
}

test('y on a note opens a row with one field, the note\'s day, the date picker\'s button, Move and Cancel', async () => {
  const p = await open();
  const input = p.day();
  assert.ok(input, 'the Day row is open');
  assert.strictEqual(input.value, '2026-10-15');
  assert.strictEqual(p.all('.np-note')[0].classes.includes('editing'), true);
  const form = p.find('.np-day');
  assert.strictEqual(form.querySelectorAll('.date-pick-btn').length, 1);
  assert.deepStrictEqual(form.querySelectorAll('button').map((b) => b.textContent).filter((t) => t !== '📅'), ['Move', 'Cancel']);
  assert.strictEqual(p.all('.np-edit-text').length, 0, 'it is not the edit row');
});

test('Enter with another date sends one PATCH that names the note and the new day, and nothing else of the note', async () => {
  const p = await open();
  const input = p.day();
  input.value = '2026-10-12';
  await p.enter(input);
  assert.strictEqual(p.patches.length, 1);
  assert.deepStrictEqual(Object.keys(p.patches[0]).sort(), ['day', 'ref']);
  assert.strictEqual(p.patches[0].day, '2026-10-12');
  assert.strictEqual(p.patches[0].ref.day, '2026-10-15');
  assert.strictEqual(p.patches[0].ref.expect.note, 'late one');
  assert.deepStrictEqual(p.toasts, ['Moved to 2026-10-12.']);
});

test('the Move button does what Enter does', async () => {
  const p = await open();
  p.day(1).value = '2026-10-20';
  p.find('.np-day .np-edit-save').click();
  await p.page.settle();
  assert.deepStrictEqual(p.patches.map((b) => [b.ref.expect.note, b.day]), [['early one', '2026-10-20']]);
  assert.deepStrictEqual(p.toasts, ['Moved to 2026-10-20.']);
});

test('the note\'s own day sends nothing and puts the row back', async () => {
  const p = await open();
  await p.enter(p.day());
  assert.deepStrictEqual(p.patches, []);
  assert.deepStrictEqual(p.toasts, []);
  assert.strictEqual(p.all('.np-day-input').length, 0);
  assert.deepStrictEqual(p.rows(), ['late one', 'early one']);
});

test('what is not a date is refused with a toast, nothing is sent and the row stays open', async () => {
  const p = await open();
  const input = p.day();
  input.value = '2026-13-01';
  await p.enter(input);
  assert.deepStrictEqual(p.patches, []);
  assert.deepStrictEqual(p.toasts, ['2026-13-01 is not a date; a date reads YYYY-MM-DD.']);
  assert.strictEqual(p.all('.np-day-input').length, 1);
});

test('Esc and Cancel leave the note where it was and the palette up', async () => {
  const p = await open();
  p.day().value = '2026-10-01';
  const esc = { key: 'Escape', preventDefault() {}, stopPropagation() { this.stopped = true; } };
  p.find('.np-day').fire('keydown', esc);
  assert.strictEqual(esc.stopped, true, 'the row keeps the key');
  assert.strictEqual(p.all('.np-day-input').length, 0);
  p.day().value = '2026-10-01';
  p.find('.np-day .np-edit-cancel').click();
  await p.page.settle();
  assert.strictEqual(p.all('.np-day-input').length, 0);
  assert.deepStrictEqual(p.patches, []);
  assert.notStrictEqual(p.page.run('notesUi.sub'), null);
});

test('the row\'s menu holds Day… between Assign… and Clone note, with its key', async () => {
  const p = await open();
  assert.deepStrictEqual([...p.page.run('NOTES_MENU_ITEMS.map((i) => i.join("|"))')], ['edit|Edit|e', 'assign|Assign…|a', 'day|Day…|y', 'clone|Clone note|', 'remove|Delete|d d']);
  assert.strictEqual(typeof p.all('.np-note')[0].npActs.day, 'function');
});

// ---------- the day in the edit box ----------

// The edit box (e on a row): one strip of fields and buttons above the text, which has the row's width.
const edit = (p, i = 0) => {
  p.press(p.ui().body, 'e', { target: p.all('.np-note')[i] });
  return { box: p.find('.np-edit-box'), day: p.find('.np-edit-day'), time: p.find('.np-edit-time'), text: p.find('.np-edit-text') };
};
const save = async (p) => { p.find('.np-edit-box .np-edit-save').click(); await p.page.settle(); };

test('e opens a box of one strip above the text: the day, the date picker\'s button, the time, the duration, Save and Cancel', async () => {
  const p = await open();
  const { box, day } = edit(p);
  assert.deepStrictEqual(box.children.map((c) => c.classes[0]), ['np-edit-strip', 'np-edit-text']);
  const strip = box.children[0];
  assert.deepStrictEqual(strip.children.map((c) => c.classes[0]), ['np-edit-day', 'np-date-btn', 'np-edit-time-wrap', 'np-edit-duration-wrap', 'np-edit-gap', 'np-edit-save', 'np-edit-cancel']);
  assert.strictEqual(day.value, '2026-10-15');
  assert.deepStrictEqual([strip.children[5].textContent, strip.children[6].textContent], ['Save', 'Cancel']);
});

test('saving with another day sends the day with the time and the text in one PATCH, and a toast names the day', async () => {
  const p = await open();
  const { day, time, text } = edit(p);
  day.value = '2026-10-11';
  time.value = '08:00';
  text.value = 'late one, fixed';
  await save(p);
  assert.strictEqual(p.patches.length, 1);
  const { ref, ...sent } = p.patches[0];
  assert.deepStrictEqual(sent, { day: '2026-10-11', at: '08:00', note: 'late one, fixed' });
  assert.strictEqual(ref.day, '2026-10-15');
  assert.deepStrictEqual(p.toasts, ['Moved to 2026-10-11.']);
});

test('saving with the day as it was sends no day and says nothing', async () => {
  const p = await open();
  const { text } = edit(p);
  text.value = 'late one, reworded';
  await save(p);
  assert.deepStrictEqual(p.patches.map(({ ref, ...sent }) => sent), [{ at: '16:00', note: 'late one, reworded' }]);
  assert.deepStrictEqual(p.toasts, []);
});

test('a day that is not a date is refused in the edit box: a toast, nothing sent, the box still open', async () => {
  const p = await open();
  const { day } = edit(p);
  day.value = 'tomorrow';
  await save(p);
  assert.deepStrictEqual(p.patches, []);
  assert.deepStrictEqual(p.toasts, ['tomorrow is not a date; a date reads YYYY-MM-DD.']);
  assert.strictEqual(p.all('.np-edit-text').length, 1);
});
