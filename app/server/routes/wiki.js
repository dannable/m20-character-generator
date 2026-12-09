// /api/wiki/:wid: a world's own encyclopedia (WORLDS-PLAN-2026-12-07, phase 4).
//
// Reading (any member):
//   GET  /:wid/meta                     role, what you may do, types, open proposals
//   GET  /:wid/search                   as /api/codex/search, over this world's pages
//   GET  /:wid/entry/:pid               one page (+ book text for Awakened/admin)
//   GET  /:wid/entry/:pid/history       its revisions
//   GET  /:wid/revision/:rid            one revision and the one before it
//   GET  /:wid/proposals[?status=]      proposals (open by default)
//   GET  /:wid/proposals/:id            one proposal, with the page as it was and is
// Changing (editors propose; approvers and owners change directly):
//   PUT    /:wid/entry/:pid             { content, message, base_rev }
//   POST   /:wid/pages                  { content: { type, line, title, … }, message }
//   DELETE /:wid/entry/:pid             { message }
//   POST   /:wid/entry/:pid/revert      { rev_id, message }          approver
//   POST   /:wid/entry/:pid/book        { take: true|false }         approver
//   POST   /:wid/proposals/:id/approve  { content?, note }           approver
//   POST   /:wid/proposals/:id/reject   { note }                     approver
//   POST   /:wid/proposals/:id/withdraw                              its author
// Every change goes in the world's change log.
const express = require('express');
const db = require('../db');
const C = require('../codex');
const W = require('../wiki');
const Worlds = require('../worlds');
const Codex = require('./codex');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

// Membership and role for every route
router.param('wid', (req, res, next, wid) => {
  const id = parseInt(wid, 10);
  const world = Number.isFinite(id) && Worlds.getWorld(id);
  if (!world) return res.status(404).json({ error: 'No such world.' });
  const role = Worlds.roleOf(id, req.session.userId);
  if (!role) return res.status(403).json({ error: 'Join this world to read its encyclopedia.' });
  req.world = world; req.wid = id; req.role = role;
  next();
});
const can = role => ({
  propose: Worlds.rank(role) >= Worlds.rank('editor'),
  edit: Worlds.rank(role) >= Worlds.rank('approver'),
  approve: Worlds.rank(role) >= Worlds.rank('approver'),
  secrets: W.canSeeSecrets(role),
});
const userName = id => id ? (db.prepare('SELECT username FROM users WHERE id = ?').get(id)?.username || 'someone') : 'someone';
const strip = (c, role) => W.canSeeSecrets(role) ? c : { ...c, secret: undefined };

// What this world's pages change in the rules (merits, flaws, Backgrounds, rotes, wonders)
router.get('/:wid/rules', (req, res) => {
  try { res.json(require('../world-rules').forWorld(req.wid)); } catch (err) { fail(res, err); }
});

// The world's timeline (TIMELINE-PLAN-2026-12-08)
router.get('/:wid/timeline', (req, res) => {
  try { res.json({ world: { id: req.world.id, name: req.world.name }, role: req.role, can: can(req.role), ...require('../timeline').build(req.wid, req.role) }); }
  catch (err) { fail(res, err); }
});

router.get('/:wid/meta', (req, res) => {
  try {
    const { list } = W.effective(req.wid, { secrets: W.canSeeSecrets(req.role) });
    const n = {}; for (const e of list) n[e.type] = (n[e.type] || 0) + 1;
    const lines = {}; for (const e of list) if (e.line) lines[e.line] = (lines[e.line] || 0) + 1;
    res.json({
      world: { id: req.world.id, name: req.world.name }, role: req.role, can: can(req.role),
      total: list.length,
      types: Object.entries(C.TYPES).map(([id, t]) => ({ id, ...t, count: n[id] || 0 })).filter(t => t.count),
      all_types: Object.entries(C.TYPES).map(([id, t]) => ({ id, label: t.label })),
      lines, book_text: Codex.mayReadBooks(req),
      open_proposals: Worlds.openProposals(req.wid, req.role),
      settings: db.prepare('SELECT id, name FROM settings WHERE world_id = ? ORDER BY name COLLATE NOCASE').all(req.wid),
      changed: db.prepare('SELECT COUNT(*) n FROM world_pages WHERE world_id = ?').get(req.wid).n,
    });
  } catch (err) { fail(res, err); }
});

