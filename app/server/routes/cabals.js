// Cabals (CABALS-PLAN-2026-12-11). Mounted at /api.
//   /worlds/:wid/cabals       a world's cabals: members of the world read them;
//                             approvers and owners make and change them
//   /chronicles/:id/cabals    the cabals in a chronicle: its players read them;
//                             its Storytellers and the world's approvers choose them
const express = require('express');
const db = require('../db');
const ST = require('../storytellers');
const W = require('../worlds');
const Cab = require('../cabals');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };
const me = req => req.session.userId;

function world(req, res) {
  const wid = parseInt(req.params.wid, 10);
  const w = db.prepare('SELECT * FROM worlds WHERE id = ?').get(wid);
  if (!w) { res.status(404).json({ error: 'World not found' }); return null; }
  const role = W.roleOf(w.id, me(req));
  if (!role && req.session.role !== 'admin') { res.status(403).json({ error: 'Forbidden' }); return null; }
  return { w, manage: Cab.mayManage(w.id, me(req), req.session.role) };
}
const worldReply = (ctx, extra = {}) => ({ cabals: Cab.list(ctx.w.id, { notes: ctx.manage }), can_manage: ctx.manage,
  pcs: ctx.manage ? Cab.worldPcs(ctx.w.id) : [], ...extra });

router.get('/worlds/:wid/cabals', (req, res) => {
  try { const ctx = world(req, res); if (!ctx) return; res.json(worldReply(ctx)); } catch (err) { fail(res, err); }
});
router.post('/worlds/:wid/cabals', (req, res) => {
  try {
    const ctx = world(req, res); if (!ctx) return;
    if (!ctx.manage) return res.status(403).json({ error: 'Only the world’s Storytellers (approvers and owners) make cabals.' });
    const r = Cab.save(ctx.w.id, me(req), req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    W.log(ctx.w.id, me(req), 'cabal-new', { name: Cab.row(ctx.w.id, r.id).name });
    res.status(201).json(worldReply(ctx, { id: r.id }));
  } catch (err) { fail(res, err); }
});
router.put('/worlds/:wid/cabals/:cid', (req, res) => {
  try {
    const ctx = world(req, res); if (!ctx) return;
    if (!ctx.manage) return res.status(403).json({ error: 'Only the world’s Storytellers (approvers and owners) change cabals.' });
    const row = Cab.row(ctx.w.id, parseInt(req.params.cid, 10)); if (!row) return res.status(404).json({ error: 'No such cabal.' });
    const r = Cab.save(ctx.w.id, me(req), req.body || {}, row); if (r.error) return res.status(400).json({ error: r.error });
    res.json(worldReply(ctx));
  } catch (err) { fail(res, err); }
});
router.delete('/worlds/:wid/cabals/:cid', (req, res) => {
  try {
    const ctx = world(req, res); if (!ctx) return;
    if (!ctx.manage) return res.status(403).json({ error: 'Only the world’s Storytellers (approvers and owners) remove cabals.' });
    const row = Cab.row(ctx.w.id, parseInt(req.params.cid, 10)); if (!row) return res.status(404).json({ error: 'No such cabal.' });
    Cab.remove(row.id);
    W.log(ctx.w.id, me(req), 'cabal-removed', { name: row.name });
    res.json(worldReply(ctx));
  } catch (err) { fail(res, err); }
});

// ── A chronicle's cabals ──
function chronicle(req, res, write) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  const st = ST.isST(c, me(req)) || req.session.role === 'admin';
  const manage = st || (c.world_id && Cab.mayManage(c.world_id, me(req), req.session.role));
  const plays = !!db.prepare('SELECT 1 FROM characters WHERE chronicle_id = ? AND user_id = ?').get(c.id, me(req));
  if (write ? !manage : !(manage || plays)) { res.status(403).json({ error: write ? 'Only the chronicle’s Storytellers choose its cabals.' : 'Forbidden' }); return null; }
  return { c, manage, worldManage: !!c.world_id && Cab.mayManage(c.world_id, me(req), req.session.role) };
}
function chronicleReply(ctx) {
  const { c } = ctx;
  const inIt = Cab.ofChronicle(c.id).map(x => Cab.out(x, { notes: ctx.manage })).map(x => ({ ...x,
    members: x.members.map(m => ({ ...m, here: m.chronicle_id === c.id })) }));
  const taken = new Set(inIt.map(x => x.id));
  return { world_id: c.world_id || null, cabals: inIt, can_manage: !!ctx.manage, can_make: !!ctx.worldManage,
    available: ctx.manage && c.world_id ? Cab.list(c.world_id).filter(x => !taken.has(x.id)).map(x => ({ id: x.id, name: x.name, members: x.members.map(m => m.name) })) : [],
    pcs: ctx.worldManage ? Cab.worldPcs(c.world_id) : [] };
}
router.get('/chronicles/:id/cabals', (req, res) => {
  try { const ctx = chronicle(req, res, false); if (!ctx) return; res.json(chronicleReply(ctx)); } catch (err) { fail(res, err); }
});
// PUT { cabal_ids }: exactly these cabals are in the chronicle
router.put('/chronicles/:id/cabals', (req, res) => {
  try {
    const ctx = chronicle(req, res, true); if (!ctx) return;
    const r = Cab.setForChronicle(ctx.c, req.body?.cabal_ids); if (r.error) return res.status(400).json({ error: r.error });
    res.json(chronicleReply(ctx));
  } catch (err) { fail(res, err); }
});

module.exports = router;
