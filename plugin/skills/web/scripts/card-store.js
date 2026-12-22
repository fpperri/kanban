'use strict';
const fs = require('fs');
const path = require('path');
const { allocateId, readConfig, prefixForType } = require('./config-store');
// The ONE home of both `doing`-gate predicates: waiting (derived
// from waiting_for) and blocked (the manual sticker) — plus review (ADR
// 0009), blocked's sibling sticker that does NOT gate `doing`.
// Dual-environment — the browser loads the same file as a plain <script>, so
// store and UI can never drift on what "waiting"/"blocked"/"review" means.
const { isBlockedValue, blockedReason, isReviewValue, unresolvedWaits } = require('../web/waiting-blocked');
const { parseRank } = require('../web/nesting');
// Ids are the id module's whole strings (`7`, `G3`): the store keeps them as
// strings, compares them with idKey and never turns one into a number.
const ids = require('../web/ids');
const { localToday, now } = require('../web/days');
// The `prompt` field's single-line quoting — the same
// quote/unquote yaml-list.js already gives notifications.md's `message`
// field, reused here rather than forked (see the field's own writer note in
// updateCard below for why it needs real escaping, unlike blocked/review).
const { quote, unquote } = require('./yaml-list');
const { replaceFile } = require('./store-common');

// values[k] = substring after the FIRST ':' (including its leading space), kept verbatim.
function parseFrontmatter(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n'); // tolerate CRLF (core.autocrlf=true)
  if (lines[0] !== '---') return { order: [], values: {}, body: raw };
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') { close = i; break; }
  }
  if (close === -1) return { order: [], values: {}, body: raw };
  const order = [];
  const values = {};
  for (let i = 1; i < close; i++) {
    const colon = lines[i].indexOf(':');
    if (colon === -1) continue;
    const key = lines[i].slice(0, colon);
    if (key in values) continue; // first-occurrence wins; never duplicate a key in `order`
    order.push(key);
    values[key] = lines[i].slice(colon + 1); // includes leading space
  }
  const body = lines.slice(close + 1).join('\n');
  return { order, values, body };
}

function serializeCard({ order, values }, body) {
  const fm = order.map((k) => `${k}:${values[k]}`).join('\n');
  return `---\n${fm}\n---\n${body}`;
}

