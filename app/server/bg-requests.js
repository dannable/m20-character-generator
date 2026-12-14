// Backgrounds on the Web (BACKGROUNDS-WEB-PLAN): a player's requests to add
// to their chronicle's setting, and what approving them does.
//   person / group / place, from a Background: makes the setting rows, ties the
//     Background's dots to them.
//   person / place, not from a Background (a friend, home): makes the row and a
//     character link (no dots).
//   edit: fleshes out or changes something the player made: names a group's
//     faceless member, or updates an ally's details.
// What's made is revealed to everyone, or only to the character when the
// player hid it. In a world, what's shown gets an encyclopedia page with its
// public description only; private notes stay on the Web.
const db    = require('./db');
const S     = require('./setting');
const BgWeb = require('../public/js/bg-web');
const Kinds = require('../public/js/kinds');

const parse = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };
const str = (v, n) => String(v ?? '').slice(0, n);
const LIMIT = { name: 120, role: 120, kind: 60, text: 4000, note: 300 };
const TABLE = { cast: 'setting_cast', place: 'setting_places', faction: 'setting_factions' };
const PAGE_TYPE = { cast: 'person', place: 'place', faction: 'faction' };
const line = v => (S.LINES.includes(v) ? v : 'mortal');

// ── What a character made ────────────────────────────────────────────────────
// Everything this character's approved requests made, keyed 'cast:12'. Each
// says whether it's shown, which request made it, and whether it's a group's
// faceless member not yet named.
function owned(charId, sid) {
  const out = new Map();
  const rows = db.prepare("SELECT * FROM setting_requests WHERE character_id = ? AND setting_id = ? AND status = 'approved' AND kind != 'edit' ORDER BY id").all(charId, sid);
  for (const r of rows) {
    const res = parse(r.result, {}), c = parse(r.content, {}), named = new Set(res.named || []);
    const base = { request_id: r.id, shown: !c.hidden, background: c.background || '' };
    // A blank placeholder is a stub until it's named
    const ph = id => (c.placeholder && !named.has(id) ? { stub: true, placeholder: true } : {});
    if (res.cast_id) out.set('cast:' + res.cast_id, { ...base, kind: 'cast', id: res.cast_id, ...ph(res.cast_id) });
    if (res.place_id) out.set('place:' + res.place_id, { ...base, kind: 'place', id: res.place_id, ...ph(res.place_id) });
    if (res.faction_id) out.set('faction:' + res.faction_id, { ...base, kind: 'faction', id: res.faction_id, group: true, ...ph(res.faction_id) });
    for (const id of res.stub_ids || []) out.set('cast:' + id, { ...base, kind: 'cast', id, group_id: res.faction_id, stub: !named.has(id) });
  }
  return out;
}

