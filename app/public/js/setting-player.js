// Living setting, phase 5: the player's Setting page. Shows only what the
// server's allow-listed player view sends (server/setting-players.js): the
// factions, people, goals and events the Storyteller has revealed, the news,
// and the character's own ties, downtime actions and projects.
// Depends on globals from app.js ($, $$, escHtml, toast, App) and on
// SettingDowntime / SettingAstro.
const SettingPlayer = {
  _cid: null, _charId: null, _d: null, _tab: 'city', _back: null,

  _api(method, url, body) { return SettingUI._api(method, url, body); },
  _base() { return `/api/chronicles/${this._cid}/setting/player`; },
  _date(iso, o) { return SettingUI._date ? SettingUI._date(iso, o) : iso; },
  _faction(id) { return this._d.factions.find(f => f.id === id) || null; },
  _ro() { return this._d.chronicle.is_active === 0; },

  // A small banner on the player's own sheet
  async sheetBanner(char) {
    const host = document.getElementById('setting-player-banner'); if (!host || !char.chronicle_id || char.is_npc) return;
    try {
      const r = await fetch(`/api/chronicles/${char.chronicle_id}/setting/player?character_id=${char.id}`); if (!r.ok) return;
      const d = await r.json();
      const danger = d.ties.filter(t => t.threatened).length;
      const fresh = d.actions.filter(a => a.status !== 'submitted').slice(0, 5).length;
      host.innerHTML = `<div class="setting-player-banner">
        <span><strong>The Setting</strong>${d.calendar.now ? ` · ${escHtml(this._date(d.calendar.now))}` : ''}
          ${danger ? ` · <span class="setting-flag" style="display:inline">${danger} tie${danger > 1 ? 's' : ''} in danger</span>` : ''}</span>
        <button class="btn-secondary btn-sm" id="btn-open-setting-player">Open${fresh ? '' : ''}</button></div>`;
      $('#btn-open-setting-player').addEventListener('click', () => this.open(char.chronicle_id, char.id, () => App.viewCharacter(char.id)));
    } catch {}
  },

  async open(cid, charId, back) {
    this._cid = cid; this._charId = charId; this._back = back || null;
    App.showPage('chronicle');
    Router.set(`/chronicles/${cid}/setting${charId ? `?char=${charId}` : ''}`, { view: 'player-setting', id: cid, charId });
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try { await this._reload(); }
    catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
  },
  async _reload() { this._d = await this._api('GET', `${this._base()}${this._charId ? '?character_id=' + this._charId : ''}`); this._charId = this._d.character.id; },

  _render() {
    const d = this._d, st = d.role === 'st';
    const pending = d.actions.filter(a => a.status === 'submitted').length;
    const tabs = [['city', 'The City'], ['web', 'The Web'], ['news', 'News'], ['calendar', 'Calendar'], ['journal', d.journal?.length ? `Journal (${d.journal.length})` : 'Journal'], ['downtime', pending ? `Downtime (${pending})` : 'Downtime']];
    $('#chronicle-content').innerHTML = `<div class="setting-workspace setting-player${this._tab === 'web' ? ' is-web' : ''}">
      <div class="setting-head">
        <button class="btn-ghost btn-sm" id="sp-back">← Back</button>
        <div><h2>${escHtml(d.setting?.name || d.chronicle.name)}: the Setting</h2>
          <p class="setting-hint">${escHtml(d.character.name)}${d.calendar.now ? ` · ${escHtml(this._date(d.calendar.now))}` : ''}</p></div>
        ${d.my_characters.length > 1 ? `<select class="form-input" id="sp-char">${d.my_characters.map(c => `<option value="${c.id}"${c.id === d.character.id ? ' selected' : ''}>${escHtml(c.name)}</option>`).join('')}</select>` : ''}
      </div>
      ${st ? `<div class="setting-preview-note">Preview: this is exactly what ${escHtml(d.character.name)}’s player sees.</div>` : ''}
      <div class="setting-tabs">${tabs.map(([k, l]) => `<button class="setting-tab${k === this._tab ? ' active' : ''}" data-tab="${k}">${escHtml(l)}</button>`).join('')}</div>
      <div class="setting-body">${({ city: () => this._cityHTML(), web: () => '<div id="sp-web-host"></div>', news: () => this._newsHTML(), calendar: () => this._calendarHTML(), journal: () => this._journalHTML(), downtime: () => this._downtimeHTML() })[this._tab]()}</div>
    </div>`;
    this._wire();
  },
  _wire() {
    $('#sp-back').addEventListener('click', () => (this._back || (() => App.showDashboard()))());
    $('#sp-char')?.addEventListener('change', async e => { this._charId = +e.target.value; await this._reload(); this._render(); });
    $$('.setting-player .setting-tab').forEach(b => b.addEventListener('click', () => { this._tab = b.dataset.tab; this._render(); }));
    if (this._tab === 'downtime') this._wireDowntime();
    if (this._tab === 'web') this._wireWeb();
  },
  // The Web: what this character knows, as a map (setting-web-view.js)
  _wireWeb() {
    const host = $('#sp-web-host'), d = this._d; if (!host || !d.web) return;
    const prev = this._view?._opts.charId === d.character.id ? this._view : null;
    const v = this._view = WebView.create(host, d.web, { cid: this._cid, charId: d.character.id, who: d.character.name, store: true });
    if (prev?._web) Object.assign(v._webState(), { pos: prev._web.pos, sel: prev._web.sel, focus: prev._web.focus, filter: prev._web.filter,
      scale: prev._web.scale, tx: prev._web.tx, ty: prev._web.ty, fitted: prev._web.fitted, focusKey: prev._web.focusKey, trail: prev._web.trail });
    v._render();
  },

  // ── The City: what you know ────────────────────────────────────────────────
  _standing(n) { return (typeof SettingData !== 'undefined' && SettingData.STANDING?.[n]) || (n > 0 ? 'Friendly' : n < 0 ? 'Hostile' : 'Neutral'); },
  _cityHTML() {
    const d = this._d;
    const goalsOf = fid => d.goals.filter(g => g.faction_id === fid);
    const goalHTML = g => `<li class="sp-goal sp-goal-${g.stage}">
      ${g.stage === 'tracked' ? SettingUI._clock(g.progress, g.target, 26) : ''}
      <span>${g.title ? `<strong>${escHtml(g.title)}</strong>` : '<em>A rumour</em>'}${g.status && g.status !== 'active' ? ` <span class="setting-badge">${escHtml(g.status)}</span>` : ''}
        ${g.text ? `<br><span class="setting-hint">${escHtml(g.text)}</span>` : ''}
        ${g.stage === 'tracked' ? `<br><small class="setting-hint">${g.progress} of ${g.target}</small>` : ''}</span></li>`;
    const loose = d.goals.filter(g => !g.faction_id);
    const places = d.places || [], quests = this._questsHTML();
    if (!d.factions.length && !d.cast.length && !d.goals.length && !places.length && !quests) return `<p class="setting-empty">You don’t know much about the city yet. Your Storyteller reveals factions, people and rumours as you learn them; you can also <strong>work a lead</strong> in Downtime.</p>`;
    return `${quests}
      ${d.factions.length ? `<h3>Factions</h3><div class="sp-cards">${d.factions.map(f => `<div class="sp-card">
        <div class="sp-card-head">${SettingUI._glyph ? SettingUI._glyph(f.line) : ''} <strong>${escHtml(f.name)}</strong>
          ${f.standing ? `<span class="setting-badge ${f.standing > 0 ? 'badge-ok' : 'badge-risk'}">${escHtml(this._standing(f.standing))} toward you</span>` : ''}</div>
        ${f.public_text ? `<p>${escHtml(f.public_text)}</p>` : ''}
        ${d.cast.filter(k => k.faction_id === f.id).length ? `<div class="setting-hint">People: ${d.cast.filter(k => k.faction_id === f.id).map(k => escHtml(k.name)).join(', ')}</div>` : ''}
        ${goalsOf(f.id).length ? `<ul class="sp-goals">${goalsOf(f.id).map(goalHTML).join('')}</ul>` : ''}
      </div>`).join('')}</div>` : ''}
      ${loose.length ? `<h3>Rumours</h3><ul class="sp-goals">${loose.map(goalHTML).join('')}</ul>` : ''}
      ${d.cast.length ? `<h3>People</h3><div class="sp-cards">${d.cast.map(k => `<div class="sp-card">
        <div class="sp-card-head"><strong>${escHtml(k.name)}</strong>${k.role ? ` <span class="setting-hint" style="display:inline">${escHtml(k.role)}</span>` : ''}</div>
        ${k.faction_id ? `<div class="setting-hint">${escHtml(this._faction(k.faction_id)?.name || '')}</div>` : ''}
        ${k.public_text ? `<p>${escHtml(k.public_text)}</p>` : ''}</div>`).join('')}</div>` : ''}
      ${places.length ? `<h3>Places</h3><div class="sp-cards">${places.map(p => `<div class="sp-card">
        <div class="sp-card-head">${SettingUI._glyph ? SettingUI._glyph(p.line) : ''} <strong>${escHtml(p.name)}</strong>${p.kind ? ` <span class="setting-hint" style="display:inline">${escHtml(p.kind)}</span>` : ''}</div>
        ${p.controller_id ? `<div class="setting-hint">Held by ${escHtml(this._faction(p.controller_id)?.name || '')}</div>` : ''}
        ${p.public_text ? `<p>${escHtml(p.public_text)}</p>` : ''}</div>`).join('')}</div>` : ''}`;
  },

  // ── News ──────────────────────────────────────────────────────────────────
  _newsHTML() {
    const d = this._d;
    if (!d.news.length) return '<p class="setting-empty">No news yet. When your Storyteller moves time forward, word on the street appears here.</p>';
    return d.news.map(n => `<article class="sp-news"><div class="chronicle-info-label">${escHtml(this._date(n.from_date, { day: 'numeric', month: 'short' }))} – ${escHtml(this._date(n.date))}</div>
      <p>${escHtml(n.text).replace(/\n/g, '<br>')}</p></article>`).join('');
  },

  // ── Calendar: the date and the events you know about ───────────────────────
  _calendarHTML() {
    const d = this._d, now = d.calendar.now;
    const next = e => {
      if (!now || e.repeat === 'none' || e.date >= now) return e.date;
      let x = e.date;
      for (let i = 0; i < 600 && x < now; i++) x = e.repeat === 'monthly' ? SettingAstro.addMonths?.(x, 1) || x : `${+x.slice(0, 4) + 1}${x.slice(4)}`;
      return x;
    };
    const evs = d.events.map(e => ({ ...e, when: next(e) })).sort((a, b) => a.when.localeCompare(b.when));
    const upcoming = evs.filter(e => !now || e.when >= now), past = evs.filter(e => now && e.when < now).reverse();
    const row = e => `<li><span class="setting-entry-date">${escHtml(this._date(e.when, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
      <span><strong>${escHtml(e.title)}</strong>${e.repeat !== 'none' ? ` <small class="setting-hint" style="display:inline">${e.repeat === 'monthly' ? 'every month' : 'every year'}</small>` : ''}
      ${e.public_text ? `<br><span class="setting-hint">${escHtml(e.public_text)}</span>` : ''}</span></li>`;
    return `${now ? `<p class="sp-today">It is <strong>${escHtml(this._date(now))}</strong>.</p>` : '<p class="setting-hint">The Storyteller has not set the date yet.</p>'}
      <h3>Coming up</h3>${upcoming.length ? `<ul class="sp-events">${upcoming.map(row).join('')}</ul>` : '<p class="setting-hint">Nothing you know of.</p>'}
      ${past.length ? `<h3>Past</h3><ul class="sp-events past">${past.slice(0, 20).map(row).join('')}</ul>` : ''}`;
  },

  // ── Downtime: ties, actions, projects ─────────────────────────────────────
  _traitLabel(k) { return this._d.traits.find(t => t.key === k)?.label || k; },
  _actionTarget(a) {
    const d = this._d;
    if (a.goal_id) { const g = d.goals.find(x => x.id === a.goal_id); return g ? (g.title || 'a rumour') : ''; }
    if (a.faction_id) return this._faction(a.faction_id)?.name || '';
    if (a.tie_id) { const t = d.ties.find(x => x.id === a.tie_id); return t ? `${SettingDowntime.TIE_BACKGROUNDS[t.background]}${t.target_name ? ': ' + t.target_name : ''}` : ''; }
    if (a.project_id) return d.projects.find(p => p.id === a.project_id)?.title || '';
    return '';
  },
  _downtimeHTML() {
    const d = this._d, D = SettingDowntime, ro = this._ro();
    const pending = d.actions.filter(a => a.status === 'submitted'), done = d.actions.filter(a => a.status !== 'submitted');
    const per = d.options.actions_per_turn;
    const tied = {}; for (const t of d.ties) tied[t.background] = (tied[t.background] || 0) + t.dots;
    const tieTarget = t => t.hidden_target ? 'someone you have lost track of' : t.target_name || 'not tied to anyone yet';
    return `
      <section class="sp-section"><div class="sp-section-head"><h3>This turn</h3>
        ${ro || per === 0 || pending.length >= per ? '' : '<button class="btn-primary btn-sm" id="sp-add-action">+ Downtime action</button>'}</div>
        <p class="setting-hint">${per === 0 ? 'Downtime actions are closed for now.' : `You can submit ${per} action${per === 1 ? '' : 's'} before the Storyteller next moves time forward.`}
          ${d.turn_waiting ? ' The Storyteller is resolving a turn right now.' : ''}</p>
        ${pending.map(a => `<div class="sp-action" data-action="${a.id}">
          <div><strong>${escHtml(D.ACTIONS[a.kind].label)}</strong>${this._actionTarget(a) ? `: ${escHtml(this._actionTarget(a))}` : ''}
            <div class="setting-hint">${a.traits.length ? a.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') + ` at difficulty ${a.difficulty}` : 'No roll'}${a.note ? ` · “${escHtml(a.note)}”` : ''}</div></div>
          ${ro ? '' : `<span><button class="btn-ghost btn-sm" data-edit-action="${a.id}">Edit</button> <button class="btn-ghost btn-sm" data-withdraw="${a.id}">Withdraw</button></span>`}
        </div>`).join('') || '<p class="setting-hint">Nothing submitted yet.</p>'}
      </section>
      ${done.length ? `<section class="sp-section"><h3>Results</h3>${done.slice(0, 12).map(a => `<div class="sp-action done outcome-${escHtml(a.result.outcome || '')}">
          <div><strong>${escHtml(D.ACTIONS[a.kind].label)}</strong>${this._actionTarget(a) ? `: ${escHtml(this._actionTarget(a))}` : ''}
            <span class="setting-badge">${escHtml(a.status === 'rejected' ? 'Did not happen' : a.result.outcome === 'botch' ? 'Botch' : a.result.successes != null ? `${a.result.successes} success${a.result.successes === 1 ? '' : 'es'}` : 'Done')}</span>
            ${(a.result.summary || []).map(s => `<div>${escHtml(s)}</div>`).join('')}
            ${a.result.note ? `<div class="sp-st-note">Storyteller: ${escHtml(a.result.note)}</div>` : ''}</div></div>`).join('')}</section>` : ''}
      <section class="sp-section"><div class="sp-section-head"><h3>Ties</h3>
        ${ro || !Object.keys(d.backgrounds).length ? '' : '<button class="btn-ghost btn-sm" id="sp-add-tie">+ Tie a Background</button>'}</div>
        <p class="setting-hint">Tie your Allies, Contacts, Resources and so on to people and factions you know. Tied dots can be threatened by what happens in the city; untied dots are safe but give the Storyteller less to work with.</p>
        ${Object.entries(d.backgrounds).map(([bg, n]) => `<div class="sp-tie-bg"><strong>${escHtml(D.TIE_BACKGROUNDS[bg])} ${n}</strong> <span class="setting-hint" style="display:inline">${tied[bg] || 0} tied</span></div>
          ${d.ties.filter(t => t.background === bg).map(t => `<div class="sp-tie${t.threatened ? ' danger' : ''}">
            <span>${'●'.repeat(t.dots)} ${escHtml(tieTarget(t))}${t.note ? ` <span class="setting-hint" style="display:inline">${escHtml(t.note)}</span>` : ''}
              ${t.threatened ? `<div class="setting-flag">In danger${t.threat_note ? ': ' + escHtml(t.threat_note) : ''}. Tend it in Downtime.</div>` : ''}</span>
            ${ro ? '' : `<span><button class="btn-ghost btn-sm" data-edit-tie="${t.id}">Edit</button></span>`}</div>`).join('')}`).join('') || '<p class="setting-hint">Your character has no Backgrounds that can be tied.</p>'}
      </section>
      <section class="sp-section"><div class="sp-section-head"><h3>Projects</h3>
        ${ro ? '' : '<button class="btn-ghost btn-sm" id="sp-add-project">+ Project</button>'}</div>
        ${d.projects.map(p => `<div class="sp-project">
          ${SettingUI._clock(p.progress, p.target, 30)}
          <div><strong>${escHtml(p.title)}</strong> <span class="setting-badge">${escHtml(D.PROJECT_KINDS[p.kind]?.label || p.kind)}</span>${p.status !== 'active' ? ` <span class="setting-badge">${escHtml(p.status)}</span>` : ''}
            <div class="setting-hint">${p.progress} of ${p.target} · ${p.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') || 'no traits chosen'} at difficulty ${p.difficulty}${p.all_or_nothing ? ' · <b>all or nothing</b>: a botch ruins it' : ''}</div>
            ${p.st_note ? `<div class="sp-st-note">Storyteller: ${escHtml(p.st_note)}</div>` : ''}</div>
          ${ro || p.status !== 'active' ? '' : `<button class="btn-ghost btn-sm" data-edit-project="${p.id}">Edit</button>`}</div>`).join('') || '<p class="setting-hint">Long work, like crafting a Wonder or researching a rote, goes here. Each Downtime action you spend on it rolls toward the target.</p>'}
      </section>`;
  },
  _wireDowntime() {
    $('#sp-add-action')?.addEventListener('click', () => this._editAction(null));
    $$('[data-edit-action]').forEach(b => b.addEventListener('click', () => this._editAction(+b.dataset.editAction)));
    $$('[data-withdraw]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Withdraw this action?')) return;
      try { await this._api('DELETE', `${this._base()}/actions/${b.dataset.withdraw}`); await this._reload(); this._render(); toast('Withdrawn'); }
      catch (err) { toast(err.message, 'error'); }
    }));
    $('#sp-add-tie')?.addEventListener('click', () => this._editTie(null));
    $$('[data-edit-tie]').forEach(b => b.addEventListener('click', () => this._editTie(+b.dataset.editTie)));
    $('#sp-add-project')?.addEventListener('click', () => this._editProject(null));
    $$('[data-edit-project]').forEach(b => b.addEventListener('click', () => this._editProject(+b.dataset.editProject)));
  },
  _traitPicker(selected) {
    const groups = {};
    for (const t of this._d.traits) (groups[t.group] ||= []).push(t);
    const sel = i => `<select class="form-input sp-trait" data-i="${i}"><option value="">—</option>${Object.entries(groups).map(([g, ts]) =>
      `<optgroup label="${escHtml(g)}">${ts.map(t => `<option value="${escHtml(t.key)}"${selected[i] === t.key ? ' selected' : ''}>${escHtml(t.label)} ${t.value}</option>`).join('')}</optgroup>`).join('')}</select>`;
    return `<div class="sp-traits">${[0, 1, 2].map(sel).join('<span>+</span>')}</div>
      <p class="setting-hint">Usually an Attribute + an Ability, or a Background that fits. Up to three traits. <span id="sp-pool"></span></p>`;
  },
  _readTraits() { return $$('.sp-trait').map(s => s.value).filter(Boolean); },
  _wirePool() {
    const show = () => {
      const keys = this._readTraits();
      const n = keys.reduce((s, k) => s + (this._d.traits.find(t => t.key === k)?.value || 0), 0);
      const el = $('#sp-pool'); if (el) el.textContent = keys.length ? `${Math.max(1, n)} dice.` : '';
    };
    $$('.sp-trait').forEach(s => s.addEventListener('change', show)); show();
  },
  _save(method, url, body, msg) {
    return this._api(method, url, body).then(async () => { App.closeModal(); await this._reload(); this._render(); toast(msg); })
      .catch(err => { toast(err.message, 'error'); const b = $('#modal-confirm'); if (b) b.disabled = false; });
  },

  _editAction(id) {
    const d = this._d, D = SettingDowntime, a = id ? d.actions.find(x => x.id === id) : null;
    const v = a || { kind: 'lead', faction_id: null, goal_id: null, tie_id: null, project_id: null, traits: [], note: '' };
    const goalOpt = (g, cur) => `<option value="g${g.id}"${g.id === cur ? ' selected' : ''}>${escHtml(g.title || 'Rumour: ' + (g.text || '').slice(0, 60))}</option>`;
    SettingUI._modal(a ? 'Edit downtime action' : 'New downtime action', `
      <label class="setting-block">What are you doing?<select class="form-input" id="sa-kind">${D.ACTION_ORDER.map(k => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${escHtml(D.ACTIONS[k].label)}</option>`).join('')}</select></label>
      <p class="setting-hint" id="sa-doc"></p>
      <label class="setting-block" id="sa-target-row">Target<select class="form-input" id="sa-target"></select></label>
      <div id="sa-traits-row"><div class="chronicle-info-label">Roll</div>${this._traitPicker(v.traits)}</div>
      <label class="setting-block">Tell the Storyteller what you do<textarea class="form-input" id="sa-note" rows="3" maxlength="2000" placeholder="Who you talk to, where you go, what you’re hoping for.">${escHtml(v.note)}</textarea></label>
      <p class="setting-hint">The Storyteller sets the difficulty and may adjust or rule out the action when resolving the turn.</p>`,
    () => {
      const kind = $('#sa-kind').value, tv = $('#sa-target').value;
      const body = { character_id: d.character.id, kind, faction_id: null, goal_id: null, tie_id: null, project_id: null, traits: kind === 'lie_low' ? [] : this._readTraits(), note: $('#sa-note').value };
      if (tv) body[{ f: 'faction_id', g: 'goal_id', t: 'tie_id', p: 'project_id' }[tv[0]]] = +tv.slice(1);
      if (D.ACTIONS[kind].target && !tv) return toast('Choose a target.', 'error');
      if (kind !== 'lie_low' && !body.traits.length) return toast('Choose what you roll.', 'error');
      $('#modal-confirm').disabled = true;
      return a ? this._save('PUT', `${this._base()}/actions/${a.id}`, body, 'Action updated') : this._save('POST', `${this._base()}/actions`, body, 'Action submitted');
    }, a ? 'Save' : 'Submit', 'btn-primary');
    const fill = () => {
      const kind = $('#sa-kind').value, t = D.ACTIONS[kind].target;
      $('#sa-doc').textContent = D.ACTIONS[kind].doc;
      $('#sa-target-row').style.display = t ? '' : 'none';
      $('#sa-traits-row').style.display = kind === 'lie_low' ? 'none' : '';
      const known = d.goals.filter(g => g.stage !== 'rumour' && (!g.status || g.status === 'active'));
      let opts = '';
      if (t === 'faction_or_goal') opts = (d.factions.length ? `<optgroup label="Factions">${d.factions.map(f => `<option value="f${f.id}"${f.id === v.faction_id ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</optgroup>` : '')
        + (d.goals.length ? `<optgroup label="Goals and rumours">${d.goals.map(g => goalOpt(g, v.goal_id)).join('')}</optgroup>` : '');
      else if (t === 'goal') opts = known.map(g => goalOpt(g, v.goal_id)).join('');
      else if (t === 'tie') opts = d.ties.map(x => `<option value="t${x.id}"${x.id === v.tie_id ? ' selected' : ''}>${escHtml(D.TIE_BACKGROUNDS[x.background])} ${x.dots}${x.target_name ? ': ' + escHtml(x.target_name) : ''}${x.threatened ? ' (in danger)' : ''}</option>`).join('');
      else if (t === 'project') opts = d.projects.filter(p => p.status === 'active').map(p => `<option value="p${p.id}"${p.id === v.project_id ? ' selected' : ''}>${escHtml(p.title)}</option>`).join('');
      $('#sa-target').innerHTML = opts || '<option value="">— Nothing available —</option>';
      if (t === 'goal' && !known.length) $('#sa-doc').textContent += ' You need to know a goal first (work a lead).';
      if (kind === 'project' && !a) { const p = d.projects.find(x => x.id === +$('#sa-target').value.slice(1)); if (p && !this._readTraits().length) $$('.sp-trait').forEach((s, i) => { s.value = p.traits[i] || ''; }); }
    };
    $('#sa-kind').addEventListener('change', fill);
    $('#sa-target').addEventListener('change', () => { if ($('#sa-kind').value === 'project') fill(); });
    fill(); this._wirePool();
  },

  _editTie(id) {
    const d = this._d, D = SettingDowntime, t = id ? d.ties.find(x => x.id === id) : null;
    const v = t || { background: Object.keys(d.backgrounds)[0], dots: 1, faction_id: null, cast_id: null, note: '' };
    const cur = t?.faction_id ? 'f' + t.faction_id : t?.cast_id ? 'k' + t.cast_id : t?.place_id ? 'p' + t.place_id : '';
    SettingUI._modal(t ? 'Edit tie' : 'Tie a Background', `<div class="setting-form-grid">
        <label>Background<select class="form-input" id="st-bg"${t ? ' disabled' : ''}>${Object.entries(d.backgrounds).map(([k, n]) => `<option value="${k}"${k === v.background ? ' selected' : ''}>${escHtml(D.TIE_BACKGROUNDS[k])} ${n}</option>`).join('')}</select></label>
        <label>Dots<input type="number" class="form-input" id="st-dots" min="1" max="5" value="${v.dots}"></label>
      </div>
      <label class="setting-block">Tied to<select class="form-input" id="st-target"><option value="">— Not tied to anyone yet —</option>
        ${d.factions.length ? `<optgroup label="Factions">${d.factions.map(f => `<option value="f${f.id}"${'f' + f.id === cur ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</optgroup>` : ''}
        ${d.cast.length ? `<optgroup label="People">${d.cast.map(k => `<option value="k${k.id}"${'k' + k.id === cur ? ' selected' : ''}>${escHtml(k.name)}</option>`).join('')}</optgroup>` : ''}
        ${(d.places || []).length ? `<optgroup label="Places">${d.places.map(p => `<option value="p${p.id}"${'p' + p.id === cur ? ' selected' : ''}>${escHtml(p.name)}</option>`).join('')}</optgroup>` : ''}
        ${t?.hidden_target ? '<option value="keep" selected>(someone you have lost track of)</option>' : ''}</select></label>
      <label class="setting-block">Who or what is it?<input class="form-input" id="st-note" maxlength="500" value="${escHtml(v.note)}" placeholder="Two ghouls at the Prince’s court; a beat cop in the 12th; the Node under the old oak."></label>
      ${t ? '<div class="setting-modal-extra"><button class="btn-danger btn-sm" id="st-delete">Remove tie</button></div>' : ''}`,
    () => {
      const tv = $('#st-target').value;
      const body = { character_id: d.character.id, background: $('#st-bg').value, dots: +$('#st-dots').value, note: $('#st-note').value };
      if (tv !== 'keep') { body.faction_id = tv[0] === 'f' ? +tv.slice(1) : null; body.cast_id = tv[0] === 'k' ? +tv.slice(1) : null; body.place_id = tv[0] === 'p' ? +tv.slice(1) : null; }
      $('#modal-confirm').disabled = true;
      return t ? this._save('PUT', `${this._base()}/ties/${t.id}`, body, 'Tie saved') : this._save('POST', `${this._base()}/ties`, body, 'Tie added');
    }, t ? 'Save' : 'Add', 'btn-primary');
    $('#st-delete')?.addEventListener('click', async () => {
      if (!confirm('Remove this tie? The dots stay on your sheet, untied.')) return;
      this._save('DELETE', `${this._base()}/ties/${t.id}`, null, 'Tie removed');
    });
  },

  _editProject(id) {
    const d = this._d, D = SettingDowntime, p = id ? d.projects.find(x => x.id === id) : null;
    const v = p || { title: '', kind: 'wonder', description: '', traits: [] };
    SettingUI._modal(p ? 'Edit project' : 'New project', `<div class="setting-form-grid">
        <label>Title<input class="form-input" id="pj-title" maxlength="120" value="${escHtml(v.title)}" placeholder="A Talisman of Warding"></label>
        <label>Kind<select class="form-input" id="pj-kind"${p ? ' disabled' : ''}>${Object.entries(D.PROJECT_KINDS).map(([k, o]) => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${escHtml(o.label)}</option>`).join('')}</select></label>
      </div>
      <p class="setting-hint" id="pj-doc"></p>
      <label class="setting-block">What it is<textarea class="form-input" id="pj-desc" rows="3" maxlength="4000">${escHtml(v.description)}</textarea></label>
      <div class="chronicle-info-label">Roll</div>${this._traitPicker(v.traits)}
      <p class="setting-hint">The Storyteller sets how many successes it needs and the difficulty.</p>
      ${p && !p.progress ? '<div class="setting-modal-extra"><button class="btn-danger btn-sm" id="pj-delete">Delete project</button></div>' : ''}`,
    () => {
      const body = { character_id: d.character.id, title: $('#pj-title').value, kind: $('#pj-kind').value, description: $('#pj-desc').value, traits: this._readTraits() };
      if (!body.title.trim()) return toast('Give it a title.', 'error');
      $('#modal-confirm').disabled = true;
      return p ? this._save('PUT', `${this._base()}/projects/${p.id}`, body, 'Project saved') : this._save('POST', `${this._base()}/projects`, body, 'Project started');
    }, p ? 'Save' : 'Start', 'btn-primary');
    const doc = () => { $('#pj-doc').textContent = D.PROJECT_KINDS[$('#pj-kind').value].doc; };
    $('#pj-kind').addEventListener('change', doc); doc(); this._wirePool();
    $('#pj-delete')?.addEventListener('click', () => { if (confirm(`Delete “${p.title}”?`)) this._save('DELETE', `${this._base()}/projects/${p.id}`, null, 'Project deleted'); });
  },
};
