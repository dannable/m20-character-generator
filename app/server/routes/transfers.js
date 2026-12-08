const Worlds = require('../worlds');
// Offers between users, addressed by share ID (never by username):
//   character   — give a character to another player
//   chronicle   — hand my Storyteller place in a chronicle to someone else
//   storyteller — invite someone to run a chronicle with me (troupe play)
// Nothing moves until the recipient accepts; the sender can cancel until then.
const express = require('express');
const db      = require('../db');
const ST      = require('../storytellers');
const router  = express.Router();

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };
const KINDS = ['character', 'chronicle', 'storyteller'];
const userByShare = code => {
  const id = ST.normShareId(code);
  return id.length === 8 ? db.prepare('SELECT id, username, share_id, role, is_active FROM users WHERE share_id = ?').get(id) : null;
};
const who = u => u ? { username: u.username, share_id: ST.fmtShareId(u.share_id) } : null;
const userById = id => db.prepare('SELECT id, username, share_id FROM users WHERE id = ?').get(id);

function itemOf(o) {
  if (o.kind === 'character') {
    const ch = db.prepare('SELECT id, name, user_id, chronicle_id FROM characters WHERE id = ?').get(o.item_id);
    return ch && { id: ch.id, name: ch.name || 'Unnamed character', row: ch };
  }
  const c = db.prepare('SELECT id, name, user_id, setting_id FROM chronicles WHERE id = ?').get(o.item_id);
  return c && { id: c.id, name: c.name, row: c };
}
const offerOut = o => ({ id: o.id, kind: o.kind, item_id: o.item_id, item_name: itemOf(o)?.name || '',
  from: who(userById(o.from_user)), to: who(userById(o.to_user)), created_at: o.created_at });

router.use((req, res, next) => req.session.role === 'guest'
  ? res.status(403).json({ error: 'Guest accounts cannot send or receive transfers.' }) : next());

// Who a share ID belongs to, so the sender can check before sending
router.get('/lookup/:code', (req, res) => {
  const u = userByShare(req.params.code);
  if (!u || !u.is_active || u.role === 'guest') return res.status(404).json({ error: 'No one has that share ID.' });
  res.json(who(u));
});

// My offers: to me, and from me. ?kind=&item_id= narrows the outgoing ones.
router.get('/', (req, res) => {
  try {
    const uid = req.session.userId;
    const incoming = db.prepare('SELECT * FROM transfer_offers WHERE to_user = ? ORDER BY id').all(uid);
    let outgoing = db.prepare('SELECT * FROM transfer_offers WHERE from_user = ? ORDER BY id').all(uid);
    if (req.query.kind) outgoing = outgoing.filter(o => o.kind === req.query.kind && (!req.query.item_id || o.item_id === +req.query.item_id));
    res.json({ incoming: incoming.map(offerOut), outgoing: outgoing.map(offerOut) });
  } catch (err) { fail(res, err); }
});

router.post('/', (req, res) => {
  try {
    const uid = req.session.userId;
    const { kind } = req.body || {};
    const itemId = parseInt(req.body?.item_id, 10);
    if (!KINDS.includes(kind) || !itemId) return res.status(400).json({ error: 'Say what to offer.' });
    const to = userByShare(req.body.to);
    if (!to || !to.is_active || to.role === 'guest') return res.status(404).json({ error: 'No one has that share ID.' });
    if (to.id === uid) return res.status(400).json({ error: 'That is your own share ID.' });
    const item = itemOf({ kind, item_id: itemId });
    if (!item) return res.status(404).json({ error: 'Not found' });
    if (kind === 'character') {
      if (item.row.user_id !== uid) return res.status(403).json({ error: 'Only the character’s player can hand it on.' });
    } else {
      if (!ST.isST(item.row, uid)) return res.status(403).json({ error: 'Only a Storyteller of this chronicle can do that.' });
      if (ST.isST(item.row, to.id)) return res.status(409).json({ error: `${to.username} already runs this chronicle.` });
    }
    // One open offer per character, and per chronicle hand-over from each Storyteller
    const open = kind === 'character'
      ? db.prepare(`SELECT * FROM transfer_offers WHERE kind = 'character' AND item_id = ?`).get(itemId)
      : kind === 'chronicle'
        ? db.prepare(`SELECT * FROM transfer_offers WHERE kind = 'chronicle' AND item_id = ? AND from_user = ?`).get(itemId, uid)
        : db.prepare(`SELECT * FROM transfer_offers WHERE kind = 'storyteller' AND item_id = ? AND to_user = ?`).get(itemId, to.id);
    if (open) return res.status(409).json({ error: `There is already an open offer to ${userById(open.to_user)?.username || 'someone'}. Cancel it first.` });
    const id = Number(db.prepare('INSERT INTO transfer_offers (kind, item_id, from_user, to_user) VALUES (?, ?, ?, ?)')
      .run(kind, itemId, uid, to.id).lastInsertRowid);
    res.status(201).json(offerOut(db.prepare('SELECT * FROM transfer_offers WHERE id = ?').get(id)));
  } catch (err) { fail(res, err); }
});

