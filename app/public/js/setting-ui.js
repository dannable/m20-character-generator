// Living setting, phase 1: the Storyteller's setting workspace (factions, cast,
// relations, reference). See SETTING-PLAN-2026-12-01.md.
// Depends on globals from app.js ($, $$, escHtml, toast, App, Chronicle) and
// on SettingData (data-setting.js).
const SettingUI = {
  _c: null,          // the setting { id, name, year, description }
  _from: null,       // the chronicle it was opened from ({ id, name }), or null
  _d: null,          // the workspace payload (GET /api/living-settings/:id/setting)
  _tab: 'web',
  WEB_MODES: ['web', 'factions', 'cast', 'places', 'threads', 'relations'],
  _view: null,       // null = tab list; { kind: 'faction', id|null, draft }
  _filter: { line: '', q: '', archived: false, castQ: '', castFaction: '', castStatus: '', relLine: '' },

  _api(method, url, body) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(async r => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || 'Request failed'); return b; });
  },
  _base() { return `/api/living-settings/${this._c.id}/setting`; },
  // App.showModal, plus a class that keeps tall forms inside the viewport
  // (App.closeModal removes it again)
  _modal(title, html, onConfirm, label, cls, width) {
    App.showModal(title, html, onConfirm, label, cls);
    $('.modal-footer .setting-modal-delete')?.remove();
    const box = document.querySelector('.modal-box');
    if (box) { box.classList.add('setting-modal'); if (width) box.style.maxWidth = width; }
  },
  // A rules term that opens its encyclopedia entry (server/faction-rules.js).
  // A span, not a button: several sit inside a <label>, where a button would
  // become the thing the label names. CodexPanel answers the click and the keys.
  _rule(id, text) { return `<span class="codex-link setting-rule" role="button" tabindex="0" data-codex="rule:${id}" title="${escHtml(text)}: open in the encyclopedia">${escHtml(text)}</span>`; },
  // A setting is never read-only: it outlives any one chronicle
  _ro() { return false; },

  // ── The Setting section of a chronicle's page (Storyteller only) ───────────
  // With a setting attached: its city, year and date, and Open setting. Without
  // one: attach one of the Storyteller's settings, or create a new one.
  sectionHTML(c) {
    const s = c.setting_info;
    if (s) {
      const shared = (s.shared_with || []).map(x => escHtml(x.name)).join(', ');
      return `<div class="chronicle-setting-section" id="chronicle-setting-section">
        <div class="chronicle-setting-head">
          <div class="chronicle-info-label">Setting</div>
          <button class="btn-ghost btn-sm" id="btn-setting-change" title="Attach a different setting, or detach this one">Change</button>
        </div>
        <div class="chronicle-setting-name">${escHtml(s.name)}${s.year ? ` <span class="chronicle-setting-year">${escHtml(s.year)}</span>` : ''}</div>
        ${s.calendar_now && typeof SettingAstro !== 'undefined' ? `<p class="setting-card-date">${escHtml(this._date(s.calendar_now))}</p>` : ''}
        ${shared ? `<p class="chronicle-join-hint">Also the setting of ${shared}.</p>` : ''}
        <button class="btn-secondary btn-sm" id="btn-open-setting">Open setting</button>
      </div>`;
    }
    return `<div class="chronicle-setting-section" id="chronicle-setting-section">
      <div class="chronicle-setting-head"><div class="chronicle-info-label">Setting</div></div>
      ${c.setting || c.year ? `<div class="chronicle-setting-name">${escHtml(c.setting || '')}${c.year ? ` <span class="chronicle-setting-year">${escHtml(c.year)}</span>` : ''}</div>` : ''}
      <p class="chronicle-join-hint">No living setting yet: the city's factions, cast, places and calendar.</p>
      <button class="btn-secondary btn-sm" id="btn-setting-change">Attach or create a setting</button>
    </div>`;
  },
  attachSection(c) {
    $('#btn-open-setting')?.addEventListener('click', () => this.open(c.setting_info.id, { from: { id: c.id, name: c.name } }));
    $('#btn-setting-change')?.addEventListener('click', () => this._linkDialog(c));
  },
  // Kept for older callers: the sidebar card is now the Setting section
  cardHTML(c) { return this.sectionHTML(c); },
  attachCard(c) { this.attachSection(c); },

  async _mySettings() { return this._api('GET', '/api/living-settings'); },

  // Attach one of my settings, create a new one, or detach
  async _linkDialog(c) {
    let mine = [];
    try { mine = await this._mySettings(); } catch (err) { toast(err.message, 'error'); return; }
    const cur = c.setting_info?.id || null;
    const others = mine.filter(s => s.id !== cur);
    const html = `<div class="setting-link-form">
      ${others.length ? `<label class="setting-radio"><input type="radio" name="sl-mode" value="existing" checked> Use one of my settings</label>
        <select class="form-input" id="sl-existing">${others.map(s => `<option value="${s.id}">${escHtml(s.name)}${s.year ? ` (${escHtml(s.year)})` : ''}${s.chronicles.length ? ` · ${escHtml(s.chronicles.map(x => x.name).join(', '))}` : ''}</option>`).join('')}</select>` : ''}
      <label class="setting-radio"><input type="radio" name="sl-mode" value="new"${others.length ? '' : ' checked'}> Create a new setting</label>
      <div class="chronicle-form-row" id="sl-new">
        <div class="form-group"><label class="form-label" for="sl-name">City</label><input class="form-input" id="sl-name" placeholder="Chicago" value="${escHtml(cur ? '' : (c.setting || ''))}"></div>
        <div class="form-group"><label class="form-label" for="sl-year">Year</label><input class="form-input" id="sl-year" placeholder="1999" value="${escHtml(cur ? '' : (c.year || ''))}"></div>
      </div>
      <div id="sl-start">${this._startFieldsHTML('sl')}</div>
      ${cur ? `<label class="setting-radio"><input type="radio" name="sl-mode" value="none"> Detach the current setting (it is kept, and can be attached again)</label>` : ''}
    </div>`;
    this._modal(cur ? 'Change the setting' : 'Attach a setting', html, async () => {
      const mode = document.querySelector('input[name="sl-mode"]:checked')?.value;
      let body;
      if (mode === 'existing') body = { setting_id: +$('#sl-existing').value };
      else if (mode === 'none') body = { setting_id: null };
      else body = { new_setting: { name: $('#sl-name').value.trim(), year: $('#sl-year').value.trim() } };
      if (mode === 'new' && !body.new_setting.name) { toast('Give the new setting a name.', 'error'); return false; }
      const start = mode === 'new' ? this._readStart('sl') : null;
      const bad = start && this._startProblem(start); if (bad) { toast(bad, 'error'); return false; }
      try {
        const r = await this._api('PUT', `/api/chronicles/${c.id}/setting-link`, body);
        App.closeModal();
        if (start && r.setting) await this._startNew(r.setting, start, { id: c.id, name: c.name });
        else Chronicle.showDetail(c.id);
      } catch (err) { toast(err.message, 'error'); }
      return false;
    }, cur ? 'Save' : 'Attach', 'btn-primary', 'min(640px, 100% - 24px)');
    this._wireStartFields('sl');
    // The start choices only matter for a new setting
    const showStart = () => { $('#sl-start').hidden = document.querySelector('input[name="sl-mode"]:checked')?.value !== 'new'; };
    $$('input[name="sl-mode"]').forEach(r => r.addEventListener('change', showStart)); showStart();
  },

  // ── Deleting a setting ──────────────────────────────────────────────────────
  // s: { id, name, chronicles: [{ id, name }] }. A setting a chronicle still
  // plays in can't go (the server refuses too): say where to detach it.
  confirmDelete(s) {
    if (!s) return;
    const used = s.chronicles || [];
    if (used.length) {
      App.showModal('This setting is in use', `<div class="delete-confirm">
          <p><strong>${escHtml(s.name)}</strong> is played in ${used.map(c => `<strong>${escHtml(c.name)}</strong>`).join(', ')}.</p>
          <p>Detach it first: open ${used.length === 1 ? 'the chronicle' : 'each chronicle'}, and under <strong>Setting</strong> choose <strong>Change</strong>, then no setting. Then delete it here.</p>
        </div>`, null, 'OK', 'btn-primary');
      $('#modal-confirm').onclick = () => App.closeModal();
      return;
    }
    App.confirmTypedDelete({
      title: 'Delete setting', name: s.name, label: 'Delete setting',
      html: `<p>Everything in it is deleted: factions, NPCs, places, threads and links, goals, the calendar and its events, turns, table entries and portraits. Player characters’ Background ties to it go too.</p>
        <p class="setting-hint">To keep a copy, <button type="button" class="btn-link" id="delete-export-first">export it first</button>.</p>`,
      run: async () => {
        await this._api('DELETE', `/api/living-settings/${s.id}`);
        toast(`${s.name} deleted.`);
        await App.showDashboard();
      },
    });
    $('#delete-export-first')?.addEventListener('click', () => {
      const a = document.createElement('a'); a.href = `/api/living-settings/${s.id}/export?portraits=1`; a.download = '';
      document.body.appendChild(a); a.click(); a.remove();
    });
  },

  // ── The main page's list of settings ───────────────────────────────────────
  async loadDashboard() {
    const host = $('#dashboard-setting-list'); if (!host) return;
    try {
      const list = await this._mySettings();
      const card = s => `
        <div class="chronicle-card chronicle-card-menu-host setting-dash-card${s.archived ? ' chronicle-card-inactive' : ''}" data-sid="${s.id}" tabindex="0" role="button">
          <div class="chronicle-card-name">${escHtml(s.name)}${!s.counts.factions && s.wizard_draft ? ' <span class="card-draft-badge">draft</span>' : ''}${s.mine === false ? ' <span class="card-draft-badge" title="You work on it as a Storyteller of a chronicle played in it">shared</span>' : ''}</div>
          ${!s.counts.factions && s.wizard_draft ? '<div class="setting-dash-resume">Continue the city wizard →</div>' : ''}
          <div class="chronicle-card-meta">${s.year ? `<span>${escHtml(s.year)}</span>` : ''}${s.calendar_now && typeof SettingAstro !== 'undefined' ? `<span>${escHtml(this._date(s.calendar_now))}</span>` : ''}${Worlds.chipHTML(s.world)}</div>
          <div class="chronicle-card-footer">
            <span class="chronicle-member-count">${s.counts.factions} faction${s.counts.factions === 1 ? '' : 's'} · ${s.counts.cast} cast</span>
            ${s.chronicles.length ? `<span class="chronicle-next-session">${escHtml(s.chronicles.map(c => c.name).join(', '))}</span>` : '<span class="chronicle-inactive-label">No chronicle</span>'}
          </div>
          ${App.cardMenuHTML(s.name, [
            { act: 'open', label: 'Open' },
            s.archived ? { act: 'unarchive', label: 'Unarchive' } : { act: 'archive', label: 'Archive' },
            { act: 'world', label: s.world ? 'Move to another world…' : 'Move to a world…' },
            { act: 'delete', label: 'Delete…', danger: true },
          ])}
        </div>`;
      const live = list.filter(s => !s.archived), archived = list.filter(s => s.archived);
      host.innerHTML = (live.length ? `<div class="chronicle-card-grid">${live.map(card).join('')}</div>`
        : '<p class="chronicle-empty-state">No settings yet. A setting is a city your chronicles can share: factions, people, places and a calendar that moves on between sessions.</p>')
        + (archived.length ? `<details class="inactive-chronicles-accordion">
            <summary class="inactive-chronicles-summary">Archived settings (${archived.length})</summary>
            <div class="chronicle-card-grid" style="margin-top:0.75rem">${archived.map(card).join('')}</div>
          </details>` : '');
      App.wireCardMenus(host, async (act, wrap) => {
        const s = list.find(x => x.id === +wrap.closest('[data-sid]').dataset.sid);
        if (act === 'open') this.open(s.id);
        else if (act === 'delete') this.confirmDelete(s);
        else if (act === 'world') Worlds.showMove('setting', s, () => App.showDashboard());
        else {
          try {
            await this._api('PUT', `/api/living-settings/${s.id}/archived`, { archived: act === 'archive' });
            toast(act === 'archive' ? `${s.name} archived.` : `${s.name} is back with your settings.`, 'success');
            this.loadDashboard();
          } catch (err) { toast(err.message, 'error'); }
        }
      });
      Worlds.wireChips(host);
      $$('.setting-dash-card', host).forEach(el => {
        const go = () => { const s = list.find(x => x.id === +el.dataset.sid); (!s.counts.factions && s.wizard_draft && typeof SettingWizard !== 'undefined') ? SettingWizard.open(s.id) : this.open(s.id); };
        el.addEventListener('click', go);
        el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    } catch { host.innerHTML = ''; }
  },

  // ── Workspace ──────────────────────────────────────────────────────────────
  // open(settingId, { from, tab }). Also takes a setting object, or a chronicle
  // (anything with setting_info: the old signature) to open its setting.
  async open(target, opts = {}) {
    if (typeof opts === 'string') opts = { tab: opts };
    let sid = target, from = opts.from ?? null;
    if (target && typeof target === 'object') {
      if ('setting_info' in target || 'join_code' in target) { sid = target.setting_info?.id; from = { id: target.id, name: target.name }; }
      else { sid = target.id; if (!('from' in opts)) from = this._c?.id === target.id ? this._from : null; }
    }
    if (!sid) { toast('This chronicle has no setting yet.', 'error'); return; }
    if (this._c?.id !== sid) this._cal = { month: null, day: null };
    this._c = { id: sid }; this._from = from; this._view = null; this._titleEditing = false; this._chron = null;
    if (opts.tab) this._tab = opts.tab;
    App.showPage('chronicle');
    Router.set(`/settings/${sid}${this._tab ? `?tab=${this._tab}` : ''}`, { view: 'setting', id: sid });
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try { await this._reload(); }
    catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
    if (opts.edit) this._openEdit(opts.edit, false);   // a bookmarked editor
    SettingData.loadTemplates().then(() => { if (this._view?.kind === 'faction') this._render(); }).catch(() => {});
  },
  async _reload() { this._d = await this._api('GET', this._base()); this._c = this._d.setting; },

  _faction(id) { return this._d.factions.find(f => f.id === +id) || null; },
  _castMember(id) { return this._d.cast.find(k => k.id === +id) || null; },
  _lineLabel(l) { return SettingData.LINES[l]?.label || l; },
  _glyph(l) { return `<span class="setting-glyph setting-line-${escHtml(l)}" title="${escHtml(this._lineLabel(l))}">${SettingData.LINES[l]?.glyph || '•'}</span>`; },

  _render() {
    this._webCtxClose?.();
    if (this._chron && !this._view && this._tab === 'web') return this._chronRender();   // chronicle-map.js
    if (this._chron && !this._view) { this._chron = null; this._web = null; }          // a tab of the setting: the setting itself
    const d = this._d;
    const draft = d.turns.find(t => t.status === 'draft');
    // Factions, cast, places and relations are views of the Web (WEB-PLAN step 5)
    const inWeb = this.WEB_MODES.includes(this._tab);
    const modes = [['web', 'Map', ''], ['factions', 'Factions', d.factions.filter(f => !f.archived).length], ['cast', 'Cast', d.cast.length],
      ['places', 'Places', (d.places || []).length], ['threads', 'Quests', (d.threads || []).filter(t => t.status !== 'resolved' && Quests.isQuest(t)).length], ['relations', 'Relations', d.relations.length]];
    const tabs = [['web', 'Web', ''],
      ['goals', 'Goals', d.goals.filter(g => g.status === 'active').length], ['calendar', 'Calendar', ''], ['turns', draft ? 'Turns ●' : 'Turns', ''], ['journal', 'Journal', ''], ['players', 'Players', ((d.players.actions || []).filter(a => a.status === 'submitted').length + (d.players.requests || []).filter(r => r.status === 'open').length) || ''], ['tables', 'Tables', ''], ['reference', 'Reference', '']];
    let body;
    if (this._view?.kind === 'faction') body = this._factionEditorHTML();
    else if (this._view?.kind === 'goal') body = this._goalEditorHTML();
    else body = { web: () => this._webHTML(), factions: () => this._factionsHTML(), goals: () => this._goalsHTML(), cast: () => this._castHTML(), places: () => this._placesHTML(), threads: () => this._questsHTML(), relations: () => this._relationsHTML(),
      calendar: () => this._calendarHTML(), turns: () => this._turnsHTML(), journal: () => this._journalHTML(), players: () => this._playersHTML(), tables: () => this._tablesHTML(), reference: () => this._referenceHTML() }[this._tab]();
    const st = d.setting, from = this._from;
    const backLabel = this._view ? 'Back' : from ? 'Chronicle' : 'Home';
    const backTitle = this._view ? 'Back to the list' : from ? `Back to ${from.name}` : 'Back to the home page';
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page setting-page setting-ws${this._tab === 'web' && !this._view ? ' is-web' : ''}${inWeb && !this._view ? ' in-web' : ''}">
        <div class="session-top setting-top">
          <button class="btn-ghost" id="setting-back" title="${escHtml(backTitle)}" aria-label="${escHtml(backTitle)}">← ${escHtml(backLabel)}</button>
          <div class="setting-title" id="setting-title">${this._titleHTML()}</div>
          ${!d.factions.length ? '<button class="btn-secondary btn-sm" id="setting-wizard">Guided setup</button>' : ''}
          <button class="btn-ghost btn-sm setting-delete-btn" id="setting-delete" title="Delete this setting">Delete</button>
          <button class="btn-ghost btn-sm setting-export-btn" id="setting-export" title="Save the setting to a file">Export</button>
          ${st.character_id ? `<button class="btn-secondary btn-sm" id="setting-personal-bgs">Backgrounds</button>` : ''}
          <span class="setting-era">${st.character_id ? 'Your character’s own Web' : d.chronicles.length ? 'Played in ' + d.chronicles.map(c => escHtml(c.name)).join(', ') : 'Not attached to a chronicle yet'}</span>
        </div>
        ${this._todayBarHTML()}
        <div class="setting-shell${this._navHidden() ? ' nav-hidden' : ''}">
          <nav class="setting-tabs" id="setting-nav" aria-label="Setting">
            <button class="btn-ghost btn-sm setting-nav-toggle" id="setting-nav-toggle" aria-controls="setting-nav-list" aria-expanded="${!this._navHidden()}"
              title="${this._navHidden() ? 'Show the menu' : 'Hide the menu, for more room'}">${this._navHidden() ? '»' : '« Hide'}</button>
            <div class="setting-nav-list" id="setting-nav-list">
            ${[['The city', ['web', 'goals']], ['Time', ['calendar', 'turns', 'journal']], ['The table', ['players', 'tables', 'reference']]].map(([h, keys]) => `
            <div class="setting-tab-group" role="presentation"><span class="setting-tab-group-h" aria-hidden="true">${h}</span>
              ${tabs.filter(t => keys.includes(t[0])).map(([k, label, n]) => { const on = (k === 'web' ? inWeb : this._tab === k) && !this._view;
                const tab = `<button class="setting-tab${on ? ' active' : ''}${k === 'web' && this._tab === 'web' && !this._view ? ' is-here' : ''}" data-tab="${k}"${on ? ' aria-current="page"' : ''}>${label}${n !== '' ? ` <span class="setting-count">${n}</span>` : ''}</button>`;
                // On wide screens the Web's views sit under it in the sidebar
                return k !== 'web' ? tab : tab + modes.filter(m => m[0] !== 'web').map(([mk, ml, mn]) => `<button class="setting-tab setting-subtab${this._tab === mk && !this._view ? ' active' : ''}" data-tab="${mk}"${this._tab === mk && !this._view ? ' aria-current="page"' : ''}>${ml}${mn !== '' ? ` <span class="setting-count">${mn}</span>` : ''}</button>`).join(''); }).join('')}
            </div>`).join('')}
            </div>
          </nav>
          <div class="setting-main">
            ${inWeb && !this._view ? `<div class="setting-tabs web-modes" role="tablist" aria-label="Show the city as">
              ${modes.map(([k, label, n]) => `<button class="setting-tab web-mode${this._tab === k ? ' active' : ''}" data-tab="${k}" role="tab" aria-selected="${this._tab === k}">${label}${n !== '' ? ` <span class="setting-count">${n}</span>` : ''}</button>`).join('')}
            </div>` : ''}
            <div id="setting-body">${body}</div>
          </div>
        </div>
      </div>`;
    this._wire();
  },

  // The sidebar can be folded away on wide screens, for more room for the map
  _navHidden() { try { return localStorage.getItem('m20-setting-nav') === 'hidden'; } catch { return false; } },
  _toggleNav() {
    const hide = !this._navHidden();
    try { localStorage.setItem('m20-setting-nav', hide ? 'hidden' : 'shown'); } catch {}
    $('.setting-shell')?.classList.toggle('nav-hidden', hide);
    const b = $('#setting-nav-toggle');
    if (b) { b.textContent = hide ? '»' : '« Hide'; b.title = hide ? 'Show the menu' : 'Hide the menu, for more room'; b.setAttribute('aria-expanded', String(!hide)); }
  },
  // Moving within the workspace (a tab, an editor) is a step in the
  // browser's history, so Back walks back through it (see popState)
  _go(tab, view = null) {
    if (tab !== 'turns' && this._turn?.status !== 'draft') this._turn = null;
    this._view = view; if (tab) this._tab = tab;
    Router.push(this._url(), { view: 'setting', id: this._c.id });
    this._render();
  },
  // An editor's step: its own history entry (replaced, not stacked, when one
  // editor leads to another or saves and reopens)
  _editorStep() {
    const v = this._view, key = `${v.kind}:${v.id || 'new'}`, cur = history.state?.editor;
    // Saving a new one reopens it under its id: the same step
    const same = cur === key || cur === `${v.kind}:new`;
    Router.push(this._url(), { view: 'setting', id: this._c.id, editor: key }, same);
  },
  // Leave an editor. Cancel (no tab): back through history when the editor
  // has its own entry, so Back and Cancel agree. Saved or deleted (a tab to
  // land on): the editor's entry becomes that tab, and Back goes on from there.
  _closeView(tab = null) {
    const own = history.state?.editor && history.state?.wsStep && !App._popping;
    if (own && !tab) { history.back(); return; }
    this._view = null; if (tab) this._tab = tab;
    if (own) Router.push(this._url(), { view: 'setting', id: this._c.id }, true);
    else Router.set(this._url(), { view: 'setting', id: this._c.id });
    this._render();
  },
  _openEdit(edit, step = true) {
    const [k, id] = String(edit || '').split(':');
    const was = App._popping; if (!step) App._popping = true;
    try {
      if (k === 'faction' && this._faction(id)) this._editFaction(+id);
      else if (k === 'goal' && this._d.goals.find(g => g.id === +id)) this._editGoal(+id);
      else return false;
    } finally { App._popping = was; }
    if (!step) Router.set(this._url(), { view: 'setting', id: this._c.id });
    return true;
  },
  _url() {
    const v = this._view && ['faction', 'goal'].includes(this._view.kind) && this._view.id ? `&edit=${this._view.kind}:${this._view.id}` : '';
    return `/settings/${this._c.id}?tab=${this._tab}${v}`;
  },
  // Back or forward to another step in this setting: show it in place.
  // Returns false when the step is somewhere else.
  popState(url) {
    if (!this._c) return false;
    const u = new URL(url, location.origin), m = u.pathname.match(/^\/settings\/(\d+)$/);
    if (!m || +m[1] !== this._c?.id || !this._d || this._chron || !$('.setting-ws') || !$('#page-chronicle')?.classList.contains('active')) return false;
    const tab = u.searchParams.get('tab') || 'web', edit = (u.searchParams.get('edit') || '').split(':');
    this._webCtxClose?.(); App.closeModal?.();
    if (tab !== 'turns' && this._turn?.status !== 'draft') this._turn = null;
    this._tab = tab;
    if (edit[0] && this._openEdit(edit.join(':'), false)) return true;
    this._view = null;
    this._render();
    return true;
  },

  _wire() {
    $('#setting-back').addEventListener('click', () => {
      // Back from an editor: the step before it, if that's where we came from
      if (this._view) return this._closeView();
      if (this._from) Chronicle.showDetail(this._from.id); else App.showDashboard();
    });
    $('#setting-nav-toggle')?.addEventListener('click', () => this._toggleNav());
    $('#setting-delete')?.addEventListener('click', () => this.confirmDelete({ ...this._d.setting, id: this._c.id, chronicles: this._d.chronicles }));
    $('#setting-wizard')?.addEventListener('click', () => SettingWizard.open(this._c.id, { from: this._from }));
    $('#setting-export')?.addEventListener('click', () => this.showExport());
    $('#setting-personal-bgs')?.addEventListener('click', () => SettingPlayer.openPersonal(this._d.setting.character_id, () => this.open(this._d.setting.id, { tab: 'web' })));
    this._wireTitle();
    $$('.setting-tab[data-tab]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.tab === this._tab && !this._view) return;
      this._go(b.dataset.tab);
    }));
    this._wireTodayBar();
    // Where a tab bar scrolls sideways (phones, tablets), keep the active tab in view
    for (const bar of $$('.setting-shell > .setting-tabs, .web-modes')) {
      const a = bar.querySelector('.setting-tab.active');
      if (a && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, a.offsetLeft - bar.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2);
    }
    if (this._view?.kind === 'faction') return this._wireFactionEditor();
    if (this._view?.kind === 'goal') return this._wireGoalEditor();
    ({ web: () => this._wireWeb(), factions: () => this._wireFactions(), goals: () => this._wireGoals(), cast: () => this._wireCast(), places: () => this._wirePlaces(), threads: () => this._wireQuests(), relations: () => this._wireRelations(),
      calendar: () => this._wireCalendar(), turns: () => this._wireTurns(), journal: () => this._wireJournal(), players: () => this._wirePlayers(), tables: () => this._wireTables(), reference: () => {} })[this._tab]();
  },

  // ── The city and year: read-only text with ✎; inline inputs while editing ──
  _titleHTML() {
    const st = this._d.setting;
    if (this._titleEditing) return `<div class="setting-title-fields">
        <label class="setting-title-field">City <input class="form-input setting-city-input" id="setting-name" value="${escHtml(st.name)}" maxlength="120" aria-label="City"></label>
        <label class="setting-title-field">Year <input class="form-input setting-year-input" id="setting-year" value="${escHtml(st.year)}" maxlength="40" placeholder="1999" aria-label="Year"></label>
        <button class="btn-secondary btn-sm setting-title-done" id="setting-title-done">Done</button>
      </div>`;
    return `<h2 class="setting-title-text"><span class="setting-city-text" id="setting-name-text">${escHtml(st.name)}</span>${st.year ? ` <span class="setting-year-text" id="setting-year-text">${escHtml(st.year)}</span>` : ''}</h2>
      <button class="btn-ghost btn-sm setting-title-edit" id="setting-title-edit" title="Edit the city and year" aria-label="Edit the city and year">✎</button>`;
  },
  _wireTitle() {
    const host = $('#setting-title'); if (!host) return;
    const redraw = focus => { host.innerHTML = this._titleHTML(); this._wireTitle(); if (focus) $(focus)?.focus(); };
    $('#setting-title-edit')?.addEventListener('click', () => { this._titleEditing = true; redraw('#setting-name'); $('#setting-name')?.select(); });
    if (!this._titleEditing) return;
    const saveField = (id, key) => $(id)?.addEventListener('change', e => {
      const v = e.target.value.trim();
      if (key === 'name' && !v) { e.target.value = this._d.setting.name; toast('The setting needs a name.', 'error'); return; }
      this._titleSaving = (async () => {
        try {
          const s = await this._api('PUT', `/api/living-settings/${this._c.id}`, { [key]: v });
          this._d.setting = { ...this._d.setting, name: s.name, year: s.year }; this._c = this._d.setting;
          toast('Saved', 'success');
        } catch (err) { toast(err.message, 'error'); }
      })();
    });
    saveField('#setting-name', 'name');
    saveField('#setting-year', 'year');
    const done = async () => { await this._titleSaving; this._titleEditing = false; redraw('#setting-title-edit'); };
    $('#setting-title-done')?.addEventListener('click', done);
    $$('#setting-name, #setting-year').forEach(el => el.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); el.blur(); done(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this._titleEditing = false; redraw('#setting-title-edit'); }
    }));
  },

  // Sourcebook reference in an editor: folded away, open by default on wide screens
  _refDetails(summary, html) {
    const open = window.matchMedia?.('(min-width: 901px)').matches;
    return `<details class="setting-ref-details"${open ? ' open' : ''}><summary>${escHtml(summary)}</summary>${html}</details>`;
  },
  // A cast or place modal's Delete sits in the modal's footer, apart from Save
  // and Cancel. It is taken out again when the modal closes.
  _modalDelete(id, label) {
    const foot = $('.modal-footer'); if (!foot) return null;
    foot.querySelector('.setting-modal-delete')?.remove();
    foot.insertAdjacentHTML('afterbegin', `<button class="btn-danger setting-modal-delete" id="${id}">${escHtml(label)}</button>`);
    if (!this._modalObs) {
      this._modalObs = new MutationObserver(() => { if ($('#modal-overlay')?.style.display === 'none') $('.modal-footer .setting-modal-delete')?.remove(); });
      this._modalObs.observe($('#modal-overlay'), { attributes: true, attributeFilter: ['style'] });
    }
    return $('#' + id);
  },

  // ── Shared bits ────────────────────────────────────────────────────────────
  // A clickable dot track. Clicking the filled top dot steps down (to `min`).
  _dotsInput(name, val, min, max, title = '') {
    let h = `<span class="dots setting-dots" data-name="${name}" data-min="${min}" data-max="${max}" data-val="${val}"${title ? ` title="${escHtml(title)}"` : ''} role="slider" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${val}" tabindex="0">`;
    for (let i = 1; i <= max; i++) h += `<span class="dot ${i <= val ? 'filled' : ''}" data-v="${i}"></span>`;
    return h + '</span>';
  },
  _wireDots(root, onChange) {
    $$('.setting-dots', root).forEach(el => {
      const set = v => {
        v = Math.max(+el.dataset.min, Math.min(+el.dataset.max, v));
        el.dataset.val = v; el.setAttribute('aria-valuenow', v);
        $$('.dot', el).forEach(d => d.classList.toggle('filled', +d.dataset.v <= v));
        onChange?.(el.dataset.name, v);
      };
      el.addEventListener('click', e => {
        const d = e.target.closest('.dot'); if (!d) return;
        const v = +d.dataset.v; set(+el.dataset.val === v ? v - 1 : v);
      });
      el.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); set(+el.dataset.val + 1); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); set(+el.dataset.val - 1); }
      });
    });
  },
  _pips(n, max, cls = '') {
    return `<span class="setting-pips ${cls}">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  },
  _signed(n) { return n > 0 ? '+' + n : String(n); },
  _relClass(v) { return v > 0 ? 'setting-rel-pos' : v < 0 ? 'setting-rel-neg' : 'setting-rel-zero'; },
  _lineSelect(id, value) {
    return `<select class="form-input" id="${id}">${SettingData.LINE_ORDER.map(l => `<option value="${l}"${l === value ? ' selected' : ''}>${this._lineLabel(l)}</option>`).join('')}</select>`;
  },
  // The best three Asset + Method pools, for the faction list and editor
  _topPools(f, n = 3) {
    const out = [];
    for (const a of SettingData.ASSET_ORDER) for (const m of SettingData.METHOD_ORDER) {
      if (!f.methods[m]) continue;
      out.push({ a, m, dice: f.assets[a] + f.methods[m] });
    }
    return out.sort((x, y) => y.dice - x.dice).slice(0, n);
  },
  _poolText(p) { return `${SettingData.ASSETS[p.a].label} + ${SettingData.METHODS[p.m].label} ${p.dice}`; },

  // ── Factions tab ───────────────────────────────────────────────────────────
  _factionsHTML() {
    const F = this._filter, q = F.q.trim().toLowerCase();
    const all = this._d.factions;
    const visible = f => (F.archived || !f.archived) && (!F.line || f.line === F.line) && (!q || (f.name + ' ' + f.kind).toLowerCase().includes(q));
    const shown = all.filter(visible);
    const ids = new Set(shown.map(f => f.id));
    // Nest children under a visible parent; orphans of the filter sit at the top level
    const kids = id => shown.filter(f => f.parent_id === id);
    const roots = shown.filter(f => !f.parent_id || !ids.has(f.parent_id));
    const row = (f, depth) => `${this._factionRowHTML(f, depth)}${kids(f.id).map(k => row(k, depth + 1)).join('')}`;
    const groups = SettingData.LINE_ORDER.map(l => {
      const rs = roots.filter(f => f.line === l);
      return rs.length ? `<div class="setting-group"><div class="ornate-divider">— ${this._lineLabel(l)} —</div>${rs.map(f => row(f, 0)).join('')}</div>` : '';
    }).join('');
    const ro = this._ro();
    return `
      <div class="setting-toolbar">
        <div class="setting-chips">
          <button class="setting-chip${!F.line ? ' active' : ''}" data-line="">All</button>
          ${SettingData.LINE_ORDER.filter(l => F.line === l || all.some(f => f.line === l && (F.archived || !f.archived))).map(l => `<button class="setting-chip${F.line === l ? ' active' : ''}" data-line="${l}">${this._lineLabel(l)}</button>`).join('')}
        </div>
        <input type="search" class="form-input setting-search" id="setting-fq" placeholder="Search factions" value="${escHtml(F.q)}">
        <label class="setting-check"><input type="checkbox" id="setting-farch"${F.archived ? ' checked' : ''}> Show archived</label>
        ${ro ? '' : `<span class="setting-toolbar-actions">
          <button class="btn-primary btn-sm" id="btn-faction-template">+ From a sourcebook</button>
          <button class="btn-secondary btn-sm" id="btn-faction-blank">+ Blank faction</button></span>`}
      </div>
      ${groups || `<div class="chronicle-empty-state setting-empty">
        ${all.length ? 'No factions match.' : `<p><strong>No factions yet.</strong></p>
        <p>Start from one of 409 sourcebook templates (Mage, Vampire, Werewolf, Changeling, Wraith, hunters and mortal institutions), or build one from scratch.</p>
        ${ro ? '' : '<p><button class="btn-primary btn-sm" id="btn-empty-wizard">Build the city with the wizard</button></p>'}`}
      </div>`}`;
  },

  _factionRowHTML(f, depth) {
    const leader = f.leader_cast_id && this._castMember(f.leader_cast_id);
    const members = this._d.cast.filter(k => k.faction_id === f.id).length;
    const top = this._topPools(f, 1)[0];
    const maxSt = SettingData.maxStability(f.tier);
    return `<button class="setting-faction-row${f.archived ? ' archived' : ''}" data-fid="${f.id}" style="--depth:${depth}">
      <span class="setting-faction-name">${this._glyph(f.line)} <strong>${escHtml(f.name)}</strong>
        ${f.kind ? `<span class="setting-kind">${escHtml(f.kind)}</span>` : ''}${f.archived ? '<span class="setting-kind">archived</span>' : ''}</span>
      <span class="setting-faction-stats">
        <span title="Tier ${f.tier}: ${escHtml(SettingData.TIER.levels[f.tier - 1])}">Tier ${this._pips(f.tier, 5)}</span>
        <span title="Stability ${f.stability} of ${maxSt}">Stab <b>${f.stability}</b>/${maxSt}</span>
        <span title="Exposure (${escHtml(SettingData.LINES[f.line]?.exposure || '')})">Exp <b>${f.exposure}</b></span>
        ${top ? `<span class="setting-best" title="Best pool">${escHtml(this._poolText(top))}</span>` : ''}
        <span class="${this._relClass(f.pc_standing)}" title="Standing with the players' group">PCs ${this._signed(f.pc_standing)}</span>
        ${leader ? `<span title="Leader">♛ ${escHtml(leader.name)}</span>` : ''}
        ${members ? `<span title="Cast members">${members} cast</span>` : ''}
        ${(() => { const n = this._d.goals.filter(g => g.faction_id === f.id && g.status === 'active').length; return n ? `<span title="Active goals">${n} goal${n > 1 ? 's' : ''}</span>` : ''; })()}
      </span>
    </button>`;
  },

  _wireFactions() {
    $('#btn-empty-wizard')?.addEventListener('click', () => SettingWizard.open(this._c.id, { from: this._from }));
    $$('.setting-chip[data-line]').forEach(b => b.addEventListener('click', () => { this._filter.line = b.dataset.line; this._render(); }));
    const q = $('#setting-fq');
    q?.addEventListener('input', () => {
      this._filter.q = q.value; const pos = q.selectionStart;
      $('#setting-body').innerHTML = this._factionsHTML(); this._wireFactions();
      const n = $('#setting-fq'); n.focus(); n.setSelectionRange(pos, pos);
    });
    $('#setting-farch')?.addEventListener('change', e => { this._filter.archived = e.target.checked; this._render(); });
    $('#btn-faction-blank')?.addEventListener('click', () => this._editFaction(null));
    $('#btn-faction-template')?.addEventListener('click', () => this._templatePicker());
    $$('.setting-faction-row').forEach(b => b.addEventListener('click', () => this._editFaction(+b.dataset.fid)));
  },

  // ── Template picker ────────────────────────────────────────────────────────
  // The city wizard's card browser: a tab per game line (the lines already in
  // the city first, the rest behind "More lines"), cards grouped under their
  // parent faction, and the picked card's sourcebook entry beside it.
  async _templatePicker(opts = {}) {
    this._modal('Add a faction from the sourcebooks', '<div class="chronicle-loading">Loading templates…</div>', null, 'Add faction', 'btn-primary', 'min(1100px, 100% - 24px)');
    $('#modal-confirm').disabled = true;
    let data;
    try { data = await SettingData.loadTemplates(); }
    catch (err) { $('#modal-body').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    const W = SettingWizard;
    const withTpl = SettingData.LINE_ORDER.filter(l => data.factions.some(t => t.line === l));
    const inPlay = withTpl.filter(l => (opts.lines || []).includes(l) || this._d.factions.some(f => !f.archived && f.line === l));
    const st = { line: (this._filter.line && withTpl.includes(this._filter.line)) ? this._filter.line : (inPlay[0] || withTpl[0]), q: '', pick: null, open: new Set(),
      more: !inPlay.length || (this._filter.line && !inPlay.includes(this._filter.line)) };
    const byId = Object.fromEntries(data.factions.map(t => [t.id, t]));
    const have = new Set(this._d.factions.map(f => f.template_id).filter(Boolean));
    const haveTag = '<span class="wizard-tag wizard-tag-have">in the city</span>';
    const panes = withTpl.map(l => `<div class="wizard-pane" data-line="${l}"${l === st.line ? '' : ' hidden'}>
        <h4 class="wizard-pane-h">${this._glyph(l)} ${escHtml(this._lineLabel(l))}</h4>
        ${W._treeHTML(l, { open: st.open, tags: t => have.has(t.id) ? haveTag : '' })}
      </div>`).join('');
    const tabs = () => {
      const lines = st.more ? [...inPlay, ...withTpl.filter(l => !inPlay.includes(l))] : inPlay;
      return `${lines.map(l => `<button class="setting-tab${l === st.line && !st.q ? ' active' : ''}${inPlay.includes(l) ? '' : ' setting-tpl-other'}" role="tab" aria-selected="${l === st.line && !st.q}" data-tline="${l}">${this._glyph(l)} ${escHtml(this._lineLabel(l))}</button>`).join('')}
        ${st.more || !inPlay.length ? '' : `<button class="setting-tab setting-tpl-more" id="tpl-more" title="Game lines not yet in this city">More lines…</button>`}`;
    };
    $('#modal-body').innerHTML = `
      <div class="setting-tpl setting-tpl-cards">
        <div class="setting-tpl-left">
          <div class="wizard-browse-bar">
            <div class="setting-tabs wizard-linetabs" role="tablist" aria-label="Game lines" id="tpl-tabs">${tabs()}</div>
            <input type="search" class="form-input setting-search" id="tpl-q" placeholder="Search every line" aria-label="Search the sourcebooks">
          </div>
          <div class="wizard-panes setting-tpl-list" id="tpl-list">${panes}</div>
          <p class="setting-hint" id="tpl-none" hidden>No templates match.</p>
        </div>
        <div class="setting-tpl-preview" id="tpl-preview"><p class="chronicle-empty-state">Pick a faction to see what it brings.</p></div>
      </div>`;
    const list = $('#tpl-list');
    W._wireFolds(list, st.open);
    // Its parts not yet in the city, parents before children
    const missingBelow = id => W._tplBelow(id).filter(k => !have.has(k.id));
    const filter = () => {
      $('#tpl-none').hidden = W._treeFilter(list, st.q, st.open, st.line);
      $('#tpl-tabs').innerHTML = tabs(); wireTabs();
    };
    const wireTabs = () => {
      $$('[data-tline]').forEach(b => b.addEventListener('click', () => { st.line = b.dataset.tline; st.q = ''; $('#tpl-q').value = ''; filter(); list.scrollTop = 0; }));
      $('#tpl-more')?.addEventListener('click', () => { st.more = true; filter(); });
    };
    $$('.wizard-card', list).forEach(c => c.addEventListener('click', () => {
      st.pick = c.dataset.tid;
      $$('.wizard-card', list).forEach(x => { const on = x === c; x.classList.toggle('picked', on); x.setAttribute('aria-pressed', String(on)); });
      const pv = $('#tpl-preview');
      const more = missingBelow(st.pick);
      pv.innerHTML = `<button type="button" class="btn-ghost btn-sm setting-tpl-back" id="tpl-back">← All factions</button>
        ${more.length ? `<label class="setting-tpl-with"><input type="checkbox" id="tpl-with"> Also add the ${more.length} faction${more.length === 1 ? '' : 's'} inside it${more.length < W._tplBelow(st.pick).length ? ' not yet in the city' : ''}</label>` : ''}
        ${this._templateRefHTML(byId[st.pick], true)}`;
      pv.scrollTop = 0;
      $('#modal-confirm').disabled = false;
      // One column: the preview takes the list's place, with a way back to the same spot
      if (window.matchMedia('(max-width: 900px)').matches) {
        $('.setting-tpl-cards').classList.add('showing-preview');
        pv.scrollIntoView({ block: 'start' });
        $('#tpl-back').focus({ preventScroll: true });
      }
      $('#tpl-back').addEventListener('click', () => {
        $('.setting-tpl-cards').classList.remove('showing-preview');
        c.scrollIntoView({ block: 'center' });
        c.focus({ preventScroll: true });
      });
    }));
    $('#tpl-q').addEventListener('input', e => { st.q = e.target.value; filter(); });
    wireTabs();
    $('#modal-confirm').onclick = async () => {
      const t = byId[st.pick]; if (!t) return;
      const withParts = $('#tpl-with')?.checked ? missingBelow(t.id) : [];
      $('#modal-confirm').disabled = true;
      try {
        // Each new faction joins the local list so the next finds its parent
        const add = async tt => { const x = await this._api('POST', `${this._base()}/factions`, this._fromTemplate(tt)); this._d.factions.push(x); return x; };
        const f = await add(t);
        App.closeModal();
        const made = [[f, t]];
        for (const k of withParts) { try { made.push([await add(k), k]); } catch { /* skip one that fails */ } }
        let moved = 0;
        for (const [x, tt] of made) moved += await this._adoptUnder(x, tt);
        const parts = made.length - 1;
        toast(`${f.name} added${parts ? ` with ${parts} faction${parts === 1 ? '' : 's'} inside it` : ''}${moved ? `; ${moved} already here moved inside` : ''}`);
        await this._reload();
        // From the map: stay on it, with the new faction picked; elsewhere, its editor
        if (this._tab === 'web' && !this._view) { const W = this._webState(); W.sel = { type: 'node', key: WebModel.key('faction', f.id) }; W.panel = null; this._render(); this._webCenterOn?.(W.sel.key); }
        else this._editFaction(f.id);
      } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
    };
  },
  // The faction made from a template, if the setting has one
  _factionOfTemplate(tid) { const t = SettingData.template(tid); return t ? this._d.factions.find(f => SettingData.template(f.template_id)?.id === t.id) || null : null; },
  // Body for a new faction built from a template. It goes inside the nearest
  // of the template's ancestors the setting already has (its parent, or the
  // parent's parent when the parent isn't here)
  _fromTemplate(t) {
    const parent = SettingData.ancestors(t.id).map(id => this._factionOfTemplate(id)).find(Boolean);
    const [lo, hi] = t.tier_range;
    return {
      name: t.name, line: t.line, kind: t.kind, template_id: t.id,
      tier: Math.round((lo + hi) / 2), assets: t.assets, methods: t.methods,
      parent_id: parent ? parent.id : null,
      description: t.local_presence || t.summary,
    };
  },

  // Factions already here that belong under a newly added one (by their
  // templates) and were sitting with its parent or loose move inside it
  async _adoptUnder(f, t) {
    let n = 0;
    for (const x of this._d.factions) {
      const chain = SettingData.ancestors(x.template_id);
      if (x.id === f.id || x.parent_id === f.id || !chain.includes(t.id)) continue;
      // Only from where the sourcebooks would have put it (loose, or inside
      // one of its template ancestors), never from a place chosen by hand…
      const auto = !x.parent_id || chain.some(id => this._factionOfTemplate(id)?.id === x.parent_id);
      // …and only if nothing nearer than the new faction holds it
      if (!auto || chain.slice(0, chain.indexOf(t.id)).some(id => this._factionOfTemplate(id))) continue;
      try { await this._api('PUT', `${this._base()}/factions/${x.id}`, { parent_id: f.id }); x.parent_id = f.id; n++; } catch { /* leave it where it is */ }
    }
    return n;
  },

  // Sourcebook reference for a template: used by the picker and the editor
  _templateRefHTML(t, withStats) {
    const T = this._d && SettingData._templates;
    const pname = id => T?.factions.find(x => x.id === id)?.name || id;
    const pools = withStats ? this._topPools(t) : [];
    return `<div class="setting-ref">
      <h4>${this._glyph(t.line)} ${escHtml(t.name)} <span class="setting-kind">${escHtml(t.kind)}</span></h4>
      ${t.page ? `<div class="setting-ref-page">${escHtml(t.page)}</div>` : ''}
      ${t.era_note ? `<div class="setting-era-note"><strong>Era:</strong> ${escHtml(t.era_note)}</div>` : ''}
      <p>${escHtml(t.summary)}</p>
      ${t.local_presence ? `<h5>In one city</h5><p>${escHtml(t.local_presence)}</p>` : ''}
      ${withStats ? `<h5>Suggested stats</h5>
        <div class="setting-ref-stats">
          <span>Tier ${t.tier_range[0] === t.tier_range[1] ? t.tier_range[0] : t.tier_range.join('–')}</span>
          ${SettingData.ASSET_ORDER.map(a => `<span>${SettingData.ASSETS[a].label} ${t.assets[a]}</span>`).join('')}
        </div>
        <div class="setting-ref-stats">${SettingData.METHOD_ORDER.map(m => `<span>${SettingData.METHODS[m].label} ${t.methods[m]}</span>`).join('')}</div>
        ${pools.length ? `<div class="setting-ref-stats">Best pools: ${pools.map(p => escHtml(this._poolText(p))).join(' · ')}</div>` : ''}
        ${t.stat_rationale ? `<p class="setting-ref-why">${escHtml(t.stat_rationale)}</p>` : ''}` : ''}
      ${t.leader_titles.length ? `<h5>Leader titles</h5><p>${t.leader_titles.map(escHtml).join(' · ')}</p>` : ''}
      ${t.roles.length ? `<h5>Roles</h5><ul>${t.roles.map(r => `<li><strong>${escHtml(r.title)}</strong>${r.what ? ' — ' + escHtml(r.what) : ''}</li>`).join('')}</ul>` : ''}
      ${t.goal_ideas.length ? `<h5>Goal ideas${t.goal_ideas_inherited ? ' <span class="setting-kind">from the parent faction</span>' : ''}</h5>
        <ul>${t.goal_ideas.map(g => `<li><strong>${escHtml(g.title)}</strong> <span class="setting-kind">${escHtml(g.scope)}${g.asset ? ' · ' + escHtml(SettingData.ASSETS[g.asset]?.label || g.asset) + ' + ' + escHtml(SettingData.METHODS[g.method]?.label || g.method) : ''}</span>${g.description ? '<br>' + escHtml(g.description) : ''}</li>`).join('')}</ul>` : ''}
      ${t.allies.length ? `<h5>Allies</h5><p>${t.allies.map(a => escHtml(pname(a))).join(' · ')}</p>` : ''}
      ${t.enemies.length ? `<h5>Enemies</h5><p>${t.enemies.map(a => escHtml(pname(a))).join(' · ')}</p>` : ''}
    </div>`;
  },

  // ── Faction editor ─────────────────────────────────────────────────────────
  _editFaction(id) {
    const f = id ? this._faction(id) : null;
    const blank = { id: null, name: '', line: this._filter.line || 'mage', kind: '', template_id: '', parent_id: null, tier: 1,
      assets: Object.fromEntries(SettingData.ASSET_ORDER.map(a => [a, 1])),
      methods: Object.fromEntries(SettingData.METHOD_ORDER.map(m => [m, 0])),
      stability: 5, exposure: 0, pc_standing: 0, leader_cast_id: null, description: '', public_text: '', notes: '', archived: 0 };
    const src = f || blank;
    this._view = { kind: 'faction', id: f ? f.id : null,
      draft: { ...src, assets: { ...src.assets }, methods: { ...src.methods } } };
    this._editorStep();
    this._render();
    window.scrollTo(0, 0);
  },

  // Factions that may become this one's parent: not itself and not its descendants
  _parentOptions(id) {
    const banned = new Set(id ? [id] : []);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this._d.factions) if (f.parent_id && banned.has(f.parent_id) && !banned.has(f.id)) { banned.add(f.id); grew = true; }
    }
    return this._d.factions.filter(f => !banned.has(f.id));
  },

  _factionEditorHTML() {
    const v = this._view, f = v.draft, ro = this._ro();
    const tpl = f.template_id ? SettingData.template(f.template_id) : null;
    const members = v.id ? this._d.cast.filter(k => k.faction_id === v.id) : [];
    const others = this._d.cast.filter(k => k.faction_id !== v.id);
    const rels = v.id ? this._d.relations.filter(r => r.faction_a === v.id || r.faction_b === v.id) : [];
    const maxSt = SettingData.maxStability(f.tier);
    const A = SettingData.ASSETS, M = SettingData.METHODS;
    const traitRow = (group, key, doc, min) => `
      <div class="setting-trait">
        <button type="button" class="setting-trait-label" data-doc="${group}:${key}" title="${escHtml(doc.short)}">${doc.label}</button>
        ${this._dotsInput(`${group}.${key}`, f[group][key], min, 5)}
      </div>`;
    return `
      <div class="setting-editor">
        <div class="setting-editor-main">
          <div class="setting-editor-head">
            <h3>${v.id ? escHtml(f.name || 'Faction') : 'New faction'}</h3>
            ${tpl ? `<span class="setting-kind">from ${escHtml(tpl.name)}${tpl.page ? ' · ' + escHtml(tpl.page) : ''}</span>` : ''}
          </div>
          <div class="setting-form-grid">
            <label>Name<input class="form-input" id="sf-name" maxlength="120" value="${escHtml(f.name)}"></label>
            <label>Game line${this._lineSelect('sf-line', f.line)}</label>
            <label>Kind<input class="form-input" id="sf-kind" maxlength="60" value="${escHtml(f.kind)}" placeholder="sect, clan, tribe, Convention, cell…"></label>
            <label>Part of
              <select class="form-input" id="sf-parent"><option value="">— Independent —</option>
                ${this._parentOptions(v.id).map(p => `<option value="${p.id}"${p.id === f.parent_id ? ' selected' : ''}>${escHtml(p.name)}</option>`).join('')}
              </select>
              ${tpl?.alt_parents ? `<small class="setting-hint">Era-dependent: ${tpl.alt_parents.map(p => escHtml(SettingData.template(p)?.name || p)).join(' or ')}</small>` : ''}
            </label>
          </div>

          <div class="setting-trackrow">
            <div><div class="chronicle-info-label">${this._rule('tier', 'Tier')}</div>${this._dotsInput('tier', f.tier, 1, 5)}
              <small class="setting-hint" id="sf-tier-hint">${escHtml(SettingData.TIER.levels[f.tier - 1])}</small></div>
            <div><div class="chronicle-info-label">${this._rule('stability', 'Stability')}</div><span id="sf-stab-wrap">${this._dotsInput('stability', Math.min(f.stability, maxSt), 0, maxSt)}</span>
              <small class="setting-hint">Cohesion. Max 4 + Tier.</small></div>
            <div><div class="chronicle-info-label">${this._rule('exposure', 'Exposure')}</div>${this._dotsInput('exposure', f.exposure, 0, 10)}
              <small class="setting-hint">${escHtml(SettingData.LINES[f.line]?.exposure || '')}</small></div>
            <div><div class="chronicle-info-label">${this._rule('standing-with-the-pcs', 'Standing with the PCs')}</div>
              <select class="form-input" id="sf-standing">${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === f.pc_standing ? ' selected' : ''}>${this._signed(n)} ${SettingData.STANDING[n]}</option>`).join('')}</select></div>
          </div>

          <div class="setting-traits">
            <div><div class="ornate-divider">— ${this._rule('assets', 'Assets')} —</div>${SettingData.ASSET_ORDER.map(a => traitRow('assets', a, A[a], 1)).join('')}</div>
            <div><div class="ornate-divider">— ${this._rule('methods', 'Methods')} —</div>${SettingData.METHOD_ORDER.map(m => traitRow('methods', m, M[m], 0)).join('')}</div>
          </div>
          <div class="setting-pools" id="sf-pools"></div>
          <div class="setting-doc" id="sf-doc" hidden></div>

          <label class="setting-block">Leader
            <select class="form-input" id="sf-leader"><option value="">— None —</option>
              ${members.length ? `<optgroup label="Members">${members.map(k => `<option value="${k.id}"${k.id === f.leader_cast_id ? ' selected' : ''}>${escHtml(k.name)}${k.role ? ' — ' + escHtml(k.role) : ''}</option>`).join('')}</optgroup>` : ''}
              ${others.length ? `<optgroup label="Other cast">${others.map(k => `<option value="${k.id}"${k.id === f.leader_cast_id ? ' selected' : ''}>${escHtml(k.name)}</option>`).join('')}</optgroup>` : ''}
            </select></label>
          <label class="setting-block">Description <small class="setting-hint">Storyteller only. What this faction looks like in your city.</small>
            <textarea class="form-input" id="sf-desc" rows="4">${escHtml(f.description)}</textarea></label>
          <label class="setting-block">Player-facing text <small class="setting-hint">What players see once you reveal this faction. Never your notes, stats or members.</small>
            <textarea class="form-input" id="sf-public" rows="3">${escHtml(f.public_text)}</textarea></label>
          ${this._revealHTML('faction', v.id)}
          <label class="setting-block">Secret notes <small class="setting-hint">Storyteller only, always.</small>
            <textarea class="form-input" id="sf-notes" rows="3">${escHtml(f.notes)}</textarea></label>
          ${v.id ? `<label class="setting-check"><input type="checkbox" id="sf-archived"${f.archived ? ' checked' : ''}> Archived (destroyed, dissolved or left the city)</label>` : ''}

          ${ro ? '' : `<div class="setting-editor-actions setting-editor-bar">
            <button class="btn-primary" id="sf-save">${v.id ? 'Save' : 'Create faction'}</button>
            <button class="btn-ghost" id="sf-cancel">Cancel</button>
            ${v.id ? '<button class="btn-danger" id="sf-delete">Delete</button>' : ''}
          </div>`}
        </div>

        <aside class="setting-editor-side">
          ${v.id ? `<div class="setting-side-block"><div class="chronicle-info-label">${this._rule('faction-goals', 'Goals')}</div>
            ${this._d.goals.filter(g => g.faction_id === v.id).map(g => `<button class="setting-side-goal" data-gid="${g.id}">${this._clock(g.progress, g.target, 22)}
              <span>${escHtml(g.title)}</span><span class="setting-kind">${g.status === 'active' ? g.progress + '/' + g.target : escHtml(this._statusLabel(g.status))}</span></button>`).join('') || '<p class="setting-hint">No goals yet.</p>'}
            ${ro ? '' : '<button class="btn-ghost btn-sm" id="sf-add-goal">+ Goal</button>'}</div>` : ''}
          ${v.id ? this._factionPlacesHTML(v.id) : ''}
          ${v.id ? `<div class="setting-side-block"><div class="chronicle-info-label">Cast (${members.length})</div>
            ${members.map(k => `<div class="setting-side-row"><span>${escHtml(k.name)}</span><span class="setting-kind">${escHtml(k.role)}${k.status !== 'active' ? ' · ' + escHtml(k.status) : ''}</span></div>`).join('') || '<p class="setting-hint">No one yet.</p>'}
            ${ro ? '' : '<button class="btn-ghost btn-sm" id="sf-add-cast">+ Add cast member</button>'}</div>
          <div class="setting-side-block"><div class="chronicle-info-label">${this._rule('relations', 'Relations')}</div>
            ${rels.map(r => { const o = this._faction(r.faction_a === v.id ? r.faction_b : r.faction_a);
              return `<div class="setting-side-row"><span>${escHtml(o?.name || '?')}</span><span class="${this._relClass(r.value)}">${this._signed(r.value)} ${SettingData.RELATION[r.value]}</span></div>`; }).join('') || '<p class="setting-hint">None set. Use the Relations tab.</p>'}</div>` : ''}
          ${tpl ? `<div class="setting-side-block">${this._refDetails(`Sourcebook: ${tpl.name}`, this._templateRefHTML(tpl, true))}</div>`
            : f.template_id ? '<p class="setting-hint">Loading the sourcebook reference…</p>' : ''}
        </aside>
      </div>`;
  },

  _renderPools() {
    const f = this._view.draft, el = $('#sf-pools'); if (!el) return;
    const pools = this._topPools(f);
    el.innerHTML = pools.length ? `<span class="chronicle-info-label">${this._rule('dice-pool', 'Best pools')}</span> ${pools.map(p => `<span class="setting-pool">${escHtml(this._poolText(p))}</span>`).join('')}`
      : '<span class="setting-hint">Give the faction at least one Method to see its dice pools.</span>';
  },

  _showDoc(key) {
    const [group, k] = key.split(':'), el = $('#sf-doc');
    if (!el) return;
    if (el.dataset.key === key && !el.hidden) { el.hidden = true; return; }
    el.dataset.key = key; el.hidden = false;
    el.innerHTML = group === 'assets' ? this._assetDocHTML(k) : this._methodDocHTML(k);
  },
  _assetDocHTML(k) {
    const a = SettingData.ASSETS[k];
    return `<h4>${this._rule(k, a.label)}</h4><p>${escHtml(a.short)}</p>
      <ol class="setting-levels">${a.levels.map(l => `<li>${escHtml(l)}</li>`).join('')}</ol>
      <dl class="setting-lines">${Object.entries(a.lines).map(([l, t]) => `<dt>${this._lineLabel(l)}</dt><dd>${escHtml(t)}</dd>`).join('')}</dl>
      <p class="setting-hint">${escHtml(a.tables)}</p>`;
  },
  _methodDocHTML(k) {
    const m = SettingData.METHODS[k];
    return `<h4>${this._rule(k, m.label)}</h4><p>${escHtml(m.short)}</p><p>${escHtml(m.notes)}</p>
      <p class="setting-hint">Signature for: ${escHtml(m.signature)}</p>`;
  },

  _wireFactionEditor() {
    const v = this._view, f = v.draft;
    this._renderPools();
    this._wireReveal();
    const onDots = (name, val) => {
      if (name.includes('.')) { const [g, k] = name.split('.'); f[g][k] = val; this._renderPools(); return; }
      f[name] = val;
      if (name === 'tier') {
        $('#sf-tier-hint').textContent = SettingData.TIER.levels[val - 1];
        const max = SettingData.maxStability(val);
        f.stability = Math.min(f.stability, max);
        $('#sf-stab-wrap').innerHTML = this._dotsInput('stability', f.stability, 0, max);
        this._wireDots($('#sf-stab-wrap'), onDots);
      }
    };
    this._wireDots($('.setting-editor'), onDots);
    $$('.setting-trait-label').forEach(b => b.addEventListener('click', () => this._showDoc(b.dataset.doc)));
    $('#sf-cancel')?.addEventListener('click', () => this._closeView());
    $('#sf-add-cast')?.addEventListener('click', () => this._editCast(null, v.id));
    $('#sf-add-goal')?.addEventListener('click', () => this._editGoal(null, v.id));
    $('#sf-add-place')?.addEventListener('click', () => this._editPlace(null, v.id));
    $$('.setting-side-place').forEach(b => b.addEventListener('click', () => this._editPlace(+b.dataset.pid)));
    $$('.setting-side-goal').forEach(b => b.addEventListener('click', () => this._editGoal(+b.dataset.gid)));
    $('#sf-save')?.addEventListener('click', async e => {
      const body = {
        name: $('#sf-name').value, line: $('#sf-line').value, kind: $('#sf-kind').value, template_id: f.template_id || '',
        parent_id: $('#sf-parent').value || null, tier: f.tier, stability: f.stability, exposure: f.exposure,
        pc_standing: +$('#sf-standing').value, assets: f.assets, methods: f.methods,
        leader_cast_id: $('#sf-leader').value || null,
        description: $('#sf-desc').value, public_text: $('#sf-public').value, notes: $('#sf-notes').value,
      };
      if ($('#sf-archived')) body.archived = $('#sf-archived').checked;
      e.target.disabled = true;
      try {
        const saved = v.id ? await this._api('PUT', `${this._base()}/factions/${v.id}`, body)
          : await this._api('POST', `${this._base()}/factions`, body);
        await this._reload();
        toast('Faction saved');
        this._editFaction(saved.id);
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    });
    $('#sf-delete')?.addEventListener('click', () => {
      this._modal('Delete faction', `<p>Delete <strong>${escHtml(f.name)}</strong>? Its relations go with it. Cast members and sub-factions are kept but left unattached.</p>
        <p class="setting-hint">To keep its history, archive it instead.</p>`, async () => {
        try {
          await this._api('DELETE', `${this._base()}/factions/${v.id}`);
          App.closeModal(); await this._reload(); this._closeView(); toast('Faction deleted');
        } catch (err) { toast(err.message, 'error'); }
      }, 'Delete', 'btn-danger');
    });
  },

  // ── Cast tab ───────────────────────────────────────────────────────────────
  _castHTML() {
    const F = this._filter, q = F.castQ.trim().toLowerCase(), ro = this._ro();
    const rows = this._d.cast.filter(k =>
      (!F.castFaction || String(k.faction_id || 'none') === F.castFaction) &&
      (!F.castStatus || k.status === F.castStatus) &&
      (!q || (k.name + ' ' + k.role).toLowerCase().includes(q)));
    const fname = id => this._faction(id)?.name || '';
    return `
      <div class="setting-toolbar">
        <select class="form-input setting-select" id="sc-faction"><option value="">All factions</option><option value="none"${F.castFaction === 'none' ? ' selected' : ''}>No faction</option>
          ${this._d.factions.map(f => `<option value="${f.id}"${F.castFaction === String(f.id) ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select>
        <select class="form-input setting-select" id="sc-status"><option value="">Any status</option>
          ${Object.entries(SettingData.CAST_STATUS).map(([k, s]) => `<option value="${k}"${F.castStatus === k ? ' selected' : ''}>${s.label}</option>`).join('')}</select>
        <input type="search" class="form-input setting-search" id="sc-q" placeholder="Search cast" value="${escHtml(F.castQ)}">
        ${ro ? '' : '<span class="setting-toolbar-actions"><button class="btn-primary btn-sm" id="btn-cast-new">+ Cast member</button></span>'}
      </div>
      ${rows.length ? `<div class="setting-cast-list">${rows.map(k => `
        <button class="setting-cast-row status-${escHtml(k.status)}" data-kid="${k.id}">
          <span class="setting-cast-name">${this._glyph(k.line)} <strong>${escHtml(k.name)}</strong>${k.role ? ` <span class="setting-kind">${escHtml(k.role)}</span>` : ''}</span>
          <span class="setting-cast-meta">
            ${k.faction_id ? `<span>${escHtml(fname(k.faction_id))}</span>` : '<span class="setting-hint">no faction</span>'}
            ${k.status !== 'active' ? `<span class="setting-status">${escHtml(SettingData.CAST_STATUS[k.status]?.label || k.status)}</span>` : ''}
            <span class="${this._relClass(k.disposition)}" title="Disposition toward the PCs">PCs ${this._signed(k.disposition)}</span>
            ${k.character_id ? '<span title="Has a full character sheet">📜 sheet</span>' : ''}
          </span>
        </button>`).join('')}</div>`
      : `<div class="chronicle-empty-state setting-empty">${this._d.cast.length ? 'No one matches.' : `<p><strong>No cast yet.</strong></p>
        <p>Cast entries are lightweight NPCs from any game line (a Ventrue primogen, a Garou Warder, a beat cop). Link one to a full NPC sheet when you have one.</p>`}</div>`}`;
  },

  _wireCast() {
    $('#sc-faction').addEventListener('change', e => { this._filter.castFaction = e.target.value; this._render(); });
    $('#sc-status').addEventListener('change', e => { this._filter.castStatus = e.target.value; this._render(); });
    const q = $('#sc-q');
    q.addEventListener('input', () => {
      this._filter.castQ = q.value; const pos = q.selectionStart;
      $('#setting-body').innerHTML = this._castHTML(); this._wireCast();
      const n = $('#sc-q'); n.focus(); n.setSelectionRange(pos, pos);
    });
    $('#btn-cast-new')?.addEventListener('click', () => this._editCast(null));
    $$('.setting-cast-row').forEach(b => b.addEventListener('click', () => this._editCast(+b.dataset.kid)));
  },

  // Role suggestions from the faction's sourcebook template
  _roleSuggestions(factionId) {
    const f = this._faction(factionId), t = f?.template_id && SettingData.template(f.template_id);
    if (!t) return [];
    return [...new Set([...t.leader_titles, ...t.roles.map(r => r.title)])];
  },

  _editCast(id, presetFaction = null) {
    const k = id ? this._castMember(id) : null, ro = this._ro();
    const pf = presetFaction ? this._faction(presetFaction) : null;
    const v = k || { name: '', line: pf?.line || this._filter.line || 'mortal', faction_id: presetFaction, character_id: null, role: '',
      status: 'active', disposition: 0, stats: '', public_text: '', notes: '' };
    const sheets = this._d.npc_sheets;
    this._modal(k ? 'Edit cast member' : 'New cast member', `
      <div class="setting-form-grid">
        <label>Name<input class="form-input" id="sk-name" maxlength="120" value="${escHtml(v.name)}"></label>
        <label>Game line${this._lineSelect('sk-line', v.line)}</label>
        <label>Faction<select class="form-input" id="sk-faction"><option value="">— None —</option>
          ${this._d.factions.map(f => `<option value="${f.id}"${f.id === v.faction_id ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select></label>
        <label>Role or title<input class="form-input" id="sk-role" maxlength="120" list="sk-roles" value="${escHtml(v.role)}" placeholder="Prince, Warder, Deacon…">
          <datalist id="sk-roles"></datalist></label>
        <label>Status<select class="form-input" id="sk-status">${Object.entries(SettingData.CAST_STATUS).map(([s, o]) => `<option value="${s}"${s === v.status ? ' selected' : ''}>${o.label}</option>`).join('')}</select></label>
        <label>Toward the PCs<select class="form-input" id="sk-disp">${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === v.disposition ? ' selected' : ''}>${this._signed(n)} ${SettingData.STANDING[n]}</option>`).join('')}</select></label>
        <label>Full NPC sheet<select class="form-input" id="sk-sheet"><option value="">— None —</option>
          ${sheets.map(s => `<option value="${s.id}"${s.id === v.character_id ? ' selected' : ''}>${escHtml(s.name)}</option>`).join('')}</select>
          ${sheets.length ? '' : '<small class="setting-hint">This chronicle has no NPC sheets yet. Create one from the chronicle page.</small>'}</label>
      </div>
      <label class="setting-block">Stats <small class="setting-hint">Free text: the traits that matter, from the character's own book.</small>
        <textarea class="form-input" id="sk-stats" rows="3" placeholder="Dominate 4, Presence 3, Generation 8…">${escHtml(v.stats)}</textarea></label>
      <label class="setting-block">Player-facing text <small class="setting-hint">Players see name, role, this text and the faction (if they know it).</small><textarea class="form-input" id="sk-public" rows="2">${escHtml(v.public_text)}</textarea></label>
      ${this._revealHTML('cast', k?.id)}
      <label class="setting-block">Secret notes<textarea class="form-input" id="sk-notes" rows="3">${escHtml(v.notes)}</textarea></label>
      ${k?.character_id ? '<div class="setting-modal-extra"><button class="btn-ghost btn-sm" id="sk-open-sheet">Open NPC sheet</button></div>' : ''}`,
      ro ? null : async () => {
        const body = { name: $('#sk-name').value, line: $('#sk-line').value, faction_id: $('#sk-faction').value || null,
          role: $('#sk-role').value, status: $('#sk-status').value, disposition: +$('#sk-disp').value,
          character_id: $('#sk-sheet').value || null, stats: $('#sk-stats').value, public_text: $('#sk-public').value, notes: $('#sk-notes').value };
        $('#modal-confirm').disabled = true;
        try {
          if (k) await this._api('PUT', `${this._base()}/cast/${k.id}`, body);
          else await this._api('POST', `${this._base()}/cast`, body);
          App.closeModal(); await this._reload(); this._render(); toast('Cast saved');
        } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      }, k ? 'Save' : 'Add', 'btn-primary');
    if (ro) $('#modal-confirm').style.display = 'none';
    if (k && !ro) this._modalDelete('sk-delete', 'Delete');
    const fillRoles = () => { $('#sk-roles').innerHTML = this._roleSuggestions(+$('#sk-faction').value).map(r => `<option value="${escHtml(r)}">`).join(''); };
    fillRoles();
    this._wireReveal();
    $('#sk-faction').addEventListener('change', () => {
      fillRoles();
      const f = this._faction(+$('#sk-faction').value);
      if (f && !k && !$('#sk-name').value) $('#sk-line').value = f.line;
    });
    $('#sk-open-sheet')?.addEventListener('click', () => {
      App.closeModal();
      const cid = (this._d.npc_sheets.find(x => x.id === k.character_id) || {}).chronicle_id;
      if (cid) App.viewMemberCharacter(cid, k.character_id); else App.viewCharacter(k.character_id);   // a personal Web's own sheet
    });
    $('#sk-delete')?.addEventListener('click', async () => {
      if (!confirm(`Delete ${k.name}? If they lead a faction, it will be left without a leader.`)) return;
      try { await this._api('DELETE', `${this._base()}/cast/${k.id}`); App.closeModal(); await this._reload(); this._render(); toast('Cast member deleted'); }
      catch (err) { toast(err.message, 'error'); }
    });
  },

  // ── Relations tab ──────────────────────────────────────────────────────────
  _relValue(a, b) {
    const [x, y] = a < b ? [a, b] : [b, a];
    return this._d.relations.find(r => r.faction_a === x && r.faction_b === y) || null;
  },
  _relationsHTML() {
    const F = this._filter;
    const fs = this._d.factions.filter(f => !f.archived && (!F.relLine || f.line === F.relLine));
    const used = new Set(this._d.factions.filter(f => !f.archived).map(f => f.line));
    const chips = `<div class="setting-chips">
      <button class="setting-chip${!F.relLine ? ' active' : ''}" data-rline="">All</button>
      ${SettingData.LINE_ORDER.filter(l => used.has(l) || F.relLine === l).map(l => `<button class="setting-chip${F.relLine === l ? ' active' : ''}" data-rline="${l}">${this._lineLabel(l)}</button>`).join('')}</div>`;
    if (fs.length < 2) return `<div class="setting-toolbar">${chips}</div><div class="chronicle-empty-state setting-empty">Relations need at least two factions${F.relLine ? ' in this game line' : ''}.</div>`;
    return `<div class="setting-toolbar">${chips}<span class="setting-hint setting-rel-hint-mx">Click a cell to set how two factions stand. Relations are mutual.</span>
        <span class="setting-hint setting-rel-hint-seen">Pick a faction to see how it stands with every other. Tap a name to see it from there.</span></div>
      <div class="setting-rel-matrix" id="rel-matrix">${this._relMatrixHTML(fs)}</div>
      <div class="setting-rel-seen" id="rel-seen">${this._relSeenHTML(fs)}</div>
      <div id="rel-notable">${this._relNotableHTML(fs)}</div>`;
  },
  _relMatrixHTML(fs) {
    const cell = (a, b) => {
      if (a.id === b.id) return '<td class="setting-mx-self"></td>';
      const r = this._relValue(a.id, b.id), v = r?.value || 0;
      return `<td><button class="setting-mx-cell ${this._relClass(v)}${r?.note ? ' has-note' : ''}" data-a="${a.id}" data-b="${b.id}"
        title="${escHtml(a.name)} ↔ ${escHtml(b.name)}: ${SettingData.RELATION[v]}${r?.note ? ' — ' + escHtml(r.note) : ''}">${v ? this._signed(v) : '·'}</button></td>`;
    };
    return `<div class="setting-mx-wrap"><table class="setting-mx">
        <thead><tr><th></th>${fs.map((f, i) => `<th title="${escHtml(f.name)}"><span>${i + 1}</span></th>`).join('')}</tr></thead>
        <tbody>${fs.map((a, i) => `<tr><th class="setting-mx-name" title="${escHtml(a.name)}">${i + 1}. ${this._glyph(a.line)} ${escHtml(a.name)}</th>${fs.map(b => cell(a, b)).join('')}</tr>`).join('')}</tbody>
      </table></div>`;
  },
  // Phones: the city wizard's "seen from" list. One faction, and how it stands
  // with each of the others; a name makes that faction the one seen from.
  _relSeenHTML(fs) {
    if (!fs.some(f => f.id === this._relFocus)) this._relFocus = fs[0]?.id ?? null;
    const me = this._faction(this._relFocus); if (!me) return '';
    const others = fs.filter(f => f.id !== me.id).map(f => ({ f, r: this._relValue(me.id, f.id) || { value: 0, note: '' } }))
      .sort((x, y) => (Math.abs(y.r.value) - Math.abs(x.r.value)) || (y.r.value - x.r.value) || (!!y.r.note - !!x.r.note));
    const ro = this._ro();
    return `<div class="wizard-focus">
        <label class="form-label" for="rel-focus">Seen from</label>
        <select class="form-input" id="rel-focus">${fs.map(f => `<option value="${f.id}"${f.id === me.id ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select>
      </div>
      <div class="wizard-rels">${others.map(({ f, r }) => `<div class="wizard-rel" data-other="${f.id}">
        <button type="button" class="wizard-rel-name" data-goto="${f.id}" title="See it from ${escHtml(f.name)}">${this._glyph(f.line)} ${escHtml(f.name)}</button>
        <select class="form-input wizard-rel-v ${this._relClass(r.value)}" data-relv aria-label="${escHtml(me.name)} and ${escHtml(f.name)}"${ro ? ' disabled' : ''}>${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === r.value ? ' selected' : ''}>${this._signed(n)} ${SettingData.RELATION[n]}</option>`).join('')}</select>
        <input class="form-input wizard-rel-note" data-reln value="${escHtml(r.note || '')}" placeholder="Why?" maxlength="2000" aria-label="Why, ${escHtml(f.name)}"${ro ? ' disabled' : ''}>
      </div>`).join('')}</div>`;
  },
  _relNotableHTML(fs) {
    const notable = this._d.relations.filter(r => fs.some(f => f.id === r.faction_a) && fs.some(f => f.id === r.faction_b))
      .sort((x, y) => Math.abs(y.value) - Math.abs(x.value));
    return `<div class="ornate-divider">— Notable relations —</div>
      ${notable.length ? `<div class="setting-rel-list">${notable.map(r => `<button class="setting-rel-row" data-a="${r.faction_a}" data-b="${r.faction_b}">
        <span>${escHtml(this._faction(r.faction_a)?.name)} ↔ ${escHtml(this._faction(r.faction_b)?.name)}</span>
        <span class="${this._relClass(r.value)}">${this._signed(r.value)} ${SettingData.RELATION[r.value]}</span>
        ${r.note ? `<span class="setting-hint">${escHtml(r.note)}</span>` : ''}</button>`).join('')}</div>`
        : '<p class="setting-hint">Every pair is neutral so far.</p>'}`;
  },
  _wireRelations() {
    $$('.setting-chip[data-rline]').forEach(b => b.addEventListener('click', () => { this._filter.relLine = b.dataset.rline; this._render(); }));
    this._wireRelCells();
    this._wireRelSeen();
  },
  _wireRelCells() {
    $$('.setting-mx-cell, .setting-rel-row').forEach(b => b.addEventListener('click', () => this._editRelation(+b.dataset.a, +b.dataset.b)));
  },
  _relShown() { const F = this._filter; return this._d.factions.filter(f => !f.archived && (!F.relLine || f.line === F.relLine)); },
  _wireRelSeen() {
    const host = $('#rel-seen'); if (!host) return;
    const focus = id => {
      this._relFocus = id; host.innerHTML = this._relSeenHTML(this._relShown()); this._wireRelSeen();
      $('#rel-focus')?.focus();
    };
    $('#rel-focus')?.addEventListener('change', e => focus(+e.target.value));
    const me = this._relFocus;
    $$('.wizard-rel', host).forEach(row => {
      const other = +row.dataset.other, v = $('[data-relv]', row), n = $('[data-reln]', row);
      $('[data-goto]', row).addEventListener('click', () => focus(other));
      const save = async () => {
        try {
          const r = await this._api('PUT', `${this._base()}/relations`, { a: me, b: other, value: +v.value, note: n.value });
          this._d.relations = this._d.relations.filter(x => !(x.faction_a === r.faction_a && x.faction_b === r.faction_b));
          if (r.value || r.note.trim()) this._d.relations.push({ ...r, setting_id: this._c.id });
          v.className = `form-input wizard-rel-v ${this._relClass(+v.value)}`;
          // The matrix and the notable list follow; the list being edited keeps its order
          const fs = this._relShown();
          $('#rel-matrix').innerHTML = this._relMatrixHTML(fs);
          $('#rel-notable').innerHTML = this._relNotableHTML(fs);
          this._wireRelCells();
          const c = $('.setting-tab[data-tab="relations"] .setting-count'); if (c) c.textContent = this._d.relations.length;
          toast('Saved', 'success');
        } catch (err) { toast(err.message, 'error'); }
      };
      v.addEventListener('change', save);
      n.addEventListener('change', save);
    });
  },
  _editRelation(a, b) {
    const fa = this._faction(a), fb = this._faction(b), r = this._relValue(a, b), ro = this._ro();
    this._modal(`${fa.name} ↔ ${fb.name}`, `
      <label class="setting-block">How they stand
        <select class="form-input" id="sr-value">${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === (r?.value || 0) ? ' selected' : ''}>${this._signed(n)} ${SettingData.RELATION[n]}</option>`).join('')}</select></label>
      <label class="setting-block">Why <small class="setting-hint">Storyteller only.</small>
        <textarea class="form-input" id="sr-note" rows="3" maxlength="2000">${escHtml(r?.note || '')}</textarea></label>`,
      ro ? null : async () => {
        $('#modal-confirm').disabled = true;
        try {
          await this._api('PUT', `${this._base()}/relations`, { a, b, value: +$('#sr-value').value, note: $('#sr-note').value });
          App.closeModal(); await this._reload(); this._render();
        } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      }, 'Save', 'btn-primary');
    if (ro) $('#modal-confirm').style.display = 'none';
  },

  // ── Reference tab ──────────────────────────────────────────────────────────
  _referenceHTML() {
    const T = SettingData.TIER;
    const more = [['faction-rules', 'Overview'], ['stability', 'Stability'], ['exposure', 'Exposure'], ['standing-with-the-pcs', 'Standing with the PCs'], ['relations', 'Relations'],
      ['faction-goals', 'Goals'], ['goal-scope', 'Scope'], ['dice-pool', 'Dice pool'], ['difficulty', 'Difficulty'], ['allies', 'Allied factions'], ['consequences', 'Consequences'],
      ['places', 'Places and holdings'], ['turns', 'Turns'], ['downtime-actions', 'Downtime actions']];
    return `<div class="setting-reference">
      <p class="setting-rule-more"><span class="chronicle-info-label">In the encyclopedia</span> ${more.map(([id, t]) => this._rule(id, t)).join(' ')}</p>
      <p>A faction rolls <strong>Asset + Method</strong> (plus up to two dice from NPCs assigned to the goal) against difficulty 6.
        The Asset is what it brings to bear; the Method is how it goes about it. <em>The Camarilla leans on City Hall</em> is Influence + Politics.
        <em>The Camarilla has a journalist disappeared</em> is Might + Stealth.</p>
      <h3>${this._rule('tier', 'Tier')}</h3><p>${escHtml(T.summary)}</p>
      <ol class="setting-levels">${T.levels.map(l => `<li>${escHtml(l)}</li>`).join('')}</ol>
      <ul>${T.effects.map(e => `<li>${escHtml(e)}</li>`).join('')}</ul>
      <h3>${this._rule('assets', 'Assets')} (1–5): what the faction has</h3><p class="setting-hint">${escHtml(SettingData.ASSET_NOTE)}</p>
      ${SettingData.ASSET_ORDER.map(a => `<div class="setting-doc">${this._assetDocHTML(a)}</div>`).join('')}
      <h3>${this._rule('methods', 'Methods')} (0–5): how the faction acts</h3>
      <ol class="setting-levels setting-levels-zero">${SettingData.METHOD_LEVELS.map(l => `<li>${escHtml(l)}</li>`).join('')}</ol>
      ${SettingData.METHOD_ORDER.map(m => `<div class="setting-doc">${this._methodDocHTML(m)}</div>`).join('')}
    </div>`;
  },
};
