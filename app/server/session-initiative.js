'use strict';
// The initiative tracker (WEB-PLAN-2026-12-04.md, step 6d). One per session,
// Storyteller only, stored as JSON on chronicle_sessions.initiative:
//   { round, turn, reroll, entries: [{ key, name, base, roll, acted, held, damage, note }] }
// key is 'pc:<id>', 'cast:<id>' or 'x:<anything>' for an unnamed extra.
// base is the initiative rating (Dexterity + Wits), roll the d10, damage the
// health levels lost (NPCs and extras; a PC's comes from their sheet).
const LIMITS = { entries: 40, name: 80, note: 120, key: 40 };

const int = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };

function empty() { return { round: 0, turn: 0, reroll: true, entries: [] }; }

function sanitize(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send the tracker as an object.' };
  const raw = Array.isArray(body.entries) ? body.entries : [];
  if (raw.length > LIMITS.entries) return { error: `At most ${LIMITS.entries} in the tracker.` };
  const seen = new Set(), entries = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const key = String(e.key || '').trim().slice(0, LIMITS.key);
    if (!/^(pc|cast):\d+$|^x:[\w-]+$/.test(key) || seen.has(key)) continue;
    const name = String(e.name || '').trim().slice(0, LIMITS.name);
    if (!name) continue;
    seen.add(key);
    entries.push({
      key, name,
      base: int(e.base, 0, 30, 2),
      roll: e.roll == null || e.roll === '' ? null : int(e.roll, 1, 10, null),
      acted: !!e.acted, held: !!e.held,
      damage: int(e.damage, 0, 7, 0),
      note: String(e.note || '').slice(0, LIMITS.note),
    });
  }
  // turn may sit one past the end: everyone has acted this round
  return { value: { round: int(body.round, 0, 999, 0), turn: int(body.turn, 0, entries.length, 0), reroll: body.reroll !== false, entries } };
}

function parse(s) {
  if (!s) return empty();
  try { const r = sanitize(JSON.parse(s)); return r.value || empty(); } catch { return empty(); }
}

module.exports = { LIMITS, empty, sanitize, parse };
