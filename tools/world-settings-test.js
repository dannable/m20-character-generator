// Test for settings under world roles (WORLDS-PLAN-2026-12-07, phase 6):
// approvers and owners open and change every setting and NPC sheet in their
// world, editors and participants do not; editors see a setting's public
// face (only what some player has been told) and propose changes and new
// entries, which wait for an approver; approving changes the setting;
// participants see none of it; setting work goes in the change log, grouped,
// and only approvers and up see those lines.
// Usage: node tools/world-settings-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'world-settings-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('apr','a@x.co','x','user'),('edi','e@x.co','x','user'),('par','p@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), apr = uid('apr'), edi = uid('edi'), par = uid('par');
const W = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
for (const [u, r] of [[st, 'owner'], [apr, 'approver'], [edi, 'editor'], [par, 'participant']]) db.prepare('INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, ?, ?)').run(W, u, r, 'test');
const S = Number(db.prepare(`INSERT INTO settings (user_id, name, year, world_id) VALUES (?, 'Chicago', '1999', ?)`).run(st, W).lastInsertRowid);
const CH = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?, ?)`).run(st, S, W).lastInsertRowid);
const fac = Number(db.prepare(`INSERT INTO setting_factions (setting_id, name, public_text, notes) VALUES (?, 'Camarilla', 'The Prince’s court.', 'Lodin is losing his grip.')`).run(S).lastInsertRowid);
const secretFac = Number(db.prepare(`INSERT INTO setting_factions (setting_id, name, public_text) VALUES (?, 'The Hidden Hand', 'Nobody knows.')`).run(S).lastInsertRowid);
const npc = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name, role, faction_id, public_text, notes) VALUES (?, 'Lodin', 'Prince', ?, 'Old money.', 'Secretly broke.')`).run(S, fac).lastInsertRowid);
const PC = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id) VALUES (?, 'Pat', ?)`).run(par, CH).lastInsertRowid);
db.prepare(`INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id) VALUES (?, 'faction', ?, ?), (?, 'cast', ?, ?)`).run(S, fac, PC, S, npc, PC);
const NPCS = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, is_npc) VALUES (?, 'Lodin (sheet)', ?, 1)`).run(st, CH).lastInsertRowid);

