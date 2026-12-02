// Test for standalone settings and the city wizard's build
// (SETTING-WIZARD-PLAN-2026-12-02.md): the one-time migration from a phase 6
// database (fixtures/setting-phase6-schema.sql, dumped from main's db.js), the
// settings routes, attaching and detaching, the chronicle compatibility routes,
// one setting shared by two chronicles, permissions, and POST .../wizard/build.
// Usage: node tools/setting-standalone-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// ── A phase 6 database with a living setting in it ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-standalone-'));
{
  const old = new DatabaseSync(path.join(tmp, 'characters.db'));
  old.exec(fs.readFileSync(path.join(__dirname, 'fixtures/setting-phase6-schema.sql'), 'utf8'));
  old.exec(`
    INSERT INTO users (id, username, email, password_hash, role) VALUES (2, 'st', 'st@x.test', 'x', 'awakened'), (3, 'pl', 'pl@x.test', 'x', 'awakened'), (4, 'other', 'o@x.test', 'x', 'awakened');
    INSERT INTO chronicles (id, user_id, name, setting, year, join_code, calendar_now, calendar_start, setting_options)
      VALUES (1, 2, 'By Night', 'Chicago', '1999', 'AAAAA', '1999-10-12', '1999-10-01', '{"actions_per_turn":3}'),
             (2, 2, 'Empty', '', '', 'BBBBB', '', '', '{}');
    INSERT INTO characters (id, user_id, name, chronicle_id, is_npc) VALUES (10, 3, 'Mira', 1, 0);
    INSERT INTO setting_factions (id, chronicle_id, name, line, tier) VALUES (100, 1, 'Camarilla', 'vampire', 3), (101, 1, 'Anarchs', 'vampire', 2);
    INSERT INTO setting_cast (id, chronicle_id, faction_id, name) VALUES (200, 1, 100, 'Prince Vale');
    INSERT INTO setting_relations (chronicle_id, faction_a, faction_b, value) VALUES (1, 100, 101, -2);
    INSERT INTO setting_goals (id, chronicle_id, faction_id, title) VALUES (300, 1, 100, 'Hold Elysium');
    INSERT INTO setting_places (id, chronicle_id, name, controller_id) VALUES (400, 1, 'Elysium', 100);
    INSERT INTO setting_reveals (chronicle_id, entity_kind, entity_id, character_id, stage) VALUES (1, 'faction', 100, NULL, 1);
    INSERT INTO character_ties (chronicle_id, character_id, background, dots, faction_id) VALUES (1, 10, 'contacts', 2, 100);
    INSERT INTO setting_turns (id, chronicle_id, from_date, to_date, status) VALUES (500, 1, '1999-10-01', '1999-10-12', 'committed');
  `);
  old.close();
}
process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

