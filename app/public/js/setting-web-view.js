// The Web, read-only (WEB-PLAN-2026-12-04.md, step 4): the map of what one
// character knows. The server builds the data from reveals (playerWeb in
// server/setting-players.js); this draws it with the Storyteller's own map
// code (setting-web-ui.js, setting-web-phone.js) with every editing control
// turned off. Used on the player's Setting page and by the Storyteller's
// "See as player…". Positions are the viewer's own: kept in this browser.
const WebView = {
  // host: the element to draw in. data: the player view's `web`.
  // opts: { cid, charId, who, layout?: [{ kind, id, x, y }], store?: bool }
  create(host, data, opts) {
    const key = `${data.setting?.id}:${opts.charId}`;
    const v = Object.create(SettingUI);
    Object.assign(v, {
      _webRO: true, _host: host, _opts: opts, _c: { id: 'view:' + key }, _view: null, _tab: 'web',
      _web: null, _webAll: null, _webG: null, _webKeys: null, _webMenuOut: null, _webRaf: 0, _webSaveT: 0, _webMq: null, _webPhone: false,
      _ro() { return true; },
      _render() { if (!host.isConnected) return; host.innerHTML = this._webHTML(); this._wireWeb(); },
      _portraitUrl(kind, id) {
        const p = (this._d.portraits || []).find(x => x.kind === kind && x.id === id);
        return p ? `/api/chronicles/${opts.cid}/setting/player/portraits/${kind}/${id}?character_id=${opts.charId}&v=${p.v}` : '';
      },
      _webWatchWidth() {
        if (this._webMq) return;
        this._webMq = matchMedia(this.WEB_PHONE_MQ);
        const on = () => { if (host.isConnected) this._render(); else this._webMq.removeEventListener?.('change', on); };
        this._webMq.addEventListener?.('change', on);
      },
      _webSaveLayout() {
        if (!opts.store) return;
        clearTimeout(this._webSaveT);
        this._webSaveT = setTimeout(() => {
          const nodes = [...this._web.pos.entries()].filter(([, p]) => p.pinned).map(([k, p]) => ({ ...WebModel.parseKey(k), x: Math.round(p.x), y: Math.round(p.y), pinned: true, scope: p.scope || '' }));
          try { localStorage.setItem('m20-web-view:' + key, JSON.stringify(nodes.slice(0, 400))); } catch {}
        }, 600);
      },
    });
    v.setData(data);
    return v;
  },
};

