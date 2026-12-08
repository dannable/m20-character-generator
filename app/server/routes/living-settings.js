const Worlds = require('../worlds');
// Standalone settings (SETTING-WIZARD-PLAN-2026-12-02.md). A setting is the
// city a chronicle is played in; it belongs to a Storyteller and can serve
// several chronicles. This file has two routers:
//   settingsRouter  mounted at /api/living-settings: list, create, details,
//                   delete, the city wizard, and the workspace routes
//                   (routes/setting.js) under /:sid/setting
//   chronicleRouter mounted at /api/chronicles: attach or detach a setting, and
//                   the same workspace routes under /:id/setting, resolved
//                   through the chronicle (creating its setting if it has none)
const express = require('express');
const db      = require('../db');
const ST = require('../storytellers');
const S       = require('../setting');
const Wizard  = require('../setting-wizard');
const Transfer = require('../setting-transfer');
const Obsidian = require('../setting-obsidian');
const Starters = require('../setting-starters');
const workspace = require('./setting');

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };
const mayUse = (req, s) => s && (ST.maySetting(s, req.session.userId) || req.session.role === 'admin');
const noGuests = (req, res, next) => req.session.role === 'guest'
  ? res.status(403).json({ error: 'Guest accounts cannot use settings.' }) : next();

const getSetting = id => db.prepare('SELECT * FROM settings WHERE id = ?').get(id);
const chroniclesOf = sid => db.prepare('SELECT id, name, is_active FROM chronicles WHERE setting_id = ? ORDER BY name').all(sid);

// chronicles.setting and chronicles.year mirror the attached setting, so every
// screen that shows them (cards, exports) stays right
function syncChronicles(sid) {
  const s = getSetting(sid); if (!s) return;
  db.prepare('UPDATE chronicles SET setting = ?, year = ? WHERE setting_id = ?').run(s.name, s.year, sid);
}

function createSetting(userId, body) {
  const r = S.sanitizeSetting(body);
  if (!r.ok) return r;
  const v = r.value;
  const id = Number(db.prepare('INSERT INTO settings (user_id, name, year, description) VALUES (?, ?, ?, ?)')
    .run(userId, v.name, v.year || '', v.description || '').lastInsertRowid);
  return { ok: true, id };
}

// A chronicle's setting, created (from its Setting text and year, and any
// calendar it still carries from before settings were their own record) if it
// has none
function settingForChronicle(c) {
  if (c.setting_id) { const s = getSetting(c.setting_id); if (s) return s; }
  const r = createSetting(c.user_id, { name: (c.setting || '').trim() || c.name, year: c.year || '' });
  db.prepare(`UPDATE settings SET calendar_now = ?, calendar_start = ?, calendar_rules = ?, setting_options = ? WHERE id = ?`)
    .run(c.calendar_now || '', c.calendar_start || c.calendar_now || '', c.calendar_rules || '{}', c.setting_options || '{}', r.id);
  db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(r.id, c.id);
  return getSetting(r.id);
}

