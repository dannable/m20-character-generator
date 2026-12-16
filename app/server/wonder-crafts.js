// Wonders in the making (WONDERS-PLAN-2026-12-15, phase 3): what is stored, who
// may do what, and paying for it. js/wonder-craft.js has the rules.
//
// In a chronicle the Storyteller approves each design and sets the foundation's
// target. Where the chronicle's setting gives its players downtime actions, the
// work is done with those and resolved in a turn (setting-turns.js, kind
// `craft`). Anywhere else it is rolled from the sheet.
'use strict';
const db = require('./db');
const ST = require('./storytellers');
const Dice = require('./dice');
const Rolls = require('./session-rolls');
const Wonders = require('./wonders');
const Kinds = require('../public/js/kinds');
const Downtime = require('../public/js/setting-downtime');
const Tables = require('../public/js/setting-tables');
const W = require('../public/js/wonder-rules.js');
const C = require('../public/js/wonder-craft.js');

const MAX_OPEN = 20;
const json = (s, d) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s) ?? d; } catch { return d; } };
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const get = id => db.prepare('SELECT * FROM characters WHERE id = ?').get(id);

// 'st' runs the character's chronicle. 'player' owns one in a chronicle. 'owner'
// answers to nobody: no chronicle, or an NPC of their own. null may not look.
function roleOf(req, row) {
  const me = req.session.userId, admin = req.session.role === 'admin', mine = row.user_id === me;
  if (row.is_npc) return mine || admin || ST.mayNpc(row, me) ? 'owner' : null;
  if (!row.chronicle_id) return mine || admin ? 'owner' : null;
  const chron = db.prepare('SELECT id, user_id FROM chronicles WHERE id = ?').get(row.chronicle_id);
  if (chron && ST.isST(chron, me)) return 'st';
  return mine ? 'player' : admin ? 'st' : null;
}
const canCraft = row => Kinds.has(row.character_type, 'arete');

// The setting whose downtime this character's work takes, if any
function downtimeOf(row) {
  if (row.is_npc || !row.chronicle_id) return null;
  const s = db.prepare('SELECT s.id, s.setting_options FROM chronicles c JOIN settings s ON s.id = c.setting_id WHERE c.id = ?').get(row.chronicle_id);
  const per = s ? Tables.sanitizeOptions(json(s.setting_options, {})).actions_per_turn : 0;
  return per ? { setting_id: s.id, per, used: db.prepare("SELECT COUNT(*) n FROM downtime_actions WHERE character_id = ? AND status = 'submitted'").get(row.id).n } : null;
}

// What the rules need of a character
function makerOf(row) {
  const states = json(row.wonder_state, {}), char = { ...row, wonders: json(row.wonders, []), gear: json(row.gear, []) };
  const vessels = W.owned(char).map(o => {
    const t = W.traits(o, o.custom ? null : Wonders.catalogueOf(char, o.name), states[o.key]), s = W.stateOf(t, states[o.key]);
    return t.vessel && !s.broken ? { key: o.key, name: o.name, q: s.q, p: s.p } : null;
  }).filter(Boolean);
  return { name: row.name, arete: Number(row.arete) || 0, spheres: json(row.spheres, {}), quintessence: Number(row.quintessence) || 0, paradox: Number(row.paradox) || 0,
    willpower: Number(row.willpower) || 5, willpower_spent: Number(row.willpower_spent) || 0, vessels,
    traits: Downtime.traits(row).filter(t => t.key.startsWith('attr.') || t.key.startsWith('abil.')) };
}

const rowOut = r => ({ id: r.id, character_id: r.character_id, name: r.name, description: r.description, design: W.sanitize(json(r.design, null)), status: r.status,
  state: json(r.state, {}), override: !!r.override, st_note: r.st_note });
