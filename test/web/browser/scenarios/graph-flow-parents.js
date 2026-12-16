'use strict';
// The Graph's Flow with its Parents switch, on the plan board. Parents sits beside Dependencies and Lanes, off at
// first. On, a parent link joins a child to its parent and reads child to parent ("the parent finishes after the
// child"): the parent stands right of its children, an arrow in the parents' grey (dashed finer than a dependency, with
// an arrowhead of its own) runs from each last child to it, and a card with a parent link and no dependency leaves
// the strip, which then reads "no link either way". What is ready does not change. With Lanes on, a card that
// heads a lane stands as a dot at the right end of its own lane, and its header counts the cards of the lane without
// that dot; its ready count is what it is with the switch off. The switch is kept for the board, carried in the address as parents=0|1 and works on the phone's sheet.
//
// The plan board's parent links, child to parent: 2>1 3>1 4>1 5>1 6>1, 7>2, 8>2, 22>7, 23>22, 25>22, 24>23. The
// dependencies are 4 for 3; 6 for 2, 3 and 5; 8 for 7; 27 for 5. Only the last children have an arrow: 4 and 6 for
// card 1 (card 3 and card 5 lead to 4 and 6; card 2 leads to 6), 8 for card 2, 22 for card 7, 23 and 25 for card 22 and
// 24 for card 23. Thirteen cards have no link either way. In all the columns are `nothing before it` 3, 5, 24, 25,
// then chain 1 to chain 7 with the parents standing one after another; frontier counts the steps before a card.
//
// test/web/browser-graph-flow-parents-scenario.test.js holds these lists to the Flow layout over the plan board's own
// cards, so a wrong expectation fails in the unit suite and not only in a browser.
//
// Page globals this scenario reads (listed in test/web/browser-globals.test.js): graphCur, selectedIds, hoveredId.

const CASES = {
  plan: {
    all: {
      heads: ['nothing before it · 4', 'chain 1 · 3', 'chain 2 · 1', 'chain 3 · 1', 'chain 4 · 1', 'chain 5 · 1', 'chain 6 · 1', 'chain 7 · 1', 'no link either way · 13 cards'],
      columns: [[3, 5, 24, 25], [4, 23, 27], [22], [7], [8], [2], [6], [1]],
    },
    frontier: {
      heads: ['done · 1', 'nothing left before it · 4', '1 step before it · 2', '2 steps before it · 1', '3 steps before it · 1', '4 steps before it · 1', '5 steps before it · 1', '6 steps before it · 1', '7 steps before it · 1', 'no link either way · 13 cards'],
      columns: [[5], [3, 24, 25, 27], [4, 23], [22], [7], [8], [2], [6], [1]],
    },
    strip: 13,
    arrows: ['22>7', '23>22', '24>23', '25>22', '4>1', '6>1', '8>2'],
    // The lanes in all, in outline order, each with the cards of its header (its head dot left out) and its ready cards (as with the switch off, a head dot counted in the lane it belongs to without the switch).
    lanes: {
      ids: [[1, 3, 4, 5, 6], [2, 8], [7], [22, 23, 24, 25], [27]],
      counts: ['4 cards · 2 ready', '1 card · 1 ready', '0 cards · 0 ready', '3 cards · 0 ready', '1 card · 1 ready'],
      kids: { 1: [3, 4, 5, 6], 2: [8], 7: [], 22: [23, 25] },
    },
    lone: { card: 1, lit: [1, 2, 3, 4, 5, 6], parentLit: ['4>1', '6>1'] },
    // Card 6 waits for card 1 as well: its parent link would make a loop, so it is left out and the dependency stays.
    loopWait: { card: 6, waits: [2, 3, 5, 1], wasWaits: [2, 3, 5], kept: ['4>1'], left: '6>1' },
  },
};