// ── Cleaning what the player sends ───────────────────────────────────────────
// Returns { ok, kind, value } or { ok: false, error }.
function sanitize(body = {}, ch, sid) {
  if (body.target) return sanitizeEdit(body, ch, sid);
  const name = str(body.name, LIMIT.name).trim();
  const common = () => ({ name, line: line(body.line), public_text: str(body.public_text, LIMIT.text), notes: str(body.notes, LIMIT.text), hidden: !!body.hidden });
  // Someone or somewhere in the character's life, not a Background
  if (!body.background) {
    const shape = body.shape === 'place' ? 'place' : body.shape === 'person' ? 'person' : null;
    if (!shape) return { ok: false, error: 'Say whether this is a person or a place.' };
    const link = BgWeb.LINK_KINDS[shape][body.link] ? body.link : (shape === 'place' ? 'knows' : 'acquaintance');
    if (!name) return { ok: false, error: 'Give it a name.' };
    const v = { background: '', shape, dots: 0, link, ...common() };
    if (shape === 'person') v.role = str(body.role, LIMIT.role).trim();
    else v.kind = str(body.kind, LIMIT.kind).trim() || 'Place';
    return { ok: true, kind: shape, value: v };
  }
  const bg = String(body.background), d = BgWeb.def(bg);
  if (!d || !['person', 'group', 'place'].includes(d.shape)) return { ok: false, error: 'That Background does not bring anyone or anywhere new.' };
  const rating = Number(parse(ch.backgrounds, {})[bg]) || 0;
  if (!rating) return { ok: false, error: `${ch.name} has no ${d.label}.` };
  if (!name) return { ok: false, error: 'Give it a name.' };
  const v = { background: bg, dots: Math.max(1, Math.min(rating, parseInt(body.dots, 10) || 1)), ...common() };
  if (d.shape === 'person') v.role = str(body.role, LIMIT.role).trim();
  if (d.shape === 'place') v.kind = str(body.kind, LIMIT.kind).trim() || d.kind;
  return { ok: true, kind: d.shape, value: v };
}
// Fleshing out or changing something the character made
function sanitizeEdit(body, ch, sid) {
  const m = String(body.target).match(/^(cast|place|faction):(\d+)$/);
  const mine = m && owned(ch.id, sid).get(body.target);
  if (!mine) return { ok: false, error: 'You can only flesh out the people and places your character brought in.' };
  const row = db.prepare(`SELECT * FROM ${TABLE[m[1]]} WHERE id = ? AND setting_id = ?`).get(+m[2], sid);
  if (!row) return { ok: false, error: 'That is gone from the setting.' };
  const name = str(body.name ?? row.name, LIMIT.name).trim();
  if (!name) return { ok: false, error: 'Give it a name.' };
  const v = { target: body.target, was: row.name, name, line: line(body.line ?? row.line),
    public_text: str(body.public_text ?? row.public_text, LIMIT.text), notes: str(body.notes ?? row.notes, LIMIT.text) };
  if (m[1] === 'cast') v.role = str(body.role ?? row.role, LIMIT.role).trim();
  if (m[1] === 'place') v.kind = str(body.kind ?? row.kind, LIMIT.kind).trim();
  if (mine.stub) v.stub = true;
  return { ok: true, kind: 'edit', value: v };
}

