const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const rn = require('../../plugin/skills/web/scripts/rename-store');
const { readNotifications } = require('../../plugin/skills/web/scripts/notifications-store');

// Renaming a card on purpose (rename-store.js): the plan is computed first and writes nothing, the apply
// moves the card file and its note folders in a crash-safe order under a journal, checks the board and
// tells the human both titles. Everything here runs on a temporary board folder.

const CONFIG = [
  'name: t', 'nextId: 40', 'idDigits: 4', 'groups: .groups', 'iterations: true',
  'logbook: .logbook/<iteration>/<card>', 'scratchpad: .scratchpad/<iteration>/<card>', 'todos: .todo/<iteration>/<card>',
  'prefixes:', '  I: .groups/iteration', '',
].join('\n');
const card = (id, title, extra = '', body = '') => `---\nid: ${id}\nstatus: todo\npriority: Normal\n${extra}waiting_for: []\ntags: []\nupdated: 2026-12-01T10:00:00\n---\n\n# ${title}\n\n${body}`;
const day = (note) => `---\nentries:\n  - at: "09:10"\n    by: "@human"\n    note: ${note}\n---\n`;
const OLD = '0007.old-title.card.md';

const SEED = {
  'config.yaml': CONFIG,
  [OLD]: card(7, 'Old title', '', 'Shot: ![shot](.scratchpad/0007.old-title/shot.png) and [pad](.scratchpad/0007.old-title/notes.md).\n\n## Narrative\n\n- **Opened.** Seen in ![early](.scratchpad/0007.old-title/early.png).\n'),
  '0003.three.card.md': card(3, 'Three', '', 'See [seven](0007.old-title.card.md#top) and #7 Old title.\n'),
  '0004.four.card.md': card(4, 'Four', 'parent: 7\n', ''),
  'archived/q4/0002.two.card.md': card(2, 'Two', '', ''),
  '.groups/iteration/0001.zephyr-1.md': '---\nid: I1\nname: zephyr-1\ncards: [3, 7]\n---\n',
  '.logbook/0005.sprint/0007.old-title/2026.12.01.0007.logbook.md': day('about `t#7 Old title`'),
  '.logbook/0005.sprint/0007.old-title/2026.12.02.0007.logbook.md': day('second'),
  '.scratchpad/0007.old-title/0007.scratchpad.md': 'pad body\n',
  '.scratchpad/0007.old-title/shot.png': 'png',
  '.scratchpad/0007.old-title/sub/inner.md': 'inner\n',
  '.todo/0007.old-title/0007.todo.md': '- [ ] a\n',
  '.todo/0003.three/0003.todo.md': '- [ ] other\n',
  'notifications.md': '- id: 1\n  at: "2026-12-01T09:00:00"\n  from: "agent:#1"\n  level: info\n  message: "`t#7 Old title` opened."\n  read: false\n',
};

function board(files = SEED) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-rename-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

function tree(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (e.isDirectory()) { out[`${rel}/`] = null; walk(full); } else out[rel] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return out;
}

const text = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const has = (dir, rel) => fs.existsSync(path.join(dir, rel));
const NEW = '0007.new-title.card.md';

test('a plan writes nothing and is the same plan every time', () => {
  const dir = board();
  const before = tree(dir);
  const a = rn.plan(dir, 7, 'New title');
  const b = rn.plan(dir, '7', 'New title');
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(tree(dir), before);
  assert.deepStrictEqual(a.file, { from: OLD, to: NEW });
  assert.deepStrictEqual(a.errors, []);
  assert.strictEqual(a.board, 't');
  assert.strictEqual(a.oldTitle, 'Old title');
  assert.deepStrictEqual(a.folders.map((m) => [m.from, m.to, m.files]), [
    ['.logbook/0005.sprint/0007.old-title', '.logbook/0005.sprint/0007.new-title', 2],
    ['.scratchpad/0007.old-title', '.scratchpad/0007.new-title', 3],
    ['.todo/0007.old-title', '.todo/0007.new-title', 1],
  ]);
});

