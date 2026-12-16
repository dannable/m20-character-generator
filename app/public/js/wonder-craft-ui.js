/* ═══════════════════════════════════════════════════════════════════════════
   WONDERS IN THE MAKING (WONDERS-PLAN-2026-12-15, phase 3)

   One card for each Wonder a character is making: its steps, what to roll,
   the Storyteller's approval. Mounted on the sheet (in the Wonders band), on a
   player's Downtime tab, and on the Storyteller's Players tab. The server
   (server/wonder-crafts.js) says who is looking and whether the work takes
   downtime; js/wonder-craft.js has the rules.
   Globals used at call time: $, escHtml, toast, WonderRules, WonderCraft,
   WonderDesigner, WondersUI, getMergedWonders.
   ═══════════════════════════════════════════════════════════════════════════ */
const WonderCraftUI = {
  // onChange(answer) is told of every change; onLoad(view) of each fresh view
  async mount(el, charId, { onChange = null, onLoad = null, heading = '', addButton = true } = {}) {
    const st = el._wc = { charId, onChange, onLoad, heading, addButton, open: null, last: {}, view: null };
    try { st.view = await this._api('GET', `/api/characters/${charId}/wonder-crafts`); }
    catch (err) { if (el._wc === st) el.innerHTML = `<p class="wcard-hint">${escHtml(err.message)}</p>`; return; }
    if (el._wc !== st) return;   // mounted again meanwhile
    this._render(el); onLoad?.(st.view);
    if (el._wcOn) return; el._wcOn = true;
    el.addEventListener('click', e => this._click(el, e));
    el.addEventListener('submit', e => this._submit(el, e));
    for (const ev of ['input', 'change']) el.addEventListener(ev, e => { const f = e.target.closest('[data-wc-form="work"]'); if (f) { if (e.target.name === 'step') this._restep(el, f); else this._sum(el, f); } });
  },
  // Start a new one; also called by the sheet's own button
  start(el) { if (el?._wc?.view?.can_craft) { el._wc.open = { id: 'new', panel: 'design' }; this._render(el); el.querySelector('.wc-new')?.scrollIntoView({ block: 'nearest' }); } },

  async _api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error(d?.error || 'That didn’t go through.');
    return d;
  },

  /* ── markup ─────────────────────────────────────────────────────────────── */
  _render(el, focus) {
    const st = el._wc, v = st.view, may = v.can_craft && v.role !== 'st';
    const making = st.open?.id === 'new';
    el.classList.add('wc-host');
    el.innerHTML = `${st.heading && (v.crafts.length || may) ? `<div class="wc-title">${st.heading}${may && st.addButton && !making ? '<button type="button" class="btn-ghost btn-sm" data-wc-new>＋ Make a Wonder…</button>' : ''}</div>` : ''}
      ${v.crafts.length ? `<div class="wcards">${v.crafts.map(c => this._cardHTML(c, st)).join('')}</div>` : st.heading && may && !making ? '<p class="wcard-hint">Nothing in the making.</p>' : ''}
      ${making ? '<section class="wc-new" aria-label="Make a Wonder"><div data-wc-designer></div></section>' : ''}`;
    if (making) this._designer(el, el.querySelector('[data-wc-designer]'), null);
    const form = el.querySelector('[data-wc-form="work"]'); if (form) this._sum(el, form);
    const redo = st.open?.panel === 'design' && !making && el.querySelector('.wcard [data-wc-designer]');
    if (redo) this._designer(el, redo, v.crafts.find(c => c.id === st.open.id));
    if (focus) el.querySelector(focus)?.focus({ preventScroll: false });
  },

  _cardHTML(c, st) {
    const C = WonderCraft, W = WonderRules, v = st.view, k = W.compute(c.design), steps = C.steps(c.design), s = c.state, role = v.role;
    const open = st.open?.id === c.id ? st.open.panel : '', at = steps.indexOf(s.step), working = c.status === 'active';
    const badge = { proposed: role === 'owner' ? '' : role === 'st' ? 'Needs your approval' : 'With your Storyteller', returned: 'Sent back', ruined: 'Destroyed' }[c.status] || (c.queued.length ? 'Waiting for the next turn' : '');
    const short = W.lacks(c.design, v.maker);
    const btn = (panel, label, cls = 'btn-ghost') => `<button type="button" class="${cls} btn-sm" data-wc-open="${panel}" aria-expanded="${open === panel}">${label}</button>`;
    const act = (name, label, cls = 'btn-ghost') => `<button type="button" class="${cls} btn-sm" data-wc-act="${name}">${label}</button>`;
    const dt = role === 'player' ? v.downtime : null, queuedLast = c.queued.length && steps.indexOf(c.queued[c.queued.length - 1].step) >= steps.length - 1;
    const acts = [];
    if (c.status === 'proposed' && role !== 'player') acts.push(btn('settings', role === 'st' ? 'Review…' : 'Begin…', 'btn-secondary'));
    if (working && (!short.length || c.override)) {
      if (!dt) acts.push(btn('work', role === 'st' && v.downtime ? `${C.STEPS[s.step]}: roll now…` : `${C.STEPS[s.step]}…`, role === 'st' ? 'btn-ghost' : 'btn-secondary'));
      else if (dt.left) acts.push(btn('work', c.queued.length ? (queuedLast ? 'Spend another action…' : 'Next step…') : 'Work on it…', 'btn-secondary'));
    }
    if (c.status === 'ruined') acts.push(act('restart', 'Start again', 'btn-secondary'));
    if (working && role !== 'player') acts.push(btn('settings', 'Adjust'));
    if ((c.status === 'proposed' || c.status === 'returned') && role !== 'st') acts.push(btn('design', 'Change the design', c.status === 'returned' ? 'btn-secondary' : 'btn-ghost'));
    acts.push(act('abandon', c.status === 'ruined' ? 'Clear away' : 'Give up'));
    const track = steps.map((x, i) => {
      const done = i < at, now = i === at, need = C.target(c.design, s, x), n = done ? need : now ? s.progress : 0, unset = c.status !== 'active' && c.status !== 'ruined' && (x === 'foundation' || (x === 'investment' && s.investment != null));
      return `<li class="wc-step${done ? ' is-done' : now && working ? ' is-now' : ''}"${now && working ? ' aria-current="step"' : ''}>
        <span class="wc-step-name">${done ? '<span aria-hidden="true">✓</span><span class="sr-only">Done: </span>' : `${i + 1}.`} ${WonderDesigner._term(x, C.STEPS[x])}</span>
        <span class="wc-step-num">${unset ? (role === 'player' ? 'Set by the Storyteller' : 'Not set') : done ? `${need} ${need === 1 ? 'success' : 'successes'}` : `<strong>${n}</strong> of ${need}`}</span>
        ${now && working ? `<span class="wtrack-bar" aria-hidden="true"><i style="width:${Math.round(100 * n / need)}%"></i></span>` : ''}</li>`;
    }).join('');
    const needs = [`Spheres: ${W.spheresText(k.spheres) || 'none'}`, k.energy ? `${k.energy.quintessence} Quintessence${s.paid ? ' (in)' : ''}` : k.tass ? `${k.tass} Tass${s.paid ? ' (in)' : ''}` : '', k.willpower ? `${k.willpower} permanent Willpower` : ''].filter(Boolean).join(' · ');
    const queued = c.queued.length ? `<p class="wcard-line">Next turn: ${c.queued.map(q => escHtml(C.STEPS[q.step] || '')).join(', then ')}.${role === 'st' ? ' Resolve it when you advance time.' : ''}</p>` : '';
    return `<section class="wcard wc-card${c.status === 'ruined' ? ' is-broken' : ''}" data-craft="${c.id}" aria-label="${escHtml(c.name)}, in the making">
      <div class="wcard-head"><h4>${escHtml(c.name)}</h4>${badge ? `<span class="wcard-badge${c.status === 'ruined' ? '' : ' is-plain'}">${badge}</span>` : ''}</div>
      <p class="wcard-meta">${WonderDesigner._term(c.design.type, k.label)} · ${k.dots} ${k.dots === 1 ? 'dot' : 'dots'}${k.arete && k.areteFrom === 'own' ? ` · Arete ${k.arete}` : ''} · ${WonderDesigner._term('making-here', 'in the making')}</p>
      ${c.design.effects.length ? `<ul class="wcard-effects">${c.design.effects.map(e => `<li>${escHtml(e.name)}${Object.keys(e.spheres).length ? ` <em>${escHtml(W.spheresText(e.spheres))}</em>` : ''}</li>`).join('')}</ul>` : ''}
      <ol class="wc-steps">${track}</ol>
      <p class="wcard-line">${escHtml(needs)}</p>
      ${short.length ? `<p class="wcard-line${c.override ? '' : ' wc-short'}">${role === 'player' || role === 'owner' ? 'You need' : `${escHtml(v.name)} needs`} ${short.map(x => escHtml(role === 'st' ? x.text : x.text.replace('(has ', '(you have '))).join(', ')}.${c.override ? ' The Storyteller allows it.' : role === 'player' ? ' Your Storyteller can allow it anyway.' : ''}</p>` : ''}
      ${c.st_note ? `<p class="wcard-notes">${role === 'st' ? 'Your note' : 'Storyteller'}: ${escHtml(c.st_note)}</p>` : ''}
      ${queued}
      ${c.description ? `<details class="wcard-text"><summary>Description</summary><p>${escHtml(c.description).replace(/\n/g, '<br>')}</p></details>` : ''}
      <div class="wcard-acts">${acts.join('')}</div>
      ${open === 'work' ? this._workHTML(c, v, st.open.step || s.step) : open === 'settings' ? this._settingsHTML(c, v) : open === 'design' ? '<div data-wc-designer></div>' : open === 'return' ? this._returnHTML() : ''}
      ${WondersUI._resultHTML(st.last[c.id])}</section>`;
  },

  _form(panel, inner, go, extra = '') {
    return `<form class="wcard-form" data-wc-form="${panel}">${inner}<p class="wcard-error" role="alert" hidden></p>
      <div class="wcard-acts"><button type="submit" class="btn-primary btn-sm">${go}</button>${extra}<button type="button" class="btn-ghost btn-sm" data-wc-cancel>Cancel</button></div></form>`;
  },
  _select(name, label, pairs, cur) { return `<label>${label}<select class="form-select" name="${name}">${WondersUI._opts(pairs, cur)}</select></label>`; },

  _settingsHTML(c, v) {
    const C = WonderCraft, s = c.state, st = v.role === 'st', begun = c.status === 'active', k = WonderRules.compute(c.design), sug = C.suggest(c.design);
    const foot = s.step === 'foundation' || !begun, warn = WonderRules.warnings(c.design);
    return this._form('settings', `
      ${begun ? '' : `<p class="wcard-hint">${k.foundation ? `The book asks at least ${k.foundation} successes of a ${k.label}’s foundation.` : `How hard is the object itself to make? A handful of successes for something simple, dozens for something complicated. ${sug.target} suits a Wonder of ${k.dots} ${k.dots === 1 ? 'dot' : 'dots'}.`}</p>`}
      ${st && !begun && warn.length ? `<ul class="wd-warn">${warn.map(w => `<li>${escHtml(w)}</li>`).join('')}</ul>` : ''}
      <div class="wcard-fields">
        ${foot ? WondersUI._num('target', 'Foundation successes', s.foundation.target, k.foundation || 1, 99) + WondersUI._num('difficulty', 'Foundation difficulty', s.foundation.difficulty, 3, 10) : ''}
        ${s.investment != null ? WondersUI._num('investment', 'Investment successes', s.investment, 1, 99) : ''}
        ${begun ? WondersUI._num('progress', `${C.STEPS[s.step]}: successes so far`, s.progress, 0, C.target(c.design, s) - 1) : ''}</div>
      ${s.investment != null ? '<p class="wcard-hint">Investment takes at least twice what its Effect would to cast.</p>' : ''}
      ${st ? `<label class="wcard-check"><input type="checkbox" name="override"${c.override ? ' checked' : ''}> Allow it without the Spheres or Arete it needs</label>
      <label>Note to the player<textarea class="form-input" name="note" rows="2" maxlength="1000">${escHtml(c.st_note)}</textarea></label>` : ''}`,
    begun ? 'Save' : st ? 'Approve' : 'Begin', st && !begun ? '<button type="button" class="btn-secondary btn-sm" data-wc-open="return">Send back…</button>' : '');
  },
  _returnHTML() { return this._form('return', '<label>What should change?<textarea class="form-input" name="note" rows="2" maxlength="1000" placeholder="Two dots is enough for this; try it without the feature."></textarea></label>', 'Send back'); },

  _workHTML(c, v, step) {
    const C = WonderCraft, m = v.maker, k = WonderRules.compute(c.design), s = c.state, steps = C.steps(c.design), dt = v.role === 'player' ? v.downtime : null;
    const last = s.choices?.[step] || {}, paid = s.paid && step === s.step, wp = C.willpowerLeft(m), you = v.role === 'st' ? 'their' : 'your';
    const mod = n => n ? ` (${n > 0 ? '+' : '−'}${Math.abs(n)})` : '', of = o => Object.entries(o).map(([x, [l, n]]) => [x, l + mod(n)]);
    const top = Math.max(0, ...Object.values(k.spheres)), places = Object.entries(C.PLACES).map(([x, [l, n]]) => [x, `${l} (${top + n})`]);
    let body = '';
    if (step === 'foundation') {
      const opt = g => m.traits.filter(t => t.key.startsWith(g)).map(t => [t.key, `${t.label} ${t.value}`]), tr = last.traits || [];
      const abil = opt('abil.');
      body = `<div class="wcard-fields">${this._select('attr', 'Attribute', opt('attr.'), tr.find(t => t.startsWith('attr.')) || 'attr.dexterity')}
        ${this._select('abil', 'Ability', abil.length ? abil : [['', 'No Abilities to roll']], tr.find(t => t.startsWith('abil.')) || (abil.find(a => /craft/i.test(a[0])) || abil[0] || [''])[0])}
        ${this._select('materials', 'Materials', of(C.MATERIALS), last.materials || 'good')}${this._select('time', 'Time taken', of(C.TIME), last.time || 'normal')}</div>
        <label class="wcard-check"><input type="checkbox" name="research"${last.research ? ' checked' : ''}> Extensive research first (−2)</label>`;
    } else {
      if (step === 'energy' && !paid) {
        const cost = k.energy.quintessence, was = last.from || {}, any = Object.keys(was).length, row = (key, label, max, hint = '') => `<label class="wc-src"><span>${label}${hint ? ` <small>${hint}</small>` : ''}</span><input class="form-input" type="number" inputmode="numeric" name="from:${escHtml(key)}" min="0" max="${max}" value="${any ? was[key] || 0 : key === 'tass' ? cost : 0}"></label>`;
        body = `<fieldset class="wc-sources"><legend>Where do the ${cost} points of Quintessence come from?</legend>
          ${row('own', v.role === 'st' ? 'Their own' : 'Your own', Math.min(cost, m.quintessence), `${v.role === 'st' ? 'they have' : 'you have'} ${m.quintessence}`)}${m.vessels.map(x => row(x.key, escHtml(x.name), Math.min(cost, x.q), `holds ${x.q}`)).join('')}
          ${Object.entries(C.SOURCES).map(([key, [label]]) => row(key, label, cost, `Prime ${C.primeFor(c.design, key)}`)).join('')}
          <p class="wcard-hint">Tass isn’t tracked on the sheet. Take what you use off your own list.</p></fieldset>`;
      }
      body += `<div class="wcard-fields">${this._select('place', 'The work is', places, last.place || 'vulgar')}
        ${step === 'investment' ? this._select('resonance', 'Resonance', of(C.RESONANCE), last.resonance || 'neutral') + this._select('purify', 'Purification', C.PURIFY.map((l, i) => [i, l + mod(-i)]), last.purify || 0) : ''}</div>
        ${step === 'investment' ? `<p class="wcard-hint">Purifying takes one Prime 2 Effect for each level.${k.personal ? ` Each successful roll takes 1 of ${you} own Quintessence (${m.quintessence} left).` : ''} If a roll fails, ${k.energy ? 'the Quintessence is lost' : k.tass ? 'the Tass is lost' : 'the step starts over'}. A botch destroys the object.</p>` : ''}
        ${step === 'investment' && k.tass && !paid ? `<label class="wcard-check"><input type="checkbox" name="mixed"> The ${k.tass} Tass is of different kinds, which gives it a flaw</label>` : ''}`;
    }
    const sitting = dt && step !== 'foundation';
    const will = !wp ? '' : sitting ? WondersUI._num('willpower', `Willpower to spend, 1 a roll (${wp} left)`, Math.min(wp, last.willpower || 0), 0, wp)
      : `<label class="wcard-check"><input type="checkbox" name="willpower" value="1"> Spend 1 Willpower for a sure success (${wp} left)</label>`;
    const later = dt ? steps.slice(steps.indexOf(s.step)) : [];
    return this._form('work', `${later.length > 1 ? `<div class="wcard-fields">${this._select('step', 'Step', later.map((x, i) => [x, C.STEPS[x] + (i ? ', if it has come to that' : '')]), step)}</div>` : `<input type="hidden" name="step" value="${step}">`}
      ${body}${sitting ? `<div class="wcard-fields">${will}</div><p class="wcard-hint">A roll with Willpower can’t fail or botch.</p>` : will}
      ${dt ? '<label>Tell the Storyteller what you do<textarea class="form-input" name="note" rows="2" maxlength="2000"></textarea></label>' : ''}
      <p class="wc-sum" data-wc-sum aria-live="polite"></p>`, dt ? 'Spend a downtime action' : 'Roll');
  },
  _read(form) {
    const f = new FormData(form), v = Object.fromEntries(f), from = {};
    for (const [k, n] of f) if (k.startsWith('from:') && Number(n) > 0) from[k.slice(5)] = Number(n);
    return { step: v.step, traits: [v.attr, v.abil].filter(Boolean), materials: v.materials, time: v.time, research: !!v.research, place: v.place, resonance: v.resonance, purify: v.purify, mixed: !!v.mixed, from, willpower: v.willpower || 0, note: v.note };
  },
  // What will be rolled, kept up to date with the choices
  _sum(el, form) {
    const C = WonderCraft, v = el._wc.view, c = v.crafts.find(x => x.id === el._wc.open?.id), box = form.querySelector('[data-wc-sum]'); if (!c || !box) return;
    const raw = this._read(form), ch = C.choices(raw.step, raw), D = C.difficulty(c.design, c.state, ch), P = C.pool(v.maker, ch), k = WonderRules.compute(c.design), says = [];
    says.push(`<strong>${P.dice} ${P.dice === 1 ? 'die' : 'dice'} at difficulty ${D.total}</strong> <span>(${escHtml(D.parts.join('; '))}).</span>`);
    if (v.role === 'player' && v.downtime) says.push(ch.step === 'foundation' ? 'One action is one roll.' : 'One action goes on, an hour a roll, until the step is done or a roll fails.');
    if (ch.step === 'energy' && !(c.state.paid && c.state.step === 'energy')) { const n = Object.values(ch.from).reduce((a, b) => a + b, 0); if (n !== k.energy.quintessence) says.push(`<em>${n} of ${k.energy.quintessence} Quintessence so far.</em>`); }
    if (ch.step === 'foundation') {
      const a = v.maker.traits.find(t => t.key === ch.traits.find(x => x.startsWith('abil.')));
      if (a && a.value < k.dots) says.push(`<em>The book suggests at least ${k.dots} in ${escHtml(a.label)} for this, and better 3 or more.</em>`);
    }
    box.innerHTML = says.join(' ');
  },
  _restep(el, form) { el._wc.open.step = form.querySelector('[name="step"]').value; this._render(el, '[data-wc-form="work"] [name="step"]'); },

  // The designer, in place, for a new one or to change one. A design made
  // before can be the start of it.
  async _designer(el, host, craft) {
    const st = el._wc, close = () => { st.open = null; this._render(el); (craft ? el.querySelector(`[data-craft="${craft.id}"] [data-wc-open="design"]`) : el.querySelector('[data-wc-new]') || document.getElementById('sheet-wonder-make'))?.focus(); };
    const ask = st.view.role === 'player' ? 'Send to your Storyteller' : 'Continue';
    const show = item => WonderDesigner.mount(host.querySelector('[data-wc-form-host]'), { item, title: craft ? `Change ${craft.name}` : 'Make a Wonder', saveLabel: ask, onCancel: close, onSave: async p => {
      if (!p.design) throw new Error('Choose what kind of Wonder it is.');
      const base = `/api/characters/${st.charId}/wonder-crafts`, d = await this._api(craft ? 'PUT' : 'POST', craft ? `${base}/${craft.id}` : base, p);
      st.open = d.role === 'player' ? null : { id: d.id, panel: 'settings' };
      this._took(el, d, d.role === 'player' ? 'Sent to your Storyteller.' : '', `[data-craft="${d.id}"] :is(form input, [data-wc-open])`);
    } });
    host.innerHTML = '<div data-wc-from></div><div data-wc-form-host></div>';
    show(craft || { name: '', description: '', level: 1, design: { type: 'talisman' } });
    if (craft) return;
    try { await Promise.all([_loadUserCustomWonders(), _loadChronicleCustom()]); } catch { /* start from nothing */ }
    const mine = getMergedWonders().filter(w => w._custom && w.design), slot = host.querySelector('[data-wc-from]');
    if (!mine.length || !slot || !host.isConnected) return;
    slot.innerHTML = `<label class="wc-from">Start from a design you have<select class="form-select"><option value="">A new design</option>${mine.map((w, i) => `<option value="${i}">${escHtml(w.name)}</option>`).join('')}</select></label>`;
    slot.querySelector('select').addEventListener('change', e => { const w = mine[e.target.value]; show(w ? { name: w.name, description: w.description, design: w.design } : { name: '', description: '', level: 1, design: { type: 'talisman' } }); });
  },

  /* ── behaviour ──────────────────────────────────────────────────────────── */
  _took(el, d, msg, focus) {
    const st = el._wc; st.view = d;
    this._render(el, focus); if (msg) toast(msg);
    st.onChange?.(d);
  },
  async _click(el, e) {
    const b = e.target.closest('button'), st = el._wc; if (!b || !el.contains(b)) return;
    if ('wcNew' in b.dataset) { this.start(el); return; }
    const card = b.closest('[data-craft]'), id = card && +card.dataset.craft, c = st.view.crafts.find(x => x.id === id), at = `[data-craft="${id}"]`;
    if (!c) return;
    const k = b.dataset;
    if (k.wcOpen) {
      const shut = st.open?.id === id && st.open.panel === k.wcOpen;
      st.open = shut ? null : { id, panel: k.wcOpen, step: k.wcOpen === 'work' ? this._nextStep(c) : null }; if (!shut) delete st.last[id];
      this._render(el, shut ? `${at} [data-wc-open="${k.wcOpen}"]` : `${at} form :is(select, input:not([type="hidden"]), textarea)`);
    } else if ('wcCancel' in k) { const p = st.open?.panel; st.open = null; this._render(el, `${at} [data-wc-open="${p === 'return' ? 'settings' : p}"]`); }
    else if (k.wcAct) {
      const spent = c.state.step !== 'foundation' || c.state.progress;
      if (k.wcAct === 'abandon' && c.status !== 'ruined' && !confirm(`Give up on “${c.name}”?${spent ? ' The work so far and what went into it are lost.' : ''}`)) return;
      try {
        const base = `/api/characters/${st.charId}/wonder-crafts/${id}`, d = k.wcAct === 'abandon' ? await this._api('DELETE', base) : await this._api('POST', `${base}/restart`);
        st.open = null; delete st.last[id]; this._took(el, d, k.wcAct === 'abandon' ? '' : 'The foundation starts over.', k.wcAct === 'abandon' ? '[data-wc-new]' : `${at} [data-wc-open]`);
      } catch (err) { toast(err.message, 'error'); }
    }
  },
  // With an action already queued, the form opens on the step after it
  _nextStep(c) {
    const steps = WonderCraft.steps(c.design), last = c.queued.length ? steps.indexOf(c.queued[c.queued.length - 1].step) : -1;
    return last < 0 ? c.state.step : steps[Math.min(steps.length - 1, last + 1)];
  },
  async _submit(el, e) {
    const form = e.target.closest('[data-wc-form]'); if (!form) return;
    e.preventDefault();
    const st = el._wc, id = +form.closest('[data-craft]').dataset.craft, c = st.view.crafts.find(x => x.id === id), panel = form.dataset.wcForm, go = form.querySelector('[type="submit"]'), base = `/api/characters/${st.charId}/wonder-crafts/${id}`;
    const at = `[data-craft="${id}"]`;
    go.disabled = true;
    try {
      const body = panel === 'work' ? this._read(form) : Object.fromEntries(new FormData(form));
      const d = await this._api('POST', `${base}/${panel}`, body), still = d.crafts.find(x => x.id === id);
      if (d.result) st.last[id] = d;
      // Stay on the form while a step goes on roll after roll
      const on = panel === 'work' && d.result && still && still.status === 'active' && still.state.step === c.state.step;
      st.open = on ? { id, panel: 'work' } : null;
      const msg = d.queued ? 'Downtime action submitted.' : d.outcome === 'complete' ? `“${c.name}”: ${d.says.join(' ')}` : panel === 'return' ? 'Sent back.' : panel === 'settings' && d.role === 'st' && c.status !== 'active' ? 'Approved.' : '';
      this._took(el, d, msg, on ? `${at} [type="submit"]` : `${at} [data-wc-open]`);
    } catch (err) { const p = form.querySelector('.wcard-error'); p.textContent = err.message; p.hidden = false; go.disabled = false; }
  },
};
