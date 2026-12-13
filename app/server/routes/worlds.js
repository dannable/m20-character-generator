// /api/worlds: Worlds of Darkness, their members and what is in them.
// See server/worlds.js for the roles.
const express = require('express');
const db = require('../db');
const ST = require('../storytellers');
const W = require('../worlds');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };
const noGuests = (req, res, next) => req.session.role === 'guest'
  ? res.status(403).json({ error: 'Guest accounts cannot use worlds.' }) : next();
router.use(noGuests);

const uid = req => req.session.userId;
const isAdmin = req => req.session.role === 'admin';
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

// The world, and the caller's role in it. Admins may look at any world.
function load(req, res, min = 'participant') {
  const w = W.getWorld(+req.params.id);
  const role = w && W.roleOf(w.id, uid(req));
  if (!w || (!role && !isAdmin(req))) { res.status(404).json({ error: 'World not found.' }); return null; }
  if (W.rank(role) < W.rank(min)) {
    res.status(403).json({ error: { editor: 'Only editors and above can do that.', approver: 'Only approvers and owners can do that.', owner: 'Only an owner of this world can do that.' }[min] || 'Not allowed.' });
    return null;
  }
  return { w, role };
}

const username = id => db.prepare('SELECT username FROM users WHERE id = ?').get(id)?.username || 'someone';

function summary(w, userId) {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  return {
    id: w.id, name: w.name, description: w.description, archived: !!w.archived,
    my_role: W.roleOf(w.id, userId),
    counts: {
      members: n('SELECT COUNT(*) n FROM world_members WHERE world_id = ?', w.id),
      chronicles: n('SELECT COUNT(*) n FROM chronicles WHERE world_id = ?', w.id),
      settings: n('SELECT COUNT(*) n FROM settings WHERE world_id = ?', w.id),
    },
  };
}

// ── GET /api/worlds — the worlds I belong to ────────────────────────────────
router.get('/', (req, res) => {
  try {
    const rows = db.prepare(`SELECT w.* FROM worlds w JOIN world_members m ON m.world_id = w.id
      WHERE m.user_id = ? ORDER BY w.archived, w.name COLLATE NOCASE`).all(uid(req));
    res.json(rows.map(w => summary(w, uid(req))));
  } catch (err) { fail(res, err); }
});

// ── POST /api/worlds — start a world; the creator is its first owner ────────
router.post('/', (req, res) => {
  try {
    const name = clean(req.body?.name, 80);
    if (!name) return res.status(400).json({ error: 'A world needs a name.' });
    const id = db.transaction(() => {
      const id = Number(db.prepare('INSERT INTO worlds (name, description, join_code, created_by) VALUES (?, ?, ?, ?)')
        .run(name, clean(req.body?.description, 2000), W.newJoinCode(), uid(req)).lastInsertRowid);
      W.ensureMember(id, uid(req), 'owner', 'created');
      W.log(id, uid(req), 'created', { name });
      return id;
    })();
    res.status(201).json(summary(W.getWorld(id), uid(req)));
  } catch (err) { fail(res, err); }
});

