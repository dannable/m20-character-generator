const express = require('express');
const db      = require('../db');
const bcrypt  = require('bcryptjs');
const { FOCUS_MODES } = require('../prism');
const router  = express.Router();

// ── GET /api/settings — current user info + stats ─────────────────────────────
router.get('/', (req, res) => {
  try {
    const user = db.prepare(
      `SELECT id, username, email, role, timezone, default_focus_mode, wizard_enabled, nephandi_ack, has_password, discord_id, discord_username, discord_avatar, discord_linked_at, share_id FROM users WHERE id = ?`
    ).get(req.session.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const character_count = db.prepare(
      `SELECT COUNT(*) AS c FROM characters WHERE user_id = ?`
    ).get(req.session.userId).c;
    const chronicle_count = db.prepare(
      `SELECT COUNT(*) AS c FROM chronicles WHERE user_id = ?`
    ).get(req.session.userId).c;

    const { discord_id, ...rest } = user;
    rest.share_id = require('../storytellers').fmtShareId(rest.share_id);
    res.json({ ...rest, discord_linked: !!discord_id, discord_id: discord_id || null,
      discord_available: !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
      character_count, chronicle_count });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── PUT /api/settings — update timezone and/or default focus mode ────────────
router.put('/', (req, res) => {
  try {
    const { timezone, default_focus_mode, wizard_enabled, nephandi_ack } = req.body;
    if (!timezone && default_focus_mode === undefined && wizard_enabled === undefined && nephandi_ack === undefined) return res.status(400).json({ error: 'Nothing to update' });
    if (timezone) db.prepare(`UPDATE users SET timezone = ? WHERE id = ?`).run(timezone, req.session.userId);
    if (default_focus_mode !== undefined) {
      if (!FOCUS_MODES.has(default_focus_mode)) return res.status(400).json({ error: 'default_focus_mode must be core or prism' });
      db.prepare(`UPDATE users SET default_focus_mode = ? WHERE id = ?`).run(default_focus_mode, req.session.userId);
    }
    // Nephandic content carries the book's own warnings and is shown only once the
    // user has acknowledged them. One-way: acknowledging cannot be undone here.
    if (nephandi_ack !== undefined && nephandi_ack) {
      db.prepare(`UPDATE users SET nephandi_ack = 1 WHERE id = ?`).run(req.session.userId);
    }
    if (wizard_enabled !== undefined) {
      db.prepare(`UPDATE users SET wizard_enabled = ? WHERE id = ?`).run(wizard_enabled ? 1 : 0, req.session.userId);
    }
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── DELETE /api/settings/discord — unlink Discord (only if another way to sign in exists) ──
router.delete('/discord', (req, res) => {
  try {
    const user = db.prepare(`SELECT has_password, discord_id FROM users WHERE id = ?`).get(req.session.userId);
    if (!user || !user.discord_id) return res.status(400).json({ error: 'Discord is not linked' });
    if (user.has_password === 0) return res.status(400).json({ error: 'Set a password first, otherwise you would be locked out of this account.' });
    db.prepare(`UPDATE users SET discord_id = NULL, discord_username = NULL, discord_avatar = NULL, discord_linked_at = NULL WHERE id = ?`).run(req.session.userId);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── PUT /api/settings/password — change password ──────────────────────────────
router.put('/password', (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.session.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    // Accounts created through Discord have no password yet, so there is nothing to confirm.
    const needsCurrent = user.has_password !== 0;
    if (!new_password || (needsCurrent && !current_password)) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    if (new_password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    if (needsCurrent && !bcrypt.compareSync(current_password, user.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const hash = bcrypt.hashSync(new_password, 12);
    db.prepare(`UPDATE users SET password_hash = ?, has_password = 1 WHERE id = ?`).run(hash, req.session.userId);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── DELETE /api/settings — delete account and all owned data ─────────────────
router.delete('/', (req, res) => {
  try {
    const userId = req.session.userId;
    db.transaction(() => {
      // Tokens & likes for user's characters
      db.prepare(`DELETE FROM share_tokens WHERE character_id IN (SELECT id FROM characters WHERE user_id = ?)`).run(userId);
      db.prepare(`DELETE FROM character_likes WHERE character_id IN (SELECT id FROM characters WHERE user_id = ?)`).run(userId);
      // Password reset tokens
      db.prepare(`DELETE FROM password_reset_tokens WHERE user_id = ?`).run(userId);
      // Chronicles (cascades: chronicle_notes → chronicle_note_shares)
      db.prepare(`DELETE FROM chronicles WHERE user_id = ?`).run(userId);
      // Characters (cascades: chronicle_note_shares received by these chars)
      db.prepare(`DELETE FROM characters WHERE user_id = ?`).run(userId);
      // User
      db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    })();
    req.session.destroy(() => {});
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
