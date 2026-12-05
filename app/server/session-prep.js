// Session prep (WEB-PLAN-2026-12-04.md, step 6a): the factions, NPCs, places
// and threads of a chronicle's setting that a session brings into play.
// sessionId null is the list for the next session.
const db = require('./db');

const TABLES = { faction: 'setting_factions', cast: 'setting_cast', place: 'setting_places', thread: 'setting_threads' };
const KINDS = Object.keys(TABLES);

const out = r => ({ kind: r.node_kind, id: r.node_id, note: r.note, revealed: !!r.revealed });

// The list for one session (or the next), in the chronicle's current setting
function list(chronicleId, sessionId, settingId) {
  if (!settingId) return [];
  return db.prepare(`SELECT * FROM session_nodes WHERE chronicle_id = ? AND IFNULL(session_id, 0) = ? AND setting_id = ? ORDER BY id`)
    .all(chronicleId, sessionId || 0, settingId).map(out);
}

// Every chronicle's next-session list, for the setting's Web
function nextForSetting(settingId) {
  return db.prepare(`SELECT n.* FROM session_nodes n JOIN chronicles c ON c.id = n.chronicle_id
    WHERE n.session_id IS NULL AND n.setting_id = ? AND c.setting_id = ? ORDER BY n.id`).all(settingId, settingId)
    .map(r => ({ chronicle_id: r.chronicle_id, ...out(r) }));
}

// Add (on) or take out (!on) one node; a note may be set when adding.
// Returns an error message, or '' when done.
function set(chronicleId, sessionId, settingId, body) {
  const kind = String(body?.kind || ''), id = parseInt(body?.id, 10);
  if (!TABLES[kind]) return 'Only factions, NPCs, places and threads can be brought into play.';
  if (!db.prepare(`SELECT 1 FROM ${TABLES[kind]} WHERE id = ? AND setting_id = ?`).get(id, settingId)) return 'Not found in this chronicle’s setting.';
  const where = 'chronicle_id = ? AND IFNULL(session_id, 0) = ? AND node_kind = ? AND node_id = ?';
  const args = [chronicleId, sessionId || 0, kind, id];
  if (body.on === false) { db.prepare(`DELETE FROM session_nodes WHERE ${where}`).run(...args); return ''; }
  const note = body.note !== undefined ? String(body.note).slice(0, 1000) : null;
  const cur = db.prepare(`SELECT id FROM session_nodes WHERE ${where}`).get(...args);
  if (cur) { if (note !== null) db.prepare('UPDATE session_nodes SET note = ? WHERE id = ?').run(note, cur.id); }
  else db.prepare('INSERT INTO session_nodes (chronicle_id, session_id, setting_id, node_kind, node_id, note) VALUES (?, ?, ?, ?, ?, ?)')
    .run(chronicleId, sessionId || null, settingId, kind, id, note || '');
  return '';
}

// A session starts: the prepared list becomes that session's
function start(chronicleId, sessionId) {
  db.prepare('UPDATE session_nodes SET session_id = ? WHERE chronicle_id = ? AND session_id IS NULL').run(sessionId, chronicleId);
}

// The players learned about a node in this session: reveal it to each of the
// chronicle's player characters, keeping anything already revealed to them
function reveal(chronicleId, sessionId, settingId, kind, id) {
  const row = db.prepare('SELECT * FROM session_nodes WHERE chronicle_id = ? AND session_id = ? AND node_kind = ? AND node_id = ? AND setting_id = ?')
    .get(chronicleId, sessionId, kind, parseInt(id, 10), settingId);
  if (!row) return { error: 'That is not in play in this session.' };
  const pcs = db.prepare('SELECT id FROM characters WHERE chronicle_id = ? AND (is_npc IS NULL OR is_npc = 0)').all(chronicleId);
  db.transaction(() => {
    const has = db.prepare('SELECT 1 FROM setting_reveals WHERE entity_kind = ? AND entity_id = ? AND (character_id = ? OR character_id IS NULL)');
    const ins = db.prepare('INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, ?, ?, ?, 1)');
    for (const p of pcs) if (!has.get(kind, row.node_id, p.id)) ins.run(settingId, kind, row.node_id, p.id);
    db.prepare('UPDATE session_nodes SET revealed = 1 WHERE id = ?').run(row.id);
  })();
  return { revealed: pcs.length };
}

// Which sessions each node was in play in (the journal, step 6b)
function appearances(settingId) {
  return db.prepare(`SELECT n.session_id, n.node_kind AS kind, n.node_id AS id, n.revealed FROM session_nodes n
    JOIN chronicle_sessions s ON s.id = n.session_id JOIN chronicles c ON c.id = s.chronicle_id
    WHERE n.setting_id = ? AND c.setting_id = ? ORDER BY s.started_at, s.id`).all(settingId, settingId)
    .map(r => ({ ...r, revealed: !!r.revealed }));
}

module.exports = { KINDS, list, nextForSetting, set, start, reveal, appearances };