// ── Join links ──────────────────────────────────────────────────────────────
const byCode = code => db.prepare('SELECT * FROM worlds WHERE join_code = ?').get(String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

router.get('/join/:code', (req, res) => {
  try {
    const w = byCode(req.params.code);
    if (!w || !w.join_enabled || w.archived) return res.status(404).json({ error: 'That join link does not work. It may have been replaced or turned off.' });
    const owners = db.prepare(`SELECT u.username FROM world_members m JOIN users u ON u.id = m.user_id WHERE m.world_id = ? AND m.role = 'owner' ORDER BY m.joined_at`).all(w.id).map(r => r.username);
    res.json({ id: w.id, name: w.name, description: w.description, owners, my_role: W.roleOf(w.id, uid(req)),
      members: db.prepare('SELECT COUNT(*) n FROM world_members WHERE world_id = ?').get(w.id).n });
  } catch (err) { fail(res, err); }
});

router.post('/join/:code', (req, res) => {
  try {
    const w = byCode(req.params.code);
    if (!w || !w.join_enabled || w.archived) return res.status(404).json({ error: 'That join link does not work. It may have been replaced or turned off.' });
    const was = W.roleOf(w.id, uid(req));
    const role = W.ensureMember(w.id, uid(req), 'participant', 'link');
    res.json({ id: w.id, name: w.name, role, already: !!was });
  } catch (err) { fail(res, err); }
});

// ── GET /api/worlds/:id — the world page ────────────────────────────────────
router.get('/:id', (req, res) => {
  try {
    const ctx = load(req, res); if (!ctx) return;
    const { w, role } = ctx;
    const me = uid(req);
    const members = db.prepare(`SELECT m.user_id, m.role, m.via, m.joined_at, u.username, u.share_id
      FROM world_members m JOIN users u ON u.id = m.user_id WHERE m.world_id = ?`).all(w.id)
      .map(m => ({ ...m, share_id: W.fmtShare(m.share_id), me: m.user_id === me }))
      .sort((a, b) => W.rank(b.role) - W.rank(a.role) || a.username.localeCompare(b.username));
    const chronicles = db.prepare(`SELECT c.id, c.name, c.is_active, c.setting_id, c.user_id,
        (SELECT COUNT(*) FROM characters ch WHERE ch.chronicle_id = c.id) AS member_count
      FROM chronicles c WHERE c.world_id = ? ORDER BY c.is_active DESC, c.name COLLATE NOCASE`).all(w.id)
      .map(c => ({ id: c.id, name: c.name, is_active: c.is_active, setting_id: c.setting_id, member_count: c.member_count,
        storytellers: ST.storytellersOf(c.id).map(u => u.username), i_run: ST.isST(c, me),
        i_play: !!db.prepare('SELECT 1 FROM characters WHERE chronicle_id = ? AND user_id = ?').get(c.id, me) }));
    const settings = db.prepare(`SELECT s.id, s.name, s.year, s.user_id, s.archived, s.world_id FROM settings s WHERE s.world_id = ? ORDER BY s.archived, s.name COLLATE NOCASE`).all(w.id)
      .map(s => ({ id: s.id, name: s.name, year: s.year, archived: !!s.archived, owner: username(s.user_id), i_may: ST.maySetting(s, me) }));
    const names = new Map();
    const nameOf = id => { if (!names.has(id)) names.set(id, id ? username(id) : 'someone'); return names.get(id); };
    const logRows = db.prepare('SELECT * FROM world_log WHERE world_id = ? ORDER BY id DESC LIMIT 80').all(w.id).map(r => {
      const d = (() => { try { return JSON.parse(r.detail); } catch { return {}; } })();
      if (d.user_id) d.user = nameOf(d.user_id);
      return { id: r.id, action: r.action, detail: d, at: r.at, by: nameOf(r.user_id) };
    });
    // Encyclopedia changes to hidden pages stay with approvers and owners
    const seesHidden = W.rank(role) >= W.rank('approver');
    const hidden = seesHidden ? new Set() : new Set(db.prepare('SELECT page_id FROM world_pages WHERE world_id = ? AND hidden = 1').all(w.id).map(x => x.page_id));
    // Setting work is for those who can see it: edits for approvers and up,
    // proposals about settings for editors and up
    const r = W.rank(role);
    const log = logRows.filter(l => !(l.action.startsWith('wiki-') && l.detail.page && hidden.has(l.detail.page))
      && !(l.action === 'setting-edit' && r < W.rank('approver'))
      && !(/^setting-(proposed|approved)$/.test(l.action) && r < W.rank('editor'))
      && !(/^wiki-(rejected|withdrawn)$/.test(l.action) && /^setting:/.test(l.detail.page || '') && r < W.rank('editor')));
    // NPC sheets in the world's chronicles, for approvers and owners
    const npcs = r >= W.rank('approver') ? db.prepare(`SELECT ch.id, ch.name, c.name AS chronicle FROM characters ch JOIN chronicles c ON c.id = ch.chronicle_id
      WHERE c.world_id = ? AND ch.is_npc = 1 ORDER BY ch.name`).all(w.id) : [];
    res.json({
      ...summary(w, me), my_role: role, created_at: w.created_at,
      join_code: W.rank(role) >= W.rank('approver') ? w.join_code : null,
      join_enabled: !!w.join_enabled,
      members, chronicles, settings, log, npcs,
      can_open_settings: r >= W.rank('approver'), can_propose_settings: r >= W.rank('editor'),
      open_proposals: W.openProposals(w.id, role),
    });
  } catch (err) { fail(res, err); }
});

// ── PUT /api/worlds/:id — name and description (owners) ─────────────────────
router.put('/:id', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    const name = req.body?.name !== undefined ? clean(req.body.name, 80) : ctx.w.name;
    if (!name) return res.status(400).json({ error: 'A world needs a name.' });
    const description = req.body?.description !== undefined ? clean(req.body.description, 2000) : ctx.w.description;
    db.prepare('UPDATE worlds SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(name, description, ctx.w.id);
    if (name !== ctx.w.name) W.log(ctx.w.id, uid(req), 'renamed', { from: ctx.w.name, to: name });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Join link: a new one, or on/off (owners) ────────────────────────────────
router.post('/:id/join-code', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    const code = W.newJoinCode();
    db.prepare('UPDATE worlds SET join_code = ?, join_enabled = 1 WHERE id = ?').run(code, ctx.w.id);
    W.log(ctx.w.id, uid(req), 'join-link', { change: 'new' });
    res.json({ join_code: code, join_enabled: true });
  } catch (err) { fail(res, err); }
});
router.put('/:id/join', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    const on = !!req.body?.enabled;
    db.prepare('UPDATE worlds SET join_enabled = ? WHERE id = ?').run(on ? 1 : 0, ctx.w.id);
    W.log(ctx.w.id, uid(req), 'join-link', { change: on ? 'on' : 'off' });
    res.json({ join_enabled: on });
  } catch (err) { fail(res, err); }
});

