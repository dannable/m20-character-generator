// The Web (WEB-PLAN-2026-12-04.md, step 2): the setting as one map of
// factions, NPCs, places, threads and player characters, with a side panel for
// whatever is selected. Builds on WebModel (setting-web-model.js) and the
// workspace's own editors. Depends on globals from app.js ($, $$, escHtml, toast).
Object.assign(SettingUI, {
  // Map state survives re-renders of the workspace
  _webState() {
    const sk = this._chron ? `${this._c.id}:chronicle:${this._chron.chronicle.id}` : this._c.id;   // a chronicle map keeps its own state
    if (!this._web || this._web.sid !== sk) {
      this._web = { sid: sk, pos: null, scale: 0.8, tx: 0, ty: 0, fitted: false, sel: null, focus: true,
        filter: WebModel.defaultFilter(), panel: null, undo: [], redo: [], showFilters: false, focusKey: null, trail: [],
        scope: '', ghost: new Map() };
    }
    return this._web;
  },
  _webGraph() { return this._chron ? this._chronGraph() : WebModel.build(this._d); },   // chronicle-map.js
  _webLayoutUrl() { return this._chron ? `/api/chronicles/${this._chron.chronicle.id}/map/${this._c.id}/layout` : `${this._base()}/layout`; },
  _webNodeName(key) { const n = this._webAll?.byKey.get(key); return n ? n.name : '?'; },
  _portraitUrl(kind, id) {
    const p = (this._d.portraits || []).find(x => x.kind === kind && x.id === id);
    return p ? `${this._base()}/portraits/${kind}/${id}?v=${p.v}` : '';
  },

  // ── The tab ───────────────────────────────────────────────────────────────
  _webHTML() {
    const W = this._webState();
    if (W.asPc && !this._webRO) return this._webSeeAsHTML();   // setting-web-view.js
    this._webPhone = this._webIsPhone();
    if (this._webPhone) return this._webPhoneHTML();
    const f = W.filter, n = this._d, ro = !!this._webRO;
    const lines = SettingData.LINE_ORDER.filter(l => [...n.factions, ...n.cast, ...(n.places || [])].some(x => x.line === l));
    const allTags = [...new Set([...n.factions, ...n.cast, ...(n.places || []), ...(n.threads || [])].flatMap(x => x.tags || []))].sort();
    const chk = (k, label) => `<label class="web-check"><input type="checkbox" data-show="${k}"${f.show[k] !== false ? ' checked' : ''}> ${label}</label>`;
    return `
      <div class="web-wrap${W.sel || W.panel ? ' has-sel' : ''}${ro ? ' is-view' : ''}" id="web-wrap">
        <div class="web-main">
          <div class="web-toolbar" role="toolbar" aria-label="Map tools">
            ${ro ? '' : `<div class="web-add">
              <button class="btn-primary btn-sm" id="web-add" aria-haspopup="menu" aria-expanded="false">＋ Add</button>
              <div class="web-menu" id="web-add-menu" role="menu" hidden>
                ${['faction', 'cast', 'place', 'thread'].map(k => `<button role="menuitem" class="btn-ghost btn-sm" data-add="${k}">${WebModel.KINDS[k]}</button>`).join('')}
                <span class="web-menu-sep" role="separator"></span>
                <button role="menuitem" class="btn-ghost btn-sm" data-add="cast" data-random>Random NPC</button>
                <button role="menuitem" class="btn-ghost btn-sm" data-add="place" data-random>Random place</button>
              </div>
            </div>`}
            <input type="search" class="form-input web-search" id="web-q" placeholder="Find on the map" aria-label="Find on the map" value="${escHtml(f.q)}">
            <button class="btn-secondary btn-sm${W.showFilters ? ' is-on' : ''}" id="web-filter-btn" aria-expanded="${W.showFilters}" aria-controls="web-filters">Filters${this._webFilterCount() ? ` (${this._webFilterCount()})` : ''}</button>
            <label class="web-check web-focus-toggle" title="Dim everything not tied to the selection"><input type="checkbox" id="web-focus"${W.focus ? ' checked' : ''}> Focus</label>
            <span class="web-tool-sep" aria-hidden="true"></span>
            ${ro ? '' : `<button class="btn-ghost btn-sm" id="web-undo" title="Undo (Ctrl+Z)" aria-label="Undo"${W.undo.length ? '' : ' disabled'}>↶</button>
            <button class="btn-ghost btn-sm" id="web-redo" title="Redo (Ctrl+Y)" aria-label="Redo"${W.redo.length ? '' : ' disabled'}>↷</button>`}
            ${ro ? `<button class="btn-ghost btn-sm" id="web-tidy" title="Lay out the nodes you haven't placed yourself">Tidy</button>
            <button class="btn-ghost btn-sm" id="web-save-img" title="Save the map as a PNG image or a PDF">Save image…</button>` : `${this._webSeeAsOptions()}
            <div class="web-add web-more">
              <button class="btn-ghost btn-sm" id="web-more" aria-haspopup="menu" aria-expanded="false" aria-controls="web-more-menu">More ▾</button>
              <div class="web-menu" id="web-more-menu" role="menu" hidden>
                <button role="menuitem" class="btn-ghost btn-sm" id="web-tidy" title="Lay out the nodes you haven't placed yourself">Tidy</button>
                <button role="menuitem" class="btn-ghost btn-sm" id="web-save-img" title="Save the map as a PNG image or a PDF">Save image…</button>
                ${this._chron ? '' : `<span class="web-menu-sep" role="separator"></span>
                <button role="menuitem" class="btn-ghost btn-sm web-ctx-danger" id="web-clear" title="Empty whole parts of the Web at once">Clear…</button>`}
              </div>
            </div>`}
          </div>
          <div class="web-filters" id="web-filters"${W.showFilters ? '' : ' hidden'}>
            ${lines.length > 1 ? `<div class="web-filter-row"><span class="web-filter-h">Lines</span>${lines.map(l => `<button class="chip${f.lines.includes(l) ? ' is-on' : ''}" data-fline="${l}" aria-pressed="${f.lines.includes(l)}">${this._glyph(l)} ${escHtml(this._lineLabel(l))}</button>`).join('')}</div>` : ''}
            <div class="web-filter-row"><span class="web-filter-h">Show</span>${Object.entries(WebModel.KINDS).map(([k, label]) => `<button class="chip${f.kinds.includes(k) ? ' is-on' : ''}" data-fkind="${k}" aria-pressed="${f.kinds.includes(k)}">${label}s</button>`).join('')}</div>
            <div class="web-filter-row"><span class="web-filter-h">Ties</span>${chk('links', 'Links')}${ro ? '' : chk('standing', 'Faction standing')}${chk('structure', 'Membership and holdings')}${ro ? '' : chk('hidden', 'Storyteller-only links')}${chk('gone', ro ? 'Resolved threads' : 'The dead, archived and resolved')}</div>
            ${allTags.length ? `<div class="web-filter-row"><span class="web-filter-h">Tags</span>${allTags.map(t => `<button class="chip${f.tags.includes(t) ? ' is-on' : ''}" data-ftag="${escHtml(t)}" aria-pressed="${f.tags.includes(t)}">${escHtml(t)}</button>`).join('')}</div>` : ''}
            ${this._webFilterCount() ? '<button class="btn-ghost btn-sm" id="web-filter-clear">Clear filters</button>' : ''}
          </div>
          <div class="web-canvas" id="web-canvas">
            <svg id="web-svg" class="web-svg" role="group" aria-label="${escHtml(this._webMapLabel())}: drag to pan, scroll or pinch to zoom">
              <defs>${Object.keys(WebModel.CATS).map(c => `<marker id="web-arrow-${c}" class="web-arrow web-cat-${c}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>`).join('')}
                <clipPath id="web-portrait-clip" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>
              <g id="web-vp"><g id="web-frame"></g><g id="web-edges"></g><g id="web-labels"></g><g id="web-nodes"></g><g id="web-temp"></g></g>
            </svg>
            ${this._webCrumbsHTML()}
            <div class="web-empty" id="web-empty" hidden></div>
            <div class="web-zoom" aria-label="Zoom">
              <button class="btn-ghost btn-sm" id="web-zoom-in" aria-label="Zoom in">＋</button>
              <button class="btn-ghost btn-sm" id="web-zoom-out" aria-label="Zoom out">−</button>
              <button class="btn-ghost btn-sm web-zoom-fit" id="web-fit" title="Fit the map to the screen" aria-label="Fit the map to the screen">Fit</button>
            </div>
          </div>
        </div>
        <aside class="web-panel" id="web-panel" aria-label="Details"></aside>
      </div>`;
  },
  _webFilterCount() {
    const f = this._web?.filter; if (!f) return 0;
    return f.lines.length + f.kinds.length + f.tags.length + Object.values(f.show).filter(v => v === false).length;
  },

  _wireWeb() {
    const W = this._webState();
    if (W.asPc && !this._webRO) return this._wireWebSeeAs();
    this._webAll = this._webGraph();
    const first = !W.pos;
    if (first) {
      W.pos = new Map();
      for (const p of (this._chron ? this._chron.layout : this._d.layout) || []) W.pos.set(WebModel.key(p.kind, p.id), { x: p.x, y: p.y, vx: 0, vy: 0, pinned: !!p.pinned, w: p.w || 0, h: p.h || 0, scope: p.scope || '' });
    }
    // Forget positions of nodes that are gone
    for (const k of [...W.pos.keys()]) if (!this._webAll.byKey.has(k)) W.pos.delete(k);
    this._webLevels();   // setting-web-levels.js: which map, and what is on it
    this._webWatchWidth();
    if (this._webPhone) return this._wireWebPhone();   // setting-web-phone.js
    const fresh = this._webSeedLevel();
    this._webDraw();
    this._webWireToolbar();
    this._webWireCanvas();
    this._wireCrumbs();
    this._webPanel();
    if (fresh) this._webRun(fresh > 3 ? 320 : 120, true);
    else if (!W.fitted) this._webFit();
    else this._webView();
  },

  // ── Drawing ───────────────────────────────────────────────────────────────
  _webDraw() {
    const W = this._web;
    const g = this._webG = this._webLevelGraph();
    const empty = $('#web-empty');
    if (!this._webAll.nodes.length && this._webRO) {
      empty.hidden = false;
      empty.innerHTML = this._webViewEmptyHTML();
    } else if (!this._webAll.nodes.length) {
      empty.hidden = false;
      empty.innerHTML = `<p><strong>The map is empty.</strong> Add a faction, an NPC, a place or a thread with <strong>＋ Add</strong>, or double-click anywhere on the map.</p>
        <p class="setting-hint">The city wizard and "+ From a sourcebook" on the Factions tab fill it quickly.</p>`;
    } else if (W.scope && !g.real.length && !this._webFilterCount()) {
      empty.hidden = false; empty.innerHTML = this._webInnerEmptyHTML();
    } else if (!g.nodes.length) {
      empty.hidden = false; empty.innerHTML = '<p>Nothing matches the filters.</p>';
    } else empty.hidden = true;
    // Pairs with several edges curve apart
    const pairs = new Map();
    for (const e of g.edges) { const k = [e.a, e.b].sort().join('|'); if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(e); }
    for (const list of pairs.values()) list.forEach((e, i) => { e.bend = (i - (list.length - 1) / 2) * 34 * (e.a < e.b ? 1 : -1); });
    $('#web-edges').innerHTML = g.edges.map(e => `
      <g class="web-edge web-src-${e.src} web-cat-${e.cat}${e.hidden ? ' is-hidden' : ''}${e.value < 0 ? ' is-neg' : ''}${e.ghostOf ? ' is-out' : ''}" data-edge="${escHtml(e.key)}">
        <path class="web-edge-line" style="stroke-width:${e.src === 'structure' ? 1.4 : 1 + e.strength * 0.55}px"${e.directed ? ` marker-end="url(#web-arrow-${e.cat})"` : ''}/>
        <path class="web-edge-hit"/>
      </g>`).join('');
    $('#web-labels').innerHTML = g.edges.filter(e => e.src === 'link' || e.src === 'via').map(e => `
      <g class="web-label web-cat-${e.cat}${e.hidden ? ' is-hidden' : ''}${e.src === 'via' ? ' is-via' : ''}" data-edge="${escHtml(e.key)}"><rect rx="9" ry="9"/><text text-anchor="middle" dy="0.35em">${escHtml(this._webShort(e.label, e.src === 'via' ? 30 : 22))}</text>${e.src === 'via' ? `<title>${escHtml(this._webViaTitle(e))}</title>` : ''}</g>`).join('');
    $('#web-nodes').innerHTML = g.nodes.map(n => this._webNodeSVG(n)).join('');
    this._webFitText($('#web-nodes'));
    // Label widths, now the text exists
    $$('#web-labels .web-label').forEach(el => { const t = el.querySelector('text'), w = t.getComputedTextLength() + 16; el.querySelector('rect').setAttribute('width', w); el.querySelector('rect').setAttribute('height', 18); el.dataset.w = w; });
    this._webPositions();
    this._webClasses();
  },
  _webShort(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; },
  _webNodeSVG(n) {
    if (n.ghost) return this._webGhostSVG(n);   // setting-web-levels.js
    const p = this._web.pos.get(n.key), custom = !!(p && p.w > 0 && p.h > 0);
    const [w, h] = WebModel.sizeOf(n, p);
    const pic = this._portraitUrl(n.kind, n.id);
    const glyph = n.line ? (SettingData.LINES[n.line]?.glyph || '•') : n.kind === 'pc' ? '★' : n.kind === 'cabal' ? '⁂' : n.kind === 'thread' ? '✧' : '•';
    const r = Math.min(h / 2 - 8, 24), cx = -w / 2 + 8 + r, tx = cx + r + 8, room = Math.floor(w / 2 - 10 - tx);
    const status = n.status ? ` · ${n.status}` : '';
    const nLinks = this._webAll.edges.filter(e => e.a === n.key || e.b === n.key).length;
    return `<g class="web-node web-kind-${n.kind}${n.line ? ' setting-line-' + n.line : ''}${n.gone ? ' is-gone' : ''}" data-node="${escHtml(n.key)}" tabindex="0" role="button"
        data-h="${h}"${custom ? ' data-custom="1"' : ''}
        aria-label="${escHtml(`${n.name}, ${WebModel.KINDS[n.kind]}${n.sub && n.sub !== WebModel.KINDS[n.kind] ? ', ' + n.sub : ''}${status}. ${nLinks} tie${nLinks === 1 ? '' : 's'}.`)}">
      <title>${escHtml(n.name)}${n.sub ? ' · ' + escHtml(n.sub) : ''}${escHtml(status)}</title>
      <rect class="web-card" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${n.kind === 'cast' || n.kind === 'pc' ? Math.min(h / 2, 28) : 8}"/>
      <rect class="web-bar" x="${-w / 2}" y="${-h / 2 + 6}" width="3" height="${h - 12}" rx="1.5"/>
      <circle class="web-badge" cx="${cx}" cy="0" r="${r}"/>
      ${pic ? `<image href="${escHtml(pic)}" x="${cx - r}" y="${-r}" width="${2 * r}" height="${2 * r}" clip-path="url(#web-portrait-clip)" preserveAspectRatio="xMidYMid slice"/>`
            : `<text class="web-glyph" x="${cx}" y="0" text-anchor="middle" dy="0.35em">${glyph}</text>`}
      <text class="web-name" x="${tx}" y="-5" data-fit="${room}" data-wrap="1">${escHtml(n.name)}</text>
      <text class="web-sub" x="${tx}" y="13" data-fit="${room}">${escHtml(n.sub + status)}</text>
      ${this._webInnerBadgeSVG(n, w, h)}
    </g>`;
  },
  // Back to the kind's own size, keeping the card's top-left corner where it is
  _webResetSize(key) {
    const W = this._web, q = W.pos.get(key), n = this._webG?.byKey.get(key);
    if (!q || !n || !(q.w > 0)) return;
    const before = this._webSnapshot([key]), [w, h] = this._webCardSize(key), left = q.x - w / 2, top = q.y - h / 2;
    q.w = 0; q.h = 0;
    const [w2, h2] = WebModel.SIZE[n.kind];
    q.x = left + w2 / 2; q.y = top + h2 / 2;
    this._webRedrawNode(key); this._webPositions(); this._webClasses();
    this._webSaveLayout([key]); this._webPush('Resize', before);
    if (W.sel?.key === key) this._webPanel();
  },
  // The size a card is drawn at: its own (or its kind's), plus any room a
  // two-line name added
  _webCardSize(key) {
    const n = this._webAll?.byKey.get(key) || this._webG?.byKey.get(key);
    if (!n) return [200, 56];
    const [w, h] = WebModel.sizeOf(n, this._web.pos.get(key));
    return [w, h + (this._webGrow?.get(key) || 0)];
  },
  // Draw one card again (after a resize) and lay out its text
  _webRedrawNode(key) {
    const el = $(`#web-nodes [data-node="${CSS.escape(key)}"]`), n = this._webG?.byKey.get(key);
    if (!el || !n) return;
    const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    tmp.innerHTML = this._webNodeSVG(n);
    const fresh = tmp.firstElementChild;
    for (const c of el.classList) fresh.classList.add(c);   // keep is-sel, is-dim…
    el.replaceWith(fresh);
    this._webFitText(fresh.parentNode, [fresh]);
  },
  // Lay out each card's text in the room it has, measured in its own font (a
  // letter count can't know Cinzel's wide capitals). A name wraps at spaces
  // onto as many lines as the card holds (two on a card of the usual size,
  // which grows to fit them); only the last line is cut with "…". Results are
  // cached, and everything is measured again once the web fonts have loaded.
  _webFitText(root = document, nodes = null) {
    const cache = this._webFitCache || (this._webFitCache = new Map());
    const grow = this._webGrow || (this._webGrow = new Map());
    const NS = 'http://www.w3.org/2000/svg', LINE = 17, SUB = 18, PAD = 8;
    const width = (t, s) => { t.textContent = s; return t.getComputedTextLength(); };
    // The longest start of s that fits in max, with … if cut
    const cut = (t, s, max) => {
      if (!s || width(t, s) <= max) return s;
      let lo = 0, hi = s.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (width(t, s.slice(0, mid).trimEnd() + '…') <= max) lo = mid; else hi = mid - 1; }
      return s.slice(0, lo).trimEnd() + '…';
    };
    // Up to `most` lines, filled greedily word by word; the last takes the rest, cut
    const wrap = (t, s, max, most) => {
      if (!s || width(t, s) <= max || most < 2) return [cut(t, s, max)];
      const words = s.split(' '), lines = [];
      let i = 0;
      while (i < words.length && lines.length < most - 1) {
        let j = i + 1;
        while (j < words.length && width(t, words.slice(i, j + 1).join(' ')) <= max) j++;
        if (width(t, words.slice(i, j).join(' ')) > max) break;   // one word too long for a line: cut it below
        lines.push(words.slice(i, j).join(' ')); i = j;
      }
      if (i < words.length) lines.push(cut(t, words.slice(i).join(' '), max));
      return lines;
    };
    for (const g of nodes || root.querySelectorAll('.web-node')) {
      const nm = g.querySelector('text.web-name'), sub = g.querySelector('text.web-sub'); if (!nm) continue;
      const custom = g.dataset.custom === '1', h = +g.dataset.h, max = +nm.dataset.fit;
      const full = nm.dataset.full ?? (nm.dataset.full = nm.textContent);
      const subFull = sub ? (sub.dataset.full ?? (sub.dataset.full = sub.textContent)) : '';
      const block = L => (L - 1) * LINE + (subFull ? SUB : 0) + 15;   // first name baseline's cap to the last line's foot
      // How many lines the card holds: its own height if sized, else two (and it grows)
      let most = 2;
      if (custom) { most = 1; while (block(most + 1) + 2 * PAD <= h) most++; }
      const key = `${nm.getAttribute('class')}|${max}|${most}|${full}|${subFull}|${sub?.dataset.fit}`;
      let hit = cache.get(key);
      if (!hit) {
        const lines = wrap(nm, full, max, most);
        hit = { lines, sub: sub ? cut(sub, subFull, +sub.dataset.fit) : '' };
        if (nm.getComputedTextLength() > 0) cache.set(key, hit);   // not laid out yet (a hidden tab): measure next time
      }
      // Centre the block in the card
      const L = hit.lines.length, top = -block(L) / 2 + 12;
      nm.textContent = '';
      if (L === 1) { nm.textContent = hit.lines[0]; nm.setAttribute('y', top); }
      else hit.lines.forEach((l, i) => { const ts = document.createElementNS(NS, 'tspan'); ts.setAttribute('x', nm.getAttribute('x')); ts.setAttribute('y', top + i * LINE); ts.textContent = l; nm.appendChild(ts); });
      if (sub) { sub.textContent = hit.sub; sub.setAttribute('y', top + (L - 1) * LINE + SUB); }
      // A card of the usual size grows to hold a two-line name
      const extra = custom ? 0 : Math.max(0, block(L) + 2 * PAD + 6 - h);
      if (extra) grow.set(g.dataset.node, extra); else grow.delete(g.dataset.node);
      for (const r of g.querySelectorAll('rect.web-card, rect.web-bar')) {
        const bar = r.classList.contains('web-bar');
        r.setAttribute('y', -(h + extra) / 2 + (bar ? 6 : 0)); r.setAttribute('height', h + extra - (bar ? 12 : 0));
      }
    }
    if (!this._webFitFonts && document.fonts?.ready) {
      this._webFitFonts = true;
      document.fonts.ready.then(() => { this._webFitCache = new Map(); if ($('#web-nodes')) { this._webFitText($('#web-nodes')); this._webPositions(); this._webClasses(); } });
    }
  },
  // Move everything to the current positions
  _webPositions() {
    const W = this._web, g = this._webG;
    if (!$('#web-svg')) return;   // the tab was left mid-animation
    this._webPlaceGhosts();   // setting-web-levels.js
    const at = k => W.pos.get(k) || W.ghost.get(k);
    for (const el of $$('#web-nodes .web-node')) {
      const p = at(el.dataset.node);
      if (p) el.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
    }
    const geo = new Map();
    for (const e of g.edges) {
      const pa = at(e.a), pb = at(e.b); if (!pa || !pb) continue;
      const [wa, ha] = this._webCardSize(e.a), [wb, hb] = this._webCardSize(e.b);
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2, dx = pb.x - pa.x, dy = pb.y - pa.y, d = Math.hypot(dx, dy) || 1;
      const cx = mx - dy / d * (e.bend || 0) * 2, cy = my + dx / d * (e.bend || 0) * 2;   // the control point
      const s = WebModel.clip(pa.x, pa.y, cx, cy, wa, ha), t = WebModel.clip(pb.x, pb.y, cx, cy, wb, hb);
      geo.set(e.key, { d: `M${s.x.toFixed(1)},${s.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${t.x.toFixed(1)},${t.y.toFixed(1)}`,
        lx: 0.25 * s.x + 0.5 * cx + 0.25 * t.x, ly: 0.25 * s.y + 0.5 * cy + 0.25 * t.y });
    }
    for (const el of $$('#web-edges .web-edge')) {
      const q = geo.get(el.dataset.edge); if (!q) continue;
      for (const p of el.querySelectorAll('path')) p.setAttribute('d', q.d);
    }
    for (const el of $$('#web-labels .web-label')) {
      const q = geo.get(el.dataset.edge); if (!q) continue;
      const w = +el.dataset.w || 40;
      el.setAttribute('transform', `translate(${q.lx.toFixed(1)},${q.ly.toFixed(1)})`);
      el.querySelector('rect').setAttribute('x', -w / 2); el.querySelector('rect').setAttribute('y', -9);
    }
  },
  // Selection, focus and search dimming
  _webClasses() {
    const W = this._web, g = this._webG;
    if (!$('#web-svg')) return;
    if (W.prepOnly && !W.sel && !g.match) return this._webApplyPrep();
    let near = null;
    if (W.sel?.type === 'node' && W.focus) near = WebModel.neighbours(g, W.sel.key);
    if (W.sel?.type === 'edge' && W.focus) { const e = g.edges.find(x => x.key === W.sel.key); if (e) near = new Set([e.a, e.b]); }
    const match = g.match;
    for (const el of $$('#web-nodes .web-node')) {
      const k = el.dataset.node;
      el.classList.toggle('is-sel', W.sel?.type === 'node' && W.sel.key === k);
      el.classList.toggle('is-dim', !!((near && !near.has(k)) || (match && !match.has(k))));
      el.classList.toggle('is-match', !!(match && match.has(k)));
    }
    for (const el of $$('#web-edges .web-edge, #web-labels .web-label')) {
      const e = g.edges.find(x => x.key === el.dataset.edge); if (!e) continue;
      const touches = W.sel?.type === 'node' ? (e.a === W.sel.key || e.b === W.sel.key) : W.sel?.type === 'edge' ? e.key === W.sel.key : false;
      el.classList.toggle('is-sel', touches);
      el.classList.toggle('is-dim', !!((W.sel && W.focus && !touches) || (match && !(match.has(e.a) || match.has(e.b)))));
    }
    // The link handle on the selected node
    $('#web-temp').innerHTML = '';
    if (!this._webRO && W.sel?.type === 'node' && g.byKey.get(W.sel.key) && W.pos.get(W.sel.key)) {
      const n = g.byKey.get(W.sel.key), p = W.pos.get(W.sel.key), [w, h] = this._webCardSize(n.key);
      $('#web-temp').innerHTML = `${n.kind === 'cabal' ? '' : `<g class="web-handle" data-handle="${escHtml(n.key)}" transform="translate(${p.x + w / 2 + 14},${p.y})">
        <title>Drag to another node to link them</title><circle r="11"/><text text-anchor="middle" dy="0.35em">＋</text></g>`}
        <g class="web-resize" data-resize="${escHtml(n.key)}" transform="translate(${p.x + w / 2},${p.y + h / 2})">
          <title>Drag to resize the card; double-click to put it back to its usual size</title>
          <rect x="-16" y="-16" width="20" height="20" class="web-resize-hit"/><path d="M-11,-2 L-2,-11 M-6,-2 L-2,-6"/></g>`;
    }
  },
  _webView() {
    const W = this._web;
    $('#web-vp')?.setAttribute('transform', `translate(${W.tx.toFixed(1)},${W.ty.toFixed(1)}) scale(${W.scale.toFixed(3)})`);
  },
  // The first view stays readable (min 0.6); the Fit button shows everything
  _webFit(min = 0.6) {
    const W = this._web, svg = $('#web-svg'); if (!svg) return;
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const b = WebModel.bounds(this._webG, { get: k => W.pos.get(k) || W.ghost.get(k) }), pad = 40;
    // On an inner map the border and its title reach past the cards, and the trail sits on top
    if (W.scope && this._webG?.real?.length) { b.x0 -= 50; b.x1 += 50; b.y0 -= 70; b.y1 += 50; }
    const top = W.scope ? 56 : 0;
    W.scale = Math.max(min, Math.min(1.1, Math.min((r.width - pad * 2) / (b.x1 - b.x0 || 1), (r.height - top - pad * 2) / (b.y1 - b.y0 || 1))));
    W.tx = r.width / 2 - (b.x0 + b.x1) / 2 * W.scale; W.ty = top + (r.height - top) / 2 - (b.y0 + b.y1) / 2 * W.scale;
    W.fitted = true;
    this._webView();
  },
  _webCenterOn(key) {
    const W = this._web, p = W.pos.get(key), svg = $('#web-svg'); if (!p || !svg) return;
    const r = svg.getBoundingClientRect();
    const tx = r.width / 2 - p.x * W.scale, ty = r.height / 2 - p.y * W.scale;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { W.tx = tx; W.ty = ty; this._webView(); return; }
    const x0 = W.tx, y0 = W.ty, t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / 260), e = 1 - Math.pow(1 - k, 3); W.tx = x0 + (tx - x0) * e; W.ty = y0 + (ty - y0) * e; this._webView(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  },
  // Run the simulation for a while, animated, then save where things landed
  _webRun(ticks, fitAfter = false) {
    const W = this._web;
    cancelAnimationFrame(this._webRaf);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lv = this._webLv;
    if (reduce || lv.nodes.length > 250) {
      WebModel.settle(lv, W.pos, ticks); this._webPositions(); this._webClasses();
      if (fitAfter) this._webFit(); this._webSaveLayout(); return;
    }
    let i = 0;
    if (fitAfter) this._webFit();
    const frame = () => {
      if (!$('#web-svg')) return;
      let moved = 0;
      for (let k = 0; k < 3 && i < ticks; k++, i++) moved = WebModel.tick(lv, W.pos, 1 - i / (ticks * 1.2));
      this._webPositions(); this._webClasses();
      if (i < ticks && moved > 0.5 * lv.nodes.length && $('#web-svg')) this._webRaf = requestAnimationFrame(frame);
      else { WebModel.separate(lv, W.pos); this._webPositions(); this._webClasses(); if (fitAfter) this._webFit(); this._webSaveLayout(); }
    };
    this._webRaf = requestAnimationFrame(frame);
  },
  _webSaveLayout(keys = null) {
    clearTimeout(this._webSaveT);
    const W = this._web, sid = this._c.id;
    this._webSaveT = setTimeout(() => {
      const nodes = [...W.pos.entries()].filter(([k]) => !keys || keys.includes(k))
        .map(([k, p]) => ({ ...WebModel.parseKey(k), x: p.x, y: p.y, pinned: p.pinned, w: p.w || 0, h: p.h || 0, scope: p.scope || '' }));
      if (nodes.length && this._c?.id === sid) this._api('PUT', this._webLayoutUrl(), { nodes }).catch(() => {});
    }, 600);
  },

  // ── Toolbar ───────────────────────────────────────────────────────────────
  _webWireToolbar() {
    const W = this._web;
    const menu = $('#web-add-menu'), btn = $('#web-add');
    if (menu && btn) {
      const setMenu = open => { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) menu.querySelector('button')?.focus(); };
      btn.addEventListener('click', () => setMenu(menu.hidden));
      menu.addEventListener('keydown', e => { if (e.key === 'Escape') { setMenu(false); btn.focus(); } });
      $$('[data-add]', menu).forEach(b => b.addEventListener('click', () => { setMenu(false); this._webOpenAdd(b.dataset.add, null, b.hasAttribute('data-random')); }));
      if (this._webMenuOut) document.removeEventListener('click', this._webMenuOut);
      document.addEventListener('click', this._webMenuOut = e => { if (!e.target.closest('.web-add') && $('#web-add-menu')) { $('#web-add-menu').hidden = true; $('#web-add')?.setAttribute('aria-expanded', 'false'); } });
    }
    $('#web-save-img')?.addEventListener('click', () => this._webExportDialog());   // setting-web-export.js
    $('#web-clear')?.addEventListener('click', () => this._webClearDialog());   // setting-web-menu.js
    // More ▾: the tools used less often
    const more = $('#web-more-menu'), moreBtn = $('#web-more');
    if (more) {
      const setMore = open => { more.hidden = !open; moreBtn.setAttribute('aria-expanded', String(open)); if (open) more.querySelector('button')?.focus(); };
      moreBtn.addEventListener('click', () => setMore(more.hidden));
      $$('button', more).forEach(b => b.addEventListener('click', () => setMore(false)));
      more.addEventListener('keydown', e => { if (e.key === 'Escape') { setMore(false); moreBtn.focus(); } });
      if (this._webMoreOut) document.removeEventListener('click', this._webMoreOut);
      document.addEventListener('click', this._webMoreOut = e => { if (!e.target.closest('.web-more') && $('#web-more-menu')) { $('#web-more-menu').hidden = true; $('#web-more')?.setAttribute('aria-expanded', 'false'); } });
    }
    let qt;
    $('#web-q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { W.filter.q = e.target.value; this._webG = this._webLevelGraph(); this._webClasses(); }, 120); });
    $('#web-q').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const m = this._webG.match && [...this._webG.match][0];
      if (m) { this._webSelect({ type: 'node', key: m }); this._webCenterOn(m); }
    });
    $('#web-filter-btn').addEventListener('click', () => { W.showFilters = !W.showFilters; this._render(); });
    const refilter = () => { this._render(); };
    $$('[data-fline]').forEach(b => b.addEventListener('click', () => { const l = b.dataset.fline, a = W.filter.lines; W.filter.lines = a.includes(l) ? a.filter(x => x !== l) : [...a, l]; refilter(); }));
    $$('[data-fkind]').forEach(b => b.addEventListener('click', () => { const l = b.dataset.fkind, a = W.filter.kinds; W.filter.kinds = a.includes(l) ? a.filter(x => x !== l) : [...a, l]; refilter(); }));
    $$('[data-ftag]').forEach(b => b.addEventListener('click', () => { const l = b.dataset.ftag, a = W.filter.tags; W.filter.tags = a.includes(l) ? a.filter(x => x !== l) : [...a, l]; refilter(); }));
    $$('[data-show]').forEach(c => c.addEventListener('change', () => { W.filter.show[c.dataset.show] = c.checked; refilter(); }));
    $('#web-filter-clear')?.addEventListener('click', () => { W.filter = WebModel.defaultFilter(); refilter(); });
    $('#web-focus').addEventListener('change', e => { W.focus = e.target.checked; this._webClasses(); });
    $('#web-undo')?.addEventListener('click', () => this._webUndo());
    $('#web-redo')?.addEventListener('click', () => this._webRedo());
    $('#web-fit').addEventListener('click', () => this._webFit(0.25));
    this._webWireSeeAs();
    $('#web-tidy').addEventListener('click', () => {
      const before = this._webSnapshot();
      for (const n of this._webLv.nodes) { const p = W.pos.get(n.key); if (p && !p.pinned) { p.x *= 0.3; p.y *= 0.3; } }
      this._webRun(300, true);
      this._webPush('Tidy', before);
    });
    const zoom = f => { const r = $('#web-svg').getBoundingClientRect(); this._webZoomAt(r.width / 2, r.height / 2, f); };
    $('#web-zoom-in').addEventListener('click', () => zoom(1.25));
    $('#web-zoom-out').addEventListener('click', () => zoom(0.8));
  },
  _webZoomAt(x, y, f) {
    const W = this._web, s = Math.max(0.2, Math.min(2.5, W.scale * f));
    W.tx = x - (x - W.tx) * (s / W.scale); W.ty = y - (y - W.ty) * (s / W.scale); W.scale = s;
    this._webView();
  },

  // ── Pointer and keyboard on the map ───────────────────────────────────────
  _webWireCanvas() {
    const W = this._web, svg = $('#web-svg');
    const pt = e => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const world = p => ({ x: (p.x - W.tx) / W.scale, y: (p.y - W.ty) / W.scale });
    const ptrs = new Map();
    let drag = null;
    svg.addEventListener('wheel', e => { e.preventDefault(); const p = pt(e); this._webZoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    svg.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      ptrs.set(e.pointerId, pt(e));
      if (ptrs.size === 2) {   // pinch
        const [a, b] = [...ptrs.values()];
        drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: W.scale, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tx: W.tx, ty: W.ty };
        return;
      }
      const p = pt(e), handle = e.target.closest('[data-handle]'), node = e.target.closest('[data-node]'), edge = e.target.closest('[data-edge]');
      const grip = e.target.closest('[data-resize]');
      svg.setPointerCapture(e.pointerId);
      if (grip) {   // resize from the bottom-right corner; the top-left stays put
        const key = grip.dataset.resize, q = W.pos.get(key), [w, h] = this._webCardSize(key);
        drag = { kind: 'resize', key, start: p, left: q.x - w / 2, top: q.y - h / 2, before: this._webSnapshot([key]) };
      }
      else if (handle) drag = { kind: 'link', from: handle.dataset.handle, start: p };
      else if (node && node.dataset.ghost) drag = { kind: 'ghost', key: node.dataset.ghost, start: p };
      else if (node) { const q = W.pos.get(node.dataset.node); drag = { kind: 'node', key: node.dataset.node, start: p, ox: q.x, oy: q.y, before: this._webSnapshot([node.dataset.node]) }; }
      else if (edge) drag = { kind: 'edge', key: edge.dataset.edge, start: p };
      else drag = { kind: 'pan', start: p, tx: W.tx, ty: W.ty };
    });
    svg.addEventListener('pointermove', e => {
      if (!drag) return;
      ptrs.set(e.pointerId, pt(e));
      const p = pt(e);
      if (drag.kind === 'pinch' && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        const s = Math.max(0.2, Math.min(2.5, drag.s0 * d / drag.d0));
        W.tx = drag.mid.x - (drag.mid.x - drag.tx) * (s / drag.s0); W.ty = drag.mid.y - (drag.mid.y - drag.ty) * (s / drag.s0); W.scale = s;
        this._webView(); return;
      }
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.kind === 'pan') { W.tx = drag.tx + dx; W.ty = drag.ty + dy; this._webView(); }
      else if (drag.kind === 'resize' && drag.moved) {
        const q = W.pos.get(drag.key), at = world(p);
        q.w = Math.round(Math.max(150, Math.min(520, at.x - drag.left)));
        q.h = Math.round(Math.max(50, Math.min(240, at.y - drag.top)));
        q.x = drag.left + q.w / 2; q.y = drag.top + q.h / 2; q.pinned = true;
        this._webRedrawNode(drag.key); this._webPositions(); this._webClasses();
      }
      else if (drag.kind === 'node' && drag.moved) {
        const q = W.pos.get(drag.key); q.x = drag.ox + dx / W.scale; q.y = drag.oy + dy / W.scale; q.pinned = true;
        this._webPositions(); this._webClasses();
      } else if (drag.kind === 'link') {
        const s = W.pos.get(drag.from), w = world(p), [nw] = this._webCardSize(drag.from);
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node]');
        $$('.web-node.is-target').forEach(x => x.classList.remove('is-target'));
        if (over && over.dataset.node !== drag.from) over.classList.add('is-target');
        let line = $('#web-temp .web-temp-line');
        if (!line) { $('#web-temp').insertAdjacentHTML('beforeend', '<path class="web-temp-line"/>'); line = $('#web-temp .web-temp-line'); }
        line.setAttribute('d', `M${s.x + nw / 2},${s.y} L${w.x},${w.y}`);
      }
    });
    const end = e => {
      ptrs.delete(e.pointerId);
      if (!drag) return;
      const d = drag; if (d.kind === 'pinch') { if (!ptrs.size) drag = null; return; }
      drag = null;
      if (d.kind === 'pan' && !d.moved) this._webSelect(null);
      else if (d.kind === 'ghost') { if (!d.moved) this._webGoTo(d.key); }
      else if (d.kind === 'resize') { if (d.moved) { this._webSaveLayout([d.key]); this._webPush('Resize', d.before); } }
      else if (d.kind === 'node') {
        if (!d.moved) { this._webSelect({ type: 'node', key: d.key }); }
        else { this._webSaveLayout([d.key]); this._webPush('Move', d.before); }
      } else if (d.kind === 'edge' && !d.moved) this._webSelect({ type: 'edge', key: d.key });
      else if (d.kind === 'link') {
        $('#web-temp .web-temp-line')?.remove();
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node]');
        $$('.web-node.is-target').forEach(x => x.classList.remove('is-target'));
        const to = over && (over.dataset.ghost || over.dataset.node);
        if (to && to !== d.from) this._webOpenLink(null, { a: d.from, b: to });
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    // Capturing the pointer sends later events to the map itself, so keep each press's own target
    let pressed = null, first = null;
    svg.addEventListener('pointerdown', e => { pressed = e.target; }, true);
    svg.addEventListener('mousedown', e => { if (e.detail < 2) first = pressed; });
    svg.addEventListener('dblclick', e => {
      // What the first press was on. The first click selects it and opens the
      // panel, which can move the map out from under the pointer.
      const hit = first || e.target;
      const node = hit.closest('[data-node]');
      if (this._webRO) { if (node && !node.dataset.ghost && this._webInsideOf(node.dataset.node)) this._webGo(node.dataset.node); return; }
      const grip = hit.closest('[data-resize]');
      if (grip) return this._webResetSize(grip.dataset.resize);
      if (node?.dataset.ghost) return;
      if (node && this._webInsideOf(node.dataset.node)) return this._webGo(node.dataset.node);   // into its inner map
      if (node) return this._webEditFull(node.dataset.node);
      if (hit.closest('[data-edge]')) return;
      this._webOpenAdd('cast', world(pt(e)));
    });
    this._webWireContext(svg, pt, world);   // setting-web-menu.js
    svg.addEventListener('keydown', e => {
      const node = e.target.closest?.('[data-node]');
      if (node?.dataset.ghost && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this._webGoTo(node.dataset.ghost); return; }
      if (node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this._webSelect({ type: 'node', key: node.dataset.node }); $('#web-panel')?.querySelector('h3')?.focus(); }
    });
    if (this._webKeys) document.removeEventListener('keydown', this._webKeys);
    document.addEventListener('keydown', this._webKeys = e => {
      if (!$('#web-svg')) { document.removeEventListener('keydown', this._webKeys); return; }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('.modal-overlay.active, .modal.active');
      if (typing) return;
      if (this._webRO && (e.ctrlKey || e.metaKey)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this._webRedo() : this._webUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this._webRedo(); }
      else if (e.key === 'Escape' && (W.sel || W.panel)) this._webSelect(null);
      else if (e.key === 'Escape' && W.scope) this._webGo(this._webHomes.get(W.scope) || '', { from: W.scope });
      else if ((e.key === 'Delete' || e.key === 'Backspace') && W.sel && !this._webRO && $('#modal-overlay')?.style.display !== 'flex') {
        const btn = $('#web-node-del, #wl-delete, #web-standing-del, #web-struct-del');
        if (btn) { e.preventDefault(); btn.click(); }
      }
      else if (e.key === '/') { e.preventDefault(); $('#web-q').focus(); }
    });
  },
  _webSelect(sel) {
    const W = this._web;
    if (this._webPhone) {
      // Closing the sheet goes back to the ring's node; closing the node goes back to the list
      if (!sel && this._webSheetOpen() && W.focusKey && this._webAll.byKey.get(W.focusKey)) sel = { type: 'node', key: W.focusKey };
      else if (!sel) { W.focusKey = null; W.trail = []; }
      if (sel?.type === 'node' && W.focusKey && sel.key !== W.focusKey) { W.trail.push(W.focusKey); if (W.trail.length > 30) W.trail.shift(); }
    }
    W.sel = sel; W.panel = null;
    $('#web-wrap')?.classList.toggle('has-sel', !!sel);
    this._webClasses();
    this._webPanel();
  },

  // ── Undo ──────────────────────────────────────────────────────────────────
  // Moves and tidies restore positions; link changes call the API back.
  _webSnapshot(keys = null) {
    const m = new Map();
    for (const [k, p] of this._web.pos) if (!keys || keys.includes(k)) m.set(k, { x: p.x, y: p.y, pinned: p.pinned, w: p.w || 0, h: p.h || 0 });
    return m;
  },
  _webPush(label, before, apiUndo = null, apiRedo = null) {
    const W = this._web;
    const after = before ? this._webSnapshot([...before.keys()]) : null;
    W.undo.push({ label, before, after, apiUndo, apiRedo }); if (W.undo.length > 50) W.undo.shift();
    W.redo = [];
    this._webUndoButtons();
  },
  _webUndoButtons() { const W = this._web; if ($('#web-undo')) { $('#web-undo').disabled = !W.undo.length; $('#web-redo').disabled = !W.redo.length; } },
  async _webApplyPos(snap) {
    if (!snap) return;
    for (const [k, p] of snap) {
      const q = this._web.pos.get(k); if (!q) continue;
      const resized = (q.w || 0) !== (p.w || 0) || (q.h || 0) !== (p.h || 0);
      Object.assign(q, p);
      if (resized) this._webRedrawNode(k);
    }
    this._webPositions(); this._webClasses(); this._webSaveLayout([...snap.keys()]);
  },
  async _webUndo() {
    const W = this._web, a = W.undo.pop(); if (!a) return;
    try { if (a.apiUndo) { await a.apiUndo(); await this._reload(); this._render(); } await this._webApplyPos(a.before); W.redo.push(a); toast(`Undone: ${a.label}`); }
    catch (err) { toast(err.message, 'error'); }
    this._webUndoButtons();
  },
  async _webRedo() {
    const W = this._web, a = W.redo.pop(); if (!a) return;
    try { if (a.apiRedo) { await a.apiRedo(); await this._reload(); this._render(); } await this._webApplyPos(a.after); W.undo.push(a); toast(`Redone: ${a.label}`); }
    catch (err) { toast(err.message, 'error'); }
    this._webUndoButtons();
  },

  // ── The side panel ────────────────────────────────────────────────────────
  _webPanel() {
    if (this._webPhone) return $('#web-phone') ? this._webPhonePanel() : undefined;
    const W = this._web, el = $('#web-panel'); if (!el) return;
    let html;
    if (this._webRO) html = this._webViewPanelHTML();   // setting-web-view.js
    else if (W.panel?.mode === 'add') html = this._webAddHTML();
    else if (W.panel?.mode === 'link') html = this._webLinkHTML();
    else if (W.sel?.type === 'node' && this._webAll.byKey.get(W.sel.key)) html = this._webNodePanelHTML(W.sel.key);
    else if (W.sel?.type === 'edge') html = this._webEdgePanelHTML(W.sel.key);
    else html = this._webOverviewHTML();
    el.innerHTML = html;
    this._webAddRestore(el);
    this._webWirePanel();
  },
  // The Add form keeps what was typed or rolled in the panel's state, so a
  // redraw (the map re-rendering underneath) puts it back
  _webAddKeep() {
    const P = this._web.panel, el = this._webPanelEl?.() || $('#web-panel');
    if (P?.mode !== 'add' || !el?.querySelector('#wa-name')) return;
    P.form = { kind: P.kind, fields: [...el.querySelectorAll('[id^="wa-"]')].map(x => [x.id, x.tagName === 'DETAILS' ? x.open : x.tagName === 'BUTTON' ? x.textContent : x.value]) };
  },
  _webAddRestore(el) {
    const P = this._web.panel;
    if (P?.mode !== 'add' || !P.form || P.form.kind !== P.kind) return;
    for (const [id, v] of P.form.fields) {
      const x = el.querySelector('#' + id); if (!x || id === 'wa-kind') continue;
      if (x.tagName === 'DETAILS') x.open = v; else if (x.tagName === 'BUTTON') x.textContent = v; else x.value = v;
    }
  },
  _webPanelHead(title, sub = '') {
    return `<div class="web-panel-head"><div><h3 tabindex="-1">${title}</h3>${sub ? `<div class="web-panel-sub">${sub}</div>` : ''}</div>
      <button class="btn-ghost btn-sm web-panel-close" id="web-panel-close" aria-label="Close the panel">✕</button></div>`;
  },
  _webOverviewHTML() {
    const g = this._webAll, count = k => g.nodes.filter(n => n.kind === k).length;
    const alone = g.nodes.filter(n => !g.edges.some(e => e.a === n.key || e.b === n.key)).slice(0, 8);
    if (this._chron) return this._chronOverviewHTML();   // chronicle-map.js
    if (this._web.scope) return this._webInnerOverviewHTML();   // setting-web-levels.js
    return `<div class="web-panel-body">
      ${this._webChecklistHTML()}
      <h3 tabindex="-1">The web</h3>
      ${this._prepOverviewHTML()}
      <p class="web-counts">${Object.entries(WebModel.KINDS).map(([k, l]) => `<span><strong>${count(k)}</strong> ${l.toLowerCase()}${count(k) === 1 ? '' : 's'}</span>`).join('')}<span><strong>${(this._d.links || []).length}</strong> links</span></p>
      <h4>How to</h4>
      <ul class="web-tips">
        <li>Click a node to see its ties. <strong>Drag</strong> it to move it; it stays where you put it.</li>
        <li>Drag from the <strong>＋</strong> beside a selected node onto another to link them.</li>
        <li>Double-click empty space to add a node there; double-click a node to edit it in full.</li>
        <li>A faction marked <strong>▣</strong> has an inner map: double-click it to go inside. <kbd>Esc</kbd> comes back out.</li>
        <li>Scroll or pinch to zoom, drag the background to pan. <kbd>/</kbd> finds, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes.</li>
      </ul>
      <h4>Key</h4>
      <ul class="web-legend">${['alliance', 'hostile', 'hierarchy', 'blood', 'secret', 'neutral', 'standing', 'structure'].map(c => `<li><svg width="34" height="10" aria-hidden="true"><line class="web-key web-cat-${c}${c === 'structure' ? ' web-src-structure' : ''}" x1="2" y1="5" x2="32" y2="5"/></svg> ${WebModel.CATS[c]}</li>`).join('')}
        <li><svg width="34" height="10" aria-hidden="true"><line class="web-key web-cat-secret is-hidden" x1="2" y1="5" x2="32" y2="5"/></svg> Storyteller only (dashed)</li></ul>
      ${alone.length ? `<h4>No ties yet</h4><ul class="web-ties">${alone.map(n => `<li><button class="web-tie-name" data-goto="${escHtml(n.key)}">${escHtml(n.name)}</button> <span class="web-tie-phrase">${escHtml(WebModel.KINDS[n.kind])}</span></li>`).join('')}</ul>` : ''}
    </div>`;
  },
  _webNodePanelHTML(key) {
    if (key.startsWith('cabal:')) return this._webCabalPanelHTML(this._webAll.byKey.get(key));   // cabals-ui.js
    const n = this._webAll.byKey.get(key), ties = WebModel.tiesOf(this._webAll, key);
    const rec = this._webRecord(n);
    const pic = this._portraitUrl(n.kind, n.id);
    const groups = [['link', 'Links'], ['standing', 'Faction standing'], ['structure', 'Membership and holdings']];
    const tieRow = t => `<li class="web-tie web-cat-${t.edge.cat}${t.edge.hidden ? ' is-hidden' : ''}">
        <span class="web-tie-swatch" aria-hidden="true"></span>
        <span class="web-tie-text"><span class="web-tie-phrase">${escHtml(t.phrase)}</span>
          <button class="web-tie-name" data-goto="${escHtml(t.other.key)}">${escHtml(t.other.name)}</button>
          ${t.edge.src === 'link' && t.edge.label !== WebModel.TYPES[t.edge.type]?.label ? `<span class="web-tie-label">“${escHtml(t.edge.label)}”</span>` : ''}
          ${t.edge.hidden ? '<span class="badge badge--sm" title="Storyteller only">secret</span>' : ''}</span>
        ${t.edge.src === 'link' ? this._pips(t.edge.strength, 5) : t.edge.src === 'standing' ? `<span class="${this._relClass(t.edge.value)}">${this._signed(t.edge.value)}</span>` : ''}
        ${t.edge.src !== 'structure' ? `<button class="btn-ghost btn-sm web-tie-edit" data-edit-edge="${escHtml(t.edge.key)}" aria-label="Edit this tie">✎</button>` : ''}
      </li>`;
    const statusSel = n.kind === 'thread' ? `<label class="web-inline">Status <select class="form-input" id="web-thread-status">${Object.entries(WebModel.THREAD_STATUS).map(([k, l]) => `<option value="${k}"${rec.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : '';
    return `${this._webPanelHead(escHtml(n.name), `${n.line ? this._glyph(n.line) + ' ' : ''}${escHtml(WebModel.KINDS[n.kind])}${n.sub && n.sub !== WebModel.KINDS[n.kind] ? ' · ' + escHtml(n.sub) : ''}${n.status ? ' · ' + escHtml(n.status) : ''}`)}
      <div class="web-panel-body">
        <div class="web-portrait-row">
          <div class="web-portrait">${pic ? `<img src="${escHtml(pic)}" alt="Portrait of ${escHtml(n.name)}">` : `<span aria-hidden="true">${n.line ? SettingData.LINES[n.line]?.glyph || '•' : n.kind === 'pc' ? '★' : n.kind === 'cabal' ? '⁂' : '✧'}</span>`}</div>
          <div class="web-portrait-acts">
            <label class="btn-ghost btn-sm web-upload">${pic ? 'Change picture' : 'Add a picture'}<input type="file" accept="image/jpeg,image/png,image/webp" id="web-pic" hidden></label>
            ${pic ? '<button class="btn-ghost btn-sm" id="web-pic-del">Remove picture</button>' : ''}
          </div>
        </div>
        ${['faction', 'cast', 'place', 'thread'].includes(n.kind) ? `<p class="web-known">${this._revealBadge(n.kind, n.id) || '<span class="setting-badge">Hidden from players</span>'}</p>` : ''}
        ${this._prepNodeHTML(n)}
        ${this._webInnerNodeHTML(n)}
        ${this._chron ? this._chronNodeHTML(n) : ''}
        <div class="web-node-acts">
          <button class="btn-primary btn-sm" id="web-node-link">＋ Link to…</button>
          <button class="btn-secondary btn-sm" id="web-node-edit">${n.kind === 'pc' ? 'Open sheet' : 'Edit details'}</button>
          ${this._webPhone ? '' : `<button class="btn-ghost btn-sm" id="web-node-pin">${this._web.pos.get(key)?.pinned ? 'Unpin' : 'Pin here'}</button>`}
          ${!this._webPhone && this._web.pos.get(key)?.w > 0 ? '<button class="btn-ghost btn-sm" id="web-node-size" title="Put the card back to its usual size">Usual size</button>' : ''}
        </div>
        ${statusSel}
        ${rec && 'tags' in rec ? `<div class="web-tags"><span class="web-filter-h">Tags</span>
          ${(rec.tags || []).map(t => `<span class="chip chip--tag">${escHtml(t)}<button class="web-tag-x" data-untag="${escHtml(t)}" aria-label="Remove the tag ${escHtml(t)}">×</button></span>`).join('')}
          <input class="form-input web-tag-in" id="web-tag-in" placeholder="Add a tag" maxlength="30" aria-label="Add a tag"></div>` : ''}
        ${groups.map(([src, h]) => { const list = ties.filter(t => t.edge.src === src); return list.length ? `<h4>${h} <span class="setting-count">${list.length}</span></h4><ul class="web-ties">${list.map(tieRow).join('')}</ul>` : ''; }).join('')}
        ${!ties.length ? '<p class="setting-hint">No ties yet. Use <strong>＋ Link to…</strong>, or drag from the ＋ beside the node.</p>' : ''}
        ${this._questSummaryHTML(n)}
        ${this._webDescHTML(n, rec) ? `<h4>About</h4>${this._webDescHTML(n, rec)}` : ''}
        ${this._journalNodeHTML(n)}
        ${n.kind === 'thread' ? this._revealHTML('thread', n.id) : ''}
        ${this._webEntityUrl(n) ? `<div class="web-danger-row"><button class="btn-danger btn-sm" id="web-node-del">Delete ${escHtml(WebModel.KINDS[n.kind].toLowerCase())}</button></div>` : ''}
      </div>`;
  },
  _webDescHTML(n, rec) {
    if (!rec) return '';
    const text = n.kind === 'faction' ? rec.description : n.kind === 'cast' ? (rec.stats || '') : n.kind === 'place' ? rec.description : n.kind === 'thread' ? rec.description : '';
    const notes = rec.notes || '';
    if (n.kind === 'thread') return `<label class="setting-block">What it is<textarea class="form-input" id="web-thread-desc" rows="3">${escHtml(rec.description || '')}</textarea></label>
      <label class="setting-block">Player-facing text<textarea class="form-input" id="web-thread-public" rows="2">${escHtml(rec.public_text || '')}</textarea></label>
      <label class="setting-block">Secret notes<textarea class="form-input" id="web-thread-notes" rows="3">${escHtml(notes)}</textarea></label>
      <div class="web-save-row"><button class="btn-primary btn-sm" id="web-thread-save">Save thread</button></div>`;
    return (text || notes) ? `<div class="web-desc">${text ? `<p>${escHtml(this._webShort(text, 400))}</p>` : ''}${notes ? `<p class="web-notes"><strong>Notes:</strong> ${escHtml(this._webShort(notes, 300))}</p>` : ''}</div>` : '';
  },
  _webRecord(n) {
    const d = this._d;
    return { faction: () => this._faction(n.id), cast: () => this._castMember(n.id), place: () => (d.places || []).find(p => p.id === n.id),
      thread: () => (d.threads || []).find(t => t.id === n.id), pc: () => (d.players?.pcs || []).find(p => p.id === n.id),
      cabal: () => (d.players?.cabals || []).find(c => c.id === n.id) }[n.kind]?.() || null;
  },
  _webEntityUrl(n) { return { faction: 'factions', cast: 'cast', place: 'places', thread: 'threads' }[n.kind] ? `${this._base()}/${{ faction: 'factions', cast: 'cast', place: 'places', thread: 'threads' }[n.kind]}/${n.id}` : null; },
  _webEdgePanelHTML(key) {
    if (key.startsWith('V:')) return this._webViaPanelHTML(key);   // setting-web-levels.js
    const e = this._webAll.edges.find(x => x.key === key);
    if (!e) return this._webOverviewHTML();
    if (e.src === 'link') { this._web.panel = { mode: 'link', id: e.ref.id }; return this._webLinkHTML(); }
    const a = this._webAll.byKey.get(e.a), b = this._webAll.byKey.get(e.b);
    if (e.src === 'standing') {
      const r = e.ref;
      return `${this._webPanelHead('Faction standing', `${escHtml(a.name)} and ${escHtml(b.name)}`)}
        <div class="web-panel-body">
          <p class="setting-hint">How the two factions stand with each other. Turns read and change this: it adds to or takes from their goal rolls against each other.</p>
          <label class="setting-block">Standing <select class="form-input" id="web-standing">${[3, 2, 1, 0, -1, -2, -3].map(v => `<option value="${v}"${v === r.value ? ' selected' : ''}>${this._signed(v)} ${SettingData.RELATION[v]}</option>`).join('')}</select></label>
          <label class="setting-block">Note<textarea class="form-input" id="web-standing-note" rows="3">${escHtml(r.note || '')}</textarea></label>
          <div class="web-save-row"><button class="btn-primary btn-sm" id="web-standing-save">Save</button></div>
          <div class="web-danger-row"><button class="btn-danger btn-sm" id="web-standing-del">Remove standing</button></div>
        </div>`;
    }
    const owner = this._webAll.byKey.get(e.ref.owner);
    return `${this._webPanelHead(escHtml(e.label), `${escHtml(a.name)} → ${escHtml(b.name)}`)}
      <div class="web-panel-body">
        <p class="setting-hint">This tie comes from ${escHtml(owner?.name || 'a record')}'s own details${e.type === 'tie' ? ' (a Background on the character sheet)' : ''}. Change it there.</p>
        ${owner && owner.kind !== 'pc' ? `<button class="btn-secondary btn-sm" data-edit-full="${escHtml(owner.key)}">Edit ${escHtml(owner.name)}</button>` : ''}
        ${this._webStructRemoval(e) ? '<div class="web-danger-row"><button class="btn-danger btn-sm" id="web-struct-del">Remove this tie</button></div>' : ''}
      </div>`;
  },

  // A link: new (panel.draft) or existing (panel.id)
  _webOpenLink(id, draft = null) {
    const W = this._web;
    W.panel = { mode: 'link', id, draft: id ? null : { a: draft.a, b: draft.b || '', type: 'ally', strength: 3, direction: null, label: '', hidden: false, notes: '', tags: [] } };
    if (id) W.sel = { type: 'edge', key: 'L:' + id };
    $('#web-wrap')?.classList.add('has-sel');
    this._webClasses(); this._webPanel();
    this._webFocusHead();
  },
  _webLinkHTML() {
    const P = this._web.panel, l = P.id ? (this._d.links || []).find(x => x.id === P.id) : null;
    if (P.id && !l) { this._web.panel = null; return this._webOverviewHTML(); }
    const v = l ? { ...l, a: WebModel.key(l.a.kind, l.a.id), b: WebModel.key(l.b.kind, l.b.id) } : P.draft;
    const name = k => escHtml(this._webNodeName(k));
    const T = WebModel.TYPES[v.type];
    const dir = v.direction || (['leads', 'member', 'lineage', 'mentor', 'blood_bond', 'boon', 'secret', 'haunts', 'involved'].includes(v.type) ? 'forward' : 'both');
    const otherOpts = Object.entries(WebModel.KINDS).map(([k, label]) => {
      const ns = this._webAll.nodes.filter(n => n.kind === k && n.key !== v.a).sort((x, y) => x.name.localeCompare(y.name));
      return ns.length ? `<optgroup label="${label}s">${ns.map(n => `<option value="${escHtml(n.key)}"${n.key === v.b ? ' selected' : ''}>${escHtml(n.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    return `${this._webPanelHead(l ? 'Link' : 'New link', l ? `${name(v.a)} ${dir === 'both' ? '⇄' : '→'} ${name(v.b)}` : '')}
      <div class="web-panel-body web-link-form">
        <div class="web-ends"><strong>${name(v.a)}</strong>
          ${l ? `<span class="web-dir">${dir === 'both' ? '⇄' : '→'}</span><strong>${name(v.b)}</strong>` :
            `<label class="setting-block">Link to<select class="form-input" id="wl-b"><option value="">Choose…</option>${otherOpts}</select></label>`}</div>
        <label class="setting-block">Kind of link<select class="form-input" id="wl-type">${WebModel.TYPE_GROUPS.map(([g, ts]) => `<optgroup label="${g}">${ts.map(t => `<option value="${t}"${t === v.type ? ' selected' : ''}>${WebModel.TYPES[t].label}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <fieldset class="web-dir-field"><legend>Direction</legend>
          <label><input type="radio" name="wl-dir" value="both"${dir === 'both' ? ' checked' : ''}> Both ways</label>
          <label><input type="radio" name="wl-dir" value="forward"${dir === 'forward' ? ' checked' : ''}> <span>One way: <span id="wl-reads">${name(v.a)} ${escHtml(T.from)} ${v.b ? name(v.b) : '…'}</span></span></label>
          ${l && dir === 'forward' ? '<button type="button" class="btn-ghost btn-sm" id="wl-swap">Turn it around</button>' : ''}
        </fieldset>
        <div class="setting-block"><span>Strength</span> ${this._dotsInput('wl-strength', v.strength, 1, 5, 'How strong the tie is')}</div>
        <label class="setting-block">Label <small class="setting-hint">Shown on the map instead of the kind, e.g. “Blackmail”.</small><input class="form-input" id="wl-label" maxlength="60" value="${escHtml(v.label || '')}"></label>
        <label class="web-check"><input type="checkbox" id="wl-hidden"${v.hidden ? ' checked' : ''}> Storyteller only <small class="setting-hint">Players don’t see it, even when they know both ends, unless you reveal it below.</small></label>
        <label class="setting-block">Notes<textarea class="form-input" id="wl-notes" rows="3">${escHtml(v.notes || '')}</textarea></label>
        <label class="setting-block">Tags <small class="setting-hint">Separate with commas.</small><input class="form-input" id="wl-tags" value="${escHtml((v.tags || []).join(', '))}"></label>
        ${l ? '<label class="setting-block">Note for the history <small class="setting-hint">Optional: why it changed.</small><input class="form-input" id="wl-hnote" maxlength="500"></label>' : ''}
        <div class="setting-editor-bar web-save-row">
          <button class="btn-primary" id="wl-save">${l ? 'Save link' : 'Add link'}</button>
          <button class="btn-ghost" id="wl-cancel">Cancel</button>
          ${l ? '<button class="btn-danger" id="wl-delete">Delete</button>' : ''}
        </div>
        ${l ? this._revealHTML('link', l.id) : ''}
        ${l ? '<h4>History</h4><ul class="web-history" id="wl-history"><li class="setting-hint">Loading…</li></ul>' : ''}
      </div>`;
  },
  _webOpenAdd(kind, at, random = false) {
    const W = this._web;
    W.panel = { mode: 'add', kind, at };
    $('#web-wrap')?.classList.add('has-sel');
    this._webPanel();
    if (random) this._genRoll(); else $('#wa-name')?.focus();
  },
  _webAddHTML() {
    const P = this._web.panel, k = P.kind;
    const fs = this._d.factions.filter(f => !f.archived);
    return `${this._webPanelHead('Add to the map')}
      <div class="web-panel-body">
        <label class="setting-block">What<select class="form-input" id="wa-kind">${['faction', 'cast', 'place', 'thread'].map(x => `<option value="${x}"${x === k ? ' selected' : ''}>${WebModel.KINDS[x]}</option>`).join('')}</select></label>
        ${k === 'cast' || k === 'place' ? this._genBarHTML(k) : ''}
        <label class="setting-block">Name<input class="form-input" id="wa-name" maxlength="120"></label>
        ${k === 'thread' ? `<label class="setting-block">Kind<select class="form-input" id="wa-tkind">${Object.entries(WebModel.THREAD_KINDS).map(([x, l]) => `<option value="${x}">${l}</option>`).join('')}</select></label>`
          : `<label class="setting-block">Game line${this._lineSelect('wa-line', this._web.filter.lines[0] || fs[0]?.line || 'mortal')}</label>`}
        ${this._webAddInsideHTML(k)}
        ${k === 'cast' ? `<label class="setting-block">Faction<select class="form-input" id="wa-faction"><option value="">— None —</option>${fs.map(f => `<option value="${f.id}"${f.id === this._webScopeId() ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select></label>
          <label class="setting-block">Role or title<input class="form-input" id="wa-role" maxlength="120" placeholder="Prince, Sheriff, Acolyte…"></label>` : ''}
        ${k === 'faction' || k === 'place' ? `<label class="setting-block">Kind <small class="setting-hint">Optional</small><input class="form-input" id="wa-sub" maxlength="60" placeholder="${k === 'faction' ? 'Sect, clan, cabal, pack…' : 'Elysium, Node, caern, haven…'}"></label>` : ''}
        ${k === 'place' ? `<label class="setting-block">Held by<select class="form-input" id="wa-holder"><option value="">— Nobody —</option>${fs.map(f => `<option value="${f.id}"${f.id === this._webScopeId() ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select></label>` : ''}
        ${k === 'cast' || k === 'place' ? this._genTextHTML(k) : ''}
        <div class="web-save-row"><button class="btn-primary" id="wa-save">Add</button><button class="btn-ghost" id="wa-cancel">Cancel</button></div>
        <p class="setting-hint">You can fill in the rest later with <strong>Edit details</strong>.</p>
      </div>`;
  },

  _webWirePanel() {
    const W = this._web, root = this._webPanelEl(); if (!root) return;
    $('#web-panel-close')?.addEventListener('click', () => this._webSelect(null));
    if (!this._webPhone) $$('[data-goto]', root).forEach(b => b.addEventListener('click', () => this._webGoTo(b.dataset.goto)));
    if (this._webRO) return;
    this._wireChecklist();
    this._wirePrep();
    this._wireReveal();
    $$('[data-edit-edge]', root).forEach(b => b.addEventListener('click', () => this._webSelect({ type: 'edge', key: b.dataset.editEdge })));
    $$('[data-edit-full]', root).forEach(b => b.addEventListener('click', () => this._webEditFull(b.dataset.editFull)));
    $$('[data-open-session]', root).forEach(b => b.addEventListener('click', () => this._openSession(+b.dataset.openSession)));
    this._wireQuestSummary(root);
    if (this._chron) this._wireChron(root);   // chronicle-map.js
    if (W.panel?.mode === 'add') return this._webWireAdd();
    if (W.panel?.mode === 'link') return this._webWireLink();
    this._wireInnerPanel(root);
    if (W.sel?.type === 'edge') return this._webWireStanding();
    if (W.sel?.type !== 'node') return;
    const n = this._webAll.byKey.get(W.sel.key); if (!n) return;
    if (n.kind === 'cabal') {
      $('#web-cabal-world')?.addEventListener('click', () => Worlds.open(this._webCabal(n.id).world_id));
      $('#web-node-pin')?.addEventListener('click', () => { const p = W.pos.get(n.key); if (!p) return; p.pinned = !p.pinned; this._webSaveLayout([n.key]); this._webPanel(); });
      return;
    }
    const rec = this._webRecord(n), url = this._webEntityUrl(n);
    $('#web-node-link').addEventListener('click', () => this._webOpenLink(null, { a: n.key }));
    $('#web-node-edit').addEventListener('click', () => this._webEditFull(n.key));
    $('#web-node-del')?.addEventListener('click', () => this._webDeleteNode(n));
    $('#web-node-size')?.addEventListener('click', () => this._webResetSize(n.key));
    $('#web-node-pin')?.addEventListener('click', () => { const p = W.pos.get(n.key); if (!p) return; p.pinned = !p.pinned; this._webSaveLayout([n.key]); this._webPanel(); });
    this._wireInnerNode(n, root);
    const saveTags = async tags => { try { await this._api('PUT', url, { tags }); await this._reload(); this._render(); } catch (err) { toast(err.message, 'error'); } };
    $$('[data-untag]', root).forEach(b => b.addEventListener('click', () => saveTags((rec.tags || []).filter(t => t !== b.dataset.untag))));
    $('#web-tag-in')?.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { e.preventDefault(); saveTags([...(rec.tags || []), e.target.value.trim()]); } });
    $('#web-pic')?.addEventListener('change', e => this._webUploadPortrait(n, e.target.files[0]));
    $('#web-pic-del')?.addEventListener('click', async () => {
      try { await this._api('DELETE', `${this._base()}/portraits/${n.kind}/${n.id}`); await this._reload(); this._render(); toast('Picture removed'); } catch (err) { toast(err.message, 'error'); }
    });
    if (n.kind === 'thread') {
      $('#web-thread-status').addEventListener('change', async e => { try { await this._api('PUT', url, { status: e.target.value }); await this._reload(); this._render(); } catch (err) { toast(err.message, 'error'); } });
      $('#web-thread-save').addEventListener('click', async () => {
        try { await this._api('PUT', url, { description: $('#web-thread-desc').value, public_text: $('#web-thread-public').value, notes: $('#web-thread-notes').value }); await this._reload(); this._render(); toast('Thread saved'); }
        catch (err) { toast(err.message, 'error'); }
      });
    }
  },
  // How to undo a membership or holding tie: the record that carries it, and
  // what to send to cut it and to put it back. Background ties live on sheets.
  _webStructRemoval(e) {
    if (e?.src !== 'structure') return null;
    const A = WebModel.parseKey(e.a), B = WebModel.parseKey(e.b), base = this._base();
    const f = e.ref.field;
    if (f === 'leader') return { url: `${base}/factions/${B.id}`, cut: { leader_cast_id: null }, back: { leader_cast_id: A.id } };
    if (f === 'parent') return { url: `${base}/factions/${A.id}`, cut: { parent_id: null }, back: { parent_id: B.id } };
    if (f === 'faction') return { url: `${base}/cast/${A.id}`, cut: { faction_id: null }, back: { faction_id: B.id } };
    if (f === 'holder') return { url: `${base}/places/${B.id}`, cut: { controller_id: null }, back: { controller_id: A.id } };
    if (f === 'contested') {
      const pl = (this._d.places || []).find(p => p.id === B.id); if (!pl) return null;
      return { url: `${base}/places/${B.id}`, cut: { contested: pl.contested.filter(x => x !== A.id) }, back: { contested: pl.contested } };
    }
    return null;
  },
  // Delete a faction, NPC, place or thread, after saying what goes with it
  _webDeleteNode(n) {
    const url = this._webEntityUrl(n); if (!url) return;
    const d = this._d, kind = WebModel.KINDS[n.kind].toLowerCase();
    const links = (d.links || []).filter(l => (l.a.kind === n.kind && l.a.id === n.id) || (l.b.kind === n.kind && l.b.id === n.id)).length;
    const goes = [], stays = [];
    if (links) goes.push(`its ${links} link${links === 1 ? '' : 's'}`);
    if (n.kind === 'faction') {
      const goals = (d.goals || []).filter(g => g.faction_id === n.id).length, rel = (d.relations || []).filter(r => r.faction_a === n.id || r.faction_b === n.id).length;
      const npcs = (d.cast || []).filter(k => k.faction_id === n.id).length, places = (d.places || []).filter(p => p.controller_id === n.id).length;
      if (goals) goes.push(`its ${goals} goal${goals === 1 ? '' : 's'}`);
      if (rel) goes.push(`its standing with ${rel} other faction${rel === 1 ? '' : 's'}`);
      if (npcs) stays.push(`its ${npcs} NPC${npcs === 1 ? '' : 's'}`);
      if (places) stays.push(`the ${places} place${places === 1 ? '' : 's'} it holds`);
    }
    const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
    this._modal(`Delete ${kind}`, `<div class="setting-link-form">
        <p>Delete <strong>${escHtml(n.name)}</strong>?${goes.length ? ` ${escHtml(list(goes))} will be deleted with it.` : ''}${stays.length ? ` ${escHtml(list(stays)).replace(/^./, c => c.toUpperCase())} will stay, no longer tied to it.` : ''}</p>
        <p class="web-delete-warn"><strong>This cannot be undone.</strong></p>
      </div>`, async () => {
      $('#modal-confirm').disabled = true;
      try {
        await this._api('DELETE', url);
        App.closeModal();
        this._web.sel = null; this._web.panel = null; this._web.pos.delete(n.key);
        await this._reload(); this._render();
        toast(`${n.name} deleted`);
      } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      return false;
    }, `Delete ${kind}`, 'btn-danger', 'min(520px, 100% - 24px)');
  },
  _webWireStanding() {
    const e = this._webAll.edges.find(x => x.key === this._web.sel.key);
    const cut = this._webStructRemoval(e);
    if (cut) $('#web-struct-del')?.addEventListener('click', async () => {
      try {
        await this._api('PUT', cut.url, cut.cut);
        this._webPush('Remove tie', null, () => this._api('PUT', cut.url, cut.back), () => this._api('PUT', cut.url, cut.cut));
        this._web.sel = null; await this._reload(); this._render(); toast('Tie removed. Ctrl+Z puts it back.');
      } catch (err) { toast(err.message, 'error'); }
    });
    if (!e || e.src !== 'standing') return;
    $('#web-standing-del')?.addEventListener('click', async () => {
      const old = { ...e.ref }, nu = { a: old.faction_a, b: old.faction_b, value: 0, note: '' };
      try {
        await this._api('PUT', `${this._base()}/relations`, nu);
        this._webPush('Remove standing', null, () => this._api('PUT', `${this._base()}/relations`, { a: old.faction_a, b: old.faction_b, value: old.value, note: old.note }),
          () => this._api('PUT', `${this._base()}/relations`, nu));
        this._web.sel = null; await this._reload(); this._render(); toast('Standing removed. Ctrl+Z puts it back.');
      } catch (err) { toast(err.message, 'error'); }
    });
    $('#web-standing-save').addEventListener('click', async () => {
      const old = { ...e.ref }, nu = { a: old.faction_a, b: old.faction_b, value: +$('#web-standing').value, note: $('#web-standing-note').value };
      try {
        await this._api('PUT', `${this._base()}/relations`, nu);
        this._webPush('Standing', null, () => this._api('PUT', `${this._base()}/relations`, { a: old.faction_a, b: old.faction_b, value: old.value, note: old.note }),
          () => this._api('PUT', `${this._base()}/relations`, nu));
        if (!nu.value) this._web.sel = null;
        await this._reload(); this._render(); toast('Standing saved');
      } catch (err) { toast(err.message, 'error'); }
    });
  },
  _webWireAdd() {
    const P = this._web.panel;
    $('#wa-kind').addEventListener('change', e => { P.kind = e.target.value; P.form = null; const nm = $('#wa-name').value; this._webPanel(); $('#wa-name').value = nm; this._webAddKeep(); $('#wa-name').focus(); });
    $('#wa-cancel').addEventListener('click', () => this._webSelect(null));
    this._genWire();
    const root = $('#wa-name').closest('.web-panel-body');
    root.addEventListener('input', () => this._webAddKeep()); root.addEventListener('change', () => this._webAddKeep());
    $('#wa-name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#wa-save').click(); });
    $('#wa-save').addEventListener('click', async () => {
      const k = P.kind, name = $('#wa-name').value.trim();
      if (!name) { toast('Give it a name first.', 'error'); $('#wa-name').focus(); return; }
      const body = { name };
      if (k === 'thread') body.kind = $('#wa-tkind').value; else body.line = $('#wa-line').value;
      if (k === 'cast') { body.faction_id = $('#wa-faction').value || null; body.role = $('#wa-role').value; }
      if (k === 'faction' || k === 'place') body.kind = $('#wa-sub').value;
      if (k === 'place') body.controller_id = $('#wa-holder').value || null;
      if (k === 'faction' && this._webScopeId()) body.parent_id = this._webScopeId();   // a sub-faction of the map's faction
      Object.assign(body, this._genTextBody(k));
      $('#wa-save').disabled = true;
      try {
        const r = await this._api('POST', `${this._base()}/${{ faction: 'factions', cast: 'cast', place: 'places', thread: 'threads' }[k]}`, body);
        const key = WebModel.key(k, r.id), scope = this._web.scope;
        if (this._chron) await this._chronPick(key, true).catch(() => {});   // added on a chronicle map: it shows there
        // Added while inside a faction: it stays on this map, whatever its own faction says
        const home = scope && k !== 'faction' ? { home: scope } : {};
        if (P.at) { this._web.pos.set(key, { x: P.at.x, y: P.at.y, vx: 0, vy: 0, pinned: true, scope }); await this._api('PUT', this._webLayoutUrl(), { nodes: [{ kind: k, id: r.id, ...P.at, pinned: true, scope, ...home }] }).catch(() => {}); }
        else if (home.home) await this._api('PUT', `${this._base()}/layout`, { nodes: [{ kind: k, id: r.id, ...home }] }).catch(() => {});
        if (!P.at && home.home) this._web.pos.delete(key);
        this._web.panel = null; this._web.sel = { type: 'node', key };
        await this._reload(); this._render();
        this._webCenterOn(key);
        toast(`${name} added`);
      } catch (err) { toast(err.message, 'error'); $('#wa-save').disabled = false; }
    });
  },
  _webWireLink() {
    const W = this._web, P = W.panel, l = P.id ? (this._d.links || []).find(x => x.id === P.id) : null;
    let strength = l ? l.strength : P.draft.strength;
    this._wireDots($('#web-panel'), (nm, v) => { strength = v; });
    const reads = () => {
      const a = l ? WebModel.key(l.a.kind, l.a.id) : P.draft.a, b = l ? WebModel.key(l.b.kind, l.b.id) : $('#wl-b')?.value;
      const t = WebModel.TYPES[$('#wl-type').value];
      $('#wl-reads').textContent = `${this._webNodeName(a)} ${t.from} ${b ? this._webNodeName(b) : '…'}`;
    };
    $('#wl-type').addEventListener('change', e => {
      if (!l) {   // a new link takes the type's usual direction
        const one = ['leads', 'member', 'lineage', 'mentor', 'blood_bond', 'boon', 'secret', 'haunts', 'involved'].includes(e.target.value);
        $(`[name="wl-dir"][value="${one ? 'forward' : 'both'}"]`).checked = true;
      }
      reads();
    });
    $('#wl-b')?.addEventListener('change', reads);
    $('#wl-cancel').addEventListener('click', () => { W.panel = null; this._webSelect(l ? null : { type: 'node', key: P.draft.a }); });
    const body = () => ({ type: $('#wl-type').value, direction: $('[name="wl-dir"]:checked').value, strength, label: $('#wl-label').value,
      hidden: $('#wl-hidden').checked, notes: $('#wl-notes').value, tags: $('#wl-tags').value.split(',') });
    const restore = x => ({ type: x.type, direction: x.direction, strength: x.strength, label: x.label, hidden: x.hidden, notes: x.notes, tags: x.tags });
    $('#wl-save').addEventListener('click', async () => {
      $('#wl-save').disabled = true;
      try {
        if (l) {
          const b = { ...body(), history_note: $('#wl-hnote').value }, old = restore(l);
          await this._api('PUT', `${this._base()}/links/${l.id}`, b);
          this._webPush('Edit link', null, () => this._api('PUT', `${this._base()}/links/${l.id}`, old), () => this._api('PUT', `${this._base()}/links/${l.id}`, b));
          toast('Link saved');
        } else {
          const bk = $('#wl-b').value;
          if (!bk) { toast('Choose what to link to.', 'error'); $('#wl-save').disabled = false; return; }
          const ends = { a: WebModel.parseKey(P.draft.a), b: WebModel.parseKey(bk) };
          const made = await this._api('POST', `${this._base()}/links`, { ...ends, ...body() });
          const ref = { id: made.id };
          this._webPush('Add link', null, () => this._api('DELETE', `${this._base()}/links/${ref.id}`),
            async () => { ref.id = (await this._api('POST', `${this._base()}/links`, { ...ends, ...restore(made) })).id; });
          W.sel = { type: 'node', key: P.draft.a };
          toast('Link added');
        }
        W.panel = l ? W.panel : null;
        await this._reload(); this._render();
      } catch (err) { toast(err.message, 'error'); $('#wl-save').disabled = false; }
    });
    $('#wl-swap')?.addEventListener('click', async () => {
      try { await this._api('PUT', `${this._base()}/links/${l.id}`, { swap: true }); await this._reload(); this._render(); } catch (err) { toast(err.message, 'error'); }
    });
    $('#wl-delete')?.addEventListener('click', async () => {
      if (!confirm('Delete this link? Its history goes with it.')) return;
      const ends = { a: l.a, b: l.b }, keep = restore(l), ref = { id: l.id };
      try {
        await this._api('DELETE', `${this._base()}/links/${l.id}`);
        this._webPush('Delete link', null, async () => { ref.id = (await this._api('POST', `${this._base()}/links`, { ...ends, ...keep })).id; },
          () => this._api('DELETE', `${this._base()}/links/${ref.id}`));
        W.panel = null; W.sel = null;
        await this._reload(); this._render(); toast('Link deleted');
      } catch (err) { toast(err.message, 'error'); }
    });
    if (l) this._api('GET', `${this._base()}/links/${l.id}/history`).then(h => {
      const el = $('#wl-history'); if (!el) return;
      const F = { type: 'kind', direction: 'direction', strength: 'strength', label: 'label', hidden: 'Storyteller only', reversed: 'turned around' };
      const val = (k, v) => k === 'type' ? (WebModel.TYPES[v]?.label || v) : k === 'hidden' ? (v ? 'yes' : 'no') : k === 'reversed' ? '' : (v ?? '—');
      el.innerHTML = h.map(x => `<li><span class="web-hist-date">${escHtml(x.date || x.created_at?.slice(0, 10) || '')}</span>
        ${x.action === 'created' ? 'Drawn' : Object.entries(x.change).map(([k, c]) => k === 'reversed' ? 'Turned around' : `${F[k] || k}: ${escHtml(String(val(k, c.from)))} → ${escHtml(String(val(k, c.to)))}`).join('; ') || 'Note'}
        ${x.note ? `<div class="web-hist-note">${escHtml(x.note)}</div>` : ''}</li>`).join('') || '<li class="setting-hint">No changes yet.</li>';
    }).catch(() => {});
  },
  // The full editor for a node: the workspace's own forms
  _webEditFull(key) {
    const n = this._webAll.byKey.get(key); if (!n) return;
    if (n.kind === 'faction') this._editFaction(n.id);
    else if (n.kind === 'cast') this._editCast(n.id);
    else if (n.kind === 'place') this._editPlace(n.id);
    else if (n.kind === 'thread') { this._webSelect({ type: 'node', key }); $('#web-thread-desc')?.focus(); }
    else if (n.kind === 'pc') { const p = (this._d.players?.pcs || []).find(x => x.id === n.id); if (p) App.viewMemberCharacter(p.chronicle_id, p.id); }
    else if (n.kind === 'cabal') this._webSelect({ type: 'node', key });
  },
  // Resize in the browser (256px square, WebP, under 200 KB), then upload
  async _webUploadPortrait(n, file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast('Use a JPEG, PNG or WebP picture.', 'error'); return; }
    try {
      const bmp = await createImageBitmap(file);
      const side = Math.min(bmp.width, bmp.height), S = 256;
      const cv = document.createElement('canvas'); cv.width = cv.height = S;
      cv.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
      let data = '';
      for (const q of [0.85, 0.7, 0.5]) { data = cv.toDataURL('image/webp', q); if (data.length * 0.75 < 190 * 1024) break; }
      if (!data.startsWith('data:image/webp')) data = cv.toDataURL('image/jpeg', 0.8);   // browsers without WebP encoding
      await this._api('PUT', `${this._base()}/portraits/${n.kind}/${n.id}`, { data });
      await this._reload(); this._render(); toast('Picture saved');
    } catch (err) { toast(err.message || 'Could not read that picture.', 'error'); }
  },
});
