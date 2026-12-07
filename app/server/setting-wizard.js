// The city wizard's build step (SETTING-WIZARD-PLAN-2026-12-02.md §4). The
// browser walks the Storyteller through the city, its factions, their
// conflicts, places, faces and goals, then sends it all here in one payload.
// Everything is checked with the same sanitisers the workspace uses and
// written in one transaction: either the whole city is built or nothing is.
//
// Payload. Factions, cast and places are referred to by a client-side `key`:
//   city:      { name, year, description, start_date }
//   factions:  [{ key, name, line, kind, template_id, parent_key, tier, assets, methods, description, public_text }]
//   relations: [{ a, b, value, note }]                       (faction keys)
//   places:    [{ key, name, line, kind, rating, asset, holder, contested: [keys], description }]
//   cast:      [{ key, name, line, faction, role, leader, wants, fears, secret, public_text }]
//   goals:     [{ faction, title, scope, asset, method, description, target_faction, target_place, kind, cadence_days }]
//   threads:   [{ key, name, kind, description, public_text }]           (the Web's thread nodes)
//   links:     [{ a: { kind, key }, b: { kind, key }, type, direction, strength, label, hidden, notes }]
//              ends are new factions, places or threads, by key
const db     = require('./db');
const S      = require('./setting');
const Engine = require('../public/js/setting-engine');
const Web    = require('./setting-web');

// Room for every sub-faction of a line's usual core (the Garou Nation alone holds 53)
const LIMITS = { factions: 500, relations: 4000, places: 60, cast: 600, goals: 500, threads: 60, links: 400 };
const MAX_DRAFT_BYTES = 1500000;

const isEmpty = sid => !db.prepare('SELECT 1 FROM setting_factions WHERE setting_id = ? LIMIT 1').get(sid);

function insert(table, sid, v) {
  const cols = ['setting_id', ...Object.keys(v)];
  return Number(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(sid, ...Object.values(v)).lastInsertRowid);
}

// The cast member's sketch, kept in the Storyteller's notes
function castNotes(k) {
  return [['Wants', k.wants], ['Fears', k.fears], ['Secret', k.secret]]
    .map(([label, v]) => [label, String(v ?? '').trim().slice(0, 1000)])
    .filter(([, v]) => v).map(([label, v]) => `${label}: ${v}`).join('\n');
}

class Invalid extends Error {}
const list = (v, max, what) => {
  const a = Array.isArray(v) ? v : [];
  if (a.length > max) throw new Invalid(`The wizard can create at most ${max} ${what} at once.`);
  return a;
};
const label = (what, i, name) => `${what} ${i + 1}${name ? ` (${String(name).slice(0, 60)})` : ''}`;

function build(setting, body) {
  try {
    const created = db.transaction(() => run(setting, body))();
    return { ok: true, created };
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, error: err.message };
    throw err;
  }
}