router.get('/:wid/search', (req, res) => {
  try {
    let { list } = W.effective(req.wid, { secrets: W.canSeeSecrets(req.role) });
    if (req.query.changed === '1') list = list.filter(e => e.world);
    res.json(Codex.runSearch(list, req.query));
  } catch (err) { fail(res, err); }
});

function pageOut(req, p) {
  const { entry, row, head, base } = p;
  const { byId } = W.effective(req.wid, { secrets: W.canSeeSecrets(req.role) });
  const bt = base ? Codex.bookTextFor(entry.id) : null;
  const { sphere_req, ...rest } = entry;
  return {
    ...rest,
    refs: Codex.refsOut(entry.refs, base ? entry.id : null),
    type_label: C.TYPES[entry.type]?.label || entry.type,
    related: entry.related.map(id => byId.get(id)).filter(Boolean).map(Codex.brief),
    book_text: bt ? (Codex.mayReadBooks(req) ? { book: bt.book, title: Codex.bookTitle(bt.book), page: bt.page, text: Codex.bodyOf(bt.text, base.title) } : { locked: true }) : null,
    secret: p.secret,
    wiki: {
      world_id: req.wid, role: req.role, can: can(req.role),
      from_book: !!base, changed: !!row, deleted: !!row?.deleted, hidden: !!row?.hidden,
      head_rev: row?.head_rev || null,
      revisions: row ? db.prepare('SELECT COUNT(*) n FROM world_revisions WHERE world_id = ? AND page_id = ?').get(req.wid, entry.id).n : 0,
      last: head ? { at: head.at, by: userName(head.author_id), message: head.message, kind: head.kind } : null,
      book_changed: p.bookChanged,
      proposals: db.prepare(`SELECT id, kind, author_id, message, created_at FROM world_proposals WHERE world_id = ? AND page_id = ? AND status = 'open' ORDER BY id`)
        .all(req.wid, entry.id).map(x => ({ id: x.id, kind: x.kind, by: userName(x.author_id), mine: x.author_id === req.session.userId, message: x.message, at: x.created_at })),
    },
  };
}

router.get('/:wid/entry/:pid', (req, res) => {
  try {
    const p = W.page(req.wid, req.params.pid, req.role);
    if (!p) return res.status(404).json({ error: 'No such page in this world.' });
    res.json(pageOut(req, p));
  } catch (err) { fail(res, err); }
});

// ── Changing a page ──
router.put('/:wid/entry/:pid', (req, res) => {
  try {
    const pid = req.params.pid, c = can(req.role);
    if (!c.propose) return res.status(403).json({ error: 'Participants can read this encyclopedia; editors and up can change it.' });
    const p = W.page(req.wid, pid, req.role);
    if (!p) return res.status(404).json({ error: 'No such page in this world.' });
    const s = W.sanitize(req.body?.content);
    if (s.error) return res.status(400).json({ error: s.error });
    let content = s.content;
    if (!c.secrets) delete content.secret;
    const prevContent = p.head ? W.parse(p.head.content) : W.contentOf(p.base);
    const baseRev = req.body?.base_rev ?? null;
    const message = String(req.body?.message || '').slice(0, 300);
    if (c.edit) {
      if ((baseRev || null) !== (p.row?.head_rev || null)) {
        return res.status(409).json({ error: 'Someone changed this page after you opened it. Reload it to see their change, then make yours again.' });
      }
      content = W.withSecret(content, prevContent);
      const hidden = req.body?.hidden === undefined ? undefined : !!req.body.hidden;
      const rid = db.transaction(() => W.commit(req.wid, pid, content, { author: req.session.userId, kind: p.row?.deleted ? 'restore' : 'edit', message, hidden }))();
      Worlds.log(req.wid, req.session.userId, 'wiki-edit', { page: pid, title: content.title, rev: rid });
      return res.json({ ok: true, applied: true, rev: rid });
    }
    if (p.row?.deleted) return res.status(404).json({ error: 'No such page in this world.' });
    const info = db.prepare(`INSERT INTO world_proposals (world_id, page_id, kind, base_rev, author_id, message, content) VALUES (?, ?, 'edit', ?, ?, ?, ?)`)
      .run(req.wid, pid, p.row?.head_rev || null, req.session.userId, message, JSON.stringify(content));
    Worlds.log(req.wid, req.session.userId, 'wiki-proposed', { page: pid, title: content.title, proposal: info.lastInsertRowid, kind: 'edit' });
    res.json({ ok: true, applied: false, proposal: info.lastInsertRowid });
  } catch (err) { fail(res, err); }
});

