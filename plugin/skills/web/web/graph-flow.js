'use strict';
// Pure layout of the Graph's Flow: the drawn cards laid out by their dependencies (waiting_for), left
// to right, one column for each step of a plan. No DOM, no clock, no randomness: the same model and
// switch always give the same places. Same dual-environment pattern as graph-model.js: required by
// node --test and loaded as a plain <script> in the browser, where it shares one global scope with
// every other web/*.js, so every top-level name here is GRAPH_FLOW- or graphFlow-prefixed. It reads
// the Graph model (graph-model.js, graphBuild) and returns places; graph-model.js finishes the layout
// (bounds) and draws the plan, so nothing here needs graph-model.js. It is the Flow alone: which graph
// the Graph draws, and the graph= of the address, are the Graph view's (graph-view.js).
//
// The Dependencies switch decides the columns:
//   frontier  the steps until a card is ready, counting only the dependencies that are not done:
//             `done` (faded, first), `ready now`, `1 step`, `2 steps` ..., and `loop` for a card in
//             or behind a dependency loop. A dependency that is done is no step, so the cards it
//             was holding up are ready now.
//   all       the longest chain of dependencies behind a card, done ones included: `waits for
//             nothing`, `chain 1`, `chain 2` ... A loop shares one column.
// A card with no dependency either way (it waits for none and none waits for it, among the drawn
// cards) is in no column: the cards that are sit in a strip below the columns, with a count. Within a
// column the cards are ordered to cut the arrows that cross, ties by id. The arrows run from the
// card waited for to the card that waits; there are no parent lines unless the Parents switch is on. A
// dependency loop is cut into its strongly connected parts first (Tarjan, iterative, so a long chain
// costs no stack), so it never hangs the drawing.
//
// The Parents switch (an option of graphFlowPlace, off unless `parents: true`) adds a second kind of
// edge, the parent link, which reads child to parent: the parent finishes after the child. Placing reads
// the dependencies plus the links kept (a link inside a strongly connected part of the two is left
// out), so a parent stands right of its children; readiness, the lanes' ready counts and their order
// read the dependencies alone. The links kept come out as `parentLinks` and the ones drawn as an arrow
// (the last children) as `parentArrows`, both { from: child, to: parent }; the arrows are drawing only.
//
// The Lanes switch (on by default in the Graph, off when a caller asks for no lanes) puts the cards in lanes. Off, there is one lane without a header,
// which holds every card with a dependency. On, each card with a dependency is in the lane of its
// nearest parent with a tier, else of its root, and the lane's header leads with that card: its tier
// name (none without a tier), its card, the lane's cards and its ready cards. A card is ready when it
// is open, in no loop, and waits for nothing that is not done, in either Dependencies mode. With
// frontier the lanes with ready cards come first, the most ready first, then the others in outline
// order; with all, in outline order. A lane holds only cards with a dependency. With frontier it
// folds into the strip below when none of its cards is open (a lane whose open cards wait only on
// done cards stays: they are ready now); with all no lane folds. A card with no dependency is in no
// lane but in the strip, so the strip is the bottom lane and a lane's count is the cards drawn in it.
// With Parents on too, a lane's card that has a parent link kept (graphFlowHeads) stands as a dot at the right end of its own lane,
// whatever lane it is in otherwise, and its header counts the lane's cards without that dot. The switch changes no lane's ready
// count, order or fold: each is read as with the switch off, and the lanes the switch adds come after with frontier.
// The columns come from the cards in the lanes alone and stand across all of them. A lane is { key, header, ids, x,
// y, w, h }, with the header { id, tier, count, ready } and its facts; each lane has its own rows.

const GRAPH_FLOW_IDS = (typeof module !== 'undefined' && module.exports) ? require('./ids') : window.kanbanIds;

