// The Web, step 6c (WEB-PLAN-2026-12-04.md): quests on threads.
// A thread can carry a checklist of steps and an in-game deadline, and anyone
// on the Web can pursue it (a "pursues" link). The Quests view in the Web's
// list bar edits them; a thread's panel on the map sums one up; deadlines show
// on the calendar. Players see a revealed thread's shown steps, and its
// deadline once the Storyteller shows it.
// Depends on globals from app.js ($, $$, escHtml, toast) and on SettingUI,
// SettingPlayer and WebModel.

const Quests = {
  // A thread is a quest if it says so, or has steps or a deadline
  isQuest(t) { return t.kind === 'quest' || (t.steps || []).length > 0 || !!t.deadline; },
  progress(t) { const s = t.steps || []; return s.length ? `${s.filter(x => x.done).length} of ${s.length} step${s.length === 1 ? '' : 's'}` : ''; },
  stepsHTML(steps) {
    return `<ul class="quest-steps quest-steps-ro">${steps.map(s => `<li class="${s.done ? 'is-done' : ''}"><span class="quest-box" aria-hidden="true">${s.done ? '✓' : ''}</span>
      <span>${escHtml(s.text)}</span><span class="sr-only">${s.done ? 'done' : 'not yet'}</span></li>`).join('')}</ul>`;
  },
};

