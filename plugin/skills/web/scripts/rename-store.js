'use strict';
// Renaming a card (GLOSSARY.md "Title", docs/adr/0028). A plain title edit changes the H1 and nothing
// else; a rename is the explicit action that moves the slug too: the card file takes the name
// `<padded id>.<slug of the new title>.card.md` and every `<card>` folder of the logbook, scratchpad and
// todo paths follows it. Everything else is keyed by the id and stays: frontmatter, parent, waiting_for,
// a group's cards, the note files' names, `?card=`; and so does every earlier narrative bullet, logbook
// note and notification, which are the record of what was true when they were written.
//
//   plan(dir, id, title, options)    what a rename would do, computed and written nowhere
//   apply(dir, id, title, options)   plan, journal, do, verify, notify; { ok, plan, verify, notification }
//   resume(dir, id) / undo(dir, id)  finish or take back a rename the journal says is unfinished
//   verify(dir, id, expect)          the checks, on their own
//
// The order of apply never loses the card: the journal (`.rename-<id>.journal.json` in the board folder)
// is written first, then the new card file is written whole beside the old one, the old one is removed,
// the links asked for are fixed (before the folders move, since the notes that hold some are in them), the folders move, the result is checked and told to the human, and the
// journal goes. Every step looks at what is on disk before it acts, so resume after a crash is the same
// run again. Paths in a plan and in the journal are relative to the board folder, so a plan reads the
// same over the real board and over the copy in memory.
const fs = require('fs');
const path = require('path');
const cs = require('./card-store');
const cfg = require('./config-store');
const gs = require('./group-store');
const iter = require('./iteration-folders');
const ns = require('./notifications-store');
const ids = require('../web/ids');
const { StatusError, replaceFile, versionOf, posix } = require('./store-common');

const KEYS = ['logbook', 'scratchpad', 'todos'];
const HANDLE = 'web:rename';
const NARRATIVE = /^## Narrative[ \t]*$/m;

const journalFile = (dir, id) => path.join(dir, `.rename-${id}.journal.json`);
const rel = (dir, abs) => posix(path.relative(dir, abs));
const baseOf = (file) => path.basename(file).replace(/\.card\.md$/, '');
const read = (file) => fs.readFileSync(file, 'utf8');
const decoded = (s) => { try { return decodeURIComponent(s); } catch (_) { return s; } };

function writeText(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  replaceFile(tmp, file);
}

function listFiles(abs) {
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return []; }
  const out = [];
  for (const e of entries) {
    const full = path.join(abs, e.name);
    if (e.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

const isDir = (abs) => { try { return fs.statSync(abs).isDirectory(); } catch (_) { return false; } };
const childNames = (abs) => { try { return fs.readdirSync(abs).sort(); } catch (_) { return []; } };

function removeEmptyDir(abs) {
  if (typeof fs.rmdirSync === 'function') { try { fs.rmdirSync(abs); } catch (_) { /* not empty or held: left as it is */ } }
}

// The links of a text, `](target)`, each target through fn(target), which answers the target to write or
// null to leave it. { text, count } with the number changed.
function mapLinks(text, fn) {
  let count = 0;
  const out = text.replace(/\]\(([^)\s]+)\)/g, (whole, target) => {
    const to = fn(target);
    if (to === null || to === target) return whole;
    count += 1;
    return `](${to})`;
  });
  return { text: out, count };
}

