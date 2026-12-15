/* ═══════════════════════════════════════════════════════════════════════════
   VampireCreator — V20 vampire creation inside the Creator (builder
   standard, phase 2; see BUILDER-STANDARD-PLAN-2026-12-14.md)

   The same pattern as SorcererUI: the Creator keeps the frame (sidebar
   steps, "Step N · Title" headers, the bottom bar, the freebie box, the
   what's-missing alerts, saving as you go and the Finalize dialog) and calls
   in here for what is a vampire's own: its five steps, its freebie arithmetic
   (js/vampire-rules.js creation()) and what each step still needs.

   The working character is the Creator's `char`; a vampire's traits are in
   char.vampire (the `vampire` column, as everywhere else). The drag-to-rank
   priorities are char.attr_priority / char.ability_priority, as for every
   other kind, and are copied into vampire.priorities, which creation() reads.
   Pieces of the vampire page that are not about layout (blood magic paths and
   rituals, Merits and Flaws) are VampireUI's own controls, bound here too.
   ═══════════════════════════════════════════════════════════════════════════ */
const VampireCreator = {
  ATTR_CATS: [['Physical', 'physical'], ['Social', 'social'], ['Mental', 'mental']],
  ABIL_CATS: [['Talents', 'talent'], ['Skills', 'skill'], ['Knowledges', 'knowledge']],
  STEP_LABELS: ['Concept & Clan', 'Attributes', 'Abilities', 'Advantages', 'Finishing Touches'],
  R: () => VampireRules,

  // ── The working character ─────────────────────────────────────────────────
  defaultChar() {
    return {
      name: '', player: '', chronicle: '', character_type: 'vampire', is_draft: 1,
      vampire: Object.assign(this.R().blank(''), { mode: 'guided' }),
      attr_priority: ['Physical', 'Social', 'Mental'],
      ability_priority: ['Talents', 'Skills', 'Knowledges'],
      specialties: {},
    };
  },
  // A saved draft, as the Creator will work on it
  fromSaved(char) {
    const c = { ...this.defaultChar(), ...char, character_type: 'vampire' };
    let v = char.vampire;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
    c.vampire = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : this.defaultChar().vampire;
    if (c.name === Creator.UNNAMED) c.name = '';
    // The ranking it was priced by: the saved one, or for an older draft the
    // order its dots already fall in (so its freebie count doesn't move)
    const p = c.vampire.priorities || {};
    const rank = (cats, saved, dots) => {
      if (Array.isArray(saved) && saved.length === 3) return saved.map(id => cats.find(x => x[1] === id)?.[0]).filter(Boolean);
      return cats.slice().sort((a, b) => dots[b[1]] - dots[a[1]]).map(x => x[0]);
    };
    const cr = this.R().creation(c.vampire).sections;
    const attrDots = Object.fromEntries(this.ATTR_CATS.map(([, k]) => [k, cr.attributes.groups[k]?.dots || 0]));
    const abilDots = Object.fromEntries(this.ABIL_CATS.map(([, k]) => [k, cr.abilities.groups[k]?.dots || 0]));
    c.attr_priority = rank(this.ATTR_CATS, p.attributes, attrDots);
    c.ability_priority = rank(this.ABIL_CATS, p.abilities, abilDots);
    if (c.attr_priority.length !== 3) c.attr_priority = ['Physical', 'Social', 'Mental'];
    if (c.ability_priority.length !== 3) c.ability_priority = ['Talents', 'Skills', 'Knowledges'];
    this.sync(c);
    return c;
  },
  // The Creator's priority lists → what creation() reads
  sync(c) {
    const v = c.vampire; if (!v) return;
    const id = (cats, name) => cats.find(x => x[0] === name)?.[1];
    v.priorities = {
      attributes: (c.attr_priority || []).map(n => id(this.ATTR_CATS, n)).filter(Boolean),
      abilities: (c.ability_priority || []).map(n => id(this.ABIL_CATS, n)).filter(Boolean),
    };
    v.mode = 'guided';
    delete v.step;
  },
  creation(cr) { this.sync(cr.char); return this.R().creation(cr.char.vampire); },

  // Still being created: the creator's
  inCreator(char) { return !!char.is_draft; },

  // ── Freebies (the sidebar box, the Finalize summary) ──────────────────────
  freebies(cr) { const f = this.creation(cr).freebies; return { pool: f.available, spent: f.spent, left: f.left }; },
  breakdownLines(cr) {
    const s = this.creation(cr).sections, v = cr.char.vampire;
    const lines = [
      ['Attributes', s.attributes.freebies], ['Abilities', s.abilities.freebies], ['Disciplines', s.disciplines.freebies],
      ['Backgrounds', s.backgrounds.freebies], ['Virtues', s.virtues.freebies],
      [this.R().morality(v).name, s.morality.freebies], ['Willpower', s.willpower.freebies], ['Merits', s.merits.freebies],
    ].filter(([, cost]) => cost > 0).map(([label, cost]) => ({ label, cost }));
    if (s.merits.flawBonus) lines.push({ label: 'Flaws', cost: -s.merits.flawBonus });
    return lines;
  },

  // ── What each step still needs ────────────────────────────────────────────
  stepIssues(cr, step) {
    const c = cr.char, v = c.vampire, R = this.R(), out = [];
    if (!v) return out;
    const s = this.creation(cr).sections;
    if (step === 0) {
      if (!String(c.name || '').trim()) out.push('Enter a name');
      if (!R.clan(v)) out.push('Choose a Clan');
      if (!String(v.concept || '').trim()) out.push('Write a Concept');
      if (!v.nature) out.push('Choose a Nature');
      if (!v.demeanor) out.push('Choose a Demeanor');
    } else if (step === 1 || step === 2) {
      const cats = step === 1 ? this.ATTR_CATS : this.ABIL_CATS, sec = step === 1 ? s.attributes : s.abilities;
      for (const [name, k] of cats) {
        const g = sec.groups[k]; if (!g) continue;
        if (g.dots < g.free) out.push(`${g.free - g.dots} ${step === 1 ? 'Attribute' : 'Ability'} ${g.free - g.dots === 1 ? 'dot' : 'dots'} left in ${name}`);
      }
    } else if (step === 3) {
      const d = s.disciplines;
      if (Math.min(3, d.inClan) < 3) out.push(`${3 - Math.min(3, d.inClan)} Discipline ${3 - Math.min(3, d.inClan) === 1 ? 'dot' : 'dots'} left${R.isCaitiff(v) ? '' : ' in Clan Disciplines'}`);
      if (s.backgrounds.spent < 5) out.push(`${5 - s.backgrounds.spent} Background ${5 - s.backgrounds.spent === 1 ? 'dot' : 'dots'} left`);
      if (s.virtues.spent < 7) out.push(`${7 - s.virtues.spent} Virtue ${7 - s.virtues.spent === 1 ? 'dot' : 'dots'} left`);
      for (const id of R.BLOOD_MAGIC) {
        if ((v.disciplines?.[id] || 0) > 0 && !v.primary?.[id]) out.push(`Choose a primary path for ${VampireUI.name('DISCIPLINES', id) || id}`);
      }
    } else if (step === 4) {
      const f = this.creation(cr).freebies;
      if (f.left < 0) out.push(`${-f.left} freebie ${-f.left === 1 ? 'point' : 'points'} over`);
    }
    return out;
  },

  // ── Finalizing: creation's numbers are kept, and Willpower and Humanity
  // stop following the Virtues (V20 p. 124) ───────────────────────────────
  beforeFinalize(cr) {
    this.sync(cr.char);
    const v = cr.char.vampire;
    const before = JSON.parse(JSON.stringify(v));
    const snap = JSON.parse(JSON.stringify(v)); delete snap.snapshot;
    v.snapshot = snap;
    this.R().pin(v);
    return () => { cr.char.vampire = before; };   // undo, if the server refuses
  },
  // ── Markup helpers, in the Creator's own classes ──────────────────────────
  // Dots as the Mage creator draws them; data-vdot is the path in char.vampire
  dots(path, val, label, { max = 5, min = 0, locked = false, cls = '' } = {}) {
    val = val || 0; max = Math.max(max, val);
    return `<span class="dots vc-dots ${cls}${locked ? ' readonly' : ''}" data-vdot="${escHtml(path)}" data-min="${min}" data-max="${max}" role="group" aria-label="${escHtml(label)}: ${val}">${
      Array.from({ length: max }, (_, i) => `<span class="dot${i < val ? ' filled' : ''}" data-val="${i + 1}"${locked ? '' : ` role="button" tabindex="0" aria-label="${escHtml(label)} ${i + 1}" aria-pressed="${i < val}"`}></span>`).join('')}</span>`;
  },
  row(name, dotsHTML, { tip = '', extra = '', spec = '' } = {}) {
    return `<div class="attr-row">
      <div class="attr-row-main">
        <div class="attr-info"><div class="attr-name">${name}${tip ? ` <span class="info-tip" data-tip="${escHtml(tip)}">?</span>` : ''}</div></div>
        <div class="vc-row-ctl">${dotsHTML}${extra}</div>
      </div>${spec}</div>`;
  },
  spec(v, id, label, show) {
    return show ? `<div class="specialty-row"><input class="specialty-input" data-vspec="${escHtml(id)}" placeholder="Specialty…" aria-label="${escHtml(label)} specialty"
      value="${escHtml(v.specialties?.[id] || '')}"></div>` : '';
  },
  maxDots(v) { return Math.max(5, this.R().blood(v).maxTrait); },
  section(title, body, hint = '') {
    return `<div class="step-section"><div class="step-section-title">${title}${hint ? ` <span class="vc-sec-hint">${hint}</span>` : ''}</div>${body}</div>`;
  },

  // ── Step I · Concept & Clan ───────────────────────────────────────────────
  renderConcept(cr) {
    const c = cr.char, v = c.vampire, R = this.R(), clan = R.clan(v);
    const kinds = { clan: 'Clans', caitiff: 'Clans', bloodline: 'Bloodlines', variant: 'Antitribu and variants' };
    const clanCard = k => {
      const disc = (k.disciplines || []).map(d => VampireUI.name('DISCIPLINES', d) || d).join(', ') || 'Any';
      return `<button type="button" class="archetype-card vc-clan-card${k.id === v.clan ? ' selected' : ''}" data-vclan="${escHtml(k.id)}" aria-pressed="${k.id === v.clan}"
          style="--clan-accent:${VampireUI.accent(k.id)}">
        <div class="archetype-name">${escHtml(k.name)}${k.page ? ` <span class="page-ref archetype-page-ref">p. ${k.page}</span>` : ''}</div>
        <div class="archetype-wp">${escHtml(disc)}</div>
        ${k.summary ? `<div class="archetype-desc">${escHtml(k.summary)}</div>` : ''}
      </button>`;
    };
    const clanGroups = ['Clans', 'Bloodlines', 'Antitribu and variants'].map(g => {
      const list = V20.CLANS.filter(k => kinds[k.kind] === g);
      return list.length ? `<div class="vc-clan-group"><div class="vc-group-title">${g}</div><div class="archetype-grid vc-clan-grid">${list.map(clanCard).join('')}</div></div>` : '';
    }).join('');
    const arch = a => `
      <div class="archetype-card${v.nature === a.id ? ' nd-nature' : ''}${v.demeanor === a.id ? ' nd-demeanor' : ''}" data-archetype="${escHtml(a.id)}">
        <div class="archetype-nd-row">
          <button type="button" class="archetype-nd-btn nd-n${v.nature === a.id ? ' nd-active-n' : ''}" data-vnd="nature" data-id="${escHtml(a.id)}" title="Set as Nature" aria-pressed="${v.nature === a.id}">N</button>
          <button type="button" class="archetype-nd-btn nd-d${v.demeanor === a.id ? ' nd-active-d' : ''}" data-vnd="demeanor" data-id="${escHtml(a.id)}" title="Set as Demeanor" aria-pressed="${v.demeanor === a.id}">D</button>
        </div>
        <div class="archetype-name">${escHtml(a.name)}${a.page ? ` <span class="page-ref archetype-page-ref">p. ${a.page}</span>` : ''}</div>
        ${a.willpower_regain ? `<div class="archetype-wp">${escHtml(a.willpower_regain)}</div>` : ''}
        ${a.summary ? `<div class="archetype-desc">${escHtml(a.summary)}</div>` : ''}
      </div>`;
    const sects = `<option value="">—</option>` + V20.SECTS.map(s => `<option value="${s.id}"${s.id === v.sect ? ' selected' : ''}>${escHtml(s.name)}</option>`).join('');
    const npc = !!c.is_npc;
    return `
      ${cr.stepHeader('Concept &amp; Clan',
        '"Who they were the night before still shows through who they have become."',
        `Choose a <strong>Concept</strong> (who they were in life), a <strong>Clan</strong>, and the two masks: <strong>Nature</strong> and <strong>Demeanor</strong>. Generation comes from the Generation Background in Step IV. <span class="page-ref">V20 p. 83</span>`)}
      <div class="form-grid">
        <div class="form-group">
          <label for="f-name">Character Name</label>
          <input type="text" id="f-name" value="${escHtml(c.name || '')}" maxlength="120" placeholder="Who were they, before?" />
        </div>
        ${npc ? '' : `<div class="form-group">
          <label for="f-player">Player Name</label>
          <input type="text" id="f-player" value="${escHtml(c.player || '')}" placeholder="Your name" />
        </div>`}
        <div class="form-group">
          <label for="vc-concept">Concept <span class="info-tip" data-tip="Who they were in life, in a few words: a gallery owner, a night-shift nurse, a disgraced detective.">?</span></label>
          <input type="text" id="vc-concept" data-vtext="concept" maxlength="200" value="${escHtml(v.concept || '')}" placeholder="e.g. gallery owner, night-shift nurse" />
        </div>
        <div class="form-group">
          <label>Chronicle</label>
          ${c.chronicle_id || c.linked_chronicle_name
            ? `<input type="text" value="${escHtml(c.linked_chronicle_name || c.chronicle_name || c.chronicle || '')}" readonly class="form-input-readonly" />
               <div class="chronicle-linked-notice"><span class="chronicle-linked-tick">✓</span> ${npc ? 'An NPC of' : 'Linked to'} <strong>${escHtml(c.linked_chronicle_name || c.chronicle_name || 'a Chronicle')}</strong></div>`
            : npc ? '<input type="text" value="Your NPC library" readonly class="form-input-readonly" />'
            : `<input type="text" id="f-chronicle" value="${escHtml(c.chronicle || '')}" placeholder="Story name" />`}
        </div>
        <div class="form-group">
          <label for="vc-sect">Sect</label>
          <select id="vc-sect" data-vselect="sect">${sects}</select>
        </div>
        <div class="form-group">
          <label for="vc-sire">Sire</label>
          <input type="text" id="vc-sire" data-vtext="sire" maxlength="120" value="${escHtml(v.sire || '')}" />
        </div>
      </div>

      <div class="ornate-divider">— Clan —</div>
      ${clan ? `<p class="vc-clan-note"><strong>${escHtml(clan.name)}</strong> · Disciplines: ${(clan.disciplines || []).map(d => escHtml(VampireUI.name('DISCIPLINES', d) || d)).join(', ') || 'any'}${clan.weakness?.summary ? ` · Weakness: ${escHtml(clan.weakness.summary)}` : ''}</p>` : ''}
      ${cr._listSearchHTML('vclans', '#vc-clans', '.vc-clan-card', 'clans')}
      <div id="vc-clans">${clanGroups}</div>

      <div class="ornate-divider">— Nature &amp; Demeanor —</div>
      <p class="vc-lead"><strong>Nature</strong> is their true self: fulfilling it regains Willpower. <strong>Demeanor</strong> is the face they show. <span class="page-ref">V20 pp. 87–96</span></p>
      <div class="archetype-nd-legend">
        <span><span class="nd-legend-n">N</span> Nature${v.nature ? ` — <em>${escHtml(VampireUI.name('ARCHETYPES', v.nature))}</em>` : ''}</span>
        <span><span class="nd-legend-d">D</span> Demeanor${v.demeanor ? ` — <em>${escHtml(VampireUI.name('ARCHETYPES', v.demeanor))}</em>` : ''}</span>
      </div>
      ${cr._listSearchHTML('varchetypes', '#vc-archetypes', '.archetype-card', 'archetypes')}
      <div class="archetype-grid" id="vc-archetypes">${V20.ARCHETYPES.map(arch).join('')}</div>`;
  },

  // ── Steps II and III · Attributes, Abilities ──────────────────────────────
  _pools(list) { return { primary: list[0], secondary: list[1], tertiary: list[2] }; },
  renderAttributes(cr) {
    const c = cr.char, v = c.vampire, R = this.R(), C = V20.CREATION;
    const sec = this.creation(cr).sections.attributes, max = this.maxDots(v);
    const pools = this._pools(C.attributes.priorities);
    const cost = C.freebie_points.costs_per_dot.attribute;
    const group = ([name, k]) => {
      const g = sec.groups[k], tier = ['priority-primary', 'priority-secondary', 'priority-tertiary'][c.attr_priority.indexOf(name)] || '';
      return `<div class="mortal-attr-group ${tier}">
        <div class="mortal-attr-group-header"><span class="mortal-attr-group-name">${name}</span>${cr._mortalPoolCounter('', g.dots, g.free, cost)}</div>
        ${R.ATTRS[k].map(a => {
          const locked = a === 'appearance' && R.noAppearance(v);
          const val = v.attrs?.[a] ?? 1;
          return this.row(VampireUI.cap(a), this.dots('attrs.' + a, val, VampireUI.cap(a), { max, min: locked ? 0 : 1, locked }),
            { spec: this.spec(v, a, VampireUI.cap(a), val >= 4) });
        }).join('')}
      </div>`;
    };
    return `
      ${cr.stepHeader('Attributes',
        '"The blood keeps what the body was, and sharpens it."',
        `Rank Physical, Social and Mental, then spend <strong>${pools.primary} / ${pools.secondary} / ${pools.tertiary}</strong> dots. Each Attribute starts at 1. Dots past a category's allotment cost ${cost} freebie points each. Specialties at 4 dots.${R.noAppearance(v) ? ' This clan’s Appearance is 0.' : ''} <span class="page-ref">V20 p. 84</span>`)}
      <div class="step-section">
        <div class="step-section-title">Category Priority</div>
        ${cr.renderPrioritySorter(this.ATTR_CATS.map(x => x[0]), c.attr_priority, 'attr_priority', pools)}
      </div>
      <div class="step-section">
        <div class="step-section-title">Allocate Dots</div>
        <div class="mortal-attr-grid">${this.ATTR_CATS.map(group).join('')}</div>
        <p class="step-note">Going over a category's allotment is allowed: the extra dots are paid from freebie points.</p>
      </div>`;
  },
  renderAbilities(cr) {
    const c = cr.char, v = c.vampire, C = V20.CREATION;
    const sec = this.creation(cr).sections.abilities;
    const pools = this._pools(C.abilities.priorities);
    const cost = C.freebie_points.costs_per_dot.ability;
    const general = ['expression', 'crafts', 'performance', 'academics', 'law', 'science', 'technology'];
    const group = ([name, k]) => {
      const g = sec.groups[k], tier = ['priority-primary', 'priority-secondary', 'priority-tertiary'][c.ability_priority.indexOf(name)] || '';
      return `<div class="mortal-attr-group ${tier}">
        <div class="mortal-attr-group-header"><span class="mortal-attr-group-name">${name}</span>${cr._mortalPoolCounter('', g.dots, g.free, cost)}</div>
        ${V20.ABILITIES.filter(a => a.category === k).map(a => {
          const val = v.abilities?.[a.id] || 0;
          return this.row(escHtml(a.name), this.dots('abilities.' + a.id, val, a.name, { cls: 'vc-cap3' }),
            { tip: a.summary || '', spec: this.spec(v, a.id, a.name, val >= 4 || (val > 0 && general.includes(a.id))) });
        }).join('')}
      </div>`;
    };
    return `
      ${cr.stepHeader('Abilities',
        '"Whatever they learned while they breathed, they have had the nights since to practise."',
        `Rank Talents, Skills and Knowledges, then spend <strong>${pools.primary} / ${pools.secondary} / ${pools.tertiary}</strong> dots. None above 3 here: a fourth or fifth dot costs ${cost} freebie points each, like any dot past the allotment. <span class="page-ref">V20 p. 84</span>`)}
      <div class="step-section">
        <div class="step-section-title">Category Priority</div>
        ${cr.renderPrioritySorter(this.ABIL_CATS.map(x => x[0]), c.ability_priority, 'ability_priority', pools)}
      </div>
      <div class="step-section">
        <div class="step-section-title">Allocate Dots</div>
        <div class="mortal-attr-grid">${this.ABIL_CATS.map(group).join('')}</div>
        ${sec.above3 ? `<p class="step-note">${sec.above3} ${sec.above3 === 1 ? 'dot' : 'dots'} above 3, paid from freebie points.</p>` : ''}
      </div>`;
  },

  // ── Shared with Free Edit (js/vampire-sheet.js) ────────────────────────────
  // row(name, dotsHTML, { tip, extra }): the page's own row markup
  disciplineRowsHTML(v, row) {
    const R = this.R(), max = this.maxDots(v), clanD = R.clanDisciplines(v);
    VampireUI.v = v;   // the blood magic controls read it
    const order = [...clanD, ...Object.keys(v.disciplines || {}).filter(d => !clanD.includes(d))];
    return order.map(id => {
      const d = VampireUI.find('DISCIPLINES', id); if (!d) return '';
      const r = v.disciplines?.[id] || 0;
      const elder = (d.levels || []).filter(l => l.level >= 6 && l.level <= r);
      return `<div class="vc-disc">
        ${row(`${escHtml(d.name)}${R.inClan(v, id) ? ' <span class="secondary-badge vc-clan-badge">Clan</span>' : ''}`, this.dots('disciplines.' + id, r, d.name, { max }),
          { tip: d.summary || '', extra: clanD.includes(id) ? '' : `<button type="button" class="btn-remove-secondary" data-drop-disc="${id}" title="Remove ${escHtml(d.name)}" aria-label="Remove ${escHtml(d.name)}">×</button>` })}
        ${elder.length ? `<div class="vp-elder"><span class="vp-small">Elder powers (one per dot above 5):</span>${elder.map(l => `<label class="setting-check"><input type="checkbox" data-elder="${id}" value="${escHtml(l.name)}"${(v.elder?.[id] || []).includes(l.name) ? ' checked' : ''}> ${l.level} · ${escHtml(l.name)}</label>`).join('')}</div>` : ''}
        ${R.BLOOD_MAGIC.includes(id) && r > 0 ? VampireUI.magicEditHTML(id, r) : ''}
      </div>`;
    }).join('');
  },
  disciplineAddHTML(v, price = '') {
    const clanD = this.R().clanDisciplines(v);
    const others = V20.DISCIPLINES.filter(d => !clanD.includes(d.id) && (v.disciplines || {})[d.id] === undefined);
    return `<div class="secondary-ability-adder"><select class="secondary-ability-select" data-add-disc aria-label="Add a Discipline"><option value="">+ Add a Discipline${price}…</option>${others.map(d => `<option value="${d.id}">${escHtml(d.name)}</option>`).join('')}</select></div>`;
  },
  meritPickerHTML(v, kind) {
    const list = V20.MERITS_FLAWS.filter(x => x.kind === kind), chosen = v[kind + 's'] || [];
    const cats = [...new Set(list.map(x => x.category))];
    return `<div class="vp-mf">${chosen.map(id => { const x = list.find(y => y.id === id); return x ? `<span class="vp-chip" title="${escHtml(x.summary || '')}">${escHtml(x.name)} (${x.cost}) <button type="button" data-drop-mf="${kind}:${id}" aria-label="Remove ${escHtml(x.name)}">✕</button></span>` : ''; }).join('') || '<span class="vc-none">None yet.</span>'}</div>
      <div class="secondary-ability-adder"><select class="secondary-ability-select" data-add-mf="${kind}" aria-label="Add a ${kind}"><option value="">+ ${kind === 'merit' ? 'Merit' : 'Flaw'}…</option>${cats.map(cat => `<optgroup label="${escHtml(cat)}">${list.filter(x => x.category === cat && !chosen.includes(x.id)).map(x => `<option value="${x.id}">${escHtml(x.name)} (${x.cost})</option>`).join('')}</optgroup>`).join('')}</select></div>`;
  },

  // ── Step IV · Advantages ──────────────────────────────────────────────────
  renderAdvantages(cr) {
    const c = cr.char, v = c.vampire, R = this.R(), C = V20.CREATION, F = C.freebie_points.costs_per_dot;
    const s = this.creation(cr).sections, max = this.maxDots(v);
    // Disciplines
    const discRows = this.disciplineRowsHTML(v, (name, dotsHTML, o) => this.row(name, dotsHTML, o));
    const discAdd = this.disciplineAddHTML(v, ` (${F.discipline} freebie points a dot)`);
    const discFree = Math.min(3, s.disciplines.inClan);
    // Backgrounds
    const bgRows = V20.BACKGROUNDS.map(b => this.row(escHtml(b.name), this.dots('backgrounds.' + b.id, v.backgrounds?.[b.id] || 0, b.name), { tip: b.summary || '' })).join('');
    // Virtues and morality
    const m = R.morality(v);
    const paths = [{ id: 'humanity', name: 'Humanity' }, ...V20.PATHS.map(p => ({ id: p.id, name: p.name }))];
    const virtueRows = m.virtues.map(k => this.row(VampireUI.cap(k), this.dots('virtues.' + k, v.virtues?.[k] || 0, VampireUI.cap(k), { min: R.virtueStart(k) }))).join('');
    const d = R.derived(v);
    return `
      ${cr.stepHeader('Advantages',
        '"What the blood gives, what the world still owes them, and what holds the Beast back."',
        `Spend <strong>3</strong> dots on ${R.isCaitiff(v) ? 'any Disciplines' : 'Clan Disciplines'}, <strong>5</strong> on Backgrounds and <strong>7</strong> on Virtues. More cost freebie points: a Discipline ${F.discipline} a dot, a Background ${F.background}, a Virtue ${F.virtue}. <span class="page-ref">V20 pp. 85–86</span>`)}
      <div class="step-section">
        <div class="step-section-title">Disciplines ${cr._mortalPoolCounter('', discFree, 3, 0)}</div>
        ${s.disciplines.spent - discFree > 0 ? `<p class="step-note">${s.disciplines.spent - discFree} more ${s.disciplines.spent - discFree === 1 ? 'dot' : 'dots'} paid from freebie points.</p>` : ''}
        <div class="vc-list">${discRows}</div>
        ${discAdd}
      </div>
      <div class="step-section">
        <div class="step-section-title">Backgrounds ${cr._mortalPoolCounter('', s.backgrounds.spent, 5, F.background)}</div>
        <p class="step-note">The Generation Background lowers the Generation from 13th, one step a dot: now ${R.generation(v)}th.</p>
        ${cr._listSearchHTML('vbgs', '#vc-bgs', '.attr-row', 'backgrounds')}
        <div class="vc-grid2" id="vc-bgs">${bgRows}</div>
      </div>
      <div class="step-section">
        <div class="step-section-title">Virtues ${cr._mortalPoolCounter('', s.virtues.spent, 7, F.virtue)}</div>
        <div class="form-group vc-morality">
          <label for="vc-morality">Humanity, or a Path of Enlightenment</label>
          <select id="vc-morality" data-vselect="morality">${paths.map(p => `<option value="${p.id}"${p.id === m.id ? ' selected' : ''}>${escHtml(p.name)}</option>`).join('')}</select>
        </div>
        <div class="vc-grid3">${virtueRows}</div>
        <p class="step-note">From the Virtues: ${escHtml(m.name)} ${d.morality}, Willpower ${d.willpower}. Raise them with freebie points in Step V.</p>
      </div>`;
  },

  // ── Step V · Finishing Touches ────────────────────────────────────────────
  renderFinishing(cr) {
    const c = cr.char, v = c.vampire, R = this.R(), F = V20.CREATION.freebie_points.costs_per_dot;
    const cre = this.creation(cr), s = cre.sections, f = cre.freebies;
    const m = R.morality(v), d = R.derived(v);
    const mor = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    const wp = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    const lines = this.breakdownLines(cr);
    const summary = `<div class="vc-fb-lines">${lines.length ? lines.map(l => `<div class="fin-row"><span class="fin-row-label">${escHtml(l.label)}</span><span class="fin-row-cost${l.cost < 0 ? ' fin-bonus' : ''}">${l.cost < 0 ? `+${-l.cost}` : `−${l.cost}`}</span></div>`).join('')
      : '<div class="fin-row fin-row-empty">No freebie points spent yet.</div>'}</div>`;
    const text = (k, label, rows = 3) => `<div class="form-group"><label for="vc-${k}">${label}</label><textarea id="vc-${k}" data-vtext="${k}" rows="${rows}" maxlength="4000">${escHtml(v[k] || '')}</textarea></div>`;
    return `
      ${cr.stepHeader('Finishing Touches',
        '"The last nights of the old life, and the first of the long one."',
        `You have <strong>${f.base}</strong> freebie points${f.bonus ? `, plus ${f.bonus} from Flaws` : ''}. Anything raised past its allotment in the earlier steps is already counted here; raise ${escHtml(m.name)} and Willpower below, and take Merits and Flaws (Flaws give back up to 7 points). <span class="page-ref">V20 p. 86</span>`)}
      ${cr._fbBankHTML(f.available, f.left)}
      ${cr._fbDetails({ title: 'Where the points went', costId: 'vc-cost-summary', hint: `${f.spent} of ${f.available}`, open: true, body: summary })}
      ${cr._fbDetails({ title: `${escHtml(m.name)} and Willpower`, costId: 'vc-cost-mw', hint: `${F.humanity_or_path} and ${F.willpower} points a dot`, open: true,
        note: `From the Virtues: ${escHtml(m.name)} ${d.morality}, Willpower ${d.willpower}. Dots above those cost freebie points.`,
        body: `<div class="vc-grid2">
          ${this.row(escHtml(m.name), this.dots('morality_rating', mor, m.name, { max: 10, min: d.morality }))}
          ${this.row('Willpower', this.dots('willpower', wp, 'Willpower', { max: 10, min: Math.max(1, d.willpower) }))}
        </div>` })}
      ${cr._fbDetails({ title: 'Merits', costId: 'vc-cost-merits', hint: `cost freebie points · <span class="page-ref">V20 pp. 479–496</span>`, open: (v.merits || []).length > 0, body: this.meritPickerHTML(v, 'merit') })}
      ${cr._fbDetails({ title: 'Flaws', costId: 'vc-cost-flaws', hint: `give up to 7 points back${s.merits.flaws > s.merits.flawBonus ? ` (${s.merits.flawBonus} count)` : ''}`, open: (v.flaws || []).length > 0, body: this.meritPickerHTML(v, 'flaw') })}
      <div class="summary-section" style="margin-top:1.5rem">
        <div class="summary-section-title">Description &amp; Notes</div>
        ${text('image', 'Image')}${text('roleplaying', 'Roleplaying notes')}${text('history', 'History')}${text('haven', 'Haven', 2)}${text('equipment', 'Equipment', 2)}
      </div>
      <p class="step-note">${R.generation(v)}th Generation · Blood Pool ${R.blood(v).max ?? '—'}${R.blood(v).perTurn ? `, ${R.blood(v).perTurn} a turn` : ''} · Traits up to ${R.blood(v).maxTrait}.</p>`;
  },

  // ── Listeners ─────────────────────────────────────────────────────────────
  attach(cr, content) {
    const c = cr.char;
    this.bindTraits(content, c, soft => { if (!soft) cr.renderStep({ scroll: false }); cr.updateFreebieDisplay(); });
    content.addEventListener('click', e => {
      const clanCard = e.target.closest('[data-vclan]');
      if (clanCard) { this.setClan(c.vampire, clanCard.dataset.vclan); cr.renderStep({ scroll: false }); cr.updateFreebieDisplay(); return; }
      const nd = e.target.closest('[data-vnd]');
      if (nd) { const k = nd.dataset.vnd; c.vampire[k] = c.vampire[k] === nd.dataset.id ? '' : nd.dataset.id; cr.renderStep({ scroll: false }); cr.updateFreebieDisplay(); }
    });
    content.addEventListener('input', e => {
      const el = e.target;
      if (el.id === 'f-name') c.name = el.value;
      else if (el.id === 'f-player') c.player = el.value;
      else if (el.id === 'f-chronicle') c.chronicle = el.value;
    });
  },
  // Every trait control on a vampire page (the creator, Free Edit): dots, text,
  // specialties, selects, and VampireUI's blood magic, Merits and Flaws.
  // onChange(soft): soft when only the totals need drawing again.
  bindTraits(content, c, onChange) {
    VampireUI.v = c.vampire;   // VampireUI's controls read these two
    VampireUI.char = c;
    const rootId = content.id;
    const clickDot = dot => {
      const wrap = dot.closest('[data-vdot]'); if (!wrap || wrap.classList.contains('readonly')) return;
      const path = wrap.dataset.vdot, min = +wrap.dataset.min || 0, want = +dot.dataset.val;
      const cur = wrap.querySelectorAll('.dot.filled').length;
      VampireUI.setPath(path, Math.max(min, want === cur ? want - 1 : want));
      onChange(false);
      document.querySelector(`#${rootId} [data-vdot="${CSS.escape(path)}"] .dot[data-val="${Math.max(1, Math.min(want, +wrap.dataset.max))}"]`)?.focus({ preventScroll: true });
    };
    content.addEventListener('click', e => { const dot = e.target.closest('[data-vdot] .dot'); if (dot) clickDot(dot); });
    content.addEventListener('keydown', e => {
      const dot = e.target.closest('[data-vdot] .dot');
      if (dot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); clickDot(dot); }
    });
    content.addEventListener('input', e => {
      const el = e.target, v = c.vampire;
      if (el.dataset.vtext) v[el.dataset.vtext] = el.value;
      else if (el.dataset.vspec) { v.specialties = v.specialties || {}; if (el.value.trim()) v.specialties[el.dataset.vspec] = el.value; else delete v.specialties[el.dataset.vspec]; }
    });
    content.addEventListener('change', e => {
      const el = e.target, v = c.vampire;
      if (!el.dataset.vselect) return;
      if (el.dataset.vselect === 'clan') this.setClan(v, el.value);
      else if (el.dataset.vselect === 'morality') {
        v.morality = el.value;
        const m = this.R().morality(v);
        for (const x of m.virtues) if (v.virtues[x] === undefined) v.virtues[x] = this.R().virtueStart(x);
        for (const x of Object.keys(v.virtues)) if (!m.virtues.includes(x)) delete v.virtues[x];
        delete v.morality_rating;
      } else v[el.dataset.vselect] = el.value;
      const id = el.id;
      onChange(false);
      if (id) document.getElementById(id)?.focus({ preventScroll: true });
    });
    VampireUI.bindControls(content, ({ rerender = true } = {}) => onChange(!rerender));
  },
  // A new clan: its Disciplines show, and Appearance follows it
  setClan(v, id) {
    const R = this.R();
    v.clan = id;
    v.disciplines = v.disciplines || {};
    for (const d of R.clanDisciplines(v)) if (v.disciplines[d] === undefined) v.disciplines[d] = 0;
    for (const [d, r] of Object.entries(v.disciplines)) if (!r && !R.inClan(v, d)) delete v.disciplines[d];
    v.attrs = v.attrs || {};
    if (R.noAppearance(v)) v.attrs.appearance = 0; else if (!v.attrs.appearance) v.attrs.appearance = 1;
  },
};
