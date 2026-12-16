const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { read, section, fenced } = require('./helpers/doc-text');
const { parseConfig, KEY_ORDER } = require('../../plugin/skills/web/scripts/config-store');
const { readSettings } = require('../../plugin/skills/web/scripts/settings-store');
const { readWorkTime } = require('../../plugin/skills/web/scripts/work-time-store');
const logbook = require('../../plugin/skills/web/scripts/logbook-store');
const { makeRoute } = require('../../plugin/skills/web/scripts/route');
const { workParse } = require('../../plugin/skills/web/web/work-time');

// What a person or an agent copies for the Time view: the six config.yaml lines and work-time.yaml
// (the kanban skill's references/config.md), the audit key of a note (references/notes-kit.md), and the
// route bodies and payload keys of the web skill's references/api.md. Each example is read by the real
// store and each key named is the one the code answers.

const configRef = read('plugin', 'skills', 'kanban', 'references', 'config.md');
const notesKit = read('plugin', 'skills', 'kanban', 'references', 'notes-kit.md');
const api = read('plugin', 'skills', 'web', 'references', 'api.md');
const workSection = section(configRef, '## work-time.yaml: the hours of work', '## Migrating');
const apiWork = section(api, '### GET /api/board: `workTime`, and POST /api/work-time', '\n### ');
const apiConfig = section(api, '### POST /api/config', '\n### ');
const apiSettings = section(api, '### GET /api/board: the `settings` key', '\n### ');
const apiNotes = section(api, '### /api/notes (POST, PATCH, DELETE) and POST /api/notes/assign', '### GET /api/cards/<id>/image');

const TIME_KEYS = KEY_ORDER.filter((k) => /^time[A-Z]/.test(k) || k === 'workTime');

function board(files, config = 'name: t\nlogbook: logbook\ntimeTracking: true\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-time-contract-'));
  fs.writeFileSync(path.join(dir, 'config.yaml'), config);
  for (const [name, text] of Object.entries(files || {})) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const minutes = (text) => workParse(text);

test('the six time lines are the keys the config reader reads, and the config reference shows each', () => {
  assert.deepStrictEqual(TIME_KEYS, ['timeTracking', 'timeBy', 'timeMarks', 'timeFill', 'timeFillMode', 'workTime']);
  const example = fenced(configRef, 'yaml')[0];
  for (const key of TIME_KEYS) {
    assert.ok(new RegExp(`^${key}:`, 'm').test(example), `${key} is in the sample`);
    assert.ok(configRef.includes(`\`${key}\``), `${key} has its paragraph`);
  }
  const config = parseConfig(example);
  assert.strictEqual(config.timeTracking, true);
  assert.strictEqual(config.timeBy, '@human');
  assert.deepStrictEqual(config.timeMarks, ['@afk']);
  assert.strictEqual(config.timeFill, 'open');
  assert.strictEqual(config.timeFillMode, 'both');
  assert.strictEqual(config.workTime, true);
});

test('every value the config reference gives a time line is one the reader reads as that value', () => {
  const fills = ['open', 'all'];
  const modes = ['before', 'both'];
  for (const word of fills) assert.strictEqual(parseConfig(`timeFill: ${word}\n`).timeFill, word);
  for (const word of modes) assert.strictEqual(parseConfig(`timeFillMode: ${word}\n`).timeFillMode, word);
  const paragraph = configRef.split('\n').find((l) => l.startsWith('**`timeTracking`'));
  for (const word of [...fills, ...modes, 'never', 'after']) assert.ok(paragraph.includes(`\`${word}\``), `${word} is named`);
});

