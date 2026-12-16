// Living setting, phase 5: what players may see and do (SETTING-PLAN §5).
// The player view is built from allow-lists below, never by stripping fields
// from the Storyteller's rows, so a new column can never leak by accident.
const db       = require('./db');
const ST = require('./storytellers');
const S        = require('./setting');
const Downtime = require('../public/js/setting-downtime');
const Tables   = require('../public/js/setting-tables');
const Portraits = require('./setting-portraits');
const Web      = require('./setting-web');
const BgWeb    = require('../public/js/bg-web');

const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

// Storyteller or admin: 'st'. A player with a character in the chronicle: 'player'.
// `s` is the setting the chronicle is played in; without one there is nothing to see.
// Mounted at /api/characters, :id is a character and `s` its personal Web: the
// player is its Storyteller, so everything they add is made at once. `c` is a
// stand-in for the chronicle it has none of.
function access(req, res) {
  if (req.baseUrl === '/api/characters') return personalAccess(req, res);
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  let role = 'st';
  if (!ST.isST(c, req.session.userId) && req.session.role !== 'admin') {
    const mine = db.prepare('SELECT id FROM characters WHERE chronicle_id = ? AND user_id = ?').get(c.id, req.session.userId);
    if (!mine) { res.status(403).json({ error: 'Forbidden' }); return null; }
    role = 'player';
  }
  const s = c.setting_id ? db.prepare('SELECT * FROM settings WHERE id = ?').get(c.setting_id) : null;
  if (!s) { res.status(404).json({ error: 'This chronicle has no setting yet.' }); return null; }
  return { c, s, role };
}
function personalAccess(req, res) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ? AND (is_npc IS NULL OR is_npc = 0)').get(req.params.id);
  if (!ch) { res.status(404).json({ error: 'Character not found' }); return null; }
  if (ch.user_id !== req.session.userId && req.session.role !== 'admin') { res.status(403).json({ error: 'Forbidden' }); return null; }
  const s = personalSetting(ch.id);
  if (!s) { res.status(404).json({ error: 'This character has no Web of their own yet.' }); return null; }
  const c = { id: null, name: s.name, rules: JSON.stringify({ bgWeb: 'auto' }), is_active: 1, setting_id: s.id, user_id: ch.user_id, personal: true };
  return { c, s, role: 'st', personal: ch };
}
const personalSetting = charId => db.prepare('SELECT * FROM settings WHERE character_id = ? ORDER BY id LIMIT 1').get(charId) || null;
// A character in this chronicle the user may act for (the ST may act for any)
function characterFor(a, req, id) {
  if (a.personal) return !id || Number(id) === a.personal.id ? a.personal : null;
  const ch = db.prepare('SELECT * FROM characters WHERE id = ? AND chronicle_id = ? AND (is_npc IS NULL OR is_npc = 0)').get(Number(id), a.c.id);
  if (!ch) return null;
  if (a.role !== 'st' && ch.user_id !== req.session.userId) return null;
  return ch;
}
// The player characters of a setting: every non-NPC in a chronicle played in it
// (and the character a personal Web is for)
const pcs = sid => db.prepare(`SELECT id, name, user_id, chronicle_id FROM characters
  WHERE (chronicle_id IN (SELECT id FROM chronicles WHERE setting_id = ?) OR id = (SELECT character_id FROM settings WHERE id = ?))
  AND (is_npc IS NULL OR is_npc = 0) ORDER BY name`).all(sid, sid);
const options = c => Tables.sanitizeOptions(parse(c.setting_options, {}));

// ── Reveals ──
const reveals = sid => db.prepare('SELECT * FROM setting_reveals WHERE setting_id = ?').all(sid);
function stageMap(rows, charId) {
  const m = {};
  for (const r of rows) {
    if (r.character_id && r.character_id !== charId) continue;
    const k = `${r.entity_kind}:${r.entity_id}`;
    m[k] = Math.max(m[k] || 0, r.stage);
  }
  return m;
}

// ── Ties, actions, projects ──
const linkOut = l => ({ id: l.id, character_id: l.character_id, kind: l.kind, cast_id: l.cast_id || null, place_id: l.place_id || null,
  faction_id: l.faction_id || null, note: l.note, shown: !!l.shown });
