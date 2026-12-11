#!/usr/bin/env node
// Builds app/public/data/setting-templates.json from the sourcebook findings in
// tools/setting-src/*.json (one file per slice of books; see BRIEF.md there).
//
//   node tools/build_setting_data.js
//
// The output is loaded lazily by js/data-setting.js when a Storyteller opens the
// faction template picker, so it is kept out of the eager bundle.
//
// Merge rules:
//  - When two slices define the same faction id, the more specialised book wins
//    (PREFER below). The loser's goal ideas fill gaps in the winner's.
//  - A faction with no goal ideas inherits its parent's.
//  - Parent ids that point at nothing are repaired (ALIAS) or dropped.
//  - Era-dependent sect membership is described by ERA (V20 p. 2725 lists the
//    Gangrel and Brujah as founding Camarilla clans; V20's own sidebar on the
//    metaplot treats the Gangrel leaving as optional).
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'setting-src');
const OUT = path.join(__dirname, '..', 'app', 'public', 'data', 'setting-templates.json');

const LINES = ['mage', 'vampire', 'werewolf', 'changeling', 'wraith', 'hunter', 'mortal'];
const ASSETS = ['might', 'wealth', 'influence', 'intel', 'mystique'];
const METHODS = ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'];

// id -> slice whose definition wins when several define it
const PREFER = {
  'technocratic-union': 'mage-technocracy-fallen', 'iteration-x': 'mage-technocracy-fallen',
  'new-world-order': 'mage-technocracy-fallen', 'progenitors': 'mage-technocracy-fallen',
  'syndicate': 'mage-technocracy-fallen', 'void-engineers': 'mage-technocracy-fallen',
  'nephandi': 'mage-technocracy-fallen', 'golden-bull': 'mage-technocracy-fallen',
  'decadenti': 'mage-technocracy-fallen',
  'red-question': 'vampire-sects',
  'black-spiral-dancers': 'werewolf-wyrm',
  'gods-hammer': 'mage-technocracy-fallen', 'pipers': 'mage-technocracy-fallen',
};
// The same faction under two ids (one per slice): the first id becomes the
// second. The winner lists the old id in former_ids, so settings made from the
// old template still find it.
const SAME = { 'hammer-security-response': 'gods-hammer', 'the-pipers': 'pipers' };
const ALIAS = { independent: 'independents' };
const ERA = {
  gangrel: {
    alt_parents: ['camarilla', 'independents'],
    era_note: 'A founding Camarilla clan in the V20 default. In chronicles that follow the later metaplot the Gangrel leave the Camarilla and act as independents; set the parent to suit your era.',
  },
  brujah: {
    alt_parents: ['camarilla', 'anarch-movement'],
    era_note: 'A founding Camarilla clan in V20, but always the most Anarch-leaning one. Later eras see much of the clan break with the Camarilla; set the parent to suit your era.',
  },
};

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
// Ingestion agents sometimes left review notes for the Storyteller inside the
// prose ("NOT described in V20 core … (flagged)"). Those belong in each slice's
// open_questions, not in what the app shows, so drop any sentence carrying one.
const META = /\(flagged\)|\bNOT described in\b/;
const str = v => (typeof v === 'string'
  ? v.split(/(?<=[.!?])\s+/).filter(sen => !META.test(sen)).join(' ').trim()
  : '');
const strArr = v => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? x : x && (x.name || x.id) || '')).map(s => String(s).trim()).filter(Boolean) : []);

function normFaction(f, slice, fileLine) {
  const line = LINES.includes(f.line) ? f.line : fileLine;
  const tr = Array.isArray(f.tier_range) ? f.tier_range : [1, 1];
  const lo = clamp(tr[0], 1, 5), hi = clamp(tr[1] ?? tr[0], lo, 5);
  const assets = {}, methods = {};
  for (const a of ASSETS) assets[a] = clamp(f.assets?.[a] ?? 1, 1, 5);
  for (const m of METHODS) methods[m] = clamp(f.methods?.[m] ?? 0, 0, 5);
  return {
    id: f.id, name: str(f.name), line, kind: str(f.kind), parent: f.parent || null,
    summary: str(f.summary), local_presence: str(f.local_presence),
    leader_titles: strArr(f.leader_titles),
    roles: (Array.isArray(f.roles) ? f.roles : []).map(r => ({ title: str(r.title), what: str(r.what) })).filter(r => r.title),
    tier_range: [lo, hi], assets, methods, stat_rationale: str(f.stat_rationale),
    goal_ideas: (Array.isArray(f.goal_ideas) ? f.goal_ideas : []).map(g => ({
      title: str(g.title), scope: str(g.scope), asset: ASSETS.includes(g.asset) ? g.asset : '',
      method: METHODS.includes(g.method) ? g.method : '', description: str(g.description),
    })).filter(g => g.title),
    allies: strArr(f.allies), enemies: strArr(f.enemies), page: str(f.page), slice,
    ...(f.former_id ? { former_ids: [f.former_id] } : {}),
  };
}

