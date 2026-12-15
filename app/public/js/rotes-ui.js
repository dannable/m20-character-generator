/* ═══════════════════════════════════════════════════════════════════════════
   ROTES — the list and picker, shared by the sheet and the builder

   Every mage has the list. Prism of Focus mages also have rote points, and each
   rote's Practice, Attribute and Ability (the rules are in data-prism.js).
   Globals used at call time: $, $$, escHtml, debounce, canCast, Grimoire,
   M20, PRISM, PrismUI, ALL_ABILITY_DEFS and the custom content caches.
   ═══════════════════════════════════════════════════════════════════════════ */
const RotesUI = {
  _open: null,   // id of the rote whose Prism details are being edited

  list(c) { if (!Array.isArray(c.rotes)) c.rotes = []; return c.rotes; },
  isPrism(c) { return c?.focus_mode === 'prism'; },

  /* ── markup ─────────────────────────────────────────────────────────────── */
  listHTML(c, ro = false) {
    const rows = this.list(c).map(r => `
      <div class="sheet-rote-row" data-rote-id="${escHtml(r.id)}">
        <div class="sheet-rote-main">
          <span class="sheet-rote-name">${escHtml(r.name)}</span>
          ${!ro ? `<button type="button" class="rote-remove-btn" data-rote-id="${escHtml(r.id)}" title="Remove rote" aria-label="Remove ${escHtml(r.name)}">✕</button>` : ''}
        </div>
        ${r.spheres_raw ? `<div class="sheet-rote-spheres">${escHtml(r.spheres_raw)}</div>` : ''}
        ${this.isPrism(c) ? this._prismHTML(c, r, ro) : ''}
      </div>`).join('');
    return (this.isPrism(c) ? this.tallyHTML(c) : '') + (rows || '<div class="sheet-no-rotes">No rotes known.</div>');
  },

  tallyHTML(c) {
    const p = PRISM.rotePoints(c, PrismUI.rules(c));
    return `<div class="rote-tally${p.left < 0 ? ' over' : ''}">${PrismUI.term('rotes', 'Rote points')}: <strong>${p.used}</strong> of ${p.total} used${p.left < 0 ? `, ${-p.left} too many` : ''}</div>`;
  },

  _prismHTML(c, r, ro) {
    const abil = id => ALL_ABILITY_DEFS.find(a => a.id === id)?.name || id;
    const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
    const cost = PRISM.roteCost(r, c.spheres), pool = PRISM.rotePool(c, r), p = r.practice && PRISM.practiceById(r.practice);
    const line = [`${cost} point${cost === 1 ? '' : 's'}`, p ? p.name : '', pool ? `${cap(r.attribute)} + ${abil(r.ability)}: ${pool.dice} dice` : ''].filter(Boolean).map(escHtml).join(' · ');
    const open = !ro && String(this._open) === String(r.id);
    const out = `<div class="rote-prism"><span>${line}</span>${ro ? '' : `<button type="button" class="rote-edit-btn" data-rote-id="${escHtml(r.id)}" aria-expanded="${open}">${open ? 'Done' : p ? 'Edit' : 'Choose Practice'}</button>`}</div>
      ${PRISM.roteProblems(c, r).map(x => `<div class="rote-problem">${escHtml(x)}</div>`).join('')}`;
    if (!open) return out;

    const opt = (v, label, sel) => `<option value="${escHtml(v)}"${v === sel ? ' selected' : ''}>${escHtml(label)}</option>`;
    const rated = Object.keys(c.practice_ratings || {}).filter(id => c.practice_ratings[id] > 0 || id === r.practice).map(id => PRISM.practiceById(id)).filter(Boolean);
    if (p && !rated.includes(p)) rated.push(p);
    const attrs = Object.values(M20.ATTRIBUTES).flat();
    const abils = p ? [...new Set([...p.abilityIds, ...(r.ability ? [r.ability] : [])])] : [];
    const rank = PRISM.roteRank(r, c.spheres) + 1;
    const teacher = ['mentor', 'library'].some(k => (parseInt((c.backgrounds || {})[k], 10) || 0) >= rank);
    const read = PRISM.roteDots({ spheres_raw: r.spheres_raw }, c.spheres);
    return `${out}<div class="rote-edit" data-rote-id="${escHtml(r.id)}">
      <label>Practice <select data-f="practice">${opt('', 'Choose…', r.practice || '')}${rated.map(x => opt(x.id, `${x.name} ${c.practice_ratings?.[x.id] || 0}`, r.practice)).join('')}</select></label>
      <label>Attribute <select data-f="attribute">${opt('', 'Choose…', r.attribute || '')}${attrs.map(a => opt(a.id, `${a.name} ${c[a.id] || 1}`, r.attribute)).join('')}</select></label>
      <label>Ability <select data-f="ability" ${p ? '' : 'disabled'}>${opt('', p ? 'Choose…' : 'Choose a Practice first', r.ability || '')}${abils.map(id => opt(id, `${abil(id)} ${PRISM.rotePool(c, { attribute: 'strength', ability: id }).ability}`, r.ability)).join('')}</select></label>
      <label>Sphere dots <input type="number" data-f="dots" min="1" max="50" value="${PRISM.roteDots(r, c.spheres) || ''}"></label>
      <label class="rote-taught"><input type="checkbox" data-f="taught" ${r.taught ? 'checked' : ''}> Learned from a teacher or book (half cost)</label>
      ${r.taught && !teacher ? `<div class="rote-hint">This needs a Mentor, Library or Grimoire rated ${rank} or more.</div>` : ''}
      ${r.dots ? `<div class="rote-hint">Set by hand. Clear it to use the ${read} we read from the Spheres.</div>` : ''}
    </div>`;
  },

  pickerHTML(c) {
    const chapters = (Grimoire.state.chapters || []).map(x => `<option value="${escHtml(x)}">${escHtml(x)}</option>`).join('');
    return `
      <div id="sheet-rotes-picker">
        <button type="button" class="btn-ghost sheet-add-rote-btn" id="btn-add-rote">＋ Add Rote</button>
        <div class="sheet-rote-search-panel" id="rote-search-panel" style="display:none">
          <div class="sheet-rote-search-row">
            <input type="search" class="sheet-rote-search-input" id="rote-search-input" placeholder="Search rotes…" aria-label="Search rotes" autocomplete="off" />
            <select class="sheet-rote-select" id="rote-search-chapter" aria-label="Chapter"><option value="">All Chapters</option>${chapters}</select>
            ${Object.values(c.spheres || {}).some(v => v > 0) ? '<label class="sheet-rote-castable-label"><input type="checkbox" id="rote-castable-only" checked /> Castable</label>' : ''}
            <button type="button" class="sheet-rote-search-close" id="rote-search-close" title="Close" aria-label="Close">✕</button>
          </div>
          <div class="sheet-rote-results" id="rote-search-results"><div class="sheet-rote-results-empty">Type to search for rotes…</div></div>
        </div>
      </div>`;
  },

  /* ── behaviour ──────────────────────────────────────────────────────────── */
  /** Wire a list (#sheet-rotes-list) and its picker inside `root`. `changed` runs after any change to char.rotes. */
  attach(root, c, changed) {
    const listEl = root && $('#sheet-rotes-list', root);
    if (!listEl) return;   // only mages' sheets have rotes
    const redraw = () => { listEl.innerHTML = this.listHTML(c); };
    const done = () => { redraw(); changed(); };
    const find = id => this.list(c).find(r => String(r.id) === String(id));

    listEl.addEventListener('click', e => {
      const rm = e.target.closest('.rote-remove-btn'), ed = e.target.closest('.rote-edit-btn');
      // Rote ids are numbers for Grimoire rotes and strings ('custom-N', 'chron-N-M') for custom ones
      if (rm) { c.rotes = this.list(c).filter(r => String(r.id) !== rm.dataset.roteId); done(); }
      else if (ed) {
        const id = ed.dataset.roteId;
        this._open = String(this._open) === id ? null : id; redraw();
        ($$('.rote-edit select', listEl)[0] || $$('.rote-edit-btn', listEl).find(b => b.dataset.roteId === id))?.focus();
      }
    });
    listEl.addEventListener('change', e => {
      const f = e.target.dataset.f, r = f && find(e.target.closest('.rote-edit').dataset.roteId);
      if (!r) return;
      if (f === 'taught') { if (e.target.checked) r.taught = true; else delete r.taught; }
      else if (f === 'dots') {
        const n = Math.min(50, parseInt(e.target.value, 10) || 0);
        if (n > 0 && n !== PRISM.roteDots({ spheres_raw: r.spheres_raw }, c.spheres)) r.dots = n; else delete r.dots;
      } else if (e.target.value) r[f] = e.target.value; else delete r[f];
      // An Ability the new Practice doesn't teach can't stay
      if (f === 'practice' && r.ability && !PRISM.practiceById(r.practice)?.abilityIds.includes(r.ability)) delete r.ability;
      done();
      $(`.rote-edit [data-f="${f}"]`, listEl)?.focus();
    });

    const panel = $('#rote-search-panel', root), input = $('#rote-search-input', root), chapter = $('#rote-search-chapter', root), castable = $('#rote-castable-only', root);
    if (!panel) return;
    const search = () => this._results(root, c, rote => { if (!find(rote.id)) { this.list(c).push(rote); done(); } search(); });
    $('#btn-add-rote', root).addEventListener('click', () => {
      const opening = panel.style.display === 'none';
      panel.style.display = opening ? '' : 'none';
      if (!opening) return;
      input.focus();
      if (chapter.options.length <= 1) (Grimoire.state.chapters || []).forEach(x => chapter.add(new Option(x, x)));
      search();
    });
    $('#rote-search-close', root).addEventListener('click', () => { panel.style.display = 'none'; });
    input.addEventListener('input', debounce(search, 300));
    chapter.addEventListener('change', search);
    castable?.addEventListener('change', search);
  },

  /** User + chronicle custom rotes shaped like /api/rotes rows, so the picker and canCast() treat them alike. */
  customs() {
    const shape = (r, id, badge) => {
      let sp = {};
      try { sp = typeof r.spheres === 'string' ? JSON.parse(r.spheres || '{}') : (r.spheres || {}); } catch { sp = {}; }
      const entries = Object.entries(sp || {}).filter(([, v]) => v > 0);
      const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
      return {
        id, name: r.name || 'Custom rote',
        spheres_raw: entries.map(([k, v]) => `${cap(k)} ${v}`).join(', '),
        spheres_parsed: entries.map(([k, v]) => ({ required: true, alternatives: [{ sphere: k, min: v }] })),
        source: r.source || '', page: null, _customBadge: badge,
      };
    };
    const out = _getUserCustomRotes().map(r => shape(r, `custom-${r.id}`, 'Custom'));
    _getChronicleCustom().forEach(ch => (ch.rotes || []).forEach(r => out.push(shape(r, `chron-${ch.id}-${r.id}`, `Chronicle · ${ch.name}`))));
    return out;
  },

  async _results(root, c, pick) {
    const el = $('#rote-search-results', root);
    if (!el) return;
    const search = $('#rote-search-input', root)?.value.trim() || '', chapter = $('#rote-search-chapter', root)?.value || '';
    const params = { limit: 40, page: 1, ...(search ? { search } : {}), ...(chapter ? { chapter } : {}) };
    const seq = this._seq = (this._seq || 0) + 1;
    try {
      const r = await fetch('/api/rotes?' + new URLSearchParams(params));
      if (!r.ok) throw new Error();
      let rotes = (await r.json()).rotes || [];
      // Custom and chronicle rotes sit at the top (they are not in /api/rotes), unless a Grimoire chapter is selected
      if (!chapter) {
        await Promise.all([_loadUserCustomRotes(), _loadChronicleCustom()]).catch(() => {});
        const q = search.toLowerCase();
        rotes = [...this.customs().filter(x => !q || x.name.toLowerCase().includes(q) || x.spheres_raw.toLowerCase().includes(q)), ...rotes];
      }
      if (seq !== this._seq) return;   // a later search has taken over
      if ($('#rote-castable-only', root)?.checked) rotes = rotes.filter(x => canCast(x, c.spheres || {}));
      rotes = rotes.slice(0, 20);
      if (!rotes.length) { el.innerHTML = '<div class="sheet-rote-results-empty">No rotes found.</div>'; return; }
      const known = new Set(this.list(c).map(x => String(x.id)));
      const prism = this.isPrism(c);
      el.innerHTML = rotes.map((x, i) => `<div class="sheet-rote-result-item${known.has(String(x.id)) ? ' already-known' : ''}" data-i="${i}" data-rote-id="${escHtml(x.id)}">
          <span class="sheet-rote-result-name">${escHtml(x.name)}${x._customBadge ? ` <span class="mf-custom-badge">${escHtml(x._customBadge)}</span>` : ''}</span>
          <span class="sheet-rote-result-spheres">${escHtml(x.spheres_raw || '')}${prism ? ` · ${PRISM.roteDots(x, c.spheres)} points` : ''}</span>
          <span class="sheet-rote-result-source">${x.source ? escHtml(x.source) : ''}${x.page ? ` · Grimoire p.${x.page}` : ''}</span>
        </div>`).join('');
      $$('.sheet-rote-result-item:not(.already-known)', el).forEach(item => item.addEventListener('click', () => {
        const x = rotes[+item.dataset.i]; pick({ id: x.id, name: x.name, spheres_raw: x.spheres_raw || '' });
      }));
    } catch { el.innerHTML = '<div class="sheet-rote-results-empty">Error loading rotes.</div>'; }
  },

  /* ── builder: the Finishing step of a Prism mage ────────────────────────── */
  builderHTML(c) {
    if (!PrismUI.isPrism(c)) return '';
    return `
    <!-- ── Rotes ── -->
    <details class="fb-details" id="fb-rotes">
      <summary class="fb-details-summary">
        Rotes <span class="fb-details-cost" id="fb-cost-rotes"></span>
        <span class="fb-details-hint">${PRISM.COSTS.rotes.perFreebie} points per freebie · <span class="page-ref">PoF p. 32</span></span>
      </summary>
      <div class="fb-section-note">A rote costs one point for each of its Sphere dots, or half that if a teacher or a book taught you. It belongs to one of your Practices, and you roll an Attribute + Ability for it instead of Arete.</div>
      <div id="rote-buy">${this._buyHTML(c)}</div>
      <div id="sheet-rotes-list">${this.listHTML(c)}</div>
      ${this.pickerHTML(c)}
    </details>`;
  },
  _buyHTML(c) {
    const p = PRISM.rotePoints(c, PrismUI.rules(c));
    return `<div class="rote-buy"><span>${p.start} points to start with. Buy more with freebies:</span>
      <button type="button" class="btn-ghost btn-sm" data-buy="-1" aria-label="One freebie less" ${p.freebies ? '' : 'disabled'}>−</button>
      <strong>${p.freebies}</strong>
      <button type="button" class="btn-ghost btn-sm" data-buy="1" aria-label="One freebie more">＋</button>
      <span>${p.freebies ? `= ${p.freebies * PRISM.COSTS.rotes.perFreebie} more points` : ''}</span></div>`;
  },
  attachBuilder(content, creator) {
    const root = $('#fb-rotes', content), c = creator.char;
    if (!root) return;
    const cost = () => creator.updateSectionCost('fb-cost-rotes', PRISM.rotePoints(c).freebies);
    cost();
    this.attach(root, c, () => creator.updateFreebieDisplay());
    $('#rote-buy', root).addEventListener('click', e => {
      const b = e.target.closest('[data-buy]'); if (!b) return;
      const key = PRISM.ROTE_FREEBIE_KEY, n = PRISM.rotePoints(c).freebies + +b.dataset.buy;
      c.freebie_spent = { ...(c.freebie_spent || {}) };
      if (n > 0) c.freebie_spent[key] = n; else delete c.freebie_spent[key];
      $('#rote-buy', root).innerHTML = this._buyHTML(c);
      $(`[data-buy="${b.dataset.buy}"]:not(:disabled)`, root)?.focus();
      $('#sheet-rotes-list', root).innerHTML = this.listHTML(c);
      cost(); creator.updateFreebieDisplay();
    });
  },
};