const tieOut = t => ({ id: t.id, character_id: t.character_id, background: t.background, dots: t.dots, faction_id: t.faction_id,
  cast_id: t.cast_id, place_id: t.place_id ?? null, note: t.note, threatened: !!t.threatened, threat_note: t.threat_note, shown: !!t.shown });
const actionOut = a => ({ id: a.id, character_id: a.character_id, kind: a.kind, faction_id: a.faction_id, goal_id: a.goal_id, tie_id: a.tie_id,
  project_id: a.project_id, craft_id: a.craft_id ?? null, opts: parse(a.opts, {}), traits: parse(a.traits, []), difficulty: a.difficulty, note: a.note, status: a.status, turn_id: a.turn_id,
  result: parse(a.result, {}), created_at: a.created_at });
const projectOut = p => ({ id: p.id, character_id: p.character_id, title: p.title, kind: p.kind, description: p.description,
  traits: parse(p.traits, []), difficulty: p.difficulty, target: p.target, progress: p.progress, all_or_nothing: !!p.all_or_nothing,
  status: p.status, st_note: p.st_note });

// Background dots already tied, per Background, for one character in one setting
function tiedDots(charId, excludeTie = null, sid = null) {
  const out = {};
  for (const t of db.prepare('SELECT id, background, dots FROM character_ties WHERE character_id = ? AND (? IS NULL OR setting_id = ?)').all(charId, sid, sid)) {
    if (t.id !== excludeTie) out[t.background] = (out[t.background] || 0) + t.dots;
  }
  return out;
}

// Everything the turn simulation needs about the players (phase 5)
function turnBase(cid) {
  const chars = {};
  for (const ch of db.prepare('SELECT * FROM characters WHERE chronicle_id IN (SELECT id FROM chronicles WHERE setting_id = ?)').all(cid)) chars[ch.id] = ch;
  const ties = {};
  for (const t of db.prepare('SELECT * FROM character_ties WHERE setting_id = ?').all(cid)) {
    ties[t.id] = { ...tieOut(t), threatened: t.threatened ? 1 : 0, character_name: chars[t.character_id]?.name || '?' };
  }
  const projects = {};
  for (const p of db.prepare('SELECT * FROM pc_projects WHERE setting_id = ?').all(cid)) {
    projects[p.id] = { ...projectOut(p), all_or_nothing: p.all_or_nothing ? 1 : 0, character_name: chars[p.character_id]?.name || '?' };
  }
  const actions = [];
  for (const a of db.prepare("SELECT * FROM downtime_actions WHERE setting_id = ? AND status = 'submitted' ORDER BY id").all(cid)) {
    const ch = chars[a.character_id]; if (!ch) continue;
    const tie = a.tie_id ? ties[a.tie_id] : null;
    actions.push({ ...actionOut(a), character_name: ch.name, pool: Downtime.pool(Downtime.traits(ch), parse(a.traits, []), tie) });
  }
  return { actions, projects, ties, reveals: reveals(cid), ...require('./wonder-crafts').turnBase(chars, actions) };
}

