const { test } = require('node:test');
const assert = require('node:assert');
const p = require('../../plugin/skills/web/web/time-parts');

const part = (label = 'Summary') => ({ label, render() {} });

test('the registry lists the parts that are registered, in the order summary, calendar, audit', () => {
  const parts = p.makeTimeParts();
  assert.deepStrictEqual(parts.list(), []);
  parts.register('audit', { ...part('Audit'), badge: () => 3 });
  parts.register('summary', part('Summary'));
  assert.deepStrictEqual(parts.list().map((x) => x.key), ['summary', 'audit']);
  assert.strictEqual(parts.get('calendar'), null, 'a part not registered has no button');
  assert.strictEqual(parts.get('audit').badge({}), 3);
  assert.strictEqual(parts.get('summary').badge, null);
});

test('registering a key again replaces the part, and a part that is not one is refused', () => {
  const parts = p.makeTimeParts();
  parts.register('summary', part('One'));
  parts.register('summary', part('Two'));
  assert.deepStrictEqual(parts.list().map((x) => x.label), ['Two']);
  assert.throws(() => parts.register('ledger', part()), /summary, calendar, audit/);
  assert.throws(() => parts.register('summary', { label: 'x' }), /render/);
  assert.throws(() => parts.register('summary', { render() {} }), /label/);
  assert.throws(() => parts.register('summary', { ...part(), badge: 4 }), /badge/);
});

test('the page\'s own registry is the module, and only Summary is registered by the time the script loads', () => {
  assert.strictEqual(typeof p.register, 'function');
  assert.strictEqual(typeof p.list, 'function');
  assert.deepStrictEqual(p.list(), [], 'the view registers Summary itself');
});

const note = (day, target, at, duration, extra = {}) => ({ day, target, at, duration: duration || null, by: '@human', note: 'n', index: 0, file: 'f', audit: null, ...extra });
const NOTES = [
  note('2026-12-14', '3', '09:00', '1h'),
  note('2026-12-14', '7', '10:00'),
  note('2026-12-15', '3', '09:00', '30m'),
  note('2026-12-30', '9', '09:00', '1h'),
];
const TIME = { on: true, by: '', marks: [], fill: 'open', mode: 'after', workTime: false };
const input = (extra = {}) => ({ days: ['2026-12-14', '2026-12-15'], today: '2026-12-16', nowMin: 600, time: TIME, workTime: null, notes: NOTES, kindOf: () => 'card', shown: null, goTo() {}, redraw() {}, save: {}, ...extra });

test('the context holds the range\'s days, its lines, its notes by day, the rows and the split', () => {
  const ctx = p.buildTimeContext(input());
  assert.deepStrictEqual(ctx.days, ['2026-12-14', '2026-12-15']);
  assert.deepStrictEqual(Object.keys(ctx.notesByDay), ['2026-12-14', '2026-12-15']);
  assert.strictEqual(ctx.notesByDay['2026-12-14'].length, 2);
  assert.deepStrictEqual(ctx.linesByDay['2026-12-14'].map((l) => [l.note.target, l.logged]), [['3', 60], ['7', 0]]);
  assert.deepStrictEqual(ctx.rows.map((r) => r.target), ['3', '7']);
  assert.strictEqual(ctx.split.shown.length, 2);
  assert.strictEqual(ctx.shown, null);
  assert.strictEqual(ctx.today, '2026-12-16');
  assert.strictEqual(ctx.now, 600);
});

test('a note outside the range is no part of it', () => {
  const ctx = p.buildTimeContext(input());
  assert.ok(!ctx.rows.some((r) => r.target === '9'));
});

test('the context counts with the board\'s own settings: the counted handle, the marks, the fill', () => {
  const notes = [note('2026-12-14', '3', '09:00', '1h', { by: '@human' }), note('2026-12-14', '7', '10:00', null, { by: '@afk' }), note('2026-12-14', '8', '11:00', '1h', { by: '@other' })];
  const ctx = p.buildTimeContext(input({ notes, time: { ...TIME, by: '@human', marks: ['@afk'], fill: 'open', mode: 'after' } }));
  const l = ctx.linesByDay['2026-12-14'];
  assert.deepStrictEqual(l.map((x) => x.note.target), ['3', '7'], 'a handle that does not count is left out');
  assert.strictEqual(l[1].marksOnly, true);
});