function summaryOut(s) {
  const n = t => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE setting_id = ?`).get(s.id).n;
  return { ...S.settingOut(s), chronicles: chroniclesOf(s.id),
    counts: { factions: n('setting_factions'), cast: n('setting_cast'), places: n('setting_places') },
    wizard_draft: !!s.wizard, archived: !!s.archived,
    world: s.world_id ? db.prepare('SELECT id, name FROM worlds WHERE id = ?').get(s.world_id) || null : null };
}

// ── /api/living-settings ────────────────────────────────────────────────────
const settingsRouter = express.Router();
settingsRouter.use(noGuests);

settingsRouter.get('/', (req, res) => {
  try {
    const rows = req.query.all === '1' && req.session.role === 'admin'
      ? db.prepare('SELECT * FROM settings ORDER BY updated_at DESC').all()
      : db.prepare(`SELECT * FROM settings WHERE user_id = ? OR id IN (SELECT c.setting_id FROM chronicles c WHERE c.setting_id IS NOT NULL AND ${ST.RUNS_SQL}) ORDER BY updated_at DESC`)
          .all(req.session.userId, req.session.userId, req.session.userId);
    // mine: false for a setting I work on through someone else's chronicle
    res.json(rows.map(s => ({ ...summaryOut(s), mine: s.user_id === req.session.userId })));
  } catch (err) { fail(res, err); }
});

settingsRouter.post('/', (req, res) => {
  try {
    const wid = req.body?.world_id ? parseInt(req.body.world_id, 10) : null;
    if (wid && !Worlds.atLeast(wid, req.session.userId, 'approver')) return res.status(403).json({ error: 'Only approvers and owners can start a setting in that world.' });
    const r = createSetting(req.session.userId, req.body || {});
    if (!r.ok) return res.status(400).json({ error: r.error });
    if (wid) {
      db.prepare('UPDATE settings SET world_id = ? WHERE id = ?').run(wid, r.id);
      Worlds.log(wid, req.session.userId, 'setting-in', { id: r.id, name: getSetting(r.id).name, created: true });
    }
    res.status(201).json(summaryOut(getSetting(r.id)));
  } catch (err) { fail(res, err); }
});

// Import a setting file (WEB-PLAN step 7a) as a new setting owned by this user.
// The file comes as its own content type, so only this route takes a large body.
settingsRouter.post('/import', express.json({ limit: '40mb', type: 'application/x-m20-setting' }), (req, res) => {
  try {
    if (!req.is('application/x-m20-setting')) return res.status(415).json({ error: 'Send the setting file as application/x-m20-setting.' });
    const r = Transfer.importSetting(req.session.userId, req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.status(201).json({ ...summaryOut(getSetting(r.id)), skipped: r.skipped, portraits: r.portraits });
  } catch (err) { fail(res, err); }
});

// Starter cities to begin a setting from (WEB-PLAN step 7d)
settingsRouter.get('/starters', (req, res) => {
  try { res.json(Starters.list()); } catch (err) { fail(res, err); }
});

// Every route below works on one setting the user may use
settingsRouter.use('/:sid', (req, res, next) => {
  const s = getSetting(parseInt(req.params.sid, 10));
  if (!s) return res.status(404).json({ error: 'Setting not found' });
  if (!mayUse(req, s)) return res.status(403).json({ error: 'Forbidden' });
  req.setting = s;
  next();
});

// Export the whole setting as one JSON file; ?portraits=1 includes the pictures.
// ?format=obsidian sends a .zip of Markdown notes instead (WEB-PLAN step 7b).
settingsRouter.get('/:sid/export', (req, res) => {
  try {
    if (req.query.format === 'obsidian') {
      const v = Obsidian.exportVault(req.setting.id, { portraits: req.query.portraits === '1' });
      res.set('Content-Type', 'application/zip');
      res.set('Content-Disposition', `attachment; filename="${v.filename}"`);
      return res.send(v.buffer);
    }
    const data = Transfer.exportSetting(req.setting.id, { portraits: req.query.portraits === '1' });
    const slug = (req.setting.name || 'setting').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'setting';
    res.set('Content-Type', 'application/json; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${slug}.m20-setting.json"`);
    res.send(JSON.stringify(data, null, 1));
  } catch (err) { fail(res, err); }
});

// Fill an empty setting from a starter city: POST { id }
settingsRouter.post('/:sid/starter', (req, res) => {
  try {
    const data = Starters.build(String(req.body?.id || ''), { name: req.setting.name, year: req.setting.year || '' });
    if (!data) return res.status(404).json({ error: 'There is no starter city by that name.' });
    const sid = req.setting.id;
    const used = ['setting_factions', 'setting_cast', 'setting_places', 'setting_threads']
      .some(t => db.prepare(`SELECT 1 FROM ${t} WHERE setting_id = ? LIMIT 1`).get(sid));
    if (used) return res.status(409).json({ error: 'A starter city only goes into an empty setting. This one already has factions, people, places or threads.' });
    const r = Transfer.importSetting(req.session.userId, data, { into: sid });
    if (!r.ok) return res.status(400).json({ error: r.error });
    const count = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE setting_id = ?`).get(sid).n;
    res.status(201).json({ ...summaryOut(getSetting(sid)), skipped: r.skipped,
      added: { factions: count('setting_factions'), cast: count('setting_cast'), places: count('setting_places'), threads: count('setting_threads'), links: count('setting_links'), goals: count('setting_goals') } });
  } catch (err) { fail(res, err); }
});

settingsRouter.get('/:sid', (req, res) => {
  try { res.json(summaryOut(req.setting)); } catch (err) { fail(res, err); }
});

settingsRouter.put('/:sid', (req, res) => {
  try {
    const r = S.sanitizeSetting(req.body || {}, req.setting);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const keys = Object.keys(r.value);
    if (keys.length) {
      db.prepare(`UPDATE settings SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(...Object.values(r.value), req.setting.id);
      syncChronicles(req.setting.id);
    }
    res.json(summaryOut(getSetting(req.setting.id)));
  } catch (err) { fail(res, err); }
});