// Dots of each Background already tied or waiting in an open request. hard:
// leave out the dots a blank placeholder holds, which give way to the real thing
function reserved(charId, sid, skipRequest = null, { hard = false } = {}) {
  const out = {};
  for (const t of db.prepare('SELECT background, dots FROM character_ties WHERE character_id = ? AND setting_id = ?').all(charId, sid)) out[t.background] = (out[t.background] || 0) + t.dots;
  if (hard) for (const p of placeholders(charId, sid)) out[p.background] -= p.tie.dots;
  for (const r of db.prepare("SELECT id, content FROM setting_requests WHERE character_id = ? AND setting_id = ? AND status = 'open'").all(charId, sid)) {
    if (r.id === skipRequest) continue;
    const c = parse(r.content, {}); if (c.background) out[c.background] = (out[c.background] || 0) + (Number(c.dots) || 0);
  }
  return out;
}
// Would this request take more dots than the sheet has free? Or is it a
// second change to something already waiting for one?
function overBudget(ch, sid, v, skipRequest = null) {
  if (v.target) {
    const dup = db.prepare("SELECT id, content FROM setting_requests WHERE character_id = ? AND setting_id = ? AND status = 'open' AND kind = 'edit'").all(ch.id, sid)
      .some(r => r.id !== skipRequest && parse(r.content, {}).target === v.target);
    return dup ? `A change to ${v.was} is already waiting for the Storyteller.` : null;
  }
  if (!v.background) return null;
  const rating = Number(parse(ch.backgrounds, {})[v.background]) || 0, used = reserved(ch.id, sid, skipRequest, { hard: true })[v.background] || 0;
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
const reveal = (sid, kind, id, who) => db.prepare('INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, ?, ?, ?, 1)').run(sid, kind, id, who);
// Reveal to everyone (shown) or only to the character (hidden), replacing the
// everyone/character rows this made before; other characters' reveals stay
function setReveal(sid, kind, id, charId, shown) {
  db.prepare('DELETE FROM setting_reveals WHERE setting_id = ? AND entity_kind = ? AND entity_id = ? AND (character_id IS NULL OR character_id = ?)').run(sid, kind, id, charId);
  reveal(sid, kind, id, shown ? null : charId);
}

// ── Encyclopedia pages ───────────────────────────────────────────────────────
// In a world, a shown thing has a page with its name and public description;
// a hidden one's page (if it had one) is hidden. An existing page keeps its
// body, which the world's editors may have written: only its title and
// summary follow. Returns the page id, or null.
function syncPage(sid, kind, id, { shown, author, message }) {
  const s = db.prepare('SELECT world_id FROM settings WHERE id = ?').get(sid);
  if (!s?.world_id) return null;
  const W = require('./wiki');
  const wid = s.world_id, subject = `${kind}:${sid}:${id}`;
  const row = db.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`).get(id);
  if (!row) return null;
  const page = db.prepare('SELECT * FROM world_pages WHERE world_id = ? AND subject = ? AND deleted = 0').get(wid, subject);
  if (!page) {
    if (!shown) return null;
    const c = W.sanitize({ title: row.name, summary: row.public_text || '', body: '', tags: [], type: PAGE_TYPE[kind], line: row.line || '', subject }, { isNew: true }).content;
    const pid = W.newPageId(wid, c.type, c.title);
    W.commit(wid, pid, W.withSecret(c, null), { author, kind: 'create', message, hidden: false });
    return pid;
  }
  const head = W.parse(W.revRow(page.head_rev)?.content);
  const same = head.title === row.name && (head.summary || '') === (row.public_text || '') && !!page.hidden === !shown;
  if (!same) W.commit(wid, page.page_id, { ...head, title: row.name, summary: row.public_text || '' }, { author, kind: 'edit', message, hidden: !shown });
  return page.page_id;
}
// Page ids for these subjects ('cast:12'), for links from the player's view
function pagesFor(sid, keys) {
  const s = db.prepare('SELECT world_id FROM settings WHERE id = ?').get(sid);
  if (!s?.world_id || !keys.length) return {};
  const rows = db.prepare(`SELECT page_id, subject FROM world_pages WHERE world_id = ? AND deleted = 0 AND hidden = 0 AND subject IN (${keys.map(() => '?').join(',')})`)
    .all(s.world_id, ...keys.map(k => k.replace(':', `:${sid}:`)));
  return Object.fromEntries(rows.map(r => [r.subject.replace(`:${sid}:`, ':'), r.page_id]));
}

// ── Approving ────────────────────────────────────────────────────────────────
// Make or change what the request asks for. `edits` are the Storyteller's
// changes made while approving. Returns the ids made. Runs inside the caller's
// transaction.
function apply(r, edits = {}, deciderId = null, auto = false) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(r.character_id);
  if (!ch) throw new Error('That character is gone.');
  const c = { ...parse(r.content, {}) };
  for (const k of ['name', 'role', 'kind', 'line', 'public_text', 'notes']) if (edits[k] != null) c[k] = str(edits[k], k === 'public_text' || k === 'notes' ? LIMIT.text : LIMIT.name);
  if (edits.hidden != null) c.hidden = !!edits.hidden;
  if (!String(c.name || '').trim()) throw new Error('Give it a name.');
  c.line = line(c.line);
  const sid = r.setting_id, author = deciderId || r.user_id;
  const label = c.background ? BgWeb.def(c.background)?.label : null;
  const message = `${ch.name}’s ${label || (c.target ? 'change' : 'addition')}`;
  const out = {};

  if (r.kind === 'edit') {
    const [kind, idS] = c.target.split(':'), id = +idS;
    const mine = owned(ch.id, sid).get(c.target);
    const row = db.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ? AND setting_id = ?`).get(id, sid);
    if (!mine || !row) throw new Error('That is gone from the setting.');
    const fields = { name: c.name, line: c.line, public_text: c.public_text, notes: c.notes };
    if (kind === 'cast') fields.role = c.role || '';
    if (kind === 'place') fields.kind = c.kind || '';
    const san = (kind === 'cast' ? S.sanitizeCast : kind === 'place' ? S.sanitizePlace : S.sanitizeFaction)(fields, row);
    if (!san.ok) throw new Error(san.error);
    const cols = Object.keys(san.value);
    db.prepare(`UPDATE ${TABLE[kind]} SET ${cols.map(k => `${k} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...Object.values(san.value), id);
    // A group's faceless member, named: from now on it's someone
    if (mine.stub) {
      const mr = db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(mine.request_id), res = parse(mr.result, {});
      res.named = [...new Set([...(res.named || []), id])];
      db.prepare('UPDATE setting_requests SET result = ? WHERE id = ?').run(JSON.stringify(res), mr.id);
    }
    out.target = c.target;
    out.page_id = syncPage(sid, kind, id, { shown: mine.shown, author, message });
  } else {
    const d = c.background ? BgWeb.def(c.background) : null, who = c.hidden ? ch.id : null;
    if (r.kind === 'person') {
      const k = S.sanitizeCast({ name: c.name, line: c.line, role: c.role || d?.label || '', public_text: c.public_text, notes: c.notes });
      out.cast_id = insert('setting_cast', { setting_id: sid, ...k.value });
      reveal(sid, 'cast', out.cast_id, who);
      if (c.sheet_id) carrySheet(r, out.cast_id, c.sheet_id);
    } else if (r.kind === 'group') {
      const size = BgWeb.groupSize(c.background, c.dots), stubs = BgWeb.stubCount(c.background, c.dots);
      const more = size > stubs ? `\n\n${size} in all; ${stubs} are listed by name.` : '';
      const f = S.sanitizeFaction({ name: c.name, line: c.line, kind: d.label, tier: 1, public_text: c.public_text, notes: (c.notes || '') + more });
      out.faction_id = insert('setting_factions', { setting_id: sid, ...f.value });
      reveal(sid, 'faction', out.faction_id, who);
      out.stub_ids = [];
      // Members named already (brought in from a personal Web) keep their names
      const named = (Array.isArray(c.members) ? c.members : []).slice(0, stubs);
      out.named = [];
      for (let i = 1; i <= stubs; i++) {
        const m = named[i - 1];
        const k = S.sanitizeCast(m ? { name: str(m.name, LIMIT.name) || `${d.member} ${i}`, line: line(m.line || c.line), role: str(m.role, LIMIT.role) || d.member,
          public_text: str(m.public_text, LIMIT.text), notes: str(m.notes, LIMIT.text) } : { name: `${d.member} ${i}`, line: c.line, role: d.member });
        const id = insert('setting_cast', { setting_id: sid, ...k.value, faction_id: out.faction_id });
        out.stub_ids.push(id);
        if (m) out.named.push(id);
        reveal(sid, 'cast', id, who);
      }
    } else if (r.kind === 'place') {
      const p = S.sanitizePlace({ name: c.name, line: c.line, kind: c.kind || d?.kind || 'Place', rating: Math.min(5, c.dots || 1), public_text: c.public_text, notes: c.notes });
      out.place_id = insert('setting_places', { setting_id: sid, ...p.value });
      reveal(sid, 'place', out.place_id, who);
    } else throw new Error('Unknown request');
    if (c.background && !c.placeholder) makeRoom(ch, sid, c.background, c.dots, null, r.id);   // the request itself is still open
    if (c.background) {
      out.tie_id = insert('character_ties', { setting_id: sid, character_id: ch.id, background: c.background, dots: c.dots,
        faction_id: out.faction_id || null, cast_id: out.cast_id || null, place_id: out.place_id || null, note: '', shown: c.hidden ? 0 : 1 });
    } else {
      out.link_id = insert('character_links', { setting_id: sid, character_id: ch.id, kind: c.link || 'knows',
        cast_id: out.cast_id || null, place_id: out.place_id || null, shown: c.hidden ? 0 : 1 });
    }
    // The group's page, not its faceless members': they get one when named
    const [pk, pid] = out.cast_id ? ['cast', out.cast_id] : out.place_id ? ['place', out.place_id] : ['faction', out.faction_id];
    out.page_id = c.placeholder ? null : syncPage(sid, pk, pid, { shown: !c.hidden, author, message });   // a placeholder's page comes when it's named
  }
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

