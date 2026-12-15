// V20 vampires (NPC-VAMPIRE-PLAN-2026-12-14, phase 4): a character_type
// 'vampire' row keeps its traits in the `vampire` JSON column (see
// js/vampire-rules.js for the shape). The server keeps only what the V20
// catalogue knows, clamps ratings, and mirrors Attributes, Abilities,
// Backgrounds, Virtues, Humanity and Willpower into the shared columns so dice
// rolls and initiative read them like anyone else's.
//
// Experience (builder standard, phase 3) goes through the routes every kind
// uses (/xp/award, /xp/spend, undo, submit, finalize, the Storyteller's
// review): a log entry of trait_group 'vampire' names the trait by its
// VampireRules key, and the server prices it. Editing is Free Edit, as for a
// mage: in a chronicle a player's edit waits for the Storyteller.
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
  if (v.snapshot && typeof v.snapshot === 'object') {
    out.snapshot = sanitize(v.snapshot, { snapshot: true });
    Rules.pin(out);   // Willpower and Humanity stop following the Virtues
  }
  for (const k of ['image', 'roleplaying', 'history', 'equipment', 'haven']) if (str(v[k], 4000)) out[k] = str(v[k], 4000);
  if (typeof v.step === 'string' && /^[a-z]{3,20}$/.test(v.step)) out.step = v.step;
  return out;
}

function parsedVampire(row) {
  if (!row || !row.vampire) return null;
  if (typeof row.vampire === 'object') return row.vampire;
  try { return JSON.parse(row.vampire); } catch { return null; }
}

