const { test } = require('node:test');
const assert = require('node:assert');
const { openPalette, note } = require('./helpers/palette-page');

// The board's default duration (config.yaml noteDuration) in the notes palette's write bar of the real
// page (helpers/palette-page.js): the duration field starts at it whenever the bar is made ready for a
// new note, what is typed or picked for one note wins, and a default never makes a write fail. The
// rules are notes.js, tested apart (notes.test.js).

const NOTES = [note('2026-11-03', '7', '10:30', '@human', 'a note')];

async function open(noteDuration, { clock = [2026, 10, 3, 16, 40], subject = "{ kind: 'card-notes', id: '7' }" } = {}) {
  const p = await openPalette({ notes: NOTES.map((n) => ({ ...n })) });
  p.calls = [];
  const realFetch = p.page.ctx.fetch;
  p.page.ctx.fetch = async (url, opts = {}) => {
    if (opts.method && opts.method !== 'GET') {
      const body = JSON.parse(opts.body);
      p.calls.push(body);
      const made = { day: body.day, target: body.target, at: body.at || null, duration: body.duration || null, by: '@human', note: body.note, index: 9, file: 'f' };
      p.board.logbook.notes.push(made);
      return { ok: true, status: 201, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ note: made }) };
    }
    return realFetch(url, opts);
  };
  if (noteDuration !== undefined) p.page.run(`state.settings = { noteDuration: ${JSON.stringify(noteDuration)} }`);
  p.page.run(`kanbanDays.setClock(() => new Date(${clock.join(', ')}))`);
  p.page.run('renderBoard = () => {};');
  p.page.run(`openNotes(${subject})`);
  p.set = (field, value) => { p.ui()[field].value = value; p.ui()[field].fire('input', {}); };
  p.box = (text) => { p.set('input', text); p.ui().input.focus(); };
  p.enter = async () => { p.press(p.ui().input, 'Enter'); await p.page.settle(); };
  p.sent = () => p.calls.map((b) => [b.at, b.duration]);
  return p;
}

test('with the setting on, the duration field starts at it when the palette opens, and one Enter writes it', async () => {
  const p = await open('15m');
  assert.strictEqual(p.ui().duration.value, '15m');
  p.set('time', '10:30');
  p.box('small effort');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['10:30', '15m']]);
});

test('with no setting, or one that is not a duration, the field starts empty and a note has none', async () => {
  for (const held of [undefined, '', 'soon']) {
    const p = await open(held);
    assert.strictEqual(p.ui().duration.value, '', String(held));
    p.set('time', '10:30');
    p.box('plain');
    await p.enter();
    assert.deepStrictEqual(p.sent(), [['10:30', undefined]], String(held));
  }
});

test('a duration typed for one note wins, and the field is at the default again for the next', async () => {
  const p = await open('15m');
  p.set('time', '10:30');
  p.set('duration', '2h');
  p.box('long one');
  await p.enter();
  assert.strictEqual(p.ui().duration.value, '15m');
  p.box('short one');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['10:30', '2h'], ['10:30', '15m']]);
});

test('clearing the field writes that one note with no duration, and the next starts at the default', async () => {
  const p = await open('15m');
  p.set('time', '10:30');
  p.set('duration', '');
  p.box('no length');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['10:30', undefined]]);
  assert.strictEqual(p.ui().duration.value, '15m');
});

test('an untimed note is written with no duration, whatever the setting', async () => {
  const p = await open('15m');
  p.ui().untimed.checked = true;
  p.ui().untimed.fire('change', {});
  p.box('no start');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['', undefined]]);
  const q = await open('15m', { subject: "{ kind: 'untimed', day: '2026-11-03' }" });
  q.box('on the untimed row');
  await q.enter();
  assert.deepStrictEqual(q.sent(), [['', undefined]]);
});

test('a default that would end after 24:00 gives the note the length that ends at 24:00, and the write goes through', async () => {
  const p = await open('1h');
  p.set('time', '23:30');
  p.box('late');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['23:30', '30m']]);
  const q = await open('1h', { clock: [2026, 10, 3, 23, 50] });
  q.box('now, late');
  await q.enter();
  assert.deepStrictEqual(q.sent(), [['23:50', '10m']]);
});

test('a length at the start of the line beats the default', async () => {
  const p = await open('15m');
  p.set('time', '10:30');
  p.box('1h30 typed in the line');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['10:30', '1h30m']]);
});

test('a bar opened with a time filled in (a Calendar slot) starts at the default too', async () => {
  const p = await open('30m', { subject: "{ kind: 'slot', day: '2026-11-03', fromMin: 540, toMin: 600 }" });
  assert.strictEqual(p.ui().duration.value, '30m');
  p.box('in the slot');
  await p.enter();
  assert.deepStrictEqual(p.sent(), [['09:00', '30m']]);
});

test('aiming the bar anew from no time starts the field at the default; from a slot it keeps what the field held', async () => {
  const aim = async (subject) => {
    const p = await open('30m', { subject });
    p.set('duration', '2h');
    p.box('#7');
    await p.enter();
    return p.ui().duration.value;
  };
  assert.strictEqual(await aim('{}'), '30m');
  assert.strictEqual(await aim("{ kind: 'slot', day: '2026-11-03', fromMin: 540, toMin: 600 }"), '2h');
});