test('with work time off the ranges are null; with it on they are the day\'s own, and the usual ones are apart', () => {
  const off = p.buildTimeContext(input());
  assert.strictEqual(off.rangesOf('2026-12-14'), null);
  assert.strictEqual(off.usualOf('2026-12-14'), null);
  const wt = { hours: [], changed: { '2026-12-15': [[540, 720]] }, version: 'v' };
  const on = p.buildTimeContext(input({ time: { ...TIME, workTime: true }, workTime: wt }));
  assert.deepStrictEqual(on.rangesOf('2026-12-14'), [[540, 720], [780, 1020]]);
  assert.deepStrictEqual(on.rangesOf('2026-12-15'), [[540, 720]]);
  assert.deepStrictEqual(on.usualOf('2026-12-15'), [[540, 720], [780, 1020]], 'the usual hours without the day\'s change');
  assert.strictEqual(on.workTime, wt);
});

test('the switch off for the whole view leaves the work ranges null, whatever the line says', () => {
  const ctx = p.buildTimeContext(input({ time: { ...TIME, on: false, workTime: true } }));
  assert.strictEqual(ctx.rangesOf('2026-12-14'), null);
});

test('work time stops a fill at the range\'s edge, and the card goes on in the next range', () => {
  const notes = [note('2026-12-14', '7', '11:00')];
  const wt = { hours: [], changed: { '2026-12-14': [[540, 720]] }, version: 'v' };
  const ctx = p.buildTimeContext(input({ notes, time: { ...TIME, workTime: true }, workTime: wt, today: '2026-12-20' }));
  assert.strictEqual(ctx.linesByDay['2026-12-14'][0].filled, 60, '11:00 to the end of the only range at 12:00');
  const usual = p.buildTimeContext(input({ notes, time: { ...TIME, workTime: true }, workTime: { ...wt, changed: {} }, today: '2026-12-20' }));
  assert.strictEqual(usual.linesByDay['2026-12-14'][0].filled, 60 + 240, 'through the break into the afternoon range, to 17:00');
});

test('today fills only up to now', () => {
  const notes = [note('2026-12-14', '7', '09:00'), note('2026-12-14', '8', '11:00', '1h')];
  const ctx = p.buildTimeContext(input({ notes, today: '2026-12-14', nowMin: 9 * 60 + 40 }));
  assert.strictEqual(ctx.linesByDay['2026-12-14'][0].filled, 40);
  const other = p.buildTimeContext(input({ notes, today: '2026-12-20', nowMin: 9 * 60 + 40 }));
  assert.strictEqual(other.linesByDay['2026-12-14'][0].filled, 120, 'a day before today fills as far as the next note');
});

test('the filter\'s targets cut the split and nothing else: the rows keep every hour', () => {
  const ctx = p.buildTimeContext(input({ shown: new Set(['3']) }));
  assert.deepStrictEqual(ctx.rows.map((r) => r.target), ['3', '7']);
  assert.deepStrictEqual(ctx.split.shown.map((r) => r.target), ['3']);
  assert.ok(ctx.split.outside.logged + ctx.split.outside.filled >= 0);
  assert.ok(ctx.shown instanceof Set);
});

test('the context carries the view\'s own hooks through to a part', () => {
  const goTo = () => {};
  const redraw = () => {};
  const save = { note() {} };
  const ctx = p.buildTimeContext(input({ goTo, redraw, save, focusDay: '2026-12-15' }));
  assert.strictEqual(ctx.goTo, goTo);
  assert.strictEqual(ctx.redraw, redraw);
  assert.strictEqual(ctx.save, save);
  assert.strictEqual(ctx.focusDay, '2026-12-15');
});

// ---------- the saves ----------

