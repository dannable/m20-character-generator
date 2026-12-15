// V20 vampires (NPC-VAMPIRE-PLAN-2026-12-14, phase 4): a character_type
// 'vampire' row keeps its traits in the `vampire` JSON column (see
// js/vampire-rules.js for the shape). The server keeps only what the V20
// catalogue knows, clamps ratings, and mirrors Attributes, Abilities,
// Backgrounds, Virtues, Humanity and Willpower into the shared columns so dice
// rolls and initiative read them like anyone else's.
//
// For now a vampire is an NPC (phase 5 opens them to players).
'use strict';
const Kinds = require('../public/js/kinds.js');
const V20 = require('../public/js/data-vampire.js');
const Rules = require('../public/js/vampire-rules.js');

const TYPE = 'vampire';
const ids = list => new Set((list || []).map(x => x.id));
const CLANS = ids(V20.CLANS), SECTS = ids(V20.SECTS), ABIL = ids(V20.ABILITIES), DISC = ids(V20.DISCIPLINES),
  BGS = ids(V20.BACKGROUNDS), MF = new Map((V20.MERITS_FLAWS || []).map(m => [m.id, m])), PATHS = ids(V20.PATHS),
  ARCH = ids(V20.ARCHETYPES);
const MAGIC = new Map((V20.BLOOD_MAGIC || []).map(b => [b.id, { paths: ids(b.paths), rituals: ids(b.rituals) }]));
const VIRTUES = ['conscience', 'conviction', 'self_control', 'instinct', 'courage'];
const AGES = new Set(Rules.ages().map(a => a.id));

const str = (s, max = 200) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const rating = (x, max = 10) => { const v = Math.round(Number(x)); return Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0; };
// { known id: rating } with unknown ids dropped
function ratings(o, known, max = 10, keepZero = false) {
  const out = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    for (const [k, v] of Object.entries(o)) { if (!known.has(k)) continue; const r = rating(v, max); if (r || keepZero) out[k] = r; }
  }
  return out;
}

function sanitize(v, { snapshot = false } = {}) {
  v = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const out = {
    clan: CLANS.has(v.clan) ? v.clan : '',
    sect: SECTS.has(v.sect) ? v.sect : '',
    sire: str(v.sire, 120), concept: str(v.concept, 200),
    nature: ARCH.has(v.nature) ? v.nature : '', demeanor: ARCH.has(v.demeanor) ? v.demeanor : '',
    attrs: ratings(v.attrs, new Set(Rules.ATTR_LIST), 10, true),
    abilities: ratings(v.abilities, ABIL),
    specialties: {},
    disciplines: ratings(v.disciplines, DISC, 10, true),
    primary: {}, paths: [], rituals: [], elder: {},
    backgrounds: ratings(v.backgrounds, BGS),
    virtues: ratings(v.virtues, new Set(VIRTUES), 5, true),
    morality: v.morality === 'humanity' || PATHS.has(v.morality) ? v.morality : 'humanity',
    merits: [], flaws: [],
  };
  for (const a of Rules.ATTR_LIST) if (out.attrs[a] === undefined) out.attrs[a] = 1;
  if (Number.isInteger(v.generation)) out.generation = Math.max(3, Math.min(15, v.generation));
  if (Number.isInteger(v.morality_rating)) out.morality_rating = rating(v.morality_rating);
  if (Number.isInteger(v.willpower)) out.willpower = rating(v.willpower);
  if (v.specialties && typeof v.specialties === 'object') {
    for (const [k, s] of Object.entries(v.specialties)) if ((ABIL.has(k) || Rules.ATTR_LIST.includes(k)) && str(s, 60)) out.specialties[k] = str(s, 60);
  }
  for (const [d, m] of MAGIC) {
    if (v.primary && m.paths.has(v.primary[d])) out.primary[d] = v.primary[d];
  }
  const seenPath = new Set();
  for (const p of Array.isArray(v.paths) ? v.paths.slice(0, 40) : []) {
    const m = MAGIC.get(p && p.discipline);
    if (!m || !m.paths.has(p.id) || out.primary[p.discipline] === p.id || seenPath.has(p.discipline + p.id)) continue;
    seenPath.add(p.discipline + p.id);
    out.paths.push({ discipline: p.discipline, id: p.id, rating: rating(p.rating, 5) });
  }
  const seenRit = new Set();
  for (const r of Array.isArray(v.rituals) ? v.rituals.slice(0, 200) : []) {
    const m = MAGIC.get(r && r.discipline);
    if (!m || !m.rituals.has(r.id) || seenRit.has(r.discipline + r.id)) continue;
    seenRit.add(r.discipline + r.id); out.rituals.push({ discipline: r.discipline, id: r.id });
  }
  if (v.elder && typeof v.elder === 'object') {
    for (const [d, list] of Object.entries(v.elder)) {
      const disc = (V20.DISCIPLINES || []).find(x => x.id === d);
      if (!disc || !Array.isArray(list)) continue;
      const names = new Set((disc.levels || []).filter(l => l.level >= 6).map(l => l.name));
      const keep = [...new Set(list.filter(x => names.has(x)))].slice(0, 20);
      if (keep.length) out.elder[d] = keep;
    }
  }
  for (const id of Array.isArray(v.merits) ? v.merits : []) if (MF.get(id)?.kind === 'merit' && !out.merits.includes(id)) out.merits.push(id);
  for (const id of Array.isArray(v.flaws) ? v.flaws : []) if (MF.get(id)?.kind === 'flaw' && !out.flaws.includes(id)) out.flaws.push(id);
  // The creator's ranking of Attribute and Ability groups (VampireRules.creation)
  const rank = (list, ids) => Array.isArray(list) && list.length === ids.length && ids.every(k => list.includes(k)) ? list.slice() : null;
  if (v.priorities && typeof v.priorities === 'object') {
    const a = rank(v.priorities.attributes, ['physical', 'social', 'mental']), b = rank(v.priorities.abilities, ['talent', 'skill', 'knowledge']);
    if (a || b) out.priorities = { ...(a ? { attributes: a } : {}), ...(b ? { abilities: b } : {}) };
  }
  if (snapshot) return out;
  out.mode = v.mode === 'free' ? 'free' : 'guided';
  if (AGES.has(v.age)) out.age = v.age;
  if (Number.isInteger(v.xp_granted)) out.xp_granted = Math.max(0, Math.min(5000, v.xp_granted));
  if (v.snapshot && typeof v.snapshot === 'object') {
    out.snapshot = sanitize(v.snapshot, { snapshot: true });
    Rules.pin(out);   // Willpower and Humanity stop following the Virtues
  }
  for (const k of ['image', 'roleplaying', 'history', 'equipment', 'haven']) if (str(v[k], 4000)) out[k] = str(v[k], 4000);
  if (typeof v.step === 'string' && /^[a-z]{3,20}$/.test(v.step)) out.step = v.step;
  return out;
}