// What the player's Backgrounds tab lists as theirs to flesh out
function mineOut(charId, sid) {
  const list = [...owned(charId, sid).values()];
  const rows = {};
  for (const kind of ['cast', 'place', 'faction']) {
    const ids = list.filter(m => m.kind === kind).map(m => m.id);
    if (ids.length) for (const r of db.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)) rows[kind + ':' + r.id] = r;
  }
  const pages = pagesFor(sid, Object.keys(rows));
  // A full sheet shows only if it's this player's own (not one the Storyteller linked)
  const user = db.prepare('SELECT user_id FROM characters WHERE id = ?').get(charId)?.user_id;
  const sheetOf = r => r.character_id && db.prepare('SELECT 1 FROM characters WHERE id = ? AND user_id = ? AND is_npc = 1').get(r.character_id, user) ? r.character_id : null;
  return list.filter(m => rows[m.kind + ':' + m.id]).map(m => {
    const r = rows[m.kind + ':' + m.id], key = m.kind + ':' + m.id;
    return { key, kind: m.kind, id: m.id, name: r.name, role: r.role ?? undefined, place_kind: m.kind === 'place' ? r.kind : undefined,
      line: r.line, public_text: r.public_text || '', notes: r.notes || '', background: m.background, shown: m.shown,
      group_id: m.group_id || null, group: !!m.group, stub: !!m.stub, placeholder: !!m.placeholder, page_id: pages[key] || null,
      sheet_id: m.kind === 'cast' ? sheetOf(r) : null, has_sheet: m.kind === 'cast' && !!r.character_id };
  });
}

