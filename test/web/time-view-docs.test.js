const { test } = require('node:test');
const assert = require('node:assert');
const { read, section, fenced } = require('./helpers/doc-text');
const { DEEP_LINK_VIEWS } = require('../../plugin/skills/web/web/deep-link');
const parts = require('../../plugin/skills/web/web/time-parts');
const range = require('../../plugin/skills/web/web/time-range');

// What a person or an agent copies from the web skill's references/time.md and deep-links.md: the view name a link
// carries, the registration an added part copies, the keys of the context a part reads, and the key and shape the
// browser keeps. Each is read by the code that answers it.

const time = read('plugin', 'skills', 'web', 'references', 'time.md');
const links = read('plugin', 'skills', 'web', 'references', 'deep-links.md');
const skill = read('plugin', 'skills', 'web', 'SKILL.md');

test('the views a link can carry, as deep-links.md lists them, are the ones the parser knows', () => {
  const listed = /`\?view=<([a-z|]+)>`/.exec(links)[1].split('|');
  assert.deepStrictEqual(listed.sort(), [...DEEP_LINK_VIEWS].sort());
});

test('the registration time.md shows registers a part, in the order the doc says', () => {
  const example = fenced(time, 'js')[0];
  const call = /register\('(\w+)', (\{.*\})\);/.exec(example);
  assert.ok(call, 'the example is one register call');
  const registry = parts.makeTimeParts();
  registry.register(call[1], eval(`(${call[2]})`));
  assert.deepStrictEqual(registry.list().map((p) => p.key), [call[1]]);
  const order = /listed in the order ([A-Za-z, ]+?),? and any other/.exec(time)[1].split(', ').map((w) => w.toLowerCase());
  assert.deepStrictEqual(order, parts.TIME_PART_ORDER);
});

test('every key of the context time.md names is on the context a part is given', () => {
  const text = section(time, '`ctx` holds what every part reads:', 'ctx.save');
  const named = [...text.matchAll(/`(\w+)(?:\([^`]*\))?`/g)].map((m) => m[1]).filter((k) => k !== 'ctx');
  const ctx = parts.buildTimeContext({ days: ['2026-12-14'], today: '2026-12-14', nowMin: 600, time: { on: true, by: '', marks: [], fill: 'never', mode: 'after', workTime: false }, workTime: null, notes: [], kindOf: () => 'card', shown: null, goTo() {}, redraw() {}, save: {} });
  for (const key of named.filter((k) => !['settings', 'minutes'].includes(k))) assert.ok(key in ctx, `${key} is on the context`);
  assert.ok(named.length >= 12);
});

test('the three saves time.md names are the ones the context offers', () => {
  const saves = parts.makeTimeSaves({ api() {}, reload() {}, noteRef() {}, workTime: () => null, take() {}, say() {}, fail() {} });
  for (const name of ['note', 'workDay', 'workHours']) {
    assert.strictEqual(typeof saves[name], 'function', name);
    assert.ok(time.includes(`\`${name}(`), `${name} is in the doc`);
  }
});

test('the choice the browser keeps is the key and the shape time.md says', () => {
  const seen = {};
  const storage = { getItem: (k) => (k in seen ? seen[k] : null), setItem: (k, v) => { seen[k] = v; }, removeItem: (k) => { delete seen[k]; } };
  range.timePrefsSave(storage, 'plan', { part: 'summary', kind: 'week' });
  const [key] = Object.keys(seen);
  assert.ok(key.endsWith('.time.view'), key);
  assert.ok(time.includes('`time.view`') && time.includes('`{part, kind}`'));
  assert.deepStrictEqual(JSON.parse(seen[key]), { part: 'summary', kind: 'week' });
});

test('the web skill lists time.md', () => {
  assert.ok(skill.includes('`references/time.md`'));
});