// ── The player's view ──
// `c` is the chronicle, `s` its setting and `ch` the character the view is
// for. Only fields named here go out.
function playerView(c, s, ch) {
  const st = stageMap(reveals(s.id), ch.id);
  // A personal Web is the player's own: they see all of it
  const seen = c.personal ? () => 3 : (kind, id) => st[`${kind}:${id}`] || 0;
  const factions = db.prepare('SELECT * FROM setting_factions WHERE setting_id = ? AND archived = 0 ORDER BY name').all(s.id)
    .filter(f => seen('faction', f.id))
    .map(f => ({ id: f.id, name: f.name, line: f.line, kind: f.kind, public_text: f.public_text, standing: f.pc_standing }));
  const fset = new Set(factions.map(f => f.id));
  const cast = db.prepare('SELECT * FROM setting_cast WHERE setting_id = ? ORDER BY name').all(s.id)
    .filter(k => seen('cast', k.id))
    .map(k => ({ id: k.id, name: k.name, role: k.role, public_text: k.public_text, faction_id: fset.has(k.faction_id) ? k.faction_id : null }));
  const goals = db.prepare("SELECT * FROM setting_goals WHERE setting_id = ? AND status != 'abandoned' ORDER BY id").all(s.id)
    .filter(g => seen('goal', g.id))
    .map(g => {
      const stage = seen('goal', g.id);
      const out = { id: g.id, stage: Downtime.STAGES[Math.min(3, stage)], text: g.public_text || '' };
      if (stage >= 2) { out.title = g.title; out.faction_id = fset.has(g.faction_id) ? g.faction_id : null; }
      if (stage >= 3) { out.progress = g.progress; out.target = g.target; out.status = g.status; }
      return out;
    });
  // A place shows who holds it only if the player knows that faction
  const places = db.prepare('SELECT * FROM setting_places WHERE setting_id = ? ORDER BY name').all(s.id)
    .filter(p => seen('place', p.id))
    .map(p => ({ id: p.id, name: p.name, line: p.line, kind: p.kind, public_text: p.public_text, controller_id: fset.has(p.controller_id) ? p.controller_id : null }));
  const events = db.prepare('SELECT * FROM setting_events WHERE setting_id = ? ORDER BY date').all(s.id)
    .filter(e => seen('event', e.id))
    .map(e => ({ id: e.id, title: e.title, date: e.date, end_date: e.end_date, repeat: e.repeat, kind: e.kind, public_text: e.public_text }));
  const news = db.prepare("SELECT id, from_date, to_date, public_note FROM setting_turns WHERE setting_id = ? AND status = 'committed' AND public_note != '' ORDER BY id DESC LIMIT 50").all(s.id)
    .map(t => ({ id: t.id, from_date: t.from_date, date: t.to_date, text: t.public_note }));
  const cal = S.calendarOut(s);
  const ties = db.prepare('SELECT * FROM character_ties WHERE character_id = ? AND setting_id = ? ORDER BY background, id').all(ch.id, s.id).map(t => {
    const o = tieOut(t);
    // A tie to something the player has not been shown keeps its target's name to itself
    o.target_name = t.faction_id ? (seen('faction', t.faction_id) ? factions.find(f => f.id === t.faction_id)?.name : null)
      : t.cast_id ? (seen('cast', t.cast_id) ? cast.find(k => k.id === t.cast_id)?.name : null)
      : t.place_id ? (seen('place', t.place_id) ? places.find(p => p.id === t.place_id)?.name : null) : null;
    if ((t.faction_id && !seen('faction', t.faction_id)) || (t.cast_id && !seen('cast', t.cast_id)) || (t.place_id && !seen('place', t.place_id))) {
      o.faction_id = null; o.cast_id = null; o.place_id = null; o.hidden_target = true;
    }
    return o;
  });
  // People and places in the character's life that aren't a Background
  const links = db.prepare('SELECT * FROM character_links WHERE character_id = ? AND setting_id = ? ORDER BY id').all(ch.id, s.id)
    .filter(l => (l.cast_id && seen('cast', l.cast_id)) || (l.place_id && seen('place', l.place_id)) || (l.faction_id && seen('faction', l.faction_id)))
    .map(l => ({ ...linkOut(l), target_name: (l.cast_id ? cast.find(k => k.id === l.cast_id) : l.place_id ? places.find(p => p.id === l.place_id) : factions.find(f => f.id === l.faction_id))?.name || '' }));
  const actions = db.prepare('SELECT * FROM downtime_actions WHERE character_id = ? AND setting_id = ? ORDER BY id DESC LIMIT 100').all(ch.id, s.id).map(a => {
    const o = actionOut(a);
    // Targets the player can no longer see are not named
    if (o.goal_id && !seen('goal', o.goal_id)) o.goal_id = null;
    if (o.faction_id && !fset.has(o.faction_id)) o.faction_id = null;
    o.result = { outcome: o.result.outcome || null, successes: o.result.successes ?? null, summary: o.result.summary || [], note: o.result.note || '' };
    return o;
  });
  const projects = db.prepare('SELECT * FROM pc_projects WHERE character_id = ? AND setting_id = ? ORDER BY status, id').all(ch.id, s.id).map(projectOut);
  const opts = options(s);
  const web = playerWeb(c, s, ch, seen, { factions, cast, places, ties, links });
  const journal = playerJournal(c, s, web);
  web.journal = journal;
  return {
    chronicle: { id: c.id, name: c.name, year: s.year, setting: s.name, is_active: c.is_active },
    personal: !!c.personal,
    setting: { id: s.id, name: s.name, year: s.year },
    character: { id: ch.id, name: ch.name },
    calendar: { now: cal.now, rules: cal.rules },
    factions, cast, goals, events, news, ties, links, actions, projects, places, web, journal,
    crafts: require('./wonder-crafts').names(ch.id),
    traits: Downtime.traits(ch),
    backgrounds: Object.fromEntries(Object.entries(parse(ch.backgrounds, {})).filter(([k, v]) => Downtime.TIE_BACKGROUNDS[k] && Number(v) > 0)),
    options: { actions_per_turn: opts.actions_per_turn },
    // Backgrounds on the Web: whether the player may add things, and their requests
    bg_web: BgWeb.mode(parse(c.rules, {})),
    requests: require('./bg-requests').forCharacter(ch.id, s.id),
    // What the character brought in, to flesh out; and the world, for its pages
    mine: require('./bg-requests').mineOut(ch.id, s.id),
    world_id: s.world_id || null,
    turn_waiting: !!db.prepare("SELECT 1 FROM setting_turns WHERE setting_id = ? AND status = 'draft'").get(s.id),
  };
}

