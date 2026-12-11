// Worlds of Darkness (WORLDS-PLAN-2026-12-07.md, phase 1): the Worlds section
// of the main page, the world page, join links, and moving chronicles and
// settings into a world.
//
//   /worlds/:id           the world page
//   /worlds/join/:code    a join link: shows the world and a Join button
const Worlds = {
  ROLE_LABEL: { participant: 'Participant', editor: 'Editor', approver: 'Approver', owner: 'Owner' },
  ROLE_HELP: {
    participant: 'Reads the world. Sees in its settings only what is revealed to their character.',
    editor: 'Proposes changes, which wait for an approver.',
    approver: 'Changes things directly, approves proposals, brings chronicles and settings in.',
    owner: 'Everything, including members and their roles.',
  },
  rank: r => ['participant', 'editor', 'approver', 'owner'].indexOf(r),

  async _api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'That did not work.');
    return data;
  },

  _info(title, html) { App.showModal(title, html, null); const b = $('#modal-confirm'); if (b) b.style.display = 'none'; },

  linkFor: code => `${location.origin}/worlds/join/${code}`,
  // A pasted link or a bare code
  codeFrom: v => (String(v || '').match(/worlds\/join\/([A-Za-z0-9]+)/)?.[1] || String(v || '')).toUpperCase().replace(/[^A-Z0-9]/g, ''),

  roleChip(role) {
    return role ? `<span class="world-role-chip world-role-${role}" title="${escHtml(this.ROLE_HELP[role])}">${this.ROLE_LABEL[role]}</span>` : '';
  },
  // A small "◈ World" link for chronicle and setting cards and pages
  chipHTML(world) {
    return world ? `<button type="button" class="world-chip" data-world-chip="${world.id}" title="Open the world ${escHtml(world.name)}"><span aria-hidden="true">◈</span> ${escHtml(world.name)}</button>` : '';
  },
  wireChips(host) {
    $$('[data-world-chip]', host).forEach(b => {
      ['click', 'keydown', 'pointerdown'].forEach(t => b.addEventListener(t, e => e.stopPropagation()));
      b.addEventListener('click', () => this.open(+b.dataset.worldChip));
    });
  },

  // A response from joining a chronicle may say we joined its world too
  noteJoined(res) {
    if (res && res._joined_world) toast(`You are now in the world ${res._joined_world.name} too.`, 'success');
  },

  // ── Main page ─────────────────────────────────────────────────────────────
  sectionHTML() {
    return `
      <div class="dash-section" id="dash-worlds-section">
        <div class="dash-section-header">
          <span class="dash-section-title">Worlds <span class="dash-section-hint">shared by several Storytellers and their players</span></span>
          <div class="dash-section-actions">
            <button class="btn-ghost btn-sm" id="btn-join-world" onclick="Worlds.showJoin()">Join with a link</button>
            <button class="btn-ghost btn-sm" id="btn-new-world" onclick="Worlds.showCreate()">+ New World</button>
          </div>
        </div>
        <div id="dashboard-world-list"><div class="dash-loading-inline">Loading…</div></div>
      </div>`;
  },

  async loadDashboard() {
    const host = $('#dashboard-world-list'); if (!host) return;
    try {
      const list = await this._api('GET', '/api/worlds');
      this._mine = list;
      const card = w => `
        <div class="chronicle-card chronicle-card-menu-host world-card${w.archived ? ' chronicle-card-inactive' : ''}" data-wid="${w.id}" tabindex="0" role="button">
          <div class="chronicle-card-name"><span class="world-glyph" aria-hidden="true">◈</span> ${escHtml(w.name)} ${this.roleChip(w.my_role)}</div>
          ${w.description ? `<div class="chronicle-card-meta"><span class="world-card-desc">${escHtml(w.description)}</span></div>` : ''}
          <div class="chronicle-card-footer">
            <span class="chronicle-member-count">${w.counts.members} member${w.counts.members === 1 ? '' : 's'}</span>
            <span class="chronicle-next-session">${w.counts.chronicles} chronicle${w.counts.chronicles === 1 ? '' : 's'} · ${w.counts.settings} setting${w.counts.settings === 1 ? '' : 's'}</span>
          </div>
          ${App.cardMenuHTML(w.name, [
            { act: 'open', label: 'Open' },
            ...(this.rank(w.my_role) >= 2 ? [{ act: 'link', label: 'Copy join link' }] : []),
            ...(w.my_role === 'owner' ? [w.archived ? { act: 'unarchive', label: 'Unarchive' } : { act: 'archive', label: 'Archive' }] : []),
            { act: 'leave', label: 'Leave…' },
            ...(w.my_role === 'owner' ? [{ act: 'delete', label: 'Delete…', danger: true }] : []),
          ])}
        </div>`;
      const live = list.filter(w => !w.archived), archived = list.filter(w => w.archived);
      host.innerHTML = (live.length ? `<div class="chronicle-card-grid">${live.map(card).join('')}</div>`
        : `<p class="chronicle-empty-state">You are not in any world yet. A world gathers chronicles and settings run by several Storytellers, with a shared encyclopedia of house rules. <button class="btn-link" onclick="Worlds.showCreate()">Start one</button> or join with a link a Storyteller gave you.</p>`)
        + (archived.length ? `<details class="inactive-chronicles-accordion">
            <summary class="inactive-chronicles-summary">Archived worlds (${archived.length})</summary>
            <div class="chronicle-card-grid" style="margin-top:0.75rem">${archived.map(card).join('')}</div>
          </details>` : '');
      App.wireCardMenus(host, async (act, wrap) => {
        const w = list.find(x => x.id === +wrap.closest('[data-wid]').dataset.wid);
        if (act === 'open') this.open(w.id);
        else if (act === 'link') this.copyLink(w.id);
        else if (act === 'leave') this.confirmLeave(w);
        else if (act === 'delete') this.confirmDelete(w);
        else {
          try {
            await this._api('PUT', `/api/worlds/${w.id}/archived`, { archived: act === 'archive' });
            toast(act === 'archive' ? `${w.name} archived.` : `${w.name} is back.`, 'success');
            this.loadDashboard();
          } catch (err) { toast(err.message, 'error'); }
        }
      });
      $$('.world-card', host).forEach(el => {
        const go = () => this.open(+el.dataset.wid);
        el.addEventListener('click', go);
        el.addEventListener('keydown', e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } });
      });
    } catch { host.innerHTML = ''; }
  },

  async copyLink(id) {
    try {
      const w = await this._api('GET', `/api/worlds/${id}`);
      if (!w.join_code) throw new Error('Only approvers and owners can share the join link.');
      if (!w.join_enabled) throw new Error('The join link is turned off. An owner can turn it on from the world page.');
      await navigator.clipboard.writeText(this.linkFor(w.join_code));
      toast('Join link copied.', 'success');
    } catch (err) { toast(err.message || 'Could not copy the link.', 'error'); }
  },

  // ── New world ─────────────────────────────────────────────────────────────
  showCreate() {
    App.showModal('New world', `
      <p class="setting-hint">A world gathers chronicles and settings that several Storytellers share, with its own members and roles. You will be its owner. Chronicles only join when a Storyteller brings them in.</p>
      <div class="form-group"><label class="form-label" for="world-new-name">Name</label>
        <input id="world-new-name" class="form-input" maxlength="80" placeholder="The Windy City" autocomplete="off"></div>
      <div class="form-group"><label class="form-label" for="world-new-desc">What is it? <span class="form-hint">optional</span></label>
        <textarea id="world-new-desc" class="form-input" rows="3" maxlength="2000" placeholder="Our shared Chicago, 1999. Three troupes, one city."></textarea></div>`,
      async () => {
        const name = $('#world-new-name').value.trim();
        if (!name) { toast('Give the world a name.', 'error'); return false; }
        try {
          const w = await this._api('POST', '/api/worlds', { name, description: $('#world-new-desc').value });
          App.closeModal(); toast(`${w.name} is ready.`, 'success'); this.open(w.id);
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Create world');
    setTimeout(() => $('#world-new-name')?.focus(), 30);
  },

  // ── Join with a link ──────────────────────────────────────────────────────
  showJoin(prefill = '') {
    let found = null, t = null;
    App.showModal('Join a world', `
      <div class="form-group"><label class="form-label" for="world-join-code">Join link or code</label>
        <input id="world-join-code" class="form-input" autocomplete="off" spellcheck="false" placeholder="${escHtml(location.origin)}/worlds/join/…" value="${escHtml(prefill)}">
        <div class="form-hint" id="world-join-hint" aria-live="polite">Paste the link a Storyteller gave you.</div></div>
      <div id="world-join-preview"></div>`,
      async () => {
        if (!found) return false;
        try {
          const r = await this._api('POST', `/api/worlds/join/${found.code}`);
          App.closeModal();
          toast(r.already ? `You were already in ${r.name}.` : `You joined ${r.name}.`, 'success');
          this.open(r.id);
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Join world');
    const input = $('#world-join-code'), hint = $('#world-join-hint'), prev = $('#world-join-preview');
    const btn = $('#modal-confirm'); if (btn) btn.disabled = true;
    const look = async () => {
      const code = this.codeFrom(input.value);
      found = null; if (btn) btn.disabled = true; prev.innerHTML = '';
      if (code.length < 6) { hint.textContent = 'Paste the link a Storyteller gave you.'; return; }
      try {
        const w = await this._api('GET', `/api/worlds/join/${code}`);
        found = { ...w, code };
        hint.textContent = w.my_role ? `You are already in this world, as ${this.ROLE_LABEL[w.my_role].toLowerCase()}.` : 'Found it.';
        prev.innerHTML = `<div class="world-join-card"><div class="world-join-name"><span aria-hidden="true">◈</span> ${escHtml(w.name)}</div>
          ${w.description ? `<p>${escHtml(w.description)}</p>` : ''}
          <p class="setting-hint">Owner${w.owners.length === 1 ? '' : 's'}: ${w.owners.map(escHtml).join(', ')} · ${w.members} member${w.members === 1 ? '' : 's'}. You will join as a participant.</p></div>`;
        if (btn) btn.disabled = false;
      } catch (err) { hint.textContent = err.message; }
    };
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(look, 250); });
    if (prefill) look(); else setTimeout(() => input.focus(), 30);
  },

  // ── Leave, delete ─────────────────────────────────────────────────────────
  confirmLeave(w) {
    App.showModal(`Leave ${w.name}?`, `<p>You stop being a member of this world. Your characters and chronicles are not changed.</p>
      <p class="setting-hint">Joining one of its chronicles again, or its join link, brings you back as a participant.</p>`,
      async () => {
        try {
          await this._api('DELETE', `/api/worlds/${w.id}/members/${App.currentUser?.id ?? 'me'}`);
          App.closeModal(); toast(`You left ${w.name}.`); App.showDashboard();
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Leave world');
  },
  confirmDelete(w) {
    App.confirmTypedDelete({
      title: 'Delete world', name: w.name, label: 'Delete world',
      html: `<p>Its members, roles, join link and change log are deleted.</p>
        <p class="setting-hint">Its chronicles and settings are kept, with their Storytellers, no longer in a world.</p>`,
      run: async () => {
        await this._api('DELETE', `/api/worlds/${w.id}`);
        toast(`${w.name} deleted.`);
        await App.showDashboard();
      },
    });
  },

  // ── Moving a chronicle or setting ─────────────────────────────────────────
  // kind: 'chronicle' | 'setting'; item: { id, name, world, setting_id? }
  async showMove(kind, item, after) {
    let targets = [];
    try { targets = await this._api('GET', '/api/worlds/mine/targets'); } catch {}
    const cur = item.world || null;
    const opts = [...targets];
    if (cur && !opts.some(t => t.id === cur.id)) opts.unshift({ id: cur.id, name: cur.name, role: null });
    if (!opts.length) {
      this._info('Move to a world', `<p>You can bring a ${kind} into a world where you are an approver or owner. You are not one in any world yet.</p>
        <p class="setting-hint">Start a world from the main page, or ask a world's owner to make you an approver.</p>`);
      return;
    }
    App.showModal(`Move ${item.name}`, `
      <fieldset class="world-move-list"><legend class="form-label">Which world?</legend>
        <label class="world-move-opt"><input type="radio" name="world-move" value="" ${cur ? '' : 'checked'}> <span>No world</span></label>
        ${opts.map(t => `<label class="world-move-opt"><input type="radio" name="world-move" value="${t.id}" ${cur?.id === t.id ? 'checked' : ''}>
          <span><span aria-hidden="true">◈</span> ${escHtml(t.name)}</span>${t.role ? this.roleChip(t.role) : ''}${cur?.id === t.id ? ' <span class="form-hint">now</span>' : ''}</label>`).join('')}
      </fieldset>
      ${kind === 'chronicle' && item.setting_id ? `<label class="world-move-setting"><input type="checkbox" id="world-move-setting" checked> Bring its setting too</label>` : ''}
      <p class="setting-hint">In a world, the ${kind === 'chronicle' ? 'chronicle’s Storytellers become approvers there and its players participants' : 'setting’s Storytellers become approvers there'}. Taking it out later needs its Storytellers or an owner of the world.</p>`,
      async () => {
        const v = document.querySelector('input[name="world-move"]:checked')?.value || '';
        const to = v ? +v : null;
        if ((cur?.id || null) === to) { App.closeModal(); return false; }
        try {
          const r = await this._api('PUT', `/api/worlds/${kind}/${item.id}`, { world_id: to, with_setting: !!$('#world-move-setting')?.checked });
          App.closeModal();
          const dest = to ? `into ${opts.find(o => o.id === to)?.name}` : 'out of its world';
          toast(`${item.name} moved ${dest}.${r.setting ? (r.setting.moved ? ` Its setting ${r.setting.name} came too.` : ` Its setting stayed where it was: ${r.setting.reason}.`) : ''}`, 'success');
          after?.();
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Move');
  },

  // ── The world page ────────────────────────────────────────────────────────
  async open(id) {
    this._openId = id;
    App.showPage('chronicle');
    Router.set(`/worlds/${id}`, { view: 'world', id });
    const root = $('#chronicle-content');
    root.innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try { this._w = await this._api('GET', `/api/worlds/${id}`); }
    catch (err) { root.innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._render();
  },

  AREA: { factions: 'factions', cast: 'NPCs', places: 'places', threads: 'threads', links: 'ties', relations: 'standing', goals: 'goals',
    events: 'calendar', calendar: 'calendar', turns: 'turns', tables: 'tables', reveals: 'what players know', ties: 'character ties', portraits: 'portraits', prep: 'session prep' },
  NODE: { faction: 'faction', cast: 'NPC', place: 'place' },

  // ── A setting's public face, for editors (worlds phase 6) ──
  async publicFace(wid, sid) {
    let d;
    try { const r = await fetch(`/api/wiki/${wid}/settings/${sid}/public`); d = await r.json(); if (!r.ok) throw new Error(d.error); }
    catch (err) { toast(err.message || 'Could not load the setting.', 'error'); return; }
    this._openId = wid;
    App.showPage('chronicle');
    Router.set(`/worlds/${wid}/settings/${sid}`, { view: 'world-setting', id: wid, sid });
    const waiting = new Map(d.waiting.map(x => [x.page_id, x]));
    const group = (kind, title, rows) => `
      <section class="world-section" aria-labelledby="pf-${kind}-h">
        <div class="world-section-head"><h3 id="pf-${kind}-h" class="world-h">${title} <span class="form-hint">${rows.length}</span></h3>
          <button class="btn-ghost btn-sm" data-pf-new="${kind}">＋ Propose a new ${this.NODE[kind]}</button></div>
        ${rows.length ? `<ul class="pf-list">${rows.map(r => {
          const wait = waiting.get(`setting:${sid}:${kind}:${r.id}`);
          const sub = [r.role, r.faction, r.kind].filter(Boolean).map(escHtml).join(' · ');
          return `<li class="pf-item" data-kind="${kind}" data-id="${r.id}">
            <div class="pf-head"><strong class="pf-name">${escHtml(r.name)}</strong>${sub ? ` <span class="form-hint">${sub}</span>` : ''}</div>
            <p class="pf-text">${r.public_text ? escHtml(r.public_text) : '<span class="form-hint">Nothing written for players yet.</span>'}</p>
            ${wait ? '<p class="wiki-note">A change is waiting for approval.</p>' : `<button class="btn-ghost btn-sm" data-pf-edit>Propose a change</button>`}
          </li>`; }).join('')}</ul>` : '<p class="chronicle-empty-state">Nothing here has been shown to players yet.</p>'}
      </section>`;
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page world-page pf-page">
        <nav class="page-breadcrumb" aria-label="Breadcrumb"><button class="btn-link" id="pf-back">← Back to the world</button></nav>
        <div class="chronicle-page-header"><div><h2 class="section-title" style="margin:0">${escHtml(d.setting.name)}: what players know</h2>
          <p class="setting-hint">The factions, NPCs and places some player has been told about, as players know them. Your changes and additions go to an approver.</p></div></div>
        ${group('faction', 'Factions', d.factions)}${group('cast', 'NPCs', d.cast)}${group('place', 'Places', d.places)}
      </div>`;
    $('#pf-back').addEventListener('click', () => this.open(wid));
    const all = { faction: d.factions, cast: d.cast, place: d.places };
    $$('[data-pf-edit]').forEach(b => b.addEventListener('click', () => {
      const li = b.closest('.pf-item'); const row = all[li.dataset.kind].find(r => r.id === +li.dataset.id);
      this._proposeForm(wid, sid, li.dataset.kind, row);
    }));
    $$('[data-pf-new]').forEach(b => b.addEventListener('click', () => this._proposeForm(wid, sid, b.dataset.pfNew, null)));
    $('.section-title').focus?.();
  },

  _proposeForm(wid, sid, kind, row) {
    const label = this.NODE[kind];
    App.showModal(row ? `Propose a change to ${row.name}` : `Propose a new ${label}`, `
      <div class="form-group"><label class="form-label" for="pf-name">Name</label>
        <input id="pf-name" class="form-input" maxlength="120" value="${escHtml(row?.name || '')}"></div>
      <div class="form-group"><label class="form-label" for="pf-text">What players know</label>
        <textarea id="pf-text" class="form-input" rows="5" maxlength="4000">${escHtml(row?.public_text || '')}</textarea></div>
      <div class="form-group"><label class="form-label" for="pf-msg">Why <span class="form-hint">optional</span></label>
        <input id="pf-msg" class="form-input" maxlength="300" placeholder="We met her in session 3"></div>
      <p class="setting-hint">An approver will look at it before it changes the setting.</p>`, async () => {
      const body = { kind, id: row?.id || null, name: $('#pf-name').value, public_text: $('#pf-text').value, message: $('#pf-msg').value };
      try {
        const r = await fetch(`/api/wiki/${wid}/settings/${sid}/proposals`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error);
        App.closeModal(); toast('Proposed. An approver will look at it.', 'success'); this.publicFace(wid, sid);
      } catch (err) { toast(err.message, 'error'); }
      return false;
    }, 'Propose', 'btn-primary');
    setTimeout(() => $('#pf-name')?.focus(), 30);
  },

  _pageLink(l) {
    const d = l.detail || {};
    if (/^setting:/.test(d.page || '')) return escHtml(d.title || '');
    const w = this._openId;
    return d.page ? `<a href="/worlds/${w}/encyclopedia/${encodeURIComponent(d.page)}" class="world-log-page" data-page="${escHtml(d.page)}"
      onclick="event.preventDefault(); App.showEncyclopedia({ world: ${w}, entry: this.dataset.page })">${escHtml(d.title || d.page)}</a>` : escHtml(d.title || '');
  },

  _logLine(l) {
    const d = l.detail || {}, who = `<strong>${escHtml(l.by)}</strong>`, u = escHtml(d.user || 'someone');
    const role = r => (this.ROLE_LABEL[r] || r || '').toLowerCase();
    const via = { link: 'with the join link', chronicle: 'through a chronicle', storyteller: 'as a Storyteller', created: '' };
    switch (l.action) {
      case 'created': return `${who} started the world`;
      case 'renamed': return `${who} renamed it from ${escHtml(d.from)} to ${escHtml(d.to)}`;
      case 'joined': return d.user_id && d.user !== l.by ? `${u} joined as ${role(d.role)} ${via[d.via] || ''} (${who})` : `${u} joined as ${role(d.role)} ${via[d.via] || ''}`;
      case 'role': return `${who} made ${u} ${role(d.to)} (was ${role(d.from)})`;
      case 'left': return `${u} left`;
      case 'removed': return `${who} removed ${u}`;
      case 'chronicle-in': return `${who} ${d.created ? 'started' : 'brought in'} the chronicle ${escHtml(d.name)}`;
      case 'chronicle-out': return `${who} took out the chronicle ${escHtml(d.name)}`;
      case 'setting-in': return `${who} ${d.created ? 'started' : 'brought in'} the setting ${escHtml(d.name)}`;
      case 'setting-out': return `${who} took out the setting ${escHtml(d.name)}`;
      case 'join-link': return `${who} ${d.change === 'new' ? 'made a new join link' : d.change === 'off' ? 'turned the join link off' : 'turned the join link on'}`;
      case 'cabal-new': return `${who} founded the cabal ${escHtml(d.name)}`;
      case 'cabal-removed': return `${who} disbanded the cabal ${escHtml(d.name)}`;
      case 'archived': return `${who} archived the world`;
      case 'unarchived': return `${who} unarchived the world`;
      case 'wiki-edit': return `${who} edited ${this._pageLink(l)}`;
      case 'wiki-created': return `${who} added the page ${this._pageLink(l)}`;
      case 'wiki-deleted': return `${who} deleted the page ${escHtml(d.title || '')}`;
      case 'wiki-reverted': return `${who} restored an earlier version of ${this._pageLink(l)}`;
      case 'wiki-took-book': return `${who} took the book’s new version of ${this._pageLink(l)}`;
      case 'wiki-kept': return `${who} kept this world’s version of ${this._pageLink(l)} after the book changed`;
      case 'wiki-proposed': return `${who} proposed ${d.kind === 'create' ? 'a new page' : d.kind === 'delete' ? 'deleting' : 'a change to'} ${escHtml(d.title || '')}`;
      case 'wiki-approved': return `${who} approved ${escHtml(d.author || 'a')}’s ${d.kind === 'create' ? 'new page' : d.kind === 'delete' ? 'deletion of' : 'change to'} ${this._pageLink(l)}`;
      case 'wiki-rejected': return `${who} turned down ${escHtml(d.author || 'a')}’s change to ${escHtml(d.title || '')}${d.note ? ` (“${escHtml(d.note)}”)` : ''}`;
      case 'wiki-imported': return `${who} copied ${d.count} page${d.count === 1 ? '' : 's'} in from ${escHtml(d.chronicle || 'a chronicle')}${(d.titles || []).length ? `: ${d.titles.map(escHtml).join(', ')}${d.count > d.titles.length ? '…' : ''}` : ''}`;
      case 'wiki-withdrawn': return `${who} withdrew a change to ${escHtml(d.title || '')}`;
      case 'setting-edit': return `${who} worked on ${escHtml(d.setting || 'a setting')} (${(d.areas || []).map(a => this.AREA[a] || a).join(', ')})`;
      case 'setting-proposed': return `${who} proposed ${d.created ? `a new ${this.NODE[d.kind] || 'entry'}` : 'a change to'} ${escHtml(d.title || '')} in ${escHtml(d.setting || 'a setting')}`;
      case 'setting-approved': return `${who} approved ${escHtml(d.author || 'a')}’s ${d.created ? `new ${this.NODE[d.kind] || 'entry'}` : 'change to'} ${escHtml(d.title || '')} in ${escHtml(d.setting || 'a setting')}`;
      default: return `${who} ${escHtml(l.action)}`;
    }
  },

  _when(at) {
    const d = new Date(String(at).replace(' ', 'T') + 'Z');
    return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  },

  _render() {
    const w = this._w, me = w.my_role, owner = me === 'owner', approver = this.rank(me) >= 2;
    const root = $('#chronicle-content');
    const chron = w.chronicles.map(c => `
      <div class="chronicle-card world-item${c.is_active ? '' : ' chronicle-card-inactive'}${c.i_run || c.i_play ? ' is-openable' : ''}" ${c.i_run ? `data-open-chron="${c.id}" tabindex="0" role="button"` : c.i_play ? `data-play-chron="${c.id}" tabindex="0" role="button"` : ''}>
        <div class="chronicle-card-name">${escHtml(c.name)}${c.is_active ? '' : ' <span class="chronicle-inactive-label">Archived</span>'}</div>
        <div class="chronicle-card-meta"><span>Storyteller${c.storytellers.length === 1 ? '' : 's'}: ${c.storytellers.map(escHtml).join(', ')}</span></div>
        <div class="chronicle-card-footer"><span class="chronicle-member-count">${c.member_count} character${c.member_count === 1 ? '' : 's'}</span>
          ${c.i_run ? '<span class="chronicle-next-session">You run it</span>' : c.i_play ? '<span class="chronicle-next-session">You play in it</span>' : ''}</div>
      </div>`).join('');
    const sets = w.settings.map(s => `
      <div class="chronicle-card world-item${s.archived ? ' chronicle-card-inactive' : ''}${s.i_may ? ' is-openable' : ''}" ${s.i_may ? `data-open-setting="${s.id}" tabindex="0" role="button"` : ''}>
        <div class="chronicle-card-name">${escHtml(s.name)}</div>
        <div class="chronicle-card-meta">${s.year ? `<span>${escHtml(s.year)}</span>` : ''}<span>by ${escHtml(s.owner)}</span></div>
        ${!s.i_may && w.can_propose_settings ? `<div class="chronicle-card-footer"><button class="btn-ghost btn-sm" data-public-setting="${s.id}">What players know</button></div>` : ''}
      </div>`).join('');
    const npcs = (w.npcs || []).map(n => `<li><button class="btn-link" data-open-npc="${n.id}">${escHtml(n.name)}</button> <span class="form-hint">${escHtml(n.chronicle)}</span></li>`).join('');
    const roleSel = m => owner
      ? `<select class="form-input world-role-select" data-role-for="${m.user_id}" aria-label="Role of ${escHtml(m.username)}">
          ${['participant', 'editor', 'approver', 'owner'].map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${this.ROLE_LABEL[r]}</option>`).join('')}</select>`
      : this.roleChip(m.role);
    const members = w.members.map(m => `
      <li class="world-member${m.me ? ' is-me' : ''}">
        <span class="world-member-name">${escHtml(m.username)}${m.me ? ' <span class="form-hint">(you)</span>' : ''}</span>
        <code class="share-id-inline" title="Share ID">${escHtml(m.share_id)}</code>
        <span class="world-member-role">${roleSel(m)}</span>
        <span class="world-member-act">${m.me ? '<button class="btn-ghost btn-sm" data-leave>Leave</button>'
          : owner ? `<button class="btn-ghost btn-sm" data-remove="${m.user_id}" aria-label="Remove ${escHtml(m.username)}">Remove</button>` : ''}</span>
      </li>`).join('');
    const link = w.join_code ? this.linkFor(w.join_code) : '';
    root.innerHTML = `
      <div class="chronicle-page world-page">
        <nav class="page-breadcrumb" aria-label="Breadcrumb"><button class="btn-link" onclick="App.showDashboard()">← Home</button></nav>
        <div class="chronicle-page-header world-head">
          <div class="world-head-text">
            <h2 class="section-title" style="margin:0"><span class="world-glyph" aria-hidden="true">◈</span> <span id="world-title">${escHtml(w.name)}</span>
              ${w.archived ? '<span class="chronicle-inactive-badge">Archived</span>' : ''}</h2>
            <div class="world-head-meta">You are ${this.roleChip(me)} <span class="setting-hint">${escHtml(this.ROLE_HELP[me] || '')}</span></div>
            ${w.description ? `<p class="world-desc">${escHtml(w.description)}</p>` : ''}
          </div>
          <div class="world-head-actions">
            <button class="btn-secondary btn-sm" id="world-codex" onclick="App.showEncyclopedia({ world: ${w.id} })">Encyclopedia</button>
            <button class="btn-secondary btn-sm" id="world-timeline" onclick="Timeline.open(${w.id})">Timeline</button>
            ${w.open_proposals ? `<button class="btn-ghost btn-sm" id="world-approvals" onclick="App.showEncyclopedia({ world: ${w.id}, view: 'approvals' })">Needs approval <span class="codex-badge">${w.open_proposals}</span></button>` : ''}
            ${owner ? '<button class="btn-secondary btn-sm" id="world-edit">✎ Edit</button>' : ''}
          </div>
        </div>

        <div class="world-grid">
          <div class="world-main">
            <section class="world-section" aria-labelledby="world-chron-h">
              <div class="world-section-head"><h3 id="world-chron-h" class="world-h">Chronicles</h3>
                ${approver ? '<button class="btn-ghost btn-sm" id="world-bring-chron">＋ Bring a chronicle in</button>' : ''}</div>
              ${chron ? `<div class="chronicle-card-grid">${chron}</div>` : '<p class="chronicle-empty-state">No chronicles in this world yet.</p>'}
            </section>
            <section class="world-section" id="world-cabals" aria-labelledby="world-cabal-h"></section>
            <section class="world-section" aria-labelledby="world-set-h">
              <div class="world-section-head"><h3 id="world-set-h" class="world-h">Settings</h3>
                ${approver ? '<button class="btn-ghost btn-sm" id="world-bring-setting">＋ Bring a setting in</button>' : ''}</div>
              ${sets ? `<div class="chronicle-card-grid">${sets}</div>` : '<p class="chronicle-empty-state">No settings in this world yet.</p>'}
              ${w.can_open_settings && sets ? '<p class="setting-hint">As an approver or owner you can open and change every setting in this world.</p>'
                : w.can_propose_settings && sets ? '<p class="setting-hint">As an editor you see what players have been told, and can propose changes to it.</p>' : ''}
            </section>
            ${npcs ? `<section class="world-section" aria-labelledby="world-npc-h">
              <div class="world-section-head"><h3 id="world-npc-h" class="world-h">NPC sheets <span class="form-hint">${w.npcs.length}</span></h3></div>
              <ul class="world-npcs">${npcs}</ul>
            </section>` : ''}
            <section class="world-section" aria-labelledby="world-log-h">
              <div class="world-section-head"><h3 id="world-log-h" class="world-h">Change log</h3></div>
              <ol class="world-log">${w.log.map(l => `<li><span class="world-log-text">${this._logLine(l)}</span> <time class="world-log-when">${this._when(l.at)}</time></li>`).join('')}</ol>
            </section>
          </div>
          <aside class="world-side">
            <section class="world-section" aria-labelledby="world-mem-h">
              <div class="world-section-head"><h3 id="world-mem-h" class="world-h">Members <span class="form-hint">${w.members.length}</span></h3></div>
              <ul class="world-members">${members}</ul>
              ${owner ? '<p class="setting-hint">Roles: participants read, editors propose, approvers change and approve, owners manage members.</p>' : ''}
            </section>
            ${approver ? `<section class="world-section" aria-labelledby="world-link-h">
              <div class="world-section-head"><h3 id="world-link-h" class="world-h">Join link</h3></div>
              ${w.join_enabled ? `<div class="world-link-row"><input class="form-input world-link" id="world-link" readonly value="${escHtml(link)}" aria-label="Join link">
                <button class="btn-secondary btn-sm" id="world-link-copy">Copy</button></div>
                <p class="setting-hint">Anyone with it joins as a participant. Players also join on their own when their character joins one of the world's chronicles.</p>`
                : '<p class="setting-hint">The join link is off. Players still join when their character joins one of the world’s chronicles.</p>'}
              ${owner ? `<div class="world-link-actions"><button class="btn-ghost btn-sm" id="world-link-new">New link</button>
                <button class="btn-ghost btn-sm" id="world-link-toggle">${w.join_enabled ? 'Turn off' : 'Turn on'}</button></div>` : ''}
            </section>` : ''}
          </aside>
        </div>
      </div>`;
    this._wire();
    Cabals.attachWorld(w.id);
  },

  _wire() {
    const w = this._w, root = $('#chronicle-content');
    const act = (sel, fn) => $$(sel, root).forEach(el => {
      el.addEventListener('click', fn);
      if (el.getAttribute('role') === 'button') el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn.call(el, e); } });
    });
    act('[data-open-chron]', function () { Chronicle.showDetail(+this.dataset.openChron); });
    act('[data-play-chron]', function () { const c = w.chronicles.find(x => x.id === +this.dataset.playChron); if (c?.setting_id) SettingPlayer.open(c.id, null); else App.showDashboard(); });
    act('[data-open-setting]', function () { SettingUI.open(+this.dataset.openSetting); });
    $$('[data-public-setting]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); Worlds.publicFace(w.id, +b.dataset.publicSetting); }));
    $$('[data-open-npc]').forEach(b => b.addEventListener('click', () => App.viewCharacter(+b.dataset.openNpc)));
    $('#world-edit')?.addEventListener('click', () => this._edit());
    $('#world-bring-chron')?.addEventListener('click', () => this._bring('chronicle'));
    $('#world-bring-setting')?.addEventListener('click', () => this._bring('setting'));
    $('#world-link-copy')?.addEventListener('click', () => navigator.clipboard.writeText($('#world-link').value).then(() => toast('Join link copied.', 'success')));
    $('#world-link-new')?.addEventListener('click', () => {
      App.showModal('A new join link?', '<p>The current link stops working. Anyone who already joined stays.</p>', async () => {
        try { await this._api('POST', `/api/worlds/${w.id}/join-code`); App.closeModal(); toast('New join link made.', 'success'); this.open(w.id); }
        catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Make a new link');
    });
    $('#world-link-toggle')?.addEventListener('click', async () => {
      try { await this._api('PUT', `/api/worlds/${w.id}/join`, { enabled: !w.join_enabled }); this.open(w.id); }
      catch (err) { toast(err.message, 'error'); }
    });
    $$('[data-role-for]', root).forEach(sel => sel.addEventListener('change', async () => {
      const m = w.members.find(x => x.user_id === +sel.dataset.roleFor);
      try {
        await this._api('PUT', `/api/worlds/${w.id}/members/${m.user_id}`, { role: sel.value });
        toast(`${m.username} is now ${this.ROLE_LABEL[sel.value].toLowerCase()}.`, 'success');
        this.open(w.id);
      } catch (err) { toast(err.message, 'error'); sel.value = m.role; }
    }));
    $$('[data-remove]', root).forEach(b => b.addEventListener('click', () => {
      const m = w.members.find(x => x.user_id === +b.dataset.remove);
      App.showModal(`Remove ${m.username}?`, `<p>${escHtml(m.username)} stops being a member of ${escHtml(w.name)}. Their characters are not changed.</p>
        <p class="setting-hint">If one of their characters joins a chronicle here again, they come back as a participant.</p>`, async () => {
        try { await this._api('DELETE', `/api/worlds/${w.id}/members/${m.user_id}`); App.closeModal(); toast(`${m.username} removed.`); this.open(w.id); }
        catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Remove');
    }));
    $('[data-leave]', root)?.addEventListener('click', () => this.confirmLeave(w));
  },

  _edit() {
    const w = this._w;
    App.showModal('Edit world', `
      <div class="form-group"><label class="form-label" for="world-ed-name">Name</label>
        <input id="world-ed-name" class="form-input" maxlength="80" value="${escHtml(w.name)}"></div>
      <div class="form-group"><label class="form-label" for="world-ed-desc">What is it?</label>
        <textarea id="world-ed-desc" class="form-input" rows="4" maxlength="2000">${escHtml(w.description || '')}</textarea></div>`,
      async () => {
        try { await this._api('PUT', `/api/worlds/${w.id}`, { name: $('#world-ed-name').value, description: $('#world-ed-desc').value }); App.closeModal(); this.open(w.id); }
        catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Save');
  },

  // Pick one of my chronicles or settings that is not in this world yet
  async _bring(kind) {
    const w = this._w;
    let items = [];
    try {
      items = kind === 'chronicle'
        ? (await this._api('GET', '/api/chronicles')).map(c => ({ id: c.id, name: c.name, world: c.world, setting_id: c.setting_id, archived: !c.is_active }))
        : (await this._api('GET', '/api/living-settings')).map(s => ({ id: s.id, name: s.name, world: s.world, archived: s.archived }));
    } catch {}
    items = items.filter(i => i.world?.id !== w.id);
    if (!items.length) {
      this._info(`Bring a ${kind} in`, `<p>All the ${kind}s you ${kind === 'chronicle' ? 'run' : 'work on'} are already in this world, or you have none yet.</p>`);
      return;
    }
    App.showModal(`Bring a ${kind} in`, `
      <fieldset class="world-move-list"><legend class="form-label">Your ${kind}s</legend>
        ${items.map((i, n) => `<label class="world-move-opt"><input type="radio" name="world-bring" value="${i.id}" ${n ? '' : 'checked'}>
          <span>${escHtml(i.name)}</span>${i.world ? `<span class="form-hint">now in ${escHtml(i.world.name)}</span>` : ''}${i.archived ? '<span class="form-hint">archived</span>' : ''}</label>`).join('')}
      </fieldset>
      ${kind === 'chronicle' ? '<label class="world-move-setting"><input type="checkbox" id="world-bring-setting-too" checked> Bring its setting too</label>' : ''}
      <p class="setting-hint">${kind === 'chronicle' ? 'Its Storytellers become approvers here and its players participants.' : 'Its Storytellers become approvers here.'}</p>`,
      async () => {
        const id = +document.querySelector('input[name="world-bring"]:checked')?.value;
        if (!id) return false;
        try {
          const r = await this._api('PUT', `/api/worlds/${kind}/${id}`, { world_id: w.id, with_setting: !!$('#world-bring-setting-too')?.checked });
          App.closeModal();
          const it = items.find(i => i.id === id);
          toast(`${it.name} is now in ${w.name}.${r.setting ? (r.setting.moved ? ` Its setting ${r.setting.name} came too.` : ` Its setting stayed where it was: ${r.setting.reason}.`) : ''}`, 'success');
          this.open(w.id);
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, 'Bring it in');
  },
};
