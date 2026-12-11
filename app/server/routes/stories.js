// Stories, chapters and scenes (STORIES-PLAN-2026-12-10). Mounted at
// /api/chronicles. The chronicle's Storytellers (and admins) change them;
// players with a character in the chronicle read what has been played.
const express = require('express');
const db = require('../db');
const ST = require('../storytellers');
const S = require('../stories');
const Cabals = require('../cabals');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

function access(req, res, { write = false } = {}) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (ST.isST(c, req.session.userId) || req.session.role === 'admin') return { c, st: true };
  if (!write && db.prepare('SELECT 1 FROM characters WHERE chronicle_id = ? AND user_id = ?').get(c.id, req.session.userId)) return { c, st: false };
  res.status(403).json({ error: write ? 'Only the chronicle’s Storytellers can change its stories.' : 'Forbidden' });
  return null;
}
const nextSort = (table, col, id) => (db.prepare(`SELECT COALESCE(MAX(sort), -1) m FROM ${table} WHERE ${col} = ?`).get(id).m) + 1;
const update = (table, id, v) => {
  const keys = Object.keys(v); if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map(k => v[k]), id);
};
const out = (req, a) => a.st ? S.tree(a.c, req.session.userId) : S.playerTree(a.c);

// ── The whole structure ──
router.get('/:id/stories', (req, res) => {
  try { const a = access(req, res); if (!a) return; res.json({ ...out(req, a), role: a.st ? 'st' : 'player' }); }
  catch (err) { fail(res, err); }
});

// Pickers: the places, NPCs and threads of a setting a scene may use
router.get('/:id/stories/setting/:sid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const sid = parseInt(req.params.sid, 10);
    if (!S.settingsFor(a.c, req.session.userId).some(s => s.id === sid)) return res.status(404).json({ error: 'Not a setting this chronicle can use.' });
    const pick = (t, extra = '') => db.prepare(`SELECT id, name${extra} FROM ${t} WHERE setting_id = ? ORDER BY name COLLATE NOCASE`).all(sid);
    res.json({ places: pick('setting_places', ', kind'), cast: pick('setting_cast', ', role, status'), threads: pick('setting_threads', ', status') });
  } catch (err) { fail(res, err); }
});

// ── Arcs ──
router.post('/:id/arcs', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const r = S.clean('arc', req.body || {}, null, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    const id = Number(db.prepare('INSERT INTO story_arcs (chronicle_id, title, sort) VALUES (?, ?, ?)').run(a.c.id, r.value.title, nextSort('story_arcs', 'chronicle_id', a.c.id)).lastInsertRowid);
    const { title, ...rest } = r.value; update('story_arcs', id, rest);
    res.status(201).json({ id, ...out(req, a) });
  } catch (err) { fail(res, err); }
});
router.put('/:id/arcs/:aid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.arcRow(a.c.id, parseInt(req.params.aid, 10)); if (!row) return res.status(404).json({ error: 'No such story arc.' });
    const r = S.clean('arc', req.body || {}, row, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    update('story_arcs', row.id, r.value);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/arcs/:aid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.arcRow(a.c.id, parseInt(req.params.aid, 10)); if (!row) return res.status(404).json({ error: 'No such story arc.' });
    // Its stories stay, as stories on their own
    db.prepare('DELETE FROM story_arcs WHERE id = ?').run(row.id);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});

// ── Stories ──
router.post('/:id/stories', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const r = S.clean('story', req.body || {}, null, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    let id;
    const bad = db.transaction(() => {
      id = Number(db.prepare('INSERT INTO stories (chronicle_id, title, sort) VALUES (?, ?, ?)').run(a.c.id, r.value.title, nextSort('stories', 'chronicle_id', a.c.id)).lastInsertRowid);
      const { title, ...rest } = r.value; update('stories', id, rest);
      if (req.body?.cabal_ids !== undefined) { const e = Cabals.setForStory(a.c.id, id, req.body.cabal_ids); if (e.error) throw Object.assign(new Error(e.error), { user: true }); }
    });
    try { bad(); } catch (e) { if (e.user) return res.status(400).json({ error: e.message }); throw e; }
    res.status(201).json({ id, ...out(req, a) });
  } catch (err) { fail(res, err); }
});
router.put('/:id/stories/:sid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.storyRow(a.c.id, parseInt(req.params.sid, 10)); if (!row) return res.status(404).json({ error: 'No such story.' });
    const r = S.clean('story', req.body || {}, row, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    if (req.body?.cabal_ids !== undefined) { const e = Cabals.setForStory(a.c.id, row.id, req.body.cabal_ids); if (e.error) return res.status(400).json({ error: e.error }); }
    update('stories', row.id, r.value);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/stories/:sid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.storyRow(a.c.id, parseInt(req.params.sid, 10)); if (!row) return res.status(404).json({ error: 'No such story.' });
    db.prepare('DELETE FROM stories WHERE id = ?').run(row.id);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});

