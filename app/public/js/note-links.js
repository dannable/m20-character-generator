// Links in story text (CABALS-PLAN-2026-12-11, phase 3). In a story's,
// chapter's or scene's text, [[@kind:id|Name]] links to a node of the
// chronicle's map (a faction, NPC, place, thread, player character or cabal)
// and [[entry-id|Title]] or [[Title]] to an encyclopedia page. Typing [[ in
// those fields offers both. Shown text turns the links into buttons; players
// see map links as plain names (the map is the Storyteller's).
// Depends on globals from app.js ($, $$, escHtml, toast, App), SettingUI, Codex.
const NoteLinks = {
  RE: /\[\[([^\]|\n]{1,120})(?:\|([^\]\n]{1,120}))?\]\]/g,
  KIND: { faction: 'Faction', cast: 'NPC', place: 'Place', thread: 'Thread', pc: 'Player character', cabal: 'Cabal' },
  _cache: new Map(),

  // ── Showing text ──
  // Escaped text with its links as buttons. opts: { player, world }
  html(text, cid, { player = false, world = null } = {}) {
    return escHtml(String(text || '')).replace(this.RE, (m, t, l) => {
      t = t.trim(); const label = (l || t).trim();
      if (player && t.startsWith('@')) return `<strong class="note-ref">${label}</strong>`;
      return `<button type="button" class="btn-link note-link${t.startsWith('@') ? ' is-map' : ''}" data-note-link="${t}" data-cid="${cid || ''}" data-world="${world || ''}">${label}</button>`;
    });
  },
  plain(text) { return String(text || '').replace(this.RE, (m, t, l) => (l || t).trim()); },

  // ── Following a link ──
  async targets(cid, force = false) {
    const c = this._cache.get(cid);
    if (c && !force && Date.now() - c.at < 30000) return c.d;
    const r = await fetch(`/api/chronicles/${cid}/link-targets`);
    if (!r.ok) throw new Error('No targets');
    const d = await r.json();
    this._cache.set(cid, { at: Date.now(), d });
    return d;
  },
  async follow(target, cid, world) {
    let t = null;
    try { t = cid ? await this.targets(cid) : null; } catch { /* players: the encyclopedia only */ }
    world = world || t?.world_id || null;
    // The map: by key, or (typed by hand) by name
    let node = target.startsWith('@') ? t?.targets.find(x => x.key === target.slice(1)) : t?.targets.find(x => x.name.toLowerCase() === target.toLowerCase());
    if (target.startsWith('@') && !node) { toast(t ? 'That is no longer in this chronicle’s settings.' : 'Only Storytellers open the map.', 'error'); return; }
    if (node) return SettingUI.openChronicleMap(cid, { setting: node.setting_id, select: node.key });
    // The encyclopedia: by id, or by title
    let id = /^[a-z]+:[a-z0-9-]+$/.test(target) ? target : null;
    if (!id) {
      try {
        const r = await fetch(`${world ? `/api/wiki/${world}` : '/api/codex'}/search?q=${encodeURIComponent(`"${target}"`)}&limit=10`);
        const d = await r.json();
        id = (d.results || []).find(x => x.title.toLowerCase() === target.toLowerCase())?.id || null;
      } catch { /* not found */ }
    }
    if (!id) { toast(`Nothing called “${target}” in the encyclopedia or this chronicle’s map.`, 'error'); return; }
    App.showEncyclopedia({ entry: id, world: world || 0 });
  },

  // ── Typing [[ ──
  // Every story-text box in root gets the suggestions
  attachAll(root, cid) {
    for (const ta of $$('textarea[data-note-links]', root)) this.attach(ta, cid);
  },
  attach(ta, cid) {
    if (!ta || ta._noteAc) return;
    ta._noteAc = true;
    const id = `note-ac-${Math.random().toString(36).slice(2, 8)}`;
    const box = Object.assign(document.createElement('div'), { id, className: 'note-ac', hidden: true });
    box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', 'Link to');
    ta.parentElement.classList.add('note-ac-host');
    ta.insertAdjacentElement('afterend', box);
    ta.setAttribute('role', 'combobox'); ta.setAttribute('aria-autocomplete', 'list'); ta.setAttribute('aria-controls', id); ta.setAttribute('aria-expanded', 'false');
    let items = [], active = 0, start = -1, seq = 0, timer = null;
    const close = () => { box.hidden = true; items = []; ta.setAttribute('aria-expanded', 'false'); ta.removeAttribute('aria-activedescendant'); };
    const draw = () => {
      if (!items.length) { box.innerHTML = '<div class="note-ac-none">No matches. Keep typing, or close with Esc.</div>'; }
      else {
        let head = '';
        box.innerHTML = items.map((it, i) => {
          const h = it.group !== head ? `<div class="note-ac-group" role="presentation">${escHtml(it.group)}</div>` : '';
          head = it.group;
          return `${h}<div class="note-ac-item${i === active ? ' is-active' : ''}" role="option" id="${id}-${i}" aria-selected="${i === active}" data-i="${i}">
            <span class="note-ac-name">${escHtml(it.label)}</span> <span class="note-ac-sub">${escHtml(it.sub)}</span></div>`;
        }).join('');
      }
      const opening = box.hidden;
      box.hidden = false; ta.setAttribute('aria-expanded', 'true');
      if (opening) box.scrollIntoView({ block: 'nearest' });   // in a scrolling dialog (phones) the list stays in view
      if (items.length) { ta.setAttribute('aria-activedescendant', `${id}-${active}`); $(`#${id}-${active}`)?.scrollIntoView({ block: 'nearest' }); }
      else ta.removeAttribute('aria-activedescendant');
    };
    const rank = (name, q) => {
      const n = name.toLowerCase();
      if (!q) return 1;
      if (n.startsWith(q)) return 0;
      if (n.split(/[\s'’-]+/).some(w => w.startsWith(q))) return 1;
      return n.includes(q) ? 2 : -1;
    };
    const update = async () => {
      const pos = ta.selectionStart, m = ta.value.slice(0, pos).match(/\[\[([^[\]|\n]{0,60})$/);
      if (!m || ta.selectionEnd !== pos) return close();
      start = pos - m[1].length - 2;
      const q = m[1].trim().toLowerCase(), my = ++seq;
      let t = null;
      try { t = await this.targets(cid); } catch { /* none */ }
      const several = new Set((t?.targets || []).map(x => x.setting_id)).size > 1;
      const map = (t?.targets || []).map(x => ({ x, r: rank(x.name, q) })).filter(o => o.r >= 0)
        .sort((a, b) => a.r - b.r || a.x.name.localeCompare(b.x.name)).slice(0, 8)
        .map(({ x }) => ({ target: '@' + x.key, label: x.name, group: 'On the map', sub: `${this.KIND[x.kind] || x.kind}${several && x.setting ? ` · ${x.setting}` : ''}` }));
      let wiki = [];
      if (q.length >= 2) {
        try {
          const r = await fetch(`${t?.world_id ? `/api/wiki/${t.world_id}` : '/api/codex'}/search?q=${encodeURIComponent(q)}&limit=6`);
          const d = await r.json();
          wiki = (d.results || []).map(e => ({ target: e.id, label: e.title, group: 'Encyclopedia', sub: (e.type_label || e.type || '').replace(/^./, ch => ch.toUpperCase()) }));
        } catch { /* map only */ }
      }
      if (my !== seq) return;
      items = [...map, ...wiki]; active = 0; draw();
    };
    const pick = i => {
      const it = items[i]; if (!it) return;
      const pos = ta.selectionStart, label = it.label.replace(/[[\]|\n]/g, ' ').trim();
      const ins = `[[${it.target}|${label}]]`;
      ta.value = ta.value.slice(0, start) + ins + ta.value.slice(pos);
      const at = start + ins.length;
      ta.setSelectionRange(at, at); close(); ta.focus();
    };
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 120); });
    ta.addEventListener('click', () => { if (!box.hidden) update(); });
    ta.addEventListener('keydown', e => {
      if (box.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; draw(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(active); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) close(); }, 150));
    box.addEventListener('mousedown', e => e.preventDefault());   // keep the focus in the text
    box.addEventListener('click', e => { const o = e.target.closest('[data-i]'); if (o) pick(+o.dataset.i); });
  },
};
// Captured, so a link inside a clickable card doesn't also open the card
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-note-link]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  NoteLinks.follow(b.dataset.noteLink, +b.dataset.cid || null, +b.dataset.world || null);
}, true);
