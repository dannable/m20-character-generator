// Test for the living setting, phase 6: places and control. Rules with dice fed
// by hand (engine holdings, Seize goals, the place effect), then the API
// (CRUD, references, reveals, the player view, ties, commit and undo) and the
// setting_reveals migration from a phase 5 database.
// Usage: node tools/setting-places-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// ── Migration: a phase 5 database whose reveals table refuses 'place' ──
const tmp = path.join(os.tmpdir(), 'setting-places-' + Date.now());
fs.mkdirSync(tmp, { recursive: true });
const dbFile = path.join(tmp, 'characters.db');   // db.js opens DATA_DIR/characters.db
{
  const old = new DatabaseSync(dbFile);
  old.exec(`CREATE TABLE setting_reveals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, chronicle_id INTEGER NOT NULL, entity_kind TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event')),
    entity_id INTEGER NOT NULL, character_id INTEGER, stage INTEGER NOT NULL DEFAULT 1, revealed_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO setting_reveals (chronicle_id, entity_kind, entity_id, stage) VALUES (1, 'goal', 5, 2);`);
  old.close();
}
process.env.DB_PATH = dbFile; process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const S = require(path.join(root, 'server/setting.js'));
const E = require(path.join(root, 'public/js/setting-engine.js'));
const T = require(path.join(root, 'server/setting-turns.js'));
const Tables = require(path.join(root, 'public/js/setting-tables.js'));
{
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'setting_reveals'").get().sql;
  ok(sql.includes("'place'"), 'migration: the reveals table now accepts places');
  // (The fixture's row points at a chronicle that does not exist, so it cannot
  // survive the rebuild's foreign keys. Copying real rows was checked against
  // a database built by the phase 5 schema.)
  db.prepare('DELETE FROM setting_reveals').run();
}

// ── Sanitising ──
{
  let r = S.sanitizePlace({ name: ' ' });
  ok(!r.ok, 'a place needs a name');
  r = S.sanitizePlace({ name: 'Hidden Node', line: 'mage', kind: 'Node', rating: 9, asset: 'mystique', controller_id: 4, contested: [4, 5, 5, 'x'] });
  ok(r.ok && r.value.rating === 5 && r.value.asset === 'mystique' && r.value.contested === '[5]', 'rating clamps; the holder never contests its own place; ids dedupe');
  ok(S.sanitizePlace({ name: 'X', asset: 'bogus', line: 'demon' }).value.asset === '' || S.sanitizePlace({ name: 'X', asset: 'bogus' }).value.asset === '', 'unknown Asset: feeds nothing');
  ok(S.sanitizePlace({ name: 'X', line: 'changeling' }).value.line === 'changeling' && S.sanitizePlace({ name: 'X', line: 'wraith' }).value.line === 'wraith', 'Changeling and Wraith are game lines');
  ok(S.sanitizePlace({ name: 'X', line: 'demon' }).value.line === 'mortal', 'Demon is not');
  ok(!S.sanitizePlace({ name: 'X', contested: [1, 2, 3, 4, 5, 6, 7] }).ok, 'at most six contesting factions');
  r = S.sanitizePlace({ controller_id: 5 }, { name: 'Old', contested: '[5,6]', controller_id: 2 });
  ok(r.value.contested === '[6]' && !('name' in r.value), 'a new holder drops out of the contested list; partial update');
  ok(!S.sanitizeGoal({ title: 'Take it', faction_id: 1, kind: 'seize' }).ok, 'a Seize goal needs a target place');
  ok(S.sanitizeGoal({ title: 'Take it', faction_id: 1, kind: 'seize', target_place_id: 3 }).ok, 'a Seize goal with a place is fine');
  ok(!S.sanitizeGoal({ target_place_id: null }, { kind: 'seize', target_place_id: 3, scope: 'minor', target: 5 }).ok, 'clearing a Seize goal’s place is refused');
}

// ── Engine: contested and holdings ──
const fac = (id, o = {}) => ({ id, name: 'F' + id, tier: 2, stability: 6, exposure: 0, archived: 0, pc_standing: 0,
  assets: { might: 2, wealth: 2, influence: 4, intel: 2, mystique: 2 }, methods: { force: 2, intrigue: 2, politics: 4, commerce: 0, ritual: 3, stealth: 2 }, ...o });
