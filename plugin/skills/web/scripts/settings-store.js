'use strict';
// The config the gear's This board pages show and write (docs/adr/0017). Reading answers each
// feature's switch and folder, whether the folder is one the page may change, the id width, and
// the prefixes and counters as read-only tables, plus what the Types page needs: the types, the
// hierarchy, whether types are on, how many cards carry each type word, a version of the file and
// the absolute path each page shows with its copy button. Writing replaces, inserts or removes ONE
// top-level line of config.yaml through config-store's writeConfigLine, or rewrites ONE whole
// block (`types:`, `hierarchy:`, `prefixes:`) through writeConfigBlock (docs/adr/0018), so every
// other byte stays (the human's comments, unknown keys, the file's line ending). A write may send
// the `version` it read: when the file has changed since, it is refused (409) and nothing is written.
//
// A folder the server reads and writes may sit outside the board, but only a hand edit of
// config.yaml puts it there: the web accepts a folder inside the board only, saved relative to it,
// and a folder already outside it is locked (read for display, refused for every change). Request
// text never builds a path to a file: it is only ever written as the text of a config line, and
// the stores build every file name themselves from a day and an id.
//
// Changing a folder changes the line and nothing else: the files stay where they were.
const fs = require('fs');
const path = require('path');
const cfg = require('./config-store');
const cs = require('./card-store');
const yaml = require('./yaml-list');
const { StatusError, posix, versionOf } = require('./store-common');
const iter = require('./iteration-folders');
const { searchQueryProblem } = require('../web/search');
const { localToday } = require('../web/days');

// The features that take a folder. Adding one is a line here, its reader in config-store and its
// place in config-store's KEY_ORDER, which also says where a line goes when the file lacks its key.
const FOLDER_KEYS = {
  logbook: { label: 'logbook' },
  scratchpad: { label: 'scratchpad' },
  todos: { label: 'todos' },
  groups: { label: 'groups' },
};

const TIME_KEYS = ['timeTracking', 'timeBy', 'timeMarks', 'timeFill', 'timeFillMode', 'workTime'];

const WRITABLE = ['iterations', 'typesOn', 'noteDuration', ...TIME_KEYS, 'idDigits', 'snapshotQuery', 'snapshotArchive', ...Object.keys(FOLDER_KEYS)];

const MAX_ID_DIGITS = 15;

const NO_REPO_REASON = 'This path needs a git root (<repo>) and none was found at or above the board. Set up a git repository there, or change the path by hand in config.yaml.';
const LOCKED_REASON = 'This folder is outside the board. It was set by hand in config.yaml, and only a hand edit changes it.';

// A folder in config.yaml as the path from the board to it, or null when it leaves the board. The
// board itself is '' (a folder that is not inside it).
function relativeToBoard(dir, value) {
  const text = String(value).trim().replace(/\\/g, '/');
  if (text === '') return null;
  const rel = path.relative(path.resolve(dir), path.resolve(dir, text));
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) ? null : posix(rel);
}

// The same path when the folder is strictly inside the board, else null.
function insideBoard(dir, value) {
  const rel = relativeToBoard(dir, value);
  return rel === '' ? null : rel;
}

// The folder a request may write: inside the board, one plain name per segment, and none that would
// need quoting in the file. Returns the text to write, relative to the board.
function checkFolder(dir, value, what) {
  if (typeof value !== 'string') throw new StatusError(`The ${what} folder is text.`, 400);
  if (/[\u0000-\u001f]/.test(value)) throw new StatusError('A folder is one line of plain text.', 400);
  const rel = insideBoard(dir, value);
  if (rel === null) throw new StatusError('A folder from the page sits inside the board: write a path under it, like .logbook. A folder outside is set by hand in config.yaml.', 400);
  const parts = rel.split('/');
  if (parts[0] === iter.PLACEHOLDER) {
    throw new StatusError('A folder cannot start with <iteration>: the board folder would be scanned for iteration folders and written beside the cards. Put a folder name before it, like sprints/<iteration>.', 400);
  }
  for (const part of parts) {
    if (part === iter.PLACEHOLDER) continue;
    if (/^<[^<>]*>$/.test(part)) {
      throw new StatusError(`${part} is a word the gear does not write: it is a hand edit in config.yaml.`, 400);
    }
    if (!/^[\p{L}\p{N}_.][\p{L}\p{N}_ .()+,@-]*$/u.test(part) || /[. ]$/.test(part)) {
      throw new StatusError(`${part} is not a plain folder name: use letters, digits, spaces and _ . - ( ) + , @.`, 400);
    }
  }
  return rel;
}

