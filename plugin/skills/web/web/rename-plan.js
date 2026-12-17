'use strict';
// What the rename popup says (GLOSSARY.md "Title"), apart from the DOM: the plan the server answered to a
// dry run (scripts/rename-store.js), as the lines the person reads before confirming. Nothing here
// decides anything; every fact is the plan's own. rename-ui.js draws the lines and sends the request.
//
// Pure: same dual-environment export pattern as delete-plan.js: loaded as a plain <script> in the browser
// (one global per function) AND required by node --test.

const renamePlural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// { title, lines, links, warnings, errors, canApply } for a plan answered by the route.
function renamePlanLines(plan) {
  const lines = [];
  const baseName = (p) => p.split('/').pop();
  lines.push(`Title: "${plan.oldTitle}" -> "${plan.newTitle}"`);
  const from = baseName(plan.file.from);
  const to = baseName(plan.file.to);
  lines.push(from === to ? `File: ${from} (unchanged)` : `File: ${from} -> ${to}`);
  for (const m of plan.folders) {
    lines.push(`Folder: ${m.from} -> ${m.to} (${renamePlural(m.files, 'file')}${m.merge ? ', merged into the folder already there' : ''})`);
  }
  if (!plan.folders.length) lines.push('No note folders to move.');
  if (plan.ownLinks > 0) lines.push(`${renamePlural(plan.ownLinks, 'link')} in its own body will follow the moved folders.`);
  const links = plan.links.map((l) => `${l.file}: ${renamePlural(l.count, 'link')} to the old file name`);
  return {
    title: `Rename #${plan.id}?`,
    lines,
    links,
    warnings: plan.warnings.slice(),
    errors: plan.errors.slice(),
    canApply: plan.changed && plan.errors.length === 0,
  };
}

// The toast after an apply: both titles and how it ended.
function renameSummary(result) {
  const p = result.plan;
  const note = result.verify && result.verify.ok ? 'verified' : 'NOT verified, see the notification';
  return `Renamed #${p.id}: "${p.oldTitle}" -> "${p.newTitle}" (${note}).`;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { renamePlanLines, renameSummary, renamePlural };