router.post('/:wid/pages', (req, res) => {
  try {
    const c = can(req.role);
    if (!c.propose) return res.status(403).json({ error: 'Participants can read this encyclopedia; editors and up can add to it.' });
    const s = W.sanitize(req.body?.content, { isNew: true });
    if (s.error) return res.status(400).json({ error: s.error });
    const content = s.content;
    if (!c.secrets) delete content.secret;
    const message = String(req.body?.message || '').slice(0, 300);
    if (c.edit) {
      const hidden = !!req.body?.hidden;
      const out = db.transaction(() => {
        const pid = W.newPageId(req.wid, content.type, content.title);
        const rid = W.commit(req.wid, pid, W.withSecret(content, null), { author: req.session.userId, kind: 'create', message, hidden });
        return { pid, rid };
      })();
      Worlds.log(req.wid, req.session.userId, 'wiki-created', { page: out.pid, title: content.title, rev: out.rid });
      return res.json({ ok: true, applied: true, id: out.pid, rev: out.rid });
    }
    const pid = W.newPageId(req.wid, content.type, content.title);
    const info = db.prepare(`INSERT INTO world_proposals (world_id, page_id, kind, base_rev, author_id, message, content) VALUES (?, ?, 'create', NULL, ?, ?, ?)`)
      .run(req.wid, pid, req.session.userId, message, JSON.stringify(content));
    Worlds.log(req.wid, req.session.userId, 'wiki-proposed', { page: pid, title: content.title, proposal: info.lastInsertRowid, kind: 'create' });
    res.json({ ok: true, applied: false, proposal: info.lastInsertRowid });
  } catch (err) { fail(res, err); }
});

router.delete('/:wid/entry/:pid', (req, res) => {
  try {
    const pid = req.params.pid, c = can(req.role);
    if (!c.propose) return res.status(403).json({ error: 'Participants can read this encyclopedia; editors and up can change it.' });
    const p = W.page(req.wid, pid, req.role);
    if (!p || p.row?.deleted) return res.status(404).json({ error: 'No such page in this world.' });
    const message = String(req.body?.message || '').slice(0, 300);
    const content = p.head ? W.parse(p.head.content) : W.contentOf(p.base);
    if (c.edit) {
      const rid = db.transaction(() => W.commit(req.wid, pid, content, { author: req.session.userId, kind: 'delete', message, deleted: true }))();
      Worlds.log(req.wid, req.session.userId, 'wiki-deleted', { page: pid, title: content.title, rev: rid });
      return res.json({ ok: true, applied: true, rev: rid });
    }
    const info = db.prepare(`INSERT INTO world_proposals (world_id, page_id, kind, base_rev, author_id, message, content) VALUES (?, ?, 'delete', ?, ?, ?, ?)`)
      .run(req.wid, pid, p.row?.head_rev || null, req.session.userId, message, JSON.stringify({ ...content, secret: undefined }));
    Worlds.log(req.wid, req.session.userId, 'wiki-proposed', { page: pid, title: content.title, proposal: info.lastInsertRowid, kind: 'delete' });
    res.json({ ok: true, applied: false, proposal: info.lastInsertRowid });
  } catch (err) { fail(res, err); }
});