test('a card that is not there, an empty title and a title that changes nothing are refused', () => {
  const dir = board();
  assert.throws(() => rn.plan(dir, 99, 'x'), { status: 404 });
  assert.throws(() => rn.plan(dir, 7, '   '), { status: 400 });
  assert.throws(() => rn.plan(dir, 7, 5), { status: 400 });
  assert.match(rn.plan(dir, 7, 'Old title').errors[0], /nothing to rename/);
  assert.throws(() => rn.apply(dir, 7, 'Old title'), { status: 409 });
});

test('the file name takes the slug like createCard: empty slug, past the id width, collision suffix', () => {
  const dir = board();
  assert.strictEqual(rn.plan(dir, 7, '!!!').file.to, '0007.card.md');
  const long = `${'word '.repeat(60)}end`;
  const to = rn.plan(dir, 7, long).file.to;
  assert.ok(to.length < 200 && to.startsWith('0007.word-word'), to);
  fs.writeFileSync(path.join(dir, NEW), card(8, 'Taken'));
  assert.strictEqual(rn.plan(dir, 7, 'New title').file.to, '0007.new-title-2.card.md');
  assert.strictEqual(rn.plan(dir, 7, 'New title').folders[0].to, '.logbook/0005.sprint/0007.new-title-2');

  const wide = board({ ...SEED, 'config.yaml': CONFIG.replace('idDigits: 4', 'idDigits: 1'), '0012.twelve.card.md': card(12, 'Twelve') });
  assert.strictEqual(rn.plan(wide, 12, 'Brand new').file.to, 'brand-new.card.md');
  assert.strictEqual(rn.plan(wide, 12, '??').file.to, 'card-12.card.md');
});

