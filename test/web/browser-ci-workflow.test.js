const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// The test workflow runs the browser runner in jobs of its own beside the unit
// job, on the Ubuntu runner's Chrome, so a pull request is guarded by it and a
// Chrome problem never hides a unit failure. A pull request runs one pass of every
// scenario as parts side by side; a push to main runs the full regression. There is
// no YAML reader in this repository, so the workflow is read as the text it is, one
// job at a time.

const root = path.join(__dirname, '..', '..');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'test.yml'), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// The text of each job under `jobs:`, by name.
function jobs(text) {
  const after = text.slice(text.indexOf('\njobs:\n') + 6);
  const out = {};
  let name = null;
  for (const line of after.split('\n')) {
    const head = /^ {2}([\w-]+):\s*$/.exec(line);
    if (head) { name = head[1]; out[name] = ''; } else if (name) out[name] += `${line}\n`;
  }
  return out;
}
const J = jobs(workflow);

// The unit job as it was before the browser job joined it, with the full-history checkout and the docs check
// that follow it.
const UNIT_JOB = `    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
        with:
          node-version: 22
      - run: npm test
      - if: \${{ !cancelled() }}
        run: node test/web/docs-pinned-check.js
`;

const RUNNERS = ['browser-shard', 'browser-smoke', 'browser-full'];
const CHECKOUT = 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262';
const runsOf = (job) => [...job.matchAll(/^\s+- run: (.+)$/gm)].map((m) => m[1]);

test('the workflow has a unit job, three browser jobs that run scenarios, and the browser check that answers for them', () => {
  assert.deepStrictEqual(Object.keys(J), ['test', ...RUNNERS, 'browser']);
});

test('the unit job is Node, npm test and the docs check, and nothing about the browser', () => {
  assert.strictEqual(J.test.replace(/\n+$/, '\n'), UNIT_JOB);
  assert.ok(!/browser/.test(pkg.scripts.test), 'npm test must not run the browser runner');
  assert.strictEqual(pkg.scripts['test:browser'], 'node test/web/browser/run.js');
});

test('the unit job and the browser jobs do not wait on each other, so a Chrome problem never hides a unit failure', () => {
  for (const name of ['test', ...RUNNERS]) assert.ok(!/\bneeds:/.test(J[name]), `${name} waits on a job`);
  assert.ok(!/\btest\b/.test(/needs: \[([^\]]*)\]/.exec(J.browser)[1]), 'the browser check waits on the unit job');
});

