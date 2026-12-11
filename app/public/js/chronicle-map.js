// The chronicle map (CABALS-PLAN-2026-12-11, phase 2): a chronicle's own view
// of a setting's Web, for sketching its stories. It shows what the chronicle
// uses: the places, NPCs and threads its scenes use, the factions those belong
// to, and its player characters and cabals; its Storytellers bring others in
// or leave them out. It has its own layout and one level (no inner maps).
// Everything else is the setting's Web: changing a node changes the setting.
// Depends on SettingUI (setting-ui.js, setting-web-*.js), WebModel, Stories.
Object.assign(SettingUI, {
  async openChronicleMap(cid, opts = {}) {
    App.showPage('chronicle');
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    let m;
    try { m = await this._api('GET', `/api/chronicles/${cid}/map${opts.setting ? `?setting=${opts.setting}` : ''}`); }
    catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    if (this._c?.id !== m.setting_id) this._cal = { month: null, day: null };
    this._c = { id: m.setting_id }; this._from = { id: cid, name: m.chronicle.name };
    this._view = null; this._titleEditing = false; this._tab = 'web'; this._chron = m;
    const primary = m.settings.find(s => s.primary)?.id;
    Router.set(`/chronicles/${cid}/map${m.setting_id !== primary ? `?setting=${m.setting_id}` : ''}`, { view: 'chronicle-map', id: cid });
    try { await this._reload(); }
    catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
    if (opts.select) {
      // Off this map: the setting's whole Web has it
      if (!this._webAll?.byKey.has(opts.select)) {
        if (!this._chronFull?.byKey.has(opts.select)) return toast('That is no longer on the setting’s Web.', 'error');
        await this.open(m.setting_id, { from: { id: cid, name: m.chronicle.name }, tab: 'web' });
        toast(`${this._webAll?.byKey.get(opts.select)?.name || 'It'} isn’t on the chronicle map; here it is on the whole setting.`);
      }
      this._webGoTo(opts.select);
    }
  },

  // The setting's Web, cut down to this chronicle's nodes
  _chronGraph() {
    const full = this._chronFull = WebModel.build(this._d), m = this._chron;
    const hidden = new Set(m.hidden), why = new Map();
    for (const [k, w] of Object.entries(m.used)) why.set(k, w);
    for (const k of m.shown) if (!why.has(k)) why.set(k, ['Brought in by hand']);
    const keys = new Set([...why.keys()].filter(k => full.byKey.has(k) && !hidden.has(k)));
    // The factions its NPCs and places belong to come along
    const more = new Map();
    for (const e of full.edges) {
      if (e.src !== 'structure') continue;
      for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) {
        if (!/^(cast|place):/.test(x) || !keys.has(x) || !y.startsWith('faction:') || keys.has(y) || hidden.has(y)) continue;
        if (!more.has(y)) more.set(y, []);
        const w = `Tied to ${full.byKey.get(x).name}`;
        if (more.get(y).length < 6 && !more.get(y).includes(w)) more.get(y).push(w);
      }
    }
    for (const [k, w] of more) { keys.add(k); why.set(k, w); }
    this._chronWhy = why;
    const nodes = full.nodes.filter(n => keys.has(n.key));
    return { nodes, edges: full.edges.filter(e => keys.has(e.a) && keys.has(e.b)), byKey: new Map(nodes.map(n => [n.key, n])) };
  },

  _chronRender() {
    const m = this._chron, st = this._d.setting;
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page setting-page setting-ws is-web in-web chron-map-page">
        <div class="session-top setting-top">
          <button class="btn-ghost" id="setting-back" title="Back to ${escHtml(m.chronicle.name)}" aria-label="Back to ${escHtml(m.chronicle.name)}">← ${escHtml(m.chronicle.name)}</button>
          <div class="setting-title"><h2 class="setting-title-text" tabindex="-1">Chronicle map</h2>
            <span class="chron-map-sub">${escHtml(m.chronicle.name)} in ${escHtml(st.name)}</span></div>
          ${m.settings.length > 1 ? `<label class="chron-map-pick"><span class="sr-only">Setting</span><select class="form-input" id="chron-map-setting" aria-label="Which setting">
            ${m.settings.map(s => `<option value="${s.id}"${s.id === m.setting_id ? ' selected' : ''}>${escHtml(s.name)}${s.primary ? ' (its own)' : ''}</option>`).join('')}</select></label>` : ''}
          <span class="chron-map-acts">
            <button class="btn-secondary btn-sm" id="chron-map-stories">Stories and scenes</button>
            <button class="btn-ghost btn-sm" id="chron-map-whole" title="Open the setting, with its whole Web">The whole setting</button>
          </span>
        </div>
        <div id="setting-body">${this._webHTML()}</div>
      </div>`;
    $('#setting-back').addEventListener('click', () => Chronicle.showDetail(m.chronicle.id));
    $('#chron-map-stories').addEventListener('click', () => Stories.open(m.chronicle.id));
    $('#chron-map-whole').addEventListener('click', () => this.open(m.setting_id, { from: { id: m.chronicle.id, name: m.chronicle.name }, tab: 'web' }));
    $('#chron-map-setting')?.addEventListener('change', e => this.openChronicleMap(m.chronicle.id, { setting: +e.target.value }));
    this._wireWeb();
  },

  // ── The panel ──
  _chronOverviewHTML() {
    const g = this._webAll, full = this._chronFull, m = this._chron;
    const count = k => g.nodes.filter(n => n.kind === k).length;
    const off = full.nodes.filter(n => !g.byKey.has(n.key));
    const left = m.hidden.map(k => full.byKey.get(k)).filter(Boolean);
    return `<div class="web-panel-body">
      <h3 tabindex="-1">The chronicle map</h3>
      ${g.nodes.length ? `<p class="web-counts">${Object.entries(WebModel.KINDS).filter(([k]) => count(k)).map(([k, l]) => `<span><strong>${count(k)}</strong> ${l.toLowerCase()}${count(k) === 1 ? '' : 's'}</span>`).join('')}</p>`
        : '<p><strong>Nothing on it yet.</strong> Give a scene a place, NPCs or threads, or bring something in from the setting.</p>'}
      <p class="setting-hint">What ${escHtml(m.chronicle.name)} uses in ${escHtml(this._d.setting.name)}: the places, NPCs and threads its scenes use, the factions they belong to, and its player characters and cabals. You arrange this map on its own; changing a node changes it in the setting too.</p>
      ${off.length ? `<label class="form-label" for="chron-bring">Bring in from the setting</label>
        <select class="form-input" id="chron-bring"><option value="">Choose…</option>
          ${Object.entries(WebModel.KINDS).map(([k, l]) => { const list = off.filter(n => n.kind === k).sort((a, b) => a.name.localeCompare(b.name));
            return list.length ? `<optgroup label="${escHtml(l)}s">${list.map(n => `<option value="${escHtml(n.key)}">${escHtml(n.name)}</option>`).join('')}</optgroup>` : ''; }).join('')}
        </select>` : ''}
      ${left.length ? `<h4>Left off <span class="setting-count">${left.length}</span></h4>
        <ul class="web-ties">${left.map(n => `<li class="chron-left"><span class="web-tie-text"><strong>${escHtml(n.name)}</strong> <span class="web-tie-phrase">${escHtml(WebModel.KINDS[n.kind])}</span></span>
          <button class="btn-ghost btn-sm" data-chron-reset="${escHtml(n.key)}" aria-label="Put ${escHtml(n.name)} back on this map">Put back</button></li>`).join('')}</ul>` : ''}
      <h4>How to</h4>
      <ul class="web-tips">
        <li>Click a node to see why it is here, and its ties to things off this map: <strong>＋ Bring in</strong> adds one.</li>
        <li><strong>Drag</strong> nodes to arrange this map. The setting’s own Web keeps its layout.</li>
        <li>Double-click empty space to add a node: it joins the setting, and shows here.</li>
      </ul>
    </div>`;
  },
  _chronNodeHTML(n) {
    const why = this._chronWhy?.get(n.key) || [];
    const seen = new Set(), off = [];
    for (const t of WebModel.tiesOf(this._chronFull, n.key)) {
      if (this._webAll.byKey.has(t.other.key) || seen.has(t.other.key)) continue;
      seen.add(t.other.key); off.push(t);
    }
    return `<div class="chron-node">
      <h4>On this chronicle’s map</h4>
      <ul class="chron-why">${why.map(w => `<li>${escHtml(w)}</li>`).join('')}</ul>
      <button class="btn-ghost btn-sm" data-chron-hide="${escHtml(n.key)}">Leave it off this map</button>
      ${off.length ? `<h4>Ties off this map <span class="setting-count">${off.length}</span></h4>
        <ul class="web-ties">${off.slice(0, 30).map(t => `<li class="web-tie web-cat-${t.edge.cat}${t.edge.hidden ? ' is-hidden' : ''}"><span class="web-tie-swatch" aria-hidden="true"></span>
          <span class="web-tie-text"><span class="web-tie-phrase">${escHtml(t.phrase)}</span> <strong>${escHtml(t.other.name)}</strong></span>
          <button class="btn-ghost btn-sm" data-chron-show="${escHtml(t.other.key)}" aria-label="Bring ${escHtml(t.other.name)} onto this map">＋ Bring in</button></li>`).join('')}</ul>` : ''}
    </div>`;
  },
  _wireChron(root) {
    const m = this._chron;
    $$('[data-chron-show]', root).forEach(b => b.addEventListener('click', () => this._chronSet(b.dataset.chronShow, true)));
    $$('[data-chron-reset]', root).forEach(b => b.addEventListener('click', () => this._chronSet(b.dataset.chronReset, null)));
    // Brought in by hand: back to nothing; otherwise left out on purpose
    $$('[data-chron-hide]', root).forEach(b => b.addEventListener('click', () => { const k = b.dataset.chronHide; this._chronSet(k, m.shown.includes(k) && !m.used[k] ? null : false); }));
    $('#chron-bring', root)?.addEventListener('change', e => { if (e.target.value) this._chronSet(e.target.value, true); });
  },
  async _chronPick(key, shown) {
    const m = this._chron;
    this._chron = await this._api('PUT', `/api/chronicles/${m.chronicle.id}/map/${m.setting_id}/nodes`, { ...WebModel.parseKey(key), shown });
  },
  async _chronSet(key, shown) {
    try {
      await this._chronPick(key, shown);
      const W = this._web, name = this._chronFull.byKey.get(key)?.name || 'It';
      W.panel = null;
      const on = this._chronGraph().byKey.has(key);
      W.sel = on ? { type: 'node', key } : null;
      this._render();
      if (on) this._webCenterOn(key);
      toast(on ? `${name} is on this map` : `${name} is off this map`);
    } catch (err) { toast(err.message, 'error'); }
  },
});
