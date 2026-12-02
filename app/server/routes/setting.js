// Living setting, phase 1: factions, cast (setting NPCs) and faction relations.
// Mounted at /api/chronicles after the chronicles router. Storyteller (and admin)
// only: players get a filtered view in phase 5, built from an allow-list.
const express = require('express');
const db      = require('../db');
const S       = require('../setting');
const router  = express.Router();

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

function loadChronicle(req, res, { write = false } = {}) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (c.user_id !== req.session.userId && req.session.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden' }); return null;
  }
  if (write && c.is_active === 0) { res.status(400).json({ error: 'This chronicle is inactive.' }); return null; }
  return c;
}

const getFaction = (cid, fid) => db.prepare('SELECT * FROM setting_factions WHERE id = ? AND chronicle_id = ?').get(fid, cid);
const getCast    = (cid, kid) => db.prepare('SELECT * FROM setting_cast WHERE id = ? AND chronicle_id = ?').get(kid, cid);

// Would making `parentId` the parent of `fid` create a loop?
function createsCycle(cid, fid, parentId) {
  let cur = parentId;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === fid) return true;
    cur = getFaction(cid, cur)?.parent_id || null;
  }
  return false;
}

// Check the foreign ids in a sanitised faction against this chronicle
function checkFactionRefs(cid, v, fid = null) {
  if (v.parent_id != null) {
    if (!getFaction(cid, v.parent_id)) return 'That parent faction is not in this chronicle.';
    if (fid && (v.parent_id === fid || createsCycle(cid, fid, v.parent_id))) return 'A faction cannot sit under itself.';
  }
  if (v.leader_cast_id != null && !getCast(cid, v.leader_cast_id)) return 'That leader is not in this chronicle\'s cast.';
  return null;
}
function checkCastRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this chronicle.';
  if (v.character_id != null) {
    const ch = db.prepare('SELECT id FROM characters WHERE id = ? AND chronicle_id = ? AND is_npc = 1').get(v.character_id, cid);
    if (!ch) return 'Only this chronicle\'s NPC sheets can be linked.';
  }
  return null;
}

function insert(table, cid, v) {
  const cols = ['chronicle_id', ...Object.keys(v)];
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
  const factions = db.prepare('SELECT * FROM setting_factions WHERE chronicle_id = ? ORDER BY archived, line, name').all(c.id).map(S.factionOut);
  const cast = db.prepare('SELECT * FROM setting_cast WHERE chronicle_id = ? ORDER BY name').all(c.id);
  const relations = db.prepare('SELECT faction_a, faction_b, value, note FROM setting_relations WHERE chronicle_id = ?').all(c.id);
  const npc_sheets = db.prepare('SELECT id, name FROM characters WHERE chronicle_id = ? AND is_npc = 1 ORDER BY name').all(c.id);
  const events = db.prepare('SELECT * FROM setting_events WHERE chronicle_id = ? ORDER BY date, id').all(c.id);
  const sessions = db.prepare(`SELECT id, number, title, status, ingame_start, ingame_end, started_at
                               FROM chronicle_sessions WHERE chronicle_id = ? ORDER BY number`).all(c.id);
  return {
    chronicle: { id: c.id, name: c.name, year: c.year, setting: c.setting, is_active: c.is_active },
    calendar: S.calendarOut(c),
    factions, cast, relations, npc_sheets, events, sessions,
  };
}

// ── GET /:id/setting — everything the Storyteller's setting workspace needs ──
router.get('/:id/setting', (req, res) => {
  try {
    const c = loadChronicle(req, res); if (!c) return;
    res.json(settingPayload(c));
  } catch (err) { fail(res, err); }
});

// ── Factions ─────────────────────────────────────────────────────────────────
router.post('/:id/setting/factions', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeFaction(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkFactionRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_factions', c.id, r.value);
    res.status(201).json(S.factionOut(getFaction(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/factions/:fid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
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

router.delete('/:id/setting/factions/:fid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const f = getFaction(c.id, req.params.fid);
    if (!f) return res.status(404).json({ error: 'Faction not found' });
    // Child factions and cast are kept, unattached (ON DELETE SET NULL); relations go (CASCADE)
    db.prepare('DELETE FROM setting_factions WHERE id = ?').run(f.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Cast ─────────────────────────────────────────────────────────────────────
router.post('/:id/setting/cast', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeCast(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_cast', c.id, r.value);
    res.status(201).json(getCast(c.id, id));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/cast/:kid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    const r = S.sanitizeCast(req.body, k);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_cast', k.id, r.value);
    res.json(getCast(c.id, k.id));
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/cast/:kid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    db.transaction(() => {
      db.prepare('UPDATE setting_factions SET leader_cast_id = NULL WHERE chronicle_id = ? AND leader_cast_id = ?').run(c.id, k.id);
      db.prepare('DELETE FROM setting_cast WHERE id = ?').run(k.id);
    })();
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Relations: PUT { a, b, value, note } — value 0 with no note clears the pair ──
router.put('/:id/setting/relations', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const key = S.relationKey(req.body.a, req.body.b);
    if (!key) return res.status(400).json({ error: 'Pick two different factions.' });
    if (!getFaction(c.id, key[0]) || !getFaction(c.id, key[1])) return res.status(400).json({ error: 'Both factions must be in this chronicle.' });
    const value = S.sanitizeRelationValue(req.body.value);
    const note = String(req.body.note ?? '').slice(0, 2000);
    if (value === 0 && !note.trim()) {
      db.prepare('DELETE FROM setting_relations WHERE faction_a = ? AND faction_b = ?').run(...key);
    } else {
      db.prepare(`INSERT INTO setting_relations (chronicle_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(faction_a, faction_b) DO UPDATE SET value = excluded.value, note = excluded.note`)
        .run(c.id, key[0], key[1], value, note);
    }
    res.json({ faction_a: key[0], faction_b: key[1], value, note });
  } catch (err) { fail(res, err); }
});

// ── Calendar: PUT { now?, start?, rules? } ───────────────────────────────────
// Phase 3 will roll faction goals when `now` moves forward; for now it is set
// directly, backwards included, so a mistake can be corrected.
router.put('/:id/setting/calendar', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeCalendar(req.body, c);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const v = r.value;
    // The first time a date is set, it is also where the chronicle began
    if (v.calendar_now && !c.calendar_start && !('calendar_start' in v)) v.calendar_start = v.calendar_now;
    const keys = Object.keys(v);
    if (keys.length) db.prepare(`UPDATE chronicles SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`).run(...Object.values(v), c.id);
    res.json(S.calendarOut(db.prepare('SELECT * FROM chronicles WHERE id = ?').get(c.id)));
  } catch (err) { fail(res, err); }
});

// ── Events ───────────────────────────────────────────────────────────────────
const getEvent = (cid, eid) => db.prepare('SELECT * FROM setting_events WHERE id = ? AND chronicle_id = ?').get(eid, cid);
function checkEventRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this chronicle.';
  return null;
}

router.post('/:id/setting/events', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeEvent(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkEventRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_events', c.id, r.value);
    res.status(201).json(getEvent(c.id, id));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/events/:eid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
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

router.delete('/:id/setting/events/:eid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const e = getEvent(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Event not found' });
    db.prepare('DELETE FROM setting_events WHERE id = ?').run(e.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

module.exports = router;
