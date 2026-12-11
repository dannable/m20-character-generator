// Backgrounds on the Web (BACKGROUNDS-WEB-PLAN, phase 1): a player's request
// for a new person, group or place one of their Backgrounds brings, and what
// approving it does. Approval makes the setting rows, ties the Background's
// dots to them and reveals them: to everyone, or only to the character when the
// player hid it.
const db    = require('./db');
const S     = require('./setting');
const BgWeb = require('../public/js/bg-web');

const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };
const str = (v, n) => String(v ?? '').slice(0, n);
const LIMIT = { name: 120, role: 120, kind: 60, text: 4000 };

// The request body a player sends, cleaned. `kind` comes from the Background.
function sanitize(body = {}, ch) {
  const bg = String(body.background || ''), d = BgWeb.def(bg);
  if (!d || !['person', 'group', 'place'].includes(d.shape)) return { ok: false, error: 'That Background does not bring anyone or anywhere new.' };
  const rating = Number(parse(ch.backgrounds, {})[bg]) || 0;
  if (!rating) return { ok: false, error: `${ch.name} has no ${d.label}.` };
  const name = str(body.name, LIMIT.name).trim();
  if (!name) return { ok: false, error: 'Give it a name.' };
  const dots = Math.max(1, Math.min(rating, parseInt(body.dots, 10) || 1));
  const v = { background: bg, dots, name, line: S.LINES.includes(body.line) ? body.line : 'mortal',
    public_text: str(body.public_text, LIMIT.text), notes: str(body.notes, LIMIT.text), hidden: !!body.hidden };
  if (d.shape === 'person') v.role = str(body.role, LIMIT.role).trim();
  if (d.shape === 'place') v.kind = str(body.kind, LIMIT.kind).trim() || d.kind;
  return { ok: true, kind: d.shape, value: v };
}

// Dots of each Background already tied or waiting in an open request
function reserved(charId, sid, skipRequest = null) {
  const out = {};
  for (const t of db.prepare('SELECT background, dots FROM character_ties WHERE character_id = ? AND setting_id = ?').all(charId, sid)) out[t.background] = (out[t.background] || 0) + t.dots;
  for (const r of db.prepare("SELECT id, content FROM setting_requests WHERE character_id = ? AND setting_id = ? AND status = 'open'").all(charId, sid)) {
    if (r.id === skipRequest) continue;
    const c = parse(r.content, {}); if (c.background) out[c.background] = (out[c.background] || 0) + (Number(c.dots) || 0);
  }
  return out;
}
// Would this request take more dots than the sheet has free?
function overBudget(ch, sid, v, skipRequest = null) {
  const rating = Number(parse(ch.backgrounds, {})[v.background]) || 0, used = reserved(ch.id, sid, skipRequest)[v.background] || 0;
  if (used + v.dots > rating) {
    const label = BgWeb.def(v.background).label;
    return `${ch.name} has ${rating} dot${rating === 1 ? '' : 's'} of ${label}; ${used} ${used === 1 ? 'is' : 'are'} already tied or asked for.`;
  }
  return null;
}

function insert(table, v) {
  const cols = Object.keys(v);
  return Number(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(v)).lastInsertRowid);
}
const reveal = db.prepare('INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, ?, ?, ?, 1)');