// ── The Storyteller ──────────────────────────────────────────────────────────
Object.assign(SettingUI, {
  _thread(id) { return (this._d.threads || []).find(t => t.id === +id) || null; },
  _pursuers(t) {
    const g = this._webAll || WebModel.build(this._d), key = WebModel.key('thread', t.id);
    return (this._d.links || []).filter(l => l.type === 'pursues' && WebModel.key(l.b.kind, l.b.id) === key)
      .map(l => ({ link: l, n: g.byKey.get(WebModel.key(l.a.kind, l.a.id)) })).filter(x => x.n);
  },
  _deadlineText(t) {
    if (!t.deadline) return '';
    const now = this._d.calendar?.now, d = this._date(t.deadline, { day: 'numeric', month: 'short', year: 'numeric' });
    if (!now || t.status === 'resolved') return `Due ${d}`;
    const days = SettingAstro.diffDays(now, t.deadline);
    return days < 0 ? `Overdue: ${d}` : days === 0 ? `Due today` : `Due ${d} (${days} day${days === 1 ? '' : 's'})`;
  },

  _questsHTML() {
    const ts = this._d.threads || [];
    const open = ts.filter(t => t.status !== 'resolved');
    const quests = open.filter(t => Quests.isQuest(t)).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999') || a.name.localeCompare(b.name));
    const others = open.filter(t => !Quests.isQuest(t)), done = ts.filter(t => t.status === 'resolved');
    const qid = this._questOpen;
    return `<div class="setting-toolbar quest-toolbar">
        <p class="setting-hint">Quests are threads with steps or a deadline. Tick steps off as the story moves; players see the steps you show them once the quest is revealed.</p>
        <button class="btn-primary btn-sm" id="quest-new">＋ New quest</button>
      </div>
      ${quests.length ? `<div class="quest-list">${quests.map(t => this._questCardHTML(t, qid === t.id)).join('')}</div>`
        : '<div class="chronicle-empty-state setting-empty"><p><strong>No quests yet.</strong></p><p>Start one here, or give any thread steps or a deadline.</p></div>'}
      ${others.length ? `<details class="quest-more"><summary>Other open threads <span class="setting-count">${others.length}</span></summary>
        <ul class="quest-mini">${others.map(t => `<li><button class="web-tie-name" data-quest-open="${t.id}">${escHtml(t.name)}</button> <span class="web-tie-phrase">${escHtml(WebModel.THREAD_KINDS[t.kind] || 'Thread')}</span>
          <button class="btn-ghost btn-sm" data-quest-make="${t.id}">Make it a quest</button></li>`).join('')}</ul></details>` : ''}
      ${done.length ? `<details class="quest-more"><summary>Resolved <span class="setting-count">${done.length}</span></summary>
        <ul class="quest-mini">${done.map(t => `<li><button class="web-tie-name" data-web-node="thread:${t.id}">${escHtml(t.name)}</button> <span class="web-tie-phrase">${escHtml(Quests.progress(t))}</span>
          <button class="btn-ghost btn-sm" data-quest-reopen="${t.id}">Reopen</button></li>`).join('')}</ul></details>` : ''}`;
  },
  _questCardHTML(t, open) {
    const steps = t.steps || [], pursuers = this._pursuers(t), dl = this._deadlineText(t);
    const g = this._webAll || WebModel.build(this._d);
    const taken = new Set(pursuers.map(p => p.n.key));
    const can = g.nodes.filter(n => ['pc', 'faction', 'cast'].includes(n.kind) && !n.gone && !taken.has(n.key));
    const group = (k, l) => { const ns = can.filter(n => n.kind === k); return ns.length ? `<optgroup label="${l}">${ns.map(n => `<option value="${escHtml(n.key)}">${escHtml(n.name)}</option>`).join('')}</optgroup>` : ''; };
    return `<article class="quest-card${dl.startsWith('Overdue') ? ' is-overdue' : ''}" data-tid="${t.id}" id="quest-${t.id}">
      <header>
        <div class="quest-title"><h3>${escHtml(t.name)}</h3>
          <div class="quest-meta">${Quests.progress(t) ? `<span>${escHtml(Quests.progress(t))}</span>` : ''}${dl ? `<span class="quest-due">${escHtml(dl)}</span>` : ''}
            ${this._revealBadge('thread', t.id) || '<span class="setting-badge">Hidden from players</span>'}</div></div>
        <div class="quest-acts">
          <select class="form-input quest-status" data-qstatus aria-label="Status">${Object.entries(WebModel.THREAD_STATUS).map(([k, l]) => `<option value="${k}"${t.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <button class="btn-ghost btn-sm" data-web-node="thread:${t.id}">On the Web</button>
        </div>
      </header>
      ${steps.length ? `<div class="quest-bar" aria-hidden="true"><span style="width:${Math.round(steps.filter(s => s.done).length / steps.length * 100)}%"></span></div>` : ''}
      ${t.public_text || t.description ? `<p class="quest-desc">${escHtml(this._webShort(t.description || t.public_text, 300))}</p>` : ''}
      <div class="quest-pursuers"><span class="web-filter-h">Pursued by</span>
        ${pursuers.map(p => `<span class="chip chip--tag">${escHtml(p.n.name)}<button class="web-tag-x" data-unpursue="${p.link.id}" aria-label="${escHtml(p.n.name)} is no longer pursuing it">×</button></span>`).join('') || '<span class="setting-hint">no one yet</span>'}
        ${can.length ? `<select class="form-input quest-add-pursuer" data-pursue aria-label="Add who is pursuing it"><option value="">＋ Add…</option>${group('pc', 'Player characters')}${group('faction', 'Factions')}${group('cast', 'NPCs')}</select>` : ''}
      </div>
      <details class="quest-edit"${open ? ' open' : ''}><summary>Steps and deadline</summary>
        <ol class="quest-steps">${steps.map((s, i) => `<li class="${s.done ? 'is-done' : ''}">
          <label class="quest-check"><input type="checkbox" data-step-done="${i}"${s.done ? ' checked' : ''}><span class="sr-only">Done</span></label>
          <input class="form-input quest-step-text" data-step-text="${i}" value="${escHtml(s.text)}" maxlength="200" aria-label="Step ${i + 1}">
          <label class="quest-shown" title="Players see this step once the quest is revealed"><input type="checkbox" data-step-shown="${i}"${s.shown ? ' checked' : ''}> Players see it</label>
          <button class="btn-ghost btn-sm" data-step-del="${i}" aria-label="Delete step ${i + 1}">✕</button></li>`).join('')}</ol>
        <div class="quest-add-step"><input class="form-input" data-step-new placeholder="Add a step, then Enter" maxlength="200" aria-label="New step"><button class="btn-secondary btn-sm" data-step-add>Add</button></div>
        <div class="quest-deadline"><label>In-game deadline <input type="date" class="form-input" data-deadline value="${escHtml(t.deadline || '')}"></label>
          <label class="setting-check"><input type="checkbox" data-deadline-shown${t.deadline_shown ? ' checked' : ''}> Players see the deadline</label></div>
      </details>
    </article>`;
  },
  async _questSave(t, body, msg = '') {
    try {
      const r = await this._api('PUT', `${this._base()}/threads/${t.id}`, body);
      Object.assign(t, r); this._questOpen = t.id;
      if (msg) toast(msg);
      await this._reload(); this._render();
    } catch (err) { toast(err.message, 'error'); }
  },
  _wireQuests() {
    $('#quest-new')?.addEventListener('click', async () => {
      const name = prompt('Name the quest'); if (!name || !name.trim()) return;
      try { const t = await this._api('POST', `${this._base()}/threads`, { name: name.trim(), kind: 'quest' }); this._questOpen = t.id; await this._reload(); this._render(); $(`#quest-${t.id} [data-step-new]`)?.focus(); }
      catch (err) { toast(err.message, 'error'); }
    });
    $$('[data-web-node]').forEach(b => b.addEventListener('click', () => this._goWebNode(b.dataset.webNode)));
    $$('[data-quest-make]').forEach(b => b.addEventListener('click', () => { const t = this._thread(b.dataset.questMake); if (t) this._questSave(t, { kind: 'quest' }, `${t.name} is a quest now`); }));
    $$('[data-quest-open]').forEach(b => b.addEventListener('click', () => this._goWebNode('thread:' + b.dataset.questOpen)));
    $$('[data-quest-reopen]').forEach(b => b.addEventListener('click', () => { const t = this._thread(b.dataset.questReopen); if (t) this._questSave(t, { status: 'open' }); }));
    for (const card of $$('.quest-card')) {
      const t = this._thread(card.dataset.tid); if (!t) continue;
      const steps = () => (t.steps || []).map(s => ({ ...s }));
      const q = s => card.querySelector(s), qa = s => [...card.querySelectorAll(s)];
      q('[data-qstatus]').addEventListener('change', e => this._questSave(t, { status: e.target.value }));
      q('[data-pursue]')?.addEventListener('change', async e => {
        const key = e.target.value; if (!key) return;
        const i = key.indexOf(':');
        try { await this._api('POST', `${this._base()}/links`, { a: { kind: key.slice(0, i), id: +key.slice(i + 1) }, b: { kind: 'thread', id: t.id }, type: 'pursues' }); await this._reload(); this._render(); }
        catch (err) { toast(err.message, 'error'); }
      });
      qa('[data-unpursue]').forEach(b => b.addEventListener('click', async () => {
        try { await this._api('DELETE', `${this._base()}/links/${b.dataset.unpursue}`); await this._reload(); this._render(); } catch (err) { toast(err.message, 'error'); }
      }));
      qa('[data-step-done]').forEach(b => b.addEventListener('change', () => { const s = steps(); s[+b.dataset.stepDone].done = b.checked; this._questSave(t, { steps: s }); }));
      qa('[data-step-shown]').forEach(b => b.addEventListener('change', () => { const s = steps(); s[+b.dataset.stepShown].shown = b.checked; this._questSave(t, { steps: s }); }));
      qa('[data-step-text]').forEach(b => b.addEventListener('change', () => { const s = steps(); s[+b.dataset.stepText].text = b.value; this._questSave(t, { steps: s }); }));
      qa('[data-step-del]').forEach(b => b.addEventListener('click', () => { const s = steps(); s.splice(+b.dataset.stepDel, 1); this._questSave(t, { steps: s }); }));
      const add = () => { const v = q('[data-step-new]').value.trim(); if (!v) return; this._questSave(t, { steps: [...steps(), { text: v, done: false, shown: false }] }).then(() => $(`#quest-${t.id} [data-step-new]`)?.focus()); };
      q('[data-step-add]').addEventListener('click', add);
      q('[data-step-new]').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      q('[data-deadline]').addEventListener('change', e => this._questSave(t, { deadline: e.target.value }));
      q('[data-deadline-shown]').addEventListener('change', e => this._questSave(t, { deadline_shown: e.target.checked }));
      q('.quest-edit').addEventListener('toggle', e => { if (e.target.open) this._questOpen = t.id; else if (this._questOpen === t.id) this._questOpen = null; });
    }
  },

  // A thread's panel on the map: the quest at a glance
  _questSummaryHTML(n) {
    if (n.kind !== 'thread') return '';
    const t = this._thread(n.id); if (!t || !Quests.isQuest(t)) return '';
    const dl = this._deadlineText(t), steps = t.steps || [];
    return `<div class="quest-summary"><h4>Quest</h4>
      <p class="quest-meta">${Quests.progress(t) ? `<span>${escHtml(Quests.progress(t))}</span>` : ''}${dl ? `<span class="quest-due">${escHtml(dl)}</span>` : ''}</p>
      ${steps.length ? Quests.stepsHTML(steps.slice(0, 6)) : ''}
      <button class="btn-ghost btn-sm" data-quests-open="${t.id}">Edit in Quests</button></div>`;
  },
  _wireQuestSummary(root) {
    $$('[data-quests-open]', root).forEach(b => b.addEventListener('click', () => {
      this._questOpen = +b.dataset.questsOpen; this._goTab('threads');
      setTimeout(() => $(`#quest-${b.dataset.questsOpen}`)?.scrollIntoView({ block: 'start' }), 30);
    }));
  },
  // The player's map: a revealed quest's shown steps and deadline
  _questViewHTML(n) {
    if (n.kind !== 'thread') return '';
    const t = (this._d.threads || []).find(x => x.id === n.id); if (!t || !((t.steps || []).length || t.deadline)) return '';
    return `<div class="quest-summary"><h4>Quest</h4>
      ${t.deadline ? `<p class="quest-meta"><span class="quest-due">Due ${escHtml(this._date(t.deadline, { day: 'numeric', month: 'short', year: 'numeric' }))}</span></p>` : ''}
      ${(t.steps || []).length ? Quests.stepsHTML(t.steps) : ''}</div>`;
  },
});

