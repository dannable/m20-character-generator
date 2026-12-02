// The city wizard (SETTING-WIZARD-PLAN-2026-12-02.md §4): a guided build of a
// setting's factions, their conflicts and allegiances, places, faces (cast
// sketches) and first goals. The draft is saved to the setting as you go
// (PUT /api/living-settings/:id/wizard) and nothing is created until the last
// step sends it all to POST .../wizard/build, which writes it in one go.
// Depends on globals from app.js ($, $$, escHtml, toast, App, Chronicle) and on
// SettingData, SettingEngine and SettingUI.
const SettingWizard = {
  _sid: null, _from: null, _s: null, _w: null, _saveTimer: null, _empty: true,

  STEPS: [
    ['city', 'The city'], ['factions', 'Who holds power'], ['conflict', 'Conflict and allegiance'],
    ['places', 'Places'], ['faces', 'Faces'], ['goals', 'What they want'], ['review', 'Review'],
  ],

  // The usual core of each game line, suggested when the line is first picked
  CORE: {
    mage: ['council-of-nine', 'technocratic-union', 'nephandi'],
    vampire: ['camarilla', 'anarch-movement', 'sabbat'],
    werewolf: ['garou-nation', 'pentex'],
    changeling: ['seelie-court', 'unseelie-court', 'shadow-court'],
    wraith: ['hierarchy', 'renegades', 'heretics', 'spectres'],
    hunter: ['independent-hunter-cell', 'society-of-leopold'],
    mortal: ['city-hall', 'city-police', 'local-press', 'organized-crime-syndicate'],
  },

  // Sketch prompts for the Faces step. Short, so they read as a starting point.
  WANTS: ['a seat at the table they were promised', 'revenge for an old betrayal', 'to be left alone', 'proof that the rumours are true',
    'to buy back what they sold', 'their rival’s territory', 'a successor they can trust', 'one more night of quiet', 'the respect of the old guard',
    'to bring a lost ally home', 'control of the city’s money', 'to finish the work their mentor started', 'a way out', 'to be feared',
    'to keep a promise made long ago', 'a cure', 'to expose a hypocrite', 'the artefact everyone is looking for'],
  FEARS: ['being found out', 'the one who made them', 'growing irrelevant', 'losing control of their people', 'the dark', 'the police',
    'what they did last winter', 'their own temper', 'a debt coming due', 'being replaced', 'the Wyrm, the Abyss or worse', 'the press',
    'that their faith is misplaced', 'the newcomer who knows too much', 'dying forgotten', 'what is under the old church'],
  SECRETS: ['is informing for a rival faction', 'is not who they claim to be', 'owes a great deal to the wrong people', 'killed their predecessor',
    'is in love with an enemy', 'has a second family', 'is dying', 'cannot do what everyone thinks they can', 'is being blackmailed',
    'stole the founding relic', 'is keeping someone prisoner', 'has already made a deal with the enemy', 'was there the night it all went wrong',
    'sold the faction’s secrets once before', 'is losing their mind', 'knows where the bodies are buried, literally'],
  FIRST: ['Ada', 'Bram', 'Celeste', 'Dario', 'Esther', 'Felix', 'Greta', 'Hollis', 'Imani', 'Jonah', 'Kasia', 'Lucien', 'Marisol', 'Nikolai',
    'Odette', 'Pavel', 'Quinn', 'Rosalind', 'Silas', 'Tamsin', 'Ulrich', 'Vivienne', 'Wen', 'Xavier', 'Yusuf', 'Zora', 'Mei', 'Theo', 'Amara', 'Ruth'],
  LAST: ['Abernathy', 'Blackwood', 'Castellano', 'Delacroix', 'Eastman', 'Farrow', 'Grieve', 'Halloran', 'Ivers', 'Jaramillo', 'Kowalski',
    'Lindqvist', 'Moreau', 'Nakamura', 'Okafor', 'Pryce', 'Quist', 'Ravensworth', 'Szabo', 'Thorne', 'Underhill', 'Vance', 'Whitlock', 'Yates', 'Zamora'],

  // A faction without sourcebook goal ideas gets these to pick from
  GENERIC_GOALS: [
    { title: 'Expand our territory', scope: 'minor', asset: 'might', method: 'force' },
    { title: 'Win a powerful patron', scope: 'minor', asset: 'influence', method: 'politics' },
    { title: 'Learn what our rivals are planning', scope: 'minor', asset: 'intel', method: 'intrigue' },
    { title: 'Secure a steady income', scope: 'minor', asset: 'wealth', method: 'commerce' },
    { title: 'Bury an embarrassing secret', scope: 'minor', asset: 'intel', method: 'stealth' },
  ],

  // ── Open ───────────────────────────────────────────────────────────────────
  async open(sid, opts = {}) {
    this._sid = sid; this._from = opts.from || null;
    App.showPage('chronicle');
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try {
      const [s, w] = await Promise.all([
        SettingUI._api('GET', `/api/living-settings/${sid}`),
        SettingUI._api('GET', `/api/living-settings/${sid}/wizard`),
        SettingData.loadTemplates(),
      ]);
      this._s = s; this._empty = w.empty;
      this._w = w.draft && typeof w.draft === 'object' ? w.draft : this._fresh(s);
      this._w.step = Math.max(0, Math.min(this.STEPS.length - 1, this._w.step | 0));
    } catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
  },

  _fresh(s) {
    const y = parseInt(s.year, 10);
    return {
      step: 0,
      city: { name: s.name, year: s.year || '', start_date: s.calendar_now || (y >= 1 && y <= 9999 ? `${String(y).padStart(4, '0')}-10-01` : ''),
        lines: [], pitch: '', themes: '' },
      factions: [], relations: {}, central: { a: '', b: '', note: '' }, threads: [], places: [], cast: [], goals: {}, seq: 1,
    };
  },

  // ── Draft helpers ──────────────────────────────────────────────────────────
  _key(prefix) { return `${prefix}${this._w.seq++}`; },
  _fac(key) { return this._w.factions.find(f => f.key === key) || null; },
  _tpl(id) { return id ? SettingData.template(id) : null; },
  _pairKey(a, b) { return a < b ? `${a}|${b}` : `${b}|${a}`; },
  _rel(a, b) { return this._w.relations[this._pairKey(a, b)] || { value: 0, note: '' }; },
  _setRel(a, b, patch) {
    const k = this._pairKey(a, b);
    this._w.relations[k] = { ...this._rel(a, b), ...patch };
  },
  _pick(list) { return list[Math.floor(Math.random() * list.length)]; },
  _lineOpts(sel) { return SettingData.LINE_ORDER.map(l => `<option value="${l}"${l === sel ? ' selected' : ''}>${escHtml(SettingData.LINES[l].label)}</option>`).join(''); },
  _facOpts(sel, blank = '—') {
    return `<option value="">${escHtml(blank)}</option>` + this._w.factions.map(f => `<option value="${f.key}"${f.key === sel ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('');
  },
  _assetOpts(sel, blank) {
    return (blank ? `<option value="">${escHtml(blank)}</option>` : '') + SettingData.ASSET_ORDER.map(a => `<option value="${a}"${a === sel ? ' selected' : ''}>${escHtml(SettingData.ASSETS[a].label)}</option>`).join('');
  },
  _methodOpts(sel) { return SettingData.METHOD_ORDER.map(m => `<option value="${m}"${m === sel ? ' selected' : ''}>${escHtml(SettingData.METHODS[m].label)}</option>`).join(''); },

  _save(now) {
    clearTimeout(this._saveTimer);
    const go = () => SettingUI._api('PUT', `/api/living-settings/${this._sid}/wizard`, { draft: this._w }).catch(err => toast(err.message, 'error'));
    if (now) return go();
    this._saveTimer = setTimeout(go, 700);
  },

  // ── Render ─────────────────────────────────────────────────────────────────
  _render() {
    const w = this._w, [key, title] = this.STEPS[w.step];
    const body = this['_' + key + 'HTML']();
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page setting-page wizard-page" data-step="${key}">
        <div class="session-top">
          <button class="btn-ghost" id="wz-exit">← Save and leave</button>
          <h2 class="section-title" style="margin:0">City wizard: ${escHtml(w.city.name || this._s.name)}</h2>
        </div>
        ${this._empty ? '' : '<div class="setting-era-note">This setting already has factions. The wizard only adds: everything here is created alongside what is already there.</div>'}
        <ol class="wizard-steps" aria-label="Steps">
          ${this.STEPS.map(([k, t], i) => `<li class="${i === w.step ? 'current' : i < w.step ? 'done' : ''}"><button class="wizard-step-btn" data-step="${i}"${i > this._maxStep() ? ' disabled' : ''}${i === w.step ? ' aria-current="step"' : ''}><span class="wizard-step-n">${i + 1}</span><span class="wizard-step-t">${escHtml(t)}</span></button></li>`).join('')}
        </ol>
        <div class="wizard-body" id="wz-body"><h3 class="wizard-title">${w.step + 1}. ${escHtml(title)}</h3>${body}</div>
        <div class="wizard-nav">
          ${w.step > 0 ? '<button class="btn-ghost" id="wz-back">← Back</button>' : '<span></span>'}
          ${key === 'review' ? '<button class="btn-primary" id="wz-build">Build the city</button>' : '<button class="btn-primary" id="wz-next">Next →</button>'}
        </div>
      </div>`;
    this._wire();
  },

  // The furthest step you may jump to: the next one after the last complete step
  _maxStep() {
    const w = this._w;
    if (!w.city.name?.trim() || !w.city.lines.length) return 0;
    if (!w.factions.length) return 1;
    return this.STEPS.length - 1;
  },

  _wire() {
    const w = this._w;
    $('#wz-exit').addEventListener('click', async () => { await this._save(true); this._leave(); });
    $('#wz-back')?.addEventListener('click', () => this._go(w.step - 1));
    $('#wz-next')?.addEventListener('click', () => this._go(w.step + 1));
    $('#wz-build')?.addEventListener('click', () => this._build());
    $$('.wizard-step-btn').forEach(b => b.addEventListener('click', () => this._go(+b.dataset.step)));
    // Plain inputs bound to the draft: data-bind="city.name" etc.
    $$('[data-bind]', $('#wz-body')).forEach(el => {
      const ev = el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'date' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const path = el.dataset.bind.split('.'); let o = w;
        for (const p of path.slice(0, -1)) o = o[p];
        o[path.at(-1)] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
        if (el.dataset.rerender) this._render();
        this._save();
      });
    });
    this['_wire' + this.STEPS[w.step][0][0].toUpperCase() + this.STEPS[w.step][0].slice(1)]?.();
  },

  _go(step) {
    const w = this._w;
    if (step > w.step) {
      const err = this._check(w.step);
      if (err) { toast(err, 'error'); return; }
    }
    if (step > this._maxStep()) step = this._maxStep();
    w.step = Math.max(0, Math.min(this.STEPS.length - 1, step));
    this._enter(this.STEPS[w.step][0]);
    this._save(true);
    this._render();
    window.scrollTo?.(0, 0);
  },
  _check(step) {
    const w = this._w;
    if (step === 0) {
      if (!w.city.name.trim()) return 'Name the city.';
      if (!w.city.lines.length) return 'Pick at least one game line.';
    }
    if (step === 1 && !w.factions.length) return 'Pick at least one faction.';
    return null;
  },
  // Defaults filled in the first time a step is reached
  _enter(key) {
    const w = this._w;
    if (key === 'factions' && !w.factions.length) {
      for (const l of w.city.lines) for (const id of this.CORE[l] || []) if (this._tpl(id)) this._addTemplate(id);
    }
    if (key === 'faces') {
      for (const f of w.factions) if (!w.cast.some(k => k.faction === f.key && k.leader)) w.cast.push(this._sketch(f, true, false));
    }
    if (key === 'goals') {
      for (const f of w.factions) if (!w.goals[f.key]) w.goals[f.key] = this._defaultGoal(f);
    }
  },
  _leave() {
    if (this._from) Chronicle.showDetail(this._from.id); else App.showDashboard();
  },

  // ── 1. The city ────────────────────────────────────────────────────────────
  _cityHTML() {
    const c = this._w.city;
    return `<p class="setting-hint">Where and when. Everything else can change later in the setting itself.</p>
      <div class="chronicle-form-row">
        <div class="form-group"><label class="form-label" for="wz-name">City</label><input class="form-input" id="wz-name" data-bind="city.name" value="${escHtml(c.name)}" maxlength="120"></div>
        <div class="form-group"><label class="form-label" for="wz-year">Year</label><input class="form-input" id="wz-year" data-bind="city.year" value="${escHtml(c.year)}" maxlength="40" placeholder="1999"></div>
        <div class="form-group"><label class="form-label" for="wz-start">The story starts on</label><input type="date" class="form-input" id="wz-start" data-bind="city.start_date" value="${escHtml(c.start_date)}"${this._s.calendar_now ? ' disabled title="This setting already has a date"' : ''}></div>
      </div>
      <fieldset class="form-group wizard-lines"><legend class="form-label">Which game lines are in play?</legend>
        <div class="setting-chips">${SettingData.LINE_ORDER.map(l => `<label class="setting-chip wizard-line${c.lines.includes(l) ? ' active' : ''}"><input type="checkbox" value="${l}"${c.lines.includes(l) ? ' checked' : ''}> ${SettingData.LINES[l].glyph || ''} ${escHtml(SettingData.LINES[l].label)}</label>`).join('')}</div>
        <p class="setting-hint">The wizard suggests factions and places from these lines' sourcebooks.</p>
      </fieldset>
      <div class="form-group"><label class="form-label" for="wz-pitch">In one line, what is this city like?</label>
        <input class="form-input" id="wz-pitch" data-bind="city.pitch" value="${escHtml(c.pitch)}" maxlength="300" placeholder="A rust-belt city where the old powers are dying and nobody agrees who inherits."></div>
      <div class="form-group"><label class="form-label" for="wz-themes">Themes</label>
        <input class="form-input" id="wz-themes" data-bind="city.themes" value="${escHtml(c.themes)}" maxlength="300" placeholder="Decline, inheritance, faith"></div>`;
  },
  _wireCity() {
    $$('.wizard-line input').forEach(cb => cb.addEventListener('change', () => {
      const l = this._w.city.lines;
      if (cb.checked && !l.includes(cb.value)) l.push(cb.value);
      if (!cb.checked) this._w.city.lines = l.filter(x => x !== cb.value);
      cb.closest('.wizard-line').classList.toggle('active', cb.checked);
      this._save();
    }));
  },

  // ── 2. Who holds power ─────────────────────────────────────────────────────
  _addTemplate(id) {
    const t = this._tpl(id); if (!t || this._w.factions.some(f => f.template_id === id)) return;
    const [lo, hi] = t.tier_range || [1, 3];
    this._w.factions.push({ key: this._key('f'), template_id: id, name: t.name, line: t.line, kind: t.kind || '', tier: Math.round((lo + hi) / 2), stability_drop: 0 });
  },
  _parentKey(f) {
    const t = this._tpl(f.template_id); if (!t?.parent) return '';
    return this._w.factions.find(x => x.template_id === t.parent)?.key || '';
  },
  _factionsHTML() {
    const w = this._w, q = (this._fq || '').trim().toLowerCase();
    const n = w.factions.length;
    const chosen = new Set(w.factions.map(f => f.template_id).filter(Boolean));
    const T = SettingData._templates.factions;
    const lines = w.city.lines.map(l => {
      const all = T.filter(t => t.line === l);
      const kids = id => all.filter(t => t.parent === id);
      const ids = new Set(all.map(t => t.id));
      const roots = all.filter(t => !t.parent || !ids.has(t.parent));
      const match = t => !q || t.name.toLowerCase().includes(q) || (t.kind || '').toLowerCase().includes(q);
      const row = (t, depth) => {
        const sub = kids(t.id).map(k => row(k, depth + 1)).join('');
        if (!match(t) && !sub) return '';
        return `${match(t) ? `<label class="wizard-tpl" style="--depth:${depth}" title="${escHtml(t.summary || '')}">
          <input type="checkbox" data-tid="${t.id}"${chosen.has(t.id) ? ' checked' : ''}>
          <span><strong>${escHtml(t.name)}</strong> <span class="setting-kind">${escHtml(t.kind || '')}</span>${(this.CORE[l] || []).includes(t.id) ? ' <span class="wizard-core">usual core</span>' : ''}
          <span class="wizard-tpl-sum">${escHtml((t.summary || '').slice(0, 140))}${(t.summary || '').length > 140 ? '…' : ''}</span></span></label>` : ''}${sub}`;
      };
      return `<details class="wizard-line-block"${q || w.city.lines.length === 1 ? ' open' : ''}><summary>${SettingData.LINES[l].glyph || ''} ${escHtml(SettingData.LINES[l].label)} <span class="setting-count">${all.filter(t => chosen.has(t.id)).length} picked</span></summary>
        ${roots.map(t => row(t, 0)).join('') || '<p class="setting-hint">Nothing matches.</p>'}</details>`;
    }).join('');
    return `<p class="setting-hint">Pick the factions that matter in this city. A few from each line in play is plenty: four to ten in all keeps a city readable. The usual core of each line is picked to start you off.</p>
      ${n && n < 4 ? '<p class="setting-era-note">Fewer than four factions: there may not be enough sides for a good conflict.</p>' : ''}
      ${n > 10 ? '<p class="setting-era-note">More than ten factions: that is a lot to keep moving. Consider leaving some for later.</p>' : ''}
      <div class="wizard-cols">
        <div class="wizard-col">
          <input type="search" class="form-input setting-search" id="wz-fq" placeholder="Search the sourcebooks" value="${escHtml(this._fq || '')}">
          ${lines}
        </div>
        <div class="wizard-col">
          <h4 class="wizard-sub">In the city (${n})</h4>
          ${w.factions.map(f => {
            const t = this._tpl(f.template_id), [lo, hi] = t?.tier_range || [1, 5];
            return `<div class="wizard-chosen" data-fkey="${f.key}">
              <span class="wizard-chosen-name">${SettingUI._glyph(f.line)} <input class="form-input" data-fname="${f.key}" value="${escHtml(f.name)}" maxlength="120" aria-label="Faction name"></span>
              <label class="wizard-inline">Tier <select class="form-input setting-num" data-ftier="${f.key}">${[1, 2, 3, 4, 5].map(i => `<option value="${i}"${i === f.tier ? ' selected' : ''}${t && (i < lo || i > hi) ? ' class="wizard-off"' : ''}>${i}</option>`).join('')}</select></label>
              <button class="btn-ghost btn-sm" data-fremove="${f.key}" aria-label="Remove ${escHtml(f.name)}">✕</button>
              ${t ? `<span class="setting-hint wizard-tier-hint">Sourcebook size: Tier ${lo}${hi !== lo ? '–' + hi : ''}. ${escHtml(SettingData.TIER.levels[f.tier - 1] || '')}</span>` : ''}
            </div>`;
          }).join('') || '<p class="setting-hint">None yet.</p>'}
          <div class="wizard-custom">
            <h4 class="wizard-sub">Your own faction</h4>
            <div class="wizard-row"><input class="form-input" id="wz-cname" placeholder="e.g. the dockworkers’ union" maxlength="120" aria-label="Name">
              <select class="form-input" id="wz-cline" aria-label="Game line">${this._lineOpts(w.city.lines[0] || 'mortal')}</select>
              <button class="btn-secondary btn-sm" id="wz-cadd">Add</button></div>
          </div>
        </div>
      </div>`;
  },
  _wireFactions() {
    const w = this._w;
    const fq = $('#wz-fq');
    fq?.addEventListener('input', () => { this._fq = fq.value; const pos = fq.selectionStart; this._render(); const n = $('#wz-fq'); n.focus(); n.setSelectionRange(pos, pos); });
    $$('[data-tid]').forEach(cb => cb.addEventListener('change', () => {
      if (cb.checked) this._addTemplate(cb.dataset.tid);
      else this._removeFaction(w.factions.find(f => f.template_id === cb.dataset.tid)?.key);
      this._save(); this._render();
    }));
    $$('[data-fname]').forEach(el => el.addEventListener('input', () => { const f = this._fac(el.dataset.fname); f.name = el.value; this._save(); }));
    $$('[data-ftier]').forEach(el => el.addEventListener('change', () => { this._fac(el.dataset.ftier).tier = +el.value; this._save(); this._render(); }));
    $$('[data-fremove]').forEach(b => b.addEventListener('click', () => { this._removeFaction(b.dataset.fremove); this._save(); this._render(); }));
    $('#wz-cadd')?.addEventListener('click', () => {
      const name = $('#wz-cname').value.trim();
      if (!name) { toast('Name your faction.', 'error'); return; }
      w.factions.push({ key: this._key('f'), template_id: '', name, line: $('#wz-cline').value, kind: '', tier: 2, stability_drop: 0 });
      this._save(); this._render();
    });
  },
  // Removing a faction takes everything in the draft that pointed at it
  _removeFaction(key) {
    const w = this._w; if (!key) return;
    w.factions = w.factions.filter(f => f.key !== key);
    for (const k of Object.keys(w.relations)) if (k.split('|').includes(key)) delete w.relations[k];
    if (w.central.a === key) w.central.a = '';
    if (w.central.b === key) w.central.b = '';
    w.threads = w.threads.filter(t => t.a !== key && t.b !== key);
    w.cast = w.cast.filter(k => k.faction !== key);
    delete w.goals[key];
    for (const g of Object.values(w.goals)) if (g.target_faction === key) g.target_faction = '';
    for (const p of w.places) { if (p.holder === key) p.holder = ''; if (p.contested === key) p.contested = ''; }
  },

  // ── 3. Conflict and allegiance ─────────────────────────────────────────────
  // What the sourcebooks say about a pair: direct allies or enemies, then the
  // same through a parent (weaker), and factions under one umbrella get along
  _bookRelation(a, b) {
    const ta = this._tpl(a.template_id), tb = this._tpl(b.template_id);
    if (!ta || !tb) return null;
    const has = (t, list, id) => (t[list] || []).includes(id);
    const either = (list, x, y) => has(x, list, y.id) || has(y, list, x.id);
    if (either('enemies', ta, tb)) return { value: -2, why: 'enemies in the sourcebooks' };
    if (either('allies', ta, tb)) return { value: 2, why: 'allies in the sourcebooks' };
    if (ta.parent === tb.id || tb.parent === ta.id) return { value: 1, why: 'one sits under the other' };
    if (ta.parent && ta.parent === tb.parent) return { value: 1, why: 'under the same umbrella' };
    const pa = this._tpl(ta.parent), pb = this._tpl(tb.parent);
    if ((pa && (has(pa, 'enemies', tb.id) || (pb && has(pa, 'enemies', pb.id)))) || (pb && has(pb, 'enemies', ta.id))) return { value: -1, why: 'their parents are enemies' };
    if ((pa && (has(pa, 'allies', tb.id) || (pb && has(pa, 'allies', pb.id)))) || (pb && has(pb, 'allies', ta.id))) return { value: 1, why: 'their parents are allies' };
    return null;
  },
  _pairs() {
    const f = this._w.factions, out = [];
    for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) out.push([f[i], f[j]]);
    return out;
  },
  _conflictHTML() {
    const w = this._w, pairs = this._pairs();
    const set = pairs.filter(([a, b]) => this._rel(a.key, b.key).value || this._rel(a.key, b.key).note);
    const rest = pairs.filter(p => !set.includes(p));
    const rel = ([a, b]) => {
      const r = this._rel(a.key, b.key);
      return `<div class="wizard-rel" data-pair="${this._pairKey(a.key, b.key)}">
        <span class="wizard-rel-names">${escHtml(a.name)} <span class="setting-hint">and</span> ${escHtml(b.name)}</span>
        <select class="form-input" data-relv aria-label="Relation">${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === r.value ? ' selected' : ''}>${SettingUI._signed(n)} ${SettingData.RELATION[n]}</option>`).join('')}</select>
        <input class="form-input" data-reln value="${escHtml(r.note)}" placeholder="Why?" maxlength="300" aria-label="Why">
      </div>`;
    };
    const thread = (t, i) => {
      const lab = { debt: ['owes', 'What is owed?'], pact: ['is secretly working with', 'What are they up to?'], weak: ['', 'Why is it slipping?'] }[t.type];
      return `<div class="wizard-thread" data-thread="${i}">
        <select class="form-input" data-tha aria-label="Faction">${this._facOpts(t.a, 'Pick a faction')}</select>
        ${t.type === 'weak' ? '<span>is losing its grip</span>' : `<span>${lab[0]}</span><select class="form-input" data-thb aria-label="Other faction">${this._facOpts(t.b, 'Pick a faction')}</select>`}
        <input class="form-input" data-thn value="${escHtml(t.note)}" placeholder="${lab[1]}" maxlength="300" aria-label="${lab[1]}">
        <button class="btn-ghost btn-sm" data-thdel aria-label="Remove this thread">✕</button>
      </div>`;
    };
    return `<p class="setting-hint">Who stands with whom, and who is at whose throat. Scores run from −3 (at war) to +3 (allied).</p>
      <section class="wizard-section">
        <h4 class="wizard-sub">The central conflict</h4>
        <p class="setting-hint">The struggle that drives the city. The two sides start at war and each gets a goal aimed at the other.</p>
        <div class="wizard-row">
          <select class="form-input" id="wz-ca" aria-label="First side">${this._facOpts(w.central.a, 'Pick a side')}</select>
          <span>against</span>
          <select class="form-input" id="wz-cb" aria-label="Second side">${this._facOpts(w.central.b, 'Pick a side')}</select>
        </div>
        <input class="form-input" data-bind="central.note" value="${escHtml(w.central.note)}" placeholder="What are they fighting over?" maxlength="300" aria-label="What are they fighting over?">
      </section>
      <section class="wizard-section">
        <div class="wizard-row wizard-row-between"><h4 class="wizard-sub">Between the factions</h4>
          <button class="btn-secondary btn-sm" id="wz-suggest">Suggest from the books</button></div>
        ${set.map(rel).join('') || '<p class="setting-hint">Nothing set yet. <strong>Suggest from the books</strong> fills in the alliances and feuds the sourcebooks describe.</p>'}
        ${rest.length ? `<details class="wizard-more"><summary>Other pairs (${rest.length})</summary>${rest.map(rel).join('')}</details>` : ''}
      </section>
      <section class="wizard-section">
        <h4 class="wizard-sub">Threads</h4>
        <p class="setting-hint">The less obvious ties that make a city feel lived in.</p>
        ${w.threads.map(thread).join('')}
        <div class="wizard-row">
          <button class="btn-ghost btn-sm" data-thadd="debt">+ Someone owes someone</button>
          <button class="btn-ghost btn-sm" data-thadd="pact">+ A secret pact</button>
          <button class="btn-ghost btn-sm" data-thadd="weak">+ A faction losing its grip</button>
        </div>
      </section>`;
  },
  _wireConflict() {
    const w = this._w;
    const central = () => { w.central.a = $('#wz-ca').value; w.central.b = $('#wz-cb').value; if (w.central.a && w.central.a === w.central.b) { toast('Pick two different sides.', 'error'); w.central.b = ''; } this._save(); this._render(); };
    $('#wz-ca').addEventListener('change', central);
    $('#wz-cb').addEventListener('change', central);
    $('#wz-suggest').addEventListener('click', () => {
      let n = 0;
      for (const [a, b] of this._pairs()) {
        const cur = this._rel(a.key, b.key);
        if (cur.value || cur.note) continue;
        const s = this._bookRelation(a, b);
        if (s) { this._setRel(a.key, b.key, { value: s.value, note: s.why[0].toUpperCase() + s.why.slice(1) + '.' }); n++; }
      }
      toast(n ? `Suggested ${n} relation${n === 1 ? '' : 's'}.` : 'The sourcebooks have nothing more to say about these factions.');
      this._save(); this._render();
    });
    $$('.wizard-rel').forEach(row => {
      const [a, b] = row.dataset.pair.split('|');
      $('[data-relv]', row).addEventListener('change', e => { this._setRel(a, b, { value: +e.target.value }); this._save(); });
      $('[data-reln]', row).addEventListener('input', e => { this._setRel(a, b, { note: e.target.value }); this._save(); });
    });
    $$('[data-thadd]').forEach(b => b.addEventListener('click', () => { w.threads.push({ type: b.dataset.thadd, a: '', b: '', note: '' }); this._save(); this._render(); }));
    $$('.wizard-thread').forEach(row => {
      const t = w.threads[+row.dataset.thread];
      $('[data-tha]', row).addEventListener('change', e => { t.a = e.target.value; this._save(); });
      $('[data-thb]', row)?.addEventListener('change', e => { t.b = e.target.value; this._save(); });
      $('[data-thn]', row).addEventListener('input', e => { t.note = e.target.value; this._save(); });
      $('[data-thdel]', row).addEventListener('click', () => { w.threads.splice(+row.dataset.thread, 1); this._save(); this._render(); });
    });
  },

  // ── 4. Places ──────────────────────────────────────────────────────────────
  _placeTypes() { return SettingData._templates.place_types.filter(p => this._w.city.lines.includes(p.line)); },
  _placesHTML() {
    const w = this._w, types = this._placeTypes();
    return `<p class="setting-hint">The ground they fight over: a Node, an Elysium, a caern, a freehold, a Haunt, a precinct house. Holding a place gives its holder extra dice on goals that use the Asset it feeds. A few is plenty; you can add more later.</p>
      <div class="setting-chips wizard-place-types">${types.map(p => `<button class="setting-chip" data-ptype="${escHtml(p.id)}" title="${escHtml(p.summary || '')}">+ ${escHtml(p.name)}</button>`).join('')}
        <button class="setting-chip" data-ptype="">+ Another place</button></div>
      ${w.places.map((p, i) => `<div class="wizard-place" data-place="${i}">
        <div class="wizard-row">
          <input class="form-input" data-pf="name" value="${escHtml(p.name)}" placeholder="Name" maxlength="120" aria-label="Place name">
          <input class="form-input" data-pf="kind" value="${escHtml(p.kind)}" placeholder="Kind" maxlength="60" aria-label="Kind" list="wz-kinds">
          <label class="wizard-inline">Rating <select class="form-input setting-num" data-pf="rating">${[1, 2, 3, 4, 5].map(n => `<option${n === p.rating ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="wizard-inline">Feeds <select class="form-input" data-pf="asset">${this._assetOpts(p.asset, 'Nothing')}</select></label>
          <button class="btn-ghost btn-sm" data-pdel aria-label="Remove this place">✕</button>
        </div>
        <div class="wizard-row">
          <label class="wizard-inline">Held by <select class="form-input" data-pf="holder">${this._facOpts(p.holder, 'Nobody')}</select></label>
          <label class="wizard-inline">Contested by <select class="form-input" data-pf="contested">${this._facOpts(p.contested, 'Nobody')}</select></label>
        </div>
      </div>`).join('') || '<p class="setting-hint">No places yet. Pick a kind above to add one.</p>'}
      <datalist id="wz-kinds">${types.map(p => `<option value="${escHtml(p.name)}">`).join('')}</datalist>`;
  },
  _wirePlaces() {
    const w = this._w;
    $$('[data-ptype]').forEach(b => b.addEventListener('click', () => {
      const t = SettingData._templates.place_types.find(p => p.id === b.dataset.ptype);
      w.places.push({ key: this._key('p'), name: '', kind: t?.name || '', line: t?.line || w.city.lines[0] || 'mortal', rating: 2, asset: '', holder: '', contested: '' });
      this._save(); this._render();
      $$('.wizard-place').at(-1)?.querySelector('[data-pf="name"]')?.focus();
    }));
    $$('.wizard-place').forEach(row => {
      const p = w.places[+row.dataset.place];
      $$('[data-pf]', row).forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        p[el.dataset.pf] = el.dataset.pf === 'rating' ? +el.value : el.value;
        if (p.holder && p.holder === p.contested) { p.contested = ''; this._render(); toast('The holder cannot contest its own place.', 'error'); }
        this._save();
      }));
      $('[data-pdel]', row).addEventListener('click', () => { w.places.splice(+row.dataset.place, 1); this._save(); this._render(); });
    });
  },

  // ── 5. Faces ───────────────────────────────────────────────────────────────
  _roleFor(f, leader) {
    const t = this._tpl(f.template_id);
    if (leader) return t?.leader_titles?.[0] || 'Leader';
    // Sourcebook roles are { title, what }; older data may hold plain strings
    const roles = (t?.roles || []).map(r => typeof r === 'string' ? r : r?.title).filter(Boolean);
    return this._pick(roles.length ? roles : ['Lieutenant', 'Fixer', 'Enforcer', 'Rising star', 'Old hand', 'Spy']);
  },
  _sketch(f, leader, fill = true) {
    return { key: this._key('k'), faction: f.key, leader, line: f.line, name: fill ? `${this._pick(this.FIRST)} ${this._pick(this.LAST)}` : '',
      role: this._roleFor(f, leader), wants: fill ? this._pick(this.WANTS) : '', fears: fill ? this._pick(this.FEARS) : '', secret: fill ? this._pick(this.SECRETS) : '' };
  },
  _facesHTML() {
    const w = this._w;
    const row = k => `<div class="wizard-face" data-face="${k.key}">
      <div class="wizard-row">
        <span class="wizard-face-tag">${k.leader ? '♛ Leader' : 'Notable'}</span>
        <input class="form-input" data-kf="name" value="${escHtml(k.name)}" placeholder="Name" maxlength="120" aria-label="Name">
        <input class="form-input" data-kf="role" value="${escHtml(k.role)}" placeholder="Role" maxlength="120" aria-label="Role">
        <button class="btn-ghost btn-sm" data-ksuggest title="Fill the blanks with suggestions">Suggest</button>
        ${k.leader ? '' : '<button class="btn-ghost btn-sm" data-kdel aria-label="Remove">✕</button>'}
      </div>
      <div class="wizard-face-hooks">
        <label>Wants <input class="form-input" data-kf="wants" value="${escHtml(k.wants)}" maxlength="300"></label>
        <label>Fears <input class="form-input" data-kf="fears" value="${escHtml(k.fears)}" maxlength="300"></label>
        <label>Secret <input class="form-input" data-kf="secret" value="${escHtml(k.secret)}" maxlength="300"></label>
      </div>
    </div>`;
    return `<p class="setting-hint">A face for each faction: its leader, and up to two others worth knowing. A name, a role and a line each of what they want, fear and hide is enough; flesh them out later in the Cast tab. <strong>Suggest</strong> fills any blanks, and a leader with no name is left out.</p>
      ${w.factions.map(f => {
        const ks = w.cast.filter(k => k.faction === f.key);
        return `<section class="wizard-section"><h4 class="wizard-sub">${SettingUI._glyph(f.line)} ${escHtml(f.name)}</h4>
          ${ks.map(row).join('')}
          ${ks.filter(k => !k.leader).length < 2 ? `<button class="btn-ghost btn-sm" data-kadd="${f.key}">+ Someone else worth knowing</button>` : ''}
        </section>`;
      }).join('')}`;
  },
  _wireFaces() {
    const w = this._w;
    $$('.wizard-face').forEach(row => {
      const k = w.cast.find(x => x.key === row.dataset.face);
      $$('[data-kf]', row).forEach(el => el.addEventListener('input', () => { k[el.dataset.kf] = el.value; this._save(); }));
      $('[data-ksuggest]', row).addEventListener('click', () => {
        const s = this._sketch(this._fac(k.faction), k.leader);
        for (const f of ['name', 'role', 'wants', 'fears', 'secret']) if (!k[f]?.trim()) k[f] = s[f];
        this._save(); this._render();
      });
      $('[data-kdel]', row)?.addEventListener('click', () => { w.cast = w.cast.filter(x => x !== k); this._save(); this._render(); });
    });
    $$('[data-kadd]').forEach(b => b.addEventListener('click', () => { w.cast.push(this._sketch(this._fac(b.dataset.kadd), false)); this._save(); this._render(); }));
  },

  // ── 6. What they want ──────────────────────────────────────────────────────
  _ideas(f) { const t = this._tpl(f.template_id); return t?.goal_ideas?.length ? t.goal_ideas : this.GENERIC_GOALS; },
  // A scope the faction can actually take on (Grand needs Tier 3, Epochal 4)
  _fitScope(scope, tier) {
    let i = SettingEngine.SCOPE_ORDER.indexOf(scope); if (i < 0) i = 0;
    while (i > 0 && !SettingEngine.scopeAllowed(SettingEngine.SCOPE_ORDER[i], [tier])) i--;
    return SettingEngine.SCOPE_ORDER[i];
  },
  _fromIdea(f, idx) {
    const idea = this._ideas(f)[idx] || this._ideas(f)[0];
    return { pick: String(idx), title: idea.title, scope: this._fitScope(idea.scope || 'minor', f.tier), asset: idea.asset || 'influence',
      method: idea.method || 'politics', description: idea.description || '', target_faction: '' };
  },
  _defaultGoal(f) {
    const g = this._fromIdea(f, 0), c = this._w.central;
    if (c.a && c.b && (f.key === c.a || f.key === c.b)) {
      const other = this._fac(f.key === c.a ? c.b : c.a);
      g.target_faction = other.key;
      g.pick = 'custom';
      g.title = `Break ${other.name}`;
      g.scope = this._fitScope('significant', f.tier);
      g.description = c.note ? `The central conflict: ${c.note}` : 'The central conflict.';
    }
    return g;
  },
  _goalsHTML() {
    const w = this._w;
    return `<p class="setting-hint">One goal to start each faction moving. Pick a sourcebook idea or write your own; it rolls weekly from the start date. The two sides of the central conflict are already aimed at each other.</p>
      ${w.factions.map(f => {
        const g = w.goals[f.key] || (w.goals[f.key] = this._defaultGoal(f));
        const ideas = this._ideas(f);
        return `<section class="wizard-section wizard-goal" data-goal="${f.key}">
          <h4 class="wizard-sub">${SettingUI._glyph(f.line)} ${escHtml(f.name)}</h4>
          <div class="wizard-row">
            <select class="form-input" data-gpick aria-label="Goal">${ideas.map((idea, i) => `<option value="${i}"${g.pick === String(i) ? ' selected' : ''}>${escHtml(idea.title)}</option>`).join('')}
              <option value="custom"${g.pick === 'custom' ? ' selected' : ''}>Write my own…</option><option value="none"${g.pick === 'none' ? ' selected' : ''}>No goal yet</option></select>
          </div>
          ${g.pick === 'none' ? '' : `<div class="wizard-row">
            <input class="form-input wizard-goal-title" data-gf="title" value="${escHtml(g.title)}" maxlength="120" aria-label="Goal title"${g.pick !== 'custom' ? '' : ' placeholder="What do they want?"'}>
            <label class="wizard-inline">Scope <select class="form-input" data-gf="scope">${SettingEngine.SCOPE_ORDER.filter(s => SettingEngine.scopeAllowed(s, [f.tier])).map(s => `<option value="${s}"${s === g.scope ? ' selected' : ''}>${escHtml(SettingEngine.SCOPES[s].label)}</option>`).join('')}</select></label>
            <label class="wizard-inline">Rolls <select class="form-input" data-gf="asset">${this._assetOpts(g.asset)}</select></label>
            <label class="wizard-inline">+ <select class="form-input" data-gf="method">${this._methodOpts(g.method)}</select></label>
            <label class="wizard-inline">Against <select class="form-input" data-gf="target_faction">${this._facOpts(g.target_faction, 'No one in particular').replace(`<option value="${f.key}"`, `<option disabled value="${f.key}"`)}</select></label>
          </div>
          ${g.description ? `<p class="setting-hint">${escHtml(g.description)}</p>` : ''}`}
        </section>`;
      }).join('')}`;
  },
  _wireGoals() {
    const w = this._w;
    $$('.wizard-goal').forEach(sec => {
      const f = this._fac(sec.dataset.goal), g = () => w.goals[f.key];
      $('[data-gpick]', sec).addEventListener('change', e => {
        const v = e.target.value;
        if (v === 'none' || v === 'custom') w.goals[f.key] = { ...g(), pick: v, ...(v === 'custom' ? { title: '', description: '' } : {}) };
        else w.goals[f.key] = { ...this._fromIdea(f, +v), target_faction: g().target_faction };
        this._save(); this._render();
      });
      $$('[data-gf]', sec).forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { g()[el.dataset.gf] = el.value; this._save(); }));
    });
  },

  // ── 7. Review and build ────────────────────────────────────────────────────
  _payload() {
    const w = this._w, c = w.city;
    const central = w.central.a && w.central.b ? { a: this._fac(w.central.a), b: this._fac(w.central.b) } : null;
    const description = [c.pitch.trim(), c.themes.trim() && `Themes: ${c.themes.trim()}`,
      central && `The central conflict: ${central.a.name} against ${central.b.name}${w.central.note.trim() ? `, over ${w.central.note.trim()}` : ''}.`].filter(Boolean).join('\n\n');
    const weak = new Map(w.threads.filter(t => t.type === 'weak' && t.a).map(t => [t.a, t.note.trim()]));
    const factions = w.factions.map(f => {
      const t = this._tpl(f.template_id);
      const st = SettingData.maxStability(f.tier);
      return { key: f.key, name: f.name.trim() || t?.name || 'Unnamed faction', line: f.line, kind: f.kind || t?.kind || '', template_id: f.template_id || '',
        parent_key: this._parentKey(f) || null, tier: f.tier,
        ...(t ? { assets: t.assets, methods: t.methods, description: [t.summary, t.local_presence && `In the city: ${t.local_presence}`].filter(Boolean).join('\n\n') } : {}),
        ...(weak.has(f.key) ? { stability: Math.max(1, st - 3), notes: `Losing its grip${weak.get(f.key) ? ': ' + weak.get(f.key) : '.'}` } : {}) };
    });
    // Relations: the grid, then the central conflict, then the threads' notes
    const rel = {};
    for (const [k, r] of Object.entries(w.relations)) if (r.value || r.note?.trim()) rel[k] = { value: r.value, notes: r.note?.trim() ? [r.note.trim()] : [] };
    const touch = (a, b) => rel[this._pairKey(a, b)] ||= { value: this._rel(a, b).value, notes: this._rel(a, b).note?.trim() ? [this._rel(a, b).note.trim()] : [] };
    if (central) { const r = touch(central.a.key, central.b.key); r.value = -3; r.notes.unshift(`The central conflict${w.central.note.trim() ? ': ' + w.central.note.trim() : '.'}`); }
    for (const t of w.threads) {
      if (t.type === 'weak' || !t.a || !t.b || t.a === t.b) continue;
      const A = this._fac(t.a).name, B = this._fac(t.b).name;
      touch(t.a, t.b).notes.push(t.type === 'debt' ? `${A} owes ${B}${t.note.trim() ? ': ' + t.note.trim() : '.'}` : `Secret pact between ${A} and ${B}${t.note.trim() ? ': ' + t.note.trim() : '.'}`);
    }
    const relations = Object.entries(rel).map(([k, r]) => { const [a, b] = k.split('|'); return { a, b, value: r.value, note: r.notes.join(' ').slice(0, 2000) }; });
    const places = w.places.filter(p => p.name.trim()).map(p => ({ key: p.key, name: p.name.trim(), kind: p.kind, line: p.line, rating: p.rating, asset: p.asset,
      holder: p.holder || null, contested: p.contested && p.contested !== p.holder ? [p.contested] : [] }));
    const cast = w.cast.filter(k => k.name.trim() && this._fac(k.faction)).map(k => ({ name: k.name.trim(), line: k.line, faction: k.faction, role: k.role,
      leader: k.leader, wants: k.wants, fears: k.fears, secret: k.secret }));
    const goals = w.factions.map(f => [f, w.goals[f.key]]).filter(([, g]) => g && g.pick !== 'none' && g.title?.trim())
      .map(([f, g]) => ({ faction: f.key, title: g.title.trim(), scope: this._fitScope(g.scope, f.tier), asset: g.asset, method: g.method,
        description: g.description || '', target_faction: g.target_faction && g.target_faction !== f.key ? g.target_faction : null, cadence_days: 7 }));
    return { city: { name: c.name.trim(), year: c.year.trim(), description, start_date: c.start_date || '' }, factions, relations, places, cast, goals };
  },
  _reviewHTML() {
    const p = this._payload(), name = k => escHtml(p.factions.find(f => f.key === k)?.name || '?');
    const li = items => items.length ? `<ul class="wizard-review-list">${items.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p class="setting-hint">None.</p>';
    return `<p class="setting-hint">This is what the wizard will create. Go back to change anything; nothing is written until you build.</p>
      <div class="wizard-review">
        <section><h4 class="wizard-sub">${escHtml(p.city.name)}${p.city.year ? ', ' + escHtml(p.city.year) : ''}</h4>
          ${p.city.start_date ? `<p>The story starts on ${escHtml(SettingUI._date(p.city.start_date))}.</p>` : '<p class="setting-hint">No start date: set one in the Calendar before advancing time.</p>'}
          ${p.city.description ? `<p class="wizard-pre">${escHtml(p.city.description)}</p>` : ''}</section>
        <section><h4 class="wizard-sub">Factions (${p.factions.length})</h4>${li(p.factions.map(f => `${SettingUI._glyph(f.line)} ${escHtml(f.name)} <span class="setting-hint">Tier ${f.tier}${f.parent_key ? ', under ' + name(f.parent_key) : ''}</span>`))}</section>
        <section><h4 class="wizard-sub">Relations (${p.relations.length})</h4>${li(p.relations.map(r => `${name(r.a)} and ${name(r.b)}: <span class="${SettingUI._relClass(r.value)}">${SettingUI._signed(r.value)} ${SettingData.RELATION[r.value]}</span>${r.note ? ` <span class="setting-hint">${escHtml(r.note)}</span>` : ''}`))}</section>
        <section><h4 class="wizard-sub">Places (${p.places.length})</h4>${li(p.places.map(x => `${escHtml(x.name)}${x.kind ? ` <span class="setting-kind">${escHtml(x.kind)}</span>` : ''}${x.holder ? `, held by ${name(x.holder)}` : ''}${x.contested.length ? `, contested by ${name(x.contested[0])}` : ''}`))}</section>
        <section><h4 class="wizard-sub">Faces (${p.cast.length})</h4>${li(p.cast.map(k => `${k.leader ? '♛ ' : ''}${escHtml(k.name)}${k.role ? `, ${escHtml(k.role)}` : ''} <span class="setting-hint">${name(k.faction)}</span>`))}</section>
        <section><h4 class="wizard-sub">Goals (${p.goals.length})</h4>${li(p.goals.map(g => `${name(g.faction)}: ${escHtml(g.title)} <span class="setting-hint">${escHtml(SettingEngine.SCOPES[g.scope].label)}${g.target_faction ? ', against ' + name(g.target_faction) : ''}</span>`))}</section>
      </div>`;
  },
  async _build() {
    const btn = $('#wz-build'); btn.disabled = true; btn.textContent = 'Building…';
    try {
      const r = await SettingUI._api('POST', `/api/living-settings/${this._sid}/wizard/build`, this._payload());
      clearTimeout(this._saveTimer);
      toast(`Built: ${r.factions} factions, ${r.cast} cast, ${r.places} places, ${r.goals} goals.`, 'success');
      SettingUI.open(this._sid, { from: this._from, tab: 'factions' });
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Build the city'; }
  },
};