// Shared by every view object (they inherit from SettingUI)
Object.assign(SettingUI, {
  // New data for a view: keep the map where it is
  setData(data) {
    let layout = this._opts.layout || null;
    if (!layout && this._opts.store) {
      try { layout = JSON.parse(localStorage.getItem(`m20-web-view:${data.setting?.id}:${this._opts.charId}`) || 'null'); } catch {}
    }
    this._d = { ...data, layout: Array.isArray(layout) ? layout : [] };
  },

  // ── The read-only panel ───────────────────────────────────────────────────
  _webViewPanelHTML() {
    const W = this._web;
    if (W.sel?.type === 'node' && this._webAll.byKey.get(W.sel.key)) return this._webViewNodeHTML(W.sel.key);
    if (W.sel?.type === 'edge') { const html = this._webViewEdgeHTML(W.sel.key); if (html) return html; }
    return this._webViewOverviewHTML();
  },
  _webViewEmptyHTML() {
    return `<p><strong>Nothing on the map yet.</strong></p>
      <p>As ${escHtml(this._opts.who)} learns about the city, the factions, people, places and threads appear here, with the ties between them.</p>`;
  },
  _webViewOverviewHTML() {
    const g = this._webAll, count = k => g.nodes.filter(n => n.kind === k).length;
    const kinds = Object.entries(WebModel.KINDS).filter(([k]) => count(k));
    return `<div class="web-panel-body">
      <h3 tabindex="-1">What ${escHtml(this._opts.who)} knows</h3>
      ${g.nodes.length ? `<p class="web-counts">${kinds.map(([k, l]) => `<span><strong>${count(k)}</strong> ${l.toLowerCase()}${count(k) === 1 ? '' : 's'}</span>`).join('')}<span><strong>${(this._d.links || []).length}</strong> link${(this._d.links || []).length === 1 ? '' : 's'}</span></p>` : ''}
      <ul class="web-tips">
        <li>Click a name on the map to see what ties it to the rest.</li>
        <li>Drag to move things around; this browser remembers where you put them.</li>
        <li>Scroll or pinch to zoom, drag the background to pan. <kbd>/</kbd> finds.</li>
      </ul>
      <h4>Key</h4>
      <ul class="web-legend">${['alliance', 'hostile', 'hierarchy', 'blood', 'secret', 'neutral', 'structure'].map(c => `<li><svg width="34" height="10" aria-hidden="true"><line class="web-key web-cat-${c}${c === 'structure' ? ' web-src-structure' : ''}" x1="2" y1="5" x2="32" y2="5"/></svg> ${WebModel.CATS[c]}</li>`).join('')}</ul>
      <p class="setting-hint">Only what you have learned in play is shown. The Storyteller adds to it as the story goes on.</p>
    </div>`;
  },
  _webViewNodeHTML(key) {
    const n = this._webAll.byKey.get(key), ties = WebModel.tiesOf(this._webAll, key);
    const rec = this._webRecord(n), pic = this._portraitUrl(n.kind, n.id);
    const tieRow = t => `<li class="web-tie web-cat-${t.edge.cat}">
        <span class="web-tie-swatch" aria-hidden="true"></span>
        <span class="web-tie-text"><span class="web-tie-phrase">${escHtml(t.phrase)}</span>
          <button class="web-tie-name" data-goto="${escHtml(t.other.key)}">${escHtml(t.other.name)}</button>
          ${t.edge.src === 'link' && t.edge.label !== WebModel.TYPES[t.edge.type]?.label ? `<span class="web-tie-label">“${escHtml(t.edge.label)}”</span>` : ''}</span>
        ${t.edge.src === 'link' ? this._pips(t.edge.strength, 5) : ''}
      </li>`;
    const groups = [['link', 'Ties'], ['structure', 'Membership and holdings']];
    const about = n.kind === 'cabal' ? (rec?.description || '') : (rec?.public_text || '');
    return `${this._webPanelHead(escHtml(n.name), `${n.line ? this._glyph(n.line) + ' ' : ''}${escHtml(WebModel.KINDS[n.kind])}${n.sub && n.sub !== WebModel.KINDS[n.kind] ? ' · ' + escHtml(n.sub) : ''}${n.status ? ' · ' + escHtml(n.status) : ''}`)}
      <div class="web-panel-body">
        ${pic ? `<div class="web-portrait-row"><div class="web-portrait"><img src="${escHtml(pic)}" alt="Portrait of ${escHtml(n.name)}"></div></div>` : ''}
        ${about ? `<div class="web-desc"><p>${escHtml(about)}</p></div>` : ''}
        ${this._questViewHTML(n)}
        ${groups.map(([src, h]) => { const list = ties.filter(t => t.edge.src === src); return list.length ? `<h4>${h} <span class="setting-count">${list.length}</span></h4><ul class="web-ties">${list.map(tieRow).join('')}</ul>` : ''; }).join('')}
        ${!ties.length ? '<p class="setting-hint">Nothing you know ties it to anything else yet.</p>' : ''}
        ${this._journalViewNodeHTML(n)}
      </div>`;
  },
  _webViewEdgeHTML(key) {
    const e = this._webAll.edges.find(x => x.key === key); if (!e) return '';
    const a = this._webAll.byKey.get(e.a), b = this._webAll.byKey.get(e.b);
    const title = e.src === 'link' ? (WebModel.TYPES[e.type]?.label || 'Link') : e.label;
    return `${this._webPanelHead(escHtml(title), `${escHtml(a.name)} ${e.directed ? '→' : '⇄'} ${escHtml(b.name)}`)}
      <div class="web-panel-body">
        <p class="web-view-reads"><button class="web-tie-name" data-goto="${escHtml(a.key)}">${escHtml(a.name)}</button>
          ${escHtml(WebModel.phrase(e, true))} <button class="web-tie-name" data-goto="${escHtml(b.key)}">${escHtml(b.name)}</button>.</p>
        ${e.src === 'link' && e.label !== WebModel.TYPES[e.type]?.label ? `<p class="web-tie-label">“${escHtml(e.label)}”</p>` : ''}
        ${e.src === 'link' ? `<div class="setting-block"><span>Strength</span> ${this._pips(e.strength, 5)}</div>` : ''}
      </div>`;
  },

  // ── The Storyteller's "See as player…" ───────────────────────────────────
  _webSeeAsOptions() {
    if (this._chron) return '';
    const pcs = this._d.players?.pcs || [];
    return pcs.length ? `<select class="form-input web-seeas" id="web-seeas" aria-label="See the web as a player sees it">
      <option value="">See as player…</option>${pcs.map(p => `<option value="${p.id}">${escHtml(p.name)}</option>`).join('')}</select>` : '';
  },
  _webWireSeeAs() {
    $('#web-seeas')?.addEventListener('change', e => { const id = +e.target.value; if (id) this._webSeeAs(id); });
  },
  async _webSeeAs(pcId) {
    const W = this._web, pc = (this._d.players?.pcs || []).find(p => p.id === pcId); if (!pc) return;
    W.asPc = { id: pc.id, name: pc.name, cid: pc.chronicle_id, data: null };
    this._render();
  },
  _webSeeAsHTML() {
    const A = this._web.asPc, pcs = this._d.players?.pcs || [];
    return `<div class="web-asbar" role="status">
        <span>You are seeing what <strong>${escHtml(A.name)}</strong> knows<span class="web-asbar-long">: exactly the map their player sees</span>.</span>
        ${pcs.length > 1 ? `<select class="form-input web-seeas" id="web-asswitch" aria-label="See as another player">${pcs.map(p => `<option value="${p.id}"${p.id === A.id ? ' selected' : ''}>${escHtml(p.name)}</option>`).join('')}</select>` : ''}
        <button class="btn-primary btn-sm" id="web-asback" aria-label="Back to the full web">← <span class="web-asbar-long">Back to the full web</span><span class="web-asbar-short">Full web</span></button>
      </div>
      <div id="web-view-host"><div class="chronicle-loading">Loading…</div></div>`;
  },
  async _wireWebSeeAs() {
    const W = this._web, A = W.asPc;
    // The editor's own keys (undo and the rest) stay off while viewing
    if (this._webKeys) { document.removeEventListener('keydown', this._webKeys); this._webKeys = null; }
    $('#web-asback').addEventListener('click', () => { W.asPc = null; this._webViewer = null; this._render(); });
    $('#web-asswitch')?.addEventListener('change', e => this._webSeeAs(+e.target.value));
    try {
      if (!A.data) A.data = (await this._api('GET', `/api/chronicles/${A.cid}/setting/player?character_id=${A.id}`)).web;
    } catch (err) { const h = $('#web-view-host'); if (h) h.innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    const host = $('#web-view-host'); if (!host || W.asPc !== A) return;
    // Start from the Storyteller's own layout, so the map looks familiar; a
    // re-render keeps the view's own moves
    const prev = this._webViewer?._opts.charId === A.id ? this._webViewer : null;
    const pos = prev?._web?.pos || W.pos || new Map();
    const layout = [...pos.entries()].map(([k, p]) => ({ ...WebModel.parseKey(k), x: p.x, y: p.y, pinned: p.pinned }));
    const v = this._webViewer = WebView.create(host, A.data, { cid: A.cid, charId: A.id, who: A.name, layout });
    if (prev?._web) Object.assign(v._webState(), { sel: prev._web.sel, focus: prev._web.focus, filter: prev._web.filter, scale: prev._web.scale, tx: prev._web.tx, ty: prev._web.ty, fitted: prev._web.fitted });
    v._render();
  },
});
