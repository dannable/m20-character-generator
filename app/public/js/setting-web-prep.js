// The Web, step 6a (WEB-PLAN-2026-12-04.md): preparing the next session.
// Any faction, NPC, place or thread can be brought into the next session of a
// chronicle played in this setting. The map's overview lists what is ready and
// can light just those nodes; the session screen (session-prep-ui.js) shows
// them as cards while the session runs.
// Depends on globals from app.js ($, $$, escHtml, toast) and on SettingUI, WebModel.
Object.assign(SettingUI, {
  PREP_KINDS: ['faction', 'cast', 'place', 'thread'],
  _prepChronicles() { return (this._d.chronicles || []).filter(c => c.is_active); },
  _prepHas(chronicleId, kind, id) { return (this._d.prep || []).some(p => p.chronicle_id === chronicleId && p.kind === kind && p.id === id); },
  _prepKeys(chronicleId = null) {
    return new Set((this._d.prep || []).filter(p => chronicleId == null || p.chronicle_id === chronicleId).map(p => WebModel.key(p.kind, p.id)));
  },
  async _prepToggle(chronicleId, kind, id) {
    const on = !this._prepHas(chronicleId, kind, id);
    try {
      this._d.prep = await this._api('PUT', `${this._base()}/prep`, { chronicle_id: chronicleId, kind, id, on });
      toast(on ? 'Added to the next session' : 'Taken out of the next session');
      this._webPanel();
      if (this._web?.prepOnly) this._webApplyPrep();
    } catch (err) { toast(err.message, 'error'); }
  },

  // On a node's panel: one toggle per active chronicle
  _prepNodeHTML(n) {
    if (this._webRO || !this.PREP_KINDS.includes(n.kind)) return '';
    const chs = this._prepChronicles(); if (!chs.length) return '';
    return `<div class="web-prep" role="group" aria-label="Next session">${chs.map(c => {
      const on = this._prepHas(c.id, n.kind, n.id);
      return `<button class="btn-sm ${on ? 'btn-secondary is-on' : 'btn-ghost'} web-prep-btn" data-prep="${c.id}" aria-pressed="${on}">
        ${on ? '✓' : '＋'} Next session${chs.length > 1 ? `: ${escHtml(c.name)}` : ''}</button>`;
    }).join('')}</div>`;
  },

  // On the overview: what each chronicle's next session brings in
  _prepOverviewHTML() {
    if (this._webRO) return '';
    const chs = this._prepChronicles(); if (!chs.length) return '';
    const g = this._webAll, W = this._web;
    const lists = chs.map(c => ({ c, nodes: [...this._prepKeys(c.id)].map(k => g.byKey.get(k)).filter(Boolean) }));
    if (!lists.some(l => l.nodes.length)) return `<h4>Next session</h4>
      <p class="setting-hint">Pick a node and press <strong>＋ Next session</strong> to have it ready on the session screen.</p>`;
    return `<h4>Next session</h4>
      ${lists.filter(l => l.nodes.length).map(l => `${chs.length > 1 ? `<div class="web-filter-h">${escHtml(l.c.name)}</div>` : ''}
        <ul class="web-ties web-prep-list">${l.nodes.map(n => `<li><button class="web-tie-name" data-goto="${escHtml(n.key)}">${escHtml(n.name)}</button>
          <span class="web-tie-phrase">${escHtml(WebModel.KINDS[n.kind])}</span>
          <button class="btn-ghost btn-sm web-prep-x" data-unprep="${l.c.id}|${escHtml(n.key)}" aria-label="Take ${escHtml(n.name)} out of the next session">✕</button></li>`).join('')}</ul>`).join('')}
      ${this._webPhone ? '' : `<label class="web-check"><input type="checkbox" id="web-prep-only"${W.prepOnly ? ' checked' : ''}> Light only these on the map</label>`}`;
  },
  _wirePrep() {
    const root = this._webPanelEl?.() || document;
    const W = this._web;
    $$('[data-prep]', root).forEach(b => b.addEventListener('click', () => {
      const n = this._webAll.byKey.get(W.sel?.key); if (n) this._prepToggle(+b.dataset.prep, n.kind, n.id);
    }));
    $$('[data-unprep]', root).forEach(b => b.addEventListener('click', () => {
      const [cid, key] = b.dataset.unprep.split('|'), n = this._webAll.byKey.get(key); if (n) this._prepToggle(+cid, n.kind, n.id);
    }));
    $('#web-prep-only', root)?.addEventListener('change', e => { W.prepOnly = e.target.checked; this._webApplyPrep(); });
  },
  // "Light only these": the session's nodes stand out, the rest dim
  _webApplyPrep() {
    const keys = this._web.prepOnly ? this._prepKeys() : null;
    for (const el of $$('#web-nodes .web-node')) if (keys) el.classList.toggle('is-dim', !keys.has(el.dataset.node));
    for (const el of $$('#web-edges .web-edge, #web-labels .web-label')) {
      const e = this._webG.edges.find(x => x.key === el.dataset.edge);
      if (e && keys) el.classList.toggle('is-dim', !(keys.has(e.a) && keys.has(e.b)));
    }
    if (!keys) this._webClasses();
  },
});
