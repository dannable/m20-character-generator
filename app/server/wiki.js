// Each world's own encyclopedia (WORLDS-PLAN-2026-12-07, phase 4).
//
// A world keeps only the pages it has changed or added (world_pages); every
// change is a revision (world_revisions) holding the whole page after it.
// Pages a world hasn't touched follow the baseline (server/codex.js).
// Editors' changes wait as proposals (world_proposals) until an approver
// decides. Approvers and owners see each page's "Storytellers only" section
// and hidden pages; participants and editors never get them.
const crypto = require('crypto');
const db = require('./db');
const C = require('./codex');
const Worlds = require('./worlds');

const MAY_SEE_SECRETS = 'approver';
const canSeeSecrets = role => Worlds.rank(role) >= Worlds.rank(MAY_SEE_SECRETS);

const LINES = ['mage', 'sorcerer', 'mortal', 'vampire', 'werewolf', 'wraith', 'changeling', 'hunter', 'all'];
const NEW_TYPES = Object.keys(C.TYPES);

// ── Page content ──
// { title, summary, body, tags[], stats[[k,v]], levels[{label,text}], secret, type?, line? }
function contentOf(e) {
  return {
    title: e.title, summary: e.summary || '', body: e.text || '',
    tags: (e.tags || []).filter(t => !t.startsWith('type:') && !t.startsWith('line:')),
    stats: (e.stats || []).map(([k, v]) => [String(k), String(v)]),
    levels: (e.levels || []).map(l => ({ label: String(l.label || ''), text: String(l.text || '') })),
    secret: '',
  };
}
const hashOf = c => crypto.createHash('sha1').update(JSON.stringify([c.title, c.summary, c.body, c.tags, c.stats, c.levels])).digest('hex').slice(0, 16);
const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

const str = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').slice(0, max);
function cleanTag(t) {
  t = String(t || '').trim().toLowerCase();
  const m = t.match(/^([a-z][a-z-]{0,30}):(.+)$/);
  return m ? `${m[1]}:${C.slug(m[2])}` : C.slug(t);
}

// Check and tidy content from a client. Returns { content } or { error }.
function sanitize(input, { isNew = false } = {}) {
  const c = input && typeof input === 'object' ? input : {};
  const title = str(c.title, 120).trim();
  if (!title) return { error: 'A page needs a title.' };
  const out = {
    title,
    summary: str(c.summary, 2000).trim(),
    body: str(c.body, 40000).trim(),
    tags: [...new Set((Array.isArray(c.tags) ? c.tags : String(c.tags || '').split(',')).map(cleanTag).filter(t => t && t !== 'x'))]
      .filter(t => !t.startsWith('type:') && !t.startsWith('line:')).slice(0, 30),
    stats: (Array.isArray(c.stats) ? c.stats : []).slice(0, 30)
      .map(r => Array.isArray(r) ? [str(r[0], 60).trim(), str(r[1], 300).trim()] : null).filter(r => r && r[0] && r[1]),
    levels: (Array.isArray(c.levels) ? c.levels : []).slice(0, 12)
      .map(l => l && typeof l === 'object' ? { label: str(l.label, 40).trim(), text: str(l.text, 1500).trim() } : null).filter(l => l && l.text),
  };
  if (c.secret !== undefined) out.secret = str(c.secret, 20000).trim();
  if (isNew) {
    out.type = NEW_TYPES.includes(c.type) ? c.type : 'article';
    out.line = LINES.includes(c.line) ? c.line : '';
  }
  return { content: out };
}

// ── Reading ──
const pageRow = (wid, pid) => db.prepare('SELECT * FROM world_pages WHERE world_id = ? AND page_id = ?').get(wid, pid);
const revRow = id => id ? db.prepare('SELECT * FROM world_revisions WHERE id = ?').get(id) : null;

function entryFrom(pid, content, base, row) {
  const type = base?.type || content.type || 'article';
  const line = base?.line ?? content.line ?? '';
  return {
    id: pid, type, title: content.title, line, group: base?.group || '',
    tags: [`type:${type}`, ...(line ? [`line:${line}`] : []), ...(content.tags || [])],
    summary: content.summary || '', text: content.body || '',
    stats: content.stats || [], levels: content.levels || [],
    refs: base?.refs || [], related: base?.related || [], aka: base?.aka,
    sphere_req: base?.sphere_req,
    world: { edited: !!base, created: !base, hidden: !!row?.hidden },
  };
}

