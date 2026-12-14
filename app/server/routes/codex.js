// /api/codex: the baseline encyclopedia (WORLDS-PLAN-2026-12-07, phase 2).
//   GET /meta          types, lines, books and whether you can read book text
//   GET /search        ?q= &type= &line= &tags=a,b &book= &can={sphere:rating} &fallen=1 &limit= &offset=
//   GET /entry/:id     one entry, its related entries, and its book text for
//                      Awakened and admin accounts
// Book text comes from DATA_DIR/book-text.json (tools/import-book-text.js on
// the server); it is never in the repository.
const express = require('express');
const fs = require('fs');
const path = require('path');
const C = require('../codex');

const router = express.Router();
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data');
const BOOK_TEXT = path.join(DATA_DIR, 'book-text.json');
const mayReadBooks = req => ['admin', 'awakened'].includes(req.session?.role);

// Loaded on first use and again whenever the file changes
let bookText = { mtime: 0, entries: {} };
function bookTextFor(id) {
  try {
    const st = fs.statSync(BOOK_TEXT);
    if (st.mtimeMs !== bookText.mtime) {
      const data = JSON.parse(fs.readFileSync(BOOK_TEXT, 'utf8'));
      bookText = { mtime: st.mtimeMs, entries: data.entries || {} };
    }
  } catch { bookText = { mtime: 0, entries: {} }; }
  return bookText.entries[id] || null;
}
const hasBookText = id => !!bookTextFor(id);

const bookTitle = b => C.BOOKS[b]?.title || b;
// The entry's references, plus where its book text was actually found
// (a citation, so everyone sees it, not only those who can read the text)
const refsOut = (refs, id) => {
  const out = (refs || []).map(r => ({ ...r, title: bookTitle(r.book) }));
  const bt = id && bookTextFor(id);
  if (bt && bt.book && !out.some(r => r.book === bt.book && (!bt.page || +r.page === +bt.page))) out.unshift({ book: bt.book, page: bt.page, title: bookTitle(bt.book) });
  return out;
};
// Drop the heading the book text starts with ("Lucky (3 pt. Merit)")
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function bodyOf(text, title) {
  const parts = String(text || '').split(/\n{2,}/);
  const first = parts[0] || '', t = norm(title);
  if (parts.length > 1 && first.length < 90 && t && norm(first).startsWith(t.slice(0, Math.min(t.length, 12)))) parts.shift();
  return parts.join('\n\n');
}

// Does a character with these Sphere ratings ({ forces: 3, … }) meet a
// rote's requirements? Every required group needs one alternative met.
function castable(e, spheres) {
  const req = e.sphere_req;
  const have = s => +spheres[String(s || '').toLowerCase()] || 0;
  if (Array.isArray(req) && req.length) {
    return req.filter(g => g.required !== false).every(g => (g.alternatives || []).some(a => have(a.sphere) >= (+a.min || 0)));
  }
  const mins = e.tags.filter(t => t.startsWith('sphere:')).map(t => t.slice(7));
  return mins.every(s => have(s) >= 1);
}
const isNephandi = e => e.tags.includes('nephandi') || e.tags.includes('faction:nephandi') || e.tags.includes('chapter:and-all-the-powers-of-hell');

function brief(e) {
  const s = e.summary || e.text || '';
  return { id: e.id, type: e.type, title: e.title, line: e.line, group: e.group,
    summary: s.length > 220 ? s.slice(0, 210).replace(/\s+\S*$/, '') + '…' : s,
    refs: refsOut(e.refs, e.id).slice(0, 2), ...(e.world ? { world: e.world } : {}) };
}

router.get('/meta', (req, res) => {
  try {
    const { list, version } = C.entries();
    const count = (f) => list.reduce((m, e) => { const k = f(e); if (k) m[k] = (m[k] || 0) + 1; return m; }, {});
    const books = count(e => e.refs[0]?.book);
    res.json({
      version,
      total: list.length,
      types: Object.entries(C.TYPES).map(([id, t]) => ({ id, ...t, count: list.filter(e => e.type === id).length })).filter(t => t.count),
      lines: count(e => e.line),
      books: Object.entries(books).sort((a, b) => b[1] - a[1]).map(([book, n]) => ({ book, title: bookTitle(book), count: n })),
      book_text: mayReadBooks(req),
    });
  } catch (err) { fail(res, err); }
});

// Free text plus "key:value" tokens in q, e.g. "sphere:forces fire"
function parseQuery(q) {
  const tags = [], words = [];
  for (const tok of String(q || '').toLowerCase().match(/"[^"]+"|\S+/g) || []) {
    const t = tok.replace(/^"|"$/g, '');
    const m = t.match(/^([a-z-]+):(.+)$/);
    if (m) tags.push(`${m[1]}:${C.slug(m[2])}`);
    else words.push(t);
  }
  return { tags, words };
}