const GRAPH_FLOW_DEPS = ['frontier', 'all'];
// What the Flow opens on with nothing stored and nothing in the address: every dependency counted, and the lanes on.
const GRAPH_FLOW_DEFAULT_DEPS = 'all';
const GRAPH_FLOW_DEFAULT_LANES = true;
// The Parents switch opens off: the Flow draws dependencies alone until it is turned on.
const GRAPH_FLOW_DEFAULT_PARENTS = false;
// The Flow's sizes, in the Graph's world units.
//   PITCH        a row of dots: the height one dot is given
//   SUBW         the width of one stack of dots in a column (a tall column wraps into several stacks)
//   COLGAP       the gap between two columns
//   ROWS         the most dots in a stack before it wraps
//   HEAD         the room above the columns for their headings
//   LANE_HEAD, LANE_PAD, LANE_GAP   a lane's header, the padding under its rows, the gap between lanes
//   STRIP_GAP, STRIP_HEAD, STRIP_PITCH, STRIP_MIN   the strip's gap above, heading, dot spacing and least width
//   ARC          the least horizontal pull of an arrow's curve: it leaves and arrives level, this far from the dots
//   TITLE_MAX    the characters of a lane card's title kept in its header
//   MARK_R       the radius of the type mark in a header
const GRAPH_FLOW_GEO = Object.freeze({
  PITCH: 32, SUBW: 40, COLGAP: 90, ROWS: 14, HEAD: 54, LANE_HEAD: 30, LANE_PAD: 14, LANE_GAP: 14, STRIP_GAP: 56, STRIP_HEAD: 30, STRIP_PITCH: 34, STRIP_MIN: 600, ARC: 48, TITLE_MAX: 56, MARK_R: 7,
});

// --- the switches and their address parameters --------------------------------------

// The Dependencies switch from a value read from storage or an address: anything but `frontier` or `all` is the default, `all`.
function graphFlowMergeDeps(saved) {
  return GRAPH_FLOW_DEPS.includes(saved) ? saved : GRAPH_FLOW_DEFAULT_DEPS;
}

// The Lanes switch is a boolean everywhere in the code; storage and the address spell it `1` or `0`,
// and these two are the only places that spelling is read and written. A text that is neither is null,
// which the Graph reads as the default, on (GRAPH_FLOW_DEFAULT_LANES).
function graphFlowLanesFromText(text) {
  return text === '1' ? true : text === '0' ? false : null;
}

function graphFlowLanesText(laned) {
  return laned === true ? '1' : '0';
}

// The Parents switch is spelled the way the Lanes switch is: a boolean in the code, `1` or `0` in storage and the
// address, null for any other text, which the Graph reads as the default, off (GRAPH_FLOW_DEFAULT_PARENTS).
function graphFlowParentsFromText(text) {
  return text === '1' ? true : text === '0' ? false : null;
}

function graphFlowParentsText(parents) {
  return parents === true ? '1' : '0';
}

// What a link's query string says of the Flow: `deps=frontier|all`, `lanes=0|1` and `parents=0|1` (the
// last two as booleans), each null when absent or not one of those.
function graphFlowLink(search) {
  let params;
  try { params = new URLSearchParams(search || ''); } catch (e) { params = new URLSearchParams(''); }
  const deps = params.get('deps');
  return {
    deps: GRAPH_FLOW_DEPS.includes(deps) ? deps : null,
    lanes: graphFlowLanesFromText(params.get('lanes')),
    parents: graphFlowParentsFromText(params.get('parents')),
  };
}

// Make `params` (a URLSearchParams) say the Flow's switches, leaving every other parameter as it
// was. True when that changed anything.
function graphFlowSetParams(params, deps, laned, parents) {
  let changed = false;
  const d = graphFlowMergeDeps(deps);
  if (params.get('deps') !== d) { params.set('deps', d); changed = true; }
  const l = graphFlowLanesText(laned);
  if (params.get('lanes') !== l) { params.set('lanes', l); changed = true; }
  const p = graphFlowParentsText(parents);
  if (params.get('parents') !== p) { params.set('parents', p); changed = true; }
  return changed;
}

// Take the Flow's switches out of `params`. True when that changed anything.
function graphFlowDropParams(params) {
  let changed = false;
  for (const key of ['deps', 'lanes', 'parents']) {
    if (params.has(key)) { params.delete(key); changed = true; }
  }
  return changed;
}

// --- the dependency graph of the drawn cards -----------------------------------------

function graphFlowGraph(model) {
  const ids = model.nodes.map((n) => n.id);
  const preds = new Map(ids.map((id) => [id, []]));
  const succs = new Map(ids.map((id) => [id, []]));
  for (const l of model.links) {
    if (l.kind !== 'wait' || l.from === l.to || !preds.has(l.to) || !succs.has(l.from)) continue;
    preds.get(l.to).push(l.from);
    succs.get(l.from).push(l.to);
  }
  const linked = new Set(ids.filter((id) => preds.get(id).length || succs.get(id).length));
  return { ids, preds, succs, linked };
}