// The world's entries: the baseline with this world's pages laid over it.
// Cached per world until a page changes or the baseline does.
const cache = new Map();
function effective(wid, { secrets = false } = {}) {
  const base = C.entries();
  const stamp = db.prepare('SELECT COALESCE(MAX(id), 0) m FROM world_revisions WHERE world_id = ?').get(wid).m;
  const key = `${wid}:${secrets ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit && hit.stamp === stamp && hit.version === base.version) return hit;
  const rows = db.prepare(`SELECT p.*, r.content FROM world_pages p LEFT JOIN world_revisions r ON r.id = p.head_rev WHERE p.world_id = ?`).all(wid);
  const over = new Map(rows.map(r => [r.page_id, r]));
  const list = [];
  for (const e of base.list) {
    const r = over.get(e.id);
    if (!r) { list.push(e); continue; }
    if (r.deleted || (r.hidden && !secrets)) continue;
    list.push(entryFrom(e.id, parse(r.content), e, r));
  }
  for (const r of rows) {
    if (base.byId.has(r.page_id) || r.deleted || (r.hidden && !secrets)) continue;
    list.push(entryFrom(r.page_id, parse(r.content), null, r));
  }
  const out = { list, byId: new Map(list.map(e => [e.id, e])), stamp, version: base.version };
  cache.set(key, out);
  return out;
}

// One page, as its viewer may see it, with what's needed to edit it
function page(wid, pid, role) {
  const secrets = canSeeSecrets(role);
  const base = C.entries().byId.get(pid) || null;
  const row = pageRow(wid, pid);
  if (!base && !row) return null;
  if (row && row.hidden && !secrets) return null;
  if (row && row.deleted && !secrets) return null;
  const head = revRow(row?.head_rev);
  const content = head ? parse(head.content) : contentOf(base);
  const entry = entryFrom(pid, content, base, row);
  if (!row) entry.world = null;
  // Has the book's entry moved on since this world last took it?
  let bookChanged = null;
  if (base && head && head.base_hash) {
    const now = contentOf(base);
    if (hashOf(now) !== head.base_hash) bookChanged = { was: parse(head.base_snapshot), now };
  }
  return {
    entry, row, head, base, bookChanged,
    content: secrets ? content : { ...content, secret: undefined },
    secret: secrets ? (content.secret || '') : null,
  };
}

// ── Writing ──
// Record a revision and move the page's head to it.
function commit(wid, pid, content, { author, kind = 'edit', message = '', proposalId = null, hidden, deleted = false }) {
  const base = C.entries().byId.get(pid) || null;
  const row = pageRow(wid, pid);
  const snap = base ? contentOf(base) : null;
  const info = db.prepare(`INSERT INTO world_revisions (world_id, page_id, parent_id, author_id, kind, message, content, base_hash, base_snapshot, proposal_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(wid, pid, row?.head_rev || null, author, kind, str(message, 300),
    JSON.stringify(content), snap ? hashOf(snap) : null, snap ? JSON.stringify(snap) : null, proposalId);
  const rid = info.lastInsertRowid;
  const h = hidden === undefined ? (row?.hidden || 0) : (hidden ? 1 : 0);
  const type = base?.type || content.type || row?.type || 'article';
  db.prepare(`INSERT INTO world_pages (world_id, page_id, head_rev, deleted, hidden, title, type, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(world_id, page_id) DO UPDATE SET head_rev = excluded.head_rev, deleted = excluded.deleted, hidden = excluded.hidden,
      title = excluded.title, type = excluded.type, updated_at = CURRENT_TIMESTAMP`)
    .run(wid, pid, rid, deleted ? 1 : 0, h, content.title, type);
  return rid;
}

// A fresh id for a new page, unique in the baseline and in this world
function newPageId(wid, type, title) {
  const base = C.entries().byId;
  const stem = `${type}:${C.slug(title)}`;
  for (let i = 1; i < 500; i++) {
    const id = i === 1 ? stem : `${stem}-${i}`;
    if (!base.has(id) && !pageRow(wid, id)) return id;
  }
  return `${stem}-${Date.now()}`;
}

// Keep the Storytellers-only section when the incoming content has none
// (editors never see it, so their changes leave it as it was)
function withSecret(content, prev) {
  if (content.secret === undefined) return { ...content, secret: prev?.secret || '' };
  return content;
}

module.exports = { contentOf, hashOf, sanitize, parse, page, pageRow, revRow, effective, commit, newPageId, withSecret,
  canSeeSecrets, LINES, NEW_TYPES, _cache: cache };
