// Cabals (CABALS-PLAN-2026-12-11): groups of player characters in a world or
// a chronicle. The world page lists a world's; its Storytellers (approvers and
// owners) make and change them. A chronicle's page shows the cabals brought
// into it: its Storytellers choose which, found its own (2026-12-13, in a world
// or not) and pick the one new characters join. On a setting's Web a cabal is
// a node whose members belong to it and are allied with each other.
// Depends on globals from app.js ($, $$, escHtml, toast, App) and Worlds.
const Cabals = {
  _api(method, url, body) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(async r => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || 'Request failed'); return b; });
  },
  GLYPH: '⁂',
  _names(list) { return list.length ? list.map(m => escHtml(m.name)).join(', ') : '<span class="form-hint">no members yet</span>'; },

  // ── The world page ──
  async attachWorld(wid) {
    const host = $('#world-cabals'); if (!host) return;
    try { this._w = { wid, ...(await this._api('GET', `/api/worlds/${wid}/cabals`)) }; }
    catch { host.remove(); return; }
    this._drawWorld();
  },
  _drawWorld() {
    const host = $('#world-cabals'); if (!host) return;
    const d = this._w;
    host.innerHTML = `<div class="world-section-head"><h3 id="world-cabal-h" class="world-h">Cabals <span class="form-hint">${d.cabals.length || ''}</span></h3>
        ${d.can_manage ? '<button class="btn-ghost btn-sm" id="cabal-new">＋ New cabal</button>' : ''}</div>
      ${d.cabals.length ? `<ul class="cabal-list">${d.cabals.map(c => `<li class="cabal-card">
          <div class="cabal-card-head"><span class="cabal-glyph" aria-hidden="true">${this.GLYPH}</span> <strong>${escHtml(c.name)}</strong>
            ${d.can_manage ? `<button class="btn-ghost btn-sm" data-cabal-edit="${c.id}" aria-label="Edit ${escHtml(c.name)}">✎ Edit</button>` : ''}</div>
          <p class="cabal-members">${this._names(c.members)}</p>
          ${c.description ? `<p class="cabal-desc">${escHtml(c.description)}</p>` : ''}
          ${c.chronicles.length ? `<p class="form-hint">In ${c.chronicles.map(x => escHtml(x.name)).join(', ')}</p>` : ''}
        </li>`).join('')}</ul>`
        : `<p class="chronicle-empty-state">No cabals yet.${d.can_manage ? ' A cabal gathers player characters who work together; bring it into chronicles and stories, and it shows on their setting’s Web.' : ''}</p>`}`;
    $('#cabal-new')?.addEventListener('click', () => this.form(this._w, null, () => this._drawWorld()));
    $$('[data-cabal-edit]').forEach(b => b.addEventListener('click', () => this.form(this._w, this._w.cabals.find(c => c.id === +b.dataset.cabalEdit), () => this._drawWorld())));
  },

  // The cabal form: ctx { wid, pcs, cabals } on a world page, or { cid, wid?,
  // pcs } on a chronicle's; done() after a save, with the new reply in ctx
  form(ctx, c, done) {
    const base = ctx.cid ? `/api/chronicles/${ctx.cid}/cabals` : `/api/worlds/${ctx.wid}/cabals`;
    const urlNew = ctx.cid ? `${base}/new` : base;
    const inWorld = !!ctx.wid;
    const byChron = new Map();
    for (const p of ctx.pcs) { if (!byChron.has(p.chronicle)) byChron.set(p.chronicle, []); byChron.get(p.chronicle).push(p); }
    const on = new Set((c?.members || []).map(m => m.id));
    App.showModal(c ? `Cabal: ${c.name}` : 'New cabal', `<form id="cabal-form" novalidate>
        <div class="form-group"><label class="form-label" for="cf-name">Name</label><input id="cf-name" class="form-input" maxlength="120" value="${escHtml(c?.name || '')}" placeholder="The Lantern Society"></div>
        <fieldset class="wiki-fieldset"><legend class="form-label">Members <span class="form-hint">player characters in this ${inWorld ? 'world’s chronicles' : 'chronicle'}</span></legend>
          ${ctx.pcs.length ? [...byChron].map(([chron, list]) => `<div class="cabal-pick"><span class="form-hint">${escHtml(chron)}</span>
            ${list.map(p => `<label class="web-check"><input type="checkbox" name="cf-member" value="${p.id}"${on.has(p.id) ? ' checked' : ''}> ${escHtml(p.name)}${p.player ? ` <span class="form-hint">(${escHtml(p.player)})</span>` : ''}${Kinds.typeOf(p.character_type) !== Kinds.DEFAULT_TYPE ? ` <span class="form-hint">· ${escHtml(Kinds.type(p.character_type).label)}</span>` : ''}</label>`).join('')}</div>`).join('')
            : `<p class="form-hint">No player characters have joined this ${inWorld ? 'world’s chronicles' : 'chronicle'} yet.</p>`}</fieldset>
        ${ctx.cid ? `<label class="setting-check"><input type="checkbox" id="cf-auto"${!c || c.auto ? ' checked' : ''}> New characters in this chronicle join it</label>` : ''}
        <div class="form-group"><label class="form-label" for="cf-desc">About <span class="form-hint">players see this</span></label>
          <textarea id="cf-desc" class="form-input" rows="3" maxlength="4000">${escHtml(c?.description || '')}</textarea></div>
        <div class="form-group"><label class="form-label" for="cf-notes">Storyteller notes <span class="form-hint">only Storytellers see these</span></label>
          <textarea id="cf-notes" class="form-input" rows="3" maxlength="8000">${escHtml(c?.notes || '')}</textarea></div>
      </form>`, async () => {
      const name = $('#cf-name').value.trim();
      if (!name) { toast('A cabal needs a name.', 'error'); $('#cf-name').focus(); return; }
      const body = { name, description: $('#cf-desc').value, notes: $('#cf-notes').value, member_ids: $$('input[name="cf-member"]:checked').map(x => +x.value) };
      const auto = $('#cf-auto')?.checked;
      if (ctx.cid && !c) body.auto = !!auto;
      try {
        let r = await this._api(c ? 'PUT' : 'POST', c ? `${base}/${c.id}` : urlNew, body);
        // On a chronicle's page: whether new characters join this one
        if (ctx.cid && c && auto !== !!c.auto) r = await this._api('PUT', base, { auto_cabal_id: auto ? c.id : null });
        Object.assign(ctx, r); App.closeModal(); toast(c ? 'Cabal saved' : `${name} founded`); done?.(r);
      } catch (err) { toast(err.message, 'error'); }
    }, c ? 'Save' : 'Create', 'btn-primary');
    const box = document.querySelector('.modal-box');
    if (box) { box.classList.add('setting-modal'); box.style.maxWidth = 'min(560px, 100% - 24px)'; }
    if (c) {
      $('.modal-footer').insertAdjacentHTML('afterbegin', '<button type="button" class="btn-danger btn-sm setting-modal-delete" id="cf-del">Delete</button>');
      $('#cf-del').addEventListener('click', async () => {
        if (!confirm(`Delete the cabal “${c.name}”? Its characters stay; it leaves every chronicle and story.`)) return;
        try { Object.assign(ctx, await this._api('DELETE', `${base}/${c.id}`)); App.closeModal(); toast('Cabal deleted'); done?.(); }
        catch (err) { toast(err.message, 'error'); }
      });
    }
    $('#cabal-form').addEventListener('submit', e => { e.preventDefault(); $('#modal-confirm').click(); });
    $('#cf-name').focus();
  },

  // ── The chronicle page ──
  blockHTML() { return '<div class="chronicle-join-block cabal-block" id="chron-cabals" aria-live="polite"></div>'; },
  async attachChronicle(c) {
    const host = $('#chron-cabals'); if (!host) return;
    try { this._c = { cid: c.id, ...(await this._api('GET', `/api/chronicles/${c.id}/cabals`)) }; }
    catch { host.remove(); return; }
    this._drawChronicle();
  },
  _drawChronicle() {
    const host = $('#chron-cabals'); if (!host) return;
    const d = this._c;
    host.innerHTML = `<div class="chronicle-info-label">Cabals</div>
      ${d.cabals.length ? `<ul class="cabal-mini">${d.cabals.map(c => `<li><span class="cabal-glyph" aria-hidden="true">${this.GLYPH}</span> <strong>${escHtml(c.name)}</strong>
          ${c.auto ? '<span class="setting-badge cabal-auto" title="Characters made in this chronicle, or joining it, go into this cabal">New characters join</span>' : ''}
          ${c.can_edit ? `<button class="btn-ghost btn-sm" data-cabal-edit="${c.id}" aria-label="Edit ${escHtml(c.name)}">✎</button>` : ''}
          ${d.can_manage ? `<button class="btn-ghost btn-sm cabal-out" data-cabal-out="${c.id}" aria-label="Take ${escHtml(c.name)} out of this chronicle">✕</button>` : ''}
          <div class="cabal-members">${c.members.length ? c.members.map(m => `${escHtml(m.name)}${m.here ? '' : ' <span class="form-hint">(not in this chronicle)</span>'}`).join(', ') : '<span class="form-hint">no members yet</span>'}</div></li>`).join('')}</ul>`
        : `<p class="chronicle-join-hint">${d.can_manage ? 'No cabal yet. Start one for the players’ characters: new characters join it, and it shows on the setting’s Web, its members allied.' : 'None yet.'}</p>`}
      ${d.can_manage && (d.available.length || d.can_make) ? `<div class="cabal-add">
        ${d.available.length ? `<select class="form-input" id="cabal-bring" aria-label="Bring a cabal into this chronicle"><option value="">＋ Bring in a cabal…</option>
          ${d.available.map(c => `<option value="${c.id}">${escHtml(c.name)}${c.members.length ? ` (${escHtml(c.members.join(', '))})` : ''}</option>`).join('')}</select>` : ''}
        ${d.can_make ? '<button class="btn-ghost btn-sm" id="cabal-found">＋ New cabal</button>' : ''}</div>` : ''}`;
    const put = async body => {
      try { Object.assign(this._c, await this._api('PUT', `/api/chronicles/${d.cid}/cabals`, body)); this._drawChronicle(); }
      catch (err) { toast(err.message, 'error'); }
    };
    const ctx = () => ({ cid: d.cid, wid: d.world_id, pcs: d.pcs, cabals: d.cabals });
    const after = r => { if (r) Object.assign(this._c, r); this._drawChronicle(); };
    $('#cabal-bring')?.addEventListener('change', e => { if (e.target.value) put({ cabal_ids: [...d.cabals.map(c => c.id), +e.target.value] }); });
    $$('[data-cabal-out]').forEach(b => b.addEventListener('click', () => put({ cabal_ids: d.cabals.filter(c => c.id !== +b.dataset.cabalOut).map(c => c.id) })));
    $$('[data-cabal-edit]').forEach(b => b.addEventListener('click', () => {
      const x = ctx(); this.form(x, d.cabals.find(c => c.id === +b.dataset.cabalEdit), r => after(r || x));
    }));
    $('#cabal-found')?.addEventListener('click', () => { const x = ctx(); this.form(x, null, r => after(r)); });
  },
};

