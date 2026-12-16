// Living setting, phase 5: the player's Setting page. Shows only what the
// server's allow-listed player view sends (server/setting-players.js): the
// factions, people, goals and events the Storyteller has revealed, the news,
// and the character's own ties, downtime actions and projects.
// Depends on globals from app.js ($, $$, escHtml, toast, App) and on
// SettingDowntime / SettingAstro.
const SettingPlayer = {
  _cid: null, _charId: null, _d: null, _tab: 'city', _back: null,
  _personal: false,   // a character's own Web (no chronicle): /api/characters/:id

  _api(method, url, body) { return SettingUI._api(method, url, body); },
  _base() { return this._personal ? `/api/characters/${this._charId}/setting/player` : `/api/chronicles/${this._cid}/setting/player`; },
  _date(iso, o) { return SettingUI._date ? SettingUI._date(iso, o) : iso; },
  _faction(id) { return this._d.factions.find(f => f.id === id) || null; },
  _ro() { return this._d.chronicle.is_active === 0; },

  // A small banner on the player's own sheet
  async sheetBanner(char) {
    const host = document.getElementById('setting-player-banner'); if (!host || char.is_npc) return;
    try {
      const r = char.chronicle_id ? await fetch(`/api/chronicles/${char.chronicle_id}/setting/player?character_id=${char.id}`) : null;
      // No chronicle, or one without a setting: the character's own Web
      if (!r || !r.ok) return this._personalBanner(char, host);
      const d = await r.json();
      const pw = await fetch(`/api/chronicles/${char.chronicle_id}/setting/player/personal?character_id=${char.id}`).then(x => x.ok ? x.json() : null).catch(() => null);
      const bring = pw?.setting && pw.waiting && d.bg_web !== 'off' && d.chronicle.is_active !== 0 ? pw : null;
      const danger = d.ties.filter(t => t.threatened).length;
      // Backgrounds that bring people or places, with dots not yet tied or asked for
      const unnamed = d.bg_web === 'off' || d.chronicle.is_active === 0 ? [] : Object.keys(d.backgrounds).filter(bg => BgWeb.def(bg) && BgWeb.def(bg).shape !== 'feature' && this._free(bg, d) > 0);
      const names = unnamed.map(bg => SettingDowntime.TIE_BACKGROUNDS[bg] || bg);
      host.innerHTML = `<div class="setting-player-banner">
        <span><strong>The Setting</strong>${d.calendar.now ? ` · ${escHtml(this._date(d.calendar.now))}` : ''}
          ${danger ? ` · <span class="setting-flag" style="display:inline">${danger} tie${danger > 1 ? 's' : ''} in danger</span>` : ''}
          ${names.length ? `<span class="setting-hint sp-banner-bg">Your ${escHtml(names.length > 2 ? names.slice(0, 2).join(', ') + ' and more' : names.join(' and '))} ${names.length === 1 ? 'isn’t' : 'aren’t'} on the Web yet.</span>` : ''}
          ${bring ? `<span class="setting-hint sp-banner-bg">${bring.waiting} thing${bring.waiting === 1 ? '' : 's'} on ${escHtml(bring.setting.name)} could come into this chronicle.</span>` : ''}</span>
        <span class="sp-banner-acts">${bring ? '<button class="btn-ghost btn-sm" id="btn-bring-personal">Bring them in…</button>' : ''}
          ${names.length ? '<button class="btn-ghost btn-sm" id="btn-name-backgrounds">Name them</button>' : ''}
          <button class="btn-secondary btn-sm" id="btn-open-setting-player">Open</button></span></div>`;
      const back = () => App.viewCharacter(char.id);
      $('#btn-open-setting-player').addEventListener('click', () => this.open(char.chronicle_id, char.id, back));
      $('#btn-name-backgrounds')?.addEventListener('click', () => this.open(char.chronicle_id, char.id, back, 'backgrounds'));
      $('#btn-bring-personal')?.addEventListener('click', () => this._bringIn(char, d, bring));
    } catch {}
  },

  // The banner for a character without a chronicle's setting: their own Web
  async _personalBanner(char, host) {
    const r = await fetch(`/api/characters/${char.id}/personal-web`).then(x => x.ok ? x.json() : null).catch(() => null);
    if (!r) return;
    const s = r.setting, back = () => App.viewCharacter(char.id);
    host.innerHTML = s ? `<div class="setting-player-banner">
        <span><strong>${escHtml(s.name)}</strong> <span class="setting-hint" style="display:inline">· your own Web: ${s.counts.ties} tie${s.counts.ties === 1 ? '' : 's'}, ${s.counts.links} link${s.counts.links === 1 ? '' : 's'}</span></span>
        <span class="sp-banner-acts"><button class="btn-ghost btn-sm" id="btn-personal-bgs">Backgrounds</button>
          <button class="btn-secondary btn-sm" id="btn-personal-web">Open the Web</button></span></div>`
      : `<div class="setting-player-banner">
        <span><strong>A Web of your own</strong><span class="setting-hint sp-banner-bg">Put ${escHtml(char.name || 'this character')}’s Allies, Mentor, Sanctum and the people and places in their life on a Web only you see.
          If they join a chronicle later, you can send them to its Storyteller.</span></span>
        <span class="sp-banner-acts"><button class="btn-secondary btn-sm" id="btn-personal-start">Start a Web</button></span></div>`;
    $('#btn-personal-bgs')?.addEventListener('click', () => this.openPersonal(char.id, back));
    $('#btn-personal-web')?.addEventListener('click', () => SettingUI.open(s.id, { tab: 'web' }));
    $('#btn-personal-start')?.addEventListener('click', async () => {
      try { await SettingUI._api('POST', `/api/characters/${char.id}/personal-web`); this.openPersonal(char.id, back); }
      catch (err) { toast(err.message, 'error'); }
    });
  },
  // Send what's on the character's own Web to the chronicle's Storyteller
  _bringIn(char, d, pw) {
    const auto = d.bg_web === 'auto';
    SettingUI._modal(`Bring in from ${pw.setting.name}`, `<p>${pw.waiting} thing${pw.waiting === 1 ? '' : 's'} that ${escHtml(char.name)}’s Backgrounds and links point at on their own Web
        ${auto ? 'will be added to this chronicle’s setting.' : 'will go to the Storyteller as requests, as if you had named them here.'}</p>
      <p class="setting-hint">Nothing already sent goes twice. Anything your sheet has no dots left for stays behind. Your own Web is kept as it is.</p>`,
    async () => {
      $('#modal-confirm').disabled = true;
      try {
        const r = await SettingUI._api('POST', `/api/chronicles/${char.chronicle_id}/setting/player/personal/import`, { character_id: char.id });
        App.closeModal();
        const msg = `${r.added ? `${r.added} added` : `${r.sent} sent to the Storyteller`}${r.skipped.length ? `; ${r.skipped.length} left behind` : ''}`;
        if (r.skipped.length) {
          SettingUI._modal('Brought in', `<p>${escHtml(msg)}.</p><ul class="sp-skipped">${r.skipped.map(x => `<li><strong>${escHtml(x.name)}</strong>: ${escHtml(x.why)}</li>`).join('')}</ul>`,
            () => { App.closeModal(); this.open(char.chronicle_id, char.id, () => App.viewCharacter(char.id), 'backgrounds'); }, 'See your Backgrounds', 'btn-primary');
        } else { toast(msg); this.open(char.chronicle_id, char.id, () => App.viewCharacter(char.id), 'backgrounds'); }
      } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
    }, auto ? 'Add them' : 'Send to the Storyteller', 'btn-primary');
  },
  // A character's own Web: just their Backgrounds; the workspace has the rest
  async openPersonal(charId, back) {
    this._personal = true; this._cid = null; this._charId = charId; this._back = back || null; this._tab = 'backgrounds';
    App.showPage('chronicle');
    Router.set(`/characters/${charId}/web`, { view: 'personal-web', charId });
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try { await this._reload(); }
    catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
  },

  async open(cid, charId, back, tab) {
    this._personal = false;
    this._cid = cid; this._charId = charId; this._back = back || null;
    if (tab) this._tab = tab;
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
    const waiting = (d.requests || []).filter(r => r.status === 'open').length;
    const tabs = d.personal ? [['backgrounds', 'Backgrounds']] : [['city', 'The City'], ['web', 'The Web'], ['backgrounds', waiting ? `Backgrounds (${waiting})` : 'Backgrounds'], ['news', 'News'], ['calendar', 'Calendar'], ['journal', d.journal?.length ? `Journal (${d.journal.length})` : 'Journal'], ['downtime', pending ? `Downtime (${pending})` : 'Downtime']];
    $('#chronicle-content').innerHTML = `<div class="setting-workspace setting-player${this._tab === 'web' ? ' is-web' : ''}">
      <div class="setting-head">
        <button class="btn-ghost btn-sm" id="sp-back">← Back</button>
        <div><h2>${escHtml(d.setting?.name || d.chronicle.name)}${d.personal ? '' : ': the Setting'}</h2>
          <p class="setting-hint">${escHtml(d.character.name)}${d.calendar.now ? ` · ${escHtml(this._date(d.calendar.now))}` : ''}</p></div>
        ${d.my_characters.length > 1 ? `<select class="form-input" id="sp-char">${d.my_characters.map(c => `<option value="${c.id}"${c.id === d.character.id ? ' selected' : ''}>${escHtml(c.name)}</option>`).join('')}</select>` : ''}
      </div>
      ${d.personal ? `<div class="setting-preview-note sp-personal-note">Your own Web: only you see it. Everything you add here is made at once.
          <button class="btn-secondary btn-sm" id="sp-open-ws">Open the Web</button></div>`
        : st ? `<div class="setting-preview-note">Preview: this is exactly what ${escHtml(d.character.name)}’s player sees.</div>` : ''}
      <div class="setting-tabs">${tabs.map(([k, l]) => `<button class="setting-tab${k === this._tab ? ' active' : ''}" data-tab="${k}">${escHtml(l)}</button>`).join('')}</div>
      <div class="setting-body">${({ city: () => this._cityHTML(), web: () => '<div id="sp-web-host"></div>', news: () => this._newsHTML(), calendar: () => this._calendarHTML(), journal: () => this._journalHTML(), downtime: () => this._downtimeHTML(), backgrounds: () => this._backgroundsHTML() })[this._tab]()}</div>
    </div>`;
    this._wire();
  },
  _wire() {
    $('#sp-back').addEventListener('click', () => (this._back || (() => App.showDashboard()))());
    $('#sp-open-ws')?.addEventListener('click', () => SettingUI.open(this._d.setting.id, { tab: 'web' }));
    $('#sp-char')?.addEventListener('change', async e => { this._charId = +e.target.value; await this._reload(); this._render(); });
    $$('.setting-player .setting-tab').forEach(b => b.addEventListener('click', () => { this._tab = b.dataset.tab; this._render(); }));
    if (this._tab === 'downtime') this._wireDowntime();
    if (this._tab === 'backgrounds') this._wireBackgrounds();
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
  // “Storm Rod, Foundation”
  _craftTarget(a, crafts) { const c = (crafts || []).find(x => x.id === a.craft_id); return [c?.name, WonderCraft.STEPS[a.opts?.step]].filter(Boolean).join(', '); },
  _traitLabel(k) { return this._d.traits.find(t => t.key === k)?.label || k; },
  _actionTarget(a) {
    const d = this._d;
    if (a.goal_id) { const g = d.goals.find(x => x.id === a.goal_id); return g ? (g.title || 'a rumour') : ''; }
    if (a.faction_id) return this._faction(a.faction_id)?.name || '';
    if (a.tie_id) { const t = d.ties.find(x => x.id === a.tie_id); return t ? `${SettingDowntime.TIE_BACKGROUNDS[t.background]}${t.target_name ? ': ' + t.target_name : ''}` : ''; }
    if (a.project_id) return d.projects.find(p => p.id === a.project_id)?.title || '';
    if (a.craft_id) return this._craftTarget(a, d.crafts);
    return '';
  },
  _downtimeHTML() {
    const d = this._d, D = SettingDowntime, ro = this._ro();
    const pending = d.actions.filter(a => a.status === 'submitted'), done = d.actions.filter(a => a.status !== 'submitted');
    const per = d.options.actions_per_turn;
    return `
      <section class="sp-section"><div class="sp-section-head"><h3>This turn</h3>
        ${ro || per === 0 || pending.length >= per ? '' : '<button class="btn-primary btn-sm" id="sp-add-action">+ Downtime action</button>'}</div>
        <p class="setting-hint">${per === 0 ? 'Downtime actions are closed for now.' : `You can submit ${per} action${per === 1 ? '' : 's'} before the Storyteller next moves time forward.`} ${SettingUI._rule('downtime-actions', 'How downtime actions work')}
          ${d.turn_waiting ? ' The Storyteller is resolving a turn right now.' : ''}</p>
        ${pending.map(a => `<div class="sp-action" data-action="${a.id}">
          <div><strong>${escHtml(D.ACTIONS[a.kind].label)}</strong>${this._actionTarget(a) ? `: ${escHtml(this._actionTarget(a))}` : ''}
            <div class="setting-hint">${a.traits.length || a.craft_id ? (a.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') || 'Arete') + ` at difficulty ${a.difficulty}` : 'No roll'}${a.note ? ` · “${escHtml(a.note)}”` : ''}</div></div>
          ${ro ? '' : `<span>${D.ACTIONS[a.kind].own_form ? '' : `<button class="btn-ghost btn-sm" data-edit-action="${a.id}">Edit</button> `}<button class="btn-ghost btn-sm" data-withdraw="${a.id}">Withdraw</button></span>`}
        </div>`).join('') || '<p class="setting-hint">Nothing submitted yet.</p>'}
      </section>
      ${done.length ? `<section class="sp-section"><h3>Results</h3>${done.slice(0, 12).map(a => `<div class="sp-action done outcome-${escHtml(a.result.outcome || '')}">
          <div><strong>${escHtml(D.ACTIONS[a.kind].label)}</strong>${this._actionTarget(a) ? `: ${escHtml(this._actionTarget(a))}` : ''}
            <span class="setting-badge">${escHtml(a.status === 'rejected' ? 'Did not happen' : a.result.outcome === 'botch' ? 'Botch' : a.result.successes != null ? `${a.result.successes} success${a.result.successes === 1 ? '' : 'es'}` : 'Done')}</span>
            ${(a.result.summary || []).map(s => `<div>${escHtml(s)}</div>`).join('')}
            ${a.result.note ? `<div class="sp-st-note">Storyteller: ${escHtml(a.result.note)}</div>` : ''}</div></div>`).join('')}</section>` : ''}
      ${Object.keys(d.backgrounds).length ? `<p class="setting-hint">Your Allies, Contacts, Sanctum and other Backgrounds are in the <button type="button" class="btn-link" data-goto-tab="backgrounds">Backgrounds</button> tab.</p>` : ''}
      <section class="sp-section" id="sp-crafts"></section>
      <section class="sp-section"><div class="sp-section-head"><h3>Projects</h3>
        ${ro ? '' : '<button class="btn-ghost btn-sm" id="sp-add-project">+ Project</button>'}</div>
        ${d.projects.map(p => `<div class="sp-project">
          ${SettingUI._clock(p.progress, p.target, 30)}
          <div><strong>${escHtml(p.title)}</strong> <span class="setting-badge">${escHtml(D.PROJECT_KINDS[p.kind]?.label || p.kind)}</span>${p.status !== 'active' ? ` <span class="setting-badge">${escHtml(p.status)}</span>` : ''}
            <div class="setting-hint">${p.progress} of ${p.target} · ${p.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') || 'no traits chosen'} at difficulty ${p.difficulty}${p.all_or_nothing ? ' · <b>all or nothing</b>: a botch ruins it' : ''}</div>
            ${p.st_note ? `<div class="sp-st-note">Storyteller: ${escHtml(p.st_note)}</div>` : ''}</div>
          ${ro || p.status !== 'active' ? '' : `<button class="btn-ghost btn-sm" data-edit-project="${p.id}">Edit</button>`}</div>`).join('') || '<p class="setting-hint">Long work, like researching a rote or building up influence, goes here. Each Downtime action you spend on it rolls toward the target.</p>'}
      </section>`;
  },
  _wireDowntime() {
    const ro = this._ro();
    $('#sp-add-action')?.addEventListener('click', () => this._editAction(null));
    $$('[data-edit-action]').forEach(b => b.addEventListener('click', () => this._editAction(+b.dataset.editAction)));
    $$('[data-withdraw]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Withdraw this action?')) return;
      try { await this._api('DELETE', `${this._base()}/actions/${b.dataset.withdraw}`); await this._reload(); this._render(); toast('Withdrawn'); }
      catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-goto-tab]').forEach(b => b.addEventListener('click', () => { this._tab = b.dataset.gotoTab; this._render(); }));
    // Wonders in the making; spending an action on one adds it to the list above
    if (!ro && !$('#sp-crafts')._wc) WonderCraftUI.mount($('#sp-crafts'), this._d.character.id, { heading: '<h3>Wonders in the making</h3>', onChange: async () => { const el = $('#sp-crafts'); await this._reload(); if (el.isConnected && this._tab === 'downtime') { const at = el.contains(document.activeElement) ? document.activeElement : null; this._render(); $('#sp-crafts')?.replaceWith(el); at?.focus(); } } });
    $('#sp-add-project')?.addEventListener('click', () => this._editProject(null));
    $$('[data-edit-project]').forEach(b => b.addEventListener('click', () => this._editProject(+b.dataset.editProject)));
  },
  // ── Backgrounds: the people, groups and places they bring ──────────────────
  // Each Background the character has, what its dots are tied to, what is
  // waiting for the Storyteller, and a way to add or link more.
  _free(bg, d = this._d) {
    const rating = d.backgrounds[bg] || 0;
    const tied = d.ties.filter(t => t.background === bg).reduce((n, t) => n + t.dots, 0);
    const asked = (d.requests || []).filter(r => r.status === 'open' && r.content.background === bg).reduce((n, r) => n + r.content.dots, 0);
    return Math.max(0, rating - tied - asked);
  },
  _backgroundsHTML() {
    const d = this._d, ro = this._ro(), mode = d.bg_web || 'requests', ask = !ro && mode !== 'off';
    const bgs = Object.entries(d.backgrounds);
    const mine = new Map((d.mine || []).map(m => [m.key, m]));
    const edits = new Map((d.requests || []).filter(r => r.kind === 'edit' && r.status === 'open').map(r => [r.content.target, r]));
    const keyOf = t => t.cast_id ? 'cast:' + t.cast_id : t.place_id ? 'place:' + t.place_id : t.faction_id ? 'faction:' + t.faction_id : null;
    const tieTarget = t => t.hidden_target ? 'someone you have lost track of' : t.target_name || 'not tied to anyone yet';
    const label = bg => SettingDowntime.TIE_BACKGROUNDS[bg] || bg;
    const addLabel = (bg, def) => def.shape === 'person' ? `+ ${def.who[0].toUpperCase()}${def.who.slice(1)}`
      : def.shape === 'group' ? `+ Your ${def.label}` : def.shape === 'place' ? `+ Your ${def.kind}` : '';
    const page = m => m?.page_id && d.world_id ? `<a class="btn-link sp-page" href="/worlds/${d.world_id}/encyclopedia/${encodeURIComponent(m.page_id)}" data-page="${escHtml(m.page_id)}">Encyclopedia</a>` : '';
    // Details… for something the character brought in, or the change waiting on it
    const details = (m, word = 'Details…') => {
      if (!m) return '';
      const e = edits.get(m.key);
      if (e) return `<span class="setting-badge" title="${escHtml(e.content.name)}">Change waiting</span>${ro ? '' : ` <button class="btn-ghost btn-sm" data-edit-request="${e.id}">Edit</button>`}`;
      return ask ? `<button class="btn-ghost btn-sm" data-mine="${m.key}">${word}</button>` : '';
    };
    // A full character sheet for a person: open theirs, or build one
    const sheet = m => !m || m.kind !== 'cast' || m.stub ? ''
      : m.sheet_id ? `<button class="btn-ghost btn-sm" data-open-sheet="${m.sheet_id}">Sheet</button>`
      : ask && !m.has_sheet ? `<button class="btn-ghost btn-sm" data-build-sheet="${m.key}">Build a sheet…</button>` : '';
    // A group's members: the faceless ones to name, the named to change
    const members = m => {
      const list = (d.mine || []).filter(x => x.group_id === m.id);
      if (!list.length) return '';
      const named = list.filter(x => !x.stub).length;
      return `<details class="sp-members"${named < list.length && list.length <= 6 ? ' open' : ''}><summary>${list.length} member${list.length === 1 ? '' : 's'}${named ? `, ${named} named` : ''}</summary>
        <ul>${list.map(x => `<li class="${x.stub ? 'stub' : ''}"><span>${escHtml(x.name)}${x.role && !x.stub ? ` <small class="setting-hint" style="display:inline">${escHtml(x.role)}</small>` : ''}</span>
          <span>${page(x)} ${details(x, x.stub ? 'Name…' : 'Details…')}${sheet(x)}</span></li>`).join('')}</ul></details>`;
    };
    const waiting = r => `<div class="sp-tie sp-request ${r.status}">
      <span>${r.content.dots ? '●'.repeat(r.content.dots) + ' ' : ''}${escHtml(r.content.name)}${r.content.link ? ` <small class="setting-hint" style="display:inline">${escHtml(BgWeb.linkLabel(r.content.link))}</small>` : ''}
        <span class="setting-badge">${r.status === 'open' ? 'Waiting for the Storyteller' : 'Not approved'}</span>
        ${r.note ? `<div class="sp-st-note">Storyteller: ${escHtml(r.note)}</div>` : ''}</span>
      ${ro || r.status !== 'open' ? '' : `<span><button class="btn-ghost btn-sm" data-edit-request="${r.id}">Edit</button> <button class="btn-ghost btn-sm" data-withdraw-request="${r.id}">Withdraw</button></span>`}</div>`;
    const card = ([bg, n]) => {
      const def = BgWeb.def(bg), free = this._free(bg);
      const ties = d.ties.filter(t => t.background === bg), reqs = (d.requests || []).filter(r => r.kind !== 'edit' && r.content.background === bg && r.status !== 'approved');
      const canAsk = ask && def && def.shape !== 'feature' && free > 0;
      return `<div class="sp-bg-card" data-bg="${bg}">
        <div class="sp-bg-head"><strong>${escHtml(label(bg))}</strong> <span class="sp-bg-dots" aria-label="${n} dots">${'●'.repeat(n)}</span>
          <span class="setting-hint" style="display:inline">${free ? `${free} free` : 'all in use'}</span></div>
        ${ties.map(t => { const m = mine.get(keyOf(t)); return `<div class="sp-tie${t.threatened ? ' danger' : ''}">
          <span>${'●'.repeat(t.dots)} ${escHtml(tieTarget(t))}${m?.placeholder ? ' <span class="setting-badge sp-unnamed" title="A blank placeholder on the Web, waiting for you to name it">Not named yet</span>' : ''}${t.note ? ` <span class="setting-hint" style="display:inline">${escHtml(t.note)}</span>` : ''}
            ${t.shown ? '' : ' <span class="setting-badge" title="Only you and the Storyteller see this">Hidden</span>'}
            ${t.threatened ? `<div class="setting-flag">In danger${t.threat_note ? ': ' + escHtml(t.threat_note) : ''}. Tend it in Downtime.</div>` : ''}
</span>
          <span>${page(m)}${m ? details(m, m.stub ? 'Name…' : 'Details…') : ''}${sheet(m)}${ro ? '' : `<button class="btn-ghost btn-sm" data-edit-tie="${t.id}">Tie…</button>`}</span></div>
          ${m?.group ? members(m) : ''}`; }).join('')}
        ${reqs.map(waiting).join('')}
        ${!ties.length && !reqs.length ? '<p class="setting-hint">Not tied to anyone or anywhere yet.</p>' : ''}
        ${ro || !free ? '' : `<div class="sp-bg-acts">
          ${canAsk ? `<button class="btn-secondary btn-sm" data-new-bg="${bg}">${escHtml(addLabel(bg, def))}</button>` : ''}
          <button class="btn-ghost btn-sm" data-link-bg="${bg}">${def?.shape === 'feature' ? 'Keep it at a place…' : def?.shape === 'place' ? 'A place you know…' : 'Someone you know…'}</button></div>`}
      </div>`;
    };
    // People and places in the character's life that aren't a Background
    const links = d.links || [], freeReqs = (d.requests || []).filter(r => r.kind !== 'edit' && !r.content.background && r.status !== 'approved');
    const life = `<section class="sp-section sp-life">
      <div class="sp-section-head"><h3>People and places in your life</h3></div>
      <p class="setting-hint">Family, friends, rivals, home, a favourite bar: anyone or anywhere that matters to ${escHtml(d.character.name)} without being a Background.
        ${d.personal ? '' : mode === 'off' ? 'You can link to people and places you know.' : 'New ones go to the Storyteller like the rest.'}</p>
      ${links.map(l => { const m = mine.get(l.cast_id ? 'cast:' + l.cast_id : l.place_id ? 'place:' + l.place_id : 'faction:' + l.faction_id); return `<div class="sp-tie sp-link">
        <span><strong>${escHtml(BgWeb.linkLabel(l.kind))}</strong>: ${escHtml(l.target_name)}${l.note ? ` <span class="setting-hint" style="display:inline">${escHtml(l.note)}</span>` : ''}
          ${l.shown ? '' : ' <span class="setting-badge" title="Only you and the Storyteller see this">Hidden</span>'}</span>
        <span>${page(m)}${details(m)}${sheet(m)}${ro ? '' : `<button class="btn-ghost btn-sm" data-edit-link="${l.id}">Link…</button>`}</span></div>`; }).join('')}
      ${freeReqs.map(waiting).join('')}
      ${!links.length && !freeReqs.length ? '<p class="setting-hint">No one yet.</p>' : ''}
      ${ro ? '' : `<div class="sp-bg-acts">
        ${ask ? '<button class="btn-secondary btn-sm" data-new-free="person">+ Someone in your life</button> <button class="btn-secondary btn-sm" data-new-free="place">+ A place of your own</button>' : ''}
        <button class="btn-ghost btn-sm" data-new-link>Someone or somewhere you know…</button></div>`}
    </section>`;
    const web = bgs.filter(([bg]) => BgWeb.def(bg)), other = bgs.filter(([bg]) => !BgWeb.def(bg));
    return `${bgs.length ? `<section class="sp-section">
        <div class="sp-section-head"><h3>Your Backgrounds</h3>${ro ? '' : '<button class="btn-ghost btn-sm" id="sp-add-tie">+ Tie a Background</button>'}</div>
        <p class="setting-hint">${d.personal ? 'Name the people, groups and places your Backgrounds bring: they join your Web at once. If you join a chronicle later, you can send them to its Storyteller.'
          : `${mode === 'off' ? 'The Storyteller has turned off adding new people and places here. You can still tie your Backgrounds to ones you know.'
          : mode === 'auto' ? 'Name the people, groups and places your Backgrounds bring: they join the Web at once.'
          : 'Name the people, groups and places your Backgrounds bring. Each goes to the Storyteller to approve, then joins the Web.'}
          Everyone in the chronicle sees what you add unless you hide it${d.world_id ? ', and it gets a page in the world’s encyclopedia with what others could know' : ''}. Tied dots can be threatened by what happens in the city.`}</p>
        ${web.length ? `<div class="sp-bg-cards">${web.map(card).join('')}</div>` : '<p class="setting-hint">None of your Backgrounds bring people or places.</p>'}
      </section>` : ''}
      ${life}
      ${other.length ? `<section class="sp-section"><h3>Other ties</h3><p class="setting-hint">Resources, Influence and the like can be tied to factions and people you know.</p>
        <div class="sp-bg-cards">${other.map(card).join('')}</div></section>` : ''}`;
  },
  _wireBackgrounds() {
    $('#sp-add-tie')?.addEventListener('click', () => this._editTie(null));
    $$('[data-edit-tie]').forEach(b => b.addEventListener('click', () => this._editTie(+b.dataset.editTie)));
    $$('[data-link-bg]').forEach(b => b.addEventListener('click', () => this._editTie(null, { background: b.dataset.linkBg })));
    $$('[data-new-bg]').forEach(b => b.addEventListener('click', () => this._editRequest(b.dataset.newBg, null)));
    $$('[data-new-free]').forEach(b => b.addEventListener('click', () => this._editRequest('', null, b.dataset.newFree)));
    $$('[data-new-link]').forEach(b => b.addEventListener('click', () => this._editLink(null)));
    $$('[data-edit-link]').forEach(b => b.addEventListener('click', () => this._editLink(this._d.links.find(l => l.id === +b.dataset.editLink))));
    $$('[data-build-sheet]').forEach(b => b.addEventListener('click', () => this._buildSheet(this._d.mine.find(m => m.key === b.dataset.buildSheet))));
    $$('[data-open-sheet]').forEach(b => b.addEventListener('click', () => App.viewCharacter(+b.dataset.openSheet)));
    $$('[data-mine]').forEach(b => b.addEventListener('click', () => this._editMine(this._d.mine.find(m => m.key === b.dataset.mine), null)));
    $$('[data-page]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); App.showEncyclopedia({ world: this._d.world_id, entry: a.dataset.page }); }));
    $$('[data-edit-request]').forEach(b => b.addEventListener('click', () => {
      const r = this._d.requests.find(x => x.id === +b.dataset.editRequest); if (!r) return;
      if (r.kind === 'edit') this._editMine(this._d.mine.find(m => m.key === r.content.target), r);
      else this._editRequest(r.content.background, r, r.content.shape);
    }));
    $$('[data-withdraw-request]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Withdraw this request?')) return;
      this._api('DELETE', `${this._base()}/requests/${b.dataset.withdrawRequest}`).then(async () => { await this._reload(); this._render(); toast('Withdrawn'); })
        .catch(err => toast(err.message, 'error'));
    }));
  },
  _lineSelect(id, cur) {
    const lines = (typeof SettingData !== 'undefined' && SettingData.LINE_ORDER) ? SettingData.LINE_ORDER : ['mortal'];
    return `<select class="form-input" id="${id}">${lines.map(l => `<option value="${l}"${l === (cur || 'mortal') ? ' selected' : ''}>${escHtml(SettingData?.LINES?.[l]?.label || l)}</option>`).join('')}</select>`;
  },
  // Name someone or somewhere a Background brings, or (bg '') someone or
  // somewhere in the character's life: a request to the Storyteller (or added
  // at once when the chronicle allows it)
  _editRequest(bg, r, shape) {
    const d = this._d, v = r ? r.content : { dots: bg ? Math.max(1, this._free(bg)) : 0, line: 'mortal', hidden: false, link: shape === 'place' ? 'home' : 'friend' };
    const def = bg ? BgWeb.def(bg) : shape === 'place'
      ? { shape: 'place', kind: 'Place', hint: 'your flat, the diner where you think' }
      : { shape: 'person', who: 'someone in your life', hint: 'a sister in Evanston, an old army buddy' };
    const max = (r ? r.content.dots : 0) + (bg ? this._free(bg) : 0);
    const noun = def.shape === 'person' ? def.who.replace(/^(an?|your) /, '') : def.shape === 'group' ? def.label.toLowerCase() : def.kind.toLowerCase();
    const groupNote = () => {
      const n = +($('#rq-dots')?.value || v.dots), size = BgWeb.groupSize(bg, n), stubs = BgWeb.stubCount(bg, n);
      return `Makes your ${escHtml(def.label)} with ${stubs} member${stubs === 1 ? '' : 's'} to name later${size > stubs ? ` (${size} in all)` : ''}.`;
    };
    const auto = d.bg_web === 'auto';
    const title = r ? `Edit: ${r.content.name}` : !bg ? (def.shape === 'place' ? 'A place of your own' : 'Someone in your life')
      : `${def.shape === 'person' ? 'Name' : 'Describe'} ${def.shape === 'person' ? def.who : `your ${noun}`}`;
    SettingUI._modal(title, `
      <div class="setting-form-grid">
        <label>Name<input class="form-input" id="rq-name" maxlength="120" value="${escHtml(v.name || '')}" placeholder="${escHtml(def.hint || '')}"></label>
        ${bg ? `<label>Dots<select class="form-input" id="rq-dots">${Array.from({ length: Math.max(1, max) }, (_, i) => i + 1).map(n => `<option value="${n}"${n === v.dots ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`
          : `<label>To ${escHtml(d.character.name)}, ${def.shape === 'place' ? 'it is' : 'they are'}<select class="form-input" id="rq-link">${Object.entries(BgWeb.LINK_KINDS[def.shape]).map(([k, l]) => `<option value="${k}"${k === v.link ? ' selected' : ''}>${escHtml(l)}</option>`).join('')}</select></label>`}
        ${def.shape === 'person' ? `<label>Who are they?<input class="form-input" id="rq-role" maxlength="120" value="${escHtml(v.role || '')}" placeholder="${escHtml(def.hint || '')}"></label>` : ''}
        ${def.shape === 'place' ? `<label>Kind of place<input class="form-input" id="rq-kind" maxlength="60" value="${escHtml(v.kind || def.kind)}"></label>` : ''}
        <label>What are they?${this._lineSelect('rq-line', v.line)}</label>
      </div>
      ${def.shape === 'group' ? `<p class="setting-hint" id="rq-group">${groupNote()}</p>` : ''}
      <label class="setting-block">What others could know<textarea class="form-input" id="rq-public" rows="3" maxlength="4000" placeholder="What another character might know or find out.">${escHtml(v.public_text || '')}</textarea></label>
      <label class="setting-block">Private notes<textarea class="form-input" id="rq-notes" rows="3" maxlength="4000" placeholder="Only you and the Storyteller see these.">${escHtml(v.notes || '')}</textarea></label>
      <label class="setting-check"><input type="checkbox" id="rq-hidden"${v.hidden ? ' checked' : ''}> Keep this hidden from the other players</label>
      <p class="setting-hint">${auto ? 'This joins the Web as soon as you save it.' : 'The Storyteller approves it before it joins the Web, and may adjust it.'}</p>`,
    () => {
      const body = { character_id: d.character.id, background: bg, name: $('#rq-name').value, line: $('#rq-line').value,
        public_text: $('#rq-public').value, notes: $('#rq-notes').value, hidden: $('#rq-hidden').checked };
      if (bg) body.dots = +$('#rq-dots').value; else { body.shape = def.shape; body.link = $('#rq-link').value; }
      if ($('#rq-role')) body.role = $('#rq-role').value;
      if ($('#rq-kind')) body.kind = $('#rq-kind').value;
      if (!body.name.trim()) { toast('Give it a name.', 'error'); return false; }
      $('#modal-confirm').disabled = true;
      return r ? this._save('PUT', `${this._base()}/requests/${r.id}`, body, 'Request saved')
        : this._save('POST', `${this._base()}/requests`, body, auto ? 'Added to the Web' : 'Sent to the Storyteller');
    }, r ? 'Save' : auto ? 'Add to the Web' : 'Send to the Storyteller', 'btn-primary');
    $('#rq-dots')?.addEventListener('change', () => { const g = $('#rq-group'); if (g) g.innerHTML = groupNote(); });
    $('#rq-name').focus();
  },
  // Flesh out or change something the character brought in: name a group's
  // faceless member, or update a person's or place's details
  _editMine(m, r) {
    if (!m) return;
    const d = this._d, v = r ? r.content : { name: m.stub ? '' : m.name, role: m.stub ? '' : m.role, kind: m.place_kind, line: m.line, public_text: m.public_text, notes: m.notes };
    const auto = d.bg_web === 'auto';
    SettingUI._modal(m.stub ? `Name ${m.name}` : `${m.name}: details`, `
      <div class="setting-form-grid">
        <label>Name<input class="form-input" id="rm-name" maxlength="120" value="${escHtml(v.name || '')}" placeholder="${escHtml(m.stub ? m.name : '')}"></label>
        ${m.kind === 'cast' ? `<label>Who are they?<input class="form-input" id="rm-role" maxlength="120" value="${escHtml(v.role || '')}"></label>` : ''}
        ${m.kind === 'place' ? `<label>Kind of place<input class="form-input" id="rm-kind" maxlength="60" value="${escHtml(v.kind || '')}"></label>` : ''}
        <label>What are they?${this._lineSelect('rm-line', v.line)}</label>
      </div>
      <label class="setting-block">What others could know<textarea class="form-input" id="rm-public" rows="3" maxlength="4000">${escHtml(v.public_text || '')}</textarea></label>
      <label class="setting-block">Private notes<textarea class="form-input" id="rm-notes" rows="3" maxlength="4000" placeholder="Only you and the Storyteller see these.">${escHtml(v.notes || '')}</textarea></label>
      <p class="setting-hint">${auto ? 'The change is made as soon as you save it.' : 'The Storyteller approves the change, and may adjust it.'}${d.world_id && m.shown ? ' The encyclopedia page follows the name and what others could know.' : ''}</p>`,
    () => {
      const body = { character_id: d.character.id, target: m.key, name: $('#rm-name').value, line: $('#rm-line').value, public_text: $('#rm-public').value, notes: $('#rm-notes').value };
      if ($('#rm-role')) body.role = $('#rm-role').value;
      if ($('#rm-kind')) body.kind = $('#rm-kind').value;
      if (!body.name.trim()) { toast('Give it a name.', 'error'); return false; }
      $('#modal-confirm').disabled = true;
      return r ? this._save('PUT', `${this._base()}/requests/${r.id}`, body, 'Request saved')
        : this._save('POST', `${this._base()}/requests`, body, auto ? 'Saved' : 'Sent to the Storyteller');
    }, r ? 'Save' : auto ? 'Save' : 'Send to the Storyteller', 'btn-primary');
    $('#rm-name').focus();
  },
  // Build a full character sheet for someone the character brought in: Free
  // Build, like the Storyteller's NPCs. It is the player's to edit, and the
  // chronicle's Storytellers'.
  _buildSheet(m) {
    if (!m) return;
    const d = this._d;
    const guess = m.line === 'mage' ? 'awakened' : 'mortal';
    const KINDS = Kinds.paths({ sheet: true }).map(p => [p.id, p.label, p.hint]);
    SettingUI._modal(`A full sheet for ${m.name}`, `
      <p class="setting-hint">Built in Free Build: no point pools, no caps, no rules checks. The sheet is yours to edit${d.personal ? '' : ', and the Storyteller’s'};
        other players never see its numbers.</p>
      <label class="setting-block">What are they?<select class="form-input" id="npc-kind">
        ${KINDS.map(([v, l, h]) => `<option value="${v}"${v === guess ? ' selected' : ''}>${l}: ${escHtml(h)}</option>`).join('')}</select></label>
      <label class="setting-check"><input type="checkbox" id="fbuild-freebies"> Spend the usual 15 freebie points first</label>`,
    () => {
      const kind = $('#npc-kind').value, go = () => App.startFreeBuild(kind, { name: m.name, npcFor: { character_id: d.character.id, cast_id: m.id } });
      if (kind === 'nephandi' && !App.currentUser?.nephandi_ack) { App.closeModal(); App.showNephandiGate(go); return false; }
      go(); return false;
    }, 'Build the sheet', 'btn-primary');
  },
  // Link to someone or somewhere the character knows: a friend, a rival, home
  _editLink(l) {
    const d = this._d;
    const opt = (k, x) => `<option value="${k}:${x.id}"${l && l[k + '_id'] === x.id ? ' selected' : ''}>${escHtml(x.name)}</option>`;
    const kindsFor = t => BgWeb.LINK_KINDS[t === 'place' ? 'place' : 'person'];
    const kindOpts = (t, cur) => Object.entries(kindsFor(t)).map(([k, lab]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${escHtml(lab)}</option>`).join('');
    const cur = l ? (l.cast_id ? 'cast' : l.place_id ? 'place' : 'faction') : 'cast';
    SettingUI._modal(l ? `${BgWeb.linkLabel(l.kind)}: ${l.target_name}` : 'Someone or somewhere you know', `
      <div class="setting-form-grid">
        <label>Who or where<select class="form-input" id="lk-target"${l ? ' disabled' : ''}>
          ${d.cast.length ? `<optgroup label="People">${d.cast.map(k => opt('cast', k)).join('')}</optgroup>` : ''}
          ${d.places.length ? `<optgroup label="Places">${d.places.map(p => opt('place', p)).join('')}</optgroup>` : ''}
          ${d.factions.length ? `<optgroup label="Factions">${d.factions.map(f => opt('faction', f)).join('')}</optgroup>` : ''}
        </select></label>
        <label>To ${escHtml(d.character.name)}<select class="form-input" id="lk-kind">${kindOpts(cur, l?.kind || (cur === 'place' ? 'home' : 'friend'))}</select></label>
      </div>
      <label class="setting-block">Note<input class="form-input" id="lk-note" maxlength="300" value="${escHtml(l?.note || '')}" placeholder="Went to school together; owes you twenty dollars."></label>
      <label class="setting-check"><input type="checkbox" id="lk-shown"${!l || l.shown ? ' checked' : ''}> Other players see this on their Web</label>
      ${l ? '<p><button type="button" class="btn-danger btn-sm" id="lk-remove">Remove this link</button></p>' : ''}`,
    () => {
      const body = { character_id: d.character.id, kind: $('#lk-kind').value, note: $('#lk-note').value, shown: $('#lk-shown').checked };
      if (!l) {
        const [k, id] = String($('#lk-target').value || '').split(':');
        if (!id) { toast('Choose who or where.', 'error'); return false; }
        body[k + '_id'] = +id;
      }
      $('#modal-confirm').disabled = true;
      return l ? this._save('PUT', `${this._base()}/links/${l.id}`, body, 'Link saved') : this._save('POST', `${this._base()}/links`, body, 'Linked');
    }, l ? 'Save' : 'Link', 'btn-primary');
    $('#lk-target')?.addEventListener('change', e => { const t = String(e.target.value).split(':')[0]; $('#lk-kind').innerHTML = kindOpts(t, t === 'place' ? 'home' : 'friend'); });
    if (!l) { const t = String($('#lk-target')?.value || '').split(':')[0]; if (t && t !== cur) $('#lk-kind').innerHTML = kindOpts(t, t === 'place' ? 'home' : 'friend'); }
    $('#lk-remove')?.addEventListener('click', () => {
      if (!confirm('Remove this link?')) return;
      this._api('DELETE', `${this._base()}/links/${l.id}`).then(async () => { App.closeModal(); await this._reload(); this._render(); toast('Removed'); })
        .catch(err => toast(err.message, 'error'));
    });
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
      <label class="setting-block">What are you doing?<select class="form-input" id="sa-kind">${D.ACTION_ORDER.filter(k => !D.ACTIONS[k].own_form).map(k => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${escHtml(D.ACTIONS[k].label)}</option>`).join('')}</select></label>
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

  _editTie(id, preset = {}) {
    const d = this._d, D = SettingDowntime, t = id ? d.ties.find(x => x.id === id) : null;
    const v = t || { background: preset.background || Object.keys(d.backgrounds)[0], dots: 1, faction_id: null, cast_id: null, note: '', shown: true };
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
      <label class="setting-check"><input type="checkbox" id="st-shown"${v.shown ? ' checked' : ''}> Other players see this tie on their Web</label>
      ${t ? '<div class="setting-modal-extra"><button class="btn-danger btn-sm" id="st-delete">Remove tie</button></div>' : ''}`,
    () => {
      const tv = $('#st-target').value;
      const body = { character_id: d.character.id, background: $('#st-bg').value, dots: +$('#st-dots').value, note: $('#st-note').value, shown: $('#st-shown').checked };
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
    const v = p || { title: '', kind: 'research', description: '', traits: [] };
    SettingUI._modal(p ? 'Edit project' : 'New project', `<div class="setting-form-grid">
        <label>Title<input class="form-input" id="pj-title" maxlength="120" value="${escHtml(v.title)}" placeholder="A theory of everything"></label>
        <label>Kind<select class="form-input" id="pj-kind"${p ? ' disabled' : ''}>${Object.entries(D.PROJECT_KINDS).filter(([k, o]) => !o.old || k === v.kind).map(([k, o]) => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${escHtml(o.label)}</option>`).join('')}</select></label>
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