// What a player's vampire may not change once creation is done (its
// snapshot is taken): experience buys traits, not a new clan or Background.
// V20 p. 124: Backgrounds aren't bought with experience.
const LOCKED = ['clan', 'generation', 'backgrounds', 'merits', 'flaws', 'morality', 'primary', 'mode', 'snapshot'];

function parsedVampire(row) {
  if (!row || !row.vampire) return null;
  if (typeof row.vampire === 'object') return row.vampire;
  try { return JSON.parse(row.vampire); } catch { return null; }
}

/**
 * Settle a write in place: its JSON is cleaned and its columns follow the
 * JSON. Rows of other types drop any vampire JSON. A player's vampire gets
 * its experience from the Storyteller (xp_earned), never from its own sheet;
 * once its creation is done the traits it spends experience on are all it
 * may change, and they must fit what it has earned. The chronicle's
 * Storytellers and admins (`privileged`) may change anything.
 * Returns an error string when the write is refused.
 */
function normalizeCharacterVampire(c, existing, { isNpc, privileged = false } = {}) {
  if (!c || typeof c !== 'object') return null;
  const type = c.character_type !== undefined ? c.character_type : existing?.character_type;
  if (type !== TYPE) {
    if (existing?.character_type === TYPE) c.vampire = null;   // no longer a vampire: its traits go
    else if (c.vampire !== undefined) delete c.vampire;
    return null;
  }
  const npc = !!(isNpc ?? existing?.is_npc);
  if (Kinds.npcOnly(TYPE) && !npc) return 'Vampires are NPCs for now: make one from the NPC builder';
  if (c.vampire === undefined && existing) return null;   // untouched by this write
  const v = sanitize(c.vampire);
  if (!npc) {
    delete v.xp_granted; delete v.age;   // a player's experience is earned (xp_earned), not set on the sheet
    const old = parsedVampire(existing);
    if (old && old.snapshot && !privileged) {
      for (const k of LOCKED) { if (old[k] === undefined) delete v[k]; else v[k] = JSON.parse(JSON.stringify(old[k])); }
      const cost = Rules.xpSince(v).total, have = Number(existing.xp_earned) || 0;
      if (cost > have) return `That costs ${cost} experience in all, and ${existing.name || 'this character'} has earned ${have}`;
    }
  }
  c.vampire = v;
  Object.assign(c, Rules.columns(v));
  c.build_mode = 'free';   // the Mage creation rules leave it alone; V20's are in vampire-rules.js
  return null;
}

/**
 * Whether a chronicle takes this vampire as a player's character: only if its
 * Storyteller allows vampire player characters (off by default). The
 * chronicle's Storytellers and admins are not refused.
 */
function admissionError(type, { isNpc, rules, privileged }) {
  if (type !== TYPE || isNpc || privileged) return null;
  if (rules && rules.vampire && rules.vampire.allowVampires === true) return null;
  return 'This chronicle doesn’t allow vampire player characters. Its Storyteller can turn on “Allow vampire player characters” in the chronicle’s rules.';
}

module.exports = { TYPE, LOCKED, sanitize, normalizeCharacterVampire, admissionError };
