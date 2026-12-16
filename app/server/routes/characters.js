const Worlds = require('../worlds');
const express = require('express');
const router  = express.Router();
const db      = require('../db');
const ST = require('../storytellers');
const { PRISM, normalizeCharacterFocus } = require('../prism');
const PrismXp = require('../prism');
const Sorc = require('../sorcerer');
const { normalizeCharacterSorcerer } = Sorc;
const { normalizeCharacterNephandi } = require('../nephandi');
const { normalizeCharacterFreeBuild } = require('../freebuild');
const { normalizeCharacterStatblock } = require('../statblock');
const Vamp = require('../vampire');
const { normalizeCharacterVampire, admissionError: vampireAdmission } = Vamp;
const chronRules = id => { try { return JSON.parse(db.prepare('SELECT rules FROM chronicles WHERE id = ?').get(id)?.rules || '{}') || {}; } catch { return {}; } };
const Rules = require('../validate');
const Kinds = require('../../public/js/kinds');
const Wonders = require('../wonders');
const Crafts = require('../wonder-crafts');
// Only the kinds the site knows how to build (a typo'd or future type would
// otherwise be stored, then read back as a mage everywhere)
const badType = t => t !== undefined && t !== null && t !== '' && !Kinds.isType(t);

const JSON_FIELDS = ['talents','skills','knowledges','backgrounds','spheres',
  'instruments','freebie_spent','attr_priority','ability_priority','merits','flaws','specialties',
  'customArchetypes','custom_ability_names','health_track','merit_labels','resonance','rotes','xp_log',
  'creation_baselines','wonders','wonder_state','gear','weapons','virtues','numina',
  'rituals','artifacts',
  'tenets','practice_ratings','practice_specialties','statblock','vampire'];

const ARRAY_JSON_FIELDS = new Set(['instruments','wonders','gear','weapons','rituals','artifacts']);

function parseCharacter(row) {
  if (!row) return null;
  const char = { ...row };
  JSON_FIELDS.forEach(f => {
    if (typeof char[f] === 'string') {
      try { char[f] = JSON.parse(char[f]); } catch { char[f] = ARRAY_JSON_FIELDS.has(f) ? [] : {}; }
    }
  });
  return char;
}

function serializeCharacter(data) {
  const out = { ...data };
  if (out.wonder_state !== undefined) {
    let s = out.wonder_state; if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = {}; } }
    out.wonder_state = Wonders.cleanStates(s);
  }
  JSON_FIELDS.forEach(f => {
    if (out[f] !== undefined && typeof out[f] !== 'string') {
      out[f] = JSON.stringify(out[f]);
    }
  });
  delete out.id;
  delete out.user_id;
  delete out.created_at;
  delete out.updated_at;
  // Strip virtual join columns — not real characters table columns
  delete out.linked_chronicle_name;
  delete out.chronicle_storyteller;
  delete out.chronicle_next_session;
  delete out.chronicle_allow_bg_xp;
  delete out.owner_username;
  // Strip computed fields added by GET handler
  delete out.pending_edit;
  // Strip client-side ephemeral fields (prefixed _)
  for (const k of Object.keys(out)) if (k.startsWith('_')) delete out[k];
  // Strip derived in-memory fields that have no DB column
  delete out.practices;  // in-memory string[]; DB uses `practice` (TEXT, comma-separated)
  return out;
}

// ── Fields allowed to be changed via edit-request/approval ───────────────────
const EDITABLE_FIELDS = new Set([
  'name','player','concept','chronicle','affiliation','tradition','faction','essence','nature','demeanor',
  'strength','dexterity','stamina','charisma','manipulation','appearance','perception','intelligence','wits',
  'arete','willpower','quintessence','paradox','paradigm','practice','affinity_sphere','affinity_sphere_2',
  'talents','skills','knowledges','backgrounds','spheres','instruments','specialties',
  'merits','flaws','merit_labels','resonance','rotes','customArchetypes','custom_ability_names',
  'freebie_spent','attr_priority','ability_priority','description','notes','wonders',
  'age','gender','pronouns','motivation','hair','eyes','height','weight','ethnicity','gear','weapons',
  'character_type','virtues','humanity','numina',
  // Sorcerer (see server/sorcerer.js)
  'numina_style','numina_secondary','casting_attribute','affinity_path','rituals','artifacts',
  // Prism of Focus (see server/prism.js)
  'focus_mode','tenets','paradigm_preset','practice_ratings','practice_specialties',
  // Nephandi (see server/nephandi.js) — the sect itself lives in `tradition`
  'nephandi_origin','nephandi_prior_affiliation','nephandi_prior_faction','pact_rating',
  // Free Build (see server/freebuild.js) — a build mode, not a character type
  'build_mode','build_freebies',
  // NPC stat blocks (see server/statblock.js)
  'statblock','npc_template',
  // V20 vampires (see server/vampire.js)
  'vampire',
]);

// ── Columns a plain POST / PUT may write ──────────────────────────────────────
// In-play sheet state and cosmetic fields: always applied directly for the owner,
// even on chronicle-linked characters (health, Willpower spent, gear, bio …).
const SHEET_STATE_FIELDS = new Set([
  'health_track','health_dead','willpower_spent','quintessence','paradox','resonance',
  'rotes','description','notes','age','gender','pronouns','motivation','hair','eyes','height','weight','ethnicity',
  'gear','weapons','allow_bg_xp','wonder_state',
]);
// Everything a direct write may touch. Deliberately excludes xp_earned / xp_log
// (XP routes only), user_id / chronicle_id / timestamps (server-managed) and
// any column not listed here.
const WRITABLE_FIELDS = new Set([...EDITABLE_FIELDS, ...SHEET_STATE_FIELDS, 'is_draft', 'creation_baselines']);

function pickFields(data, allowed) {
  const out = {};
  for (const k of Object.keys(data)) if (allowed.has(k)) out[k] = data[k];
  if ('is_draft' in out) out.is_draft = out.is_draft ? 1 : 0;
  return out;
}

function isChronicleST(req, chronicleId) {
  if (!chronicleId) return false;
  const chron = db.prepare('SELECT id, user_id FROM chronicles WHERE id = ?').get(chronicleId);
  return !!chron && ST.isST(chron, req.session.userId);
}

