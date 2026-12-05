// Share IDs, offers and troupe Storytellers in the browser. People address
// each other by share ID (ABCD-1234), never by username. Giving a character
// away, inviting a Storyteller or handing over a chronicle sends an offer;
// nothing moves until the recipient accepts it on their main page.
// Depends on globals from app.js ($, $$, escHtml, toast, App, Chronicle, Sheet).
const Transfers = {
  async _api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error || 'That did not work.');
    return b;
  },

  // A share ID with a Copy button
  shareIdHTML(id, { label = 'Your share ID', hint = '' } = {}) {
    if (!id) return '';
    return `<div class="share-id-block">
      <span class="share-id-label">${escHtml(label)}</span>
      <code class="share-id-code">${escHtml(id)}</code>
      <button type="button" class="btn-ghost btn-sm share-id-copy" data-copy-share="${escHtml(id)}">Copy</button>
      ${hint ? `<p class="settings-hint share-id-hint">${hint}</p>` : ''}
    </div>`;
  },
  wireCopy(root = document) {
    $$('[data-copy-share]', root).forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      navigator.clipboard?.writeText(b.dataset.copyShare).then(() => toast('Share ID copied'), () => {});
    }));
  },

  _who(u) { return u ? `<strong>${escHtml(u.username)}</strong> <span class="share-id-inline">${escHtml(u.share_id)}</span>` : 'someone'; },
  _describe(o) {
    const from = this._who(o.from), what = escHtml(o.item_name);
    if (o.kind === 'character') return `${from} wants to give you the character <strong>${what}</strong>.`;
    if (o.kind === 'storyteller') return `${from} invites you to run <strong>${what}</strong> with them as a Storyteller.`;
    return `${from} wants to hand you their place as Storyteller of <strong>${what}</strong>.`;
  },

  // ── Main page: offers waiting for me ──
  async loadDashboard() {
    const host = $('#dash-offers'); if (!host) return;
    let list = [];
    try { list = (await this._api('GET', '/api/transfers')).incoming; } catch { host.innerHTML = ''; return; }
    if (!list.length) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    host.innerHTML = `<div class="dash-offers-label">Offered to you</div>
      ${list.map(o => `<div class="dash-offer" data-offer="${o.id}">
        <p class="dash-offer-text">${this._describe(o)}</p>
        <div class="dash-offer-actions">
          <button type="button" class="btn-primary btn-sm" data-offer-act="accept">Accept</button>
          <button type="button" class="btn-ghost btn-sm" data-offer-act="decline">Decline</button>
        </div>
      </div>`).join('')}`;
    $$('[data-offer-act]', host).forEach(b => b.addEventListener('click', async () => {
      const id = +b.closest('[data-offer]').dataset.offer, o = list.find(x => x.id === id);
      b.disabled = true;
      try {
        if (b.dataset.offerAct === 'decline') { await this._api('POST', `/api/transfers/${id}/decline`); toast('Declined'); }
        else {
          const r = await this._api('POST', `/api/transfers/${id}/accept`);
          toast(o.kind === 'character' ? `${r.name} is yours now` : o.kind === 'storyteller' ? `You now run ${r.name}` : `${r.name} is yours to run${r.setting_moved ? ', with its setting' : ''}`, 'success');
        }
        await App.showDashboard();
      } catch (err) { toast(err.message, 'error'); b.disabled = false; this.loadDashboard(); }
    }));
  },

  // ── Choose who to send an offer to, by share ID ──
  // { title, intro, label, kind, itemId, done }
  pickRecipient({ title, intro, label, kind, itemId, done }) {
    App.showModal(title, `<div class="transfer-form">
        <p>${intro}</p>
        <label class="form-label" for="transfer-to">Their share ID</label>
        <input type="text" id="transfer-to" class="form-input transfer-to" placeholder="ABCD-1234" autocomplete="off" spellcheck="false" maxlength="12" inputmode="text">
        <p class="settings-hint">They’ll find it on their Account page, or on the card of a chronicle they play in.</p>
        <p class="transfer-who" id="transfer-who" aria-live="polite"></p>
        <p class="settings-hint">Nothing moves until they accept. You can cancel the offer until then.</p>
      </div>`, null, label, 'btn-primary');
    const btn = $('#modal-confirm'), input = $('#transfer-to'), who = $('#transfer-who');
    btn.disabled = true;
    let found = null, seq = 0;
    const check = async () => {
      const v = input.value.toUpperCase().replace(/[^0-9A-F]/g, '');
      found = null; btn.disabled = true;
      if (v.length !== 8) { who.textContent = v.length > 8 ? 'A share ID has 8 letters and digits.' : ''; who.className = 'transfer-who'; return; }
      const mine = ++seq;
      try {
        const u = await this._api('GET', `/api/transfers/lookup/${v}`);
        if (mine !== seq) return;
        found = v;
        who.innerHTML = `That is ${this._who(u)}.`; who.className = 'transfer-who transfer-who-ok';
        btn.disabled = false;
      } catch (err) { if (mine === seq) { who.textContent = err.message; who.className = 'transfer-who transfer-who-bad'; } }
    };
    input.addEventListener('input', check);
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !btn.disabled) btn.click(); });
    btn.onclick = async () => {
      if (!found) return;
      btn.disabled = true;
      try {
        const o = await this._api('POST', '/api/transfers', { kind, item_id: itemId, to: found });
        App.closeModal();
        toast(`Offer sent to ${o.to.username}`, 'success');
        done?.(o);
      } catch (err) { who.textContent = err.message; who.className = 'transfer-who transfer-who-bad'; btn.disabled = false; }
    };
    setTimeout(() => input.focus(), 30);
  },

  async _outgoing(kind, itemId) {
    try { return (await this._api('GET', `/api/transfers?kind=${kind}&item_id=${itemId}`)).outgoing; } catch { return []; }
  },

  // ── A character: give it to another player ──
  async giveCharacter(ch) {
    if (!ch?.id) return;
    const open = (await this._outgoing('character', ch.id))[0];
    if (open) {
      App.showModal('Offered to another player', `<div class="transfer-form">
          <p><strong>${escHtml(ch.name)}</strong> is offered to ${this._who(open.to)}. It stays yours until they accept.</p>
        </div>`, null, 'Cancel the offer', 'btn-danger');
      $('#modal-confirm').onclick = async () => {
        try { await this._api('DELETE', `/api/transfers/${open.id}`); App.closeModal(); toast('Offer cancelled'); }
        catch (err) { toast(err.message, 'error'); }
      };
      const cancel = document.querySelector('.modal-footer .btn-ghost'); if (cancel) cancel.textContent = 'Keep it open';
      return;
    }
    this.pickRecipient({
      title: 'Give to another player', label: 'Send offer', kind: 'character', itemId: ch.id,
      intro: `Offer <strong>${escHtml(ch.name || 'this character')}</strong> to another player. Once they accept, it is theirs: they can edit and advance it, and you can’t. It stays in its chronicle.`,
    });
  },

  // ── A chronicle: its Storytellers (troupe play) ──
  storytellersHTML(c) {
    const sts = c.storytellers || [];
    return `<div class="chronicle-storytellers" id="chronicle-storytellers">
      <div class="chronicle-info-label">Storytellers</div>
      <ul class="chron-st-list">${sts.map(u => `<li class="chron-st-row">
        <span class="chron-st-name">${escHtml(u.username)}${u.me ? ' <span class="chron-st-you">(you)</span>' : ''}</span>
        <span class="share-id-inline">${escHtml(u.share_id)}</span>
        ${u.owner ? '<span class="chron-st-owner">Owner</span>' : ''}
        ${sts.length > 1 ? `<button type="button" class="btn-link chron-st-remove" data-st-remove="${u.id}">${u.me ? 'Leave' : 'Remove'}</button>` : ''}
      </li>`).join('')}</ul>
      <div id="chron-st-pending"></div>
      <div class="chron-st-actions">
        <button type="button" class="btn-secondary btn-sm" id="chron-st-invite">＋ Add a Storyteller</button>
        <button type="button" class="btn-ghost btn-sm" id="chron-st-handover">Hand over…</button>
      </div>
    </div>`;
  },

  async wireStorytellers(c) {
    const box = $('#chronicle-storytellers'); if (!box) return;
    const reload = () => Chronicle.showDetail(c.id);
    $('#chron-st-invite')?.addEventListener('click', () => this.pickRecipient({
      title: 'Add a Storyteller', label: 'Send invite', kind: 'storyteller', itemId: c.id, done: reload,
      intro: `Invite someone to run <strong>${escHtml(c.name)}</strong> with you. Every Storyteller can do everything you can: run sessions, grant XP, edit the chronicle and its setting, add or remove Storytellers, and delete it.`,
    }));
    $('#chron-st-handover')?.addEventListener('click', () => this.pickRecipient({
      title: 'Hand over the chronicle', label: 'Send offer', kind: 'chronicle', itemId: c.id, done: reload,
      intro: `Offer your place as Storyteller of <strong>${escHtml(c.name)}</strong> to someone else. When they accept, they take your place and you no longer run it.${c.storytellers?.find(u => u.me)?.owner && c.setting_info ? ` Its setting goes with it, unless another chronicle you run uses it.` : ''}`,
    }));
    $$('[data-st-remove]', box).forEach(b => b.addEventListener('click', () => {
      const u = c.storytellers.find(x => x.id === +b.dataset.stRemove);
      App.showModal(u.me ? 'Leave this chronicle?' : `Remove ${u.username}?`, `<div class="transfer-form">
          <p>${u.me ? `You will no longer run <strong>${escHtml(c.name)}</strong>.` : `<strong>${escHtml(u.username)}</strong> will no longer run <strong>${escHtml(c.name)}</strong>.`}
          ${u.owner ? ` ${escHtml(c.storytellers.find(x => !x.owner)?.username || 'Another Storyteller')} becomes the owner.` : ''}</p>
        </div>`, async () => {
          try {
            await this._api('DELETE', `/api/chronicles/${c.id}/storytellers/${u.id}`);
            App.closeModal(); toast(u.me ? `You left ${c.name}` : `${u.username} removed`);
            u.me ? App.showDashboard() : reload();
          } catch (err) { toast(err.message, 'error'); }
        }, u.me ? 'Leave' : 'Remove', 'btn-danger');
    }));
    // Open invites and hand-overs, with Cancel
    const pend = [...await this._outgoing('storyteller', c.id), ...await this._outgoing('chronicle', c.id)];
    const host = $('#chron-st-pending');
    if (!host || !pend.length) return;
    host.innerHTML = `<ul class="chron-st-list chron-st-pending">${pend.map(o => `<li class="chron-st-row">
        <span class="chron-st-name">${o.kind === 'storyteller' ? 'Invited' : 'Handing over to'} ${escHtml(o.to.username)}</span>
        <span class="share-id-inline">${escHtml(o.to.share_id)}</span>
        <span class="chron-st-waiting">waiting</span>
        <button type="button" class="btn-link chron-st-remove" data-offer-cancel="${o.id}">Cancel</button>
      </li>`).join('')}</ul>`;
    $$('[data-offer-cancel]', host).forEach(b => b.addEventListener('click', async () => {
      try { await this._api('DELETE', `/api/transfers/${b.dataset.offerCancel}`); toast('Offer cancelled'); reload(); }
      catch (err) { toast(err.message, 'error'); }
    }));
  },
};
