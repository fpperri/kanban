const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The Copy button of a typed code block copies the block's text, not its label, through one
// delegated listener, so it works wherever the renderer is used. This runs the real functions
// from markdown-ui.js against a stand-in button, clipboard and document.
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', 'markdown-ui.js'), 'utf8').replace(/\r\n/g, '\n');
const { mdToHtml } = require('../../plugin/skills/web/web/markdown.js');
// A stand-in element for markdownInto: the text lands in innerHTML, and the direction pass finds no block in it.
const drawnInto = () => ({ innerHTML: '', querySelectorAll: () => [] });

function buttonFor(codeText) {
  const classes = new Set();
  return {
    textContent: 'Copy',
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), remove: (...c) => c.forEach((x) => classes.delete(x)), has: (c) => classes.has(c) },
    closest: () => ({ querySelector: () => ({ textContent: codeText }) }),
  };
}

function run(clipboard) {
  const copied = [];
  const listeners = [];
  const sandbox = {
    navigator: { clipboard },
    document: { addEventListener: (type, fn) => listeners.push([type, fn]) },
    fallbackCopy: (t) => { copied.push(['fallback', t]); return true; },
    setTimeout: () => 0,
    mdToHtml,
    console,
    enhanced: [],
    kanbanCodeLibs: { HIGHLIGHT_VERSION: '9.9.9', MERMAID_VERSION: '8.8.8' },
    kanbanCodeBlocks: { createCodeBlocks(config) { sandbox.codeConfig = config; return { enhance: (el) => sandbox.enhanceImpl(el) }; } },
    enhanceImpl(el) { sandbox.enhanced.push(el); },
    state: { projectName: 'webapp' },
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { sandbox, copied, listeners };
}

test('the Copy button copies the code of its own block and says so', async () => {
  const written = [];
  const { sandbox } = run({ writeText: (t) => { written.push(t); return Promise.resolve(); } });
  const btn = buttonFor('var x = 1;\nvar y = 2;');
  sandbox.copyCodeBlock(btn);
  await Promise.resolve();
  assert.deepStrictEqual(written, ['var x = 1;\nvar y = 2;']);
  assert.strictEqual(btn.textContent, 'Copied');
  assert.ok(btn.classList.has('copy-success'));
});

test('when the clipboard refuses, the textarea fallback copies it and the button still answers', async () => {
  const { sandbox, copied } = run({ writeText: () => Promise.reject(new Error('denied')) });
  const btn = buttonFor('code');
  sandbox.copyCodeBlock(btn);
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(copied, [['fallback', 'code']]);
  assert.strictEqual(btn.textContent, 'Copied');
});

test('with no clipboard API at all the fallback copies', () => {
  const { sandbox, copied } = run(undefined);
  sandbox.copyCodeBlock(buttonFor('code'));
  assert.deepStrictEqual(copied, [['fallback', 'code']]);
});

test('one document listener serves every Copy button, and ignores a click anywhere else', () => {
  const written = [];
  const { listeners } = run({ writeText: (t) => { written.push(t); return Promise.resolve(); } });
  assert.deepStrictEqual(listeners.map(([type]) => type), ['click']);
  const [, onClick] = listeners[0];
  onClick({ target: { closest: (sel) => (sel === '.md-code-copy' ? buttonFor('the code') : null) } });
  assert.deepStrictEqual(written, ['the code'], 'a click on a Copy button starts a copy');
  onClick({ target: { closest: () => null } });
  assert.strictEqual(written.length, 1, 'a click elsewhere copies nothing');
});

test('markdownInto writes the rendered text into the element, with this board as the one whose mentions open', () => {
  const { sandbox } = run(undefined);
  const el = drawnInto();
  sandbox.markdownInto(el, 'see `webapp#4 t` and `other#4 t`');
  assert.ok(el.innerHTML.includes('class="mention same" data-card-id="4"'));
  assert.ok(el.innerHTML.includes('<code class="mention">other#4 t</code>'));
  sandbox.markdownInto(el, undefined);
  assert.strictEqual(el.innerHTML, '', 'no text is no markup');
});

test('markdownInto then hands the element to the colour and diagram pass, and a pass that throws leaves the body drawn', () => {
  const { sandbox } = run(undefined);
  const el = drawnInto();
  sandbox.markdownInto(el, '```ts\nlet a;\n```');
  assert.deepStrictEqual(sandbox.enhanced, [el]);
  assert.ok(el.innerHTML.includes('data-lang="ts"'));
  const quiet = [];
  sandbox.console = { error: (e) => quiet.push(e) };
  sandbox.enhanceImpl = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => sandbox.markdownInto(el, 'still **drawn**'));
  assert.ok(el.innerHTML.includes('<strong>drawn</strong>'));
  assert.strictEqual(quiet.length, 1);
});

test('markdownInto lets each list, quote and table take its direction from its own words', () => {
  const { sandbox } = run(undefined);
  const asked = [];
  const blocks = [{}, {}];
  const el = { innerHTML: '', querySelectorAll: (sel) => { asked.push(sel); return blocks; } };
  sandbox.markdownInto(el, '- مرحبا بالعالم (PR #12)\n\n> Hello world (PR #12)');
  assert.deepStrictEqual(asked, ['ul, ol, blockquote, .md-table']);
  assert.deepStrictEqual(blocks.map((b) => b.dir), ['auto', 'auto'], 'dir="auto": an Arabic list resolves right to left, a Latin one left to right');
  asked.length = 0;
  sandbox.mdInlineToHtml = () => 'one line';
  sandbox.markdownInto(el, 'one line', { inline: true });
  assert.deepStrictEqual(asked, [], 'one inline line holds no block');
});

test('the page hands the loader its vendored files, each asked for by version, and a frame the server serves', () => {
  const { sandbox } = run(undefined);
  const c = sandbox.codeConfig;
  assert.strictEqual(c.libs, sandbox.kanbanCodeLibs);
  assert.strictEqual(c.highlight.src, '/vendor/highlight.js/highlight.min.js?v=9.9.9');
  assert.strictEqual(c.sheets.light.href, '/vendor/highlight.js/github.min.css?v=9.9.9');
  assert.strictEqual(c.sheets.dark.href, '/vendor/highlight.js/github-dark.min.css?v=9.9.9');
  assert.deepStrictEqual({ ...c.frame }, { src: '/mermaid-frame.html' });
  assert.ok(!JSON.stringify(c).includes('http'), 'nothing comes from the network');
  assert.strictEqual(c.highlight.integrity, undefined);
});
