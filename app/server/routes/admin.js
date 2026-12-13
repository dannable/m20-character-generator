const express    = require('express');
const bcrypt     = require('bcryptjs');
const db         = require('../db');
const router     = express.Router();

const BCRYPT_ROUNDS  = 12;
const ALLOWED_ROLES  = new Set(['admin', 'awakened', 'user']);
const EMAIL_RE       = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Admin-only guard
router.use((req, res, next) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
});

// ── Auto-purge ghost accounts ─────────────────────────────────────────────────
// Removes accounts with ≤1 login, 0 characters, created more than 30 days ago.
// Admins are never purged. Called each time the user list is loaded.
function purgeGhostAccounts() {
  const stale = db.prepare(`
    SELECT u.id FROM users u
    LEFT JOIN characters c ON c.user_id = u.id
    WHERE u.role != 'admin'
      AND u.login_count <= 1
      AND u.created_at <= datetime('now', '-30 days')
    GROUP BY u.id
    HAVING COUNT(c.id) = 0
  `).all();
  if (stale.length === 0) return 0;
  const ids = stale.map(r => r.id);
  const placeholders = ids.map(() => '?').join(',');
  db.prepare(`DELETE FROM characters WHERE user_id IN (${placeholders})`).run(...ids);
  // role != 'admin' guard is repeated here as a safety net in case of unexpected data
  db.prepare(`DELETE FROM users WHERE id IN (${placeholders}) AND role != 'admin'`).run(...ids);
  return ids.length;
}

// GET /api/admin/users
router.get('/users', (req, res) => {
  const purged = purgeGhostAccounts();
  // Counts are computed with correlated subqueries instead of a multi-join +
  // GROUP BY because joining users -> characters -> chronicles produces a
  // Cartesian product that inflates both COUNTs.
  const users = db.prepare(`
    SELECT u.id, u.username, u.email, u.role, u.is_active, u.created_at,
           u.last_login, u.login_count,
           CASE WHEN u.discord_id IS NOT NULL THEN 1 ELSE 0 END AS discord, u.discord_username,
           (SELECT COUNT(*) FROM characters c WHERE c.user_id = u.id) AS character_count,
           (SELECT COUNT(*) FROM characters c WHERE c.user_id = u.id AND COALESCE(c.is_draft, 0) = 0) AS active_character_count,
           (SELECT COUNT(*) FROM chronicles ch WHERE ch.user_id = u.id) AS chronicle_count,
           (SELECT COUNT(*) FROM chronicles ch WHERE ch.user_id = u.id AND COALESCE(ch.is_active, 1) = 1) AS active_chronicle_count,
           (SELECT MAX(day) FROM daily_visits v WHERE v.user_id = u.id) AS last_seen
    FROM users u
    WHERE u.role != 'guest'
    ORDER BY u.created_at DESC
  `).all();
  const guest_count = db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'guest'`).get().c;
  res.json({ users, purged, guest_count });
});

// DELETE /api/admin/guests — purge all active guest accounts
router.delete('/guests', (req, res) => {
  try {
    const guests = db.prepare(`SELECT id FROM users WHERE role = 'guest'`).all();
    if (guests.length === 0) return res.json({ purged: 0 });
    const ids = guests.map(g => g.id);
    const ph  = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM characters WHERE user_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM users WHERE id IN (${ph}) AND role = 'guest'`).run(...ids);
    res.json({ purged: ids.length });
  } catch (err) {
    console.error('Guest purge error:', err);
    res.status(500).json({ error: 'Failed to purge guest accounts' });
  }
});