// ── On the setting's Web: a cabal's panel ──
if (typeof SettingUI !== 'undefined') Object.assign(SettingUI, {
  _webCabal(id) { return (this._d.players?.cabals || []).find(c => c.id === id) || null; },
  _webCabalPanelHTML(n) {
    const c = this._webCabal(n.id) || { members: [], description: '' };
    const pcs = new Map((this._d.players?.pcs || []).map(p => [p.id, p]));
    const members = c.members.map(id => pcs.get(id)).filter(Boolean);
    return `${this._webPanelHead(escHtml(n.name), 'Cabal')}
      <div class="web-panel-body">
        ${c.description ? `<div class="web-desc"><p>${escHtml(c.description)}</p></div>` : ''}
        <h4>Members <span class="setting-count">${members.length}</span></h4>
        ${members.length ? `<ul class="web-ties">${members.map(p => `<li class="web-tie web-cat-alliance"><span class="web-tie-swatch" aria-hidden="true"></span>
          <span class="web-tie-text"><button class="web-tie-name" data-goto="pc:${p.id}">${escHtml(p.name)}</button></span></li>`).join('')}</ul>`
          : '<p class="setting-hint">None of its members play in this setting’s chronicles yet.</p>'}
        ${this._chron ? this._chronNodeHTML(n) : ''}
        <p class="setting-hint">A cabal’s ties come from who is in it: its members belong to it and are allied with each other. Change who is in it on ${c.world_id ? 'the world page, or ' : ''}${c.chronicle_id ? 'its chronicle’s page' : 'a chronicle’s page'}.</p>
        <div class="web-node-acts">
          ${!this._webRO && c.world_id ? '<button class="btn-secondary btn-sm" id="web-cabal-world">Open the world</button>' : ''}
          ${this._webPhone || this._webRO ? '' : `<button class="btn-ghost btn-sm" id="web-node-pin">${this._web.pos.get(n.key)?.pinned ? 'Unpin' : 'Pin here'}</button>`}
        </div>
      </div>`;
  },
});
