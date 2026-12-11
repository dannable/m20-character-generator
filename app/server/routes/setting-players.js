// Living setting, phase 5: the player side. Mounted at /api/chronicles; each
// chronicle answers from the setting it is played in (P.access gives a.s).
// Players see only what has been revealed to their character (see
// server/setting-players.js) and manage their own ties, downtime actions and
// projects. The Storyteller may do all of it for any character.
const express  = require('express');
const db       = require('../db');
const P        = require('../setting-players');
const Downtime = require('../../public/js/setting-downtime');
const Portraits = require('../setting-portraits');
const BgRequests = require('../bg-requests');
const BgWeb    = require('../../public/js/bg-web');
const router   = express.Router();

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };
const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

function insert(table, v) {
  const cols = Object.keys(v);
  return Number(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(v)).lastInsertRowid);
}
function update(table, id, v) {
  const keys = Object.keys(v); if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...Object.values(v), id);
}
// Write access: the chronicle must be active
function writable(a, res) {
  if (a.c.is_active === 0) { res.status(400).json({ error: 'This chronicle is inactive.' }); return false; }
  return true;
}
// Is this setting entity revealed to the character (or are you the ST)?
function visible(a, ch, kind, id) {
  if (a.role === 'st') return true;
  return (P.stageMap(P.reveals(a.s.id), ch.id)[`${kind}:${id}`] || 0) > 0;
}
const inSetting = (table, sid, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ? AND setting_id = ?`).get(id, sid);

// ── GET /:id/setting/player?character_id= ───────────────────────────────────
router.get('/:id/setting/player', (req, res) => {
  try {
    const a = P.access(req, res); if (!a) return;
    const here = P.pcs(a.s.id).filter(c => c.chronicle_id === a.c.id);
    const mine = a.role === 'st' ? here : here.filter(c => c.user_id === req.session.userId);
    const id = Number(req.query.character_id) || mine[0]?.id;
    const ch = id ? P.characterFor(a, req, id) : null;
    if (!ch) return res.status(mine.length ? 404 : 400).json({ error: mine.length ? 'Character not found' : 'This chronicle has no player characters yet.' });
    res.json({ ...P.playerView(a.c, a.s, ch), role: a.role, my_characters: mine.map(c => ({ id: c.id, name: c.name })) });
  } catch (err) { fail(res, err); }
});

// ── GET /:id/setting/player/portraits/:kind/:nid?character_id= ─────────────
// A node's picture, for a character who knows the node
router.get('/:id/setting/player/portraits/:kind/:nid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a) return;
    const ch = P.characterFor(a, req, req.query.character_id);
    if (!ch) return res.status(403).json({ error: 'That is not your character.' });
    const kind = req.params.kind, id = Number(req.params.nid);
    const known = kind === 'pc'
      ? !!db.prepare('SELECT 1 FROM characters WHERE id = ? AND chronicle_id = ? AND (is_npc IS NULL OR is_npc = 0)').get(id, a.c.id)
      : ['faction', 'cast', 'place', 'thread'].includes(kind) && (P.stageMap(P.reveals(a.s.id), ch.id)[`${kind}:${id}`] || 0) > 0;
    const f = known ? Portraits.read(a.s.id, kind, id) : null;
    if (!f) return res.status(404).json({ error: 'No portrait' });
    res.set({ 'Content-Type': f.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'" });
    res.sendFile(f.path);
  } catch (err) { fail(res, err); }
});

// ── Ties ─────────────────────────────────────────────────────────────────────
function checkTie(a, ch, v, tieId = null) {
  const cur = tieId ? db.prepare('SELECT * FROM character_ties WHERE id = ?').get(tieId) : {};
  const bg = v.background ?? cur.background, dots = v.dots ?? cur.dots;
  const rating = Number(parse(ch.backgrounds, {})[bg]) || 0;
  if (!rating) return `${ch.name} has no ${Downtime.TIE_BACKGROUNDS[bg]}.`;
  // Dots already tied, or waiting in a request for something new, are taken
  const used = (BgRequests.reserved(ch.id, a.s.id)[bg] || 0) - (tieId && cur.background === bg ? cur.dots : 0);
  if (used + dots > rating) return `${ch.name} has ${rating} dot${rating === 1 ? '' : 's'} of ${Downtime.TIE_BACKGROUNDS[bg]}, ${used} already tied or asked for.`;
  if (v.faction_id != null && (!inSetting('setting_factions', a.s.id, v.faction_id) || !visible(a, ch, 'faction', v.faction_id))) return 'That faction is not one you know.';
  if (v.cast_id != null && (!inSetting('setting_cast', a.s.id, v.cast_id) || !visible(a, ch, 'cast', v.cast_id))) return 'That person is not someone you know.';
  if (v.place_id != null && (!inSetting('setting_places', a.s.id, v.place_id) || !visible(a, ch, 'place', v.place_id))) return 'That place is not one you know.';
  return null;
}
router.post('/:id/setting/player/ties', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const ch = P.characterFor(a, req, req.body?.character_id);
    if (!ch) return res.status(403).json({ error: 'That is not your character.' });
    const r = Downtime.sanitizeTie(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkTie(a, ch, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('character_ties', { setting_id: a.s.id, character_id: ch.id, ...r.value, shown: req.body?.shown ? 1 : 0 });
    res.status(201).json(P.tieOut(db.prepare('SELECT * FROM character_ties WHERE id = ?').get(id)));
  } catch (err) { fail(res, err); }
});
function ownTie(a, req, res) {
  const t = inSetting('character_ties', a.s.id, req.params.tid);
  if (!t) { res.status(404).json({ error: 'Tie not found' }); return null; }
  const ch = P.characterFor(a, req, t.character_id);
  if (!ch) { res.status(403).json({ error: 'That is not your character.' }); return null; }
  return { t, ch };
}
router.put('/:id/setting/player/ties/:tid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownTie(a, req, res); if (!o) return;
    const body = { ...req.body };
    // Changing the target replaces the other one
    if ('faction_id' in body && body.faction_id) { body.cast_id = null; body.place_id = null; }
    if ('cast_id' in body && body.cast_id) { body.faction_id = null; body.place_id = null; }
    if ('place_id' in body && body.place_id) { body.faction_id = null; body.cast_id = null; }
    const r = Downtime.sanitizeTie(body, o.t);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkTie(a, o.ch, r.value, o.t.id);
    if (bad) return res.status(400).json({ error: bad });
    // Only the Storyteller clears a threat by hand (players do it by tending the tie)
    if (a.role === 'st') {
      if ('threatened' in req.body) r.value.threatened = req.body.threatened ? 1 : 0;
      if ('threat_note' in req.body) r.value.threat_note = String(req.body.threat_note ?? '').slice(0, 500);
    }
    db.transaction(() => {
      update('character_ties', o.t.id, r.value);
      // Shown to the other players, or kept to this character
      if ('shown' in req.body && !!req.body.shown !== !!o.t.shown) BgRequests.setShown(o.t, !!req.body.shown);
    })();
    res.json(P.tieOut(db.prepare('SELECT * FROM character_ties WHERE id = ?').get(o.t.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/setting/player/ties/:tid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownTie(a, req, res); if (!o) return;
    db.prepare('DELETE FROM character_ties WHERE id = ?').run(o.t.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Requests: something new a Background brings (BACKGROUNDS-WEB-PLAN) ──────
// The chronicle's rule decides: off (not allowed), requests (the Storyteller
// approves), auto (made at once). The Storyteller's own requests apply at once.
const bgMode = a => BgWeb.mode(parse(a.c.rules, {}));
router.post('/:id/setting/player/requests', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const ch = P.characterFor(a, req, req.body?.character_id);
    if (!ch) return res.status(403).json({ error: 'That is not your character.' });
    const mode = bgMode(a);
    if (mode === 'off' && a.role !== 'st') return res.status(403).json({ error: 'The Storyteller has turned this off for this chronicle.' });
    const r = BgRequests.sanitize(req.body, ch);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = BgRequests.overBudget(ch, a.s.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    let row;
    db.transaction(() => {
      const id = insert('setting_requests', { setting_id: a.s.id, chronicle_id: a.c.id, character_id: ch.id, user_id: req.session.userId,
        kind: r.kind, content: JSON.stringify(r.value) });
      row = db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(id);
      if (mode === 'auto' || a.role === 'st') BgRequests.apply(row, {}, a.role === 'st' ? req.session.userId : null, a.role !== 'st');
    })();
    res.status(201).json(BgRequests.out(db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(row.id)));
  } catch (err) { fail(res, err); }
});
function ownRequest(a, req, res) {
  const r = db.prepare("SELECT * FROM setting_requests WHERE id = ? AND setting_id = ? AND chronicle_id = ?").get(req.params.rid, a.s.id, a.c.id);
  if (!r) { res.status(404).json({ error: 'Request not found' }); return null; }
  const ch = P.characterFor(a, req, r.character_id);
  if (!ch) { res.status(403).json({ error: 'That is not your character.' }); return null; }
  if (r.status !== 'open') { res.status(409).json({ error: 'That request has already been decided.' }); return null; }
  return { r, ch };
}
router.put('/:id/setting/player/requests/:rid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownRequest(a, req, res); if (!o) return;
    const cur = parse(o.r.content, {});
    const v = BgRequests.sanitize({ ...cur, ...req.body, background: cur.background }, o.ch);
    if (!v.ok) return res.status(400).json({ error: v.error });
    const bad = BgRequests.overBudget(o.ch, a.s.id, v.value, o.r.id);
    if (bad) return res.status(400).json({ error: bad });
    db.prepare('UPDATE setting_requests SET content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(JSON.stringify(v.value), o.r.id);
    res.json(BgRequests.out(db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(o.r.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/setting/player/requests/:rid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownRequest(a, req, res); if (!o) return;
    db.prepare("UPDATE setting_requests SET status = 'withdrawn', decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(o.r.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Downtime actions ─────────────────────────────────────────────────────────
function checkAction(a, ch, v, cur = {}) {
  const get = k => k in v ? v[k] : cur[k];
  const kind = get('kind');
  if (get('goal_id') != null) {
    const g = inSetting('setting_goals', a.s.id, get('goal_id'));
    if (!g || !visible(a, ch, 'goal', g.id)) return 'That goal is not one you know about.';
    if (a.role !== 'st' && kind !== 'lead' && (P.stageMap(P.reveals(a.s.id), ch.id)[`goal:${g.id}`] || 0) < 2) return 'You only have a rumour of that goal. Work a lead first.';
  }
  if (get('faction_id') != null && (!inSetting('setting_factions', a.s.id, get('faction_id')) || !visible(a, ch, 'faction', get('faction_id')))) return 'That faction is not one you know.';
  if (get('tie_id') != null) { const t = inSetting('character_ties', a.s.id, get('tie_id')); if (!t || t.character_id !== ch.id) return 'That is not one of your ties.'; }
  if (get('project_id') != null) { const p = inSetting('pc_projects', a.s.id, get('project_id')); if (!p || p.character_id !== ch.id) return 'That is not one of your projects.'; }
  const avail = new Set(Downtime.traits(ch).map(t => t.key));
  for (const k of parse(get('traits'), [])) if (!avail.has(k)) return `${ch.name} has no ${k.split('.').pop()} to roll.`;
  return null;
}
router.post('/:id/setting/player/actions', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const ch = P.characterFor(a, req, req.body?.character_id);
    if (!ch) return res.status(403).json({ error: 'That is not your character.' });
    const r = Downtime.sanitizeAction(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    if (a.role !== 'st') delete r.value.difficulty;
    const bad = checkAction(a, ch, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const limit = P.options(a.s).actions_per_turn;
    const n = db.prepare("SELECT COUNT(*) n FROM downtime_actions WHERE character_id = ? AND status = 'submitted'").get(ch.id).n;
    if (a.role !== 'st' && n >= limit) return res.status(400).json({ error: limit ? `You can submit ${limit} action${limit === 1 ? '' : 's'} per turn.` : 'Downtime actions are closed for now.' });
    const id = insert('downtime_actions', { setting_id: a.s.id, character_id: ch.id, ...r.value });
    res.status(201).json(P.actionOut(db.prepare('SELECT * FROM downtime_actions WHERE id = ?').get(id)));
  } catch (err) { fail(res, err); }
});
function ownAction(a, req, res) {
  const x = inSetting('downtime_actions', a.s.id, req.params.aid);
  if (!x) { res.status(404).json({ error: 'Action not found' }); return null; }
  const ch = P.characterFor(a, req, x.character_id);
  if (!ch) { res.status(403).json({ error: 'That is not your character.' }); return null; }
  if (x.status !== 'submitted') { res.status(409).json({ error: 'That action has already been resolved.' }); return null; }
  return { x, ch };
}
router.put('/:id/setting/player/actions/:aid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownAction(a, req, res); if (!o) return;
    const r = Downtime.sanitizeAction(req.body, o.x);
    if (!r.ok) return res.status(400).json({ error: r.error });
    if (a.role !== 'st') delete r.value.difficulty;
    const bad = checkAction(a, o.ch, r.value, o.x);
    if (bad) return res.status(400).json({ error: bad });
    update('downtime_actions', o.x.id, r.value);
    res.json(P.actionOut(db.prepare('SELECT * FROM downtime_actions WHERE id = ?').get(o.x.id)));
  } catch (err) { fail(res, err); }
});
// Withdraw an action that has not been resolved
router.delete('/:id/setting/player/actions/:aid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownAction(a, req, res); if (!o) return;
    db.prepare('DELETE FROM downtime_actions WHERE id = ?').run(o.x.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Projects ─────────────────────────────────────────────────────────────────
function checkTraits(ch, v) {
  const avail = new Set(Downtime.traits(ch).map(t => t.key));
  for (const k of parse(v.traits, [])) if (!avail.has(k)) return `${ch.name} has no ${k.split('.').pop()} to roll.`;
  return null;
}
router.post('/:id/setting/player/projects', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const ch = P.characterFor(a, req, req.body?.character_id);
    if (!ch) return res.status(403).json({ error: 'That is not your character.' });
    const r = Downtime.sanitizeProject(req.body, null, a.role === 'st');
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkTraits(ch, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('pc_projects', { setting_id: a.s.id, character_id: ch.id, ...r.value });
    res.status(201).json(P.projectOut(db.prepare('SELECT * FROM pc_projects WHERE id = ?').get(id)));
  } catch (err) { fail(res, err); }
});
function ownProject(a, req, res) {
  const p = inSetting('pc_projects', a.s.id, req.params.pid);
  if (!p) { res.status(404).json({ error: 'Project not found' }); return null; }
  const ch = P.characterFor(a, req, p.character_id);
  if (!ch) { res.status(403).json({ error: 'That is not your character.' }); return null; }
  return { p, ch };
}
router.put('/:id/setting/player/projects/:pid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownProject(a, req, res); if (!o) return;
    if (a.role !== 'st' && o.p.status !== 'active') return res.status(409).json({ error: 'That project is finished.' });
    const r = Downtime.sanitizeProject(req.body, o.p, a.role === 'st');
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkTraits(o.ch, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('pc_projects', o.p.id, r.value);
    res.json(P.projectOut(db.prepare('SELECT * FROM pc_projects WHERE id = ?').get(o.p.id)));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/setting/player/projects/:pid', (req, res) => {
  try {
    const a = P.access(req, res); if (!a || !writable(a, res)) return;
    const o = ownProject(a, req, res); if (!o) return;
    if (a.role !== 'st' && o.p.progress > 0) return res.status(409).json({ error: 'Work has started on that project. Ask your Storyteller to remove it.' });
    if (db.prepare("SELECT 1 FROM downtime_actions WHERE project_id = ? AND status = 'submitted'").get(o.p.id)) return res.status(409).json({ error: 'Withdraw the action that works on it first.' });
    db.prepare('DELETE FROM pc_projects WHERE id = ?').run(o.p.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

module.exports = router;
