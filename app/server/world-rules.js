// Rules from a world's encyclopedia (WORLDS-PLAN-2026-12-07, phase 5).
//
// A world's pages for merits, flaws, Backgrounds, rotes and wonders feed the
// creator, Free Edit, Advancement and the sheet for characters in its
// chronicles:
//   - a changed book entry overrides the book's cost, category, maximum or
//     description (characters keep what they already paid: their sheets
//     store the cost they paid);
//   - a deleted book entry is no longer offered;
//   - a page the world added is offered like the book's own.
// Hidden pages never feed the rules (they are for Storytellers only), and
// proposals count only once approved.
//
// When a chronicle comes into a world its own custom content (house-rule
// merits, flaws and Backgrounds, and its custom rotes, Backgrounds, merits,
// flaws and wonders) is copied in as pages, keeping the ids characters
// already hold. While a chronicle is in a world the world's pages take over
// from that content; its own rows are kept, and come back if it leaves.
const db = require('./db');
const C = require('./codex');
const Wiki = require('./wiki');
const Worlds = require('./worlds');

const TYPES = ['merit', 'flaw', 'background', 'rote', 'wonder'];
const CATEGORIES = ['Physical', 'Social', 'Mental', 'Supernatural'];
const SPHERES = ['correspondence', 'entropy', 'forces', 'life', 'matter', 'mind', 'prime', 'spirit', 'time', 'data', 'dimensional science', 'primal utility'];