function folderState(dir, config, key) {
  const value = config[key];
  const on = value !== '';
  const outside = on && relativeToBoard(dir, value) === null;
  const noRepo = on && key in config.paths && config.paths[key] === '';
  if (noRepo) return { on, folder: value, locked: true, reason: NO_REPO_REASON };
  return { on, folder: value, locked: outside, reason: outside ? LOCKED_REASON : '' };
}

// One `prefixes:` entry as the page shows it: a card type, or a folder under the groups folder ('' = the root).
function prefixRows(config) {
  return Object.entries(config.prefixes).map(([prefix, target]) => {
    const folder = cfg.groupFolderOf(config, target);
    return folder === null ? { prefix, kind: 'type', target } : { prefix, kind: 'folder', target, folder };
  });
}

// A version of config.yaml for the conflict check: a hash of the file without the two lines the
// board keeps itself (the id counters move with every card made), so a card made while a page is
// open does not make its save a conflict.
function configVersion(dir) {
  const text = rawKeys(dir).split(/\r?\n/).filter((l) => !/^(?:nextId|counters):/.test(l)).join('\n');
  return versionOf(text);
}

// How many cards, on the board and archived, carry each `type:` word, as written.
function typeUse(dir, cards) {
  const use = new Map();
  for (const card of cards || [...cs.listActive(dir), ...cs.listArchived(dir)]) {
    if (card.unparseable || !card.type) continue;
    use.set(card.type, (use.get(card.type) || 0) + 1);
  }
  return Object.fromEntries(use);
}

// The folder of a feature as an absolute path, whether or not it exists yet; null when it is off.
// The variables and <repo> are filled in (docs/adr/0023); `groups:` has none.
const filledPath = (config, key) => (key in config.paths ? config.paths[key] : config[key]);

function folderPath(dir, config, key) {
  const value = filledPath(config, key);
  return value === '' ? null : path.resolve(dir, value);
}

// The folder a new write would go to today when the feature's path holds `<iteration>` (docs/adr/0019):
// the iteration whose dates hold today, else the path with the segment dropped; null for a path
// without the placeholder. A path with `<card>` keeps it in the text: a card's own folder is named by
// the card, and a card that is a member of an iteration writes to that iteration's folder.
function folderToday(dir, config, key) {
  const value = filledPath(config, key);
  if (value === '' || !iter.hasPlaceholder(value)) return null;
  const segs = iter.segmentsOf(value);
  const at = segs.indexOf(iter.CARD);
  if (at < 0) return iter.folderOfDay(dir, value, localToday()).abs;
  const head = segs.slice(0, at).join('/');
  const base = head === '' ? path.resolve(dir) : iter.folderOfDay(dir, head, localToday()).abs;
  return [base, ...segs.slice(at)].join(path.sep);
}

// The Time view's lines with the defaults filled in. The view is on only with its line and a logbook to
// count notes from: `on` is false while the logbook is off, whatever the line says.
const timeOn = (config) => config.timeTracking && config.paths.logbook !== '';

function timeSettings(config) {
  return {
    on: timeOn(config),
    by: config.timeBy,
    marks: [...config.timeMarks],
    fill: config.timeFill,
    mode: config.timeFillMode,
    workTime: config.workTime,
  };
}

// `cards` is the board's cards, active and archived, when the caller has read them already.
function readSettings(dir, cards) {
  const config = cfg.readConfig(dir);
  return {
    logbook: folderState(dir, config, 'logbook'),
    scratchpad: folderState(dir, config, 'scratchpad'),
    todos: folderState(dir, config, 'todos'),
    groups: folderState(dir, config, 'groups'),
    idDigits: config.idDigits,
    nextId: config.nextId,
    prefixes: prefixRows(config),
    prefixClashes: config.prefixClashes.map((c) => ({ ...c })),
    counters: { ...config.counters },
    typesOn: config.typesOn,
    noteDuration: config.noteDuration,
    time: timeSettings(config),
    snapshotQuery: config.snapshotQuery,
    snapshotArchive: config.snapshotArchive,
    types: config.types.map((t) => ({ ...t })),
    hierarchy: [...config.hierarchy],
    typeUse: typeUse(dir, cards),
    version: configVersion(dir),
    paths: {
      config: path.resolve(dir, 'config.yaml'),
      logbook: folderPath(dir, config, 'logbook'),
      logbookNow: folderToday(dir, config, 'logbook'),
      scratchpad: folderPath(dir, config, 'scratchpad'),
      scratchpadNow: folderToday(dir, config, 'scratchpad'),
      todos: folderPath(dir, config, 'todos'),
      todosNow: folderToday(dir, config, 'todos'),
      groups: folderPath(dir, config, 'groups'),
    },
  };
}

