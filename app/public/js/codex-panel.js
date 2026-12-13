// The encyclopedia beside the page (WORLDS-PLAN-2026-12-07, phase 3).
//
// On a wide screen (1200px and up) the panel docks on the right and the page
// makes room for it; drag its left edge to resize (the width is remembered).
// Below that it opens full screen over the page, with Back and Close.
//
// Trait names on the sheet, in Free Edit and in the creator become links to
// their entries: after each render, known name elements are matched by their
// text against the encyclopedia's titles. Nothing in the markup changes.
const CodexPanel = {
  WIDE: 1200,
  MIN_W: 320,
  _titles: null,        // Map normalised name -> [[id, title, type, line]]
  _version: null,
  _stack: [],           // entry ids, for Back
  _opener: null,
  _seq: 0,

  // Where trait names live, and which kinds of entry they should prefer
  SCAN: [
    ['.sphere-name, .sphere-rank-name, .gcr-sphere-name', ['sphere']],
    ['.bg-item-name, .wonder-purchased-name', ['background', 'wonder']],
    ['.fe-mf-name', ['merit', 'flaw']],
    ['.sheet-rote-name', ['rote']],
    ['.practice-tag-name', ['practice', 'instrument']],
    ['.sheet-trait-name, .fe-trait-label, .attr-name',
      ['attribute', 'ability', 'background', 'sphere', 'virtue', 'merit', 'flaw', 'archetype', 'essence', 'numina', 'path', 'practice', 'instrument', 'tenet']],
  ],

  norm: s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’`]/g, "'").replace(/\s*\([^)]*\)\s*$/, '').replace(/[✦★•:]/g, '').replace(/\s+/g, ' ').trim(),

  async init() {
    if (this._ready) return;
    this._ready = true;
    this._build();
    document.addEventListener('click', e => {
      const a = e.target.closest('.codex-link');
      if (a && !e.defaultPrevented) { e.preventDefault(); this.open(a.dataset.codex, a); }
    });
    document.addEventListener('keydown', e => {
      const a = e.target.closest?.('.codex-link');
      if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.open(a.dataset.codex, a); }
      if (e.key === 'Escape' && this.isOpen() && (this._overlay() || this.el.contains(document.activeElement))) { e.preventDefault(); this.close(); }
    });
    window.addEventListener('resize', () => this._layout());
    const main = document.getElementById('app-main') || document.body;
    new MutationObserver(() => this._queueScan()).observe(main, { childList: true, subtree: true });
    try { await this._loadTitles(); } catch { /* links just won't appear */ }
    this._queueScan();
    if (localStorage.getItem('m20.codexPanel.open') === '1' && window.innerWidth >= this.WIDE) this.open(null, null, { restore: true });
  },

  async _loadTitles() {
    const r = await fetch('/api/codex/titles');
    if (!r.ok) throw new Error('titles');
    const d = await r.json();
    const map = new Map();
    const add = (k, row) => { k = this.norm(k); if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(row); };
    for (const [id, title, type, line, aka] of d.items) {
      const row = [id, title, type, line];
      add(title, row);
      if (title.includes('/')) title.split('/').forEach(p => add(p, row));
      (aka || []).forEach(a => add(a, row));
    }
    this._titles = map; this._version = d.version;
  },

  // Which entry does this name mean, preferring the kinds this spot holds
  lookup(name, prefer) {
    const rows = this._titles?.get(this.norm(name));
    if (!rows) return null;
    const rank = r => { const i = prefer.indexOf(r[2]); return (i < 0 ? 99 : i) * 10 + (r[3] === 'mage' || r[3] === 'all' || !r[3] ? 0 : 1); };
    return [...rows].sort((a, b) => rank(a) - rank(b))[0];
  },

  _queueScan() {
    if (this._scanQueued || !this._titles) return;
    this._scanQueued = true;
    requestAnimationFrame(() => { this._scanQueued = false; this.scan(); });
  },

  // The element's own words, without badges, specialties or dots
  _ownText(el) {
    let t = '';
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.textContent;
    return t.trim();
  },

  scan(root = document.getElementById('app-main') || document) {
    if (!this._titles) return;
    for (const [sel, prefer] of this.SCAN) {
      for (const el of root.querySelectorAll(sel)) {
        if (el.dataset.codexDone) continue;
        el.dataset.codexDone = '1';
        if (el.closest('button, a, label, select, [role="button"], [contenteditable], .codex-panel, #page-encyclopedia')) continue;
        if (el.querySelector('input, select, textarea, button')) continue;
        const name = this._ownText(el);
        if (!name || name.length > 60) continue;
        const hit = this.lookup(name, prefer);
        if (!hit) continue;
        el.classList.add('codex-link');
        el.dataset.codex = hit[0];
        // A tab stop only on the read-only sheet: in the creator and Free Edit,
        // Tab moves from one trait's dots to the next and must stay that way
        el.tabIndex = el.closest('#page-sheet') ? 0 : -1;
        el.setAttribute('role', 'button');
        // No native tooltip when a "?" sits inside: it would pop up over the
        // badge's own summary (the badge opens the entry too)
        if (!el.title && !el.querySelector('.info-tip')) el.title = `${hit[1]}: open in the encyclopedia`;
        else if (el.querySelector('.info-tip')) el.setAttribute('aria-label', `${hit[1]}: open in the encyclopedia`);
      }
    }
  },

  // ── The panel ──
  _build() {
    const el = document.createElement('aside');
    el.id = 'codex-panel'; el.className = 'codex-panel'; el.hidden = true;
    el.setAttribute('aria-label', 'Encyclopedia');
    el.innerHTML = `
      <div class="codex-panel-grip" role="separator" aria-orientation="vertical" aria-label="Resize the encyclopedia" tabindex="0"></div>
      <div class="codex-panel-inner">
        <header class="codex-panel-head">
          <button type="button" class="btn-ghost btn-sm codex-panel-back" id="codex-panel-back" hidden>← Back</button>
          <h2 class="codex-panel-title" tabindex="-1">Encyclopedia</h2>
          <a class="btn-link codex-panel-full" id="codex-panel-full" href="/encyclopedia">Full page</a>
          <button type="button" class="btn-ghost btn-sm codex-panel-close" id="codex-panel-close" aria-label="Close the encyclopedia">✕</button>
        </header>
        <div class="codex-panel-search">
          <label class="sr-only" for="codex-panel-q">Search the encyclopedia</label>
          <input id="codex-panel-q" class="form-input" type="search" autocomplete="off" spellcheck="false" placeholder="Search traits, rotes, merits…">
        </div>
        <div class="codex-panel-body" id="codex-panel-body"></div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    const w = +localStorage.getItem('m20.codexPanel.w');
    this._setWidth(w || 440, false);
    $('#codex-panel-close', el).addEventListener('click', () => this.close());
    $('#codex-panel-back', el).addEventListener('click', () => this.back());
    $('#codex-panel-full', el).addEventListener('click', e => {
      e.preventDefault();
      const id = this._stack[this._stack.length - 1];
      if (this._overlay()) this.close();
      App.showEncyclopedia(id ? { entry: id, world: Codex.state.world || 0 } : { q: $('#codex-panel-q').value, world: Codex.state.world || 0 });
    });
    let t = null;
    $('#codex-panel-q', el).addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { this._stack = []; this.search(e.target.value); }, 200); });
    this._wireGrip($('.codex-panel-grip', el));
  },

  _wireGrip(g) {
    g.addEventListener('pointerdown', e => {
      if (this._overlay()) return;
      e.preventDefault(); g.setPointerCapture(e.pointerId);
      document.documentElement.classList.add('codex-resizing');
      const move = ev => this._setWidth(window.innerWidth - ev.clientX, false);
      const up = () => {
        g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        document.documentElement.classList.remove('codex-resizing');
        this._setWidth(this._w, true);
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    g.addEventListener('keydown', e => {
      const step = e.shiftKey ? 80 : 24;
      if (e.key === 'ArrowLeft') { e.preventDefault(); this._setWidth(this._w + step, true); }
      if (e.key === 'ArrowRight') { e.preventDefault(); this._setWidth(this._w - step, true); }
    });
  },

  _maxW() { return Math.max(this.MIN_W, Math.min(900, window.innerWidth - 600)); },
  _setWidth(w, save) {
    this._w = Math.round(Math.max(this.MIN_W, Math.min(this._maxW(), w)));
    document.documentElement.style.setProperty('--codex-w', this._w + 'px');
    const g = this.el?.querySelector('.codex-panel-grip');
    if (g) { g.setAttribute('aria-valuenow', this._w); g.setAttribute('aria-valuemin', this.MIN_W); g.setAttribute('aria-valuemax', this._maxW()); }
    if (save) localStorage.setItem('m20.codexPanel.w', this._w);
  },

  _overlay() { return window.innerWidth < this.WIDE; },
  isOpen() { return this.el && !this.el.hidden; },

  _layout() {
    const html = document.documentElement, open = this.isOpen();
    html.classList.toggle('codex-docked', open && !this._overlay());
    html.classList.toggle('codex-overlay', open && this._overlay());
    if (open && !this._overlay()) this._setWidth(this._w, false);
    const nb = document.getElementById('nav-codex-panel');
    if (nb) { nb.setAttribute('aria-pressed', String(open)); nb.classList.toggle('active', open); }
  },

  toggle() { this.isOpen() ? this.close() : this.open(); },

  async open(id = null, opener = null, { restore = false } = {}) {
    if (!this._ready) await this.init();
    this._opener = opener || document.activeElement;
    const was = this.isOpen();
    this.el.hidden = false;
    this._layout();
    if (!restore) localStorage.setItem('m20.codexPanel.open', '1');
    if (Codex.state.world === null && !Codex._worldChecked) {
      Codex._worldChecked = true;
      const w = +localStorage.getItem('m20.codex.world'); if (w) Codex.state.world = w;
    }
    try { await Codex.loadMeta(); }
    catch { await Codex.setWorld(null); try { await Codex.loadMeta(true); } catch { /* entryHTML copes */ } }
    const t = this.el.querySelector('.codex-panel-title');
    if (t) t.textContent = Codex._meta?.world ? Codex._meta.world.name : 'Encyclopedia';
    if (id) { this._stack = this._stack[this._stack.length - 1] === id ? this._stack : [...this._stack, id]; await this.show(id); }
    else if (!was) await this.search($('#codex-panel-q').value);
    if (!restore) (id ? this.el.querySelector('.codex-entry-title') : $('#codex-panel-q'))?.focus({ preventScroll: true });
  },

  close() {
    if (!this.el) return;
    this.el.hidden = true;
    this._layout();
    localStorage.setItem('m20.codexPanel.open', '0');
    const o = this._opener; this._opener = null;
    if (o && document.contains(o) && o !== document.body) o.focus?.({ preventScroll: true });
  },

  back() {
    this._stack.pop();
    const id = this._stack[this._stack.length - 1];
    if (id) this.show(id); else this.search($('#codex-panel-q').value);
  },

  async search(q) {
    const seq = ++this._seq, body = $('#codex-panel-body');
    $('#codex-panel-back').hidden = true;
    const p = new URLSearchParams({ limit: 40 });
    if (q) p.set('q', q);
    let d;
    try { const r = await fetch(Codex.api(`/search?${p}`)); d = await r.json(); if (!r.ok) throw new Error(d.error); }
    catch { body.innerHTML = '<p class="error-msg">The encyclopedia could not be reached.</p>'; return; }
    if (seq !== this._seq) return;
    body.innerHTML = d.results.length ? `
      <p class="codex-panel-count">${q ? `${d.total.toLocaleString()} found` : 'Search, or click a trait name on the page.'}</p>
      <ul class="codex-panel-list">${d.results.map(r => `<li><button type="button" class="codex-panel-hit" data-id="${escHtml(r.id)}">
        <span class="codex-panel-hit-title">${escHtml(r.title)}</span>
        <span class="codex-type-chip codex-type-${escHtml(r.type)}">${escHtml(Codex.typeLabel(r.type))}</span></button></li>`).join('')}</ul>`
      : '<p class="chronicle-empty-state">Nothing matches.</p>';
    $$('.codex-panel-hit', body).forEach(b => b.addEventListener('click', () => { this._stack = [b.dataset.id]; this.show(b.dataset.id); }));
    body.scrollTop = 0;
  },

  async show(id) {
    const seq = ++this._seq, body = $('#codex-panel-body');
    let e;
    try { e = await Codex._get(Codex.api(`/entry/${encodeURIComponent(id)}`)); }
    catch (err) { body.innerHTML = `<p class="error-msg">${escHtml(err.message)}</p>`; return; }
    if (seq !== this._seq) return;
    body.innerHTML = `<article class="codex-panel-entry">${Codex.entryHTML(e)}</article>`;
    $$('[data-wikilink]', body).forEach(b => b.addEventListener('click', async () => {
      const t = b.dataset.wikilink;
      try {
        const d = /^[a-z]+:[a-z0-9-]+$/.test(t) ? { results: [{ id: t, title: t }] } : await Codex._get(Codex.api(`/search?q=${encodeURIComponent(`"${t}"`)}&limit=10`));
        const hit = d.results.find(r => r.title.toLowerCase() === t.toLowerCase()) || d.results[0];
        if (hit) { this._stack.push(hit.id); this.show(hit.id); } else toast(`No page called “${t}” yet.`, 'error');
      } catch { toast(`No page called “${t}” yet.`, 'error'); }
    }));
    $('#codex-panel-back').hidden = false;
    body.scrollTop = 0;
    $$('[data-related]', body).forEach(b => b.addEventListener('click', () => { this._stack.push(b.dataset.related); this.show(b.dataset.related); }));
    $$('[data-entry-tag]', body).forEach(b => b.addEventListener('click', () => {
      this._stack = [];
      const q = `${b.dataset.entryTag}`;
      $('#codex-panel-q').value = q; this.search(q);
    }));
  },
};
