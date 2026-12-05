// Test for quests on threads (WEB-PLAN-2026-12-04.md, step 6c): steps, an
// in-game deadline, who is pursuing it (a "pursues" link), and what players see.
// Usage: node tools/setting-quests-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-quests-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), otherId = uid('other'), miraId = uid('mira');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','QST01',1)`).run(stId).lastInsertRowid);
const c2 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','QST02',1)`).run(stId).lastInsertRowid);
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
    const C = `/api/chronicles/${c1}`, P = `${C}/setting`;
    const cam = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire' })).b.id;
    let r = await j('POST', `${P}/threads`, { name: 'Find the missing ghoul', kind: 'quest', public_text: 'Someone has seen her.',
      steps: [{ text: 'Ask at the docks', shown: true }, { text: 'Learn who took her' }, { text: '   ' }], deadline: '1999-10-31' });
    ok(r.s === 201 && r.b.kind === 'quest' && r.b.steps.length === 2 && r.b.steps[0].shown && !r.b.steps[1].shown && !r.b.steps[0].done, 'a quest with steps (blank ones dropped)');
    ok(r.b.deadline === '1999-10-31' && r.b.deadline_shown === false, 'with a deadline, hidden from players by default');
    const q = r.b.id;
    ok((await j('PUT', `${P}/threads/${q}`, { deadline: '1999-02-30' })).s === 400, 'a deadline must be a real date');
    ok((await j('PUT', `${P}/threads/${q}`, { steps: 'nope' })).s === 400 && (await j('PUT', `${P}/threads/${q}`, { steps: Array.from({ length: 31 }, (_, i) => ({ text: 's' + i })) })).s === 400, 'steps must be a short list');
    r = await j('PUT', `${P}/threads/${q}`, { steps: [{ text: 'Ask at the docks', shown: true, done: true }, { text: 'Learn who took her', shown: true }, { text: 'The Prince knows', shown: false }] });
    ok(r.b.steps.filter(s => s.done).length === 1 && r.b.name === 'Find the missing ghoul', 'tick a step; the rest of the thread is untouched');
    r = await j('POST', `${P}/links`, { a: { kind: 'pc', id: mira }, b: { kind: 'thread', id: q }, type: 'pursues' });
    ok(r.s === 201 && r.b.type === 'pursues' && r.b.direction === 'forward', 'a PC pursues the quest (a link)');
    r = await j('POST', `${P}/links`, { a: { kind: 'faction', id: cam }, b: { kind: 'thread', id: q }, type: 'pursues' });
    ok(r.s === 201, 'and so does a faction');

    // What the player sees
    await j('PUT', `${P}/reveals`, { kind: 'thread', id: q, everyone: 1 });
    sess = { userId: miraId, role: 'awakened' };
    let pv = (await j('GET', `${C}/setting/player?character_id=${mira}`)).b;
    let t = pv.web.threads.find(x => x.id === q);
    ok(t && t.steps.map(s => s.text).join('|') === 'Ask at the docks|Learn who took her' && t.steps[0].done && !('shown' in t.steps[0]), 'player: only the shown steps, with whether they are done');
    ok(t.deadline === '' && !('notes' in t) && !('deadline_shown' in t), 'player: no deadline until it is shown, and no notes');
    ok(pv.web.links.some(l => l.type === 'pursues' && l.a.kind === 'pc' && l.a.id === mira) && !pv.web.links.some(l => l.a.kind === 'faction'), 'player: their own pursuit shows; the unknown faction’s does not');
    sess = { userId: stId, role: 'awakened' };
    await j('PUT', `${P}/threads/${q}`, { deadline_shown: true });
    sess = { userId: miraId, role: 'awakened' };
    t = (await j('GET', `${C}/setting/player?character_id=${mira}`)).b.web.threads.find(x => x.id === q);
    ok(t.deadline === '1999-10-31', 'player: the deadline once it is shown');
    sess = { userId: stId, role: 'awakened' };
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
