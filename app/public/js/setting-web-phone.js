// The Web on phones (WEB-PLAN-2026-12-04.md, step 3). A full map is too small
// to read on a phone, so the tab shows either a searchable list of every node
// or one node with its ties in a ring around it. Tapping a tie moves the ring
// to that node; ‹ Back retraces the path. The node's details sit under the
// ring; link, standing and add forms open in a bottom sheet. Reuses the panel
// HTML and wiring from setting-web-ui.js.
Object.assign(SettingUI, {
  WEB_PHONE_MQ: '(max-width: 600px)',
  _webIsPhone() { return !!window.matchMedia?.(this.WEB_PHONE_MQ).matches; },
  // Re-render when the screen crosses the phone breakpoint (rotation, resizing)
  _webWatchWidth() {
    if (this._webMq) return;
    this._webMq = matchMedia(this.WEB_PHONE_MQ);
    this._webMq.addEventListener?.('change', () => {
      if (this._tab === 'web' && !this._view && this._d && $('.setting-ws')) this._render();
    });
  },
  // Whether a form or a tie editor is open (shown in the bottom sheet)
  _webSheetOpen() { const W = this._web; return !!(W.panel || W.sel?.type === 'edge'); },
  // Where the panel content lives: the sheet, or the page under the ring
  _webPanelEl() {
    if (!this._webPhone) return $('#web-panel');
    return this._webSheetOpen() ? $('#web-panel') : $('#web-ph-main');
  },
  // Move keyboard focus to the panel heading without jumping the page
  _webFocusHead() {
    this._webPanelEl()?.querySelector('h3')?.focus({ preventScroll: true });
    if (this._webPhone && !this._webSheetOpen()) {
      const m = $('#web-phone'); if (m && m.getBoundingClientRect().top < 0) m.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  },

  _webPhoneHTML() {
    return `
      <div class="web-phone" id="web-phone">
        <div class="web-ph-bar" id="web-ph-bar" role="toolbar" aria-label="Web tools"></div>
        <div class="web-ph-main" id="web-ph-main"></div>
        <div class="web-sheet" id="web-sheet" hidden>
          <div class="web-sheet-scrim" id="web-sheet-scrim"></div>
          <aside class="web-panel web-sheet-body" id="web-panel" role="dialog" aria-modal="true" aria-label="Details"></aside>
        </div>
      </div>`;
  },
  _wireWebPhone() {
    const main = $('#web-ph-main');
    // One delegated handler for every "go to this node": list rows, ring nodes, tie names
    const go = el => { this._webSelect({ type: 'node', key: el.dataset.goto }); this._webFocusHead(); };
    main.addEventListener('click', e => { const el = e.target.closest('[data-goto]'); if (el && main.contains(el)) go(el); });
    main.addEventListener('keydown', e => {
      const el = e.target.closest('g[data-goto]');
      if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(el); }
    });
    $('#web-sheet-scrim').addEventListener('click', () => this._webSelect(null));
    $('#web-sheet').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this._webSelect(null); } });
    this._webPanel();
  },

  _webPhonePanel() {
    const W = this._web, all = this._webAll;
    if (W.focusKey && !all.byKey.get(W.focusKey)) { W.focusKey = null; W.trail = []; }
    if (W.sel?.type === 'node' && all.byKey.get(W.sel.key)) W.focusKey = W.sel.key;
    if (W.sel?.type === 'node' && !all.byKey.get(W.sel.key)) W.sel = null;
    // With nothing open, the ring's node is the selection
    if (!this._webSheetOpen() && !W.sel && W.focusKey) W.sel = { type: 'node', key: W.focusKey };
    const sheet = this._webSheetOpen();
    W.trail = (W.trail || []).filter(k => all.byKey.get(k));

    // The bar: search and Add on the list; All, Back and Add on a node
    const prev = W.trail[W.trail.length - 1];
    const add = this._webRO ? '' : '<button class="btn-primary btn-sm web-ph-add" id="web-ph-add">＋ Add</button>';
    $('#web-ph-bar').innerHTML = W.focusKey ? `
        <button class="btn-ghost btn-sm" id="web-ph-all">☰ All</button>
        ${prev ? `<button class="btn-ghost btn-sm web-ph-back" id="web-ph-back" aria-label="Back to ${escHtml(this._webNodeName(prev))}">‹ ${escHtml(this._webShort(this._webNodeName(prev), 16))}</button>` : ''}
        ${add}` : `
        <input type="search" class="form-input web-search" id="web-q" placeholder="Find a faction, NPC, place…" aria-label="Find on the web" value="${escHtml(W.filter.q || '')}">
        ${add}${this._webRO ? '' : this._webSeeAsOptions()}`;
    if (!this._webRO) this._webWireSeeAs();
    $('#web-ph-add')?.addEventListener('click', () => this._webOpenAdd(this._webPhoneAddKind()));
    $('#web-ph-all')?.addEventListener('click', () => { W.focusKey = null; this._webSelect(null); $('#web-q')?.focus(); });
    $('#web-ph-back')?.addEventListener('click', () => {
      const k = W.trail.pop(); W.focusKey = k; W.sel = { type: 'node', key: k }; W.panel = null;
      this._webPanel(); this._webFocusHead();
    });
    $('#web-q')?.addEventListener('input', e => {
      W.filter.q = e.target.value;
      $('#web-ph-list').innerHTML = this._webPhoneListHTML();
    });

    // The page: the list, or the ring with the node's details under it
    const main = $('#web-ph-main');
    main.innerHTML = !W.focusKey ? `${this._webRO ? '' : this._webChecklistHTML()}<div id="web-ph-list">${this._webPhoneListHTML()}</div>`
      : `${this._webRingHTML(W.focusKey)}<div class="web-ph-node${sheet ? ' is-covered' : ''}">${sheet ? '' : this._webRO ? this._webViewNodeHTML(W.focusKey) : this._webNodePanelHTML(W.focusKey)}</div>`;

    // The sheet
    const sh = $('#web-sheet'), panel = $('#web-panel');
    if (sheet) {
      panel.innerHTML = W.panel?.mode === 'add' ? this._webAddHTML() : W.panel?.mode === 'link' ? this._webLinkHTML() : this._webEdgePanelHTML(W.sel.key);
      sh.hidden = false;
    } else { panel.innerHTML = ''; sh.hidden = true; }
    this._webWirePanel();
  },
  // A faction on the ring suggests adding a member; otherwise a faction
  _webPhoneAddKind() {
    const n = this._web.focusKey && this._webAll.byKey.get(this._web.focusKey);
    return n?.kind === 'faction' ? 'cast' : 'faction';
  },

  // ── The list ──────────────────────────────────────────────────────────────
  _webPhoneListHTML() {
    const g = this._webAll, q = (this._web.filter.q || '').trim().toLowerCase();
    if (!g.nodes.length && this._webRO) return `<div class="web-ph-empty">${this._webViewEmptyHTML()}</div>`;
    if (!g.nodes.length) return `<div class="web-ph-empty"><p><strong>The web is empty.</strong></p>
      <p>Add a faction, an NPC, a place or a thread with <strong>＋ Add</strong>. The city wizard and “+ From a sourcebook” on the Factions tab fill it quickly.</p></div>`;
    const deg = new Map();
    for (const e of g.edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
    const hit = n => !q || [n.name, n.sub, ...(n.tags || [])].some(s => String(s || '').toLowerCase().includes(q));
    const groups = Object.entries(WebModel.KINDS).map(([k, label]) => {
      let ns = g.nodes.filter(n => n.kind === k && hit(n)).sort((a, b) => (a.gone - b.gone) || a.name.localeCompare(b.name));
      if (!ns.length) return '';
      // Factions as a tree: each sub-faction under the faction it lives inside
      const homes = this._webHomes || WebModel.homes(this._d, g), depth = new Map();
      if (k === 'faction') {
        const set = new Set(ns.map(n => n.key)), out = [];
        const walk = (parent, dp) => ns.filter(n => (homes.get(n.key) || '') === parent && !depth.has(n.key)).forEach(n => { depth.set(n.key, dp); out.push(n); walk(n.key, dp + 1); });
        walk('', 0);
        for (const n of ns) if (!depth.has(n.key)) { const h = homes.get(n.key); depth.set(n.key, set.has(h) ? 1 : 0); out.push(n); }
        ns = out;
      }
      return `<section class="web-ph-group"><h4>${label}s <span class="setting-count">${ns.length}</span></h4>
        <ul class="web-ph-list">${ns.map(n => {
          const d = deg.get(n.key) || 0;
          const dp = Math.min(depth.get(n.key) || 0, 4);
          return `<li${dp ? ` class="web-ph-depth" style="--depth:${dp}"` : ''}><button class="web-ph-row${n.line ? ' setting-line-' + n.line : ''}${n.gone ? ' is-gone' : ''}" data-goto="${escHtml(n.key)}">
            ${this._webPhoneBadge(n)}
            <span class="web-ph-text"><span class="web-ph-name">${escHtml(n.name)}</span>${n.sub ? `<span class="web-ph-sub">${escHtml(n.sub)}${n.status ? ' · ' + escHtml(n.status) : ''}</span>` : ''}</span>
            <span class="web-ph-deg">${d ? `${d} tie${d === 1 ? '' : 's'}` : 'no ties'}</span></button></li>`;
        }).join('')}</ul></section>`;
    }).join('');
    return groups || `<p class="web-ph-none">Nothing matches “${escHtml(this._web.filter.q)}”.</p>`;
  },
  _webGlyph(n) { return n.line ? (SettingData.LINES[n.line]?.glyph || '•') : n.kind === 'pc' ? '★' : n.kind === 'cabal' ? '⁂' : n.kind === 'thread' ? '✧' : '•'; },
  _webPhoneBadge(n) {
    const pic = this._portraitUrl(n.kind, n.id);
    return `<span class="web-ph-badge" aria-hidden="true">${pic ? `<img src="${escHtml(pic)}" alt="">` : this._webGlyph(n)}</span>`;
  },

  // ── The ring ──────────────────────────────────────────────────────────────
  // One spot per other node (several ties to the same node share it); the
  // strongest tie colours the spoke. Up to 12 spots; the rest are in the list.
  _webRingHTML(key) {
    const g = this._webAll, n = g.byKey.get(key), ties = WebModel.tiesOf(g, key);
    const rank = t => t.edge.src === 'link' ? 2 + t.edge.strength / 10 : t.edge.src === 'standing' ? 1.5 + Math.abs(t.edge.value) / 10 : 1;
    const others = new Map();
    for (const t of ties) { const o = others.get(t.other.key); if (o) o.ties.push(t); else others.set(t.other.key, { n: t.other, ties: [t] }); }
    const CAT_ORDER = ['alliance', 'standing', 'neutral', 'hierarchy', 'structure', 'blood', 'secret', 'hostile'];
    const list = [...others.values()].map(o => ({ ...o, top: o.ties.slice().sort((a, b) => rank(b) - rank(a))[0] }))
      .sort((a, b) => rank(b.top) - rank(a.top));
    const MAX = 12, shown = list.slice(0, MAX), more = list.length - shown.length;
    // Group the spots by colour around the ring
    shown.sort((a, b) => (CAT_ORDER.indexOf(a.top.edge.cat) - CAT_ORDER.indexOf(b.top.edge.cat)) || a.n.name.localeCompare(b.n.name));
    // The ring grows with the number of spots; the view box fits it, so a small ring reads larger
    const N = shown.length, two = N > 7, R1 = two ? 104 : N > 4 ? 118 : 96, R2 = 150, RC = 34, RN = 21;
    const R = !N ? RC : two ? R2 : R1, VX = R + 64, VY = R + RN + 26;
    const spots = shown.map((o, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(N, 1), r = two && i % 2 ? R2 : R1;
      return { ...o, x: Math.cos(a) * r, y: Math.sin(a) * r };
    });
    const pic = (m, r) => { const u = this._portraitUrl(m.kind, m.id);
      return u ? `<image href="${escHtml(u)}" x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" clip-path="url(#web-ring-clip)" preserveAspectRatio="xMidYMid slice"/>`
               : `<text class="web-glyph" text-anchor="middle" dy="0.35em" style="font-size:${Math.round(r * 0.85)}px">${this._webGlyph(m)}</text>`; };
    const spoke = s => {
      const d = Math.hypot(s.x, s.y) || 1, ux = s.x / d, uy = s.y / d, e = s.top.edge;
      return `<line class="web-key web-ring-spoke web-cat-${e.cat} web-src-${e.src}${e.hidden ? ' is-hidden' : ''}${e.value < 0 ? ' is-neg' : ''}"
        x1="${(ux * (RC + 3)).toFixed(1)}" y1="${(uy * (RC + 3)).toFixed(1)}" x2="${(s.x - ux * (RN + 3)).toFixed(1)}" y2="${(s.y - uy * (RN + 3)).toFixed(1)}"
        style="stroke-width:${e.src === 'link' ? 1.5 + e.strength * 0.5 : e.src === 'standing' ? 2 + Math.abs(e.value) * 0.6 : 2}px"/>`;
    };
    const node = s => {
      const m = s.n, phrases = s.ties.map(t => `${t.phrase} ${m.name}`).join('; ');
      const up = s.y / (Math.hypot(s.x, s.y) || 1) < -0.5;   // labels go on the outer side, clear of the spoke
      return `<g class="web-ring-node web-kind-${m.kind}${m.line ? ' setting-line-' + m.line : ''}${m.gone ? ' is-gone' : ''}" transform="translate(${s.x.toFixed(1)},${s.y.toFixed(1)})"
          data-goto="${escHtml(m.key)}" role="button" tabindex="0" aria-label="${escHtml(`${m.name}: ${phrases}`)}">
        <circle class="web-ring-hit" r="${RN + 8}"/>
        <circle class="web-badge" r="${RN}"/>${pic(m, RN - 2)}
        <text class="web-ring-name" text-anchor="middle" y="${up ? -(RN + 8) : RN + 18}">${escHtml(this._webShort(m.name, 13))}</text>
        ${s.ties.length > 1 ? `<g class="web-ring-count" transform="translate(${RN - 3},${-RN + 3})"><circle r="8"/><text text-anchor="middle" dy="0.35em">${s.ties.length}</text></g>` : ''}
      </g>`;
    };
    return `<div class="web-ring-wrap">
      <svg class="web-ring" viewBox="${-VX} ${-VY} ${2 * VX} ${2 * VY}" role="group" aria-label="${escHtml(`${n.name} and ${list.length} node${list.length === 1 ? '' : 's'} tied to it. Tap one to move to it.`)}">
        <defs><clipPath id="web-ring-clip" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>
        <g class="web-ring-spokes">${spots.map(spoke).join('')}</g>
        <g class="web-ring-center web-kind-${n.kind}${n.line ? ' setting-line-' + n.line : ''}${n.gone ? ' is-gone' : ''}">
          <circle class="web-badge" r="${RC}"/>${pic(n, RC - 3)}
        </g>
        ${spots.map(node).join('')}
        ${!N ? `<text class="web-ring-hint" text-anchor="middle" y="${RC + 24}">No ties yet</text>` : ''}
      </svg>
      ${more ? `<p class="web-ring-more">＋${more} more in the list below</p>` : ''}
    </div>`;
  },
});