function world(over = {}) {
  const calls = [];
  const said = [];
  const failed = [];
  let held = over.workTime || { hours: [], changed: {}, version: 'v1' };
  let version = 1;
  const deps = {
    calls, said, failed,
    api: async (method, path, body) => {
      calls.push([method, path, body]);
      if (over.reject) throw new Error(over.reject);
      if (path === '/api/work-time') {
        version += 1;
        return { workTime: { ...held, version: `v${version}`, ...(over.answer || {}) } };
      }
      return { note: { ...(over.noteAnswer || {}), ...body, ref: undefined, day: body.day || 'D', index: 1, file: 'f2', by: '@human', note: 'n' } };
    },
    reload: async () => { calls.push(['reload']); },
    noteRef: (n) => ({ file: n.file, index: n.index, at: n.at }),
    workTime: () => held,
    take: (wt) => { held = wt; calls.push(['take', wt.version]); },
    say: (message, undo) => said.push({ message, undo }),
    fail: (message) => failed.push(message),
  };
  return deps;
}

test('a note save sends the change, reads the board again and says what it did with an Undo', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  const ok = await saves.note({ day: 'D', target: '3', at: '10:00', duration: null, audit: null, file: 'f', index: 0 }, { audit: 'ignored' }, 'It does not count.');
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(deps.calls[0], ['PATCH', '/api/notes', { ref: { file: 'f', index: 0, at: '10:00' }, audit: 'ignored' }]);
  assert.deepStrictEqual(deps.calls[1], ['reload']);
  assert.strictEqual(deps.said.length, 1);
  assert.strictEqual(deps.said[0].message, 'It does not count.');
  assert.strictEqual(typeof deps.said[0].undo, 'function');
});

test('undoing a note save sends the values the note had, to the note as it is now', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.note({ day: 'D', target: '3', at: '10:00', duration: '1h', audit: null, file: 'f', index: 0 }, { duration: '2h', audit: 'fine' }, 'ok');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0], ['PATCH', '/api/notes', { ref: { file: 'f2', index: 1, at: undefined }, duration: '1h', audit: null }]);
  assert.strictEqual(deps.said[1].message, 'Undone.');
  assert.strictEqual(deps.said[1].undo, null);
});

test('a change of a fine note\'s time that takes its fine away is undone with the fine put back', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.note({ day: 'D', target: '3', at: '10:00', duration: null, audit: 'fine', file: 'f', index: 0 }, { at: '11:00' }, 'Moved.');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0][2].audit, 'fine');
  assert.strictEqual(deps.calls[0][2].at, '10:00');
});

test('a note whose time was none is put back to none', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.note({ day: 'D', target: '3', at: null, duration: null, audit: null, file: 'f', index: 0 }, { at: '09:00' }, 'Timed.');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.strictEqual(deps.calls[0][2].at, null);
});

test('a refused note save says why in words, reads the board again and offers no Undo', async () => {
  const deps = world({ reject: 'The note changed on disk.' });
  const saves = p.makeTimeSaves(deps);
  const ok = await saves.note({ day: 'D', target: '3', at: '10:00', duration: null, audit: null, file: 'f', index: 0 }, { audit: 'fine' }, 'ok');
  assert.strictEqual(ok, false);
  assert.deepStrictEqual(deps.failed, ['The note changed on disk.']);
  assert.deepStrictEqual(deps.calls.map((c) => c[0]), ['PATCH', 'reload']);
  assert.deepStrictEqual(deps.said, []);
});

test('one work day is saved with the version the page holds, and its answer is taken in', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.workDay('2026-12-17', [[540, 720]], 'Thu 17 Dec: 09:00 to 12:00. This day only.');
  assert.deepStrictEqual(deps.calls[0], ['POST', '/api/work-time', { day: '2026-12-17', ranges: [[540, 720]], version: 'v1' }]);
  assert.deepStrictEqual(deps.calls[1], ['take', 'v2']);
  assert.strictEqual(deps.said[0].message, 'Thu 17 Dec: 09:00 to 12:00. This day only.');
});

test('undoing a day with no change before puts the weekday\'s hours back, with the version the answer gave', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.workDay('2026-12-17', [], 'No work time.');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0], ['POST', '/api/work-time', { day: '2026-12-17', ranges: null, version: 'v2' }]);
});