// The parent links the Parents switch keeps, and the graph of dependencies plus those links. A parent
// link reads child to parent, "the parent finishes after the child", so for placing the parent waits
// for the child. A link whose two ends are in one strongly connected part of the graph of dependencies
// plus every parent link (a child that waits for its parent, directly or through others) is left out,
// for placing and for drawing, so the links never make a loop; a loop of dependencies alone is
// untouched. The links come back as { from: child, to: parent }, in the order of the model's links.
function graphFlowParentGraph(model, g) {
  const links = [];
  for (const l of model.links) {
    if (l.kind === 'parent' && l.from !== l.to && g.preds.has(l.from) && g.preds.has(l.to)) links.push({ from: l.to, to: l.from });
  }
  const succs = new Map(g.ids.map((id) => [id, g.succs.get(id).slice()]));
  for (const l of links) succs.get(l.from).push(l.to);
  const { comp } = graphFlowComponents(g.ids, succs);
  const kept = links.filter((l) => comp.get(l.from) !== comp.get(l.to));
  const preds = new Map(g.ids.map((id) => [id, g.preds.get(id).slice()]));
  const next = new Map(g.ids.map((id) => [id, g.succs.get(id).slice()]));
  const linked = new Set(g.linked);
  for (const l of kept) {
    preds.get(l.to).push(l.from);
    next.get(l.from).push(l.to);
    linked.add(l.from);
    linked.add(l.to);
  }
  return { gp: { ids: g.ids, preds, succs: next, linked }, kept };
}

// The kept parent links that are drawn as an arrow: only the last children point to their parent. A
// child is last when no dependency path leads from it to a sibling outside its own loop (siblings in
// a loop with each other are all last). With `doneOf` (frontier) an open child's path runs only
// through cards that are not done, and a done child's runs through every card. The paths are read on
// the strongly connected parts of the dependencies, once for each parent with two children or more.
function graphFlowParentArrows(g, kept, doneOf) {
  const byParent = new Map();
  for (const l of kept) {
    if (!byParent.has(l.to)) byParent.set(l.to, []);
    byParent.get(l.to).push(l.from);
  }
  const viewOf = (ids, keep) => {
    const succs = new Map(ids.map((id) => [id, g.succs.get(id).filter(keep)]));
    return { succs, ...graphFlowComponents(ids, succs) };
  };
  const whole = viewOf(g.ids, () => true);
  let open = null;
  if (doneOf) {
    const ids = g.ids.filter((id) => !doneOf(id));
    const set = new Set(ids);
    open = viewOf(ids, (id) => set.has(id));
  }
  // Of `kids`, those with no card of `marked` after them in `view`, other than in their own part.
  const lastOf = (view, kids, marked) => {
    const { succs, comp, comps } = view;
    const mark = new Set(marked.map((id) => comp.get(id)));
    const below = new Array(comps.length).fill(false);
    const top = kids.reduce((m, id) => Math.max(m, comp.get(id)), 0);
    for (let c = 0; c <= top; c++) {
      for (const id of comps[c]) {
        for (const w of succs.get(id)) {
          const d = comp.get(w);
          if (d !== c && (mark.has(d) || below[d])) below[c] = true;
        }
      }
    }
    return kids.filter((id) => !below[comp.get(id)]);
  };
  const last = new Set();
  for (const [parent, kids] of byParent) {
    let chosen;
    if (kids.length === 1) chosen = kids;
    else if (!open) chosen = lastOf(whole, kids, kids);
    else {
      const openKids = kids.filter((id) => !doneOf(id));
      const doneKids = kids.filter((id) => doneOf(id));
      chosen = [...(openKids.length ? lastOf(open, openKids, openKids) : []), ...(doneKids.length ? lastOf(whole, doneKids, kids) : [])];
    }
    for (const id of chosen) last.add(`${id}>${parent}`);
  }
  return kept.filter((l) => last.has(`${l.from}>${l.to}`));
}

// The strongly connected parts of the graph `succs` describes over `ids`. They come out
// successors first: a part is listed after every part it leads to. A part of one card is not a loop.
function graphFlowComponents(ids, succs) {
  let counter = 0;
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const comp = new Map();
  const comps = [];
  const open = (v) => { index.set(v, counter); low.set(v, counter); counter++; stack.push(v); onStack.add(v); };
  for (const root of ids) {
    if (index.has(root)) continue;
    open(root);
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      const out = succs.get(v);
      if (frame[1] < out.length) {
        const w = out[frame[1]++];
        if (!index.has(w)) { open(w); work.push([w, 0]); } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1][0];
          low.set(parent, Math.min(low.get(parent), low.get(v)));
        }
        if (low.get(v) === index.get(v)) {
          const members = [];
          let w;
          do { w = stack.pop(); onStack.delete(w); comp.set(w, comps.length); members.push(w); } while (w !== v);
          comps.push(members);
        }
      }
    }
  }
  return { comp, comps };
}

