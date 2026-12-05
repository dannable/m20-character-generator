// The Web, step 6b (WEB-PLAN-2026-12-04.md): the session journal.
// Each session's recap, and the factions, NPCs, places and threads that were in
// play in it. The Storyteller sees every chronicle's sessions on the Journal
// tab and, on a node's panel, the sessions it came up in. Players see the
// recaps the Storyteller shared, naming only what their character knows.
// Depends on globals from app.js ($, $$, escHtml, toast) and on SettingUI,
// SettingPlayer, SessionUI and WebModel.

// Shared by both sides
const Journal = {
  dates(s, fmt) {
    if (!s.ingame_start) return '';
    const o = { day: 'numeric', month: 'short', year: 'numeric' };
    return s.ingame_end && s.ingame_end !== s.ingame_start ? `${fmt(s.ingame_start, o)} – ${fmt(s.ingame_end, o)}` : fmt(s.ingame_start, o);
  },
  title(s) { return `Session ${s.number}${s.title ? ': ' + escHtml(s.title) : ''}`; },
  paras(text) { return String(text || '').split(/\n{2,}/).filter(p => p.trim()).map(p => `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>`).join(''); },
};

// ── The Storyteller ──────────────────────────────────────────────────────────
Object.assign(SettingUI, {
  _journalSessions() { return [...(this._d.sessions || [])].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)) || b.number - a.number); },
  _journalNodes(sessionId) {
    const g = this._webAll || WebModel.build(this._d);
    return (this._d.appearances || []).filter(a => a.session_id === sessionId).map(a => ({ a, n: g.byKey.get(WebModel.key(a.kind, a.id)) })).filter(x => x.n);
  },
  _journalHTML() {
    const all = this._journalSessions(), chs = this._d.chronicles || [];
    const pick = this._journalChron && chs.some(c => c.id === this._journalChron) ? this._journalChron : null;
    const list = all.filter(s => !pick || s.chronicle_id === pick);
    if (!all.length) return `<div class="chronicle-empty-state setting-empty"><p><strong>No sessions yet.</strong></p>
      <p>Sessions are run from a chronicle’s page. Their recaps, and what was in play in each, collect here.</p></div>`;
    return `<div class="setting-toolbar journal-toolbar">
        <p class="setting-hint">Each session’s recap, newest first, with what was in play. Share a recap from the session screen and the players read it on their Setting page.</p>
        ${chs.length > 1 ? `<select class="form-input" id="journal-chron" aria-label="Chronicle"><option value="">All chronicles</option>${chs.map(c => `<option value="${c.id}"${c.id === pick ? ' selected' : ''}>${escHtml(c.name)}</option>`).join('')}</select>` : ''}
      </div>
      <div class="journal-list">${list.map(s => {
        const nodes = this._journalNodes(s.id), dates = Journal.dates(s, (d, o) => this._date(d, o));
        return `<article class="journal-entry" data-sid="${s.id}">
          <header>
            <h3>${Journal.title(s)}</h3>
            <div class="journal-meta">${chs.length > 1 ? `<span>${escHtml(s.chronicle_name)}</span>` : ''}${dates ? `<span>${escHtml(dates)}</span>` : ''}
              ${s.status === 'active' ? '<span class="session-badge session-badge-live">Live</span>' : ''}
              ${s.recap ? (s.recap_shared ? '<span class="badge badge--sm badge--success">Shared with players</span>' : '<span class="badge badge--sm">Private</span>') : ''}</div>
            <button class="btn-ghost btn-sm" data-open-session="${s.id}">Open session</button>
          </header>
          ${s.recap ? `<div class="journal-recap">${Journal.paras(s.recap)}</div>` : '<p class="setting-hint">No recap yet.</p>'}
          ${nodes.length ? `<div class="journal-featured"><span class="web-filter-h">In play</span>${nodes.map(({ a, n }) => `<button class="chip journal-chip${n.line ? ' setting-line-' + n.line : ''}" data-web-node="${escHtml(n.key)}">${escHtml(n.name)}${a.revealed ? ' <span aria-label="revealed to the players" title="Revealed to the players">✓</span>' : ''}</button>`).join('')}</div>` : ''}
        </article>`;
      }).join('') || '<p class="setting-hint">No sessions in this chronicle yet.</p>'}</div>`;
  },
  _wireJournal() {
    $('#journal-chron')?.addEventListener('change', e => { this._journalChron = +e.target.value || null; this._render(); });
    $$('[data-open-session]').forEach(b => b.addEventListener('click', () => this._openSession(+b.dataset.openSession)));
    $$('[data-web-node]').forEach(b => b.addEventListener('click', () => this._goWebNode(b.dataset.webNode)));
  },
  _openSession(id) {
    const s = (this._d.sessions || []).find(x => x.id === id); if (!s) return;
    SessionUI.open({ id: s.chronicle_id, name: s.chronicle_name }, s.id);
  },
  _goWebNode(key) {
    const W = this._webState(); W.sel = { type: 'node', key }; W.panel = null; W.focusKey = key;
    this._goTab('web'); this._webCenterOn?.(key);
  },

  // On a node's panel: the sessions it was in play in
  _journalNodeHTML(n) {
    const ids = new Set((this._d.appearances || []).filter(a => a.kind === n.kind && a.id === n.id).map(a => a.session_id));
    const list = this._journalSessions().filter(s => ids.has(s.id));
    if (!list.length) return '';
    const many = (this._d.chronicles || []).length > 1;
    return `<h4>In sessions <span class="setting-count">${list.length}</span></h4>
      <ul class="web-ties journal-node-list">${list.slice(0, 8).map(s => `<li><button class="web-tie-name" data-open-session="${s.id}">${Journal.title(s)}</button>
        <span class="web-tie-phrase">${many ? escHtml(s.chronicle_name) + ' · ' : ''}${escHtml(Journal.dates(s, (d, o) => this._date(d, o)) || '')}</span>
        ${s.recap ? `<span class="journal-node-recap">${escHtml(this._webShort(s.recap, 140))}</span>` : ''}</li>`).join('')}</ul>`;
  },
});

