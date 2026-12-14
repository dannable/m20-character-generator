// Test for the kind registry (NPC-VAMPIRE-PLAN-2026-12-14, phase 1): one
// table of character types and creation paths, shared by the browser and the
// server. Unknown types are refused by the server instead of being stored and
// read back as mages; the existing kinds behave as before.
// Usage: node tools/kinds-test.js <app dir>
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

const K = require(path.join(root, 'public/js/kinds.js'));

// ── The table ──
ok(K.TYPES.join() === 'awakened,mortal,sorcerer,statblock,vampire', 'five character types');
ok(!K.npcOnly('vampire') && !K.ruled('vampire') && K.isPath('vampire') && K.type('vampire').webLine === 'vampire' && K.editor('vampire') === 'vampire', 'a vampire is in New Character, outside the Mage rules, in its own editor');
ok(!K.allowed('vampire', {}) && K.allowed('vampire', { vampire: { allowVampires: true } }) && K.allowed('vampire', null), 'a chronicle takes vampires only when its Storyteller allows them; stand-alone always');
ok(K.paths({ sheet: true }).every(p => p.id !== 'vampire') && K.paths().some(p => p.id === 'vampire'), 'sheet pickers (NPC dialog, Web sheets) leave the vampire out');
ok(K.npcOnly('statblock') && !K.npcOnly('awakened') && !K.ruled('statblock') && K.ruled('mortal'), 'a stat block is NPC-only and outside the creation rules');
ok(K.paths().map(p => p.id).join() === 'awakened,nephandi,mortal,sorcerer,vampire', 'five creation paths, in picker order');
ok(K.path('nephandi').type === 'awakened' && K.path('nephandi').seed.affiliation === 'Nephandi', 'the Fallen are Awakened, seeded Nephandi');
ok(K.path('nephandi').gate === 'nephandi' && !K.path('awakened').gate, 'only the Fallen have a content gate');
ok(K.path('sorcerer').ref === 'M20 Sorcerer p. 103–105' && K.path('nephandi').ref.includes('Book of the Fallen'), 'book pages per path');
ok(K.typeOf(null) === 'awakened' && K.typeOf('') === 'awakened' && K.typeOf('mortal') === 'mortal', 'rows without a type are Awakened');
ok(K.type('sorcerer').steps === 'STEPS_SORCERER' && K.type(undefined).steps === 'STEPS_AWAKENED', 'creator steps per type');
ok(K.has('awakened', 'spheres') && !K.has('mortal', 'arete') && !K.has('sorcerer', 'arete') && K.has(null, 'arete'), 'what each type has');
ok(K.has('awakened', 'faction') && !K.has('sorcerer', 'faction') && !K.has('mortal', 'prism'), 'factions and Prism are the mage’s');
ok(K.type('sorcerer').webLine === 'mage' && K.type('mortal').webLine === 'mortal', 'Web lines (a sorcerer’s Sanctum is a mage place)');
ok(K.allowed('sorcerer', { sorcerer: { allowSorcerers: false } }) === false && K.allowed('sorcerer', {}) && K.allowed('sorcerer', null), 'chronicles can refuse Sorcerers');
ok(K.allowed('nephandi', { nephandi: { allowNephandi: false } }) === false && K.allowed('awakened', { nephandi: { allowNephandi: false } }), '…and the Fallen, without touching mages');
ok(!K.isPath('werewolf') && !K.allowed('werewolf', null) && K.path('werewolf') === null, 'nothing pretends to know a kind it doesn’t');

// ── The server ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kinds-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('pl','p@x.co','x','user')`).run();
const pl = db.prepare('SELECT id FROM users WHERE username = ?').get('pl').id;
const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
app.use((req, res, n) => { req.session = { userId: pl, role: 'user' }; n(); });
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const bad = await j('POST', '/api/characters', { name: 'Lestat', character_type: 'vampyre', is_draft: 1 });
    ok(bad.s === 400 && /kind/i.test(bad.b.error), `an unknown kind is refused (${bad.s})`);
    ok(!db.prepare(`SELECT 1 FROM characters WHERE name = 'Lestat'`).get(), '…and nothing is stored');
    for (const t of ['awakened', 'mortal', 'sorcerer']) {
      const r = await j('POST', '/api/characters', { name: 'A ' + t, character_type: t, is_draft: 1 });
      ok(r.s === 200 || r.s === 201, `a ${t} is made (${r.s})`);
    }
    const none = await j('POST', '/api/characters', { name: 'Old style', is_draft: 1 });
    ok(none.s === 200 || none.s === 201, `no type at all still works (${none.s})`);
    const id = db.prepare(`SELECT id FROM characters WHERE name = 'A mortal'`).get().id;
    const put = await j('PUT', '/api/characters/' + id, { character_type: 'ghoul' });
    ok(put.s === 400 && db.prepare('SELECT character_type FROM characters WHERE id = ?').get(id).character_type === 'mortal', `changing to an unknown kind is refused (${put.s})`);
    const put2 = await j('PUT', '/api/characters/' + id, { name: 'Still mortal' });
    ok(put2.s === 200, `an ordinary edit is fine (${put2.s})`);
  } catch (e) { fails++; console.error(e); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed'); process.exit(fails ? 1 : 0);
});