// Hide or show a tie or link. If the player made its target through a request,
// the target's reveal and encyclopedia page follow.
function setShown(table, row, shown, author) {
  db.prepare(`UPDATE ${table} SET shown = ? WHERE id = ?`).run(shown ? 1 : 0, row.id);
  const field = table === 'character_ties' ? 'tie_id' : 'link_id';
  const r = db.prepare(`SELECT * FROM setting_requests WHERE setting_id = ? AND character_id = ? AND status = 'approved' AND json_extract(result, '$.${field}') = ?`)
    .get(row.setting_id, row.character_id, row.id);
  if (!r) return;
  const res = parse(r.result, {}), named = new Set(res.named || []);
  const c = parse(r.content, {}); c.hidden = !shown;
  db.prepare('UPDATE setting_requests SET content = ? WHERE id = ?').run(JSON.stringify(c), r.id);
  const made = [...(res.cast_id ? [['cast', res.cast_id, true]] : []), ...(res.place_id ? [['place', res.place_id, true]] : []),
    ...(res.faction_id ? [['faction', res.faction_id, true]] : []), ...(res.stub_ids || []).map(id => ['cast', id, named.has(id)])];
  const ch = db.prepare('SELECT name FROM characters WHERE id = ?').get(row.character_id);
  for (const [kind, id, page] of made) {
    setReveal(row.setting_id, kind, id, row.character_id, shown);
    if (page) syncPage(row.setting_id, kind, id, { shown, author, message: `${ch?.name || 'A character'}: ${shown ? 'shown' : 'hidden'}` });
  }
}