// All: a card's column is the length of the longest chain of waits behind it, the members of a loop
// sharing one column.
function graphFlowChains(g) {
  const { comp, comps } = graphFlowComponents(g.ids, g.succs);
  const colOfComp = new Array(comps.length).fill(0);
  for (let c = comps.length - 1; c >= 0; c--) {
    for (const id of comps[c]) {
      for (const p of g.preds.get(id)) {
        const pc = comp.get(p);
        if (pc !== c) colOfComp[c] = Math.max(colOfComp[c], colOfComp[pc] + 1);
      }
    }
  }
  const chain = new Map();
  for (const id of g.ids) chain.set(id, colOfComp[comp.get(id)]);
  return chain;
}

// Frontier: only the dependencies of a card that are not done count, so the graph is cut to the
// cards not done before anything is read from it. The steps are the longest chain of those; a
// loop, and whatever waits behind one, never gets a step and is `loop`.
function graphFlowFrontier(g, doneOf) {
  const open = g.ids.filter((id) => g.linked.has(id) && !doneOf(id));
  const openSet = new Set(open);
  const succs = new Map(open.map((id) => [id, g.succs.get(id).filter((s) => openSet.has(s))]));
  const preds = new Map(open.map((id) => [id, g.preds.get(id).filter((p) => openSet.has(p))]));
  const { comps } = graphFlowComponents(open, succs);
  const step = new Map();
  const loop = new Set();
  for (let c = comps.length - 1; c >= 0; c--) {
    const members = comps[c];
    if (members.length > 1) { members.forEach((id) => loop.add(id)); continue; }
    const id = members[0];
    let s = 0;
    let stuck = false;
    for (const p of preds.get(id)) {
      if (loop.has(p)) stuck = true;
      else s = Math.max(s, step.get(p) + 1);
    }
    if (stuck) loop.add(id);
    else step.set(id, s);
  }
  return { step, loop };
}

// --- the order within a column ---------------------------------------------------------

// Each cell (one column of one lane) is ordered by the mean place of the cards it waits for and the
// cards that wait for it, two sweeps each way, so the arrows cross less. A card's place is its lane
// plus its rank in its cell, as a fraction of the cell; a card with nothing outside its cell to
// lean on keeps its place; ties go by id.
function graphFlowOrder(cells, g) {
  const place = new Map();
  const seat = () => {
    for (const cell of cells) cell.ids.forEach((id, i) => place.set(id, cell.lane + (i + 0.5) / cell.ids.length));
  };
  const sweep = (list, near) => {
    for (const cell of list) {
      const key = new Map(cell.ids.map((id) => {
        const there = near.get(id).filter((o) => !cell.set.has(o) && place.has(o)).map((o) => place.get(o));
        return [id, there.length ? there.reduce((a, b) => a + b, 0) / there.length : place.get(id)];
      }));
      cell.ids.sort((a, b) => key.get(a) - key.get(b) || GRAPH_FLOW_IDS.compareIds(a, b));
    }
    seat();
  };
  for (const cell of cells) { cell.ids.sort(GRAPH_FLOW_IDS.compareIds); cell.set = new Set(cell.ids); }
  seat();
  const byCol = [...cells].sort((a, b) => a.col - b.col);
  for (let pass = 0; pass < 2; pass++) {
    sweep(byCol, g.preds);
    sweep([...byCol].reverse(), g.succs);
  }
}

// --- the layout ------------------------------------------------------------------------