// ── Chapters ──
router.post('/:id/stories/:sid/chapters', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const story = S.storyRow(a.c.id, parseInt(req.params.sid, 10)); if (!story) return res.status(404).json({ error: 'No such story.' });
    const r = S.clean('chapter', req.body || {}, null, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    const id = Number(db.prepare('INSERT INTO chapters (story_id, title, sort) VALUES (?, ?, ?)').run(story.id, r.value.title, nextSort('chapters', 'story_id', story.id)).lastInsertRowid);
    const { title, ...rest } = r.value; update('chapters', id, rest);
    res.status(201).json({ id, ...out(req, a) });
  } catch (err) { fail(res, err); }
});
router.put('/:id/chapters/:chid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.chapterRow(a.c.id, parseInt(req.params.chid, 10)); if (!row) return res.status(404).json({ error: 'No such chapter.' });
    const b = req.body || {};
    const r = S.clean('chapter', b, row, a.c, req.session.userId); if (r.error) return res.status(400).json({ error: r.error });
    if (b.story_id !== undefined) {
      const to = S.storyRow(a.c.id, parseInt(b.story_id, 10)); if (!to) return res.status(400).json({ error: 'No such story.' });
      r.value.story_id = to.id;
    }
    update('chapters', row.id, r.value);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/chapters/:chid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.chapterRow(a.c.id, parseInt(req.params.chid, 10)); if (!row) return res.status(404).json({ error: 'No such chapter.' });
    db.prepare('DELETE FROM chapters WHERE id = ?').run(row.id);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});

// ── Scenes ──
function sceneBody(req, res, a, b, row, ch) {
  const r = S.clean('scene', b, row, a.c, req.session.userId);
  if (r.error) { res.status(400).json({ error: r.error }); return null; }
  const settingId = S.effectiveScene(a.c, { setting_id: 'setting_id' in r.value ? r.value.setting_id : row?.setting_id }, ch.setting_id, ch.story_setting);
  const bad = S.checkRefs(b, settingId, r.value);
  if (bad) { res.status(400).json({ error: bad }); return null; }
  return r.value;
}
router.post('/:id/chapters/:chid/scenes', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const ch = S.chapterRow(a.c.id, parseInt(req.params.chid, 10)); if (!ch) return res.status(404).json({ error: 'No such chapter.' });
    const v = sceneBody(req, res, a, req.body || {}, null, ch); if (!v) return;
    const id = Number(db.prepare('INSERT INTO scenes (chapter_id, title, sort) VALUES (?, ?, ?)').run(ch.id, v.title, nextSort('scenes', 'chapter_id', ch.id)).lastInsertRowid);
    const { title, ...rest } = v; update('scenes', id, rest);
    // Added after another scene: link it on
    const after = parseInt(req.body?.after, 10);
    if (after && db.prepare('SELECT 1 FROM scenes WHERE id = ? AND chapter_id = ?').get(after, ch.id)) {
      db.prepare('INSERT OR IGNORE INTO scene_links (chapter_id, from_scene, to_scene) VALUES (?, ?, ?)').run(ch.id, after, id);
    }
    res.status(201).json({ id, ...out(req, a) });
  } catch (err) { fail(res, err); }
});
router.put('/:id/scenes/:scid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.sceneRow(a.c.id, parseInt(req.params.scid, 10)); if (!row) return res.status(404).json({ error: 'No such scene.' });
    const b = req.body || {};
    let ch = { id: row.chapter_id, setting_id: row.chapter_setting, story_setting: row.story_setting };
    if (b.chapter_id !== undefined && +b.chapter_id !== row.chapter_id) {
      const to = S.chapterRow(a.c.id, parseInt(b.chapter_id, 10)); if (!to) return res.status(400).json({ error: 'No such chapter.' });
      ch = to;
    }
    const v = sceneBody(req, res, a, b, row, ch); if (!v) return;
    if (ch.id !== row.chapter_id) {
      v.chapter_id = ch.id;
      db.prepare('DELETE FROM scene_links WHERE from_scene = ? OR to_scene = ?').run(row.id, row.id);
    }
    update('scenes', row.id, { ...v, updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/scenes/:scid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const row = S.sceneRow(a.c.id, parseInt(req.params.scid, 10)); if (!row) return res.status(404).json({ error: 'No such scene.' });
    db.prepare('DELETE FROM scenes WHERE id = ?').run(row.id);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});

// ── Links between scenes (the outline's arrows; a decision's are its branches) ──
router.post('/:id/chapters/:chid/links', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const ch = S.chapterRow(a.c.id, parseInt(req.params.chid, 10)); if (!ch) return res.status(404).json({ error: 'No such chapter.' });
    const from = parseInt(req.body?.from, 10), to = parseInt(req.body?.to, 10);
    const inCh = id => db.prepare('SELECT 1 FROM scenes WHERE id = ? AND chapter_id = ?').get(id, ch.id);
    if (!from || !to || from === to || !inCh(from) || !inCh(to)) return res.status(400).json({ error: 'Link two different scenes of this chapter.' });
    const label = String(req.body?.label || '').trim().slice(0, 120);
    db.prepare(`INSERT INTO scene_links (chapter_id, from_scene, to_scene, label) VALUES (?, ?, ?, ?)
      ON CONFLICT(from_scene, to_scene) DO UPDATE SET label = excluded.label`).run(ch.id, from, to, label);
    res.status(201).json(out(req, a));
  } catch (err) { fail(res, err); }
});
router.delete('/:id/links/:lid', (req, res) => {
  try {
    const a = access(req, res, { write: true }); if (!a) return;
    const l = db.prepare(`SELECT l.id FROM scene_links l JOIN chapters ch ON ch.id = l.chapter_id JOIN stories s ON s.id = ch.story_id
      WHERE l.id = ? AND s.chronicle_id = ?`).get(parseInt(req.params.lid, 10), a.c.id);
    if (!l) return res.status(404).json({ error: 'No such link.' });
    db.prepare('DELETE FROM scene_links WHERE id = ?').run(l.id);
    res.json(out(req, a));
  } catch (err) { fail(res, err); }
});

module.exports = router;