const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
const LS = require(path.join(root, 'server/routes/living-settings.js'));
app.use('/api/living-settings', LS.settingsRouter);
app.use('/api/wiki', require(path.join(root, 'server/routes/wiki.js')));
app.use('/api/worlds', require(path.join(root, 'server/routes/worlds.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const SB = `/api/living-settings/${S}`;

    // ── Who may open the setting ──
    as(apr); let r = await j('GET', SB);
    ok(r.s === 200, 'an approver opens a setting in the world they do not run');
    r = await j('PUT', `${SB}/setting/factions/${fac}`, { name: 'Camarilla', notes: 'Approver note.' });
    ok(r.s === 200, 'and changes it, notes included');
    as(edi); r = await j('GET', SB);
    ok(r.s === 403, 'an editor cannot open the whole setting');
    as(par); r = await j('GET', SB);
    ok(r.s === 403, 'nor can a participant');

    // ── NPC sheets ──
    as(apr); r = await j('GET', `/api/characters/${NPCS}`);
    ok(r.s === 200 && r.b.name === 'Lodin (sheet)', 'an approver opens an NPC sheet in the world');
    r = await j('PUT', `/api/characters/${NPCS}`, { ...r.b, concept: 'Prince of Chicago' });
    ok(r.s === 200 && db.prepare('SELECT concept FROM characters WHERE id = ?').get(NPCS).concept === 'Prince of Chicago', 'and changes it');
    as(edi); r = await j('GET', `/api/characters/${NPCS}`);
    ok(r.s === 403, 'an editor cannot');
    as(apr); r = await j('GET', `/api/characters/${PC}`);
    ok(r.s === 403, 'player characters stay with their players');
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.b.npcs.some(n => n.id === NPCS) && r.b.can_open_settings && r.b.settings.find(s => s.id === S).i_may, 'the world page lists NPC sheets and opens settings for approvers');
    as(edi); r = await j('GET', `/api/worlds/${W}`);
    ok(!r.b.npcs.length && !r.b.can_open_settings && r.b.can_propose_settings && !r.b.settings.find(s => s.id === S).i_may, 'editors get neither, but may propose');

    // ── The public face ──
    r = await j('GET', `/api/wiki/${W}/settings/${S}/public`);
    ok(r.s === 200 && r.b.factions.map(f => f.name).join() === 'Camarilla' && r.b.cast[0].name === 'Lodin' && r.b.cast[0].faction === 'Camarilla', 'an editor sees what players have been told');
    ok(!JSON.stringify(r.b).includes('Hidden Hand') && !JSON.stringify(r.b).includes('losing his grip') && !JSON.stringify(r.b).includes('Secretly broke'), 'but not unrevealed entries or Storyteller notes');
    as(par); r = await j('GET', `/api/wiki/${W}/settings/${S}/public`);
    ok(r.s === 403, 'participants use their own character’s view instead');
    as(apr); r = await j('GET', `/api/wiki/${W}/settings/${S}/public`);
    ok(r.b.factions.length === 2, 'approvers see every entry there');

    // ── Proposals ──
    as(edi); r = await j('POST', `/api/wiki/${W}/settings/${S}/proposals`, { kind: 'cast', id: npc, name: 'Prince Lodin', public_text: 'Old money, older grudges.', message: 'Session 3' });
    ok(r.s === 201, 'an editor proposes a change to an NPC');
    const p1 = r.b.proposal;
    r = await j('POST', `/api/wiki/${W}/settings/${S}/proposals`, { kind: 'faction', id: secretFac, name: 'Exposed', public_text: 'x' });
    ok(r.s === 404, 'but not to an entry nobody has been told about');
    r = await j('POST', `/api/wiki/${W}/settings/${S}/proposals`, { kind: 'place', name: 'The Blue Note', public_text: 'A jazz bar.' });
    ok(r.s === 201, 'and proposes a new place');
    const p2 = r.b.proposal;
    ok(db.prepare('SELECT name FROM setting_cast WHERE id = ?').get(npc).name === 'Lodin', 'nothing changes until approved');
    r = await j('GET', `/api/wiki/${W}/proposals/${p1}`);
    ok(r.b.was.title === 'Lodin' && r.b.content.title === 'Prince Lodin' && r.b.content.summary === 'Old money, older grudges.', 'the proposal shows before and after');
    r = await j('POST', `/api/wiki/${W}/proposals/${p1}/approve`, {});
    ok(r.s === 403, 'editors cannot approve');
    as(par); r = await j('GET', `/api/wiki/${W}/proposals`);
    ok(!r.b.proposals.some(x => x.id === p1), 'participants do not see setting proposals');
    r = await j('GET', `/api/wiki/${W}/meta`);
    ok(r.b.open_proposals === 0, 'nor count them');
    r = await j('GET', `/api/wiki/${W}/proposals/${p1}`);
    ok(r.s === 404, 'nor open them');

    as(apr); r = await j('GET', `/api/wiki/${W}/meta`);
    ok(r.b.open_proposals === 2, 'approvers count both');
    r = await j('POST', `/api/wiki/${W}/proposals/${p1}/approve`, { note: 'Nice' });
    ok(r.s === 200 && r.b.setting_id === S, 'an approver approves the change');
    const row = db.prepare('SELECT name, public_text, notes FROM setting_cast WHERE id = ?').get(npc);
    ok(row.name === 'Prince Lodin' && row.public_text === 'Old money, older grudges.' && row.notes === 'Secretly broke.', 'the setting has it, Storyteller notes untouched');
    r = await j('POST', `/api/wiki/${W}/proposals/${p2}/approve`, { content: { title: 'The Blue Note Club', summary: 'A jazz bar on the South Side.' } });
    ok(r.s === 200 && db.prepare('SELECT public_text FROM setting_places WHERE id = ?').get(r.b.id)?.public_text === 'A jazz bar on the South Side.', 'approving with changes adds the place as amended');

    // ── The change log ──
    r = await j('GET', `/api/worlds/${W}`);
    const edits = r.b.log.filter(l => l.action === 'setting-edit');
    ok(edits.length === 1 && edits[0].detail.areas.includes('factions') && edits[0].detail.setting === 'Chicago', 'setting work is logged once per sitting, with what was worked on');
    ok(r.b.log.some(l => l.action === 'setting-approved' && l.detail.title === 'Prince Lodin') && r.b.log.some(l => l.action === 'setting-proposed'), 'proposals and approvals are logged');
    as(apr); await j('PUT', `${SB}/setting/factions/${fac}`, { name: 'Camarilla', notes: 'Again.' });
    await new Promise(res => setTimeout(res, 30));
    r = await j('GET', `/api/worlds/${W}`);
    ok(r.b.log.filter(l => l.action === 'setting-edit').length === 1 && r.b.log.find(l => l.action === 'setting-edit').detail.count >= 2, 'more work in the same sitting joins the same line');
    as(edi); r = await j('GET', `/api/worlds/${W}`);
    ok(!r.b.log.some(l => l.action === 'setting-edit') && r.b.log.some(l => l.action === 'setting-approved'), 'editors see proposals and approvals, not the Storytellers’ work');
    as(par); r = await j('GET', `/api/worlds/${W}`);
    ok(!r.b.log.some(l => /^setting-/.test(l.action)), 'participants see none of it');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
