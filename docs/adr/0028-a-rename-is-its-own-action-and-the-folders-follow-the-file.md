# 0028. A rename is its own action and the folders follow the file

Date: 2026-12-17 · Status: accepted

## Context

A card's title is its H1; its file name and its note folders (`<card>` under the
logbook, scratchpad and todo paths, [ADR 0023](0023-the-logbook-scratchpad-and-todo-paths-take-variables-repo-and-card.md))
carry a slug of the title it had when they were made. A title edit keeps the
slug, so a card can read one way and be filed another. Everything that matters
is keyed by id and still works, but a person looking for the card by its file
name or folder finds the old words, and fixing it by hand means moving files in
several places and hoping nothing was missed.

## Decision

**Renaming a card is an explicit action, apart from editing its title.** A plain
title edit is as before: the H1 only, the file name unchanged. On the web page a
title edit that would change the file name asks first, in a popup with the plan:
Rename renames, Keep file name (or Esc) saves the title alone. The form holds the
new title back until that answer, so a rename's record names the title before
and after. A rename is one module (`rename-store.js`) behind every surface:
`POST /api/cards/:id/rename` (also replayed from the tray), the web page's
offer after a title edit, and `rename_card.js` in the kanban skill.

- **Plan first.** A dry run computes and writes nothing: the new file name, each
  note folder to move (merged into a folder of the same id that exists, refused
  on a child-name collision), the links in the card's own body that follow, the
  links to the old file name elsewhere (reported, rewritten only when asked),
  and warnings (done or archived card).
- **A journal.** Apply writes `.rename-<id>.journal.json` in the board folder,
  does the steps in a fixed order (the new card file whole beside the old, the
  old removed, links, folders), verifies, notifies, and removes the journal. A
  stopped rename is resumed or undone from the journal; a card changed since
  the plan is refused with a conflict.
- **Verify.** Old paths gone, new ones there, equal file counts per folder,
  exactly one card file with the id (archived included), the H1 as asked, no
  folder of the id under another name, the groups still listing the id.
- **History stays as written.** The id-keyed fields, earlier narrative bullets,
  logbook notes, old notifications and other prose are never rewritten. The
  card gets one narrative bullet and the notification names both titles, the
  file move and the folder moves.

This is the exception to ADR 0023's "renaming the card keeps its folder": a title
edit still does; a rename moves it.

## Consequences

A rename is safe to run and to stop. Stale mentions of the old title in notes
and cards stay, counted in the plan, because they say what was true when they
were written.
