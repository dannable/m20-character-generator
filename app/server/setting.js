// Living setting (SETTING-PLAN-2026-12-01.md): rules and input sanitising for
// factions, cast and relations. Pure functions: no database, no Express.
// Later phases add the goal engine here (pool calculation, scheduling, outcomes).

const Astro   = require('../public/js/setting-astro');
const Engine  = require('../public/js/setting-engine');
const Web     = require('./setting-web');

const LINES   = ['mage', 'vampire', 'werewolf', 'changeling', 'wraith', 'hunter', 'mortal'];
const ASSETS  = ['might', 'wealth', 'influence', 'intel', 'mystique'];
const METHODS = ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'];
const CAST_STATUS = ['active', 'missing', 'compromised', 'dead'];

const LIMITS = { name: 120, kind: 60, template_id: 80, role: 120, text: 20000, event_body: 5000 };
const EVENT_KINDS = ['event', 'faction', 'festival', 'deadline'];
const EVENT_REPEAT = ['none', 'monthly', 'yearly'];

const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};
const text = (v, max) => String(v ?? '').slice(0, max);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Tier is scale, not competence (tools/reports/setting-assets-methods.md).
// It sets the Stability ceiling: big organisations absorb more.
const maxStability = tier => 4 + int(tier, 1, 5, 1);

function sanitizeTraits(raw, keys, lo, hi, dflt, base = {}) {
  let obj = raw;
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch { obj = {}; } }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
  const out = {};
  for (const k of keys) out[k] = int(has(obj, k) ? obj[k] : base[k], lo, hi, dflt);
  return out;
}
const sanitizeAssets  = (raw, base) => sanitizeTraits(raw, ASSETS, 1, 5, 1, base);
const sanitizeMethods = (raw, base) => sanitizeTraits(raw, METHODS, 0, 5, 0, base);

// Returns { ok, value | error }. With `existing`, only the fields present in
// `body` change (PUT is a partial update); without it, `name` is required.
function sanitizeFaction(body = {}, existing = null) {
  const cur = existing || {};
  const out = {};
  if (has(body, 'name') || !existing) {
    const name = text(body.name, LIMITS.name).trim();
    if (!name) return { ok: false, error: 'A faction needs a name.' };
    out.name = name;
  }
  if (has(body, 'line') || !existing) out.line = LINES.includes(body.line) ? body.line : (cur.line || 'mortal');
  if (has(body, 'kind')) out.kind = text(body.kind, LIMITS.kind).trim();
  if (has(body, 'template_id')) out.template_id = text(body.template_id, LIMITS.template_id).trim();
  if (has(body, 'tier') || !existing) out.tier = int(body.tier, 1, 5, cur.tier || 1);
  const tier = out.tier ?? cur.tier ?? 1;
  const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  if (has(body, 'assets') || !existing) out.assets = JSON.stringify(sanitizeAssets(body.assets, parse(cur.assets)));
  if (has(body, 'methods') || !existing) out.methods = JSON.stringify(sanitizeMethods(body.methods, parse(cur.methods)));
  // Stability: new factions start whole; a tier change re-clamps the current value
  if (has(body, 'stability') || !existing || has(body, 'tier')) {
    const want = has(body, 'stability') ? body.stability : (existing ? cur.stability : maxStability(tier));
    out.stability = int(want, 0, maxStability(tier), maxStability(tier));
  }
  if (has(body, 'exposure') || !existing) out.exposure = int(body.exposure, 0, 10, cur.exposure || 0);
  if (has(body, 'pc_standing') || !existing) out.pc_standing = int(body.pc_standing, -3, 3, cur.pc_standing || 0);
  for (const k of ['description', 'public_text', 'notes']) if (has(body, k)) out[k] = text(body[k], LIMITS.text);
  if (has(body, 'archived')) out.archived = body.archived ? 1 : 0;
  if (has(body, 'tags')) out.tags = JSON.stringify(Web.sanitizeTags(body.tags));
  // Ids (parent_id, leader_cast_id) are checked against the database by the route
  if (has(body, 'parent_id')) out.parent_id = body.parent_id == null || body.parent_id === '' ? null : int(body.parent_id, 1, 2 ** 31, null);
  if (has(body, 'leader_cast_id')) out.leader_cast_id = body.leader_cast_id == null || body.leader_cast_id === '' ? null : int(body.leader_cast_id, 1, 2 ** 31, null);
  return { ok: true, value: out };
}

