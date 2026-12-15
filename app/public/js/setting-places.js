// Living setting, phase 6: places and control (SETTING-PLAN-2026-12-01.md §2.4).
// Extends SettingUI with the Places tab and the place editor. The rules (who
// contests a place, what holding it is worth) are SettingEngine.contestedBy and
// SettingEngine.holdings, shared with the server's turn simulation.
Object.assign(SettingUI, {
  _placeFilter: { line: '', q: '' },
  _place(id) { return (this._d.places || []).find(p => p.id === +id) || null; },
  _placeTypes(line) { return (SettingData._templates?.place_types || []).filter(t => !line || t.line === line); },
  _placeContest(pl) { return SettingEngine.contestedBy(pl, this._d.goals); },
  _ratingWord(n) { return ['', 'Minor', 'Notable', 'Important', 'Major', 'Legendary'][n] || ''; },

  // ── Places tab ─────────────────────────────────────────────────────────────
  _placesHTML() {
    const F = this._placeFilter, ro = this._ro(), all = this._d.places || [];
    const q = F.q.trim().toLowerCase();
    const rows = all.filter(p => (!F.line || p.line === F.line) && (!q || (p.name + ' ' + p.kind).toLowerCase().includes(q)));
    // Group by holder: factions alphabetically, then the unheld
    const groups = new Map();
    for (const p of rows) {
      const k = p.controller_id && this._faction(p.controller_id) ? p.controller_id : 0;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    }
    const order = [...groups.keys()].sort((a, b) => (!a) - (!b) || (this._faction(a)?.name || '').localeCompare(this._faction(b)?.name || ''));
    const chips = `<div class="setting-chips">
      <button class="setting-chip${!F.line ? ' active' : ''}" data-pline="">All</button>
      ${SettingData.LINE_ORDER.filter(l => all.some(p => p.line === l)).map(l => `<button class="setting-chip${F.line === l ? ' active' : ''}" data-pline="${l}">${this._lineLabel(l)}</button>`).join('')}</div>`;
    return `
      <div class="setting-toolbar">${all.length ? chips : ''}
        <input type="search" class="form-input setting-search" id="sp-q" placeholder="Search places" value="${escHtml(F.q)}">
        ${ro ? '' : `<span class="setting-toolbar-actions">${this._rule('places', 'How places work')} <button class="btn-primary btn-sm" id="btn-place-new">+ Place</button></span>`}
      </div>
      ${rows.length ? order.map(k => `
        <div class="setting-place-group">
          <div class="chronicle-info-label">${k ? `${this._glyph(this._faction(k).line)} ${escHtml(this._faction(k).name)}` : 'Unheld'}</div>
          ${groups.get(k).map(p => this._placeRowHTML(p)).join('')}
        </div>`).join('')
      : `<div class="chronicle-empty-state setting-empty">${all.length ? 'No places match.' : `<p><strong>No places yet.</strong></p>
        <p>Places are the ground the factions fight over: a Node, an Elysium, a caern, a freehold, a Haunt, a precinct house.
        A faction that holds a place uncontested gets an extra die on goals that use the Asset it feeds (two dice for a place rated 4 or 5; at most two in all).
        A <strong>Seize</strong> goal takes one, and while it runs the holder gets nothing from it.</p>`}</div>`}`;
  },
  _placeRowHTML(p) {
    const contest = this._placeContest(p);
    const seizing = new Set(this._d.goals.filter(g => g.kind === 'seize' && g.status === 'active' && g.target_place_id === p.id).map(g => g.faction_id));
    return `<button class="setting-place-row${contest.length ? ' contested' : ''}" data-pid="${p.id}">
      <span class="setting-cast-name">${this._glyph(p.line)} <strong>${escHtml(p.name)}</strong>${p.kind ? ` <span class="setting-kind">${escHtml(p.kind)}</span>` : ''}</span>
      <span class="setting-cast-meta">
        <span title="Rating: ${escHtml(this._ratingWord(p.rating))}">${this._pips(p.rating, 5)}</span>
        ${p.asset ? `<span title="Holding it adds dice to goals that use this Asset">feeds ${escHtml(SettingData.ASSETS[p.asset]?.label || p.asset)}</span>` : ''}
        ${contest.map(id => `<span class="setting-badge badge-risk">${seizing.has(id) ? 'Being seized by' : 'Contested by'} ${escHtml(this._faction(id)?.name || '?')}</span>`).join('')}
        ${this._revealBadge('place', p.id)}
      </span>
    </button>`;
  },
  _wirePlaces() {
    $$('.setting-chip[data-pline]').forEach(b => b.addEventListener('click', () => { this._placeFilter.line = b.dataset.pline; this._render(); }));
    const q = $('#sp-q');
    q?.addEventListener('input', () => {
      this._placeFilter.q = q.value; const pos = q.selectionStart;
      $('#setting-body').innerHTML = this._placesHTML(); this._wirePlaces();
      const n = $('#sp-q'); n.focus(); n.setSelectionRange(pos, pos);
    });
    $('#btn-place-new')?.addEventListener('click', () => this._editPlace(null));
    $$('.setting-place-row').forEach(b => b.addEventListener('click', () => this._editPlace(+b.dataset.pid)));
  },

  // ── Place editor ───────────────────────────────────────────────────────────
  async _editPlace(id, presetHolder = null) {
    // The place types come with the sourcebook templates
    try { await SettingData.loadTemplates(); } catch {}
    const p = id ? this._place(id) : null, ro = this._ro();
    const holder0 = presetHolder ? this._faction(presetHolder) : null;
    const v = p || { name: '', line: holder0?.line || this._placeFilter.line || 'mage', kind: '', rating: 2, asset: '', controller_id: presetHolder, contested: [],
      description: '', public_text: '', notes: '' };
    const seizes = p ? this._d.goals.filter(g => g.kind === 'seize' && g.target_place_id === p.id && g.status === 'active') : [];
    const sel = (id2, opts, val) => `<select class="form-input" id="${id2}">${opts.map(([k, l]) => `<option value="${escHtml(k)}"${String(k) === String(val ?? '') ? ' selected' : ''}>${escHtml(l)}</option>`).join('')}</select>`;
    const facs = this._d.factions.filter(f => !f.archived || f.id === v.controller_id || v.contested.includes(f.id));
    this._modal(p ? 'Edit place' : 'New place', `
      <div class="setting-form-grid">
        <label>Name<input class="form-input" id="spl-name" maxlength="120" value="${escHtml(v.name)}" placeholder="The Lincoln Park Node"></label>
        <label>Game line${this._lineSelect('spl-line', v.line)}</label>
        <label>Kind<input class="form-input" id="spl-kind" maxlength="60" list="spl-kinds" value="${escHtml(v.kind)}" placeholder="Node, Elysium, caern, freehold…">
          <datalist id="spl-kinds"></datalist><small class="setting-hint" id="spl-kind-doc"></small></label>
        <label>Rating${sel('spl-rating', [1, 2, 3, 4, 5].map(n => [n, `${n}: ${this._ratingWord(n)}${n >= 4 ? ' (two dice)' : ''}`]), v.rating)}
          <small class="setting-hint">How much it matters: a Node’s rating, a caern’s level, a freehold’s size.</small></label>
        <label>Feeds${sel('spl-asset', [['', '— Nothing —'], ...SettingData.ASSET_ORDER.map(a => [a, SettingData.ASSETS[a].label])], v.asset)}
          <small class="setting-hint">Holding it adds dice to the holder’s goals that use this Asset, while no one contests it.</small></label>
        <label>Held by${sel('spl-holder', [['', '— No one —'], ...facs.map(f => [f.id, f.name])], v.controller_id)}</label>
      </div>
      <div class="setting-block">Contested by <small class="setting-hint">Factions pushing for it. While anyone contests it, the holder gets no dice from it. Up to six.</small>
        <div class="setting-allies" id="spl-contest">${facs.map(f => `<label class="setting-check"><input type="checkbox" class="spl-c" value="${f.id}"${v.contested.includes(f.id) ? ' checked' : ''}${f.id === v.controller_id ? ' disabled' : ''}> ${escHtml(f.name)}</label>`).join('')}</div>
        ${seizes.length ? `<p class="setting-hint">Also contested by ${seizes.map(g => `<strong>${escHtml(this._faction(g.faction_id)?.name || '?')}</strong> (Seize goal “${escHtml(g.title)}”, ${g.progress}/${g.target})`).join(', ')}.</p>` : ''}
      </div>
      <label class="setting-block">Description <small class="setting-hint">Storyteller only.</small><textarea class="form-input" id="spl-desc" rows="3">${escHtml(v.description)}</textarea></label>
      <label class="setting-block">Player-facing text <small class="setting-hint">Players see the name, kind, this text, and who holds it if they know that faction.</small><textarea class="form-input" id="spl-public" rows="2">${escHtml(v.public_text)}</textarea></label>
      ${this._revealHTML('place', p?.id)}
      <label class="setting-block">Secret notes<textarea class="form-input" id="spl-notes" rows="2">${escHtml(v.notes)}</textarea></label>
      ${p && !ro ? `<div class="setting-modal-extra">
        ${this._d.factions.some(f => f.id !== p.controller_id && !f.archived) ? '<button class="btn-ghost btn-sm" id="spl-seize">+ Seize goal for…</button>' : ''}</div>` : ''}`,
      ro ? null : async () => {
        const body = { name: $('#spl-name').value, line: $('#spl-line').value, kind: $('#spl-kind').value, rating: +$('#spl-rating').value,
          asset: $('#spl-asset').value, controller_id: $('#spl-holder').value || null,
          contested: $$('.spl-c').filter(c => c.checked && !c.disabled).map(c => +c.value),
          description: $('#spl-desc').value, public_text: $('#spl-public').value, notes: $('#spl-notes').value };
        $('#modal-confirm').disabled = true;
        try {
          if (p) await this._api('PUT', `${this._base()}/places/${p.id}`, body);
          else await this._api('POST', `${this._base()}/places`, body);
          App.closeModal(); await this._reload(); this._render(); toast('Place saved');
        } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      }, p ? 'Save' : 'Add', 'btn-primary');
    if (ro) $('#modal-confirm').style.display = 'none';
    if (p && !ro) this._modalDelete('spl-delete', 'Delete');
    this._wireReveal();
    const fillKinds = () => {
      const types = this._placeTypes($('#spl-line').value);
      $('#spl-kinds').innerHTML = types.map(t => `<option value="${escHtml(t.name)}">`).join('');
      const t = types.find(x => x.name.toLowerCase() === $('#spl-kind').value.trim().toLowerCase());
      $('#spl-kind-doc').textContent = t ? `${t.summary}${t.page ? ` (${t.page})` : ''}` : '';
    };
    fillKinds();
    $('#spl-line').addEventListener('change', fillKinds);
    $('#spl-kind').addEventListener('input', fillKinds);
    // The holder can't also contest it
    $('#spl-holder').addEventListener('change', e => {
      $$('.spl-c').forEach(c => { const own = c.value === e.target.value; c.disabled = own; if (own) c.checked = false; });
      if (!p && !$('#spl-name').value) { const f = this._faction(+e.target.value); if (f) { $('#spl-line').value = f.line; fillKinds(); } }
    });
    $('#spl-seize')?.addEventListener('click', () => {
      App.closeModal();
      const f = this._d.factions.find(x => x.id !== p.controller_id && !x.archived);
      this._editGoal(null, f.id);
      Object.assign(this._view.draft, { kind: 'seize', target_place_id: p.id, title: `Seize ${p.name}`, asset: 'might', method: 'force' });
      this._render();
    });
    $('#spl-delete')?.addEventListener('click', async () => {
      if (!confirm(`Delete ${p.name}? Goals aimed at it lose their target (a Seize goal is paused) and PC ties to it are kept but unattached.`)) return;
      try { await this._api('DELETE', `${this._base()}/places/${p.id}`); App.closeModal(); await this._reload(); this._render(); toast('Place deleted'); }
      catch (err) { toast(err.message, 'error'); }
    });
  },

  // For the faction editor's side panel
  _factionPlacesHTML(fid) {
    const held = (this._d.places || []).filter(p => p.controller_id === fid);
    const contesting = (this._d.places || []).filter(p => p.controller_id !== fid && this._placeContest(p).includes(fid));
    const h = this._holdings(fid);
    return `<div class="setting-side-block"><div class="chronicle-info-label">Places (${held.length})</div>
      ${held.map(p => `<button class="setting-side-goal setting-side-place" data-pid="${p.id}"><span>⌂ ${escHtml(p.name)}</span>
        <span class="setting-kind">${this._placeContest(p).length ? 'contested' : h.some(x => x.id === p.id) ? `+${h.find(x => x.id === p.id).dice} ${escHtml(SettingData.ASSETS[p.asset]?.label || '')}` : escHtml(p.kind)}</span></button>`).join('') || '<p class="setting-hint">Holds nowhere yet.</p>'}
      ${contesting.length ? `<p class="setting-hint">Contesting: ${contesting.map(p => escHtml(p.name)).join(', ')}</p>` : ''}
      ${this._ro() ? '' : '<button class="btn-ghost btn-sm" id="sf-add-place">+ Place</button>'}</div>`;
  },
});
