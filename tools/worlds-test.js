// Test for Worlds of Darkness, phase 1 (WORLDS-PLAN-2026-12-07.md): making a
// world, join links, roles and their limits, bringing chronicles and settings
// in and out, and the automatic memberships (a chronicle's Storytellers become
// approvers; a player whose character joins a chronicle in a world becomes a
// participant).
// Usage: node tools/worlds-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'worlds-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('ana','a@x.co','x','awakened'),('bo','b@x.co','x','user'),('cy','c@x.co','x','user'),('di','d@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const ana = uid('ana'), bo = uid('bo'), cy = uid('cy'), di = uid('di');
const shareOf = id => db.prepare('SELECT share_id FROM users WHERE id = ?').get(id).share_id;
// ana runs Chicago (with a setting), bo plays in it; di runs Gary
const sid = Number(db.prepare(`INSERT INTO settings (user_id, name, year) VALUES (?, 'Chicago by Night', '1999')`).run(ana).lastInsertRowid);
const chi = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active,setting_id) VALUES (?,'Chicago','JOIN1',1,?)`).run(ana, sid).lastInsertRowid);
const gary = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','JOIN2',1)`).run(di).lastInsertRowid);
db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(bo, 'Mira', 'awakened', chi);
const cyChar = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,is_npc,is_draft) VALUES (?,?,?,0,1)`).run(cy, 'Quill', 'awakened').lastInsertRowid);

const app = express(); app.use(express.json());
let sess = { userId: ana, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/worlds', require(path.join(root, 'server/routes/worlds.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
app.use('/api/transfers', require(path.join(root, 'server/routes/transfers.js')));
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const as = (id, role = 'user') => { sess = { userId: id, role }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const role = (w, u) => db.prepare('SELECT role FROM world_members WHERE world_id = ? AND user_id = ?').get(w, u)?.role || null;

    // ── Making a world ──
    as(ana, 'awakened');
    let r = await j('POST', '/api/worlds', { name: '' });
    ok(r.s === 400, 'a world needs a name');
    r = await j('POST', '/api/worlds', { name: 'The Windy City', description: 'Our shared Chicago.' });
    ok(r.s === 201 && r.b.my_role === 'owner', 'the creator is its owner');
    const W = r.b.id;
    r = await j('GET', '/api/worlds');
    ok(r.b.length === 1 && r.b[0].counts.members === 1, 'it is listed under my worlds');
    r = await j('GET', `/api/worlds/${W}`);
    ok(/^[A-Z2-9]{8}$/.test(r.b.join_code || ''), 'owners see an 8-letter join code');
    ok(r.b.log.some(l => l.action === 'created'), 'the change log starts with its creation');
    const code = r.b.join_code;

    // ── Strangers cannot see it ──
    as(cy);
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.s === 404, 'non-members cannot open a world');
    // ── Join link ──
    r = await j('GET', `/api/worlds/join/${code.toLowerCase()}`);
    ok(r.s === 200 && r.b.name === 'The Windy City' && r.b.owners[0] === 'ana' && !r.b.my_role, 'the join link shows the world before joining (any case)');
    r = await j('POST', `/api/worlds/join/${code}`);
    ok(r.s === 200 && r.b.role === 'participant' && role(W, cy) === 'participant', 'joining by link makes you a participant');
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.s === 200 && r.b.join_code === null, 'participants do not see the join code');
    r = await j('PUT', `/api/worlds/${W}`, { name: 'Mine now' });
    ok(r.s === 403, 'participants cannot rename the world');
    r = await j('PUT', `/api/worlds/${W}/members/${ana}`, { role: 'participant' });
    ok(r.s === 403, 'participants cannot change roles');

    // ── Owners change the link ──
    as(ana, 'awakened');
    r = await j('PUT', `/api/worlds/${W}/join`, { enabled: false });
    as(di); r = await j('GET', `/api/worlds/join/${code}`);
    ok(r.s === 404, 'a turned-off join link stops working');
    as(ana, 'awakened');
    r = await j('POST', `/api/worlds/${W}/join-code`);
    const code2 = r.b.join_code;
    ok(code2 && code2 !== code && r.b.join_enabled, 'a new link replaces the old one and turns it on');
    as(di); r = await j('GET', `/api/worlds/join/${code}`);
    ok(r.s === 404, 'the old link no longer works');

    // ── Roles ──
    as(ana, 'awakened');
    r = await j('PUT', `/api/worlds/${W}/members/${cy}`, { role: 'editor' });
    ok(r.s === 200 && role(W, cy) === 'editor', 'an owner makes someone an editor');
    r = await j('PUT', `/api/worlds/${W}/members/${cy}`, { role: 'wizard' });
    ok(r.s === 400, 'unknown roles are refused');
    r = await j('PUT', `/api/worlds/${W}/members/${ana}`, { role: 'approver' });
    ok(r.s === 400 && role(W, ana) === 'owner', 'the only owner cannot step down');
    r = await j('DELETE', `/api/worlds/${W}/members/${ana}`);
    ok(r.s === 400, 'the only owner cannot leave');

    // ── Bringing a chronicle in ──
    as(cy);
    r = await j('PUT', `/api/worlds/chronicle/${chi}`, { world_id: W });
    ok(r.s === 403, 'only its Storytellers can bring a chronicle in');
    as(ana, 'awakened');
    r = await j('PUT', `/api/worlds/chronicle/${chi}`, { world_id: W, with_setting: true });
    ok(r.s === 200 && r.b.setting?.moved, 'a chronicle comes in, and its setting with it');
    ok(db.prepare('SELECT world_id FROM chronicles WHERE id = ?').get(chi).world_id === W, 'the chronicle is in the world');
    ok(db.prepare('SELECT world_id FROM settings WHERE id = ?').get(sid).world_id === W, 'its setting is in the world');
    ok(role(W, bo) === 'participant', 'its players become participants');
    r = await j('GET', `/api/chronicles`);
    ok(r.b.find(c => c.id === chi)?.world?.name === 'The Windy City', 'chronicle cards name their world');
    r = await j('GET', `/api/chronicles/${chi}`);
    ok(r.b.world?.id === W, 'the chronicle page names its world');
    r = await j('GET', `/api/living-settings`);
    ok(r.b.find(s => s.id === sid)?.world?.id === W, 'setting cards name their world');
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.b.chronicles.length === 1 && r.b.chronicles[0].i_run && r.b.settings[0].name === 'Chicago by Night', 'the world page lists its chronicle and setting');
    ok(r.b.log.some(l => l.action === 'chronicle-in') && r.b.log.some(l => l.action === 'setting-in'), 'both moves are logged');

    // ── A Storyteller who is not an approver cannot bring things in ──
    as(di);
    r = await j('POST', `/api/worlds/join/${code2}`);
    r = await j('PUT', `/api/worlds/chronicle/${gary}`, { world_id: W });
    ok(r.s === 403 && /approvers/.test(r.b.error), 'participants cannot bring their chronicles in');
    r = await j('GET', '/api/worlds/mine/targets');
    ok(r.b.length === 0, 'and the world is not offered to them as a destination');
    as(ana, 'awakened');
    await j('PUT', `/api/worlds/${W}/members/${di}`, { role: 'approver' });
    as(di);
    r = await j('PUT', `/api/worlds/chronicle/${gary}`, { world_id: W });
    ok(r.s === 200, 'approvers bring their chronicles in');

    // ── A new player joins a chronicle in the world ──
    as(cy);
    await j('DELETE', `/api/worlds/${W}/members/${cy}`);
    ok(role(W, cy) === null, 'members can leave');
    r = await j('PUT', `/api/characters/${cyChar}`, { join_code: 'JOIN1' });
    ok(r.s === 200 && r.b._joined_world?.name === 'The Windy City', 'joining a chronicle in a world says so');
    ok(role(W, cy) === 'participant', 'and makes the player a participant');
    as(ana, 'awakened');
    await j('PUT', `/api/worlds/${W}/members/${cy}`, { role: 'editor' });
    as(cy);
    r = await j('PUT', `/api/characters/${cyChar}`, { join_code: 'JOIN1' });
    ok(role(W, cy) === 'editor' && !r.b._joined_world, 'automatic joins never lower a role');

    // ── Troupe play: a new co-Storyteller becomes an approver ──
    as(ana, 'awakened');
    r = await j('POST', `/api/transfers`, { kind: 'storyteller', item_id: chi, to: shareOf(bo) });
    const offer = r.b.id;
    as(bo);
    r = await j('POST', `/api/transfers/${offer}/accept`);
    ok(r.s === 200 && role(W, bo) === 'approver', 'accepting a Storyteller place makes you an approver');

    // ── Leaving needs your things out first ──
    as(di);
    r = await j('DELETE', `/api/worlds/${W}/members/${di}`);
    ok(r.s === 400 && /Gary/.test(r.b.error), 'you cannot leave while you run a chronicle in the world');
    r = await j('PUT', `/api/worlds/chronicle/${gary}`, { world_id: null });
    ok(r.s === 200 && db.prepare('SELECT world_id FROM chronicles WHERE id = ?').get(gary).world_id === null, 'a Storyteller takes their chronicle out');
    r = await j('DELETE', `/api/worlds/${W}/members/${di}`);
    ok(r.s === 200, 'then they can leave');

    // ── Several owners ──
    as(ana, 'awakened');
    await j('PUT', `/api/worlds/${W}/members/${bo}`, { role: 'owner' });
    r = await j('PUT', `/api/worlds/${W}/members/${ana}`, { role: 'approver' });
    ok(r.s === 200, 'with a second owner, the first can step down');
    r = await j('PUT', `/api/worlds/${W}`, { name: 'x' });
    ok(r.s === 403, 'and is no longer an owner');
    as(bo);
    r = await j('PUT', `/api/worlds/setting/${sid}`, { world_id: null });
    ok(r.s === 200, 'an owner can take a setting out even if it is not theirs');

    // ── Starting things inside a world ──
    as(ana, 'awakened');
    r = await j('POST', '/api/chronicles', { name: 'Evanston', world_id: W, new_setting: { name: 'Evanston' } });
    const ev = r.b.id;
    ok(r.s === 201 && db.prepare('SELECT world_id FROM chronicles WHERE id = ?').get(ev).world_id === W, 'a new chronicle can start in a world');
    ok(db.prepare('SELECT s.world_id FROM settings s JOIN chronicles c ON c.setting_id = s.id WHERE c.id = ?').get(ev).world_id === W, 'with its new setting');
    as(cy);
    r = await j('POST', '/api/chronicles', { name: 'Sneaky', world_id: W });
    ok(r.s === 403, 'editors cannot start chronicles in the world');
    r = await j('POST', '/api/living-settings', { name: 'Sneaky', world_id: W });
    ok(r.s === 403, 'nor settings');

    // ── Deleting a world keeps its chronicles ──
    as(bo);
    r = await j('DELETE', `/api/worlds/${W}`);
    ok(r.s === 200 && !db.prepare('SELECT 1 FROM worlds WHERE id = ?').get(W), 'an owner deletes the world');
    ok(db.prepare('SELECT COUNT(*) n FROM chronicles WHERE id IN (?, ?)').get(chi, ev).n === 2
      && db.prepare('SELECT COUNT(*) n FROM chronicles WHERE world_id IS NOT NULL').get().n === 0, 'its chronicles stay, outside any world');
    ok(db.prepare('SELECT COUNT(*) n FROM world_members').get().n === 0, 'its memberships go with it');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
