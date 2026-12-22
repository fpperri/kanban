'use strict';
// The rename offer (GLOSSARY.md "Title"): after the edit form saves a card whose title the person changed,
// the page asks the server for the plan of a rename to the new title with a dry run. When the file name and
// the note folders would stay as they are, the title is saved alone and nothing is asked. Otherwise a popup
// shows the plan and asks: Rename sends the rename (title, file and folders in one, so its notification
// names both titles); Keep file name, Esc and a click away save the title alone, as a title edit always did.
// The rules of what it says are rename-plan.js, the renaming is the server's (scripts/rename-store.js).
//
// It shows in the group dialog's frame (groups-ui.js's openGroupDialog), which already gives it the
// backdrop, Escape and click-away, and calls back on every close.
//
// This script reads app.js's and the other page scripts' globals at the moment it runs, never when it
// loads: state, api, toast, loadBoard, currentDetailId, openDetailModal, openGroupDialog,
// closeGroupDialog, and rename-plan.js's functions.

function renEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

async function renameRefresh(id) {
  try { await loadBoard(); } catch (e) { toast(e.message); }
  if (currentDetailId === id) await openDetailModal(id, { quiet: true });
}

// The title saved alone: the file name keeps its slug.
async function saveTitleOnly(id, title) {
  try {
    await api('PATCH', `/api/cards/${encodeURIComponent(id)}`, { title });
  } catch (e) {
    toast('Title not saved: ' + e.message);
  }
  await renameRefresh(id);
}

async function offerRename(id, title) {
  const url = `/api/cards/${encodeURIComponent(id)}/rename`;
  let plan;
  try {
    plan = (await api('POST', url, { title, dryRun: true })).plan;
  } catch (e) {
    toast(`Rename plan failed (${e.message}); the title is saved alone.`);
    await saveTitleOnly(id, title);
    return;
  }
  if (plan.file.from === plan.file.to && !plan.folders.length) { await saveTitleOnly(id, title); return; }

  const body = renEl('div', 'del-popup');
  body.append(renEl('p', '', 'Title changed. Rename the file and note folders to match?'));
  const shown = renEl('div', 'del-popup');
  shown.dataset.rename = 'plan';
  const error = renEl('p', 'group-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const fix = renEl('input');
  fix.type = 'checkbox';
  fix.dataset.rename = 'fix-links';
  const fixLabel = renEl('label', 'group-check');
  fixLabel.append(fix, document.createTextNode(' Rewrite the links to the old file name in other cards, groups and notes'));
  const go = renEl('button', 'del-confirm', 'Rename');
  go.type = 'button';
  go.dataset.confirm = 'rename';
  const keep = renEl('button', '', 'Keep file name');
  keep.type = 'button';
  keep.dataset.rename = 'keep';

  function draw() {
    const view = renamePlanLines(plan);
    shown.replaceChildren();
    for (const line of view.lines) shown.append(renEl('p', 'bulk-hint', line));
    if (view.links.length) {
      shown.append(renEl('p', 'bulk-hint', fix.checked ? 'Links that will be rewritten:' : 'Links reported, left as written unless ticked below:'));
      const list = renEl('ul', 'del-list');
      for (const l of view.links) list.append(renEl('li', '', l));
      shown.append(list);
    }
    for (const w of view.warnings) shown.append(renEl('p', 'bulk-hint', `Warning: ${w}`));
    for (const e of view.errors) shown.append(renEl('p', 'group-error', e));
    fixLabel.hidden = !plan.links.length;
    go.hidden = !view.canApply;
  }

  let busy = false;
  let renamed = null;
  fix.addEventListener('change', async () => {
    if (busy) return;
    busy = true;
    try { plan = (await api('POST', url, { title, dryRun: true, fixLinks: fix.checked })).plan; draw(); } catch (e) { error.textContent = e.message; error.hidden = false; }
    busy = false;
  });

  go.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    error.hidden = true;
    try {
      const result = await api('POST', url, { title, fixLinks: fix.checked, version: plan.version });
      renamed = result;
      closeGroupDialog();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
    busy = false;
  });
  keep.addEventListener('click', () => closeGroupDialog());

  draw();
  const actions = renEl('div', 'bulk-actions');
  actions.append(go, keep);
  body.append(shown, fixLabel, error, actions);
  openGroupDialog(`Rename #${plan.id}?`, body, () => {
    if (renamed) renameRefresh(id).then(() => toast(renameSummary(renamed)));
    else saveTitleOnly(id, title);
  });
  (go.hidden ? keep : go).focus();
}