function sanitizeCast(body = {}, existing = null) {
  const cur = existing || {};
  const out = {};
  if (has(body, 'name') || !existing) {
    const name = text(body.name, LIMITS.name).trim();
    if (!name) return { ok: false, error: 'A cast member needs a name.' };
    out.name = name;
  }
  if (has(body, 'line') || !existing) out.line = LINES.includes(body.line) ? body.line : (cur.line || 'mortal');
  if (has(body, 'role')) out.role = text(body.role, LIMITS.role).trim();
  if (has(body, 'status') || !existing) out.status = CAST_STATUS.includes(body.status) ? body.status : (cur.status || 'active');
  if (has(body, 'disposition') || !existing) out.disposition = int(body.disposition, -3, 3, cur.disposition || 0);
  for (const k of ['stats', 'public_text', 'notes']) if (has(body, k)) out[k] = text(body[k], LIMITS.text);
  if (has(body, 'tags')) out.tags = JSON.stringify(Web.sanitizeTags(body.tags));
  if (has(body, 'faction_id')) out.faction_id = body.faction_id == null || body.faction_id === '' ? null : int(body.faction_id, 1, 2 ** 31, null);
  if (has(body, 'character_id')) out.character_id = body.character_id == null || body.character_id === '' ? null : int(body.character_id, 1, 2 ** 31, null);
  return { ok: true, value: out };
}

// Relations are symmetric; store each pair once with the lower id first.
// ── Places (phase 6) ─────────────────────────────────────────────────────────
// rating 1–5 is how much the place matters (a Node's rating, a caern's level);
// asset is what holding it feeds ('' for none). Ids are checked by the route.
const MAX_CONTESTED = 6;
function sanitizePlace(body = {}, existing = null) {
  const cur = existing || {};
  const out = {};
  if (has(body, 'name') || !existing) {
    const name = text(body.name, LIMITS.name).trim();
    if (!name) return { ok: false, error: 'A place needs a name.' };
    out.name = name;
  }
  if (has(body, 'line') || !existing) out.line = LINES.includes(body.line) ? body.line : (cur.line || 'mortal');
  if (has(body, 'kind')) out.kind = text(body.kind, LIMITS.kind).trim();
  if (has(body, 'rating') || !existing) out.rating = int(body.rating, 1, 5, cur.rating || 1);
  if (has(body, 'asset')) out.asset = ASSETS.includes(body.asset) ? body.asset : '';
  for (const k of ['description', 'public_text', 'notes']) if (has(body, k)) out[k] = text(body[k], LIMITS.text);
  if (has(body, 'tags')) out.tags = JSON.stringify(Web.sanitizeTags(body.tags));
  if (has(body, 'controller_id')) out.controller_id = body.controller_id == null || body.controller_id === '' ? null : int(body.controller_id, 1, 2 ** 31, null);
  if (has(body, 'contested')) {
    const ids = [...new Set((Array.isArray(body.contested) ? body.contested : []).map(x => int(x, 1, 2 ** 31, 0)).filter(Boolean))];
    if (ids.length > MAX_CONTESTED) return { ok: false, error: `At most ${MAX_CONTESTED} factions can contest a place.` };
    out.contested = JSON.stringify(ids);
  }
  // The holder never contests its own place
  const ctl = has(out, 'controller_id') ? out.controller_id : cur.controller_id;
  if (ctl && (has(out, 'contested') || has(out, 'controller_id'))) {
    const list = JSON.parse(out.contested ?? cur.contested ?? '[]');
    out.contested = JSON.stringify(list.filter(id => id !== ctl));
  }
  return { ok: true, value: out };
}
function placeOut(row) {
  let c = [];
  try { c = JSON.parse(row.contested || '[]'); } catch {}
  return { ...row, contested: Array.isArray(c) ? c : [], tags: Web.tagsOut(row.tags) };
}

