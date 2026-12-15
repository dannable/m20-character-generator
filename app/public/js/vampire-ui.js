/* ═══════════════════════════════════════════════════════════════════════════
   VampireUI — the V20 catalogue and the trait controls vampires share

   Loads js/data-vampire.js the first time it's needed, names things from it,
   starts a vampire NPC, and draws and binds the controls that are a vampire's
   own (blood magic paths and rituals, elder powers, Merits and Flaws), for
   both the creator (js/vampire-creator.js) and the Sheet, Advancement and
   Free Edit pages (js/vampire-sheet.js). The chronicle rule that allows
   vampire player characters is at the end.
   ═══════════════════════════════════════════════════════════════════════════ */
const VampireUI = {
  DATA_URL: '/js/data-vampire.js?v=1',
  _loading: null,
  data() {
    if (typeof V20 !== 'undefined') return Promise.resolve(V20);
    if (!this._loading) {
      this._loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = this.DATA_URL;
        s.onload = () => resolve(V20);
        s.onerror = () => { this._loading = null; reject(new Error('The V20 catalogue did not load')); };
        document.head.appendChild(s);
      });
    }
    return this._loading;
  },
  // The theme's clan accent: decoration only (stripes, rules), never text
  ACCENTS: {
    assamite: '#2f6b5e', brujah: '#d2452b', 'followers-of-set': '#c9a227', gangrel: '#7a5a32', giovanni: '#6b4f7d',
    lasombra: '#5a62a8', malkavian: '#8e5fbf', nosferatu: '#6f7f45', ravnos: '#c2672b', toreador: '#c23b6e',
    tremere: '#b3233b', tzimisce: '#a8493a', ventrue: '#3f6cb8', caitiff: '#8a8580',
    baali: '#8f1d1d', 'daughters-of-cacophony': '#d17fb0', gargoyles: '#7d8186', kiasyd: '#5a8a9a', salubri: '#e0c98a',
    samedi: '#55784e', 'true-brujah': '#7d82a3', 'blood-brothers': '#a33a3a', 'harbingers-of-skulls': '#bfb6a3',
  },
  accent(id) {
    if (!id) return '#9b1b30';
    if (this.ACCENTS[id]) return this.ACCENTS[id];
    const parent = Object.keys(this.ACCENTS).find(k => id.includes(k));   // brujah-antitribu, city-gangrel…
    return parent ? this.ACCENTS[parent] : '#9b1b30';
  },
  R: () => VampireRules,
  find(list, id) { return (V20[list] || []).find(x => x.id === id) || null; },
  name(list, id) { return this.find(list, id)?.name || ''; },
  cap: s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, x => x.toUpperCase()).replace('Self Control', 'Self-Control'),

  // ── New ────────────────────────────────────────────────────────────────────
  async start(ctx = {}) {
    try { await this.data(); } catch (e) { toast(e.message, 'error'); return; }
    const kinds = [['clan', 'Clans'], ['caitiff', 'Clans'], ['bloodline', 'Bloodlines'], ['variant', 'Antitribu and variants']];
    const groups = ['Clans', 'Bloodlines', 'Antitribu and variants'].map(g => `<optgroup label="${g}">${
      V20.CLANS.filter(c => kinds.find(k => k[0] === c.kind)?.[1] === g).map(c => `<option value="${c.id}">${escHtml(c.name)}</option>`).join('')}</optgroup>`).join('');
    const where = ctx.chronicleId ? ` for <strong>${escHtml(ctx.chronicleName || 'this chronicle')}</strong>` : ' for your NPC library';
    App.showModal('New vampire', `
      <p class="settings-hint" style="margin-bottom:.8rem">A V20 vampire${where}.</p>
      <div class="form-group"><label class="form-label" for="vp-new-name">Name</label>
        <input id="vp-new-name" class="form-input" maxlength="120" placeholder="Who were they, before?"></div>
      <div class="form-group"><label class="form-label" for="vp-new-clan">Clan</label>
        <select id="vp-new-clan" class="form-input">${groups}</select></div>
      <fieldset class="npc-range-choice"><legend class="form-label">How to build it</legend>
        <label class="setting-check"><input type="radio" name="vp-mode" value="guided" checked> <span><strong>Guided</strong>: V20 creation step by step, with the free dots and freebie points counted; give an older vampire experience afterwards, in Advancement</span></label>
        <label class="setting-check"><input type="radio" name="vp-mode" value="free"> <span><strong>Free Build</strong>: set every trait directly, no budgets</span></label>
      </fieldset>`, async () => {
      const name = $('#vp-new-name').value.trim();
      if (!name) { toast('Give them a name first.', 'error'); return; }
      const mode = $('#modal-body input[name="vp-mode"]:checked').value;
      // Guided: the creator, like every kind built step by step
      if (mode === 'guided') {
        App.closeModal();
        App.newCharacterOfType('vampire', { name, clan: $('#vp-new-clan').value,
          npc: { chronicleId: ctx.chronicleId || null, chronicleName: ctx.chronicleName || '' } });
        return;
      }
      const v = this.R().blank($('#vp-new-clan').value);
      v.mode = 'free';
      const btn = $('#modal-confirm'); btn.disabled = true;
      try {
        const ch = await API.create({ name, character_type: 'vampire', is_npc: 1, is_draft: 0, vampire: v, ...(ctx.chronicleId ? { npc_chronicle_id: ctx.chronicleId } : {}) });
        App.closeModal();
        App.currentCharId = ch.id;
        FreeEdit.open(ch);
      } catch (e) { toast(e.body?.error || e.message || 'Could not create the vampire', 'error'); btn.disabled = false; }
    }, 'Create');
    $('#vp-new-clan').value = 'brujah';
    setTimeout(() => $('#vp-new-name')?.focus(), 50);
  },

  // ── Dots ───────────────────────────────────────────────────────────────────
  dots(path, val, label, { max = 5, min = 0, locked = false } = {}) {
    val = val || 0; max = Math.max(max, val);
    return `<span class="vp-dots${max > 7 ? ' long' : ''}" role="group" aria-label="${escHtml(label)}: ${val}">${Array.from({ length: max }, (_, i) =>
      `<button type="button" class="vp-dot${i < val ? ' on' : ''}" data-dot="${escHtml(path)}" data-val="${i + 1}" data-min="${min}"${locked ? ' disabled' : ''}
        aria-label="${escHtml(label)} ${i + 1}" aria-pressed="${i < val}"></button>`).join('')}</span>`;
  },
  link(id, text) { return `<button type="button" class="vp-link codex-link" data-codex="${escHtml(id)}">${escHtml(text)}</button>`; },

  opts(list, cur, blank = '—') {
    return `<option value="">${blank}</option>` + list.map(x => `<option value="${escHtml(x.id)}"${x.id === cur ? ' selected' : ''}>${escHtml(x.name)}</option>`).join('');
  },
  maxDots() { return Math.max(5, this.R().blood(this.v).maxTrait); },

  // ── Blood magic: primary path, secondary paths, rituals ────────────────────
  magicEditHTML(id, rating) {
    const v = this.v, bm = (V20.BLOOD_MAGIC || []).find(x => x.id === id); if (!bm) return '';
    const sec = (v.paths || []).map((p, i) => ({ ...p, i })).filter(p => p.discipline === id);
    const used = new Set([v.primary?.[id], ...sec.map(p => p.id)]);
    const mine = (v.rituals || []).filter(r => r.discipline === id);
    const ritOpts = bm.rituals.filter(r => !mine.some(m => m.id === r.id) && (!r.level || r.level <= Math.max(1, Math.min(rating, 5))));
    return `<div class="vp-magic-edit">
      <label class="npc-field"><span>Primary path <span class="form-hint">(rises with ${escHtml(bm.name)})</span></span>
        <select class="form-input" data-primary="${id}">${this.opts(bm.paths, v.primary?.[id], 'Choose a path…')}</select></label>
      ${sec.map(p => { const x = bm.paths.find(y => y.id === p.id); return `<div class="vp-trait"><span class="vp-trait-name">${escHtml(x?.name || p.id)}</span>${this.dots(`paths.${p.i}.rating`, p.rating, x?.name || 'Path')}<button type="button" class="btn-ghost btn-sm" data-drop-path="${p.i}" aria-label="Remove ${escHtml(x?.name || '')}">✕</button></div>`; }).join('')}
      <select class="form-input vp-add" data-add-path="${id}" aria-label="Add a secondary path"><option value="">+ Secondary path…</option>${bm.paths.filter(x => !used.has(x.id)).map(x => `<option value="${x.id}">${escHtml(x.name)}</option>`).join('')}</select>
      <div class="vp-rituals">${mine.map(r => { const x = bm.rituals.find(y => y.id === r.id); return x ? `<span class="vp-chip">${escHtml(x.name)}${x.level ? ` (${x.level})` : ''} <button type="button" data-drop-rit="${id}:${r.id}" aria-label="Remove ${escHtml(x.name)}">✕</button></span>` : ''; }).join('')}</div>
      ${ritOpts.length ? `<select class="form-input vp-add" data-add-rit="${id}" aria-label="Add a ritual"><option value="">+ Ritual…</option>${ritOpts.map(r => `<option value="${r.id}">${r.level ? `${r.level} · ` : ''}${escHtml(r.name)}</option>`).join('')}</select>` : ''}
    </div>`;
  },
  // ── Editing ────────────────────────────────────────────────────────────────
  setPath(path, val) {
    const parts = path.split('.'); let o = this.v;
    for (const p of parts.slice(0, -1)) o = o[p] = (o[p] && typeof o[p] === 'object') ? o[p] : {};
    o[parts[parts.length - 1]] = val;
  },
  getPath(path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.v); },
  // They change this.v and call onChange({ rerender })
  bindControls(root, onChange) {
    root.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const v = this.v;
      if (b.dataset.dot) {
        const cur = this.getPath(b.dataset.dot) || 0, want = +b.dataset.val, min = +b.dataset.min || 0;
        let val = want === cur ? want - 1 : want;
        val = Math.max(min, val);
        this.setPath(b.dataset.dot, val);
        // A Background of Generation moves the Generation, and with it the trait cap
        onChange();
        document.querySelector(`[data-dot="${CSS.escape(b.dataset.dot)}"][data-val="${Math.max(1, val)}"]`)?.focus();
        return;
      }
      if (b.dataset.dropDisc) { delete v.disciplines[b.dataset.dropDisc]; onChange(); return; }
      if (b.dataset.dropPath !== undefined) { v.paths.splice(+b.dataset.dropPath, 1); onChange(); return; }
      if (b.dataset.dropRit) { const [d, id] = b.dataset.dropRit.split(':'); v.rituals = v.rituals.filter(r => !(r.discipline === d && r.id === id)); onChange(); return; }
      if (b.dataset.dropMf) { const [k, id] = b.dataset.dropMf.split(':'); v[k + 's'] = (v[k + 's'] || []).filter(x => x !== id); onChange(); return; }
    });
    root.addEventListener('change', e => {
      const el = e.target, v = this.v;
      if (el.dataset.select) {
        const k = el.dataset.select; v[k] = el.value;
        if (k === 'clan') {   // the new clan's Disciplines show; Appearance follows the clan
          for (const d of this.R().clanDisciplines(v)) if (v.disciplines[d] === undefined) v.disciplines[d] = 0;
          for (const [d, r] of Object.entries(v.disciplines)) if (!r && !this.R().inClan(v, d)) delete v.disciplines[d];
          if (this.R().noAppearance(v)) v.attrs.appearance = 0; else if (!v.attrs.appearance) v.attrs.appearance = 1;
        }
        if (k === 'morality') {
          const m = this.R().morality(v);
          for (const x of m.virtues) if (v.virtues[x] === undefined) v.virtues[x] = this.R().virtueStart(x);
          for (const x of Object.keys(v.virtues)) if (!m.virtues.includes(x)) delete v.virtues[x];
          delete v.morality_rating;
        }
        onChange(); return;
      }
      if (el.matches('[data-gen]')) { if (el.value) v.generation = +el.value; else delete v.generation; onChange(); return; }
      if (el.dataset.addDisc !== undefined && el.value) { v.disciplines[el.value] = 1; onChange(); return; }
      if (el.dataset.primary) { v.primary = v.primary || {}; if (el.value) v.primary[el.dataset.primary] = el.value; else delete v.primary[el.dataset.primary]; onChange(); return; }
      if (el.dataset.addPath && el.value) { (v.paths = v.paths || []).push({ discipline: el.dataset.addPath, id: el.value, rating: 1 }); onChange(); return; }
      if (el.dataset.addRit && el.value) { (v.rituals = v.rituals || []).push({ discipline: el.dataset.addRit, id: el.value }); onChange(); return; }
      if (el.dataset.addMf && el.value) { const k = el.dataset.addMf + 's'; (v[k] = v[k] || []).push(el.value); onChange(); return; }
      if (el.dataset.elder) {
        const d = el.dataset.elder; v.elder = v.elder || {};
        const set = new Set(v.elder[d] || []); el.checked ? set.add(el.value) : set.delete(el.value);
        v.elder[d] = [...set]; onChange({ rerender: false }); return;
      }
    });
    root.addEventListener('input', e => {
      const el = e.target, v = this.v;
      if (el.dataset.text) { v[el.dataset.text] = el.value; onChange({ rerender: false }); }
      else if (el.dataset.spec) { v.specialties = v.specialties || {}; if (el.value.trim()) v.specialties[el.dataset.spec] = el.value; else delete v.specialties[el.dataset.spec]; onChange({ rerender: false }); }
    });
  },
};

