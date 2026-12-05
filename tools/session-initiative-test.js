// Test for the initiative tracker (WEB-PLAN-2026-12-04.md, step 6d): saved on
// the session, Storyteller only, with everything sent checked and capped.
// Usage: node tools/session-initiative-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'session-init-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), otherId = uid('other'), miraId = uid('mira');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','INIT1',1)`).run(stId).lastInsertRowid);
const c2 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','INIT2',1)`).run(stId).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(uid('mira'), 'Mira', 'awakened', c1).lastInsertRowid);
const npc = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,1)`).run(stId, 'Goon', 'mortal', c1).lastInsertRowid);
const app = express(); app.use(express.json());
let sess = { userId: stId, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const C = `/api/chronicles/${c1}`;
    db.prepare('UPDATE characters SET dexterity = 3, wits = 2 WHERE id = ?').run(mira);
    const s = (await j('POST', `${C}/sessions`, {})).b;
    let r = await j('GET', `${C}/sessions/${s.id}`);
    ok(r.b.initiative && r.b.initiative.round === 0 && r.b.initiative.entries.length === 0 && !('initiative' in r.b.session), 'a new session has an empty tracker, sent apart from the session row');
    const mc = r.b.characters.find(c => c.id === mira);
    ok(mc.traits.find(t => t.key === 'attr.dexterity').value === 3 && mc.traits.find(t => t.key === 'attr.wits').value === 2, 'the session sends Dexterity and Wits for the rating');
    const state = { round: 1, turn: 1, reroll: false, entries: [
      { key: `pc:${mira}`, name: 'Mira', base: 5, roll: 7 },
      { key: 'cast:4', name: 'Lodin', base: 6, roll: 3, damage: 2, acted: true, note: 'Three actions' },
      { key: 'x:goon1', name: 'Goon', base: 99, roll: 14, damage: 12, held: 1 },
      { key: 'x:goon1', name: 'Goon again' },
      { key: 'bad key', name: 'Nope' },
      { key: 'x:blank', name: '   ' },
    ] };
    r = await j('PUT', `${C}/sessions/${s.id}/initiative`, state);
    ok(r.s === 200 && r.b.entries.length === 3, 'save it; duplicate, malformed and nameless entries are dropped');
    const g = r.b.entries[2];
    ok(g.base === 30 && g.roll === 10 && g.damage === 7 && g.held === true && g.acted === false, 'numbers are capped (rating 30, die 10, damage 7)');
    ok(r.b.round === 1 && r.b.turn === 1 && r.b.reroll === false && r.b.entries[1].note === 'Three actions', 'round, turn, the re-roll choice and notes keep');
    r = await j('GET', `${C}/sessions/${s.id}`);
    ok(r.b.initiative.entries.map(e => e.name).join() === 'Mira,Lodin,Goon' && r.b.initiative.entries[0].roll === 7, 'a reload brings the fight back');
    ok((await j('PUT', `${C}/sessions/${s.id}/initiative`, { entries: Array.from({ length: 41 }, (_, i) => ({ key: 'x:a' + i, name: 'A' + i })) })).s === 400, 'at most 40 in the tracker');
    ok((await j('PUT', `${C}/sessions/${s.id}/initiative`, [1, 2])).s === 400, 'the tracker must be an object');
    ok((await j('PUT', `${C}/sessions/${s.id}/initiative`, { round: 2, turn: 3, entries: [{ key: 'x:a', name: 'A' }] })).b.turn === 1, 'the turn can only sit one past the end (everyone has acted)');
    // Players never see or change it
    sess = { userId: miraId, role: 'awakened' };
    ok((await j('PUT', `${C}/sessions/${s.id}/initiative`, state)).s === 403, 'a player cannot change the tracker');
    r = await j('GET', `${C}/session`);
    ok(r.s === 200 && r.b.session && !JSON.stringify(r.b).includes('initiative') && !JSON.stringify(r.b).includes('Lodin'), 'a player’s view of the running session carries no tracker');
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('GET', `${C}/sessions/${s.id}`)).s === 403, 'nor can anyone else');
    sess = { userId: stId, role: 'awakened' };
    r = await j('PUT', `${C}/sessions/${s.id}/initiative`, { round: 0, entries: [] });
    ok(r.s === 200 && db.prepare('SELECT initiative FROM chronicle_sessions WHERE id = ?').get(s.id).initiative === '', 'clearing it empties the column');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
