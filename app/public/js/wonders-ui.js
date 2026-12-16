/* ═══════════════════════════════════════════════════════════════════════════
   WONDERS ON THE SHEET (WONDERS-PLAN-2026-12-15, phase 2)

   A card for each Wonder the character owns: what it does, its Quintessence,
   Paradox and uses, a roll, and recharging. js/wonder-rules.js has the rules
   and says where everything is stored; server/wonders.js makes the rolls.
   Globals used at call time: $, escHtml, toast, App, WonderRules,
   WonderDesigner, getMergedWonders, wonderStatText, the Wonder caches.
   ═══════════════════════════════════════════════════════════════════════════ */
const WondersUI = {
  _open: null,    // { key, panel } of the form that is open
  _last: {},      // the last roll of each Wonder, until the sheet is left
  _for: null,     // the character those two are about
  _saving: Promise.resolve(),

  catalogue(name) { return getMergedWonders().find(w => w.name === name) || null; },
  // A custom Wonder's design and text go with the character, so they still work
  // for someone who can't see where it came from
  snapshot(entry) { return entry && entry._custom ? { design: entry.design || null, description: entry.description || '' } : null; },

  // Everything the cards show, worked out
  list(char) {
    const states = char.wonder_state || {};
    return WonderRules.owned(char).map(o => {
      const cat = o.custom ? null : this.catalogue(o.name), t = WonderRules.traits(o, cat, states[o.key]);
      return { ...o, cat, t, s: WonderRules.stateOf(t, states[o.key]) };
    });
  },
  readOnly(sheet) { return !!sheet.sharedToken || !!sheet._stChronicleId; },

  /* ── markup ─────────────────────────────────────────────────────────────── */
  bandHTML(sheet, char) {
    if (this._for !== char.id) { this._for = char.id; this._open = null; this._last = {}; }
    const ro = this.readOnly(sheet), all = this.list(char), vampire = char.character_type === 'vampire', makes = this.makes(sheet, char);
    if (!all.length && (vampire || (ro && !makes))) return '';
    const add = ro || vampire ? '' : `<button type="button" class="sheet-band-add" id="sheet-wonder-add">＋ Add Wonder…</button>${makes ? '<button type="button" class="sheet-band-add" id="sheet-wonder-make">＋ Make a Wonder…</button>' : ''}`;
    return `<div class="sheet-band sheet-wonders-band${all.length ? '' : ' sheet-optional sheet-band-collapsed'}" id="sheet-wonders-band"${!all.length && ro ? ' hidden' : ''}>
      ${sheet._bandTitle('Wonders', add)}
      <div class="wcards">${all.map(x => this.cardHTML(x, char, ro, all)).join('')}</div>
      ${makes ? '<div id="sheet-crafts"></div>' : ''}</div>`;
  },
  // Whether Wonders in the making belong here: a mage's own sheet, or the
  // Storyteller's view of it (js/wonder-craft-ui.js)
  makes(sheet, char) { return !sheet.sharedToken && !!char.id && !char.is_draft && Kinds.has(char.character_type, 'arete'); },

  cardHTML(x, char, ro, all) {
    const { t, s, key } = x, W = WonderRules, k = escHtml(key), open = !ro && this._open?.key === key ? this._open.panel : '';
    const rolls = { own: 'Arete', maker: 'Arete', gnosis: 'Gnosis' }[t.rolls];
    const cost = x.from === 'background' ? wonderStatText(x.entry.background_cost ?? x.cat?.background_cost) : '';
    const meta = [t.type ? WonderDesigner._term(t.type, t.label) : escHtml(t.label), t.rolls === 'user' ? 'Rolls its user’s Arete' : rolls && t.pool ? `${rolls} ${t.pool}` : '', cost ? `${escHtml(cost)} ${cost === '1' ? 'point' : 'points'}` : ''].filter(Boolean).join(' · ');
    const why = W.unusable(t, s, char), canRoll = t.rolls && t.rolls !== 'none';
    const badge = s.broken ? 'Destroyed' : t.uses && !s.uses ? 'Used up' : t.holds && !s.q && !t.vessel ? 'Out of Quintessence' : '';
    const effects = t.effects.map(e => `<li>${escHtml(e.name)}${Object.keys(e.spheres).length ? ` <em>${escHtml(W.spheresText(e.spheres))}</em>` : ''}</li>`).join('');
    const named = (label, a) => a.length ? `<p class="wcard-line"><span>${label}:</span> ${a.map(f => `${escHtml(f.name)} (${f.points})`).join(', ')}</p>` : '';
    const text = x.from === 'gear' ? x.entry.description : x.custom ? x.custom.description : x.cat?.description;
    const btn = (panel, label, cls = 'btn-ghost') => `<button type="button" class="${cls} btn-sm" data-w-open="${panel}" aria-expanded="${open === panel}">${label}</button>`;
    const acts = ro ? '' : `<div class="wcard-acts">
        ${!s.broken && t.vessel && s.q ? btn('draw', 'Draw from it', 'btn-secondary') : ''}
        ${canRoll && !why ? btn('use', 'Use', 'btn-secondary') : ''}
        ${!s.broken && t.holds && s.q < (t.vessel ? t.holds - s.p : t.holds) ? btn('recharge', 'Recharge') : ''}
        ${btn('details', t.fixed ? 'Notes' : 'Details')}
        ${x.from === 'gear' ? '<button type="button" class="btn-ghost btn-sm" data-w-remove>Remove</button>' : ''}</div>`;
    return `<section class="wcard${s.broken ? ' is-broken' : ''}" data-key="${k}" aria-label="${escHtml(x.name)}">
      <div class="wcard-head"><h4>${escHtml(x.name)}</h4>${badge ? `<span class="wcard-badge">${badge}</span>` : ''}</div>
      <p class="wcard-meta">${meta}</p>
      ${effects ? `<ul class="wcard-effects">${effects}</ul>` : ''}${named('Features', t.features)}${named('Flaws', t.flaws)}
      ${t.permanent ? `<p class="wcard-line">Carries ${t.permanent} permanent Paradox.</p>` : ''}
      ${t.unsure.length && !ro ? `<p class="wcard-line">The book gives ${escHtml(t.unsure.join(' and '))}. Choose yours in Details.</p>` : ''}
      ${t.holds || t.uses ? `<div class="wcard-tracks">
        ${t.holds ? this._track('q', 'Quintessence', s.q, t.vessel ? t.holds - s.p : t.holds, ro || s.broken) + (t.vessel || W.soaks(t) ? this._track('p', 'Paradox', s.p, t.holds, ro || s.broken) : '') : ''}
        ${t.uses ? this._track('uses', 'Uses left', s.uses, t.uses, ro || s.broken) : ''}</div>` : ''}
      ${canRoll && why && !s.broken && !badge && !t.unsure.length && !ro ? `<p class="wcard-line">${escHtml(why)}</p>` : ''}
      ${s.notes ? `<p class="wcard-notes">${escHtml(s.notes).replace(/\n/g, '<br>')}</p>` : ''}
      ${text ? `<details class="wcard-text"><summary>Description</summary><p>${escHtml(text).replace(/\n/g, '<br>')}</p></details>` : ''}
      ${acts}
      ${open ? this[`_${open}HTML`](x, char, all) : ''}
      ${this._resultHTML(this._last[key])}</section>`;
  },

  _track(f, label, n, max, ro) {
    const b = (d, sign, off) => `<button type="button" class="wtrack-btn" data-w-step="${f}" data-d="${d}" aria-label="${d > 0 ? 'Add' : 'Take away'} one: ${label}"${off ? ' disabled' : ''}>${sign}</button>`;
    return `<div class="wtrack wtrack-${f}"><span class="wtrack-label">${label}</span>
      <span class="wtrack-num">${ro ? '' : b(-1, '−', n <= 0)}<span><strong>${n}</strong> of ${max}</span>${ro ? '' : b(1, '+', n >= max)}</span>
      <span class="wtrack-bar" aria-hidden="true"><i style="width:${max ? Math.round(100 * n / max) : 0}%"></i></span></div>`;
  },

  _opts(pairs, cur) { return pairs.map(([v, l]) => `<option value="${escHtml(String(v))}"${String(v) === String(cur) ? ' selected' : ''}>${escHtml(l)}</option>`).join(''); },
  _num(name, label, value, lo, hi, ph = '') { return `<label>${label}<input class="form-input" type="number" inputmode="numeric" name="${name}" min="${lo}" max="${hi}" value="${value}" placeholder="${escHtml(String(ph))}"></label>`; },
  _form(panel, inner, go) {
    return `<form class="wcard-form" data-w-form="${panel}">${inner}<p class="wcard-error" role="alert" hidden></p>
      <div class="wcard-acts"><button type="submit" class="btn-primary btn-sm">${go}</button><button type="button" class="btn-ghost btn-sm" data-w-cancel>Cancel</button></div></form>`;
  },

  _useHTML({ t, s }, char) {
    const W = WonderRules, dice = t.rolls === 'user' ? Number(char.arete) || 0 : t.pool, ranks = [1, 2, 3, 4, 5].map(n => [n, String(n)]);
    const rankOf = e => Math.max(1, ...Object.values(e.spheres));
    return this._form('use', `
      ${t.rolls === 'gnosis' ? `<p class="wcard-hint">First win the spirit over: your Willpower, difficulty 7, against its Gnosis. One success is enough. ${WonderDesigner._term('fetish', 'How Fetishes work')}</p>` : ''}
      <div class="wcard-fields">
        ${t.effects.length > 1 ? `<label>Power<select class="form-select" name="effect">${this._opts(t.effects.map((e, i) => [rankOf(e) + ':' + i, e.name || W.spheresText(e.spheres)]), '')}</select></label>` : ''}
        <label>Difficulty<select class="form-select" name="difficulty">${this._opts([3, 4, 5, 6, 7, 8, 9, 10].map(n => [n, n === 7 ? '7 (usual)' : String(n)]), 7)}</select></label>
        <label>The Effect is<select class="form-select" name="situation">${this._opts(Object.entries(W.SITUATIONS), 'coincidental')}</select></label>
        ${t.holds ? this._num('spend', 'Quintessence to spend', Math.min(1, s.q), 0, s.q) : ''}
        ${t.fixed ? '' : `<label>Its highest Sphere<select class="form-select" name="rank">${this._opts(ranks, t.rank)}</select></label>`}
      </div>
      ${W.soaks(t) && W.isAwakened(char) ? `<fieldset class="wcard-by"><legend>Any Paradox goes to</legend>
        <label><input type="radio" name="by" value="wonder" checked> the Wonder (${s.p} of ${t.holds})</label><label><input type="radio" name="by" value="user"> you</label></fieldset>` : ''}`, `Roll ${dice} ${dice === 1 ? 'die' : 'dice'}`);
  },

  _drawHTML({ t, s }) {
    return this._form('draw', `<div class="wcard-fields">${this._num('n', 'Quintessence to draw', 1, 1, s.q)}</div>
      <label class="wcard-check"><input type="checkbox" name="vulgar"> It fuels a vulgar Effect, so the ${escHtml(t.label)} takes 1 Paradox</label>`, 'Draw');
  },

  _rechargeHTML(x, char, all) {
    const { t, s, key } = x, W = WonderRules, mage = W.isAwakened(char), prime = Number((char.spheres || {}).prime) || 0;
    const from = [...(mage && Number(char.quintessence) > 0 ? [['own', `Your own Quintessence (${char.quintessence})`]] : []),
      ...all.filter(o => o.key !== key && o.t.vessel && o.s.q && !o.s.broken).map(o => [o.key, `${o.name} (${o.s.q})`]), ['other', t.vessel ? 'Tass, or a Node' : 'Tass, a Node or another source']];
    const space = (t.vessel ? t.holds - s.p : t.holds) - s.q, dots = Math.ceil(t.holds / 5);
    return this._form('recharge', `<div class="wcard-fields">${this._num('n', 'Quintessence to put in', space, 1, space)}
      <label>From<select class="form-select" name="from">${this._opts(from, '')}</select></label></div>
      <p class="wcard-hint">${t.vessel ? `Takes Prime 3, or leave it by a Node to regain ${dots} a day.` : 'Takes Prime 3, or a Periapt or Matrix.'}${mage && prime < 3 ? ` ${escHtml(char.name || 'This mage')} has Prime ${prime}.` : ''} ${WonderDesigner._term('recharging', 'More')}</p>`, 'Recharge');
  },

  _detailsHTML({ t, s, cat }) {
    const W = WonderRules, set = s.set, gnosis = t.rolls === 'gnosis', says = v => wonderStatText(v) || '?';
    return this._form('details', `${t.fixed ? '' : `<p class="wcard-hint">Leave a box empty to use what the book says.</p><div class="wcard-fields">
        <label>Kind<select class="form-select" name="type">${this._opts([['', cat?.type && cat.type !== 'Unknown' ? cat.type : 'Not known'], ...W.ORDER.map(k => [k, W.TYPES[k].label])], set.type || '')}</select></label>
        ${this._num('arete', gnosis ? 'Gnosis' : 'Arete', set.arete ?? '', 0, 10, says(gnosis ? cat?.gnosis : cat?.arete))}
        ${this._num('holds', 'Quintessence it holds', set.holds ?? '', 0, 200, says(cat?.quintessence))}
        ${this._num('uses', 'Uses, if it runs out', set.uses ?? '', 0, 100, t.uses || 'No limit')}</div>`}
      <label>Notes<textarea class="form-input" name="notes" rows="3" maxlength="1000" placeholder="How it works, where it came from">${escHtml(s.notes)}</textarea></label>
      <label class="wcard-check"><input type="checkbox" name="broken"${s.broken ? ' checked' : ''}> It is destroyed</label>`, 'Save');
  },

  _resultHTML(r) {
    if (!r) return '<div class="wcard-result" role="status"></div>';
    const v = r.result, word = v.outcome === 'botch' ? '<b class="roll-botch">Botch</b>' : v.outcome === 'success' ? `<b class="roll-success">${v.successes} ${v.successes === 1 ? 'success' : 'successes'}</b>` : '<b class="roll-fail">Failure</b>';
    return `<div class="wcard-result" role="status"><div class="roll-dice">${v.dice.map(d => `<span class="die${d >= v.difficulty || d === 10 ? ' die-hit' : ''}${d === 1 ? ' die-one' : ''}${d === 10 ? ' die-ten' : ''}">${d}</span>`).join('')}</div>
      <p>${word} at difficulty ${v.difficulty}. ${r.says.map(escHtml).join(' ')}${r.logged ? ' Added to the session’s rolls.' : ''}</p></div>`;
  },

  /* ── behaviour ──────────────────────────────────────────────────────────── */
  // Keep some of one Wonder's state, leaving the rest as it was
  _patch(char, x, changes) {
    if (!char.wonder_state || Array.isArray(char.wonder_state)) char.wonder_state = {};
    char.wonder_state[x.key] = { ...char.wonder_state[x.key], ...changes };
  },

  // One after another, so a late answer can't undo a newer change
  _save(char, fields, more = {}) {
    const body = JSON.stringify({ ...Object.fromEntries(fields.map(f => [f, char[f]])), ...more });
    this._saving = this._saving.then(async () => {
      try { const r = await fetch(`/api/characters/${char.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }); if (!r.ok) throw new Error(); }
      catch { toast('That change to the Wonder couldn’t be saved.', 'error'); }
    });
    return this._saving;
  },

  redraw(sheet, focus) {
    const band = document.getElementById('sheet-wonders-band'); if (!band) return;
    // Wonders in the making keep their place and whatever form is open
    const crafts = document.getElementById('sheet-crafts'), shown = band.classList.contains('sheet-band-collapsed'), at = crafts?.contains(document.activeElement) ? document.activeElement : null;
    band.outerHTML = this.bandHTML(sheet, sheet.char);
    if (crafts?._wc) { document.getElementById('sheet-crafts')?.replaceWith(crafts); if (!shown) this._unfold(); at?.focus(); }
    this.attach(sheet);
    if (focus) document.querySelector(`#sheet-wonders-band ${focus}`)?.focus();
  },

  _unfold() { const b = document.getElementById('sheet-wonders-band'); if (b) { b.classList.remove('sheet-band-collapsed', 'sheet-optional'); b.hidden = false; } },
  _mountCrafts(sheet, char) {
    const el = document.getElementById('sheet-crafts'); if (!el || el._wc) return;
    WonderCraftUI.mount(el, char.id, {
      onLoad: v => { if (v.crafts.length) this._unfold(); },
      onChange: d => {
        if (sheet.char !== char) return;
        if (d.crafts.length) this._unfold();
        if (!d.sheet) return;
        Object.assign(char, d.sheet); sheet.refreshQP(); sheet.refreshWillpower();
        this.redraw(sheet);
        if (d.outcome === 'complete') document.querySelector(`#sheet-wonders-band .wcard[data-key="g:craft${d.id}"]`)?.scrollIntoView({ block: 'nearest' });
      },
    });
  },

  attach(sheet) {
    const band = document.getElementById('sheet-wonders-band'), char = sheet.char;
    if (!band) return;
    this._mountCrafts(sheet, char);
    if (_wondersData === null) ensureWondersLoaded().then(() => { if (sheet.char === char) this.redraw(sheet); });
    if (this.readOnly(sheet)) return;
    const card = el => { const c = el.closest('.wcard'); return c && { key: c.dataset.key, x: this.list(char).find(o => o.key === c.dataset.key), at: `.wcard[data-key="${CSS.escape(c.dataset.key)}"]` }; };

    band.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'sheet-wonder-add') { this.openPicker(sheet); return; }
      if (b.id === 'sheet-wonder-make') { this._unfold(); WonderCraftUI.start(document.getElementById('sheet-crafts')); return; }
      const c = card(b); if (!c?.x) return;
      const { x, at } = c, k = b.dataset;
      if (k.wOpen) {
        const shut = this._open?.key === x.key && this._open.panel === k.wOpen;
        this._open = shut ? null : { key: x.key, panel: k.wOpen };
        if (!shut) delete this._last[x.key];
        this.redraw(sheet, shut ? `${at} [data-w-open="${k.wOpen}"]` : `${at} .wcard-form :is(select, input, textarea)`);
      } else if ('wCancel' in k) { const p = this._open?.panel; this._open = null; this.redraw(sheet, `${at} [data-w-open="${p}"]`); }
      else if (k.wStep) {
        const f = k.wStep, s = { ...x.s }, max = { q: x.t.vessel ? x.t.holds - s.p : x.t.holds, p: x.t.holds, uses: x.t.uses }[f];
        s[f] = Math.max(0, Math.min(max, s[f] + Number(k.d)));
        if (x.t.vessel) s.q = Math.min(s.q, x.t.holds - s.p);
        this._patch(char, x, x.t.holds ? { q: s.q, p: s.p, ...(f === 'uses' ? { uses: s.uses } : {}) } : { uses: s.uses });
        this._save(char, ['wonder_state']);
        this.redraw(sheet, `${at} [data-w-step="${f}"][data-d="${k.d}"]`);
        if (document.activeElement === document.body) document.querySelector(`#sheet-wonders-band ${at} [data-w-step="${f}"]:not(:disabled)`)?.focus();
      } else if ('wRemove' in k) {
        if (!confirm(`Remove "${x.name}" from this sheet? Its notes and charges go too.`)) return;
        char.gear.splice(x.index, 1); if (char.wonder_state) delete char.wonder_state[x.key];
        delete this._last[x.key]; if (this._open?.key === x.key) this._open = null;
        this._save(char, ['gear', 'wonder_state'], { removed_wonder: x.entry.wonder.id });
        this.redraw(sheet, '#sheet-wonder-add');
      }
    });

    band.addEventListener('submit', async e => {
      const form = e.target.closest('[data-w-form]'); if (!form) return;
      e.preventDefault();
      const c = card(form); if (!c?.x) return;
      const { x, at } = c, v = Object.fromEntries(new FormData(form)), panel = form.dataset.wForm;
      const problem = msg => { const p = form.querySelector('.wcard-error'); p.textContent = msg; p.hidden = !msg; };
      const done = () => { this._open = null; this.redraw(sheet, `${at} [data-w-open="${panel}"]`); if (document.activeElement === document.body) document.querySelector(`#sheet-wonders-band ${at} [data-w-open]`)?.focus(); };
      if (panel === 'use') {
        const go = form.querySelector('[type="submit"]'); go.disabled = true;
        try {
          await this._saving;
          const rank = v.effect ? v.effect.split(':')[0] : v.rank;
          const r = await fetch(`/api/characters/${char.id}/wonders/use`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: x.key, difficulty: v.difficulty, situation: v.situation, spend: v.spend, by: v.by, rank }) });
          const d = await r.json().catch(() => null);
          if (!r.ok || !d) throw new Error(d?.error || 'The roll didn’t go through.');
          Object.assign(char, { wonder_state: d.wonder_state, quintessence: d.quintessence, paradox: d.paradox });
          this._last[x.key] = d; sheet.refreshQP(); done();
        } catch (err) { problem(err.message); go.disabled = false; }
      } else if (panel === 'draw') {
        const n = Math.max(1, Math.min(x.s.q, parseInt(v.n, 10) || 1)), p = Math.min(x.t.holds, x.s.p + (v.vulgar ? 1 : 0));
        this._patch(char, x, { q: Math.min(x.s.q - n, x.t.holds - p), p });
        this._save(char, ['wonder_state']); done();
      } else if (panel === 'recharge') {
        const n = parseInt(v.n, 10) || 0, space = (x.t.vessel ? x.t.holds - x.s.p : x.t.holds) - x.s.q;
        const src = this.list(char).find(o => o.key === v.from), avail = v.from === 'own' ? Number(char.quintessence) || 0 : src ? src.s.q : Infinity;
        if (n < 1) return problem('Put in at least 1.');
        if (n > space) return problem(`It has room for ${space}.`);
        if (n > avail) return problem(`There is only ${avail} to take.`);
        this._patch(char, x, { q: x.s.q + n, p: x.s.p });
        if (v.from === 'own') char.quintessence -= n; else if (src) this._patch(char, src, { q: src.s.q - n, p: src.s.p });
        this._save(char, v.from === 'own' ? ['wonder_state', 'quintessence'] : ['wonder_state']);
        sheet.refreshQP(); done();
      } else if (panel === 'details') {
        const next = { notes: (v.notes || '').trim(), broken: !!v.broken };
        if (!x.t.fixed) {
          next.set = {};
          if (v.type) next.set.type = v.type;
          for (const f of ['arete', 'holds', 'uses']) if (v[f] !== '') next.set[f] = Math.max(0, parseInt(v[f], 10) || 0);
        }
        this._patch(char, x, next);
        // Holding a different amount, it starts again full
        const now = WonderRules.traits(x, x.cat, char.wonder_state[x.key]), raw = char.wonder_state[x.key];
        if (now.holds !== x.t.holds) { delete raw.q; delete raw.p; }
        if (now.uses !== x.t.uses) delete raw.uses;
        this._save(char, ['wonder_state']); done();
      }
    });
  },

  // ── Adding one that cost no Background: found, given, or made ──
  fromCatalogue(entry, description) {
    const custom = this.snapshot(entry);
    return { name: entry.name, description, wonder: { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, ...(custom ? { custom } : {}) } };
  },
  async openPicker(sheet) {
    await Promise.all([ensureWondersLoaded(), _loadUserCustomWonders(), _loadChronicleCustom()]);
    $('#modal-title').textContent = 'Add a Wonder';
    $('#modal-body').innerHTML = `<div class="gear-wonder-picker">
        <input type="search" class="form-input gear-wonder-search" aria-label="Search Wonders" placeholder="Search by name, description or book…" autocomplete="off" />
        <div class="gear-wonder-results-scroll"><div class="gear-wonder-results"></div></div>
        <p class="gear-wonder-hint">For a Wonder found, given or made. It costs no Background points. Design your own in the Grimoire, and it appears here.</p></div>`;
    const confirmBtn = $('#modal-confirm'); if (confirmBtn) confirmBtn.style.display = 'none';
    const cancelBtn = document.querySelector('.modal-footer .btn-ghost'); if (cancelBtn) cancelBtn.textContent = 'Close';
    $('#modal-overlay').style.display = 'flex';
    const body = $('#modal-body'), search = body.querySelector('.gear-wonder-search'), listEl = body.querySelector('.gear-wonder-results'), all = getMergedWonders();
    const render = () => {
      const q = search.value.toLowerCase().trim();
      const hits = all.map((w, i) => [w, i]).filter(([w]) => !q || [w.name, w.description, w.source_book].some(v => (v || '').toLowerCase().includes(q)));
      listEl.innerHTML = hits.map(([w, i]) => `<button type="button" class="wonder-result-item${w._custom ? ' wonder-result-custom' : ''}" data-i="${i}">
          <span class="wonder-result-main"><span class="wonder-result-name">${escHtml(w.name)}${w._custom ? '<span class="mf-custom-badge wonder-result-custom-badge">CUSTOM</span>' : ''}</span>
            <span class="wonder-result-src">${escHtml([w._customSource || w.source_book, w.type !== 'Unknown' && w.type, wonderStatText(w.arete) && `Arete ${wonderStatText(w.arete)}`].filter(Boolean).join(' · '))}</span></span>
          <span class="wonder-result-cost">${escHtml(wonderStatText(w.background_cost) || '?')} pts</span></button>`).join('') || '<div class="wonder-no-results">No Wonders match your search.</div>';
    };
    render(); search.addEventListener('input', render); setTimeout(() => search.focus(), 0);
    listEl.addEventListener('click', e => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const entry = all[b.dataset.i], src = !entry._custom && entry.source_book ? `${entry.source_book}${entry.source_page ? ` p.${entry.source_page}` : ''}` : '';
      if (!Array.isArray(sheet.char.gear)) sheet.char.gear = [];
      sheet.char.gear.push(this.fromCatalogue(entry, [entry.description, src].filter(Boolean).join('\n\n')));
      this._save(sheet.char, ['gear']); this.redraw(sheet); App.closeModal();
      toast(`"${entry.name}" added to Wonders.`);
    });
  },
};
