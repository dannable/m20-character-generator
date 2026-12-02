// Living setting, phase 5: what players may see and do (SETTING-PLAN §5).
// The player view is built from allow-lists below, never by stripping fields
// from the Storyteller's rows, so a new column can never leak by accident.
const db       = require('./db');
const S        = require('./setting');
const Downtime = require('../public/js/setting-downtime');
const Tables   = require('../public/js/setting-tables');

const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

// Storyteller or admin: 'st'. A player with a character in the chronicle: 'player'.
function access(req, res) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (c.user_id === req.session.userId || req.session.role === 'admin') return { c, role: 'st' };
  const mine = db.prepare('SELECT id FROM characters WHERE chronicle_id = ? AND user_id = ?').get(c.id, req.session.userId);
  if (!mine) { res.status(403).json({ error: 'Forbidden' }); return null; }
  return { c, role: 'player' };
}
// A character in this chronicle the user may act for (the ST may act for any)
function characterFor(a, req, id) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ? AND chronicle_id = ? AND (is_npc IS NULL OR is_npc = 0)').get(Number(id), a.c.id);
  if (!ch) return null;
  if (a.role !== 'st' && ch.user_id !== req.session.userId) return null;
  return ch;
}
const pcs = cid => db.prepare('SELECT id, name, user_id FROM characters WHERE chronicle_id = ? AND (is_npc IS NULL OR is_npc = 0) ORDER BY name').all(cid);
const options = c => Tables.sanitizeOptions(parse(c.setting_options, {}));

// ── Reveals ──
const reveals = cid => db.prepare('SELECT * FROM setting_reveals WHERE chronicle_id = ?').all(cid);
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
const tieOut = t => ({ id: t.id, character_id: t.character_id, background: t.background, dots: t.dots, faction_id: t.faction_id,
  cast_id: t.cast_id, place_id: t.place_id ?? null, note: t.note, threatened: !!t.threatened, threat_note: t.threat_note });
const actionOut = a => ({ id: a.id, character_id: a.character_id, kind: a.kind, faction_id: a.faction_id, goal_id: a.goal_id, tie_id: a.tie_id,
  project_id: a.project_id, traits: parse(a.traits, []), difficulty: a.difficulty, note: a.note, status: a.status, turn_id: a.turn_id,
  result: parse(a.result, {}), created_at: a.created_at });
const projectOut = p => ({ id: p.id, character_id: p.character_id, title: p.title, kind: p.kind, description: p.description,
  traits: parse(p.traits, []), difficulty: p.difficulty, target: p.target, progress: p.progress, all_or_nothing: !!p.all_or_nothing,
  status: p.status, st_note: p.st_note });

// Background dots already tied, per Background, for one character
function tiedDots(charId, excludeTie = null) {
  const out = {};
  for (const t of db.prepare('SELECT id, background, dots FROM character_ties WHERE character_id = ?').all(charId)) {
    if (t.id !== excludeTie) out[t.background] = (out[t.background] || 0) + t.dots;
  }
  return out;
}

// Everything the turn simulation needs about the players (phase 5)
function turnBase(cid) {
  const chars = {};
  for (const ch of db.prepare('SELECT * FROM characters WHERE chronicle_id = ?').all(cid)) chars[ch.id] = ch;
  const ties = {};
  for (const t of db.prepare('SELECT * FROM character_ties WHERE chronicle_id = ?').all(cid)) {
    ties[t.id] = { ...tieOut(t), threatened: t.threatened ? 1 : 0, character_name: chars[t.character_id]?.name || '?' };
  }
  const projects = {};
  for (const p of db.prepare('SELECT * FROM pc_projects WHERE chronicle_id = ?').all(cid)) {
    projects[p.id] = { ...projectOut(p), all_or_nothing: p.all_or_nothing ? 1 : 0, character_name: chars[p.character_id]?.name || '?' };
  }
  const actions = [];
  for (const a of db.prepare("SELECT * FROM downtime_actions WHERE chronicle_id = ? AND status = 'submitted' ORDER BY id").all(cid)) {
    const ch = chars[a.character_id]; if (!ch) continue;
    const tie = a.tie_id ? ties[a.tie_id] : null;
    actions.push({ ...actionOut(a), character_name: ch.name, pool: Downtime.pool(Downtime.traits(ch), parse(a.traits, []), tie) });
  }
  return { actions, projects, ties, reveals: reveals(cid) };
}

