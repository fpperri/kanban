'use strict';
// When the notes palette's full screen button shows the Place menu (docs/web.md, The dock): a pointer
// resting on it for NPHOVER_SHOW_MS opens the menu, and a pointer that has left the button and the menu for
// NPHOVER_HIDE_MS closes it, so the pointer can travel from the one into the other. The numbers are those of
// Windows 11's snap-layouts flyout on the maximize button. A press on the button ends the wait and stays
// ended until the pointer leaves, so a click only toggles full screen. notes-palette.js draws the menu and
// reads the pointer.
//
// Pure: the timers are passed in, so Node tests drive it with fake ones. Same dual-environment export
// pattern as notes-place.js.

const NPHOVER_SHOW_MS = 600;
const NPHOVER_HIDE_MS = 200;

// show and hide are what the timers end in; isOpen says whether the menu is up. enter and leave are the
// pointer arriving on, and leaving, the button or the menu; press is a press on the button.
function notePlaceHover({ show, hide, isOpen, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let showTimer = null;
  let hideTimer = null;
  let pressed = false;
  const stop = (timer) => { if (timer !== null) clearTimer(timer); return null; };
  return {
    enter() {
      hideTimer = stop(hideTimer);
      if (pressed || isOpen() || showTimer !== null) return;
      showTimer = setTimer(() => { showTimer = null; show(); }, NPHOVER_SHOW_MS);
    },
    leave() {
      pressed = false;
      showTimer = stop(showTimer);
      if (!isOpen() || hideTimer !== null) return;
      hideTimer = setTimer(() => { hideTimer = null; hide(); }, NPHOVER_HIDE_MS);
    },
    press() {
      pressed = true;
      showTimer = stop(showTimer);
      hideTimer = stop(hideTimer);
    },
    cancel() {
      showTimer = stop(showTimer);
      hideTimer = stop(hideTimer);
    },
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { NPHOVER_SHOW_MS, NPHOVER_HIDE_MS, notePlaceHover };
} else {
  window.NPHOVER_SHOW_MS = NPHOVER_SHOW_MS;
  window.NPHOVER_HIDE_MS = NPHOVER_HIDE_MS;
  window.notePlaceHover = notePlaceHover;
}
