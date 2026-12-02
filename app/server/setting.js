// Living setting (SETTING-PLAN-2026-12-01.md): rules and input sanitising for
// factions, cast and relations. Pure functions: no database, no Express.
// Later phases add the goal engine here (pool calculation, scheduling, outcomes).

const Astro   = require('../public/js/setting-astro');

const LINES   = ['mage', 'vampire', 'werewolf', 'hunter', 'mortal'];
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
  if (has(body, 'faction_id')) out.faction_id = body.faction_id == null || body.faction_id === '' ? null : int(body.faction_id, 1, 2 ** 31, null);
  if (has(body, 'character_id')) out.character_id = body.character_id == null || body.character_id === '' ? null : int(body.character_id, 1, 2 ** 31, null);
  return { ok: true, value: out };
}

// Relations are symmetric; store each pair once with the lower id first.
function relationKey(a, b) {
  a = int(a, 1, 2 ** 31, 0); b = int(b, 1, 2 ** 31, 0);
  if (!a || !b || a === b) return null;
  return a < b ? [a, b] : [b, a];
}
const sanitizeRelationValue = v => int(v, -3, 3, 0);

// Parse JSON columns for the API response
function factionOut(row) {
  const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  return { ...row, assets: sanitizeAssets(parse(row.assets)), methods: sanitizeMethods(parse(row.methods)) };
}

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
function sanitizeCalendar(body = {}, chronicle = {}) {
  const out = {};
  for (const k of ['now', 'start']) {
    if (!has(body, k)) continue;
    const d = sanitizeDate(body[k]);
    if (d === undefined) return { ok: false, error: `That is not a real date (${k}).` };
    out['calendar_' + k] = d;
  }
  if (has(body, 'rules')) {
    let base = {}; try { base = JSON.parse(chronicle.calendar_rules || '{}'); } catch {}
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

module.exports = {
  LINES, ASSETS, METHODS, CAST_STATUS, LIMITS,
  maxStability, sanitizeAssets, sanitizeMethods, sanitizeFaction, sanitizeCast,
  relationKey, sanitizeRelationValue, factionOut,
  EVENT_KINDS, EVENT_REPEAT, sanitizeDate, sanitizeCalendarRules, sanitizeCalendar, sanitizeEvent, calendarOut,
};
