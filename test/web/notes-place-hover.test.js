const { test, mock } = require('node:test');
const assert = require('node:assert');
const { NPHOVER_SHOW_MS, NPHOVER_HIDE_MS, notePlaceHover } = require('../../plugin/skills/web/web/notes-place-hover');

function rig() {
  mock.timers.enable({ apis: ['setTimeout'] });
  const r = { open: false, shown: 0, hidden: 0 };
  r.h = notePlaceHover({
    show: () => { r.open = true; r.shown++; },
    hide: () => { r.open = false; r.hidden++; },
    isOpen: () => r.open,
  });
  return r;
}
const tick = (ms) => mock.timers.tick(ms);

test('the timings are those of the snap-layouts flyout', () => {
  assert.strictEqual(NPHOVER_SHOW_MS, 600);
  assert.strictEqual(NPHOVER_HIDE_MS, 200);
});

test('a rest of 600 ms opens the menu, and not a moment sooner', () => {
  const r = rig();
  r.h.enter();
  tick(NPHOVER_SHOW_MS - 1);
  assert.strictEqual(r.shown, 0);
  tick(1);
  assert.strictEqual(r.shown, 1);
  mock.timers.reset();
});

test('leaving before 600 ms opens nothing', () => {
  const r = rig();
  r.h.enter();
  tick(400);
  r.h.leave();
  tick(2000);
  assert.strictEqual(r.shown, 0);
  mock.timers.reset();
});

test('a second enter while waiting does not restart the wait', () => {
  const r = rig();
  r.h.enter();
  tick(400);
  r.h.enter();
  tick(200);
  assert.strictEqual(r.shown, 1);
  mock.timers.reset();
});

test('leaving for 200 ms closes an open menu, and not a moment sooner', () => {
  const r = rig();
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.leave();
  tick(NPHOVER_HIDE_MS - 1);
  assert.strictEqual(r.hidden, 0);
  tick(1);
  assert.strictEqual(r.hidden, 1);
  mock.timers.reset();
});

test('arriving on the menu within the grace keeps it open', () => {
  const r = rig();
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.leave();
  tick(NPHOVER_HIDE_MS - 50);
  r.h.enter();
  tick(5000);
  assert.strictEqual(r.hidden, 0);
  assert.ok(r.open);
  mock.timers.reset();
});

test('leaving the menu closes it after the grace', () => {
  const r = rig();
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.enter(); r.h.leave();
  tick(NPHOVER_HIDE_MS);
  assert.strictEqual(r.hidden, 1);
  mock.timers.reset();
});

test('an enter while the menu is open starts no second wait', () => {
  const r = rig();
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.enter();
  tick(5000);
  assert.strictEqual(r.shown, 1);
  mock.timers.reset();
});

test('a press ends the wait and keeps it ended until the pointer leaves', () => {
  const r = rig();
  r.h.enter(); tick(300);
  r.h.press();
  tick(5000);
  assert.strictEqual(r.shown, 0);
  r.h.enter();
  tick(5000);
  assert.strictEqual(r.shown, 0);
  r.h.leave();
  r.h.enter();
  tick(NPHOVER_SHOW_MS);
  assert.strictEqual(r.shown, 1);
  mock.timers.reset();
});

test('a press after the menu opened cancels a pending close', () => {
  const r = rig();
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.leave();
  r.h.press();
  tick(5000);
  assert.strictEqual(r.hidden, 0);
  mock.timers.reset();
});

test('cancel drops both waits', () => {
  const r = rig();
  r.h.enter(); tick(100);
  r.h.cancel();
  tick(5000);
  assert.strictEqual(r.shown, 0);
  r.h.enter(); tick(NPHOVER_SHOW_MS);
  r.h.leave(); r.h.cancel();
  tick(5000);
  assert.strictEqual(r.hidden, 0);
  mock.timers.reset();
});
