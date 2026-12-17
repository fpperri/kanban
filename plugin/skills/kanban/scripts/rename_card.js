#!/usr/bin/env node
'use strict';
// rename_card <board-dir> --id <id> --title "<new title>" [--apply] [--fix-links]
// rename_card <board-dir> --id <id> --resume | --undo | --verify [--title "<title>"]
//
// Renames a card on purpose: its H1, its file name (<padded id>.<slug of the new title>.card.md, kept
// in the folder it is in) and every <card> folder of the logbook, scratchpad and todo paths follow.
// Without --apply it is a dry run: it prints the plan (the file move, each folder move with its file
// count, the links it would rewrite or leave, the warnings and refusals) and writes nothing. With
// --apply it writes a journal (.rename-<id>.journal.json in the board folder), does the steps, checks
// the board and appends one notification that names the title before and after. --fix-links also
// rewrites links to the old file name in other cards, groups and notes; without it they are reported.
// --resume finishes a rename its journal says is unfinished, --undo takes it back, --verify runs the
// checks alone. Ids, frontmatter, earlier narrative bullets, logbook notes and old notifications are
// never rewritten. Exit 0 when it did what was asked, 1 when it refused or the checks failed, 2 for a
// usage mistake.
const fs = require('fs');
const path = require('path');
const rn = require('../../web/scripts/rename-store');

const FROM = 'skill:kanban-rename';
const FLAGS = ['--id', '--title', '--apply', '--fix-links', '--resume', '--undo', '--verify'];

function parse(argv) {
  const opts = { dir: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--id' || a === '--title') { opts[a.slice(2)] = argv[++i]; continue; }
    if (FLAGS.includes(a)) { opts[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true; continue; }
    if (a.startsWith('--') || opts.dir !== null) return null;
    opts.dir = a;
  }
  return opts;
}

function show(p) {
  const out = [`#${p.id} on ${p.board}: "${p.oldTitle}" -> "${p.newTitle}"`];
  out.push(p.file.from === p.file.to ? `  file   unchanged ${p.file.to}` : `  file   ${p.file.from} -> ${p.file.to}`);
  for (const m of p.folders) out.push(`  folder ${m.from} -> ${m.to}${m.merge ? ' (merge)' : ''}, ${m.files} file(s)`);
  if (p.ownLinks) out.push(`  link   ${p.ownLinks} link(s) in the card's own body follow the moved folders`);
  for (const l of p.links) out.push(`  link   ${l.count} in ${l.file}: ${l.fixed ? 'rewritten' : 'left as written'}`);
  for (const w of p.warnings) out.push(`  warn   ${w}`);
  for (const e of p.errors) out.push(`  REFUSED ${e}`);
  return out.join('\n');
}

function showVerify(v) {
  return [`verify ${v.ok ? 'ok' : 'FAILED'}`, ...v.checks.map((c) => `  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`)].join('\n');
}

function main(argv) {
  const o = parse(argv);
  const modes = o ? [o.resume, o.undo, o.verify].filter(Boolean).length : 0;
  if (!o || o.dir === null || o.id === undefined || modes > 1 || (modes === 0 && o.title === undefined)) {
    console.error('usage: rename_card <board-dir> --id <id> --title "<new title>" [--apply] [--fix-links]\n       rename_card <board-dir> --id <id> --resume | --undo | --verify [--title "<title>"]');
    return 2;
  }
  if (!fs.existsSync(o.dir)) { console.error(`no board folder at ${o.dir}`); return 2; }
  const dir = path.resolve(o.dir);
  try {
    if (o.verify) {
      const v = rn.verify(dir, o.id, o.title === undefined ? {} : { title: o.title });
      console.log(showVerify(v));
      return v.ok ? 0 : 1;
    }
    if (o.resume || o.undo) {
      const r = o.resume ? rn.resume(dir, o.id, { from: FROM }) : rn.undo(dir, o.id, { from: FROM });
      console.log(`${o.resume ? 'resumed' : 'undone'}: notification ${r.notification.id} (${r.notification.level})\n${showVerify(r.verify)}`);
      return r.ok ? 0 : 1;
    }
    if (!o.apply) {
      const p = rn.plan(dir, o.id, o.title, { fixLinks: o.fixLinks === true });
      console.log(`${show(p)}\ndry run: nothing written; add --apply to rename`);
      return p.errors.length ? 1 : 0;
    }
    const r = rn.apply(dir, o.id, o.title, { fixLinks: o.fixLinks === true, from: FROM });
    console.log(`${show(r.plan)}\nrenamed: notification ${r.notification.id} (${r.notification.level})\n${showVerify(r.verify)}`);
    return r.ok ? 0 : 1;
  } catch (err) {
    console.error(`rename_card: ${err.message}`);
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main, parse };