const goal = (id, o = {}) => ({ id, faction_id: 1, title: 'G' + id, kind: 'standard', scope: 'minor', target: 5, progress: 0,
  asset: 'mystique', method: 'ritual', difficulty_mod: 0, cadence_days: 7, next_roll: '', deadline: '', status: 'active',
  all_or_nothing: false, target_faction_id: null, target_place_id: null, leverage: [], participants: [], completed_on: '', ...o });
const place = (id, o = {}) => ({ id, name: 'P' + id, line: 'mage', kind: 'Node', rating: 2, asset: 'mystique', controller_id: 1, contested: [], ...o });
{
  const pls = [place(1), place(2, { rating: 4 }), place(3, { asset: 'wealth' }), place(4, { controller_id: 2 }), place(5, { contested: [2] })];
  ok(E.contestedBy(pls[4]).join() === '2', 'the Storyteller’s contested list');
  ok(E.contestedBy(pls[0], [goal(9, { faction_id: 2, kind: 'seize', target_place_id: 1 })]).join() === '2', 'an active Seize goal contests its place');
  ok(!E.contestedBy(pls[0], [goal(9, { faction_id: 2, kind: 'seize', target_place_id: 1, status: 'paused' })]).length, 'a paused one does not');
  const h = E.holdings(1, pls);
  ok(h.map(x => x.id).join() === '1,2,3' && h.find(x => x.id === 2).dice === 2, 'holdings: held and uncontested; a rating 4+ place is worth two dice');
  let p = E.pool(fac(1), goal(1), { holdings: h });
  const part = p.parts.find(x => x.holdings);
  ok(part && part.n === 2 && part.label === 'Holds P1, P2' && p.dice === 2 + 3 + 2, 'Mystique goal: +2 dice from P1 and P2 (capped at +2)');
  p = E.pool(fac(1), goal(1, { asset: 'wealth', method: 'commerce' }), { holdings: h });
  ok(p.parts.find(x => x.holdings)?.n === 1, 'a Wealth goal gets only the place that feeds Wealth');
  ok(!E.pool(fac(1), goal(1, { asset: 'intel' }), { holdings: h }).parts.some(x => x.holdings), 'no place feeds Intel: no bonus');
}

// ── Turn simulation ──
const L = T.SEED_LEN;
const WIN = Array(L).fill(10), FAIL = Array(L).fill(2), BOTCH = [1, ...Array(L - 1).fill(2)];
const base = (goals, factions, places, extra = {}) => ({ factions: Object.fromEntries(factions.map(f => [f.id, f])), goals, cast: {}, relations: [],
  places: Object.fromEntries(places.map(p => [p.id, p])), ...extra });
