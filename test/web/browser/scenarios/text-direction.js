'use strict';
// Right-to-left user text, on the rtl board (the fixture board plus card 30, an Arabic card with an
// Arabic title, review, tag and body). Each piece of user text takes its direction from its own
// words: the Arabic tile title and the detail title sit at the right edge with "(PR #12)" to the left
// of the Arabic words, the review value draws in the mono stack led by the joining face, an Arabic
// paragraph, list, table and quote run right to left (markers, first column and rail on the right),
// and an English paragraph and the code block stay left to right. An English card (card 1) keeps
// its heading and body on the left. Geometry is read from the page (Range rectangles), never from
// pixels, so the checks hold on any machine's fonts. Whether the joining face itself was found
// depends on the machine's fonts, so its width check runs only where the face loaded.

const PROBE = `window.__dir = window.__dir || {
  box(el) { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); },
  part(el, sub) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const at = n.data.indexOf(sub);
      if (at !== -1) { const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + sub.length); return r.getBoundingClientRect(); }
    }
    return null;
  },
  // The text hugs the element's right edge (start of a right-to-left line) or its left edge.
  side(el) { const t = this.box(el), b = el.getBoundingClientRect(); const pr = parseFloat(getComputedStyle(el).paddingRight) || 0, pl = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    if (Math.abs(b.right - pr - t.right) <= 1.5 && t.left - (b.left + pl) > 4) return 'right';
    if (Math.abs(t.left - b.left - pl) <= 1.5) return 'left';
    return 'other'; },
  // "(PR #12)" sits to the left of the Arabic words: the order a right-to-left paragraph reads in.
  rtlOrder(el, arabic) { const a = this.part(el, arabic), l = this.part(el, '(PR #12)'); return !!a && !!l && l.right <= a.left + 0.5; },
};`;

module.exports = {
  name: 'text-direction',
  board: 'rtl',
  timeoutMs: 60000,
  async run(page) {
    const { ev, open, waitFor, check, shot } = page;
    const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;

    // --- the Board tile -------------------------------------------------------------------------------------------------------------
    await open('/?view=board');
    check('text-direction: the board is drawn', await waitFor(`!!${q('#board .card-el[data-id="30"] .card-title')}`, 10000));
    await ev(PROBE);
    const tile = q('#board .card-el[data-id="30"] .card-title');
    check('text-direction: the Arabic tile title sits at the right of its tile', await ev(`__dir.side(${tile})==='right'`), await ev(`JSON.stringify([__dir.box(${tile}), ${tile}.getBoundingClientRect()])`));
    check('text-direction: and reads right to left, "(PR #12)" left of the Arabic words', await ev(`__dir.rtlOrder(${tile}, 'مرحبا')`));
    check('text-direction: an English tile title stays at the left', await ev(`__dir.side(${q('#board .card-el[data-id="1"] .card-title')})==='left'`));

    // --- the card details -----------------------------------------------------------------------------------------------------------
    await open('/?card=30');
    check('text-direction: card 30 opens with its body drawn', await waitFor(`!!${q('#detail-body table')}`, 10000));
    await ev(PROBE);
    const h2 = q('#detail-title');
    check('text-direction: the id rides its own left-to-right isolate, and the title follows it', await ev(`${q('#detail-title-id')}.textContent==='#30'&&${q('#detail-title-id')}.dir==='ltr'&&${h2}.textContent==='#30 مرحبا بالعالم (PR #12)'`), await ev(`${h2}.textContent`));
    check('text-direction: the Arabic heading starts at the right, the id first', await ev(`__dir.side(${h2})==='right'&&__dir.part(${h2},'#30').left>__dir.part(${h2},'مرحبا').right`));
    check('text-direction: and reads right to left', await ev(`__dir.rtlOrder(${h2}, 'مرحبا')`));

    const review = `[...document.querySelectorAll('#detail-frontmatter tr')].find((tr)=>tr.querySelector('.fm-key').textContent==='review').querySelector('.fm-value')`;
    check('text-direction: the review value reads right to left inside its row', await ev(`__dir.rtlOrder(${review}, 'راجع الملخص')`));
    check('text-direction: the review value is drawn in the mono stack led by the joining face', await ev(`getComputedStyle(${review}).fontFamily.startsWith('"Kanban Joining"')`), await ev(`getComputedStyle(${review}).fontFamily`));
    check('text-direction: the review value has no letter-spacing', await ev(`getComputedStyle(${review}.firstElementChild).letterSpacing==='normal'`));
    const joining = await ev(`(async()=>{await document.fonts.ready;const f=[...document.fonts].find((x)=>x.family.replace(/"/g,'')==='Kanban Joining');return f?f.status:'absent'})()`);
    if (joining === 'loaded') {
      // The same words in the mono stack without the joining face: a fixed cell per letter, so wider.
      const widths = await ev(`(()=>{const s=${review}.firstElementChild;const p=document.createElement('span');p.textContent=s.textContent;p.style.fontFamily='ui-monospace,"Cascadia Mono",Consolas,"SF Mono",Menlo,monospace';p.style.fontSize=getComputedStyle(s).fontSize;p.style.whiteSpace='nowrap';p.style.position='absolute';document.body.appendChild(p);const w=[s.getBoundingClientRect().width,p.getBoundingClientRect().width];p.remove();return w})()`);
      check('text-direction: where the joining face loaded, the Arabic is drawn narrower than one mono cell a letter', widths[0] < widths[1] * 0.9, JSON.stringify(widths));
    }

    const p = (n) => `document.querySelectorAll('#detail-body > p')[${n}]`;
    check('text-direction: the Arabic paragraph starts at the right and reads right to left', await ev(`__dir.side(${p(0)})==='right'&&__dir.rtlOrder(${p(0)}, 'مرحبا')`));
    check('text-direction: the English paragraph stays at the left', await ev(`__dir.side(${p(1)})==='left'`));
    check('text-direction: the Arabic list runs right to left, its items at the right', await ev(`${q('#detail-body ul')}.dir==='auto'&&getComputedStyle(${q('#detail-body ul')}).direction==='rtl'&&__dir.side(${q('#detail-body ul li')})==='right'`));
    check('text-direction: the Arabic table puts its first column on the right', await ev(`(()=>{const w=${q('#detail-body .md-table')},th=w.querySelector('th');return getComputedStyle(w).direction==='rtl'&&Math.abs(th.getBoundingClientRect().right-w.getBoundingClientRect().right)<=1.5})()`));
    check('text-direction: the Arabic quote draws its rail on the right', await ev(`(()=>{const s=getComputedStyle(${q('#detail-body blockquote')});return s.direction==='rtl'&&s.borderRightWidth==='3px'&&s.borderLeftWidth==='0px'})()`));
    check('text-direction: the code block stays left to right', await ev(`getComputedStyle(${q('#detail-body .md-code pre')}).direction==='ltr'&&getComputedStyle(${q('#detail-body .md-code')}).direction==='ltr'`));
    await shot('text-direction-detail');

    // --- an English card keeps its layout -------------------------------------------------------------------------------------------
    await open('/?card=1');
    check('text-direction: card 1 opens', await waitFor(`${q('#detail-title-id')}.textContent==='#1'`, 10000));
    await ev(PROBE);
    check('text-direction: an English heading stays at the left', await ev(`__dir.side(${h2})==='left'`));
    check('text-direction: and its body paragraphs too', await ev(`[...document.querySelectorAll('#detail-body p')].every((e)=>__dir.side(e)==='left')`));
  },
};
