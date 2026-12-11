// A world's timeline (TIMELINE-PLAN-2026-12-08).
//
// A time axis that adapts from centuries to days, one row per line (the
// world, each setting, a chronicle without a setting). Drag or scroll
// sideways to move; Ctrl/⌘ + scroll, pinch or the buttons to zoom; arrow
// keys and + / − when the chart has focus. Each event is a button: choosing
// it shows a card, and its encyclopedia entry opens beside the page. A list
// view shows the same events in date order (the first view on a phone).
const Timeline = {
  _d: null,
  _wid: null,
  view: { start: 0, ppd: 1 },   // first day shown, pixels per day
  _sel: null,
  _mode: null,
  _off: { lanes: new Set(), kinds: new Set() },
  _faction: '',
  _q: '',
  LANE_PAD: 6, ROW_H: 30,
  KIND_ICON: { event: '✦', chronicle: '◈', session: '◆', death: '†', faction: '⚑\uFE0E', calendar: '◇', story: '§', scene: '▸' },

  // ── Dates as day numbers (days from 1970-01-01, proleptic Gregorian) ──
  dayNumber(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    const era = Math.floor(y / 400), yoe = y - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
  },
  civil(z) {
    z = Math.floor(z) + 719468;
    const era = Math.floor(z / 146097), doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp < 10 ? mp + 3 : mp - 9;
    return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
  },
  yearText: y => (y <= 0 ? `${1 - y} BCE` : String(y)),

  async open(wid) {
    this._wid = wid;
    App.showPage('chronicle');
    Router.set(`/worlds/${wid}/timeline`, { view: 'world-timeline', id: wid });
    const root = $('#chronicle-content');
    root.innerHTML = '<div class="chronicle-loading">Loading the timeline…</div>';
    try {
      const r = await fetch(`/api/wiki/${wid}/timeline`); const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      this._d = d;
    } catch (err) { root.innerHTML = `<p class="error-msg">${escHtml(err.message || 'The timeline could not be loaded.')}</p>`; return; }
    if (this._wid !== wid || !this._mode) this._mode = window.innerWidth < 640 ? 'list' : 'chart';
    this._sel = null;
    this._render();
    this.fit();
  },

  // Events that pass the filters
  _shown() {
    const q = this._q.trim().toLowerCase();
    return this._d.events.filter(e => !this._off.lanes.has(e.lane) && !this._off.kinds.has(e.kind)
      && (!this._faction || e.faction === this._faction)
      && (!q || `${e.title} ${e.summary} ${e.faction || ''} ${e.setting || ''}`.toLowerCase().includes(q)));
  },
  _lanes() { return this._d.lanes.filter(l => !this._off.lanes.has(l.id)); },

  _render() {
    const d = this._d, c = d.can;
    const chip = (group, id, label, on) => `<button type="button" class="tl-chip" data-${group}="${escHtml(id)}" aria-pressed="${on}">${label}</button>`;
    const kindsUsed = Object.keys(d.kinds).filter(k => d.events.some(e => e.kind === k));
    $('#chronicle-content').innerHTML = `
      <div class="chronicle-page world-page tl-page">
        <nav class="page-breadcrumb" aria-label="Breadcrumb"><button class="btn-link" id="tl-back">← Back to the world</button></nav>
        <div class="chronicle-page-header">
          <div><h2 class="section-title" style="margin:0" tabindex="-1" id="tl-title">${escHtml(d.world.name)}: timeline</h2>
            <p class="setting-hint">${c.edit ? 'Events you add are encyclopedia entries; hide one from players in its entry. ' : c.propose ? 'Events you propose go to an approver. ' : ''}Chronicles keep their own pace: each line marks its own today.</p></div>
          <div class="chronicle-page-actions">
            ${c.propose ? `<button class="btn-primary btn-sm" id="tl-add">＋ ${c.edit ? 'Add an event' : 'Propose an event'}</button>` : ''}
          </div>
        </div>
        <div class="tl-toolbar">
          <div class="tl-seg" role="group" aria-label="View">
            <button type="button" class="tl-chip" data-mode="chart" aria-pressed="${this._mode === 'chart'}">Timeline</button>
            <button type="button" class="tl-chip" data-mode="list" aria-pressed="${this._mode === 'list'}">List</button>
          </div>
          <div class="tl-zoom" role="group" aria-label="Zoom and move" ${this._mode === 'list' ? 'hidden' : ''}>
            <button type="button" class="btn-ghost btn-sm" data-pan="-1" aria-label="Earlier">‹</button>
            <button type="button" class="btn-ghost btn-sm" data-zoom="0.5" aria-label="Zoom out">−</button>
            <button type="button" class="btn-ghost btn-sm" data-zoom="2" aria-label="Zoom in">＋</button>
            <button type="button" class="btn-ghost btn-sm" data-pan="1" aria-label="Later">›</button>
            <button type="button" class="btn-ghost btn-sm" id="tl-fit">Show all</button>
            ${d.lanes.some(l => l.now_day !== null) ? `<select class="form-select tl-jump" id="tl-jump" aria-label="Go to a line’s today"><option value="">Go to today in…</option>
              ${d.lanes.filter(l => l.now_day !== null).map(l => `<option value="${l.now_day}">${escHtml(l.label)} (${escHtml(Wiki.dateText(l.now, { short: true }))})</option>`).join('')}</select>` : ''}
          </div>
          <input type="search" class="form-input tl-search" id="tl-q" placeholder="Find an event" aria-label="Find an event" value="${escHtml(this._q)}">
        </div>
        <div class="tl-filters">
          <div class="tl-filter-row" role="group" aria-label="Lines"><span class="tl-filter-label">Lines</span>
            ${d.lanes.map(l => chip('lane', l.id, escHtml(l.label), !this._off.lanes.has(l.id))).join('')}</div>
          <div class="tl-filter-row" role="group" aria-label="Kinds"><span class="tl-filter-label">Kinds</span>
            ${kindsUsed.map(k => chip('kind', k, `<span class="tl-k tl-k-${k}" aria-hidden="true">${this.KIND_ICON[k]}</span> ${escHtml(d.kinds[k])}`, !this._off.kinds.has(k))).join('')}
            ${d.factions.length ? `<select class="form-select tl-faction" id="tl-faction" aria-label="Faction"><option value="">Any faction</option>
              ${d.factions.map(f => `<option ${f === this._faction ? 'selected' : ''}>${escHtml(f)}</option>`).join('')}</select>` : ''}</div>
        </div>
        <div class="tl-body">
          <div class="tl-main">
            ${this._mode === 'chart' ? `<div class="tl-chart" id="tl-chart" tabindex="0" role="region" aria-label="Timeline: drag or use the arrow keys to move, Ctrl and scroll or + and − to zoom" aria-describedby="tl-hint">
              <div class="tl-axis" id="tl-axis" aria-hidden="true"></div><div class="tl-rows" id="tl-rows"></div></div>
              <p class="form-hint" id="tl-hint">Drag to move · Ctrl/⌘ + scroll or pinch to zoom · choose an event for its entry</p>`
              : '<div id="tl-list" class="tl-list"></div>'}
          </div>
          <aside class="tl-card" id="tl-card" aria-live="polite" ${this._sel ? '' : 'hidden'}></aside>
        </div>
        ${this._undatedHTML()}
      </div>`;
    this._wire();
    if (this._mode === 'chart') this._draw(); else this._drawList();
    if (this._sel) this._showCard(this._sel, { focus: false });
  },

  _undatedHTML() {
    const u = this._d.events.filter(e => !e.date);
    if (!u.length) return '';
    return `<details class="tl-undated"><summary>Not yet dated <span class="form-hint">${u.length}</span></summary>
      <p class="setting-hint">Deaths recorded before the timeline began keep no in-game date. Only Storytellers see this list.</p>
      <ul>${u.map(e => `<li><button type="button" class="btn-link" data-ev="${escHtml(e.id)}">${escHtml(e.title)}</button> <span class="form-hint">${escHtml(this._laneLabel(e.lane))}</span></li>`).join('')}</ul></details>`;
  },
  _laneLabel(id) { return this._d.lanes.find(l => l.id === id)?.label || ''; },

  _wire() {
    const root = $('.tl-page');
    $('#tl-back').addEventListener('click', () => Worlds.open(this._wid));
    $('#tl-add')?.addEventListener('click', () => this._write({ type: 'event', title: '', when: { date: '', end: '', sid: null } }));
    root.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b || !root.contains(b)) return;
      if (b.dataset.mode) { this._mode = b.dataset.mode; this._render(); if (this._mode === 'chart') this.fit(); return; }
      if (b.dataset.lane) { this._toggle(this._off.lanes, b.dataset.lane); return this._refresh(b); }
      if (b.dataset.kind) { this._toggle(this._off.kinds, b.dataset.kind); return this._refresh(b); }
      if (b.dataset.zoom) return this.zoom(+b.dataset.zoom);
      if (b.dataset.pan) return this.pan(+b.dataset.pan * 0.4);
      if (b.dataset.ev) {
        if (this._dragged) { this._dragged = false; return; }
        return this.select(b.dataset.ev);
      }
    });
    $('#tl-fit')?.addEventListener('click', () => this.fit());
    $('#tl-jump')?.addEventListener('change', ev => { if (ev.target.value !== '') this.centre(+ev.target.value, 6); ev.target.value = ''; });
    $('#tl-faction')?.addEventListener('change', ev => { this._faction = ev.target.value; this._redraw(); });
    $('#tl-q').addEventListener('input', ev => { this._q = ev.target.value; this._redraw(); });
    const chart = $('#tl-chart');
    if (chart) this._wireChart(chart);
  },
  _toggle(set, id) { set.has(id) ? set.delete(id) : set.add(id); },
  _refresh(b) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); this._redraw(); },
  _redraw() { if (this._mode === 'chart') this._draw(); else this._drawList(); },

  // ── The chart ──
  _width() { return Math.max(200, ($('#tl-chart')?.clientWidth || 800)); },
  fit() {
    const ev = this._shown().filter(e => e.from !== null);
    const nows = this._lanes().map(l => l.now_day).filter(x => x !== null);
    const xs = [...ev.map(e => e.from), ...ev.map(e => e.to), ...nows];
    if (!xs.length) { const t = this.dayNumber(1999, 1, 1); xs.push(t, t + 365); }
    let a = Math.min(...xs), b = Math.max(...xs);
    if (b - a < 30) { a -= 15; b += 15; }
    const pad = (b - a) * 0.06;
    this.view.ppd = this._width() / (b - a + 1 + pad * 2);
    this.view.start = a - pad;
    this._clamp(); this._draw();
  },
  centre(day, ppd) {
    if (ppd) this.view.ppd = ppd;
    this.view.start = day - this._width() / 2 / this.view.ppd;
    this._clamp(); this._draw();
  },
  zoom(f, atX = null) {
    const w = this._width(), x = atX ?? w / 2;
    const day = this.view.start + x / this.view.ppd;
    this.view.ppd *= f; this._clamp();
    this.view.start = day - x / this.view.ppd;
    this._draw();
  },
  pan(frac) { this.view.start += frac * this._width() / this.view.ppd; this._draw(); },
  _clamp() {
    const w = this._width();
    this.view.ppd = Math.min(300, Math.max(w / (366 * 6000), this.view.ppd));
  },

  // Tick spacing for the zoom: days, months or years, at least ~90px apart
  _ticks() {
    const { start, ppd } = this.view, w = this._width(), end = start + w / ppd;
    const out = [];
    const minDays = 90 / ppd;
    if (minDays <= 20) {
      const step = [1, 2, 5, 10, 15].find(s => s >= minDays) || 15;
      for (let dn = Math.floor(start); dn <= end; dn++) {
        const c = this.civil(dn);
        if (step === 1 || ((c.d - 1) % step === 0 && c.d <= 26)) {
          out.push({ day: dn, label: `${c.d} ${Wiki.MONTHS[c.m - 1].slice(0, 3)}`, major: c.d === 1, sub: c.d === 1 && c.m === 1 ? this.yearText(c.y) : '' });
        }
      }
      return out;
    }
    if (minDays <= 300) {
      const step = [1, 2, 3, 6].find(s => s * 30.4 >= minDays) || 6;
      let { y, m } = this.civil(start); m = Math.floor((m - 1) / step) * step + 1;
      for (let i = 0; i < 400; i++) {
        const dn = this.dayNumber(y, m, 1);
        if (dn > end) break;
        if (dn >= start - 1) out.push({ day: dn, label: m === 1 ? this.yearText(y) : Wiki.MONTHS[m - 1].slice(0, 3), major: m === 1 });
        m += step; if (m > 12) { m -= 12; y++; }
      }
      return out;
    }
    const yrs = minDays / 365.25;
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find(s => s >= yrs) || 2000;
    let y = Math.floor(this.civil(start).y / step) * step;
    for (let i = 0; i < 400; i++) {
      const dn = this.dayNumber(y, 1, 1);
      if (dn > end) break;
      if (dn >= start - 400) out.push({ day: dn, label: this.yearText(y), major: y % (step * 5) === 0 });
      y += step;
    }
    return out;
  },

  _draw() {
    const rows = $('#tl-rows'), axis = $('#tl-axis');
    if (!rows || !axis) return;
    const { start, ppd } = this.view, w = this._width();
    const x = day => (day - start) * ppd;
    const ticks = this._ticks();
    axis.innerHTML = ticks.map(t => `<span class="tl-tick${t.major ? ' is-major' : ''}" style="left:${x(t.day).toFixed(1)}px">${escHtml(t.label)}${t.sub ? `<b>${escHtml(t.sub)}</b>` : ''}</span>`).join('');
    const grid = ticks.map(t => `<span class="tl-grid${t.major ? ' is-major' : ''}" style="left:${x(t.day).toFixed(1)}px"></span>`).join('');
    const shown = this._shown().filter(e => e.from !== null);
    const html = this._lanes().map(l => {
      const evs = shown.filter(e => e.lane === l.id);
      // Pack events into rows so labels don't overlap
      const ends = [];
      const placed = evs.map(e => {
        const x1 = x(e.from), x2 = x(e.to + 1), span = x2 - x1 >= 14;
        const labelW = Math.min(240, 22 + e.title.length * 7.4);
        // A point near the right edge puts its label on the left of its mark
        const flip = !span && (x1 + x2) / 2 - 7 + labelW > w && (x1 + x2) / 2 - labelW > 0;
        const left = span ? x1 : flip ? (x1 + x2) / 2 + 7 - labelW : (x1 + x2) / 2 - 7;
        const right = span ? Math.max(x2, x1 + labelW) : left + labelW;
        if (right < -40 || left > w + 40) return null;
        let row = ends.findIndex(r => r + 6 <= left);
        if (row < 0) { row = ends.length; ends.push(right); } else ends[row] = right;
        return { e, left, width: span ? x2 - x1 : flip ? labelW : 14, span, flip, row: Math.min(row, 11) };
      }).filter(Boolean);
      const h = Math.max(1, Math.min(12, ends.length)) * this.ROW_H + this.LANE_PAD * 2;
      const now = l.now_day !== null ? x(l.now_day) : null;
      return `<section class="tl-lane" aria-label="${escHtml(l.label)}">
        <h3 class="tl-lane-label">${escHtml(l.label)}${l.chronicles?.length && l.kind === 'setting' ? ` <span class="form-hint">${l.chronicles.map(escHtml).join(', ')}</span>` : ''}
          ${l.now ? `<span class="tl-lane-now">today ${escHtml(Wiki.dateText(l.now, { short: true }))}</span>` : ''}</h3>
        <div class="tl-track" style="height:${h}px">${grid}
          ${now !== null && now > -2 && now < w + 2 ? `<span class="tl-now" style="left:${now.toFixed(1)}px" title="Today in ${escHtml(l.label)}"></span>` : ''}
          ${placed.map(p => `<button type="button" class="tl-ev tl-ev-${p.e.kind}${p.span ? ' is-span' : ''}${p.flip ? ' is-flip' : ''}${p.e.hidden ? ' is-hidden' : ''}${this._sel === p.e.id ? ' is-sel' : ''}" data-ev="${escHtml(p.e.id)}"
              style="${p.flip ? `right:${(w - p.left - p.width).toFixed(1)}px` : `left:${p.left.toFixed(1)}px`};top:${this.LANE_PAD + p.row * this.ROW_H}px;${p.span ? `--span:${Math.max(14, p.width).toFixed(1)}px` : ''}"
              aria-label="${escHtml(`${p.e.title}, ${Wiki.whenText(p.e)}, ${this._d.kinds[p.e.kind]}`)}">
              <span class="tl-dot" aria-hidden="true">${this.KIND_ICON[p.e.kind]}</span><span class="tl-ev-label">${escHtml(p.e.title)}</span></button>`).join('')}
          ${!placed.length ? `<span class="tl-empty">${evs.length ? 'Nothing in view here' : 'Nothing on this line'}</span>` : ''}
        </div></section>`;
    }).join('');
    rows.innerHTML = html || '<p class="chronicle-empty-state">Every line is filtered out.</p>';
  },

  _wireChart(chart) {
    const pts = new Map();
    let last = null, pinch = null, moved = 0;
    chart.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      last = { x: ev.clientX }; moved = 0; this._dragged = false;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.abs(a.x - b.x); }
    });
    chart.addEventListener('pointermove', ev => {
      if (!pts.has(ev.pointerId)) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()], dist = Math.abs(a.x - b.x);
        if (dist > 10) { const r = chart.getBoundingClientRect(); this.zoom(dist / pinch, (a.x + b.x) / 2 - r.left); pinch = dist; }
        return;
      }
      const dx = ev.clientX - last.x; last = { x: ev.clientX };
      moved += Math.abs(dx);
      if (moved > 4) {
        if (!chart.hasPointerCapture(ev.pointerId)) chart.setPointerCapture(ev.pointerId);
        this._dragged = true; chart.classList.add('is-dragging');
        this.view.start -= dx / this.view.ppd; this._draw();
      }
    });
    const up = ev => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; chart.classList.remove('is-dragging'); setTimeout(() => { this._dragged = false; }, 0); };
    chart.addEventListener('pointerup', up); chart.addEventListener('pointercancel', up);
    chart.addEventListener('wheel', ev => {
      const r = chart.getBoundingClientRect();
      if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); this.zoom(Math.exp(-ev.deltaY * 0.0025), ev.clientX - r.left); return; }
      const dx = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.shiftKey ? ev.deltaY : 0;
      if (dx) { ev.preventDefault(); this.view.start += dx / this.view.ppd; this._draw(); }
    }, { passive: false });
    chart.addEventListener('keydown', ev => {
      if (ev.target !== chart && !ev.target.closest('.tl-ev')) return;
      const k = ev.key;
      if (k === 'ArrowLeft' || k === 'ArrowRight') { ev.preventDefault(); this.pan(k === 'ArrowLeft' ? -0.15 : 0.15); }
      else if (k === '+' || k === '=') { ev.preventDefault(); this.zoom(1.5); }
      else if (k === '-' || k === '_') { ev.preventDefault(); this.zoom(1 / 1.5); }
      else if (k === 'Home' && ev.target === chart) { ev.preventDefault(); this.fit(); }
    });
    this._ro?.disconnect();
    this._ro = new ResizeObserver(() => { if (document.contains(chart)) this._draw(); else this._ro.disconnect(); });
    this._ro.observe(chart);
  },

  // ── The list ──
  _drawList() {
    const box = $('#tl-list'); if (!box) return;
    const ev = this._shown().filter(e => e.from !== null);
    if (!ev.length) { box.innerHTML = '<p class="chronicle-empty-state">No events match.</p>'; return; }
    let year = null, html = '';
    for (const e of ev) {
      const y = this.civil(e.from).y;
      if (y !== year) { if (year !== null) html += '</ol>'; html += `<h3 class="tl-year">${escHtml(this.yearText(y))}</h3><ol class="tl-list-items">`; year = y; }
      html += `<li class="tl-li${this._sel === e.id ? ' is-sel' : ''}"><span class="tl-li-date">${escHtml(Wiki.whenText(e))}</span>
        <button type="button" class="tl-li-title" data-ev="${escHtml(e.id)}"><span class="tl-k tl-k-${e.kind}" aria-hidden="true">${this.KIND_ICON[e.kind]}</span> ${escHtml(e.title)}</button>
        <span class="tl-li-meta">${escHtml(this._d.kinds[e.kind])} · ${escHtml(this._laneLabel(e.lane))}${e.hidden ? ' · <span class="setting-badge">Storytellers only</span>' : ''}</span></li>`;
    }
    box.innerHTML = html + '</ol>';
  },

  // ── Choosing an event ──
  select(id) {
    this._sel = id;
    $$('.tl-ev.is-sel, .tl-li.is-sel').forEach(x => x.classList.remove('is-sel'));
    $$(`[data-ev="${CSS.escape(id)}"]`).forEach(x => (x.closest('.tl-li') || x).classList.add('is-sel'));
    this._showCard(id, { focus: true });
  },
  _showCard(id, { focus }) {
    const e = this._d.events.find(x => x.id === id), card = $('#tl-card');
    if (!e || !card) return;
    const c = this._d.can;
    const canWrite = !e.page && e.subject && c.propose;
    card.hidden = false;
    card.innerHTML = `
      <div class="tl-card-head"><span class="tl-k tl-k-${e.kind}" aria-hidden="true">${this.KIND_ICON[e.kind]}</span>
        <span class="form-hint">${escHtml(this._d.kinds[e.kind])} · ${escHtml(this._laneLabel(e.lane))}</span>
        <button type="button" class="btn-ghost btn-sm tl-card-close" aria-label="Close">✕</button></div>
      <h3 class="tl-card-title" tabindex="-1">${escHtml(e.title)}</h3>
      <p class="tl-card-date">${e.date ? escHtml(Wiki.whenText(e)) : 'No date recorded'}</p>
      ${e.hidden ? '<p class="setting-badge">Storytellers only</p>' : ''}
      ${e.summary ? `<p class="tl-card-text">${escHtml(e.summary)}</p>` : ''}
      ${e.faction ? `<p class="form-hint">Faction: ${escHtml(e.faction)}</p>` : ''}
      ${e.kind === 'scene' ? `<p class="form-hint">In ${escHtml(e.story)} · ${escHtml(e.chronicle)}</p>` : e.kind === 'story' ? `<p class="form-hint">A story of ${escHtml(e.chronicle)}</p>` : ''}
      <div class="tl-card-actions">
        ${e.page ? '<button type="button" class="btn-primary btn-sm" id="tl-open">Open the entry</button>' : ''}
        ${canWrite ? `<button type="button" class="btn-secondary btn-sm" id="tl-write">${c.edit ? 'Write an entry' : 'Propose an entry'}</button>` : ''}
        ${!e.page && !canWrite ? '<p class="form-hint">No encyclopedia entry about this yet.</p>' : ''}
        ${e.cid ? `<button type="button" class="btn-secondary btn-sm" id="tl-story">${e.kind === 'scene' ? 'Open the chapter' : 'Open the story'}</button>` : ''}
        ${e.date ? '<button type="button" class="btn-ghost btn-sm" id="tl-centre">Centre on it</button>' : ''}
      </div>`;
    $('.tl-card-close', card).addEventListener('click', () => { this._sel = null; card.hidden = true; $$('.is-sel').forEach(x => x.classList.remove('is-sel')); $('#tl-chart, #tl-list')?.focus?.(); });
    $('#tl-open', card)?.addEventListener('click', ev => this.openEntry(e.page, ev.currentTarget));
    $('#tl-write', card)?.addEventListener('click', () => this._write(this._draftFor(e)));
    $('#tl-story', card)?.addEventListener('click', () => e.chapter_id ? Stories.openChapter(e.cid, e.chapter_id) : Stories.openStory(e.cid, e.story_id));
    $('#tl-centre', card)?.addEventListener('click', () => { if (this._mode !== 'chart') { this._mode = 'chart'; this._render(); } this.centre((e.from + e.to) / 2, Math.max(this.view.ppd, this._width() / Math.max(60, (e.to - e.from) * 3))); });
    if (focus) {
      $('.tl-card-title', card).focus({ preventScroll: true });
      if (window.innerWidth < 900) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  },

  // What a new entry about an automatic event's subject starts with
  _draftFor(e) {
    const [kind] = String(e.subject).split(':');
    const type = kind === 'cast' || kind === 'character' ? 'person' : kind === 'faction' ? 'faction' : ['sevent', 'story', 'scene'].includes(kind) ? 'event' : 'article';
    const title = kind === 'cast' || kind === 'character' ? e.title.replace(/ dies$/, '') : kind === 'faction' ? (e.faction || e.title)
      : kind === 'chronicle' ? (e.chronicle || e.title) : e.title;
    const sid = e.lane.startsWith('s:') ? +e.lane.slice(2) : null;
    return { type, title, summary: e.summary || '', subject: e.subject,
      when: type === 'event' ? { date: e.date, end: e.end || '', sid } : undefined };
  },

  async openEntry(id, opener) {
    if (Codex.state.world !== this._wid) { await Codex.setWorld(this._wid); Codex._meta = null; }
    CodexPanel.open(id, opener);
  },

  async _write(draft) {
    App.showPage('encyclopedia');
    await Codex.init({ world: this._wid });
    await Codex.loadMeta(true);
    Wiki.edit(null, { draft });
  },
};
