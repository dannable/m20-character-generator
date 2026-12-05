// The Web, step 6a (WEB-PLAN-2026-12-04.md): what a session brings into play.
// The session screen shows the setting's factions, NPCs, places and threads
// prepared for it as cards: who they are, the Storyteller's notes, and how
// they tie to each other and to the player characters. Each can be revealed to
// the chronicle's players with one click. The chronicle page's Session card
// says what is ready for the next session.
// Depends on globals from app.js ($, $$, escHtml, toast) and on SessionUI,
// SettingUI, SettingData and WebModel.
Object.assign(SessionUI, {
  // ── The chronicle page's Session card: the next session ───────────────────
  async _prepCardHTML(c) {
    if (!c.setting_info) return '';
    let n = 0; try { n = (await this._api('GET', `${this._base()}/next/nodes`)).length; } catch { return ''; }
    return `<div class="session-prep-card">
      <span>${n ? `<strong>${n}</strong> ready for the next session` : 'Nothing prepared for the next session'}</span>
      <button class="btn-ghost btn-sm" id="btn-session-prep">${n ? 'Edit on the Web' : 'Prepare on the Web'}</button></div>`;
  },
  _wirePrepCard(c) {
    $('#btn-session-prep')?.addEventListener('click', () => SettingUI.open(c.setting_info.id, { from: { id: c.id, name: c.name }, tab: 'web' }));
  },

  // ── The session screen ────────────────────────────────────────────────────
  async _loadSetting() {
    this._setting = null; this._web = null;
    if (!this._data.setting_id) return;
    try {
      this._setting = await this._api('GET', `/api/living-settings/${this._data.setting_id}/setting`);
      this._web = WebModel.build(this._setting);
    } catch { /* the setting may be someone else's: the strip just stays empty */ }
  },
  _inPlayKeys() { return new Set((this._data.nodes || []).map(n => WebModel.key(n.kind, n.id))); },
  _inPlayHTML() {
    if (!this._data.setting_id) return '';
    const g = this._web, ended = this._data.session.status === 'ended';
    if (!g) return '';
    const items = (this._data.nodes || []).map(p => ({ p, n: g.byKey.get(WebModel.key(p.kind, p.id)) })).filter(x => x.n);
    const keys = this._inPlayKeys();
    const options = Object.entries(WebModel.KINDS).filter(([k]) => k !== 'pc').map(([k, label]) => {
      const ns = g.nodes.filter(n => n.kind === k && !keys.has(n.key)).sort((a, b) => a.name.localeCompare(b.name));
      return ns.length ? `<optgroup label="${escHtml(label)}s">${ns.map(n => `<option value="${escHtml(n.key)}">${escHtml(n.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    return `<section class="session-inplay" aria-labelledby="session-inplay-h">
      <div class="session-inplay-head">
        <h3 class="session-inplay-h" id="session-inplay-h">In play <span class="setting-count">${items.length}</span></h3>
        ${options ? `<select class="form-input session-inplay-add" id="session-inplay-add" aria-label="Bring something from the setting into play">
          <option value="">＋ Bring in from the setting…</option>${options}</select>` : ''}
        <button class="btn-ghost btn-sm" id="session-inplay-web">Open the Web</button>
      </div>
      ${items.length ? `<div class="session-inplay-cards">${items.map(x => this._inPlayCardHTML(x.n, x.p, keys, ended)).join('')}</div>`
        : `<p class="setting-hint">Nothing from the setting is in play yet. Bring factions, NPCs, places and threads in here, or prepare them beforehand on the Web with <strong>＋ Next session</strong>.</p>`}
    </section>`;
  },
  _inPlayCardHTML(n, p, keys, ended) {
    const d = this._setting, rec = { faction: d.factions, cast: d.cast, place: d.places, thread: d.threads }[n.kind]?.find(r => r.id === n.id) || {};
    const about = n.kind === 'cast' ? rec.stats || '' : rec.description || '';   // a cast member's role is already under the name
    // Ties to the other things in play and to the player characters
    const ties = WebModel.tiesOf(this._web, n.key).filter(t => keys.has(t.other.key) || t.other.kind === 'pc');
    const glyph = n.line ? (SettingData.LINES[n.line]?.glyph || '•') : n.kind === 'thread' ? '✧' : '•';
    return `<article class="session-inplay-card${n.line ? ' setting-line-' + n.line : ''}${n.gone ? ' is-gone' : ''}" data-key="${escHtml(n.key)}">
      <header><span class="session-inplay-glyph" aria-hidden="true">${glyph}</span>
        <div class="session-inplay-title"><strong>${escHtml(n.name)}</strong><span>${escHtml(n.sub)}${n.status ? ' · ' + escHtml(n.status) : ''}</span></div>
        <button class="btn-ghost btn-sm session-inplay-x" data-out="${escHtml(n.key)}" aria-label="Take ${escHtml(n.name)} out of play">✕</button></header>
      ${p.note ? `<p class="session-inplay-note">${escHtml(p.note)}</p>` : ''}
      ${about ? `<p class="session-inplay-about">${escHtml(SettingUI._webShort(about, 220))}</p>` : ''}
      ${rec.notes ? `<details class="session-inplay-notes"><summary>Notes</summary><p>${escHtml(rec.notes)}</p></details>` : ''}
      ${ties.length ? `<ul class="session-inplay-ties">${ties.slice(0, 6).map(t => `<li class="web-cat-${t.edge.cat}"><span class="web-tie-swatch" aria-hidden="true"></span>${escHtml(t.phrase)} <strong>${escHtml(t.other.name)}</strong>${t.edge.hidden ? ' <span class="badge badge--sm">secret</span>' : ''}</li>`).join('')}${ties.length > 6 ? `<li class="setting-hint">and ${ties.length - 6} more</li>` : ''}</ul>` : ''}
      <footer>${p.revealed ? '<span class="session-inplay-known">✓ The players know</span>'
        : `<button class="btn-secondary btn-sm" data-reveal="${escHtml(n.key)}">Players learned this</button>`}</footer>
    </article>`;
  },
  _wireInPlay() {
    const base = `${this._base()}/${this._sid}/nodes`;
    const redraw = () => { const el = $('.session-inplay'); if (el) { el.outerHTML = this._inPlayHTML(); this._wireInPlay(); } };
    const split = k => { const i = k.indexOf(':'); return { kind: k.slice(0, i), id: +k.slice(i + 1) }; };
    $('#session-inplay-add')?.addEventListener('change', async e => {
      if (!e.target.value) return;
      try { this._data.nodes = await this._api('PUT', base, { ...split(e.target.value), on: true }); redraw(); $('#session-inplay-add')?.focus(); }
      catch (err) { toast(err.message, 'error'); }
    });
    $('#session-inplay-web')?.addEventListener('click', () => { this._live?.close(); SettingUI.open(this._data.setting_id, { from: { id: this._c.id, name: this._c.name }, tab: 'web' }); });
    $$('[data-out]').forEach(b => b.addEventListener('click', async () => {
      try { this._data.nodes = await this._api('PUT', base, { ...split(b.dataset.out), on: false }); redraw(); } catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-reveal]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await this._api('POST', `${base}/reveal`, split(b.dataset.reveal));
        this._data.nodes = r.nodes; redraw();
        toast(r.revealed ? `Revealed to ${r.revealed} player character${r.revealed === 1 ? '' : 's'}.` : 'No player characters in this chronicle yet.');
      } catch (err) { toast(err.message, 'error'); b.disabled = false; }
    }));
  },
});