/**
 * Settle a write in place: its JSON is cleaned and its columns follow the
 * JSON. Rows of other types drop any vampire JSON. A player's vampire keeps
 * the snapshot taken when its creation ended, whatever the write says.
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
    delete v.age;   // the age bands are for the Storyteller's older vampires
    const old = parsedVampire(existing);
    if (old && old.snapshot && !privileged) { v.snapshot = JSON.parse(JSON.stringify(old.snapshot)); Rules.pin(v); }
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

// What an edit changes that the shared columns don't show the Storyteller
// (Attributes, Abilities, Backgrounds, Nature and the rest are compared there)
function describeChanges(a, b) {
  a = a || {}; b = b || {};
  const out = [], name = (list, id) => (V20[list] || []).find(x => x.id === id)?.name || id || '';
  const text = (field, label, x, y) => { x = x || ''; y = y || ''; if (String(x) !== String(y)) out.push({ field: 'vampire.' + field, label, before: String(x), after: String(y), type: 'text' }); };
  const rate = (field, label, x, y) => { x = Number(x) || 0; y = Number(y) || 0; if (x !== y) out.push({ field: 'vampire.' + field, label, before: x, after: y, type: 'trait' }); };
  const both = (x, y) => new Set([...Object.keys(x || {}), ...Object.keys(y || {})]);
  text('clan', 'Clan', name('CLANS', a.clan), name('CLANS', b.clan));
  text('sect', 'Sect', name('SECTS', a.sect), name('SECTS', b.sect));
  text('sire', 'Sire', a.sire, b.sire);
  rate('generation', 'Generation', Rules.generation(a), Rules.generation(b));
  for (const d of both(a.disciplines, b.disciplines)) rate('disciplines.' + d, `Discipline: ${name('DISCIPLINES', d)}`, a.disciplines?.[d], b.disciplines?.[d]);
  for (const k of both(a.virtues, b.virtues)) rate('virtues.' + k, `Virtue: ${k.replace(/_/g, '-').replace(/^\w/, c => c.toUpperCase())}`, a.virtues?.[k], b.virtues?.[k]);
  text('morality', 'Humanity or Path', a.morality && Rules.morality(a).name, b.morality && Rules.morality(b).name);
  rate('morality_rating', Rules.morality(b).name, Rules.current(a, 'morality'), Rules.current(b, 'morality'));
  const magic = id => V20.BLOOD_MAGIC.find(x => x.id === id);
  for (const d of both(a.primary, b.primary)) { const n = id => magic(d)?.paths.find(x => x.id === id)?.name || id; text('primary.' + d, `${magic(d)?.name || d}: primary path`, n(a.primary?.[d]), n(b.primary?.[d])); }
  const rated = v => Object.fromEntries((v.paths || []).map(p => [`${magic(p.discipline)?.name || p.discipline}: ${magic(p.discipline)?.paths.find(x => x.id === p.id)?.name || p.id}`, p.rating]));
  const pa = rated(a), pb = rated(b); for (const k of both(pa, pb)) rate('paths', k, pa[k], pb[k]);
  // Lists: what was added and what was taken away
  const list = (field, label, x, y) => {
    const added = y.filter(i => !x.includes(i)), gone = x.filter(i => !y.includes(i));
    for (const i of added) text(field, label, '', i);
    for (const i of gone) text(field, label, i, '');
  };
  const mf = ids => (ids || []).map(i => MF.get(i)?.name || i), rit = v => (v.rituals || []).map(r => magic(r.discipline)?.rituals.find(x => x.id === r.id)?.name || r.id);
  list('merits', 'Merit', mf(a.merits), mf(b.merits)); list('flaws', 'Flaw', mf(a.flaws), mf(b.flaws));
  list('rituals', 'Ritual', rit(a), rit(b));
  list('elder', 'Elder power', Object.values(a.elder || {}).flat(), Object.values(b.elder || {}).flat());
  for (const [k, label] of [['image', 'Image'], ['roleplaying', 'Roleplaying notes'], ['history', 'History'], ['haven', 'Haven'], ['equipment', 'Equipment']]) text(k, label, a[k], b[k]);
  return out;
}

// ── Experience ───────────────────────────────────────────────────────────────
const XP_GROUP = 'vampire';
const COLS_JSON = new Set(['talents', 'skills', 'knowledges', 'backgrounds', 'virtues', 'specialties']);
function writeTraits(db, id, v) {
  const up = { vampire: JSON.stringify(v) };
  for (const [k, x] of Object.entries(Rules.columns(v))) up[k] = COLS_JSON.has(k) ? JSON.stringify(x) : x;
  const cols = Object.keys(up);
  db.prepare(`UPDATE characters SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...cols.map(c => up[c]), id);
}
// What a spend would do: { error } or { vampire }, priced here, not by the client
function spend(row, body) {
  const v = sanitize(parsedVampire(row));
  const d = Rules.nextDot(v, body.trait_key);
  if (!d) return { error: 'Unknown trait' };
  if (d.atMax) return { error: 'That trait is as high as this vampire’s blood allows' };
  if (body.from !== d.from || body.to !== d.to || body.cost !== d.cost) return { error: 'The sheet has changed since this page opened: reload and try again' };
  // Creation is over: its numbers are kept, and Willpower and Humanity stop following the Virtues
  if (!v.snapshot) { const s = sanitize(v, { snapshot: true }); v.snapshot = s; Rules.pin(v); }
  return { vampire: Rules.setTrait(v, body.trait_key, d.to) };
}
// Taking one back. A player undoes their latest raise of a trait first (the
// earlier dot was cheaper); a Storyteller rejecting one lowers it a dot.
function unspend(row, entry, { reject = false } = {}) {
  const v = sanitize(parsedVampire(row)), cur = Rules.current(v, entry.trait_key);
  if (!reject && cur !== entry.to) return { error: 'That trait has changed since: undo its latest raise first' };
  return { vampire: Rules.setTrait(v, entry.trait_key, Math.max(0, Math.min(cur, reject ? cur - 1 : entry.from))) };
}

// Once, for vampires made before the log: what they had raised since creation
// was counted from the snapshot, and an NPC's experience sat on its own sheet.
function migrateLedger(db) {
  db.exec('CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)');
  if (db.prepare(`SELECT 1 FROM app_meta WHERE key = 'vampire_xp_log'`).get()) return 0;
  let n = 0;
  db.transaction(() => {
    for (const row of db.prepare(`SELECT id, vampire, xp_earned, xp_log FROM characters WHERE character_type = 'vampire' AND is_draft = 0`).all()) {
      const v = parsedVampire(row); if (!v) continue;
      let log = []; try { log = JSON.parse(row.xp_log || '[]'); } catch { /* none */ }
      if (!Array.isArray(log) || log.some(e => e && e.type === 'spend')) continue;
      const spent = Rules.xpSince(v).total, had = Number(row.xp_earned) || 0, earned = Math.max(had, Number(v.xp_granted) || 0, spent);
      if (!spent && earned === had) continue;
      const date = new Date().toISOString();
      if (earned > had) log.push({ type: 'award', amount: earned - had, note: 'From the old vampire page', date });
      if (spent) log.push({ type: 'spend', trait_group: XP_GROUP, trait_col: null, trait_key: 'earlier', trait_label: 'Raised on the old vampire page', from: 0, to: 0, cost: spent, date, submitted: true, approved: true, finalized: true });
      db.prepare('UPDATE characters SET xp_earned = ?, xp_log = ? WHERE id = ?').run(earned, JSON.stringify(log), row.id);
      n++;
    }
    db.prepare(`INSERT INTO app_meta (key, value) VALUES ('vampire_xp_log', '1')`).run();
  })();
  return n;
}

module.exports = { TYPE, XP_GROUP, sanitize, normalizeCharacterVampire, admissionError, describeChanges, spend, unspend, writeTraits, migrateLedger };
