/* ═══════════════════════════════════════════════════════════════════════════
   NPC builder and library (NPC-VAMPIRE-PLAN-2026-12-14, phase 2)

   Two kinds of NPC:
   - a STAT BLOCK, in the format M20 Gods & Monsters and M20 Appendix I print
     their characters in (character_type 'statblock', see server/statblock.js),
     for anything from a beat cop to an Umbrood Lord;
   - a FULL SHEET, made in the guided creator or Free Build like a player's
     character (App.showNpcDialog).

   NPCs live in a chronicle or in their Storyteller's own library; a library
   NPC can be copied into any chronicle they run, or saved as a template.
   The book catalogue (js/data-npc.js) is loaded the first time it's needed.
   ═══════════════════════════════════════════════════════════════════════════ */
const NpcUI = {
  DATA_URL: '/js/data-npc.js?v=1',
  _loading: null,

  // ── The catalogue ──────────────────────────────────────────────────────────
  data() {
    if (typeof NPC_DATA !== 'undefined') return Promise.resolve(NPC_DATA);
    if (!this._loading) {
      this._loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = this.DATA_URL;
        s.onload = () => resolve(NPC_DATA);
        s.onerror = () => { this._loading = null; reject(new Error('The NPC catalogue did not load')); };
        document.head.appendChild(s);
      });
    }
    return this._loading;
  },
  cat(id) { return NPC_DATA.CATEGORIES.find(c => c.id === id) || null; },
  template(id) { return NPC_DATA.TEMPLATES.find(t => t.id === id) || null; },
  book(t) { return t?.book ? `${t.book === 'GM' ? 'Gods & Monsters' : 'M20'}${t.page ? ' p. ' + t.page : ''}` : ''; },

  // What each trait model shows, in stat-block order
  MODELS: {
    mortal:    { label: 'Mortal',              attrs: 'all',    sections: ['abilities', 'backgrounds', 'willpower', 'health', 'armor', 'attacks', 'merits', 'equipment'] },
    powered:   { label: 'Mortal with powers',  attrs: 'all',    sections: ['abilities', 'backgrounds', 'willpower', 'pools', 'health', 'armor', 'attacks', 'powers', 'advantages', 'merits', 'equipment'], pools: ['blood', 'blood_per_turn', 'rage', 'glamour', 'countermagick'] },
    mage:      { label: 'Mage',                attrs: 'all',    sections: ['abilities', 'backgrounds', 'willpower', 'pools', 'spheres', 'focus', 'health', 'armor', 'attacks', 'merits', 'equipment'], pools: ['arete', 'quintessence', 'paradox'] },
    material:  { label: 'Creature',            attrs: 'all',    sections: ['abilities', 'willpower', 'pools', 'health', 'armor', 'attacks', 'advantages', 'charms', 'powers', 'merits'], pools: ['rage', 'gnosis', 'essence'] },
    animal:    { label: 'Animal',              attrs: 'animal', sections: ['abilities', 'willpower', 'health', 'armor', 'attacks', 'advantages'] },
    spirit:    { label: 'Spirit',              attrs: 'all',    sections: ['pools', 'willpower', 'charms', 'abilities', 'health', 'powers', 'spheres', 'attacks'], pools: ['rage', 'gnosis', 'essence', 'arete'], attrsNote: 'Materialized only; Social and Mental equal Gnosis' },
    patron:    { label: 'Patron',              attrs: 'none',   sections: ['patron', 'charms', 'powers'] },
    memophore: { label: 'Memophore',           attrs: 'memo',   sections: ['pools', 'abilities', 'health'], pools: ['category'] },
  },
  ATTRS: {
    all:    ['strength', 'dexterity', 'stamina', 'charisma', 'manipulation', 'appearance', 'perception', 'intelligence', 'wits'],
    animal: ['strength', 'dexterity', 'stamina', 'perception', 'intelligence', 'wits'],
    memo:   ['strength', 'dexterity', 'stamina', 'intelligence', 'wits'],
    none:   [],
  },
  POOL_LABEL: { rage: 'Rage', gnosis: 'Gnosis', essence: 'Essence', blood: 'Blood Pool', blood_per_turn: 'Blood per turn', arete: 'Arete',
    category: 'Category', glamour: 'Glamour', quintessence: 'Quintessence', paradox: 'Paradox', countermagick: 'Countermagick', initiative: 'Initiative' },
  PATRON: [['manifestations', 'Manifestations'], ['associations', 'Associations'], ['brood', 'Brood'], ['abilities', 'Abilities'], ['bans', 'Bans']],
  SPHERES: ['correspondence', 'entropy', 'forces', 'life', 'matter', 'mind', 'prime', 'spirit', 'time', 'data', 'dimensional science', 'primal utility'],

  // ── Ratings: a number, or a [low, high] range ──────────────────────────────
  fmt(v) { return Array.isArray(v) ? `${v[0]}–${v[1]}` : (v ?? ''); },
  parseRating(s) {
    s = String(s ?? '').trim();
    if (s === '') return null;
    let m = s.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (m) { const a = +m[1], b = +m[2]; return a === b ? a : [Math.min(a, b), Math.max(a, b)]; }
    m = s.match(/^\d+$/);
    return m ? +s : undefined;   // undefined: not a rating
  },
  // A range made into one number: its midpoint, or a roll within it
  settle(v, roll) {
    if (!Array.isArray(v)) return v;
    const [a, b] = v;
    return roll ? a + Math.floor(Math.random() * (b - a + 1)) : Math.floor((a + b) / 2);
  },
  hasRanges(t) {
    const vals = [...Object.values(t.attrs || {}), ...(t.abilities || []).map(a => a[1]), t.willpower, ...Object.values(t.pools || {}), ...Object.values(t.spheres || {})];
    return vals.some(Array.isArray);
  },
  // A book template as a stat block (ranges settled unless it is to stay a template)
  fromTemplate(t, { roll = false, keepRanges = false } = {}) {
    const s = v => keepRanges ? v : this.settle(v, roll);
    const map = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, s(v)]));
    const c = this.cat(t.category);
    const sb = {
      model: c?.model || 'mortal', category: t.category, template: t.id,
      attrs: map(t.attrs), abilities: (t.abilities || []).map(a => a.length > 2 ? [a[0], s(a[1]), a[2]] : [a[0], s(a[1])]),
      backgrounds: map(t.backgrounds), pools: map(t.pools), spheres: map(t.spheres),
      attacks: [...(t.attacks || [])], powers: (t.powers || []).map(p => [...p]), merits_flaws: [...(t.merits_flaws || [])],
      notes: [...(t.notes || [])], advantages: [], charms: [],
    };
    if (t.willpower !== undefined) sb.willpower = s(t.willpower);
    if (t.health !== undefined) sb.health = Array.isArray(t.health) ? [...t.health] : t.health;
    if (t.health_note) sb.health_note = t.health_note;
    if (t.armor) sb.armor = t.armor;
    if (t.other) sb.other = { ...t.other };
    if (t.outline && t.summary) sb.notes.unshift(t.summary);
    return sb;
  },

  // ── New NPC ────────────────────────────────────────────────────────────────
  // ctx: { chronicleId, chronicleName } (a chronicle's NPC) or {} (the library)
  async openBuilder(ctx = {}) {
    const where = ctx.chronicleId ? `for <strong>${escHtml(ctx.chronicleName || 'this chronicle')}</strong>` : 'for your NPC library';
    App.showModal('New NPC', `
      <p class="settings-hint" style="margin-bottom:1rem">Making an NPC ${where}.</p>
      <div class="npc-start-grid">
        <button type="button" class="npc-start-card" data-npc-start="statblock">
          <span class="npc-start-name">Stat block</span>
          <span class="npc-start-desc">Anyone or anything, in the books’ stat-block format: a beat cop, a Bygone, a familiar, a Paradox spirit. Start from one of the books’ templates or from scratch.</span>
          <span class="npc-start-src">Gods &amp; Monsters · M20 Appendix I</span>
        </button>
        <button type="button" class="npc-start-card" data-npc-start="vampire">
          <span class="npc-start-name">Vampire</span>
          <span class="npc-start-desc">A full V20 vampire: Clan, Generation, Disciplines, Virtues, Humanity or a Path. Guided creation with freebies and experience, or Free Build.</span>
          <span class="npc-start-src">V20 Core Rulebook</span>
        </button>
        <button type="button" class="npc-start-card" data-npc-start="sheet">
          <span class="npc-start-name">Mage sheet</span>
          <span class="npc-start-desc">A complete M20 sheet, like a player’s: a rival mage, a Sorcerer, one of the Fallen, a Mortal. Built in Free Build.</span>
          <span class="npc-start-src">The character creator</span>
        </button>
      </div>`, null, 'Cancel', 'btn-secondary');
    $('#modal-confirm').onclick = () => App.closeModal();
    $$('#modal-body [data-npc-start]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.npcStart === 'sheet') App.showNpcDialog(ctx.chronicleId || null, ctx.chronicleName || '');
      else if (b.dataset.npcStart === 'vampire') VampireUI.start(ctx);
      else this.pickCategory(ctx);
    }));
  },

  async pickCategory(ctx) {
    try { await this.data(); } catch (e) { toast(e.message, 'error'); return; }
    const mine = await this._myTemplates();
    const groups = NPC_DATA.GROUPS.map(g => {
      const cats = NPC_DATA.CATEGORIES.filter(c => c.group === g.id);
      return `<div class="npc-cat-group"><h4 class="npc-cat-group-h">${escHtml(g.name)}</h4><div class="npc-cat-grid">${cats.map(c => {
        const own = mine.filter(t => t.sb_category === c.id).length;
        return `<button type="button" class="npc-cat-card" data-cat="${c.id}">
          <span class="npc-cat-name">${escHtml(c.name)}</span>
          <span class="npc-cat-meta">${escHtml(this.MODELS[c.model].label)} · ${c.count + own} template${c.count + own === 1 ? '' : 's'}</span>
        </button>`;
      }).join('')}</div></div>`;
    }).join('');
    App.showModal('New stat block: what is it?', `<div class="npc-cat-picker">${groups}</div>`, null, 'Back', 'btn-secondary');
    { const box = $('.modal-box'); box.classList.add('setting-modal'); box.style.maxWidth = 'min(860px, 100% - 24px)'; }
    $('#modal-confirm').onclick = () => this.openBuilder(ctx);
    $$('#modal-body [data-cat]').forEach(b => b.addEventListener('click', () => this.pickTemplate(b.dataset.cat, ctx)));
  },

  async pickTemplate(catId, ctx) {
    const c = this.cat(catId);
    const mine = (await this._myTemplates()).filter(t => t.sb_category === catId);
    const book = NPC_DATA.TEMPLATES.filter(t => t.category === catId).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'generic' ? -1 : 1));
    const row = (id, name, meta, sum) => `<button type="button" class="npc-tpl-row" data-tpl="${escHtml(id)}">
      <span class="npc-tpl-name">${escHtml(name)}</span><span class="npc-tpl-meta">${escHtml(meta)}</span>
      ${sum ? `<span class="npc-tpl-sum">${escHtml(sum)}</span>` : ''}</button>`;
    App.showModal(`New stat block: ${c.name}`, `
      <p class="settings-hint">${escHtml(c.summary || '')} <span class="page-ref">${escHtml(c.book === 'GM' ? 'Gods & Monsters' : 'M20')} pp. ${escHtml(c.pages)}</span></p>
      <input type="search" class="form-input npc-tpl-search" placeholder="Search ${escHtml(c.name.toLowerCase())}…" aria-label="Search templates">
      <div class="npc-tpl-list">
        ${row('blank', 'Start from scratch', this.MODELS[c.model].label + ' stat block', '')}
        ${mine.map(t => row('mine:' + t.id, t.name, 'Your template', '')).join('')}
        ${book.map(t => row(t.id, t.name, `${t.kind === 'generic' ? 'Template' : 'Example'} · ${this.book(t)}${this.hasRanges(t) ? ' · ranges' : ''}`, t.summary || t.hint || '')).join('')}
      </div>`, null, 'Back', 'btn-secondary');
    { const box = $('.modal-box'); box.classList.add('setting-modal'); box.style.maxWidth = 'min(760px, 100% - 24px)'; }
    $('#modal-confirm').onclick = () => this.pickCategory(ctx);
    const q = $('#modal-body .npc-tpl-search');
    q.addEventListener('input', () => {
      const s = q.value.trim().toLowerCase();
      $$('#modal-body .npc-tpl-row').forEach(r => { r.hidden = !!s && !r.textContent.toLowerCase().includes(s); });
    });
    $$('#modal-body [data-tpl]').forEach(b => b.addEventListener('click', () => this.nameIt(catId, b.dataset.tpl, ctx)));
    setTimeout(() => q.focus(), 50);
  },

  async nameIt(catId, tplId, ctx) {
    const c = this.cat(catId);
    if (tplId.startsWith('mine:')) return this.makeFromMine(+tplId.slice(5), ctx);
    const t = tplId === 'blank' ? null : this.template(tplId);
    const ranges = t && this.hasRanges(t);
    App.showModal(t ? `New ${c.name.toLowerCase()}: ${t.name}` : `New ${c.name.toLowerCase()}`, `
      <div class="form-group"><label class="form-label" for="npc-new-name">Name</label>
        <input id="npc-new-name" class="form-input" maxlength="120" value="${t && t.kind === 'named' ? escHtml(t.name) : ''}" placeholder="Who, or what, is it?"></div>
      ${ranges ? `<fieldset class="npc-range-choice"><legend class="form-label">The template gives ranges</legend>
        <label class="setting-check"><input type="radio" name="npc-ranges" value="mid" checked> The middle of each range</label>
        <label class="setting-check"><input type="radio" name="npc-ranges" value="roll"> Roll within each range</label>
        <label class="setting-check"><input type="radio" name="npc-ranges" value="keep"> Keep the ranges: save it as a template</label>
        <p class="form-hint">You can change any number afterwards; the book’s range stays beside it as a hint.</p></fieldset>` : ''}`,
    async () => {
      const name = $('#npc-new-name').value.trim();
      if (!name) { toast('Give it a name first.', 'error'); return; }
      const how = $('#modal-body input[name="npc-ranges"]:checked')?.value || 'mid';
      const sb = t ? this.fromTemplate(t, { roll: how === 'roll', keepRanges: how === 'keep' })
        : { model: c.model, category: c.id, attrs: {}, abilities: [], backgrounds: {}, pools: {}, spheres: {}, attacks: [], advantages: [], charms: [], powers: [], merits_flaws: [], notes: [] };
      await this.create(name, sb, ctx, how === 'keep');
    }, 'Create');
    setTimeout(() => $('#npc-new-name')?.focus(), 50);
  },

  async create(name, statblock, ctx, template = false) {
    const btn = $('#modal-confirm'); if (btn) btn.disabled = true;
    try {
      const body = { name, character_type: 'statblock', is_npc: 1, is_draft: 0, statblock };
      if (ctx.chronicleId && !template) body.npc_chronicle_id = ctx.chronicleId;
      let ch = await API.create(body);
      if (template) {
        const r = await fetch(`/api/characters/${ch.id}/copy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: true }) });
        if (r.ok) { const t = await r.json(); await API.delete(ch.id); ch = t; }
      }
      App.closeModal();
      toast(template ? `Template “${name}” saved` : `${name} created`);
      this.open(ch.id, { edit: true });
    } catch (e) {
      toast(e.body?.error || 'Could not create the NPC', 'error');
      if (btn) btn.disabled = false;
    }
  },

  async makeFromMine(id, ctx) {
    const src = await API.get(id).catch(() => null);
    if (!src) { toast('That template is gone', 'error'); return; }
    App.showModal(`New NPC from “${src.name}”`, `
      <div class="form-group"><label class="form-label" for="npc-new-name">Name</label>
        <input id="npc-new-name" class="form-input" maxlength="120" placeholder="Who, or what, is it?"></div>
      <label class="setting-check"><input type="checkbox" id="npc-new-roll"> Roll within its ranges (otherwise the middle)</label>`,
    async () => {
      const name = $('#npc-new-name').value.trim();
      if (!name) { toast('Give it a name first.', 'error'); return; }
      const roll = $('#npc-new-roll').checked;
      const sb = JSON.parse(JSON.stringify(src.statblock || {}));
      const settle = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, this.settle(v, roll)]));
      sb.attrs = settle(sb.attrs); sb.pools = settle(sb.pools); sb.spheres = settle(sb.spheres); sb.backgrounds = settle(sb.backgrounds);
      sb.abilities = (sb.abilities || []).map(a => [a[0], this.settle(a[1], roll), ...a.slice(2)]);
      if (sb.willpower !== undefined) sb.willpower = this.settle(sb.willpower, roll);
      sb.from_template = src.name;
      await this.create(name, sb, ctx);
    }, 'Create');
    setTimeout(() => $('#npc-new-name')?.focus(), 50);
  },

  async _myTemplates() {
    if (!App.currentUser || App.currentUser.role === 'guest') return [];
    try {
      const r = await fetch('/api/characters'); if (!r.ok) return [];
      const d = await r.json(); const rows = Array.isArray(d) ? d : (d.characters || []);
      return rows.filter(c => c.is_npc && c.npc_template && c.user_id === App.currentUser.id);
    } catch { return []; }
  },

  // ── The library ────────────────────────────────────────────────────────────
  async showLibrary(tab = this._tab || 'npcs') {
    this._tab = tab;
    App.showPage('npcs');
    const host = $('#npcs-content');
    host.innerHTML = '<div class="dash-loading-inline">Loading…</div>';
    let rows = [];
    try {
      const r = await fetch('/api/characters'); const d = await r.json();
      rows = (Array.isArray(d) ? d : (d.characters || [])).filter(c => c.is_npc && !c.chronicle_id && c.user_id === App.currentUser?.id);
    } catch { /* an empty library */ }
    try { await this.data(); } catch { /* book templates won't show */ }
    const npcs = rows.filter(c => !c.npc_template), tpls = rows.filter(c => c.npc_template);
    const kindOf = c => c.character_type === 'statblock'
      ? `${this.cat(c.sb_category)?.name || 'Stat block'}${c.sb_template && this.template(c.sb_template) ? ' · from ' + this.template(c.sb_template).name : ''}`
      : c.character_type === 'vampire' ? `Vampire${c.vp_clan ? ' · ' + c.vp_clan.replace(/-/g, ' ').replace(/\b\w/g, x => x.toUpperCase()) : ''}`
      : `Full sheet · ${Kinds.type(c.character_type).label}`;
    const list = (items, isTpl) => items.length ? `<div class="npc-lib-list">${items.map(c => `
      <div class="npc-lib-row" data-id="${c.id}">
        <button type="button" class="npc-lib-open" data-open="${c.id}"><span class="npc-lib-name">${escHtml(c.name)}</span>
          <span class="npc-lib-kind">${escHtml(kindOf(c))}</span></button>
        <div class="npc-lib-actions">
          ${isTpl ? `<button type="button" class="btn-secondary btn-sm" data-from="${c.id}">Make an NPC</button>` : ''}
          <button type="button" class="btn-ghost btn-sm" data-copy="${c.id}" data-name="${escHtml(c.name)}">Copy to chronicle…</button>
          ${!isTpl ? `<button type="button" class="btn-ghost btn-sm" data-astpl="${c.id}">Save as template</button>` : ''}
        </div>
      </div>`).join('')}</div>`
      : `<p class="chronicle-empty-state">${isTpl ? 'No templates yet. Save any of your NPCs as one, or keep a book template’s ranges when you make it.' : 'No NPCs in your library yet.'}</p>`;
    const bookTab = () => typeof NPC_DATA === 'undefined' ? '<p class="chronicle-empty-state">The book templates did not load.</p>'
      : NPC_DATA.GROUPS.map(g => `<div class="npc-cat-group"><h4 class="npc-cat-group-h">${escHtml(g.name)}</h4><div class="npc-cat-grid">${
        NPC_DATA.CATEGORIES.filter(c => c.group === g.id).map(c => `<button type="button" class="npc-cat-card" data-cat="${c.id}">
          <span class="npc-cat-name">${escHtml(c.name)}</span><span class="npc-cat-meta">${escHtml(this.MODELS[c.model].label)} · ${c.count} · ${escHtml(c.book === 'GM' ? 'Gods & Monsters' : 'M20')} pp. ${escHtml(c.pages)}</span></button>`).join('')}</div></div>`).join('');
    const tabs = [['npcs', `My NPCs (${npcs.length})`], ['templates', `My templates (${tpls.length})`], ['books', 'From the books']];
    host.innerHTML = `
      <div class="npc-lib">
        <header class="npc-lib-head">
          <div><h2 class="npc-lib-title">NPCs</h2>
            <p class="settings-hint">Your own NPCs and templates, kept apart from any chronicle. Copy one into a chronicle you run whenever it’s needed; a chronicle’s own NPCs are on its page.</p></div>
          <button type="button" class="btn-primary" id="npc-lib-new">+ New NPC</button>
        </header>
        <div class="npc-lib-tabs" role="tablist">${tabs.map(([id, l]) => `<button type="button" role="tab" class="npc-lib-tab${tab === id ? ' active' : ''}" aria-selected="${tab === id}" data-tab="${id}">${escHtml(l)}</button>`).join('')}</div>
        <div class="npc-lib-body">${tab === 'npcs' ? list(npcs, false) : tab === 'templates' ? list(tpls, true) : bookTab()}</div>
      </div>`;
    $('#npc-lib-new').onclick = () => this.openBuilder({});
    $$('#npcs-content [data-tab]').forEach(b => b.onclick = () => this.showLibrary(b.dataset.tab));
    $$('#npcs-content [data-open]').forEach(b => b.onclick = () => this.open(+b.dataset.open));
    $$('#npcs-content [data-copy]').forEach(b => b.onclick = () => this.copyToChronicle(+b.dataset.copy, b.dataset.name));
    $$('#npcs-content [data-astpl]').forEach(b => b.onclick = () => this.saveAsTemplate(+b.dataset.astpl));
    $$('#npcs-content [data-from]').forEach(b => b.onclick = () => this.makeFromMine(+b.dataset.from, {}));
    $$('#npcs-content [data-cat]').forEach(b => b.onclick = () => this.pickTemplate(b.dataset.cat, {}));
  },

  async copyToChronicle(id, name) {
    let chrons = [];
    try { const r = await fetch('/api/chronicles'); chrons = r.ok ? await r.json() : []; } catch { /* none */ }
    if (!chrons.length) { toast('You don’t run any chronicles yet.', 'error'); return; }
    App.showModal(`Copy ${name} to a chronicle`, `
      <div class="form-group"><label class="form-label" for="npc-copy-to">Chronicle</label>
        <select id="npc-copy-to" class="form-input">${chrons.map(c => `<option value="${c.id}">${escHtml(c.name)}</option>`).join('')}</select></div>
      <p class="form-hint">The chronicle gets its own copy; the one in your library stays as it is.</p>`, async () => {
      const cid = +$('#npc-copy-to').value;
      const r = await fetch(`/api/characters/${id}/copy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ npc_chronicle_id: cid }) });
      if (!r.ok) { toast((await r.json().catch(() => ({}))).error || 'Could not copy it', 'error'); return; }
      App.closeModal();
      toast(`${name} copied to ${chrons.find(c => c.id === cid)?.name || 'the chronicle'}`);
    }, 'Copy');
  },

  async saveAsTemplate(id) {
    const r = await fetch(`/api/characters/${id}/copy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: true }) });
    if (!r.ok) { toast('Could not save the template', 'error'); return; }
    toast('Saved as a template');
    if ($('#page-npcs')?.classList.contains('active')) this.showLibrary('templates');
  },

  // ── One NPC: the stat block, and its editor ────────────────────────────────
  // opts.char: already loaded (a chronicle's Storytellers load it through the
  // chronicle); opts.chronicleId: opened from that chronicle's page
  async open(id, { edit = false, char = null, chronicleId = null, mayEdit = false } = {}) {
    let ch = char;
    try { [ch] = await Promise.all([ch ? Promise.resolve(ch) : API.get(id), this.data()]); } catch { toast('Could not load the NPC', 'error'); return; }
    if (ch.character_type === 'vampire') return VampireUI.open(id, { edit, char, chronicleId, mayEdit });
    if (ch.character_type !== 'statblock') { App.viewCharacter(id); return; }
    if (typeof ch.statblock === 'string') { try { ch.statblock = JSON.parse(ch.statblock); } catch { ch.statblock = null; } }
    if (mayEdit) ch._may_edit = true;
    this.fromChronicle = chronicleId || (ch.is_npc && !ch.npc_template && ch.chronicle_id) || null;
    this.char = ch;
    this.sb = JSON.parse(JSON.stringify(ch.statblock || { model: 'mortal' }));
    this.editing = edit && this.mayEdit(ch);
    App.currentCharId = id;
    App.showPage('npc');
    this.render();
  },
  mayEdit(ch) { return !!App.currentUser && (ch.user_id === App.currentUser.id || App.currentUser.role === 'admin' || !!ch._may_edit); },

  render() {
    const ch = this.char, sb = this.sb, host = $('#npc-content');
    const c = this.cat(sb.category), t = sb.template ? this.template(sb.template) : null;
    const where = ch.npc_template ? 'Template' : ch.chronicle_id ? (ch.chronicle_name ? `NPC in ${ch.chronicle_name}` : 'Chronicle NPC') : 'In your library';
    host.innerHTML = `
      <div class="npc-page${this.editing ? ' editing' : ''}">
        <div class="npc-toolbar">
          <button type="button" class="btn-ghost btn-sm" id="npc-back">← NPCs</button>
          <span class="npc-where">${escHtml(where)}</span>
          <span class="npc-toolbar-gap"></span>
          ${this.mayEdit(ch) ? (this.editing
            ? `<button type="button" class="btn-secondary btn-sm" id="npc-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" id="npc-save">Save</button>`
            : `<button type="button" class="btn-secondary btn-sm" id="npc-edit">Edit</button>
               <button type="button" class="btn-ghost btn-sm" id="npc-copy">Copy to chronicle…</button>
               ${!ch.npc_template ? '<button type="button" class="btn-ghost btn-sm" id="npc-astpl">Save as template</button>' : ''}
               <button type="button" class="btn-ghost btn-sm npc-delete" id="npc-delete">Delete</button>`) : ''}
        </div>
        <div class="npc-layout">
          ${this.editing ? `<form class="npc-editor" id="npc-editor" autocomplete="off">${this.editorHTML()}</form>` : ''}
          <article class="npc-block-wrap" aria-label="Stat block">${this.blockHTML(ch.name, sb)}</article>
        </div>
      </div>`;
    $('#npc-back').onclick = () => this.fromChronicle ? Chronicle.showDetail(this.fromChronicle) : this.showLibrary();
    if (this.fromChronicle) $('#npc-back').textContent = '← Chronicle';
    $('#npc-edit') && ($('#npc-edit').onclick = () => { this.editing = true; this.render(); });
    $('#npc-cancel') && ($('#npc-cancel').onclick = () => { this.sb = JSON.parse(JSON.stringify(ch.statblock || {})); this.editing = false; this.render(); });
    $('#npc-save') && ($('#npc-save').onclick = () => this.save());
    $('#npc-copy') && ($('#npc-copy').onclick = () => this.copyToChronicle(ch.id, ch.name));
    $('#npc-astpl') && ($('#npc-astpl').onclick = () => this.saveAsTemplate(ch.id));
    $('#npc-delete') && ($('#npc-delete').onclick = () => this.remove());
    if (this.editing) this.bindEditor();
    void c; void t;
  },

  // The stat block, laid out the way the books print one
  blockHTML(name, sb) {
    const m = this.MODELS[sb.model] || this.MODELS.mortal;
    const c = this.cat(sb.category), t = sb.template ? this.template(sb.template) : null;
    const line = (label, html) => html ? `<p class="npc-line"><b>${escHtml(label)}:</b> ${html}</p>` : '';
    const list = items => items.filter(Boolean).join(', ');
    const attrs = this.ATTRS[m.attrs].filter(a => sb.attrs?.[a] !== undefined);
    const abil = (sb.abilities || []).map(a => `${escHtml(a[0])} ${escHtml(this.fmt(a[1]))}${a[2] ? ` (${escHtml(a[2])})` : ''}`);
    const pools = Object.entries(sb.pools || {}).filter(([k]) => k !== 'arete' || sb.model !== 'mage').map(([k, v]) => `${escHtml(this.POOL_LABEL[k] || k)} ${escHtml(this.fmt(v))}`);
    const health = Array.isArray(sb.health) ? sb.health.join(', ') : sb.health !== undefined ? `${sb.health} levels` : '';
    const adv = (sb.advantages || []).map(a => { const d = NPC_DATA.ADVANTAGES.find(x => x.id === a.id); return d ? `${escHtml(d.name)}${a.points ? ` (${a.points} pts)` : ''}${a.note ? ` — ${escHtml(a.note)}` : ''}` : ''; });
    const charms = (sb.charms || []).map(a => { const d = NPC_DATA.CHARMS.find(x => x.id === a.id); return d ? `${escHtml(d.name)}${a.note ? ` (${escHtml(a.note)})` : ''}` : ''; });
    const powers = (sb.powers || []).map(p => `${escHtml(p[0])}${p[1] ? ` ${escHtml(p[1])}` : ''}`);
    const spheres = Object.entries(sb.spheres || {}).map(([k, v]) => `${escHtml(k.replace(/\b\w/g, x => x.toUpperCase()))} ${escHtml(this.fmt(v))}`);
    const patron = this.PATRON.map(([k, l]) => line(l, sb.patron?.[k] ? escHtml(sb.patron[k]) : '')).join('');
    const src = t ? `${escHtml(t.name)} · ${escHtml(this.book(t))}` : sb.from_template ? `from your template “${escHtml(sb.from_template)}”` : '';
    return `<div class="npc-block">
      <h2 class="npc-block-name">${escHtml(name)}</h2>
      <p class="npc-block-sub">${escHtml(c?.name || 'Stat block')} · ${escHtml(m.label)}${sb.tier ? ` · ${escHtml(sb.tier)}` : ''}</p>
      ${attrs.length ? line(sb.model === 'spirit' ? 'Attributes (materialized)' : 'Attributes', list(attrs.map(a => `${a[0].toUpperCase() + a.slice(1)} ${escHtml(this.fmt(sb.attrs[a]))}`))) : ''}
      ${line('Abilities', list(abil))}
      ${line('Backgrounds', list(Object.entries(sb.backgrounds || {}).map(([k, v]) => `${escHtml(k)} ${escHtml(this.fmt(v))}`)))}
      ${sb.model === 'mage' && sb.pools?.arete !== undefined ? line('Arete', escHtml(this.fmt(sb.pools.arete))) : ''}
      ${line('Spheres', list(spheres))}
      ${line('Focus', sb.focus ? escHtml(sb.focus) : '')}
      ${line('Willpower', sb.willpower !== undefined ? escHtml(this.fmt(sb.willpower)) : '')}
      ${pools.length ? `<p class="npc-line">${pools.map(p => `<b>${p.replace(/ ([\d–]+)$/, ':</b> $1')}`).join(' · ')}</p>` : ''}
      ${line('Health Levels', escHtml(health) + (sb.health_note ? ` <span class="npc-hint">(${escHtml(sb.health_note)})</span>` : ''))}
      ${line('Armor', sb.armor ? escHtml(sb.armor) : '')}
      ${line('Attacks', list((sb.attacks || []).map(escHtml)))}
      ${line('Special Advantages', list(adv))}
      ${line('Charms', list(charms))}
      ${line('Powers', list(powers))}
      ${patron}
      ${line('Merits & Flaws', list((sb.merits_flaws || []).map(escHtml)))}
      ${Object.entries(sb.other || {}).map(([k, v]) => line(k, escHtml(v))).join('')}
      ${line('Equipment', sb.equipment ? escHtml(sb.equipment) : '')}
      ${line('Image', sb.image ? escHtml(sb.image) : '')}
      ${line('Roleplaying Notes', sb.roleplaying ? escHtml(sb.roleplaying) : '')}
      ${(sb.notes || []).length ? `<ul class="npc-notes">${sb.notes.map(n => `<li>${escHtml(n)}</li>`).join('')}</ul>` : ''}
      ${src ? `<p class="npc-block-src">${src}</p>` : ''}
    </div>`;
  },

  // ── The editor ─────────────────────────────────────────────────────────────
  editorHTML() {
    const sb = this.sb, m = this.MODELS[sb.model] || this.MODELS.mortal;
    const t = sb.template ? this.template(sb.template) : null;
    const hint = v => v !== undefined && Array.isArray(v) ? `<span class="npc-hint" title="The template’s range">book ${this.fmt(v)}</span>` : '';
    const num = (path, v, label, h) => `<label class="npc-num"><span>${escHtml(label)}</span>
      <input class="form-input" data-path="${path}" value="${escHtml(this.fmt(v))}" inputmode="numeric" aria-label="${escHtml(label)}" placeholder="–">${h || ''}</label>`;
    const sec = (title, body, note) => `<fieldset class="npc-sec"><legend>${escHtml(title)}</legend>${note ? `<p class="form-hint">${escHtml(note)}</p>` : ''}${body}</fieldset>`;
    const cats = NPC_DATA.CATEGORIES.map(c => `<option value="${c.id}"${c.id === sb.category ? ' selected' : ''}>${escHtml(c.name)}</option>`).join('');
    const out = [];
    out.push(sec('Identity', `
      <label class="npc-field"><span>Name</span><input class="form-input" id="npc-name" maxlength="120" value="${escHtml(this.char.name)}"></label>
      <div class="npc-row2">
        <label class="npc-field"><span>Category</span><select class="form-input" data-path="category"><option value="">—</option>${cats}</select></label>
        <label class="npc-field"><span>Stat block</span><select class="form-input" data-path="model">${Object.entries(this.MODELS).map(([k, v]) => `<option value="${k}"${k === sb.model ? ' selected' : ''}>${escHtml(v.label)}</option>`).join('')}</select></label>
      </div>
      <label class="npc-field"><span>Power level <span class="form-hint">(e.g. “Gaffling”, “consor”, “Category 3”)</span></span><input class="form-input" data-path="tier" maxlength="60" value="${escHtml(sb.tier || '')}"></label>`));
    const attrs = this.ATTRS[m.attrs];
    if (attrs.length) out.push(sec('Attributes', `<div class="npc-grid3">${attrs.map(a => num('attrs.' + a, sb.attrs?.[a], a[0].toUpperCase() + a.slice(1), hint(t?.attrs?.[a]))).join('')}</div>`,
      m.attrsNote || (this.char.npc_template ? 'A template may hold ranges, like 2–4.' : '')));
    for (const s of m.sections) {
      if (s === 'abilities') out.push(sec('Abilities', `<div class="npc-list" data-list="abilities">${(sb.abilities || []).map((a, i) => `
        <div class="npc-list-row"><input class="form-input" list="npc-ability-names" data-ab="${i}" data-k="0" value="${escHtml(a[0])}" aria-label="Ability">
          <input class="form-input npc-n" data-ab="${i}" data-k="1" value="${escHtml(this.fmt(a[1]))}" aria-label="Rating">
          <input class="form-input" data-ab="${i}" data-k="2" value="${escHtml(a[2] || '')}" placeholder="Specialty" aria-label="Specialty">
          <button type="button" class="btn-ghost btn-sm" data-del-ab="${i}" aria-label="Remove ${escHtml(a[0])}">✕</button></div>`).join('')}</div>
        <button type="button" class="btn-ghost btn-sm" id="npc-add-ab">+ Ability</button>
        <datalist id="npc-ability-names">${this._abilityNames().map(n => `<option value="${escHtml(n)}">`).join('')}</datalist>`));
      if (s === 'backgrounds') out.push(sec('Backgrounds', `<textarea class="form-input" data-lines="backgrounds" rows="2" placeholder="Resources 3&#10;Allies 2">${escHtml(Object.entries(sb.backgrounds || {}).map(([k, v]) => `${k} ${this.fmt(v)}`).join('\n'))}</textarea>`, 'One per line: name, then rating.'));
      if (s === 'willpower') out.push(sec('Willpower', num('willpower', sb.willpower, 'Willpower', hint(t?.willpower))));
      if (s === 'pools') out.push(sec(sb.model === 'mage' ? 'Arete and pools' : 'Pools', `<div class="npc-grid3">${(m.pools || []).map(p => num('pools.' + p, sb.pools?.[p], this.POOL_LABEL[p], hint(t?.pools?.[p]))).join('')}</div>`,
        sb.model === 'spirit' ? 'A spirit’s Essence is usually Willpower + Rage + Gnosis.' : ''));
      if (s === 'spheres') out.push(sec(sb.model === 'spirit' ? 'Equivalent Spheres' : 'Spheres', `<div class="npc-grid3">${this.SPHERES.slice(0, 9).map(k => num('spheres.' + k, sb.spheres?.[k], k[0].toUpperCase() + k.slice(1), hint(t?.spheres?.[k]))).join('')}</div>`));
      if (s === 'focus') out.push(sec('Focus', `<textarea class="form-input" data-path="focus" rows="2" maxlength="600" placeholder="Paradigm; practices; instruments">${escHtml(sb.focus || '')}</textarea>`));
      if (s === 'health') out.push(sec('Health Levels', `<input class="form-input" data-health value="${escHtml(Array.isArray(sb.health) ? sb.health.join(', ') : sb.health ?? '')}" placeholder="OK, -1, -1, -2, -2, -5, Incapacitated">`, 'Labels separated by commas, or just a number of levels.'));
      if (s === 'armor') out.push(sec('Armor', `<input class="form-input" data-path="armor" maxlength="120" value="${escHtml(sb.armor || '')}" placeholder="2 (5 soak dice total)">`));
      if (s === 'attacks') out.push(sec('Attacks', `<textarea class="form-input" data-lines="attacks" rows="3" placeholder="Bite Str+1 aggravated">${escHtml((sb.attacks || []).join('\n'))}</textarea>`, 'One per line.'));
      if (s === 'powers') out.push(sec('Powers', `<textarea class="form-input" data-lines="powers" rows="3" placeholder="Blood Pool uses: heal, boost Physical">${escHtml((sb.powers || []).map(p => p[1] ? `${p[0]} | ${p[1]}` : p[0]).join('\n'))}</textarea>`, 'One per line; a rating or cost after a “|”.'));
      if (s === 'advantages') out.push(sec('Special Advantages', this._pickList('advantages', NPC_DATA.ADVANTAGES, sb.advantages || [], true), 'Gods & Monsters pp. 201–214.'));
      if (s === 'charms') out.push(sec('Charms', this._pickList('charms', NPC_DATA.CHARMS, sb.charms || [], false), 'M20 pp. 490–495 and Gods & Monsters pp. 214–219.'));
      if (s === 'merits') out.push(sec('Merits & Flaws', `<textarea class="form-input" data-lines="merits_flaws" rows="2" placeholder="Acute Senses (3)">${escHtml((sb.merits_flaws || []).join('\n'))}</textarea>`, 'One per line.'));
      if (s === 'equipment') out.push(sec('Equipment', `<textarea class="form-input" data-path="equipment" rows="2" maxlength="2000">${escHtml(sb.equipment || '')}</textarea>`));
      if (s === 'patron') out.push(sec('Patron', this.PATRON.map(([k, l]) => `<label class="npc-field"><span>${l}</span><textarea class="form-input" data-path="patron.${k}" rows="2" maxlength="1500">${escHtml(sb.patron?.[k] || '')}</textarea></label>`).join('')));
    }
    out.push(sec('Notes', `
      <label class="npc-field"><span>Image</span><textarea class="form-input" data-path="image" rows="2" maxlength="2000">${escHtml(sb.image || '')}</textarea></label>
      <label class="npc-field"><span>Roleplaying notes</span><textarea class="form-input" data-path="roleplaying" rows="3" maxlength="2000">${escHtml(sb.roleplaying || '')}</textarea></label>
      <label class="npc-field"><span>Other notes <span class="form-hint">(one per line)</span></span><textarea class="form-input" data-lines="notes" rows="3">${escHtml((sb.notes || []).join('\n'))}</textarea></label>`));
    return out.join('');
  },
  _abilityNames() {
    const all = ['TALENTS', 'SKILLS', 'KNOWLEDGES', 'SECONDARY_TALENTS', 'SECONDARY_SKILLS', 'SECONDARY_KNOWLEDGES'].flatMap(k => (M20[k] || []).map(a => a.name));
    return [...new Set(all)].sort();
  },
  _pickList(key, defs, chosen, withPoints) {
    const row = (a, i) => {
      const d = defs.find(x => x.id === a.id); if (!d) return '';
      const opts = Array.isArray(d.costs) ? d.costs : d.costs?.per ? Array.from({ length: d.costs.per[1] - d.costs.per[0] + 1 }, (_, k) => d.costs.per[0] + k) : [];
      return `<div class="npc-pick-row"><span class="npc-pick-name" title="${escHtml(d.summary || '')}">${escHtml(d.name)}</span>
        ${withPoints && opts.length ? `<select class="form-input npc-n" data-pick="${key}" data-i="${i}" aria-label="${escHtml(d.name)} points">${opts.map(o => `<option${o === a.points ? ' selected' : ''}>${o}</option>`).join('')}</select>` : ''}
        <span class="npc-pick-cost">${escHtml(d.cost || '')}</span>
        <button type="button" class="btn-ghost btn-sm" data-unpick="${key}" data-i="${i}" aria-label="Remove ${escHtml(d.name)}">✕</button></div>`;
    };
    return `<div class="npc-picks">${chosen.map(row).join('')}</div>
      <div class="npc-pick-add"><select class="form-input" data-add="${key}" aria-label="Add">
        <option value="">+ Add…</option>${defs.filter(d => !chosen.some(c => c.id === d.id)).map(d => `<option value="${d.id}">${escHtml(d.name)}${d.cost ? ` (${escHtml(d.cost)})` : ''}</option>`).join('')}</select></div>`;
  },

  // Read the form back into this.sb
  collect() {
    const sb = this.sb, form = $('#npc-editor'); if (!form) return;
    const setPath = (path, v) => {
      const parts = path.split('.'); let o = sb;
      for (const p of parts.slice(0, -1)) o = o[p] = (o[p] && typeof o[p] === 'object') ? o[p] : {};
      const k = parts[parts.length - 1];
      if (v === null || v === '' || v === undefined) delete o[k]; else o[k] = v;
    };
    form.querySelectorAll('[data-path]').forEach(el => {
      const p = el.dataset.path, numeric = /^(attrs|pools|spheres)\.|^willpower$/.test(p);
      if (numeric) { const r = this.parseRating(el.value); setPath(p, r === undefined ? null : r); el.classList.toggle('npc-bad', r === undefined); }
      else setPath(p, el.value.trim());
    });
    const ab = [];
    form.querySelectorAll('[data-ab][data-k="0"]').forEach(el => {
      const i = el.dataset.ab, name = el.value.trim(); if (!name) return;
      const r = this.parseRating(form.querySelector(`[data-ab="${i}"][data-k="1"]`).value);
      const spec = form.querySelector(`[data-ab="${i}"][data-k="2"]`).value.trim();
      if (r === null || r === undefined) return;
      ab.push(spec ? [name, r, spec] : [name, r]);
    });
    if (form.querySelector('[data-list="abilities"]')) sb.abilities = ab;
    form.querySelectorAll('[data-lines]').forEach(el => {
      const lines = el.value.split('\n').map(s => s.trim()).filter(Boolean), k = el.dataset.lines;
      if (k === 'backgrounds') sb.backgrounds = Object.fromEntries(lines.map(l => { const m = l.match(/^(.+?)\s+(\d+(?:\s*[-–]\s*\d+)?)$/); return m ? [m[1], this.parseRating(m[2])] : null; }).filter(x => x && x[1] != null));
      else if (k === 'powers') sb.powers = lines.map(l => { const [a, b] = l.split('|').map(s => s.trim()); return b ? [a, b] : [a]; });
      else sb[k] = lines;
    });
    const h = form.querySelector('[data-health]');
    if (h) { const v = h.value.trim(); if (!v) delete sb.health; else if (/^\d+$/.test(v)) sb.health = +v; else sb.health = v.split(',').map(s => s.trim()).filter(Boolean); }
    form.querySelectorAll('[data-pick]').forEach(el => { const a = sb[el.dataset.pick]?.[+el.dataset.i]; if (a) a.points = +el.value; });
  },
  bindEditor() {
    const form = $('#npc-editor');
    const refresh = () => { this.collect(); $('.npc-block-wrap').innerHTML = this.blockHTML($('#npc-name').value.trim() || this.char.name, this.sb); };
    form.addEventListener('input', refresh);
    form.addEventListener('change', e => {
      if (e.target.matches('[data-path="model"]')) { this.collect(); this.render(); return; }
      if (e.target.matches('[data-add]')) {
        const key = e.target.dataset.add, id = e.target.value; if (!id) return;
        this.collect();
        const d = (key === 'advantages' ? NPC_DATA.ADVANTAGES : NPC_DATA.CHARMS).find(x => x.id === id);
        const first = Array.isArray(d?.costs) ? d.costs[0] : d?.costs?.per ? d.costs.per[0] : undefined;
        (this.sb[key] = this.sb[key] || []).push(first !== undefined && key === 'advantages' ? { id, points: first } : { id });
        this.render(); return;
      }
      refresh();
    });
    form.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'npc-add-ab') { this.collect(); (this.sb.abilities = this.sb.abilities || []).push(['', 1]); this.render(); $$('#npc-editor [data-ab][data-k="0"]').pop()?.focus(); }
      else if (b.dataset.delAb !== undefined) { this.collect(); this.sb.abilities.splice(+b.dataset.delAb, 1); this.render(); }
      else if (b.dataset.unpick) { this.collect(); this.sb[b.dataset.unpick].splice(+b.dataset.i, 1); this.render(); }
    });
    form.addEventListener('submit', e => { e.preventDefault(); this.save(); });
  },

  async save() {
    this.collect();
    if ($('#npc-editor .npc-bad')) { toast('Ratings are numbers, or ranges like 2–4.', 'error'); return; }
    const name = $('#npc-name').value.trim();
    if (!name) { toast('It needs a name.', 'error'); return; }
    try {
      const ch = await API.update(this.char.id, { name, statblock: this.sb });
      this.char = { ...this.char, ...ch, statblock: ch.statblock || this.sb };
      this.sb = JSON.parse(JSON.stringify(this.char.statblock));
      this.editing = false;
      this.render();
      toast('Saved');
    } catch (e) { toast(e.body?.error || 'Could not save', 'error'); }
  },

  remove(ch = this.char) {
    App.showModal(`Delete ${ch.name}?`, `<p>This NPC${ch.npc_template ? ' template' : ''} is deleted for good. Copies already in chronicles stay.</p>`, async () => {
      try { await API.delete(ch.id); App.closeModal(); toast(`${ch.name} deleted`); ch.chronicle_id && !ch.npc_template ? Chronicle.showDetail(ch.chronicle_id) : this.showLibrary(); }
      catch { toast('Could not delete it', 'error'); }
    }, 'Delete', 'btn-danger');
  },
};
