const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { renamePlanLines, renameSummary } = require('../../plugin/skills/web/web/rename-plan');

const plan = (extra = {}) => ({
  id: '7', oldTitle: 'Old name', newTitle: 'New name', changed: true, ownLinks: 0, links: [], warnings: [], errors: [],
  file: { from: '0007.old-name.card.md', to: '0007.new-name.card.md' },
  folders: [{ from: '.pads/0007.old-name', to: '.pads/0007.new-name', files: 3, merge: false }],
  ...extra,
});

test('the plan lines say the title, the file and each folder move with its count', () => {
  const v = renamePlanLines(plan());
  assert.deepStrictEqual(v.lines, [
    'Title: "Old name" -> "New name"',
    'File: 0007.old-name.card.md -> 0007.new-name.card.md',
    'Folder: .pads/0007.old-name -> .pads/0007.new-name (3 files)',
  ]);
  assert.strictEqual(v.title, 'Rename #7?');
  assert.strictEqual(v.canApply, true);
});

test('a merge, own links, other links and warnings are all said; an error stops the apply', () => {
  const v = renamePlanLines(plan({
    ownLinks: 1, folders: [{ from: 'a/x', to: 'a/y', files: 1, merge: true }],
    links: [{ file: '0002.two.card.md', count: 2, fixed: false }], warnings: ['the card is done'], errors: ['clash'],
  }));
  assert.ok(v.lines.includes('Folder: a/x -> a/y (1 file, merged into the folder already there)'));
  assert.ok(v.lines.includes('1 link in its own body will follow the moved folders.'));
  assert.deepStrictEqual(v.links, ['0002.two.card.md: 2 links to the old file name']);
  assert.deepStrictEqual(v.warnings, ['the card is done']);
  assert.strictEqual(v.canApply, false);
});

test('with no folder and the same file name the plan says so, and nothing to change cannot apply', () => {
  const v = renamePlanLines(plan({ folders: [], file: { from: 'a.card.md', to: 'a.card.md' }, changed: false }));
  assert.ok(v.lines.includes('File: a.card.md (unchanged)'));
  assert.ok(v.lines.includes('No note folders to move.'));
  assert.strictEqual(v.canApply, false);
});

test('the summary names both titles and whether it verified', () => {
  assert.strictEqual(renameSummary({ plan: plan(), verify: { ok: true } }), 'Renamed #7: "Old name" -> "New name" (verified).');
  assert.match(renameSummary({ plan: plan(), verify: { ok: false } }), /NOT verified/);
});

test('the page loads the rename scripts and offers a rename after a title edit, with no rename button', () => {
  const root = path.join(__dirname, '../../plugin/skills/web/web');
  const html = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
  assert.ok(html.indexOf('/rename-plan.js') !== -1 && html.indexOf('/rename-plan.js') < html.indexOf('/rename-ui.js'));
  assert.ok(!html.includes('detail-rename-btn'));
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /if \(newTitle\) delete payload\.title;/);
  assert.match(app, /if \(newTitle\) await offerRename\(id, newTitle\);/);
});