function rawKeys(dir) {
  const file = path.join(dir, 'config.yaml');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function writeLine(dir, key, value) {
  cfg.writeConfigLine(dir, key, value, value === null ? null : cfg.keyBefore(rawKeys(dir), key));
}

// --- the three blocks (docs/adr/0018) --------------------------------------------------------

const CONTROL = /[\x00-\x1f\x7f]/;

// A name as it is written in a list entry: bare unless that would not read back as typed (the kanban
// skill's rule for a `type:` word), and a bare entry that opens `word:` would read as a field.
const needsQuotes = (name) => cs.typeValue(name) !== name;
const entryName = (name) => (needsQuotes(name) || /^\w+:/.test(name) ? yaml.quote(name) : name);

// A value from the file is kept as written (docs/adr/0004): a color is any text (a hex, a name), an
// icon any word, and two names that differ only in capitals both stay. Only what would corrupt the
// file is refused: an empty name, and any text that is not one line.
function checkName(value, what) {
  if (typeof value !== 'string') throw new StatusError(`A ${what} is a name.`, 400);
  const name = value.trim();
  if (name === '') throw new StatusError(`A ${what} needs a name.`, 400);
  if (CONTROL.test(name)) throw new StatusError(`A ${what} name is one line of plain text.`, 400);
  return name;
}

function checkText(value, what, name) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new StatusError(`The ${what} of ${name} is text.`, 400);
  if (CONTROL.test(value)) throw new StatusError(`The ${what} of ${name} is one line of plain text.`, 400);
  return value.trim();
}

// The lines of a `types:` block from the page's list: each entry a name, or { name, color?, icon? }.
// An entry with neither a color nor an icon is written bare, as the starter writes `- bug`.
function typesBlock(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new StatusError('The types are a list of names, each with an optional color and icon.', 400);
  const types = value.map((item) => {
    const entry = typeof item === 'string' ? { name: item } : item;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new StatusError('A card type is a name, or a name with a color and an icon.', 400);
    const name = checkName(entry.name, 'card type');
    return { name, color: checkText(entry.color, 'color', name), icon: checkText(entry.icon, 'icon', name) };
  });
  if (types.length === 0) return null;
  const lines = ['types:'];
  for (const { name, color, icon } of types) {
    if (color === '' && icon === '') {
      lines.push(`  - ${entryName(name)}`);
      continue;
    }
    lines.push(`  - name: ${needsQuotes(name) ? yaml.quote(name) : name}`);
    if (color !== '') lines.push(`    color: ${yaml.quote(color)}`);
    if (icon !== '') lines.push(`    icon: ${/^[\w-]+$/.test(icon) ? icon : yaml.quote(icon)}`);
  }
  return lines;
}

// The `hierarchy:` line from a list of type names: inline like the starter, or a block when a name
// will not sit in a flow list.
function hierarchyBlock(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new StatusError('The hierarchy is a list of card type names, top first.', 400);
  const names = value.map((name) => checkName(name, 'hierarchy entry'));
  if (names.length === 0) return null;
  if (names.every((n) => !needsQuotes(n) && !/[,[\]]/.test(n))) return [`hierarchy: [${names.join(', ')}]`];
  return ['hierarchy:', ...names.map((n) => `  - ${needsQuotes(n) ? yaml.quote(n) : n}`)];
}

