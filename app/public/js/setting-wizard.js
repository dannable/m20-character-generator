// The city wizard (SETTING-WIZARD-PLAN-2026-12-02.md §4): a guided build of a
// setting's factions, their conflicts and allegiances, places, faces (cast
// sketches) and first goals. The draft is saved to the setting as you go
// (PUT /api/living-settings/:id/wizard) and nothing is created until the last
// step sends it all to POST .../wizard/build, which writes it in one go.
// Depends on globals from app.js ($, $$, escHtml, toast, App, Chronicle) and on
// SettingData, SettingEngine and SettingUI.
const SettingWizard = {
  _sid: null, _from: null, _s: null, _w: null, _saveTimer: null, _empty: true,
  _tab: '', _fline: '', _fq: '', _pq: '', _focus: '',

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
    Router.set(`/settings/${sid}/wizard`, { view: 'wizard', id: sid });
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try {
      const [s, w] = await Promise.all([
        SettingUI._api('GET', `/api/living-settings/${sid}`),
        SettingUI._api('GET', `/api/living-settings/${sid}/wizard`),
        SettingData.loadTemplates(),
      ]);
      this._s = s; this._empty = w.empty;
      this._w = w.draft && typeof w.draft === 'object' ? w.draft : this._fresh(s);
      if (!w.draft && Array.isArray(opts.lines)) this._w.city.lines = opts.lines.filter(l => SettingData.LINES[l]);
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
    return `<option value="">${escHtml(blank)}</option>` + this._tree().map(([f, d]) => `<option value="${f.key}"${f.key === sel ? ' selected' : ''}>${'\u00a0\u00a0\u00a0'.repeat(d)}${escHtml(f.name)}</option>`).join('');
  },
  // The picked factions as a tree: each sub-faction under the faction it is part
  // of. [[faction, depth], …] in order; kids: parent key → its sub-factions.
  _kidsMap() {
    const m = new Map();
    for (const f of this._w.factions) { const p = this._parentKey(f); if (p) { if (!m.has(p)) m.set(p, []); m.get(p).push(f); } }
    return m;
  },
  _top() { return this._w.factions.filter(f => !this._parentKey(f)); },
  _tree() {
    const kids = this._kidsMap(), out = [], seen = new Set();
    const walk = (f, d) => { if (seen.has(f.key)) return; seen.add(f.key); out.push([f, d]); (kids.get(f.key) || []).forEach(k => walk(k, d + 1)); };
    this._top().forEach(f => walk(f, 0));
    for (const f of this._w.factions) if (!seen.has(f.key)) walk(f, 0);
    return out;
  },
  // Everything under a picked faction, at every level
  _below(key) {
    const kids = this._kidsMap(), out = [];
    const walk = k => (kids.get(k) || []).forEach(f => { out.push(f); walk(f.key); });
    walk(key);
    return out;
  },
  _rootOf(key) { let f = this._fac(key); for (let i = 0; f && i < 20; i++) { const p = this._parentKey(f); if (!p) return f; f = this._fac(p); } return f; },
  // The sourcebook factions under a template, at every level
  _tplKids(id) { return SettingData._templates.factions.filter(t => t.parent === id && t.id !== id); },
  _tplBelow(id) { const out = [], walk = i => this._tplKids(i).forEach(t => { if (!out.includes(t)) { out.push(t); walk(t.id); } }); walk(id); return out; },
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
  // Laid out like the character builder: the steps down a sidebar (a sticky
  // bar on phones) and Back / Save and leave / Next in a bar under the step.
  ROMAN: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'],
  _render() {
    const w = this._w, [key, title] = this.STEPS[w.step], max = this._maxStep();
    const body = this['_' + key + 'HTML']();
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page setting-page wizard-page" data-step="${key}">
        <div class="session-top">
          <h2 class="section-title" style="margin:0">City wizard: ${escHtml(w.city.name || this._s.name)}</h2>
        </div>
        ${this._empty ? '' : '<div class="setting-era-note">This setting already has factions. The wizard only adds: everything here is created alongside what is already there.</div>'}
        <div class="creator-layout wizard-layout">
          <aside class="creator-sidebar wizard-sidebar">
            <div class="sidebar-title">City wizard</div>
            <div class="sidebar-ref">${escHtml(w.city.name || this._s.name)}${w.city.year ? ', ' + escHtml(w.city.year) : ''}</div>
            <ol class="step-list wizard-step-list" aria-label="Steps">
              ${this.STEPS.map(([k, t], i) => `<li class="step-item${i === w.step ? ' active' : ''}${i < w.step ? ' completed' : ''}${i > max ? ' step-locked' : ''}" data-step="${i}"
                role="button" tabindex="${i > max ? -1 : 0}"${i > max ? ' aria-disabled="true"' : ''}${i === w.step ? ' aria-current="step"' : ''}>
                <span class="step-num">${this.ROMAN[i]}</span><span class="step-label">${escHtml(t)}</span></li>`).join('')}
            </ol>
          </aside>
          <div class="creator-content wizard-content">
            <div class="wizard-body" id="wz-body"><h3 class="wizard-title">${escHtml(title)}</h3>${body}</div>
            <div class="creator-nav wizard-nav">
              <button class="btn-secondary" id="wz-back"${w.step > 0 ? '' : ' style="visibility:hidden"'}>← Back</button>
              <div class="creator-nav-right">
                <button class="btn-ghost" id="wz-exit">Save and leave</button>
                ${key === 'review' ? '<button class="btn-primary" id="wz-build">Build the city</button>' : '<button class="btn-primary" id="wz-next">Next →</button>'}
              </div>
            </div>
          </div>
        </div>
      </div>`;
    this._wire();
    const cur = $('.wizard-step-list .step-item.active'), ol = $('.wizard-step-list');
    if (ol && cur && ol.scrollWidth > ol.clientWidth + 1) ol.scrollLeft = Math.max(0, cur.offsetLeft - (ol.clientWidth - cur.offsetWidth) / 2);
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
    $$('.wizard-step-list .step-item').forEach(li => {
      const go = () => { if (!li.classList.contains('step-locked') && +li.dataset.step !== w.step) this._go(+li.dataset.step); };
      li.addEventListener('click', go);
      li.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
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
    // Faction tabs (steps 5 and 6)
    $$('[data-ftab]').forEach(b => b.addEventListener('click', () => { this._tab = b.dataset.ftab; this._render(); $(`[data-ftab="${this._tab}"]`)?.focus(); }));
    $('#wz-ftab-pick')?.addEventListener('change', e => { this._tab = e.target.value; this._render(); $('#wz-ftab-pick')?.focus(); });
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
      for (const l of w.city.lines) for (const id of this.CORE[l] || []) if (this._tpl(id)) this._addTemplate(id, false);
    }
    if (key === 'faces') {
      for (const f of this._top()) if (!w.cast.some(k => k.faction === f.key && k.leader)) w.cast.push(this._sketch(f, true, false));
    }
    if (key === 'goals') {
      for (const f of this._top()) if (!w.goals[f.key]) w.goals[f.key] = this._defaultGoal(f);
    }
  },
  _leave() {
    if (this._from) Chronicle.showDetail(this._from.id); else App.showDashboard();
  },

  // A row of tabs, one per faction, for the steps that work faction by faction
  // Top-level factions only; the sub-factions of the one open sit in a row under it
  _facTabs(badge) {
    const w = this._w, top = this._top();
    if (!w.factions.some(f => f.key === this._tab)) this._tab = top[0]?.key || w.factions[0]?.key || '';
    const root = this._rootOf(this._tab), under = root ? this._tree().filter(([f]) => this._rootOf(f.key) === root && f !== root) : [];
    return `<div class="setting-tabs wizard-ftabs" role="tablist" aria-label="Factions">${top.map(f => `<button class="setting-tab${f === root ? ' active' : ''}" role="tab"
      aria-selected="${f === root}" data-ftab="${f.key}">${SettingUI._glyph(f.line)} ${escHtml(f.name)} <span class="wizard-ftab-badge">${badge(f)}</span>${this._below(f.key).length ? `<span class="wizard-ftab-under" title="${this._below(f.key).length} sub-factions">▣ ${this._below(f.key).length}</span>` : ''}</button>`).join('')}</div>
      ${under.length ? `<div class="wizard-subtabs" role="group" aria-label="Inside ${escHtml(root.name)}">
        <span class="wizard-subtabs-h">Inside ${escHtml(root.name)}</span>
        <button class="wizard-subtab${root.key === this._tab ? ' active' : ''}" data-ftab="${root.key}" aria-pressed="${root.key === this._tab}">${escHtml(root.name)} itself <span class="wizard-ftab-badge">${badge(root)}</span></button>
        ${under.map(([f, d]) => `<button class="wizard-subtab${f.key === this._tab ? ' active' : ''}" data-ftab="${f.key}" aria-pressed="${f.key === this._tab}" style="--depth:${d - 1}">${d > 1 ? '<span aria-hidden="true">› </span>' : ''}${escHtml(f.name)} <span class="wizard-ftab-badge">${badge(f)}</span></button>`).join('')}
      </div>` : ''}
      <div class="wizard-ftab-pick"><select class="form-input" id="wz-ftab-pick" aria-label="Faction">${this._tree().map(([f, d]) => `<option value="${f.key}"${f.key === this._tab ? ' selected' : ''}>${'\u00a0\u00a0\u00a0'.repeat(d)}${escHtml(f.name)} (${badge(f)})</option>`).join('')}</select></div>`;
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
        <div class="setting-chips">${SettingData.LINE_ORDER.map(l => `<label class="setting-chip wizard-line${c.lines.includes(l) ? ' active' : ''}"><input type="checkbox" value="${l}"${c.lines.includes(l) ? ' checked' : ''}> ${SettingUI._glyph(l)} ${escHtml(SettingData.LINES[l].label)}</label>`).join('')}</div>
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
  // Picking a faction picks its sub-factions too, at every level
  _addTemplate(id, below = true) {
    const t = this._tpl(id); if (!t) return 0;
    let n = 0;
    if (!this._w.factions.some(f => f.template_id === id)) {
      const [lo, hi] = t.tier_range || [1, 3];
      this._w.factions.push({ key: this._key('f'), template_id: id, name: t.name, line: t.line, kind: t.kind || '', tier: Math.round((lo + hi) / 2), stability_drop: 0 });
      n++;
    }
    if (below) for (const k of this._tplBelow(id)) n += this._addTemplate(k.id, false);
    return n;
  },
  // …and taking one away takes them with it
  _removeTree(key) {
    const under = this._below(key);
    for (const f of under) this._removeFaction(f.key);
    this._removeFaction(key);
    return under.length;
  },
  // The nearest of its template's ancestors that is picked too
  _parentKey(f) {
    for (const id of SettingData.ancestors(f.template_id)) { const p = this._w.factions.find(x => x.template_id === id); if (p) return p.key; }
    return '';
  },
  _kindLabel(k) { return String(k || '').replace(/[-_]+/g, ' '); },
  // A line's templates in groups: each top-level faction with everything under
  // it, then the ones that stand alone
  _groups(line) {
    const all = SettingData._templates.factions.filter(t => t.line === line);
    const ids = new Set(all.map(t => t.id));
    const kids = id => all.filter(t => t.parent === id && t.id !== id);
    const roots = all.filter(t => !t.parent || !ids.has(t.parent));
    const groups = [], alone = [];
    for (const r of roots) {
      const members = [], walk = (t, d) => { members.push([t, d]); if (d < 6) kids(t.id).forEach(k => walk(k, d + 1)); };
      walk(r, 0);
      if (members.length > 1) groups.push({ head: r, members }); else alone.push([r, 0]);
    }
    if (alone.length) groups.push({ head: null, members: alone });
    return groups;
  },
  _pickedHTML() {
    const w = this._w, top = this._top(), n = top.length, all = w.factions.length, kids = this._kidsMap();
    this._listOpen = this._listOpen || new Set();
    const row = f => {
      const t = this._tpl(f.template_id), [lo, hi] = t?.tier_range || [1, 5], under = this._below(f.key).length, open = this._listOpen.has(f.key);
      return `<div class="wizard-pick wizard-chosen" data-fkey="${f.key}">
            ${under ? `<button type="button" class="wizard-fold" data-lfold="${f.key}" aria-expanded="${open}" aria-controls="wz-lsub-${f.key}" title="${open ? 'Fold away' : 'Show'} its ${under} sub-faction${under === 1 ? '' : 's'}"><span class="wizard-fold-i" aria-hidden="true">▸</span><span class="wizard-fold-n">${under}</span></button>` : ''}
            ${SettingUI._glyph(f.line)}
            <input class="form-input" data-fname="${f.key}" value="${escHtml(f.name)}" maxlength="120" aria-label="Faction name">
            <select class="form-input" data-ftier="${f.key}" aria-label="Tier" title="${t ? `Sourcebook size: Tier ${lo}${hi !== lo ? '–' + hi : ''}` : 'Tier'}">${[1, 2, 3, 4, 5].map(i => `<option value="${i}"${i === f.tier ? ' selected' : ''}${t && (i < lo || i > hi) ? ' class="wizard-off"' : ''}>T${i}</option>`).join('')}</select>
            <button class="btn-ghost btn-sm wizard-x" data-fremove="${f.key}" aria-label="Remove ${escHtml(f.name)}${under ? ` and its ${under} sub-faction${under === 1 ? '' : 's'}` : ''}">✕</button>
          </div>`;
    };
    const node = f => {
      const ks = kids.get(f.key) || [];
      return `<div class="wizard-pick-node${ks.length ? ' has-kids' : ''}">${row(f)}${ks.length ? `<div class="wizard-pick-sub" id="wz-lsub-${f.key}"${this._listOpen.has(f.key) ? '' : ' hidden'}>${ks.map(node).join('')}</div>` : ''}</div>`;
    };
    return `<div class="wizard-picked-head">
        <h4 class="wizard-sub">In the city <span class="setting-count">${n}</span></h4>
        ${all > n ? `<span class="setting-hint">and ${all - n} sub-faction${all - n === 1 ? '' : 's'} inside them</span>` : ''}
        ${n && n < 4 ? '<span class="setting-hint">Fewer than four: maybe not enough sides for a good conflict.</span>' : ''}
        ${n > 10 ? '<span class="setting-hint">More than ten is a lot to keep moving. Consider leaving some for later.</span>' : ''}
      </div>
      <div class="wizard-picked">
        ${top.map(node).join('') || '<p class="setting-hint">None yet. Pick from the sourcebooks below, or add your own.</p>'}
      </div>
      <div class="wizard-row wizard-custom">
        <input class="form-input" id="wz-cname" placeholder="Your own faction, e.g. the dockworkers’ union" maxlength="120" aria-label="Your own faction">
        <select class="form-input" id="wz-cline" aria-label="Game line">${this._lineOpts(w.city.lines[0] || 'mortal')}</select>
        <button class="btn-secondary btn-sm" id="wz-cadd">Add</button>
      </div>`;
  },
  // One sourcebook faction as a card: name, type tags, summary. Also used by
  // the workspace's "+ From a sourcebook" picker (SettingUI._templatePicker).
  _cardHTML(t, depth, line, picked, tags = '') {
    const parent = depth > 1 ? this._tpl(t.parent) : null;
    const sum = t.summary || '';
    return `<button type="button" class="wizard-card${picked ? ' picked' : ''}" data-tid="${t.id}" aria-pressed="${picked}"
        data-search="${escHtml((t.name + ' ' + (t.kind || '') + ' ' + sum).toLowerCase())}">
      <span class="wizard-card-top"><span class="wizard-card-check" aria-hidden="true"></span><strong class="wizard-card-name">${escHtml(t.name)}</strong></span>
      <span class="wizard-card-tags">${t.kind ? `<span class="wizard-tag">${escHtml(this._kindLabel(t.kind))}</span>` : ''}${(this.CORE[line] || []).includes(t.id) ? '<span class="wizard-tag wizard-tag-core">usual core</span>' : ''}${tags}${parent ? `<span class="wizard-card-under">under ${escHtml(parent.name)}</span>` : ''}</span>
      <span class="wizard-card-sum">${escHtml(sum)}</span>
    </button>`;
  },
  // The row under a card: a fold showing how many it holds (and how many of
  // those are picked), and in the wizard a button to pick them all at once
  _foldHTML(t, open, chosen, pickAll) {
    const below = this._tplBelow(t.id), n = below.length, p = below.filter(k => chosen.has(k.id)).length;
    return `<div class="wizard-card-foot"><button type="button" class="wizard-fold wizard-card-fold" data-fold="${t.id}" aria-expanded="${open}" aria-controls="wz-sub-${t.id}">
      <span class="wizard-fold-i" aria-hidden="true">▸</span> ${n} inside<span class="wizard-fold-p" data-foldp="${t.id}">${p ? ` · ${p} picked` : ''}</span></button>
      ${pickAll ? `<button type="button" class="btn-ghost btn-sm wizard-pickall" data-pickall="${t.id}" aria-label="${p === n ? 'Leave out' : 'Pick'} all ${n} inside ${escHtml(t.name)}">${p === n ? 'Leave all out' : 'Pick all'}</button>` : ''}</div>`;
  },
  // A line's sourcebook factions as a tree of cards: each top-level faction
  // with its parts folded beneath it (open = the ids unfolded)
  _treeHTML(line, { chosen = new Set(), open = new Set(), tags = () => '', pickAll = false } = {}) {
    const node = (t, d) => {
      const kids = d < 6 ? this._tplKids(t.id) : [];
      return `<div class="wizard-cardwrap${kids.length ? ' has-kids' : ''}">${this._cardHTML(t, 0, line, chosen.has(t.id), tags(t))}${kids.length ? this._foldHTML(t, open.has(t.id), chosen, pickAll) : ''}</div>
        ${kids.length ? `<div class="wizard-subtree" id="wz-sub-${t.id}" data-sub="${t.id}"${open.has(t.id) ? '' : ' hidden'}><div class="wizard-cards">${kids.map(k => node(k, d + 1)).join('')}</div></div>` : ''}`;
    };
    const groups = this._groups(line);
    return groups.map(g => `<section class="wizard-group">
          <h5 class="wizard-group-h">${g.head ? escHtml(g.head.name) + ' and its parts' : (groups.length > 1 ? 'Standing alone' : '')}</h5>
          <div class="wizard-cards">${g.head ? node(g.head, 0) : g.members.map(([t]) => node(t, 0)).join('')}</div>
        </section>`).join('');
  },
  // Search a tree's panes: matching cards show, and so do the folds that hold
  // them (with their cards greyed for context). Returns whether any matched.
  _treeFilter(root, q, open, line) {
    q = (q || '').trim().toLowerCase();
    root.classList.toggle('searching', !!q);
    let any = false;
    $$('.wizard-pane', root).forEach(p => {
      let n = 0;
      $$('.wizard-cardwrap', p).forEach(c => { const card = $('.wizard-card', c), hit = !q || card.dataset.search.includes(q) || card.dataset.tid === q; c.hidden = !hit; c.classList.remove('is-context'); if (hit) n++; });
      // Deepest first, so a fold opens if anything at any depth inside it matches
      [...$$('.wizard-subtree', p)].reverse().forEach(sub => {
        const has = [...sub.querySelectorAll('.wizard-cardwrap')].some(c => !c.hidden);
        sub.hidden = q ? !has : !open.has(sub.dataset.sub);
        const wrap = sub.previousElementSibling;
        if (q && has && wrap?.hidden) { wrap.hidden = false; wrap.classList.add('is-context'); }
        const fold = wrap && $('[data-fold]', wrap); if (fold) fold.setAttribute('aria-expanded', !sub.hidden);
      });
      $$('.wizard-group', p).forEach(g => { g.hidden = !$$('.wizard-cardwrap', g).some(c => !c.hidden); });
      p.hidden = q ? !n : p.dataset.line !== line;
      if (!p.hidden && n) any = true;
    });
    return any;
  },
  // Fold buttons open and close their part of the tree
  _wireFolds(root, open) {
    $$('[data-fold]', root).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.fold, sub = $(`#wz-sub-${CSS.escape(id)}`, root); if (!sub) return;
      const show = sub.hidden;
      sub.hidden = !show; b.setAttribute('aria-expanded', show);
      if (show) open.add(id); else open.delete(id);
    }));
  },
  _factionsHTML() {
    const w = this._w;
    const chosen = new Set(w.factions.map(f => f.template_id).filter(Boolean));
    if (!w.city.lines.includes(this._fline)) this._fline = w.city.lines[0];
    this._pickOpen = this._pickOpen || new Set();
    const panes = w.city.lines.map(l => `<div class="wizard-pane" data-line="${l}"${l === this._fline ? '' : ' hidden'}>
        <h4 class="wizard-pane-h">${SettingUI._glyph(l)} ${escHtml(SettingData.LINES[l].label)}</h4>
        ${this._treeHTML(l, { chosen, open: this._pickOpen, pickAll: true }) || '<p class="setting-hint">No sourcebook factions for this line.</p>'}
      </div>`).join('');
    const count = l => SettingData._templates.factions.filter(t => t.line === l && chosen.has(t.id)).length;
    return `<p class="setting-hint">Pick the factions that matter in this city. A few from each line in play is plenty: four to ten in all keeps a city readable. The usual core of each line is picked to start you off. Picking a faction adds it alone; open what’s inside it to choose its parts, or pick them all.</p>
      <section class="wizard-picked-wrap" id="wz-picked">${this._pickedHTML()}</section>
      <section class="wizard-browse">
        <div class="wizard-browse-bar">
          <div class="setting-tabs wizard-linetabs" role="tablist" aria-label="Game lines">${w.city.lines.map(l => `<button class="setting-tab${l === this._fline ? ' active' : ''}" role="tab" aria-selected="${l === this._fline}" data-fline="${l}">${SettingUI._glyph(l)} ${escHtml(SettingData.LINES[l].label)} <span class="setting-count" data-fcount="${l}">${count(l) || ''}</span></button>`).join('')}</div>
          <input type="search" class="form-input setting-search" id="wz-fq" placeholder="Search every line" value="${escHtml(this._fq || '')}" aria-label="Search the sourcebooks">
        </div>
        <div class="wizard-panes" id="wz-panes">${panes}</div>
        <p class="setting-hint" id="wz-fnone" hidden>Nothing matches.</p>
      </section>`;
  },
  _wireFactions() {
    const w = this._w;
    const panes = $('#wz-panes'), fq = $('#wz-fq');
    const filter = () => {
      const q = (this._fq || '').trim().toLowerCase();
      $('#wz-fnone').hidden = this._treeFilter(panes, q, this._pickOpen, this._fline);
      $$('[data-fline]').forEach(b => { const on = !q && b.dataset.fline === this._fline; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    };
    fq.addEventListener('input', () => { this._fq = fq.value; filter(); });
    $$('[data-fline]').forEach(b => b.addEventListener('click', () => { this._fline = b.dataset.fline; this._fq = ''; fq.value = ''; filter(); }));
    filter();
    const counts = () => {
      const chosen = new Set(w.factions.map(f => f.template_id));
      $$('[data-fcount]').forEach(s => { s.textContent = SettingData._templates.factions.filter(t => t.line === s.dataset.fcount && chosen.has(t.id)).length || ''; });
    };
    // The picked strip redraws on its own so the browser keeps its place
    const redrawPicked = () => { $('#wz-picked').innerHTML = this._pickedHTML(); wirePicked(); counts(); };
    // Every card and fold count, after a pick that may have changed many at once
    const syncCard = () => {
      const chosen = new Set(w.factions.map(f => f.template_id).filter(Boolean));
      $$('.wizard-card', panes).forEach(c => { const on = chosen.has(c.dataset.tid); c.classList.toggle('picked', on); c.setAttribute('aria-pressed', on); });
      $$('[data-foldp]', panes).forEach(s => { const p = this._tplBelow(s.dataset.foldp).filter(k => chosen.has(k.id)).length; s.textContent = p ? ` · ${p} picked` : ''; });
      $$('[data-pickall]', panes).forEach(b => {
        const below = this._tplBelow(b.dataset.pickall), all = below.every(k => chosen.has(k.id));
        b.textContent = all ? 'Leave all out' : 'Pick all';
        b.setAttribute('aria-label', `${all ? 'Leave out' : 'Pick'} all ${below.length} inside ${this._tpl(b.dataset.pickall)?.name || ''}`);
      });
    };
    // Pick all: everything inside a faction (and the faction itself); again to leave them all out
    $$('[data-pickall]', panes).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.pickall, t = this._tpl(id), below = this._tplBelow(id);
      const chosen = new Set(w.factions.map(f => f.template_id));
      if (below.every(k => chosen.has(k.id))) {
        for (const k of below) { const f = w.factions.find(x => x.template_id === k.id); if (f) this._removeFaction(f.key); }
        toast(`Left out everything inside ${t?.name || 'it'}.`);
      } else {
        const n = this._addTemplate(id);
        toast(`Added ${n} faction${n === 1 ? '' : 's'} from ${t?.name || 'it'}.`);
      }
      syncCard(); this._save(); redrawPicked();
    }));
    $$('.wizard-card', panes).forEach(c => c.addEventListener('click', () => {
      const id = c.dataset.tid, have = w.factions.find(f => f.template_id === id), t = this._tpl(id);
      if (have) {
        const n = this._removeTree(have.key);
        if (n) toast(`Removed ${t?.name || 'it'} and ${n} sub-faction${n === 1 ? '' : 's'} under it.`);
      } else {
        this._addTemplate(id, false);
      }
      syncCard(); this._save(); redrawPicked();
    }));
    this._wireFolds(panes, this._pickOpen);
    const wirePicked = () => {
      $$('[data-fname]').forEach(el => el.addEventListener('input', () => { this._fac(el.dataset.fname).name = el.value; this._save(); }));
      $$('[data-ftier]').forEach(el => el.addEventListener('change', () => { this._fac(el.dataset.ftier).tier = +el.value; this._save(); }));
      $$('[data-fremove]').forEach(b => b.addEventListener('click', () => {
        this._removeTree(b.dataset.fremove); this._save(); redrawPicked(); syncCard();
      }));
      $$('[data-lfold]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.lfold, sub = $(`#wz-lsub-${CSS.escape(k)}`); if (!sub) return;
        const open = sub.hidden;
        sub.hidden = !open; b.setAttribute('aria-expanded', open);
        if (open) this._listOpen.add(k); else this._listOpen.delete(k);
      }));
      const add = () => {
        const name = $('#wz-cname').value.trim();
        if (!name) { toast('Name your faction.', 'error'); return; }
        w.factions.push({ key: this._key('f'), template_id: '', name, line: $('#wz-cline').value, kind: '', tier: 2, stability_drop: 0 });
        this._save(); redrawPicked(); $('#wz-cname')?.focus();
      };
      $('#wz-cadd').addEventListener('click', add);
      $('#wz-cname').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    };
    wirePicked();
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
  // The pairs worth a word from the books: top-level factions with each other, and
  // sub-factions with their siblings (the clans with each other, not with every Tradition)
  _pairs() {
    const f = this._w.factions, par = new Map(f.map(x => [x.key, this._parentKey(x)])), out = [];
    for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) if (par.get(f[i].key) === par.get(f[j].key)) out.push([f[i], f[j]]);
    return out;
  },
  THREADS: {
    debt:   { add: 'Someone owes someone', verb: 'owes', note: 'What is owed?' },
    pact:   { add: 'A secret pact', verb: 'is secretly working with', note: 'What are they up to?' },
    weak:   { add: 'A faction losing its grip', verb: 'is losing its grip', note: 'Why is it slipping?', solo: true },
    custom: { add: 'Your own thread', verb: '', note: 'What ties them? e.g. share a lover, fear the same ghost' },
  },
  _conflictHTML() {
    const w = this._w;
    if (!w.factions.some(f => f.key === this._focus)) this._focus = w.central.a || w.factions[0]?.key || '';
    const thread = (t, i) => {
      const T = this.THREADS[t.type] || this.THREADS.custom;
      return `<div class="wizard-thread" data-thread="${i}">
        <select class="form-input" data-tha aria-label="Faction">${this._facOpts(t.a, 'Pick a faction')}</select>
        ${T.solo ? `<span>${T.verb}</span>` : t.type === 'custom'
          ? `<span>and</span><select class="form-input" data-thb aria-label="Other faction (optional)">${this._facOpts(t.b, 'No one else')}</select>`
          : `<span>${T.verb}</span><select class="form-input" data-thb aria-label="Other faction">${this._facOpts(t.b, 'Pick a faction')}</select>`}
        <input class="form-input wizard-thread-note" data-thn value="${escHtml(t.note)}" placeholder="${escHtml(T.note)}" maxlength="300" aria-label="${escHtml(T.note)}">
        <button class="btn-ghost btn-sm wizard-x" data-thdel aria-label="Remove this thread">✕</button>
      </div>`;
    };
    return `<p class="setting-hint">Who stands with whom, and who is at whose throat. Scores run from −3 (at war) to +3 (allied).</p>
      <section class="wizard-section wizard-central">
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
        <p class="setting-hint">Pick a faction to see how it stands with each of the others; click a name to see it from there. Once the city is built, the Web tab draws it all as a map.</p>
        <div class="wizard-web-panel" id="wz-relpanel">${this._relPanelHTML()}</div>
      </section>
      <section class="wizard-section">
        <h4 class="wizard-sub">Threads</h4>
        <p class="setting-hint">The less obvious ties that make a city feel lived in. Each becomes a link on the Web map; one about a single faction becomes a thread of its own.</p>
        ${w.threads.map(thread).join('')}
        <div class="wizard-row">
          ${Object.entries(this.THREADS).map(([k, T]) => `<button class="btn-ghost btn-sm" data-thadd="${k}">+ ${escHtml(T.add)}</button>`).join('')}
        </div>
      </section>`;
  },
  // The focused faction's view of everyone else, strongest ties first
  _relPanelHTML() {
    const w = this._w, me = this._fac(this._focus);
    if (!me) return '<p class="setting-hint">No factions yet.</p>';
    const order = (a, b) => (Math.abs(b.r.value) - Math.abs(a.r.value)) || (b.r.value - a.r.value) || (!!b.r.note - !!a.r.note);
    const top = this._top().filter(f => f.key !== me.key).map(f => ({ f, r: this._rel(me.key, f.key) })).sort(order);
    const central = k => w.central.a && w.central.b && [w.central.a, w.central.b].includes(me.key) && [w.central.a, w.central.b].includes(k);
    const rel = ({ f, r }) => `<div class="wizard-rel" data-other="${f.key}">
        <button type="button" class="wizard-rel-name" data-goto="${f.key}" title="See it from ${escHtml(f.name)}">${SettingUI._glyph(f.line)} ${escHtml(f.name)}${central(f.key) ? ' <span class="wizard-tag wizard-tag-war">central conflict</span>' : ''}</button>
        <select class="form-input wizard-rel-v ${SettingUI._relClass(r.value)}" data-relv aria-label="${escHtml(me.name)} and ${escHtml(f.name)}">${[3, 2, 1, 0, -1, -2, -3].map(n => `<option value="${n}"${n === r.value ? ' selected' : ''}>${SettingUI._signed(n)} ${SettingData.RELATION[n]}</option>`).join('')}</select>
        <input class="form-input wizard-rel-note" data-reln value="${escHtml(r.note)}" placeholder="Why?" maxlength="300" aria-label="Why, ${escHtml(f.name)}">
      </div>`;
    // Under each faction, folded: its sub-factions (open if any is already set, or holds the one seen from)
    const sub = (f, label = `inside ${f.name}`) => {
      const under = this._below(f.key).filter(x => x.key !== me.key).map(x => ({ f: x, r: this._rel(me.key, x.key) })).sort(order);
      if (!under.length) return '';
      const set = under.filter(o => o.r.value || o.r.note).length;
      return `<details class="wizard-rel-sub"${set || this._below(f.key).some(x => x.key === me.key) ? ' open' : ''}>
        <summary>${under.length} ${escHtml(label)}${set ? ` <span class="setting-hint">· ${set} set</span>` : ''}</summary>
        <div class="wizard-rel-subrows">${under.map(rel).join('')}</div></details>`;
    };
    // The one seen from, if it heads a tree: how it stands with its own sub-factions
    const mine = this._parentKey(me) ? '' : sub(me, `inside ${me.name} itself`);
    return `<div class="wizard-focus">
        <label class="form-label" for="wz-focus">Seen from</label>
        <select class="form-input" id="wz-focus">${this._facOpts(me.key, '').replace('<option value="">' + '</option>', '')}</select>
      </div>
      <div class="wizard-rels">${top.map(o => rel(o) + sub(o.f)).join('') || (w.factions.length > 1 ? '' : '<p class="setting-hint">Add another faction to set how they get along.</p>')}${mine}</div>`;
  },
  _wireConflict() {
    const w = this._w;
    const central = () => {
      w.central.a = $('#wz-ca').value; w.central.b = $('#wz-cb').value;
      if (w.central.a && w.central.a === w.central.b) { toast('Pick two different sides.', 'error'); w.central.b = ''; }
      if (w.central.a && w.central.b) this._setRel(w.central.a, w.central.b, { value: -3 });
      if (w.central.a) this._focus = w.central.a;
      this._save(); this._render();
    };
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
    this._wireRelPanel();
    $$('[data-thadd]').forEach(b => b.addEventListener('click', () => { w.threads.push({ type: b.dataset.thadd, a: '', b: '', note: '' }); this._save(); this._render(); }));
    $$('.wizard-thread').forEach(row => {
      const t = w.threads[+row.dataset.thread];
      $('[data-tha]', row).addEventListener('change', e => { t.a = e.target.value; this._save(); });
      $('[data-thb]', row)?.addEventListener('change', e => { t.b = e.target.value; this._save(); });
      $('[data-thn]', row).addEventListener('input', e => { t.note = e.target.value; this._save(); });
      $('[data-thdel]', row).addEventListener('click', () => { w.threads.splice(+row.dataset.thread, 1); this._save(); this._render(); });
    });
  },
  _setFocus(key) {
    if (!key || key === this._focus) return;
    this._focus = key;
    $('#wz-relpanel').innerHTML = this._relPanelHTML();
    this._wireRelPanel();
    $('#wz-focus')?.focus();
  },
  _wireRelPanel() {
    const me = this._focus;
    $('#wz-focus')?.addEventListener('change', e => this._setFocus(e.target.value));
    $$('#wz-relpanel .wizard-rel').forEach(row => {
      const other = row.dataset.other;
      $('[data-goto]', row).addEventListener('click', () => this._setFocus(other));
      $('[data-relv]', row).addEventListener('change', e => {
        this._setRel(me, other, { value: +e.target.value });
        e.target.className = `form-input wizard-rel-v ${SettingUI._relClass(+e.target.value)}`;
        this._save();
      });
      $('[data-reln]', row).addEventListener('input', e => { this._setRel(me, other, { note: e.target.value }); this._save(); });
    });
  },

  // ── 4. Places ──────────────────────────────────────────────────────────────
  // Place types named after one real city or one book's set piece read oddly
  // as suggestions for a new city, so the wizard leaves them out
  PLACE_SKIP: new Set(['combat-college', 'foundation-house', 'sad-virginia-retreat', 'sad-evidence-vault', 'nsa-training-facility', 'the-bunker',
    'arca-lab', 'danger-zone-city', 'convent-saint-joan', 'parliament-of-dreams', 'caern-type', 'chaoscope-checkpoint', 'symposium-site',
    'horizon-construct', 'room-101']),
  // …and the rest lose the one city or club named in brackets
  _placeName(p) { return p.name.replace(/\s*\((?:e\.g\.[^)]*|Papillon|Barstow|Detroit model)\)/i, '').trim(); },
  _placeTypes() {
    return SettingData._templates.place_types.filter(p => this._w.city.lines.includes(p.line) && !this.PLACE_SKIP.has(p.id));
  },
  _placesHTML() {
    const w = this._w, types = this._placeTypes();
    const byLine = w.city.lines.map(l => [l, types.filter(p => p.line === l)]).filter(([, ps]) => ps.length);
    return `<p class="setting-hint">The ground they fight over: a Node, an Elysium, a caern, a freehold, a Haunt, a precinct house. Holding a place gives its holder extra dice on goals that use the Asset it feeds. A few is plenty; you can add more later.</p>
      <div class="wizard-place-bar">
        <input type="search" class="form-input setting-search" id="wz-pq" placeholder="Filter kinds of place" aria-label="Filter kinds of place" value="${escHtml(this._pq || '')}">
        <button class="btn-secondary btn-sm" id="wz-pcustom">+ Custom place</button>
      </div>
      <div class="wizard-place-types" id="wz-ptypes">
        ${byLine.map(([l, ps]) => `<div class="wizard-ptype-line" data-line="${l}">
          <span class="wizard-ptype-h">${SettingUI._glyph(l)} ${escHtml(SettingData.LINES[l].label)}</span>
          <div class="setting-chips">${ps.map(p => `<button class="setting-chip" data-ptype="${escHtml(p.id)}" title="${escHtml(p.summary || '')}" data-search="${escHtml((this._placeName(p) + ' ' + (p.summary || '')).toLowerCase())}">+ ${escHtml(this._placeName(p))}</button>`).join('')}</div>
        </div>`).join('')}
        <p class="setting-hint" id="wz-pnone" hidden>No kind of place matches. Use <strong>+ Custom place</strong> to add your own.</p>
      </div>
      <h4 class="wizard-sub wizard-places-h">In the city <span class="setting-count">${w.places.length}</span></h4>
      <div class="wizard-places">
      ${w.places.map((p, i) => `<div class="wizard-place" data-place="${i}">
        <div class="wizard-place-head">
          <input class="form-input wizard-place-name" data-pf="name" value="${escHtml(p.name)}" placeholder="Name this place" maxlength="120" aria-label="Place name">
          <button class="btn-ghost btn-sm wizard-x" data-pdel aria-label="Delete ${escHtml(p.name || 'this place')}" title="Delete this place">✕</button>
        </div>
        <div class="wizard-place-grid">
          <label class="wizard-field">Kind <input class="form-input" data-pf="kind" value="${escHtml(p.kind)}" placeholder="Kind" maxlength="60" list="wz-kinds"></label>
          <label class="wizard-field">Rating <select class="form-input" data-pf="rating">${[1, 2, 3, 4, 5].map(n => `<option${n === p.rating ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="wizard-field">Feeds <select class="form-input" data-pf="asset">${this._assetOpts(p.asset, 'Nothing')}</select></label>
          <label class="wizard-field">Held by <select class="form-input" data-pf="holder">${this._facOpts(p.holder, 'Nobody')}</select></label>
          <label class="wizard-field">Contested by <select class="form-input" data-pf="contested">${this._facOpts(p.contested, 'Nobody')}</select></label>
        </div>
      </div>`).join('') || '<p class="setting-hint">No places yet. Pick a kind above, or add a custom place.</p>'}
      </div>
      <datalist id="wz-kinds">${types.map(p => `<option value="${escHtml(this._placeName(p))}">`).join('')}</datalist>`;
  },
  _wirePlaces() {
    const w = this._w, pq = $('#wz-pq');
    const filter = () => {
      const q = (this._pq || '').trim().toLowerCase(); let any = false;
      $$('#wz-ptypes [data-ptype]').forEach(c => { c.hidden = !!q && !c.dataset.search.includes(q); if (!c.hidden) any = true; });
      $$('.wizard-ptype-line').forEach(l => { l.hidden = !$$('[data-ptype]', l).some(c => !c.hidden); });
      $('#wz-pnone').hidden = any;
    };
    pq.addEventListener('input', () => { this._pq = pq.value; filter(); });
    filter();
    const add = t => {
      w.places.push({ key: this._key('p'), name: '', kind: t ? this._placeName(t) : '', line: t?.line || w.city.lines[0] || 'mortal', rating: 2, asset: '', holder: '', contested: '' });
      this._save(); this._render();
      $$('.wizard-place').at(-1)?.querySelector('[data-pf="name"]')?.focus();
    };
    $('#wz-pcustom').addEventListener('click', () => add(null));
    $$('[data-ptype]').forEach(b => b.addEventListener('click', () => add(SettingData._templates.place_types.find(p => p.id === b.dataset.ptype))));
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
        ${k.leader ? '' : '<button class="btn-ghost btn-sm wizard-x" data-kdel aria-label="Remove">✕</button>'}
      </div>
      <div class="wizard-face-hooks">
        <label>Wants <input class="form-input" data-kf="wants" value="${escHtml(k.wants)}" maxlength="300"></label>
        <label>Fears <input class="form-input" data-kf="fears" value="${escHtml(k.fears)}" maxlength="300"></label>
        <label>Secret <input class="form-input" data-kf="secret" value="${escHtml(k.secret)}" maxlength="300"></label>
      </div>
    </div>`;
    const tabs = this._facTabs(f => { const n = w.cast.filter(k => k.faction === f.key && k.name.trim()).length; return n ? n : '–'; });
    const f = this._fac(this._tab);
    if (f && !w.cast.some(k => k.faction === f.key && k.leader)) w.cast.push(this._sketch(f, true, false));
    const ks = f ? w.cast.filter(k => k.faction === f.key) : [];
    return `<p class="setting-hint">A face for each faction: its leader, and up to two others worth knowing. A name, a role and a line each of what they want, fear and hide is enough; flesh them out later in the Cast tab. <strong>Suggest</strong> fills any blanks, and a leader with no name is left out.</p>
      ${tabs}
      ${f ? `<section class="wizard-tabpanel" role="tabpanel">
        ${ks.map(row).join('')}
        <div class="wizard-row">
          ${ks.filter(k => !k.leader).length < 2 ? `<button class="btn-ghost btn-sm" data-kadd="${f.key}">+ Someone else worth knowing</button>` : ''}
          <button class="btn-ghost btn-sm" id="wz-ksuggest-all" title="Fill every blank for every faction">Suggest for every faction</button>
        </div>
      </section>` : ''}`;
  },
  _wireFaces() {
    const w = this._w;
    const fill = k => { const s = this._sketch(this._fac(k.faction), k.leader); for (const f of ['name', 'role', 'wants', 'fears', 'secret']) if (!k[f]?.trim()) k[f] = s[f]; };
    $$('.wizard-face').forEach(row => {
      const k = w.cast.find(x => x.key === row.dataset.face);
      $$('[data-kf]', row).forEach(el => el.addEventListener('input', () => { k[el.dataset.kf] = el.value; this._save(); }));
      $('[data-ksuggest]', row).addEventListener('click', () => { fill(k); this._save(); this._render(); });
      $('[data-kdel]', row)?.addEventListener('click', () => { w.cast = w.cast.filter(x => x !== k); this._save(); this._render(); });
    });
    $$('[data-kadd]').forEach(b => b.addEventListener('click', () => { w.cast.push(this._sketch(this._fac(b.dataset.kadd), false)); this._save(); this._render(); }));
    $('#wz-ksuggest-all')?.addEventListener('click', () => { w.cast.filter(k => this._fac(k.faction)).forEach(fill); this._save(); this._render(); });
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
    const tabs = this._facTabs(f => { const g = w.goals[f.key]; return g && g.pick !== 'none' && g.title?.trim() ? '✓' : '–'; });
    const f = this._fac(this._tab);
    if (!f) return tabs;
    const g = w.goals[f.key] || (w.goals[f.key] = this._defaultGoal(f));
    const ideas = this._ideas(f);
    return `<p class="setting-hint">One goal to start each faction moving. Pick a sourcebook idea or write your own; it rolls weekly from the start date. The two sides of the central conflict are already aimed at each other.</p>
      ${tabs}
      <section class="wizard-tabpanel wizard-goal" role="tabpanel" data-goal="${f.key}">
        <div class="wizard-row">
          <select class="form-input" data-gpick aria-label="Goal">${ideas.map((idea, i) => `<option value="${i}"${g.pick === String(i) ? ' selected' : ''}>${escHtml(idea.title)}</option>`).join('')}
            <option value="custom"${g.pick === 'custom' ? ' selected' : ''}>Write my own…</option><option value="none"${g.pick === 'none' ? ' selected' : ''}>No goal yet</option></select>
        </div>
        ${g.pick === 'none' ? '' : `<div class="wizard-row">
          <input class="form-input wizard-goal-title" data-gf="title" value="${escHtml(g.title)}" maxlength="120" aria-label="Goal title"${g.pick !== 'custom' ? '' : ' placeholder="What do they want?"'}>
        </div>
        <div class="wizard-goal-grid">
          <label class="wizard-field">Scope <select class="form-input" data-gf="scope">${SettingEngine.SCOPE_ORDER.filter(s => SettingEngine.scopeAllowed(s, [f.tier])).map(s => `<option value="${s}"${s === g.scope ? ' selected' : ''}>${escHtml(SettingEngine.SCOPES[s].label)}</option>`).join('')}</select></label>
          <label class="wizard-field">Rolls <select class="form-input" data-gf="asset">${this._assetOpts(g.asset)}</select></label>
          <label class="wizard-field">Plus <select class="form-input" data-gf="method">${this._methodOpts(g.method)}</select></label>
          <label class="wizard-field">Against <select class="form-input" data-gf="target_faction">${this._facOpts(g.target_faction, 'No one in particular').replace(`<option value="${f.key}"`, `<option disabled value="${f.key}"`)}</select></label>
        </div>
        ${g.description ? `<p class="setting-hint">${escHtml(g.description)}</p>` : ''}`}
      </section>`;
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
      $$('[data-gf]', sec).forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        g()[el.dataset.gf] = el.value; this._save();
        if (el.dataset.gf === 'title') { const b = $(`[data-ftab="${f.key}"] .wizard-ftab-badge`); if (b) b.textContent = el.value.trim() ? '✓' : '–'; }
      }));
    });
  },

  // ── 7. Review and build ────────────────────────────────────────────────────
  _payload() {
    const w = this._w, c = w.city;
    const central = w.central.a && w.central.b ? { a: this._fac(w.central.a), b: this._fac(w.central.b) } : null;
    const description = [c.pitch.trim(), c.themes.trim() && `Themes: ${c.themes.trim()}`,
      central && `The central conflict: ${central.a.name} against ${central.b.name}${w.central.note.trim() ? `, over ${w.central.note.trim()}` : ''}.`].filter(Boolean).join('\n\n');
    const weak = new Map(w.threads.filter(t => t.type === 'weak' && t.a).map(t => [t.a, t.note.trim()]));
    // A faction's notes: losing its grip
    const notes = key => (weak.has(key) ? `Losing its grip${weak.get(key) ? ': ' + weak.get(key) : '.'}` : '').slice(0, 4000);
    const factions = w.factions.map(f => {
      const t = this._tpl(f.template_id);
      const st = SettingData.maxStability(f.tier);
      return { key: f.key, name: f.name.trim() || t?.name || 'Unnamed faction', line: f.line, kind: f.kind || t?.kind || '', template_id: f.template_id || '',
        parent_key: this._parentKey(f) || null, tier: f.tier,
        ...(t ? { assets: t.assets, methods: t.methods, description: [t.summary, t.local_presence && `In the city: ${t.local_presence}`].filter(Boolean).join('\n\n') } : {}),
        ...(weak.has(f.key) ? { stability: Math.max(1, st - 3) } : {}),
        ...(notes(f.key) ? { notes: notes(f.key) } : {}) };
    });
    // Relations: the grid, then the central conflict
    const rel = {};
    for (const [k, r] of Object.entries(w.relations)) if (r.value || r.note?.trim()) rel[k] = { value: r.value, notes: r.note?.trim() ? [r.note.trim()] : [] };
    const touch = (a, b) => rel[this._pairKey(a, b)] ||= { value: this._rel(a, b).value, notes: this._rel(a, b).note?.trim() ? [this._rel(a, b).note.trim()] : [] };
    if (central) { const r = touch(central.a.key, central.b.key); r.value = -3; r.notes.unshift(`The central conflict${w.central.note.trim() ? ': ' + w.central.note.trim() : '.'}`); }
    const { threads, links } = this._threadLinks();
    const relations = Object.entries(rel).map(([k, r]) => { const [a, b] = k.split('|'); return { a, b, value: r.value, note: r.notes.join(' ').slice(0, 2000) }; });
    const places = w.places.filter(p => p.name.trim()).map(p => ({ key: p.key, name: p.name.trim(), kind: p.kind, line: p.line, rating: p.rating, asset: p.asset,
      holder: p.holder || null, contested: p.contested && p.contested !== p.holder ? [p.contested] : [] }));
    const cast = w.cast.filter(k => k.name.trim() && this._fac(k.faction)).map(k => ({ name: k.name.trim(), line: k.line, faction: k.faction, role: k.role,
      leader: k.leader, wants: k.wants, fears: k.fears, secret: k.secret }));
    const goals = w.factions.map(f => [f, w.goals[f.key]]).filter(([, g]) => g && g.pick !== 'none' && g.title?.trim())
      .map(([f, g]) => ({ faction: f.key, title: g.title.trim(), scope: this._fitScope(g.scope, f.tier), asset: g.asset, method: g.method,
        description: g.description || '', target_faction: g.target_faction && g.target_faction !== f.key ? g.target_faction : null, cadence_days: 7 }));
    return { city: { name: c.name.trim(), year: c.year.trim(), description, start_date: c.start_date || '' }, factions, relations, places, cast, goals, threads, links };
  },
  // The Threads section, as the Web's links: someone owes someone (a boon),
  // a secret pact (a Storyteller-only alliance), your own thread between two
  // factions (they know each other, labelled), or about one faction alone (a
  // thread node it is caught up in)
  _threadLinks() {
    const threads = [], links = [], F = k => ({ kind: 'faction', key: k });
    for (const t of this._w.threads) {
      if (t.type === 'weak' || !t.a || !this._fac(t.a)) continue;
      const note = String(t.note || '').trim(), two = t.b && t.b !== t.a && this._fac(t.b);
      const label = note.length > 60 ? note.slice(0, 59) + '…' : note;
      if (t.type === 'debt' && two) links.push({ a: F(t.a), b: F(t.b), type: 'boon', notes: note });
      else if (t.type === 'pact' && two) links.push({ a: F(t.a), b: F(t.b), type: 'ally', hidden: true, label: 'Secret pact', notes: note });
      else if (t.type === 'custom' && two) links.push({ a: F(t.a), b: F(t.b), type: 'neutral', label, notes: note });
      else if (t.type === 'custom' && note) {
        const key = 't' + (threads.length + 1);
        threads.push({ key, name: label, kind: 'plot', description: note });
        links.push({ a: F(t.a), b: { kind: 'thread', key }, type: 'involved', notes: '' });
      }
    }
    return { threads, links };
  },
  // A starter web for the new-setting form: the usual core of each line, and
  // how they stand with each other according to the books. Nothing else.
  starterPayload(city) {
    const keep = this._w;
    try {
      this._w = this._fresh({ name: city.name, year: city.year || '', calendar_now: '' });
      this._w.city.lines = [...city.lines];
      for (const l of city.lines) for (const id of this.CORE[l] || []) if (this._tpl(id)) this._addTemplate(id, false);
      for (const [a, b] of this._pairs()) {
        const s = this._bookRelation(a, b);
        if (s) this._setRel(a.key, b.key, { value: s.value, note: s.why[0].toUpperCase() + s.why.slice(1) + '.' });
      }
      return this._payload();
    } finally { this._w = keep; }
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
        <section><h4 class="wizard-sub">Links on the Web (${p.links.length})</h4>${li(p.links.map(l => {
          const end = e => e.kind === 'thread' ? `<em>${escHtml(p.threads.find(t => t.key === e.key)?.name || '?')}</em>` : name(e.key);
          const T = WebModel.TYPES[l.type];
          return `${end(l.a)} ${escHtml(T.from)} ${end(l.b)}${l.label && l.label !== T.label ? ` <span class="setting-hint">“${escHtml(l.label)}”</span>` : ''}${l.hidden ? ' <span class="setting-hint">(Storyteller only)</span>' : ''}`; }))}</section>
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
      toast(`Built: ${r.factions} factions, ${r.cast} cast, ${r.places} places, ${r.goals} goals, ${r.links || 0} links.`, 'success');
      SettingUI.open(this._sid, { from: this._from, tab: 'web' });
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Build the city'; }
  },
};