function splitTitleBody(body) {
  const lines = body.split('\n');
  const i = lines.findIndex((l) => /^#\s+/.test(l));
  if (i === -1) return { title: '', description: body.replace(/^\n+/, '') };
  const title = lines[i].replace(/^#\s+/, '').trim();
  const description = lines.slice(i + 1).join('\n').replace(/^\n+/, '');
  return { title, description };
}

function joinTitleBody(title, description) {
  return `\n# ${title}\n\n${description}`;
}

function parseList(raw) {
  const s = (raw || '').trim();
  if (!s || s === '[]') return [];
  return s.replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
}

function formatList(arr) {
  return `[${(arr || []).join(', ')}]`;
}

// Element-level no-data. The server hands the raw JSON body to
// create/update, so an API caller can send tags: [''] (or [' '], [null]) —
// a plain length gate passes those through formatList and serializes exactly
// the `tags: []` / `tags: [, ]` boilerplate the lean rule bans. Drop blank entries
// BEFORE gating so the empty-list rule judges the real content. (The web form
// can't produce these — parseTags/parseIds filter — this closes the API path.)
function cleanList(arr) {
  return (arr || []).filter((x) => x != null && String(x).trim() !== '');
}

// Frontmatter holds one value per physical line, so a real newline in a free
// text value collapses to a space.
function oneLine(v) {
  return String(v == null ? '' : v).replace(/\r?\n/g, ' ').trim();
}

function slugify(title) {
  return String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// NTFS caps a filename COMPONENT at 255 chars — a ~270-char monster
// slug made writeAtomic's `.tmp` open die with ENOENT and the save fail
// (burning an id per retry). Cap any slug bound for a filename here:
// cut at the last hyphen at/before the cap (never mid-word), strip any
// trailing hyphen; a slug with no hyphen inside the cap hard-truncates. 160
// leaves the `NNNN.` prefix (5), `.card.md` (8), `.tmp` (4), and
// uniqueFilePath's `-N` dedup suffix >70 chars of headroom under 255.
// Truncation is safe by design: the filename is cosmetic — frontmatter id is
// identity and every reader globs *.card.md. slugify() itself stays uncapped
// (general exported helper); use capSlug at EVERY slug->filename call site,
// including any future updateCard title-change rename.
const FILENAME_SLUG_MAX = 160;
function capSlug(slug, max = FILENAME_SLUG_MAX) {
  const s = String(slug);
  if (s.length <= max) return s;
  const cut = s.lastIndexOf('-', max);
  return (cut > 0 ? s.slice(0, cut) : s.slice(0, max)).replace(/-+$/, '');
}

// FALLBACK board name for the app heading/tab title: the folder ABOVE the given
// board dir, whatever the board dir itself is named. The board's real name is
// config.yaml's `name:` (config-store) — this derivation only stands in when the
// board has not declared one, and a derived value is a display default, not a
// name a card mention may be qualified with. resolve() first so a relative arg (the
// server's default — resolveDefaultBoardDir()'s `.kanban`/`kanban` discovery)
// derives from the real parent, not '.'.
// Rule is a plain parent-basename, uniformly — including when the board dir isn't
// literally named "kanban" or ".kanban" (e.g. a nested `work/planning/.kanban`
// yields "planning", not ".kanban" or "work") — kept plain for simplicity, and
// because it already satisfies the common layout (my-project/.kanban -> "my-project").
function projectName(dir) {
  return path.basename(path.dirname(path.resolve(dir)));
}

function stripQuotes(s) {
  const t = (s || '').trim();
  return t.replace(/^"(.*)"$/, '$1');
}

// A parent as the store holds it: the id string of a card on this board,
// `board#id` for another board's, null when the value reads as nothing.
function readParent(raw) {
  if (typeof raw === 'number') return ids.idKey(raw);
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  const own = ids.idKey(text);
  if (own) return own;
  const m = /^([^#]+)#(.+)$/.exec(text);
  const board = m && m[1].trim();
  const id = m && ids.idKey(m[2]);
  return board && id ? `${board}#${id}` : null;
}

// A type is written bare unless that would not read back as typed (`x: y`, a
// leading `#` or bracket, ` #`, quotes); then it takes the prompt field's quoting.
const TYPE_NEEDS_QUOTES = /^[#\[\]{}>|&*!%@`'"]|^[-?:](\s|$)|:(\s|$)|\s#/;
function typeValue(t) {
  return TYPE_NEEDS_QUOTES.test(t) ? quote(t) : t;
}

// Machine-maintained "updated" stamp — local time, no timezone suffix,
// same shape as notifications.md's "at" field (YYYY-MM-DDTHH:MM:SS).
function nowLocalISO() {
  const d = now();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Date-only local stamp (YYYY-MM-DD) for the auto start/end dates —
// a card landing in 'todo' starts today, one landing in 'done' ends today.
function todayLocalDate() {
  return localToday();
}

function readCardFile(file, archived = false) {
  const raw = fs.readFileSync(file, 'utf8');
  const { order, values, body } = parseFrontmatter(raw);
  const get = (k) => (values[k] === undefined ? '' : values[k].trim());
  const { title, description } = splitTitleBody(body);
  const id = ids.idKey(get('id')); // null: no frontmatter, no id, or one the id module rejects
  return {
    id,
    status: get('status') || 'backlog',
    priority: get('priority') || 'Normal',
    // Hard cutover: waiting_for replaced blocked_by — no reader
    // honors the old name. An unmigrated blocked_by line survives verbatim as
    // unmanaged frontmatter, it just carries no edges here.
    waiting_for: parseList(get('waiting_for')).map(ids.idKey).filter((k) => k !== null),
    // The raw sticker value, verbatim (quotes stripped, like assignee) — the
    // shared predicate decides blockedness at read time, so `blocked: false`
    // round-trips for display without ever gating.
    blocked: stripQuotes(get('blocked')) || null,
    // review sticker (ADR 0009): same raw-verbatim contract as blocked, but
    // it never gates `doing` entry — see the entry-gate check in updateCard/
    // createCard below, which reads only waiting_for/blocked.
    review: stripQuotes(get('review')) || null,
    // A signal FOR the AI — opposite polarity to blocked/
    // review (signals FROM the card TO a human). Unlike those two, it's not a
    // sticker (no presence predicate, never gates `doing`) — plain optional
    // free text, always written quoted (see updateCard), so unquote() here
    // undoes that; a hand-typed unquoted value still reads fine (unquote is a
    // no-op on anything that isn't wrapped in matching quotes).
    prompt: unquote(get('prompt')) || null,
    tags: parseList(get('tags')),
    assignee: stripQuotes(get('assignee')) || null,
    type: unquote(get('type')) || null, // free text; the board's `types:` list only suggests, never validated
    start_date: get('start_date') || null, // range start ("from"), date or local datetime, never validated
    end_date: get('end_date') || null, // range end ("to"), same tolerant contract
    due_date: get('due_date') || null, // deadline marker; also the compat range end when end_date is absent
    parent: readParent(get('parent')),
    rank: parseRank(get('rank')),
    updated: get('updated') || null, // machine-maintained, form-unmanaged
    title,
    body: description,
    file,
    archived,
    unparseable: id === null, // no frontmatter / no id
    _order: order,
    _values: values,
    _rawBody: body,
  };
}

function cardFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.card.md')).map((f) => path.join(dir, f));
}

function archivedDir(dir) {
  return path.join(dir, 'archived');
}

// ADR 0010: archived/ is scanned RECURSIVELY. Archived cards sit at the
// archived/ root or inside optional archived/<package>/ grouping folders, so
// every archived reader walks the tree instead of listing one directory. Only
// *.card.md is a card, so archived/notifications.md (a plain file at the
// archived/ root, never inside a package) is invisible to this walk.
function cardFilesDeep(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...cardFilesDeep(full));
    else if (entry.name.endsWith('.card.md')) out.push(full);
  }
  return out;
}

// Is this file anywhere under archived/ — root or any package folder? The
// archived flag is a LOCATION test (ADR 0002), and since ADR 0010 that
// location has depth, so a dirname equality check no longer answers it.
function isArchivedFile(dir, file) {
  const rel = path.relative(path.resolve(archivedDir(dir)), path.resolve(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// The immediate subfolders of archived/ — the board's existing package
// names, in name order. What the app's archive popup autocompletes against;
// a package with no cards left in it still lists (an empty folder is still a
// place to file the next card).
function listArchivePackages(dir) {
  const root = archivedDir(dir);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

// A package refused for what it is, not for what happened — its own
// error type, same shape as the two gate errors above, so the server can
// answer 400 instead of 500.
class PackageError extends Error {
  constructor(name) {
    super(`invalid archive package: ${name}`);
    this.name = 'PackageError';
    this.package = name;
  }
}

// Where an archive lands: archived/ for a blank/absent package, otherwise
// archived/<package>/. The name is kept VERBATIM (an existing folder must
// match byte-for-byte, so no slugify pass here) but must be one plain path
// component — a separator, a `.`/`..` hop, or anything path.basename
// disagrees with is refused rather than resolved, so no caller can walk out
// of archived/.
function archivePackageDir(dir, pkg) {
  const name = String(pkg == null ? '' : pkg).trim();
  if (!name) return archivedDir(dir);
  if (name === '.' || name === '..' || /[\\/]/.test(name) || name !== path.basename(name)) throw new PackageError(name);
  return path.join(archivedDir(dir), name);
}

function listActive(dir) {
  return cardFiles(dir).map((f) => readCardFile(f, false));
}

function listArchived(dir) {
  return cardFilesDeep(archivedDir(dir)).map((f) => readCardFile(f, true));
}

function findCardFile(dir, id) {
  const want = ids.idKey(id);
  if (want === null) return null;
  for (const f of [...cardFiles(dir), ...cardFilesDeep(archivedDir(dir))]) {
    if (readCardFile(f).id === want) return f;
  }
  return null;
}

// The scan candidate for a new id: one past the highest number among the ids
// that carry this prefix ('' = plain numbers), so a `G40` never moves the plain counter.
// Cards and groups share a prefix's counter, so the groups that hold it count too.
function nextId(dir, prefix = '') {
  const numbers = [...listActive(dir), ...listArchived(dir)]
    .map((c) => ids.parseId(c.id))
    .filter((p) => p && p.prefix === prefix)
    .map((p) => p.number)
    .concat(require('./group-store').numbersWithPrefix(dir, prefix)); // required here: group-store requires this file
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

// The one place a new card or group gets its id (a card's prefix comes from its type, a group's from its
// folder). On a board it is the next number of the prefix's counter, written to config.yaml. A place with no
// counter of its own, the page that carries the board, gives its own ids: useIdSource(fn) sets
// fn(dir, prefix) to answer the whole id, and useIdSource(null) takes it away.
let idSource = null;
function useIdSource(fn) { idSource = fn; }
function newId(dir, prefix = '') {
  if (idSource) return idSource(dir, prefix);
  return ids.idKey({ prefix, number: allocateId(dir, nextId(dir, prefix), prefix) });
}

// The `doing` entry gate refuses for two distinct reasons, and
// the refusal must name which — so two error types, one per vocabulary word:
// WaitingError for dependency edges, BlockedError for the manual sticker.
class WaitingError extends Error {
  constructor(waiting) {
    super(`waiting on ${waiting.map((w) => `#${w.id} (${w.status})`).join(', ')}`);
    this.name = 'WaitingError';
    this.waiting = waiting;
  }
}

class BlockedError extends Error {
  constructor(reason) {
    super(reason ? `blocked: ${reason}` : 'blocked');
    this.name = 'BlockedError';
    this.reason = reason;
  }
}

// Unresolved deps among a waiting_for list (checks the EFFECTIVE/post-change
// ids) — the shared predicate over this board's full active+archived lookup.
function waitsFor(dir, waitingIds) {
  const byId = new Map([...listActive(dir), ...listArchived(dir)].map((c) => [c.id, c]));
  return unresolvedWaits(waitingIds, byId).map((b) => ({ id: b.id, status: b.status }));
}

function setField(order, values, key, rawValue) {
  if (!(key in values)) order.push(key);
  values[key] = ` ${rawValue}`;
}

function removeField(order, values, key) {
  const i = order.indexOf(key);
  if (i !== -1) order.splice(i, 1);
  delete values[key];
}

function updateCard(dir, id, changes) {
  const file = findCardFile(dir, id);
  if (!file) throw new Error(`no card #${id}`);
  const card = readCardFile(file, false);

  // ENTRY gate only: a card already in `doing` is never evicted
  // and never re-gated — so blocking (or adding a dep to) a doing card via a
  // same-status form save goes through; only a real transition INTO the
  // literal `doing` is refused. Both checks use the EFFECTIVE post-change
  // values: a single PATCH may change status AND waiting_for/blocked together.
  if (changes.status === 'doing' && card.status !== 'doing') {
    const effWaiting = changes.waiting_for !== undefined ? changes.waiting_for : card.waiting_for;
    const waiting = waitsFor(dir, effWaiting);
    if (waiting.length) throw new WaitingError(waiting);
    const effBlocked = changes.blocked !== undefined ? changes.blocked : card.blocked;
    if (isBlockedValue(effBlocked)) throw new BlockedError(blockedReason(effBlocked));
  }

  const order = card._order.slice();
  const values = { ...card._values };
  if (changes.status !== undefined) setField(order, values, 'status', changes.status);
  // A blank/null priority is no data — clearing it on edit removes
  // the line (readers default a missing priority to Normal), the same
  // blank-clears rule every managed field below follows. createCard differs on
  // purpose: at birth priority is always given a value (a defaulted "Normal"
  // is data, not absence).
  if (changes.priority !== undefined) {
    if (String(changes.priority || '').trim()) setField(order, values, 'priority', changes.priority);
    else removeField(order, values, 'priority');
  }
  // An empty (or null) list is no data — clearing tags/waiting_for
  // removes the line instead of writing `tags: []`, the same blank-clears rule
  // the assignee/date fields below already follow. cleanList drops blank
  // entries first so an API-supplied [''] can't sneak past the gate as
  // `tags: []` boilerplate.
  if (changes.tags !== undefined) {
    const tags = cleanList(changes.tags);
    if (tags.length) setField(order, values, 'tags', formatList(tags));
    else removeField(order, values, 'tags');
  }
  if (changes.waiting_for !== undefined) {
    const waitingFor = cleanList(changes.waiting_for);
    if (waitingFor.length) setField(order, values, 'waiting_for', formatList(waitingFor));
    else removeField(order, values, 'waiting_for');
  }
  // Blocked sticker: the lean rule judged by the shared
  // predicate, not mere emptiness — an invalid value (blank, `false`, `no`,
  // no-alphanumeric junk) is "clear", so the line is stripped rather than
  // ever writing `blocked: false` boilerplate. A valid value writes the
  // trimmed reason verbatim (an API boolean true writes the bare `true`,
  // reason unspecified).
  if (changes.blocked !== undefined) {
    if (isBlockedValue(changes.blocked)) setField(order, values, 'blocked', String(changes.blocked).trim());
    else removeField(order, values, 'blocked');
  }
  // Review sticker (ADR 0009): blocked's sibling — same predicate-
  // judged lean rule, but no `doing`-gate check (review overlays any status,
  // including doing, without refusing entry).
  if (changes.review !== undefined) {
    if (isReviewValue(changes.review)) setField(order, values, 'review', String(changes.review).trim());
    else removeField(order, values, 'review');
  }
  // Prompt: joins blocked/review's family here (same
  // section, same lean rule — a blank clears the line) but is NOT a sticker:
  // no presence predicate, no doing-gate involvement, opposite polarity — a
  // signal FOR the AI to pick up rather than FROM the card TO a human. How an
  // agent consumes/clears it is out of scope here (see this skill's
  // SKILL.md); this layer only owns the managed-write contract. Always
  // quoted (yaml-list's quote/unquote, the same contract notifications.md's
  // `message` field already uses) since free-form prompt text routinely
  // carries ':'/'#'/quotes that would corrupt an unquoted single-line
  // frontmatter value — unlike blocked/review's short bare reason, never
  // quoted. Embedded newlines collapse to a space first: frontmatter is
  // strictly one value per physical line, so a real newline in the value
  // would otherwise split it into a bogus second line.
  if (changes.prompt !== undefined) {
    const p = oneLine(changes.prompt);
    if (p) setField(order, values, 'prompt', quote(p));
    else removeField(order, values, 'prompt');
  }
  // Optional fields: non-empty sets, empty string CLEARS (removes the line —
  // bulk unassign; also makes the edit form's blank actually clear),
  // undefined leaves the card alone. A blank never injects an empty line —
  // guard on the TRIMMED value: quoteAssignee trims anyway, so a
  // whitespace-only assignee would otherwise serialize a no-data `assignee: `.
  if (changes.assignee !== undefined) {
    if (String(changes.assignee || '').trim()) setField(order, values, 'assignee', quoteAssignee(changes.assignee));
    else removeField(order, values, 'assignee');
  }
  // type: same clear pattern as assignee, and skipped when it reads the same as
  // the card's own, so a hand-quoted `type: "user story"` survives every form save.
  if (changes.type !== undefined) {
    const t = oneLine(changes.type);
    if (t !== (card.type || '')) {
      if (t) setField(order, values, 'type', typeValue(t));
      else removeField(order, values, 'type');
    }
  }
  // Date triad processed in start, end, due order so a PATCH that
  // introduces several at once appends them in natural range-reading order.
  if (changes.start_date !== undefined) { // same clear pattern as due_date
    if (changes.start_date) setField(order, values, 'start_date', changes.start_date);
    else removeField(order, values, 'start_date');
  }
  if (changes.end_date !== undefined) { // same clear pattern
    if (changes.end_date) setField(order, values, 'end_date', changes.end_date);
    else removeField(order, values, 'end_date');
  }
  if (changes.due_date !== undefined) {
    if (changes.due_date) setField(order, values, 'due_date', changes.due_date);
    else removeField(order, values, 'due_date');
  }
  // parent and rank are skipped when the value sent reads the same as the one
  // on the card: the form sends every field on every save, and a hand-written
  // `parent: "fpp#4"` or `rank:  10` must not be rewritten by it. A value that
  // reads as nothing clears the line, as every blank does.
  if (changes.parent !== undefined) {
    const next = readParent(changes.parent);
    if (next !== card.parent) {
      if (next === null) removeField(order, values, 'parent');
      else setField(order, values, 'parent', String(next));
    }
  }
  if (changes.rank !== undefined) {
    const next = parseRank(changes.rank);
    if (next !== card.rank) {
      if (next === null) removeField(order, values, 'rank');
      else setField(order, values, 'rank', String(next));
    }
  }
  // A transition INTO the literal 'todo' stamps start_date; into
  // 'done' stamps end_date (date-only local) — the working range builds itself
  // from board flow. Pinned to the literal lowercase values, same precedent as
  // the 'doing' blocked-gate; a same-status write is not a transition. Checked
  // AFTER the explicit triad changes above, so an explicit date in the same
  // PATCH wins (never clobbered) while a form-style blank — which just cleared
  // the line — still gets stamped by its own move into todo/done. Every
  // status-writing client path (form edit, drag, bulk edit, restore-then-move)
  // funnels through here.
  if (changes.status !== undefined && changes.status !== card.status) {
    if (changes.status === 'todo' && !(values.start_date || '').trim()) setField(order, values, 'start_date', todayLocalDate());
    if (changes.status === 'done' && !(values.end_date || '').trim()) setField(order, values, 'end_date', todayLocalDate());
  }
  // Bump on EVERY updateCard call (single edits, status drags, bulk
  // edits all go through PATCH -> updateCard) — never conditioned on `changes`.
  setField(order, values, 'updated', nowLocalISO());

  let body = card._rawBody;
  if (changes.title !== undefined || changes.body !== undefined) {
    body = joinTitleBody(
      changes.title !== undefined ? changes.title : card.title,
      changes.body !== undefined ? changes.body : card.body,
    );
  }

  writeAtomic(file, serializeCard({ order, values }, body));
  return readCardFile(file, isArchivedFile(dir, file));
}

function writeAtomic(file, content) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, content);
  replaceFile(tmp, file);
}

function uniqueFilePath(dir, slug) {
  let candidate = path.join(dir, `${slug}.card.md`);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${slug}-${n}.card.md`);
    n += 1;
  }
  return candidate;
}

function quoteAssignee(v) {
  const t = String(v).trim();
  return /^[@`]/.test(t) ? `"${t}"` : t;
}

function createCard(dir, input) {
  // The prefix the card's type declares (config.yaml's `prefixes:`) is the card's
  // for life: it is taken here, once, and no later change of type moves it. The
  // number comes from that prefix's counter (`nextId` for plain cards) when the
  // board has a config (ids stay unique across deletes and racing writers);
  // scan-only max+1 behavior when the board has no config.
  const config = readConfig(dir);
  const prefix = prefixForType(config, oneLine(input.type));
  const id = newId(dir, prefix);
  // Birth directly into the literal `doing` counts as entry — both gates
  // apply, same refusals as updateCard.
  if ((input.status || 'backlog') === 'doing') {
    const waiting = waitsFor(dir, input.waiting_for || []);
    if (waiting.length) throw new WaitingError(waiting);
    if (isBlockedValue(input.blocked)) throw new BlockedError(blockedReason(input.blocked));
  }
  // No-data fields (empty array, blank string, null) write NO
  // frontmatter line — no `tags: []`/`waiting_for: []` boilerplate. id, status,
  // and the updated stamp are always written; priority always carries
  // a value (a chosen/defaulted "Normal" is data, not absence).
  const order = ['id', 'status', 'priority'];
  const values = {
    id: ` ${id}`,
    status: ` ${input.status || 'backlog'}`,
    priority: ` ${input.priority || 'Normal'}`,
  };
  const waitingFor = cleanList(input.waiting_for); // blank entries dropped before the gate — [''] is no data
  if (waitingFor.length) { order.push('waiting_for'); values.waiting_for = ` ${formatList(waitingFor)}`; }
  // Blocked sticker: same predicate-judged lean rule as updateCard — an
  // invalid value writes no line at all.
  if (isBlockedValue(input.blocked)) { order.push('blocked'); values.blocked = ` ${String(input.blocked).trim()}`; }
  // Review sticker (ADR 0009): same lean rule; birth into `doing` is never
  // refused by it (only waiting_for/blocked gate entry, above).
  if (isReviewValue(input.review)) { order.push('review'); values.review = ` ${String(input.review).trim()}`; }
  // Prompt: same lean rule, always quoted — see updateCard's note.
  const promptVal = oneLine(input.prompt);
  if (promptVal) { order.push('prompt'); values.prompt = ` ${quote(promptVal)}`; }
  // trimmed guard — a whitespace-only assignee is no data (quoteAssignee trims it to '')
  if (String(input.assignee || '').trim()) { order.push('assignee'); values.assignee = ` ${quoteAssignee(input.assignee)}`; }
  const typeVal = oneLine(input.type);
  if (typeVal) { order.push('type'); values.type = ` ${typeValue(typeVal)}`; }
  // A card born directly in literal 'todo'/'done' counts as a
  // transition in — stamp the flow date unless the caller supplied one.
  // Computed before the triad writes so start, end, due still land in order.
  const start = input.start_date || ((input.status || 'backlog') === 'todo' ? todayLocalDate() : '');
  const end = input.end_date || ((input.status || 'backlog') === 'done' ? todayLocalDate() : '');
  if (start) { order.push('start_date'); values.start_date = ` ${start}`; }
  if (end) { order.push('end_date'); values.end_date = ` ${end}`; } // triad writes start, end, due so ranges read naturally
  if (input.due_date) { order.push('due_date'); values.due_date = ` ${input.due_date}`; }
  const tags = cleanList(input.tags); // same blank-entry drop as waiting_for above
  if (tags.length) { order.push('tags'); values.tags = ` ${formatList(tags)}`; }
  const parentVal = readParent(input.parent);
  if (parentVal !== null) { order.push('parent'); values.parent = ` ${parentVal}`; }
  const rankVal = parseRank(input.rank);
  if (rankVal !== null) { order.push('rank'); values.rank = ` ${rankVal}`; }
  order.push('updated'); values.updated = ` ${nowLocalISO()}`; // machine-maintained stamp
  // An AI-prompt card may be born with no title at all —
  // no "Untitled" placeholder as long as a prompt stands in for it
  // (cardTitleDisplay, card-title.js, shows the prompt on every view). But
  // when NEITHER title nor prompt carries anything (the client's `required`
  // toggle is the only enforcement, and it's bypassable
  // — a space-only title trims to '' client-side, and any direct API caller
  // — curl, an agent — bypasses the browser entirely), there is
  // nothing for any view to fall back to: "Untitled" is the
  // safety net for exactly that one case.
  const rawTitle = input.title || '';
  const title = (rawTitle.trim() || promptVal) ? rawTitle : 'Untitled';
  const body = joinTitleBody(title, input.body || '');
  // <0000-id>.<slug>.card.md — the id (its prefix, then its number zero-padded to the
  // board's idDigits, 4 by default) so files sort by card id; frontmatter id stays the
  // source of truth, this prefix is cosmetic, and a file padded to another width
  // still reads by its number. A number wider than idDigits skips the prefix
  // entirely (mirrors migrate_card_names.sh's own "id > 9999 exceeds 4-digit
  // prefix" guard): padStart alone can't widen past the width without breaking
  // lexicographic sort against already-padded files (e.g. "10000." would sort
  // before "9999."), and fixing that would require reflowing every existing
  // filename, which is out of scope here.
  // capSlug: keep the slug component under the NTFS 255 limit —
  // covers both branches below (prefixed and prefix-less past the width).
  // An empty title yields an empty slug, so the in-width
  // branch degrades to the bare zero-padded id prefix (no dangling `.` and
  // no fake "card-N" title landing in the filename); past the width there IS
  // no id prefix to fall back to, so `card-${id}` keeps that branch's
  // filename non-empty.
  const slug = capSlug(slugify(title));
  const idPrefix = ids.formatId(id, config.idDigits);
  const file = ids.parseId(id).number < 10 ** config.idDigits
    ? uniqueFilePath(dir, slug ? `${idPrefix}.${slug}` : idPrefix)
    : uniqueFilePath(dir, slug || `card-${id}`);
  writeAtomic(file, serializeCard({ order, values }, body));
  return readCardFile(file, false);
}

// Read-only detail view for the card popup: the raw frontmatter block
// (byte-identical to what's between the `---` fences) plus title/body/absolute
// path/archived flag. `id` is always an id string here (the route pattern
// admits nothing else), and findCardFile only ever matches against parsed frontmatter ids within
// `dir`/`dir/archived` — it never builds a path from the id, so this can't be
// used for traversal.
function cardDetail(dir, id) {
  const file = findCardFile(dir, id);
  if (!file) throw new Error(`no card #${id}`);
  const archived = isArchivedFile(dir, file); // anywhere under archived/, package folders included (ADR 0010)
  const card = readCardFile(file, archived);
  const frontmatter = card._order.map((k) => `${k}:${card._values[k]}`).join('\n');
  return {
    id: card.id, title: card.title, path: path.resolve(file), frontmatter, body: card.body,
    archived: card.archived, updated: card.updated,
    prompt: card.prompt, // lets the popup title fall back to the queued prompt, same as every other view
  };
}

// `file` is the basename only (never the full/absolute path) — the
// file: search term matches against filenames the user can actually read off
// the board (`0011.foo.card.md`), not a filesystem path that would leak the
// board's on-disk location to every client of this JSON.
function toJSON(card) {
  const { id, status, priority, waiting_for, blocked, review, prompt, tags, assignee, type, start_date, end_date, due_date, parent, rank, updated, title, body, archived, file } = card;
  return { id, status, priority, waiting_for, blocked, review, prompt, tags, assignee, type, start_date, end_date, due_date, parent, rank, updated, title, body, archived, file: path.basename(file) };
}

// `pkg` (optional) names an archived/<package>/ grouping folder, created on
// demand; blank/absent files the card at the archived/ root, the pre-ADR-0010
// behavior every other archive path still uses.
function archiveCard(dir, id, pkg) {
  const file = findCardFile(dir, id);
  if (!file) throw new Error(`no card #${id}`);
  const destDir = archivePackageDir(dir, pkg); // refuses a non-component package name before any move
  // Idempotency guard: without this, re-archiving an already-archived card (a stale
  // detail popup, a second tab, a double-click) has `uniqueFilePath` collide with the
  // file's own current path and silently rename it AGAIN (e.g. `foo.card.md` ->
  // `foo-2.card.md`), duplicating the -N suffix on every repeat call with no error
  // surfaced to the caller. No-op instead: already-archived is a valid terminal state.
  // With ADR 0010 the guard reads the whole tree: a card already sitting in the
  // requested folder is the same no-op, and a plain (package-less) re-archive of a
  // card already filed in a package is a no-op too — it must never demote it back to
  // the archived/ root. Naming a package DOES re-file an already-archived card.
  if (path.dirname(file) === destDir) return readCardFile(file, true);
  if (!String(pkg == null ? '' : pkg).trim() && isArchivedFile(dir, file)) return readCardFile(file, true);
  fs.mkdirSync(destDir, { recursive: true });
  const base = path.basename(file).replace(/\.card\.md$/, '');
  const dest = uniqueFilePath(destDir, base); // never clobber a same-basename archived card
  fs.renameSync(file, dest);
  return readCardFile(dest, true);
}

// Restore lands the card back on the board's root regardless of how deep in
// archived/ it was filed — a package is a grouping folder, never a second
// board (ADR 0010). The emptied package folder is left behind.
function restoreCard(dir, id) {
  const file = findCardFile(dir, id);
  if (!file) throw new Error(`no card #${id}`);
  const base = path.basename(file).replace(/\.card\.md$/, '');
  const dest = uniqueFilePath(dir, base); // never clobber a same-basename active card
  fs.renameSync(file, dest);
  return readCardFile(dest, false);
}

function deleteCard(dir, id) {
  const file = findCardFile(dir, id);
  if (!file) throw new Error(`no card #${id}`);
  fs.unlinkSync(file);
}

module.exports = {
  parseFrontmatter, serializeCard, splitTitleBody, joinTitleBody,
  parseList, formatList, slugify, capSlug, projectName, nowLocalISO,
  readCardFile, typeValue, writeAtomic, listActive, listArchived, findCardFile, nextId, newId, useIdSource, todayLocalDate,
  listArchivePackages, archivePackageDir, isArchivedFile,
  createCard, updateCard, archiveCard, restoreCard, deleteCard,
  WaitingError, BlockedError, PackageError, toJSON, cardDetail,
};