// The columns of the cards in `mainIds` (the cards with a dependency that stand in lanes). `fr` is
// the frontier of the whole graph; the columns are read from the cards in the lanes alone, so a
// folded lane leaves no done column of its own.
function graphFlowColumns(g, model, deps, mainIds, fr, parents) {
  const doneOf = (id) => graphFlowDone(model, id);
  const colOf = new Map();
  const specs = [];
  if (deps === 'all') {
    const chain = graphFlowChains(g);
    let max = 0;
    for (const id of mainIds) { colOf.set(id, chain.get(id)); max = Math.max(max, chain.get(id)); }
    if (mainIds.length) for (let c = 0; c <= max; c++) specs.push({ key: c, label: c === 0 ? (parents ? 'nothing before it' : 'waits for nothing') : `chain ${c}`, faded: false });
  } else {
    const { step, loop } = fr;
    const live = mainIds.filter((id) => !doneOf(id));
    const maxStep = Math.max(0, ...live.filter((id) => step.has(id)).map((id) => step.get(id)));
    const keyOf = (id) => (doneOf(id) ? 'done' : loop.has(id) ? 'loop' : step.get(id));
    if (mainIds.some(doneOf)) specs.push({ key: 'done', label: 'done', faded: true });
    if (mainIds.length) {
      specs.push({ key: 0, label: parents ? 'nothing left before it' : 'ready now', faded: false });
      for (let s = 1; s <= maxStep; s++) specs.push({ key: s, label: `${s === 1 ? '1 step' : `${s} steps`}${parents ? ' before it' : ''}`, faded: false });
    }
    if (live.some((id) => loop.has(id))) specs.push({ key: 'loop', label: 'loop', faded: false });
    const at = new Map(specs.map((s, i) => [s.key, i]));
    for (const id of mainIds) colOf.set(id, at.get(keyOf(id)));
  }
  return { specs, colOf };
}

function graphFlowDone(model, id) {
  const n = model.byId.get(id);
  return n.status === 'done' || n.archived;
}

// --- the lanes ---------------------------------------------------------------------------

// The card whose lane a card is in: its nearest parent with a tier, else its root.
function graphFlowLaneKey(model, n) {
  let p = n.parentId;
  while (p !== null && p !== undefined) {
    const parent = model.byId.get(p);
    if (!parent) break;
    const slice = model.axis[parent.sliceIndex];
    if (slice && slice.kind === 'tier') return p;
    p = parent.parentId;
  }
  return n.rootId;
}

// The cards that stand as a dot at the right end of their own lane, with the Parents switch and lanes on: a
// lane's card (the nearest parent with a tier, else the root, of some other card with a link) that has a
// parent link kept. The lane's header counts its cards without that dot.
function graphFlowHeads(model, linked, kept) {
  const keys = new Set();
  for (const n of model.nodes) {
    if (!linked.has(n.id)) continue;
    const key = graphFlowLaneKey(model, n);
    if (key !== n.id) keys.add(key);
  }
  return new Set(kept.map((l) => l.to).filter((id) => keys.has(id)));
}

// The lanes of the cards with a dependency, and the cards of the lanes that fold. A lane's ready count
// and its place in the order, and whether it folds with frontier, are read as they are with the Parents
// switch off: from the cards that wait or are waited for (g.linked) and the lane each is in then. So the
// switch moves no lane's ready count, order or fold; a head dot is counted ready in the lane it belongs
// to without the switch. With frontier a lane is kept when one of those cards is not done (or, for a
// lane only the switch adds, one of its own); a lane that folds without the switch but not with it counts as added; with all every lane is kept. The ready lanes come first
// with frontier, the lanes the switch adds after the others. A card in `heads` is in the lane of its own
// key, as a dot.
function graphFlowLanes(g, model, deps, fr, linked, heads) {
  const outline = new Map(model.nodes.map((n, i) => [n.id, i]));
  const order = [];
  const byKey = new Map();
  const offOf = new Map();
  const add = (key, id) => {
    if (!byKey.has(key)) { byKey.set(key, []); order.push(key); }
    if (id !== null) byKey.get(key).push(id);
  };
  for (const n of model.nodes) {
    if (g.linked.has(n.id)) {
      const k = graphFlowLaneKey(model, n);
      if (!offOf.has(k)) offOf.set(k, []);
      offOf.get(k).push(n.id);
    }
    if (!linked.has(n.id)) continue;
    add(heads.has(n.id) ? n.id : graphFlowLaneKey(model, n), n.id);
  }
  for (const k of offOf.keys()) add(k, null);
  const readyOf = (id) => !graphFlowDone(model, id) && !fr.loop.has(id) && fr.step.get(id) === 0;
  const lanes = [];
  const folded = [];
  for (const key of order) {
    const ids = byKey.get(key);
    const off = offOf.get(key) || [];
    if (deps === 'frontier' && ids.every((id) => graphFlowDone(model, id)) && off.every((id) => graphFlowDone(model, id))) { folded.push(...ids); continue; }
    const dot = heads.has(key) ? key : null;
    const ready = off.filter(readyOf).length;
    const head = model.byId.get(key);
    const slice = model.axis[head.sliceIndex];
    lanes.push({ key, head: dot, header: { id: key, tier: slice && slice.kind === 'tier' ? slice.name : '', count: ids.length - (dot ? 1 : 0), ready }, ids, added: !(offOf.has(key) && (deps !== 'frontier' || off.some((id) => !graphFlowDone(model, id)))) });
  }
  lanes.sort((a, b) => (deps === 'frontier' ? (a.added - b.added) || (b.header.ready - a.header.ready) : 0) || outline.get(a.key) - outline.get(b.key));
  for (const lane of lanes) delete lane.added;
  return { lanes, folded };
}