// ── A personal Web, brought into a chronicle (phase 3) ───────────────────────
// What the character's Backgrounds and links point at in their personal Web
// `ps`, as request bodies for the chronicle's setting `sid`. Each says where
// it came from ('<ps>:tie:<id>' or '<ps>:link:<id>'), whether it was sent already, or why it
// can't go (a Library at a place, Resources tied to a faction).
function personalItems(ch, ps, sid) {
  const sent = new Set(db.prepare("SELECT content FROM setting_requests WHERE setting_id = ? AND character_id = ? AND status IN ('open', 'approved')")
    .all(sid, ch.id).map(r => parse(r.content, {}).from).filter(Boolean));
  const row = (kind, id) => id ? db.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ? AND setting_id = ?`).get(id, ps.id) : null;
  const target = t => t.cast_id ? ['cast', row('cast', t.cast_id)] : t.place_id ? ['place', row('place', t.place_id)] : t.faction_id ? ['faction', row('faction', t.faction_id)] : [null, null];
  const items = [];
  const push = (src, item) => { const from = `${ps.id}:${src}`; items.push({ ...item, from, sent: sent.has(from) }); };
  const fields = (kind, r) => ({ name: r.name, line: r.line, public_text: r.public_text || '', notes: r.notes || '',
    ...(kind === 'cast' ? { role: r.role || '' } : {}), ...(kind === 'place' ? { kind: r.kind || '' } : {}) });
  for (const t of db.prepare('SELECT * FROM character_ties WHERE character_id = ? AND setting_id = ? ORDER BY id').all(ch.id, ps.id)) {
    const [kind, r] = target(t); if (!r) continue;
    const d = BgWeb.def(t.background), want = d && { person: 'cast', place: 'place', group: 'faction' }[d.shape];
    const base = { name: r.name, body: { background: t.background, dots: t.dots, hidden: !t.shown, ...fields(kind, r) } };
    if (!want || want !== kind) { push('tie:' + t.id, { ...base, skip: d?.shape === 'feature' ? `${d.label} is kept at a place: tie it there once the place is in.` : `${SettingDowntimeLabel(t.background)} tied to ${r.name} can’t come in as a request; tie it again here.` }); continue; }
    const item = { ...base };
    if (kind === 'faction') {
      // The group's named members come along; the faceless ones are made fresh
      const stub = new RegExp(`^${d.member} \\d+$`);
      item.members = db.prepare('SELECT * FROM setting_cast WHERE faction_id = ? AND setting_id = ? ORDER BY id').all(r.id, ps.id)
        .filter(k => !stub.test(k.name)).map(k => fields('cast', k));
    }
    if (kind === 'cast' && r.character_id) item.sheet_id = r.character_id;
    push('tie:' + t.id, item);
  }
  for (const l of db.prepare('SELECT * FROM character_links WHERE character_id = ? AND setting_id = ? ORDER BY id').all(ch.id, ps.id)) {
    const [kind, r] = target(l); if (!r) continue;
    if (kind === 'faction') { push('link:' + l.id, { name: r.name, skip: `A link to a faction can’t come in as a request; link it again here.` }); continue; }
    push('link:' + l.id, { name: r.name, ...(kind === 'cast' && r.character_id ? { sheet_id: r.character_id } : {}), body: { shape: kind === 'place' ? 'place' : 'person', link: l.kind, hidden: !l.shown, ...fields(kind, r) } });
  }
  return items;
}
const SettingDowntimeLabel = bg => require('../public/js/setting-downtime').TIE_BACKGROUNDS[bg] || bg;

// ── Full NPC sheets by players (phase 4) ─────────────────────────────────────
// May this user build a full character sheet for cast member `castId`, brought
// in by their character `pcId`? In a chronicle's setting it must be something
// the character brought in, and the chronicle must allow Background additions;
// on a personal Web, anyone on it. Returns { ok, chronicleId, sid, cast } or
// { ok: false, status, error }.
function sheetTarget(pcId, castId, userId, isAdmin = false) {
  const no = (status, error) => ({ ok: false, status, error });
  const pc = db.prepare('SELECT * FROM characters WHERE id = ? AND (is_npc IS NULL OR is_npc = 0)').get(Number(pcId));
  if (!pc || (pc.user_id !== userId && !isAdmin)) return no(403, 'That is not your character.');
  const chron = pc.chronicle_id ? db.prepare('SELECT * FROM chronicles WHERE id = ?').get(pc.chronicle_id) : null;
  let sid, chronicleId = null;
  if (chron?.setting_id) {
    if (BgWeb.mode(parse(chron.rules, {})) === 'off') return no(403, 'The Storyteller has turned this off for this chronicle.');
    sid = chron.setting_id; chronicleId = chron.id;
    if (!owned(pc.id, sid).has('cast:' + Number(castId))) return no(403, 'You can only build sheets for the people your character brought in.');
  } else {
    const ps = db.prepare('SELECT id FROM settings WHERE character_id = ? ORDER BY id LIMIT 1').get(pc.id);
    if (!ps) return no(404, 'This character has no Web of their own.');
    sid = ps.id;
  }
  const cast = db.prepare('SELECT * FROM setting_cast WHERE id = ? AND setting_id = ?').get(Number(castId), sid);
  if (!cast) return no(404, 'That person is not on the Web.');
  if (cast.character_id) return no(409, `${cast.name} already has a sheet.`);
  return { ok: true, chronicleId, sid, cast, pc };
}
// The sheet a personal Web's person had, carried into a chronicle with them:
// linked to the new cast row, and moved into the chronicle so its
// Storytellers can open it too
function carrySheet(r, castId, sheetId) {
  const sheet = db.prepare('SELECT * FROM characters WHERE id = ? AND is_npc = 1 AND user_id = ?').get(Number(sheetId), r.user_id);
  if (!sheet || (sheet.chronicle_id && sheet.chronicle_id !== r.chronicle_id)) return;
  db.prepare('UPDATE setting_cast SET character_id = ? WHERE id = ?').run(sheet.id, castId);
  if (!sheet.chronicle_id && r.chronicle_id) db.prepare('UPDATE characters SET chronicle_id = ? WHERE id = ?').run(r.chronicle_id, sheet.id);
}

// ── Blank placeholders (2026-12-13) ──────────────────────────────────────────
// A character in a chronicle whose Backgrounds bring people, groups or places
// gets a blank placeholder on the setting's Web for the dots not yet placed:
// "Bill's ally", "Bill's Sanctum", "Bill's Retainers" with their members. The
// player names them (edit requests, as for a group's faceless members). Made
// once per dot: one the player takes away is not made again.
const STUB_WORD = d => (d.shape === 'person' ? d.who.replace(/^(an?|your)\s+/i, '') : d.shape === 'place' ? d.kind : d.label);
const placeholderName = (ch, d) => `${ch.name}’s ${STUB_WORD(d)}`;
// The character's placeholders not yet named: { request, res, tie, background }
function placeholders(charId, sid, bg = null) {
  const list = [];
  for (const r of db.prepare("SELECT * FROM setting_requests WHERE character_id = ? AND setting_id = ? AND status = 'approved' AND kind != 'edit' ORDER BY id DESC").all(charId, sid)) {
    const c = parse(r.content, {}); if (!c.placeholder || (bg && c.background !== bg)) continue;
    const res = parse(r.result, {}), named = new Set(res.named || []);
    const top = res.cast_id || res.place_id || res.faction_id;
    if (named.has(top) || (res.stub_ids || []).some(id => named.has(id))) continue;   // named (or partly): it's real now
    const tie = res.tie_id && db.prepare('SELECT * FROM character_ties WHERE id = ?').get(res.tie_id);
    // A tie pointed somewhere else since is the player's own now
    if (tie && (tie.cast_id || null) === (res.cast_id || null) && (tie.place_id || null) === (res.place_id || null) && (tie.faction_id || null) === (res.faction_id || null))
      list.push({ request: r, res, tie, background: c.background });
  }
  return list;
}
// Take a placeholder away: its tie, what it made, and its request (withdrawn)
function dropPlaceholder(p, why) {
  db.prepare('DELETE FROM character_ties WHERE id = ?').run(p.tie.id);
  for (const id of p.res.stub_ids || []) db.prepare('DELETE FROM setting_cast WHERE id = ?').run(id);
  if (p.res.cast_id) db.prepare('DELETE FROM setting_cast WHERE id = ?').run(p.res.cast_id);
  if (p.res.place_id) db.prepare('DELETE FROM setting_places WHERE id = ?').run(p.res.place_id);
  if (p.res.faction_id) db.prepare('DELETE FROM setting_factions WHERE id = ?').run(p.res.faction_id);
  db.prepare("DELETE FROM setting_reveals WHERE setting_id = ? AND ((entity_kind = 'cast' AND entity_id IN (SELECT value FROM json_each(?))) OR (entity_kind = 'place' AND entity_id = ?) OR (entity_kind = 'faction' AND entity_id = ?))")
    .run(p.request.setting_id, JSON.stringify([p.res.cast_id, ...(p.res.stub_ids || [])].filter(Boolean)), p.res.place_id || 0, p.res.faction_id || 0);
  db.prepare("UPDATE setting_requests SET status = 'withdrawn', note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(why, p.request.id);
}
// Something real is about to take `dots` of a Background: placeholders give
// way, newest first (fewer dots, or gone), until the sheet's rating is kept
function makeRoom(ch, sid, bg, dots, skipTie = null, skipRequest = null) {
  const rating = Number(parse(ch.backgrounds, {})[bg]) || 0;
  let over = (reserved(ch.id, sid, skipRequest)[bg] || 0) - (skipTie ? skipTie.dots : 0) + dots - rating;
  for (const p of placeholders(ch.id, sid, bg)) {
    if (over <= 0) break;
    if (skipTie && p.tie.id === skipTie.id) continue;
    if (p.tie.dots > over) { db.prepare('UPDATE character_ties SET dots = dots - ? WHERE id = ?').run(over, p.tie.id); over = 0; }
    else { over -= p.tie.dots; dropPlaceholder(p, 'Gave way to something named.'); }
  }
}
// Make the character's missing placeholders. Returns how many were made.
function syncPlaceholders(charId) {
  const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(charId);
  if (!ch || ch.is_npc || ch.is_draft || !ch.chronicle_id) return 0;
  const chron = db.prepare('SELECT id, setting_id, rules, user_id FROM chronicles WHERE id = ?').get(ch.chronicle_id);
  if (!chron?.setting_id || BgWeb.mode(parse(chron.rules, {})) === 'off') return 0;
  const sid = chron.setting_id, bgs = parse(ch.backgrounds, {});
  const row = db.prepare('SELECT synced FROM character_bg_sync WHERE character_id = ? AND setting_id = ?').get(ch.id, sid);
  const prev = row ? parse(row.synced, {}) : {}, used = reserved(ch.id, sid), now = {};
  const mage = Kinds.type(ch.character_type).webLine === 'mage';
  let made = 0;
  db.transaction(() => {
    for (const [bg, v] of Object.entries(bgs)) {
      const d = BgWeb.def(bg), rating = Math.max(0, Math.floor(Number(v) || 0));
      if (!d || !['person', 'group', 'place'].includes(d.shape)) continue;
      now[bg] = rating;
      const n = Math.min(rating - (used[bg] || 0), rating - (Number(prev[bg]) || 0));
      if (n <= 0) continue;
      const content = { background: bg, dots: n, name: placeholderName(ch, d), line: d.shape === 'place' && mage ? 'mage' : 'mortal',
        public_text: '', notes: '', hidden: false, placeholder: true };
      if (d.shape === 'person') content.role = d.label;
      if (d.shape === 'place') content.kind = d.kind;
      const id = insert('setting_requests', { setting_id: sid, chronicle_id: chron.id, character_id: ch.id, user_id: ch.user_id, kind: d.shape, content: JSON.stringify(content) });
      apply(db.prepare('SELECT * FROM setting_requests WHERE id = ?').get(id), {}, null, true);
      made++;
    }
    db.prepare(`INSERT INTO character_bg_sync (character_id, setting_id, synced) VALUES (?, ?, ?)
      ON CONFLICT(character_id, setting_id) DO UPDATE SET synced = excluded.synced`).run(ch.id, sid, JSON.stringify(now));
  })();
  return made;
}
// Every player character of a setting (when its Storyteller opens it)
function syncSetting(sid) {
  let made = 0;
  for (const r of db.prepare(`SELECT ch.id FROM characters ch JOIN chronicles c ON c.id = ch.chronicle_id
    WHERE c.setting_id = ? AND (ch.is_npc IS NULL OR ch.is_npc = 0) AND (ch.is_draft IS NULL OR ch.is_draft = 0)`).all(sid)) {
    try { made += syncPlaceholders(r.id); } catch (err) { console.error('placeholders', r.id, err.message); }
  }
  return made;
}

module.exports = { syncPlaceholders, syncSetting, placeholders, dropPlaceholder, makeRoom, sheetTarget, personalItems, sanitize, reserved, overBudget, apply, setShown, owned, mineOut, pagesFor, syncPage, out, forSetting, forCharacter };
