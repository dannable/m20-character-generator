// Test for personal Webs (BACKGROUNDS-WEB-PLAN phase 3): a player makes a Web
// of their own for a character with no chronicle, adds to it at once (they are
// its Storyteller), and on joining a chronicle sends what's on it to the
// chronicle's setting as requests: named group members come along, a Library
// at a place does not, nothing goes twice, and the personal Web stays.
// Phase 4: the player builds full NPC sheets for the people they brought in,
// on the personal Web and in the chronicle; a sheet travels with its person.
// Usage: node tools/personal-web-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-web-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('pl2','q@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), pl2 = uid('pl2');
const S2 = Number(db.prepare(`INSERT INTO settings (user_id, name) VALUES (?, 'Chicago')`).run(st).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?)`).run(st, S2).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id, name, character_type, backgrounds) VALUES (?, 'Mira', 'mage', ?)`)
  .run(pl, JSON.stringify({ allies: 2, retainers: 2, sanctum: 1, library: 1, resources: 2 })).lastInsertRowid);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: pl, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/characters', require(path.join(root, 'server/routes/personal-web.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const PW = `/api/characters/${mira}`, PP = `${PW}/setting/player`;

    // ── Making one ──
    let r = await j('GET', `${PW}/personal-web`);
    ok(r.s === 200 && r.b.setting === null, 'Mira has no Web of her own yet');
    as(pl2);
    ok((await j('POST', `${PW}/personal-web`)).s === 403, 'another player can’t make one for her');
    as(pl);
    r = await j('POST', `${PW}/personal-web`);
    const PS = r.b.setting?.id;
    ok(r.s === 201 && PS && r.b.setting.name === 'Mira’s Web', 'her player makes “Mira’s Web”');
    ok((await j('POST', `${PW}/personal-web`)).b.setting.id === PS, 'only one per character');
    r = await j('GET', `/api/living-settings/${PS}/setting`);
    ok(r.s === 200 && r.b.setting.character_id === mira && r.b.players.pcs.some(p => p.id === mira), 'it opens in the full workspace, with Mira as its player character');

    // ── Adding to it: made at once ──
    r = await j('GET', PP);
    ok(r.s === 200 && r.b.personal && r.b.bg_web === 'auto' && r.b.role === 'st', 'her player is its Storyteller: additions apply at once');
    r = await j('POST', `${PP}/requests`, { character_id: mira, background: 'allies', dots: 2, name: 'Dana Ruiz', role: 'beat cop', public_text: 'Works the 12th.' });
    ok(r.s === 201 && r.b.status === 'approved', 'an ally is added at once');
    const danaPersonal = r.b.result.cast_id;
    // ── A full sheet for Dana (phase 4) ──
    const npc = (pc, cast, name = 'Dana Ruiz') => j('POST', '/api/characters', { name, character_type: 'mortal', build_mode: 'free', is_npc: 1, npc_for: { character_id: pc, cast_id: cast } });
    r = await npc(mira, danaPersonal);
    const danaSheet = r.b.id;
    ok(r.s === 201 && r.b.is_npc === 1 && !r.b.chronicle_id && r.b.user_id === pl, 'her player builds Dana a full sheet: an NPC of their own, in no chronicle');
    ok(db.prepare('SELECT character_id FROM setting_cast WHERE id = ?').get(danaPersonal).character_id === danaSheet, '…linked to Dana on the Web');
    ok((await npc(mira, danaPersonal)).s === 409, 'only one sheet per person');
    r = await j('GET', PP);
    ok(r.b.mine.find(m => m.id === danaPersonal)?.sheet_id === danaSheet, 'the Backgrounds page offers her sheet');
    ok(!r.b.cast.some(k => 'character_id' in k), 'the player view never carries sheet ids in the cast');
    ok((await j('PUT', `/api/characters/${danaSheet}`, { concept: 'Honest cop' })).s === 200, 'the player edits the sheet');
    r = await j('GET', `/api/living-settings/${PS}/setting`);
    ok(r.b.npc_sheets.some(x => x.id === danaSheet), 'the personal workspace lists it among its NPC sheets');
    ok((await j('PUT', `/api/living-settings/${PS}/setting/cast/${danaPersonal}`, { character_id: danaSheet, role: 'sergeant' })).s === 200, '…and keeps the link when Dana is edited there');
    as(pl2);
    const other = Number(db.prepare(`INSERT INTO characters (user_id, name, character_type) VALUES (?, 'Quinn', 'mage')`).run(pl2).lastInsertRowid);
    ok((await npc(mira, danaPersonal)).s === 403, 'another player can’t build sheets for Mira’s people');
    ok((await npc(other, danaPersonal)).s === 404, '…nor for their own character with no Web');
    as(pl);
    r = await j('POST', `${PP}/requests`, { background: 'retainers', dots: 2, name: 'The Household' });
    const hh = r.b.result;
    ok(r.b.status === 'approved' && hh.stub_ids.length === 2, 'a household of two retainers');
    r = await j('POST', `${PP}/requests`, { target: `cast:${hh.stub_ids[0]}`, name: 'Mrs. Holloway', role: 'housekeeper' });
    ok(r.b.status === 'approved' && db.prepare('SELECT name FROM setting_cast WHERE id = ?').get(hh.stub_ids[0]).name === 'Mrs. Holloway', 'and names one at once');
    r = await j('POST', `${PP}/requests`, { background: 'sanctum', dots: 1, name: 'The Loft' });
    const loft = r.b.result.place_id;
    r = await j('POST', `${PP}/ties`, { character_id: mira, background: 'library', dots: 1, place_id: loft, shown: true });
    ok(r.s === 201, 'her Library is kept at the Loft');
    r = await j('POST', `${PP}/requests`, { shape: 'place', link: 'home', name: 'Flat on Halsted' });
    ok(r.b.status === 'approved' && r.b.result.link_id, 'her home, as a link');
    // Something the player adds straight into the workspace is hers to link to
    r = await j('POST', `/api/living-settings/${PS}/setting/cast`, { name: 'Uncle Joe', line: 'mortal' });
    const joe = r.b.id;
    r = await j('GET', PP);
    ok(r.b.cast.some(k => k.name === 'Uncle Joe'), 'she sees everything on her own Web, revealed or not');
    r = await j('POST', `${PP}/links`, { character_id: mira, kind: 'family', cast_id: joe });
    ok(r.s === 201, 'and links Uncle Joe as family');
    r = await j('POST', `/api/living-settings/${PS}/setting/factions`, { name: 'First Bank', line: 'mortal' });
    r = await j('POST', `${PP}/ties`, { character_id: mira, background: 'resources', dots: 2, faction_id: r.b.id });
    ok(r.s === 201, 'Resources tied to the bank');
    r = await j('GET', PP);
    ok(r.b.web.players.pcs.some(p => p.id === mira) && r.b.web.players.ties.length === 5 && r.b.web.players.links.length === 2, 'her Web shows her ties and links');
    as(pl2);
    ok((await j('GET', PP)).s === 403, 'nobody else opens it');

    // ── Joining a chronicle ──
    as(pl);
    db.prepare('UPDATE characters SET chronicle_id = ? WHERE id = ?').run(C, mira);
    const CP = `/api/chronicles/${C}/setting/player`;
    r = await j('GET', `${CP}/personal?character_id=${mira}`);
    ok(r.s === 200 && r.b.setting?.id === PS && r.b.waiting === 7 && r.b.total === 7, 'the chronicle sees her personal Web: 7 things to bring in');
    r = await j('POST', `${CP}/personal/import`, { character_id: mira });
    ok(r.s === 200 && r.b.sent === 5 && r.b.added === 0, 'five go to the Storyteller as requests');
    ok(db.prepare("SELECT content FROM setting_requests WHERE setting_id = ? AND kind = 'person'").all(S2).some(x => JSON.parse(x.content).sheet_id === danaSheet), 'Dana’s request carries her sheet');
    ok(r.b.skipped.length === 2 && r.b.skipped.some(x => /kept at a place/.test(x.why)) && r.b.skipped.some(x => /Resources/.test(x.why)), '…the Library and the Resources are left with a reason');
    as(st);
    const reqs = (await j('GET', `/api/living-settings/${S2}/setting/requests`)).b.filter(x => x.status === 'open');
    ok(reqs.length === 5 && reqs.every(x => x.content.from?.startsWith(`${PS}:`)), 'the Storyteller sees five requests, each saying where it came from');
    const grp = reqs.find(x => x.kind === 'group');
    ok(grp.content.members.length === 1 && grp.content.members[0].name === 'Mrs. Holloway', 'the household brings its one named member');
    r = await j('POST', `/api/living-settings/${S2}/setting/requests/${grp.id}/approve`, {});
    const stubs = db.prepare('SELECT * FROM setting_cast WHERE faction_id = ? ORDER BY id').all(r.b.result.faction_id);
    ok(stubs.length === 2 && stubs[0].name === 'Mrs. Holloway' && stubs[0].role === 'housekeeper' && stubs[1].name === 'Retainer 2', 'approved: Mrs. Holloway is in, Retainer 2 still faceless');
    const danaReq = reqs.find(x => x.content.name === 'Dana Ruiz');
    r = await j('POST', `/api/living-settings/${S2}/setting/requests/${danaReq.id}/approve`, {});
    const danaHere = r.b.result.cast_id;
    ok(db.prepare('SELECT character_id FROM setting_cast WHERE id = ?').get(danaHere).character_id === danaSheet
      && db.prepare('SELECT chronicle_id FROM characters WHERE id = ?').get(danaSheet).chronicle_id === C, 'approved: Dana comes in with her sheet, which joins the chronicle');
    ok((await j('PUT', `/api/characters/${danaSheet}`, { concept: 'Honest cop, mostly' })).s === 200, 'the Storyteller can now edit her sheet');
    ok((await j('GET', `/api/living-settings/${S2}/setting`)).b.npc_sheets.some(x => x.id === danaSheet), '…and sees it among the chronicle’s NPC sheets');
    as(pl);
    ok((await j('PUT', `/api/characters/${danaSheet}`, { concept: 'Honest cop' })).s === 200, 'and so can her player');
    r = await j('GET', CP + `?character_id=${mira}`);
    ok(r.b.mine.filter(m => m.group_id).map(m => m.stub).join() === 'false,true', '…and only Retainer 2 waits to be named');
    // A sheet built in the chronicle: in the chronicle from the start
    const holloway = r.b.mine.find(m => m.name === 'Mrs. Holloway');
    r = await npc(mira, holloway.id, 'Mrs. Holloway');
    ok(r.s === 201 && r.b.chronicle_id === C && r.b.is_npc === 1, 'in the chronicle, her player builds Mrs. Holloway a sheet: an NPC of the chronicle');
    const hSheet = r.b.id;
    ok((await j('GET', CP + `?character_id=${mira}`)).b.mine.find(m => m.id === holloway.id).sheet_id === hSheet, '…shown on her Backgrounds page');
    const stranger = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name, line) VALUES (?, 'The Prince', 'vampire')`).run(S2).lastInsertRowid);
    ok((await npc(mira, stranger, 'The Prince')).s === 403, 'not for someone she didn’t bring in');
    as(st);
    ok((await j('PUT', `/api/characters/${hSheet}`, { concept: 'Housekeeper' })).s === 200, 'the Storyteller edits it too');
    as(pl);
    r = await j('GET', `${CP}/personal?character_id=${mira}`);
    ok(r.b.waiting === 2, 'what was sent is not offered again (the two left over are)');
    r = await j('POST', `${CP}/personal/import`, { character_id: mira });
    ok(r.b.sent === 0, 'importing again sends nothing new');
    ok(!!db.prepare('SELECT 1 FROM settings WHERE id = ? AND character_id = ?').get(PS, mira), 'her personal Web stays');
    r = await j('GET', PP);
    ok(r.s === 200 && r.b.cast.some(k => k.name === 'Dana Ruiz'), '…and still opens');
    db.prepare(`UPDATE chronicles SET rules = '{"bgWeb":"off"}' WHERE id = ?`).run(C);
    r = await j('POST', `${CP}/personal/import`, { character_id: mira });
    ok(r.s === 403, 'Off: the chronicle takes nothing in');
    const lee = Number(db.prepare(`SELECT json_extract(result, '$.cast_id') id FROM setting_requests WHERE setting_id = ? AND status = 'approved' AND kind = 'person'`).get(S2).id);
    db.prepare('UPDATE setting_cast SET character_id = NULL WHERE id = ?').run(lee);
    ok((await npc(mira, lee)).s === 403, '…and no new sheets either');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed'); process.exit(fails ? 1 : 0);
});
