// A personal Web (BACKGROUNDS-WEB-PLAN phase 3): a setting a player owns for
// one of their characters, to put the people and places of their Backgrounds
// on when no chronicle's setting holds them. Mounted at /api/characters.
//   GET  /:id/personal-web   whether there is one (and its counts)
//   POST /:id/personal-web   make it (once)
// The player opens it in the full setting workspace (/api/living-settings),
// and adds to it through the player routes, mounted at /api/characters too.
const express = require('express');
const db      = require('../db');
const P       = require('../setting-players');
const router  = express.Router();

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

function own(req, res) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  if (!ch) { res.status(404).json({ error: 'Character not found' }); return null; }
  if (ch.user_id !== req.session.userId && req.session.role !== 'admin') { res.status(403).json({ error: 'Forbidden' }); return null; }
  if (ch.is_npc) { res.status(400).json({ error: 'Only player characters keep a Web of their own.' }); return null; }
  if (req.session.role === 'guest') { res.status(403).json({ error: 'Guest accounts cannot use settings.' }); return null; }
  return ch;
}
const out = s => {
  const n = sql => db.prepare(sql).get(s.id, s.character_id).n;
  return { id: s.id, name: s.name, character_id: s.character_id,
    counts: { ties: n('SELECT COUNT(*) n FROM character_ties WHERE setting_id = ? AND character_id = ?'), links: n('SELECT COUNT(*) n FROM character_links WHERE setting_id = ? AND character_id = ?') } };
};

router.get('/:id/personal-web', (req, res) => {
  try {
    const ch = own(req, res); if (!ch) return;
    const s = P.personalSetting(ch.id);
    res.json({ setting: s ? out(s) : null });
  } catch (err) { fail(res, err); }
});

router.post('/:id/personal-web', (req, res) => {
  try {
    const ch = own(req, res); if (!ch) return;
    let s = P.personalSetting(ch.id);
    if (!s) {
      const name = `${ch.name || 'My character'}’s Web`.slice(0, 120);
      const id = Number(db.prepare('INSERT INTO settings (user_id, name, year, description, character_id) VALUES (?, ?, ?, ?, ?)')
        .run(ch.user_id, name, '', `The people and places in ${ch.name || 'this character'}’s life.`, ch.id).lastInsertRowid);
      s = db.prepare('SELECT * FROM settings WHERE id = ?').get(id);
    }
    res.status(201).json({ setting: out(s) });
  } catch (err) { fail(res, err); }
});

module.exports = router;
