// Living setting (SETTING-PLAN-2026-12-01.md): rules and input sanitising for
// factions, cast and relations. Pure functions: no database, no Express.
// Later phases add the goal engine here (pool calculation, scheduling, outcomes).

const LINES   = ['mage', 'vampire', 'werewolf', 'hunter', 'mortal'];
const ASSETS  = ['might', 'wealth', 'influence', 'intel', 'mystique'];
const METHODS = ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'];
const CAST_STATUS = ['active', 'missing', 'compromised', 'dead'];

const LIMITS = { name: 120, kind: 60, template_id: 80, role: 120, text: 20000 };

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

module.exports = {
  LINES, ASSETS, METHODS, CAST_STATUS, LIMITS,
  maxStability, sanitizeAssets, sanitizeMethods, sanitizeFaction, sanitizeCast,
  relationKey, sanitizeRelationValue, factionOut,
};
