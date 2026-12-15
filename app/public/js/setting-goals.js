// Living setting, phase 3: faction goals and downtime turns. Extends SettingUI
// (setting-ui.js) with the Goals and Turns tabs, the goal editor and Advance
// Time. Pool maths come from SettingEngine (setting-engine.js), shared with the
// server's turn simulation.
Object.assign(SettingUI, {
  _goalFilter: { status: 'open', faction: '' },
  _turn: null,            // the turn shown on the Turns tab (draft or past)
  _reportDirty: false,    // has the Storyteller edited the suggested report?

  _goal(id) { return this._d.goals.find(g => g.id === +id) || null; },
  _draftTurn() { return this._d.turns.find(t => t.status === 'draft') || null; },
  _castMap() { return Object.fromEntries(this._d.cast.map(k => [k.id, k])); },
  _relation(a, b) { if (!a || !b) return 0; const r = this._relValue(a, b); return r ? r.value : 0; },
  // Who a goal is aimed at: its target faction, or whoever holds its target place
  _goalTarget(g) {
    if (g.target_faction_id) return this._faction(g.target_faction_id);
    const pl = g.target_place_id ? this._place(g.target_place_id) : null;
    return pl?.controller_id && pl.controller_id !== g.faction_id ? this._faction(pl.controller_id) : null;
  },
  _holdings(fid) { return SettingEngine.holdings(fid, this._d.places || [], this._d.goals); },
  _goalPool(g) {
    const f = this._faction(g.faction_id); if (!f) return null;
    const t = this._goalTarget(g);
    return SettingEngine.pool(f, g, { cast: this._castMap(), target: t, relation: this._relation(f.id, t?.id), lead: true, holdings: this._holdings(f.id) });
  },

  // A Blades-style clock for up to 12 segments; a bar above that
  _clock(progress, target, size = 44) {
    const pct = Math.round(100 * Math.min(progress, target) / Math.max(1, target));
    if (target > 12) {
      return `<span class="setting-bar" title="${progress} of ${target}" role="img" aria-label="${progress} of ${target} successes"><i style="width:${pct}%"></i><b>${progress}/${target}</b></span>`;
    }
    const c = size / 2, r = c - 2;
    let segs = '';
    if (target === 1) segs = `<circle cx="${c}" cy="${c}" r="${r}" class="clk-seg${progress >= 1 ? ' on' : ''}"/>`;
    else for (let i = 0; i < target; i++) {
      const a0 = (-90 + i * 360 / target) * Math.PI / 180, a1 = (-90 + (i + 1) * 360 / target) * Math.PI / 180;
      segs += `<path class="clk-seg${i < progress ? ' on' : ''}" d="M${c},${c} L${(c + r * Math.cos(a0)).toFixed(2)},${(c + r * Math.sin(a0)).toFixed(2)} A${r},${r} 0 0 1 ${(c + r * Math.cos(a1)).toFixed(2)},${(c + r * Math.sin(a1)).toFixed(2)} Z"/>`;
    }
    return `<svg class="setting-clock" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${progress} of ${target} successes"><title>${progress} of ${target}</title>${segs}</svg>`;
  },
  _poolLine(p) {
    return `${p.parts.map(x => `${escHtml(x.label)} ${x.n < 0 ? '−' + -x.n : x.n}`).join(' + ').replace(/\+ −/g, '− ')} = <b>${p.dice}</b> dice`;
  },
  _diffLine(d, parts) {
    const extra = parts.filter(x => x.label !== 'Base');
    return `difficulty <b>${d}</b>${extra.length ? ` <span class="setting-hint" style="display:inline">(${extra.map(x => `${escHtml(x.label)} ${x.n > 0 ? '+' : '−'}${Math.abs(x.n)}`).join(', ')})</span>` : ''}`;
  },
  _relDays(iso) {
    const now = this._d.calendar.now; if (!now || !iso) return '';
    const n = SettingAstro.diffDays(now, iso);
    return n === 0 ? 'today' : n > 0 ? `in ${n} day${n > 1 ? 's' : ''}` : `${-n} day${n < -1 ? 's' : ''} ago`;
  },
  _statusLabel(s) { return { active: 'Active', paused: 'Paused', complete: 'Complete', failed: 'Failed', abandoned: 'Abandoned' }[s] || s; },

  // ── Advance Time ───────────────────────────────────────────────────────────
  async _advanceTo(iso) {
    try {
      const t = await this._api('POST', `${this._base()}/turns`, { to: iso });
      await this._reload();
      this._turn = t; this._reportDirty = false;
      this._go('turns');
      const n = t.entries.filter(e => !e.skipped).length;
      toast(n ? `${n} roll${n > 1 ? 's' : ''} to review` : 'Nothing was due; review and commit to move the date');
    } catch (err) { toast(err.message, 'error'); }
  },

  // ── Goals tab ──────────────────────────────────────────────────────────────
  _goalsHTML() {
    const F = this._goalFilter, ro = this._ro(), draft = this._draftTurn();
    const open = s => s === 'active' || s === 'paused';
    const rows = this._d.goals.filter(g => (F.status === 'all' || (F.status === 'open' ? open(g.status) : !open(g.status)))
      && (!F.faction || String(g.faction_id) === F.faction))
      .sort((a, b) => (open(b.status) - open(a.status)) || ((a.deadline || '9999') .localeCompare(b.deadline || '9999')) || (a.next_roll || '').localeCompare(b.next_roll || ''));
    return `
      ${draft ? this._draftBannerHTML(draft) : ''}
      <div class="setting-toolbar">
        <select class="form-input setting-select" id="sg-status">
          ${[['open', 'Active and paused'], ['done', 'Finished'], ['all', 'All goals']].map(([k, l]) => `<option value="${k}"${F.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <select class="form-input setting-select" id="sg-faction"><option value="">All factions</option>
          ${this._d.factions.map(f => `<option value="${f.id}"${F.faction === String(f.id) ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select>
        ${ro || !this._d.factions.length ? '' : '<span class="setting-toolbar-actions"><button class="btn-primary btn-sm" id="btn-goal-new">+ Goal</button></span>'}
      </div>
      ${rows.length ? `<div class="setting-goal-list">${rows.map(g => this._goalCardHTML(g)).join('')}</div>`
        : `<div class="chronicle-empty-state setting-empty">${this._d.goals.length ? 'No goals match.' : this._d.factions.length
          ? `<p><strong>No goals yet.</strong></p><p>A goal is a faction's long project, rolled as an M20 extended action each time you advance the calendar. Start one from a faction's sourcebook goal ideas.</p>`
          : '<p>Add a faction first; goals belong to factions.</p>'}</div>`}`;
  },
  _draftBannerHTML(t) {
    return `<div class="setting-draft-banner"><span>A turn to <strong>${escHtml(this._date(t.to_date, { day: 'numeric', month: 'short', year: 'numeric' }))}</strong> is waiting for your review.</span>
      <button class="btn-primary btn-sm" data-review-turn="${t.id}">Review turn</button></div>`;
  },
  _goalCardHTML(g) {
    const f = this._faction(g.faction_id), p = this._goalPool(g), t = g.target_faction_id && this._faction(g.target_faction_id);
    const pl = g.target_place_id && this._place(g.target_place_id);
    const K = SettingEngine.KINDS[g.kind], S = SettingEngine.SCOPES[g.scope];
    return `<button class="setting-goal-card status-${escHtml(g.status)}" data-gid="${g.id}">
      ${this._clock(g.progress, g.target)}
      <span class="setting-goal-main">
        <span class="setting-goal-title"><strong>${escHtml(g.title)}</strong>
          ${g.kind !== 'standard' ? `<span class="setting-badge">${escHtml(K.label)}</span>` : ''}
          ${g.all_or_nothing ? '<span class="setting-badge badge-risk" title="A botch wipes all progress and ends it">All or nothing</span>' : ''}
          ${g.status !== 'active' ? `<span class="setting-badge">${escHtml(this._statusLabel(g.status))}</span>` : ''}</span>
        <span class="setting-goal-meta">
          ${f ? `${this._glyph(f.line)} ${escHtml(f.name)}` : '?'}${t ? ` → ${escHtml(t.name)}` : ''}${pl ? ` → <span class="setting-place-ref">⌂ ${escHtml(pl.name)}</span>` : ''}
          · ${escHtml(S.label)} ${g.progress}/${g.target}
          ${p ? `· ${escHtml(SettingData.ASSETS[g.asset].label)} + ${escHtml(SettingData.METHODS[g.method].label)} <b>${p.dice}</b> @ ${p.difficulty}` : ''}
        </span>
        <span class="setting-goal-meta">
          ${g.status === 'active' && g.next_roll ? `Next roll ${escHtml(this._shortDate(g.next_roll))} (${this._relDays(g.next_roll)})` : ''}
          ${g.deadline ? ` · <span class="${g.deadline < (this._d.calendar.now || '') && g.status === 'active' ? 'setting-rel-neg' : ''}">Deadline ${escHtml(this._shortDate(g.deadline))}${g.status === 'active' ? ' (' + this._relDays(g.deadline) + ')' : ''}</span>` : ''}
          ${g.completed_on ? ` · ${g.status === 'complete' ? 'Completed' : 'Ended'} ${escHtml(this._shortDate(g.completed_on))}` : ''}
        </span>
      </span>
    </button>`;
  },
  _wireGoals() {
    $('#sg-status').addEventListener('change', e => { this._goalFilter.status = e.target.value; this._render(); });
    $('#sg-faction').addEventListener('change', e => { this._goalFilter.faction = e.target.value; this._render(); });
    $('#btn-goal-new')?.addEventListener('click', () => this._editGoal(null, this._goalFilter.faction ? +this._goalFilter.faction : null));
    $$('.setting-goal-card').forEach(b => b.addEventListener('click', () => this._editGoal(+b.dataset.gid)));
    this._wireReviewButtons();
  },
  _wireReviewButtons() {
    $$('[data-review-turn]').forEach(b => b.addEventListener('click', () => this._openTurn(+b.dataset.reviewTurn)));
  },

  // ── Goal editor (a full view, like the faction editor) ─────────────────────
  _editGoal(id, factionId = null) {
    const g = id ? this._goal(id) : null;
    const f0 = this._faction(factionId) || this._d.factions.find(f => !f.archived) || this._d.factions[0];
    const blank = { id: null, faction_id: f0?.id, title: '', description: '', public_text: '', kind: 'standard', scope: 'minor', target: 5, progress: 0,
      asset: 'influence', method: 'politics', difficulty_mod: 0, cadence_days: 7, next_roll: '', deadline: '', status: 'active', all_or_nothing: false,
      target_faction_id: null, target_place_id: null, leverage: [], participants: [], on_complete: '', on_fail: '' };
    if (!g && f0) {   // start from the faction's best pool
      const best = this._topPools(f0, 1)[0]; if (best) { blank.asset = best.a; blank.method = best.m; }
    }
    const src = g || blank;
    this._view = { kind: 'goal', id: g ? g.id : null, draft: JSON.parse(JSON.stringify(src)) };
    this._editorStep();
    this._render(); window.scrollTo(0, 0);
  },

  _goalEditorHTML() {
    const v = this._view, g = v.draft, ro = this._ro();
    const f = this._faction(g.faction_id);
    const tpl = f?.template_id ? SettingData.template(f.template_id) : null;
    const ideas = tpl?.goal_ideas || [];
    const sel = (id, opts, val) => `<select class="form-input" id="${id}">${opts.map(([k, l]) => `<option value="${escHtml(k)}"${String(k) === String(val ?? '') ? ' selected' : ''}>${escHtml(l)}</option>`).join('')}</select>`;
    const others = this._d.factions.filter(x => x.id !== g.faction_id);
    const lev = [0, 1].map(i => g.leverage[i] || { cast_id: '', bonus: 1 });
    const castOpts = [['', '— None —'], ...this._d.cast.map(k => [k.id, `${k.name}${k.role ? ' — ' + k.role : ''}${k.status !== 'active' ? ' (' + k.status + ')' : ''}`])];
    const kind = SettingEngine.KINDS[g.kind];
    return `
      <div class="setting-editor">
        <div class="setting-editor-main">
          <div class="setting-editor-head"><h3>${v.id ? escHtml(g.title || 'Goal') : 'New goal'}</h3>
            ${v.id ? `<span class="setting-kind">${escHtml(this._statusLabel(g.status))}</span>` : ''}</div>
          ${ideas.length && !v.id ? `<label class="setting-block">Start from a sourcebook idea
            ${sel('sg-idea', [['', `— ${ideas.length} idea${ideas.length > 1 ? 's' : ''} for ${tpl.name} —`], ...ideas.map((x, i) => [i, `${x.title} (${x.scope}${x.asset ? ', ' + x.asset + ' + ' + x.method : ''})`])], '')}</label>` : ''}
          <div class="setting-form-grid">
            <label>Title<input class="form-input" id="sg-title" maxlength="120" value="${escHtml(g.title)}" placeholder="Secure the Primogen seat"></label>
            <label>Faction${sel('sg-faction', this._d.factions.map(x => [x.id, x.name]), g.faction_id)}</label>
            <label><span>${this._rule(g.kind === 'standard' ? 'faction-goals' : g.kind.replace('_', '-'), 'Kind')}</span>${sel('sg-kind', Object.entries(SettingEngine.KINDS).map(([k, x]) => [k, x.label]), g.kind)}
              <small class="setting-hint">${escHtml(kind.note)}</small></label>
            <label><span>${this._rule('goal-scope', 'Scope')}</span>${sel('sg-scope', SettingEngine.SCOPE_ORDER.map(k => [k, `${SettingEngine.SCOPES[k].label} (${SettingEngine.SCOPES[k].target}, ${SettingEngine.SCOPES[k].span})`]), g.scope)}</label>
            <label><span>${this._rule('assets', 'Asset')}</span>${sel('sg-asset', SettingData.ASSET_ORDER.map(a => [a, `${SettingData.ASSETS[a].label} ${f ? f.assets[a] : ''}`]), g.asset)}</label>
            <label><span>${this._rule('methods', 'Method')}</span>${sel('sg-method', SettingData.METHOD_ORDER.map(m => [m, `${SettingData.METHODS[m].label} ${f ? f.methods[m] : ''}`]), g.method)}</label>
            <label>Against (optional)${sel('sg-against', [['', '— No one in particular —'], ...others.map(x => [x.id, x.name])], g.target_faction_id)}</label>
            <label>Place${kind.needsPlace ? '' : ' (optional)'}${sel('sg-place', [['', (this._d.places || []).length ? '— None —' : '— No places yet (Places tab) —'],
              ...(this._d.places || []).map(x => [x.id, `${x.name}${x.controller_id ? ' (' + (this._faction(x.controller_id)?.name || '?') + ')' : ' (unheld)'}`])], g.target_place_id)}
              <small class="setting-hint">${kind.needsPlace ? 'The place to take. Whoever holds it is the opposition.' : 'Where it happens. A Triumph or a place consequence can turn on it.'}</small></label>
            <label><span>${this._rule('difficulty', 'Difficulty adjustment')}</span>${sel('sg-dmod', [-3, -2, -1, 0, 1, 2, 3].map(n => [n, n === 0 ? 'None' : (n > 0 ? '+' : '−') + Math.abs(n)]), g.difficulty_mod)}</label>
          </div>
          <div class="setting-pool-preview" id="sg-pool"></div>

          <div class="setting-trackrow">
            <div><div class="chronicle-info-label">Progress</div>
              <div class="setting-progress-edit">${this._clock(g.progress, g.target, 56)}
                <span><input type="number" class="form-input setting-num" id="sg-progress" min="0" max="${g.target}" value="${g.progress}"> of
                <input type="number" class="form-input setting-num" id="sg-target" min="1" max="100" value="${g.target}"> successes</span></div></div>
            <div><div class="chronicle-info-label">Rolls every</div>
              <span><input type="number" class="form-input setting-num" id="sg-cadence" min="1" max="365" value="${g.cadence_days}"> days</span>
              <small class="setting-hint">${g.next_roll && g.status === 'active' ? `Next roll ${escHtml(this._shortDate(g.next_roll))}.` : 'The first roll comes one interval after today.'}${g.method === 'force' ? ' Force is fast: try half the usual interval.' : ''}</small></div>
            <div><div class="chronicle-info-label">${this._rule('deadline', 'Deadline')} (optional)</div>
              <input type="date" class="form-input" id="sg-deadline" value="${escHtml(g.deadline)}">
              <small class="setting-hint">Missing it fails the goal and costs 1 Stability.</small></div>
            ${v.id ? `<div><div class="chronicle-info-label">Status</div>${sel('sg-status', SettingEngine.STATUSES.map(s => [s, this._statusLabel(s)]), g.status)}</div>` : ''}
          </div>
          <label class="setting-check"><input type="checkbox" id="sg-aon"${g.all_or_nothing ? ' checked' : ''}> <span>${this._rule('all-or-nothing', 'All or nothing')}: a botch wipes every success and ends the goal (M20 p. 389). For rituals, assassinations, anything that can't be half-done.</span></label>

          <div class="ornate-divider">— ${this._rule('leverage', 'Help')} —</div>
          <div class="setting-form-grid">
            ${lev.map((l, i) => `<label>NPC lending a hand ${i + 1}
              <span class="setting-lev">${sel(`sg-lev${i}`, castOpts, l.cast_id)}${sel(`sg-levb${i}`, [[1, '+1 die'], [2, '+2: their role fits']], l.bonus)}</span></label>`).join('')}
          </div>
          ${others.length ? `<div class="setting-block">${this._rule('allies', 'Allies rolling with them')} <small class="setting-hint">M20 teamwork: each rolls its own pool and the successes add, but one botch ruins the shared roll. Up to ${SettingEngine.MAX_PARTICIPANTS}.</small>
            <div class="setting-allies">${others.map(x => `<label class="setting-check"><input type="checkbox" class="sg-ally" value="${x.id}"${g.participants.includes(x.id) ? ' checked' : ''}> ${escHtml(x.name)}</label>`).join('')}</div></div>` : ''}

          <label class="setting-block">What they're doing <small class="setting-hint">Storyteller only.</small><textarea class="form-input" id="sg-desc" rows="3">${escHtml(g.description)}</textarea></label>
          <div class="setting-form-grid">
            <label>When it succeeds<textarea class="form-input" id="sg-oncomplete" rows="2" placeholder="The Tremere regent takes a Primogen seat.">${escHtml(g.on_complete)}</textarea></label>
            <label>If it fails<textarea class="form-input" id="sg-onfail" rows="2">${escHtml(g.on_fail)}</textarea></label>
          </div>
          <label class="setting-block">Player-facing text <small class="setting-hint">What a rumour of this goal sounds like. Players who know more see the title; tracking adds the clock.</small><textarea class="form-input" id="sg-public" rows="2">${escHtml(g.public_text)}</textarea></label>
          ${this._revealHTML('goal', v.id)}

          ${ro ? '' : `<div class="setting-editor-actions setting-editor-bar">
            <button class="btn-primary" id="sg-save">${v.id ? 'Save' : 'Create goal'}</button>
            <button class="btn-ghost" id="sg-cancel">Cancel</button>
            ${v.id ? '<button class="btn-danger" id="sg-delete">Delete</button>' : ''}</div>`}
        </div>
        <aside class="setting-editor-side">
          ${v.id ? this._goalHistoryHTML(v.id) : ''}
          ${tpl && ideas.length ? `<div class="setting-side-block">${this._refDetails(`${tpl.name}: goal ideas`,
            `<ul class="setting-idea-list">${ideas.map(x => `<li><strong>${escHtml(x.title)}</strong> <span class="setting-kind">${escHtml(x.scope)}</span><br>${escHtml(x.description)}</li>`).join('')}</ul>`)}</div>` : ''}
        </aside>
      </div>`;
  },
  _goalHistoryHTML(gid) {
    return `<div class="setting-side-block" id="sg-history"><div class="chronicle-info-label">Roll history</div><p class="setting-hint">Loading…</p></div>`;
  },
  async _loadGoalHistory(gid) {
    const el = $('#sg-history'); if (!el) return;
    const turns = this._d.turns.filter(t => t.status === 'committed').slice(0, 12);
    const rows = [];
    for (const t of turns) {
      try {
        const full = await this._api('GET', `${this._base()}/turns/${t.id}`);
        for (const e of full.entries) if (e.goal_id === gid && e.included && !e.skipped) rows.push(e);
      } catch {}
    }
    if (this._view?.id !== gid || !$('#sg-history')) return;
    rows.sort((a, b) => b.date.localeCompare(a.date));
    el.innerHTML = `<div class="chronicle-info-label">Roll history</div>${rows.length ? rows.map(e => `<div class="setting-side-row">
      <span>${escHtml(this._shortDate(e.date))}</span><span class="outcome-${escHtml(e.outcome)}">${escHtml(this._outcomeText(e))}</span></div>`).join('')
      : '<p class="setting-hint">Not rolled yet.</p>'}`;
  },

  // Read the form into the draft (so re-renders keep what was typed)
  _readGoalForm() {
    const g = this._view.draft, v = id => $(id)?.value;
    g.title = v('#sg-title'); g.faction_id = +v('#sg-faction'); g.kind = v('#sg-kind'); g.scope = v('#sg-scope');
    g.asset = v('#sg-asset'); g.method = v('#sg-method'); g.target_faction_id = v('#sg-against') ? +v('#sg-against') : null;
    g.target_place_id = v('#sg-place') ? +v('#sg-place') : null;
    g.difficulty_mod = +v('#sg-dmod'); g.target = Math.max(1, Math.min(100, +v('#sg-target') || 1));
    g.progress = Math.max(0, Math.min(g.target, +v('#sg-progress') || 0)); g.cadence_days = Math.max(1, Math.min(365, +v('#sg-cadence') || 7));
    g.deadline = v('#sg-deadline') || ''; if ($('#sg-status')) g.status = v('#sg-status');
    g.all_or_nothing = $('#sg-aon').checked;
    g.leverage = [0, 1].map(i => ({ cast_id: +v(`#sg-lev${i}`) || 0, bonus: +v(`#sg-levb${i}`) === 2 ? 2 : 1 })).filter(l => l.cast_id);
    g.participants = $$('.sg-ally').filter(c => c.checked).map(c => +c.value);
    g.description = v('#sg-desc'); g.on_complete = v('#sg-oncomplete'); g.on_fail = v('#sg-onfail'); g.public_text = v('#sg-public');
    return g;
  },
  _renderGoalPool() {
    const g = this._readGoalForm(), el = $('#sg-pool'); if (!el) return;
    const f = this._faction(g.faction_id);
    if (!f) { el.innerHTML = ''; return; }
    const p = this._goalPool(g);
    const allies = g.participants.map(id => this._faction(id)).filter(Boolean);
    const S = SettingEngine.SCOPES[g.scope];
    const tiers = [f.tier, ...allies.map(a => a.tier)];
    const scopeBad = !SettingEngine.scopeAllowed(g.scope, tiers);
    el.innerHTML = `<div><span class="chronicle-info-label">Pool</span> ${this._poolLine(p)}, ${this._diffLine(p.difficulty, p.dparts)}</div>
      ${allies.map(a => { const t = this._goalTarget(g); const ap = SettingEngine.pool(a, g, { target: t, relation: this._relation(a.id, t?.id), lead: false, holdings: this._holdings(a.id) });
        return `<div class="setting-hint">+ ${escHtml(a.name)}: ${this._poolLine(ap)}</div>`; }).join('')}
      ${scopeBad ? `<div class="setting-rel-neg">${escHtml(S.label)} goals need a Tier ${S.minTier} faction or allies that size.</div>` : ''}`;
    const clk = $('.setting-progress-edit svg, .setting-progress-edit .setting-bar');
    if (clk) clk.outerHTML = this._clock(g.progress, g.target, 56);
  },
  _wireGoalEditor() {
    const v = this._view;
    this._renderGoalPool();
    this._wireReveal();
    if (v.id) this._loadGoalHistory(v.id);
    $$('.setting-editor input, .setting-editor select').forEach(el => el.addEventListener('change', () => this._renderGoalPool()));
    // Scope and kind reshape the form (target, forced Method)
    $('#sg-scope').addEventListener('change', () => {
      const g = this._readGoalForm(); g.target = SettingEngine.SCOPES[g.scope].target; g.progress = Math.min(g.progress, g.target);
      this._render();
    });
    $('#sg-kind').addEventListener('change', () => {
      const g = this._readGoalForm(), K = SettingEngine.KINDS[g.kind];
      if (K.method) g.method = K.method;
      if (K.minScope && SettingEngine.SCOPE_ORDER.indexOf(g.scope) < SettingEngine.SCOPE_ORDER.indexOf(K.minScope)) { g.scope = K.minScope; g.target = SettingEngine.SCOPES[g.scope].target; }
      if (!g.title && g.kind !== 'standard') g.title = `${K.label}${g.kind === 'rebuild' || g.kind === 'expand' ? ' ' + SettingData.ASSETS[g.asset].label : ''}`;
      this._render();
    });
    $('#sg-faction').addEventListener('change', () => { this._readGoalForm(); this._render(); });
    $('#sg-idea')?.addEventListener('change', e => {
      if (e.target.value === '') return;
      const f = this._faction(+$('#sg-faction').value), t = SettingData.template(f?.template_id), x = t?.goal_ideas[+e.target.value];
      if (!x) return;
      const g = this._readGoalForm();
      g.title = x.title; g.description = x.description;
      if (SettingEngine.SCOPES[x.scope]) { g.scope = x.scope; g.target = SettingEngine.SCOPES[x.scope].target; }
      if (x.asset) g.asset = x.asset; if (x.method) g.method = x.method;
      this._render();
    });
    $('#sg-cancel')?.addEventListener('click', () => this._closeView('goals'));
    $('#sg-save')?.addEventListener('click', async e => {
      const g = this._readGoalForm();
      const body = { title: g.title, faction_id: g.faction_id, kind: g.kind, scope: g.scope, target: g.target, progress: g.progress,
        asset: g.asset, method: g.method, target_faction_id: g.target_faction_id, target_place_id: g.target_place_id, difficulty_mod: g.difficulty_mod,
        cadence_days: g.cadence_days, deadline: g.deadline, all_or_nothing: g.all_or_nothing, leverage: g.leverage,
        participants: g.participants, description: g.description, on_complete: g.on_complete, on_fail: g.on_fail, public_text: g.public_text };
      if (v.id) body.status = g.status;
      e.target.disabled = true;
      try {
        await (v.id ? this._api('PUT', `${this._base()}/goals/${v.id}`, body) : this._api('POST', `${this._base()}/goals`, body));
        await this._reload(); toast('Goal saved');
        this._closeView('goals');
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    });
    $('#sg-delete')?.addEventListener('click', () => {
      this._modal('Delete goal', `<p>Delete <strong>${escHtml(v.draft.title)}</strong>? Its roll history stays in past turns. To keep it on the books, set it to Abandoned instead.</p>`, async () => {
        try { await this._api('DELETE', `${this._base()}/goals/${v.id}`); App.closeModal(); await this._reload(); this._closeView('goals'); toast('Goal deleted'); }
        catch (err) { toast(err.message, 'error'); }
      }, 'Delete', 'btn-danger');
    });
  },

  // ── Turns tab ──────────────────────────────────────────────────────────────
  async _openTurn(id) {
    try {
      this._turn = await this._api('GET', `${this._base()}/turns/${id}`);
      this._reportDirty = false;
      this._view = null; this._tab = 'turns'; this._render();
      window.scrollTo(0, 0);
    } catch (err) { toast(err.message, 'error'); }
  },
  _turnsHTML() {
    const draft = this._draftTurn();
    // Show the draft if there is one; otherwise whatever turn was opened
    if (draft && (!this._turn || this._turn.status !== 'draft' || this._turn.id !== draft.id)) {
      if (!this._turnLoading) {
        this._turnLoading = true;
        this._api('GET', `${this._base()}/turns/${draft.id}`).then(t => { this._turn = t; this._turnLoading = false; if (this._tab === 'turns' && !this._view) this._render(); })
          .catch(err => { this._turnLoading = false; toast(err.message, 'error'); });
      }
      return '<div class="chronicle-loading">Loading the turn…</div>';
    }
    const t = this._turn && (this._turn.status === 'draft' || this._d.turns.some(x => x.id === this._turn.id)) ? this._turn : null;
    const history = this._d.turns.filter(x => x.status !== 'draft');
    const latest = history.find(x => x.status === 'committed');
    return `
      ${t ? this._turnHTML(t, latest) : this._advanceHTML()}
      <div class="ornate-divider">— Past turns —</div>
      ${history.length ? `<div class="setting-turn-history">${history.map(x => `<button class="setting-turn-row${t && t.id === x.id ? ' active' : ''}${x.status === 'undone' ? ' undone' : ''}" data-tid="${x.id}">
        <span><strong>${escHtml(this._shortDate(x.from_date))} → ${escHtml(this._shortDate(x.to_date))}</strong>${x.status === 'undone' ? ' <span class="setting-badge">Undone</span>' : ''}</span>
        <span class="setting-hint">${escHtml((x.report || '').split('\n')[0].slice(0, 120))}</span></button>`).join('')}</div>`
        : '<p class="setting-hint">No turns yet. Advance time to roll your factions\' goals.</p>'}`;
  },
  _advanceHTML() {
    const now = this._d.calendar.now, ro = this._ro();
    if (!now) return '<p class="setting-hint">Set the in-game date (above) before advancing time.</p>';
    const due = this._d.goals.filter(g => g.status === 'active');
    return `<div class="setting-advance">
      <p>Advancing time rolls every active goal that comes due, in date order. You review the rolls before anything changes.</p>
      <p class="setting-hint">${due.length} active goal${due.length === 1 ? '' : 's'}${due.length ? `; next roll ${escHtml(this._shortDate(due.map(g => g.next_roll).filter(Boolean).sort()[0] || now))}` : ''}.</p>
      ${ro ? '' : `<div class="setting-today-actions">
        <button class="btn-primary btn-sm" data-adv="d1">Advance 1 day</button>
        <button class="btn-primary btn-sm" data-adv="d7">Advance 1 week</button>
        <button class="btn-primary btn-sm" data-adv="m1">Advance 1 month</button>
        <button class="btn-ghost btn-sm" id="cal-set-today-2">To a date…</button></div>`}
    </div>`;
  },

  _outcomeText(e) {
    if (e.type === 'deadline') return e.outcome === 'missed' ? 'Deadline missed' : 'Deadline met';
    if (e.outcome === 'botch') return 'Botch';
    if (e.outcome === 'failure') return 'No successes';
    return `${e.successes} success${e.successes === 1 ? '' : 'es'}`;
  },
  _diceHTML(dice, diff) {
    return `<span class="setting-dice">${dice.map(d => `<i class="${d === 1 ? 'one' : d >= diff ? 'hit' : ''}">${d}</i>`).join('')}</span>`;
  },
  _effectText(x) {
    if (x.kind === 'place' || x.kind === 'tie') return x.label;
    if (x.kind === 'relation') return this._changeText(x);
    const name = x.kind === 'faction' ? (this._faction(x.id)?.name || 'Faction') : (this._goal(x.id)?.title || 'Goal');
    if (x.field === 'completed_on') return null;
    // An effect this screen has no words for still shows, rather than breaking the review
    if (typeof x.field !== 'string') return x.label || null;
    const field = x.field.startsWith('assets.') ? SettingData.ASSETS[x.field.slice(7)]?.label || x.field : x.field === 'progress' ? 'progress' : x.field;
    return `${x.label}: ${name} ${field} ${x.from} → ${x.to}`;
  },
  _entryHTML(e, draft) {
    if (e.type === 'action') return this._actionEntryHTML(e, draft);
    const ro = this._ro() || !draft;
    const head = `<div class="setting-entry-head">
      <span class="setting-entry-date">${escHtml(this._date(e.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
      <span>${this._glyph(this._faction(e.faction_id)?.line || 'mortal')} <strong>${escHtml(e.faction_name)}</strong>: ${escHtml(e.goal_title)}</span>
      ${e.type === 'deadline' ? '<span class="setting-badge badge-risk">Deadline</span>' : ''}
      ${e.included && !e.skipped && e.outcome ? `<span class="setting-entry-outcome outcome-${escHtml(e.outcome)}">${escHtml(this._outcomeText(e))}</span>` : ''}
    </div>`;
    if (e.skipped) return `<div class="setting-entry skipped">${head}<p class="setting-hint">Skipped: ${escHtml(e.skipped)}.</p></div>`;
    const body = !e.included ? '<p class="setting-hint">Left out of this turn. The roll date passes without effect.</p>' : `
      ${(e.rolls || []).map(r => `<div class="setting-entry-roll"><span class="setting-hint" style="display:inline">${escHtml(r.faction_name)}:</span> ${this._poolLine({ parts: r.parts, dice: r.dice.length })}
        ${this._diceHTML(r.dice, e.difficulty)} <span class="setting-hint" style="display:inline">${r.outcome === 'botch' ? 'botch' : r.successes + ' succ.'}</span></div>`).join('')}
      ${e.type === 'roll' ? `<div class="setting-hint">${this._diffLine(e.difficulty, e.dparts || [])}${e.override ? ' · <b>result set by the Storyteller</b>' : ''}${e.spend ? ' · Stability spent' : ''}</div>` : ''}
      ${e.type === 'roll' ? `<div class="setting-entry-progress">${this._clock(e.progress_after, this._goal(e.goal_id)?.target || e.progress_after || 1, 28)} ${e.progress_before} → <b>${e.progress_after}</b></div>` : ''}
      ${e.effects.map(x => this._effectText(x)).filter(Boolean).filter(t => !/^\+\d+ progress/.test(t)).map(t => `<div class="setting-effect">${escHtml(t)}</div>`).join('')}
      ${e.flags.map(f => `<div class="setting-flag">⚠ ${escHtml(f)}</div>`).join('')}
      ${(e.consequences || []).map(c => this._consequenceHTML(e, c, ro)).join('')}`;
    const controls = ro ? (e.note ? `<p class="setting-entry-note">${escHtml(e.note)}</p>` : '') : `<div class="setting-entry-controls">
      <label class="setting-check"><input type="checkbox" data-k="${escHtml(e.key)}" data-act="included"${e.included ? ' checked' : ''}> Include</label>
      ${e.type === 'roll' && e.included ? `
        <button class="btn-ghost btn-sm" data-k="${escHtml(e.key)}" data-act="reroll">Re-roll</button>
        <label class="setting-check" title="One automatic success that a 1 cannot cancel, for 1 Stability (like spending Willpower)"><input type="checkbox" data-k="${escHtml(e.key)}" data-act="spend"${e.spend ? ' checked' : ''}> Spend Stability</label>
        <span class="setting-override">Set result:
          <input type="number" class="form-input setting-num" min="0" max="99" data-k="${escHtml(e.key)}" data-act="ov-succ" value="${e.override ? e.override.successes : ''}" placeholder="—" aria-label="Successes">
          <label class="setting-check"><input type="checkbox" data-k="${escHtml(e.key)}" data-act="ov-botch"${e.override?.botch ? ' checked' : ''}> botch</label>
          ${e.override ? `<button class="btn-ghost btn-sm" data-k="${escHtml(e.key)}" data-act="ov-clear">Use the dice</button>` : ''}</span>` : ''}
      <input type="text" class="form-input setting-entry-noteinput" data-k="${escHtml(e.key)}" data-act="note" maxlength="2000" value="${escHtml(e.note)}" placeholder="Note (what this means in the story)">
    </div>`;
    return `<div class="setting-entry${e.included ? '' : ' excluded'} entry-${escHtml(e.outcome || 'none')}">${head}${body}${controls}</div>`;
  },
  _summaryHTML(s) {
    const fx = s.factions.map(f => `<li><strong>${escHtml(f.name)}</strong>: ${f.changes.map(c => `${escHtml(SettingData.ASSETS[c.field]?.label || ({ stability: 'Stability', exposure: 'Exposure', pc_standing: 'Standing with the players' })[c.field] || c.field)} ${c.from} → ${c.to}`).join(', ')}</li>`);
    const gx = s.goals.map(g => `<li><strong>${escHtml(g.title)}</strong>: ${g.from} → ${g.to} of ${g.target}${g.status !== g.status_from ? ` <span class="setting-badge">${escHtml(this._statusLabel(g.status))}</span>` : ''}</li>`);
    const more = this._summaryExtraHTML(s);
    return fx.length || gx.length || more ? `<ul class="setting-summary">${gx.join('')}${fx.join('')}${more}</ul>` : '<p class="setting-hint">Nothing changes.</p>';
  },
  // What happened elsewhere in the world in these days (TIMELINE-PLAN-2026-12-08)
  _elsewhereHTML(t) {
    const ev = t.world_events;
    return `<section class="setting-elsewhere" aria-labelledby="turn-elsewhere-h">
      <h4 id="turn-elsewhere-h">Elsewhere in the world <span class="form-hint">${ev.length}</span></h4>
      ${ev.length ? `<ul class="setting-elsewhere-list">${ev.map(e => `<li>
        <span class="setting-entry-date">${escHtml(Wiki.whenText(e))}</span>
        <span><strong>${escHtml(e.title)}</strong> <span class="form-hint">${escHtml(e.kind_label)} · ${escHtml(e.line)}${e.hidden ? ' · Storytellers only' : ''}</span>
        ${e.summary ? `<br><span class="setting-hint" style="display:inline">${escHtml(e.summary)}</span>` : ''}</span>
        ${e.page ? `<button class="btn-ghost btn-sm" data-world-entry="${escHtml(e.page)}">Entry</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="setting-hint">Nothing recorded elsewhere in the world in these days.</p>'}
      <button class="btn-link" data-world-timeline="${t.world_id}">Open the world’s timeline</button>
    </section>`;
  },

  _turnHTML(t, latest) {
    const draft = t.status === 'draft', ro = this._ro();
    const live = t.entries.filter(e => !e.skipped);
    return `<div class="setting-turn">
      <div class="setting-turn-head">
        <h3>${draft ? 'Review turn' : 'Turn'}: ${escHtml(this._shortDate(t.from_date))} → ${escHtml(this._shortDate(t.to_date))}</h3>
        ${t.status === 'undone' ? '<span class="setting-badge">Undone</span>' : ''}
        ${!draft ? '<button class="btn-ghost btn-sm" id="turn-close">Back to Advance Time</button>' : ''}
      </div>
      ${draft ? `<p class="setting-hint">Nothing has changed yet. Re-roll, adjust or leave out any roll; later rolls follow from earlier ones. Commit when the story feels right.</p>` : ''}
      ${draft && t.world_events ? this._elsewhereHTML(t) : ''}
      ${t.entries.length ? t.entries.map(e => this._entryHTML(e, draft)).join('') : '<p class="setting-hint">No goal comes due in this window.</p>'}
      <div class="ornate-divider">— ${draft ? 'If you commit' : 'What changed'} —</div>
      ${this._summaryHTML(t.summary)}
      ${draft ? `<label class="setting-block">Turn report <small class="setting-hint">Your record of what happened (Storyteller only). Suggested from the rolls; edit freely.</small>
        <textarea class="form-input setting-report" id="turn-report" rows="${Math.min(14, Math.max(4, live.length + 3))}">${escHtml(this._reportDirty ? this._reportText : (t.report_suggestion || ''))}</textarea></label>
        <label class="setting-block">Word on the street <small class="setting-hint">What the players hear. It appears in their News once you commit. Suggested from any rumours drawn.</small>
        <textarea class="form-input setting-report" id="turn-public" rows="3" placeholder="Leave empty for a quiet week.">${escHtml(this._publicDirty ? this._publicText : (t.public_suggestion || ''))}</textarea></label>
        ${ro ? '' : `<div class="setting-editor-actions">
          <button class="btn-primary" id="turn-commit">Commit: move to ${escHtml(this._shortDate(t.to_date))}</button>
          <button class="btn-danger" id="turn-discard">Discard turn</button></div>`}`
      : `${t.report ? `<div class="chronicle-info-label">Report</div><pre class="setting-report-view">${escHtml(t.report)}</pre>` : ''}
        ${t.public_note ? `<div class="chronicle-info-label">Word on the street</div><pre class="setting-report-view">${escHtml(t.public_note)}</pre>` : ''}
        ${!ro && t.status === 'committed' && latest && latest.id === t.id ? `<div class="setting-editor-actions"><button class="btn-danger btn-sm" id="turn-undo">Undo this turn</button>
          <span class="setting-hint" style="display:inline">Restores the date and everything the turn changed, and removes the goals and events its consequences added. Edits you made to those since will be lost.</span></div>` : ''}`}
    </div>`;
  },
  _wireTurns() {
    $('#cal-set-today-2')?.addEventListener('click', () => this._setTodayDialog());
    $$('.setting-turn-row').forEach(b => b.addEventListener('click', () => this._openTurn(+b.dataset.tid)));
    $('#turn-close')?.addEventListener('click', () => { this._turn = null; this._render(); });
    const t = this._turn; if (!t) return;
    $$('[data-world-entry]').forEach(b => b.addEventListener('click', () => { Timeline._wid = t.world_id; Timeline.openEntry(b.dataset.worldEntry, b); }));
    $$('[data-world-timeline]').forEach(b => b.addEventListener('click', () => Timeline.open(+b.dataset.worldTimeline)));
    const patch = async body => {
      try {
        this._reportText = $('#turn-report')?.value; this._publicText = $('#turn-public')?.value;
        this._turn = await this._api('PATCH', `${this._base()}/turns/${t.id}/entries`, body);
        const y = window.scrollY; this._render(); window.scrollTo(0, y);
      } catch (err) { toast(err.message, 'error'); }
    };
    $$('[data-act]').forEach(el => {
      const k = el.dataset.k, act = el.dataset.act;
      if (act === 'reroll') el.addEventListener('click', () => patch({ key: k, reroll: true }));
      if (act === 'included' || act === 'spend') el.addEventListener('change', () => patch({ key: k, [act]: el.checked }));
      if (act === 'ov-clear') el.addEventListener('click', () => patch({ key: k, override: null }));
      if (act === 'ov-succ' || act === 'ov-botch') el.addEventListener('change', () => {
        const box = el.closest('.setting-override');
        const succ = $('[data-act="ov-succ"]', box).value, botch = $('[data-act="ov-botch"]', box).checked;
        patch({ key: k, override: succ === '' && !botch ? null : { successes: +succ || 0, botch } });
      });
      if (act === 'note') el.addEventListener('change', () => patch({ key: k, note: el.value }));
      if (act === 'difficulty') el.addEventListener('change', () => patch({ key: k, difficulty: +el.value }));
    });
    this._wireDraws(patch);
    $('#turn-report')?.addEventListener('input', e => { this._reportDirty = true; this._reportText = e.target.value; });
    $('#turn-public')?.addEventListener('input', e => { this._publicDirty = true; this._publicText = e.target.value; });
    $('#turn-discard')?.addEventListener('click', () => {
      this._modal('Discard this turn?', '<p>The rolls are thrown away and the date stays where it is.</p>', async () => {
        try { await this._api('DELETE', `${this._base()}/turns/${t.id}`); App.closeModal(); this._turn = null; await this._reload(); this._render(); toast('Turn discarded'); }
        catch (err) { toast(err.message, 'error'); }
      }, 'Discard', 'btn-danger');
    });
    $('#turn-commit')?.addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        this._turn = await this._api('POST', `${this._base()}/turns/${t.id}/commit`, { report: $('#turn-report').value, public_note: $('#turn-public').value });
        this._reportDirty = false; this._publicDirty = false;
        await this._reload(); this._render(); window.scrollTo(0, 0);
        toast(`Today is now ${this._shortDate(this._d.calendar.now)}`);
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    });
    $('#turn-undo')?.addEventListener('click', () => {
      this._modal('Undo this turn?', `<p>The date goes back to ${escHtml(this._shortDate(t.from_date))}, and every goal and faction this turn changed is restored.</p>`, async () => {
        try { await this._api('POST', `${this._base()}/turns/${t.id}/undo`, {}); App.closeModal(); this._turn = null; await this._reload(); this._render(); toast('Turn undone'); }
        catch (err) { toast(err.message, 'error'); }
      }, 'Undo turn', 'btn-danger');
    });
  },
});