// Who may write to a character's sheet without the Storyteller's approval: its
// owner while it is in no chronicle (or still a draft), the chronicle's
// Storytellers, a world's approvers on its NPC sheets, and admins.
function writesDirectly(req, row) {
  return req.session.role === 'admin' || !row.chronicle_id || !!row.is_draft || isChronicleST(req, row.chronicle_id)
    || (!!row.is_npc && ST.mayNpc(row, req.session.userId));
}
// Who may spend, undo and award an NPC's experience besides its owner
const mayRun = (req, row) => req.session.role === 'admin' || row.user_id === req.session.userId || (!!row.is_npc && ST.mayNpc(row, req.session.userId));

// Canonical string form of a column value so stored and proposed values can be
// compared regardless of JSON key order or number/string typing.
function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}
function canonValue(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') {
    if (v.trim() !== '' && !isNaN(v)) return String(Number(v));
    try { const p = JSON.parse(v); if (p && typeof p === 'object') return stableStringify(p); } catch {}
    return v;
  }
  if (typeof v === 'object') return stableStringify(v);
  return String(v);
}

// ── computeDiff: produce a human-readable diff for a pending edit ─────────────
function computeDiff(originalRow, proposed) {
  const orig = parseCharacter(originalRow);
  const diff = [];

  const SCALARS = [
    { key:'strength',      label:'Strength' },     { key:'dexterity',    label:'Dexterity' },
    { key:'stamina',       label:'Stamina' },       { key:'charisma',     label:'Charisma' },
    { key:'manipulation',  label:'Manipulation' },  { key:'appearance',   label:'Appearance' },
    { key:'perception',    label:'Perception' },    { key:'intelligence', label:'Intelligence' },
    { key:'wits',          label:'Wits' },          { key:'arete',        label:'Arete' },
    { key:'willpower',     label:'Willpower' },     { key:'quintessence', label:'Quintessence' },
    { key:'paradox',       label:'Paradox' },
    { key:'pact_rating',   label:'Infernal Pact' },
  ];
  const TEXTS = [
    { key:'name',          label:'Name' },          { key:'player',       label:'Player' },
    { key:'concept',       label:'Concept' },        { key:'affiliation',  label:'Affiliation' },
    { key:'tradition',     label:'Tradition' },      { key:'faction',      label:'Faction' },
    { key:'essence',       label:'Essence' },        { key:'nature',       label:'Nature' },
    { key:'demeanor',      label:'Demeanor' },       { key:'paradigm',     label:'Paradigm' },
    { key:'practice',      label:'Practice' },       { key:'affinity_sphere', label:'Affinity Sphere' }, { key:'affinity_sphere_2', label:'Second Affinity Sphere' },
    { key:'focus_mode',    label:'Focus Mode' },
    { key:'nephandi_origin', label:'Nephandic Origin' },
    { key:'nephandi_prior_affiliation', label:'Prior Allegiance' },
    { key:'nephandi_prior_faction', label:'Prior Faction' },
  ];
  const OBJ_TRAITS = [
    { key:'talents',     label:'Talent' },  { key:'skills',      label:'Skill' },
    { key:'knowledges',  label:'Knowledge'},{ key:'backgrounds', label:'Background' },
    { key:'spheres',     label:'Sphere' },  { key:'merits',      label:'Merit' },
    { key:'flaws',       label:'Flaw' },
    { key:'practice_ratings', label:'Practice (Prism)', names: id => PRISM.practiceById(id)?.name },
  ];

  SCALARS.forEach(({ key, label }) => {
    const before = orig[key] ?? 0;
    const after  = proposed[key] ?? 0;
    if (Number(before) !== Number(after)) diff.push({ field: key, label, before: Number(before), after: Number(after), type: 'scalar' });
  });
  TEXTS.forEach(({ key, label }) => {
    const before = (orig[key] || '').trim();
    const after  = (proposed[key] || '').trim();
    if (before !== after) diff.push({ field: key, label, before, after, type: 'text' });
  });
  OBJ_TRAITS.forEach(({ key, label, names }) => {
    const o = orig[key] || {};
    const p = proposed[key] || {};
    const keys = new Set([...Object.keys(o), ...Object.keys(p)]);
    keys.forEach(k => {
      const before = o[k] || 0, after = p[k] || 0;
      if (Number(before) !== Number(after)) {
        const niceName = (names && names(k)) || k.replace(/([A-Z])/g,' $1').replace(/^\w/,c=>c.toUpperCase()).trim();
        diff.push({ field:`${key}.${k}`, label:`${label}: ${niceName}`, before: Number(before), after: Number(after), type:'trait' });
      }
    });
  });
  // Prism tenets: one text row per category that changed
  {
    const o = orig.tenets || {}, p = proposed.tenets || {};
    PRISM.TENET_CATEGORIES.forEach(cat => {
      const before = o[cat.id] ? (PRISM.tenetById(o[cat.id])?.name || o[cat.id]) : '';
      const after  = p[cat.id] ? (PRISM.tenetById(p[cat.id])?.name || p[cat.id]) : '';
      if (before !== after) diff.push({ field:`tenets.${cat.id}`, label:`Tenet: ${cat.name}`, before, after, type:'text' });
    });
  }
  if (orig.character_type === Vamp.TYPE) diff.push(...Vamp.describeChanges(orig.vampire, proposed.vampire));
  return diff;
}

const SUMMARY_COLS = `characters.id, characters.user_id, characters.name, characters.player, characters.chronicle, characters.concept, characters.affiliation,
  characters.tradition, characters.essence, characters.character_type, characters.numina_style, characters.arete, characters.willpower, characters.willpower_spent, characters.quintessence, characters.paradox, characters.health_track, characters.is_draft, characters.is_npc, characters.npc_template,
  json_extract(characters.statblock, '$.category') AS sb_category, json_extract(characters.statblock, '$.model') AS sb_model,
  json_extract(characters.statblock, '$.template') AS sb_template, json_extract(characters.vampire, '$.clan') AS vp_clan, characters.created_at, characters.updated_at, characters.chronicle_id`;

// Chronicle join columns & clause (used in list queries)
const CHRON_COLS = `chr.name AS linked_chronicle_name, cu.username AS chronicle_storyteller, chr.next_session AS chronicle_next_session, chr.allow_bg_xp AS chronicle_allow_bg_xp`;
const CHRON_JOIN = `LEFT JOIN chronicles chr ON chr.id = characters.chronicle_id LEFT JOIN users cu ON cu.id = chr.user_id`;

