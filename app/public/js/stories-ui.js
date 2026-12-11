// Stories, chapters and scenes (STORIES-PLAN-2026-12-10, phase 1).
//
// A chronicle is made of stories, alone or in story arcs; a story of
// chapters; a chapter of scenes (M20 core p. 384). Storytellers build them
// here: /chronicles/:id/stories, a story at /chronicles/:id/stories/:sid, a
// chapter at /chronicles/:id/chapters/:chid. Players read the story so far:
// what has been played. Depends on globals from app.js ($, $$, escHtml, toast,
// App, Router, Chronicle).
const Stories = {
  _cid: null,
  _d: null,
  _nodes: new Map(),     // setting id -> { places, cast, threads }

  STATUS: {
    planned: 'Planned', running: 'Running', finished: 'Finished',
    sketch: 'Sketch', ready: 'Ready', playing: 'Playing', played: 'Played', skipped: 'Skipped',
  },
  KIND: { scene: 'Scene', decision: 'Decision point', downtime: 'Downtime' },
  KIND_ICON: { scene: '◆', decision: '⟡', downtime: '☾' },

  _api(method, url, body) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(async r => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || 'Request failed'); return b; });
  },
  _base() { return `/api/chronicles/${this._cid}`; },
  async _load() { this._d = await this._api('GET', `${this._base()}/stories`); return this._d; },
  // After a change: keep the reply (the whole structure) and redraw
  async _do(method, url, body, then) {
    try { const r = await this._api(method, url, body); if (r.stories) this._d = { ...this._d, ...r }; then ? then(r) : this._redraw(); return r; }
    catch (err) { toast(err.message, 'error'); return null; }
  },
  _redraw() { this._view?.(); },

  _chip(status) { return `<span class="story-chip story-chip-${escHtml(status)}">${escHtml(this.STATUS[status] || status)}</span>`; },
  _story(id) { return this._d.stories.find(s => s.id === id); },
  _chapter(id) { for (const s of this._d.stories) { const ch = (s.chapters || []).find(c => c.id === id); if (ch) return { ch, story: s }; } return null; },
  _when(sc) {
    if (!sc.at_date && !sc.at_time) return '';
    const d = sc.at_date ? Wiki.dateText(sc.at_date, { short: true }) : '';
    const len = sc.duration_min ? ` · ${sc.duration_min >= 60 ? `${Math.round(sc.duration_min / 6) / 10} h` : `${sc.duration_min} min`}` : '';
    return `${d}${sc.at_time ? `${d ? ', ' : ''}${sc.at_time}` : ''}${len}`;
  },
  async _nodesFor(sid) {
    if (!sid) return { places: [], cast: [], threads: [] };
    if (!this._nodes.has(sid)) this._nodes.set(sid, await this._api('GET', `${this._base()}/stories/setting/${sid}`));
    return this._nodes.get(sid);
  },
  _page(html) {
    $('#chronicle-content').innerHTML = `<div class="chronicle-page stories-page">${html}</div>`;
    $('#stories-back')?.addEventListener('click', ev => { const t = ev.currentTarget.dataset; t.story ? this.openStory(this._cid, +t.story) : t.top ? this.open(this._cid) : Chronicle.showDetail(this._cid); });
    $$('[data-chron-map]').forEach(b => b.addEventListener('click', () => SettingUI.openChronicleMap(this._cid, { setting: +b.dataset.chronMap || null })));
    $('.stories-page .section-title')?.focus({ preventScroll: true });
  },
  // The chronicle map of a setting (chronicle-map.js)
  _mapBtn(sid) { return `<button class="btn-ghost btn-sm" data-chron-map="${sid || ''}" title="The places, NPCs, threads and characters this chronicle uses, on a map of its own">⌖ Chronicle map</button>`; },
  // Story text, its [[links]] as buttons (note-links.js); players see map links as names
  _t(text, player = false) { return NoteLinks.html(text, this._cid, { player, world: this._d?.chronicle?.world_id }); },
  _crumb(label, data = '') { return `<nav class="page-breadcrumb" aria-label="Breadcrumb"><button class="btn-link" id="stories-back" ${data}>← ${escHtml(label)}</button></nav>`; },

  // ── The chronicle's stories ──
  async open(cid) {
    this._cid = cid; this._nodes.clear();
    App.showPage('chronicle');
    Router.set(`/chronicles/${cid}/stories`, { view: 'stories', id: cid });
    $('#chronicle-content').innerHTML = '<div class="chronicle-loading">Loading…</div>';
    try { await this._load(); } catch (err) { $('#chronicle-content').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    this._view = () => this._overview();
    this._overview();
  },

  _overview() {
    const d = this._d, st = d.role === 'st';
    if (!st) return this._playerView();
    const storyRow = s => {
      const playing = s.chapters.find(c => c.status === 'playing');
      return `<li><button type="button" class="story-row" data-story="${s.id}">
        <span class="story-row-title">${escHtml(s.title)}</span> ${this._chip(s.status)}
        <span class="story-row-meta">${(s.cabals || []).length ? `${Cabals.GLYPH} ${s.cabals.map(c => escHtml(c.name)).join(', ')} · ` : ''}${s.chapters.length} chapter${s.chapters.length === 1 ? '' : 's'}${playing ? ` · now: ${escHtml(playing.title)}` : ''}${s.setting_id ? ` · in ${escHtml(s.setting_name)}` : ''}</span></button></li>`;
    };
    const loose = d.stories.filter(s => !s.arc_id);
    this._page(`
      ${this._crumb(d.chronicle.name)}
      <div class="chronicle-page-header">
        <div><h2 class="section-title" style="margin:0" tabindex="-1">${escHtml(d.chronicle.name)}: stories</h2>
          <p class="setting-hint">Primary setting: ${d.chronicle.setting_name ? escHtml(d.chronicle.setting_name) : 'none yet'}. A chronicle is made of stories, alone or in story arcs; stories of chapters (usually a session each); chapters of scenes.</p></div>
        <div class="chronicle-page-actions">
          ${this._mapBtn(null)}
          <button class="btn-secondary btn-sm" id="story-add-arc">＋ Story arc</button>
          <button class="btn-primary btn-sm" id="story-add">＋ Story</button>
        </div>
      </div>
      ${d.arcs.map(a => `<section class="story-arc" aria-labelledby="arc-h-${a.id}">
        <div class="story-arc-head"><h3 id="arc-h-${a.id}" class="world-h">${escHtml(a.title)}</h3> ${this._chip(a.status)}
          <button class="btn-ghost btn-sm" data-edit-arc="${a.id}" aria-label="Edit ${escHtml(a.title)}">✎ Edit</button>
          <button class="btn-ghost btn-sm" data-add-in-arc="${a.id}">＋ Story in this arc</button></div>
        ${a.summary ? `<p class="story-summary">${this._t(a.summary)}</p>` : ''}
        <ul class="story-list">${d.stories.filter(s => s.arc_id === a.id).map(storyRow).join('') || '<li class="chronicle-empty-state">No stories in this arc yet.</li>'}</ul>
      </section>`).join('')}
      <section class="story-arc" aria-labelledby="arc-h-0">
        <div class="story-arc-head"><h3 id="arc-h-0" class="world-h">${d.arcs.length ? 'Stories on their own' : 'Stories'}</h3></div>
        <ul class="story-list">${loose.map(storyRow).join('') || '<li class="chronicle-empty-state">No stories yet. Start one, or just start a session: it makes the first for you.</li>'}</ul>
      </section>`);
    $('#story-add-arc').addEventListener('click', () => this._arcForm(null));
    $('#story-add').addEventListener('click', () => this._storyForm(null));
    $$('[data-add-in-arc]').forEach(b => b.addEventListener('click', () => this._storyForm(null, +b.dataset.addInArc)));
    $$('[data-edit-arc]').forEach(b => b.addEventListener('click', () => this._arcForm(d.arcs.find(a => a.id === +b.dataset.editArc))));
    $$('[data-story]').forEach(b => b.addEventListener('click', () => this.openStory(this._cid, +b.dataset.story)));
  },

  // Players: the story so far
  _playerView() {
    const d = this._d;
    const story = s => `<article class="story-read">
      <h4 class="story-read-title">${escHtml(s.title)} ${this._chip(s.status)}</h4>
      ${(s.cabals || []).length ? `<p class="form-hint">Following ${s.cabals.map(c => escHtml(c.name)).join(', ')}</p>` : ''}
      ${s.summary ? `<p class="story-summary">${this._t(s.summary, true)}</p>` : ''}
      ${s.chapters.map(ch => `<section class="story-read-chapter"><h5>${escHtml(ch.title)}${ch.status === 'playing' ? ' <span class="form-hint">in progress</span>' : ''}</h5>
        ${ch.summary ? `<p class="story-summary">${this._t(ch.summary, true)}</p>` : ''}
        ${ch.scenes.length ? `<ol class="story-read-scenes">${ch.scenes.map(sc => `<li><strong>${escHtml(sc.title)}</strong>${this._when(sc) ? ` <span class="form-hint">${escHtml(this._when(sc))}</span>` : ''}
          ${sc.public_text ? `<p>${this._t(sc.public_text, true)}</p>` : ''}</li>`).join('')}</ol>` : ''}</section>`).join('')}
    </article>`;
    const loose = d.stories.filter(s => !s.arc_id);
    this._page(`
      ${this._crumb(d.chronicle.name)}
      <h2 class="section-title" tabindex="-1">${escHtml(d.chronicle.name)}: the story so far</h2>
      ${(d.chronicle.cabals || []).map(c => `<p class="story-cabal"><span class="cabal-glyph" aria-hidden="true">${Cabals.GLYPH}</span> <strong>${escHtml(c.name)}</strong>${c.members.length ? `: ${c.members.map(escHtml).join(', ')}` : ''}${c.description ? `<br><span class="form-hint">${escHtml(c.description)}</span>` : ''}</p>`).join('')}
      ${!d.stories.length ? '<p class="chronicle-empty-state">Nothing has been played yet.</p>' : ''}
      ${d.arcs.map(a => `<section class="story-arc"><h3 class="world-h">${escHtml(a.title)}</h3>${a.summary ? `<p class="story-summary">${this._t(a.summary, true)}</p>` : ''}
        ${d.stories.filter(s => s.arc_id === a.id).map(story).join('')}</section>`).join('')}
      ${loose.map(story).join('')}`);
  },

  // ── Forms ──
  _settingOptions(current, inherit) {
    return `<option value="">${escHtml(inherit)}</option>${this._d.settings.map(s => `<option value="${s.id}" ${current === s.id ? 'selected' : ''}>${escHtml(s.name)}${s.primary ? ' (primary)' : ''}</option>`).join('')}`;
  },
  _statusOptions(list, cur) { return list.map(k => `<option value="${k}" ${k === cur ? 'selected' : ''}>${this.STATUS[k]}</option>`).join(''); },
  _textFields(x, { players = 'Players’ summary', playersHint = 'players see this once it has been played' } = {}) {
    return `<div class="form-group"><label class="form-label" for="sf-summary">${players} <span class="form-hint">${playersHint}</span></label>
        <textarea id="sf-summary" class="form-input" rows="3" maxlength="8000" data-note-links aria-describedby="sf-links-hint">${escHtml(x?.summary ?? x?.public_text ?? '')}</textarea></div>
      <div class="form-group"><label class="form-label" for="sf-notes">Storyteller notes <span class="form-hint">only Storytellers see these</span></label>
        <textarea id="sf-notes" class="form-input" rows="4" maxlength="20000" data-note-links aria-describedby="sf-links-hint">${escHtml(x?.notes || '')}</textarea></div>
      <p class="form-hint" id="sf-links-hint">Type <kbd>[[</kbd> to link a faction, NPC, place, thread, character, cabal or encyclopedia page.</p>`;
  },
  _form(title, html, save, { del } = {}) {
    App.showModal(title, `<form id="story-form" novalidate>${html}</form>`, async () => {
      const v = (sel) => $(sel)?.value;
      if ($('#sf-title') && !v('#sf-title').trim()) { toast('It needs a title.', 'error'); $('#sf-title').focus(); return; }
      const ok = await save(v); if (ok) App.closeModal();
    }, 'Save', 'btn-primary');
    // Tall forms stay inside the viewport (App.closeModal undoes this)
    const box = document.querySelector('.modal-box');
    if (box) { box.classList.add('setting-modal'); box.style.maxWidth = 'min(640px, 100% - 24px)'; }
    $('.modal-footer .setting-modal-delete')?.remove();
    if (del) {
      $('.modal-footer').insertAdjacentHTML('afterbegin', '<button type="button" class="btn-danger btn-sm setting-modal-delete" id="sf-del">Delete</button>');
      $('#sf-del').addEventListener('click', async () => { if (await del()) App.closeModal(); });
    }
    $('#story-form').addEventListener('submit', ev => { ev.preventDefault(); $('#modal-confirm').click(); });
    NoteLinks.attachAll($('#story-form'), this._cid);
    // Focus now, not after a delay: a delayed focus can land mid-typing
    $('#sf-title')?.focus();
  },

  _arcForm(a) {
    this._form(a ? `Story arc: ${a.title}` : 'New story arc', `
      <div class="form-group"><label class="form-label" for="sf-title">Title</label><input id="sf-title" class="form-input" maxlength="160" value="${escHtml(a?.title || '')}"></div>
      <p class="setting-hint">A story arc gathers stories with a shared theme, object, character or situation.</p>
      ${a ? `<div class="form-group"><label class="form-label" for="sf-status">Status</label><select id="sf-status" class="form-select">${this._statusOptions(['planned', 'running', 'finished'], a.status)}</select></div>` : ''}
      ${this._textFields(a)}`, async v => {
      const body = { title: v('#sf-title'), summary: v('#sf-summary'), notes: v('#sf-notes'), ...(a ? { status: v('#sf-status') } : {}) };
      return this._do(a ? 'PUT' : 'POST', a ? `${this._base()}/arcs/${a.id}` : `${this._base()}/arcs`, body);
    }, { del: a ? async () => confirm(`Delete the arc “${a.title}”? Its stories stay, on their own.`) && this._do('DELETE', `${this._base()}/arcs/${a.id}`) : null });
  },

  _storyForm(s, arcId = null) {
    const d = this._d;
    this._form(s ? `Story: ${s.title}` : 'New story', `
      <div class="form-group"><label class="form-label" for="sf-title">Title</label><input id="sf-title" class="form-input" maxlength="160" value="${escHtml(s?.title || '')}"></div>
      <div class="wiki-two">
        <div class="form-group"><label class="form-label" for="sf-arc">Story arc</label>
          <select id="sf-arc" class="form-select"><option value="">None: a story on its own</option>${d.arcs.map(a => `<option value="${a.id}" ${(s ? s.arc_id : arcId) === a.id ? 'selected' : ''}>${escHtml(a.title)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="sf-setting">Setting</label>
          <select id="sf-setting" class="form-select">${this._settingOptions(s?.setting_id ?? null, `The primary setting${d.chronicle.setting_name ? ` (${d.chronicle.setting_name})` : ''}`)}</select></div></div>
      ${s ? `<div class="form-group"><label class="form-label" for="sf-status">Status</label><select id="sf-status" class="form-select">${this._statusOptions(['planned', 'running', 'finished'], s.status)}</select></div>` : ''}
      ${(d.chronicle.cabals || []).length ? `<fieldset class="wiki-fieldset"><legend class="form-label">Follows <span class="form-hint">the cabals this story is about</span></legend>
        ${d.chronicle.cabals.map(c => `<label class="web-check"><input type="checkbox" name="sf-cabal" value="${c.id}"${(s ? (s.cabals || []).some(x => x.id === c.id) : d.chronicle.cabals.length === 1) ? ' checked' : ''}> ${escHtml(c.name)}</label>`).join('')}</fieldset>` : ''}
      ${this._textFields(s)}`, async v => {
      const body = { title: v('#sf-title'), arc_id: +v('#sf-arc') || null, setting_id: +v('#sf-setting') || null, summary: v('#sf-summary'), notes: v('#sf-notes'), ...(s ? { status: v('#sf-status') } : {}),
        ...((d.chronicle.cabals || []).length ? { cabal_ids: $$('input[name="sf-cabal"]:checked').map(x => +x.value) } : {}) };
      return this._do(s ? 'PUT' : 'POST', s ? `${this._base()}/stories/${s.id}` : `${this._base()}/stories`, body, r => s ? this._redraw() : this.openStory(this._cid, r.id));
    }, { del: s ? async () => confirm(`Delete the story “${s.title}”, its chapters and their scenes? This can’t be undone.`) && this._do('DELETE', `${this._base()}/stories/${s.id}`, null, () => this.open(this._cid)) : null });
  },

  _chapterForm(story, ch) {
    this._form(ch ? `Chapter: ${ch.title}` : 'New chapter', `
      <div class="form-group"><label class="form-label" for="sf-title">Title</label><input id="sf-title" class="form-input" maxlength="160" value="${escHtml(ch?.title || `Chapter ${story.chapters.length + 1}`)}"></div>
      <div class="wiki-two">
        <div class="form-group"><label class="form-label" for="sf-setting">Setting</label>
          <select id="sf-setting" class="form-select">${this._settingOptions(ch?.setting_id ?? null, `The story’s (${story.setting_name || 'none'})`)}</select></div>
        <div class="form-group"><label class="form-label" for="sf-date">Starts <span class="form-hint">in game</span></label>
          <input id="sf-date" type="date" class="form-input" value="${escHtml(ch?.start_date || '')}"></div></div>
      ${ch ? `<div class="form-group"><label class="form-label" for="sf-status">Status</label><select id="sf-status" class="form-select">${this._statusOptions(['sketch', 'ready', 'playing', 'played'], ch.status)}</select></div>` : ''}
      ${this._textFields(ch)}`, async v => {
      const body = { title: v('#sf-title'), setting_id: +v('#sf-setting') || null, start_date: v('#sf-date'), summary: v('#sf-summary'), notes: v('#sf-notes'), ...(ch ? { status: v('#sf-status') } : {}) };
      return this._do(ch ? 'PUT' : 'POST', ch ? `${this._base()}/chapters/${ch.id}` : `${this._base()}/stories/${story.id}/chapters`, body, r => ch ? this._redraw() : this.openChapter(this._cid, r.id));
    }, { del: ch ? async () => confirm(`Delete “${ch.title}” and its scenes? This can’t be undone.`) && this._do('DELETE', `${this._base()}/chapters/${ch.id}`, null, () => this.openStory(this._cid, story.id)) : null });
  },

  // ── A story and its chapters ──
  async openStory(cid, id) {
    if (this._cid !== cid || !this._d) { this._cid = cid; try { await this._load(); } catch (err) { return toast(err.message, 'error'); } }
    if (this._d.role !== 'st') return this.open(cid);
    App.showPage('chronicle');
    Router.set(`/chronicles/${cid}/stories/${id}`, { view: 'story', id: cid, story: id });
    this._view = () => this._storyView(id);
    this._storyView(id);
  },
  _storyView(id) {
    const s = this._story(id);
    if (!s) return this.open(this._cid);
    const arc = this._d.arcs.find(a => a.id === s.arc_id);
    this._page(`
      ${this._crumb('All stories', 'data-top="1"')}
      <div class="chronicle-page-header">
        <div><p class="story-kicker">${arc ? `Story arc: ${escHtml(arc.title)}` : 'A story'} · ${this._chip(s.status)} · in ${escHtml(s.setting_name || 'no setting yet')}${(s.cabals || []).length ? ` · follows ${s.cabals.map(c => escHtml(c.name)).join(', ')}` : ''}</p>
          <h2 class="section-title" style="margin:0" tabindex="-1">${escHtml(s.title)}</h2>
          ${s.summary ? `<p class="story-summary">${this._t(s.summary)}</p>` : ''}
          ${s.notes ? `<details class="story-notes"><summary>Storyteller notes</summary><p>${this._t(s.notes)}</p></details>` : ''}</div>
        <div class="chronicle-page-actions">
          ${this._mapBtn(s.setting)}
          <button class="btn-secondary btn-sm" id="story-edit">✎ Edit story</button>
          <button class="btn-primary btn-sm" id="chapter-add">＋ Chapter</button>
        </div>
      </div>
      <h3 class="world-h">Chapters</h3>
      ${s.chapters.length ? `<ol class="chapter-list">${s.chapters.map((ch, i) => `<li class="chapter-row">
        <button type="button" class="chapter-open" data-chapter="${ch.id}">
          <span class="chapter-title">${escHtml(ch.title)}</span> ${this._chip(ch.status)}
          <span class="story-row-meta">${ch.scenes.length} scene${ch.scenes.length === 1 ? '' : 's'}${ch.sessions.length ? ` · played in session${ch.sessions.length > 1 ? 's' : ''} ${ch.sessions.map(x => x.number).join(', ')}` : ''}${ch.setting_id ? ` · in ${escHtml(ch.setting_name)}` : ''}${ch.start_date ? ` · from ${escHtml(Wiki.dateText(ch.start_date, { short: true }))}` : ''}</span></button>
        <span class="chapter-move">
          <button class="btn-ghost btn-sm" data-move="${ch.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${escHtml(ch.title)} earlier">↑</button>
          <button class="btn-ghost btn-sm" data-move="${ch.id}" data-dir="1" ${i === s.chapters.length - 1 ? 'disabled' : ''} aria-label="Move ${escHtml(ch.title)} later">↓</button></span>
      </li>`).join('')}</ol>` : '<p class="chronicle-empty-state">No chapters yet. Sketch the first.</p>'}`);
    $('#story-edit').addEventListener('click', () => this._storyForm(s));
    $('#chapter-add').addEventListener('click', () => this._chapterForm(s, null));
    $$('[data-chapter]').forEach(b => b.addEventListener('click', () => this.openChapter(this._cid, +b.dataset.chapter)));
    $$('[data-move]').forEach(b => b.addEventListener('click', () => this._move(s.chapters, +b.dataset.move, +b.dataset.dir, 'chapters')));
  },

  // Swap an item with its neighbour, by rewriting the order of the list
  async _move(list, id, dir, kind) {
    const i = list.findIndex(x => x.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const order = list.map(x => x.id); [order[i], order[j]] = [order[j], order[i]];
    for (let k = 0; k < order.length; k++) {
      const item = list.find(x => x.id === order[k]);
      if (item.sort !== k) await this._api('PUT', `${this._base()}/${kind}/${order[k]}`, { sort: k }).catch(() => {});
    }
    await this._load(); this._redraw();
  },

  // ── A chapter and its scenes ──
  async openChapter(cid, id) {
    if (this._cid !== cid || !this._d) { this._cid = cid; try { await this._load(); } catch (err) { return toast(err.message, 'error'); } }
    if (this._d.role !== 'st') return this.open(cid);
    App.showPage('chronicle');
    Router.set(`/chronicles/${cid}/chapters/${id}`, { view: 'chapter', id: cid, chapter: id });
    this._view = () => this._chapterView(id);
    this._chapterView(id);
  },
  _chapterView(id) {
    const f = this._chapter(id);
    if (!f) return this.open(this._cid);
    const { ch, story } = f;
    const outline = this._olUseOutline();
    const name = sid => ch.scenes.find(x => x.id === sid)?.title || '?';
    const scene = (sc, i) => {
      const out = ch.links.filter(l => l.from === sc.id);
      return `<li class="scene-card scene-${sc.kind} scene-status-${sc.status}" data-scene="${sc.id}">
        <div class="scene-head"><span class="scene-icon" aria-hidden="true">${this.KIND_ICON[sc.kind]}</span>
          <strong class="scene-title">${escHtml(sc.title)}</strong> ${this._chip(sc.status)}
          ${this._when(sc) ? `<span class="scene-when">${escHtml(this._when(sc))}</span>` : ''}</div>
        <div class="scene-meta">${sc.kind !== 'scene' ? `<span>${this.KIND[sc.kind]}</span>` : ''}${sc.place ? `<span>📍 ${escHtml(sc.place)}</span>` : ''}
          ${sc.setting_id ? `<span>in ${escHtml(sc.setting_name)}</span>` : ''}
          ${sc.cast.length ? `<span>NPCs: ${sc.cast.map(c => escHtml(c.name || '?')).join(', ')}</span>` : ''}
          ${sc.threads.length ? `<span>Threads: ${sc.threads.map(t => escHtml(t.name || '?')).join(', ')}</span>` : ''}</div>
        ${sc.public_text ? `<p class="scene-text">${this._t(sc.public_text)}</p>` : ''}
        ${sc.notes ? `<details class="story-notes"><summary>Storyteller notes</summary><p>${this._t(sc.notes)}</p></details>` : ''}
        ${out.length ? `<p class="scene-next">${sc.kind === 'decision' ? 'Branches' : 'Leads to'}: ${out.map(l => `${escHtml(name(l.to))}${l.label ? ` <span class="form-hint">(${escHtml(l.label)})</span>` : ''}`).join(' · ')}</p>` : ''}
        <div class="scene-actions">
          <button class="btn-ghost btn-sm" data-scene-edit="${sc.id}">✎ Edit</button>
          ${sc.status !== 'played' ? `<button class="btn-ghost btn-sm" data-scene-played="${sc.id}">Mark played</button>` : ''}
          <button class="btn-ghost btn-sm" data-scene-after="${sc.id}">＋ Next scene</button>
          <button class="btn-ghost btn-sm" data-scene-move="${sc.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move earlier">↑</button>
          <button class="btn-ghost btn-sm" data-scene-move="${sc.id}" data-dir="1" ${i === ch.scenes.length - 1 ? 'disabled' : ''} aria-label="Move later">↓</button></div>
      </li>`;
    };
    this._page(`
      ${this._crumb(story.title, `data-story="${story.id}"`)}
      <div class="chronicle-page-header">
        <div><p class="story-kicker">Chapter · ${this._chip(ch.status)} · in ${escHtml(ch.setting_name || 'no setting yet')}${ch.start_date ? ` · from ${escHtml(Wiki.dateText(ch.start_date))}` : ''}${ch.sessions.length ? ` · session${ch.sessions.length > 1 ? 's' : ''} ${ch.sessions.map(x => x.number).join(', ')}` : ''}</p>
          <h2 class="section-title" style="margin:0" tabindex="-1">${escHtml(ch.title)}</h2>
          ${ch.summary ? `<p class="story-summary">${this._t(ch.summary)}</p>` : ''}
          ${ch.notes ? `<details class="story-notes"><summary>Storyteller notes</summary><p>${this._t(ch.notes)}</p></details>` : ''}</div>
        <div class="chronicle-page-actions">
          ${this._mapBtn(ch.setting)}
          <button class="btn-secondary btn-sm" id="chapter-edit">✎ Edit chapter</button>
          <button class="btn-secondary btn-sm" id="scene-add-decision">＋ Decision point</button>
          <button class="btn-primary btn-sm" id="scene-add">＋ Scene</button>
        </div>
      </div>
      <div class="ol-head"><h3 class="world-h">Scenes</h3>
        ${window.innerWidth < 760 ? '' : `<div class="ol-switch" role="group" aria-label="Show the scenes as">
          <button class="btn-ghost btn-sm${outline ? ' is-on' : ''}" data-chview="outline" aria-pressed="${outline}">Outline</button>
          <button class="btn-ghost btn-sm${outline ? '' : ' is-on'}" data-chview="list" aria-pressed="${!outline}">List</button></div>`}</div>
      ${outline ? this._olHTML(ch) : ch.scenes.length ? `<ol class="scene-list">${ch.scenes.map(scene).join('')}</ol>` : '<p class="chronicle-empty-state">No scenes yet. Sketch them: where, who, what happens.</p>'}`);
    $$('[data-chview]').forEach(b => b.addEventListener('click', () => { localStorage.setItem('chapterView', b.dataset.chview); this._redraw(); }));
    if (outline) { this._olRender(ch); this._olWire(ch); }
    $('#chapter-edit').addEventListener('click', () => this._chapterForm(story, ch));
    $('#scene-add').addEventListener('click', () => this._sceneForm(ch, null, { kind: 'scene' }));
    $('#scene-add-decision').addEventListener('click', () => this._sceneForm(ch, null, { kind: 'decision' }));
    $$('[data-scene-edit]').forEach(b => b.addEventListener('click', () => this._sceneForm(ch, ch.scenes.find(x => x.id === +b.dataset.sceneEdit))));
    $$('[data-scene-after]').forEach(b => b.addEventListener('click', () => this._sceneForm(ch, null, { kind: 'scene', after: +b.dataset.sceneAfter })));
    $$('[data-scene-played]').forEach(b => b.addEventListener('click', () => this._do('PUT', `${this._base()}/scenes/${b.dataset.scenePlayed}`, { status: 'played' })));
    $$('[data-scene-move]').forEach(b => b.addEventListener('click', () => this._move(ch.scenes, +b.dataset.sceneMove, +b.dataset.dir, 'scenes')));
  },

  async _sceneForm(ch, sc, { kind = 'scene', after = null, at = null, y = null } = {}) {
    const k = sc?.kind || kind;
    const sid0 = sc ? sc.setting : ch.setting;
    let nodes;
    try { nodes = await this._nodesFor(sid0); } catch { nodes = { places: [], cast: [], threads: [] }; }
    const checks = (name, list, chosen) => list.length ? `<div class="scene-checks">${list.map(x => `<label class="web-check"><input type="checkbox" name="${name}" value="${x.id}" ${chosen.includes(x.id) ? 'checked' : ''}> ${escHtml(x.name)}${x.status === 'dead' ? ' <span class="form-hint">(dead)</span>' : ''}</label>`).join('')}</div>` : '<p class="form-hint">None in this setting yet.</p>';
    const others = ch.scenes.filter(x => x.id !== sc?.id);
    const links = sc ? ch.links.filter(l => l.from === sc.id) : [];
    this._form(sc ? `${this.KIND[k]}: ${sc.title}` : `New ${this.KIND[k].toLowerCase()}`, `
      <div class="form-group"><label class="form-label" for="sf-title">Title</label><input id="sf-title" class="form-input" maxlength="160" value="${escHtml(sc?.title || '')}" placeholder="${k === 'decision' ? 'Do they follow him?' : 'The Chantry House burns'}"></div>
      <div class="wiki-two">
        <div class="form-group"><label class="form-label" for="sf-kind">Kind</label><select id="sf-kind" class="form-select">${Object.entries(this.KIND).map(([v, l]) => `<option value="${v}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="sf-status">Status</label><select id="sf-status" class="form-select">${this._statusOptions(['sketch', 'planned', 'played', 'skipped'], sc?.status || 'sketch')}</select></div></div>
      <div class="form-group"><label class="form-label" for="sf-setting">Setting</label>
        <select id="sf-setting" class="form-select">${this._settingOptions(sc?.setting_id ?? null, `The chapter’s (${ch.setting_name || 'none'})`)}</select>
        <p class="form-hint">Change it and save to pick places and NPCs from the new setting.</p></div>
      <div class="form-group"><label class="form-label" for="sf-place">Where</label>
        <select id="sf-place" class="form-select"><option value="">Nowhere in particular</option>${nodes.places.map(p => `<option value="${p.id}" ${sc?.place_id === p.id ? 'selected' : ''}>${escHtml(p.name)}</option>`).join('')}</select></div>
      <fieldset class="wiki-fieldset"><legend class="form-label">NPCs</legend>${checks('sf-cast', nodes.cast, (sc?.cast || []).map(c => c.id))}</fieldset>
      <fieldset class="wiki-fieldset"><legend class="form-label">Threads</legend>${checks('sf-thread', nodes.threads, (sc?.threads || []).map(t => t.id))}</fieldset>
      <div class="wiki-two">
        <div class="form-group"><label class="form-label" for="sf-date">When <span class="form-hint">in game</span></label><input id="sf-date" type="date" class="form-input" value="${escHtml(sc?.at_date || at?.date || ch.start_date || '')}"></div>
        <div class="form-group"><label class="form-label" for="sf-time">Time</label><input id="sf-time" type="time" class="form-input" value="${escHtml(sc?.at_time || at?.time || '')}"></div></div>
      <div class="form-group"><label class="form-label" for="sf-len">Length <span class="form-hint">minutes, in game</span></label><input id="sf-len" type="number" min="0" class="form-input" value="${sc?.duration_min || ''}"></div>
      ${this._textFields({ public_text: sc?.public_text, notes: sc?.notes }, { players: 'What players learn', playersHint: 'players see this once the scene is played' })}
      ${sc && others.length ? `<fieldset class="wiki-fieldset"><legend class="form-label">${k === 'decision' ? 'Branches' : 'Leads to'}</legend>
        ${links.map(l => `<div class="wiki-row"><span>${escHtml(others.find(o => o.id === l.to)?.title || '?')}${l.label ? ` <span class="form-hint">(${escHtml(l.label)})</span>` : ''}</span>
          <button type="button" class="btn-ghost btn-sm" data-unlink="${l.id}" aria-label="Remove this link">✕</button></div>`).join('')}
        <div class="wiki-row"><select id="sf-link-to" class="form-select" aria-label="Scene"><option value="">Choose a scene…</option>${others.map(o => `<option value="${o.id}">${escHtml(o.title)}</option>`).join('')}</select>
          <input id="sf-link-label" class="form-input" maxlength="120" placeholder="${k === 'decision' ? 'If they…' : 'Label (optional)'}" aria-label="Label">
          <button type="button" class="btn-ghost btn-sm" id="sf-link-add">Link</button></div></fieldset>` : ''}`,
    async v => {
      const settingId = +v('#sf-setting') || null;
      const body = { title: v('#sf-title'), kind: v('#sf-kind'), status: v('#sf-status'), setting_id: settingId,
        at_date: v('#sf-date'), at_time: v('#sf-time'), duration_min: +v('#sf-len') || 0, public_text: v('#sf-summary'), notes: v('#sf-notes') };
      // Places and NPCs belong to a setting: changing it clears them
      const effective = settingId || ch.setting;
      if (effective === sid0) {
        body.place_id = +v('#sf-place') || null;
        body.cast_ids = $$('input[name="sf-cast"]:checked').map(x => +x.value);
        body.thread_ids = $$('input[name="sf-thread"]:checked').map(x => +x.value);
      } else { body.place_id = null; body.cast_ids = []; body.thread_ids = []; }
      if (after) body.after = after;
      if (!sc && y !== null) body.y = y;
      return this._do(sc ? 'PUT' : 'POST', sc ? `${this._base()}/scenes/${sc.id}` : `${this._base()}/chapters/${ch.id}/scenes`, body);
    }, { del: sc ? async () => confirm(`Delete the scene “${sc.title}”?`) && this._do('DELETE', `${this._base()}/scenes/${sc.id}`) : null });
    $('#sf-link-add')?.addEventListener('click', async () => {
      const to = +$('#sf-link-to').value; if (!to) return;
      const r = await this._do('POST', `${this._base()}/chapters/${ch.id}/links`, { from: sc.id, to, label: $('#sf-link-label').value });
      if (r) { App.closeModal(); this._sceneForm(this._chapter(ch.id).ch, this._chapter(ch.id).ch.scenes.find(x => x.id === sc.id)); }
    });
    $$('[data-unlink]').forEach(b => b.addEventListener('click', async () => {
      const r = await this._do('DELETE', `${this._base()}/links/${b.dataset.unlink}`);
      if (r) { App.closeModal(); this._sceneForm(this._chapter(ch.id).ch, this._chapter(ch.id).ch.scenes.find(x => x.id === sc.id)); }
    }));
  },
};
