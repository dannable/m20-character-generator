// The chronicle map (CABALS-PLAN-2026-12-11, phase 2): a chronicle's own view
// of one of its settings' Web. It shows what the chronicle uses (its player
// characters and cabals, and the places, NPCs and threads its scenes use),
// plus what its Storytellers bring in, less what they leave out. Positions
// are its own; everything else is the setting's, and edits change the setting.
const db = require('./db');
const Cabals = require('./cabals');
const Web = require('./setting-web');

const ids = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter(Number.isInteger) : []; } catch { return []; } };

// What the chronicle uses in this setting: { 'kind:id': [why, …] }
function used(c, sid) {
  const why = {};
  const add = (k, w) => { (why[k] = why[k] || []); if (!why[k].includes(w) && why[k].length < 6) why[k].push(w); };
  if (c.setting_id === sid) {
    for (const p of db.prepare('SELECT id FROM characters WHERE chronicle_id = ? AND COALESCE(is_npc, 0) = 0').all(c.id)) add('pc:' + p.id, 'A player character in this chronicle');
  }
  for (const cb of Cabals.ofChronicle(c.id)) add('cabal:' + cb.id, 'A cabal in this chronicle');
  const scenes = db.prepare(`SELECT sc.title, sc.place_id, sc.cast_ids, sc.thread_ids, s.title story FROM scenes sc
      JOIN chapters ch ON ch.id = sc.chapter_id JOIN stories s ON s.id = ch.story_id
      WHERE s.chronicle_id = ? AND COALESCE(sc.setting_id, ch.setting_id, s.setting_id, ?) = ? ORDER BY s.sort, ch.sort, sc.sort`).all(c.id, c.setting_id || 0, sid);
  for (const sc of scenes) {
    const w = `In “${sc.title}” (${sc.story})`;
    if (sc.place_id) add('place:' + sc.place_id, w);
    for (const id of ids(sc.cast_ids)) add('cast:' + id, w);
    for (const id of ids(sc.thread_ids)) add('thread:' + id, w);
  }
  return why;
}

function view(c, sid) {
  const picks = db.prepare('SELECT node_kind kind, node_id id, shown FROM chronicle_map_nodes WHERE chronicle_id = ? AND setting_id = ?').all(c.id, sid);
  return {
    chronicle: { id: c.id, name: c.name },
    setting_id: sid,
    used: used(c, sid),
    shown: picks.filter(p => p.shown).map(p => p.kind + ':' + p.id),
    hidden: picks.filter(p => !p.shown).map(p => p.kind + ':' + p.id),
    layout: db.prepare('SELECT node_kind kind, node_id id, x, y, pinned, w, h FROM chronicle_map_layout WHERE chronicle_id = ? AND setting_id = ?').all(c.id, sid),
  };
}

// { kind, id, shown: true | false | null } — null goes back to automatic
function pick(c, sid, b) {
  const node = Web.sanitizeNode(b, [...Web.NODE_KINDS, 'cabal']);
  if (!node) return { error: 'Which node?' };
  if (b.shown === null || b.shown === undefined) db.prepare('DELETE FROM chronicle_map_nodes WHERE chronicle_id = ? AND setting_id = ? AND node_kind = ? AND node_id = ?').run(c.id, sid, node.kind, node.id);
  else db.prepare(`INSERT INTO chronicle_map_nodes (chronicle_id, setting_id, node_kind, node_id, shown) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(chronicle_id, setting_id, node_kind, node_id) DO UPDATE SET shown = excluded.shown`).run(c.id, sid, node.kind, node.id, b.shown ? 1 : 0);
  return {};
}

function place(c, sid, body) {
  const r = Web.sanitizeLayout(body);
  if (!r.ok) return { error: r.error };
  const up = db.prepare(`INSERT INTO chronicle_map_layout (chronicle_id, setting_id, node_kind, node_id, x, y, pinned, w, h) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 0), COALESCE(?, 0))
    ON CONFLICT(chronicle_id, setting_id, node_kind, node_id) DO UPDATE SET x = excluded.x, y = excluded.y, pinned = excluded.pinned,
      w = COALESCE(?, chronicle_map_layout.w), h = COALESCE(?, chronicle_map_layout.h)`);
  db.transaction(() => { for (const n of r.value.filter(n => !n.homeOnly)) up.run(c.id, sid, n.kind, n.id, n.x, n.y, n.pinned, n.w, n.h, n.w, n.h); })();
  return {};
}

// What story text may link to ([[@kind:id|Name]]): the chronicle's settings'
// factions, NPCs, places and threads, its player characters and its cabals
function targets(c, settings) {
  const out = [];
  const sname = new Map(settings.map(s => [s.id, s.name]));
  const q = (t, kind) => {
    for (const s of settings) for (const r of db.prepare(`SELECT id, name FROM ${t} WHERE setting_id = ? ORDER BY name COLLATE NOCASE`).all(s.id))
      out.push({ key: `${kind}:${r.id}`, kind, name: r.name, setting_id: s.id, setting: sname.get(s.id) });
  };
  q('setting_factions', 'faction'); q('setting_cast', 'cast'); q('setting_places', 'place'); q('setting_threads', 'thread');
  for (const p of db.prepare('SELECT id, name FROM characters WHERE chronicle_id = ? AND COALESCE(is_npc, 0) = 0 ORDER BY name COLLATE NOCASE').all(c.id))
    out.push({ key: `pc:${p.id}`, kind: 'pc', name: p.name, setting_id: c.setting_id || null, setting: sname.get(c.setting_id) || '' });
  for (const cb of Cabals.ofChronicle(c.id)) out.push({ key: `cabal:${cb.id}`, kind: 'cabal', name: cb.name, setting_id: c.setting_id || null, setting: sname.get(c.setting_id) || '' });
  return out;
}

module.exports = { used, view, pick, place, targets };
