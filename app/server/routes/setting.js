// Living setting: the Storyteller's routes for one setting (factions, cast,
// places, relations, calendar, goals, tables, reveals, turns). Mounted twice
// (see routes/living-settings.js): at /api/living-settings/:sid/setting and, for
// compatibility, at /api/chronicles/:id/setting. Either way the mount resolves
// req.setting first and checks it is the user's (or the user is an admin).
// Players get a filtered view from routes/setting-players.js instead.
const express = require('express');
const db      = require('../db');
const S       = require('../setting');
const Turns   = require('../setting-turns');
const Engine  = require('../../public/js/setting-engine');
const Astro   = require('../../public/js/setting-astro');
const Tables  = require('../../public/js/setting-tables');
const Downtime = require('../../public/js/setting-downtime');
const Players = require('../setting-players');
const Crafts   = require('../wonder-crafts');
const Web     = require('../setting-web');
const Portraits = require('../setting-portraits');
const Prep    = require('../session-prep');
const Cabals  = require('../cabals');
const BgRequests = require('../bg-requests');
const router  = express.Router();

// Worlds phase 6: changes to a setting in a world go in the world's change log.
// One entry per person and setting covers a sitting (half an hour), listing
// what they worked on; moving cards on the map is not worth a line.
const LOG_AREAS = ['clear', 'factions', 'cast', 'places', 'threads', 'links', 'relations', 'goals', 'events', 'calendar', 'turns', 'tables', 'reveals', 'ties', 'portraits', 'prep', 'requests'];
router.use((req, res, next) => {
  const s = req.setting;
  if (req.method === 'GET' || !s || !s.world_id) return next();
  const area = (req.path.split('/')[1] || '').toLowerCase();
  if (!LOG_AREAS.includes(area)) return next();
  res.on('finish', () => {
    if (res.statusCode >= 300) return;
    try {
      const uid = req.session.userId;
      const last = db.prepare(`SELECT id, detail FROM world_log WHERE world_id = ? AND user_id = ? AND action = 'setting-edit'
        AND at >= datetime('now', '-30 minutes') ORDER BY id DESC LIMIT 1`).get(s.world_id, uid);
      const d = last ? JSON.parse(last.detail || '{}') : null;
      if (d && d.sid === s.id) {
        if (!d.areas.includes(area)) d.areas.push(area);
        d.count = (d.count || 1) + 1;
        db.prepare('UPDATE world_log SET detail = ?, at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(d), last.id);
      } else {
        require('../worlds').log(s.world_id, uid, 'setting-edit', { sid: s.id, setting: s.name, areas: [area], count: 1 });
      }
    } catch (e) { console.error('world log', e.message); }
  });
  next();
});

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

const loadSetting = req => req.setting;

const getFaction = (cid, fid) => db.prepare('SELECT * FROM setting_factions WHERE id = ? AND setting_id = ?').get(fid, cid);
const getCast    = (cid, kid) => db.prepare('SELECT * FROM setting_cast WHERE id = ? AND setting_id = ?').get(kid, cid);
const getPlace   = (cid, pid) => db.prepare('SELECT * FROM setting_places WHERE id = ? AND setting_id = ?').get(pid, cid);

// Would making `parentId` the parent of `fid` create a loop?
function createsCycle(cid, fid, parentId) {
  let cur = parentId;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === fid) return true;
    cur = getFaction(cid, cur)?.parent_id || null;
  }
  return false;
}

// Check the foreign ids in a sanitised faction against this setting
function checkFactionRefs(cid, v, fid = null) {
  if (v.parent_id != null) {
    if (!getFaction(cid, v.parent_id)) return 'That parent faction is not in this setting.';
    if (fid && (v.parent_id === fid || createsCycle(cid, fid, v.parent_id))) return 'A faction cannot sit under itself.';
  }
  if (v.leader_cast_id != null && !getCast(cid, v.leader_cast_id)) return 'That leader is not in this setting\'s cast.';
  return null;
}
// NPC sheets the setting's cast may link to: its chronicles' NPCs, and on a
// personal Web the owner's own NPC sheets that belong to no chronicle (or that
// it already links)
function npcSheets(cid) {
  const s = db.prepare('SELECT user_id, character_id FROM settings WHERE id = ?').get(cid);
  return db.prepare(`SELECT id, name, chronicle_id FROM characters WHERE is_npc = 1 AND (chronicle_id IN (SELECT id FROM chronicles WHERE setting_id = ?)
    OR (? AND user_id = ? AND (chronicle_id IS NULL OR id IN (SELECT character_id FROM setting_cast WHERE setting_id = ?)))) ORDER BY name`)
    .all(cid, s?.character_id ? 1 : 0, s?.user_id ?? -1, cid);
}
function checkCastRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this setting.';
  if (v.character_id != null) {
    const ch = npcSheets(cid).find(x => x.id === Number(v.character_id));
    if (!ch) return 'Only NPC sheets from this setting\'s chronicles can be linked.';
  }
  return null;
}

function insert(table, cid, v) {
  const cols = ['setting_id', ...Object.keys(v)];
  return db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(cid, ...Object.values(v)).lastInsertRowid;
}
function update(table, id, v) {
  const keys = Object.keys(v);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .run(...Object.values(v), id);
}

function settingPayload(c) {
  const factions = db.prepare('SELECT * FROM setting_factions WHERE setting_id = ? ORDER BY archived, line, name').all(c.id).map(S.factionOut);
  const cast = db.prepare('SELECT * FROM setting_cast WHERE setting_id = ? ORDER BY name').all(c.id).map(S.castOut);
  const relations = db.prepare('SELECT faction_a, faction_b, value, note FROM setting_relations WHERE setting_id = ?').all(c.id);
  const chronicles = db.prepare('SELECT id, name, is_active FROM chronicles WHERE setting_id = ? ORDER BY name').all(c.id);
  const npc_sheets = npcSheets(c.id);
  const events = db.prepare('SELECT * FROM setting_events WHERE setting_id = ? ORDER BY date, id').all(c.id);
  const sessions = db.prepare(`SELECT s.id, s.number, s.title, s.status, s.ingame_start, s.ingame_end, s.started_at, s.chronicle_id, c.name AS chronicle_name,
                                      s.recap, s.recap_shared
                               FROM chronicle_sessions s JOIN chronicles c ON c.id = s.chronicle_id
                               WHERE c.setting_id = ? ORDER BY s.started_at, s.number`).all(c.id);
  const goals = db.prepare('SELECT * FROM setting_goals WHERE setting_id = ? ORDER BY id').all(c.id).map(S.goalOut);
  const turns = db.prepare(`SELECT id, from_date, to_date, status, report, created_at, committed_at
                            FROM setting_turns WHERE setting_id = ? ORDER BY id DESC LIMIT 100`).all(c.id);
  const places = db.prepare('SELECT * FROM setting_places WHERE setting_id = ? ORDER BY name').all(c.id).map(S.placeOut);
  return {
    setting: S.settingOut(c), chronicles,
    calendar: S.calendarOut(c),
    factions, cast, relations, npc_sheets, events, sessions, goals, turns, places,
    ...webPayload(c.id),
    prep: Prep.nextForSetting(c.id),
    appearances: Prep.appearances(c.id),
    tables: { custom: customEntries(c.id), options: tableOptions(c) },
    players: playersPayload(c.id),
  };
}

// Phase 5: the player characters and everything they have going on
function playersPayload(cid) {
  return {
    pcs: Players.pcs(cid).map(p => ({ id: p.id, name: p.name, chronicle_id: p.chronicle_id })),
    cabals: Cabals.forSetting(cid, Players.pcs(cid).map(p => p.id)),
    reveals: Players.reveals(cid).map(r => ({ id: r.id, kind: r.entity_kind, entity_id: r.entity_id, character_id: r.character_id, stage: r.stage })),
    ties: db.prepare('SELECT * FROM character_ties WHERE setting_id = ? ORDER BY character_id, background').all(cid).map(Players.tieOut),
    links: db.prepare('SELECT * FROM character_links WHERE setting_id = ? ORDER BY character_id, id').all(cid).map(Players.linkOut),
    projects: db.prepare('SELECT * FROM pc_projects WHERE setting_id = ? ORDER BY character_id, id').all(cid).map(Players.projectOut),
    actions: db.prepare("SELECT * FROM downtime_actions WHERE setting_id = ? ORDER BY (status = 'submitted') DESC, id DESC LIMIT 200").all(cid).map(Players.actionOut),
    requests: BgRequests.forSetting(cid),
    ...craftsPayload(cid),
  };
}

