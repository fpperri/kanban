const { test } = require('node:test');
const assert = require('node:assert');
const s = require('../../plugin/skills/web/web/settings');

// The Time tracking page's rules apart from the DOM: what each control sends, what the typed handles
// plainly get wrong, and the one plain line each choice carries.

test('the menu says Time tracking is on or off', () => {
  assert.strictEqual(s.settingsPageState('time', { time: { on: true } }, 0), 'on');
  assert.strictEqual(s.settingsPageState('time', { time: { on: false } }, 0), 'off');
});

test('the switch writes true or removes the line, and every save names the version', () => {
  assert.deepStrictEqual(s.settingsTimeBody('timeTracking', true, 'v1'), { key: 'timeTracking', value: true, version: 'v1' });
  assert.deepStrictEqual(s.settingsTimeBody('workTime', false, 'v1'), { key: 'workTime', value: null, version: 'v1' });
  assert.deepStrictEqual(s.settingsTimeBody('timeFill', 'open', 'v1'), { key: 'timeFill', value: 'open', version: 'v1' });
  assert.deepStrictEqual(s.settingsTimeBody('timeFillMode', 'both'), { key: 'timeFillMode', value: 'both' });
});

test('the counted handle is trimmed, and empty removes the line', () => {
  assert.deepStrictEqual(s.settingsTimeBody('timeBy', '  @human ', 'v'), { key: 'timeBy', value: '@human', version: 'v' });
  assert.deepStrictEqual(s.settingsTimeBody('timeBy', '  ', 'v'), { key: 'timeBy', value: null, version: 'v' });
});

test('the marking handles are read from commas and spaces, once each, and sent as a list', () => {
  assert.deepStrictEqual(s.settingsTimeMarksParse('@afk, @hitl  @afk'), ['@afk', '@hitl']);
  assert.deepStrictEqual(s.settingsTimeMarksParse(''), []);
  assert.deepStrictEqual(s.settingsTimeBody('timeMarks', '@afk, @hitl', 'v'), { key: 'timeMarks', value: ['@afk', '@hitl'], version: 'v' });
  assert.deepStrictEqual(s.settingsTimeBody('timeMarks', '', 'v'), { key: 'timeMarks', value: null, version: 'v' });
  assert.strictEqual(s.settingsTimeMarksText(['@afk', '@hitl']), '@afk, @hitl');
});

test('a handle that plainly is not one is refused on the page, empty is fine', () => {
  assert.strictEqual(s.settingsTimeHandleProblem(''), '');
  assert.strictEqual(s.settingsTimeHandleProblem(' @human '), '');
  assert.match(s.settingsTimeHandleProblem('human'), /handle.*@/);
  assert.match(s.settingsTimeHandleProblem('@a b'), /handle/);
  assert.strictEqual(s.settingsTimeMarksProblem('@afk, @hitl'), '');
  assert.strictEqual(s.settingsTimeMarksProblem(''), '');
  assert.match(s.settingsTimeMarksProblem('@afk, hitl'), /hitl.*handle/);
});

test('Fill and Fill mode each have the choices the board reads and a line for each', () => {
  assert.deepStrictEqual(s.SETTINGS_TIME_FILLS.map((c) => c.value), ['never', 'open', 'all']);
  assert.deepStrictEqual(s.SETTINGS_TIME_FILLS.map((c) => c.label), ['Never', 'Only open ended', 'All notes']);
  assert.deepStrictEqual(s.SETTINGS_TIME_MODES.map((c) => c.value), ['after', 'before', 'both']);
  assert.deepStrictEqual(s.SETTINGS_TIME_MODES.map((c) => c.label), ['After', 'Before', 'Both']);
  for (const c of [...s.SETTINGS_TIME_FILLS, ...s.SETTINGS_TIME_MODES]) assert.ok(c.line.length > 20, c.value);
});

test('the page says in words that it needs the logbook while that is off', () => {
  assert.match(s.SETTINGS_TIME_NEEDS_LOGBOOK, /logbook/i);
  assert.strictEqual(s.settingsTimeSwitchBlock({ logbook: { on: false }, time: { on: false } }), s.SETTINGS_TIME_NEEDS_LOGBOOK);
  assert.strictEqual(s.settingsTimeSwitchBlock({ logbook: { on: true }, time: { on: false } }), null);
});
