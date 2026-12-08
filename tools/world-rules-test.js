// Test for rules from a world's encyclopedia (WORLDS-PLAN-2026-12-07,
// phase 5): a world's changed, deleted and added merits, flaws, Backgrounds,
// rotes and wonders reach characters in its chronicles; hidden pages and open
// proposals do not; a chronicle's own house rules and custom content are
// copied in when it joins (keeping the ids characters hold), merged by name,
// copied again when new ones are added, and come back if it leaves; the
// members' custom content and the join-code lookup carry the world's.
// Usage: node tools/world-rules-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'world-rules-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const WR = require(path.join(root, 'server/world-rules.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('ed','e@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), ed = uid('ed');
const rules = { customMerits: [{ id: 'cm_ironwill', name: 'Hard Head', cost: 3, category: 'Mental', description: 'Hard to sway.' }, { id: 'cm_dupe', name: 'Lucky', cost: 2, category: 'Supernatural', description: 'Ours.' }],
  customFlaws: [{ id: 'cf_nightmares2', name: 'Bad Dreams', cost: 1, category: 'Mental', description: 'Sleeps badly.' }],
  customBackgrounds: [{ id: 'cb_rep', name: 'Street Rep', description: 'Known on the street.', max: 3 }] };
const CH = Number(db.prepare(`INSERT INTO chronicles (user_id, name, rules, join_code, is_active) VALUES (?, 'Night Shift', ?, 'JOINME', 1)`).run(st, JSON.stringify(rules)).lastInsertRowid);
const CH2 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, rules, is_active) VALUES (?, 'Day Shift', ?, 1)`.replace('(user_id, name, rules, is_active)', '(user_id, name, rules, is_active, join_code)').replace('?, 1)', "?, 1, 'DAYSHI')")).run(st, JSON.stringify({ customMerits: [{ id: 'cm_other', name: 'Hard Head', cost: 2, category: 'Mental' }] })).lastInsertRowid);
db.prepare(`INSERT INTO chronicle_custom_rotes (chronicle_id, name, spheres, description, source) VALUES (?, 'Kitchen Fire', '{"forces":2,"prime":1}', 'Lights a fire.', 'Table')`).run(CH);
db.prepare(`INSERT INTO chronicle_custom_wonders (chronicle_id, name, description, level) VALUES (?, 'Grandma’s Locket', 'Warm to the touch.', 2)`).run(CH);
const CHAR = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, merits) VALUES (?, 'Pat', ?, '{"cm_ironwill":3}')`).run(pl, CH).lastInsertRowid);
const W = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
for (const [u, r] of [[st, 'owner'], [pl, 'participant'], [ed, 'editor']]) db.prepare('INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, ?, ?)').run(W, u, r, 'test');

