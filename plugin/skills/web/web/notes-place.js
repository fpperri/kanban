'use strict';
// Where the notes palette sits (docs/web.md, The dock), apart from the DOM: its place, Right, Left or
// Floating, and Floating's box (position and size), each kept in this browser per board beside the full
// screen choice; the box a first Floating opens in; and the rules that keep a box inside the window while
// it is moved, sized or read back from a larger window. notes-palette.js draws it and reads the pointer.
//
// Pure: Node tests drive it with plain objects. Same dual-environment export pattern as notes.js.

const NPLACE_COLUMN_STATE = (typeof module !== 'undefined' && module.exports) ? require('./column-state') : window;

const NOTE_PLACES = ['right', 'left', 'float'];
const NPLACE_FEATURE = 'notes.place';
const NPLACE_BOX_FEATURE = 'notes.box';
const NPLACE_MIN = { w: 300, h: 260 };
const NPLACE_FIRST = { w: 480, share: 0.7, margin: 16 };
const NPLACE_WIDTH_FEATURE = 'notes.dockw';
const NPLACE_DOCK = { min: 300, share: 0.7 };

// The saved place; anything but one of the three is Right, the dock as it always was.
function notePlaceLoad(storage, projectName) {
  const saved = NPLACE_COLUMN_STATE.boardPrefLoad(storage, projectName, NPLACE_FEATURE);
  return NOTE_PLACES.includes(saved) ? saved : 'right';
}

function notePlaceSave(storage, projectName, place) {
  if (NOTE_PLACES.includes(place)) NPLACE_COLUMN_STATE.boardPrefSave(storage, projectName, NPLACE_FEATURE, place);
}

const nPlaceSize = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const nPlaceSpot = (n) => typeof n === 'number' && Number.isFinite(n);
const nPlaceIsBox = (b) => !!b && typeof b === 'object' && nPlaceSpot(b.x) && nPlaceSpot(b.y) && nPlaceSize(b.w) && nPlaceSize(b.h);
const nPlaceWhole = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });

// The saved box, null where there is none or it does not read: it is clamped into the window when it is used.
function notePlaceBoxLoad(storage, projectName) {
  const saved = NPLACE_COLUMN_STATE.boardPrefLoad(storage, projectName, NPLACE_BOX_FEATURE);
  if (saved === null) return null;
  let box = null;
  try { box = JSON.parse(saved); } catch (e) { return null; }
  return nPlaceIsBox(box) ? nPlaceWhole(box) : null;
}

// Null puts the first box back: nothing is kept.
function notePlaceBoxSave(storage, projectName, box) {
  if (box === null) NPLACE_COLUMN_STATE.boardPrefSave(storage, projectName, NPLACE_BOX_FEATURE, null);
  else if (nPlaceIsBox(box)) NPLACE_COLUMN_STATE.boardPrefSave(storage, projectName, NPLACE_BOX_FEATURE, JSON.stringify(nPlaceWhole(box)));
}

// `box` kept inside `win` ({ w, h }): at least the least size and at most the window, wholly in view.
function notePlaceBoxClamp(box, win) {
  const w = Math.min(win.w, Math.max(NPLACE_MIN.w, box.w));
  const h = Math.min(win.h, Math.max(NPLACE_MIN.h, box.h));
  return { x: Math.min(Math.max(0, box.x), win.w - w), y: Math.min(Math.max(0, box.y), win.h - h), w, h };
}

// Where Floating opens with nothing kept: bottom-right, 480 px wide (less on a narrower window) and 70% of
// the window tall, 16 px in from the edges.
function notePlaceBoxFirst(win) {
  const w = Math.min(NPLACE_FIRST.w, win.w - 2 * NPLACE_FIRST.margin);
  const h = Math.round(win.h * NPLACE_FIRST.share);
  return notePlaceBoxClamp({ x: win.w - w - NPLACE_FIRST.margin, y: win.h - h - NPLACE_FIRST.margin, w, h }, win);
}

function notePlaceBoxMove(box, dx, dy, win) {
  return notePlaceBoxClamp({ ...box, x: box.x + dx, y: box.y + dy }, win);
}

// The corner grip: the bottom-right corner moves, the top-left stays, and the box grows no further than the window.
function notePlaceBoxResize(box, dw, dh, win) {
  return notePlaceBoxClamp({
    ...box,
    w: Math.max(NPLACE_MIN.w, Math.min(box.w + dw, win.w - box.x)),
    h: Math.max(NPLACE_MIN.h, Math.min(box.h + dh, win.h - box.y)),
  }, win);
}

// The dock's width: kept per board in this browser, null where there is none (the default, app.css --np-dock-w).
function notePlaceWidthLoad(storage, projectName) {
  const saved = NPLACE_COLUMN_STATE.boardPrefLoad(storage, projectName, NPLACE_WIDTH_FEATURE);
  if (saved === null) return null;
  const w = Number(saved);
  return nPlaceSize(w) ? Math.round(w) : null;
}

// Null puts the default width back: nothing is kept.
function notePlaceWidthSave(storage, projectName, width) {
  if (width === null) NPLACE_COLUMN_STATE.boardPrefSave(storage, projectName, NPLACE_WIDTH_FEATURE, null);
  else if (nPlaceSize(width)) NPLACE_COLUMN_STATE.boardPrefSave(storage, projectName, NPLACE_WIDTH_FEATURE, String(Math.round(width)));
}

// A dock width held between the least (300 px) and what leaves the board room: 70% of the window.
function notePlaceDockClamp(width, win) {
  return Math.round(Math.max(NPLACE_DOCK.min, Math.min(width, win.w * NPLACE_DOCK.share)));
}

// The edge drag: `from` is the width at the press, `dx` the pointer's move since. The right dock's edge is on
// its left, so moving left widens it; the left dock's edge is on its right, so moving right does.
function notePlaceDockResize(from, dx, place, win) {
  return notePlaceDockClamp(place === 'left' ? from + dx : from - dx, win);
}

const NOTES_PLACE_EXPORTS = {
  NOTE_PLACES, notePlaceLoad, notePlaceSave, notePlaceBoxLoad, notePlaceBoxSave, notePlaceBoxClamp, notePlaceBoxFirst, notePlaceBoxMove, notePlaceBoxResize,
  notePlaceWidthLoad, notePlaceWidthSave, notePlaceDockClamp, notePlaceDockResize,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = NOTES_PLACE_EXPORTS;
} else {
  Object.assign(window, NOTES_PLACE_EXPORTS);
}
