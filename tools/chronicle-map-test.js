// Test for the chronicle map (CABALS-PLAN-2026-12-11, phase 2): what a
// chronicle's map shows (its scenes' places, NPCs and threads, its player
// characters and cabals), bringing nodes in and leaving them out, its own
// layout, other settings its stories use, and who may use it.
// Usage: node tools/chronicle-map-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { const outer = !this.d.isTransaction; if (outer) this.d.exec('BEGIN'); else this.d.exec('SAVEPOINT t');
    try { const r = fn(...a); this.d.exec(outer ? 'COMMIT' : 'RELEASE t'); return r; } catch (e) { this.d.exec(outer ? 'ROLLBACK' : 'ROLLBACK TO t'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chron-map-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');
const ins = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);

ins(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user')`);
ins(`INSERT INTO users (username,email,password_hash,role) VALUES ('pl','p@x.co','x','user')`);
const st = 1, pl = 2;
const S1 = ins(`INSERT INTO settings (user_id, name) VALUES (?, 'Chicago')`, st);
const S2 = ins(`INSERT INTO settings (user_id, name) VALUES (?, 'Umbra')`, st);
const S3 = ins(`INSERT INTO settings (user_id, name) VALUES (?, 'Not mine')`, pl);
const C = ins(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?)`, st, S1);
const pat = ins(`INSERT INTO characters (user_id, name, chronicle_id, character_type) VALUES (?, 'Pat', ?, 'mage')`, pl, C);
const npcChar = ins(`INSERT INTO characters (user_id, name, chronicle_id, is_npc) VALUES (?, 'Sheet NPC', ?, 1)`, st, C);
const fac = ins(`INSERT INTO setting_factions (setting_id, name) VALUES (?, 'The Prince''s Court')`, S1);
const other = ins(`INSERT INTO setting_factions (setting_id, name) VALUES (?, 'Elsewhere Inc')`, S1);
const lodin = ins(`INSERT INTO setting_cast (setting_id, name, faction_id) VALUES (?, 'Lodin', ?)`, S1, fac);
const nobody = ins(`INSERT INTO setting_cast (setting_id, name) VALUES (?, 'Nobody')`, S1);
const bar = ins(`INSERT INTO setting_places (setting_id, name) VALUES (?, 'The Bar')`, S1);
const th = ins(`INSERT INTO setting_threads (setting_id, name) VALUES (?, 'Missing girl')`, S1);
const spirit = ins(`INSERT INTO setting_cast (setting_id, name) VALUES (?, 'A spirit')`, S2);
const story = ins(`INSERT INTO stories (chronicle_id, title) VALUES (?, 'The Day From Hell')`, C);
const ch1 = ins(`INSERT INTO chapters (story_id, title) VALUES (?, 'One')`, story);
ins(`INSERT INTO scenes (chapter_id, title, place_id, cast_ids, thread_ids) VALUES (?, 'At the bar', ?, ?, ?)`, ch1, bar, JSON.stringify([lodin]), JSON.stringify([th]));
ins(`INSERT INTO scenes (chapter_id, title, setting_id, cast_ids) VALUES (?, 'Step sideways', ?, ?)`, ch1, S2, JSON.stringify([spirit]));
const WID = ins(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`, st);
const cab = ins(`INSERT INTO cabals (world_id, name) VALUES (?, 'Lanterns')`, WID);
db.prepare('INSERT INTO chronicle_cabals (chronicle_id, cabal_id) VALUES (?, ?)').run(C, cab);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicle-map.js')));
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const M = `/api/chronicles/${C}/map`;
    let r = await j('GET', M);
    ok(r.s === 200 && r.b.setting_id === S1, 'the map opens on the chronicle’s own setting');
    const used = r.b.used;
    ok(used[`place:${bar}`] && used[`cast:${lodin}`] && used[`thread:${th}`], 'its scenes’ place, NPC and thread are on it');
    ok(/At the bar/.test(used[`cast:${lodin}`][0]) && /The Day From Hell/.test(used[`cast:${lodin}`][0]), 'each says which scene uses it');
    ok(used[`pc:${pat}`] && !used[`pc:${npcChar}`], 'its player characters, not NPC sheets');
    ok(used[`cabal:${cab}`], 'its cabals');
    ok(!used[`cast:${nobody}`] && !used[`cast:${spirit}`] && !used[`faction:${other}`], 'not what it doesn’t use, nor another setting’s');
    ok(r.b.settings.map(s => s.name).join() === 'Chicago,Umbra', 'it can switch to the other setting its stories use');

    r = await j('GET', `${M}?setting=${S2}`);
    ok(r.s === 200 && r.b.used[`cast:${spirit}`] && !r.b.used[`place:${bar}`] && !r.b.used[`pc:${pat}`], 'the other setting’s map has its own scenes’ nodes');
    r = await j('GET', `${M}?setting=${S3}`);
    ok(r.s === 404, 'not a setting the Storyteller can’t use');

    r = await j('PUT', `${M}/${S1}/nodes`, { kind: 'cast', id: nobody, shown: true });
    ok(r.s === 200 && r.b.shown.includes(`cast:${nobody}`), 'bring a node in by hand');
    r = await j('PUT', `${M}/${S1}/nodes`, { kind: 'place', id: bar, shown: false });
    ok(r.b.hidden.includes(`place:${bar}`), 'leave one out');
    r = await j('PUT', `${M}/${S1}/nodes`, { kind: 'place', id: bar, shown: null });
    ok(!r.b.hidden.includes(`place:${bar}`) && r.b.used[`place:${bar}`], 'put it back');
    r = await j('PUT', `${M}/${S1}/nodes`, { kind: 'spaceship', id: 1, shown: true });
    ok(r.s === 400, 'not a kind of node');

    r = await j('PUT', `${M}/${S1}/layout`, { nodes: [{ kind: 'cast', id: lodin, x: 120, y: -40, pinned: true, w: 260 }, { kind: 'cabal', id: cab, x: 5, y: 6 }] });
    ok(r.s === 200, 'save positions');
    r = await j('GET', M);
    const L = r.b.layout.find(p => p.kind === 'cast' && p.id === lodin);
    ok(L && L.x === 120 && L.y === -40 && L.pinned === 1 && L.w === 260 && r.b.layout.some(p => p.kind === 'cabal'), 'they come back');
    ok(!db.prepare('SELECT 1 FROM setting_layout WHERE setting_id = ?').get(S1), 'and the setting’s own layout is untouched');
    r = await j('PUT', `${M}/${S2}/layout`, { nodes: [{ kind: 'cast', id: lodin, x: 999, y: 0 }] });
    r = await j('GET', M);
    ok(r.b.layout.find(p => p.kind === 'cast' && p.id === lodin).x === 120, 'each setting’s chronicle map has its own positions');

    // What [[ offers in story text
    r = await j('GET', `/api/chronicles/${C}/link-targets`);
    const keys = (r.b.targets || []).map(t => t.key);
    ok(r.s === 200 && [`faction:${fac}`, `cast:${lodin}`, `cast:${nobody}`, `place:${bar}`, `thread:${th}`, `pc:${pat}`, `cabal:${cab}`, `cast:${spirit}`].every(k => keys.includes(k)),
      'link targets: the settings’ factions, NPCs, places and threads, its characters and cabals');
    ok(!keys.includes(`pc:${npcChar}`) && r.b.targets.find(t => t.key === `cast:${spirit}`).setting === 'Umbra', 'not NPC sheets; each says its setting');
    const Tl = require(path.join(root, 'server/timeline.js'));
    ok(typeof Tl === 'object', 'the timeline loads with plain-text links');

    as(pl);
    r = await j('GET', M);
    ok(r.s === 403, 'a player can’t open the chronicle map');
    r = await j('PUT', `${M}/${S1}/nodes`, { kind: 'cast', id: nobody, shown: false });
    ok(r.s === 403, 'nor change it');
    r = await j('GET', `/api/chronicles/${C}/link-targets`);
    ok(r.s === 403, 'nor list link targets');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