function relationKey(a, b) {
  a = int(a, 1, 2 ** 31, 0); b = int(b, 1, 2 ** 31, 0);
  if (!a || !b || a === b) return null;
  return a < b ? [a, b] : [b, a];
}
const sanitizeRelationValue = v => int(v, -3, 3, 0);

// Parse JSON columns for the API response
function factionOut(row) {
  const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  return { ...row, assets: sanitizeAssets(parse(row.assets)), methods: sanitizeMethods(parse(row.methods)), tags: Web.tagsOut(row.tags) };
}
const castOut = row => row && ({ ...row, tags: Web.tagsOut(row.tags) });

// ── Calendar (phase 2) ───────────────────────────────────────────────────────
// A date is '' (unset) or a real YYYY-MM-DD. Returns undefined when invalid.
function sanitizeDate(v) {
  if (v === '' || v == null) return '';
  const s = String(v).trim();
  return Astro.isValidISO(s) ? s : undefined;
}

function sanitizeCalendarRules(raw, base = {}) {
  let r = raw;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch { r = {}; } }
  if (!r || typeof r !== 'object' || Array.isArray(r)) r = {};
  const out = {};
  const packs = has(r, 'packs') ? r.packs : base.packs;
  out.packs = Array.isArray(packs)
    ? [...new Set(packs.filter(p => has(Astro.OBSERVANCES, p)))]
    : [...Astro.DEFAULT_PACKS];
  // Half-hour offsets exist (India, Newfoundland); quarter-hours are rounded
  const off = has(r, 'utc_offset') ? r.utc_offset : base.utc_offset;
  out.utc_offset = Math.max(-12, Math.min(14, Math.round((Number(off) || 0) * 2) / 2));
  return out;
}

// PUT /calendar body: { now?, start?, rules? }
function sanitizeCalendar(body = {}, setting = {}) {
  const out = {};
  for (const k of ['now', 'start']) {
    if (!has(body, k)) continue;
    const d = sanitizeDate(body[k]);
    if (d === undefined) return { ok: false, error: `That is not a real date (${k}).` };
    out['calendar_' + k] = d;
  }
  if (has(body, 'rules')) {
    let base = {}; try { base = JSON.parse(setting.calendar_rules || '{}'); } catch {}
    out.calendar_rules = JSON.stringify(sanitizeCalendarRules(body.rules, base));
  }
  return { ok: true, value: out };
}

function sanitizeEvent(body = {}, existing = null) {
  const cur = existing || {};
  const out = {};
  if (has(body, 'title') || !existing) {
    const title = text(body.title, LIMITS.name).trim();
    if (!title) return { ok: false, error: 'An event needs a title.' };
    out.title = title;
  }
  if (has(body, 'date') || !existing) {
    const d = sanitizeDate(body.date);
    if (!d) return { ok: false, error: 'An event needs a real date.' };
    out.date = d;
  }
  if (has(body, 'end_date')) {
    const d = sanitizeDate(body.end_date);
    if (d === undefined) return { ok: false, error: 'That end date is not a real date.' };
    out.end_date = d;
  }
  const start = out.date ?? cur.date, end = out.end_date ?? cur.end_date ?? '';
  if (end && end < start) return { ok: false, error: 'An event cannot end before it starts.' };
  if (has(body, 'repeat') || !existing) out.repeat = EVENT_REPEAT.includes(body.repeat) ? body.repeat : (cur.repeat || 'none');
  if (has(body, 'kind') || !existing) out.kind = EVENT_KINDS.includes(body.kind) ? body.kind : (cur.kind || 'event');
  for (const k of ['body', 'public_text']) if (has(body, k)) out[k] = text(body[k], LIMITS.event_body);
  if (has(body, 'faction_id')) out.faction_id = body.faction_id == null || body.faction_id === '' ? null : int(body.faction_id, 1, 2 ** 31, null);
  return { ok: true, value: out };
}