// ── The chronicle's rule: vampire player characters (off by default) ─────────
Object.assign(VampireUI, {
  stRulesActive(rules) { return rules?.vampire?.allowVampires === true; },
  stRulesCardHTML(rules) {
    const on = rules?.vampire?.allowVampires === true;
    return `<div class="chron-rules-group" id="vp-st-rules">
        <h4 class="chron-rules-heading">Vampires <span class="chron-rules-subhead">V20 Kindred as player characters</span></h4>
        <label class="chron-toggle-label"><input type="checkbox" id="vp-st-allow" ${on ? 'checked' : ''}> Allow vampire player characters</label>
        <p class="chron-rules-hint">Off by default. Your own vampire NPCs never need it.</p>
      </div>`;
  },
  collectSTRules() {
    const box = document.getElementById('vp-st-allow');
    return box ? { vampire: { allowVampires: !!box.checked } } : {};
  },
  stDetailRulesHTML(rules, sec) {
    return this.stRulesActive(rules) ? sec('Vampires (V20)', '<span class="chron-dr-pill">Vampire player characters: allowed</span>') : '';
  },
  welcomeSectionHTML(rules, section) {
    return this.stRulesActive(rules) ? section('Vampires', '', '<div class="cw-item">Vampire player characters (V20) are <strong>allowed</strong>.</div>') : '';
  },
});
