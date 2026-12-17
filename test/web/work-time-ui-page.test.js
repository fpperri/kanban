const { test } = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./helpers/page-vm');

// The gear's hours editor on the real page, run in a vm (helpers/page-vm.js): what it draws for Steps and for
// the Week strip, and what each change sends and says. The saves are the Time view's own (timeSaves), so what
// is pinned here is that the editor uses them: the body, the version it read, the words, the Undo, the words of
// a refusal. The rules are pinned in work-time-edit.test.js; dragging and the drawn page are the `time-hours`
// scenario.

const TIME_ON = { on: true, by: '', marks: [], fill: 'never', mode: 'after', workTime: true };
const USUAL = [[540, 720], [780, 1020]];
const MONDAY = '2026-12-14';

function boardWith(workTime) {
  return {
    projectName: 'plan', statuses: ['backlog', 'todo', 'doing', 'done'], priorities: ['High', 'Normal', 'Low'],
    assignees: [], tags: [], types: [], notifications: [], active: [], archived: [], iterations: false, groups: null,
    logbook: { folder: 'logbook', notes: [] },
    settings: { time: TIME_ON },
    workTime,
  };
}

async function pageOn({ workTime = { hours: [], changed: {}, version: 'v1' }, stored = {}, lock = null } = {}) {
  const board = boardWith(workTime);
  if (lock) board.settings.lock = lock;
  const page = loadPage({ board, stored });
  page.ctx.localTodayStr = () => '2026-12-16';
  await page.start();
  assert.deepStrictEqual(page.failures.map((e) => e.message), []);
  const calls = [];
  const said = [];
  const toasts = [];
  page.said = said;
  page.toasts = toasts;
  page.calls = calls;
  page.ctx.toast = (m) => toasts.push(m);
  page.ctx.timeSay = (message, undo) => said.push({ message, undo });
  page.ctx.api = async (method, path, body) => {
    calls.push({ method, path, body: JSON.parse(JSON.stringify(body)) });
    if (page.refuse) throw Object.assign(new Error(page.refuse), { status: 400 });
    const hours = (page.run('state.workTime.hours') || []).filter((h) => h.from !== body.from).concat([{ from: body.from, usual: body.usual, days: body.days, own: body.own }]);
    return { workTime: { hours, changed: {}, version: `v${calls.length + 1}` } };
  };
  page.ctx.loadBoard = async () => {};
  page.run('workTimeEnsure()');
  return page;
}

const html = (page) => page.run('workTimeHtml()');
const settle = async (page) => { await page.run('workTimeUi.tail'); await page.settle(); };

test('Steps draw the quick form, the lunch, + range and the two folds, with the words of the contract', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.work-time.look': 'steps' } });
  const out = html(page);
  assert.match(out, /Usual hours, every week/);
  assert.match(out, /What you set here repeats every week, from this week on\. These are the first hours you set, so past weeks use them too\./);
  assert.match(out, /To change one day only, drag its red line on the calendar\./);
  for (const [name, value] of [['Work starts', '09:00'], ['Work ends', '17:00'], ['Lunch starts', '12:00'], ['Lunch ends', '13:00']]) {
    assert.match(out, new RegExp(`value="${value}" aria-label="${name}"`), name);
  }
  assert.match(out, /\+ range/);
  assert.match(out, /Days you work/);
  assert.match(out, /Different hours on some weekdays/);
  assert.match(out, /aria-pressed="true"[^>]*>Steps/);
  assert.match(out, /aria-pressed="false"[^>]*>Week strip/);
  assert.ok(!/Back to usual hours/.test(out), 'nothing is different yet, and the folds are shut');
});

test('with hours from an earlier week the page says past weeks stay as they were', async () => {
  const page = await pageOn({ workTime: { hours: [{ from: '2026-12-07', usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }], changed: {}, version: 'v1' } });
  const out = html(page);
  assert.match(out, /from this week on\. Past weeks stay as they were\./);
  assert.ok(!/first hours you set/.test(out));
});