// ── History ──
const revOut = r => ({ id: r.id, parent_id: r.parent_id, kind: r.kind, message: r.message, by: userName(r.author_id), at: r.at, proposal_id: r.proposal_id });

router.get('/:wid/entry/:pid/history', (req, res) => {
  try {
    const p = W.page(req.wid, req.params.pid, req.role);
    if (!p) return res.status(404).json({ error: 'No such page in this world.' });
    const revs = db.prepare('SELECT * FROM world_revisions WHERE world_id = ? AND page_id = ? ORDER BY id DESC').all(req.wid, req.params.pid);
    res.json({ title: p.entry.title, from_book: !!p.base, head_rev: p.row?.head_rev || null, revisions: revs.map(r => revOut(r)) });
  } catch (err) { fail(res, err); }
});

router.get('/:wid/revision/:rid', (req, res) => {
  try {
    const r = W.revRow(parseInt(req.params.rid, 10));
    if (!r || r.world_id !== req.wid) return res.status(404).json({ error: 'No such revision.' });
    const p = W.page(req.wid, r.page_id, req.role);
    if (!p) return res.status(404).json({ error: 'No such revision.' });
    const parent = W.revRow(r.parent_id);
    const before = parent ? W.parse(parent.content) : (r.base_snapshot ? W.parse(r.base_snapshot) : null);
    res.json({ revision: revOut(r), page_id: r.page_id, content: strip(W.parse(r.content), req.role), before: before ? strip(before, req.role) : null,
      before_label: parent ? `revision ${parent.id}` : (before ? 'the book' : null) });
  } catch (err) { fail(res, err); }
});

router.post('/:wid/entry/:pid/revert', (req, res) => {
  try {
    if (!can(req.role).edit) return res.status(403).json({ error: 'Only approvers and owners can restore an earlier version.' });
    const pid = req.params.pid;
    const r = W.revRow(parseInt(req.body?.rev_id, 10));
    if (!r || r.world_id !== req.wid || r.page_id !== pid) return res.status(404).json({ error: 'No such revision.' });
    const content = W.parse(r.content);
    const rid = db.transaction(() => W.commit(req.wid, pid, content, { author: req.session.userId, kind: 'revert',
      message: String(req.body?.message || `Back to revision ${r.id}`).slice(0, 300) }))();
    Worlds.log(req.wid, req.session.userId, 'wiki-reverted', { page: pid, title: content.title, rev: rid, to: r.id });
    res.json({ ok: true, rev: rid });
  } catch (err) { fail(res, err); }
});

// The book's entry changed: take its version (keeping our Storytellers-only
// section), or keep ours and stop flagging it
router.post('/:wid/entry/:pid/book', (req, res) => {
  try {
    if (!can(req.role).edit) return res.status(403).json({ error: 'Only approvers and owners can do this.' });
    const pid = req.params.pid;
    const p = W.page(req.wid, pid, req.role);
    if (!p || !p.base || !p.head) return res.status(404).json({ error: 'This page has no book entry to compare.' });
    const ours = W.parse(p.head.content);
    const take = !!req.body?.take;
    const content = take ? { ...W.contentOf(p.base), secret: ours.secret || '' } : ours;
    const rid = db.transaction(() => W.commit(req.wid, pid, content, { author: req.session.userId, kind: 'book',
      message: take ? 'Took the book’s new version' : 'Kept this world’s version after the book changed' }))();
    Worlds.log(req.wid, req.session.userId, take ? 'wiki-took-book' : 'wiki-kept', { page: pid, title: content.title, rev: rid });
    res.json({ ok: true, rev: rid });
  } catch (err) { fail(res, err); }
});

