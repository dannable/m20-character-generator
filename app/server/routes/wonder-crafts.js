// /api/characters/:id/wonder-crafts — Wonders in the making (server/wonder-crafts.js)
'use strict';
const router = require('express').Router();
const db = require('../db');
const Crafts = require('../wonder-crafts');

// Answers with the whole list, so the cards always show what is stored
const handle = (needsCraft, fn) => (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Character not found' });
    const role = Crafts.roleOf(req, row);
    if (!role) return res.status(403).json({ error: 'Access denied' });
    const craft = needsCraft ? Crafts.one(row.id, req.params.cid) : null;
    if (needsCraft && (!craft || ['complete', 'abandoned'].includes(craft.status))) return res.status(404).json({ error: 'That Wonder isn’t in the making any more.' });
    const { status, ...out } = fn ? fn(row, role, craft, req.body || {}, req.session.userId) : { status: 200 };
    if (out.error) return res.status(status).json(out);
    res.status(status).json({ ...out, ...Crafts.view(db.prepare('SELECT * FROM characters WHERE id = ?').get(row.id), role) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
};
const B = '/:id/wonder-crafts';
router.get(B, handle(false));
router.post(B, handle(false, (row, role, _c, body) => Crafts.propose(row, role, body)));
router.put(`${B}/:cid`, handle(true, Crafts.redesign));
router.post(`${B}/:cid/settings`, handle(true, Crafts.settings));
router.post(`${B}/:cid/return`, handle(true, Crafts.sendBack));
router.post(`${B}/:cid/work`, handle(true, (row, role, c, body, uid) => Crafts.work(row, role, c, body, uid)));
router.post(`${B}/:cid/restart`, handle(true, Crafts.restart));
router.delete(`${B}/:cid`, handle(true, Crafts.abandon));
module.exports = router;