// What keeps someone in a world: chronicles they run and settings they own in it
function ties(worldId, userId) {
  const chronicles = db.prepare(`SELECT c.name FROM chronicles c WHERE c.world_id = ? AND ${ST.RUNS_SQL}`).all(worldId, userId, userId).map(r => r.name);
  const settings = db.prepare('SELECT name FROM settings WHERE world_id = ? AND user_id = ?').all(worldId, userId).map(r => r.name);
  return { chronicles, settings };
}

// ── PUT /api/worlds/:id/members/:uid — change a role (owners) ───────────────
router.put('/:id/members/:uid', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    const target = +req.params.uid, to = String(req.body?.role || '');
    if (!W.ROLES.includes(to)) return res.status(400).json({ error: 'Unknown role.' });
    const from = W.roleOf(ctx.w.id, target);
    if (!from) return res.status(404).json({ error: 'They are not in this world.' });
    if (from === to) return res.json({ role: to });
    if (from === 'owner' && W.ownerCount(ctx.w.id) <= 1) return res.status(400).json({ error: 'A world always needs an owner. Make someone else an owner first.' });
    db.prepare('UPDATE world_members SET role = ? WHERE world_id = ? AND user_id = ?').run(to, ctx.w.id, target);
    W.log(ctx.w.id, uid(req), 'role', { user_id: target, from, to });
    res.json({ role: to });
  } catch (err) { fail(res, err); }
});

