// Rolls in a running session: stored, shown to the table, and sent to Discord.
// Used by the roll panel (routes/sessions.js) and by Wonders on the sheet
// (wonders.js).
'use strict';
const db     = require('./db');
const Events = require('./session-events');
const Bot    = require('./discord-bot');

const json = (s, d) => { try { return JSON.parse(s) || d; } catch { return d; } };
const shapeRoll = r => ({ ...r, pool: json(r.pool, {}), dice: json(r.dice, []),
  specialty: !!r.specialty, willpower: !!r.willpower, hidden: !!r.hidden, voided: !!r.voided, wp_spent: !!r.wp_spent });
const activeSession = chronicleId => db.prepare("SELECT * FROM chronicle_sessions WHERE chronicle_id = ? AND status = 'active'").get(chronicleId);

// result is what dice.js returned; also() runs in the same transaction
function record({ session, characterId = null, userId, label = '', rollerName = '', pool, result, hidden = false, wpSpent = false, also }) {
  let id;
  db.transaction(() => {
    id = db.prepare(`INSERT INTO session_rolls
      (session_id, chronicle_id, character_id, user_id, source, label, roller_name, pool, pool_size, difficulty,
       specialty, willpower, threshold, hidden, dice, successes, ones, outcome, wp_spent)
      VALUES (?, ?, ?, ?, 'web', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(session.id, session.chronicle_id, characterId, userId, label, rollerName, JSON.stringify(pool), result.pool, result.difficulty,
        result.specialty ? 1 : 0, result.willpower ? 1 : 0, result.threshold, hidden ? 1 : 0, JSON.stringify(result.dice),
        result.successes, result.ones, result.outcome, wpSpent ? 1 : 0).lastInsertRowid;
    also?.();
  })();
  const row = shapeRoll(db.prepare('SELECT * FROM session_rolls WHERE id = ?').get(id));
  row.degree = result.degree;
  Events.publish(session.chronicle_id, 'roll', row, { stOnly: hidden });
  Bot.postRoll(session.chronicle_id, row, session);
  return row;
}

module.exports = { shapeRoll, activeSession, record };