test('the work-time.yaml example is read as the hours it says', () => {
  const [example] = fenced(workSection, 'yaml');
  const dir = board({ 'work-time.yaml': example });
  try {
    const model = readWorkTime(dir);
    const shown = [...example.matchAll(/\d\d:\d\d-\d\d:\d\d/g)].map((m) => minutes(m[0])[0]);
    const read = [...model.hours.flatMap((e) => [...e.usual, ...Object.values(e.own).flat()]), ...Object.values(model.changed).flat()];
    const asText = (ranges) => ranges.map((r) => r.join('-')).sort();
    assert.deepStrictEqual(asText(read), asText(shown), 'every range the example writes is read');
    assert.strictEqual(model.hours.length, 1);
    assert.strictEqual(model.hours[0].from, '2026-12-14');
    assert.deepStrictEqual(model.hours[0].days, [1, 2, 3, 4, 5]);
    assert.deepStrictEqual(Object.keys(model.hours[0].own), ['5']);
    assert.deepStrictEqual(model.changed['2026-12-19'], [], 'none is a day with no work time');
    assert.ok(Object.keys(model.changed).includes('2026-12-17'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a save writes the work-time.yaml example as the reference shows it', () => {
  const dir = board();
  try {
    assert.ok(workSection.includes('`work-time.yaml`'));
    const route = makeRoute(dir);
    route('POST', '/api/work-time', { from: '2026-12-14', usual: [[540, 720], [780, 1020]], days: [1, 2, 3, 4, 5], own: { 5: [[540, 720]] } });
    route('POST', '/api/work-time', { day: '2026-12-17', ranges: [[540, 720], [780, 960]] });
    route('POST', '/api/work-time', { day: '2026-12-19', ranges: [] });
    assert.strictEqual(fs.readFileSync(path.join(dir, 'work-time.yaml'), 'utf8'), `${fenced(workSection, 'yaml')[0]}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the api reference names every key the settings and the hours answer, and the two bodies of POST /api/work-time', () => {
  const dir = board({ 'work-time.yaml': 'hours:\n  - from: 2026-12-14\n    usual: "09:00-12:00"\nchanged:\n  2026-12-17: none\n' });
  try {
    for (const key of Object.keys(readSettings(dir, []).time)) assert.ok(apiSettings.includes(key), `settings.time.${key}`);
    const answer = makeRoute(dir)('GET', '/api/board').body;
    assert.ok(apiSettings.includes('`time`'));
    const keys = (obj) => `{ ${Object.keys(obj).join(', ')} }`;
    assert.ok(apiWork.includes(keys(answer.workTime)), `workTime is ${keys(answer.workTime)}`);
    assert.ok(apiWork.includes(keys(answer.workTime.hours[0])), `an entry is ${keys(answer.workTime.hours[0])}`);
    const route = makeRoute(dir);
    const bodies = [...apiWork.matchAll(/^- `\{ ([^`]*) \}`/gm)].map((m) => m[1].split(',').map((k) => k.trim()));
    assert.strictEqual(bodies.length, 2);
    const sample = { from: '2026-12-21', usual: [[540, 720]], days: [1], own: {}, day: '2026-12-18', ranges: [[540, 720]], version: readWorkTime(dir).version };
    for (const body of bodies) {
      const sent = Object.fromEntries(body.map((k) => [k, sample[k]]));
      assert.ok(body.every((k) => k in sample), `${body} are keys the route knows`);
      const res = route('POST', '/api/work-time', { ...sent, version: readWorkTime(dir).version });
      assert.strictEqual(res.status, 200, JSON.stringify(res.body));
      assert.deepStrictEqual(Object.keys(res.body), ['workTime']);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('every time key the api reference names is a key the settings route writes, and a value it does not take is refused', () => {
  const dir = board();
  try {
    const route = makeRoute(dir);
    for (const key of TIME_KEYS) {
      assert.ok(apiConfig.includes(`key: "${key}"`), `${key} is documented as a body`);
      const refused = route('POST', '/api/config', { key, value: { not: 'a value' } });
      assert.strictEqual(refused.status, 400, key);
    }
    assert.strictEqual(route('POST', '/api/config', { key: 'timeFill', value: 'all' }).status, 200);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the audit example is read as the keys it says, and the api reference gives the note record the store answers', () => {
  const example = fenced(section(notesKit, '**An audit**', '**A duration**'), 'yaml')[0];
  const dir = board({ 'logbook/2026.10.16.0007.logbook.md': example });
  try {
    const notes = logbook.listNotes(dir);
    assert.deepStrictEqual(notes.map((n) => n.audit), [...example.matchAll(/audit: (\w+)/g)].map((m) => m[1]));
    const keys = `{ ${Object.keys(notes[0]).join(', ')} }`;
    assert.ok(apiNotes.includes(keys), `the note record is ${keys}`);
    for (const value of ['ignored', 'fine']) assert.ok(apiNotes.includes(`"${value}"`), value);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
