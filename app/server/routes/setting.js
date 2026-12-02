// Living setting, phase 1: factions, cast (setting NPCs) and faction relations.
// Mounted at /api/chronicles after the chronicles router. Storyteller (and admin)
// only: players get a filtered view in phase 5, built from an allow-list.
const express = require('express');
const db      = require('../db');
const S       = require('../setting');
const Turns   = require('../setting-turns');
const Engine  = require('../../public/js/setting-engine');
const Astro   = require('../../public/js/setting-astro');
const router  = express.Router();

const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); };

function loadChronicle(req, res, { write = false } = {}) {
  const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'Chronicle not found' }); return null; }
  if (c.user_id !== req.session.userId && req.session.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden' }); return null;
  }
  if (write && c.is_active === 0) { res.status(400).json({ error: 'This chronicle is inactive.' }); return null; }
  return c;
}

const getFaction = (cid, fid) => db.prepare('SELECT * FROM setting_factions WHERE id = ? AND chronicle_id = ?').get(fid, cid);
const getCast    = (cid, kid) => db.prepare('SELECT * FROM setting_cast WHERE id = ? AND chronicle_id = ?').get(kid, cid);

// Would making `parentId` the parent of `fid` create a loop?
function createsCycle(cid, fid, parentId) {
  let cur = parentId;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === fid) return true;
    cur = getFaction(cid, cur)?.parent_id || null;
  }
  return false;
}

// Check the foreign ids in a sanitised faction against this chronicle
function checkFactionRefs(cid, v, fid = null) {
  if (v.parent_id != null) {
    if (!getFaction(cid, v.parent_id)) return 'That parent faction is not in this chronicle.';
    if (fid && (v.parent_id === fid || createsCycle(cid, fid, v.parent_id))) return 'A faction cannot sit under itself.';
  }
  if (v.leader_cast_id != null && !getCast(cid, v.leader_cast_id)) return 'That leader is not in this chronicle\'s cast.';
  return null;
}
function checkCastRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this chronicle.';
  if (v.character_id != null) {
    const ch = db.prepare('SELECT id FROM characters WHERE id = ? AND chronicle_id = ? AND is_npc = 1').get(v.character_id, cid);
    if (!ch) return 'Only this chronicle\'s NPC sheets can be linked.';
  }
  return null;
}

function insert(table, cid, v) {
  const cols = ['chronicle_id', ...Object.keys(v)];
  return db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(cid, ...Object.values(v)).lastInsertRowid;
}
function update(table, id, v) {
  const keys = Object.keys(v);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .run(...Object.values(v), id);
}

function settingPayload(c) {
  const factions = db.prepare('SELECT * FROM setting_factions WHERE chronicle_id = ? ORDER BY archived, line, name').all(c.id).map(S.factionOut);
  const cast = db.prepare('SELECT * FROM setting_cast WHERE chronicle_id = ? ORDER BY name').all(c.id);
  const relations = db.prepare('SELECT faction_a, faction_b, value, note FROM setting_relations WHERE chronicle_id = ?').all(c.id);
  const npc_sheets = db.prepare('SELECT id, name FROM characters WHERE chronicle_id = ? AND is_npc = 1 ORDER BY name').all(c.id);
  const events = db.prepare('SELECT * FROM setting_events WHERE chronicle_id = ? ORDER BY date, id').all(c.id);
  const sessions = db.prepare(`SELECT id, number, title, status, ingame_start, ingame_end, started_at
                               FROM chronicle_sessions WHERE chronicle_id = ? ORDER BY number`).all(c.id);
  const goals = db.prepare('SELECT * FROM setting_goals WHERE chronicle_id = ? ORDER BY id').all(c.id).map(S.goalOut);
  const turns = db.prepare(`SELECT id, from_date, to_date, status, report, created_at, committed_at
                            FROM setting_turns WHERE chronicle_id = ? ORDER BY id DESC LIMIT 100`).all(c.id);
  return {
    chronicle: { id: c.id, name: c.name, year: c.year, setting: c.setting, is_active: c.is_active },
    calendar: S.calendarOut(c),
    factions, cast, relations, npc_sheets, events, sessions, goals, turns,
  };
}

// ── GET /:id/setting — everything the Storyteller's setting workspace needs ──
router.get('/:id/setting', (req, res) => {
  try {
    const c = loadChronicle(req, res); if (!c) return;
    res.json(settingPayload(c));
  } catch (err) { fail(res, err); }
});