// ── The player: quests on The City tab ───────────────────────────────────────
Object.assign(SettingPlayer, {
  _questsHTML() {
    const w = this._d.web || {}, ts = (w.threads || []).filter(t => t.status !== 'resolved' && ((t.steps || []).length || t.deadline || t.kind === 'quest'));
    if (!ts.length) return '';
    const me = this._d.character.id;
    const mine = t => (w.links || []).some(l => l.type === 'pursues' && l.a.kind === 'pc' && l.a.id === me && l.b.kind === 'thread' && l.b.id === t.id);
    return `<section class="sp-section sp-quests"><h3>Quests</h3>
      <div class="quest-list">${ts.map(t => `<article class="quest-card quest-card-ro">
        <header><div class="quest-title"><h3>${escHtml(t.name)}</h3>
          <div class="quest-meta">${mine(t) ? '<span class="badge badge--sm badge--success">You are on it</span>' : ''}${Quests.progress(t) ? `<span>${escHtml(Quests.progress(t))}</span>` : ''}${t.deadline ? `<span class="quest-due">Due ${escHtml(this._date(t.deadline, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>` : ''}</div></div></header>
        ${t.public_text ? `<p class="quest-desc">${escHtml(t.public_text)}</p>` : ''}
        ${(t.steps || []).length ? Quests.stepsHTML(t.steps) : ''}
      </article>`).join('')}</div></section>`;
  },
});