const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/wiki', require(path.join(root, 'server/routes/wiki.js')));
app.use('/api/worlds', require(path.join(root, 'server/routes/worlds.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const base = `/api/wiki/${W}`;

    // ── Before joining: nothing from the world ──
    as(pl); let r = await j('GET', `/api/characters/${CHAR}`);
    ok(r.s === 200 && !r.b._worldRules, 'a chronicle outside any world has no world rules');

    // ── The chronicle joins: its content is copied in ──
    as(st); r = await j('PUT', `/api/worlds/chronicle/${CH}`, { world_id: W });
    ok(r.s === 200, 'the chronicle joins the world');
    r = await j('GET', `${base}/rules`);
    const R = r.b;
    const iron = R.merit.added.find(m => m.name === 'Hard Head');
    ok(iron && iron.id === 'cm_ironwill' && iron.cost === '3' && iron.category === 'Mental', 'a house-rule merit is copied in, keeping the id characters hold, with its cost and category');
    ok(R.flaw.added.some(f => f.id === 'cf_nightmares2' && f.name === 'Bad Dreams'), 'house-rule flaws too');
    ok(R.background.added.some(b => b.id === 'cb_rep' && b.max === 3), 'and Backgrounds, with their maximum');
    const fire = R.rote.added.find(x => x.name === 'Kitchen Fire');
    ok(fire && fire.spheres.forces === 2 && fire.spheres.prime === 1, 'custom rotes keep their Spheres');
    ok(R.wonder.added.some(w => w.name === 'Grandma’s Locket' && w.level === 2), 'custom wonders keep their cost');
    ok(!R.merit.added.some(m => m.name === 'Lucky') && R.aliases.cm_dupe === 'lucky', 'a house rule named like a book merit points at the book’s, not a second page');
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.b.log.some(l => l.action === 'wiki-imported' && l.detail.chronicle === 'Night Shift' && l.detail.count === 5), 'the change log says what was copied in');
    r = await j('GET', `${base}/entry/${iron.page}`);
    ok(r.s === 200 && r.b.title === 'Hard Head' && r.b.world.created, 'the copied merit is a page in the world’s encyclopedia');

    // ── A second chronicle with a same-named merit merges into the page ──
    r = await j('PUT', `/api/worlds/chronicle/${CH2}`, { world_id: W });
    r = await j('GET', `${base}/rules`);
    ok(r.b.merit.added.filter(m => m.name === 'Hard Head').length === 1 && r.b.aliases.cm_other === 'cm_ironwill', 'the same name from another chronicle merges, its id pointing at the page');

    // ── An approver changes, deletes and adds ──
    const luck = await j('GET', `${base}/entry/merit:lucky`);
    const c0 = { title: luck.b.title, summary: luck.b.summary, body: luck.b.text, tags: luck.b.tags.filter(t => !/^(type|line):/.test(t)), stats: [['Cost', '5'], ['Category', 'Supernatural']], levels: [] };
    r = await j('PUT', `${base}/entry/merit:lucky`, { content: c0, base_rev: null });
    ok(r.s === 200 && r.b.applied, 'an owner changes Lucky’s cost');
    r = await j('DELETE', `${base}/entry/merit:acute-senses`, { message: 'Not in our game' });
    ok(r.s === 200, 'and deletes Acute Senses');
    r = await j('POST', `${base}/pages`, { content: { title: 'Cold Blood', type: 'flaw', summary: 'Feels nothing.', stats: [['Cost', '2'], ['Category', 'social']] } });
    ok(r.s === 200 || r.s === 201, 'and adds a flaw');
    r = await j('POST', `${base}/pages`, { content: { title: 'Secret Pact', type: 'merit', summary: 'Shh.', stats: [['Cost', '4']] }, hidden: true });
    const hiddenPage = r.b.id || r.b.page;
    r = await j('GET', `${base}/rules`);
    ok(r.b.merit.changed.lucky && r.b.merit.changed.lucky.cost === '5' && r.b.merit.changed.lucky.category === 'Supernatural', 'the changed cost and category reach the rules');
    ok(r.b.merit.removed.includes('acute_senses'), 'the deleted merit is no longer offered');
    ok(r.b.flaw.added.some(f => f.name === 'Cold Blood' && f.cost === '2' && f.category === 'Social' && /^w_flaw_cold_blood/.test(f.id)), 'the new flaw is offered, its category tidied');
    const hp = db.prepare(`SELECT page_id FROM world_pages WHERE world_id = ? AND title = 'Secret Pact'`).get(W);
    if (hp && !hiddenPage) db.prepare('UPDATE world_pages SET hidden = 1 WHERE world_id = ? AND page_id = ?').run(W, hp.page_id);
    r = await j('GET', `${base}/rules`);
    ok(!r.b.merit.added.some(m => m.name === 'Secret Pact'), 'hidden pages never feed the rules');

    // ── Proposals count only once approved ──
    as(ed); r = await j('POST', `${base}/pages`, { content: { title: 'Pending Merit', type: 'merit', stats: [['Cost', '1']] } });
    ok(r.s === 200 && !r.b.applied, 'an editor proposes a merit');
    r = await j('GET', `${base}/rules`);
    ok(!r.b.merit.added.some(m => m.name === 'Pending Merit'), 'a proposal does not reach the rules');

    // ── Characters carry the rules ──
    as(pl); r = await j('GET', `/api/characters/${CHAR}`);
    ok(r.b._worldRules && r.b._worldRules.world.name === 'Windy City' && r.b._worldRules.merit.changed.lucky.cost === '5', 'a character in the chronicle loads with its world’s rules');
    ok(r.b.merits.cm_ironwill === 3, 'and keeps what it paid');
    r = await j('PUT', `/api/characters/${CHAR}`, { ...r.b, name: 'Pat B' });
    const saved = db.prepare('SELECT * FROM characters WHERE id = ?').get(CHAR);
    ok(r.s === 200 && saved && !Object.keys(saved).some(k => k.startsWith('_')), 'saving with the rules attached works and stores nothing extra');

    // ── Members' custom content and the join-code lookup ──
    r = await j('GET', '/api/chronicles/custom/member-content');
    const wc = r.b.chronicles.find(c => c.world_id === W);
    ok(wc && wc.name === 'Windy City' && wc.rotes.some(x => x.name === 'Kitchen Fire') && wc.wonders.some(x => x.name === 'Grandma’s Locket')
      && !r.b.chronicles.some(c => c.id === CH), 'members’ custom content comes from the world, not the chronicle');
    r = await j('GET', '/api/chronicles/join/JOINME');
    ok(r.b.world_rules && r.b.world_rules.flaw.added.some(f => f.name === 'Cold Blood'), 'the join-code lookup carries the world’s rules for the creator');

    // ── New content in a chronicle in a world is copied in ──
    as(st); r = await j('POST', `/api/chronicles/${CH}/custom/wonders`, { name: 'Brass Thimble', description: 'Heads.', level: 1 });
    await new Promise(res => setTimeout(res, 50));
    r = await j('GET', `${base}/rules`);
    ok(r.b.wonder.added.some(w => w.name === 'Brass Thimble'), 'a wonder added to the chronicle afterwards is copied in too');

    // ── Leaving: the chronicle's own content comes back ──
    r = await j('PUT', `/api/worlds/chronicle/${CH}`, { world_id: null });
    ok(r.s === 200, 'the chronicle leaves the world');
    as(pl); r = await j('GET', `/api/characters/${CHAR}`);
    ok(!r.b._worldRules, 'its characters no longer get the world’s rules');
    r = await j('GET', '/api/chronicles/custom/member-content');
    ok(r.b.chronicles.some(c => c.id === CH && c.rotes.some(x => x.name === 'Kitchen Fire')), 'its own content is back');

    // ── Backfill: chronicles that joined before this existed ──
    const CH3 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, rules, is_active, world_id) VALUES (?, 'Old Hands', ?, 1, ?)`.replace('is_active, world_id)', "is_active, world_id, join_code)").replace('1, ?)', "1, ?, 'OLDHND')")).run(st, JSON.stringify({ customMerits: [{ id: 'cm_old', name: 'Old Friend', cost: 1, category: 'Social' }] }), W).lastInsertRowid);
    ok(WR.backfill() === 1 && WR.forWorld(W).merit.added.some(m => m.id === 'cm_old'), 'chronicles already in a world are copied in once at startup');
    ok(WR.backfill() === 0, 'and not again');
    ok(CH3 > 0, 'ok');

    // ── Spheres parsing ──
    const sp = WR.spheresOf('Forces ••, Prime 1 and Life 3; Nonsense 4');
    ok(sp.forces === 2 && sp.prime === 1 && sp.life === 3 && !sp.nonsense, 'Spheres read from numbers or dots');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