const FROM = '1999-10-12', D = '1999-10-19';
{
  // Holdings change the pool, and a Seize goal elsewhere takes them away
  const pls = [place(1, { rating: 4 })];
  let s = T.simulate(base([goal(1, { next_roll: D })], [fac(1), fac(2)], pls), FROM, D, { entries: { [`1@${D}`]: { seeds: { 1: FAIL } } } });
  ok(s.entries[0].rolls[0].parts.some(x => x.holdings && x.n === 2), 'a roll counts the faction’s holdings');
  s = T.simulate(base([goal(1, { next_roll: D }), goal(2, { faction_id: 2, kind: 'seize', target_place_id: 1, next_roll: '1999-11-30' })], [fac(1), fac(2)], pls), FROM, D, { entries: { [`1@${D}`]: { seeds: { 1: FAIL } } } });
  ok(!s.entries[0].rolls[0].parts.some(x => x.holdings), 'while someone is seizing it, the holder gets nothing from it');

  // Seize: target is the holder; completion transfers, costs the holder, threatens ties
  const ties = { 30: { id: 30, character_id: 9, character_name: 'Mira', background: 'node', dots: 2, place_id: 1, threatened: 0 } };
  const g = goal(2, { faction_id: 2, kind: 'seize', target_place_id: 1, next_roll: D, asset: 'might', method: 'force', progress: 3 });
  const b = base([g], [fac(1, { tier: 4 }), fac(2)], [place(1, { contested: [2, 3] })], { ties });
  s = T.simulate(b, FROM, D, { entries: { [`2@${D}`]: { seeds: { 2: WIN } } } });
  const e = s.entries[0];
  ok(e.dparts.some(x => /bigger/.test(x.label) && x.n === 2), 'a Seize goal is aimed at the holder: their Tier counts');
  ok(s.state.places[1].controller_id === 2 && s.state.places[1].contested.join() === '3', 'complete: the place changes hands and the new holder stops contesting it');
  ok(s.state.factions[1].stability === 5 && s.state.rel['1:2'] === -1, 'the old holder loses 1 Stability and relations sour');
  ok(s.state.ties[30].threatened === 1, 'PC ties to the place are put in danger');
  const sum = T.summarise(b, s.state);
  ok(sum.places.length === 1 && sum.places[0].controller_from === 1 && sum.places[0].controller_id === 2, 'the summary lists the change of hands');
  // An unheld place is just taken
  s = T.simulate(base([g], [fac(1), fac(2)], [place(1, { controller_id: null })]), FROM, D, { entries: { [`2@${D}`]: { seeds: { 2: WIN } } } });
  ok(s.state.places[1].controller_id === 2 && !s.entries[0].dparts.some(x => /bigger/.test(x.label)), 'seizing an empty place: nobody to fight, nobody loses Stability');

  // The place effect
  const tbl = (table, eff) => [{ id: 'x', table, line: 'any', text: '{self} and {rival}', weight: 1, methods: [], level: 0, effects: [eff] }];
  const hostile = [{ faction_a: 1, faction_b: 2, value: -2 }];
  const run = (eff, places, table = 'botch', seed = BOTCH, gg = goal(1, { next_roll: D })) =>
    T.simulate(base([gg], [fac(1), fac(2)], places, { relations: hostile, tables: tbl(table, eff) }), FROM, D, { entries: { [`1@${D}`]: { seeds: { 1: seed }, draws: { [table]: { r: [0, 0, 0] } } } } });
  s = run({ type: 'place', who: 'self', action: 'lose' }, [place(1), place(2, { controller_id: 2 })]);
  ok(s.state.places[1].controller_id === 2 && /falls to F2/.test(s.entries[0].consequences[0].effects[0].changes[0].label), 'lose: a place falls to the rival');
  s = T.simulate(base([goal(1, { next_roll: D })], [fac(1)], [place(1)], { tables: tbl('botch', { type: 'place', who: 'self', action: 'lose' }) }), FROM, D, { entries: { [`1@${D}`]: { seeds: { 1: BOTCH } } } });
  ok(s.state.places[1].controller_id === null, 'lose with no rival: the place falls empty');
  s = run({ type: 'place', who: 'self', action: 'lose' }, [place(1, { controller_id: 2 })]);
  ok(s.entries[0].consequences[0].effects[0].skipped === 'F1 holds no places', 'lose with nothing held is skipped, with a reason');
  s = run({ type: 'place', who: 'self', action: 'gain' }, [place(1, { controller_id: 2 })], 'windfall', WIN);
  ok(s.state.places[1].controller_id === 1, 'gain: take one of the rival’s places');
  s = run({ type: 'place', who: 'self', action: 'gain' }, [place(1, { controller_id: 2 }), place(2, { controller_id: null })], 'windfall', WIN, goal(1, { next_roll: D, target_place_id: 2 }));
  ok(s.state.places[2].controller_id === 1 && s.state.places[1].controller_id === 2, 'gain prefers the goal’s own target place');
  s = run({ type: 'place', who: 'self', action: 'contest' }, [place(1)], 'complication', FAIL);
  ok(s.entries[0].consequences[0].none || s.state.places[1].contested.join() === '2', 'contest: the rival contests one of its places (or no complication came up)');
  const forced = T.simulate(base([goal(1, { next_roll: D })], [fac(1), fac(2)], [place(1)], { relations: hostile, tables: tbl('complication', { type: 'place', who: 'self', action: 'contest' }) }), FROM, D,
    { entries: { [`1@${D}`]: { seeds: { 1: FAIL }, draws: { complication: { r: [0, 0, 0], force: true } } } } });
  ok(forced.state.places[1].contested.join() === '2', 'a forced complication: the rival now contests the place');
  ok(Tables.describeEffect({ type: 'place', who: 'self', action: 'lose' }) === 'The faction loses a place', 'effects describe themselves');
  ok(Tables.sanitizeEffect({ type: 'place', action: 'steal' }).action === 'lose', 'unknown place action falls back to lose');
  ok(Tables.LINES.includes('changeling') && Tables.LINES.includes('wraith') && !Tables.LINES.includes('demon'), 'tables: Changeling and Wraith lines, no Demon');
}

