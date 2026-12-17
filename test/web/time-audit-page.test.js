const { test } = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./helpers/page-vm');

// The real page, run in a vm (helpers/page-vm.js): the Audit part's seams with the page. The rules are pinned in
// time-audit.test.js; the part drawn in a browser is scenarios/time-audit.js. Here: the part is registered and its
// badge counts what needs a look in the range, a click on a note asks the notes palette for the right subject, and a
// note marked fine or not counted goes through the view's own save and says what it did to the day.

const card = (id) => ({
  id, title: `Card ${id}`, body: '', status: 'todo', priority: 'Normal', waiting_for: [], blocked: null,
  review: null, tags: [], assignee: null, type: null, start_date: null, end_date: null, due_date: null,
  parent: null, rank: null, file: `/board/${id}.card.md`, archived: false,
});
const note = (day, target, at, duration, extra = {}) => ({ day, target, index: 0, at, duration: duration || null, by: '@human', note: `note on ${target}`, audit: null, file: `logbook/${day}.${target}.md`, ...extra });
const TIME = { on: true, by: '', marks: [], fill: 'open', mode: 'after', workTime: true };

function board() {
  return {
    projectName: 'plan',
    statuses: ['backlog', 'todo', 'doing', 'done'],
    priorities: ['High', 'Normal', 'Low'],
    assignees: [], tags: [], types: [], notifications: [],
    active: [card('3'), card('7'), card('15')],
    archived: [],
    iterations: false,
    groups: { folder: '.groups', folders: ['', 'iteration'], prefixes: { iteration: 'I' }, skipped: [], list: [] },
    logbook: {
      folder: 'logbook',
      notes: [
        note('2026-12-14', '3', '09:00', '1h'),
        note('2026-12-14', '7', '03:45', '15m'),
        note('2026-12-15', '', '11:30', '30m'),
        note('2026-12-15', '3', '14:00'),
        note('2026-12-15', '15', '09:00', '30m', { audit: 'fine' }),
      ],
    },
    settings: { time: TIME },
    workTime: { hours: [], changed: {}, version: 'v1' },
  };
}

async function pageOn() {
  const page = loadPage({ board: board(), stored: { 'kanban.plan.view.mode': 'time' }, search: '' });
  page.ctx.localTodayStr = () => '2026-12-16';
  await page.start();
  assert.deepStrictEqual(page.failures.map((e) => e.message), [], 'the page starts without an error');
  return page;
}

const run = (page, code) => JSON.parse(page.run(`JSON.stringify(${code})`));

test('the Audit part is registered with the view and its badge counts what needs a look in the range', async () => {
  const page = await pageOn();
  assert.strictEqual(run(page, "kanbanTimeParts.get('audit').label"), 'Audit');
  assert.strictEqual(run(page, "kanbanTimeParts.get('audit').badge(timeContext())"), 3, 'outside work time, no card, stretched past 2h');
});

test('the Summary lists the same looks as the Audit, from the one rule', async () => {
  const page = await pageOn();
  const looks = run(page, 'kanbanTimeAudit.timeLooks(timeContext().days, timeContext().linesByDay, timeContext().shown).map((k) => [k.day, k.line.note.at, k.why])');
  assert.deepStrictEqual(looks, [
    ['2026-12-14', '03:45', ['outside work time']],
    ['2026-12-15', '11:30', ['no card']],
    ['2026-12-15', '14:00', ['stretched past 2h']],
  ]);
});

test('the part draws from the context without an error, and so does the day button and the open fold', async () => {
  const page = await pageOn();
  page.run("kanbanTimeParts.get('audit').render(document.createElement('div'), timeContext())");
  page.run('timeAuditUi.openDone = true; timeAuditUi.assigning = timeContext().notesByDay["2026-12-15"][0].file + "|0"');
  page.run("kanbanTimeParts.get('audit').render(document.createElement('div'), timeContext())");
  assert.deepStrictEqual(page.failures.map((e) => e.message), []);
});

test('a click on a note asks the palette for its card, its group, or the day where loose notes are listed, with the note focused', async () => {
  const page = await pageOn();
  page.run('window.__asked = []; openNotes = (req) => window.__asked.push(req)');
  page.run("auditOpenNote({ target: '3', day: '2026-12-14', file: 'a.md', index: 2 })");
  page.run("auditOpenNote({ target: 'I2', day: '2026-12-14', file: 'b.md', index: 0 })");
  page.run("auditOpenNote({ target: '', day: '2026-12-15', file: 'c.md', index: 1 })");
  assert.deepStrictEqual(run(page, 'window.__asked'), [
    { target: '3', focus: { file: 'a.md', index: 2 } },
    { target: 'I2', focus: { file: 'b.md', index: 0 } },
    { day: '2026-12-15', range: { mode: 'day', anchor: '2026-12-15' }, focus: { file: 'c.md', index: 1 } },
  ]);
});