const PANEL = '#graph-view .view-panel';
const KIND = (k) => `#graph-view .graph-kind-btn[data-graph-kind=${k}]`;
const SWITCH = (key, v) => `#graph-view .graph-option-btn[data-key=${key}][data-val=${v}]`;
const frames = `new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))`;
const NODE = `#graph-view .graph-node:not(.graph-flow-lane-head)`;
const HEADS = `[...document.querySelectorAll('#graph-view .graph-flow-colhead, #graph-view .graph-flow-striphead')].map((t)=>t.textContent)`;
const LANE_TEXTS = `[...document.querySelectorAll('#graph-view .graph-flow-lane-head')].map((h)=>h.querySelector('.graph-flow-lanehead-text').textContent)`;
const AT = `const at=(n)=>{const m=/translate\\(([-\\d.e]+) ([-\\d.e]+)\\)/.exec(n.getAttribute('transform')||'');return m?{x:Number(m[1]),y:Number(m[2])}:null};`;
const COLUMNS = `(()=>{${AT}const dots=[...document.querySelectorAll('${NODE}')].map((n)=>({id:Number(n.dataset.id),...at(n)}));`
  + `return [...document.querySelectorAll('#graph-view .graph-flow-col')].map((r)=>{const x=Number(r.getAttribute('x')),w=Number(r.getAttribute('width')),y=Number(r.getAttribute('y')),h=Number(r.getAttribute('height'));`
  + `return dots.filter((d)=>d.x>x&&d.x<x+w&&d.y>y&&d.y<y+h).map((d)=>d.id).sort((a,b)=>a-b)})})()`;
// The lanes as the page drew them: the dots inside each frame, top to bottom, and the x of every dot.
const LANE_FRAMES = `(()=>{${AT}const dots=[...document.querySelectorAll('${NODE}')].map((n)=>({id:Number(n.dataset.id),...at(n)}));`
  + `const lanes=[...document.querySelectorAll('#graph-view .graph-flow-lane')].map((r)=>{const x=Number(r.getAttribute('x')),w=Number(r.getAttribute('width')),y=Number(r.getAttribute('y')),h=Number(r.getAttribute('height'));`
  + `return dots.filter((d)=>d.x>x&&d.x<x+w&&d.y>y&&d.y<y+h).map((d)=>d.id).sort((a,b)=>a-b)});`
  + `return {lanes,x:Object.fromEntries(dots.map((d)=>[d.id,d.x]))}})()`;
// The parent arrows as the page draws them: from>to, whether the path leaves the child and ends left of the parent's dot,
// its head, its look as computed, and the look of the head's own marker.
const PARENT_ARROWS = `(()=>{${AT}const pos=(id)=>at(document.querySelector('${NODE}[data-id="'+id+'"]'));`
  + `const els=[...document.querySelectorAll('#graph-view .graph-link')];const wait=document.querySelector('#graph-view .graph-link-wait');`
  + `const dash=(e)=>(getComputedStyle(e).strokeDasharray.match(/[\\d.]+/g)||[]).map(Number);const head=document.querySelector('#graph-view .graph-arrow-parent');`
  + `return graphCur.plan.links.map((l,i)=>({l,el:els[i]})).filter((p)=>p.l.kind==='parent').map(({l,el})=>{const a=pos(l.from),b=pos(l.to);const nums=el.getAttribute('d').match(/-?\\d+(?:\\.\\d+)?/g).map(Number);`
  + `const cs=getComputedStyle(el);return {pair:l.from+'>'+l.to,marker:el.getAttribute('marker-end'),leaves:Math.abs(nums[0]-a.x)<0.1&&Math.abs(nums[1]-a.y)<0.1,arrives:nums[nums.length-2]<b.x&&nums[nums.length-2]>b.x-40&&Math.abs(nums[nums.length-1]-b.y)<0.1,`
  + `dash:dash(el),waitDash:wait?dash(wait):null,stroke:cs.stroke,waitStroke:wait?getComputedStyle(wait).stroke:null,headFill:head?getComputedStyle(head).fill:null}}).sort((p,q)=>p.pair<q.pair?-1:1)})()`;
const WAIT_PAIRS = `graphCur.plan.links.filter((l)=>l.kind==='wait').map((l)=>l.from+'>'+l.to).sort()`;
const PARENT_PAIRS = `graphCur.plan.links.filter((l)=>l.kind==='parent').map((l)=>l.from+'>'+l.to).sort()`;
const LIT = `[...document.querySelectorAll('${NODE}.graph-near')].map((n)=>Number(n.dataset.id)).sort((a,b)=>a-b)`;
const LIT_PARENT = `[...document.querySelectorAll('#graph-view .graph-link-parent.graph-near')].map((e)=>{const l=graphCur.plan.links[[...document.querySelectorAll('#graph-view .graph-link')].indexOf(e)];return l.from+'>'+l.to}).sort()`;
const DIMMED = `document.querySelector('#graph-view .graph-canvas').classList.contains('graph-dim')`;
const pressed = (sel) => `(()=>{const b=document.querySelector('${sel}');return !!b&&b.getAttribute('aria-pressed')==='true'})()`;
const kindIs = (k) => `graphCur.kind==='${k}'&&document.querySelectorAll('${NODE}').length>0`;
const STORED = (feature) => `(()=>{const k=Object.keys(localStorage).filter((x)=>x.endsWith('.graph.${feature}'));return k.length===1?localStorage.getItem(k[0]):null})()`;
const SEARCH = `location.search`;
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const setWaits = (id, waits) => `fetch('/api/cards/${id}',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({waiting_for:${JSON.stringify(waits)}})}).then((r)=>r.status)`;

