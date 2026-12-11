// The Web's inner maps: a faction's own map, zoomed into from its card. Its
// sub-factions live there, with their people and places; the faction's own
// people stay outside with its card. Ties that cross a map's edge show inside
// as ghost cards round the edge (click one to go to it), and outside as one
// line to the faction's card, listing each tie. Any depth: the trail at the top
// leads back out, and so does Esc. Builds on WebModel.homes/level/ghostLayout
// (setting-web-model.js) and the map code in setting-web-ui.js.
Object.assign(SettingUI, {
  // Work out where everything lives and what the current map holds
  _webLevels() {
    const W = this._web;
    this._webHomes = this._chron ? new Map(this._webAll.nodes.map(n => [n.key, ''])) : WebModel.homes(this._d, this._webAll);   // a chronicle map has one level
    if (this._chron) W.scope = '';
    if (W.scope && !this._webAll.byKey.has(W.scope)) W.scope = '';   // its faction is gone
    const lv = WebModel.level(this._webAll, this._webHomes, W.scope);
    const real = new Set(lv.real.map(n => n.key));
    // The simulation moves only the map's own nodes
    this._webLv = { nodes: lv.real, edges: lv.edges.filter(e => real.has(e.a) && real.has(e.b)), byKey: new Map(lv.real.map(n => [n.key, n])) };
    // A position saved on another map (the node has moved maps) starts afresh here
    for (const n of lv.real) { const p = W.pos.get(n.key); if (p && (p.scope || '') !== W.scope) W.pos.delete(n.key); }
    W.ghost = W.ghost || new Map();
    this._webInside = WebModel.insideCounts(this._webHomes);
  },
  _webSeedLevel() {
    const W = this._web, fresh = WebModel.seed(this._webLv, W.pos);
    for (const n of this._webLv.nodes) { const p = W.pos.get(n.key); if (p && p.scope === undefined) p.scope = W.scope; }
    return fresh;
  },
  // The map shown, with the filters applied
  _webLevelGraph() {
    return WebModel.level(WebModel.filter(this._webAll, this._web.filter), this._webHomes, this._web.scope, this._webAll);
  },
  _webScopeId() { const s = this._web?.scope; return s ? +s.slice(s.indexOf(':') + 1) : null; },
  _webInsideOf(key) { return key?.startsWith('faction:') ? (this._webInside?.get(key) || 0) : 0; },
  _webMapLabel() {
    const s = this._web?.scope, name = this._d.setting?.name || 'the setting';
    return s ? `Inner map of ${this._webNodeName(s)}, in ${name}` : `Map of ${name}`;
  },

  // ── The trail back out ────────────────────────────────────────────────────
  _webCrumbsHTML() {
    const W = this._web; if (!W.scope || this._webPhone) return '';
    const chain = WebModel.chain(this._webHomes || WebModel.homes(this._d, this._webGraph()), W.scope);
    const label = s => (s ? this._webNodeName(s) : (this._d.setting?.name || 'The city'));
    return `<nav class="web-crumbs" id="web-crumbs" aria-label="Where you are on the map">
      <button class="btn-ghost btn-sm web-crumb-up" data-go-scope="${escHtml(chain[chain.length - 2] || '')}" title="Back out one level (Esc)" aria-label="Back out to ${escHtml(label(chain[chain.length - 2] || ''))}">↑</button>
      <ol>${chain.map((s, i) => i === chain.length - 1
        ? `<li><span class="web-crumb-here" aria-current="location">${escHtml(label(s))}</span></li>`
        : `<li><button class="web-crumb" data-go-scope="${escHtml(s)}">${escHtml(label(s))}</button></li>`).join('')}</ol>
    </nav>`;
  },
  _wireCrumbs() {
    $$('#web-crumbs [data-go-scope]').forEach(b => b.addEventListener('click', () => this._webGo(b.dataset.goScope, { from: this._web.scope })));
  },

  // ── Cards ─────────────────────────────────────────────────────────────────
  // A faction with an inner map wears a small ▣ count on its top edge
  _webInnerBadgeSVG(n, w, h) {
    const c = this._webInsideOf(n.key); if (!c) return '';
    const label = `▣ ${c}`, bw = 16 + label.length * 7;
    return `<g class="web-inner-badge" transform="translate(${w / 2 - bw / 2 - 10},${-h / 2})">
      <title>${c} inside: double-click to go in</title>
      <rect x="${-bw / 2}" y="-9" width="${bw}" height="18" rx="9"/><text text-anchor="middle" dy="0.35em">${label}</text></g>`;
  },
  // Something outside this map, tied to something on it
  _webGhostSVG(n) {
    const [w, h] = n.size, glyph = n.line ? (SettingData.LINES[n.line]?.glyph || '•') : n.kind === 'pc' ? '★' : n.kind === 'cabal' ? '⁂' : n.kind === 'thread' ? '✧' : '•';
    const tx = -w / 2 + 34, room = Math.floor(w / 2 - 10 - tx);
    return `<g class="web-node web-ghost web-kind-${n.kind}${n.line ? ' setting-line-' + n.line : ''}" data-node="${escHtml(n.key)}" data-ghost="${escHtml(n.real)}" data-h="${h}" tabindex="0" role="button"
        aria-label="${escHtml(`${n.name}, outside this map (${n.sub.replace(/^In /, 'in ')}). Go to it.`)}">
      <title>${escHtml(n.name)} · ${escHtml(n.sub)}. Click to go to it.</title>
      <rect class="web-card" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}"/>
      <rect class="web-bar" x="${-w / 2}" y="${-h / 2 + 6}" width="3" height="${h - 12}" rx="1.5"/>
      <text class="web-glyph" x="${-w / 2 + 18}" y="0" text-anchor="middle" dy="0.35em">${glyph}</text>
      <text class="web-name" x="${tx}" y="-4" data-fit="${room}">${escHtml(n.name)}</text>
      <text class="web-sub" x="${tx}" y="12" data-fit="${room}">${escHtml(n.sub)}</text>
    </g>`;
  },
  // Ghosts round the edge, and the frame that is this faction's border
  _webPlaceGhosts() {
    const W = this._web, g = this._webG; if (!g?.ghosts) return;
    W.ghost = WebModel.ghostLayout(g, W.pos);
    const fr = $('#web-frame'); if (!fr) return;
    if (!W.scope || !g.real.length) { fr.innerHTML = ''; return; }
    const b = WebModel.bounds({ nodes: g.real }, W.pos), pad = 46;
    const x = b.x0 - pad, y = b.y0 - pad - 18, w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2 + 18;
    const n = this._webAll.byKey.get(W.scope);
    fr.innerHTML = `<rect class="web-frame-box${n?.line ? ' setting-line-' + n.line : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="22"/>
      <text class="web-frame-title" x="${x + 22}" y="${y + 26}">Inside ${escHtml(n?.name || '')}</text>`;
  },
  _webInnerEmptyHTML() {
    const name = escHtml(this._webNodeName(this._web.scope));
    return this._webRO ? `<p>Nothing you know of inside <strong>${name}</strong>.</p>`
      : `<p><strong>Nothing inside ${name} yet.</strong> Use <strong>＋ Add</strong>, or double-click the map: a faction added here becomes one of its sub-factions, and people, places and threads stay on this map.</p>
        <p class="setting-hint">Its sub-factions' standing with each other, and links between its people, are its inner politics.</p>`;
  },

  // ── Going in and out ──────────────────────────────────────────────────────
  // To another map, zooming: in through the card that leads there, out from
  // the card you were in. opts: { from: the map being left (going out), select }
  async _webGo(scope, opts = {}) {
    const W = this._web;
    if (this._webGoing) return;
    scope = scope || '';
    const from = W.scope;
    if (scope === from) { if (opts.select) this._webArrive(opts.select); return; }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const deeper = !!scope && WebModel.chain(this._webHomes, scope).includes(from);
    this._webGoing = true;
    try {
      W.views = W.views || new Map();
      W.views.set(from, { scale: W.scale, tx: W.tx, ty: W.ty });
      const svg = $('#web-svg');
      if (svg && !reduce) {
        const card = deeper ? WebModel.rep(this._webHomes, scope, from).key : null;
        await this._webAnimView(card && W.pos.get(card) ? this._webViewOnto(card, 1) : this._webViewScaled(0.45), 0, 240);
      }
      // The new map: its own last view, or fitted
      W.scope = scope; W.sel = null; W.panel = null; W.ghost = new Map();
      const saved = W.views.get(scope);
      if (saved) Object.assign(W, saved, { fitted: true }); else W.fitted = false;
      this._render();
      if ($('#web-svg') && !reduce) {
        const end = { scale: W.scale, tx: W.tx, ty: W.ty };
        const back = opts.from && WebModel.rep(this._webHomes, opts.from, scope);
        const start = !deeper && back?.kind !== 'ghost' && back && W.pos.get(back.key) ? this._webViewOnto(back.key, 1) : this._webViewScaled(0.6);
        Object.assign(W, start); this._webView();
        $('#web-vp').style.opacity = '0';
        await this._webAnimView(end, 1, 300);
      }
      if ($('#web-vp')) $('#web-vp').style.opacity = '';
      if (opts.select) this._webArrive(opts.select);
      else if (opts.from && !deeper && this._webG?.byKey.has(opts.from)) this._webSelect({ type: 'node', key: opts.from });
      if (this._webPhone) return;
      // Say where we are, for screen readers
      const live = $('#web-live') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'web-live', className: 'sr-only' }));
      live.setAttribute('aria-live', 'polite'); live.textContent = scope ? `Inside ${this._webNodeName(scope)}` : `Back on the map of ${this._d.setting?.name || 'the city'}`;
    } finally { this._webGoing = false; }
  },
  // Go to a node wherever it lives, and select it
  _webGoTo(key) {
    const real = key.startsWith('G:') ? key.slice(2) : key;
    if (!this._webAll?.byKey.has(real)) return;
    const scope = this._webHomes.get(real) ?? '';
    if (scope === this._web.scope) return this._webArrive(real);
    this._webGo(scope, { select: real });
  },
  _webArrive(key) {
    if (this._webPhone) return this._webSelect({ type: 'node', key });
    if (!this._webG?.byKey.has(key)) return;
    this._webSelect({ type: 'node', key }); this._webCenterOn(key); this._webFocusHead?.();
  },
  // A view that fills the canvas with one card (f: how full), or the current one scaled about the centre
  _webViewOnto(key, f) {
    const r = $('#web-svg').getBoundingClientRect(), p = this._web.pos.get(key), [w, h] = this._webCardSize(key);
    const s = Math.min(8, Math.min(r.width / w, r.height / h) * f);
    return { scale: s, tx: r.width / 2 - p.x * s, ty: r.height / 2 - p.y * s };
  },
  _webViewScaled(k) {
    const W = this._web, r = $('#web-svg').getBoundingClientRect(), s = W.scale * k;
    return { scale: s, tx: r.width / 2 - (r.width / 2 - W.tx) * k, ty: r.height / 2 - (r.height / 2 - W.ty) * k };
  },
  _webAnimView(to, opacity, ms) {
    const W = this._web, vp = $('#web-vp'); if (!vp) return Promise.resolve();
    const from = { scale: W.scale, tx: W.tx, ty: W.ty }, o0 = vp.style.opacity === '' ? 1 : +vp.style.opacity, t0 = performance.now();
    // Interpolate the scale in log space so the zoom feels even
    const ls0 = Math.log(from.scale), ls1 = Math.log(to.scale);
    return new Promise(done => {
      const step = now => {
        if (!$('#web-vp')) return done();
        const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        const s = Math.exp(ls0 + (ls1 - ls0) * e), m = (s - from.scale) / ((to.scale - from.scale) || 1);
        W.scale = s; W.tx = from.tx + (to.tx - from.tx) * (to.scale === from.scale ? e : m); W.ty = from.ty + (to.ty - from.ty) * (to.scale === from.scale ? e : m);
        this._webView(); vp.style.opacity = String(o0 + (opacity - o0) * e);
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  },

  // ── Panels ────────────────────────────────────────────────────────────────
  // With nothing selected inside a faction: what this map is
  _webInnerOverviewHTML() {
    const W = this._web, g = this._webG, s = W.scope, f = this._webAll.byKey.get(s);
    const up = this._webHomes.get(s) || '', upName = up ? this._webNodeName(up) : (this._d.setting?.name || 'the city');
    const count = k => g.real.filter(n => n.kind === k).length;
    const KN = { faction: ['sub-faction', 'sub-factions'], cast: ['person', 'people'], place: ['place', 'places'], thread: ['thread', 'threads'] };
    return `<div class="web-panel-body">
      <h3 tabindex="-1">Inside ${escHtml(f?.name || '')}</h3>
      <p class="web-counts">${Object.entries(KN).map(([k, [one, many]]) => `<span><strong>${count(k)}</strong> ${count(k) === 1 ? one : many}</span>`).join('')}</p>
      <div class="web-node-acts">
        <button class="btn-secondary btn-sm" data-go-scope="${escHtml(up)}">↑ Back to ${escHtml(upName)}</button>
        ${this._webRO ? '' : `<button class="btn-ghost btn-sm" data-edit-full="${escHtml(s)}">Edit ${escHtml(f?.name || '')}</button>`}
      </div>
      <h4>On this map</h4>
      <ul class="web-tips">
        <li>Its sub-factions, and their people and places. ${escHtml(f?.name || 'The faction')}'s own people stay outside with its card.</li>
        <li>Faction standing and links here are its inner politics.</li>
        <li>Cards with a dashed edge are <strong>outside</strong> this map: click one to go to it. Ties to them leave through the border.</li>
        ${this._webRO ? '' : `<li><strong>＋ Add</strong> puts things on this map: a faction becomes one of ${escHtml(f?.name || 'its')}'s sub-factions. Any node's panel can move it to another map.</li>`}
      </ul>
      ${g.ghosts.length ? `<h4>Ties outside <span class="setting-count">${g.ghosts.length}</span></h4><ul class="web-ties">${g.ghosts.map(x => `<li><button class="web-tie-name" data-goto="${escHtml(x.real)}">${escHtml(x.name)}</button> <span class="web-tie-phrase">${escHtml(x.sub)}</span></li>`).join('')}</ul>` : ''}
    </div>`;
  },
  // In a node's panel: a faction's way in, and which map the node shows on
  _webInnerNodeHTML(n) {
    if (this._chron) return '';
    const c = this._webInsideOf(n.key);
    // Phones have no inner maps to zoom into: list what is inside instead
    const kids = this._webPhone && c ? this._webAll.nodes.filter(x => this._webHomes.get(x.key) === n.key) : [];
    const inner = this._webPhone ? (kids.length ? `<h4>Inside <span class="setting-count">${kids.length}</span></h4>
        <ul class="web-ties web-inside-list">${kids.map(x => `<li><button class="web-tie-name" data-goto="${escHtml(x.key)}">${escHtml(x.name)}</button> <span class="web-tie-phrase">${escHtml(x.sub || WebModel.KINDS[x.kind] || '')}</span></li>`).join('')}</ul>` : '')
      : n.kind === 'faction' ? `<div class="web-inner-row">
        <span>${c ? `<strong>▣ ${c}</strong> inside` : 'No inner map yet'}</span>
        <button class="btn-secondary btn-sm" data-go-scope="${escHtml(n.key)}">${c ? 'Go inside' : 'Open its inner map'}</button>
      </div>` : '';
    if (this._webRO || n.kind === 'pc') return inner;
    // Which map: automatic (with its faction), the city, or inside any faction it isn't itself part of
    const homes = this._webHomes, set = (this._d.layout || []).find(l => WebModel.key(l.kind, l.id) === n.key && l.home !== null && l.home !== undefined);
    const inMine = k => { for (let s = k, i = 0; s && i < 50; s = homes.get(s) || '', i++) if (s === n.key) return true; return false; };
    const fs = this._webAll.nodes.filter(x => x.kind === 'faction' && x.key !== n.key && !inMine(x.key));
    const depth = k => WebModel.chain(homes, k).length - 1;
    const order = [];
    const walk = parent => fs.filter(x => (homes.get(x.key) || '') === parent && !order.includes(x)).sort((a, b) => a.name.localeCompare(b.name)).forEach(x => { order.push(x); walk(x.key); });
    walk(''); for (const x of fs) if (!order.includes(x)) order.push(x);
    const autoHome = this._webAutoHome(n), autoName = autoHome ? `inside ${this._webNodeName(autoHome)}` : 'on the city map';
    const cur = set ? set.home : 'auto';
    return `${inner}<label class="web-inline web-shows-on">Shows on <select class="form-input" id="web-shows-on">
        <option value="auto"${cur === 'auto' ? ' selected' : ''}>With its ${n.kind === 'faction' ? 'parent' : 'faction'} (${escHtml(autoName)})</option>
        <option value=""${cur === '' ? ' selected' : ''}>The city map</option>
        ${order.map(x => `<option value="${escHtml(x.key)}"${cur === x.key ? ' selected' : ''}>${'  '.repeat(Math.max(0, depth(x.key)))}Inside ${escHtml(x.name)}</option>`).join('')}
      </select></label>`;
  },
  // Where a node would live with no hand-picked map
  _webAutoHome(n) {
    const d = { ...this._d, layout: (this._d.layout || []).filter(l => WebModel.key(l.kind, l.id) !== n.key) };
    return WebModel.homes(d, this._webAll).get(n.key) || '';
  },
  _wireInnerNode(n, root) {
    $('#web-shows-on', root)?.addEventListener('change', async e => {
      const v = e.target.value, home = v === 'auto' ? null : v;
      try {
        // Only where it shows: its old position no longer belongs to any map
        await this._api('PUT', `${this._base()}/layout`, { nodes: [{ ...WebModel.parseKey(n.key), home }] });
        this._web.pos.delete(n.key);
        await this._reload();
        const where = (WebModel.homes(this._d, WebModel.build(this._d)).get(n.key)) || '';
        toast(where === this._web.scope ? `${n.name} stays on this map` : `${n.name} now shows ${where ? 'inside ' + this._webNodeName(where) : 'on the city map'}`);
        if (where !== this._web.scope) this._web.sel = null;
        this._render();
      } catch (err) { toast(err.message, 'error'); }
    });
  },
  _wireInnerPanel(root) {
    $$('[data-go-scope]', root).forEach(b => b.addEventListener('click', () => {
      const s = b.dataset.goScope, W = this._web;
      this._webGo(s, WebModel.chain(this._webHomes, W.scope).includes(s) && s !== W.scope ? { from: W.scope } : {});
    }));
    $$('[data-via-go]', root).forEach(b => b.addEventListener('click', () => this._webGoToEdge(b.dataset.viaGo)));
    $$('[data-via-edit]', root).forEach(b => b.addEventListener('click', () => this._webOpenLink(+b.dataset.viaEdit)));
  },
  // A line gathered onto a card: each tie it stands for
  _webViaTitle(e) { return e.via.map(x => this._webViaLine(x)).join('\n'); },
  _webViaLine(x) {
    const a = this._webAll.byKey.get(x.a), b = this._webAll.byKey.get(x.b), where = k => { const h = this._webHomes.get(k); return h ? ` (${this._webNodeName(h)})` : ''; };
    return `${a?.name || '?'}${where(x.a)} ${WebModel.phrase(x, true)} ${b?.name || '?'}${where(x.b)}${x.src === 'link' && x.label !== WebModel.TYPES[x.type]?.label ? ` “${x.label}”` : ''}`;
  },
  _webViaPanelHTML(key) {
    const e = this._webG?.edges.find(x => x.key === key); if (!e) return this._webOverviewHTML();
    const card = [e.a, e.b].find(k => this._webInsideOf(k) && !k.startsWith('G:'));
    return `${this._webPanelHead(`${e.via.length} tie${e.via.length === 1 ? '' : 's'} from inside`, card ? `Gathered on ${escHtml(this._webNodeName(card))}'s card` : '')}
      <div class="web-panel-body">
        <p class="setting-hint">These ties start on an inner map. Go inside to see them where they are.</p>
        <ul class="web-ties">${e.via.map(x => `<li class="web-tie web-cat-${x.cat}${x.hidden ? ' is-hidden' : ''}"><span class="web-tie-swatch" aria-hidden="true"></span>
          <span class="web-tie-text">${escHtml(this._webViaLine(x))}${x.hidden ? ' <span class="badge badge--sm" title="Storyteller only">secret</span>' : ''}</span>
          <button class="btn-ghost btn-sm" data-via-go="${escHtml(x.key)}">Show</button>
          ${x.src === 'link' && !this._webRO ? `<button class="btn-ghost btn-sm web-tie-edit" data-via-edit="${x.ref.id}" aria-label="Edit this link">✎</button>` : ''}</li>`).join('')}</ul>
        ${card ? `<button class="btn-secondary btn-sm" data-go-scope="${escHtml(card)}">Go inside ${escHtml(this._webNodeName(card))}</button>` : ''}
      </div>`;
  },
  // To the map where a tie is drawn whole (the deeper of its two ends), selecting it
  _webGoToEdge(key) {
    const e = this._webAll.edges.find(x => x.key === key); if (!e) return;
    const ha = this._webHomes.get(e.a) || '', hb = this._webHomes.get(e.b) || '';
    const scope = WebModel.chain(this._webHomes, ha).length >= WebModel.chain(this._webHomes, hb).length ? ha : hb;
    const pick = () => { this._webSelect({ type: 'edge', key }); };
    if (scope === this._web.scope) return pick();
    this._webGo(scope).then(pick);
  },
  // In the Add form, inside a faction: where it goes
  _webAddInsideHTML(k) {
    const s = this._web.scope; if (!s) return '';
    const name = escHtml(this._webNodeName(s));
    return `<p class="setting-hint web-add-inside">${k === 'faction' ? `It becomes a sub-faction of <strong>${name}</strong>.` : `It goes on <strong>${name}</strong>'s inner map.`}</p>`;
  },
});
