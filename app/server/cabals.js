// Cabals (CABALS-PLAN-2026-12-11): groups of player characters inside a world.
// Storytellers make them (world approvers and owners; a chronicle's
// Storytellers bring them into their chronicle) and bring them into chronicles
// and stories. On a setting's Web a cabal is its own node: its members belong
// to it and are allied with each other.
const db = require('./db');
const W = require('./worlds');

const txt = (v, n) => String(v ?? '').slice(0, n);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);

// The world's player characters: who can be in its cabals
function worldPcs(wid) {
  return db.prepare(`SELECT ch.id, ch.name, ch.character_type, ch.chronicle_id, c.name AS chronicle, u.username AS player
    FROM characters ch JOIN chronicles c ON c.id = ch.chronicle_id LEFT JOIN users u ON u.id = ch.user_id
    WHERE c.world_id = ? AND (ch.is_npc IS NULL OR ch.is_npc = 0) ORDER BY ch.name COLLATE NOCASE`).all(wid);
}

const row = (wid, id) => db.prepare('SELECT * FROM cabals WHERE id = ? AND world_id = ?').get(id, wid);

// A cabal as sent to the client; Storyteller notes only for those who manage cabals
function out(c, { notes = false } = {}) {
  const members = db.prepare(`SELECT ch.id, ch.name, ch.character_type, ch.chronicle_id, ch.user_id, u.username AS player FROM cabal_members m
    JOIN characters ch ON ch.id = m.character_id LEFT JOIN users u ON u.id = ch.user_id WHERE m.cabal_id = ? ORDER BY ch.name COLLATE NOCASE`).all(c.id);
  const chronicles = db.prepare(`SELECT ch.id, ch.name FROM chronicle_cabals cc JOIN chronicles ch ON ch.id = cc.chronicle_id
    WHERE cc.cabal_id = ? ORDER BY ch.name COLLATE NOCASE`).all(c.id);
  return { id: c.id, world_id: c.world_id, name: c.name, description: c.description, ...(notes ? { notes: c.notes } : {}),
    members: members.map(m => ({ id: m.id, name: m.name, character_type: m.character_type, chronicle_id: m.chronicle_id, player: m.player || '' })),
    chronicles };
}

function list(wid, opts) {
  return db.prepare('SELECT * FROM cabals WHERE world_id = ? ORDER BY name COLLATE NOCASE').all(wid).map(c => out(c, opts));
}

// Who manages a world's cabals: its approvers and owners, and admins
const mayManage = (wid, userId, role) => role === 'admin' || W.atLeast(wid, userId, 'approver');

// { value } or { error }; member_ids must be the world's player characters
function clean(wid, b, prev) {
  const v = {};
  if (has(b, 'name') || !prev) {
    v.name = txt(b.name, 120).trim();
    if (!v.name) return { error: 'A cabal needs a name.' };
  }
  if (has(b, 'description')) v.description = txt(b.description, 4000);
  if (has(b, 'notes')) v.notes = txt(b.notes, 8000);
  if (has(b, 'member_ids')) {
    if (!Array.isArray(b.member_ids)) return { error: 'Members must be a list.' };
    const ok = new Set(worldPcs(wid).map(p => p.id));
    const ids = [...new Set(b.member_ids.map(Number))];
    if (ids.some(id => !ok.has(id))) return { error: 'Members must be player characters in this world’s chronicles.' };
    v.member_ids = ids;
  }
  return { value: v };
}