// Archive or unarchive: { archived: true|false }. Folds it away on the main
// page; chronicles that use it carry on as before.
settingsRouter.put('/:sid/archived', (req, res) => {
  try {
    db.prepare('UPDATE settings SET archived = ? WHERE id = ?').run(req.body?.archived ? 1 : 0, req.setting.id);
    res.json(summaryOut(getSetting(req.setting.id)));
  } catch (err) { fail(res, err); }
});

settingsRouter.delete('/:sid', (req, res) => {
  try {
    const used = chroniclesOf(req.setting.id);
    if (used.length) return res.status(409).json({ error: `Detach it from ${used.map(c => c.name).join(', ')} first.` });
    db.prepare('DELETE FROM settings WHERE id = ?').run(req.setting.id);
    require('../setting-portraits').removeAll(req.setting.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── The city wizard: a saved draft, then one build ──
settingsRouter.get('/:sid/wizard', (req, res) => {
  try {
    let draft = null; try { draft = req.setting.wizard ? JSON.parse(req.setting.wizard) : null; } catch {}
    res.json({ draft, empty: Wizard.isEmpty(req.setting.id) });
  } catch (err) { fail(res, err); }
});
settingsRouter.put('/:sid/wizard', (req, res) => {
  try {
    const draft = req.body?.draft;
    const json = draft == null ? '' : JSON.stringify(draft);
    if (json.length > Wizard.MAX_DRAFT_BYTES) return res.status(413).json({ error: 'That draft is too big to save.' });
    db.prepare('UPDATE settings SET wizard = ? WHERE id = ?').run(json, req.setting.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});
settingsRouter.post('/:sid/wizard/build', (req, res) => {
  try {
    const r = Wizard.build(req.setting, req.body || {});
    if (!r.ok) return res.status(400).json({ error: r.error });
    syncChronicles(req.setting.id);
    res.json(r.created);
  } catch (err) { fail(res, err); }
});

settingsRouter.use('/:sid/setting', workspace);

// ── /api/chronicles ─────────────────────────────────────────────────────────
const chronicleRouter = express.Router();

function ownChronicle(req, res) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(parseInt(req.params.id, 10));
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (!ST.isST(c, req.session.userId) && req.session.role !== 'admin') { res.status(403).json({ error: 'Forbidden' }); return null; }
  return c;
}

// PUT { setting_id } attaches one of the Storyteller's settings; null detaches;
// { new_setting: { name, year } } creates one and attaches it
chronicleRouter.put('/:id/setting-link', noGuests, (req, res) => {
  try {
    const c = ownChronicle(req, res); if (!c) return;
    const b = req.body || {};
    let sid = null;
    if (b.new_setting && typeof b.new_setting === 'object') {
      const r = createSetting(c.user_id, b.new_setting);
      if (!r.ok) return res.status(400).json({ error: r.error });
      sid = r.id;
    } else if (b.setting_id != null) {
      const s = getSetting(parseInt(b.setting_id, 10));
      if (!s) return res.status(404).json({ error: 'Setting not found' });
      if (!ST.maySetting(s, req.session.userId) && req.session.role !== 'admin') return res.status(403).json({ error: 'Only a setting you work on can be attached.' });
      sid = s.id;
    }
    db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(sid, c.id);
    if (sid) syncChronicles(sid);
    res.json({ ok: true, setting: sid ? summaryOut(getSetting(sid)) : null });
  } catch (err) { fail(res, err); }
});

chronicleRouter.use('/:id/setting', (req, res, next) => {
  try {
    const c = ownChronicle(req, res); if (!c) return;
    // Through a chronicle, an inactive one stays read-only as it always was
    if (req.method !== 'GET' && c.is_active === 0) return res.status(400).json({ error: 'This chronicle is inactive.' });
    req.setting = settingForChronicle(c);
    next();
  } catch (err) { fail(res, err); }
}, workspace);

module.exports = { settingsRouter, chronicleRouter, createSetting, syncChronicles, getSetting, summaryOut };