test('the card keeps its own file when the slug does not change, and the title and notes still move', () => {
  const dir = board();
  const p = rn.plan(dir, 7, 'OLD  title!');
  assert.strictEqual(p.file.to, OLD);
  assert.strictEqual(p.errors.length, 0);
  const r = rn.apply(dir, 7, 'OLD  title!');
  assert.ok(r.ok);
  assert.match(text(dir, OLD), /^# OLD {2}title!$/m);
  assert.ok(!has(dir, '0007.card.md'));
});

test('an archived card is renamed inside its own package folder', () => {
  const dir = board();
  const r = rn.apply(dir, 2, 'Second');
  assert.ok(r.ok);
  assert.ok(has(dir, 'archived/q4/0002.second.card.md') && !has(dir, 'archived/q4/0002.two.card.md'));
  assert.ok(r.plan.warnings.some((w) => /archived/.test(w)));
  assert.strictEqual(fs.readdirSync(path.join(dir, 'archived')).length, 1);
});

test('apply moves the card, the note folders and nothing keyed by the id', () => {
  const dir = board();
  const before = tree(dir);
  const r = rn.apply(dir, 7, 'New title');
  assert.ok(r.ok, JSON.stringify(r.verify.checks.filter((c) => !c.ok)));
  assert.ok(!has(dir, OLD) && has(dir, NEW));
  for (const [from, to] of [['.logbook/0005.sprint/0007.old-title', '.logbook/0005.sprint/0007.new-title'], ['.scratchpad/0007.old-title', '.scratchpad/0007.new-title'], ['.todo/0007.old-title', '.todo/0007.new-title']]) {
    assert.ok(!has(dir, from) && has(dir, to), `${from} moved to ${to}`);
  }
  assert.strictEqual(text(dir, '.scratchpad/0007.new-title/sub/inner.md'), 'inner\n');
  assert.ok(has(dir, '.logbook/0005.sprint/0007.new-title/2026.12.02.0007.logbook.md'), 'the day file keeps its name');
  const after = tree(dir);
  for (const rel of ['0003.three.card.md', '0004.four.card.md', '.groups/iteration/0001.zephyr-1.md', '.todo/0003.three/0003.todo.md', 'archived/q4/0002.two.card.md', 'config.yaml']) {
    assert.strictEqual(after[rel], before[rel], `${rel} is untouched`);
  }
  assert.ok(!has(dir, '.rename-7.journal.json'), 'the journal is gone');
  assert.ok(!Object.keys(after).some((k) => k.endsWith('.tmp')));
  const note = text(dir, '.logbook/0005.sprint/0007.new-title/2026.12.01.0007.logbook.md');
  assert.strictEqual(note, before['.logbook/0005.sprint/0007.old-title/2026.12.01.0007.logbook.md'], 'a note keeps its words');
});

test('the card text: new H1, updated bumped, one narrative bullet, the earlier bullets as they were, own links followed', () => {
  const dir = board();
  rn.apply(dir, 7, 'New title');
  const t = text(dir, NEW);
  assert.match(t, /^# New title$/m);
  assert.doesNotMatch(t, /^# Old title/m);
  assert.doesNotMatch(t, /updated: 2026-12-01T10:00:00/);
  assert.match(t, /^updated: \d{4}-\d\d-\d\dT/m);
  assert.ok(t.includes('![shot](.scratchpad/0007.new-title/shot.png) and [pad](.scratchpad/0007.new-title/notes.md)'));
  assert.ok(t.includes('- **Opened.** Seen in ![early](.scratchpad/0007.old-title/early.png).'), 'the earlier bullet is not rewritten');
  assert.ok(t.endsWith('- **Renamed the card.** Title "Old title" -> "New title"; file 0007.old-title.card.md -> 0007.new-title.card.md; note folders moved to match.\n'));
  assert.strictEqual(t.match(/Renamed the card/g).length, 1);
  assert.match(t, /^id: 7$/m);
});

test('a card with no narrative section gets one', () => {
  const dir = board({ ...SEED, [OLD]: card(7, 'Old title', '', 'plain\n') });
  rn.apply(dir, 7, 'New title');
  assert.match(text(dir, NEW), /plain\n\n## Narrative\n\n- \*\*Renamed the card\.\*\*/);
});

test('a folder that already carries the new name is merged, and a name that would be overwritten refuses the rename', () => {
  const dir = board({ ...SEED, '.scratchpad/0007.new-title/extra.md': 'extra\n' });
  const p = rn.plan(dir, 7, 'New title');
  const pad = p.folders.find((m) => m.from === '.scratchpad/0007.old-title');
  assert.strictEqual(pad.merge, true);
  assert.strictEqual(pad.expect, 4);
  const r = rn.apply(dir, 7, 'New title');
  assert.ok(r.ok, JSON.stringify(r.verify.checks.filter((c) => !c.ok)));
  assert.ok(has(dir, '.scratchpad/0007.new-title/extra.md') && has(dir, '.scratchpad/0007.new-title/shot.png'));
  assert.ok(!has(dir, '.scratchpad/0007.old-title'));

  const clash = board({ ...SEED, '.scratchpad/0007.new-title/shot.png': 'other' });
  const before = tree(clash);
  assert.match(rn.plan(clash, 7, 'New title').errors.join(), /shot\.png.*overwrite/);
  assert.throws(() => rn.apply(clash, 7, 'New title'), { status: 409 });
  assert.deepStrictEqual(tree(clash), before);
});

test('two folders of the one id are merged into the new name', () => {
  const dir = board({ ...SEED, '.scratchpad/0007.older/legacy.md': 'legacy\n' });
  const p = rn.plan(dir, 7, 'New title');
  assert.strictEqual(p.folders.filter((m) => m.to === '.scratchpad/0007.new-title').length, 2);
  assert.ok(rn.apply(dir, 7, 'New title').ok);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, '.scratchpad')).sort(), ['0007.new-title']);
  assert.ok(has(dir, '.scratchpad/0007.new-title/legacy.md'));
});

test('links to the old file name elsewhere are reported, and rewritten only with fixLinks', () => {
  const links = { '.scratchpad/0003.three/0003.scratchpad.md': 'see [it](../0007.old-title.card.md)\n' };
  const dir = board({ ...SEED, ...links });
  const p = rn.plan(dir, 7, 'New title');
  assert.deepStrictEqual(p.links.map((l) => [l.file, l.count, l.fixed]), [['.scratchpad/0003.three/0003.scratchpad.md', 1, false], ['0003.three.card.md', 1, false]]);
  assert.ok(p.warnings.some((w) => /left as written/.test(w)));
  assert.strictEqual(p.staleTitles, 3, 'the bullet-less title in a note, a card body and a notification');
  const kept = rn.apply(dir, 7, 'New title');
  assert.ok(text(dir, '0003.three.card.md').includes('(0007.old-title.card.md#top)'));
  assert.strictEqual(readNotifications(dir).at(-1).level, 'warning');
  assert.ok(kept.ok);

  const fixed = board({ ...SEED, ...links });
  const q = rn.plan(fixed, 7, 'New title', { fixLinks: true });
  assert.ok(q.links.every((l) => l.fixed));
  rn.apply(fixed, 7, 'New title', { fixLinks: true });
  assert.ok(text(fixed, '0003.three.card.md').includes('[seven](0007.new-title.card.md#top) and #7 Old title.'), 'the link follows, the prose mention stays');
  assert.ok(text(fixed, '.scratchpad/0003.three/0003.scratchpad.md').includes('(../0007.new-title.card.md)'));
  assert.strictEqual(readNotifications(fixed).at(-1).level, 'info');
});

test('links inside a folder that moves are fixed in the folder', () => {
  const dir = board({ ...SEED, '.scratchpad/0007.old-title/0007.scratchpad.md': 'back to [me](../../0007.old-title.card.md)\n' });
  rn.apply(dir, 7, 'New title', { fixLinks: true });
  assert.ok(text(dir, '.scratchpad/0007.new-title/0007.scratchpad.md').includes('(../../0007.new-title.card.md)'));
});

test('the notification names both titles, the file and folder moves with counts, and the check', () => {
  const dir = board();
  rn.apply(dir, 7, 'New title', { from: 'skill:kanban-rename' });
  const n = readNotifications(dir);
  assert.strictEqual(n.length, 2);
  const last = n[1];
  assert.strictEqual(last.id, 2);
  assert.strictEqual(last.from, 'skill:kanban-rename');
  assert.strictEqual(last.read, false);
  assert.strictEqual(last.level, 'warning', 'a link to the old file is left, so the human is warned');
  for (const want of ['`t#7 New title` renamed from `t#7 Old title`; more:', 'file 0007.old-title.card.md -> 0007.new-title.card.md', '.logbook/0005.sprint/0007.old-title -> .logbook/0005.sprint/0007.new-title (2 file(s))', '.scratchpad/0007.old-title -> .scratchpad/0007.new-title (3 file(s))', '.todo/0007.old-title -> .todo/0007.new-title (1 file(s))', 'verified: ', 'stale references left as written: 1 link(s) to the old file name in 0003.three.card.md, 3 mention(s) of the old title in history']) {
    assert.ok(last.message.includes(want), `${want}\n${last.message}`);
  }
  assert.ok(!last.message.includes('\n'));
});

test('verify catches a second file with the id and a folder left under another name', () => {
  const dir = board();
  rn.apply(dir, 7, 'New title');
  assert.ok(rn.verify(dir, 7).ok);
  fs.writeFileSync(path.join(dir, '0007.copy.card.md'), card(7, 'Copy'));
  const dup = rn.verify(dir, 7);
  assert.ok(!dup.ok);
  assert.ok(dup.checks.some((c) => !c.ok && /exactly one card file/.test(c.name)));
  fs.unlinkSync(path.join(dir, '0007.copy.card.md'));
  fs.mkdirSync(path.join(dir, '.todo/0007.stray'), { recursive: true });
  const stray = rn.verify(dir, 7);
  assert.ok(stray.checks.some((c) => !c.ok && /no folder of the id/.test(c.name) && c.detail === '.todo/0007.stray'));
  assert.ok(rn.verify(dir, 7, { title: 'New title' }).checks.some((c) => /H1/.test(c.name) && c.ok));
  assert.ok(!rn.verify(dir, 7, { title: 'Other' }).ok);
});

test('a rename that stops partway is finished by resume, and the board ends as an uninterrupted one', () => {
  const whole = board();
  rn.apply(whole, 7, 'New title');
  for (const stop of ['journal', 'card', 'links', 'folder:0', 'folder:1']) {
    const dir = board();
    assert.throws(() => rn.apply(dir, 7, 'New title', { onStep: (s) => { if (s === stop) throw new Error(`killed at ${s}`); } }), /killed/);
    assert.ok(has(dir, '.rename-7.journal.json'), `the journal stays after ${stop}`);
    const warned = readNotifications(dir).at(-1);
    assert.strictEqual(warned.level, 'warning');
    assert.match(warned.message, /stopped partway/);
    assert.throws(() => rn.apply(dir, 7, 'New title'), { status: 409 }, 'another rename waits for the journal');
    const r = rn.resume(dir, 7);
    assert.ok(r.ok, `${stop}: ${JSON.stringify(r.verify.checks.filter((c) => !c.ok))}`);
    assert.ok(!has(dir, '.rename-7.journal.json'));
    const a = tree(dir);
    const b = tree(whole);
    for (const k of Object.keys(b)) if (!/^(notifications\.md|0007\.new-title\.card\.md)$/.test(k)) assert.strictEqual(a[k], b[k], `${stop}: ${k}`);
    assert.deepStrictEqual(Object.keys(a).filter((k) => !(k in b)), []);
  }
});

test('undo takes a stopped rename back to the bytes it started from', () => {
  for (const stop of ['card', 'links', 'folder:0', 'folder:2']) {
    const dir = board({ ...SEED, '.scratchpad/0007.new-title/extra.md': 'extra\n', '.scratchpad/0003.three/0003.scratchpad.md': 'see [it](../0007.old-title.card.md)\n' });
    const before = tree(dir);
    assert.throws(() => rn.apply(dir, 7, 'New title', { fixLinks: true, onStep: (s) => { if (s === stop) throw new Error('killed'); } }));
    const r = rn.undo(dir, 7);
    assert.ok(r.ok, `${stop}: ${JSON.stringify(r.verify.checks.filter((c) => !c.ok))}`);
    const after = tree(dir);
    delete after['notifications.md'];
    const kept = { ...before };
    delete kept['notifications.md'];
    assert.deepStrictEqual(after, kept, stop);
    assert.match(readNotifications(dir).at(-1).message, /`t#7 Old title` restored; the rename to `t#7 New title` was undone/);
  }
  assert.throws(() => rn.undo(board(), 7), { status: 404 });
  assert.throws(() => rn.resume(board(), 7), { status: 404 });
});

test('a card changed since the plan is a conflict, and so is one changed between the plan and the write', () => {
  const dir = board();
  const { version } = rn.plan(dir, 7, 'New title');
  fs.appendFileSync(path.join(dir, OLD), '\nedited at the desk\n');
  assert.throws(() => rn.apply(dir, 7, 'New title', { version }), (e) => e.status === 409 && /changed since/.test(e.message));
  assert.ok(has(dir, OLD) && !has(dir, NEW) && !has(dir, '.rename-7.journal.json'));
  assert.ok(rn.apply(dir, 7, 'New title', { version: rn.plan(dir, 7, 'New title').version }).ok);
});

test('a file that turns up at the new name stops the rename before the old card is touched', () => {
  const dir = board();
  const before = tree(dir);
  assert.throws(() => rn.apply(dir, 7, 'New title', { onStep: (s) => { if (s === 'journal') fs.writeFileSync(path.join(dir, NEW), card(9, 'Intruder')); } }), { status: 409 });
  assert.strictEqual(text(dir, OLD), before[OLD]);
  assert.strictEqual(text(dir, NEW), card(9, 'Intruder'));
  assert.ok(has(dir, '.rename-7.journal.json'));
});

test('fixLinks never rewrites a logbook note, and the stale title in it is only counted', () => {
  const log = '.logbook/0005.sprint/0003.three/2026.12.01.0003.logbook.md';
  const dir = board({ ...SEED, [log]: day('see [seven](0007.old-title.card.md)') });
  const p = rn.plan(dir, 7, 'New title', { fixLinks: true });
  assert.ok(!p.links.some((l) => l.file.startsWith('.logbook/')));
  rn.apply(dir, 7, 'New title', { fixLinks: true });
  assert.ok(text(dir, log).includes('(0007.old-title.card.md)'));
});
