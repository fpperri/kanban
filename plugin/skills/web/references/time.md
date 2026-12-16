How the Time view works: the range, the Summary, what a filter leaves out, the parts registry its other parts plug into, and the saves with Undo.

**The Time view** is a sixth view, beside the Board, Calendar, Gantt, Map and Graph. It shows the hours of the logbook's notes, a row for each card and a column for each day. It exists only while time tracking is on (`timeTracking: true`, the gear's Time tracking page): with the switch off the header has no Time button, the phone's view bar has five tabs, the Typing isolates list has no Time box, and a saved or linked view `time` is the Board. The counting is `web/time-count.js`; this page is the view that draws it.

## The range

The header's range control chooses the days the table covers, at most 366.

- **Week** is Monday to Sunday.
- **Iteration** is the days of one iteration with a start and an end date. It is offered when any iteration has both, and it opens on the iteration that holds today.
- **Dates** is two typed days, `YYYY-MM-DD`; an end before the start, a day that is not one, or more than a year is refused with a line and the range stays.

Previous and next step by the range's own length (a week, an iteration, or the typed days' length); **Today** goes back to the week or the iteration that holds today. The view opens on the iteration that holds today, else on this week. What the browser keeps, per board, is the kind of range and the part (`time.view`, a JSON `{part, kind}` under the board's preference prefix); the range itself is worked out again from today.

## The Summary

A row for each card with notes in the range (its `#id` and title, a click opens the card's details), a row for each group with notes of its own, and a row for **No card**, the loose notes. A column for each day, the first column pinned while the days scroll sideways. A day's header goes to the Audit part with that day, through the registry (`ctx.goTo('audit', day)`); until a part named `audit` is registered the click does nothing. The last column and the last row are the totals.

A cell shows the **logged time** (the note's duration) and, apart from it, the **filled time** (italic, with a plus after a logged number): a note with a time and no duration fills from its time to the next counted note of the day, stopped by the day's work time and, on today, by now. A bar under the numbers shows the share of each. The counting, the handles it counts and the fill rules are the six lines of `config.yaml` (`plugin/skills/kanban/references/config.md`).

Under the table, **Needs a look** lists the notes with no card and the notes outside work time, except those marked `audit: fine`. **Copy as Markdown** puts the table, its totals and that list on the clipboard.

## What a filter leaves

The Time view reads the filters every other view reads: the status pills of the Statuses section (Archive is off to start, so an archived card's hours are outside the selection until it is turned on), the search box while it isolates (the view has its own Typing isolates box), and the header's iteration. A card the filter leaves out has no row, and its hours are not in the totals; a group row stays while the box leaves any of its cards, and the loose row goes while the box isolates. The group row and the loose row ignore the pills and the iteration.

What was left out is said twice: the header reads `<hours> outside the selection`, and a warning above the table says the totals are a part of the whole, with **Got it**. Got it is kept for the page's visit and is for that filter only: a change of a pill, of the narrowing text or of the iteration brings the warning back. With nothing left out there is neither.

## Parts and the context

The view is a shell, a range control and a switch of parts, over `web/time-parts.js`. A part is registered by key:

```js
kanbanTimeParts.register('audit', { label: 'Audit', render: (container, ctx) => {}, badge: (ctx) => 3 });
```

The parts are listed in the order Summary, Calendar, Audit, and any other after them. `render` draws into the container it is given and is told the context again on every draw; one that throws shows its message in the part's place, not an empty view. `badge`, when it returns a number, is written on the part's button.

`ctx` holds what every part reads: `days`, `today`, `now` (minutes, for today only), `time` (the board's `settings.time`), `workTime`, `linesByDay`, `notesByDay`, `rows` and `split` (the counted rows, and what the filter leaves of them), `shown`, `rangesOf(day)` and `usualOf(day)` (the work time; `rangesOf` is null while work time is off), `goTo(part, day)`, `focusDay`, `redraw()` and `save`.

`ctx.save` has the three saves a part makes, each answering true or false: `note(note, changes, message)` (a `PATCH /api/notes` with the note's reference), `workDay(day, ranges, message)` and `workHours(entry, message)` (`POST /api/work-time`). A save that goes through is drawn again and shows a toast with **Undo**, which sends the opposite request (it puts back `audit: fine` that the change dropped, and the week the entry replaced) and says Undone. A save the server refuses shows its message, reloads the board and offers no Undo.

## The hours editor in the gear

Under the Work time switch the gear draws the usual hours (`web/work-time-ui.js`, rules in `web/work-time-edit.js`). Every change posts `{ from, usual, days, own, version }` with `from` the Monday of the week the page is on, through the same `ctx.save.workHours` a part uses (the page's `timeSaves()`), so it is said with an Undo and refused in the same words. The look, `steps` or `strip`, is kept per board in the browser as the preference `work-time.look` (absent means `steps`).

## Draws

The poll does not draw over a field of the view that has the focus, or text selected in it; the view is drawn when the field is left. A click inside the view always draws.