// ── The player's view ──
// `ch` is the character the view is for. Only fields named here go out.
function playerView(c, ch) {
  const st = stageMap(reveals(c.id), ch.id);
  const seen = (kind, id) => st[`${kind}:${id}`] || 0;
  const factions = db.prepare('SELECT * FROM setting_factions WHERE chronicle_id = ? AND archived = 0 ORDER BY name').all(c.id)
    .filter(f => seen('faction', f.id))
    .map(f => ({ id: f.id, name: f.name, line: f.line, kind: f.kind, public_text: f.public_text, standing: f.pc_standing }));
  const fset = new Set(factions.map(f => f.id));
  const cast = db.prepare('SELECT * FROM setting_cast WHERE chronicle_id = ? ORDER BY name').all(c.id)
    .filter(k => seen('cast', k.id))
    .map(k => ({ id: k.id, name: k.name, role: k.role, public_text: k.public_text, faction_id: fset.has(k.faction_id) ? k.faction_id : null }));
  const goals = db.prepare("SELECT * FROM setting_goals WHERE chronicle_id = ? AND status != 'abandoned' ORDER BY id").all(c.id)
    .filter(g => seen('goal', g.id))
    .map(g => {
      const stage = seen('goal', g.id);
      const out = { id: g.id, stage: Downtime.STAGES[Math.min(3, stage)], text: g.public_text || '' };
      if (stage >= 2) { out.title = g.title; out.faction_id = fset.has(g.faction_id) ? g.faction_id : null; }
      if (stage >= 3) { out.progress = g.progress; out.target = g.target; out.status = g.status; }
      return out;
    });
  // A place shows who holds it only if the player knows that faction
  const places = db.prepare('SELECT * FROM setting_places WHERE chronicle_id = ? ORDER BY name').all(c.id)
    .filter(p => seen('place', p.id))
    .map(p => ({ id: p.id, name: p.name, line: p.line, kind: p.kind, public_text: p.public_text, controller_id: fset.has(p.controller_id) ? p.controller_id : null }));
  const events = db.prepare('SELECT * FROM setting_events WHERE chronicle_id = ? ORDER BY date').all(c.id)
    .filter(e => seen('event', e.id))
    .map(e => ({ id: e.id, title: e.title, date: e.date, end_date: e.end_date, repeat: e.repeat, kind: e.kind, public_text: e.public_text }));
  const news = db.prepare("SELECT id, from_date, to_date, public_note FROM setting_turns WHERE chronicle_id = ? AND status = 'committed' AND public_note != '' ORDER BY id DESC LIMIT 50").all(c.id)
    .map(t => ({ id: t.id, from_date: t.from_date, date: t.to_date, text: t.public_note }));
  const cal = S.calendarOut(c);
  const ties = db.prepare('SELECT * FROM character_ties WHERE character_id = ? ORDER BY background, id').all(ch.id).map(t => {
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
  const actions = db.prepare('SELECT * FROM downtime_actions WHERE character_id = ? ORDER BY id DESC LIMIT 100').all(ch.id).map(a => {
    const o = actionOut(a);
    // Targets the player can no longer see are not named
    if (o.goal_id && !seen('goal', o.goal_id)) o.goal_id = null;
    if (o.faction_id && !fset.has(o.faction_id)) o.faction_id = null;
    o.result = { outcome: o.result.outcome || null, successes: o.result.successes ?? null, summary: o.result.summary || [], note: o.result.note || '' };
    return o;
  });
  const projects = db.prepare('SELECT * FROM pc_projects WHERE character_id = ? ORDER BY status, id').all(ch.id).map(projectOut);
  const opts = options(c);
  return {
    chronicle: { id: c.id, name: c.name, year: c.year, setting: c.setting, is_active: c.is_active },
    character: { id: ch.id, name: ch.name },
    calendar: { now: cal.now, rules: cal.rules },
    factions, cast, goals, events, news, ties, actions, projects, places,
    traits: Downtime.traits(ch),
    backgrounds: Object.fromEntries(Object.entries(parse(ch.backgrounds, {})).filter(([k, v]) => Downtime.TIE_BACKGROUNDS[k] && Number(v) > 0)),
    options: { actions_per_turn: opts.actions_per_turn },
    turn_waiting: !!db.prepare("SELECT 1 FROM setting_turns WHERE chronicle_id = ? AND status = 'draft'").get(c.id),
  };
}

module.exports = { access, characterFor, pcs, options, reveals, stageMap, tieOut, actionOut, projectOut, tiedDots, turnBase, playerView };
