// Worlds of Darkness: groups of chronicles and settings that span users.
//
// Roles, lowest to highest: participant < editor < approver < owner.
//   participant  reads the world (and later its wiki); sees in settings only
//                what is revealed to their character
//   editor       proposes changes (wiki; later, public-facing setting text)
//   approver     changes things directly and approves proposals; brings
//                chronicles and settings into the world
//   owner        everything, including members' roles. A world can have
//                several owners and never has none.
//
// Joining is opt-in for Storytellers (a chronicle or setting only joins a world
// when someone moves it in) and automatic for players: a character joining a
// chronicle in a world makes its player a participant, and a chronicle's
// Storytellers become approvers.
const db = require('./db');
const ST = require('./storytellers');

const ROLES = ['participant', 'editor', 'approver', 'owner'];
const rank = r => ROLES.indexOf(r);

// Join codes: unambiguous characters (no O/0, I/1)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newJoinCode() {
  for (let n = 0; n < 50; n++) {
    let code = '';
    for (let i = 0; i < 8; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!db.prepare('SELECT 1 FROM worlds WHERE join_code = ?').get(code)) return code;
  }
  throw new Error('Could not make a join code');
}

const getWorld = id => db.prepare('SELECT * FROM worlds WHERE id = ?').get(id);
function roleOf(worldId, userId) {
  if (!worldId || !userId) return null;
  return db.prepare('SELECT role FROM world_members WHERE world_id = ? AND user_id = ?').get(worldId, userId)?.role || null;
}
// Does userId hold at least `min` in the world?
const atLeast = (worldId, userId, min) => rank(roleOf(worldId, userId)) >= rank(min);

// Changes waiting for approval that this role may see: proposals about hidden
// pages stay with approvers; proposals about settings with editors and up
function openProposals(worldId, role) {
  const r = rank(role);
  return db.prepare(`SELECT COUNT(*) n FROM world_proposals x WHERE x.world_id = ? AND x.status = 'open'
    AND (? >= ? OR NOT EXISTS (SELECT 1 FROM world_pages p WHERE p.world_id = x.world_id AND p.page_id = x.page_id AND p.hidden = 1))
    AND (? >= ? OR x.kind NOT LIKE 'setting-%')`).get(worldId, r, rank('approver'), r, rank('editor')).n;
}

function log(worldId, userId, action, detail = {}) {
  db.prepare('INSERT INTO world_log (world_id, user_id, action, detail) VALUES (?, ?, ?, ?)')
    .run(worldId, userId || null, action, JSON.stringify(detail));
}

// Add someone, or raise their role. Never lowers a role: automatic joins
// (a player's character, a Storyteller's chronicle) must not undo what an
// owner set by hand. Returns the role they hold afterwards.
function ensureMember(worldId, userId, role, via, byUserId = null) {
  const cur = roleOf(worldId, userId);
  if (!cur) {
    db.prepare('INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, ?, ?)').run(worldId, userId, role, via);
    if (via !== 'created') log(worldId, byUserId ?? userId, 'joined', { user_id: userId, role, via });
    return role;
  }
  if (rank(role) > rank(cur)) {
    db.prepare('UPDATE world_members SET role = ? WHERE world_id = ? AND user_id = ?').run(role, worldId, userId);
    log(worldId, byUserId ?? userId, 'role', { user_id: userId, from: cur, to: role, via });
    return role;
  }
  return cur;
}

const ownerCount = worldId => db.prepare(`SELECT COUNT(*) n FROM world_members WHERE world_id = ? AND role = 'owner'`).get(worldId).n;

// Everyone who should be in a world because a chronicle is in it: its
// Storytellers as approvers, its players as participants.
function enrolChronicle(chronicleId, byUserId) {
  const c = db.prepare('SELECT id, user_id, world_id FROM chronicles WHERE id = ?').get(chronicleId);
  if (!c?.world_id) return;
  for (const u of ST.storytellersOf(c.id)) ensureMember(c.world_id, u.id, 'approver', 'storyteller', byUserId);
  const players = db.prepare(`SELECT DISTINCT user_id FROM characters WHERE chronicle_id = ? AND user_id IS NOT NULL`).all(c.id);
  for (const p of players) if (!ST.isST(c, p.user_id)) ensureMember(c.world_id, p.user_id, 'participant', 'chronicle', byUserId);
}

// A player's character has just joined a chronicle. Returns the world they
// were added to, if this made them a member, so the client can say so.
function onCharacterJoined(chronicleId, userId) {
  const c = db.prepare('SELECT id, user_id, world_id FROM chronicles WHERE id = ?').get(chronicleId);
  if (!c?.world_id || !userId) return null;
  const was = roleOf(c.world_id, userId);
  ensureMember(c.world_id, userId, ST.isST(c, userId) ? 'approver' : 'participant', ST.isST(c, userId) ? 'storyteller' : 'chronicle');
  if (was) return null;
  const w = getWorld(c.world_id);
  return w ? { id: w.id, name: w.name } : null;
}

// Someone has just become a Storyteller of a chronicle (troupe play)
function onStorytellerAdded(chronicleId, userId) {
  const c = db.prepare('SELECT world_id FROM chronicles WHERE id = ?').get(chronicleId);
  if (c?.world_id) ensureMember(c.world_id, userId, 'approver', 'storyteller');
}

// The world a character is in (its chronicle's)
function worldOfCharacter(charId) {
  return db.prepare(`SELECT c.world_id FROM characters ch JOIN chronicles c ON c.id = ch.chronicle_id WHERE ch.id = ?`).get(charId)?.world_id || null;
}

const fmtShare = v => ST.fmtShareId(v);

module.exports = { openProposals, ROLES, rank, newJoinCode, getWorld, roleOf, atLeast, log, ensureMember, ownerCount,
  enrolChronicle, onCharacterJoined, onStorytellerAdded, worldOfCharacter, fmtShare };