// ── Proposals ──
function proposalBrief(x) {
  return { id: x.id, page_id: x.page_id, kind: x.kind, title: W.parse(x.content).title || x.page_id, message: x.message, status: x.status,
    by: userName(x.author_id), author_id: x.author_id, at: x.created_at, decided_by: x.decided_by ? userName(x.decided_by) : null, decided_at: x.decided_at, note: x.note };
}

router.get('/:wid/proposals', (req, res) => {
  try {
    const status = ['open', 'approved', 'rejected', 'withdrawn', 'all'].includes(req.query.status) ? req.query.status : 'open';
    const rows = status === 'all'
      ? db.prepare('SELECT * FROM world_proposals WHERE world_id = ? ORDER BY id DESC LIMIT 200').all(req.wid)
      : db.prepare('SELECT * FROM world_proposals WHERE world_id = ? AND status = ? ORDER BY id DESC LIMIT 200').all(req.wid, status);
    // Proposals about hidden pages stay with those who can see them
    const visible = rows.filter(x => (W.canSeeSecrets(req.role) || !W.pageRow(req.wid, x.page_id)?.hidden)
      && (!isSettingProp(x) || Worlds.rank(req.role) >= Worlds.rank('editor')));
    res.json({ proposals: visible.map(proposalBrief), can: can(req.role) });
  } catch (err) { fail(res, err); }
});

// ── Settings in a world (worlds phase 6) ──
// Approvers and owners open a world's settings like their own. Editors see
// each setting's public face: the factions, NPCs and places some player has
// been told about, with what players know of them, and may propose changes
// to that (or a new NPC, place or faction) for an approver to accept.
const SET_KINDS = { faction: { table: 'setting_factions', label: 'Faction' }, cast: { table: 'setting_cast', label: 'NPC' }, place: { table: 'setting_places', label: 'Place' } };
const isSettingProp = x => /^setting-/.test(x.kind);
function worldSetting(req, res) {
  const s = db.prepare('SELECT id, name, year, world_id FROM settings WHERE id = ? AND world_id = ?').get(parseInt(req.params.sid, 10), req.wid);
  if (!s) { res.status(404).json({ error: 'That setting is not in this world.' }); return null; }
  return s;
}
const revealedIds = (sid, kind) => new Set(db.prepare('SELECT DISTINCT entity_id FROM setting_reveals WHERE setting_id = ? AND entity_kind = ?').all(sid, kind).map(r => r.entity_id));
function nodeRow(sid, kind, id) {
  const k = SET_KINDS[kind];
  return k ? db.prepare(`SELECT * FROM ${k.table} WHERE id = ? AND setting_id = ?`).get(id, sid) : null;
}
const nodeContent = (s, kind, row, extra = {}) => ({
  title: row ? row.name : '', summary: row ? (row.public_text || '') : '', body: '', tags: [], levels: [],
  stats: [['Setting', s.name], ['Kind', SET_KINDS[kind].label]], setting: { sid: s.id, name: s.name, kind, id: row ? row.id : null }, ...extra,
});

router.get('/:wid/settings', (req, res) => {
  try {
    const rank = Worlds.rank(req.role);
    const rows = db.prepare('SELECT id, name, year FROM settings WHERE world_id = ? ORDER BY name').all(req.wid);
    res.json({ settings: rows.map(s => ({ ...s, open: rank >= Worlds.rank('approver'), public: rank >= Worlds.rank('editor') })), role: req.role });
  } catch (err) { fail(res, err); }
});

