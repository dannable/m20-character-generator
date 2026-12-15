// The Wonder designer (WONDERS-PLAN-2026-12-15, phase 1): one form for making a
// Wonder by the Book of Secrets, used by the Grimoire, a chronicle's own content
// and a world's encyclopedia. js/wonder-rules.js does the sums.
// "No particular kind" keeps the old form: a name, a price and a description.
const WonderDesigner = {
  _n: 0,
  _term(id, text) { return `<span class="codex-link setting-rule" role="button" tabindex="0" data-codex="crafting:${id}" title="${escHtml(text)}: open in the encyclopedia">${escHtml(text)}</span>`; },
  _dots(n) { return `<span aria-hidden="true">${'●'.repeat(n)}${'○'.repeat(Math.max(0, 5 - n))}</span><span class="sr-only">${n} ${n === 1 ? 'dot' : 'dots'}</span>`; },

  // item: { name, description, level, design }. onSave(payload) may throw; the
  // form stays, with its button back. opts.naming false leaves the name and
  // description to the page it is on.
  mount(el, { item = null, title = '', saveLabel = 'Save', onSave, onCancel, naming = true } = {}) {
    const W = WonderRules, uid = `wd${++this._n}`;
    const st = { name: item?.name || '', description: item?.description || '', level: item?.level || 1, design: null, char: null };
    const load = d => ({ dots: '', arete: '', points: '', gnosis: 3, willing: false, living: false, mode: 'matching', skilled: false, benefits: 1, effects: [], features: [], flaws: [], ...JSON.parse(JSON.stringify(d || {})) });
    st.design = load(item?.design || (item ? { type: '' } : { type: 'talisman' }));
    const d = () => st.design, T = () => W.TYPES[d().type];
    const opt = (v, label, cur) => `<option value="${escHtml(String(v))}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${escHtml(label)}</option>`;
    const field = (label, html, hint = '', cls = '') => `<div class="wd-field ${cls}">${label}${html}${hint ? `<p class="form-hint">${hint}</p>` : ''}</div>`;
    const lab = (id, text) => `<label class="form-label" for="${uid}-${id}">${text}</label>`;
    const num = (key, lo, hi, ph = '') => `<input class="form-input" type="number" inputmode="numeric" id="${uid}-${key}" data-wd="${key}" min="${lo}" max="${hi}" value="${escHtml(String(d()[key] ?? ''))}" placeholder="${ph}">`;
    const check = (key, text) => `<label class="wd-check"><input type="checkbox" data-wd="${key}"${d()[key] ? ' checked' : ''}> ${text}</label>`;

    const effectRow = (e, i) => `<li class="wd-row">
        <input class="form-input wd-row-name" data-wd-list="effects" data-i="${i}" data-k="name" maxlength="200" value="${escHtml(e.name || '')}" aria-label="Effect ${i + 1}: what it does" placeholder="What it does, e.g. calls lightning">
        <button type="button" class="btn-ghost btn-sm wd-del" data-wd-del="effects" data-i="${i}" aria-label="Remove effect ${i + 1}">✕</button>
        <div class="wd-spheres">${W.SPHERES.filter(s => e.spheres?.[s]).map(s => `<label class="wd-sphere"><span>${W.SPHERE_NAMES[s]}</span>
          <select class="form-select" data-wd-sphere="${s}" data-i="${i}">${[1, 2, 3, 4, 5].map(n => opt(n, String(n), e.spheres[s])).join('')}${opt(0, 'Remove', '')}</select></label>`).join('')}
          <select class="form-select wd-add-sphere" data-wd-addsphere data-i="${i}" aria-label="Add a Sphere to effect ${i + 1}"><option value="">＋ Sphere…</option>${W.SPHERES.filter(s => !e.spheres?.[s]).map(s => opt(s, W.SPHERE_NAMES[s], '')).join('')}</select></div></li>`;
    const traitRow = (kind, x, i) => `<li class="wd-row">
        <input class="form-input wd-row-name" data-wd-list="${kind}" data-i="${i}" data-k="name" maxlength="120" value="${escHtml(x.name || '')}" aria-label="${kind === 'features' ? 'Feature' : 'Flaw'} ${i + 1}" placeholder="${kind === 'features' ? 'Comes when called' : 'Works only at night'}">
        <select class="form-select" data-wd-list="${kind}" data-i="${i}" data-k="points" aria-label="Points">${[1, 2, 3].map(n => opt(n, `${n} pt`, x.points || 1)).join('')}</select>
        <button type="button" class="btn-ghost btn-sm wd-del" data-wd-del="${kind}" data-i="${i}" aria-label="Remove ${kind === 'features' ? 'feature' : 'flaw'} ${i + 1}">✕</button></li>`;
    const listHTML = (kind, legend, rows, add, hint = '') => `<fieldset class="wd-list"><legend class="form-label">${legend}</legend>${hint ? `<p class="form-hint">${hint}</p>` : ''}
        <ul>${rows}</ul><button type="button" class="btn-ghost btn-sm" data-wd-add="${kind}">＋ ${add}</button></fieldset>`;

    const typeFields = () => {
      const t = T(); if (!t) return '';
      const c = W.compute(d());
      return `<div class="wd-grid">
        ${field(lab('dots', this._term('price', 'Dots')), `<select class="form-select" id="${uid}-dots" data-wd="dots">${opt('', t.noEffects || t.book || d().type === 'primer' ? 'Choose…' : `As its Effects (${c.suggested})`, d().dots)}${[1, 2, 3, 4, 5].map(n => opt(n, `${'•'.repeat(n)}  ${n}`, d().dots)).join('')}</select>`)}
        ${t.arete === 'own' ? field(lab('arete', 'Arete'), num('arete', 1, 10, String(c.dots)), 'Each point above its dots costs one more.') : ''}
        ${t.arete === 'maker' ? field(lab('arete', 'Its maker’s Arete'), num('arete', 1, 10, '?')) : ''}
        ${t.arete === 'gnosis' ? field(lab('gnosis', 'Spirit’s Gnosis'), num('gnosis', 1, 10)) : ''}
        ${t.batch ? field(lab('mode', 'Energy'), `<select class="form-select" id="${uid}-mode" data-wd="mode"${d().living ? ' disabled' : ''}>${Object.entries(W.ENERGY).map(([k, v]) => opt(k, v, d().mode)).join('')}</select>`) : ''}
        ${t.book ? field(lab('benefits', 'Benefits it teaches'), num('benefits', 1, 6), 'Each after the first costs one more.') : ''}
      </div>
      <div class="wd-checks">${t.arete === 'gnosis' ? check('willing', 'The spirit is willing') : ''}${t.batch || t.noEffects ? check('living', 'It is a living thing') : ''}${d().type === 'grimoire' ? check('skilled', 'Its author has Art or Expression 4') : ''}</div>
      ${t.noEffects ? '' : listHTML('effects', t.single ? 'Effect' : 'Effects', d().effects.map(effectRow).join(''), 'Effect', t.single ? 'This kind has one.' : 'Up to one for each dot.')}
      <div class="wd-two">${listHTML('features', this._term('features-and-flaws', 'Features'), d().features.map((x, i) => traitRow('features', x, i)).join(''), 'Feature')}
        ${listHTML('flaws', this._term('features-and-flaws', 'Flaws'), d().flaws.map((x, i) => traitRow('flaws', x, i)).join(''), 'Flaw')}</div>`;
    };

    const summary = () => {
      const c = W.compute(d());
      if (!c) return '';
      const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, warn = W.warnings(d());
      const personal = c.personal ? '<br><span class="form-hint">and 1 of your own per successful roll</span>' : '';
      const lacks = st.char ? W.lacks(d(), st.char) : null;
      return `<p class="wd-price"><strong>${c.points}</strong> ${c.points === 1 ? 'point' : 'points'}${c.per > 1 ? ` for ${c.per}` : ''}<span>${this._dots(c.dots)}</span></p>
        <dl class="wd-facts">
          ${c.arete ? row('Arete', c.arete) : ''}${c.gnosis ? row('Gnosis', c.gnosis) : ''}${c.holds ? row('Holds', `${c.holds} Quintessence`) : ''}${c.paradox ? row('Permanent Paradox', c.paradox) : ''}
        </dl>
        <h5>${this._term('crafting', 'To make it')}</h5>
        <dl class="wd-facts">
          ${row('Spheres', escHtml(W.spheresText(c.spheres)) || '—')}${c.minArete > 1 ? row('Maker’s Arete', `${c.minArete} or more`) : ''}
          ${row(this._term('foundation', 'Foundation'), c.foundation ? `${c.foundation} successes` : 'Set by the Storyteller')}
          ${c.energy ? row(this._term('energy', 'Energy'), `${c.energy.successes} successes, ${c.energy.quintessence} Quintessence${personal}`) : c.tass ? row('Tass', `${c.tass}, all of one kind`) : ''}
          ${row(this._term('investment', 'Investment'), c.investment ? `${c.investment} successes` : 'Twice what its Effect needs')}
          ${row('Difficulty', `${c.difficulty.vulgar} vulgar, ${c.difficulty.coincidental} coincidental`)}
          ${c.willpower ? row('Willpower', `${c.willpower} permanent`) : ''}${c.batchOf ? row('Made at once', 'Up to twice the maker’s Arete') : ''}
        </dl>
        ${warn.length ? `<ul class="wd-warn">${warn.map(w => `<li>${escHtml(w)}</li>`).join('')}</ul>` : ''}
        ${lacks ? `<p class="wd-lacks ${lacks.length ? 'is-short' : 'is-able'}">${lacks.length ? `<strong>${escHtml(st.char.name)}</strong> needs ${lacks.map(l => escHtml(l.text)).join(', ')}.` : `<strong>${escHtml(st.char.name)}</strong> has the Spheres and Arete to make it.`}</p>` : ''}`;
    };

    const render = focus => {
      const t = T(), c = W.compute(d());
      el.innerHTML = `<div class="wd" data-wd-root>
        ${title ? `<h4 class="wd-title">${escHtml(title)}</h4>` : ''}
        <div class="wd-body${t ? '' : ' is-simple'}"><div class="wd-main">
          <div class="wd-grid">
            ${naming ? field(lab('name', 'Name'), `<input class="form-input gmf-f-name" id="${uid}-name" data-wd-top="name" maxlength="80" value="${escHtml(st.name)}">`, '', 'wd-wide') : ''}
            ${field(lab('type', this._term('wonders', 'Kind')), `<select class="form-select" id="${uid}-type" data-wd="type">${opt('', 'No particular kind', d().type)}
              <optgroup label="Mystic">${['talisman', 'artifact', 'charm', 'fetish', 'periapt', 'grimoire', 'primer'].map(k => opt(k, W.TYPES[k].label, d().type)).join('')}</optgroup>
              <optgroup label="Technological">${['device', 'invention', 'gadget', 'matrix', 'principia'].map(k => opt(k, W.TYPES[k].label, d().type)).join('')}</optgroup>
              <optgroup label="Either">${['relic', 'trinket'].map(k => opt(k, W.TYPES[k].label, d().type)).join('')}</optgroup></select>`, t ? `${escHtml(t.hint)} ${this._term(d().type, 'More')}` : 'Only a name, a price and a description.', 'wd-wide')}
          </div>
          ${typeFields()}
          ${naming ? field(lab('desc', 'Description'), `<textarea class="form-input gmf-f-desc" id="${uid}-desc" data-wd-top="description" rows="3" maxlength="1000" placeholder="What it looks like, and its story">${escHtml(st.description)}</textarea>`) : ''}
          ${t ? field(lab('points', 'Set the price yourself'), num('points', 1, W.LIMITS.maxPoints, String(c.price)), 'Leave empty to use the rules.', 'wd-short')
            : field(lab('level', 'Background cost, in points'), `<input class="form-input gwonder-f-level" type="number" inputmode="numeric" id="${uid}-level" data-wd-top="level" min="1" max="${W.LIMITS.maxPoints}" value="${escHtml(String(st.level))}">`, '', 'wd-short')}
        </div>
        ${t ? `<aside class="wd-side" aria-label="What it comes to"><div data-wd-sum aria-live="polite">${summary()}</div>
          <div class="wd-field">${lab('char', 'Could one of your mages make it?')}<select class="form-select" id="${uid}-char" data-wd-char><option value="">Choose a character…</option>${(this._mages || []).map(m => opt(m.id, m.name, st.char?.id)).join('')}</select></div></aside>` : ''}</div>
        <p class="wd-error" role="alert" hidden></p>
        <div class="wd-actions"><button type="button" class="btn-primary btn-sm gmf-save-btn" data-wd-save>${escHtml(saveLabel)}</button>
          <button type="button" class="btn-ghost btn-sm gmf-cancel-btn" data-wd-cancel>Cancel</button></div></div>`;
      if (focus) el.querySelector(focus)?.focus();
    };
    const sums = () => {
      const box = el.querySelector('[data-wd-sum]'), c = W.compute(d());
      if (box) box.innerHTML = summary();
      if (!c) return;
      const set = (k, v) => { const i = el.querySelector(`#${uid}-${k}`); if (i) i.placeholder = v; };
      set('points', c.price); if (T().arete === 'own') set('arete', c.dots);
      const auto = el.querySelector(`#${uid}-dots option[value=""]`); if (auto && /^As its/.test(auto.textContent)) auto.textContent = `As its Effects (${c.suggested})`;
    };
    const problem = msg => { const p = el.querySelector('.wd-error'); if (p) { p.textContent = msg; p.hidden = !msg; } };

    // One set of listeners for this form; mounting again replaces them
    el._wdOff?.abort(); const ctl = new AbortController(); el._wdOff = ctl;
    const on = (ev, fn) => el.addEventListener(ev, fn, { signal: ctl.signal });
    const close = () => { ctl.abort(); el.innerHTML = ''; };
    on('input', e => {
      const x = e.target, k = x.dataset;
      if (k.wdTop) st[k.wdTop] = x.value;
      else if (k.wdList && k.k === 'name') d()[k.wdList][k.i].name = x.value;
      else if (k.wd && x.type === 'number') d()[k.wd] = x.value;
      else return;
      problem(''); sums();
    });
    on('change', async e => {
      const x = e.target, k = x.dataset;
      if (k.wd && x.type !== 'number') {
        d()[k.wd] = x.type === 'checkbox' ? x.checked : x.value;
        render(x.type === 'checkbox' ? `[data-wd="${k.wd}"]` : `#${uid}-${k.wd}`);
      } else if (k.wdList && k.k === 'points') { d()[k.wdList][k.i].points = +x.value; sums(); }
      else if (k.wdSphere) { const sp = d().effects[k.i].spheres; if (+x.value) { sp[k.wdSphere] = +x.value; sums(); } else { delete sp[k.wdSphere]; render(`[data-wd-addsphere][data-i="${k.i}"]`); } }
      else if ('wdAddsphere' in k && x.value) { const s = x.value, row = d().effects[k.i]; (row.spheres = row.spheres || {})[s] = 1; render(`[data-wd-sphere="${s}"][data-i="${k.i}"]`); }
      else if ('wdChar' in k) {
        st.char = null;
        if (x.value) { try { const r = await fetch(`/api/characters/${x.value}`); if (r.ok) st.char = await r.json(); } catch { /* the sums still stand */ } if (!st.char) toast('That character couldn’t be loaded.', 'error'); }
        sums();
      }
    });
    // Enter in a field mustn't send the page's own form around this one
    on('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
    on('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      const k = b.dataset;
      if (k.wdAdd) {
        const a = d()[k.wdAdd]; const most = W.LIMITS[k.wdAdd === 'effects' ? 'effects' : 'traits']; if (a.length >= most) { toast(`That is as many as it can have (${most}).`, 'error'); return; }
        a.push(k.wdAdd === 'effects' ? { name: '', spheres: {} } : { name: '', points: 1 }); render(`[data-wd-list="${k.wdAdd}"][data-i="${a.length - 1}"]`);
      } else if (k.wdDel) { d()[k.wdDel].splice(+k.i, 1); render(`[data-wd-add="${k.wdDel}"]`); }
      else if ('wdCancel' in k) { close(); onCancel?.(); }
      else if ('wdSave' in k) {
        if (naming && !st.name.trim()) { problem('Give it a name first.'); el.querySelector(`#${uid}-name`)?.focus(); return; }
        const design = W.sanitize(d());
        b.disabled = true;
        try { await onSave({ name: st.name.trim(), description: st.description.trim(), level: design ? W.compute(design).points : parseInt(st.level, 10) || 1, design }); ctl.abort(); }
        catch (err) { b.disabled = false; problem(err.message || 'It couldn’t be saved.'); }
      }
    });
    render(naming ? `#${uid}-name` : `#${uid}-type`);
    this._loadMages().then(() => { const s = el.querySelector('[data-wd-char]'); if (s && s.options.length < 2) s.insertAdjacentHTML('beforeend', this._mages.map(m => opt(m.id, m.name, '')).join('')); });
  },

  async _loadMages() {
    try { const r = await fetch('/api/characters'); const list = r.ok ? await r.json() : []; this._mages = (Array.isArray(list) ? list : []).filter(c => (c.character_type || 'awakened') === 'awakened' && !c.is_npc).map(c => ({ id: c.id, name: c.name })); }
    catch { this._mages = this._mages || []; }
  },

  // Post or put, with the server's own words when it refuses
  async save(url, method, payload) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(data?.error || 'The server couldn’t save it.');
    return data;
  },

  // A short line for a list row, and the design in full for its body
  meta(design) {
    const c = WonderRules.compute(design);
    return c ? [c.label, c.arete ? `Arete ${c.arete}` : '', c.gnosis ? `Gnosis ${c.gnosis}` : '', c.holds ? `Holds ${c.holds}` : ''].filter(Boolean).join(' · ') : '';
  },
  detailsHTML(design) {
    const W = WonderRules, c = W.compute(design);
    if (!c) return '';
    const D = c.design, traits = a => a.map(x => `${escHtml(x.name)} (${x.points})`).join(', ');
    const rows = [
      [D.effects.length === 1 ? 'Effect' : 'Effects', D.effects.map(e => `${escHtml(e.name)}${Object.keys(e.spheres).length ? ` <em>${escHtml(W.spheresText(e.spheres))}</em>` : ''}`).join('<br>')],
      ['Features', traits(D.features)], ['Flaws', traits(D.flaws)],
      [this._term('crafting', 'To make it'), [escHtml(W.spheresText(c.spheres)), c.energy ? `${c.energy.quintessence} Quintessence` : c.tass ? `${c.tass} Tass` : '', c.willpower ? `${c.willpower} Willpower` : ''].filter(Boolean).join(' · ')],
    ].filter(r => r[1]);
    return `<dl class="wd-facts wd-details">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  },
};
