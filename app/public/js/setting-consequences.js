// Living setting, phase 4: consequences. Extends SettingUI with the drawn
// consequences in the turn review and the Tables tab (defaults on and off,
// chronicle entries with structured effects, how often tables are drawn).
// The tables and effect rules are SettingTables (setting-tables.js), shared
// with the server's turn simulation.
Object.assign(SettingUI, {
  _tableFilter: { table: '', line: '' },
  _openTables: new Set(),   // table groups the Storyteller has expanded

  _activeEntries() { return SettingTables.active(this._d.tables.custom, this._d.tables.options); },
  _entryById(id) { return this._activeEntries().find(e => e.id === id) || SettingTables.DEFAULTS.find(e => e.id === id) || null; },
  _lineName(l) { return l === 'any' ? 'Any line' : this._lineLabel(l); },

  // ── In the turn review ────────────────────────────────────────────────────
  _changeText(x) {
    if (x.kind === 'cast') {
      const name = this._d.cast.find(k => k.id === +x.id)?.name || 'Cast member';
      return x.field === 'faction_id' ? `${name}: ${x.label}` : `${name}: ${x.from} → ${x.to}`;
    }
    if (x.kind === 'relation') return `Relation, ${x.label}: ${SettingData.RELATION[x.from] || x.from} → ${SettingData.RELATION[x.to] || x.to}`;
    if (x.kind === 'spawn') return `New goal for ${x.label}`;
    if (x.kind === 'place' || x.kind === 'tie') return x.label;
    if (x.kind === 'event') return `On the calendar: ${x.label}`;
    if (x.kind === 'rumour') return `Rumour: ${x.label}`;
    if (x.kind === 'reveal') return x.label || null;
    if (x.field === 'pc_standing') return `${this._faction(x.id)?.name || 'Faction'} standing with the players: ${SettingData.STANDING[x.from] || x.from} → ${SettingData.STANDING[x.to] || x.to}`;
    return this._effectText(x);
  },
  _consequenceHTML(e, c, ro) {
    const T = SettingTables.TABLES[c.table];
    const k = escHtml(e.key), s = escHtml(c.slot);
    const who = c.faction_id !== e.faction_id ? ` for ${escHtml(c.faction_name)}` : '';
    const lvl = c.level ? ` ${c.level}` : '';
    if (c.none) {
      return `<div class="setting-consequence none" data-slot="${s}">
        <span class="setting-badge">${escHtml(T.label)}${lvl}</span> <span class="setting-hint" style="display:inline">${escHtml(c.reason || 'Nothing drawn')}.</span>
        ${!ro && c.table === 'complication' ? `<button class="btn-ghost btn-sm" data-k="${k}" data-slot="${s}" data-act="draw-force">Draw one anyway</button>` : ''}
      </div>`;
    }
    const src = c.custom ? 'Written by the Storyteller' : c.picked ? 'Chosen by the Storyteller' : 'Drawn';
    return `<div class="setting-consequence table-${escHtml(c.table)}${c.off ? ' off' : ''}" data-slot="${s}">
      <div class="setting-consequence-head"><span class="setting-badge badge-${escHtml(c.table)}">${escHtml(T.label)}${lvl}</span>${who}
        <span class="setting-hint" style="display:inline">${src}${c.off ? ' · ignored' : ''}</span></div>
      <p class="setting-consequence-text">${escHtml(c.text)}</p>
      ${c.hook ? `<p class="setting-consequence-hook"><b>${c.table === 'triumph' ? 'When completed' : 'If it fails'}:</b> ${escHtml(c.hook)}</p>` : ''}
      ${c.effects.length ? `<ul class="setting-consequence-effects">${c.effects.map(x => `<li class="${x.skipped ? 'skipped' : ''}">${escHtml(x.desc)}${
        x.skipped ? ` <span class="setting-hint" style="display:inline">(${escHtml(x.skipped)})</span>`
        : x.changes.length ? ` <span class="setting-hint" style="display:inline">— ${escHtml(x.changes.map(ch => this._changeText(ch)).filter(Boolean).join('; '))}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${ro ? '' : `<div class="setting-consequence-controls">
        <button class="btn-ghost btn-sm" data-k="${k}" data-slot="${s}" data-act="draw-redraw">Draw again</button>
        <button class="btn-ghost btn-sm" data-k="${k}" data-slot="${s}" data-act="draw-choose" data-table="${escHtml(c.table)}" data-level="${c.level}" data-fid="${c.faction_id}">Choose…</button>
        <button class="btn-ghost btn-sm" data-k="${k}" data-slot="${s}" data-act="draw-write" data-text="${escHtml(c.custom ? c.text : '')}">Write your own</button>
        ${c.cast_options?.length > 1 ? `<label class="setting-check">Who: <select class="form-input setting-num" data-k="${k}" data-slot="${s}" data-act="draw-cast">
          ${c.cast_options.map(o => `<option value="${o.id}"${o.id === c.cast_id ? ' selected' : ''}>${escHtml(o.name)}</option>`).join('')}</select></label>` : ''}
        <label class="setting-check"><input type="checkbox" data-k="${k}" data-slot="${s}" data-act="draw-off"${c.off ? ' checked' : ''}> Ignore</label>
        ${c.table === 'complication' && c.chance !== 'always' && !c.custom && !c.picked ? `<button class="btn-ghost btn-sm" data-k="${k}" data-slot="${s}" data-act="draw-unforce">Leave it to chance</button>` : ''}
      </div>`}
    </div>`;
  },
  _wireDraws(patch) {
    const draw = (el, d) => patch({ key: el.dataset.k, draw: { slot: el.dataset.slot, ...d } });
    $$('[data-act^="draw-"]').forEach(el => {
      const act = el.dataset.act;
      if (act === 'draw-force') el.addEventListener('click', () => draw(el, { force: true }));
      if (act === 'draw-unforce') el.addEventListener('click', () => draw(el, { force: false, redraw: true }));
      if (act === 'draw-redraw') el.addEventListener('click', () => draw(el, { redraw: true }));
      if (act === 'draw-off') el.addEventListener('change', () => draw(el, { off: el.checked }));
      if (act === 'draw-cast') el.addEventListener('change', () => draw(el, { cast: +el.value }));
      if (act === 'draw-write') el.addEventListener('click', () => {
        this._modal('Write your own consequence', `<label class="setting-block">What happens
          <textarea class="form-input" id="cq-text" rows="4" maxlength="2000">${escHtml(el.dataset.text || '')}</textarea></label>
          <p class="setting-hint">Your own text replaces the drawn entry and its effects. Make any changes yourself in the faction, cast or goal editors.</p>`,
        async () => { const v = $('#cq-text').value.trim(); if (!v) { toast('Write something first.', 'error'); return; } App.closeModal(); await draw(el, { custom: v }); },
        'Use this', 'btn-primary');
      });
      if (act === 'draw-choose') el.addEventListener('click', () => {
        const f = this._faction(+el.dataset.fid);
        const level = +el.dataset.level || 0;
        const list = this._activeEntries().filter(x => x.table === el.dataset.table && (x.line === 'any' || x.line === f?.line) && (!level || x.level === level));
        this._modal(`Choose a ${SettingTables.TABLES[el.dataset.table].label.toLowerCase()} entry`, `<div class="setting-choose-list">
          ${list.map(x => `<button class="setting-choose-item" data-eid="${escHtml(x.id)}">${this._entrySummaryHTML(x)}</button>`).join('') || '<p class="setting-hint">No entries in play.</p>'}</div>`,
        () => App.closeModal(), 'Cancel', 'btn-ghost', '720px');
        $$('.setting-choose-item').forEach(b => b.addEventListener('click', async () => { App.closeModal(); await draw(el, { pick: b.dataset.eid }); }));
      });
    });
  },
  _summaryExtraHTML(s) {
    const li = [];
    for (const k of s.cast || []) {
      const moved = k.faction_id !== k.faction_from;
      li.push(`<li><strong>${escHtml(k.name)}</strong>: ${moved ? `defects to ${escHtml(this._faction(k.faction_id)?.name || 'another faction')}` : `${escHtml(k.status_from)} → ${escHtml(k.status)}`}</li>`);
    }
    for (const r of s.relations || []) {
      li.push(`<li><strong>${escHtml(this._faction(r.faction_a)?.name || '?')} and ${escHtml(this._faction(r.faction_b)?.name || '?')}</strong>: ${escHtml(SettingData.RELATION[r.from])} → ${escHtml(SettingData.RELATION[r.to])}</li>`);
    }
    for (const g of s.spawned || []) li.push(`<li>New goal for <strong>${escHtml(this._faction(g.faction_id)?.name || '?')}</strong>: ${escHtml(g.title)}</li>`);
    // Phase 6: places
    for (const pl of s.places || []) {
      const who = id => id ? escHtml(this._faction(id)?.name || '?') : 'nobody';
      if (pl.controller_id !== pl.controller_from) li.push(`<li><strong>${escHtml(pl.name)}</strong>: now held by ${who(pl.controller_id)} (was ${who(pl.controller_from)})</li>`);
      const added = (pl.contested || []).filter(id => !(pl.contested_from || []).includes(id));
      if (added.length) li.push(`<li><strong>${escHtml(pl.name)}</strong>: contested by ${added.map(who).join(', ')}</li>`);
    }
    for (const ev of s.events || []) li.push(`<li>On the calendar, ${escHtml(this._shortDate(ev.date))}: ${escHtml(ev.title)}</li>`);
    // Phase 5: the players
    for (const p of s.projects || []) li.push(`<li><strong>${escHtml(p.character_name)}</strong>’s ${escHtml(p.title)}: ${p.from} → ${p.to} of ${p.target}${p.status !== p.status_from ? ` (${escHtml(p.status)})` : ''}</li>`);
    for (const c of s.crafts || []) li.push(`<li><strong>${escHtml(c.character_name)}</strong>’s ${escHtml(c.name)}: ${c.status === 'complete' ? 'finished, and on their sheet' : c.status === 'ruined' ? 'destroyed' : `${escHtml(c.from)} → ${escHtml(c.to)}`}</li>`);
    for (const t of s.ties || []) li.push(`<li><strong>${escHtml(t.character_name)}</strong>’s ${escHtml(SettingDowntime.TIE_BACKGROUNDS[t.background] || t.background)}: ${t.threatened ? 'in danger' : 'safe again'}</li>`);
    for (const r of s.reveals || []) li.push(`<li><strong>${escHtml(r.character_id ? this._pcName(r.character_id) : 'Everyone')}</strong> learns: ${escHtml(r.kind === 'goal' || r.entity_kind === 'goal' ? (this._goal(r.entity_id)?.title || 'a goal') : (this._faction(r.entity_id)?.name || 'a faction'))}${r.stage > 1 ? ` (${escHtml(SettingDowntime.STAGE_LABELS[r.stage])})` : ''}</li>`);
    for (const r of s.rumours || []) li.push(`<li>Rumour: ${escHtml(r)}</li>`);
    return li.join('');
  },

  // ── Tables tab ────────────────────────────────────────────────────────────
  _entrySummaryHTML(x) {
    const T = SettingTables;
    return `<span class="setting-entry-line">${x.line === 'any' ? '<span class="setting-kind">Any</span>' : this._glyph(x.line)}
        ${x.level ? `<span class="setting-badge">Exposure ${x.level}</span>` : ''}
        ${x.methods?.length ? x.methods.map(m => `<span class="setting-kind">${escHtml(SettingData.METHODS[m]?.label || m)}</span>`).join('') : ''}
        <span class="setting-weight" title="Weight: how often it comes up">${'●'.repeat(x.weight)}${'○'.repeat(5 - x.weight)}</span>
        ${x.custom ? '<span class="setting-badge">Yours</span>' : ''}</span>
      <span class="setting-entry-text">${escHtml(x.text)}</span>
      ${x.effects.length ? `<span class="setting-entry-effects">${x.effects.map(e => `<span class="setting-effect-chip">${escHtml(T.describeEffect(e))}</span>`).join('')}</span>` : ''}`;
  },
  _tablesHTML() {
    const T = SettingTables, o = this._d.tables.options, ro = this._ro();
    const off = new Set(o.disabled);
    const all = [...T.DEFAULTS, ...this._d.tables.custom.map(c => ({ ...c, id: `c:${c.id}`, cid: c.id, custom: true }))];
    const fl = this._tableFilter;
    const shown = all.filter(x => (!fl.table || x.table === fl.table) && (!fl.line || x.line === fl.line));
    const nOff = o.disabled.length;
    return `<div class="setting-tables">
      <p>When a roll botches, fails, succeeds wildly or finishes a goal, the turn draws a <strong>${this._rule('consequences', 'consequence')}</strong> from these tables.
        Crossing Exposure 4, 7 or 10, or Stability falling to 0, draws one too. Each entry is a story prompt plus effects the turn applies
        unless you ignore them. In review you can draw again, choose another entry or write your own.</p>
      <div class="setting-tables-options">
        <label>Complications on a failed roll
          <select class="form-input" id="tb-compl"${ro ? ' disabled' : ''}>
            ${[['always', 'Always'], ['third', '1 in 3'], ['never', 'Never']].map(([v, l]) => `<option value="${v}"${o.complications === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select></label>
        <label class="setting-check"><input type="checkbox" id="tb-wind"${o.windfalls ? ' checked' : ''}${ro ? ' disabled' : ''}> Windfalls on 5+ successes</label>
        ${nOff ? `<span class="setting-hint" style="display:inline">${nOff} default entr${nOff === 1 ? 'y' : 'ies'} switched off</span>` : ''}
      </div>
      <div class="setting-toolbar">
        <select class="form-input" id="tb-f-table" aria-label="Table"><option value="">All tables</option>
          ${T.TABLE_ORDER.map(t => `<option value="${t}"${fl.table === t ? ' selected' : ''}>${escHtml(T.TABLES[t].label)}</option>`).join('')}</select>
        <select class="form-input" id="tb-f-line" aria-label="Game line"><option value="">All lines</option>
          ${T.LINES.map(l => `<option value="${l}"${fl.line === l ? ' selected' : ''}>${escHtml(this._lineName(l))}</option>`).join('')}</select>
        ${ro ? '' : '<button class="btn-primary btn-sm" id="tb-new">+ Entry</button>'}
      </div>
      ${T.TABLE_ORDER.filter(t => !fl.table || fl.table === t).map(t => {
        const rows = shown.filter(x => x.table === t);
        const open = fl.table === t || this._openTables.has(t);
        const nOn = rows.filter(x => x.custom || !off.has(x.id)).length;
        return `<details class="setting-table-group" data-table="${t}"${open ? ' open' : ''}>
          <summary><h3>${escHtml(T.TABLES[t].label)} <span class="setting-kind">${nOn} in play${rows.length !== nOn ? ` of ${rows.length}` : ''}</span></h3>
            <small class="setting-hint">${escHtml(T.TABLES[t].when)}</small></summary>
          ${rows.length ? rows.map(x => `<div class="setting-table-entry${!x.custom && off.has(x.id) ? ' disabled' : ''}" data-eid="${escHtml(x.id)}">
            <div class="setting-table-entry-body">${this._entrySummaryHTML(x)}</div>
            ${ro ? '' : x.custom ? `<div class="setting-table-entry-actions"><button class="btn-ghost btn-sm" data-edit-entry="${x.cid}">Edit</button></div>`
              : `<label class="setting-check setting-table-entry-actions"><input type="checkbox" data-default="${escHtml(x.id)}"${off.has(x.id) ? '' : ' checked'}> In play</label>`}
          </div>`).join('') : '<p class="setting-hint">No entries match.</p>'}
        </details>`;
      }).join('')}
      <h3>Effects</h3>
      <dl class="setting-effects-doc">${T.EFFECT_ORDER.map(k => `<dt>${escHtml(T.EFFECTS[k].label)}</dt><dd>${escHtml(T.EFFECTS[k].doc)}</dd>`).join('')}
        <dt>Rival</dt><dd>The goal’s target faction or, failing that, the faction on the worst terms (below Neutral) with the one drawing. Rival effects are skipped if there is none.</dd>
        <dt>Text</dt><dd>{self}, {rival}, {member} and {goal} are filled in when drawn.</dd></dl>
    </div>`;
  },
  _wireTables() {
    const saveOpt = async body => {
      try { this._d.tables.options = await this._api('PUT', `${this._base()}/tables/options`, body); this._render(); }
      catch (err) { toast(err.message, 'error'); }
    };
    $('#tb-compl')?.addEventListener('change', e => saveOpt({ complications: e.target.value }));
    $('#tb-wind')?.addEventListener('change', e => saveOpt({ windfalls: e.target.checked }));
    $$('[data-default]').forEach(el => el.addEventListener('change', () => saveOpt({ default_id: el.dataset.default, enabled: el.checked })));
    $('#tb-f-table')?.addEventListener('change', e => { this._tableFilter.table = e.target.value; this._render(); });
    $('#tb-f-line')?.addEventListener('change', e => { this._tableFilter.line = e.target.value; this._render(); });
    $('#tb-new')?.addEventListener('click', () => this._editEntry(null));
    $$('details.setting-table-group').forEach(d => d.addEventListener('toggle', () => {
      if (d.open) this._openTables.add(d.dataset.table); else this._openTables.delete(d.dataset.table);
    }));
    $$('[data-edit-entry]').forEach(b => b.addEventListener('click', () => this._editEntry(+b.dataset.editEntry)));
  },

  _effectRowHTML(e = {}) {
    const T = SettingTables, type = e.type || 'stability', m = T.EFFECTS[type];
    const assets = [['rolled', 'Asset rolled'], ...SettingData.ASSET_ORDER.map(a => [a, SettingData.ASSETS[a].label])];
    return `<div class="setting-effect-row">
      <select class="form-input" data-f="type" aria-label="Effect">${T.EFFECT_ORDER.map(k => `<option value="${k}"${k === type ? ' selected' : ''}>${escHtml(T.EFFECTS[k].label)}</option>`).join('')}</select>
      ${m.who ? `<select class="form-input" data-f="who" aria-label="Who">${Object.entries(T.WHO).map(([k, l]) => `<option value="${k}"${(e.who || 'self') === k ? ' selected' : ''}>${escHtml(l)}</option>`).join('')}</select>` : ''}
      ${type === 'asset' || type === 'spawn_goal' ? `<select class="form-input" data-f="asset" aria-label="Asset">${assets.filter(([k]) => type === 'asset' || k !== 'rolled').map(([k, l]) => `<option value="${k}"${(e.asset || (type === 'asset' ? 'rolled' : 'intel')) === k ? ' selected' : ''}>${escHtml(l)}</option>`).join('')}</select>` : ''}
      ${m.method ? `<select class="form-input" data-f="method" aria-label="Method">${SettingData.METHOD_ORDER.map(k => `<option value="${k}"${(e.method || 'intrigue') === k ? ' selected' : ''}>${escHtml(SettingData.METHODS[k].label)}</option>`).join('')}</select>` : ''}
      ${m.n ? `<input type="number" class="form-input setting-num" data-f="n" min="-5" max="5" value="${e.n ?? -1}" aria-label="Amount">` : ''}
      ${m.status ? `<select class="form-input" data-f="pick" aria-label="Which NPC"><option value="member"${e.pick !== 'leverage' ? ' selected' : ''}>A member</option><option value="leverage"${e.pick === 'leverage' ? ' selected' : ''}>A leverage NPC</option></select>
        <select class="form-input" data-f="status" aria-label="Becomes">${T.CAST_STATUSES.map(k => `<option value="${k}"${(e.status || 'compromised') === k ? ' selected' : ''}>${k}</option>`).join('')}</select>` : ''}
      ${m.place ? `<select class="form-input" data-f="action" aria-label="What happens">${Object.entries({ lose: 'Loses a place', gain: 'Takes a place', contest: 'Has a place contested' }).map(([k, l]) => `<option value="${k}"${(e.action || 'lose') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}
      ${m.days ? `<input type="number" class="form-input setting-num" data-f="days" min="0" max="365" value="${e.days ?? 7}" aria-label="Days later">` : ''}
      ${m.title ? `<input type="text" class="form-input" data-f="title" maxlength="160" value="${escHtml(e.title || '')}" placeholder="Title (may use {self}, {rival})" aria-label="Title">` : ''}
      <button class="btn-ghost btn-sm" data-f="remove" aria-label="Remove effect">✕</button>
    </div>`;
  },
  _readEffectRow(row) {
    const e = {};
    $$('[data-f]', row).forEach(el => { if (el.dataset.f !== 'remove') e[el.dataset.f] = el.type === 'number' ? +el.value : el.value; });
    return e;
  },
  _wireEffectRows() {
    const box = $('#te-effects');
    const wire = row => {
      $('[data-f="type"]', row).addEventListener('change', e => {
        const tmp = document.createElement('div');
        tmp.innerHTML = this._effectRowHTML({ ...this._readEffectRow(row), type: e.target.value });
        const next = tmp.firstElementChild;
        row.replaceWith(next); wire(next);
      });
      $('[data-f="remove"]', row).addEventListener('click', () => row.remove());
      row.dataset.wired = '1';
    };
    [...box.children].forEach(wire);
    $('#te-add-effect').addEventListener('click', () => {
      if (box.children.length >= SettingTables.MAX_EFFECTS) { toast(`At most ${SettingTables.MAX_EFFECTS} effects.`, 'error'); return; }
      box.insertAdjacentHTML('beforeend', this._effectRowHTML());
      wire(box.lastElementChild);
    });
  },
  _editEntry(id) {
    const T = SettingTables, ro = this._ro();
    const x = id ? this._d.tables.custom.find(c => c.id === id) : { table: this._tableFilter.table || 'botch', line: this._tableFilter.line || 'any', text: '', weight: 2, methods: [], level: 4, effects: [] };
    if (!x) return;
    this._modal(id ? 'Edit entry' : 'New table entry', `<div class="setting-form">
      <div class="setting-form-grid">
        <label>Table<select class="form-input" id="te-table">${T.TABLE_ORDER.map(t => `<option value="${t}"${x.table === t ? ' selected' : ''}>${escHtml(T.TABLES[t].label)}</option>`).join('')}</select></label>
        <label>Game line<select class="form-input" id="te-line">${T.LINES.map(l => `<option value="${l}"${x.line === l ? ' selected' : ''}>${escHtml(this._lineName(l))}</option>`).join('')}</select></label>
        <label id="te-level-wrap"${x.table === 'exposure' ? '' : ' style="display:none"'}>Exposure level<select class="form-input" id="te-level">${T.LEVELS.map(l => `<option value="${l}"${(x.level || 4) === l ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Weight (1–5)<input type="number" class="form-input" id="te-weight" min="1" max="5" value="${x.weight}"></label>
      </div>
      <label class="setting-block">What happens <small class="setting-hint">{self}, {rival}, {member} and {goal} are filled in.</small>
        <textarea class="form-input" id="te-text" rows="3" maxlength="2000">${escHtml(x.text)}</textarea></label>
      <div class="setting-block"><span>Only for these Methods <small class="setting-hint">(none ticked: any Method)</small></span>
        <div class="setting-allies">${SettingData.METHOD_ORDER.map(m => `<label class="setting-check"><input type="checkbox" class="te-method" value="${m}"${x.methods.includes(m) ? ' checked' : ''}> ${escHtml(SettingData.METHODS[m].label)}</label>`).join('')}</div></div>
      <div class="setting-block"><span>Effects</span>
        <div id="te-effects">${x.effects.map(e => this._effectRowHTML(e)).join('')}</div>
        <button class="btn-ghost btn-sm" id="te-add-effect">+ Effect</button></div>
      ${id && !ro ? '<div class="setting-modal-extra"><button class="btn-danger btn-sm" id="te-delete">Delete entry</button></div>' : ''}
    </div>`, async () => {
      const body = {
        table: $('#te-table').value, line: $('#te-line').value, level: +$('#te-level').value, weight: +$('#te-weight').value,
        text: $('#te-text').value, methods: $$('.te-method').filter(c => c.checked).map(c => c.value),
        effects: [...$('#te-effects').children].map(r => this._readEffectRow(r)),
      };
      try {
        if (id) await this._api('PUT', `${this._base()}/tables/entries/${id}`, body);
        else await this._api('POST', `${this._base()}/tables/entries`, body);
        App.closeModal(); await this._reload(); this._render(); toast(id ? 'Entry saved' : 'Entry added');
      } catch (err) { toast(err.message, 'error'); }
    }, id ? 'Save' : 'Add entry', 'btn-primary', '760px');
    $('#te-table').addEventListener('change', e => { $('#te-level-wrap').style.display = e.target.value === 'exposure' ? '' : 'none'; });
    this._wireEffectRows();
    $('#te-delete')?.addEventListener('click', async () => {
      if (!confirm('Delete this entry?')) return;
      try { await this._api('DELETE', `${this._base()}/tables/entries/${id}`); App.closeModal(); await this._reload(); this._render(); toast('Entry deleted'); }
      catch (err) { toast(err.message, 'error'); }
    });
  },
});