// Every Wonder's name, for the actions that work on them, and who can make one
function craftsPayload(cid) {
  const crafts = Players.pcs(cid).flatMap(p => Crafts.names(p.id));
  const makers = db.prepare("SELECT id FROM characters WHERE character_type = 'awakened' AND chronicle_id IN (SELECT id FROM chronicles WHERE setting_id = ?) AND (is_npc IS NULL OR is_npc = 0)").all(cid).map(r => r.id);
  return { crafts, makers };
}

// ── GET /:id/setting — everything the Storyteller's setting workspace needs ──
router.get('/', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    BgRequests.syncSetting(c.id);   // blank placeholders for the players' Background dots
    res.json(settingPayload(c));
  } catch (err) { fail(res, err); }
});

// ── Factions ─────────────────────────────────────────────────────────────────
router.post('/factions', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizeFaction(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkFactionRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_factions', c.id, r.value);
    res.status(201).json(S.factionOut(getFaction(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/factions/:fid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const f = getFaction(c.id, req.params.fid);
    if (!f) return res.status(404).json({ error: 'Faction not found' });
    const r = S.sanitizeFaction(req.body, f);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkFactionRefs(c.id, r.value, f.id);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_factions', f.id, r.value);
    res.json(S.factionOut(getFaction(c.id, f.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/factions/:fid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const f = getFaction(c.id, req.params.fid);
    if (!f) return res.status(404).json({ error: 'Faction not found' });
    // Child factions and cast are kept, unattached (ON DELETE SET NULL); relations go (CASCADE)
    db.transaction(() => {
      db.prepare('DELETE FROM setting_factions WHERE id = ?').run(f.id);
      db.prepare("DELETE FROM setting_reveals WHERE entity_kind = 'faction' AND entity_id = ?").run(f.id);
      // Places it held fall empty (ON DELETE SET NULL); it stops contesting any
      db.prepare('UPDATE setting_places SET controller_id = NULL WHERE setting_id = ? AND controller_id = ?').run(c.id, f.id);
      for (const pl of db.prepare('SELECT id, contested FROM setting_places WHERE setting_id = ?').all(c.id).map(S.placeOut)) {
        if (pl.contested.includes(f.id)) db.prepare('UPDATE setting_places SET contested = ? WHERE id = ?').run(JSON.stringify(pl.contested.filter(x => x !== f.id)), pl.id);
      }
    })();
    Portraits.remove(c.id, 'faction', f.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Cast ─────────────────────────────────────────────────────────────────────
router.post('/cast', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizeCast(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_cast', c.id, r.value);
    res.status(201).json(S.castOut(getCast(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/cast/:kid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    const r = S.sanitizeCast(req.body, k);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_cast', k.id, r.value);
    res.json(S.castOut(getCast(c.id, k.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/cast/:kid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    db.transaction(() => {
      db.prepare('UPDATE setting_factions SET leader_cast_id = NULL WHERE setting_id = ? AND leader_cast_id = ?').run(c.id, k.id);
      db.prepare('DELETE FROM setting_cast WHERE id = ?').run(k.id);
      db.prepare("DELETE FROM setting_reveals WHERE entity_kind = 'cast' AND entity_id = ?").run(k.id);
    })();
    Portraits.remove(c.id, 'cast', k.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Places (phase 6) ─────────────────────────────────────────────────────────
function checkPlaceRefs(cid, v) {
  if (v.controller_id != null && !getFaction(cid, v.controller_id)) return 'That faction is not in this setting.';
  for (const id of v.contested ? JSON.parse(v.contested) : []) if (!getFaction(cid, id)) return 'A contesting faction is not in this setting.';
  return null;
}
router.post('/places', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizePlace(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkPlaceRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_places', c.id, r.value);
    res.status(201).json(S.placeOut(getPlace(c.id, id)));
  } catch (err) { fail(res, err); }
});
router.put('/places/:pid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const pl = getPlace(c.id, req.params.pid);
    if (!pl) return res.status(404).json({ error: 'Place not found' });
    const r = S.sanitizePlace(req.body, pl);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkPlaceRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_places', pl.id, r.value);
    res.json(S.placeOut(getPlace(c.id, pl.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/places/:pid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const pl = getPlace(c.id, req.params.pid);
    if (!pl) return res.status(404).json({ error: 'Place not found' });
    db.transaction(() => {
      // Goals and ties that pointed at it lose the target; a Seize goal with
      // nothing left to seize is paused rather than left unrunnable
      db.prepare("UPDATE setting_goals SET status = 'paused' WHERE setting_id = ? AND target_place_id = ? AND kind = 'seize' AND status = 'active'").run(c.id, pl.id);
      db.prepare('UPDATE setting_goals SET target_place_id = NULL WHERE setting_id = ? AND target_place_id = ?').run(c.id, pl.id);
      db.prepare('UPDATE character_ties SET place_id = NULL WHERE setting_id = ? AND place_id = ?').run(c.id, pl.id);
      db.prepare('DELETE FROM setting_places WHERE id = ?').run(pl.id);
      db.prepare("DELETE FROM setting_reveals WHERE entity_kind = 'place' AND entity_id = ?").run(pl.id);
    })();
    Portraits.remove(c.id, 'place', pl.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Relations: PUT { a, b, value, note } — value 0 with no note clears the pair ──
router.put('/relations', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const key = S.relationKey(req.body.a, req.body.b);
    if (!key) return res.status(400).json({ error: 'Pick two different factions.' });
    if (!getFaction(c.id, key[0]) || !getFaction(c.id, key[1])) return res.status(400).json({ error: 'Both factions must be in this setting.' });
    const value = S.sanitizeRelationValue(req.body.value);
    const note = String(req.body.note ?? '').slice(0, 2000);
    if (value === 0 && !note.trim()) {
      db.prepare('DELETE FROM setting_relations WHERE faction_a = ? AND faction_b = ?').run(...key);
    } else {
      db.prepare(`INSERT INTO setting_relations (setting_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(faction_a, faction_b) DO UPDATE SET value = excluded.value, note = excluded.note`)
        .run(c.id, key[0], key[1], value, note);
    }
    res.json({ faction_a: key[0], faction_b: key[1], value, note });
  } catch (err) { fail(res, err); }
});

// ── The Web: threads, links and map positions ────────────────────────────────
const NODE_TABLE = { faction: 'setting_factions', cast: 'setting_cast', place: 'setting_places', thread: 'setting_threads' };
// Every node of the setting, as a Set of "kind:id"
function nodeKeys(cid) {
  const keys = new Set();
  for (const [kind, t] of Object.entries(NODE_TABLE)) for (const r of db.prepare(`SELECT id FROM ${t} WHERE setting_id = ?`).all(cid)) keys.add(kind + ':' + r.id);
  const pcs = Players.pcs(cid);
  for (const p of pcs) keys.add('pc:' + p.id);
  for (const k of Cabals.forSetting(cid, pcs.map(p => p.id))) keys.add('cabal:' + k.id);
  return keys;
}
function nodeExists(cid, n) {
  if (n.kind === 'pc') return Players.pcs(cid).some(p => p.id === n.id);
  return !!db.prepare(`SELECT 1 FROM ${NODE_TABLE[n.kind]} WHERE id = ? AND setting_id = ?`).get(n.id, cid);
}
const getThread = (cid, tid) => db.prepare('SELECT * FROM setting_threads WHERE id = ? AND setting_id = ?').get(tid, cid);
const getLink   = (cid, lid) => db.prepare('SELECT * FROM setting_links WHERE id = ? AND setting_id = ?').get(lid, cid);

// Links whose ends have both survived (a PC can leave the chronicle)
function webPayload(cid) {
  const keys = nodeKeys(cid);
  const links = db.prepare('SELECT * FROM setting_links WHERE setting_id = ? ORDER BY id').all(cid)
    .filter(l => keys.has(l.a_kind + ':' + l.a_id) && keys.has(l.b_kind + ':' + l.b_id)).map(Web.linkOut);
  const threads = db.prepare('SELECT * FROM setting_threads WHERE setting_id = ? ORDER BY name').all(cid).map(Web.threadOut);
  const layout = db.prepare('SELECT node_kind kind, node_id id, x, y, pinned, w, h, scope, home FROM setting_layout WHERE setting_id = ?').all(cid)
    .filter(n => keys.has(n.kind + ':' + n.id)).map(n => ({ ...n, pinned: !!n.pinned }));
  const portraits = Portraits.list(cid).filter(p => keys.has(p.kind + ':' + p.id));
  return { threads, links, layout, portraits };
}
function logLink(cid, linkId, action, change, now, note = '', turnId = null) {
  db.prepare('INSERT INTO setting_link_history (setting_id, link_id, date, turn_id, action, change, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(cid, linkId, now || '', turnId, action, JSON.stringify(change || {}), String(note || '').slice(0, 500));
}

router.post('/threads', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = Web.sanitizeThread(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const id = insert('setting_threads', c.id, r.value);
    res.status(201).json(Web.threadOut(getThread(c.id, id)));
  } catch (err) { fail(res, err); }
});
router.put('/threads/:tid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getThread(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Thread not found' });
    const r = Web.sanitizeThread(req.body, t);
    if (!r.ok) return res.status(400).json({ error: r.error });
    update('setting_threads', t.id, r.value);
    res.json(Web.threadOut(getThread(c.id, t.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/threads/:tid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getThread(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Thread not found' });
    db.prepare('DELETE FROM setting_threads WHERE id = ?').run(t.id);   // links, position and reveals go by trigger
    Portraits.remove(c.id, 'thread', t.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Clearing the Web ─────────────────────────────────────────────────────────
// POST /clear { what: [...] } empties whole parts of the Web at once: factions
// (their goals and standings go with them), cast, places, threads, and
// relations (the standings between factions and every tie on the map).
// The same tidying as deleting one by one; the calendar, turns, journal and
// tables are left alone. Returns how many of each went.
const CLEARABLE = ['factions', 'cast', 'places', 'threads', 'relations'];
router.post('/clear', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const what = [...new Set(Array.isArray(req.body?.what) ? req.body.what : [])];
    if (!what.length || what.some(w => !CLEARABLE.includes(w))) return res.status(400).json({ error: `Say what to clear: ${CLEARABLE.join(', ')}.` });
    const sid = c.id, has = w => what.includes(w), n = {};
    const ids = (table) => db.prepare(`SELECT id FROM ${table} WHERE setting_id = ?`).all(sid).map(r => r.id);
    const gone = { faction: has('factions') ? ids('setting_factions') : [], cast: has('cast') ? ids('setting_cast') : [],
      place: has('places') ? ids('setting_places') : [], thread: has('threads') ? ids('setting_threads') : [] };
    db.transaction(() => {
      if (has('relations')) {
        n.relations = db.prepare('DELETE FROM setting_relations WHERE setting_id = ?').run(sid).changes;
        n.links = db.prepare('DELETE FROM setting_links WHERE setting_id = ?').run(sid).changes;   // history and reveals by cascade and trigger
      }
      if (has('factions')) {
        n.goals = db.prepare('SELECT COUNT(*) n FROM setting_goals WHERE setting_id = ?').get(sid).n;
        db.prepare("UPDATE setting_places SET controller_id = NULL, contested = '[]' WHERE setting_id = ?").run(sid);
        db.prepare('UPDATE setting_factions SET parent_id = NULL WHERE setting_id = ?').run(sid);
        db.prepare("DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind IN ('faction', 'goal')").run(sid);
        n.factions = db.prepare('DELETE FROM setting_factions WHERE setting_id = ?').run(sid).changes;   // goals and standings by cascade
      }
      if (has('cast')) {
        db.prepare('UPDATE setting_factions SET leader_cast_id = NULL WHERE setting_id = ?').run(sid);
        db.prepare("DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind = 'cast'").run(sid);
        n.cast = db.prepare('DELETE FROM setting_cast WHERE setting_id = ?').run(sid).changes;
      }
      if (has('places')) {
        db.prepare("UPDATE setting_goals SET status = 'paused' WHERE setting_id = ? AND target_place_id IS NOT NULL AND kind = 'seize' AND status = 'active'").run(sid);
        db.prepare('UPDATE setting_goals SET target_place_id = NULL WHERE setting_id = ?').run(sid);
        db.prepare('UPDATE character_ties SET place_id = NULL WHERE setting_id = ? AND place_id IS NOT NULL').run(sid);
        db.prepare("DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind = 'place'").run(sid);
        n.places = db.prepare('DELETE FROM setting_places WHERE setting_id = ?').run(sid).changes;
      }
      if (has('threads')) n.threads = db.prepare('DELETE FROM setting_threads WHERE setting_id = ?').run(sid).changes;
    })();
    for (const [kind, list] of Object.entries(gone)) for (const id of list) Portraits.remove(sid, kind, id);
    res.json({ ok: true, cleared: n });
  } catch (err) { fail(res, err); }
});

router.post('/links', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = Web.sanitizeLink(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const v = r.value;
    for (const end of [{ kind: v.a_kind, id: v.a_id }, { kind: v.b_kind, id: v.b_id }]) {
      if (!nodeExists(c.id, end)) return res.status(400).json({ error: 'Both ends must be in this setting.' });
    }
    if (db.prepare('SELECT COUNT(*) n FROM setting_links WHERE setting_id = ?').get(c.id).n >= Web.LIMITS.links) {
      return res.status(400).json({ error: `A setting can hold at most ${Web.LIMITS.links} links.` });
    }
    const id = db.transaction(() => {
      const lid = insert('setting_links', c.id, v);
      logLink(c.id, lid, 'created', Web.linkChange(null, v), c.calendar_now);
      return lid;
    })();
    res.status(201).json(Web.linkOut(getLink(c.id, id)));
  } catch (err) { fail(res, err); }
});
router.put('/links/:lid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const l = getLink(c.id, req.params.lid);
    if (!l) return res.status(404).json({ error: 'Link not found' });
    const r = Web.sanitizeLink(req.body, l);
    if (!r.ok) return res.status(400).json({ error: r.error });
    db.transaction(() => {
      update('setting_links', l.id, r.value);
      const ch = Web.linkChange(l, r.value);
      if (ch || (req.body.history_note || '').trim()) logLink(c.id, l.id, 'changed', ch, c.calendar_now, req.body.history_note);
    })();
    res.json(Web.linkOut(getLink(c.id, l.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/links/:lid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const l = getLink(c.id, req.params.lid);
    if (!l) return res.status(404).json({ error: 'Link not found' });
    db.prepare('DELETE FROM setting_links WHERE id = ?').run(l.id);   // history and reveals go with it
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.get('/links/:lid/history', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const l = getLink(c.id, req.params.lid);
    if (!l) return res.status(404).json({ error: 'Link not found' });
    res.json(db.prepare('SELECT * FROM setting_link_history WHERE link_id = ? ORDER BY id DESC LIMIT 200').all(l.id).map(Web.historyOut));
  } catch (err) { fail(res, err); }
});

// ── Portraits: PUT { data: base64 image }, DELETE, GET (the picture itself) ──
function portraitNode(req, res, c) {
  const node = Web.sanitizeNode({ kind: req.params.kind, id: req.params.nid });
  if (!node || !nodeExists(c.id, node)) { res.status(404).json({ error: 'Not found in this setting.' }); return null; }
  return node;
}
router.put('/portraits/:kind/:nid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const n = portraitNode(req, res, c); if (!n) return;
    const r = Portraits.decode(req.body?.data);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const p = Portraits.save(c.id, n.kind, n.id, r.buf, r.ext);
    res.json({ kind: n.kind, id: n.id, v: p.v });
  } catch (err) { fail(res, err); }
});
router.delete('/portraits/:kind/:nid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const n = portraitNode(req, res, c); if (!n) return;
    Portraits.remove(c.id, n.kind, n.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
router.get('/portraits/:kind/:nid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const n = portraitNode(req, res, c); if (!n) return;
    const f = Portraits.read(c.id, n.kind, n.id);
    if (!f) return res.status(404).json({ error: 'No portrait' });
    res.set({ 'Content-Type': f.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'" });
    res.sendFile(f.path);
  } catch (err) { fail(res, err); }
});

// PUT /layout { nodes: [{ kind, id, x, y, pinned, w?, h?, scope?, home? }] } — positions (and card
// sizes) are upserted; nodes not in this setting are skipped. scope is the map the position is on;
// home puts a node on a map by hand ('' the city, 'faction:<id>' inside one, null automatic).
router.put('/layout', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = Web.sanitizeLayout(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const keys = nodeKeys(c.id);
    // A map must be one of this setting's factions (and a faction can't sit inside itself)
    const mapOk = (s, n) => !s || (keys.has(s) && !(n.kind === 'faction' && s === 'faction:' + n.id));
    const ok = r.value.filter(n => keys.has(n.kind + ':' + n.id) && mapOk(n.scope, n) && (!n.homeSet || n.home === null || mapOk(n.home, n)));
    // A size or scope left out (null) keeps what the node has
    const up = db.prepare(`INSERT INTO setting_layout (setting_id, node_kind, node_id, x, y, pinned, w, h, scope) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, 0), COALESCE(?, 0), COALESCE(?, ''))
                           ON CONFLICT(setting_id, node_kind, node_id) DO UPDATE SET x = excluded.x, y = excluded.y, pinned = excluded.pinned,
                             w = COALESCE(?, setting_layout.w), h = COALESCE(?, setting_layout.h), scope = COALESCE(?, setting_layout.scope)`);
    const home = db.prepare('UPDATE setting_layout SET home = ? WHERE setting_id = ? AND node_kind = ? AND node_id = ?');
    // Moved to another map by hand: its old position ('-') belongs to no map, so it is laid out afresh there
    const moved = db.prepare(`INSERT INTO setting_layout (setting_id, node_kind, node_id, x, y, pinned, scope, home) VALUES (?, ?, ?, 0, 0, 0, '-', ?)
                              ON CONFLICT(setting_id, node_kind, node_id) DO UPDATE SET scope = '-', pinned = 0, home = excluded.home`);
    db.transaction(() => { for (const n of ok) {
      if (n.homeOnly) { moved.run(c.id, n.kind, n.id, n.home); continue; }
      up.run(c.id, n.kind, n.id, n.x, n.y, n.pinned, n.w, n.h, n.scope, n.w, n.h, n.scope);
      if (n.homeSet) home.run(n.home, c.id, n.kind, n.id);
    } })();
    res.json({ saved: ok.length, skipped: r.value.length - ok.length });
  } catch (err) { fail(res, err); }
});

// ── Calendar: PUT { now?, start?, rules? } ───────────────────────────────────
// Phase 3 will roll faction goals when `now` moves forward; for now it is set
// directly, backwards included, so a mistake can be corrected.
router.put('/calendar', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizeCalendar(req.body, c);
    if (!r.ok) return res.status(400).json({ error: r.error });
    if ('calendar_now' in r.value && r.value.calendar_now !== c.calendar_now && draftTurn(c.id)) {
      return res.status(409).json({ error: 'A turn is waiting for review. Commit or discard it before moving the date.' });
    }
    const v = r.value;
    // The first time a date is set, it is also where the setting began
    if (v.calendar_now && !c.calendar_start && !('calendar_start' in v)) v.calendar_start = v.calendar_now;
    const keys = Object.keys(v);
    if (keys.length) db.prepare(`UPDATE settings SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`).run(...Object.values(v), c.id);
    res.json(S.calendarOut(db.prepare('SELECT * FROM settings WHERE id = ?').get(c.id)));
  } catch (err) { fail(res, err); }
});

// ── Events ───────────────────────────────────────────────────────────────────
const getEvent = (cid, eid) => db.prepare('SELECT * FROM setting_events WHERE id = ? AND setting_id = ?').get(eid, cid);
function checkEventRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this setting.';
  return null;
}

router.post('/events', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizeEvent(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkEventRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_events', c.id, r.value);
    res.status(201).json(getEvent(c.id, id));
  } catch (err) { fail(res, err); }
});

router.put('/events/:eid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const e = getEvent(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Event not found' });
    const r = S.sanitizeEvent(req.body, e);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkEventRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_events', e.id, r.value);
    res.json(getEvent(c.id, e.id));
  } catch (err) { fail(res, err); }
});

router.delete('/events/:eid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const e = getEvent(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Event not found' });
    db.prepare('DELETE FROM setting_events WHERE id = ?').run(e.id);
    db.prepare("DELETE FROM setting_reveals WHERE entity_kind = 'event' AND entity_id = ?").run(e.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Goals ────────────────────────────────────────────────────────────────────
const getGoal = (cid, gid) => db.prepare('SELECT * FROM setting_goals WHERE id = ? AND setting_id = ?').get(gid, cid);
function checkGoalRefs(cid, v, existing = {}) {
  const fid = v.faction_id ?? existing.faction_id;
  const lead = getFaction(cid, fid);
  if (!lead) return 'That faction is not in this setting.';
  const tf = 'target_faction_id' in v ? v.target_faction_id : existing.target_faction_id;
  if (tf != null) {
    if (tf === fid) return 'A faction cannot target itself.';
    if (!getFaction(cid, tf)) return 'That target faction is not in this setting.';
  }
  const tp = 'target_place_id' in v ? v.target_place_id : existing.target_place_id;
  if (tp != null) {
    const pl = getPlace(cid, tp);
    if (!pl) return 'That place is not in this setting.';
    const kind = v.kind ?? existing.kind;
    if (kind === 'seize' && pl.controller_id === fid) return `${lead.name} already holds ${pl.name}.`;
  }
  for (const l of v.leverage ? JSON.parse(v.leverage) : []) {
    if (!getCast(cid, l.cast_id)) return 'An NPC lending a hand is not in this setting.';
  }
  const parts = v.participants ? JSON.parse(v.participants) : (S.goalOut(existing).participants || []);
  const tiers = [lead.tier];
  for (const id of parts) {
    if (id === fid) return 'A faction cannot be its own ally on a goal.';
    const f = getFaction(cid, id);
    if (!f) return 'An allied faction is not in this setting.';
    tiers.push(f.tier);
  }
  const scope = v.scope ?? existing.scope;
  if (!Engine.scopeAllowed(scope, tiers)) {
    return `${Engine.SCOPES[scope].label} goals need a Tier ${Engine.SCOPES[scope].minTier} faction, or allies of that size.`;
  }
  return null;
}

router.post('/goals', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = S.sanitizeGoal(req.body, null, c.calendar_now);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkGoalRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_goals', c.id, r.value);
    res.status(201).json(S.goalOut(getGoal(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/goals/:gid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const g = getGoal(c.id, req.params.gid);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    const r = S.sanitizeGoal(req.body, g, c.calendar_now);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkGoalRefs(c.id, r.value, g);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_goals', g.id, r.value);
    res.json(S.goalOut(getGoal(c.id, g.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/goals/:gid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const g = getGoal(c.id, req.params.gid);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    db.prepare('DELETE FROM setting_goals WHERE id = ?').run(g.id);
    db.prepare("DELETE FROM setting_reveals WHERE entity_kind = 'goal' AND entity_id = ?").run(g.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Consequence tables ───────────────────────────────────────────────────────
const entryOut = row => ({ id: row.id, table: row.table_key, line: row.line, text: row.text, weight: row.weight,
  methods: parseJSON(row.methods, []), level: row.level, effects: parseJSON(row.effects, []) });
const customEntries = cid => db.prepare('SELECT * FROM setting_table_entries WHERE setting_id = ? ORDER BY table_key, id').all(cid).map(entryOut);
const tableOptions = c => Tables.sanitizeOptions(parseJSON(c.setting_options, {}));
const getEntry = (cid, eid) => db.prepare('SELECT * FROM setting_table_entries WHERE id = ? AND setting_id = ?').get(eid, cid);
const entryRow = v => ({ table_key: v.table, line: v.line, text: v.text, weight: v.weight, methods: JSON.stringify(v.methods), level: v.level, effects: JSON.stringify(v.effects) });
const MAX_CUSTOM_ENTRIES = 500;

router.post('/tables/entries', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = Tables.sanitizeEntry(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    if (db.prepare('SELECT COUNT(*) AS n FROM setting_table_entries WHERE setting_id = ?').get(c.id).n >= MAX_CUSTOM_ENTRIES) {
      return res.status(400).json({ error: `A setting can have at most ${MAX_CUSTOM_ENTRIES} entries of its own.` });
    }
    const id = insert('setting_table_entries', c.id, entryRow(r.value));
    res.status(201).json(entryOut(getEntry(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/tables/entries/:eid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const e = getEntry(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Entry not found' });
    const r = Tables.sanitizeEntry({ ...entryOut(e), ...req.body });
    if (!r.ok) return res.status(400).json({ error: r.error });
    update('setting_table_entries', e.id, entryRow(r.value));
    res.json(entryOut(getEntry(c.id, e.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/tables/entries/:eid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const e = getEntry(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Entry not found' });
    db.prepare('DELETE FROM setting_table_entries WHERE id = ?').run(e.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// PUT { complications?, windfalls?, disabled? } or { default_id, enabled }
router.put('/tables/options', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const cur = tableOptions(c);
    const b = { ...(req.body || {}) };
    if (typeof b.default_id === 'string') {
      if (!Tables.DEFAULTS.some(d => d.id === b.default_id)) return res.status(400).json({ error: 'No such default entry.' });
      const off = new Set(cur.disabled);
      if (b.enabled) off.delete(b.default_id); else off.add(b.default_id);
      b.disabled = [...off];
    }
    const v = Tables.sanitizeOptions(b, cur);
    db.prepare('UPDATE settings SET setting_options = ? WHERE id = ?').run(JSON.stringify(v), c.id);
    res.json(v);
  } catch (err) { fail(res, err); }
});

// ── Reveals: PUT { kind, id, everyone: stage, characters: { charId: stage } } ──
// Stage 0 hides. Goals reveal in stages 1–3 (rumour, known, tracked); anything
// else is simply revealed (1). The rows for the entity are replaced.
// ── Session prep from the Web: PUT { chronicle_id, kind, id, on } ──────────
// Brings a node into (or out of) the next session of one of this setting's chronicles
router.put('/prep', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const ch = db.prepare('SELECT id FROM chronicles WHERE id = ? AND setting_id = ?').get(parseInt(req.body?.chronicle_id, 10), c.id);
    if (!ch) return res.status(400).json({ error: 'Pick a chronicle played in this setting.' });
    const err = Prep.set(ch.id, null, c.id, req.body || {});
    if (err) return res.status(400).json({ error: err });
    res.json(Prep.nextForSetting(c.id));
  } catch (err) { fail(res, err); }
});

const REVEAL_TABLE = { faction: 'setting_factions', cast: 'setting_cast', goal: 'setting_goals', event: 'setting_events', place: 'setting_places',
  thread: 'setting_threads', link: 'setting_links' };
router.put('/reveals', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const b = req.body || {};
    if (!REVEAL_TABLE[b.kind]) return res.status(400).json({ error: 'Unknown kind of thing to reveal.' });
    const id = parseInt(b.id, 10);
    if (!db.prepare(`SELECT 1 FROM ${REVEAL_TABLE[b.kind]} WHERE id = ? AND setting_id = ?`).get(id, c.id)) return res.status(404).json({ error: 'Not found in this setting.' });
    const max = b.kind === 'goal' ? 3 : 1;
    const stage = v => Math.max(0, Math.min(max, parseInt(v, 10) || 0));
    const pcIds = new Set(Players.pcs(c.id).map(p => p.id));
    const rows = [];
    if (stage(b.everyone)) rows.push([null, stage(b.everyone)]);
    for (const [cid, v] of Object.entries(b.characters || {})) {
      if (!pcIds.has(+cid)) return res.status(400).json({ error: 'Reveal only to this setting’s player characters.' });
      if (stage(v)) rows.push([+cid, stage(v)]);
    }
    db.transaction(() => {
      db.prepare('DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind = ? AND entity_id = ?').run(c.id, b.kind, id);
      const ins = db.prepare('INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, ?, ?, ?, ?)');
      for (const [cid, st] of rows) ins.run(c.id, b.kind, id, cid, st);
    })();
    res.json(playersPayload(c.id).reveals.filter(r => r.kind === b.kind && r.entity_id === id));
  } catch (err) { fail(res, err); }
});

// ── A tie in danger is lost: POST { dots, note } ─────────────────────────────
// The tie shrinks (or goes) now; the Background itself is lowered through a
// pending edit, so the change lands in the usual review panel and history.
router.post('/ties/:tid/lose', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = db.prepare('SELECT * FROM character_ties WHERE id = ? AND setting_id = ?').get(req.params.tid, c.id);
    if (!t) return res.status(404).json({ error: 'Tie not found' });
    const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(t.character_id);
    if (db.prepare("SELECT 1 FROM pending_edits WHERE character_id = ? AND status = 'pending'").get(ch.id)) {
      return res.status(409).json({ error: `${ch.name} already has an edit waiting for review. Deal with that first.` });
    }
    const n = Math.max(1, Math.min(t.dots, parseInt(req.body?.dots, 10) || 1));
    const bgs = parseJSON(ch.backgrounds, {});
    const before = Number(bgs[t.background]) || 0, after = Math.max(0, before - n);
    const label = Downtime.TIE_BACKGROUNDS[t.background] || t.background;
    const note = String(req.body?.note ?? '').slice(0, 500);
    let editId;
    db.transaction(() => {
      if (t.dots - n > 0) db.prepare("UPDATE character_ties SET dots = ?, threatened = 0, threat_note = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(t.dots - n, t.id);
      else db.prepare('DELETE FROM character_ties WHERE id = ?').run(t.id);
      editId = Number(db.prepare(`INSERT INTO pending_edits (character_id, chronicle_id, user_id, char_snapshot, diff_summary, reason) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(ch.id, ch.chronicle_id, req.session.userId, JSON.stringify({ backgrounds: { ...bgs, [t.background]: after } }),
          JSON.stringify([{ field: 'backgrounds.' + t.background, label, type: 'trait', before, after }]),
          `Lost in the setting: ${label}${t.note ? ` (${t.note})` : ''}.${note ? ' ' + note : ''}`.slice(0, 1000)).lastInsertRowid);
    })();
    res.json({ ok: true, pending_edit_id: editId, before, after });
  } catch (err) { fail(res, err); }
});

// ── Requests from players (Backgrounds on the Web) ──────────────────────────
router.get('/requests', (req, res) => {
  try { const c = loadSetting(req); if (!c) return; res.json(BgRequests.forSetting(c.id)); } catch (err) { fail(res, err); }
});
const openRequest = (c, req, res) => {
  const r = db.prepare('SELECT * FROM setting_requests WHERE id = ? AND setting_id = ?').get(req.params.rid, c.id);
  if (!r) { res.status(404).json({ error: 'Request not found' }); return null; }
  if (r.status !== 'open') { res.status(409).json({ error: 'That request has already been decided.' }); return null; }
  return r;
};
// Approve, optionally with the Storyteller's edits (name, role, kind, line, public_text, notes, hidden)
router.post('/requests/:rid/approve', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = openRequest(c, req, res); if (!r) return;
    const note = String(req.body?.note ?? '').slice(0, 1000);
    let result;
    try {
      db.transaction(() => {
        result = BgRequests.apply(r, req.body?.edits || {}, req.session.userId);
        if (note) db.prepare('UPDATE setting_requests SET note = ? WHERE id = ?').run(note, r.id);
      })();
    } catch (e) { return res.status(400).json({ error: e.message }); }
    res.json({ ...BgRequests.out(db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(r.id)), result });
  } catch (err) { fail(res, err); }
});
router.post('/requests/:rid/reject', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const r = openRequest(c, req, res); if (!r) return;
    db.prepare(`UPDATE setting_requests SET status = 'rejected', note = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(String(req.body?.note ?? '').slice(0, 1000), req.session.userId, r.id);
    res.json(BgRequests.out(db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(r.id)));
  } catch (err) { fail(res, err); }
});

// ── Turns ────────────────────────────────────────────────────────────────────
const draftTurn = cid => db.prepare("SELECT * FROM setting_turns WHERE setting_id = ? AND status = 'draft'").get(cid);
const getTurn = (cid, tid) => db.prepare('SELECT * FROM setting_turns WHERE id = ? AND setting_id = ?').get(tid, cid);
const parseJSON = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

// The state a turn simulates from
function loadBase(cid) {
  const factions = {};
  for (const f of db.prepare('SELECT * FROM setting_factions WHERE setting_id = ?').all(cid).map(S.factionOut)) factions[f.id] = f;
  const cast = {};
  for (const k of db.prepare('SELECT id, name, status, faction_id FROM setting_cast WHERE setting_id = ?').all(cid)) cast[k.id] = k;
  const places = {};
  for (const pl of db.prepare('SELECT id, name, line, kind, rating, asset, controller_id, contested FROM setting_places WHERE setting_id = ?').all(cid).map(S.placeOut)) places[pl.id] = pl;
  const c = db.prepare('SELECT setting_options FROM settings WHERE id = ?').get(cid);
  const options = tableOptions(c);
  return {
    factions, cast, options, places,
    goals: db.prepare('SELECT * FROM setting_goals WHERE setting_id = ? ORDER BY id').all(cid).map(S.goalOut),
    relations: db.prepare('SELECT faction_a, faction_b, value FROM setting_relations WHERE setting_id = ?').all(cid),
    tables: Tables.active(customEntries(cid), options),
    ...Players.turnBase(cid),
  };
}

// Simulate a draft, persisting any dice it had to roll for new entries
function draftView(c, t) {
  const base = loadBase(c.id);
  const params = parseJSON(t.params, {});
  params.entries ||= {};
  const sim = Turns.simulate(base, t.from_date, t.to_date, params);
  if (Object.keys(sim.seeds).length || Object.keys(sim.draws).length) {
    for (const [k, v] of Object.entries(sim.seeds)) params.entries[k] = { ...(params.entries[k] || {}), seeds: { ...(params.entries[k]?.seeds || {}), ...v } };
    for (const [k, v] of Object.entries(sim.draws)) {
      const e = params.entries[k] = { ...(params.entries[k] || {}) };
      e.draws = { ...(e.draws || {}) };
      for (const [slot, r] of Object.entries(v)) e.draws[slot] = { ...(e.draws[slot] || {}), r };
    }
    db.prepare('UPDATE setting_turns SET params = ? WHERE id = ?').run(JSON.stringify(params), t.id);
  }
  const faction_names = Object.fromEntries(Object.values(base.factions).map(f => [f.id, f.name]));
  return { base, sim, view: { id: t.id, status: 'draft', from_date: t.from_date, to_date: t.to_date, entries: sim.entries, summary: Turns.summarise(base, sim.state), faction_names } };
}
function turnOut(c, t) {
  if (t.status === 'draft') return draftView(c, t).view;
  const r = parseJSON(t.results, {});
  return { id: t.id, status: t.status, from_date: t.from_date, to_date: t.to_date, report: t.report, public_note: t.public_note, committed_at: t.committed_at, entries: r.entries || [], summary: r.summary || { factions: [], goals: [] } };
}

// A plain-text report the Storyteller can edit before committing
function defaultReport(view) {
  const lines = [];
  const outcomeText = e => e.type === 'deadline' ? (e.outcome === 'missed' ? 'missed its deadline' : 'met its deadline')
    : e.outcome === 'botch' ? 'botched' : e.outcome === 'success' ? `${e.successes} success${e.successes === 1 ? '' : 'es'}` : 'no progress';
  for (const e of view.entries) {
    if (!e.included || e.skipped) continue;
    if (e.type === 'action') {
      const what = [e.craft_name, e.goal_title, e.faction_name].filter(Boolean)[0];
      lines.push(`${e.date}  ${e.character_name}: ${Downtime.ACTIONS[e.kind].label}${what ? ` (${what})` : ''}: ${e.outcome === 'noted' ? 'noted' : outcomeText(e)}`);
      for (const f of e.flags) lines.push(`           ${f}`);
      continue;
    }
    lines.push(`${e.date}  ${e.faction_name}: ${e.goal_title} (${outcomeText(e)}${e.type === 'roll' ? `, ${e.progress_after}` : ''})`);
    for (const f of e.flags) lines.push(`           ${f}`);
    for (const k of e.consequences || []) {
      if (k.none || k.off) continue;
      lines.push(`           ${Tables.TABLES[k.table].label}: ${k.text}`);
      if (k.hook) lines.push(`           ${k.hook}`);
    }
  }
  const done = view.summary.goals.filter(g => g.status !== g.status_from);
  if (done.length) { lines.push(''); for (const g of done) lines.push(`${g.title}: ${g.status}.`); }
  const sp = view.summary.spawned || [];
  if (sp.length) { lines.push(''); for (const g of sp) lines.push(`New goal: ${g.title}`); }
  const moved = (view.summary.places || []).filter(p => p.controller_id !== p.controller_from);
  if (moved.length) {
    lines.push('');
    const name = id => view.faction_names?.[id] || 'nobody';
    for (const p of moved) lines.push(`${p.name}: now held by ${name(p.controller_id)} (was ${name(p.controller_from)}).`);
  }
  return lines.join('\n');
}
// The players' "word on the street", suggested from the rumours drawn
const defaultPublicNote = view => (view.summary.rumours || []).join('\n');

// What the player is told about their action: nothing the Storyteller has not shown them
function playerSummary(e) {
  if (e.skipped) return [e.skipped + '.'];
  const s = e.successes || 0, out = [];
  switch (e.kind) {
    case 'assist': out.push(e.outcome === 'botch' ? 'Your help backfired.' : s ? `Your help counts: +${s}.` : 'Your help made no difference.'); break;
    case 'interfere': out.push(e.outcome === 'botch' ? 'They noticed you.' : s ? `You set them back: −${s}.` : 'You made no headway.'); break;
    case 'lead': {
      const n = e.effects.filter(x => x.kind === 'reveal').length;
      out.push(e.outcome === 'botch' ? 'Someone noticed you asking questions.' : n ? `You learned something new (${n} thing${n === 1 ? '' : 's'}). See The City.` : 'You found nothing new.');
      break;
    }
    case 'tend': out.push(e.effects.some(x => x.kind === 'tie') ? 'Your tie is safe again.' : 'It is still in danger.'); break;
    case 'project': {
      if (e.progress_before != null) out.push(`Progress ${e.progress_before} → ${e.progress_after} of ${e.project_target}.`);
      for (const x of e.effects) if (x.kind === 'project' && x.field === 'status') out.push(x.label + '.');
      for (const f of e.flags) out.push(f + '.');
      break;
    }
    case 'craft': out.push(...(e.says || [])); break;
    case 'lie_low': out.push('Noted by the Storyteller.'); break;
  }
  return out;
}

// What happened elsewhere in the world in a draft turn's days (TIMELINE-PLAN-2026-12-08)
function withWorld(c, t, out) {
  if (t.status === 'draft' && c.world_id) {
    out.world_events = require('../timeline').elsewhere(c.world_id, c.id, t.from_date, t.to_date);
    out.world_id = c.world_id;
  }
  return out;
}

router.post('/turns', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    if (!c.calendar_now) return res.status(400).json({ error: 'Set the in-game date before advancing time.' });
    if (draftTurn(c.id)) return res.status(409).json({ error: 'A turn is already waiting for review.' });
    const to = S.sanitizeDate(req.body?.to);
    if (!to) return res.status(400).json({ error: 'Advance to a real date.' });
    if (to <= c.calendar_now) return res.status(400).json({ error: 'A turn must move time forward.' });
    if (Astro.diffDays(c.calendar_now, to) > Turns.MAX_WINDOW_DAYS) return res.status(400).json({ error: `A turn can cover at most ${Turns.MAX_WINDOW_DAYS} days.` });
    const id = db.prepare('INSERT INTO setting_turns (setting_id, from_date, to_date) VALUES (?, ?, ?)').run(c.id, c.calendar_now, to).lastInsertRowid;
    const t = getTurn(c.id, id);
    res.status(201).json(withWorld(c, t, turnOut(c, t)));
  } catch (err) { fail(res, err); }
});

router.get('/turns/:tid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    const out = turnOut(c, t);
    if (t.status === 'draft') { out.report_suggestion = defaultReport(out); out.public_suggestion = defaultPublicNote(out); }
    withWorld(c, t, out);
    res.json(out);
  } catch (err) { fail(res, err); }
});

// PATCH { key, reroll?, override? ({successes, botch} | null), included?, spend?, note? }
router.patch('/turns/:tid/entries', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'Only a draft turn can be changed.' });
    const b = req.body || {};
    const lb = loadBase(c.id);
    const known = Turns.schedule(lb.goals, t.from_date, t.to_date, lb.actions).some(e => e.key === b.key);
    if (!known) return res.status(400).json({ error: 'That roll is not part of this turn.' });
    const params = parseJSON(t.params, {}); params.entries ||= {};
    const e = { ...(params.entries[b.key] || {}) };
    if (b.reroll) delete e.seeds;
    if ('override' in b) {
      if (b.override == null) delete e.override;
      else e.override = { successes: Math.max(0, Math.min(99, parseInt(b.override.successes, 10) || 0)), botch: !!b.override.botch };
    }
    if ('included' in b) e.included = !!b.included;
    if ('spend' in b) e.spend = !!b.spend;
    if ('note' in b) e.note = String(b.note ?? '').slice(0, 2000);
    // A player's action: the Storyteller sets its difficulty
    if ('difficulty' in b) { if (b.difficulty == null) delete e.difficulty; else e.difficulty = Math.max(3, Math.min(lb.actions.some(a => a.kind === 'craft' && b.key.startsWith(`a${a.id}@`)) ? 10 : 9, parseInt(b.difficulty, 10) || 6)); }
    // draw: { slot, redraw?, pick? (entry id | null), custom? (text | null), off?, force?, cast? (cast id | null) }
    if (b.draw && typeof b.draw === 'object') {
      const slot = String(b.draw.slot || '');
      if (!/^(botch|complication|windfall|triumph|setback|schism:\d+|exposure:\d+:(4|7|10))$/.test(slot)) return res.status(400).json({ error: 'Unknown consequence.' });
      const dr = { ...((e.draws || {})[slot] || {}) };
      if (b.draw.redraw) { delete dr.r; delete dr.pick; delete dr.custom; delete dr.cast; }
      if ('pick' in b.draw) {
        if (b.draw.pick == null) delete dr.pick;
        else {
          const id = String(b.draw.pick);
          if (!loadBase(c.id).tables.some(x => x.id === id)) return res.status(400).json({ error: 'That entry is not in play.' });
          dr.pick = id; delete dr.custom;
        }
      }
      if ('custom' in b.draw) {
        const txt = String(b.draw.custom ?? '').slice(0, 2000).trim();
        if (txt) { dr.custom = txt; delete dr.pick; } else delete dr.custom;
      }
      if ('off' in b.draw) dr.off = !!b.draw.off;
      if ('force' in b.draw) dr.force = !!b.draw.force;
      if ('cast' in b.draw) { if (b.draw.cast == null) delete dr.cast; else dr.cast = parseInt(b.draw.cast, 10) || undefined; }
      e.draws = { ...(e.draws || {}), [slot]: dr };
    }
    params.entries[b.key] = e;
    db.prepare('UPDATE setting_turns SET params = ? WHERE id = ?').run(JSON.stringify(params), t.id);
    const t2 = getTurn(c.id, t.id), out = withWorld(c, t2, turnOut(c, t2));
    out.report_suggestion = defaultReport(out);
    out.public_suggestion = defaultPublicNote(out);
    res.json(out);
  } catch (err) { fail(res, err); }
});

router.delete('/turns/:tid', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'Only a draft turn can be discarded. Undo a committed one instead.' });
    db.prepare('DELETE FROM setting_turns WHERE id = ?').run(t.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

const FACTION_FIELDS = ['assets', 'stability', 'exposure', 'pc_standing'];
const GOAL_FIELDS = ['progress', 'status', 'next_roll', 'completed_on'];

router.post('/turns/:tid/commit', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'This turn is not a draft.' });
    if (c.calendar_now !== t.from_date) return res.status(409).json({ error: 'The date has moved since this turn was drafted. Discard it and advance again.' });
    const { base, sim, view } = draftView(c, t);
    const next = Turns.nextRolls(base.goals, t.from_date, t.to_date);
    const report = String(req.body?.report ?? '').slice(0, 20000) || defaultReport(view);
    const publicNote = String(req.body?.public_note ?? '').slice(0, 20000);
    db.transaction(() => {
      // Snapshot every row the turn touches, so it can be undone
      const snap = { calendar_now: c.calendar_now, factions: {}, goals: {}, cast: {}, relations: {}, created_goals: [], created_events: [],
        actions: {}, projects: {}, ties: {}, reveal_inserts: [], reveal_updates: {}, places: {} };
      for (const pc of view.summary.places || []) {
        const b = base.places[pc.id];
        snap.places[pc.id] = { controller_id: b.controller_id, contested: JSON.stringify(b.contested || []) };
        db.prepare('UPDATE setting_places SET controller_id = ?, contested = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .run(pc.controller_id, JSON.stringify(pc.contested || []), pc.id);
      }
      for (const [id, f] of Object.entries(sim.state.factions)) {
        const b = base.factions[id];
        if (FACTION_FIELDS.some(k => JSON.stringify(b[k]) !== JSON.stringify(f[k]))) {
          snap.factions[id] = { assets: JSON.stringify(b.assets), stability: b.stability, exposure: b.exposure, pc_standing: b.pc_standing || 0 };
          db.prepare('UPDATE setting_factions SET assets = ?, stability = ?, exposure = ?, pc_standing = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(JSON.stringify(f.assets), f.stability, f.exposure, f.pc_standing || 0, +id);
        }
      }
      for (const [id, k] of Object.entries(sim.state.cast)) {
        const b = base.cast[id];
        if (b && (b.status !== k.status || b.faction_id !== k.faction_id)) {
          snap.cast[id] = { status: b.status, faction_id: b.faction_id };
          db.prepare('UPDATE setting_cast SET status = ?, faction_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(k.status, k.faction_id, +id);
        }
      }
      for (const r of view.summary.relations) {
        const row = db.prepare('SELECT value, note FROM setting_relations WHERE faction_a = ? AND faction_b = ?').get(r.faction_a, r.faction_b);
        snap.relations[`${r.faction_a}:${r.faction_b}`] = row ? { value: row.value, note: row.note } : null;
        db.prepare(`INSERT INTO setting_relations (setting_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, '')
                    ON CONFLICT(faction_a, faction_b) DO UPDATE SET value = excluded.value`).run(c.id, r.faction_a, r.faction_b, r.to);
      }
      for (const sg of sim.state.spawned) {
        const v = S.sanitizeGoal({ faction_id: sg.faction_id, target_faction_id: sg.target_faction_id, title: sg.title, scope: 'minor',
          asset: sg.asset, method: sg.method, description: 'Started by a consequence in the turn to ' + t.to_date + '.' }, null, t.to_date);
        if (v.ok) snap.created_goals.push(Number(insert('setting_goals', c.id, v.value)));
      }
      for (const e2 of sim.state.events) {
        const v = S.sanitizeEvent({ date: e2.date, title: e2.title, kind: 'faction', faction_id: e2.faction_id });
        if (v.ok) snap.created_events.push(Number(insert('setting_events', c.id, v.value)));
      }
      for (const g of base.goals) {
        const s2 = sim.state.goals[g.id];
        const after = { progress: s2.progress, status: s2.status, next_roll: next[g.id] ?? g.next_roll, completed_on: s2.completed_on || '' };
        if (GOAL_FIELDS.some(k => after[k] !== g[k])) {
          snap.goals[g.id] = Object.fromEntries(GOAL_FIELDS.map(k => [k, g[k]]));
          db.prepare('UPDATE setting_goals SET progress = ?, status = ?, next_roll = ?, completed_on = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(after.progress, after.status, after.next_roll, after.completed_on, g.id);
        }
      }
      // ── Players (phase 5) ──
      for (const e of sim.entries.filter(x => x.type === 'action')) {
        const a = base.actions.find(x => x.id === e.action_id); if (!a) continue;
        snap.actions[a.id] = { difficulty: a.difficulty };
        const result = e.included
          ? { outcome: e.skipped ? 'skipped' : e.outcome, successes: e.successes ?? null, dice: e.rolls?.[0]?.dice || [], difficulty: e.difficulty, summary: playerSummary(e), note: e.note, date: e.date }
          : { outcome: 'rejected', summary: [], note: e.note, date: e.date };
        db.prepare('UPDATE downtime_actions SET status = ?, turn_id = ?, result = ?, difficulty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .run(e.included ? 'resolved' : 'rejected', t.id, JSON.stringify(result), e.difficulty || a.difficulty, a.id);
      }
      for (const [id, pr] of Object.entries(sim.state.projects)) {
        const b = base.projects[id];
        if (b.progress !== pr.progress || b.status !== pr.status) {
          snap.projects[id] = { progress: b.progress, status: b.status };
          db.prepare('UPDATE pc_projects SET progress = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(pr.progress, pr.status, +id);
        }
      }
      snap.wonders = Crafts.commit(base, sim.state);
      for (const [id, tie] of Object.entries(sim.state.ties)) {
        const b = base.ties[id];
        if (!!b.threatened !== !!tie.threatened) {
          snap.ties[id] = { threatened: b.threatened ? 1 : 0, threat_note: b.threat_note || '' };
          db.prepare('UPDATE character_ties SET threatened = ?, threat_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(tie.threatened ? 1 : 0, tie.threatened ? `In danger since ${t.to_date}` : '', +id);
        }
      }
      for (const r of sim.state.reveals) {
        const row = db.prepare('SELECT id, stage FROM setting_reveals WHERE entity_kind = ? AND entity_id = ? AND character_id = ?').get(r.entity_kind, r.entity_id, r.character_id);
        if (row) {
          if (r.stage > row.stage) { snap.reveal_updates[row.id] = row.stage; db.prepare('UPDATE setting_reveals SET stage = ? WHERE id = ?').run(r.stage, row.id); }
        } else {
          snap.reveal_inserts.push(Number(db.prepare('INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, ?, ?, ?, ?)')
            .run(c.id, r.entity_kind, r.entity_id, r.character_id, r.stage).lastInsertRowid));
        }
      }
      const ins = db.prepare(`INSERT INTO setting_rolls (setting_id, turn_id, goal_id, faction_id, date, kind, pool, difficulty, dice, successes, outcome, detail)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const e of sim.entries) {
        if (!e.included || e.skipped) continue;
        const lead = e.rolls?.[0];
        ins.run(c.id, t.id, e.goal_id, e.faction_id, e.date, e.type, lead ? lead.dice.length : 0, e.difficulty || 0,
          JSON.stringify(lead ? lead.dice : []), e.successes || 0, e.outcome || '',
          JSON.stringify({ rolls: e.rolls || [], effects: e.effects, flags: e.flags, override: e.override, spend: e.spend, note: e.note, consequences: e.consequences }));
      }
      db.prepare('UPDATE settings SET calendar_now = ? WHERE id = ?').run(t.to_date, c.id);
      db.prepare("UPDATE setting_turns SET status = 'committed', results = ?, snapshot = ?, report = ?, public_note = ?, committed_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run(JSON.stringify({ entries: sim.entries, summary: view.summary }), JSON.stringify(snap), report, publicNote, t.id);
    })();
    res.json(turnOut(c, getTurn(c.id, t.id)));
  } catch (err) { fail(res, err); }
});

// Undo the latest committed turn: restore every row it changed and the date
router.post('/turns/:tid/undo', (req, res) => {
  try {
    const c = loadSetting(req); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'committed') return res.status(409).json({ error: 'Only a committed turn can be undone.' });
    const latest = db.prepare("SELECT MAX(id) AS id FROM setting_turns WHERE setting_id = ? AND status = 'committed'").get(c.id).id;
    if (latest !== t.id) return res.status(409).json({ error: 'Only the most recent turn can be undone.' });
    if (draftTurn(c.id)) return res.status(409).json({ error: 'Discard the turn waiting for review first.' });
    const snap = parseJSON(t.snapshot, {});
    db.transaction(() => {
      for (const [id, f] of Object.entries(snap.factions || {})) {
        db.prepare('UPDATE setting_factions SET assets = ?, stability = ?, exposure = ?, pc_standing = COALESCE(?, pc_standing), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND setting_id = ?')
          .run(f.assets, f.stability, f.exposure, f.pc_standing ?? null, +id, c.id);
      }
      for (const [id, k] of Object.entries(snap.cast || {})) {
        db.prepare('UPDATE setting_cast SET status = ?, faction_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND setting_id = ?').run(k.status, k.faction_id, +id, c.id);
      }
      for (const [key, r] of Object.entries(snap.relations || {})) {
        const [a, b] = key.split(':').map(Number);
        if (r) db.prepare('UPDATE setting_relations SET value = ?, note = ? WHERE faction_a = ? AND faction_b = ? AND setting_id = ?').run(r.value, r.note, a, b, c.id);
        else db.prepare('DELETE FROM setting_relations WHERE faction_a = ? AND faction_b = ? AND setting_id = ?').run(a, b, c.id);
      }
      for (const id of snap.created_goals || []) db.prepare('DELETE FROM setting_goals WHERE id = ? AND setting_id = ?').run(id, c.id);
      for (const id of snap.created_events || []) db.prepare('DELETE FROM setting_events WHERE id = ? AND setting_id = ?').run(id, c.id);
      for (const [id, a] of Object.entries(snap.actions || {})) {
        db.prepare("UPDATE downtime_actions SET status = 'submitted', turn_id = NULL, result = '{}', difficulty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND setting_id = ?").run(a.difficulty, +id, c.id);
      }
      for (const [id, pr] of Object.entries(snap.projects || {})) db.prepare('UPDATE pc_projects SET progress = ?, status = ? WHERE id = ? AND setting_id = ?').run(pr.progress, pr.status, +id, c.id);
      Crafts.undo(snap.wonders);
      for (const [id, tie] of Object.entries(snap.ties || {})) db.prepare('UPDATE character_ties SET threatened = ?, threat_note = ? WHERE id = ? AND setting_id = ?').run(tie.threatened, tie.threat_note, +id, c.id);
      for (const id of snap.reveal_inserts || []) db.prepare('DELETE FROM setting_reveals WHERE id = ? AND setting_id = ?').run(id, c.id);
      for (const [id, stage] of Object.entries(snap.reveal_updates || {})) db.prepare('UPDATE setting_reveals SET stage = ? WHERE id = ? AND setting_id = ?').run(stage, +id, c.id);
      for (const [id, pl] of Object.entries(snap.places || {})) {
        db.prepare('UPDATE setting_places SET controller_id = ?, contested = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND setting_id = ?').run(pl.controller_id, pl.contested, +id, c.id);
      }
      for (const [id, g] of Object.entries(snap.goals || {})) {
        db.prepare('UPDATE setting_goals SET progress = ?, status = ?, next_roll = ?, completed_on = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND setting_id = ?')
          .run(g.progress, g.status, g.next_roll, g.completed_on, +id, c.id);
      }
      db.prepare('DELETE FROM setting_rolls WHERE turn_id = ?').run(t.id);
      db.prepare('UPDATE settings SET calendar_now = ? WHERE id = ?').run(t.from_date, c.id);
      db.prepare("UPDATE setting_turns SET status = 'undone' WHERE id = ?").run(t.id);
    })();
    res.json({ ok: true, calendar_now: t.from_date });
  } catch (err) { fail(res, err); }
});

module.exports = router;
