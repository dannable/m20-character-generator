// Test for a chronicle's own cabal (2026-12-13): a chronicle can start with a
// cabal for its players' characters, in a world or not; characters made in it
// or joining it go in (and leaving takes them out); it is on the setting's
// Web; its Storytellers edit it, pick which cabal new characters join, and
// found more; it follows the chronicle into a world and survives the world.
// Usage: node tools/chronicle-cabal-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chron-cabal-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('pl2','q@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), pl2 = uid('pl2');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Great White North', 'GWNORTHX', ?)`).run(st).lastInsertRowid);
db.prepare(`INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, 'owner', 'created')`).run(WID, st);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
app.use('/api', require(path.join(root, 'server/routes/cabals.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/worlds', require(path.join(root, 'server/routes/worlds.js')));
const as = id => { sess = { userId: id, role: 'user' }; };
const members = cid => db.prepare('SELECT ch.name FROM cabal_members m JOIN characters ch ON ch.id = m.character_id WHERE m.cabal_id = ? ORDER BY ch.name').all(cid).map(r => r.name).join(',');

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };

    // ── A chronicle outside any world, with a cabal ──
    as(st);
    let r = await j('POST', '/api/chronicles', { name: 'Mystic Toronto', new_setting: { name: 'Toronto', year: '2000' }, cabal: { name: 'The Lantern Society' } });
    ok(r.s === 201 && !r.b.world_id && r.b.setting_id, 'a chronicle made outside any world, with a new setting');
    const C = r.b.id, code = r.b.join_code, sid = r.b.setting_id;
    const cab = db.prepare('SELECT * FROM cabals WHERE chronicle_id = ?').get(C);
    ok(cab && cab.name === 'The Lantern Society' && cab.world_id === null, 'its cabal is the chronicle’s own, in no world');
    ok(db.prepare('SELECT pc_cabal_id FROM chronicles WHERE id = ?').get(C).pc_cabal_id === cab.id && !!db.prepare('SELECT 1 FROM chronicle_cabals WHERE chronicle_id = ? AND cabal_id = ?').get(C, cab.id),
      'it is brought into the chronicle, and new characters join it');
    r = await j('POST', '/api/chronicles', { name: 'No Cabal', cabal: { name: '  ' } });
    ok(r.s === 201 && !db.prepare('SELECT 1 FROM cabals WHERE chronicle_id = ?').get(r.b.id), 'a blank name makes no cabal');

    // ── Characters go in ──
    as(pl);
    r = await j('POST', '/api/characters', { name: 'Bill', character_type: 'awakened', join_code: code, is_draft: 1 });
    ok(r.s === 201 && r.b.chronicle_id === C, 'Bill is made in the chronicle');
    const bill = r.b.id;
    ok(members(cab.id) === 'Bill', '…and is in the cabal');
    r = await j('POST', '/api/characters', { name: 'Solo', character_type: 'awakened', is_draft: 1 });
    const solo = r.b.id;
    ok(!db.prepare('SELECT 1 FROM cabal_members WHERE character_id = ?').get(solo), 'a stand-alone character is in no cabal');
    r = await j('PUT', `/api/characters/${solo}`, { join_code: code });
    ok(r.s === 200 && members(cab.id) === 'Bill,Solo', 'joining later puts it in the cabal');
    as(st);
    const npc = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, is_npc) VALUES (?, 'Lodin', ?, 1)`).run(st, C).lastInsertRowid);
    require(path.join(root, 'server/cabals.js')).onCharacterChronicle(npc);
    ok(!members(cab.id).includes('Lodin'), 'NPC sheets don’t join');

    // ── On the Web ──
    r = await j('GET', `/api/chronicles/${C}/setting`);
    const wc = r.b.players?.cabals || [];
    ok(r.s === 200 && wc.length === 1 && wc[0].name === 'The Lantern Society' && wc[0].members.length === 2, 'the setting’s Web has the cabal with both members');

    // ── The chronicle's page ──
    r = await j('GET', `/api/chronicles/${C}/cabals`);
    ok(r.s === 200 && r.b.can_make && r.b.cabals[0].own && r.b.cabals[0].auto && r.b.cabals[0].can_edit && r.b.auto_cabal_id === cab.id, 'its Storyteller sees it as the chronicle’s own, the one new characters join');
    ok(r.b.pcs.map(p => p.name).sort().join() === 'Bill,Solo', 'members are picked from the chronicle’s characters');
    r = await j('PUT', `/api/chronicles/${C}/cabals/${cab.id}`, { name: 'The Lantern Society', description: 'Keepers of the flame.', member_ids: [bill] });
    ok(r.s === 200 && members(cab.id) === 'Bill' && r.b.cabals[0].description === 'Keepers of the flame.', 'the Storyteller edits it outside any world');
    r = await j('POST', `/api/chronicles/${C}/cabals/new`, { name: 'The Rivals', member_ids: [solo], auto: false });
    ok(r.s === 201 && r.b.cabals.length === 2 && r.b.auto_cabal_id === cab.id, 'founds a second cabal; new characters still join the first');
    const riv = r.b.id;
    r = await j('PUT', `/api/chronicles/${C}/cabals`, { auto_cabal_id: riv });
    ok(r.s === 200 && r.b.auto_cabal_id === riv, 'picks the second as the one new characters join');
    r = await j('PUT', `/api/chronicles/${C}/cabals/${riv}`, { member_ids: [9999] });
    ok(r.s === 400, 'members must be the chronicle’s characters');
    as(pl);
    r = await j('POST', `/api/chronicles/${C}/cabals/new`, { name: 'Mine' });
    ok(r.s === 403, 'a player can’t found one');
    r = await j('GET', `/api/chronicles/${C}/cabals`);
    ok(r.s === 200 && !r.b.can_manage && r.b.cabals.every(c => !c.can_edit && !('notes' in c)), 'a player reads them, without notes');

    // ── Leaving ──
    r = await j('PUT', `/api/characters/${solo}`, { join_code: '' });
    ok(r.s === 200 && !members(riv).includes('Solo'), 'leaving the chronicle takes the character out of its cabals');

    // ── Into a world, and out again ──
    as(st);
    r = await j('PUT', `/api/worlds/chronicle/${C}`, { world_id: WID });
    ok(r.s === 200 && db.prepare('SELECT world_id FROM cabals WHERE id = ?').get(cab.id).world_id === WID, 'moved into a world, its cabals go with it');
    r = await j('GET', `/api/worlds/${WID}/cabals`);
    ok(r.s === 200 && r.b.cabals.some(c => c.id === cab.id), 'the world lists them');
    r = await j('DELETE', `/api/worlds/${WID}`);
    ok(r.s === 200 && db.prepare('SELECT world_id FROM cabals WHERE id = ?').get(cab.id)?.world_id === null, 'deleting the world keeps the chronicle’s cabals');

    // ── A chronicle in a world, with a cabal ──
    const W2 = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Other', 'OTHERWLD', ?)`).run(st).lastInsertRowid);
    db.prepare(`INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, 'owner', 'created')`).run(W2, st);
    r = await j('POST', '/api/chronicles', { name: 'Windsor Nights', world_id: W2, cabal: { name: 'The Bridge' } });
    ok(r.s === 201 && db.prepare('SELECT world_id FROM cabals WHERE chronicle_id = ?').get(r.b.id)?.world_id === W2, 'a chronicle in a world starts its cabal in that world');

    // ── Deleting ──
    r = await j('DELETE', `/api/chronicles/${C}/cabals/${riv}`);
    ok(r.s === 200 && db.prepare('SELECT pc_cabal_id FROM chronicles WHERE id = ?').get(C).pc_cabal_id === null && r.b.cabals.length === 1, 'deleting the cabal new characters join leaves none to join');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