const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
function stat(c, ...names) {
  const want = names.map(n => n.toLowerCase());
  const hit = (c.stats || []).find(([k]) => want.includes(String(k).trim().toLowerCase()));
  return hit ? String(hit[1]).trim() : '';
}
const intOf = (s, d, max = 10) => { const m = String(s || '').match(/\d+/); return m ? Math.max(1, Math.min(max, +m[0])) : d; };
const Wonders = require('./wonders');
const WonderRules = require('../public/js/wonder-rules.js');
const describe = c => c.summary || String(c.body || '').split(/\n\s*\n/)[0].replace(/[#*_`>]/g, '').trim().slice(0, 600);
const ruleId = pid => 'w_' + pid.replace(/[^a-z0-9]+/gi, '_').toLowerCase();

// "Forces 2, Prime 1" or "Forces ••, Prime •" → { forces: 2, prime: 1 }
function spheresOf(text) {
  const out = {};
  for (const part of String(text || '').split(/[,;]|\band\b/i)) {
    const m = part.trim().toLowerCase().match(/^([a-z ]+?)\s*(\d|•+)/);
    if (!m) continue;
    const name = m[1].trim(); const n = /\d/.test(m[2]) ? +m[2] : m[2].length;
    if (SPHERES.includes(name) && n >= 1 && n <= 5) out[name] = Math.max(out[name] || 0, n);
  }
  return out;
}
const spheresText = sp => Object.entries(sp || {}).filter(([, v]) => v > 0)
  .map(([k, v]) => `${k.charAt(0).toUpperCase()}${k.slice(1)} ${v}`).join(', ');

// One page as the item the creator and sheet use
function itemOf(type, c, id, base) {
  const name = c.title;
  const description = describe(c);
  if (type === 'merit' || type === 'flaw') {
    const cat = stat(c, 'Category');
    return { id, name, cost: stat(c, 'Cost', 'Points') || (base ? '' : '1'), description,
      category: CATEGORIES.find(x => x.toLowerCase() === cat.toLowerCase()) || (base ? '' : 'Social'),
      repeatable: /^(yes|true|repeatable)$/i.test(stat(c, 'Repeatable')) };
  }
  if (type === 'background') return { id, name, description, max: intOf(stat(c, 'Maximum', 'Max', 'Max dots'), 5) };
  if (type === 'wonder') return { id, name, description, level: intOf(stat(c, 'Background cost', 'Rating', 'Level', 'Cost'), 1, WonderRules.LIMITS.maxPoints), design: WonderRules.fromStats(c.stats) };
  return { id, name, description, spheres: spheresOf(stat(c, 'Spheres', 'Sphere')), source: stat(c, 'Source') };
}

// Everything a world's pages say about the rules. Cached until a page changes.
const cache = new Map();
function forWorld(wid) {
  if (!wid) return null;
  const w = db.prepare('SELECT id, name FROM worlds WHERE id = ?').get(wid);
  if (!w) return null;
  const base = C.entries();
  const stamp = db.prepare('SELECT COALESCE(MAX(id), 0) m FROM world_revisions WHERE world_id = ?').get(wid).m;
  const hit = cache.get(wid);
  if (hit && hit.stamp === stamp && hit.version === base.version && hit.name === w.name) return hit.out;
  const out = { world: { id: w.id, name: w.name } };
  for (const t of TYPES) out[t] = { changed: {}, removed: [], added: [] };
  const rows = db.prepare(`SELECT p.page_id, p.type, p.deleted, p.rule_id, r.content FROM world_pages p
    LEFT JOIN world_revisions r ON r.id = p.head_rev
    WHERE p.world_id = ? AND p.hidden = 0 AND p.type IN (${TYPES.map(() => '?').join(',')})`).all(wid, ...TYPES);
  const byPage = new Map();
  for (const r of rows) {
    const b = base.byId.get(r.page_id);
    const c = parse(r.content);
    // Book entries are matched by their data id (merits, flaws, Backgrounds) or name (wonders, rotes)
    const key = b ? (r.type === 'wonder' || r.type === 'rote' ? b.title : (b.src || b.title)) : null;
    if (r.deleted) { if (key) out[r.type].removed.push(key); continue; }
    const item = itemOf(r.type, c, b ? key : (r.rule_id || ruleId(r.page_id)), b);
    item.page = r.page_id;
    if (b) out[r.type].changed[key] = item; else { out[r.type].added.push(item); byPage.set(r.page_id, item); }
  }
  // Ids characters already hold for content that merged into an existing page
  out.aliases = {};
  for (const a of db.prepare('SELECT rule_id, page_id FROM world_rule_aliases WHERE world_id = ?').all(wid)) {
    const b = base.byId.get(a.page_id);
    const id = byPage.get(a.page_id)?.id || (b && !out[b.type]?.removed.includes(b.src || b.title) ? (b.src || b.title) : null);
    if (id && id !== a.rule_id) out.aliases[a.rule_id] = id;
  }
  cache.set(wid, { stamp, version: base.version, name: w.name, out });
  return out;
}
const forChronicle = cid => {
  const c = cid ? db.prepare('SELECT world_id FROM chronicles WHERE id = ?').get(cid) : null;
  return c && c.world_id ? forWorld(c.world_id) : null;
};

// Items for the Grimoire / wonder and rote pickers, in the shape of a
// chronicle's custom content
function asCustomContent(wid) {
  const r = forWorld(wid);
  if (!r) return null;
  return {
    id: `world-${wid}`, name: r.world.name, world_id: wid,
    merits_flaws: [...r.merit.added.map(m => ({ ...m, kind: 'merit' })), ...r.flaw.added.map(f => ({ ...f, kind: 'flaw' }))],
    rotes: r.rote.added.map(x => ({ id: x.id, name: x.name, description: x.description, spheres: JSON.stringify(x.spheres), source: x.source || r.world.name })),
    backgrounds: r.background.added.map(b => ({ id: b.id, name: b.name, description: b.description, max_dots: b.max })),
    wonders: r.wonder.added.map(x => ({ id: x.id, name: x.name, description: x.description, level: x.level, design: x.design })),
  };
}

// ── Copying a chronicle's own content in ──
function importChronicle(wid, cid, authorId) {
  const chron = db.prepare('SELECT id, name, user_id, rules FROM chronicles WHERE id = ?').get(cid);
  if (!chron || !wid) return { added: [], merged: 0 };
  const rules = parse(chron.rules);
  const items = [];
  const push = (type, ruleIdKey, c) => c.title && items.push({ type, rule_id: ruleIdKey, content: { title: String(c.title).slice(0, 120), summary: c.summary || '', body: '', tags: [], stats: c.stats.filter(s => s[1] !== '' && s[1] != null).map(([k, v]) => [k, String(v)]), levels: [], secret: '' } });
  for (const [kind, list] of [['merit', rules.customMerits], ['flaw', rules.customFlaws]]) {
    for (const m of list || []) push(kind, m.id ? String(m.id) : null, { title: m.name, summary: m.description, stats: [['Cost', m.cost || 1], ['Category', m.category || 'Social']] });
  }
  for (const b of rules.customBackgrounds || []) push('background', b.id ? String(b.id) : null, { title: b.name, summary: b.description, stats: [['Maximum', b.max || 5]] });
  const q = t => db.prepare(`SELECT * FROM ${t} WHERE chronicle_id = ? ORDER BY id`).all(cid);
  for (const m of q('chronicle_custom_merits_flaws')) push(m.kind === 'flaw' ? 'flaw' : 'merit', null, { title: m.name, summary: m.description, stats: [['Cost', m.cost], ['Category', m.category], ...(m.repeatable ? [['Repeatable', 'Yes']] : [])] });
  for (const r of q('chronicle_custom_rotes')) push('rote', null, { title: r.name, summary: r.description, stats: [['Spheres', spheresText(parse(r.spheres))], ['Source', r.source]] });
  for (const b of q('chronicle_custom_backgrounds')) push('background', null, { title: b.name, summary: b.description, stats: [['Maximum', b.max_dots]] });
  for (const w of q('chronicle_custom_wonders')) push('wonder', null, { title: w.name, summary: w.description, stats: Wonders.stats(w) });

  const base = C.entries();
  // A chronicle's house rules are Mage rules: a name shared with another line's entry (V20's Lucky) means the M20 one, listed first
  const bookTitle = new Map();
  for (const e of base.list) if (TYPES.includes(e.type) && e.line !== 'vampire') { const k = `${e.type}|${e.title.toLowerCase()}`; if (!bookTitle.has(k)) bookTitle.set(k, e.id); }
  const added = []; let merged = 0;
  const author = authorId || chron.user_id;
  db.transaction(() => {
    for (const it of items) {
      const key = `${it.type}|${it.content.title.toLowerCase()}`;
      // Same name as one of the world's pages, or a book entry: keep that one,
      // and let the chronicle's id point at it
      const existing = db.prepare(`SELECT page_id FROM world_pages WHERE world_id = ? AND type = ? AND lower(title) = ? AND deleted = 0`)
        .get(wid, it.type, it.content.title.toLowerCase());
      const target = existing?.page_id || bookTitle.get(key);
      if (target) {
        if (it.rule_id) db.prepare('INSERT OR IGNORE INTO world_rule_aliases (world_id, rule_id, page_id) VALUES (?, ?, ?)').run(wid, it.rule_id, target);
        merged++; continue;
      }
      const pid = Wiki.newPageId(wid, it.type, it.content.title);
      Wiki.commit(wid, pid, { ...it.content, type: it.type, line: it.type === 'rote' || it.type === 'wonder' ? 'mage' : '' },
        { author, kind: 'import', message: `Copied in from ${chron.name}` });
      if (it.rule_id) db.prepare('UPDATE world_pages SET rule_id = ? WHERE world_id = ? AND page_id = ?').run(it.rule_id, wid, pid);
      added.push({ page: pid, title: it.content.title, type: it.type });
    }
    db.prepare('INSERT OR REPLACE INTO world_imports (world_id, chronicle_id) VALUES (?, ?)').run(wid, cid);
    if (added.length) Worlds.log(wid, author, 'wiki-imported', { chronicle: chron.name, count: added.length, titles: added.slice(0, 8).map(a => a.title) });
  })();
  cache.delete(wid);
  return { added, merged };
}

// Chronicles that came into a world before this existed
function backfill() {
  const rows = db.prepare(`SELECT c.id, c.world_id, c.user_id FROM chronicles c
    WHERE c.world_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM world_imports i WHERE i.world_id = c.world_id AND i.chronicle_id = c.id)`).all();
  for (const r of rows) { try { importChronicle(r.world_id, r.id, r.user_id); } catch (e) { console.error('world import', r.id, e.message); } }
  return rows.length;
}

module.exports = { TYPES, forWorld, forChronicle, asCustomContent, importChronicle, backfill, spheresOf, itemOf, _cache: cache };
