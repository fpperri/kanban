'use strict';
// The rename popup (GLOSSARY.md "Title"): an explicit rename of the open card. It asks for the new
// title, asks the server for the plan with a dry run, shows it, and sends the rename only on Rename;
// Cancel and Esc write nothing. The rules of what it says are rename-plan.js, the renaming is the
// server's (scripts/rename-store.js).
//
// It shows in the group dialog's frame (groups-ui.js's openGroupDialog), which already gives it the
// backdrop, Escape and click-away.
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

function openRename(id) {
  const card = state.active.concat(state.archived).find((c) => c.id === id);
  if (!card) { toast('That card is gone.'); return; }
  const body = renEl('div', 'del-popup');
  const label = renEl('label', 'group-check', 'New title ');
  const input = renEl('input');
  input.type = 'text';
  input.value = card.title;
  input.dataset.rename = 'title';
  input.setAttribute('autocomplete', 'off');
  label.append(input);
  const shown = renEl('div', 'del-popup');
  shown.dataset.rename = 'plan';
  const error = renEl('p', 'group-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const fix = renEl('input');
  fix.type = 'checkbox';
  fix.dataset.rename = 'fix-links';
  const fixLabel = renEl('label', 'group-check');
  fixLabel.hidden = true;
  fixLabel.append(fix, document.createTextNode(' Rewrite the links to the old file name in other cards, groups and notes'));

  const show = renEl('button', '', 'Show plan');
  show.type = 'button';
  show.dataset.rename = 'show';
  const go = renEl('button', 'del-confirm', 'Rename');
  go.type = 'button';
  go.dataset.confirm = 'rename';
  go.hidden = true;
  const cancel = renEl('button', '', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => closeGroupDialog());

  let shownPlan = null;
  let busy = false;
  const forget = () => { shownPlan = null; go.hidden = true; fixLabel.hidden = true; shown.replaceChildren(); };
  input.addEventListener('input', forget);
  fix.addEventListener('change', () => { if (shownPlan) showPlan(); });

  async function showPlan() {
    if (busy) return;
    busy = true;
    error.hidden = true;
    try {
      const { plan } = await api('POST', `/api/cards/${encodeURIComponent(id)}/rename`, { title: input.value, dryRun: true, fixLinks: fix.checked });
      shownPlan = plan;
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
      if (view.canApply) go.focus();
    } catch (e) {
      forget();
      error.textContent = e.message;
      error.hidden = false;
    }
    busy = false;
  }

  async function apply() {
    if (busy || !shownPlan) return;
    busy = true;
    error.hidden = true;
    try {
      const result = await api('POST', `/api/cards/${encodeURIComponent(id)}/rename`, { title: input.value, fixLinks: fix.checked, version: shownPlan.version });
      closeGroupDialog();
      try { await loadBoard(); } catch (e) { toast(e.message); }
      if (currentDetailId === id) await openDetailModal(id, { quiet: true });
      toast(renameSummary(result));
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
    busy = false;
  }

  show.addEventListener('click', showPlan);
  go.addEventListener('click', apply);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!shownPlan) showPlan(); else if (!go.hidden) apply();
  });
  const actions = renEl('div', 'bulk-actions');
  actions.append(go, show, cancel);
  body.append(label, shown, fixLabel, error, actions);
  openGroupDialog(`Rename #${card.id}`, body);
  input.select();
}