// A cell of `n` cards stands in `sub` side-by-side stacks of at most GRAPH_FLOW_GEO.ROWS rows.
function graphFlowCellShape(n) {
  const sub = Math.max(1, Math.ceil(n / GRAPH_FLOW_GEO.ROWS));
  return { sub, rows: Math.ceil(n / sub) };
}

// The Flow layout of the Graph model: what graph-model.js draws.
//   columns  { index, key, label, faded, count, ids, x, w, y, h } left to right; x and w frame the
//            column, which every lane shares
//   lanes    { key, head, ids, header, x, y, w, h }, top to bottom; header is null without lanes; head is the
//            card that stands as a dot at the right end of its own lane (Parents and lanes on), else null
//   strip    null, or { ids, count, label, x, y, w, h }: the cards with no dependency either way and,
//            with lanes, the cards of the lanes that fold
//   pos      each card's centre; radius each card's dot, which counts the waits it is in
//   boxes    what the bounds must hold besides the dots
function graphFlowPlace(model, opts) {
  const deps = graphFlowMergeDeps(opts && opts.deps);
  const laned = !!opts && opts.lanes === true;
  const parents = !!opts && opts.parents === true;
  const F = GRAPH_FLOW_GEO;
  const doneOf = (id) => graphFlowDone(model, id);
  // g is the dependencies alone, which decide what is ready; gp the dependencies and the parent links
  // kept, which decide the columns, the order in them and who is in the strip.
  const g = graphFlowGraph(model);
  const { gp, kept } = parents ? graphFlowParentGraph(model, g) : { gp: g, kept: [] };
  const fr = deps === 'frontier' || laned ? graphFlowFrontier(g, doneOf) : null;
  const frCols = parents && deps === 'frontier' ? graphFlowFrontier(gp, doneOf) : fr;
  let lanes;
  if (laned) lanes = graphFlowLanes(g, model, deps, fr, gp.linked, parents ? graphFlowHeads(model, gp.linked, kept) : new Set()).lanes;
  else lanes = g.ids.some((id) => gp.linked.has(id)) ? [{ key: null, head: null, header: null, ids: g.ids.filter((id) => gp.linked.has(id)) }] : [];
  const mainIds = lanes.flatMap((lane) => lane.ids);
  const inMain = new Set(mainIds);
  const stripIds = g.ids.filter((id) => !inMain.has(id));
  const { specs, colOf } = graphFlowColumns(gp, model, deps, mainIds, frCols, parents);
  const ncols = specs.length;

  const cells = [];
  const laneCells = [];
  lanes.forEach((lane, li) => {
    const byCol = new Map();
    for (const id of lane.ids) {
      const c = colOf.get(id);
      if (!byCol.has(c)) byCol.set(c, []);
      byCol.get(c).push(id);
    }
    laneCells[li] = [...byCol.entries()].map(([col, ids]) => ({ col, lane: li, ids }));
    cells.push(...laneCells[li]);
  });
  graphFlowOrder(cells, gp);

  const colSub = new Array(ncols).fill(1);
  for (const cell of cells) {
    cell.shape = graphFlowCellShape(cell.ids.length);
    colSub[cell.col] = Math.max(colSub[cell.col], cell.shape.sub);
  }
  const colX = [];
  const colW = colSub.map((s) => s * F.SUBW);
  let x = 0;
  for (let c = 0; c < ncols; c++) { colX.push(x); x += colW[c] + F.COLGAP; }
  const mainW = ncols ? x - F.COLGAP : 0;
  const left = -F.COLGAP / 2 + 6;
  const laneW = mainW + F.COLGAP - 12;

  const pos = new Map();
  const headH = laned ? F.LANE_HEAD : 0;
  const gap = laned ? F.LANE_GAP : 0;
  let y = F.HEAD;
  lanes.forEach((lane, li) => {
    const rows = Math.max(1, ...laneCells[li].map((c) => c.shape.rows));
    lane.x = left;
    lane.w = laneW;
    lane.y = y;
    lane.h = headH + rows * F.PITCH + F.LANE_PAD;
    for (const cell of laneCells[li]) {
      const top = y + headH + (rows - cell.shape.rows) * F.PITCH / 2;
      cell.ids.forEach((id, i) => {
        const stack = Math.floor(i / cell.shape.rows);
        const row = i % cell.shape.rows;
        pos.set(id, { x: colX[cell.col] + stack * F.SUBW + F.SUBW / 2, y: top + row * F.PITCH + F.PITCH / 2 });
      });
    }
    y += lane.h + gap;
  });
  const mainBottom = lanes.length ? y - gap : F.HEAD;

  const boxes = [];
  const columns = specs.map((spec, c) => {
    const ids = cells.filter((cell) => cell.col === c).flatMap((cell) => cell.ids);
    const pad = F.COLGAP / 2;
    const col = {
      index: c, ...spec, count: ids.length, ids, x: colX[c] - pad + 6, w: colW[c] + pad * 2 - 12, y: F.HEAD - 14, h: mainBottom - F.HEAD + 14,
    };
    boxes.push({ x0: col.x, y0: col.y - 20, x1: col.x + col.w, y1: col.y + col.h });
    return col;
  });
  if (laned) for (const lane of lanes) boxes.push({ x0: lane.x, y0: lane.y, x1: lane.x + lane.w, y1: lane.y + lane.h });

  let strip = null;
  if (stripIds.length) {
    const top = mainBottom + (lanes.length ? F.STRIP_GAP : 0);
    const span = Math.max(laneW, lanes.length ? 0 : F.STRIP_MIN);
    const perRow = Math.max(6, Math.floor((span + F.COLGAP) / F.STRIP_PITCH));
    const rows = Math.ceil(stripIds.length / perRow);
    const w = Math.max(span, Math.min(perRow, stripIds.length) * F.STRIP_PITCH + 20);
    strip = {
      ids: stripIds, count: stripIds.length, label: laned && deps === 'frontier' ? 'no open dependency' : parents ? 'no link either way' : 'no dependency either way',
      x: left, y: top, w, h: F.STRIP_HEAD + rows * F.STRIP_PITCH + 8,
    };
    stripIds.forEach((id, i) => {
      pos.set(id, { x: left + 24 + (i % perRow) * F.STRIP_PITCH, y: top + F.STRIP_HEAD + Math.floor(i / perRow) * F.STRIP_PITCH + F.STRIP_PITCH / 2 });
    });
    boxes.push({ x0: strip.x, y0: strip.y, x1: strip.x + strip.w, y1: strip.y + strip.h });
  }

  const waits = new Map();
  for (const l of model.links) if (l.kind === 'wait') { waits.set(l.from, (waits.get(l.from) || 0) + 1); waits.set(l.to, (waits.get(l.to) || 0) + 1); }
  const radius = new Map(g.ids.map((id) => [id, 5 + Math.sqrt(waits.get(id) || 0) * 2.5]));

  const parentArrows = parents ? graphFlowParentArrows(g, kept, deps === 'frontier' ? doneOf : null) : [];
  return { deps, parents, lanes, columns, strip, pos, radius, boxes, parentLinks: kept, parentArrows };
}