test('a browser job runs on Ubuntu with Node only: checkout and Node 22, no Python, and the sandbox switch the runner reads', () => {
  for (const name of RUNNERS) {
    assert.match(J[name], /runs-on: ubuntu-latest/, name);
    assert.ok(J[name].includes(`${CHECKOUT} # v4`), name);
    assert.match(J[name], /actions\/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4\s+with:\s+node-version: 22/, name);
    assert.ok(!/setup-python/.test(J[name]), name);
    assert.match(J[name], /KANBAN_BROWSER_NO_SANDBOX: ['"]1['"]/, name);
  }
});

test('a pull request runs one pass of every scenario as parts side by side, each part once, and one red part does not stop the others', () => {
  const job = J['browser-shard'];
  assert.match(job, /^ {4}if: github\.event_name == 'pull_request'$/m);
  const parts = /matrix:\s+shard: \[([\d, ]+)\]/.exec(job)[1].split(',').map((n) => Number(n));
  assert.deepStrictEqual(parts, parts.map((_, i) => i + 1), 'the parts are 1 to n');
  assert.ok(parts.length >= 2);
  assert.deepStrictEqual(runsOf(job), [`npm run test:browser -- --shard \${{ matrix.shard }}/${parts.length} --shots browser-shots`]);
  assert.match(job, /fail-fast: false/);
});

test('a pull request also runs the smoke scenario on the plugin of main, checked out beside this one first, then the fault check', () => {
  const job = J['browser-smoke'];
  assert.match(job, /^ {4}if: github\.event_name == 'pull_request'$/m);
  const runs = runsOf(job);
  assert.strictEqual(runs.length, 2, runs.join(' | '));
  assert.match(runs[0], /^npm run test:browser -- --only smoke --plugin older --shots \S+$/);
  assert.strictEqual(runs[1], 'node test/web/browser/fault-check.js');
});

// A pass of every scenario takes about 7 minutes on the runner (late 2026).
test('a push to main runs the full regression in one job: the scenarios, then in reverse order, then the smoke scenario on the plugin of main, then the fault check', () => {
  const job = J['browser-full'];
  assert.match(job, /^ {4}if: github\.event_name == 'push'$/m);
  const runs = runsOf(job);
  assert.strictEqual(runs.length, 4, runs.join(' | '));
  assert.match(runs[0], /^npm run test:browser -- --shots \S+$/);
  assert.match(runs[1], /^npm run test:browser -- --reverse --shots \S+$/);
  assert.match(runs[2], /^npm run test:browser -- --only smoke --plugin older --shots \S+$/);
  assert.strictEqual(runs[3], 'node test/web/browser/fault-check.js');
  const folders = [runs[0], runs[1], runs[2]].map((r) => r.split('--shots ')[1]);
  assert.strictEqual(new Set(folders).size, 3, 'two runs share a screenshots folder');
});

test('every browser job has a time limit: the full regression holds two passes with room to spare, and a hung run stops within half an hour', () => {
  const limit = (name) => Number((/timeout-minutes: (\d+)/.exec(J[name]) || [0, NaN])[1]);
  assert.ok(limit('browser-full') >= 20 && limit('browser-full') <= 30, `browser-full: ${limit('browser-full')}`);
  for (const name of ['browser-shard', 'browser-smoke']) assert.ok(limit(name) >= 9 && limit(name) <= 15, `${name}: ${limit(name)}`);
});

test('the older plugin is main checked out beside this one, before the run that serves it', () => {
  for (const name of ['browser-smoke', 'browser-full']) {
    const older = /- uses: actions\/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4\s+with:\s+ref: main\s+path: older\s/.exec(J[name]);
    assert.ok(older, `${name}: no checkout of main into older`);
    assert.ok(older.index < J[name].indexOf('--plugin older'), `${name}: the run comes before the checkout`);
    assert.strictEqual(J[name].split(CHECKOUT).length - 1, 2, `${name}: this checkout and the one of main`);
  }
});

test('a browser job uploads its screenshots when a step fails and when the job hits its time limit, which cancels it, under a name no other job uses', () => {
  const names = [];
  for (const name of RUNNERS) {
    assert.match(J[name], /- if: failure\(\) \|\| cancelled\(\)\s+uses: actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4/, name);
    const upload = J[name].slice(J[name].indexOf('actions/upload-artifact@'));
    for (const f of new Set([...J[name].matchAll(/--shots (\S+)/g)].map((m) => m[1]))) assert.ok(new RegExp(`^\\s+(path: )?${f}$`, 'm').test(upload), `${name}: ${f} is not uploaded`);
    names.push(/^\s+name: (.+)$/m.exec(upload)[1]);
  }
  assert.strictEqual(new Set(names).size, names.length, 'two jobs share an artifact name');
  assert.ok(names[0].includes('${{ matrix.shard }}'), 'the parts share an artifact name');
});

test('a missing browser fails the job, because the runner exits 2 and no step ignores the exit code', () => {
  assert.ok(!/continue-on-error/.test(workflow));
  assert.ok(!/\|\| true/.test(workflow));
});

// A branch rule names one check, `browser`. A job that is skipped counts as passed there, so the check runs
// always and reads the results itself.
test('the browser check waits on every browser job, runs even when one fails, and is red when one failed, was cancelled or none ran', () => {
  const job = J.browser;
  assert.deepStrictEqual(/needs: \[([^\]]*)\]/.exec(job)[1].split(', '), RUNNERS);
  assert.match(job, /^ {4}if: \$\{\{ always\(\) \}\}$/m);
  assert.match(job, /RESULTS: \$\{\{ join\(needs\.\*\.result, ' '\) \}\}/);
  assert.match(job, /\*" failure "\*\|\*" cancelled "\*\) exit 1;;/);
  assert.match(job, /\*" success "\*\) ;; \*\) exit 1;;/);
  assert.ok(!/uses:/.test(job), 'the check runs no scenario and needs no checkout');
});

test('the workflow still runs on pushes to main and on pull requests', () => {
  assert.match(workflow, /on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n/);
});

test('every action is pinned to the full commit of the tag it used, with the tag named in a comment', () => {
  const uses = [...workflow.matchAll(/uses: (\S+)(.*)$/gm)];
  assert.strictEqual(uses.length, 13);
  for (const [, ref, comment] of uses) {
    assert.match(ref, /^actions\/[\w-]+@[0-9a-f]{40}$/, `${ref} is not pinned to a commit`);
    assert.match(comment, /^ # v\d+$/, `${ref} does not name its tag`);
  }
});