function save(wid, userId, b, prev = null) {
  const r = clean(wid, b, prev); if (r.error) return r;
  const { member_ids, ...cols } = r.value;
  let id = prev?.id;
  db.transaction(() => {
    if (!prev) id = Number(db.prepare('INSERT INTO cabals (world_id, name, created_by) VALUES (?, ?, ?)').run(wid, cols.name, userId).lastInsertRowid);
    const keys = Object.keys(cols);
    if (keys.length) db.prepare(`UPDATE cabals SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...keys.map(k => cols[k]), id);
    if (member_ids) {
      db.prepare('DELETE FROM cabal_members WHERE cabal_id = ?').run(id);
      const ins = db.prepare('INSERT INTO cabal_members (cabal_id, character_id) VALUES (?, ?)');
      for (const m of member_ids) ins.run(id, m);
    }
  })();
  return { id };
}

function remove(id) {
  db.transaction(() => {
    db.prepare(`DELETE FROM setting_layout WHERE node_kind = 'cabal' AND node_id = ?`).run(id);
    db.prepare('DELETE FROM cabals WHERE id = ?').run(id);
  })();
}

// The cabals brought into a chronicle
const ofChronicle = cid => db.prepare(`SELECT c.* FROM chronicle_cabals cc JOIN cabals c ON c.id = cc.cabal_id
  WHERE cc.chronicle_id = ? ORDER BY c.name COLLATE NOCASE`).all(cid);

// Bring exactly these cabals into a chronicle (they must be of its world).
// A cabal taken out is taken out of the chronicle's stories too.
function setForChronicle(chron, ids) {
  if (!chron.world_id) return { error: 'This chronicle isn’t in a world yet, and cabals live in worlds.' };
  if (!Array.isArray(ids)) return { error: 'Send the cabals as a list.' };
  const ok = new Set(db.prepare('SELECT id FROM cabals WHERE world_id = ?').all(chron.world_id).map(r => r.id));
  const want = [...new Set(ids.map(Number))];
  if (want.some(id => !ok.has(id))) return { error: 'Those cabals aren’t in this chronicle’s world.' };
  db.transaction(() => {
    db.prepare('DELETE FROM chronicle_cabals WHERE chronicle_id = ?').run(chron.id);
    const ins = db.prepare('INSERT INTO chronicle_cabals (chronicle_id, cabal_id) VALUES (?, ?)');
    for (const id of want) ins.run(chron.id, id);
    db.prepare(`DELETE FROM story_cabals WHERE story_id IN (SELECT id FROM stories WHERE chronicle_id = ?)
      AND cabal_id NOT IN (SELECT cabal_id FROM chronicle_cabals WHERE chronicle_id = ?)`).run(chron.id, chron.id);
  })();
  return {};
}

// A story's cabals: some of its chronicle's
function setForStory(chronId, storyId, ids) {
  if (!Array.isArray(ids)) return { error: 'Send the cabals as a list.' };
  const ok = new Set(ofChronicle(chronId).map(c => c.id));
  const want = [...new Set(ids.map(Number))];
  if (want.some(id => !ok.has(id))) return { error: 'A story can only follow cabals brought into its chronicle.' };
  db.prepare('DELETE FROM story_cabals WHERE story_id = ?').run(storyId);
  const ins = db.prepare('INSERT INTO story_cabals (story_id, cabal_id) VALUES (?, ?)');
  for (const id of want) ins.run(storyId, id);
  return {};
}
const ofStory = sid => db.prepare(`SELECT c.id, c.name FROM story_cabals sc JOIN cabals c ON c.id = sc.cabal_id
  WHERE sc.story_id = ? ORDER BY c.name COLLATE NOCASE`).all(sid);

// The cabals on a setting's Web: those brought into a chronicle played in it,
// and any with a member among its player characters. Members are only the
// characters on this Web (pcIds).
function forSetting(sid, pcIds) {
  const here = new Set(pcIds);
  const rows = db.prepare(`SELECT DISTINCT c.* FROM cabals c WHERE c.id IN (
      SELECT cc.cabal_id FROM chronicle_cabals cc JOIN chronicles ch ON ch.id = cc.chronicle_id WHERE ch.setting_id = ?)
    OR c.id IN (SELECT m.cabal_id FROM cabal_members m WHERE m.character_id IN (${pcIds.length ? pcIds.map(() => '?').join(',') : 'NULL'}))
    ORDER BY c.name COLLATE NOCASE`).all(sid, ...pcIds);
  return rows.map(c => ({ id: c.id, world_id: c.world_id, name: c.name, description: c.description,
    members: db.prepare('SELECT character_id FROM cabal_members WHERE cabal_id = ?').all(c.id).map(r => r.character_id).filter(id => here.has(id)) }));
}

module.exports = { worldPcs, row, out, list, mayManage, clean, save, remove, ofChronicle, setForChronicle, setForStory, ofStory, forSetting };
