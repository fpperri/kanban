const { test } = require('node:test');
const assert = require('node:assert');
const { openPalette, note } = require('./helpers/palette-page');

// Clone note in the notes palette of the real page (helpers/palette-page.js): the row menu's entry, the
// write it makes and the edit row it opens on the copy.

const NOTES = [
  { ...note('2026-11-03', '7', '10:30', '@afk', 'schema review', 0), duration: '45m' },
  { ...note('2026-11-03', '7', null, '@human', 'plain', 1), duration: null },
];

async function open({ fail = false } = {}) {
  const p = await openPalette({ notes: NOTES.map((n) => ({ ...n })) });
  p.calls = [];
  const realFetch = p.page.ctx.fetch;
  p.page.ctx.fetch = async (url, opts = {}) => {
    if (opts.method && opts.method !== 'GET') {
      const body = JSON.parse(opts.body);
      p.calls.push([opts.method, url, body]);
      if (fail) return { ok: false, status: 400, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ error: 'nope' }) };
      const made = { day: body.day, target: body.target, at: body.at || null, duration: body.duration || null, by: body.by || '@human', note: body.note, index: p.board.logbook.notes.length, file: `/logbook/${body.day}.md` };
      p.board.logbook.notes.push(made);
      return { ok: true, status: 201, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ note: made }) };
    }
    return realFetch(url, opts);
  };
  p.page.run('renderBoard = () => {};');
  p.page.run("openNotes({ kind: 'card-notes', id: '7' })");
  return p;
}

const labels = (p) => p.page.run('notesUi.menu.items.map((b) => b.textContent)');

test('a note row\'s menu lists Clone note between Day and Delete', async () => {
  const p = await open();
  p.page.run('notesMenuOpen(notesRows()[0], 10, 10)');
  assert.deepStrictEqual([...labels(p)], ['Edit', 'Assign…', 'Day…', 'Clone note', 'Delete']);
});

test('Clone note writes a copy with the same card, day, time, length, author and text', async () => {
  const p = await open();
  p.page.run('notesMenuOpen(notesRows()[0], 10, 10)');
  p.page.run("notesUi.menu.items.find((b) => b.dataset.act === 'clone').click()");
  await p.page.settle();
  assert.deepStrictEqual(p.calls, [['POST', '/api/notes', { day: '2026-11-03', target: '7', at: '10:30', duration: '45m', by: '@afk', note: 'schema review' }]]);
  assert.strictEqual(p.all('.np-note').length, 3);
});

test('the copy opens in its edit row, focused, and Esc keeps it as written', async () => {
  const p = await open();
  p.page.run('notesRows()[0].npActs.clone()');
  await p.page.settle();
  assert.strictEqual(p.page.run('notesUi.editing'), 1);
  const text = p.find('.np-edit-text');
  assert.ok(text, 'an edit row is open');
  assert.strictEqual(text.value, 'schema review');
  assert.strictEqual(p.doc.activeElement.uid, text.uid);
  p.press(text.parent, 'Escape');
  assert.strictEqual(p.find('.np-edit-text'), null);
  assert.strictEqual(p.rows().filter((t) => t === 'schema review').length, 2);
});

test('a note with no time or length clones without them', async () => {
  const p = await open();
  p.page.run('notesRows()[1].npActs.clone()');
  await p.page.settle();
  assert.deepStrictEqual(p.calls[0][2], { day: '2026-11-03', target: '7', at: '', by: '@human', note: 'plain' });
});

test('a second Clone while the first is on its way writes one copy', async () => {
  const p = await open();
  p.page.run('notesRows()[0].npActs.clone(); notesRows()[0].npActs.clone()');
  await p.page.settle();
  assert.strictEqual(p.calls.length, 1);
});

test('a refused write opens no edit row', async () => {
  const p = await open({ fail: true });
  p.page.run('notesRows()[0].npActs.clone()');
  await p.page.settle();
  assert.strictEqual(p.find('.np-edit-text'), null);
});