// ── The player ───────────────────────────────────────────────────────────────
Object.assign(SettingPlayer, {
  _journalHTML() {
    const d = this._d, list = d.journal || [];
    if (!list.length) return `<div class="chronicle-empty-state"><p><strong>Nothing in the journal yet.</strong></p>
      <p>When the Storyteller shares a session’s recap, it appears here.</p></div>`;
    const g = WebModel.build(d.web || {});
    return `<div class="journal-list">${list.map(s => {
      const names = (s.featured || []).map(k => g.byKey.get(k)).filter(Boolean);
      const dates = Journal.dates(s, (x, o) => this._date(x, o));
      return `<article class="journal-entry">
        <header><h3>${Journal.title(s)}</h3>${dates ? `<div class="journal-meta"><span>${escHtml(dates)}</span></div>` : ''}</header>
        <div class="journal-recap">${Journal.paras(s.recap)}</div>
        ${names.length ? `<div class="journal-featured"><span class="web-filter-h">Featuring</span>${names.map(n => `<span class="chip journal-chip${n.line ? ' setting-line-' + n.line : ''}">${escHtml(n.name)}</span>`).join('')}</div>` : ''}
      </article>`;
    }).join('')}</div>`;
  },
});

// The player's map: a node's panel lists the shared sessions it was in
Object.assign(SettingUI, {
  _journalViewNodeHTML(n) {
    const list = (this._d.journal || []).filter(s => (s.featured || []).includes(n.key));
    if (!list.length) return '';
    return `<h4>In sessions <span class="setting-count">${list.length}</span></h4>
      <ul class="web-ties journal-node-list">${list.slice(0, 8).map(s => `<li><strong>${Journal.title(s)}</strong>
        <span class="journal-node-recap">${escHtml(this._webShort(s.recap, 140))}</span></li>`).join('')}</ul>`;
  },
});