const { openPanel, forgetPanelChoice } = require('../panel');

module.exports = {
  name: 'graph-flow-parents',
  board: 'plan',
  timeoutMs: 120000,
  CASES,
  async run(page) {
    const { ev, send, open, waitFor, centre, click, check, shot } = page;
    const plan = CASES.plan;

    const load = async (url) => {
      await ev('window.__stale=true');
      await open(url, 'plan');
      return waitFor('!window.__stale', 10000);
    };
    const pressOn = async (sel) => {
      const p = await centre(sel);
      if (!p) throw new Error(`nothing matches ${sel}`);
      await click(p.x, p.y);
    };
    const flowDrawn = (deps) => waitFor(`${kindIs('flow')}&&${pressed(KIND('flow'))}&&${pressed(SWITCH('deps', deps))}`, 10000);
    const settled = (heads) => waitFor(`JSON.stringify(${HEADS})===${JSON.stringify(JSON.stringify(heads))}`, 8000);
    const parentPairs = () => ev(PARENT_PAIRS);
    const parentsAre = (pairs) => waitFor(`JSON.stringify(${PARENT_PAIRS})===${JSON.stringify(JSON.stringify(pairs))}`, 8000);
    const dotPoint = (id) => ev(`(()=>{const dot=document.querySelector('${NODE}[data-id="${id}"] .graph-dot');if(!dot)return null;const r=dot.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return hit&&hit.closest('${NODE}')&&hit.closest('${NODE}').dataset.id==='${id}'?{x,y}:null})()`);
    const park = async () => {
      const r = await ev(`(()=>{const r=document.querySelector('#graph-view .graph-canvas').getBoundingClientRect();return {x:r.right-14,y:r.bottom-14}})()`);
      await page.mouse('mouseMoved', r.x, r.y);
      return waitFor(`hoveredId===null`);
    };
    const clearSelection = async () => {
      for (let i = 0; i < 4 && (await ev('selectedIds.size')) > 0; i++) { await page.key('Escape'); await ev(frames); }
      return waitFor('selectedIds.size===0');
    };
    const flowLink = (parents, extra = 'deps=all&lanes=0') => `/?view=graph&graph=flow&${extra}&parents=${parents}`;

    // --- off at first: the Flow as it was ----------------------------------------------------------------------
    check('plan: a link with parents=0 opens the Flow with the switch beside Dependencies and Lanes, off pressed, and no parent arrow',
      await load(flowLink(0)) && await openPanel(page) && await flowDrawn('all')
        && await ev(`JSON.stringify([...document.querySelectorAll('${PANEL} .graph-flow-options .graph-option-label')].map((l)=>l.textContent))`) === '["Dependencies","Lanes","Parents"]'
        && await ev(`JSON.stringify([...document.querySelectorAll('${PANEL} .graph-option-btn[data-key=parents]')].map((b)=>[b.textContent,b.getAttribute('aria-pressed')]))`) === '[["off","true"],["on","false"]]'
        && await parentPairs().then((p) => p.length === 0) && await ev(`document.querySelectorAll('#graph-view .graph-link-parent').length`) === 0);
    check('plan: with it off the columns are the dependencies\' alone, and a parent heads no column', await settled(['waits for nothing · 4', 'chain 1 · 4', 'no dependency either way · 18 cards']));
    check('plan: the switch\'s buttons keep the selection and do not hold the poll', await ev(`[...document.querySelectorAll('${PANEL} .graph-option-btn[data-key=parents]')].every((b)=>b.hasAttribute('data-keeps-selection')&&!b.hasAttribute('data-holds-poll'))`));
    check('plan: the address says parents=0 and nothing is kept for the switch yet', await waitFor(`/[?&]parents=0(&|$)/.test(${SEARCH})`) && await ev(STORED('parents')) === null, await ev(SEARCH));

    // --- on: the parent stands after its children, the last children point to it ---------------------------------------
    await pressOn(SWITCH('parents', 'on'));
    check('plan: a press on on draws an arrow from each last child to its parent, and no more',
      await waitFor(`${pressed(SWITCH('parents', 'on'))}`) && await parentsAre([...plan.arrows].sort()), { pairs: await parentPairs() });
    check('plan: the headings and the columns stand by the dependencies and the parent links, the parent right of its children',
      await settled(plan.all.heads) && sameList(await ev(COLUMNS), plan.all.columns), { heads: await ev(HEADS), columns: await ev(COLUMNS) });
    check('plan: the cards with a parent link and no dependency leave the strip: thirteen are left, under "no link either way"', await ev(HEADS).then((h) => h.at(-1) === `no link either way · ${plan.strip} cards`));
    check('plan: the board keeps the switch and the address says parents=1', await ev(STORED('parents')) === '1' && await waitFor(`/[?&]parents=1(&|$)/.test(${SEARCH})`), await ev(SEARCH));
    const arrows = await ev(PARENT_ARROWS);
    check('plan: each parent arrow leaves its child and ends at the left of its parent, with the parent head',
      arrows.length === plan.arrows.length && arrows.every((a) => a.leaves && a.arrives && a.marker === 'url(#graph-arrow-head-parent)'), arrows);
    check('plan: they are dashed finer than a dependency and drawn in a grey of their own, the head in that grey',
      arrows.every((a) => a.dash.length > 0 && a.waitDash && Math.max(...a.dash) < Math.max(...a.waitDash) && a.stroke !== a.waitStroke && a.headFill !== null && a.headFill !== 'none'), arrows[0]);
    check('plan: the dependencies stay as they were: dashed orange with their own head',
      sameList(await ev(WAIT_PAIRS), ['2>6', '3>4', '3>6', '5>27', '5>6', '7>8']) && await ev(`[...document.querySelectorAll('#graph-view .graph-link-wait')].every((e)=>e.getAttribute('marker-end')==='url(#graph-arrow-head)')`));
    await shot('graph-flow-parents');

    // --- frontier: the steps before a card, and a done child holds nothing up --------------------------------------------
    await pressOn(SWITCH('deps', 'frontier'));
    check('plan: frontier says "nothing left before it", "1 step before it" and on, and the same arrows are drawn',
      await flowDrawn('frontier') && await settled(plan.frontier.heads) && sameList(await ev(COLUMNS), plan.frontier.columns) && sameList(await parentPairs(), [...plan.arrows].sort()),
      { heads: await ev(HEADS), columns: await ev(COLUMNS) });

    // --- the lanes: a lane's card is a dot at the right end of its own lane ----------------------------------------------
    await pressOn(SWITCH('deps', 'all'));
    await flowDrawn('all');
    await pressOn(SWITCH('lanes', 'on'));
    check('plan: with Lanes on each header counts the cards of its lane without the dot of its own card, and the ready cards as with the switch off',
      await waitFor(`${pressed(SWITCH('lanes', 'on'))}&&document.querySelectorAll('#graph-view .graph-flow-lane-head').length===${plan.lanes.counts.length}`, 10000)
        && sameList((await ev(LANE_TEXTS)).map((t) => t.replace(/^.* · (\d+ cards? · \d+ ready)$/, '$1')), plan.lanes.counts), await ev(LANE_TEXTS));
    const frames2 = await ev(LANE_FRAMES);
    check('plan: a lane holds its cards and its own card, which stands right of the others and after the cards that point to it',
      sameList(frames2.lanes, plan.lanes.ids)
        && Object.entries(plan.lanes.kids).every(([id, kids]) => kids.every((k) => frames2.x[id] > frames2.x[k])), frames2);
    check('plan: each of the four lane cards has one dot, inside its own lane frame', await ev(`[1,2,7,22].every((id)=>document.querySelectorAll('${NODE}[data-id="'+id+'"]').length===1)`));
    check('plan: the parent arrows are drawn with the lanes too, the same seven', sameList(await parentPairs(), [...plan.arrows].sort()));
    await park();
    await shot('graph-flow-parents-lanes');
    await pressOn(SWITCH('lanes', 'off'));
    await waitFor(`${pressed(SWITCH('lanes', 'off'))}&&document.querySelectorAll('#graph-view .graph-flow-lane-head').length===0`, 10000);

    // --- lighting ------------------------------------------------------------------------------------------------------------
    const p = await dotPoint(plan.lone.card);
    if (!p) throw new Error(`no clickable point on the dot of card ${plan.lone.card}`);
    await click(p.x, p.y);
    check('plan: a click on the parent lights it with its children and the arrows that join them, the others dimmed',
      await waitFor(`${DIMMED}&&JSON.stringify(${LIT})===${JSON.stringify(JSON.stringify(plan.lone.lit))}`) && sameList(await ev(LIT_PARENT), plan.lone.parentLit), { lit: await ev(LIT), parent: await ev(LIT_PARENT) });
    await clearSelection();
    await park();

    // --- a child that waits for its own parent --------------------------------------------------------------------------------
    const lw = plan.loopWait;
    check('plan: card 6 is made to wait for its own parent, through the board\'s API', await ev(setWaits(lw.card, lw.waits)) === 200);
    await load(flowLink(1, 'deps=frontier&lanes=0'));
    check('plan: its dependency is drawn and its parent link is left out, and no loop column appears',
      await flowDrawn('frontier') && await waitFor(`${WAIT_PAIRS}.includes('1>${lw.card}')`, 8000) && !(await parentPairs()).includes(lw.left) && (await parentPairs()).includes(lw.kept[0])
        && !(await ev(HEADS)).some((h) => /^loop/.test(h)), { pairs: await parentPairs(), heads: await ev(HEADS) });
    await ev(setWaits(lw.card, lw.wasWaits));

    // --- remembered, and the address ---------------------------------------------------------------------------------------------
    await pressOn(KIND('hierarchy'));
    check('plan: the Hierarchy takes parents out of the address and draws its own parent lines', await waitFor(`${kindIs('hierarchy')}&&!/[?&]parents=/.test(${SEARCH})&&document.querySelectorAll('#graph-view .graph-link-parent').length>0`, 10000), await ev(SEARCH));
    await pressOn(KIND('flow'));
    check('plan: the Flow brings it back as it was, on the frontier the link had', await flowDrawn('frontier') && await waitFor(`/[?&]parents=1(&|$)/.test(${SEARCH})`) && await parentsAre([...plan.arrows].sort()));

    check('plan: a reload with no parameters keeps the switch on for the board and the address says so', await load('/?view=graph') && await flowDrawn('all') && await parentsAre([...plan.arrows].sort())
      && await waitFor(`/[?&]parents=1(&|$)/.test(${SEARCH})`), await ev(SEARCH));
    check('plan: a link with parents=0 opens it off, whatever the board kept, for that load only', await load(flowLink(0)) && await flowDrawn('all') && await parentsAre([]) && await ev(STORED('parents')) === '1');
    check('plan: a link with a value it does not know leaves the board its own', await load('/?view=graph&graph=flow&deps=all&lanes=0&parents=maybe') && await flowDrawn('all') && await parentsAre([...plan.arrows].sort()));

    // --- the phone's bottom sheet ------------------------------------------------------------------------------------------------
    await forgetPanelChoice(page);
    await send('Emulation.setDeviceMetricsOverride', { width: 400, height: 900, deviceScaleFactor: 1, mobile: false });
    check('plan: at phone width a link opens the Flow with the panel closed and no parent arrow', await load(flowLink(0)) && await waitFor(`${kindIs('flow')}&&!document.querySelector('${PANEL}')`, 10000) && (await parentPairs()).length === 0);
    await pressOn('#graph-view .view-panel-toggle');
    check('plan: the sheet offers the Parents switch beside the others, as a sheet over the Graph',
      await waitFor(`!!document.querySelector('${PANEL}')`) && await ev(`(()=>{const pn=document.querySelector('${PANEL}');return getComputedStyle(pn).position==='absolute'&&!!pn.querySelector('.graph-option-btn[data-key=parents][data-val=on]')&&pn.querySelectorAll('.graph-flow-options .graph-option-label').length===3})()`));
    await pressOn(`${PANEL} .graph-option-btn[data-key=parents][data-val=on]`);
    check('plan: a press on on in the sheet draws the parent arrows and writes the address', await waitFor(`${pressed(SWITCH('parents', 'on'))}&&/[?&]parents=1(&|$)/.test(${SEARCH})`, 10000) && await parentsAre([...plan.arrows].sort()), { pairs: await parentPairs() });
    await shot('graph-flow-parents-sheet');
    await pressOn(`${PANEL} .graph-option-btn[data-key=parents][data-val=off]`);
    check('plan: a press on off in the sheet takes them away', await waitFor(`${pressed(SWITCH('parents', 'off'))}`, 10000) && await parentsAre([]));
    check('plan: the sheet adds no sideways scroll to the view', await ev(`(()=>{const v=document.querySelector('#graph-view');return v.scrollWidth-v.clientWidth<=1})()`));
    await send('Emulation.setDeviceMetricsOverride', { width: 1800, height: 1000, deviceScaleFactor: 1, mobile: false });
    await ev(frames);
  },
};
