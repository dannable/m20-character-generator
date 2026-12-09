// Who runs a chronicle. A chronicle has its owner (chronicles.user_id) and any
// number of extra Storytellers for troupe play (chronicle_storytellers). Every
// Storyteller has the same rights as the owner; the owner is only the name on
// the card and who a setting created for the chronicle belongs to.
const db = require('./db');

// c: a chronicle row with at least id and user_id
function isST(c, userId) {
  if (!c || !userId) return false;
  if (c.user_id === userId) return true;
  return !!db.prepare('SELECT 1 FROM chronicle_storytellers WHERE chronicle_id = ? AND user_id = ?').get(c.id, userId);
}

// Owner first, then the others in the order they joined
function storytellersOf(chronicleId) {
  const c = db.prepare('SELECT id, user_id FROM chronicles WHERE id = ?').get(chronicleId);
  if (!c) return [];
  const owner = db.prepare('SELECT id, username, share_id FROM users WHERE id = ?').get(c.user_id);
  const rest = db.prepare(`SELECT u.id, u.username, u.share_id FROM chronicle_storytellers cs
    JOIN users u ON u.id = cs.user_id WHERE cs.chronicle_id = ? AND cs.user_id != ? ORDER BY cs.added_at, u.id`).all(c.id, c.user_id);
  return [...(owner ? [{ ...owner, owner: true }] : []), ...rest.map(u => ({ ...u, owner: false }))];
}

// SQL fragment: chronicles this user runs (owner or extra Storyteller). Two params: userId, userId.
const RUNS_SQL = '(c.user_id = ? OR c.id IN (SELECT chronicle_id FROM chronicle_storytellers WHERE user_id = ?))';

// A setting this user may work on: theirs, or one a chronicle they run is played in
function maySetting(s, userId) {
  if (!s || !userId) return false;
  if (s.user_id === userId) return true;
  if (db.prepare(`SELECT 1 FROM chronicles c WHERE c.setting_id = ? AND ${RUNS_SQL}`).get(s.id, userId, userId)) return true;
  // Worlds phase 6: a world's approvers and owners see and edit its settings
  return !!(s.world_id && require('./worlds').atLeast(s.world_id, userId, 'approver'));
}

// An NPC sheet: its owner, its chronicle's Storytellers, or an approver or
// owner of the chronicle's world (worlds phase 6)
function mayNpc(ch, userId) {
  if (!ch || !userId || !ch.is_npc || !ch.chronicle_id) return false;
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(ch.chronicle_id);
  if (!c) return false;
  if (isST(c, userId)) return true;
  return !!(c.world_id && require('./worlds').atLeast(c.world_id, userId, 'approver'));
}

// Share IDs are stored as 8 hex digits and shown as ABCD-1234
const normShareId = v => String(v || '').toUpperCase().replace(/[^0-9A-F]/g, '');
const fmtShareId = v => (v && v.length === 8 ? `${v.slice(0, 4)}-${v.slice(4)}` : (v || ''));

module.exports = { isST, storytellersOf, maySetting, mayNpc, RUNS_SQL, normShareId, fmtShareId };