function build() {
  const files = fs.readdirSync(SRC).filter(f => f.endsWith('.json')).sort();
  const byId = new Map();
  const placeTypes = [];
  const sources = [];
  const overrides = [];
  for (const file of files) {
    const slice = file.replace(/\.json$/, '');
    const j = JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8'));
    const fileLine = LINES.includes(j.line) ? j.line : 'mortal';
    (j.sources || []).forEach(s => sources.push({ slice, book: str(s.book) }));
    // A slice may revise another slice's factions field by field (applied
    // once every slice is in, so the order of the files doesn't matter)
    for (const o of j.overrides || []) if (o && o.id) overrides.push({ o, slice });
    for (const p of j.place_types || []) {
      placeTypes.push({ id: p.id, name: str(p.name), line: fileLine, summary: str(p.summary), page: str(p.page) });
    }
    for (const raw of j.factions || []) {
      if (!raw || !raw.id) continue;
      const f = normFaction(SAME[raw.id] ? { ...raw, id: SAME[raw.id], former_id: raw.id } : raw, slice, fileLine);
      const prev = byId.get(f.id);
      if (!prev) { byId.set(f.id, f); continue; }
      const winner = PREFER[f.id] === slice ? f : PREFER[f.id] === prev.slice ? prev : prev;
      const loser = winner === f ? prev : f;
      if (!winner.goal_ideas.length) winner.goal_ideas = loser.goal_ideas;
      if (!winner.local_presence) winner.local_presence = loser.local_presence;
      winner.former_ids = [...new Set([...(winner.former_ids || []), ...(loser.former_ids || [])])];
      if (loser.page && winner.page && !winner.page.includes(loser.page)) winner.page = `${winner.page}; ${loser.page}`;
      byId.set(f.id, winner);
    }
  }
  for (const { o, slice } of overrides) {
    const f = byId.get(SAME[o.id] || o.id);
    if (!f) { console.warn(`override for unknown faction ${o.id} (${slice})`); continue; }
    const n = normFaction({ ...f, ...o, id: f.id, line: f.line }, f.slice, f.line);
    for (const k of Object.keys(o)) if (k !== 'id' && k in n) f[k] = n[k];
  }
  // Parents: repair aliases, drop dangling links
  for (const f of byId.values()) {
    if (f.former_ids && !f.former_ids.length) delete f.former_ids;
    if (f.parent && SAME[f.parent]) f.parent = SAME[f.parent];
    f.allies = f.allies.map(x => SAME[x] || x); f.enemies = f.enemies.map(x => SAME[x] || x);
    if (f.parent && ALIAS[f.parent]) f.parent = ALIAS[f.parent];
    if (f.parent && !byId.has(f.parent)) f.parent = null;
    if (f.parent === f.id) f.parent = null;
  }
  // Inherit goal ideas down the tree
  const ideasFor = (f, seen = new Set()) => {
    if (f.goal_ideas.length || !f.parent || seen.has(f.id)) return f.goal_ideas;
    seen.add(f.id);
    return ideasFor(byId.get(f.parent), seen);
  };
  for (const f of byId.values()) {
    if (!f.goal_ideas.length) { f.goal_ideas = ideasFor(f); f.goal_ideas_inherited = !!f.goal_ideas.length; }
    if (ERA[f.id]) Object.assign(f, ERA[f.id]);
  }
  const factions = [...byId.values()].sort((a, b) =>
    LINES.indexOf(a.line) - LINES.indexOf(b.line) || a.name.localeCompare(b.name));
  // Place types: dedupe by id within a line
  const seenPlace = new Set();
  const places = placeTypes.filter(p => p.id && !seenPlace.has(p.line + ':' + p.id) && seenPlace.add(p.line + ':' + p.id));
  return { version: 1, built: new Date().toISOString().slice(0, 10), sources, factions, place_types: places };
}

if (require.main === module) {
  const data = build();
  fs.writeFileSync(OUT, JSON.stringify(data));
  const by = {};
  data.factions.forEach(f => { by[f.line] = (by[f.line] || 0) + 1; });
  console.log(`setting-templates.json: ${data.factions.length} factions`, by,
    `${data.place_types.length} place types, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
}
module.exports = { build };