{
  const tables = ['setting_factions', 'setting_cast', 'setting_relations', 'setting_events', 'setting_goals', 'setting_turns', 'setting_rolls',
    'setting_table_entries', 'setting_reveals', 'character_ties', 'pc_projects', 'downtime_actions', 'setting_places'];
  const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  ok(tables.every(t => cols(t).includes('setting_id') && !cols(t).includes('chronicle_id')), 'migration: every setting table is keyed by setting_id');
  const c1 = db.prepare('SELECT * FROM chronicles WHERE id = 1').get();
  const s = db.prepare('SELECT * FROM settings WHERE id = ?').get(c1.setting_id);
  ok(s && s.name === 'Chicago' && s.year === '1999' && s.user_id === 2, 'migration: the chronicle got a setting named after its Setting text');
  ok(s.calendar_now === '1999-10-12' && s.calendar_start === '1999-10-01' && JSON.parse(s.setting_options).actions_per_turn === 3, 'migration: calendar and table options move across');
  const n = t => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE setting_id = ?`).get(s.id).n;
  ok(n('setting_factions') === 2 && n('setting_cast') === 1 && n('setting_relations') === 1 && n('setting_goals') === 1 && n('setting_places') === 1
    && n('setting_reveals') === 1 && n('character_ties') === 1 && n('setting_turns') === 1, 'migration: every row moves to the new setting');
  ok(db.prepare('SELECT controller_id FROM setting_places WHERE id = 400').get().controller_id === 100
    && db.prepare('SELECT faction_id FROM setting_cast WHERE id = 200').get().faction_id === 100, 'migration: ids and references are kept');
  ok(db.prepare('SELECT setting_id FROM chronicles WHERE id = 2').get().setting_id === null, 'migration: a chronicle with no setting data gets no setting');
  const fk = db.prepare('PRAGMA foreign_key_check').all();
  ok(fk.length === 0, 'migration: no broken foreign keys');
  // Unique indexes are back
  db.prepare("INSERT INTO setting_turns (setting_id, from_date, to_date, status) VALUES (?, '1999-10-12', '1999-10-19', 'draft')").run(s.id);
  let threw = false; try { db.prepare("INSERT INTO setting_turns (setting_id, from_date, to_date, status) VALUES (?, '1999-10-12', '1999-10-19', 'draft')").run(s.id); } catch { threw = true; }
  ok(threw, 'migration: still one draft turn per setting');
  db.prepare("DELETE FROM setting_turns WHERE status = 'draft'").run();
}

const app = express(); app.use(express.json());
let sess = { userId: 2, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const ST = { userId: 2, role: 'awakened' }, PL = { userId: 3, role: 'awakened' }, OTHER = { userId: 4, role: 'awakened' }, GUEST = { userId: 4, role: 'guest' };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const chicago = db.prepare('SELECT setting_id FROM chronicles WHERE id = 1').get().setting_id;

    // ── Settings CRUD ──
    let r = await j('GET', '/api/living-settings');
    ok(r.s === 200 && r.b.length === 1 && r.b[0].counts.factions === 2 && r.b[0].chronicles[0].name === 'By Night', 'list my settings, with counts and chronicles');
    ok((await j('POST', '/api/living-settings', { name: '  ' })).s === 400, 'a setting needs a name');
    r = await j('POST', '/api/living-settings', { name: 'Gary', year: '2005' });
    ok(r.s === 201 && r.b.name === 'Gary' && r.b.year === '2005' && r.b.chronicles.length === 0, 'create a setting with no chronicle');
    const gary = r.b.id;
    r = await j('PUT', `/api/living-settings/${chicago}`, { name: 'Chicago by Night', year: '2000', description: 'Wind and blood.' });
    ok(r.b.name === 'Chicago by Night' && r.b.year === '2000', 'rename and re-date a setting');
    const c1 = db.prepare('SELECT setting, year FROM chronicles WHERE id = 1').get();
    ok(c1.setting === 'Chicago by Night' && c1.year === '2000', 'the chronicle’s Setting and Year follow the setting');
    ok((await j('PUT', `/api/living-settings/${chicago}`, { name: '' })).s === 400, 'cannot blank the name');

    // ── Permissions ──
    sess = OTHER;
    ok((await j('GET', `/api/living-settings/${chicago}`)).s === 403, 'another Storyteller cannot open it');
    ok((await j('GET', `/api/living-settings/${chicago}/setting`)).s === 403, 'nor its workspace');
    ok((await j('GET', '/api/living-settings')).b.length === 0, 'and does not see it listed');
    sess = PL;
    ok((await j('GET', `/api/living-settings/${chicago}/setting`)).s === 403, 'a player cannot open the Storyteller’s workspace');
    sess = GUEST;
    ok((await j('GET', '/api/living-settings')).s === 403, 'guests cannot use settings');
    sess = { userId: 4, role: 'admin' };
    ok((await j('GET', `/api/living-settings/${chicago}/setting`)).s === 200, 'an admin can');
    sess = ST;

    // ── The workspace through the setting ──
    const W = `/api/living-settings/${chicago}/setting`;
    r = await j('GET', W);
    ok(r.s === 200 && r.b.setting.name === 'Chicago by Night' && r.b.factions.length === 2 && r.b.chronicles.length === 1 && r.b.calendar.now === '1999-10-12', 'the workspace payload names the setting and its chronicles');
    ok(r.b.players.pcs.length === 1 && r.b.players.pcs[0].chronicle_id === 1, 'its player characters carry their chronicle');
    const f = (await j('POST', `${W}/factions`, { name: 'Sabbat', line: 'vampire', tier: 3 })).b;
    ok(f.id && db.prepare('SELECT setting_id FROM setting_factions WHERE id = ?').get(f.id).setting_id === chicago, 'factions are created in the setting');

    // ── Attach and detach ──
    ok((await j('DELETE', `/api/living-settings/${chicago}`)).s === 409, 'a setting in use cannot be deleted');
    r = await j('PUT', '/api/chronicles/2/setting-link', { setting_id: chicago });
    ok(r.s === 200 && db.prepare('SELECT setting_id, setting FROM chronicles WHERE id = 2').get().setting === 'Chicago by Night', 'attach a second chronicle to the same setting');
    db.prepare("INSERT INTO characters (id, user_id, name, chronicle_id, is_npc) VALUES (11, 3, 'Bert', 2, 0), (12, 2, 'Sheriff sheet', 2, 1)").run();
    r = await j('GET', W);
    ok(r.b.chronicles.length === 2 && r.b.players.pcs.map(p => p.name).sort().join() === 'Bert,Mira', 'players come from both chronicles');
    ok(r.b.npc_sheets.some(n => n.id === 12 && n.chronicle_id === 2), 'and NPC sheets too');
    r = await j('GET', '/api/chronicles/2');
    ok(r.b.setting_info?.id === chicago && r.b.setting_info.shared_with.map(c => c.name).join() === 'By Night', 'the chronicle page knows its setting and who shares it');
    // Reveal to a character in the other chronicle
    ok((await j('PUT', `${W}/reveals`, { kind: 'faction', id: f.id, characters: { 11: 1 } })).s === 200, 'reveal to a player character from the second chronicle');
    sess = PL;
    r = await j('GET', '/api/chronicles/2/setting/player?character_id=11');
    ok(r.s === 200 && r.b.factions.some(x => x.id === f.id) && r.b.setting.name === 'Chicago by Night', 'that player sees it through their own chronicle');
    r = await j('GET', '/api/chronicles/1/setting/player?character_id=10');
    ok(r.s === 200 && !r.b.factions.some(x => x.id === f.id) && r.b.factions.some(x => x.id === 100), 'a player in the first chronicle sees only their own reveals');
    ok((await j('GET', '/api/chronicles/1/setting/player?character_id=11')).s === 404, 'a character is only reachable through its own chronicle');
    sess = OTHER;
    ok((await j('PUT', '/api/chronicles/2/setting-link', { setting_id: gary })).s === 403, 'only the chronicle’s Storyteller can change its setting');
    sess = ST;
    const mine = (await j('POST', '/api/living-settings', { name: 'Theirs' })).b.id;
    db.prepare('UPDATE settings SET user_id = 4 WHERE id = ?').run(mine);
    ok((await j('PUT', '/api/chronicles/2/setting-link', { setting_id: mine })).s === 403, 'cannot attach someone else’s setting');
    r = await j('PUT', '/api/chronicles/2/setting-link', { setting_id: null });
    ok(r.s === 200 && db.prepare('SELECT setting_id FROM chronicles WHERE id = 2').get().setting_id === null, 'detach');
    sess = PL;
    ok((await j('GET', '/api/chronicles/2/setting/player?character_id=11')).s === 404, 'a chronicle with no setting has no player view');
    sess = ST;
    r = await j('PUT', '/api/chronicles/2/setting-link', { new_setting: { name: 'Gary Nights', year: '2006' } });
    ok(r.s === 200 && r.b.setting.name === 'Gary Nights' && db.prepare('SELECT year FROM chronicles WHERE id = 2').get().year === '2006', 'create and attach a new setting in one go');

    // ── Create a chronicle with a setting ──
    r = await j('POST', '/api/chronicles', { name: 'Sequel', setting_id: chicago });
    ok(r.s === 201 && r.b.setting_id === chicago && r.b.setting === 'Chicago by Night', 'create a chronicle in an existing setting');
    r = await j('POST', '/api/chronicles', { name: 'Fresh', new_setting: { name: 'Detroit', year: '1998' } });
    const det = r.b.setting_id;
    ok(r.s === 201 && det && db.prepare('SELECT name FROM settings WHERE id = ?').get(det).name === 'Detroit' && r.b.year === '1998', 'create a chronicle with a new setting');
    ok((await j('POST', '/api/chronicles', { name: 'Steal', setting_id: mine })).s === 400, 'cannot create a chronicle in someone else’s setting');
    r = await j('POST', '/api/chronicles', { name: 'Plain', setting: 'Somewhere' });
    ok(r.s === 201 && r.b.setting_id === null, 'a chronicle can still start with no setting');
    // Editing Setting/Year on a chronicle with a setting edits the setting
    await j('PUT', `/api/chronicles/${r.b.id - 1}`, { setting: 'Motor City', year: '1999' });
    ok(db.prepare('SELECT name, year FROM settings WHERE id = ?').get(det).name === 'Motor City', 'the chronicle form’s Setting field renames the attached setting');

    // ── Compatibility: a chronicle with no setting gets one on first use ──
    const plain = r.b.id;
    r = await j('GET', `/api/chronicles/${plain}/setting`);
    const auto = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(plain).setting_id;
    ok(r.s === 200 && auto && r.b.setting.name === 'Somewhere', 'the old chronicle route creates the setting from the chronicle’s Setting text');

    // ── The wizard ──
    const WZ = `/api/living-settings/${gary}/wizard`;
    r = await j('GET', WZ);
    ok(r.s === 200 && r.b.draft === null && r.b.empty === true, 'an empty setting has no draft');
    ok((await j('PUT', WZ, { draft: { step: 2, city: { name: 'Gary' } } })).s === 200 && (await j('GET', WZ)).b.draft.step === 2, 'save and load a draft');
    ok((await j('PUT', WZ, { draft: { blob: 'x'.repeat(500000) } })).s === 413, 'an oversized draft is refused');
    const city = {
      city: { name: 'Gary', year: '2005', description: 'Steel and smoke.', start_date: '2005-03-01' },
      factions: [
        { key: 'a', name: 'Camarilla', line: 'vampire', tier: 3, assets: { influence: 4 }, methods: { politics: 4 } },
        { key: 'b', name: 'Tremere', line: 'vampire', tier: 2, parent_key: 'a' },
        { key: 'c', name: 'Anarchs', line: 'vampire', tier: 2, stability: 3, notes: 'Losing its grip.' },
      ],
      relations: [{ a: 'a', b: 'c', value: -3, note: 'The central conflict.' }, { a: 'a', b: 'b', value: 2 }, { a: 'b', b: 'c', value: 0, note: '' }],
      places: [{ key: 'p', name: 'The Mill', kind: 'Elysium', rating: 4, asset: 'influence', holder: 'a', contested: ['c'] }],
      cast: [{ name: 'Prince Laszlo', faction: 'a', role: 'Prince', leader: true, wants: 'order', fears: 'fire', secret: 'is not the Prince' },
             { name: 'Rook', faction: 'c', role: 'Baron', leader: true }],
      goals: [{ faction: 'a', title: 'Break the Anarchs', scope: 'significant', asset: 'might', method: 'force', target_faction: 'c' },
              { faction: 'c', title: 'Take the Mill', kind: 'seize', scope: 'minor', asset: 'might', method: 'force', target_place: 'p' }],
    };
    // Failure writes nothing
    const bad = JSON.parse(JSON.stringify(city)); bad.goals.push({ faction: 'b', title: 'Rule the world', scope: 'epochal', asset: 'influence', method: 'politics' });
    r = await j('POST', `${WZ}/build`, bad);
    ok(r.s === 400 && /Goal 3 \(Rule the world\)/.test(r.b.error), 'an impossible goal is refused, saying which one');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(gary).n === 0 && db.prepare('SELECT calendar_now FROM settings WHERE id = ?').get(gary).calendar_now === '', 'and nothing at all is written');
    for (const [mut, re, msg] of [
      [c => { c.factions[1].parent_key = 'zz'; }, /parent/, 'an unknown parent'],
      [c => { c.relations.push({ a: 'a', b: 'a', value: 1 }); }, /two different/, 'a faction related to itself'],
      [c => { c.places[0].holder = 'zz'; }, /not one of the new factions/, 'a place held by an unknown faction'],
      [c => { c.goals[0].target_faction = 'a'; }, /cannot target itself/, 'a goal against itself'],
      [c => { c.goals[1].target_place = 'zz'; }, /not one of the new places/, 'a goal on an unknown place'],
      [c => { c.factions.push({ key: 'a', name: 'Dup' }); }, /unique key/, 'duplicate faction keys'],
      [c => { c.city.start_date = '2005-02-30'; }, /real date/, 'a start date that is not a date'],
    ]) {
      const b = JSON.parse(JSON.stringify(city)); mut(b);
      r = await j('POST', `${WZ}/build`, b);
      ok(r.s === 400 && re.test(r.b.error), `refused: ${msg}`);
    }
    r = await j('POST', `${WZ}/build`, city);
    ok(r.s === 200 && r.b.factions === 3 && r.b.relations === 2 && r.b.places === 1 && r.b.cast === 2 && r.b.goals === 2, 'build the city');
    const d = (await j('GET', `/api/living-settings/${gary}/setting`)).b;
    const by = n => d.factions.find(x => x.name === n);
    ok(by('Tremere').parent_id === by('Camarilla').id, 'parents are linked');
    ok(by('Camarilla').leader_cast_id === d.cast.find(k => k.name === 'Prince Laszlo').id, 'leaders are linked');
    ok(/Wants: order\nFears: fire\nSecret: is not the Prince/.test(d.cast.find(k => k.name === 'Prince Laszlo').notes), 'the sketch lands in the cast member’s notes');
    ok(by('Anarchs').stability === 3 && by('Camarilla').stability === 7, 'a faction losing its grip starts low; the rest start whole');
    ok(d.relations.find(x => x.value === -3)?.note === 'The central conflict.', 'relations saved (a neutral pair with no note is skipped)');
    const mill = d.places[0];
    ok(mill.controller_id === by('Camarilla').id && mill.contested.join() === String(by('Anarchs').id), 'the place’s holder and challenger');
    const seize = d.goals.find(g => g.kind === 'seize');
    ok(seize.target_place_id === mill.id && d.goals.find(g => g.title === 'Break the Anarchs').target_faction_id === by('Anarchs').id, 'goals keep their targets');
    ok(d.calendar.now === '2005-03-01' && d.calendar.start === '2005-03-01' && seize.next_roll === '2005-03-08', 'the start date sets the calendar, and goals roll a week later');
    ok(d.setting.description === 'Steel and smoke.' && (await j('GET', WZ)).b.draft === null, 'the description is saved and the draft cleared');
    ok((await j('GET', WZ)).b.empty === false, 'the setting is no longer empty');
    // Running again only adds, and never moves an existing date
    r = await j('POST', `${WZ}/build`, { city: { name: 'Gary', start_date: '2010-01-01' }, factions: [{ key: 'x', name: 'Hunters', line: 'hunter' }] });
    ok(r.s === 200 && (await j('GET', `/api/living-settings/${gary}/setting`)).b.factions.length === 4
      && db.prepare('SELECT calendar_now FROM settings WHERE id = ?').get(gary).calendar_now === '2005-03-01', 'a second build adds and keeps the date');

    // ── Delete ──
    db.prepare('UPDATE chronicles SET setting_id = NULL WHERE setting_id = ?').run(gary);
    ok((await j('DELETE', `/api/living-settings/${gary}`)).s === 200 && db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(gary).n === 0, 'delete an unused setting and everything in it');
    // Deleting a chronicle keeps its setting
    db.prepare('DELETE FROM chronicles WHERE id = 1').run();
    ok(db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(chicago).n === 3, 'a setting outlives its chronicle');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
