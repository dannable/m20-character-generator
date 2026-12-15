// A world's own encyclopedia: editing, proposals, approvals, history and
// diffs (WORLDS-PLAN-2026-12-07, phase 4). Works inside the Encyclopedia page
// (Codex); everything shows in its right-hand pane.
//
// Participants read. Editors propose changes and new pages, which wait under
// "Needs approval". Approvers and owners change pages directly, decide on
// proposals, restore old versions, and see the Storytellers-only section and
// hidden pages. Every change is a revision with an author and a message.
const Wiki = {
  ROLE_TEXT: {
    participant: 'a participant: you can read it',
    editor: 'an editor: your changes wait for an approver',
    approver: 'an approver: your changes apply at once',
    owner: 'an owner: your changes apply at once',
  },
  KIND: { edit: 'Edit', create: 'New page', delete: 'Delete', revert: 'Restored', restore: 'Restored', book: 'From the book', 'setting-edit': 'Setting change', 'setting-create': 'New in a setting' },
  roleText(r) { return this.ROLE_TEXT[r] || r; },

  async _call(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Something went wrong.');
    return d;
  },
  url(path) { return `/api/wiki/${Codex.state.world}${path}`; },
  when(at) {
    if (!at) return '';
    const d = new Date(String(at).replace(' ', 'T') + (String(at).endsWith('Z') ? '' : 'Z'));
    return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  },

  // ── Markdown, kept small and safe: escaped first, then a few marks ──
  md(text) {
    const inline = s => s
      .replace(/\[\[([^\]|]{1,120})(?:\|([^\]]{1,120}))?\]\]/g, (m, target, label) =>
        `<button type="button" class="btn-link wiki-link" data-wikilink="${target.trim()}">${(label || target).trim()}</button>`)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/).map(b => b.trim()).filter(Boolean).map(b => {
      const e = escHtml(b);
      const h = e.match(/^(#{1,3})\s+(.+)$/);
      if (h && !e.includes('\n')) return `<h${h[1].length + 3} class="wiki-h">${inline(h[2])}</h${h[1].length + 3}>`;
      const lines = e.split('\n');
      if (lines.every(l => /^\s*[-*]\s+/.test(l))) return `<ul class="wiki-ul">${lines.map(l => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`;
      return `<p>${inline(e).replace(/\n/g, '<br>')}</p>`;
    }).join('');
  },

  // Open [[Title]] or [[type:id]]
  async follow(target) {
    if (/^[a-z]+:[a-z0-9-]+$/.test(target)) return Codex.openEntry(target);
    try {
      const d = await Codex._get(Codex.api(`/search?q=${encodeURIComponent(`"${target}"`)}&limit=10`));
      const hit = d.results.find(r => r.title.toLowerCase() === target.toLowerCase()) || d.results[0];
      if (hit) return Codex.openEntry(hit.id);
    } catch { /* fall through */ }
    toast(`No page called “${target}” yet.`, 'error');
  },

  // ── Diffs: a page flattened into lines, compared line by line ──
  // In-game dates: YYYY, YYYY-MM or YYYY-MM-DD, a leading - before the common era
  MONTHS: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  dateText(v, { short = false } = {}) {
    const m = String(v || '').match(/^(-?)(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
    if (!m) return '';
    const y = m[1] ? `${+m[2]} BCE` : String(+m[2]);
    const mon = m[3] ? this.MONTHS[+m[3] - 1] : '';
    const mm = short && mon ? mon.slice(0, 3) : mon;
    return m[4] ? `${+m[4]} ${mm} ${y}` : mon ? `${mm} ${y}` : y;
  },
  whenText(w) {
    if (!w?.date) return '';
    return w.end ? `${this.dateText(w.date)} – ${this.dateText(w.end)}` : this.dateText(w.date);
  },

  flatten(c) {
    if (!c) return [];
    if (c.setting) {
      const L = [`Name: ${c.title || ''}`, `In: ${c.setting.name || ''} (${{ faction: 'faction', cast: 'NPC', place: 'place' }[c.setting.kind] || ''})`];
      L.push('What players know:'); String(c.summary || '').split('\n').forEach(x => L.push(`  ${x}`));
      return L;
    }
    const L = [`Title: ${c.title || ''}`];
    const block = (label, t) => { if (t) { L.push(`${label}:`); String(t).split('\n').forEach(x => L.push(`  ${x}`)); } };
    block('Summary', c.summary); block('Text', c.body);
    if (c.stats?.length) { L.push('Stats:'); c.stats.forEach(([k, v]) => L.push(`  ${k}: ${v}`)); }
    if (c.levels?.length) { L.push('Levels:'); c.levels.forEach(l => L.push(`  ${l.label}: ${l.text}`)); }
    if (c.tags?.length) L.push(`Tags: ${c.tags.join(', ')}`);
    if (c.when?.date) L.push(`When: ${this.whenText(c.when)}${c.when.sid ? ` (${(Codex._meta?.settings || []).find(s => s.id === c.when.sid)?.name || 'a setting'})` : ''}`);
    block('Storytellers only', c.secret);
    return L;
  },
  diff(a, b) {
    const n = a.length, m = b.length;
    if (n * m > 400000) return [...a.map(t => ['-', t]), ...b.map(t => ['+', t])];
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push(['=', a[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['-', a[i++]]);
      else out.push(['+', b[j++]]);
    }
    while (i < n) out.push(['-', a[i++]]);
    while (j < m) out.push(['+', b[j++]]);
    return out;
  },
  diffHTML(before, after, { context = 2 } = {}) {
    const ops = this.diff(this.flatten(before), this.flatten(after));
    if (!ops.some(o => o[0] !== '=')) return '<p class="form-hint">No differences.</p>';
    const keep = ops.map((o, i) => o[0] !== '=' || ops.slice(Math.max(0, i - context), i + context + 1).some(x => x[0] !== '='));
    let html = '', skipped = 0;
    const flush = () => { if (skipped) { html += `<li class="wiki-diff-gap">… ${skipped} unchanged line${skipped === 1 ? '' : 's'}</li>`; skipped = 0; } };
    ops.forEach((o, i) => {
      if (!keep[i]) { skipped++; return; }
      flush();
      const cls = o[0] === '+' ? 'wiki-add' : o[0] === '-' ? 'wiki-del' : 'wiki-same';
      const mark = o[0] === '+' ? '<span class="wiki-mark" aria-label="added">+</span>' : o[0] === '-' ? '<span class="wiki-mark" aria-label="removed">−</span>' : '<span class="wiki-mark" aria-hidden="true"> </span>';
      html += `<li class="${cls}">${mark}<span>${escHtml(o[1]) || '&nbsp;'}</span></li>`;
    });
    flush();
    return `<ol class="wiki-diff">${html}</ol>`;
  },

  // ── On an entry ──
  bannerHTML(e, { actions = false } = {}) {
    const w = e.wiki, c = w.can;
    const state = w.deleted ? 'Deleted in this world' : !w.changed ? 'As in the books' : w.from_book ? 'Changed in this world' : 'Added in this world';
    const last = w.last ? ` · ${escHtml(this.KIND[w.last.kind] || 'Changed')} by ${escHtml(w.last.by)}, ${this.when(w.last.at)}${w.last.message ? `: “${escHtml(w.last.message)}”` : ''}` : '';
    return `<div class="wiki-banner${w.changed ? ' is-changed' : ''}">
      <p class="wiki-status"><strong>${state}</strong>${w.hidden ? ' · <span class="wiki-hidden-mark">Storytellers only</span>' : ''}${last}</p>
      ${actions ? `<div class="wiki-actions">
        ${!w.deleted && c.propose ? `<button type="button" class="btn-secondary btn-sm" data-wiki="edit">${c.edit ? 'Edit' : 'Propose a change'}</button>` : ''}
        ${w.revisions ? `<button type="button" class="btn-ghost btn-sm" data-wiki="history">History (${w.revisions})</button>` : ''}
        ${!w.deleted && c.propose ? `<button type="button" class="btn-ghost btn-sm wiki-danger" data-wiki="delete">${c.edit ? 'Delete' : 'Propose deleting'}</button>` : ''}
      </div>` : ''}
      ${w.book_changed ? `<div class="wiki-book-changed" role="note"><strong>The book’s entry has changed</strong> since this world’s version was made.
        <details><summary>What changed in the book</summary>${this.diffHTML(w.book_changed.was, w.book_changed.now)}</details>
        ${actions && c.edit ? `<div class="wiki-actions"><button type="button" class="btn-secondary btn-sm" data-wiki="take-book">Take the book’s version</button>
          <button type="button" class="btn-ghost btn-sm" data-wiki="keep">Keep ours</button></div>` : ''}</div>` : ''}
      ${w.proposals.length ? `<div class="wiki-waiting"><strong>${w.proposals.length} change${w.proposals.length === 1 ? '' : 's'} waiting for approval</strong>
        <ul>${w.proposals.map(p => `<li><button type="button" class="btn-link" data-proposal="${p.id}">${escHtml(this.KIND[p.kind] || p.kind)} by ${escHtml(p.by)}${p.mine ? ' (you)' : ''}${p.message ? `: “${escHtml(p.message)}”` : ''}</button></li>`).join('')}</ul></div>` : ''}
    </div>`;
  },

  wireEntry(el, e) {
    $$('[data-wikilink]', el).forEach(b => b.addEventListener('click', () => this.follow(b.dataset.wikilink)));
    $$('[data-proposal]', el).forEach(b => b.addEventListener('click', () => this.proposal(+b.dataset.proposal)));
    $$('[data-wiki]', el).forEach(b => b.addEventListener('click', () => {
      const a = b.dataset.wiki;
      if (a === 'edit') this.edit(e);
      if (a === 'history') this.history(e.id);
      if (a === 'delete') this.remove(e);
      if (a === 'take-book' || a === 'keep') this.book(e, a === 'take-book');
    }));
  },

  async _afterChange(id, msg) {
    toast(msg, 'success');
    await Codex.loadMeta(true);
    Codex._shellKeep();
    if (id) await Codex.openEntry(id); else Codex.closeEntry();
  },

  // ── Editing (or proposing) a page, or making a new one ──
  // Stats the creator and sheet read from a world's page (server/world-rules.js)
  RULE_STATS: {
    merit: [['Cost', '1'], ['Category', 'Social']], flaw: [['Cost', '1'], ['Category', 'Social']],
    background: [['Maximum', '5']], wonder: [['Background cost', '1']], rote: [['Spheres', 'Forces 2']],
  },
  RULE_HINT: {
    merit: 'Cost and Category (Physical, Social, Mental or Supernatural) are what the creator uses for characters in this world.',
    flaw: 'Cost and Category (Physical, Social, Mental or Supernatural) are what the creator uses for characters in this world.',
    background: 'Maximum is the most dots a character in this world can have.',
    wonder: 'Background cost is what the Wonder costs characters in this world, in points. The designer works it out, and fills in these lines.',
    rote: 'Spheres, e.g. “Forces 2, Prime 1”, decide who in this world can cast it.',
  },
  _ruleHint(type) { const h = this.RULE_HINT[type]; return h ? `<p class="form-hint wiki-rule-hint" id="wiki-rule-hint">${escHtml(h)}</p>${type === 'wonder' ? '<button type="button" class="btn-secondary btn-sm" id="wiki-design">Open the Wonder designer</button><div id="wiki-designer" class="gmf-form" hidden></div>' : ''}` : ''; },

  // mode: 'page' (e = entry or null for new) | 'approve' (proposal detail)
  // draft: a new page started from elsewhere (the timeline): { type, title, summary, when, subject }
  edit(e, { proposal = null, draft = null } = {}) {
    const m = Codex._meta, c = m.can;
    const isNew = !e && !proposal;
    const src = proposal ? proposal.content : e ? {
      title: e.title, summary: e.summary, body: e.text, stats: e.stats, levels: e.levels,
      tags: e.tags.filter(t => !/^(type|line):/.test(t)), secret: e.secret || '', when: e.when, subject: e.subject,
    } : { title: '', summary: '', body: '', stats: [], levels: [], tags: [], secret: '', ...(draft || {}) };
    const type0 = e?.type || proposal?.content?.type || draft?.type || 'article';
    const settings = m.settings || [];
    const whenHTML = `<fieldset class="wiki-fieldset wiki-when" id="wiki-when" ${type0 === 'event' || src.when?.date ? '' : 'hidden'}><legend class="form-label">When <span class="form-hint">in the story; puts it on the world’s timeline</span></legend>
      <div class="wiki-two">
        <div class="form-group"><label class="form-label" for="wiki-when-date">Date</label>
          <input id="wiki-when-date" class="form-input" inputmode="numeric" maxlength="11" placeholder="1999-10-31" value="${escHtml(src.when?.date || '')}" aria-describedby="wiki-when-hint"></div>
        <div class="form-group"><label class="form-label" for="wiki-when-end">Until <span class="form-hint">optional</span></label>
          <input id="wiki-when-end" class="form-input" inputmode="numeric" maxlength="11" placeholder="1999-11-02" value="${escHtml(src.when?.end || '')}"></div></div>
      <p class="form-hint" id="wiki-when-hint">A year (1692), a month (1692-03) or a day (1692-03-01). Before the common era, start with a minus: -44-03-15.</p>
      <div class="form-group"><label class="form-label" for="wiki-when-sid">Line</label>
        <select id="wiki-when-sid" class="form-select"><option value="">The world as a whole</option>${settings.map(s => `<option value="${s.id}" ${src.when?.sid === s.id ? 'selected' : ''}>${escHtml(s.name)}</option>`).join('')}</select></div>
    </fieldset>`;
    const verb = proposal ? 'Approve with these changes' : c.edit ? (isNew ? 'Create page' : 'Save') : (isNew ? 'Propose this page' : 'Propose this change');
    const statRow = ([k, v] = ['', '']) => `<div class="wiki-row"><input class="form-input" data-f="stat-k" maxlength="60" value="${escHtml(k)}" aria-label="Label" placeholder="Cost">
      <input class="form-input" data-f="stat-v" maxlength="300" value="${escHtml(v)}" aria-label="Value" placeholder="3"><button type="button" class="btn-ghost btn-sm" data-row-del aria-label="Remove this line">✕</button></div>`;
    const lvlRow = (l = { label: '', text: '' }) => `<div class="wiki-row"><input class="form-input wiki-row-short" data-f="lvl-l" maxlength="40" value="${escHtml(l.label)}" aria-label="Level" placeholder="•••">
      <input class="form-input" data-f="lvl-t" maxlength="1500" value="${escHtml(l.text)}" aria-label="What it means"><button type="button" class="btn-ghost btn-sm" data-row-del aria-label="Remove this level">✕</button></div>`;
    const lines = Object.entries(Codex.LINE_LABEL);
    const el = Codex.pane(`
      <form class="wiki-form" id="wiki-form" novalidate>
        <h3 class="codex-entry-title" tabindex="-1">${proposal ? `Approve “${escHtml(src.title)}” with changes` : isNew ? 'New page' : `${c.edit ? 'Editing' : 'Proposing a change to'} ${escHtml(e.title)}`}</h3>
        ${!c.edit ? '<p class="wiki-note">An approver will look at your change before it appears.</p>' : ''}
        ${isNew ? `<div class="wiki-two">
          <div class="form-group"><label class="form-label" for="wiki-type">Kind of page</label>
            <select id="wiki-type" class="form-select">${m.all_types.map(t => `<option value="${t.id}" ${t.id === type0 ? 'selected' : ''}>${escHtml(t.label)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label" for="wiki-line">Game line <span class="form-hint">optional</span></label>
            <select id="wiki-line" class="form-select"><option value="">None</option>${lines.map(([k, v]) => `<option value="${k}">${escHtml(v)}</option>`).join('')}</select></div></div>` : ''}
        <div class="form-group"><label class="form-label" for="wiki-title">Title</label>
          <input id="wiki-title" class="form-input" maxlength="120" required value="${escHtml(src.title)}"></div>
        <div class="form-group"><label class="form-label" for="wiki-summary">Summary <span class="form-hint">a line or two, shown in search results</span></label>
          <textarea id="wiki-summary" class="form-input" rows="3" maxlength="2000">${escHtml(src.summary || '')}</textarea></div>
        ${whenHTML}
        <div class="form-group"><label class="form-label" for="wiki-body">Text</label>
          <textarea id="wiki-body" class="form-input wiki-body" rows="12" maxlength="40000" aria-describedby="wiki-md-hint">${escHtml(src.body || '')}</textarea>
          <p class="form-hint" id="wiki-md-hint">**bold**, *italic*, lines starting “- ” make a list, “## ” a heading, [[Page title]] links to another page.</p></div>
        <fieldset class="wiki-fieldset"><legend class="form-label">Stats</legend>
          <div id="wiki-hint-box">${this._ruleHint(e?.type || proposal?.content?.type)}</div>
          <div id="wiki-stats">${(src.stats || []).map(statRow).join('')}</div>
          <button type="button" class="btn-ghost btn-sm" id="wiki-add-stat">＋ Add a line</button></fieldset>
        <fieldset class="wiki-fieldset"><legend class="form-label">Levels</legend>
          <div id="wiki-levels">${(src.levels || []).map(lvlRow).join('')}</div>
          <button type="button" class="btn-ghost btn-sm" id="wiki-add-lvl">＋ Add a level</button></fieldset>
        <div class="form-group"><label class="form-label" for="wiki-tags">Tags <span class="form-hint">separated by commas, e.g. sphere:forces, cost:3</span></label>
          <input id="wiki-tags" class="form-input" value="${escHtml((src.tags || []).join(', '))}"></div>
        ${c.secrets ? `<div class="form-group wiki-secret-field"><label class="form-label" for="wiki-secret">Storytellers only <span class="form-hint">approvers and owners see this; players and editors never do</span></label>
          <textarea id="wiki-secret" class="form-input" rows="4" maxlength="20000">${escHtml(src.secret || '')}</textarea></div>
          ${proposal ? '' : `<label class="wiki-check"><input type="checkbox" id="wiki-hidden" ${e?.wiki?.hidden ? 'checked' : ''}> Hide the whole page from participants and editors</label>`}` : ''}
        <div class="form-group"><label class="form-label" for="wiki-msg">${proposal ? 'Note to the author' : 'What changed, and why'} <span class="form-hint">optional</span></label>
          <input id="wiki-msg" class="form-input" maxlength="300" placeholder="${proposal ? 'Tidied the wording' : 'House rule agreed at the table'}"></div>
        <div class="wiki-form-actions">
          <button type="submit" class="btn-primary">${verb}</button>
          <button type="button" class="btn-ghost" id="wiki-cancel">Cancel</button>
        </div>
      </form>`, { back: 'results' });
    if (!el) return;
    const add = (box, html) => { $(box, el).insertAdjacentHTML('beforeend', html); };
    $('#wiki-add-stat', el).addEventListener('click', () => add('#wiki-stats', statRow()));
    // A new merit, flaw, Background, rote or wonder starts with the lines the creator reads
    $('#wiki-type', el)?.addEventListener('change', ev => {
      const t = ev.target.value;
      if (t === 'event') $('#wiki-when', el).hidden = false;
      $('#wiki-hint-box', el).innerHTML = this._ruleHint(t);
      const box = $('#wiki-stats', el);
      const rows = $$('.wiki-row', box);
      if (!rows.every(r => !$('[data-f="stat-v"]', r).value.trim() || r.dataset.preset)) return;
      box.innerHTML = '';
      (this.RULE_STATS[t] || []).forEach(s => { add('#wiki-stats', statRow(s)); box.lastElementChild.dataset.preset = '1'; });
    });
    // The designer reads a Wonder's lines, and writes them back
    el.addEventListener('click', ev => {
      if (!ev.target.closest('#wiki-design')) return;
      const box = $('#wiki-designer', el), btn = $('#wiki-design', el);
      const rows = () => $$('#wiki-stats .wiki-row', el).map(r => [$('[data-f="stat-k"]', r).value, $('[data-f="stat-v"]', r).value]);
      const shut = () => { box.hidden = true; btn.hidden = false; btn.focus(); };
      box.hidden = false; btn.hidden = true;
      WonderDesigner.mount(box, { naming: false, title: 'Design a Wonder', saveLabel: 'Fill in the lines', item: { design: WonderRules.fromStats(rows()) || { type: 'talisman' } },
        onCancel: shut,
        onSave: ({ design, level }) => {
          const own = rows().filter(([k, v]) => v.trim() && !WonderRules.STAT_KEYS.includes(k.trim().toLowerCase()));
          $('#wiki-stats', el).innerHTML = [...(design ? WonderRules.toStats(design) : [['Background cost', String(level)]]), ...own].map(statRow).join('');
          box.innerHTML = ''; shut();
        } });
    });
    $('#wiki-add-lvl', el).addEventListener('click', () => add('#wiki-levels', lvlRow()));
    el.addEventListener('click', ev => { const d = ev.target.closest('[data-row-del]'); if (d) d.closest('.wiki-row').remove(); });
    $('#wiki-cancel', el).addEventListener('click', () => proposal ? this.proposal(proposal.proposal.id) : e ? Codex.openEntry(e.id) : Codex.closeEntry());
    $('#wiki-title', el).focus();
    $('#wiki-form', el).addEventListener('submit', async ev => {
      ev.preventDefault();
      const content = {
        title: $('#wiki-title', el).value, summary: $('#wiki-summary', el).value, body: $('#wiki-body', el).value,
        tags: $('#wiki-tags', el).value.split(',').map(x => x.trim()).filter(Boolean),
        stats: $$('#wiki-stats .wiki-row', el).map(r => [$('[data-f="stat-k"]', r).value, $('[data-f="stat-v"]', r).value]),
        levels: $$('#wiki-levels .wiki-row', el).map(r => ({ label: $('[data-f="lvl-l"]', r).value, text: $('[data-f="lvl-t"]', r).value })),
      };
      if (!content.title.trim()) { toast('A page needs a title.', 'error'); $('#wiki-title', el).focus(); return; }
      const wd = $('#wiki-when-date', el).value.trim();
      const isEvent = ($('#wiki-type', el)?.value || type0) === 'event';
      if (isEvent && !wd) { toast('An event needs a date.', 'error'); $('#wiki-when-date', el).focus(); return; }
      if (wd || src.when) content.when = wd ? { date: wd, end: $('#wiki-when-end', el).value.trim(), sid: +$('#wiki-when-sid', el).value || null } : {};
      if (src.subject) content.subject = src.subject;
      if (c.secrets) content.secret = $('#wiki-secret', el).value;
      const message = $('#wiki-msg', el).value;
      const hidden = c.secrets && $('#wiki-hidden', el) ? $('#wiki-hidden', el).checked : undefined;
      const btn = ev.submitter || $('button[type="submit"]', el); btn.disabled = true;
      try {
        if (proposal) {
          const r = await this._call('POST', this.url(`/proposals/${proposal.proposal.id}/approve`), { content, note: message });
          return this._afterChange(r.page_id, 'Approved with your changes.');
        }
        if (isNew) {
          content.type = $('#wiki-type', el).value; content.line = $('#wiki-line', el).value;
          const r = await this._call('POST', this.url('/pages'), { content, message, hidden });
          return this._afterChange(r.applied ? r.id : null, r.applied ? 'Page created.' : 'Sent for approval.');
        }
        const r = await this._call('PUT', this.url(`/entry/${encodeURIComponent(e.id)}`), { content, message, hidden, base_rev: e.wiki.head_rev });
        return this._afterChange(e.id, r.applied ? 'Saved.' : 'Sent for approval.');
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    });
  },

  remove(e) {
    const c = e.wiki.can;
    App.showModal(c.edit ? `Delete ${e.title}?` : `Propose deleting ${e.title}?`, `
      <p>${c.edit ? `It disappears from this world’s encyclopedia${e.wiki.from_book ? ' (the books keep it)' : ''}. Its history stays, and it can be restored from there.` : 'An approver will decide.'}</p>
      <div class="form-group"><label class="form-label" for="wiki-del-msg">Why? <span class="form-hint">optional</span></label>
        <input id="wiki-del-msg" class="form-input" maxlength="300"></div>`,
      async () => {
        try {
          const r = await this._call('DELETE', this.url(`/entry/${encodeURIComponent(e.id)}`), { message: $('#wiki-del-msg').value });
          App.closeModal();
          this._afterChange(r.applied ? null : e.id, r.applied ? 'Deleted.' : 'Sent for approval.');
        } catch (err) { toast(err.message, 'error'); }
        return false;
      }, c.edit ? 'Delete' : 'Propose deleting', c.edit ? 'btn-danger' : 'btn-primary');
  },

  async book(e, take) {
    try {
      await this._call('POST', this.url(`/entry/${encodeURIComponent(e.id)}/book`), { take });
      this._afterChange(e.id, take ? 'Took the book’s version.' : 'Kept this world’s version.');
    } catch (err) { toast(err.message, 'error'); }
  },

  // ── History ──
  async history(pid) {
    let d;
    try { d = await this._call('GET', this.url(`/entry/${encodeURIComponent(pid)}/history`)); }
    catch (err) { toast(err.message, 'error'); return; }
    const can = Codex._meta.can;
    const el = Codex.pane(`
      <h3 class="codex-entry-title" tabindex="-1">History: ${escHtml(d.title)}</h3>
      <p class="form-hint">${d.from_book ? 'Before the first change here, this page was as in the books.' : 'This page was added in this world.'}</p>
      <ol class="wiki-history">${d.revisions.map(r => `<li class="${r.id === d.head_rev ? 'is-head' : ''}">
        <div><strong>${escHtml(this.KIND[r.kind] || r.kind)}</strong> by ${escHtml(r.by)} · ${this.when(r.at)}${r.id === d.head_rev ? ' · <span class="wiki-current">current</span>' : ''}</div>
        ${r.message ? `<div class="wiki-history-msg">“${escHtml(r.message)}”</div>` : ''}
        <div class="wiki-actions"><button type="button" class="btn-link" data-rev="${r.id}">See what changed</button>
          ${can.edit && r.id !== d.head_rev && r.kind !== 'delete' ? `<button type="button" class="btn-link" data-restore="${r.id}">Restore this version</button>` : ''}</div>
      </li>`).join('')}</ol>
      <button type="button" class="btn-ghost btn-sm" id="wiki-hist-back">← Back to the page</button>`, { back: 'results' });
    $('#wiki-hist-back', el).addEventListener('click', () => Codex.openEntry(pid));
    $$('[data-rev]', el).forEach(b => b.addEventListener('click', () => this.revision(+b.dataset.rev, pid)));
    $$('[data-restore]', el).forEach(b => b.addEventListener('click', async () => {
      try { await this._call('POST', this.url(`/entry/${encodeURIComponent(pid)}/revert`), { rev_id: +b.dataset.restore }); this._afterChange(pid, 'Restored.'); }
      catch (err) { toast(err.message, 'error'); }
    }));
    el.querySelector('.codex-entry-title')?.focus({ preventScroll: true });
  },

  async revision(rid, pid) {
    let d;
    try { d = await this._call('GET', this.url(`/revision/${rid}`)); }
    catch (err) { toast(err.message, 'error'); return; }
    const r = d.revision;
    const el = Codex.pane(`
      <h3 class="codex-entry-title" tabindex="-1">${escHtml(this.KIND[r.kind] || r.kind)} by ${escHtml(r.by)}</h3>
      <p class="form-hint">${this.when(r.at)}${r.message ? ` · “${escHtml(r.message)}”` : ''}${d.before_label ? ` · compared with ${escHtml(d.before_label)}` : ''}</p>
      ${r.kind === 'delete' ? '<p class="wiki-note">The page was deleted.</p>' : this.diffHTML(d.before, d.content)}
      <button type="button" class="btn-ghost btn-sm" id="wiki-rev-back">← Back to the history</button>`);
    $('#wiki-rev-back', el).addEventListener('click', () => this.history(pid));
    el.querySelector('.codex-entry-title')?.focus({ preventScroll: true });
  },

  // ── Needs approval ──
  async queue(status = 'open') {
    let d;
    try { d = await this._call('GET', this.url(`/proposals?status=${status}`)); }
    catch (err) { toast(err.message, 'error'); return; }
    const el = Codex.pane(`
      <h3 class="codex-entry-title" tabindex="-1">${status === 'open' ? 'Needs approval' : 'Decided changes'}</h3>
      <p class="form-hint">${d.can.approve ? 'Changes editors have proposed. Open one to approve, adjust or turn it down.' : 'Changes waiting for an approver.'}</p>
      ${d.proposals.length ? `<ul class="wiki-queue">${d.proposals.map(p => `<li><button type="button" class="wiki-queue-item" data-proposal="${p.id}">
        <span class="wiki-queue-title">${escHtml(p.title)}</span>
        <span class="wiki-queue-meta">${escHtml(this.KIND[p.kind] || p.kind)} by ${escHtml(p.by)} · ${this.when(p.at)}${status !== 'open' ? ` · <strong>${escHtml(p.status)}</strong>` : ''}</span>
        ${p.message ? `<span class="wiki-queue-msg">“${escHtml(p.message)}”</span>` : ''}</button></li>`).join('')}</ul>`
        : `<p class="chronicle-empty-state">${status === 'open' ? 'Nothing is waiting.' : 'No decisions yet.'}</p>`}
      <button type="button" class="btn-link" id="wiki-queue-toggle">${status === 'open' ? 'Show decided changes' : 'Show what is waiting'}</button>`);
    $$('[data-proposal]', el).forEach(b => b.addEventListener('click', () => this.proposal(+b.dataset.proposal)));
    $('#wiki-queue-toggle', el).addEventListener('click', () => this.queue(status === 'open' ? 'all' : 'open'));
    Codex._setPath(null, 'approvals');
    el.querySelector('.codex-entry-title')?.focus({ preventScroll: true });
  },

  async proposal(id) {
    let d;
    try { d = await this._call('GET', this.url(`/proposals/${id}`)); }
    catch (err) { toast(err.message, 'error'); return; }
    const p = d.proposal, open = p.status === 'open';
    const el = Codex.pane(`
      <h3 class="codex-entry-title" tabindex="-1">${escHtml(this.KIND[p.kind] || p.kind)}: ${escHtml(p.title)}</h3>
      <p class="form-hint">Proposed by ${escHtml(p.by)} · ${this.when(p.at)}${p.message ? ` · “${escHtml(p.message)}”` : ''}</p>
      ${!open ? `<p class="wiki-note"><strong>${escHtml(p.status[0].toUpperCase() + p.status.slice(1))}</strong>${p.decided_by ? ` by ${escHtml(p.decided_by)}` : ''}${p.note ? `: “${escHtml(p.note)}”` : ''}</p>` : ''}
      ${open && d.stale ? `<div class="wiki-book-changed" role="note"><strong>The page has changed since this was proposed.</strong> Approving replaces it with the proposal, so check the later change isn’t lost (use “Edit, then approve” to combine them).
        <details><summary>What changed on the page meanwhile</summary>${this.diffHTML(d.was, d.now)}</details></div>` : ''}
      ${d.gone ? '<p class="wiki-note">That entry is no longer in the setting.</p>' : ''}
      <h4 class="wiki-sub">${p.kind === 'delete' ? 'The page to be deleted' : /create$/.test(p.kind) ? (p.kind === 'create' ? 'The new page' : 'The new entry') : 'The proposed change'}</h4>
      ${p.kind === 'delete' ? this.diffHTML(d.content, null) : this.diffHTML(/create$/.test(p.kind) ? null : d.was, d.content)}
      ${open ? `<div class="wiki-decide">
        ${d.can.approve ? `<div class="form-group"><label class="form-label" for="wiki-note">Note to ${escHtml(p.by)} <span class="form-hint">optional</span></label>
          <input id="wiki-note" class="form-input" maxlength="500"></div>
          <div class="wiki-form-actions">
            <button type="button" class="btn-primary" data-act="approve">Approve</button>
            ${p.kind !== 'delete' && !/^setting-/.test(p.kind) ? '<button type="button" class="btn-secondary" data-act="edit">Edit, then approve</button>' : ''}
            <button type="button" class="btn-ghost wiki-danger" data-act="reject">Turn it down</button></div>` : ''}
        ${d.mine ? '<button type="button" class="btn-ghost btn-sm" data-act="withdraw">Withdraw my proposal</button>' : ''}
      </div>` : ''}
      <button type="button" class="btn-link" id="wiki-prop-back">← All changes waiting</button>`, { back: 'results' });
    $('#wiki-prop-back', el).addEventListener('click', () => this.queue());
    $$('[data-act]', el).forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.act, note = $('#wiki-note', el)?.value || '';
      if (a === 'edit') return this.edit(null, { proposal: d });
      try {
        if (a === 'approve') {
          const r = await this._call('POST', this.url(`/proposals/${id}/approve`), { note });
          if (!r.setting_id) return this._afterChange(r.page_id, 'Approved.');
          toast('Approved. The setting has it now.', 'success');
        }
        if (a === 'reject') { await this._call('POST', this.url(`/proposals/${id}/reject`), { note }); toast('Turned down.', 'success'); }
        if (a === 'withdraw') { await this._call('POST', this.url(`/proposals/${id}/withdraw`)); toast('Withdrawn.', 'success'); }
        await Codex.loadMeta(true); Codex._shellKeep(); this.queue();
      } catch (err) { toast(err.message, 'error'); }
    }));
    el.querySelector('.codex-entry-title')?.focus({ preventScroll: true });
  },
};