// POST /view — record a character view (fire-and-forget from client)
router.post('/:id/view', (req, res) => {
  try {
    const char = db.prepare('SELECT id, user_id FROM characters WHERE id = ?').get(req.params.id);
    if (!char || char.user_id !== req.session.userId) return res.json({ ok: false });
    db.prepare(`UPDATE characters SET last_viewed_at = CURRENT_TIMESTAMP WHERE id = ?`).run(char.id);
    res.json({ ok: true });
  } catch { res.json({ ok: false }); }
});

// GET /recent[?limit=n] — the current user's last-viewed characters (3 by default, at most 12)
router.get('/recent', (req, res) => {
  try {
    if (req.query.ids) {
      const ids = req.query.ids.split(',').map(Number).filter(n => n > 0).slice(0, 12);
      if (!ids.length) return res.json([]);
      const placeholders = ids.map(() => '?').join(',');
      const rows = db.prepare(
        `SELECT ${SUMMARY_COLS}, ${CHRON_COLS} FROM characters ${CHRON_JOIN}
         WHERE characters.id IN (${placeholders}) AND characters.user_id = ?`
      ).all(...ids, req.session.userId);
      const byId = Object.fromEntries(rows.map(r => [r.id, r]));
      return res.json(ids.map(id => byId[id]).filter(Boolean));
    }
    // Order by last_viewed_at; fall back to updated_at for characters never explicitly viewed
    const rows = db.prepare(
      `SELECT ${SUMMARY_COLS}, ${CHRON_COLS} FROM characters ${CHRON_JOIN}
       WHERE characters.user_id = ?
       ORDER BY COALESCE(characters.last_viewed_at, characters.updated_at) DESC LIMIT ?`
    ).all(req.session.userId, Math.min(Math.max(parseInt(req.query.limit) || 3, 1), 12));
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET /recent/all — last 8 characters across all users (admin only)
router.get('/recent/all', (req, res) => {
  if (req.session.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  try {
    const rows = db.prepare(`
      SELECT characters.id, characters.user_id, characters.name, characters.player,
             characters.chronicle, characters.concept, characters.affiliation,
             characters.tradition, characters.essence, characters.arete,
             characters.willpower, characters.willpower_spent, characters.quintessence,
             characters.paradox, characters.health_track, characters.is_draft,
             characters.created_at, characters.updated_at, characters.chronicle_id,
             u.username AS owner_username,
             ${CHRON_COLS}
      FROM characters
      LEFT JOIN users u ON u.id = characters.user_id
      ${CHRON_JOIN}
      ORDER BY characters.updated_at DESC LIMIT 8
    `).all();
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET /attention-summary — lightweight XP status for each character (for dashboard attention strip)
router.get('/attention-summary', (req, res) => {
  try {
    const rows = db.prepare(
      `SELECT id, name, xp_earned, xp_log, chronicle_id, character_type, is_draft FROM characters WHERE user_id = ?`
    ).all(req.session.userId);

    const summary = rows.map(row => {
      let log = [];
      try { log = JSON.parse(row.xp_log || '[]'); } catch {}
      if (row.character_type === 'vampire' && row.is_draft) return { id: row.id, xp_remaining: 0 };
      const xpSpent = log.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0);
      const hasPending = log.some(e => e.type === 'spend' && !!e.submitted && !e.finalized);
      return {
        id:                   row.id,
        name:                 row.name,
        xp_earned:            row.xp_earned || 0,
        xp_remaining:         (row.xp_earned || 0) - xpSpent,
        has_pending_xp_review: hasPending,
        in_chronicle:         !!row.chronicle_id,
      };
    }).filter(s => s.xp_remaining > 0 || s.has_pending_xp_review);

    res.json(summary);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET all characters for the current user only
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(
      `SELECT ${SUMMARY_COLS}, ${CHRON_COLS} FROM characters ${CHRON_JOIN}
       WHERE characters.user_id = ? ORDER BY characters.updated_at DESC`
    ).all(req.session.userId);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET storyteller notes shared to this character
router.get('/:id/storyteller-notes', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && existing.user_id !== req.session.userId) return res.status(403).json({ error: 'Access denied' });
    const notes = db.prepare(`
      SELECT cn.id, cn.title, cn.body, cn.created_at, cn.updated_at,
             cns.seen_at,
             cr.name AS chronicle_name, u.username AS storyteller
      FROM chronicle_note_shares cns
      JOIN chronicle_notes cn ON cn.id = cns.note_id
      JOIN chronicles cr ON cr.id = cn.chronicle_id
      JOIN users u ON u.id = cr.user_id
      WHERE cns.character_id = ?
      ORDER BY cn.created_at DESC
    `).all(req.params.id);
    res.json(notes);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// POST mark a storyteller note as seen
router.post('/:id/storyteller-notes/:noteId/seen', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && existing.user_id !== req.session.userId) return res.status(403).json({ error: 'Access denied' });
    db.prepare(`
      UPDATE chronicle_note_shares SET seen_at = CURRENT_TIMESTAMP
      WHERE note_id = ? AND character_id = ? AND seen_at IS NULL
    `).run(req.params.noteId, req.params.id);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET single character
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare(`
      SELECT characters.*, ${CHRON_COLS}
      FROM characters ${CHRON_JOIN}
      WHERE characters.id = ?
    `).get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && row.user_id !== req.session.userId && !ST.mayNpc(row, req.session.userId)) return res.status(403).json({ error: 'Access denied' });
    const parsed = parseCharacter(row);
    // Attach pending_edit info for chronicle characters
    if (row.chronicle_id) {
      const pe = db.prepare(
        `SELECT id, submitted_at, status FROM pending_edits WHERE character_id = ? AND status = 'pending' ORDER BY submitted_at DESC LIMIT 1`
      ).get(row.id);
      parsed.pending_edit = pe || null;
      // Its world's encyclopedia may change merits, flaws, Backgrounds and wonders
      parsed._worldRules = require('../world-rules').forChronicle(row.chronicle_id);
    } else {
      parsed.pending_edit = null;
    }
    parsed.edit_direct = writesDirectly(req, row);
    res.json(parsed);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// POST create character
// Blank placeholders on the chronicle's Web for the character's Backgrounds
// (bg-requests.js); never let them stop a save
function bgPlaceholders(id) {
  try { return require('../bg-requests').syncPlaceholders(id); } catch (err) { console.error('placeholders', id, err.message); return 0; }
}

router.post('/', (req, res) => {
  try {
    if (!req.body.name || !req.body.name.trim()) return res.status(400).json({ error: 'Character name is required' });
    if (badType(req.body.character_type)) return res.status(400).json({ error: 'Unknown kind of character' });
    const { join_code, chronicle_id: _cid, _join_code: _jc, override: _ov,
            is_npc: wantsNpc, npc_chronicle_id: npcChronicleId, npc_for: npcFor, ...bodyRest } = req.body;
    normalizeCharacterFocus(bodyRest, null);
    normalizeCharacterSorcerer(bodyRest, null);
    normalizeCharacterNephandi(bodyRest, null);
    normalizeCharacterFreeBuild(bodyRest);
    // Resolve the chronicle up front so the creation rules can be checked before the insert
    let joinChronicleId = null;
    if (join_code && req.session.role !== 'guest') {
      const chron = db.prepare('SELECT id FROM chronicles WHERE join_code = ?').get(join_code.trim().toUpperCase());
      if (chron) joinChronicleId = chron.id;
    }
    // An NPC belongs to one chronicle and may only be made by that chronicle's
    // Storyteller. is_npc is deliberately NOT in WRITABLE_FIELDS: it is set here
    // or not at all, so a player cannot label their own character one.
    let isNpc = 0, sheetFor = null;
    // A player's full sheet for someone their character brought onto the Web
    // (BACKGROUNDS-WEB-PLAN phase 4): an NPC in their character's chronicle,
    // theirs to edit, and the chronicle's Storytellers'
    if (wantsNpc && npcFor && typeof npcFor === 'object') {
      const t = require('../bg-requests').sheetTarget(npcFor.character_id, npcFor.cast_id, req.session.userId, req.session.role === 'admin');
      if (!t.ok) return res.status(t.status).json({ error: t.error });
      sheetFor = t;
      isNpc = 1;
      joinChronicleId = t.chronicleId;
      bodyRest.is_npc = 1;
    } else if (wantsNpc && !npcChronicleId) {
      // A Storyteller's own NPC, in their library rather than any chronicle
      if (req.session.role === 'guest') return res.status(403).json({ error: 'Sign in to keep NPCs' });
      isNpc = 1;
      bodyRest.is_npc = 1;
    } else if (wantsNpc) {
      const cid = parseInt(npcChronicleId, 10);
      if (!cid) return res.status(400).json({ error: 'An NPC needs a chronicle' });
      if (!isChronicleST(req, cid) && req.session.role !== 'admin') {
        return res.status(403).json({ error: 'Only the Storyteller of that Chronicle may create its NPCs' });
      }
      isNpc = 1;
      joinChronicleId = cid;
      bodyRest.is_npc = 1;   // so the rules check sees it (NPCs are exempt from allowFreeBuild)
    }
    const sbError = normalizeCharacterStatblock(bodyRest, null, { isNpc }) || normalizeCharacterVampire(bodyRest, null, { isNpc })
      || (joinChronicleId && vampireAdmission(bodyRest.character_type, { isNpc, rules: chronRules(joinChronicleId), privileged: req.session.role === 'admin' || isChronicleST(req, joinChronicleId) }));
    if (sbError) return res.status(400).json({ error: sbError });
    // Free Build is exempt from budgets and caps but NOT from the Chronicle's
    // admission rules — validate-character.js draws that line, so the check
    // runs for every character and a barred Free Build is still refused here.
    const check = Rules.check(bodyRest, joinChronicleId, { creation: true });
    const rejected = Rules.gate(req, check, { characterName: req.body.name, isDraft: !!bodyRest.is_draft, canOverride: req.session.role === 'admin' || (joinChronicleId && isChronicleST(req, joinChronicleId)) });
    if (rejected) return res.status(400).json(rejected);
    const data = pickFields(serializeCharacter(bodyRest), WRITABLE_FIELDS);
    data.user_id = req.session.userId;
    data.is_npc = isNpc;
    const cols = Object.keys(data).join(', ');
    const placeholders = Object.keys(data).map(k => `@${k}`).join(', ');
    const result = db.prepare(`INSERT INTO characters (${cols}) VALUES (${placeholders})`).run(data);
    // Link chronicle via join code if provided (guests may not join chronicles)
    if (joinChronicleId) {
      db.prepare('UPDATE characters SET chronicle_id = ? WHERE id = ?').run(joinChronicleId, result.lastInsertRowid);
    }
    if (sheetFor) db.prepare('UPDATE setting_cast SET character_id = ? WHERE id = ?').run(result.lastInsertRowid, sheetFor.cast.id);
    if (joinChronicleId) require('../cabals').onCharacterChronicle(Number(result.lastInsertRowid));   // into the chronicle's cabal
    // Joining a chronicle in a world makes its player a member of the world
    const joinedWorld = joinChronicleId ? Worlds.onCharacterJoined(joinChronicleId, data.user_id || req.session.userId) : null;
    const placed = bgPlaceholders(result.lastInsertRowid);
    const created = db.prepare('SELECT * FROM characters WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ ...parseCharacter(created), edit_direct: writesDirectly(req, created), _violations: { errors: check.errors, warnings: check.warnings }, ...(joinedWorld ? { _joined_world: joinedWorld } : {}), ...(placed ? { _bg_placeholders: placed } : {}) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// PUT update character
router.put('/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && existing.user_id !== req.session.userId && !ST.mayNpc(existing, req.session.userId)) return res.status(403).json({ error: 'Access denied' });

    // Extract chronicle fields before serializing — not character columns
    const { join_code, chronicle_id: _ignored, _join_code: _jc, override: _ov, removed_wonder: removedWonder, ...rest } = req.body;
    if (rest.gear) rest.gear = Crafts.keepMade(existing, rest.gear, removedWonder);

    // Resolve join code → chronicle_id (guests may not join chronicles); applied after the rules check
    let targetChronicleId = existing.chronicle_id;
    let chronicleChange = null;
    if (join_code !== undefined && req.session.role !== 'guest') {
      const code = (join_code || '').trim().toUpperCase();
      if (code) {
        const chronicle = db.prepare('SELECT id FROM chronicles WHERE join_code = ?').get(code);
        if (chronicle) { targetChronicleId = chronicle.id; chronicleChange = chronicle.id; }
      } else {
        targetChronicleId = null; chronicleChange = 0;
      }
    }

    // Refuse a change TO an unknown kind (an odd old value is left alone, so it can't block edits)
    if (rest.character_type !== existing.character_type && badType(rest.character_type)) return res.status(400).json({ error: 'Unknown kind of character' });
    normalizeCharacterFocus(rest, existing);
    normalizeCharacterSorcerer(rest, existing);
    normalizeCharacterNephandi(rest, existing);
    normalizeCharacterFreeBuild(rest, existing);
    const privileged = isAdmin || (!!existing.chronicle_id && isChronicleST(req, existing.chronicle_id));
    const newType = rest.character_type !== undefined ? rest.character_type : existing.character_type;
    const sbError = normalizeCharacterStatblock(rest, existing) || normalizeCharacterVampire(rest, existing, { privileged })
      // Into a chronicle (joining, or becoming a vampire in one): does it take vampire players?
      || ((chronicleChange || (targetChronicleId && newType !== existing.character_type))
        && vampireAdmission(newType, { isNpc: !!existing.is_npc, rules: chronRules(targetChronicleId), privileged: isAdmin || isChronicleST(req, targetChronicleId) }));
    if (sbError) return res.status(400).json({ error: sbError });
    const willBeDraft = rest.is_draft !== undefined ? !!rest.is_draft : !!existing.is_draft;
    const mergedRow = { ...parseCharacter(existing), ...rest };
    const check = Rules.check(mergedRow, targetChronicleId, { creation: !!existing.is_draft });
    const rejected = Rules.gate(req, check, { characterName: existing.name, isDraft: willBeDraft, canOverride: isAdmin || (targetChronicleId && isChronicleST(req, targetChronicleId)) });
    if (rejected) return res.status(400).json(rejected);
    if (chronicleChange !== null) {
      db.prepare('UPDATE characters SET chronicle_id = ? WHERE id = ?').run(chronicleChange || null, req.params.id);
      if (chronicleChange) res.locals.joinedWorld = Worlds.onCharacterJoined(chronicleChange, existing.user_id);
      require('../cabals').onCharacterChronicle(existing.id, existing.chronicle_id);   // into the new chronicle's cabal, out of the old one's
    }
    const violations = { errors: check.errors, warnings: check.warnings };

    const data = serializeCharacter(rest);
    const applyDirect = (vals) => {
      const keys = Object.keys(vals);
      if (!keys.length) return;
      const sets = keys.map(k => `${k} = @${k}`).join(', ');
      db.prepare(`UPDATE characters SET ${sets} WHERE id = @_id`).run({ ...vals, _id: existing.id });
    };

    // Owners of unlinked characters, drafts still in the creation wizard, the
    // chronicle's Storyteller and admins write directly (whitelisted columns only).
    const direct = writesDirectly(req, existing);
    if (direct) {
      applyDirect(pickFields(data, WRITABLE_FIELDS));
      const placed = bgPlaceholders(existing.id);
      const updated = db.prepare('SELECT * FROM characters WHERE id = ?').get(existing.id);
      return res.json({ ...parseCharacter(updated), edit_direct: writesDirectly(req, updated), _violations: violations, ...(res.locals.joinedWorld ? { _joined_world: res.locals.joinedWorld } : {}), ...(placed ? { _bg_placeholders: placed } : {}) });
    }

    // Finalized chronicle-linked character owned by a player: in-play sheet state
    // is applied directly, every other trait/identity change goes to pending_edits
    // for Storyteller approval (same path as POST /:id/edit-request).
    applyDirect(pickFields(data, SHEET_STATE_FIELDS));

    const changedKeys = Object.keys(data).filter(k =>
      EDITABLE_FIELDS.has(k) && !SHEET_STATE_FIELDS.has(k) && canonValue(existing[k]) !== canonValue(data[k]));

    let queued = null;
    if (changedKeys.length) {
      const existingPending = db.prepare(
        `SELECT id FROM pending_edits WHERE character_id = ? AND status = 'pending'`
      ).get(existing.id);
      if (existingPending) {
        return res.status(409).json({ error: 'A pending edit already exists for this character. Wait for Storyteller review.' });
      }
      const proposed = { ...parseCharacter(existing) };
      changedKeys.forEach(k => { proposed[k] = rest[k]; });
      const diff = computeDiff(existing, proposed);
      const snapshot = {};
      changedKeys.forEach(k => { snapshot[k] = data[k]; });
      const result = db.prepare(
        `INSERT INTO pending_edits (character_id, chronicle_id, user_id, char_snapshot, diff_summary, reason)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(existing.id, existing.chronicle_id, req.session.userId, JSON.stringify(snapshot), JSON.stringify(diff),
            String(rest.reason || '').slice(0, 1000));
      queued = result.lastInsertRowid;
    }

    const updated = parseCharacter(db.prepare('SELECT * FROM characters WHERE id = ?').get(existing.id));
    updated.pending_edit = db.prepare(
      `SELECT id, submitted_at, status FROM pending_edits WHERE character_id = ? AND status = 'pending' ORDER BY submitted_at DESC LIMIT 1`
    ).get(existing.id) || null;
    if (queued) updated.pending_edit_queued = true;
    if (res.locals.joinedWorld) updated._joined_world = res.locals.joinedWorld;
    res.json(updated);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// DELETE character
// ── Copy an NPC ───────────────────────────────────────────────────────────────
// Into one of the requester's chronicles, into their own library (no chronicle),
// or as a reusable template. Whoever may edit the NPC may copy it; the copy is
// the requester's. Only NPCs: a player's character is never duplicated this way.
const NOT_COPIED = new Set(['id', 'user_id', 'chronicle_id', 'created_at', 'updated_at', 'xp_earned', 'xp_spent', 'xp_log',
  'is_draft', 'is_npc', 'npc_template', 'join_code']);
router.post('/:id/copy', (req, res) => {
  try {
    if (req.session.role === 'guest') return res.status(403).json({ error: 'Sign in to keep NPCs' });
    const src = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!src || !src.is_npc) return res.status(404).json({ error: 'NPC not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && src.user_id !== req.session.userId && !ST.mayNpc(src, req.session.userId)) return res.status(403).json({ error: 'Access denied' });
    const cid = req.body.npc_chronicle_id ? parseInt(req.body.npc_chronicle_id, 10) : null;
    if (cid && !isChronicleST(req, cid) && !isAdmin) return res.status(403).json({ error: 'Only the Storyteller of that Chronicle may add its NPCs' });
    const template = !!req.body.template && !cid;
    const cols = db.prepare('PRAGMA table_info(characters)').all().map(c => c.name).filter(c => !NOT_COPIED.has(c));
    const data = {};
    for (const c of cols) data[c] = src[c];
    if (req.body.name && String(req.body.name).trim()) data.name = String(req.body.name).trim().slice(0, 120);
    Object.assign(data, { user_id: req.session.userId, chronicle_id: cid, is_npc: 1, is_draft: 0, npc_template: template ? 1 : 0 });
    const keys = Object.keys(data);
    const r = db.prepare(`INSERT INTO characters (${keys.join(', ')}) VALUES (${keys.map(k => '@' + k).join(', ')})`).run(data);
    res.status(201).json(parseCharacter(db.prepare('SELECT * FROM characters WHERE id = ?').get(r.lastInsertRowid)));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not copy the NPC' });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!isAdmin && existing.user_id !== req.session.userId && !ST.mayNpc(existing, req.session.userId)) return res.status(403).json({ error: 'Access denied' });
    db.prepare('DELETE FROM characters WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── POST /api/characters/:id/edit-request — free edit (direct or pending ST) ─
router.post('/:id/edit-request', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Character not found' });
    const direct = writesDirectly(req, existing);
    if (existing.user_id !== req.session.userId && !isChronicleST(req, existing.chronicle_id) && !mayRun(req, existing)) return res.status(403).json({ error: 'Access denied' });
    if (existing.is_draft) return res.status(400).json({ error: 'Use the creator wizard to edit draft characters' });

    const { proposed, reason } = req.body;
    if (!proposed || !proposed.name) return res.status(400).json({ error: 'proposed character data required' });
    normalizeCharacterFocus(proposed, existing);
    normalizeCharacterSorcerer(proposed, existing);
    normalizeCharacterNephandi(proposed, existing);
    normalizeCharacterFreeBuild(proposed, existing);
    const sbError = normalizeCharacterStatblock(proposed, existing) || normalizeCharacterVampire(proposed, existing, { privileged: direct });
    if (sbError) return res.status(400).json({ error: sbError });
    const mergedProposed = { ...parseCharacter(existing), ...proposed };
    const check = Rules.check(mergedProposed, existing.chronicle_id, { creation: false });
    const rejected = Rules.gate(req, check, { characterName: existing.name, isDraft: false, canOverride: req.session.role === 'admin' || isChronicleST(req, existing.chronicle_id) });
    if (rejected) return res.status(400).json(rejected);

    if (direct) {
      // Nobody else to ask — apply directly
      const data = serializeCharacter(proposed);
      // Only update editable fields
      const allowed = Object.keys(data).filter(k => EDITABLE_FIELDS.has(k));
      if (!allowed.length) return res.status(400).json({ error: 'No editable fields provided' });
      const sets = allowed.map(k => `${k} = @${k}`).join(', ');
      const vals = Object.fromEntries(allowed.map(k => [k, data[k]]));
      db.prepare(`UPDATE characters SET ${sets}, updated_at = CURRENT_TIMESTAMP WHERE id = @_id`).run({ ...vals, _id: existing.id });
      const updated = db.prepare('SELECT * FROM characters WHERE id = ?').get(existing.id);
      return res.json({ ok: true, applied: true, char: parseCharacter(updated) });
    }

    // Chronicle character — queue for ST approval
    const existing_pending = db.prepare(
      `SELECT id FROM pending_edits WHERE character_id = ? AND status = 'pending'`
    ).get(existing.id);
    if (existing_pending) {
      return res.status(409).json({ error: 'A pending edit already exists for this character. Wait for Storyteller review.' });
    }

    const diff = computeDiff(existing, mergedProposed);   // only what changed need be sent
    const snapshot = JSON.stringify(serializeCharacter(proposed));

    const result = db.prepare(
      `INSERT INTO pending_edits (character_id, chronicle_id, user_id, char_snapshot, diff_summary, reason)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(existing.id, existing.chronicle_id, req.session.userId, snapshot, JSON.stringify(diff), (reason || '').slice(0, 1000));

    return res.json({ ok: true, applied: false, pending_edit_id: result.lastInsertRowid });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── POST /:id/wonders/use — roll one of its Wonders ──────────────────────────
// In-play state, like health: whoever may keep the sheet may do it.
router.post('/:id/wonders/use', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Character not found' });
    if (!mayRun(req, row) && !isChronicleST(req, row.chronicle_id)) return res.status(403).json({ error: 'Access denied' });
    const { status, ...out } = Wonders.use(row, req.body || {}, req.session.userId);
    res.status(status).json(out);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── XP: whitelisted column sets to prevent SQL injection ─────────────────────
const SCALAR_TRAIT_COLS = new Set([
  'strength','dexterity','stamina','charisma','manipulation','appearance',
  'perception','intelligence','wits','arete','willpower',
]);
const JSON_TRAIT_COLS = new Set(['talents','skills','knowledges','backgrounds','spheres']);
const ABILITY_COLS = new Set(['talents','skills','knowledges']);
const M20DATA = require(require('path').join(__dirname, '..', '..', 'public', 'js', 'data.js'));
const KNOWN_ABILITY_IDS = new Set(['TALENTS','SKILLS','KNOWLEDGES','SECONDARY_TALENTS','SECONDARY_SKILLS','SECONDARY_KNOWLEDGES']
  .flatMap(k => (M20DATA[k] || []).map(a => a.id)));
function isKnownAbilityKey(charRow, col, key) {
  if (KNOWN_ABILITY_IDS.has(key)) return true;
  try { if (Object.prototype.hasOwnProperty.call(JSON.parse(charRow.custom_ability_names || '{}'), key)) return true; } catch {}
  try { const cur = JSON.parse(charRow[col] || '{}'); if (Object.prototype.hasOwnProperty.call(cur, key)) return true; } catch {}
  if (charRow.chronicle_id) {
    const chron = db.prepare('SELECT rules FROM chronicles WHERE id = ?').get(charRow.chronicle_id);
    try { if ((JSON.parse(chron?.rules || '{}').customAbilities || []).some(a => a.id === key)) return true; } catch {}
  }
  return false;
}

// ── POST /api/characters/:id/xp/award — add XP to character pool ─────────────
router.post('/:id/xp/award', (req, res) => {
  try {
    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!mayRun(req, char)) return res.status(403).json({ error: 'Access denied' });

    // Chronicle characters: only the chronicle's ST (or admin) may award XP
    if (char.chronicle_id && !isAdmin) {
      const chron = db.prepare('SELECT id, user_id FROM chronicles WHERE id = ?').get(char.chronicle_id);
      if (!chron || !ST.isST(chron, req.session.userId)) {
        return res.status(403).json({ error: 'XP can only be awarded by the Chronicle Storyteller.' });
      }
    }

    const { amount, note } = req.body;
    const amt = parseInt(amount);
    if (!amt || amt < 1 || amt > 1000) return res.status(400).json({ error: 'Invalid XP amount' });

    const xpLog = JSON.parse(char.xp_log || '[]');
    xpLog.push({ type: 'award', amount: amt, note: (note || '').slice(0, 200), date: new Date().toISOString() });
    const newEarned = (char.xp_earned || 0) + amt;

    db.prepare(`UPDATE characters SET xp_earned = ?, xp_log = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(newEarned, JSON.stringify(xpLog), char.id);
    res.json({ xp_earned: newEarned, xp_log: xpLog });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── POST /api/characters/:id/xp/spend — spend XP to raise a trait ────────────
router.post('/:id/xp/spend', (req, res) => {
  try {
    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!mayRun(req, char)) return res.status(403).json({ error: 'Access denied' });

    const { trait_group, trait_col, trait_key, trait_label, from: fromVal, to: toVal, cost } = req.body;
    if (!trait_group || !trait_key || typeof cost !== 'number' || typeof fromVal !== 'number' || typeof toVal !== 'number') {
      return res.status(400).json({ error: 'Invalid request body' });
    }
    if (toVal !== fromVal + 1) return res.status(400).json({ error: 'Can only raise one dot at a time' });
    const isPrismSpend = PrismXp.XP_GROUPS.has(trait_group);
    // Adding a tenet to an empty category and the Practice dot that comes with Arete are free; every other spend costs at least 1 XP
    if (cost < 1 && !(isPrismSpend && cost === 0)) return res.status(400).json({ error: 'Invalid cost' });
    if (cost < 0) return res.status(400).json({ error: 'Invalid cost' });
    const isVampSpend = trait_group === Vamp.XP_GROUP;
    if (isVampSpend !== (char.character_type === Vamp.TYPE)) return res.status(400).json({ error: 'Invalid trait group' });
    const isSorcSpend = Sorc.XP_GROUPS.has(trait_group);
    if (isPrismSpend) {
      let prismRules = {};
      if (char.chronicle_id) {
        const chron = db.prepare('SELECT rules FROM chronicles WHERE id = ?').get(char.chronicle_id);
        try { prismRules = JSON.parse(chron?.rules || '{}').prism || {}; } catch {}
      }
      const err = PrismXp.validateXpSpend(char, req.body, prismRules, isAdmin);
      if (err) return res.status(400).json({ error: err });
    }
    if (trait_key === 'arete' && !trait_col && !isAdmin) { const err = PrismXp.validateAreteSpend(char, toVal); if (err) return res.status(400).json({ error: err }); }
    if (isSorcSpend) { const err = Sorc.validateXpSpend(char, req.body); if (err) return res.status(400).json({ error: err }); }
    if (!isSorcSpend && !isPrismSpend && !isVampSpend && trait_col && !JSON_TRAIT_COLS.has(trait_col)) return res.status(400).json({ error: 'Invalid trait column' });
    // Ability columns: the key must be a known ability, one of the character's custom abilities,
    // or a chronicle custom ability — never an arbitrary string.
    if (!isVampSpend && trait_col && ABILITY_COLS.has(trait_col) && !isKnownAbilityKey(char, trait_col, trait_key)) {
      return res.status(400).json({ error: 'Unknown ability' });
    }
    if (!isSorcSpend && !isPrismSpend && !isVampSpend && !trait_col && trait_group !== 'resonance' && !SCALAR_TRAIT_COLS.has(trait_key)) {
      return res.status(400).json({ error: 'Invalid trait key' });
    }

    // Check available XP
    const xpLog = JSON.parse(char.xp_log || '[]');
    const xpSpent = xpLog.filter(e => e.type === 'spend').reduce((s, e) => s + e.cost, 0);
    const xpAvailable = (char.xp_earned || 0) - xpSpent;
    if (cost > xpAvailable) return res.status(400).json({ error: `Not enough XP (have ${xpAvailable}, need ${cost})` });

    // Apply trait update
    const prismEntry = isPrismSpend ? {
      trait_group, trait_key, from: fromVal, to: toVal,
      ...(trait_group === 'tenet' ? { tenet_from: String(req.body.tenet_from || ''), tenet_to: String(req.body.tenet || ''), preset_before: char.paradigm_preset || '' } : {}),
    } : null;
    let vampire = null;
    if (isVampSpend) {
      // Its traits are one JSON: approving an edit sent before this raise would take the raise away
      if (db.prepare(`SELECT 1 FROM pending_edits WHERE character_id = ? AND status = 'pending'`).get(char.id)) return res.status(409).json({ error: 'An edit is waiting for your Storyteller. Spend experience once it has been reviewed.' });
      const r = Vamp.spend(char, req.body);
      if (r.error) return res.status(400).json({ error: r.error });
      Vamp.writeTraits(db, char.id, vampire = r.vampire);
    } else if (isPrismSpend) {
      PrismXp.writeXpUpdates(db, char.id, PrismXp.applyXpSpend(char, prismEntry, 1));
    } else if (isSorcSpend) {
      const entry = { trait_group, trait_key, from: fromVal, to: toVal, ritual: req.body.ritual, value: req.body.value };
      const up = Sorc.applyXpSpend(char, entry, 1);
      if (up) db.prepare(`UPDATE characters SET ${up.col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(up.value, char.id);
    } else if (SCALAR_TRAIT_COLS.has(trait_key) && !trait_col) {
      db.prepare(`UPDATE characters SET ${trait_key} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(toVal, char.id);
    } else if (trait_col && JSON_TRAIT_COLS.has(trait_col)) {
      const jsonData = JSON.parse(char[trait_col] || '{}');
      jsonData[trait_key] = toVal;
      db.prepare(`UPDATE characters SET ${trait_col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(JSON.stringify(jsonData), char.id);
    } else if (trait_group === 'resonance') {
      const resonance = JSON.parse(char.resonance || '[]');
      const idx = parseInt(trait_key);
      if (!isNaN(idx) && resonance[idx]) {
        resonance[idx].rating = toVal;
        db.prepare(`UPDATE characters SET resonance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .run(JSON.stringify(resonance), char.id);
      }
    }

    // Append spend to log
    xpLog.push({
      type: 'spend', trait_group, trait_col: isVampSpend ? null : trait_col || null,
      trait_key, trait_label: (trait_label || trait_key).replace(/<[^>]+>/g, ''),
      from: fromVal, to: toVal, cost, date: new Date().toISOString(),
      ...(isSorcSpend && trait_group === 'ritual' ? { ritual: { id: String(req.body.ritual.id || ''), path: String(req.body.ritual.path), name: String(req.body.ritual.name || '').slice(0, 80), level: parseInt(req.body.ritual.level, 10) || 1, notes: String(req.body.ritual.notes || '').slice(0, 2000) } } : {}),
      ...(isSorcSpend && trait_group === 'numina_style' ? { value: req.body.value } : {}),
      ...(isPrismSpend && trait_group === 'tenet' ? { tenet_from: prismEntry.tenet_from, tenet_to: prismEntry.tenet_to, preset_before: prismEntry.preset_before } : {}),
    });
    db.prepare(`UPDATE characters SET xp_log = ? WHERE id = ?`).run(JSON.stringify(xpLog), char.id);
    res.json({ ok: true, xp_log: xpLog, ...(vampire ? { vampire } : {}) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── DELETE /api/characters/:id/xp/:logIndex — undo a specific spend ──────────
router.delete('/:id/xp/:logIndex', (req, res) => {
  try {
    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!mayRun(req, char)) return res.status(403).json({ error: 'Access denied' });

    const logIndex = parseInt(req.params.logIndex);
    const xpLog = JSON.parse(char.xp_log || '[]');
    if (isNaN(logIndex) || logIndex < 0 || logIndex >= xpLog.length) {
      return res.status(400).json({ error: 'Invalid log index' });
    }
    const entry = xpLog[logIndex];
    if (entry.type !== 'spend') return res.status(400).json({ error: 'Can only undo spend entries' });
    if (entry.finalized)        return res.status(400).json({ error: 'Cannot undo a finalized expenditure' });
    if (entry.submitted)        return res.status(400).json({ error: 'Cannot undo a submitted expenditure — it is awaiting Storyteller review' });

    const held = PrismXp.validateUndo(char, entry);
    if (held) return res.status(400).json({ error: held });

    // Revert trait to the pre-spend value stored in the log entry
    const { trait_group, trait_col, trait_key, from: fromVal } = entry;
    if (trait_group === Vamp.XP_GROUP) {
      const r = Vamp.unspend(char, entry);
      if (r.error) return res.status(400).json({ error: r.error });
      Vamp.writeTraits(db, char.id, r.vampire);
    } else if (PrismXp.XP_GROUPS.has(trait_group)) {
      PrismXp.writeXpUpdates(db, char.id, PrismXp.applyXpSpend(char, entry, -1));
    } else if (Sorc.XP_GROUPS.has(trait_group)) {
      const up = Sorc.applyXpSpend(char, entry, -1);
      if (up) db.prepare(`UPDATE characters SET ${up.col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(up.value, char.id);
    } else if (trait_col && JSON_TRAIT_COLS.has(trait_col)) {
      const jsonData = JSON.parse(char[trait_col] || '{}');
      jsonData[trait_key] = fromVal;
      db.prepare(`UPDATE characters SET ${trait_col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(JSON.stringify(jsonData), char.id);
    } else if (SCALAR_TRAIT_COLS.has(trait_key) && !trait_col) {
      db.prepare(`UPDATE characters SET ${trait_key} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(fromVal, char.id);
    } else if (trait_group === 'resonance') {
      const resonance = JSON.parse(char.resonance || '[]');
      const idx = parseInt(trait_key);
      if (!isNaN(idx) && resonance[idx]) {
        resonance[idx].rating = fromVal;
        db.prepare(`UPDATE characters SET resonance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .run(JSON.stringify(resonance), char.id);
      }
    }

    xpLog.splice(logIndex, 1);
    db.prepare(`UPDATE characters SET xp_log = ? WHERE id = ?`).run(JSON.stringify(xpLog), char.id);
    res.json({ ok: true, xp_log: xpLog });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── POST /api/characters/:id/xp/finalize — lock all pending spends ────────────
router.post('/:id/xp/finalize', (req, res) => {
  try {
    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!mayRun(req, char)) return res.status(403).json({ error: 'Access denied' });

    const xpLog = JSON.parse(char.xp_log || '[]');
    let count = 0;
    xpLog.forEach(e => { if (e.type === 'spend' && !e.finalized) { e.finalized = true; count++; } });

    db.prepare(`UPDATE characters SET xp_log = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(JSON.stringify(xpLog), char.id);
    res.json({ ok: true, xp_log: xpLog, finalized_count: count });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── POST /api/characters/:id/xp/submit — submit pending spends to ST ─────────
router.post('/:id/xp/submit', (req, res) => {
  try {
    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    const isAdmin = req.session.role === 'admin';
    if (!mayRun(req, char)) return res.status(403).json({ error: 'Access denied' });

    const xpLog = JSON.parse(char.xp_log || '[]');
    let count = 0;
    xpLog.forEach(e => {
      if (e.type === 'spend' && !e.submitted && !e.finalized) {
        e.submitted = true;
        count++;
      }
    });

    db.prepare(`UPDATE characters SET xp_log = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(JSON.stringify(xpLog), char.id);
    res.json({ ok: true, xp_log: xpLog, submitted_count: count });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
module.exports.EDITABLE_FIELDS = EDITABLE_FIELDS;   // what a Storyteller's approval may write (chronicles.js)
