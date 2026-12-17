const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// The Time view's Calendar and Summary on a phone and a coarse pointer, read from the stylesheet: what a swipe on a
// note does, how tall the note edges are, where the work-time labels sit, what the group tag is, and what a filled
// span's label sits on. What a browser draws from them is scenarios/time-calendar.js and scenarios/time.js.

const CSS = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function blocks(css, head) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = css.indexOf(head, from);
    if (at < 0) return out;
    let depth = 0;
    let i = css.indexOf('{', at);
    const start = i + 1;
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++;
      if (css[i] === '}' && --depth === 0) break;
    }
    out.push(css.slice(start, i));
    from = i;
  }
}

function rules(css) {
  const out = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2] });
  return out;
}

const decl = (body, name) => { const m = body.match(new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+)`)); return m ? m[1].trim() : null; };
const rulesFor = (css, selector) => rules(css).filter((r) => r.selectors.includes(selector));
const lastDecl = (css, selector, name) => rulesFor(css, selector).map((r) => decl(r.body, name)).filter((v) => v !== null).pop() ?? null;

const PHONE = blocks(CSS, '@media (max-width: 759.98px)').join('\n');
const COARSE = blocks(CSS, '@media (pointer: coarse)').join('\n');

test('a swipe that starts on a note scrolls the Calendar: only the drag handles block touch scrolling', () => {
  assert.notStrictEqual(lastDecl(CSS, '.tc-note', 'touch-action'), 'none');
  assert.strictEqual(lastDecl(CSS, '.tc-handle', 'touch-action'), 'none');
  assert.strictEqual(lastDecl(CSS, '.tc-span-handle', 'touch-action'), 'none');
});

test('on a coarse pointer a note edge is finger-sized even on a chip, reaching out past the note and leaving its middle to a tap', () => {
  assert.strictEqual(lastDecl(COARSE, '.tc-note', 'overflow'), 'visible');
  for (const sel of ['.tc-note .tc-handle', '.tc-note.tc-chip .tc-handle']) {
    const h = lastDecl(COARSE, sel, 'height');
    assert.ok(h, `${sel} has a height for a coarse pointer`);
    const m = h.match(/^calc\(\s*(\d+)px\s*\+\s*min\(\s*(\d+)px\s*,\s*(\d+)%\s*\)\s*\)$/);
    assert.ok(m, `${sel} is a reach outside the note plus a share inside it that gives way to its height: ${h}`);
    const [out, inMax, pct] = m.slice(1).map(Number);
    for (const edge of ['top', 'bottom']) {
      assert.strictEqual(lastDecl(COARSE, `.tc-note .tc-handle.${edge}`, edge), `-${out}px`, `the ${edge} handle reaches ${out}px out`);
    }
    for (const note of [16, 32, 100]) {
      const inside = Math.min(inMax, note * pct / 100);
      assert.ok(out + inside >= 20, `${sel} on a ${note}px note is ${out + inside}px tall`);
      assert.ok(inside * 2 <= note * 0.7, `${sel} leaves the middle of a ${note}px note a tap`);
    }
  }
});

test('on the phone the two lunch lines\' labels never overlap, with a one-hour and a 30-minute lunch', () => {
  const px = (v) => Number(String(v).replace('px', ''));
  const label = 14.56;
  const boxH = px(lastDecl(PHONE, '.tc-line', 'height'));
  const downMargin = px(lastDecl(PHONE, '.tc-line', 'margin-top'));
  const upMargin = px(lastDecl(PHONE, '.tc-line.up', 'margin-top'));
  const downTop = px(lastDecl(PHONE, '.tc-line-time', 'top'));
  const upTop = px(lastDecl(PHONE, '.tc-line.up .tc-line-time', 'top'));
  assert.ok(boxH > 0);
  for (const lunch of [48, 24]) {
    const end = [upMargin + upTop, upMargin + upTop + label];
    const start = [lunch + downMargin + downTop, lunch + downMargin + downTop + label];
    assert.ok(end[1] <= start[0] || start[1] <= end[0], `a ${lunch / 48 * 60}-minute lunch: 12:00 label ${end} against 13:00 label ${start}`);
    const lineAt = (margin, top) => [margin + top, margin + top + 2];
    const endLine = lineAt(upMargin, px(lastDecl(PHONE, '.tc-line.up::after', 'top')));
    const startLine = lineAt(lunch + downMargin, px(lastDecl(PHONE, '.tc-line::after', 'top')));
    assert.ok(end[1] <= endLine[0], `12:00 label ${end} sits above its line ${endLine}, never across it`);
    assert.ok(start[0] >= startLine[1], `13:00 label ${start} sits below its line ${startLine}, never across it`);
  }
});

test('on the phone the group tag is never squeezed: it sits whole on its own line', () => {
  assert.strictEqual(lastDecl(PHONE, '.tv-kind-tag', 'display'), 'block');
  assert.strictEqual(lastDecl(PHONE, '.tv-kind-tag', 'width'), 'max-content');
});

test('a filled span\'s label sits on a plain ground from the tokens, not on the tint', () => {
  const ground = lastDecl(CSS, '.tc-span-label', 'background');
  assert.match(ground, /^var\(--(surface|paper)\)$/);
  assert.doesNotMatch(CSS.match(/\.tc-span-label[^}]*}/)[0], /color-mix|opacity/);
});

test('a filled span\'s label is as wide as its words and lies over the hovered quarter\'s outline', () => {
  assert.strictEqual(lastDecl(CSS, '.tc-span-label', 'width'), 'fit-content');
  assert.strictEqual(lastDecl(CSS, '.tc-span-label', 'max-width'), '100%');
  assert.strictEqual(lastDecl(CSS, '.tc-span-label', 'position'), 'relative');
  const z = (sel) => Number(lastDecl(CSS, sel, 'z-index'));
  assert.ok(z('.tc-span-label') > z('.tc .tc-span .cal-quarter-hover'), 'the outline passes behind the words');
  assert.ok(z('.tc .tc-span .cal-quarter-hover') > z('.tc-span::before'), 'and over the tint');
});