// Make what the request asks for. `edits` are the Storyteller's changes made
// while approving (name, role, kind, line, public_text, notes, hidden, dots).
// Returns the ids made. Runs inside the caller's transaction.
function apply(r, edits = {}, deciderId = null, auto = false) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(r.character_id);
  if (!ch) throw new Error('That character is gone.');
  const c = { ...parse(r.content, {}) };
  for (const k of ['name', 'role', 'kind', 'line', 'public_text', 'notes']) if (edits[k] != null) c[k] = str(edits[k], k === 'public_text' || k === 'notes' ? LIMIT.text : LIMIT.name);
  if (edits.hidden != null) c.hidden = !!edits.hidden;
  if (!String(c.name || '').trim()) throw new Error('Give it a name.');
  const d = BgWeb.def(c.background), sid = r.setting_id, who = c.hidden ? ch.id : null;
  const out = {};
  if (r.kind === 'person') {
    const k = S.sanitizeCast({ name: c.name, line: c.line, role: c.role || d.label, public_text: c.public_text, notes: c.notes });
    out.cast_id = insert('setting_cast', { setting_id: sid, ...k.value });
    reveal.run(sid, 'cast', out.cast_id, who);
  } else if (r.kind === 'group') {
    const size = BgWeb.groupSize(c.background, c.dots), stubs = BgWeb.stubCount(c.background, c.dots);
    const more = size > stubs ? `\n\n${size} in all; ${stubs} are listed by name.` : '';
    const f = S.sanitizeFaction({ name: c.name, line: c.line, kind: d.label, tier: 1, public_text: c.public_text, notes: (c.notes || '') + more });
    out.faction_id = insert('setting_factions', { setting_id: sid, ...f.value });
    reveal.run(sid, 'faction', out.faction_id, who);
    out.stub_ids = [];
    for (let i = 1; i <= stubs; i++) {
      const k = S.sanitizeCast({ name: `${d.member} ${i}`, line: c.line, role: d.member });
      const id = insert('setting_cast', { setting_id: sid, ...k.value, faction_id: out.faction_id });
      out.stub_ids.push(id);
      reveal.run(sid, 'cast', id, who);
    }
  } else if (r.kind === 'place') {
    const p = S.sanitizePlace({ name: c.name, line: c.line, kind: c.kind || d.kind, rating: Math.min(5, c.dots), public_text: c.public_text, notes: c.notes });
    out.place_id = insert('setting_places', { setting_id: sid, ...p.value });
    reveal.run(sid, 'place', out.place_id, who);
  } else throw new Error('Unknown request');
  out.tie_id = insert('character_ties', { setting_id: sid, character_id: ch.id, background: c.background, dots: c.dots,
    faction_id: out.faction_id || null, cast_id: out.cast_id || null, place_id: out.place_id || null, note: '', shown: c.hidden ? 0 : 1 });
  db.prepare(`UPDATE setting_requests SET status = 'approved', auto = ?, decided_by = ?, decided_at = CURRENT_TIMESTAMP, content = ?, result = ?,
    updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(auto ? 1 : 0, deciderId, JSON.stringify(c), JSON.stringify(out), r.id);
  return out;
}

const out = (r, names = {}) => ({ id: r.id, setting_id: r.setting_id, chronicle_id: r.chronicle_id, character_id: r.character_id,
  character_name: names[r.character_id] || null, kind: r.kind, content: parse(r.content, {}), status: r.status, auto: !!r.auto,
  note: r.note, result: parse(r.result, {}), created_at: r.created_at, decided_at: r.decided_at });

// For the Storyteller: open requests first, then the last few decided
function forSetting(sid) {
  const rows = db.prepare(`SELECT * FROM setting_requests WHERE setting_id = ? AND (status = 'open' OR decided_at >= datetime('now', '-14 days'))
    ORDER BY (status = 'open') DESC, id DESC LIMIT 100`).all(sid);
  const names = Object.fromEntries(db.prepare(`SELECT id, name FROM characters WHERE id IN (${rows.map(() => '?').join(',') || 'NULL'})`)
    .all(...rows.map(r => r.character_id)).map(c => [c.id, c.name]));
  return rows.map(r => out(r, names));
}
// For the player: this character's open ones and the recently decided
const forCharacter = (charId, sid) => db.prepare(`SELECT * FROM setting_requests WHERE character_id = ? AND setting_id = ?
  AND (status = 'open' OR (status IN ('approved', 'rejected') AND decided_at >= datetime('now', '-14 days'))) ORDER BY id DESC`).all(charId, sid).map(r => out(r));

// Hide or show a tie. If the player made its target through a request, the
// target's reveal follows: everyone when shown, only the character when hidden.
function setShown(tie, shown) {
  db.prepare('UPDATE character_ties SET shown = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(shown ? 1 : 0, tie.id);
  const r = db.prepare("SELECT * FROM setting_requests WHERE setting_id = ? AND character_id = ? AND status = 'approved' AND json_extract(result, '$.tie_id') = ?")
    .get(tie.setting_id, tie.character_id, tie.id);
  if (!r) return;
  const res = parse(r.result, {});
  const made = [...(res.cast_id ? [['cast', res.cast_id]] : []), ...(res.place_id ? [['place', res.place_id]] : []),
    ...(res.faction_id ? [['faction', res.faction_id]] : []), ...(res.stub_ids || []).map(id => ['cast', id])];
  for (const [kind, id] of made) {
    db.prepare('DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind = ? AND entity_id = ? AND (character_id IS NULL OR character_id = ?)')
      .run(tie.setting_id, kind, id, tie.character_id);
    reveal.run(tie.setting_id, kind, id, shown ? null : tie.character_id);
  }
  const c = parse(r.content, {}); c.hidden = !shown;
  db.prepare('UPDATE setting_requests SET content = ? WHERE id = ?').run(JSON.stringify(c), r.id);
}

module.exports = { sanitize, reserved, overBudget, apply, setShown, out, forSetting, forCharacter };
