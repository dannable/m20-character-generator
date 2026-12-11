// The Chapter Outline (STORIES-PLAN-2026-12-10, phase 2): a chapter's scenes
// on a map whose left-to-right axis is in-game time. Drag a card sideways to
// change when it happens (snapped to 15 minutes), up or down to lay it out;
// scenes with no time wait in the tray below. Drag from a card's handle to
// another to link them; a decision point's links are its labelled branches.
// Pan and zoom like the Web. Phones get the list instead. Extends Stories
// (stories-ui.js); depends on globals from app.js ($, $$, escHtml, toast, App).
Object.assign(Stories, {
  OL: { PX: 2, W: 184, H: 62, LANE: 92, SNAP: 15 },   // px per minute at scale 1, card size, lane height

  // ── Dates as day numbers (proleptic Gregorian) ──
  _olDay(s) {
    const m = /^(-?\d{1,6})-(\d\d)-(\d\d)$/.exec(s || ''); if (!m) return null;
    let y = +m[1]; const mo = +m[2], d = +m[3];
    y -= mo <= 2 ? 1 : 0;
    const era = Math.floor(y / 400), yoe = y - era * 400;
    const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
  },
  _olDate(z) {
    z += 719468;
    const era = Math.floor(z / 146097), doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp + (mp < 10 ? 3 : -9), y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    const p = (n, w) => String(Math.abs(n)).padStart(w, '0');
    return `${y < 0 ? '-' : ''}${p(y, 4)}-${p(m, 2)}-${p(d, 2)}`;
  },
  _olHM(min) { const t = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; },
  _olMin(t) { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : 0; },

  _olState(ch) {
    if (!this._ol || this._ol.chId !== ch.id) this._ol = { chId: ch.id, scale: 0.7, tx: 40, ty: 70, fitted: false, sel: null, undo: [] };
    return this._ol;
  },
  _olUseOutline() {
    if (window.innerWidth < 760) return false;
    return (localStorage.getItem('chapterView') || 'outline') === 'outline';
  },

  // Where everything goes: the chapter's day 0, cards on the map, the tray
  _olModel(ch) {
    const O = this.OL;
    const dates = ch.scenes.map(s => s.at_date).filter(Boolean).sort((a, b) => this._olDay(a) - this._olDay(b));
    const settingNow = this._d.settings.find(s => s.id === ch.setting)?.now || '';
    const ref = ch.start_date || dates[0] || (this._olDay(settingNow) !== null ? settingNow : '');
    const refDay = this._olDay(ref);
    const placed = [], tray = [];
    for (const sc of ch.scenes) {
      if (refDay === null || (!sc.at_date && !sc.at_time)) { tray.push(sc); continue; }
      const day = sc.at_date ? this._olDay(sc.at_date) : refDay;
      const min = (day - refDay) * 1440 + this._olMin(sc.at_time);
      placed.push({ sc, min, x: min * O.PX, y: sc.y, w: Math.max(O.W, sc.duration_min * O.PX) });
    }
    // Cards nobody has laid out take the first free lane
    const taken = placed.filter(p => p.y !== null && p.y !== undefined);
    for (const p of placed.filter(p => p.y === null || p.y === undefined).sort((a, b) => a.min - b.min)) {
      let k = 0;
      const clash = y => taken.some(q => q.x < p.x + O.W + 16 && p.x < q.x + O.W + 16 && Math.abs(q.y - y) < O.H + 12);
      while (clash(k * O.LANE)) k++;
      p.y = k * O.LANE; p.auto = true; taken.push(p);
    }
    return { ref, refDay, placed, tray, byId: new Map(placed.map(p => [p.sc.id, p])), nowDay: this._olDay(settingNow) };
  },

  // ── Markup ──
  _olHTML(ch) {
    const L = this._olState(ch);
    return `<div class="ol-wrap" id="ol-wrap">
      <div class="ol-main">
        <div class="web-toolbar ol-toolbar" role="toolbar" aria-label="Outline tools">
          <button class="btn-ghost btn-sm" id="ol-undo" title="Undo a move (Ctrl+Z)" aria-label="Undo"${L.undo.length ? '' : ' disabled'}>↶</button>
          <button class="btn-ghost btn-sm" id="ol-fit" title="Fit the scenes to the screen">Fit</button>
          <button class="btn-ghost btn-sm" id="ol-zoom-in" aria-label="Zoom in">＋</button>
          <button class="btn-ghost btn-sm" id="ol-zoom-out" aria-label="Zoom out">−</button>
          <span class="form-hint ol-tip">Drag a card sideways to change its time. Drag from its ● to link it. Double-click to add a scene.</span>
        </div>
        <div class="ol-canvas" id="ol-canvas">
          <svg id="ol-svg" class="ol-svg" role="group" aria-label="Chapter outline: time runs left to right. Drag to pan, scroll or pinch to zoom.">
            <defs><marker id="ol-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>
              <marker id="ol-arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
            <g id="ol-bands"></g>
            <g id="ol-vp"><g id="ol-edges"></g><g id="ol-labels"></g><g id="ol-nodes"></g><g id="ol-temp"></g></g>
            <g id="ol-ruler"></g>
          </svg>
          <div class="web-empty ol-empty" id="ol-empty" hidden></div>
        </div>
        <div class="ol-tray" id="ol-tray" role="list" aria-label="Scenes not yet in time"></div>
      </div>
      <aside class="web-panel ol-panel" id="ol-panel" aria-label="Details"></aside>
    </div>`;
  },

  _olNodeSVG(p) {
    const O = this.OL, sc = p.sc, w = O.W, h = O.H;
    const short = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    const when = sc.at_time ? sc.at_time : sc.at_date ? 'no time yet' : '';
    const sub = [when, sc.place].filter(Boolean).join(' · ');
    const shape = sc.kind === 'decision'
      ? `<polygon class="ol-card" points="14,0 ${w - 14},0 ${w},${h / 2} ${w - 14},${h} 14,${h} 0,${h / 2}"/>`
      : `<rect class="ol-card" width="${w}" height="${h}" rx="${sc.kind === 'downtime' ? 22 : 8}"/>`;
    const label = `${sc.title}, ${this.KIND[sc.kind]}, ${this.STATUS[sc.status]}${this._when(sc) ? ', ' + this._when(sc) : ''}${sc.place ? ', at ' + sc.place : ''}`;
    return `<g class="ol-node ol-kind-${sc.kind} ol-status-${sc.status}${p.auto ? ' is-auto' : ''}" data-scene="${sc.id}" transform="translate(${p.x},${p.y})" tabindex="0" role="button" aria-label="${escHtml(label)}">
      <title>${escHtml(sc.title)}${sub ? ' · ' + escHtml(sub) : ''}</title>
      ${sc.duration_min ? `<rect class="ol-span" x="0" y="${h + 5}" width="${Math.max(4, sc.duration_min * O.PX)}" height="4" rx="2"/>` : ''}
      ${shape}
      <text class="ol-icon" x="${sc.kind === 'decision' ? 22 : 12}" y="22" aria-hidden="true">${this.KIND_ICON[sc.kind]}</text>
      <text class="ol-name" x="${sc.kind === 'decision' ? 38 : 28}" y="22">${escHtml(short(sc.title, sc.kind === 'decision' ? 20 : 22))}</text>
      <text class="ol-sub" x="${sc.kind === 'decision' ? 22 : 12}" y="44">${escHtml(short(sub, 28))}</text>
      <circle class="ol-handle" data-handle="${sc.id}" cx="${w}" cy="${h / 2}" r="7"><title>Drag to another scene to link them</title></circle>
    </g>`;
  },

  _olEdgePath(a, b) {
    const O = this.OL;
    const ax = a.x + O.W, ay = a.y + O.H / 2, bx = b.x, by = b.y + O.H / 2;
    const c = Math.max(60, Math.abs(bx - ax) / 2);
    const c1 = [ax + c, ay], c2 = [bx - c, by];
    return { d: `M${ax},${ay} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${bx - 2},${by}`,
      mid: [(ax + 3 * c1[0] + 3 * c2[0] + bx) / 8, (ay + 3 * c1[1] + 3 * c2[1] + by) / 8] };
  },

  // ── Drawing ──
  _olRender(ch) {
    if (!$('#ol-svg')) return;
    const L = this._olState(ch), M = this._olM = this._olModel(ch);
    const sel = L.sel;
    const shown = ch.links.filter(l => M.byId.has(l.from) && M.byId.has(l.to));
    $('#ol-edges').innerHTML = shown.map(l => {
      const { d } = this._olEdgePath(M.byId.get(l.from), M.byId.get(l.to));
      const on = sel?.type === 'edge' && sel.id === l.id;
      return `<g class="ol-edge${on ? ' is-sel' : ''}${l.chosen ? ' is-chosen' : ''}" data-edge="${l.id}"><path class="ol-edge-line" d="${d}" marker-end="url(#${on ? 'ol-arrow-sel' : 'ol-arrow'})"/><path class="ol-edge-hit" d="${d}"/></g>`;
    }).join('');
    $('#ol-labels').innerHTML = shown.filter(l => l.label).map(l => {
      const { mid } = this._olEdgePath(M.byId.get(l.from), M.byId.get(l.to));
      return `<g class="ol-label${l.chosen ? ' is-chosen' : ''}" data-edge="${l.id}" transform="translate(${mid[0]},${mid[1]})"><rect rx="9" ry="9" height="18" y="-9"/><text text-anchor="middle" dy="0.35em">${escHtml(l.label.length > 26 ? l.label.slice(0, 25) + '…' : l.label)}</text></g>`;
    }).join('');
    $('#ol-nodes').innerHTML = M.placed.map(p => this._olNodeSVG(p)).join('');
    $$('#ol-labels .ol-label').forEach(g => { const w = g.querySelector('text').getComputedTextLength() + 16; const r = g.querySelector('rect'); r.setAttribute('width', w); r.setAttribute('x', -w / 2); });
    $$('#ol-nodes .ol-node').forEach(n => n.classList.toggle('is-sel', sel?.type === 'scene' && sel.id === +n.dataset.scene));
    // The tray
    $('#ol-tray').innerHTML = `<span class="ol-tray-h" id="ol-tray-h">Not yet in time</span>
      ${M.tray.map(sc => `<button type="button" role="listitem" class="ol-tray-item scene-${sc.kind}${sel?.type === 'scene' && sel.id === sc.id ? ' is-sel' : ''}" data-tray="${sc.id}" title="${M.refDay === null ? 'Give the chapter a start date to lay scenes out in time' : 'Drag onto the map to give it a time'}">
        <span aria-hidden="true">${this.KIND_ICON[sc.kind]}</span> ${escHtml(sc.title)}</button>`).join('') || '<span class="form-hint">Every scene has a time. Drag one here to take it out of time.</span>'}`;
    const empty = $('#ol-empty');
    if (M.refDay === null) {
      empty.hidden = false;
      empty.innerHTML = `<p><strong>When does this chapter start?</strong> Give it a date and its scenes can be laid out in time.</p>
        <p><input type="date" class="form-input" id="ol-start" aria-label="The chapter starts on"> <button class="btn-primary btn-sm" id="ol-start-save">Set the start</button></p>`;
      $('#ol-start-save').addEventListener('click', () => { const v = $('#ol-start').value; if (v) this._olSave('PUT', `${this._base()}/chapters/${ch.id}`, { start_date: v }, ch); });
    } else if (!ch.scenes.length) {
      empty.hidden = false;
      empty.innerHTML = '<p><strong>No scenes yet.</strong> Double-click the map where a scene should happen, or use <strong>＋ Scene</strong>.</p>';
    } else empty.hidden = true;
    if (!L.fitted) this._olFit(ch); else this._olView();
    this._olPanel(ch);
  },

  _olView() {
    const L = this._ol;
    $('#ol-vp')?.setAttribute('transform', `translate(${L.tx.toFixed(1)},${L.ty.toFixed(1)}) scale(${L.scale.toFixed(3)})`);
    this._olRuler();
  },
  _olFit(ch) {
    const L = this._ol, M = this._olM, O = this.OL, svg = $('#ol-svg'); if (!svg) return;
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    L.fitted = true;
    if (!M.placed.length) { L.scale = 0.7; L.tx = 60; L.ty = 80; return this._olView(); }
    const x0 = Math.min(...M.placed.map(p => p.x)), x1 = Math.max(...M.placed.map(p => p.x + p.w));
    const y0 = Math.min(...M.placed.map(p => p.y)), y1 = Math.max(...M.placed.map(p => p.y + O.H + 12));
    const top = 56, pad = 50;
    L.scale = Math.max(0.08, Math.min(1.2, Math.min((r.width - pad * 2) / (x1 - x0 || 1), (r.height - top - pad) / (y1 - y0 || 1))));
    L.tx = r.width / 2 - (x0 + x1) / 2 * L.scale; L.ty = top + (r.height - top) / 2 - (y0 + y1) / 2 * L.scale;
    this._olView();
  },
  _olZoomAt(x, y, f) {
    const L = this._ol, s = Math.max(0.05, Math.min(2.5, L.scale * f));
    L.tx = x - (x - L.tx) * (s / L.scale); L.ty = y - (y - L.ty) * (s / L.scale); L.scale = s;
    this._olView();
  },

  // The time ruler and day bands, in screen space
  _olRuler() {
    const L = this._ol, M = this._olM, O = this.OL, svg = $('#ol-svg'); if (!svg || !M) return;
    const r = svg.getBoundingClientRect(), W = r.width, H = r.height;
    if (M.refDay === null) { $('#ol-ruler').innerHTML = ''; $('#ol-bands').innerHTML = ''; return; }
    const px = L.scale * O.PX;   // screen px per minute
    const m0 = -L.tx / px, m1 = (W - L.tx) / px;
    const sx = m => L.tx + m * px;
    const step = [15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 43200].find(s => s * px >= 64) || 43200;
    const d0 = Math.floor(m0 / 1440), d1 = Math.ceil(m1 / 1440);
    let bands = '';
    if (d1 - d0 < 400) for (let d = d0; d < d1; d++) {
      const x = sx(d * 1440), w = 1440 * px;
      bands += `<rect class="ol-band${((d % 2) + 2) % 2 ? ' is-odd' : ''}" x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="${H}"/>`;
    }
    if (M.nowDay !== null) {
      const x = sx((M.nowDay - M.refDay) * 1440);
      if (x > -2 && x < W + 2) bands += `<line class="ol-now" x1="${x}" y1="36" x2="${x}" y2="${H}"/><text class="ol-now-t" x="${x + 4}" y="50">today in the setting</text>`;
    }
    $('#ol-bands').innerHTML = bands;
    let ticks = `<rect class="ol-ruler-bg" x="0" y="0" width="${W}" height="36"/>`;
    const first = Math.floor(m0 / step) * step;
    let firstDayX = Infinity;
    for (let m = first; m <= m1; m += step) {
      if (sx(m) < 0) continue;
      const x = sx(m), day = M.refDay + Math.floor(m / 1440), midnight = ((m % 1440) + 1440) % 1440 === 0;
      const label = step >= 1440 || midnight ? Wiki.dateText(this._olDate(day), { short: true }) : this._olHM(m);
      if (midnight || step >= 1440) firstDayX = Math.min(firstDayX, x);
      ticks += `<line class="ol-tick${midnight ? ' is-day' : ''}" x1="${x}" y1="${midnight ? 0 : 22}" x2="${x}" y2="36"/><text class="ol-tick-t${midnight ? ' is-day' : ''}" x="${x + 4}" y="${midnight ? 14 : 30}">${escHtml(label)}</text>`;
    }
    // Which day the left edge is in, unless a day's own label is close by
    if (step < 1440 && firstDayX > 110) ticks += `<text class="ol-tick-t is-day" x="6" y="14">${escHtml(Wiki.dateText(this._olDate(M.refDay + Math.floor(m0 / 1440)), { short: true }))}</text>`;
    $('#ol-ruler').innerHTML = ticks;
  },

  // ── Saving ──
  async _olSave(method, url, body, ch, focusId = null) {
    try {
      const r = await this._api(method, url, body);
      if (r.stories) this._d = { ...this._d, ...r };
      const f = this._chapter(ch.id);
      if (!f) return this._redraw();
      this._olCh = f.ch;
      this._olRender(f.ch);
      $('#ol-undo') && ($('#ol-undo').disabled = !this._ol.undo.length);
      if (focusId) $(`#ol-nodes [data-scene="${focusId}"]`)?.focus({ preventScroll: true });
      return r;
    } catch (err) { toast(err.message, 'error'); this._olRender(this._olCh); return null; }
  },
  // Minutes from day 0 → the scene's date and time
  _olWhen(min) {
    const M = this._olM;
    return { at_date: this._olDate(M.refDay + Math.floor(min / 1440)), at_time: this._olHM(min) };
  },
  _olMove(ch, id, min, y, label = 'Move') {
    const sc = ch.scenes.find(s => s.id === id);
    this._ol.undo.push({ label, id, before: { at_date: sc.at_date, at_time: sc.at_time, y: sc.y } });
    if (this._ol.undo.length > 50) this._ol.undo.shift();
    const body = min === null ? { at_date: '', at_time: '', y: null } : { ...this._olWhen(min), y: Math.round(y) };
    return this._olSave('PUT', `${this._base()}/scenes/${id}`, body, ch, id);
  },
  async _olUndo(ch) {
    const u = this._ol.undo.pop(); if (!u) return;
    await this._olSave('PUT', `${this._base()}/scenes/${u.id}`, u.before, ch, u.id);
    toast(`Undid: ${u.label.toLowerCase()}`);
  },
  _olLink(ch, from, to) {
    const src = ch.scenes.find(s => s.id === from);
    if (ch.links.some(l => l.from === from && l.to === to)) return;
    if (src.kind !== 'decision') return this._olSave('POST', `${this._base()}/chapters/${ch.id}/links`, { from, to, label: '' }, ch);
    App.showModal('A branch', `<div class="form-group"><label class="form-label" for="ol-branch">Which choice leads to “${escHtml(ch.scenes.find(s => s.id === to)?.title || '')}”?</label>
      <input id="ol-branch" class="form-input" maxlength="120" placeholder="If they follow him"></div>`, async () => {
      const r = await this._olSave('POST', `${this._base()}/chapters/${ch.id}/links`, { from, to, label: $('#ol-branch').value }, ch);
      if (r) App.closeModal();
    }, 'Add the branch', 'btn-primary');
    $('#ol-branch').focus();
    $('#ol-branch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#modal-confirm').click(); } });
  },

  // ── The side panel ──
  _olPanel(ch) {
    const P = $('#ol-panel'); if (!P) return;
    const sel = this._ol.sel, M = this._olM;
    const name = id => escHtml(ch.scenes.find(s => s.id === id)?.title || '?');
    if (sel?.type === 'scene' && ch.scenes.some(s => s.id === sel.id)) {
      const sc = ch.scenes.find(s => s.id === sel.id), out = ch.links.filter(l => l.from === sc.id), into = ch.links.filter(l => l.to === sc.id);
      P.innerHTML = `<div class="ol-panel-head"><h3 tabindex="-1">${escHtml(sc.title)}</h3><button class="btn-ghost btn-sm" id="ol-close" aria-label="Close">✕</button></div>
        <p class="story-kicker">${escHtml(this.KIND[sc.kind])} · ${this._chip(sc.status)}</p>
        ${this._when(sc) ? `<p class="ol-when">${escHtml(this._when(sc))}</p>` : '<p class="form-hint">Not yet in time.</p>'}
        ${sc.place ? `<p>📍 ${escHtml(sc.place)}</p>` : ''}
        ${sc.cast.length ? `<p><span class="form-hint">NPCs</span> ${sc.cast.map(c => escHtml(c.name || '?')).join(', ')}</p>` : ''}
        ${sc.threads.length ? `<p><span class="form-hint">Threads</span> ${sc.threads.map(t => escHtml(t.name || '?')).join(', ')}</p>` : ''}
        ${sc.public_text ? `<p class="scene-text">${this._t(sc.public_text)}</p>` : ''}
        ${sc.notes ? `<details class="story-notes"><summary>Storyteller notes</summary><p>${this._t(sc.notes)}</p></details>` : ''}
        ${into.length ? `<p class="scene-next">From: ${into.map(l => name(l.from)).join(' · ')}</p>` : ''}
        ${out.length ? `<p class="scene-next">${sc.kind === 'decision' ? 'Branches' : 'Leads to'}: ${out.map(l => `${name(l.to)}${l.label ? ` <span class="form-hint">(${escHtml(l.label)})</span>` : ''}`).join(' · ')}</p>` : ''}
        <div class="form-group"><label class="form-label" for="ol-status">Status</label>
          <select id="ol-status" class="form-select">${this._statusOptions(['sketch', 'planned', 'played', 'skipped'], sc.status)}</select></div>
        <div class="ol-panel-actions">
          <button class="btn-primary btn-sm" id="ol-edit">✎ Edit</button>
          <button class="btn-secondary btn-sm" id="ol-next">＋ Next scene</button>
          ${M.byId.has(sc.id) ? '<button class="btn-ghost btn-sm" id="ol-untime">Take out of time</button>' : ''}
          <button class="btn-danger btn-sm" id="ol-del">Delete</button>
        </div>`;
      $('#ol-close').addEventListener('click', () => this._olSelect(ch, null));
      $('#ol-status').addEventListener('change', e => this._olSave('PUT', `${this._base()}/scenes/${sc.id}`, { status: e.target.value }, ch));
      $('#ol-edit').addEventListener('click', () => this._sceneForm(ch, sc));
      $('#ol-next').addEventListener('click', () => {
        const p = M.byId.get(sc.id);
        const at = p ? this._olWhen(p.min + Math.max(sc.duration_min, 60)) : null;
        this._sceneForm(ch, null, { kind: 'scene', after: sc.id, at: at && { date: at.at_date, time: at.at_time }, y: p ? p.y : null });
      });
      $('#ol-untime')?.addEventListener('click', () => this._olMove(ch, sc.id, null, null, 'Take out of time'));
      $('#ol-del').addEventListener('click', () => { if (confirm(`Delete the scene “${sc.title}”?`)) { this._ol.sel = null; this._olSave('DELETE', `${this._base()}/scenes/${sc.id}`, null, ch); } });
      return;
    }
    if (sel?.type === 'edge' && ch.links.some(l => l.id === sel.id)) {
      const l = ch.links.find(x => x.id === sel.id), src = ch.scenes.find(s => s.id === l.from);
      P.innerHTML = `<div class="ol-panel-head"><h3 tabindex="-1">${src?.kind === 'decision' ? 'A branch' : 'A link'}</h3><button class="btn-ghost btn-sm" id="ol-close" aria-label="Close">✕</button></div>
        <p>${name(l.from)} → ${name(l.to)}</p>${l.chosen ? '<p class="form-hint">✓ Taken at the table</p>' : ''}
        <div class="form-group"><label class="form-label" for="ol-link-label">${src?.kind === 'decision' ? 'The choice' : 'Label'}</label>
          <input id="ol-link-label" class="form-input" maxlength="120" value="${escHtml(l.label)}" placeholder="${src?.kind === 'decision' ? 'If they…' : 'Optional'}"></div>
        <div class="ol-panel-actions"><button class="btn-primary btn-sm" id="ol-link-save">Save</button><button class="btn-danger btn-sm" id="ol-link-del">Remove the link</button></div>`;
      $('#ol-close').addEventListener('click', () => this._olSelect(ch, null));
      $('#ol-link-save').addEventListener('click', () => this._olSave('POST', `${this._base()}/chapters/${ch.id}/links`, { from: l.from, to: l.to, label: $('#ol-link-label').value }, ch));
      $('#ol-link-label').addEventListener('keydown', e => { if (e.key === 'Enter') $('#ol-link-save').click(); });
      $('#ol-link-del').addEventListener('click', () => { this._ol.sel = null; this._olSave('DELETE', `${this._base()}/links/${l.id}`, null, ch); });
      return;
    }
    const placed = M.placed.map(p => p.min);
    const span = placed.length ? Math.max(...placed) - Math.min(...placed) : 0;
    P.innerHTML = `<div class="ol-panel-head"><h3 tabindex="-1">The outline</h3></div>
      <p>${ch.scenes.length} scene${ch.scenes.length === 1 ? '' : 's'}, ${ch.scenes.filter(s => s.status === 'played').length} played${M.tray.length ? `, ${M.tray.length} not yet in time` : ''}.</p>
      ${placed.length > 1 ? `<p class="form-hint">From first to last: ${span >= 1440 ? `${Math.round(span / 144) / 10} days` : `${Math.round(span / 6) / 10} hours`} in game.</p>` : ''}
      <ul class="ol-help">
        <li>Drag a card sideways to change when it happens, up or down to lay it out.</li>
        <li>Drag from the ● on a card’s right edge to another card to link them. A decision point’s links are its branches.</li>
        <li>Double-click empty space to add a scene at that time.</li>
        <li>Drag a scene into the tray below to take it out of time; drag one from the tray onto the map to give it a time.</li>
        <li>Arrow keys move the selected card: ←/→ by 15 minutes (Shift: an hour), ↑/↓ a lane.</li>
      </ul>`;
  },
  _olSelect(ch, sel) {
    this._ol.sel = sel;
    $$('#ol-nodes .ol-node').forEach(n => n.classList.toggle('is-sel', sel?.type === 'scene' && sel.id === +n.dataset.scene));
    $$('#ol-tray .ol-tray-item').forEach(n => n.classList.toggle('is-sel', sel?.type === 'scene' && sel.id === +n.dataset.tray));
    $$('#ol-edges .ol-edge').forEach(n => {
      const on = sel?.type === 'edge' && sel.id === +n.dataset.edge;
      n.classList.toggle('is-sel', on); n.querySelector('.ol-edge-line').setAttribute('marker-end', `url(#${on ? 'ol-arrow-sel' : 'ol-arrow'})`);
    });
    this._olPanel(ch);
  },

  // ── Wiring ──
  _olWire(ch) {
    this._olCh = ch;
    const L = this._ol, O = this.OL, svg = $('#ol-svg');
    const cur = () => this._olCh;
    const pt = e => { const r = svg.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const world = p => ({ x: (p.x - L.tx) / L.scale, y: (p.y - L.ty) / L.scale });
    const snap = x => Math.round(x / O.PX / O.SNAP) * O.SNAP;
    const overTray = e => { const r = $('#ol-tray').getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right; };
    $('#ol-fit').addEventListener('click', () => this._olFit(cur()));
    $('#ol-undo').addEventListener('click', () => this._olUndo(cur()));
    const zoomBy = f => { const r = svg.getBoundingClientRect(); this._olZoomAt(r.width / 2, r.height / 2, f); };
    $('#ol-zoom-in').addEventListener('click', () => zoomBy(1.25));
    $('#ol-zoom-out').addEventListener('click', () => zoomBy(0.8));
    const ptrs = new Map();
    let drag = null;
    svg.addEventListener('wheel', e => { e.preventDefault(); const p = pt(e); this._olZoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    svg.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      ptrs.set(e.pointerId, pt(e));
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: L.scale, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tx: L.tx, ty: L.ty };
        return;
      }
      const p = pt(e), handle = e.target.closest('[data-handle]'), node = e.target.closest('[data-scene]'), edge = e.target.closest('[data-edge]');
      svg.setPointerCapture(e.pointerId);
      if (handle) drag = { kind: 'link', from: +handle.dataset.handle, start: p };
      else if (node) { const q = this._olM.byId.get(+node.dataset.scene); drag = { kind: 'node', id: q.sc.id, start: p, ox: q.x, oy: q.y, el: node }; }
      else if (edge) drag = { kind: 'edge', id: +edge.dataset.edge, start: p };
      else drag = { kind: 'pan', start: p, tx: L.tx, ty: L.ty };
    });
    svg.addEventListener('pointermove', e => {
      if (!drag) return;
      ptrs.set(e.pointerId, pt(e));
      const p = pt(e);
      if (drag.kind === 'pinch' && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        const s = Math.max(0.05, Math.min(2.5, drag.s0 * d / drag.d0));
        L.tx = drag.mid.x - (drag.mid.x - drag.tx) * (s / drag.s0); L.ty = drag.mid.y - (drag.mid.y - drag.ty) * (s / drag.s0); L.scale = s;
        return this._olView();
      }
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.kind === 'pan') { L.tx = drag.tx + dx; L.ty = drag.ty + dy; this._olView(); }
      else if (drag.kind === 'node' && drag.moved) {
        const min = snap(drag.ox + dx / L.scale), y = drag.oy + dy / L.scale;
        drag.min = min; drag.y = y;
        drag.el.setAttribute('transform', `translate(${min * O.PX},${y})`);
        drag.el.classList.add('is-drag');
        const tip = `${Wiki.dateText(this._olWhen(min).at_date, { short: true })}, ${this._olHM(min)}`;
        let t = $('#ol-temp .ol-drag-time');
        if (!t) { $('#ol-temp').insertAdjacentHTML('beforeend', '<text class="ol-drag-time"></text>'); t = $('#ol-temp .ol-drag-time'); }
        t.setAttribute('x', min * O.PX); t.setAttribute('y', y - 8); t.textContent = tip;
        $('#ol-tray').classList.toggle('is-target', overTray(e));
      } else if (drag.kind === 'link') {
        const s = this._olM.byId.get(drag.from), w = world(p);
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('#ol-nodes [data-scene]');
        $$('.ol-node.is-target').forEach(x => x.classList.remove('is-target'));
        if (over && +over.dataset.scene !== drag.from) over.classList.add('is-target');
        let line = $('#ol-temp .ol-temp-line');
        if (!line) { $('#ol-temp').insertAdjacentHTML('beforeend', '<path class="ol-temp-line"/>'); line = $('#ol-temp .ol-temp-line'); }
        line.setAttribute('d', `M${s.x + O.W},${s.y + O.H / 2} L${w.x},${w.y}`);
      }
    });
    const end = e => {
      ptrs.delete(e.pointerId);
      if (!drag) return;
      const d = drag; if (d.kind === 'pinch') { if (!ptrs.size) drag = null; return; }
      drag = null;
      $('#ol-temp').innerHTML = ''; $('#ol-tray').classList.remove('is-target');
      if (d.kind === 'pan' && !d.moved) this._olSelect(cur(), null);
      else if (d.kind === 'edge' && !d.moved) this._olSelect(cur(), { type: 'edge', id: d.id });
      else if (d.kind === 'node') {
        if (!d.moved) return this._olSelect(cur(), { type: 'scene', id: d.id });
        if (overTray(e)) return this._olMove(cur(), d.id, null, null, 'Take out of time');
        this._olMove(cur(), d.id, d.min, d.y);
      } else if (d.kind === 'link') {
        $$('.ol-node.is-target').forEach(x => x.classList.remove('is-target'));
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('#ol-nodes [data-scene]');
        const to = over && +over.dataset.scene;
        if (to && to !== d.from) this._olLink(cur(), d.from, to);
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', e => {
      const under = document.elementFromPoint(e.clientX, e.clientY), hit = under && svg.contains(under) ? under : e.target;
      const node = hit.closest('[data-scene]');
      if (node) return this._sceneForm(cur(), cur().scenes.find(s => s.id === +node.dataset.scene));
      if (hit.closest('[data-edge]') || this._olM.refDay === null) return;
      const w = world(pt(e)), at = this._olWhen(snap(w.x));
      this._sceneForm(cur(), null, { kind: 'scene', at: { date: at.at_date, time: at.at_time }, y: Math.round(w.y - O.H / 2) });
    });
    // Keyboard: Enter selects; arrows move a selected card
    let pending = null;
    svg.addEventListener('keydown', e => {
      const node = e.target.closest?.('[data-scene]');
      if (!node) return;
      const id = +node.dataset.scene, q = this._olM.byId.get(id);
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this._olSelect(cur(), { type: 'scene', id }); return; }
      const dm = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, dl = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!dm && !dl) return;
      e.preventDefault();
      if (!pending || pending.id !== id) pending = { id, min: q.min, y: q.y };
      pending.min += dm * (e.shiftKey ? 60 : O.SNAP); pending.y += dl * O.LANE;
      node.setAttribute('transform', `translate(${pending.min * O.PX},${pending.y})`);
      clearTimeout(pending.t);
      const p = pending;
      p.t = setTimeout(() => { pending = null; this._olMove(cur(), p.id, p.min, p.y); }, 500);
    });
    // The tray: click to select, drag onto the map to give a time
    $('#ol-tray').addEventListener('pointerdown', e => {
      const item = e.target.closest('[data-tray]'); if (!item || e.button > 0) return;
      const id = +item.dataset.tray, start = { x: e.clientX, y: e.clientY };
      let ghost = null;
      const move = ev => {
        if (!ghost && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 5 && this._olM.refDay !== null) {
          ghost = item.cloneNode(true); ghost.classList.add('ol-tray-ghost'); document.body.appendChild(ghost);
        }
        if (ghost) { ghost.style.left = `${ev.clientX + 8}px`; ghost.style.top = `${ev.clientY + 8}px`; }
      };
      const up = ev => {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
        if (!ghost) return this._olSelect(cur(), { type: 'scene', id });
        ghost.remove();
        const r = svg.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
        const w = world({ x: ev.clientX - r.left, y: ev.clientY - r.top });
        this._olMove(cur(), id, snap(w.x), w.y - O.H / 2, 'Give a time');
      };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
    });
    if (this._olKeys) document.removeEventListener('keydown', this._olKeys);
    document.addEventListener('keydown', this._olKeys = e => {
      if (!$('#ol-svg')) { document.removeEventListener('keydown', this._olKeys); this._olKeys = null; return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || $('#modal-overlay')?.style.display === 'flex') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this._olUndo(cur()); }
      else if (e.key === 'Escape' && L.sel) this._olSelect(cur(), null);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && L.sel) { const b = $('#ol-del, #ol-link-del'); if (b) { e.preventDefault(); b.click(); } }
    });
    if (this._olResize) window.removeEventListener('resize', this._olResize);
    window.addEventListener('resize', this._olResize = () => { if ($('#ol-svg')) this._olRuler(); else { window.removeEventListener('resize', this._olResize); this._olResize = null; } });
  },
});
