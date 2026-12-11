// The chronicle map (CABALS-PLAN-2026-12-11, phase 2). Mounted at
// /api/chronicles. Only the chronicle's Storytellers (and admins) use it.
const express = require('express');
const db = require('../db');
const ST = require('../storytellers');
const S = require('../stories');
const M = require('../chronicle-map');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

// The chronicle, and the setting asked for (or its own, or the first its stories use)
function access(req, res, sidIn) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (!(ST.isST(c, req.session.userId) || req.session.role === 'admin')) { res.status(403).json({ error: 'Only the chronicle’s Storytellers use its map.' }); return null; }
  const may = S.settingsFor(c, req.session.userId);
  const usedIds = new Set(db.prepare(`SELECT DISTINCT COALESCE(sc.setting_id, ch.setting_id, s.setting_id) sid FROM scenes sc JOIN chapters ch ON ch.id = sc.chapter_id
      JOIN stories s ON s.id = ch.story_id WHERE s.chronicle_id = ?`).all(c.id).map(r => r.sid).filter(Boolean));
  const settings = may.filter(s => s.primary || usedIds.has(s.id)).map(s => ({ id: s.id, name: s.name, primary: s.primary }));
  const want = parseInt(sidIn, 10);
  const sid = want ? want : (c.setting_id || settings[0]?.id);
  if (!sid) { if (sidIn === undefined) return { c, sid: null, settings }; res.status(400).json({ error: 'This chronicle has no setting yet.' }); return null; }
  if (!may.some(s => s.id === sid)) { res.status(404).json({ error: 'Not a setting this chronicle can use.' }); return null; }
  if (!settings.some(s => s.id === sid)) settings.push({ id: sid, name: may.find(s => s.id === sid).name, primary: false });
  return { c, sid, settings };
}
const out = a => ({ ...M.view(a.c, a.sid), settings: a.settings });

router.get('/:id/map', (req, res) => {
  try { const a = access(req, res, req.query.setting || ''); if (!a) return; res.json(out(a)); }
  catch (err) { fail(res, err); }
});
router.put('/:id/map/:sid/nodes', (req, res) => {
  try {
    const a = access(req, res, req.params.sid); if (!a) return;
    const r = M.pick(a.c, a.sid, req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    res.json(out(a));
  } catch (err) { fail(res, err); }
});
router.put('/:id/map/:sid/layout', (req, res) => {
  try {
    const a = access(req, res, req.params.sid); if (!a) return;
    const r = M.place(a.c, a.sid, req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// What [[ in story text offers: the chronicle's map elements, and its world (for the encyclopedia)
router.get('/:id/link-targets', (req, res) => {
  try {
    const a = access(req, res); if (!a) return;
    const world = a.c.world_id ? db.prepare('SELECT id, name FROM settings WHERE world_id = ?').all(a.c.world_id).map(s => ({ id: s.id, name: s.name })) : [];
    const settings = [...a.settings, ...world.filter(w => !a.settings.some(s => s.id === w.id))];
    res.json({ world_id: a.c.world_id || null, setting_id: a.c.setting_id || null, targets: M.targets(a.c, settings) });
  } catch (err) { fail(res, err); }
});

module.exports = router;
