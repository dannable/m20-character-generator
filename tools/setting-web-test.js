// Test for the Web, step 1 (WEB-PLAN-2026-12-04.md): links between any two
// nodes, threads, link history, map positions, tags, and the reveals upgrade.
// Usage: node tools/setting-web-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// ── Upgrade: a database whose reveals table refuses threads and links ──
const tmp = path.join(os.tmpdir(), 'setting-web-' + Date.now());
fs.mkdirSync(tmp, { recursive: true });
const dbFile = path.join(tmp, 'characters.db');
{
  const old = new DatabaseSync(dbFile);
  old.exec(`CREATE TABLE settings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL,
      year TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', calendar_now TEXT NOT NULL DEFAULT '', calendar_start TEXT NOT NULL DEFAULT '',
      calendar_rules TEXT NOT NULL DEFAULT '{}', setting_options TEXT NOT NULL DEFAULT '{}', wizard TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE setting_reveals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    entity_kind TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event','place')),
    entity_id INTEGER NOT NULL, character_id INTEGER, stage INTEGER NOT NULL DEFAULT 1, revealed_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO settings (user_id, name) VALUES (1, 'Old town');
    INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, stage) VALUES (1, 'place', 5, 1);`);
  old.close();
}
process.env.DB_PATH = dbFile; process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const W = require(path.join(root, 'server/setting-web.js'));
{
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'setting_reveals'").get().sql;
  ok(sql.includes("'thread'") && sql.includes("'link'"), 'upgrade: reveals accept threads and links');
  ok(db.prepare("SELECT COUNT(*) n FROM setting_reveals WHERE entity_kind = 'place' AND entity_id = 5").get().n === 1, 'upgrade: existing reveals are kept');
  ok(db.prepare("PRAGMA table_info(setting_cast)").all().some(c => c.name === 'tags'), 'upgrade: cast, factions and places get tags');
}

// ── Sanitising ──
{
  ok(W.sanitizeTags(['  Elysium ', 'elysium', 'Big   Deal', '', 'x'.repeat(50)]).join('|') === 'elysium|big deal|' + 'x'.repeat(30), 'tags: trimmed, lower-case, unique, short');
  ok(W.sanitizeTags('a, b ,c').join() === 'a,b,c' && W.sanitizeTags(Array(20).fill(0).map((_, i) => 't' + i)).length === 12, 'tags: a comma list works; at most twelve');
  let r = W.sanitizeLink({ a: { kind: 'faction', id: 1 }, b: { kind: 'faction', id: 1 }, type: 'ally' });
  ok(!r.ok, 'a link needs two different ends');
  ok(!W.sanitizeLink({ a: { kind: 'faction', id: 1 }, b: { kind: 'demon', id: 2 }, type: 'ally' }).ok, 'unknown node kinds are refused');
  ok(!W.sanitizeLink({ a: { kind: 'faction', id: 1 }, b: { kind: 'cast', id: 2 }, type: 'frenemy' }).ok, 'unknown link types are refused');
  r = W.sanitizeLink({ a: { kind: 'cast', id: 1 }, b: { kind: 'cast', id: 2 }, type: 'lineage', strength: 9 });
  ok(r.ok && r.value.direction === 'forward' && r.value.strength === 5, 'sire/childe is one-way by default; strength 1–5');
  r = W.sanitizeLink({ a: { kind: 'cast', id: 1 }, b: { kind: 'pc', id: 2 }, type: 'ally', direction: 'sideways' });
  ok(r.ok && r.value.direction === 'both' && r.value.strength === 3, 'allies are two-way; an unknown direction falls back');
  r = W.sanitizeLink({ strength: 1, a: { kind: 'faction', id: 9 } }, { type: 'enemy', direction: 'both', strength: 4, a_kind: 'faction', a_id: 1 });
  ok(r.ok && r.value.strength === 1 && !('a_kind' in r.value) && !('type' in r.value), 'editing never moves the ends; partial update');
  ok(JSON.stringify(W.linkChange({ type: 'ally', strength: 3, hidden: 0 }, { strength: 2, hidden: 0 })) === '{"strength":{"from":3,"to":2}}', 'history records only what changed');
  ok(W.linkChange({ strength: 3 }, { strength: 3 }) === null, 'no change, no history');
  ok(!W.sanitizeThread({ name: ' ' }).ok && W.sanitizeThread({ name: 'The Prophecy', kind: 'nonsense' }).value.kind === 'plot', 'threads need a name; unknown kinds are plots');
  r = W.sanitizeLayout({ nodes: [{ kind: 'faction', id: 1, x: 10.04, y: -3, pinned: true }, { kind: 'faction', id: 1, x: 0, y: 0 }, { kind: 'pc', id: 2, x: 'a', y: 1 }, { kind: 'nope', id: 3, x: 1, y: 1 }] });
  ok(r.ok && r.value.length === 1 && r.value[0].x === 10 && r.value[0].pinned === 1, 'layout: one position per node; bad entries are skipped');
  ok(!W.sanitizeLayout({}).ok, 'layout needs a list');
}