router.get('/:wid/settings/:sid/public', (req, res) => {
  try {
    if (Worlds.rank(req.role) < Worlds.rank('editor')) return res.status(403).json({ error: 'Editors, approvers and owners can see this.' });
    const s = worldSetting(req, res); if (!s) return;
    const all = Worlds.rank(req.role) >= Worlds.rank('approver');
    const pick = kind => {
      const shown = revealedIds(s.id, kind);
      return db.prepare(`SELECT * FROM ${SET_KINDS[kind].table} WHERE setting_id = ? ORDER BY name`).all(s.id)
        .filter(r => all || shown.has(r.id))
        .map(r => ({ id: r.id, name: r.name, line: r.line || '', public_text: r.public_text || '',
          role: kind === 'cast' ? (r.role || '') : undefined, kind: kind !== 'cast' ? (r.kind || '') : undefined,
          faction: kind === 'cast' && r.faction_id ? (db.prepare('SELECT name FROM setting_factions WHERE id = ?').get(r.faction_id)?.name || '') : undefined }));
    };
    const mine = db.prepare(`SELECT id, page_id, kind, content FROM world_proposals WHERE world_id = ? AND status = 'open' AND page_id LIKE ?`)
      .all(req.wid, `setting:${s.id}:%`).map(x => ({ id: x.id, page_id: x.page_id, kind: x.kind, title: W.parse(x.content).title }));
    res.json({ setting: s, factions: pick('faction'), cast: pick('cast'), places: pick('place'), waiting: mine, can: can(req.role) });
  } catch (err) { fail(res, err); }
});

// POST { kind: faction|cast|place, id?: number, name, public_text, message }
router.post('/:wid/settings/:sid/proposals', (req, res) => {
  try {
    if (Worlds.rank(req.role) < Worlds.rank('editor')) return res.status(403).json({ error: 'Editors, approvers and owners can propose changes.' });
    const s = worldSetting(req, res); if (!s) return;
    const b = req.body || {};
    if (!SET_KINDS[b.kind]) return res.status(400).json({ error: 'Choose a faction, NPC or place.' });
    const name = String(b.name || '').trim().slice(0, 120);
    const pub = String(b.public_text || '').replace(/\r\n/g, '\n').trim().slice(0, 4000);
    if (!name) return res.status(400).json({ error: 'It needs a name.' });
    let row = null;
    if (b.id) {
      row = nodeRow(s.id, b.kind, parseInt(b.id, 10));
      const all = Worlds.rank(req.role) >= Worlds.rank('approver');
      if (!row || (!all && !revealedIds(s.id, b.kind).has(row.id))) return res.status(404).json({ error: 'No such entry in this setting.' });
      if (row.name === name && (row.public_text || '') === pub) return res.status(400).json({ error: 'Nothing has changed.' });
    }
    const before = row ? nodeContent(s, b.kind, row) : null;
    const content = nodeContent(s, b.kind, row, { title: name, summary: pub, base: before ? { title: before.title, summary: before.summary } : null });
    if (!row) content.setting.id = null;
    const pageId = `setting:${s.id}:${b.kind}:${row ? row.id : 'new'}`;
    const info = db.prepare(`INSERT INTO world_proposals (world_id, page_id, kind, base_rev, author_id, message, content) VALUES (?, ?, ?, NULL, ?, ?, ?)`)
      .run(req.wid, pageId, row ? 'setting-edit' : 'setting-create', req.session.userId, String(b.message || '').slice(0, 300), JSON.stringify(content));
    Worlds.log(req.wid, req.session.userId, 'setting-proposed', { sid: s.id, setting: s.name, kind: b.kind, title: name, created: !row });
    res.status(201).json({ ok: true, proposal: Number(info.lastInsertRowid) });
  } catch (err) { fail(res, err); }
});

