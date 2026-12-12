// The Web's right-click menu and Clear… (2026-12-12). Right-click (or the
// context-menu key, or Shift+F10 on a focused node) opens a menu for what is
// under the pointer: a node, a tie, or the empty map. Clear… empties whole
// parts of the Web at once (POST …/clear).
// Depends on globals from app.js ($, $$, escHtml, toast, App) and on
// SettingUI, WebModel and the Web's own methods (setting-web-ui.js).
Object.assign(SettingUI, {
  // ── The menu ──────────────────────────────────────────────────────────────
  // What to offer: [label, action] pairs, with 'sep' between groups
  // "faction", "place", but "NPC" stays capitals
  _webKindWord(k) { const w = WebModel.KINDS[k] || k; return w === w.toUpperCase() ? w : w.toLowerCase(); },
  _webCtxItems(hit, at) {
    const W = this._web, ro = !!this._webRO, items = [];
    const node = hit?.closest?.('[data-node]'), edge = hit?.closest?.('[data-edge]');
    if (node?.dataset.ghost) return [['Go to it', () => this._webGoTo(node.dataset.ghost)]];
    if (node) {
      const key = node.dataset.node, n = this._webAll.byKey.get(key); if (!n) return [];
      items.push(['Show details', () => this._webSelect({ type: 'node', key })]);
      if (this._webInsideOf(key)) items.push(['Open its inner map', () => this._webGo(key)]);
      if (ro) return items;
      items.push([n.kind === 'pc' ? 'Open sheet' : 'Edit details…', () => this._webEditFull(key)]);
      items.push(['Link to…', () => this._webOpenLink(null, { a: key })]);
      const p = W.pos.get(key);
      if (p) items.push([p.pinned ? 'Unpin' : 'Pin here', () => { p.pinned = !p.pinned; this._webSaveLayout([key]); this._webPanel(); }]);
      if (this._webEntityUrl(n)) items.push('sep', [`Delete ${this._webKindWord(n.kind)}…`, () => this._webDeleteNode(n), 'danger']);
      return items;
    }
    if (edge) {
      const key = edge.dataset.edge;
      items.push(['Show details', () => this._webSelect({ type: 'edge', key })]);
      if (!ro) items.push('sep', ['Delete…', () => {
        this._webSelect({ type: 'edge', key });
        const b = $('#wl-delete, #web-standing-del, #web-struct-del'); if (b) b.click(); else toast('This tie is made by the records it joins: edit them to change it.');
      }, 'danger']);
      return items;
    }
    if (!ro) {
      for (const k of ['faction', 'cast', 'place', 'thread']) items.push([`Add ${this._webKindWord(k)} here`, () => this._webOpenAdd(k, at)]);
      items.push(['Random NPC here', () => this._webOpenAdd('cast', at, true)], 'sep');
      items.push(['Tidy', () => $('#web-tidy')?.click()]);
    }
    items.push(['Fit to screen', () => this._webFit(0.25)]);
    if (!ro && !this._chron) items.push('sep', ['Clear…', () => this._webClearDialog(), 'danger']);
    return items;
  },
  // Open the menu at a screen point (x, y)
  _webContextMenu(x, y, hit, at) {
    this._webCtxClose();
    const items = this._webCtxItems(hit, at); if (!items.length) return;
    const back = document.activeElement;
    const el = document.createElement('div');
    el.className = 'web-ctx'; el.id = 'web-ctx'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', 'Map actions');
    el.innerHTML = items.map((it, i) => it === 'sep' ? '<span class="web-menu-sep" role="separator"></span>'
      : `<button role="menuitem" class="btn-ghost btn-sm${it[2] === 'danger' ? ' web-ctx-danger' : ''}" data-ctx="${i}" tabindex="-1">${escHtml(it[0])}</button>`).join('');
    document.body.appendChild(el);
    // Keep it on the screen
    const r = el.getBoundingClientRect();
    el.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
    el.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
    const btns = $$('[data-ctx]', el);
    const close = (refocus = true) => { this._webCtxClose(); if (refocus) back?.focus?.(); };
    btns.forEach(b => b.addEventListener('click', () => { const it = items[+b.dataset.ctx]; close(false); it[1](); }));
    el.addEventListener('keydown', e => {
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); btns[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); btns[btns.length - 1].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); }
    });
    btns[0]?.focus();
    // Any click elsewhere, a scroll or a resize closes it
    setTimeout(() => {
      this._webCtxOut = e => { if (!e.target.closest('#web-ctx')) close(false); };
      document.addEventListener('pointerdown', this._webCtxOut, true);
      addEventListener('resize', this._webCtxOut);
      addEventListener('scroll', this._webCtxOut, true);
    });
  },
  _webCtxClose() {
    $('#web-ctx')?.remove();
    if (this._webCtxOut) {
      document.removeEventListener('pointerdown', this._webCtxOut, true);
      removeEventListener('resize', this._webCtxOut); removeEventListener('scroll', this._webCtxOut, true);
      this._webCtxOut = null;
    }
  },
  // Called from _webWireCanvas
  _webWireContext(svg, pt, world) {
    svg.addEventListener('contextmenu', e => {
      e.preventDefault();
      const under = document.elementFromPoint(e.clientX, e.clientY), hit = under && svg.contains(under) ? under : e.target;
      this._webContextMenu(e.clientX, e.clientY, hit, world(pt(e)));
    });
    svg.addEventListener('keydown', e => {
      if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
      e.preventDefault();
      const t = e.target.closest?.('[data-node], [data-edge]'), r = (t || svg).getBoundingClientRect();
      const x = t ? r.left + r.width / 2 : r.left + r.width / 2, y = t ? r.top + r.height / 2 : r.top + r.height / 2;
      this._webContextMenu(x, y, t || svg, world({ x: x - svg.getBoundingClientRect().left, y: y - svg.getBoundingClientRect().top }));
    });
  },

  // ── Clear… ────────────────────────────────────────────────────────────────
  _webClearDialog() {
    const d = this._d, n = (a) => (a || []).length, pl = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;
    const opts = [
      ['factions', 'Factions', `${pl(n(d.factions), 'faction')}, with ${pl(n(d.goals), 'goal')} and their standings. Their NPCs and places stay, unattached.`],
      ['cast', 'NPCs', pl(n(d.cast), 'NPC') + '. Linked character sheets are kept.'],
      ['places', 'Places', pl(n(d.places), 'place') + '.'],
      ['threads', 'Threads and quests', pl(n(d.threads), 'thread') + '.'],
      ['relations', 'Relationships', `${pl(n(d.relations), 'standing')} between factions and ${pl(n(d.links), 'tie')} on the map. The factions, NPCs and places stay.`],
    ];
    this._modal('Clear the Web', `<div class="setting-link-form web-clear">
        <p class="setting-hint">Empty whole parts of the Web at once. The calendar, turns, journal and tables are not touched.</p>
        <label class="setting-check web-clear-all"><input type="checkbox" id="wc-all"> <strong>Everything on the Web</strong></label>
        <div class="web-clear-opts">${opts.map(([k, label, hint]) => `<label class="setting-check"><input type="checkbox" data-clear="${k}">
          <span><strong>${escHtml(label)}</strong><small class="setting-hint">${escHtml(hint)}</small></span></label>`).join('')}</div>
        <p class="web-delete-warn"><strong>This cannot be undone.</strong> <button class="btn-ghost btn-sm" id="wc-export" type="button">Export a copy first…</button></p>
      </div>`, async () => {
      const what = $$('[data-clear]:checked').map(x => x.dataset.clear);
      if (!what.length) { toast('Tick what to clear.', 'error'); return false; }
      $('#modal-confirm').disabled = true;
      try {
        const r = await this._api('POST', `${this._base()}/clear`, { what });
        App.closeModal();
        const W = this._web; if (W) { W.sel = null; W.panel = null; W.undo = []; W.redo = []; }
        await this._reload(); this._render();
        const c = r.cleared || {}, parts = [['factions', 'faction'], ['cast', 'NPC'], ['places', 'place'], ['threads', 'thread'], ['relations', 'standing'], ['links', 'tie']]
          .filter(([k]) => c[k]).map(([k, one]) => pl(c[k], one));
        toast(parts.length ? `Cleared ${parts.join(', ')}.` : 'Nothing to clear.', 'success');
      } catch (err) { toast(err.message, 'error'); $('#modal-confirm').disabled = false; }
      return false;
    }, 'Clear', 'btn-danger');
    const boxes = $$('[data-clear]'), all = $('#wc-all'), btn = $('#modal-confirm');
    const sync = () => { const on = boxes.filter(b => b.checked).length; all.checked = on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; btn.disabled = !on; };
    all.addEventListener('change', () => { boxes.forEach(b => { b.checked = all.checked; }); sync(); });
    boxes.forEach(b => b.addEventListener('change', sync));
    $('#wc-export').addEventListener('click', () => { App.closeModal(); this.showExport(); });
    sync();
  },
});