const chipFor = (p, i, cls = 'cal-note-chip') => {
  const n = NOTES[i];
  const calls = [];
  const chip = { dataset: { noteFile: n.file, noteIndex: String(n.index) }, npReq: { kind: 'card-notes', id: '7', focus: { file: n.file, index: n.index } }, classList: { contains: (c) => c === cls } };
  const e = { target: { closest: (sel) => (sel.includes(cls) ? chip : null) }, clientX: 30, clientY: 40, preventDefault: () => calls.push('prevent'), stopPropagation: () => calls.push('stop') };
  p.page.ctx.__e = e;
  return { e, calls };
};

test('a right-click on a Calendar chip opens the row menu with the palette\'s five items', async () => {
  const p = await open();
  const { calls } = chipFor(p, 0);
  p.page.run('notesOnCalendarMenu(__e)');
  assert.deepStrictEqual([...labels(p)], ['Edit', 'Assign…', 'Day…', 'Clone note', 'Delete']);
  assert.deepStrictEqual(calls, ['prevent', 'stop']);
  assert.strictEqual(p.page.run('notesUi.menu.row === notesRows()[0]'), true);
});

test('a right-click on a Calendar block opens the same menu', async () => {
  const p = await open();
  chipFor(p, 1, 'cal-note-block');
  p.page.run('notesOnCalendarMenu(__e)');
  assert.deepStrictEqual([...labels(p)], ['Edit', 'Assign…', 'Day…', 'Clone note', 'Delete']);
  assert.strictEqual(p.page.run('notesUi.menu.row === notesRows()[1]'), true);
});

test('Clone note from a Calendar chip writes the copy and opens its edit row', async () => {
  const p = await open();
  chipFor(p, 0);
  p.page.run('notesOnCalendarMenu(__e)');
  p.page.run("notesUi.menu.items.find((b) => b.dataset.act === 'clone').click()");
  await p.page.settle();
  assert.strictEqual(p.calls.length, 1);
  assert.strictEqual(p.page.run('notesUi.editing'), 1);
});

test('a right-click off a chip or block, or on a note the list lacks, leaves the browser\'s menu', async () => {
  const p = await open();
  const calls = [];
  p.page.ctx.__e = { target: { closest: () => null }, preventDefault: () => calls.push('prevent'), stopPropagation: () => calls.push('stop') };
  p.page.run('notesOnCalendarMenu(__e)');
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(p.page.run('notesUi.menu'), null);
  const gone = chipFor(p, 0);
  p.page.ctx.__e.target.closest = () => ({ dataset: { noteFile: '/x.md', noteIndex: '9' }, npReq: {} });
  p.page.run('notesOnCalendarMenu(__e)');
  assert.deepStrictEqual(gone.calls, []);
});

test('a right-click chorded into a live note drag opens nothing', async () => {
  const p = await open();
  p.page.run('isDragging = true');
  const { calls } = chipFor(p, 0);
  p.page.run('notesOnCalendarMenu(__e)');
  assert.deepStrictEqual(calls, []);
  assert.strictEqual(p.page.run('notesUi.menu'), null);
});

test('a right-click on a chip with the palette open on another tab shows the notes tab and its menu', async () => {
  const p = await open();
  p.page.run("notesUi.tab = 'todos'");
  const { calls } = chipFor(p, 0);
  p.page.run('notesOnCalendarMenu(__e)');
  assert.strictEqual(p.page.run('notesUi.tab'), 'notes');
  assert.deepStrictEqual(calls, ['prevent', 'stop']);
  assert.notStrictEqual(p.page.run('notesUi.menu'), null);
});

test('an open row menu holds the poll, so a quiet refresh never closes it under the reader', async () => {
  const p = await open();
  p.page.run('notesMenuOpen(notesRows()[0], 10, 10)');
  assert.ok(p.page.run('!!notesUi.menu'), 'the menu is open');
  assert.strictEqual(p.page.run("notesUi.menu.el.hasAttribute('data-holds-poll')"), true);
  assert.strictEqual(p.page.run('notesUi.menu.items.includes(document.activeElement)'), true, 'the focus is on an entry, inside the menu');
});