function applySettingProposal(x, content, userId) {
  const sp = content.setting || {};
  const k = SET_KINDS[sp.kind];
  const s = db.prepare('SELECT * FROM settings WHERE id = ? AND world_id = ?').get(sp.sid, x.world_id);
  if (!k || !s) throw Object.assign(new Error('gone'), { status: 409 });
  if (x.kind === 'setting-edit') {
    const row = nodeRow(s.id, sp.kind, sp.id);
    if (!row) throw Object.assign(new Error('gone'), { status: 409 });
    db.prepare(`UPDATE ${k.table} SET name = ?, public_text = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(content.title, content.summary || '', row.id);
    return row.id;
  }
  const info = db.prepare(`INSERT INTO ${k.table} (setting_id, name, public_text) VALUES (?, ?, ?)`).run(s.id, content.title, content.summary || '');
  return Number(info.lastInsertRowid);
}

function loadProposal(req, res) {
  const x = db.prepare('SELECT * FROM world_proposals WHERE id = ? AND world_id = ?').get(parseInt(req.params.id, 10), req.wid);
  if (!x || (!W.canSeeSecrets(req.role) && W.pageRow(req.wid, x.page_id)?.hidden)
    || (isSettingProp(x) && Worlds.rank(req.role) < Worlds.rank('editor'))) { res.status(404).json({ error: 'No such proposal.' }); return null; }
  return x;
}

router.get('/:wid/proposals/:id', (req, res) => {
  try {
    const x = loadProposal(req, res); if (!x) return;
    if (isSettingProp(x)) {
      const content = W.parse(x.content), sp = content.setting || {};
      const s = db.prepare('SELECT * FROM settings WHERE id = ?').get(sp.sid);
      const row = s && x.kind === 'setting-edit' ? nodeRow(s.id, sp.kind, sp.id) : null;
      const was = content.base ? { ...content, title: content.base.title, summary: content.base.summary } : null;
      const now = row ? nodeContent(s, sp.kind, row) : null;
      return res.json({ proposal: proposalBrief(x), content, was, now, can: can(req.role), mine: x.author_id === req.session.userId,
        stale: !!(now && was && (now.title !== was.title || now.summary !== was.summary)), gone: x.kind === 'setting-edit' && !row });
    }
    const p = x.kind === 'create' ? null : W.page(req.wid, x.page_id, 'owner');
    const baseRev = W.revRow(x.base_rev);
    const was = baseRev ? W.parse(baseRev.content) : (p?.base ? W.contentOf(p.base) : null);
    const now = p ? (p.head ? W.parse(p.head.content) : W.contentOf(p.base)) : null;
    // Editors never see or send the Storytellers-only section; approving keeps
    // the page's own, so show it that way rather than as removed
    let content = W.parse(x.content);
    if (content.secret === undefined && x.kind !== 'delete') content = { ...content, secret: (now || was)?.secret || '' };
    res.json({
      proposal: proposalBrief(x), content: strip(content, req.role),
      was: was ? strip(was, req.role) : null, now: now ? strip(now, req.role) : null,
      stale: x.kind !== 'create' && (x.base_rev || null) !== (p?.row?.head_rev || null),
      can: can(req.role), mine: x.author_id === req.session.userId,
    });
  } catch (err) { fail(res, err); }
});

router.post('/:wid/proposals/:id/approve', (req, res) => {
  try {
    if (!can(req.role).approve) return res.status(403).json({ error: 'Only approvers and owners can approve changes.' });
    const x = loadProposal(req, res); if (!x) return;
    if (x.status !== 'open') return res.status(409).json({ error: 'This proposal has already been decided.' });
    const note = String(req.body?.note || '').slice(0, 500);
    let content = W.parse(x.content);
    if (isSettingProp(x)) {
      if (req.body?.content) {
        const t = String(req.body.content.title || '').trim().slice(0, 120);
        if (!t) return res.status(400).json({ error: 'It needs a name.' });
        content = { ...content, title: t, summary: String(req.body.content.summary ?? content.summary).trim().slice(0, 4000) };
      }
      let nodeId;
      try { nodeId = db.transaction(() => {
        const id = applySettingProposal(x, content, req.session.userId);
        db.prepare(`UPDATE world_proposals SET status = 'approved', decided_by = ?, decided_at = CURRENT_TIMESTAMP, note = ?, content = ? WHERE id = ?`)
          .run(req.session.userId, note, JSON.stringify(content), x.id);
        return id;
      })(); } catch (e) { if (e.status === 409) return res.status(409).json({ error: 'That setting or entry is gone.' }); throw e; }
      const sp = content.setting;
      Worlds.log(req.wid, req.session.userId, 'setting-approved', { sid: sp.sid, setting: sp.name, kind: sp.kind, id: nodeId, title: content.title, created: x.kind === 'setting-create', author: userName(x.author_id) });
      return res.json({ ok: true, setting_id: sp.sid, kind: sp.kind, id: nodeId });
    }
    if (req.body?.content) {
      const s = W.sanitize({ ...req.body.content, type: content.type, line: content.line }, { isNew: x.kind === 'create' });
      if (s.error) return res.status(400).json({ error: s.error });
      content = s.content;
    }
    const msg = x.message || (x.kind === 'delete' ? 'Deleted' : 'Proposed change');
    const out = db.transaction(() => {
      let pid = x.page_id, rid;
      if (x.kind === 'create') {
        if (C.entries().byId.has(pid) || W.pageRow(req.wid, pid)) pid = W.newPageId(req.wid, content.type || 'article', content.title);
        rid = W.commit(req.wid, pid, W.withSecret(content, null), { author: x.author_id, kind: 'create', message: msg, proposalId: x.id });
      } else {
        const p = W.page(req.wid, pid, 'owner');
        if (!p || p.row?.deleted) throw Object.assign(new Error('gone'), { status: 409 });
        const prev = p.head ? W.parse(p.head.content) : W.contentOf(p.base);
        if (x.kind === 'delete') rid = W.commit(req.wid, pid, prev, { author: x.author_id, kind: 'delete', message: msg, proposalId: x.id, deleted: true });
        else rid = W.commit(req.wid, pid, W.withSecret(content, prev), { author: x.author_id, kind: 'edit', message: msg, proposalId: x.id });
      }
      db.prepare(`UPDATE world_proposals SET status = 'approved', decided_by = ?, decided_at = CURRENT_TIMESTAMP, note = ?, page_id = ? WHERE id = ?`)
        .run(req.session.userId, note, pid, x.id);
      return { pid, rid };
    })();
    Worlds.log(req.wid, req.session.userId, 'wiki-approved', { page: out.pid, title: content.title, proposal: x.id, kind: x.kind, author: userName(x.author_id) });
    res.json({ ok: true, page_id: out.pid, rev: out.rid });
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: 'That page has been deleted since this was proposed.' });
    fail(res, err);
  }
});

router.post('/:wid/proposals/:id/reject', (req, res) => {
  try {
    if (!can(req.role).approve) return res.status(403).json({ error: 'Only approvers and owners can turn down changes.' });
    const x = loadProposal(req, res); if (!x) return;
    if (x.status !== 'open') return res.status(409).json({ error: 'This proposal has already been decided.' });
    const note = String(req.body?.note || '').slice(0, 500);
    db.prepare(`UPDATE world_proposals SET status = 'rejected', decided_by = ?, decided_at = CURRENT_TIMESTAMP, note = ? WHERE id = ?`).run(req.session.userId, note, x.id);
    Worlds.log(req.wid, req.session.userId, 'wiki-rejected', { page: x.page_id, title: W.parse(x.content).title, proposal: x.id, author: userName(x.author_id), note });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/:wid/proposals/:id/withdraw', (req, res) => {
  try {
    const x = loadProposal(req, res); if (!x) return;
    if (x.author_id !== req.session.userId) return res.status(403).json({ error: 'Only whoever proposed it can withdraw it.' });
    if (x.status !== 'open') return res.status(409).json({ error: 'This proposal has already been decided.' });
    db.prepare(`UPDATE world_proposals SET status = 'withdrawn', decided_at = CURRENT_TIMESTAMP WHERE id = ?`).run(x.id);
    Worlds.log(req.wid, req.session.userId, 'wiki-withdrawn', { page: x.page_id, title: W.parse(x.content).title, proposal: x.id });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

module.exports = router;