// Search any list of entries (the baseline, or a world's pages over it)
function runSearch(list, query) {
    const { tags: qTags, words } = parseQuery(query.q);
    const tags = [...qTags, ...String(query.tags || '').split(',').map(s => s.trim()).filter(Boolean)];
    const type = String(query.type || ''), line = String(query.line || ''), book = String(query.book || '');
    let can = null;
    if (query.can) { try { can = JSON.parse(query.can); } catch { can = null; } }
    const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 40));
    const offset = Math.max(0, parseInt(query.offset, 10) || 0);

    // Everything but the facet being counted narrows the facet counts
    const matchesWords = e => {
      if (!words.length) return 0;
      const title = e.title.toLowerCase(), aka = (e.aka || []).join(' ').toLowerCase();
      const body = `${e.summary} ${e.text} ${e.group || ''}`.toLowerCase();
      const levels = (e.levels || []).map(l => l.label).join(' ').toLowerCase();   // a Discipline's powers, a Sphere's ranks
      let score = 0;
      for (const w of words) {
        if (title === w) score += 100;
        else if (title.startsWith(w)) score += 40;
        else if (title.includes(w) || aka.includes(w)) score += 20;
        else if (levels.includes(w)) score += 10;
        else if (body.includes(w)) score += 3;
        else return -1;
      }
      return score;
    };
    const base = list.map(e => ({ e, s: matchesWords(e) })).filter(x => x.s >= 0)
      .filter(({ e }) => tags.every(t => e.tags.includes(t)))
      .filter(({ e }) => !book || e.refs.some(r => r.book === book))
      .filter(({ e }) => !can || (e.type === 'rote' && castable(e, can)));
    const byType = base.filter(({ e }) => !line || e.line === line);
    const byLine = base.filter(({ e }) => !type || e.type === type);
    const hits = byType.filter(({ e }) => !type || e.type === type);
    const facet = (rows, f) => rows.reduce((m, { e }) => { const k = f(e); if (k) m[k] = (m[k] || 0) + 1; return m; }, {});
    // Tag facets among the hits, minus the ones every hit shares
    const tagCount = {};
    for (const { e } of hits) for (const t of e.tags) if (!t.startsWith('type:') && !t.startsWith('line:')) tagCount[t] = (tagCount[t] || 0) + 1;
    const tagFacets = Object.entries(tagCount).filter(([t, n]) => n < hits.length || tags.includes(t))
      .sort((a, b) => b[1] - a[1]).slice(0, 60).map(([tag, count]) => ({ tag, count }));

    const fallen = query.fallen === '1';
    hits.sort((a, b) => (b.s - a.s)
      || (!fallen && (isNephandi(a.e) - isNephandi(b.e)))
      || a.e.title.localeCompare(b.e.title));
    return ({
      total: hits.length, offset, limit,
      results: hits.slice(offset, offset + limit).map(({ e }) => brief(e)),
      facets: { type: facet(byType, e => e.type), line: facet(byLine, e => e.line), tags: tagFacets },
      tags,
    });
}

router.get('/search', (req, res) => {
  try { res.json(runSearch(C.entries().list, req.query)); }
  catch (err) { fail(res, err); }
});

// Titles of the entries trait names on the sheet and in the creator can
// link to: [id, title, type, line, aka[]]. Cached by the client per version.
const LINKABLE = new Set(['attribute', 'ability', 'background', 'sphere', 'virtue', 'merit', 'flaw', 'archetype', 'essence',
  'paradigm', 'practice', 'instrument', 'tenet', 'rote', 'wonder', 'numina', 'path', 'qlipha', 'heresy', 'origin', 'pact',
  'clan', 'discipline', 'bloodpath', 'ritual', 'morality', 'sect', 'title', 'derangement', 'term']);
let titlesCache = null;
router.get('/titles', (req, res) => {
  try {
    const { list, version } = C.entries();
    if (!titlesCache || titlesCache.version !== version) {
      titlesCache = { version, items: list.filter(e => LINKABLE.has(e.type)).map(e => [e.id, e.title, e.type, e.line || '', e.aka || []]) };
    }
    res.set('Cache-Control', 'private, max-age=3600');
    res.json(titlesCache);
  } catch (err) { fail(res, err); }
});

router.get('/entry/:id', (req, res) => {
  try {
    const { byId } = C.entries();
    const e = byId.get(req.params.id);
    if (!e) return res.status(404).json({ error: 'No such entry.' });
    const bt = bookTextFor(e.id);
    const { sphere_req, ...rest } = e;
    res.json({
      ...rest,
      refs: refsOut(e.refs, e.id),
      type_label: C.TYPES[e.type]?.label || e.type,
      related: e.related.map(id => byId.get(id)).filter(Boolean).map(brief),
      book_text: bt ? (mayReadBooks(req) ? { book: bt.book, title: bookTitle(bt.book), page: bt.page, text: bodyOf(bt.text, e.title) } : { locked: true }) : null,
    });
  } catch (err) { fail(res, err); }
});

module.exports = router;
module.exports.castable = castable;
module.exports.hasBookText = hasBookText;
Object.assign(module.exports, { runSearch, brief, refsOut, bodyOf, bookTextFor, bookTitle, mayReadBooks, LINKABLE });