// The `prefixes:` block from a map of prefix to target, or a list of { prefix, target } in order. A
// target is a card type or a folder under the groups folder.
function prefixesBlock(dir, value) {
  if (value === undefined || value === null) return null;
  const rows = Array.isArray(value)
    ? value.map((row) => (row && typeof row === 'object' && !Array.isArray(row) ? [row.prefix, row.target] : [undefined, undefined]))
    : value && typeof value === 'object' ? Object.entries(value) : null;
  if (rows === null) throw new StatusError('The prefixes are a map from each prefix to a card type or a groups folder.', 400);
  const config = cfg.readConfig(dir);
  const seen = new Set();
  const lines = ['prefixes:'];
  for (const [prefix, raw] of rows) {
    if (typeof prefix !== 'string' || !cfg.isPrefix(prefix)) throw new StatusError(`${JSON.stringify(prefix)} is not a prefix: it is _ and capital letters only, like G or _W.`, 400);
    if (seen.has(prefix)) throw new StatusError(`The prefix ${prefix} is declared twice: a prefix names one card type or one groups folder.`, 400);
    seen.add(prefix);
    if (typeof raw !== 'string' || raw.trim() === '') throw new StatusError(`The prefix ${prefix} needs a card type or a groups folder.`, 400);
    const target = raw.trim();
    if (CONTROL.test(target)) throw new StatusError(`The target of ${prefix} is one line of plain text.`, 400);
    const folder = cfg.groupFolderOf(config, target);
    if (folder !== null && (path.isAbsolute(folder) || /^[A-Za-z]:/.test(folder) || folder.split('/').includes('..'))) {
      throw new StatusError(`The groups folder of ${prefix} sits inside the groups folder: ${target} does not.`, 400);
    }
    lines.push(`  ${prefix}: ${needsQuotes(target) ? yaml.quote(target) : target}`);
  }
  return lines.length === 1 ? null : lines;
}

function writeBlock(dir, name, value) {
  if (!cfg.BLOCK_KEYS.includes(name)) throw new StatusError(`The gear does not write the block ${JSON.stringify(name)}.`, 400);
  const lines = name === 'types' ? typesBlock(value)
    : name === 'hierarchy' ? hierarchyBlock(value)
      : prefixesBlock(dir, value);
  cfg.writeConfigBlock(dir, name, lines);
}

// The one-line value of a handle in the time lines: trimmed, and it has to read as a handle.
function checkHandle(value, what) {
  const handle = typeof value === 'string' ? value.trim() : null;
  if (handle === null || !cfg.isHandle(handle)) throw new StatusError(`${what} is a handle: @ and a name, like @human.`, 400);
  return handle;
}

// One of the six time lines. A default removes its line, so the file says only what differs.
function writeTimeLine(dir, key, value, before) {
  const flag = (name) => {
    if (value !== true && value !== false && value !== null) throw new StatusError(`${name} is on or off.`, 400);
    return value === true;
  };
  if (key === 'timeTracking') {
    const on = flag('Time tracking');
    if (on && !before.logbook.on) throw new StatusError('Turn the logbook on first: the Time view counts the logbook\'s notes.', 409);
    writeLine(dir, key, on ? 'true' : null);
  } else if (key === 'workTime') {
    writeLine(dir, key, flag('Work time') ? 'true' : null);
  } else if (key === 'timeBy') {
    const typed = typeof value === 'string' ? value.trim() : value;
    if (typed === null || typed === '') writeLine(dir, key, null);
    else writeLine(dir, key, yaml.quote(checkHandle(typed, 'The handle whose notes count')));
  } else if (key === 'timeMarks') {
    if (value === null || (Array.isArray(value) && value.length === 0)) {
      writeLine(dir, key, null);
    } else {
      if (!Array.isArray(value)) throw new StatusError('The handles that only mark the card are a list.', 400);
      const handles = [...new Set(value.map((h) => checkHandle(h, 'A handle that only marks the card')))];
      writeLine(dir, key, `[${handles.map(yaml.quote).join(', ')}]`);
    }
  } else {
    const words = key === 'timeFill' ? ['never', ...cfg.TIME_FILLS] : ['after', ...cfg.TIME_FILL_MODES];
    if (value !== null && !words.includes(value)) throw new StatusError(`${key} is ${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}.`, 400);
    writeLine(dir, key, value === null || value === words[0] ? null : value);
  }
}

// A save that read the file at `version` and finds it changed since is refused, whatever it writes.
function checkVersion(dir, version) {
  if (version === undefined) return;
  if (typeof version !== 'string') throw new StatusError('The version is the text the settings answered.', 400);
  if (version !== configVersion(dir)) throw new StatusError('config.yaml changed on disk after this page read it, so nothing was saved. The page reads it again.', 409);
}

