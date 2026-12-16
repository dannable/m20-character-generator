// Custom Wonders as they are stored (a player's own, and a chronicle's): a name,
// a description, a price in points (`level`), and a design (js/wonder-rules.js)
// when it was made with one. A design sets the price.
'use strict';
const fs = require('fs'), path = require('path');
const db = require('./db');
const Dice = require('./dice');
const Rolls = require('./session-rolls');
const W = require('../public/js/wonder-rules.js');

// [name, description, level, design JSON or null], or null without a name
function fields(body) {
  const { name, description, level, design } = body || {};
  if (typeof name !== 'string' || !name.trim()) return null;
  const d = W.sanitize(design);
  return [name.trim().slice(0, 80), String(description || '').trim().slice(0, 1000),
    d ? W.compute(d).points : Math.min(Math.max(parseInt(level, 10) || 1, 1), W.LIMITS.maxPoints), d ? JSON.stringify(d) : null];
}
const designOf = row => { try { return W.sanitize(JSON.parse(row.design || 'null')); } catch { return null; } };
const out = row => row && { ...row, design: designOf(row) };
// The lines its encyclopedia page gets
const stats = row => { const d = designOf(row); return d ? W.toStats(d) : [['Background cost', row.level]]; };


// ── A character's Wonders, in play ──
let _book = null;
const book = () => _book || (_book = new Map(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'wonders.json'), 'utf8')).map(w => [w.name, w])));
// Its catalogue entry, looked up as the sheet does: the books, then its owner's
// own, then its chronicle's
function catalogueOf(char, name) {
  const b = book().get(name); if (b) return b;
  const row = db.prepare('SELECT * FROM custom_wonders WHERE user_id = ? AND name = ?').get(char.user_id, name)
    || (char.chronicle_id && db.prepare('SELECT * FROM chronicle_custom_wonders WHERE chronicle_id = ? AND name = ?').get(char.chronicle_id, name));
  return row ? { background_cost: row.level, design: designOf(row) } : null;
}
const json = (s, d) => { try { return JSON.parse(s) || d; } catch { return d; } };

// Roll a Wonder: its charge, its Paradox and the roll itself, all or nothing.
// Returns { status, error } or what the sheet needs to redraw.
function use(row, body, userId, roll = Dice.roll) {
  const char = { ...row, wonders: json(row.wonders, []), gear: json(row.gear, []) }, states = W.cleanStates(json(row.wonder_state, {}));
  const o = W.owned(char).find(x => x.key === body.key);
  if (!o) return { status: 404, error: 'That Wonder isn’t on this sheet.' };
  const t = W.traits(o, o.custom ? null : catalogueOf(char, o.name), states[o.key]), s = W.stateOf(t, states[o.key]);
  const no = t.vessel || t.rolls === 'none' ? 'It needs no roll.' : W.unusable(t, s, char);
  if (no) return { status: 409, error: no };
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return v != null && v !== '' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const spend = int(body.spend, 0, 50, 0);
  if (spend > s.q) return { status: 409, error: s.q ? `It has only ${s.q} Quintessence.` : 'It is out of Quintessence.' };
  const situation = Object.prototype.hasOwnProperty.call(W.SITUATIONS, body.situation) ? body.situation : 'coincidental';
  const pool = t.rolls === 'user' ? Number(char.arete) || 0 : t.pool;
  const result = roll({ pool, difficulty: int(body.difficulty, 2, 10, 7) });
  const after = W.afterUse(t, s, char, { situation, outcome: result.outcome, rank: int(body.rank, 1, 5, t.rank), by: body.by === 'user' ? 'user' : 'wonder', spend });
  states[o.key] = { ...states[o.key], ...(t.holds ? { q: after.state.q, p: after.state.p } : {}), ...(t.uses ? { uses: after.state.uses } : {}), broken: after.state.broken };
  const save = () => db.prepare('UPDATE characters SET wonder_state = ?, quintessence = ?, paradox = ? WHERE id = ?')
    .run(JSON.stringify(W.cleanStates(states)), after.quintessence, after.paradox, row.id);
  const session = row.chronicle_id && Rolls.activeSession(row.chronicle_id);
  const trait = { gnosis: 'Gnosis', user: 'Arete' }[t.rolls] || 'Arete';
  if (session) Rolls.record({ session, characterId: row.id, userId, label: o.name, rollerName: row.name, pool: { items: [{ key: 'wonder', label: t.rolls === 'user' ? trait : `${o.name}: ${trait}`, value: pool }], modifier: 0, wound: 0 }, result, also: save });
  else save();
  return { status: 200, result, says: after.says, wonder_state: W.cleanStates(states), quintessence: after.quintessence, paradox: after.paradox, logged: !!session };
}

module.exports = { fields, out, stats, use, catalogueOf, cleanStates: W.cleanStates };