const getOffer = id => db.prepare('SELECT * FROM transfer_offers WHERE id = ?').get(parseInt(id, 10));

router.post('/:id/accept', (req, res) => {
  try {
    const o = getOffer(req.params.id);
    if (!o || o.to_user !== req.session.userId) return res.status(404).json({ error: 'That offer is gone.' });
    const item = itemOf(o);
    if (!item) { db.prepare('DELETE FROM transfer_offers WHERE id = ?').run(o.id); return res.status(409).json({ error: 'That is gone, so the offer was withdrawn.' }); }
    let out = { kind: o.kind, item_id: o.item_id, name: item.name };
    db.transaction(() => {
      if (o.kind === 'character') {
        if (item.row.user_id !== o.from_user) throw Object.assign(new Error(), { gone: true });
        db.prepare('UPDATE characters SET user_id = ? WHERE id = ?').run(o.to_user, o.item_id);
        // Another open offer for it would now be from the wrong person
        db.prepare(`DELETE FROM transfer_offers WHERE kind = 'character' AND item_id = ?`).run(o.item_id);
      } else {
        const c = item.row;
        if (!ST.isST(c, o.from_user)) throw Object.assign(new Error(), { gone: true });
        if (o.kind === 'storyteller') {
          if (!ST.isST(c, o.to_user)) db.prepare('INSERT OR IGNORE INTO chronicle_storytellers (chronicle_id, user_id) VALUES (?, ?)').run(c.id, o.to_user);
        } else if (c.user_id === o.from_user) {
          // The owner hands over: the recipient becomes the owner
          db.prepare('DELETE FROM chronicle_storytellers WHERE chronicle_id = ? AND user_id = ?').run(c.id, o.to_user);
          db.prepare('UPDATE chronicles SET user_id = ? WHERE id = ?').run(o.to_user, c.id);
          // Its setting goes too, unless another chronicle the sender runs uses it
          if (c.setting_id) {
            const s = db.prepare('SELECT id, user_id FROM settings WHERE id = ?').get(c.setting_id);
            const other = db.prepare(`SELECT 1 FROM chronicles c WHERE c.setting_id = ? AND c.id != ? AND ${ST.RUNS_SQL}`)
              .get(c.setting_id, c.id, o.from_user, o.from_user);
            if (s && s.user_id === o.from_user && !other) { db.prepare('UPDATE settings SET user_id = ? WHERE id = ?').run(o.to_user, s.id); out.setting_moved = true; }
          }
        } else {
          // An extra Storyteller hands over their place
          db.prepare('DELETE FROM chronicle_storytellers WHERE chronicle_id = ? AND user_id = ?').run(c.id, o.from_user);
          if (!ST.isST(c, o.to_user)) db.prepare('INSERT OR IGNORE INTO chronicle_storytellers (chronicle_id, user_id) VALUES (?, ?)').run(c.id, o.to_user);
        }
        // Whoever runs a chronicle in a world is an approver there
        Worlds.onStorytellerAdded(c.id, o.to_user);
        // Invites or hand-overs to someone who now runs it are moot
        db.prepare(`DELETE FROM transfer_offers WHERE kind IN ('chronicle','storyteller') AND item_id = ? AND to_user = ?`).run(c.id, o.to_user);
        if (o.kind === 'chronicle') db.prepare(`DELETE FROM transfer_offers WHERE kind IN ('chronicle','storyteller') AND item_id = ? AND from_user = ?`).run(c.id, o.from_user);
      }
      db.prepare('DELETE FROM transfer_offers WHERE id = ?').run(o.id);
    })();
    res.json({ ok: true, ...out });
  } catch (err) { if (err.gone) { db.prepare('DELETE FROM transfer_offers WHERE id = ?').run(parseInt(req.params.id, 10)); return res.status(409).json({ error: 'The sender can no longer hand that on, so the offer was withdrawn.' }); } fail(res, err); }
});

router.post('/:id/decline', (req, res) => {
  try {
    const o = getOffer(req.params.id);
    if (!o || o.to_user !== req.session.userId) return res.status(404).json({ error: 'That offer is gone.' });
    db.prepare('DELETE FROM transfer_offers WHERE id = ?').run(o.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// The sender cancels (for a chronicle, any of its Storytellers may)
router.delete('/:id', (req, res) => {
  try {
    const o = getOffer(req.params.id);
    const uid = req.session.userId;
    const item = o && o.kind !== 'character' ? itemOf(o) : null;
    if (!o || (o.from_user !== uid && !(item && ST.isST(item.row, uid)))) return res.status(404).json({ error: 'That offer is gone.' });
    db.prepare('DELETE FROM transfer_offers WHERE id = ?').run(o.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

module.exports = router;