test('the folds open to the days and to the weekdays, each worked weekday with its ranges, + range and Back to usual hours', async () => {
  const page = await pageOn({ workTime: { hours: [{ from: MONDAY, usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: [[540, 720]] } }], changed: {}, version: 'v1' }, stored: { 'kanban.plan.work-time.look': 'steps' } });
  page.run('workTimeUi.openDays = true; workTimeUi.openWd = true');
  const out = html(page);
  assert.match(out, /Different hours on some weekdays \(Fri\)/);
  assert.strictEqual((out.match(/class="wt-chip"/g) || []).length, 7);
  assert.match(out, /Every Friday/);
  assert.match(out, /Back to usual hours/);
  assert.strictEqual((out.match(/>Back to usual hours</g) || []).length, 1, 'for Friday only');
  assert.strictEqual((out.match(/class="wt-wd"/g) || []).length, 5);
});

test('the Week strip draws a row for the usual hours and one for each weekday, a bar for each range, with red ends and a +', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.work-time.look': 'strip' } });
  const out = html(page);
  assert.strictEqual((out.match(/class="wt-srow/g) || []).length, 1 + 1 + 7, 'the scale, Usual and the seven weekdays');
  assert.strictEqual((out.match(/class="wt-bar/g) || []).length, 2 + 5 * 2, 'Usual has two ranges and five weekdays follow it');
  assert.strictEqual((out.match(/class="wt-grab"/g) || []).length, 2 * (2 + 5 * 2));
  assert.strictEqual((out.match(/\+<\/button>/g) || []).length, 8);
  assert.match(out, /aria-label="Every Friday 09:00 to 12:00"/);
  assert.ok(!/class="wt-tag"/.test(out), 'no range is picked');
});

test('a picked bar shows its two times with a ×, and the last range of the usual hours has none', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.work-time.look': 'strip' } });
  page.run("workTimeUi.picked = 'usual:1'");
  let out = html(page);
  assert.match(out, /<span class="wt-tag"[^>]*>13:00 to 17:00<button[^>]*aria-label="Remove Usual hours 13:00 to 17:00"/);
  const one = await pageOn({ workTime: { hours: [{ from: MONDAY, usual: [[540, 1020]], days: [1], own: {} }], changed: {}, version: 'v1' }, stored: { 'kanban.plan.work-time.look': 'strip' } });
  one.run("workTimeUi.picked = 'usual:0'");
  out = html(one);
  assert.match(out, /<span class="wt-tag"[^>]*>09:00 to 17:00<\/span>/);
  one.run("workTimeUi.picked = '1:0'");
  assert.match(html(one), /09:00 to 17:00<button[^>]*aria-label="Remove Every Monday 09:00 to 17:00"/, 'a weekday\'s last range can go: it is a day off then');
});

test('the markup has no style attribute, which the page\'s CSP blocks: the places are data the script sets once drawn', async () => {
  const page = await pageOn({ stored: { 'kanban.plan.work-time.look': 'strip' } });
  page.run("workTimeUi.picked = 'usual:0'");
  const strip = html(page);
  assert.ok(!/\sstyle=/.test(strip));
  assert.match(strip, /data-pl="bar:540:720"/);
  assert.match(strip, /data-pl="grab:720"/);
  assert.match(strip, /data-pl="tag:540:720"/);
  assert.match(strip, /data-pl="mark:360"[^>]*>6</);
  page.run("workTimeUi.look = 'steps'");
  assert.ok(!/\sstyle=/.test(html(page)));
});

test('a day that is off draws its row without a bar, and a day with its own hours has Back to usual hours under its row', async () => {
  const page = await pageOn({ workTime: { hours: [{ from: MONDAY, usual: USUAL, days: [1, 2, 3, 4, 5], own: { 5: [[540, 720]] } }], changed: {}, version: 'v1' }, stored: { 'kanban.plan.work-time.look': 'strip' } });
  const out = html(page);
  assert.match(out, /wt-srow[^"]*wt-off" data-row="6"/);
  assert.match(out, /wt-srow[^"]*wt-off" data-row="0"/);
  assert.match(out, /data-row="5"><button[^>]*>Fri<\/button><div class="wt-track" data-key="5"><div class="wt-bar"[^>]*aria-label="Every Friday 09:00 to 12:00"[^>]*><\/div>(?:<div class="wt-grab"[^>]*><\/div>){2}<\/div><button[^>]*>\+<\/button><\/div><div class="wt-back"><button[^>]*aria-label="Every Friday: back to usual hours"/);
});

test('the look is kept in the browser and starts as Week strip', async () => {
  const stored = {};
  const page = await pageOn({ stored });
  assert.strictEqual(page.run('workTimeUi.look'), 'strip');
  page.run("workTimeUi.look = 'steps'; kanbanWorkTimeEdit.hoursLookSave(prefsStorage(), state.projectName, workTimeUi.look)");
  assert.strictEqual(stored['kanban.plan.work-time.look'], 'steps');
  const again = await pageOn({ stored });
  assert.strictEqual(again.run('workTimeUi.look'), 'steps');
});

test('a change posts the hours from this week\'s Monday through the Time view\'s saves, and says what it did with the first-hours sentence', async () => {
  const page = await pageOn();
  page.run("workTimeChange({ do: 'quick', set: { from: 8 * 60 } })");
  await settle(page);
  assert.deepStrictEqual(page.calls, [{ method: 'POST', path: '/api/work-time', body: { from: MONDAY, usual: [[480, 720], [780, 1020]], days: [1, 2, 3, 4, 5], own: {}, version: 'v1' } }]);
  assert.strictEqual(page.said.length, 1);
  assert.strictEqual(page.said[0].message, 'Usual hours: 08:00 to 12:00, 13:00 to 17:00. Repeats every week. These are the first hours you set, so past weeks use them too.');
  assert.strictEqual(typeof page.said[0].undo, 'function');
});

test('a later change says only that it repeats, and one weekday\'s hours are said as that weekday', async () => {
  const page = await pageOn({ workTime: { hours: [{ from: '2026-12-07', usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }], changed: {}, version: 'v1' } });
  page.run("workTimeChange({ do: 'time', key: 5, i: 1, end: 1, to: 16 * 60 })");
  await settle(page);
  assert.strictEqual(page.said[0].message, 'Every Friday: 09:00 to 12:00, 13:00 to 16:00. Repeats every week.');
  assert.deepStrictEqual(page.calls[0].body.own, { 5: [[540, 720], [780, 960]] });
  assert.strictEqual(page.calls[0].body.from, MONDAY);
});

test('Undo puts the week the change replaced back, and the changes after it use the version the answer gave', async () => {
  const page = await pageOn({ workTime: { hours: [{ from: '2026-12-07', usual: USUAL, days: [1, 2, 3, 4, 5], own: {} }], changed: {}, version: 'v1' } });
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  page.run("workTimeChange({ do: 'day', weekday: 0, on: true })");
  await settle(page);
  assert.deepStrictEqual(page.calls.map((c) => c.body.version), ['v1', 'v2'], 'the second change waited for the first');
  assert.deepStrictEqual(page.calls[1].body.days, [1, 2, 3, 4, 5, 6, 0], 'and started from the hours the first left');
  assert.strictEqual(page.said[1].message, 'Days you work: Mon, Tue, Wed, Thu, Fri, Sat, Sun. Repeats every week.');
  await page.said[1].undo();
  assert.deepStrictEqual(page.calls[2].body, { from: MONDAY, usual: USUAL, days: [1, 2, 3, 4, 5, 6], own: {}, version: 'v3' }, 'the second change is undone: the week goes back to what the first left, on the version the second answered');
});

test('a change made right after Undo waits for it, and starts from the hours it put back', async () => {
  const page = await pageOn();
  page.run("workTimeChange({ do: 'day', weekday: 5, on: false })");
  await settle(page);
  const answer = page.ctx.api;
  let letGo;
  const held = new Promise((r) => { letGo = r; });
  page.ctx.api = async (...args) => { if (page.calls.length === 1) await held; return answer(...args); };
  page.said[0].undo();
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  letGo();
  await settle(page);
  await settle(page);
  assert.strictEqual(page.calls.length, 3);
  assert.deepStrictEqual(page.calls[2].body.days, [1, 2, 3, 4, 5, 6], 'Friday is back before Saturday is added');
  assert.strictEqual(page.calls[2].body.version, 'v3', 'the version the Undo left');
});

test('a change that changes nothing, or breaks a rule, sends nothing: the rule\'s words show under the editor', async () => {
  const page = await pageOn();
  page.run("workTimeChange({ do: 'quick', set: { from: 9 * 60 } })");
  await settle(page);
  assert.deepStrictEqual(page.calls, []);
  page.run("workTimeChange({ do: 'quick', set: { from: 18 * 60 } })");
  await settle(page);
  assert.deepStrictEqual(page.calls, []);
  assert.match(page.run('workTimeUi.error'), /Lunch sits inside your hours/);
  assert.match(html(page), /role="alert" data-wt-error>Lunch sits inside your hours/);
  page.run("workTimeChange({ do: 'quick', set: { from: 8 * 60 } })");
  await settle(page);
  assert.strictEqual(page.run('workTimeUi.error'), '', 'the next change clears the words');
});

test('a refusal shows its words under the editor and in the page\'s toast, with no Undo, and the fields are drawn from the board', async () => {
  const page = await pageOn();
  page.refuse = 'The hours already change from 2026-12-21; hours are set from the latest entry on, so nothing was saved.';
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  await settle(page);
  assert.strictEqual(page.said.length, 0);
  assert.deepStrictEqual(page.toasts, [page.refuse]);
  assert.strictEqual(page.run('workTimeUi.error'), page.refuse);
  assert.match(html(page), /data-wt-error>The hours already change from 2026-12-21/);
});

test('a locked sheet, as in a built page, sends nothing and draws its controls disabled', async () => {
  const page = await pageOn({ lock: 'a desk job' });
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  await settle(page);
  assert.deepStrictEqual(page.calls, []);
  assert.match(html(page), /data-wk="add:usual"[^>]*disabled/);
  page.run("workTimeUi.look = 'steps'");
  const out = html(page);
  assert.match(out, /aria-label="Work starts" [^>]*disabled/);
  assert.match(out, /disabled[^>]*>\+ range/);
});

test('settings-ui hands the empty place to the editor only while the Work time switch is on', async () => {
  const page = await pageOn();
  page.run("state.settings = { ...state.settings, logbook: { on: true, folder: 'logbook' }, time: { ...state.settings.time, workTime: false } }");
  const filled = [];
  page.ctx.workTimeEditorFill = () => filled.push('filled');
  page.run("settingsTimeNodes()");
  assert.deepStrictEqual(filled, []);
  page.run("state.settings = { ...state.settings, time: { ...state.settings.time, workTime: true } }");
  page.run("settingsTimeNodes()");
  assert.deepStrictEqual(filled, ['filled']);
});

test('the Time view\'s saves tell the editor, so it is drawn again after an Undo or a refusal too', async () => {
  const page = await pageOn();
  const heard = [];
  page.ctx.workTimeEditorHeard = (what, message) => heard.push([what, message]);
  page.refuse = 'No.';
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  await settle(page);
  assert.deepStrictEqual(heard, [['refused', 'No.'], ['read', undefined]]);
  heard.length = 0;
  page.refuse = null;
  page.run("workTimeChange({ do: 'day', weekday: 6, on: true })");
  await settle(page);
  assert.deepStrictEqual(heard, [['saved', undefined]]);
});

test('the docs name the browser key of the look and the files of the editor the page loads', () => {
  const { read } = require('./helpers/doc-text');
  const time = read('plugin', 'skills', 'web', 'references', 'time.md');
  const internals = read('plugin', 'skills', 'web', 'references', 'internals.md');
  const seen = {};
  const storage = { getItem: (k) => (k in seen ? seen[k] : null), setItem: (k, v) => { seen[k] = v; }, removeItem: (k) => { delete seen[k]; } };
  require('../../plugin/skills/web/web/work-time-edit').hoursLookSave(storage, 'plan', 'steps');
  const [key] = Object.keys(seen);
  assert.ok(time.includes(`\`${key.replace(/^kanban\.plan\./, '')}\``), `time.md names ${key}`);
  assert.strictEqual(seen[key], 'steps');
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', 'app.html'), 'utf8');
  for (const file of ['work-time-edit.js', 'work-time-ui.js']) {
    assert.ok(internals.includes(`\`${file}\``), `internals.md names ${file}`);
    assert.ok(html.includes(`<script src="/${file}"></script>`), `app.html loads ${file}`);
  }
});
