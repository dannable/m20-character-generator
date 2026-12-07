'use strict';
// Export a setting to one JSON file, and import such a file as a new setting
// (WEB-PLAN-2026-12-04.md, step 7a).
//
// What travels: the setting's own name, year, description, calendar and
// options; its factions, NPCs, places, threads, story links (with their
// history), faction standing, goals, calendar events, its own consequence
// table entries, the map layout and, if asked, the portraits.
// What stays behind: anything that belongs to a chronicle or a player (player
// characters, their Background ties, what has been revealed to whom, session
// prep), and the turn history and its dice. A tie to a player character is
// kept as a line in the other end's notes, naming the character.
//
// Import always makes a new setting owned by the importer. Every record goes
// through the same checks as the editor's own routes, and every id inside the
// file is mapped to the new rows; an id that points nowhere is dropped.
const fs = require('fs');
const db = require('./db');
const S = require('./setting');
const Web = require('./setting-web');
const Tables = require('../public/js/setting-tables');
const Portraits = require('./setting-portraits');

const FORMAT = 'm20-living-setting';
const VERSION = 1;
const MAX = { factions: 500, cast: 2000, places: 1000, threads: 1000, links: 3000, history: 20000, relations: 20000, goals: 2000, events: 3000, entries: 500, layout: 6000, portraits: 1500 };

const parse = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } };
const pick = (row, keys) => Object.fromEntries(keys.filter(k => row[k] !== undefined).map(k => [k, row[k]]));
const all = (t, sid, order = 'id') => db.prepare(`SELECT * FROM ${t} WHERE setting_id = ? ORDER BY ${order}`).all(sid);

// ── Export ───────────────────────────────────────────────────────────────────
function exportSetting(sid, { portraits = false } = {}) {
  const s = db.prepare('SELECT * FROM settings WHERE id = ?').get(sid);
  const factions = all('setting_factions', sid), cast = all('setting_cast', sid), places = all('setting_places', sid), threads = all('setting_threads', sid);
  const links = all('setting_links', sid);

  // Ties to player characters become notes on the other end
  const pcName = id => db.prepare('SELECT name FROM characters WHERE id = ?').get(id)?.name || 'a player character';
  const pcNotes = new Map();   // 'kind:id' → lines
  const addPcNote = (kind, id, line) => { const k = kind + ':' + id; if (!pcNotes.has(k)) pcNotes.set(k, []); pcNotes.get(k).push(line); };
  for (const l of links) {
    const aPc = l.a_kind === 'pc', bPc = l.b_kind === 'pc';
    if (aPc === bPc) continue;
    const t = Web.LINK_TYPES[l.type] || { from: l.type, to: l.type };
    const [kind, id, line] = aPc
      ? [l.b_kind, l.b_id, `${pcName(l.a_id)} ${t.from} them${l.label ? ` (${l.label})` : ''}.`]
      : [l.a_kind, l.a_id, `They ${t.from} ${pcName(l.b_id)}${l.label ? ` (${l.label})` : ''}.`];
    addPcNote(kind, id, line);
  }
  for (const t of db.prepare('SELECT * FROM character_ties WHERE setting_id = ?').all(sid)) {
    const line = `${pcName(t.character_id)} has them as ${t.background}${t.dots ? ` ${t.dots}` : ''}.`;
    if (t.cast_id) addPcNote('cast', t.cast_id, line); else if (t.faction_id) addPcNote('faction', t.faction_id, line); else if (t.place_id) addPcNote('place', t.place_id, line);
  }
  const withPc = (kind, r) => (pcNotes.has(kind + ':' + r.id) ? { pc_notes: pcNotes.get(kind + ':' + r.id) } : {});

  const keepLinks = links.filter(l => l.a_kind !== 'pc' && l.b_kind !== 'pc');
  const linkIds = new Set(keepLinks.map(l => l.id));
  const out = {
    format: FORMAT, version: VERSION, exported_at: new Date().toISOString(),
    setting: { ...pick(s, ['name', 'year', 'description', 'calendar_now', 'calendar_start']),
      calendar_rules: parse(s.calendar_rules, {}), setting_options: parse(s.setting_options, {}) },
    factions: factions.map(f => ({ ...pick(f, ['id', 'name', 'line', 'kind', 'template_id', 'parent_id', 'tier', 'stability', 'exposure', 'pc_standing', 'leader_cast_id',
      'description', 'public_text', 'notes', 'archived']), assets: parse(f.assets, {}), methods: parse(f.methods, {}), tags: Web.tagsOut(f.tags), ...withPc('faction', f) })),
    cast: cast.map(k => ({ ...pick(k, ['id', 'faction_id', 'name', 'line', 'role', 'status', 'disposition', 'stats', 'public_text', 'notes']), tags: Web.tagsOut(k.tags), ...withPc('cast', k) })),
    places: places.map(p => ({ ...pick(p, ['id', 'name', 'line', 'kind', 'rating', 'asset', 'controller_id', 'description', 'public_text', 'notes']),
      contested: parse(p.contested, []), tags: Web.tagsOut(p.tags), ...withPc('place', p) })),
    threads: threads.map(t => ({ ...pick(t, ['id', 'name', 'kind', 'status', 'description', 'public_text', 'notes', 'deadline']),
      deadline_shown: !!t.deadline_shown, steps: Web.stepsOut(t.steps), tags: Web.tagsOut(t.tags), ...withPc('thread', t) })),
    links: keepLinks.map(l => ({ ...pick(l, ['id', 'a_kind', 'a_id', 'b_kind', 'b_id', 'type', 'direction', 'strength', 'label', 'notes']), hidden: !!l.hidden, tags: Web.tagsOut(l.tags) })),
    link_history: all('setting_link_history', sid).filter(h => linkIds.has(h.link_id)).map(h => ({ ...pick(h, ['link_id', 'date', 'action', 'note']), change: parse(h.change, {}) })),
    relations: db.prepare('SELECT faction_a, faction_b, value, note FROM setting_relations WHERE setting_id = ?').all(sid),
    goals: all('setting_goals', sid).map(g => ({ ...pick(g, ['faction_id', 'title', 'description', 'public_text', 'kind', 'scope', 'target', 'progress', 'asset', 'method',
      'difficulty_mod', 'cadence_days', 'next_roll', 'deadline', 'status', 'target_faction_id', 'target_place_id', 'on_complete', 'on_fail', 'completed_on']),
      all_or_nothing: !!g.all_or_nothing, leverage: parse(g.leverage, []), participants: parse(g.participants, []) })),
    events: all('setting_events', sid).map(e => pick(e, ['date', 'end_date', 'repeat', 'kind', 'title', 'body', 'public_text', 'faction_id'])),
    table_entries: all('setting_table_entries', sid).map(e => ({ table: e.table_key, line: e.line, text: e.text, weight: e.weight,
      methods: parse(e.methods, []), level: e.level, effects: parse(e.effects, []) })),
    layout: db.prepare("SELECT node_kind kind, node_id id, x, y, pinned, w, h, scope, home FROM setting_layout WHERE setting_id = ? AND node_kind != 'pc'").all(sid).map(r => ({ ...r, pinned: !!r.pinned })),
  };
  if (portraits) {
    out.portraits = [];
    for (const p of Portraits.list(sid)) {
      if (p.kind === 'pc') continue;
      const r = Portraits.read(sid, p.kind, p.id);
      if (r) { try { out.portraits.push({ kind: p.kind, id: p.id, type: r.type, data: fs.readFileSync(r.path).toString('base64') }); } catch { /* a missing file is left out */ } }
    }
  }
  return out;
}