// ── DELETE /api/worlds/:id/members/:uid — remove someone (owners) or leave ──
router.delete('/:id/members/:uid', (req, res) => {
  try {
    const target = +req.params.uid, self = target === uid(req);
    const ctx = load(req, res, self ? 'participant' : 'owner'); if (!ctx) return;
    const role = W.roleOf(ctx.w.id, target);
    if (!role) return res.status(404).json({ error: 'They are not in this world.' });
    if (role === 'owner' && W.ownerCount(ctx.w.id) <= 1)
      return res.status(400).json({ error: self ? 'You are the only owner. Make someone else an owner first, or delete the world.' : 'A world always needs an owner.' });
    const t = ties(ctx.w.id, target);
    if (t.chronicles.length || t.settings.length) {
      const what = [...t.chronicles.map(n => `the chronicle ${n}`), ...t.settings.map(n => `the setting ${n}`)].join(', ');
      return res.status(400).json({ error: `${self ? 'You still run' : 'They still run'} ${what} in this world. Take ${t.chronicles.length + t.settings.length === 1 ? 'it' : 'them'} out of the world first.` });
    }
    db.prepare('DELETE FROM world_members WHERE world_id = ? AND user_id = ?').run(ctx.w.id, target);
    W.log(ctx.w.id, uid(req), self ? 'left' : 'removed', { user_id: target });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Archive, delete (owners) ────────────────────────────────────────────────
router.put('/:id/archived', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    const on = !!req.body?.archived;
    db.prepare('UPDATE worlds SET archived = ? WHERE id = ?').run(on ? 1 : 0, ctx.w.id);
    W.log(ctx.w.id, uid(req), on ? 'archived' : 'unarchived', {});
    res.json({ archived: on });
  } catch (err) { fail(res, err); }
});
router.delete('/:id', (req, res) => {
  try {
    const ctx = load(req, res, 'owner'); if (!ctx) return;
    db.transaction(() => {
      // Chronicles and settings are kept; they just stop belonging to a world
      db.prepare('UPDATE chronicles SET world_id = NULL WHERE world_id = ?').run(ctx.w.id);
      db.prepare('UPDATE cabals SET world_id = NULL WHERE world_id = ? AND chronicle_id IS NOT NULL').run(ctx.w.id);   // a chronicle's own cabal stays with it
      db.prepare('UPDATE settings SET world_id = NULL WHERE world_id = ?').run(ctx.w.id);
      db.prepare('DELETE FROM worlds WHERE id = ?').run(ctx.w.id);
    })();
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Moving chronicles and settings in and out ───────────────────────────────
// Into a world: you must run the chronicle (or work on the setting) and be an
// approver or owner of the world. Out of one: the chronicle's Storytellers (or
// the setting's), or an owner of the world.

// Where can this user put things? Worlds they approve in.
router.get('/mine/targets', (req, res) => {
  try {
    res.json(db.prepare(`SELECT w.id, w.name, m.role FROM worlds w JOIN world_members m ON m.world_id = w.id
      WHERE m.user_id = ? AND m.role IN ('approver', 'owner') AND w.archived = 0 ORDER BY w.name COLLATE NOCASE`).all(uid(req)));
  } catch (err) { fail(res, err); }
});

function mayMoveOut(req, worldId, mayItem) {
  return mayItem || W.roleOf(worldId, uid(req)) === 'owner' || isAdmin(req);
}

// Move a setting (used by moveChronicle too). Returns { ok } or { error }.
function moveSetting(req, s, to) {
  const from = s.world_id || null;
  if (from === to) return { ok: true, unchanged: true };
  const mayItem = ST.maySetting(s, uid(req)) || isAdmin(req);
  if (from && !mayMoveOut(req, from, mayItem)) return { error: 'Only its Storytellers or an owner of its world can take this setting out.' };
  if (to) {
    if (!mayItem) return { error: 'You can only bring in settings you work on.' };
    if (!W.atLeast(to, uid(req), 'approver')) return { error: 'Only approvers and owners can bring things into a world.' };
  }
  db.prepare('UPDATE settings SET world_id = ? WHERE id = ?').run(to, s.id);
  if (from) W.log(from, uid(req), 'setting-out', { id: s.id, name: s.name });
  if (to) {
    W.log(to, uid(req), 'setting-in', { id: s.id, name: s.name });
    W.ensureMember(to, s.user_id, 'approver', 'storyteller', uid(req));
  }
  return { ok: true };
}

function moveChronicle(req, c, to, withSetting) {
  const from = c.world_id || null;
  const mayItem = ST.isST(c, uid(req)) || isAdmin(req);
  if (from !== to) {
    if (from && !mayMoveOut(req, from, mayItem)) return { error: 'Only its Storytellers or an owner of its world can take this chronicle out.' };
    if (to) {
      if (!mayItem) return { error: 'You can only bring in chronicles you run.' };
      if (!W.atLeast(to, uid(req), 'approver')) return { error: 'Only approvers and owners can bring things into a world.' };
    }
  }
  let setting = null;
  db.transaction(() => {
    if (from !== to) {
      db.prepare('UPDATE chronicles SET world_id = ? WHERE id = ?').run(to, c.id);
      require('../cabals').followChronicle(c.id, to);   // its own cabals go with it
      if (from) W.log(from, uid(req), 'chronicle-out', { id: c.id, name: c.name });
      if (to) { W.log(to, uid(req), 'chronicle-in', { id: c.id, name: c.name }); W.enrolChronicle(c.id, uid(req)); }
    }
    // Its setting follows when nothing else holds it back: no other chronicle
    // plays in it from outside the destination world
    if (withSetting && c.setting_id) {
      const s = db.prepare('SELECT * FROM settings WHERE id = ?').get(c.setting_id);
      if (s && (s.world_id || null) !== to) {
        const others = db.prepare('SELECT name, world_id FROM chronicles WHERE setting_id = ? AND id != ?').all(s.id, c.id)
          .filter(o => (o.world_id || null) !== to);
        if (others.length) setting = { moved: false, name: s.name, reason: `${others.map(o => o.name).join(', ')} also play${others.length === 1 ? 's' : ''} in it` };
        else {
          const r = moveSetting(req, s, to);
          setting = r.ok ? { moved: true, name: s.name } : { moved: false, name: s.name, reason: r.error };
        }
      }
    }
  })();
  if (to && from !== to) { try { require('../world-rules').importChronicle(to, c.id, uid(req)); } catch (e) { console.error('world import', e.message); } }
  return { ok: true, setting };
}

router.put('/chronicle/:cid', (req, res) => {
  try {
    const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(+req.params.cid);
    if (!c) return res.status(404).json({ error: 'Chronicle not found.' });
    const to = req.body?.world_id ? +req.body.world_id : null;
    if (to && !W.getWorld(to)) return res.status(404).json({ error: 'World not found.' });
    const r = moveChronicle(req, c, to, req.body?.with_setting !== false);
    if (r.error) return res.status(403).json({ error: r.error });
    res.json(r);
  } catch (err) { fail(res, err); }
});

router.put('/setting/:sid', (req, res) => {
  try {
    const s = db.prepare('SELECT * FROM settings WHERE id = ?').get(+req.params.sid);
    if (!s) return res.status(404).json({ error: 'Setting not found.' });
    const to = req.body?.world_id ? +req.body.world_id : null;
    if (to && !W.getWorld(to)) return res.status(404).json({ error: 'World not found.' });
    const r = moveSetting(req, s, to);
    if (r.error) return res.status(403).json({ error: r.error });
    res.json(r);
  } catch (err) { fail(res, err); }
});

module.exports = router;
