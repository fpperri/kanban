'use strict';
// The list of hotkeys the preferences sheet's Hotkeys section shows: every key the page
// answers, what it does, and, for the keys that have one, the state it is in now. This
// file is the one list; the page's own handlers read the keys, and
// hotkeys-coverage.test.js fails when one reads a key that is not here.
//
// An entry has an `id`, the labels it shows (`keys`), the `e.key` values the page's
// handlers read for it (`reads`; a letter is read whatever its case), what it does
// (`what`) and, when it has a state, which one (`state`). The keys that act on a field's
// own list are not here: ArrowUp and ArrowDown move the highlight in the search box's
// suggestions, ArrowLeft and ArrowRight step the Calendar's notes divider while it has focus (it is a
// slider, the way those arrows are its own), the arrows move through the open card menu and its groups
// (menu-nest.js), and Shift is only noted as held. Tab is the browser's, but in the multiline text boxes, where
// it indents (the list names it, and Ctrl+M, which gives it back).
//
// Pure: the caller passes the state, so Node tests drive it with plain values. Same
// dual-environment export pattern as key-guard.js.
const HOTKEYS = [
  { id: 'search', keys: ['/'], reads: ['/'], what: 'Focus the search box.' },
  { id: 'find', keys: ['Ctrl/Cmd+F'], reads: ['f'], what: 'Focus the search box with # ready for a card number, or select what it holds. Works from inside a text field.' },
  { id: 'note-find', keys: ['Ctrl/Cmd+F'], reads: ['f'], what: "In the notes palette with its note box empty and no card aimed: put # in the note box, and the id typed after it narrows the list to that card's notes as you type; Enter aims the palette at it. Erasing the # or typing anything that is not an id puts the list back. With text in the box or a card aimed, it stays the browser's find." },
  { id: 'escape', keys: ['Esc'], reads: ['Escape'], what: 'Close the menu or popup that is up, then the search panel. In the edit form opened from a card\'s details, leave it and return to the details (after the unsaved-changes question, when there are changes). In the notes palette it clears the card chip first, then closes the palette (at once from its filter field). With none up, in the search box it empties the box and the selection, and elsewhere it steps the selection back: isolate off, then the additions, then the anchor, and then it clears what the box still holds, a slice: run included, so repeated Esc ends on an empty box.' },
  { id: 'enter', keys: ['Enter'], reads: ['Enter'], what: 'Open the focused card. In a list of suggestions, take the highlighted one. In the search box, go to the first match; a second Enter opens it when it is the only one.' },
  { id: 'space', keys: ['Space', 'Shift+Space'], reads: [' '], what: 'Write the sets On hover show ticks for the hovered card, else the focused one, into the search box as alternatives (dlinks:12 | hlinks:12), its run of slices kept and isolate as it was. With Shift, add them to what the box holds as one more alternative; an empty box takes them as a plain Space does. With no card hovered or focused, a line the pointer is on in the Graph writes the cards it lights as card terms (#176 | #50), parent first. A hovered card wins over a button, link or switch that has the focus (a click leaves it there), which is not pressed; with no card hovered, Space presses it. With neither card nor line, or in a text field, Space keeps its own job (scrolling, pressing, typing, a todo item\'s tick).' },
  { id: 'graph-box', keys: ['Shift+drag', 'Esc'], reads: ['Escape'], what: 'In the Graph (the Hierarchy, the Flow and the 3D Hierarchy), a Shift+left drag draws a box, and on release every card mark inside it joins the selection, after the cards already selected; it never takes one out. A Shift+click with no drag adds one card, as before. Esc while the button is down drops the box and changes nothing.' },
  { id: 'space-select', keys: ['Ctrl+Space'], reads: [' '], what: 'Select the focused card in the Graph, as a click does.' },
  { id: 'save', keys: ['Ctrl/Cmd+S'], reads: ['s'], what: 'Save the edit or bulk popup that is open.' },
  { id: 'fullscreen', keys: ['Alt+Enter'], reads: ['Enter'], what: 'Toggle fullscreen on the popup that is open; with the notes palette up over the card details, on the palette. In the palette it does nothing while another popup is up, and on a phone.' },
  { id: 'note', keys: ['n'], reads: ['n'], what: 'Add a note on the card whose details are open, else on the hovered or selected card: opens the notes palette, where Enter writes the note and Shift+Enter starts a new line. With no card, on the Calendar it opens on the Calendar\'s own range, or on the day under the pointer; elsewhere on today. Needs a logbook: line in config.yaml.' },
  { id: 'detail-edit', keys: ['e'], reads: ['e'], what: "Edit the card whose details are open: opens its edit form, as the details' Edit button does. Not on an archived card; with the notes palette up, e is the palette's." },
  { id: 'note-row', keys: ['e', 'a', 'y', 'd d'], reads: ['e', 'a', 'y', 'd'], what: 'On a note in the notes palette: edit it, assign it to another card, move it to another day, or delete it (press d twice).' },
  { id: 'todos', keys: ['t'], reads: ['t'], what: 'Open the todo list of the card whose details are open, else of the hovered or selected card: the notes palette on its Todos tab, where Enter adds an item. Needs a todos: line in config.yaml.' },
  { id: 'todo-row', keys: ['Space', 'e', 'Enter', 'c', 'd d', 'Alt+Up', 'Alt+Down', 'Tab', 'Shift+Tab'], reads: [' ', 'e', 'Enter', 'c', 'd', 'Tab'], what: 'On an item in the Todos tab: tick or untick it (Space), edit its text (e or Enter), add an item under it (c), delete it with its children and the lines indented under it (press d twice), move it up or down among its siblings (Alt+Up, Alt+Down), or indent it under the sibling above it (Tab) or outdent it one level (Shift+Tab); on a row Tab never moves focus. A held key acts once, and while a change is on its way another is ignored.' },
  { id: 'note-tabs', keys: ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4'], reads: ['1', '2', '3', '4'], what: 'In the open notes palette: switch to its first, second, third or fourth tab, as the tab row shows them (Notes, Group, Scratchpad, Todos); Alt+4 does nothing, and is not caught, when there is no fourth tab. Works from the note box too.' },
  { id: 'text-indent', keys: ['Tab', 'Shift+Tab'], reads: ['Tab'], what: 'In a multiline text box (the notes palette\'s note box and a note\'s edit box, the Scratchpad\'s box, the Todos tab\'s Edit box, the card form\'s description): indent the line, or every selected line, by two spaces, or outdent by up to two. Undo takes either back.' },
  { id: 'text-tab-focus', keys: ['Ctrl+M'], reads: ['m'], what: 'In those boxes: switch Tab between indenting and moving focus, for keyboard-only use. A hint shows while Tab moves focus; it lasts until the page is reloaded.' },
  { id: 'text-format', keys: ['Ctrl+B', 'Ctrl+I', 'Ctrl+U', 'Alt+S', 'Ctrl+E', 'Ctrl+K'], reads: ['b', 'i', 'u', 's', 'e', 'k'], what: 'In those boxes, on the selection: bold, italic, <u>underline</u>, strikethrough, code and a link, each taken off again when the selection already has it. With nothing selected the pair goes in with the cursor between.' },
  { id: 'text-lists', keys: ['Ctrl+Shift+7', 'Ctrl+Shift+8', 'Ctrl+Shift+.'], reads: ['7', '&', '8', '*', '.', '>'], what: 'In those boxes, on each selected line: a numbered list, a bullet list and a quote, taken off again when the lines already have it.' },
  { id: 'text-details', keys: ['Ctrl+Shift+D'], reads: ['d'], what: 'In those boxes: wrap the selected lines in a collapsible section (<details> with a <summary>), with the summary text selected to type over; with the cursor inside a section it made, take the wrapper off and keep the lines.' },
  { id: 'scratch-preview', keys: ['Ctrl/Cmd+Shift+V'], reads: ['v'], what: "On the Scratchpad tab of the notes palette, from its box or anywhere in the palette: switch the page between Edit and Preview (VS Code's preview key). On the Todos tab: switch Preview on, and off again to List or Edit, whichever it came from. In the box it would only paste as Ctrl+V does; on other tabs and outside the palette it keeps the browser's meaning." },
  { id: 'names', keys: ['l'], reads: ['l'], state: 'names', what: 'Step the names the Graph\'s tier fan draws: relevant, all, none.' },
  { id: 'graph-3d', keys: ['g', 'f', 'h', 'w', 'a', 's', 'd', 'q', 'e'], reads: ['g', 'f', 'h', 'w', 'a', 's', 'd', 'q', 'e'], what: "In the Graph's Hierarchy drawn in 3D: g steps the shape (disc, half sphere, sphere), f frames the selection with the cards its lines join, and f again, with nothing moved in between, flies close so they fill the stage; a third f goes back to the wide frame, and so on (after any other move of the camera, or a new selection, f starts again wide). h frames everything. Held, w and s fly the camera ahead and back along where it looks, a and d slide it left and right, level. Held, q spins the shape left and e right, round its own vertical axis, its centre keeping its place on screen; q and e together cancel, and either turns while w, a, s or d moves. The Graph panel's 3D section sets how fast they move and spin. With a card's details open, e edits the card. With Ctrl, Alt or Meta they keep their own meaning." },
  { id: 'slice', keys: ['[', ']', '{', '}'], reads: ['[', ']', '{', '}'], state: 'slice', what: 'Move the bottom of the run of slices up and down with [ and ], and its top up and down with { and }.' },
  { id: 'slice-keep', keys: ['Menu', 'Shift+F10'], reads: ['ContextMenu', 'F10'], what: 'On a focused slice entry in the search panel, keep only that slice, as a right-click does.' },
  { id: 'pill', keys: ['m', 'Shift+m'], reads: ['m'], state: 'pill', what: 'Turn on the next pill alone: blocked, review, waiting, then the board\'s own. Shift+m goes back, and after the last pill every pill is off.' },
  { id: 'isolate', keys: ['i'], reads: ['i'], state: 'isolate', what: 'Turn isolate on or off: show only the selection, in every view.' },
  { id: 'panel', keys: ['p'], reads: ['p'], state: 'panel', what: 'Switch whether the search panel opens when the search box is focused.' },
  { id: 'hotkeys', keys: ['?'], reads: ['?'], what: 'Open this list.' },
];

// What each state reads like, as `label: value`, from what the caller knows of the page:
// `names` (the tier fan's names option), `pills` (the labels of the pills that are on),
// `slice` (the value of the cut, '' for none), `isolate` and `panelOnFocus` (booleans). A
// value the caller leaves out reads as the page's own default.
const HOTKEY_STATES = {
  names: { label: 'names', value: (ctx) => ctx.names || 'relevant' },
  slice: { label: 'slice', value: (ctx) => ctx.slice || 'all' },
  pill: { label: 'pill', value: (ctx) => ((ctx.pills || []).length ? ctx.pills.join(', ') : 'off') },
  isolate: { label: 'isolate', value: (ctx) => (ctx.isolate ? 'on' : 'off') },
  panel: { label: 'panel on focus', value: (ctx) => (ctx.panelOnFocus === false ? 'off' : 'on') },
};

// The rows the sheet draws, in the list's order: { id, keys, what, state }, with `state`
// the text of the key's state, or null for a key that has none.
function hotkeyRows(ctx) {
  const now = ctx || {};
  return HOTKEYS.map((entry) => {
    const shown = entry.state ? HOTKEY_STATES[entry.state] : null;
    return { id: entry.id, keys: entry.keys, what: entry.what, state: shown ? `${shown.label}: ${shown.value(now)}` : null };
  });
}

// The key that opens the list: `?`, with Shift as most keyboards type it and without it where
// the layout has one. A chord (Ctrl, Cmd, Alt) and a held key are not it. The page reads the
// key guard besides (key-guard.js), so it types nothing: it stays off in a field and behind
// a menu, a dialog, the notifications panel or the preferences sheet.
function hotkeyIsHelp(e) {
  return !!e && e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat;
}

// What a press of Space asks for: 'write' (Space: the hovered card's sets into the box), 'add'
// (Shift+Space: the same, added to what the box holds) or 'select' (Ctrl or Cmd with Space: select the
// focused card in the Graph), and null for any other chord, Alt included, and for a held key. Whether the
// page may act is for the key guard and the target to say.
function hotkeySpace(e) {
  if (!e || e.key !== ' ' || e.altKey || e.repeat) return null;
  if (e.ctrlKey || e.metaKey) return e.shiftKey ? null : 'select';
  return e.shiftKey ? 'add' : 'write';
}

// Who takes a plain or Shift Space the key guard lets through: 'control', the focused control's own job, or
// 'card', the page's (the hovered card, else the focused one, else the hovered line). `focus` is what holds
// the focus: 'field' for a place Space types or ticks (a text field, a checkbox, a todo item's tick), 'press'
// for a button, link or switch, 'none' for anything else. A field always keeps Space. A press control keeps it
// only with no card hovered: a click leaves the focus on the button it pressed, and the pointer on a card says
// which one Space is for.
function hotkeySpaceTaker(focus, hovered) {
  if (focus === 'field') return 'control';
  if (focus === 'press') return hovered ? 'card' : 'control';
  return 'card';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { HOTKEYS, hotkeyRows, hotkeyIsHelp, hotkeySpace, hotkeySpaceTaker };
} else {
  window.HOTKEYS = HOTKEYS;
  window.hotkeyRows = hotkeyRows;
  window.hotkeyIsHelp = hotkeyIsHelp;
  window.hotkeySpace = hotkeySpace;
  window.hotkeySpaceTaker = hotkeySpaceTaker;
}
