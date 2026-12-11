// Test for cabals (CABALS-PLAN-2026-12-11, phase 1): a world's approvers make
// cabals of its player characters (participants only read them); a
// chronicle's Storytellers bring them in; stories follow them; on the
// setting's Web a cabal is a node, its members tied to it and allied, and it
// can be placed but not linked; players see their own cabal.
// Usage: node tools/cabals-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cabals-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('pl2','q@x.co','x','user'),('cost','c@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), pl2 = uid('pl2'), cost = uid('cost');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
const W2 = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Elsewhere', 'HGFEDCBA', ?)`).run(st).lastInsertRowid);
db.prepare(`INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, 'owner', 'created'), (?, ?, 'participant', 'join'), (?, ?, 'participant', 'join'), (?, ?, 'owner', 'created')`).run(WID, st, WID, pl, WID, pl2, W2, st);
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id) VALUES (?, 'Chicago', ?)`).run(st, WID).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?, ?)`).run(st, S1, WID).lastInsertRowid);
const C2 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, world_id) VALUES (?, 'Side Game', 'SIDEGA', 1, ?)`).run(cost, WID).lastInsertRowid);
const C3 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, world_id) VALUES (?, 'Far Away', 'FARAWY', 1, ?)`).run(st, W2).lastInsertRowid);
const pc = (u, name, c, type = 'mage') => Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, character_type) VALUES (?, ?, ?, ?)`).run(u, name, c, type).lastInsertRowid);
const pat = pc(pl, 'Pat', C), quinn = pc(pl2, 'Quinn', C), rae = pc(pl2, 'Rae', C2), far = pc(pl, 'Faraway', C3);
const npc = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, is_npc) VALUES (?, 'Lodin', ?, 1)`).run(st, C).lastInsertRowid);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/stories.js')));
app.use('/api', require(path.join(root, 'server/routes/cabals.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const Wb = `/api/worlds/${WID}/cabals`;

    // ── The world's cabals ──
    as(pl);
    let r = await j('POST', Wb, { name: 'Players’ own' });
    ok(r.s === 403, 'a participant can’t make a cabal');
    as(st);
    r = await j('GET', Wb);
    ok(r.s === 200 && r.b.can_manage && r.b.pcs.map(p => p.name).join() === 'Pat,Quinn,Rae', 'the owner manages cabals; the pickable PCs are the world’s, not NPCs or other worlds’');
    r = await j('POST', Wb, { name: 'Lantern Society', description: 'Seekers of lost light.', notes: 'Quinn is a spy.', member_ids: [pat, quinn] });
    ok(r.s === 201 && r.b.cabals[0].members.map(m => m.name).join() === 'Pat,Quinn' && r.b.cabals[0].notes === 'Quinn is a spy.', 'a cabal of two');
    const LS = r.b.id;
    r = await j('POST', Wb, { name: 'Bad', member_ids: [far] });
    ok(r.s === 400, 'not with a character from another world');
    r = await j('POST', Wb, { name: 'Bad', member_ids: [npc] });
    ok(r.s === 400, 'nor an NPC');
    r = await j('POST', Wb, { name: '  ' });
    ok(r.s === 400, 'a cabal needs a name');
    r = await j('POST', Wb, { name: 'Rae’s lot', member_ids: [rae] });
    const RL = r.b.id;
    as(pl); r = await j('GET', Wb);
    ok(r.s === 200 && !r.b.can_manage && r.b.cabals.length === 2 && !('notes' in r.b.cabals[0]) && !r.b.pcs.length, 'participants read cabals, without Storyteller notes');
    as(cost); r = await j('GET', Wb);
    ok(r.s === 403, 'someone outside the world can’t');
    as(st); r = await j('PUT', `${Wb}/${LS}`, { description: 'Seekers of the lost light.' });
    ok(r.b.cabals.find(c => c.id === LS).description === 'Seekers of the lost light.' && r.b.cabals.find(c => c.id === LS).members.length === 2, 'changing a cabal keeps its members unless sent');

    // ── A chronicle's cabals ──
    const Cb = `/api/chronicles/${C}/cabals`;
    r = await j('GET', Cb);
    ok(r.s === 200 && r.b.cabals.length === 0 && r.b.available.length === 2 && r.b.can_manage, 'a chronicle starts with none, and can bring in the world’s');
    r = await j('PUT', Cb, { cabal_ids: [LS, RL] });
    ok(r.s === 200 && r.b.cabals.map(c => c.name).join() === 'Lantern Society,Rae’s lot', 'the Storyteller brings two in');
    ok(r.b.cabals.find(c => c.id === RL).members[0].here === false, 'a member playing elsewhere is shown as not in this chronicle');
    const far1 = Number(db.prepare(`INSERT INTO cabals (world_id, name) VALUES (?, 'Far cabal')`).run(W2).lastInsertRowid);
    r = await j('PUT', Cb, { cabal_ids: [LS, far1] });
    ok(r.s === 400, 'not a cabal of another world');
    as(pl); r = await j('GET', Cb);
    ok(r.s === 200 && r.b.cabals.length === 2 && !r.b.can_manage, 'its players read them');
    r = await j('PUT', Cb, { cabal_ids: [] });
    ok(r.s === 403, 'but don’t choose them');

    // ── Stories follow cabals ──
    as(st);
    r = await j('POST', `/api/chronicles/${C}/stories`, { title: 'The Day From Hell', cabal_ids: [LS] });
    ok(r.s === 201 && r.b.stories[0].cabals.map(c => c.name).join() === 'Lantern Society' && r.b.chronicle.cabals.length === 2, 'a story follows a cabal of its chronicle');
    const story = r.b.id;
    r = await j('PUT', `/api/chronicles/${C}/stories/${story}`, { cabal_ids: [far1] });
    ok(r.s === 400, 'not one outside its chronicle');
    r = await j('POST', `/api/chronicles/${C}/stories`, { title: 'Nope', cabal_ids: [far1] });
    ok(r.s === 400 && !db.prepare(`SELECT 1 FROM stories WHERE title = 'Nope'`).get(), 'and a story made with a bad cabal isn’t made at all');
    await j('PUT', Cb, { cabal_ids: [RL] });
    r = await j('GET', `/api/chronicles/${C}/stories`);
    ok(r.b.stories[0].cabals.length === 0, 'a cabal taken out of the chronicle leaves its stories');
    await j('PUT', Cb, { cabal_ids: [LS, RL] });
    await j('PUT', `/api/chronicles/${C}/stories/${story}`, { cabal_ids: [LS] });

    // ── On the Web ──
    r = await j('GET', `/api/living-settings/${S1}/setting`);
    const cabs = r.b.players.cabals;
    const ls = cabs.find(c => c.id === LS), rl = cabs.find(c => c.id === RL);
    ok(ls && ls.members.sort().join() === [pat, quinn].sort().join(), 'the setting’s Web has the cabal and its members here');
    ok(rl && rl.members.length === 0, 'a cabal brought in shows even when its members play elsewhere');
    const WebModel = require(path.join(root, 'public/js/setting-web-model.js'));
    const g = WebModel.build(r.b);
    ok(g.byKey.get(`cabal:${LS}`)?.kind === 'cabal', 'the cabal is a node');
    const e = g.edges.filter(x => x.ref?.owner === `cabal:${LS}`);
    ok(e.filter(x => x.type === 'member').length === 2 && e.some(x => x.type === 'cabal-ally' && x.cat === 'alliance'), 'its members belong to it and are allied with each other');
    ok(WebModel.phrase(e.find(x => x.type === 'cabal-ally'), true) === 'is allied, in their cabal, with', 'the alliance reads as such');
    r = await j('PUT', `/api/living-settings/${S1}/setting/layout`, { nodes: [{ kind: 'cabal', id: LS, x: 100, y: 50, pinned: true }] });
    ok(r.s === 200 && db.prepare(`SELECT x FROM setting_layout WHERE node_kind = 'cabal' AND node_id = ?`).get(LS)?.x === 100, 'a cabal can be placed on the map');
    r = await j('POST', `/api/living-settings/${S1}/setting/links`, { a: { kind: 'cabal', id: LS }, b: { kind: 'pc', id: pat }, type: 'ally' });
    ok(r.s === 400, 'but not linked by hand: its ties come from membership');

    // ── Players ──
    as(pl); r = await j('GET', `/api/chronicles/${C}/setting/player?character_id=${pat}`);
    const pcab = r.b.web?.players?.cabals || [];
    ok(r.s === 200 && pcab.length === 1 && pcab[0].name === 'Lantern Society' && pcab[0].description === 'Seekers of the lost light.' && !JSON.stringify(pcab).includes('spy'), 'a player sees their cabal on their Web, without notes');

    // ── Removing ──
    as(st);
    r = await j('DELETE', `${Wb}/${LS}`);
    ok(r.s === 200 && !db.prepare('SELECT 1 FROM chronicle_cabals WHERE cabal_id = ?').get(LS) && !db.prepare('SELECT 1 FROM story_cabals WHERE cabal_id = ?').get(LS)
      && !db.prepare(`SELECT 1 FROM setting_layout WHERE node_kind = 'cabal' AND node_id = ?`).get(LS), 'deleting a cabal takes it out of chronicles, stories and the map');
    ok(db.prepare('SELECT COUNT(*) n FROM characters WHERE id IN (?, ?)').get(pat, quinn).n === 2, 'its characters stay');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