// GET /api/admin/users/:id/characters — all characters belonging to a user
router.get('/users/:id/characters', (req, res) => {
  const SUMMARY_COLS = `id, user_id, name, player, chronicle, concept, affiliation,
    tradition, essence, arete, willpower, quintessence, created_at, updated_at`;
  try {
    const userId = parseInt(req.params.id);
    const user = db.prepare(`SELECT id, username FROM users WHERE id = ?`).get(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const characters = db.prepare(`SELECT ${SUMMARY_COLS} FROM characters WHERE user_id = ? ORDER BY updated_at DESC`).all(userId);
    res.json({ user, characters });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// GET /api/admin/users/:id/chronicles — all chronicles owned (Storyteller) by a user
router.get('/users/:id/chronicles', (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const user = db.prepare(`SELECT id, username FROM users WHERE id = ?`).get(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const chronicles = db.prepare(`
      SELECT c.id, c.name, c.setting, c.themes, c.join_code, c.is_active,
             c.created_at, c.updated_at,
             (SELECT COUNT(*) FROM characters ch WHERE ch.chronicle_id = c.id) AS member_count
      FROM chronicles c
      WHERE c.user_id = ?
      ORDER BY c.is_active DESC, c.updated_at DESC
    `).all(userId);
    res.json({ user, chronicles });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// PUT /api/admin/users/:id
router.put('/users/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const { is_active, role, username, email } = req.body;

  if (id === req.session.userId && is_active === 0) {
    return res.status(400).json({ error: 'Cannot disable your own account' });
  }
  if (id === req.session.userId && role && role !== 'admin') {
    return res.status(400).json({ error: 'Cannot remove your own admin role' });
  }

  const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  if (is_active !== undefined) db.prepare(`UPDATE users SET is_active = ? WHERE id = ?`).run(is_active, id);
  if (role) {
    if (!ALLOWED_ROLES.has(role)) return res.status(400).json({ error: 'Invalid role' });
    db.prepare(`UPDATE users SET role = ? WHERE id = ?`).run(role, id);
  }

  if (username !== undefined) {
    const trimmed = (username || '').trim();
    if (!trimmed) return res.status(400).json({ error: 'Username cannot be empty' });
    const conflict = db.prepare(`SELECT id FROM users WHERE username = ? AND id != ?`).get(trimmed, id);
    if (conflict) return res.status(409).json({ error: 'Username already taken' });
    db.prepare(`UPDATE users SET username = ? WHERE id = ?`).run(trimmed, id);
  }

  if (email !== undefined) {
    const trimmed = (email || '').trim().toLowerCase();
    if (!trimmed || !EMAIL_RE.test(trimmed)) return res.status(400).json({ error: 'Invalid email address' });
    const conflict = db.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).get(trimmed, id);
    if (conflict) return res.status(409).json({ error: 'Email already in use' });
    db.prepare(`UPDATE users SET email = ? WHERE id = ?`).run(trimmed, id);
  }

  res.json({ ok: true });
});

// PUT /api/admin/users/:id/password
router.put('/users/:id/password', (req, res) => {
  const id = parseInt(req.params.id);
  const { password } = req.body;
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  db.prepare(`UPDATE users SET password_hash = ?, has_password = 1 WHERE id = ?`).run(hash, id);
  res.json({ ok: true });
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', (req, res) => {
  const id = parseInt(req.params.id);
  if (id === req.session.userId) return res.status(400).json({ error: 'Cannot delete your own account' });

  const user = db.prepare(`SELECT id FROM users WHERE id = ?`).get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  db.prepare(`DELETE FROM characters WHERE user_id = ?`).run(id);
  db.prepare(`DELETE FROM users WHERE id = ?`).run(id);
  res.json({ deleted: true });
});

// GET /api/admin/stats — dashboard statistics
router.get('/stats', (req, res) => {
  try {
    const totals = {
      users:      db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role NOT IN ('guest')`).get().c,
      characters: db.prepare(`SELECT COUNT(*) AS c FROM characters ch JOIN users u ON u.id = ch.user_id WHERE u.role NOT IN ('guest')`).get().c,
      chronicles: db.prepare(`SELECT COUNT(*) AS c FROM chronicles`).get().c,
    };
    // Worlds and settings (city settings; a character's personal Web is
    // counted apart)
    const worlds = db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN archived = 0 THEN 1 ELSE 0 END) AS active,
        (SELECT COUNT(DISTINCT user_id) FROM world_members) AS members,
        (SELECT COUNT(*) FROM chronicles WHERE world_id IS NOT NULL) AS chronicles FROM worlds`).get();
    const settings = db.prepare(`SELECT
        SUM(CASE WHEN character_id IS NULL THEN 1 ELSE 0 END) AS total,
        SUM(CASE WHEN character_id IS NULL AND id IN (SELECT setting_id FROM chronicles WHERE setting_id IS NOT NULL) THEN 1 ELSE 0 END) AS in_play,
        SUM(CASE WHEN character_id IS NULL AND COALESCE(archived, 0) = 1 THEN 1 ELSE 0 END) AS archived,
        SUM(CASE WHEN character_id IS NOT NULL THEN 1 ELSE 0 END) AS personal,
        SUM(CASE WHEN character_id IS NULL AND created_at >= date('now', '-29 days') THEN 1 ELSE 0 END) AS new_30d FROM settings`).get();
    totals.worlds = worlds.total || 0;
    totals.settings = settings.total || 0;
    const worldStats = { active: worlds.active || 0, members: worlds.members || 0, chronicles: worlds.chronicles || 0 };
    const settingStats = { in_play: settings.in_play || 0, archived: settings.archived || 0, personal: settings.personal || 0, new_30d: settings.new_30d || 0 };

    const recent_users = db.prepare(`
      SELECT u.id, u.username, u.last_login, u.login_count, u.role,
             COUNT(c.id) AS character_count
      FROM users u
      LEFT JOIN characters c ON c.user_id = u.id
      WHERE u.role != 'guest' AND u.last_login IS NOT NULL
      GROUP BY u.id
      ORDER BY u.last_login DESC
      LIMIT 5
    `).all();

    const recent_chars = db.prepare(`
      SELECT ch.id, ch.name, ch.player, ch.tradition, ch.affiliation, ch.character_type, ch.updated_at,
             u.username AS owner_username
      FROM characters ch
      LEFT JOIN users u ON u.id = ch.user_id
      WHERE u.role != 'guest' OR ch.user_id IS NULL
      ORDER BY ch.updated_at DESC
      LIMIT 5
    `).all();

    // ── Daily activity for the last 30 days (UTC days) ─────────────────────
    // daily_visits holds one row per signed-in user per day (see index.js);
    // sign-ups and new characters come from created_at. Days before visit
    // tracking began are flagged so the chart can show them as "no data".
    const DAYS = 30;
    const since = `-${DAYS - 1} days`;
    const byDay = (rows, key) => Object.fromEntries(rows.map(r => [r.day, r]));
    const visits = byDay(db.prepare(`
      SELECT day,
             SUM(CASE WHEN role != 'guest' THEN 1 ELSE 0 END) AS users,
             SUM(CASE WHEN role  = 'guest' THEN 1 ELSE 0 END) AS guests
      FROM daily_visits WHERE day >= date('now', ?) GROUP BY day
    `).all(since));
    const signups = byDay(db.prepare(`
      SELECT date(created_at) AS day, COUNT(*) AS n FROM users
      WHERE role != 'guest' AND created_at >= date('now', ?) GROUP BY day
    `).all(since));
    const newChars = byDay(db.prepare(`
      SELECT date(ch.created_at) AS day, COUNT(*) AS n FROM characters ch
      JOIN users u ON u.id = ch.user_id
      WHERE u.role != 'guest' AND ch.created_at >= date('now', ?) GROUP BY day
    `).all(since));
    const visitsSince = (db.prepare(`SELECT value FROM app_meta WHERE key = 'visits_since'`).get() || {}).value || null;

    const days = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(); d.setUTCDate(d.getUTCDate() - i);
      const day = d.toISOString().slice(0, 10);
      days.push({
        day,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
        users:  visits[day]?.users  || 0,
        guests: visits[day]?.guests || 0,
        new_users:      signups[day]?.n  || 0,
        new_characters: newChars[day]?.n || 0,
        tracked: !visitsSince || day >= visitsSince,
      });
    }
    const today = days[days.length - 1];
    const distinct = (spanDays) => db.prepare(`
      SELECT COUNT(DISTINCT user_id) AS c FROM daily_visits
      WHERE role != 'guest' AND day >= date('now', ?)`).get(`-${spanDays - 1} days`).c;
    const trackedDays = (spanDays) => days.slice(-spanDays).filter(d => d.tracked).length || 1;
    const sum = (arr, k) => arr.reduce((s, d) => s + d[k], 0);
    const activity = {
      days,
      active_today: today.users,
      guests_today: today.guests,
      active_7d:  distinct(7),
      active_30d: distinct(30),
      avg_7d:  +(sum(days.slice(-7), 'users')  / trackedDays(7)).toFixed(1),
      avg_30d: +(sum(days, 'users') / trackedDays(30)).toFixed(1),
      new_users_30d:      sum(days, 'new_users'),
      new_characters_30d: sum(days, 'new_characters'),
      active_chronicles: db.prepare(`SELECT COUNT(*) AS c FROM chronicles WHERE COALESCE(is_active, 1) = 1`).get().c,
      visits_since: visitsSince,
      tracking_note: visitsSince && days[0].day < visitsSince
        ? `Visit tracking started ${visitsSince}; earlier days show sign-ups only.`
        : '',
    };

    res.json({ totals, worlds: worldStats, settings: settingStats, recent_users, recent_chars, activity });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// ── Wizard Darrell speech-balloon messages ───────────────────────────────────
// The balloon is 240px wide at 0.92rem, so 160 characters is already about
// seven lines above his hat, and the melt is timed off the character count.
// The longest line that has ever been written is 144, so nothing is orphaned.
const WIZARD_MAX = 160;
const wizardText = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
// 'general' in both modes, 'corrupted' only in a Nephandi creator or sheet,
// 'pure' never in one. Anything unrecognised falls back to 'general'.
const WIZARD_CATEGORIES = ['general', 'corrupted', 'pure'];
const wizardCategory = v => (WIZARD_CATEGORIES.includes(v) ? v : 'general');

// GET /api/admin/wizard-messages
router.get('/wizard-messages', (req, res) => {
  try {
    res.json({ messages: db.prepare(`SELECT id, text, enabled, sort_order, category FROM wizard_messages ORDER BY sort_order, id`).all(),
               max: WIZARD_MAX, categories: WIZARD_CATEGORIES });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// POST /api/admin/wizard-messages  { text, category? }
router.post('/wizard-messages', (req, res) => {
  try {
    const text = wizardText(req.body.text);
    if (!text) return res.status(400).json({ error: 'Message cannot be empty' });
    if (text.length > WIZARD_MAX) return res.status(400).json({ error: `Message is limited to ${WIZARD_MAX} characters` });
    const category = wizardCategory(req.body.category);
    const next = (db.prepare(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM wizard_messages`).get().n);
    const r = db.prepare(`INSERT INTO wizard_messages (text, sort_order, category) VALUES (?, ?, ?)`).run(text, next, category);
    res.status(201).json({ id: r.lastInsertRowid, text, enabled: 1, sort_order: next, category });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// PUT /api/admin/wizard-messages/:id  { text?, enabled?, category? }
router.put('/wizard-messages/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!db.prepare(`SELECT 1 FROM wizard_messages WHERE id = ?`).get(id)) return res.status(404).json({ error: 'Message not found' });
    if (req.body.text !== undefined) {
      const text = wizardText(req.body.text);
      if (!text) return res.status(400).json({ error: 'Message cannot be empty' });
      if (text.length > WIZARD_MAX) return res.status(400).json({ error: `Message is limited to ${WIZARD_MAX} characters` });
      db.prepare(`UPDATE wizard_messages SET text = ? WHERE id = ?`).run(text, id);
    }
    if (req.body.enabled !== undefined) db.prepare(`UPDATE wizard_messages SET enabled = ? WHERE id = ?`).run(req.body.enabled ? 1 : 0, id);
    if (req.body.category !== undefined) {
      if (!WIZARD_CATEGORIES.includes(req.body.category)) return res.status(400).json({ error: 'Unknown category' });
      db.prepare(`UPDATE wizard_messages SET category = ? WHERE id = ?`).run(req.body.category, id);
    }
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

// DELETE /api/admin/wizard-messages/:id
router.delete('/wizard-messages/:id', (req, res) => {
  try {
    const r = db.prepare(`DELETE FROM wizard_messages WHERE id = ?`).run(parseInt(req.params.id, 10));
    if (!r.changes) return res.status(404).json({ error: 'Message not found' });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
