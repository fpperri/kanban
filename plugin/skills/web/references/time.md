How the Time view works: the range, the Summary, what a filter leaves out, the parts registry its other parts plug into, and the saves with Undo.

**The Time view** is a sixth view, beside the Board, Calendar, Gantt, Map and Graph. It shows the hours of the logbook's notes, a row for each card and a column for each day. It exists only while time tracking is on (`timeTracking: true`, the gear's Time tracking page): with the switch off the header has no Time button, the phone's view bar has five tabs, the Typing isolates list has no Time box, and a saved or linked view `time` is the Board. The counting is `web/time-count.js`; this page is the view that draws it.

## The range

The header's range control chooses the days the table covers, at most 366.

- **Week** is Monday to Sunday.
- **Iteration** is the days of one iteration with a start and an end date. It is offered when any iteration has both, and it opens on the iteration that holds today.
- **Dates** is two typed days, `YYYY-MM-DD`; an end before the start, a day that is not one, or more than a year is refused with a line and the range stays.

**An iteration picked in the header** takes the range to its days, as it takes the regular Calendar there (`timeRangeFollow`): an Iteration range becomes that iteration, and a Week or Dates range with no day of it moves to its first week or its two days. A pick of All cards, or of an iteration without two dates, moves nothing. It goes one way: a step or a kind pressed here never changes the header's iteration, so the two can differ, and the warning then names the iteration whose cards are shown.

