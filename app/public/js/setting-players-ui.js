// Living setting, phase 5: the Storyteller's side of the players. Extends
// SettingUI with the Reveal control (in every editor), the Players tab (ties,
// projects, pending actions, a preview of each player's view) and the player
// actions in the turn review. Rules: SettingDowntime (setting-downtime.js).
Object.assign(SettingUI, {
  _pcName(id) { return this._d.players.pcs.find(p => p.id === id)?.name || 'Someone'; },
  _traitLabel(k) {
    const [g, n] = String(k).split('.');
    if (g === 'bg') return SettingDowntime.TIE_BACKGROUNDS[n] || n;
    const s = (n || g).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
    return s[0].toUpperCase() + s.slice(1);
  },
  _actionTargetText(a) {
    if (a.goal_id) return this._goal(a.goal_id)?.title || 'a goal';
    if (a.faction_id) return this._faction(a.faction_id)?.name || 'a faction';
    if (a.tie_id) { const t = this._d.players.ties.find(x => x.id === a.tie_id); return t ? `${SettingDowntime.TIE_BACKGROUNDS[t.background]} (${this._tieTarget(t)})` : 'a tie'; }
    if (a.project_id) return this._d.players.projects.find(p => p.id === a.project_id)?.title || 'a project';
    if (a.craft_id) return SettingPlayer._craftTarget(a, this._d.players.crafts) || 'a Wonder';
    return '';
  },
  _tieTarget(t) {
    if (t.faction_id) return this._faction(t.faction_id)?.name || 'a faction';
    if (t.cast_id) return this._castMember(t.cast_id)?.name || 'someone';
    if (t.place_id) return this._place(t.place_id)?.name || 'a place';
    return 'not tied to anyone yet';
  },

  // ── Reveal control ─────────────────────────────────────────────────────────
  _revealHTML(kind, id) {
    const goal = kind === 'goal';
    const opts = goal ? [[0, 'Hidden'], [1, 'Rumour'], [2, 'Known'], [3, 'Tracked']] : [[0, 'Hidden'], [1, 'Revealed']];
    const sel = (attr, v) => `<select class="form-input" ${attr}${this._ro() ? ' disabled' : ''}>${opts.map(([n, l]) => `<option value="${n}"${n === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const pcs = this._d.players.pcs;
    if (!id) return `<div class="setting-reveal"><div class="chronicle-info-label">Players know</div><p class="setting-hint">Save first; then you can reveal it.</p></div>`;
    const rows = this._d.players.reveals.filter(r => r.kind === kind && r.entity_id === id);
    const all = rows.find(r => r.character_id === null)?.stage || 0;
    return `<div class="setting-reveal" data-kind="${kind}" data-id="${id}">
      <div class="chronicle-info-label">Players know</div>
      <div class="setting-reveal-grid">
        <label>Everyone ${sel('data-rv-all', all)}</label>
        ${pcs.map(p => `<label>${escHtml(p.name)} ${sel(`data-rv-pc="${p.id}"`, rows.find(r => r.character_id === p.id)?.stage || 0)}</label>`).join('')}
      </div>
      <p class="setting-hint">${goal ? 'Rumour: only the player-facing text. Known: the title too. Tracked: the progress clock as well.'
        : kind === 'link' ? 'Players see a link on their web once they know both ends. A Storyteller-only link stays hidden until you reveal it here.'
        : 'Players see the name and player-facing text, nothing else.'}
        ${pcs.length ? 'A character sees the more of the two: theirs or everyone’s.' : 'No player characters have joined yet.'}</p>
    </div>`;
  },
  _wireReveal() {
    $$('.setting-reveal[data-kind]').forEach(box => {
      const kind = box.dataset.kind, id = +box.dataset.id;
      $$('select', box).forEach(s => s.addEventListener('change', async ev => {
        ev.stopPropagation();
        const body = { kind, id, everyone: +$('[data-rv-all]', box).value, characters: {} };
        $$('[data-rv-pc]', box).forEach(x => { body.characters[x.dataset.rvPc] = +x.value; });
        try {
          const rows = await this._api('PUT', `${this._base()}/reveals`, body);
          this._d.players.reveals = this._d.players.reveals.filter(r => !(r.kind === kind && r.entity_id === id)).concat(rows);
          toast(rows.length ? 'Reveal saved' : 'Hidden from the players');
        } catch (err) { toast(err.message, 'error'); }
      }));
    });
  },
  // A small badge for lists: who knows about this
  _revealBadge(kind, id) {
    const rows = this._d.players.reveals.filter(r => r.kind === kind && r.entity_id === id);
    if (!rows.length) return '';
    const all = rows.some(r => r.character_id === null);
    return `<span class="setting-badge badge-revealed" title="${all ? 'Revealed to everyone' : 'Revealed to ' + rows.map(r => this._pcName(r.character_id)).join(', ')}">${all ? 'Revealed' : 'Revealed to ' + rows.length}</span>`;
  },

  // ── Players tab ───────────────────────────────────────────────────────────
  _playersHTML() {
    const P = this._d.players, ro = this._ro(), D = SettingDowntime;
    const per = this._d.tables.options.actions_per_turn ?? 2;
    const pending = a => a.status === 'submitted';
    return `<div class="setting-players">
      <p>Players reach their own <strong>Setting</strong> page from their character sheet. There they see what you have revealed,
        tie their Backgrounds to people and factions, start long-term projects and submit downtime actions. Actions are resolved
        in the next turn you advance; you approve, adjust or reject each one in the review.</p>
      <div class="setting-tables-options">
        <label>Downtime actions per player per turn
          <select class="form-input" id="pl-per"${ro ? ' disabled' : ''}>${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}"${n === per ? ' selected' : ''}>${n === 0 ? 'None (closed)' : n}</option>`).join('')}</select></label>
      </div>
      ${this._requestsHTML()}
      ${P.pcs.length ? P.pcs.map(pc => {
        const ties = P.ties.filter(t => t.character_id === pc.id), projects = P.projects.filter(p => p.character_id === pc.id);
        const acts = P.actions.filter(a => a.character_id === pc.id);
        return `<section class="setting-pc" data-pc="${pc.id}">
          <div class="setting-pc-head"><h3>${escHtml(pc.name)}</h3>
            <button class="btn-ghost btn-sm" data-pc-view="${pc.id}">See their view</button></div>
          <div class="setting-pc-cols">
            <div><div class="chronicle-info-label">Downtime this turn</div>
              ${acts.filter(pending).map(a => `<div class="setting-pc-row">
                <span><strong>${escHtml(D.ACTIONS[a.kind].label)}</strong>${this._actionTargetText(a) ? `: ${escHtml(this._actionTargetText(a))}` : ''}
                  <small class="setting-hint">${a.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') || (a.craft_id ? 'Arete' : 'No roll')}${a.craft_id ? ` at difficulty ${a.difficulty}` : ''}${a.note ? ` · “${escHtml(a.note)}”` : ''}</small></span>
                ${a.kind === 'lie_low' || D.ACTIONS[a.kind].own_form || ro ? '' : `<label class="setting-check">diff. <select class="form-input setting-num" data-act-diff="${a.id}">${[3, 4, 5, 6, 7, 8, 9].map(n => `<option${n === a.difficulty ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`}
              </div>`).join('') || '<p class="setting-hint">Nothing submitted.</p>'}
              ${acts.filter(a => !pending(a)).slice(0, 3).map(a => `<div class="setting-pc-row done"><span>${escHtml(D.ACTIONS[a.kind].label)}${this._actionTargetText(a) ? `: ${escHtml(this._actionTargetText(a))}` : ''}</span>
                <span class="setting-entry-outcome outcome-${escHtml(a.result.outcome || '')}">${escHtml(a.status === 'rejected' ? 'Rejected' : this._outcomeText({ type: 'action', outcome: a.result.outcome, successes: a.result.successes || 0 }))}</span></div>`).join('')}
            </div>
            <div><div class="chronicle-info-label">Ties</div>
              ${ties.map(t => `<div class="setting-pc-row${t.threatened ? ' danger' : ''}">
                <span><strong>${escHtml(D.TIE_BACKGROUNDS[t.background])} ${t.dots}</strong>: ${escHtml(this._tieTarget(t))}${t.note ? ` <small class="setting-hint">${escHtml(t.note)}</small>` : ''}
                  ${t.threatened ? `<small class="setting-flag">In danger${t.threat_note ? ': ' + escHtml(t.threat_note) : ''}</small>` : ''}</span>
                ${ro ? '' : `<span class="setting-pc-actions">
                  <button class="btn-ghost btn-sm" data-tie-danger="${t.id}" data-on="${t.threatened ? 0 : 1}">${t.threatened ? 'Safe' : 'In danger'}</button>
                  ${t.threatened ? `<button class="btn-danger btn-sm" data-tie-lose="${t.id}">Lose dots…</button>` : ''}</span>`}
              </div>`).join('') || '<p class="setting-hint">No ties yet.</p>'}
              ${(P.links || []).filter(l => l.character_id === pc.id).map(l => `<div class="setting-pc-row"><span><strong>${escHtml(BgWeb.linkLabel(l.kind))}</strong>: ${escHtml(this._tieTarget(l))}${l.shown ? '' : ' <small class="setting-hint" style="display:inline">(hidden)</small>'}</span></div>`).join('')}
            </div>
            <div><div class="chronicle-info-label">Projects</div>
              ${projects.map(p => `<div class="setting-pc-row">
                <span>${this._clock(p.progress, p.target, 22)} <strong>${escHtml(p.title)}</strong>
                  <small class="setting-hint">${escHtml(D.PROJECT_KINDS[p.kind]?.label || p.kind)} · ${p.progress}/${p.target} at difficulty ${p.difficulty}${p.all_or_nothing ? ' · all or nothing' : ''}${p.status !== 'active' ? ' · ' + escHtml(p.status) : ''}</small></span>
                ${ro ? '' : `<button class="btn-ghost btn-sm" data-proj-edit="${p.id}">Edit</button>`}
              </div>`).join('') || '<p class="setting-hint">No projects.</p>'}
            </div>
          </div>
          ${(P.makers || []).includes(pc.id) ? `<div data-crafts-of="${pc.id}"></div>` : ''}
        </section>`;
      }).join('') : '<p class="setting-hint">No player characters have joined this chronicle yet.</p>'}
    </div>`;
  },
  // ── Requests: people, groups and places players' Backgrounds bring ────────
  _requestsHTML() {
    const reqs = this._d.players.requests || [], ro = this._ro();
    if (!reqs.length) return '';
    const open = reqs.filter(r => r.status === 'open'), done = reqs.filter(r => r.status !== 'open' && r.status !== 'withdrawn').slice(0, 6);
    // "Pat’s Allies 2", "Pat’s home", "Pat’s change to Cultist 3"
    const what = r => r.kind === 'edit' ? (r.content.stub ? `name for ${escHtml(r.content.was)}` : `change to ${escHtml(r.content.was)}`)
      : r.content.background ? `${escHtml(BgWeb.def(r.content.background)?.label || r.content.background)} ${r.content.dots}`
      : escHtml(BgWeb.linkLabel(r.content.link).toLowerCase());
    const made = r => r.kind === 'edit' ? (r.content.name !== r.content.was ? `now called ${escHtml(r.content.name)}` : 'new details')
      : r.kind === 'group' ? `a group with ${BgWeb.stubCount(r.content.background, r.content.dots)} members to name`
      : r.kind === 'place' ? `a place (${escHtml(r.content.kind || '')})` : `a person${r.content.role ? ` (${escHtml(r.content.role)})` : ''}`;
    return `<section class="setting-requests">
      <h3>Requests from players${open.length ? ` <span class="setting-badge">${open.length}</span>` : ''}</h3>
      <p class="setting-hint">People, groups and places your players' Backgrounds bring. Approving one adds it to the Web and ties the Background to it.</p>
      ${open.map(r => `<div class="setting-pc-row setting-request" data-request="${r.id}">
        <span><strong>${escHtml(r.content.name)}</strong> <small class="setting-hint">${escHtml(r.character_name || 'Someone')}’s ${what(r)}: ${made(r)}${r.content.hidden ? ' · hidden from other players' : ''}</small>
          ${r.content.public_text ? `<small class="setting-hint">Public: ${escHtml(r.content.public_text)}</small>` : ''}
          ${r.content.notes ? `<small class="setting-hint">Private: ${escHtml(r.content.notes)}</small>` : ''}</span>
        ${ro ? '' : `<span class="setting-pc-actions"><button class="btn-primary btn-sm" data-req-approve="${r.id}">Review…</button>
          <button class="btn-ghost btn-sm" data-req-reject="${r.id}">Reject…</button></span>`}
      </div>`).join('') || '<p class="setting-hint">Nothing waiting.</p>'}
      ${done.map(r => `<div class="setting-pc-row done"><span>${escHtml(r.content.name)} <small class="setting-hint">${escHtml(r.character_name || 'Someone')}’s ${what(r)}</small></span>
        <span class="setting-badge">${r.status === 'approved' ? (r.auto ? 'Added automatically' : 'Approved') : 'Rejected'}</span></div>`).join('')}
    </section>`;
  },
  _reviewRequest(r) {
    const c = r.content, lines = SettingData.LINE_ORDER || Object.keys(SettingData.LINES || {});
    const edit = r.kind === 'edit', target = edit ? c.target.split(':')[0] : null;
    const person = r.kind === 'person' || target === 'cast', place = r.kind === 'place' || target === 'place';
    this._modal(edit ? `${r.character_name || 'A player'} ${c.stub ? 'names' : 'changes'} ${c.was}` : `${r.character_name || 'A player'} asks for ${c.name}`, `
      <div class="setting-form-grid">
        <label>Name<input class="form-input" id="rr-name" maxlength="120" value="${escHtml(c.name)}"></label>
        ${person ? `<label>Who are they?<input class="form-input" id="rr-role" maxlength="120" value="${escHtml(c.role || '')}"></label>` : ''}
        ${place ? `<label>Kind of place<input class="form-input" id="rr-kind" maxlength="60" value="${escHtml(c.kind || '')}"></label>` : ''}
        <label>What are they?<select class="form-input" id="rr-line">${lines.map(l => `<option value="${l}"${l === c.line ? ' selected' : ''}>${escHtml(SettingData.LINES?.[l]?.label || l)}</option>`).join('')}</select></label>
      </div>
      ${r.kind === 'group' ? `<p class="setting-hint">Makes a ${escHtml(BgWeb.def(c.background).label)} faction with ${BgWeb.stubCount(c.background, c.dots)} members to name later.</p>` : ''}
      <label class="setting-block">What others could know<textarea class="form-input" id="rr-public" rows="3" maxlength="4000">${escHtml(c.public_text || '')}</textarea></label>
      <label class="setting-block">Private notes<textarea class="form-input" id="rr-notes" rows="3" maxlength="4000">${escHtml(c.notes || '')}</textarea></label>
      ${edit ? '' : `<label class="setting-check"><input type="checkbox" id="rr-hidden"${c.hidden ? ' checked' : ''}> Hidden from the other players</label>`}
      ${!edit && !c.background ? `<p class="setting-hint">Not a Background: linked to ${escHtml(r.character_name || 'the character')} as ${escHtml(BgWeb.linkLabel(c.link))}, no dots.</p>` : ''}
      <label class="setting-block">Note to the player <small class="setting-hint">optional</small><input class="form-input" id="rr-note" maxlength="1000"></label>`,
    async () => {
      const edits = { name: $('#rr-name').value, line: $('#rr-line').value, public_text: $('#rr-public').value, notes: $('#rr-notes').value };
      if ($('#rr-hidden')) edits.hidden = $('#rr-hidden').checked;
      if ($('#rr-role')) edits.role = $('#rr-role').value;
      if ($('#rr-kind')) edits.kind = $('#rr-kind').value;
      try {
        await this._api('POST', `${this._base()}/requests/${r.id}/approve`, { edits, note: $('#rr-note').value });
        App.closeModal(); toast('Approved: added to the Web'); await this._reload(); this._render();
      } catch (err) { toast(err.message, 'error'); }
    }, 'Approve', 'btn-primary');
  },
  _wirePlayers() {
    const P = this._d.players;
    $$('[data-req-approve]').forEach(b => b.addEventListener('click', () => { const r = P.requests.find(x => x.id === +b.dataset.reqApprove); if (r) this._reviewRequest(r); }));
    $$('[data-req-reject]').forEach(b => b.addEventListener('click', () => {
      const r = P.requests.find(x => x.id === +b.dataset.reqReject); if (!r) return;
      this._modal(`Reject ${r.content.name}?`, `<label class="setting-block">Why? <small class="setting-hint">The player sees this.</small>
        <input class="form-input" id="rr-why" maxlength="1000" placeholder="Too big for two dots; try a lieutenant instead."></label>`, async () => {
        try { await this._api('POST', `${this._base()}/requests/${r.id}/reject`, { note: $('#rr-why').value }); App.closeModal(); toast('Rejected'); await this._reload(); this._render(); }
        catch (err) { toast(err.message, 'error'); }
      }, 'Reject', 'btn-danger');
    }));
    $('#pl-per')?.addEventListener('change', async e => {
      try { this._d.tables.options = await this._api('PUT', `${this._base()}/tables/options`, { actions_per_turn: +e.target.value }); toast('Saved'); }
      catch (err) { toast(err.message, 'error'); }
    });
    $$('[data-pc-view]').forEach(b => b.addEventListener('click', () => SettingPlayer.open(this._d.players.pcs.find(p => p.id === +b.dataset.pcView)?.chronicle_id, +b.dataset.pcView, () => { this.open(this._c.id, { from: this._from, tab: 'players' }); })));
    $$('[data-act-diff]').forEach(s => s.addEventListener('change', async () => {
      try { await this._api('PUT', `${this._base()}/player/actions/${s.dataset.actDiff}`, { difficulty: +s.value }); await this._reload(); toast('Difficulty set'); }
      catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-tie-danger]').forEach(b => b.addEventListener('click', async () => {
      const on = b.dataset.on === '1';
      const go = async note => {
        try { await this._api('PUT', `${this._base()}/player/ties/${b.dataset.tieDanger}`, { threatened: on, threat_note: note || '' }); await this._reload(); this._render(); }
        catch (err) { toast(err.message, 'error'); }
      };
      if (!on) return go('');
      this._modal('This tie is in danger', `<label class="setting-block">What is happening <small class="setting-hint">The player sees this.</small>
        <input class="form-input" id="tie-threat-note" maxlength="500" placeholder="The Sheriff is asking about your contact."></label>`,
      async () => { const n = $('#tie-threat-note').value; App.closeModal(); await go(n); }, 'Mark in danger', 'btn-primary');
    }));
    $$('[data-tie-lose]').forEach(b => b.addEventListener('click', () => {
      const t = P.ties.find(x => x.id === +b.dataset.tieLose);
      const label = SettingDowntime.TIE_BACKGROUNDS[t.background];
      this._modal(`${this._pcName(t.character_id)} loses ${label}?`, `
        <label class="setting-block">Dots lost <input type="number" class="form-input setting-num" id="tie-lose-n" min="1" max="${t.dots}" value="1"></label>
        <label class="setting-block">Why <input class="form-input" id="tie-lose-note" maxlength="500" placeholder="Rosa was killed."></label>
        <p class="setting-hint">The tie shrinks now. The ${escHtml(label)} rating on the sheet is lowered through a pending edit,
          which you approve in the chronicle’s pending-edits panel like any other change.</p>`,
      async () => {
        try {
          const r = await this._api('POST', `${this._base()}/ties/${t.id}/lose`, { dots: +$('#tie-lose-n').value, note: $('#tie-lose-note').value });
          App.closeModal(); await this._reload(); this._render();
          toast(`${label} ${r.before} → ${r.after} is waiting in pending edits`);
        } catch (err) { toast(err.message, 'error'); }
      }, 'Lose them', 'btn-danger');
    }));
    $$('[data-crafts-of]').forEach(el => WonderCraftUI.mount(el, +el.dataset.craftsOf, { heading: '<div class="chronicle-info-label">Wonders in the making</div>' }));
    $$('[data-proj-edit]').forEach(b => b.addEventListener('click', () => this._editProject(+b.dataset.projEdit)));
  },
  _editProject(id) {
    const p = this._d.players.projects.find(x => x.id === id); if (!p) return;
    const D = SettingDowntime;
    this._modal(`Project: ${p.title}`, `<div class="setting-form-grid">
        <label>Target successes<input type="number" class="form-input" id="pj-target" min="1" max="99" value="${p.target}"></label>
        <label>Difficulty<input type="number" class="form-input" id="pj-diff" min="3" max="9" value="${p.difficulty}"></label>
        <label>Progress<input type="number" class="form-input" id="pj-progress" min="0" max="99" value="${p.progress}"></label>
        <label>Status<select class="form-input" id="pj-status">${D.PROJECT_STATUSES.map(s => `<option${s === p.status ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
      </div>
      <label class="setting-check"><input type="checkbox" id="pj-aon"${p.all_or_nothing ? ' checked' : ''}> All or nothing: a botch ruins the work</label>
      <p class="setting-hint">${escHtml(this._pcName(p.character_id))} rolls ${p.traits.map(k => escHtml(this._traitLabel(k))).join(' + ') || '(no traits chosen)'}. ${escHtml(D.PROJECT_KINDS[p.kind]?.doc || '')}</p>
      ${p.description ? `<p>${escHtml(p.description)}</p>` : ''}
      <label class="setting-block">Note to the player<textarea class="form-input" id="pj-note" rows="2">${escHtml(p.st_note)}</textarea></label>
      <div class="setting-modal-extra"><button class="btn-danger btn-sm" id="pj-delete">Delete project</button></div>`,
    async () => {
      try {
        await this._api('PUT', `${this._base()}/player/projects/${p.id}`, { target: +$('#pj-target').value, difficulty: +$('#pj-diff').value,
          progress: +$('#pj-progress').value, status: $('#pj-status').value, all_or_nothing: $('#pj-aon').checked, st_note: $('#pj-note').value });
        App.closeModal(); await this._reload(); this._render(); toast('Project saved');
      } catch (err) { toast(err.message, 'error'); }
    }, 'Save', 'btn-primary');
    $('#pj-delete').addEventListener('click', async () => {
      if (!confirm(`Delete “${p.title}”?`)) return;
      try { await this._api('DELETE', `${this._base()}/player/projects/${p.id}`); App.closeModal(); await this._reload(); this._render(); toast('Project deleted'); }
      catch (err) { toast(err.message, 'error'); }
    });
  },

  // ── A player's action in the turn review ──────────────────────────────────
  _actionEntryHTML(e, draft) {
    const ro = this._ro() || !draft, D = SettingDowntime.ACTIONS[e.kind];
    const target = e.craft_name ? `${e.craft_name}, ${e.craft_step}` : e.goal_title || e.faction_name || '';
    const k = escHtml(e.key);
    const head = `<div class="setting-entry-head">
      <span class="setting-entry-date">${escHtml(this._date(e.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
      <span><span class="setting-badge badge-pc">PC</span> <strong>${escHtml(e.character_name)}</strong>: ${escHtml(D.label)}${target ? ` — ${escHtml(target)}` : ''}</span>
      ${e.included && !e.skipped && e.outcome ? `<span class="setting-entry-outcome outcome-${escHtml(e.outcome)}">${escHtml(e.outcome === 'noted' ? 'Noted' : this._outcomeText(e))}</span>` : ''}
    </div>`;
    if (e.skipped) return `<div class="setting-entry entry-action skipped">${head}<p class="setting-hint">Skipped: ${escHtml(e.skipped)}.</p></div>`;
    const fxText = x => x.kind === 'reveal' ? `Learns: ${x.label}` : (x.kind === 'faction' || x.kind === 'goal') ? this._changeText(x) : x.label;
    const body = !e.included ? '<p class="setting-hint">Rejected: the player is told it did not happen, with your note.</p>' : `
      ${(e.rolls || []).map(r => `<div class="setting-entry-roll">${r.dice.length || e.kind !== 'craft' ? this._poolLine({ parts: r.parts, dice: r.dice.length }) : ''}
        ${this._diceHTML(r.dice, e.difficulty)} <span class="setting-hint" style="display:inline">${r.outcome === 'botch' ? 'botch' : r.successes + ' succ.'}</span></div>`).join('')}
      ${e.rolls ? `<div class="setting-hint">Difficulty ${ro ? e.difficulty : `<select class="form-input setting-num" data-k="${k}" data-act="difficulty">${[3, 4, 5, 6, 7, 8, 9, ...(e.kind === 'craft' ? [10] : [])].map(n => `<option${n === e.difficulty ? ' selected' : ''}>${n}</option>`).join('')}</select>`}${e.kind === 'craft' && e.dparts ? ` (${escHtml(e.dparts.join('; '))})` : ''}${e.override ? ' · <b>result set by the Storyteller</b>' : ''}</div>` : `<p class="setting-hint">${escHtml(D.doc)}</p>`}
      ${e.progress_before != null ? `<div class="setting-entry-progress">${e.progress_before} → <b>${e.progress_after}</b>${e.project_target ? ` of ${e.project_target}` : ''}</div>` : ''}
      ${e.effects.map(fxText).filter(Boolean).map(t => `<div class="setting-effect">${escHtml(t)}</div>`).join('')}
      ${e.flags.map(f => `<div class="setting-flag">⚠ ${escHtml(f)}</div>`).join('')}
      ${(e.consequences || []).map(c => this._consequenceHTML(e, c, ro)).join('')}`;
    const controls = ro ? (e.note ? `<p class="setting-entry-note">${escHtml(e.note)}</p>` : '') : `<div class="setting-entry-controls">
      <label class="setting-check"><input type="checkbox" data-k="${k}" data-act="included"${e.included ? ' checked' : ''}> Approve</label>
      ${e.rolls && e.included ? `
        <button class="btn-ghost btn-sm" data-k="${k}" data-act="reroll">Re-roll</button>
        <span class="setting-override">Set result:
          <input type="number" class="form-input setting-num" min="0" max="99" data-k="${k}" data-act="ov-succ" value="${e.override ? e.override.successes : ''}" placeholder="—" aria-label="Successes">
          <label class="setting-check"><input type="checkbox" data-k="${k}" data-act="ov-botch"${e.override?.botch ? ' checked' : ''}> botch</label>
          ${e.override ? `<button class="btn-ghost btn-sm" data-k="${k}" data-act="ov-clear">Use the dice</button>` : ''}</span>` : ''}
      <input type="text" class="form-input setting-entry-noteinput" data-k="${k}" data-act="note" maxlength="2000" value="${escHtml(e.note)}" placeholder="Note to the player (they see this with the result)">
    </div>`;
    return `<div class="setting-entry entry-action${e.included ? '' : ' excluded'} entry-${escHtml(e.outcome || 'none')}">${head}${body}${controls}</div>`;
  },
});