test('undoing a day that was changed before puts that change back', async () => {
  const deps = world({ workTime: { hours: [], changed: { '2026-12-17': [[540, 960]] }, version: 'v1' } });
  const saves = p.makeTimeSaves(deps);
  await saves.workDay('2026-12-17', [[540, 720]], 'Changed.');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0][2].ranges, [[540, 960]]);
});

test('a refused work day says why and reads the board again', async () => {
  const deps = world({ reject: 'work-time.yaml changed on disk.' });
  const saves = p.makeTimeSaves(deps);
  assert.strictEqual(await saves.workDay('2026-12-17', [], 'x'), false);
  assert.deepStrictEqual(deps.failed, ['work-time.yaml changed on disk.']);
  assert.strictEqual(deps.calls[deps.calls.length - 1][0], 'reload');
  assert.deepStrictEqual(deps.said, []);
});

const ENTRY = { from: '2026-12-14', usual: [[540, 720]], days: [1, 2, 3], own: {} };

test('the usual hours are saved from a week on, and undone by the entry that held for it', async () => {
  const before = { from: '2026-12-14', usual: [[540, 720], [780, 1020]], days: [1, 2, 3, 4, 5], own: { 5: [[540, 720]] } };
  const deps = world({ workTime: { hours: [before], changed: {}, version: 'v1' } });
  const saves = p.makeTimeSaves(deps);
  await saves.workHours(ENTRY, 'Usual hours: 09:00 to 12:00. Repeats every week.');
  assert.deepStrictEqual(deps.calls[0], ['POST', '/api/work-time', { from: '2026-12-14', usual: [[540, 720]], days: [1, 2, 3], own: {}, version: 'v1' }]);
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0][2], { from: '2026-12-14', usual: before.usual, days: before.days, own: before.own, version: 'v2' });
});

test('hours added for a new week are undone by writing the entry before it, which the store drops as equal', async () => {
  const earlier = { from: '2026-11-30', usual: [[540, 720], [780, 1020]], days: [1, 2, 3, 4, 5], own: {} };
  const deps = world({ workTime: { hours: [earlier], changed: {}, version: 'v1' } });
  const saves = p.makeTimeSaves(deps);
  await saves.workHours({ ...ENTRY, from: '2026-12-21' }, 'x');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0][2], { from: '2026-12-21', usual: earlier.usual, days: earlier.days, own: {}, version: 'v2' });
});

test('the very first hours are undone by the default week, as nothing was kept before', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.workHours(ENTRY, 'x');
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.calls[0][2].usual, [[540, 720], [780, 1020]]);
  assert.deepStrictEqual(deps.calls[0][2].days, [1, 2, 3, 4, 5]);
});

test('a refused undo says why and reads the board again, with no further Undo', async () => {
  const deps = world();
  const saves = p.makeTimeSaves(deps);
  await saves.workDay('2026-12-17', [], 'x');
  deps.api = async () => { throw new Error('Version changed.'); };
  deps.calls.length = 0;
  await deps.said[0].undo();
  assert.deepStrictEqual(deps.failed, ['Version changed.']);
  assert.strictEqual(deps.said.length, 1);
});

test('a failure with no message still says something', async () => {
  const deps = world();
  deps.api = async () => { throw {}; };
  const saves = p.makeTimeSaves(deps);
  assert.strictEqual(await saves.workHours(ENTRY, 'x'), false);
  assert.deepStrictEqual(deps.failed, ['That was not saved.']);
});

test('the lines a part draws for a day are the filter\'s: the rest of the day is counted but not drawn', () => {
  const none = p.buildTimeContext(input());
  assert.deepStrictEqual(none.shownLinesOf('2026-12-14'), none.linesByDay['2026-12-14']);
  const ctx = p.buildTimeContext(input({ shown: new Set(['3']) }));
  assert.deepStrictEqual(ctx.shownLinesOf('2026-12-14').map((l) => l.note.target), ['3']);
  assert.deepStrictEqual(ctx.linesByDay['2026-12-14'].map((l) => l.note.target), ['3', '7'], 'the counted lines keep every note, so their indexes hold');
  assert.deepStrictEqual(ctx.shownLinesOf('2026-12-25'), []);
});
