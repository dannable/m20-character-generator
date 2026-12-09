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
const openCount = wid => db.prepare(`SELECT COUNT(*) n FROM world_proposals WHERE world_id = ? AND status = 'open'`).get(wid).n;
const strip = (c, role) => W.canSeeSecrets(role) ? c : { ...c, secret: undefined };

// What this world's pages change in the rules (merits, flaws, Backgrounds, rotes, wonders)
router.get('/:wid/rules', (req, res) => {
  try { res.json(require('../world-rules').forWorld(req.wid)); } catch (err) { fail(res, err); }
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
      open_proposals: openCount(req.wid),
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
    const visible = rows.filter(x => W.canSeeSecrets(req.role) || !W.pageRow(req.wid, x.page_id)?.hidden);
    res.json({ proposals: visible.map(proposalBrief), can: can(req.role) });
  } catch (err) { fail(res, err); }
});

function loadProposal(req, res) {
  const x = db.prepare('SELECT * FROM world_proposals WHERE id = ? AND world_id = ?').get(parseInt(req.params.id, 10), req.wid);
  if (!x || (!W.canSeeSecrets(req.role) && W.pageRow(req.wid, x.page_id)?.hidden)) { res.status(404).json({ error: 'No such proposal.' }); return null; }
  return x;
}

router.get('/:wid/proposals/:id', (req, res) => {
  try {
    const x = loadProposal(req, res); if (!x) return;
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
