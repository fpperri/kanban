'use strict';
// work-time.yaml: the hours a person works, beside config.yaml in the board folder (the Time view's work
// time, docs/adr/0027). They live in a file of their own and not in config.yaml because they grow by a day
// at a time, which a one-line save (docs/adr/0017) cannot hold:
//
//   # The hours you work. The Time view stops filling at these.
//   hours:
//     - from: 2026-12-14                     # the week that starts here, until the next entry's
//       usual: "09:00-12:00, 13:00-17:00"    # at least one range
//       days: [mon, tue, wed, thu, fri]      # the weekdays worked; absent = Monday to Friday
//       fri: "09:00-12:00"                   # a weekday's own hours, beating usual
//   changed:                                 # one line per day a person changed
//     2026-12-17: "09:00-12:00, 13:00-16:00"
//     2026-12-19: none                       # no work time that day
//
// No file, or no `hours:`, is the usual week, 09:00-12:00 and 13:00-17:00 from Monday to Friday (web/work-time.js
// reads the model). The file may be edited by hand, so the reader is tolerant: an entry or a line that does not
// read is left out of the model, never fatal. A write rewrites only what it changes: one entry of `hours:` or one
// line of `changed:`; every other line (the comments, the keys it does not know, the file's line ending, an entry
// or a day that did not read) is written back as it was. tmp-and-rename like the other stores. A write may send
// the `version` it read: when the file has changed since, it is refused (409) and nothing is written.
//
// Minutes are minutes from midnight, weekdays are 0 = Sunday, as web/work-time.js holds them. An entry holds from
// the week (Monday to Sunday) that its `from` is in.
const fs = require('fs');
const path = require('path');
const work = require('../web/work-time');
const { parseDay, validDay } = require('../web/days');
const { scalar, quote } = require('./yaml-list');
const { StatusError, versionOf } = require('./store-common');
const { writeAtomic } = require('./card-store');

const FILE = 'work-time.yaml';
const HEAD = '# The hours you work. The Time view stops filling at these.';
const DAY_MS = 24 * 60 * 60 * 1000;

const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const FULL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
const DEFAULT_DAYS = [1, 2, 3, 4, 5];

