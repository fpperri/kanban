# 0027. The hours of work live in a file of their own beside config.yaml

Date: 2026-12-16 · Status: accepted

## Context

The Time view stops filling at the hours a person works: a usual week, the
weekdays that differ, and single days a person changed. The view's switches
(whether it is on, whose notes count, how time is filled) are one-line settings
and fit [ADR 0017](0017-the-web-writes-config-yaml-one-line-at-a-time.md): one
top-level line of `config.yaml` replaced, inserted or removed, every other byte
kept.

The hours do not fit that. Every day a person changes adds a line, and every
change of the usual hours adds an entry that has to leave the earlier weeks as
they read. `config.yaml` is a short file of switches and lists that a person
reads whole; a list that grows for ever inside it, written by a rule that
replaces one line, would either cram a map into one line or rewrite blocks of a
file made for something else.

## Decision

**The hours of work are kept in `work-time.yaml`, in the board folder beside
`config.yaml`.** It has two blocks. `hours:` is a list of entries, oldest first,
each holding from the week its `from` is in until the next entry's, with the
usual ranges, the weekdays worked and any weekday's own ranges. `changed:` is
one line per day a person changed. The Time view's switches stay in
`config.yaml`, one line each, saved as ADR 0017 says.

**A save changes one entry or one day.** `POST /api/work-time` takes the hours
from a week on, or one day, and rewrites only that entry or that line: the
comments, the keys the web does not know, an entry or a day that did not read
and the file's line ending stay as they were, as `config.yaml`'s lines do. The
reader is tolerant, so a file edited by hand never stops the board: what does
not read is left out of the model.

**Earlier weeks keep what they had.** An entry holds from its week, so a change
of the usual hours from this week on adds an entry (or replaces the one of this
week) and leaves the entries before it as they were; a week before the latest
entry is refused. An entry equal to the one before it is dropped.

**The save checks the file it read.** It names the `version` it read, a hash of
the file's text, and a file changed on disk since is a 409 with nothing
written, as for the settings. A file that cannot be read is never overwritten.

**In a built page the save is a desk job**, refused in the same words as a
setting: the page carries `work-time.yaml` with the board's files and reads it,
and queues nothing for it.

## Considered options

- **Keep the hours as lines of `config.yaml`.** Rejected: a growing list of days
  in a file of switches, written by a rule that replaces one line.
- **Keep each change in the note's day file or a card.** Rejected: the hours
  belong to the person and a week, not to a card or a day's notes.
- **Rewrite the whole file from a parsed model.** Rejected, as in ADR 0017: it
  would drop the comments and any key the parser does not know.
