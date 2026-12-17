The server's HTTP routes, their request and response bodies, and the keys of the `/api/board` payload, as the web app uses them.

### GET /vendor/<library>/<file>, GET /mermaid-frame.html and GET /mermaid-frame.js

The server serves `/vendor/<library>/<file>` for the five files it names (`VENDORED` in `server.js`, the licences beside them are not served) and the two frame files, and answers a request with the origin `null` (a sandboxed frame's) for those only. A vendored file is served with `Cache-Control: public, max-age=31536000, immutable` (the version is in the address); everything else stays `no-store`.

### POST /api/cards/<id>/archive

A package name must be one plain path component; a nested path or a `.`/`..` hop is refused with a 400.

### POST /api/cards/<id>/rename

An explicit rename (a plain `PATCH` of `title` still changes the H1 alone). The body is `{ title, dryRun, fixLinks, version }`. With `dryRun: true` the answer is `{ plan }` and nothing is written; the plan holds `file` (`{ from, to }`), `folders` (each `{ kinds, from, to, merge, children, files, expect }`), `links` (the other places that name the old file, each `{ file, count, fixed }`), `ownLinks`, `staleTitles`, `groups`, `warnings`, `errors` and a `version` (the card's text as it was planned), all paths relative to the board folder. Without `dryRun` it renames and answers `{ ok, plan, verify, notification }`: `ok` is false when a check of `verify.checks` failed, and the journal stays. `fixLinks: true` rewrites the links to the old file name; `version` from a plan refuses (409) a card that has changed since. A title that is empty is a 400, a card that is not there a 404, and a plan with `errors` (nothing to rename, a name a merge would overwrite), an unfinished journal or a changed card a 409.

### DELETE /api/cards/<id> and DELETE /api/groups/<id>

The server's `DELETE /api/cards/<id>` and `DELETE /api/groups/<id>` take `{ logbook, scratchpad, todos, members, memberLogbook, memberScratchpad, memberTodos }` in the body, each only when `true` (the member boxes count only with `members`), and answer what went (`groups`, `deleted`, `kept`, `swept`, `membersSwept`).

### GET /api/board, the `pills` key

Each `pills:` entry of `config.yaml` is a query, shown as its query, or a label and a query, shown as its label (the board answer carries them as `pills: [{label, query}]`; an entry that is malformed is skipped, never an error).

### POST /api/config

**This board** has the pages Logbook, Scratchpad, Todos, Groups, Types, Prefixes, Counters and Snapshot, each written to `config.yaml` one top-level line at a time (or one block, `references/api.md`, **One line or one whole block per save**; the line replaced, inserted or removed, every other byte kept: comments, unknown keys, the file's line ending) by `POST /api/config` with `{ key, value }`, which answers `{ settings }` as the file now reads.
**One line or one whole block per save.** A save changes one top-level line of `config.yaml`, or rewrites one whole top-level block, `types:`, `hierarchy:` or `prefixes:`, from `{ block, value }`: `types` a list of names or of `{ name, color?, icon? }` (an entry with neither is written bare, as the starter writes `- bug`), `hierarchy` a list of names (written inline, or as a block when a name will not sit in a flow list), `prefixes` a map from each prefix to a card type or a groups folder (or a list of `{ prefix, target }`).
An empty or absent value removes the block.
A value from the file is kept as written (ADR 0004), so the server refuses (400) only what would corrupt the file: a name that is empty, any value that is not one line of plain text, a prefix that is not `_` and capitals, a prefix declared twice, a prefix with no card type or groups folder, a groups-folder target that is absolute or holds `..`, and a block value of the wrong shape.
A color is any text (a hex, a name) and an icon any word, and two names that differ only in capitals are both kept, in `types:` and in `hierarchy:`; a name that would not read back bare is quoted.
**What the built page carries** is `{ key: "snapshotQuery", value }`, search words as one line (empty or null removes the line; a value the search module reads no term in is refused with 400 and its reason), and `{ key: "snapshotArchive", value }`, `true` writes `snapshotArchive: true` and `false` removes the line.
**The default duration of a note** is `{ key: "noteDuration", value }`, a duration as the notes palette's field reads one (`15m`, `1h`, `1h30m`, up to `24h`; written back in that form, so `90m` is saved as `1h30m`), and an empty or null value removes the line; any other text is refused with 400 and nothing is written.
**The Time view's six lines** are `{ key: "timeTracking", value }` (`true` writes `timeTracking: true`, `false` or null removes the line; `true` needs the logbook on, else 409), `{ key: "timeBy", value }` (a handle such as `@human`, empty or null removes the line), `{ key: "timeMarks", value }` (a list of handles; an empty list or null removes the line), `{ key: "timeFill", value }` (`never`, `open` or `all`), `{ key: "timeFillMode", value }` (`after`, `before` or `both`) and `{ key: "workTime", value }` (`true` writes the line, `false` or null removes it). Saving a default (`never`, `after`) removes its line; a value a line does not take is refused with 400 and nothing is written.
**Types off** is `{ key: "typesOn", value }`: `false` writes `typesOn: false`, `true` removes the line (no line means on); it is display only and writes no list and no card.
Every save from the gear sends the `version` the settings answered, a line save as much as a block: when `config.yaml` has changed on disk since, the save is refused with 409 and writes nothing, and the page reads again and says so.
A save that sends no version is not checked.

### GET /api/board: the `settings` key

The `/api/board` payload carries `settings`: `logbook`, `scratchpad`, `todos` and `groups` as `{ on, folder, locked, reason }`, `idDigits`, `nextId`, `prefixes` (and `prefixClashes`, the prefixes two lines name for different targets) and `counters`, and for the Types page `types`, `hierarchy`, `typesOn`, `snapshotQuery`, `snapshotArchive`, `noteDuration` (the default duration of a new note in the write bar, in the written form such as `1h30m`; `""` = none), `time` (the Time view's lines with the defaults filled in: `{ on, by, marks, fill, mode, workTime }`, where `on` is false while the logbook is off, `by` is `""` for no handle, `marks` is `[]`, `fill` is `never`, `open` or `all`, `mode` is `after`, `before` or `both`), `typeUse` (how many cards, on the board and archived, carry each `type:` word as written), `version`, and `paths` (the absolute path of `config.yaml` and of the logbook, scratchpad, todos and groups folders, resolved whether or not the folder exists, `null` when off) for each page's copy button (the Iterations switch shows the payload's own top-level `iterations`).

### GET /api/board: `workTime`, and POST /api/work-time

The `/api/board` payload carries `workTime: { hours, changed, version }`, the hours of `work-time.yaml` (`plugin/skills/kanban/references/config.md` has the file), or `null` while time tracking is off. Minutes are minutes from midnight, weekdays are 0 for Sunday: `hours` is `[{ from, usual, days, own }]` oldest first, `from` as written in the file, `usual` a list of `[from, to]` ranges, `days` the weekdays worked and `own` a map from a weekday to its own ranges; `changed` is a map from a day (`YYYY-MM-DD`) to its ranges (`[]` for no work time); `version` is a hash of the file's text, for the save's conflict check (the text of a file that is not there is empty). What the file holds that does not read is left out, never an error.

`POST /api/work-time` answers `{ workTime }` as the file now reads, and takes one of two bodies, each with the `version` it read (a file changed on disk since is a 409 and nothing is written; a body with no version is not checked):

- `{ from, usual, days, own, version }` sets the hours from the week that holds `from` on (the entry is written from the Monday of that week): it replaces the entry of that week, else adds one, and weeks before it keep what they had; with no entry at all the new one is the oldest and holds for earlier weeks too. `days` left out is Monday to Friday and `own` left out is none; a weekday in `own` has to be in `days`. An entry equal to the one before it is dropped. A week before the latest entry is refused with 400.
- `{ day, ranges, version }` sets one day: `ranges` a list of `[from, to]` ranges, `[]` for no work time (`none`), or `null` to put the usual hours back (the day's line is removed).

Ranges are whole minutes from 0 to 1440, in order, not touching, each ending after it starts, and `usual` and each weekday's own hours have at least one; a body that breaks a rule answers 400 naming it. With time tracking off the answer is 409. In a built page this route is a desk job, refused as a setting is.

### /api/notes (POST, PATCH, DELETE) and POST /api/notes/assign

The notes are written by `POST`, `PATCH` and `DELETE /api/notes` and `POST /api/notes/assign`, which build the day file's name from a day and an id and never from request text; a write re-reads the file and retries once when it changed meanwhile, then answers 409.

### Request body of POST /api/notes: by

A note's `by` is kept as written (one trimmed line, any text; a blank one is `@human`), never refused for not being a handle.

### Request body of POST /api/notes: duration, and the note records

`POST /api/notes` takes an optional `duration`, a length in any form the logbook reads (`45m`, `1h`, `1h30m`, `1h30`, `90m`), and writes it as `duration:` in the day file in one form (`"45m"`, `"1h"`, `"1h30m"`). It refuses (400, the message naming the rule) a value that is no length, a duration under 1 minute, one that with the note's `at` ends past 24:00, and one over 24h with no `at`. `PATCH /api/notes` takes `duration` as well, in any form the reader takes: a value sets it (the same refusals, held to the `at` the note will have after the save, the one sent with it or the one it has), `duration: null` (or an empty text) removes the `duration:` key whatever it holds, a value the logbook did not read as a length included, and a body with no `duration` leaves it as it is. A `PATCH` that changes `at` keeps the duration (an untimed note keeps it too) and refuses a time it would then end past 24:00 from; the rules are held only to a time or duration the `PATCH` changes, so one that sends the note's own `at` with a new text is never refused for them. `PATCH /api/notes` takes a `day` (`YYYY-MM-DD`) as well: a `day` other than the note's own moves the note to another day, to the day file of that day for the same card or group (made when the day has none, and joined when it has one), as `{"day":"2026-11-04","at":"10:30"}` beside the `ref` does. The entry is added there first and removed from the first file after, so a failure leaves it twice and never loses it; its author, text, duration and every key the logbook does not know move with it. An `at` or a `duration` in the same body is applied, and the duration rules are held to a time or duration it changes, as for any `PATCH`, so a `day` alone moves a note whatever its stored length; the answer is the note's record in its new file. A `day` that is the note's own is a plain edit, and a `day` that is not a date answers 400 naming it. `POST /api/notes/assign` keeps it. The `ref.expect` of a `PATCH`, `DELETE` or assign is the note as the caller read it, `{ at, duration, by, note }` with `duration` in the written form or `null` (a missing `duration` says `null`); a note whose time, duration, author or text differs answers 409. `PATCH /api/notes` takes `audit` as well: `"ignored"` or `"fine"` sets the note's `audit:` key (see `plugin/skills/kanban/references/notes-kit.md`), `null` removes it, and any other value answers 400; a body with no `audit` leaves it, except that a change to the note's `at`, `duration` or day removes `audit: fine` (not `ignored`). `POST /api/notes/assign` keeps it, and `POST /api/notes` takes none. Each note record, in the `logbook.notes` of `GET /api/board` and in a write's answer, is `{ day, target, index, at, duration, by, note, audit, file }`, `audit` `"ignored"`, `"fine"` or `null`, `duration` in the written form or `null` (`null` too for a `duration:` line that is no length, or that would end past 24:00 from the entry's `at`, which stays in the file as written).

### GET /api/cards/<id>/image?path=

The server's `GET /api/cards/<id>/image?path=<path>` sends the file of a Markdown image in a card's body. The `path` is the body's own text: percent-decoded once, then resolved against the board folder (so an archived card keeps its pictures). It sends a `png`, `jpg`, `jpeg`, `gif` or `webp` (with its `Content-Type` and `X-Content-Type-Options: nosniff`) found, with every link followed, inside the folder that holds the board folder or inside the card's own scratchpad folder; anything else (another type, `svg` included, a missing file, a directory, a path outside) is a 404 that sends nothing, a malformed `%` escape or no path is a 400, and a card that is not on the board is a 404.

### GET /api/scratchpad/<id> and PUT /api/scratchpad/<id>

The server's `GET /api/scratchpad/<id>` answers `{ pad: { target, exists, file, refs, body } }` and `PUT /api/scratchpad/<id>` with `{ body }` writes the body (404 with the scratchpad off, 400 for an id or a body that is wrong, 413 for a page over 300000 characters); there is no delete route, only the delete popup's **Its scratchpad** takes a page.

### The scratchpad's folder: /api/scratchpad/<id>/files, /file, /move and /folder

When the `scratchpad:` path holds `<card>`, these routes work on the card's own scratchpad folder, the one that holds its page; without `<card>` in the path (or with the scratchpad off) each is a 404. A `path` is relative to that folder with `/` between names; a path that is absolute, holds `..`, a drive, a share or a backslash, or leaves the folder through a link is a 400 or a 404 and touches nothing. Text is capped at 300000 bytes (413 over it on a write).

- `GET /api/scratchpad/<id>/files?path=<folder>` lists one level: `{ folder, path, parent, entries }`, each entry `{ name, path, dir, size, mtime, abs, kind, page, writable, readable }` (`readable`: the file reads as text, so the page offers it Rename, Move to and Delete) with `kind` one of `dir`, `image`, `markdown`, `text`, `file`. The page is first, then folders, then files by name; a link that points out is left out; a card with no folder yet lists nothing.
- `GET /api/scratchpad/<id>/file?path=<file>` opens a file: `{ file }` with the entry's fields, `base` (the folder it is in), and for text `text` and `version`; a binary file or one over the cap has `kind: "other"` (and `tooLarge: true` when it is the cap) and no text; an image has `abs` for `GET /api/cards/<id>/image?path=`.
- `POST /api/scratchpad/<id>/file` with `{ path, text }` creates a `.md` or `.txt` file (201, `{ file }`; 409 when it exists, 404 when its folder is not there).
- `PUT /api/scratchpad/<id>/file` with `{ path, text, version }` saves a file that reads as text, whatever its extension (valid UTF-8 with no NUL byte, not a picture by name, within 300000 bytes, and a save that would write more is a 413; anything else, or an entry that is itself a link, is a 400); `version` is the one read, and a file changed since is a 409 (400 without it).
- `DELETE /api/scratchpad/<id>/file` with `{ path, version }` deletes a file that reads as text; `version` is the one read, and a file changed since is a 409 (400 without it).
- `POST /api/scratchpad/<id>/move` with `{ from, to }` renames or moves a file that reads as text to a folder that is there and a name that is not a picture's (400) (200, `{ file }`; 409 when `to` exists).
- `POST /api/scratchpad/<id>/folder` with `{ path }` makes a subfolder, one level (201, `{ entry }`; 409 when it exists, 404 when its parent is not there).

A new file whose name is not `.md` or `.txt` is a 400, as is a name Windows reserves (`con`, `prn`, `aux`, `nul`, `com1`-`com9`, `lpt1`-`lpt9`, before the first dot) for a file or a folder. Any name ending `.scratchpad.md`, a file's or a folder's, belongs to the page: making, saving, deleting, moving or moving onto one is a 403. Only a card has a folder here: a group id is a 404.

### GET /api/board: `scratchpad`

The `/api/board` payload carries `scratchpad: { folder, targets }`, the ids that have a page, or `null`.

### A write to a path with another `<word>`

A write to a path with another `<word>` answers 400 and says the word is a hand edit in `config.yaml`, and the gear refuses a folder that starts with `<iteration>`.

### A note's `file` and a page's `folder` with a placeholder in the path

A note's `file` then reads `<iteration folder>/<day file>` (just the day file for the dropped-segment folder, and the ref an edit or delete sends names the file it means), and a page carries `folder`, the path with the segment filled in, only for such a path. A note's `file` and a page's `folder` carry every name filled in.

### GET /api/board: `settings.paths`, `logbookNow`, `scratchpadNow`

The settings' `paths` give `config` (the absolute path of `config.yaml`) and `logbook`, `scratchpad`, `todos` and `groups` as absolute paths with the variables and `<repo>` filled in (`null` when off); only `<iteration>` and `<card>` are left as written. `logbookNow`, `scratchpadNow` and `todosNow` are the folder a new write goes to today (`null` for a path with neither `<iteration>` nor `<card>`; `<card>` stays as written in the text). The gear never writes `vars:` and keeps it as it is.

### /api/todos/<id> (GET, POST, PATCH, DELETE, PUT) and /api/todos/<id>/move, /indent, /outdent

The server's `GET /api/todos/<id>` answers `{ todos: { target, exists, file, folder?, version, text, lines } }` (`text` the whole file with plain new lines and no byte order mark), each line `{ index, item: true, depth, done, text }` or `{ index, item: false, text }` (a blank line is left out, `index` is the line number in the file); `POST /api/todos/<id>` with `{ text, parent?, version }` adds an item (201; `parent` is the line of the item it goes under), `PATCH` with `{ index, done?, text?, version }` ticks or edits, `DELETE` with `{ index, version }` removes an item with its children and the lines indented under it, and `POST /api/todos/<id>/move` with `{ index, by: -1 | 1, version }` moves it among its siblings, and `POST /api/todos/<id>/indent` and `/outdent` with `{ index, version }` change its level (a child's indent follows the file's own style, spaces or a tab), and `PUT /api/todos/<id>` with `{ text, version }` writes the whole text (the file then holds exactly that text, every line ending the file's own, its first or else a new line, and a byte order mark kept; a list not written yet is made in its folder); each answers `{ todos }` as the file now reads, with `at`, the line of the item added or moved. Every write names the `version` it read and is refused with 409 when the file has changed since, and with 400 when it names none (an item write changes the one line it is about and keeps every other byte, line endings included). 404 with todo lists off or for an item that is not on that line, 400 for an id or text that is wrong, 413 for a list over 300000 characters or an item over 2000 (an item write may still change a file already over the limit; a whole text over it is refused). There is no delete route for a list: only the delete popup's **Its todo list** takes a file.

### Owners: /api/todos/_board, /api/todos/_iteration-<id> and /api/scratchpad/_board, /api/scratchpad/_iteration-<id>

What the palette aimed at no card keeps goes through the same routes with an owner in place of `<id>`: `_board` (the board-wide list and page, `_board.todo.md` and `_board.scratchpad.md`) or `_iteration-<id>` for the iteration with that id (`_iteration.todo.md` and `_iteration.scratchpad.md` in the iteration's folder, `<card>` dropped). A `_iteration-<id>` is a 404 when the board has no such iteration or the path has no `<iteration>`; the folder routes (`/files`, `/file`, `/move`, `/folder`) take cards only. `POST /api/todos/<owner>/carry` with `{ from: <owner>, version }` moves the open items of the list `from` to the end of this one (each with its children, at the top level; the done items stay), where `version` is the one read of this list: it answers `{ todos }` for this list with `moved`, the number of open items that went, writing this list first and `from` second. The board payload's `todos.counts` also carries `_board` and `_iteration-<id>` for the owners that have items; `todos.targets` and `scratchpad.targets` list cards and groups only.

### GET /api/board: `todos`

The `/api/board` payload carries `todos: { folder, targets, counts }`, the ids that have a file and `{ id: { open, total } }` for those with an item, or `null`.

### POST /api/groups, PATCH /api/groups/<id>, POST /api/groups/<id>/members

The server's `POST /api/groups` makes a group (`name`, `folder` of at most two plain names, optional dates, `auto_join` kept only with both, `cards` that must be cards of the board; the id is allocated from the folder's prefix and its counter, and a refused group burns no id), `PATCH /api/groups/<id>` changes the name, dates, `auto_join` and `extra` keys (null takes one out, an empty string empties its value; a key holding a list or several lines is refused, 409), and `POST /api/groups/<id>/members` takes `add` and `remove` lists of card ids; each rewrites only the lines it changes, keeping every other line, comment and the body, and a group is found by the id in its frontmatter, never by file name or request text.

### GET /api/board: `iterations`

The server adds `iterations` (true only with the key and a groups folder) to the board payload.

### GET /api/board: `types`

`GET /api/board` carries it as `types: [{name, color}]` (`color` is `''` when absent; `[]` when the key or file is), and an entry that sets an `icon:` also carries `icon` (the name lowercased with a trailing comment stripped, an unknown name passed through, lowercased like any other; no `icon` key at all when none is set).

### GET /api/board: `hierarchy`

`GET /api/board` carries it as `hierarchy: [name, ...]`, the names in order as written: blank entries are dropped, duplicates and case differences pass through for the page to normalise, and a scalar value or an empty list answers `[]` (as does an absent key, even on a board that declares `types:`).

### GET /api/board: `typesOn`

`GET /api/board` carries it as `typesOn`, and `types` and `hierarchy` stay as written.

### GET /api/board: `pills`

`GET /api/board` carries them as `pills: [{label, query}]` in config order.

### GET / and GET /<file>: the files the server serves

**The page names the files the server serves.** The server serves `/` (`web/app.html`) and the files that page loads by a plain top-level name: its `<script src>` tags, the stylesheet and the tab icon. Anything else in `web/` is a 404 (apart from the five vendored library files, served by exact name under `/vendor/`: `mermaid/mermaid.min.js`, `highlight.js/highlight.min.js`, `highlight.js/github.min.css`, `highlight.js/github-dark.min.css` and `three/three.min.js`, and the mermaid frame's two files, `mermaid-frame.html` and `mermaid-frame.js`).