// The arrow from the card waited for to the card that waits: it leaves to the right and arrives from the
// left, to the rim of the dot it points at.
function graphFlowPath(flow, from, to) {
  const a = flow.pos.get(from);
  const b = flow.pos.get(to);
  const stop = flow.radius.get(to) + 3;
  const dx = Math.max(Math.abs(b.x - a.x) * 0.5, GRAPH_FLOW_GEO.ARC);
  const rd = (v) => Math.round(v * 100) / 100;
  return `M${rd(a.x)} ${rd(a.y)}C${rd(a.x + dx)} ${rd(a.y)} ${rd(b.x - dx)} ${rd(b.y)} ${rd(b.x - stop)} ${rd(b.y)}`;
}

// The text of the cards in `n` for a header: `1 card`, `5 cards`.
function graphFlowCards(n) {
  return `${n} card${n === 1 ? '' : 's'}`;
}

function graphFlowTrim(text, max) {
  const chars = Array.from(String(text || '').replace(/\s+/g, ' ').trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

// What the view draws behind the dots: a shaded frame and a heading for each column (with lanes the
// lanes' frames instead of the columns'), the strip's frame and heading, and a header for each lane.
// Plain data, in the Graph's world. A header is { id, x, y, tier, text, title, icon }: `id` is the
// lane's card, `text` leads with the tier name and reads `#id title`, the lane's cards and its ready
// cards, `icon` the type's mark ({ d, color }) or null. What only the model knows comes from the
// optional `look`: titleOf(id), tipOf(id) for the header's tip, markOf(id) for the icon.
function graphFlowMarks(flow, look) {
  const rects = [];
  const texts = [];
  const heads = [];
  const lk = look || {};
  const laned = flow.lanes.some((l) => l.header);
  flow.columns.forEach((c) => {
    if (!laned) rects.push({ x: c.x, y: c.y, w: c.w, h: c.h, cls: `graph-flow-col${c.index % 2 ? ' graph-flow-col-alt' : ''}${c.faded ? ' graph-flow-faded' : ''}` });
    texts.push({ x: c.x + c.w / 2, y: c.y - 12, anchor: 'middle', text: `${c.label} · ${c.count}`, cls: `graph-flow-colhead${c.faded ? ' graph-flow-faded' : ''}` });
  });
  for (const lane of flow.lanes) {
    if (!lane.header) continue;
    const h = lane.header;
    const title = lk.titleOf ? graphFlowTrim(lk.titleOf(h.id), GRAPH_FLOW_GEO.TITLE_MAX) : '';
    rects.push({ x: lane.x, y: lane.y, w: lane.w, h: lane.h, cls: 'graph-flow-lane' });
    heads.push({
      id: h.id,
      x: lane.x + 10,
      y: lane.y + 19,
      tier: h.tier,
      text: `${h.tier ? `${h.tier} · ` : ''}#${h.id}${title ? ` ${title}` : ''} · ${graphFlowCards(h.count)} · ${h.ready} ready`,
      title: lk.tipOf ? lk.tipOf(h.id) : `#${h.id}`,
      icon: lk.markOf ? lk.markOf(h.id) || null : null,
    });
  }
  if (flow.strip) {
    const s = flow.strip;
    rects.push({ x: s.x, y: s.y, w: s.w, h: s.h, cls: 'graph-flow-strip' });
    texts.push({ x: s.x + 10, y: s.y + 19, anchor: 'start', text: `${s.label} · ${graphFlowCards(s.count)}`, cls: 'graph-flow-striphead' });
  }
  return { rects, texts, heads };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GRAPH_FLOW_DEPS, GRAPH_FLOW_GEO,
    GRAPH_FLOW_DEFAULT_DEPS, GRAPH_FLOW_DEFAULT_LANES, GRAPH_FLOW_DEFAULT_PARENTS, graphFlowMergeDeps, graphFlowLanesFromText, graphFlowLanesText, graphFlowParentsFromText, graphFlowParentsText, graphFlowLink, graphFlowSetParams, graphFlowDropParams,
    graphFlowPlace, graphFlowPath, graphFlowMarks,
  };
} else {
  window.GRAPH_FLOW_DEPS = GRAPH_FLOW_DEPS;
  window.GRAPH_FLOW_GEO = GRAPH_FLOW_GEO;
  window.GRAPH_FLOW_DEFAULT_DEPS = GRAPH_FLOW_DEFAULT_DEPS;
  window.GRAPH_FLOW_DEFAULT_LANES = GRAPH_FLOW_DEFAULT_LANES;
  window.graphFlowMergeDeps = graphFlowMergeDeps;
  window.graphFlowLanesFromText = graphFlowLanesFromText;
  window.graphFlowLanesText = graphFlowLanesText;
  window.GRAPH_FLOW_DEFAULT_PARENTS = GRAPH_FLOW_DEFAULT_PARENTS;
  window.graphFlowParentsFromText = graphFlowParentsFromText;
  window.graphFlowParentsText = graphFlowParentsText;
  window.graphFlowLink = graphFlowLink;
  window.graphFlowSetParams = graphFlowSetParams;
  window.graphFlowDropParams = graphFlowDropParams;
  window.graphFlowPlace = graphFlowPlace;
  window.graphFlowPath = graphFlowPath;
  window.graphFlowMarks = graphFlowMarks;
}
