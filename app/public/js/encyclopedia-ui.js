// The Encyclopedia (WORLDS-PLAN-2026-12-07, phase 2): search every trait,
// ability, Background, Sphere, merit and flaw, rote, wonder, faction and the
// rest, filter by type, game line, book and tags, and read an entry with its
// book references (and the book's own text, for Awakened accounts).
//
//   /encyclopedia                 search
//   /encyclopedia/<entry id>      one entry
//   /worlds/<id>/encyclopedia[/<entry id>]   a world's own encyclopedia (phase 4)
//   /worlds/<id>/approvals                   its changes waiting for approval
//
// Codex.entryHTML(e) renders an entry on its own, so the split-screen panel
// (phase 3) can reuse it.
const Codex = {
  state: { q: '', type: '', line: '', tags: [], offset: 0, limit: 40, can: null, canFor: null, fallen: false, world: null, changed: false },
  _meta: null,
  _metaFor: undefined,
  _worlds: null,
  _entry: null,
  _seq: 0,

  LINE_LABEL: { all: 'All lines', mage: 'Mage', sorcerer: 'Sorcerer', mortal: 'Mortal', vampire: 'Vampire', werewolf: 'Werewolf',
    wraith: 'Wraith', changeling: 'Changeling', hunter: 'Hunter' },

  async _get(url) {
    const r = await fetch(url);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'The encyclopedia could not be reached.');
    return d;
  },

  // The baseline, or the chosen world's own encyclopedia
  api(path) { return this.state.world ? `/api/wiki/${this.state.world}${path}` : `/api/codex${path}`; },
  inWorld() { return !!this.state.world; },
  async loadMeta(force = false) {
    if (!force && this._meta && this._metaFor === this.state.world) return this._meta;
    const m = await this._get(this.api('/meta'));
    if (this.state.world && !m.books) m.books = (await this._baseMeta()).books;
    this._meta = m; this._metaFor = this.state.world;
    return m;
  },
  async _baseMeta() { if (!this._base) this._base = await this._get('/api/codex/meta'); return this._base; },
  async setWorld(id) {
    const w = id ? +id : null;
    this.state.world = w;
    localStorage.setItem('m20.codex.world', w ? String(w) : '');
  },

  // opts: { q, type, tags, entry, forChar, world (id, or 0 for the books), view: 'approvals' }
  async init(opts = {}) {
    const root = $('#encyclopedia-content'); if (!root) return;
    const s = this.state;
    if (!this._worlds) { try { this._worlds = (await this._get('/api/worlds')).filter(w => !w.archived); } catch { this._worlds = []; } }
    if (opts.world !== undefined) await this.setWorld(opts.world);
    else if (s.world === null) { const saved = +localStorage.getItem('m20.codex.world'); if (saved) await this.setWorld(saved); }
    if (s.world && !this._worlds.some(w => w.id === s.world)) await this.setWorld(null);
    if (opts.forChar) {
      const sp = opts.forChar.spheres || {};
      s.can = Object.fromEntries(Object.entries(sp).filter(([, v]) => +v > 0));
      s.canFor = opts.forChar.name || 'This character';
      s.fallen = !!opts.forChar.nephandi_origin || /nephand/i.test(opts.forChar.affiliation || '');
      s.type = 'rote'; s.q = ''; s.tags = []; s.line = ''; s.offset = 0;
    }
    if (opts.q !== undefined) s.q = opts.q;
    if (opts.type !== undefined) s.type = opts.type;
    if (opts.tags) s.tags = opts.tags;
    if (opts.changed !== undefined) s.changed = !!opts.changed;
    if (this._metaFor !== s.world || !this._meta) {
      root.innerHTML = '<div class="grimoire-loading">Opening the encyclopedia…</div>';
      try { await this.loadMeta(true); }
      catch (err) { root.innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    }
    this._shell();
    await this.search();
    if (opts.view === 'approvals' && s.world) await Wiki.queue();
    else if (opts.entry) await this.openEntry(opts.entry, { push: false });
    else this._setPath(null);
  },

  _setPath(id, extra = '') {
    const root = this.state.world ? `/worlds/${this.state.world}/encyclopedia` : '/encyclopedia';
    const path = extra ? `/worlds/${this.state.world}/${extra}` : (id ? `${root}/${encodeURIComponent(id)}` : root);
    if (location.pathname !== path) history.replaceState({ page: 'encyclopedia', entry: id || null, world: this.state.world }, '', path);
  },

  typeLabel(t, plural = false) { const m = this._meta?.types.find(x => x.id === t); return m ? (plural ? m.plural : m.label) : t; },
  tagLabel(t) {
    const [k, ...v] = t.split(':'); const val = v.join(':').replace(/-/g, ' ');
    const names = { book: 'Book', sphere: 'Sphere', category: 'Category', kind: 'Kind', cost: 'Cost', faction: 'Faction', chapter: 'Chapter',
      affinity: 'Affinity', class: 'Class', rating: 'Rating' };
    if (k === 'book') { const b = this._meta?.books.find(x => x.book.toLowerCase().replace(/[^a-z0-9]+/g, '-') === v.join(':')); return `Book: ${b ? b.title : val}`; }
    return v.length ? `${names[k] || k}: ${val}` : k.replace(/-/g, ' ');
  },

  _shell() {
    const root = $('#encyclopedia-content'), s = this.state, m = this._meta;
    root.innerHTML = `
      <div class="codex">
        <header class="codex-head">
          <div>
            <h2 class="codex-title">${m.world ? `${escHtml(m.world.name)}: Encyclopedia` : 'Encyclopedia'}</h2>
            <p class="codex-sub">${m.world
              ? `This world’s own copy of the encyclopedia. ${m.changed ? `${m.changed} page${m.changed === 1 ? '' : 's'} changed or added here; the` : 'The'} rest follow${m.changed ? '' : 's'} the books. You are ${escHtml(Wiki.roleText(m.role))}.`
              : `${m.total.toLocaleString()} entries: traits, Abilities, Backgrounds, Spheres, merits and flaws, rotes, wonders, factions and more, with their books and pages.${m.book_text ? ' Entries with the book’s own text show it below their summary.' : ''}`}</p>
          </div>
          <div class="codex-head-actions">
            ${this._worlds.length ? `<label class="codex-world-pick"><span class="form-hint">Encyclopedia of</span>
              <select id="codex-world" class="form-select">
                <option value="">The books</option>
                ${this._worlds.map(w => `<option value="${w.id}" ${w.id === s.world ? 'selected' : ''}>${escHtml(w.name)}</option>`).join('')}
              </select></label>` : ''}
            ${m.world && m.can.propose ? `<button class="btn-secondary btn-sm" id="codex-new-page">＋ New page</button>` : ''}
            ${m.world ? `<button class="btn-ghost btn-sm" id="codex-approvals">Needs approval${m.open_proposals ? ` <span class="codex-badge">${m.open_proposals}</span>` : ''}</button>` : ''}
            ${m.world ? '' : `<button class="btn-ghost btn-sm" id="codex-old-grimoire" onclick="App.showGrimoire()" title="The rote finder, and your own custom rotes, merits, Backgrounds and wonders">Rote finder &amp; custom content →</button>`}
          </div>
        </header>
        <div class="codex-search-row">
          <label class="sr-only" for="codex-q">Search the encyclopedia</label>
          <input id="codex-q" class="form-input codex-q" type="search" autocomplete="off" spellcheck="false" placeholder="Search, or try sphere:forces, book:m20, cost:3" value="${escHtml(s.q)}">
          <button class="btn-secondary btn-sm codex-filters-btn" id="codex-filters-btn" aria-expanded="false" aria-controls="codex-facets">Filters</button>
        </div>
        <div id="codex-active" class="codex-active" aria-live="polite"></div>
        <div class="codex-body">
          <aside class="codex-facets" id="codex-facets" aria-label="Filters"></aside>
          <section class="codex-results" aria-label="Results"><div id="codex-results"></div></section>
          <article class="codex-entry" id="codex-entry" aria-label="Entry" hidden></article>
        </div>
      </div>`;
    let t = null;
    $('#codex-q').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { s.q = e.target.value; s.offset = 0; this.search(); }, 200); });
    $('#codex-world')?.addEventListener('change', async e => {
      await this.setWorld(e.target.value || null);
      s.offset = 0; s.changed = false; this._entry = null;
      this.init({});
    });
    $('#codex-new-page')?.addEventListener('click', () => Wiki.edit(null));
    $('#codex-approvals')?.addEventListener('click', () => Wiki.queue());
    $('#codex-filters-btn').addEventListener('click', () => {
      const f = $('#codex-facets'), open = !f.classList.contains('is-open');
      f.classList.toggle('is-open', open); $('#codex-filters-btn').setAttribute('aria-expanded', String(open));
    });
  },

  async search() {
    const s = this.state, seq = ++this._seq;
    const p = new URLSearchParams();
    if (s.q) p.set('q', s.q);
    if (s.type) p.set('type', s.type);
    if (s.line) p.set('line', s.line);
    if (s.tags.length) p.set('tags', s.tags.join(','));
    if (s.can) p.set('can', JSON.stringify(s.can));
    if (s.fallen) p.set('fallen', '1');
    if (s.changed && s.world) p.set('changed', '1');
    p.set('limit', s.limit); p.set('offset', s.offset);
    let d;
    try { d = await this._get(this.api(`/search?${p}`)); }
    catch (err) { $('#codex-results').innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    if (seq !== this._seq) return;
    this._last = d;
    this._renderActive(d);
    this._renderFacets(d);
    this._renderResults(d);
  },

  _renderActive(d) {
    const s = this.state, chips = [];
    if (s.canFor) chips.push(`<span class="codex-chip codex-chip-can">Rotes ${escHtml(s.canFor)} can cast <span class="form-hint">(${Object.entries(s.can || {}).map(([k, v]) => `${escHtml(k[0].toUpperCase() + k.slice(1))} ${v}`).join(', ') || 'no Spheres'})</span>
      <button type="button" data-clear="can" aria-label="Show all rotes">✕</button></span>`);
    if (s.changed) chips.push(`<span class="codex-chip">Changed in this world <button type="button" data-clear="changed" aria-label="Show every page">✕</button></span>`);
    if (s.type) chips.push(`<span class="codex-chip">${escHtml(this.typeLabel(s.type, true))} <button type="button" data-clear="type" aria-label="Clear type">✕</button></span>`);
    if (s.line) chips.push(`<span class="codex-chip">${escHtml(this.LINE_LABEL[s.line] || s.line)} <button type="button" data-clear="line" aria-label="Clear game line">✕</button></span>`);
    for (const t of s.tags) chips.push(`<span class="codex-chip">${escHtml(this.tagLabel(t))} <button type="button" data-clear-tag="${escHtml(t)}" aria-label="Remove ${escHtml(this.tagLabel(t))}">✕</button></span>`);
    const el = $('#codex-active');
    el.innerHTML = `<span class="codex-count">${d.total.toLocaleString()} ${d.total === 1 ? 'entry' : 'entries'}</span>${chips.join('')}${chips.length > 1 ? '<button type="button" class="btn-link codex-clear-all" data-clear="all">Clear all</button>' : ''}`;
    $$('[data-clear]', el).forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.clear;
      if (k === 'can' || k === 'all') { s.can = null; s.canFor = null; s.fallen = false; }
      if (k === 'type' || k === 'all') s.type = '';
      if (k === 'changed' || k === 'all') s.changed = false;
      if (k === 'line' || k === 'all') s.line = '';
      if (k === 'all') { s.tags = []; s.q = ''; $('#codex-q').value = ''; }
      s.offset = 0; this.search();
    }));
    $$('[data-clear-tag]', el).forEach(b => b.addEventListener('click', () => { s.tags = s.tags.filter(t => t !== b.dataset.clearTag); s.offset = 0; this.search(); }));
  },

  _renderFacets(d) {
    const s = this.state, m = this._meta;
    if (!d.facets) return;
    const groups = {};
    for (const t of m.types) (groups[t.group] = groups[t.group] || []).push(t);
    const typeBtn = t => {
      const n = d.facets.type[t.id] || 0;
      return `<button type="button" class="codex-facet${s.type === t.id ? ' is-on' : ''}" data-type="${t.id}" ${n || s.type === t.id ? '' : 'disabled'} aria-pressed="${s.type === t.id}">
        <span>${escHtml(t.plural)}</span><span class="codex-facet-n">${n}</span></button>`;
    };
    const lines = Object.entries(d.facets.line).sort((a, b) => b[1] - a[1]);
    const tags = d.facets.tags.filter(x => !s.tags.includes(x.tag)).slice(0, 24);
    $('#codex-facets').innerHTML = `
      ${s.world ? `<div class="codex-facet-group"><h3 class="codex-facet-h">This world</h3>
        <button type="button" class="codex-facet${s.changed ? ' is-on' : ''}" id="codex-changed" aria-pressed="${s.changed}"><span>Changed or added here</span><span class="codex-facet-n">${m.changed || 0}</span></button></div>` : ''}
      <div class="codex-facet-group"><h3 class="codex-facet-h">Type</h3>
        ${Object.entries(groups).map(([g, ts]) => `<div class="codex-facet-sub"><div class="codex-facet-subh">${escHtml(g)}</div>${ts.map(typeBtn).join('')}</div>`).join('')}
      </div>
      <div class="codex-facet-group"><h3 class="codex-facet-h">Game line</h3>
        ${lines.map(([l, n]) => `<button type="button" class="codex-facet${s.line === l ? ' is-on' : ''}" data-line="${escHtml(l)}" aria-pressed="${s.line === l}"><span>${escHtml(this.LINE_LABEL[l] || l)}</span><span class="codex-facet-n">${n}</span></button>`).join('')}
      </div>
      ${tags.length ? `<div class="codex-facet-group"><h3 class="codex-facet-h">Narrow by tag</h3><div class="codex-tagcloud">
        ${tags.map(x => `<button type="button" class="codex-tag" data-tag="${escHtml(x.tag)}">${escHtml(this.tagLabel(x.tag))} <span class="codex-facet-n">${x.count}</span></button>`).join('')}
      </div></div>` : ''}`;
    const f = $('#codex-facets');
    $('#codex-changed', f)?.addEventListener('click', () => { s.changed = !s.changed; s.offset = 0; this.search(); });
    $$('[data-type]', f).forEach(b => b.addEventListener('click', () => { s.type = s.type === b.dataset.type ? '' : b.dataset.type; s.offset = 0; this.search(); }));
    $$('[data-line]', f).forEach(b => b.addEventListener('click', () => { s.line = s.line === b.dataset.line ? '' : b.dataset.line; s.offset = 0; this.search(); }));
    $$('[data-tag]', f).forEach(b => b.addEventListener('click', () => { s.tags.push(b.dataset.tag); s.offset = 0; this.search(); }));
  },

  refText(r) { return `${r.book.length <= 6 ? r.book : r.title}${r.page ? ` p. ${r.page}${r.to ? `–${r.to}` : ''}` : ''}`; },

  _renderResults(d) {
    const s = this.state, el = $('#codex-results');
    if (!d.results.length) {
      el.innerHTML = `<p class="chronicle-empty-state">Nothing matches.${s.tags.length || s.type || s.line || s.can ? ' Try removing a filter.' : ''}</p>`;
      return;
    }
    el.innerHTML = `<ol class="codex-list">${d.results.map(r => `
      <li><button type="button" class="codex-hit${this._entry?.id === r.id ? ' is-current' : ''}" data-id="${escHtml(r.id)}">
        <span class="codex-hit-top"><span class="codex-hit-title">${escHtml(r.title)}</span>
          <span class="codex-type-chip codex-type-${escHtml(r.type)}">${escHtml(this.typeLabel(r.type))}</span>
          ${r.line && r.line !== 'mage' && r.line !== 'all' ? `<span class="codex-line">${escHtml(this.LINE_LABEL[r.line] || r.line)}</span>` : ''}
          ${r.world ? `<span class="codex-world-mark">${r.world.created ? 'New here' : 'Changed here'}${r.world.hidden ? ' · Storytellers only' : ''}</span>` : ''}</span>
        ${r.summary ? `<span class="codex-hit-sum">${escHtml(r.summary)}</span>` : ''}
        ${r.refs.length ? `<span class="codex-hit-ref">${r.refs.map(x => escHtml(this.refText(x))).join(' · ')}</span>` : ''}
      </button></li>`).join('')}</ol>
      ${d.total > d.limit ? `<nav class="codex-pager" aria-label="Pages">
        <button class="btn-ghost btn-sm" data-page="-1" ${d.offset ? '' : 'disabled'}>← Previous</button>
        <span>${d.offset + 1}–${Math.min(d.offset + d.limit, d.total)} of ${d.total.toLocaleString()}</span>
        <button class="btn-ghost btn-sm" data-page="1" ${d.offset + d.limit < d.total ? '' : 'disabled'}>Next →</button></nav>` : ''}`;
    $$('.codex-hit', el).forEach(b => b.addEventListener('click', () => this.openEntry(b.dataset.id)));
    $$('[data-page]', el).forEach(b => b.addEventListener('click', () => {
      s.offset = Math.max(0, s.offset + (+b.dataset.page) * s.limit); this.search();
      $('.codex-results')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }));
  },

  async openEntry(id, { push = true } = {}) {
    let e;
    try { e = await this._get(this.api(`/entry/${encodeURIComponent(id)}`)); }
    catch (err) { toast(err.message, 'error'); return; }
    this._entry = e;
    const el = this.pane(`${this.entryHTML(e, { actions: true })}`);
    if (!el) return;
    this._wireEntry(el);
    if (e.wiki) Wiki.wireEntry(el, e);
    $$('.codex-hit').forEach(b => b.classList.toggle('is-current', b.dataset.id === e.id));
    if (push) this._setPath(e.id);
    el.querySelector('.codex-entry-title')?.focus({ preventScroll: true });
  },

  // Redraw the header (counts) and results after a change
  async _shellKeep() { this._shell(); await this.search(); },

  // Show something in the right-hand pane (an entry, a form, history…)
  pane(html, { back = 'results' } = {}) {
    const el = $('#codex-entry'); if (!el) return null;
    el.hidden = false;
    el.innerHTML = `<button type="button" class="btn-link codex-back" id="codex-back">← Back to ${back}</button>${html}`;
    $('.codex')?.classList.add('has-entry');
    $('#codex-back', el).addEventListener('click', () => this.closeEntry());
    el.scrollTop = 0;
    if (window.matchMedia('(max-width: 1199px)').matches) window.scrollTo({ top: 0, behavior: 'instant' });
    return el;
  },

  closeEntry() {
    this._entry = null;
    const el = $('#codex-entry'); if (el) { el.hidden = true; el.innerHTML = ''; }
    $('.codex')?.classList.remove('has-entry');
    $$('.codex-hit.is-current').forEach(b => b.classList.remove('is-current'));
    this._setPath(null);
  },

  _paras: t => String(t || '').split(/\n{2,}|\r\n\r\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${escHtml(p).replace(/\n/g, '<br>')}</p>`).join(''),

  // An entry on its own (used here and by the split-screen panel)
  entryHTML(e, { actions = false } = {}) {
    const tags = e.tags.filter(t => !t.startsWith('type:') && !t.startsWith('line:'));
    const md = !!(e.wiki && e.wiki.changed);
    const prose = t => md ? Wiki.md(t) : this._paras(t);
    return `
      ${e.wiki ? Wiki.bannerHTML(e, { actions }) : ''}
      <header class="codex-entry-head">
        <div class="codex-entry-kicker"><span class="codex-type-chip codex-type-${escHtml(e.type)}">${escHtml(e.type_label)}</span>
          ${e.line ? `<span class="codex-line">${escHtml(this.LINE_LABEL[e.line] || e.line)}</span>` : ''}${e.when?.date ? `<span class="codex-when">${escHtml(Wiki.whenText(e.when))}</span>` : ''}${e.group ? `<span class="codex-group">${escHtml(e.group)}</span>` : ''}</div>
        <h3 class="codex-entry-title" tabindex="-1">${escHtml(e.title)}</h3>
        ${e.aka?.length ? `<div class="codex-aka">Also: ${e.aka.map(escHtml).join(', ')}</div>` : ''}
        ${e.refs.length ? `<div class="codex-refs">${e.refs.map(r => `<span class="codex-ref" title="${escHtml(r.title)}">📖 ${escHtml(this.refText(r))}</span>`).join('')}</div>` : ''}
      </header>
      ${e.summary ? `<div class="codex-summary">${prose(e.summary)}</div>` : ''}
      ${e.text ? `<div class="codex-text">${prose(e.text)}</div>` : ''}
      ${e.stats.length ? `<dl class="codex-stats">${e.stats.map(([k, v]) => `<div><dt>${escHtml(k)}</dt><dd>${escHtml(String(v))}</dd></div>`).join('')}</dl>` : ''}
      ${e.levels.length ? `<ol class="codex-levels">${e.levels.map(l => `<li><span class="codex-level-label">${escHtml(l.label)}</span><span>${escHtml(l.text)}</span></li>`).join('')}</ol>` : ''}
      ${e.book_text && !e.book_text.locked ? `<details class="codex-book" open><summary>From the book <span class="form-hint">${escHtml(e.book_text.title)}${e.book_text.page ? `, p. ${e.book_text.page}` : ''}</span></summary>
        <div class="codex-book-text">${this._paras(e.book_text.text)}</div></details>` : ''}
      ${e.secret ? `<section class="codex-secret" aria-label="Storytellers only"><h4>Storytellers only</h4>${Wiki.md(e.secret)}</section>` : ''}
      ${tags.length ? `<div class="codex-entry-tags">${tags.map(t => `<button type="button" class="codex-tag" data-entry-tag="${escHtml(t)}">${escHtml(this.tagLabel(t))}</button>`).join('')}</div>` : ''}
      ${e.related.length ? `<section class="codex-related"><h4>Related</h4><ul>${e.related.map(r => `<li><button type="button" class="btn-link" data-related="${escHtml(r.id)}">${escHtml(r.title)}</button> <span class="form-hint">${escHtml(this.typeLabel(r.type))}</span></li>`).join('')}</ul></section>` : ''}`;
  },

  _wireEntry(el) {
    $$('[data-related]', el).forEach(b => b.addEventListener('click', () => this.openEntry(b.dataset.related)));
    $$('[data-entry-tag]', el).forEach(b => b.addEventListener('click', () => {
      const t = b.dataset.entryTag;
      if (!this.state.tags.includes(t)) this.state.tags.push(t);
      this.state.offset = 0; this.closeEntry(); this.search();
    }));
  },
};