test('It\'s fine and Don\'t count save through the view\'s save, saying what happened to the day\'s total', async () => {
  const page = await pageOn();
  page.run(`window.__sent = []; window.__said = [];
    api = async (method, path, body) => { window.__sent.push([method, path, body.audit === undefined ? null : body.audit]); return { note: { ...body.ref, audit: body.audit } }; };
    loadBoard = async () => {};
    timeSay = (message) => window.__said.push(message);`);
  await page.run(`(async () => { const ctx = timeContext(); const n = ctx.notesByDay['2026-12-15'].find((x) => x.at === '14:00'); await auditMark(ctx, '2026-12-15', n, 'fine'); await auditMark(ctx, '2026-12-15', ctx.notesByDay['2026-12-15'].find((x) => x.at === '11:30'), 'ignored'); })()`);
  assert.deepStrictEqual(run(page, 'window.__sent'), [['PATCH', '/api/notes', 'fine'], ['PATCH', '/api/notes', 'ignored']]);
  assert.deepStrictEqual(run(page, 'window.__said'), ['Marked as fine. Tue 15 Dec stays at 4h.', 'Not counted. Tue 15 Dec goes from 4h to 3h30m.']);
});

// A small stand-in tree for the part to draw into, so the test can see what the part asked the page to scroll.
function treePage(page) {
  const scrolled = [];
  const make = (tag) => {
    const classes = new Set();
    const el = {
      tag, children: [], dataset: {}, style: {}, listeners: {}, parent: null, textContent: '',
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); } },
      set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get className() { return [...classes].join(' '); },
      append(...kids) { for (const k of kids) { if (typeof k === 'string') continue; k.parent = el; el.children.push(k); } },
      addEventListener() {},
      setAttribute() {},
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const want = sel.split('.').filter(Boolean);
        const out = [];
        const walk = (n) => { for (const k of n.children) { if (want.every((c) => k.classList.contains(c))) out.push(k); walk(k); } };
        walk(el);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
      scrollIntoView() { scrolled.push(el.dataset.day); },
      focus() {},
    };
    return el;
  };
  page.ctx.document.createElement = make;
  return { scrolled, container: make('div') };
}

test('a redraw of the same day leaves the scroll alone; a change of day brings its button into view', async () => {
  const page = await pageOn();
  const { scrolled, container } = treePage(page);
  const draw = (focusDay) => { page.ctx.focusDayForTest = focusDay; page.run('renderTimeAudit(timeAuditHost, { ...timeContext(), focusDay: focusDayForTest })'); };
  page.ctx.timeAuditHost = container;
  draw('2026-12-14');
  assert.deepStrictEqual(scrolled, ['2026-12-14'], 'the first draw shows the picked day');
  draw('2026-12-14');
  draw('2026-12-14');
  assert.deepStrictEqual(scrolled, ['2026-12-14'], 'a save or a poll that redraws the same day scrolls nothing');
  draw('2026-12-15');
  assert.deepStrictEqual(scrolled, ['2026-12-14', '2026-12-15'], 'another day is brought into view');
});

test('a pressed day leaves only its own notes in the lists; with none pressed every day is there', async () => {
  const page = await pageOn();
  const { container } = treePage(page);
  page.ctx.timeAuditHost = container;
  const draw = (focusDay) => {
    container.children.length = 0;
    page.ctx.focusDayForTest = focusDay;
    page.run('renderTimeAudit(timeAuditHost, { ...timeContext(), focusDay: focusDayForTest })');
    return { days: container.querySelectorAll('.tv-aud-item').map((e) => e.dataset.day), pressed: container.querySelectorAll('.tv-aud-day.active').map((e) => e.dataset.day) };
  };
  assert.deepStrictEqual(draw(null), { days: ['2026-12-14', '2026-12-15', '2026-12-15'], pressed: [] });
  assert.deepStrictEqual(draw('2026-12-14'), { days: ['2026-12-14'], pressed: ['2026-12-14'] });
  assert.deepStrictEqual(draw('2026-12-16'), { days: [], pressed: ['2026-12-16'] });
  assert.deepStrictEqual(draw('2027-01-05'), { days: ['2026-12-14', '2026-12-15', '2026-12-15'], pressed: [] }, 'a day outside the range is no day');
});

test('a Summary cell leads with logged and filled time together, the number the Calendar shows for the day', async () => {
  const page = await pageOn();
  treePage(page);
  const texts = (cell) => { page.ctx.cellForTest = cell; return run(page, "(() => { const e = timeCellEl('td', cellForTest); return [e.querySelector('.tv-hours').textContent, (e.querySelector('.tv-filled') || {}).textContent || null, e.querySelector('.tv-hours').classList.contains('tv-all-filled')]; })()"); };
  assert.deepStrictEqual(texts({ logged: 105, filled: 330 }), ['7h15m', '5h30m filled', false]);
  assert.deepStrictEqual(texts({ logged: 0, filled: 150 }), ['2h30m', 'all filled', true]);
  assert.deepStrictEqual(texts({ logged: 90, filled: 0 }), ['1h30m', null, false]);
});