const weekdayOfName = (word) => {
  const w = String(word).trim().toLowerCase();
  const i = NAMES.indexOf(w);
  return i === -1 ? FULL.indexOf(w) : i;
};
const weekdayOf = (number) => (((number + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
const weekStartOf = (number) => number - ((weekdayOf(number) + 6) % 7);
const dayText = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);

const workFile = (dir) => path.join(dir, FILE);

// ---------- reading ----------

// The file's text, '' when there is none or it cannot be read: a read never fails.
function readRaw(dir) {
  try { return fs.readFileSync(workFile(dir), 'utf8'); } catch (_) { return ''; }
}

// The file's text for a write: '' only for a file that is not there. A file that is there and cannot be read is
// not overwritten.
function readForWrite(dir) {
  try {
    return fs.readFileSync(workFile(dir), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return '';
    throw new StatusError(`${FILE} cannot be read, so nothing was saved.`, 409);
  }
}

const isEntryStart = (line) => /^(\s*)-(\s|$)/.test(line);

// Where the block under the top-level key at `header` ends: after its last indented line (or list item).
// Blank lines and comments after that belong to what follows.
function blockEnd(lines, header) {
  let end = header + 1;
  for (let i = header + 1; i < lines.length; i++) {
    if (/^[A-Za-z_]\w*\s*:/.test(lines[i])) break;
    if (/^\s+\S/.test(lines[i]) || /^-(\s|$)/.test(lines[i])) end = i + 1;
  }
  return end;
}

// A weekday list as `[mon, tue]` reads; null for anything else.
function readDays(value) {
  const text = String(value).trim();
  if (text[0] !== '[') return null;
  const close = text.indexOf(']');
  const inner = close === -1 ? text.slice(1) : text.slice(1, close);
  const out = [];
  for (const word of inner.split(',').map((item) => scalar(item)).filter((w) => w !== '')) {
    const weekday = weekdayOfName(word);
    if (weekday !== -1 && !out.includes(weekday)) out.push(weekday);
  }
  return MONDAY_FIRST.filter((d) => out.includes(d));
}

const rangesOf = (value) => work.workParse(scalar(value));

// One entry of `hours:` from its lines, the item's dash line first: { from, week, usual, days, own, ok, keys }.
// `ok` is an entry the model holds: a day to start from and at least one range of usual hours. `keys` are the
// lines that carry a key this file writes (from, usual, days, a weekday), by their place in the entry.
function readEntry(span) {
  const fields = {};
  const keys = [];
  span.forEach((text, k) => {
    const m = (k === 0 ? /^\s*-\s*(\w+):[ \t]*(.*)$/ : /^\s+(\w+):[ \t]*(.*)$/).exec(text);
    if (!m) return;
    const name = m[1].toLowerCase();
    if (name === 'from' || name === 'usual' || name === 'days' || NAMES.includes(name)) {
      fields[name] = m[2];
      keys.push(k);
      if (name === 'days' && (m[2].trim() === '' || m[2].trim()[0] === '#')) {
        const items = [];
        for (let j = k + 1; j < span.length; j++) {
          const item = /^\s*-\s+(\S.*)$/.exec(span[j]);
          if (item) { items.push(scalar(item[1])); keys.push(j); } else if (!/^\s*(#.*)?$/.test(span[j])) break;
        }
        fields.days = `[${items.join(', ')}]`;
      }
    }
  });
  const from = 'from' in fields ? parseDay(scalar(fields.from)) : null;
  const usual = 'usual' in fields ? rangesOf(fields.usual) : null;
  const days = 'days' in fields ? readDays(fields.days) : null;
  const own = {};
  NAMES.forEach((name, weekday) => {
    const ranges = name in fields ? rangesOf(fields[name]) : null;
    if (ranges && ranges.length) own[weekday] = ranges;
  });
  const ok = !!from && !!usual && usual.length > 0;
  return {
    from: from ? scalar(fields.from) : '',
    week: from ? weekStartOf(from.number) : null,
    usual: ok ? usual : [],
    days: days === null ? DEFAULT_DAYS.slice() : days,
    own,
    ok,
    keys,
  };
}

// ---------- flow style ----------

// A flow value (`{a: b}`, `[a, b]`, quoted or plain scalars) read from the start of `text`: { value, used }, null when
// it does not close or does not read. Scalars stay text.
function parseFlow(text) {
  let i = 0;
  const blank = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const quotedText = () => {
    const q = text[i];
    let out = '';
    for (i++; i < text.length; i++) {
      if (text[i] === '\\' && q === '"' && i + 1 < text.length) { out += text[i + 1]; i++; continue; }
      if (text[i] === q) { i++; return out; }
      out += text[i];
    }
    throw new Error('open quote');
  };
  const plain = (stops) => {
    const from = i;
    while (i < text.length && !stops.includes(text[i]) && !(text[i] === ':' && /[\s]/.test(text[i + 1] || ' ')) && text[i] !== '\n') i++;
    return text.slice(from, i).trim();
  };
  const value = () => {
    blank();
    if (text[i] === '{') {
      const map = {};
      i++;
      for (;;) {
        blank();
        if (text[i] === '}') { i++; return map; }
        const key = text[i] === '"' || text[i] === "'" ? quotedText() : plain(',}:');
        blank();
        if (text[i] === ':') { i++; map[key] = value(); } else map[key] = '';
        blank();
        if (text[i] === ',') i++;
        else if (text[i] !== '}') throw new Error('map');
      }
    }
    if (text[i] === '[') {
      const list = [];
      i++;
      for (;;) {
        blank();
        if (text[i] === ']') { i++; return list; }
        list.push(value());
        blank();
        if (text[i] === ',') i++;
        else if (text[i] !== ']') throw new Error('list');
      }
    }
    if (text[i] === '"' || text[i] === "'") return quotedText();
    return plain(',}]');
  };
  try {
    const v = value();
    return typeof v === 'object' ? { value: v, used: i } : null;
  } catch (_) {
    return null;
  }
}

const flowScalar = (v) => {
  const text = typeof v === 'string' ? v : String(v);
  return /^(none|[A-Za-z_][\w-]*|\d{4}-\d{2}-\d{2})$/.test(text) ? text : quote(text);
};
function flowText(v) {
  if (Array.isArray(v)) return `[${v.map(flowText).join(', ')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${flowScalar(k)}: ${flowText(x)}`).join(', ')}}`;
  return flowScalar(v);
}

// The block lines a flow `changed:` or `hours:` is rewritten as, so what it held is kept when a save rewrites its block.
function blockOf(key, value) {
  if (key === 'changed') return Object.entries(value).map(([day, v]) => `  ${flowScalar(day)}: ${flowText(v)}`);
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [`  - ${flowText(entry)}`];
    return Object.entries(entry).map(([k, v], n) => `${n === 0 ? '  - ' : '    '}${flowScalar(k)}: ${flowText(v)}`);
  });
}

// Takes the flow-style `hours:` and `changed:` out of the lines, written as blocks: the lines, and the keys whose
// flow value could not be read (a save to those is refused, as the lines cannot be kept).
function openFlow(lines) {
  const bad = {};
  const out = lines.slice();
  for (const key of ['hours', 'changed']) {
    const at = out.findIndex((line) => new RegExp(`^${key}:`).test(line));
    if (at === -1) continue;
    const tail = /^[A-Za-z]+:[ \t]*(.*)$/.exec(out[at])[1].trim();
    if (tail === '' || tail[0] === '#') continue;
    let stop = out.length;
    for (let i = at + 1; i < out.length; i++) if (/^[A-Za-z_]\w*\s*:/.test(out[i])) { stop = i; break; }
    const text = [tail, ...out.slice(at + 1, stop)].join('\n');
    const flow = parseFlow(text);
    const rest = flow ? text.slice(flow.used).split('\n')[0].trim() : '';
    const empty = flow && (Array.isArray(flow.value) ? flow.value.length === 0 : Object.keys(flow.value).length === 0);
    const fits = flow && (rest === '' || rest[0] === '#') && (empty || Array.isArray(flow.value) === (key === 'hours'));
    if (!fits) { bad[key] = true; continue; }
    if (empty) continue;
    const used = text.slice(0, flow.used).split('\n').length - 1;
    out.splice(at, used + 1, `${key}:`, ...blockOf(key, flow.value));
  }
  return { lines: out, bad };
}

// The file as its lines and blocks: the line ending, the lines, and for `hours:` and `changed:` where each
// block sits and what is in it. Reading never throws. A byte order mark is set aside (`bom`) and written back.
function scan(raw) {
  const bom = raw[0] === '\uFEFF';
  const text = bom ? raw.slice(1) : raw;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const opened = openFlow(text === '' ? [] : text.split(/\r?\n/));
  const lines = opened.lines;
  const found = {};
  lines.forEach((line, i) => {
    const m = /^(hours|changed):[ \t]*(.*)$/.exec(line);
    if (m && !found[m[1]]) found[m[1]] = { header: i, tail: m[2].trim(), end: blockEnd(lines, i) };
  });
  const out = { eol, bom, bad: opened.bad, lines, hours: found.hours || null, changed: found.changed || null, entries: [], items: [] };
  if (out.hours && (out.hours.tail === '' || out.hours.tail[0] === '#')) {
    const starts = [];
    for (let i = out.hours.header + 1; i < out.hours.end; i++) if (isEntryStart(lines[i])) starts.push(i);
    const indent = starts.length ? /^(\s*)/.exec(lines[starts[0]])[1].length : 0;
    const own = starts.filter((i) => /^(\s*)/.exec(lines[i])[1].length === indent);
    own.forEach((start, k) => {
      const stop = k + 1 < own.length ? own[k + 1] : out.hours.end;
      out.entries.push({ start, stop, indent, ...readEntry(lines.slice(start, stop)) });
    });
  }
  if (out.changed && (out.changed.tail === '' || out.changed.tail[0] === '#')) {
    for (let i = out.changed.header + 1; i < out.changed.end; i++) {
      const m = /^(\s+)(["']?)(\d{4}-\d{2}-\d{2})\2[ \t]*:[ \t]*(.*)$/.exec(lines[i]);
      if (m && validDay(m[3])) out.items.push({ at: i, day: m[3], indent: m[1], value: m[4], ranges: rangesOf(m[4]) });
    }
  }
  return out;
}

// The model the page reads: the entries that read, oldest first (of two for the same week the later line holds),
// and the days that were changed.
function modelOf(s) {
  const byWeek = new Map();
  for (const e of s.entries) {
    if (!e.ok) continue;
    byWeek.set(e.week, e);
  }
  const hours = [...byWeek.values()].sort((a, b) => a.week - b.week).map((e) => ({
    from: e.from,
    usual: e.usual.map((r) => r.slice()),
    days: e.days.slice(),
    own: Object.fromEntries(Object.entries(e.own).map(([weekday, ranges]) => [weekday, ranges.map((r) => r.slice())])),
  }));
  const changed = {};
  for (const item of s.items) if (item.ranges) changed[item.day] = item.ranges.map((r) => r.slice());
  return { hours, changed };
}

// { hours, changed, version } from the file as it reads now.
function readWorkTime(dir) {
  const raw = readRaw(dir);
  return { ...modelOf(scan(raw)), version: versionOf(raw) };
}

// ---------- writing ----------

const quoted = (ranges) => quote(work.workText(ranges));

const sameRanges = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function sameHours(a, b) {
  const days = (e) => MONDAY_FIRST.filter((d) => e.days.includes(d)).join(',');
  const own = (e) => JSON.stringify(MONDAY_FIRST.filter((d) => e.own[d]).map((d) => [d, e.own[d]]));
  return sameRanges(a.usual, b.usual) && days(a) === days(b) && own(a) === own(b);
}

// A request's ranges as the file keeps them, or a refusal that says what is wrong.
function checkRanges(value, what, needsOne) {
  const problem = work.workProblem(value, needsOne);
  if (problem) throw new StatusError(`${what}: ${problem}`, 400);
  return value.map((r) => r.slice());
}

function checkWeekday(key) {
  const n = typeof key === 'string' && /^[0-6]$/.test(key) ? Number(key) : key;
  if (!Number.isInteger(n) || n < 0 || n > 6) throw new StatusError('A weekday is a number from 0 (Sunday) to 6 (Saturday).', 400);
  return n;
}

// The entry a request describes: { from (the Monday of its week), week, usual, days, own }.
function checkHours(body) {
  const from = typeof body.from === 'string' ? parseDay(body.from) : null;
  if (!from) throw new StatusError('The hours start from a day: from reads YYYY-MM-DD.', 400);
  const usual = checkRanges(body.usual, 'The usual hours', true);
  let days = DEFAULT_DAYS.slice();
  if (body.days !== undefined) {
    if (!Array.isArray(body.days)) throw new StatusError('The days you work are a list of weekdays, 0 for Sunday to 6 for Saturday.', 400);
    days = [...new Set(body.days.map(checkWeekday))];
  }
  const own = {};
  if (body.own !== undefined) {
    if (!body.own || typeof body.own !== 'object' || Array.isArray(body.own)) throw new StatusError('A weekday\'s own hours are a map from the weekday to its ranges.', 400);
    for (const [key, ranges] of Object.entries(body.own)) {
      const weekday = checkWeekday(key);
      if (!days.includes(weekday)) throw new StatusError(`${NAMES[weekday]} has hours of its own but is not a day you work.`, 400);
      own[weekday] = checkRanges(ranges, `The hours of ${NAMES[weekday]}`, true);
    }
  }
  const week = weekStartOf(from.number);
  return { from: dayText(week), week, usual, days: MONDAY_FIRST.filter((d) => days.includes(d)), own };
}

// The lines an entry is written as, the dash line first. `kept` are the lines of the old entry that carry no key
// this file writes (comments, keys it does not know), written back after.
function entryLines(entry, indent, kept) {
  const pad = ' '.repeat(indent + 2);
  const out = [`${' '.repeat(indent)}- from: ${entry.from}`, `${pad}usual: ${quoted(entry.usual)}`, `${pad}days: [${entry.days.map((d) => NAMES[d]).join(', ')}]`];
  for (const weekday of MONDAY_FIRST) if (entry.own[weekday]) out.push(`${pad}${NAMES[weekday]}: ${quoted(entry.own[weekday])}`);
  for (const line of kept) out.push(line);
  return out;
}

// What an old entry's lines carry besides the keys the file writes, at the entry's own key column.
function keptLines(lines, e) {
  const span = lines.slice(e.start, e.stop);
  const pad = ' '.repeat(e.indent + 2);
  return span.flatMap((text, k) => {
    if (e.keys.includes(k)) return [];
    if (k === 0) {
      const rest = /^\s*-\s*(.*)$/.exec(text)[1];
      return rest === '' ? [] : [`${pad}${rest}`];
    }
    return [text];
  });
}

// A block whose flow value could not be read is not rewritten: the lines it holds could not be kept.
function refuseUnread(s, key) {
  if (s.bad[key]) throw new StatusError(`${key}: in ${FILE} is written in a way this page cannot read, so nothing was saved. Edit the file by hand.`, 409);
}

// `hours:` with nothing under it is not kept.
function dropEmptyBlock(lines, block) {
  const body = lines.slice(block.header + 1, block.end);
  if (body.every((l) => l.trim() === '')) lines.splice(block.header, block.end - block.header);
}

// The lines of a file after one entry of `hours:` is set. Null when nothing changes.
function setHours(s, entry) {
  refuseUnread(s, 'hours');
  const lines = s.lines.slice();
  const model = modelOf(s).hours;
  const later = s.entries.find((e) => e.ok && e.week > entry.week);
  if (later) throw new StatusError(`The hours already change from ${later.from}; hours are set from the latest entry on, so nothing was saved.`, 400);
  const before = model.filter((e) => weekStartOf(parseDay(e.from).number) < entry.week).pop();
  const same = s.entries.filter((e) => e.week === entry.week);
  const old = same[same.length - 1];
  if (before && sameHours(before, entry)) {
    if (!old) return null;
    lines.splice(old.start, old.stop - old.start);
    const block = s.hours;
    const shifted = { header: block.header, end: block.end - (old.stop - old.start) };
    dropEmptyBlock(lines, shifted);
    return lines;
  }
  if (old) {
    lines.splice(old.start, old.stop - old.start, ...entryLines(entry, old.indent, keptLines(s.lines, old)));
    return lines;
  }
  if (s.hours) {
    if (s.hours.tail !== '' && s.hours.tail[0] !== '#') lines[s.hours.header] = 'hours:';
    const indent = s.entries.length ? s.entries[0].indent : 2;
    lines.splice(s.hours.end, 0, ...entryLines(entry, indent, []));
    return lines;
  }
  const at = s.changed ? s.changed.header : bodyEnd(lines);
  lines.splice(at, 0, 'hours:', ...entryLines(entry, 2, []));
  return lines;
}

// Where new lines go at the end of the file: before the empty last element a file ending with a line ending has.
const bodyEnd = (lines) => (lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length);

// The lines of a file after one day of `changed:` is set (`ranges` an array, [] for none) or put back (null).
function setDay(s, day, ranges) {
  refuseUnread(s, 'changed');
  const lines = s.lines.slice();
  const value = ranges === null ? null : (ranges.length ? quoted(ranges) : 'none');
  const block = s.changed;
  const mine = block ? changedLines(s, day) : [];
  if (value === null) {
    if (!mine.length) return null;
    for (const at of mine.slice().reverse()) lines.splice(at, 1);
    dropEmptyBlock(lines, { header: block.header, end: block.end - mine.length });
    return lines;
  }
  if (mine.length) {
    const last = mine[mine.length - 1];
    const indent = /^(\s*)/.exec(s.lines[last])[1];
    lines[last] = `${indent}${day}: ${value}`;
    return lines;
  }
  if (!block) {
    lines.splice(bodyEnd(lines), 0, 'changed:', `  ${day}: ${value}`);
    return lines;
  }
  if (block.tail !== '' && block.tail[0] !== '#') lines[block.header] = 'changed:';
  const keyed = s.items.slice().sort((a, b) => a.at - b.at);
  const earlier = keyed.filter((item) => item.day < day).pop();
  const later = keyed.find((item) => item.day > day);
  const indent = keyed.length ? keyed[0].indent : '  ';
  // below the day before it, so a comment above the day after it stays with that day
  const at = earlier ? earlier.at + 1 : later ? later.at : block.end;
  lines.splice(at, 0, `${indent}${day}: ${value}`);
  return lines;
}

// The lines of `changed:` that name a day, whether or not their value reads.
function changedLines(s, day) {
  const out = [];
  for (let i = s.changed.header + 1; i < s.changed.end; i++) {
    const m = /^\s+(["']?)(\d{4}-\d{2}-\d{2})\1[ \t]*:/.exec(s.lines[i]);
    if (m && m[2] === day) out.push(i);
  }
  return out;
}

// The lines joined back with the file's own line ending; a file that is new starts with its comment.
function textOf(s, lines) {
  if (s.lines.length === 0) return [HEAD, ...lines, ''].join(s.eol);
  return (s.bom ? '\uFEFF' : '') + lines.join(s.eol);
}

function checkVersion(version, raw) {
  if (version === undefined) return;
  if (typeof version !== 'string') throw new StatusError('The version is the text the hours answered.', 400);
  if (version !== versionOf(raw)) throw new StatusError(`${FILE} changed on disk after this page read it, so nothing was saved. The page reads it again.`, 409);
}

// One change: { from, usual, days, own, version } sets the hours from that week on, { day, ranges, version } one
// day (ranges null puts the usual hours back, [] is no work time). Returns the hours after the write.
function writeWorkTime(dir, body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const byHours = input.from !== undefined || input.usual !== undefined;
  const byDay = input.day !== undefined;
  if (byHours === byDay) throw new StatusError('A save is the hours from a week on ({ from, usual, days, own }) or one day ({ day, ranges }).', 400);
  let change;
  if (byHours) {
    const entry = checkHours(input);
    change = (s) => setHours(s, entry);
  } else {
    if (typeof input.day !== 'string' || !validDay(input.day)) throw new StatusError('A day reads YYYY-MM-DD.', 400);
    if (input.ranges === undefined) throw new StatusError('A day needs its ranges, or null to put the usual hours back.', 400);
    const ranges = input.ranges === null ? null : checkRanges(input.ranges, `The hours of ${input.day}`, false);
    change = (s) => setDay(s, input.day, ranges);
  }
  const raw = readForWrite(dir);
  checkVersion(input.version, raw);
  const s = scan(raw);
  const lines = change(s);
  if (lines !== null) {
    const out = textOf(s, lines);
    if (out !== raw) {
      if (readForWrite(dir) !== raw) throw new StatusError(`${FILE} kept changing while it was written; nothing was lost, try again.`, 409);
      writeAtomic(workFile(dir), out);
    }
  }
  return readWorkTime(dir);
}

module.exports = { FILE, readWorkTime, writeWorkTime };
