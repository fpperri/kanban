const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { replaceFile } = require('../../plugin/skills/web/scripts/store-common');

// The rename that ends every store's write: a file another program holds open for a moment (Windows answers EPERM,
// EACCES or EBUSY) is tried again; any other refusal, and one that lasts, fails the save.

const refusal = (code) => Object.assign(new Error(code), { code });

function withRefusals(t, codes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-replace-'));
  const file = path.join(dir, 'a.yaml');
  fs.writeFileSync(file, 'old');
  fs.writeFileSync(`${file}.tmp`, 'new');
  const rename = fs.renameSync;
  let calls = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    const code = typeof codes === 'function' ? codes(calls) : codes[calls];
    calls++;
    if (code) throw refusal(code);
    return rename.call(fs, from, to);
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { file, calls: () => calls };
}

test('a file held for a moment is replaced once it is let go', (t) => {
  const at = withRefusals(t, ['EPERM', 'EBUSY', 'EACCES']);
  replaceFile(`${at.file}.tmp`, at.file);
  assert.strictEqual(fs.readFileSync(at.file, 'utf8'), 'new');
  assert.strictEqual(at.calls(), 4);
});

test('a file that stays held fails the save with the system\'s own error, and keeps what it had', (t) => {
  const at = withRefusals(t, () => 'EPERM');
  assert.throws(() => replaceFile(`${at.file}.tmp`, at.file), { code: 'EPERM' });
  assert.strictEqual(fs.readFileSync(at.file, 'utf8'), 'old');
  assert.strictEqual(at.calls(), 11);
});

test('any other refusal is not tried again', (t) => {
  const at = withRefusals(t, ['ENOENT']);
  assert.throws(() => replaceFile(`${at.file}.tmp`, at.file), { code: 'ENOENT' });
  assert.strictEqual(at.calls(), 1);
});
