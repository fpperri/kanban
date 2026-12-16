const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { openPalette } = require('./helpers/palette-page');

// A tile wears the AI-prompt sparkle exactly while its card has a prompt, its tooltip the prompt text.
// The browser runner's prompt-sparkle scenario checks it on the drawn board.

const icon = (p, card) => p.page.run(`promptTileIcon(${JSON.stringify(card)})`);

test('a card with a prompt gets the sparkle, its title the prompt text', async () => {
  const p = await openPalette({});
  const b = icon(p, { id: 3, title: 'Cutover', prompt: 'Run it <b>tonight</b>' });
  assert.ok(b.classes.includes('card-prompt'));
  assert.strictEqual(b.title, 'Run it <b>tonight</b>');
  assert.match(b.innerHTML, /^<svg /);
});

test('no prompt, a blank prompt or a missing one gets no sparkle', async () => {
  const p = await openPalette({});
  assert.strictEqual(icon(p, { id: 1, title: 'a', prompt: null }), null);
  assert.strictEqual(icon(p, { id: 1, title: 'a', prompt: '   ' }), null);
  assert.strictEqual(icon(p, { id: 1, title: 'a' }), null);
});

test('a title-less card, whose title already shows the sparkle, gets no second one', async () => {
  const p = await openPalette({});
  assert.strictEqual(icon(p, { id: 1, title: '', prompt: 'do it' }), null);
});

test('both tile builders add it to the head, before the kit icons', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', '..', 'plugin', 'skills', 'web', 'web', 'app.js'), 'utf8');
  const both = app.match(/const promptIcon = promptTileIcon\(card\);\n  if \(promptIcon\) el\.querySelector\('\.card-head'\)\.appendChild\(promptIcon\);\n  for \(const icon of cardKitIcons/g);
  assert.strictEqual(both.length, 2);
});
