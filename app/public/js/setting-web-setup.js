// The Web, step 5 (WEB-PLAN-2026-12-04.md): starting a new setting and the
// City checklist. A new setting asks for its city, year and game lines, then
// how to start: the usual factions of those lines (a starter web), the
// sourcebook browser, an empty map, or the guided city wizard. The checklist
// sits on the map's overview and suggests what to add next.
// Depends on globals from app.js ($, $$, escHtml, toast, App) and on
// SettingUI, SettingWizard, SettingData and WebModel.
Object.assign(SettingUI, {
  // ── Starting a new setting ────────────────────────────────────────────────
  START_MODES: [
    ['starter', 'The usual factions', 'The core factions of each line, already standing with each other as the sourcebooks have it. You fill in the rest on the map.'],
    ['city', 'A starter city', 'A small, ready-made city to make your own: factions, people, places, ties and a few plots to pull on.'],
    ['books', 'Pick from the sourcebooks', 'An empty map, with the sourcebook browser open on your lines.'],
    ['empty', 'An empty map', 'Start from nothing and add as you go.'],
    ['guided', 'Guided setup', 'The city wizard walks you through factions, conflicts, places, faces and goals, one step at a time.'],
  ],
  // The fields shared by "New setting" and a chronicle's "Create a new setting"
  _startFieldsHTML(p) {
    return `<fieldset class="form-group setting-start-lines"><legend class="form-label">Game lines in play</legend>
        <div class="setting-chips">${SettingData.LINE_ORDER.map(l => `<label class="setting-chip setting-start-line"><input type="checkbox" name="${p}-line" value="${l}"> ${this._glyph(l)} ${escHtml(SettingData.LINES[l].label)}</label>`).join('')}</div>
      </fieldset>
      <fieldset class="form-group setting-start-modes"><legend class="form-label">How do you want to start?</legend>
        ${this.START_MODES.map(([k, label, hint], i) => `<label class="setting-start-mode"><input type="radio" name="${p}-start" value="${k}"${i === 0 ? ' checked' : ''}>
          <span><strong>${escHtml(label)}</strong><small>${escHtml(hint)}</small></span></label>
          ${k === 'city' ? `<div class="setting-starters" id="${p}-cities" role="radiogroup" aria-label="Starter cities" hidden><p class="setting-hint">Loading…</p></div>` : ''}`).join('')}
      </fieldset>`;
  },
  // The starter cities (step 7d), as cards; the lines ticked above come first
  async _startCitiesHTML(p) {
    if (!this._starters) this._starters = await this._api('GET', '/api/living-settings/starters');
    const want = $$(`input[name="${p}-line"]:checked`).map(x => x.value);
    const score = s => s.lines.filter(l => want.includes(l)).length;
    const list = [...this._starters].sort((a, b) => score(b) - score(a));
    const c = s => [`${s.counts.factions} factions`, `${s.counts.cast} people`, `${s.counts.places} places`, `${s.counts.threads} plots`].join(' · ');
    const lineLabel = l => SettingData.LINES[l]?.label || l;
    return `<p class="setting-hint">Original cities, set wherever you named yours. Everything in them can be changed, and nothing is shown to players until you reveal it.</p>
      <div class="setting-starter-list">${list.map(s => `<label class="setting-starter">
        <input type="radio" name="${p}-city" value="${escHtml(s.id)}">
        <span class="setting-starter-body"><strong class="setting-starter-title">${escHtml(s.title)}</strong>
          <span class="setting-starter-lines">${s.lines.map(l => `<span class="setting-starter-line">${this._glyph(l)} ${escHtml(lineLabel(l))}</span>`).join('')}</span>
          <span class="setting-starter-blurb">${escHtml(s.blurb)}</span>
          <small class="setting-starter-counts">${c(s)}</small></span>
      </label>`).join('')}</div>`;
  },
  _wireStartFields(p) {
    $$(`input[name="${p}-line"]`).forEach(cb => cb.addEventListener('change', () => cb.closest('.setting-start-line').classList.toggle('active', cb.checked)));
    const box = $(`#${p}-cities`), lines = box?.closest('.setting-start-modes')?.parentElement.querySelector('.setting-start-lines');
    if (!box) return;
    const show = async () => {
      const city = $(`input[name="${p}-start"]:checked`)?.value === 'city';
      box.hidden = !city;
      if (lines) lines.hidden = city;   // a starter city brings its own lines
      if (!city) return;
      if (box.dataset.ready) { (box.previousElementSibling || box).scrollIntoView({ block: 'start' }); return; }
      try {
        box.innerHTML = await this._startCitiesHTML(p); box.dataset.ready = '1';
        (box.previousElementSibling || box).scrollIntoView({ block: 'start' });
        $$(`input[name="${p}-city"]`, box).forEach(r => r.addEventListener('change', () =>
          $$('.setting-starter', box).forEach(l => l.classList.toggle('active', l.querySelector('input').checked))));
      } catch (err) { box.innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; }
    };
    $$(`input[name="${p}-start"]`).forEach(r => r.addEventListener('change', show));
  },
  _readStart(p) {
    return { lines: $$(`input[name="${p}-line"]:checked`).map(x => x.value), mode: $(`input[name="${p}-start"]:checked`)?.value || 'empty',
      city: $(`input[name="${p}-city"]:checked`)?.value || '' };
  },
  // Problems with the choice, before anything is created
  _startProblem(st) {
    if ((st.mode === 'starter' || st.mode === 'books') && !st.lines.length) return 'Pick at least one game line, or start with an empty map.';
    if (st.mode === 'city' && !st.city) return 'Choose a starter city.';
    return '';
  },
  // After the setting exists: fill it as chosen, then open it
  async _startNew(s, st, from = null) {
    if (st.mode === 'guided') return SettingWizard.open(s.id, { from, lines: st.lines });
    if (st.mode === 'starter') {
      try {
        await SettingData.loadTemplates();
        const r = await this._api('POST', `/api/living-settings/${s.id}/wizard/build`, SettingWizard.starterPayload({ name: s.name, year: s.year || '', lines: st.lines }));
        toast(`Started with ${r.factions} faction${r.factions === 1 ? '' : 's'} and ${r.relations} standing${r.relations === 1 ? '' : 's'}.`, 'success');
      } catch (err) { toast(err.message, 'error'); }
    }
    if (st.mode === 'city') {
      try {
        const r = await this._api('POST', `/api/living-settings/${s.id}/starter`, { id: st.city });
        const t = this._starters?.find(x => x.id === st.city)?.title || 'the starter city', a = r.added;
        toast(`Started from “${t}”: ${a.factions} factions, ${a.cast} people, ${a.places} places and ${a.threads} plots.`, 'success');
      } catch (err) { toast(err.message, 'error'); }
    }
    await this.open(s.id, { from, tab: 'web' });
    if (st.mode === 'books') this._templatePicker({ lines: st.lines });
  },
  showCreate() {
    this._modal('New setting', `<div class="setting-link-form setting-new-form">
      <p class="setting-hint">A setting is the city your chronicles are played in: its factions, people, places and calendar. It can be attached to a chronicle now or later.</p>
      <div class="chronicle-form-row">
        <div class="form-group"><label class="form-label" for="ns-name">City</label><input class="form-input" id="ns-name" placeholder="Chicago"></div>
        <div class="form-group"><label class="form-label" for="ns-year">Year</label><input class="form-input" id="ns-year" placeholder="1999"></div>
      </div>
      ${this._startFieldsHTML('ns')}
    </div>`, async () => {
      const name = $('#ns-name').value.trim(), year = $('#ns-year').value.trim(), st = this._readStart('ns');
      if (!name) { toast('Give the setting a name.', 'error'); $('#ns-name').focus(); return false; }
      const bad = this._startProblem(st); if (bad) { toast(bad, 'error'); return false; }
      $('#modal-confirm').disabled = true;
      try {
        const s = await this._api('POST', '/api/living-settings', { name, year });
        App.closeModal();
        await this._startNew(s, st);
      } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      return false;
    }, 'Create', 'btn-primary', 'min(640px, 100% - 24px)');
    this._wireStartFields('ns');
    setTimeout(() => $('#ns-name')?.focus(), 30);
  },

  // ── The City checklist ────────────────────────────────────────────────────
  // What a playable city usually has, in the order it is usually built
  _webChecklist() {
    const d = this._d, n = (a, f = () => true) => (a || []).filter(f).length;
    const firstNode = d.cast[0] ? WebModel.key('cast', d.cast[0].id) : d.factions[0] ? WebModel.key('faction', d.factions[0].id) : null;
    const items = [
      { key: 'factions', done: n(d.factions, f => !f.archived) >= 3, label: 'Three or more factions', hint: 'The sides of the city’s struggle.',
        act: ['＋ From a sourcebook', () => this._templatePicker()] },
      { key: 'standing', done: n(d.relations) >= 2, label: 'How the factions stand with each other', hint: 'Turns read this: allies help, enemies hinder.',
        act: ['Relations', () => this._goTab('relations')] },
      { key: 'cast', done: n(d.cast) >= 3, label: 'Faces: three or more NPCs', hint: 'Leaders, fixers, rivals: the people the players meet.',
        act: ['＋ NPC', () => this._webOpenAdd('cast')] },
      { key: 'places', done: n(d.places) >= 2, label: 'Places worth fighting over', hint: 'Havens, Nodes, caerns, Elysium.',
        act: ['＋ Place', () => this._webOpenAdd('place')] },
      { key: 'links', done: n(d.links) >= 3, label: 'Ties between people', hint: 'Sires, debts, lovers, grudges: drag from a node’s ＋, or use ＋ Link to….',
        act: firstNode ? ['＋ Link', () => this._webOpenLink(null, { a: firstNode })] : null },
      { key: 'threads', done: n(d.threads) >= 1, label: 'A thread: a plot, a secret, a rumour', hint: 'Something for the players to pull on.',
        act: ['＋ Thread', () => this._webOpenAdd('thread')] },
      { key: 'goals', done: n(d.goals, g => g.status === 'active') >= 1, label: 'A goal for a faction', hint: 'What moves when you advance time.',
        act: ['Goals', () => this._goTab('goals')] },
      { key: 'chronicle', done: n(d.chronicles) >= 1, label: 'Played in a chronicle', hint: 'Attach it from the chronicle’s page, under Setting.', act: null },
    ];
    if (n(d.chronicles)) items.push({ key: 'reveal', done: n(d.players?.reveals) >= 1, label: 'Something revealed to the players',
      hint: 'Open a faction, NPC or place and set Players know. Their own Web shows it.', act: null });
    return items;
  },
  _goTab(tab) {
    this._view = null; this._tab = tab;
    Router.set(`/settings/${this._c.id}?tab=${tab}`, { view: 'setting', id: this._c.id });
    this._render();
  },
  _webChecklistHTML() {
    if (this._chron) return '';   // a chronicle map: the setting's checklist belongs to the setting
    const items = this._webChecklist(), done = items.filter(i => i.done).length;
    if (done === items.length) return '';
    // Open on wide screens, folded on phones, unless the Storyteller chose otherwise
    let open = !matchMedia('(max-width: 600px)').matches;
    try { const v = localStorage.getItem('m20-checklist:' + this._c.id); if (v) open = v === 'open'; } catch {}
    return `<details class="web-checklist" id="web-checklist"${open ? ' open' : ''}>
      <summary><span class="web-checklist-h">City checklist</span> <span class="setting-count">${done} of ${items.length}</span>
        <span class="web-checklist-bar" aria-hidden="true"><span style="width:${Math.round(done / items.length * 100)}%"></span></span></summary>
      <ul>${items.map((it, i) => `<li class="web-check-item${it.done ? ' is-done' : ''}">
        <span class="web-check-mark" aria-hidden="true">${it.done ? '✓' : ''}</span>
        <span class="web-check-text"><span class="web-check-label">${escHtml(it.label)}</span>${it.done ? '' : `<small>${escHtml(it.hint)}</small>`}</span>
        ${!it.done && it.act ? `<button class="btn-ghost btn-sm" data-check="${i}">${escHtml(it.act[0])}</button>` : ''}
        <span class="sr-only">${it.done ? 'Done' : 'Not yet'}</span></li>`).join('')}</ul>
    </details>`;
  },
  _wireChecklist() {
    const box = $('#web-checklist'); if (!box) return;
    const items = this._webChecklist();
    box.addEventListener('toggle', () => { try { localStorage.setItem('m20-checklist:' + this._c.id, box.open ? 'open' : 'closed'); } catch {} });
    $$('[data-check]', box).forEach(b => b.addEventListener('click', () => items[+b.dataset.check]?.act?.[1]()));
  },
});
