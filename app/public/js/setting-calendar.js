// Living setting, phase 2: the calendar. Extends SettingUI (setting-ui.js) with
// the in-game "today" bar, the Calendar tab, calendar settings and events.
// Astronomy and observances come from SettingAstro (setting-astro.js).
Object.assign(SettingUI, {
  _cal: { month: null, day: null },   // month shown ('YYYY-MM'), selected day

  // ── Formatting ─────────────────────────────────────────────────────────────
  _date(iso, opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
    const p = SettingAstro.parseISO(iso); if (!p) return '';
    const dt = new Date(0); dt.setUTCFullYear(p.y, p.m - 1, p.d);
    return dt.toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
  },
  _shortDate(iso) { return this._date(iso, { day: 'numeric', month: 'short', year: 'numeric' }); },
  _calRules() { return this._d.calendar.rules; },
  _moonFor(iso) { return SettingAstro.moonDays(iso, iso, this._calRules().utc_offset)[iso] || null; },
  _inAstroRange(iso) { const y = +iso.slice(0, 4); return y >= SettingAstro.MIN_YEAR && y <= SettingAstro.MAX_YEAR; },

  // ── The "today" bar (top of every setting tab) ─────────────────────────────
  // The Today bar. On phones it folds to one line: the date, the moon, and an
  // Advance… menu (or Review turn while a drafted turn waits).
  _todayBarHTML() {
    const cal = this._d.calendar, ro = this._ro();
    if (!cal.now) {
      return `<div class="setting-today setting-today-unset">
        <span><span class="setting-today-long">The calendar isn't set yet. Set the in-game date to track time, the moon and coming events.</span><span class="setting-today-short">No in-game date yet.</span></span>
        ${ro ? '' : '<button class="btn-primary btn-sm" id="cal-set-today">Set the date</button>'}
      </div>`;
    }
    const moon = this._inAstroRange(cal.now) ? this._moonFor(cal.now) : null;
    const draft = this._draftTurn();
    return `<div class="setting-today">
      <div class="setting-today-date">
        <span class="chronicle-info-label">Today in game</span>
        <strong><span class="setting-today-long">${escHtml(this._date(cal.now))}</span><span class="setting-today-short">${escHtml(this._date(cal.now, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</span></strong>
        ${moon ? `<span class="setting-today-moon" title="${escHtml(moon.auspice.moon)} moon: the ${escHtml(moon.auspice.auspice)}'s moon (W20 p. 145)">${moon.glyph}<span class="setting-today-moon-name"> ${escHtml(moon.name)}</span></span>` : ''}
      </div>
      ${ro ? '' : draft ? `<div class="setting-today-actions">
        <span class="setting-hint">A turn to ${escHtml(this._shortDate(draft.to_date))} is waiting.</span>
        <button class="btn-primary btn-sm" data-review-turn="${draft.id}">Review turn</button></div>` : `<div class="setting-today-actions setting-adv">
        <span class="setting-hint setting-adv-label">Advance</span>
        <button class="btn-secondary btn-sm setting-adv-toggle" id="setting-adv-toggle" aria-expanded="false" aria-controls="setting-adv-menu">Advance…</button>
        <div class="setting-adv-menu" id="setting-adv-menu">
          <button class="btn-ghost btn-sm" data-adv="d1">+1 day</button>
          <button class="btn-ghost btn-sm" data-adv="d7">+1 week</button>
          <button class="btn-ghost btn-sm" data-adv="m1">+1 month</button>
          <button class="btn-ghost btn-sm" id="cal-set-today">Set date…</button>
        </div>
      </div>`}
    </div>`;
  },
  _wireTodayBar() {
    $$('[data-adv]').forEach(b => b.addEventListener('click', () => {
      const now = this._d.calendar.now, k = b.dataset.adv;
      const to = k[0] === 'm' ? SettingAstro.addMonths(now, +k.slice(1)) : SettingAstro.addDays(now, +k.slice(1));
      this._advanceTo(to);
    }));
    $('#cal-set-today')?.addEventListener('click', () => this._setTodayDialog());
    // The phone menu: the toggle opens it; Escape, a pick or a tap outside closes it
    const tog = $('#setting-adv-toggle'), menu = $('#setting-adv-menu');
    if (this._advOutside) document.removeEventListener('pointerdown', this._advOutside, true);
    if (tog && menu) {
      const set = open => {
        menu.classList.toggle('open', open); tog.setAttribute('aria-expanded', String(open));
        if (open) menu.querySelector('button')?.focus();
      };
      this._advOutside = e => { if (menu.classList.contains('open') && !e.target.closest('.setting-adv')) set(false); };
      document.addEventListener('pointerdown', this._advOutside, true);
      tog.addEventListener('click', () => set(!menu.classList.contains('open')));
      menu.addEventListener('click', e => { if (e.target.closest('button')) set(false); });
      menu.parentElement.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { e.stopPropagation(); set(false); tog.focus(); } });
    }
    this._wireReviewButtons();
  },
  async _setToday(iso) {
    try {
      this._d.calendar = await this._api('PUT', `${this._base()}/calendar`, { now: iso });
      this._cal.month = iso.slice(0, 7); this._cal.day = iso;
      this._render();
      toast(`Today is now ${this._shortDate(iso)}`);
    } catch (err) { toast(err.message, 'error'); }
  },
  _setTodayDialog() {
    const cal = this._d.calendar;
    const yr = parseInt(this._d.setting.year, 10);
    const guess = cal.now || (yr >= 1 && yr <= 9999 ? `${String(yr).padStart(4, '0')}-01-01` : new Date().toISOString().slice(0, 10));
    this._modal('Set the in-game date', `
      <label class="setting-block">Today in game<input type="date" class="form-input" id="cal-today-input" value="${guess}"></label>
      <p class="setting-hint">${cal.now ? '<strong>Advance</strong> rolls every faction goal due before that date, for you to review. <strong>Just move the date</strong> skips any rolls in between: use it to correct a mistake or to jump past a quiet stretch.'
        : `This also records when the setting began. ${this._d.setting.year ? `The setting's year is ${escHtml(this._d.setting.year)}.` : ''}`}</p>
      ${cal.now ? '<div class="setting-modal-extra"><button class="btn-ghost btn-sm" id="cal-just-move">Just move the date</button></div>' : ''}`,
      async () => {
        const v = $('#cal-today-input').value;
        if (!SettingAstro.isValidISO(v)) { toast('Pick a full date.', 'error'); return; }
        App.closeModal();
        if (cal.now && v > cal.now) await this._advanceTo(v); else await this._setToday(v);
      }, cal.now ? 'Advance' : 'Set date', 'btn-primary');
    $('#cal-just-move')?.addEventListener('click', async () => {
      const v = $('#cal-today-input').value;
      if (!SettingAstro.isValidISO(v)) { toast('Pick a full date.', 'error'); return; }
      App.closeModal(); await this._setToday(v);
    });
  },

  // ── Events, observances and sessions for a range ───────────────────────────
  // Expands repeating events. A multi-day event keeps its length on each repeat.
  _eventsIn(from, to) {
    const out = [];
    for (const e of this._d.events) {
      const len = e.end_date ? SettingAstro.diffDays(e.date, e.end_date) : 0;
      const starts = [];
      if (e.repeat === 'none') starts.push(e.date);
      else {
        const p = SettingAstro.parseISO(e.date), f = SettingAstro.parseISO(from), t = SettingAstro.parseISO(to);
        if (e.repeat === 'yearly') {
          for (let y = Math.max(p.y, f.y - 1); y <= t.y; y++) {
            const d = SettingAstro.toISO(y, p.m, p.d);
            if (d.slice(5) === e.date.slice(5)) starts.push(d);   // 29 Feb only in leap years
          }
        } else {
          for (let y = f.y - 1; y <= t.y; y++) for (let m = 1; m <= 12; m++) {
            if (p.d > SettingAstro.daysInMonth(y, m)) continue;  // the 31st only in long months
            const d = SettingAstro.toISO(y, m, p.d);
            if (d >= e.date) starts.push(d);
          }
        }
      }
      for (const s of starts) {
        const end = len ? SettingAstro.addDays(s, len) : s;
        if (end >= from && s <= to) out.push({ ...e, occ_start: s, occ_end: end });
      }
    }
    // Goal deadlines (open goals only) appear as deadline items
    for (const g of this._d.goals || []) {
      if (!g.deadline || !(g.status === 'active' || g.status === 'paused') || g.deadline < from || g.deadline > to) continue;
      out.push({ id: null, goal_id: g.id, kind: 'deadline', title: `Deadline: ${g.title}`, body: '', repeat: 'none',
        faction_id: g.faction_id, occ_start: g.deadline, occ_end: g.deadline });
    }
    // Quest deadlines (open threads only)
    for (const t of this._d.threads || []) {
      if (!t.deadline || t.status === 'resolved' || t.deadline < from || t.deadline > to) continue;
      out.push({ id: null, thread_id: t.id, kind: 'deadline', title: `Quest due: ${t.name}`, body: '', repeat: 'none', occ_start: t.deadline, occ_end: t.deadline });
    }
    return out;
  },
  _sessionsIn(from, to) {
    const now = this._d.calendar.now;
    return this._d.sessions.filter(s => s.ingame_start).map(s => {
      const end = s.ingame_end || (s.status === 'active' && now >= s.ingame_start ? now : s.ingame_start);
      return { ...s, occ_start: s.ingame_start, occ_end: end };
    }).filter(s => s.occ_end >= from && s.occ_start <= to);
  },
  _observancesIn(from, to) {
    const r = this._calRules();
    return SettingAstro.observances(from, to, r.packs, r.utc_offset);
  },
  // Everything on one day
  _dayItems(iso, ev, obs, ses) {
    return {
      obs: obs.filter(o => o.date === iso),
      events: ev.filter(e => e.occ_start <= iso && e.occ_end >= iso),
      sessions: ses.filter(s => s.occ_start <= iso && s.occ_end >= iso),
    };
  },

  // ── Calendar tab ───────────────────────────────────────────────────────────
  _calendarHTML() {
    const cal = this._d.calendar;
    const base = cal.now || (this._d.setting.year && /^\d{1,4}$/.test(this._d.setting.year.trim())
      ? `${this._d.setting.year.trim().padStart(4, '0')}-01-01` : new Date().toISOString().slice(0, 10));
    if (!this._cal.month || !SettingAstro.isValidISO(this._cal.month + '-01')) this._cal.month = base.slice(0, 7);
    if (!this._cal.day) this._cal.day = cal.now || base;
    const [y, m] = this._cal.month.split('-').map(Number);
    const first = SettingAstro.toISO(y, m, 1), last = SettingAstro.toISO(y, m, SettingAstro.daysInMonth(y, m));
    const lead = SettingAstro.dayOfWeek(first);
    const gridFrom = SettingAstro.addDays(first, -lead);
    const cells = Math.ceil((lead + SettingAstro.daysInMonth(y, m)) / 7) * 7;
    const gridTo = SettingAstro.addDays(gridFrom, cells - 1);
    const astro = this._inAstroRange(first);
    const moon = astro ? SettingAstro.moonDays(gridFrom, gridTo, this._calRules().utc_offset) : {};
    const ev = this._eventsIn(gridFrom, gridTo), obs = astro ? this._observancesIn(gridFrom, gridTo) : [], ses = this._sessionsIn(gridFrom, gridTo);
    const dows = Array.from({ length: 7 }, (_, i) => this._date(SettingAstro.addDays('2023-01-01', i), { weekday: 'short' }));
    let grid = '';
    for (let i = 0; i < cells; i++) {
      const d = SettingAstro.addDays(gridFrom, i), it = this._dayItems(d, ev, obs, ses), mo = moon[d];
      const cls = ['setting-cal-day', d.slice(0, 7) !== this._cal.month ? 'other' : '', d === cal.now ? 'today' : '',
        d === this._cal.day ? 'selected' : '', cal.now && d < cal.now ? 'past' : ''].filter(Boolean).join(' ');
      const chips = [
        ...it.sessions.map(s => `<span class="setting-cal-chip chip-session" title="${this._d.chronicles.length > 1 ? escHtml(s.chronicle_name) + ', ' : ''}Session ${s.number}${s.title ? ': ' + escHtml(s.title) : ''}">S${s.number}</span>`),
        ...it.events.map(e => `<span class="setting-cal-chip chip-${escHtml(e.kind)}" title="${escHtml(e.title)}">${escHtml(e.title)}</span>`),
        ...it.obs.filter(o => o.pack !== 'moon').map(o => `<span class="setting-cal-chip chip-obs" title="${escHtml(o.title)}${o.page ? ' (' + escHtml(o.page) + ')' : ''}">${escHtml(o.title)}</span>`),
      ];
      grid += `<button class="${cls}" data-day="${d}" aria-label="${escHtml(this._date(d))}${chips.length ? `, ${chips.length} item${chips.length > 1 ? 's' : ''}` : ''}">
        <span class="setting-cal-num">${+d.slice(8)}${mo ? `<span class="setting-cal-moon${mo.event ? ' principal' : ''}" title="${escHtml(mo.name)}">${mo.glyph}</span>` : ''}</span>
        <span class="setting-cal-chips">${chips.slice(0, 3).join('')}${chips.length > 3 ? `<span class="setting-cal-more">+${chips.length - 3}</span>` : ''}</span>
        ${chips.length ? `<span class="setting-cal-dots">${chips.slice(0, 4).map(() => '<i></i>').join('')}</span>` : ''}
      </button>`;
    }
    const ro = this._ro();
    return `
      <div class="setting-toolbar setting-cal-nav">
        <button class="btn-ghost btn-sm" id="cal-prev" aria-label="Previous month">‹</button>
        <h3 class="setting-cal-title">${escHtml(this._date(first, { month: 'long', year: 'numeric' }))}</h3>
        <button class="btn-ghost btn-sm" id="cal-next" aria-label="Next month">›</button>
        ${cal.now ? '<button class="btn-ghost btn-sm" id="cal-goto-today">Today</button>' : ''}
        <span class="setting-toolbar-actions">
          ${ro ? '' : '<button class="btn-secondary btn-sm" id="cal-new-event">+ Event</button>'}
          <button class="btn-ghost btn-sm" id="cal-settings">Calendar settings</button>
        </span>
      </div>
      ${astro ? '' : `<p class="setting-hint">Moon phases and seasonal observances are calculated for the years ${SettingAstro.MIN_YEAR}–${SettingAstro.MAX_YEAR}.</p>`}
      <div class="setting-cal-layout">
        <div>
          <div class="setting-cal-grid" role="grid">
            ${dows.map(w => `<div class="setting-cal-dow">${escHtml(w)}</div>`).join('')}
            ${grid}
          </div>
          <div id="cal-day-panel">${this._dayPanelHTML(this._cal.day)}</div>
        </div>
        <aside class="setting-cal-side">${this._agendaHTML()}</aside>
      </div>`;
  },

  _dayPanelHTML(iso) {
    if (!iso) return '';
    const ro = this._ro(), astro = this._inAstroRange(iso);
    const it = this._dayItems(iso, this._eventsIn(iso, iso), astro ? this._observancesIn(iso, iso) : [], this._sessionsIn(iso, iso));
    const mo = astro ? this._moonFor(iso) : null;
    const now = this._d.calendar.now;
    const rel = now ? SettingAstro.diffDays(now, iso) : null;
    const relText = rel === null ? '' : rel === 0 ? 'today' : rel > 0 ? `in ${rel} day${rel > 1 ? 's' : ''}` : `${-rel} day${rel < -1 ? 's' : ''} ago`;
    return `<div class="setting-cal-panel">
      <div class="setting-cal-panel-head">
        <h4>${escHtml(this._date(iso))}</h4>${relText ? `<span class="setting-kind">${relText}</span>` : ''}
      </div>
      ${mo ? `<p class="setting-cal-moonline">${mo.glyph} ${escHtml(mo.name)}${mo.event ? ` <span class="setting-hint" style="display:inline">(exact at ${escHtml(mo.event.utc)} UT)</span>` : ''}
        · auspice moon: <strong>${escHtml(mo.auspice.moon)}</strong> (${escHtml(mo.auspice.auspice)})</p>` : ''}
      ${it.sessions.map(s => `<div class="setting-cal-item item-session"><span><strong>${this._d.chronicles.length > 1 ? escHtml(s.chronicle_name) + ' · ' : ''}Session ${s.number}</strong>${s.title ? ': ' + escHtml(s.title) : ''}</span>
        <span class="setting-kind">${escHtml(this._shortDate(s.occ_start))}${s.occ_end !== s.occ_start ? ' – ' + escHtml(this._shortDate(s.occ_end)) : ''}${s.status === 'active' ? ' · running' : ''}</span></div>`).join('')}
      ${it.events.map(e => `<button class="setting-cal-item item-${escHtml(e.kind)}" ${e.goal_id ? `data-gid="${e.goal_id}"` : e.thread_id ? `data-quest="${e.thread_id}"` : `data-eid="${e.id}"`}>
        <strong>${escHtml(e.title)}</strong>
        <span class="setting-kind">${escHtml(this._eventKindLabel(e.kind))}${e.repeat !== 'none' ? ' · repeats ' + escHtml(e.repeat) : ''}${e.faction_id && this._faction(e.faction_id) ? ' · ' + escHtml(this._faction(e.faction_id).name) : ''}${e.occ_end !== e.occ_start ? ' · until ' + escHtml(this._shortDate(e.occ_end)) : ''}</span>
        ${e.body ? `<span class="setting-cal-body">${escHtml(e.body)}</span>` : ''}</button>`).join('')}
      ${it.obs.filter(o => !(o.pack === 'moon' && mo)).map(o => `<div class="setting-cal-item item-obs"><strong>${escHtml(o.title)}</strong>
        <span class="setting-kind">${escHtml(SettingAstro.OBSERVANCES[o.pack]?.label || '')}${o.page ? ' · ' + escHtml(o.page) : ''}${o.utc ? ' · ' + escHtml(o.utc) + ' UT' : ''}</span>
        ${o.note ? `<span class="setting-cal-body">${escHtml(o.note)}</span>` : ''}</div>`).join('')}
      ${!it.sessions.length && !it.events.length && !it.obs.length ? '<p class="setting-hint">Nothing on this day.</p>' : ''}
      ${ro ? '' : `<div class="setting-cal-panel-actions">
        <button class="btn-secondary btn-sm" id="cal-day-add">+ Event on this day</button>
        ${iso !== now ? '<button class="btn-ghost btn-sm" id="cal-day-today">Make this today</button>' : ''}
      </div>`}
    </div>`;
  },

  // The next 30 days from today (or from the selected day if the calendar is unset)
  _agendaHTML() {
    const from = this._d.calendar.now || this._cal.day, to = SettingAstro.addDays(from, 30);
    const astro = this._inAstroRange(from);
    const ev = this._eventsIn(from, to), obs = astro ? this._observancesIn(from, to) : [], ses = this._sessionsIn(from, to);
    const rows = [];
    for (let d = from; d <= to; d = SettingAstro.addDays(d, 1)) {
      const it = this._dayItems(d, ev, obs, ses);
      const items = [
        ...it.sessions.filter(s => s.occ_start === d || d === from).map(s => `<span class="chip-session">Session ${s.number}</span>`),
        ...it.events.filter(e => e.occ_start === d || d === from).map(e => `<span class="chip-${escHtml(e.kind)}">${escHtml(e.title)}</span>`),
        ...it.obs.map(o => `<span class="chip-obs">${escHtml(o.title)}</span>`),
      ];
      if (items.length) rows.push(`<button class="setting-agenda-row" data-day="${d}">
        <span class="setting-agenda-date">${escHtml(this._date(d, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
        <span class="setting-agenda-items">${items.join('')}</span></button>`);
    }
    return `<div class="chronicle-info-label">Coming up · next 30 days</div>
      ${rows.join('') || '<p class="setting-hint">Nothing in the next 30 days.</p>'}`;
  },

  _wireCalendar() {
    const go = month => { this._cal.month = month; this._render(); };
    const [y, m] = this._cal.month.split('-').map(Number);
    $('#cal-prev').addEventListener('click', () => go(SettingAstro.toISO(y, m - 1, 1).slice(0, 7)));
    $('#cal-next').addEventListener('click', () => go(SettingAstro.toISO(y, m + 1, 1).slice(0, 7)));
    $('#cal-goto-today')?.addEventListener('click', () => { this._cal.day = this._d.calendar.now; go(this._d.calendar.now.slice(0, 7)); });
    $('#cal-new-event')?.addEventListener('click', () => this._editEvent(null, this._cal.day));
    $('#cal-settings').addEventListener('click', () => this._calendarSettings());
    const pick = d => {
      this._cal.day = d;
      if (d.slice(0, 7) !== this._cal.month) { go(d.slice(0, 7)); return; }
      $$('.setting-cal-day').forEach(b => b.classList.toggle('selected', b.dataset.day === d));
      $('#cal-day-panel').innerHTML = this._dayPanelHTML(d);
      this._wireDayPanel();
    };
    $$('.setting-cal-day, .setting-agenda-row').forEach(b => b.addEventListener('click', () => {
      pick(b.dataset.day);
      if (b.classList.contains('setting-agenda-row') || window.innerWidth < 760) $('#cal-day-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    this._wireDayPanel();
  },
  _wireDayPanel() {
    $('#cal-day-add')?.addEventListener('click', () => this._editEvent(null, this._cal.day));
    $('#cal-day-today')?.addEventListener('click', () => this._setToday(this._cal.day));
    $$('.setting-cal-item[data-eid]').forEach(b => b.addEventListener('click', () => this._editEvent(+b.dataset.eid)));
    $$('.setting-cal-item[data-gid]').forEach(b => b.addEventListener('click', () => this._editGoal(+b.dataset.gid)));
    $$('.setting-cal-item[data-quest]').forEach(b => b.addEventListener('click', () => { this._questOpen = +b.dataset.quest; this._goTab('threads'); }));
  },

  // ── Calendar settings ──────────────────────────────────────────────────────
  _calendarSettings() {
    const cal = this._d.calendar, r = cal.rules, ro = this._ro();
    const offsets = []; for (let h = -12; h <= 14; h += 0.5) offsets.push(h);
    const offLabel = h => `UTC${h === 0 ? '' : (h > 0 ? '+' : '−') + Math.floor(Math.abs(h)) + (Math.abs(h) % 1 ? ':30' : '')}`;
    this._modal('Calendar settings', `
      <label class="setting-block">The setting began on
        <input type="date" class="form-input" id="cal-start" value="${escHtml(cal.start)}"></label>
      <label class="setting-block">The city's time zone
        <select class="form-input" id="cal-offset">${offsets.map(h => `<option value="${h}"${h === r.utc_offset ? ' selected' : ''}>${offLabel(h)}</option>`).join('')}</select>
        <small class="setting-hint">Decides which night a moon phase or solstice falls on. Chicago is UTC−6 (−5 in summer), London UTC+0.</small></label>
      <div class="setting-block">Show on the calendar
        ${Object.entries(SettingAstro.OBSERVANCES).map(([k, p]) => `<label class="setting-check"><input type="checkbox" class="cal-pack" value="${k}"${r.packs.includes(k) ? ' checked' : ''}> ${escHtml(p.label)}</label>`).join('')}
        <small class="setting-hint">Book references are shown on each day. Add your own recurring events (Elysium nights, a Prince's court) as events.</small></div>`,
      ro ? null : async () => {
        const body = { rules: { utc_offset: +$('#cal-offset').value, packs: $$('.cal-pack').filter(c => c.checked).map(c => c.value) } };
        const st = $('#cal-start').value; if (st !== cal.start) body.start = st;
        $('#modal-confirm').disabled = true;
        try { this._d.calendar = await this._api('PUT', `${this._base()}/calendar`, body); App.closeModal(); this._render(); toast('Calendar updated'); }
        catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      }, 'Save', 'btn-primary');
    if (ro) $('#modal-confirm').style.display = 'none';
  },

  // ── Event editor ───────────────────────────────────────────────────────────
  _eventKindLabel(k) { return { event: 'Event', faction: 'Faction business', festival: 'Festival or gathering', deadline: 'Deadline' }[k] || k; },
  _editEvent(id, date) {
    const e = id ? this._d.events.find(x => x.id === id) : null, ro = this._ro();
    const v = e || { title: '', date: date || this._d.calendar.now || this._cal.day, end_date: '', repeat: 'none', kind: 'event', faction_id: null, body: '', public_text: '' };
    this._modal(e ? 'Edit event' : 'New event', `
      <div class="setting-form-grid">
        <label>Title<input class="form-input" id="se-title" maxlength="120" value="${escHtml(v.title)}" placeholder="Elysium at the Lyric Opera"></label>
        <label>Kind<select class="form-input" id="se-kind">${['event', 'faction', 'festival', 'deadline'].map(k => `<option value="${k}"${k === v.kind ? ' selected' : ''}>${this._eventKindLabel(k)}</option>`).join('')}</select></label>
        <label>Date<input type="date" class="form-input" id="se-date" value="${escHtml(v.date)}"></label>
        <label>Until (optional)<input type="date" class="form-input" id="se-end" value="${escHtml(v.end_date)}"></label>
        <label>Repeats<select class="form-input" id="se-repeat">${[['none', 'Does not repeat'], ['monthly', 'Every month'], ['yearly', 'Every year']].map(([k, l]) => `<option value="${k}"${k === v.repeat ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Faction<select class="form-input" id="se-faction"><option value="">— None —</option>
          ${this._d.factions.map(f => `<option value="${f.id}"${f.id === v.faction_id ? ' selected' : ''}>${escHtml(f.name)}</option>`).join('')}</select></label>
      </div>
      <label class="setting-block">Notes <small class="setting-hint">Storyteller only.</small><textarea class="form-input" id="se-body" rows="3">${escHtml(v.body)}</textarea></label>
      <label class="setting-block">Player-facing text <small class="setting-hint">What players see on their calendar once you reveal the event.</small><textarea class="form-input" id="se-public" rows="2">${escHtml(v.public_text)}</textarea></label>
      ${this._revealHTML('event', e?.id)}
      ${e && !ro ? '<div class="setting-modal-extra"><button class="btn-danger btn-sm" id="se-delete">Delete event</button></div>' : ''}`,
      ro ? null : async () => {
        const body = { title: $('#se-title').value, kind: $('#se-kind').value, date: $('#se-date').value, end_date: $('#se-end').value,
          repeat: $('#se-repeat').value, faction_id: $('#se-faction').value || null, body: $('#se-body').value, public_text: $('#se-public').value };
        $('#modal-confirm').disabled = true;
        try {
          if (e) await this._api('PUT', `${this._base()}/events/${e.id}`, body);
          else await this._api('POST', `${this._base()}/events`, body);
          App.closeModal(); await this._reload();
          this._cal.day = body.date; this._cal.month = body.date.slice(0, 7);
          this._render(); toast('Event saved');
        } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      }, e ? 'Save' : 'Add', 'btn-primary');
    if (ro) $('#modal-confirm').style.display = 'none';
    this._wireReveal();
    $('#se-delete')?.addEventListener('click', async () => {
      if (!confirm(`Delete "${e.title}"${e.repeat !== 'none' ? ' and all its repeats' : ''}?`)) return;
      try { await this._api('DELETE', `${this._base()}/events/${e.id}`); App.closeModal(); await this._reload(); this._render(); toast('Event deleted'); }
      catch (err) { toast(err.message, 'error'); }
    });
  },
});