// ── API ──
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), miraId = uid('mira');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active,calendar_now,rules) VALUES (?,'Chicago','PLACE',1,'1999-10-12','{"bgWeb":"off"}')`).run(stId).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc,wits,backgrounds) VALUES (?,?,?,?,0,3,?)`)
  .run(miraId, 'Mira', 'awakened', c1, JSON.stringify({ node: 3 })).lastInsertRowid);
const app = express(); app.use(express.json());
let sess = { userId: stId, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const ST = { userId: stId, role: 'awakened' }, MIRA = { userId: miraId, role: 'awakened' };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${c1}/setting`, PL = `${P}/player`;
    const chantry = (await j('POST', `${P}/factions`, { name: 'Verbena chantry', line: 'mage', tier: 2, assets: { mystique: 3 }, methods: { ritual: 3 } })).b.id;
    const nwo = (await j('POST', `${P}/factions`, { name: 'NWO', line: 'mage', tier: 3, public_text: 'Men in black.' })).b.id;

    // CRUD and references
    ok((await j('POST', `${P}/places`, { name: 'Bad', controller_id: 99999 })).s === 400, 'controller must be in the chronicle');
    ok((await j('POST', `${P}/places`, { name: 'Bad', contested: [99999] })).s === 400, 'contesting factions must be in the chronicle');
    let r = await j('POST', `${P}/places`, { name: 'The Grove', line: 'mage', kind: 'Node', rating: 3, asset: 'mystique', controller_id: chantry, contested: [nwo],
      public_text: 'An old oak in Lincoln Park.', notes: 'SECRET node' });
    ok(r.s === 201 && r.b.controller_id === chantry && r.b.contested.join() === String(nwo), 'create a place');
    const grove = r.b.id;
    r = await j('PUT', `${P}/places/${grove}`, { contested: [] });
    ok(r.s === 200 && r.b.contested.length === 0 && r.b.name === 'The Grove', 'edit: clear the contested list');
    ok((await j('GET', P)).b.places.length === 1, 'places are in the Storyteller’s payload');

    // Goals aimed at places
    ok((await j('POST', `${P}/goals`, { title: 'Take the Grove', faction_id: chantry, kind: 'seize', target_place_id: grove })).s === 400, 'cannot seize your own place');
    ok((await j('POST', `${P}/goals`, { title: 'Take it', faction_id: nwo, kind: 'seize', target_place_id: 99999 })).s === 400, 'target place must be in the chronicle');
    r = await j('POST', `${P}/goals`, { title: 'Take the Grove', faction_id: nwo, kind: 'seize', target_place_id: grove, scope: 'minor', asset: 'might', method: 'force' });
    ok(r.s === 201 && r.b.target_place_id === grove, 'the NWO sets out to seize the Grove');
    const seize = r.b.id;
    db.prepare('UPDATE setting_goals SET progress = 4, next_roll = ? WHERE id = ?').run('1999-10-19', seize);

    // Reveals, the player view, and ties to places
    sess = MIRA;
    ok((await j('GET', PL)).b.places.length === 0, 'players see no places until revealed');
    ok((await j('POST', `${PL}/ties`, { character_id: mira, background: 'node', dots: 2, place_id: grove })).s === 400, 'cannot tie to a place you do not know');
    sess = ST;
    ok((await j('PUT', `${P}/reveals`, { kind: 'place', id: grove, everyone: 1 })).s === 200, 'reveal a place');
    sess = MIRA;
    r = await j('GET', PL);
    const pl0 = r.b.places[0];
    ok(r.b.places.length === 1 && JSON.stringify(Object.keys(pl0).sort()) === JSON.stringify(['controller_id', 'id', 'kind', 'line', 'name', 'public_text']), 'a revealed place carries only the allowed fields');
    ok(pl0.controller_id === null && !JSON.stringify(r.b).includes('SECRET'), 'its holder stays hidden until the players know that faction');
    r = await j('POST', `${PL}/ties`, { character_id: mira, background: 'node', dots: 2, place_id: grove });
    ok(r.s === 201 && r.b.place_id === grove, 'tie two dots of Node to the Grove');
    const tie = r.b.id;
    ok((await j('PUT', `${PL}/ties/${tie}`, { faction_id: nwo })).s === 400, 'retargeting to an unknown faction is refused');
    sess = ST;
    await j('PUT', `${P}/reveals`, { kind: 'faction', id: chantry, everyone: 1 });
    sess = MIRA;
    ok((await j('GET', PL)).b.places[0].controller_id === chantry, 'once the holder is known, the players see who holds it');

    // A turn: the Seize goal completes, the Grove changes hands; commit and undo
    sess = ST;
    r = await j('POST', `${P}/turns`, { to: '1999-10-19' });
    const tid = r.b.id;
    const key = `${seize}@1999-10-19`;
    r = await j('PATCH', `${P}/turns/${tid}/entries`, { key, override: { successes: 3 } });
    ok(r.b.summary.places.length === 1 && r.b.summary.places[0].controller_id === nwo, 'the draft shows the Grove changing hands');
    ok(/The Grove: now held by NWO \(was Verbena chantry\)/.test(r.b.report_suggestion), 'and the suggested report says so');
    r = await j('POST', `${P}/turns/${tid}/commit`, {});
    const row = () => db.prepare('SELECT controller_id, contested FROM setting_places WHERE id = ?').get(grove);
    ok(r.s === 200 && row().controller_id === nwo, 'commit: the NWO holds the Grove');
    ok(db.prepare('SELECT threatened FROM character_ties WHERE id = ?').get(tie).threatened === 1, 'Mira’s Node tie is in danger');
    ok(db.prepare('SELECT stability FROM setting_factions WHERE id = ?').get(chantry).stability === 5, 'the chantry lost Stability');
    r = await j('POST', `${P}/turns/${tid}/undo`, {});
    ok(r.s === 200 && row().controller_id === chantry && db.prepare('SELECT threatened FROM character_ties WHERE id = ?').get(tie).threatened === 0, 'undo: the Grove and the tie are restored');

    // Deleting
    await j('DELETE', `${P}/factions/${nwo}`);
    r = await j('PUT', `${P}/places/${grove}`, { contested: [] });
    ok(!db.prepare('SELECT 1 FROM setting_goals WHERE id = ?').get(seize), 'deleting a faction takes its goals');
    const g2 = (await j('POST', `${P}/factions`, { name: 'Syndicate', line: 'mage', tier: 2 })).b.id;
    await j('PUT', `${P}/places/${grove}`, { contested: [g2] });
    const s2 = (await j('POST', `${P}/goals`, { title: 'Buy the park', faction_id: g2, kind: 'seize', target_place_id: grove })).b.id;
    await j('DELETE', `${P}/factions/${g2}`);
    ok(JSON.parse(row().contested).length === 0, 'a deleted faction stops contesting places');
    const g3 = (await j('POST', `${P}/factions`, { name: 'Hollow Ones', line: 'mage', tier: 1 })).b.id;
    const s3 = (await j('POST', `${P}/goals`, { title: 'Squat in the Grove', faction_id: g3, kind: 'seize', target_place_id: grove })).b.id;
    ok((await j('DELETE', `${P}/places/${grove}`)).s === 200, 'delete the place');
    const gg = db.prepare('SELECT status, target_place_id FROM setting_goals WHERE id = ?').get(s3);
    ok(gg.status === 'paused' && gg.target_place_id === null, 'a Seize goal with nothing left to seize is paused');
    ok(db.prepare('SELECT place_id FROM character_ties WHERE id = ?').get(tie).place_id === null, 'ties lose the place');
    ok(!db.prepare("SELECT 1 FROM setting_reveals WHERE entity_kind = 'place'").get(), 'and its reveals go');
    void s2;
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
