// The Web, step 6d (WEB-PLAN-2026-12-04.md): the initiative tracker.
// On a running session the Storyteller adds the player characters (rating
// Dexterity + Wits from their sheets) and NPCs from the setting or anyone
// else, rolls initiative (rating + d10, less wound penalties), and steps
// through the turns: who acts now, who has acted, who is holding. Each round
// can be rolled again, as M20 does. Health is tracked for NPCs and extras; a
// player character's comes from their sheet. Storyteller only; saved on the
// session so a reload keeps the fight where it was.
// Depends on globals from app.js ($, $$, escHtml, toast) and on SessionUI.

const Initiative = {
  // Health levels by damage taken (M20): name and dice penalty
  LEVELS: ['Unhurt', 'Bruised', 'Hurt', 'Injured', 'Wounded', 'Mauled', 'Crippled', 'Incapacitated'],
  PENALTY: [0, 0, -1, -1, -2, -2, -5, -5],
  d10() { const a = new Uint32Array(1); crypto.getRandomValues(a); return 1 + (a[0] % 10); },
  newKey() { return 'x:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },
};

Object.assign(SessionUI, {
  _initState() { return this._data.initiative || (this._data.initiative = { round: 0, turn: 0, entries: [] }); },
  _initPC(e) { return e.key.startsWith('pc:') ? (this._data.characters || []).find(c => c.id === +e.key.slice(3)) : null; },
  _initDamage(e) { const pc = this._initPC(e); return pc ? (pc.damaged || 0) : e.damage; },
  _initTotal(e) {
    if (e.roll == null) return null;
    const dmg = this._initDamage(e);
    return dmg >= 7 ? null : e.base + e.roll + Initiative.PENALTY[dmg];
  },
  // Highest total first; ties go to the higher rating, then by name. Not yet
  // rolled (and incapacitated) come last.
  _initOrder() {
    const es = this._initState().entries;
    return [...es].sort((a, b) => {
      const ta = this._initTotal(a), tb = this._initTotal(b);
      if (ta == null || tb == null) return (ta == null) - (tb == null) || a.name.localeCompare(b.name);
      return tb - ta || b.base - a.base || a.name.localeCompare(b.name);
    });
  },
  _initRating(pc) {
    const t = k => (pc.traits || []).find(x => x.key === 'attr.' + k)?.value || 0;
    return t('dexterity') + t('wits');
  },

  _initHTML() {
    if (this._data.session.status === 'ended') return '';
    const st = this._initState(), order = this._initOrder(), cur = st.round ? order[st.turn] : null;
    const inTracker = new Set(st.entries.map(e => e.key));
    const pcsOut = (this._data.characters || []).filter(c => !inTracker.has('pc:' + c.id));
    const g = this._web, inPlay = this._inPlayKeys ? this._inPlayKeys() : new Set();
    const npcs = g ? g.nodes.filter(n => n.kind === 'cast' && !n.gone && !inTracker.has(n.key)).sort((a, b) => a.name.localeCompare(b.name)) : [];
    const npcOpts = (list, label) => list.length ? `<optgroup label="${label}">${list.map(n => `<option value="${escHtml(n.key)}">${escHtml(n.name)}</option>`).join('')}</optgroup>` : '';
    const anyRolled = st.entries.some(e => e.roll != null);
    return `<section class="session-init" id="session-init" aria-labelledby="session-init-h">
      <details${st.entries.length ? ' open' : ''}>
        <summary><h3 class="session-inplay-h" id="session-init-h">Initiative</h3>
          <span class="session-init-round">${st.round ? `Round ${st.round}${cur ? ` · <strong>${escHtml(cur.name)}</strong> acts` : ''}` : st.entries.length ? 'Not started' : 'No fight under way. Open to add who is in one.'}</span></summary>
        <div class="session-init-bar">
          <div class="session-init-add">
            ${pcsOut.length ? `<button class="btn-secondary btn-sm" id="init-add-pcs">＋ Player characters</button>` : ''}
            ${npcs.length ? `<select class="form-input" id="init-add-npc" aria-label="Add an NPC from the setting"><option value="">＋ NPC from the setting…</option>
              ${npcOpts(npcs.filter(n => inPlay.has(n.key)), 'In play')}${npcOpts(npcs.filter(n => !inPlay.has(n.key)), 'Other NPCs')}</select>` : ''}
            <form class="session-init-other" id="init-add-other">
              <input class="form-input" name="name" placeholder="Someone else" maxlength="80" aria-label="Name">
              <input class="form-input" name="base" type="number" min="0" max="30" value="4" aria-label="Initiative rating (Dexterity + Wits)" title="Initiative rating (Dexterity + Wits)">
              <button class="btn-ghost btn-sm" type="submit">Add</button>
            </form>
          </div>
          ${st.entries.length ? `<div class="session-init-acts">
            ${st.round
              ? `<button class="btn-primary btn-sm" id="init-next">Next turn</button>
                 <button class="btn-secondary btn-sm" id="init-round">Next round</button>`
              : `<button class="btn-primary btn-sm" id="init-roll">${anyRolled ? 'Start round 1' : 'Roll initiative'}</button>`}
            <label class="setting-check" title="M20 rolls initiative again each turn"><input type="checkbox" id="init-reroll"${st.reroll === false ? '' : ' checked'}> Roll again each round</label>
            <button class="btn-ghost btn-sm" id="init-clear">${st.round ? 'End the fight' : 'Clear'}</button>
          </div>` : ''}
        </div>
        ${st.entries.length ? `<ol class="session-init-list">${order.map((e, i) => this._initRowHTML(e, i, cur)).join('')}</ol>`
          : '<p class="setting-hint">Add who is in the fight, then roll. Each rolls their rating (Dexterity + Wits) plus a die, less wound penalties.</p>'}
      </details>
    </section>`;
  },
  _initRowHTML(e, i, cur) {
    const pc = this._initPC(e), dmg = this._initDamage(e), total = this._initTotal(e);
    const now = cur && cur.key === e.key, out = dmg >= 7;
    const pen = Initiative.PENALTY[dmg];
    return `<li class="session-init-row${now ? ' is-now' : ''}${e.acted ? ' is-acted' : ''}${e.held ? ' is-held' : ''}${out ? ' is-out' : ''}" data-key="${escHtml(e.key)}"${now ? ' aria-current="step"' : ''}>
      <span class="session-init-total" title="${total == null ? (out ? 'Incapacitated' : 'Not rolled yet') : `Rating ${e.base} + roll ${e.roll}${pen ? ` ${pen} wounds` : ''}`}">${total == null ? (out ? '✕' : '–') : total}</span>
      <span class="session-init-name">${now ? '<span class="sr-only">Acting now: </span>' : ''}${escHtml(e.name)}${pc ? ' <span class="badge badge--sm">PC</span>' : e.key.startsWith('cast:') ? ' <span class="badge badge--sm">NPC</span>' : ''}</span>
      <span class="session-init-roll">
        <label>Rating <input type="number" class="form-input" data-init-base min="0" max="30" value="${e.base}"></label>
        <span class="session-init-die" title="The die">${e.roll == null ? '' : `d10 <b>${e.roll}</b>`}</span>
        <button class="btn-ghost btn-sm" data-init-reroll aria-label="Roll again for ${escHtml(e.name)}" title="Roll again">↻</button>
      </span>
      <span class="session-init-health" title="${pc ? 'From the character sheet' : 'Health levels lost'}">
        ${pc ? '' : `<button class="btn-ghost btn-sm" data-init-dmg="-1" aria-label="Heal ${escHtml(e.name)} one level"${dmg ? '' : ' disabled'}>−</button>`}
        <span class="session-init-level${dmg >= 4 ? ' is-bad' : ''}">${Initiative.LEVELS[dmg]}${pen && !out ? ` (${pen})` : ''}</span>
        ${pc ? '' : `<button class="btn-ghost btn-sm" data-init-dmg="1" aria-label="${escHtml(e.name)} takes a level of damage"${dmg >= 7 ? ' disabled' : ''}>+</button>`}
      </span>
      <span class="session-init-flags">
        <label class="setting-check"><input type="checkbox" data-init-acted${e.acted ? ' checked' : ''}> Acted</label>
        <label class="setting-check" title="Holding their action until later in the turn"><input type="checkbox" data-init-held${e.held ? ' checked' : ''}> Holding</label>
      </span>
      <input class="form-input session-init-note" data-init-note value="${escHtml(e.note)}" maxlength="120" placeholder="Note (multiple actions, target…)" aria-label="Note for ${escHtml(e.name)}">
      <button class="btn-ghost btn-sm session-init-x" data-init-del aria-label="Take ${escHtml(e.name)} out of the fight">✕</button>
    </li>`;
  },

  _initSave() {
    clearTimeout(this._initT);
    this._initT = setTimeout(async () => {
      try { await this._api('PUT', `${this._base()}/${this._sid}/initiative`, this._initState()); }
      catch (err) { toast(err.message, 'error'); }
    }, 250);
  },
  _initRedraw(focusSel) {
    const host = $('#session-init'); if (!host) return;
    host.outerHTML = this._initHTML();
    this._wireInit();
    if (focusSel) $(focusSel)?.focus();
  },
  _initChange(fn, focusSel) { fn(this._initState()); this._initSave(); this._initRedraw(focusSel); },
  _initRollAll(st) { for (const e of st.entries) { e.roll = Initiative.d10(); e.acted = false; e.held = false; } },
  // The next to act this round: the first in order who has not acted, is not
  // holding and is still standing
  _initNextTurn(st) {
    const order = this._initOrder();
    const i = order.findIndex(e => !e.acted && !e.held && this._initTotal(e) != null);
    st.turn = i < 0 ? order.length : i;
  },

  _wireInit() {
    const host = $('#session-init'); if (!host) return;
    const st = this._initState();
    host.querySelector('details').addEventListener('toggle', e => { this._initOpen = e.target.open; });
    if (this._initOpen != null) host.querySelector('details').open = this._initOpen;
    $('#init-add-pcs')?.addEventListener('click', () => this._initChange(s => {
      for (const c of this._data.characters || []) {
        if (s.entries.some(e => e.key === 'pc:' + c.id)) continue;
        s.entries.push({ key: 'pc:' + c.id, name: c.name, base: this._initRating(c), roll: s.round ? Initiative.d10() : null, acted: false, held: false, damage: 0, note: '' });
      }
    }));
    $('#init-add-npc')?.addEventListener('change', e => {
      const n = this._web?.byKey.get(e.target.value); if (!n) return;
      this._initChange(s => s.entries.push({ key: n.key, name: n.name, base: 4, roll: s.round ? Initiative.d10() : null, acted: false, held: false, damage: 0, note: '' }),
        `.session-init-row[data-key="${n.key}"] [data-init-base]`);
    });
    $('#init-add-other')?.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target, name = f.name.value.trim(); if (!name) { f.name.focus(); return; }
      this._initChange(s => s.entries.push({ key: Initiative.newKey(), name, base: Math.max(0, Math.min(30, +f.base.value || 0)), roll: s.round ? Initiative.d10() : null, acted: false, held: false, damage: 0, note: '' }),
        '#init-add-other [name="name"]');
    });
    $('#init-roll')?.addEventListener('click', () => this._initChange(s => {
      if (s.entries.some(e => e.roll == null) || !s.entries.some(e => e.roll != null)) for (const e of s.entries) if (e.roll == null) e.roll = Initiative.d10();
      s.round = 1; s.entries.forEach(e => { e.acted = false; e.held = false; }); this._initNextTurn(s);
    }, '#init-next'));
    $('#init-next')?.addEventListener('click', () => {
      const order = this._initOrder(), cur = order[st.turn];
      this._initChange(s => {
        if (cur) cur.acted = true;
        this._initNextTurn(s);
      }, '#init-next');
      if (st.turn >= this._initOrder().length) toast(`Everyone has acted. Holding characters act now, or start round ${st.round + 1}.`);
    });
    $('#init-round')?.addEventListener('click', () => this._initChange(s => {
      s.round++;
      if (s.reroll !== false) this._initRollAll(s); else s.entries.forEach(e => { e.acted = false; e.held = false; });
      this._initNextTurn(s);
    }, '#init-next'));
    $('#init-reroll')?.addEventListener('change', e => { st.reroll = e.target.checked; this._initSave(); });
    $('#init-clear')?.addEventListener('click', () => {
      if (!confirm(st.round ? 'End the fight and clear the tracker?' : 'Clear the tracker?')) return;
      this._initChange(s => { s.round = 0; s.turn = 0; s.entries = []; });
    });
    for (const row of $$('.session-init-row', host)) {
      const e = st.entries.find(x => x.key === row.dataset.key); if (!e) continue;
      const sel = s => `.session-init-row[data-key="${e.key}"] ${s}`;
      // Keep whoever is acting now as the one acting when the order shifts
      const keepTurn = fn => s => { const cur = st.round ? this._initOrder()[s.turn] : null; fn(s); if (cur) s.turn = Math.max(0, this._initOrder().findIndex(x => x.key === cur.key)); };
      row.querySelector('[data-init-base]').addEventListener('change', ev => this._initChange(keepTurn(() => { e.base = Math.max(0, Math.min(30, +ev.target.value || 0)); })));
      row.querySelector('[data-init-reroll]').addEventListener('click', () => this._initChange(keepTurn(() => { e.roll = Initiative.d10(); }), sel('[data-init-reroll]')));
      row.querySelectorAll('[data-init-dmg]').forEach(b => b.addEventListener('click', () =>
        this._initChange(keepTurn(() => { e.damage = Math.max(0, Math.min(7, e.damage + +b.dataset.initDmg)); }), sel(`[data-init-dmg="${b.dataset.initDmg}"]`))));
      row.querySelector('[data-init-acted]').addEventListener('change', ev => this._initChange(s => { e.acted = ev.target.checked; if (ev.target.checked) e.held = false; if (s.round) this._initNextTurn(s); }));
      row.querySelector('[data-init-held]').addEventListener('change', ev => this._initChange(s => { e.held = ev.target.checked; if (s.round) this._initNextTurn(s); }));
      row.querySelector('[data-init-note]').addEventListener('input', ev => { e.note = ev.target.value; this._initSave(); });
      row.querySelector('[data-init-del]').addEventListener('click', () => this._initChange(keepTurn(s => { s.entries = s.entries.filter(x => x.key !== e.key); })));
    }
  },
});