function run(setting, body) {
  const sid = setting.id;
  const out = { factions: 0, relations: 0, places: 0, cast: 0, goals: 0, threads: 0, links: 0 };

  // ── The city ──
  const city = body.city && typeof body.city === 'object' ? body.city : {};
  const sv = S.sanitizeSetting({ name: city.name ?? setting.name, year: city.year ?? setting.year, description: city.description ?? setting.description }, setting);
  if (!sv.ok) throw new Invalid(sv.error);
  const upd = { ...sv.value };
  let now = setting.calendar_now;
  if (city.start_date) {
    const d = S.sanitizeDate(city.start_date);
    if (!d) throw new Invalid('The start date is not a real date.');
    if (!setting.calendar_now) { upd.calendar_now = d; upd.calendar_start = d; now = d; }
  }
  const keys = Object.keys(upd);
  if (keys.length) db.prepare(`UPDATE settings SET ${keys.map(k => k + ' = ?').join(', ')}, wizard = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...Object.values(upd), sid);

  // ── Factions (parents second, once every key has an id) ──
  const fid = {}, ftier = {};
  const factions = list(body.factions, LIMITS.factions, 'factions');
  factions.forEach((f, i) => {
    const key = String(f?.key ?? '');
    if (!key || fid[key]) throw new Invalid(`${label('Faction', i, f?.name)} needs a unique key.`);
    const { parent_key, key: _k, parent_id, leader_cast_id, ...rest } = f;
    const r = S.sanitizeFaction(rest);
    if (!r.ok) throw new Invalid(`${label('Faction', i, f?.name)}: ${r.error}`);
    fid[key] = insert('setting_factions', sid, r.value);
    ftier[key] = r.value.tier;
    out.factions++;
  });
  factions.forEach((f, i) => {
    if (f.parent_key == null || f.parent_key === '') return;
    if (!fid[f.parent_key] || f.parent_key === f.key) throw new Invalid(`${label('Faction', i, f.name)}: its parent is not one of the new factions.`);
    db.prepare('UPDATE setting_factions SET parent_id = ? WHERE id = ?').run(fid[f.parent_key], fid[f.key]);
  });
  const faction = (k, what) => {
    if (k == null || k === '') return null;
    if (!fid[k]) throw new Invalid(`${what}: that faction is not one of the new factions.`);
    return fid[k];
  };

  // ── Relations ──
  const seen = new Set();
  list(body.relations, LIMITS.relations, 'relations').forEach((r, i) => {
    const a = faction(r?.a, `Relation ${i + 1}`), b = faction(r?.b, `Relation ${i + 1}`);
    const key = S.relationKey(a, b);
    if (!key) throw new Invalid(`Relation ${i + 1}: pick two different factions.`);
    if (seen.has(key.join(':'))) return;
    seen.add(key.join(':'));
    const value = S.sanitizeRelationValue(r.value), note = String(r.note ?? '').slice(0, 2000);
    if (value === 0 && !note.trim()) return;
    db.prepare('INSERT INTO setting_relations (setting_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, ?)').run(sid, key[0], key[1], value, note);
    out.relations++;
  });

  // ── Places ──
  const pid = {};
  list(body.places, LIMITS.places, 'places').forEach((p, i) => {
    const what = label('Place', i, p?.name);
    const { key, holder, contested, ...rest } = p || {};
    const r = S.sanitizePlace({ ...rest, controller_id: faction(holder, what), contested: (Array.isArray(contested) ? contested : []).map(k => faction(k, what)) });
    if (!r.ok) throw new Invalid(`${what}: ${r.error}`);
    const id = insert('setting_places', sid, r.value);
    if (key != null && key !== '') pid[key] = id;
    out.places++;
  });

  // ── Cast ──
  const leaders = {};
  list(body.cast, LIMITS.cast, 'cast members').forEach((k, i) => {
    const what = label('Cast member', i, k?.name);
    const f = faction(k?.faction, what);
    const r = S.sanitizeCast({ name: k?.name, line: k?.line, role: k?.role, public_text: k?.public_text, notes: castNotes(k || {}), faction_id: f });
    if (!r.ok) throw new Invalid(`${what}: ${r.error}`);
    const id = insert('setting_cast', sid, r.value);
    if (k.leader && f && !leaders[f]) { leaders[f] = id; db.prepare('UPDATE setting_factions SET leader_cast_id = ? WHERE id = ?').run(id, f); }
    out.cast++;
  });

  // ── Goals ──
  list(body.goals, LIMITS.goals, 'goals').forEach((g, i) => {
    const what = label('Goal', i, g?.title);
    const f = faction(g?.faction, what);
    if (!f) throw new Invalid(`${what} needs a faction.`);
    const tf = faction(g.target_faction, what);
    if (tf === f) throw new Invalid(`${what}: a faction cannot target itself.`);
    const tp = g.target_place != null && g.target_place !== '' ? pid[g.target_place] : null;
    if (g.target_place != null && g.target_place !== '' && !tp) throw new Invalid(`${what}: that place is not one of the new places.`);
    const r = S.sanitizeGoal({ title: g.title, faction_id: f, kind: g.kind, scope: g.scope, asset: g.asset, method: g.method,
      description: g.description, public_text: g.public_text, cadence_days: g.cadence_days, target_faction_id: tf, target_place_id: tp }, null, now);
    if (!r.ok) throw new Invalid(`${what}: ${r.error}`);
    const tier = ftier[Object.keys(fid).find(k => fid[k] === f)];
    if (!Engine.scopeAllowed(r.value.scope, [tier])) throw new Invalid(`${what}: ${Engine.SCOPES[r.value.scope].label} goals need a Tier ${Engine.SCOPES[r.value.scope].minTier} faction.`);
    if (r.value.kind === 'seize' && tp && db.prepare('SELECT controller_id FROM setting_places WHERE id = ?').get(tp).controller_id === f) {
      throw new Invalid(`${what}: that faction already holds the place.`);
    }
    insert('setting_goals', sid, r.value);
    out.goals++;
  });

  // ── Threads and links (the Web) ──
  const tid = {};
  list(body.threads, LIMITS.threads, 'threads').forEach((t, i) => {
    const what = label('Thread', i, t?.name);
    const { key, ...rest } = t || {};
    const r = Web.sanitizeThread(rest);
    if (!r.ok) throw new Invalid(`${what}: ${r.error}`);
    const id = insert('setting_threads', sid, r.value);
    if (key != null && key !== '') tid[key] = id;
    out.threads++;
  });
  const end = (e, what) => {
    const key = e?.key;
    const id = e?.kind === 'faction' ? fid[key] : e?.kind === 'place' ? pid[key] : e?.kind === 'thread' ? tid[key] : null;
    if (!id) throw new Invalid(`${what}: each end must be one of the new factions, places or threads.`);
    return { kind: e.kind, id };
  };
  list(body.links, LIMITS.links, 'links').forEach((l, i) => {
    const what = `Link ${i + 1}`;
    const r = Web.sanitizeLink({ ...(l || {}), a: end(l?.a, what), b: end(l?.b, what) });
    if (!r.ok) throw new Invalid(`${what}: ${r.error}`);
    const id = insert('setting_links', sid, r.value);
    db.prepare('INSERT INTO setting_link_history (setting_id, link_id, date, turn_id, action, change, note) VALUES (?, ?, ?, NULL, ?, ?, ?)')
      .run(sid, id, now || '', 'created', JSON.stringify(Web.linkChange(null, r.value) || {}), '');
    out.links++;
  });

  db.prepare("UPDATE settings SET wizard = '' WHERE id = ?").run(sid);
  return out;
}

module.exports = { build, isEmpty, castNotes, LIMITS, MAX_DRAFT_BYTES };