// The target of a link with the last path segment replaced, when that segment names `oldName`.
function retargetFile(target, oldName, newName) {
  const at = target.search(/[?#]/);
  const pathPart = at === -1 ? target : target.slice(0, at);
  const tail = at === -1 ? '' : target.slice(at);
  const segs = pathPart.split(/([\\/])/);
  const last = segs.length - 1;
  if (decoded(segs[last]) !== oldName) return null;
  segs[last] = segs[last] === oldName ? newName : encodeURIComponent(newName);
  return segs.join('') + tail;
}

// The target of a link that points into a moved folder, with that folder's segment renamed.
function retargetFolder(dir, target, moves) {
  const at = target.search(/[?#]/);
  const pathPart = at === -1 ? target : target.slice(0, at);
  const tail = at === -1 ? '' : target.slice(at);
  const target_ = path.resolve(dir, decoded(pathPart));
  for (const m of moves) {
    const from = path.resolve(dir, m.from);
    const inside = path.relative(from, target_);
    if (inside.startsWith('..') || path.isAbsolute(inside)) continue;
    const segs = pathPart.split(/([\\/])/);
    const oldName = path.basename(from);
    const i = segs.findIndex((s) => decoded(s) === oldName);
    if (i === -1) continue;
    const newName = path.basename(m.to);
    segs[i] = segs[i] === oldName ? newName : encodeURIComponent(newName);
    return segs.join('') + tail;
  }
  return null;
}

// The `<card>` folders of one card under the logbook, scratchpad and todo paths, each once:
// [{ abs, kinds }]. A path that holds no `<card>` names none.
function cardFolders(dir, id, config = cfg.readConfig(dir)) {
  const found = new Map();
  for (const key of KEYS) {
    const value = config.paths[key];
    if (!value || !iter.segmentsOf(value).includes(iter.CARD)) continue;
    for (const f of iter.readFolders(dir, value)) {
      if (f.parts.card === undefined || ids.idKey(f.parts.card.split('.')[0]) !== id) continue;
      let abs = f.abs;
      for (let n = f.segs.length - 1 - f.segs.lastIndexOf(f.parts.card); n > 0; n--) abs = path.dirname(abs);
      if (!found.has(abs)) found.set(abs, { abs, kinds: [] });
      found.get(abs).kinds.push(key);
    }
  }
  return [...found.values()].sort((a, b) => (a.abs < b.abs ? -1 : 1));
}

// Every text file that can name the card by its file name or its title: the other cards, the groups and
// the notes of the three folders. [{ abs, links }] links being false for a file that is only counted (the
// logbook is history and is never rewritten).
function referencingFiles(dir, config, own) {
  const seen = new Set([own]);
  const out = [];
  const add = (abs, links) => {
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push({ abs, links });
  };
  for (const c of [...cs.listActive(dir), ...cs.listArchived(dir)]) add(c.file, true);
  const groups = gs.readGroups(dir);
  if (groups) for (const g of groups.list) add(path.resolve(dir, g.file), true);
  for (const key of KEYS) {
    const value = config.paths[key];
    if (!value) continue;
    for (const f of iter.readFolders(dir, value)) {
      for (const abs of listFiles(f.abs)) if (/\.(md|txt)$/.test(abs)) add(abs, key !== 'logbook');
    }
  }
  add(path.join(dir, 'notifications.md'), false);
  return out.filter((f) => fs.existsSync(f.abs)).sort((a, b) => (a.abs < b.abs ? -1 : 1));
}

const mentionsOf = (text, id, title) => (title === '' ? 0 : text.split(`#${id} ${title}`).length - 1);

// What a rename of card `id` to `title` would do. Nothing is written. Refusals that depend on the board's
// state are in `errors` (apply refuses when there are any); a card that is not there, or a title that is
// not one, throws.
function plan(dir, id, title, options = {}) {
  const key = ids.idKey(id);
  const file = key === null ? null : cs.findCardFile(dir, key);
  if (!file) throw new StatusError(`no card #${id}`, 404);
  if (typeof title !== 'string' || title.replace(/\r?\n/g, ' ').trim() === '') throw new StatusError('A rename needs a title.', 400);
  const newTitle = title.replace(/\r?\n/g, ' ').trim();
  const config = cfg.readConfig(dir);
  const raw = read(file);
  const card = cs.readCardFile(file, cs.isArchivedFile(dir, file));
  const board = config.name || cs.projectName(dir);
  const errors = [];
  const warnings = [];

  const slug = cs.capSlug(cs.slugify(newTitle));
  const prefix = ids.formatId(key, config.idDigits);
  const wide = ids.parseId(key).number >= 10 ** config.idDigits;
  const stem = wide ? slug || `card-${key}` : slug ? `${prefix}.${slug}` : prefix;
  const folder = path.dirname(file);
  let target = path.join(folder, `${stem}.card.md`);
  for (let n = 2; fs.existsSync(target) && target !== file; n++) target = path.join(folder, `${stem}-${n}.card.md`);
  const newBase = baseOf(target);

  const planned = new Map();
  const folders = [];
  for (const f of cardFolders(dir, key, config)) {
    if (path.basename(f.abs) === newBase) { planned.set(f.abs, { files: listFiles(f.abs).length, names: new Set(childNames(f.abs)) }); continue; }
    const to = path.join(path.dirname(f.abs), newBase);
    if (!planned.has(to)) planned.set(to, fs.existsSync(to) ? { files: listFiles(to).length, names: new Set(childNames(to)) } : { files: 0, names: new Set() });
    const into = planned.get(to);
    if (fs.existsSync(to) && !isDir(to)) errors.push(`${rel(dir, to)} is a file, not a folder`);
    const merge = fs.existsSync(to) || into.moved === true;
    const children = childNames(f.abs);
    for (const c of children) {
      if (into.names.has(c)) errors.push(`${rel(dir, f.abs)}/${c} and ${rel(dir, to)}/${c} are both there; a merge would overwrite one`);
      into.names.add(c);
    }
    const files = listFiles(f.abs).length;
    into.files += files;
    into.moved = true;
    folders.push({ kinds: f.kinds, from: rel(dir, f.abs), to: rel(dir, to), merge, children, files, expect: into.files });
  }

  const oldName = path.basename(file);
  const newName = path.basename(target);
  const moves = folders.map((m) => ({ from: m.from, to: m.to }));
  const ownBody = card._rawBody;
  const cut = ownBody.search(NARRATIVE);
  const head = cut === -1 ? ownBody : ownBody.slice(0, cut);
  const ownLinks = mapLinks(head, (t) => retargetFolder(dir, t, moves)).count;

  const links = [];
  let staleTitles = mentionsOf(raw, key, card.title);
  const fixLinks = options.fixLinks === true;
  for (const f of referencingFiles(dir, config, file)) {
    const text = read(f.abs);
    if (newTitle !== card.title) staleTitles += mentionsOf(text, key, card.title);
    if (!f.links) continue;
    const count = mapLinks(text, (t) => retargetFile(t, oldName, newName)).count;
    if (count > 0 && oldName !== newName) links.push({ file: rel(dir, f.abs), count, fixed: fixLinks });
  }
  if (newTitle === card.title) staleTitles = 0;

  if (card.status === 'done') warnings.push(`the card is done; a done card keeps its title as a rule, and this renames it anyway`);
  if (card.archived) warnings.push('the card is archived; it is renamed where it is');
  const unfixed = links.filter((l) => !l.fixed);
  if (unfixed.length) warnings.push(`${unfixed.reduce((n, l) => n + l.count, 0)} link(s) to the old file name in ${unfixed.length} file(s) are left as written; ask for fixLinks to rewrite them`);
  if (staleTitles > 0) warnings.push(`${staleTitles} mention(s) of the old title in notes and cards are history and stay as written`);

  const groupsHolding = gs.groupsHolding(dir, key).map((g) => g.group.id);
  const changed = newTitle !== card.title || oldName !== newName || folders.length > 0;
  if (!changed) errors.push('nothing to rename: the title, the file name and the folders are already as asked');

  return {
    id: key, board, oldTitle: card.title, newTitle, version: versionOf(raw), fixLinks,
    file: { from: rel(dir, file), to: rel(dir, target) },
    folders, ownLinks, links, staleTitles, groups: groupsHolding, warnings, errors, changed,
  };
}

// The new card text: the H1 as asked, the links of its own body into moved folders followed, `updated`
// stamped, and one narrative bullet saying what was done.
function buildCard(dir, p) {
  const file = path.resolve(dir, p.file.from);
  const card = cs.readCardFile(file, cs.isArchivedFile(dir, file));
  const order = card._order.slice();
  const values = { ...card._values };
  if (!('updated' in values)) order.push('updated');
  values.updated = ` ${cs.nowLocalISO()}`;
  const lines = card._rawBody.split('\n');
  const h1 = lines.findIndex((l) => /^#\s+/.test(l));
  let body;
  if (h1 === -1) body = cs.joinTitleBody(p.newTitle, card._rawBody.replace(/^\n+/, ''));
  else { lines[h1] = `# ${p.newTitle}`; body = lines.join('\n'); }
  const moves = p.folders.map((m) => ({ from: m.from, to: m.to }));
  const cut = body.search(NARRATIVE);
  const head = cut === -1 ? body : body.slice(0, cut);
  body = mapLinks(head, (t) => retargetFolder(dir, t, moves)).text + (cut === -1 ? '' : body.slice(cut));
  const bullet = `- **Renamed the card.** Title "${p.oldTitle}" -> "${p.newTitle}"; file ${path.basename(p.file.from)} -> ${path.basename(p.file.to)}; note folders moved to match.`;
  const at = body.search(NARRATIVE);
  if (at === -1) {
    body = `${body.replace(/\s+$/, '')}\n\n## Narrative\n\n${bullet}\n`;
  } else {
    const after = body.slice(at).search(/\n## (?!Narrative)/);
    const end = after === -1 ? body.length : at + after;
    body = `${body.slice(0, end).replace(/\s+$/, '')}\n${bullet}\n${after === -1 ? '' : `\n${body.slice(end).replace(/^\n+/, '')}`}`;
  }
  return cs.serializeCard({ order, values }, body);
}

// Every check on the finished board, as { ok, checks: [{ name, ok, detail }] }. `expect` may hold
// title, file { from, to }, folders and groups (a plan has them all); with none of them the checks that
// need no expectation run: one card carries the id, and no folder of the id has another name than the
// card (`strays: false` leaves that one out, for a board that keeps folders of its own under other names).
function verify(dir, id, expect = {}) {
  const key = ids.idKey(id);
  const checks = [];
  const check = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });
  const carrying = [...cs.listActive(dir), ...cs.listArchived(dir)].filter((c) => c.id === key);
  check('exactly one card file carries the id', carrying.length === 1, carrying.map((c) => rel(dir, c.file)).join(', '));
  const one = carrying.length === 1 ? carrying[0] : null;
  if (expect.file) {
    const from = path.resolve(dir, expect.file.from);
    const to = path.resolve(dir, expect.file.to);
    check('the old card file is gone', from === to || !fs.existsSync(from), expect.file.from);
    check('the new card file is there', fs.existsSync(to) && !!one && one.file === to, expect.file.to);
  }
  if (expect.title !== undefined) check('the H1 is the new title', !!one && one.title === expect.title, one ? one.title : '');
  for (const m of expect.folders || []) {
    const from = path.resolve(dir, m.from);
    const gone = !fs.existsSync(from) || (m.merge && isDir(from) && childNames(from).length === 0 && typeof fs.rmdirSync !== 'function');
    check(`old folder ${m.from} is gone`, gone);
    check(`new folder ${m.to} is there`, isDir(path.resolve(dir, m.to)));
  }
  const last = new Map();
  for (const m of expect.folders || []) last.set(m.to, m.expect);
  for (const [to, files] of last) {
    const n = listFiles(path.resolve(dir, to)).length;
    check(`folder ${to} holds ${files} file(s)`, n === files, `${n} found`);
  }
  if (one && expect.strays !== false) {
    const base = baseOf(one.file);
    const odd = cardFolders(dir, key).filter((f) => path.basename(f.abs) !== base).map((f) => rel(dir, f.abs));
    check('no folder of the id has another name than the card', odd.length === 0, odd.join(', '));
  }
  for (const g of expect.groups || []) {
    check(`group ${g} still lists the id`, gs.groupsHolding(dir, key).some((f) => f.group.id === g));
  }
  return { ok: checks.every((c) => c.ok), checks };
}

function moveFolder(dir, m) {
  const from = path.resolve(dir, m.from);
  const to = path.resolve(dir, m.to);
  if (!fs.existsSync(from)) return;
  if (!fs.existsSync(to)) { replaceFile(from, to); return; }
  for (const child of childNames(from)) {
    const dest = path.join(to, child);
    if (fs.existsSync(dest)) throw new StatusError(`${m.to}/${child} is already there; the merge of ${m.from} stops`, 409);
    replaceFile(path.join(from, child), dest);
  }
  removeEmptyDir(from);
}

function undoFolder(dir, m) {
  const from = path.resolve(dir, m.from);
  const to = path.resolve(dir, m.to);
  if (!m.merge) {
    if (fs.existsSync(to) && !fs.existsSync(from)) replaceFile(to, from);
    return;
  }
  fs.mkdirSync(from, { recursive: true });
  for (const child of m.children) {
    const there = path.join(to, child);
    if (fs.existsSync(there) && !fs.existsSync(path.join(from, child))) replaceFile(there, path.join(from, child));
  }
}

function fixLinkFiles(dir, j, fromName, toName) {
  for (const l of j.plan.links) {
    if (!l.fixed) continue;
    const abs = path.resolve(dir, l.file);
    if (!fs.existsSync(abs)) continue;
    const { text, count } = mapLinks(read(abs), (t) => retargetFile(t, fromName, toName));
    if (count > 0) writeText(abs, text);
  }
}

function writeJournal(dir, j) {
  writeText(journalFile(dir, j.plan.id), `${JSON.stringify(j, null, 2)}\n`);
}

function readJournal(dir, id) {
  const key = ids.idKey(id);
  const file = key === null ? null : journalFile(dir, key);
  if (!file || !fs.existsSync(file)) throw new StatusError(`no unfinished rename of #${id}`, 404);
  return JSON.parse(read(file));
}

const removeJournal = (dir, id) => { try { fs.unlinkSync(journalFile(dir, id)); } catch (_) { /* gone already */ } };

// The steps of a rename, each reading the disk first, so running them again after a crash finishes what
// was left. `step(name)` is told after each one.
function run(dir, j, step) {
  const from = path.resolve(dir, j.plan.file.from);
  const to = path.resolve(dir, j.plan.file.to);
  const there = fs.existsSync(to) ? read(to) : null;
  if (there !== j.newCard) {
    if (there !== null && !(to === from && there === j.oldCard)) throw new StatusError(`${j.plan.file.to} exists and is not this card; the rename stops`, 409);
    writeText(to, j.newCard);
  }
  if (from !== to && fs.existsSync(from)) fs.unlinkSync(from);
  step('card');
  fixLinkFiles(dir, j, path.basename(j.plan.file.from), path.basename(j.plan.file.to));
  step('links');
  j.plan.folders.forEach((m, i) => { moveFolder(dir, m); step(`folder:${i}`); });
}

const mention = (p, title) => `\`${p.board}#${p.id} ${title}\``;

function describe(p, check, verb) {
  const file = p.file.from === p.file.to ? `file ${path.basename(p.file.to)} unchanged` : `file ${path.basename(p.file.from)} -> ${path.basename(p.file.to)}`;
  const moved = p.folders.length
    ? `folders ${p.folders.map((m) => `${m.from} -> ${m.to}${m.merge ? ' (merged)' : ''} (${m.files} file(s))`).join(', ')}`
    : 'no note folders to move';
  const failed = check.checks.filter((c) => !c.ok).map((c) => c.name);
  const verified = check.ok ? `verified: ${check.checks.length} checks passed` : `verify FAILED: ${failed.join('; ')}`;
  const unfixed = p.links.filter((l) => !l.fixed);
  const stale = `stale references left as written: ${unfixed.reduce((n, l) => n + l.count, 0)} link(s) to the old file name${unfixed.length ? ` in ${unfixed.map((l) => l.file).join(', ')}` : ''}, ${p.staleTitles} mention(s) of the old title in history`;
  const fixed = p.links.filter((l) => l.fixed);
  const fixes = fixed.length ? `; fixed ${fixed.reduce((n, l) => n + l.count, 0)} link(s) in ${fixed.map((l) => l.file).join(', ')}` : '';
  return `${mention(p, p.newTitle)} ${verb} ${mention(p, p.oldTitle)}; more: ${file}; ${moved}${fixes}; ${verified}; ${stale}`;
}

function notify(dir, p, check, from, verb = 'renamed from') {
  const stale = p.links.some((l) => !l.fixed);
  return ns.appendNotification(dir, { from, level: check.ok && !stale ? 'info' : 'warning', message: describe(p, check, verb) });
}

function finish(dir, j, from, verb) {
  const p = j.plan;
  const check = verify(dir, p.id, { title: p.newTitle, file: p.file, folders: p.folders, groups: p.groups });
  const note = notify(dir, p, check, from, verb);
  if (check.ok) removeJournal(dir, p.id);
  return { ok: check.ok, plan: p, verify: check, notification: { id: note.id, level: note.level } };
}

function stopped(dir, j, from, error) {
  try {
    ns.appendNotification(dir, {
      from, level: 'warning',
      message: `${mention(j.plan, j.plan.newTitle)} rename from ${mention(j.plan, j.plan.oldTitle)} stopped partway: ${error.message}; more: the journal ${rel(dir, journalFile(dir, j.plan.id))} is kept; resume it or undo it`,
    });
  } catch (_) { /* the original error is the one to report */ }
}

// Renames the card. options: fixLinks (rewrite links to the old file name elsewhere), version (the
// `version` of the plan the caller saw: a card changed since is a 409), from (the notification's `from`),
// onStep (called with the name of each step done, for a test to stop the run).
function apply(dir, id, title, options = {}) {
  const p = plan(dir, id, title, options);
  if (options.version !== undefined && options.version !== p.version) throw new StatusError(`card #${p.id} changed since the plan was made; plan again`, 409);
  if (p.errors.length) throw new StatusError(`the rename of #${p.id} is refused: ${p.errors.join('; ')}`, 409);
  if (fs.existsSync(journalFile(dir, p.id))) throw new StatusError(`a rename of #${p.id} is unfinished (${rel(dir, journalFile(dir, p.id))}); resume it or undo it`, 409);
  const j = { version: 1, startedAt: cs.nowLocalISO(), by: options.from || HANDLE, plan: p, oldCard: read(path.resolve(dir, p.file.from)), newCard: buildCard(dir, p) };
  writeJournal(dir, j);
  const step = options.onStep || (() => {});
  try {
    step('journal');
    run(dir, j, step);
  } catch (e) {
    stopped(dir, j, j.by, e);
    throw e;
  }
  return finish(dir, j, j.by, 'renamed from');
}

// Finishes the rename the journal names.
function resume(dir, id, options = {}) {
  const j = readJournal(dir, id);
  try {
    run(dir, j, options.onStep || (() => {}));
  } catch (e) {
    stopped(dir, j, options.from || j.by, e);
    throw e;
  }
  return finish(dir, j, options.from || j.by, 'renamed (resumed) from');
}

// Takes the rename the journal names back: the folders to where they were, the links as they were, the
// old card file with its old text; the new file goes.
function undo(dir, id, options = {}) {
  const j = readJournal(dir, id);
  const p = j.plan;
  const from = options.from || j.by;
  [...p.folders].reverse().forEach((m) => undoFolder(dir, m));
  fixLinkFiles(dir, j, path.basename(p.file.to), path.basename(p.file.from));
  const oldFile = path.resolve(dir, p.file.from);
  const newFile = path.resolve(dir, p.file.to);
  if (!fs.existsSync(oldFile) || read(oldFile) !== j.oldCard) writeText(oldFile, j.oldCard);
  if (oldFile !== newFile && fs.existsSync(newFile)) fs.unlinkSync(newFile);
  const check = verify(dir, p.id, { title: p.oldTitle, file: { from: p.file.to, to: p.file.from }, groups: p.groups, strays: false });
  const mentions = `${mention(p, p.oldTitle)} restored; the rename to ${mention(p, p.newTitle)} was undone`;
  const note = ns.appendNotification(dir, {
    from, level: check.ok ? 'info' : 'warning',
    message: `${mentions}; more: file ${path.basename(p.file.to)} -> ${path.basename(p.file.from)}; ${p.folders.length ? `folders ${p.folders.map((m) => `${m.to} -> ${m.from}`).join(', ')}` : 'no note folders had moved'}; ${check.ok ? `verified: ${check.checks.length} checks passed` : `verify FAILED: ${check.checks.filter((c) => !c.ok).map((c) => c.name).join('; ')}`}`,
  });
  if (check.ok) removeJournal(dir, p.id);
  return { ok: check.ok, plan: p, verify: check, notification: { id: note.id, level: note.level } };
}

module.exports = { plan, apply, resume, undo, verify, journalFile };