function calendarOut(c) {
  let rules = {}; try { rules = JSON.parse(c.calendar_rules || '{}'); } catch {}
  return { now: c.calendar_now || '', start: c.calendar_start || '', rules: sanitizeCalendarRules(rules) };
}

// ── The setting itself: the city's name, year and description ──────────────
const SETTING_LIMITS = { name: 120, year: 40, description: 5000 };
function sanitizeSetting(body = {}, existing = null) {
  const out = {};
  if (has(body, 'name') || !existing) {
    const name = text(body.name, SETTING_LIMITS.name).trim();
    if (!name) return { ok: false, error: 'A setting needs a name (usually the city).' };
    out.name = name;
  }
  if (has(body, 'year')) out.year = text(body.year, SETTING_LIMITS.year).trim();
  if (has(body, 'description')) out.description = text(body.description, SETTING_LIMITS.description);
  return { ok: true, value: out };
}
const settingOut = s => ({ id: s.id, user_id: s.user_id, name: s.name, year: s.year || '', description: s.description || '',
  calendar_now: s.calendar_now || '', created_at: s.created_at, updated_at: s.updated_at, character_id: s.character_id || null });

// ── Goals (phase 3) ──────────────────────────────────────────────────────────
// Ids in leverage, participants and target_faction_id are checked against the
// chronicle by the route. `now` is the chronicle's in-game date, used to place
// the first roll one cadence after the goal is set.
function sanitizeGoal(body = {}, existing = null, now = '') {
  const cur = existing || {};
  const out = {};
  const isNew = !existing;
  if (has(body, 'title') || isNew) {
    const t = text(body.title, LIMITS.name).trim();
    if (!t) return { ok: false, error: 'A goal needs a title.' };
    out.title = t;
  }
  if (has(body, 'faction_id') || isNew) {
    const f = int(body.faction_id, 1, 2 ** 31, null);
    if (!f) return { ok: false, error: 'A goal needs a faction.' };
    out.faction_id = f;
  }
  for (const k of ['description', 'public_text', 'on_complete', 'on_fail']) if (has(body, k)) out[k] = text(body[k], LIMITS.event_body);
  if (has(body, 'kind') || isNew) out.kind = has(Engine.KINDS, body.kind) ? body.kind : (cur.kind || 'standard');
  const kind = out.kind ?? cur.kind;
  if (has(body, 'scope') || isNew) out.scope = has(Engine.SCOPES, body.scope) ? body.scope : (cur.scope || 'minor');
  const scope = out.scope ?? cur.scope;
  // Target follows the scope unless the Storyteller sets one
  if (has(body, 'target')) out.target = int(body.target, 1, 100, Engine.SCOPES[scope].target);
  else if (isNew || has(body, 'scope')) out.target = Engine.SCOPES[scope].target;
  const target = out.target ?? cur.target;
  if (has(body, 'progress') || isNew) out.progress = int(body.progress, 0, target, 0);
  else if (cur.progress > target) out.progress = target;
  if (has(body, 'asset') || isNew) out.asset = ASSETS.includes(body.asset) ? body.asset : (cur.asset || 'influence');
  if (has(body, 'method') || isNew) out.method = METHODS.includes(body.method) ? body.method : (cur.method || 'politics');
  if (Engine.KINDS[kind].method) out.method = Engine.KINDS[kind].method;   // Lie low is always Stealth
  const minScope = Engine.KINDS[kind].minScope;
  if (minScope && Engine.SCOPE_ORDER.indexOf(scope) < Engine.SCOPE_ORDER.indexOf(minScope)) {
    return { ok: false, error: `${Engine.KINDS[kind].label} goals must be ${Engine.SCOPES[minScope].label} scope or larger.` };
  }
  if (has(body, 'difficulty_mod')) out.difficulty_mod = int(body.difficulty_mod, -3, 3, 0);
  if (has(body, 'cadence_days') || isNew) out.cadence_days = int(body.cadence_days, 1, 365, cur.cadence_days || 7);
  const cadence = out.cadence_days ?? cur.cadence_days;
  // The next roll: one cadence from today, reset whenever the cadence changes
  if (isNew || (has(body, 'cadence_days') && out.cadence_days !== cur.cadence_days)) out.next_roll = now ? Astro.addDays(now, cadence) : '';
  if (has(body, 'deadline')) {
    const d = sanitizeDate(body.deadline);
    if (d === undefined) return { ok: false, error: 'That deadline is not a real date.' };
    out.deadline = d;
  }
  if (has(body, 'status')) {
    if (!Engine.STATUSES.includes(body.status)) return { ok: false, error: 'Unknown goal status.' };
    out.status = body.status;
    if (body.status === 'active' && cur.status && cur.status !== 'active') {
      out.completed_on = '';
      if (now) out.next_roll = Astro.addDays(now, cadence);   // a resumed goal rolls a cadence from today
    }
  }
  if (has(body, 'all_or_nothing')) out.all_or_nothing = body.all_or_nothing ? 1 : 0;
  if (has(body, 'target_place_id')) out.target_place_id = body.target_place_id == null || body.target_place_id === '' ? null : int(body.target_place_id, 1, 2 ** 31, null);
  if (Engine.KINDS[kind].needsPlace && !(has(out, 'target_place_id') ? out.target_place_id : cur.target_place_id)) {
    return { ok: false, error: `${Engine.KINDS[kind].label} goals need a target place.` };
  }
  if (has(body, 'target_faction_id')) out.target_faction_id = body.target_faction_id == null || body.target_faction_id === '' ? null : int(body.target_faction_id, 1, 2 ** 31, null);
  if (has(body, 'leverage')) {
    const seen = new Set();
    const lev = (Array.isArray(body.leverage) ? body.leverage : [])
      .map(l => ({ cast_id: int(l?.cast_id, 1, 2 ** 31, 0), bonus: l?.bonus === 2 ? 2 : 1 }))
      .filter(l => l.cast_id && !seen.has(l.cast_id) && seen.add(l.cast_id));
    if (lev.length > Engine.MAX_LEVERAGE) return { ok: false, error: `At most ${Engine.MAX_LEVERAGE} NPCs can lend a hand.` };
    out.leverage = JSON.stringify(lev);
  }
  if (has(body, 'participants')) {
    const ids = [...new Set((Array.isArray(body.participants) ? body.participants : []).map(x => int(x, 1, 2 ** 31, 0)).filter(Boolean))];
    if (ids.length > Engine.MAX_PARTICIPANTS) return { ok: false, error: `At most ${Engine.MAX_PARTICIPANTS} allies can join a goal.` };
    out.participants = JSON.stringify(ids);
  }
  return { ok: true, value: out };
}

function goalOut(row) {
  const parse = s => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  return { ...row, leverage: parse(row.leverage), participants: parse(row.participants), all_or_nothing: !!row.all_or_nothing };
}

module.exports = {
  sanitizeSetting, settingOut, SETTING_LIMITS,
  LINES, ASSETS, METHODS, CAST_STATUS, LIMITS,
  maxStability, sanitizeAssets, sanitizeMethods, sanitizeFaction, sanitizeCast,
  relationKey, sanitizeRelationValue, factionOut, castOut, MAX_CONTESTED, sanitizePlace, placeOut,
  EVENT_KINDS, EVENT_REPEAT, sanitizeDate, sanitizeCalendarRules, sanitizeCalendar, sanitizeEvent, calendarOut,
  sanitizeGoal, goalOut,
};