// A query as the line holds it: bare unless the reader would not give the same text back (a ` #` starts
// a comment; a leading quote, `#` or other YAML indicator would not read as text).
const queryLine = (query) => (yaml.scalar(query) === query && !/^["'#\[{&*!%>|@`?-]/.test(query) ? query : yaml.quote(query));

// One change from the page: { key, value } for a line, { block, value } for a whole block (types,
// hierarchy or prefixes: a list, or a map for prefixes; empty or absent removes it), each with the
// `version` the page read. A folder key takes a path (on, or a new folder) or null (off); iterations
// true or false; typesOn true (removes the line) or false; snapshotArchive true (false removes the line);
// noteDuration a duration (empty removes the line);
// timeTracking true (false removes the line, true needs the logbook on), timeBy a handle, timeMarks a list of
// handles, timeFill never, open or all, timeFillMode after, before or both, workTime true (false removes
// the line); a time line that is none of these or is its default is removed (the default) or refused (400);
// snapshotQuery search words (empty removes the line); idDigits a whole number. Returns the
// settings after the write.
function writeSetting(dir, body) {
  const { key, block, value, version } = body && typeof body === 'object' ? body : {};
  checkVersion(dir, version);
  if (block !== undefined) {
    if (key !== undefined) throw new StatusError('A save is one line or one block, not both.', 400);
    writeBlock(dir, block, value);
    return readSettings(dir);
  }
  if (typeof key !== 'string' || !WRITABLE.includes(key)) throw new StatusError(`The gear does not write ${JSON.stringify(key)}.`, 400);
  const before = readSettings(dir);
  if (FOLDER_KEYS[key]) {
    if (before[key].locked) throw new StatusError(`${before[key].reason} (${key}: ${before[key].folder})`, 409);
    if (value === null) {
      writeLine(dir, key, null);
    } else {
      writeLine(dir, key, checkFolder(dir, value, FOLDER_KEYS[key].label));
    }
  } else if (key === 'iterations') {
    if (value !== true && value !== false && value !== null) throw new StatusError('Iterations are on or off.', 400);
    if (value === true && !before.groups.on) throw new StatusError('Turn groups on first: iterations are groups.', 409);
    writeLine(dir, 'iterations', value === true ? 'true' : null);
  } else if (key === 'typesOn') {
    if (value !== true && value !== false) throw new StatusError('Types are on or off.', 400);
    writeLine(dir, 'typesOn', value ? null : 'false');
  } else if (key === 'noteDuration') {
    if (value !== null && typeof value !== 'string') throw new StatusError('The default duration is text: a duration like 15m or 1h.', 400);
    const typed = (value || '').trim();
    const written = typed === '' ? '' : cfg.noteDurationValue(typed);
    if (typed !== '' && written === '') throw new StatusError(`${JSON.stringify(typed)} is not a duration; a duration reads like 15m, 1h or 1h30m, from 1 minute to 24h.`, 400);
    writeLine(dir, 'noteDuration', written === '' ? null : written);
  } else if (TIME_KEYS.includes(key)) {
    writeTimeLine(dir, key, value, before);
  } else if (key === 'snapshotArchive') {
    if (value !== true && value !== false) throw new StatusError('The archive is carried or not.', 400);
    writeLine(dir, 'snapshotArchive', value ? 'true' : null);
  } else if (key === 'snapshotQuery') {
    if (value !== null && typeof value !== 'string') throw new StatusError('The query is text: search words.', 400);
    const query = (value || '').trim();
    const problem = searchQueryProblem(query);
    if (problem) throw new StatusError(problem, 400);
    writeLine(dir, 'snapshotQuery', query === '' ? null : queryLine(query));
  } else {
    const n = typeof value === 'string' && /^[0-9]+$/.test(value.trim()) ? Number(value) : value;
    if (!Number.isInteger(n) || n < 1 || n > MAX_ID_DIGITS) throw new StatusError(`idDigits is a whole number from 1 to ${MAX_ID_DIGITS}.`, 400);
    writeLine(dir, 'idDigits', String(n));
  }
  return readSettings(dir);
}

module.exports = { readSettings, writeSetting, timeOn, insideBoard, FOLDER_KEYS };