const one = (charId, id) => { const r = db.prepare('SELECT * FROM wonder_crafts WHERE id = ? AND character_id = ?').get(id, charId); return r && rowOut(r); };
const open = charId => db.prepare("SELECT * FROM wonder_crafts WHERE character_id = ? AND status NOT IN ('complete', 'abandoned') ORDER BY id").all(charId).map(rowOut);
const save = (id, o) => { const k = Object.keys(o); db.prepare(`UPDATE wonder_crafts SET ${k.map(x => x + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...k.map(x => o[x] && typeof o[x] === 'object' ? JSON.stringify(o[x]) : o[x]), id); };

// Everything the cards show
function view(row, role) {
  const dt = downtimeOf(row), queued = db.prepare("SELECT id, craft_id, opts FROM downtime_actions WHERE character_id = ? AND status = 'submitted' AND craft_id IS NOT NULL").all(row.id);
  return { role, name: row.name, can_craft: canCraft(row) && !row.is_draft, downtime: dt && { per: dt.per, left: Math.max(0, dt.per - dt.used) }, maker: makerOf(row),
    crafts: open(row.id).map(c => ({ ...c, queued: queued.filter(q => q.craft_id === c.id).map(q => ({ id: q.id, step: json(q.opts, {}).step })) })) };
}
// What the sheet keeps of a character that crafting can change
function sheetPart(id) {
  const r = get(id);
  return { quintessence: r.quintessence, paradox: r.paradox, willpower: r.willpower, willpower_spent: r.willpower_spent, gear: json(r.gear, []), wonder_state: json(r.wonder_state, {}) };
}

// ── Paying, and giving back ──
// Only differences are stored, so undoing a turn can't wipe out what has
// changed on the sheet since.
function bill(before, after, made = []) {
  const d = k => (Number(after[k]) || 0) - (Number(before[k]) || 0), vessels = {};
  for (const v of after.vessels || []) { const was = (before.vessels || []).find(x => x.key === v.key); if (was && was.q !== v.q) vessels[v.key] = v.q - was.q; }
  return { quintessence: d('quintessence'), paradox: d('paradox'), willpower: d('willpower'), willpower_spent: d('willpower_spent'), vessels, made };
}
function settle(charId, b, back = false) {
  const row = get(charId); if (!row) return;
  const sign = back ? -1 : 1, clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n)), now = makerOf(row);
  const willpower = clamp(now.willpower + sign * b.willpower, 1, 10), paradox = clamp(now.paradox + sign * b.paradox, 0, 20);
  const states = json(row.wonder_state, {}); let gear = json(row.gear, []); if (!Array.isArray(gear)) gear = [];
  for (const [key, n] of Object.entries(b.vessels || {})) { const v = now.vessels.find(x => x.key === key); if (v) states[key] = { ...states[key], q: Math.max(0, v.q + sign * n), p: v.p }; }
  for (const x of b.made || []) {
    const key = `g:${x.item.wonder.id}`;
    gear = gear.filter(g => g?.wonder?.id !== x.item.wonder.id);
    if (back) delete states[key];
    else { gear.push(x.item); if (x.play) states[key] = x.play; }
  }
  db.prepare('UPDATE characters SET quintessence = ?, paradox = ?, willpower = ?, willpower_spent = ?, gear = ?, wonder_state = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(clamp(now.quintessence + sign * b.quintessence, 0, 20 - paradox), paradox, willpower, clamp(now.willpower_spent + sign * b.willpower_spent, 0, willpower), JSON.stringify(gear), JSON.stringify(W.cleanStates(states)), charId);
  // An edit waiting for approval is a copy of the sheet from when it was sent.
  // It pays too, or approving it would refund this and lose the Wonder.
  for (const e of db.prepare("SELECT id, char_snapshot FROM pending_edits WHERE character_id = ? AND status = 'pending'").all(charId)) {
    const snap = json(e.char_snapshot, {}), top = { quintessence: 20, paradox: 20, willpower: 10, willpower_spent: 10 };
    for (const k of Object.keys(top)) if (snap[k] != null) snap[k] = clamp(Number(snap[k]) + sign * b[k], k === 'willpower' ? 1 : 0, top[k]);
    if (snap.wonder_state != null) {
      const was = json(snap.wonder_state, {});
      for (const key of [...Object.keys(b.vessels || {}), ...(b.made || []).map(x => `g:${x.item.wonder.id}`)]) { if (states[key]) was[key] = states[key]; else delete was[key]; }
      snap.wonder_state = JSON.stringify(was);
    }
    if (snap.gear != null && (b.made || []).length) {
      const ids = b.made.map(x => x.item.wonder.id), list = json(snap.gear, []);
      snap.gear = JSON.stringify([...(Array.isArray(list) ? list : []).filter(g => !ids.includes(g?.wonder?.id)), ...(back ? [] : b.made.map(x => x.item))]);
    }
    db.prepare('UPDATE pending_edits SET char_snapshot = ? WHERE id = ?').run(JSON.stringify(snap), e.id);
  }
}
const productOf = (c, state, maker) => C.product({ id: `craft${c.id}`, name: c.name, description: c.description, design: c.design, state, maker });

// A page left open while a Wonder was finished still has the old gear list.
// Saving it must not lose the Wonder: only Remove on its card takes one off.
function keepMade(existing, gear, removed) {
  if (!Array.isArray(gear)) return gear;
  const lost = json(existing.gear, []).filter(g => /^craft\d+$/.test(g?.wonder?.id || '') && g.wonder.id !== removed && !gear.some(x => x?.wonder?.id === g.wonder.id));
  return lost.length ? [...gear, ...lost] : gear;
}

// ── What people do with them. Each returns { status, error } or { status, … } ──
const no = (status, error) => ({ status, error });
function propose(row, role, body) {
  if (!canCraft(row)) return no(400, 'Only a mage can make a Wonder.');
  if (row.is_draft) return no(409, 'Finish building the character first.');
  if (open(row.id).length >= MAX_OPEN) return no(409, `That is as many as can be in the making at once (${MAX_OPEN}).`);
  const name = str(body.name, 80), design = W.sanitize(body.design);
  if (!name) return no(400, 'Give it a name first.');
  if (!design) return no(400, 'Choose what kind of Wonder it is.');
  const id = Number(db.prepare('INSERT INTO wonder_crafts (character_id, name, description, design, state) VALUES (?, ?, ?, ?, ?)')
    .run(row.id, name, str(body.description, 1000), JSON.stringify(design), JSON.stringify(C.fresh(design))).lastInsertRowid);
  return { status: 201, id };
}
function redesign(row, role, c, body) {
  if (!['proposed', 'returned'].includes(c.status)) return no(409, 'Its design was settled when the work began.');
  const name = str(body.name, 80), design = W.sanitize(body.design);
  if (!name || !design) return no(400, name ? 'Choose what kind of Wonder it is.' : 'Give it a name first.');
  save(c.id, { name, description: str(body.description, 1000), design, state: C.fresh(design), status: 'proposed' });
  return { status: 200, id: c.id };
}
// The Storyteller approves a design, or changes the numbers later. Somebody
// without one sets their own.
function settings(row, role, c, body) {
  if (role === 'player') return no(403, 'Your Storyteller sets this.');
  if (c.status === 'ruined') return no(409, 'It was destroyed. Start it again first.');
  const had = c.state, s = C.settings(c.design, { target: body.target ?? had.foundation.target, difficulty: body.difficulty ?? had.foundation.difficulty, investment: body.investment ?? had.investment }), state = { ...c.state, ...s };
  if (c.status === 'active' && body.progress != null && body.progress !== '') state.progress = Math.max(0, Math.min(C.target(c.design, state) - 1, parseInt(body.progress, 10) || 0));
  if (state.progress >= C.target(c.design, state)) state.progress = C.target(c.design, state) - 1;
  save(c.id, { status: 'active', state, override: role === 'st' && body.override ? 1 : 0, st_note: role === 'st' ? str(body.note, 1000) : c.st_note });
  return { status: 200, id: c.id };
}
function sendBack(row, role, c, body) {
  if (role !== 'st') return no(403, 'Only the Storyteller can send it back.');
  if (c.status !== 'proposed') return no(409, 'It isn’t waiting for approval.');
  save(c.id, { status: 'returned', st_note: str(body.note, 1000) });
  return { status: 200, id: c.id };
}
function restart(row, role, c) {
  if (c.status !== 'ruined') return no(409, 'It is still in the making.');
  save(c.id, { status: 'active', state: { ...C.fresh(c.design), foundation: c.state.foundation, investment: c.state.investment } });
  return { status: 200, id: c.id };
}
function abandon(row, role, c) {
  db.transaction(() => {
    db.prepare("DELETE FROM downtime_actions WHERE craft_id = ? AND status = 'submitted'").run(c.id);
    save(c.id, { status: 'abandoned' });
  })();
  return { status: 200, id: c.id };
}
// Roll for it now, or spend a downtime action on it
function work(row, role, c, body, userId, roll = Dice.roll) {
  if (c.status !== 'active') return no(409, { proposed: 'It is waiting for your Storyteller.', returned: 'Your Storyteller sent it back. Change the design first.', ruined: 'It was destroyed.' }[c.status] || 'It is finished.');
  const maker = makerOf(row), dt = role === 'player' ? downtimeOf(row) : null;
  const step = C.steps(c.design).includes(body.step) ? body.step : c.state.step, choices = C.choices(step, body);
  if (dt) {
    if (C.steps(c.design).indexOf(step) < C.steps(c.design).indexOf(c.state.step)) return no(409, `The ${C.STEPS[step]} is already done.`);
    if (dt.used >= dt.per) return no(409, `You have used ${dt.per === 1 ? 'your downtime action' : `all ${dt.per} downtime actions`} for this turn.`);
    const bad = C.problem({ design: c.design, state: c.state, maker, choices, override: c.override });
    if (bad) return no(400, bad);
    db.prepare(`INSERT INTO downtime_actions (setting_id, character_id, kind, craft_id, traits, opts, difficulty, note) VALUES (?, ?, 'craft', ?, ?, ?, ?, ?)`)
      .run(dt.setting_id, row.id, c.id, JSON.stringify(choices.traits || []), JSON.stringify(choices), C.difficulty(c.design, c.state, choices).total, str(body.note, 2000));
    save(c.id, { state: { ...c.state, choices: { ...c.state.choices, [step]: choices } } });
    return { status: 201, id: c.id, queued: true };
  }
  if (step !== c.state.step) return no(409, 'It has moved on since this page was loaded.');
  const r = C.work({ design: c.design, state: c.state, maker, choices, override: c.override, roll, once: true });
  if (r.error) return no(409, r.error);
  const made = r.status === 'complete' ? [productOf(c, r.state, r.maker)] : [];
  const also = () => { save(c.id, { state: r.state, status: r.status }); settle(row.id, bill(maker, r.maker, made)); };
  const session = row.chronicle_id && Rolls.activeSession(row.chronicle_id);
  if (session) Rolls.record({ session, characterId: row.id, userId, label: `${c.name}: ${C.STEPS[r.step]}`, rollerName: row.name, result: r.rolls[0], also, hidden: !!row.is_npc, pool: { items: r.pool.parts.map(p => ({ key: p.key, label: p.label, value: p.n })), modifier: 0, wound: 0 } });
  else db.transaction(also)();
  return { status: 200, id: c.id, result: r.rolls[0], says: r.says, step: r.step, outcome: r.status, logged: !!session, sheet: sheetPart(row.id) };
}

// ── For a turn (setting-turns.js): crafts and makers as they are now ──
function turnBase(chars, actions) {
  const crafts = {}, makers = {};
  for (const a of actions) if (a.craft_id && !crafts[a.craft_id]) { const r = db.prepare('SELECT * FROM wonder_crafts WHERE id = ?').get(a.craft_id); if (r) crafts[r.id] = { ...rowOut(r), character_name: chars[r.character_id]?.name || '?' }; }
  for (const c of Object.values(crafts)) if (chars[c.character_id] && !makers[c.character_id]) makers[c.character_id] = makerOf(chars[c.character_id]);
  return { crafts, makers };
}
// Commit what a turn did; returns what undo() needs
function commit(base, state) {
  const snap = { crafts: {}, makers: {} };
  for (const [id, c] of Object.entries(state.crafts || {})) {
    const b = base.crafts[id];
    if (JSON.stringify(b.state) === JSON.stringify(c.state) && b.status === c.status) continue;
    snap.crafts[id] = { state: b.state, status: b.status }; save(+id, { state: c.state, status: c.status });
  }
  for (const [id, m] of Object.entries(state.makers || {})) {
    const b = bill(base.makers[id], m, (state.made || []).filter(x => x.character_id === +id).map(x => productOf(state.crafts[x.craft_id], x.state, x.maker)));
    if (b.quintessence || b.paradox || b.willpower || b.willpower_spent || b.made.length || Object.keys(b.vessels).length) { snap.makers[id] = b; settle(+id, b); }
  }
  return snap;
}
function undo(snap) {
  if (!snap) return;
  for (const [id, b] of Object.entries(snap.makers || {})) settle(+id, b, true);
  for (const [id, c] of Object.entries(snap.crafts || {})) if (db.prepare("SELECT 1 FROM wonder_crafts WHERE id = ? AND status != 'abandoned'").get(+id)) save(+id, c);
}
// Who has a design waiting, for the chronicle's page
const waiting = chronicleId => new Set(db.prepare("SELECT DISTINCT w.character_id id FROM wonder_crafts w JOIN characters c ON c.id = w.character_id WHERE c.chronicle_id = ? AND w.status = 'proposed'").all(chronicleId).map(r => r.id));
const names = charId => db.prepare('SELECT id, name FROM wonder_crafts WHERE character_id = ?').all(charId);

module.exports = { roleOf, view, one, propose, redesign, settings, sendBack, restart, abandon, work, keepMade, turnBase, commit, undo, waiting, names, makerOf, settle, bill };
