// NPC stat blocks (NPC-VAMPIRE-PLAN-2026-12-14, phase 2).
//
// A stat block is a character row with character_type 'statblock': an NPC in
// the books' own format (Gods & Monsters, M20 Appendix I) rather than a full
// character sheet. Its trait model lives in the `statblock` JSON column; the
// fixed numbers are copied into the ordinary columns (Attributes, Willpower,
// Abilities, Backgrounds) so dice rolls, initiative and the Web read it like
// any other sheet. A template (npc_template = 1) may hold ranges; the columns
// then carry each range's midpoint.
'use strict';
const path = require('path');
const M20 = require(path.join(__dirname, '..', 'public', 'js', 'data.js'));

const TYPE = 'statblock';
const MODELS = ['mortal', 'powered', 'mage', 'material', 'animal', 'spirit', 'patron', 'memophore'];
const ATTRS = ['strength', 'dexterity', 'stamina', 'charisma', 'manipulation', 'appearance', 'perception', 'intelligence', 'wits'];
const POOLS = ['rage', 'gnosis', 'essence', 'blood', 'blood_per_turn', 'arete', 'category', 'glamour', 'quintessence', 'initiative', 'countermagick', 'paradox'];
const PATRON = ['manifestations', 'associations', 'brood', 'abilities', 'bans'];
const TEXTS = { equipment: 2000, image: 2000, roleplaying: 2000, focus: 600, health_note: 60, armor: 120, category: 60, template: 160, tier: 60 };
const MAX = 100;   // no trait or pool above this (Essence runs high; Category 25)

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
const int = v => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(MAX, n)) : null; };
// A rating: a number, or a [low, high] range (templates)
function rating(v) {
  if (Array.isArray(v) && v.length === 2) {
    const a = int(v[0]), b = int(v[1]);
    if (a === null || b === null) return null;
    return a === b ? a : [Math.min(a, b), Math.max(a, b)];
  }
  return int(v);
}
const fixed = v => Array.isArray(v) ? Math.floor((v[0] + v[1]) / 2) : v;
const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
const parse = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };

// Ability names → the column and id the rest of the site uses
const ABILITY_COL = new Map();
for (const [col, lists] of [['talents', ['TALENTS', 'SECONDARY_TALENTS']], ['skills', ['SKILLS', 'SECONDARY_SKILLS']], ['knowledges', ['KNOWLEDGES', 'SECONDARY_KNOWLEDGES']]]) {
  for (const l of lists) for (const a of M20[l] || []) {
    ABILITY_COL.set(a.name.toLowerCase(), [col, a.id]);
    ABILITY_COL.set(a.id.toLowerCase(), [col, a.id]);
  }
}
const BACKGROUND_ID = new Map((M20.BACKGROUNDS || []).flatMap(b => [[b.name.toLowerCase(), b.id], [b.id, b.id]]));

