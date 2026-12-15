/* ═══════════════════════════════════════════════════════════════════════════
   VampireSheet — a V20 vampire on the pages every character uses (builder
   standard, phase 3; see BUILDER-STANDARD-PLAN-2026-12-14.md)

   The Sheet, Advancement and Free Edit pages keep their frame (toolbar, XP
   strip, header, bands, history panel, saving) and call in here for what is a
   vampire's own: Clan, Disciplines, Virtues, Humanity, blood. Same pattern as
   SorcererUI. Traits are in char.vampire (js/vampire-rules.js); the V20
   catalogue loads on first use (VampireUI.data()), so each page's entry point
   waits for it with ready().
   ═══════════════════════════════════════════════════════════════════════════ */
const VampireSheet = {
  R: () => VampireRules,
  is: char => char?.character_type === 'vampire',
  // true when the page may draw now; otherwise loads the catalogue, then calls again
  ready(char, again) {
    if (!this.is(char)) return true;
    if (typeof char.vampire === 'string') { try { char.vampire = JSON.parse(char.vampire); } catch { char.vampire = null; } }
    if (typeof V20 !== 'undefined') {
      if (!char.vampire || !char.vampire.attrs) char.vampire = { ...this.R().blank(''), ...(char.vampire || {}) };
      return true;
    }
    VampireUI.data().then(again, e => toast(e.message, 'error'));
    return false;
  },
  // The vampire skin on a page: its palette and the Clan's accent
  skin(el, char) {
    if (!el) return;
    const on = this.is(char);
    el.classList.toggle('vampire-skin', on);
    if (on) el.style.setProperty('--clan-accent', VampireUI.accent(char.vampire?.clan)); else el.style.removeProperty('--clan-accent');
  },
  ratings(v) {
    return { morality: this.R().current(v, 'morality'), willpower: this.R().current(v, 'willpower') };
  },
  // The traits a blood-magic path name belongs to
  path(discipline, id) { return (V20.BLOOD_MAGIC || []).find(x => x.id === discipline)?.paths.find(x => x.id === id) || null; },
  age(v) { return v.age ? this.R().ages().find(a => a.id === v.age) || null : null; },

  /* ── The sheet ─────────────────────────────────────────────────────────── */
  _row(label, val, max = 5, spec = '') {
    return `<div class="sheet-trait-row">
      <span class="sheet-trait-name">${label}${spec ? `<em class="sheet-specialty">(${escHtml(spec)})</em>` : ''}</span>
      ${dots(val || 0, Math.max(max, val || 0), 'readonly')}</div>`;
  },
  sheetHeaderHTML(char) {
    const v = char.vampire, R = this.R(), clan = R.clan(v), L = VampireUI, age = this.age(v);
    const field = (label, value, sub = '') => `<div class="sheet-field"><span class="sheet-field-label">${label}</span><span class="sheet-field-value">${value}</span>${sub ? `<span class="sheet-field-sub">${sub}</span>` : ''}</div>`;
    const arch = id => id ? L.link(`archetype:${id}`, L.name('ARCHETYPES', id) || id) : '—';
    return field('Clan', clan ? L.link(`clan:${clan.id}`, clan.name) : '—', v.sect ? L.link(`sect:${v.sect}`, L.name('SECTS', v.sect)) : '')
      + field('Generation', `${R.generation(v)}th`, [age ? escHtml(age.name) : '', v.sire ? `Sire: ${escHtml(v.sire)}` : ''].filter(Boolean).join(' · '))
      + field('Nature / Demeanor', `${arch(v.nature)} / ${arch(v.demeanor)}`);
  },
  sheetAttributesHTML(char) {
    const v = char.vampire, R = this.R(), max = R.blood(v).maxTrait;
    return Object.entries({ Physical: 'physical', Social: 'social', Mental: 'mental' }).map(([title, k]) => `<div class="sheet-group">
      <div class="sheet-group-title">${title}</div>${R.ATTRS[k].map(a => this._row(VampireUI.cap(a), v.attrs[a], max, v.specialties?.[a])).join('')}</div>`).join('');
  },
  sheetAbilitiesHTML(char) {
    const v = char.vampire;
    return [['Talents', 'talent'], ['Skills', 'skill'], ['Knowledges', 'knowledge']].map(([title, k]) => `<div class="sheet-group">
      <div class="sheet-group-title">${title}</div>${V20.ABILITIES.filter(a => a.category === k).map(a =>
        this._row(VampireUI.link(`ability:${a.id.replace(/_/g, '-')}`, a.name), v.abilities?.[a.id], 5, v.specialties?.[a.id])).join('')}</div>`).join('');
  },
  // Band 3: Disciplines, where a mage has Spheres
  sheetDisciplinesHTML(char, editLink) {
    const v = char.vampire, R = this.R(), max = R.blood(v).maxTrait;
    const own = Object.entries(v.disciplines || {}).filter(([, r]) => r > 0);
    const cell = ([id, r]) => {
      const d = VampireUI.find('DISCIPLINES', id);
      const powers = (d?.levels || []).filter(l => l.level <= Math.min(r, 5) || (l.level > 5 && (v.elder?.[id] || []).includes(l.name)));
      return `<div class="sheet-group vs-disc">
        ${this._row(VampireUI.link(`discipline:${id}`, d?.name || id), r, max)}
        ${powers.length ? `<ul class="vp-powers">${powers.map(l => `<li><span class="vp-power-lvl">${l.level}</span> ${escHtml(l.name)}</li>`).join('')}</ul>` : ''}
        ${R.BLOOD_MAGIC.includes(id) ? this._magicHTML(v, id, r) : ''}</div>`;
    };
    return `<div class="sheet-band">
      <div class="sheet-band-title">Disciplines${editLink('fe-disciplines')}</div>
      <div class="sheet-cols-3 vs-discs">${own.length ? own.map(cell).join('') : '<p class="vp-none">None yet</p>'}</div>
    </div>`;
  },
  _magicHTML(v, id, rating) {
    const bm = (V20.BLOOD_MAGIC || []).find(x => x.id === id); if (!bm) return '';
    const p = v.primary?.[id] ? this.path(id, v.primary[id]) : null;
    const rit = (v.rituals || []).filter(x => x.discipline === id).map(r => bm.rituals.find(x => x.id === r.id)).filter(Boolean);
    return `<div class="vp-magic">
      ${p ? this._row(`${VampireUI.link(`bloodpath:${id}-${p.id}`, p.name)} <em class="sheet-sec-label">primary</em>`, Math.min(5, rating)) : ''}
      ${(v.paths || []).filter(x => x.discipline === id).map(s => { const x = this.path(id, s.id); return x ? this._row(VampireUI.link(`bloodpath:${id}-${x.id}`, x.name), s.rating) : ''; }).join('')}
      ${rit.length ? `<p class="vp-small">Rituals: ${rit.map(r => `${VampireUI.link(`ritual:${id}-${r.id}`, r.name)}${r.level ? ` (${r.level})` : ''}`).join(', ')}</p>` : ''}</div>`;
  },
  // Band 4: Backgrounds, Merits and Flaws | core statistics | health and weakness
  sheetAdvantagesHTML(char, { editLink }) {
    const v = char.vampire, R = this.R(), m = R.morality(v), b = R.blood(v), now = this.ratings(v), clan = R.clan(v);
    const bgs = Object.entries(v.backgrounds || {}).filter(([, r]) => r > 0);
    const mf = kind => (v[kind + 's'] || []).map(id => R.merit(id)).filter(Boolean).map(x =>
      `<div class="sheet-trait-row"><span class="sheet-trait-name">${VampireUI.link(`${kind}:v20-${x.id}`, x.name)}</span>${dots(x.cost, Math.max(5, x.cost), 'readonly')}</div>`).join('');
    const merits = mf('merit'), flaws = mf('flaw');
    const sub = (title, body) => `<div class="sheet-group-title" style="margin-top:0.5rem">${title}</div>${body}`;
    const bearing = (m.path ? VampireUI.find('PATHS', m.id) : V20.HUMANITY)?.bearing;
    return `<div class="sheet-band">
      <div class="sheet-band-title">Advantages</div>
      <div class="sheet-cols-3">
        <div class="sheet-group">
          <div class="sheet-group-title">Backgrounds</div>
          ${bgs.map(([id, r]) => this._row(escHtml(VampireUI.name('BACKGROUNDS', id) || id), r)).join('') || '<p class="vp-none">None</p>'}
          ${merits ? sub(`Merits${editLink('fe-mf')}`, merits) : ''}${flaws ? sub(`Flaws${editLink('fe-mf')}`, flaws) : ''}
          ${!merits && !flaws ? sub(`Merits &amp; Flaws${editLink('fe-mf', '✎ Add')}`, '<p class="vp-none">None</p>') : ''}
        </div>
        <div class="sheet-group core-stats-group">
          <div class="sheet-group-title">Core Statistics</div>
          ${Sheet.willpowerBox(now.willpower, char.willpower_spent || 0)}
          ${Sheet.coreStatBox(m.path ? VampireUI.link(`morality:${m.id}`, m.name) : VampireUI.link('morality:humanity', 'Humanity'), now.morality, 10)}
          ${bearing ? `<p class="vp-small vs-bearing">Bearing: ${escHtml(bearing.name)}${bearing.affects ? ` (${escHtml(bearing.affects)})` : ''}</p>` : ''}
          <div class="core-stat-box vs-blood"><div class="core-stat-label">Blood Pool</div><div class="vp-big">${b.max ?? '—'}</div>
            <p class="vp-small">${b.perTurn ? `${b.perTurn} a turn · ` : ''}traits up to ${b.maxTrait}</p></div>
          <div class="sheet-group-title" style="margin-top:0.5rem">Virtues</div>
          ${m.virtues.map(k => this._row(VampireUI.cap(k), v.virtues?.[k] || 0)).join('')}
        </div>
        <div class="sheet-group">
          ${Sheet.healthTrack(char)}
          ${clan?.weakness ? `<div class="sheet-group-title" style="margin-top:1rem">Clan Weakness</div>
            <p class="vs-weakness">${escHtml(clan.weakness.summary || '')}${clan.weakness.effect ? ` <span class="vp-small">${escHtml(clan.weakness.effect)}</span>` : ''}</p>` : ''}
        </div>
      </div>
    </div>`;
  },
  STORY: [['image', 'Image'], ['roleplaying', 'Roleplaying notes'], ['history', 'History'], ['haven', 'Haven'], ['equipment', 'Equipment']],
  sheetStoryHTML(char, editLink) {
    const v = char.vampire, rows = this.STORY.filter(([k]) => v[k]);
    if (!rows.length) return '';
    return `<div class="sheet-band"><div class="sheet-band-title">Story${editLink('fe-story')}</div><div class="vs-story">
      ${rows.map(([k, label]) => `<div><div class="sheet-group-title">${label}</div><p class="vp-prose">${escHtml(v[k])}</p></div>`).join('')}</div></div>`;
  },

  /* ── Advancement: V20 costs, through the log every kind uses ────────────── */
  advSectionsHTML(adv, char, rem) {
    const v = char.vampire, R = this.R(), U = VampireUI;
    const row = (key, label) => {
      const d = R.nextDot(v, key); if (!d) return '';
      return adv._advRow('vampire', null, key, label, d.from, d.max, rem, false, '', { cost: d.cost, plain: label.replace(/\s*<span class="adv-affinity-badge">.*$/, '') });
    };
    const groups = list => `<div class="adv-groups">${list.map(([t, body]) => `<div class="adv-group"><div class="adv-group-label">${t}</div>${body}</div>`).join('')}</div>`;
    const section = (title, body, note = '') => `<div class="adv-section"><h3 class="adv-section-title">${title}</h3>${body}${note ? `<p class="adv-info-note">${note}</p>` : ''}</div>`;
    const learn = (items, label, cost) => !items.length ? '' : `<div class="adv-trait-row adv-learn-row">
      <select class="adv-vamp-learn" aria-label="${label}"${rem < cost ? ' disabled' : ''}><option value="">＋ ${label}… (${cost} XP)</option>
        ${items.map(([key, name]) => `<option value="${escHtml(key)}">${escHtml(name)}</option>`).join('')}</select></div>`;
    const m = R.morality(v);
    const clanD = R.clanDisciplines(v), own = Object.keys(v.disciplines || {}).filter(d => v.disciplines[d] > 0 && !clanD.includes(d));
    const magic = R.BLOOD_MAGIC.filter(id => (v.disciplines?.[id] || 0) > 0);
    const pathRows = magic.map(id => {
      const bm = V20.BLOOD_MAGIC.find(x => x.id === id), mine = (v.paths || []).filter(p => p.discipline === id);
      const rest = bm.paths.filter(p => p.id !== v.primary?.[id] && !mine.some(x => x.id === p.id));
      return `<div class="adv-group-label">${escHtml(bm.name)}: secondary paths</div>
        ${mine.map(p => row(`paths.${id}.${p.id}`, escHtml(this.path(id, p.id)?.name || p.id))).join('')}
        ${learn(rest.map(p => [`paths.${id}.${p.id}`, p.name]), 'Learn a path', 7)}`;
    }).join('');
    return (char.is_npc ? this._ageHTML(v) : '')
      + section('Attributes', groups([['Physical', 'physical'], ['Social', 'social'], ['Mental', 'mental']].map(([t, k]) => [t, R.ATTRS[k].map(a => row('attrs.' + a, U.cap(a))).join('')])))
      + section('Abilities', groups([['Talents', 'talent'], ['Skills', 'skill'], ['Knowledges', 'knowledge']].map(([t, k]) => [t, V20.ABILITIES.filter(a => a.category === k).map(a => row('abilities.' + a.id, escHtml(a.name))).join('')])))
      + section('Disciplines', [...clanD, ...own].map(id => row('disciplines.' + id, `${escHtml(U.name('DISCIPLINES', id) || id)}${R.inClan(v, id) ? ' <span class="adv-affinity-badge">Clan</span>' : ''}`)).join('')
          + learn(V20.DISCIPLINES.filter(d => !clanD.includes(d.id) && !own.includes(d.id)).map(d => ['disciplines.' + d.id, d.name]), 'Learn a Discipline', 10) + pathRows,
        'Primary paths, rituals and powers above the fifth dot are chosen in Edit.')
      + section('Virtues, Humanity &amp; Willpower', m.virtues.map(k => row('virtues.' + k, U.cap(k))).join('') + row('morality', escHtml(m.name)) + row('willpower', 'Willpower'),
        'Costs from V20 p. 124. Backgrounds are gained in the story, not bought: change them in Edit.');
  },
  // V20's age bands (p. 79): choosing one brings the NPC's experience up to it
  _ageHTML(v) {
    return `<div class="adv-section" id="adv-vamp-age"><h3 class="adv-section-title">Age</h3>
      <p class="adv-info-note">How long since the Embrace? Choosing an age brings this NPC’s experience up to what V20 suggests for it. Change it with Award XP.</p>
      <div class="vp-ages" role="radiogroup" aria-label="Age">${this.R().ages().map(a => `<label class="vp-age${v.age === a.id ? ' on' : ''}"><input type="radio" name="vp-age" value="${a.id}"${v.age === a.id ? ' checked' : ''}>
        <strong>${escHtml(a.name)}</strong> <span class="vp-small">${a.xp_max ? `${a.xp_min}–${a.xp_max}` : `${a.xp_min}+`} XP</span></label>`).join('')}</div></div>`;
  },
  attachAdvancement(adv) {
    const host = $('#advancement-content'), v = adv.char.vampire;
    host.querySelectorAll('.adv-vamp-learn').forEach(sel => sel.addEventListener('change', () => {
      const d = sel.value && this.R().nextDot(v, sel.value); if (!d) return;
      adv._spendXP({ group: 'vampire', col: '', key: sel.value, label: sel.selectedOptions[0].textContent.trim(), from: String(d.from), to: String(d.to), cost: String(d.cost) });
    }));
    host.querySelectorAll('input[name="vp-age"]').forEach(r => r.addEventListener('change', async () => {
      const a = this.R().ages().find(x => x.id === r.value); if (!a) return;
      const id = adv.char.id, want = a.xp_max ? Math.round((a.xp_min + a.xp_max) / 2) : a.xp_min, more = want - adv._xpEarned();
      try {
        await API.update(id, { vampire: { ...v, age: a.id } });
        if (more > 0) {
          const q = await fetch(`/api/characters/${id}/xp/award`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: Math.min(1000, more), note: a.name }) });
          if (!q.ok) throw new Error((await q.json()).error);
        }
        const fresh = await API.get(id);
        if (adv.char?.id !== id) return;
        adv.char = fresh; adv._render();
        $(`#adv-vamp-age input[value="${a.id}"]`)?.focus();
        toast(more > 0 ? `${a.name}: +${Math.min(1000, more)} XP to spend` : a.name);
      } catch (e) { toast(e.body?.error || e.message || 'Could not set the age', 'error'); adv._render(); }
    }));
  },

  /* ── Free Edit ─────────────────────────────────────────────────────────── */
  meterHTML(char) {
    const v = char.vampire, c = this.R().creation(v), s = c.sections, f = c.freebies;
    const row = (label, used, free, cost) => `<div class="fb-xp-row"><span>${label}</span><span class="fb-xp-dots">${used} of ${free}</span><span class="fb-xp-num">${cost || 0}</span></div>`;
    return `<div class="fb-xp-meter" id="fb-xp-meter">
      <div class="fb-xp-head"><span class="fb-xp-title">Against V20 creation</span><span class="fb-xp-total"><strong>${f.spent}</strong> freebies</span></div>
      <div class="fb-xp-body">
        ${row('Attributes', s.attributes.spent, 15, s.attributes.freebies)}${row('Abilities', s.abilities.spent, 27, s.abilities.freebies)}
        ${row('Disciplines', s.disciplines.spent + s.disciplines.secondaryPaths, 3, s.disciplines.freebies)}${row('Backgrounds', s.backgrounds.spent, 5, s.backgrounds.freebies)}
        ${row('Virtues', s.virtues.spent, 7, s.virtues.freebies)}
        ${s.morality.freebies ? row(escHtml(this.R().morality(v).name), s.morality.rating, s.morality.base, s.morality.freebies) : ''}
        ${s.willpower.freebies ? row('Willpower', s.willpower.rating, s.willpower.base, s.willpower.freebies) : ''}
        ${s.merits.merits ? `<div class="fb-xp-row"><span>Merits</span><span class="fb-xp-num">${s.merits.merits}</span></div>` : ''}
        <p class="fb-xp-foot">A starting neonate has ${f.available} freebie points${f.bonus ? ` with these Flaws` : ''}. For reference only: nothing here is capped.</p>
      </div></div>`;
  },
  _feRow(label, dotsHTML, { spec = '', extra = '' } = {}) {
    return `<div class="fe-trait-group"><div class="fe-trait-row"><span class="fe-trait-label">${label}</span><span class="vc-row-ctl">${dotsHTML}${extra}</span></div>${spec}</div>`;
  },
  _feSpec(v, id, label, val) {
    return val >= 4 || v.specialties?.[id] ? `<div class="fe-spec-row"><span class="fe-spec-arrow">↳</span><input class="fe-spec-input" type="text" maxlength="60" data-vspec="${escHtml(id)}" value="${escHtml(v.specialties?.[id] || '')}" placeholder="${escHtml(label)} specialty…" aria-label="${escHtml(label)} specialty"></div>` : '';
  },
  freeEditHTML(fe) {
    const c = fe.char, v = c.vampire, R = this.R(), VC = VampireCreator, U = VampireUI, max = VC.maxDots(v), m = R.morality(v), now = this.ratings(v), d = R.derived(v);
    const opts = (list, cur, blank) => `${blank === undefined ? '' : `<option value="">${blank}</option>`}${list.map(x => `<option value="${escHtml(x.id)}"${x.id === cur ? ' selected' : ''}>${escHtml(x.name)}</option>`).join('')}`;
    const select = (id, key, label, inner) => `<div class="fe-field"><label for="${id}">${label}</label><select class="fe-input" id="${id}" data-vselect="${key}">${inner}</select></div>`;
    const input = (key, label, n = 200) => `<div class="fe-field"><label for="fv-${key}">${label}</label><input class="fe-input" type="text" id="fv-${key}" data-vtext="${key}" maxlength="${n}" value="${escHtml(v[key] || '')}"></div>`;
    const section = (title, body, id = '') => `<div class="fe-section"${id ? ` id="${id}"` : ''}><div class="fe-section-title">${title}</div>${body}</div>`;
    const kinds = { clan: 'Clans', caitiff: 'Clans', bloodline: 'Bloodlines', variant: 'Antitribu and variants' };
    const clans = '<option value="">—</option>' + ['Clans', 'Bloodlines', 'Antitribu and variants'].map(g => `<optgroup label="${g}">${opts(V20.CLANS.filter(k => kinds[k.kind] === g), v.clan)}</optgroup>`).join('');
    const gens = Array.from({ length: 13 }, (_, i) => i + 3);
    const gen = `<div class="fe-field"><label for="fv-gen">Generation</label><select class="fe-input" id="fv-gen" data-gen><option value="">From the Background (${13 - Math.min(5, v.backgrounds?.generation || 0)}th)</option>${gens.map(g => `<option value="${g}"${v.generation === g ? ' selected' : ''}>${g}th</option>`).join('')}</select></div>`;
    const col = (title, body) => `<div><div class="fe-group-label">${title}</div>${body}</div>`;
    const attrs = [['Physical', 'physical'], ['Social', 'social'], ['Mental', 'mental']].map(([t, k]) => col(t, R.ATTRS[k].map(a => {
      const locked = a === 'appearance' && R.noAppearance(v), val = v.attrs[a] ?? 1;
      return this._feRow(U.cap(a), VC.dots('attrs.' + a, val, U.cap(a), { max, min: locked ? 0 : 1, locked }), { spec: this._feSpec(v, a, U.cap(a), val) });
    }).join(''))).join('');
    const abils = [['Talents', 'talent'], ['Skills', 'skill'], ['Knowledges', 'knowledge']].map(([t, k]) => col(t, V20.ABILITIES.filter(a => a.category === k).map(a => {
      const val = v.abilities?.[a.id] || 0;
      return this._feRow(escHtml(a.name), VC.dots('abilities.' + a.id, val, a.name, { max }), { spec: this._feSpec(v, a.id, a.name, val) });
    }).join(''))).join('');
    const bgs = V20.BACKGROUNDS.map(b => this._feRow(escHtml(b.name), VC.dots('backgrounds.' + b.id, v.backgrounds?.[b.id] || 0, b.name))).join('');
    const paths = [{ id: 'humanity', name: 'Humanity' }, ...V20.PATHS];
    return section('Identity', `<div class="fe-grid-2">
        <div class="fe-field"><label>Name</label>${fe._input('name', c.name, 'Character name')}</div>
        ${c.is_npc ? '' : `<div class="fe-field"><label>Player</label>${fe._input('player', c.player, 'Player name')}</div>`}
        ${input('concept', 'Concept')}${select('fv-clan', 'clan', 'Clan', clans)}${select('fv-sect', 'sect', 'Sect', opts(V20.SECTS, v.sect, '—'))}
        ${select('fv-nature', 'nature', 'Nature', opts(V20.ARCHETYPES, v.nature, '—'))}${select('fv-demeanor', 'demeanor', 'Demeanor', opts(V20.ARCHETYPES, v.demeanor, '—'))}
        ${input('sire', 'Sire', 120)}${gen}</div>`)
      + section('Attributes', `<div class="fe-grid-3">${attrs}</div>`)
      + section('Abilities', `<div class="fe-grid-3">${abils}</div>`)
      + section('Disciplines', `<div class="fv-disciplines">${VC.disciplineRowsHTML(v, (name, dotsHTML, o) => this._feRow(name, dotsHTML, o))}${VC.disciplineAddHTML(v)}</div>`, 'fe-disciplines')
      + section('Backgrounds', `<div class="fe-grid-2">${bgs}</div>`)
      + section('Virtues &amp; Humanity', `<div class="fe-grid-2">
          <div>${select('fv-morality', 'morality', 'Humanity, or a Path of Enlightenment', opts(paths, m.id))}
            ${this._feRow(escHtml(m.name), VC.dots('morality_rating', now.morality, m.name, { max: 10 }))}
            ${this._feRow('Willpower', VC.dots('willpower', now.willpower, 'Willpower', { max: 10, min: 1 }))}
            <p class="form-hint">From the Virtues: ${escHtml(m.name)} ${d.morality}, Willpower ${d.willpower}.</p></div>
          <div>${m.virtues.map(k => this._feRow(U.cap(k), VC.dots('virtues.' + k, v.virtues?.[k] || 0, U.cap(k), { min: R.virtueStart(k) }))).join('')}</div></div>`)
      + section('Merits &amp; Flaws', `<div class="fe-mf-cols">${['merit', 'flaw'].map(k => `<div class="fe-mf-col"><div class="fe-mf-col-header">${k === 'merit' ? 'Merits' : 'Flaws'}</div>${VC.meritPickerHTML(v, k)}</div>`).join('')}</div>`, 'fe-mf')
      + section('Story', this.STORY.map(([k, label]) => `<div class="fe-field fv-story"><label for="fv-${k}">${label}</label><textarea class="fe-textarea" id="fv-${k}" data-vtext="${k}" rows="3" maxlength="4000">${escHtml(v[k] || '')}</textarea></div>`).join(''), 'fe-story')
      + section('Notes', `<div class="fe-grid-2" style="margin-bottom:0.75rem">
          <div class="fe-field"><label>Gender</label>${fe._input('gender', c.gender)}</div><div class="fe-field"><label>Pronouns</label>${fe._input('pronouns', c.pronouns)}</div></div>
        <div class="fe-field"><label>Notes</label>${fe._textarea('notes', c.notes, 3)}</div>`);
  },
  attachFreeEdit(fe, el) {
    VampireCreator.bindTraits(el, fe.char, soft => { if (soft) fe._updateXpMeter(); else fe._rerender(); });
  },

  /* ── Obsidian note ─────────────────────────────────────────────────────── */
  markdown(char, shareUrl, { dots: d, cell: e }) {
    const v = char.vampire, R = this.R(), U = VampireUI, m = R.morality(v), b = R.blood(v), now = this.ratings(v), clan = R.clan(v)?.name || '—';
    const spec = id => v.specialties?.[id] ? ` *(${e(v.specialties[id])})*` : '';
    const table = (cols, rows) => {
      let t = `| ${cols.join(' | | ')} | |\n|${cols.map(() => ' :--- | :--- |').join('')}\n`;
      for (let i = 0; i < Math.max(...rows.map(r => r.length)); i++) t += `| ${rows.map(r => r[i] ? `${r[i][0]} | ${r[i][1]}` : ' | ').join(' | ')} |\n`;
      return t + '\n';
    };
    const list = rows => rows.length ? rows.map(([k, x]) => `- ${k} ${x}`).join('\n') + '\n\n' : '*None*\n\n';
    let md = ['---', `name: "${e(char.name)}"`, char.player && `player: "${e(char.player)}"`, `clan: "${e(clan)}"`, `generation: ${R.generation(v)}`,
      char.id && `character_id: ${char.id}`, shareUrl && `share_url: "${shareUrl}"`, 'tags: [vampire, v20, character]', '---'].filter(Boolean).join('\n');
    md += `\n\n# ${char.name}\n\n${[clan, `${R.generation(v)}th Generation`, U.name('SECTS', v.sect), v.concept].filter(Boolean).map(e).join(' · ')}\n\n`;
    md += `Nature: ${e(U.name('ARCHETYPES', v.nature) || '—')} · Demeanor: ${e(U.name('ARCHETYPES', v.demeanor) || '—')}${v.sire ? ` · Sire: ${e(v.sire)}` : ''}\n\n`;
    md += '## Attributes\n\n' + table(['Physical', 'Social', 'Mental'], ['physical', 'social', 'mental'].map(k => R.ATTRS[k].map(a => [U.cap(a) + spec(a), d(v.attrs[a], b.maxTrait)])));
    md += '## Abilities\n\n' + table(['Talents', 'Skills', 'Knowledges'], ['talent', 'skill', 'knowledge'].map(k => V20.ABILITIES.filter(a => a.category === k).map(a => [a.name + spec(a.id), d(v.abilities?.[a.id] || 0, 5)])));
    md += '## Disciplines\n\n' + list(Object.entries(v.disciplines || {}).filter(([, r]) => r > 0).map(([id, r]) => [U.name('DISCIPLINES', id), d(r, Math.max(5, b.maxTrait))]));
    md += '## Backgrounds\n\n' + list(Object.entries(v.backgrounds || {}).filter(([, r]) => r > 0).map(([id, r]) => [U.name('BACKGROUNDS', id), d(r)]));
    md += '## Virtues\n\n' + list([...m.virtues.map(k => [U.cap(k), d(v.virtues?.[k] || 0)]), [m.name, d(now.morality, 10)], ['Willpower', d(now.willpower, 10)], ['Blood Pool', b.max ?? '—']]);
    const mf = [...(v.merits || []), ...(v.flaws || [])].map(id => R.merit(id)).filter(Boolean).map(x => [x.name, `(${x.cost})`]);
    if (mf.length) md += '## Merits & Flaws\n\n' + list(mf);
    for (const [k, label] of this.STORY) if (v[k]) md += `## ${label}\n\n${v[k]}\n\n`;
    if (char.notes) md += `## Notes\n\n${char.notes}\n`;
    return md;
  },
};
