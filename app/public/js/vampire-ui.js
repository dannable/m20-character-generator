/* ═══════════════════════════════════════════════════════════════════════════
   VampireUI — V20 vampires (NPC-VAMPIRE-PLAN-2026-12-14, phase 4)

   A vampire's page (an NPC's, or since phase 5 a player's): its sheet, and
   an editor in one of two modes.
   - Guided: V20 creation step by step (pp. 79–86). Free dots and freebie
     points are counted as you go (the best priority order is found for you);
     an older vampire is a neonate plus experience, priced at p. 124 costs.
   - Free Build: every trait on one page, no budgets; the same counts are
     shown for reference.
   A player's vampire is a draft while it is created (no experience step:
   its experience is earned, xp_earned). Finishing takes the creation
   snapshot; after that, raising traits costs experience, and in a chronicle
   the changes go to the Storyteller for approval (server/vampire.js locks
   the rest). Traits live in the `vampire` column (see js/vampire-rules.js);
   the V20 catalogue (js/data-vampire.js) loads the first time it's needed.
   ═══════════════════════════════════════════════════════════════════════════ */
const VampireUI = {
  DATA_URL: '/js/data-vampire.js?v=1',
  _loading: null,
  STEPS: [
    ['concept', 'Concept'], ['attributes', 'Attributes'], ['abilities', 'Abilities'], ['advantages', 'Advantages'],
    ['freebies', 'Freebies'], ['experience', 'Experience'], ['details', 'Details'],
  ],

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
    const pc = !!ctx.player;
    const where = pc ? (ctx.joinCode ? ` for <strong>${escHtml(ctx.chronicleName || 'the chronicle')}</strong>: its rules apply` : ', stand-alone')
      : ctx.chronicleId ? ` for <strong>${escHtml(ctx.chronicleName || 'this chronicle')}</strong>` : ' for your NPC library';
    App.showModal(pc ? 'A new vampire' : 'New vampire', `
      <p class="settings-hint" style="margin-bottom:.8rem">A V20 vampire${where}.</p>
      <div class="form-group"><label class="form-label" for="vp-new-name">Name</label>
        <input id="vp-new-name" class="form-input" maxlength="120" placeholder="Who were they, before?"></div>
      <div class="form-group"><label class="form-label" for="vp-new-clan">Clan</label>
        <select id="vp-new-clan" class="form-input">${groups}</select></div>
      <fieldset class="npc-range-choice"><legend class="form-label">How to build it</legend>
        <label class="setting-check"><input type="radio" name="vp-mode" value="guided" checked> <span><strong>Guided</strong>: V20 creation step by step, with the free dots and freebie points counted${pc ? '' : ', then experience for an older vampire'}</span></label>
        ${ctx.noFree ? '<p class="form-hint">This chronicle builds characters step by step, with guided creation.</p>'
          : '<label class="setting-check"><input type="radio" name="vp-mode" value="free"> <span><strong>Free Build</strong>: set every trait directly, no budgets</span></label>'}
      </fieldset>`, async () => {
      const name = $('#vp-new-name').value.trim();
      if (!name) { toast('Give them a name first.', 'error'); return; }
      const mode = $('#modal-body input[name="vp-mode"]:checked').value;
      // Guided: the creator, like every kind built step by step
      if (mode === 'guided') {
        App.closeModal();
        App.newCharacterOfType('vampire', { name, clan: $('#vp-new-clan').value,
          ...(pc ? {} : { npc: { chronicleId: ctx.chronicleId || null, chronicleName: ctx.chronicleName || '' } }) });
        return;
      }
      const v = this.R().blank($('#vp-new-clan').value);
      v.mode = mode;
      if (v.mode === 'guided') v.step = 'concept';
      const btn = $('#modal-confirm'); btn.disabled = true;
      try {
        const body = pc ? { name, character_type: 'vampire', is_draft: 1, vampire: v }
          : { name, character_type: 'vampire', is_npc: 1, is_draft: 0, vampire: v };
        if (pc && ctx.joinCode) body.join_code = ctx.joinCode;
        if (!pc && ctx.chronicleId) body.npc_chronicle_id = ctx.chronicleId;
        const ch = await API.create(body);
        if (typeof ch.vampire === 'string') { try { ch.vampire = JSON.parse(ch.vampire); } catch { ch.vampire = v; } }
        if (pc && ctx.noFree) ch.chronicle_rules = { allowFreeBuild: false };
        App.closeModal(); toast(`${name} created`);
        this.open(ch.id, { edit: true, char: ch, chronicleId: pc ? null : ctx.chronicleId || null });
      } catch (e) { toast(e.body?.error || e.message || 'Could not create the vampire', 'error'); btn.disabled = false; }
    }, 'Create');
    $('#vp-new-clan').value = 'brujah';
    setTimeout(() => $('#vp-new-name')?.focus(), 50);
  },

  // A player's Free Build (asked in the build-mode dialog, like every kind)
  async startFree({ name, player = true, joinCode = null } = {}) {
    try { await this.data(); } catch (e) { toast(e.message, 'error'); return; }
    const v = this.R().blank('brujah'); v.mode = 'free';
    const body = { name, character_type: 'vampire', is_draft: 1, vampire: v };
    if (joinCode) body.join_code = joinCode;
    const btn = $('#modal-confirm'); if (btn) btn.disabled = true;
    try {
      const ch = await API.create(body);
      if (typeof ch.vampire === 'string') { try { ch.vampire = JSON.parse(ch.vampire); } catch { ch.vampire = v; } }
      App.closeModal(); toast(`${name} created`);
      this.open(ch.id, { edit: true, char: ch });
    } catch (e) { toast(e.body?.error || e.message || 'Could not create the vampire', 'error'); if (btn) btn.disabled = false; }
  },

  // ── Open ───────────────────────────────────────────────────────────────────
  async open(id, { edit = false, char = null, chronicleId = null, mayEdit = false } = {}) {
    let ch = char;
    try { [ch] = await Promise.all([ch ? Promise.resolve(ch) : API.get(id), this.data()]); }
    catch { toast('Could not load the vampire', 'error'); return; }
    if (typeof ch.vampire === 'string') { try { ch.vampire = JSON.parse(ch.vampire); } catch { ch.vampire = null; } }
    if (mayEdit) ch._may_edit = true;
    if (edit && VampireCreator.inCreator(ch) && (!App.currentUser || ch.user_id === App.currentUser.id || App.currentUser.role === 'admin' || mayEdit)) {
      App.openVampireCreator(ch); return;
    }
    this.char = ch;
    this.v = JSON.parse(JSON.stringify(ch.vampire || this.R().blank('')));
    this.fromChronicle = chronicleId || (ch.is_npc && !ch.npc_template && ch.chronicle_id) || null;
    this.editing = edit && this.mayEdit();
    this._dirty = false;
    App.currentCharId = id;
    App.showPage('vampire');
    App.trackRecentView?.(id);
    this.render();
  },
  mayEdit() { const ch = this.char; return !!App.currentUser && (ch.user_id === App.currentUser.id || App.currentUser.role === 'admin' || !!ch._may_edit); },
  // A player's character (not an NPC)
  pc() { return !this.char.is_npc; },
  // Still being created
  creating() { return this.pc() && !!this.char.is_draft; },
  // The chronicle's Storyteller or an admin, who may change anything
  privileged() { const ch = this.char; return App.currentUser?.role === 'admin' || (!!ch._may_edit && ch.user_id !== App.currentUser?.id); },
  // Created: raising traits costs experience, and the rest is set
  advancing() { return this.pc() && !this.char.is_draft && !this.privileged(); },
  // A player in a chronicle: changes go to the Storyteller rather than saving
  proposing() { return this.advancing() && !!this.char.chronicle_id; },
  xpEarned() { return Number(this.char.xp_earned) || 0; },
  steps() { return this.pc() ? this.STEPS.filter(s => s[0] !== 'experience') : this.STEPS; },

  render() {
    const ch = this.char, host = $('#vampire-content'), pc = this.pc();
    const where = pc ? (ch.is_draft ? 'Being created' : ch.chronicle_name || (ch.chronicle_id ? 'In a chronicle' : 'Stand-alone'))
      : ch.npc_template ? 'Template' : ch.chronicle_id ? 'Chronicle NPC' : 'In your library';
    const clan = this.R().clan(this.v);
    const owner = ch.user_id === App.currentUser?.id;
    // Experience: a stand-alone player keeps their own; in a chronicle the Storyteller awards it
    const mayAward = pc && !ch.is_draft && (this.privileged() || (owner && !ch.chronicle_id));
    const pending = pc && ch.pending_edit && ch.pending_edit.status === 'pending';
    const editLabel = this.creating() ? 'Continue creating' : this.advancing() ? 'Spend experience' : 'Edit';
    const back = this.fromChronicle ? '← Chronicle' : pc ? '← Characters' : '← NPCs';
    const tools = !this.mayEdit() ? '' : this.editing
      ? (this.proposing()
        ? `<button type="button" class="btn-ghost btn-sm" id="vp-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" id="vp-send"${this._dirty ? '' : ' disabled'}>Send to Storyteller</button>`
        : `<button type="button" class="btn-primary btn-sm" id="vp-done">Done</button>`)
      : `<button type="button" class="btn-secondary btn-sm" id="vp-edit"${pending && this.proposing() ? ' disabled title="Waiting for your Storyteller"' : ''}>${editLabel}</button>
         ${mayAward ? '<button type="button" class="btn-ghost btn-sm" id="vp-award">Add experience</button>' : ''}
         ${!ch.is_draft && (owner || App.currentUser?.role === 'admin') ? `<a class="btn-ghost btn-sm" id="vp-pdf" href="/api/export/pdf/${ch.id}" download>PDF</a>` : ''}
         ${pc ? '' : `<button type="button" class="btn-ghost btn-sm" id="vp-copy">Copy to chronicle…</button>
           ${!ch.npc_template ? '<button type="button" class="btn-ghost btn-sm" id="vp-astpl">Save as template</button>' : ''}`}
         ${owner || !pc ? '<button type="button" class="btn-ghost btn-sm" id="vp-delete">Delete</button>' : ''}`;
    host.innerHTML = `
      <div class="vp-page vp-theme npc-page${this.editing ? ' editing' : ''}" data-clan="${escHtml(this.v.clan || '')}" style="--clan-accent:${this.accent(this.v.clan)}">
        <div class="npc-toolbar">
          <button type="button" class="btn-ghost btn-sm" id="vp-back">${back}</button>
          <span class="npc-where">${escHtml(where)} · Vampire${clan ? ' · ' + escHtml(clan.name) : ''}</span>
          <span class="npc-toolbar-gap"></span>
          <span class="vp-saved" id="vp-saved" aria-live="polite"></span>
          ${tools}
        </div>
        ${pending ? `<p class="vp-pending" role="status">${this.privileged() ? 'The player has sent changes for your approval: see the chronicle’s pending edits.' : 'Your changes are with your Storyteller, waiting for approval.'}</p>` : ''}
        ${this.editing ? this.editorHTML() : `<article class="vp-sheet" aria-label="Character sheet">${this.sheetHTML()}</article>`}
      </div>`;
    $('#vp-back').onclick = () => this.fromChronicle ? Chronicle.showDetail(this.fromChronicle) : pc ? App.showDashboard() : NpcUI.showLibrary();
    $('#vp-edit') && ($('#vp-edit').onclick = () => {
      if (VampireCreator.inCreator({ ...this.char, vampire: this.v })) { App.openVampireCreator({ ...this.char, vampire: this.v }); return; }
      this.editing = true; this._dirty = false; this.render(); window.scrollTo(0, 0);
    });
    $('#vp-done') && ($('#vp-done').onclick = async () => { if (await this.save()) { this.editing = false; this.render(); } });
    $('#vp-send') && ($('#vp-send').onclick = () => this.propose());
    $('#vp-cancel') && ($('#vp-cancel').onclick = () => { this.v = JSON.parse(JSON.stringify(this.char.vampire || {})); this.editing = false; this._dirty = false; this.render(); });
    $('#vp-award') && ($('#vp-award').onclick = () => this.award());
    $('#vp-copy') && ($('#vp-copy').onclick = () => NpcUI.copyToChronicle(ch.id, ch.name));
    $('#vp-astpl') && ($('#vp-astpl').onclick = () => NpcUI.saveAsTemplate(ch.id));
    $('#vp-delete') && ($('#vp-delete').onclick = () => pc ? this.removePC() : NpcUI.remove(ch));
    $$('#vampire-content [data-codex]').forEach(b => b.addEventListener('click', () => CodexPanel.open(b.dataset.codex, b)));
    if (this.editing) this.bindEditor();
  },

  // ── Dots ───────────────────────────────────────────────────────────────────
  dotsView(val, max = 5) {
    val = val || 0; max = Math.max(max, val);
    return `<span class="vp-dots-view" aria-label="${val}">${Array.from({ length: max }, (_, i) => `<span class="vp-dot${i < val ? ' on' : ''}"></span>`).join('')}</span>`;
  },
  dots(path, val, label, { max = 5, min = 0, locked = false } = {}) {
    val = val || 0; max = Math.max(max, val);
    return `<span class="vp-dots${max > 7 ? ' long' : ''}" role="group" aria-label="${escHtml(label)}: ${val}">${Array.from({ length: max }, (_, i) =>
      `<button type="button" class="vp-dot${i < val ? ' on' : ''}" data-dot="${escHtml(path)}" data-val="${i + 1}" data-min="${min}"${locked ? ' disabled' : ''}
        aria-label="${escHtml(label)} ${i + 1}" aria-pressed="${i < val}"></button>`).join('')}</span>`;
  },
  link(id, text) { return `<button type="button" class="vp-link" data-codex="${escHtml(id)}">${escHtml(text)}</button>`; },

  // ── The sheet ──────────────────────────────────────────────────────────────
  sheetHTML() {
    const v = this.v, R = this.R(), ch = this.char;
    const clan = R.clan(v), b = R.blood(v), m = R.morality(v), d = R.derived(v);
    const mor = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    const wp = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    const row = (label, val) => val ? `<div class="vp-id-row"><dt>${escHtml(label)}</dt><dd>${val}</dd></div>` : '';
    const trait = (label, val, max = 5, spec = '') => `<div class="vp-trait"><span class="vp-trait-name">${label}${spec ? ` <span class="vp-spec">(${escHtml(spec)})</span>` : ''}</span>${this.dotsView(val, max)}</div>`;
    const attrCol = (cat, title) => `<div class="vp-col"><h4>${title}</h4>${R.ATTRS[cat].map(a => trait(this.cap(a), v.attrs[a], Math.max(5, b.maxTrait), v.specialties?.[a])).join('')}</div>`;
    const abilCol = (cat, title) => {
      const list = V20.ABILITIES.filter(a => a.category === cat && (v.abilities[a.id] || 0) > 0);
      return `<div class="vp-col"><h4>${title}</h4>${list.length ? list.map(a => trait(this.link(`ability:${a.id.replace(/_/g, '-')}`, a.name), v.abilities[a.id], 5, v.specialties?.[a.id])).join('') : '<p class="vp-none">None</p>'}</div>`;
    };
    const discs = Object.entries(v.disciplines || {}).filter(([, r]) => r > 0);
    const discHTML = discs.length ? discs.map(([id, r]) => {
      const d = this.find('DISCIPLINES', id);
      const powers = (d?.levels || []).filter(l => l.level <= Math.min(r, 5) || (l.level > 5 && (v.elder?.[id] || []).includes(l.name)));
      const magic = R.BLOOD_MAGIC.includes(id) ? this.magicSheetHTML(id, r) : '';
      return `<div class="vp-disc">${trait(this.link(`discipline:${id}`, d?.name || id), r, Math.max(5, b.maxTrait))}
        ${powers.length ? `<ul class="vp-powers">${powers.map(l => `<li><span class="vp-power-lvl">${l.level}</span> ${escHtml(l.name)}</li>`).join('')}</ul>` : ''}${magic}</div>`;
    }).join('') : '<p class="vp-none">None</p>';
    const bgs = Object.entries(v.backgrounds || {}).filter(([, r]) => r > 0);
    const mf = (ids, kind) => ids.map(id => R.merit(id)).filter(Boolean).map(x => `<li>${this.link(`${kind}:v20-${x.id}`, x.name)} <span class="vp-cost">${x.cost}</span></li>`).join('');
    const bearing = (m.id === 'humanity' ? V20.HUMANITY : this.find('PATHS', m.id))?.bearing;
    const xp = R.xpSince(v).total;
    const age = v.age ? R.ages().find(a => a.id === v.age) : null;
    return `
      <header class="vp-sheet-head">
        <div><h2 class="vp-name">${escHtml(ch.name)}</h2>
          <p class="vp-sub">${clan ? this.link(`clan:${clan.id}`, clan.name) : 'No clan yet'} · ${R.generation(v)}th Generation${age ? ` · ${escHtml(age.name)}` : ''}${v.sect ? ` · ${this.link(`sect:${v.sect}`, this.name('SECTS', v.sect))}` : ''}</p></div>
      </header>
      <dl class="vp-id">
        ${row('Concept', escHtml(v.concept || ''))}${row('Nature', v.nature ? this.link(`archetype:${v.nature}`, this.name('ARCHETYPES', v.nature)) : '')}
        ${row('Demeanor', v.demeanor ? this.link(`archetype:${v.demeanor}`, this.name('ARCHETYPES', v.demeanor)) : '')}${row('Sire', escHtml(v.sire || ''))}
        ${row('Haven', escHtml(v.haven || ''))}
      </dl>
      <section class="vp-band"><h3 class="vp-band-h">Attributes</h3><div class="vp-cols">${attrCol('physical', 'Physical')}${attrCol('social', 'Social')}${attrCol('mental', 'Mental')}</div></section>
      <section class="vp-band"><h3 class="vp-band-h">Abilities</h3><div class="vp-cols">${abilCol('talent', 'Talents')}${abilCol('skill', 'Skills')}${abilCol('knowledge', 'Knowledges')}</div></section>
      <section class="vp-band"><h3 class="vp-band-h">Advantages</h3><div class="vp-cols">
        <div class="vp-col"><h4>Disciplines</h4>${discHTML}</div>
        <div class="vp-col"><h4>Backgrounds</h4>${bgs.length ? bgs.map(([id, r]) => trait(escHtml(this.name('BACKGROUNDS', id) || id), r)).join('') : '<p class="vp-none">None</p>'}</div>
        <div class="vp-col"><h4>Virtues</h4>${m.virtues.map(k => trait(this.cap(k), v.virtues?.[k] || 0)).join('')}</div>
      </div></section>
      <section class="vp-band vp-band-split">
        <div class="vp-col"><h4>${m.path ? this.link(`morality:${m.id}`, m.name) : this.link('morality:humanity', 'Humanity')}</h4>${this.dotsView(mor, 10)}
          ${bearing ? `<p class="vp-small">Bearing: ${escHtml(bearing.name)}${bearing.affects ? ` (${escHtml(bearing.affects)})` : ''}</p>` : ''}</div>
        <div class="vp-col"><h4>Willpower</h4>${this.dotsView(wp, 10)}</div>
        <div class="vp-col"><h4>Blood Pool</h4><p class="vp-big">${b.max ?? '—'}</p><p class="vp-small">${b.perTurn ? `${b.perTurn} per turn · ` : ''}Traits up to ${b.maxTrait}</p></div>
        <div class="vp-col"><h4>Health</h4><ol class="vp-health">${['Bruised', 'Hurt −1', 'Injured −1', 'Wounded −2', 'Mauled −2', 'Crippled −5', 'Incapacitated'].map(h => `<li>${h}</li>`).join('')}</ol></div>
      </section>
      ${(v.merits?.length || v.flaws?.length) ? `<section class="vp-band vp-band-split"><div class="vp-col"><h4>Merits</h4><ul class="vp-list">${mf(v.merits || [], 'merit') || '<li class="vp-none">None</li>'}</ul></div>
        <div class="vp-col"><h4>Flaws</h4><ul class="vp-list">${mf(v.flaws || [], 'flaw') || '<li class="vp-none">None</li>'}</ul></div></section>` : ''}
      ${clan?.weakness ? `<section class="vp-band"><h3 class="vp-band-h">Clan weakness</h3><p>${escHtml(clan.weakness.summary || '')}</p>${clan.weakness.effect ? `<p class="vp-small">${escHtml(clan.weakness.effect)}</p>` : ''}</section>` : ''}
      ${['image', 'roleplaying', 'history', 'equipment'].filter(k => v[k]).map(k => `<section class="vp-band"><h3 class="vp-band-h">${{ image: 'Image', roleplaying: 'Roleplaying notes', history: 'History', equipment: 'Equipment' }[k]}</h3><p class="vp-prose">${escHtml(v[k])}</p></section>`).join('')}
      ${this.pc() ? (ch.is_draft ? '<p class="vp-small vp-xp-note">Still being created.</p>'
        : `<p class="vp-small vp-xp-note">Experience: ${this.xpEarned()} earned, ${xp} spent, ${this.xpEarned() - xp} to spend.</p>`)
        : xp || v.xp_granted ? `<p class="vp-small vp-xp-note">Experience since creation: ${xp}${v.xp_granted ? ` of ${v.xp_granted}` : ''} XP.</p>` : ''}
      <p class="npc-block-src">V20 Core Rulebook${clan?.page ? ` · ${escHtml(clan.name)} p. ${clan.page}` : ''}</p>`;
  },
  magicSheetHTML(id, rating) {
    const v = this.v, bm = (V20.BLOOD_MAGIC || []).find(x => x.id === id); if (!bm) return '';
    const p = v.primary?.[id] ? bm.paths.find(x => x.id === v.primary[id]) : null;
    const sec = (v.paths || []).filter(x => x.discipline === id);
    const rit = (v.rituals || []).filter(x => x.discipline === id).map(r => bm.rituals.find(x => x.id === r.id)).filter(Boolean);
    return `<div class="vp-magic">
      ${p ? `<div class="vp-trait vp-path"><span class="vp-trait-name">${this.link(`bloodpath:${id}-${p.id}`, p.name)} <span class="vp-spec">(primary)</span></span>${this.dotsView(Math.min(5, rating))}</div>` : ''}
      ${sec.map(s => { const x = bm.paths.find(y => y.id === s.id); return x ? `<div class="vp-trait vp-path"><span class="vp-trait-name">${this.link(`bloodpath:${id}-${x.id}`, x.name)}</span>${this.dotsView(s.rating)}</div>` : ''; }).join('')}
      ${rit.length ? `<p class="vp-small">Rituals: ${rit.map(r => `${this.link(`ritual:${id}-${r.id}`, r.name)}${r.level ? ` (${r.level})` : ''}`).join(', ')}</p>` : ''}</div>`;
  },

  // ── The editor ─────────────────────────────────────────────────────────────
  // Step by step: guided creation (a player's vampire only while it's created)
  guided() { return this.v.mode !== 'free' && !(this.pc() && !this.char.is_draft); },
  step() { return this.steps().some(s => s[0] === this.v.step) ? this.v.step : 'concept'; },
  // Set once a player's vampire is created: clan, Backgrounds, Merits and Flaws, the Path…
  locked() { return this.advancing(); },
  editorHTML() {
    const guided = this.guided(), STEPS = this.steps();
    const steps = guided ? STEPS : [];
    const cur = this.step();
    const show = id => !guided || id === cur;
    const body = [
      show('concept') && this.secConcept(),
      show('attributes') && this.secAttributes(),
      show('abilities') && this.secAbilities(),
      show('advantages') && this.secDisciplines() + this.secBackgrounds() + this.secVirtues(),
      show('freebies') && (guided ? this.secFreebiesIntro() : '') + this.secMerits() + (guided ? '' : this.secMorality()),
      guided && !this.pc() && show('experience') && this.secExperience(),
      show('details') && this.secDetails(),
    ].filter(Boolean).join('');
    const i = STEPS.findIndex(s => s[0] === cur);
    const noFree = this.creating() && this.char.chronicle_rules?.allowFreeBuild === false;
    const modeLabel = this.locked() ? 'Spending experience' : this.pc() && !this.char.is_draft ? 'Storyteller’s edit' : guided ? 'Guided V20 creation' : 'Free Build';
    const switchable = !this.pc() || (this.creating() && !noFree);
    return `<div class="vp-editor-wrap">
      <div class="vp-editor-main">
        <div class="vp-mode-row">
          <span class="vp-mode">${modeLabel}</span>
          ${switchable ? `<button type="button" class="btn-link" id="vp-switch-mode">${guided ? 'Switch to Free Build' : 'Switch to guided creation'}</button>` : ''}
        </div>
        ${this.locked() ? `<p class="form-hint vp-adv-note">Raise traits with experience, at V20 p. 124 costs. Clan, Generation, Backgrounds, Merits and Flaws and the Path stay as created${this.proposing() ? '; your Storyteller approves what you send' : ''}.</p>` : ''}
        ${guided ? `<nav class="vp-steps" aria-label="Creation steps">${steps.map(([id, label], k) => `<button type="button" class="vp-step${id === cur ? ' active' : ''}" data-step="${id}" aria-current="${id === cur ? 'step' : 'false'}"><span class="vp-step-n">${k + 1}</span> ${label}</button>`).join('')}</nav>` : ''}
        <form class="vp-editor" id="vp-editor" autocomplete="off" onsubmit="return false">${body}</form>
        ${guided ? `<div class="vp-step-nav">${i > 0 ? `<button type="button" class="btn-secondary" data-step="${STEPS[i - 1][0]}">← ${STEPS[i - 1][1]}</button>` : '<span></span>'}
          ${i < STEPS.length - 1 ? `<button type="button" class="btn-primary" data-step="${STEPS[i + 1][0]}">${STEPS[i + 1][1]} →</button>` : `<button type="button" class="btn-primary" id="vp-finish">${this.creating() ? 'Finish creation' : 'Finish'}</button>`}</div>`
          : this.creating() ? '<div class="vp-step-nav"><span></span><button type="button" class="btn-primary" id="vp-finish">Finish creation</button></div>' : ''}
      </div>
      <aside class="vp-meter" id="vp-meter" aria-label="Points">${this.meterHTML()}</aside>
    </div>`;
  },
  sec(title, body, note, ref) {
    return `<fieldset class="npc-sec vp-sec"><legend>${escHtml(title)}</legend>${note ? `<p class="form-hint">${note}${ref ? ` <span class="page-ref">${escHtml(ref)}</span>` : ''}</p>` : ''}${body}</fieldset>`;
  },
  opts(list, cur, blank = '—') {
    return `<option value="">${blank}</option>` + list.map(x => `<option value="${escHtml(x.id)}"${x.id === cur ? ' selected' : ''}>${escHtml(x.name)}</option>`).join('');
  },
  maxDots() { return Math.max(5, this.R().blood(this.v).maxTrait); },

  secConcept() {
    const v = this.v, R = this.R();
    const kinds = { clan: 'Clans', caitiff: 'Clans', bloodline: 'Bloodlines', variant: 'Antitribu and variants' };
    const clans = ['Clans', 'Bloodlines', 'Antitribu and variants'].map(g => `<optgroup label="${g}">${V20.CLANS.filter(c => kinds[c.kind] === g).map(c => `<option value="${c.id}"${c.id === v.clan ? ' selected' : ''}>${escHtml(c.name)}</option>`).join('')}</optgroup>`).join('');
    const clan = R.clan(v);
    const gens = Array.from({ length: 13 }, (_, k) => k + 3);
    return this.sec('Concept', `
      <label class="npc-field"><span>Name</span><input class="form-input" id="vp-name" maxlength="120" value="${escHtml(this.char.name)}"></label>
      <label class="npc-field"><span>Concept <span class="form-hint">(who they were in life)</span></span><input class="form-input" data-text="concept" maxlength="200" value="${escHtml(v.concept || '')}"></label>
      <div class="npc-row2">
        <label class="npc-field"><span>Clan</span><select class="form-input" data-select="clan"${this.locked() ? ' disabled' : ''}>${clans}</select></label>
        <label class="npc-field"><span>Sect</span><select class="form-input" data-select="sect">${this.opts(V20.SECTS, v.sect)}</select></label>
      </div>
      ${clan ? `<p class="vp-clan-note">${escHtml(clan.summary || '')} <span class="vp-small">Disciplines: ${(clan.disciplines || []).map(d => escHtml(this.name('DISCIPLINES', d) || d)).join(', ') || 'any'}.</span></p>` : ''}
      <div class="npc-row2">
        <label class="npc-field"><span>Nature</span><select class="form-input" data-select="nature">${this.opts(V20.ARCHETYPES, v.nature)}</select></label>
        <label class="npc-field"><span>Demeanor</span><select class="form-input" data-select="demeanor">${this.opts(V20.ARCHETYPES, v.demeanor)}</select></label>
      </div>
      <div class="npc-row2">
        <label class="npc-field"><span>Sire</span><input class="form-input" data-text="sire" maxlength="120" value="${escHtml(v.sire || '')}"></label>
        ${this.guided() || this.locked() || (this.pc() && !this.privileged()) ? `<div class="npc-field"><span>Generation</span><p class="vp-gen">${R.generation(v)}th <span class="form-hint">from the Generation Background</span></p></div>`
          : `<label class="npc-field"><span>Generation</span><select class="form-input" data-gen><option value="">From the Generation Background (${13 - Math.min(5, v.backgrounds?.generation || 0)}th)</option>${gens.map(g => `<option value="${g}"${v.generation === g ? ' selected' : ''}>${g}th</option>`).join('')}</select></label>`}
      </div>`, 'Pick a concept, a Clan, and a Nature and Demeanor.', 'V20 p. 83');
  },
  secAttributes() {
    const v = this.v, R = this.R(), max = this.maxDots(), c = R.creation(v.snapshot || v).sections.attributes;
    const col = (cat, title) => `<div class="vp-col"><h4>${title}${this.guided() ? ` <span class="vp-alloc">${c.groups[cat].dots}/${c.groups[cat].free}</span>` : ''}</h4>${R.ATTRS[cat].map(a => {
      const locked = a === 'appearance' && R.noAppearance(v);
      return `<div class="vp-trait"><span class="vp-trait-name">${this.cap(a)}</span>${this.dots('attrs.' + a, v.attrs[a], this.cap(a), { max, min: locked ? 0 : 1, locked })}</div>
        ${v.attrs[a] >= 4 ? `<input class="form-input vp-spec-in" data-spec="${a}" value="${escHtml(v.specialties?.[a] || '')}" placeholder="Specialty" aria-label="${this.cap(a)} specialty">` : ''}`;
    }).join('')}</div>`;
    return this.sec('Attributes', `<div class="vp-cols">${col('physical', 'Physical')}${col('social', 'Social')}${col('mental', 'Mental')}</div>`,
      this.guided() ? 'Each starts at 1. Spend 7, 5 and 3 dots: the most-spent group counts as primary. Specialties at 4 and up.' + (R.noAppearance(v) ? ' This clan’s Appearance is 0.' : '') : 'Each starts at 1.', 'V20 p. 84');
  },
  secAbilities() {
    const v = this.v, R = this.R(), c = R.creation(v.snapshot || v).sections.abilities, max = this.guided() && !v.snapshot ? 5 : this.maxDots();
    const col = (cat, title) => `<div class="vp-col"><h4>${title}${this.guided() ? ` <span class="vp-alloc">${c.groups[cat].dots}/${c.groups[cat].free}</span>` : ''}</h4>${V20.ABILITIES.filter(a => a.category === cat).map(a => `
      <div class="vp-trait"><span class="vp-trait-name">${escHtml(a.name)}</span>${this.dots('abilities.' + a.id, v.abilities[a.id], a.name, { max })}</div>
      ${(v.abilities[a.id] || 0) >= 4 || ((v.abilities[a.id] || 0) > 0 && ['expression', 'crafts', 'performance', 'academics', 'law', 'science', 'technology'].includes(a.id)) ? `<input class="form-input vp-spec-in" data-spec="${a.id}" value="${escHtml(v.specialties?.[a.id] || '')}" placeholder="Specialty" aria-label="${escHtml(a.name)} specialty">` : ''}`).join('')}</div>`;
    return this.sec('Abilities', `<div class="vp-cols">${col('talent', 'Talents')}${col('skill', 'Skills')}${col('knowledge', 'Knowledges')}</div>`,
      this.guided() ? 'Spend 13, 9 and 5 dots, none above 3 (freebies can go higher).' : '', 'V20 p. 84');
  },
  secDisciplines() {
    const v = this.v, R = this.R(), max = this.maxDots();
    const own = Object.keys(v.disciplines || {});
    const clanD = R.clanDisciplines(v);
    const order = [...clanD, ...own.filter(d => !clanD.includes(d))];
    const rows = order.map(id => {
      const d = this.find('DISCIPLINES', id); if (!d) return '';
      const r = v.disciplines[id] || 0;
      const elder = (d.levels || []).filter(l => l.level >= 6 && l.level <= r);
      return `<div class="vp-disc-edit">
        <div class="vp-trait"><span class="vp-trait-name">${escHtml(d.name)}${R.inClan(v, id) ? ' <span class="vp-tag">clan</span>' : ''}</span>${this.dots('disciplines.' + id, r, d.name, { max })}
          ${!clanD.includes(id) ? `<button type="button" class="btn-ghost btn-sm" data-drop-disc="${id}" aria-label="Remove ${escHtml(d.name)}">✕</button>` : ''}</div>
        ${elder.length ? `<div class="vp-elder"><span class="vp-small">Elder powers (one per dot above 5):</span>${elder.map(l => `<label class="setting-check"><input type="checkbox" data-elder="${id}" value="${escHtml(l.name)}"${(v.elder?.[id] || []).includes(l.name) ? ' checked' : ''}> ${l.level} · ${escHtml(l.name)}</label>`).join('')}</div>` : ''}
        ${R.BLOOD_MAGIC.includes(id) && r > 0 ? this.magicEditHTML(id, r) : ''}
      </div>`;
    }).join('');
    const others = V20.DISCIPLINES.filter(d => !order.includes(d.id));
    const c = R.creation(v.snapshot || v).sections.disciplines;
    return this.sec('Disciplines', `${rows}
      <select class="form-input vp-add" data-add-disc aria-label="Add a Discipline"><option value="">+ Add a Discipline…</option>${others.map(d => `<option value="${d.id}">${escHtml(d.name)}</option>`).join('')}</select>`,
      this.guided() ? `3 dots in Clan Disciplines${R.isCaitiff(v) ? ' (Caitiff: any)' : ''}; others cost 7 freebies a dot. Spent ${c.spent}, ${c.inClan} in clan.` : '', 'V20 p. 85');
  },
  magicEditHTML(id, rating) {
    const v = this.v, bm = (V20.BLOOD_MAGIC || []).find(x => x.id === id); if (!bm) return '';
    const sec = (v.paths || []).map((p, i) => ({ ...p, i })).filter(p => p.discipline === id);
    const used = new Set([v.primary?.[id], ...sec.map(p => p.id)]);
    const mine = (v.rituals || []).filter(r => r.discipline === id);
    const ritOpts = bm.rituals.filter(r => !mine.some(m => m.id === r.id) && (!r.level || r.level <= Math.max(1, Math.min(rating, 5))));
    return `<div class="vp-magic-edit">
      <label class="npc-field"><span>Primary path <span class="form-hint">(rises with ${escHtml(bm.name)})</span></span>
        <select class="form-input" data-primary="${id}"${this.locked() && v.primary?.[id] ? ' disabled' : ''}>${this.opts(bm.paths, v.primary?.[id], 'Choose a path…')}</select></label>
      ${sec.map(p => { const x = bm.paths.find(y => y.id === p.id); return `<div class="vp-trait"><span class="vp-trait-name">${escHtml(x?.name || p.id)}</span>${this.dots(`paths.${p.i}.rating`, p.rating, x?.name || 'Path')}<button type="button" class="btn-ghost btn-sm" data-drop-path="${p.i}" aria-label="Remove ${escHtml(x?.name || '')}">✕</button></div>`; }).join('')}
      <select class="form-input vp-add" data-add-path="${id}" aria-label="Add a secondary path"><option value="">+ Secondary path…</option>${bm.paths.filter(x => !used.has(x.id)).map(x => `<option value="${x.id}">${escHtml(x.name)}</option>`).join('')}</select>
      <div class="vp-rituals">${mine.map(r => { const x = bm.rituals.find(y => y.id === r.id); return x ? `<span class="vp-chip">${escHtml(x.name)}${x.level ? ` (${x.level})` : ''} <button type="button" data-drop-rit="${id}:${r.id}" aria-label="Remove ${escHtml(x.name)}">✕</button></span>` : ''; }).join('')}</div>
      ${ritOpts.length ? `<select class="form-input vp-add" data-add-rit="${id}" aria-label="Add a ritual"><option value="">+ Ritual…</option>${ritOpts.map(r => `<option value="${r.id}">${r.level ? `${r.level} · ` : ''}${escHtml(r.name)}</option>`).join('')}</select>` : ''}
    </div>`;
  },
  secBackgrounds() {
    const v = this.v;
    const lock = this.locked();
    return this.sec('Backgrounds', `<div class="vp-cols vp-cols-2">${V20.BACKGROUNDS.filter(b => !lock || v.backgrounds?.[b.id]).map(b => `<div class="vp-trait"><span class="vp-trait-name">${escHtml(b.name)}</span>${this.dots('backgrounds.' + b.id, v.backgrounds?.[b.id], b.name, { locked: lock })}</div>`).join('') || '<p class="vp-none">None</p>'}</div>`,
      this.guided() ? '5 dots. Generation lowers the vampire’s Generation from 13th, one step a dot.' : 'Generation lowers the vampire’s Generation from 13th, one step a dot.', 'V20 p. 85');
  },
  secVirtues() {
    const v = this.v, R = this.R(), m = R.morality(v);
    const paths = [{ id: 'humanity', name: 'Humanity' }, ...V20.PATHS.map(p => ({ id: p.id, name: p.name }))];
    return this.sec('Virtues and morality', `
      <label class="npc-field"><span>Humanity, or a Path of Enlightenment</span><select class="form-input" data-select="morality"${this.locked() ? ' disabled' : ''}>${paths.map(p => `<option value="${p.id}"${p.id === m.id ? ' selected' : ''}>${escHtml(p.name)}</option>`).join('')}</select></label>
      <div class="vp-cols">${m.virtues.map(k => `<div class="vp-trait"><span class="vp-trait-name">${this.cap(k)}</span>${this.dots('virtues.' + k, v.virtues?.[k] || 0, this.cap(k), { min: R.virtueStart(k) })}</div>`).join('')}</div>
      ${this.guided() ? '' : this.moralityRows()}`,
      this.guided() ? `7 dots on top of the starting ones. ${escHtml(m.name)} and Willpower come from them (raise them with freebies).` : '', 'V20 p. 86');
  },
  moralityRows() {
    const v = this.v, R = this.R(), m = R.morality(v), d = R.derived(v);
    const mor = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    const wp = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    return `<div class="vp-cols vp-cols-2">
      <div class="vp-trait"><span class="vp-trait-name">${escHtml(m.name)}</span>${this.dots('morality_rating', mor, m.name, { max: 10 })}</div>
      <div class="vp-trait"><span class="vp-trait-name">Willpower</span>${this.dots('willpower', wp, 'Willpower', { max: 10, min: 1 })}</div></div>
      <p class="form-hint">From the Virtues: ${escHtml(m.name)} ${d.morality}, Willpower ${d.willpower}.</p>`;
  },
  secMorality() { return this.sec('Humanity and Willpower', this.moralityRows()); },
  secFreebiesIntro() {
    return this.sec('Freebie points', `<p>Raise anything in the earlier steps, or here: each dot past the free ones is priced as V20 prices it, and counted on the right. Merits cost their points; Flaws give up to 7 back.</p>${this.moralityRows()}`, '', 'V20 p. 86');
  },
  secMerits() {
    const v = this.v;
    if (this.locked()) {
      const list = ids => ids.map(id => this.R().merit(id)).filter(Boolean).map(m => `<span class="vp-chip vp-chip-ro">${escHtml(m.name)} (${m.cost})</span>`).join('') || '<p class="vp-none">None</p>';
      return this.sec('Merits and Flaws', `<div class="vp-cols vp-cols-2"><div><h4>Merits</h4><div class="vp-mf">${list(v.merits || [])}</div></div><div><h4>Flaws</h4><div class="vp-mf">${list(v.flaws || [])}</div></div></div>`);
    }
    const pick = (kind, chosen) => {
      const list = V20.MERITS_FLAWS.filter(m => m.kind === kind);
      const cats = [...new Set(list.map(m => m.category))];
      return `<div class="vp-mf">${chosen.map(id => { const m = list.find(x => x.id === id); return m ? `<span class="vp-chip" title="${escHtml(m.summary || '')}">${escHtml(m.name)} (${m.cost}) <button type="button" data-drop-mf="${kind}:${id}" aria-label="Remove ${escHtml(m.name)}">✕</button></span>` : ''; }).join('')}</div>
        <select class="form-input vp-add" data-add-mf="${kind}" aria-label="Add a ${kind}"><option value="">+ ${kind === 'merit' ? 'Merit' : 'Flaw'}…</option>${cats.map(c => `<optgroup label="${escHtml(c)}">${list.filter(m => m.category === c && !chosen.includes(m.id)).map(m => `<option value="${m.id}">${escHtml(m.name)} (${m.cost})</option>`).join('')}</optgroup>`).join('')}</select>`;
    };
    return this.sec('Merits and Flaws', `<div class="vp-cols vp-cols-2"><div><h4>Merits</h4>${pick('merit', v.merits || [])}</div><div><h4>Flaws</h4>${pick('flaw', v.flaws || [])}</div></div>`, '', 'V20 pp. 479–496');
  },
  secExperience() {
    const v = this.v, R = this.R();
    const ages = R.ages();
    const xp = R.xpSince(v);
    return this.sec('Experience', `
      <p>V20 builds an older vampire as a neonate, then adds experience. Choose how old this one is, mark creation as done, then raise traits in the earlier steps: from then on they cost experience.</p>
      <div class="vp-ages" role="radiogroup" aria-label="Age">${ages.map(a => `<label class="vp-age${v.age === a.id ? ' on' : ''}"><input type="radio" name="vp-age" value="${a.id}"${v.age === a.id ? ' checked' : ''}> <strong>${escHtml(a.name)}</strong> <span class="vp-small">${a.xp_max ? `${a.xp_min}–${a.xp_max}` : `${a.xp_min}+`} XP</span></label>`).join('')}</div>
      <label class="npc-field vp-xp-field"><span>Experience to spend</span><input class="form-input" type="number" min="0" max="5000" data-xp value="${v.xp_granted ?? ''}" inputmode="numeric"></label>
      ${v.snapshot ? `<p>Creation is done. <strong>${xp.total}</strong> XP spent since${xp.rows.length ? `: ${xp.rows.map(r => `${escHtml(this.cap(r.label))} ${r.cost}`).join(', ')}` : ''}.</p>
        <button type="button" class="btn-ghost btn-sm" id="vp-unsnap">Reopen creation</button>`
        : `<button type="button" class="btn-secondary" id="vp-snap">Creation is done: spend experience from here</button>`}`, '', 'V20 pp. 79, 124');
  },
  secDetails() {
    const v = this.v, f = (k, label, rows = 3) => `<label class="npc-field"><span>${label}</span><textarea class="form-input" data-text="${k}" rows="${rows}" maxlength="4000">${escHtml(v[k] || '')}</textarea></label>`;
    return this.sec('Details', f('image', 'Image') + f('roleplaying', 'Roleplaying notes') + f('history', 'History') + f('haven', 'Haven', 2) + f('equipment', 'Equipment', 2));
  },

  // The points panel
  meterHTML() {
    const v = this.v, R = this.R(), c = R.creation(v.snapshot || v), s = c.sections, b = R.blood(v);
    const line = (label, used, free, cost) => `<div class="vp-meter-row${used > free ? ' over' : ''}"><span>${label}</span><span>${used}/${free}${cost ? ` <span class="vp-fb">+${cost}</span>` : ''}</span></div>`;
    const xp = R.xpSince(v);
    const left = c.freebies.left;
    return `<h3 class="vp-meter-h">${this.guided() || this.pc() ? 'Creation' : 'Against V20 creation'}</h3>
      ${line('Attributes', s.attributes.spent, 15, s.attributes.freebies)}
      ${line('Abilities', s.abilities.spent, 27, s.abilities.freebies)}
      ${line('Disciplines', s.disciplines.spent + s.disciplines.secondaryPaths, 3, s.disciplines.freebies)}
      ${line('Backgrounds', s.backgrounds.spent, 5, s.backgrounds.freebies)}
      ${line('Virtues', s.virtues.spent, 7, s.virtues.freebies)}
      ${s.morality.freebies ? line(R.morality(v).name, s.morality.rating, s.morality.base, s.morality.freebies) : ''}
      ${s.willpower.freebies ? line('Willpower', s.willpower.rating, s.willpower.base, s.willpower.freebies) : ''}
      ${s.merits.merits || s.merits.flaws ? `<div class="vp-meter-row"><span>Merits / Flaws</span><span>${s.merits.merits} / ${s.merits.flaws}${s.merits.flaws > s.merits.flawBonus ? ` (${s.merits.flawBonus} count)` : ''}</span></div>` : ''}
      ${v.snapshot ? '<p class="vp-small">Creation is done: these are its numbers.</p>' : ''}
      <div class="vp-meter-total${left < 0 ? ' over' : ''}"><span>Freebies</span><span>${c.freebies.spent} of ${c.freebies.available}</span></div>
      <p class="vp-small">${left >= 0 ? `${left} left` : `${-left} over${this.guided() ? '' : ' a starting neonate'}`}</p>
      ${this.pc() ? (v.snapshot ? `<div class="vp-meter-total${xp.total > this.xpEarned() ? ' over' : ''}"><span>Experience</span><span>${xp.total} of ${this.xpEarned()}</span></div>
          <p class="vp-small">${xp.total > this.xpEarned() ? `${xp.total - this.xpEarned()} more than earned` : `${this.xpEarned() - xp.total} to spend`}</p>${xp.rows.length ? `<p class="vp-small">${xp.rows.map(r => `${escHtml(this.cap(r.label))} ${r.cost}`).join(' · ')}</p>` : ''}` : '')
        : v.snapshot || v.xp_granted ? `<div class="vp-meter-total${v.xp_granted && xp.total > v.xp_granted ? ' over' : ''}"><span>Experience</span><span>${xp.total}${v.xp_granted ? ` of ${v.xp_granted}` : ''}</span></div>` : ''}
      <div class="vp-meter-facts"><span>${R.generation(v)}th Generation</span><span>Blood ${b.max ?? '—'}${b.perTurn ? ` · ${b.perTurn}/turn` : ''}</span></div>`;
  },

  // ── Editing ────────────────────────────────────────────────────────────────
  setPath(path, val) {
    const parts = path.split('.'); let o = this.v;
    for (const p of parts.slice(0, -1)) o = o[p] = (o[p] && typeof o[p] === 'object') ? o[p] : {};
    o[parts[parts.length - 1]] = val;
  },
  getPath(path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.v); },
  changed({ rerender = true } = {}) {
    if (rerender) { const y = window.scrollY; this.render(); window.scrollTo(0, y); }
    else { const m = $('#vp-meter'); if (m) m.innerHTML = this.meterHTML(); }
    this.queueSave();
  },
  queueSave() {
    clearTimeout(this._saveT);
    this._dirty = true;
    if (this.proposing()) {   // nothing is saved until it's sent
      $('#vp-saved') && ($('#vp-saved').textContent = 'Not sent');
      $('#vp-send') && ($('#vp-send').disabled = false);
      return;
    }
    $('#vp-saved') && ($('#vp-saved').textContent = 'Unsaved…');
    this._saveT = setTimeout(() => this.save(), 700);
  },
  // Returns whether it saved
  async save(extra = {}) {
    clearTimeout(this._saveT);
    if (this.proposing() && !extra.force) return true;
    const name = $('#vp-name')?.value.trim() || this.char.name;
    try {
      const ch = await API.update(this.char.id, { name, vampire: this.v, ...extra });
      if (typeof ch.vampire === 'string') { try { ch.vampire = JSON.parse(ch.vampire); } catch { /* keep ours */ } }
      this.char = { ...this.char, ...ch, name, _may_edit: this.char._may_edit, chronicle_rules: this.char.chronicle_rules };
      this._dirty = false;
      if ($('#vp-saved')) $('#vp-saved').textContent = 'Saved';
      return true;
    } catch (e) {
      toast(e.body?.error || e.message || 'Could not save', 'error');
      if ($('#vp-saved')) $('#vp-saved').textContent = 'Not saved';
      return false;
    }
  },
  // A player in a chronicle sends their changes to the Storyteller
  async propose() {
    const R = this.R(), cost = R.xpSince(this.v).total;
    if (cost > this.xpEarned()) { toast(`That costs ${cost} experience; you have earned ${this.xpEarned()}.`, 'error'); return; }
    const btn = $('#vp-send'); if (btn) btn.disabled = true;
    try {
      const ch = await API.update(this.char.id, { name: $('#vp-name')?.value.trim() || this.char.name, vampire: this.v });
      if (typeof ch.vampire === 'string') { try { ch.vampire = JSON.parse(ch.vampire); } catch { ch.vampire = null; } }
      this.char = { ...this.char, ...ch, chronicle_rules: this.char.chronicle_rules };
      this.v = JSON.parse(JSON.stringify(this.char.vampire || this.v));
      this.editing = false; this._dirty = false;
      toast(ch.pending_edit_queued ? 'Sent to your Storyteller for approval' : 'Saved');
      this.render();
    } catch (e) { toast(e.body?.error || e.message || 'Could not send', 'error'); if (btn) btn.disabled = false; }
  },
  // Done creating a player's vampire: the snapshot is taken, and it's no longer a draft
  finish() {
    const R = this.R(), c = R.creation(this.v);
    if (this.guided() && c.freebies.left < 0) { toast(`${-c.freebies.left} freebie points over: lower something first.`, 'error'); return; }
    App.showModal('Finish creation?', `<p>After this, ${escHtml(this.char.name)}’s traits rise with experience, at V20 p. 124 costs${this.char.chronicle_id ? ', with your Storyteller’s approval' : ''}. Clan, Generation, Backgrounds, Merits and Flaws and the Path are set.</p>`, async () => {
      const snap = JSON.parse(JSON.stringify(this.v)); delete snap.snapshot; delete snap.step;
      this.v.snapshot = snap;
      this.R().pin(this.v);
      if (await this.save({ is_draft: 0 })) {
        App.closeModal(); this.editing = false; toast(`${this.char.name} is created`); this.render(); window.scrollTo(0, 0);
      } else delete this.v.snapshot;
    }, 'Finish');
  },
  // Experience: the Storyteller awards it; a stand-alone player keeps their own
  award() {
    App.showModal('Add experience', `
      <div class="form-group"><label class="form-label" for="vp-award-n">Experience</label><input id="vp-award-n" class="form-input" type="number" min="1" max="1000" inputmode="numeric" value="1"></div>
      <div class="form-group"><label class="form-label" for="vp-award-note">Note <span class="form-hint">(optional)</span></label><input id="vp-award-note" class="form-input" maxlength="200" placeholder="The session, the story…"></div>`, async () => {
      const amount = parseInt($('#vp-award-n').value, 10);
      if (!(amount >= 1 && amount <= 1000)) { toast('Between 1 and 1000.', 'error'); return; }
      try {
        const note = $('#vp-award-note').value, cid = this.char.chronicle_id;
        // In a chronicle its Storyteller grants it, as to any member
        const [url, body] = cid ? [`/api/chronicles/${cid}/grant-xp`, { amount, note, character_ids: [this.char.id] }] : [`/api/characters/${this.char.id}/xp/award`, { amount, note }];
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not add experience');
        // A Storyteller reads a player's sheet through the chronicle
        const fresh = cid && this.char.user_id !== App.currentUser?.id
          ? await fetch(`/api/chronicles/${cid}/members/${this.char.id}`).then(x => x.json()) : await API.get(this.char.id);
        this.char.xp_earned = fresh.xp_earned; this.char.xp_log = fresh.xp_log;
        App.closeModal(); toast(`+${amount} experience`); this.render();
      } catch (e) { toast(e.message, 'error'); }
    }, 'Add');
    setTimeout(() => $('#vp-award-n')?.select(), 50);
  },
  removePC() {
    const ch = this.char;
    App.showModal('Delete this vampire?', `<p>${escHtml(ch.name)} will be deleted. This can't be undone.</p>`, async () => {
      try { await API.delete(ch.id); App.closeModal(); toast(`${ch.name} deleted`); App.showDashboard(); }
      catch (e) { toast(e.body?.error || 'Could not delete', 'error'); }
    }, 'Delete', 'btn-danger');
  },
  bindEditor() {
    const root = $('#vampire-content .vp-editor-wrap');
    root.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const v = this.v;
      if (b.dataset.step) { v.step = b.dataset.step; this.changed(); $('#vampire-content .vp-steps .active')?.scrollIntoView({ block: 'nearest', inline: 'center' }); window.scrollTo(0, 0); return; }
      if (b.id === 'vp-finish') { if (this.creating()) this.finish(); else this.save().then(ok => { if (ok) { this.editing = false; this.render(); } }); return; }
      if (b.id === 'vp-switch-mode') { v.mode = this.guided() ? 'free' : 'guided'; if (v.mode === 'guided') v.step = v.step || 'concept'; this.changed(); return; }
      if (b.id === 'vp-snap') { const s = JSON.parse(JSON.stringify(v)); delete s.snapshot; v.snapshot = s; this.R().pin(v); this.changed(); return; }
      if (b.id === 'vp-unsnap') { delete v.snapshot; this.changed(); return; }
    });
    root.addEventListener('input', e => { if (e.target.id === 'vp-name') this.queueSave(); });
    this.bindControls(root, o => this.changed(o));
  },
  // The trait controls, shared with the creator (js/vampire-creator.js): they
  // change this.v and call onChange({ rerender })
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
      if (el.name === 'vp-age') {
        const a = this.R().ages().find(x => x.id === el.value);
        v.age = el.value;
        if (a) v.xp_granted = a.xp_max ? Math.round((a.xp_min + a.xp_max) / 2) : a.xp_min;
        onChange(); return;
      }
    });
    root.addEventListener('input', e => {
      const el = e.target, v = this.v;
      if (el.dataset.text) { v[el.dataset.text] = el.value; onChange({ rerender: false }); }
      else if (el.dataset.spec) { v.specialties = v.specialties || {}; if (el.value.trim()) v.specialties[el.dataset.spec] = el.value; else delete v.specialties[el.dataset.spec]; onChange({ rerender: false }); }
      else if (el.dataset.xp !== undefined) { const n = parseInt(el.value, 10); if (Number.isInteger(n)) v.xp_granted = n; else delete v.xp_granted; onChange({ rerender: false }); }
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
