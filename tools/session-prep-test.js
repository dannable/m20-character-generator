// Test for session prep (WEB-PLAN-2026-12-04.md, step 6a): the Web's nodes a
// session brings into play, moving them onto the session when it starts, and
// revealing them to the chronicle's players afterwards.
// Usage: node tools/session-prep-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'session-prep-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), otherId = uid('other'), miraId = uid('mira');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','PREP1',1)`).run(stId).lastInsertRowid);
const c2 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','PREP2',1)`).run(stId).lastInsertRowid);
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
    ok((await j('PUT', `${C}/sessions/next/nodes`, { kind: 'faction', id: 1 })).s === 400, 'no setting yet: nothing to prepare');
    const cam = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire' })).b.id;
    const lodin = (await j('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire' })).b.id;
    const ely = (await j('POST', `${P}/places`, { name: 'Elysium' })).b.id;
    const plot = (await j('POST', `${P}/threads`, { name: 'The missing ghoul' })).b.id;
    const sid = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(c1).setting_id;
    db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(sid, c2);
    const S = `/api/living-settings/${sid}/setting`;

    // ── Preparing the next session, from the chronicle and from the Web ──
    let r = await j('PUT', `${C}/sessions/next/nodes`, { kind: 'cast', id: lodin, note: 'Summons them to Elysium' });
    ok(r.s === 200 && r.b.length === 1 && r.b[0].note === 'Summons them to Elysium', 'bring an NPC into the next session, with a note');
    ok((await j('PUT', `${C}/sessions/next/nodes`, { kind: 'pc', id: mira })).s === 400 && (await j('PUT', `${C}/sessions/next/nodes`, { kind: 'faction', id: 9999 })).s === 400, 'only the setting’s factions, NPCs, places and threads');
    r = await j('PUT', `${S}/prep`, { chronicle_id: c1, kind: 'place', id: ely });
    ok(r.s === 200 && r.b.length === 2 && r.b.every(n => n.chronicle_id === c1), 'bring a place in from the Web');
    ok((await j('PUT', `${S}/prep`, { chronicle_id: c1, kind: 'place', id: ely })).b.length === 2, 'adding twice keeps one');
    await j('PUT', `${S}/prep`, { chronicle_id: c2, kind: 'thread', id: plot });
    ok((await j('PUT', `${S}/prep`, { chronicle_id: 9999, kind: 'thread', id: plot })).s === 400, 'only chronicles played in the setting');
    const d = (await j('GET', S)).b;
    ok(d.prep.length === 3 && d.prep.filter(n => n.chronicle_id === c2).length === 1, 'the setting lists every chronicle’s next session');
    await j('PUT', `${C}/sessions/next/nodes`, { kind: 'faction', id: cam });
    r = await j('PUT', `${C}/sessions/next/nodes`, { kind: 'faction', id: cam, on: false });
    ok(r.b.length === 2 && !r.b.some(n => n.kind === 'faction'), 'take a node back out');

    // ── Starting a session takes the list ──
    const s1 = (await j('POST', `${C}/sessions`, { title: 'Night one' })).b;
    let sd = (await j('GET', `${C}/sessions/${s1.id}`)).b;
    ok(sd.setting_id === sid && sd.nodes.length === 2 && sd.nodes.some(n => n.kind === 'cast' && n.id === lodin), 'the session starts with the prepared nodes');
    ok((await j('GET', `${C}/sessions/next/nodes`)).b.length === 0, 'the next session starts empty again');
    ok((await j('GET', `/api/chronicles/${c2}/sessions/next/nodes`)).b.length === 1, 'another chronicle’s list is untouched');
    r = await j('PUT', `${C}/sessions/${s1.id}/nodes`, { kind: 'thread', id: plot });
    ok(r.b.length === 3, 'bring something in during the session');

    // ── Revealing ──
    ok((await j('POST', `${C}/sessions/${s1.id}/nodes/reveal`, { kind: 'faction', id: cam })).s === 400, 'only what is in play can be revealed from the session');
    await j('PUT', `${S}/reveals`, { kind: 'place', id: ely, everyone: 1 });
    r = await j('POST', `${C}/sessions/${s1.id}/nodes/reveal`, { kind: 'cast', id: lodin });
    ok(r.s === 200 && r.b.revealed === 1 && r.b.nodes.find(n => n.kind === 'cast').revealed, 'reveal an NPC to the chronicle’s players');
    const rv = db.prepare("SELECT character_id FROM setting_reveals WHERE entity_kind = 'cast' AND entity_id = ?").all(lodin);
    ok(rv.length === 1 && rv[0].character_id === mira, 'only player characters learn it (not NPC sheets)');
    await j('POST', `${C}/sessions/${s1.id}/nodes/reveal`, { kind: 'place', id: ely });
    ok(db.prepare("SELECT COUNT(*) n FROM setting_reveals WHERE entity_kind = 'place' AND entity_id = ?").get(ely).n === 1, 'something everyone already knows is left alone');
    ok((await j('POST', `${C}/sessions/next/nodes/reveal`, { kind: 'cast', id: lodin })).s === 400, 'reveal from a session, not from the plan');

    // ── The journal (step 6b) ──
    await j('PATCH', `${C}/sessions/${s1.id}`, { recap: 'Lodin summoned the coterie to Elysium.' });
    await j("POST", `${C}/sessions/${s1.id}/end`, {});
    let pd = (await j('GET', S)).b;
    ok(pd.appearances.filter(a => a.session_id === s1.id).length === 3 && pd.appearances.some(a => a.kind === 'cast' && a.id === lodin && a.revealed), 'the setting knows which sessions each node was in');
    ok(pd.sessions.find(x => x.id === s1.id).recap_shared === 0 && /Elysium/.test(pd.sessions.find(x => x.id === s1.id).recap), 'recaps are private until shared');
    sess = { userId: miraId, role: 'awakened' };
    let pv = (await j('GET', `${C}/setting/player?character_id=${mira}`)).b;
    ok(Array.isArray(pv.journal) && pv.journal.length === 0, 'player: no journal entries before the recap is shared');
    sess = { userId: stId, role: 'awakened' };
    ok((await j('PATCH', `${C}/sessions/${s1.id}`, { recap_shared: true })).b.recap_shared === 1, 'share the recap');
    sess = { userId: miraId, role: 'awakened' };
    pv = (await j('GET', `${C}/setting/player?character_id=${mira}`)).b;
    const je = pv.journal[0];
    ok(pv.journal.length === 1 && /Elysium/.test(je.recap) && je.number === 1, 'player: the shared recap is in the journal');
    ok(je.featured.sort().join() === [`cast:${lodin}`, `place:${ely}`].sort().join(), `player: it names only what Mira knows (${je.featured.join(', ')})`);
    ok(pv.web.journal?.length === 1, 'player: the web carries the journal too');
    sess = { userId: stId, role: 'awakened' };

    // ── Deleting a node drops it from every list; other people stay out ──
    await j('DELETE', `${P}/threads/${plot}`);
    ok(!(await j('GET', `${C}/sessions/${s1.id}/nodes`)).b.some(n => n.kind === 'thread') && (await j('GET', `/api/chronicles/${c2}/sessions/next/nodes`)).b.length === 0, 'a deleted thread leaves every session');
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('GET', `${C}/sessions/next/nodes`)).s === 403 && (await j('PUT', `${S}/prep`, { chronicle_id: c1, kind: 'cast', id: lodin })).s === 403, 'another user cannot see or change the prep');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
