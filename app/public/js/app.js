/* ═══════════════════════════════════════════════════════════════
   Mage: The Ascension 20th Anniversary Edition
   Character Generator — Main Application + Creator
   ═══════════════════════════════════════════════════════════════ */

/* ─── Utilities ──────────────────────────────────────────────── */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

// Quill (the Storyteller notes editor) is fetched the first time a note form opens
// instead of on every page view. Resolves with the Quill constructor; the <script>
// and <link> are injected once and a failed load can be retried.
let _quillLoading = null;
function loadQuill() {
  if (window.Quill) return Promise.resolve(window.Quill);
  if (_quillLoading) return _quillLoading;
  const base = 'https://cdn.quilljs.com/1.3.7/';
  _quillLoading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = base + 'quill.snow.css';
    const cssReady = new Promise(r => { css.onload = r; css.onerror = r; });
    document.head.appendChild(css);
    const script = document.createElement('script');
    script.src = base + 'quill.min.js';
    script.onload = () => cssReady.then(() => resolve(window.Quill));
    script.onerror = () => {
      _quillLoading = null;
      script.remove();
      css.remove();
      reject(new Error('Quill failed to load'));
    };
    document.head.appendChild(script);
  });
  return _quillLoading;
}

// ── Modal accessibility (UX pass 2026-12) ──
// Many code paths open #modal-overlay by setting its display directly, so watch
// the overlay instead of each caller: move focus in, keep Tab inside, close on
// Escape, and give focus back to whatever opened it.
const ModalA11y = {
  _opener: null,
  _focusables(box) {
    return [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(el => !el.disabled && el.offsetParent !== null);
  },
  init() {
    const ov = document.getElementById('modal-overlay');
    if (!ov || this._obs) return;
    const box = ov.querySelector('.modal-box');
    let open = false;
    this._obs = new MutationObserver(() => {
      const now = ov.style.display !== 'none';
      if (now === open) return;
      open = now;
      if (now) {
        this._opener = document.activeElement;
        requestAnimationFrame(() => {
          const f = this._focusables(box);
          const first = f.find(el => el.matches('input, select, textarea')) || f.find(el => !el.classList.contains('modal-close')) || f[0];
          (first || box).focus?.();
        });
      } else if (this._opener && document.contains(this._opener)) {
        this._opener.focus?.();
        this._opener = null;
      }
    });
    this._obs.observe(ov, { attributes: true, attributeFilter: ['style'] });
    document.addEventListener('keydown', e => {
      if (ov.style.display === 'none') return;
      if (e.key === 'Escape') { e.preventDefault(); App.closeModal(); return; }
      if (e.key !== 'Tab') return;
      const f = this._focusables(box);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    });
  },
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ModalA11y.init());
else ModalA11y.init();

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  if (type === 'error') el.setAttribute('role', 'alert');
  el.textContent = msg;
  $('#toast-container').appendChild(el);
  setTimeout(() => {
    el.style.animation = 'fadeOut 0.3s ease forwards';
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

function dots(value, max = 5, cls = '') {
  let html = `<span class="dots ${cls}">`;
  for (let i = 1; i <= max; i++) {
    html += `<span class="dot ${i <= value ? 'filled' : ''}"></span>`;
  }
  return html + '</span>';
}

function dotsClickable(value, max = 5, onChange, cls = '') {
  let html = `<span class="dots ${cls}" data-max="${max}">`;
  for (let i = 1; i <= max; i++) {
    html += `<span class="dot ${i <= value ? 'filled' : ''}" data-val="${i}"></span>`;
  }
  return html + '</span>';
}

function attachDotListeners(container, getValue, setValue, min = 0) {
  $$('.dots[data-max]', container).forEach(dotsEl => {
    dotsEl.addEventListener('click', e => {
      const dot = e.target.closest('.dot');
      if (!dot) return;
      const val = parseInt(dot.dataset.val);
      const current = getValue(dotsEl);
      const newVal = current === val ? Math.max(min, val - 1) : val;
      setValue(dotsEl, newVal);
    });
  });
}

// SQLite CURRENT_TIMESTAMP produces "YYYY-MM-DD HH:MM:SS" without a timezone
// marker. Browsers parse that as *local* time, causing a double-offset when the
// server is UTC. Appending 'Z' forces correct UTC interpretation everywhere.
function normalizeTs(str) {
  if (!str) return str;
  // Match bare SQLite format (space separator, no T/Z)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str)) return str.replace(' ', 'T') + 'Z';
  return str;
}

// Returns the current user's saved IANA timezone, or undefined (= browser default)
function userTz() {
  return App?.currentUser?.timezone || undefined;
}

function formatDate(str) {
  if (!str) return '';
  return new Date(normalizeTs(str)).toLocaleDateString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    timeZone: userTz(),
  });
}

function formatDateTime(str) {
  if (!str) return '';
  return new Date(normalizeTs(str)).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
    timeZone: userTz(),
  });
}

function escHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Escape a string for a single-quoted JS literal inside an HTML attribute (e.g. onclick="fn('…')")
function jsStr(s) {
  return escHtml(String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n'));
}

// Technocrats call three Spheres by other names (M20 p. 509): Data for Correspondence
// (all Conventions), Primal Utility for Prime (Syndicate), Dimensional Science for
// Spirit (Void Engineers). Returns the name the character would use.
function sphereDisplayName(sphere, char) {
  if (!sphere) return '';
  if (!char || char.affiliation !== 'Technocracy' || !sphere.altName) return sphere.name;
  const conv = (char.tradition || '').toLowerCase();
  if (sphere.id === 'prime'  && !conv.includes('syndicate')) return sphere.name;
  if (sphere.id === 'spirit' && !conv.includes('void'))      return sphere.name;
  return sphere.altName.replace(/\s*\(.*\)\s*$/, '');
}
// Dual Affiliation (BoS p. 82) lets a mage claim a second Affinity Sphere.
function hasDualAffiliation(char) {
  const m = char && char.merits;
  return !!(m && !Array.isArray(m) && m.dual_affiliation !== undefined);
}
function isAffinitySphere(char, id) {
  if (!char || !id) return false;
  id = String(id).toLowerCase();
  if (id === (char.affinity_sphere || '').toLowerCase()) return true;
  return hasDualAffiliation(char) && id === (char.affinity_sphere_2 || '').toLowerCase();
}
function sphereDisplayNameById(id, char) {
  const sp = M20.SPHERES.find(s => s.id === (id || '').toLowerCase());
  return sp ? sphereDisplayName(sp, char) : (id || '');
}

// Display label for a character's affiliation on rosters, cards and lists:
// Awakened → Tradition/Convention (or faction), Sorcerer → Affiliation name
// (the column holds a catalogue id), Mortal → "Mortal".
function charAffiliationLabel(c) {
  if (!c) return '—';
  if (c.character_type === 'sorcerer') {
    const a = typeof SORCERER !== 'undefined' && c.affiliation ? SORCERER.affiliationById(c.affiliation) : null;
    return a ? a.name : (c.affiliation ? c.affiliation.replace(/_/g, ' ') : 'Unaligned sorcerer');
  }
  if (c.character_type === 'mortal') return c.tradition || c.affiliation || 'Mortal';
  if (c.character_type === 'vampire') {
    const id = c.vp_clan || (c.vampire && typeof c.vampire === 'object' ? c.vampire.clan : '');
    return id ? 'Vampire · ' + id.replace(/-/g, ' ').replace(/\b\w/g, x => x.toUpperCase()) : 'Vampire';
  }
  // The Fallen: show the sect, and say which path it belongs to.
  if (c.affiliation === 'Nephandi') return c.tradition ? `${c.tradition} (Fallen)` : 'Nephandi';
  return c.tradition || c.affiliation || '—';
}

// Returns the faction-appropriate display name for a background
function bgDisplayName(bg, affiliation) {
  if (!bg) return '';
  if (affiliation === 'Technocracy' && bg.technocracyName) return bg.technocracyName;
  if (bg.traditionName) return bg.traditionName;
  return bg.name;
}

// Returns only backgrounds appropriate for the given affiliation
function filteredBackgrounds(affiliation) {
  return M20.BACKGROUNDS.filter(bg => {
    if (bg.mortalOnly) return false;                              // mortal-only Backgrounds never appear for mages
    if (bg.technocracy && affiliation !== 'Technocracy') return false;
    return true;
  });
}

// ── Allowed Factions helpers ──────────────────────────────────────────────────
// allowedFactions is stored as:
//   null / {} / missing  → no restrictions (all factions + subfactions allowed)
//   { Traditions: [], … } → faction allowed, all subfactions allowed
//   { Traditions: ['Akashic Brotherhood', …] } → only those subfactions
//   old format: ['Traditions', 'Technocracy'] array → converted to {Traditions:[], Technocracy:[]}
function normalizeAllowedFactions(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    if (!raw.length) return null;
    const obj = {};
    raw.forEach(f => { obj[f] = []; });
    return obj;
  }
  if (typeof raw === 'object' && !Object.keys(raw).length) return null;
  return raw;
}
function factionAllowed(norm, faction) {
  return !norm || faction in norm;
}
function subfactionAllowed(norm, faction, name) {
  if (!norm) return true;
  if (!(faction in norm)) return false;
  const list = norm[faction];
  return !list.length || list.includes(name);
}
const FACTION_SUBFACTIONS = {
  Traditions: () => M20.TRADITIONS.map(t => t.name),
  Technocracy: () => M20.TECHNOCRACY.map(t => t.name),
  Disparates:  () => M20.DISPARATES.map(t => t.name),
};
const FACTION_LABEL = { Traditions: 'The Traditions', Technocracy: 'Technocratic Union', Disparates: 'Disparate Crafts', Nephandi: 'The Fallen' };

// The three groups a Barabbus can have Fallen from (Book of the Fallen pp. 55-57).
// Mirrors PRIOR_GROUPS in server/nephandi.js, which validates what is sent.
const NEPHANDI_PRIOR_GROUPS = {
  Traditions:  M20.TRADITIONS.map(t => t.name),
  Technocracy: M20.TECHNOCRACY.map(t => t.name),
  Disparates:  M20.DISPARATES.map(t => t.name),
};
// Small object coercion used by the Nephandi blocks (chronicle rules may be absent).
const objOr = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};

// ── Chronicle Welcome Modal ───────────────────────────────────────────────────
// Shows a read-only summary of chronicle customizations right after joining.
// Only displayed if the chronicle has at least one non-default setting.
function showChronicleWelcomeModal(chronicleName, rules) {
  const fp      = rules.freebiePoints;
  const mc      = rules.meritCap;
  const fc      = rules.flawCap;
  const bds     = (rules.bonusDots         || []).filter(bd => bd.amount > 0);
  const cBgs    = (rules.customBackgrounds || []).filter(b  => b.name?.trim());
  const cAbils  = (rules.customAbilities   || []).filter(a  => a.name?.trim());
  const cMerits = (rules.customMerits      || []).filter(m  => m.name?.trim());
  const cFlaws  = (rules.customFlaws       || []).filter(f  => f.name?.trim());
  const normFac = normalizeAllowedFactions(rules.allowedFactions);
  const MAXDOT_DEFAULTS = { attributes: 5, talents: 5, skills: 5, knowledges: 5, backgrounds: 5, spheres: 3, arete: 3, willpower: 10 };
  const MAXDOT_LABELS   = { attributes: 'Attributes', talents: 'Talents', skills: 'Skills', knowledges: 'Knowledges', backgrounds: 'Backgrounds', spheres: 'Spheres', arete: 'Arete', willpower: 'Willpower' };
  const md      = rules.maxDots || {};
  const capEntries = Object.entries(md).filter(([cat, val]) => val !== MAXDOT_DEFAULTS[cat]);

  const hasPoolChange = (fp !== undefined && fp !== 15)
                     || (mc !== undefined && mc !== null)
                     || (fc !== undefined && fc !== 7);
  const hasCustom = bds.length || cBgs.length || cAbils.length || cMerits.length || cFlaws.length || normFac || capEntries.length || PrismUI.stRulesActive(rules) || SorcererUI.stRulesActive(rules) || VampireUI.stRulesActive(rules);
  if (!hasPoolChange && !hasCustom) return;

  function fmtBd(bd) {
    const n = bd.amount || 1;
    const targetMap = { arete:'Arete', focus_sphere:'Focus Sphere', any_ability:'any Ability',
      attribute:'any Attribute', talent:'any Talent', skill:'any Skill',
      knowledge:'any Knowledge', sphere:'any Sphere', background:'any Background' };
    const target = bd.name || targetMap[bd.type] || bd.type;
    return `<div class="cw-item"><span class="cw-bd-amt">+${n}</span> dot${n !== 1 ? 's' : ''} to <strong>${escHtml(target)}</strong></div>`;
  }
  const abilCat = { talents:'Talent', skills:'Skill', knowledges:'Knowledge' };

  function section(title, subhead, rows) {
    return `<div class="cw-section">
      <div class="cw-section-title">${title}${subhead ? ` <span class="cw-subhead">${subhead}</span>` : ''}</div>
      ${rows}
    </div>`;
  }

  let body = PrismUI.welcomeSectionHTML(rules, section) + SorcererUI.welcomeSectionHTML(rules, section) + VampireUI.welcomeSectionHTML(rules, section);
  if (hasPoolChange) {
    let rows = '';
    if (fp !== undefined && fp !== 15) rows += `<div class="cw-item"><span class="cw-label">Freebie Points:</span> <strong>${fp}</strong> <span class="cw-note">(default 15)</span></div>`;
    if (mc !== undefined && mc !== null) rows += `<div class="cw-item"><span class="cw-label">Merit Cap:</span> <strong>${mc} pts</strong></div>`;
    if (fc !== undefined && fc !== 7)   rows += `<div class="cw-item"><span class="cw-label">Flaw Bonus Cap:</span> <strong>${fc} pts</strong> <span class="cw-note">(default 7)</span></div>`;
    body += section('Point Pools', '', rows);
  }
  if (capEntries.length) {
    const rows = capEntries.map(([cat, val]) =>
      `<div class="cw-item"><span class="cw-label">${MAXDOT_LABELS[cat] || cat}:</span> <strong>max ${val}</strong> <span class="cw-note">(default ${MAXDOT_DEFAULTS[cat]})</span></div>`
    ).join('');
    body += section('Trait Caps', '— max dots allowed at creation', rows);
  }
  if (bds.length)    body += section('Bonus Dots', '— free, don\'t cost freebies', bds.map(fmtBd).join(''));
  if (cBgs.length)   body += section('Custom Backgrounds', '', cBgs.map(bg =>
    `<div class="cw-item"><strong>${escHtml(bg.name)}</strong>${bg.description ? ` — <span class="cw-note">${escHtml(bg.description)}</span>` : ''} <span class="cw-note">(max ${bg.max||5} dots)</span></div>`
  ).join(''));
  if (cAbils.length) body += section('Custom Abilities', '', cAbils.map(a =>
    `<div class="cw-item"><strong>${escHtml(a.name)}</strong> <span class="cw-note">${abilCat[a.category]||a.category}</span></div>`
  ).join(''));
  if (cMerits.length) body += section('Custom Merits', '', cMerits.map(m =>
    `<div class="cw-item"><strong>${escHtml(m.name)}</strong> <span class="cw-cost">${m.cost} pt${m.cost!==1?'s':''}</span>${m.description?` — <span class="cw-note">${escHtml(m.description)}</span>`:''}</div>`
  ).join(''));
  if (cFlaws.length)  body += section('Custom Flaws', '', cFlaws.map(f =>
    `<div class="cw-item"><strong>${escHtml(f.name)}</strong> <span class="cw-bonus">+${f.cost} pt${f.cost!==1?'s':''}</span>${f.description?` — <span class="cw-note">${escHtml(f.description)}</span>`:''}</div>`
  ).join(''));
  if (normFac) {
    const facLines = Object.entries(normFac).map(([f, subs]) => {
      const label = FACTION_LABEL[f] || f;
      if (!subs.length) return `<div class="cw-item">✦ <strong>${escHtml(label)}</strong> <span class="cw-note">(any)</span></div>`;
      return `<div class="cw-item">✦ <strong>${escHtml(label)}</strong>: ${subs.map(s => escHtml(s)).join(', ')}</div>`;
    }).join('');
    body += section('Allowed Factions', 'only these are permitted', facLines);
  }

  const overlay = document.createElement('div');
  overlay.className = 'chron-welcome-overlay';
  overlay.innerHTML = `
    <div class="chron-welcome-box">
      <div class="chron-welcome-header">
        <div class="chron-welcome-title">Chronicle: <strong>${escHtml(chronicleName)}</strong></div>
        <button class="modal-close chron-welcome-close">✕</button>
      </div>
      <p class="chron-welcome-intro">This chronicle includes the following character creation customizations:</p>
      <div class="chron-welcome-body">${body}</div>
      <div class="chron-welcome-footer">
        <button class="btn-primary chron-welcome-ok">Got it</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.querySelector('.chron-welcome-close').addEventListener('click', close);
  overlay.querySelector('.chron-welcome-ok').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
}

// XP cost to raise a trait from currentVal → currentVal+1 (M20 p. 336)
/* ─── Merits & Flaws: where a trait comes from, and what the book says ───────
   Three books are in play. Core M20 rows carry a bare page number; Hunters
   Hunted II rows already carry their own string ("HH II p. 45"); the Fallen
   rows carry a bare number that belongs to Book of the Fallen, not to M20, so
   printing "M20 p. 117" against Shadow Appeal would be wrong. */
function mfIsFallen(item)     { return !!(item && item.nephandi); }
function mfIsInvestment(item) { return !!(item && item.investment); }

function mfPageText(item) {
  if (!item || item.page == null) return '';
  if (typeof item.page === 'string') return item.page;     // already book-qualified
  return (mfIsFallen(item) ? 'BotF p.\u202f' : 'M20 p.\u202f') + item.page;
}

/* The badges that mark a row out, in the creator and in the Grimoire alike. */
function mfBadgesHTML(item) {
  let out = '';
  if (item.custom || item._custom) out += '<span class="mf-custom-badge" title="User-defined custom entry">CUSTOM</span>';
  if (mfIsFallen(item)) {
    out += mfIsInvestment(item)
      ? '<span class="mf-badge mf-badge-investment" title="An Infernal Investment — Book of the Fallen pp. 121-127">INVESTMENT</span>'
      : '<span class="mf-badge mf-badge-fallen" title="From M20 Book of the Fallen">FALLEN</span>';
  }
  return out;
}

/* ─── The book text ──────────────────────────────────────────────────────────
   data/fallen-lore.json holds the full passage for all 24 Fallen traits; it is
   fetched once, on demand, and cached. There is no equivalent for the core
   books: what the app stores for those is a written summary, not the passage,
   so the dialog says which it is showing rather than letting the two look alike. */
const TraitLore = {
  _cache: null,
  _pending: null,
  load() {
    if (this._cache) return Promise.resolve(this._cache);
    if (!this._pending) {
      this._pending = fetch('/data/fallen-lore.json')
        .then(r => (r.ok ? r.json() : {}))
        .then(j => (this._cache = j || {}))
        .catch(() => (this._cache = {}));
    }
    return this._pending;
  },
  forTrait(id) {
    return this.load().then(lore => (lore && lore.traits ? lore.traits[id] : null) || null);
  },
};

/* Open the reading view for one Merit or Flaw. */
async function showTraitText(item) {
  if (!item) return;
  const page = mfPageText(item);
  const cost = item.cost != null ? String(item.cost) : '';
  const meta = [item.category, cost && (cost + (/^\d+$/.test(cost) ? (cost === '1' ? ' pt' : ' pts') : '')), page]
    .filter(Boolean).map(escHtml).join(' · ');

  App.showModal(item.name, `
    <div class="trait-text-meta">${mfBadgesHTML(item)}<span>${meta}</span></div>
    <div class="trait-text-body" id="trait-text-body"><p class="trait-text-loading">Looking it up…</p></div>`);
  const btn = $('#modal-confirm');
  if (btn) btn.style.display = 'none';          // nothing to confirm; closeModal puts it back

  const body = $('#trait-text-body');
  const summary = item.description || '';
  let full = null;
  if (mfIsFallen(item)) { try { full = await TraitLore.forTrait(item.id); } catch { full = null; } }
  if (!body) return;

  if (full && full.length > summary.length) {
    body.innerHTML = full.split(/\n{2,}/).filter(Boolean)
      .map(para => `<p>${escHtml(para.trim())}</p>`).join('')
      + `<p class="trait-text-source">Book of the Fallen${item.page != null ? ', p. ' + escHtml(String(item.page)) : ''}.</p>`;
  } else if (summary) {
    body.innerHTML = `<p>${escHtml(summary)}</p>`
      + `<p class="trait-text-source">This is the app's summary. The full passage is in ${page ? escHtml(page) : 'the source book'}.</p>`;
  } else {
    body.innerHTML = `<p class="trait-text-source">Nothing is recorded for this trait${page ? ' beyond ' + escHtml(page) : ''}.</p>`;
  }
}

// The cost table lives in js/build-xp.js, which the server needs too (it prices
// Free Build characters for the sheet and the PDF). One copy, so the Advancement
// screen and the Free Build meter cannot drift apart.
function xpCost(traitGroup, currentVal, isAffinitySphere = false) {
  return BuildXP.cost(traitGroup, currentVal, isAffinitySphere);
}

/* ─── API ────────────────────────────────────────────────────── */
const API = {
  async get(id = '') {
    const r = await fetch(`/api/characters${id ? '/' + id : ''}`);
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  async _fail(r) {
    const text = await r.text();
    const err = new Error(text);
    try { err.body = JSON.parse(text); } catch { err.body = null; }
    throw err;
  },
  async create(data) {
    const r = await fetch('/api/characters', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!r.ok) await this._fail(r);
    return r.json();
  },
  async update(id, data) {
    const r = await fetch(`/api/characters/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!r.ok) await this._fail(r);
    return r.json();
  },
  async delete(id) {
    const r = await fetch(`/api/characters/${id}`, { method: 'DELETE' });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
};

// Per-user UI preferences stored in localStorage (persists across logins on this device)
const UiPrefs = {
  _key() { return `m20-ui-prefs-${App.currentUser?.id || 'guest'}`; },
  get(key, defaultVal = null) {
    try {
      const prefs = JSON.parse(localStorage.getItem(this._key()) || '{}');
      return key in prefs ? prefs[key] : defaultVal;
    } catch { return defaultVal; }
  },
  set(key, val) {
    try {
      const k = this._key();
      const prefs = JSON.parse(localStorage.getItem(k) || '{}');
      prefs[key] = val;
      localStorage.setItem(k, JSON.stringify(prefs));
    } catch {}
  },
};

// Abilities that require a specialty from 1 dot (M20 "Well-Skilled Craftsman" p. 279)
const GENERAL_ABILITY_IDS = new Set(['art', 'crafts', 'academics', 'esoterica', 'science']);

// Flat list of all ability definitions (primary + secondary across all categories)
const ALL_ABILITY_DEFS = [
  ...M20.TALENTS, ...M20.SKILLS, ...M20.KNOWLEDGES,
  ...M20.SECONDARY_TALENTS, ...M20.SECONDARY_SKILLS, ...M20.SECONDARY_KNOWLEDGES,
];

// Wonders catalogue cache — loaded lazily from /data/wonders.json
let _wondersData = null;
let _wondersLoadPromise = null;

function getWondersData() { return _wondersData || []; }

// Built-in wonder stat fields (background_cost / arete / quintessence / gnosis) are
// normalised by tools/clean_wonders.py to int | {min,max} | {text} | null; custom
// wonders still carry strings. These two helpers accept every shape.
function wonderStatText(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'object') {
    if (v.text != null) return String(v.text);
    if (v.min != null) return (v.max != null && v.max !== v.min) ? `${v.min}–${v.max}` : String(v.min);
    return '';
  }
  return String(v);
}
function wonderStatNum(v) {
  if (v == null || v === '') return NaN;
  if (typeof v === 'object') return v.min != null ? Number(v.min) : NaN;
  return parseInt(v, 10);
}

function ensureWondersLoaded() {
  if (_wondersData !== null) return Promise.resolve(_wondersData);
  if (!_wondersLoadPromise) {
    _wondersLoadPromise = fetch('/data/wonders.json')
      .then(r => r.json())
      .then(data => { _wondersData = data; return data; })
      .catch(() => { _wondersData = []; return []; });
  }
  return _wondersLoadPromise;
}
// Pre-fetch on script load so it's ready by the time the player reaches Step 3
ensureWondersLoaded();

// ── User custom merits & flaws cache ─────────────────────────────────────────
let _userCustomMFCache = null;   // null = not yet fetched; [] = fetched (may be empty)
let _userCustomMFLoading = null; // pending promise

async function _loadUserCustomMF() {
  if (_userCustomMFCache !== null) return _userCustomMFCache;
  if (_userCustomMFLoading)        return _userCustomMFLoading;
  _userCustomMFLoading = fetch('/api/custom/merits-flaws')
    .then(r => r.ok ? r.json() : { items: [] })
    .then(d => { _userCustomMFCache = d.items || []; _userCustomMFLoading = null; return _userCustomMFCache; })
    .catch(() => { _userCustomMFCache = []; _userCustomMFLoading = null; return _userCustomMFCache; });
  return _userCustomMFLoading;
}
function _invalidateUserCustomMF() { _userCustomMFCache = null; _userCustomMFLoading = null; }
function _getUserCustomMF()        { return _userCustomMFCache || []; }

let _userCustomRotesCache = null;
let _userCustomRotesLoading = null;
async function _loadUserCustomRotes() {
  if (_userCustomRotesCache !== null) return _userCustomRotesCache;
  if (_userCustomRotesLoading)        return _userCustomRotesLoading;
  _userCustomRotesLoading = fetch('/api/custom/rotes')
    .then(r => r.ok ? r.json() : { items: [] })
    .then(d => { _userCustomRotesCache = d.items || []; _userCustomRotesLoading = null; return _userCustomRotesCache; })
    .catch(() => { _userCustomRotesCache = []; _userCustomRotesLoading = null; return _userCustomRotesCache; });
  return _userCustomRotesLoading;
}
function _invalidateUserCustomRotes() { _userCustomRotesCache = null; _userCustomRotesLoading = null; }
function _getUserCustomRotes()        { return _userCustomRotesCache || []; }

let _userCustomBgCache = null;
let _userCustomBgLoading = null;
async function _loadUserCustomBg() {
  if (_userCustomBgCache !== null) return _userCustomBgCache;
  if (_userCustomBgLoading)        return _userCustomBgLoading;
  _userCustomBgLoading = fetch('/api/custom/backgrounds')
    .then(r => r.ok ? r.json() : { items: [] })
    .then(d => { _userCustomBgCache = d.items || []; _userCustomBgLoading = null; return _userCustomBgCache; })
    .catch(() => { _userCustomBgCache = []; _userCustomBgLoading = null; return _userCustomBgCache; });
  return _userCustomBgLoading;
}
function _invalidateUserCustomBg() { _userCustomBgCache = null; _userCustomBgLoading = null; }
function _getUserCustomBg()        { return _userCustomBgCache || []; }

let _userCustomWondersCache = null;
let _userCustomWondersLoading = null;
async function _loadUserCustomWonders() {
  if (_userCustomWondersCache !== null) return _userCustomWondersCache;
  if (_userCustomWondersLoading)        return _userCustomWondersLoading;
  _userCustomWondersLoading = fetch('/api/custom/wonders')
    .then(r => r.ok ? r.json() : { items: [] })
    .then(d => { _userCustomWondersCache = d.items || []; _userCustomWondersLoading = null; return _userCustomWondersCache; })
    .catch(() => { _userCustomWondersCache = []; _userCustomWondersLoading = null; return _userCustomWondersCache; });
  return _userCustomWondersLoading;
}
function _invalidateUserCustomWonders() { _userCustomWondersCache = null; _userCustomWondersLoading = null; }
function _getUserCustomWonders()        { return _userCustomWondersCache || []; }

// Normalize a custom wonder (user or chronicle) into the shape used by the wonder picker.
// Built-in wonders have: name, source_book, source_page, background_cost, arete, quintessence, gnosis, description.
// Customs have: name, description, level — we map level → background_cost and tag the source.
function _normalizeCustomWonder(item, sourceLabel) {
  return {
    name: item.name,
    source_book: sourceLabel,
    source_page: '',
    background_cost: String(item.level || 1),
    arete: '',
    quintessence: '',
    gnosis: '',
    description: item.description || '',
    _custom: true,
    _customSource: sourceLabel,
  };
}

// Combined wonder catalogue: built-ins + user's custom wonders + chronicle custom wonders
// from every chronicle the caller's characters belong to. Custom entries are tagged
// so the picker can render a "Custom" badge and the source label can be shown.
function getMergedWonders() {
  const builtins = getWondersData();
  const userCustoms = _getUserCustomWonders().map(w => _normalizeCustomWonder(w, 'Custom'));
  const chronCustoms = [];
  _getChronicleCustom().forEach(chron => {
    (chron.wonders || []).forEach(w => {
      chronCustoms.push(_normalizeCustomWonder(w, `Custom · ${chron.name}`));
    });
  });
  return [...builtins, ...userCustoms, ...chronCustoms];
}

// Chronicle-level custom content (visible to all chronicle members)
let _chronicleCustomCache = null;
let _chronicleCustomLoading = null;
async function _loadChronicleCustom() {
  if (_chronicleCustomCache !== null) return _chronicleCustomCache;
  if (_chronicleCustomLoading)        return _chronicleCustomLoading;
  _chronicleCustomLoading = fetch('/api/chronicles/custom/member-content')
    .then(r => r.ok ? r.json() : { chronicles: [] })
    .then(d => { _chronicleCustomCache = d.chronicles || []; _chronicleCustomLoading = null; return _chronicleCustomCache; })
    .catch(() => { _chronicleCustomCache = []; _chronicleCustomLoading = null; return _chronicleCustomCache; });
  return _chronicleCustomLoading;
}
function _invalidateChronicleCustom() { _chronicleCustomCache = null; _chronicleCustomLoading = null; }
function _getChronicleCustom()        { return _chronicleCustomCache || []; }

/* ═══════════════════════════════════════════════════════════════
   APP — Page routing & roster
   ═══════════════════════════════════════════════════════════════ */
const App = {
  currentCharId: null,
  currentUser: null,
  _popping: false,

  setUser(user) {
    this.currentUser = user;
    if (window.WizardEgg) WizardEgg.refresh();
    const isGuest = user.role === 'guest';
    if (!isGuest) { _loadUserCustomMF(); _loadUserCustomRotes(); _loadUserCustomBg(); _loadUserCustomWonders(); _loadChronicleCustom(); } // pre-warm caches
    $('#user-name').textContent = isGuest ? 'Guest' : user.username;
    $('#user-info').style.display = 'flex';
    $('#nav-dashboard').style.display = '';
    $('#nav-logout').style.display = '';
    $('#nav-grimoire').style.display  = isGuest ? 'none' : '';
    $('#nav-codex-panel').style.display = isGuest ? 'none' : '';
    if (!isGuest && typeof CodexPanel !== 'undefined') CodexPanel.init();
    $('#nav-settings').style.display  = isGuest ? 'none' : '';
    $('#nav-feedback').style.display  = isGuest ? 'none' : '';
    if (user.role === 'admin') {
      $('#nav-admin').style.display = '';
      $('#admin-badge').style.display = 'inline';
    } else {
      $('#nav-admin').style.display = 'none';
      $('#admin-badge').style.display = 'none';
    }
    // Show/hide guest banner
    const banner = $('#guest-banner');
    if (banner) banner.style.display = isGuest ? 'flex' : 'none';
    // Apply user's saved theme preference (UiPrefs key uses currentUser.id, set before calling)
    const savedTheme = UiPrefs.get('theme', null);
    if (savedTheme) {
      this.applyTheme(savedTheme);
    } else {
      // No per-user pref — keep whatever the device-level m20-theme is
      const current = document.documentElement.getAttribute('data-theme');
      this._updateThemeBtn(current === 'light' ? 'light' : 'dark');
    }
  },

  clearUser() {
    this.currentUser = null;
    if (window.WizardEgg) setTimeout(() => WizardEgg.refresh(), 300);
    _invalidateUserCustomMF();
    _invalidateUserCustomRotes();
    _invalidateUserCustomBg();
    _invalidateChronicleCustom();
    $('#user-info').style.display = 'none';
    if (typeof CodexPanel !== 'undefined' && CodexPanel.isOpen()) CodexPanel.close();
    ['nav-dashboard','nav-admin','nav-logout','nav-grimoire','nav-codex-panel','nav-settings','nav-feedback'].forEach(id => {
      $(`#${id}`).style.display = 'none';
    });
    $('#admin-badge').style.display = 'none';
    const banner = $('#guest-banner');
    if (banner) banner.style.display = 'none';
  },

  applyTheme(theme) {
    if (theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try { localStorage.setItem('m20-theme', theme || 'dark'); } catch(e) {}
    this._updateThemeBtn(theme);
  },

  toggleHamburger(e) {
    e?.stopPropagation();
    const open = $('#nav-hamburger-menu')?.classList.toggle('open');
    $('#btn-hamburger')?.setAttribute('aria-expanded', String(!!open));
  },

  closeHamburger() {
    $('#nav-hamburger-menu')?.classList.remove('open');
    $('#btn-hamburger')?.setAttribute('aria-expanded', 'false');
  },

  /* Guest banner at ≤600px is one truncated line; "more" expands it. */
  toggleGuestBanner() {
    const banner = $('#guest-banner');
    if (!banner) return;
    const open = banner.classList.toggle('expanded');
    const btn = $('.guest-banner-more', banner);
    if (btn) {
      btn.textContent = open ? 'less' : 'more';
      btn.setAttribute('aria-expanded', String(open));
    }
  },

  /* At ≤600px the user line and the Home / Admin / Grimoire buttons live at the
     top of the hamburger menu; on wider screens they sit in the header. The
     elements keep their ids, so setUser/clearUser's show/hide is unchanged. */
  _navMq: null,
  layoutHeaderNav() {
    const nav  = $('.header-nav');
    const slot = $('#nav-hamburger-primary');
    const themeBtn = $('#btn-theme');
    if (!nav || !slot || !this._navMq) return;
    const small = this._navMq.matches;
    ['user-info', 'nav-dashboard', 'nav-admin', 'nav-grimoire'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (small) {
        if (el.parentNode !== slot) slot.appendChild(el);
        if (el.tagName === 'BUTTON') el.classList.add('hamburger-item');
      } else {
        if (el.parentNode === slot) nav.insertBefore(el, themeBtn);
        el.classList.remove('hamburger-item');
      }
    });
  },
  initHeaderNav() {
    this._navMq = window.matchMedia('(max-width: 900px)');
    const onChange = () => this.layoutHeaderNav();
    if (this._navMq.addEventListener) this._navMq.addEventListener('change', onChange);
    else this._navMq.addListener(onChange);
    // a moved nav button closes the menu like the built-in items do
    $('#nav-hamburger-primary')?.addEventListener('click', e => {
      if (e.target.closest('button')) this.closeHamburger();
    });
    this.layoutHeaderNav();
  },

  toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'light' ? 'dark' : 'light';
    this.applyTheme(next);
    // Persist per-user if logged in
    if (this.currentUser) UiPrefs.set('theme', next);
  },

  _updateThemeBtn(theme) {
    const btn = $('#btn-theme');
    if (!btn) return;
    if (theme === 'light') {
      btn.textContent = '☀\uFE0E';
      btn.title = 'Switch to dark mode';
    } else {
      btn.textContent = '☽';
      btn.title = 'Switch to light mode';
    }
    btn.setAttribute('aria-label', btn.title);
  },

  _recentShowAll: false,

  // ── Favorites management (localStorage) ─────────────────────────────────
  getFavorites() {
    try { return JSON.parse(localStorage.getItem('sanctum_favorites') || '[]'); } catch { return []; }
  },
  isFavorite(id) { return this.getFavorites().includes(id); },
  toggleFavorite(id) {
    const favs = this.getFavorites();
    const idx  = favs.indexOf(id);
    if (idx >= 0) favs.splice(idx, 1); else favs.unshift(id);
    localStorage.setItem('sanctum_favorites', JSON.stringify(favs.slice(0, 8)));
  },

  // ── Navigate straight to Advancement for a character ────────────────────
  async openAdvancement(charId) {
    try {
      const char = await API.get(charId);
      Sheet.render(char, []);
      Sheet.renderToolbar('owner');
      this.showPage('sheet');
      this.trackRecentView(charId);
      Advancement.show(char);
    } catch { toast('Failed to open character.', 'error'); }
  },

  // ── Dashboard ────────────────────────────────────────────────────────────
  async showDashboard() {
    this.showPage('dashboard');
    const isGuest = this.currentUser?.role === 'guest';
    const root    = $('#dashboard-root');
    if (!root) return;

    const hour = new Date().getHours();
    const salutation = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const username   = isGuest ? 'Traveler' : escHtml(this.currentUser?.username || 'Mage');
    const isAdmin    = this.currentUser?.role === 'admin';

    const quotes = [
      '"Every mage has a story. Every story begins with a choice."',
      '"The Awakening is not an event — it is a way of seeing."',
      '"Reality is not what it seems, and you know this better than most."',
      '"Magic is the art of changing consciousness at will."',
      '"Do what thou wilt shall be the whole of the Law."',
    ];
    const quote = quotes[Math.floor(Date.now() / 86400000) % quotes.length];

    root.innerHTML = `
      <!-- ── Welcome band ── -->
      <div class="dash-welcome">
        <div class="dash-welcome-glyph">☽✦☾</div>
        <div class="dash-welcome-text">
          <h2 class="dash-greeting">${salutation}, ${username}</h2>
          <p class="dash-flavor">${quote}</p>
        </div>
      </div>

      <!-- ── Attention strip (populated async) ── -->
      <div id="dash-attention" class="dash-attention-strip" style="display:none"></div>
      <div id="dash-offers" class="dash-offers" hidden></div>

      <!-- ── Navigation hub ── -->
      <nav class="dash-nav-hub">
        <button class="dash-nav-tile dash-nav-tile-accent" onclick="App.startNewCharacter()">
          <span class="dash-nav-icon">✦</span>
          <span class="dash-nav-label">New Character</span>
          <span class="dash-nav-sub">Begin the Awakening</span>
        </button>
        <button class="dash-nav-tile" onclick="App.showRoster()">
          <span class="dash-nav-icon">⛧</span>
          <span class="dash-nav-label">Characters</span>
          <span class="dash-nav-sub">All your mages</span>
        </button>
        ${!isGuest ? `<button class="dash-nav-tile" onclick="document.getElementById('dash-chronicles-section')?.scrollIntoView({behavior:'smooth'})">
          <span class="dash-nav-icon">⚝</span>
          <span class="dash-nav-label">Chronicles</span>
          <span class="dash-nav-sub">Your ongoing stories</span>
        </button>` : ''}
        ${!isGuest ? `<button class="dash-nav-tile" onclick="NpcUI.showLibrary()">
          <span class="dash-nav-icon" aria-hidden="true">☿</span>
          <span class="dash-nav-label">NPCs</span>
          <span class="dash-nav-sub">Allies, foes &amp; monsters</span>
        </button>` : ''}
        ${!isGuest ? `<button class="dash-nav-tile" onclick="App.showEncyclopedia()">
          <span class="dash-nav-icon">☽</span>
          <span class="dash-nav-label">Encyclopedia</span>
          <span class="dash-nav-sub">Traits, rotes &amp; lore</span>
        </button>` : ''}
      </nav>

      <!-- ── Pinned favorites (hidden until something is pinned) ── -->
      ${!isGuest ? `
      <div class="dash-section" id="dash-pinned-section" hidden>
        <div class="dash-section-header">
          <span class="dash-section-title"><span class="dash-title-star">★</span> Pinned</span>
        </div>
        <div class="dash-pinned-rail" id="dash-pinned-rail">
          <div class="dash-loading-inline">Loading…</div>
        </div>
      </div>` : ''}

      <!-- ── Recent characters ── -->
      <div class="dash-section">
        <div class="dash-section-header">
          <span class="dash-section-title">Recent characters${!isGuest ? ' <span class="dash-section-hint">★ pins one to the top</span>' : ''}</span>
          <div class="dash-section-actions">
            ${isAdmin ? `
              <button id="btn-recent-mine" class="btn-sm ${this._recentShowAll ? 'btn-ghost' : 'btn-secondary'}"
                onclick="App._recentShowAll=false;App._loadDashboardRecent()">Mine</button>
              <button id="btn-recent-all" class="btn-sm ${this._recentShowAll ? 'btn-secondary' : 'btn-ghost'}"
                onclick="App._recentShowAll=true;App._loadDashboardRecent()">All Users</button>
            ` : ''}
            <button class="btn-ghost btn-sm" onclick="App.showRoster()">All Characters →</button>
          </div>
        </div>
        <div id="dash-recent-chars" class="dash-recent-rail">
          <div class="dash-loading-inline">Loading…</div>
        </div>
      </div>

      <!-- ── Chronicles ── -->
      ${!isGuest ? `
      ${Worlds.sectionHTML()}
      <div class="dash-section" id="dash-playing-section">
        <div class="dash-section-header">
          <span class="dash-section-title">Chronicles I play in</span>
          <div class="dash-section-actions">
            <button class="btn-ghost btn-sm" id="btn-join-chronicle" onclick="App.showJoinChronicle()">Join with a code</button>
          </div>
        </div>
        <div id="dashboard-playing-list">
          <div class="dash-loading-inline">Loading…</div>
        </div>
      </div>
      <div class="dash-section" id="dash-chronicles-section">
        <div class="dash-section-header">
          <span class="dash-section-title">Chronicles I run</span>
          <div class="dash-section-actions">
            <button class="btn-ghost btn-sm" onclick="Chronicle.showCreate()">+ New Chronicle</button>
          </div>
        </div>
        <div id="dashboard-chronicle-list">
          <div class="dash-loading-inline">Loading…</div>
        </div>
      </div>
      <div class="dash-section" id="dash-settings-section">
        <div class="dash-section-header">
          <span class="dash-section-title">Living settings</span>
          <div class="dash-section-actions">
            <button class="btn-ghost btn-sm" id="btn-import-setting" onclick="SettingUI.pickImport()" title="Make a new setting from an exported file">Import</button>
            <button class="btn-ghost btn-sm" id="btn-new-setting" onclick="SettingUI.showCreate()">+ New Setting</button>
          </div>
        </div>
        <div id="dashboard-setting-list">
          <div class="dash-loading-inline">Loading…</div>
        </div>
      </div>` : ''}
    `;

    // Load all sections in parallel
    await Promise.all([
      this._loadDashboardRecent(),
      !isGuest ? this._loadDashboardFavorites() : Promise.resolve(),
      !isGuest ? Chronicle.loadDashboard()       : Promise.resolve(),
      !isGuest ? Chronicle.loadPlaying()         : Promise.resolve(),
      !isGuest ? SettingUI.loadDashboard()       : Promise.resolve(),
      !isGuest ? this._loadDashboardAttention()  : Promise.resolve(),
      !isGuest ? Transfers.loadDashboard()       : Promise.resolve(),
      !isGuest ? Worlds.loadDashboard()          : Promise.resolve(),
    ]);
  },

  async _loadDashboardRecent() {
    const grid = $('#dash-recent-chars');
    if (!grid) return;

    // Update admin toggle button states
    $('#btn-recent-mine')?.classList.toggle('btn-secondary', !this._recentShowAll);
    $('#btn-recent-mine')?.classList.toggle('btn-ghost',      this._recentShowAll);
    $('#btn-recent-all')?.classList.toggle('btn-secondary',   this._recentShowAll);
    $('#btn-recent-all')?.classList.toggle('btn-ghost',      !this._recentShowAll);

    try {
      let url;
      if (this._recentShowAll && this.currentUser?.role === 'admin') {
        url = '/api/characters/recent/all';
      } else {
        url = '/api/characters/recent?limit=8';
      }
      const r = await fetch(url);
      if (!r.ok) throw new Error();
      const chars = await r.json();

      if (!Array.isArray(chars) || chars.length === 0) {
        grid.innerHTML = `
          <div class="dash-empty-state">
            <div class="empty-sigil">☽✦☾</div>
            <p>No mages yet walk these pages.</p>
            <button class="btn-primary" style="margin-top:0.75rem" onclick="App.startNewCharacter()">Create your first mage</button>
          </div>`;
      } else {
        grid.innerHTML = chars.map(c => this._dashCompactTile(c)).join('');
      }
    } catch {
      grid.innerHTML = '<p class="dash-error">Failed to load characters.</p>';
    }
  },

  async _loadDashboardFavorites() {
    const rail = $('#dash-pinned-rail');
    if (!rail) return;
    const favIds = this.getFavorites();
    const section = $('#dash-pinned-section');
    if (section) section.hidden = !favIds.length;
    if (!favIds.length) { rail.innerHTML = ''; return; }
    try {
      const r = await fetch(`/api/characters/recent?ids=${favIds.slice(0, 8).join(',')}`);
      if (!r.ok) throw new Error();
      const chars = await r.json();
      if (!chars.length) {
        localStorage.setItem('sanctum_favorites', '[]');
        if (section) section.hidden = true;
        return;
      }
      const byId = Object.fromEntries(chars.map(c => [c.id, c]));
      // Pinned section uses full cards (no Delete button) so players can act on them directly
      rail.innerHTML = favIds.map(id => byId[id]).filter(Boolean).map(c => this.renderCard(c, false, true)).join('');
    } catch {
      rail.innerHTML = '<div class="dash-pinned-empty">Failed to load pinned characters.</div>';
    }
  },

  _dashCompactTile(c) {
    const tradition = charAffiliationLabel(c);
    const isFav     = this.isFavorite(c.id);
    return `
      <div class="dash-compact-tile" onclick="App.viewCharacter(${c.id})" title="${escHtml(c.name)}">
        <button class="dash-compact-fav${isFav ? ' char-fav-active' : ''}" data-id="${c.id}"
          title="${isFav ? 'Unpin' : 'Pin to dashboard'}"
          onclick="event.stopPropagation();App._cardToggleFav(this,${c.id})">★</button>
        <div class="dash-compact-name">${escHtml(c.name)}${c.is_draft ? ' <span class="card-draft-badge">draft</span>' : ''}</div>
        <div class="dash-compact-tradition">${escHtml(tradition)}</div>
        ${c.concept ? `<div class="dash-compact-concept">${escHtml(c.concept)}</div>` : ''}
        <div class="dash-compact-stats">${c.character_type === 'vampire' ? `Humanity ${c.humanity || 0}` : c.character_type === 'mortal' || c.character_type === 'sorcerer' ? '' : `Arete ${c.arete || 1}`}${c.character_type === 'mortal' || c.character_type === 'sorcerer' ? '' : ' &nbsp;·&nbsp; '}WP ${c.willpower || 5}</div>
      </div>`;
  },

  async _loadDashboardAttention() {
    const strip = $('#dash-attention');
    if (!strip) return;
    try {
      const r = await fetch('/api/characters/attention-summary');
      if (!r.ok) return;
      const items = await r.json();
      if (!items.length) return;

      const chips = items.flatMap(item => {
        const out = [];
        if (item.xp_remaining > 0) {
          out.push(`<button class="dash-attn-chip dash-attn-chip-xp" onclick="App.openAdvancement(${item.id})">
            <span class="dash-attn-chip-icon">✦</span>
            <span><strong>${escHtml(item.name)}</strong> &mdash; ${item.xp_remaining} XP to spend</span>
          </button>`);
        }
        if (item.has_pending_xp_review) {
          out.push(`<button class="dash-attn-chip dash-attn-chip-pending" onclick="App.openAdvancement(${item.id})">
            <span class="dash-attn-chip-icon">⧗</span>
            <span><strong>${escHtml(item.name)}</strong> &mdash; XP awaiting review</span>
          </button>`);
        }
        return out;
      }).join('');

      if (chips) {
        strip.innerHTML = `
          <div class="dash-attn-label">Needs Attention</div>
          <div class="dash-attn-chips">${chips}</div>`;
        strip.style.display = 'flex';
      }
    } catch {}
  },

  async showAdmin() {
    if (this.currentUser?.role !== 'admin') return;
    this.showPage('admin');
    const content = $('#admin-content');
    content.innerHTML = '<p style="color:var(--text-faint);font-style:italic;padding:2rem 1rem">Loading…</p>';
    try {
      const [statsRes, usersRes] = await Promise.all([
        fetch('/api/admin/stats'),
        fetch('/api/admin/users'),
      ]);
      if (!statsRes.ok || !usersRes.ok) throw new Error('Access denied');
      const stats = await statsRes.json();
      const { users, purged, guest_count } = await usersRes.json();
      this._adminUsers = users;
      this._adminGuestCount = guest_count ?? 0;
      const a = stats.activity;
      const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      const card = (num, label, sub = '') => `
          <div class="admin-stat-card">
            <div class="admin-stat-num">${num}</div>
            <div class="admin-stat-label">${label}</div>
            ${sub ? `<div class="admin-stat-sub">${sub}</div>` : ''}
          </div>`;

      content.innerHTML = `
        ${purged > 0 ? `<div class="admin-purge-notice">♻ Auto-purged ${purged} ghost account${purged > 1 ? 's' : ''} (≤1 login, 0 characters, &gt;30 days old).</div>` : ''}

        <div class="admin-dash-header">
          <h2 class="admin-dash-title">Overview</h2>
          <span class="admin-dash-actions">
            <button class="btn-secondary" onclick="App.showAdminWizard()">✶ Wizard Messages</button>
            <button class="btn-secondary" onclick="App.showAdminUsers()"><span class="sym">⚙\uFE0E</span> User Management →</button>
          </span>
        </div>

        <!-- Stat cards: activity first, totals second -->
        <div class="admin-stat-cards admin-stat-cards-6${stats.worlds ? ' admin-stat-cards-8' : ''}">
          ${card(a.active_today, 'Active today', a.guests_today ? `+ ${plural(a.guests_today, 'guest')}` : 'signed-in users')}
          ${card(a.active_7d, 'Active · 7 days', `${a.avg_7d} per day`)}
          ${card(a.active_30d, 'Active · 30 days', `${a.avg_30d} per day`)}
          ${card(stats.totals.users, 'Total users', `+${a.new_users_30d} in 30 days`)}
          ${card(stats.totals.characters, 'Characters', `+${a.new_characters_30d} in 30 days`)}
          ${card(stats.totals.chronicles, 'Chronicles', `${a.active_chronicles} active`)}
          ${stats.worlds ? card(stats.totals.worlds, 'Worlds', `${stats.worlds.active} active · ${plural(stats.worlds.members, 'member')} · ${plural(stats.worlds.chronicles, 'chronicle')}`) : ''}
          ${stats.settings ? card(stats.totals.settings, 'Settings', `${stats.settings.in_play} in play${stats.settings.archived ? ` · ${stats.settings.archived} archived` : ''} · +${stats.settings.new_30d} in 30 days${stats.settings.personal ? `<br>${plural(stats.settings.personal, 'personal Web')}` : ''}`) : ''}
        </div>

        <!-- Daily activity chart -->
        <div class="admin-chart-wrap">
          <div class="admin-chart-title">
            Daily active users — last 30 days
            <span class="admin-chart-legend">
              <span class="legend-dot legend-users"></span>Signed-in users
              <span class="legend-dot legend-guests"></span>Guests
              <span class="legend-dot legend-chars"></span>New sign-ups
            </span>
          </div>
          <div class="admin-chart-svg-wrap">
            ${this._drawActivityChart(a)}
          </div>
          ${a.tracking_note ? `<div class="admin-chart-note">${escHtml(a.tracking_note)}</div>` : ''}
        </div>

        <!-- Recent activity columns -->
        <div class="admin-recent-cols">
          <div class="admin-recent-col">
            <div class="admin-recent-title">Recently Signed In</div>
            ${stats.recent_users.length === 0
              ? '<p class="admin-recent-empty">No sign-ins recorded yet.</p>'
              : stats.recent_users.map(u => `
                <div class="admin-recent-row">
                  <div class="admin-recent-main">
                    <span class="admin-recent-name">${escHtml(u.username)}</span>
                    <span class="admin-recent-meta">${u.character_count} char${u.character_count !== 1 ? 's' : ''}</span>
                  </div>
                  <span class="admin-recent-date">${formatDateTime(u.last_login)}</span>
                </div>`).join('')
            }
          </div>
          <div class="admin-recent-col">
            <div class="admin-recent-title">Recently Edited Characters</div>
            ${stats.recent_chars.length === 0
              ? '<p class="admin-recent-empty">No characters yet.</p>'
              : stats.recent_chars.map(c => `
                <div class="admin-recent-row">
                  <div class="admin-recent-main">
                    <span class="admin-recent-name">${escHtml(c.name)}</span>
                    <span class="admin-recent-meta">${escHtml(charAffiliationLabel(c))}${c.owner_username ? ' · ' + escHtml(c.owner_username) : ''}</span>
                  </div>
                  <span class="admin-recent-date">${formatDate(c.updated_at)}</span>
                </div>`).join('')
            }
          </div>
        </div>`;

    } catch (err) {
      content.innerHTML = `<p style="color:var(--crimson);padding:1rem">Failed to load admin stats: ${err.message}</p>`;
    }
  },

  // Bar chart of unique signed-in users per day (guests stacked on top, dimmer),
  // with new sign-ups as a dotted line. Hovering a day shows exact numbers.
  _drawActivityChart(a) {
    const days = a.days || [];
    const n = days.length;
    if (!n) return '<p class="admin-recent-empty">No activity data yet.</p>';
    const W = 600, H = 190;
    const PAD = { top: 14, right: 12, bottom: 30, left: 30 };
    const pw = W - PAD.left - PAD.right;
    const ph = H - PAD.top - PAD.bottom;
    const maxVal = Math.max(1, ...days.map(d => d.users + d.guests), ...days.map(d => d.new_users));
    const yMax = maxVal <= 5 ? 5 : maxVal <= 10 ? 10 : Math.ceil(maxVal / 5) * 5;
    const slot = pw / n;
    const barW = Math.max(3, slot * 0.62);
    const x0 = i => PAD.left + i * slot + (slot - barW) / 2;
    const xc = i => PAD.left + i * slot + slot / 2;
    const yPos = v => PAD.top + ph - (v / yMax) * ph;

    let grid = '';
    const ticks = yMax <= 5 ? yMax : 5;
    for (let t = 0; t <= ticks; t++) {
      const v = Math.round((yMax / ticks) * t);
      const y = yPos(v);
      grid += `<line x1="${PAD.left}" y1="${y}" x2="${W - PAD.right}" y2="${y}"
        stroke="${t === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.06)'}" stroke-width="${t === 0 ? 1.5 : 1}" />
        <text x="${PAD.left - 5}" y="${y + 3.5}" text-anchor="end" fill="rgba(200,188,168,0.5)" font-size="9">${v}</text>`;
    }

    let bars = '';
    days.forEach((d, i) => {
      const tip = `${d.label}: ${d.users} user${d.users === 1 ? '' : 's'}` +
        (d.guests ? `, ${d.guests} guest${d.guests === 1 ? '' : 's'}` : '') +
        (d.new_users ? `, ${d.new_users} new sign-up${d.new_users === 1 ? '' : 's'}` : '') +
        (d.new_characters ? `, ${d.new_characters} new character${d.new_characters === 1 ? '' : 's'}` : '') +
        (d.tracked ? '' : ' (visits not tracked yet)');
      const uTop = yPos(d.users), gTop = yPos(d.users + d.guests), base = yPos(0);
      bars += `<g class="admin-bar-group">
        <title>${escHtml(tip)}</title>
        <rect x="${x0(i)}" y="${PAD.top}" width="${barW}" height="${ph}" fill="transparent" />
        ${d.tracked
          ? `<rect x="${x0(i)}" y="${uTop}" width="${barW}" height="${Math.max(0, base - uTop)}" fill="#e8c96a" rx="1.5" />
             ${d.guests ? `<rect x="${x0(i)}" y="${gTop}" width="${barW}" height="${Math.max(0, uTop - gTop)}" fill="#8a8aa0" rx="1.5" opacity="0.8" />` : ''}`
          : `<rect x="${x0(i)}" y="${PAD.top}" width="${barW}" height="${ph}" fill="rgba(255,255,255,0.025)" />`}
      </g>`;
    });

    const signupPts = days.map((d, i) => `${xc(i)},${yPos(d.new_users)}`).join(' ');
    const signupDots = days.map((d, i) => d.new_users
      ? `<circle cx="${xc(i)}" cy="${yPos(d.new_users)}" r="2.6" fill="#a07ee0" />` : '').join('');

    let xLabels = '';
    days.forEach((d, i) => {
      const last = i === n - 1;
      if (i % 7 === (n - 1) % 7 || last) {
        xLabels += `<text x="${xc(i)}" y="${H - PAD.bottom + 14}" text-anchor="middle"
          fill="rgba(200,188,168,0.55)" font-size="9">${last ? 'Today' : d.label}</text>`;
      }
    });

    return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="admin-activity-chart"
      style="width:100%;height:auto;display:block;overflow:visible">
      ${grid}
      ${bars}
      <polyline points="${signupPts}" fill="none" stroke="#a07ee0" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.8" />
      ${signupDots}
      ${xLabels}
    </svg>`;
  },

  // ── Wizard Darrell messages ────────────────────────────────────────────────
  async showAdminWizard() {
    if (this.currentUser?.role !== 'admin') return;
    this.showPage('admin');
    const content = $('#admin-content');
    if (!content) return;
    let data;
    try {
      const r = await fetch('/api/admin/wizard-messages');
      if (!r.ok) throw new Error('Access denied');
      data = await r.json();
    } catch (err) {
      content.innerHTML = `<p style="color:var(--crimson);padding:1rem">Failed to load messages: ${escHtml(err.message)}</p>`;
      return;
    }
    const max = data.max || 200;
    // 'general' is what every row written before categories existed reports.
    const CATS = [
      ['general',   'General',   'Said in both modes'],
      ['corrupted', 'Corrupted', 'Only in a Nephandi creator or sheet'],
      ['pure',      'Pure',      'Never in a Nephandi creator or sheet'],
    ];
    // No .form-input here: style.css gives select{width:100%}, which inside a
    // flex row resolves against the whole row and, with flex-shrink 0, left no
    // space for the textarea at all. .wiz-cat sets width:auto to undo it.
    const catSelect = (cls, sel) => `<select class="${cls}" aria-label="When Darrell says this">` +
      CATS.map(([v, label, hint]) => `<option value="${v}" title="${hint}"${v === (sel || 'general') ? ' selected' : ''}>${label}</option>`).join('') +
      `</select>`;
    const counts = CATS.map(([v, label]) => `${data.messages.filter(m => (m.category || 'general') === v).length} ${label.toLowerCase()}`).join(' · ');
    const rows = data.messages.map(m => `
      <div class="wiz-msg wiz-cat-${escHtml(m.category || 'general')} ${m.enabled ? '' : 'wiz-msg-off'}" data-id="${m.id}">
        <label class="wiz-msg-on" title="Show this message"><input type="checkbox" class="wiz-enabled" ${m.enabled ? 'checked' : ''} /></label>
        <textarea class="form-input wiz-text" rows="2" maxlength="${max}" aria-label="Message text">${escHtml(m.text)}</textarea>
        <div class="wiz-msg-actions">
          <button class="btn-primary btn-sm wiz-save" disabled>Save</button>
          <button class="btn-danger btn-sm wiz-del">Delete</button>
          ${catSelect('wiz-cat', m.category)}
          <span class="wiz-count" data-for="${m.id}">${m.text.length}/${max}</span>
        </div>
      </div>`).join('');
    content.innerHTML = `
      <div class="admin-dash-header">
        <button class="btn-ghost" onclick="App.showAdmin()">← Overview</button>
        <h2 class="admin-dash-title" style="margin:0">Wizard Darrell <span class="admin-result-count">${data.messages.length} message${data.messages.length === 1 ? '' : 's'}</span></h2>
      </div>
      <p class="settings-hint">Darrell slides in from the bottom-left corner and says one of these at random. Untick a message to keep it without showing it. Users can switch Darrell off entirely in their Settings.</p>
      <p class="settings-hint"><strong>General</strong> lines are said in both modes. <strong>Corrupted</strong> lines are said only while a Nephandi creator or character sheet is on screen — where Darrell himself is corrupted and his words melt. <strong>Pure</strong> lines are never said there. <span class="admin-result-count">${counts}</span></p>
      <div class="wiz-add">
        <textarea id="wiz-new" class="form-input wiz-text" rows="3" maxlength="${max}" placeholder="A new thing for Darrell to say…"></textarea>
        <div class="wiz-add-foot">
          ${catSelect('wiz-cat-new', 'general')}
          <span class="wiz-count" id="wiz-new-count">0/${max}</span>
          <button class="btn-primary" id="wiz-add-btn">Add message</button>
        </div>
      </div>
      <div class="wiz-list" id="wiz-list">${rows || '<p class="practice-empty-hint">No messages yet. Darrell will arrive silently.</p>'}</div>`;

    const api = async (url, method, body) => {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Request failed');
      return j;
    };
    const newTa = $('#wiz-new'), newCount = $('#wiz-new-count');
    newTa.addEventListener('input', () => {
      newCount.textContent = `${newTa.value.length}/${max}`;
      newCount.classList.toggle('wiz-count-full', newTa.value.length >= max);
    });
    $('#wiz-add-btn').addEventListener('click', async () => {
      const text = $('#wiz-new').value.trim();
      if (!text) { toast('Write a message first.', 'error'); return; }
      const category = $('.wiz-cat-new')?.value || 'general';
      try { await api('/api/admin/wizard-messages', 'POST', { text, category }); toast('Message added.'); WizardEgg?.refresh(); await this.showAdminWizard(); }
      catch (e) { toast(e.message, 'error'); }
    });
    $$('#wiz-list .wiz-msg').forEach(row => {
      const id = row.dataset.id, ta = row.querySelector('.wiz-text'), save = row.querySelector('.wiz-save'), orig = ta.value;
      const count = row.querySelector('.wiz-count');
      ta.addEventListener('input', () => {
        save.disabled = !ta.value.trim() || ta.value.trim() === orig;
        count.textContent = `${ta.value.length}/${max}`;
        count.classList.toggle('wiz-count-full', ta.value.length >= max);
      });
      save.addEventListener('click', async () => {
        try { await api(`/api/admin/wizard-messages/${id}`, 'PUT', { text: ta.value }); toast('Message saved.'); WizardEgg?.refresh(); await this.showAdminWizard(); }
        catch (e) { toast(e.message, 'error'); }
      });
      row.querySelector('.wiz-enabled').addEventListener('change', async e => {
        try { await api(`/api/admin/wizard-messages/${id}`, 'PUT', { enabled: e.target.checked }); row.classList.toggle('wiz-msg-off', !e.target.checked); WizardEgg?.refresh(); }
        catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'error'); }
      });
      const cat = row.querySelector('.wiz-cat');
      let catWas = cat.value;
      cat.addEventListener('change', async e => {
        try {
          await api(`/api/admin/wizard-messages/${id}`, 'PUT', { category: e.target.value });
          row.className = row.className.replace(/wiz-cat-\w+/, `wiz-cat-${e.target.value}`);
          catWas = e.target.value;
          WizardEgg?.refresh();
        } catch (err) { e.target.value = catWas; toast(err.message, 'error'); }
      });
      row.querySelector('.wiz-del').addEventListener('click', () => {
        $('#modal-title').textContent = 'Delete message';
        $('#modal-body').innerHTML = `<p>Delete this message for good?</p><p style="font-style:italic;color:var(--text-dim)">${escHtml(orig)}</p>`;
        const btn = $('#modal-confirm'); btn.textContent = 'Delete'; btn.disabled = false;
        btn.onclick = async () => {
          try { await api(`/api/admin/wizard-messages/${id}`, 'DELETE'); this.closeModal(); toast('Message deleted.'); WizardEgg?.refresh(); await this.showAdminWizard(); }
          catch (e) { toast(e.message, 'error'); }
        };
        $('#modal-overlay').style.display = 'flex';
      });
    });
  },

  // ── User management ─────────────────────────────────────────────────────────
  // Sort keys for the user table: [accessor, default direction]
  _adminSortKeys: {
    username:   [u => u.username.toLowerCase(), 'asc'],
    role:       [u => ({ admin: 0, awakened: 1, user: 2 })[u.role] ?? 3, 'asc'],
    chars:      [u => u.active_character_count ?? u.character_count ?? 0, 'desc'],
    chrons:     [u => u.active_chronicle_count ?? u.chronicle_count ?? 0, 'desc'],
    last_login: [u => u.last_login ? new Date(normalizeTs(u.last_login)).getTime() : -1, 'desc'],
    logins:     [u => u.login_count ?? 0, 'desc'],
    created:    [u => new Date(normalizeTs(u.created_at)).getTime(), 'desc'],
    status:     [u => u.is_active ? 0 : 1, 'asc'],
  },

  async showAdminUsers() {
    if (this.currentUser?.role !== 'admin') return;
    this.showPage('admin');
    const content = $('#admin-content');
    if (!content) return;

    // Always fetch fresh so guest count and user list are current
    try {
      const r = await fetch('/api/admin/users');
      if (!r.ok) throw new Error('Access denied');
      const { users, purged, guest_count } = await r.json();
      this._adminUsers = users;
      this._adminGuestCount = guest_count ?? 0;
    } catch (err) {
      content.innerHTML = `<p style="color:var(--crimson);padding:1rem">Failed to load users: ${err.message}</p>`;
      return;
    }

    const gc = this._adminGuestCount ?? 0;
    const s = this._adminSearchState || { search: '', status: '', chars: '', role: '', sort: 'last_login', dir: 'desc' };
    this._adminSearchState = s;
    const th = (key, label, extraClass = '') =>
      `<th class="admin-th-sort ${extraClass}" data-sort="${key}">${label}<span class="admin-sort-arrow"></span></th>`;

    content.innerHTML = `
      <div class="admin-dash-header">
        <button class="btn-ghost" onclick="App.showAdmin()">← Overview</button>
        <h2 class="admin-dash-title" style="margin:0">Users <span class="admin-result-count" id="admin-count"></span></h2>
      </div>
      <div class="admin-guest-bar" id="admin-guest-bar"${gc === 0 ? ' style="display:none"' : ''}>
        <span class="admin-guest-label">👤 <strong>${gc}</strong> guest session${gc !== 1 ? 's' : ''} currently active</span>
        <button class="btn-danger btn-sm" onclick="App.purgeGuests()">Purge All Guests</button>
      </div>
      <div class="admin-controls">
        <div class="admin-filter-row">
          <input type="search" id="admin-search" class="admin-search"
            placeholder="Search username or email…" autocomplete="off" spellcheck="false" />
          <div class="admin-filters">
            <select id="admin-filter-status" class="admin-filter-select">
              <option value="">All Status</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
            <select id="admin-filter-chars" class="admin-filter-select">
              <option value="">All Characters</option>
              <option value="has">Has Characters</option>
              <option value="active">Has Active Characters</option>
              <option value="none">No Characters</option>
            </select>
            <select id="admin-filter-role" class="admin-filter-select">
              <option value="">All Roles</option>
              <option value="admin">Admin</option>
              <option value="awakened">Awakened</option>
              <option value="user">User</option>
            </select>
            <select id="admin-sort" class="admin-filter-select" title="Sort by">
              <option value="last_login">Sort: Last login</option>
              <option value="created">Sort: Newest</option>
              <option value="username">Sort: Username</option>
              <option value="chars">Sort: Active characters</option>
              <option value="chrons">Sort: Active chronicles</option>
              <option value="logins">Sort: Logins</option>
            </select>
            <button class="btn-ghost btn-sm" id="admin-clear-filters" style="display:none">✕ Clear</button>
          </div>
        </div>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table admin-table-compact">
          <thead>
            <tr>
              ${th('username', 'User')}
              ${th('role', 'Role')}
              ${th('chars', 'Chars', 'admin-th-num')}
              ${th('chrons', 'Chrons', 'admin-th-num')}
              ${th('last_login', 'Last login')}
              ${th('logins', 'Logins', 'admin-th-num')}
              ${th('status', 'Status')}
              <th></th>
            </tr>
          </thead>
          <tbody id="admin-tbody"></tbody>
        </table>
      </div>`;

    // Restore filter state
    if ($('#admin-search'))        $('#admin-search').value = s.search;
    if ($('#admin-filter-status')) $('#admin-filter-status').value = s.status;
    if ($('#admin-filter-chars'))  $('#admin-filter-chars').value = s.chars;
    if ($('#admin-filter-role'))   $('#admin-filter-role').value = s.role;
    if ($('#admin-sort'))          $('#admin-sort').value = s.sort;

    this._renderAdminTable();

    $('#admin-search')?.addEventListener('input', () => this._renderAdminTable());
    ['admin-filter-status', 'admin-filter-chars', 'admin-filter-role'].forEach(id => {
      $(`#${id}`)?.addEventListener('change', () => this._renderAdminTable());
    });
    $('#admin-sort')?.addEventListener('change', e => {
      const key = e.target.value;
      this._adminSearchState.sort = key;
      this._adminSearchState.dir  = this._adminSortKeys[key]?.[1] || 'asc';
      this._renderAdminTable();
    });
    content.querySelectorAll('.admin-th-sort').forEach(el => {
      el.addEventListener('click', () => {
        const key = el.dataset.sort;
        const st = this._adminSearchState;
        if (st.sort === key) st.dir = st.dir === 'asc' ? 'desc' : 'asc';
        else { st.sort = key; st.dir = this._adminSortKeys[key]?.[1] || 'asc'; }
        if ($('#admin-sort') && [...$('#admin-sort').options].some(o => o.value === key)) $('#admin-sort').value = key;
        this._renderAdminTable();
      });
    });
    $('#admin-clear-filters')?.addEventListener('click', () => {
      $('#admin-search').value = '';
      $('#admin-filter-status').value = '';
      $('#admin-filter-chars').value = '';
      $('#admin-filter-role').value = '';
      this._adminSearchState = { search: '', status: '', chars: '', role: '', sort: 'last_login', dir: 'desc' };
      if ($('#admin-sort')) $('#admin-sort').value = 'last_login';
      this._renderAdminTable();
    });
  },

  _renderAdminTable() {
    const tbody    = $('#admin-tbody');
    const countEl  = $('#admin-count');
    const clearBtn = $('#admin-clear-filters');
    if (!tbody) return;

    const st = this._adminSearchState || (this._adminSearchState = { sort: 'last_login', dir: 'desc' });
    st.search = ($('#admin-search')?.value || '').toLowerCase().trim();
    st.status = $('#admin-filter-status')?.value || '';
    st.chars  = $('#admin-filter-chars')?.value  || '';
    st.role   = $('#admin-filter-role')?.value   || '';
    const { search, status: filterStatus, chars: filterChars, role: filterRole } = st;

    const hasFilters = !!(search || filterStatus || filterChars || filterRole);
    if (clearBtn) clearBtn.style.display = hasFilters ? '' : 'none';

    const formatDay = iso => {
      if (!iso) return '<span style="color:var(--text-faint)">Never</span>';
      const d = new Date(normalizeTs(iso));
      const tz = { timeZone: userTz() };
      return `<span title="${d.toLocaleString(undefined, tz)}">${d.toLocaleDateString(undefined, tz)}</span>`;
    };

    const me  = this.currentUser;
    const all = this._adminUsers || [];

    const filtered = all.filter(u => {
      if (search && !u.username.toLowerCase().includes(search) && !u.email.toLowerCase().includes(search)) return false;
      if (filterStatus === 'active'   && !u.is_active)         return false;
      if (filterStatus === 'disabled' &&  u.is_active)         return false;
      if (filterChars  === 'has'      && !u.character_count)   return false;
      if (filterChars  === 'active'   && !(u.active_character_count ?? u.character_count)) return false;
      if (filterChars  === 'none'     &&  u.character_count > 0) return false;
      if (filterRole && u.role !== filterRole) return false;
      return true;
    });

    const [accessor] = this._adminSortKeys[st.sort] || this._adminSortKeys.last_login;
    const dir = st.dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const va = accessor(a), vb = accessor(b);
      if (va < vb) return -1 * dir;
      if (va > vb) return  1 * dir;
      return a.username.localeCompare(b.username);
    });

    // Header arrows
    document.querySelectorAll('.admin-th-sort').forEach(el => {
      const active = el.dataset.sort === st.sort;
      el.classList.toggle('active', active);
      el.querySelector('.admin-sort-arrow').textContent = active ? (st.dir === 'asc' ? ' ▲' : ' ▼') : '';
    });

    if (countEl) {
      const t = all.length, f = filtered.length;
      countEl.textContent = f === t ? `${t}` : `${f} of ${t}`;
    }

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="admin-empty-row">No users match the current filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(u => {
      const isSelf = me && u.id === me.id;
      const safeName = jsStr(u.username);
      const activeChars = u.active_character_count ?? u.character_count ?? 0;
      const drafts = (u.character_count ?? 0) - activeChars;
      const activeChrons = u.active_chronicle_count ?? u.chronicle_count ?? 0;
      const archivedChrons = (u.chronicle_count ?? 0) - activeChrons;
      const roleClass = u.role === 'admin' ? 'admin-badge' : u.role === 'awakened' ? 'admin-badge-awakened' : 'admin-role-user';
      return `<tr class="${u.is_active ? '' : 'admin-row-disabled'}">
        <td>
          <div class="admin-user-cell">
            <span class="admin-user-name">${escHtml(u.username)}${u.discord ? ` <span class="admin-discord" role="img" aria-label="Discord connected${u.discord_username ? `: ${escHtml(u.discord_username)}` : ''}" title="Discord connected${u.discord_username ? `: ${escHtml(u.discord_username)}` : ''}">${App.DISCORD_ICON}</span>` : ''}${isSelf ? ' <span class="admin-you">you</span>' : ''}</span>
            <span class="admin-user-email">${escHtml(u.email)}</span>
          </div>
        </td>
        <td><span class="${roleClass}">${escHtml(u.role)}</span></td>
        <td class="admin-td-num">
          ${u.character_count > 0
            ? `<button class="btn-ghost btn-sm admin-char-btn" onclick="App.showUserCharacters(${u.id},'${safeName}')"
                 title="${activeChars} active, ${drafts} draft${drafts === 1 ? '' : 's'} — view characters">${activeChars}${drafts ? `<span class="admin-dim">+${drafts}</span>` : ''}</button>`
            : '<span class="admin-zero">0</span>'}
        </td>
        <td class="admin-td-num">
          ${u.chronicle_count > 0
            ? `<button class="btn-ghost btn-sm admin-char-btn" onclick="App.showUserChronicles(${u.id},'${safeName}')"
                 title="${activeChrons} active, ${archivedChrons} archived — view chronicles">${activeChrons}${archivedChrons ? `<span class="admin-dim">+${archivedChrons}</span>` : ''}</button>`
            : '<span class="admin-zero">0</span>'}
        </td>
        <td class="admin-td-date">${formatDay(u.last_login)}</td>
        <td class="admin-td-num admin-td-date">${u.login_count ?? 0}</td>
        <td class="${u.is_active ? 'status-active' : 'status-disabled'}">${u.is_active ? 'Active' : 'Disabled'}</td>
        <td class="admin-td-actions">
          <button class="btn-ghost btn-sm admin-manage-btn" onclick="App.manageUser(${u.id})" title="Manage ${escHtml(u.username)}">Manage ▾</button>
        </td>
      </tr>`;
    }).join('');
  },

  // Discord's mark, for users who connected their account (admin user list)
  DISCORD_ICON: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" focusable="false" aria-hidden="true"><path d="M20.32 4.37A19.8 19.8 0 0 0 15.4 2.85a.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.92 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.23 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42Z"/></svg>',

  // All per-user actions in one modal (replaces five buttons per table row).
  manageUser(id) {
    const u = (this._adminUsers || []).find(x => x.id === id);
    if (!u) return;
    const me = this.currentUser;
    const isSelf = me && u.id === me.id;
    const safeName = jsStr(u.username), safeEmail = jsStr(u.email), safeRole = jsStr(u.role);
    $('#modal-title').textContent = `Manage — ${u.username}`;
    $('#modal-body').innerHTML = `
      <div class="admin-manage-meta">
        <span>${escHtml(u.email)}</span>
        <span>${escHtml(u.role)} · ${u.is_active ? 'active' : 'disabled'} · ${u.login_count ?? 0} login${u.login_count === 1 ? '' : 's'}</span>
        <span>${u.discord ? `<span class="admin-discord" aria-hidden="true">${App.DISCORD_ICON}</span> Discord: ${escHtml(u.discord_username || 'connected')}` : 'Discord not connected'}</span>
        <span>${u.character_count ?? 0} character${u.character_count === 1 ? '' : 's'} (${u.active_character_count ?? u.character_count ?? 0} active) · ${u.chronicle_count ?? 0} chronicle${u.chronicle_count === 1 ? '' : 's'}</span>
      </div>
      <div class="admin-manage-actions">
        <button class="btn-ghost" onclick="App.editUser(${u.id}, '${safeName}', '${safeEmail}')">✎ Edit username / email</button>
        <button class="btn-ghost" onclick="App.changeRole(${u.id}, '${safeRole}', '${safeName}')" ${isSelf ? 'disabled title="Cannot change your own role"' : ''}>⚑ Change role</button>
        <button class="btn-ghost" onclick="App.toggleUser(${u.id}, ${u.is_active})" ${isSelf ? 'disabled title="Cannot disable your own account"' : ''}>${u.is_active ? '⏸ Disable account' : '▶ Enable account'}</button>
        <button class="btn-secondary" onclick="App.resetPassword(${u.id}, '${safeName}')">⚷ Reset password</button>
        <button class="btn-danger" onclick="App.deleteUser(${u.id}, '${safeName}')" ${isSelf ? 'disabled title="Cannot delete your own account"' : ''}>✕ Delete user</button>
      </div>`;
    // Only one way out: the footer's Cancel button, relabelled; closeModal() restores both.
    const btn = $('#modal-confirm');
    btn.style.display = 'none';
    const cancelBtn = document.querySelector('.modal-footer .btn-ghost');
    if (cancelBtn) cancelBtn.textContent = 'Close';
    $('#modal-overlay').style.display = 'flex';
  },

  async toggleUser(id, isActive) {
    try {
      const r = await fetch(`/api/admin/users/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: isActive ? 0 : 1 })
      });
      if (!r.ok) throw new Error();
      toast(isActive ? 'User disabled' : 'User enabled');
      await this.showAdminUsers();
    } catch { toast('Failed to update user', 'error'); }
  },

  changeRole(id, currentRole, username) {
    $('#modal-title').textContent = `Change Role — ${username}`;
    $('#modal-body').innerHTML = `
      <div class="form-group">
        <label class="form-label">Role</label>
        <select id="modal-role-select" class="form-input">
          <option value="user"     ${currentRole === 'user'     ? 'selected' : ''}>User</option>
          <option value="awakened" ${currentRole === 'awakened' ? 'selected' : ''}>Awakened</option>
          <option value="admin"    ${currentRole === 'admin'    ? 'selected' : ''}>Admin</option>
        </select>
      </div>`;
    const btn = $('#modal-confirm');
    btn.textContent = 'Save Role';
    btn.className = 'btn-secondary';
    btn.onclick = async () => {
      const newRole = $('#modal-role-select')?.value;
      if (!newRole || newRole === currentRole) { this.closeModal(); return; }
      try {
        const r = await fetch(`/api/admin/users/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: newRole })
        });
        const data = await r.json();
        if (!r.ok) { toast(data.error || 'Failed to change role.', 'error'); return; }
        this.closeModal();
        toast(`${username} is now ${newRole}.`);
        await this.showAdminUsers();
      } catch { toast('Failed to change role.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  resetPassword(id, username) {
    $('#modal-title').textContent = `Reset Password — ${username}`;
    $('#modal-body').innerHTML = `
      <p style="margin-bottom:0.75rem">Set a new password for <strong style="color:var(--gold-mid)">${username}</strong>:</p>
      <div class="form-group">
        <label class="form-label">New Password <span class="form-hint">(min 6 characters)</span></label>
        <input type="password" id="modal-new-password" class="form-input" minlength="6" placeholder="Enter new password…"
               autocomplete="off" data-1p-ignore data-bwignore data-lpignore="true" data-form-type="other" />
      </div>`;
    const btn = $('#modal-confirm');
    btn.textContent = 'Reset Password';
    btn.className = 'btn-secondary';
    btn.onclick = async () => {
      const pw = $('#modal-new-password')?.value || '';
      if (pw.length < 6) { toast('Password must be at least 6 characters.', 'error'); return; }
      try {
        const r = await fetch(`/api/admin/users/${id}/password`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pw })
        });
        if (!r.ok) throw new Error();
        this.closeModal();
        toast(`Password reset for ${username}.`);
      } catch { toast('Failed to reset password.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  deleteUser(id, username) {
    $('#modal-title').textContent = 'Delete User';
    $('#modal-body').innerHTML = `<p>Permanently delete <strong style="color:var(--crimson)">${username}</strong> and all their characters?<br>This cannot be undone.</p>`;
    const btn = $('#modal-confirm');
    btn.textContent = 'Delete User';
    btn.className = 'btn-danger';
    btn.onclick = async () => {
      try {
        const r = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
        if (!r.ok) throw new Error();
        this.closeModal();
        toast(`${username} has been deleted.`);
        await this.showAdminUsers();
      } catch { toast('Failed to delete user.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  purgeGuests() {
    const gc = this._adminGuestCount ?? 0;
    if (gc === 0) { toast('No guest accounts to purge.'); return; }
    $('#modal-title').textContent = 'Purge Guest Accounts';
    $('#modal-body').innerHTML = `<p>This will permanently delete <strong style="color:var(--crimson)">${gc} guest session${gc !== 1 ? 's' : ''}</strong> and all characters they created.<br>Active guest sessions will be broken immediately.<br><br>This cannot be undone.</p>`;
    const btn = $('#modal-confirm');
    btn.textContent = 'Purge All Guests';
    btn.className = 'btn-danger';
    btn.onclick = async () => {
      try {
        const r = await fetch('/api/admin/guests', { method: 'DELETE' });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed');
        this.closeModal();
        toast(`Purged ${data.purged} guest account${data.purged !== 1 ? 's' : ''}.`);
        this._adminUsers = null;
        await this.showAdminUsers();
      } catch (err) { toast(err.message || 'Failed to purge guests.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  editUser(id, username, email) {
    $('#modal-title').textContent = `Edit User — ${username}`;
    $('#modal-body').innerHTML = `
      <div class="form-group" style="margin-bottom:0.75rem">
        <label class="form-label">Username</label>
        <input type="text" id="modal-edit-username" class="form-input" value="${username.replace(/"/g, '&quot;')}" autocomplete="off" spellcheck="false" />
      </div>
      <div class="form-group">
        <label class="form-label">Email</label>
        <input type="email" id="modal-edit-email" class="form-input" value="${email.replace(/"/g, '&quot;')}" autocomplete="off" />
      </div>`;
    const btn = $('#modal-confirm');
    btn.textContent = 'Save Changes';
    btn.className = 'btn-secondary';
    btn.onclick = async () => {
      const newUsername = $('#modal-edit-username')?.value?.trim() || '';
      const newEmail    = $('#modal-edit-email')?.value?.trim() || '';
      if (!newUsername) { toast('Username cannot be empty.', 'error'); return; }
      if (!newEmail || !newEmail.includes('@')) { toast('Please enter a valid email.', 'error'); return; }
      try {
        const r = await fetch(`/api/admin/users/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: newUsername, email: newEmail })
        });
        const data = await r.json();
        if (!r.ok) { toast(data.error || 'Failed to save changes.', 'error'); return; }
        this.closeModal();
        toast(`${username} updated.`);
        await this.showAdmin();
      } catch { toast('Failed to save changes.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
    setTimeout(() => $('#modal-edit-username')?.focus(), 50);
  },

  async logout() {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    this.clearUser();
    history.replaceState(null, '', '/');
    this.showPage('auth');
  },

  // ── Join a chronicle with the code the Storyteller shared ─────────────────
  async showJoinChronicle() {
    let mine = [];
    try {
      const all = await API.get();
      mine = (Array.isArray(all) ? all : []).filter(c => c.user_id === this.currentUser?.id && !c.is_draft);
    } catch {}
    this.showModal('Join a chronicle', `
      <div class="form-group">
        <label for="join-code">Join code</label>
        <input type="text" id="join-code" class="form-input join-code-input" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="e.g. MLSAM" />
        <p class="form-hint" id="join-found" aria-live="polite">Your Storyteller can find it on the chronicle page.</p>
      </div>
      <div class="form-group">
        <label for="join-char">Character</label>
        ${mine.length ? `<select id="join-char" class="form-input">${mine.map(c =>
          `<option value="${c.id}">${escHtml(c.name)}${c.chronicle_id ? ` (now in ${escHtml(c.linked_chronicle_name || 'another chronicle')})` : ''}</option>`).join('')}</select>`
          : `<p class="form-hint">You have no finished characters yet. Create one first; you can enter the code at the end of the creator.</p>`}
      </div>`, null, 'Join', 'btn-primary');
    const btn = $('#modal-confirm');
    btn.disabled = true;
    let found = null, timer = null;
    const code = $('#join-code'), hint = $('#join-found');
    code.addEventListener('input', () => {
      code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      found = null; btn.disabled = true;
      clearTimeout(timer);
      if (code.value.length < 4) { hint.textContent = 'Your Storyteller can find it on the chronicle page.'; return; }
      timer = setTimeout(async () => {
        try {
          const r = await fetch(`/api/chronicles/join/${encodeURIComponent(code.value)}`);
          if (!r.ok) throw new Error();
          found = await r.json();
          hint.textContent = `Found: ${found.name}`;
          hint.classList.add('form-hint-ok');
          btn.disabled = !mine.length;
        } catch { hint.textContent = 'No open chronicle has that code.'; hint.classList.remove('form-hint-ok'); }
      }, 300);
    });
    btn.onclick = async () => {
      if (!found) return;
      const id = +$('#join-char').value;
      btn.disabled = true;
      try {
        const res = await API.update(id, { join_code: found.join_code });
        this.closeModal();
        toast(`Joined ${found.name}.`);
        Worlds.noteJoined(res);
        this.showDashboard();
      } catch (e) {
        btn.disabled = false;
        const why = (e.body?.violations?.errors || []).map(v => v.message).join(' ');
        const msg = [e.body?.error, why].filter(Boolean).join(': ') || 'Could not join that chronicle.';
        toast(msg, 'error');
      }
    };
  },

  // After signing in: back to the page the address asked for, else the dashboard
  async goHome() {
    const here = location.pathname + location.search;
    if (location.pathname === '/' || !(await Router.go(here))) this.showDashboard();
  },

  // ── Shared sheet view — accessible without login ─────────────────────────────
  async loadSharedSheet(token) {
    Sheet.sharedToken = token;

    // Check if user is logged in (silently — shared view works either way)
    try {
      const r = await fetch('/api/auth/me');
      if (r.ok) {
        const user = await r.json();
        this.setUser(user);
      }
    } catch {}

    // Fetch the shared character data
    try {
      const r = await fetch(`/api/share/${token}`);
      if (!r.ok) {
        // Show a minimal not-found state inside the sheet page
        $$('.page').forEach(p => p.classList.remove('active'));
        $('#page-sheet').classList.add('active');
        $('#sheet-toolbar-left').innerHTML =
          `<button class="btn-ghost" onclick="window.location.href='/'">← Home</button>`;
        $('#sheet-toolbar-right').innerHTML = '';
        $('#sheet-content').innerHTML = `
          <div style="text-align:center;padding:4rem 2rem;color:var(--text-faint)">
            <div style="font-size:2rem;margin-bottom:1rem">☽✦☾</div>
            <p style="font-size:1.1rem">This share link is no longer valid or the character has been removed.</p>
          </div>`;
        return;
      }
      const { character, likeCount, userLiked } = await r.json();
      Sheet.render(character);
      Sheet.renderToolbar('shared', { token, likeCount, userLiked });

      // Show sheet page bypassing the login guard
      $$('.page').forEach(p => p.classList.remove('active'));
      $('#page-sheet').classList.add('active');

      history.replaceState({ page: 'shared', token }, '', `/s/${token}`);
    } catch {
      toast('Failed to load shared character', 'error');
    }
  },

  showAbout() {
    // About is accessible without login — bypass the auth guard in showPage
    $$('.page').forEach(p => p.classList.remove('active'));
    $('#page-about').classList.add('active');
    $$('.nav-btn').forEach(b => b.classList.remove('active'));
    $('#nav-about').classList.add('active');
    if (!this._popping) {
      const state = { page: 'about' };
      if (history.state === null) history.replaceState(state, '', location.pathname);
      else history.pushState(state, '', location.pathname);
    }
  },

  showFeedback() {
    const username = this.currentUser?.username || '';
    document.getElementById('feedback-modal')?.remove();

    const overlay = document.createElement('div');
    overlay.className = 'feedback-overlay';
    overlay.id = 'feedback-modal';
    overlay.innerHTML = `
      <div class="feedback-box">
        <div class="feedback-header">
          <span class="feedback-title">Send Feedback</span>
          <button class="modal-close feedback-close">✕</button>
        </div>
        <div class="feedback-body">
          <div class="feedback-from">
            <span class="feedback-from-label">From</span>
            <span class="feedback-from-user">${escHtml(username)}</span>
          </div>
          <div class="form-group">
            <label class="form-label">Subject <span class="form-hint">(optional)</span></label>
            <input type="text" id="feedback-subject" class="form-input" placeholder="What's on your mind?" maxlength="120">
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label">Message</label>
            <div class="rte-toolbar">
              <button type="button" class="rte-btn" data-cmd="bold" title="Bold"><strong>B</strong></button>
              <button type="button" class="rte-btn" data-cmd="italic" title="Italic"><em>I</em></button>
              <button type="button" class="rte-btn" data-cmd="insertUnorderedList" title="Bullet list">≡ List</button>
            </div>
            <div id="feedback-message" class="rte-editor" contenteditable="true"
              data-placeholder="Share your thoughts, bug reports, or feature ideas…" spellcheck="true"></div>
          </div>
        </div>
        <div class="feedback-footer">
          <button class="btn-ghost feedback-cancel">Cancel</button>
          <button class="btn-primary" id="feedback-send">Send Feedback</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelector('.feedback-close').addEventListener('click', close);
    overlay.querySelector('.feedback-cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

    // Rich-text toolbar buttons
    overlay.querySelectorAll('.rte-btn').forEach(btn => {
      btn.addEventListener('mousedown', e => {
        e.preventDefault(); // keep focus in editor
        document.execCommand(btn.dataset.cmd, false, null);
        document.getElementById('feedback-message').focus();
      });
    });

    // Send
    document.getElementById('feedback-send').addEventListener('click', async () => {
      const msgEl   = document.getElementById('feedback-message');
      const message = msgEl.innerHTML.trim();
      if (!msgEl.textContent.trim()) { toast('Please enter a message.', 'error'); return; }

      const btn = document.getElementById('feedback-send');
      btn.disabled = true;
      btn.textContent = 'Sending…';

      try {
        const r = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject: document.getElementById('feedback-subject').value.trim(),
            message,
          }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed to send');
        close();
        toast('Feedback sent — thank you!');
      } catch (err) {
        toast(err.message || 'Failed to send feedback.', 'error');
        btn.disabled = false;
        btn.textContent = 'Send Feedback';
      }
    });

    setTimeout(() => document.getElementById('feedback-message')?.focus(), 50);
  },

  // Password managers (1Password, Bitwarden, Chrome) re-scan the document on
  // every SPA navigation and re-offer to fill or save whenever they can still
  // see a sign-in form. The auth page is static markup that would otherwise
  // sit in the DOM for the whole session, so it is parked outside the document
  // while someone is signed in and put back verbatim on the way out.
  _authStash: null,

  detachAuth() {
    const sec = document.getElementById('page-auth');
    if (!sec || this._authStash) return;
    const mark = document.createComment('page-auth');
    sec.replaceWith(mark);
    this._authStash = { node: sec, mark };
  },

  restoreAuth() {
    const stash = this._authStash;
    if (!stash) return;
    this._authStash = null;
    stash.mark.replaceWith(stash.node);
    Auth.applyProviders();   // re-apply Discord button visibility
  },

  showPage(id) {
    // Leaving the creator with unsaved changes asks first (Creator.guardLeave).
    if (id !== 'creator' && id !== 'auth' && Creator.guardLeave(() => this.showPage(id))) return;
    if (id !== 'free-edit') FreeEdit.flush();   // it saves itself; nothing is left behind
    if (id === 'auth' || !this.currentUser) this.restoreAuth();
    if (id !== 'auth' && !this.currentUser) {
      $$('.page').forEach(p => p.classList.remove('active'));
      $('#page-auth').classList.add('active');
      return;
    }
    $$('.page').forEach(p => p.classList.remove('active'));
    $(`#page-${id}`).classList.add('active');
    if (id !== 'auth') this.detachAuth();
    $$('.nav-btn').forEach(b => b.classList.remove('active'));
    if (id === 'dashboard') $('#nav-dashboard').classList.add('active');
    if (id === 'admin')     $('#nav-admin').classList.add('active');
    if (id === 'about')     $('#nav-about').classList.add('active');
    if (id === 'grimoire' || id === 'encyclopedia')  $('#nav-grimoire').classList.add('active');
    // Push browser history state (skip during popstate restoration)
    if (!this._popping && id !== 'auth') {
      const state = { page: id };
      if (id === 'sheet' && this.currentCharId) state.charId = this.currentCharId;
      if (id === 'creator') {
        if (Creator.editId) state.charId = Creator.editId;
        state.step = Creator.step || 0;
      }
      if (id === 'free-edit' && FreeEdit.char?.id) state.charId = FreeEdit.char.id;
      if (id === 'advancement' && Advancement.char?.id) state.charId = Advancement.char.id;
      if (id === 'npc' && NpcUI.char?.id) state.charId = NpcUI.char.id;
      // Each page has its own URL (router.js); views inside #page-chronicle
      // rename this entry with Router.set() once they know what they show.
      const path = Router.pathFor(state) ?? location.pathname + location.search;
      // Use replaceState on the very first navigation so there is no blank
      // "before the app" entry in the stack — subsequent navigations push normally.
      if (history.state === null) {
        history.replaceState(state, '', path);
      } else {
        history.pushState(state, '', path);
      }
    }
  },

  // App.showGrimoire()                 — the plain rote browser
  // App.showGrimoire({ forChar: char })  — opened from a sheet: the rotes this
  //   character can cast, Nephandi rotes last unless the character is Fallen
  // A bare spheres object ({ forces: 3, … }) still works as before.
  // App.showEncyclopedia({ q, type, tags, entry, forChar })
  showEncyclopedia(opts = {}) {
    this.showPage('encyclopedia');
    Codex.init(opts || {});
  },

  showGrimoire(opts = null) {
    this.showPage('grimoire');
    const forChar = opts && opts.forChar ? opts.forChar : null;
    Grimoire.init(forChar ? null : opts, forChar);
  },

  async showRoster() {
    this.showPage('roster');
    await this.loadRoster();
  },

  async loadRoster() {
    const grid = $('#roster-grid');
    const empty = $('#roster-empty');
    try {
      const chars = await API.get();
      this._roster = chars;
      $('#roster-toolbar').hidden = chars.length < 2;
      if (chars.length === 0) {
        grid.innerHTML = '';
        grid.style.display = 'none';
        empty.style.display = 'block';
      } else {
        empty.style.display = 'none';
        grid.style.display = 'grid';
        // Chronicle filter: the chronicles these characters are in
        const chrons = [...new Map(chars.filter(c => c.chronicle_id).map(c => [c.chronicle_id, c.linked_chronicle_name])).entries()]
          .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
        const sel = $('#roster-chron'), keep = sel.value;
        sel.innerHTML = `<option value="">All chronicles</option><option value="none">Not in a chronicle</option>`
          + chrons.map(([id, n]) => `<option value="${id}">${escHtml(n || 'Chronicle ' + id)}</option>`).join('');
        sel.value = [...sel.options].some(o => o.value === keep) ? keep : '';
        // Characters or NPCs: only worth asking when there are both
        const kind = $('#roster-kind'), both = chars.some(c => c.is_npc) && chars.some(c => !c.is_npc);
        kind.hidden = !both; if (!both) kind.value = '';
        if (!this._rosterWired) {
          this._rosterWired = true;
          ['roster-q', 'roster-chron', 'roster-kind', 'roster-sort'].forEach(id => $('#' + id).addEventListener('input', () => this._renderRoster()));
        }
        this._renderRoster();
      }
    } catch (err) {
      toast('Failed to load characters', 'error');
    }
  },

  // Filter, sort and draw the roster from the cached list
  _renderRoster() {
    const grid = $('#roster-grid'), chars = this._roster || [];
    const q = $('#roster-q').value.trim().toLowerCase(), ch = $('#roster-chron').value, sort = $('#roster-sort').value, kind = $('#roster-kind').value;
    let list = chars.filter(c => {
      if (kind === 'pc' && c.is_npc) return false;
      if (kind === 'npc' && !c.is_npc) return false;
      if (ch === 'none' && c.chronicle_id) return false;
      if (ch && ch !== 'none' && String(c.chronicle_id) !== ch) return false;
      if (!q) return true;
      return [c.name, c.concept, charAffiliationLabel(c), c.essence, c.linked_chronicle_name, c.is_npc ? 'npc' : ''].some(v => String(v || '').toLowerCase().includes(q));
    });
    const by = { name: (a, b) => a.name.localeCompare(b.name), arete: (a, b) => (b.arete || 1) - (a.arete || 1) || a.name.localeCompare(b.name),
                 updated: (a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) };
    list = list.sort(by[sort] || by.updated);
    grid.innerHTML = list.map(c => this.renderCard(c)).join('');
    $('#roster-none').hidden = !!list.length;
    $('#roster-count').textContent = list.length === chars.length ? `${chars.length} characters` : `${list.length} of ${chars.length}`;
  },

  renderCard(c, showOwner = false, hideDanger = false) {
    const tradition = escHtml(charAffiliationLabel(c));
    const concept   = escHtml(c.concept || '—');
    const chronDate = c.chronicle_next_session
      ? new Date(c.chronicle_next_session + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      : null;
    const chronicleBadge = c.linked_chronicle_name ? `
      <div class="card-chronicle-badge" title="${escHtml(c.linked_chronicle_name)}${c.chronicle_storyteller ? ' · ST: ' + escHtml(c.chronicle_storyteller) : ''}${chronDate ? ' · Next: ' + chronDate : ''}">
        <span class="card-chronicle-badge-icon">⚝</span>
        <div class="card-chronicle-badge-info">
          <span class="card-chronicle-badge-name">${escHtml(c.linked_chronicle_name)}</span>
          ${chronDate ? `<span class="card-chronicle-badge-date">${chronDate}</span>` : ''}
        </div>
      </div>` : '';
    const isFav = this.isFavorite(c.id);
    return `
      <div class="character-card${c.is_npc ? ' is-npc' : ''}" onclick="App.viewCharacter(${c.id})">
        <div class="card-top-row">
          <div class="card-tradition">${tradition}</div>
          ${chronicleBadge}
        </div>
        <div class="card-name">${escHtml(c.name)}${c.is_npc ? ' <span class="badge badge--sm badge--gold card-npc-badge" title="A non-player character: an NPC sheet, not one you play">NPC</span>' : ''}${c.is_draft ? ' <span class="card-draft-badge">draft</span>' : ''}</div>
        ${showOwner && c.owner_username ? `<div class="card-owner">✦ ${escHtml(c.owner_username)}</div>` : ''}
        <div class="card-concept">${concept}</div>
        <div class="card-stats">
          <div class="card-stat">
            <span class="card-stat-label">Arete</span>
            <span class="card-stat-value">${c.arete || 1}</span>
          </div>
          <div class="card-stat">
            <span class="card-stat-label">Willpower</span>
            <span class="card-stat-value">${c.willpower || 5}</span>
          </div>
          <div class="card-stat">
            <span class="card-stat-label">Essence</span>
            <span class="card-stat-value" style="font-size:0.7rem">${c.essence || '—'}</span>
          </div>
        </div>
        <div class="card-date">Updated ${formatDate(c.updated_at)}</div>
        <div class="card-actions" onclick="event.stopPropagation()">
          <button class="char-fav-btn${isFav ? ' char-fav-active' : ''}" data-id="${c.id}"
            title="${isFav ? 'Unpin' : 'Pin to dashboard'}" onclick="event.stopPropagation();App._cardToggleFav(this,${c.id})">★</button>
          <button class="btn-secondary btn-sm" onclick="App.viewCharacter(${c.id})">Open</button>
          <button class="btn-ghost btn-sm" onclick="App.editCharacter(${c.id})">Edit</button>
          ${hideDanger ? '' : `<button class="btn-danger btn-sm" onclick="App.confirmDelete(${c.id}, '${c.name.replace(/'/g,"\\'")}')">Delete</button>`}
        </div>
      </div>`;
  },

  // ── Card favorite toggle (inline, without full reload) ──────────────────
  _cardToggleFav(btn, id) {
    this.toggleFavorite(id);
    const active = this.isFavorite(id);
    btn.classList.toggle('char-fav-active', active);
    btn.title = active ? 'Unpin' : 'Pin to dashboard';
    // Refresh pinned rail if visible
    if ($('#dash-pinned-rail')) this._loadDashboardFavorites();
  },

  // ── Recently-viewed tracking (localStorage) ─────────────────────────────
  trackRecentView(id) {
    try {
      const key = 'sanctum_recent_viewed';
      let recent = JSON.parse(localStorage.getItem(key) || '[]');
      recent = [id, ...recent.filter(i => i !== id)].slice(0, 3);
      localStorage.setItem(key, JSON.stringify(recent));
    } catch {}
  },

  getRecentViewed() {
    try { return JSON.parse(localStorage.getItem('sanctum_recent_viewed') || '[]'); } catch { return []; }
  },

  async viewCharacter(id) {
    this.currentCharId = id;
    await FreeEdit.flush();   // an edit still being saved shows on the sheet
    try {
      const [char, stNotes] = await Promise.all([
        API.get(id),
        fetch(`/api/characters/${id}/storyteller-notes`).then(r => r.ok ? r.json() : []).catch(() => []),
      ]);
      if (char.character_type === 'statblock') { NpcUI.open(id, { char }); return; }   // an NPC stat block
      Sheet.sharedToken = null;
      Sheet.render(char, stNotes);
      Sheet.renderToolbar('owner');
      this.showPage('sheet');
      this.trackRecentView(id);
      // Record server-side view timestamp (fire-and-forget)
      fetch(`/api/characters/${id}/view`, { method: 'POST' }).catch(() => {});
    } catch (err) {
      toast('Failed to load character', 'error');
    }
  },

  async viewMemberCharacter(chronicleId, charId) {
    await FreeEdit.flush();
    try {
      const [charRes, editsRes] = await Promise.all([
        fetch(`/api/chronicles/${chronicleId}/members/${charId}`),
        fetch(`/api/chronicles/${chronicleId}/pending-edits`).catch(() => null),
      ]);
      if (!charRes.ok) throw new Error();
      const char = await charRes.json();
      const allEdits = (editsRes?.ok) ? await editsRes.json() : [];
      const pendingEdits = allEdits.filter(e => e.character_id === charId);
      if (char.character_type === 'statblock') { NpcUI.open(charId, { char, chronicleId, mayEdit: true }); return; }
      Sheet.sharedToken = null;
      // The Storyteller's own NPC: theirs to edit, spend for and play, like any sheet of theirs
      if (char.is_npc && char.user_id === this.currentUser?.id) {
        this.currentCharId = charId;
        Sheet.render(char);
        Sheet.renderToolbar('owner');
        this.showPage('sheet');
        return;
      }
      if (char.is_npc) this.currentCharId = charId;
      Sheet.render(char, [], { mode: 'storyteller', chronicleId, pendingEdits });
      Sheet.renderToolbar('storyteller', { chronicleId });
      this.showPage('sheet');
    } catch { toast('Failed to load character.', 'error'); }
  },

  async editCharacter(id) {
    this.currentCharId = id;
    await FreeEdit.flush();
    try {
      const char = await API.get(id);
      if (char.character_type === 'vampire') {
        if (VampireCreator.inCreator(char)) { await this.openVampireCreator(char); return; }
      }
      if (char.character_type === 'statblock') { NpcUI.open(id, { char, edit: true }); return; }
      // Always load chronicle rules if in a chronicle
      if (char.chronicle_id) {
        try {
          const cr = await fetch(`/api/chronicles/${char.chronicle_id}`);
          if (cr.ok) {
            const chron = await cr.json();
            char._chronicleRules = chron.rules || {};
          }
        } catch {}
      }
      if (char.is_draft) {
        // Drafts still use the creation wizard
        Creator.loadCharacter(char);
        this.showPage('creator');
      } else {
        // Finalized characters use Free Edit mode
        FreeEdit.open(char);
      }
    } catch (err) {
      toast('Failed to load character', 'error');
    }
  },

  // A vampire draft built step by step: in the creator, with its chronicle's rules
  async openVampireCreator(char) {
    try { await VampireUI.data(); } catch (e) { toast(e.message, 'error'); return; }
    if (char.chronicle_id && !char.is_npc) {
      try {
        const cr = await fetch(`/api/chronicles/${char.chronicle_id}`);
        if (cr.ok) { const chron = await cr.json(); char._chronicleRules = chron.rules || {}; char.linked_chronicle_name = chron.name; }
      } catch {}
    }
    this.currentCharId = char.id;
    Creator.loadCharacter(char);
    this.showPage('creator');
  },

  // Step 0: who the character is for (on their own, or joining a chronicle
  // with its join code), then what kind of character. A chronicle's rules
  // then decide which kinds and build modes are offered, and the creator
  // starts linked to it. Guests can't join chronicles, so they skip it.
  startNewCharacter(opts = {}) {
    this.currentCharId = null;
    this._newFor = null;
    this.showPage('char-type');
    this._attachCharTypePicker();
    this._charTypeStage(this.currentUser?.role === 'guest' || opts.standalone ? 'type' : 'for');
  },

  // The kinds a chronicle doesn't allow
  _kindAllowed(kind, rules) { return Kinds.allowed(kind, rules); },

  _charTypeStage(stage) {
    const page = $('#page-char-type'); if (!page) return;
    page.classList.toggle('ct-stage-for', stage === 'for');
    page.classList.toggle('ct-stage-type', stage === 'type');
    const host = $('#char-type-for'), title = $('#page-char-type .char-type-title'), sub = $('#page-char-type .char-type-subtitle'), note = $('#page-char-type .char-type-subnote');
    if (stage === 'for') {
      title.textContent = 'A New Character';
      sub.textContent = 'Is this character for a chronicle?';
      note.textContent = 'You choose what kind of character next.';
      host.innerHTML = `<div class="char-type-cards ct-for-cards">
          <button type="button" class="char-type-card ct-for-card" id="ct-standalone">
            <div class="char-type-card-icon" aria-hidden="true">◇</div>
            <div class="char-type-card-name">Stand-alone</div>
            <div class="char-type-card-desc">Build under the book’s rules, on your own. You can still join a chronicle later from the character’s sheet.</div>
            <div class="char-type-card-cta">Build on my own →</div>
          </button>
          <form class="char-type-card ct-for-card ct-join-card" id="ct-join-form" novalidate>
            <div class="char-type-card-icon" aria-hidden="true">⁂</div>
            <div class="char-type-card-name">Joining a chronicle</div>
            <div class="char-type-card-desc">Enter the join code from your Storyteller. The creator follows the chronicle’s rules, and only offers what it allows.</div>
            <label class="ct-join-label" for="ct-join-code">Join code</label>
            <div class="ct-join-row">
              <input type="text" id="ct-join-code" class="form-input" maxlength="5" placeholder="XXXXX" autocomplete="off" spellcheck="false" aria-describedby="ct-join-status">
              <button type="submit" class="btn-primary" id="ct-join-go">Join →</button>
            </div>
            <div id="ct-join-status" class="join-code-status" role="status" aria-live="polite"></div>
          </form>
        </div>`;
      $('#ct-standalone').onclick = () => { this._newFor = null; this._charTypeStage('type'); };
      const inp = $('#ct-join-code');
      inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); $('#ct-join-status').textContent = ''; $('#ct-join-status').className = 'join-code-status'; });
      $('#ct-join-form').addEventListener('submit', async e => {
        e.preventDefault();
        const code = inp.value.trim(), status = $('#ct-join-status');
        if (code.length < 5) { status.textContent = 'A join code has 5 letters and numbers.'; status.className = 'join-code-status invalid'; inp.focus(); return; }
        status.textContent = '…'; status.className = 'join-code-status';
        const chron = await Chronicle.lookupJoinCode(code);
        if (!chron) { status.textContent = '✗ No open chronicle has that code. Check it with your Storyteller.'; status.className = 'join-code-status invalid'; inp.focus(); return; }
        this._newFor = { code, chron };
        this._charTypeStage('type');
      });
      return;
    }
    // What kind of character: only those the chronicle allows
    const rules = this._newFor?.chron.rules || null;
    title.textContent = 'Choose Your Path';
    sub.textContent = 'What kind of character will you create?';
    note.textContent = rules?.allowFreeBuild === false ? 'This chronicle builds characters step by step, with the guided creator.' : 'You will choose how to build them next.';
    const off = [];
    $$('#page-char-type .char-type-card[data-char-type]').forEach(card => {
      const ok = this._kindAllowed(card.dataset.charType, rules);
      card.hidden = !ok;
      if (!ok) off.push(card.querySelector('.char-type-card-name')?.textContent || card.dataset.charType);
    });
    const guest = this.currentUser?.role === 'guest';
    host.innerHTML = guest ? '' : `<div class="ct-for-chip">${this._newFor
        ? `For <strong>${escHtml(this._newFor.chron.name)}</strong>: its rules apply.${off.length ? ` <span class="ct-for-off">Not allowed there: ${off.map(escHtml).join(', ')}.</span>` : ''}`
        : 'A stand-alone character.'}
      <button type="button" class="btn-ghost btn-sm" id="ct-for-change">Change</button></div>`;
    $('#ct-for-change')?.addEventListener('click', () => this._charTypeStage('for'));
  },

  _attachCharTypePicker() {
    document.querySelectorAll('#page-char-type .char-type-card').forEach(card => {
      card.onclick = () => {
        const t = card.dataset.charType;
        if (!Kinds.isPath(t)) return;
        // The Fallen path is gated behind a one-time acknowledgement of the
        // book's own content warnings. That comes first: no point asking how
        // to build something they may decide not to build at all.
        if (Kinds.path(t).gate === 'nephandi' && !this.currentUser?.nephandi_ack) {
          this.showNephandiGate(() => this.showBuildModeDialog(t));
          return;
        }
        this.showBuildModeDialog(t);
      };
    });
  },

  // 'nephandi' is a creation path, not a character_type: a Nephandus is an
  // 'awakened' character whose affiliation is 'Nephandi'. See server/nephandi.js.
  async newCharacterOfType(charType, opts = {}) {
    this.currentCharId = null;
    const p = Kinds.path(charType) || Kinds.path(Kinds.DEFAULT_TYPE);
    if (p.type === 'vampire') {
      try { await VampireUI.data(); } catch (e) { toast(e.message, 'error'); return; }
      Creator.init({ charType: 'vampire', ...opts });
      if (this._newFor && !opts.npc) Creator.joinAtStart(this._newFor);
      this.showPage('creator');
      // Named in a dialog that said Create: saved now, as a draft
      if (opts.name) Creator._serverSave({ force: true });
      return;
    }
    Creator.init({ charType: p.type, ...p.seed });
    if (this._newFor) Creator.joinAtStart(this._newFor);
    this.showPage('creator');
  },

  // ── How to build it ─────────────────────────────────────────────────────────
  // Asked after the kind, because the kind is the bigger decision and because a
  // Free Build mage still needs Spheres and a Free Build sorcerer still needs
  // Paths. Guided is preselected; Free Build is the deliberate choice.
  showBuildModeDialog(kind) {
    // A chronicle that doesn't allow Free Build: straight to the guided creator
    if (this._newFor?.chron.rules?.allowFreeBuild === false) { this.newCharacterOfType(kind); return; }
    this.showModal('How will you build them?', `
      <p class="settings-hint" style="margin-bottom:1rem">Creating ${escHtml(Kinds.path(kind)?.article || 'a character')}.</p>
      <div class="build-mode-grid">
        <button type="button" class="build-mode-card selected" data-build-mode="guided">
          <div class="build-mode-name">Guided</div>
          <div class="build-mode-rules">The ${['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][(Creator[Kinds.type(Kinds.path(kind)?.type)?.steps] || []).length - 1] || 'step-by-step'}-step creator</div>
          <div class="build-mode-desc">Point pools, trait caps and freebie points, step by step, the way the book lays it out. Your Chronicle's rules apply.</div>
        </button>
        <button type="button" class="build-mode-card" data-build-mode="free">
          <div class="build-mode-name">Free Build</div>
          <div class="build-mode-rules">No budgets, no caps</div>
          <div class="build-mode-desc">Set anything to anything, in one unrestricted editor. ${Kinds.path(kind)?.type === 'vampire' ? 'The sheet is counted against V20 creation as you go' : 'The sheet is priced in experience as you go'}, so you always know what it is worth.</div>
        </button>
      </div>
      <div id="build-mode-free-opts" hidden>
        <div class="form-group" style="margin-top:0.9rem">
          <label class="form-label">Character name</label>
          <input type="text" id="fbuild-name" class="form-input" maxlength="80" placeholder="Who are they?" />
        </div>
        <label class="chron-toggle-label" style="margin-top:0.6rem"${Kinds.path(kind)?.type === 'vampire' ? ' hidden' : ''}>
          <input type="checkbox" id="fbuild-freebies" checked />
          Spend the usual 15 freebie points first
        </label>
        <p class="form-hint" style="margin-top:0.4rem"${Kinds.path(kind)?.type === 'vampire' ? ' hidden' : ''}>
          On: the 15 points — plus anything your Flaws bring in, less what your Merits cost — go to
          whichever dots they buy the most experience for, and the XP total is what is left to pay.
          Off: every dot is priced in XP from the first.
        </p>
      </div>`, null, 'Begin');

    let mode = 'guided';
    const opts = $('#build-mode-free-opts');
    $$('.build-mode-card').forEach(card => {
      card.onclick = () => {
        mode = card.dataset.buildMode;
        $$('.build-mode-card').forEach(c => c.classList.toggle('selected', c === card));
        opts.hidden = mode !== 'free';
        if (mode === 'free') setTimeout(() => $('#fbuild-name')?.focus(), 30);
      };
    });
    $('#modal-confirm').onclick = () => {
      if (mode === 'free') this.startFreeBuild(kind);
      else { this.closeModal(); this.newCharacterOfType(kind); }
    };
  },

  // ── NPCs ────────────────────────────────────────────────────────────────────
  // A Storyteller's own cast. Always Free Build: an NPC exists to be whatever
  // the story needs, and making the Storyteller spend freebie points on a
  // bartender who needs Resources 5 would be a strange way to run a game. They
  // are exempt from the Chronicle's own allowFreeBuild rule for the same reason.
  showNpcDialog(chronicleId, chronicleName) {
    const KINDS = Kinds.paths({ sheet: true }).map(p => [p.id, p.label, p.hint]);
    this.showModal('Create an NPC', `
      <p class="settings-hint" style="margin-bottom:1rem">
        ${chronicleId ? `For <strong>${escHtml(chronicleName || 'this Chronicle')}</strong>.` : 'For your NPC library.'} NPCs are built in
        Free Build — no point pools, no trait caps, no rules checks — and carry the experience
        they would have cost. ${chronicleId ? "They are yours, listed apart from the players' characters." : 'Copy one into any chronicle you run.'}
      </p>
      <div class="form-group" style="margin-bottom:0.9rem">
        <label class="form-label">Name</label>
        <input type="text" id="fbuild-name" class="form-input" maxlength="80" placeholder="Who are they?" />
      </div>
      <div class="form-group" style="margin-bottom:0.9rem">
        <label class="form-label">What are they?</label>
        <select id="npc-kind" class="form-input">
          ${KINDS.map(([v, label, hint]) => `<option value="${v}">${label} — ${escHtml(hint)}</option>`).join('')}
        </select>
      </div>
      <label class="chron-toggle-label">
        <input type="checkbox" id="fbuild-freebies" />
        Spend the usual 15 freebie points first
      </label>
      <p class="form-hint" style="margin-top:0.4rem">
        Off by default for an NPC: the experience figure is usually more useful as the plain
        cost of the sheet, without a starting character's allowance folded into it.
      </p>`, null, 'Create');
    $('#modal-confirm').onclick = () => {
      const kind = $('#npc-kind')?.value || 'awakened';
      this.startFreeBuild(kind, chronicleId ? { npcChronicleId: chronicleId } : { npcLibrary: true });
    };
    setTimeout(() => $('#fbuild-name')?.focus(), 60);
  },

  // ── Free Build ──────────────────────────────────────────────────────────────
  // A build mode rather than a fifth kind of character: the dialog asks what the
  // character IS first, because a Free Build mage still needs Spheres and a Free
  // Build sorcerer still needs Paths. Everything after that is the ordinary Free
  // Edit screen, which has never had budgets or caps in it — the only addition
  // is the running XP price. See js/build-xp.js and server/freebuild.js.
  async startFreeBuild(kind, opts = {}) {
    const name     = ($('#fbuild-name')?.value || '').trim() || opts.name || '';
    const freebies = $('#fbuild-freebies') ? $('#fbuild-freebies').checked : opts.freebies !== false;
    if (!name) { toast('Give them a name first.', 'error'); return; }

    const path = Kinds.path(kind) || Kinds.path(Kinds.DEFAULT_TYPE);
    if (path.type === 'vampire') { try { await VampireUI.data(); } catch (e) { toast(e.message, 'error'); return; } }
    const char = Creator.defaultChar(path.type);
    if (char.vampire) char.vampire.mode = 'free';
    char.name = name;
    Object.assign(char, path.seed);
    char.build_mode = 'free';
    char.build_freebies = freebies ? 1 : 0;
    char.is_draft = 0;          // Free Build skips the creator, so it is never a draft
    if (opts.npcChronicleId) { char.is_npc = 1; char.npc_chronicle_id = opts.npcChronicleId; }
    if (opts.npcLibrary) char.is_npc = 1;   // a Storyteller's own NPC, in no chronicle
    // A player's sheet for someone their character brought onto the Web
    if (opts.npcFor) { char.is_npc = 1; char.npc_for = opts.npcFor; }
    // Joining a chronicle from the start (step 0)
    if (!char.is_npc && this._newFor) char.join_code = this._newFor.code;

    const btn = $('#modal-confirm');
    if (btn) btn.disabled = true;
    try {
      const created = await API.create(char);
      this.closeModal();
      this.currentCharId = created.id;
      FreeEdit.open(created);
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err.message || 'Could not start the build.', 'error');
    }
  },

  // ── Nephandi content gate ───────────────────────────────────────────────────
  // The Book of the Fallen opens with "Evil is Not a Toy" and devotes a chapter
  // to depicting abuse, with explicit Storyteller and player responsibilities.
  // Shown once per account; the acknowledgement is stored in users.nephandi_ack.
  showNephandiGate(onAccept) {
    document.getElementById('nephandi-gate')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'feedback-overlay nephandi-gate-overlay';
    overlay.id = 'nephandi-gate';
    overlay.innerHTML = `
      <div class="feedback-box nephandi-gate-box">
        <div class="feedback-header">
          <span class="feedback-title">Before you enter the Caul</span>
          <button class="modal-close nephandi-gate-close" aria-label="Close">✕</button>
        </div>
        <div class="feedback-body">
          <p class="nephandi-gate-lead">The Book of the Fallen opens with a chapter called
            <em>“Evil is Not a Toy.”</em> Its authors mean it.</p>
          <p>Nephandi are the predators of the World of Darkness. The source material
            deals directly with abuse — emotional, physical, sexual, religious and
            financial — and with cruelty inflicted on people who cannot fight back.
            It is written as material for antagonists, and it asks Storytellers and
            players to agree on limits <strong>before</strong> any of it reaches the table.</p>
          <p>This builder gives you the Traits and the rules. It does not give you a
            group that has consented to them. That part is yours.</p>
          <ul class="nephandi-gate-points">
            <li>Talk to your table first. Agree what is off the table, and how to call a halt.</li>
            <li>Nothing here is an endorsement of anything a Nephandus does.</li>
            <li>You can delete a Fallen character at any time, like any other.</li>
          </ul>
          <p class="nephandi-gate-cite">Book of the Fallen, pp. 9–11 and Chapter Seven.</p>
        </div>
        <div class="feedback-footer">
          <button class="btn-ghost nephandi-gate-cancel">Not this time</button>
          <button class="btn-primary nephandi-gate-accept">I understand — continue</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.nephandi-gate-close').onclick = close;
    overlay.querySelector('.nephandi-gate-cancel').onclick = close;
    overlay.onclick = e => { if (e.target === overlay) close(); };
    overlay.querySelector('.nephandi-gate-accept').onclick = async () => {
      // Remember the acknowledgement, but never block creation on the request.
      try {
        await fetch('/api/settings', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nephandi_ack: true }),
        });
      } catch {}
      if (this.currentUser) this.currentUser.nephandi_ack = 1;
      close();
      onAccept?.();
    };
    setTimeout(() => overlay.querySelector('.nephandi-gate-accept')?.focus(), 50);
  },

  confirmDelete(id, name) {
    $('#modal-title').textContent = 'Delete Character';
    $('#modal-body').innerHTML = `<p>Permanently delete <strong style="color:var(--gold-mid)">${name}</strong>?<br>This cannot be undone.</p>`;
    const btn = $('#modal-confirm');
    btn.onclick = async () => {
      try {
        await API.delete(id);
        this.closeModal();
        toast(`${name} has passed beyond the Gauntlet.`);
        await this.loadRoster();
      } catch { toast('Delete failed', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  // A small ⋯ menu for a card on the main page. items: [{ act, label, danger }]
  cardMenuHTML(label, items) {
    return `<div class="card-menu" data-card-menu>
      <button type="button" class="card-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${escHtml(label)}" title="Actions"><span aria-hidden="true">⋯</span></button>
      <div class="card-menu-list" role="menu" aria-label="Actions for ${escHtml(label)}" hidden>
        ${items.map(it => `${it.danger ? '<div class="sheet-menu-sep" role="separator"></div>' : ''}<button type="button" role="menuitem" class="sheet-menu-item${it.danger ? ' sheet-menu-danger' : ''}" data-card-act="${it.act}">${escHtml(it.label)}</button>`).join('')}
      </div>
    </div>`;
  },

  // Wire every card menu under host; onAct(act, menuEl) runs the chosen item.
  // Clicks and keys inside a menu never reach the card (which opens it).
  wireCardMenus(host, onAct) {
    const closeAll = (except) => $$('.card-menu-list', host).forEach(m => {
      if (m === except || m.hidden) return;
      m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false');
      m.closest('.chronicle-card')?.classList.remove('card-menu-open');
    });
    $$('[data-card-menu]', host).forEach(wrap => {
      const btn = wrap.querySelector('.card-menu-btn'), menu = wrap.querySelector('.card-menu-list');
      const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
      const onOutside = e => { if (!wrap.contains(e.target)) close(false); };
      const close = (refocus) => {
        if (menu.hidden) return;
        menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
        wrap.closest('.chronicle-card')?.classList.remove('card-menu-open');
        document.removeEventListener('pointerdown', onOutside, true);
        if (refocus) btn.focus();
      };
      const open = (i = 0) => {
        closeAll(menu);
        menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
        wrap.closest('.chronicle-card')?.classList.add('card-menu-open');
        document.addEventListener('pointerdown', onOutside, true);
        const l = items(); l[(i + l.length) % l.length]?.focus();
      };
      ['click', 'keydown', 'pointerdown'].forEach(t => wrap.addEventListener(t, e => e.stopPropagation()));
      btn.addEventListener('click', () => (menu.hidden ? open(0) : close(true)));
      btn.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); open(0); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); open(-1); }
        else if (e.key === 'Escape') close(true);
      });
      menu.addEventListener('keydown', e => {
        const l = items(), i = l.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); close(true); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
        else if (e.key === 'Home') { e.preventDefault(); l[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); l[l.length - 1].focus(); }
        else if (e.key === 'Tab') close(false);
      });
      menu.addEventListener('click', e => {
        const it = e.target.closest('[data-card-act]'); if (!it) return;
        close(false);
        onAct(it.dataset.cardAct, wrap);
      });
    });
  },

  // A deletion that can't be undone, confirmed by typing the name:
  // { title, name, html (what goes and what stays), label, run: async () => {} }
  confirmTypedDelete({ title, name, html, label, run }) {
    this.showModal(title, `<div class="delete-confirm">
        <p>Permanently delete <strong class="delete-confirm-name">${escHtml(name)}</strong>?</p>
        ${html || ''}
        <p class="delete-confirm-warn" role="alert"><strong>This cannot be undone.</strong></p>
        <label class="delete-confirm-type"><span>Type <strong>${escHtml(name)}</strong> to confirm</span>
          <input type="text" id="modal-delete-name-input" class="form-input" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="modal-delete-name-state"></label>
        <p class="delete-confirm-state" id="modal-delete-name-state" aria-live="polite"></p>
      </div>`, null, label, 'btn-danger');
    const btn = $('#modal-confirm'), input = $('#modal-delete-name-input'), state = $('#modal-delete-name-state');
    // Forgiving match: case, runs of spaces and curly or straight quotes don't
    // matter, so "toronto" confirms "Toronto". Checked on every way text can
    // arrive (typing, paste, autofill, phone keyboards that compose words).
    const norm = v => String(v || '').normalize('NFKC').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    const want = norm(name);
    const check = () => {
      const typed = norm(input.value), ok = !!want && typed === want;
      btn.disabled = !ok;
      state.textContent = ok ? 'That matches. The delete button is on.' : typed ? 'Not a match yet.' : '';
      state.classList.toggle('is-match', ok);
    };
    btn.disabled = true;
    for (const ev of ['input', 'keyup', 'change', 'paste', 'compositionend']) input.addEventListener(ev, () => setTimeout(check, 0));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { check(); if (!btn.disabled) btn.click(); } });
    btn.onclick = async () => {
      btn.disabled = true;
      try { await run(); this.closeModal(); }
      catch (err) { toast(err.message || 'The delete failed.', 'error'); btn.disabled = false; }
    };
    setTimeout(() => input.focus(), 30);
  },

  // Open the modal in single-line-list mode used by both showUserCharacters
  // and showUserChronicles. Hides Confirm, relabels Cancel as Close, and
  // widens the modal box so each row can fit name + meta + date on one line.
  _openAdminListModal(title) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = '<p style="color:var(--text-faint);font-style:italic;text-align:center;padding:1rem 0">Loading…</p>';
    const confirmBtn = $('#modal-confirm');
    if (confirmBtn) confirmBtn.style.display = 'none';
    const cancelBtn = document.querySelector('.modal-footer .btn-ghost');
    if (cancelBtn) cancelBtn.textContent = 'Close';
    const box = document.querySelector('.modal-box');
    if (box) box.style.maxWidth = '720px';
    $('#modal-overlay').style.display = 'flex';
  },

  async showUserCharacters(userId, username) {
    this._openAdminListModal(`${username}'s Characters`);
    try {
      const r = await fetch(`/api/admin/users/${userId}/characters`);
      if (!r.ok) throw new Error('Failed to load');
      const { characters } = await r.json();
      if (!characters.length) {
        $('#modal-body').innerHTML = '<p style="color:var(--text-faint);text-align:center;padding:1.5rem 0">No characters yet.</p>';
        return;
      }
      const rows = characters.map(c => {
        const aff = c.character_type === 'sorcerer' ? charAffiliationLabel(c) : c.affiliation === 'Technocracy' ? c.tradition || 'Technocracy' : (c.tradition || c.affiliation || '');
        const meta = [aff, c.concept].filter(Boolean).join(' · ');
        return `
          <div class="admin-list-row" title="Open ${escHtml(c.name)}" onclick="App.closeModal(); App.viewCharacter(${c.id})">
            <span class="admin-list-name">${escHtml(c.name || '(unnamed)')}</span>
            <span class="admin-list-meta">${escHtml(meta)}</span>
            <span class="admin-list-date">${c.updated_at ? formatDate(c.updated_at) : ''}</span>
          </div>`;
      }).join('');
      $('#modal-body').innerHTML = `
        <div class="admin-list-summary">${characters.length} character${characters.length !== 1 ? 's' : ''}</div>
        <div class="admin-list">${rows}</div>`;
    } catch {
      $('#modal-body').innerHTML = '<p style="color:var(--crimson);text-align:center">Failed to load characters.</p>';
    }
  },

  async showUserChronicles(userId, username) {
    this._openAdminListModal(`${username}'s Chronicles`);
    try {
      const r = await fetch(`/api/admin/users/${userId}/chronicles`);
      if (!r.ok) throw new Error('Failed to load');
      const { chronicles } = await r.json();
      if (!chronicles.length) {
        $('#modal-body').innerHTML = '<p style="color:var(--text-faint);text-align:center;padding:1.5rem 0">No chronicles yet.</p>';
        return;
      }
      const rows = chronicles.map(c => {
        const members = `${c.member_count} member${c.member_count !== 1 ? 's' : ''}`;
        const meta = [c.setting, members].filter(Boolean).join(' · ');
        const dim = c.is_active ? '' : ' admin-list-row-dim';
        return `
          <div class="admin-list-row${dim}" title="Open ${escHtml(c.name)}" onclick="App.closeModal(); Chronicle.showDetail(${c.id})">
            <span class="admin-list-name">${escHtml(c.name || '(untitled)')}${c.is_active ? '' : ' <span class="admin-list-flag">archived</span>'}</span>
            <span class="admin-list-meta">${escHtml(meta)}</span>
            <span class="admin-list-date">${c.updated_at ? formatDate(c.updated_at) : ''}</span>
          </div>`;
      }).join('');
      $('#modal-body').innerHTML = `
        <div class="admin-list-summary">${chronicles.length} chronicle${chronicles.length !== 1 ? 's' : ''}</div>
        <div class="admin-list">${rows}</div>`;
    } catch {
      $('#modal-body').innerHTML = '<p style="color:var(--crimson);text-align:center">Failed to load chronicles.</p>';
    }
  },

  // The shared confirm modal. Every other caller sets #modal-title, #modal-body
  // and #modal-confirm by hand; this is the same sequence in one place.
  // FreeEdit.stReject has been calling App.showModal since it was written, which
  // until now threw a TypeError and left a Storyteller unable to reject an edit
  // with a note.
  // The signature is the one FreeEdit.stReject already passes: the confirm
  // handler third, its label fourth.
  showModal(title, bodyHTML, onConfirm = null, confirmLabel = 'Confirm', confirmClass = 'btn-primary') {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHTML;
    const btn = $('#modal-confirm');
    if (btn) {
      btn.textContent = confirmLabel;
      btn.className = confirmClass;
      btn.disabled = false;
      btn.style.display = '';
      btn.onclick = onConfirm;   // null leaves it for the caller to assign
    }
    $('#modal-overlay').style.display = 'flex';
  },

  closeModal() {
    $('#modal-overlay').style.display = 'none';
    // Reset confirm button and cancel button to neutral state for next use
    const confirmBtn = $('#modal-confirm');
    if (confirmBtn) confirmBtn.style.display = '';
    if (confirmBtn) { confirmBtn.textContent = 'Confirm'; confirmBtn.className = 'btn-danger'; confirmBtn.onclick = null; confirmBtn.style.display = ''; confirmBtn.disabled = false; }
    const cancelBtn = document.querySelector('.modal-footer .btn-ghost');
    if (cancelBtn) cancelBtn.textContent = 'Cancel';
    // The admin character/chronicle lists widen the modal, reset to default
    const box = document.querySelector('.modal-box');
    if (box) { box.style.maxWidth = ''; box.classList.remove('setting-modal'); }
    document.querySelector('.modal-footer .setting-modal-delete')?.remove();
  },
};

/* ═══════════════════════════════════════════════════════════════
   AUTH — Login / Registration
   ═══════════════════════════════════════════════════════════════ */
const Auth = {
  // Which sign-in providers the server has configured (Discord buttons stay hidden otherwise)
  async loadProviders() {
    try {
      const r = await fetch('/api/auth/providers');
      const p = r.ok ? await r.json() : {};
      this.providers = p;
      this.applyProviders();
    } catch {}
  },

  // Split out of loadProviders so it can run again whenever the auth markup is
  // re-inserted into the document (see App.restoreAuth).
  applyProviders() {
    const on = !!this.providers?.discord;
    const login = $('#discord-login-wrap');
    const reg   = $('#discord-register-wrap');
    if (login) login.style.display = on ? '' : 'none';
    if (reg)   reg.style.display   = on ? '' : 'none';
  },

  // Full-page redirect to Discord; the server brings the user back to /
  discord(mode) {
    const stay = mode === 'login' && $('#login-remember')?.checked ? '&stay=1' : '';
    window.location.href = `/api/auth/discord/start?mode=${mode}${stay}`;
  },

  // Shown after Discord redirects back with ?discord=<code>
  discordMessage(code) {
    const m = {
      linked: 'Discord linked to your account.',
      not_linked: 'No account is linked to that Discord user. Register with Discord, or sign in and link it from Settings.',
      email_taken: 'An account with your Discord email already exists. Sign in with your password, then link Discord from Settings.',
      already_linked: 'That Discord account is already linked to a different user.',
      disabled: 'This account has been disabled.',
      need_signin: 'Sign in first, then link Discord from Settings.',
      guest: 'Guests cannot link Discord. Create an account first.',
      denied: 'Discord sign-in was cancelled.',
      expired: 'That Discord sign-in expired. Please try again.',
      failed: 'Discord sign-in failed. Please try again.',
      not_configured: 'Discord sign-in is not set up on this server.',
    };
    return m[code] || '';
  },

  showTab(tab) {
    App.restoreAuth();
    $('#form-login').style.display    = tab === 'login'    ? 'flex' : 'none';
    $('#form-register').style.display = tab === 'register' ? 'flex' : 'none';
    $('#form-forgot').style.display   = 'none';
    $('#form-reset').style.display    = 'none';
    $$('.auth-tab').forEach(t => t.classList.remove('active'));
    $(`#tab-${tab}`)?.classList.add('active');
    $$('.auth-tabs').forEach(el => el.style.display = '');
  },

  showForgot() {
    App.restoreAuth();
    $('#form-login').style.display    = 'none';
    $('#form-register').style.display = 'none';
    $('#form-forgot').style.display   = 'flex';
    $('#form-reset').style.display    = 'none';
    $$('.auth-tab').forEach(t => t.classList.remove('active'));
    $$('.auth-tabs').forEach(el => el.style.display = 'none');
    $('#forgot-email').value = '';
    $('#forgot-error').style.display   = 'none';
    $('#forgot-success').style.display = 'none';
  },

  showReset() {
    App.restoreAuth();
    $('#form-login').style.display    = 'none';
    $('#form-register').style.display = 'none';
    $('#form-forgot').style.display   = 'none';
    $('#form-reset').style.display    = 'flex';
    $$('.auth-tabs').forEach(el => el.style.display = 'none');
    $('#reset-error').style.display   = 'none';
    $('#reset-success').style.display = 'none';
  },

  async forgotPassword(e) {
    e.preventDefault();
    const email   = $('#forgot-email').value.trim();
    const errEl   = $('#forgot-error');
    const succEl  = $('#forgot-success');
    errEl.style.display = succEl.style.display = 'none';
    try {
      await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      // Always show success — don't reveal whether email exists
      succEl.textContent = 'If that email is registered, a reset link is on its way. Check your inbox.';
      succEl.style.display = 'block';
      $('#forgot-email').value = '';
    } catch {
      errEl.textContent = 'Could not connect to server. Please try again.';
      errEl.style.display = 'block';
    }
  },

  async resetPassword(e) {
    e.preventDefault();
    const password = $('#reset-password').value;
    const confirm  = $('#reset-password-confirm').value;
    const errEl    = $('#reset-error');
    const succEl   = $('#reset-success');
    errEl.style.display = succEl.style.display = 'none';
    if (password !== confirm) {
      errEl.textContent = 'Passwords do not match.';
      errEl.style.display = 'block';
      return;
    }
    const token = new URLSearchParams(window.location.search).get('token');
    try {
      const r    = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password })
      });
      const data = await r.json();
      if (!r.ok) {
        errEl.textContent = data.error || 'Reset failed.';
        errEl.style.display = 'block';
        return;
      }
      succEl.textContent = 'Password updated! You can now sign in.';
      succEl.style.display = 'block';
      $('#reset-password').value = '';
      $('#reset-password-confirm').value = '';
      // Clear token from URL and switch to login after a short delay
      history.replaceState({}, '', location.pathname);
      setTimeout(() => Auth.showTab('login'), 2500);
    } catch {
      errEl.textContent = 'Could not connect to server. Please try again.';
      errEl.style.display = 'block';
    }
  },

  async login(e) {
    e.preventDefault();
    const username     = $('#login-username').value.trim();
    const password     = $('#login-password').value;
    const staySignedIn = $('#login-remember').checked;
    const errEl = $('#login-error');
    errEl.style.display = 'none';
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, staySignedIn })
      });
      const data = await r.json();
      if (!r.ok) {
        errEl.textContent = data.error || 'Login failed';
        errEl.style.display = 'block';
        return;
      }
      $('#form-login').reset();
      App.setUser(data);
      App.goHome();
    } catch {
      errEl.textContent = 'Could not connect to server. Please try again.';
      errEl.style.display = 'block';
    }
  },

  async enterAsGuest() {
    const btn = document.querySelector('.auth-guest-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Entering…'; }
    try {
      const r = await fetch('/api/auth/guest', { method: 'POST' });
      const data = await r.json();
      if (!r.ok) {
        toast(data.error || 'Could not start guest session.', 'error');
        return;
      }
      App.setUser(data);
      App.goHome();
    } catch {
      toast('Could not connect to server. Please try again.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Enter as Guest'; }
    }
  },

  async register(e) {
    e.preventDefault();
    const username = $('#reg-username').value.trim();
    const email    = $('#reg-email').value.trim();
    const password = $('#reg-password').value;
    const confirm  = $('#reg-password-confirm').value;
    const errEl = $('#reg-error');
    errEl.style.display = 'none';
    if (password !== confirm) {
      errEl.textContent = 'Passwords do not match.';
      errEl.style.display = 'block';
      $('#reg-password-confirm').focus();
      return;
    }
    try {
      const r = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password })
      });
      const data = await r.json();
      if (!r.ok) {
        errEl.textContent = data.error || 'Registration failed';
        errEl.style.display = 'block';
        return;
      }
      $('#form-register').reset();
      App.setUser(data);
      App.goHome();
    } catch {
      errEl.textContent = 'Could not connect to server. Please try again.';
      errEl.style.display = 'block';
    }
  },
};

/* ─── Debounce utility ───────────────────────────────────────── */
function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* ─── Sphere constants ───────────────────────────────────────── */
const SPHERE_NAMES = ['Correspondence','Entropy','Forces','Life','Matter','Mind','Prime','Spirit','Time'];

function formatSpheresRaw(raw, activeFilters = {}) {
  let s = raw || '';
  SPHERE_NAMES.forEach(n => {
    const cls = (n in activeFilters) ? 'sphere-highlight sphere-filtered' : 'sphere-highlight';
    s = s.replace(new RegExp(n, 'g'), `<span class="${cls}">${n}</span>`);
  });
  return s;
}

function canCast(rote, charSpheres) {
  if (!charSpheres || !Array.isArray(rote.spheres_parsed)) return true;
  const required = rote.spheres_parsed.filter(c => c.required);
  return required.every(comp =>
    comp.alternatives.some(alt => {
      const level = charSpheres[alt.sphere.toLowerCase()] || 0;
      return level >= alt.min;
    })
  );
}

/* ═══════════════════════════════════════════════════════════════
   GRIMOIRE — Rote browser + custom content hub
   ═══════════════════════════════════════════════════════════════ */
const Grimoire = {
  PAGE_SIZES: [30, 50],
  state: {
    activeTab: 'rotes',  // 'rotes' | 'merits-flaws' | 'backgrounds'
    search: '', chapter: '', faction: '', book: '',
    sphereFilters: {},   // { SphereName: { rating: 1-5, mode: 'upto'|'exact' } }
    page: 1, limit: 30, total: 0, pages: 0,   // 30 or 50 rows a page (Grimoire.PAGE_SIZES)
    chapters: [], factions: [], books: [],
    rotes: [],
    loading: false,
    castableOnly: false,
    charSpheres: null,
    mfSearch: '', mfKind: 'all', mfSource: 'all',  // merits-flaws tab filters
    bgSearch: '',                 // backgrounds tab filter
  },

  init(charSpheres = null, forChar = null) {
    // Opened from a character: castable-only over that character's Spheres
    if (forChar) {
      charSpheres = Object.fromEntries(Object.entries(forChar.spheres || {})
        .filter(([, v]) => (parseInt(v, 10) || 0) > 0).map(([k, v]) => [k.toLowerCase(), parseInt(v, 10)]));
    }
    this.state.forChar = forChar ? {
      id: forChar.id, name: forChar.name || 'This character',
      fallen: forChar.affiliation === 'Nephandi',
      spheres: charSpheres, char: forChar,
    } : null;
    this.state.charSpheres   = charSpheres;
    this.state.search        = '';
    this.state.chapter       = '';
    this.state.faction       = '';
    this.state.book          = '';
    this.state.sphereFilters = {};
    this.state.page          = 1;
    const savedSize = parseInt(UiPrefs.get('grimoirePageSize', 30), 10);
    this.state.limit         = this.PAGE_SIZES.includes(savedSize) ? savedSize : 30;
    this.state.castableOnly  = !!forChar;
    this._castCache          = null;
    this.state.mfSearch      = '';
    this.state.mfSource      = 'all';
    this.state.mfKind        = 'all';
    this.state.bgSearch      = '';
    // When opened from a character sheet, always land on Rotes
    if (charSpheres) this.state.activeTab = 'rotes';
    this.renderShell();
    this._renderActiveTab();
  },

  _renderActiveTab() {
    if (this.state.activeTab === 'rotes') {
      this._renderRotesTab();
    } else if (this.state.activeTab === 'merits-flaws') {
      this._renderMFTab();
    } else if (this.state.activeTab === 'backgrounds') {
      this._renderBgTab();
    } else if (this.state.activeTab === 'wonders') {
      this._renderWondersTab();
    }
  },

  _renderRotesTab() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;
    tc.innerHTML = `
      <div id="grimoire-custom-rotes-section"></div>
      <div id="grimoire-filters"></div>
      <div class="grimoire-stats" id="grimoire-stats"></div>
      <div id="grimoire-results"><div class="grimoire-loading">Loading rotes…</div></div>
      <div id="grimoire-pagination"></div>`;
    this._renderCustomRotesSection();
    if (!this.state.chapters.length) {
      this.loadChapters();
    } else {
      this.renderFilters();
      this.fetchRotes();
    }
  },

  renderShell() {
    const content = $('#grimoire-content');
    if (!content) return;
    const t = this.state.activeTab;
    content.innerHTML = `
      <div class="grimoire-container">
        <div class="grimoire-title">The Grimoire</div>
        <div class="grimoire-subtitle">A repository of rotes, custom content, and other magical knowledge.</div>
        <div class="grimoire-tab-bar">
          <button class="grimoire-tab${t==='rotes'?' active':''}" data-tab="rotes">⊕ Rotes</button>
          <button class="grimoire-tab${t==='merits-flaws'?' active':''}" data-tab="merits-flaws">✦ Merits &amp; Flaws</button>
          <button class="grimoire-tab${t==='backgrounds'?' active':''}" data-tab="backgrounds">⊡ Backgrounds</button>
          <button class="grimoire-tab${t==='wonders'?' active':''}" data-tab="wonders">⊙ Wonders</button>
        </div>
        <div id="grimoire-tab-content"></div>
      </div>`;
    content.querySelectorAll('.grimoire-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.state.activeTab = btn.dataset.tab;
        content.querySelectorAll('.grimoire-tab').forEach(b => b.classList.toggle('active', b === btn));
        this._renderActiveTab();
      });
    });
  },

  async loadChapters() {
    try {
      const [chapR, factR, bookR] = await Promise.all([
        fetch('/api/rotes/chapters'),
        fetch('/api/rotes/factions'),
        fetch('/api/rotes/books'),
      ]);
      this.state.chapters  = chapR.ok  ? await chapR.json()  : [];
      this.state.factions  = factR.ok  ? await factR.json()  : [];
      this.state.books     = bookR.ok  ? await bookR.json()  : [];
    } catch {
      this.state.chapters = []; this.state.factions = []; this.state.books = [];
    }
    this.renderFilters();
    this.fetchRotes();
  },

  // ── Merits & Flaws tab ────────────────────────────────────────────────────

  async _renderMFTab() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;
    tc.innerHTML = '<div class="grimoire-loading">Loading…</div>';
    await Promise.all([_loadUserCustomMF(), _loadChronicleCustom()]);
    this._renderMFContent();
  },

  _renderMFContent() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;

    // Preserve open/collapsed state of <details> elements before re-render
    const openState = {};
    tc.querySelectorAll('details[data-key]').forEach(d => { openState[d.dataset.key] = d.open; });

    const CATS     = ['Physical', 'Mental', 'Social', 'Supernatural'];
    const custom   = _getUserCustomMF();
    const isGuest  = App.currentUser?.role === 'guest';
    const q        = (this.state.mfSearch || '').toLowerCase().trim();
    const kindFilter = this.state.mfKind || 'all';

    const _matchSearch = item => !q || item.name.toLowerCase().includes(q) || (item.description || '').toLowerCase().includes(q);
    const srcFilter = this.state.mfSource || 'all';
    const _matchSource = item => {
      if (srcFilter === 'all') return true;
      if (srcFilter === 'core') return !mfIsFallen(item);
      if (srcFilter === 'fallen') return mfIsFallen(item) && !mfIsInvestment(item);
      if (srcFilter === 'investment') return mfIsInvestment(item);
      return true;
    };

    // ── Custom M&F section (dedicated, with CRUD) ────────────────────────────
    const _buildCustomSection = () => {
      if (isGuest) return '';
      const custKey  = 'section-custom';
      const custOpen = openState[custKey] !== false; // default open
      const filtered = custom.filter(x =>
        (kindFilter === 'all' || x.kind === kindFilter) && _matchSearch(x)
      );
      const custFormKey = 'custom-top';
      return `
        <details class="gmf-section gmf-section-custom" data-key="${custKey}"${custOpen ? ' open' : ''}>
          <summary class="gmf-section-summary">
            <span class="gmf-section-title">My Custom Merits &amp; Flaws</span>
            <span class="gmf-section-count">${filtered.length}</span>
            <span class="gmf-section-caret"></span>
          </summary>
          <div class="gmf-custom-top-actions">
            <button class="btn-secondary btn-sm" id="btn-gmf-new-merit">＋ New Merit</button>
            <button class="btn-secondary btn-sm" id="btn-gmf-new-flaw">＋ New Flaw</button>
          </div>
          <div id="gmf-merit-form" class="gmf-form" style="display:none"></div>
          <div id="gmf-flaw-form" class="gmf-form" style="display:none"></div>
          ${filtered.length
            ? `<div class="gmf-cat-items gmf-custom-items">${filtered.map(x => this._gmfItemHTML({ ...x, _custom: true })).join('')}</div>`
            : `<p class="gmf-empty">No custom merits or flaws yet. Click ＋ New Merit or ＋ New Flaw to create one.</p>`}
        </details>`;
    };

    // ── Built-in M&F sections (Physical/Mental/Social/Supernatural only) ──────
    const _buildSection = (kind) => {
      if (kindFilter !== 'all' && kindFilter !== kind) return '';
      const title    = kind === 'merit' ? 'Merits' : 'Flaws';
      // Built-ins only — custom items have their own section above
      // The Fallen Merits, Flaws and Infernal Investments live in FALLEN, not
      // in M20, so reading M20.MERITS alone left all 24 of them out of the
      // Grimoire — they were only ever visible inside a Nephandi creator.
      const fallen = (typeof FALLEN === 'undefined' || !FALLEN) ? []
        : (kind === 'merit' ? FALLEN.meritRows() : FALLEN.flawRows());
      const builtins = [...(kind === 'merit' ? M20.MERITS : M20.FLAWS), ...fallen]
        .map(m => ({ ...m, _builtin: true }))
        .filter(x => _matchSource(x) && _matchSearch(x));
      if (!builtins.length) return '';

      const catGroups = CATS.map(cat => {
        const catItems = builtins.filter(x => x.category === cat);
        if (!catItems.length) return '';
        const key = `${kind}-${cat}`;
        const isOpen = openState[key] === true; // default collapsed
        return `<details class="gmf-cat-group" data-key="${key}"${isOpen ? ' open' : ''}>
          <summary class="gmf-cat-label">${cat} <span class="gmf-cat-count">(${catItems.length})</span></summary>
          <div class="gmf-cat-items">
            ${catItems.map(item => this._gmfItemHTML(item)).join('')}
          </div>
        </details>`;
      }).join('');

      const secKey  = `section-${kind}`;
      const secOpen = openState[secKey] !== false;
      const total   = builtins.length;
      return `
        <details class="gmf-section" data-key="${secKey}"${secOpen ? ' open' : ''}>
          <summary class="gmf-section-summary">
            <span class="gmf-section-title">${title}</span>
            <span class="gmf-section-count">${total}</span>
            <span class="gmf-section-caret"></span>
          </summary>
          ${catGroups || `<p class="gmf-empty">No matching ${title.toLowerCase()}.</p>`}
        </details>`;
    };

    const builtMeritSection = _buildSection('merit');
    const builtFlawSection  = _buildSection('flaw');

    // ── Chronicle custom M&F sections (one per chronicle the user belongs to) ──
    const _buildChronSection = () => {
      const chronData = _getChronicleCustom();
      return chronData.map(chron => {
        const items = (chron.merits_flaws || []).filter(x =>
          (kindFilter === 'all' || x.kind === kindFilter) && _matchSearch(x)
        );
        if (!items.length) return '';
        const key = `chron-${chron.id}`;
        const isOpen = openState[key] !== false;
        return `
          <details class="gmf-section gmf-section-chronicle" data-key="${key}"${isOpen ? ' open' : ''}>
            <summary class="gmf-section-summary">
              <span class="gmf-section-title">⊕ ${escHtml(chron.name)}</span>
              <span class="gmf-section-count">${items.length}</span>
              <span class="gmf-section-caret"></span>
            </summary>
            <div class="gmf-cat-items gmf-custom-items">
              ${items.map(x => this._gmfItemHTML({ ...x, _chronicle: true })).join('')}
            </div>
          </details>`;
      }).join('');
    };

    tc.innerHTML = `
      <div class="gmf-container">
        <div class="gmf-filter-bar">
          <input type="search" class="gmf-search-input" placeholder="Search merits &amp; flaws…"
            value="${escHtml(this.state.mfSearch || '')}" autocomplete="off" />
          <div class="gmf-kind-tabs">
            <button class="gmf-kind-btn${kindFilter==='all'?' active':''}" data-kind="all">All</button>
            <button class="gmf-kind-btn${kindFilter==='merit'?' active':''}" data-kind="merit">Merits</button>
            <button class="gmf-kind-btn${kindFilter==='flaw'?' active':''}" data-kind="flaw">Flaws</button>
          </div>
          <select class="gmf-source-select" aria-label="Filter by book">
            <option value="all"${srcFilter==='all'?' selected':''}>All books</option>
            <option value="core"${srcFilter==='core'?' selected':''}>Core</option>
            <option value="fallen"${srcFilter==='fallen'?' selected':''}>Book of the Fallen</option>
            <option value="investment"${srcFilter==='investment'?' selected':''}>Infernal Investments</option>
          </select>
        </div>
        ${_buildCustomSection()}
        ${_buildChronSection()}
        ${builtMeritSection ? '<hr class="gmf-divider" />' + builtMeritSection : ''}
        ${builtFlawSection  ? '<hr class="gmf-divider" />' + builtFlawSection  : ''}
      </div>`;

    // Wire up filter bar
    tc.querySelector('.gmf-search-input')?.addEventListener('input', e => {
      this.state.mfSearch = e.target.value;
      this._renderMFContent();
    });
    tc.querySelectorAll('.gmf-kind-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.state.mfKind = btn.dataset.kind;
        this._renderMFContent();
      });
    });
    tc.querySelector('.gmf-source-select')?.addEventListener('change', e => {
      this.state.mfSource = e.target.value;
      this._renderMFContent();
    });

    // "Full text" — delegated from the tab content, which survives every
    // re-render of the list, and looking the row up again rather than carrying
    // the whole object through a data attribute.
    if (!tc.dataset.readDelegated) {
      tc.dataset.readDelegated = '1';
      tc.addEventListener('click', e => {
        const btn = e.target.closest('.gmf-read-btn');
        if (!btn) return;
        e.stopPropagation();
        const id = btn.dataset.id;
        const fallen = (typeof FALLEN === 'undefined' || !FALLEN) ? []
          : [...FALLEN.meritRows(), ...FALLEN.flawRows()];
        const pool = [...M20.MERITS, ...M20.FLAWS, ...fallen,
          ..._getUserCustomMF().map(x => ({ ...x, custom: true })),
          ..._getChronicleCustom().flatMap(ch => ch.merits_flaws || [])];
        const item = pool.find(x => String(x.id) === id);
        if (item) showTraitText(item);
      });
    }

    this._attachMFListeners(tc);
  },

  _gmfItemHTML(item) {
    const isCustom  = !!item._custom;
    // Cost display: numeric → "N pt/pts"; string with non-digits → show as-is
    const rawCost   = item.cost != null ? String(item.cost) : null;
    const costStr   = rawCost == null ? '—'
      : /^\d+$/.test(rawCost) ? (rawCost + (rawCost === '1' ? ' pt' : ' pts'))
      : rawCost;
    // 'M20 p. N' was printed against every built-in, which is wrong for the
    // Fallen rows: their page numbers belong to Book of the Fallen.
    const pageText  = mfPageText(item);
    const pageRef   = pageText ? `<span class="gmf-item-page">${escHtml(pageText)}</span>` : '';
    const custBadge = mfBadgesHTML(item);
    const repFlag   = item.repeatable ? `<span class="gmf-item-flag">Repeatable</span>` : '';
    const desc      = item.description
      ? `<div class="gmf-item-desc">${escHtml(item.description)}</div>` : '';
    // Only the Fallen traits have a stored passage; for the rest this opens the
    // summary with its page citation, and says which of the two it is showing.
    const readBtn   = `<button type="button" class="btn-ghost btn-sm gmf-read-btn" data-id="${escHtml(String(item.id ?? ''))}" data-kind="${item._kindHint || ''}">Full text</button>`;
    const actions   = isCustom
      ? `<div class="gmf-item-actions">
           <button class="btn-ghost btn-sm gmf-edit-btn" data-id="${item.id}">Edit</button>
           <button class="btn-ghost btn-sm gmf-del-btn delete" data-id="${item.id}">Delete</button>
         </div>`
      : '';
    return `<div class="gmf-item${isCustom ? ' gmf-item-custom' : ''}" data-id="${item.id ?? ''}">
      <div class="gmf-item-cost">${costStr}</div>
      <div class="gmf-item-main">
        <div class="gmf-item-name">${escHtml(item.name)}${custBadge}${repFlag}</div>
        ${pageRef}${desc}
        <div class="gmf-item-tools">${readBtn}</div>
      </div>
      ${actions}
    </div>`;
  },

  _gmfFormHTML(kind, item = null) {
    const isEdit = !!item;
    const CATS   = ['Physical', 'Mental', 'Social', 'Supernatural'];
    const cat    = item?.category || 'Social';
    const catOpts = CATS.map(c => `<option value="${c}"${c === cat ? ' selected' : ''}>${c}</option>`).join('');
    return `<div class="gmf-form-inner" data-kind="${kind}" data-id="${item?.id ?? ''}">
      <div class="gmf-form-row">
        <div class="gmf-form-field">
          <label>Name</label>
          <input type="text" class="form-input gmf-f-name" value="${escHtml(item?.name || '')}" placeholder="${kind === 'merit' ? 'Merit name…' : 'Flaw name…'}" maxlength="80" />
        </div>
        <div class="gmf-form-field">
          <label>Category</label>
          <select class="form-input gmf-f-cat">${catOpts}</select>
        </div>
        <div class="gmf-form-field gmf-field-cost">
          <label>Cost <span class="form-hint">(e.g. 2 or "1 or 3")</span></label>
          <input type="text" class="form-input gmf-f-cost" value="${escHtml(String(item?.cost ?? '1'))}" placeholder="1" maxlength="20" />
        </div>
        <div class="gmf-form-field gmf-field-rep">
          <label class="gmf-rep-label">
            <input type="checkbox" class="gmf-f-rep" ${item?.repeatable ? 'checked' : ''} />
            Repeatable
          </label>
        </div>
      </div>
      <div class="gmf-form-field">
        <label>Description <span class="form-hint">(optional)</span></label>
        <textarea class="form-input gmf-f-desc" rows="2" maxlength="500" placeholder="Rules text or flavor…">${escHtml(item?.description || '')}</textarea>
      </div>
      <div class="gmf-form-actions">
        <button class="btn-primary btn-sm gmf-save-btn">${isEdit ? 'Save Changes' : 'Create ' + (kind === 'merit' ? 'Merit' : 'Flaw')}</button>
        <button class="btn-ghost btn-sm gmf-cancel-btn">Cancel</button>
      </div>
    </div>`;
  },

  _attachMFListeners(tc) {
    // New merit / new flaw buttons
    ['merit', 'flaw'].forEach(kind => {
      const newBtn  = $(`#btn-gmf-new-${kind}`, tc);
      const formDiv = $(`#gmf-${kind}-form`, tc);
      if (newBtn && formDiv) {
        newBtn.addEventListener('click', () => {
          formDiv.innerHTML = this._gmfFormHTML(kind);
          formDiv.style.display = '';
          formDiv.querySelector('.gmf-f-name')?.focus();
          this._attachFormListeners(formDiv, kind);
        });
      }
    });

    // Edit / Delete buttons (delegated)
    tc.addEventListener('click', async e => {
      const editBtn = e.target.closest('.gmf-edit-btn');
      const delBtn  = e.target.closest('.gmf-del-btn');

      if (editBtn) {
        const id = parseInt(editBtn.dataset.id);
        const item = _getUserCustomMF().find(x => x.id === id);
        if (!item) return;
        const kind    = item.kind;
        const formDiv = $(`#gmf-${kind}-form`, tc);
        if (!formDiv) return;
        formDiv.innerHTML = this._gmfFormHTML(kind, item);
        formDiv.style.display = '';
        formDiv.querySelector('.gmf-f-name')?.focus();
        this._attachFormListeners(formDiv, kind, id);
        // Scroll to form
        formDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      if (delBtn) {
        const id = parseInt(delBtn.dataset.id);
        const item = _getUserCustomMF().find(x => x.id === id);
        if (!item) return;
        if (!confirm(`Delete "${item.name}"? This cannot be undone.`)) return;
        try {
          const r = await fetch(`/api/custom/merits-flaws/${id}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          _invalidateUserCustomMF();
          await _loadUserCustomMF();
          this._renderMFContent();
          toast(`"${item.name}" deleted.`);
        } catch { toast('Failed to delete.', 'error'); }
      }
    });
  },

  _attachFormListeners(formDiv, kind, editId = null) {
    const saveBtn   = formDiv.querySelector('.gmf-save-btn');
    const cancelBtn = formDiv.querySelector('.gmf-cancel-btn');

    cancelBtn?.addEventListener('click', () => {
      formDiv.style.display = 'none';
      formDiv.innerHTML = '';
    });

    saveBtn?.addEventListener('click', async () => {
      const name       = formDiv.querySelector('.gmf-f-name')?.value?.trim() || '';
      const category   = formDiv.querySelector('.gmf-f-cat')?.value || 'Social';
      const cost       = formDiv.querySelector('.gmf-f-cost')?.value?.trim() || '1';
      const repeatable = formDiv.querySelector('.gmf-f-rep')?.checked ? 1 : 0;
      const description = formDiv.querySelector('.gmf-f-desc')?.value?.trim() || '';

      if (!name) { toast('Name is required.', 'error'); return; }

      try {
        let r;
        if (editId) {
          r = await fetch(`/api/custom/merits-flaws/${editId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, category, cost, repeatable, description }),
          });
        } else {
          r = await fetch('/api/custom/merits-flaws', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind, name, category, cost, repeatable, description }),
          });
        }
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed');
        _invalidateUserCustomMF();
        await _loadUserCustomMF();
        this._renderMFContent();
        toast(editId ? `"${name}" updated.` : `"${name}" created.`);
      } catch (err) { toast(err.message || 'Failed to save.', 'error'); }
    });
  },

  // ── Custom Rotes section (top of Rotes tab) ──────────────────────────────

  async _renderCustomRotesSection() {
    const sec = $('#grimoire-custom-rotes-section');
    if (!sec) return;
    await Promise.all([_loadUserCustomRotes(), _loadChronicleCustom()]);
    this._refreshCustomRotesSection();
  },

  _refreshCustomRotesSection() {
    const sec = $('#grimoire-custom-rotes-section');
    if (!sec) return;
    const items   = _getUserCustomRotes();
    const isGuest = App.currentUser?.role === 'guest';
    const formId  = 'gcr-form';

    const itemsHTML = items.length
      ? items.map(r => {
          const spheres = (() => { try { return JSON.parse(r.spheres || '{}'); } catch { return {}; } })();
          const spStr = Object.entries(spheres).filter(([,v]) => v > 0).map(([s,v]) => `${s} ${v}`).join(', ') || '—';
          return `<div class="gcr-item" data-id="${r.id}">
            <div class="gcr-item-main">
              <span class="gcr-item-name">${escHtml(r.name)}</span>
              <span class="mf-custom-badge">CUSTOM</span>
              ${r.source ? `<span class="gcr-item-source">${escHtml(r.source)}</span>` : ''}
            </div>
            <div class="gcr-item-spheres">${escHtml(spStr)}</div>
            ${r.description ? `<div class="gcr-item-desc">${escHtml(r.description)}</div>` : ''}
            <div class="gcr-item-actions">
              <button class="btn-ghost btn-sm gcr-edit-btn" data-id="${r.id}">Edit</button>
              <button class="btn-ghost btn-sm gcr-del-btn delete" data-id="${r.id}">Delete</button>
            </div>
          </div>`;
        }).join('')
      : '';

    // Chronicle custom rotes (read-only, from all chronicles the user belongs to)
    const chronData = _getChronicleCustom();
    const chronRotesHTML = chronData.map(chron => {
      const rotes = chron.rotes || [];
      if (!rotes.length) return '';
      const rowsHTML = rotes.map(r => {
        const sp = (() => { try { return JSON.parse(r.spheres || '{}'); } catch { return {}; } })();
        const spStr = Object.entries(sp).filter(([,v])=>v>0).map(([s,v])=>`${s} ${v}`).join(', ')||'—';
        return `<div class="gcr-item gcr-item-chronicle">
          <div class="gcr-item-main">
            <span class="gcr-item-name">${escHtml(r.name)}</span>
            <span class="mf-custom-badge">CHRONICLE</span>
            ${r.source ? `<span class="gcr-item-source">${escHtml(r.source)}</span>` : ''}
          </div>
          <div class="gcr-item-spheres">${escHtml(spStr)}</div>
          ${r.description ? `<div class="gcr-item-desc">${escHtml(r.description)}</div>` : ''}
        </div>`;
      }).join('');
      return `<div class="gcr-section gcr-section-chronicle">
        <div class="gcr-section-header">
          <span class="gcr-section-title">⊕ ${escHtml(chron.name)}</span>
        </div>
        <div class="gcr-items">${rowsHTML}</div>
      </div>`;
    }).join('');

    sec.innerHTML = `
      <div class="gcr-section">
        <div class="gcr-section-header">
          <span class="gcr-section-title">Custom Rotes</span>
          ${!isGuest ? `<button class="btn-secondary btn-sm" id="gcr-new-btn">＋ Add Custom Rote</button>` : ''}
        </div>
        <div id="${formId}" class="gmf-form" style="display:none"></div>
        ${items.length ? `<div class="gcr-items">${itemsHTML}</div>` : ''}
      </div>
      ${chronRotesHTML}`;

    sec.querySelector('#gcr-new-btn')?.addEventListener('click', () => {
      const fd = sec.querySelector(`#${formId}`);
      if (!fd) return;
      fd.innerHTML = this._gcrFormHTML();
      fd.style.display = '';
      fd.querySelector('.gmf-f-name')?.focus();
      this._attachGcrFormListeners(fd);
    });

    sec.addEventListener('click', async e => {
      const editBtn = e.target.closest('.gcr-edit-btn');
      const delBtn  = e.target.closest('.gcr-del-btn');

      if (editBtn) {
        const id   = parseInt(editBtn.dataset.id);
        const item = _getUserCustomRotes().find(x => x.id === id);
        if (!item) return;
        const fd = sec.querySelector(`#${formId}`);
        if (!fd) return;
        fd.innerHTML = this._gcrFormHTML(item);
        fd.style.display = '';
        fd.querySelector('.gmf-f-name')?.focus();
        this._attachGcrFormListeners(fd, id);
        fd.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      if (delBtn) {
        const id   = parseInt(delBtn.dataset.id);
        const item = _getUserCustomRotes().find(x => x.id === id);
        if (!item) return;
        if (!confirm(`Delete rote "${item.name}"? This cannot be undone.`)) return;
        try {
          const r = await fetch(`/api/custom/rotes/${id}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          _invalidateUserCustomRotes();
          await _loadUserCustomRotes();
          this._refreshCustomRotesSection();
          toast(`"${item.name}" deleted.`);
        } catch { toast('Failed to delete.', 'error'); }
      }
    });
  },

  _gcrFormHTML(item = null) {
    const isEdit = !!item;
    const spheres = item ? (() => { try { return JSON.parse(item.spheres || '{}'); } catch { return {}; } })() : {};
    const sphereDots = SPHERE_NAMES.map(s => {
      const v = spheres[s] || 0;
      const dotSpans = [1,2,3,4,5].map(i =>
        `<span class="g-dot${i <= v ? ' filled' : ''}" data-sphere="${s}" data-val="${i}"></span>`
      ).join('');
      return `<div class="gcr-sphere-row">
        <span class="gcr-sphere-name">${s}</span>
        <div class="g-sphere-dots gcr-dots" data-sphere="${s}" data-val="${v}">${dotSpans}</div>
      </div>`;
    }).join('');
    return `<div class="gmf-form-inner" data-id="${item?.id ?? ''}">
      <div class="gmf-form-title">${isEdit ? 'Edit Rote' : 'New Custom Rote'}</div>
      <div class="gmf-form-row">
        <div class="gmf-form-field">
          <label>Name</label>
          <input type="text" class="form-input gmf-f-name" value="${escHtml(item?.name || '')}" placeholder="Rote name…" maxlength="80" />
        </div>
        <div class="gmf-form-field" style="flex:0 0 200px">
          <label>Source / Book (optional)</label>
          <input type="text" class="form-input gcr-f-source" value="${escHtml(item?.source || '')}" placeholder="e.g. M20 p. 142" maxlength="80" />
        </div>
      </div>
      <div class="gmf-form-field" style="margin-bottom:0.6rem">
        <label>Description (optional)</label>
        <textarea class="form-input gmf-f-desc" rows="2" maxlength="1000" placeholder="What does this rote do?">${escHtml(item?.description || '')}</textarea>
      </div>
      <div class="gcr-spheres-label">Sphere Requirements</div>
      <div class="gcr-sphere-grid">${sphereDots}</div>
      <div class="gmf-form-actions">
        <button class="btn-primary btn-sm gmf-save-btn">${isEdit ? 'Save Changes' : 'Create Rote'}</button>
        <button class="btn-ghost btn-sm gmf-cancel-btn">Cancel</button>
      </div>
    </div>`;
  },

  _attachGcrFormListeners(fd, editId = null) {
    // Dot clicks for sphere selection
    fd.querySelectorAll('.gcr-dots').forEach(group => {
      group.addEventListener('click', e => {
        const dot = e.target.closest('.g-dot');
        if (!dot) return;
        const sphere = group.dataset.sphere;
        const val    = parseInt(dot.dataset.val, 10);
        const cur    = parseInt(group.dataset.val, 10) || 0;
        const newVal = cur === val ? 0 : val;
        group.dataset.val = newVal;
        group.querySelectorAll('.g-dot').forEach((d, i) => {
          d.classList.toggle('filled', i + 1 <= newVal);
        });
      });
    });

    fd.querySelector('.gmf-cancel-btn')?.addEventListener('click', () => {
      fd.style.display = 'none';
      fd.innerHTML = '';
    });

    fd.querySelector('.gmf-save-btn')?.addEventListener('click', async () => {
      const name   = fd.querySelector('.gmf-f-name')?.value?.trim() || '';
      const source = fd.querySelector('.gcr-f-source')?.value?.trim() || '';
      const desc   = fd.querySelector('.gmf-f-desc')?.value?.trim() || '';
      if (!name) { toast('Name is required.', 'error'); return; }
      const spheres = {};
      fd.querySelectorAll('.gcr-dots').forEach(g => {
        const v = parseInt(g.dataset.val, 10) || 0;
        if (v > 0) spheres[g.dataset.sphere] = v;
      });
      try {
        let r;
        if (editId) {
          r = await fetch(`/api/custom/rotes/${editId}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, spheres, description: desc, source }),
          });
        } else {
          r = await fetch('/api/custom/rotes', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, spheres, description: desc, source }),
          });
        }
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed');
        _invalidateUserCustomRotes();
        await _loadUserCustomRotes();
        this._refreshCustomRotesSection();
        toast(editId ? `"${name}" updated.` : `"${name}" created.`);
      } catch (err) { toast(err.message || 'Failed to save.', 'error'); }
    });
  },

  // ── Backgrounds tab ──────────────────────────────────────────────────────

  async _renderBgTab() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;
    tc.innerHTML = '<div class="grimoire-loading">Loading…</div>';
    await _loadUserCustomBg();
    this._renderBgContent();
  },

  _renderBgContent() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;

    const openState = {};
    tc.querySelectorAll('details[data-key]').forEach(d => { openState[d.dataset.key] = d.open; });

    const isGuest  = App.currentUser?.role === 'guest';
    const q        = (this.state.bgSearch || '').toLowerCase().trim();
    const customs  = _getUserCustomBg();

    const _matchBg = bg => !q || bg.name.toLowerCase().includes(q) || (bg.description || '').toLowerCase().includes(q);

    const builtinItems = M20.BACKGROUNDS.filter(_matchBg);
    const customItems  = customs.filter(_matchBg);

    const _bgItemHTML = bg => {
      const isCustom = !!bg._custom;
      const maxDots  = bg.max_dots || bg.max || 5;
      const dotsStr  = Array.from({ length: Math.min(maxDots, 10) }, (_, i) =>
        `<span class="bg-dot-preview${i < 5 ? ' filled' : ''}"></span>`
      ).join('');
      const custBadge = isCustom ? `<span class="mf-custom-badge">CUSTOM</span>` : '';
      const pageRef   = bg.page != null
        ? `<span class="gmf-item-page">${typeof bg.page === 'string' ? bg.page : 'M20 p. ' + bg.page}</span>`
        : '';
      const actions   = isCustom
        ? `<div class="gmf-item-actions">
             <button class="btn-ghost btn-sm bg-edit-btn" data-id="${bg.id}">Edit</button>
             <button class="btn-ghost btn-sm bg-del-btn delete" data-id="${bg.id}">Delete</button>
           </div>`
        : '';
      const levelsHTML = (bg.levels && bg.levels.length)
        ? `<ol class="bg-levels-list">${bg.levels.map((l, i) => `<li class="bg-level"><span class="bg-level-dot">${i+1}.</span>${escHtml(l)}</li>`).join('')}</ol>`
        : '';
      return `<details class="bg-item${isCustom ? ' bg-item-custom' : ''}" data-id="${bg.id ?? bg.name}">
        <summary class="bg-item-summary">
          <span class="bg-item-name">${escHtml(bg.name)}${custBadge}</span>
          <span class="bg-item-meta">
            <span class="bg-max-dots" title="Max ${maxDots} dots">max ${maxDots}</span>
            ${pageRef}${actions}
          </span>
        </summary>
        <div class="bg-item-body">
          ${bg.description ? `<div class="bg-item-desc">${escHtml(bg.description)}</div>` : ''}
          ${bg.note ? `<div class="bg-item-note">${escHtml(bg.note)}</div>` : ''}
          ${levelsHTML}
        </div>
      </details>`;
    };

    const bgFormId = 'gbg-form';
    const allSecKey = 'bg-all';
    const customSecKey = 'bg-custom';
    const allSecOpen = openState[allSecKey] !== false;
    const customSecOpen = openState[customSecKey] !== false;

    const builtinSection = builtinItems.length
      ? `<details class="gmf-section" data-key="${allSecKey}"${allSecOpen ? ' open' : ''}>
          <summary class="gmf-section-summary">
            <span class="gmf-section-title">M20 Backgrounds</span>
            <span class="gmf-section-count">${builtinItems.length}</span>
            <span class="gmf-section-caret"></span>
          </summary>
          <div class="bg-items-list">${builtinItems.map(_bgItemHTML).join('')}</div>
        </details>`
      : `<p class="gmf-empty">No backgrounds match your search.</p>`;

    const customSection = `
      <details class="gmf-section" data-key="${customSecKey}"${customSecOpen ? ' open' : ''}>
        <summary class="gmf-section-summary">
          <span class="gmf-section-title">Custom Backgrounds</span>
          <span class="gmf-section-count">${customItems.length}</span>
          <span class="gmf-section-caret"></span>
        </summary>
        <div id="${bgFormId}" class="gmf-form" style="display:none"></div>
        ${customItems.length
          ? `<div class="bg-items-list">${customItems.map(x => _bgItemHTML({ ...x, _custom: true })).join('')}</div>`
          : `<p class="gmf-empty">No custom backgrounds yet.</p>`}
      </details>`;

    tc.innerHTML = `
      <div class="gmf-container">
        <div class="gmf-filter-bar">
          <input type="search" class="gmf-search-input" placeholder="Search backgrounds…"
            value="${escHtml(this.state.bgSearch || '')}" autocomplete="off" />
          ${!isGuest ? `
          <div class="gmf-top-actions">
            <button class="btn-secondary btn-sm" id="gbg-new-btn">＋ Add Custom Background</button>
          </div>` : ''}
        </div>
        <div id="gbg-form-top" class="gmf-form" style="display:none"></div>
        ${builtinSection}
        <hr class="gmf-divider" />
        ${customSection}
      </div>`;

    tc.querySelector('.gmf-search-input')?.addEventListener('input', e => {
      this.state.bgSearch = e.target.value;
      this._renderBgContent();
    });

    tc.querySelector('#gbg-new-btn')?.addEventListener('click', () => {
      const fd = tc.querySelector('#gbg-form-top');
      if (!fd) return;
      fd.innerHTML = this._bgFormHTML();
      fd.style.display = '';
      fd.querySelector('.gmf-f-name')?.focus();
      this._attachBgFormListeners(fd, tc);
    });

    tc.addEventListener('click', async e => {
      const editBtn = e.target.closest('.bg-edit-btn');
      const delBtn  = e.target.closest('.bg-del-btn');

      if (editBtn) {
        const id   = parseInt(editBtn.dataset.id);
        const item = _getUserCustomBg().find(x => x.id === id);
        if (!item) return;
        const fd   = tc.querySelector(`#${bgFormId}`);
        if (!fd) return;
        fd.innerHTML = this._bgFormHTML(item);
        fd.style.display = '';
        fd.querySelector('.gmf-f-name')?.focus();
        this._attachBgFormListeners(fd, tc, id);
        fd.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      if (delBtn) {
        const id   = parseInt(delBtn.dataset.id);
        const item = _getUserCustomBg().find(x => x.id === id);
        if (!item) return;
        if (!confirm(`Delete background "${item.name}"? This cannot be undone.`)) return;
        try {
          const r = await fetch(`/api/custom/backgrounds/${id}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          _invalidateUserCustomBg();
          await _loadUserCustomBg();
          this._renderBgContent();
          toast(`"${item.name}" deleted.`);
        } catch { toast('Failed to delete.', 'error'); }
      }
    });
  },

  _bgFormHTML(item = null) {
    const isEdit = !!item;
    const dots = Math.min(Math.max(parseInt(item?.max_dots) || 5, 1), 10);
    return `<div class="gmf-form-inner" data-id="${item?.id ?? ''}">
      <div class="gmf-form-title">${isEdit ? 'Edit Custom Background' : 'New Custom Background'}</div>
      <div class="gmf-form-row">
        <div class="gmf-form-field">
          <label>Name</label>
          <input type="text" class="form-input gmf-f-name" value="${escHtml(item?.name || '')}" placeholder="Background name…" maxlength="80" />
        </div>
        <div class="gmf-form-field gmf-field-cost">
          <label>Max Dots (1–10)</label>
          <input type="number" class="form-input gbg-f-dots" value="${dots}" min="1" max="10" />
        </div>
      </div>
      <div class="gmf-form-field">
        <label>Description (optional)</label>
        <textarea class="form-input gmf-f-desc" rows="2" maxlength="1000" placeholder="What does this background represent?">${escHtml(item?.description || '')}</textarea>
      </div>
      <div class="gmf-form-actions">
        <button class="btn-primary btn-sm gmf-save-btn">${isEdit ? 'Save Changes' : 'Create Background'}</button>
        <button class="btn-ghost btn-sm gmf-cancel-btn">Cancel</button>
      </div>
    </div>`;
  },

  _attachBgFormListeners(fd, tc, editId = null) {
    fd.querySelector('.gmf-cancel-btn')?.addEventListener('click', () => {
      fd.style.display = 'none';
      fd.innerHTML = '';
    });
    fd.querySelector('.gmf-save-btn')?.addEventListener('click', async () => {
      const name = fd.querySelector('.gmf-f-name')?.value?.trim() || '';
      const desc = fd.querySelector('.gmf-f-desc')?.value?.trim() || '';
      const dots = parseInt(fd.querySelector('.gbg-f-dots')?.value) || 5;
      if (!name) { toast('Name is required.', 'error'); return; }
      try {
        let r;
        if (editId) {
          r = await fetch(`/api/custom/backgrounds/${editId}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, description: desc, max_dots: dots }),
          });
        } else {
          r = await fetch('/api/custom/backgrounds', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, description: desc, max_dots: dots }),
          });
        }
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed');
        _invalidateUserCustomBg();
        await _loadUserCustomBg();
        this._renderBgContent();
        toast(editId ? `"${name}" updated.` : `"${name}" created.`);
      } catch (err) { toast(err.message || 'Failed to save.', 'error'); }
    });
  },

  // ── Wonders tab ───────────────────────────────────────────────────────────
  async _renderWondersTab() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;
    tc.innerHTML = '<div class="grimoire-loading">Loading…</div>';
    await Promise.all([ensureWondersLoaded(), _loadUserCustomWonders(), _loadChronicleCustom()]);
    this._renderWondersContent();
  },

  _renderWondersContent() {
    const tc = $('#grimoire-tab-content');
    if (!tc) return;

    const openState = {};
    tc.querySelectorAll('details[data-key]').forEach(d => { openState[d.dataset.key] = d.open; });

    const isGuest  = App.currentUser?.role === 'guest';
    const q        = (this.state.wonderSearch || '').toLowerCase().trim();
    const builtins = getWondersData();
    const userCustoms = _getUserCustomWonders();
    const chronData   = _getChronicleCustom();

    const _match = w => !q ||
      (w.name || '').toLowerCase().includes(q) ||
      (w.description || '').toLowerCase().includes(q) ||
      (w.source_book || '').toLowerCase().includes(q) ||
      (w.type || '').toLowerCase().includes(q);

    const _wonderItemHTML = (w, opts = {}) => {
      const isCustom = !!opts.custom;
      const cost = isCustom ? String(w.level || 1) : (wonderStatText(w.background_cost) || '?');
      const custBadge = isCustom ? `<span class="mf-custom-badge">CUSTOM</span>` : '';
      const meta = [];
      if (w.source_book && !isCustom) meta.push(`${escHtml(w.source_book)}${w.source_page ? ' p.' + w.source_page : ''}`);
      if (w.type && w.type !== 'Unknown') meta.push(escHtml(w.type));
      if (wonderStatText(w.arete))        meta.push(`Arete ${escHtml(wonderStatText(w.arete))}`);
      if (wonderStatText(w.quintessence)) meta.push(`Q ${escHtml(wonderStatText(w.quintessence))}`);
      const metaStr = meta.join(' · ');
      const actions = isCustom && opts.editable
        ? `<div class="gmf-item-actions">
             <button class="btn-ghost btn-sm wonder-edit-btn" data-id="${w.id}">Edit</button>
             <button class="btn-ghost btn-sm wonder-del-btn delete" data-id="${w.id}">Delete</button>
           </div>`
        : '';
      const idAttr = w.id != null ? `data-id="${w.id}"` : '';
      return `<details class="bg-item${isCustom ? ' bg-item-custom' : ''}" ${idAttr}>
        <summary class="bg-item-summary">
          <span class="bg-item-name">${escHtml(w.name)}${custBadge}</span>
          <span class="bg-item-meta">
            <span class="bg-max-dots" title="Background cost">${cost} pts</span>
            ${metaStr ? `<span class="gmf-item-page">${metaStr}</span>` : ''}
            ${actions}
          </span>
        </summary>
        <div class="bg-item-body">
          ${w.description ? `<div class="bg-item-desc">${escHtml(w.description).replace(/\n/g, '<br>')}${w.truncated ? '…' : ''}</div>` : ''}
        </div>
      </details>`;
    };

    const builtinItems = builtins.filter(_match);
    const customItems  = userCustoms.filter(_match);

    const wonderFormId = 'gwonder-form';
    const allSecKey = 'wonder-all';
    const customSecKey = 'wonder-custom';
    const allSecOpen = openState[allSecKey] === true; // default collapsed (large list)
    const customSecOpen = openState[customSecKey] !== false; // default open

    const builtinSection = builtinItems.length
      ? `<details class="gmf-section" data-key="${allSecKey}"${allSecOpen ? ' open' : ''}>
          <summary class="gmf-section-summary">
            <span class="gmf-section-title">M20 Wonders</span>
            <span class="gmf-section-count">${builtinItems.length}</span>
            <span class="gmf-section-caret"></span>
          </summary>
          <div class="bg-items-list">${builtinItems.map(w => _wonderItemHTML(w)).join('')}</div>
        </details>`
      : `<p class="gmf-empty">No built-in wonders match your search.</p>`;

    const customSection = `
      <details class="gmf-section" data-key="${customSecKey}"${customSecOpen ? ' open' : ''}>
        <summary class="gmf-section-summary">
          <span class="gmf-section-title">My Custom Wonders</span>
          <span class="gmf-section-count">${customItems.length}</span>
          <span class="gmf-section-caret"></span>
        </summary>
        <div id="${wonderFormId}" class="gmf-form" style="display:none"></div>
        ${customItems.length
          ? `<div class="bg-items-list">${customItems.map(w => _wonderItemHTML(w, { custom: true, editable: true })).join('')}</div>`
          : `<p class="gmf-empty">No custom wonders yet.</p>`}
      </details>`;

    const _buildChronSection = () => {
      return chronData.map(chron => {
        const items = (chron.wonders || []).filter(_match);
        if (!items.length) return '';
        const key = `wonder-chron-${chron.id}`;
        const isOpen = openState[key] !== false;
        return `
          <details class="gmf-section gmf-section-chronicle" data-key="${key}"${isOpen ? ' open' : ''}>
            <summary class="gmf-section-summary">
              <span class="gmf-section-title">⊕ ${escHtml(chron.name)}</span>
              <span class="gmf-section-count">${items.length}</span>
              <span class="gmf-section-caret"></span>
            </summary>
            <div class="bg-items-list">${items.map(w => _wonderItemHTML(w, { custom: true })).join('')}</div>
          </details>`;
      }).join('');
    };

    tc.innerHTML = `
      <div class="gmf-container">
        <div class="gmf-filter-bar">
          <input type="search" class="gmf-search-input" placeholder="Search wonders…"
            value="${escHtml(this.state.wonderSearch || '')}" autocomplete="off" />
          ${!isGuest ? `
          <div class="gmf-top-actions">
            <button class="btn-secondary btn-sm" id="gwonder-new-btn">＋ Add Custom Wonder</button>
          </div>` : ''}
        </div>
        <div id="gwonder-form-top" class="gmf-form" style="display:none"></div>
        ${customSection}
        ${_buildChronSection()}
        <hr class="gmf-divider" />
        ${builtinSection}
      </div>`;

    tc.querySelector('.gmf-search-input')?.addEventListener('input', e => {
      this.state.wonderSearch = e.target.value;
      this._renderWondersContent();
    });

    tc.querySelector('#gwonder-new-btn')?.addEventListener('click', () => {
      const fd = tc.querySelector('#gwonder-form-top');
      if (!fd) return;
      fd.innerHTML = this._wonderFormHTML();
      fd.style.display = '';
      fd.querySelector('.gmf-f-name')?.focus();
      this._attachWonderFormListeners(fd, tc);
    });

    tc.addEventListener('click', async e => {
      const editBtn = e.target.closest('.wonder-edit-btn');
      const delBtn  = e.target.closest('.wonder-del-btn');

      if (editBtn) {
        const id   = parseInt(editBtn.dataset.id);
        const item = _getUserCustomWonders().find(x => x.id === id);
        if (!item) return;
        const fd   = tc.querySelector(`#${wonderFormId}`);
        if (!fd) return;
        fd.innerHTML = this._wonderFormHTML(item);
        fd.style.display = '';
        fd.querySelector('.gmf-f-name')?.focus();
        this._attachWonderFormListeners(fd, tc, id);
        fd.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      if (delBtn) {
        const id   = parseInt(delBtn.dataset.id);
        const item = _getUserCustomWonders().find(x => x.id === id);
        if (!item) return;
        if (!confirm(`Delete wonder "${item.name}"? This cannot be undone.`)) return;
        try {
          const r = await fetch(`/api/custom/wonders/${id}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          _invalidateUserCustomWonders();
          await _loadUserCustomWonders();
          this._renderWondersContent();
          toast(`"${item.name}" deleted.`);
        } catch { toast('Failed to delete.', 'error'); }
      }
    });
  },

  _wonderFormHTML(item = null) {
    const isEdit = !!item;
    const level = Math.min(Math.max(parseInt(item?.level) || 1, 1), 10);
    return `<div class="gmf-form-inner" data-id="${item?.id ?? ''}">
      <div class="gmf-form-title">${isEdit ? 'Edit Custom Wonder' : 'New Custom Wonder'}</div>
      <div class="gmf-form-row">
        <div class="gmf-form-field">
          <label>Name</label>
          <input type="text" class="form-input gmf-f-name" value="${escHtml(item?.name || '')}" placeholder="Wonder name…" maxlength="80" />
        </div>
        <div class="gmf-form-field gmf-field-cost">
          <label>Background Cost (1–10)</label>
          <input type="number" class="form-input gwonder-f-level" value="${level}" min="1" max="10" />
        </div>
      </div>
      <div class="gmf-form-field">
        <label>Description (optional)</label>
        <textarea class="form-input gmf-f-desc" rows="3" maxlength="1000" placeholder="What does this wonder do?">${escHtml(item?.description || '')}</textarea>
      </div>
      <div class="gmf-form-actions">
        <button class="btn-primary btn-sm gmf-save-btn">${isEdit ? 'Save Changes' : 'Create Wonder'}</button>
        <button class="btn-ghost btn-sm gmf-cancel-btn">Cancel</button>
      </div>
    </div>`;
  },

  _attachWonderFormListeners(fd, tc, editId = null) {
    fd.querySelector('.gmf-cancel-btn')?.addEventListener('click', () => {
      fd.style.display = 'none';
      fd.innerHTML = '';
    });
    fd.querySelector('.gmf-save-btn')?.addEventListener('click', async () => {
      const name  = fd.querySelector('.gmf-f-name')?.value?.trim() || '';
      const desc  = fd.querySelector('.gmf-f-desc')?.value?.trim() || '';
      const level = parseInt(fd.querySelector('.gwonder-f-level')?.value) || 1;
      if (!name) { toast('Name is required.', 'error'); return; }
      try {
        const url    = editId ? `/api/custom/wonders/${editId}` : '/api/custom/wonders';
        const method = editId ? 'PUT' : 'POST';
        const r = await fetch(url, {
          method, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, description: desc, level }),
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed');
        _invalidateUserCustomWonders();
        await _loadUserCustomWonders();
        this._renderWondersContent();
        toast(editId ? `"${name}" updated.` : `"${name}" created.`);
      } catch (err) { toast(err.message || 'Failed to save.', 'error'); }
    });
  },

  renderFilters() {
    const el = $('#grimoire-filters');
    if (!el) return;
    const { chapter, chapters, faction, factions, book, books, castableOnly, charSpheres } = this.state;
    const esc = s => (s || '').replace(/"/g, '&quot;');

    const activeCount = [this.state.search, chapter, faction, book].filter(Boolean).length
      + (castableOnly ? 1 : 0) + Object.keys(this.state.sphereFilters || {}).length;
    const drawerOpen = !!this.state.filtersOpen;
    const fc = this.state.forChar;
    const sphereSummary = fc ? Object.entries(fc.spheres || {})
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => `<span class="grimoire-char-sphere">${escHtml(sphereDisplayNameById(id, fc.char))} ${'●'.repeat(Math.min(v, 5))}</span>`).join('') : '';
    el.innerHTML = `
      ${fc ? `<div class="grimoire-char-banner" id="grimoire-char-banner">
        <div class="grimoire-char-banner-text">
          <span class="grimoire-char-banner-lead">${castableOnly ? 'Rotes' : 'All rotes, marked for'} <strong>${escHtml(fc.name)}</strong>${castableOnly ? ' can cast' : ''}</span>
          <span class="grimoire-char-spheres">${sphereSummary || '<em>No Spheres yet</em>'}</span>
        </div>
        <div class="grimoire-char-banner-actions">
          <button type="button" class="btn-ghost btn-sm" id="grimoire-char-toggle">${castableOnly ? 'Show all rotes' : 'Only castable'}</button>
          <button type="button" class="btn-ghost btn-sm" id="grimoire-char-back">← Back to sheet</button>
        </div>
      </div>` : ''}
      <button type="button" class="grimoire-filter-toggle${activeCount ? ' has-active' : ''}" id="grimoire-filter-toggle"
        aria-expanded="${drawerOpen}" aria-controls="grimoire-filter-drawer">
        <span>Filters</span>
        <span class="grimoire-filter-count" id="grimoire-filter-count">${activeCount ? `${activeCount} active` : ''}</span>
        <span class="grimoire-filter-caret">▾</span>
      </button>
      <div class="grimoire-filter-drawer${drawerOpen ? ' open' : ''}" id="grimoire-filter-drawer">
      <div class="grimoire-filter-bar">
        <input type="search" class="grimoire-search-input" id="grimoire-search"
          placeholder="Search rotes by name…" value="${esc(this.state.search)}" autocomplete="off" />
        <select class="grimoire-select" id="grimoire-chapter">
          <option value="">All Categories</option>
          ${chapters.map(c => `<option value="${esc(c)}"${chapter === c ? ' selected' : ''}>${c}</option>`).join('')}
        </select>
        <select class="grimoire-select" id="grimoire-faction">
          <option value="">All Factions</option>
          ${factions.map(f => `<option value="${esc(f)}"${faction === f ? ' selected' : ''}>${f}</option>`).join('')}
        </select>
        <select class="grimoire-select" id="grimoire-book">
          <option value="">All Sources</option>
          ${books.map(b => `<option value="${esc(b)}"${book === b ? ' selected' : ''}>${b}</option>`).join('')}
        </select>
        ${charSpheres ? `
        <label class="grimoire-castable-label">
          <input type="checkbox" id="grimoire-castable" ${castableOnly ? 'checked' : ''} />
          Castable only
        </label>` : ''}
        <button class="grimoire-clear-btn" id="grimoire-clear-all" title="Clear all filters">Clear All</button>
      </div>
      <div class="grimoire-sphere-panel">
        <div class="grimoire-sphere-panel-title">Sphere Filters</div>
        <div class="grimoire-sphere-grid" id="grimoire-sphere-grid">
          ${this._sphereGridHTML()}
        </div>
      </div>
      </div>`;

    $('#grimoire-char-toggle')?.addEventListener('click', () => {
      this.state.castableOnly = !this.state.castableOnly; this.state.page = 1;
      this.renderFilters(); this.fetchRotes();
    });
    $('#grimoire-char-back')?.addEventListener('click', () => {
      const id = this.state.forChar?.id;
      if (history.length > 1) history.back(); else if (id) App.viewCharacter(id);
    });

    $('#grimoire-filter-toggle')?.addEventListener('click', () => {
      this.state.filtersOpen = !this.state.filtersOpen;
      $('#grimoire-filter-drawer')?.classList.toggle('open', this.state.filtersOpen);
      $('#grimoire-filter-toggle')?.setAttribute('aria-expanded', String(this.state.filtersOpen));
    });

    const debouncedFetch = debounce(() => { this.state.page = 1; this.fetchRotes(); }, 300);

    $('#grimoire-search')?.addEventListener('input', e => {
      this.state.search = e.target.value;
      debouncedFetch();
    });
    $('#grimoire-chapter')?.addEventListener('change', e => {
      this.state.chapter = e.target.value; this.state.page = 1; this.fetchRotes();
    });
    $('#grimoire-faction')?.addEventListener('change', e => {
      this.state.faction = e.target.value; this.state.page = 1; this.fetchRotes();
    });
    $('#grimoire-book')?.addEventListener('change', e => {
      this.state.book = e.target.value; this.state.page = 1; this.fetchRotes();
    });
    $('#grimoire-castable')?.addEventListener('change', e => {
      this.state.castableOnly = e.target.checked; this.state.page = 1;
      if (this.state.forChar) this.renderFilters();
      this.fetchRotes();
    });
    $('#grimoire-clear-all')?.addEventListener('click', () => {
      this.state.search = '';
      this.state.chapter = '';
      this.state.faction = '';
      this.state.book = '';
      this.state.sphereFilters = {};
      this.state.castableOnly = false;
      this.state.page = 1;
      // Reset text input
      const searchEl = $('#grimoire-search');
      if (searchEl) searchEl.value = '';
      // Reset selects
      ['#grimoire-chapter','#grimoire-faction','#grimoire-book'].forEach(sel => {
        const el = $(sel); if (el) el.value = '';
      });
      const castEl = $('#grimoire-castable');
      if (castEl) castEl.checked = false;
      if (this.state.forChar) this.renderFilters(); else this._refreshSphereGrid();
      this.fetchRotes();
    });
    this._attachSphereGridListeners(el); // el = #grimoire-filters
  },

  // ── Sphere grid helpers ────────────────────────────────────────────────────
  // Technocracy sphere aliases — data-sphere always uses the tradition name so
  // the filter state and SQL query are identical regardless of which row is clicked.
  _TECH_SPHERES: [
    { label: 'Data',               mapsTo: 'Data' },
    { label: 'Dimensional Science', mapsTo: 'Dimensional Science' },
    { label: 'Primal Utility',     mapsTo: 'Primal Utility' },
  ],

  _sphereRowHTML(label, filterSphere) {
    const filter = this.state.sphereFilters[filterSphere];
    const rating = filter ? filter.rating : 0;
    const mode   = filter ? filter.mode   : 'upto';
    const dots   = [1,2,3,4,5].map(i =>
      `<span class="g-dot${i <= rating ? ' filled' : ''}" data-sphere="${filterSphere}" data-val="${i}" title="${label} ${i}"></span>`
    ).join('');
    const modeHTML = rating > 0
      ? `<div class="g-mode-group">
           <button class="g-mode-btn${mode === 'upto'  ? ' active' : ''}" data-sphere="${filterSphere}" data-mode="upto"  title="Up to ${rating}">≤</button>
           <button class="g-mode-btn${mode === 'exact' ? ' active' : ''}" data-sphere="${filterSphere}" data-mode="exact" title="Exactly ${rating}">=</button>
         </div>`
      : `<div class="g-mode-group g-mode-placeholder"></div>`;
    return `<div class="g-sphere-row${rating > 0 ? ' g-active' : ''}">
      <span class="g-sphere-name">${label}</span>
      <div class="g-sphere-dots">${dots}</div>
      ${modeHTML}
    </div>`;
  },

  _sphereGridHTML() {
    const tradRows = SPHERE_NAMES.map(s => this._sphereRowHTML(s, s)).join('');
    const techRows = this._TECH_SPHERES.map(({ label, mapsTo }) => this._sphereRowHTML(label, mapsTo)).join('');
    return `
      <div class="g-subsection">
        <div class="g-subsection-title">Traditions</div>
        <div class="g-subgrid">${tradRows}</div>
      </div>
      <div class="g-subsection g-subsection--tech">
        <div class="g-subsection-title">Technocracy</div>
        <div class="g-subgrid g-subgrid--tech">${techRows}</div>
      </div>`;
  },

  _refreshSphereGrid() {
    const el = $('#grimoire-sphere-grid');
    if (!el) return;
    // Only replace innerHTML — the click listener attached to 'el' survives the
    // innerHTML replacement, so we must NOT re-call _attachSphereGridListeners
    // here. Doing so would stack duplicate listeners that fire multiple times per
    // click, causing the filter to set then immediately clear on the second click.
    el.innerHTML = this._sphereGridHTML();
  },

  _attachSphereGridListeners(host) {
    // We delegate from the filters container — a stable element that is never
    // replaced by _refreshSphereGrid (which only replaces #grimoire-sphere-grid
    // innerHTML). Using a stable host eliminates duplicate-listener accumulation.
    host = host || $('#grimoire-filters');
    if (!host) return;
    // fetchRotes() and renderFilters() both call this on the same host; a second
    // listener would undo every dot click (set, then clear), so bind once.
    if (host._gSphereBound) return;
    host._gSphereBound = true;

    host.addEventListener('click', e => {
      // Dot click — always SET rating to the clicked dot's value.
      // Clicking the same dot a second time CLEARS the filter.
      const dot = e.target.closest('.g-dot');
      if (dot) {
        const sphere  = dot.dataset.sphere;
        const val     = parseInt(dot.dataset.val, 10);
        const current = (this.state.sphereFilters[sphere] || { rating: 0 }).rating;
        if (current === val) {
          delete this.state.sphereFilters[sphere];
        } else {
          this.state.sphereFilters[sphere] = {
            rating: val,
            mode: (this.state.sphereFilters[sphere] || { mode: 'upto' }).mode,
          };
        }
        this.state.page = 1;
        this._refreshSphereGrid();
        this.fetchRotes();
        return;
      }
      // Mode button click
      const modeBtn = e.target.closest('.g-mode-btn');
      if (modeBtn) {
        const sphere = modeBtn.dataset.sphere;
        const mode   = modeBtn.dataset.mode;
        if (this.state.sphereFilters[sphere]) {
          this.state.sphereFilters[sphere].mode = mode;
          this.state.page = 1;
          this._refreshSphereGrid();
          this.fetchRotes();
        }
      }
    });

    // Hover preview: highlight dots 1..hoverVal when hovering over a dot
    host.addEventListener('mouseover', e => {
      const dot = e.target.closest('.g-dot');
      if (!dot) return;
      const row     = dot.closest('.g-sphere-row');
      if (!row) return;
      const hoverVal = parseInt(dot.dataset.val, 10);
      row.querySelectorAll('.g-dot').forEach((d, i) => {
        d.classList.toggle('g-dot-preview', i + 1 <= hoverVal);
      });
    });
    host.addEventListener('mouseout', e => {
      const dot = e.target.closest('.g-dot');
      if (!dot) return;
      const row = dot.closest('.g-sphere-row');
      if (row) row.querySelectorAll('.g-dot.g-dot-preview').forEach(d => d.classList.remove('g-dot-preview'));
    });
  },

  // Phone filter drawer: keep the "N active" badge current after any filter change
  _updateFilterCount() {
    const btn = $('#grimoire-filter-toggle'), el = $('#grimoire-filter-count');
    if (!btn || !el) return;
    const st = this.state;
    const n = [st.search, st.chapter, st.faction, st.book].filter(Boolean).length
      + (st.castableOnly ? 1 : 0) + Object.keys(st.sphereFilters || {}).length;
    el.textContent = n ? `${n} active` : '';
    btn.classList.toggle('has-active', n > 0);
  },

  async fetchRotes() {
    this._updateFilterCount();
    if (this.state.loading) return;
    this.state.loading = true;
    const resultsEl = $('#grimoire-results');
    if (resultsEl) {
      // Lock current height so the page doesn't collapse while loading
      const h = resultsEl.offsetHeight;
      if (h > 0) resultsEl.style.minHeight = h + 'px';
      resultsEl.classList.add('grimoire-results-loading');
    }

    const { search, chapter, faction, book, sphereFilters, page, limit, castableOnly, charSpheres, forChar } = this.state;
    // Nephandi rotes are a curiosity to everyone but the Fallen: list them last
    const nephandiLast = !(forChar && forChar.fallen);

    // Build spheres param: "Entropy:2:upto,Forces:3:exact"
    const sfParts = Object.entries(sphereFilters)
      .filter(([, f]) => f.rating > 0)
      .map(([sphere, f]) => `${sphere}:${f.rating}:${f.mode}`);

    // When castable-only is on, fetch all and filter client-side (once per
    // filter set: paging through the result only slices the cached list)
    const fetchAll   = castableOnly && charSpheres;
    const fetchLimit = fetchAll ? 2000 : limit;
    const fetchPage  = fetchAll ? 1   : page;

    const params = { page: fetchPage, limit: fetchLimit };
    if (nephandiLast)   params.order   = 'nephandi-last';
    if (search)         params.search  = search;
    if (chapter)        params.chapter = chapter;
    if (faction)        params.faction = faction;
    if (book)           params.book    = book;
    if (sfParts.length) params.spheres = sfParts.join(',');

    try {
      const cacheKey = fetchAll ? JSON.stringify(params) : null;
      let data;
      if (cacheKey && this._castCache?.key === cacheKey) {
        data = this._castCache.data;
      } else {
        const r = await fetch('/api/rotes?' + new URLSearchParams(params));
        if (!r.ok) throw new Error();
        data = await r.json();
        if (cacheKey) this._castCache = { key: cacheKey, data };
      }
      let   rotes = data.rotes || [];

      if (fetchAll) {
        rotes = rotes.filter(rt => canCast(rt, charSpheres));
        const totalFiltered = rotes.length;
        const start = (page - 1) * limit;
        this.state.rotes = rotes.slice(start, start + limit);
        this.state.total = totalFiltered;
        this.state.pages = Math.max(1, Math.ceil(totalFiltered / limit));
      } else {
        this.state.rotes = rotes;
        this.state.total = data.total || 0;
        this.state.pages = data.pages || 1;
      }
    } catch {
      this.state.rotes = [];
      this.state.total = 0;
      this.state.pages = 1;
    }

    this.state.loading = false;
    this.renderResults();
    if (resultsEl) {
      // Release height lock after new content is in place
      resultsEl.style.minHeight = '';
      resultsEl.classList.remove('grimoire-results-loading');
    }
    this.renderPagination();
    // Reattach sphere grid listeners (they get wiped on re-render)
    this._attachSphereGridListeners();
  },

  renderResults() {
    const el = $('#grimoire-results');
    if (!el) return;
    const statsEl = $('#grimoire-stats');
    const { rotes, total, charSpheres, faction: activeFaction, sphereFilters } = this.state;

    if (statsEl) {
      const from = (this.state.page - 1) * this.state.limit + 1;
      const to   = Math.min(total, from + rotes.length - 1);
      statsEl.innerHTML = total === 0 ? 'No rotes found.' : `
        <span class="grimoire-stats-count">${total > rotes.length ? `${from}–${to} of ` : ''}${total} rote${total !== 1 ? 's' : ''}</span>
        <label class="grimoire-page-size">Per page
          <select class="grimoire-select" id="grimoire-page-size">
            ${Grimoire.PAGE_SIZES.map(n => `<option value="${n}"${n === this.state.limit ? ' selected' : ''}>${n}</option>`).join('')}
          </select>
        </label>`;
      $('#grimoire-page-size')?.addEventListener('change', e => {
        const n = parseInt(e.target.value, 10);
        if (!Grimoire.PAGE_SIZES.includes(n)) return;
        // Keep the first visible row on screen across the change
        const first = (this.state.page - 1) * this.state.limit;
        this.state.limit = n;
        this.state.page  = Math.floor(first / n) + 1;
        UiPrefs.set('grimoirePageSize', n);
        this.fetchRotes();
      });
    }

    if (!rotes.length) {
      el.innerHTML = '<div class="grimoire-empty">No rotes match your filters.</div>';
      return;
    }

    const showCastability = !!charSpheres;
    // Active sphere names for highlighting
    const activeSpheresSet = Object.keys(sphereFilters || {});
    // Build set of active sphere names for O(1) lookup in formatSpheresRaw
    const activeSphereMap  = Object.fromEntries(activeSpheresSet.map(s => [s, true]));

    el.innerHTML = `<table class="grimoire-table">
      <thead>
        <tr>
          ${showCastability ? '<th></th>' : ''}
          <th>Name</th>
          <th>Spheres</th>
          <th>Category</th>
          <th>Faction</th>
          <th>Source</th>
        </tr>
      </thead>
      <tbody id="grimoire-tbody">
        ${rotes.map(rt => {
          const castable    = charSpheres ? canCast(rt, charSpheres) : null;
          const rowCls      = castable === null ? '' : (castable ? 'castable' : 'not-castable');
          const factionCls  = (activeFaction && rt.faction === activeFaction) ? ' faction-highlight' : '';
          const pageNote    = rt.page ? ` <span class="grimoire-page-inline" title="Page in the compiled Grimoire; the original book is listed in the source">Grimoire p.${rt.page}</span>` : '';
          return `<tr class="grimoire-row ${rowCls}" data-rote-id="${rt.id}">
            ${showCastability ? `<td class="grimoire-castable-icon">${castable ? '✦' : ''}</td>` : ''}
            <td class="grimoire-name">${rt.name || '—'}${pageNote}</td>
            <td class="grimoire-spheres">${formatSpheresRaw(rt.spheres_raw || '', activeSphereMap)}</td>
            <td class="grimoire-chapter">${rt.chapter || '—'}</td>
            <td class="grimoire-faction${factionCls}">${rt.faction || '—'}</td>
            <td class="grimoire-source">${rt.source_book || rt.source || '—'}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;

    // Click-to-expand rows with description
    const tbody = $('#grimoire-tbody');
    if (tbody) {
      tbody.addEventListener('click', e => {
        const row = e.target.closest('tr.grimoire-row');
        if (!row) return;
        const roteId = parseInt(row.dataset.roteId, 10);
        const rote   = this.state.rotes.find(r => r.id === roteId);
        // Toggle: if a detail row already follows this row, collapse it
        const next = row.nextElementSibling;
        if (next && next.classList.contains('grimoire-detail-row')) {
          next.remove();
          row.classList.remove('grimoire-row-expanded');
          return;
        }
        // Collapse any other open detail row
        tbody.querySelectorAll('.grimoire-detail-row').forEach(dr => dr.remove());
        tbody.querySelectorAll('.grimoire-row-expanded').forEach(r => r.classList.remove('grimoire-row-expanded'));
        // Insert detail row
        if (rote) {
          const colCount = (showCastability ? 5 : 4) + 1; // +1 for the injected extra col
          const desc = rote.description?.trim() || '';
          // Seed descriptions were extracted truncated (see tools/clean_rotes.py); show an
          // ellipsis and point at the source rather than end on a broken sentence.
          const cont = (desc && rote.truncated)
            ? `<span class="rote-truncated-note">… (continues in ${escHtml(rote.source || rote.source_book || 'the source book')})</span>`
            : '';
          const pageInfo = rote.page ? `<span class="rote-detail-page" title="Page in the compiled Grimoire">Grimoire p.${rote.page}</span>` : '';
          const detailRow = document.createElement('tr');
          detailRow.className = 'grimoire-detail-row';
          detailRow.innerHTML = `<td colspan="${colCount + 1}" class="grimoire-detail-cell">
            <div class="grimoire-detail-inner">
              ${pageInfo}
              ${desc ? `<p class="grimoire-detail-desc">${escHtml(desc).replace(/\n/g, '<br>')}${cont}</p>` : '<p class="grimoire-detail-desc rote-no-desc">No description available.</p>'}
            </div>
          </td>`;
          row.insertAdjacentElement('afterend', detailRow);
          row.classList.add('grimoire-row-expanded');
        }
      });
    }
  },

  renderPagination() {
    const el = $('#grimoire-pagination');
    if (!el) return;
    const { page, pages } = this.state;
    if (pages <= 1) { el.innerHTML = ''; return; }

    let html = `<button class="grimoire-page-btn" onclick="Grimoire.setPage(${page - 1})" ${page <= 1 ? 'disabled' : ''}>← Prev</button>`;

    // Show up to 7 page numbers
    const maxShow = 7;
    let start = Math.max(1, page - 3);
    let end   = Math.min(pages, start + maxShow - 1);
    if (end - start < maxShow - 1) start = Math.max(1, end - maxShow + 1);

    if (start > 1) html += `<button class="grimoire-page-btn" onclick="Grimoire.setPage(1)">1</button>`;
    if (start > 2) html += `<span class="grimoire-page-gap" aria-hidden="true">…</span>`;
    for (let i = start; i <= end; i++) {
      html += `<button class="grimoire-page-btn${i === page ? ' active' : ''}" onclick="Grimoire.setPage(${i})"${i === page ? ' aria-current="page"' : ''} aria-label="Page ${i}">${i}</button>`;
    }
    if (end < pages - 1) html += `<span class="grimoire-page-gap" aria-hidden="true">…</span>`;
    if (end < pages) html += `<button class="grimoire-page-btn" onclick="Grimoire.setPage(${pages})">${pages}</button>`;

    html += `<button class="grimoire-page-btn" onclick="Grimoire.setPage(${page + 1})" ${page >= pages ? 'disabled' : ''}>Next →</button>`;
    el.innerHTML = `<nav class="grimoire-pagination" aria-label="Rote pages">${html}</nav>`;
  },

  setPage(n) {
    const { pages } = this.state;
    const clamped = Math.max(1, Math.min(pages, n));
    if (clamped === this.state.page) return;
    this.state.page = clamped;
    this.fetchRotes();
    // Back to the top of the results, not the top of the page (the filters can be tall)
    const top = $('#grimoire-stats');
    if (top) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  },
};

/* ═══════════════════════════════════════════════════════════════
   CHRONICLE — Creation, viewing and management
   ═══════════════════════════════════════════════════════════════ */
const Chronicle = {

  // ── Dashboard: load and render chronicle cards ───────────────────────────
  async loadDashboard() {
    const list = $('#dashboard-chronicle-list');
    if (!list) return;
    try {
      const r = await fetch('/api/chronicles');
      if (!r.ok) throw new Error();
      const chronicles = await r.json();
      const active   = chronicles.filter(c => c.is_active !== 0);
      const inactive = chronicles.filter(c => c.is_active === 0);
      let html = '';
      if (active.length) {
        html += `<div class="chronicle-card-grid">${active.map(c => this._cardHTML(c)).join('')}</div>`;
      } else {
        html += `<p class="chronicle-empty-state">No chronicles yet. Create one to invite players.</p>`;
      }
      if (inactive.length) {
        html += `
          <details class="inactive-chronicles-accordion">
            <summary class="inactive-chronicles-summary">Archived chronicles (${inactive.length})</summary>
            <div class="chronicle-card-grid" style="margin-top:0.75rem">
              ${inactive.map(c => this._cardHTML(c)).join('')}
            </div>
          </details>`;
      }
      list.innerHTML = html;
      App.wireCardMenus(list, (act, wrap) => {
        const c = chronicles.find(x => x.id === +wrap.closest('[data-chronicle-id]').dataset.chronicleId);
        if (act === 'open') this.showDetail(c.id);
        else if (act === 'archive' || act === 'unarchive') this.setArchived(c, act === 'archive');
        else if (act === 'world') Worlds.showMove('chronicle', c, () => App.showDashboard());
        else if (act === 'delete') this.confirmDelete(c);
      });
      Worlds.wireChips(list);
    } catch { list.innerHTML = ''; }
  },

  // Archive (fold away, join code off, members kept) or unarchive
  async setArchived(c, archived) {
    try {
      const r = await fetch(`/api/chronicles/${c.id}/archived`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'That did not work.');
      toast(archived ? `${c.name} archived.` : `${c.name} is active again.`, 'success');
      if ($('.chronicle-page')) await this.showDetail(c.id);
      else await this.loadDashboard();
    } catch (err) { toast(err.message, 'error'); }
  },

  // Delete a chronicle, from its card or its page
  confirmDelete(c) {
    if (!c) return;
    const members = c.member_count ?? (c.members || []).length;
    App.confirmTypedDelete({
      title: 'Delete chronicle', name: c.name, label: 'Delete chronicle',
      html: `<p>Its sessions, dice rolls, session prep, Storyteller notes, pending edits and custom rules are deleted with it.</p>
        <p class="setting-hint">${members ? `Its ${members} player character${members === 1 ? '' : 's'} and any NPC sheets stay with their owners, no longer in a chronicle. ` : ''}Its setting is kept.</p>`,
      run: async () => {
        const r = await fetch(`/api/chronicles/${c.id}`, { method: 'DELETE' });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The chronicle could not be deleted.');
        toast(`${c.name} deleted.`);
        await App.showDashboard();
      },
    });
  },

  _cardHTML(c) {
    const isActive = c.is_active !== 0;
    const date = c.next_session
      ? new Date(c.next_session + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      : null;
    return `
      <div class="chronicle-card chronicle-card-menu-host${isActive ? '' : ' chronicle-card-inactive'}" data-chronicle-id="${c.id}" onclick="Chronicle.showDetail(${c.id})">
        <div class="chronicle-card-name">${escHtml(c.name)}</div>
        <div class="chronicle-card-meta">
          ${c.setting ? `<span>${escHtml(c.setting)}</span>` : ''}
          ${c.year    ? `<span>${escHtml(c.year)}</span>` : ''}
          ${(c.storytellers || []).length > 1 ? `<span class="chronicle-card-troupe">with ${c.storytellers.filter(u => !u.me).map(u => escHtml(u.username)).join(', ')}</span>` : ''}
          ${Worlds.chipHTML(c.world)}
        </div>
        <div class="chronicle-card-footer">
          ${isActive
            ? `<span class="chronicle-join-badge" title="Join code">${c.join_code}</span>`
            : `<span class="chronicle-inactive-label">Archived</span>`}
          <span class="chronicle-member-count">${c.member_count} member${c.member_count !== 1 ? 's' : ''}</span>
          ${c.live_session_id ? `<span class="chron-live-badge"><span class="session-live-dot" aria-hidden="true"></span>Session ${c.live_session_number} live</span>`
            : date && isActive ? `<span class="chronicle-next-session">Next: ${date}</span>` : ''}
        </div>
        ${App.cardMenuHTML(c.name, [
          { act: 'open', label: 'Open' },
          isActive ? { act: 'archive', label: 'Archive' } : { act: 'unarchive', label: 'Unarchive' },
          { act: 'world', label: c.world ? 'Move to another world…' : 'Move to a world…' },
          { act: 'delete', label: 'Delete…', danger: true },
        ])}
      </div>`;
  },

  // ── Dashboard: chronicles the user plays in ──────────────────────────────
  async loadPlaying() {
    const list = $('#dashboard-playing-list');
    if (!list) return;
    try {
      const r = await fetch('/api/chronicles/playing');
      if (!r.ok) throw new Error();
      const rows = await r.json();
      this._playing = rows;
      // Storytellers who play nowhere see what they run first
      const sec = $('#dash-playing-section'), run = $('#dash-chronicles-section');
      if (sec && run) (rows.length ? run.before(sec) : run.after(sec));
      if (!rows.length) {
        list.innerHTML = `<p class="chronicle-empty-state">You are not in anyone else's chronicle yet. Has your Storyteller given you a join code?
          <button class="btn-link" onclick="App.showJoinChronicle()">Join with a code</button></p>`;
        return;
      }
      list.innerHTML = `<div class="chronicle-card-grid">${rows.map(c => `
        <div class="chronicle-card chronicle-card-playing${c.is_active === 0 ? ' chronicle-card-inactive' : ''}">
          <div class="chronicle-card-name">${escHtml(c.name)}</div>
          <div class="chronicle-card-meta">
            ${(c.storytellers || []).length ? `<span>Storyteller${c.storytellers.length === 1 ? '' : 's'}: ${c.storytellers.map(u => escHtml(u.username)).join(', ')}</span>`
              : c.storyteller ? `<span>Storyteller: ${escHtml(c.storyteller)}</span>` : ''}
            ${c.setting ? `<span>${escHtml(c.setting)}</span>` : ''}${c.year ? `<span>${escHtml(c.year)}</span>` : ''}
            ${Worlds.chipHTML(c.world)}
          </div>
          <div class="chronicle-card-chars">${c.my_characters.map(ch =>
            `<button class="chronicle-card-char" onclick="App.viewCharacter(${ch.id})">${escHtml(ch.name)}</button>`).join('')}</div>
          ${App.currentUser?.share_id ? `<div class="chronicle-card-share">Your share ID <code class="share-id-inline">${escHtml(App.currentUser.share_id)}</code></div>` : ''}
          <div class="chronicle-card-actions">
            ${c.live_session_id ? `<button class="btn-primary btn-sm" onclick="SessionUI.openPlayer(${c.id})"><span class="session-live-dot" aria-hidden="true"></span>Join session ${c.live_session_number}</button>` : ''}
            ${c.setting_id ? `<button class="btn-secondary btn-sm" onclick="SettingPlayer.open(${c.id}, ${c.my_characters[0]?.id ?? 'null'})">The setting</button>` : ''}
          </div>
        </div>`).join('')}</div>`;
      Worlds.wireChips(list);
    } catch { list.innerHTML = ''; }
  },

  // ── Show create form ─────────────────────────────────────────────────────
  showCreate() {
    App.showPage('chronicle');
    Router.set('/chronicles/new', { view: 'chronicle-new' });
    $('#chronicle-content').innerHTML = this._formHTML(null);
    this._attachFormListeners(null);
    // Worlds this Storyteller can start a chronicle in
    fetch('/api/worlds/mine/targets').then(r => (r.ok ? r.json() : [])).then(list => {
      const name = $('#chron-name')?.closest('.form-group');
      if (!list.length || !name || $('#chron-world')) return;
      const pre = new URLSearchParams(location.search).get('world');
      name.insertAdjacentHTML('afterend', `<div class="form-group"><label class="form-label" for="chron-world">World</label>
        <select id="chron-world" class="form-input"><option value="">No world</option>${list.map(w => `<option value="${w.id}" ${String(w.id) === pre ? 'selected' : ''}>◈ ${escHtml(w.name)}</option>`).join('')}</select>
        <div class="form-hint">Its players join the world as participants. A new setting made with it starts there too.</div></div>`);
    }).catch(() => {});
  },

  // ── Show detail / edit for existing chronicle ────────────────────────────
  async showDetail(id) {
    App.showPage('chronicle');
    Router.set(`/chronicles/${id}`, { view: 'chronicle', id });
    $('#chronicle-content').innerHTML = `<div class="chronicle-loading">Loading…</div>`;
    try {
      const [r, nr] = await Promise.all([
        fetch(`/api/chronicles/${id}`),
        fetch(`/api/chronicles/${id}/notes`),
      ]);
      if (!r.ok) throw new Error();
      const data = await r.json();
      const notes = nr.ok ? await nr.json() : [];
      this._currentId   = id;
      this._notes       = notes;
      this._currentData = data;  // stored for Obsidian export
      $('#chronicle-content').innerHTML = this._detailHTML(data, notes);
      this._attachDetailListeners(data, notes);
      Transfers.wireStorytellers(data);
    } catch {
      $('#chronicle-content').innerHTML = `<p class="error-msg">Failed to load chronicle.</p>`;
    }
  },

  _quill: null,

  // ── Create / edit form HTML ──────────────────────────────────────────────
  _formHTML(c) {
    const isEdit = !!c;
    const rules = (() => { try { return typeof c?.rules === 'object' ? c.rules : JSON.parse(c?.rules || '{}'); } catch { return {}; } })();
    const freebiePoints  = rules.freebiePoints  ?? 15;
    const meritCap       = rules.meritCap       ?? null;
    const flawCap        = rules.flawCap        ?? 7;
    const maxDots        = rules.maxDots        || {};
    const bonusDots      = rules.bonusDots      || [];
    const customBgs      = rules.customBackgrounds || [];
    const customAbils    = rules.customAbilities   || [];
    const customMerits   = rules.customMerits      || [];
    const customFlaws    = rules.customFlaws        || [];
    const normFacForm = normalizeAllowedFactions(rules.allowedFactions);
    const allFactions = ['Traditions', 'Technocracy', 'Disparates'];
    // For the form: is a top-level faction enabled?
    const facEnabled  = f => !normFacForm || f in normFacForm;
    // Is a specific subfaction checked?
    const subfacEnabled = (f, name) => subfactionAllowed(normFacForm, f, name);
    // Are all subfactions of a faction checked?
    const allSubfacEnabled = f => !normFacForm || !(f in normFacForm) || normFacForm[f].length === 0;
    return `
      <div class="chronicle-page">
        <div class="chronicle-page-header">
          <h2 class="section-title">${isEdit ? 'Update Chronicle' : 'Create Chronicle'}</h2>
        </div>
        <div class="chronicle-form-body">
          <div class="form-group">
            <label class="form-label">Chronicle Name <span style="color:var(--crimson)">*</span></label>
            <input type="text" id="chron-name" class="form-input" value="${escHtml(c?.name || '')}" placeholder="The Shadow Wars…" />
          </div>
          ${isEdit ? `<div class="chronicle-form-row">
            <div class="form-group">
              <label class="form-label">Setting</label>
              <input type="text" id="chron-setting" class="form-input" value="${escHtml(c?.setting || '')}" placeholder="New York City" />
            </div>
            <div class="form-group">
              <label class="form-label">Year</label>
              <input type="text" id="chron-year" class="form-input" value="${escHtml(c?.year || '')}" placeholder="1998" />
            </div>
          </div>
          ${c?.setting_id ? '<p class="form-hint" style="margin-top:-0.4rem">These are the attached setting’s city and year; changing them changes the setting.</p>' : ''}`
          : `<fieldset class="form-group chron-setting-choice" id="chron-setting-choice">
            <legend class="form-label">Setting</legend>
            <label class="setting-radio"><input type="radio" name="chron-setting-mode" value="new" checked> A new setting</label>
            <div class="chronicle-form-row chron-setting-new">
              <div class="form-group"><label class="form-label" for="chron-setting">City</label><input type="text" id="chron-setting" class="form-input" placeholder="New York City" /></div>
              <div class="form-group"><label class="form-label" for="chron-year">Year</label><input type="text" id="chron-year" class="form-input" placeholder="1998" /></div>
            </div>
            <label class="setting-check chron-setting-new"><input type="checkbox" id="chron-setting-wizard"> Build the city with the wizard after creating the chronicle</label>
            <label class="setting-radio" id="chron-setting-existing-opt" hidden><input type="radio" name="chron-setting-mode" value="existing"> One of my settings</label>
            <select class="form-input chron-setting-existing" id="chron-setting-existing" hidden></select>
            <label class="setting-radio"><input type="radio" name="chron-setting-mode" value="none"> No setting for now</label>
            <p class="form-hint">A setting is the city: its factions, people, places and calendar. Several chronicles can share one.</p>
          </fieldset>
          <fieldset class="form-group chron-cabal-start">
            <legend class="form-label">Cabal</legend>
            <label class="setting-check"><input type="checkbox" id="chron-cabal-on"> Start a cabal for the players’ characters</label>
            <div class="form-group" id="chron-cabal-name-row" style="display:none"><label class="form-label" for="chron-cabal-name">Its name</label>
              <input type="text" id="chron-cabal-name" class="form-input" maxlength="120" placeholder="The Lantern Society"></div>
            <p class="form-hint">Characters made in this chronicle, or joining it, go into the cabal, and it shows on the setting’s Web. Rename it or change who’s in it later from the chronicle’s page.</p>
          </fieldset>`}
          <div class="form-group">
            <label class="form-label">Themes</label>
            <input type="text" id="chron-themes" class="form-input" value="${escHtml(c?.themes || '')}" placeholder="Awakening, Redemption, Hidden Conspiracy…" />
          </div>
          <div class="form-group">
            <label class="form-label">Next Session</label>
            <input type="date" id="chron-next-session" class="form-input" value="${c?.next_session || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label">Description</label>
            <textarea id="chron-notes" class="form-input" rows="5" placeholder="Plot hooks, NPC notes, ongoing threads…">${escHtml(c?.notes || '')}</textarea>
          </div>
          <div class="form-group">
            <label class="chron-toggle-label">
              <input type="checkbox" id="chron-allow-bg-xp" ${c?.allow_bg_xp ? 'checked' : ''}>
              Allow members to spend XP on Background traits
            </label>
            <p class="form-hint" style="margin-top:0.3rem">When enabled, players may use Advancement to raise Background ratings with XP.</p>
          </div>
          <details class="chron-rules-section" id="chron-rules-details">
            <summary class="chron-rules-summary">Character Creation Rules</summary>
            <div class="chron-rules-body">

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Point Pools</h4>
                <div class="chron-pool-grid">
                  <label class="chron-pool-label">Freebie Points</label>
                  <span></span>
                  <input type="number" id="chron-freebie-pts" class="form-input chron-rules-num" value="${freebiePoints}" min="0" max="99">
                  <span class="chron-rules-hint">Default: 15</span>

                  <label class="chron-pool-label">Merit Cap</label>
                  <label class="chron-toggle-label chron-pool-toggle">
                    <input type="checkbox" id="chron-merit-uncapped" ${meritCap === null ? 'checked' : ''}> Uncapped
                  </label>
                  <input type="number" id="chron-merit-cap" class="form-input chron-rules-num" value="${meritCap ?? 7}" min="0" max="99" ${meritCap === null ? 'disabled' : ''}>
                  <span class="chron-rules-hint">Max freebie pts on merits</span>

                  <label class="chron-pool-label">Flaw Bonus Cap</label>
                  <label class="chron-toggle-label chron-pool-toggle">
                    <input type="checkbox" id="chron-flaw-uncapped" ${flawCap === null ? 'checked' : ''}> Uncapped
                  </label>
                  <input type="number" id="chron-flaw-cap" class="form-input chron-rules-num" value="${flawCap ?? 7}" min="0" max="99" ${flawCap === null ? 'disabled' : ''}>
                  <span class="chron-rules-hint">Default: 7</span>
                </div>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Build Modes <span class="chron-rules-subhead">How players may put a character together</span></h4>
                <label class="chron-toggle-label">
                  <input type="checkbox" id="chron-allow-free-build" ${rules.allowFreeBuild === false ? '' : 'checked'}>
                  Accept Free Build characters
                </label>
                <p class="chron-rules-hint" style="margin-top:0.35rem">
                  A Free Build character is made with no point pools, no trait caps and no rules
                  checks, and carries the experience it would have cost instead. Untick this and
                  such a character cannot join or be moved into this Chronicle. Your own NPCs are
                  always allowed.
                </p>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Backgrounds on the Web <span class="chron-rules-subhead">Allies, Contacts, Cult, Sanctum and the like</span></h4>
                <label class="chron-pool-label" for="chron-bg-web">Players may add the people, groups and places their Backgrounds bring</label>
                <select id="chron-bg-web" class="form-input" style="max-width:24rem">
                  ${(typeof BgWeb !== 'undefined' ? BgWeb.MODES : ['off', 'requests', 'auto']).map(m => `<option value="${m}"${(rules.bgWeb || 'requests') === m ? ' selected' : ''}>${typeof BgWeb !== 'undefined' ? BgWeb.MODE_LABELS[m] : m}</option>`).join('')}
                </select>
                <p class="chron-rules-hint" style="margin-top:0.35rem">
                  With a setting attached, players name their Allies, Contacts, Mentor, Cult, Sanctum, Node and so on
                  from their Setting page. Off: they can only tie their Backgrounds to people and places you have
                  revealed. Requests: each new one waits in the setting's Players tab for you to approve.
                  Automatic: it joins the Web at once, and you see it there.
                </p>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Trait Caps <span class="chron-rules-subhead">Max dots a character may have in each category at creation</span></h4>
                <div class="chron-pool-grid">
                  <label class="chron-pool-label">Attributes</label>
                  <span></span>
                  <input type="number" id="chron-max-attributes" class="form-input chron-rules-num" value="${maxDots.attributes ?? 5}" min="1" max="10">
                  <span class="chron-rules-hint">Default: 5</span>

                  <label class="chron-pool-label">Talents</label>
                  <span></span>
                  <input type="number" id="chron-max-talents" class="form-input chron-rules-num" value="${maxDots.talents ?? 5}" min="1" max="5">
                  <span class="chron-rules-hint">Default: 5</span>

                  <label class="chron-pool-label">Skills</label>
                  <span></span>
                  <input type="number" id="chron-max-skills" class="form-input chron-rules-num" value="${maxDots.skills ?? 5}" min="1" max="5">
                  <span class="chron-rules-hint">Default: 5</span>

                  <label class="chron-pool-label">Knowledges</label>
                  <span></span>
                  <input type="number" id="chron-max-knowledges" class="form-input chron-rules-num" value="${maxDots.knowledges ?? 5}" min="1" max="5">
                  <span class="chron-rules-hint">Default: 5</span>

                  <label class="chron-pool-label">Backgrounds</label>
                  <span></span>
                  <input type="number" id="chron-max-backgrounds" class="form-input chron-rules-num" value="${maxDots.backgrounds ?? 5}" min="1" max="10">
                  <span class="chron-rules-hint">Default: 5</span>

                  <label class="chron-pool-label">Spheres</label>
                  <span></span>
                  <input type="number" id="chron-max-spheres" class="form-input chron-rules-num" value="${maxDots.spheres ?? 3}" min="1" max="5">
                  <span class="chron-rules-hint">Default: 3</span>

                  <label class="chron-pool-label">Arete</label>
                  <span></span>
                  <input type="number" id="chron-max-arete" class="form-input chron-rules-num" value="${maxDots.arete ?? 3}" min="1" max="10">
                  <span class="chron-rules-hint">Default: 3</span>

                  <label class="chron-pool-label">Willpower</label>
                  <span></span>
                  <input type="number" id="chron-max-willpower" class="form-input chron-rules-num" value="${maxDots.willpower ?? 10}" min="1" max="10">
                  <span class="chron-rules-hint">Default: 10</span>
                </div>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Bonus Dots <span class="chron-rules-subhead">Free dots given to all characters (don't cost freebies)</span></h4>
                <div id="chron-bonus-dots-list"></div>
                <button type="button" class="btn-ghost btn-sm" id="btn-add-bonus-dot">+ Add Bonus</button>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Custom Backgrounds</h4>
                <div id="chron-custom-bgs-list"></div>
                <button type="button" class="btn-ghost btn-sm" id="btn-add-custom-bg">+ Add Background</button>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Custom Abilities</h4>
                <div id="chron-custom-abils-list"></div>
                <button type="button" class="btn-ghost btn-sm" id="btn-add-custom-abil">+ Add Ability</button>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Custom Merits</h4>
                <div id="chron-custom-merits-list"></div>
                <button type="button" class="btn-ghost btn-sm" id="btn-add-custom-merit">+ Add Merit</button>
              </div>

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Custom Flaws</h4>
                <div id="chron-custom-flaws-list"></div>
                <button type="button" class="btn-ghost btn-sm" id="btn-add-custom-flaw">+ Add Flaw</button>
              </div>

              ${PrismUI.stRulesCardHTML(rules)}
              ${SorcererUI.stRulesCardHTML(rules)}
              ${VampireUI.stRulesCardHTML(rules)}

              <div class="chron-rules-group">
                <h4 class="chron-rules-heading">Allowed Factions
                  <span class="chron-rules-subhead">Restrict which affiliations characters may belong to</span>
                </h4>
                <p class="chron-rules-hint" style="margin:0 0 0.5rem">Leave all enabled to allow any group. Disable a faction to block it, or expand to restrict specific groups.</p>
                ${allFactions.map(f => {
                  const subs = FACTION_SUBFACTIONS[f]();
                  const isOn = facEnabled(f);
                  return `<div class="chron-faction-group" data-faction="${f}">
                    <div class="chron-faction-header">
                      <label class="chron-toggle-label chron-faction-main-label">
                        <input type="checkbox" class="chron-faction-cb" data-faction="${f}" ${isOn ? 'checked' : ''}>
                        <strong>${FACTION_LABEL[f]}</strong>
                      </label>
                      <button type="button" class="chron-subfac-toggle btn-ghost btn-sm" data-faction="${f}" ${!isOn ? 'disabled' : ''}>
                        ${allSubfacEnabled(f) ? 'All' : normFacForm[f].length + ' selected'} ▾
                      </button>
                    </div>
                    <div class="chron-subfac-list" id="chron-subfac-${f}" style="${!isOn ? 'display:none' : ''}">
                      <label class="chron-toggle-label chron-subfac-row chron-subfac-all-row">
                        <input type="checkbox" class="chron-subfac-all-cb" data-faction="${f}" ${allSubfacEnabled(f) ? 'checked' : ''}>
                        <em>All ${FACTION_LABEL[f]}</em>
                      </label>
                      <div class="chron-subfac-items" style="${allSubfacEnabled(f) ? 'display:none' : ''}">
                        ${subs.map(name => `
                        <label class="chron-toggle-label chron-subfac-row">
                          <input type="checkbox" class="chron-subfac-cb" data-faction="${f}" data-name="${escHtml(name)}" ${subfacEnabled(f, name) ? 'checked' : ''}>
                          ${escHtml(name)}
                        </label>`).join('')}
                      </div>
                    </div>
                  </div>`;
                }).join('')}
              </div>

            </div>
          </details>
          <div class="chronicle-form-actions">
            <div class="chronicle-form-actions-row">
              ${isEdit ? `<button class="btn-ghost" id="btn-discard-chronicle">Discard Changes</button>` : ''}
              <button class="btn-primary" id="btn-save-chronicle">${isEdit ? 'Save Changes' : 'Create Chronicle'}</button>
            </div>
            ${isEdit ? `<div class="chronicle-form-actions-row">
              <button class="btn-secondary" id="btn-deactivate-chronicle">Archive chronicle</button>
            </div>` : ''}
          </div>
        </div>
      </div>`;
  },

  // ── Detail view HTML ─────────────────────────────────────────────────────
  _detailHTML(c, notes = []) {
    const isActive  = c.is_active !== 0;
    const isST      = !!c.is_st || App.currentUser?.id === c.user_id || App.currentUser?.role === 'admin';
    const date = c.next_session
      ? new Date(c.next_session + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
      : null;
    const detailRules = (() => { try { return typeof c.rules === 'object' ? c.rules : JSON.parse(c.rules || '{}'); } catch { return {}; } })();
    // NPCs belong to the Storyteller rather than to a player, so they are
    // listed on their own. This whole endpoint is ST/admin only, so nothing
    // here is a disclosure decision — only a tidiness one.
    const pcs  = c.members.filter(m => !m.is_npc);
    const npcs = c.members.filter(m => m.is_npc);
    const memberRow = m => {
          const awards   = Array.isArray(m.xp_awards) ? m.xp_awards : [];
          const totalXp  = awards.reduce((s, e) => s + (e.amount || 0), 0);
          const xpTrack  = awards.length > 0
            ? `<div class="chron-xp-track">
                ${awards.map(e => `<span class="chron-xp-pill" title="${e.note ? escHtml(e.note) : 'XP Award'}">${e.amount > 0 ? '+' : ''}${e.amount}</span>`).join('')}
                <span class="chron-xp-total">${totalXp} XP</span>
               </div>`
            : `<div class="chron-xp-track chron-xp-track-empty"><span class="chron-xp-none">No XP awarded yet</span></div>`;
          return `
          <div class="chronicle-member-row chronicle-member-clickable" data-char-id="${m.id}">
            <div class="chronicle-member-info">
              <span class="chronicle-member-name">${escHtml(m.name)}</span>
              <span class="chronicle-member-meta">${escHtml(charAffiliationLabel(m))}${m.character_type === 'vampire' ? '' : ` · ${m.character_type === 'sorcerer' ? (m.numina_style === 'psychic' ? 'Psychic' : 'Hedge wizard') : m.character_type === 'mortal' ? 'Mortal' : `Arete ${m.arete}`} ${m.character_type === 'sorcerer' || m.character_type === 'mortal' ? '' : PrismUI.memberBadgeHTML(m, detailRules)}`}</span>
              ${m.owner_username ? `<span class="chronicle-member-owner">Player: ${escHtml(m.owner_username)}${m.owner_share_id ? ` <span class="share-id-inline" title="Share ID">${escHtml(m.owner_share_id)}</span>` : ''}</span>` : ''}
            </div>
            ${xpTrack}
            <div class="chronicle-member-actions">
              ${m.has_submitted_xp ? `<span class="member-xp-pending-badge" title="Has XP expenditures awaiting review">XP ●</span>` : ''}
              ${isActive ? `<div class="member-menu-wrap">
                <button class="member-menu-btn" data-char-id="${m.id}" title="Actions">⋮</button>
                <div class="member-menu-dropdown" hidden>
                  <button class="member-menu-item chronicle-remove-member" data-char-id="${m.id}">Remove from Chronicle</button>
                </div>
              </div>` : ''}
            </div>
          </div>`;
    };
    const membersHTML = pcs.length === 0
      ? `<p class="chronicle-empty-state">${isActive ? 'No characters have joined yet. Share your join code!' : 'No characters are assigned.'}</p>`
      : pcs.map(memberRow).join('');
    const npcsHTML = npcs.length === 0
      ? `<p class="chronicle-empty-state">No NPCs yet. They are built with no budgets or caps, and priced in experience.</p>`
      : npcs.map(memberRow).join('');

    const infoRows = [
      !isST && c.setting && `<div class="chronicle-info-row"><span class="chronicle-info-label">Setting</span><span>${escHtml(c.setting)}</span></div>`,
      !isST && c.year    && `<div class="chronicle-info-row"><span class="chronicle-info-label">Year</span><span>${escHtml(c.year)}</span></div>`,
      c.themes  && `<div class="chronicle-info-row"><span class="chronicle-info-label">Themes</span><span>${escHtml(c.themes)}</span></div>`,
      date && isActive && `<div class="chronicle-info-row"><span class="chronicle-info-label">Next Session</span><span>${date}</span></div>`,
    ].filter(Boolean).join('');

    return `
      <div class="chronicle-page">
        <nav class="page-breadcrumb" aria-label="Breadcrumb"><button class="btn-link" onclick="App.showDashboard()">← Home</button></nav>
        <div class="chronicle-page-header">
          <h2 class="section-title" style="margin:0">
            ${escHtml(c.name)}
            ${!isActive ? '<span class="chronicle-inactive-badge">Archived</span>' : ''}
          </h2>
          <div class="chronicle-world-line">${Worlds.chipHTML(c.world)}${isST ? `<button class="btn-ghost btn-sm" id="btn-chronicle-world">${c.world ? 'Move to another world…' : 'Move to a world…'}</button>` : ''}</div>
        </div>

        ${!isActive ? `<div class="chronicle-inactive-notice">
          This chronicle is archived. Its join code doesn't work, so no new characters can join.
          ${isST ? '<button class="btn-secondary btn-sm" id="btn-unarchive-chronicle">Unarchive</button>' : ''}
        </div>` : ''}

        <div class="chronicle-detail-body">
          <div class="chronicle-detail-main">
            ${isST ? SettingUI.sectionHTML(c) : ''}
            ${infoRows ? `<div class="chronicle-info-block">${infoRows}</div>` : ''}
            ${c.notes ? `<div class="chron-detail-description">${escHtml(c.notes)}</div>` : ''}
            ${this._rulesDisplayHTML(detailRules)}
            ${isST && c.members.length ? RulesUI.panelHTML() : ''}
          </div>
          <div class="chronicle-detail-sidebar">
            <div class="chronicle-join-block story-block">
              <div class="chronicle-info-label">Stories</div>
              <p class="chronicle-join-hint">${isST ? 'Story arcs, stories, chapters and scenes.' : 'What has happened so far.'}</p>
              <button class="btn-secondary btn-sm" id="btn-open-stories" onclick="Stories.open(${c.id})">${isST ? 'Stories and scenes' : 'The story so far'}</button>
              ${isST && c.setting_id ? `<button class="btn-ghost btn-sm" id="btn-open-chron-map" onclick="SettingUI.openChronicleMap(${c.id})">⌖ Chronicle map</button>` : ''}
            </div>
            ${Cabals.blockHTML()}
            ${isST ? SessionUI.cardHTML(c) : ''}
            ${isST && c.storytellers ? Transfers.storytellersHTML(c) : ''}
            ${isST && isActive ? DiscordCard.html() : ''}
            ${isActive ? `
            <div class="chronicle-join-block">
              <div class="chronicle-info-label">Join Code</div>
              <div class="chronicle-join-display">
                <span class="chronicle-join-code-big" id="join-code-display">${c.join_code}</span>
                <button class="btn-ghost btn-sm" id="btn-copy-join-code" title="Copy join code">Copy</button>
              </div>
              <p class="chronicle-join-hint">Share this code with players so they can join their character.</p>
            </div>` : ''}
            ${isActive ? `<div class="chronicle-bg-xp-status">
              <span class="chronicle-info-label">Background XP</span>
              <span class="chron-bg-xp-badge ${c.allow_bg_xp ? 'chron-bg-xp-on' : 'chron-bg-xp-off'}">
                ${c.allow_bg_xp ? 'Allowed' : 'Restricted'}
              </span>
            </div>` : ''}
          </div>
        </div>

        <div class="chronicle-members-block chronicle-members-fullwidth">
          <div class="chronicle-members-header">
            <div class="chronicle-info-label">Members (${c.members.length})</div>
            ${isActive && c.members.length > 0 ? `<button class="btn-secondary btn-sm" id="btn-grant-xp">Grant XP</button>` : ''}
          </div>
          <div id="chronicle-member-list">${membersHTML}</div>
        </div>

        <div class="chronicle-members-block chronicle-members-fullwidth">
          <div class="chronicle-members-header">
            <div class="chronicle-info-label">NPCs (${npcs.length})</div>
            ${isActive ? `<button class="btn-secondary btn-sm" id="btn-create-npc">+ Create NPC</button>` : ''}
          </div>
          <div id="chronicle-npc-list">${npcsHTML}</div>
        </div>

        <div class="chronicle-update-row">
          ${isActive ? `<button class="btn-ghost" id="btn-edit-chronicle">Update Chronicle</button>` : ''}
          <button class="btn-danger" id="btn-delete-chronicle">Delete Chronicle</button>
          <button class="btn-ghost btn-sm" onclick="Obsidian.exportChronicle(Chronicle._currentData)" title="Export to Obsidian">⟨⟩ Obsidian</button>
        </div>

        <div class="chronicle-notes-section">
          <div class="chronicle-notes-header">
            <div class="ornate-divider" style="flex:1;margin:0">— Storyteller Notes —</div>
            ${isActive ? `<button class="btn-secondary btn-sm" id="btn-new-note">+ New Note</button>` : ''}
          </div>
          <div id="note-form-container"></div>
          <div id="note-list">${this._notesListHTML(notes, isActive ? c.members : [])}</div>
        </div>

        ${isST ? this._chronCustomContentHTML(c) : ''}
      </div>`;
  },

  // ── Chronicle custom content section (ST only) ───────────────────────────
  _chronCustomContentHTML(c) {
    const cc  = c.customContent || {};
    const mf  = cc.merits_flaws || [];
    const rot = cc.rotes        || [];
    const bg  = cc.backgrounds  || [];
    const wnd = cc.wonders      || [];

    const _mfItem = x => `
      <div class="chron-cc-item" data-type="mf" data-id="${x.id}">
        <div class="chron-cc-item-main">
          <span class="chron-cc-item-name">${escHtml(x.name)}</span>
          <span class="chron-cc-kind-badge chron-cc-kind-${x.kind}">${x.kind}</span>
          <span class="chron-cc-item-cost">${escHtml(x.cost)} pt${x.cost !== '1' ? 's' : ''}</span>
          <span class="chron-cc-item-cat">${escHtml(x.category)}</span>
        </div>
        ${x.description ? `<div class="chron-cc-item-desc">${escHtml(x.description)}</div>` : ''}
        <div class="chron-cc-item-actions">
          <button class="btn-ghost btn-sm chron-cc-edit-btn" data-type="mf" data-id="${x.id}">Edit</button>
          <button class="btn-ghost btn-sm chron-cc-del-btn delete" data-type="mf" data-id="${x.id}">Delete</button>
        </div>
      </div>`;

    const _roteItem = x => {
      const sp = (() => { try { return JSON.parse(x.spheres||'{}'); } catch { return {}; } })();
      const spStr = Object.entries(sp).filter(([,v])=>v>0).map(([s,v])=>`${s} ${v}`).join(', ')||'—';
      return `
      <div class="chron-cc-item" data-type="rote" data-id="${x.id}">
        <div class="chron-cc-item-main">
          <span class="chron-cc-item-name">${escHtml(x.name)}</span>
          <span class="chron-cc-item-spheres">${escHtml(spStr)}</span>
          ${x.source ? `<span class="chron-cc-item-source">${escHtml(x.source)}</span>` : ''}
        </div>
        ${x.description ? `<div class="chron-cc-item-desc">${escHtml(x.description)}</div>` : ''}
        <div class="chron-cc-item-actions">
          <button class="btn-ghost btn-sm chron-cc-edit-btn" data-type="rote" data-id="${x.id}">Edit</button>
          <button class="btn-ghost btn-sm chron-cc-del-btn delete" data-type="rote" data-id="${x.id}">Delete</button>
        </div>
      </div>`;
    };

    const _bgItem = x => `
      <div class="chron-cc-item" data-type="bg" data-id="${x.id}">
        <div class="chron-cc-item-main">
          <span class="chron-cc-item-name">${escHtml(x.name)}</span>
          <span class="chron-cc-item-cost">Max ${x.max_dots} dots</span>
        </div>
        ${x.description ? `<div class="chron-cc-item-desc">${escHtml(x.description)}</div>` : ''}
        <div class="chron-cc-item-actions">
          <button class="btn-ghost btn-sm chron-cc-edit-btn" data-type="bg" data-id="${x.id}">Edit</button>
          <button class="btn-ghost btn-sm chron-cc-del-btn delete" data-type="bg" data-id="${x.id}">Delete</button>
        </div>
      </div>`;

    const _wndItem = x => `
      <div class="chron-cc-item" data-type="wonder" data-id="${x.id}">
        <div class="chron-cc-item-main">
          <span class="chron-cc-item-name">${escHtml(x.name)}</span>
          <span class="chron-cc-item-cost">Level ${x.level}</span>
        </div>
        ${x.description ? `<div class="chron-cc-item-desc">${escHtml(x.description)}</div>` : ''}
        <div class="chron-cc-item-actions">
          <button class="btn-ghost btn-sm chron-cc-edit-btn" data-type="wonder" data-id="${x.id}">Edit</button>
          <button class="btn-ghost btn-sm chron-cc-del-btn delete" data-type="wonder" data-id="${x.id}">Delete</button>
        </div>
      </div>`;

    const section = (title, id, items, itemFn, addBtns) => `
      <div class="chron-cc-group">
        <div class="chron-cc-group-header">
          <h4 class="chron-cc-heading">${title}</h4>
          <div class="chron-cc-add-btns">${addBtns}</div>
        </div>
        <div id="${id}-list">${items.length ? items.map(itemFn).join('') : `<p class="chron-cc-empty">None yet.</p>`}</div>
        <div id="${id}-form" class="chron-cc-form" style="display:none"></div>
      </div>`;

    return `
      <div class="chron-cc-section">
        <div class="ornate-divider" style="margin:1.5rem 0 1rem">— Chronicle Custom Content —</div>
        ${c.world ? `<p class="chron-cc-intro chron-cc-world" id="chron-cc-world">This chronicle is in <strong>${escHtml(c.world.name)}</strong>, so its players use that world’s
          <a href="/worlds/${c.world.id}/encyclopedia" onclick="event.preventDefault(); App.showEncyclopedia({ world: ${c.world.id}, changed: true })">encyclopedia</a>
          for merits, flaws, Backgrounds, rotes and wonders. What was here has been copied in; anything new you add here is copied in too. Change or remove them in the encyclopedia.</p>`
        : '<p class="chron-cc-intro">Content created here is available to all members of this chronicle in their Grimoire.</p>'}
        ${section('Merits &amp; Flaws', 'chron-cc-mf', mf, _mfItem,
            `<button class="btn-secondary btn-sm chron-cc-add-btn" data-type="mf" data-kind="merit">＋ Merit</button>
             <button class="btn-secondary btn-sm chron-cc-add-btn" data-type="mf" data-kind="flaw">＋ Flaw</button>`)}
        ${section('Rotes', 'chron-cc-rotes', rot, _roteItem,
            `<button class="btn-secondary btn-sm chron-cc-add-btn" data-type="rote">＋ Rote</button>`)}
        ${section('Backgrounds', 'chron-cc-bgs', bg, _bgItem,
            `<button class="btn-secondary btn-sm chron-cc-add-btn" data-type="bg">＋ Background</button>`)}
        ${section('Wonders', 'chron-cc-wonders', wnd, _wndItem,
            `<button class="btn-secondary btn-sm chron-cc-add-btn" data-type="wonder">＋ Wonder</button>`)}
      </div>`;
  },

  // ── Rules display summary (read-only, shown on detail screen) ───────────────
  _rulesDisplayHTML(rules) {
    if (!rules) return '';
    const fp      = rules.freebiePoints;
    const mc      = rules.meritCap;
    const fc      = rules.flawCap;
    const bds     = (rules.bonusDots         || []).filter(bd => bd.amount > 0);
    const cBgs    = (rules.customBackgrounds || []).filter(b  => b.name?.trim());
    const cAbils  = (rules.customAbilities   || []).filter(a  => a.name?.trim());
    const cMerits = (rules.customMerits      || []).filter(m  => m.name?.trim());
    const cFlaws  = (rules.customFlaws       || []).filter(f  => f.name?.trim());
    const normFacDetail = normalizeAllowedFactions(rules.allowedFactions);
    const abilCat = { talents: 'Talent', skills: 'Skill', knowledges: 'Knowledge' };
    const bdTarget = bd => {
      const map = { arete:'Arete', focus_sphere:'Focus Sphere', any_ability:'any Ability',
        attribute:'any Attribute', talent:'any Talent', skill:'any Skill',
        knowledge:'any Knowledge', sphere:'any Sphere', background:'any Background' };
      return bd.name || map[bd.type] || bd.type;
    };

    const md     = rules.maxDots || {};
    const MAXDOT_DEFAULTS = { attributes: 5, talents: 5, skills: 5, knowledges: 5, backgrounds: 5, spheres: 3, arete: 3, willpower: 10 };
    const MAXDOT_LABELS   = { attributes: 'Attributes', talents: 'Talents', skills: 'Skills', knowledges: 'Knowledges', backgrounds: 'Backgrounds', spheres: 'Spheres', arete: 'Arete', willpower: 'Willpower' };
    const capPills = Object.entries(md)
      .filter(([cat, val]) => val !== MAXDOT_DEFAULTS[cat])
      .map(([cat, val]) => `<span class="chron-dr-pill">Max ${MAXDOT_LABELS[cat] || cat}: ${val}</span>`).join('');

    const hasPoolChange = (fp !== undefined && fp !== 15)
                       || (mc !== undefined && mc !== null)
                       || (fc !== undefined && fc !== 7);
    const hasContent = hasPoolChange || capPills || bds.length || cBgs.length || cAbils.length
                    || cMerits.length || cFlaws.length || normFacDetail || PrismUI.stRulesActive(rules) || SorcererUI.stRulesActive(rules) || VampireUI.stRulesActive(rules);
    if (!hasContent) return '';

    const sec = (label, rows) => rows ? `
      <div class="chron-detail-rules-group">
        <div class="chron-detail-rules-label">${label}</div>
        <div class="chron-detail-rules-items">${rows}</div>
      </div>` : '';

    let html = '';

    if (hasPoolChange) {
      let rows = '';
      if (fp !== undefined && fp !== 15) rows += `<span class="chron-dr-pill">${fp} freebie pts</span>`;
      if (mc !== undefined && mc !== null) rows += `<span class="chron-dr-pill">Merit cap: ${mc}</span>`;
      if (fc !== undefined && fc !== 7)   rows += `<span class="chron-dr-pill">Flaw cap: ${fc}</span>`;
      html += sec('Point Pools', rows);
    }
    if (capPills) html += sec('Trait Caps', capPills);
    if (bds.length) html += sec('Bonus Dots',
      bds.map(bd => `<span class="chron-dr-pill chron-dr-bonus">+${bd.amount} ${escHtml(bdTarget(bd))}</span>`).join(''));
    if (normFacDetail) {
      const facPills = Object.entries(normFacDetail).flatMap(([f, subs]) => {
        const label = FACTION_LABEL[f] || f;
        if (!subs.length) return [`<span class="chron-dr-pill">${escHtml(label)}</span>`];
        return subs.map(s => `<span class="chron-dr-pill">${escHtml(label)}: ${escHtml(s)}</span>`);
      }).join('');
      html += sec('Allowed Factions', facPills);
    }
    html += PrismUI.stDetailRulesHTML(rules, sec);
    html += SorcererUI.stDetailRulesHTML(rules, sec);
    html += VampireUI.stDetailRulesHTML(rules, sec);
    if (cAbils.length) html += sec('Custom Abilities',
      cAbils.map(a => `<span class="chron-dr-pill">${escHtml(a.name)} <em>${abilCat[a.category]||a.category}</em></span>`).join(''));
    if (cBgs.length) html += sec('Custom Backgrounds',
      cBgs.map(b => `<span class="chron-dr-pill">${escHtml(b.name)}</span>`).join(''));
    if (cMerits.length) html += sec('Custom Merits',
      cMerits.map(m => `<span class="chron-dr-pill">${escHtml(m.name)} <em>${m.cost}pt</em></span>`).join(''));
    if (cFlaws.length) html += sec('Custom Flaws',
      cFlaws.map(f => `<span class="chron-dr-pill">${escHtml(f.name)} <em>+${f.cost}pt</em></span>`).join(''));

    return `<div class="chron-detail-rules"><div class="chron-detail-rules-title">Character Creation Rules</div>${html}</div>`;
  },

  // ── Notes list HTML ───────────────────────────────────────────────────────
  _notesListHTML(notes, members = []) {
    if (!notes.length) {
      return `<p class="chronicle-empty-state">No notes yet. Click <em>+ New Note</em> to write one.</p>`;
    }
    return notes.map(n => this._noteCardHTML(n, members)).join('');
  },

  _noteCardHTML(note, members = []) {
    const sharedTo    = note.shares || [];
    const unreadCount = sharedTo.filter(s => !s.seen_at).length;
    const preview     = note.body.replace(/<[^>]+>/g, '').trim().slice(0, 160);

    const shareStatusHTML = sharedTo.length
      ? sharedTo.map(s => `
          <span class="note-share-recipient">
            ${escHtml(s.character_name)}
            ${s.seen_at
              ? `<span class="note-read-stamp">Read ${formatDateTime(s.seen_at)}</span>`
              : `<span class="note-unread-stamp">Unread</span>`
            }
          </span>`).join('')
      : `<span class="note-not-shared">Not shared</span>`;

    return `
      <div class="note-card" data-note-id="${note.id}">
        <div class="note-card-header">
          <div class="note-card-title-row">
            <span class="note-card-title">${escHtml(note.title)}</span>
            ${unreadCount ? `<span class="note-unread-badge">${unreadCount} unread</span>` : ''}
          </div>
          <div class="note-card-actions">
            <button class="btn-ghost btn-sm note-edit-btn" data-note-id="${note.id}">Edit</button>
            <button class="btn-danger btn-sm note-delete-btn" data-note-id="${note.id}">Delete</button>
          </div>
        </div>
        ${preview ? `<div class="note-card-preview">${escHtml(preview)}${note.body.replace(/<[^>]+>/g,'').trim().length > 160 ? '…' : ''}</div>` : ''}
        <div class="note-card-footer">
          <div class="note-share-status">${shareStatusHTML}</div>
          <span class="note-date">${formatDate(note.updated_at)}</span>
        </div>
      </div>`;
  },

  // ── Note editor form HTML ─────────────────────────────────────────────────
  _noteFormHTML(note, members = []) {
    const sharedIds = (note?.shares || []).map(s => s.character_id);
    const memberChecks = members.length
      ? members.map(m => `
          <label class="note-share-checkbox">
            <input type="checkbox" class="note-share-check" value="${m.id}" ${sharedIds.includes(m.id) ? 'checked' : ''} />
            <span>${escHtml(m.name)}</span>
            ${m.owner_username ? `<span class="note-share-player">(${escHtml(m.owner_username)})</span>` : ''}
          </label>`).join('')
      : `<span class="chronicle-empty-state" style="font-size:0.8rem">No members yet — share your join code first.</span>`;
    return `
      <div class="note-form">
        <input type="text" id="note-title-input" class="note-title-input"
               placeholder="Note title…" value="${escHtml(note?.title || '')}" maxlength="120" />
        <div id="note-editor-container"></div>
        <div class="note-share-section">
          <div class="note-share-label">Share with players:</div>
          <div class="note-share-list">${memberChecks}</div>
        </div>
        <div class="note-form-actions">
          <button class="btn-ghost" id="note-cancel-btn">Cancel</button>
          <button class="btn-primary" id="note-save-btn">${note ? 'Update Note' : 'Save Note'}</button>
        </div>
      </div>`;
  },

  // ── Open note form (create or edit) ──────────────────────────────────────
  async _openNoteForm(c, note = null) {
    const container = $('#note-form-container');
    if (!container) return;
    this._quill = null;
    container.innerHTML = this._noteFormHTML(note, c.members);
    container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    let QuillCtor;
    try {
      QuillCtor = await loadQuill();
    } catch {
      toast('Could not load the note editor. Check your connection and try again.', 'error');
      container.innerHTML = '';
      return;
    }
    // The form may have been cancelled or replaced while the editor was downloading
    if (!$('#note-editor-container')) return;

    // Phones get a compact toolbar: the full set wraps to three rows at 390px
    const phone = window.matchMedia && window.matchMedia('(max-width: 600px)').matches;
    this._quill = new QuillCtor('#note-editor-container', {
      theme: 'snow',
      placeholder: 'Write your note here…',
      modules: {
        toolbar: phone ? [
          ['bold', 'italic', 'underline'],
          [{ header: 2 }, { list: 'bullet' }],
          ['clean'],
        ] : [
          ['bold', 'italic', 'underline', 'strike'],
          [{ header: [1, 2, 3, false] }],
          [{ list: 'ordered' }, { list: 'bullet' }],
          ['blockquote'],
          ['clean'],
        ],
      },
    });
    if (note?.body) this._quill.clipboard.dangerouslyPasteHTML(note.body);
    $('#note-title-input')?.focus();

    $('#note-cancel-btn')?.addEventListener('click', () => {
      this._quill = null;
      container.innerHTML = '';
    });

    $('#note-save-btn')?.addEventListener('click', async () => {
      const title = $('#note-title-input')?.value?.trim();
      if (!title) { toast('Note title is required.', 'error'); return; }
      const body = this._quill?.root.innerHTML || '';
      const charIds = $$('.note-share-check:checked').map(cb => parseInt(cb.value));
      const btn = $('#note-save-btn');
      if (btn) btn.disabled = true;
      try {
        const url  = note ? `/api/chronicles/${c.id}/notes/${note.id}` : `/api/chronicles/${c.id}/notes`;
        const r = await fetch(url, {
          method: note ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, body, character_ids: charIds }),
        });
        if (!r.ok) throw new Error();
        this._quill = null;
        toast(note ? 'Note updated.' : 'Note created!');
        await this.showDetail(c.id);
      } catch {
        toast('Failed to save note.', 'error');
        if (btn) btn.disabled = false;
      }
    });
  },

  // ── Form listeners (create & edit) ───────────────────────────────────────
  _attachFormListeners(c) {
    const isEdit = !!c;

    // ── Setting choice (create only): fill "One of my settings" ──────────────
    if (!isEdit) {
      const showFor = () => {
        const m = document.querySelector('input[name="chron-setting-mode"]:checked')?.value;
        $$('.chron-setting-new').forEach(el => { el.hidden = m !== 'new'; });
        const sel = $('#chron-setting-existing'); if (sel) sel.hidden = m !== 'existing';
      };
      $$('input[name="chron-setting-mode"]').forEach(r => r.addEventListener('change', showFor));
      SettingUI._mySettings().then(list => {
        if (!list.length || !$('#chron-setting-existing')) return;
        $('#chron-setting-existing').innerHTML = list.map(s => `<option value="${s.id}">${escHtml(s.name)}${s.year ? ` (${escHtml(s.year)})` : ''}${s.chronicles.length ? ` · ${escHtml(s.chronicles.map(x => x.name).join(', '))}` : ''}</option>`).join('');
        $('#chron-setting-existing-opt').hidden = false;
        showFor();
      }).catch(() => {});
    }

    // ── Rules state ───────────────────────────────────────────────────────────
    const existingRules = (() => { try { return typeof c?.rules === 'object' ? c.rules : JSON.parse(c?.rules || '{}'); } catch { return {}; } })();
    const rulesState = {
      bonusDots:         (existingRules.bonusDots         || []).map(x => ({...x})),
      customBackgrounds: (existingRules.customBackgrounds  || []).map(x => ({...x})),
      customAbilities:   (existingRules.customAbilities    || []).map(x => ({...x})),
      customMerits:      (existingRules.customMerits       || []).map(x => ({...x})),
      customFlaws:       (existingRules.customFlaws        || []).map(x => ({...x})),
    };

    function genId(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 9); }

    const BD_TYPES = [
      { value: 'attribute',    label: 'Attribute' },
      { value: 'talent',       label: 'Talent' },
      { value: 'skill',        label: 'Skill' },
      { value: 'knowledge',    label: 'Knowledge' },
      { value: 'any_ability',  label: 'Any Ability' },
      { value: 'sphere',       label: 'Sphere' },
      { value: 'focus_sphere', label: 'Focus Sphere' },
      { value: 'background',   label: 'Background' },
      { value: 'arete',        label: 'Arete' },
    ];
    // Types that have no name sub-selector (fixed or character-determined)
    const BD_NO_NAME_TYPES = new Set(['arete','focus_sphere','any_ability']);
    const BD_SPHERE_NAMES = ['Correspondence','Entropy','Forces','Life','Matter','Mind','Prime','Spirit','Time'];
    const BD_ATTR_NAMES   = ['Strength','Dexterity','Stamina','Charisma','Manipulation','Appearance','Perception','Intelligence','Wits'];

    function getBdNameOptions(type, currentName) {
      const any = `<option value="" ${!currentName ? 'selected' : ''}>(any ${BD_TYPES.find(t=>t.value===type)?.label || type})</option>`;
      let items = [];
      if (type === 'attribute') {
        items = BD_ATTR_NAMES;
      } else if (type === 'talent') {
        items = [...M20.TALENTS.map(a=>a.name), ...rulesState.customAbilities.filter(a=>a.category==='talents'&&a.name).map(a=>a.name)];
      } else if (type === 'skill') {
        items = [...M20.SKILLS.map(a=>a.name), ...rulesState.customAbilities.filter(a=>a.category==='skills'&&a.name).map(a=>a.name)];
      } else if (type === 'knowledge') {
        items = [...M20.KNOWLEDGES.map(a=>a.name), ...rulesState.customAbilities.filter(a=>a.category==='knowledges'&&a.name).map(a=>a.name)];
      } else if (type === 'sphere') {
        items = BD_SPHERE_NAMES;
      } else if (type === 'background') {
        items = [...M20.BACKGROUNDS.map(b=>b.name), ...rulesState.customBackgrounds.filter(b=>b.name).map(b=>b.name)];
      }
      return any + items.map(n => `<option value="${escHtml(n)}" ${currentName===n?'selected':''}>${escHtml(n)}</option>`).join('');
    }
    const MF_CATEGORIES = ['Physical', 'Mental', 'Social', 'Supernatural'];
    const ABIL_CATEGORIES = [
      { value: 'talents',    label: 'Talent' },
      { value: 'skills',     label: 'Skill' },
      { value: 'knowledges', label: 'Knowledge' },
    ];

    function renderBonusDotsList() {
      const el = document.getElementById('chron-bonus-dots-list');
      if (!el) return;
      el.innerHTML = rulesState.bonusDots.map((bd, i) => {
        const noName = BD_NO_NAME_TYPES.has(bd.type);
        const typeHint = bd.type === 'focus_sphere' ? '<span class="chron-rules-hint">Character\'s affinity sphere</span>'
                       : bd.type === 'any_ability'  ? '<span class="chron-rules-hint">Any talent, skill, or knowledge</span>'
                       : '';
        return `
        <div class="chron-rules-item" data-idx="${i}">
          <select class="form-input chron-rules-sel bd-type" data-idx="${i}">
            ${BD_TYPES.map(t => `<option value="${t.value}" ${bd.type === t.value ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
          ${noName ? typeHint : `<select class="form-input chron-rules-name bd-name" data-idx="${i}">
            ${getBdNameOptions(bd.type, bd.name)}
          </select>`}
          <input type="number" class="form-input chron-rules-num bd-amount" value="${bd.amount || 1}" min="1" max="10">
          <button type="button" class="btn-ghost btn-sm chron-rules-remove" data-list="bonusDots" data-idx="${i}">✕</button>
        </div>`;
      }).join('') || '<p class="chron-rules-empty">No bonus dots set.</p>';
      // Attach type-change listener to update name dropdown live
      el.querySelectorAll('.bd-type').forEach(sel => {
        sel.addEventListener('change', () => {
          const idx = parseInt(sel.dataset.idx);
          rulesState.bonusDots[idx].type = sel.value;
          rulesState.bonusDots[idx].name = null;
          renderBonusDotsList();
          attachRulesListDelegation();
        });
      });
    }

    function renderCustomBgList() {
      const el = document.getElementById('chron-custom-bgs-list');
      if (!el) return;
      el.innerHTML = rulesState.customBackgrounds.map((bg, i) => `
        <div class="chron-rules-item" data-idx="${i}">
          <input type="text" class="form-input chron-rules-name cbg-name" placeholder="Background name" value="${escHtml(bg.name || '')}">
          <input type="number" class="form-input chron-rules-num cbg-max" value="${bg.max || 5}" min="1" max="10" title="Max dots">
          <input type="text" class="form-input chron-rules-desc cbg-desc" placeholder="Description (optional)" value="${escHtml(bg.description || '')}">
          <button type="button" class="btn-ghost btn-sm chron-rules-remove" data-list="customBackgrounds" data-idx="${i}">✕</button>
        </div>`).join('') || '<p class="chron-rules-empty">No custom backgrounds.</p>';
    }

    function renderCustomAbilList() {
      const el = document.getElementById('chron-custom-abils-list');
      if (!el) return;
      el.innerHTML = rulesState.customAbilities.map((a, i) => `
        <div class="chron-rules-item" data-idx="${i}">
          <input type="text" class="form-input chron-rules-name ca-name" placeholder="Ability name" value="${escHtml(a.name || '')}">
          <select class="form-input chron-rules-sel ca-cat">
            ${ABIL_CATEGORIES.map(c2 => `<option value="${c2.value}" ${a.category === c2.value ? 'selected' : ''}>${c2.label}</option>`).join('')}
          </select>
          <button type="button" class="btn-ghost btn-sm chron-rules-remove" data-list="customAbilities" data-idx="${i}">✕</button>
        </div>`).join('') || '<p class="chron-rules-empty">No custom abilities.</p>';
    }

    function renderCustomMeritList() {
      const el = document.getElementById('chron-custom-merits-list');
      if (!el) return;
      el.innerHTML = rulesState.customMerits.map((m, i) => `
        <div class="chron-rules-item" data-idx="${i}">
          <input type="text" class="form-input chron-rules-name cm-name" placeholder="Merit name" value="${escHtml(m.name || '')}">
          <input type="number" class="form-input chron-rules-num cm-cost" value="${m.cost || 1}" min="1" max="7" title="Cost (pts)">
          <select class="form-input chron-rules-sel cm-cat">
            ${MF_CATEGORIES.map(cat => `<option value="${cat}" ${m.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
          </select>
          <input type="text" class="form-input chron-rules-desc cm-desc" placeholder="Description (optional)" value="${escHtml(m.description || '')}">
          <button type="button" class="btn-ghost btn-sm chron-rules-remove" data-list="customMerits" data-idx="${i}">✕</button>
        </div>`).join('') || '<p class="chron-rules-empty">No custom merits.</p>';
    }

    function renderCustomFlawList() {
      const el = document.getElementById('chron-custom-flaws-list');
      if (!el) return;
      el.innerHTML = rulesState.customFlaws.map((f, i) => `
        <div class="chron-rules-item" data-idx="${i}">
          <input type="text" class="form-input chron-rules-name cf-name" placeholder="Flaw name" value="${escHtml(f.name || '')}">
          <input type="number" class="form-input chron-rules-num cf-cost" value="${f.cost || 1}" min="1" max="7" title="Bonus pts">
          <select class="form-input chron-rules-sel cf-cat">
            ${MF_CATEGORIES.map(cat => `<option value="${cat}" ${f.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
          </select>
          <input type="text" class="form-input chron-rules-desc cf-desc" placeholder="Description (optional)" value="${escHtml(f.description || '')}">
          <button type="button" class="btn-ghost btn-sm chron-rules-remove" data-list="customFlaws" data-idx="${i}">✕</button>
        </div>`).join('') || '<p class="chron-rules-empty">No custom flaws.</p>';
    }

    // Initial render
    renderBonusDotsList();
    renderCustomBgList();
    renderCustomAbilList();
    renderCustomMeritList();
    renderCustomFlawList();

    // Merit cap toggle
    document.getElementById('chron-merit-uncapped')?.addEventListener('change', e => {
      const capInput = document.getElementById('chron-merit-cap');
      if (capInput) capInput.disabled = e.target.checked;
    });
    // Flaw cap toggle
    document.getElementById('chron-flaw-uncapped')?.addEventListener('change', e => {
      const capInput = document.getElementById('chron-flaw-cap');
      if (capInput) capInput.disabled = e.target.checked;
    });

    // ── Faction / subfaction interaction ───────────────────────────────────────
    function updateSubfacToggleLabel(f) {
      const btn = document.querySelector(`.chron-subfac-toggle[data-faction="${f}"]`);
      if (!btn) return;
      const allCb = document.querySelector(`.chron-subfac-all-cb[data-faction="${f}"]`);
      const picked = [...document.querySelectorAll(`.chron-subfac-cb[data-faction="${f}"]:checked`)].length;
      const total  = FACTION_SUBFACTIONS[f]().length;
      btn.textContent = (allCb?.checked || picked === total) ? 'All ▾' : `${picked} selected ▾`;
    }

    PrismUI.attachSTForm(document);
    SorcererUI.attachSTForm(document);

    document.querySelectorAll('.chron-faction-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const f = cb.dataset.faction;
        const list   = document.getElementById(`chron-subfac-${f}`);
        const toggle = document.querySelector(`.chron-subfac-toggle[data-faction="${f}"]`);
        if (list)   list.style.display   = cb.checked ? '' : 'none';
        if (toggle) toggle.disabled       = !cb.checked;
      });
    });

    document.querySelectorAll('.chron-subfac-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const f     = btn.dataset.faction;
        const items = document.querySelector(`#chron-subfac-${f} .chron-subfac-items`);
        if (!items) return;
        const open  = items.style.display !== 'none';
        items.style.display = open ? 'none' : '';
        // When expanding, sync "all" checkbox state
        if (!open) {
          const allCb  = document.querySelector(`.chron-subfac-all-cb[data-faction="${f}"]`);
          const subCbs = [...document.querySelectorAll(`.chron-subfac-cb[data-faction="${f}"]`)];
          if (allCb?.checked) subCbs.forEach(s => { s.checked = true; });
        }
      });
    });

    document.querySelectorAll('.chron-subfac-all-cb').forEach(allCb => {
      allCb.addEventListener('change', () => {
        const f     = allCb.dataset.faction;
        const items = document.querySelector(`#chron-subfac-${f} .chron-subfac-items`);
        if (allCb.checked) {
          // Check all individual boxes and hide the expanded list
          document.querySelectorAll(`.chron-subfac-cb[data-faction="${f}"]`).forEach(s => { s.checked = true; });
          if (items) items.style.display = 'none';
        } else {
          // Show individual list to let ST pick
          if (items) items.style.display = '';
        }
        updateSubfacToggleLabel(f);
      });
    });

    document.querySelectorAll('.chron-subfac-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const f      = cb.dataset.faction;
        const subCbs = [...document.querySelectorAll(`.chron-subfac-cb[data-faction="${f}"]`)];
        const allCb  = document.querySelector(`.chron-subfac-all-cb[data-faction="${f}"]`);
        const allChecked = subCbs.every(s => s.checked);
        if (allCb) allCb.checked = allChecked;
        if (allChecked) {
          const items = document.querySelector(`#chron-subfac-${f} .chron-subfac-items`);
          if (items) items.style.display = 'none';
        }
        updateSubfacToggleLabel(f);
      });
    });

    // Add buttons
    document.getElementById('btn-add-bonus-dot')?.addEventListener('click', () => {
      rulesState.bonusDots.push({ type: 'talent', name: null, amount: 1 });
      renderBonusDotsList();
      attachRulesListDelegation();
    });
    document.getElementById('btn-add-custom-bg')?.addEventListener('click', () => {
      rulesState.customBackgrounds.push({ id: genId('cb'), name: '', max: 5, description: '' });
      renderCustomBgList();
      attachRulesListDelegation();
    });
    document.getElementById('btn-add-custom-abil')?.addEventListener('click', () => {
      rulesState.customAbilities.push({ id: genId('ca'), name: '', category: 'talents' });
      renderCustomAbilList();
      attachRulesListDelegation();
    });
    document.getElementById('btn-add-custom-merit')?.addEventListener('click', () => {
      rulesState.customMerits.push({ id: genId('cm'), name: '', cost: 1, category: 'Social', description: '' });
      renderCustomMeritList();
      attachRulesListDelegation();
    });
    document.getElementById('btn-add-custom-flaw')?.addEventListener('click', () => {
      rulesState.customFlaws.push({ id: genId('cf'), name: '', cost: 1, category: 'Social', description: '' });
      renderCustomFlawList();
      attachRulesListDelegation();
    });

    function attachRulesListDelegation() {
      document.querySelectorAll('.chron-rules-remove').forEach(btn => {
        btn.onclick = () => {
          const list = btn.dataset.list;
          const idx  = parseInt(btn.dataset.idx);
          rulesState[list].splice(idx, 1);
          if (list === 'bonusDots')              renderBonusDotsList();
          else if (list === 'customBackgrounds') renderCustomBgList();
          else if (list === 'customAbilities')   renderCustomAbilList();
          else if (list === 'customMerits')      renderCustomMeritList();
          else if (list === 'customFlaws')       renderCustomFlawList();
          attachRulesListDelegation();
        };
      });
    }
    attachRulesListDelegation();

    function collectRules() {
      // Sync in-memory state from current DOM values before collecting
      document.querySelectorAll('#chron-bonus-dots-list .chron-rules-item').forEach((row, i) => {
        if (!rulesState.bonusDots[i]) return;
        const type = row.querySelector('.bd-type')?.value || 'talent';
        rulesState.bonusDots[i].type   = type;
        // Types with no name selector store null (applied by the engine at runtime)
        const noName = ['arete','focus_sphere','any_ability'].includes(type);
        const nameVal = noName ? null : (row.querySelector('.bd-name')?.value || null);
        rulesState.bonusDots[i].name   = nameVal || null;
        rulesState.bonusDots[i].amount = parseInt(row.querySelector('.bd-amount')?.value) || 1;
      });
      document.querySelectorAll('#chron-custom-bgs-list .chron-rules-item').forEach((row, i) => {
        if (!rulesState.customBackgrounds[i]) return;
        rulesState.customBackgrounds[i].name        = row.querySelector('.cbg-name')?.value?.trim() || '';
        rulesState.customBackgrounds[i].max         = parseInt(row.querySelector('.cbg-max')?.value) || 5;
        rulesState.customBackgrounds[i].description = row.querySelector('.cbg-desc')?.value?.trim() || '';
      });
      document.querySelectorAll('#chron-custom-abils-list .chron-rules-item').forEach((row, i) => {
        if (!rulesState.customAbilities[i]) return;
        rulesState.customAbilities[i].name     = row.querySelector('.ca-name')?.value?.trim() || '';
        rulesState.customAbilities[i].category = row.querySelector('.ca-cat')?.value || 'talents';
      });
      document.querySelectorAll('#chron-custom-merits-list .chron-rules-item').forEach((row, i) => {
        if (!rulesState.customMerits[i]) return;
        rulesState.customMerits[i].name        = row.querySelector('.cm-name')?.value?.trim() || '';
        rulesState.customMerits[i].cost        = parseInt(row.querySelector('.cm-cost')?.value) || 1;
        rulesState.customMerits[i].category    = row.querySelector('.cm-cat')?.value || 'Social';
        rulesState.customMerits[i].description = row.querySelector('.cm-desc')?.value?.trim() || '';
      });
      document.querySelectorAll('#chron-custom-flaws-list .chron-rules-item').forEach((row, i) => {
        if (!rulesState.customFlaws[i]) return;
        rulesState.customFlaws[i].name        = row.querySelector('.cf-name')?.value?.trim() || '';
        rulesState.customFlaws[i].cost        = parseInt(row.querySelector('.cf-cost')?.value) || 1;
        rulesState.customFlaws[i].category    = row.querySelector('.cf-cat')?.value || 'Social';
        rulesState.customFlaws[i].description = row.querySelector('.cf-desc')?.value?.trim() || '';
      });

      const meritUncapped = document.getElementById('chron-merit-uncapped')?.checked;
      const flawUncapped  = document.getElementById('chron-flaw-uncapped')?.checked;
      // Collect allowedFactions as object { faction: string[] } or null
      const allowedFactionsObj = {};
      let anyFactionRestriction = false;
      ['Traditions', 'Technocracy', 'Disparates'].forEach(f => {
        const fCb = document.querySelector(`.chron-faction-cb[data-faction="${f}"]`);
        if (!fCb?.checked) { anyFactionRestriction = true; return; } // faction disabled — not in result
        const allCb = document.querySelector(`.chron-subfac-all-cb[data-faction="${f}"]`);
        if (allCb?.checked) {
          allowedFactionsObj[f] = []; // all subfactions
        } else {
          const picked = [...document.querySelectorAll(`.chron-subfac-cb[data-faction="${f}"]:checked`)].map(cb => cb.dataset.name);
          allowedFactionsObj[f] = picked;
          if (picked.length < FACTION_SUBFACTIONS[f]().length) anyFactionRestriction = true;
        }
      });
      const allFactionKeys = ['Traditions', 'Technocracy', 'Disparates'];
      const allEnabled = allFactionKeys.every(f => f in allowedFactionsObj && allowedFactionsObj[f].length === 0);
      const allowedFactions = (anyFactionRestriction || !allEnabled) ? allowedFactionsObj : null;
      // Collect trait caps — only store categories that differ from their default
      const MAXDOT_DEFAULTS = { attributes: 5, talents: 5, skills: 5, knowledges: 5, backgrounds: 5, spheres: 3, arete: 3, willpower: 10 };
      const maxDotsCollected = {};
      Object.entries(MAXDOT_DEFAULTS).forEach(([cat, def]) => {
        const val = parseInt(document.getElementById(`chron-max-${cat}`)?.value);
        if (!isNaN(val) && val !== def) maxDotsCollected[cat] = val;
      });
      return {
        freebiePoints:      parseInt(document.getElementById('chron-freebie-pts')?.value) || 15,
        meritCap:           meritUncapped ? null : (parseInt(document.getElementById('chron-merit-cap')?.value) || 7),
        flawCap:            flawUncapped  ? null : (parseInt(document.getElementById('chron-flaw-cap')?.value)  ?? 7),
        maxDots:            Object.keys(maxDotsCollected).length ? maxDotsCollected : undefined,
        bonusDots:          rulesState.bonusDots.filter(bd => bd.amount > 0),
        customBackgrounds:  rulesState.customBackgrounds.filter(bg => bg.name),
        customAbilities:    rulesState.customAbilities.filter(a => a.name),
        customMerits:       rulesState.customMerits.filter(m => m.name),
        customFlaws:        rulesState.customFlaws.filter(f => f.name),
        allowedFactions,
        // Only stored when switched off, so the default stays "absent = allowed".
        allowFreeBuild:     document.getElementById('chron-allow-free-build')?.checked === false ? false : undefined,
        bgWeb:              (v => v && v !== 'requests' ? v : undefined)(document.getElementById('chron-bg-web')?.value),
        ...PrismUI.collectSTRules(),
        ...SorcererUI.collectSTRules(),
        ...VampireUI.collectSTRules(),
      };
    }

    $('#chron-cabal-on')?.addEventListener('change', e => {
      $('#chron-cabal-name-row').style.display = e.target.checked ? '' : 'none';
      if (e.target.checked) $('#chron-cabal-name').focus();
    });
    $('#btn-save-chronicle')?.addEventListener('click', async () => {
      const name = $('#chron-name')?.value?.trim();
      if (!name) { toast('Chronicle name is required.', 'error'); return; }
      const mode = isEdit ? null : document.querySelector('input[name="chron-setting-mode"]:checked')?.value;
      const city = $('#chron-setting')?.value?.trim() || '', year = $('#chron-year')?.value?.trim() || '';
      if (mode === 'new' && !city && $('#chron-setting-wizard')?.checked) { toast('Name the city to build it with the wizard.', 'error'); return; }
      if (mode === 'existing' && !$('#chron-setting-existing')?.value) { toast('Pick one of your settings.', 'error'); return; }
      const cabalName = !isEdit && $('#chron-cabal-on')?.checked ? $('#chron-cabal-name').value.trim() : '';
      if (!isEdit && $('#chron-cabal-on')?.checked && !cabalName) { toast('Name the cabal, or untick it.', 'error'); $('#chron-cabal-name').focus(); return; }
      const body = {
        name,
        setting:      mode === 'existing' ? '' : city,
        year:         mode === 'existing' ? '' : year,
        ...(mode === 'existing' ? { setting_id: +$('#chron-setting-existing').value } : {}),
        ...(mode === 'new' && city ? { new_setting: { name: city, year } } : {}),
        ...(!isEdit && $('#chron-world')?.value ? { world_id: +$('#chron-world').value } : {}),
        ...(cabalName ? { cabal: { name: cabalName } } : {}),
        themes:       $('#chron-themes')?.value || '',
        notes:        $('#chron-notes')?.value || '',
        next_session: $('#chron-next-session')?.value || '',
        allow_bg_xp:  $('#chron-allow-bg-xp')?.checked ? 1 : 0,
        rules:        collectRules(),
      };
      try {
        const r = await fetch(isEdit ? `/api/chronicles/${c.id}` : '/api/chronicles', {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await r.json();
        if (!r.ok) { toast(data.error || 'Failed to save.', 'error'); return; }
        toast(isEdit ? 'Chronicle updated.' : 'Chronicle created!');
        if (Array.isArray(data.violations) && data.violations.length) {
          toast(`${data.violations.length} member${data.violations.length === 1 ? '' : 's'} no longer satisfy the rules — see Rule Check.`, 'error');
        }
        if (isEdit) { this.showDetail(c.id); }
        else if (mode === 'new' && data.setting_id && $('#chron-setting-wizard')?.checked) { SettingWizard.open(data.setting_id, { from: { id: data.id, name: data.name } }); }
        else { await App.showDashboard(); }
      } catch { toast('Failed to save chronicle.', 'error'); }
    });

    if (isEdit) {
      // Discard — go back to detail without saving
      $('#btn-discard-chronicle')?.addEventListener('click', () => this.showDetail(c.id));

      // Archive — members stay; the join code stops working until unarchived
      $('#btn-deactivate-chronicle')?.addEventListener('click', () => this.setArchived(c, true));
    }
  },

  // ── Detail listeners ─────────────────────────────────────────────────────
  _attachDetailListeners(c, notes = []) {
    Worlds.wireChips($('#chronicle-content'));
    $('#btn-chronicle-world')?.addEventListener('click', () => Worlds.showMove('chronicle', c, () => this.showDetail(c.id)));
    RulesUI.loadPanel(c.id);
    // Update Chronicle → switch to form view (active only)
    $('#btn-edit-chronicle')?.addEventListener('click', () => {
      $('#chronicle-content').innerHTML = this._formHTML(c);
      this._attachFormListeners(c);
    });

    // Delete Chronicle (any chronicle) — requires name confirmation
    $('#btn-delete-chronicle')?.addEventListener('click', () => this.confirmDelete(c));
    $('#btn-unarchive-chronicle')?.addEventListener('click', () => this.setArchived(c, false));

    // Copy join code
    $('#btn-copy-join-code')?.addEventListener('click', () => {
      navigator.clipboard.writeText(c.join_code).then(() => toast('Join code copied!'));
    });

    // Member row hamburger menus
    const closeAllMemberMenus = () => {
      $$('.member-menu-dropdown').forEach(d => d.hidden = true);
    };
    $$('.member-menu-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const wrap = btn.closest('.member-menu-wrap');
        const dropdown = wrap?.querySelector('.member-menu-dropdown');
        if (!dropdown) return;
        const isOpen = !dropdown.hidden;
        closeAllMemberMenus();
        if (!isOpen) dropdown.hidden = false;
      });
    });
    // Close menus when clicking anywhere outside
    document.addEventListener('click', closeAllMemberMenus, { once: false, capture: false });

    // Click member row → open sheet directly
    $$('.chronicle-member-clickable').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.member-menu-wrap')) return; // let hamburger handle its own clicks
        closeAllMemberMenus();
        App.viewMemberCharacter(c.id, parseInt(row.dataset.charId));
      });
    });

    // Grant XP to members
    $('#btn-create-npc')?.addEventListener('click', () => NpcUI.openBuilder({ chronicleId: c.id, chronicleName: c.name }));
    $('#btn-grant-xp')?.addEventListener('click', () => this._showGrantXpModal(c));
    SessionUI.attachCard(c);
    Cabals.attachChronicle(c);
    SettingUI.attachSection(c);
    DiscordCard.attach(c);

    // Remove members
    $$('.chronicle-remove-member').forEach(btn => {
      btn.addEventListener('click', async () => {
        closeAllMemberMenus();
        const charId = parseInt(btn.dataset.charId);
        const memberRow = btn.closest('.chronicle-member-row');
        const name = memberRow?.querySelector('.chronicle-member-name')?.textContent || 'this character';
        if (!confirm(`Remove ${name} from the chronicle?`)) return;
        try {
          const r = await fetch(`/api/chronicles/${c.id}/members/${charId}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          memberRow?.remove();
          toast(`${name} removed from chronicle.`);
          const remaining = $$('.chronicle-member-row').length;
          const header = $('.chronicle-members-header .chronicle-info-label');
          if (header) header.textContent = `Members (${remaining})`;
          if (remaining === 0) {
            $('#chronicle-member-list').innerHTML = `<p class="chronicle-empty-state">No characters have joined yet.</p>`;
          }
        } catch { toast('Failed to remove member.', 'error'); }
      });
    });

    // New Note
    $('#btn-new-note')?.addEventListener('click', () => this._openNoteForm(c, null));

    // Edit / Delete note cards
    $$('.note-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const noteId = parseInt(btn.dataset.noteId);
        const note = this._notes.find(n => n.id === noteId);
        if (note) this._openNoteForm(c, note);
      });
    });

    $$('.note-delete-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const noteId = parseInt(btn.dataset.noteId);
        const noteTitle = this._notes.find(n => n.id === noteId)?.title || 'this note';
        if (!confirm(`Delete "${noteTitle}"? This cannot be undone.`)) return;
        try {
          const r = await fetch(`/api/chronicles/${c.id}/notes/${noteId}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          this._notes = this._notes.filter(n => n.id !== noteId);
          btn.closest('.note-card')?.remove();
          toast('Note deleted.');
          if (!this._notes.length) {
            $('#note-list').innerHTML = `<p class="chronicle-empty-state">No notes yet. Click <em>+ New Note</em> to write one.</p>`;
          }
        } catch { toast('Failed to delete note.', 'error'); }
      });
    });

    // ── Chronicle custom content listeners (ST only) ─────────────────────────
    this._attachChronCCListeners(c);
  },

  // ── Chronicle custom content listeners ────────────────────────────────────
  _attachChronCCListeners(c) {
    const SPHERE_NAMES_CC = ['Correspondence','Entropy','Forces','Life','Matter','Mind','Prime','Spirit','Time'];

    // Helper: build edit form HTML for each type
    const _mfFormHTML = (item = null, kind = 'merit') => {
      const k = item ? item.kind : kind;
      const CATS = ['Physical','Mental','Social','Supernatural'];
      return `
        <div class="chron-cc-form-inner">
          <div class="chron-cc-form-row">
            <input class="form-input chron-cc-f-name" placeholder="Name *" value="${item ? escHtml(item.name) : ''}" maxlength="60" />
            <select class="form-input chron-cc-f-cat">
              ${CATS.map(cat => `<option value="${cat}"${(item?.category||'Social')===cat?' selected':''}>${cat}</option>`).join('')}
            </select>
            <input class="form-input chron-cc-f-cost" placeholder="Cost (e.g. 1, 2, 1-3)" value="${item ? escHtml(item.cost) : '1'}" maxlength="30" style="width:110px" />
            <input type="hidden" class="chron-cc-f-kind" value="${k}" />
          </div>
          <div class="chron-cc-form-row">
            <textarea class="form-input chron-cc-f-desc" placeholder="Description (optional)" rows="3" maxlength="500">${item ? escHtml(item.description) : ''}</textarea>
          </div>
          <div class="chron-cc-form-actions">
            <button class="btn-primary btn-sm chron-cc-f-save">Save</button>
            <button class="btn-ghost btn-sm chron-cc-f-cancel">Cancel</button>
          </div>
        </div>`;
    };

    const _roteFormHTML = (item = null) => {
      const sp = item ? (() => { try { return JSON.parse(item.spheres||'{}'); } catch { return {}; } })() : {};
      const dotRows = SPHERE_NAMES_CC.map(s => {
        const v = sp[s] || 0;
        const dots = [1,2,3,4,5].map(i => `<span class="g-dot${i<=v?' filled':''}" data-sphere="${s}" data-val="${i}"></span>`).join('');
        return `<div class="gcr-sphere-row"><span class="gcr-sphere-name">${s}</span><div class="g-sphere-dots gcr-dots" data-sphere="${s}" data-val="${v}">${dots}</div></div>`;
      }).join('');
      return `
        <div class="chron-cc-form-inner">
          <div class="chron-cc-form-row">
            <input class="form-input chron-cc-f-name" placeholder="Name *" value="${item ? escHtml(item.name) : ''}" maxlength="60" />
            <input class="form-input chron-cc-f-source" placeholder="Source (optional)" value="${item ? escHtml(item.source||'') : ''}" maxlength="100" style="width:160px" />
          </div>
          <div class="gcr-sphere-grid">${dotRows}</div>
          <div class="chron-cc-form-row">
            <textarea class="form-input chron-cc-f-desc" placeholder="Description (optional)" rows="3" maxlength="1000">${item ? escHtml(item.description) : ''}</textarea>
          </div>
          <div class="chron-cc-form-actions">
            <button class="btn-primary btn-sm chron-cc-f-save">Save</button>
            <button class="btn-ghost btn-sm chron-cc-f-cancel">Cancel</button>
          </div>
        </div>`;
    };

    const _bgFormHTML = (item = null) => `
      <div class="chron-cc-form-inner">
        <div class="chron-cc-form-row">
          <input class="form-input chron-cc-f-name" placeholder="Name *" value="${item ? escHtml(item.name) : ''}" maxlength="60" />
          <input type="number" class="form-input chron-cc-f-maxdots" placeholder="Max dots" value="${item ? item.max_dots : 5}" min="1" max="10" style="width:100px" />
        </div>
        <div class="chron-cc-form-row">
          <textarea class="form-input chron-cc-f-desc" placeholder="Description (optional)" rows="3" maxlength="1000">${item ? escHtml(item.description) : ''}</textarea>
        </div>
        <div class="chron-cc-form-actions">
          <button class="btn-primary btn-sm chron-cc-f-save">Save</button>
          <button class="btn-ghost btn-sm chron-cc-f-cancel">Cancel</button>
        </div>
      </div>`;

    const _wonderFormHTML = (item = null) => `
      <div class="chron-cc-form-inner">
        <div class="chron-cc-form-row">
          <input class="form-input chron-cc-f-name" placeholder="Name *" value="${item ? escHtml(item.name) : ''}" maxlength="60" />
          <input type="number" class="form-input chron-cc-f-level" placeholder="Level" value="${item ? item.level : 1}" min="1" max="10" style="width:90px" />
        </div>
        <div class="chron-cc-form-row">
          <textarea class="form-input chron-cc-f-desc" placeholder="Description (optional)" rows="3" maxlength="1000">${item ? escHtml(item.description) : ''}</textarea>
        </div>
        <div class="chron-cc-form-actions">
          <button class="btn-primary btn-sm chron-cc-f-save">Save</button>
          <button class="btn-ghost btn-sm chron-cc-f-cancel">Cancel</button>
        </div>
      </div>`;

    // Helper: collect sphere values from a rote form
    const _collectSpheres = form => {
      const sp = {};
      form.querySelectorAll('.gcr-dots').forEach(row => {
        const v = parseInt(row.dataset.val) || 0;
        if (v > 0) sp[row.dataset.sphere] = v;
      });
      return sp;
    };

    // Helper: attach dot-click listeners inside a rote form
    const _attachRoteDots = form => {
      form.querySelectorAll('.g-dot').forEach(dot => {
        dot.addEventListener('click', () => {
          const row = dot.closest('.gcr-dots');
          if (!row) return;
          const val = parseInt(dot.dataset.val);
          const cur = parseInt(row.dataset.val) || 0;
          const newVal = cur === val ? 0 : val;
          row.dataset.val = newVal;
          row.querySelectorAll('.g-dot').forEach((d, i) => d.classList.toggle('filled', i+1 <= newVal));
        });
      });
    };

    // Helper: reload the detail view to pick up saved changes
    const _reload = () => this.showDetail(c.id);

    // Helper: show a form inside a group's form container
    const _showForm = (listId, html, setupFn) => {
      const formEl = $(`#${listId}-form`);
      if (!formEl) return;
      formEl.innerHTML = html;
      formEl.style.display = '';
      setupFn?.(formEl);
      formEl.querySelector('.chron-cc-f-name')?.focus();
      formEl.querySelector('.chron-cc-f-cancel').addEventListener('click', () => {
        formEl.style.display = 'none'; formEl.innerHTML = '';
      });
    };

    // ── Add buttons ──────────────────────────────────────────────────────────
    $$('.chron-cc-add-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const kind = btn.dataset.kind || 'merit';
        if (type === 'mf') {
          _showForm('chron-cc-mf', _mfFormHTML(null, kind), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/merits-flaws`, {
                  method: 'POST', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({
                    kind: formEl.querySelector('.chron-cc-f-kind').value,
                    name, cost: formEl.querySelector('.chron-cc-f-cost').value.trim() || '1',
                    category: formEl.querySelector('.chron-cc-f-cat').value,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim(),
                  }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'rote') {
          _showForm('chron-cc-rotes', _roteFormHTML(), formEl => {
            _attachRoteDots(formEl);
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/rotes`, {
                  method: 'POST', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, spheres: _collectSpheres(formEl),
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim(),
                    source: formEl.querySelector('.chron-cc-f-source').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'bg') {
          _showForm('chron-cc-bgs', _bgFormHTML(), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/backgrounds`, {
                  method: 'POST', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, max_dots: parseInt(formEl.querySelector('.chron-cc-f-maxdots').value)||5,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'wonder') {
          _showForm('chron-cc-wonders', _wonderFormHTML(), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/wonders`, {
                  method: 'POST', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, level: parseInt(formEl.querySelector('.chron-cc-f-level').value)||1,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        }
      });
    });

    // ── Edit buttons ─────────────────────────────────────────────────────────
    $$('.chron-cc-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const id   = parseInt(btn.dataset.id);
        const cc   = (this._currentData?.customContent) || {};

        if (type === 'mf') {
          const item = (cc.merits_flaws||[]).find(x => x.id === id); if (!item) return;
          const listId = 'chron-cc-mf';
          _showForm(listId, _mfFormHTML(item), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/merits-flaws/${id}`, {
                  method: 'PUT', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ kind: item.kind, name, cost: formEl.querySelector('.chron-cc-f-cost').value.trim()||'1',
                    category: formEl.querySelector('.chron-cc-f-cat').value,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'rote') {
          const item = (cc.rotes||[]).find(x => x.id === id); if (!item) return;
          _showForm('chron-cc-rotes', _roteFormHTML(item), formEl => {
            _attachRoteDots(formEl);
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/rotes/${id}`, {
                  method: 'PUT', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, spheres: _collectSpheres(formEl),
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim(),
                    source: formEl.querySelector('.chron-cc-f-source').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'bg') {
          const item = (cc.backgrounds||[]).find(x => x.id === id); if (!item) return;
          _showForm('chron-cc-bgs', _bgFormHTML(item), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/backgrounds/${id}`, {
                  method: 'PUT', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, max_dots: parseInt(formEl.querySelector('.chron-cc-f-maxdots').value)||5,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        } else if (type === 'wonder') {
          const item = (cc.wonders||[]).find(x => x.id === id); if (!item) return;
          _showForm('chron-cc-wonders', _wonderFormHTML(item), formEl => {
            formEl.querySelector('.chron-cc-f-save').addEventListener('click', async () => {
              const name = formEl.querySelector('.chron-cc-f-name').value.trim();
              if (!name) { toast('Name is required.', 'error'); return; }
              try {
                const r = await fetch(`/api/chronicles/${c.id}/custom/wonders/${id}`, {
                  method: 'PUT', headers: {'Content-Type':'application/json'},
                  body: JSON.stringify({ name, level: parseInt(formEl.querySelector('.chron-cc-f-level').value)||1,
                    description: formEl.querySelector('.chron-cc-f-desc').value.trim() }),
                });
                if (!r.ok) throw new Error((await r.json()).error || 'Failed');
                _invalidateChronicleCustom(); _reload();
              } catch (e) { toast(e.message || 'Failed to save.', 'error'); }
            });
          });
        }
      });
    });

    // ── Delete buttons ───────────────────────────────────────────────────────
    $$('.chron-cc-del-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const type = btn.dataset.type;
        const id   = parseInt(btn.dataset.id);
        const item = btn.closest('.chron-cc-item');
        const name = item?.querySelector('.chron-cc-item-name')?.textContent || 'this item';
        if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
        const urlMap = { mf: 'merits-flaws', rote: 'rotes', bg: 'backgrounds', wonder: 'wonders' };
        try {
          const r = await fetch(`/api/chronicles/${c.id}/custom/${urlMap[type]}/${id}`, { method: 'DELETE' });
          if (!r.ok) throw new Error();
          _invalidateChronicleCustom();
          item?.remove();
          toast(`"${name}" deleted.`);
        } catch { toast('Failed to delete.', 'error'); }
      });
    });
  },

  // ── Grant XP modal ───────────────────────────────────────────────────────
  _showGrantXpModal(c) {
    const memberRows = c.members.map(m => `
      <label class="grant-xp-member-row">
        <input type="checkbox" class="grant-xp-cb" value="${m.id}" checked>
        <span>${escHtml(m.name)}</span>
        ${m.owner_username ? `<span class="grant-xp-player">${escHtml(m.owner_username)}</span>` : ''}
      </label>`).join('');

    $('#modal-title').textContent = 'Grant XP';
    $('#modal-body').innerHTML = `
      <div class="form-group" style="margin-bottom:0.75rem">
        <label class="form-label">XP Amount</label>
        <input type="number" id="grant-xp-amount" class="form-input" min="1" max="999" value="5" style="width:140px" />
      </div>
      <div class="form-group" style="margin-bottom:0.75rem">
        <label class="form-label">Note <span class="form-hint">(optional)</span></label>
        <input type="text" id="grant-xp-note" class="form-input" placeholder="Session 3, end-of-arc bonus…" />
      </div>
      <div class="form-group">
        <label class="form-label">Grant to</label>
        <label class="grant-xp-all-label">
          <input type="checkbox" id="grant-xp-all" checked> All members
        </label>
        <div id="grant-xp-member-list" class="grant-xp-member-list" style="display:none">${memberRows}</div>
      </div>`;

    $('#grant-xp-all')?.addEventListener('change', e => {
      $('#grant-xp-member-list').style.display = e.target.checked ? 'none' : 'block';
    });

    const confirmBtn = $('#modal-confirm');
    confirmBtn.textContent = 'Grant XP';
    confirmBtn.className = 'btn-primary';
    confirmBtn.disabled = false;
    confirmBtn.onclick = async () => {
      const amount = parseInt($('#grant-xp-amount')?.value || 0);
      const note   = ($('#grant-xp-note')?.value || '').trim();
      if (!amount || amount < 1) { toast('Enter a valid XP amount.', 'error'); return; }
      const grantAll = $('#grant-xp-all')?.checked;
      const character_ids = grantAll
        ? c.members.map(m => m.id)
        : [...document.querySelectorAll('.grant-xp-cb:checked')].map(cb => parseInt(cb.value));
      if (!character_ids.length) { toast('Select at least one character.', 'error'); return; }
      App.closeModal();
      try {
        const r = await fetch(`/api/chronicles/${c.id}/grant-xp`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount, note, character_ids }),
        });
        if (!r.ok) throw new Error((await r.json()).error || 'Failed');
        const data = await r.json();
        toast(`+${amount} XP granted to ${data.granted_to} character${data.granted_to === 1 ? '' : 's'}.`);
        // Refresh the detail view so pending badges update
        this.showDetail(c.id);
      } catch (e) { toast(e.message || 'Failed to grant XP.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
    setTimeout(() => $('#grant-xp-amount')?.select(), 50);
  },

  // ── Join code lookup (used in character creator/editor) ──────────────────
  async lookupJoinCode(code) {
    if (!code || code.length < 5) return null;
    try {
      const r = await fetch(`/api/chronicles/join/${encodeURIComponent(code.toUpperCase())}`);
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  },
};

/* ═══════════════════════════════════════════════════════════════
   SHEET — Character sheet rendering
   ═══════════════════════════════════════════════════════════════ */
const Sheet = {
  char: null,
  sharedToken: null,

  // ── Toolbar ──────────────────────────────────────────────────────────────────
  // mode: 'owner' | 'shared'
  // opts (shared): { token, likeCount, userLiked }
  renderToolbar(mode, opts = {}) {
    const left  = $('#sheet-toolbar-left');
    const right = $('#sheet-toolbar-right');
    if (!left || !right) return;
    this._toolbarMode = mode;
    // Phones: the toolbar sticks just under the (sticky) site header.
    const setBarTop = () => {
      const hdr = document.getElementById('app-header');
      const h = hdr && getComputedStyle(hdr).position === 'sticky' ? hdr.offsetHeight : 0;
      document.documentElement.style.setProperty('--sheet-bar-top', h + 'px');
    };
    setBarTop();
    if (!this._barTopBound) { this._barTopBound = true; window.addEventListener('resize', debounce(setBarTop, 150)); }

    // Overflow (⋯) menu: the less frequent actions, with Delete set apart at the bottom.
    const menuItem = (act, label, extra = '') =>
      `<button type="button" role="menuitem" class="sheet-menu-item${extra}" data-sheet-act="${act}" tabindex="-1">${label}</button>`;
    const overflow = (items, danger = '') => `
      <div class="sheet-more">
        <button type="button" class="btn-ghost sheet-more-btn" id="sheet-more-btn"
          aria-haspopup="menu" aria-expanded="false" aria-controls="sheet-more-menu"
          aria-label="More actions" title="More actions"><span class="sym" aria-hidden="true">⋯</span><span class="sheet-more-text">More</span></button>
        <div class="sheet-more-menu" id="sheet-more-menu" role="menu" aria-label="More actions" hidden>
          ${items}
          ${danger ? `<div class="sheet-menu-sep" role="separator"></div>${danger}` : ''}
        </div>
      </div>`;
    const back = (onclick, label, short = 'Back') =>
      `<button class="btn-ghost sheet-back-btn" onclick="${onclick}" aria-label="${label}"><span aria-hidden="true">←</span> <span class="sheet-back-text">${label}</span><span class="sheet-back-short" aria-hidden="true">${short}</span></button>`;

    if (mode === 'owner') {
      const npc = !!Sheet.char?.is_npc;
      left.innerHTML = !npc ? back('App.showRoster()', 'Back to Roster')
        : Sheet.char.chronicle_id ? back(`Chronicle.showDetail(${Number(Sheet.char.chronicle_id)})`, 'Back to Chronicle')
        : back('NpcUI.showLibrary()', 'Back to NPCs');
      const isGuest = App.currentUser?.role === 'guest';
      const hasPendingEdit = !!Sheet.char?.pending_edit;
      const xp = this._xpRemaining(Sheet.char);
      right.innerHTML = `
        <button class="btn-primary sheet-adv-btn" id="sheet-adv-btn" onclick="Advancement.show(Sheet.char)"
          aria-label="Advancement, ${xp} XP remaining"><span class="sheet-adv-label">Advancement</span> <span class="sheet-adv-xp" aria-hidden="true">XP <span id="sheet-adv-xp-val">${xp}</span></span></button>
        <button class="btn-secondary sheet-edit-btn" onclick="Sheet.editCharacter()"
          ${hasPendingEdit ? 'disabled title="A character edit is pending Storyteller approval"' : ''}>Edit</button>
        ${isGuest ? '' : `<button class="btn-secondary sheet-share-btn" onclick="Sheet.shareSheet()">Share</button>`}
        ${overflow(
          (isGuest ? '' : menuItem('share', 'Share', ' sheet-menu-narrow-only'))
            + menuItem('pdf', 'Download PDF sheet') + menuItem('obsidian', 'Export to Obsidian') + menuItem('print', 'Print')
            + (npc && !isGuest ? menuItem('npc-copy', 'Copy to a chronicle…') + (Sheet.char.npc_template ? '' : menuItem('npc-template', 'Save as a template')) : '')
            + (isGuest || !Sheet.char?.id ? '' : menuItem('give', 'Give to another player…')),
          menuItem('delete', 'Delete character', ' sheet-menu-danger'))}
      `;
    } else if (mode === 'storyteller') {
      left.innerHTML = back(`Chronicle.showDetail(${Number(opts.chronicleId) || 0})`, 'Back to Chronicle');
      // Storytellers may change a sheet in their chronicle, and spend for its NPCs
      right.innerHTML = (Sheet.char?.is_npc ? `<button class="btn-primary sheet-adv-btn" id="sheet-adv-btn" onclick="Advancement.show(Sheet.char)">Advancement</button>` : '')
        + (Sheet.char?.edit_direct && !Sheet.char.is_draft ? `<button class="btn-secondary sheet-edit-btn" id="sheet-st-edit" onclick="Sheet.stEdit(${Number(opts.chronicleId) || 0})">Edit</button>` : '')
        + overflow(menuItem('pdf', 'Download PDF sheet') + menuItem('obsidian', 'Export to Obsidian') + menuItem('print', 'Print'));
    } else if (mode === 'shared') {
      const { likeCount = 0, userLiked = false } = opts;
      left.innerHTML = App.currentUser
        ? back('App.showRoster()', 'My Characters')
        : back(`window.location.href='/'`, 'Sign In', 'Sign in');

      const countLabel = likeCount === 1 ? '1 like' : `${likeCount} likes`;
      const likeBtn = App.currentUser
        ? `<button class="like-btn${userLiked ? ' liked' : ''}" id="btn-like" onclick="Sheet.toggleLike()">
             ${userLiked ? '❤' : '♡'} ${userLiked ? 'Liked' : 'Like'}
           </button>`
        : `<span class="like-hint">Sign in to like</span>`;

      right.innerHTML = `
        <span class="like-count" id="sheet-like-count">${countLabel}</span>
        ${likeBtn}
        <button class="btn-ghost sheet-print-btn" onclick="window.print()">Print</button>
      `;
    }
    this._attachToolbarMenu();
  },

  _xpRemaining(char) {
    if (!char) return 0;
    const log = Array.isArray(char.xp_log) ? char.xp_log : [];
    const spent = log.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0);
    return (char.xp_earned || 0) - spent;
  },

  // The ⋯ menu: a menu button (Enter/Space/ArrowDown opens, Escape closes and
  // returns focus, arrows move between items, Tab or a click outside closes).
  _attachToolbarMenu() {
    const btn  = $('#sheet-more-btn');
    const menu = $('#sheet-more-menu');
    if (!btn || !menu) return;
    const items = () => [...menu.querySelectorAll('[role="menuitem"]')].filter(i => i.offsetParent !== null);
    const close = (refocus) => {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', onOutside, true);
      if (refocus) btn.focus();
    };
    const open = (focusIdx = 0) => {
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', onOutside, true);
      const list = items();
      list[(focusIdx + list.length) % list.length]?.focus();
    };
    const onOutside = (e) => { if (!e.target.closest('.sheet-more')) close(false); };
    btn.addEventListener('click', () => (menu.hidden ? open(0) : close(true)));
    btn.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); open(0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); open(-1); }
    });
    menu.addEventListener('keydown', e => {
      const list = items(); const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp')   { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
      else if (e.key === 'End')  { e.preventDefault(); list[list.length - 1].focus(); }
      else if (e.key === 'Tab') close(false);
    });
    menu.addEventListener('click', e => {
      const it = e.target.closest('[data-sheet-act]');
      if (!it) return;
      close(true);
      const act = it.dataset.sheetAct;
      if (act === 'pdf') this.exportPDF();
      else if (act === 'obsidian') Obsidian.exportChar(this.char);
      else if (act === 'print') window.print();
      else if (act === 'share') this.shareSheet();
      else if (act === 'delete') this.deleteCharacter();
      else if (act === 'npc-copy') NpcUI.copyToChronicle(this.char.id, this.char.name);
      else if (act === 'npc-template') NpcUI.saveAsTemplate(this.char.id);
      else if (act === 'give') Transfers.giveCharacter(this.char);
    });
  },

  // ── Share sheet — generate link and show copy modal ──────────────────────────
  async shareSheet() {
    if (!this.char) return;
    try {
      const r = await fetch(`/api/share/${this.char.id}`, { method: 'POST' });
      if (!r.ok) throw new Error('Failed');
      const { token } = await r.json();
      const url = `${window.location.origin}/s/${token}`;

      $('#modal-title').textContent = 'Share Character Sheet';
      $('#modal-body').innerHTML = `
        <p style="color:var(--text-dim);font-size:0.9rem;margin-bottom:1rem">
          Anyone with this link can view this sheet — no account required.
        </p>
        <div class="share-url-row">
          <input type="text" class="share-url-input" id="share-url-input"
            value="${url}" readonly onclick="this.select()" />
          <button class="btn-secondary" onclick="Sheet._copyShareUrl()">Copy</button>
        </div>
        <div id="share-copy-feedback" style="color:var(--gold-mid);font-size:0.82rem;margin-top:0.5rem;min-height:1.2em"></div>
      `;
      const confirmBtn = $('#modal-confirm');
      if (confirmBtn) confirmBtn.style.display = 'none';
      const cancelBtn = document.querySelector('.modal-footer .btn-ghost');
      if (cancelBtn) cancelBtn.textContent = 'Close';
      $('#modal-overlay').style.display = 'flex';
    } catch {
      toast('Failed to generate share link', 'error');
    }
  },

  _copyShareUrl() {
    const input = $('#share-url-input');
    if (!input) return;
    input.select();
    const fb = $('#share-copy-feedback');
    if (navigator.clipboard) {
      navigator.clipboard.writeText(input.value).then(() => {
        if (fb) fb.textContent = '✓ Copied to clipboard!';
      }).catch(() => {
        try { document.execCommand('copy'); if (fb) fb.textContent = '✓ Copied!'; } catch {}
      });
    } else {
      try { document.execCommand('copy'); if (fb) fb.textContent = '✓ Copied!'; } catch {}
    }
  },

  // ── Like toggle ──────────────────────────────────────────────────────────────
  async toggleLike() {
    if (!this.sharedToken) return;
    const btn = $('#btn-like');
    if (btn) btn.disabled = true;
    try {
      const r = await fetch(`/api/share/${this.sharedToken}/like`, { method: 'POST' });
      if (!r.ok) throw new Error('Failed');
      const { likeCount, userLiked } = await r.json();

      const countEl = $('#sheet-like-count');
      if (countEl) countEl.textContent = likeCount === 1 ? '1 like' : `${likeCount} likes`;

      if (btn) {
        btn.className = `like-btn${userLiked ? ' liked' : ''}`;
        btn.innerHTML = `${userLiked ? '❤' : '♡'} ${userLiked ? 'Liked' : 'Like'}`;
        btn.disabled = false;
      }
    } catch {
      toast('Failed to update like', 'error');
      if (btn) btn.disabled = false;
    }
  },

  // One resonance row on the sheet. Shared/ST views are static text; the owner can
  // rename the trait, pick its flavor, click dots, and remove it.
  _sheetResItemHTML(res, idx, dotSpans, ro) {
    if (ro) {
      return `<div class="sheet-resonance-item">
        <span class="sheet-resonance-name">${escHtml(res.description || '—')}</span>
        ${res.flavor ? `<span class="sheet-resonance-flavor-badge">${escHtml(res.flavor)}</span>` : ''}
        <div class="sheet-resonance-dots">${dotSpans}</div>
      </div>`;
    }
    const flavorOpts = (M20.RESONANCE_FLAVORS || []).map(f =>
      `<option value="${f.id}" ${res.flavor === f.id ? 'selected' : ''}>${f.id}</option>`).join('');
    return `<div class="sheet-resonance-item" data-res-idx="${idx}">
      <input type="text" class="sheet-res-name-input" data-res-idx="${idx}" maxlength="40"
        placeholder="Resonance…" value="${escHtml(res.description || '')}" title="Click to rename">
      <select class="sheet-res-flavor-select" data-res-idx="${idx}" title="Flavor">
        <option value="">— Flavor —</option>${flavorOpts}
      </select>
      <div class="sheet-resonance-dots">${dotSpans}</div>
      <button class="sheet-res-remove" data-res-idx="${idx}" title="Remove resonance">✕</button>
    </div>`;
  },

  render(char, stNotes = [], opts = {}) {
    this.char = char;
    const isVampire = VampireSheet.is(char);
    if (!VampireSheet.ready(char, () => { if (this.char === char) this.render(char, stNotes, opts); })) { $('#sheet-content').innerHTML = ''; return; }
    // Ensure rotes is always an array
    if (!Array.isArray(this.char.rotes)) this.char.rotes = [];
    const content = $('#sheet-content');

    const specialties = char.specialties || {};
    const instruments = (Array.isArray(char.instruments) ? char.instruments : []).join(', ') || '—';
    const ro = !!this.sharedToken || opts.mode === 'storyteller';

    // Small "✎ Edit" link in a group title that opens Free Edit scrolled to that section
    // (finalized characters only; drafts go back through the wizard).
    const editLink = (section, label = '✎ Edit') => (ro || char.is_draft) ? ''
      : ` <button type="button" class="sheet-edit-link" data-fe-section="${section}" title="Edit in Free Edit">${label}</button>`;

    // Resonance display (read-only for shared, editable for owner)
    // No phantom row when there is none: the owner gets "＋ Add", others a dash.
    // A stored blank row (the creator's default) counts as none.
    if (Array.isArray(char.resonance)) {
      char.resonance = char.resonance.filter(r => r && (String(r.description || '').trim() || r.flavor || (r.rating || 1) > 1));
    }
    const resonances = Array.isArray(char.resonance) ? char.resonance : [];
    const resonanceSheetHTML = (ro && !resonances.length) ? '<span class="sheet-focus-value">—</span>' : resonances.map((res, idx) => {
      const r = res.rating || 1;
      const dotSpans = Array.from({length: 5}, (_, i) =>
        `<span class="dot ${i < r ? 'filled' : ''} ${ro ? 'readonly' : 'sheet-res-dot'}" `
        + (ro ? '' : `data-res-idx="${idx}" data-val="${i+1}" `)
        + '></span>'
      ).join('');
      return this._sheetResItemHTML(res, idx, dotSpans, ro);
    }).join('');

    // All abilities — primary + any added secondary/custom abilities
    const _renderAbilGroup = (key, primary, secondary) => {
      const dict     = char[key] || {};
      const knownIds = new Set([...primary, ...secondary].map(a => a.id));
      return [
        ...primary.map(a => this.traitRow(a, dict[a.id], specialties)),
        ...secondary.filter(a => dict[a.id] !== undefined).map(a => this.traitRow(a, dict[a.id], specialties, true)),
        ...Object.entries(dict)
          .filter(([id]) => !knownIds.has(id) && dict[id] !== undefined)
          .map(([id, val]) => {
            const name = (char.custom_ability_names || {})[id] || id;
            return this.traitRow({ id, name }, val, specialties, true);
          }),
      ].join('');
    };
    const allTalents = _renderAbilGroup('talents',    M20.TALENTS,    M20.SECONDARY_TALENTS);
    const allSkills  = _renderAbilGroup('skills',     M20.SKILLS,     M20.SECONDARY_SKILLS);
    const allKnow    = _renderAbilGroup('knowledges', M20.KNOWLEDGES, M20.SECONDARY_KNOWLEDGES);

    // Backgrounds
    const bgs = Object.entries(char.backgrounds || {})
      .filter(([k, v]) => v > 0 && k !== 'wonder')
      .map(([k, v]) => {
        const bg = WorldRules.apply(M20.BACKGROUNDS, 'background', char._worldRules, char.backgrounds).find(b => b.id === k);
        return bg ? `<div class="sheet-trait-row"><span class="sheet-trait-name">${escHtml(bgDisplayName(bg, char.affiliation))}</span>${dots(v, Math.max(5, bg.max || 5), 'readonly')}</div>` : '';
      }).join('');
    // Wonder instances (each as its own row)
    const _wCat = getMergedWonders();
    const wonderRows = (char.wonders || []).filter(w => !!w.name).map(w => {
      const label = `Wonder: ${w.name}`;
      const entry = _wCat.find(wd => wd.name === w.name);
      const cost  = wonderStatText(w.background_cost ?? (entry ? entry.background_cost : null));
      const badge = cost ? `<span style="font-size:0.75rem;color:var(--text-faint);margin-left:auto;padding-right:0.25rem">${cost} pts</span>` : '';
      return `<div class="sheet-trait-row"><span class="sheet-trait-name">${escHtml(label)}</span>${badge}</div>`;
    }).join('');
    const bgsAll = (bgs + wonderRows) || '<p style="color:var(--text-faint);font-size:0.82rem">No backgrounds selected</p>';

    // Merits
    const meritLabels = char.merit_labels || {};
    const meritsHTML = Object.entries(char.merits || {}).map(([k, v]) => {
      if (k === 'language') {
        // Expand each language instance into its own named row
        const instances = Array.isArray(v) ? v : [v];
        return instances.map((cost, idx) => {
          const lang = meritLabels['language:' + idx];
          const label = lang ? `Language (${lang})` : `Language`;
          return `<div class="sheet-trait-row"><span class="sheet-trait-name">${label}</span>${dots(cost, 5, 'readonly')}</div>`;
        }).join('');
      }
      const name = escHtml(WorldRules.name(char, 'merit', k));
      return `<div class="sheet-trait-row"><span class="sheet-trait-name">${name}</span>${dots(v, 5, 'readonly')}</div>`;
    }).join('');

    // Flaws
    const flawsHTML = Object.entries(char.flaws || {}).map(([k, v]) => {
      const name = escHtml(WorldRules.name(char, 'flaw', k));
      return `<div class="sheet-trait-row"><span class="sheet-trait-name">${name}</span>${dots(v, 5, 'readonly')}</div>`;
    }).join('');

    // All spheres (show all 9, mark affinity) — normalize to lowercase ID for old chars
    const _affinityId = (char.affinity_sphere || '').toLowerCase();
    const allSpheres = M20.SPHERES.map(s => {
      const val  = (char.spheres || {})[s.id] || 0;
      const spec = specialties[s.id];
      const isAff = isAffinitySphere(char, s.id);
      return `<div class="sheet-trait-row${isAff ? ' affinity-row' : ''}">
        <span class="sheet-trait-name${isAff ? ' affinity' : ''}">${sphereDisplayName(s, char)}${isAff ? ' ✦' : ''}${spec ? `<em class="sheet-specialty">(${spec})</em>` : ''}${
          // Which Qlipha the Art answers to — flavour only (BotF p. 104).
          char.affiliation === 'Nephandi' && typeof FALLEN !== 'undefined' && FALLEN.qliphaForSphere(s.id)
            ? `<em class="sheet-qlipha" title="${escHtml(FALLEN.qliphaForSphere(s.id).text)}">${escHtml(FALLEN.qliphaForSphere(s.id).qlipha)}</em>` : ''
        }</span>
        ${dots(val, 5, 'readonly sphere-dots')}
      </div>`;
    }).join('');

    const affiliationGroup = char.affiliation === 'Traditions' ? 'The Traditions'
      : char.affiliation === 'Technocracy' ? 'Technocratic Union'
      : char.affiliation === 'Disparates'  ? 'Disparate Crafts'
      : char.affiliation === 'Nephandi'    ? 'The Fallen'
      : '';
    // The Fallen: the sect sits in `tradition`, so the extra identity rows are
    // how they Fell and — for a Barabbus — what they Fell from.
    const isFallenSheet = char.affiliation === 'Nephandi';
    const fallenOrigin = isFallenSheet && typeof FALLEN !== 'undefined'
      ? FALLEN.originById(char.nephandi_origin) : null;
    const fallenEssence = isFallenSheet && typeof FALLEN !== 'undefined'
      ? FALLEN.essenceForM20(char.essence) : null;

    // XP tracker (owner view only)
    const xpLog       = Array.isArray(char.xp_log) ? char.xp_log : [];
    const xpEarned    = char.xp_earned || 0;
    const xpSpentAmt  = xpLog.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0);
    const xpRemaining = xpEarned - xpSpentAmt;

    // Owner: compact XP tracker bar
    const xpTrackerHTML = (!ro && opts.mode !== 'storyteller') ? `
      <div class="sheet-xp-tracker">
        <span class="sheet-xp-pill">
          <span class="sheet-xp-label">XP</span>
          <span class="sheet-xp-val${xpRemaining < 0 ? ' xp-negative' : ''}">${xpRemaining}</span>
          <span class="sheet-xp-sub">remaining</span>
        </span>
        <span class="sheet-xp-sub">${xpEarned} earned · ${xpSpentAmt} spent</span>
      </div>` : '';

    // Storyteller: XP activity panel + pending edits panel
    this._stChronicleId = opts.mode === 'storyteller' ? (opts.chronicleId || null) : null;
    this._pendingEdits  = opts.pendingEdits || [];
    const stXpHTML = opts.mode === 'storyteller' ? this._stXpPanelHTML(char) : '';
    const stPendingEditsHTML = (opts.mode === 'storyteller' && this._pendingEdits.length)
      ? this._stPendingEditsHTML(this._pendingEdits, opts.chronicleId)
      : '';

    // Owner: pending edit notice (chronicle characters with pending submission)
    const pendingEditNotice = (!ro && char.pending_edit)
      ? `<div class="sheet-pending-edit-notice">
           ⏳ Character edits are pending Storyteller approval — further edits are locked until reviewed.
         </div>`
      : '';

    // A Free Build character carries no creation budget anybody could check it
    // against, so the sheet says so outright and gives the price instead. The
    // figure is derived from the sheet every time it is drawn, so it cannot go
    // stale the way a stored total would.
    const freeBuildHTML = (char.build_mode === 'free' && !isVampire && typeof BuildXP !== 'undefined') ? (() => {
      const r = BuildXP.compute(char, { freebies: char.build_freebies !== 0 });
      const bits = r.lines.map(l => `${escHtml(l.label)} ${l.xp}`).join(' · ');
      return `<div class="sheet-freebuild">
        <span><strong>Free Build</strong> — built without creation budgets or caps</span>
        <span><strong>${r.total} XP</strong> at advancement rates${r.mode === 'freebies' ? `, after ${r.freebies.saved} XP of freebies` : ', no freebies'}</span>
        ${bits ? `<span class="sheet-field-sub">${bits}</span>` : ''}
      </div>`;
    })() : '';

    content.innerHTML = `
    <div class="char-sheet${isFallenSheet ? ' nephandi-skin' : ''}${isVampire ? ' vampire-skin' : ''}"${isVampire ? ` data-clan="${escHtml(char.vampire.clan || '')}" style="--clan-accent:${VampireUI.accent(char.vampire.clan)}"` : ''}>
      ${pendingEditNotice}
      ${ro ? '' : '<div id="session-join-banner"></div>'}
      ${ro || char.is_npc ? '' : '<div id="setting-player-banner"></div>'}
      ${xpTrackerHTML}
      ${freeBuildHTML}
      ${stPendingEditsHTML}
      ${stXpHTML}
      <div class="sheet-header">
        <div class="sheet-char-name">${escHtml(char.name)}</div>
        <div class="sheet-field">
          <span class="sheet-field-label">Player</span>
          <span class="sheet-field-value">${escHtml(char.player || '—')}</span>
        </div>
        <div class="sheet-field">
          <span class="sheet-field-label">Chronicle</span>
          <span class="sheet-field-value">${escHtml(char.linked_chronicle_name || char.chronicle || '—')}</span>
        </div>
        <div class="sheet-field">
          <span class="sheet-field-label">Concept</span>
          <span class="sheet-field-value">${escHtml(char.concept || '—')}</span>
        </div>
        ${char.character_type === 'mortal' ? `
        <div class="sheet-field">
          <span class="sheet-field-label">Type</span>
          <span class="sheet-field-value">Mortal Hunter</span>
        </div>
        ` : char.character_type === 'sorcerer' ? SorcererUI.sheetHeaderHTML(char) : isVampire ? VampireSheet.sheetHeaderHTML(char) : `
        <div class="sheet-field">
          <span class="sheet-field-label">Affiliation</span>
          <span class="sheet-field-value">${escHtml(char.tradition || char.affiliation || '—')}</span>
          ${affiliationGroup ? `<span class="sheet-field-sub">${affiliationGroup}</span>` : ''}
        </div>
        ${isFallenSheet ? `
        <div class="sheet-field">
          <span class="sheet-field-label">The Fall</span>
          <span class="sheet-field-value">${escHtml(fallenOrigin?.name || '—')}</span>
          ${char.nephandi_prior_faction ? `<span class="sheet-field-sub">from ${escHtml(char.nephandi_prior_faction)}</span>` : ''}
        </div>` : ''}
        <div class="sheet-field">
          <span class="sheet-field-label">${isFallenSheet ? 'Abyssal Essence' : 'Essence'}</span>
          <span class="sheet-field-value">${escHtml(fallenEssence?.name || char.essence || '—')}</span>
          ${fallenEssence ? `<span class="sheet-field-sub">${escHtml(char.essence)}</span>` : ''}
        </div>
        ${isFallenSheet && char.pact_rating > 0 ? `
        <div class="sheet-field">
          <span class="sheet-field-label">Infernal Pact</span>
          <span class="sheet-field-value">${escHtml(String(char.pact_rating))}</span>
          <span class="sheet-field-sub">${escHtml(typeof FALLEN !== 'undefined' ? (FALLEN.pactLevel(char.pact_rating)?.name || '') : '')}</span>
        </div>` : ''}`}
${isVampire ? '' : `<div class="sheet-field">
          <span class="sheet-field-label">Nature / Demeanor</span>
          <span class="sheet-field-value">${escHtml(char.nature || '—')} / ${escHtml(char.demeanor || '—')}</span>
        </div>`}
      </div>

      <!-- Band 1: ATTRIBUTES -->
      <div class="sheet-band">
        <div class="sheet-band-title">Attributes</div>
        <div class="sheet-cols-3">
          ${isVampire ? VampireSheet.sheetAttributesHTML(char) : `
          <div class="sheet-group">
            <div class="sheet-group-title">Physical</div>
            ${this.attrRow('Strength',    char.strength,    specialties)}
            ${this.attrRow('Dexterity',   char.dexterity,   specialties)}
            ${this.attrRow('Stamina',     char.stamina,     specialties)}
          </div>
          <div class="sheet-group">
            <div class="sheet-group-title">Social</div>
            ${this.attrRow('Charisma',    char.charisma,    specialties)}
            ${this.attrRow('Manipulation',char.manipulation,specialties)}
            ${this.attrRow('Appearance',  char.appearance,  specialties)}
          </div>
          <div class="sheet-group">
            <div class="sheet-group-title">Mental</div>
            ${this.attrRow('Perception',  char.perception,  specialties)}
            ${this.attrRow('Intelligence',char.intelligence,specialties)}
            ${this.attrRow('Wits',        char.wits,        specialties)}
          </div>`}
        </div>
      </div>

      <!-- Band 2: ABILITIES -->
      <div class="sheet-band">
        <div class="sheet-band-title">Abilities</div>
        <div class="sheet-cols-3">
          ${isVampire ? VampireSheet.sheetAbilitiesHTML(char) : `
          <div class="sheet-group">
            <div class="sheet-group-title">Talents</div>
            ${allTalents}
          </div>
          <div class="sheet-group">
            <div class="sheet-group-title">Skills</div>
            ${allSkills}
          </div>
          <div class="sheet-group">
            <div class="sheet-group-title">Knowledges</div>
            ${allKnow}
          </div>`}
        </div>
      </div>

      ${char.character_type === 'sorcerer' ? SorcererUI.sheetNuminaBandHTML(char, ro, editLink) : isVampire ? VampireSheet.sheetDisciplinesHTML(char, editLink) : char.character_type === 'mortal' ? `
      <!-- Band 3 (Mortal): VIRTUES & HUMANITY -->
      <div class="sheet-band">
        <div class="sheet-band-title">Virtues &amp; Humanity</div>
        <div class="sheet-cols-3">
          ${M20.VIRTUES.map(vd => {
            const val = (char.virtues || {})[vd.id] || 1;
            return `<div class="sheet-group">
              <div class="sheet-trait-row">
                <span class="sheet-trait-name" title="${escHtml(vd.description)}">${vd.name}</span>
                ${dots(val, 5, 'readonly')}
              </div>
            </div>`;
          }).join('')}
        </div>
        <div class="sheet-humanity-row">
          <span class="sheet-humanity-label">Humanity</span>
          ${dots(char.humanity || 0, 10, 'readonly')}
        </div>
      </div>
      ${(() => {
        const numina = (char.numina && typeof char.numina === 'object') ? char.numina : {};
        const taken = M20.NUMINA.filter(p => (numina[p.id] || 0) > 0);
        if (!taken.length) return '';
        // Group taken paths by class for a clean display.
        const byClass = M20.NUMINA_CLASSES.map(cls => ({
          cls,
          paths: taken.filter(p => p.class === cls),
        })).filter(g => g.paths.length);
        return `
        <div class="sheet-band">
          <div class="sheet-band-title">Numina</div>
          <div class="sheet-cols-3">
            ${byClass.map(g => `<div class="sheet-group">
              <div class="sheet-group-title">${g.cls}</div>
              ${g.paths.map(p => {
                const v = numina[p.id] || 0;
                const tip = (p.description || '').replace(/"/g, '&quot;');
                return `<div class="sheet-trait-row" title="${tip}">
                  <span class="sheet-trait-name">${p.name}</span>
                  ${dots(v, 5, 'readonly')}
                </div>`;
              }).join('')}
            </div>`).join('')}
          </div>
        </div>`;
      })()}
      ` : `
      <!-- Band 3 (Awakened): SPHERES -->
      <div class="sheet-band">
        <div class="sheet-band-title sheet-band-title--link">Spheres${App.currentUser && App.currentUser.role !== 'guest'
          ? `<button type="button" class="sheet-grimoire-link" onclick="App.showGrimoire({ forChar: Sheet.char })" title="Browse the rotes this character can cast">Open in Grimoire →</button>` : ''}</div>
        <div class="sheet-cols-3">
          <div class="sheet-group">
            ${M20.SPHERES.filter(s => ['correspondence','entropy','forces'].includes(s.id)).map(s => {
              const val = (char.spheres || {})[s.id] || 0;
              const isAff = isAffinitySphere(char, s.id);
              return `<div class="sheet-trait-row${isAff ? ' affinity-row' : ''}">
                <span class="sheet-trait-name${isAff ? ' affinity' : ''}">${isAff ? '✦ ' : ''}${sphereDisplayName(s, char)}</span>
                ${dots(val, 5, 'readonly')}
              </div>`;
            }).join('')}
          </div>
          <div class="sheet-group">
            ${M20.SPHERES.filter(s => ['life','matter','mind'].includes(s.id)).map(s => {
              const val = (char.spheres || {})[s.id] || 0;
              const isAff = isAffinitySphere(char, s.id);
              return `<div class="sheet-trait-row${isAff ? ' affinity-row' : ''}">
                <span class="sheet-trait-name${isAff ? ' affinity' : ''}">${isAff ? '✦ ' : ''}${sphereDisplayName(s, char)}</span>
                ${dots(val, 5, 'readonly')}
              </div>`;
            }).join('')}
          </div>
          <div class="sheet-group">
            ${M20.SPHERES.filter(s => ['prime','spirit','time'].includes(s.id)).map(s => {
              const val = (char.spheres || {})[s.id] || 0;
              const isAff = isAffinitySphere(char, s.id);
              return `<div class="sheet-trait-row${isAff ? ' affinity-row' : ''}">
                <span class="sheet-trait-name${isAff ? ' affinity' : ''}">${isAff ? '✦ ' : ''}${sphereDisplayName(s, char)}</span>
                ${dots(val, 5, 'readonly')}
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>`}

      ${isVampire ? VampireSheet.sheetAdvantagesHTML(char, { editLink }) : `
      <!-- Band 4: ADVANTAGES -->
      <div class="sheet-band">
        <div class="sheet-band-title">Advantages</div>
        <div class="sheet-cols-3">
          <div class="sheet-group">
            <div class="sheet-group-title">Backgrounds</div>
            ${bgsAll}
            ${meritsHTML ? `<div class="sheet-group-title" style="margin-top:0.5rem">Merits${editLink('fe-mf')}</div>${meritsHTML}` : ''}
            ${flawsHTML ? `<div class="sheet-group-title" style="margin-top:0.5rem">Flaws${editLink('fe-mf')}</div>${flawsHTML}` : ''}
            ${!meritsHTML && !flawsHTML && !ro && !char.is_draft ? `<div class="sheet-group-title" style="margin-top:0.5rem">Merits &amp; Flaws${editLink('fe-mf', '✎ Add')}</div><div class="sheet-empty-hint">None yet. Use Edit to add Merits or Flaws.</div>` : ''}
          </div>
          <div class="sheet-group core-stats-group">
            <div class="sheet-group-title">Core Statistics</div>
            ${(char.character_type === 'mortal' || char.character_type === 'sorcerer') ? '' : this.coreStatBox('Arete', char.arete || 1, 10)}
            ${this.willpowerBox(char.willpower || (char.character_type === 'mortal' ? 1 : 5), char.willpower_spent || 0)}
            ${char.character_type === 'mortal' ? '' : char.character_type === 'sorcerer' ? (SorcererUI.canStoreQuintessence(char) ? this.qpControls(char.quintessence || 0, 0, { hideParadox: true, note: `Stored by ${escHtml(SorcererUI.canStoreQuintessence(char))}` }) : '') : this.qpControls(char.quintessence || 0, char.paradox || 0)}
          </div>
          <div class="sheet-group">
            ${this.healthTrack(char)}
            ${char.character_type === 'sorcerer' ? SorcererUI.sheetFocusHTML(char, editLink) : char.character_type === 'mortal' ? '' : `
            <div class="sheet-group-title" style="margin-top:1rem">Magical Focus${editLink('fe-focus-section')}</div>
            <div class="sheet-focus-row">
              ${char.focus_mode === 'prism' ? PrismUI.sheetFocusHTML(char) : `
              <div class="sheet-focus-item">
                <span class="sheet-focus-label">Paradigm</span>
                <span class="sheet-focus-value">${char.paradigm || '—'}</span>
              </div>
              <div class="sheet-focus-item">
                <span class="sheet-focus-label">Practice</span>
                <span class="sheet-focus-value">${(char.practices && char.practices.length ? char.practices : (char.practice ? [char.practice] : [])).join(' · ') || '—'}</span>
              </div>`}
              ${char.focus_mode === 'prism' ? '' : `
              <div class="sheet-focus-item">
                <span class="sheet-focus-label">Instruments</span>
                <span class="sheet-focus-value">${instruments}</span>
              </div>`}
              <div class="sheet-focus-item sheet-focus-resonance">
                <span class="sheet-focus-label">Resonance</span>
                <div class="sheet-resonance-list" id="sheet-resonance-list">${resonanceSheetHTML}</div>
                ${!ro ? `<button type="button" class="sheet-res-add-btn${resonances.length ? '' : ' sheet-res-add-empty'}" id="sheet-add-resonance">＋ Add</button>` : ''}
              </div>
            </div>`}
          </div>
        </div>
      </div>`}

      ${(char.character_type === 'mortal' || char.character_type === 'sorcerer' || isVampire) ? '' : this.rotesSection(char)}

      ${this.combatSection(char, ro)}

      ${this.gearSection(char, ro)}

      ${isVampire ? VampireSheet.sheetStoryHTML(char, editLink) : ''}

      ${this.descriptionSection(char, ro)}

      ${(char.notes || stNotes.length) ? `
      <div class="sheet-footer">
        ${char.notes ? `
        <div class="sheet-section">
          <div class="sheet-section-title">Notes</div>
          <p style="font-size:0.88rem;color:var(--text-mid);line-height:1.6">${escHtml(char.notes).replace(/\n/g, '<br>')}</p>
        </div>` : ''}
        ${stNotes.length ? this._stNotesHTML(stNotes) : ''}
      </div>` : ''}
    </div>`;
    this.attachSheetListeners();
    if (!ro) SessionUI.sheetBanner(char);
    if (!ro && typeof SettingPlayer !== 'undefined') SettingPlayer.sheetBanner(char);
  },

  // ── Description band (bio fields + freeform text) ────────────────────────────
  // Band title with an optional "＋ Add" button on the right. Empty optional
  // bands collapse to just this line (owner view); read-only views drop them.
  _bandTitle(label, addBtns = '') {
    return addBtns
      ? `<div class="sheet-band-title sheet-band-title-row"><span>${label}</span><span class="sheet-band-adds">${addBtns}</span></div>`
      : `<div class="sheet-band-title">${label}</div>`;
  },

  descriptionSection(char, ro) {
    const BIO_FIELDS = [
      { key: 'age',       label: 'Age' },
      { key: 'gender',    label: 'Gender' },
      { key: 'pronouns',  label: 'Pronouns' },
      { key: 'hair',      label: 'Hair' },
      { key: 'eyes',      label: 'Eyes' },
      { key: 'height',    label: 'Height' },
      { key: 'weight',    label: 'Weight' },
      { key: 'ethnicity', label: 'Ethnicity' },
    ];
    const filled = v => String(v || '').trim() !== '';
    const motiv = char.motivation || '';
    const desc  = char.description || '';
    const bioFilled = BIO_FIELDS.filter(f => filled(char[f.key]));
    const anyFilled = bioFilled.length || filled(motiv) || filled(desc);
    const allFilled = bioFilled.length === BIO_FIELDS.length && filled(motiv) && filled(desc);

    if (ro) {
      if (!anyFilled) return '';
      const cells = bioFilled.map(f => `<div class="sheet-bio-cell">
        <span class="sheet-bio-label">${f.label}</span>
        <span class="sheet-bio-value">${escHtml(char[f.key])}</span>
      </div>`).join('');
      return `
      <div class="sheet-band sheet-description-band">
        ${this._bandTitle('Description')}
        <div class="sheet-description-body">
          ${cells ? `<div class="sheet-bio-grid">${cells}</div>` : ''}
          ${filled(motiv) ? `<div class="sheet-motivation"><span class="sheet-bio-label">Motivation</span><p class="sheet-desc-text">${escHtml(motiv).replace(/\n/g, '<br>')}</p></div>` : ''}
          ${filled(desc) ? `<p class="sheet-desc-text">${escHtml(desc).replace(/\n/g, '<br>')}</p>` : ''}
        </div>
      </div>`;
    }

    // Owner: filled fields stay editable in place; empty ones wait behind "＋ Add".
    const opt = (isFilled) => `sheet-opt${isFilled ? '' : ' is-empty'}`;
    const bioCells = BIO_FIELDS.map(f => {
      const v = escHtml(char[f.key] || '');
      return `<div class="sheet-bio-cell ${opt(filled(char[f.key]))}">
        <label class="sheet-bio-label" for="sheet-bio-${f.key}">${f.label}</label>
        <input type="text" class="sheet-bio-input" id="sheet-bio-${f.key}" data-bio-key="${f.key}" value="${v}" maxlength="80" />
      </div>`;
    }).join('');
    const addBtn = allFilled ? '' : `<button type="button" class="sheet-band-add" data-sheet-reveal>${anyFilled ? '＋ Add details' : '＋ Add'}</button>`;

    return `
      <div class="sheet-band sheet-description-band sheet-optional${anyFilled ? '' : ' sheet-band-collapsed'}">
        ${this._bandTitle('Description', addBtn)}
        <div class="sheet-description-body">
          <div class="sheet-bio-grid ${opt(bioFilled.length)}">${bioCells}</div>
          <div class="sheet-motivation ${opt(filled(motiv))}"><label class="sheet-bio-label" for="sheet-motiv-input">Motivation</label>
            <textarea class="sheet-desc-input" id="sheet-motiv-input" rows="3" maxlength="1000"
              placeholder="What drives your character?">${escHtml(motiv)}</textarea></div>
          <div class="sheet-desc-wrap ${opt(filled(desc))}">
            <label class="sheet-bio-label" for="sheet-desc-input">Appearance &amp; history</label>
            <textarea class="sheet-desc-input" id="sheet-desc-input" rows="5"
              placeholder="Describe your character's appearance, history, and personality…">${escHtml(desc)}</textarea>
          </div>
        </div>
      </div>`;
  },

  // ── Combat band (weapons table) ──────────────────────────────────────────────
  combatSection(char, ro) {
    const weapons = Array.isArray(char.weapons) ? char.weapons : [];
    if (ro && !weapons.length) return '';
    const COLS = [
      { key: 'name',   label: 'Weapon/Attack', width: '28%' },
      { key: 'diff',   label: 'Diff.',         width: '10%' },
      { key: 'damage', label: 'Damage',        width: '15%' },
      { key: 'range',  label: 'Range',         width: '15%' },
      { key: 'rate',   label: 'Rate',          width: '12%' },
      { key: 'clip',   label: 'Clip',          width: '12%' },
    ];
    const addBtn = `<button type="button" class="sheet-band-add sheet-combat-add" id="sheet-combat-add">＋ Add Weapon</button>`;

    // Owner with no weapons: one line, title + Add.
    if (!weapons.length) {
      return `
      <div class="sheet-band sheet-combat-band sheet-optional sheet-band-collapsed">
        ${this._bandTitle('Combat', addBtn)}
      </div>`;
    }

    const headerHTML = COLS.map(c => `<th style="width:${c.width}">${c.label}</th>`).join('')
      + (ro ? '' : '<th class="sheet-combat-act-col"><span class="sheet-sr">Remove</span></th>');

    const rowHTML = (w, idx) => {
      const cells = COLS.map(c => {
        const val = escHtml(w[c.key] || '');
        if (ro) return `<td data-label="${c.label}">${val || '—'}</td>`;
        return `<td data-label="${c.label}"><input type="text" class="sheet-combat-input"
          data-row="${idx}" data-key="${c.key}" value="${val}" maxlength="60" aria-label="${c.label}" /></td>`;
      }).join('');
      const actCell = ro ? '' : `<td class="sheet-combat-act-col">
        <button class="sheet-combat-remove" data-row="${idx}" title="Remove" aria-label="Remove weapon">✕</button>
      </td>`;
      return `<tr data-row="${idx}">${cells}${actCell}</tr>`;
    };

    return `
      <div class="sheet-band sheet-combat-band">
        ${this._bandTitle('Combat', ro ? '' : addBtn)}
        <div class="sheet-combat-body">
          <table class="sheet-combat-table" id="sheet-combat-table">
            <thead><tr>${headerHTML}</tr></thead>
            <tbody id="sheet-combat-tbody">${weapons.map(rowHTML).join('')}</tbody>
          </table>
        </div>
      </div>`;
  },

  // ── Gear & Equipment band ────────────────────────────────────────────────────
  gearSection(char, ro) {
    const gear = Array.isArray(char.gear) ? char.gear : [];
    if (ro && !gear.length) return '';

    const itemHTML = (g, idx) => {
      const name = escHtml(g.name || '');
      const desc = escHtml(g.description || '');
      if (ro) {
        return `<div class="sheet-gear-item">
          <div class="sheet-gear-name">${name || '—'}</div>
          ${desc ? `<div class="sheet-gear-desc">${desc.replace(/\n/g, '<br>')}</div>` : ''}
        </div>`;
      }
      return `<div class="sheet-gear-item" data-row="${idx}">
        <div class="sheet-gear-row">
          <input type="text" class="sheet-gear-name-input" data-row="${idx}" data-key="name"
            value="${name}" placeholder="Item name…" maxlength="80" aria-label="Item name" />
          <button class="sheet-gear-remove" data-row="${idx}" title="Remove" aria-label="Remove item">✕</button>
        </div>
        <textarea class="sheet-gear-desc-input${desc ? '' : ' is-blank'}" data-row="${idx}" data-key="description"
          rows="2" placeholder="Notes, stats, quantity…" maxlength="600" aria-label="Item notes">${desc}</textarea>
      </div>`;
    };

    const addBtns = ro ? '' : `<button type="button" class="sheet-band-add sheet-gear-add" id="sheet-gear-add">＋ Add Item</button>
      ${VampireSheet.is(char) ? '' : '<button type="button" class="sheet-band-add sheet-gear-add" id="sheet-gear-add-wonder">＋ Add Wonder…</button>'}`;

    return `
      <div class="sheet-band sheet-gear-band${gear.length ? '' : ' sheet-optional sheet-band-collapsed'}">
        ${this._bandTitle('Gear &amp; Equipment', addBtns)}
        <div class="sheet-gear-body">
          <div class="sheet-gear-list" id="sheet-gear-list">${gear.map(itemHTML).join('')}</div>
        </div>
      </div>`;
  },

  _stNotesHTML(notes) {
    return `
      <div class="sheet-section st-notes-section">
        <div class="sheet-section-title">Storyteller Notes</div>
        ${notes.map(n => `
          <div class="st-note-card ${!n.seen_at ? 'st-note-unseen' : ''}" data-note-id="${n.id}">
            <div class="st-note-header">
              <span class="st-note-title">${escHtml(n.title)}</span>
              ${!n.seen_at
                ? `<button class="st-note-new-badge" onclick="Sheet.markNoteSeen(${n.id}, this)" title="Mark as read">NEW</button>`
                : `<span class="st-note-read-badge">Read</span>`
              }
              <span class="st-note-meta">${escHtml(n.storyteller)} · ${formatDate(n.updated_at)}</span>
            </div>
            <div class="st-note-body ql-editor">${n.body}</div>
          </div>`).join('')}
      </div>`;
  },

  async markNoteSeen(noteId, badgeEl) {
    const charId = App.currentCharId;
    if (!charId) return;
    try {
      const r = await fetch(`/api/characters/${charId}/storyteller-notes/${noteId}/seen`, { method: 'POST' });
      if (!r.ok) throw new Error();
      badgeEl.textContent = 'Read';
      badgeEl.className = 'st-note-read-badge';
      badgeEl.onclick = null;
      badgeEl.closest('.st-note-card')?.classList.remove('st-note-unseen');
    } catch {
      toast('Could not mark note as read.', 'error');
    }
  },

  rotesSection(char) {
    const ro = !!this.sharedToken;
    const rotes = Array.isArray(char.rotes) ? char.rotes : [];
    const charSpheres = char.spheres || {};
    const hasSpheres = Object.values(charSpheres).some(v => v > 0);

    const roteListHTML = rotes.length === 0
      ? '<div class="sheet-no-rotes">No rotes known.</div>'
      : rotes.map(r => `
          <div class="sheet-rote-row" data-rote-id="${r.id}">
            <div class="sheet-rote-main">
              <span class="sheet-rote-name">${escHtml(r.name)}</span>
              ${!ro ? `<button class="rote-remove-btn" data-rote-id="${r.id}" title="Remove rote">✕</button>` : ''}
            </div>
            ${r.spheres_raw ? `<div class="sheet-rote-spheres">${escHtml(r.spheres_raw)}</div>` : ''}
          </div>`).join('');

    // Build chapter options for the picker — will be populated lazily
    const chapOptions = (Grimoire.state.chapters || [])
      .map(c => `<option value="${c.replace(/"/g,'&quot;')}">${c}</option>`).join('');

    return `
      <div class="sheet-band sheet-rotes-band" id="sheet-rotes-band">
        <div class="sheet-band-title">Rotes</div>
        <div class="sheet-rotes-body">
          <div class="sheet-rotes-col">
          <div id="sheet-rotes-list">${roteListHTML}</div>
          ${!ro ? `
          <div id="sheet-rotes-picker">
            <button class="btn-ghost sheet-add-rote-btn" id="btn-add-rote">＋ Add Rote</button>
            <div class="sheet-rote-search-panel" id="rote-search-panel" style="display:none">
              <div class="sheet-rote-search-row">
                <input type="search" class="sheet-rote-search-input" id="rote-search-input"
                  placeholder="Search rotes…" autocomplete="off" />
                <select class="sheet-rote-select" id="rote-search-chapter">
                  <option value="">All Chapters</option>
                  ${chapOptions}
                </select>
                ${hasSpheres ? `
                <label class="sheet-rote-castable-label">
                  <input type="checkbox" id="rote-castable-only" checked />
                  Castable
                </label>` : ''}
                <button class="sheet-rote-search-close" id="rote-search-close" title="Close">✕</button>
              </div>
              <div class="sheet-rote-results" id="rote-search-results">
                <div class="sheet-rote-results-empty">Type to search for rotes…</div>
              </div>
            </div>
          </div>` : ''}
          </div>
        </div>
      </div>`;
  },

  addRote(id, name, spheresRaw) {
    if (!Array.isArray(this.char.rotes)) this.char.rotes = [];
    if (this.char.rotes.find(r => r.id === id)) return;
    this.char.rotes.push({ id, name, spheres_raw: spheresRaw });
    this.renderSheetRotes();
    this.saveRotes();
  },

  removeRote(id) {
    if (!Array.isArray(this.char.rotes)) return;
    // Rote ids are numbers for Grimoire rotes and strings ('custom-N', 'chron-N-M') for custom ones
    this.char.rotes = this.char.rotes.filter(r => String(r.id) !== String(id));
    this.renderSheetRotes();
    this.saveRotes();
  },

  saveRotes() {
    if (!this.char?.id) return;
    fetch(`/api/characters/${this.char.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rotes: this.char.rotes }),
    }).catch(() => {});
  },

  renderSheetRotes() {
    const el = $('#sheet-rotes-list');
    if (!el) return;
    const ro = !!this.sharedToken;
    const rotes = Array.isArray(this.char.rotes) ? this.char.rotes : [];
    if (rotes.length === 0) {
      el.innerHTML = '<div class="sheet-no-rotes">No rotes known.</div>';
    } else {
      el.innerHTML = rotes.map(r => `
        <div class="sheet-rote-row" data-rote-id="${r.id}">
          <div class="sheet-rote-main">
            <span class="sheet-rote-name">${escHtml(r.name)}</span>
            ${!ro ? `<button class="rote-remove-btn" data-rote-id="${r.id}" title="Remove rote">✕</button>` : ''}
          </div>
          ${r.spheres_raw ? `<div class="sheet-rote-spheres">${escHtml(r.spheres_raw)}</div>` : ''}
        </div>`).join('');
    }
    // Re-attach remove button listeners
    $$('.rote-remove-btn', el).forEach(btn => {
      btn.addEventListener('click', e => {
        this.removeRote(btn.dataset.roteId);
      });
    });
  },

  attrRow(name, val = 1, specialties = {}) {
    const id   = name.toLowerCase();
    const spec = specialties[id];
    return `<div class="sheet-trait-row">
      <span class="sheet-trait-name">${name}${spec ? `<em class="sheet-specialty">(${spec})</em>` : ''}</span>
      ${dots(val, 5, 'readonly')}
    </div>`;
  },

  // ── Storyteller XP panel (shown when ST views a member's sheet) ─────────────
  _stXpPanelHTML(char) {
    const log       = Array.isArray(char.xp_log) ? char.xp_log : [];
    const earned    = char.xp_earned || 0;
    const spent     = log.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0);
    const remaining = earned - spent;

    // Unreviewed = submitted but not yet approved/finalized
    const unreviewed = log
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.type === 'spend' && e.submitted && !e.approved && !e.finalized);

    // Reviewed = approved+finalized spend entries
    const reviewed = log.filter(e => e.type === 'spend' && e.approved && e.finalized);

    const fmtReviewed = e => {
      const d = e.date ? new Date(normalizeTs(e.date)).toLocaleDateString(undefined, { timeZone: userTz() }) : '';
      return `<div class="st-xp-row">
        <span class="st-xp-row-date">${d}</span>
        <span class="st-xp-row-trait">${escHtml(e.trait_label || e.trait_key)}</span>
        <span class="st-xp-row-arrow">${e.from}→${e.to}</span>
        <span class="st-xp-row-cost">−${e.cost} XP</span>
      </div>`;
    };

    const unreviewedHTML = unreviewed.length
      ? unreviewed.map(({ e, i }) => {
          const d = e.date ? new Date(normalizeTs(e.date)).toLocaleDateString(undefined, { timeZone: userTz() }) : '';
          return `<div class="st-xp-row st-xp-row-unreviewed" data-log-idx="${i}">
            <div class="st-xp-row-info">
              <span class="st-xp-row-date">${d}</span>
              <span class="st-xp-row-trait">${escHtml(e.trait_label || e.trait_key)}</span>
              <span class="st-xp-row-arrow">${e.from}→${e.to}</span>
              <span class="st-xp-row-cost">−${e.cost} XP</span>
            </div>
            <div class="st-xp-row-actions">
              <button class="btn-sm st-xp-approve-btn" data-log-idx="${i}" title="Approve this expenditure">✓ Approve</button>
              <button class="btn-sm st-xp-reject-btn"  data-log-idx="${i}" title="Reject and refund XP">✕ Reject</button>
            </div>
          </div>`;
        }).join('')
      : `<p class="st-xp-empty">No pending expenditures to review.</p>`;

    const reviewedHTML = reviewed.length
      ? `<details class="st-xp-finalized-details">
           <summary class="st-xp-finalized-summary">Approved history (${reviewed.length})</summary>
           <div class="st-xp-finalized-rows">${reviewed.map(fmtReviewed).join('')}</div>
         </details>`
      : '';

    return `<div class="st-xp-panel">
      <div class="st-xp-panel-header">
        <span class="st-xp-panel-title">XP Activity</span>
        <span class="st-xp-balance">
          <span class="st-xp-bal-num${remaining < 0 ? ' st-xp-negative' : ''}">${remaining}</span> remaining
          &nbsp;·&nbsp; ${earned} earned &nbsp;·&nbsp; ${spent} spent
        </span>
      </div>
      <div class="st-xp-pending-section">
        <div class="st-xp-section-label">
          Awaiting Review
          ${unreviewed.length ? `<span class="st-xp-new-count">${unreviewed.length} unreviewed</span>` : ''}
        </div>
        ${unreviewedHTML}
      </div>
      ${reviewedHTML}
    </div>`;
  },

  // ── ST pending character-edit panel ─────────────────────────────────────────
  _stPendingEditsHTML(edits, chronicleId) {
    const cards = edits.map(e => {
      const d = e.submitted_at ? new Date(normalizeTs(e.submitted_at)).toLocaleDateString(undefined, { timeZone: userTz() }) : '';
      const diffRows = (e.diff_summary || []).map(ch => {
        const before = ch.type === 'scalar' || ch.type === 'trait' ? ch.before : (String(ch.before || '').slice(0,40) || '—');
        const after  = ch.type === 'scalar' || ch.type === 'trait' ? ch.after  : (String(ch.after  || '').slice(0,40) || '—');
        return `<div class="st-pe-diff-row">
          <span class="st-pe-diff-field">${escHtml(ch.label)}</span>
          <span class="st-pe-diff-arrow">
            <span class="st-pe-diff-before">${escHtml(String(before))}</span>
            → <span class="st-pe-diff-after">${escHtml(String(after))}</span>
          </span>
        </div>`;
      }).join('');

      return `<div class="st-pe-card">
        <div class="st-pe-meta">Submitted by <strong>${escHtml(e.submitter || '?')}</strong> · ${d}</div>
        ${e.reason ? `<div class="st-pe-reason">"${escHtml(e.reason)}"</div>` : ''}
        ${diffRows ? `<div class="st-pe-diff">${diffRows}</div>` : '<div class="st-pe-diff"><em style="color:var(--text-dim);font-size:0.8rem">No trait changes detected.</em></div>'}
        <div class="st-pe-actions">
          <button class="st-pe-approve-btn" data-edit-id="${e.id}" data-chron-id="${chronicleId}">✓ Approve</button>
          <button class="st-pe-reject-btn"  data-edit-id="${e.id}" data-chron-id="${chronicleId}">✕ Reject</button>
        </div>
      </div>`;
    }).join('');

    return `<div class="st-pe-panel">
      <div class="st-pe-header">
        <span class="st-pe-title">Pending Character Edits</span>
        <span class="st-pe-count">${edits.length}</span>
      </div>
      ${cards}
    </div>`;
  },

  // ── Attach ST pending-edit listeners ─────────────────────────────────────────
  _attachStPendingEditsListeners() {
    $$('.st-pe-approve-btn').forEach(btn => {
      btn.addEventListener('click', () => FreeEdit.stApprove(parseInt(btn.dataset.editId), parseInt(btn.dataset.chronId)));
    });
    $$('.st-pe-reject-btn').forEach(btn => {
      btn.addEventListener('click', () => FreeEdit.stReject(parseInt(btn.dataset.editId), parseInt(btn.dataset.chronId)));
    });
  },

  // ── Attach ST approve/reject listeners ───────────────────────────────────────
  _attachStXpListeners() {
    $$('.st-xp-approve-btn').forEach(btn => {
      btn.addEventListener('click', () => this.stApprove(parseInt(btn.dataset.logIdx)));
    });
    $$('.st-xp-reject-btn').forEach(btn => {
      btn.addEventListener('click', () => this.stReject(parseInt(btn.dataset.logIdx)));
    });
  },

  async stApprove(logIdx) {
    if (!this.char || !this._stChronicleId) return;
    try {
      const r = await fetch(`/api/chronicles/${this._stChronicleId}/members/${this.char.id}/xp/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log_index: logIdx, action: 'approve' }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); toast(d.error || 'Failed to approve.', 'error'); return; }
      const data = await r.json();
      this.char.xp_log = data.xp_log;
      toast('Expenditure approved.');
      // Re-render just the ST XP panel
      const panel = document.querySelector('.st-xp-panel');
      if (panel) {
        panel.outerHTML = this._stXpPanelHTML(this.char);
        this._attachStXpListeners();
      }
    } catch { toast('Failed to approve expenditure.', 'error'); }
  },

  async stReject(logIdx) {
    if (!this.char || !this._stChronicleId) return;
    $('#modal-title').textContent = 'Reject Expenditure';
    const entry = (Array.isArray(this.char.xp_log) ? this.char.xp_log : [])[logIdx];
    const traitLabel = entry ? escHtml(entry.trait_label || entry.trait_key) : 'this trait';
    $('#modal-body').innerHTML = `
      <p style="color:var(--text-dim);font-size:0.9rem;margin-bottom:1rem">
        Reject the expenditure for <strong>${traitLabel}</strong> (${entry ? entry.from : '?'}→${entry ? entry.to : '?'}, ${entry ? entry.cost : '?'} XP)?<br>
        The XP will be refunded and the trait reverted. A rejection notice will appear in the player's log.
      </p>
      <div class="form-group">
        <label class="form-label">Reason <span class="form-hint">(optional)</span></label>
        <input type="text" id="st-reject-reason" class="form-input"
               placeholder="Explain the rejection to the player…" />
      </div>`;
    const confirmBtn = $('#modal-confirm');
    confirmBtn.textContent = 'Reject & Refund';
    confirmBtn.disabled = false;
    confirmBtn.onclick = async () => {
      const reason = ($('#st-reject-reason')?.value || '').trim();
      App.closeModal();
      try {
        const r = await fetch(`/api/chronicles/${this._stChronicleId}/members/${this.char.id}/xp/review`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ log_index: logIdx, action: 'reject', reason }),
        });
        if (!r.ok) { const d = await r.json().catch(() => ({})); toast(d.error || 'Failed to reject.', 'error'); return; }
        const data = await r.json();
        this.char.xp_log = data.xp_log;
        toast('Expenditure rejected and XP refunded.');
        const panel = document.querySelector('.st-xp-panel');
        if (panel) {
          panel.outerHTML = this._stXpPanelHTML(this.char);
          this._attachStXpListeners();
        }
      } catch { toast('Failed to reject expenditure.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  traitRow(trait, val, specialties = {}, isSecondary = false) {
    const v    = val == null ? 0 : val;
    const spec = specialties[trait.id];
    const sec  = isSecondary ? `<em class="sheet-sec-label">sec</em>` : '';
    return `<div class="sheet-trait-row">
      <span class="sheet-trait-name">${trait.name}${sec}${spec ? `<em class="sheet-specialty">(${spec})</em>` : ''}</span>
      ${dots(v, 5, 'readonly')}
    </div>`;
  },

  coreStatBox(label, val, max) {
    return `<div class="core-stat-box">
      <div class="core-stat-label">${label}</div>
      <div class="dots core-stat-dots readonly" style="justify-content:center;flex-wrap:wrap;gap:3px;max-width:120px;margin:0 auto">
        ${Array.from({length: max}, (_, i) => `<span class="dot ${i < val ? 'filled' : ''}"></span>`).join('')}
      </div>
    </div>`;
  },

  willpowerBox(val, spent) {
    const ro = !!this.sharedToken;
    return `<div class="core-stat-box">
      <div class="core-stat-label">Willpower</div>
      <div class="wp-track-grid">
        ${Array.from({length: 10}, (_, i) => `
          <span class="dot ${i < val ? 'filled' : ''}"></span>
          <span class="wp-spent-box${i < spent ? ' spent' : ''}${i >= val ? ' wp-inactive' : ''}${ro ? ' wp-readonly' : ''}" data-idx="${i}"></span>
        `).join('')}
      </div>
    </div>`;
  },

  // Quintessence / Paradox with +/- controls
  qpControls(q, p, opts = {}) {
    const max = 20, r = 72, dotR = 9, pad = 16;
    const size = (r + dotR + pad) * 2;
    const cx = size / 2, cy = size / 2;
    const startR = (dotR * 1.25).toFixed(1);
    const dotsSVG = Array.from({length: max}, (_, i) => {
      const angle = (i / max) * 2 * Math.PI + Math.PI;
      const x = (cx + r * Math.cos(angle)).toFixed(1);
      const y = (cy + r * Math.sin(angle)).toFixed(1);
      const isStart = i === 0;
      const isQ = i < q;
      const isP = !isQ && p > 0 && i >= max - p;
      let cls = 'wheel-dot';
      if (isStart) cls += ' start';
      if (isQ) cls += ' filled';
      else if (isP) cls += ' paradox';
      return `<circle cx="${x}" cy="${y}" r="${isStart ? startR : dotR}" class="${cls}"/>`;
    }).join('');
    const ro = !!this.sharedToken;
    return `<div class="core-stat-box qp-wheel-box">
      <div class="qp-stat-label">
        <span class="qp-label-name">Quintessence</span>
        ${ro
          ? `<span class="qp-label-value" id="sheet-q-val">${q}</span>`
          : `<span class="qp-stepper">
               <button class="qp-btn" id="btn-q-minus" title="Spend Quintessence">−</button>
               <input class="qp-input" id="inp-q" value="${q}" maxlength="4" title="Enter a number to set, or +N / −N to adjust" />
               <button class="qp-btn" id="btn-q-plus"  title="Gain Quintessence">+</button>
             </span>`}
      </div>
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="wheel-svg" id="sheet-qp-wheel">${dotsSVG}</svg>
      ${opts.hideParadox ? (opts.note ? `<div class="qp-stat-label"><span class="cw-note">${opts.note}</span></div>` : '') : `<div class="qp-stat-label qp-paradox">
        <span class="qp-label-name">Paradox</span>
        ${ro
          ? `<span class="qp-label-value qp-paradox-value" id="sheet-p-val">${p}</span>`
          : `<span class="qp-stepper">
               <button class="qp-btn qp-btn-paradox" id="btn-p-minus" title="Reduce Paradox">−</button>
               <input class="qp-input qp-input-paradox" id="inp-p" value="${p}" maxlength="4" title="Enter a number to set, or +N / −N to adjust" />
               <button class="qp-btn qp-btn-paradox" id="btn-p-plus"  title="Gain Paradox">+</button>
             </span>`}
      </div>`}
    </div>`;
  },

  _buildWheelSVG(q, p) {
    const max = 20, r = 72, dotR = 9, pad = 16;
    const size = (r + dotR + pad) * 2;
    const cx = size / 2, cy = size / 2;
    const startR = (dotR * 1.25).toFixed(1);
    return Array.from({length: max}, (_, i) => {
      const angle = (i / max) * 2 * Math.PI + Math.PI;
      const x = (cx + r * Math.cos(angle)).toFixed(1);
      const y = (cy + r * Math.sin(angle)).toFixed(1);
      const isStart = i === 0;
      const isQ = i < q;
      const isP = !isQ && p > 0 && i >= max - p;
      let cls = 'wheel-dot';
      if (isStart) cls += ' start';
      if (isQ) cls += ' filled';
      else if (isP) cls += ' paradox';
      return `<circle cx="${x}" cy="${y}" r="${isStart ? startR : dotR}" class="${cls}"/>`;
    }).join('');
  },

  healthTrack(char) {
    const levels = [
      { name: 'Bruised',       pen: '',   desc: 'Minor pain and swelling; he\'s banged up but otherwise fine.' },
      { name: 'Hurt',          pen: '−1', desc: 'Cuts, bruises, aches, perhaps bleeding but no major impairment.' },
      { name: 'Injured',       pen: '−1', desc: 'Minor, painful injuries limit the character to half his normal movement.' },
      { name: 'Wounded',       pen: '−2', desc: 'Notable injuries handicap him; the character can\'t run but may still walk.' },
      { name: 'Mauled',        pen: '−2', desc: 'Significant internal and external damage; character can hobble around (three yards/turn) but not move normally.' },
      { name: 'Crippled',      pen: '−5', desc: 'Catastrophic injuries; character can only crawl (one yard/turn).' },
      { name: 'Incapacitated', pen: '',   desc: 'Character is unconscious from pain and trauma; no movement possible.' },
    ];
    const track = Array.isArray(char.health_track) && char.health_track.length === 7
      ? char.health_track : Array(7).fill('empty');
    const dmgChar = { empty: '', bashing: '/', lethal: '✕', aggravated: '✳' };
    const healTip = {
      empty:      '',
      bashing:    'Bashing — heals 1 level per 15 min (M20 p.406)',
      lethal:     'Lethal — heals 1 level per day (M20 p.406)',
      aggravated: 'Aggravated — heals 1 level per week, magical aid required (M20 p.406)',
    };
    const ro = !!this.sharedToken;
    const vamp = VampireSheet.is(char);
    if (vamp) Object.assign(healTip, { bashing: 'Bashing: heals with 1 blood point a level', lethal: 'Lethal: heals with 1 blood point a level', aggravated: 'Aggravated: 5 blood points and a night’s rest a level' });
    const tip = (k, t) => vamp ? healTip[k] : t;
    return `<div class="sheet-section sheet-health-section">
      <div class="sheet-section-title">Health</div>
      ${ro ? '' : `<div class="health-dmg-selector">
        <button class="dmg-type-btn active" data-dmg="bashing"    title="${tip('bashing', 'Bashing damage heals 1 level per 15 minutes (M20 p.406)')}">/ Bashing</button>
        <button class="dmg-type-btn"        data-dmg="lethal"     title="${tip('lethal', 'Lethal damage heals 1 level per day (M20 p.406)')}">✕ Lethal</button>
        <button class="dmg-type-btn"        data-dmg="aggravated" title="${tip('aggravated', 'Aggravated damage heals 1 level per week, magical aid required (M20 p.406)')}">✳ Aggravated</button>
        <button class="dmg-type-btn heal-mode-btn" data-dmg="heal" title="Heal: click a filled box to remove one level of that damage type">♥ Heal</button>
      </div>`}
      <div class="health-track">
        ${levels.map(({name, pen, desc}, i) => {
          const state = track[i] || 'empty';
          return `
          <div class="health-row">
            <span class="health-level-name">${name}</span>
            ${pen ? `<span class="health-penalty">${pen}</span>` : '<span class="health-penalty"></span>'}
            <span class="health-box dmg-${state}" data-slot="${i}" title="${healTip[state] || ''}">${dmgChar[state]}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="health-penalty-display" id="health-penalty-display">${this._penaltyHTML(track, !!char.health_dead)}</div>
    </div>`;
  },

  _levelInfo(track) {
    const levels = [
      { pen: 0,               desc: 'Minor pain and swelling; he\'s banged up but otherwise fine.' },
      { pen: -1,              desc: 'Cuts, bruises, aches, perhaps bleeding but no major impairment.' },
      { pen: -1,              desc: 'Minor, painful injuries limit the character to half his normal movement.' },
      { pen: -2,              desc: 'Notable injuries handicap him; the character can\'t run but may still walk.' },
      { pen: -2,              desc: 'Significant internal and external damage; character can hobble around (three yards/turn) but not move normally.' },
      { pen: -5,              desc: 'Catastrophic injuries; character can only crawl (one yard/turn).' },
      { pen: 'Incapacitated', desc: 'Character is unconscious from pain and trauma; no movement possible.' },
    ];
    let lastFilled = -1;
    for (let i = 0; i < 7; i++) {
      if (track[i] && track[i] !== 'empty') lastFilled = i;
    }
    if (lastFilled === -1) return null;
    return levels[lastFilled];
  },

  _penaltyHTML(track, died = false) {
    if (died) {
      return `<span class="hp-desc">Another soul greets the Great Mystery.</span>
              <span class="hp-dead">† DEAD</span>`;
    }
    const info = this._levelInfo(track);
    if (!info) return '<span class="hp-none">No wound penalty</span>';
    const { pen, desc } = info;
    if (pen === 'Incapacitated') {
      return `<span class="hp-desc">${desc}</span>
              <span class="hp-incap">Incapacitated — cannot act</span>`;
    }
    return `<span class="hp-desc">${desc}</span>
            <span class="hp-val">Wound penalty <strong>${pen}</strong> to all dice pools
              <span class="hp-caveat">(not Avatar, soak, or Arete rolls)</span>
            </span>`;
  },

  _refreshPenaltyDisplay(track, died = false) {
    const el = $('#health-penalty-display');
    if (el) el.innerHTML = this._penaltyHTML(track, died);
  },

  // ── Damage track helpers ──────────────────────────────────────────────────────
  _sortTrack(counts) {
    const result = [];
    for (let i = 0; i < counts.aggravated; i++) result.push('aggravated');
    for (let i = 0; i < counts.lethal;     i++) result.push('lethal');
    for (let i = 0; i < counts.bashing;    i++) result.push('bashing');
    while (result.length < 7) result.push('empty');
    return result;
  },

  _addDamage(track, type) {
    const counts = { bashing: 0, lethal: 0, aggravated: 0 };
    track.forEach(s => { if (s !== 'empty') counts[s]++; });
    const total = counts.bashing + counts.lethal + counts.aggravated;

    if (total < 7) {
      // Room available — simply add
      counts[type]++;
      return { track: this._sortTrack(counts), died: false };
    }

    // Track is full — overflow rules
    if (type === 'bashing') {
      // Bashing wraps: one existing bashing becomes lethal (non-recursive)
      if (counts.bashing > 0) {
        counts.bashing--;
        counts.lethal++;
        return { track: this._sortTrack(counts), died: false };
      }
      // No bashing to wrap — lethal/agg fills the whole track → dead
      return { track: this._sortTrack(counts), died: true };
    }

    // Adding lethal or aggravated to a full track → dead
    return { track: this._sortTrack(counts), died: true };
  },

  _removeDamage(track, type) {
    const counts = { bashing: 0, lethal: 0, aggravated: 0 };
    track.forEach(s => { if (s !== 'empty') counts[s]++; });
    if (!counts[type]) return track; // nothing to remove
    counts[type]--;
    return this._sortTrack(counts);
  },

  _refreshHealthBoxes(track) {
    const dmgChar = { empty: '', bashing: '/', lethal: '✕', aggravated: '✳' };
    const healTip = {
      empty:      '',
      bashing:    'Bashing — heals 1 level per 15 min (M20 p.406)',
      lethal:     'Lethal — heals 1 level per day (M20 p.406)',
      aggravated: 'Aggravated — heals 1 level per week, magical aid required (M20 p.406)',
    };
    track.forEach((state, i) => {
      const box = $(`[data-slot="${i}"]`);
      if (!box) return;
      box.className = `health-box dmg-${state}`;
      box.textContent = dmgChar[state];
      box.title = healTip[state] || '';
    });
  },

  // ── Sheet state persistence ───────────────────────────────────────────────────
  async saveSheetState() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          health_track:    this.char.health_track,
          health_dead:     this.char.health_dead ? 1 : 0,
          willpower_spent: this.char.willpower_spent,
          quintessence:    this.char.quintessence,
          paradox:         this.char.paradox,
          resonance:       this.char.resonance,
        }),
      });
    } catch { /* silent — non-critical */ }
  },

  // ── Attach interactive listeners after render ─────────────────────────────────
  attachSheetListeners() {
    if (this.sharedToken) return; // read-only for shared views

    // ── Damage / heal mode selector ───────────────────────────────────────────
    let selectedDmg = 'bashing';
    $$('.dmg-type-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.dmg-type-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedDmg = btn.dataset.dmg;
      });
    });

    // ── Health box clicks ──────────────────────────────────────────────────────
    const track = () => Array.isArray(this.char.health_track) && this.char.health_track.length === 7
      ? this.char.health_track : Array(7).fill('empty');

    $$('.health-box').forEach(box => {
      box.addEventListener('click', () => {
        const cur   = track();
        const state = cur[parseInt(box.dataset.slot)];
        let newTrack, died = false;
        if (selectedDmg === 'heal') {
          if (state === 'empty') return; // nothing to heal here
          newTrack = this._removeDamage(cur, state);
          died = false; // healing always clears dead state
        } else {
          ({ track: newTrack, died } = this._addDamage(cur, selectedDmg));
        }
        this.char.health_track  = newTrack;
        this.char.health_dead   = died;
        this._refreshHealthBoxes(newTrack);
        this._refreshPenaltyDisplay(newTrack, died);
        this.saveSheetState();
      });
    });

    // ── Willpower spent boxes ─────────────────────────────────────────────────
    $$('.wp-spent-box').forEach(box => {
      box.addEventListener('click', () => {
        if (box.classList.contains('wp-inactive')) return; // beyond rating
        const idx = parseInt(box.dataset.idx);
        const cur = this.char.willpower_spent || 0;
        // Click the rightmost spent box → un-spend it; otherwise fill up to idx+1
        this.char.willpower_spent = (cur === idx + 1) ? idx : idx + 1;
        const rating = this.char.willpower || 5;
        $$('.wp-spent-box').forEach(b => {
          const i = parseInt(b.dataset.idx);
          b.classList.toggle('spent',    i < this.char.willpower_spent);
          b.classList.toggle('wp-inactive', i >= rating);
        });
        this.saveSheetState();
      });
    });

    // ── Quintessence / Paradox controls ──────────────────────────────────────
    const updateQPDisplay = () => {
      const q = this.char.quintessence || 0;
      const p = this.char.paradox      || 0;
      const qEl = $('#inp-q') || $('#sheet-q-val');
      const pEl = $('#inp-p') || $('#sheet-p-val');
      if (qEl) { if (qEl.tagName === 'INPUT') qEl.value = q; else qEl.textContent = q; }
      if (pEl) { if (pEl.tagName === 'INPUT') pEl.value = p; else pEl.textContent = p; }
      const wheel = $('#sheet-qp-wheel');
      if (wheel) wheel.innerHTML = this._buildWheelSVG(q, p);
    };

    // Parse an expression ("6", "+3", "-2") and return the new value, or null if invalid.
    const parseExpr = (raw, current) => {
      const t = raw.trim();
      if (t.startsWith('+')) { const d = parseInt(t.slice(1)); return isNaN(d) ? null : current + d; }
      if (t.startsWith('-')) { const d = parseInt(t.slice(1)); return isNaN(d) ? null : current - d; }
      const n = parseInt(t);
      return isNaN(n) ? null : n;
    };

    // Apply a Q expression, clamped to [0, 20 − P]
    const applyQ = (raw) => {
      const q = this.char.quintessence || 0;
      const p = this.char.paradox      || 0;
      const newQ = parseExpr(raw, q);
      if (newQ === null) { updateQPDisplay(); return; }   // reset on bad input
      this.char.quintessence = Math.max(0, Math.min(20 - p, newQ));
      updateQPDisplay(); this.saveSheetState();
    };

    // Apply a P expression, clamped to [0, 20]; reduce Q if wheel overflows
    const applyP = (raw) => {
      const p = this.char.paradox || 0;
      const newP = parseExpr(raw, p);
      if (newP === null) { updateQPDisplay(); return; }
      this.char.paradox = Math.max(0, Math.min(20, newP));
      const maxQ = 20 - this.char.paradox;
      if ((this.char.quintessence || 0) > maxQ) this.char.quintessence = maxQ;
      updateQPDisplay(); this.saveSheetState();
    };

    // + / − step buttons for Q
    $('#btn-q-plus')?.addEventListener('click', () => applyQ(`+1`));
    $('#btn-q-minus')?.addEventListener('click', () => applyQ(`-1`));

    // Q text input — commit on Enter or blur, select-all on focus
    const qInp = $('#inp-q');
    if (qInp) {
      qInp.addEventListener('keydown', e => { if (e.key === 'Enter') { applyQ(qInp.value); qInp.blur(); } });
      qInp.addEventListener('blur',    () => applyQ(qInp.value));
      qInp.addEventListener('focus',   () => qInp.select());
    }

    // + / − step buttons for P
    $('#btn-p-plus')?.addEventListener('click', () => applyP(`+1`));
    $('#btn-p-minus')?.addEventListener('click', () => applyP(`-1`));

    // P text input — commit on Enter or blur
    const pInp = $('#inp-p');
    if (pInp) {
      pInp.addEventListener('keydown', e => { if (e.key === 'Enter') { applyP(pInp.value); pInp.blur(); } });
      pInp.addEventListener('blur',    () => applyP(pInp.value));
      pInp.addEventListener('focus',   () => pInp.select());
    }

    // ── "✎ Edit" links → Free Edit, scrolled to the section ──────
    if (this.char?.character_type === 'sorcerer') SorcererUI.attachSheet(document.getElementById('sheet-content') || document);
    $$('.sheet-edit-link').forEach(btn => btn.addEventListener('click', async e => {
      e.stopPropagation();
      await App.editCharacter(this.char.id);
      const target = document.getElementById(btn.dataset.feSection);
      if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }));

    // ── Sheet resonance editing (owner only) ─────────────────────
    const sheetResList = $('#sheet-resonance-list');

    const _rebuildSheetResList = () => {
      if (!sheetResList) return;
      const resonances = this.char.resonance || [];
      sheetResList.innerHTML = resonances.map((res, idx) => {
        const r = res.rating || 1;
        const dotSpans = Array.from({length: 5}, (_, i) =>
          `<span class="dot ${i < r ? 'filled' : ''} sheet-res-dot" data-res-idx="${idx}" data-val="${i+1}"></span>`
        ).join('');
        return this._sheetResItemHTML(res, idx, dotSpans, false);
      }).join('');
    };

    if (sheetResList) {
      // Rename / re-flavor a resonance trait (owner only)
      const _saveResDebounced = debounce(() => this.saveSheetState(), 600);
      sheetResList.addEventListener('input', e => {
        const inp = e.target.closest('.sheet-res-name-input');
        if (!inp) return;
        const idx = parseInt(inp.dataset.resIdx);
        if (!this.char.resonance?.[idx]) return;
        this.char.resonance[idx].description = inp.value.trim();
        _saveResDebounced();
      });
      sheetResList.addEventListener('change', e => {
        const sel = e.target.closest('.sheet-res-flavor-select');
        if (!sel) return;
        const idx = parseInt(sel.dataset.resIdx);
        if (!this.char.resonance?.[idx]) return;
        this.char.resonance[idx].flavor = sel.value;
        this.saveSheetState();
      });
      sheetResList.addEventListener('click', e => {
        const dot = e.target.closest('.sheet-res-dot');
        if (dot) {
          const idx = parseInt(dot.dataset.resIdx);
          const val = parseInt(dot.dataset.val);
          if (!this.char.resonance?.[idx]) return;
          const cur = this.char.resonance[idx].rating || 1;
          this.char.resonance[idx].rating = cur === val ? Math.max(1, val - 1) : val;
          const item = sheetResList.querySelector(`.sheet-resonance-item[data-res-idx="${idx}"]`);
          if (item) item.querySelectorAll('.sheet-res-dot').forEach(d =>
            d.classList.toggle('filled', parseInt(d.dataset.val) <= this.char.resonance[idx].rating)
          );
          this.saveSheetState();
          return;
        }
        const rmBtn = e.target.closest('.sheet-res-remove');
        if (rmBtn) {
          const idx = parseInt(rmBtn.dataset.resIdx);
          this.char.resonance.splice(idx, 1);
          _rebuildSheetResList();
          this.saveSheetState();
        }
      });
    }

    $('#sheet-add-resonance')?.addEventListener('click', () => {
      if (!this.char.resonance) this.char.resonance = [];
      this.char.resonance.push({ description: '', flavor: '', rating: 1 });
      _rebuildSheetResList();
      this.saveSheetState();
      $('#sheet-add-resonance')?.classList.remove('sheet-res-add-empty');
      sheetResList?.querySelector('.sheet-resonance-item:last-child .sheet-res-name-input')?.focus();
    });

    // ── Rote picker ───────────────────────────────────────────────────────────────
    // Initial remove-button listeners (for rotes already on the list at render time)
    $$('.rote-remove-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.removeRote(btn.dataset.roteId);
      });
    });

    const rotePanel   = $('#rote-search-panel');
    const addRoteBtn  = $('#btn-add-rote');
    const roteInput   = $('#rote-search-input');
    const roteChapter = $('#rote-search-chapter');
    const roteCastable = $('#rote-castable-only');
    const roteResults  = $('#rote-search-results');
    const roteClose   = $('#rote-search-close');

    if (addRoteBtn && rotePanel) {
      addRoteBtn.addEventListener('click', () => {
        const isOpen = rotePanel.style.display !== 'none';
        rotePanel.style.display = isOpen ? 'none' : '';
        if (!isOpen) {
          roteInput?.focus();
          // Load chapters into dropdown if not yet loaded
          if (Grimoire.state.chapters.length > 0 && roteChapter && roteChapter.options.length <= 1) {
            Grimoire.state.chapters.forEach(c => {
              const opt = document.createElement('option');
              opt.value = c; opt.textContent = c;
              roteChapter.appendChild(opt);
            });
          }
          this._fetchRotePickerResults();
        }
      });
    }

    if (roteClose) {
      roteClose.addEventListener('click', () => {
        if (rotePanel) rotePanel.style.display = 'none';
      });
    }

    const debouncedRoteSearch = debounce(() => this._fetchRotePickerResults(), 300);

    if (roteInput) {
      roteInput.addEventListener('input', debouncedRoteSearch);
    }
    if (roteChapter) {
      roteChapter.addEventListener('change', () => this._fetchRotePickerResults());
    }
    if (roteCastable) {
      roteCastable.addEventListener('change', () => this._fetchRotePickerResults());
    }

    // ── Description: bio inputs + freeform textarea ─────────────────────────
    $$('.sheet-bio-input').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.dataset.bioKey;
        if (!key) return;
        this.char[key] = inp.value;
        this.saveBio();
      });
    });

    // "＋ Add" on an optional band shows its hidden empty fields and focuses the first.
    $$('[data-sheet-reveal]').forEach(btn => btn.addEventListener('click', () => {
      const band = btn.closest('.sheet-band');
      if (!band) return;
      const first = band.querySelector('.sheet-opt.is-empty input, .sheet-opt.is-empty textarea');
      band.classList.add('sheet-revealed');
      band.classList.remove('sheet-band-collapsed');
      btn.hidden = true;
      this._autosize(band.querySelectorAll('textarea'));
      first?.focus();
    }));
    this._autosize($$('.sheet-description-band textarea'));

    const motivInp = $('#sheet-motiv-input');
    if (motivInp) {
      motivInp.addEventListener('blur', () => {
        if (this.char.motivation === motivInp.value) return;
        this.char.motivation = motivInp.value;
        this.saveMotivation();
      });
    }

    const descInp = $('#sheet-desc-input');
    if (descInp) {
      descInp.addEventListener('blur', () => {
        if (this.char.description === descInp.value) return;
        this.char.description = descInp.value;
        this.saveDescriptionText();
      });
    }

    // ── Combat table ─────────────────────────────────────────────────────────
    this._attachCombatListeners();

    // ── Gear list ───────────────────────────────────────────────────────────
    this._attachGearListeners();

    // ── ST mode: approve/reject XP + pending edit listeners ───────────────────
    if (this._stChronicleId) {
      this._attachStXpListeners();
      this._attachStPendingEditsListeners();
    }
  },

  // ── Combat helpers ──────────────────────────────────────────────────────────
  _attachCombatListeners() {
    this._attachAddButton('#sheet-combat-add', () => {
      if (!Array.isArray(this.char.weapons)) this.char.weapons = [];
      this.char.weapons.push({ name: '', diff: '', damage: '', range: '', rate: '', clip: '' });
      this._rerenderCombat();
      this.saveWeapons();
      // Focus the freshly added row's name input
      const last = this.char.weapons.length - 1;
      const inp = document.querySelector(`.sheet-combat-input[data-row="${last}"][data-key="name"]`);
      inp?.focus();
    });
    const tbody = $('#sheet-combat-tbody');
    if (!tbody) return;

    tbody.addEventListener('change', e => {
      const inp = e.target.closest('.sheet-combat-input');
      if (!inp) return;
      const idx = parseInt(inp.dataset.row);
      const key = inp.dataset.key;
      if (isNaN(idx) || !key) return;
      if (!Array.isArray(this.char.weapons)) this.char.weapons = [];
      if (!this.char.weapons[idx]) this.char.weapons[idx] = {};
      this.char.weapons[idx][key] = inp.value;
      this.saveWeapons();
    });

    tbody.addEventListener('click', e => {
      const rmBtn = e.target.closest('.sheet-combat-remove');
      if (!rmBtn) return;
      const idx = parseInt(rmBtn.dataset.row);
      if (isNaN(idx) || !Array.isArray(this.char.weapons)) return;
      this.char.weapons.splice(idx, 1);
      this._rerenderCombat();
      this.saveWeapons();
      (document.querySelector('.sheet-combat-input') || $('#sheet-combat-add'))?.focus();
    });
  },

  _attachAddButton(sel, fn) {
    $(sel)?.addEventListener('click', fn);
  },

  _rerenderCombat() {
    const band = document.querySelector('.sheet-combat-band');
    if (!band) return;
    const ro = !!this.sharedToken || !!this._stChronicleId;
    band.outerHTML = this.combatSection(this.char, ro);
    this._attachCombatListeners();
  },

  // ── Gear helpers ────────────────────────────────────────────────────────────
  _attachGearListeners() {
    this._attachAddButton('#sheet-gear-add', () => {
      if (!Array.isArray(this.char.gear)) this.char.gear = [];
      this.char.gear.push({ name: '', description: '' });
      this._rerenderGear();
      this.saveGear();
      const last = this.char.gear.length - 1;
      const inp = document.querySelector(`.sheet-gear-name-input[data-row="${last}"]`);
      inp?.focus();
    });
    this._attachAddButton('#sheet-gear-add-wonder', () => this._openGearWonderPicker());
    const list = $('#sheet-gear-list');
    if (!list) return;
    this._autosize(list.querySelectorAll('textarea'));

    const handleEdit = (inp) => {
      const idx = parseInt(inp.dataset.row);
      const key = inp.dataset.key;
      if (isNaN(idx) || !key) return;
      if (!Array.isArray(this.char.gear)) this.char.gear = [];
      if (!this.char.gear[idx]) this.char.gear[idx] = {};
      this.char.gear[idx][key] = inp.value;
      this.saveGear();
    };

    list.addEventListener('change', e => {
      const inp = e.target.closest('.sheet-gear-name-input');
      if (inp) handleEdit(inp);
    });
    list.addEventListener('blur', e => {
      const ta = e.target.closest('.sheet-gear-desc-input');
      if (ta) handleEdit(ta);
    }, true); // useCapture so blur bubbles up

    list.addEventListener('click', e => {
      const rmBtn = e.target.closest('.sheet-gear-remove');
      if (!rmBtn) return;
      const idx = parseInt(rmBtn.dataset.row);
      if (isNaN(idx) || !Array.isArray(this.char.gear)) return;
      this.char.gear.splice(idx, 1);
      this._rerenderGear();
      this.saveGear();
      (document.querySelector('.sheet-gear-name-input') || $('#sheet-gear-add'))?.focus();
    });
  },

  // Grow textareas to fit their text so filled fields read like text. Each one
  // also gets a plain-text twin that only print shows, so long text prints whole
  // whatever the paper width.
  _autosize(els) {
    const fit = ta => {
      if (!ta.offsetParent) return;
      ta.style.height = 'auto';
      ta.style.height = (ta.scrollHeight + 2) + 'px';
    };
    els.forEach(ta => {
      fit(ta);
      document.fonts?.ready.then(() => fit(ta));
      if (ta._sheetAutosize) return;
      ta._sheetAutosize = true;
      const twin = document.createElement('div');
      twin.className = 'sheet-print-text';
      twin.setAttribute('aria-hidden', 'true');
      twin.textContent = ta.value;
      ta.after(twin);
      ta.addEventListener('input', () => {
        ta.classList.toggle('is-blank', !ta.value.trim());
        twin.textContent = ta.value;
        fit(ta);
      });
    });
  },

  // ── Wonder-as-gear picker ─────────────────────────────────────────────────
  // Opens the catalogue in the global modal; selecting a wonder appends it to
  // char.gear (NOT char.wonders), so it doesn't consume the Wonder background.
  async _openGearWonderPicker() {
    await Promise.all([ensureWondersLoaded(), _loadUserCustomWonders(), _loadChronicleCustom()]);
    $('#modal-title').textContent = 'Add Wonder to Gear';
    $('#modal-body').innerHTML = `
      <div class="gear-wonder-picker">
        <input type="search" class="form-input gear-wonder-search" placeholder="Search wonders by name, description, or book…" autocomplete="off" />
        <div class="gear-wonder-results-scroll">
          <div class="gear-wonder-results"></div>
        </div>
        <p class="gear-wonder-hint">Adding here records the wonder as gear only — it does not spend Wonder-background dots.</p>
      </div>`;
    // Hide confirm button; relabel Cancel → Close.
    const confirmBtn = $('#modal-confirm');
    if (confirmBtn) confirmBtn.style.display = 'none';
    const cancelBtn = document.querySelector('.modal-footer .btn-ghost');
    if (cancelBtn) cancelBtn.textContent = 'Close';
    $('#modal-overlay').style.display = 'flex';

    const body      = $('#modal-body');
    const searchInp = body.querySelector('.gear-wonder-search');
    const listEl    = body.querySelector('.gear-wonder-results');

    const renderList = () => {
      const q   = (searchInp.value || '').toLowerCase().trim();
      const all = getMergedWonders();
      const filtered = all.filter(w => {
        if (!q) return true;
        return (w.name || '').toLowerCase().includes(q)
            || (w.description || '').toLowerCase().includes(q)
            || (w.source_book || '').toLowerCase().includes(q);
      });
      if (!filtered.length) {
        listEl.innerHTML = '<div class="wonder-no-results">No wonders match your search.</div>';
        return;
      }
      listEl.innerHTML = filtered.map(w => {
        const cost = wonderStatText(w.background_cost) || '?';
        const src  = w._custom ? (w._customSource || 'Custom') : (w.source_book || '');
        const custBadge = w._custom ? `<span class="mf-custom-badge wonder-result-custom-badge">CUSTOM</span>` : '';
        return `<div class="wonder-result-item${w._custom ? ' wonder-result-custom' : ''}" data-wonder-name="${escHtml(w.name)}">
          <div class="wonder-result-main">
            <span class="wonder-result-name">${escHtml(w.name)}${custBadge}</span>
            <span class="wonder-result-src">${escHtml(src)}</span>
          </div>
          <span class="wonder-result-cost">${cost} pts</span>
        </div>`;
      }).join('');
    };
    renderList();
    searchInp.addEventListener('input', renderList);
    setTimeout(() => searchInp.focus(), 0);

    listEl.addEventListener('click', e => {
      const item = e.target.closest('.wonder-result-item[data-wonder-name]');
      if (!item) return;
      const name = item.dataset.wonderName;
      const entry = getMergedWonders().find(w => w.name === name);
      if (!entry) return;
      // Build a description body that includes book/page/cost for built-ins, or just description for customs.
      const descParts = [];
      if (entry.description) descParts.push(entry.description);
      const metaBits = [];
      if (!entry._custom && entry.source_book) metaBits.push(`${entry.source_book}${entry.source_page ? ' p.' + entry.source_page : ''}`);
      if (wonderStatText(entry.background_cost)) metaBits.push(`Cost ${wonderStatText(entry.background_cost)} pts`);
      if (wonderStatText(entry.arete))           metaBits.push(`Arete ${wonderStatText(entry.arete)}`);
      if (wonderStatText(entry.quintessence))    metaBits.push(`Quintessence ${wonderStatText(entry.quintessence)}`);
      if (metaBits.length) descParts.unshift(metaBits.join(' · '));
      if (!Array.isArray(this.char.gear)) this.char.gear = [];
      this.char.gear.push({ name, description: descParts.join('\n\n') });
      this._rerenderGear();
      this.saveGear();
      App.closeModal();
      toast(`"${name}" added to gear.`);
    });
  },

  _rerenderGear() {
    const band = document.querySelector('.sheet-gear-band');
    if (!band) return;
    const ro = !!this.sharedToken || !!this._stChronicleId;
    band.outerHTML = this.gearSection(this.char, ro);
    this._attachGearListeners();
  },

  // ── Persistence: bio fields, freeform description, weapons, gear ─────────
  async saveBio() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          age:       this.char.age || '',
          gender:    this.char.gender || '',
          pronouns:  this.char.pronouns || '',
          hair:      this.char.hair || '',
          eyes:      this.char.eyes || '',
          height:    this.char.height || '',
          weight:    this.char.weight || '',
          ethnicity: this.char.ethnicity || '',
        }),
      });
    } catch { /* silent */ }
  },

  async saveMotivation() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivation: this.char.motivation || '' }),
      });
    } catch { /* silent */ }
  },

  async saveDescriptionText() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: this.char.description || '' }),
      });
    } catch { /* silent */ }
  },

  async saveWeapons() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weapons: this.char.weapons || [] }),
      });
    } catch { /* silent */ }
  },

  async saveGear() {
    if (!this.char?.id) return;
    try {
      await fetch(`/api/characters/${this.char.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gear: this.char.gear || [] }),
      });
    } catch { /* silent */ }
  },

  // User + chronicle custom rotes shaped like /api/rotes rows (id, name, spheres_raw,
  // spheres_parsed, source) so the sheet picker and canCast() can treat them alike.
  _customRotesForPicker() {
    const shape = (r, id, badge) => {
      let sp = {};
      try { sp = typeof r.spheres === 'string' ? JSON.parse(r.spheres || '{}') : (r.spheres || {}); } catch { sp = {}; }
      const entries = Object.entries(sp).filter(([, v]) => v > 0);
      const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
      return {
        id, name: r.name || 'Custom rote',
        spheres_raw: entries.map(([k, v]) => `${cap(k)} ${v}`).join(', '),
        spheres_parsed: entries.map(([k, v]) => ({ required: true, alternatives: [{ sphere: k, min: v }] })),
        source: r.source || '', page: null, _customBadge: badge,
      };
    };
    const out = _getUserCustomRotes().map(r => shape(r, `custom-${r.id}`, 'Custom'));
    _getChronicleCustom().forEach(ch => (ch.rotes || []).forEach(r => out.push(shape(r, `chron-${ch.id}-${r.id}`, `Chronicle · ${ch.name}`))));
    return out;
  },

  async _fetchRotePickerResults() {
    const roteInput    = $('#rote-search-input');
    const roteChapter  = $('#rote-search-chapter');
    const roteCastable = $('#rote-castable-only');
    const roteResults  = $('#rote-search-results');
    if (!roteResults) return;

    const search   = roteInput?.value?.trim() || '';
    const chapter  = roteChapter?.value || '';
    const castOnly = roteCastable?.checked ?? false;
    const charSpheres = this.char?.spheres || {};

    const params = { limit: 40, page: 1 };
    if (search)  params.search = search;
    if (chapter) params.chapter = chapter;

    try {
      const r = await fetch('/api/rotes?' + new URLSearchParams(params));
      if (!r.ok) throw new Error();
      const data = await r.json();
      let rotes = data.rotes || [];

      // The player's own custom rotes and any chronicle-shared rotes sit at the top
      // of the results (they are not in /api/rotes). Hidden when a Grimoire chapter is selected.
      if (!chapter) {
        await Promise.all([_loadUserCustomRotes(), _loadChronicleCustom()]).catch(() => {});
        const q = search.toLowerCase();
        const customs = this._customRotesForPicker().filter(rt => !q || rt.name.toLowerCase().includes(q) || (rt.spheres_raw || '').toLowerCase().includes(q));
        rotes = [...customs, ...rotes];
      }

      if (castOnly) {
        rotes = rotes.filter(rt => canCast(rt, charSpheres));
      }

      rotes = rotes.slice(0, 20);

      if (!rotes.length) {
        roteResults.innerHTML = '<div class="sheet-rote-results-empty">No rotes found.</div>';
        return;
      }

      const knownIds = new Set((this.char.rotes || []).map(r => String(r.id)));
      roteResults.innerHTML = rotes.map(rt => {
        const known = knownIds.has(String(rt.id));
        return `<div class="sheet-rote-result-item${known ? ' already-known' : ''}"
          data-rote-id="${rt.id}" data-rote-name="${(rt.name||'').replace(/"/g,'&quot;')}"
          data-rote-spheres="${(rt.spheres_raw||'').replace(/"/g,'&quot;')}">
          <span class="sheet-rote-result-name">${escHtml(rt.name)}${rt._customBadge ? ` <span class="mf-custom-badge">${escHtml(rt._customBadge)}</span>` : ''}</span>
          <span class="sheet-rote-result-spheres">${escHtml(rt.spheres_raw || '')}</span>
          <span class="sheet-rote-result-source">${rt.source ? escHtml(rt.source) : ''}${rt.page ? ` · Grimoire p.${rt.page}` : ''}</span>
        </div>`;
      }).join('');

      // Attach click listeners
      $$('.sheet-rote-result-item:not(.already-known)', roteResults).forEach(item => {
        item.addEventListener('click', () => {
          const rawId   = item.dataset.roteId;
          const id      = /^\d+$/.test(rawId) ? parseInt(rawId) : rawId;
          const name    = item.dataset.roteName;
          const spheres = item.dataset.roteSpheres;
          this.addRote(id, name, spheres);
          // Re-render results to mark as known
          this._fetchRotePickerResults();
        });
      });
    } catch {
      roteResults.innerHTML = '<div class="sheet-rote-results-empty">Error loading rotes.</div>';
    }
  },

  editCharacter() {
    if (this.char) App.editCharacter(this.char.id);
  },

  // The Storyteller edits a player's sheet (or another's NPC) in their chronicle
  async stEdit(chronicleId) {
    const char = this.char; if (!char) return;
    try { const r = await fetch(`/api/chronicles/${chronicleId}`); if (r.ok) char._chronicleRules = (await r.json()).rules || {}; } catch { /* the sheet still opens */ }
    FreeEdit.open(char, { back: () => App.viewMemberCharacter(chronicleId, char.id) });
  },

  deleteCharacter() {
    if (this.char) App.confirmDelete(this.char.id, this.char.name);
  },

  exportPDF() {
    if (!this.char) return;
    window.location.href = `/api/export/pdf/${this.char.id}`;
  },

  exportFoundry() {
    if (!this.char) return;
    window.location.href = `/api/export/foundry/${this.char.id}`;
  },
};

/* ─── Merit/Flaw cost parser ─────────────────────────────────── */
// Converts any cost value into a sorted numeric array of valid options.
// Handles numbers, legacy arrays, and descriptive strings such as
// '1 or 3', '2-5', '3, 6, or 9', '2, 4, 6, 8, or 10', etc.
function parseCostOptions(cost) {
  if (typeof cost === 'number') return [cost];
  if (Array.isArray(cost))     return cost.map(Number);
  if (typeof cost === 'string') {
    const nums = cost.match(/\d+/g);
    if (!nums || nums.length === 0) return [1];
    const parsed = nums.map(Number);
    // Detect compact "X-Y" range notation (exactly 2 numbers, hyphen, no comma/or)
    if (parsed.length === 2 && cost.includes('-')
        && !cost.includes(',') && !cost.toLowerCase().includes('or')) {
      const [a, b] = parsed;
      if (b > a && b - a <= 15)
        return Array.from({ length: b - a + 1 }, (_, i) => a + i);
    }
    return parsed;
  }
  return [1];
}

/* ═══════════════════════════════════════════════════════════════
   CREATOR — Multi-step character creation wizard
   ═══════════════════════════════════════════════════════════════ */
const Creator = {
  step: 0,
  char: null,    // working character data
  editId: null,  // set if editing existing
  charType: 'awakened', // 'awakened' (Mage M20) | 'mortal' (Hunters Hunted II)
  // The server requires a name; a draft saved without one is stored under this.
  UNNAMED: 'Unnamed character',

  STEPS_AWAKENED: [
    { id: 'concept',    label: 'Concept & Identity', renderer: 'renderStep0' },
    { id: 'attributes', label: 'Attributes',         renderer: 'renderStep1' },
    { id: 'abilities',  label: 'Abilities',          renderer: 'renderStep2' },
    { id: 'advantages', label: 'Advantages',         renderer: 'renderStep3' },
    { id: 'focus',      label: 'Focus & Practice',   renderer: 'renderStep4' },
    { id: 'spheres',    label: 'Spheres',            renderer: 'renderStep5' },
    { id: 'finishing',  label: 'Finishing Touches',  renderer: 'renderStep6' },
  ],
  STEPS_MORTAL: [
    { id: 'concept',    label: 'Concept',              renderer: 'renderStep0Mortal' },
    { id: 'attributes', label: 'Attributes',           renderer: 'renderStep1Mortal' },
    { id: 'abilities',  label: 'Abilities',            renderer: 'renderStep2Mortal' },
    { id: 'advantages', label: 'Advantages & Virtues', renderer: 'renderStep3Mortal' },
    { id: 'finishing',  label: 'Finishing Touches',    renderer: 'renderStep4Mortal' },
  ],

  STEPS_SORCERER: [
    { id: 'concept',     label: 'Concept & Affiliation', renderer: 'renderStep0Sorcerer' },
    { id: 'attributes',  label: 'Attributes',            renderer: 'renderStep1Mortal' },
    { id: 'abilities',   label: 'Abilities',             renderer: 'renderStep2Mortal' },
    { id: 'backgrounds', label: 'Backgrounds',           renderer: 'renderStep3Sorcerer' },
    { id: 'numina',      label: 'Numina',                renderer: 'renderStep4Sorcerer' },
    { id: 'finishing',   label: 'Finishing Touches',     renderer: 'renderStep5Sorcerer' },
  ],

  // V20 vampires (js/vampire-creator.js), on the Sorcerer's pattern
  STEPS_VAMPIRE: [
    { id: 'concept',    label: 'Concept & Clan',    renderer: 'renderStep0Vampire' },
    { id: 'attributes', label: 'Attributes',        renderer: 'renderStep1Vampire' },
    { id: 'abilities',  label: 'Abilities',         renderer: 'renderStep2Vampire' },
    { id: 'advantages', label: 'Advantages',        renderer: 'renderStep3Vampire' },
    { id: 'finishing',  label: 'Finishing Touches', renderer: 'renderStep4Vampire' },
  ],
  renderStep0Vampire() { return VampireCreator.renderConcept(this); },
  renderStep1Vampire() { return VampireCreator.renderAttributes(this); },
  renderStep2Vampire() { return VampireCreator.renderAbilities(this); },
  renderStep3Vampire() { return VampireCreator.renderAdvantages(this); },
  renderStep4Vampire() { return VampireCreator.renderFinishing(this); },
  _isVampire() { return this.charType === 'vampire'; },

  _roman(n) { return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n - 1] || String(n); },

  // Active step list for the current charType. Use everywhere instead of STEPS_*.
  _steps() { return this[Kinds.type(this.charType).steps]; },
  // Mortal and Sorcerer share the HH II-style Attribute/Ability steps; the pools differ.
  _mortalLike()     { return this.charType === 'mortal' || this.charType === 'sorcerer'; },
  _mortalCreation() { return this.charType === 'sorcerer' ? SORCERER.CREATION : M20.CREATION_MORTAL; },
  _mortalCosts()    { return this.charType === 'sorcerer' ? SORCERER.FREEBIE_COSTS : M20.FREEBIE_COSTS_MORTAL; },
  _charTypeOf(t)    { return Kinds.typeOf(t); },
  // The Fallen are a fourth affiliation, not a fourth charType, so this reads the
  // working character rather than this.charType — which keeps re-editing a saved
  // Nephandus working, since `affiliation` round-trips through the server.
  _isNephandi()     { return this.char?.affiliation === 'Nephandi'; },

  defaultChar(charType = 'awakened') {
    if (charType === 'vampire') return VampireCreator.defaultChar();
    const base = {
      name: '', player: '', chronicle: '', concept: '',
      gender: '', pronouns: '', motivation: '', description: '',
      character_type: charType,
      affiliation: 'Traditions', tradition: '', faction: '',
      essence: '', nature: '', demeanor: '',
      // Attributes
      strength: 1, dexterity: 1, stamina: 1,
      charisma: 1, manipulation: 1, appearance: 1,
      perception: 1, intelligence: 1, wits: 1,
      // Abilities
      talents: {}, skills: {}, knowledges: {},
      // Advantages
      backgrounds: {},
      wonders: [],   // array of { name, background_cost } — multi-instance Wonder background
      // Merits & Flaws
      merits: {}, flaws: {}, merit_labels: {},
      // Spheres
      spheres: {}, affinity_sphere: '', affinity_sphere_2: '',
      // Stats
      arete: 1, willpower: 5, quintessence: 0, paradox: 0,
      // Focus
      paradigm: '', practice: '', practices: [], instruments: [],
      resonance: [{ description: '', flavor: '', rating: 1 }],
      // Prism of Focus (focus_mode '' = resolve from chronicle / user default on first render)
      focus_mode: '', tenets: {}, paradigm_preset: '', practice_ratings: {}, practice_specialties: {},
      // Meta
      freebie_spent: {}, description: '', notes: '',
      attr_priority: ['Physical', 'Social', 'Mental'],
      ability_priority: ['Talents', 'Skills', 'Knowledges'],
      specialties: {},
      custom_ability_names: {},
      customArchetypes: [],
      // Mortal-only — always present so server round-trip is consistent
      virtues: charType === 'mortal' ? { conscience: 1, self_control: 1, courage: 1 } : {},
      humanity: charType === 'mortal' ? 2 : 0,
      numina:   {}, // mortal-only Numina paths { pathId: rating }
      // Nephandi — only meaningful when affiliation === 'Nephandi', but always
      // present so the server round-trip is consistent (see server/nephandi.js)
      nephandi_origin: '', nephandi_prior_affiliation: '', nephandi_prior_faction: '',
      pact_rating: 0,
    };
    if (charType === 'mortal') {
      base.affiliation = '';   // mortals have no Tradition affiliation
      base.willpower = 1;       // mortals derive WP from Courage (1 by default)
      base.arete = 0;           // mortals have no Arete/Spheres
    }
    if (charType === 'sorcerer') {
      // M20 Sorcerer: affiliation = Sorcerer Affiliation id, faction = Ascension War alignment
      base.affiliation = ''; base.faction = ''; base.willpower = SORCERER.CREATION.startWillpower; base.arete = 0;
      base.numina_style = ''; base.numina_secondary = ''; base.casting_attribute = ''; base.affinity_path = '';
      base.rituals = []; base.artifacts = [];
    }
    return base;
  },

  init(opts = {}) {
    this._bindOnce();
    this._newSession();
    this._baseline = null; this._missingFor = null; this._restoreOffer = null;
    this.step = 0;
    this.charType = this._charTypeOf(opts.charType);
    this._lockedBaselines = null;
    this.char = this.defaultChar(this.charType);
    // The Fallen are Awakened characters with affiliation 'Nephandi'; the sect
    // goes in `tradition`, so the affiliation has to be seeded before Step 0.
    if (opts.affiliation === 'Nephandi') {
      this.char.affiliation = 'Nephandi';
      this.char.tradition = '';
      this.char.nephandi_origin = '';
      this.char.nephandi_prior_affiliation = '';
      this.char.nephandi_prior_faction = '';
      this.char.pact_rating = 0;
    }
    if (this.charType === 'vampire') {
      if (opts.name) this.char.name = opts.name;
      if (opts.clan) VampireCreator.setClan(this.char.vampire, opts.clan);
      // A Storyteller's NPC: in a chronicle, or in their own library
      if (opts.npc) {
        this.char.is_npc = 1;
        if (opts.npc.chronicleId) { this.char.npc_chronicle_id = opts.npc.chronicleId; this.char.linked_chronicle_name = opts.npc.chronicleName || ''; }
      }
    }
    this.editId = null;
    this._renderSidebarSteps();
    this.renderStep();
    this.updateSidebar();
    this.updateFreebieDisplay();
    this._baseline = this._snap();
    this._checkRestore();
    this._renderAlerts();
  },

  // Start linked to the chronicle chosen in step 0 ({ code, chron }): its
  // rules apply from the first step, and options it doesn't allow are hidden
  joinAtStart({ code, chron }) {
    const c = this.char;
    c._join_code = code;
    c.chronicle_id = chron.id;
    c.linked_chronicle_name = chron.name;
    if (!c.chronicle) c.chronicle = chron.name;
    c._chronicleRules = chron.rules || {};
    c._worldRules = chron.world_rules || null;
    this._lockedBaselines = null;
    if (this.charType !== 'vampire') PrismUI.applyChronicleMode(c, this);
    if (this.charType === 'sorcerer') SorcererUI.applyChronicleRules(c, this);
    this.renderStep();
    this.updateSidebar();
    this.updateFreebieDisplay();
    this._baseline = this._snap();
    showChronicleWelcomeModal(chron.name, c._chronicleRules);
  },

  // The corrupted skin (css/nephandi.css) is scoped to .nephandi-skin, which
  // overrides the palette custom properties for its subtree only — no global
  // token is touched, so every other page keeps the house style.
  _applySkin() {
    const page = document.getElementById('page-creator');
    page?.classList.toggle('nephandi-skin', this._isNephandi());
    // A vampire wears the vampire theme, with its clan's accent on the rules
    page?.classList.toggle('vampire-skin', this._isVampire());
    if (this._isVampire()) page?.style.setProperty('--clan-accent', VampireUI.accent(this.char?.vampire?.clan));
    else page?.style.removeProperty('--clan-accent');
    // In a chronicle: what it doesn't allow isn't offered (style.css hides it)
    document.getElementById('page-creator')?.classList.toggle('chron-strict', !!this.char?._chronicleRules);
  },

  // Render sidebar step list dynamically based on the current charType.
  _renderSidebarSteps() {
    const ol = document.getElementById('step-list');
    if (!ol) return;
    ol.innerHTML = this._steps().map((s, i) => `
      <li class="step-item" data-step="${i}">
        <span class="step-num">${this._roman(i + 1)}</span>
        <span class="step-label">${s.label}</span>
      </li>`).join('');
    // "3 / 7" counter for the phone stepper bar (hidden on desktop by CSS).
    if (!document.getElementById('step-progress')) {
      const prog = document.createElement('div');
      prog.id = 'step-progress';
      prog.className = 'step-progress';
      ol.insertAdjacentElement('afterend', prog);
    }
    // Update the sidebar ref tag too
    const ref = document.querySelector('.creator-sidebar .sidebar-ref');
    if (ref) ref.textContent = Kinds.path(this._isNephandi() ? 'nephandi' : this.charType).ref;
    // The step-list click handler is bound globally on DOMContentLoaded and uses
    // event delegation on the <ol>, so it still works after this innerHTML swap.
  },

  loadCharacter(char) {
    this._bindOnce();
    this._newSession();
    this._baseline = null; this._missingFor = null; this._restoreOffer = null;
    this.step = 0;
    this.charType = this._charTypeOf(char.character_type);
    this._lockedBaselines = null;
    if (this.charType === 'vampire') {
      this.char = VampireCreator.fromSaved(char);
      this.editId = char.id || null;
      this._legacyPoolSnapshot = null;
      this._renderSidebarSteps();
      this.renderStep();
      this.updateSidebar();
      this.updateFreebieDisplay();
      this._baseline = this._snap();
      this._checkRestore();
      this._renderAlerts();
      return;
    }
    this.char = {
      ...this.defaultChar(this.charType),
      ...char,
      character_type: this.charType,
      instruments: Array.isArray(char.instruments) ? char.instruments : [],
      // Derive in-memory practices array from stored comma-separated practice string
      practices: Array.isArray(char.practices) && char.practices.length
        ? char.practices
        : (char.practice || '').split(',').map(s => s.trim()).filter(Boolean),
      // Migrate old {level, name} format → {name, background_cost}
      // background_cost is looked up from catalogue (or stored directly if already migrated)
      wonders: Array.isArray(char.wonders) ? char.wonders.map(w => ({
        name: w.name || '',
        background_cost: w.background_cost !== undefined ? w.background_cost : null,
      })) : [],
      attr_priority: Array.isArray(char.attr_priority) && char.attr_priority.length === 3
        ? char.attr_priority : ['Physical', 'Social', 'Mental'],
      ability_priority: Array.isArray(char.ability_priority) && char.ability_priority.length === 3
        ? char.ability_priority : ['Talents', 'Skills', 'Knowledges'],
    };
    // Ensure c.backgrounds.wonder stays in sync with the wonders array
    this._syncWonderBackground();
    this.editId = char.id;
    // A draft saved before it had a name carries a placeholder; show it blank.
    if (this.char.is_draft && this.char.name === this.UNNAMED) this.char.name = '';
    if (!this.char.custom_ability_names) this.char.custom_ability_names = {};
    PrismUI.ensure(this.char);
    // Ensure numina is always a plain object (server returns parsed JSON; arrays/null would break dot writes)
    if (!this.char.numina || typeof this.char.numina !== 'object' || Array.isArray(this.char.numina)) {
      this.char.numina = {};
    }
    // Resonance migration: ensure valid array with at least one entry
    if (!Array.isArray(this.char.resonance) || this.char.resonance.length === 0) {
      this.char.resonance = [{ description: '', flavor: '', rating: 1 }];
    } else {
      this.char.resonance = this.char.resonance.map(r => ({
        description: r.description || '',
        flavor:      r.flavor      || '',
        rating:      r.rating      || 1,
      }));
    }
    this._renderSidebarSteps();
    this.renderStep();
    this.updateSidebar();
    // Finalized characters: restore saved creation_baselines so XP spending on traits
    // never inflates the freebie cost retroactively.
    // Drafts: leave null — updateFreebieDisplay() recomputes baselines on every
    // change during steps 1-5, so new dots always stay inside the allocation pool.
    if (this.char.creation_baselines && !this.char.is_draft) {
      this._lockedBaselines = this.char.creation_baselines;
    } else {
      this._lockedBaselines = null;
    }
    // For finalized characters with no saved baselines (pre-freebie-tracking era):
    // snapshot their load-time trait totals so _lockBaselines() can expand the
    // creation pools to cover existing dots without growing as new dots are added.
    if (!this.char.creation_baselines && !this.char.is_draft) {
      this._legacyPoolSnapshot = this._computeLegacyPoolSnapshot();
    } else {
      this._legacyPoolSnapshot = null;
    }
    this.updateFreebieDisplay();
    this._baseline = this._snap();
    this._checkRestore();
    this._renderAlerts();
  },

  // Computes the allocation pool sizes needed to cover all current trait values
  // for a character that was finalized before creation_baselines were introduced.
  // Called once at load time; result stored in this._legacyPoolSnapshot.
  _computeLegacyPoolSnapshot() {
    const c = this.char;
    const attrPri = c.attr_priority || ['Physical','Social','Mental'];
    const abilPri = c.ability_priority || ['Talents','Skills','Knowledges'];
    const grpMap  = { Physical:['strength','dexterity','stamina'], Social:['charisma','manipulation','appearance'], Mental:['perception','intelligence','wits'] };
    const abilDef = {
      Talents:    { key:'talents',    data:M20.TALENTS,    sec:M20.SECONDARY_TALENTS },
      Skills:     { key:'skills',     data:M20.SKILLS,     sec:M20.SECONDARY_SKILLS },
      Knowledges: { key:'knowledges', data:M20.KNOWLEDGES, sec:M20.SECONDARY_KNOWLEDGES },
    };

    const attrAllocs = {};
    ['Physical','Social','Mental'].forEach((grp, i) => {
      const normal  = [7,5,3][attrPri.indexOf(grp)] ?? 0;
      const rawUsed = grpMap[grp].reduce((s, id) => s + Math.max(0, (c[id]||1) - 1), 0);
      attrAllocs[grp] = Math.max(normal, rawUsed);
    });

    const abilAllocs = {};
    ['Talents','Skills','Knowledges'].forEach(cat => {
      const { key, data, sec } = abilDef[cat];
      const normal   = [13,9,5][abilPri.indexOf(cat)] ?? 0;
      const custIds  = Object.keys(c.custom_ability_names || {}).filter(id => c[key]?.[id] !== undefined);
      const chronIds = (this.effectiveCustomAbilities?.(key) || []).map(a => a.id);
      const allIds   = [...data.map(a=>a.id), ...sec.map(a=>a.id).filter(id=>c[key]?.[id]!==undefined), ...custIds, ...chronIds];
      const rawUsed  = allIds.reduce((s, id) => s + (c[key]?.[id] || 0), 0);
      abilAllocs[cat] = Math.max(normal, rawUsed);
    });

    const bgAff = c.affiliation || 'Traditions';
    const chronBgs = (c._chronicleRules?.customBackgrounds || []).filter(b => b.name)
      .map(b => ({ id: b.id, doubleCost: false }));
    const allBgs = [...filteredBackgrounds(bgAff), ...chronBgs];
    const rawBgUsed = allBgs.reduce((s, bg) => s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1), 0);
    const bgPool = Math.max(M20.CREATION.backgroundDots, rawBgUsed);

    const rawSphUsed = M20.SPHERES.reduce((s, sph) => s + (c.spheres?.[sph.id] || 0), 0);
    const sphPool = Math.max(M20.CREATION.sphereDots, rawSphUsed);

    return { attrAllocs, abilAllocs, bgPool, sphPool };
  },

  // ── Faction emblem watermark in the builder frame ──────────────────────────
  // /emblems/<slug>.svg, .png or .webp per Tradition / Convention / Craft; falls back to
  // the group emblem (traditions, technocracy, disparates) and, for Sorcerers, sorcerer-<affiliation>
  // then sorcerer. Drop a file with the right name into app/public/emblems to replace any of them.
  emblemSlug(name) { return String(name || '').replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); },
  emblemCandidates() {
    const c = this.char || {};
    if (this.charType === 'mortal' || c.character_type === 'mortal') return [];
    if (this.charType === 'sorcerer' || c.character_type === 'sorcerer') return c.affiliation ? [`sorcerer-${c.affiliation}`, 'sorcerer'] : [];
    if (!c.tradition) return c.affiliation === 'Nephandi' ? ['nephandi'] : [];
    return [this.emblemSlug(c.tradition), { Traditions: 'traditions', Technocracy: 'technocracy', Disparates: 'disparates', Nephandi: 'nephandi' }[c.affiliation]].filter(Boolean);
  },
  updateEmblem() {
    const frame = document.querySelector('.creator-content');
    if (!frame) return;
    const cands = this.emblemCandidates();
    const key = cands.join('|');
    if (frame.dataset.emblemKey === key) return;
    frame.dataset.emblemKey = key;
    if (!cands.length) { frame.style.removeProperty('--emblem'); frame.classList.remove('has-emblem'); return; }
    // For each candidate name try .svg, .png, .webp, .jpg before falling back to the next name.
    const exts = ['svg', 'png', 'webp', 'jpg'];
    const tryNext = (i, e) => {
      if (i >= cands.length) { frame.style.removeProperty('--emblem'); frame.classList.remove('has-emblem'); return; }
      if (e >= exts.length) return tryNext(i + 1, 0);
      const url = `/emblems/${cands[i]}.${exts[e]}`;
      const img = new Image();
      img.onload = () => { if (frame.dataset.emblemKey !== key) return; frame.style.setProperty('--emblem', `url("${url}")`); frame.classList.add('has-emblem'); };
      img.onerror = () => tryNext(i, e + 1);
      img.src = url;
    };
    tryNext(0, 0);
  },

  renderStep(opts = {}) {
    // Scroll to top of page when switching steps, but allow callers (e.g. a
    // dot click inside the current step) to opt out to preserve the user's
    // scroll position.
    if (opts.scroll !== false) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // Replace the element with a fresh clone to clear any stacked event listeners
    // from previous renders — otherwise delegated handlers accumulate and fire
    // multiple times, causing toggles to cancel each other out.
    // Renderers may fill in defaults on the character; that is not an edit, so
    // a clean character stays clean across the render.
    const wasClean = this._baseline != null && !this.isDirty();
    const old = $('#step-content');
    const content = old.cloneNode(false);
    old.parentNode.replaceChild(content, old);
    const steps = this._steps();
    const idx = Math.max(0, Math.min(this.step, steps.length - 1));
    this.step = idx;  // clamp in case charType change shortened the list
    const desc = steps[idx];
    const rendererName = desc?.renderer || `renderStep${this.step}`;
    const renderer = this[rendererName];
    if (typeof renderer === 'function') {
      content.innerHTML = renderer.call(this);
    } else {
      // Fallback during partial rollout (mortal renderers not yet implemented)
      content.innerHTML = `<div class="step-stub">
        <h2 style="color:var(--gold-mid)">${escHtml(desc.label)}</h2>
        <p style="color:var(--text-faint)">This step of the mortal builder is still under construction. Phase 1 is rolling out incrementally — check back soon.</p>
        <p style="color:var(--text-faint);font-size:0.85rem">In the meantime, you can save a draft and return to the dashboard.</p>
      </div>`;
    }
    this._applySkin();
    this.attachStepListeners();
    this.updateNav();
    this.updateSidebar();
    if (this._missingFor !== this.step) this._missingFor = null;
    this._renderAlerts();
    if (wasClean) this._baseline = this._snap();
    else { this._autosave(); this._scheduleServerSave(400); }
    this._renderSaveStatus();
  },

  updateNav() {
    const back = $('#btn-back');
    const next = $('#btn-next');
    const save = $('#btn-save');
    back.style.visibility = this.step > 0 ? 'visible' : 'hidden';
    const onLast = this.step === this._steps().length - 1;
    const complete = this.isCharacterComplete();
    next.textContent = onLast ? 'Finalize Character' : 'Next →';
    // Finalize waits for every required item; the checklist above the step
    // says what is still missing.
    next.disabled = onLast && !complete;
    next.title = next.disabled ? 'Finish the steps listed at the top of this page first' : '';
    if (save) {
      // Drafts save themselves (see _scheduleServerSave), so this button is
      // only Finalize: shown once every step is done, before the last step
      // (where Next already finalizes).
      const fin = complete && !onLast;
      save.hidden = !fin;
      save.textContent = 'Finalize';
      save.className = 'btn-secondary';
      save.onclick = () => this.showFinalizeModal();
    }
    this._renderSaveStatus();
  },

  // Returns array of outstanding requirement strings for a given step index
  getStepIncomplete(step) {
    const c = this.char;
    const issues = [];
    if (this.charType === 'sorcerer') return SorcererUI.stepIssues(this, step);
    if (this.charType === 'vampire') return VampireCreator.stepIssues(this, step);
    // ── Mortal flow validation (5 steps) ──────────────────────────────────
    if (this.charType === 'mortal') {
      if (step === 0) {
        if (!c.name?.trim())    issues.push('Enter a name');
        if (!c.concept?.trim()) issues.push('Choose or write a Concept');
        if (!c.nature)          issues.push('Choose a Nature');
        if (!c.demeanor)        issues.push('Choose a Demeanor');
      } else if (step === 1) {
        const pri = c.attr_priority || ['Physical','Social','Mental'];
        const pools = M20.CREATION_MORTAL.attrPoints;
        const ranks = ['primary','secondary','tertiary'];
        const groups = { Physical:['strength','dexterity','stamina'], Social:['charisma','manipulation','appearance'], Mental:['perception','intelligence','wits'] };
        pri.forEach((cat, i) => {
          const used = groups[cat].reduce((s, id) => s + Math.max(0, (c[id] || 1) - 1), 0);
          const rem = Math.max(0, pools[ranks[i]] - used);
          if (rem > 0) issues.push(`${rem} Attribute point${rem !== 1 ? 's' : ''} left in ${cat}`);
        });
      } else if (step === 2) {
        const pri = c.ability_priority || ['Talents','Skills','Knowledges'];
        const pools = M20.CREATION_MORTAL.abilityPoints;
        const ranks = ['primary','secondary','tertiary'];
        const keyMap = { Talents: 'talents', Skills: 'skills', Knowledges: 'knowledges' };
        pri.forEach((cat, i) => {
          const used = Object.values(c[keyMap[cat]] || {}).reduce((s, v) => s + (v || 0), 0);
          const rem = Math.max(0, pools[ranks[i]] - used);
          if (rem > 0) issues.push(`${rem} Ability point${rem !== 1 ? 's' : ''} left in ${cat}`);
        });
      } else if (step === 3) {
        const bgs = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id));
        const used = bgs.reduce((s, b) => s + (c.backgrounds?.[b.id] || 0), 0);
        const remBg = Math.max(0, M20.CREATION_MORTAL.backgroundDots - used);
        if (remBg > 0) issues.push(`${remBg} Background dot${remBg !== 1 ? 's' : ''} left to spend`);
        const v = c.virtues || { conscience: 1, self_control: 1, courage: 1 };
        const virtueExtra = (v.conscience - 1) + (v.self_control - 1) + (v.courage - 1);
        const remV = Math.max(0, M20.CREATION_MORTAL.virtuePoints - virtueExtra);
        if (remV > 0) issues.push(`${remV} Virtue dot${remV !== 1 ? 's' : ''} left to spend`);
      }
      return issues;
    }
    // ── Awakened flow (existing 7-step rules) ────────────────────────────
    if (step === 0) {
      const fallen = this._isNephandi();
      if (!c.name?.trim())    issues.push('Enter a name');
      if (!c.concept?.trim()) issues.push('Choose or write a Concept');
      if (fallen) {
        if (!c.nephandi_origin) issues.push('Choose how your mage Fell');
        if (!c.tradition)       issues.push('Choose a Nephandic sect');
        // Barabbi keep the faction they betrayed; the other two never had one.
        if (c.nephandi_origin === 'barabbi' && !c.nephandi_prior_faction) {
          issues.push('Choose the faction they betrayed');
        }
      } else if (!c.tradition) issues.push('Choose an Affiliation and Tradition');
      if (!c.essence)         issues.push(fallen ? 'Choose an Abyssal Essence' : 'Choose an Essence');
      if (!c.nature)          issues.push('Choose a Nature');
      if (!c.demeanor)        issues.push('Choose a Demeanor');
    } else if (step === 1) {
      const pri   = c.attr_priority || ['Physical', 'Social', 'Mental'];
      const alloc = M20.CREATION.attrPoints;
      const ranks = ['primary', 'secondary', 'tertiary'];
      const lb1   = this._lockedBaselines;
      pri.forEach((cat, i) => {
        const attrs   = M20.ATTRIBUTES[cat.toLowerCase()] || [];
        const rawUsed = attrs.reduce((s, a) => s + Math.max(0, (c[a.id] || 1) - 1), 0);
        const bonus   = attrs.reduce((s, a) => s + (lb1?.bonusAttrs?.[a.id] || 0), 0);
        const used    = Math.max(0, rawUsed - bonus);
        const rem     = Math.max(0, alloc[ranks[i]] - used);
        if (rem > 0) issues.push(`${rem} Attribute point${rem !== 1 ? 's' : ''} left in ${cat}`);
      });
    } else if (step === 2) {
      const pri     = c.ability_priority || ['Talents', 'Skills', 'Knowledges'];
      const alloc   = M20.CREATION.abilityPoints;
      const keyMap  = { Talents: 'talents', Skills: 'skills', Knowledges: 'knowledges' };
      const dataMap = { Talents: M20.TALENTS, Skills: M20.SKILLS, Knowledges: M20.KNOWLEDGES };
      const secMap  = { Talents: M20.SECONDARY_TALENTS, Skills: M20.SECONDARY_SKILLS, Knowledges: M20.SECONDARY_KNOWLEDGES };
      const ranks   = ['primary', 'secondary', 'tertiary'];
      const lb2     = this._lockedBaselines;
      pri.forEach((cat, i) => {
        const key    = keyMap[cat];
        const data   = dataMap[cat] || [];
        const secAll = secMap[cat]  || [];
        const custIds = Object.keys(c.custom_ability_names || {}).filter(id => c[key]?.[id] !== undefined);
        const chronAbils2 = this.effectiveCustomAbilities(key);
        const rawUsed = data.reduce((s, a) => s + (c[key]?.[a.id] || 0), 0)
          + secAll.filter(a => c[key]?.[a.id] !== undefined).reduce((s, a) => s + (c[key][a.id] || 0), 0)
          + custIds.reduce((s, id) => s + (c[key][id] || 0), 0)
          + chronAbils2.reduce((s, a) => s + (c[key]?.[a.id] || 0), 0);
        const allIds = [...data.map(a => a.id), ...secAll.filter(a => c[key]?.[a.id] !== undefined).map(a => a.id), ...custIds, ...chronAbils2.map(a => a.id)];
        const bonus  = allIds.reduce((s, id) => s + (lb2?.bonusAbilities?.[id] || 0), 0);
        const used   = Math.max(0, rawUsed - bonus);
        const rem    = Math.max(0, alloc[ranks[i]] - used);
        if (rem > 0) issues.push(`${rem} Ability point${rem !== 1 ? 's' : ''} left in ${cat}`);
      });
    } else if (step === 3) {
      const aff  = c.affiliation || 'Traditions';
      const chronBgsSidebar = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name)
        .map(bg => ({ id: bg.id, doubleCost: false }));
      const allBgsSidebar = [...filteredBackgrounds(aff), ...chronBgsSidebar];
      const lb3 = this._lockedBaselines;
      const rawUsed = allBgsSidebar.reduce((s, bg) => s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1), 0);
      const bonus   = allBgsSidebar.reduce((s, bg) => s + (lb3?.bonusBgs?.[bg.id] || 0), 0);
      const used    = Math.max(0, rawUsed - bonus);
      const rem  = Math.max(0, M20.CREATION.backgroundDots - used);
      if (rem > 0) issues.push(`${rem} Background dot${rem !== 1 ? 's' : ''} left to spend`);
    } else if (step === 4) {
      if (PrismUI.isPrism(c)) {
        issues.push(...PrismUI.issues(c).errors);
      } else {
        if (!c.paradigm?.trim()) issues.push('Choose a Paradigm');
        if (!(c.practices?.length)) issues.push('Choose at least one Practice');
      }
    } else if (step === 5) {
      const lb5 = this._lockedBaselines;
      const rawSph  = Object.values(c.spheres).reduce((s, v) => s + v, 0);
      const bonusSph = M20.SPHERES.reduce((s, sph) => s + (lb5?.bonusSpheres?.[sph.id] || 0), 0);
      const used = Math.max(0, rawSph - bonusSph);
      const rem  = Math.max(0, M20.CREATION.sphereDots - used);
      if (rem > 0) issues.push(`${rem} Sphere dot${rem !== 1 ? 's' : ''} left to spend`);
    } else if (step === 6) {
      // Advisory only — isCharacterComplete() skips the Finishing step, so this
      // surfaces in the sidebar without blocking finalisation.
      const bad = this.pactSpendIllegal?.();
      if (bad) issues.push(`${bad.over} pact point${bad.over !== 1 ? 's' : ''} spent on Arete or Spheres`);
    }
    return issues;
  },

  // True when all required fields across all steps are filled
  isCharacterComplete() {
    const last = this._steps().length - 1; // skip the final Finishing step in the check
    for (let s = 0; s < last; s++) {
      if (this.getStepIncomplete(s).length > 0) return false;
    }
    return true;
  },

  // Everything still missing before the character can be finalized, grouped by
  // step: [{ step, label, issues }]. The Finishing step is advisory only.
  missingByStep() {
    const steps = this._steps();
    const out = [];
    for (let s = 0; s < steps.length - 1; s++) {
      const issues = this.getStepIncomplete(s);
      if (issues.length) out.push({ step: s, label: steps[s].label, issues });
    }
    return out;
  },

  /* ── Alerts above the step: what's missing, finalize checklist, restore ── */
  // #creator-alerts sits outside #step-content, so it survives the re-render a
  // dot click causes and can be refreshed live while the user fixes things.
  _alertsEl() {
    let el = document.getElementById('creator-alerts');
    if (!el) {
      const content = document.getElementById('step-content');
      if (!content) return null;
      el = document.createElement('div');
      el.id = 'creator-alerts';
      el.className = 'cr-alerts';
      content.parentNode.insertBefore(el, content);
    }
    return el;
  },

  _renderAlerts() {
    const host = this._alertsEl();
    if (!host) return;
    const parts = [];
    if (this._restoreOffer) {
      const r = this._restoreOffer;
      const when = new Date(r.savedAt);
      const whenTxt = isNaN(when) ? 'earlier' : when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      parts.push(`
        <div class="cr-restore" role="region" aria-label="Unsaved changes found">
          <div class="cr-restore-text"><strong>Unsaved changes found.</strong> This device kept a copy of ${r.char?.name?.trim() ? `<em>${escHtml(r.char.name.trim())}</em>` : 'this character'} from ${escHtml(whenTxt)} that was never saved.</div>
          <div class="cr-restore-actions">
            <button type="button" class="btn-primary cr-restore-yes">Restore</button>
            <button type="button" class="btn-ghost cr-restore-no">Discard</button>
          </div>
        </div>`);
    }
    const last = this._steps().length - 1;
    if (this.step === last) {
      const missing = this.missingByStep();
      parts.push(missing.length ? `
        <div class="cr-missing cr-finalize-list" role="region" aria-labelledby="cr-fin-title">
          <h3 class="cr-missing-title" id="cr-fin-title">Before you can finalize</h3>
          <p class="cr-missing-sub">Finalizing locks in creation. Finish these first, or come back later: the draft is saved as you go.</p>
          ${missing.map(m => `
            <div class="cr-missing-group">
              <button type="button" class="cr-missing-goto" data-goto-step="${m.step}">Step ${this._roman(m.step + 1)} · ${m.label}</button>
              <ul class="cr-missing-list">${m.issues.map(i => `<li>${escHtml(i)}</li>`).join('')}</ul>
            </div>`).join('')}
        </div>` : `
        <div class="cr-ready" role="status"><span class="cr-ready-mark" aria-hidden="true">✓</span> Every step is complete. Spend any freebies you want, then finalize.</div>`);
    } else if (this._missingFor === this.step) {
      const issues = this.getStepIncomplete(this.step);
      const n = this._roman(this.step + 1);
      parts.push(issues.length ? `
        <div class="cr-missing" role="region" aria-labelledby="cr-missing-title" tabindex="-1">
          <h3 class="cr-missing-title" id="cr-missing-title">Step ${n} isn't finished</h3>
          <ul class="cr-missing-list">${issues.map(i => `<li>${escHtml(i)}</li>`).join('')}</ul>
          <p class="cr-missing-sub">You can carry on and come back later; the draft is saved as it is.</p>
          <div class="cr-missing-actions">
            <button type="button" class="btn-primary cr-missing-continue">Continue anyway →</button>
            <button type="button" class="btn-ghost cr-missing-dismiss">Keep editing</button>
          </div>
        </div>` : `
        <div class="cr-ready" role="status" tabindex="-1"><span class="cr-ready-mark" aria-hidden="true">✓</span> Step ${n} is complete.
          <button type="button" class="btn-secondary btn-sm cr-missing-continue">Next step →</button></div>`);
    }
    // Unchanged content is left alone so a live refresh never steals focus.
    const html = parts.join('');
    if (host._html !== html) { host.innerHTML = html; host._html = html; }
    host.hidden = parts.length === 0;
    if (!host._bound) {
      host._bound = true;
      host.addEventListener('click', e => {
        if (e.target.closest('.cr-missing-continue')) { this._advance(); return; }
        if (e.target.closest('.cr-missing-dismiss')) { this._missingFor = null; this._renderAlerts(); return; }
        const go = e.target.closest('[data-goto-step]');
        if (go) { this.goToStep(parseInt(go.dataset.gotoStep, 10)); return; }
        if (e.target.closest('.cr-restore-yes')) { this._applyRestore(); return; }
        if (e.target.closest('.cr-restore-no')) { this._discardRestore(); return; }
      });
    }
  },

  /* ── Search box for long pick-lists (archetypes, instruments, backgrounds) ── */
  // Filters rows in place (no re-render, so typing keeps focus); the query is
  // remembered per list so a dot click that re-renders the step keeps it.
  _listSearchHTML(key, target, items, label) {
    const q = (this._listQuery || {})[key] || '';
    return `<div class="cr-search" data-search-key="${key}" data-search-target="${target}" data-search-items="${items}">
      <input type="search" class="form-input cr-search-input" placeholder="Search ${label}…" aria-label="Search ${label}" value="${escHtml(q)}" autocomplete="off" spellcheck="false">
      <span class="cr-search-count" aria-live="polite"></span>
    </div>`;
  },
  _attachListSearch(content) {
    content.querySelectorAll('.cr-search').forEach(box => {
      const inp = box.querySelector('.cr-search-input');
      const count = box.querySelector('.cr-search-count');
      const apply = () => {
        if (!this._listQuery) this._listQuery = {};
        this._listQuery[box.dataset.searchKey] = inp.value;
        const host = content.querySelector(box.dataset.searchTarget);
        if (!host) return;
        const q = inp.value.trim().toLowerCase();
        const rows = [...host.querySelectorAll(box.dataset.searchItems)];
        let shown = 0;
        rows.forEach(r => {
          const tips = [r, ...r.querySelectorAll('[data-tip]')].map(e => e.dataset?.tip || '').join(' ');
          const hit = !q || `${r.textContent} ${tips}`.toLowerCase().includes(q);
          r.classList.toggle('cr-search-hidden', !hit);
          if (hit) shown++;
        });
        count.textContent = q ? `${shown} of ${rows.length}` : '';
        let empty = host.nextElementSibling?.classList.contains('cr-search-empty') ? host.nextElementSibling : null;
        if (q && !shown) {
          if (!empty) { empty = document.createElement('p'); empty.className = 'cr-search-empty'; host.insertAdjacentElement('afterend', empty); }
          empty.textContent = `Nothing matches “${inp.value.trim()}”.`;
        } else if (empty) empty.remove();
      };
      inp.addEventListener('input', apply);
      inp.addEventListener('keydown', e => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); inp.value = ''; apply(); } });
      apply();
    });
  },

  // Jump to a step (sidebar, finalize checklist) with a history entry.
  goToStep(s) {
    if (isNaN(s) || s === this.step) return;
    const steps = this._steps();
    if (this.step === steps.length - 1) this._lockedBaselines = null;
    this.step = Math.max(0, Math.min(s, steps.length - 1));
    if (this.step === steps.length - 1) this._lockBaselines();
    this.renderStep();
    const stepState = { page: 'creator', step: this.step };
    if (this.editId) stepState.charId = this.editId;
    history.pushState(stepState, '', typeof Router !== 'undefined' && Router.pathFor ? (Router.pathFor(stepState) ?? location.pathname) : location.pathname);
  },

  /* ── Unsaved changes: snapshot, local autosave, leave guard ────────────── */
  // Transient keys (_chronicleRules etc.) are not the user's edits.
  _snap() {
    try { return JSON.stringify(this.char, (k, v) => (k && k[0] === '_' && k !== '_join_code') ? undefined : v); }
    catch { return ''; }
  },
  isDirty() { return !!this.char && this._baseline != null && this._snap() !== this._baseline; },
  _markClean() { this._baseline = this._snap(); this._clearAutosave(); },

  _autosaveKey(id = this.editId) {
    const uid = App.currentUser?.id || 'anon';
    const who = id ? `id-${id}` : `new-${this.charType}${this._isNephandi() ? '-nephandi' : ''}`;
    return `chantry-creator-autosave-${uid}-${who}`;
  },
  _autosave() {
    if (!this.char || this._baseline == null) return;
    try {
      if (this.isDirty()) {
        localStorage.setItem(this._autosaveKey(), JSON.stringify({
          v: 1, savedAt: new Date().toISOString(), step: this.step, charType: this.charType, editId: this.editId || null,
          char: JSON.parse(this._snap()),
        }));
      } else {
        localStorage.removeItem(this._autosaveKey());
      }
    } catch { /* storage full or blocked: the guard still warns */ }
  },
  _clearAutosave() {
    try {
      localStorage.removeItem(this._autosaveKey());
      // A new character that has just been saved for the first time also
      // leaves a "new" copy behind.
      if (this.editId) localStorage.removeItem(this._autosaveKey(null));
    } catch {}
  },
  _checkRestore() {
    this._restoreOffer = null;
    try {
      const raw = localStorage.getItem(this._autosaveKey());
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !saved.char || saved.charType !== this.charType) return;
      const savedSnap = JSON.stringify(saved.char);
      if (savedSnap === this._baseline) { localStorage.removeItem(this._autosaveKey()); return; }
      this._restoreOffer = saved;
    } catch {}
  },
  _applyRestore() {
    const r = this._restoreOffer;
    this._restoreOffer = null;
    if (!r) return;
    const keep = {};
    Object.keys(this.char).forEach(k => { if (k[0] === '_' && k !== '_join_code') keep[k] = this.char[k]; });
    this.char = { ...this.defaultChar(this.charType), ...r.char, ...keep };
    if (!this._isVampire()) PrismUI.ensure(this.char);
    this._lockedBaselines = null;
    this.step = Math.max(0, Math.min(r.step || 0, this._steps().length - 1));
    if (this.step === this._steps().length - 1) this._lockBaselines();
    this._renderSidebarSteps();
    this.renderStep();
    this.updateFreebieDisplay();
    this._autosave();
    this._scheduleServerSave(400);
    toast('Unsaved changes restored.');
  },
  _discardRestore() {
    this._restoreOffer = null;
    try { localStorage.removeItem(this._autosaveKey()); } catch {}
    this._renderAlerts();
  },

  // Called by App.showPage before it leaves the creator. Returns true when it
  // has taken over (asked the user); `proceed` finishes the navigation.
  guardLeave(proceed) {
    if (this._leaving || !document.getElementById('page-creator')?.classList.contains('active') || !this.isDirty()) return false;
    this._autosave();
    // A draft that can save itself does so on the way out; the local copy
    // stays until the server has it, and a refusal is reported by toast.
    if (this._canServerSave() && !this._finalizing) { this._serverSave({ leaving: true }); return false; }
    // A browser Back has already moved the URL: put the creator's entry back
    // so "Stay" leaves the address bar where the user still is.
    if (App._popping) {
      const st = { page: 'creator', step: this.step };
      if (this.editId) st.charId = this.editId;
      history.pushState(st, '', (typeof Router !== 'undefined' && Router.pathFor?.(st)) || location.pathname);
    }
    const go = () => {
      App.closeModal();
      this._leaving = true;
      try { proceed(); } finally { this._leaving = false; }
    };
    App.showModal('Leave without saving?', `
      <p>You have changes to ${this.char.name?.trim() ? `<strong>${escHtml(this.char.name.trim())}</strong>` : 'this character'} that aren't saved yet.</p>
      <p class="settings-hint">If you leave now, a copy stays on this device and you'll be offered it the next time you open this character.</p>
      <div class="cr-leave-alt"><button type="button" class="btn-ghost" id="cr-leave-discard">Leave without saving</button></div>`,
      async () => {
        const btn = document.getElementById('modal-confirm');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
        const ok = await this.saveDraft();
        if (ok) go();
        else if (btn) { btn.disabled = false; btn.textContent = 'Save draft and leave'; }
      }, 'Save draft and leave', 'btn-primary');
    const cancel = document.querySelector('#modal-overlay .modal-footer .btn-ghost');
    if (cancel) { cancel.textContent = 'Stay'; setTimeout(() => cancel.focus(), 60); }   // the safe choice first
    document.getElementById('cr-leave-discard')?.addEventListener('click', go);
    return true;
  },

  // One-time page-level wiring: edit tracking for autosave + live alerts, and
  // the browser-level unsaved-changes prompt.
  _bindOnce() {
    if (this._bound) return;
    this._bound = true;
    const page = document.getElementById('page-creator');
    let t = null;
    const onEdit = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!page.classList.contains('active')) return;
        this._autosave();
        this._scheduleServerSave();
        this.updateNav();
        this.updateSidebar();
        if (this._missingFor === this.step || this.step === this._steps().length - 1) this._renderAlerts();
      }, 350);
    };
    ['input', 'change', 'click'].forEach(ev => page?.addEventListener(ev, onEdit));
    window.addEventListener('beforeunload', e => {
      if (!page?.classList.contains('active') || !this.isDirty()) return;
      this._autosave();
      e.preventDefault();
      e.returnValue = '';
    });
  },

  updateSidebar() {
    $$('.step-item').forEach(el => {
      const s      = parseInt(el.dataset.step);
      const active = s === this.step;
      el.classList.toggle('active', active);
      el.classList.toggle('completed', s < this.step);
      const issues = this.getStepIncomplete(s);
      el.classList.toggle('step-incomplete', issues.length > 0 && !active);
      el.title = issues.length > 0 && !active ? issues.join('\n') : '';
      if (active) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current');
    });
    const prog = document.getElementById('step-progress');
    if (prog) {
      const n = this._steps().length;
      prog.innerHTML = `<span class="step-progress-cur">${this.step + 1}</span><span class="step-progress-sep" aria-hidden="true">/</span><span>${n}</span>`;
      prog.setAttribute('aria-label', `Step ${this.step + 1} of ${n}`);
    }
    // Phone stepper (≤900px) scrolls horizontally: centre the active step.
    const ol = document.getElementById('step-list');
    const cur = ol?.querySelector('.step-item.active');
    if (ol && cur && ol.scrollWidth > ol.clientWidth + 1) {
      const left = cur.getBoundingClientRect().left - ol.getBoundingClientRect().left + ol.scrollLeft;
      ol.scrollLeft = Math.max(0, left - (ol.clientWidth - cur.offsetWidth) / 2);
    }
  },

  // ── Resonance freebie cost ─────────────────────────────────────
  calcResonanceFreebies() {
    const resonances = this.char.resonance || [];
    let total = 0;
    resonances.forEach((res, idx) => {
      const r = Math.max(1, res.rating || 1);
      const freeStart = idx === 0 ? 1 : 0; // first resonance: 1 free dot
      for (let d = freeStart + 1; d <= r; d++) total += d * 3;
    });
    return total;
  },

  // ── Freebie point calculation ─────────────────────────────────
  calcFreebieBreakdown() {
    const c = this.char;
    if (this.charType === 'sorcerer') return SorcererUI.breakdownLines(this);
    if (this.charType === 'vampire') return VampireCreator.breakdownLines(this);
    const lines = [];
    const attrCost = this.calcAttrFreebies();
    if (attrCost)  lines.push({ label: 'Attributes',   cost: attrCost });
    const abilCost = this.calcAbilityFreebies();
    if (abilCost)  lines.push({ label: 'Abilities',    cost: abilCost });
    const bgCost = this.calcBgFreebies();
    if (bgCost)    lines.push({ label: 'Backgrounds',  cost: bgCost });
    const sphCost = this.calcSphereFreebies();
    if (sphCost)   lines.push({ label: 'Spheres',      cost: sphCost });
    const resCost = this.calcResonanceFreebies();
    if (resCost)   lines.push({ label: 'Resonance',    cost: resCost });
    const pracCost = PrismUI.freebieCost(c);
    if (pracCost)  lines.push({ label: 'Practices',    cost: pracCost });
    const areteCost = Math.max(0, (c.arete || 1) - 1) * 4;
    if (areteCost) lines.push({ label: 'Arete',        cost: areteCost });
    const wpCost = Math.max(0, (c.willpower || 5) - 5);
    if (wpCost)    lines.push({ label: 'Willpower',    cost: wpCost });
    const avatarRating = (c.backgrounds || {})['avatar'] || 0;
    const quintCost = Math.ceil(Math.max(0, (c.quintessence || 0) - avatarRating) / 4);
    if (quintCost) lines.push({ label: 'Quintessence', cost: quintCost });
    const meritCost = this.calcMeritCost();
    if (meritCost) lines.push({ label: 'Merits',       cost: meritCost });
    const flawBonus = this.calcFlawBonus();
    if (flawBonus) lines.push({ label: 'Flaws',        cost: -flawBonus });
    Object.entries(c.freebie_spent || {}).forEach(([key, v]) => {
      if (v) lines.push({ label: key, cost: v });
    });
    return lines;
  },

  updateFreebieTooltip() {
    const bdEl = $('#freebie-breakdown');
    if (!bdEl) return;
    const lines = this.calcFreebieBreakdown();
    const total = this.freebiesPool();
    const spent = this.freebieSpent();
    const remaining = total - spent;
    if (lines.length === 0) {
      bdEl.innerHTML = `<div class="fb-tip-empty">No points spent yet</div>
        <div class="fb-tip-total"><span>Remaining</span><span>${remaining} / ${total}</span></div>`;
    } else {
      bdEl.innerHTML = lines.map(l =>
        `<div class="fb-tip-row">
          <span>${l.label}</span>
          <span class="${l.cost < 0 ? 'fb-tip-bonus' : 'fb-tip-cost'}">${l.cost < 0 ? '+' + (-l.cost) : '\u2212' + l.cost}</span>
        </div>`
      ).join('') +
        `<div class="fb-tip-total"><span>Remaining</span><span class="${remaining < 0 ? 'fb-tip-over' : ''}">${remaining} / ${total}</span></div>`;
    }
  },

  calcFreebies() {
    if (this.charType === 'vampire') return { total: VampireCreator.freebies(this).spent };
    if (this.charType === 'sorcerer') return { total: SorcererUI.calcFreebies(this) };
    if (this.charType === 'mortal') {
      return { total: this.calcMortalFreebies() };
    }
    const c = this.char;
    // Merits cost freebies; flaws grant them (capped by chronicle rule)
    const meritCost = this.calcMeritCost();
    const flawBonus = this.calcFlawBonus();
    let total = this.calcAttrFreebies() + this.calcAbilityFreebies() + this.calcBgFreebies() + this.calcSphereFreebies() + this.calcResonanceFreebies() + meritCost - flawBonus;
    total += PrismUI.freebieCost(c);
    // Arete: each dot above 1 costs 4 freebies, minus any chronicle arete bonus
    const areteBonus = this._lockedBaselines?.areteBonus || 0;
    total += Math.max(0, (c.arete || 1) - 1 - areteBonus) * 4;
    total += Math.max(0, (c.willpower || 5) - 5) * 1;
    const avatarRating = (c.backgrounds || {})['avatar'] || 0;
    total += Math.ceil(Math.max(0, (c.quintessence || 0) - avatarRating) / 4);
    // Manual entries
    Object.values(c.freebie_spent || {}).forEach(v => { total += v; });
    return { total };
  },

  updateFreebieDisplay() {
    // Mortal / Sorcerer / Vampire flow: simpler — the pool is the kind's own, no chronicle Arete bonus.
    if (this._mortalLike() || this._isVampire()) {
      const total     = this.calcFreebies().total;
      const remaining = this.freebiesPool() - total;
      const el = $('#freebie-display');
      if (el) {
        el.textContent = remaining;
        el.style.color = remaining < 0 ? 'var(--crimson)' : 'var(--gold-bright)';
      }
      return;
    }
    // Re-compute baselines during steps 1-5 so that traits added within the
    // creation allocation pool are never incorrectly shown as costing freebies.
    // In step 6 the baselines are frozen at step-entry to give stable dot coloring.
    if (this.step < 6) this._lockBaselines();

    // Auto-apply chronicle free Arete bonus — bump arete up to the bonus floor
    const areteBonus = this._lockedBaselines?.areteBonus || 0;
    if (areteBonus > 0) {
      this.char.arete = Math.max(this.char.arete || 1, 1 + areteBonus);
    }

    const total     = this.freebieSpent();
    const remaining = this.freebiesPool() - total;
    const el = $('#freebie-display');
    if (el) {
      el.textContent = remaining;
      el.style.color = remaining < 0 ? 'var(--crimson)' : 'var(--gold-bright)';
    }
    this.updateFreebieTooltip();
    // On step 6, use the richer bank update
    if (this.step === 6) this.updateFreebieBank();
  },

  freebieSpent() {
    return this.calcFreebies().total;
  },

  freebiesRemaining() {
    return this.freebiesPool() - this.calcFreebies().total;
  },

  canSpendFreebie(amount) {
    return this.freebiesRemaining() >= amount;
  },

  prevStep() {
    if (this.step > 0) {
      const steps = this._steps();
      // Re-lock baselines next time we re-enter the final step
      if (this.step === steps.length - 1) this._lockedBaselines = null;
      this.step--;
      this.renderStep();
    }
  },

  // Next on an incomplete step first shows what's missing (once per visit);
  // "Continue anyway" or a second Next goes on. Nothing is ever blocked —
  // drafts may be saved incomplete.
  nextStep() {
    const steps = this._steps();
    if (this.step < steps.length - 1 && this._missingFor !== this.step && this.getStepIncomplete(this.step).length) {
      this._missingFor = this.step;
      this._renderAlerts();
      const panel = document.querySelector('#creator-alerts .cr-missing');
      if (panel) {
        panel.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        panel.focus({ preventScroll: true });
      }
      return;
    }
    this._advance();
  },

  _advance() {
    const steps = this._steps();
    this._missingFor = null;
    if (this.step < steps.length - 1) {
      this.step++;
      // Lock creation baselines on entering the final (Finishing) step.
      // For Mage that's step 6; for Mortal it's step 4.
      if (this.step === steps.length - 1) this._lockBaselines();
      this.renderStep();
      // Push a history entry so the browser back button steps back through creation
      const stepState = { page: 'creator', step: this.step };
      if (this.editId) stepState.charId = this.editId;
      history.pushState(stepState, '', location.pathname);
    } else {
      this.showFinalizeModal();
    }
  },

  // Compute and store per-trait creation baselines so step 6 dot coloring stays stable.
  // Chronicle bonus dots are a PRE-ALLOCATION free layer: they are consumed first (before
  // allocation points), and do NOT count against the allocation pool display.
  // Stored in _lockedBaselines:
  //   .attrs / .abilities / .backgrounds / .spheres  — total free baseline (bonus + alloc)
  //   .bonusAttrs / .bonusAbilities / .bonusBgs / .bonusSpheres — just the bonus portion
  //   .areteBonus — bonus arete dots (reduces calcFreebies arete cost)
  _lockBaselines() {
    const c = this.char;
    // A vampire's creation is priced by js/vampire-rules.js from its allotments
    if (this._isVampire()) { this._lockedBaselines = {}; return; }
    // ── Mortal flow ─────────────────────────────────────────────────────
    // Snapshot allocation baselines so that any over-allocation in steps II/III/IV
    // already shows up as "freebies spent" in step V, and any further raises in
    // step V cost additional freebies via the standard fbRow / dot-click path.
    if (this.charType === 'sorcerer') { SorcererUI.lockBaselines(this); return; }
    if (this.charType === 'mortal') {
      // Greedy: distribute `pool` points across `ids` (lowest current value last
      // to fill), capped at each id's current value. Returns id→baseline map.
      const greedy = (ids, getValue, pool, startVal = 0) => {
        const result = {};
        ids.forEach(id => { result[id] = startVal; });
        if (pool <= 0) return result;
        // Sort by current value DESC so we lock high-value dots first into the pool.
        const sorted = [...ids].sort((a, b) => getValue(b) - getValue(a));
        let rem = pool;
        for (const id of sorted) {
          if (rem <= 0) break;
          const cap = Math.max(0, getValue(id) - startVal);
          const take = Math.min(rem, cap);
          result[id] = startVal + take;
          rem -= take;
        }
        return result;
      };

      const attrPri  = c.attr_priority    || ['Physical','Social','Mental'];
      const abilPri  = c.ability_priority || ['Talents','Skills','Knowledges'];
      const ap = M20.CREATION_MORTAL.attrPoints;
      const bp = M20.CREATION_MORTAL.abilityPoints;
      const attrPool = { Physical:[ap.primary,ap.secondary,ap.tertiary][attrPri.indexOf('Physical')]??0,
                          Social:  [ap.primary,ap.secondary,ap.tertiary][attrPri.indexOf('Social')]  ??0,
                          Mental:  [ap.primary,ap.secondary,ap.tertiary][attrPri.indexOf('Mental')]  ??0 };
      const abilPool = { Talents:   [bp.primary,bp.secondary,bp.tertiary][abilPri.indexOf('Talents')]   ??0,
                          Skills:    [bp.primary,bp.secondary,bp.tertiary][abilPri.indexOf('Skills')]    ??0,
                          Knowledges:[bp.primary,bp.secondary,bp.tertiary][abilPri.indexOf('Knowledges')]??0 };

      const attrGroups = { Physical:['strength','dexterity','stamina'],
                            Social:  ['charisma','manipulation','appearance'],
                            Mental:  ['perception','intelligence','wits'] };
      const attrs = {};
      Object.keys(attrGroups).forEach(cat => {
        // Baseline includes the auto-1 dot, so startVal = 1 and pool covers dots 2..n.
        Object.assign(attrs, greedy(attrGroups[cat], id => c[id] || 1, attrPool[cat], 1));
      });

      const abilGroupMap = { Talents:    { key:'talents',    data: M20.TALENTS,    sec: M20.SECONDARY_TALENTS    || [] },
                              Skills:     { key:'skills',     data: M20.SKILLS,     sec: M20.SECONDARY_SKILLS     || [] },
                              Knowledges: { key:'knowledges', data: M20.KNOWLEDGES, sec: M20.SECONDARY_KNOWLEDGES || [] } };
      const abilities = {};
      Object.keys(abilGroupMap).forEach(cat => {
        const { key, data, sec } = abilGroupMap[cat];
        // Include any secondary or custom abilities the player added in Step III
        // so their dots count toward the allocation pool, not against freebies.
        const presentSec = sec.filter(a => (c[key] || {})[a.id] !== undefined).map(a => a.id);
        const custIds    = Object.keys(c.custom_ability_names || {}).filter(id => (c[key] || {})[id] !== undefined);
        const allIds     = [...data.map(a => a.id), ...presentSec, ...custIds];
        Object.assign(abilities, greedy(allIds, id => (c[key] || {})[id] || 0, abilPool[cat], 0));
      });

      const bgIds = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id)).map(b => b.id);
      const backgrounds = greedy(bgIds, id => (c.backgrounds || {})[id] || 0, M20.CREATION_MORTAL.backgroundDots, 0);

      // Virtues: each starts at 1; 7 pool distributes across the three.
      const virtIds = M20.VIRTUES.map(v => v.id);
      const virtues = greedy(virtIds, id => (c.virtues || {})[id] || 1, M20.CREATION_MORTAL.virtuePoints, 1);

      this._lockedBaselines = {
        attrs, abilities, backgrounds, virtues, spheres: {},
        bonusAttrs: {}, bonusAbilities: {}, bonusBgs: {}, bonusSpheres: {}, areteBonus: 0,
        // Derived stat baselines (raised above these costs freebies):
        humanity: (c.virtues?.conscience || 1) + (c.virtues?.self_control || 1),
        willpower: c.virtues?.courage || 1,
      };
      return;
    }
    const bonusDots = c._chronicleRules?.bonusDots || [];

    // Distribute `pool` bonus dots (lowest-value traits first, capped at current value - startVal)
    const bonusGreedy = (ids, getValue, pool, startVal = 0) => {
      const result = {};
      ids.forEach(id => { result[id] = 0; });
      if (pool <= 0) return result;
      const sorted = [...ids].sort((a, b) => getValue(a) - getValue(b));
      let rem = pool;
      for (const id of sorted) {
        if (rem <= 0) break;
        const available = Math.max(0, getValue(id) - startVal);
        if (!available) continue;
        const grant = Math.min(rem, available);
        result[id] = grant;
        rem -= grant;
      }
      return result;
    };

    // Allocation greedy: runs on (value - bonusBaseline) vs allocation pool, starts from bonusBase
    const allocGreedy = (ids, getValue, pool, bonusBase, startVal = 0) => {
      const baselines = {};
      ids.forEach(id => { baselines[id] = startVal + (bonusBase[id] || 0); });
      const sorted = [...ids].sort((a, b) =>
        Math.max(0, getValue(a) - baselines[a]) - Math.max(0, getValue(b) - baselines[b])
      );
      let rem = pool;
      for (const id of sorted) {
        if (rem <= 0) break;
        const above = Math.max(0, getValue(id) - baselines[id]);
        const alloc = Math.min(rem, above);
        baselines[id] += alloc;
        rem -= alloc;
      }
      return baselines; // bonus + allocation combined
    };

    const attrPri    = c.attr_priority    || ['Physical','Social','Mental'];
    const abilityPri = c.ability_priority || ['Talents','Skills','Knowledges'];
    let attrAllocs = { Physical:[7,5,3][attrPri.indexOf('Physical')]??0, Social:[7,5,3][attrPri.indexOf('Social')]??0, Mental:[7,5,3][attrPri.indexOf('Mental')]??0 };
    let abilAllocs = { Talents:[13,9,5][abilityPri.indexOf('Talents')]??0, Skills:[13,9,5][abilityPri.indexOf('Skills')]??0, Knowledges:[13,9,5][abilityPri.indexOf('Knowledges')]??0 };

    // ── For finalized characters without saved creation baselines (pre-freebie-tracking era),
    //    use the snapshot pools computed at load time. These are sized to cover whatever
    //    dots existed when the character was loaded, without growing as new dots are added
    //    during this session (so new dots correctly cost freebies).
    if (this._legacyPoolSnapshot) {
      const snap = this._legacyPoolSnapshot;
      attrAllocs = { ...snap.attrAllocs };
      abilAllocs = { ...snap.abilAllocs };
    }

    // ── Attributes ───────────────────────────────────────────────────────────────
    const attrGroupMap = { Physical:['strength','dexterity','stamina'], Social:['charisma','manipulation','appearance'], Mental:['perception','intelligence','wits'] };
    const allAttrIds = [...attrGroupMap.Physical, ...attrGroupMap.Social, ...attrGroupMap.Mental];
    // Named attr bonuses go directly to that attr; wildcard bonus distributed greedily
    const wildcardAttrBonus = bonusDots.filter(bd => bd.type === 'attribute' && !bd.name).reduce((s,bd) => s+(bd.amount||0), 0);
    const bonusAttrs = bonusGreedy(allAttrIds, id => c[id]||1, wildcardAttrBonus, 1);
    bonusDots.forEach(bd => {
      if (bd.type !== 'attribute' || !bd.name) return;
      const id = bd.name.toLowerCase();
      if (bonusAttrs[id] !== undefined) bonusAttrs[id] = Math.min((c[id]||1) - 1, bonusAttrs[id] + (bd.amount||0));
    });
    const attrs = {};
    ['Physical','Social','Mental'].forEach(cat =>
      Object.assign(attrs, allocGreedy(attrGroupMap[cat], id => c[id]||1, attrAllocs[cat],
        Object.fromEntries(attrGroupMap[cat].map(id => [id, bonusAttrs[id]||0])), 1))
    );

    // ── Abilities ────────────────────────────────────────────────────────────────
    const anyAbilBonus = bonusDots.filter(bd => bd.type === 'any_ability').reduce((s,bd) => s+(bd.amount||0), 0);
    const abilGroups = {
      Talents:    { key:'talents',    data:M20.TALENTS,    sec:M20.SECONDARY_TALENTS },
      Skills:     { key:'skills',     data:M20.SKILLS,     sec:M20.SECONDARY_SKILLS },
      Knowledges: { key:'knowledges', data:M20.KNOWLEDGES, sec:M20.SECONDARY_KNOWLEDGES },
    };
    const catTypeMap = { Talents:'talent', Skills:'skill', Knowledges:'knowledge' };
    const allAbilDefs = [...M20.TALENTS,...M20.SKILLS,...M20.KNOWLEDGES,
      ...M20.SECONDARY_TALENTS,...M20.SECONDARY_SKILLS,...M20.SECONDARY_KNOWLEDGES,
      ...(c._chronicleRules?.customAbilities||[]).map(a=>({id:a.id,name:a.name}))];
    const bonusAbilities = {};
    const abilities = {};
    ['Talents','Skills','Knowledges'].forEach(cat => {
      const {key, data, sec} = abilGroups[cat];
      const secIds   = sec.map(a=>a.id).filter(id => c[key][id] !== undefined);
      const custIds  = Object.keys(c.custom_ability_names || {}).filter(id => c[key][id] !== undefined);
      const chronIds = this.effectiveCustomAbilities(key).map(a => a.id);
      const allIds   = [...data.map(a=>a.id), ...secIds, ...custIds, ...chronIds];
      // Wildcard bonus for this category + any_ability bonus (applies per category)
      const wildcardCatBonus = bonusDots.filter(bd => bd.type === catTypeMap[cat] && !bd.name).reduce((s,bd) => s+(bd.amount||0), 0);
      const catBonusPool = wildcardCatBonus + anyAbilBonus;
      const catBonus = bonusGreedy(allIds, id => c[key][id]||0, catBonusPool);
      // Named bonuses on top
      bonusDots.forEach(bd => {
        if (bd.type !== catTypeMap[cat] || !bd.name) return;
        const found = allAbilDefs.find(a => a.name === bd.name);
        if (!found || catBonus[found.id] === undefined) return;
        catBonus[found.id] = Math.min(c[key][found.id]||0, catBonus[found.id] + (bd.amount||0));
      });
      Object.assign(bonusAbilities, catBonus);
      const catBonusSlice = Object.fromEntries(allIds.map(id => [id, catBonus[id]||0]));
      Object.assign(abilities, allocGreedy(allIds, id => c[key][id]||0, abilAllocs[cat], catBonusSlice));
    });

    // ── Backgrounds ───────────────────────────────────────────────────────────────
    const bgAff = c.affiliation || 'Traditions';
    const filteredBgs = filteredBackgrounds(bgAff);
    const chronCustomBgs = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name)
      .map(bg => ({ id: bg.id, name: bg.name, doubleCost: false, max: bg.max || 5 }));
    const allBgsForBaseline = [...filteredBgs, ...chronCustomBgs];
    const allBgIds = allBgsForBaseline.map(bg => bg.id);
    const wildcardBgBonus = bonusDots.filter(bd => bd.type === 'background' && !bd.name).reduce((s,bd) => s+(bd.amount||0), 0);
    const bonusBgs = bonusGreedy(allBgIds, id => c.backgrounds[id]||0, wildcardBgBonus);
    bonusDots.forEach(bd => {
      if (bd.type !== 'background' || !bd.name) return;
      const bg = allBgsForBaseline.find(b => b.name === bd.name);
      if (bg && bonusBgs[bg.id] !== undefined)
        bonusBgs[bg.id] = Math.min(c.backgrounds[bg.id]||0, bonusBgs[bg.id] + (bd.amount||0));
    });
    const backgrounds = {};
    allBgsForBaseline.forEach(bg => { backgrounds[bg.id] = bonusBgs[bg.id] || 0; });
    // Allocation greedy on remaining dots (after bonus is subtracted)
    const sortedBgs = [...allBgsForBaseline].sort((a, b) =>
      Math.max(0, (c.backgrounds[a.id]||0) - (bonusBgs[a.id]||0)) -
      Math.max(0, (c.backgrounds[b.id]||0) - (bonusBgs[b.id]||0))
    );
    let bgRem = this._legacyPoolSnapshot
      ? this._legacyPoolSnapshot.bgPool
      : M20.CREATION.backgroundDots;
    for (const bg of sortedBgs) {
      if (bgRem <= 0) break;
      const val = Math.max(0, (c.backgrounds[bg.id] || 0) - (bonusBgs[bg.id] || 0));
      if (val === 0) continue;
      const costPer = bg.doubleCost ? 2 : 1;
      const allocDots = Math.min(Math.floor(bgRem / costPer), val);
      backgrounds[bg.id] += allocDots;
      bgRem -= allocDots * costPer;
    }

    // ── Spheres ───────────────────────────────────────────────────────────────
    const allSphereIds = M20.SPHERES.map(s => s.id);
    const wildcardSphBonus = bonusDots.filter(bd => bd.type === 'sphere' && !bd.name).reduce((s,bd) => s+(bd.amount||0), 0);
    const bonusSpheres = bonusGreedy(allSphereIds, id => c.spheres[id]||0, wildcardSphBonus);
    bonusDots.forEach(bd => {
      if (bd.type !== 'sphere' || !bd.name) return;
      const s = M20.SPHERES.find(s => s.name === bd.name);
      if (s && bonusSpheres[s.id] !== undefined)
        bonusSpheres[s.id] = Math.min(c.spheres[s.id]||0, bonusSpheres[s.id] + (bd.amount||0));
    });
    bonusDots.filter(bd => bd.type === 'focus_sphere').forEach(bd => {
      const id = (c.affinity_sphere || '').toLowerCase();
      if (id && bonusSpheres[id] !== undefined)
        bonusSpheres[id] = Math.min(c.spheres[id]||0, bonusSpheres[id] + (bd.amount||0));
    });
    const bonusSphSlice = Object.fromEntries(allSphereIds.map(id => [id, bonusSpheres[id]||0]));
    const sphPool = this._legacyPoolSnapshot
      ? this._legacyPoolSnapshot.sphPool
      : M20.CREATION.sphereDots;
    const spheres = allocGreedy(allSphereIds, id => c.spheres[id]||0, sphPool, bonusSphSlice);

    // ── Arete ─────────────────────────────────────────────────────────────────
    const areteBonus = bonusDots.filter(bd => bd.type === 'arete').reduce((s,bd) => s+(bd.amount||0), 0);

    this._lockedBaselines = { attrs, abilities, backgrounds, spheres,
                               bonusAttrs, bonusAbilities, bonusBgs, bonusSpheres, areteBonus };
  },

  validateStep() {
    if (this.step === 0 && !this.char.name.trim()) return 'Character name is required.';
    if (this.step === 0 && !this.char.tradition) return 'Please choose a tradition or affiliation.';
    if (this.step === 0 && !this.char.essence) return 'Please choose an Essence.';
    return null;
  },

  showFinalizeModal() {
    const pool      = this.freebiesPool();
    const spent     = this.freebieSpent();
    const remaining = pool - spent;
    const breakdown = this.calcFreebieBreakdown();
    const missing   = this.missingByStep();

    const rowsHtml = breakdown.length
      ? breakdown.map(l => `
          <div class="fin-row">
            <span class="fin-row-label">${escHtml(l.label)}</span>
            <span class="fin-row-cost ${l.cost < 0 ? 'fin-bonus' : ''}">${l.cost < 0 ? `+${-l.cost}` : `−${l.cost}`}</span>
          </div>`).join('')
      : `<div class="fin-row fin-row-empty">No freebie points spent.</div>`;

    const remainHtml = remaining > 0
      ? `<div class="fin-remaining fin-remaining-warn">${remaining} point${remaining !== 1 ? 's' : ''} unspent — these will be lost forever.</div>`
      : remaining < 0
        ? `<div class="fin-remaining fin-remaining-over">${-remaining} point${-remaining !== 1 ? 's' : ''} over budget!</div>`
        : `<div class="fin-remaining fin-remaining-ok">All ${pool} freebie points spent.</div>`;

    const missingHtml = missing.length ? `
          <div class="fin-missing" role="alert">
            <div class="fin-section-label">Still missing</div>
            ${missing.map(m => `<div class="fin-missing-step">Step ${this._roman(m.step + 1)} · ${m.label}</div>
              <ul>${m.issues.map(i => `<li>${escHtml(i)}</li>`).join('')}</ul>`).join('')}
          </div>` : '';
    const blocked = missing.length > 0 || remaining < 0;
    const why = missing.length ? 'Finish the missing items before finalizing' : 'Resolve the freebie point overspend before finalizing';

    const overlay = document.createElement('div');
    overlay.className = 'fin-overlay';
    overlay.innerHTML = `
      <div class="fin-box" role="dialog" aria-modal="true" aria-labelledby="fin-title">
        <div class="fin-header">
          <div class="fin-title" id="fin-title">Finalize Character</div>
        </div>
        <div class="fin-body">
          ${missingHtml}
          <div class="fin-section-label">Freebie Points Summary</div>
          <div class="fin-rows">${rowsHtml}</div>
          <div class="fin-total">
            <span>Total spent</span>
            <span class="${spent > pool ? 'fin-over' : ''}">${spent} / ${pool}</span>
          </div>
          ${remainHtml}
          <div class="fin-warning">
            ⚠ Once finalized, freebie points can no longer be adjusted. Any unspent points will be lost. This cannot be undone.
          </div>
          <div class="fin-error" role="alert" hidden></div>
        </div>
        <div class="fin-footer">
          <button class="btn-ghost fin-cancel-btn">Go Back</button>
          <button class="btn-primary fin-confirm-btn" ${blocked ? `disabled title="${why}"` : ''}>Confirm &amp; Finalize</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const opener = document.activeElement;
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); opener?.focus?.(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('.fin-cancel-btn').addEventListener('click', close);
    const confirmBtn = overlay.querySelector('.fin-confirm-btn');
    (blocked ? overlay.querySelector('.fin-cancel-btn') : confirmBtn).focus();
    confirmBtn.addEventListener('click', async () => {
      if (blocked) return;
      const errBox = overlay.querySelector('.fin-error');
      errBox.hidden = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Finalizing…';
      const res = await this.saveCharacter({ quiet: true });
      if (res.ok || res.handled) { close(); return; }
      // Keep the dialog open and say what the server said.
      errBox.textContent = res.error;
      errBox.hidden = false;
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = 'Confirm &amp; Finalize';
    });
  },

  // The server's own reason for a refused save, not a generic message.
  _serverError(err, fallback) {
    if (err?.body?.error) return String(err.body.error);
    if (err instanceof TypeError) return 'Could not reach the server. Check your connection and try again.';
    const txt = String(err?.message || '').trim();
    if (txt && txt.length < 300 && !/^\s*</.test(txt)) return txt;
    return fallback;
  },

  /* ── Saving as you go ──────────────────────────────────────────────────
     A draft saves itself to the server a moment after each change (and on a
     step change or leaving), the standard for every builder. A brand-new
     character waits for a name before its first save, so opening the creator
     and wandering off leaves nothing behind; until then (and whenever the
     server can't be reached) the local copy above is the safety net. */
  SAVE_DELAY: 1200,
  _newSession() {
    this._session = (this._session || 0) + 1;
    clearTimeout(this._srvTimer);
    this._saving = null; this._saveAgain = false; this._saveState = ''; this._saveError = '';
    this._finalizing = false; this._autoToasted = false;
  },
  _canServerSave() { return !!this.char && (!!this.editId || !!String(this.char.name || '').trim()); },
  _scheduleServerSave(delay = this.SAVE_DELAY) {
    clearTimeout(this._srvTimer);
    if (!this.char || this._finalizing || this._baseline == null) return;
    if (this.isDirty() && this._canServerSave()) {
      const session = this._session;
      this._srvTimer = setTimeout(() => { if (session === this._session) this._serverSave(); }, delay);
    }
    this._renderSaveStatus();
  },
  // One save at a time; changes made while one is out go in the next.
  async _serverSave(opts = {}) {
    clearTimeout(this._srvTimer);
    if (this._saving) { this._saveAgain = true; return this._saving; }
    if ((!this.isDirty() && !opts.force) || this._finalizing || !this._canServerSave()) return true;
    const session = this._session;
    this._saveState = 'saving'; this._renderSaveStatus();
    this._saving = this.saveDraft({ auto: true, leaving: !!opts.leaving });
    const ok = await this._saving;
    if (session !== this._session) return ok;
    this._saving = null;
    this._saveState = ok ? 'saved' : 'error';
    this._renderSaveStatus();
    if (this._saveAgain) { this._saveAgain = false; if (ok && this.isDirty()) return this._serverSave(); }
    return ok;
  },
  // Wait for whatever is out, then save anything left (Finalize, leaving).
  async flushSave() {
    clearTimeout(this._srvTimer);
    if (this._saving) await this._saving;
    return this.isDirty() ? this._serverSave() : true;
  },
  _renderSaveStatus() {
    const el = document.getElementById('cr-save-status');
    if (!el || !this.char) return;
    const dirty = this.isDirty();
    let html = '', cls = '';
    if (this._saveState === 'saving') html = 'Saving…';
    else if (this._saveState === 'error' && dirty) {
      cls = 'cr-save-err';
      html = `<button type="button" class="btn-ghost btn-sm cr-save-retry" title="${escHtml(this._saveError || 'The server refused it')}">Not saved · Retry</button>`;
    } else if (dirty && !this._canServerSave()) html = 'Saves once named';
    else if (dirty) html = 'Unsaved changes';
    else if (this.editId) html = '<span aria-hidden="true">✓</span> Draft saved';
    if (el._html === html + cls) return;
    el._html = html + cls;
    el.className = `cr-save-status ${cls}`.trim();
    el.innerHTML = html;
    el.querySelector('.cr-save-retry')?.addEventListener('click', () => this.saveDraft().then(ok => {
      this._saveState = ok ? 'saved' : 'error'; this._renderSaveStatus();
    }));
  },

  // A draft may be saved incomplete, even without a name: the server needs one,
  // so a blank name is stored as UNNAMED (and shown blank again on load).
  // `auto` (saving as you go): no toasts unless it fails while leaving, and the
  // rules panel waits for an explicit save. Returns true when saved.
  async saveDraft(opts = {}) {
    const auto = !!opts.auto, session = this._session;
    this.char.is_draft = 1;
    const sent = this._snap();
    const key = this._autosaveKey(), wasNew = !this.editId;
    const base = ('_join_code' in this.char)
      ? { ...this.char, join_code: this.char._join_code }
      : { ...this.char };
    if (!String(base.name || '').trim()) base.name = this.UNNAMED;
    const payload = base;
    try {
      let saved;
      if (this.editId) {
        saved = await API.update(this.editId, payload);
        if (!auto) toast('Draft saved.');
      } else {
        saved = await API.create(payload);
        if (!auto) toast('Draft saved as new character.');
      }
      if (session !== this._session) {   // the creator has moved on to another character
        try { localStorage.removeItem(key); } catch {}
        return true;
      }
      if (wasNew) {
        this.editId = saved.id;
        App.currentCharId = saved.id;
        // The address now names the draft, so a reload reopens it
        if (document.getElementById('page-creator')?.classList.contains('active')) {
          const st = { page: 'creator', charId: saved.id, step: this.step };
          history.replaceState(st, '', (typeof Router !== 'undefined' && Router.pathFor?.(st)) || location.pathname);
        }
        if (auto && !this._autoToasted) { this._autoToasted = true; toast('Draft saved. From here on it saves as you go.'); }
      }
      // Only what was sent counts as saved: edits made meanwhile stay dirty
      this._baseline = sent;
      this._saveError = '';
      if (this.isDirty()) this._autosave(); else this._clearAutosave();
      if (wasNew) try { localStorage.removeItem(key); } catch {}
      if (!auto) RulesUI.afterSave(saved, this);
      return true;
    } catch (err) {
      const msg = this._serverError(err, 'the server refused it.');
      if (session === this._session) this._saveError = msg;
      if (!auto) { if (!RulesUI.onRejected(err, this)) toast(`Draft not saved: ${msg}`, 'error'); }
      else if (opts.leaving) toast(`Draft not saved: ${msg} A copy stays on this device.`, 'error');
      return false;
    }
  },

  // A finished character whose Backgrounds brought people and places onto the
  // chronicle's Web as blank placeholders: offer to name them now
  _offerNaming(char) {
    const n = char._bg_placeholders;
    setTimeout(() => {
      if ($('#modal-overlay')?.style.display === 'flex') return;   // something else is asking first
      App.showModal('On the chronicle’s Web', `<p>${escHtml(char.name)}’s Backgrounds brought ${n === 1 ? 'a blank placeholder' : `${n} blank placeholders`}
          onto ${escHtml(char.linked_chronicle_name || 'the chronicle')}’s Web: an ally, a sanctum, a household, waiting for names.</p>
        <p class="setting-hint">Name them now, or later from the <strong>Setting</strong> banner on the sheet. The Storyteller sees what you choose.</p>`,
        () => { App.closeModal(); SettingPlayer.open(char.chronicle_id, char.id, () => App.viewCharacter(char.id), 'backgrounds'); }, 'Name them now', 'btn-primary');
    }, 400);
  },
  // Returns { ok } on success, { handled } when the rules panel already
  // explained a refusal, or { error } with the server's message.
  async saveCharacter(opts = {}) {
    // A draft save still out would land after this and undo the finalize
    this._finalizing = true;
    clearTimeout(this._srvTimer);
    if (this._saving) await this._saving;
    this.char.is_draft = 0;
    // Persist the creation baselines so that future XP spending doesn't
    // retroactively inflate the freebie calculation. Once locked, the
    // freebie cost is always computed against these fixed per-trait baselines
    // rather than the live trait values.
    if (!this._lockedBaselines) this._lockBaselines();
    this.char.creation_baselines = this._lockedBaselines;
    // A vampire keeps creation's numbers (its snapshot) from here on
    const undoVampire = this._isVampire() ? VampireCreator.beforeFinalize(this) : null;
    try {
      let char;
      // Include join_code when explicitly set (empty string = unlink)
      const payload = ('_join_code' in this.char)
        ? { ...this.char, join_code: this.char._join_code }
        : this.char;
      if (this.editId) {
        char = await API.update(this.editId, payload);
        toast(char.pending_edit_queued ? 'Changes submitted — awaiting Storyteller approval.'
          : this._isVampire() ? (char.is_npc ? 'NPC created.' : 'Character created. The Embrace is complete.') : 'Character updated.');
      } else {
        char = await API.create(payload);
        toast(this._isVampire() ? 'Character created. The Embrace is complete.' : 'Character created. The Awakening is complete.');
        Worlds.noteJoined(char);
      }
      this._markClean();
      App.currentCharId = char.id;
      Sheet.sharedToken = null;
      Sheet.render(char);
      Sheet.renderToolbar('owner');
      App.showPage('sheet');
      App.trackRecentView(char.id);
      RulesUI.afterSave(char, null);
      if (char._bg_placeholders && char.chronicle_id) Creator._offerNaming(char);
      return { ok: true };
    } catch (err) {
      this.char.is_draft = 1;
      this._finalizing = false;
      undoVampire?.();
      if (RulesUI.onRejected(err, this)) return { handled: true };
      const error = this._serverError(err, 'The server refused to finalize this character.');
      if (!opts.quiet) toast(`Not finalized: ${error}`, 'error');
      return { error };
    }
  },

  /* ─── Helpers ──────────────────────────────────────────────── */
  // `title` is the step's name only: the "Step IV" number is derived from the
  // current position so it always matches the sidebar, whichever step list
  // (Mage, Mortal, Sorcerer) is active.
  stepHeader(title, quote, instructions) {
    return `
    <div class="step-header">
      <h2 class="step-title"><span class="step-title-num">Step ${this._roman(this.step + 1)}</span><span class="step-title-sep" aria-hidden="true"> · </span>${title}</h2>
      <p class="step-quote">${quote}</p>
      ${instructions ? `<div class="step-instructions">${instructions}</div>` : ''}
    </div>`;
  },

  // Finishing-step building blocks shared by the Mortal and Sorcerer flows so
  // they look and read like the Mage one.
  _fbDetails({ title, costId, hint = '', note = '', body = '', open = false }) {
    return `
      <details class="fb-details"${open ? ' open' : ''}>
        <summary class="fb-details-summary">
          ${title} <span class="fb-details-cost" id="${costId}"></span>
          ${hint ? `<span class="fb-details-hint">${hint}</span>` : ''}
        </summary>
        ${note ? `<div class="fb-section-note">${note}</div>` : ''}
        ${body}
      </details>`;
  },
  _fbBankHTML(pool, remaining) {
    return `
      <div class="fb-bank" id="fb-bank">
        <div class="fb-bank-inner">
          <div class="fb-bank-label">Freebie Points</div>
          <div class="fb-bank-bar" id="fb-bar">${Array.from({ length: pool }, (_, i) => `<span class="fb-pip ${i < remaining ? 'available' : 'spent'}"></span>`).join('')}</div>
          <div class="fb-bank-numbers">
            <span id="fb-remaining" class="${remaining < 0 ? 'fb-over' : ''}">${remaining}</span>
            <span class="fb-bank-of">of ${pool} remaining</span>
          </div>
        </div>
      </div>`;
  },
  _mfDetailsHTML(opts = {}) {
    const cap = this.flawCapRule() || 7;
    return `
      <details class="fb-details mf-details">
        <summary class="fb-details-summary">
          Merits <span class="fb-details-cost" id="mf-cost-merits"></span>
          <span class="fb-details-hint">cost freebie points${opts.meritRef ? ` &middot; <span class="page-ref">${opts.meritRef}</span>` : ''}</span>
        </summary>
        <div class="fb-section-note">Click a Merit to add it; click again to remove. Variable-cost Merits show a dropdown — choose your level first, then click the row to activate.${opts.meritNote ? ' ' + opts.meritNote : ''}</div>
        <div id="fb-merits" class="mf-list"></div>
      </details>
      <details class="fb-details mf-details">
        <summary class="fb-details-summary">
          Flaws <span class="fb-details-cost" id="mf-cost-flaws"></span>
          <span class="fb-details-hint">grant bonus freebie points (max +${cap})${opts.flawRef ? ` &middot; <span class="page-ref">${opts.flawRef}</span>` : ''}</span>
        </summary>
        <div class="fb-section-note">Taking a Flaw grants bonus freebie points equal to its cost (max +${cap} total). Click to toggle. Variable-cost Flaws show a dropdown — select your level before clicking.</div>
        <div id="fb-flaws" class="mf-list"></div>
      </details>`;
  },
  _finishingNotesHTML() {
    return `
      <div class="summary-section" style="margin-top:1.5rem">
        <div class="summary-section-title">Character Description &amp; Notes</div>
        <p class="step-instructions" style="margin:0 0 0.75rem">Gender, pronouns, motivation and description live on Step I, and on your sheet afterwards.</p>
        <div class="form-group">
          <label for="f-notes">Storyteller Notes / Additional Details</label>
          <textarea id="f-notes" rows="3" placeholder="Goals, connections, hooks, special notes...">${escHtml(this.char.notes || '')}</textarea>
        </div>
      </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 0 — Concept & Identity (p. 254–260)
     ══════════════════════════════════════════════════════════════ */
  renderStep0() {
    const c = this.char;
    const affiliationHtml = this.renderAffiliationSelector();
    // The Fallen know the four Essences under Abyssal names (BotF p. 59). Only the
    // label changes — the stored value stays the M20 name, so the sheet, the PDF,
    // Markdown and every rule that reads `essence` work unchanged.
    const fallen = this._isNephandi();
    const essenceHtml = M20.ESSENCES.map(e => {
      const ab = fallen ? FALLEN.essenceForM20(e.name) : null;
      return `
      <div class="essence-card ${c.essence === e.name ? 'selected' : ''}" data-essence="${e.name}">
        <div class="essence-name">${ab ? escHtml(ab.name) : e.name}</div>
        ${ab ? `<div class="essence-alt">${e.name} Essence</div>` : ''}
        <div class="essence-desc">${ab ? escHtml(ab.description) : e.description}</div>
        <div class="page-ref" style="margin-top:0.5rem">${ab ? `BotF p. ${ab.page}` : `p. ${e.page}`}</div>
        <button type="button" class="trad-expand" aria-expanded="false" aria-label="Show description for ${escHtml(ab ? ab.name : e.name)}">▾</button>
      </div>`;
    }).join('');

    if (!c.customArchetypes) c.customArchetypes = [];

    const allArchetypes = [
      ...M20.ARCHETYPES,
      ...c.customArchetypes.map(ca => ({ ...ca, isCustom: true })),
    ];

    const archView = UiPrefs.get('archetypeView', 'card');

    const archetypeCards = allArchetypes.map(a => {
      const isNature   = c.nature   === a.name;
      const isDemeanor = c.demeanor === a.name;
      const deleteBtn  = a.isCustom
        ? `<button class="archetype-delete-btn" data-archetype="${escHtml(a.name)}" title="Remove custom archetype">\u00d7</button>`
        : '';
      if (archView === 'list') {
        const classes = ['archetype-list-row', isNature ? 'nd-nature' : '', isDemeanor ? 'nd-demeanor' : ''].filter(Boolean).join(' ');
        const tipParts = [a.description, a.willpower ? `Willpower: ${a.willpower}` : ''].filter(Boolean);
        const tipAttr  = tipParts.length ? ` data-tip="${tipParts.join(' \u00b7 ').replace(/"/g, '&quot;')}"` : '';
        return `
          <div class="${classes}" data-archetype="${escHtml(a.name)}">
            <div class="archetype-nd-row" style="margin-bottom:0;flex-shrink:0">
              <button class="archetype-nd-btn nd-n${isNature ? ' nd-active-n' : ''}" data-archetype="${escHtml(a.name)}" data-role="nature" title="Set as Nature">N</button>
              <button class="archetype-nd-btn nd-d${isDemeanor ? ' nd-active-d' : ''}" data-archetype="${escHtml(a.name)}" data-role="demeanor" title="Set as Demeanor">D</button>
              ${deleteBtn}
            </div>
            <span class="archetype-list-name">${escHtml(a.name)}${a.isCustom ? ' <span class="custom-badge">Custom</span>' : ''}${a.page ? ` <span class="page-ref archetype-page-ref">${a.page}</span>` : ''}</span>
            ${tipParts.length ? `<span class="info-tip"${tipAttr}>?</span>` : ''}
          </div>`;
      }
      const classes = ['archetype-card', isNature ? 'nd-nature' : '', isDemeanor ? 'nd-demeanor' : ''].filter(Boolean).join(' ');
      return `
        <div class="${classes}" data-archetype="${escHtml(a.name)}">
          <div class="archetype-nd-row">
            <button class="archetype-nd-btn nd-n${isNature ? ' nd-active-n' : ''}" data-archetype="${escHtml(a.name)}" data-role="nature" title="Set as Nature">N</button>
            <button class="archetype-nd-btn nd-d${isDemeanor ? ' nd-active-d' : ''}" data-archetype="${escHtml(a.name)}" data-role="demeanor" title="Set as Demeanor">D</button>
            ${deleteBtn}
          </div>
          <div class="archetype-name">${escHtml(a.name)}${a.isCustom ? ' <span class="custom-badge">Custom</span>' : ''}${a.page ? ` <span class="page-ref archetype-page-ref">${a.page}</span>` : ''}</div>
          ${a.willpower ? `<div class="archetype-wp">${a.willpower}</div>` : ''}
          ${a.description ? `<div class="archetype-desc">${escHtml(a.description)}</div>` : ''}
        </div>`;
    }).join('');
    const conceptOptions = ['', ...M20.CONCEPTS].map(con =>
      `<option value="${con}" ${c.concept === con ? 'selected' : ''}>${con || '— choose or type below —'}</option>`).join('');

    return `
    ${this.stepHeader(fallen ? 'Concept &amp; the Fall' : 'Concept &amp; Identity',
      M20.QUOTES.step1,
      fallen
        ? `Choose your <strong>Concept</strong>, how your mage <strong>Fell</strong>, their <strong>sect</strong>, <strong>Abyssal Essence</strong> and <strong>Archetypes</strong>. The Fallen build on the same chassis as any mage. <span class="page-ref">M20 p. 254–260 · BotF pp. 55–60</span>`
        : `Choose your <strong>Concept</strong>, <strong>Affiliation</strong>, <strong>Essence</strong>, and <strong>Archetypes</strong>. These define who your mage <em>is</em> before they ever work a single Effect. <span class="page-ref">M20 p. 254–260</span>`)}

    <div class="form-grid">
      <div class="form-group">
        <label>Character Name <span class="ref">p. 254</span></label>
        <input type="text" id="f-name" value="${escHtml(c.name)}" placeholder="The name your mage is known by" />
      </div>
      <div class="form-group">
        <label>Player Name</label>
        <input type="text" id="f-player" value="${escHtml(c.player)}" placeholder="Your name" />
      </div>
      <div class="form-group">
        <label>Chronicle</label>
        ${c.chronicle_id
          ? `<input type="text" id="f-chronicle" value="${escHtml(c.linked_chronicle_name || c.chronicle || '')}" readonly class="form-input-readonly" />`
          : `<input type="text" id="f-chronicle" value="${escHtml(c.chronicle)}" placeholder="Story name" />`
        }
        ${App.currentUser?.role === 'guest' ? '' : c.chronicle_id
          ? `<div class="chronicle-linked-notice">
               <span class="chronicle-linked-tick">✓</span>
               Linked to <strong>${escHtml(c.linked_chronicle_name || c.chronicle || 'a Chronicle')}</strong>
               <button type="button" class="btn-ghost btn-sm" id="btn-unlink-chronicle">Unlink</button>
             </div>`
          : `<div class="join-code-row">
               <label class="join-code-label">
                 Join Code
                 <span class="info-tip" data-tip="Enter a 5-character code to link this character to a Chronicle. Ask your Storyteller for the code.">?</span>
               </label>
               <div class="join-code-input-wrap">
                 <input type="text" id="f-join-code" maxlength="5"
                   value="${escHtml(c._join_code || '')}"
                   placeholder="XXXXX"
                   autocomplete="off"
                   spellcheck="false"
                   style="text-transform:uppercase;letter-spacing:0.15em;width:7rem"
                 />
                 <span id="join-code-status" class="join-code-status"></span>
               </div>
             </div>`
        }
      </div>
      ${this.charType === 'mortal' ? '' : PrismUI.modePickerHTML(c)}
      <div class="form-group">
        <label>Concept <span class="ref">p. 254</span>
          <span class="info-tip" data-tip="A brief phrase that captures who your character is at their core — e.g. 'Disillusioned Corporate Spy' or 'Wandering Herbalist.'">?</span>
        </label>
        <select id="f-concept-select">${conceptOptions}</select>
        <input type="text" id="f-concept" value="${escHtml(c.concept)}" placeholder="Or type your own concept..." style="margin-top:0.35rem" />
      </div>
    </div>
    ${this.aboutBlockHTML(c, 'mage')}

    <div class="ornate-divider">— Affiliation —</div>

    ${affiliationHtml}

    <div class="ornate-divider">— ${fallen ? 'Abyssal Essence' : 'Essence'} —</div>
    <p class="page-ref" style="margin-bottom:0.75rem">${fallen
      ? 'The same four Essences, as the Fallen name them. Book of the Fallen p. 59'
      : "Your Avatar's inner nature. M20 p. 255"}</p>
    <div class="essence-grid" id="essence-grid">
      ${essenceHtml}
    </div>

    <div class="ornate-divider">— Archetypes —</div>
    <p style="font-size:0.85rem;color:var(--text-dim);margin-bottom:0.6rem">
      <strong style="color:var(--text-mid)">Nature</strong> is your true self — fulfilling it is how you regain Willpower.
      <strong style="color:var(--text-mid)">Demeanor</strong> is the face you show the world.
      <span class="page-ref">p. 267</span>
    </p>
    <div class="archetype-nd-legend">
      <span id="archetype-nd-legend-nature"><span class="nd-legend-n">N</span> Nature${c.nature ? ` \u2014 <em>${c.nature}</em>` : ''}</span>
      <span id="archetype-nd-legend-demeanor"><span class="nd-legend-d">D</span> Demeanor${c.demeanor ? ` \u2014 <em>${c.demeanor}</em>` : ''}</span>
      <span style="margin-left:auto">
        <span class="view-toggle">
          <span class="view-toggle-label">View:</span>
          <button class="view-toggle-btn${archView === 'card' ? ' vt-active' : ''}" data-pref="archetypeView" data-val="card" title="Card view">⊞ Cards</button>
          <button class="view-toggle-btn${archView === 'list' ? ' vt-active' : ''}" data-pref="archetypeView" data-val="list" title="List view">☰ List</button>
        </span>
      </span>
    </div>
    ${this._listSearchHTML('archetypes', '#archetype-grid', '.archetype-card, .archetype-list-row', 'archetypes')}
    <div class="${archView === 'list' ? 'archetype-list' : 'archetype-grid'}" id="archetype-grid">
      ${archetypeCards}
    </div>
    <div id="nature-wp" style="font-size:0.78rem;color:var(--purple-mid);margin-bottom:0.75rem;font-style:italic"></div>

    <div class="custom-archetype-adder">
      <button class="btn-secondary" id="btn-show-custom-arch">＋ Create Custom Archetype</button>
      <div id="custom-archetype-form" style="display:none">
        <div class="custom-arch-fields">
          <input type="text" id="f-custom-arch-name" placeholder="Archetype name\u2026" />
          <input type="text" id="f-custom-arch-wp" placeholder="Willpower condition (optional)\u2026" />
          <textarea id="f-custom-arch-desc" placeholder="Description (optional)\u2026" rows="2"></textarea>
        </div>
        <div class="custom-arch-actions">
          <button class="btn-primary" id="btn-custom-arch-submit">Add to Grid</button>
          <button class="btn-secondary" id="btn-custom-arch-cancel">Cancel</button>
        </div>
      </div>
    </div>`;
  },

  // ── The Fallen: origin, prior faction and sect (Book of the Fallen) ─────────
  // Replaces the three-tab affiliation picker for a Nephandus. The Fallen path is
  // entered from its own card on the character-type page, behind the content
  // gate, so the other three affiliations are deliberately not offered here —
  // except as the prior faction a Barabbus Fell from.
  renderFallenSelector() {
    const c = this.char;
    const rules = objOr(c._chronicleRules?.nephandi);
    const originAllowed = id => !Array.isArray(rules.allowedOrigins) || !rules.allowedOrigins.length || rules.allowedOrigins.includes(id);
    const sectAllowed   = id => !Array.isArray(rules.allowedSects)   || !rules.allowedSects.length   || rules.allowedSects.includes(id);

    const originHtml = FALLEN.ORIGINS.map(o => {
      const restricted = !originAllowed(o.id);
      return `
      <button type="button" class="fallen-origin-card ${c.nephandi_origin === o.id ? 'selected' : ''} ${restricted ? 'fallen-restricted' : ''}"
              data-origin="${o.id}" ${restricted ? 'title="Not allowed in this Chronicle"' : ''}>
        <span class="fallen-origin-name">${escHtml(o.name)}</span>
        <span class="fallen-origin-summary">${escHtml(o.summary)}</span>
        <span class="page-ref">BotF p. ${o.page}</span>
        ${restricted ? '<span class="trad-restricted-notice">Not allowed in this Chronicle</span>' : ''}
      </button>`;
    }).join('');

    // Barabbi keep the faction they betrayed, and with it their affinity Sphere.
    const priorOptions = Object.entries(NEPHANDI_PRIOR_GROUPS).map(([group, names]) => `
      <optgroup label="${FACTION_LABEL[group] || group}">
        ${names.map(n => `<option value="${escHtml(n)}" ${c.nephandi_prior_faction === n ? 'selected' : ''}>${escHtml(n)}</option>`).join('')}
      </optgroup>`).join('');
    const priorHtml = c.nephandi_origin === 'barabbi' ? `
      <div class="form-group fallen-prior">
        <label class="form-label" for="fallen-prior-faction">Fell from <span class="form-hint">(a Barabbus keeps the focus — and the Affinity Sphere — of the faction they betrayed)</span></label>
        <select id="fallen-prior-faction" class="form-input">
          <option value="">— choose the faction they betrayed —</option>
          ${priorOptions}
        </select>
      </div>` : '';

    const sectCard = s => {
      const restricted = !sectAllowed(s.id);
      return `
      <div class="tradition-card fallen-sect-card ${c.tradition === s.name ? 'selected' : ''} ${restricted ? 'tradition-card-restricted' : ''}"
           data-sect="${escHtml(s.name)}">
        <div class="trad-name">${escHtml(s.name)}</div>
        <div class="trad-spheres">${escHtml(s.subtitle)}</div>
        <div class="trad-desc">${escHtml(s.description)}</div>
        <div class="page-ref" style="margin-top:0.35rem">BotF p. ${s.page}</div>
        ${restricted ? '<div class="trad-restricted-notice">Not allowed in this Chronicle</div>' : ''}
        <button type="button" class="trad-expand" aria-expanded="false" aria-label="Show description for ${escHtml(s.name)}">▾</button>
      </div>`;
    };

    const groups = FALLEN.sectGroups().map(g => `
      <div class="fallen-sect-group">
        <div class="fallen-sect-group-title">${escHtml(g)}</div>
        <div class="tradition-grid">${FALLEN.sectsInGroup(g).map(sectCard).join('')}</div>
      </div>`).join('');

    return `
    <div class="affil-intro" style="margin-bottom:0.75rem">
      <p style="font-size:0.85rem;color:var(--text-dim);margin:0;flex:1 1 220px">The Fallen walk the same nine Spheres as any mage — read through the Qlippoth. First, how they Fell. <span class="page-ref">BotF pp. 55–58</span></p>
      <button type="button" class="consult-fates-btn" onclick="Tarot.open()" title="Draw a five-card spread for character inspiration">✦ Consult the Fates</button>
    </div>
    <div class="fallen-origin-grid">${originHtml}</div>
    ${priorHtml}
    <div class="fallen-sects">
      <p class="fallen-sects-lead">And which of the Fallen they run with. <span class="page-ref">BotF pp. 68–91</span></p>
      ${groups}
    </div>`;
  },

  renderAffiliationSelector() {
    const c = this.char;
    if (this._isNephandi()) return this.renderFallenSelector();
    const normFac = normalizeAllowedFactions(this.char._chronicleRules?.allowedFactions);

    const tabs = [
      { id: 'Traditions', label: 'The Traditions' },
      { id: 'Technocracy', label: 'Technocratic Union' },
      { id: 'Disparates', label: 'Disparate Crafts' },
    ];

    const tabHtml = tabs.map(t => {
      const restricted = !factionAllowed(normFac, t.id);
      return `<button class="affil-tab ${c.affiliation === t.id ? 'active' : ''} ${restricted ? 'affil-tab-restricted' : ''}"
        data-affil="${t.id}" ${restricted ? 'title="Not allowed in this Chronicle"' : ''}>${t.label}${restricted ? ' ✕' : ''}</button>`;
    }).join('');

    const renderGroup = (list, type) => list.map(t => {
      const facRestricted  = !factionAllowed(normFac, type);
      const subRestricted  = !subfactionAllowed(normFac, type, t.name);
      const restricted     = facRestricted || subRestricted;
      return `
      <div class="tradition-card ${c.tradition === t.name ? 'selected' : ''} ${restricted ? 'tradition-card-restricted' : ''}" data-tradition="${t.name}" data-type="${type}">
        <div class="trad-name">${t.shortName || t.name}</div>
        ${t.affinitySpheres ? `<div class="trad-spheres">Affinity: ${t.affinitySpheres.join(' / ')}</div>` : ''}
        <div class="trad-desc">${t.description}</div>
        ${t.page ? `<div class="page-ref" style="margin-top:0.35rem">p. ${t.page}</div>` : ''}
        ${restricted ? `<div class="trad-restricted-notice">Not allowed in this Chronicle</div>` : ''}
        <button type="button" class="trad-expand" aria-expanded="false" aria-label="Show description for ${escHtml(t.shortName || t.name)}">▾</button>
      </div>`;
    }).join('');

    // Build restriction notice
    let restrictionNotice = '';
    if (normFac) {
      const parts = Object.entries(normFac).map(([f, subs]) => {
        const label = FACTION_LABEL[f] || f;
        return subs.length ? `${label} (${subs.join(', ')})` : label;
      });
      // Also list blocked factions
      const blocked = ['Traditions','Technocracy','Disparates'].filter(f => !(f in normFac));
      const blockedStr = blocked.map(f => `~~${FACTION_LABEL[f]}~~`).join(', ');
      const notice = [...parts, ...(blocked.length ? [blockedStr] : [])].join(' · ');
      restrictionNotice = `<div class="affil-restriction-notice">This Chronicle restricts characters to: <strong>${notice}</strong></div>`;
    }

    return `
    <div class="affil-intro" style="margin-bottom:0.75rem">
      <p style="font-size:0.85rem;color:var(--text-dim);margin:0;flex:1 1 220px">Choose your mage's affiliation — the Traditions, the Technocratic Union, or the Disparate Crafts. <span class="page-ref">p. 254</span></p>
      <button type="button" class="consult-fates-btn" onclick="Tarot.open()" title="Draw a five-card spread for character inspiration">✦ Consult the Fates</button>
    </div>
    ${restrictionNotice}
    <div class="affiliation-tabs">${tabHtml}</div>
    <div id="tradition-panel-Traditions" class="tradition-grid" style="${c.affiliation !== 'Traditions' ? 'display:none' : ''}">
      ${renderGroup(M20.TRADITIONS, 'Traditions')}
    </div>
    <div id="tradition-panel-Technocracy" class="tradition-grid" style="${c.affiliation !== 'Technocracy' ? 'display:none' : ''}">
      ${renderGroup(M20.TECHNOCRACY, 'Technocracy')}
    </div>
    <div id="tradition-panel-Disparates" class="tradition-grid" style="${c.affiliation !== 'Disparates' ? 'display:none' : ''}">
      ${renderGroup(M20.DISPARATES, 'Disparates')}
    </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 1 — Attributes (p. 258–259)
     ══════════════════════════════════════════════════════════════ */
  renderStep1() {
    const c = this.char;
    const pri = c.attr_priority;

    const priorityHtml = this.renderPrioritySorter(
      ['Physical', 'Social', 'Mental'],
      pri,
      'attr_priority',
      { primary: 7, secondary: 5, tertiary: 3 }
    );

    const blocks = ['Physical', 'Social', 'Mental'].map(cat => {
      const attrs = M20.ATTRIBUTES[cat.toLowerCase()];
      const rank  = pri.indexOf(cat);
      const totalExtra = [7, 5, 3][rank] || 0;
      const lb = this._lockedBaselines;
      const rawUsed  = attrs.reduce((sum, a) => sum + Math.max(0, (c[a.id] || 1) - 1), 0);
      const bonusUsed = attrs.reduce((sum, a) => sum + (lb?.bonusAttrs?.[a.id] || 0), 0);
      const usedExtra  = Math.max(0, rawUsed - bonusUsed);
      const remaining  = totalExtra - usedExtra;
      const overBy     = Math.max(0, -remaining);
      const displayRem = Math.max(0, remaining);
      const bonusLines = this._chronicleBonusLines('attribute');
      const bonusHtml  = bonusLines.length ? `<span class="chronicle-bonus-notice">${bonusLines.join(' · ')} <span class="cb-free">(chronicle, free)</span></span>` : '';
      return `
      <div class="attr-block">
        <div class="attr-block-header">
          <span class="attr-block-title">${cat}</span>
          <span class="attr-block-points">
            <span class="pts">${displayRem}</span> / ${totalExtra} pts remaining
            ${overBy > 0 ? `<span class="pts-freebie">+${overBy} via freebies</span>` : ''}
          </span>
        </div>
        ${bonusHtml}
        ${attrs.map(a => {
          const val = c[a.id] || 1;
          const levelDesc = a.levels ? a.levels[val - 1] : a.description;
          return `
        <div class="attr-row" data-attr-id="${a.id}">
          <div class="attr-row-main">
            <div class="attr-info">
              <div class="attr-name">${a.name}
                <span class="info-tip" data-tip="${escHtml(a.description)}">?</span>
              </div>
              <div class="attr-desc">${levelDesc}</div>
            </div>
            ${dotsClickable(val, 5, null, '')}
          </div>
          <div class="specialty-row" ${val < 4 ? 'style="display:none"' : ''}>
            <input class="specialty-input" list="spec-${a.id}" data-specialty-for="${a.id}"
              placeholder="Specialty\u2026" value="${c.specialties[a.id] || ''}">
            <datalist id="spec-${a.id}">${(a.specialties || []).map(s => `<option value="${s}">`).join('')}</datalist>
          </div>
        </div>`;
        }).join('')}
      </div>`;
    }).join('');

    return `
    ${this.stepHeader('Attributes',
      M20.QUOTES.step2,
      `Rank your three Attribute categories as <strong>Primary (7 pts)</strong>, <strong>Secondary (5 pts)</strong>, and <strong>Tertiary (3 pts)</strong>. All attributes begin at 1. Distribute the bonus points within each category. Maximum 5 dots per attribute. <span class="page-ref">M20 p. 258</span>`)}
    ${priorityHtml}
    <div class="attr-block-grid">${blocks}</div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 2 — Abilities (p. 259)
     ══════════════════════════════════════════════════════════════ */
  renderStep2() {
    const c = this.char;
    const pri = c.ability_priority;
    const abilityMap  = { Talents: 'talents',    Skills: 'skills',    Knowledges: 'knowledges' };
    const abilityData = { Talents: M20.TALENTS,  Skills: M20.SKILLS,  Knowledges: M20.KNOWLEDGES };
    const secondaryData = {
      Talents:    M20.SECONDARY_TALENTS,
      Skills:     M20.SECONDARY_SKILLS,
      Knowledges: M20.SECONDARY_KNOWLEDGES,
    };

    const matchedPracticeS2 = M20.PRACTICES.find(p => p.name.toLowerCase() === (c.practice || '').toLowerCase());
    const suggestedAbilityIds = new Set(matchedPracticeS2?.abilities || []);

    const priorityHtml = this.renderPrioritySorter(
      ['Talents', 'Skills', 'Knowledges'],
      pri,
      'ability_priority',
      { primary: 13, secondary: 9, tertiary: 5 }
    );

    const abilityRow = (a, key, isSecondary = false, isCustom = false, isChronicle = false) => {
      const val       = c[key][a.id] || 0;
      const isGeneral = GENERAL_ABILITY_IDS.has(a.id);
      const specThreshold = isGeneral ? 1 : 4;
      const levelDesc = (val > 0 && a.levels) ? a.levels[val - 1]
                      : (val > 0 ? a.description : '');
      const wscLabel  = isGeneral
        ? `<div class="wsc-label">Free Specialty <span class="wsc-rule">Well-Skilled Craftsman · p. 279</span></div>`
        : '';
      const specRow = `<div class="specialty-row" ${val < specThreshold ? 'style="display:none"' : ''}>
            ${wscLabel}
            <input class="specialty-input" list="spec-${a.id}" data-specialty-for="${a.id}"
              placeholder="Specialty\u2026" value="${c.specialties[a.id] || ''}">
            <datalist id="spec-${a.id}">${(a.specialties || []).map(s => `<option value="${s}">`).join('')}</datalist>
          </div>`;
      const removeBtn = (isSecondary || isCustom)
        ? `<button class="btn-remove-secondary${isCustom ? ' btn-remove-custom' : ''}" data-ability-id="${a.id}" data-category="${key}" title="Remove ${a.name}">\u00d7</button>`
        : '';
      const isSuggestedAbility = suggestedAbilityIds.has(a.id);
      return `
        <div class="attr-row${isSecondary ? ' secondary-ability-row' : ''}" data-ability="${a.id}" data-category="${key}">
          <div class="attr-row-main">
            <div class="attr-info">
              <div class="attr-name">${a.name}
                ${isSecondary ? '<span class="secondary-badge">Secondary</span>' : ''}
                ${isCustom ? '<span class="secondary-badge">Custom</span>' : ''}
                ${isChronicle ? '<span class="secondary-badge chronicle-badge">Chronicle</span>' : ''}
                ${isSuggestedAbility ? `<span class="suggested-badge" title="Suggested from ${matchedPracticeS2.name}">✦</span>` : ''}
                <span class="info-tip" data-tip="${escHtml(a.description)}">?</span>
              </div>
              <div class="attr-desc">${levelDesc}</div>
            </div>
            <div style="display:flex;align-items:center;gap:0.4rem">
              ${dotsClickable(val, 3, null, '')}
              ${removeBtn}
            </div>
          </div>
          ${specRow}
        </div>`;
    };

    const blocks = ['Talents', 'Skills', 'Knowledges'].map(cat => {
      const key     = abilityMap[cat];
      const data    = abilityData[cat];
      const secAll  = secondaryData[cat];
      // Secondary abilities already added: any whose ID is present in c[key]
      const secAdded     = secAll.filter(a => c[key][a.id] !== undefined);
      const secAvailable = secAll.filter(a => c[key][a.id] === undefined && !PrismUI.removedAbility(c, a.id));

      const rank      = pri.indexOf(cat);
      const total     = [13, 9, 5][rank] || 0;
      // Primary + secondary + custom abilities all draw from the same creation pool
      const primaryUsed = data.reduce((sum, a) => sum + (c[key][a.id] || 0), 0);
      const secUsed     = secAll.filter(a => c[key][a.id] !== undefined)
                                .reduce((sum, a) => sum + (c[key][a.id] || 0), 0);
      const custIds     = Object.keys(c.custom_ability_names || {}).filter(id => c[key][id] !== undefined);
      const custUsed    = custIds.reduce((sum, id) => sum + (c[key][id] || 0), 0);
      const chronAbils  = this.effectiveCustomAbilities(key);
      const chronUsed   = chronAbils.reduce((sum, a) => sum + (c[key][a.id] || 0), 0);
      // Subtract chronicle bonus dots so they don't count against the allocation pool
      const lb = this._lockedBaselines;
      const allAbilIds = [
        ...data.map(a => a.id),
        ...secAll.filter(a => c[key][a.id] !== undefined).map(a => a.id),
        ...custIds,
        ...chronAbils.map(a => a.id),
      ];
      const bonusUsed = allAbilIds.reduce((sum, id) => sum + (lb?.bonusAbilities?.[id] || 0), 0);
      const used        = Math.max(0, primaryUsed + secUsed + custUsed + chronUsed - bonusUsed);
      const remaining   = total - used;
      const overBy      = Math.max(0, -remaining);
      const displayRem  = Math.max(0, remaining);

      const bonusLinesAbil = this._chronicleBonusLines([key === 'talents' ? 'talent' : key === 'skills' ? 'skill' : 'knowledge', 'any_ability']);
      const bonusHtmlAbil  = bonusLinesAbil.length ? `<div class="chronicle-bonus-notice">${bonusLinesAbil.join(' · ')} <span class="cb-free">(chronicle, free)</span></div>` : '';

      const adderHtml = `
        ${secAvailable.length > 0 ? `
        <div class="secondary-ability-adder">
          <select class="secondary-add-select" data-category="${key}">
            <option value="">\uff0b Add Secondary Ability\u2026</option>
            ${secAvailable.map(a => `<option value="${a.id}">${a.name}</option>`).join('')}
          </select>
        </div>` : ''}
        <div class="secondary-ability-adder custom-ability-adder">
          <input class="custom-ability-input" type="text" placeholder="\u270e Custom ability name\u2026" data-category="${key}" maxlength="40" />
          <button class="btn-add-custom" data-category="${key}">\uff0b Add</button>
        </div>`;

      return `
      <div class="attr-block">
        <div class="attr-block-header">
          <span class="attr-block-title">${cat}</span>
          <span class="attr-block-points">
            <span class="pts">${displayRem}</span> / ${total} pts · max 3 per ability
            ${overBy > 0 ? `<span class="pts-freebie">+${overBy} via freebies</span>` : ''}
          </span>
        </div>
        ${bonusHtmlAbil}
        ${data.map(a => abilityRow(a, key, false)).join('')}
        ${secAdded.map(a => abilityRow(a, key, true)).join('')}
        ${custIds.map(id => {
          const name = (c.custom_ability_names || {})[id] || id;
          return abilityRow({ id, name, levels: null, specialties: [], description: 'Custom ability' }, key, true, true);
        }).join('')}
        ${chronAbils.map(a => abilityRow({ id: a.id, name: a.name, levels: null, specialties: [], description: 'Chronicle ability' }, key, false, false, true)).join('')}
        ${adderHtml}
      </div>`;
    }).join('');

    return `
    ${this.stepHeader('Abilities',
      M20.QUOTES.step3,
      `Rank Talents, Skills, and Knowledges as <strong>Primary (13 pts)</strong>, <strong>Secondary (9 pts)</strong>, and <strong>Tertiary (5 pts)</strong>. Maximum <strong>3 dots</strong> in any Ability at character creation. Secondary Abilities are optional and cost <strong>3 freebie pts/dot</strong> — add them below each group. <span class="page-ref">M20 p. 259, 275</span>`)}
    ${priorityHtml}
    <div class="attr-block-grid">${blocks}</div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 3 — Advantages / Backgrounds (p. 259, 301–328)
     ══════════════════════════════════════════════════════════════ */
  renderStep3() {
    const c = this.char;
    const aff = c.affiliation || 'Traditions';
    const totalDots = M20.CREATION.backgroundDots;
    const customChronBgs = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name);
    const chronBgIds = new Set(customChronBgs.map(bg => bg.id));
    // Filter out multi-instance backgrounds (Wonder) — they get their own section below
    const allBgs = [...filteredBackgrounds(aff), ...customChronBgs.map(bg => ({ id: bg.id, name: bg.name, description: bg.description || '', max: bg.max || 5, doubleCost: false, levels: [] }))]
      .filter(bg => !bg.multiInstance);
    const lb = this._lockedBaselines;
    // Include wonder dots (stored in c.backgrounds.wonder) in the total count
    const rawBgDots  = allBgs.reduce((s, bg) => s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1), 0)
      + (c.backgrounds.wonder || 0);
    const bonusBgDots = allBgs.reduce((s, bg) => s + (lb?.bonusBgs?.[bg.id] || 0), 0)
      + (lb?.bonusBgs?.wonder || 0);
    const usedDots = Math.max(0, rawBgDots - bonusBgDots);
    const remaining = totalDots - usedDots;
    const bgOverBy = Math.max(0, -remaining);
    const bgDisplayRem = Math.max(0, remaining);
    const bonusBgLines = this._chronicleBonusLines('background');
    const bonusBgHtml  = bonusBgLines.length ? `<div class="chronicle-bonus-notice">${bonusBgLines.join(' · ')} <span class="cb-free">(chronicle, free)</span></div>` : '';
    const bgRows = allBgs.map(bg => {
      const val = c.backgrounds[bg.id] || 0;
      const dispName = bgDisplayName(bg, aff);
      const bgMax = bg.max || 5;
      const levelDesc = bg.levels && val > 0 ? bg.levels[val - 1] : bg.description;
      const isChronBg = chronBgIds.has(bg.id);
      return `
      <div class="attr-row" data-bg="${bg.id}" data-bg-max="${bgMax}">
        <div class="attr-info">
          <div class="attr-name">${dispName}
            ${isChronBg ? '<span class="secondary-badge chronicle-badge">Chronicle</span>' : ''}
            ${bg.doubleCost ? '<span style="font-size:0.6rem;color:var(--crimson);margin-left:0.3rem">[2\u00d7 cost]</span>' : ''}
            <span class="info-tip" data-tip="${escHtml(bg.description + (bg.note ? ' (' + bg.note + ')' : ''))}">?</span>
          </div>
          <div class="attr-desc">${levelDesc}</div>
          ${bg.page ? `<div class="page-ref">p. ${bg.page}</div>` : ''}
        </div>
        ${dotsClickable(val, bgMax, null, '')}
      </div>`;
    }).join('');

    return `
    ${this.stepHeader('Advantages',
      M20.QUOTES.step4,
      `Distribute <strong>7 dots</strong> among the Backgrounds below. Each dot represents one level of a background. Backgrounds marked <em>[2× cost]</em> cost two dots per rating during character creation. <span class="page-ref">M20 p. 259, 301–328</span>`)}

    <div class="attr-block">
      <div class="attr-block-header">
        <span class="attr-block-title">Backgrounds <span class="page-ref">p. 301</span></span>
        <span class="attr-block-points">
          <span class="pts" id="bg-remaining">${bgDisplayRem}</span> / ${totalDots} pts remaining
          ${bgOverBy > 0 ? `<span class="pts-freebie" id="bg-freebie-note">+${bgOverBy} via freebies</span>` : '<span class="pts-freebie" id="bg-freebie-note" style="display:none">+0 via freebies</span>'}
        </span>
      </div>
      ${bonusBgHtml}
      ${this._listSearchHTML('backgrounds', '#bg-rows', '.attr-row', 'backgrounds')}
      <div id="bg-rows">${bgRows}</div>
      ${this.char.chronicle_id || this.char._join_code ? `<p class="chron-rules-hint bg-web-hint">Allies, Contacts, Mentor, Cult, Sanctum, Node and the like go on your
        chronicle’s Web as blank placeholders when you finish the character. You’ll be asked to name them then, or later from the <strong>Setting</strong> banner on the sheet.</p>`
        : `<p class="chron-rules-hint bg-web-hint">Allies, Contacts, Mentor, Cult, Sanctum, Node and the like can become people and places on a Web: your chronicle’s once you join one,
        or a Web of your own from the sheet.</p>`}
    </div>

    ${this._wonderSectionHTML()}

    <div style="margin-top:1rem;padding:0.8rem;background:var(--bg-raised);border-radius:var(--radius-md);border:1px solid var(--border-dim)">
      <p style="font-size:0.82rem;color:var(--text-dim)">
        <strong style="color:var(--gold-dim)">Note on ${aff === 'Technocracy' ? 'Genius' : 'Avatar'}:</strong>
        Your ${aff === 'Technocracy' ? 'Genius' : 'Avatar'} rating determines your starting Quintessence.
        This will be set automatically in the final step. <span class="page-ref">p. 303</span>
      </p>
    </div>`;
  },

  // ── Practice select options, with optional paradigm-based optgroups ─────────
  _buildPracticeOptsHTML(suggestedIds = []) {
    const opt = p => `<option value="${p.id}">${escHtml(p.name)}</option>`;
    // The Fallen Practices (BotF pp. 139-145). data-prism.js already carries
    // Maleficia and Infernal Sciences for the Prism focus system, so anything
    // M20.PRACTICES already names is dropped rather than listed twice.
    const fallenOpts = (this._isNephandi() && FALLEN)
      ? `<optgroup label="⛧ Fallen Practices">${
          FALLEN.practicesNotIn(M20.PRACTICES.map(p => p.name)).map(opt).join('')
        }</optgroup>`
      : '';
    if (!suggestedIds.length) {
      return M20.PRACTICES.map(opt).join('') + fallenOpts;
    }
    const suggested = M20.PRACTICES.filter(p => suggestedIds.includes(p.id));
    const others    = M20.PRACTICES.filter(p => !suggestedIds.includes(p.id));
    return `<optgroup label="✦ Suggested Practices">
        ${suggested.map(opt).join('')}
      </optgroup>
      <optgroup label="Other Practices">
        ${others.map(opt).join('')}
      </optgroup>${fallenOpts}`;
  },

  // ── Paradigm select options, with optional practice-based optgroups ──────────
  _buildParadigmOptsHTML(suggestedIds = []) {
    const opt = p => `<option value="${p.id}">${escHtml(p.name)}</option>`;
    // Nephandic paradigms and the heresies they grow out of (BotF pp. 127-138).
    const fallenOpts = (this._isNephandi() && FALLEN)
      ? `<optgroup label="⛧ Nephandic Paradigms">${FALLEN.PARADIGMS.map(opt).join('')}</optgroup>`
        + `<optgroup label="⛧ Heresies">${FALLEN.HERESIES.map(opt).join('')}</optgroup>`
      : '';
    if (!suggestedIds.length) {
      return M20.PARADIGMS.map(opt).join('') + fallenOpts;
    }
    const suggested = M20.PARADIGMS.filter(p => suggestedIds.includes(p.id));
    const others    = M20.PARADIGMS.filter(p => !suggestedIds.includes(p.id));
    return `<optgroup label="✦ Suggested Paradigms">
        ${suggested.map(opt).join('')}
      </optgroup>
      <optgroup label="Other Paradigms">
        ${others.map(opt).join('')}
      </optgroup>${fallenOpts}`;
  },

  // ── Resonance item HTML builder (used in creator Step 4 and sheet) ──────────
  _buildResonanceItemHTML(res, idx) {
    const isFirst = idx === 0;
    const r = Math.max(1, res.rating || 1);
    const freeStart = isFirst ? 1 : 0;
    let cost = 0;
    for (let d = freeStart + 1; d <= r; d++) cost += d * 3;
    const costLabel = isFirst && r === 1
      ? '1 free dot'
      : `${cost} freebie${cost !== 1 ? 's' : ''}`;
    const flavorOpts = M20.RESONANCE_FLAVORS.map(f =>
      `<option value="${f.id}" ${res.flavor === f.id ? 'selected' : ''}>${f.id}</option>`
    ).join('');
    const flavorDesc = res.flavor
      ? (M20.RESONANCE_FLAVORS.find(f => f.id === res.flavor)?.desc || '')
      : '';
    const dotsHtml = Array.from({length: 5}, (_, i) => {
      const d = i + 1;
      const isFreebie = isFirst ? d > 1 : true;
      return `<span class="dot ${d <= r ? 'filled' : ''} ${isFreebie ? 'dot-freebie' : 'dot-free'}" `
        + `data-res-idx="${idx}" data-res-dot="${d}" `
        + `title="${isFreebie ? `Costs ${d * 3} freebie pt${d * 3 > 1 ? 's' : ''}` : 'Free dot'}"></span>`;
    }).join('');
    return `<div class="resonance-item" data-res-idx="${idx}">
      <div class="resonance-item-row">
        <input class="resonance-desc-input" type="text" placeholder="One word…"
          value="${(res.description || '').replace(/"/g, '&quot;')}" maxlength="40" data-res-idx="${idx}" />
        <select class="resonance-flavor-select" data-res-idx="${idx}">
          <option value="">— Flavor —</option>
          ${flavorOpts}
        </select>
        <div class="resonance-dots-wrap">${dotsHtml}</div>
        <span class="resonance-cost-tag">${costLabel}</span>
        ${!isFirst ? `<button class="resonance-remove-btn" data-res-idx="${idx}" title="Remove">✕</button>` : ''}
      </div>
      ${flavorDesc ? `<div class="resonance-flavor-desc">${flavorDesc}</div>` : ''}
    </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 4 — Focus & Practice (p. 259)
     ══════════════════════════════════════════════════════════════ */
  renderStep4() {
    const c = this.char;
    const trad = [...M20.TRADITIONS, ...M20.TECHNOCRACY, ...M20.DISPARATES]
      .find(t => t.name === c.tradition);
    const paradigmHint = trad?.paradigm || '';

    // Ensure resonance is initialized
    if (!Array.isArray(c.resonance) || c.resonance.length === 0) {
      c.resonance = [{ description: '', flavor: '', rating: 1 }];
    }
    const resonanceListHTML = c.resonance.map((r, i) => this._buildResonanceItemHTML(r, i)).join('');

    const selectedInstruments = Array.isArray(c.instruments) ? c.instruments : [];
    // The Fallen add six Malign Instruments (BotF pp. 146-150). They join the
    // standard list rather than replacing it: a Nephandus still burns candles.
    const fallenInstruments = (this._isNephandi() && FALLEN)
      ? FALLEN.INSTRUMENTS.map(i => i.name).filter(n => !M20.INSTRUMENTS.includes(n))
      : [];
    const instrumentList = [...M20.INSTRUMENTS, ...fallenInstruments];
    const builtinSet = new Set(instrumentList);
    const customInstruments = selectedInstruments.filter(i => !builtinSet.has(i));

    // Paradigm dropdown — match ALL current practices, use first for paradigm suggestions
    const matchedPractices = (c.practices || [])
      .map(name => M20.PRACTICES.find(p => p.name.toLowerCase() === name.toLowerCase()))
      .filter(Boolean);
    const matchedPractice = matchedPractices[0] || null; // first practice drives paradigm hints
    const paradigmOpts = this._buildParadigmOptsHTML(matchedPractice?.paradigms || []);

    // Union instrument suggestions across ALL practices
    const suggestedInstruments = new Set(matchedPractices.flatMap(p => p.instruments || []));

    const builtinRows = instrumentList.map(inst => {
      const checked = selectedInstruments.includes(inst);
      const safeId  = inst.replace(/[^a-zA-Z0-9]/g, '_');
      const isSuggestedInst = suggestedInstruments.has(inst);
      const isMalign = fallenInstruments.includes(inst);
      return `<label class="instrument-item ${checked ? 'checked' : ''}${isSuggestedInst ? ' suggested-instrument' : ''}${isMalign ? ' instrument-item-malign' : ''}" for="inst-${safeId}">
        <input type="checkbox" id="inst-${safeId}" value="${inst}" ${checked ? 'checked' : ''} />
        <span class="inst-text">${inst}${isSuggestedInst ? `<span class="suggested-badge" title="Suggested from ${matchedPractice.name}">✦</span>` : ''}</span>
      </label>`;
    }).join('');

    const customRows = customInstruments.map(inst => {
      const safeId = 'custom_' + inst.replace(/[^a-zA-Z0-9]/g, '_');
      return `<label class="instrument-item instrument-item-custom checked" for="inst-${safeId}">
        <input type="checkbox" id="inst-${safeId}" value="${inst}" checked data-custom="true" />
        ${inst}
        <button class="instrument-tag-remove" data-instrument="${inst.replace(/"/g, '&quot;')}" title="Remove">\u00d7</button>
      </label>`;
    }).join('');

    const instrumentRows = builtinRows + customRows;

    // Build ability ID→name lookup for hint display
    const abilityIdToName = Object.fromEntries(ALL_ABILITY_DEFS.map(a => [a.id, a.name]));

    // Aggregate hints across all matched practices
    const allHintAbilities   = [...new Set(matchedPractices.flatMap(p => p.abilities.map(id => abilityIdToName[id] || id)))];
    const allHintInstruments = [...new Set(matchedPractices.flatMap(p => p.instruments || []))];
    const practiceHintHTML = matchedPractices.length
      ? `<div class="practice-hint" id="practice-hint">
           <span class="practice-hint-label">Suggested abilities:</span> ${allHintAbilities.join(', ')} &middot;
           <span class="practice-hint-label">Common instruments:</span> ${allHintInstruments.join(', ')}
         </div>`
      : `<div class="practice-hint" id="practice-hint" style="display:none"></div>`;

    // Practices list HTML
    const practicesListHTML = (c.practices || []).length
      ? (c.practices || []).map((name, i) => {
          const entry = M20.PRACTICES.find(p => p.name === name);
          return `<div class="practice-tag">
            <span class="practice-tag-name">${escHtml(name)}</span>
            ${entry ? `<span class="practice-tag-source">p. ${entry.page}</span>` : ''}
            <button class="practice-tag-remove" data-idx="${i}" title="Remove">×</button>
          </div>`;
        }).join('')
      : `<p class="practice-empty-hint">No practices added yet — use the dropdown below.</p>`;

    // Try to infer the active paradigm from stored paradigm text (chosen from preset)
    const activeParadigm = M20.PARADIGMS.find(p => c.paradigm && c.paradigm.startsWith(p.desc));
    const suggestedPracticeIds = activeParadigm
      ? M20.PRACTICES.filter(p => p.paradigms.includes(activeParadigm.id)).map(p => p.id)
      : [];
    const practiceOpts = this._buildPracticeOptsHTML(suggestedPracticeIds);
    const practiceFromParadigmNote = activeParadigm
      ? `<div class="practice-paradigm-note" id="practice-from-paradigm-note">✦ Suggested practices for <em>${activeParadigm.name}</em> appear at the top of the list above.</div>`
      : `<div class="practice-paradigm-note" id="practice-from-paradigm-note" style="display:none"></div>`;

    const prismMode = PrismUI.isPrism(c);
    const coreFocusHTML = `
    <div class="form-group" style="margin-bottom:1.2rem">
      <label>Paradigm — "What do you believe reality is?" <span class="ref">p. 568</span></label>
      ${trad ? `<div style="font-size:0.78rem;color:var(--purple-dim);font-style:italic;margin-bottom:0.4rem">${trad.name} paradigm: "${paradigmHint}"</div>` : ''}
      <select id="f-paradigm-select" style="margin-bottom:0.5rem">
        <option value="">— Choose a common paradigm —</option>
        ${paradigmOpts}
        <option value="custom">Custom (write your own)</option>
      </select>
      ${matchedPractice ? `<div class="practice-paradigm-note" id="paradigm-practice-note">✦ Suggested paradigms for <em>${matchedPractice.name}</em> appear at the top of the list above.</div>` : `<div class="practice-paradigm-note" id="paradigm-practice-note" style="display:none"></div>`}
      <textarea id="f-paradigm" rows="4" placeholder="Describe your mage's core belief about the nature of reality and magic…">${escHtml(c.paradigm)}</textarea>
    </div>

    <div class="form-group" style="margin-bottom:1.5rem">
      <label>Practice — "How do you work your magic?" <span class="ref">p. 573</span></label>
      <p style="font-size:0.82rem;color:var(--text-dim);margin:0.2rem 0 0.55rem">
        Most mages follow a single Practice. Some work across multiple disciplines.
      </p>
      <div id="practices-list" class="practices-list">${practicesListHTML}</div>
      <div class="practice-adder-row">
        <select id="f-practice-select">
          <option value="">＋ Add a practice…</option>
          ${practiceOpts}
          <option value="custom">Custom (write your own)…</option>
        </select>
      </div>
      ${practiceFromParadigmNote}
      <div class="practice-custom-adder" id="practice-custom-adder" style="display:none">
        <input type="text" id="f-practice-custom" placeholder="Enter practice name…" />
        <button class="btn-secondary btn-sm" id="btn-add-practice-custom">＋ Add</button>
        <button class="btn-ghost btn-sm" id="btn-cancel-practice-custom">Cancel</button>
      </div>
      ${practiceHintHTML}
    </div>
    `;
    const focusTopHTML = prismMode ? PrismUI.renderFocusSection(c) : coreFocusHTML;
    const stepInstr = prismMode
      ? `Build your mage's <strong>Paradigm</strong> from Tenets and rate the <strong>Practices</strong> they work magick through. Each Practice carries its own common Instruments, so there is no separate Instrument list in this mode. <span class="page-ref">Prism of Focus p. 10, 15, 31</span>`
      : `Define your mage's <strong>Paradigm</strong> (what they believe about the nature of reality), <strong>Practice</strong> (how they work their magic), and <strong>Instruments</strong> (the tools and foci they use). <span class="page-ref">M20 p. 259</span>`;

    return `
    ${this.stepHeader('Focus &amp; Practice',
      M20.QUOTES.step5,
      stepInstr)}

    ${focusTopHTML}

    ${prismMode ? '' : `
    <div style="margin-bottom:0.6rem">
      <label>Instruments — Tools &amp; Foci <span class="ref">p. 259</span></label>
      <p style="font-size:0.82rem;color:var(--text-dim);margin:0.2rem 0 0">
        Narrative tools describing <em>how</em> you work magic. Most mages use roughly 7.
      </p>
    </div>
    <div class="instrument-tally-bar">
      <div class="instrument-tally${selectedInstruments.length >= 7 ? ' at-target' : ''}" id="instrument-tally">
        <span class="inst-count">${selectedInstruments.length}</span>
        <span class="inst-label"> selected</span>
        <span class="inst-hint">${selectedInstruments.length >= 7 ? ' ✓' : ' (~7 recommended)'}</span>
      </div>
    </div>
    ${this._listSearchHTML('instruments', '#instrument-list', '.instrument-item', 'instruments')}
    <div class="instrument-list" id="instrument-list">${instrumentRows}</div>
    <div class="instrument-custom-adder">
      <input type="text" id="f-custom-instrument" placeholder="Add a custom instrument\u2026" />
      <button class="btn-secondary" id="btn-add-instrument">＋ Add</button>
    </div>

    `}

    <div class="resonance-section">
      <label>Resonance <span class="ref">p. 186</span></label>
      <p style="font-size:0.82rem;color:var(--text-dim);margin:0.2rem 0 0.8rem">
        The spiritual imprint of your magic. Your first resonance begins at 1 dot for free.
        Raising a resonance costs new rating × 3 freebie points. Adding another resonance costs 3 freebies for its first dot.
      </p>
      <div id="resonance-list">${resonanceListHTML}</div>
      <button class="resonance-add-btn" id="btn-add-resonance">＋ Add Resonance <span class="resonance-add-cost">(3 freebies)</span></button>
    </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 5 — Spheres (p. 259, 512–527)
     ══════════════════════════════════════════════════════════════ */
  renderStep5() {
    const c = this.char;

    // Determine affinity sphere options from tradition / affiliation
    const isDisparate = c.affiliation === 'Disparates';
    // Nephandic sects grant no Affinity Sphere of their own (the Book of the Fallen
    // never assigns one). A Barabbus keeps the affinity of the faction they
    // betrayed; the Caul-Born and Widderslainte, having had none, choose freely —
    // the same latitude Disparates already get.
    const isFallen = this._isNephandi();
    const priorTrad = isFallen
      ? [...M20.TRADITIONS, ...M20.TECHNOCRACY].find(t => t.name === c.nephandi_prior_faction)
      : null;
    const freeAffinity = isDisparate
      || (isFallen && c.nephandi_origin && c.nephandi_origin !== 'barabbi')
      || (isFallen && c.nephandi_prior_affiliation === 'Disparates');
    const trad = isFallen ? priorTrad
      : [...M20.TRADITIONS, ...M20.TECHNOCRACY].find(t => t.name === c.tradition);
    const affinitySpheres = freeAffinity
      ? M20.SPHERES.map(s => s.name)   // Disparates, Caul-Born and Widderslainte may choose any Sphere
      : (trad?.affinitySpheres || []);

    // Auto-select affinity sphere if tradition has exactly one option and none set yet
    // Normalize to lowercase ID (old chars may have stored proper-cased name)
    if (c.affinity_sphere) c.affinity_sphere = c.affinity_sphere.toLowerCase();
    let selectedAffinity = c.affinity_sphere;
    if (!selectedAffinity && affinitySpheres.length === 1) {
      selectedAffinity = affinitySpheres[0].toLowerCase();
      c.affinity_sphere = selectedAffinity;
    }

    const totalDots = M20.CREATION.sphereDots;
    const lb5 = this._lockedBaselines;
    const rawSphDots  = Object.values(c.spheres).reduce((s, v) => s + v, 0);
    const bonusSphDots = M20.SPHERES.reduce((s, sph) => s + (lb5?.bonusSpheres?.[sph.id] || 0), 0);
    const usedDots  = Math.max(0, rawSphDots - bonusSphDots);
    const remaining = totalDots - usedDots;
    const sphOverBy = Math.max(0, -remaining);
    const sphDisplayRem = Math.max(0, remaining);

    // Affinity sphere selector for multiple options (includes Disparates — all spheres)
    let affinitySelectHtml = '';
    if (affinitySpheres.length > 1) {
      const opts = affinitySpheres.map(s => { const sid = s.toLowerCase(); return `<option value="${sid}" ${selectedAffinity === sid ? 'selected' : ''}>${s}</option>`; }).join('');
      const hint = isFallen && freeAffinity
        ? `Having never served a faction, ${escHtml(FALLEN.originById(c.nephandi_origin)?.name || 'the Fallen')} may claim any Sphere as their Affinity.`
        : isFallen
        ? `A Barabbus keeps the Affinity Sphere of the ${escHtml(c.nephandi_prior_faction)} — corrupted, not replaced.`
        : isDisparate
        ? 'As a Disparate, you may choose any Sphere as your Affinity Sphere.'
        : 'Your Affinity Sphere receives its first dot free. It costs 7 XP per dot (vs. 8 for other spheres).';
      affinitySelectHtml = `
      <div class="form-group" style="margin-bottom:1rem">
        <label>Choose Affinity Sphere <span class="ref">p. 259</span></label>
        <select id="affinity-select">
          <option value="">— Select Affinity Sphere —</option>${opts}
        </select>
        <p style="font-size:0.78rem;color:var(--text-dim);margin-top:0.3rem">${hint}</p>
      </div>`;
    }

    // Dual Affiliation: a second Affinity Sphere (any sphere but the first)
    const dual = hasDualAffiliation(c);
    if (!dual) c.affinity_sphere_2 = '';
    else if (c.affinity_sphere_2) c.affinity_sphere_2 = c.affinity_sphere_2.toLowerCase();
    if (dual) {
      const opts2 = M20.SPHERES.filter(s => s.id !== selectedAffinity)
        .map(s => `<option value="${s.id}" ${c.affinity_sphere_2 === s.id ? 'selected' : ''}>${sphereDisplayName(s, c)}</option>`).join('');
      affinitySelectHtml += `
      <div class="form-group" style="margin-bottom:1rem">
        <label>Second Affinity Sphere <span class="ref">Dual Affiliation · BoS p. 82</span></label>
        <select id="affinity-select-2">
          <option value="">— Select Second Affinity Sphere —</option>${opts2}
        </select>
        <p style="font-size:0.78rem;color:var(--text-dim);margin-top:0.3rem">Your Dual Affiliation Merit grants a second Affinity Sphere, usually drawn from your other group. It is raised at the Affinity rate (7 XP per dot).</p>
      </div>`;
    }

    // Qlippothic Spheres are flavour: the Book of the Fallen is explicit that
    // "there's no rules-based difference" (p. 103). Sphere names, ratings and
    // systems are untouched; a Nephandus just sees which Qlipha each answers to.
    const qlipha = id => (isFallen && FALLEN) ? FALLEN.qliphaForSphere(id) : null;

    const sphereCards = M20.SPHERES.map(sphere => {
      const val = c.spheres[sphere.id] || 0;
      const isAffinity = (!!selectedAffinity && sphere.id === selectedAffinity)
        || (dual && !!c.affinity_sphere_2 && sphere.id === c.affinity_sphere_2);
      const rankName = val > 0 ? (sphere.ranks[val - 1]?.name || '') : 'Unlearned';

      const sphereImgName = sphere.name.replace(/\s+/g, '');
      return `
      <div class="sphere-card ${isAffinity ? 'affinity' : ''}" data-sphere="${sphere.id}">
        <div class="sphere-card-bg" style="background-image:url('/images/Sphere${sphereImgName}.webp')"></div>
        <div class="sphere-card-header">
          <span class="sphere-name">${sphereDisplayName(sphere, c)}</span>
          ${isAffinity ? '<span class="sphere-affinity-badge">Affinity ✦</span>' : ''}
        </div>
        ${sphere.altName ? `<div style="font-size:0.62rem;color:var(--text-faint);margin-bottom:0.3rem">${sphereDisplayName(sphere, c) === sphere.name ? sphere.altName : `${sphere.name} (M20)`}</div>` : ''}
        ${isFallen && qlipha(sphere.id) ? `<div class="sphere-qlipha" title="${escHtml(qlipha(sphere.id).text)}">under ${escHtml(qlipha(sphere.id).qlipha)}</div>` : ''}
        <div class="sphere-rank-name" id="sphere-rank-${sphere.id}">${val > 0 ? rankName : '<em>Unlearned</em>'}</div>
        <div style="margin:0.5rem 0">${dotsClickable(val, 3, null, 'sphere-dots')}</div>
        <div class="specialty-row" style="display:none">
          <input class="specialty-input" list="spec-${sphere.id}" data-specialty-for="${sphere.id}"
            placeholder="Specialty\u2026" value="${c.specialties[sphere.id] || ''}">
          <datalist id="spec-${sphere.id}">${(sphere.specialties || []).map(s => `<option value="${s}">`).join('')}</datalist>
        </div>
        <div class="page-ref" style="margin-top:0.25rem">p. ${sphere.page}</div>
      </div>`;
    }).join('');

    return `
    ${this.stepHeader(isFallen ? 'Qlippothic Spheres' : 'Spheres',
      M20.QUOTES.step6,
      `Distribute <strong>${totalDots} dots</strong> among the Spheres. Your <strong>Affinity Sphere</strong> receives its first dot automatically (included in the 6). Maximum 5 dots per Sphere.${
        isFallen ? ' The Fallen work the same nine Arts; only the Qlipha each answers to differs.' : ''
      } <span class="page-ref">M20 p. 259, 512–527${isFallen ? ' · BotF p. 104' : ''}</span>`)}

    ${affinitySelectHtml}

    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem">
      <span style="font-size:0.85rem;color:var(--text-dim)">Affinity Sphere: <strong style="color:var(--gold-mid)">${selectedAffinity || 'Not set'}</strong></span>
      <span style="font-size:0.85rem;color:var(--text-dim)">Arete: <strong style="color:var(--gold-mid)" id="sphere-step-arete">${c.arete || 1}</strong> <span style="color:var(--text-faint);font-size:0.75rem">(follows highest Sphere)</span></span>
      <span class="attr-block-points">
        <span class="pts" id="sphere-remaining">${sphDisplayRem}</span> / ${totalDots} pts remaining
        ${sphOverBy > 0 ? `<span class="pts-freebie" id="sphere-freebie-note">+${sphOverBy} via freebies</span>` : '<span class="pts-freebie" id="sphere-freebie-note" style="display:none">+0 via freebies</span>'}
      </span>
    </div>

    <div class="sphere-grid" id="sphere-grid">
      ${sphereCards}
    </div>

    <div style="margin-top:1.5rem;padding:1rem;background:var(--bg-raised);border-radius:var(--radius-md);border:1px solid var(--border-dim)">
      <div id="sphere-rank-detail" style="font-size:0.85rem;color:var(--text-dim)">
        <em>Click a sphere card above to see its rank descriptions.</em>
      </div>
    </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     STEP 6 — Finishing Touches (p. 259)
     ══════════════════════════════════════════════════════════════ */
  renderStep6() {
    const c = this.char;
    const avatarRating = c.backgrounds['avatar'] || 0;
    if (c.quintessence === 0 && avatarRating > 0) c.quintessence = avatarRating;

    // Chronicle trait caps (fall back to system defaults if not set)
    const chronMaxDots = c._chronicleRules?.maxDots || {};
    const capAttr  = chronMaxDots.attributes  ?? 5;
    const capTal   = chronMaxDots.talents      ?? 5;
    const capSkl   = chronMaxDots.skills       ?? 5;
    const capKnw   = chronMaxDots.knowledges   ?? 5;
    const capBg    = chronMaxDots.backgrounds  ?? 5;
    const capSph   = chronMaxDots.spheres      ?? 3;
    const capArete = chronMaxDots.arete        ?? 3;
    const capWp    = chronMaxDots.willpower    ?? 10;

    // Enforce Arete >= highest sphere rating (M20 core rule, p. 259)
    const minArete = Math.max(1, Object.values(c.spheres || {}).reduce((m, v) => Math.max(m, v), 0));
    if ((c.arete || 1) < minArete) c.arete = minArete;

    // Compute allocation baselines for each category
    const attrPri    = c.attr_priority    || ['Physical','Social','Mental'];
    const abilityPri = c.ability_priority || ['Talents','Skills','Knowledges'];
    const attrAllocs = { Physical: [7,5,3][attrPri.indexOf('Physical')] ?? 0,
                          Social:   [7,5,3][attrPri.indexOf('Social')]   ?? 0,
                          Mental:   [7,5,3][attrPri.indexOf('Mental')]   ?? 0 };
    const abilAllocs = { Talents:    [13,9,5][abilityPri.indexOf('Talents')]    ?? 0,
                          Skills:     [13,9,5][abilityPri.indexOf('Skills')]     ?? 0,
                          Knowledges: [13,9,5][abilityPri.indexOf('Knowledges')] ?? 0 };

    // Lock baselines if not already locked (e.g. when editing an existing character)
    if (!this._lockedBaselines) this._lockBaselines();
    const lb = this._lockedBaselines;
    // Merits & Flaws always render in list view (categorised)

    // Helper: greedily assign creation pool dots to traits (lowest-value first)
    // Used only as fallback; normally locked baselines are used directly.
    const computeTraitBaselines = (ids, getValue, pool, startBaseline) => {
      const baselines = {};
      ids.forEach(id => { baselines[id] = startBaseline; });
      const sorted = [...ids].sort((a, b) => getValue(a) - getValue(b));
      let rem = pool;
      for (const id of sorted) {
        if (rem <= 0) break;
        const above = Math.max(0, getValue(id) - startBaseline);
        const allocated = Math.min(rem, above);
        baselines[id] = startBaseline + allocated;
        rem -= allocated;
      }
      return baselines;
    };

    // Ensure merits/flaws are plain objects (migration safety: handle undefined, null, or legacy arrays)
    if (!c.merits        || Array.isArray(c.merits))        c.merits        = {};
    if (!c.flaws         || Array.isArray(c.flaws))         c.flaws         = {};
    if (!c.merit_labels  || Array.isArray(c.merit_labels))  c.merit_labels  = {};
    // Ensure resonance is valid array (migration safety)
    if (!Array.isArray(c.resonance) || c.resonance.length === 0) {
      c.resonance = [{ description: '', flavor: '', rating: 1 }];
    }

    // Flat attribute specialty lookup: { strength: [...], dexterity: [...], ... }
    const attrSpecMap = {};
    Object.values(M20.ATTRIBUTES).forEach(grp => grp.forEach(a => { attrSpecMap[a.id] = a.specialties || []; }));

    // Helper: dots row for the freebie panel.
    // baseline:     total free threshold (bonus + allocation); dots above cost freebies.
    // bonusCeiling: upper bound of the chronicle-free zone (teal dots).
    // inherentMin:  dots at or below this are inherently free (gold), not teal — used for
    //               attributes which always start at 1 regardless of chronicle rules.
    const fbRow = (id, label, current, max, baseline, costPer, costNote, stat = null, specOptions = null, currentSpec = '', specThreshold = 4, desc = '', bonusCeiling = 0, inherentMin = 0) => {
      // Quintessence is 1 freebie per 4 dots above the Avatar baseline (M20 p. 266)
      const spent     = stat === 'quintessence' ? Math.ceil(Math.max(0, current - baseline) / 4) : Math.max(0, current - baseline) * costPer;
      const dotsHtml  = Array.from({length: max}, (_, i) => {
        const val = i + 1;
        // Chronicle-free: above the inherent min, within the bonus ceiling
        const isBonus  = val > inherentMin && val <= bonusCeiling;
        const isFree   = val <= baseline && !isBonus;            // allocation/inherent (gold)
        const isFilled = val <= current;
        const dotCls   = isBonus ? 'dot-chronicle' : isFree ? 'dot-free' : 'dot-freebie';
        const tipText  = isBonus ? 'Chronicle bonus (free)' : isFree ? 'Free (creation)' : stat === 'quintessence' ? '1 freebie pt per 4 dots' : `Costs ${costPer} freebie pt${costPer>1?'s':''}`;
        return `<span class="dot ${isFilled ? 'filled' : ''} ${dotCls}"
          data-val="${val}" title="${tipText}"></span>`;
      }).join('');
      const costDisplay = spent > 0
        ? `<span class="fb-cost-badge">${spent} pt${spent>1?'s':''}</span>`
        : `<span class="fb-cost-free">free</span>`;
      const dataAttr = stat ? `data-stat="${stat}"` : `data-fb-id="${id}"`;
      const specHtml = specOptions !== null
        ? `<div class="specialty-row fb-specialty-row"${current < specThreshold ? ' style="display:none"' : ''}>` +
          `<input class="specialty-input" list="fb-spec-${id}" data-specialty-for="${id}" ` +
          `placeholder="Specialty\u2026" value="${currentSpec}">` +
          `<datalist id="fb-spec-${id}">${specOptions.map(s => `<option value="${s}">`).join('')}</datalist>` +
          `</div>`
        : '';
      return `
      <div class="fb-row" ${dataAttr} data-baseline="${baseline}" data-cost="${costPer}" data-max="${max}">
        <div class="fb-row-label">
          <span>${label}</span>
          <span class="fb-row-desc">${desc}</span>
        </div>
        <span class="dots" data-max="${max}">${dotsHtml}</span>
        <span class="fb-cost-hint fb-row-rate">${costNote || ''}</span>
        <div class="fb-row-cost">${costDisplay}</div>
      </div>${specHtml}`;
    };

    // Attribute rows — grouped
    const attrGroups = [
      { label: 'Physical', ids: [['strength','Strength'],['dexterity','Dexterity'],['stamina','Stamina']] },
      { label: 'Social',   ids: [['charisma','Charisma'],['manipulation','Manipulation'],['appearance','Appearance']] },
      { label: 'Mental',   ids: [['perception','Perception'],['intelligence','Intelligence'],['wits','Wits']] },
    ];
    const attrSection = attrGroups.map(g => {
      const alloc = attrAllocs[g.label] ?? 0;
      const rows = g.ids.map(([id, name]) => {
        const cur     = c[id] || 1;
        const baseline = lb.attrs[id] ?? 1;
        // Bonus attrs stored as dots ABOVE inherent min of 1; bonusCeiling = 1 + bonus
        const bonus    = lb.bonusAttrs?.[id] || 0;
        const bonusCeiling = bonus > 0 ? Math.min(cur, 1 + bonus) : 0;
        return fbRow(id, name, cur, capAttr, baseline, 5, '5 pts/dot', null, attrSpecMap[id] || [], c.specialties[id] || '', 4, '', bonusCeiling, 1);
      }).join('');
      const attrBonus = this._chronicleBonusLines('attribute');
      return `
      <div class="fb-group">
        <div class="fb-group-header">
          <span class="fb-group-label">${g.label}</span>
          <span class="fb-group-alloc">${alloc} creation pts · over-allocation costs 5 freebies/dot${attrBonus.length ? ` · <span class="cb-grant">${attrBonus.join(', ')} (free)</span>` : ''}</span>
        </div>
        ${rows}
      </div>`;
    }).join('');

    // Ability rows
    const abilGroups = [
      { label:'Talents',    key:'talents',    data: M20.TALENTS,    sec: M20.SECONDARY_TALENTS },
      { label:'Skills',     key:'skills',     data: M20.SKILLS,     sec: M20.SECONDARY_SKILLS },
      { label:'Knowledges', key:'knowledges', data: M20.KNOWLEDGES, sec: M20.SECONDARY_KNOWLEDGES },
    ];
    const abilSection = abilGroups.map(g => {
      const alloc = abilAllocs[g.label] ?? 0;
      const capForCat = g.key === 'talents' ? capTal : g.key === 'skills' ? capSkl : capKnw;
      const rows  = g.data.map(a => {
        const cur      = c[g.key][a.id] || 0;
        const baseline = lb.abilities[a.id] ?? 0;
        const bonus    = lb.bonusAbilities?.[a.id] || 0;
        const specThreshold = GENERAL_ABILITY_IDS.has(a.id) ? 1 : 4;
        const levelDesc = cur > 0 && a.levels ? a.levels[cur - 1] : (a.description || '');
        return fbRow(a.id, a.name, cur, capForCat, baseline, 2, '2 pts/dot', null, a.specialties || [], c.specialties[a.id] || '', specThreshold, levelDesc, Math.min(cur, bonus));
      }).join('');
      // Secondary abilities already added to this character
      const addedSec = g.sec.filter(a => c[g.key][a.id] !== undefined);
      const secRows  = addedSec.map(a => {
        const cur      = c[g.key][a.id] || 0;
        const baseline = lb.abilities[a.id] ?? 0;
        const bonus    = lb.bonusAbilities?.[a.id] || 0;
        const label    = a.name + ' <span class="secondary-badge">Secondary</span>'
          + `<button class="btn-remove-secondary fb7-remove-sec" data-ability-id="${a.id}" data-category="${g.key}" title="Remove ${a.name}">&times;</button>`;
        const levelDesc = cur > 0 && a.levels ? a.levels[cur - 1] : (a.description || '');
        return fbRow(a.id, label, cur, Math.min(3, capForCat), baseline, 3, '3 pts/dot', null, a.specialties || [], c.specialties[a.id] || '', 4, levelDesc, Math.min(cur, bonus));
      }).join('');
      // Custom abilities
      const custIds = Object.keys(c.custom_ability_names || {}).filter(id => c[g.key][id] !== undefined);
      const custRows = custIds.map(id => {
        const cur      = c[g.key][id] || 0;
        const baseline = lb.abilities[id] ?? 0;
        const bonus    = lb.bonusAbilities?.[id] || 0;
        const name     = (c.custom_ability_names || {})[id] || id;
        const label    = escHtml(name) + ' <span class="secondary-badge">Custom</span>'
          + `<button class="btn-remove-secondary fb7-remove-sec" data-ability-id="${id}" data-category="${g.key}" title="Remove ${escHtml(name)}">&times;</button>`;
        return fbRow(id, label, cur, Math.min(3, capForCat), baseline, 3, '3 pts/dot', null, [], c.specialties[id] || '', 4, '', Math.min(cur, bonus));
      }).join('');
      // Chronicle custom abilities (2 pts/dot)
      const chronAbilRows = this.effectiveCustomAbilities(g.key).map(a => {
        const cur      = c[g.key][a.id] || 0;
        const baseline = lb.abilities[a.id] ?? 0;
        const bonus    = lb.bonusAbilities?.[a.id] || 0;
        const label    = escHtml(a.name) + ' <span class="secondary-badge">Chronicle</span>';
        return fbRow(a.id, label, cur, capForCat, baseline, 2, '2 pts/dot', null, [], c.specialties[a.id] || '', 4, '', Math.min(cur, bonus));
      }).join('');
      // Secondary ability adder for Step VII
      const secAvailable = g.sec.filter(a => c[g.key][a.id] === undefined);
      const fb7Adder = `
        <div class="fb7-adder-row">
          ${secAvailable.length > 0 ? `<select class="fb7-secondary-select" data-category="${g.key}">
            <option value="">＋ Add Secondary ${g.label.replace(/s$/, '')}…</option>
            ${secAvailable.map(a => `<option value="${a.id}">${a.name}</option>`).join('')}
          </select>` : ''}
          <input class="fb7-custom-input" type="text" placeholder="✎ Custom name…" data-category="${g.key}" maxlength="40" />
          <button class="fb7-custom-add-btn" data-category="${g.key}">＋ Add</button>
        </div>`;
      const abilKey = g.key === 'talents' ? 'talent' : g.key === 'skills' ? 'skill' : 'knowledge';
      const abilBonus = this._chronicleBonusLines([abilKey, 'any_ability']);
      return `
      <div class="fb-group" data-cat="${g.key}">
        <div class="fb-group-header">
          <span class="fb-group-label">${g.label}</span>
          <span class="fb-group-alloc">${alloc} creation pts · over-allocation costs 2 freebies/dot${abilBonus.length ? ` · <span class="cb-grant">${abilBonus.join(', ')} (free)</span>` : ''}</span>
        </div>
        ${rows}
        ${secRows}
        ${custRows}
        ${chronAbilRows}
        ${fb7Adder}
      </div>`;
    }).join('');

    // Background rows (filtered by faction, correct names, plus chronicle custom)
    const bgAff = c.affiliation || 'Traditions';
    const chronBgsForStep6 = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name)
      .map(bg => ({ id: bg.id, name: bg.name, description: bg.description || '', max: bg.max || 5, doubleCost: false, levels: [] }));
    // Filter out multi-instance backgrounds (Wonder) — they get their own section
    const allBgsForStep6 = [...filteredBackgrounds(bgAff), ...chronBgsForStep6].filter(bg => !bg.multiInstance);
    const bgSection = allBgsForStep6.map(bg => {
      const cur = c.backgrounds[bg.id] || 0;
      const baseline = lb.backgrounds[bg.id] ?? 0;
      const bgMax = Math.min(bg.max || 5, capBg);
      const costPer = bg.doubleCost ? 2 : 1;
      const costNote = bg.doubleCost ? '2 pts/dot' : '1 pt/dot';
      const tipText = (bg.description + (bg.note ? ' (' + bg.note + ')' : '')).replace(/"/g, '&quot;');
      const label = `${bgDisplayName(bg, bgAff)} <span class="info-tip" data-tip="${tipText}">?</span>`;
      const levelDesc = bg.levels && cur > 0 ? bg.levels[cur - 1] : (bg.description || '');
      const bonus = lb.bonusBgs?.[bg.id] || 0;
      return fbRow(bg.id, label, cur, bgMax, baseline, costPer, costNote, null, null, '', 4, levelDesc, Math.min(cur, bonus));
    }).join('');

    // Sphere rows
    const sphereSection = M20.SPHERES.map(s => {
      const cur      = c.spheres[s.id] || 0;
      const baseline = lb.spheres[s.id] ?? 0;
      const bonus    = lb.bonusSpheres?.[s.id] || 0;
      return fbRow(s.id, s.name, cur, capSph, baseline, 7, '7 pts/dot', null, s.specialties || [], c.specialties[s.id] || '', 4, '', Math.min(cur, bonus));
    }).join('');

    const { total } = this.calcFreebies();
    const remaining = this.freebiesPool() - total;

    return `
    ${this.stepHeader('Finishing Touches',
      M20.QUOTES.step7,
      `Spend your <strong>${this.freebiesPool()} Freebie Points</strong> to push traits beyond creation allocations, or raise core stats. Click dots in any section below — the bank updates live. <span class="page-ref">M20 p. 259</span>`)}

    <!-- ── Freebie Bank ── -->
    <div class="fb-bank" id="fb-bank">
      <div class="fb-bank-inner">
        <div class="fb-bank-label">Freebie Points</div>
        <div class="fb-bank-bar" id="fb-bar">
          ${Array.from({length: this.freebiesPool()}, (_, i) => `<span class="fb-pip ${i < (this.freebiesPool() - total) ? 'available' : 'spent'}"></span>`).join('')}
        </div>
        <div class="fb-bank-numbers">
          <span id="fb-remaining" class="${remaining < 0 ? 'fb-over' : ''}">${remaining}</span>
          <span class="fb-bank-of">of ${this.freebiesPool()} remaining</span>
        </div>
      </div>
    </div>

    <!-- ── Core Stats (always visible costs) ── -->
    <div class="summary-section">
      <div class="summary-section-title">Core Statistics <span class="page-ref">p. 259</span></div>
      <div class="fb-section-note">Arete, Willpower, and Quintessence can be raised here with freebie points. Paradox begins at 0.</div>
      <div class="fb-core-grid">
        ${fbRow('arete', 'Arete <span class="info-tip" data-tip="Arete measures a mage&#39;s magical enlightenment and mastery. Higher Arete raises the maximum rating of all Spheres and allows more powerful Effects. Each dot costs 4 freebie points at creation; raising it later costs 8 XP per dot. Maximum 3 at character creation. See M20 p. 259.">?</span>', c.arete, capArete, 1, 4, `4 pts/dot · max ${capArete}`, 'arete')}
        ${fbRow('willpower', 'Willpower <span class="info-tip" data-tip="Willpower reflects inner resolve, determination, and force of will. Spend a point to gain an automatic success on any roll, resist compulsions, or power certain magical effects. Regained by fulfilling your Nature archetype. Starts at 5; each dot above 5 costs 1 freebie point. See M20 p. 264.">?</span>', c.willpower, capWp, 5, 1, '1 pt/dot above 5', 'willpower')}
        ${(() => { const qFree = avatarRating; return fbRow('quintessence', `Quintessence (free: ${qFree} from Avatar) <span class="info-tip" data-tip="Quintessence is raw magical energy stored in your Avatar. Spend it to reduce the difficulty of magical Effects by 1 per point, or to fuel rituals and Tass. Your starting pool equals your Avatar background rating. Extra dots beyond that cost 1 freebie point per 4 dots. See M20 p. 266.">?</span>`, c.quintessence, 10, qFree, 1, '1 pt per 4 dots extra', 'quintessence'); })()}
        <div class="fb-row">
          <div class="fb-row-label">Paradox <span class="info-tip" data-tip="Paradox accumulates when you work vulgar magic in front of Sleepers or when reality rejects your Effects. Higher Paradox brings Flaws, Backlashes, and eventually Quiet. It bleeds off slowly over time or can be purged through roleplay and Storyteller discretion. Begins at 0. See M20 p. 267.">?</span></div>
          <span class="dots" data-max="10" data-stat="paradox">${Array.from({length:10},(_,i)=>`<span class="dot ${i<c.paradox?'filled':''}" data-val="${i+1}"></span>`).join('')}</span>
          <span class="fb-cost-hint fb-row-rate">begins at 0</span>
          <div class="fb-row-cost"><span class="fb-cost-free">N/A</span></div>
        </div>
        <div class="fb-arete-label" id="arete-label" style="grid-column:1/-1;font-style:italic;color:var(--text-dim);font-size:0.82rem;padding:0.2rem 0 0.5rem 0">${M20.ARETE_LABELS[c.arete] || ''}</div>
        <div id="arete-sphere-notice"></div>
      </div>
    </div>

    <!-- ── Attributes ── -->
    <details class="fb-details">
      <summary class="fb-details-summary">
        Attributes <span class="fb-details-cost" id="fb-cost-attrs"><!-- updated by JS --></span>
        <span class="fb-details-hint">5 pts/dot over allocation · <span class="page-ref">p. 258</span></span>
      </summary>
      <div class="fb-section-note">Gold dots = covered by creation allocation. Purple dots = freebie cost.</div>
      <div id="fb-attrs" class="fb-cols-3">${attrSection}</div>
    </details>

    <!-- ── Abilities ── -->
    <details class="fb-details">
      <summary class="fb-details-summary">
        Abilities <span class="fb-details-cost" id="fb-cost-abilities"><!-- updated by JS --></span>
        <span class="fb-details-hint">2 pts/dot over allocation · <span class="page-ref">p. 259</span></span>
      </summary>
      <div class="fb-section-note">Gold dots = covered by creation allocation. Purple dots = freebie cost.</div>
      <div id="fb-abilities" class="fb-cols-3">${abilSection}</div>
    </details>

    <!-- ── Backgrounds ── -->
    <details class="fb-details">
      <summary class="fb-details-summary">
        Backgrounds <span class="fb-details-cost" id="fb-cost-bgs"><!-- updated by JS --></span>
        <span class="fb-details-hint">1 pt/dot over 7-dot allocation · <span class="page-ref">p. 301</span></span>
      </summary>
      <div class="fb-section-note">7 creation dots are free. Each additional dot costs 1 freebie pt.${(() => { const bl = this._chronicleBonusLines('background'); return bl.length ? ` <span class="cb-grant">${bl.join(' · ')} (chronicle, free)</span>` : ''; })()}</div>
      <div id="fb-bgs" class="fb-group">${bgSection}</div>
      ${this._wonderSectionHTML()}
    </details>

    <!-- ── Spheres ── -->
    <details class="fb-details">
      <summary class="fb-details-summary">
        Spheres <span class="fb-details-cost" id="fb-cost-spheres"><!-- updated by JS --></span>
        <span class="fb-details-hint">7 pts/dot over 6-dot allocation · <span class="page-ref">p. 512</span></span>
      </summary>
      <div class="fb-section-note">6 creation dots are free. Each additional dot costs 7 freebie pts.${(() => { const bl = this._chronicleBonusLines(['sphere','focus_sphere']); return bl.length ? ` <span class="cb-grant">${bl.join(' · ')} (chronicle, free)</span>` : ''; })()}</div>
      <div id="fb-spheres" class="fb-group">${sphereSection}</div>
    </details>

    ${this._renderPactSection()}

    <!-- ── Merits ── -->
    <details class="fb-details mf-details">
      <summary class="fb-details-summary">
        Merits <span class="fb-details-cost" id="mf-cost-merits"></span>
        <span class="fb-details-hint">cost freebie points &middot; <span class="page-ref">M20 p. 340 / BoS p. 35${this._isNephandi() ? ' / BotF p. 117' : ''}</span></span>
      </summary>
      <div class="fb-section-note">Click a merit to add it; click again to remove. Variable-cost merits show a dropdown — choose your level first, then click the row to activate.${
        this._isNephandi() ? ' The Fallen also have four Supernatural Merits of their own and the sixteen Infernal Investments, which the book allows to exceed the usual limits.' : ''
      }</div>
      <div id="fb-merits" class="mf-list"></div>
    </details>

    <!-- ── Flaws ── -->
    <details class="fb-details mf-details">
      <summary class="fb-details-summary">
        Flaws <span class="fb-details-cost" id="mf-cost-flaws"></span>
        <span class="fb-details-hint">grant bonus freebie points ${this.flawCapRule() === null ? '(uncapped for the Fallen)' : `(max +${this.flawCapRule()})`} &middot; <span class="page-ref">M20 p. 350 / BoS p. 39${this._isNephandi() ? ' / BotF p. 117' : ''}</span></span>
      </summary>
      <div class="fb-section-note">Taking a flaw grants bonus freebie points equal to its cost ${this.flawCapRule() === null ? '— uncapped, because Nephandic Traits may exceed the usual limits (BotF p. 117)' : `(max +${this.flawCapRule()} total)`}. Click to toggle. Variable-cost flaws show a dropdown — select your level before clicking.</div>
      <div id="fb-flaws" class="mf-list"></div>
    </details>

    <!-- ── Notes ── -->
    <div class="summary-section" style="margin-top:1.5rem">
      <div class="summary-section-title">Character Description & Notes</div>
      <p class="step-instructions" style="margin:0 0 0.75rem">Gender, pronouns, motivation and description live on Step I, and on your sheet afterwards.</p>
      <div class="form-group">
        <label>Storyteller Notes / Additional Details</label>
        <textarea id="f-notes" rows="3" placeholder="Goals, connections, hooks, special notes...">${escHtml(c.notes)}</textarea>
      </div>
    </div>

    <div class="summary-section">
      <div class="summary-section-title">Character Summary</div>
      ${this.renderSummary()}
    </div>`;
  },

  renderSummary() {
    const c = this.char;
    const row = (label, val) => `<div class="summary-row"><span class="summary-row-label">${label}</span><span class="summary-row-value">${val}</span></div>`;
    const subhead = t => `<div class="summary-subhead">${t}</div>`;
    const notableAttrs = () => ['strength','dexterity','stamina','charisma','manipulation','appearance','perception','intelligence','wits']
      .filter(id => (c[id] || 1) > 1)
      .map(id => row(id.charAt(0).toUpperCase() + id.slice(1), c[id])).join('') || '<p class="summary-empty">All Attributes at 1</p>';
    if (this._mortalLike()) {
      const sorc = this.charType === 'sorcerer';
      const aff = sorc ? SorcererUI.affiliation(c) : null;
      const bgs = Object.entries(c.backgrounds || {}).filter(([, v]) => v > 0)
        .map(([id, v]) => row(escHtml(((sorc ? SorcererUI.backgrounds(c) : M20.BACKGROUNDS).find(b => b.id === id) || {}).name || id), v)).join('') || '<p class="summary-empty">No Backgrounds</p>';
      const v = c.virtues || {};
      const numina = sorc
        ? (SorcererUI.numinaIds(c).map(id => { const n = SORCERER.numenById(id); return row(escHtml(n ? n.name : ((c.numina[id] || {}).custom_name || id)), SorcererUI.rating(c, id)); }).join('') || '<p class="summary-empty">No Numina chosen</p>')
        : '';
      return `
      <div class="form-grid">
        <div>
          ${row('Name', escHtml(c.name || '—'))}
          ${row('Concept', escHtml(c.concept || '—'))}
          ${sorc ? row('Affiliation', escHtml(aff ? aff.name : (c.affiliation || '—'))) + row('Essence', escHtml(c.essence || '—')) : ''}
          ${row('Nature / Demeanor', `${escHtml(c.nature || '—')} / ${escHtml(c.demeanor || '—')}`)}
          ${subhead('Notable Attributes')}
          ${notableAttrs()}
        </div>
        <div>
          ${subhead('Backgrounds')}
          ${bgs}
          ${sorc ? subhead(escHtml(SorcererUI.styleLabel(c))) + numina : subhead('Virtues') + row('Conscience', v.conscience || 1) + row('Self-Control', v.self_control || 1) + row('Courage', v.courage || 1)}
          <div style="margin-top:0.8rem">
            ${sorc ? '' : row('Humanity', c.humanity || 0)}
            ${row('Willpower', c.willpower || 1)}
          </div>
        </div>
      </div>`;
    }
    const topAttrs = ['strength','dexterity','stamina','charisma','manipulation','appearance','perception','intelligence','wits']
      .map(id => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), val: c[id] || 1 }))
      .filter(a => a.val > 1)
      .map(a => `<div class="summary-row"><span class="summary-row-label">${a.name}</span><span class="summary-row-value">${a.val}</span></div>`)
      .join('') || '<p style="color:var(--text-faint);font-size:0.82rem">All attributes at 1</p>';

    const sphereList = M20.SPHERES.filter(s => (c.spheres[s.id] || 0) > 0)
      .map(s => `<div class="summary-row"><span class="summary-row-label">${s.name}</span><span class="summary-row-value">${c.spheres[s.id]}</span></div>`)
      .join('') || '<p style="color:var(--text-faint);font-size:0.82rem">No spheres allocated</p>';

    return `
    <div class="form-grid">
      <div>
        <div class="summary-row"><span class="summary-row-label">Name</span><span class="summary-row-value">${c.name || '—'}</span></div>
        <div class="summary-row"><span class="summary-row-label">Tradition</span><span class="summary-row-value">${c.tradition || '—'}</span></div>
        <div class="summary-row"><span class="summary-row-label">Essence</span><span class="summary-row-value">${c.essence || '—'}</span></div>
        <div class="summary-row"><span class="summary-row-label">Nature / Demeanor</span><span class="summary-row-value">${c.nature || '—'} / ${c.demeanor || '—'}</span></div>
        <div style="margin-top:0.8rem;font-size:0.72rem;color:var(--text-dim);letter-spacing:0.08em;text-transform:uppercase;margin-bottom:0.4rem">Notable Attributes</div>
        ${topAttrs}
      </div>
      <div>
        <div style="font-size:0.72rem;color:var(--text-dim);letter-spacing:0.08em;text-transform:uppercase;margin-bottom:0.4rem">Spheres</div>
        ${sphereList}
        <div style="margin-top:0.8rem">
          <div class="summary-row"><span class="summary-row-label">Arete</span><span class="summary-row-value">${c.arete}</span></div>
          <div class="summary-row"><span class="summary-row-label">Willpower</span><span class="summary-row-value">${c.willpower}</span></div>
          <div class="summary-row"><span class="summary-row-label">Quintessence</span><span class="summary-row-value">${c.quintessence}</span></div>
        </div>
      </div>
    </div>`;
  },

  /* ─── Priority Selector Helper ─────────────────────────────── */
  // Swap two categories in c[field] (attr_priority / ability_priority) and
  // re-render. One path for drag-and-drop, tap-to-swap and the <select>
  // fallback, so the allocation pools and freebie totals are recomputed the
  // same way whichever control was used.
  _swapPriority(field, catA, catB, opts = {}) {
    const arr = this.char[field];
    if (!Array.isArray(arr)) return false;
    const a = arr.indexOf(catA);
    const b = arr.indexOf(catB);
    if (a === -1 || b === -1 || a === b) return false;
    [arr[a], arr[b]] = [arr[b], arr[a]];
    this.renderStep(opts);
    this.updateFreebieDisplay();
    return true;
  },

  renderPrioritySorter(categories, current, field, labels) {
    const tierLabels = ['Primary', 'Secondary', 'Tertiary'];
    const tierPts    = [labels.primary, labels.secondary, labels.tertiary];
    const tierCls    = ['priority-primary', 'priority-secondary', 'priority-tertiary'];

    const rows = tierLabels.map((tier, idx) => {
      const cat = current[idx];
      // Tap model (all pointers): tap a chip to arm it, then tap another chip or
      // a tier label to swap. Coarse pointers also get a <select> per category
      // (shown by CSS) because a two-tap gesture is easy to miss.
      const selectHtml = `<select class="priority-select" data-cat="${cat}" data-field="${field}" aria-label="${cat} priority">
            ${tierLabels.map((t, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${t}</option>`).join('')}
          </select>`;
      return `
      <div class="priority-row">
        <div class="priority-tier-label ${tierCls[idx]}" data-tier="${idx}" data-field="${field}">
          <span class="priority-tier-name">${tier}</span>
          <span class="priority-tier-pts">${tierPts[idx]} pts</span>
        </div>
        <div class="priority-dropzone" data-tier="${idx}" data-field="${field}">
          <div class="priority-chip" draggable="true" tabindex="0" role="button"
               aria-label="${cat}: ${tier}. Activate, then choose another tier to swap."
               data-cat="${cat}" data-field="${field}">
            <span class="priority-chip-handle" aria-hidden="true">⠿</span>
            <span class="priority-chip-text">
              <span class="priority-chip-name">${cat}</span>
              <span class="priority-chip-hint" aria-hidden="true">now tap a tier</span>
            </span>
          </div>
          ${selectHtml}
        </div>
      </div>`;
    }).join('');

    return `
    <div class="priority-sorter" data-field="${field}">
      ${rows}
    </div>`;
  },

  /* ══════════════════════════════════════════════════════════════
     MORTAL CREATOR — Hunters Hunted II (p. 35)
     5-step flow: Concept → Attributes → Abilities → Advantages → Finishing
     ══════════════════════════════════════════════════════════════ */

  // Shared helper: render a small read-only allocation pool counter.
  // costPerDot: when used > total, the overage is shown as freebies-spent
  // (in purple) instead of a negative number. Pass 0 to disable.
  _mortalPoolCounter(label, used, total, costPerDot = 0) {
    const rem = total - used;
    if (rem >= 0) {
      const cls = rem === 0 ? 'pool-zero' : '';
      return `<span class="pool-counter ${cls}"><span class="pool-label">${label}</span> <strong>${rem}</strong> / ${total}</span>`;
    }
    // Over-allocation — show freebies spent on the overage in purple.
    const over = -rem;
    const fbCost = over * (costPerDot || 0);
    return `<span class="pool-counter pool-freebie"><span class="pool-label">${label}</span> <strong>0</strong> / ${total} <span class="pool-freebie-cost">+${fbCost} freebie${fbCost !== 1 ? 's' : ''}</span></span>`;
  },

  // Shared helper: render the priority sorter (P/S/T) for a category set.
  // Reuses Mage's renderPrioritySorter (id-compatible dropzones / chips).

  /* ── Mortal Step 0 — Concept ───────────────────────────────── */
  // Step I "About your character": gender, pronouns, motivation, description. All optional.
  aboutBlockHTML(c, kind = 'mage') {
    const who = { mage: 'mage', hunter: 'hunter', sorcerer: 'sorcerer' }[kind] || 'character';
    const motivHint = {
      mage: 'What pulled them toward the Awakening, and what do they want from the Ascension War?',
      hunter: 'What drives your hunter to keep going when everything says to stop?',
      sorcerer: 'How did they come to the Art, and what do they want from it?',
    }[kind] || '';
    return `
    <div class="step-section about-block">
      <div class="step-section-title">About Your ${kind === 'mage' ? 'Mage' : kind === 'sorcerer' ? 'Sorcerer' : 'Hunter'} <span class="about-optional">optional</span></div>
      <div class="form-grid">
        <div class="form-group">
          <label>Gender</label>
          <input type="text" id="f-gender" maxlength="80" value="${escHtml(c.gender || '')}" placeholder="In their own words" autocomplete="off" />
        </div>
        <div class="form-group">
          <label>Pronouns</label>
          <input type="text" id="f-pronouns" maxlength="40" list="pronoun-options" value="${escHtml(c.pronouns || '')}" placeholder="e.g. she/her, he/him, they/them" autocomplete="off" />
          <datalist id="pronoun-options">
            <option value="she/her"><option value="he/him"><option value="they/them"><option value="she/they"><option value="he/they"><option value="any pronouns"><option value="it/its">
          </datalist>
        </div>
      </div>
      <div class="form-group">
        <label>Motivation</label>
        <textarea id="f-motivation" rows="3" maxlength="1000" placeholder="${escHtml(motivHint)}">${escHtml(c.motivation || '')}</textarea>
      </div>
      <div class="form-group">
        <label>Description</label>
        <textarea id="f-description" rows="4" maxlength="4000" placeholder="Appearance, mannerisms, history: whatever you want others to see of your ${who}.">${escHtml(c.description || '')}</textarea>
      </div>
    </div>`;
  },

  renderStep0Mortal() {
    const c = this.char;
    if (!c.customArchetypes) c.customArchetypes = [];
    const allArchetypes = [
      ...M20.ARCHETYPES,
      ...c.customArchetypes.map(ca => ({ ...ca, isCustom: true })),
    ];
    const archView = UiPrefs.get('archetypeView', 'card');

    // Reuse Awakened class names so the existing view-toggle, N/D click,
    // custom-archetype form, and delete handlers all fire for mortal too.
    const archetypeCards = allArchetypes.map(a => {
      const isNature   = c.nature   === a.name;
      const isDemeanor = c.demeanor === a.name;
      const deleteBtn  = a.isCustom
        ? `<button class="archetype-delete-btn" data-archetype="${escHtml(a.name)}" title="Remove custom archetype">×</button>`
        : '';
      if (archView === 'list') {
        const classes = ['archetype-list-row', isNature ? 'nd-nature' : '', isDemeanor ? 'nd-demeanor' : ''].filter(Boolean).join(' ');
        const tipParts = [a.description, a.willpower ? `Willpower: ${a.willpower}` : ''].filter(Boolean);
        const tipAttr  = tipParts.length ? ` data-tip="${tipParts.join(' · ').replace(/"/g, '&quot;')}"` : '';
        return `
          <div class="${classes}" data-archetype="${escHtml(a.name)}">
            <div class="archetype-nd-row" style="margin-bottom:0;flex-shrink:0">
              <button class="archetype-nd-btn nd-n${isNature ? ' nd-active-n' : ''}" data-archetype="${escHtml(a.name)}" data-role="nature" title="Set as Nature">N</button>
              <button class="archetype-nd-btn nd-d${isDemeanor ? ' nd-active-d' : ''}" data-archetype="${escHtml(a.name)}" data-role="demeanor" title="Set as Demeanor">D</button>
              ${deleteBtn}
            </div>
            <span class="archetype-list-name">${escHtml(a.name)}${a.isCustom ? ' <span class="custom-badge">Custom</span>' : ''}${a.page ? ` <span class="page-ref archetype-page-ref">${a.page}</span>` : ''}</span>
            ${tipParts.length ? `<span class="info-tip"${tipAttr}>?</span>` : ''}
          </div>`;
      }
      const classes = ['archetype-card', isNature ? 'nd-nature' : '', isDemeanor ? 'nd-demeanor' : ''].filter(Boolean).join(' ');
      return `
        <div class="${classes}" data-archetype="${escHtml(a.name)}">
          <div class="archetype-nd-row">
            <button class="archetype-nd-btn nd-n${isNature ? ' nd-active-n' : ''}" data-archetype="${escHtml(a.name)}" data-role="nature" title="Set as Nature">N</button>
            <button class="archetype-nd-btn nd-d${isDemeanor ? ' nd-active-d' : ''}" data-archetype="${escHtml(a.name)}" data-role="demeanor" title="Set as Demeanor">D</button>
            ${deleteBtn}
          </div>
          <div class="archetype-name">${escHtml(a.name)}${a.isCustom ? ' <span class="custom-badge">Custom</span>' : ''}${a.page ? ` <span class="page-ref archetype-page-ref">${a.page}</span>` : ''}</div>
          ${a.willpower ? `<div class="archetype-wp">${a.willpower}</div>` : ''}
          ${a.description ? `<div class="archetype-desc">${escHtml(a.description)}</div>` : ''}
        </div>`;
    }).join('');

    const sorc = this.charType === 'sorcerer';
    return `
      ${sorc ? this.stepHeader('Concept &amp; Affiliation',
        '"Hedge wizards and psychics dwell on the edges of those shadows and of human society."',
        'Choose your sorcerer\'s concept, the society that taught them, their Nature, Demeanor and Essence. <span class="page-ref">Sorcerer p. 103</span>')
      : this.stepHeader('Concept',
        '"It takes uncommon strength of will to fight monsters alone in the night."',
        'Choose your hunter\'s concept, motivation, and the two masks they wear: Nature (inner self) and Demeanor (outward face).')}

      <div class="form-grid">
        <div class="form-group">
          <label>Character Name</label>
          <input type="text" id="f-name" value="${escHtml(c.name || '')}" placeholder="${sorc ? "Your sorcerer's name" : "Your hunter's name"}" />
        </div>
        <div class="form-group">
          <label>Player Name</label>
          <input type="text" id="f-player" value="${escHtml(c.player || '')}" placeholder="Your name" />
        </div>
        <div class="form-group">
          <label>Chronicle</label>
          ${c.chronicle_id
            ? `<input type="text" id="f-chronicle" value="${escHtml(c.linked_chronicle_name || c.chronicle || '')}" readonly class="form-input-readonly" />`
            : `<input type="text" id="f-chronicle" value="${escHtml(c.chronicle || '')}" placeholder="Story name" />`
          }
          ${App.currentUser?.role === 'guest' ? '' : c.chronicle_id
            ? `<div class="chronicle-linked-notice">
                 <span class="chronicle-linked-tick">✓</span>
                 Linked to <strong>${escHtml(c.linked_chronicle_name || c.chronicle || 'a Chronicle')}</strong>
                 <button type="button" class="btn-ghost btn-sm" id="btn-unlink-chronicle">Unlink</button>
               </div>`
            : `<div class="join-code-row">
                 <label class="join-code-label">
                   Join Code
                   <span class="info-tip" data-tip="Enter a 5-character code to link this character to a Chronicle. Ask your Storyteller for the code.">?</span>
                 </label>
                 <div class="join-code-input-wrap">
                   <input type="text" id="f-join-code" maxlength="5"
                     value="${escHtml(c._join_code || '')}"
                     placeholder="XXXXX"
                     autocomplete="off"
                     spellcheck="false"
                     style="text-transform:uppercase;letter-spacing:0.15em;width:7rem"
                   />
                   <span id="join-code-status" class="join-code-status"></span>
                 </div>
               </div>`
          }
        </div>
        <div class="form-group">
          <label>Concept
            <span class="info-tip" data-tip="${sorc ? "A brief phrase that captures who your sorcerer is — e.g. 'paranormal investigator with a YouTube channel' or 'UFO-hunting engineer'." : "A brief phrase that captures who your hunter is — e.g. 'discharged soldier with PTSD' or 'reformed cultist'."}">?</span>
          </label>
          <input type="text" id="f-concept" value="${escHtml(c.concept || '')}" placeholder="${sorc ? 'e.g. paranormal investigator, hedge-witch herbalist, reluctant psychic' : 'e.g. discharged soldier, struggling vitae addict, militant priest'}" />
        </div>
      </div>

      ${sorc ? SorcererUI.conceptExtrasHTML(c) : ''}
      ${this.aboutBlockHTML(c, sorc ? 'sorcerer' : 'hunter')}

      <div class="ornate-divider">— Nature &amp; Demeanor —</div>
      <p style="font-size:0.85rem;color:var(--text-dim);margin-bottom:0.6rem">
        <strong style="color:var(--text-mid)">Nature</strong> is your true self — fulfilling it is how you regain Willpower.
        <strong style="color:var(--text-mid)">Demeanor</strong> is the face you show the world.
        <span class="page-ref">V20 p. 87–96</span>
      </p>
      <div class="archetype-nd-legend">
        <span id="archetype-nd-legend-nature"><span class="nd-legend-n">N</span> Nature${c.nature ? ` — <em>${c.nature}</em>` : ''}</span>
        <span id="archetype-nd-legend-demeanor"><span class="nd-legend-d">D</span> Demeanor${c.demeanor ? ` — <em>${c.demeanor}</em>` : ''}</span>
        <span style="margin-left:auto">
          <span class="view-toggle">
            <span class="view-toggle-label">View:</span>
            <button class="view-toggle-btn${archView === 'card' ? ' vt-active' : ''}" data-pref="archetypeView" data-val="card" title="Card view">⊞ Cards</button>
            <button class="view-toggle-btn${archView === 'list' ? ' vt-active' : ''}" data-pref="archetypeView" data-val="list" title="List view">☰ List</button>
          </span>
        </span>
      </div>
      ${this._listSearchHTML('archetypes', '#archetype-grid', '.archetype-card, .archetype-list-row', 'archetypes')}
      <div class="${archView === 'list' ? 'archetype-list' : 'archetype-grid'}" id="archetype-grid">
        ${archetypeCards}
      </div>
      <div id="nature-wp" style="font-size:0.78rem;color:var(--purple-mid);margin-bottom:0.75rem;font-style:italic"></div>

      <div class="custom-archetype-adder">
        <button class="btn-secondary" id="btn-show-custom-arch">＋ Create Custom Archetype</button>
        <div id="custom-archetype-form" style="display:none">
          <div class="custom-arch-fields">
            <input type="text" id="f-custom-arch-name" placeholder="Archetype name…" />
            <input type="text" id="f-custom-arch-wp" placeholder="Willpower condition (optional)…" />
            <textarea id="f-custom-arch-desc" placeholder="Description (optional)…" rows="2"></textarea>
          </div>
          <div class="custom-arch-actions">
            <button class="btn-primary" id="btn-custom-arch-submit">Add to Grid</button>
            <button class="btn-secondary" id="btn-custom-arch-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
  },

  /* ── Sorcerer steps (M20 Sorcerer) — see sorcerer-ui.js ─────── */
  renderStep0Sorcerer() { return this.renderStep0Mortal(); },
  renderStep3Sorcerer() { return SorcererUI.renderBackgrounds(this); },
  renderStep4Sorcerer() { return SorcererUI.renderNumina(this); },
  renderStep5Sorcerer() { return SorcererUI.renderFinishing(this); },

  /* ── Mortal Step 1 — Attributes (6/4/3 default) ────────────── */
  renderStep1Mortal() {
    const c = this.char;
    const pools = this._mortalCreation().attrPoints; // {primary:6, secondary:4, tertiary:3}
    const groups = {
      Physical: M20.ATTRIBUTES.physical,
      Social:   M20.ATTRIBUTES.social,
      Mental:   M20.ATTRIBUTES.mental,
    };
    const priorityIdx = (cat) => c.attr_priority.indexOf(cat);
    const poolForCat = (cat) => [pools.primary, pools.secondary, pools.tertiary][priorityIdx(cat)] || 0;
    const usedForCat = (cat) => groups[cat].reduce((s, a) => s + Math.max(0, (c[a.id] || 1) - 1), 0);

    const dotRow = (a) => {
      const v = c[a.id] || 1;
      const safeDesc = (a.description || '').replace(/"/g, '&quot;');
      const dotTip = (i) => {
        const lvl = a.levels && a.levels[i] ? a.levels[i] : '';
        return lvl ? ` title="${lvl.replace(/"/g, '&quot;')}"` : '';
      };
      const specs = a.specialties || [];
      return `<div class="attr-row" data-attr-id="${a.id}">
        <div class="attr-row-main">
          <div class="attr-info">
            <div class="attr-name">${a.name}
              <span class="info-tip" data-tip="${safeDesc}">?</span>
            </div>
          </div>
          <span class="dots mortal-trait-dots" data-mortal-attr="${a.id}">
            ${Array.from({length: 5}, (_, i) => `<span class="dot${i < v ? ' filled' : ''}" data-val="${i + 1}"${dotTip(i)}></span>`).join('')}
          </span>
        </div>
        <div class="specialty-row" ${v < 4 ? 'style="display:none"' : ''}>
          <input class="specialty-input" list="spec-${a.id}" data-specialty-for="${a.id}"
            placeholder="Specialty…" value="${escHtml((c.specialties || {})[a.id] || '')}">
          <datalist id="spec-${a.id}">${specs.map(s => `<option value="${escHtml(s)}">`).join('')}</datalist>
        </div>
      </div>`;
    };

    const groupHTML = (cat) => {
      const attrs = groups[cat];
      const tier = ['priority-primary', 'priority-secondary', 'priority-tertiary'][priorityIdx(cat)] || '';
      return `<div class="mortal-attr-group ${tier}">
        <div class="mortal-attr-group-header">
          <span class="mortal-attr-group-name">${cat}</span>
          ${this._mortalPoolCounter('', usedForCat(cat), poolForCat(cat), this._mortalCosts().attribute.cost)}
        </div>
        ${attrs.map(dotRow).join('')}
      </div>`;
    };

    return `
      ${this.stepHeader('Attributes',
        '"All character creation begins with raw acumen — the body, the mind, the spirit."',
        `Distribute <strong>6 / 4 / 3</strong> dots across Physical, Social, and Mental. Each Attribute starts at 1 (free). Drag the tiers below to choose your priority. Hover the <strong>?</strong> for the Attribute's meaning; the line beneath each name is the flavor for the dots you have.`)}

      <div class="step-section">
        <div class="step-section-title">Category Priority</div>
        ${this.renderPrioritySorter(['Physical','Social','Mental'], c.attr_priority, 'attr_priority', pools)}
      </div>

      <div class="step-section">
        <div class="step-section-title">Allocate Dots</div>
        <div class="mortal-attr-grid">
          ${groupHTML('Physical')}
          ${groupHTML('Social')}
          ${groupHTML('Mental')}
        </div>
        <p class="step-note">Going over a category's pool is allowed — the overage will be paid from freebies in the final step.</p>
      </div>`;
  },

  /* ── Mortal Step 2 — Abilities (13/9/5, cap 3 at creation) ── */
  renderStep2Mortal() {
    const c = this.char;
    const pools = this._mortalCreation().abilityPoints;
    const cats = { Talents: M20.TALENTS, Skills: M20.SKILLS, Knowledges: M20.KNOWLEDGES };
    const secCats = {
      Talents:    M20.SECONDARY_TALENTS    || [],
      Skills:     M20.SECONDARY_SKILLS     || [],
      Knowledges: M20.SECONDARY_KNOWLEDGES || [],
    };
    const catKey = { Talents: 'talents', Skills: 'skills', Knowledges: 'knowledges' };
    const priorityIdx = (cat) => c.ability_priority.indexOf(cat);
    const poolForCat = (cat) => [pools.primary, pools.secondary, pools.tertiary][priorityIdx(cat)] || 0;
    const usedForCat = (cat) => {
      const key = catKey[cat];
      const map = c[key] || {};
      return Object.values(map).reduce((s, v) => s + (v || 0), 0);
    };

    const dotRow = (a, key, opts = {}) => {
      const isSecondary = !!opts.isSecondary;
      const isCustom    = !!opts.isCustom;
      const v = (c[key] || {})[a.id] || 0;
      const safeDesc = (a.description || '').replace(/"/g, '&quot;');
      const dotTip = (i) => {
        const lvl = a.levels && a.levels[i] ? a.levels[i] : '';
        return lvl ? ` title="${lvl.replace(/"/g, '&quot;')}"` : '';
      };
      const specs = a.specialties || [];
      // General abilities (Art, Crafts, Academics, Esoterica, Science) need a
      // specialty starting at 1 dot, not 4. Custom abilities skip the rule.
      const specThreshold = (!isCustom && GENERAL_ABILITY_IDS.has(a.id)) ? 1 : 4;
      const isGeneral = !isCustom && GENERAL_ABILITY_IDS.has(a.id);
      const wscLabel = isGeneral
        ? `<div class="wsc-label">Pick a Specialty <span class="wsc-rule">general ability</span></div>`
        : '';
      const badge = isCustom
        ? '<span class="secondary-badge">Custom</span>'
        : (isSecondary ? '<span class="secondary-badge">Secondary</span>' : '');
      const removeBtn = (isSecondary || isCustom)
        ? `<button class="btn-remove-secondary${isCustom ? ' btn-remove-custom' : ''}" data-ability-id="${a.id}" data-category="${key}" title="Remove ${escHtml(a.name)}">×</button>`
        : '';
      const tip = a.description
        ? `<span class="info-tip" data-tip="${safeDesc}">?</span>`
        : '';
      return `<div class="attr-row${isSecondary || isCustom ? ' secondary-ability-row' : ''}" data-attr-id="${a.id}" data-ability="${a.id}" data-category="${key}">
        <div class="attr-row-main">
          <div class="attr-info">
            <div class="attr-name">${escHtml(a.name)}${badge}${tip}</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.4rem">
            <span class="dots mortal-trait-dots" data-mortal-abil="${a.id}" data-cat="${key}">
              ${Array.from({length: 5}, (_, i) => `<span class="dot${i < v ? ' filled' : ''}${i >= 3 ? ' dot-locked' : ''}" data-val="${i + 1}"${dotTip(i)}></span>`).join('')}
            </span>
            ${removeBtn}
          </div>
        </div>
        <div class="specialty-row" ${v < specThreshold ? 'style="display:none"' : ''}>
          ${wscLabel}
          <input class="specialty-input" list="spec-${a.id}" data-specialty-for="${a.id}"
            placeholder="Specialty…" value="${escHtml((c.specialties || {})[a.id] || '')}">
          <datalist id="spec-${a.id}">${specs.map(s => `<option value="${escHtml(s)}">`).join('')}</datalist>
        </div>
      </div>`;
    };

    const groupHTML = (cat) => {
      const list = cats[cat];
      const sec  = secCats[cat];
      const key  = catKey[cat];
      const tier = ['priority-primary', 'priority-secondary', 'priority-tertiary'][priorityIdx(cat)] || '';
      const secAdded     = sec.filter(a => (c[key] || {})[a.id] !== undefined);
      const secAvailable = sec.filter(a => (c[key] || {})[a.id] === undefined);
      const custIds      = Object.keys(c.custom_ability_names || {}).filter(id => (c[key] || {})[id] !== undefined);
      const adderHtml = `
        ${secAvailable.length > 0 ? `
        <div class="secondary-ability-adder">
          <select class="secondary-add-select" data-category="${key}">
            <option value="">＋ Add Secondary Ability…</option>
            ${secAvailable.map(a => `<option value="${a.id}">${escHtml(a.name)}</option>`).join('')}
          </select>
        </div>` : ''}
        <div class="secondary-ability-adder custom-ability-adder">
          <input class="custom-ability-input" type="text" placeholder="✎ Custom ability name…" data-category="${key}" maxlength="40" />
          <button class="btn-add-custom" data-category="${key}">＋ Add</button>
        </div>`;
      return `<div class="mortal-attr-group ${tier}">
        <div class="mortal-attr-group-header">
          <span class="mortal-attr-group-name">${cat}</span>
          ${this._mortalPoolCounter('', usedForCat(cat), poolForCat(cat), this._mortalCosts().ability.cost)}
        </div>
        ${list.map(a => dotRow(a, key)).join('')}
        ${secAdded.map(a => dotRow(a, key, { isSecondary: true })).join('')}
        ${custIds.map(id => {
          const name = (c.custom_ability_names || {})[id] || id;
          return dotRow({ id, name, levels: null, specialties: [], description: 'Custom ability' }, key, { isCustom: true });
        }).join('')}
        ${adderHtml}
      </div>`;
    };

    return `
      ${this.stepHeader('Abilities',
        '"Skills are the tools of the hunt — without them you are prey, however brave."',
        `Distribute <strong>${pools.primary} / ${pools.secondary} / ${pools.tertiary}</strong> dots across Talents, Skills, and Knowledges. No Ability may exceed <strong>3</strong> at creation; the fourth and fifth dots can only be bought with freebies in the final step. Hover the <strong>?</strong> for the Ability's meaning; the line beneath the name shows the flavor for the dots you have. Need an ability not on the list? Use the secondary or custom-ability adders at the bottom of each column.`)}

      <div class="step-section">
        <div class="step-section-title">Category Priority</div>
        ${this.renderPrioritySorter(['Talents','Skills','Knowledges'], c.ability_priority, 'ability_priority', pools)}
      </div>

      <div class="step-section">
        <div class="step-section-title">Allocate Dots</div>
        <div class="mortal-attr-grid">
          ${groupHTML('Talents')}
          ${groupHTML('Skills')}
          ${groupHTML('Knowledges')}
        </div>
      </div>`;
  },

  /* ── Mortal Step 3 — Advantages (5 BG + 7 Virtue dots) ─────── */
  renderStep3Mortal() {
    const c = this.char;
    const bgPool = M20.CREATION_MORTAL.backgroundDots; // 5
    const virtuePool = M20.CREATION_MORTAL.virtuePoints; // 7

    // Filter backgrounds to mortal-appropriate
    const bgs = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id));
    const bgUsed = bgs.reduce((s, b) => s + (c.backgrounds?.[b.id] || 0), 0);

    const v = c.virtues || { conscience: 1, self_control: 1, courage: 1 };
    const virtueExtra = (v.conscience - 1) + (v.self_control - 1) + (v.courage - 1);

    const bgRow = (b) => {
      const val = (c.backgrounds || {})[b.id] || 0;
      const max = b.max || 5;
      const display = b.traditionName && b.technocracyName ? b.name : (b.name || b.id);
      const safeDesc = (b.description || '').replace(/"/g, '&quot;');
      const dotTip = (i) => {
        const lvl = b.levels && b.levels[i] ? b.levels[i] : '';
        return lvl ? ` title="${lvl.replace(/"/g, '&quot;')}"` : '';
      };
      return `<div class="attr-row mortal-trait-row" data-attr-id="${b.id}">
        <div class="attr-info">
          <div class="attr-name">${display}
            <span class="info-tip" data-tip="${safeDesc}">?</span>
          </div>
        </div>
        <span class="dots mortal-trait-dots" data-mortal-bg="${b.id}">
          ${Array.from({length: Math.min(max, 5)}, (_, i) => `<span class="dot${i < val ? ' filled' : ''}" data-val="${i + 1}"${dotTip(i)}></span>`).join('')}
        </span>
      </div>`;
    };

    const virtueRow = (vd) => {
      const cur = v[vd.id] || 1;
      const safeDesc = (vd.description || '').replace(/"/g, '&quot;');
      return `<div class="attr-row mortal-trait-row" data-attr-id="${vd.id}">
        <div class="attr-info">
          <div class="attr-name">${vd.name}
            <span class="info-tip" data-tip="${safeDesc}">?</span>
          </div>
        </div>
        <span class="dots mortal-trait-dots" data-mortal-virtue="${vd.id}">
          ${Array.from({length: 5}, (_, i) => `<span class="dot${i < cur ? ' filled' : ''}" data-val="${i + 1}"></span>`).join('')}
        </span>
      </div>`;
    };

    return `
      ${this.stepHeader('Advantages &amp; Virtues',
        '"What sets a hunter apart from prey is not strength of arm, but strength of soul."',
        `<strong>5</strong> Background dots and <strong>7</strong> Virtue dots. Each Virtue starts at 1 (free) — distribute the remaining 7 across Conscience, Self-Control, and Courage. Humanity and Willpower are derived from these in the final step.`)}

      <div class="step-section">
        <div class="step-section-title">
          Backgrounds
          ${this._mortalPoolCounter('Background', bgUsed, bgPool, M20.FREEBIE_COSTS_MORTAL.background.cost)}
        </div>
        <p class="step-note">Mortal-appropriate Backgrounds only. Mage and Vampire-specific ones (Avatar, Wonder, Chantry, etc.) are not available; Armory, Base of Operations and Guide will arrive in a later update.</p>
        ${this._listSearchHTML('backgrounds', '#mortal-bg-grid', '.mortal-trait-row', 'backgrounds')}
        <div class="mortal-bg-grid" id="mortal-bg-grid">
          ${bgs.map(bgRow).join('')}
        </div>
      </div>

      <div class="step-section">
        <div class="step-section-title">
          Virtues
          ${this._mortalPoolCounter('Virtue', virtueExtra, virtuePool, M20.FREEBIE_COSTS_MORTAL.virtue.cost)}
        </div>
        <p class="step-note">Conscience + Self-Control determines starting <strong>Humanity</strong>. Courage determines starting <strong>Willpower</strong>.</p>
        <div class="mortal-virtues-grid">
          ${M20.VIRTUES.map(virtueRow).join('')}
        </div>
        <div class="mortal-derived-preview">
          <span>Humanity preview: <strong>${(v.conscience || 1) + (v.self_control || 1)}</strong></span>
          <span>Willpower preview: <strong>${v.courage || 1}</strong></span>
        </div>
      </div>`;
  },

  /* ── Mortal Step 4 — Finishing Touches ────────────────────── */
  renderStep4Mortal() {
    const c  = this.char;
    const lb = this._lockedBaselines || {};
    // Ensure Virtues / derived stats are populated for fresh entry.
    if (!c.virtues || typeof c.virtues !== 'object') c.virtues = { conscience: 1, self_control: 1, courage: 1 };
    // Derive Humanity / Willpower from Virtues on first entry to this step
    // (subsequent freebie raises are on top of these baselines).
    if (lb.humanity != null && (!c.humanity || c.humanity < lb.humanity)) c.humanity = lb.humanity;
    if (lb.willpower != null && (!c.willpower || c.willpower < lb.willpower)) c.willpower = lb.willpower;

    const pool       = this.freebiesPool();
    const spent      = this.calcMortalFreebies();
    const remaining  = pool - spent;

    // Local fbRow — same contract as the Awakened wizard's helper. Reuses the
    // shared click handlers in attachFreebieListeners (data-fb-id / data-stat).
    const fbRow = (id, label, current, max, baseline, costPer, costNote, stat = null,
                    specOptions = null, currentSpec = '', specThreshold = 4, desc = '', inherentMin = 0) => {
      const spentDots = Math.max(0, current - baseline) * costPer;
      const dotsHtml  = Array.from({length: max}, (_, i) => {
        const val      = i + 1;
        const isFree   = val <= baseline;
        const isFilled = val <= current;
        const dotCls   = isFree ? 'dot-free' : 'dot-freebie';
        const tipText  = isFree ? 'Free (creation)' : `Costs ${costPer} freebie pt${costPer>1?'s':''}`;
        return `<span class="dot ${isFilled ? 'filled' : ''} ${dotCls}" data-val="${val}" title="${tipText}"></span>`;
      }).join('');
      const costDisplay = spentDots > 0
        ? `<span class="fb-cost-badge">${spentDots} pt${spentDots>1?'s':''}</span>`
        : `<span class="fb-cost-free">${costPer}/dot</span>`;
      const dataAttr = stat ? `data-stat="${stat}"` : `data-fb-id="${id}"`;
      const specHtml = specOptions !== null
        ? `<div class="specialty-row fb-specialty-row"${current < specThreshold ? ' style="display:none"' : ''}>` +
          `<input class="specialty-input" list="fb-spec-${id}" data-specialty-for="${id}" ` +
          `placeholder="Specialty…" value="${escHtml(currentSpec)}">` +
          `<datalist id="fb-spec-${id}">${specOptions.map(s => `<option value="${escHtml(s)}">`).join('')}</datalist>` +
          `</div>`
        : '';
      return `
      <div class="fb-row" ${dataAttr} data-baseline="${baseline}" data-cost="${costPer}" data-max="${max}">
        <div class="fb-row-label">
          <span>${label}</span>
          <span class="fb-row-desc">${desc}</span>
        </div>
        <span class="dots" data-max="${max}">${dotsHtml}</span>
        <span class="fb-cost-hint fb-row-rate">${costNote || ''}</span>
        <div class="fb-row-cost">${costDisplay}</div>
      </div>${specHtml}`;
    };

    // Build attribute spec map for the specialty input datalists.
    const attrSpecMap = {};
    Object.values(M20.ATTRIBUTES).forEach(group => group.forEach(a => { attrSpecMap[a.id] = a.specialties || []; }));

    const attrGroups = [
      { label: 'Physical', ids: M20.ATTRIBUTES.physical.map(a => [a.id, a.name]) },
      { label: 'Social',   ids: M20.ATTRIBUTES.social.map(a => [a.id, a.name]) },
      { label: 'Mental',   ids: M20.ATTRIBUTES.mental.map(a => [a.id, a.name]) },
    ];
    const attrSection = attrGroups.map(g => {
      const rows = g.ids.map(([id, name]) => {
        const cur     = c[id] || 1;
        const baseline = lb.attrs?.[id] ?? 1;
        return fbRow(id, name, cur, 5, baseline, M20.FREEBIE_COSTS_MORTAL.attribute.cost,
          `${M20.FREEBIE_COSTS_MORTAL.attribute.cost} pts/dot`, null,
          attrSpecMap[id] || [], (c.specialties || {})[id] || '', 4, '', 1);
      }).join('');
      return `<div class="fb-group">
        <div class="fb-group-header">
          <span class="fb-group-label">${g.label}</span>
        </div>
        ${rows}
      </div>`;
    }).join('');

    const abilGroups = [
      { label: 'Talents',    key: 'talents',    data: M20.TALENTS,    sec: M20.SECONDARY_TALENTS    || [] },
      { label: 'Skills',     key: 'skills',     data: M20.SKILLS,     sec: M20.SECONDARY_SKILLS     || [] },
      { label: 'Knowledges', key: 'knowledges', data: M20.KNOWLEDGES, sec: M20.SECONDARY_KNOWLEDGES || [] },
    ];
    const abilSection = abilGroups.map(g => {
      const rows = g.data.map(a => {
        const cur     = (c[g.key] || {})[a.id] || 0;
        const baseline = lb.abilities?.[a.id] ?? 0;
        const desc    = cur > 0 && a.levels ? a.levels[cur - 1] : (a.description || '');
        // General abilities (Art, Crafts, Academics, Esoterica, Science) require
        // a specialty starting at 1 dot — the rating alone is meaningless.
        const specThreshold = GENERAL_ABILITY_IDS.has(a.id) ? 1 : 4;
        return fbRow(a.id, a.name, cur, 5, baseline, M20.FREEBIE_COSTS_MORTAL.ability.cost,
          `${M20.FREEBIE_COSTS_MORTAL.ability.cost} pts/dot`, null,
          a.specialties || [], (c.specialties || {})[a.id] || '', specThreshold, desc, 0);
      }).join('');
      // Secondary abilities already added in Step III show up alongside primaries.
      const secAdded = g.sec.filter(a => (c[g.key] || {})[a.id] !== undefined);
      const secRows  = secAdded.map(a => {
        const cur      = (c[g.key] || {})[a.id] || 0;
        const baseline = lb.abilities?.[a.id] ?? 0;
        const label    = `${a.name} <span class="secondary-badge">Secondary</span>`;
        const desc     = cur > 0 && a.levels ? a.levels[cur - 1] : (a.description || '');
        return fbRow(a.id, label, cur, 5, baseline, M20.FREEBIE_COSTS_MORTAL.ability.cost,
          `${M20.FREEBIE_COSTS_MORTAL.ability.cost} pts/dot`, null,
          a.specialties || [], (c.specialties || {})[a.id] || '', 4, desc, 0);
      }).join('');
      // Custom abilities added in Step III via the custom-ability adder.
      const custIds  = Object.keys(c.custom_ability_names || {}).filter(id => (c[g.key] || {})[id] !== undefined);
      const custRows = custIds.map(id => {
        const cur      = (c[g.key] || {})[id] || 0;
        const baseline = lb.abilities?.[id] ?? 0;
        const name     = (c.custom_ability_names || {})[id] || id;
        const label    = `${escHtml(name)} <span class="secondary-badge">Custom</span>`;
        return fbRow(id, label, cur, 5, baseline, M20.FREEBIE_COSTS_MORTAL.ability.cost,
          `${M20.FREEBIE_COSTS_MORTAL.ability.cost} pts/dot`, null,
          [], (c.specialties || {})[id] || '', 4, '', 0);
      }).join('');
      return `<div class="fb-group" data-cat="${g.key}">
        <div class="fb-group-header">
          <span class="fb-group-label">${g.label}</span>
        </div>
        ${rows}
        ${secRows}
        ${custRows}
      </div>`;
    }).join('');

    const mortalBgs = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id));
    const bgRows = mortalBgs.map(b => {
      const cur     = (c.backgrounds || {})[b.id] || 0;
      const baseline = lb.backgrounds?.[b.id] ?? 0;
      const safeDesc = (b.description || '').replace(/"/g, '&quot;');
      const labelWithTip = `${b.name} <span class="info-tip" data-tip="${safeDesc}">?</span>`;
      // Pass empty desc so fbRow doesn't add the level-flavor block under the row.
      return fbRow(b.id, labelWithTip, cur, b.max || 5, baseline, M20.FREEBIE_COSTS_MORTAL.background.cost,
        `${M20.FREEBIE_COSTS_MORTAL.background.cost} pt/dot`, null,
        null, '', 4, '', 0);
    }).join('');

    const virtueRows = M20.VIRTUES.map(v => {
      const cur     = (c.virtues || {})[v.id] || 1;
      const baseline = lb.virtues?.[v.id] ?? 1;
      // Custom data attr for mortal virtue handler (not data-fb-id since c.virtues is nested)
      const spent2 = Math.max(0, cur - baseline) * M20.FREEBIE_COSTS_MORTAL.virtue.cost;
      const dotsHtml = Array.from({length: 5}, (_, i) => {
        const val = i + 1;
        const isFree = val <= baseline;
        const isFilled = val <= cur;
        const dotCls = isFree ? 'dot-free' : 'dot-freebie';
        const tipText  = isFree ? 'Free (creation)' : `Costs ${M20.FREEBIE_COSTS_MORTAL.virtue.cost} freebie pts`;
        return `<span class="dot ${isFilled ? 'filled' : ''} ${dotCls}" data-val="${val}" title="${tipText}"></span>`;
      }).join('');
      const costDisplay = spent2 > 0
        ? `<span class="fb-cost-badge">${spent2} pts</span>`
        : `<span class="fb-cost-free">${M20.FREEBIE_COSTS_MORTAL.virtue.cost}/dot</span>`;
      return `
      <div class="fb-row" data-mortal-virtue-fb="${v.id}" data-baseline="${baseline}" data-cost="${M20.FREEBIE_COSTS_MORTAL.virtue.cost}" data-max="5">
        <div class="fb-row-label">
          <span>${v.name}</span>
          <span class="fb-row-desc">${v.description}</span>
        </div>
        <span class="dots" data-max="5">${dotsHtml}</span>
        <span class="fb-cost-hint fb-row-rate">${M20.FREEBIE_COSTS_MORTAL.virtue.cost} pts/dot</span>
        <div class="fb-row-cost">${costDisplay}</div>
      </div>`;
    }).join('');

    // Derived stats — Humanity & Willpower can be raised above their auto-derived
    // baseline by spending freebies. Min stays at baseline so they can't drop below.
    const humanityRow = fbRow('humanity', 'Humanity', c.humanity || 0, 10,
      lb.humanity || 0, M20.FREEBIE_COSTS_MORTAL.humanity.cost,
      `${M20.FREEBIE_COSTS_MORTAL.humanity.cost} pts/dot`, 'humanity', null, '', 99,
      `Base: Conscience (${c.virtues.conscience}) + Self-Control (${c.virtues.self_control})`, lb.humanity || 0);
    const willpowerRow = fbRow('willpower', 'Willpower', c.willpower || 1, 10,
      lb.willpower || 1, M20.FREEBIE_COSTS_MORTAL.willpower.cost,
      `${M20.FREEBIE_COSTS_MORTAL.willpower.cost} pt/dot`, 'willpower', null, '', 99,
      `Base: Courage (${c.virtues.courage})`, lb.willpower || 1);

    // Same structure as the Mage Finishing step: freebie bank, collapsible
    // sections with their cost and rule, Merits & Flaws, notes, summary.
    const K = M20.FREEBIE_COSTS_MORTAL;
    const fbd = this._fbDetails.bind(this);
    return `
      ${this.stepHeader('Finishing Touches',
        '"Now the steel is forged — only the temper remains."',
        `Spend your <strong>${pool} Freebie Points</strong> to push traits beyond their creation allocations, raise Humanity or Willpower above their derived values, or pick up Merits and Flaws. Click dots in any section below — the bank updates live. <span class="page-ref">HH II p. 35, 41</span>`)}

      ${this._fbBankHTML(pool, remaining)}

      ${fbd({ title: 'Humanity &amp; Willpower', costId: 'fb-cost-corestats', open: true,
        hint: `Humanity ${K.humanity.cost} pts/dot · Willpower ${K.willpower.cost} pt/dot · <span class="page-ref">HH II p. 35</span>`,
        note: 'Both start at the value your Virtues give them and can only be raised here.',
        body: `<div class="fb-group" id="fb-corestats">${humanityRow}${willpowerRow}</div>` })}
      ${fbd({ title: 'Attributes', costId: 'fb-cost-attrs', hint: `${K.attribute.cost} pts/dot over allocation`,
        note: 'Gold dots = covered by creation allocation. Purple dots = freebie cost.',
        body: `<div class="fb-cols-3" id="fb-attrs">${attrSection}</div>` })}
      ${fbd({ title: 'Abilities', costId: 'fb-cost-abilities', hint: `${K.ability.cost} pts/dot over allocation`,
        note: 'Gold dots = covered by creation allocation. Purple dots = freebie cost.',
        body: `<div class="fb-cols-3" id="fb-abilities">${abilSection}</div>` })}
      ${fbd({ title: 'Backgrounds', costId: 'fb-cost-bgs', hint: `${K.background.cost} pt/dot over the ${M20.CREATION_MORTAL.backgroundDots}-dot allocation`,
        body: `<div class="fb-group" id="fb-bgs">${bgRows}</div>` })}
      ${fbd({ title: 'Virtues', costId: 'fb-cost-virtues', hint: `${K.virtue.cost} pts/dot`,
        note: 'Raising a Virtue here does not raise Humanity or Willpower; buy those separately.',
        body: `<div class="fb-group" id="fb-virtues">${virtueRows}</div>` })}
      ${fbd({ title: 'Numina', costId: 'fb-cost-numina', hint: `${K.numina.cost} pts/dot · <span class="page-ref">HH II Ch. 4</span>`,
        note: `Mystical and psychic powers. True Faith is capped at 1 dot at creation. Rarely does a mortal possess more than a single class (Hedge Magic, Psychic Numina, or True Faith); Storyteller approval required to mix.`,
        body: `<div id="fb-numina">${this._renderMortalNuminaSection()}</div>` })}
      ${this._mfDetailsHTML()}
      ${this._finishingNotesHTML()}
      <div class="summary-section">
        <div class="summary-section-title">Character Summary</div>
        ${this.renderSummary()}
      </div>`;
  },

  /* ── Mortal freebie cost calculation ───────────────────────── */
  calcMortalFreebies() {
    const c = this.char;
    const costs = M20.FREEBIE_COSTS_MORTAL;
    const lb = this._lockedBaselines;
    let total = 0;

    if (lb && lb.attrs && Object.keys(lb.attrs).length) {
      // Step V (Finishing) — baselines locked. Charge freebies for any trait
      // above its baseline (which already absorbed the allocation pool).
      const sum = (obj, key) => Object.keys(obj).reduce((s, id) => s + (obj[id] - (lb[key]?.[id] || 0)), 0);

      // Attributes
      const attrIds = ['strength','dexterity','stamina','charisma','manipulation','appearance','perception','intelligence','wits'];
      attrIds.forEach(id => {
        total += Math.max(0, (c[id] || 1) - (lb.attrs[id] || 1)) * costs.attribute.cost;
      });
      // Abilities
      ['talents','skills','knowledges'].forEach(key => {
        Object.keys(c[key] || {}).forEach(id => {
          total += Math.max(0, (c[key][id] || 0) - (lb.abilities[id] || 0)) * costs.ability.cost;
        });
      });
      // Backgrounds (mortal only)
      M20.BACKGROUNDS_MORTAL_IDS.forEach(id => {
        total += Math.max(0, (c.backgrounds?.[id] || 0) - (lb.backgrounds[id] || 0)) * costs.background.cost;
      });
      // Virtues
      M20.VIRTUES.forEach(v => {
        total += Math.max(0, (c.virtues?.[v.id] || 1) - (lb.virtues?.[v.id] || 1)) * costs.virtue.cost;
      });
      // Derived stats above their baselines
      total += Math.max(0, (c.humanity || 0) - (lb.humanity || 0)) * costs.humanity.cost;
      total += Math.max(0, (c.willpower || 1) - (lb.willpower || 1)) * costs.willpower.cost;
      // Numina — no baseline, every dot costs full freebie cost
      if (c.numina && typeof c.numina === 'object') {
        Object.values(c.numina).forEach(r => { total += (r || 0) * costs.numina.cost; });
      }
    } else {
      // Earlier steps (no baselines yet) — preview over-allocation against
      // the raw creation pools so the sidebar counter stays useful.
      const attrPools = M20.CREATION_MORTAL.attrPoints;
      const attrGroups = {
        Physical: ['strength','dexterity','stamina'],
        Social:   ['charisma','manipulation','appearance'],
        Mental:   ['perception','intelligence','wits'],
      };
      Object.keys(attrGroups).forEach(cat => {
        const used = attrGroups[cat].reduce((s, id) => s + Math.max(0, (c[id] || 1) - 1), 0);
        const pi   = c.attr_priority.indexOf(cat);
        const pool = [attrPools.primary, attrPools.secondary, attrPools.tertiary][pi] || 0;
        total += Math.max(0, used - pool) * costs.attribute.cost;
      });
      const abilPools = M20.CREATION_MORTAL.abilityPoints;
      const abilCats = { Talents: 'talents', Skills: 'skills', Knowledges: 'knowledges' };
      Object.keys(abilCats).forEach(cat => {
        const key = abilCats[cat];
        const used = Object.values(c[key] || {}).reduce((s, v) => s + (v || 0), 0);
        const pi   = c.ability_priority.indexOf(cat);
        const pool = [abilPools.primary, abilPools.secondary, abilPools.tertiary][pi] || 0;
        total += Math.max(0, used - pool) * costs.ability.cost;
      });
      const bgs = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id));
      const bgUsed = bgs.reduce((s, b) => s + (c.backgrounds?.[b.id] || 0), 0);
      total += Math.max(0, bgUsed - M20.CREATION_MORTAL.backgroundDots) * costs.background.cost;
      const v = c.virtues || { conscience: 1, self_control: 1, courage: 1 };
      const virtueExtra = (v.conscience - 1) + (v.self_control - 1) + (v.courage - 1);
      total += Math.max(0, virtueExtra - M20.CREATION_MORTAL.virtuePoints) * costs.virtue.cost;
      // Numina (preview before Step V locks baselines)
      if (c.numina && typeof c.numina === 'object') {
        Object.values(c.numina).forEach(r => { total += (r || 0) * costs.numina.cost; });
      }
    }

    // Merits cost freebies; flaws grant them (capped by chronicle rule, default 7)
    total += this.calcMeritCost();
    total -= this.calcFlawBonus();

    return total;
  },

  /* ── Mortal Numina section renderer (used inside Step V's #fb-numina) ── */
  _renderMortalNuminaSection() {
    const c = this.char;
    const numina = (c.numina && typeof c.numina === 'object') ? c.numina : {};
    const cost = M20.FREEBIE_COSTS_MORTAL.numina.cost;

    const pathRow = (p) => {
      const cur = numina[p.id] || 0;
      const max = 5;
      const capAtCreation = p.maxAtCreation || 5;
      const safeDesc = (p.description || '').replace(/"/g, '&quot;');
      const systemTip = (p.system || '').replace(/"/g, '&quot;');
      const spent = cur * cost;
      const dotTip = (i) => {
        const lvl = p.levels && p.levels[i] ? p.levels[i] : '';
        return lvl ? ` title="${lvl.replace(/"/g, '&quot;')}"` : '';
      };
      const dotsHtml = Array.from({length: max}, (_, i) => {
        const val = i + 1;
        const isFilled = val <= cur;
        // Dots above capAtCreation are visually locked during creation.
        const isLocked = val > capAtCreation;
        const dotCls = isFilled ? 'dot-freebie' : (isLocked ? 'dot-locked' : 'dot-freebie');
        const title = isLocked ? ` title="Capped at ${capAtCreation} dot at creation"` : dotTip(i);
        return `<span class="dot ${isFilled ? 'filled' : ''} ${dotCls}"${isLocked ? '' : ''} data-val="${val}"${title}></span>`;
      }).join('');
      const costDisplay = spent > 0
        ? `<span class="fb-cost-badge">${spent} pts</span>`
        : `<span class="fb-cost-free">${cost}/dot</span>`;
      return `
      <div class="fb-row numina-row" data-numina-id="${p.id}" data-baseline="0" data-cost="${cost}" data-max="${max}" data-cap="${capAtCreation}">
        <div class="fb-row-label">
          <span>${p.name}
            <span class="info-tip" data-tip="${safeDesc}${systemTip ? '&#10;&#10;' + systemTip : ''}">?</span>
            <span class="page-ref" style="margin-left:0.4rem">${p.page || ''}</span>
          </span>
        </div>
        <span class="dots" data-max="${max}">${dotsHtml}</span>
        <span class="fb-row-rate"></span>
        <div class="fb-row-cost">${costDisplay}</div>
      </div>`;
    };

    return M20.NUMINA_CLASSES.map(cls => {
      const paths = M20.NUMINA.filter(p => p.class === cls);
      if (!paths.length) return '';
      // Count taken paths in this class for a small badge in the summary.
      const takenCount = paths.filter(p => (numina[p.id] || 0) > 0).length;
      const classSpend = paths.reduce((s, p) => s + ((numina[p.id] || 0) * cost), 0);
      const badge = takenCount > 0 ? ` <span class="numina-class-count">${takenCount} taken · ${classSpend} pts</span>` : '';
      return `<details class="numina-class">
        <summary class="numina-class-header">
          <span class="numina-class-name">${cls}</span>${badge}
          <span class="numina-class-caret"></span>
        </summary>
        ${paths.map(pathRow).join('')}
      </details>`;
    }).join('');
  },

  _mortalFreebieBreakdown() {
    const c = this.char;
    const rows = [];
    const attrPools = M20.CREATION_MORTAL.attrPoints;
    const attrGroups = {
      Physical: ['strength','dexterity','stamina'],
      Social:   ['charisma','manipulation','appearance'],
      Mental:   ['perception','intelligence','wits'],
    };
    let total = 0;
    Object.keys(attrGroups).forEach(cat => {
      const used = attrGroups[cat].reduce((s, id) => s + Math.max(0, (c[id] || 1) - 1), 0);
      const pi   = c.attr_priority.indexOf(cat);
      const pool = [attrPools.primary, attrPools.secondary, attrPools.tertiary][pi] || 0;
      const over = Math.max(0, used - pool);
      if (over > 0) { rows.push(`<div class="freebie-row"><span>${cat} Attributes (+${over} dots)</span><strong>${over * 5} pts</strong></div>`); total += over * 5; }
    });
    const abilPools = M20.CREATION_MORTAL.abilityPoints;
    const abilCats = { Talents: 'talents', Skills: 'skills', Knowledges: 'knowledges' };
    Object.keys(abilCats).forEach(cat => {
      const key = abilCats[cat];
      const used = Object.values(c[key] || {}).reduce((s, v) => s + (v || 0), 0);
      const pi   = c.ability_priority.indexOf(cat);
      const pool = [abilPools.primary, abilPools.secondary, abilPools.tertiary][pi] || 0;
      const over = Math.max(0, used - pool);
      if (over > 0) { rows.push(`<div class="freebie-row"><span>${cat} Abilities (+${over} dots)</span><strong>${over * 2} pts</strong></div>`); total += over * 2; }
    });
    const bgs = M20.BACKGROUNDS.filter(b => M20.BACKGROUNDS_MORTAL_IDS.includes(b.id));
    const bgUsed = bgs.reduce((s, b) => s + (c.backgrounds?.[b.id] || 0), 0);
    const bgOver = Math.max(0, bgUsed - M20.CREATION_MORTAL.backgroundDots);
    if (bgOver > 0) { rows.push(`<div class="freebie-row"><span>Backgrounds (+${bgOver} dots)</span><strong>${bgOver} pts</strong></div>`); total += bgOver; }

    const v = c.virtues || { conscience: 1, self_control: 1, courage: 1 };
    const virtueExtra = (v.conscience - 1) + (v.self_control - 1) + (v.courage - 1);
    const virtueOver = Math.max(0, virtueExtra - M20.CREATION_MORTAL.virtuePoints);
    if (virtueOver > 0) { rows.push(`<div class="freebie-row"><span>Virtues (+${virtueOver} dots)</span><strong>${virtueOver * 2} pts</strong></div>`); total += virtueOver * 2; }

    if (rows.length === 0) {
      return `<p class="freebie-empty">No freebie spending yet — all earlier steps stayed within their allocation pools.</p>`;
    }
    return rows.join('') + `<div class="freebie-row freebie-row-total"><span>Total</span><strong>${total} pts</strong></div>`;
  },

  /* ─── Mortal step listeners (delegated, no-op when DOM not present) ── */
  _attachMortalListeners(content) {
    const c = this.char;

    // Step I "About" fields (gender, pronouns, motivation, description), all optional
    ['gender', 'pronouns', 'motivation', 'description'].forEach(f => {
      const el = content.querySelector(`#f-${f}`);
      if (el) el.addEventListener('input', () => { c[f] = el.value; });
    });

    // Mortal attribute dots
    content.querySelectorAll('[data-mortal-attr]').forEach(grp => {
      grp.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const id  = grp.dataset.mortalAttr;
        const val = parseInt(dot.dataset.val);
        const cur = c[id] || 1;
        c[id] = (cur === val) ? Math.max(1, val - 1) : val;
        this.renderStep({ scroll: false });
        this.updateFreebieDisplay();
      });
    });

    // Mortal ability dots — capped at 3 during creation (4-5 require freebies, deferred)
    content.querySelectorAll('[data-mortal-abil]').forEach(grp => {
      grp.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const id   = grp.dataset.mortalAbil;
        const key  = grp.dataset.cat;
        const val  = parseInt(dot.dataset.val);
        if (val > this._mortalCreation().abilityMax) {
          toast('Abilities are capped at 3 dots at creation. Use Free Edit later to raise further.', 'error');
          return;
        }
        if (!c[key]) c[key] = {};
        const cur = c[key][id] || 0;
        if (cur === val) {
          if (val - 1 === 0) delete c[key][id];
          else c[key][id] = val - 1;
        } else {
          c[key][id] = val;
        }
        this.renderStep({ scroll: false });
        this.updateFreebieDisplay();
      });
    });

    // Mortal background dots
    content.querySelectorAll('[data-mortal-bg]').forEach(grp => {
      grp.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const id  = grp.dataset.mortalBg;
        const val = parseInt(dot.dataset.val);
        if (!c.backgrounds) c.backgrounds = {};
        const cur = c.backgrounds[id] || 0;
        if (cur === val) {
          if (val - 1 === 0) delete c.backgrounds[id];
          else c.backgrounds[id] = val - 1;
        } else {
          c.backgrounds[id] = val;
        }
        this.renderStep({ scroll: false });
        this.updateFreebieDisplay();
      });
    });

    // Mortal virtue dots — minimum 1 (auto)
    content.querySelectorAll('[data-mortal-virtue]').forEach(grp => {
      grp.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const id  = grp.dataset.mortalVirtue;
        const val = parseInt(dot.dataset.val);
        if (!c.virtues) c.virtues = { conscience: 1, self_control: 1, courage: 1 };
        const cur = c.virtues[id] || 1;
        c.virtues[id] = (cur === val) ? Math.max(1, val - 1) : val;
        this.renderStep({ scroll: false });
        this.updateFreebieDisplay();
      });
    });
  },

  /* ─── Event Listeners ──────────────────────────────────────── */
  // Drag-and-drop (or tap, or select) priority sorters: every builder's
  // Attribute and Ability ranking
  _attachPrioritySorters(content) {
    // Priority drag-and-drop sorters (steps 1 & 2)
    // Chips are draggable; tier labels are static drop targets
    $$('.priority-sorter', content).forEach(sorter => {
      const field = sorter.dataset.field;
      let dragCat = null; // category name being dragged

      sorter.addEventListener('dragstart', e => {
        const chip = e.target.closest('.priority-chip');
        if (!chip) return;
        dragCat = chip.dataset.cat;
        e.dataTransfer.effectAllowed = 'move';
        requestAnimationFrame(() => chip.classList.add('dragging'));
      });

      sorter.addEventListener('dragend', () => {
        $$('.priority-chip', sorter).forEach(el => el.classList.remove('dragging'));
        $$('.priority-dropzone', sorter).forEach(el => el.classList.remove('drag-over'));
        dragCat = null;
      });

      sorter.addEventListener('dragover', e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const zone = e.target.closest('.priority-dropzone');
        if (!zone) return;
        $$('.priority-dropzone', sorter).forEach(el => el.classList.remove('drag-over'));
        // Only highlight if dropping onto a different zone
        const zoneCat = zone.querySelector('.priority-chip')?.dataset.cat;
        if (zoneCat !== dragCat) zone.classList.add('drag-over');
      });

      sorter.addEventListener('dragleave', e => {
        const zone = e.target.closest('.priority-dropzone');
        if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
      });

      sorter.addEventListener('drop', e => {
        e.preventDefault();
        const zone = e.target.closest('.priority-dropzone');
        if (!zone || !dragCat) return;
        $$('.priority-dropzone', sorter).forEach(el => el.classList.remove('drag-over'));
        const dropCat = zone.querySelector('.priority-chip')?.dataset.cat;
        if (!dropCat || dropCat === dragCat) return;
        this._swapPriority(field, dragCat, dropCat);
      });

      // Tap model: arm a chip, then tap another chip or a tier label to swap.
      // Works for mouse and keyboard too; it never interferes with a drag
      // because dragstart fires before any click would.
      const catAt = tier => this.char[field][tier];
      const setArmed = chip => {
        $$('.priority-chip', sorter).forEach(el => el.classList.toggle('armed', el === chip));
        sorter.classList.toggle('has-armed', !!chip);
        $$('.priority-tier-label', sorter).forEach(lbl => {
          lbl.classList.toggle('tap-target', !!chip && catAt(+lbl.dataset.tier) !== chip.dataset.cat);
        });
      };
      sorter.addEventListener('click', e => {
        if (e.target.closest('.priority-select')) return;       // the <select> handles itself
        const armed = sorter.querySelector('.priority-chip.armed');
        const chip  = e.target.closest('.priority-chip');
        const label = e.target.closest('.priority-tier-label');
        if (chip) {
          if (!armed || armed === chip) { setArmed(armed === chip ? null : chip); return; }
          this._swapPriority(field, armed.dataset.cat, chip.dataset.cat, { scroll: false });
          return;
        }
        if (label && armed) {
          const target = catAt(+label.dataset.tier);
          if (target === armed.dataset.cat) { setArmed(null); return; }
          this._swapPriority(field, armed.dataset.cat, target, { scroll: false });
        }
      });
      sorter.addEventListener('keydown', e => {
        const chip = e.target.closest('.priority-chip');
        if (!chip) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chip.click(); }
        if (e.key === 'Escape') setArmed(null);
      });
      // <select> fallback (coarse pointers): pick a tier for this category.
      $$('.priority-select', sorter).forEach(sel => {
        sel.addEventListener('change', () => {
          const target = catAt(+sel.value);
          if (!this._swapPriority(field, sel.dataset.cat, target, { scroll: false })) sel.value = String(this.char[field].indexOf(sel.dataset.cat));
        });
      });
    });

  },

  attachStepListeners() {
    const content = $('#step-content');
    const c = this.char;

    this._attachListSearch(content);
    if (this._isVampire()) {
      this._attachPrioritySorters(content);
      VampireCreator.attach(this, content);
      return;
    }
    // Mortal-flow listeners (no-op when the matching DOM isn't in the current step)
    this._attachMortalListeners(content);
    if (this.charType === 'sorcerer') { SorcererUI.attachStep0(content, this); SorcererUI.attachBackgrounds(content, this); SorcererUI.attachNumina(content, this); }
    // Prism of Focus listeners (Step 0 mode picker, Step 4 focus section; no-op elsewhere)
    PrismUI.attachStep0(content, this);
    PrismUI.attachStep4(content, this);

    this.updateEmblem();
    if (!content._emblemBound) {
      content._emblemBound = true;
      content.addEventListener('change', () => this.updateEmblem());
      content.addEventListener('click', () => setTimeout(() => this.updateEmblem(), 0));
    }

    // Step 0 — Basic fields
    const bind = (id, field, transform) => {
      const el = $(id, content);
      if (!el) return;
      el.addEventListener('change', () => {
        c[field] = transform ? transform(el.value) : el.value;
        if (field === 'nature') this.updateNatureWillpower();
        if (field === 'arete') this.updateAreteLabel();
        this.updateFreebieDisplay();
      });
    };

    // Specialty text inputs — delegate across all steps
    content.addEventListener('input', e => {
      const inp = e.target.closest('.specialty-input');
      if (!inp) return;
      const id = inp.dataset.specialtyFor;
      if (!id) return;
      if (inp.value.trim()) c.specialties[id] = inp.value.trim();
      else delete c.specialties[id];
    });

    bind('#f-name', 'name');
    bind('#f-player', 'player');
    bind('#f-chronicle', 'chronicle');
    bind('#f-concept', 'concept');

    // ── Unlink chronicle ───────────────────────────────────────────────────
    $('#btn-unlink-chronicle', content)?.addEventListener('click', async () => {
      const chronicleName = c.linked_chronicle_name || c.chronicle || 'this Chronicle';
      if (!confirm(`Unlink from "${chronicleName}"?\n\nThis character will no longer be associated with that Chronicle.`)) return;
      c.chronicle_id       = null;
      c._join_code         = '';   // empty string signals server to clear chronicle_id
      c.linked_chronicle_name = null;
      c._chronicleRules    = null;
      Creator._lockedBaselines = null;
      try {
        if (Creator.editId) {
          await API.update(Creator.editId, { join_code: '' });
          toast('Unlinked from Chronicle', 'success');
        }
      } catch (err) {
        console.error(err);
        toast('Failed to save — unlink will apply on next save', 'error');
      }
      Creator.renderStep();
    });

    // ── Join code: live validation + chronicle name auto-fill ──────────────
    const joinInp    = $('#f-join-code', content);
    const joinStatus = $('#join-code-status', content);
    const chronInp   = $('#f-chronicle', content);
    if (joinInp) {
      let _joinDebounce;
      joinInp.addEventListener('input', () => {
        joinInp.value = joinInp.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
        clearTimeout(_joinDebounce);
        const code = joinInp.value.trim();
        c._join_code = code || '';
        if (code.length < 5) {
          if (joinStatus) { joinStatus.textContent = ''; joinStatus.className = 'join-code-status'; }
          // Code is being cleared — remove any previously applied chronicle customizations
          if (c._chronicleRules) {
            c._chronicleRules = null;
            c.chronicle_id    = null;
            Creator._lockedBaselines = null;
            PrismUI.refreshPicker(c);
          }
          return;
        }
        if (joinStatus) { joinStatus.textContent = '…'; joinStatus.className = 'join-code-status'; }
        _joinDebounce = setTimeout(async () => {
          const result = await Chronicle.lookupJoinCode(code);
          if (result) {
            joinStatus.textContent = '✓ ' + result.name;
            joinStatus.className = 'join-code-status valid';
            if (chronInp && !chronInp.value.trim()) {
              chronInp.value = result.name;
              c.chronicle = result.name;
            }
            // Apply chronicle customizations immediately so steps 1-6 reflect them
            c._chronicleRules    = result.rules || {};
            c._worldRules        = result.world_rules || null;
            c.chronicle_id       = result.id;
            Creator._lockedBaselines = null; // force recompute with new rules when step 6 is entered
            // Show customization summary popup if the chronicle has any
            showChronicleWelcomeModal(result.name, c._chronicleRules);
            PrismUI.applyChronicleMode(c, Creator);
            if (Creator.charType === 'sorcerer') SorcererUI.applyChronicleRules(c, Creator);
          } else {
            joinStatus.textContent = '✗ Invalid code';
            joinStatus.className = 'join-code-status invalid';
            // Invalid code — clear any stale chronicle customizations
            c._chronicleRules    = null;
            c.chronicle_id       = null;
            Creator._lockedBaselines = null;
            PrismUI.refreshPicker(c);
          }
        }, 400);
      });
    }
    bind('#f-paradigm', 'paradigm');

    // ── Multi-practice management ─────────────────────────────────────────────
    const practiceListEl = $('#practices-list', content);
    const practiceSelS4  = $('#f-practice-select', content);
    const practiceHintEl = $('#practice-hint', content);
    const paradigmNote   = $('#paradigm-practice-note', content);
    const paradigmSel    = $('#f-paradigm-select', content);
    const customAdder    = $('#practice-custom-adder', content);
    const customPracInp  = $('#f-practice-custom', content);

    const _abMap = Object.fromEntries(ALL_ABILITY_DEFS.map(a => [a.id, a.name]));

    const _syncPracticeStr = () => { c.practice = (c.practices || []).join(', '); };

    const _renderPracticesList = () => {
      if (!practiceListEl) return;
      const pracs = c.practices || [];
      practiceListEl.innerHTML = pracs.length
        ? pracs.map((name, i) => {
            const entry = M20.PRACTICES.find(p => p.name === name);
            return `<div class="practice-tag">
              <span class="practice-tag-name">${escHtml(name)}</span>
              ${entry ? `<span class="practice-tag-source">p. ${entry.page}</span>` : ''}
              <button class="practice-tag-remove" data-idx="${i}" title="Remove">×</button>
            </div>`;
          }).join('')
        : `<p class="practice-empty-hint">No practices added yet — use the dropdown below.</p>`;
    };

    const _updatePracticeHint = () => {
      if (!practiceHintEl) return;
      const matched = (c.practices || []).map(name => M20.PRACTICES.find(p => p.name === name)).filter(Boolean);
      if (!matched.length) { practiceHintEl.style.display = 'none'; return; }
      const abilities    = [...new Set(matched.flatMap(p => p.abilities.map(id => _abMap[id] || id)))];
      const instruments  = [...new Set(matched.flatMap(p => p.instruments || []))];
      practiceHintEl.innerHTML = `<span class="practice-hint-label">Suggested abilities:</span> ${abilities.join(', ')} &middot; `
        + `<span class="practice-hint-label">Common instruments:</span> ${instruments.join(', ')}`;
      practiceHintEl.style.display = '';
    };

    const _updateInstrumentHighlighting = () => {
      const instList = $('#instrument-list', content);
      if (!instList) return;
      const allSuggested = new Set((c.practices || []).flatMap(name => {
        const p = M20.PRACTICES.find(pr => pr.name === name);
        return p ? (p.instruments || []) : [];
      }));
      instList.querySelectorAll('.instrument-item:not(.instrument-item-custom)').forEach(lbl => {
        const inp = lbl.querySelector('input');
        if (!inp) return;
        const isSugg = allSuggested.has(inp.value);
        lbl.classList.toggle('suggested-instrument', isSugg);
        const textSpan = lbl.querySelector('.inst-text');
        let badge = lbl.querySelector('.suggested-badge');
        if (isSugg && !badge && textSpan) {
          badge = document.createElement('span');
          badge.className = 'suggested-badge';
          badge.title = 'Suggested from practice';
          badge.textContent = '✦';
          textSpan.appendChild(badge);
        } else if (!isSugg && badge) {
          badge.remove();
        }
      });
    };

    const _addPractice = (name) => {
      const trimmed = (name || '').trim();
      if (!trimmed) return;
      if (!c.practices) c.practices = [];
      if (c.practices.map(p => p.toLowerCase()).includes(trimmed.toLowerCase())) return; // no dupes
      c.practices.push(trimmed);
      _syncPracticeStr();
      _renderPracticesList();
      _updatePracticeHint();
      _updateInstrumentHighlighting();
      // Update paradigm suggestions when there's exactly one practice
      if (c.practices.length === 1 && paradigmSel) {
        const preset = M20.PRACTICES.find(p => p.name.toLowerCase() === trimmed.toLowerCase());
        if (preset) {
          const currentVal = paradigmSel.value;
          paradigmSel.innerHTML = `<option value="">— Choose a common paradigm —</option>`
            + this._buildParadigmOptsHTML(preset.paradigms)
            + `<option value="custom">Custom (write your own)</option>`;
          paradigmSel.value = currentVal;
          if (paradigmNote) {
            paradigmNote.innerHTML = `✦ Suggested paradigms for <em>${preset.name}</em> appear at the top of the list above.`;
            paradigmNote.style.display = '';
          }
        }
      }
    };

    // Remove practice via delegated click
    if (practiceListEl) {
      practiceListEl.addEventListener('click', e => {
        const btn = e.target.closest('.practice-tag-remove');
        if (!btn) return;
        const idx = parseInt(btn.dataset.idx);
        if (!isNaN(idx) && c.practices) {
          c.practices.splice(idx, 1);
          _syncPracticeStr();
          _renderPracticesList();
          _updatePracticeHint();
          _updateInstrumentHighlighting();
        }
      });
    }

    // Practice preset dropdown
    if (practiceSelS4) {
      practiceSelS4.addEventListener('change', () => {
        const val = practiceSelS4.value;
        if (!val) return;
        if (val === 'custom') {
          if (customAdder) customAdder.style.display = '';
          if (customPracInp) customPracInp.focus();
        } else {
          const preset = M20.PRACTICES.find(p => p.id === val)
            || (FALLEN && FALLEN.PRACTICES.find(p => p.id === val));
          if (preset) _addPractice(preset.name);
        }
        practiceSelS4.value = ''; // always reset dropdown
      });
    }

    // Custom practice adder
    if (customAdder) {
      const _doAddCustom = () => {
        const val = customPracInp?.value?.trim();
        if (val) _addPractice(val);
        if (customPracInp) customPracInp.value = '';
        customAdder.style.display = 'none';
      };
      $('#btn-add-practice-custom', content)?.addEventListener('click', _doAddCustom);
      $('#btn-cancel-practice-custom', content)?.addEventListener('click', () => {
        if (customPracInp) customPracInp.value = '';
        customAdder.style.display = 'none';
        if (practiceSelS4) practiceSelS4.value = '';
      });
      customPracInp?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); _doAddCustom(); } });
    }

    // Paradigm preset dropdown — fills textarea, updates practice suggestions
    const paradigmArea  = $('#f-paradigm', content);
    const practiceFromParadigmNoteEl = $('#practice-from-paradigm-note', content);
    if (paradigmSel && paradigmArea) {
      paradigmSel.addEventListener('change', () => {
        const val = paradigmSel.value;
        if (val && val !== 'custom') {
          const fallenPara = FALLEN && [...FALLEN.PARADIGMS, ...FALLEN.HERESIES].find(p => p.id === val);
          const preset = M20.PARADIGMS.find(p => p.id === val) || fallenPara;
          if (preset) {
            c.paradigm = fallenPara
              ? `${preset.name} — ${preset.description} (BotF p. ${preset.page})`
              : `${preset.desc} (M20 p. ${preset.page})`;
            paradigmArea.value = c.paradigm;
            paradigmArea.focus();
            // Update practice dropdown with suggested practices for this paradigm
            if (practiceSelS4) {
              const suggestedIds = M20.PRACTICES.filter(p => p.paradigms.includes(preset.id)).map(p => p.id);
              practiceSelS4.innerHTML = `<option value="">＋ Add a practice…</option>`
                + this._buildPracticeOptsHTML(suggestedIds)
                + `<option value="custom">Custom (write your own)…</option>`;
            }
            if (practiceFromParadigmNoteEl) {
              practiceFromParadigmNoteEl.innerHTML = `✦ Suggested practices for <em>${preset.name}</em> appear at the top of the list above.`;
              practiceFromParadigmNoteEl.style.display = '';
            }
          }
        } else if (val === 'custom') {
          c.paradigm = '';
          paradigmArea.value = '';
          paradigmArea.focus();
          // Reset practice dropdown to flat list
          if (practiceSelS4) {
            practiceSelS4.innerHTML = `<option value="">＋ Add a practice…</option>`
              + this._buildPracticeOptsHTML()
              + `<option value="custom">Custom (write your own)…</option>`;
          }
          if (practiceFromParadigmNoteEl) { practiceFromParadigmNoteEl.style.display = 'none'; }
        }
        // Reset dropdown back to blank so it can be used again as a picker
        paradigmSel.value = '';
      });
    }
    bind('#f-notes', 'notes');


    // Concept select sync
    const conceptSel = $('#f-concept-select', content);
    const conceptInp = $('#f-concept', content);
    if (conceptSel && conceptInp) {
      conceptSel.addEventListener('change', () => {
        if (conceptSel.value) conceptInp.value = conceptSel.value;
        c.concept = conceptInp.value;
      });
      conceptInp.addEventListener('input', () => { c.concept = conceptInp.value; });
    }

    // Archetype N/D buttons, delete buttons, and custom archetype form
    content.addEventListener('click', e => {
      // N or D assignment button
      const ndBtn = e.target.closest('.archetype-nd-btn');
      if (ndBtn) {
        e.stopPropagation();
        const archName = ndBtn.dataset.archetype;
        const role     = ndBtn.dataset.role; // 'nature' or 'demeanor'
        c[role] = (c[role] === archName) ? '' : archName;
        if (role === 'nature') this.updateNatureWillpower();
        this.updateFreebieDisplay();
        // Update highlights in-place without full re-render
        $$('.archetype-nd-btn.nd-n', content).forEach(b =>
          b.classList.toggle('nd-active-n', c.nature === b.dataset.archetype));
        $$('.archetype-nd-btn.nd-d', content).forEach(b =>
          b.classList.toggle('nd-active-d', c.demeanor === b.dataset.archetype));
        $$('.archetype-card', content).forEach(card => {
          const n = card.dataset.archetype;
          card.classList.toggle('nd-nature',   c.nature   === n);
          card.classList.toggle('nd-demeanor', c.demeanor === n);
        });
        // Update legend
        const leg = $('#archetype-nd-legend-nature', content);
        const legD = $('#archetype-nd-legend-demeanor', content);
        if (leg)  leg.innerHTML  = `<span class="nd-legend-n">N</span> Nature${c.nature   ? ` \u2014 <em>${c.nature}</em>`   : ''}`;
        if (legD) legD.innerHTML = `<span class="nd-legend-d">D</span> Demeanor${c.demeanor ? ` \u2014 <em>${c.demeanor}</em>` : ''}`;
        return;
      }

      // Delete custom archetype
      const delBtn = e.target.closest('.archetype-delete-btn');
      if (delBtn) {
        e.stopPropagation();
        const archName = delBtn.dataset.archetype;
        c.customArchetypes = (c.customArchetypes || []).filter(a => a.name !== archName);
        if (c.nature   === archName) c.nature   = '';
        if (c.demeanor === archName) c.demeanor = '';
        this.renderStep();
        return;
      }

      // Show custom archetype form
      if (e.target.closest('#btn-show-custom-arch')) {
        const form = $('#custom-archetype-form', content);
        if (form) form.style.display = '';
        e.target.style.display = 'none';
        return;
      }

      // Cancel custom archetype form
      if (e.target.closest('#btn-custom-arch-cancel')) {
        const form = $('#custom-archetype-form', content);
        if (form) form.style.display = 'none';
        const showBtn = $('#btn-show-custom-arch', content);
        if (showBtn) showBtn.style.display = '';
        ['f-custom-arch-name', 'f-custom-arch-wp', 'f-custom-arch-desc'].forEach(id => {
          const el = $(`#${id}`, content);
          if (el) el.value = '';
        });
        return;
      }

      // Submit custom archetype
      if (e.target.closest('#btn-custom-arch-submit')) {
        const nameEl = $('#f-custom-arch-name', content);
        const wpEl   = $('#f-custom-arch-wp', content);
        const descEl = $('#f-custom-arch-desc', content);
        const name   = nameEl ? nameEl.value.trim() : '';
        if (!name) { toast('Please enter an archetype name.', 'error'); return; }
        const allNames = [
          ...M20.ARCHETYPES.map(a => a.name),
          ...(c.customArchetypes || []).map(a => a.name),
        ];
        if (allNames.includes(name)) { toast('An archetype with that name already exists.', 'error'); return; }
        if (!c.customArchetypes) c.customArchetypes = [];
        c.customArchetypes.push({
          name,
          willpower:   wpEl   ? wpEl.value.trim()   : '',
          description: descEl ? descEl.value.trim() : '',
        });
        this.renderStep();
        return;
      }
    });

    // View toggle buttons (archetype view, mf view)
    $$('.view-toggle-btn[data-pref]', content).forEach(btn => {
      btn.addEventListener('click', () => {
        UiPrefs.set(btn.dataset.pref, btn.dataset.val);
        this.renderStep();
      });
    });

    // Essence cards
    $$('.essence-card', content).forEach(card => {
      card.addEventListener('click', () => {
        c.essence = card.dataset.essence;
        $$('.essence-card', content).forEach(el => el.classList.toggle('selected', el.dataset.essence === c.essence));
      });
    });

    // Affiliation tabs — display only, never touch character data.
    // Clicking a tab just shows that panel for browsing; the selection is
    // committed only when a tradition card is actually clicked.
    $$('.affil-tab', content).forEach(tab => {
      tab.addEventListener('click', () => {
        if (tab.classList.contains('affil-tab-restricted')) {
          toast('That faction is not allowed in this Chronicle.', 'error');
          return;
        }
        const panelId = tab.dataset.affil;
        $$('.affil-tab', content).forEach(t => t.classList.toggle('active', t.dataset.affil === panelId));
        $$('[id^="tradition-panel-"]', content).forEach(p => {
          p.style.display = p.id.endsWith(panelId) ? 'grid' : 'none';
        });
      });
    });

    // Phone accordion: the ▾ button shows/hides a card's description without
    // selecting it (display: none on desktop, where the card is always open).
    $$('.trad-expand', content).forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const open = btn.closest('.tradition-card, .essence-card').classList.toggle('expanded');
        btn.setAttribute('aria-expanded', String(open));
      });
    });
    // Archetype cards are collapsed on phones; a tap on the card body (not an
    // N/D or delete button) opens the description. No-op on wider screens.
    $$('.archetype-card', content).forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('button') || !matchMedia('(max-width: 600px)').matches) return;
        card.classList.toggle('expanded');
      });
    });

    // Tradition cards — clicking a card commits both the tradition and the
    // affiliation (so browsing other tabs never deselects a prior choice).
    $$('.tradition-card', content).forEach(card => {
      card.addEventListener('click', () => {
        // Nephandic sect cards reuse .tradition-card for its styling and the ▾
        // accordion, but carry data-sect and are committed by their own handler.
        if (card.classList.contains('fallen-sect-card')) return;
        if (card.classList.contains('tradition-card-restricted')) {
          toast('That faction is not allowed in this Chronicle.', 'error');
          return;
        }
        c.tradition  = card.dataset.tradition;
        c.affiliation = card.dataset.type;           // Traditions / Technocracy / Disparates
        $$('.tradition-card', content).forEach(t => t.classList.toggle('selected', t.dataset.tradition === c.tradition));
        // Keep the active tab in sync with the chosen affiliation
        $$('.affil-tab', content).forEach(t => t.classList.toggle('active', t.dataset.affil === c.affiliation));
        $$('[id^="tradition-panel-"]', content).forEach(p => {
          p.style.display = p.id.endsWith(c.affiliation) ? 'grid' : 'none';
        });
        // Auto-set affinity sphere if the tradition has exactly one
        const trad = [...M20.TRADITIONS, ...M20.TECHNOCRACY, ...M20.DISPARATES].find(t => t.name === c.tradition);
        if (trad?.affinitySpheres?.length === 1) c.affinity_sphere = trad.affinitySpheres[0].toLowerCase();
        else c.affinity_sphere = '';
      });
    });

    // ── The Fallen ───────────────────────────────────────────────────────────
    // Origin cards. Choosing one re-renders Step 0, because only Barabbi get the
    // prior-faction picker and the Affinity Sphere rule differs by origin.
    $$('.fallen-origin-card', content).forEach(card => {
      card.addEventListener('click', () => {
        if (card.classList.contains('fallen-restricted')) {
          toast('That origin is not allowed in this Chronicle.', 'error');
          return;
        }
        const id = card.dataset.origin;
        if (c.nephandi_origin === id) return;
        c.nephandi_origin = id;
        if (id !== 'barabbi') {
          // Caul-Born and Widderslainte never had a faction, so they never
          // inherit one's Affinity Sphere either.
          c.nephandi_prior_faction = '';
          c.nephandi_prior_affiliation = '';
          c.affinity_sphere = '';
        }
        this.renderStep({ scroll: false });
        this.updateSidebar();
      });
    });

    // The faction a Barabbus Fell from still grants their Affinity Sphere.
    const prior = $('#fallen-prior-faction', content);
    if (prior) prior.addEventListener('change', () => {
      c.nephandi_prior_faction = prior.value;
      const group = Object.entries(NEPHANDI_PRIOR_GROUPS)
        .find(([, names]) => names.includes(prior.value));
      c.nephandi_prior_affiliation = group ? group[0] : '';
      const trad = [...M20.TRADITIONS, ...M20.TECHNOCRACY, ...M20.DISPARATES]
        .find(t => t.name === prior.value);
      c.affinity_sphere = trad?.affinitySpheres?.length === 1
        ? trad.affinitySpheres[0].toLowerCase() : '';
      this.updateSidebar();
    });

    // Infernal Pact rating — changes the freebie pool, so the bank must refresh.
    const pactSel = $('#fallen-pact', content);
    if (pactSel) pactSel.addEventListener('change', () => {
      c.pact_rating = parseInt(pactSel.value, 10) || 0;
      this.renderStep({ scroll: false });
      this.updateFreebieDisplay();
      this.updateSidebar();
    });

    // Sect cards. The sect is stored in `tradition`, like every other
    // affiliation's sub-faction, so nothing downstream needs a new column.
    $$('.fallen-sect-card', content).forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('.trad-expand')) return;
        if (card.classList.contains('tradition-card-restricted')) {
          toast('That sect is not allowed in this Chronicle.', 'error');
          return;
        }
        c.tradition = card.dataset.sect;
        $$('.fallen-sect-card', content).forEach(s => s.classList.toggle('selected', s.dataset.sect === c.tradition));
        this.updateSidebar();
      });
    });

    this._attachPrioritySorters(content);

    // Attribute dots (step 1)
    $$('.attr-block', content).forEach(block => {
      block.querySelectorAll('.attr-row').forEach(row => {
        const dotsEl = row.querySelector('.dots');
        if (!dotsEl) return;
        dotsEl.addEventListener('click', e => {
          const dot = e.target.closest('.dot');
          if (!dot) return;
          const val = parseInt(dot.dataset.val);

          // Determine category from the block
          const blockTitle = block.querySelector('.attr-block-title').textContent.toLowerCase();
          let attrIds = [];
          if (blockTitle.includes('physical')) attrIds = ['strength','dexterity','stamina'];
          else if (blockTitle.includes('social')) attrIds = ['charisma','manipulation','appearance'];
          else if (blockTitle.includes('mental')) attrIds = ['perception','intelligence','wits'];
          else if (blockTitle.includes('talents')) attrIds = M20.TALENTS.map(a => a.id);
          else if (blockTitle.includes('skills')) attrIds = M20.SKILLS.map(a => a.id);
          else if (blockTitle.includes('knowledges')) attrIds = M20.KNOWLEDGES.map(a => a.id);

          // Find which attribute this row is
          const attrRow = e.target.closest('.attr-row');
          if (!attrRow) return;

          // Ability rows
          if (attrRow.dataset.ability) {
            const id  = attrRow.dataset.ability;
            const cat = attrRow.dataset.category;
            const cur = c[cat][id] || 0;
            c[cat][id] = cur === val ? Math.max(0, val - 1) : val;
            this.refreshDots(dotsEl, c[cat][id]);
            this.refreshAbilityPoints(block, cat);
            this.updateFreebieDisplay();
            // Update level description in-place
            const newVal = c[cat][id];
            const abilDef = ALL_ABILITY_DEFS.find(a => a.id === id);
            const descEl = attrRow.querySelector('.attr-desc');
            if (descEl && abilDef) {
              descEl.textContent = (newVal > 0 && abilDef.levels) ? abilDef.levels[newVal - 1]
                                 : (newVal > 0 ? abilDef.description : '');
            }
            // Show/hide specialty row
            const specThreshold = GENERAL_ABILITY_IDS.has(id) ? 1 : 4;
            const specRow = attrRow.querySelector('.specialty-row');
            if (specRow) {
              specRow.style.display = newVal >= specThreshold ? '' : 'none';
              if (newVal < specThreshold) { delete c.specialties[id]; const inp = specRow.querySelector('.specialty-input'); if (inp) inp.value = ''; }
            }
            return;
          }

          // Attribute rows — find attribute id by position
          const allRows = [...block.querySelectorAll('.attr-row')];
          const rowIdx = allRows.indexOf(attrRow);
          const attrId = attrIds[rowIdx];
          if (!attrId) return;

          const cur = c[attrId] || 1;
          c[attrId] = cur === val ? Math.max(1, val - 1) : val;
          this.refreshDots(dotsEl, c[attrId]);
          this.refreshAttrPoints(block, attrId);
          this.updateFreebieDisplay();
          // Update level description in-place
          const descEl = attrRow.querySelector('.attr-desc');
          if (descEl) {
            const attrDef = Object.values(M20.ATTRIBUTES).flat().find(a => a.id === attrId);
            descEl.textContent = attrDef?.levels ? attrDef.levels[c[attrId] - 1] : (attrDef?.description || '');
          }
          // Show/hide specialty row
          const specRow = attrRow.querySelector('.specialty-row');
          if (specRow) {
            specRow.style.display = c[attrId] >= 4 ? '' : 'none';
            if (c[attrId] < 4) { delete c.specialties[attrId]; const inp = specRow.querySelector('.specialty-input'); if (inp) inp.value = ''; }
          }
        });
      });
    });

    // Secondary ability — add (select change). Preserve scroll position so
    // adding an entry near the bottom of a long Step III column doesn't yank
    // the page back to the top.
    $$('.secondary-add-select', content).forEach(sel => {
      sel.addEventListener('change', () => {
        const id  = sel.value;
        const cat = sel.dataset.category;
        if (!id || !cat) return;
        c[cat][id] = 0;
        this.renderStep({ scroll: false });
      });
    });

    // Secondary ability — remove (delegated click)
    content.addEventListener('click', e => {
      const btn = e.target.closest('.btn-remove-secondary');
      if (!btn) return;
      const id  = btn.dataset.abilityId;
      const cat = btn.dataset.category;
      if (!id || !cat) return;
      delete c[cat][id];
      delete c.specialties[id];
      // Also remove from custom_ability_names if it's a custom ability
      if (c.custom_ability_names && c.custom_ability_names[id]) {
        delete c.custom_ability_names[id];
      }
      this.renderStep({ scroll: false });
    });

    // Custom ability — add (button click)
    content.addEventListener('click', e => {
      const btn = e.target.closest('.btn-add-custom');
      if (!btn) return;
      const cat = btn.dataset.category;
      const input = content.querySelector(`.custom-ability-input[data-category="${cat}"]`);
      if (!input) return;
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      // Generate a unique ID
      const id = 'cust_' + Date.now().toString(36);
      if (!c.custom_ability_names) c.custom_ability_names = {};
      c.custom_ability_names[id] = name;
      c[cat][id] = 0;
      this.renderStep({ scroll: false });
    });

    // Custom ability — add on Enter key
    content.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const input = e.target.closest('.custom-ability-input');
      if (!input) return;
      e.preventDefault();
      const btn = content.querySelector(`.btn-add-custom[data-category="${input.dataset.category}"]`);
      if (btn) btn.click();
    });

    // Background dots (step 3)
    $$('[data-bg]', content).forEach(row => {
      const dotsEl = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const bgId  = row.dataset.bg;
        const bgMax = parseInt(row.dataset.bgMax) || 5;
        const val   = parseInt(dot.dataset.val);
        const cur   = c.backgrounds[bgId] || 0;
        c.backgrounds[bgId] = cur === val ? Math.max(0, val - 1) : Math.min(bgMax, val);
        this.refreshDots(dotsEl, c.backgrounds[bgId]);
        // Update level description in-place
        const descEl = row.querySelector('.attr-desc');
        if (descEl) {
          const bgDef = M20.BACKGROUNDS.find(b => b.id === bgId);
          const newVal = c.backgrounds[bgId];
          descEl.textContent = bgDef?.levels && newVal > 0 ? bgDef.levels[newVal - 1] : (bgDef?.description || '');
        }
        // Re-lock baselines so bonus accounting reflects the just-changed value
        this._lockBaselines();
        const aff3 = c.affiliation || 'Traditions';
        const chronBgs3 = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name)
          .map(bg => ({ id: bg.id, doubleCost: false }));
        const allBgs3 = [...filteredBackgrounds(aff3), ...chronBgs3];
        const lb3live = this._lockedBaselines;
        const rawBgTotal = allBgs3.reduce((s, bg) => s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1), 0);
        const bonusBgTotal = allBgs3.reduce((s, bg) => s + (lb3live?.bonusBgs?.[bg.id] || 0), 0);
        const bgUsed = Math.max(0, rawBgTotal - bonusBgTotal);
        const remEl = $('#bg-remaining', content);
        const noteEl = $('#bg-freebie-note', content);
        if (remEl) {
          const rem = M20.CREATION.backgroundDots - bgUsed;
          const over = Math.max(0, -rem);
          remEl.textContent = Math.max(0, rem);
          remEl.style.color = 'var(--gold-bright)';
          if (noteEl) {
            noteEl.textContent = `+${over} via freebies`;
            noteEl.style.display = over > 0 ? 'block' : 'none';
          }
        }
        this.updateFreebieDisplay();
      });
    });

    // Wonder section (step 3) — attach listeners for the multi-instance wonder background
    this._attachWonderListeners(content);

    // Sphere dots (step 5)
    $$('[data-sphere]', content).forEach(card => {
      const dotsEl = card.querySelector('.dots');
      if (!dotsEl) return;
      const sphereId = card.dataset.sphere;
      const sphere   = M20.SPHERES.find(s => s.id === sphereId);

      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = c.spheres[sphereId] || 0;
        c.spheres[sphereId] = cur === val ? Math.max(0, val - 1) : Math.min(3, val);
        this.refreshDots(dotsEl, c.spheres[sphereId]);

        // Auto-set Arete to match highest sphere (min 1+areteBonus, max 3 at creation)
        const maxSphere = Object.values(c.spheres).reduce((m, v) => Math.max(m, v), 0);
        const oldArete = c.arete || 1;
        const areteBonus = this._lockedBaselines?.areteBonus || 0;
        const newArete = Math.max(1 + areteBonus, Math.min(3, maxSphere));
        c.arete = newArete;
        const areteIndicator = $('#sphere-step-arete', content);
        if (areteIndicator) areteIndicator.textContent = newArete;
        if (newArete < oldArete) {
          toast(`Arete reduced to ${newArete} to match highest Sphere -- freebie points refunded.`);
        }

        // Show/hide specialty row (always hidden at creation; spheres capped at 3)
        const specRow = card.querySelector('.specialty-row');
        if (specRow) specRow.style.display = 'none';

        // Update rank display
        const rankEl = $(`#sphere-rank-${sphereId}`, content);
        if (rankEl && sphere) {
          const rv = c.spheres[sphereId];
          rankEl.innerHTML = rv > 0 ? sphere.ranks[rv-1]?.name || '' : '<em>Unlearned</em>';
        }

        // Update points display — re-lock first so bonus accounting reflects the just-changed value
        this._lockBaselines();
        const rawSphTotal = Object.values(c.spheres).reduce((s, v) => s + v, 0);
        const lb5live = this._lockedBaselines;
        const bonusSphTotal = M20.SPHERES.reduce((s, sph) => s + (lb5live?.bonusSpheres?.[sph.id] || 0), 0);
        const sphUsed = Math.max(0, rawSphTotal - bonusSphTotal);
        const remEl = $('#sphere-remaining', content);
        const sphNoteEl = $('#sphere-freebie-note', content);
        if (remEl) {
          const rem = M20.CREATION.sphereDots - sphUsed;
          const over = Math.max(0, -rem);
          remEl.textContent = Math.max(0, rem);
          remEl.style.color = 'var(--gold-bright)';
          if (sphNoteEl) {
            sphNoteEl.textContent = `+${over} via freebies`;
            sphNoteEl.style.display = over > 0 ? 'block' : 'none';
          }
        }
        this.updateFreebieDisplay();

        // Detail panel
        const detail = $('#sphere-rank-detail', content);
        if (detail && sphere && c.spheres[sphereId] > 0) {
          const rank = sphere.ranks[c.spheres[sphereId] - 1];
          detail.innerHTML = `
            <strong style="color:var(--purple-bright)">${sphere.name} ${c.spheres[sphereId]} — ${rank.name}</strong><br>
            <span style="color:var(--text-mid)">${rank.description}</span>`;
        }
      });

      // Show rank detail on hover (mouse) or tap (touch)
      TapToggle.onHoverOrTap(card, () => {
        const detail = $('#sphere-rank-detail', content);
        if (!detail || !sphere) return;
        const rv = c.spheres[sphereId] || 0;
        if (rv > 0) {
          const rank = sphere.ranks[rv - 1];
          detail.innerHTML = `<strong style="color:var(--purple-bright)">${sphere.name} ${rv} — ${rank.name}</strong><br>
            <span style="color:var(--text-mid)">${rank.description}</span>`;
        } else {
          detail.innerHTML = `<strong style="color:var(--purple-dim)">${sphere.name}</strong><br>
            <span style="color:var(--text-dim)">${sphere.description}</span>`;
        }
      });
    });

    // Affinity sphere select (step 5)
    const affinitySelect = $('#affinity-select', content);
    if (affinitySelect) {
      affinitySelect.addEventListener('change', () => {
        c.affinity_sphere = affinitySelect.value.toLowerCase();
        // Auto-add first dot if needed
        if (c.affinity_sphere && !c.spheres[c.affinity_sphere]) {
          const sphereObj = M20.SPHERES.find(s => s.id === c.affinity_sphere);
          if (sphereObj && !c.spheres[sphereObj.id]) c.spheres[sphereObj.id] = 1;
        }
        this.renderStep(); // Re-render to update highlights
      });
    }
    const affinitySelect2 = $('#affinity-select-2', content);
    if (affinitySelect2) {
      affinitySelect2.addEventListener('change', () => {
        c.affinity_sphere_2 = affinitySelect2.value.toLowerCase();
        this.renderStep();
      });
    }

    // Core stat dots (step 6) — identified by data-stat attribute
    const areteBonus = this._lockedBaselines?.areteBonus || 0;
    const statMinima = { arete: Math.max(1, 1 + areteBonus), willpower: 1, quintessence: 0, paradox: 0 };
    $$('.dots[data-stat]', content).forEach(dotsEl => {
      const field = dotsEl.dataset.stat;
      if (!field) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = c[field] || 0;
        c[field] = cur === val ? Math.max(statMinima[field] ?? 0, val - 1) : val;
        this.refreshDots(dotsEl, c[field]);
        if (field === 'arete') this.updateAreteLabel();
        this.updateFreebieDisplay();
      });
    });

    // Instruments — live tally update (no-op if not on step 4)
    const updateInstrumentTally = () => {
      const tally = $('#instrument-tally', content);
      if (!tally) return;
      const count = (c.instruments || []).length;
      const atTarget = count >= 7;
      tally.className = 'instrument-tally' + (atTarget ? ' at-target' : '');
      tally.innerHTML = `<span class="inst-count">${count}</span>`
        + `<span class="inst-label"> selected</span>`
        + `<span class="inst-hint">${atTarget ? ' ✓' : ' (~7 recommended)'}</span>`;
    };

    // Helper: attach listeners to a single instrument label element
    const attachInstrumentItemListeners = (label, inp) => {
      inp.addEventListener('change', () => {
        const instruments = c.instruments || [];
        if (inp.checked) {
          if (!instruments.includes(inp.value)) instruments.push(inp.value);
          c.instruments = instruments;
          label.classList.add('checked');
        } else {
          c.instruments = instruments.filter(i => i !== inp.value);
          if (inp.dataset.custom) {
            label.remove(); // DOM remove — no renderStep(), no scroll jump
          } else {
            label.classList.remove('checked');
          }
        }
        updateInstrumentTally();
      });
    };

    // Instruments — checkboxes (built-in + any already-rendered custom)
    $$('.instrument-item', content).forEach(label => {
      const inp = label.querySelector('input[type="checkbox"]');
      if (inp) attachInstrumentItemListeners(label, inp);
    });

    // Instruments — add custom (DOM append; no renderStep() so no scroll jump)
    const customInstrumentInput = $('#f-custom-instrument', content);
    const instrumentListEl = $('#instrument-list', content);
    const addCustomBtn = $('#btn-add-instrument', content);
    const addCustomInstrument = () => {
      if (!customInstrumentInput) return;
      const val = customInstrumentInput.value.trim();
      if (!val) return;
      if ((c.instruments || []).includes(val)) {
        customInstrumentInput.value = '';
        return;
      }
      c.instruments = [...(c.instruments || []), val];
      // Append new label to DOM directly — avoids full re-render + scroll reset
      if (instrumentListEl) {
        const safeId = 'custom_' + val.replace(/[^a-zA-Z0-9]/g, '_');
        const label = document.createElement('label');
        label.className = 'instrument-item instrument-item-custom checked';
        label.htmlFor = `inst-${safeId}`;
        label.innerHTML = `<input type="checkbox" id="inst-${safeId}" value="${val.replace(/"/g, '&quot;')}" checked data-custom="true" />`
          + val
          + `<button class="instrument-tag-remove" data-instrument="${val.replace(/"/g, '&quot;')}" title="Remove">\u00d7</button>`;
        const inp = label.querySelector('input');
        attachInstrumentItemListeners(label, inp);
        instrumentListEl.appendChild(label);
      }
      customInstrumentInput.value = '';
      customInstrumentInput.focus();
      updateInstrumentTally();
    };
    if (addCustomBtn) addCustomBtn.addEventListener('click', addCustomInstrument);
    if (customInstrumentInput) {
      customInstrumentInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); addCustomInstrument(); }
      });
    }

    // Instruments — remove custom tag (× button) — DOM remove, no scroll jump
    content.addEventListener('click', e => {
      const btn = e.target.closest('.instrument-tag-remove');
      if (!btn) return;
      const val = btn.dataset.instrument;
      c.instruments = (c.instruments || []).filter(i => i !== val);
      btn.closest('.instrument-item').remove();
      updateInstrumentTally();
    });

    // ── Resonance listeners (Step 4) ─────────────────────────────
    const resonanceList = $('#resonance-list', content);
    if (resonanceList) {
      // Helper: update a single item's dots + cost tag after a rating change
      const refreshResItem = (idx) => {
        const item = resonanceList.querySelector(`.resonance-item[data-res-idx="${idx}"]`);
        if (!item || !c.resonance?.[idx]) return;
        const res = c.resonance[idx];
        const isFirst = idx === 0;
        const r = res.rating || 1;
        item.querySelectorAll('.dot[data-res-dot]').forEach(dot => {
          const d = parseInt(dot.dataset.resDot);
          const isFreebie = isFirst ? d > 1 : true;
          dot.className = `dot ${d <= r ? 'filled' : ''} ${isFreebie ? 'dot-freebie' : 'dot-free'}`;
        });
        const costTag = item.querySelector('.resonance-cost-tag');
        if (costTag) {
          const freeStart = isFirst ? 1 : 0;
          let cost = 0;
          for (let d = freeStart + 1; d <= r; d++) cost += d * 3;
          costTag.textContent = isFirst && r === 1 ? '1 free dot' : `${cost} freebie${cost !== 1 ? 's' : ''}`;
        }
      };

      // Description input
      resonanceList.addEventListener('input', e => {
        const inp = e.target.closest('.resonance-desc-input');
        if (!inp) return;
        const idx = parseInt(inp.dataset.resIdx);
        if (c.resonance?.[idx] !== undefined) c.resonance[idx].description = inp.value;
      });

      // Flavor select
      resonanceList.addEventListener('change', e => {
        const sel = e.target.closest('.resonance-flavor-select');
        if (!sel) return;
        const idx = parseInt(sel.dataset.resIdx);
        if (!c.resonance?.[idx]) return;
        c.resonance[idx].flavor = sel.value;
        // Update flavor description in DOM
        const item = resonanceList.querySelector(`.resonance-item[data-res-idx="${idx}"]`);
        if (item) {
          let descEl = item.querySelector('.resonance-flavor-desc');
          const fd = sel.value ? (M20.RESONANCE_FLAVORS.find(f => f.id === sel.value)?.desc || '') : '';
          if (fd) {
            if (!descEl) { descEl = document.createElement('div'); descEl.className = 'resonance-flavor-desc'; item.appendChild(descEl); }
            descEl.textContent = fd;
          } else if (descEl) { descEl.remove(); }
        }
        this.updateFreebieDisplay();
      });

      // Dot rating clicks
      resonanceList.addEventListener('click', e => {
        const dot = e.target.closest('.dot[data-res-dot]');
        if (!dot) return;
        const idx = parseInt(dot.dataset.resIdx);
        const val = parseInt(dot.dataset.resDot);
        if (!c.resonance?.[idx]) return;
        const cur = c.resonance[idx].rating || 1;
        c.resonance[idx].rating = cur === val ? Math.max(1, val - 1) : val;
        refreshResItem(idx);
        this.updateFreebieDisplay();
      });

      // Remove resonance button — re-render list (no scroll jump since we target only the list)
      resonanceList.addEventListener('click', e => {
        const btn = e.target.closest('.resonance-remove-btn');
        if (!btn) return;
        const idx = parseInt(btn.dataset.resIdx);
        c.resonance.splice(idx, 1);
        resonanceList.innerHTML = c.resonance.map((r, i) => this._buildResonanceItemHTML(r, i)).join('');
        this.updateFreebieDisplay();
      });
    }

    // Add resonance button
    $('#btn-add-resonance', content)?.addEventListener('click', () => {
      if (!c.resonance) c.resonance = [];
      c.resonance.push({ description: '', flavor: '', rating: 1 });
      if (resonanceList) {
        resonanceList.innerHTML = c.resonance.map((r, i) => this._buildResonanceItemHTML(r, i)).join('');
      }
      this.updateFreebieDisplay();
    });

    this.updateNatureWillpower();
    this.updateAreteLabel();

    // ── Final step (Step 6 mage / Step 4 mortal): Freebie panel listeners ───
    const finalStep = this._steps().length - 1;
    if (this.step === finalStep) this.attachFreebieListeners(content);
  },

  attachFreebieListeners(content) {
    const c = this;
    const char = this.char;

    // Core stat rows (data-stat attribute)
    $$('.fb-row[data-stat]', content).forEach(row => {
      const stat    = row.dataset.stat;
      const costPer = parseFloat(row.dataset.cost) || 0;
      const max     = parseInt(row.dataset.max) || 10;
      const baseline = parseInt(row.dataset.baseline) || 0;
      const minVal  = baseline > 0 ? 1 : 0;
      const dotsEl  = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = char[stat] || minVal;
        // Freebie overspend guard
        const tentativeVal = cur === val ? Math.max(minVal, val - 1) : Math.min(max, val);
        // Quintessence is 1 freebie per 4 dots above the Avatar baseline (M20 p. 266); everything else is per dot
        const costOf = extra => stat === 'quintessence' ? Math.ceil(Math.max(0, extra) / 4) : Math.max(0, extra) * costPer;
        const oldCost = costOf(cur - baseline);
        const newCost = costOf(tentativeVal - baseline);
        const delta   = newCost - oldCost;
        if (delta > 0 && !c.canSpendFreebie(delta)) {
          toast(`Not enough freebie points (need ${delta}, have ${c.freebiesRemaining()}).`, 'error');
          return;
        }
        if (stat === 'arete') {
          const areteBonus = this._lockedBaselines?.areteBonus || 0;
          const areteMin = Math.max(c.maxSphere(), 1 + areteBonus);
          if (val < areteMin) {
            toast('Arete must be at least ' + areteMin + ' \u2014 your highest Sphere is ' + c.maxSphere(), 'error');
            return;
          }
          char[stat] = cur === val ? Math.max(areteMin, val - 1) : Math.min(max, val);
        } else {
          char[stat] = cur === val ? Math.max(minVal, val - 1) : Math.min(max, val);
        }
        c.refreshFreebieRow(row, char[stat]);
        if (stat === 'arete') c.updateAreteLabel();
        c.updateFreebieBank();
      });
    });

    // Attribute rows (data-fb-id, inside fb-attrs)
    const attrGroups = {
      Physical: ['strength','dexterity','stamina'],
      Social:   ['charisma','manipulation','appearance'],
      Mental:   ['perception','intelligence','wits'],
    };
    const attrPri   = char.attr_priority || ['Physical','Social','Mental'];
    const attrAlloc = { Physical:[7,5,3][attrPri.indexOf('Physical')]??0,
                        Social:  [7,5,3][attrPri.indexOf('Social')]  ??0,
                        Mental:  [7,5,3][attrPri.indexOf('Mental')]  ??0 };

    $$('#fb-attrs .fb-row[data-fb-id]', content).forEach(row => {
      const id      = row.dataset.fbId;
      const max     = parseInt(row.dataset.max) || 5;
      const dotsEl  = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = char[id] || 1;
        char[id]  = cur === val ? Math.max(1, val - 1) : Math.min(max, val);
        // Refresh all rows in this attribute group (baselines read from data-baseline)
        const groupEl = row.closest('.fb-group');
        if (groupEl) {
          const groupLabel = groupEl.querySelector('.fb-group-label').textContent.split(' ')[0];
          const groupIds   = attrGroups[groupLabel] || [];
          groupIds.forEach((aid, idx) => {
            const aRow = groupEl.querySelectorAll('.fb-row[data-fb-id]')[idx];
            if (aRow) c.refreshFreebieRow(aRow, char[aid] || 1);
          });
        }
        // Show/hide specialty row
        const specRow = row.nextElementSibling;
        if (specRow && specRow.classList.contains('fb-specialty-row')) {
          specRow.style.display = char[id] >= 4 ? '' : 'none';
          if (char[id] < 4) {
            delete char.specialties[id];
            const inp = specRow.querySelector('.specialty-input');
            if (inp) inp.value = '';
          }
        }
        c.updateFreebieBank();
      });
    });

    // Ability rows
    const abilityMap = { Talents:'talents', Skills:'skills', Knowledges:'knowledges' };
    const abilPri    = char.ability_priority || ['Talents','Skills','Knowledges'];
    const abilAlloc  = { Talents:   [13,9,5][abilPri.indexOf('Talents')]   ??0,
                          Skills:    [13,9,5][abilPri.indexOf('Skills')]    ??0,
                          Knowledges:[13,9,5][abilPri.indexOf('Knowledges')]??0 };

    $$('#fb-abilities .fb-row[data-fb-id]', content).forEach(row => {
      const id     = row.dataset.fbId;
      const max    = parseInt(row.dataset.max) || 5;
      const dotsEl = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        // Find which category key from the nearest fb-group's data-cat attribute
        const groupEl = row.closest('.fb-group[data-cat]');
        const catKey = groupEl?.dataset?.cat || null;
        if (!catKey) return;
        const cur = char[catKey][id] || 0;
        char[catKey][id] = cur === val ? Math.max(0, val-1) : Math.min(max, val);
        c.refreshFreebieRow(row, char[catKey][id]);
        // Update level description
        const abilDescEl = row.querySelector('.fb-row-desc');
        if (abilDescEl) {
          const abilDef = ALL_ABILITY_DEFS.find(a => a.id === id);
          const newVal  = char[catKey][id];
          abilDescEl.textContent = newVal > 0 && abilDef?.levels ? abilDef.levels[newVal - 1] : (abilDef?.description || '');
        }
        // Show/hide specialty row
        const specThreshold = GENERAL_ABILITY_IDS.has(id) ? 1 : 4;
        const specRow = row.nextElementSibling;
        if (specRow && specRow.classList.contains('fb-specialty-row')) {
          specRow.style.display = char[catKey][id] >= specThreshold ? '' : 'none';
          if (char[catKey][id] < specThreshold) {
            delete char.specialties[id];
            const inp = specRow.querySelector('.specialty-input');
            if (inp) inp.value = '';
          }
        }
        c.updateFreebieBank();
      });
    });

    // Background rows
    $$('#fb-bgs .fb-row[data-fb-id]', content).forEach(row => {
      const id     = row.dataset.fbId;
      const max    = parseInt(row.dataset.max) || 5;
      const dotsEl = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = char.backgrounds[id] || 0;
        char.backgrounds[id] = cur === val ? Math.max(0,val-1) : Math.min(max,val);
        c.refreshFreebieRow(row, char.backgrounds[id]);
        const descEl = row.querySelector('.fb-row-desc');
        if (descEl) {
          const bgDef = M20.BACKGROUNDS.find(b => b.id === id);
          const newBgVal = char.backgrounds[id];
          descEl.textContent = bgDef?.levels && newBgVal > 0 ? bgDef.levels[newBgVal - 1] : (bgDef?.description || '');
        }
        c.updateFreebieBank();
      });
    });

    // Wonder section (step 6) — attach listeners for multi-instance wonder background
    c._attachWonderListeners(content);

    // Sphere rows
    $$('#fb-spheres .fb-row[data-fb-id]', content).forEach(row => {
      const id     = row.dataset.fbId;
      const max    = parseInt(row.dataset.max) || 5;
      const dotsEl = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        const cur = char.spheres[id] || 0;
        const sphereNewVal = cur === val ? Math.max(0,val-1) : Math.min(max,val);
        const prevArete = char.arete || 1;
        char.spheres[id] = sphereNewVal;
        // Auto-raise Arete if the new sphere rating exceeds it — done BEFORE the cost
        // check so the +4/dot Arete cost is included in the overspend guard
        const newMin = c.maxSphere();
        const areteRaised = prevArete < newMin;
        if (areteRaised) char.arete = newMin;
        if (c.calcFreebies().total > c.freebiesPool()) {
          char.spheres[id] = cur;
          char.arete = prevArete;
          toast(`Not enough freebie points (${c.freebiesRemaining()} remaining)${areteRaised ? ' — this Sphere would also require raising Arete' : ''}.`, 'error');
          return;
        }
        if (areteRaised) {
          const areteRow = content.querySelector('.fb-row[data-stat="arete"]');
          if (areteRow) c.refreshFreebieRow(areteRow, char.arete);
          c.updateAreteLabel();
        }
        c.refreshFreebieRow(row, char.spheres[id]);
        // Show/hide specialty row
        const specRow = row.nextElementSibling;
        if (specRow && specRow.classList.contains('fb-specialty-row')) {
          specRow.style.display = char.spheres[id] >= 4 ? '' : 'none';
          if (char.spheres[id] < 4) {
            delete char.specialties[id];
            const inp = specRow.querySelector('.specialty-input');
            if (inp) inp.value = '';
          }
        }
        c.updateFreebieBank();
      });
    });

    // Step 7 — secondary ability adder (dropdown)
    $$('#fb-abilities .fb7-secondary-select', content).forEach(sel => {
      sel.addEventListener('change', () => {
        const id  = sel.value;
        const cat = sel.dataset.category;
        if (!id || !cat) return;
        char[cat][id] = 0;
        this.renderStep();
      });
    });

    // Step 7 — custom ability adder (button click + Enter)
    content.addEventListener('click', e => {
      const btn = e.target.closest('#fb-abilities .fb7-custom-add-btn');
      if (!btn) return;
      const cat   = btn.dataset.category;
      const input = content.querySelector(`#fb-abilities .fb7-custom-input[data-category="${cat}"]`);
      if (!input) return;
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      const id = 'cust_' + Date.now().toString(36);
      if (!char.custom_ability_names) char.custom_ability_names = {};
      char.custom_ability_names[id] = name;
      char[cat][id] = 0;
      this.renderStep();
    });

    content.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const input = e.target.closest('#fb-abilities .fb7-custom-input');
      if (!input) return;
      e.preventDefault();
      const btn = content.querySelector(`#fb-abilities .fb7-custom-add-btn[data-category="${input.dataset.category}"]`);
      if (btn) btn.click();
    });

    // Step 7 — remove secondary/custom ability
    content.addEventListener('click', e => {
      const btn = e.target.closest('#fb-abilities .fb7-remove-sec');
      if (!btn) return;
      const id  = btn.dataset.abilityId;
      const cat = btn.dataset.category;
      if (!id || !cat) return;
      delete char[cat][id];
      delete char.specialties?.[id];
      if (char.custom_ability_names?.[id]) delete char.custom_ability_names[id];
      this.renderStep();
    });

    // ── Mortal: Numina dots ────────────────────────────────────────────
    // Mortal-only; nested into char.numina[pathId]. 7 freebies per dot at
    // creation, with a configurable cap (True Faith = 1 at creation).
    $$('.fb-row[data-numina-id]', content).forEach(row => {
      const id      = row.dataset.numinaId;
      const costPer = parseFloat(row.dataset.cost) || 0;
      const max     = parseInt(row.dataset.max) || 5;
      const cap     = parseInt(row.dataset.cap) || max;
      const dotsEl  = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        if (val > cap) {
          toast(`Capped at ${cap} dot${cap !== 1 ? 's' : ''} at creation. Raise further with XP after finalizing.`, 'error');
          return;
        }
        if (!char.numina || typeof char.numina !== 'object') char.numina = {};
        const cur = char.numina[id] || 0;
        const tentative = cur === val ? Math.max(0, val - 1) : Math.min(max, val);
        const delta = (tentative - cur) * costPer;
        if (delta > 0 && !c.canSpendFreebie(delta)) {
          toast(`Not enough freebie points (need ${delta}, have ${c.freebiesRemaining()}).`, 'error');
          return;
        }
        if (tentative === 0) delete char.numina[id]; else char.numina[id] = tentative;
        // Full re-render preserves scroll and rebinds all freebie handlers cleanly
        // (renderStep clones #step-content so listeners don't stack).
        c.renderStep({ scroll: false });
      });
    });

    // ── Mortal: Virtue dots (Conscience / Self-Control / Courage) ─────
    // Mortal-only; nested into char.virtues[id]. Same fbRow contract,
    // distinct dataset key so we don't collide with the data-fb-id paths.
    $$('.fb-row[data-mortal-virtue-fb]', content).forEach(row => {
      const id      = row.dataset.mortalVirtueFb;
      const costPer = parseFloat(row.dataset.cost) || 0;
      const max     = parseInt(row.dataset.max) || 5;
      const baseline = parseInt(row.dataset.baseline) || 1;
      const dotsEl  = row.querySelector('.dots');
      if (!dotsEl) return;
      dotsEl.addEventListener('click', e => {
        const dot = e.target.closest('.dot');
        if (!dot) return;
        const val = parseInt(dot.dataset.val);
        if (!char.virtues) char.virtues = { conscience: 1, self_control: 1, courage: 1 };
        const cur = char.virtues[id] || 1;
        const tentative = cur === val ? Math.max(1, val - 1) : Math.min(max, val);
        const oldCost = Math.max(0, cur - baseline) * costPer;
        const newCost = Math.max(0, tentative - baseline) * costPer;
        const delta = newCost - oldCost;
        if (delta > 0 && !c.canSpendFreebie(delta)) {
          toast(`Not enough freebie points (need ${delta}, have ${c.freebiesRemaining()}).`, 'error');
          return;
        }
        char.virtues[id] = tentative;
        // Virtues feed derived Humanity & Willpower baselines. Re-render to
        // refresh both the virtue row and the linked core-stat rows.
        c.renderStep({ scroll: false });
      });
    });

    // Merits & Flaws card listeners
    this.attachMFListeners(content);
    this.updateMFDisplay();

    // Initial bank render
    this.updateFreebieBank();
  },

  attachMFListeners(content) {
    const c = this;
    const char = this.char;

    ['fb-merits', 'fb-flaws'].forEach(gridId => {
      const grid = document.getElementById(gridId);
      if (!grid) return;
      const kind  = gridId === 'fb-merits' ? 'merit' : 'flaw';
      const store = kind === 'merit' ? char.merits : char.flaws;
      const list  = kind === 'merit' ? c.effectiveMerits() : c.effectiveFlaws();

      grid.addEventListener('click', e => {
        // "×" Remove instance button — check first to avoid propagation issues
        const removeBtn = e.target.closest('.mf-remove-btn');
        if (removeBtn) {
          e.stopPropagation();
          const id  = removeBtn.dataset.id;
          const idx = parseInt(removeBtn.dataset.idx);
          if (Array.isArray(store[id])) {
            store[id].splice(idx, 1);
            if (store[id].length === 0) delete store[id];
          }
          // Re-index language labels after removal
          if (id === 'language' && char.merit_labels) {
            const remaining = (store[id] || []).map((_, i) => char.merit_labels['language:' + (i >= idx ? i + 1 : i)] || '');
            Object.keys(char.merit_labels).filter(k => k.startsWith('language:')).forEach(k => delete char.merit_labels[k]);
            remaining.forEach((v, i) => { if (v) char.merit_labels['language:' + i] = v; });
          }
          c.updateFreebieBank();
          return;
        }

        // Cost select — let the change handler deal with it; stop propagation so card click doesn't fire
        if (e.target.closest('.mf-cost-select')) {
          e.stopPropagation();
          return;
        }

        // Helper: resolve numeric cost — reads the top-level cost select (no data-idx)
        // if one is present (variable-cost items), otherwise uses the minimum cost.
        const resolveCardCost = (card, item) => {
          const sel = card.querySelector('.mf-cost-select:not([data-idx])');
          if (sel) return parseInt(sel.value);
          return parseCostOptions(item.cost)[0];
        };

        // "+ Take" / "+ Add Another" button (repeatable)
        const addBtn = e.target.closest('.mf-add-btn');
        if (addBtn) {
          e.stopPropagation();
          const id   = addBtn.dataset.id;
          const item = list.find(i => i.id === id);
          if (!item) return;
          const cost = resolveCardCost(addBtn.closest('.mf-card'), item);
          if (kind === 'merit' && !c.canSpendFreebie(cost)) {
            toast('Not enough freebie points to take ' + item.name + '.', 'error'); return;
          }
          if (kind === 'merit') {
            const cap = c.meritCapRule();
            if (cap !== null && c.calcMeritCost() + cost > cap) {
              toast(`Merit cap reached (max ${cap} pts).`, 'error'); return;
            }
          }
          if (kind === 'flaw') {
            const flawCap = c.flawCapRule();
            if (flawCap !== null && c.calcFlawBonus() + cost > flawCap) {
              toast(`Flaw bonus cap reached (max +${flawCap} pts from flaws).`, 'error'); return;
            }
          }
          if (!Array.isArray(store[id])) store[id] = [];
          store[id].push(cost);
          c.updateFreebieBank();
          return;
        }

        // Card row click — toggle the merit/flaw on or off
        const card = e.target.closest('.mf-card');
        if (!card) return;
        const id   = card.dataset.id;
        const item = list.find(i => i.id === id);
        if (!item) return;
        const cost = resolveCardCost(card, item);

        if (item.repeatable) {
          // Only auto-add the first instance on plain card click; subsequent adds use the + button
          const existing = store[id];
          if (!existing || (Array.isArray(existing) && existing.length === 0)) {
            if (kind === 'merit' && !c.canSpendFreebie(cost)) {
              toast('Not enough freebie points to take ' + item.name + '.', 'error'); return;
            }
            if (kind === 'merit') {
              const cap = c.meritCapRule();
              if (cap !== null && c.calcMeritCost() + cost > cap) {
                toast(`Merit cap reached (max ${cap} pts).`, 'error'); return;
              }
            }
            if (kind === 'flaw') {
              const flawCap = c.flawCapRule();
              if (flawCap !== null && c.calcFlawBonus() + cost > flawCap) {
                toast(`Flaw bonus cap reached (max +${flawCap} pts from flaws).`, 'error'); return;
              }
            }
            store[id] = [cost];
            c.updateFreebieBank();
          }
          return;
        }

        // Non-repeatable toggle
        if (store[id] !== undefined) {
          delete store[id];
        } else {
          if (kind === 'merit' && !c.canSpendFreebie(cost)) {
            toast('Not enough freebie points to take ' + item.name + '.', 'error'); return;
          }
          if (kind === 'merit') {
            const cap = c.meritCapRule();
            if (cap !== null && c.calcMeritCost() + cost > cap) {
              toast(`Merit cap reached (max ${cap} pts).`, 'error'); return;
            }
          }
          if (kind === 'flaw') {
            const flawCap = c.flawCapRule();
            if (flawCap !== null && c.calcFlawBonus() + cost > flawCap) {
              toast(`Flaw bonus cap reached (max +${flawCap} pts from flaws).`, 'error'); return;
            }
          }
          store[id] = cost;
        }
        c.updateFreebieBank();
      });

      // Language name inputs
      grid.addEventListener('input', e => {
        const inp = e.target.closest('.mf-lang-input');
        if (!inp) return;
        if (!char.merit_labels) char.merit_labels = {};
        char.merit_labels['language:' + inp.dataset.idx] = inp.value;
      });

      // Cost selects — only update the store when an item is already active.
      // For inactive variable-cost items the select is a pre-selection only;
      // the actual cost is read from the select at the moment the card is clicked.
      grid.addEventListener('change', e => {
        const sel = e.target.closest('.mf-cost-select');
        if (!sel) return;
        const id      = sel.dataset.id;
        const newCost = parseInt(sel.value);

        if (sel.dataset.idx !== undefined) {
          // ── Repeatable instance cost change ──────────────────────
          const idx = parseInt(sel.dataset.idx);
          if (!Array.isArray(store[id])) return;
          const oldCost = store[id][idx];
          store[id][idx] = newCost;
          if (kind === 'merit' && c.calcFreebies().total > c.freebiesPool()) {
            store[id][idx] = oldCost;
            sel.value = oldCost;
            toast('Not enough freebie points for that option.', 'error');
            return;
          }
          if (kind === 'merit') {
            const cap = c.meritCapRule();
            if (cap !== null && c.calcMeritCost() > cap) {
              store[id][idx] = oldCost;
              sel.value = oldCost;
              toast(`Merit cap reached (max ${cap} pts).`, 'error');
              return;
            }
          }
          c.updateFreebieBank();
        } else if (store[id] !== undefined) {
          // ── Active non-repeatable variable cost change ────────────
          const oldCost = store[id];
          store[id] = newCost;
          if (kind === 'merit' && c.calcFreebies().total > c.freebiesPool()) {
            store[id] = oldCost;
            sel.value = oldCost;
            toast('Not enough freebie points for that option.', 'error');
            return;
          }
          if (kind === 'merit') {
            const cap = c.meritCapRule();
            if (cap !== null && c.calcMeritCost() > cap) {
              store[id] = oldCost;
              sel.value = oldCost;
              toast(`Merit cap reached (max ${cap} pts).`, 'error');
              return;
            }
          }
          c.updateFreebieBank();
        }
        // else: item not yet active — select is just a pre-selection, no store update
      });
    });

    // M&F and other view toggle buttons in step 6
    $$('.view-toggle-btn[data-pref]', content).forEach(btn => {
      btn.addEventListener('click', () => {
        const pref = btn.dataset.pref;
        const val  = btn.dataset.val;
        UiPrefs.set(pref, val);
        // Update button active states
        $$('.view-toggle-btn[data-pref="' + pref + '"]', content).forEach(b => {
          b.classList.toggle('vt-active', b.dataset.val === val);
        });
        // Update the mf container classes and re-render cards
        const newClass = val === 'list' ? 'mf-list' : 'mf-grid';
        ['fb-merits', 'fb-flaws'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.className = newClass;
        });
        this.updateMFDisplay();
      });
    });
  },

  // Refresh a single fb-row's dots and cost display in place.
  // Always reads baseline, cost, and max from the row's own data-* attributes
  // (set during renderStep6 with the correct per-trait creation baseline).
  refreshFreebieRow(row, val) {
    const baseline = parseFloat(row.dataset.baseline) || 0;
    const costPer  = parseFloat(row.dataset.cost)     || 1;
    const max      = parseInt(row.dataset.max)         || 5;
    const dotsEl = row.querySelector('.dots');
    if (dotsEl) {
      dotsEl.querySelectorAll('.dot').forEach((dot, i) => {
        const dotVal = i + 1;
        dot.classList.toggle('filled', dotVal <= val);
        dot.classList.toggle('dot-free',    dotVal <= baseline);
        dot.classList.toggle('dot-freebie', dotVal >  baseline);
      });
    }
    const costEl = row.querySelector('.fb-row-cost');
    if (costEl) {
      const extra = Math.max(0, val - baseline);
      // Quintessence is 1 pt per 4 dots
      const spent = (costPer === 1 && row.dataset.stat === 'quintessence')
        ? Math.ceil(extra / 4)
        : extra * costPer;
      costEl.innerHTML = spent > 0
        ? `<span class="fb-cost-badge">${spent} pt${spent>1?'s':''}</span>`
        : `<span class="fb-cost-free">free</span>`;
    }
  },

  // Update the freebie bank pips and number in the DOM without re-rendering the step
  updateFreebieBank() {
    const { total } = this.calcFreebies();
    const remaining = this.freebiesPool() - total;

    // Update sidebar
    const sideEl = $('#freebie-display');
    if (sideEl) {
      sideEl.textContent = remaining;
      sideEl.style.color = remaining < 0 ? 'var(--crimson)' : 'var(--gold-bright)';
    }
    this.updateFreebieTooltip();

    // Update bank pips
    const bar = $('#fb-bar');
    if (bar) {
      bar.querySelectorAll('.fb-pip').forEach((pip, i) => {
        pip.classList.toggle('available', i < remaining);
        pip.classList.toggle('spent',     i >= remaining);
      });
    }

    // Update number
    const remEl = $('#fb-remaining');
    if (remEl) {
      remEl.textContent = remaining;
      remEl.className = remaining < 0 ? 'fb-over' : '';
    }

    // Update section costs
    this.updateSectionCost('fb-cost-attrs', this.calcAttrFreebies());
    this.updateSectionCost('fb-cost-abilities', this.calcAbilityFreebies());
    this.updateSectionCost('fb-cost-bgs', this.calcBgFreebies());
    this.updateSectionCost('fb-cost-spheres', this.calcSphereFreebies());
    if (this.charType === 'sorcerer') {
      const c = this.char, lb = this._lockedBaselines || {};
      this.updateSectionCost('fb-cost-corestats', Math.max(0, (c.willpower || 5) - (lb.willpower || 5)) * SORCERER.FREEBIE_COSTS.willpower.cost);
      this.updateSectionCost('fb-cost-numina', SorcererUI.numinaFreebieCost(c));
    }
    // Mortal-only sections (no-op when not in mortal step V)
    if (this.charType === 'mortal') {
      const c = this.char;
      const lb = this._lockedBaselines || {};
      const vCost = M20.VIRTUES.reduce((s, v) => s + Math.max(0, (c.virtues?.[v.id] || 1) - (lb.virtues?.[v.id] || 1)) * M20.FREEBIE_COSTS_MORTAL.virtue.cost, 0);
      this.updateSectionCost('fb-cost-virtues', vCost);
      const hCost = Math.max(0, (c.humanity || 0) - (lb.humanity || 0)) * M20.FREEBIE_COSTS_MORTAL.humanity.cost;
      const wCost = Math.max(0, (c.willpower || 1) - (lb.willpower || 1)) * M20.FREEBIE_COSTS_MORTAL.willpower.cost;
      this.updateSectionCost('fb-cost-corestats', hCost + wCost);
      const nCost = c.numina && typeof c.numina === 'object'
        ? Object.values(c.numina).reduce((s, r) => s + (r || 0) * M20.FREEBIE_COSTS_MORTAL.numina.cost, 0)
        : 0;
      this.updateSectionCost('fb-cost-numina', nCost);
    }
    this.updateMFDisplay();
    this.updateAreteNotice();
  },

  updateSectionCost(id, cost) {
    const el = $(`#${id}`);
    if (!el) return;
    el.textContent = cost > 0 ? `— ${cost} pts spent` : '';
    el.style.color = cost > 0 ? 'var(--gold-mid)' : '';
  },

  calcAttrFreebies() {
    const c = this.char;
    if (this._lockedBaselines) {
      // Use per-trait locked baselines for accuracy (matches dot coloring)
      return Object.entries(this._lockedBaselines.attrs).reduce((total, [id, baseline]) => {
        return total + Math.max(0, (c[id]||1) - baseline) * 5;
      }, 0);
    }
    // Fallback: group-level calculation (before step 6 is entered)
    const pri = c.attr_priority || ['Physical','Social','Mental'];
    const groups = { Physical:['strength','dexterity','stamina'], Social:['charisma','manipulation','appearance'], Mental:['perception','intelligence','wits'] };
    let total = 0;
    ['Physical','Social','Mental'].forEach(cat => {
      const alloc = [7,5,3][pri.indexOf(cat)] ?? 0;
      const used  = groups[cat].reduce((s,id) => s + Math.max(0,(c[id]||1)-1), 0);
      total += Math.max(0, used - alloc) * 5;
    });
    return total;
  },

  calcAbilityFreebies() {
    const c = this.char;
    const groups = {
      Talents:    { key: 'talents',    data: M20.TALENTS,    sec: M20.SECONDARY_TALENTS },
      Skills:     { key: 'skills',     data: M20.SKILLS,     sec: M20.SECONDARY_SKILLS },
      Knowledges: { key: 'knowledges', data: M20.KNOWLEDGES, sec: M20.SECONDARY_KNOWLEDGES },
    };
    let total = 0;
    if (this._lockedBaselines) {
      // Use per-trait locked baselines (matches dot coloring)
      const lb = this._lockedBaselines.abilities;
      ['Talents','Skills','Knowledges'].forEach(cat => {
        const { key, data, sec } = groups[cat];
        data.forEach(a => {
          total += Math.max(0, (c[key][a.id]||0) - (lb[a.id]??0)) * 2;
        });
        // Secondary abilities: use locked baseline (may be > 0 if covered by allocation)
        sec.filter(a => c[key][a.id] !== undefined).forEach(a => {
          total += Math.max(0, (c[key][a.id]||0) - (lb[a.id]??0)) * 3;
        });
        // Custom abilities: same as secondary
        Object.keys(c.custom_ability_names || {}).filter(id => c[key][id] !== undefined).forEach(id => {
          total += Math.max(0, (c[key][id]||0) - (lb[id]??0)) * 3;
        });
        // Chronicle custom abilities (treated as primary, 2 pts/dot)
        this.effectiveCustomAbilities(key).filter(a => c[key][a.id] !== undefined).forEach(a => {
          total += Math.max(0, (c[key][a.id]||0) - (lb[a.id]??0)) * 2;
        });
      });
    } else {
      // Fallback: group-level calculation (before step 6 baselines are locked)
      const pri = c.ability_priority || ['Talents','Skills','Knowledges'];
      ['Talents','Skills','Knowledges'].forEach(cat => {
        const alloc = [13,9,5][pri.indexOf(cat)] ?? 0;
        const { key, data, sec } = groups[cat];
        const primaryUsed = data.reduce((s,a) => s + (c[key][a.id]||0), 0);
        const addedSec    = sec.filter(a => c[key][a.id] !== undefined);
        const secDots     = addedSec.reduce((s,a) => s + (c[key][a.id]||0), 0);
        const custIds     = Object.keys(c.custom_ability_names || {}).filter(id => c[key][id] !== undefined);
        const custDots    = custIds.reduce((s,id) => s + (c[key][id]||0), 0);
        const nonPrimDots = secDots + custDots;
        // Primary over-allocation: 2 pts/dot
        total += Math.max(0, primaryUsed - alloc) * 2;
        // Secondary/custom: consume remaining allocation first, then 3 pts/dot
        const remainingAlloc = Math.max(0, alloc - primaryUsed);
        const nonPrimOverAlloc = Math.max(0, nonPrimDots - remainingAlloc);
        total += nonPrimOverAlloc * 3;
      });
    }
    return total;
  },

  calcBgFreebies() {
    const c = this.char;
    const allBgs = this.effectiveBackgrounds();
    if (this._lockedBaselines) {
      const lb = this._lockedBaselines.backgrounds;
      return Object.entries(c.backgrounds||{}).reduce((total, [id, val]) => {
        const bg = allBgs.find(b => b.id === id);
        const costPer = bg?.doubleCost ? 2 : 1;
        return total + Math.max(0, val - (lb[id]??0)) * costPer;
      }, 0);
    }
    // Fallback: weighted total vs creation pool
    const bgAff = c.affiliation || 'Traditions';
    const customChronBgs = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name);
    const allFilteredBgs = [...filteredBackgrounds(bgAff), ...customChronBgs.map(bg => ({ id: bg.id, doubleCost: false }))];
    const weightedTotal = allFilteredBgs.reduce((s, bg) => {
      return s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1);
    }, 0);
    return Math.max(0, weightedTotal - M20.CREATION.backgroundDots);
  },

  calcSphereFreebies() {
    const c = this.char;
    if (this._lockedBaselines) {
      const lb = this._lockedBaselines.spheres;
      return Object.entries(c.spheres||{}).reduce((total, [id, val]) => {
        return total + Math.max(0, val - (lb[id]??0)) * 7;
      }, 0);
    }
    const total = Object.values(c.spheres||{}).reduce((s,v)=>s+v,0);
    return Math.max(0, total - M20.CREATION.sphereDots) * 7;
  },

  refreshDots(dotsEl, val) {
    dotsEl.querySelectorAll('.dot').forEach((dot, i) => {
      dot.classList.toggle('filled', i < val);
    });
  },

  refreshAttrPoints(block, changedId) {
    const header = block.querySelector('.attr-block-points');
    if (!header) return;
    const title = block.querySelector('.attr-block-title').textContent.toLowerCase();
    const c = this.char;
    let attrIds;
    if (title.includes('physical')) attrIds = ['strength','dexterity','stamina'];
    else if (title.includes('social')) attrIds = ['charisma','manipulation','appearance'];
    else attrIds = ['perception','intelligence','wits'];

    const pri = c.attr_priority;
    const cat = title.includes('physical') ? 'Physical' : title.includes('social') ? 'Social' : 'Mental';
    const rank = pri.indexOf(cat);
    const total = [7,5,3][rank] || 0;
    // Re-lock baselines now that a trait value has changed, so bonus dot accounting is current
    this._lockBaselines();
    const lb = this._lockedBaselines;
    // Raw used = dots above inherent minimum (1), minus chronicle bonus dots
    const used = attrIds.reduce((s, a) => {
      const raw   = Math.max(0, (c[a] || 1) - 1);
      const bonus = lb?.bonusAttrs?.[a] || 0;
      return s + Math.max(0, raw - bonus);
    }, 0);
    const rem = total - used;
    const over = Math.max(0, -rem);
    header.innerHTML = `<span class="pts">${Math.max(0, rem)}</span> / ${total} pts remaining${over > 0 ? ` <span class="pts-freebie">+${over} via freebies</span>` : ''}`;
  },

  refreshAbilityPoints(block, cat) {
    const header = block.querySelector('.attr-block-points');
    if (!header) return;
    // Re-lock baselines now that a trait value has changed, so bonus dot accounting is current
    this._lockBaselines();
    const c    = this.char;
    const data = cat === 'talents' ? M20.TALENTS : cat === 'skills' ? M20.SKILLS : M20.KNOWLEDGES;
    const sec  = cat === 'talents' ? M20.SECONDARY_TALENTS : cat === 'skills' ? M20.SECONDARY_SKILLS : M20.SECONDARY_KNOWLEDGES;
    const pri  = c.ability_priority;
    const catLabel = cat === 'talents' ? 'Talents' : cat === 'skills' ? 'Skills' : 'Knowledges';
    const rank  = pri.indexOf(catLabel);
    const total = [13,9,5][rank] || 0;
    const lb    = this._lockedBaselines;
    const primaryUsed = data.reduce((s, a) => s + (c[cat][a.id] || 0), 0);
    const secUsed     = sec.filter(a => c[cat][a.id] !== undefined).reduce((s, a) => s + (c[cat][a.id] || 0), 0);
    const custIds     = Object.keys(c.custom_ability_names || {}).filter(id => c[cat][id] !== undefined);
    const custUsed    = custIds.reduce((s, id) => s + (c[cat][id] || 0), 0);
    const chronAbils  = this.effectiveCustomAbilities(cat);
    const chronUsed   = chronAbils.reduce((s, a) => s + (c[cat][a.id] || 0), 0);
    // Subtract chronicle bonus dots so they don't count against the allocation pool
    const allIds = [...data.map(a => a.id), ...sec.filter(a => c[cat][a.id] !== undefined).map(a => a.id), ...custIds, ...chronAbils.map(a => a.id)];
    const bonusUsed = allIds.reduce((s, id) => s + (lb?.bonusAbilities?.[id] || 0), 0);
    const used = Math.max(0, primaryUsed + secUsed + custUsed + chronUsed - bonusUsed);
    const rem = total - used;
    const over = Math.max(0, -rem);
    header.innerHTML = `<span class="pts">${Math.max(0, rem)}</span> / ${total} pts · max 3 per ability${over > 0 ? ` <span class="pts-freebie">+${over} via freebies</span>` : ''}`;
  },

  updateNatureWillpower() {
    const el = $('#nature-wp');
    if (!el) return;
    const name = this.char.nature;
    if (!name) { el.textContent = ''; return; }
    const arch = M20.ARCHETYPES.find(a => a.name === name)
      || (this.char.customArchetypes || []).find(a => a.name === name);
    el.textContent = arch?.willpower ? `Regain Willpower when: ${arch.willpower}` : '';
  },

  // Sum a merit/flaw store value: number (single) or array (repeatable instances)
  mfSum(v) {
    return Array.isArray(v) ? v.reduce((a, b) => a + b, 0) : (typeof v === 'number' ? v : 0);
  },

  calcMeritCost() {
    return Object.values(this.char.merits || {}).reduce((s, v) => s + this.mfSum(v), 0);
  },

  calcFlawBonus() {
    const raw = Object.values(this.char.flaws || {}).reduce((s, v) => s + this.mfSum(v), 0);
    const cap = this.flawCapRule();
    return cap === null ? raw : Math.min(raw, cap);
  },

  // ── Chronicle rules helpers ───────────────────────────────────────────────
  // ── Infernal Pacts (BotF pp. 120-121) ──────────────────────────────────────
  // An optional rule, and one the book pointedly does not endorse for player
  // characters, so it appears only when a chronicle has switched it on. A pact of
  // level N grants N freebie points which may never buy Arete or Spheres.
  _renderPactSection() {
    if (!this._isNephandi() || !FALLEN) return '';
    const rules = objOr(this.char._chronicleRules?.nephandi);
    if (rules.allowPacts !== true) return '';
    const max = rules.maxPactRating === undefined ? FALLEN.PACT_LEVELS.length : rules.maxPactRating;
    const cur = Math.min(FALLEN.pactFreebies(this.char.pact_rating), max);
    const illegal = this.pactSpendIllegal();
    const opts = [{ level: 0, name: 'No pact' }, ...FALLEN.PACT_LEVELS.filter(l => l.level <= max)]
      .map(l => `<option value="${l.level}" ${cur === l.level ? 'selected' : ''}>${l.level ? `Level ${l.level} — ${escHtml(l.name)} (+${l.level})` : 'No pact'}</option>`).join('');
    const lvl = FALLEN.pactLevel(cur);
    return `
    <details class="fb-details fallen-pact-details"${cur ? ' open' : ''}>
      <summary class="fb-details-summary">
        Infernal Pact <span class="fb-details-cost">${cur ? `+${cur}` : ''}</span>
        <span class="fb-details-hint">grants freebie points, at a price &middot; <span class="page-ref">BotF p. 121</span></span>
      </summary>
      <div class="fb-section-note">A pact of level N grants N freebie points in exchange for servitude to a malignant entity. Those points <strong>may not be spent on Arete or Spheres</strong> — that power comes from within, not from a patron.</div>
      <div class="form-group" style="max-width:32rem">
        <label for="fallen-pact">Pact rating</label>
        <select id="fallen-pact" class="form-input">${opts}</select>
      </div>
      ${lvl ? `<p class="fallen-pact-desc"><strong>${escHtml(lvl.name)}:</strong> ${escHtml(lvl.text.split('\n\n')[0])}</p>` : ''}
      ${illegal ? `<p class="fallen-pact-warning">Arete and Spheres account for ${illegal.onMagick} freebie points, but only ${illegal.allowed} may come from outside the pact. Move ${illegal.over} point${illegal.over !== 1 ? 's' : ''} elsewhere.</p>` : ''}
    </details>`;
  },

  freebiesPool() {
    if (this._isVampire()) return VampireCreator.freebies(this).pool;
    if (this._mortalLike()) {
      return this.char._chronicleRules?.freebiePoints ?? this._mortalCreation().freebiePoints;
    }
    const base = this.char._chronicleRules?.freebiePoints ?? M20.CREATION.freebiePoints;
    return base + this.pactFreebies();
  },

  // Infernal Pacts (BotF p. 121): a pact of level N grants N freebie points. The
  // book bars them from buying Arete or Spheres, which pactSpendIllegal() checks —
  // the points themselves are fungible, so the restriction is expressed as a cap
  // on what Arete and Spheres may consume. An optional rule, off unless the
  // chronicle enables it.
  pactFreebies() {
    if (!this._isNephandi() || !FALLEN) return 0;
    if (objOr(this.char._chronicleRules?.nephandi).allowPacts !== true) return 0;
    return FALLEN.pactFreebies(this.char.pact_rating);
  },

  // How many freebies went on Arete and Spheres, and the most they may legally
  // take — i.e. the pool without the pact's contribution.
  pactSpendIllegal() {
    const pact = this.pactFreebies();
    if (!pact) return null;
    const onMagick = this.calcFreebieBreakdown().reduce((s, l) =>
      s + (/^(Arete|Spheres)$/i.test(l.label) ? Math.max(0, l.cost) : 0), 0);
    const allowed = this.freebiesPool() - pact;
    return onMagick > allowed
      ? { onMagick, allowed, over: onMagick - allowed, pact }
      : null;
  },

  flawCapRule() {
    const r = this.char._chronicleRules;
    if (r && 'flawCap' in r) return r.flawCap; // null means uncapped
    // BotF p. 117: Nephandic Merits and Flaws "can exceed the usual limits on such
    // Traits", so the 7-point cap lifts for the Fallen unless the chronicle says
    // otherwise via rules.nephandi.enforceTraitLimits.
    if (this._isNephandi() && objOr(r?.nephandi).enforceTraitLimits !== 'block') return null;
    return 7;
  },

  meritCapRule() {
    return this.char._chronicleRules?.meritCap ?? null;
  },

  _bonusDotDiscount() {
    const rules = this.char._chronicleRules;
    if (!rules?.bonusDots?.length) return 0;
    const COSTS = { attribute: 5, talent: 2, skill: 2, knowledge: 2, any_ability: 2, sphere: 7, focus_sphere: 7, background: 1, arete: 4 };
    return rules.bonusDots.reduce((sum, bd) => sum + (bd.amount || 0) * (COSTS[bd.type] || 1), 0);
  },

  // Returns bonus dots from chronicle rules for a specific trait id/type/name.
  // Used to compute per-trait baseline offsets so the freebie display shows
  // bonus dots as gold (free) rather than purple (freebie cost).
  _bonusDotsForTrait(traitType, traitName) {
    const rules = this.char._chronicleRules;
    if (!rules?.bonusDots?.length) return 0;
    let total = 0;
    for (const bd of rules.bonusDots) {
      const amt = bd.amount || 0;
      if (bd.type === traitType) {
        // Specific name match or wildcard (any in category)
        if (!bd.name || bd.name === traitName) total += amt;
      } else if (bd.type === 'any_ability' && ['talent','skill','knowledge'].includes(traitType)) {
        total += amt;
      } else if (bd.type === 'focus_sphere' && traitType === 'sphere') {
        // Only applies to the character's affinity sphere
        const sphereObj = M20.SPHERES.find(s => s.name === traitName || s.id === traitName);
        if (sphereObj && isAffinitySphere(this.char, sphereObj.id)) total += amt;
      }
    }
    return total;
  },

  // ── Wonder helpers ────────────────────────────────────────────────────────────

  // Keep c.backgrounds.wonder in sync with the total background_cost of all wonders.
  // Falls back to catalogue lookup if stored cost is missing (migration from old format).
  // Call this any time c.wonders changes.
  _syncWonderBackground() {
    const wData = getMergedWonders();
    const total = (this.char.wonders || []).reduce((s, w) => {
      let cost = wonderStatNum(w.background_cost);
      if (isNaN(cost) && w.name && wData.length) {
        const entry = wData.find(wd => wd.name === w.name);
        cost = entry ? (wonderStatNum(entry.background_cost) || 0) : 0;
      }
      return s + (isNaN(cost) ? 0 : cost);
    }, 0);
    if (!this.char.backgrounds) this.char.backgrounds = {};
    this.char.backgrounds.wonder = total;
  },

  // ── Wonder picker helpers ─────────────────────────────────────────────────────

  // Abbreviate long book names for compact display in result rows
  _wonderBookShort(book) {
    return (book || '')
      .replace('Mage: The Ascension 20th Anniversary Edition', 'M20')
      .replace('Mage: The Ascension (1st Edition)', 'M:tA 1e')
      .replace('Mage: The Ascension (2nd Edition)', 'M:tA 2e')
      .replace(/Mage: [Tt]he Sorcerer.s Crusade/, 'Sorcerer\'s Crusade')
      .replace('Tradition Book: ', 'TB: ')
      .replace('Convention Book: ', 'CB: ')
      .replace('Technocracy: ', 'Tech: ')
      .replace("Technomancer's Toybox", 'Toybox')
      .replace("Technomancer\u2019s Toybox", 'Toybox')
      .replace('Guide to the Technocracy', 'Guide: Tech')
      .replace('Guide to the Traditions', 'Guide: Trad')
      .replace('Digital Web 2.0', 'Digital Web 2')
      .replace('Forged by Dragon\u2019s Fire', 'Dragon\'s Fire')
      .replace("Swashbuckler\u2019s Handbook", 'Swashbuckler')
      .replace("Artisan\u2019s Handbook", 'Artisan\'s HB');
  },

  // Build <optgroup> HTML for the source-book filter select
  _wonderBookOptsHTML(avail) {
    const bookCounts = {};
    avail.forEach(w => { if (w.source_book) bookCounts[w.source_book] = (bookCounts[w.source_book] || 0) + 1; });
    const books = Object.keys(bookCounts).sort();

    const groups = { 'M20 Core': [], 'Tradition Books': [], 'Convention Books': [], 'Technocracy': [], 'Supplements': [] };
    books.forEach(b => {
      if (b.includes('Tradition Book')) groups['Tradition Books'].push(b);
      else if (b.includes('Convention Book')) groups['Convention Books'].push(b);
      else if (/^Technocracy[: ]/.test(b)) groups['Technocracy'].push(b);
      else if (/Mage: (The Ascension|[Tt]he Sorcerer)|^Ascension$/.test(b)) groups['M20 Core'].push(b);
      else groups['Supplements'].push(b);
    });

    return Object.entries(groups)
      .filter(([, list]) => list.length)
      .map(([grp, list]) => {
        const opts = list.map(b => `<option value="${escHtml(b)}">${escHtml(this._wonderBookShort(b))} (${bookCounts[b]})</option>`).join('');
        return `<optgroup label="${grp}">${opts}</optgroup>`;
      }).join('');
  },

  // Render (or re-render) the results list inside the wonder picker panel.
  // purchasedNames: array of already-purchased wonder names (for ✓ indicator)
  _renderWonderResults(listEl, avail, purchasedNames, searchText, bookFilter) {
    const srch = (searchText || '').toLowerCase().trim();
    const purchased = purchasedNames || [];
    const filtered = avail.filter(wd => {
      if (bookFilter && wd.source_book !== bookFilter) return false;
      if (srch) {
        const inName = (wd.name || '').toLowerCase().includes(srch);
        const inDesc = (wd.description || '').toLowerCase().includes(srch);
        const inSrc  = (wd.source_book || '').toLowerCase().includes(srch);
        if (!inName && !inDesc && !inSrc) return false;
      }
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div class="wonder-no-results">No wonders match your search.</div>';
      return 0;
    }

    listEl.innerHTML = filtered.map(wd => {
      const count  = purchased.filter(n => n === wd.name).length;
      const src    = this._wonderBookShort(wd.source_book || '');
      const cost   = wonderStatText(wd.background_cost) || '?';
      const extras = [
        wonderStatText(wd.arete)        ? `Arete ${wonderStatText(wd.arete)}` : '',
        wonderStatText(wd.quintessence) ? `Q${wonderStatText(wd.quintessence)}` : '',
      ].filter(Boolean).join(' · ');
      const checkMark = count > 0 ? (count > 1 ? ` ✓×${count}` : ' ✓') : '';
      const custBadge = wd._custom ? `<span class="mf-custom-badge wonder-result-custom-badge">CUSTOM</span>` : '';
      return `<div class="wonder-result-item${count > 0 ? ' wonder-result-purchased' : ''}${wd._custom ? ' wonder-result-custom' : ''}" data-wonder-name="${escHtml(wd.name)}">
        <div class="wonder-result-main">
          <span class="wonder-result-name">${escHtml(wd.name)}${custBadge}</span>
          <span class="wonder-result-src">${escHtml(src)}${extras ? ' · ' + extras : ''}</span>
        </div>
        <span class="wonder-result-cost">${cost} pts${checkMark}</span>
      </div>`;
    }).join('');

    return filtered.length;
  },

  // Build the full wonder section HTML for Step 3 or Step 6
  _wonderSectionHTML() {
    const wonders  = this.char.wonders || [];
    const wData    = getMergedWonders();
    const loadNote = _wondersData === null
      ? '<p class="wonder-loading">Loading wonders catalogue…</p>'
      : '';

    // Total background_cost of all purchased wonders
    const totalCost = wonders.reduce((s, w) => {
      let c = wonderStatNum(w.background_cost);
      if (isNaN(c) && w.name && wData.length) {
        const entry = wData.find(wd => wd.name === w.name);
        c = entry ? (wonderStatNum(entry.background_cost) || 0) : 0;
      }
      return s + (isNaN(c) ? 0 : c);
    }, 0);

    // Purchased wonders list
    const purchasedHTML = wonders.length
      ? wonders.map((w, i) => {
          const entry = w.name ? wData.find(wd => wd.name === w.name) : null;
          const cost  = wonderStatText(w.background_cost ?? (entry ? entry.background_cost : null)) || '?';
          const src   = entry ? this._wonderBookShort(entry.source_book || '') : '';
          const page  = entry ? (entry.source_page || '?') : '?';
          const nameLabel = w.name ? escHtml(w.name) : '<em style="color:var(--text-faint)">No wonder selected</em>';
          const metaLabel = entry
            ? `${cost} pts · ${escHtml(src)} p.${page}`
            : cost !== '?' ? `${cost} pts` : '';
          return `<div class="wonder-purchased-row" data-wonder-idx="${i}">
            <div class="wonder-purchased-info">
              <span class="wonder-purchased-name">${nameLabel}</span>
              ${metaLabel ? `<span class="wonder-purchased-meta">${metaLabel}</span>` : ''}
            </div>
            <button class="btn-ghost wonder-remove-btn" data-idx="${i}" title="Remove wonder">✕</button>
          </div>`;
        }).join('')
      : '<p class="wonder-empty">No wonders selected.</p>';

    // Catalogue picker (shared single panel, always present but hidden by default)
    const allAvail = wData.filter(wd => wd.background_cost != null && wd.background_cost !== '');
    const bookOpts = this._wonderBookOptsHTML(allAvail);
    const totalLabel = totalCost > 0 ? `<span class="wonder-total-cost">${totalCost} pts spent</span>` : '';

    return `<div class="wonder-section" id="wonder-section">
      <div class="wonder-section-header">
        <div>
          <span class="wonder-section-title">Wonders <span class="page-ref">p. 320</span></span>
          <div class="wonder-section-note">Each Wonder has a listed background cost in pts. Buy any wonder from your background allocation or freebie points. Can be taken multiple times.</div>
        </div>
        <div class="wonder-section-actions">
          ${totalLabel}
          <button class="btn-secondary btn-sm btn-browse-wonders">Browse Catalogue…</button>
        </div>
      </div>
      ${loadNote}
      <div class="wonder-purchased-list">
        ${purchasedHTML}
      </div>
      <div class="wonder-picker-panel" id="wonder-picker-panel" style="display:none">
        <div class="wonder-picker-controls">
          <input type="text" class="wonder-search-input form-input" placeholder="Search name, description, or book…" autocomplete="off" spellcheck="false">
          <select class="wonder-book-filter form-input">
            <option value="">All Books (${allAvail.length})</option>
            ${bookOpts}
          </select>
        </div>
        <div class="wonder-results-scroll">
          <div class="wonder-results-list" id="wonder-results-list"></div>
        </div>
        <div class="wonder-picker-footer">
          <span class="wonder-results-count">${allAvail.length} results</span>
          <button class="wonder-close-picker btn-ghost btn-sm">Close</button>
        </div>
      </div>
    </div>`;
  },

  // Re-render the wonder section DOM in-place (Step 3 or Step 6)
  _refreshWonderSection(content) {
    const sect = $('#wonder-section', content);
    if (sect) sect.outerHTML = this._wonderSectionHTML();
    this._attachWonderListeners(content);
  },

  // Shared wonder section listeners — uses a SINGLE delegated handler on #wonder-section
  // so re-renders don't accumulate duplicate listeners.
  _attachWonderListeners(content) {
    const sect = $('#wonder-section', content);
    if (!sect) return;

    // Helper: populate and show the picker panel on a given section element
    const openPickerOn = (s, savedSearch, savedBook) => {
      const panel = $('#wonder-picker-panel', s);
      if (!panel) return;
      panel.style.display = 'flex';
      const listEl    = s.querySelector('#wonder-results-list');
      const searchInp = panel.querySelector('.wonder-search-input');
      const bookSel   = panel.querySelector('.wonder-book-filter');
      const countEl   = panel.querySelector('.wonder-results-count');
      if (savedSearch && searchInp) searchInp.value = savedSearch;
      if (savedBook   && bookSel)   bookSel.value   = savedBook;
      if (!listEl) return;
      const wData  = getMergedWonders();
      const avail  = wData.filter(wd => wd.background_cost != null && wd.background_cost !== '');
      const purchased = (this.char.wonders || []).map(w => w.name).filter(Boolean);
      const n = this._renderWonderResults(listEl, avail, purchased, savedSearch || '', savedBook || '');
      if (countEl) countEl.textContent = `${n} result${n !== 1 ? 's' : ''}`;
      const inp = panel.querySelector('.wonder-search-input');
      if (inp) setTimeout(() => inp.focus(), 0);
    };

    // Helper: re-filter picker if it's open (called after search/book change)
    const updatePickerIfOpen = () => {
      const curSect = $('#wonder-section', content);
      if (!curSect) return;
      const panel = $('#wonder-picker-panel', curSect);
      if (!panel || panel.style.display === 'none') return;
      const listEl    = curSect.querySelector('#wonder-results-list');
      const searchInp = panel.querySelector('.wonder-search-input');
      const bookSel   = panel.querySelector('.wonder-book-filter');
      const countEl   = panel.querySelector('.wonder-results-count');
      if (!listEl) return;
      const wData  = getMergedWonders();
      const avail  = wData.filter(wd => wd.background_cost != null && wd.background_cost !== '');
      const purchased = (this.char.wonders || []).map(w => w.name).filter(Boolean);
      const n = this._renderWonderResults(listEl, avail, purchased, searchInp?.value || '', bookSel?.value || '');
      if (countEl) countEl.textContent = `${n} result${n !== 1 ? 's' : ''}`;
    };

    sect.addEventListener('click', e => {
      // ── Browse catalogue button ──
      if (e.target.closest('.btn-browse-wonders')) {
        ensureWondersLoaded().then(() => {
          // If data just arrived, the section may still show loading note — refresh first
          const needRefresh = !!$('#wonder-section .wonder-loading', content);
          if (needRefresh) {
            this._refreshWonderSection(content);
            const newSect = $('#wonder-section', content);
            if (newSect) openPickerOn(newSect, '', '');
          } else {
            openPickerOn(sect, '', '');
          }
        });
        return;
      }

      // ── Close picker ──
      if (e.target.closest('.wonder-close-picker')) {
        const panel = $('#wonder-picker-panel', sect);
        if (panel) panel.style.display = 'none';
        return;
      }

      // ── Remove wonder ──
      const removeBtn = e.target.closest('.wonder-remove-btn[data-idx]');
      if (removeBtn) {
        const idx = parseInt(removeBtn.dataset.idx);
        this.char.wonders = (this.char.wonders || []).filter((_, i) => i !== idx);
        this._syncWonderBackground();
        if (this.step < 6) this._lockBaselines();
        this._refreshStep3BgCounter(content);
        this._refreshWonderSection(content);
        this.updateFreebieDisplay();
        return;
      }

      // ── Select a wonder from catalogue (adds to purchased list) ──
      const resultItem = e.target.closest('.wonder-result-item[data-wonder-name]');
      if (resultItem) {
        const name = resultItem.dataset.wonderName;
        // Save current search/filter state so we can restore it after re-render
        const panel = $('#wonder-picker-panel', sect);
        const savedSearch = panel?.querySelector('.wonder-search-input')?.value || '';
        const savedBook   = panel?.querySelector('.wonder-book-filter')?.value   || '';

        // Look up cost from catalogue (built-in + custom + chronicle custom)
        const wData = getMergedWonders();
        const entry = wData.find(wd => wd.name === name);
        const cost  = entry ? (wonderStatNum(entry.background_cost) || 0) : 0;

        this.char.wonders = [...(this.char.wonders || []), { name, background_cost: cost }];
        this._syncWonderBackground();
        if (this.step < 6) this._lockBaselines();
        this._refreshStep3BgCounter(content);
        this._refreshWonderSection(content);
        this.updateFreebieDisplay();

        // Re-open picker with saved state after re-render
        const newSect = $('#wonder-section', content);
        if (newSect) openPickerOn(newSect, savedSearch, savedBook);
        return;
      }
    });

    // ── Live search / book filter ──
    sect.addEventListener('input', e => {
      if (!e.target.classList.contains('wonder-search-input')) return;
      updatePickerIfOpen();
    });

    sect.addEventListener('change', e => {
      if (!e.target.classList.contains('wonder-book-filter')) return;
      updatePickerIfOpen();
    });
  },

  // Update the "X / 7 pts remaining" counter in Step 3 after wonder changes
  _refreshStep3BgCounter(content) {
    const remEl  = $('#bg-remaining', content);
    const noteEl = $('#bg-freebie-note', content);
    if (!remEl) return;
    const c      = this.char;
    const aff3   = c.affiliation || 'Traditions';
    const chronBgs3 = (c._chronicleRules?.customBackgrounds || []).filter(bg => bg.name)
      .map(bg => ({ id: bg.id, doubleCost: false }));
    const allBgs3   = [...filteredBackgrounds(aff3), ...chronBgs3];
    const lb3live   = this._lockedBaselines;
    const rawBgTotal   = allBgs3.reduce((s, bg) => s + (c.backgrounds[bg.id] || 0) * (bg.doubleCost ? 2 : 1), 0);
    const bonusBgTotal = allBgs3.reduce((s, bg) => s + (lb3live?.bonusBgs?.[bg.id] || 0), 0);
    const bgUsed = Math.max(0, rawBgTotal - bonusBgTotal);
    const rem    = M20.CREATION.backgroundDots - bgUsed;
    const over   = Math.max(0, -rem);
    remEl.textContent = Math.max(0, rem);
    remEl.style.color = 'var(--gold-bright)';
    if (noteEl) {
      noteEl.textContent = `+${over} via freebies`;
      noteEl.style.display = over > 0 ? 'block' : 'none';
    }
  },

  effectiveBackgrounds() {
    // A chronicle in a world: the world's encyclopedia has its custom Backgrounds
    const wr = this.char._worldRules;
    const customs = wr ? [] : (this.char._chronicleRules?.customBackgrounds || [])
      .filter(bg => bg.name)
      .map(bg => ({ id: bg.id, name: bg.name, description: bg.description || '', max: bg.max || 5, doubleCost: false }));
    return [...WorldRules.apply(M20.BACKGROUNDS, 'background', wr, this.char.backgrounds), ...customs];
  },

  effectiveMerits() {
    const isMortal = this.charType === 'mortal' || this.char.character_type === 'mortal';
    const isSorc   = this.charType === 'sorcerer' || this.char.character_type === 'sorcerer';
    const restrict = isSorc && !!(this.char._chronicleRules?.sorcerer?.restrictMerits);
    // The Fallen add four Supernatural Merits and the sixteen Infernal Investments
    // (BotF pp. 117-127). Widderslainte aside, these are theirs alone, so they are
    // offered only on the Fallen path.
    const fallenMerits = this._isNephandi() && FALLEN ? FALLEN.meritRows() : [];
    const builtins = restrict ? SorcererUI.merits() : [...M20.MERITS.filter(m => (isMortal || isSorc) ? true : !m.mortalOnly), ...(isSorc ? SorcererUI.merits() : []), ...fallenMerits];
    const wr = this.char._worldRules;
    const chronicleCustoms = wr ? [] : (this.char._chronicleRules?.customMerits || [])
      .filter(m => m.name)
      .map(m => ({ id: m.id, name: m.name, cost: m.cost || 1, category: m.category || 'Social', description: m.description || '', custom: true }));
    const userCustoms = _getUserCustomMF()
      .filter(m => m.kind === 'merit')
      .map(m => ({ id: 'ucmf_' + m.id, name: m.name, cost: m.cost, category: m.category || 'Social', description: m.description || '', repeatable: !!m.repeatable, custom: true, customDbId: m.id }));
    return [...WorldRules.apply(builtins, 'merit', wr, this.char.merits), ...chronicleCustoms, ...userCustoms];
  },

  effectiveFlaws() {
    const isMortal = this.charType === 'mortal' || this.char.character_type === 'mortal';
    const isSorc   = this.charType === 'sorcerer' || this.char.character_type === 'sorcerer';
    const restrict = isSorc && !!(this.char._chronicleRules?.sorcerer?.restrictMerits);
    // Widderslainte / Taint of Corruption may be taken before the Fall (BotF
    // p. 120); the other three Nephandic Flaws may not.
    const fallenFlaws = !FALLEN ? []
      : this._isNephandi() ? FALLEN.flawRows()
      : FALLEN.flawRows().filter(f => f.id === 'neph_widderslainte');
    const builtins = restrict ? SorcererUI.flaws() : [...M20.FLAWS.filter(f => (isMortal || isSorc) ? true : !f.mortalOnly), ...(isSorc ? SorcererUI.flaws() : []), ...(isMortal || isSorc ? [] : fallenFlaws)];
    const wr = this.char._worldRules;
    const chronicleCustoms = wr ? [] : (this.char._chronicleRules?.customFlaws || [])
      .filter(f => f.name)
      .map(f => ({ id: f.id, name: f.name, cost: f.cost || 1, category: f.category || 'Social', description: f.description || '', custom: true }));
    const userCustoms = _getUserCustomMF()
      .filter(f => f.kind === 'flaw')
      .map(f => ({ id: 'ucmf_' + f.id, name: f.name, cost: f.cost, category: f.category || 'Social', description: f.description || '', repeatable: !!f.repeatable, custom: true, customDbId: f.id }));
    return [...WorldRules.apply(builtins, 'flaw', wr, this.char.flaws), ...chronicleCustoms, ...userCustoms];
  },

  effectiveCustomAbilities(category) {
    // Returns chronicle-provided custom abilities for the given category (talents/skills/knowledges)
    return (this.char._chronicleRules?.customAbilities || [])
      .filter(a => a.category === category && a.name)
      .map(a => ({ id: a.id, name: a.name }));
  },

  // Build a short human-readable list of chronicle bonus dot rules relevant to a section.
  // sectionType: 'attribute'|'talent'|'skill'|'knowledge'|'any_ability'|'sphere'|'background'|'arete'
  // Returns an array of strings like "+2 to Strength (free)" or "+1 to any Talent (free)"
  _chronicleBonusLines(sectionTypes) {
    const rules = this.char._chronicleRules;
    if (!rules?.bonusDots?.length) return [];
    const types = Array.isArray(sectionTypes) ? sectionTypes : [sectionTypes];
    const lines = [];
    for (const bd of rules.bonusDots) {
      if (!bd.amount) continue;
      let match = false;
      if (bd.type === 'any_ability' && types.some(t => ['talent','skill','knowledge'].includes(t))) match = true;
      else if (types.includes(bd.type)) match = true;
      if (!match) continue;
      let label = '';
      if (bd.type === 'any_ability')   label = `+${bd.amount} to any Ability`;
      else if (bd.type === 'focus_sphere') label = `+${bd.amount} to Focus Sphere`;
      else if (bd.name) label = `+${bd.amount} to ${bd.name}`;
      else {
        const typeLabel = { attribute:'Attribute', talent:'Talent', skill:'Skill', knowledge:'Knowledge', sphere:'Sphere', background:'Background', arete:'Arete' }[bd.type] || bd.type;
        label = `+${bd.amount} to any ${typeLabel}`;
      }
      lines.push(label);
    }
    return lines;
  },

  updateMFDisplay() {
    // Refresh merit card states
    const meritsEl = document.getElementById('fb-merits');
    if (meritsEl) this.renderMFCards(meritsEl, this.effectiveMerits(), this.char.merits, 'merit');
    const flawsEl  = document.getElementById('fb-flaws');
    if (flawsEl)  this.renderMFCards(flawsEl,  this.effectiveFlaws(),  this.char.flaws,  'flaw');
    // Update cost/bonus badges
    const mc = document.getElementById('mf-cost-merits');
    if (mc) {
      const cost = this.calcMeritCost();
      mc.textContent = cost > 0 ? `— ${cost} pts spent` : '';
      mc.style.color = cost > 0 ? 'var(--gold-mid)' : '';
    }
    const fc = document.getElementById('mf-cost-flaws');
    if (fc) {
      const bonus = this.calcFlawBonus();
      fc.textContent = bonus > 0 ? `— +${bonus} pts granted` : '';
      fc.style.color = bonus > 0 ? 'var(--purple-mid)' : '';
    }
  },

  // ── Merit / Flaw filtering (Step VII) ──────────────────────────────────────
  // Two lists of a couple of hundred rows each, four collapsed categories deep.
  // Finding "Ambidextrous" meant opening Physical and reading. The toolbar is
  // built once per container and left alone afterwards: re-rendering it on every
  // keystroke would take the focus out of the box being typed into.
  _mfFilters: null,
  _mfFilter(kind) {
    if (!this._mfFilters) this._mfFilters = {};
    if (!this._mfFilters[kind]) this._mfFilters[kind] = { q: '', source: 'all', taken: false };
    return this._mfFilters[kind];
  },

  _mfSources(list) {
    const out = [['all', 'All books']];
    if (list.some(i => !mfIsFallen(i) && !i.custom)) out.push(['core', 'Core']);
    if (list.some(i => mfIsFallen(i) && !mfIsInvestment(i))) out.push(['fallen', 'Book of the Fallen']);
    if (list.some(i => mfIsInvestment(i))) out.push(['investment', 'Infernal Investments']);
    if (list.some(i => i.custom)) out.push(['custom', 'Custom']);
    return out;
  },

  _mfMatches(item, f) {
    if (f.source === 'core' && (mfIsFallen(item) || item.custom)) return false;
    if (f.source === 'fallen' && !(mfIsFallen(item) && !mfIsInvestment(item))) return false;
    if (f.source === 'investment' && !mfIsInvestment(item)) return false;
    if (f.source === 'custom' && !item.custom) return false;
    if (!f.q) return true;
    const q = f.q.toLowerCase();
    return item.name.toLowerCase().includes(q)
        || (item.description || '').toLowerCase().includes(q)
        || (item.category || '').toLowerCase().includes(q);
  },

  _ensureMFToolbar(container, kind, list) {
    if (container.querySelector('.mf-toolbar')) return container.querySelector('.mf-list');
    const f = this._mfFilter(kind);
    const sources = this._mfSources(list);
    const bar = document.createElement('div');
    bar.className = 'mf-toolbar';
    bar.innerHTML = `
      <input type="search" class="form-input mf-search" placeholder="Search ${kind === 'merit' ? 'merits' : 'flaws'}…"
             aria-label="Search ${kind === 'merit' ? 'merits' : 'flaws'}" value="${escHtml(f.q)}" />
      ${sources.length > 2 ? `<select class="mf-source" aria-label="Filter by book">
        ${sources.map(([v, label]) => `<option value="${v}"${v === f.source ? ' selected' : ''}>${escHtml(label)}</option>`).join('')}
      </select>` : ''}
      <label class="mf-taken-toggle"><input type="checkbox" class="mf-taken" ${f.taken ? 'checked' : ''}> Taken only</label>
      <span class="mf-result-count"></span>`;
    const listEl = document.createElement('div');
    listEl.className = 'mf-list';
    container.innerHTML = '';
    container.appendChild(bar);
    container.appendChild(listEl);

    const rerender = () => { container.dataset.lastKey = ''; Creator.renderStep6MF(kind); };
    bar.querySelector('.mf-search').addEventListener('input', e => { f.q = e.target.value; rerender(); });
    bar.querySelector('.mf-source')?.addEventListener('change', e => { f.source = e.target.value; rerender(); });
    bar.querySelector('.mf-taken').addEventListener('change', e => { f.taken = e.target.checked; rerender(); });
    return listEl;
  },

  // Re-render one of the two lists without touching the other.
  renderStep6MF(kind) {
    const el = document.getElementById(kind === 'merit' ? 'fb-merits' : 'fb-flaws');
    if (!el) return;
    if (kind === 'merit') this.renderMFCards(el, this.effectiveMerits(), this.char.merits, 'merit');
    else this.renderMFCards(el, this.effectiveFlaws(), this.char.flaws, 'flaw');
  },

  renderMFCards(container, list, selected, kind) {
    const f = this._mfFilter(kind);
    // The filters are part of the identity of what is on screen, so a change to
    // them has to invalidate the cached render the same way a change to the
    // selection does.
    const key = JSON.stringify([selected, f]);
    if (container.dataset.lastKey === key) return;
    container.dataset.lastKey = key;

    const body = this._ensureMFToolbar(container, kind, list);

    // Preserve which category <details> were open so they survive the re-render
    const openCats = new Set();
    body.querySelectorAll('details.mf-cat-details[data-cat]').forEach(d => {
      if (d.open) openCats.add(d.dataset.cat);
    });

    const isTaken = item => {
      const raw = selected[item.id];
      return item.repeatable ? (Array.isArray(raw) ? raw.length > 0 : raw !== undefined) : raw !== undefined;
    };
    const visible = list.filter(item => this._mfMatches(item, f) && (!f.taken || isTaken(item)));
    const filtering = !!f.q || f.source !== 'all' || f.taken;
    const countEl = container.querySelector('.mf-result-count');
    if (countEl) countEl.textContent = filtering ? `${visible.length} of ${list.length}` : `${list.length} available`;

    const CATEGORIES = ['Physical', 'Mental', 'Social', 'Supernatural'];

    body.innerHTML = CATEGORIES.map(cat => {
      const items = visible.filter(item => item.category === cat);
      if (!items.length) return '';

      // Count how many in this category are currently taken
      const takenCount = items.filter(item => {
        if (item.repeatable) {
          const raw = selected[item.id];
          return Array.isArray(raw) ? raw.length > 0 : raw !== undefined;
        }
        return selected[item.id] !== undefined;
      }).length;
      const countBadge = takenCount > 0
        ? '<span class="mf-cat-count">' + takenCount + ' taken</span>'
        : '';

      const itemsHtml = items.map(item => {
        const costOpts  = parseCostOptions(item.cost);
        const isVar     = costOpts.length > 1;
        const isRepeat  = !!item.repeatable;

        // Resolve active state
        let instances = [], isActive = false;
        if (isRepeat) {
          const raw = selected[item.id];
          instances = Array.isArray(raw) ? raw : (raw !== undefined ? [raw] : []);
          isActive  = instances.length > 0;
        } else {
          isActive = selected[item.id] !== undefined;
        }

        // ── Cost display ──────────────────────────────────────────
        let costDisplay;
        if (isRepeat) {
          if (isActive) {
            const tot = instances.reduce((s, v) => s + v, 0);
            costDisplay = tot + ' pt' + (tot !== 1 ? 's' : '');
          } else if (isVar) {
            costDisplay = '<select class="mf-cost-select" data-id="' + item.id + '">'
              + costOpts.map(v => '<option value="' + v + '">' + v + ' pt' + (v !== 1 ? 's' : '') + '</option>').join('')
              + '</select>';
          } else {
            costDisplay = costOpts[0] + ' pt' + (costOpts[0] !== 1 ? 's' : '') + ' ea';
          }
        } else if (isVar) {
          // Always show a select — when active it also updates the stored cost on change
          const selVal = isActive ? selected[item.id] : costOpts[0];
          costDisplay = '<select class="mf-cost-select" data-id="' + item.id + '">'
            + costOpts.map(v => '<option value="' + v + '"' + (v === selVal ? ' selected' : '') + '>' + v + ' pt' + (v !== 1 ? 's' : '') + '</option>').join('')
            + '</select>';
        } else {
          const cv = isActive ? selected[item.id] : costOpts[0];
          costDisplay = cv + ' pt' + (cv !== 1 ? 's' : '');
        }

        // ── Page reference (inline, muted) ────────────────────────
        const pageText = mfPageText(item);
        const pageRef = pageText
          ? '<span class="mf-card-page-inline">' + escHtml(pageText) + '</span>'
          : '';

        // Which book it came from, and whether it is an Investment.
        const customBadge = mfBadgesHTML(item);

        // ── Info-tip ? badge ─────────────────────────────────────
        // Hovering shows the summary; clicking opens the full entry (no title
        // attribute: the browser's own tooltip was a second popup over it)
        const safeDesc = (item.description || '').replace(/"/g, '&quot;');
        const infoTip  = '<span class="info-tip mf-info-tip mf-info-clickable" role="button" tabindex="0"'
          + ' aria-label="' + escHtml(item.name) + ': read the full entry" data-tip="' + safeDesc + '">?</span>';

        // ── Instance rows (repeatable) ────────────────────────────
        let instancesHtml = '';
        if (isRepeat && isActive) {
          const isLanguage = item.id === 'language';
          const labels = isLanguage ? (this.char.merit_labels || {}) : {};
          instancesHtml = '<div class="mf-instances">'
            + instances.map((instCost, idx) => {
              const costEl = isVar
                ? '<select class="mf-cost-select" data-id="' + item.id + '" data-idx="' + idx + '">'
                  + costOpts.map(v => '<option value="' + v + '"' + (v === instCost ? ' selected' : '') + '>' + v + ' pt</option>').join('')
                  + '</select>'
                : '<span class="mf-instance-cost">' + instCost + ' pt' + (instCost !== 1 ? 's' : '') + '</span>';
              const langInput = isLanguage
                ? '<input class="mf-lang-input" type="text" placeholder="Language name…"'
                  + ' data-id="' + item.id + '" data-idx="' + idx + '"'
                  + ' value="' + ((labels['language:' + idx] || '')).replace(/"/g, '&quot;') + '"'
                  + ' maxlength="40" />'
                : '';
              return '<div class="mf-instance">'
                + '<span class="mf-instance-label">#' + (idx + 1) + '</span>'
                + costEl + langInput
                + '<button class="mf-remove-btn" data-id="' + item.id + '" data-idx="' + idx + '" title="Remove">×</button>'
                + '</div>';
            }).join('')
            + '</div>';
        }

        // ── Add button (repeatable) ───────────────────────────────
        const addBtnHtml = isRepeat
          ? '<button class="mf-add-btn" data-id="' + item.id + '">'
            + (isActive ? '+ Add Another' : '+ Take') + '</button>'
          : '';

        return '<div class="mf-card'
          + (isActive  ? ' mf-active'     : '')
          + (isRepeat  ? ' mf-repeatable' : '')
          + ' mf-cat-' + cat.toLowerCase()
          + '" data-id="' + item.id + '" data-kind="' + kind + '" data-desc="' + safeDesc + '">'
          + '<div class="mf-card-top">'
          + '<span class="mf-card-name">' + escHtml(item.name) + (customBadge ? ' ' + customBadge : '') + ' ' + infoTip + (pageRef ? ' ' + pageRef : '') + '</span>'
          + '<span class="mf-card-cost">' + costDisplay + '</span>'
          + '</div>'
          + instancesHtml + addBtnHtml
          + '</div>';
      }).join('');

      return '<details class="mf-cat-details"' + (openCats.has(cat) ? ' open' : '') + ' data-cat="' + cat + '">'
        + '<summary class="mf-cat-summary">'
        + cat + ' ' + countBadge
        + '<span class="fb-details-hint">' + items.length + ' available</span>'
        + '</summary>'
        + '<div class="mf-cat-body">' + itemsHtml + '</div>'
        + '</details>';
    }).join('')
      || '<p class="mf-no-results">Nothing matches that. '
         + '<button type="button" class="btn-ghost btn-sm mf-clear-filters">Clear filters</button></p>';

    body.querySelector('.mf-clear-filters')?.addEventListener('click', () => {
      f.q = ''; f.source = 'all'; f.taken = false;
      const bar = container.querySelector('.mf-toolbar');
      if (bar) {
        bar.querySelector('.mf-search').value = '';
        if (bar.querySelector('.mf-source')) bar.querySelector('.mf-source').value = 'all';
        bar.querySelector('.mf-taken').checked = false;
      }
      container.dataset.lastKey = '';
      this.renderStep6MF(kind);
    });

    // Clicking the ? opens the entry rather than toggling the trait. Delegated
    // from the container, which outlives every re-render of the cards inside it
    // — a listener per ? would be lost the next time the list was rebuilt, and
    // there is already a delegated click handler on this same container for the
    // cards themselves.
    if (!container.dataset.tipDelegated) {
      container.dataset.tipDelegated = '1';
      const openFromEvent = e => {
        const tip = e.target.closest('.mf-info-clickable');
        if (!tip || !container.contains(tip)) return;
        e.stopPropagation();
        e.preventDefault();
        if (TapToggle.openEntry(tip)) return;   // its encyclopedia entry, when there is one
        const id = tip.closest('.mf-card')?.dataset.id;
        const current = kind === 'merit' ? this.effectiveMerits() : this.effectiveFlaws();
        const item = current.find(x => String(x.id) === id);
        if (item) showTraitText(item);
      };
      container.addEventListener('click', openFromEvent);
      container.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openFromEvent(e); });
    }
  },

  maxSphere() {
    return Object.values(this.char.spheres || {}).reduce((m, v) => Math.max(m, v), 0);
  },

  updateAreteNotice() {
    const el = document.getElementById('arete-sphere-notice');
    if (!el) return;
    const areteBonus = this._lockedBaselines?.areteBonus || 0;
    const min = Math.max(this.maxSphere(), 1 + areteBonus);
    if (min <= 1) { el.innerHTML = ''; el.className = 'arete-sphere-notice'; return; }
    const { total } = this.calcFreebies();
    const remaining = this.freebiesPool() - total;
    const over = remaining < 0;
    el.className = 'arete-sphere-notice' + (over ? ' arete-over-budget' : '');
    el.innerHTML = '\uD83D\uDD12 Arete locked to <strong>' + min + '</strong> \u2014 must equal your highest Sphere rating.'
      + (over
          ? ' <span class="arete-budget-error">\u26A0 <strong>' + Math.abs(remaining)
            + ' freebie point' + (Math.abs(remaining) === 1 ? '' : 's')
            + ' over budget!</strong> Reduce other spending or lower your Sphere ratings.</span>'
          : '');
  },

  updateAreteLabel() {
    const el = $('#arete-label');
    if (!el) return;
    el.textContent = M20.ARETE_LABELS[this.char.arete] || '';
  },
};

/* ═══════════════════════════════════════════════════════════════
   FREE EDIT MODE
   ═══════════════════════════════════════════════════════════════ */
const FreeEdit = {
  char: null,       // deep-copy being edited
  _chronicleId: null,

  // Entry point — pass already-fetched char object. opts.back: where leaving
  // goes (the character's sheet, unless it was opened from a chronicle's view)
  open(char, opts = {}) {
    if (!VampireSheet.ready(char, () => this.open(char, opts))) return;
    this._back = opts.back || (() => App.viewCharacter(char.id));
    this.char = JSON.parse(JSON.stringify(char));
    if (!this.char.specialties) this.char.specialties = {};
    if (this.char.character_type === 'sorcerer') SorcererUI.ensure(this.char);
    if (this.char.character_type === 'mortal') {
      if (!this.char.virtues || typeof this.char.virtues !== 'object') {
        this.char.virtues = { conscience: 1, self_control: 1, courage: 1 };
      }
      if (!this.char.numina || typeof this.char.numina !== 'object' || Array.isArray(this.char.numina)) {
        this.char.numina = {};
      }
    }
    this._chronicleId = char.chronicle_id || null;
    // Nobody has to approve it: it saves itself as you go, like the creator.
    // A player's character in a chronicle is sent to the Storyteller instead.
    this._direct = char.edit_direct ?? !char.chronicle_id;
    clearTimeout(this._saveT); this._saving = null; this._state = ''; this._saveError = '';
    App.showPage('free-edit');
    VampireSheet.skin($('#page-free-edit'), this.char);
    this._renderToolbar();
    this._render();
    this._base = this._copy();    // what the server has
    this._opened = this._copy();  // how it was when this page opened (Undo changes)
    this._watch();
    this._status();
  },

  /* ── Saving as you go ──────────────────────────────────────────────────
     Every click or keystroke may change the sheet (some through a dialog), so
     a moment after each the sheet is compared with what was last saved, and
     only the fields that differ are sent. */
  SAVE_DELAY: 900,
  _copy() { return JSON.parse(JSON.stringify(this.char)); },
  _changed(from = this._base) {
    if (!this.char || !from) return [];
    return Object.keys(this.char).filter(k => k[0] !== '_' && k !== 'edit_direct' && JSON.stringify(this.char[k]) !== JSON.stringify(from[k]));
  },
  _watch() {
    if (this._watching) return;
    this._watching = true;
    const check = () => setTimeout(() => {
      if (!this._direct || !$('#page-free-edit')?.classList.contains('active')) return;
      if (this._changed().length) { clearTimeout(this._saveT); this._saveT = setTimeout(() => this._autosave(), this.SAVE_DELAY); }
      this._status();
    }, 40);
    for (const ev of ['input', 'change', 'click', 'keyup']) document.addEventListener(ev, check);
    window.addEventListener('pagehide', () => { if (this._direct && this._changed().length) this._autosave({ keepalive: true }); });
  },
  // One save at a time; changes made while one is out go in the next
  async _autosave({ keepalive = false } = {}) {
    clearTimeout(this._saveT);
    if (this._saving && !keepalive) await this._saving;
    const char = this.char, keys = this._changed();
    if (!this._direct || !char || !keys.length) return true;
    if (!String(char.name || '').trim()) { this._state = 'name'; this._status(); return false; }
    const sent = JSON.parse(JSON.stringify(Object.fromEntries(keys.map(k => [k, char[k]]))));
    this._state = 'saving'; this._status();
    const run = (async () => {
      try {
        const r = await fetch(`/api/characters/${char.id}/edit-request`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive,
          body: JSON.stringify({ proposed: { name: char.name, ...sent } }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'the server refused it');
        if (!data.applied) throw new Error('it needs your Storyteller’s approval: reopen this page to send it');
        if (this.char === char) { Object.assign(this._base, sent); this._state = 'saved'; this._saveError = ''; }
        return true;
      } catch (e) {
        if (this.char === char) { this._state = 'error'; this._saveError = e.message || 'the server can’t be reached'; }
        return false;
      }
    })();
    this._saving = run;
    const ok = await run;
    if (this._saving === run) this._saving = null;
    if (this.char === char) this._status();
    return ok;
  },
  // Save anything left; the promise is true when nothing is unsaved
  async flush() {
    clearTimeout(this._saveT);
    if (!this.char || !this._direct) return true;
    if (this._saving) await this._saving;
    if (!this._changed().length) return true;
    const ok = await this._autosave();
    if (!ok && !$('#page-free-edit')?.classList.contains('active')) toast(`${this.char.name || 'The character'}: the last changes were not saved${this._saveError ? ` (${this._saveError})` : ''}.`, 'error');
    return ok;
  },
  _status() {
    const el = $('#fe-save-status'); if (!el) return;
    const dirty = this._changed().length > 0;
    let html = '<span aria-hidden="true">✓</span> Saved', cls = '';
    if (dirty && !String(this.char.name || '').trim()) html = 'Saves once named';
    else if (this._state === 'saving') html = 'Saving…';
    else if (this._state === 'error' && dirty) { cls = ' cr-save-err'; html = `<button type="button" class="btn-ghost btn-sm cr-save-retry" title="${escHtml(this._saveError)}">Not saved · Retry</button>`; }
    else if (dirty) html = 'Unsaved changes';
    const undo = $('#fe-undo-btn'); if (undo) undo.disabled = !this._changed(this._opened).length;
    if (el._html === html) return;
    el._html = html; el.className = 'cr-save-status' + cls; el.innerHTML = html;
    el.querySelector('.cr-save-retry')?.addEventListener('click', async () => { if (!await this._autosave()) toast(`Not saved: ${this._saveError}`, 'error'); });
  },
  // Back to how the sheet was when this page opened
  _undoAll() {
    for (const k of this._changed(this._opened)) this.char[k] = this._opened[k] === undefined ? '' : JSON.parse(JSON.stringify(this._opened[k]));
    this._rerender();
    this._autosave();
    toast('Back to how it was when you opened it.');
  },
  _rerender() { const y = window.scrollY; this._render(); window.scrollTo(0, y); },

  // ── Helpers ────────────────────────────────────────────────────────────────
  _dots(val, max, field, subkey) {
    const dataAttrs = subkey
      ? `data-fe-field="${field}" data-fe-sub="${subkey}"`
      : `data-fe-field="${field}"`;
    return `<span class="dots fe-dots" ${dataAttrs}>${
      Array.from({length: max}, (_, i) => {
        const v = i + 1;
        return `<span class="dot${v <= val ? ' filled' : ''}" data-val="${v}"></span>`;
      }).join('')
    }</span>`;
  },

  _input(field, value, placeholder = '') {
    return `<input class="fe-input" type="text" data-fe-field="${field}" value="${escHtml(value || '')}" placeholder="${placeholder}">`;
  },

  _textarea(field, value, rows = 4) {
    return `<textarea class="fe-textarea" data-fe-field="${field}" rows="${rows}">${escHtml(value || '')}</textarea>`;
  },

  // options: [[value, label], …]; shares the data-fe-field contract with _input.
  _select(field, value, options, blank = '— none —') {
    const cur = String(value ?? '');
    return `<select class="fe-input" data-fe-field="${field}">
      <option value="">${escHtml(blank)}</option>
      ${options.map(([v, l]) => `<option value="${escHtml(String(v))}" ${cur === String(v) ? 'selected' : ''}>${escHtml(l)}</option>`).join('')}
    </select>`;
  },

  // A dropdown of the book's options plus "Custom…", which reveals a text box.
  // A stored value that isn't one of the options (old free text, a homebrew
  // Craft) opens on Custom… with the text intact, and is saved untouched
  // unless the player changes it. Matching ignores case and stray spaces, so
  // 'life' and 'Life ' both land on Life without being rewritten.
  _choice(field, value, options, { blank = '— none —', placeholder = '' } = {}) {
    const cur  = String(value ?? '');
    const norm = v => String(v).trim().toLowerCase();
    const hit  = cur.trim() ? options.find(([v]) => norm(v) === norm(cur)) : null;
    const custom = !!cur.trim() && !hit;
    const id = `fe-choice-${field}`;
    return `<div class="fe-choice${custom ? ' is-custom' : ''}" data-fe-choice="${field}">
      <select class="fe-choice-select" id="${id}" data-fe-choice-for="${field}">
        <option value="">${escHtml(blank)}</option>
        ${options.map(([v, l]) => `<option value="${escHtml(String(v))}" ${hit && hit[0] === v ? 'selected' : ''}>${escHtml(l)}</option>`).join('')}
        <option value="__custom__" ${custom ? 'selected' : ''}>Custom…</option>
      </select>
      <input class="fe-input fe-choice-custom" type="text" data-fe-field="${field}" value="${escHtml(cur)}"
        data-custom-val="${custom ? escHtml(cur) : ''}" placeholder="${escHtml(placeholder)}"
        aria-label="Custom value" ${custom ? '' : 'hidden'}>
    </div>`;
  },

  // Option lists for the identity dropdowns — the same M20 data the creator uses.
  _affiliationOptions() {
    return ['Traditions', 'Technocracy', 'Disparates', 'Nephandi'].map(a => [a, FACTION_LABEL[a] || a]);
  },
  _traditionOptions(aff) {
    const names = aff === 'Nephandi' ? ((typeof FALLEN !== 'undefined' && FALLEN) ? FALLEN.sectNames() : [])
      : FACTION_SUBFACTIONS[aff] ? FACTION_SUBFACTIONS[aff]() : [];
    return names.map(n => [n, n]);
  },
  _essenceOptions() { return (M20.ESSENCES || []).map(e => [e.name, e.name]); },
  _sphereOptions(c) { return M20.SPHERES.map(sp => [sp.id, sphereDisplayName(sp, c)]); },

  _number(field, value, min = 0, max = 20) {
    return `<input class="fe-number" type="number" data-fe-field="${field}" value="${value || 0}" min="${min}" max="${max}">`;
  },

  // Specialty input row — shown when val >= 4 or when a specialty is already set.
  // `id` is the trait id (attribute name lowercased, ability id, or sphere id).
  _specRow(id, val, name, suggestions = []) {
    const cur     = (this.char.specialties || {})[id] || '';
    const visible = val >= 4 || !!cur;
    const listId  = (suggestions && suggestions.length) ? `fe-spec-suggest-${id}` : '';
    const listAttr = listId ? `list="${listId}"` : '';
    const datalist = listId
      ? `<datalist id="${listId}">${suggestions.map(s => `<option value="${escHtml(s)}">`).join('')}</datalist>`
      : '';
    return `<div class="fe-spec-row" data-fe-spec-id="${id}" style="${visible ? '' : 'display:none'}">
      <span class="fe-spec-arrow">↳</span>
      <input class="fe-spec-input" type="text" maxlength="40"
             data-fe-spec="${id}" ${listAttr}
             value="${escHtml(cur)}"
             placeholder="${escHtml(name)} specialty…">
      ${datalist}
    </div>`;
  },

  // ── Toolbar ───────────────────────────────────────────────────────────────
  _renderToolbar() {
    const tb = $('#free-edit-toolbar');
    if (!tb) return;
    const isChronicle = !this._direct;
    const saveLabel = isChronicle ? '📨 Submit for Approval' : 'Done';
    tb.innerHTML = `
      <div class="fe-toolbar-left">
        <button class="btn-ghost" id="fe-back-btn">← Back to Sheet</button>
        <span class="fe-toolbar-title">${escHtml(this.char.name || 'Character')}</span>
      </div>
      <div class="fe-toolbar-right">
        ${isChronicle ? '<button class="btn-ghost" id="fe-cancel-btn">Cancel</button>' : `<span class="cr-save-status" id="fe-save-status" role="status"></span>
        <button class="btn-ghost" id="fe-undo-btn" disabled title="Back to how the sheet was when you opened this page">Undo changes</button>`}
        <button class="btn-primary" id="fe-save-btn">${saveLabel}</button>
      </div>`;
    $('#fe-back-btn').addEventListener('click', () => this._direct ? this._save() : this._cancel());
    $('#fe-cancel-btn')?.addEventListener('click', () => this._cancel());
    $('#fe-undo-btn')?.addEventListener('click', () => this._undoAll());
    $('#fe-save-btn').addEventListener('click', () => this._save());
  },

  // ── Free Build: the running price ─────────────────────────────────────────
  // Free Edit has never had a budget in it, which is exactly why Free Build
  // uses it unchanged. The one thing it lacks is any sense of what the sheet is
  // worth, so a Free Build character gets this: the whole sheet repriced from
  // js/build-xp.js on every change. It is derived, never stored — there is no
  // ledger to fall out of step with the dots.
  _isFreeBuild() { return this.char?.build_mode === 'free'; },

  _xpMeterHTML() {
    if (VampireSheet.is(this.char)) return this.char.vampire.mode === 'free' ? VampireSheet.meterHTML(this.char) : '';
    if (!this._isFreeBuild() || typeof BuildXP === 'undefined') return '';
    const r = BuildXP.compute(this.char, { freebies: this.char.build_freebies !== 0 });
    const fb = r.freebies;
    const rows = r.lines.map(l =>
      `<div class="fb-xp-row"><span>${escHtml(l.label)}</span><span class="fb-xp-dots">${l.dots} ${l.dots === 1 ? 'dot' : 'dots'}</span><span class="fb-xp-num">${l.xp}</span></div>`
    ).join('') || `<div class="fb-xp-row fb-xp-empty"><span>Nothing bought yet</span><span class="fb-xp-num">0</span></div>`;

    const freebieBlock = r.mode === 'freebies' ? `
      <div class="fb-xp-sub">
        <div class="fb-xp-row"><span>Freebie points</span><span class="fb-xp-num">${fb.base}${fb.flaws ? ` +${fb.flaws}` : ''}${fb.merits ? ` −${fb.merits}` : ''} = ${fb.pool}</span></div>
        <div class="fb-xp-row"><span>Spent on ${fb.lines.length} ${fb.lines.length === 1 ? 'dot' : 'dots'}</span><span class="fb-xp-num">−${fb.saved} XP</span></div>
        ${fb.remaining ? `<div class="fb-xp-row fb-xp-note"><span>${fb.remaining} point${fb.remaining === 1 ? '' : 's'} left — nothing left they can pay for outright</span></div>` : ''}
        ${fb.over ? `<div class="fb-xp-row fb-xp-warn"><span>Merits cost ${fb.over} more than the pool holds</span></div>` : ''}
      </div>` : `
      <div class="fb-xp-sub"><div class="fb-xp-row fb-xp-note"><span>Freebie points are switched off for this build</span></div></div>`;

    return `
      <div class="fb-xp-meter" id="fb-xp-meter">
        <div class="fb-xp-head">
          <span class="fb-xp-title">Free Build</span>
          <span class="fb-xp-total"><strong>${r.total}</strong> XP</span>
        </div>
        <div class="fb-xp-body">
          ${rows}
          ${r.mode === 'freebies' && fb.saved ? `<div class="fb-xp-row fb-xp-gross"><span>Before freebies</span><span class="fb-xp-num">${r.gross}</span></div>` : ''}
          ${freebieBlock}
          ${r.unpriced.length ? `<p class="fb-xp-unpriced">Not priced in XP: ${r.unpriced.map(escHtml).join(', ')} — the app has no advancement rate for them.</p>` : ''}
          <p class="fb-xp-foot">Counted from a blank sheet at M20 p. 336 rates. No caps or budgets apply to this character.</p>
        </div>
      </div>`;
  },

  _updateXpMeter() {
    const el = document.getElementById('fb-xp-meter');
    if (!el) return;
    const html = this._xpMeterHTML();
    if (!html) { el.remove(); return; }
    el.outerHTML = html;
  },

  // ── Main render ───────────────────────────────────────────────────────────
  _render() {
    const c = this.char;
    const old = $('#free-edit-content');
    if (!old) return;
    // _attachListeners() delegates from this element; re-rendering into the same
    // node stacked a second set (a dot click then toggled twice). A fresh node
    // drops the old listeners with the old markup.
    const el = old.cloneNode(false);
    old.replaceWith(el);
    const isChronicle = !this._direct;   // changes wait for the Storyteller

    // Specialty suggestion lookup maps (id -> string[]).
    const attrSpecMap = {};
    Object.values(M20.ATTRIBUTES).forEach(grp => grp.forEach(a => { attrSpecMap[a.id] = a.specialties || []; }));
    const abilSpecMap = {};
    [
      ...M20.TALENTS, ...(M20.SECONDARY_TALENTS || []),
      ...M20.SKILLS, ...(M20.SECONDARY_SKILLS || []),
      ...M20.KNOWLEDGES, ...(M20.SECONDARY_KNOWLEDGES || []),
    ].forEach(a => { abilSpecMap[a.id] = a.specialties || []; });
    const sphSpecMap = {};
    M20.SPHERES.forEach(s => { sphSpecMap[s.id] = s.specialties || []; });

    // Attribute row helper
    const attrRow = (name, id) => {
      const val = c[id] || 1;
      return `<div class="fe-trait-group">
        <div class="fe-trait-row">
          <span class="fe-trait-label">${name}</span>
          ${this._dots(val, 5, id)}
        </div>
        ${this._specRow(id, val, name, attrSpecMap[id] || [])}
      </div>`;
    };

    // Ability row helper
    const abilRow = (name, id, catKey, max = 5, badgeHtml = '', removable = false) => {
      const val = (c[catKey] || {})[id] || 0;
      return `<div class="fe-trait-group">
        <div class="fe-trait-row">
          <span class="fe-trait-label">${name}${badgeHtml}</span>
          <span style="display:flex;align-items:center;gap:0.3rem">${this._dots(val, max, catKey, id)}${removable ? FreeEditExtras.abilityRemoveBtnHTML(catKey, id) : ''}</span>
        </div>
        ${this._specRow(id, val, name, abilSpecMap[id] || [])}
      </div>`;
    };

    // Background row helper
    const bgRow = (name, id, max = 5) => {
      const val = (c.backgrounds || {})[id] || 0;
      return `<div class="fe-trait-row">
        <span class="fe-trait-label">${name}</span>
        ${this._dots(val, max, 'backgrounds', id)}
      </div>`;
    };

    // Sphere row helper
    const sphRow = (name, id) => {
      const val = (c.spheres || {})[id] || 0;
      const isAff = isAffinitySphere(c, id);
      return `<div class="fe-trait-group${isAff ? ' fe-affinity-row' : ''}">
        <div class="fe-trait-row">
          <span class="fe-trait-label${isAff ? ' fe-affinity-label' : ''}">${isAff ? '✦ ' : ''}${name}</span>
          ${this._dots(val, 5, 'spheres', id)}
        </div>
        ${this._specRow(id, val, name, sphSpecMap[id] || [])}
      </div>`;
    };

    // Secondary badge
    const secBadge = `<span class="fe-secondary-badge">Secondary</span>`;
    const custBadge = `<span class="fe-secondary-badge">Custom</span>`;

    // Abilities - build per column
    const buildAbilColumn = (key, primaryList, secondaryList) => {
      const primRows = primaryList.map(a => abilRow(a.name, a.id, key)).join('');
      const addedSec = secondaryList.filter(a => (c[key] || {})[a.id] !== undefined);
      const secRows  = addedSec.map(a => abilRow(a.name, a.id, key, 5, secBadge, true)).join('');
      const custIds  = Object.keys(c.custom_ability_names || {}).filter(id => (c[key] || {})[id] !== undefined);
      const custRows = custIds.map(id => abilRow(c.custom_ability_names[id] || id, id, key, 5, custBadge, true)).join('');
      const chronAbils = (c._chronicleRules?.customAbilities || []).filter(a => a.category === key && a.name);
      const chronRows = chronAbils.map(a => abilRow(a.name, a.id, key, 5,
        `<span class="fe-secondary-badge">Chronicle</span>`)).join('');
      return primRows + secRows + custRows + chronRows + FreeEditExtras.abilityAdderHTML(c, key, secondaryList);
    };

    // Backgrounds — show all from M20 (except multi-instance Wonder) plus any chronicle custom ones
    const bgAff = c.affiliation || 'Traditions';
    const allBgs = c.character_type === 'sorcerer' ? SorcererUI.backgrounds(c)
      : M20.BACKGROUNDS.filter(b => !b.multiInstance && (!b.factionOnly || !b.factionOnly.length || b.factionOnly.includes(bgAff)));
    const chronBgs = c._worldRules ? [] : (c._chronicleRules?.customBackgrounds || []).filter(b => b.name);
    const bgRows = [...WorldRules.apply(allBgs, 'background', c._worldRules, c.backgrounds), ...chronBgs.map(b => ({ id: b.id, name: b.name, max: b.max || 5 }))].map(bg => bgRow(bg.name || bg.id, bg.id, bg.max || 5)).join('');
    // Wonder instances (read-only display — managed via the wonder section)
    const _feWData = getMergedWonders();
    const feWonderRows = (c.wonders || []).filter(w => !!w.name).map((w) => {
      const label = `Wonder: ${escHtml(w.name)}`;
      const entry = _feWData.find(wd => wd.name === w.name);
      const cost  = wonderStatText(w.background_cost ?? (entry ? entry.background_cost : null));
      const badge = cost ? `<span style="font-size:0.75rem;color:var(--text-faint);margin-left:auto">${cost} pts</span>` : '';
      return `<div class="fe-trait-row"><span class="fe-trait-label">${label}</span>${badge}</div>`;
    }).join('');

    // Chronicle membership section HTML
    const chronMemberHTML = c.chronicle_id
      ? `<div class="fe-chron-member">
           <span class="fe-chron-member-name">✦ ${escHtml(c.linked_chronicle_name || 'Chronicle #' + c.chronicle_id)}</span>
           <button class="btn-ghost btn-sm fe-leave-chronicle-btn">Leave Chronicle</button>
         </div>`
      : `<div class="fe-chron-join">
           <input type="text" class="form-input fe-join-code-input" maxlength="5" placeholder="Join code…" style="width:10rem;text-transform:uppercase">
           <button class="btn-secondary btn-sm fe-join-chronicle-btn">Join Chronicle</button>
           <span class="fe-join-status"></span>
         </div>`;

    el.innerHTML = `
    ${this._xpMeterHTML()}
    ${isChronicle ? `<div class="fe-chronicle-notice">✎ This character is in a Chronicle — changes will go to the Storyteller for approval before taking effect.</div>` : ''}

    <!-- Chronicle Membership -->
    <div class="fe-section fe-section-chronicle">
      <div class="fe-section-title">Chronicle Membership</div>
      ${chronMemberHTML}
    </div>

    ${VampireSheet.is(c) ? VampireSheet.freeEditHTML(this) : `
    <!-- Identity -->
    <div class="fe-section">
      <div class="fe-section-title">Identity</div>
      <div class="fe-grid-2">
        <div class="fe-field"><label>Name</label>${this._input('name', c.name, 'Character name')}</div>
        <div class="fe-field"><label>Player</label>${this._input('player', c.player, 'Player name')}</div>
        <div class="fe-field"><label>Concept</label>${this._input('concept', c.concept, 'Character concept')}</div>
        <div class="fe-field"><label>Chronicle</label>${this._input('chronicle', c.chronicle, 'Chronicle name')}</div>
        <div class="fe-field"><label>Nature</label>${this._input('nature', c.nature, 'Nature archetype')}</div>
        <div class="fe-field"><label>Demeanor</label>${this._input('demeanor', c.demeanor, 'Demeanor archetype')}</div>
        ${c.character_type === 'sorcerer' ? SorcererUI.freeEditIdentityHTML(c) : c.character_type === 'mortal' ? '' : `
        <div class="fe-field"><label for="fe-choice-affiliation">Affiliation</label>${this._choice('affiliation', c.affiliation, this._affiliationOptions(), { placeholder: 'Your own affiliation' })}</div>
        <div class="fe-field"><label for="fe-choice-tradition">${c.affiliation === 'Nephandi' ? 'Nephandic Sect' : c.affiliation === 'Technocracy' ? 'Convention' : c.affiliation === 'Disparates' ? 'Craft' : 'Tradition / Convention'}</label>${this._choice('tradition', c.tradition, this._traditionOptions(c.affiliation), { placeholder: c.affiliation === 'Nephandi' ? 'Nephandic sect' : 'Tradition, Convention or Craft' })}</div>
        <div class="fe-field"><label>Faction / Order</label>${this._input('faction', c.faction, 'Faction or order')}</div>
        <div class="fe-field"><label for="fe-choice-essence">Essence</label>${this._choice('essence', c.essence, this._essenceOptions(), { placeholder: 'Your own Essence' })}</div>
        ${c.affiliation === 'Nephandi' && typeof FALLEN !== 'undefined' ? `
        <div class="fe-field"><label>The Fall</label>${this._select('nephandi_origin', c.nephandi_origin, FALLEN.ORIGINS.map(o => [o.id, o.name]))}</div>
        <div class="fe-field"><label>Fell from <span class="fe-secondary-badge">Barabbi only</span></label>${this._select('nephandi_prior_faction', c.nephandi_prior_faction, Object.values(NEPHANDI_PRIOR_GROUPS).flat().map(n => [n, n]))}</div>
        <div class="fe-field"><label>Infernal Pact</label>${this._select('pact_rating', c.pact_rating || 0, FALLEN.PACT_LEVELS.map(l => [l.level, `${l.level} — ${l.name}`]), 'No pact')}</div>` : ''}
        <div class="fe-field"><label for="fe-choice-affinity_sphere">Affinity Sphere</label>${this._choice('affinity_sphere', c.affinity_sphere, this._sphereOptions(c), { placeholder: 'e.g. Dimensional Science' })}</div>
        ${hasDualAffiliation(c) ? `<div class="fe-field"><label for="fe-choice-affinity_sphere_2">Second Affinity Sphere <span class="fe-secondary-badge">Dual Affiliation</span></label>${this._choice('affinity_sphere_2', c.affinity_sphere_2, this._sphereOptions(c), { placeholder: 'e.g. Dimensional Science' })}</div>` : ''}`}
      </div>
    </div>

    ${c.character_type === 'sorcerer' ? SorcererUI.freeEditNuminaHTML(c) : FreeEditExtras.focusSectionHTML(c)}

    <!-- Attributes -->
    <div class="fe-section">
      <div class="fe-section-title">Attributes</div>
      <div class="fe-grid-3">
        <div>
          <div class="fe-group-label">Physical</div>
          ${attrRow('Strength','strength')}${attrRow('Dexterity','dexterity')}${attrRow('Stamina','stamina')}
        </div>
        <div>
          <div class="fe-group-label">Social</div>
          ${attrRow('Charisma','charisma')}${attrRow('Manipulation','manipulation')}${attrRow('Appearance','appearance')}
        </div>
        <div>
          <div class="fe-group-label">Mental</div>
          ${attrRow('Perception','perception')}${attrRow('Intelligence','intelligence')}${attrRow('Wits','wits')}
        </div>
      </div>
    </div>

    <!-- Abilities -->
    <div class="fe-section">
      <div class="fe-section-title">Abilities</div>
      <div class="fe-grid-3">
        <div>
          <div class="fe-group-label">Talents</div>
          ${buildAbilColumn('talents', M20.TALENTS, M20.SECONDARY_TALENTS)}
        </div>
        <div>
          <div class="fe-group-label">Skills</div>
          ${buildAbilColumn('skills', M20.SKILLS, M20.SECONDARY_SKILLS)}
        </div>
        <div>
          <div class="fe-group-label">Knowledges</div>
          ${buildAbilColumn('knowledges', M20.KNOWLEDGES, M20.SECONDARY_KNOWLEDGES)}
        </div>
      </div>
    </div>

    <!-- Backgrounds -->
    <div class="fe-section">
      <div class="fe-section-title">Backgrounds</div>
      <div class="fe-grid-2">
        <div>${allBgs.filter((_, i) => i % 2 === 0).map(bg => bgRow(bg.name || bgDisplayName(bg, bgAff), bg.id, bg.max || 5)).join('')}
          ${chronBgs.filter((_, i) => i % 2 === 0).map(bg => bgRow(bg.name, bg.id, bg.max || 5)).join('')}
        </div>
        <div>${allBgs.filter((_, i) => i % 2 === 1).map(bg => bgRow(bg.name || bgDisplayName(bg, bgAff), bg.id, bg.max || 5)).join('')}
          ${chronBgs.filter((_, i) => i % 2 === 1).map(bg => bgRow(bg.name, bg.id, bg.max || 5)).join('')}
        </div>
      </div>
      ${feWonderRows ? `<div style="margin-top:0.75rem"><div class="fe-group-label">Wonders</div>${feWonderRows}</div>` : ''}
    </div>

    ${c.character_type === 'sorcerer' ? '' : c.character_type === 'mortal' ? `
    <!-- Virtues (Mortal) -->
    <div class="fe-section">
      <div class="fe-section-title">Virtues</div>
      <div class="fe-grid-3">
        ${M20.VIRTUES.map(vd => `
          <div class="fe-trait-row" title="${escHtml(vd.description)}">
            <span class="fe-trait-label">${vd.name}</span>
            ${this._dots((c.virtues || {})[vd.id] || 1, 5, 'virtues', vd.id)}
          </div>`).join('')}
      </div>
    </div>

    <!-- Numina (Mortal) — full editable picker -->
    <div class="fe-section">
      <div class="fe-section-title">Numina</div>
      <p class="fe-section-note" style="margin:0 0 0.6rem;color:var(--text-faint);font-size:0.82rem">Hunters Hunted II psychic and mystical paths. Click dots to raise / lower.</p>
      ${M20.NUMINA_CLASSES.map(cls => {
        const paths = M20.NUMINA.filter(p => p.class === cls);
        return `<div class="fe-numina-class">
          <div class="fe-group-label">${cls}</div>
          ${paths.map(p => {
            const v = ((c.numina && typeof c.numina === 'object') ? c.numina : {})[p.id] || 0;
            return `<div class="fe-trait-row" title="${escHtml(p.description)}">
              <span class="fe-trait-label">${p.name} <span class="page-ref" style="font-size:0.65rem;color:var(--text-faint);margin-left:0.25rem">${p.page || ''}</span></span>
              ${this._dots(v, 5, 'numina', p.id)}
            </div>`;
          }).join('')}
        </div>`;
      }).join('')}
    </div>
    ` : `
    <!-- Spheres (Awakened) -->
    <div class="fe-section">
      <div class="fe-section-title">Spheres</div>
      <div class="fe-grid-3">
        <div>${['correspondence','entropy','forces'].map(id => sphRow(sphereDisplayNameById(id, c), id)).join('')}</div>
        <div>${['life','matter','mind'].map(id => sphRow(sphereDisplayNameById(id, c), id)).join('')}</div>
        <div>${['prime','spirit','time'].map(id => sphRow(sphereDisplayNameById(id, c), id)).join('')}</div>
      </div>
    </div>`}

    <!-- Core Stats -->
    <div class="fe-section">
      <div class="fe-section-title">Core Stats</div>
      <div class="fe-stat-grid">
        ${c.character_type === 'sorcerer' ? `
          <div class="fe-trait-row"><span class="fe-trait-label">Willpower</span>${this._dots(c.willpower||5, 10, 'willpower')}</div>
          ${SorcererUI.canStoreQuintessence(c) ? `<div class="fe-trait-row"><span class="fe-trait-label">Quintessence <span class="cw-note">${escHtml(SorcererUI.canStoreQuintessence(c))}</span></span>${this._number('quintessence', c.quintessence||0, 0, 20)}</div>` : ''}
        ` : c.character_type === 'mortal' ? `
          <div class="fe-trait-row"><span class="fe-trait-label">Humanity</span>${this._dots(c.humanity||0, 10, 'humanity')}</div>
          <div class="fe-trait-row"><span class="fe-trait-label">Willpower</span>${this._dots(c.willpower||1, 10, 'willpower')}</div>
        ` : `
          <div class="fe-trait-row"><span class="fe-trait-label">Arete</span>${this._dots(c.arete||1, 10, 'arete')}</div>
          <div class="fe-trait-row"><span class="fe-trait-label">Willpower</span>${this._dots(c.willpower||5, 10, 'willpower')}</div>
          <div class="fe-trait-row"><span class="fe-trait-label">Quintessence</span>${this._number('quintessence', c.quintessence||0, 0, 20)}</div>
          <div class="fe-trait-row"><span class="fe-trait-label">Paradox</span>${this._number('paradox', c.paradox||0, 0, 20)}</div>
        `}
      </div>
    </div>

    ${(c.character_type === 'mortal' || c.character_type === 'sorcerer') ? '' : `
    <!-- Resonance -->
    <div class="fe-section">
      <div class="fe-section-title">Resonance</div>
      <div class="fe-res-list" id="fe-resonance-list">${this._feResonanceList()}</div>
      <button class="btn-secondary btn-sm fe-res-add-btn" id="fe-add-resonance">＋ Add Resonance</button>
    </div>`}

    <!-- Merits & Flaws -->
    <div class="fe-section" id="fe-mf">
      <div class="fe-section-title">Merits &amp; Flaws</div>
      <div class="fe-mf-cols">
        <div class="fe-mf-col">
          <div class="fe-mf-col-header">Merits</div>
          <div class="fe-mf-list" id="fe-merits-list">${this._feMFList('merit')}</div>
          <div class="fe-mf-adder-row" id="fe-merit-adder">
            ${this._feMFAdder('merit')}
          </div>
        </div>
        <div class="fe-mf-col">
          <div class="fe-mf-col-header">Flaws</div>
          <div class="fe-mf-list" id="fe-flaws-list">${this._feMFList('flaw')}</div>
          <div class="fe-mf-adder-row" id="fe-flaw-adder">
            ${this._feMFAdder('flaw')}
          </div>
        </div>
      </div>
    </div>

    <!-- Description & Notes -->
    <div class="fe-section">
      <div class="fe-section-title">Description & Notes</div>
      <div class="fe-row" style="display:flex;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.75rem">
        <div class="fe-field" style="flex:1 1 12rem"><label>Gender</label>${this._input('gender', c.gender)}</div>
        <div class="fe-field" style="flex:1 1 12rem"><label>Pronouns</label>${this._input('pronouns', c.pronouns)}</div>
      </div>
      <div class="fe-field" style="margin-bottom:0.75rem">
        <label>Motivation</label>
        ${this._textarea('motivation', c.motivation, 3)}
      </div>
      <div class="fe-field" style="margin-bottom:0.75rem">
        <label>Description</label>
        ${this._textarea('description', c.description, 5)}
      </div>
      <div class="fe-field">
        <label>Notes</label>
        ${this._textarea('notes', c.notes, 3)}
      </div>
    </div>`}

    ${isChronicle ? `
    <!-- Reason for changes -->
    <div class="fe-section">
      <div class="fe-section-title">Reason for Changes</div>
      <div class="fe-reason-label">Explain why these changes are needed — your Storyteller will see this note.</div>
      <textarea id="fe-reason" class="fe-textarea" rows="3" placeholder="Describe what's changing and why…"></textarea>
    </div>` : ''}

    <!-- Bottom actions -->
    <div class="fe-actions">
      ${isChronicle ? '<button class="btn-ghost" id="fe-cancel-btn-bottom">Cancel</button>' : ''}
      <button class="btn-primary" id="fe-save-btn-bottom">
        ${isChronicle ? '📨 Submit for Storyteller Approval' : 'Done'}
      </button>
    </div>`;

    if (VampireSheet.is(c)) VampireSheet.attachFreeEdit(this, el);
    this._attachListeners();
    this._buildJumpNav();
  },

  // ── Section jump list ───────────────────────────────────────────────────────
  // Built from the rendered .fe-section blocks, so sorcerer, mortal and Fallen
  // layouts all get the right list. Wide screens show it as a sticky column
  // beside the form; narrower ones as a sticky strip of chips under the header.
  _JUMP_SHORT: { 'Chronicle Membership': 'Chronicle', 'Magical Focus': 'Focus', 'Description & Notes': 'Notes', 'Reason for Changes': 'Reason', 'Merits & Flaws': 'Merits & Flaws' },
  _buildJumpNav() {
    const el = $('#free-edit-content');
    if (!el) return;
    const secs = [...el.querySelectorAll(':scope > .fe-section')];
    const items = secs.map((sec, i) => {
      const t = sec.querySelector('.fe-section-title');
      const full = t ? [...t.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : `Section ${i + 1}`;
      if (!sec.id) sec.id = 'fe-sec-' + (full.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || i);
      sec.classList.add('fe-jump-target');
      return { id: sec.id, label: this._JUMP_SHORT[full] || full };
    });
    const nav = document.createElement('nav');
    nav.className = 'fe-jump';
    nav.id = 'fe-jump';
    nav.setAttribute('aria-label', 'Free Edit sections');
    nav.innerHTML = `<div class="fe-jump-title">Sections</div>
      <ul class="fe-jump-list">${items.map(it =>
        `<li><button type="button" class="fe-jump-link" data-target="${it.id}">${escHtml(it.label)}</button></li>`).join('')}</ul>`;
    el.prepend(nav);
    el.classList.add('fe-has-jump');
    nav.addEventListener('click', e => {
      const b = e.target.closest('.fe-jump-link');
      if (!b) return;
      const sec = document.getElementById(b.dataset.target);
      if (!sec) return;
      this._jumpLock = Date.now() + 900;   // let the smooth scroll land before tracking again
      this._setJumpActive(b.dataset.target);
      sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Move focus with the view so keyboard users continue from the section
      sec.setAttribute('tabindex', '-1');
      sec.focus({ preventScroll: true });
    });
    this._layoutSticky();
    if (!this._jumpBound) {
      this._jumpBound = true;
      let raf = 0;
      const onScroll = () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; this._trackJump(); });
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', () => { this._layoutSticky(); onScroll(); });
    }
    this._trackJump();
  },

  // The app header is sticky; the toolbar (above 600px) and the jump strip
  // stack under it. Their offsets are measured rather than hard-coded because
  // the header changes height across breakpoints.
  _layoutSticky() {
    const page = $('#page-free-edit');
    if (!page) return;
    const header = $('#app-header');
    const headH = header ? Math.round(header.getBoundingClientRect().height) : 0;
    const tb = $('#free-edit-toolbar');
    const tbSticky = tb && getComputedStyle(tb).position === 'sticky';
    const tbH = tbSticky ? Math.round(tb.getBoundingClientRect().height) : 0;
    page.style.setProperty('--fe-head-h', headH + 'px');
    page.style.setProperty('--fe-stick-top', (headH + tbH) + 'px');
    // Below them, when it is a strip, the jump list; then Free Build's running price
    page.style.setProperty('--fe-strip-h', this._stripHeight() + 'px');
    const meter = $('#fb-xp-meter');
    const sticky = meter && getComputedStyle(meter).position === 'sticky';
    page.style.setProperty('--fe-meter-h', (sticky ? Math.round(meter.getBoundingClientRect().height) : 0) + 'px');
  },
  _stripHeight() {
    const nav = $('#fe-jump');
    if (!nav || getComputedStyle(nav).position !== 'sticky') return 0;
    const r = nav.getBoundingClientRect();
    return r.width > r.height * 3 ? Math.round(r.height) : 0;
  },

  _setJumpActive(id) {
    const nav = $('#fe-jump');
    if (!nav) return;
    nav.querySelectorAll('.fe-jump-link').forEach(b => {
      const on = b.dataset.target === id;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'location'); else b.removeAttribute('aria-current');
      // Horizontal strip: keep the current chip in view without moving the page
      if (on) {
        const list = b.closest('.fe-jump-list');
        if (list && list.scrollWidth > list.clientWidth) {
          const l = b.offsetLeft - list.offsetLeft, r = l + b.offsetWidth;
          if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth)
            list.scrollTo({ left: Math.max(0, l - 16), behavior: 'smooth' });
        }
      }
    });
  },

  _trackJump() {
    if (!$('#page-free-edit')?.classList.contains('active')) return;
    if (this._jumpLock && Date.now() < this._jumpLock) return;
    const secs = [...document.querySelectorAll('#free-edit-content > .fe-section')];
    if (!secs.length) return;
    this._layoutSticky();   // the price grows and shrinks as the sheet does
    const px = k => parseInt($('#page-free-edit').style.getPropertyValue(k), 10) || 0;
    const line = px('--fe-stick-top') + px('--fe-strip-h') + px('--fe-meter-h') + 36;
    let cur = secs[0].id;
    for (const s of secs) { if (s.getBoundingClientRect().top <= line) cur = s.id; else break; }
    // At the very bottom the last short sections can never reach the line
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) cur = secs[secs.length - 1].id;
    this._setJumpActive(cur);
  },

  // ── Resonance helpers ───────────────────────────────────────────────────────
  _feResonanceList() {
    const res = Array.isArray(this.char.resonance) ? this.char.resonance : [];
    if (!res.length) return `<p class="fe-mf-empty">No resonance yet.</p>`;
    const flavors = (M20.RESONANCE_FLAVORS || []).map(f => f.id);
    return res.map((r, idx) => {
      const rating = r.rating || 1;
      const flavorOpts = ['<option value="">— Flavor —</option>']
        .concat(flavors.map(f => `<option value="${f}"${r.flavor === f ? ' selected' : ''}>${f}</option>`))
        .join('');
      const dots = Array.from({length: 5}, (_, i) =>
        `<span class="dot${i < rating ? ' filled' : ''}" data-fe-res-idx="${idx}" data-val="${i+1}"></span>`
      ).join('');
      return `<div class="fe-res-row" data-res-idx="${idx}">
        <input class="fe-input fe-res-name" type="text" data-fe-res-idx="${idx}"
          value="${escHtml(r.description || '')}" placeholder="Resonance name…" maxlength="60">
        <select class="fe-res-flavor form-input" data-fe-res-idx="${idx}">${flavorOpts}</select>
        <span class="dots fe-res-dots" data-fe-res-idx="${idx}">${dots}</span>
        <button class="fe-mf-remove fe-res-remove" data-fe-res-idx="${idx}" title="Remove">×</button>
      </div>`;
    }).join('');
  },

  _feResonanceRefresh() {
    const listEl = $('#fe-resonance-list');
    if (listEl) listEl.innerHTML = this._feResonanceList();
  },

  // ── Merit / Flaw helpers ────────────────────────────────────────────────────
  _parseMFCosts(cost) {
    if (typeof cost === 'number') return [cost];
    const s = String(cost).trim();
    const m1 = s.match(/^(\d+)$/);
    if (m1) return [parseInt(m1[1])];
    const m2 = s.match(/(\d+)\s+or\s+(\d+)/i);
    if (m2) return [parseInt(m2[1]), parseInt(m2[2])];
    const m3 = s.match(/(\d+)\s*(?:to|-)\s*(\d+)/i);
    if (m3) { const a = +m3[1], b = +m3[2]; return Array.from({length: b - a + 1}, (_, i) => a + i); }
    return [1];
  },

  // The book's merits or flaws with the character's world laid over them
  _feMFDefs(kind) {
    const c = this.char;
    return WorldRules.apply(kind === 'merit' ? M20.MERITS : M20.FLAWS, kind, c._worldRules, kind === 'merit' ? c.merits : c.flaws);
  },

  _feMFList(kind) {
    const c      = this.char;
    const obj    = kind === 'merit' ? (c.merits || {}) : (c.flaws || {});
    const defs   = this._feMFDefs(kind);
    const labels = kind === 'merit' ? (c.merit_labels || {}) : {};
    const entries = Object.entries(obj);
    if (!entries.length) return `<p class="fe-mf-empty">None selected.</p>`;
    return entries.map(([id, val]) => {
      const def  = defs.find(d => d.id === id);
      const name = def ? def.name : id.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
      if (Array.isArray(val)) {
        return val.map((cost, idx) => {
          const lbl = labels[`${id}:${idx}`] ? ` (${escHtml(labels[`${id}:${idx}`])})` : '';
          return `<div class="fe-mf-row" data-kind="${kind}" data-id="${escHtml(id)}" data-idx="${idx}">
            <span class="fe-mf-name">${escHtml(name)}${lbl}</span>
            <span class="fe-mf-cost">${cost}pt</span>
            <button class="fe-mf-remove" data-kind="${kind}" data-id="${id}" data-idx="${idx}" title="Remove">×</button>
          </div>`;
        }).join('');
      }
      const cost = typeof val === 'number' ? val : 1;
      return `<div class="fe-mf-row" data-kind="${kind}" data-id="${escHtml(id)}">
        <span class="fe-mf-name">${escHtml(name)}</span>
        <span class="fe-mf-cost">${cost}pt</span>
        <button class="fe-mf-remove" data-kind="${kind}" data-id="${id}" title="Remove">×</button>
      </div>`;
    }).join('');
  },

  _feMFAdder(kind) {
    const c    = this.char;
    const defs = this._feMFDefs(kind);
    const active = kind === 'merit' ? (c.merits || {}) : (c.flaws || {});
    const cats = ['Physical', 'Social', 'Mental', 'Supernatural'];
    const groups = cats.map(cat => {
      const items = defs.filter(d => d.category === cat && (d.repeatable || !active[d.id]));
      if (!items.length) return '';
      const opts = items.map(d =>
        `<option value="${escHtml(d.id)}" data-cost="${escHtml(String(d.cost))}">${escHtml(d.name)} (${d.cost}pt)</option>`
      ).join('');
      return `<optgroup label="${cat}">${opts}</optgroup>`;
    }).join('');
    return `
      <select class="fe-mf-adder-select form-input" id="fe-${kind}-picker">
        <option value="">＋ Add ${kind === 'merit' ? 'Merit' : 'Flaw'}…</option>
        ${groups}
      </select>
      <div class="fe-mf-cost-panel" id="fe-${kind}-cost-panel" style="display:none">
        <select class="fe-mf-cost-select form-input" id="fe-${kind}-cost-val"></select>
        <button class="btn-secondary btn-sm fe-mf-add-btn" id="fe-${kind}-add-btn">Add</button>
      </div>`;
  },

  _feMFRefreshList(kind) {
    const listEl = $(`#fe-${kind}s-list`);
    if (listEl) listEl.innerHTML = this._feMFList(kind);
    const adderEl = $(`#fe-${kind}-adder`);
    if (adderEl) adderEl.innerHTML = this._feMFAdder(kind);
    this._attachMFAdderListeners(kind);
  },

  _feMFRemove(kind, id, idx = null) {
    const c   = this.char;
    const obj = kind === 'merit' ? (c.merits ||= {}) : (c.flaws ||= {});
    if (idx !== null && Array.isArray(obj[id])) {
      obj[id].splice(idx, 1);
      if (!obj[id].length) delete obj[id];
      if (kind === 'merit' && c.merit_labels) {
        const oldLabels = { ...c.merit_labels };
        c.merit_labels = {};
        let ni = 0;
        Object.entries(oldLabels).forEach(([k, v]) => {
          const [lid, lidx] = k.split(':');
          if (lid === id) {
            const oi = parseInt(lidx);
            if (oi !== idx) c.merit_labels[`${id}:${ni++}`] = v;
          } else {
            c.merit_labels[k] = v;
          }
        });
      }
    } else {
      delete obj[id];
    }
    this._feMFRefreshList(kind);
  },

  _feMFAdd(kind, id, cost) {
    const c   = this.char;
    const obj = kind === 'merit' ? (c.merits ||= {}) : (c.flaws ||= {});
    const defs = this._feMFDefs(kind);
    const def  = defs.find(d => d.id === id);
    if (!def) return;
    if (def.repeatable) {
      if (!Array.isArray(obj[id])) obj[id] = [];
      obj[id].push(cost);
    } else {
      obj[id] = cost;
    }
    const picker = $(`#fe-${kind}-picker`);
    if (picker) picker.value = '';
    const panel = $(`#fe-${kind}-cost-panel`);
    if (panel) panel.style.display = 'none';
    this._feMFRefreshList(kind);
  },

  _attachMFAdderListeners(kind) {
    const picker = $(`#fe-${kind}-picker`);
    if (!picker) return;
    picker.addEventListener('change', () => {
      const id   = picker.value;
      const panel = $(`#fe-${kind}-cost-panel`);
      if (!id) { if (panel) panel.style.display = 'none'; return; }
      const defs  = this._feMFDefs(kind);
      const def   = defs.find(d => d.id === id);
      const costs = this._parseMFCosts(def?.cost || 1);
      if (costs.length === 1) {
        this._feMFAdd(kind, id, costs[0]);
      } else {
        const costSel = $(`#fe-${kind}-cost-val`);
        if (costSel) costSel.innerHTML = costs.map(v => `<option value="${v}">${v} pt${v !== 1 ? 's' : ''}</option>`).join('');
        if (panel) panel.style.display = 'flex';
        const addBtn = $(`#fe-${kind}-add-btn`);
        if (addBtn) {
          if (addBtn._addHandler) addBtn.removeEventListener('click', addBtn._addHandler);
          const handler = () => {
            const cost = parseInt($(`#fe-${kind}-cost-val`)?.value || costs[0]);
            this._feMFAdd(kind, id, cost);
          };
          addBtn._addHandler = handler;
          addBtn.addEventListener('click', handler);
        }
      }
    });
  },

  // ── Event listeners ────────────────────────────────────────────────────────
  _attachListeners() {
    const el = $('#free-edit-content');
    if (!el) return;
    const c = this.char;

    // Dot clicks (event delegation)
    el.addEventListener('click', e => {
      const dot = e.target.closest('.dot');
      if (!dot || !dot.closest('.fe-dots')) return;
      const dotsEl = dot.closest('.fe-dots');
      const field  = dotsEl.dataset.feField;
      const subkey = dotsEl.dataset.feSub || null;
      const val    = parseInt(dot.dataset.val);
      const max    = dotsEl.querySelectorAll('.dot').length;
      if (!field) return;

      let newVal;
      if (subkey) {
        if (!c[field]) c[field] = {};
        const cur = c[field][subkey] || 0;
        newVal = cur === val ? Math.max(0, val - 1) : Math.min(max, val);
        c[field][subkey] = newVal;
        this._refreshDots(dotsEl, newVal);
      } else {
        const cur    = c[field] || 0;
        const minVal = ['arete','willpower'].includes(field) ? 1 : 0;
        newVal = cur === val ? Math.max(minVal, val - 1) : Math.min(max, val);
        c[field] = newVal;
        this._refreshDots(dotsEl, newVal);
      }

      // Refresh specialty row visibility for this trait, if it has one.
      const group = dotsEl.closest('.fe-trait-group');
      if (group) {
        const specRow = group.querySelector('.fe-spec-row');
        if (specRow) {
          const specId = specRow.dataset.feSpecId;
          const curSpec = (c.specialties || {})[specId] || '';
          specRow.style.display = (newVal >= 4 || !!curSpec) ? '' : 'none';
        }
      }
    });

    // Text inputs
    el.addEventListener('input', e => {
      const inp = e.target;
      if (inp.classList.contains('fe-spec-input') && inp.dataset.feSpec) {
        if (!c.specialties) c.specialties = {};
        const v = inp.value.trim();
        if (v) c.specialties[inp.dataset.feSpec] = v;
        else delete c.specialties[inp.dataset.feSpec];
        return;
      }
      if (inp.classList.contains('fe-input') && inp.dataset.feField) {
        c[inp.dataset.feField] = inp.value;
        if (inp.classList.contains('fe-choice-custom')) inp.dataset.customVal = inp.value;
      }
      if (inp.classList.contains('fe-textarea') && inp.dataset.feField) {
        c[inp.dataset.feField] = inp.value;
      }
      if (inp.classList.contains('fe-number') && inp.dataset.feField) {
        c[inp.dataset.feField] = parseInt(inp.value) || 0;
      }
    });

    // <select> fires 'input' in current browsers but 'change' everywhere, so the
    // dropdowns added by _select() are bound here rather than relying on 'input'.
    el.addEventListener('change', e => {
      const sel = e.target;
      // Dropdown + Custom… pairs (_choice): the select picks, the text box holds
      // the value that is saved.
      if (sel.classList?.contains('fe-choice-select')) {
        const field = sel.dataset.feChoiceFor;
        const wrap  = sel.closest('.fe-choice');
        const box   = wrap?.querySelector('.fe-choice-custom');
        if (!box) return;
        const prev = c[field];
        if (sel.value === '__custom__') {
          wrap.classList.add('is-custom');
          box.hidden = false;
          box.value = box.dataset.customVal || '';
          c[field] = box.value;
          box.focus();
        } else {
          wrap.classList.remove('is-custom');
          box.hidden = true;
          box.value = sel.value;
          c[field] = sel.value;
        }
        // Affiliation decides the Tradition list, labels, the Fallen fields
        // and Technocratic Sphere names: redraw, keeping the place.
        if (field === 'affiliation') {
          // A Tradition picked from the old list means nothing under the new
          // affiliation; a custom one is the player's own words, so it stays.
          const norm = v => String(v || '').trim().toLowerCase();
          if (c.tradition && this._traditionOptions(prev).some(([v]) => norm(v) === norm(c.tradition))) c.tradition = '';
          const y = window.scrollY;
          this._render();
          window.scrollTo(0, y);
          $('#fe-choice-affiliation')?.focus({ preventScroll: true });
        }
        return;
      }
      if (sel.tagName !== 'SELECT' || !sel.dataset.feField) return;
      const field = sel.dataset.feField;
      c[field] = field === 'pact_rating' ? (parseInt(sel.value, 10) || 0) : sel.value;
      // Only a Barabbus has a prior faction; clearing the origin clears it too.
      if (field === 'nephandi_origin') {
        if (sel.value !== 'barabbi') { c.nephandi_prior_faction = ''; c.nephandi_prior_affiliation = ''; }
        this._render();
      }
      if (field === 'nephandi_prior_faction') {
        const group = Object.entries(NEPHANDI_PRIOR_GROUPS).find(([, n]) => n.includes(sel.value));
        c.nephandi_prior_affiliation = group ? group[0] : '';
      }
    });

    FreeEditExtras.attach(el, this);
    if (this.char.character_type === 'sorcerer') SorcererUI.attachFreeEdit(el, this);

    // Reprice after every change. These listeners are attached last and the
    // work is deferred a task, so the handlers above have finished writing to
    // this.char before the sheet is read back.
    if (this._isFreeBuild()) {
      const reprice = () => setTimeout(() => this._updateXpMeter(), 0);
      ['click', 'input', 'change'].forEach(evt => el.addEventListener(evt, reprice));
      reprice();
    }

    // Bottom buttons
    $('#fe-cancel-btn-bottom')?.addEventListener('click', () => this._cancel());
    $('#fe-save-btn-bottom')?.addEventListener('click', () => this._save());

    // Merits & Flaws — remove (delegated) + adder listeners
    el.addEventListener('click', e => {
      const btn = e.target.closest('.fe-mf-remove');
      if (!btn || btn.classList.contains('fe-res-remove')) return;
      e.stopPropagation();
      const idx = btn.dataset.idx !== undefined && btn.dataset.idx !== '' ? parseInt(btn.dataset.idx) : null;
      this._feMFRemove(btn.dataset.kind, btn.dataset.id, idx);
    });
    this._attachMFAdderListeners('merit');
    this._attachMFAdderListeners('flaw');

    // Resonance — name input, flavor select, dot rating, remove, add
    const resListEl = $('#fe-resonance-list');
    if (resListEl) {
      resListEl.addEventListener('input', e => {
        const nameInp = e.target.closest('.fe-res-name');
        if (nameInp) {
          const idx = parseInt(nameInp.dataset.feResIdx);
          if (c.resonance?.[idx]) c.resonance[idx].description = nameInp.value;
        }
      });
      resListEl.addEventListener('change', e => {
        const flavorSel = e.target.closest('.fe-res-flavor');
        if (flavorSel) {
          const idx = parseInt(flavorSel.dataset.feResIdx);
          if (c.resonance?.[idx]) c.resonance[idx].flavor = flavorSel.value;
        }
      });
      resListEl.addEventListener('click', e => {
        const dot = e.target.closest('.fe-res-dots .dot');
        if (dot) {
          const idx = parseInt(dot.dataset.feResIdx);
          const val = parseInt(dot.dataset.val);
          if (!c.resonance?.[idx]) return;
          const cur = c.resonance[idx].rating || 1;
          c.resonance[idx].rating = cur === val ? Math.max(1, val - 1) : val;
          const dotsEl = dot.closest('.fe-res-dots');
          dotsEl.querySelectorAll('.dot').forEach(d =>
            d.classList.toggle('filled', parseInt(d.dataset.val) <= c.resonance[idx].rating)
          );
          return;
        }
        const rm = e.target.closest('.fe-res-remove');
        if (rm) {
          const idx = parseInt(rm.dataset.feResIdx);
          c.resonance.splice(idx, 1);
          this._feResonanceRefresh();
        }
      });
    }
    $('#fe-add-resonance')?.addEventListener('click', () => {
      if (!Array.isArray(c.resonance)) c.resonance = [];
      c.resonance.push({ description: '', flavor: '', rating: 1 });
      this._feResonanceRefresh();
    });

    // Chronicle join
    el.querySelector('.fe-join-chronicle-btn')?.addEventListener('click', async () => {
      const inp    = el.querySelector('.fe-join-code-input');
      const status = el.querySelector('.fe-join-status');
      const code   = (inp?.value || '').trim().toUpperCase();
      if (!code) { status.textContent = 'Enter a join code.'; status.className = 'fe-join-status fe-join-err'; return; }
      status.textContent = 'Checking…'; status.className = 'fe-join-status';
      try {
        const r = await fetch(`/api/chronicles/join/${encodeURIComponent(code)}`);
        if (!r.ok) { const d = await r.json(); throw new Error(d.error || 'Invalid code'); }
        const chronicle = await r.json();
        // Link directly via PUT
        const upd = await fetch(`/api/characters/${c.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ join_code: code }),
        });
        if (!upd.ok) throw new Error((await upd.json()).error || 'Failed to join');
        toast(`Joined ${chronicle.name}!`);
        Worlds.noteJoined(await upd.json().catch(() => null));
        App.viewCharacter(App.currentCharId);
      } catch (err) {
        status.textContent = err.message;
        status.className = 'fe-join-status fe-join-err';
      }
    });

    // Chronicle leave
    el.querySelector('.fe-leave-chronicle-btn')?.addEventListener('click', async () => {
      if (!confirm('Remove this character from the Chronicle?')) return;
      try {
        const r = await fetch(`/api/characters/${c.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ join_code: '' }),
        });
        if (!r.ok) throw new Error((await r.json()).error || 'Failed');
        toast('Left chronicle.');
        App.viewCharacter(App.currentCharId);
      } catch (err) { toast(err.message, 'error'); }
    });
  },

  _refreshDots(dotsEl, val) {
    dotsEl.querySelectorAll('.dot').forEach(d => {
      d.classList.toggle('filled', parseInt(d.dataset.val) <= val);
    });
  },

  // ── Navigation ─────────────────────────────────────────────────────────────
  _cancel() { this._back(); },

  // ── Save / Submit ──────────────────────────────────────────────────────────
  async _save() {
    if (this._direct) {   // it has been saving itself: make sure of the last change, then leave
      if (await this.flush()) this._back();
      else toast(this._state === 'name' ? 'Give them a name first.' : `Not saved: ${this._saveError}`, 'error');
      return;
    }
    const saveBtn  = $('#fe-save-btn');
    const saveBtn2 = $('#fe-save-btn-bottom');
    [saveBtn, saveBtn2].forEach(b => { if (b) b.disabled = true; });

    // Only what changed is sent, so approving it later doesn't undo anything
    // that happened on the sheet meanwhile
    const keys = this._changed();
    if (!keys.length) {
      toast('Nothing has changed yet.', 'error');
      [saveBtn, saveBtn2].forEach(b => { if (b) b.disabled = false; });
      return;
    }
    const proposed = { name: this.char.name, ...Object.fromEntries(keys.map(k => [k, this.char[k]])) };
    const reason = ($('#fe-reason')?.value || '').trim();
    try {
      const res = await fetch(`/api/characters/${this.char.id}/edit-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proposed, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');

      if (data.applied) {
        toast('Character saved successfully.');
      } else {
        toast('Changes submitted — awaiting Storyteller approval.');
      }
      this._back();
    } catch (err) {
      toast(err.message || 'Save failed', 'error');
      [saveBtn, saveBtn2].forEach(b => { if (b) b.disabled = false; });
    }
  },

  // ── ST: approve/reject a pending edit ─────────────────────────────────────
  async stApprove(editId, chronicleId) {
    try {
      const r = await fetch(`/api/chronicles/${chronicleId}/pending-edits/${editId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      });
      if (!r.ok) throw new Error((await r.json()).error || 'Failed');
      toast('Character edits approved and applied.');
      // Re-load the character sheet
      App.viewMemberCharacter(chronicleId, Sheet.char?.id || App.currentCharId);
    } catch (err) { toast(err.message, 'error'); }
  },

  async stReject(editId, chronicleId) {
    App.showModal('Reject Character Edits', `
      <p style="margin-bottom:0.75rem;color:var(--text-mid)">Optionally provide a reason for the player:</p>
      <textarea id="modal-reject-note" class="fe-textarea" rows="3" placeholder="Reason for rejection…"></textarea>`,
      async () => {
        const note = $('#modal-reject-note')?.value || '';
        try {
          const r = await fetch(`/api/chronicles/${chronicleId}/pending-edits/${editId}/review`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reject', reviewer_note: note }),
          });
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          toast('Character edits rejected.');
          App.closeModal();
          App.viewMemberCharacter(chronicleId, Sheet.char?.id || App.currentCharId);
        } catch (err) { toast(err.message, 'error'); }
      },
      'Reject Edits'
    );
  },
};

/* ═══════════════════════════════════════════════════════════════
   SETTINGS
   ═══════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════
   OBSIDIAN EXPORT
   ═══════════════════════════════════════════════════════════════ */
const Obsidian = {

  // ── LocalStorage config ──────────────────────────────────────────────────
  _vault()       { return localStorage.getItem('obsidian_vault') || ''; },
  _charFolder()  { return localStorage.getItem('obsidian_char_folder')  || 'M20/Characters'; },
  _chronFolder() { return localStorage.getItem('obsidian_chron_folder') || 'M20/Chronicles'; },

  // Sanitise a string for use as an Obsidian filename
  _safeName(name) {
    return (name || 'Untitled').replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim();
  },

  // Unicode dot track: ●●●○○
  _dots(v, max = 5) {
    v = Math.max(0, Math.min(v || 0, max));
    return '●'.repeat(v) + '○'.repeat(max - v);
  },

  // Escape pipe chars and newlines so they don't break Markdown tables
  _cell(s) {
    return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  },

  // Trigger a file download in the browser
  _download(content, filename) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 300);
  },

  // Fire the obsidian://new URI to create/open the note in a running vault
  _openInObsidian(vault, filePath, content) {
    const uri = `obsidian://new?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(filePath)}&content=${encodeURIComponent(content)}`;
    const a   = Object.assign(document.createElement('a'), { href: uri });
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  // ── Public: export a character ───────────────────────────────────────────
  async exportChar(char) {
    if (!char) return;
    // Try to fetch a share link so we can embed it in the note
    let shareUrl = null;
    if (char.id) {
      try {
        const r = await fetch(`/api/share/${char.id}`, { method: 'POST' });
        if (r.ok) { const { token } = await r.json(); shareUrl = `${window.location.origin}/s/${token}`; }
      } catch {}
    }
    const md       = this._charMd(char, shareUrl);
    const filename = this._safeName(char.name) + '.md';
    this._download(md, filename);
    const vault = this._vault();
    if (vault) {
      this._openInObsidian(vault, this._charFolder() + '/' + this._safeName(char.name), md);
      toast('Exported — opening in Obsidian…');
    } else {
      toast('Markdown downloaded. Set your vault name in Settings for direct export.');
    }
  },

  // ── Public: export a chronicle ───────────────────────────────────────────
  async exportChronicle(data) {
    if (!data) return;
    const md       = this._chronicleMd(data);
    const filename = this._safeName(data.name) + '.md';
    this._download(md, filename);
    const vault = this._vault();
    if (vault) {
      this._openInObsidian(vault, this._chronFolder() + '/' + this._safeName(data.name), md);
      toast('Exported — opening in Obsidian…');
    } else {
      toast('Markdown downloaded. Set your vault name in Settings for direct export.');
    }
  },

  // ── Character markdown ───────────────────────────────────────────────────
  _charMd(char, shareUrl) {
    if (VampireSheet.is(char)) return VampireSheet.markdown(char, shareUrl, { dots: (v, max = 5) => this._dots(v, max), cell: t => this._cell(t) });
    const d   = (v, max = 5) => this._dots(v, max);
    const e   = (s) => this._cell(s);
    const aff = char.affiliation || '';
    const trad =
      aff === 'Traditions'  ? (char.tradition || '') :
      aff === 'Technocracy' ? (char.faction   || '') :
      (char.faction || '');
    const affDisplay = char.character_type === 'sorcerer' ? charAffiliationLabel(char) : (trad || aff || '—');

    const freeBuildMd = (char.build_mode === 'free' && typeof BuildXP !== 'undefined')
      ? BuildXP.compute(char, { freebies: char.build_freebies !== 0 }) : null;
    const isFallenMd = char.affiliation === 'Nephandi';
    const fallenOriginMd = isFallenMd && typeof FALLEN !== 'undefined'
      ? FALLEN.originById(char.nephandi_origin) : null;
    const fallenEssenceMd = isFallenMd && typeof FALLEN !== 'undefined'
      ? FALLEN.essenceForM20(char.essence) : null;

    // ── YAML frontmatter (Dataview-compatible) ──────────────────────────────
    const fmLines = [
      '---',
      `name: "${e(char.name)}"`,
      char.player    && `player: "${e(char.player)}"`,
      char.chronicle && `chronicle: "${e(char.chronicle)}"`,
      char.concept   && `concept: "${e(char.concept)}"`,
      char.gender    && `gender: "${e(char.gender)}"`,
      char.pronouns  && `pronouns: "${e(char.pronouns)}"`,
      aff            && `affiliation: "${e(aff)}"`,
      trad           && `tradition: "${e(trad)}"`,
      char.essence   && `essence: "${e(char.essence)}"`,
      char.nature    && `nature: "${e(char.nature)}"`,
      char.demeanor  && `demeanor: "${e(char.demeanor)}"`,
      `arete: ${char.arete || 1}`,
      `willpower: ${char.willpower || 5}`,
      `quintessence: ${char.quintessence || 0}`,
      `paradox: ${char.paradox || 0}`,
      char.affinity_sphere && `affinity_sphere: "${char.affinity_sphere}"`,
      hasDualAffiliation(char) && char.affinity_sphere_2 && `affinity_sphere_2: "${char.affinity_sphere_2}"`,
      // The Fallen (Book of the Fallen). The sect is already in `tradition`.
      isFallenMd && `nephandi_origin: "${e(fallenOriginMd?.name || char.nephandi_origin)}"`,
      isFallenMd && char.nephandi_prior_faction && `nephandi_prior_faction: "${e(char.nephandi_prior_faction)}"`,
      isFallenMd && fallenEssenceMd && `abyssal_essence: "${e(fallenEssenceMd.name)}"`,
      isFallenMd && char.pact_rating > 0 && `pact_rating: ${char.pact_rating}`,
      freeBuildMd    && `build_mode: "free"`,
      freeBuildMd    && `build_xp: ${freeBuildMd.total}`,
      freeBuildMd    && `build_freebies: ${freeBuildMd.mode === 'freebies'}`,
      char.id        && `character_id: ${char.id}`,
      shareUrl       && `share_url: "${shareUrl}"`,
      `tags: [mage, m20, character${isFallenMd ? ', nephandi, fallen' : ''}${freeBuildMd ? ', free-build' : ''}]`,
      '---',
    ].filter(Boolean);
    let md = fmLines.join('\n') + '\n\n';

    // ── Header ──────────────────────────────────────────────────────────────
    md += `# ${char.name}\n\n`;
    md += `| Player | Chronicle | Concept |\n`;
    md += `| :----- | :-------- | :------ |\n`;
    md += `| ${e(char.player || '—')} | ${e(char.chronicle || '—')} | ${e(char.concept || '—')} |\n\n`;
    md += `| Affiliation | ${isFallenMd ? 'Abyssal Essence' : 'Essence'} | Nature / Demeanor |\n`;
    md += `| :---------- | :------ | :---------------- |\n`;
    md += `| ${e(affDisplay)} | ${e(fallenEssenceMd ? `${fallenEssenceMd.name} (${char.essence})` : (char.essence || '—'))} | ${e(char.nature || '—')} / ${e(char.demeanor || '—')} |\n\n`;
    if (isFallenMd) {
      md += `| The Fall | ${char.nephandi_prior_faction ? 'Fell from' : 'Sect'} | ${char.pact_rating > 0 ? 'Infernal Pact' : 'Path'} |\n`;
      md += `| :------- | :-------- | :------------ |\n`;
      md += `| ${e(fallenOriginMd?.name || '—')} | ${e(char.nephandi_prior_faction || char.tradition || '—')} | ${char.pact_rating > 0 ? `${char.pact_rating} — ${e(FALLEN.pactLevel(char.pact_rating)?.name || '')}` : 'The Fallen'} |\n\n`;
    }
    md += '---\n\n';

    // ── Attributes ──────────────────────────────────────────────────────────
    const specs = char.specialties || {};
    const attrSpec = (id) => specs[id] ? ` *(${e(specs[id])})*` : '';
    md += '## Attributes\n\n';
    md += `| Physical | | Social | | Mental | |\n`;
    md += `| :------- | :- | :----- | :- | :----- | :- |\n`;
    [
      ['Strength','strength','Charisma','charisma','Perception','perception'],
      ['Dexterity','dexterity','Manipulation','manipulation','Intelligence','intelligence'],
      ['Stamina','stamina','Appearance','appearance','Wits','wits'],
    ].forEach(([pn,pk,sn,sk,mn,mk]) => {
      md += `| ${pn}${attrSpec(pk)} | ${d(char[pk]||1)} | ${sn}${attrSpec(sk)} | ${d(char[sk]||1)} | ${mn}${attrSpec(mk)} | ${d(char[mk]||1)} |\n`;
    });
    md += '\n---\n\n';

    // ── Abilities ────────────────────────────────────────────────────────────
    md += '## Abilities\n\n';
    md += `| Talent | | Skill | | Knowledge | |\n`;
    md += `| :----- | :- | :---- | :- | :-------- | :- |\n`;
    const customNames = char.custom_ability_names || {};
    const aName = (def) => e(customNames[def.id] || def.name);
    const aSpec = (id) => specs[id] ? ` *(${e(specs[id])})*` : '';
    const tList = M20.TALENTS, sList = M20.SKILLS, kList = M20.KNOWLEDGES;
    for (let i = 0; i < Math.max(tList.length, sList.length, kList.length); i++) {
      const t = tList[i], s = sList[i], k = kList[i];
      const tv = t ? ((char.talents  || {})[t.id] || 0) : null;
      const sv = s ? ((char.skills   || {})[s.id] || 0) : null;
      const kv = k ? ((char.knowledges||{})[k.id] || 0) : null;
      const tl = t ? aName(t) + aSpec(t.id) : '';
      const sl = s ? aName(s) + aSpec(s.id) : '';
      const kl = k ? aName(k) + aSpec(k.id) : '';
      md += `| ${tl} | ${tv !== null ? d(tv) : ''} | ${sl} | ${sv !== null ? d(sv) : ''} | ${kl} | ${kv !== null ? d(kv) : ''} |\n`;
    }

    // Secondary abilities with non-zero values
    const secAbils = [
      ...M20.SECONDARY_TALENTS.map(a => ({ ...a, grp: 'talents' })),
      ...M20.SECONDARY_SKILLS.map(a => ({ ...a, grp: 'skills' })),
      ...M20.SECONDARY_KNOWLEDGES.map(a => ({ ...a, grp: 'knowledges' })),
    ].filter(a => ((char[a.grp] || {})[a.id] || 0) > 0);
    if (secAbils.length) {
      md += '\n**Secondary Abilities**\n\n';
      secAbils.forEach(a => {
        const v  = (char[a.grp] || {})[a.id] || 0;
        const sp = specs[a.id] ? ` *(${e(specs[a.id])})*` : '';
        md += `- ${e(customNames[a.id] || a.name)}${sp} ${d(v)}\n`;
      });
    }
    md += '\n---\n\n';

    // ── Spheres (Numina for Sorcerers) ──────────────────────────────────────
    if (char.character_type === 'sorcerer') {
      md += SorcererUI.markdownNumina(char, e, d);
    } else {
    md += '## Spheres\n\n';
    md += `| Sphere | | Sphere | | Sphere | |\n`;
    md += `| :----- | :- | :----- | :- | :----- | :- |\n`;
    const affinityId = (char.affinity_sphere || '').toLowerCase();
    const sphList = M20.SPHERES;
    for (let i = 0; i < sphList.length; i += 3) {
      const cols = [];
      for (let j = 0; j < 3; j++) {
        const s = sphList[i + j];
        if (s) {
          const v    = (char.spheres || {})[s.id] || 0;
          const mark = isAffinitySphere(char, s.id) ? ' ✦' : '';
          cols.push(e(sphereDisplayName(s, char)) + mark, d(v));
        } else {
          cols.push('', '');
        }
      }
      md += `| ${cols.join(' | ')} |\n`;
    }
    md += '\n---\n\n';
    }

    // ── Advantages ───────────────────────────────────────────────────────────
    md += '## Advantages\n\n';

    // Backgrounds
    const bgEntries = Object.entries(char.backgrounds || {}).filter(([k, v]) => v > 0 && k !== 'wonder');
    const wonders   = (char.wonders || []).filter(w => w.name);
    if (bgEntries.length || wonders.length) {
      md += '### Backgrounds\n\n';
      bgEntries.forEach(([id, val]) => {
        const bg     = M20.BACKGROUNDS.find(b => b.id === id);
        const bgName = bg ? bgDisplayName(bg, aff) : id.replace(/_/g,' ').replace(/\b\w/g, c => c.toUpperCase());
        md += `- ${bgName} ${d(val)}\n`;
      });
      wonders.forEach(w => md += `- Wonder: ${e(w.name)} (${w.background_cost || '?'} pts)\n`);
      md += '\n';
    }

    // Merits & Flaws
    const meritEntries = Object.entries(char.merits || {}).filter(([, v]) => v);
    const flawEntries  = Object.entries(char.flaws  || {}).filter(([, v]) => v);
    if (meritEntries.length || flawEntries.length) {
      md += '### Merits & Flaws\n\n';
      if (meritEntries.length) {
        md += '**Merits:**\n';
        meritEntries.forEach(([id, val]) => {
          const instances = Array.isArray(val) ? val : [val];
          instances.forEach((cost, idx) => {
            let name = WorldRules.name(char, 'merit', id);
            if (id === 'language') { const lang = (char.merit_labels || {})['language:' + idx]; if (lang) name = `Language (${lang})`; }
            md += `- ${name} (${cost})\n`;
          });
        });
      }
      if (flawEntries.length) {
        md += '\n**Flaws:**\n';
        flawEntries.forEach(([id, val]) => {
          md += `- ${WorldRules.name(char, 'flaw', id)} (${val})\n`;
        });
      }
      md += '\n';
    }
    md += '---\n\n';

    // ── Core Stats ───────────────────────────────────────────────────────────
    md += '## Core Stats\n\n';
    if (char.character_type === 'sorcerer') {
      md += `| Willpower | Quintessence |\n| :-------- | :----------- |\n| ${d(char.willpower||5, 10)} | ${SorcererUI.canStoreQuintessence(char) ? (char.quintessence||0) : '—'} |\n\n`;
    } else {
    md += `| Arete | Willpower | Quintessence | Paradox |\n`;
    md += `| :---- | :-------- | :----------- | :------ |\n`;
    md += `| ${d(char.arete||1)} | ${d(char.willpower||5, 10)} | ${char.quintessence||0} | ${char.paradox||0} |\n\n`;
    }
    md += '---\n\n';

    // ── Magical Focus ────────────────────────────────────────────────────────
    const _practices = char.practices && char.practices.length ? char.practices : (char.practice ? [char.practice] : []);
    if (char.paradigm || _practices.length || (char.instruments || []).length) {
      md += '## Magical Focus\n\n';
      if (char.paradigm)       md += `**Paradigm:** ${e(char.paradigm)}\n\n`;
      if (_practices.length)   md += `**Practice:** ${_practices.map(p => e(p)).join(', ')}\n\n`;
      if ((char.instruments||[]).length) md += `**Instruments:** ${char.instruments.map(i => e(i)).join(', ')}\n\n`;
      md += '---\n\n';
    }

    // ── Resonance ────────────────────────────────────────────────────────────
    const resonance = (char.resonance || []).filter(r => r.name);
    if (resonance.length) {
      md += '## Resonance\n\n';
      resonance.forEach(r => {
        const emotion = r.emotion ? ` — *${e(r.emotion)}*` : '';
        md += `- ${e(r.name)} ${d(r.intensity||1)}${emotion}\n`;
      });
      md += '\n---\n\n';
    }

    // ── Description & Notes ──────────────────────────────────────────────────
    const who = [char.gender, char.pronouns].filter(Boolean).join(' · ');
    if (who)             { md += `**Gender / pronouns:** ${who}\n\n`; }
    if (char.motivation) { md += `## Motivation\n\n${char.motivation}\n\n`; }
    if (char.description) { md += `## Description\n\n${char.description}\n\n---\n\n`; }
    if (char.notes)        { md += `## Notes\n\n${char.notes}\n\n---\n\n`; }

    // ── Footer ───────────────────────────────────────────────────────────────
    const origin = window.location.origin;
    md += shareUrl
      ? `*Exported from [Chantry](${origin}) · [View Sheet](${shareUrl})*\n`
      : `*Exported from [Chantry](${origin})*\n`;
    return md;
  },

  // ── Chronicle markdown ───────────────────────────────────────────────────
  _chronicleMd(data) {
    const e = (s) => this._cell(s);

    // ── YAML frontmatter ────────────────────────────────────────────────────
    const fmLines = [
      '---',
      `name: "${e(data.name)}"`,
      data.setting      && `setting: "${e(data.setting)}"`,
      data.year         && `year: "${e(data.year)}"`,
      data.themes       && `themes: "${e(data.themes)}"`,
      data.next_session && `next_session: "${data.next_session}"`,
      `member_count: ${(data.members || []).length}`,
      data.id           && `chronicle_id: ${data.id}`,
      `status: "${data.is_active !== 0 ? 'active' : 'inactive'}"`,
      `tags: [mage, m20, chronicle]`,
      '---',
    ].filter(Boolean);
    let md = fmLines.join('\n') + '\n\n';

    // ── Header ──────────────────────────────────────────────────────────────
    md += `# ${data.name}\n\n`;

    if (data.setting || data.year || data.themes) {
      md += `| Setting | Year | Themes |\n`;
      md += `| :------ | :--- | :----- |\n`;
      md += `| ${e(data.setting || '—')} | ${e(data.year || '—')} | ${e(data.themes || '—')} |\n\n`;
    }

    if (data.next_session) {
      const dateStr = new Date(data.next_session + 'T00:00:00').toLocaleDateString(undefined, {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
      });
      md += `**Next Session:** ${dateStr}\n\n`;
    }

    if (data.notes) { md += `## Description\n\n${data.notes}\n\n`; }

    md += '---\n\n';

    // ── Members ──────────────────────────────────────────────────────────────
    const members = data.members || [];
    md += `## Members (${members.length})\n\n`;
    if (!members.length) {
      md += '*No characters have joined yet.*\n\n';
    } else {
      members.forEach(m => {
        const trad  = charAffiliationLabel(m);
        const link  = `[[${this._safeName(m.name)}]]`;
        const owner = m.owner_username ? ` · Player: ${e(m.owner_username)}` : '';
        md += `- ${link} — ${e(trad)} · Arete ${m.arete || 1}${owner}\n`;
      });
      md += '\n';
    }

    md += '---\n\n';
    md += `*Exported from [Chantry](${window.location.origin})*\n`;
    return md;
  },

};

/* ═══════════════════════════════════════════════════════════════ */

const Settings = {

  async show() {
    App.showPage('settings');
    $$('.nav-btn').forEach(b => b.classList.remove('active'));
    $('#settings-content').innerHTML = `<div class="chronicle-loading">Loading…</div>`;
    try {
      const r = await fetch('/api/settings');
      if (!r.ok) throw new Error();
      const data = await r.json();
      $('#settings-content').innerHTML = this._html(data);
      this._attachListeners(data);
      Transfers.wireCopy($('#settings-content'));
    } catch {
      $('#settings-content').innerHTML = `<p class="error-msg">Failed to load settings.</p>`;
    }
  },

  _html(data) {
    // Build timezone options from the browser's built-in IANA list
    const allTz = (typeof Intl.supportedValuesOf === 'function')
      ? Intl.supportedValuesOf('timeZone')
      : ['UTC','America/New_York','America/Chicago','America/Denver','America/Los_Angeles',
         'America/Vancouver','America/Toronto','Europe/London','Europe/Paris','Europe/Berlin',
         'Europe/Amsterdam','Asia/Tokyo','Asia/Shanghai','Asia/Kolkata','Australia/Sydney'];
    const tzOptions = allTz.map(tz =>
      `<option value="${tz}"${tz === (data.timezone || 'UTC') ? ' selected' : ''}>${tz.replace(/_/g,' ')}</option>`
    ).join('');

    return `
      <div class="settings-page">
        <h2 class="section-title">Account</h2>

        <!-- Account Overview -->
        <div class="settings-section">
          <h3 class="settings-section-title">Account Overview</h3>
          <div class="settings-stats">
            <div class="settings-stat">
              <span class="settings-stat-value">${data.character_count}</span>
              <span class="settings-stat-label">Characters</span>
            </div>
            <div class="settings-stat">
              <span class="settings-stat-value">${data.chronicle_count}</span>
              <span class="settings-stat-label">Chronicles</span>
            </div>
          </div>
          <p class="settings-hint" style="margin-top:0.75rem">
            Signed in as <strong style="color:var(--text-mid)">${escHtml(data.username)}</strong>
            &nbsp;·&nbsp; ${escHtml(data.email)}
          </p>
          ${data.role !== 'guest' ? Transfers.shareIdHTML(data.share_id, { hint: 'Give this to someone who wants to hand you a character or a chronicle, or add you as a Storyteller. It is not your username, and it doesn’t let anyone sign in.' }) : ''}
        </div>

        <!-- Appearance -->
        <div class="settings-section">
          <h3 class="settings-section-title">Appearance</h3>
          <p class="settings-hint">Dark is the Chantry by candlelight; Parchment is the printed page.</p>
          <div class="settings-theme-choice" role="radiogroup" aria-label="Theme">
            ${[['dark', 'Dark'], ['light', 'Parchment']].map(([v, l]) => `<button class="settings-theme-opt" role="radio" data-theme-opt="${v}"
              aria-checked="${(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark') === v}">${l}</button>`).join('')}
          </div>
        </div>

        <!-- Timezone -->
        <div class="settings-section">
          <h3 class="settings-section-title">Timezone</h3>
          <p class="settings-hint">Used to display session dates and times in your local timezone.</p>
          <div class="settings-row">
            <select id="settings-timezone" class="form-input settings-tz-select">${tzOptions}</select>
            <button class="btn-primary" id="btn-save-timezone">Save</button>
          </div>
        </div>

        ${PrismUI.settingsSectionHTML(data)}

        <div class="settings-section">
          <h3 class="settings-section-title">Wizard Darrell</h3>
          <p class="settings-hint">A wizard who slides in from the bottom-left corner of the screen when you hover there, with news and tips. Desktop only.</p>
          <div class="settings-row">
            <label class="chron-toggle-label"><input type="checkbox" id="settings-wizard-enabled" ${data.wizard_enabled === 0 ? '' : 'checked'} /> Show Wizard Darrell</label>
            <button class="btn-primary" id="btn-save-wizard">Save</button>
          </div>
        </div>

        ${this._discordSectionHTML(data)}

        <!-- Change Password -->
        <div class="settings-section">
          <h3 class="settings-section-title">${data.has_password === 0 ? 'Set a Password' : 'Change Password'}</h3>
          ${data.has_password === 0 ? '<p class="settings-hint">Your account was created with Discord, so it has no password yet. Set one to be able to sign in without Discord.</p>' : ''}
          <div class="settings-form">
            ${data.has_password === 0 ? '' : `<div class="form-group">
              <label class="form-label">Current Password</label>
              <input type="password" id="settings-current-pw" class="form-input" autocomplete="current-password" />
            </div>`}
            <div class="form-group">
              <label class="form-label">New Password <span class="form-hint">(min 6 characters)</span></label>
              <input type="password" id="settings-new-pw" class="form-input" autocomplete="new-password" />
            </div>
            <div class="form-group">
              <label class="form-label">Confirm New Password</label>
              <input type="password" id="settings-confirm-pw" class="form-input" autocomplete="new-password" />
            </div>
            <button class="btn-primary" id="btn-save-password">${data.has_password === 0 ? 'Set Password' : 'Update Password'}</button>
          </div>
        </div>

        <!-- Obsidian Integration -->
        <div class="settings-section">
          <h3 class="settings-section-title">Obsidian Integration</h3>
          <p class="settings-hint">Export characters and chronicles as Markdown notes directly into your Obsidian vault. Settings are stored in your browser.</p>
          <div class="settings-form">
            <div class="form-group">
              <label class="form-label">Vault Name</label>
              <input type="text" id="settings-obsidian-vault" class="form-input"
                placeholder="My Vault" value="${escHtml(localStorage.getItem('obsidian_vault') || '')}" autocomplete="off" />
              <span class="form-hint">Must match exactly as shown in Obsidian's title bar.</span>
            </div>
            <div class="form-group">
              <label class="form-label">Characters Folder <span class="form-hint">(within vault)</span></label>
              <input type="text" id="settings-obsidian-char-folder" class="form-input"
                placeholder="M20/Characters" value="${escHtml(localStorage.getItem('obsidian_char_folder') || '')}" autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label">Chronicles Folder <span class="form-hint">(within vault)</span></label>
              <input type="text" id="settings-obsidian-chron-folder" class="form-input"
                placeholder="M20/Chronicles" value="${escHtml(localStorage.getItem('obsidian_chron_folder') || '')}" autocomplete="off" />
            </div>
            <button class="btn-primary" id="btn-save-obsidian">Save</button>
          </div>
        </div>

        <!-- Danger Zone -->
        <div class="settings-section settings-danger-zone">
          <h3 class="settings-section-title settings-danger-title">Danger Zone</h3>
          <p class="settings-hint">Permanently deletes your account, all characters, all chronicles, and all notes. This cannot be undone.</p>
          <button class="btn-danger" id="btn-delete-account">Delete My Account</button>
        </div>
      </div>`;
  },

  _discordSectionHTML(data) {
    if (!data.discord_available && !data.discord_linked) return '';
    const linked = !!data.discord_linked;
    const avatar = linked && data.discord_avatar
      ? `<img class="settings-discord-avatar" src="https://cdn.discordapp.com/avatars/${encodeURIComponent(data.discord_id)}/${encodeURIComponent(data.discord_avatar)}.png?size=64" alt="" width="32" height="32" />` : '';
    return `
        <div class="settings-section" id="settings-discord">
          <h3 class="settings-section-title">Discord</h3>
          ${linked
            ? `<p class="settings-hint">Linked to Discord. You can sign in with it from the sign-in page.</p>
               <div class="settings-row" style="align-items:center;gap:0.6rem">
                 ${avatar}<strong>${escHtml(data.discord_username || 'Discord user')}</strong>
                 <button class="btn-ghost" id="btn-unlink-discord" ${data.has_password === 0 ? 'disabled title="Set a password first"' : ''}>Unlink</button>
               </div>
               ${data.has_password === 0 ? '<p class="settings-hint" style="margin-top:0.5rem">Set a password below before unlinking, otherwise you would be locked out.</p>' : ''}`
            : `<p class="settings-hint">Link your Discord account to sign in with it, and for upcoming Discord features.</p>
               <button class="btn-discord btn-discord-inline" id="btn-link-discord">Link Discord</button>`}
        </div>`;
  },

  _attachListeners(data) {
    $$('[data-theme-opt]').forEach(b => b.addEventListener('click', () => {
      const t = b.dataset.themeOpt;
      App.applyTheme(t);
      UiPrefs.set('theme', t);
      $$('[data-theme-opt]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    }));
    $('#btn-link-discord')?.addEventListener('click', () => { window.location.href = '/api/auth/discord/start?mode=link'; });
    $('#btn-unlink-discord')?.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/settings/discord', { method: 'DELETE' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Failed to unlink Discord.');
        toast('Discord unlinked.');
        Settings.show();
      } catch (e) { toast(e.message, 'error'); }
    });

    // ── Save timezone ────────────────────────────────────────────────────────
    $('#btn-save-timezone')?.addEventListener('click', async () => {
      const tz = $('#settings-timezone')?.value;
      try {
        const r = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ timezone: tz }),
        });
        if (!r.ok) throw new Error();
        // Update in-memory user so formatDate/formatDateTime pick up the new tz immediately
        if (App.currentUser) App.currentUser.timezone = tz;
        toast('Timezone saved.');
      } catch { toast('Failed to save timezone.', 'error'); }
    });

    PrismUI.attachSettings();

    // ── Wizard Darrell ───────────────────────────────────────────────────────
    $('#btn-save-wizard')?.addEventListener('click', async () => {
      const on = !!$('#settings-wizard-enabled')?.checked;
      try {
        const r = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wizard_enabled: on }),
        });
        if (!r.ok) throw new Error();
        if (App.currentUser) App.currentUser.wizard_enabled = on ? 1 : 0;
        window.WizardEgg?.refresh();
        toast(on ? 'Wizard Darrell is on.' : 'Wizard Darrell is off.');
      } catch { toast('Failed to save.', 'error'); }
    });

    // ── Obsidian settings ────────────────────────────────────────────────────
    $('#btn-save-obsidian')?.addEventListener('click', () => {
      const vault      = ($('#settings-obsidian-vault')?.value      || '').trim();
      const charFolder = ($('#settings-obsidian-char-folder')?.value || '').trim();
      const chronFolder= ($('#settings-obsidian-chron-folder')?.value|| '').trim();
      vault       ? localStorage.setItem('obsidian_vault',        vault)       : localStorage.removeItem('obsidian_vault');
      charFolder  ? localStorage.setItem('obsidian_char_folder',  charFolder)  : localStorage.removeItem('obsidian_char_folder');
      chronFolder ? localStorage.setItem('obsidian_chron_folder', chronFolder) : localStorage.removeItem('obsidian_chron_folder');
      toast('Obsidian settings saved.');
    });

    // ── Change password ──────────────────────────────────────────────────────
    $('#btn-save-password')?.addEventListener('click', async () => {
      const current = $('#settings-current-pw')?.value;
      const next    = $('#settings-new-pw')?.value;
      const confirm = $('#settings-confirm-pw')?.value;
      const needsCurrent = !!$('#settings-current-pw');
      if ((needsCurrent && !current) || !next || !confirm) { toast('Please fill in all password fields.', 'error'); return; }
      if (next !== confirm) { toast('New passwords do not match.', 'error'); return; }
      if (next.length < 6)  { toast('New password must be at least 6 characters.', 'error'); return; }
      const btn = $('#btn-save-password');
      if (btn) btn.disabled = true;
      try {
        const r = await fetch('/api/settings/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: current, new_password: next }),
        });
        const json = await r.json();
        if (!r.ok) { toast(json.error || 'Failed to update password.', 'error'); return; }
        toast('Password updated successfully.');
        if (!needsCurrent) { Settings.show(); return; }
        ['settings-current-pw','settings-new-pw','settings-confirm-pw'].forEach(id => {
          const el = $(`#${id}`);
          if (el) el.value = '';
        });
      } catch { toast('Failed to update password.', 'error'); }
      finally { if (btn) btn.disabled = false; }
    });

    // ── Delete account ───────────────────────────────────────────────────────
    $('#btn-delete-account')?.addEventListener('click', () => {
      const username = App.currentUser?.username || '';
      $('#modal-title').textContent = 'Delete Account';
      $('#modal-body').innerHTML = `
        <p>Permanently delete <strong style="color:var(--gold-mid)">${escHtml(username)}</strong>?</p>
        <ul style="margin:0.6rem 0 0.6rem 1.2rem;font-size:0.88rem;color:var(--text-dim);line-height:1.8">
          <li>All characters you own</li>
          <li>All chronicles you own and their notes</li>
          <li>Your account credentials</li>
        </ul>
        <p style="font-size:0.85rem;color:var(--text-dim)">This cannot be undone.</p>
        <p style="margin-top:0.75rem;font-size:0.85rem;color:var(--text-dim)">
          Type <strong style="color:var(--text-mid)">${escHtml(username)}</strong> to confirm:
        </p>
        <input type="text" id="modal-delete-account-input" class="form-input"
               placeholder="${escHtml(username)}" style="margin-top:0.5rem" autocomplete="off" />`;
      const confirmBtn = $('#modal-confirm');
      confirmBtn.textContent = 'Delete My Account';
      confirmBtn.disabled = true;
      setTimeout(() => {
        $('#modal-delete-account-input')?.addEventListener('input', e => {
          confirmBtn.disabled = e.target.value !== username;
        });
      }, 0);
      confirmBtn.onclick = async () => {
        try {
          confirmBtn.disabled = true;
          const r = await fetch('/api/settings', { method: 'DELETE' });
          if (!r.ok) throw new Error();
          App.closeModal();
          toast('Your account has been deleted.');
          await App.logout();
        } catch {
          toast('Failed to delete account.', 'error');
          confirmBtn.disabled = false;
        }
      };
      $('#modal-overlay').style.display = 'flex';
    });
  },
};

/* ─── Advancement ────────────────────────────────────────────── */
const Advancement = {
  char: null,

  show(char) {
    if (!VampireSheet.ready(char, () => this.show(char))) return;
    this.char = JSON.parse(JSON.stringify(char)); // deep copy
    VampireSheet.skin($('#page-advancement'), char);
    if (this._bgFor !== char.id) { this._bgShown = new Set(); this._bgFor = char.id; }
    App.showPage('advancement');
    this._render();
    // Prism spends depend on the chronicle's focus rules; load them if the sheet did not carry them
    if (this.char.chronicle_id && !this.char._chronicleRules) {
      const id = this.char.id;
      fetch(`/api/chronicles/${this.char.chronicle_id}`).then(r => r.ok ? r.json() : null).then(chron => {
        if (chron && this.char && this.char.id === id) { this.char._chronicleRules = chron.rules || {}; this._render(); }
      }).catch(() => {});
    }
    document.getElementById('btn-adv-back')?.addEventListener('click', () => {
      App.viewCharacter(this.char.id);
    });
  },

  // The spender answers to nobody: on their own, or a Storyteller with their NPC
  _ownsXp() { return !this.char.chronicle_id || (!!this.char.is_npc && !!this.char.edit_direct); },
  _xpEarned()    { return this.char.xp_earned || 0; },
  _xpSpent()     {
    const log = Array.isArray(this.char.xp_log) ? this.char.xp_log : [];
    return log.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0);
  },
  _xpRemaining() { return this._xpEarned() - this._xpSpent(); },

  _effectiveAllowBgXp() {
    if (this.char.chronicle_id) return !!this.char.chronicle_allow_bg_xp;
    return this.char.allow_bg_xp !== 0;
  },

  _hasUnsubmittedSpends() {
    const log = Array.isArray(this.char.xp_log) ? this.char.xp_log : [];
    return log.some(e => e.type === 'spend' && !e.submitted && !e.finalized);
  },

  _render() {
    const char      = this.char;
    const remaining = this._xpRemaining();
    const earned    = this._xpEarned();
    const spent     = this._xpSpent();
    const allowBg   = this._effectiveAllowBgXp();

    // Build pending map: maps composite key → { logIdx } for undoable (not yet submitted/finalized) spends
    const xpLog = Array.isArray(char.xp_log) ? char.xp_log : [];
    this._pendingMap = {};
    xpLog.forEach((e, idx) => {
      if (e.type !== 'spend' || e.submitted || e.finalized) return;
      const mapKey = `${e.trait_group}|${e.trait_col||''}|${e.trait_key}`;
      this._pendingMap[mapKey] = { logIdx: idx };
    });

    const bgControlHTML = char.chronicle_id
      ? `<p class="adv-info-note">Background XP spending is <strong>${allowBg ? 'enabled' : 'disabled'}</strong> by the Chronicle Storyteller.</p>`
      : `<label class="adv-toggle-label">
           <input type="checkbox" id="adv-bg-toggle" ${allowBg ? 'checked' : ''}>
           Allow spending XP on Backgrounds
         </label>`;

    $('#advancement-content').innerHTML = `
      <div class="adv-page">

        <!-- ── Left: floating history panel ── -->
        <div class="adv-history-panel">
          <div class="adv-panel-title">XP History</div>
          <div class="adv-log-scrollable" id="adv-log-list">
            ${this._logEntriesHTML(char)}
          </div>
          <div class="adv-panel-footer">
            ${!this._ownsXp()
              ? `<button class="btn-primary adv-finalize-btn" id="btn-submit-xp"
                   ${this._hasUnsubmittedSpends() ? '' : 'disabled'}>Submit to Storyteller</button>`
              : `<button class="btn-primary adv-finalize-btn" id="btn-finalize-xp"
                   ${this._hasUnsubmittedSpends() ? '' : 'disabled'}>Finalize</button>`
            }
          </div>
        </div>

        <!-- ── Right: main trait content ── -->
        <div class="adv-main-content">
          <div class="adv-header">
            <div>
              <div class="adv-char-name">${escHtml(char.name)}</div>
              <div class="adv-xp-detail">${earned} earned &nbsp;·&nbsp; ${spent} spent</div>
            </div>
            <div class="adv-xp-balance-wrap">
              <span class="adv-xp-num${remaining < 0 ? ' adv-xp-negative' : ''}">${remaining}</span>
              <span class="adv-xp-label">XP Remaining</span>
            </div>
            ${!this._ownsXp()
              ? `<span class="adv-chronicle-xp-note">XP awarded by Storyteller</span>`
              : `<button class="btn-primary" id="btn-award-xp">+ Award XP</button>`}
          </div>

          ${VampireSheet.is(char) ? VampireSheet.advSectionsHTML(this, char, remaining) : `
          ${this._attrSection(char, remaining)}
          ${this._abilSection(char, remaining)}

          <div class="adv-section adv-bg-outer" id="adv-bg-outer">
            <h3 class="adv-section-title">Backgrounds</h3>
            <div class="adv-bg-control">${bgControlHTML}</div>
            <div id="adv-bg-rows">${this._bgRows(char, remaining, allowBg)}</div>
          </div>

          ${char.character_type === 'sorcerer' ? SorcererUI.advNuminaSection(this, char, remaining) : this._sphereSection(char, remaining)}
          ${PrismUI.advSection(this, char, remaining)}
          ${this._otherSection(char, remaining)}`}
        </div>

      </div>`;

    this._attachListeners();
  },

  // ── Log entries HTML (history panel) ────────────────────────────────────────
  _logEntriesHTML(char) {
    const log = Array.isArray(char.xp_log) ? char.xp_log : [];
    if (log.length === 0) {
      return `<p class="adv-no-history">No XP history yet.<br>Award XP to begin.</p>`;
    }
    return [...log].reverse().map((e, revIdx) => {
      const idx = log.length - 1 - revIdx; // actual index in forward array
      const d   = e.date ? new Date(e.date).toLocaleDateString() : '';

      if (e.type === 'award') {
        return `<div class="adv-log-entry adv-log-award">
          <div class="adv-log-main">
            <span class="adv-log-date">${d}</span>
            <span class="adv-log-desc">+${e.amount} XP${e.note ? `<em class="adv-log-note"> — ${escHtml(e.note)}</em>` : ''}</span>
          </div>
        </div>`;
      }
      if (e.type === 'spend') {
        const fin       = !!e.finalized;
        const submitted = !!e.submitted && !fin;
        let stateHTML;
        if (fin) {
          stateHTML = `<span class="adv-finalized-mark" title="Approved / Finalized">✓</span>`;
        } else if (submitted) {
          stateHTML = `<span class="adv-submitted-mark" title="Awaiting Storyteller review">Pending Review</span>`;
        } else {
          stateHTML = `<button class="adv-undo-btn" data-log-idx="${idx}">Undo</button>`;
        }
        return `<div class="adv-log-entry adv-log-spend${fin ? ' adv-log-finalized' : ''}${submitted ? ' adv-log-submitted' : ''}">
          <div class="adv-log-main">
            <span class="adv-log-date">${d}</span>
            <span class="adv-log-desc">${escHtml(e.trait_label || e.trait_key)}
              ${e.trait_group === 'tenet' ? '' : `<span class="adv-log-arrow">${e.from}→${e.to}</span>`}
              <strong class="adv-log-cost">${e.cost ? `−${e.cost}` : 'free'}</strong>
            </span>
          </div>
          ${stateHTML}
        </div>`;
      }
      if (e.type === 'rejection') {
        return `<div class="adv-log-entry adv-log-rejection">
          <div class="adv-log-main">
            <span class="adv-log-date">${d}</span>
            <span class="adv-log-desc adv-log-rejection-label">
              ✕ Rejected: ${escHtml(e.trait_label || e.trait_key)}
              <span class="adv-log-arrow">${e.from}→${e.to}</span>
              <strong class="adv-log-cost adv-log-refund">+${e.cost} refunded</strong>
            </span>
          </div>
          ${e.reason ? `<span class="adv-rejection-reason">"${escHtml(e.reason)}"</span>` : ''}
        </div>`;
      }
      return '';
    }).join('');
  },

  // ── Row builder ─────────────────────────────────────────────────────────────
  _advRow(traitGroup, traitCol, traitKey, traitLabel, currentVal, maxVal, xpRemaining, isAffinitySphere = false, blockReason = '', opts = {}) {
    const cost    = 'cost' in opts ? opts.cost : xpCost(traitGroup, currentVal, isAffinitySphere);
    const atMax   = currentVal >= maxVal;
    const canAfford = !atMax && cost != null && xpRemaining >= cost && !blockReason;

    const dotCount = Math.min(maxVal, 10);
    const dotSpans = Array.from({length: dotCount}, (_, i) =>
      `<span class="dot ${i < currentVal ? 'filled' : ''} readonly"></span>`
    ).join('');

    const costLabel = atMax
      ? `<span class="adv-at-max">Max</span>`
      : cost == null ? ''
      : `<span class="adv-cost${canAfford ? '' : ' adv-unaffordable'}">${cost} XP</span>`;
    const blockNote = (!atMax && blockReason) ? `<span class="adv-block-note">${escHtml(blockReason)}</span>` : '';

    const btn = (atMax || cost == null) ? '' :
      `<button class="btn-ghost btn-sm adv-raise-btn"
        data-group="${traitGroup}" data-col="${traitCol || ''}"
        data-key="${escHtml(traitKey)}" data-label="${escHtml(opts.plain || traitLabel.replace(/<[^>]+>/g,''))}"
        data-from="${currentVal}" data-to="${currentVal + 1}" data-cost="${cost}"
        ${canAfford ? '' : 'disabled'}>Raise</button>`;

    // Show an inline undo button when a pending (un-submitted, un-finalized) spend exists for this trait
    const mapKey      = `${traitGroup}|${traitCol||''}|${traitKey}`;
    const pendingEntry = this._pendingMap && this._pendingMap[mapKey];
    const undoBtn     = pendingEntry
      ? `<button class="adv-undo-inline-btn" data-log-idx="${pendingEntry.logIdx}" title="Undo this raise">↩</button>`
      : '';

    return `<div class="adv-trait-row adv-dot-row">
      <span class="adv-trait-name">${traitLabel}</span>
      <span class="dots readonly">${dotSpans}</span>
      ${costLabel}
      ${btn}
      ${undoBtn}
      ${blockNote}
    </div>`;
  },

  // ── Sections ─────────────────────────────────────────────────────────────────
  _attrSection(char, rem) {
    const groups = [
      { label:'Physical', keys:[['strength','Strength'],['dexterity','Dexterity'],['stamina','Stamina']] },
      { label:'Social',   keys:[['charisma','Charisma'],['manipulation','Manipulation'],['appearance','Appearance']] },
      { label:'Mental',   keys:[['perception','Perception'],['intelligence','Intelligence'],['wits','Wits']] },
    ];
    const rows = groups.map(g => `<div class="adv-group">
      <div class="adv-group-label">${g.label}</div>
      ${g.keys.map(([k,l]) => this._advRow('attribute', null, k, l, char[k] || 1, 5, rem)).join('')}
    </div>`).join('');
    return `<div class="adv-section"><h3 class="adv-section-title">Attributes</h3><div class="adv-groups">${rows}</div></div>`;
  },

  _abilSection(char, rem) {
    const groups = [
      { label:'Talents',    col:'talents',    data:M20.TALENTS,    sec:M20.SECONDARY_TALENTS },
      { label:'Skills',     col:'skills',     data:M20.SKILLS,     sec:M20.SECONDARY_SKILLS },
      { label:'Knowledges', col:'knowledges', data:M20.KNOWLEDGES, sec:M20.SECONDARY_KNOWLEDGES },
    ];
    const customNames = char.custom_ability_names || {};
    const rows = groups.map(g => {
      const dict = char[g.col] || {};
      const prim = g.data.map(a =>
        this._advRow('ability', g.col, a.id, a.name, dict[a.id] || 0, 5, rem)
      ).join('');
      const sec = g.sec.filter(a => dict[a.id] !== undefined).map(a =>
        this._advRow('ability', g.col, a.id, `${a.name} <em class="adv-sec-tag">sec</em>`, dict[a.id] || 0, 5, rem)
      ).join('');
      const cust = Object.keys(customNames).filter(id => dict[id] !== undefined).map(id =>
        this._advRow('ability', g.col, id, customNames[id] || id, dict[id] || 0, 5, rem)
      ).join('');
      // Learn a new Secondary Ability: first dot costs the "new Ability" rate (3 XP, M20 p. 336)
      const newCost = xpCost('ability', 0);
      const learnable = g.sec.filter(a => dict[a.id] === undefined && !PrismUI.removedAbility(char, a.id));
      const learn = learnable.length ? `
        <div class="adv-trait-row adv-learn-row">
          <select class="adv-learn-select" data-col="${g.col}" ${rem < newCost ? 'disabled' : ''}>
            <option value="">＋ Learn a new ${g.label.replace(/s$/, '')}… (${newCost} XP)</option>
            ${learnable.map(a => `<option value="${a.id}">${escHtml(a.name)}</option>`).join('')}
          </select>
        </div>` : '';
      return `<div class="adv-group"><div class="adv-group-label">${g.label}</div>${prim}${sec}${cust}${learn}</div>`;
    }).join('');
    return `<div class="adv-section"><h3 class="adv-section-title">Abilities</h3><div class="adv-groups">${rows}</div></div>`;
  },

  _bgRows(char, rem, allowBg) {
    if (!allowBg) return `<p class="adv-info-note">Background XP spending is currently disabled.</p>`;
    if (char.character_type === 'sorcerer') {
      // Sorcerer p. 105: Backgrounds cost current rating x3
      return SorcererUI.backgrounds(char).map(bg => this._advRow('background_sorcerer', 'backgrounds', bg.id, bg.name, (char.backgrounds || {})[bg.id] || 0, bg.max || 5, rem)).join('');
    }
    const bgs  = WorldRules.apply(filteredBackgrounds(char.affiliation || 'Traditions'), 'background', char._worldRules, char.backgrounds);
    const dict = char.backgrounds || {};
    // Backgrounds the character has, plus any picked from the list; the
    // thirty-odd others wait behind "Learn a new Background".
    this._bgShown = this._bgShown || new Set();
    const shown = bgs.filter(bg => (dict[bg.id] || 0) > 0 || this._bgShown.has(bg.id));
    const rest  = bgs.filter(bg => !shown.includes(bg));
    const newCost = xpCost('background', 0);
    return shown.map(bg => this._advRow('background', 'backgrounds', bg.id, bgDisplayName(bg, char.affiliation), dict[bg.id] || 0, bg.max || 5, rem)).join('')
      + (rest.length ? `<div class="adv-trait-row adv-learn-row">
          <select class="adv-bg-learn" aria-label="Learn a new Background">
            <option value="">＋ Learn a new Background… (${newCost} XP)</option>
            ${rest.map(bg => `<option value="${bg.id}">${escHtml(bgDisplayName(bg, char.affiliation))}</option>`).join('')}
          </select>
        </div>` : '');
  },

  _sphereSection(char, rem) {
    const spheres    = char.spheres || {};
    const rows = M20.SPHERES.map(s => {
      const val   = spheres[s.id] || 0;
      const isAff = isAffinitySphere(char, s.id);
      const label = `${sphereDisplayName(s, char)}${isAff ? ' <span class="adv-affinity-badge">✦ Affinity</span>' : ''}`;
      return this._advRow('sphere', 'spheres', s.id, label, val, 5, rem, isAff);
    }).join('');
    return `<div class="adv-section"><h3 class="adv-section-title">Spheres</h3>${rows}</div>`;
  },

  _otherSection(char, rem) {
    const noArete  = char.character_type === 'sorcerer' || char.character_type === 'mortal';
    const areteMax = PrismUI.isPrism(char) ? Math.max(char.arete || 1, PRISM.areteCap(char.tenets)) : 10;   // Prism: tenet count caps Arete until 6 tenets
    const areteNote = (PrismUI.isPrism(char) && areteMax < 10 && (char.arete || 1) >= areteMax) ? `<p class="adv-info-note">Arete is capped at ${areteMax} by the number of tenets (${PrismUI.tenetCount(char)}); more tenets lift the cap.</p>` : '';
    const areteRow = noArete ? '' : this._advRow('arete', null, 'arete', 'Arete', char.arete || 1, areteMax, rem) + areteNote;
    const wpRow    = this._advRow('willpower', null, 'willpower', 'Willpower', char.willpower || 5, 10, rem);

    // A stored blank row (the creator's default) counts as none.
    if (Array.isArray(char.resonance)) {
      char.resonance = char.resonance.filter(r => r && (String(r.description || '').trim() || r.flavor || (r.rating || 1) > 1));
    }
    const resonances = Array.isArray(char.resonance) ? char.resonance : [];
    const resRows = resonances.map((r, idx) => {
      if (!r.description) return '';
      const label = escHtml(r.description) + (r.flavor ? ` <em>(${escHtml(r.flavor)})</em>` : '');
      return this._advRow('resonance', null, String(idx), label, r.rating || 1, 5, rem);
    }).join('');

    return `<div class="adv-section">
      <h3 class="adv-section-title">Other Traits</h3>
      <div class="adv-group-label">${noArete ? 'Willpower' : 'Arete &amp; Willpower'}</div>
      ${areteRow}${wpRow}${char.character_type === 'sorcerer' && char.numina_style === 'psychic' ? `<p class="adv-info-note">Phenomena are capped at half Willpower (currently ${SorcererUI.psychicCap(char)}).</p>` : ''}
      ${resRows ? `<div class="adv-group-label">Resonance</div>${resRows}` : ''}
    </div>`;
  },

  // ── Listeners ────────────────────────────────────────────────────────────────
  _attachListeners() {
    $('#btn-award-xp')?.addEventListener('click', () => this._showAwardModal());
    $('#btn-finalize-xp')?.addEventListener('click', () => this._finalize());
    $('#btn-submit-xp')?.addEventListener('click', () => this._submitToST());

    // Undo buttons inside the history panel
    document.querySelectorAll('.adv-undo-btn').forEach(btn => {
      btn.addEventListener('click', () => this._undoSpend(parseInt(btn.dataset.logIdx)));
    });

    // Inline undo buttons on trait rows
    document.querySelectorAll('.adv-undo-inline-btn').forEach(btn => {
      btn.addEventListener('click', () => this._undoSpend(parseInt(btn.dataset.logIdx)));
    });

    // Background XP toggle (only for non-chronicle characters)
    if (!this.char.chronicle_id) {
      $('#adv-bg-toggle')?.addEventListener('change', async (e) => {
        const allow = e.target.checked ? 1 : 0;
        try {
          await fetch(`/api/characters/${this.char.id}`, {
            method: 'PUT', headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ allow_bg_xp: allow }),
          });
          this.char.allow_bg_xp = allow;
          const bgRows = $('#adv-bg-rows');
          if (bgRows) {
            bgRows.innerHTML = this._bgRows(this.char, this._xpRemaining(), !!allow);
            this._attachRaiseBtns();
          }
        } catch { toast('Failed to save setting.', 'error'); }
      });
    }

    // Learn-new-ability dropdowns
    document.querySelectorAll('.adv-bg-learn').forEach(sel => sel.addEventListener('change', () => {
      if (!sel.value) return;
      (this._bgShown = this._bgShown || new Set()).add(sel.value);
      this._render();
      document.querySelector(`.adv-trait-row [data-key="${sel.value}"], .adv-raise-btn[data-key="${sel.value}"]`)?.focus();
    }));
    document.querySelectorAll('.adv-learn-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const id = sel.value; if (!id) return;
        const col = sel.dataset.col;
        const def = [...(M20.SECONDARY_TALENTS||[]), ...(M20.SECONDARY_SKILLS||[]), ...(M20.SECONDARY_KNOWLEDGES||[])].find(a => a.id === id);
        sel.value = '';
        this._spendXP({ group: 'ability', col, key: id, label: def?.name || id, from: '0', to: '1', cost: String(xpCost('ability', 0)) });
      });
    });

    if (VampireSheet.is(this.char)) VampireSheet.attachAdvancement(this);
    else {
      if (this.char.character_type === 'sorcerer') SorcererUI.attachAdvancement(this);
      PrismUI.attachAdvancement(this);
    }
    this._attachRaiseBtns();
  },

  _attachRaiseBtns() {
    document.querySelectorAll('.adv-raise-btn:not([disabled])').forEach(btn => {
      btn.removeEventListener('click', btn._advHandler);
      btn._advHandler = () => this._spendXP(btn.dataset);
      btn.addEventListener('click', btn._advHandler);
    });
  },

  _showAwardModal() {
    $('#modal-title').textContent = 'Award XP';
    $('#modal-body').innerHTML = `
      <p style="color:var(--text-dim);font-size:0.9rem;margin-bottom:1rem">
        Add experience points to <strong>${escHtml(this.char.name)}</strong>'s pool.
      </p>
      <div class="form-group" style="margin-bottom:0.75rem">
        <label class="form-label">XP Amount</label>
        <input type="number" id="award-xp-amount" class="form-input" min="1" max="999" value="5"
               style="width:140px" />
      </div>
      <div class="form-group">
        <label class="form-label">Note <span class="form-hint">(optional)</span></label>
        <input type="text" id="award-xp-note" class="form-input"
               placeholder="Session 3, end-of-arc bonus…" />
      </div>`;
    const confirmBtn = $('#modal-confirm');
    confirmBtn.textContent = 'Award XP';
    confirmBtn.className = 'btn-primary';
    confirmBtn.disabled = false;
    confirmBtn.onclick = () => this._confirmAward();
    $('#modal-overlay').style.display = 'flex';
    setTimeout(() => $('#award-xp-amount')?.select(), 50);
  },

  async _confirmAward() {
    const amount = parseInt($('#award-xp-amount')?.value || 0);
    const note   = ($('#award-xp-note')?.value || '').trim();
    if (!amount || amount < 1) { toast('Enter a valid XP amount.', 'error'); return; }
    App.closeModal();
    try {
      const r = await fetch(`/api/characters/${this.char.id}/xp/award`, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ amount, note }),
      });
      if (!r.ok) throw new Error((await r.json()).error || 'Failed');
      const data = await r.json();
      this.char.xp_earned = data.xp_earned;
      this.char.xp_log    = data.xp_log;
      toast(`+${amount} XP awarded!`);
      this._render();
    } catch (e) { toast(e.message || 'Failed to award XP.', 'error'); }
  },

  async _spendXP(dataset) {
    const { group, col, key, label, from: f, to: t, cost: c } = dataset;
    const fromVal = parseInt(f);
    const toVal   = parseInt(t);
    const cost    = parseInt(c);
    const remaining = this._xpRemaining();
    if (cost > remaining) {
      toast(`Not enough XP (need ${cost}, have ${remaining}).`, 'error'); return;
    }
    try {
      const r = await fetch(`/api/characters/${this.char.id}/xp/spend`, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({
          trait_group: group, trait_col: col || null,
          trait_key: key, trait_label: label,
          from: fromVal, to: toVal, cost,
          ...(dataset.ritual ? { ritual: dataset.ritual } : {}),
          ...(dataset.value ? { value: dataset.value } : {}),
          ...(group === 'tenet' ? { tenet: dataset.tenet || '', tenet_from: dataset.tenet_from || '' } : {}),
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        toast(err.error || 'Failed to spend XP.', 'error'); return;
      }
      const data = await r.json();
      this.char.xp_log = data.xp_log;
      if (data.vampire) this.char.vampire = data.vampire; else this._applyTraitUpdate(group, col || null, key, toVal, dataset);
      toast(group === 'tenet' ? `${label.replace(/<[^>]+>/g,'')} (${cost ? `−${cost} XP` : 'free'}).` : `${label.replace(/<[^>]+>/g,'')} raised to ${toVal} (−${cost} XP).`);
      this._render();
    } catch { toast('Failed to spend XP.', 'error'); }
  },

  async _undoSpend(logIdx) {
    try {
      const r = await fetch(`/api/characters/${this.char.id}/xp/${logIdx}`, { method: 'DELETE' });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        toast(err.error || 'Failed to undo.', 'error'); return;
      }
      // Re-fetch fresh character so trait values are accurate after revert
      const char = await fetch(`/api/characters/${this.char.id}`).then(r => r.json());
      VampireSheet.ready(char, () => {});
      this.char = char;
      toast('XP expenditure undone.');
      this._render();
    } catch { toast('Failed to undo.', 'error'); }
  },

  async _submitToST() {
    if (!this._hasUnsubmittedSpends()) return;
    $('#modal-title').textContent = 'Submit to Storyteller';
    $('#modal-body').innerHTML = `
      <p style="color:var(--text-dim);font-size:0.9rem">
        Submit all pending XP spends for <strong>${escHtml(this.char.name)}</strong> to the Storyteller for review?
        You won't be able to undo them while they are under review.
      </p>`;
    const confirmBtn = $('#modal-confirm');
    confirmBtn.textContent = 'Submit';
    confirmBtn.className = 'btn-primary';
    confirmBtn.disabled = false;
    confirmBtn.onclick = async () => {
      App.closeModal();
      try {
        const r = await fetch(`/api/characters/${this.char.id}/xp/submit`, { method: 'POST' });
        if (!r.ok) throw new Error();
        const data = await r.json();
        this.char.xp_log = data.xp_log;
        toast(`${data.submitted_count} XP ${data.submitted_count === 1 ? 'spend' : 'spends'} submitted for review.`);
        this._render();
      } catch { toast('Failed to submit.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  async _finalize() {
    if (!this._hasUnsubmittedSpends()) return;
    $('#modal-title').textContent = 'Finalize XP Expenditures';
    $('#modal-body').innerHTML = `
      <p style="color:var(--text-dim);font-size:0.9rem">
        Finalize all pending XP spends for <strong>${escHtml(this.char.name)}</strong>?
        Finalized entries cannot be undone.
      </p>`;
    const confirmBtn = $('#modal-confirm');
    confirmBtn.textContent = 'Finalize';
    confirmBtn.className = 'btn-primary';
    confirmBtn.disabled = false;
    confirmBtn.onclick = async () => {
      App.closeModal();
      try {
        const r = await fetch(`/api/characters/${this.char.id}/xp/finalize`, { method: 'POST' });
        if (!r.ok) throw new Error();
        const data = await r.json();
        this.char.xp_log = data.xp_log;
        toast(`${data.finalized_count} XP ${data.finalized_count === 1 ? 'spend' : 'spends'} finalized.`);
        this._render();
      } catch { toast('Failed to finalize.', 'error'); }
    };
    $('#modal-overlay').style.display = 'flex';
  },

  _applyTraitUpdate(group, col, key, newVal, dataset = {}) {
    if (group === 'numen') {
      if (!this.char.numina) this.char.numina = {};
      this.char.numina[key] = { ...(this.char.numina[key] || {}), rating: newVal };
    } else if (group === 'ritual') {
      if (!Array.isArray(this.char.rituals)) this.char.rituals = [];
      if (dataset.ritual) this.char.rituals.push(dataset.ritual);
    } else if (group === 'numina_style') {
      this.char.numina_secondary = dataset.value || '';
    } else if (group === 'practice') {
      if (!this.char.practice_ratings) this.char.practice_ratings = {};
      this.char.practice_ratings[key] = newVal;
    } else if (group === 'tenet') {
      if (!this.char.tenets) this.char.tenets = {};
      if (dataset.tenet) this.char.tenets[key] = dataset.tenet; else delete this.char.tenets[key];
      this.char.paradigm_preset = '';
    } else if (group === 'attribute' || group === 'arete' || group === 'willpower') {
      this.char[key] = newVal;
    } else if (col && ['talents','skills','knowledges','backgrounds','spheres'].includes(col)) {
      if (!this.char[col]) this.char[col] = {};
      this.char[col][key] = newVal;
    } else if (group === 'resonance') {
      const idx = parseInt(key);
      if (Array.isArray(this.char.resonance) && this.char.resonance[idx]) {
        this.char.resonance[idx].rating = newVal;
      }
    }
  },
};

/* ─── Tap-to-open for hover-only affordances ─────────────────────
   Touch screens have no :hover. One capture-phase listener toggles .open on
   .info-tip badges and the sidebar freebie counter (style.css shows the
   tooltip for .open as well as :hover); an outside tap or Escape closes them.
   onHoverOrTap() wires an element that used to react to mouseenter only (the
   sphere cards) so it also reacts to click. */
const TapToggle = {
  SELECTOR: '.info-tip, .sidebar-points',
  // A "?" badge's encyclopedia entry (2026-12-13): the trait it sits beside,
  // matched by name like CodexPanel's links. Hover shows the short summary;
  // a click (on touch: a second tap) opens the entry in the side panel.
  PREFER: ['merit', 'flaw', 'attribute', 'ability', 'background', 'sphere', 'virtue', 'archetype', 'essence', 'numina', 'path', 'practice', 'instrument', 'tenet', 'wonder', 'rote'],
  entryFor(tip) {
    if (typeof CodexPanel === 'undefined' || !CodexPanel._titles) return null;
    if (tip.dataset.codexEntry !== undefined) return tip.dataset.codexEntry || null;
    const host = tip.closest('.mf-card')?.querySelector('.mf-card-name') || tip.parentElement;
    const name = host ? CodexPanel._ownText(host).replace(/\s*\(free:.*$/i, '') : '';
    const card = tip.closest('.mf-card');
    const prefer = card ? (tip.closest('[data-kind="flaw"]') ? ['flaw', 'merit'] : ['merit', 'flaw']) : this.PREFER;
    const hit = name && name.length <= 60 ? CodexPanel.lookup(name, [...prefer, ...this.PREFER]) : null;
    tip.dataset.codexEntry = hit ? hit[0] : '';
    if (hit) tip.classList.add('has-entry');
    return hit ? hit[0] : null;
  },
  openEntry(tip) {
    const id = this.entryFor(tip);
    if (!id) return false;
    this.closeAll();
    CodexPanel.open(id, tip);
    return true;
  },
  closeAll(except) {
    $$('.info-tip.open, .sidebar-points.open').forEach(el => {
      if (el !== except) el.classList.remove('open');
    });
  },
  init() {
    // capture phase so a tap on a "?" badge never also fires its label/row/card
    document.addEventListener('click', e => {
      const hit = e.target && e.target.closest ? e.target.closest(TapToggle.SELECTOR) : null;
      if (!hit) { TapToggle.closeAll(); return; }
      if (hit.classList.contains('info-tip')) {
        // With a mouse a click opens the entry (hover already showed the
        // summary); on touch the first tap shows the summary, the next opens it
        const hover = window.matchMedia('(hover: hover)').matches;
        if ((hover || hit.classList.contains('open')) && TapToggle.entryFor(hit)) {
          e.preventDefault(); e.stopPropagation(); App.closeHamburger();
          TapToggle.openEntry(hit);
          return;
        }
        // A merit or flaw with no entry: its own summary dialog (handled on its list)
        if (hover && hit.classList.contains('mf-info-clickable')) return;
        e.preventDefault();
        e.stopPropagation();
        App.closeHamburger();
      }
      TapToggle.closeAll(hit);
      hit.classList.toggle('open');
    }, true);
    // Mark badges that have an entry as they're pointed at (pointer cursor and a hint)
    document.addEventListener('mouseover', e => {
      const tip = e.target.closest?.('.info-tip');
      if (tip && tip.dataset.codexEntry === undefined) TapToggle.entryFor(tip);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') TapToggle.closeAll();
      const tip = (e.key === 'Enter' || e.key === ' ') && e.target.closest?.('.info-tip');
      if (tip && !tip.classList.contains('mf-info-clickable') && TapToggle.openEntry(tip)) e.preventDefault();
    });
  },
  /** Run fn on mouseenter (desktop) and on click (touch). */
  onHoverOrTap(el, fn) {
    el.addEventListener('mouseenter', fn);
    el.addEventListener('click', fn);
  },
};

/* ─── Bootstrap ──────────────────────────────────────────────── */
document.addEventListener('click', e => {
  if (!e.target.closest('.nav-hamburger-wrap')) App.closeHamburger();
});

window.addEventListener('DOMContentLoaded', async () => {
  // Randomise title sphere sigils
  const _allSpheres = ['Correspondence','Entropy','Forces','Life','Matter','Mind','Prime','Spirit','Time'];
  const _pick = _allSpheres.sort(() => Math.random() - 0.5);
  const _sigilL = document.getElementById('title-sigil-left');
  const _sigilR = document.getElementById('title-sigil-right');
  const _setMask = (el, name) => {
    if (!el) return;
    el.style.webkitMaskImage = `url('/images/Sphere${name}.webp')`;
    el.style.maskImage        = `url('/images/Sphere${name}.webp')`;
  };
  _setMask(_sigilL, _pick[0]);
  _setMask(_sigilR, _pick[1]);

  // Sync theme button icon with whatever the FOUC-prevention script applied
  App._updateThemeBtn(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

  // ── Keep --nav-h CSS variable in sync with the actual header height ───────────
  // Sticky elements inside the page use top: var(--nav-h) to clear the header.
  const _updateNavH = () => {
    const h = document.getElementById('app-header')?.offsetHeight || 72;
    document.documentElement.style.setProperty('--nav-h', h + 'px');
  };
  _updateNavH();
  window.addEventListener('resize', _updateNavH);

  // Phone chrome: primary nav into the hamburger at ≤600px; tap-to-open tooltips
  App.initHeaderNav();
  TapToggle.init();

  // ── Register persistent UI listeners first, before any async routing ─────────
  // (Must happen unconditionally so they're available even when the user later
  //  navigates from a shared-sheet URL into the main app within the same SPA session.)

  // Click any step in the sidebar to jump directly to it
  document.getElementById('step-list')?.addEventListener('click', e => {
    const item = e.target.closest('.step-item');
    if (!item) return;
    const s = parseInt(item.dataset.step);
    if (!isNaN(s) && s !== Creator.step) {
      Creator.step = s;
      Creator.renderStep();
      // Push history so the back button can return to the previous step
      const stepState = { page: 'creator', step: s };
      if (Creator.editId) stepState.charId = Creator.editId;
      history.pushState(stepState, '', Router.pathFor(stepState));
    }
  });

  // Browser back/forward navigation
  window.addEventListener('popstate', async (e) => {
    const state = e.state;
    if (!App.currentUser) return;
    App._popping = true;
    try {
      if (!state || !['creator', 'shared'].includes(state.page)) {
        if (!(await Router.go(location.pathname + location.search))) await App.showDashboard();
      } else if (state.page === 'creator') {
        const targetStep = state.step ?? 0;
        // Re-load the character only if it's not already in memory or it's a different one
        if (!Creator.char || (state.charId && Creator.editId !== state.charId)) {
          if (state.charId) await App.editCharacter(state.charId);
          else App.startNewCharacter();
        } else {
          App.showPage('creator');
        }
        // Override to the target step if different from what was just rendered
        if (Creator.step !== targetStep) {
          Creator.step = targetStep;
          Creator.renderStep();
        }
      } else if (state.page === 'roster') {
        await App.showRoster();
      } else if (state.page === 'dashboard') {
        await App.showDashboard();
      } else if (state.page === 'admin') {
        App.showPage('admin');
      } else if (state.page === 'about') {
        App.showAbout();
      } else if (state.page === 'grimoire') {
        App.showGrimoire();
      } else if (state.page === 'encyclopedia') {
        App.showEncyclopedia({ entry: state.entry || null });
      } else if (state.page === 'free-edit' && state.charId) {
        await App.editCharacter(state.charId);
      } else if (state.page === 'shared' && state.token) {
        await App.loadSharedSheet(state.token);
      }
    } finally {
      App._popping = false;
    }
  });

  // ── URL-based routing (async — runs after listeners are registered) ───────────

  // If a shared sheet URL (/s/:token), load in shared mode (no login required)
  const shareMatch = window.location.pathname.match(/^\/s\/([a-f0-9]{32})$/);
  if (shareMatch) {
    await App.loadSharedSheet(shareMatch[1]);
    return;
  }

  // If a password reset token is in the URL, show the reset form immediately
  if (new URLSearchParams(window.location.search).get('token')) {
    App.showPage('auth');
    Auth.showReset();
    return;
  }

  Auth.loadProviders();

  // Back from Discord? (?discord=<code>) — strip it from the URL and report the outcome after boot.
  const discordCode = new URLSearchParams(window.location.search).get('discord');
  if (discordCode) history.replaceState({}, '', location.pathname);

  // Check if already logged in
  try {
    const r = await fetch('/api/auth/me');
    if (r.ok) {
      const user = await r.json();
      App.setUser(user);
      if (discordCode === 'linked') await Settings.show();
      else if (location.pathname === '/' || !(await Router.go(location.pathname + location.search))) App.showDashboard();
    } else {
      App.showPage('auth');
      if (discordCode) Auth.showTab('login');
    }
  } catch {
    App.showPage('auth');
  }
  if (discordCode) {
    const msg = Auth.discordMessage(discordCode);
    if (msg) toast(msg, discordCode === 'linked' ? 'success' : 'error');
  }
});