Previous and next step by the range's own length (a week, an iteration, or the typed days' length); **Today** goes back to the week or the iteration that holds today. The view opens on the iteration the header has picked, else on the one that holds today, else on this week. What the browser keeps, per board, is the kind of range and the part (`time.view`, a JSON `{part, kind}` under the board's preference prefix); the range itself is worked out again from today.

## The Summary

A row for each card with notes in the range (its `#id` and title, a click opens the card's details), a row for each group with notes of its own, and a row for **No card**, the loose notes. A column for each day, the first column pinned while the days scroll sideways. A day's header goes to the Audit part with that day, through the registry (`ctx.goTo('audit', day)`); until a part named `audit` is registered the click does nothing. The last column and the last row are the totals.

A cell shows its hours in one number, the **logged time** (the note's duration) and the **filled time** together, the same number as the Calendar's day heads. What was filled is said small under it (`5h30m filled`); hours that are all filled are italic and say `all filled`. Filled time is: a note with a time and no duration fills from its time to the next counted note of the day, stopped by the day's work time and, on today, by now. A bar under the numbers shows the share of each. The counting, the handles it counts and the fill rules are the six lines of `config.yaml` (`plugin/skills/kanban/references/config.md`).

Under the table, **Needs a look** lists the notes with no card and the notes outside work time, except those marked `audit: fine`. **Copy as Markdown** puts the table, its totals and that list on the clipboard.

## What a filter leaves

The Time view reads the filters every other view reads: the status pills of the Statuses section (Archive is off to start, so an archived card's hours are outside the selection until it is turned on), the search box while it isolates (the view has its own Typing isolates box), and the header's iteration. A card the filter leaves out has no row, and its hours are not in the totals; a group row stays while the box leaves any of its cards, and the loose row goes while the box isolates. The group row and the loose row ignore the pills and the iteration.

What was left out is said twice: the header reads `<hours> outside the selection`, and a warning above the table says the totals are a part of the whole, with **Got it**. Where the header's iteration hides some of the hours the warning names it (`Only the cards of #I1 zephyr-1 are shown: ...`, and that another filter is on too when the pills or the box hide some as well) and has **Show all cards**, which sets the header's picker to All cards. Got it is kept for the page's visit and is for that filter only: a change of a pill, of the narrowing text or of the iteration brings the warning back. With nothing left out there is neither.

The Board artifact and the downloaded file hold only the notes of the cards they were built with. When the build left part of the board out (a Snapshot query, or an archive not carried whole), a line under the header says so, and so does the copied Markdown: these hours count only the notes the page carries, and no filter on the page can bring the others back.

## Parts and the context

The view is a shell, a range control and a switch of parts, over `web/time-parts.js`. A part is registered by key:

```js
kanbanTimeParts.register('audit', { label: 'Audit', render: (container, ctx) => {}, badge: (ctx) => 3 });
```

The parts are listed in the order Summary, Calendar, Audit, and any other after them. `render` draws into the container it is given and is told the context again on every draw; one that throws shows its message in the part's place, not an empty view. `badge`, when it returns a number, is written on the part's button.

`ctx` holds what every part reads: `days`, `today`, `now` (minutes, for today only), `time` (the board's `settings.time`), `workTime`, `linesByDay`, `notesByDay`, `rows` and `split` (the counted rows, and what the filter leaves of them), `shown`, `rangesOf(day)` and `usualOf(day)` (the work time; `rangesOf` is null while work time is off), `goTo(part, day)`, `focusDay`, `redraw()` and `save`.

`ctx.save` has the three saves a part makes, each answering true or false: `note(note, changes, message)` (a `PATCH /api/notes` with the note's reference), `workDay(day, ranges, message)` and `workHours(entry, message)` (`POST /api/work-time`). A save that goes through is drawn again and shows a toast with **Undo**, which sends the opposite request (it puts back `audit: fine` that the change dropped, and the week the entry replaced) and says Undone. A save the server refuses shows its message, reloads the board and offers no Undo.

## The hours editor in the gear

Under the Work time switch the gear draws the usual hours (`web/work-time-ui.js`, rules in `web/work-time-edit.js`). Every change posts `{ from, usual, days, own, version }` with `from` the Monday of the week the page is on, through the same `ctx.save.workHours` a part uses (the page's `timeSaves()`), so it is said with an Undo and refused in the same words. The look, `steps` or `strip`, is kept per board in the browser as the preference `work-time.look` (absent means `strip`).

## Draws

The poll does not draw over a field of the view that has the focus, or text selected in it; the view is drawn when the field is left. A click inside the view always draws.

## The Audit part

**Audit** is the third part, the one a day's header in Summary goes to. A strip of the range's days comes first, a day's button with how many notes on it need a look. Pressing a day (or a day's header in Summary or the Calendar) shows only that day in the lists below until it is pressed again or **Show every day** is; the badge on the Audit button still counts the whole range. With no day pressed the lists hold the whole range, and the ledger is the first day with a look, else today. The lists:

- **Needs a look** lists a note about a card that lies outside work time, and a note that filling stretched past 2 hours (its logged and filled time together, with some of it filled). Each line says when, which card and why, quotes the note, says where its number came from, and has **It's fine** (the warning goes, the hours stay) and **Don't count** (the note is left out of the hours, and the note before it fills on).
- **Notes about no card** lists the loose notes with **Assign to a card** (the page's card picker, then `POST /api/notes/assign`) and **Don't count**. A loose note's hours stay in the **No card** row until it has a card or is not counted.
- **Already looked at (n)** folds out the notes marked fine or not counted, each with **Put back**.
- The picked day's **ledger** lists every note of the day with its hours and, in words, where the number came from: a written duration, a fill up to the next note, a fill that stopped at the end of work time or at now, a note that only marks the card, a note that is not counted and why.

A click on a listed note opens the notes palette on its card with that note selected; a group's note on the group, a loose note on its day, where such notes are listed. **It's fine**, **Don't count** and **Put back** save through `ctx.save.note` and say what they did to the day's total (`Not counted. Mon 12 Oct goes from 7h35m to 5h5m.`), with an **Undo**. The badge on the Audit button is the number of notes that need a look in the range, under the filter the other parts read. On a phone the part is one list.

## The Calendar

The Calendar part shows up to seven days of the range at a time, a column for each (its head has the day's hours as a Summary cell draws them: the total, the bar and how much was filled; the total of the whole range, not only of the days showing, is at the right of the step buttons), and a page of its own that steps by that many days (one day on the phone, a step of one). It opens on the page that holds the day a part sent it to, else today, else the first. It has its own drawing, and shares with the regular Calendar only the pure rules (`notes-calendar.js` for the lanes and the limits of an edge, `hour-scale.js`, `work-time.js` for where a red line may go): the regular Calendar's drawing and drag code are not touched.

A note is a chip, or a block when it has a duration, at its time, in its card's colour (one of the `--hash` palette slots, the same every time) with the card's name; notes that overlap stand side by side. A handle named in `timeMarks` marks the card: its note is a chip with a diamond, its duration is ignored and it has no edges. A note with no time of day is a small chip in its day's head, and a note outside work time is outlined. The **filled time** is drawn behind the notes, a see-through tint with a dashed outline, both in the colour of the note it belongs to, and it lights together with that note. Its label lies on a plain strip as wide as its words.

What a note can do on the regular Calendar it can do here. A click on an empty quarter hour, which is outlined under the pointer (behind the label of filled time), opens the notes palette to write a note at that time; filled time counts as empty, for it is no note. A note dragged by its middle moves to another time on the quarter hour, or to another day that shows, and a right-click on it (or on a note with no time in a day's head) opens its menu in the palette: Edit, Assign, Day, Clone, Delete. A finger holds a note 0.4 seconds before it moves it, so a swipe that starts on a note scrolls, and a finger held and lifted in place opens the menu.

Dragging the top or the bottom edge of a note sets its time or its duration, on the quarter hour and by the rules of the regular Calendar. Dragging the far edge of a span of filled time (its bottom edge when it follows its note, its top edge when it precedes it) makes that time **logged time**: the note takes a written duration up to there. A move and both edges save through `ctx.save.note`, so each says what it did and has **Undo**. A click on a note opens the notes palette with that note selected; a click on a day's head goes to the Audit part with that day.

With work time on, each range of a day is two red lines, which are dragged with the pointer, by touch, or by the arrow keys on a focused line, a quarter hour a key; a note drawn over the place a line is taken by is the one the pointer takes, and that line is then taken by the short grip at its right end; the day that changes is that day only (`ctx.save.workDay`). A changed day has its red lines, the usual lines it left in place as dashed lines labelled `usual 17:00`, a `changed` tag and **Undo**. The two lunch lines dragged together mean no lunch, a day with none has **+ hours** that gives it the usual hours, and a day that is dragged back to its usual hours is no change at all. **Esc** drops a drag. A drag holds the poll (`isDragging`), so it is never redrawn under the hand, and a draw that comes anyway drops it.