// ── The player's journal (WEB-PLAN step 6b) ──
// The recaps the Storyteller shared for this chronicle's sessions, newest first,
// each with the things in play that this character knows about.
function playerJournal(c, s, web) {
  const known = new Set([...web.factions.map(f => 'faction:' + f.id), ...web.cast.map(k => 'cast:' + k.id),
    ...web.places.map(p => 'place:' + p.id), ...web.threads.map(t => 'thread:' + t.id)]);
  const rows = db.prepare(`SELECT id, number, title, status, ingame_start, ingame_end, started_at, recap FROM chronicle_sessions
    WHERE chronicle_id = ? AND recap_shared = 1 AND recap != '' ORDER BY number DESC`).all(c.id);
  const inPlay = db.prepare('SELECT node_kind, node_id FROM session_nodes WHERE session_id = ? AND setting_id = ? ORDER BY id');
  return rows.map(r => ({ ...r, featured: inPlay.all(r.id, s.id).map(n => n.node_kind + ':' + n.node_id).filter(k => known.has(k)) }));
}

// ── The player's web (WEB-PLAN step 4) ──
// The map of what this character knows, shaped for WebModel.build. A node
// shows once it is revealed (the chronicle's own player characters always
// do). A link shows once both its ends show, unless it is Storyteller-only;
// revealing the link itself shows a Storyteller-only one too. Allow-listed
// fields only: no notes, tags, standing between factions or map positions.
function playerWeb(c, s, ch, seen, known) {
  const fset = new Set(known.factions.map(f => f.id)), kset = new Set(known.cast.map(k => k.id));
  const raw = new Map(db.prepare('SELECT id, leader_cast_id, parent_id FROM setting_factions WHERE setting_id = ?').all(s.id).map(f => [f.id, f]));
  const castLine = new Map(db.prepare('SELECT id, line FROM setting_cast WHERE setting_id = ?').all(s.id).map(k => [k.id, k.line]));
  const factions = known.factions.map(f => {
    const r = raw.get(f.id) || {};
    return { id: f.id, name: f.name, line: f.line, kind: f.kind, public_text: f.public_text || '',
      leader_cast_id: kset.has(r.leader_cast_id) ? r.leader_cast_id : null, parent_id: fset.has(r.parent_id) ? r.parent_id : null };
  });
  const cast = known.cast.map(k => ({ id: k.id, name: k.name, role: k.role, line: castLine.get(k.id) || null, faction_id: k.faction_id, public_text: k.public_text || '' }));
  const places = known.places.map(p => ({ id: p.id, name: p.name, line: p.line, kind: p.kind, controller_id: p.controller_id, public_text: p.public_text || '' }));
  const threads = db.prepare('SELECT * FROM setting_threads WHERE setting_id = ? ORDER BY name').all(s.id)
    .filter(t => seen('thread', t.id))
    .map(t => ({ id: t.id, name: t.name, kind: t.kind, status: t.status, public_text: t.public_text || '',
      steps: Web.stepsOut(t.steps).filter(st => st.shown).map(st => ({ text: st.text, done: !!st.done })),
      deadline: t.deadline_shown ? (t.deadline || '') : '' }));
  const pcsHere = c.personal ? [{ id: ch.id, name: ch.name, chronicle_id: null }]
    : pcs(s.id).filter(p => p.chronicle_id === c.id).map(p => ({ id: p.id, name: p.name, chronicle_id: p.chronicle_id }));
  const keys = new Set([
    ...factions.map(f => 'faction:' + f.id), ...cast.map(k => 'cast:' + k.id), ...places.map(p => 'place:' + p.id),
    ...threads.map(t => 'thread:' + t.id), ...pcsHere.map(p => 'pc:' + p.id)]);
  const links = db.prepare('SELECT * FROM setting_links WHERE setting_id = ? ORDER BY id').all(s.id)
    .filter(l => keys.has(l.a_kind + ':' + l.a_id) && keys.has(l.b_kind + ':' + l.b_id) && (!l.hidden || seen('link', l.id)))
    .map(l => ({ id: l.id, a: { kind: l.a_kind, id: l.a_id }, b: { kind: l.b_kind, id: l.b_id }, type: l.type,
      direction: l.direction, strength: l.strength, label: l.label || '', hidden: false }));
  // This character's own Background ties, to things they know, and the ties
  // other player characters here made public (Backgrounds on the Web)
  const own = known.ties.filter(t => !t.hidden_target && (t.faction_id || t.cast_id || t.place_id));
  const others = db.prepare(`SELECT * FROM character_ties WHERE setting_id = ? AND shown = 1 AND character_id != ?
    AND character_id IN (${pcsHere.map(() => '?').join(',') || 'NULL'})`).all(s.id, ch.id, ...pcsHere.map(p => p.id))
    .filter(t => (t.faction_id && keys.has('faction:' + t.faction_id)) || (t.cast_id && keys.has('cast:' + t.cast_id)) || (t.place_id && keys.has('place:' + t.place_id)));
  const ties = [...own, ...others]
    .map(t => ({ id: t.id, character_id: t.character_id, background: t.background, dots: t.dots, faction_id: t.faction_id || null, cast_id: t.cast_id || null, place_id: t.place_id || null }));
  const knownTarget = l => (l.faction_id && keys.has('faction:' + l.faction_id)) || (l.cast_id && keys.has('cast:' + l.cast_id)) || (l.place_id && keys.has('place:' + l.place_id));
  const otherLinks = db.prepare(`SELECT * FROM character_links WHERE setting_id = ? AND shown = 1 AND character_id != ?
    AND character_id IN (${pcsHere.map(() => '?').join(',') || 'NULL'})`).all(s.id, ch.id, ...pcsHere.map(p => p.id));
  const pcLinks = [...(known.links || []), ...otherLinks].filter(knownTarget).map(l => ({ id: l.id, character_id: l.character_id, kind: l.kind,
    cast_id: l.cast_id || null, place_id: l.place_id || null, faction_id: l.faction_id || null }));
  const portraits = Portraits.list(s.id).filter(p => keys.has(p.kind + ':' + p.id));
  // The cabals of this chronicle's player characters, with the members here
  const cabals = require('./cabals').forSetting(s.id, pcsHere.map(p => p.id)).filter(k => k.members.length)
    .map(k => ({ id: k.id, name: k.name, description: k.description, members: k.members }));
  return { setting: { id: s.id, name: s.name }, factions, cast, places, threads, links, players: { pcs: pcsHere, ties, links: pcLinks, cabals }, portraits };
}

module.exports = { access, characterFor, personalSetting, pcs, options, reveals, stageMap, tieOut, linkOut, actionOut, projectOut, tiedDots, turnBase, playerView };