/** A clean stat block: known fields only, numbers clamped, text cut to length. */
function sanitize(raw) {
  const s = obj(parse(raw));
  const out = { model: MODELS.includes(s.model) ? s.model : 'mortal' };
  for (const [k, n] of Object.entries(TEXTS)) if (s[k] != null && s[k] !== '') out[k] = str(s[k], n);
  if (s.mode === 'pointbuy') out.mode = 'pointbuy';
  if (s.freebies != null) out.freebies = int(s.freebies) ?? 0;
  const attrs = {};
  for (const a of ATTRS) { const r = rating(obj(s.attrs)[a]); if (r !== null) attrs[a] = r; }
  out.attrs = attrs;
  out.abilities = (Array.isArray(s.abilities) ? s.abilities : []).slice(0, 80).map(a => {
    if (!Array.isArray(a)) return null;
    const name = str(a[0], 60).trim(), r = rating(a[1]);
    if (!name || r === null) return null;
    const spec = str(a[2], 60).trim();
    return spec ? [name, r, spec] : [name, r];
  }).filter(Boolean);
  const bgs = {};
  for (const [k, v] of Object.entries(obj(s.backgrounds)).slice(0, 30)) { const r = rating(v); if (r !== null) bgs[str(k, 40)] = r; }
  out.backgrounds = bgs;
  const wp = rating(s.willpower); if (wp !== null) out.willpower = wp;
  const pools = {};
  for (const p of POOLS) { const r = rating(obj(s.pools)[p]); if (r !== null) pools[p] = r; }
  out.pools = pools;
  const sph = {};
  for (const [k, v] of Object.entries(obj(s.spheres)).slice(0, 12)) { const r = rating(v); if (r !== null) sph[str(k, 30).toLowerCase()] = r; }
  out.spheres = sph;
  if (Array.isArray(s.health)) out.health = s.health.slice(0, 20).map(h => str(h, 24)).filter(Boolean);
  else if (s.health != null && int(s.health) !== null) out.health = int(s.health);
  out.attacks = (Array.isArray(s.attacks) ? s.attacks : []).slice(0, 20).map(a => str(a, 160)).filter(Boolean);
  out.advantages = (Array.isArray(s.advantages) ? s.advantages : []).slice(0, 60).map(a => {
    const o = obj(a), id = str(o.id, 60);
    if (!id) return null;
    const r = { id };
    if (o.points != null && int(o.points) !== null) r.points = int(o.points);
    if (o.note) r.note = str(o.note, 160);
    return r;
  }).filter(Boolean);
  out.charms = (Array.isArray(s.charms) ? s.charms : []).slice(0, 80).map(a => {
    const o = obj(a), id = str(o.id, 60);
    return id ? (o.note ? { id, note: str(o.note, 160) } : { id }) : null;
  }).filter(Boolean);
  out.powers = (Array.isArray(s.powers) ? s.powers : []).slice(0, 40).map(p => {
    if (!Array.isArray(p)) return null;
    const name = str(p[0], 160).trim();
    if (!name) return null;
    const r = p[1] == null || p[1] === '' ? '' : str(p[1], 60);
    return r ? [name, r] : [name];
  }).filter(Boolean);
  out.merits_flaws = (Array.isArray(s.merits_flaws) ? s.merits_flaws : []).slice(0, 30).map(m => str(m, 100)).filter(Boolean);
  const patron = {};
  for (const k of PATRON) if (obj(s.patron)[k]) patron[k] = str(s.patron[k], 1500);
  if (Object.keys(patron).length) out.patron = patron;
  const other = {};
  for (const [k, v] of Object.entries(obj(s.other)).slice(0, 20)) other[str(k, 40)] = str(v, 200);
  if (Object.keys(other).length) out.other = other;
  out.notes = (Array.isArray(s.notes) ? s.notes : []).slice(0, 20).map(n => str(n, 400)).filter(Boolean);
  return out;
}

/** The ordinary columns a stat block fills (fixed numbers; a range gives its midpoint). */
function columns(sb) {
  const out = {};
  for (const a of ATTRS) if (sb.attrs[a] !== undefined) out[a] = fixed(sb.attrs[a]);
  if (sb.willpower !== undefined) out.willpower = fixed(sb.willpower);
  const cols = { talents: {}, skills: {}, knowledges: {} };
  for (const [name, r] of sb.abilities) {
    const hit = ABILITY_COL.get(name.toLowerCase());
    if (hit) cols[hit[0]][hit[1]] = Math.max(cols[hit[0]][hit[1]] || 0, fixed(r));
  }
  Object.assign(out, cols);
  const bgs = {};
  for (const [k, r] of Object.entries(sb.backgrounds)) { const id = BACKGROUND_ID.get(k.toLowerCase()); if (id) bgs[id] = fixed(r); }
  out.backgrounds = bgs;
  if (sb.pools.arete !== undefined) out.arete = fixed(sb.pools.arete);
  out.spheres = Object.fromEntries(Object.entries(sb.spheres).map(([k, v]) => [k, fixed(v)]));
  return out;
}

/**
 * Settle a write in place: a stat block must be an NPC, its JSON is cleaned,
 * and its columns follow the JSON. Rows of other types drop any stat block.
 * Returns an error string when the write is refused.
 */
function normalizeCharacterStatblock(c, existing, { isNpc } = {}) {
  if (!c || typeof c !== 'object') return null;
  const type = c.character_type !== undefined ? c.character_type : existing?.character_type;
  if (type !== TYPE) {
    if (existing?.character_type === TYPE) c.statblock = null;   // no longer a stat block
    else if (c.statblock !== undefined) delete c.statblock;
    if (c.npc_template !== undefined) delete c.npc_template;
    return null;
  }
  if (!(isNpc ?? existing?.is_npc)) return 'A stat block is an NPC: make it from the NPC builder';
  if (c.statblock === undefined && existing) return null;   // untouched by this write
  const sb = sanitize(c.statblock);
  c.statblock = sb;
  if (c.npc_template !== undefined) c.npc_template = c.npc_template ? 1 : 0;
  Object.assign(c, columns(sb));
  c.build_mode = 'free';   // no creation budgets: the rules engine leaves it alone
  return null;
}

module.exports = { TYPE, MODELS, ATTRS, POOLS, sanitize, columns, normalizeCharacterStatblock };