// ── Factions ─────────────────────────────────────────────────────────────────
router.post('/:id/setting/factions', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeFaction(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkFactionRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_factions', c.id, r.value);
    res.status(201).json(S.factionOut(getFaction(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/factions/:fid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const f = getFaction(c.id, req.params.fid);
    if (!f) return res.status(404).json({ error: 'Faction not found' });
    const r = S.sanitizeFaction(req.body, f);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkFactionRefs(c.id, r.value, f.id);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_factions', f.id, r.value);
    res.json(S.factionOut(getFaction(c.id, f.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/factions/:fid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const f = getFaction(c.id, req.params.fid);
    if (!f) return res.status(404).json({ error: 'Faction not found' });
    // Child factions and cast are kept, unattached (ON DELETE SET NULL); relations go (CASCADE)
    db.prepare('DELETE FROM setting_factions WHERE id = ?').run(f.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Cast ─────────────────────────────────────────────────────────────────────
router.post('/:id/setting/cast', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeCast(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_cast', c.id, r.value);
    res.status(201).json(getCast(c.id, id));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/cast/:kid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    const r = S.sanitizeCast(req.body, k);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkCastRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_cast', k.id, r.value);
    res.json(getCast(c.id, k.id));
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/cast/:kid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const k = getCast(c.id, req.params.kid);
    if (!k) return res.status(404).json({ error: 'Cast member not found' });
    db.transaction(() => {
      db.prepare('UPDATE setting_factions SET leader_cast_id = NULL WHERE chronicle_id = ? AND leader_cast_id = ?').run(c.id, k.id);
      db.prepare('DELETE FROM setting_cast WHERE id = ?').run(k.id);
    })();
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Relations: PUT { a, b, value, note } — value 0 with no note clears the pair ──
router.put('/:id/setting/relations', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const key = S.relationKey(req.body.a, req.body.b);
    if (!key) return res.status(400).json({ error: 'Pick two different factions.' });
    if (!getFaction(c.id, key[0]) || !getFaction(c.id, key[1])) return res.status(400).json({ error: 'Both factions must be in this chronicle.' });
    const value = S.sanitizeRelationValue(req.body.value);
    const note = String(req.body.note ?? '').slice(0, 2000);
    if (value === 0 && !note.trim()) {
      db.prepare('DELETE FROM setting_relations WHERE faction_a = ? AND faction_b = ?').run(...key);
    } else {
      db.prepare(`INSERT INTO setting_relations (chronicle_id, faction_a, faction_b, value, note) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(faction_a, faction_b) DO UPDATE SET value = excluded.value, note = excluded.note`)
        .run(c.id, key[0], key[1], value, note);
    }
    res.json({ faction_a: key[0], faction_b: key[1], value, note });
  } catch (err) { fail(res, err); }
});

// ── Calendar: PUT { now?, start?, rules? } ───────────────────────────────────
// Phase 3 will roll faction goals when `now` moves forward; for now it is set
// directly, backwards included, so a mistake can be corrected.
router.put('/:id/setting/calendar', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeCalendar(req.body, c);
    if (!r.ok) return res.status(400).json({ error: r.error });
    if ('calendar_now' in r.value && r.value.calendar_now !== c.calendar_now && draftTurn(c.id)) {
      return res.status(409).json({ error: 'A turn is waiting for review. Commit or discard it before moving the date.' });
    }
    const v = r.value;
    // The first time a date is set, it is also where the chronicle began
    if (v.calendar_now && !c.calendar_start && !('calendar_start' in v)) v.calendar_start = v.calendar_now;
    const keys = Object.keys(v);
    if (keys.length) db.prepare(`UPDATE chronicles SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`).run(...Object.values(v), c.id);
    res.json(S.calendarOut(db.prepare('SELECT * FROM chronicles WHERE id = ?').get(c.id)));
  } catch (err) { fail(res, err); }
});

// ── Events ───────────────────────────────────────────────────────────────────
const getEvent = (cid, eid) => db.prepare('SELECT * FROM setting_events WHERE id = ? AND chronicle_id = ?').get(eid, cid);
function checkEventRefs(cid, v) {
  if (v.faction_id != null && !getFaction(cid, v.faction_id)) return 'That faction is not in this chronicle.';
  return null;
}

router.post('/:id/setting/events', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeEvent(req.body);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkEventRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_events', c.id, r.value);
    res.status(201).json(getEvent(c.id, id));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/events/:eid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const e = getEvent(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Event not found' });
    const r = S.sanitizeEvent(req.body, e);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkEventRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_events', e.id, r.value);
    res.json(getEvent(c.id, e.id));
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/events/:eid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const e = getEvent(c.id, req.params.eid);
    if (!e) return res.status(404).json({ error: 'Event not found' });
    db.prepare('DELETE FROM setting_events WHERE id = ?').run(e.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Goals ────────────────────────────────────────────────────────────────────
const getGoal = (cid, gid) => db.prepare('SELECT * FROM setting_goals WHERE id = ? AND chronicle_id = ?').get(gid, cid);
function checkGoalRefs(cid, v, existing = {}) {
  const fid = v.faction_id ?? existing.faction_id;
  const lead = getFaction(cid, fid);
  if (!lead) return 'That faction is not in this chronicle.';
  const tf = 'target_faction_id' in v ? v.target_faction_id : existing.target_faction_id;
  if (tf != null) {
    if (tf === fid) return 'A faction cannot target itself.';
    if (!getFaction(cid, tf)) return 'That target faction is not in this chronicle.';
  }
  for (const l of v.leverage ? JSON.parse(v.leverage) : []) {
    if (!getCast(cid, l.cast_id)) return 'An NPC lending a hand is not in this chronicle.';
  }
  const parts = v.participants ? JSON.parse(v.participants) : (S.goalOut(existing).participants || []);
  const tiers = [lead.tier];
  for (const id of parts) {
    if (id === fid) return 'A faction cannot be its own ally on a goal.';
    const f = getFaction(cid, id);
    if (!f) return 'An allied faction is not in this chronicle.';
    tiers.push(f.tier);
  }
  const scope = v.scope ?? existing.scope;
  if (!Engine.scopeAllowed(scope, tiers)) {
    return `${Engine.SCOPES[scope].label} goals need a Tier ${Engine.SCOPES[scope].minTier} faction, or allies of that size.`;
  }
  return null;
}

router.post('/:id/setting/goals', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const r = S.sanitizeGoal(req.body, null, c.calendar_now);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkGoalRefs(c.id, r.value);
    if (bad) return res.status(400).json({ error: bad });
    const id = insert('setting_goals', c.id, r.value);
    res.status(201).json(S.goalOut(getGoal(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.put('/:id/setting/goals/:gid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const g = getGoal(c.id, req.params.gid);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    const r = S.sanitizeGoal(req.body, g, c.calendar_now);
    if (!r.ok) return res.status(400).json({ error: r.error });
    const bad = checkGoalRefs(c.id, r.value, g);
    if (bad) return res.status(400).json({ error: bad });
    update('setting_goals', g.id, r.value);
    res.json(S.goalOut(getGoal(c.id, g.id)));
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/goals/:gid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const g = getGoal(c.id, req.params.gid);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    db.prepare('DELETE FROM setting_goals WHERE id = ?').run(g.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

// ── Turns ────────────────────────────────────────────────────────────────────
const draftTurn = cid => db.prepare("SELECT * FROM setting_turns WHERE chronicle_id = ? AND status = 'draft'").get(cid);
const getTurn = (cid, tid) => db.prepare('SELECT * FROM setting_turns WHERE id = ? AND chronicle_id = ?').get(tid, cid);
const parseJSON = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

// The state a turn simulates from
function loadBase(cid) {
  const factions = {};
  for (const f of db.prepare('SELECT * FROM setting_factions WHERE chronicle_id = ?').all(cid).map(S.factionOut)) factions[f.id] = f;
  const cast = {};
  for (const k of db.prepare('SELECT id, name, status FROM setting_cast WHERE chronicle_id = ?').all(cid)) cast[k.id] = k;
  return {
    factions, cast,
    goals: db.prepare('SELECT * FROM setting_goals WHERE chronicle_id = ? ORDER BY id').all(cid).map(S.goalOut),
    relations: db.prepare('SELECT faction_a, faction_b, value FROM setting_relations WHERE chronicle_id = ?').all(cid),
  };
}

// Simulate a draft, persisting any dice it had to roll for new entries
function draftView(c, t) {
  const base = loadBase(c.id);
  const params = parseJSON(t.params, {});
  params.entries ||= {};
  const sim = Turns.simulate(base, t.from_date, t.to_date, params);
  if (Object.keys(sim.seeds).length) {
    for (const [k, v] of Object.entries(sim.seeds)) params.entries[k] = { ...(params.entries[k] || {}), seeds: { ...(params.entries[k]?.seeds || {}), ...v } };
    db.prepare('UPDATE setting_turns SET params = ? WHERE id = ?').run(JSON.stringify(params), t.id);
  }
  return { base, sim, view: { id: t.id, status: 'draft', from_date: t.from_date, to_date: t.to_date, entries: sim.entries, summary: Turns.summarise(base, sim.state) } };
}
function turnOut(c, t) {
  if (t.status === 'draft') return draftView(c, t).view;
  const r = parseJSON(t.results, {});
  return { id: t.id, status: t.status, from_date: t.from_date, to_date: t.to_date, report: t.report, committed_at: t.committed_at, entries: r.entries || [], summary: r.summary || { factions: [], goals: [] } };
}

// A plain-text report the Storyteller can edit before committing
function defaultReport(view) {
  const lines = [];
  const outcomeText = e => e.type === 'deadline' ? (e.outcome === 'missed' ? 'missed its deadline' : 'met its deadline')
    : e.outcome === 'botch' ? 'botched' : e.outcome === 'success' ? `${e.successes} success${e.successes === 1 ? '' : 'es'}` : 'no progress';
  for (const e of view.entries) {
    if (!e.included || e.skipped) continue;
    lines.push(`${e.date}  ${e.faction_name}: ${e.goal_title} (${outcomeText(e)}${e.type === 'roll' ? `, ${e.progress_after}` : ''})`);
    for (const f of e.flags) lines.push(`           ${f}`);
  }
  const done = view.summary.goals.filter(g => g.status !== g.status_from);
  if (done.length) { lines.push(''); for (const g of done) lines.push(`${g.title}: ${g.status}.`); }
  return lines.join('\n');
}

router.post('/:id/setting/turns', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    if (!c.calendar_now) return res.status(400).json({ error: 'Set the in-game date before advancing time.' });
    if (draftTurn(c.id)) return res.status(409).json({ error: 'A turn is already waiting for review.' });
    const to = S.sanitizeDate(req.body?.to);
    if (!to) return res.status(400).json({ error: 'Advance to a real date.' });
    if (to <= c.calendar_now) return res.status(400).json({ error: 'A turn must move time forward.' });
    if (Astro.diffDays(c.calendar_now, to) > Turns.MAX_WINDOW_DAYS) return res.status(400).json({ error: `A turn can cover at most ${Turns.MAX_WINDOW_DAYS} days.` });
    const id = db.prepare('INSERT INTO setting_turns (chronicle_id, from_date, to_date) VALUES (?, ?, ?)').run(c.id, c.calendar_now, to).lastInsertRowid;
    res.status(201).json(turnOut(c, getTurn(c.id, id)));
  } catch (err) { fail(res, err); }
});

router.get('/:id/setting/turns/:tid', (req, res) => {
  try {
    const c = loadChronicle(req, res); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    const out = turnOut(c, t);
    if (t.status === 'draft') out.report_suggestion = defaultReport(out);
    res.json(out);
  } catch (err) { fail(res, err); }
});

// PATCH { key, reroll?, override? ({successes, botch} | null), included?, spend?, note? }
router.patch('/:id/setting/turns/:tid/entries', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'Only a draft turn can be changed.' });
    const b = req.body || {};
    const known = Turns.schedule(loadBase(c.id).goals, t.from_date, t.to_date).some(e => e.key === b.key);
    if (!known) return res.status(400).json({ error: 'That roll is not part of this turn.' });
    const params = parseJSON(t.params, {}); params.entries ||= {};
    const e = { ...(params.entries[b.key] || {}) };
    if (b.reroll) delete e.seeds;
    if ('override' in b) {
      if (b.override == null) delete e.override;
      else e.override = { successes: Math.max(0, Math.min(99, parseInt(b.override.successes, 10) || 0)), botch: !!b.override.botch };
    }
    if ('included' in b) e.included = !!b.included;
    if ('spend' in b) e.spend = !!b.spend;
    if ('note' in b) e.note = String(b.note ?? '').slice(0, 2000);
    params.entries[b.key] = e;
    db.prepare('UPDATE setting_turns SET params = ? WHERE id = ?').run(JSON.stringify(params), t.id);
    const out = turnOut(c, getTurn(c.id, t.id));
    out.report_suggestion = defaultReport(out);
    res.json(out);
  } catch (err) { fail(res, err); }
});

router.delete('/:id/setting/turns/:tid', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'Only a draft turn can be discarded. Undo a committed one instead.' });
    db.prepare('DELETE FROM setting_turns WHERE id = ?').run(t.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

const FACTION_FIELDS = ['assets', 'stability', 'exposure'];
const GOAL_FIELDS = ['progress', 'status', 'next_roll', 'completed_on'];

router.post('/:id/setting/turns/:tid/commit', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'draft') return res.status(409).json({ error: 'This turn is not a draft.' });
    if (c.calendar_now !== t.from_date) return res.status(409).json({ error: 'The date has moved since this turn was drafted. Discard it and advance again.' });
    const { base, sim, view } = draftView(c, t);
    const next = Turns.nextRolls(base.goals, t.from_date, t.to_date);
    const report = String(req.body?.report ?? '').slice(0, 20000) || defaultReport(view);
    db.transaction(() => {
      // Snapshot every row the turn touches, so it can be undone
      const snap = { calendar_now: c.calendar_now, factions: {}, goals: {} };
      for (const [id, f] of Object.entries(sim.state.factions)) {
        const b = base.factions[id];
        if (FACTION_FIELDS.some(k => JSON.stringify(b[k]) !== JSON.stringify(f[k]))) {
          snap.factions[id] = { assets: JSON.stringify(b.assets), stability: b.stability, exposure: b.exposure };
          db.prepare('UPDATE setting_factions SET assets = ?, stability = ?, exposure = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(JSON.stringify(f.assets), f.stability, f.exposure, +id);
        }
      }
      for (const g of base.goals) {
        const s2 = sim.state.goals[g.id];
        const after = { progress: s2.progress, status: s2.status, next_roll: next[g.id] ?? g.next_roll, completed_on: s2.completed_on || '' };
        if (GOAL_FIELDS.some(k => after[k] !== g[k])) {
          snap.goals[g.id] = Object.fromEntries(GOAL_FIELDS.map(k => [k, g[k]]));
          db.prepare('UPDATE setting_goals SET progress = ?, status = ?, next_roll = ?, completed_on = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(after.progress, after.status, after.next_roll, after.completed_on, g.id);
        }
      }
      const ins = db.prepare(`INSERT INTO setting_rolls (chronicle_id, turn_id, goal_id, faction_id, date, kind, pool, difficulty, dice, successes, outcome, detail)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const e of sim.entries) {
        if (!e.included || e.skipped) continue;
        const lead = e.rolls?.[0];
        ins.run(c.id, t.id, e.goal_id, e.faction_id, e.date, e.type, lead ? lead.dice.length : 0, e.difficulty || 0,
          JSON.stringify(lead ? lead.dice : []), e.successes || 0, e.outcome || '',
          JSON.stringify({ rolls: e.rolls || [], effects: e.effects, flags: e.flags, override: e.override, spend: e.spend, note: e.note }));
      }
      db.prepare('UPDATE chronicles SET calendar_now = ? WHERE id = ?').run(t.to_date, c.id);
      db.prepare("UPDATE setting_turns SET status = 'committed', results = ?, snapshot = ?, report = ?, committed_at = CURRENT_TIMESTAMP WHERE id = ?")
        .run(JSON.stringify({ entries: sim.entries, summary: view.summary }), JSON.stringify(snap), report, t.id);
    })();
    res.json(turnOut(c, getTurn(c.id, t.id)));
  } catch (err) { fail(res, err); }
});

// Undo the latest committed turn: restore every row it changed and the date
router.post('/:id/setting/turns/:tid/undo', (req, res) => {
  try {
    const c = loadChronicle(req, res, { write: true }); if (!c) return;
    const t = getTurn(c.id, req.params.tid);
    if (!t) return res.status(404).json({ error: 'Turn not found' });
    if (t.status !== 'committed') return res.status(409).json({ error: 'Only a committed turn can be undone.' });
    const latest = db.prepare("SELECT MAX(id) AS id FROM setting_turns WHERE chronicle_id = ? AND status = 'committed'").get(c.id).id;
    if (latest !== t.id) return res.status(409).json({ error: 'Only the most recent turn can be undone.' });
    if (draftTurn(c.id)) return res.status(409).json({ error: 'Discard the turn waiting for review first.' });
    const snap = parseJSON(t.snapshot, {});
    db.transaction(() => {
      for (const [id, f] of Object.entries(snap.factions || {})) {
        db.prepare('UPDATE setting_factions SET assets = ?, stability = ?, exposure = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND chronicle_id = ?')
          .run(f.assets, f.stability, f.exposure, +id, c.id);
      }
      for (const [id, g] of Object.entries(snap.goals || {})) {
        db.prepare('UPDATE setting_goals SET progress = ?, status = ?, next_roll = ?, completed_on = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND chronicle_id = ?')
          .run(g.progress, g.status, g.next_roll, g.completed_on, +id, c.id);
      }
      db.prepare('DELETE FROM setting_rolls WHERE turn_id = ?').run(t.id);
      db.prepare('UPDATE chronicles SET calendar_now = ? WHERE id = ?').run(t.from_date, c.id);
      db.prepare("UPDATE setting_turns SET status = 'undone' WHERE id = ?").run(t.id);
    })();
    res.json({ ok: true, calendar_now: t.from_date });
  } catch (err) { fail(res, err); }
});

module.exports = router;