// ── Import ───────────────────────────────────────────────────────────────────
// Returns { ok: true, id, skipped } or { ok: false, error }
function importSetting(userId, data, { into = null } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'That is not a setting file.' };
  if (data.format !== FORMAT) return { ok: false, error: 'That is not a setting exported from this site.' };
  if (data.version !== VERSION) return { ok: false, error: `That file is from a newer version of the site (version ${data.version}).` };
  const list = (k) => Array.isArray(data[k]) ? data[k] : [];
  for (const [k, n] of Object.entries(MAX)) {
    const key = k === 'history' ? 'link_history' : k === 'entries' ? 'table_entries' : k;
    if (list(key).length > n) return { ok: false, error: `Too many ${key.replace('_', ' ')} (at most ${n}).` };
  }
  const st = S.sanitizeSetting({ name: data.setting?.name, year: data.setting?.year, description: data.setting?.description });
  if (!st.ok) return st;
  // A copy beside the original is told apart by its name
  const taken = into ? new Set() : new Set(db.prepare('SELECT name FROM settings WHERE user_id = ?').all(userId).map(r => r.name));
  if (taken.has(st.value.name)) {
    const stem = st.value.name.slice(0, S.SETTING_LIMITS.name - 16);
    let n = 1, name = `${stem} (imported)`;
    while (taken.has(name)) name = `${stem} (imported ${++n})`;
    st.value.name = name;
  }

  const skipped = [];
  const ins = (table, sid, v) => {
    const cols = ['setting_id', ...Object.keys(v)];
    return Number(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(sid, ...Object.values(v)).lastInsertRowid);
  };
  const withPcNotes = r => {
    const pcs = (Array.isArray(r.pc_notes) ? r.pc_notes : []).map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 20);
    if (!pcs.length) return r.notes;
    return `${r.notes ? r.notes + '\n\n' : ''}Player characters in the original setting:\n${pcs.map(x => '- ' + x).join('\n')}`;
  };

  let newId;
  const run = db.transaction(() => {
    const cal = S.sanitizeCalendarRules(data.setting?.calendar_rules || {});
    const opts = Tables.sanitizeOptions(data.setting?.setting_options || {});
    const date = d => (S.sanitizeDate(d) || '');
    if (into) {
      // Into an existing setting (a starter city, step 7d): it keeps its own
      // name, year, calendar and options; an empty description is filled
      newId = into;
      if (st.value.description) db.prepare(`UPDATE settings SET description = ? WHERE id = ? AND (description IS NULL OR description = '')`).run(st.value.description, into);
    } else newId = Number(db.prepare(`INSERT INTO settings (user_id, name, year, description, calendar_now, calendar_start, calendar_rules, setting_options)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, st.value.name, st.value.year || '', st.value.description || '',
      date(data.setting?.calendar_now), date(data.setting?.calendar_start), JSON.stringify(cal), JSON.stringify(opts)).lastInsertRowid);
    const sid = newId;
    const map = { faction: new Map(), cast: new Map(), place: new Map(), thread: new Map(), link: new Map() };
    const to = (kind, id) => (id == null ? null : map[kind].get(Number(id)) ?? null);

    // Factions first (parents and leaders later, once everything has an id)
    for (const f of list('factions')) {
      const r = S.sanitizeFaction({ ...f, notes: withPcNotes(f), parent_id: undefined, leader_cast_id: undefined });
      if (!r.ok) { skipped.push(`faction: ${r.error}`); continue; }
      delete r.value.parent_id; delete r.value.leader_cast_id;
      map.faction.set(Number(f.id), ins('setting_factions', sid, r.value));
    }
    for (const k of list('cast')) {
      const r = S.sanitizeCast({ ...k, notes: withPcNotes(k), faction_id: to('faction', k.faction_id), character_id: null });
      if (!r.ok) { skipped.push(`NPC: ${r.error}`); continue; }
      delete r.value.character_id;
      map.cast.set(Number(k.id), ins('setting_cast', sid, r.value));
    }
    for (const f of list('factions')) {
      const id = to('faction', f.id); if (!id) continue;
      const parent = to('faction', f.parent_id), leader = to('cast', f.leader_cast_id);
      if (parent && parent !== id) db.prepare('UPDATE setting_factions SET parent_id = ? WHERE id = ?').run(parent, id);
      if (leader) db.prepare('UPDATE setting_factions SET leader_cast_id = ? WHERE id = ?').run(leader, id);
    }
    for (const p of list('places')) {
      const contested = (Array.isArray(p.contested) ? p.contested : []).map(x => to('faction', x)).filter(Boolean);
      const r = S.sanitizePlace({ ...p, notes: withPcNotes(p), controller_id: to('faction', p.controller_id), contested });
      if (!r.ok) { skipped.push(`place: ${r.error}`); continue; }
      map.place.set(Number(p.id), ins('setting_places', sid, r.value));
    }
    for (const t of list('threads')) {
      const r = Web.sanitizeThread({ ...t, notes: withPcNotes(t) });
      if (!r.ok) { skipped.push(`thread: ${r.error}`); continue; }
      map.thread.set(Number(t.id), ins('setting_threads', sid, r.value));
    }
    for (const l of list('links')) {
      const a = { kind: l.a_kind, id: to(l.a_kind, l.a_id) }, b = { kind: l.b_kind, id: to(l.b_kind, l.b_id) };
      if (!map[l.a_kind] || !map[l.b_kind] || l.a_kind === 'link' || l.b_kind === 'link' || !a.id || !b.id) { skipped.push('link: an end is missing'); continue; }
      const r = Web.sanitizeLink({ ...l, a, b });
      if (!r.ok) { skipped.push(`link: ${r.error}`); continue; }
      map.link.set(Number(l.id), ins('setting_links', sid, r.value));
    }
    for (const h of list('link_history')) {
      const lid = to('link', h.link_id); if (!lid) continue;
      ins('setting_link_history', sid, { link_id: lid, date: date(h.date), action: String(h.action || 'edited').slice(0, 20),
        change: h.change && typeof h.change === 'object' && !Array.isArray(h.change) && JSON.stringify(h.change).length <= 4000 ? JSON.stringify(h.change) : '{}',
        note: String(h.note || '').slice(0, 500) });
    }
    const seenRel = new Set();
    for (const r of list('relations')) {
      const fa = to('faction', r.faction_a), fb = to('faction', r.faction_b);
      if (!fa || !fb) { skipped.push('standing: a faction is missing'); continue; }
      const key = S.relationKey(fa, fb);
      if (!key || seenRel.has(key.join())) continue;
      seenRel.add(key.join());
      db.prepare('INSERT INTO setting_relations (setting_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, ?)')
        .run(sid, key[0], key[1], S.sanitizeRelationValue(r.value), String(r.note || '').slice(0, 500));
    }
    for (const g of list('goals')) {
      // The checks clamp a missing id to 1, so a goal whose faction is not in this file is skipped here
      if (!to('faction', g.faction_id)) { skipped.push(`goal: its faction is missing`); continue; }
      const r = S.sanitizeGoal({ ...g, faction_id: to('faction', g.faction_id), target_faction_id: to('faction', g.target_faction_id),
        target_place_id: to('place', g.target_place_id),
        leverage: (Array.isArray(g.leverage) ? g.leverage : []).map(x => ({ ...x, cast_id: to('cast', x?.cast_id) })).filter(x => x.cast_id),
        participants: (Array.isArray(g.participants) ? g.participants : []).map(x => to('faction', x)).filter(Boolean) });
      if (!r.ok) { skipped.push(`goal: ${r.error}`); continue; }
      ins('setting_goals', sid, { ...r.value, next_roll: date(g.next_roll), completed_on: date(g.completed_on) });
    }
    for (const e of list('events')) {
      const r = S.sanitizeEvent({ ...e, faction_id: to('faction', e.faction_id) });
      if (!r.ok) { skipped.push(`event: ${r.error}`); continue; }
      ins('setting_events', sid, r.value);
    }
    for (const e of list('table_entries')) {
      const r = Tables.sanitizeEntry(e);
      if (!r.ok) { skipped.push(`table entry: ${r.error}`); continue; }
      const v = r.value;
      ins('setting_table_entries', sid, { table_key: v.table, line: v.line, text: v.text, weight: v.weight, methods: JSON.stringify(v.methods), level: v.level, effects: JSON.stringify(v.effects) });
    }
    const placed = new Set();
    for (const n of list('layout')) {
      const id = map[n.kind] && n.kind !== 'link' ? to(n.kind, n.id) : null;
      const x = Number(n.x), y = Number(n.y);
      if (!id || !Number.isFinite(x) || !Number.isFinite(y) || placed.has(n.kind + id)) continue;
      placed.add(n.kind + id);
      const size = (v, [lo, hi]) => { v = Number(v); return Number.isFinite(v) && v > 0 ? Math.max(lo, Math.min(hi, Math.round(v))) : 0; };
      // A map ('faction:<old id>') points at the new faction; one that isn't in the file falls back
      const mapOf = v => { if (typeof v !== 'string' || !Web.SCOPE_RE.test(v)) return null; if (!v) return ''; const f = to('faction', +v.slice(8)); return f && !(n.kind === 'faction' && f === id) ? 'faction:' + f : null; };
      const scope = n.scope === '-' ? '-' : mapOf(n.scope) ?? '', home = n.home === null || n.home === undefined ? null : mapOf(n.home);
      db.prepare('INSERT INTO setting_layout (setting_id, node_kind, node_id, x, y, pinned, w, h, scope, home) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(sid, n.kind, id, Math.max(-1e5, Math.min(1e5, x)), Math.max(-1e5, Math.min(1e5, y)), n.pinned ? 1 : 0, size(n.w, Web.SIZE_LIMITS.w), size(n.h, Web.SIZE_LIMITS.h), scope, home);
    }
    return map;
  });
  let map;
  try { map = run(); } catch (err) { return { ok: false, error: 'The file could not be imported: ' + err.message }; }

  // Portraits: written after the rows exist, each checked like an upload
  let pics = 0;
  for (const p of (Array.isArray(data.portraits) ? data.portraits : []).slice(0, MAX.portraits)) {
    const id = map[p?.kind] && p.kind !== 'link' ? map[p.kind].get(Number(p.id)) : null;
    if (!id || typeof p.data !== 'string') continue;
    const buf = Buffer.from(p.data, 'base64');
    const ext = Portraits.sniff(buf);
    if (!ext || buf.length > Portraits.MAX_BYTES) { skipped.push('portrait: not a small JPEG, PNG or WebP'); continue; }
    Portraits.save(newId, p.kind, id, buf, ext); pics++;
  }
  return { ok: true, id: newId, skipped, portraits: pics };
}

module.exports = { FORMAT, VERSION, MAX, exportSetting, importSetting };