// ── API ──
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), miraId = uid('mira'), otherId = uid('other');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','WEB01',1)`).run(stId).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(miraId, 'Mira', 'awakened', c1).lastInsertRowid);
const stray = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,NULL,0)`).run(otherId, 'Stray', 'awakened').lastInsertRowid);
const app = express(); app.use(express.json());
let sess = { userId: stId, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${c1}/setting`;
    await j('PUT', `${P}/calendar`, { now: '1999-10-12' });
    const prince = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', tags: ['Court', 'court', 'Elysium'] })).b;
    ok(prince.tags.join() === 'court,elysium', 'factions take tags');
    const anarchs = (await j('POST', `${P}/factions`, { name: 'Anarchs', line: 'vampire' })).b.id;
    const lodin = (await j('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: prince.id, tags: ['prince'] })).b;
    ok(lodin.tags.join() === 'prince', 'cast take tags');
    const ella = (await j('POST', `${P}/cast`, { name: 'Ella', line: 'vampire' })).b.id;
    const grove = (await j('POST', `${P}/places`, { name: 'Elysium', tags: 'neutral ground' })).b;
    ok(grove.tags.join() === 'neutral ground', 'places take tags');
    ok((await j('PUT', `${P}/cast/${lodin.id}`, { tags: [] })).b.tags.length === 0, 'tags can be cleared');

    // Threads
    ok((await j('POST', `${P}/threads`, { name: '' })).s === 400, 'a thread needs a name');
    let r = await j('POST', `${P}/threads`, { name: 'The Gehenna prophecy', kind: 'prophecy', tags: ['endtimes'], notes: 'It is all true.' });
    ok(r.s === 201 && r.b.kind === 'prophecy' && r.b.status === 'open' && r.b.tags.join() === 'endtimes', 'create a thread');
    const proph = r.b.id;
    r = await j('PUT', `${P}/threads/${proph}`, { status: 'dormant' });
    ok(r.b.status === 'dormant' && r.b.name === 'The Gehenna prophecy', 'edit a thread');

    // Links
    const N = (kind, id) => ({ kind, id });
    ok((await j('POST', `${P}/links`, { a: N('cast', lodin.id), b: N('cast', 99999), type: 'ally' })).s === 400, 'both ends must be in the setting');
    ok((await j('POST', `${P}/links`, { a: N('cast', lodin.id), b: N('pc', stray), type: 'ally' })).s === 400, 'a PC from outside the setting cannot be linked');
    r = await j('POST', `${P}/links`, { a: N('cast', lodin.id), b: N('pc', mira), type: 'boon', label: 'Saved her in ’97', hidden: true, tags: ['debt'] });
    ok(r.s === 201 && r.b.direction === 'forward' && r.b.hidden === true && r.b.a.kind === 'cast' && r.b.b.id === mira, 'link a cast member to a PC: a boon owed, kept secret');
    const boon = r.b.id;
    r = await j('POST', `${P}/links`, { a: N('faction', anarchs), b: N('thread', proph), type: 'involved', strength: 2 });
    ok(r.s === 201, 'link a faction to a thread');
    const inv = r.b.id;
    const l3 = (await j('POST', `${P}/links`, { a: N('cast', ella), b: N('place', grove.id), type: 'haunts' })).b.id;
    ok((await j('POST', `${P}/links`, { a: N('cast', ella), b: N('place', grove.id), type: 'secret' })).s === 201, 'two nodes can share more than one link');

    r = await j('PUT', `${P}/links/${boon}`, { strength: 5, hidden: false, notes: 'Called in at Elysium.' });
    ok(r.b.strength === 5 && r.b.hidden === false && r.b.notes === 'Called in at Elysium.', 'edit a link');
    await j('PUT', `${P}/links/${boon}`, { notes: 'Notes alone are not history.' });
    await j('PUT', `${P}/links/${boon}`, { history_note: 'Lodin reminded her of it.' });
    let h = (await j('GET', `${P}/links/${boon}/history`)).b;
    ok(h.length === 3 && h[2].action === 'created' && h[2].date === '1999-10-12', 'history: created, stamped with the in-game date');
    ok(h[1].change.strength.from === 3 && h[1].change.strength.to === 5 && h[1].change.hidden.to === 0, 'history: what changed, from and to');
    ok(h[0].note === 'Lodin reminded her of it.' && Object.keys(h[0].change).length === 0, 'history: a note on its own is recorded');

    // The payload
    let g = (await j('GET', P)).b;
    ok(g.links.length === 4 && g.threads.length === 1 && Array.isArray(g.layout), 'links, threads and layout are in the Storyteller’s payload');
    ok(g.cast.find(k => k.id === lodin.id).tags.length === 0 && Array.isArray(g.factions[0].tags), 'tags come back as lists');

    // Layout
    r = await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 120, y: -40, pinned: true }, { kind: 'pc', id: mira, x: 5, y: 5 }, { kind: 'cast', id: 99999, x: 0, y: 0 }] });
    ok(r.b.saved === 2 && r.b.skipped === 1, 'layout: nodes from elsewhere are skipped');
    await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 130, y: -40 }] });
    g = (await j('GET', P)).b;
    const pos = g.layout.find(n => n.kind === 'faction' && n.id === prince.id);
    ok(pos.x === 130 && pos.pinned === false && g.layout.length === 2, 'layout: positions are updated in place');
    {
      const at = async () => (await j('GET', P)).b.layout.find(n => n.kind === 'faction' && n.id === prince.id);
      ok(pos.w === 0 && pos.h === 0, 'card size: 0 is the usual size');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 130, y: -40, w: 300, h: 90 }] });
      let q = await at(); ok(q.w === 300 && q.h === 90, 'card size: saved with the position');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 150, y: -40 }] });
      q = await at(); ok(q.x === 150 && q.w === 300 && q.h === 90, 'card size: a move that leaves it out keeps it');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 150, y: -40, w: 5000, h: 1 }] });
      q = await at(); ok(q.w === 520 && q.h === 50, 'card size: kept between 150×50 and 520×240');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: prince.id, x: 130, y: -40, w: 0, h: 0 }] });
      q = await at(); ok(q.w === 0 && q.h === 0, 'card size: 0 puts it back to the usual size');
    }
    {
      // Inner maps: which map a position is on, and a node's map picked by hand
      const row = async (k, id) => (await j('GET', P)).b.layout.find(n => n.kind === k && n.id === id);
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, x: 10, y: 20, scope: `faction:${anarchs}` }] });
      let q = await row('cast', lodin.id); ok(q.scope === `faction:${anarchs}` && q.home === null, 'layout: a position remembers its map; the map it shows on is automatic');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, x: 11, y: 20 }] });
      q = await row('cast', lodin.id); ok(q.x === 11 && q.scope === `faction:${anarchs}`, 'layout: moving it keeps its map');
      r = await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, home: `faction:${prince.id}` }] });
      q = await row('cast', lodin.id); ok(r.b.saved === 1 && q.home === `faction:${prince.id}` && q.scope === '-' && q.x === 11, 'shows on: moved by hand; its old position no longer belongs to a map');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, home: '' }] });
      q = await row('cast', lodin.id); ok(q.home === '', 'shows on: the city map, by hand');
      await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, home: null }] });
      q = await row('cast', lodin.id); ok(q.home === null, 'shows on: back to automatic');
      r = await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin.id, home: 'faction:99999' }, { kind: 'faction', id: prince.id, home: `faction:${prince.id}` },
        { kind: 'cast', id: lodin.id, x: 0, y: 0, scope: 'pc:3' }, { kind: 'cast', id: lodin.id, home: 'somewhere' }] });
      ok(r.b.saved === 0, 'shows on: not a faction in this setting, the faction itself, or nonsense');
    }

    // Reveals of threads and links
    r = await j('PUT', `${P}/reveals`, { kind: 'thread', id: proph, characters: { [mira]: 1 } });
    ok(r.s === 200 && r.b.length === 1, 'a thread can be revealed to a player');
    ok((await j('PUT', `${P}/reveals`, { kind: 'link', id: boon, everyone: 1 })).s === 200, 'a link can be revealed');

    // ── The player's web (step 4) ──
    const PV = `/api/chronicles/${c1}/setting/player`;
    const pw = async () => (await j('GET', `${PV}?character_id=${mira}`)).b.web;
    const has = (w, id) => w.links.some(l => l.id === id);
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    let w = await pw();
    ok(w && w.players.pcs.some(p => p.id === mira) && !w.factions.length && !w.cast.length, 'player web: their own characters show; nothing else until revealed');
    ok(w.threads.length === 1 && Object.keys(w.threads[0]).sort().join() === 'deadline,id,kind,name,public_text,status,steps', 'player web: a revealed thread, allow-listed fields only');
    ok(!has(w, boon) && !has(w, inv), 'player web: a link shows only when both ends are known, even when revealed');
    ok(!('layout' in w) && !w.relations, 'player web: no map positions or faction standing');
    await j('PUT', `${P}/reveals`, { kind: 'cast', id: lodin.id, everyone: 1 });
    w = await pw();
    ok(has(w, boon) && w.cast[0].faction_id === null, 'player web: knowing both ends shows the link; an unknown faction is not named');
    await j('PUT', `${P}/reveals`, { kind: 'faction', id: prince.id, characters: { [mira]: 1 } });
    w = await pw();
    ok(w.cast.find(k => k.id === lodin.id).faction_id === prince.id, 'player web: membership shows once the faction is known');
    await j('PUT', `${P}/links/${boon}`, { hidden: true });
    ok(has(await pw(), boon), 'player web: a revealed link shows even when Storyteller-only');
    await j('PUT', `${P}/reveals`, { kind: 'link', id: boon, everyone: 0 });
    ok(!has(await pw(), boon), 'player web: a Storyteller-only link stays hidden…');
    await j('PUT', `${P}/reveals`, { kind: 'link', id: boon, characters: { [mira]: 1 } });
    w = await pw();
    ok(has(w, boon) && w.links.find(l => l.id === boon).hidden === false, '…until it is revealed to them');
    await j('PUT', `${P}/reveals`, { kind: 'faction', id: anarchs, everyone: 1 });
    ok(has(await pw(), inv), 'player web: a faction tied to a known thread');
    // Pictures: only of things the character knows
    ok((await j('PUT', `${P}/portraits/cast/${ella}`, { data: PNG })).s === 200 && (await j('PUT', `${P}/portraits/cast/${lodin.id}`, { data: PNG })).s === 200, 'portraits uploaded');
    const pic = async id => (await fetch(`${host}${PV}/portraits/cast/${id}?character_id=${mira}`)).status;
    ok(await pic(lodin.id) === 200 && await pic(ella) === 404, 'player portraits: a known NPC’s picture, not an unknown one’s');
    w = await pw();
    ok(w.portraits.some(p => p.kind === 'cast' && p.id === lodin.id) && !w.portraits.some(p => p.id === ella), 'player web: lists only pictures of known nodes');
    await j('PUT', `${P}/reveals`, { kind: 'cast', id: ella, everyone: 1 });
    await j('PUT', `${P}/reveals`, { kind: 'place', id: grove.id, everyone: 1 });
    w = await pw();
    ok(w.links.filter(l => l.a.kind === 'cast' && l.a.id === ella).length === 2 && await pic(ella) === 200, 'player web: both links between two known nodes; the picture too');
    const txt = JSON.stringify(w);
    ok(!/Called in at Elysium|It is all true|endtimes|neutral ground|"notes"|"tags"/.test(txt), 'player web: no notes or tags leak');
    // The player themself
    sess = { userId: miraId, role: 'awakened' };
    r = await j('GET', PV);
    ok(r.s === 200 && r.b.web.links.length === w.links.length, 'the player gets the same web');
    ok((await fetch(`${host}${PV}/portraits/cast/${lodin.id}?character_id=${stray}`)).status === 403, 'player portraits: only for your own character');
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('GET', PV)).s === 403 && (await fetch(`${host}${PV}/portraits/cast/${lodin.id}?character_id=${mira}`)).status === 403, 'someone outside the chronicle sees nothing');
    sess = { userId: stId, role: 'awakened' };

    // ── Step 5: the wizard (and the starter web) build threads and links ──
    {
      const ns = (await j('POST', '/api/living-settings', { name: 'Boston', year: '2001' })).b;
      const WB = `/api/living-settings/${ns.id}/wizard/build`;
      const base = { city: { name: 'Boston', start_date: '2001-10-01' }, factions: [{ key: 'f1', name: 'Camarilla', line: 'vampire' }, { key: 'f2', name: 'Anarchs', line: 'vampire' }],
        places: [{ key: 'p1', name: 'Elysium', holder: 'f1' }] };
      r = await j('POST', WB, { ...base, links: [{ a: { kind: 'faction', key: 'f1' }, b: { kind: 'faction', key: 'nope' }, type: 'ally' }] });
      ok(r.s === 400 && !(await j('GET', `/api/living-settings/${ns.id}/setting`)).b.factions.length, 'wizard: a link to an unknown key refuses the whole build');
      r = await j('POST', WB, { ...base,
        threads: [{ key: 't1', name: 'The missing ghoul', description: 'Nobody has seen her since the fire.' }],
        links: [{ a: { kind: 'faction', key: 'f1' }, b: { kind: 'faction', key: 'f2' }, type: 'boon', notes: 'Prince’s favour' },
          { a: { kind: 'faction', key: 'f2' }, b: { kind: 'faction', key: 'f1' }, type: 'ally', hidden: true, label: 'Secret pact' },
          { a: { kind: 'faction', key: 'f2' }, b: { kind: 'thread', key: 't1' }, type: 'involved' },
          { a: { kind: 'place', key: 'p1' }, b: { kind: 'thread', key: 't1' }, type: 'haunts' }] });
      ok(r.s === 200 && r.b.threads === 1 && r.b.links === 4, `wizard: threads and links are built (${JSON.stringify(r.b)})`);
      const nd = (await j('GET', `/api/living-settings/${ns.id}/setting`)).b;
      const pact = nd.links.find(l => l.label === 'Secret pact'), boonL = nd.links.find(l => l.type === 'boon');
      ok(pact.hidden === true && boonL.direction === 'forward' && boonL.notes === 'Prince’s favour' && nd.threads[0].name === 'The missing ghoul', 'wizard: links keep their type, direction, label and secrecy');
      const hh = (await j('GET', `/api/living-settings/${ns.id}/setting/links/${boonL.id}/history`)).b;
      ok(hh.length === 1 && hh[0].action === 'created' && hh[0].date === '2001-10-01', 'wizard: each link starts its history on the start date');
    }

    // Deleting a node takes its links, position and reveals; links go with their history
    await j('DELETE', `${P}/threads/${proph}`);
    g = (await j('GET', P)).b;
    ok(!g.links.some(l => l.id === inv) && !db.prepare("SELECT 1 FROM setting_reveals WHERE entity_kind = 'thread'").get(), 'deleting a thread drops its links and reveals');
    await j('DELETE', `${P}/cast/${ella}`);
    g = (await j('GET', P)).b;
    ok(!g.links.some(l => l.id === l3) && !db.prepare('SELECT 1 FROM setting_links WHERE a_kind = ? AND a_id = ?').get('cast', ella), 'deleting a cast member drops their links');
    await j('DELETE', `${P}/factions/${prince.id}`);
    ok(!(await j('GET', P)).b.layout.some(n => n.kind === 'faction'), 'deleting a faction drops its map position');
    // A PC who leaves the chronicle: the link is hidden, not lost
    db.prepare('UPDATE characters SET chronicle_id = NULL WHERE id = ?').run(mira);
    ok(!(await j('GET', P)).b.links.some(l => l.id === boon), 'a PC who leaves: their links drop out of the web');
    db.prepare('UPDATE characters SET chronicle_id = ? WHERE id = ?').run(c1, mira);
    ok((await j('GET', P)).b.links.some(l => l.id === boon), '…and come back when they return');
    await j('DELETE', `${P}/links/${boon}`);
    ok(!db.prepare('SELECT 1 FROM setting_link_history WHERE link_id = ?').get(boon) && !db.prepare("SELECT 1 FROM setting_reveals WHERE entity_kind = 'link'").get(), 'deleting a link drops its history and reveals');
    db.prepare('DELETE FROM characters WHERE id = ?').run(mira);
    ok(!db.prepare("SELECT 1 FROM setting_layout WHERE node_kind = 'pc'").get(), 'deleting a character drops its map position');

    // Someone else's setting
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('POST', `${P}/links`, { a: N('faction', anarchs), b: N('cast', lodin.id), type: 'ally' })).s >= 403, 'only the Storyteller can draw links');
    ok((await j('PUT', `${P}/layout`, { nodes: [] })).s >= 403, '…or move nodes');
    sess = { userId: stId, role: 'awakened' };
  } catch (e) { console.error(e); fails++; }
  srv.close();
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
