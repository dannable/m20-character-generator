// Making Wonders: the rules of each step (Book of Secrets pp. 151–161), who may
// do what, rolling from the sheet, and downtime turns that pay and give back.
// Usage: node tools/wonder-craft-test.js [app dir]
const Module = require('module'); const path = require('path'); const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
process.env.DB_PATH = ':memory:'; process.env.DATA_DIR = require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'wonder-craft-'));
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const Dice = require(path.join(root, 'server/dice.js')), realRoll = Dice.roll;
const C = require(path.join(root, 'public/js/wonder-craft.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
// Rolls that come out as told: 3 is three successes, 0 a failure, -1 a botch
const rig = (...list) => o => { const n = list.length > 1 ? list.shift() : list[0]; return { pool: o.pool, difficulty: o.difficulty, dice: [], successes: Math.max(0, n) + (o.willpower && n >= 0 ? 1 : 0), ones: 0, threshold: 0, willpower: !!o.willpower, outcome: n < 0 ? 'botch' : n > 0 || o.willpower ? 'success' : 'failure' }; };

// ── The rules ──
const rod = { type: 'talisman', dots: 3, arete: 3, effects: [{ name: 'Calls lightning', spheres: { forces: 3 } }] };
const mage = (o = {}) => ({ name: 'Ada', arete: 4, spheres: { forces: 3, prime: 4, matter: 5, life: 5, spirit: 4, mind: 3 }, quintessence: 10, paradox: 0, willpower: 7, willpower_spent: 0,
  traits: [{ key: 'attr.dexterity', label: 'Dexterity', value: 3 }, { key: 'abil.crafts', label: 'Crafts', value: 3 }], vessels: [{ key: 'g:p', name: 'Stone', q: 5, p: 0 }], ...o });
const F = { traits: ['attr.dexterity', 'abil.crafts'] }, at = (step, o = {}) => ({ ...C.fresh(rod), step, ...o });
const go = (state, choices, roll, o = {}) => C.work({ design: o.design || rod, state, maker: o.maker || mage(), choices, roll: rig(...[].concat(roll)), ...o });
ok(C.steps(rod).join() === 'foundation,energy,investment' && C.steps({ type: 'fetish' }).join() === 'foundation,investment' && C.steps({ type: 'periapt', dots: 1 }).length === 2, 'Fetishes and Periapts have no Energy step');
ok(C.settings({ type: 'primer' }, { target: 5 }).foundation.target === 30, 'a Primer’s foundation is never under 30');
ok(C.difficulty(rod, at('foundation'), C.choices('foundation', { materials: 'best', time: 'extra', research: true })).total === 3, 'foundation modifiers stop at −3');
let D = C.difficulty(rod, at('investment'), C.choices('investment', { place: 'witnessed', resonance: 'opposed', purify: 1 }));
ok(D.total === 10 && C.difficulty(rod, at('energy'), C.choices('energy', { place: 'coincidental', resonance: 'opposed', purify: 3 })).total === 7, 'Investment takes Resonance and purification; Energy does not');
ok(/Attribute and an Ability/.test(go(at('foundation'), {}, 3).error), 'the foundation needs an Attribute and an Ability');
let r = go(at('foundation'), F, 4);
ok(r.state.progress === 4 && r.rolls.length === 1 && r.pool.dice === 6, 'the foundation is one roll at a time');
ok(go(at('foundation', { progress: 12 }), F, 4).state.step === 'energy', 'and moves on when it is done');
ok(go(at('foundation', { progress: 12 }), F, -1).state.progress === 0, 'a botch ruins the materials');
ok(/exactly 15 Quintessence/.test(go(at('energy'), { from: { tass: 10 } }, 3).error), 'Energy takes exactly its price');
ok(/Prime 5/.test(go(at('energy'), { from: { living: 15 } }, 3).error) && !go(at('energy'), { from: { living: 15 } }, 3, { override: true }).error, 'a source can need more Prime; the Storyteller can allow it');
ok(/has only 10/.test(go(at('energy'), { from: { own: 15 } }, 3).error), 'nobody can put in more than they have');
r = go(at('energy'), { from: { own: 6, 'g:p': 4, tass: 5 } }, [2, 3, 5]);
ok(r.maker.quintessence === 4 && r.maker.vessels[0].q === 1 && r.state.step === 'investment' && r.rolls.length === 3, 'a sitting rolls until the step is done, and drains what it draws on');
ok(r.maker.paradox === 1, 'a vulgar Effect makes 1 Paradox, once for the step');
ok(go(at('energy'), { from: { tass: 15 }, place: 'coincidental' }, 9).maker.paradox === 0, 'a coincidental one makes none');
r = go(at('energy'), { from: { own: 10, tass: 5 } }, [2, 0]);
ok(r.state.progress === 2 && r.state.paid && r.state.step === 'energy' && r.maker.quintessence === 0, 'a failure at Energy stops, and keeps what is in');
ok(go(r.state, {}, 9, { maker: r.maker }).state.step === 'investment', 'the rest isn’t charged twice');
ok(go(at('energy'), { from: { tass: 15 } }, 2, { once: true }).rolls.length === 1, 'rolling from the sheet is a roll at a time');
r = go(at('investment'), {}, [4, 0]);
ok(r.state.step === 'energy' && !r.state.paid && r.state.progress === 0 && r.status === 'active', 'a failure at Investment loses the Quintessence and goes back to Energy');
r = go(at('investment', { progress: 6 }), {}, -1);
ok(r.status === 'ruined' && r.maker.paradox === 5, 'a botch destroys it, with Paradox for its highest Sphere and one more');
r = go(at('investment'), { willpower: 2 }, [2, 0, 5]);
ok(r.status === 'complete' && r.maker.willpower === 6 && r.maker.willpower_spent === 2 && r.maker.quintessence === 7, 'Willpower carries a roll; finishing costs 1 for good, and 1 Quintessence a roll');
ok(/none/.test(go(at('investment'), {}, 5, { maker: mage({ quintessence: 0 }) }).error) && go(at('investment'), {}, 2, { maker: mage({ quintessence: 2 }) }).state.progress === 4, 'a Talisman waits when its maker runs out of Quintessence, and loses nothing');
ok(/keep at least 1/.test(go(at('investment'), {}, 5, { maker: mage({ willpower: 1 }) }).error), 'no one is left with no Willpower');
ok(/Forces 3 \(has 2\)/.test(go(at('foundation'), F, 5, { maker: mage({ spheres: { forces: 2, prime: 4 } }) }).error), 'a missing Sphere blocks it');
ok(go(at('investment'), {}, 1, { fixed: { successes: 4 } }).state.progress === 4 && go(at('investment'), {}, 1, { fixed: { botch: true } }).status === 'ruined', 'the Storyteller can set a result');
const charm = { type: 'charm', effects: [{ name: 'Sleep', spheres: { mind: 2 } }] };
let P = C.product({ id: 'craft1', name: 'Candles', design: charm, state: {}, maker: mage({ arete: 4 }) });
ok(P.item.wonder.made === 8 && P.play.uses === 8 && P.item.wonder.custom.design.arete === 4, 'a batch of Charms is twice its maker’s Arete, and uses that Arete');
P = C.product({ id: 'craft2', name: 'Stone', design: { type: 'periapt', dots: 3 }, state: { mixed: true }, maker: mage() });
ok(P.play.q === 10 && /mixed Tass/.test(P.item.wonder.custom.design.flaws[0].name), 'a Periapt starts with its 10 Tass; mixed Tass is a flaw');
const real = C.work({ design: rod, state: at('energy', { paid: true }), maker: mage({ arete: 1 }), choices: {}, roll: o => realRoll({ ...o, rng: () => 10 }), maxRolls: 4, override: true });
ok(real.rolls.length === 4 && real.state.progress === 4, 'a sitting has an end');

// ── The site ──
const W = require(path.join(root, 'public/js/wonder-rules.js'));
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('adm','a@x.co','x','admin'),('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('bob','b@x.co','x','awakened')`).run();
const chron = (name, o = {}) => Number(db.prepare('INSERT INTO chronicles (user_id,name,join_code,is_active,rules) VALUES (2,?,?,1,?)').run(name, name.slice(0, 5), '{"bgWeb":"off"}').lastInsertRowid);
const plain = chron('Plain'), city = chron('Chicago');
const mk = (uid, name, cid, o = {}) => Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc,dexterity,arete,willpower,willpower_spent,quintessence,paradox,spheres,skills,gear,wonder_state) VALUES (?,?,?,?,0,3,?,7,0,?,0,?,'{"crafts":3}',?,'{}')`)
  .run(uid, name, o.type || 'awakened', cid, o.arete || 4, o.q ?? 12, JSON.stringify(o.spheres || { forces: 3, prime: 4 }), JSON.stringify(o.gear || [])).lastInsertRowid);
const solo = mk(3, 'Solo', null), mira = mk(3, 'Mira', plain), dora = mk(3, 'Dora', city, { gear: [{ name: 'Stone', wonder: { id: 'p1', custom: { design: { type: 'periapt', dots: 2 } } } }] }), weak = mk(3, 'Wim', plain, { spheres: { prime: 1 } }), hob = mk(3, 'Hob', null, { type: 'mortal' });
const app = express(); app.use(express.json());
let sess; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/characters', require(path.join(root, 'server/routes/wonder-crafts.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
for (const x of ['chronicles', 'setting-players']) app.use('/api/chronicles', require(path.join(root, `server/routes/${x}.js`)));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
const ST = { userId: 2, role: 'awakened' }, MIRA = { userId: 3, role: 'awakened' }, BOB = { userId: 4, role: 'awakened' };

const srv = app.listen(0, async () => {
  try {
    const base = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const U = id => `/api/characters/${id}/wonder-crafts`, row = id => db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
    const gear = id => JSON.parse(row(id).gear), state = id => JSON.parse(db.prepare('SELECT state FROM wonder_crafts WHERE id = ?').get(id).state), status = id => db.prepare('SELECT status FROM wonder_crafts WHERE id = ?').get(id).status;
    const set = (id, o) => db.prepare('UPDATE wonder_crafts SET state = ? WHERE id = ?').run(JSON.stringify({ ...state(id), ...o }), id);

    // Nobody to ask
    sess = MIRA;
    ok((await j('POST', U(hob), { name: 'X', design: rod })).s === 400, 'only a mage can make one');
    ok((await j('POST', U(solo), { name: 'X' })).s === 400, 'it has to have a kind');
    r = await j('POST', U(solo), { name: 'Storm Rod', description: 'Copper.', design: rod });
    let id = r.b.id;
    ok(r.s === 201 && r.b.role === 'owner' && !r.b.downtime && r.b.crafts[0].status === 'proposed', 'a design is stored');
    ok((await j('POST', `${U(solo)}/${id}/work`, F)).s === 409, 'and isn’t worked on until its numbers are set');
    r = await j('POST', `${U(solo)}/${id}/settings`, { target: 4, difficulty: 7, override: true });
    ok(r.b.crafts[0].status === 'active' && r.b.crafts[0].state.foundation.target === 4 && !r.b.crafts[0].override, 'without a chronicle its maker sets them, but can’t waive the rules');
    ok((await j('PUT', `${U(solo)}/${id}`, { name: 'Other', design: charm })).s === 409, 'the design is settled once work begins');
    Dice.roll = rig(4);
    r = await j('POST', `${U(solo)}/${id}/work`, F);
    ok(r.s === 200 && r.b.crafts[0].state.step === 'energy' && r.b.result.difficulty === 7, 'the foundation is built from the sheet');
    r = await j('POST', `${U(solo)}/${id}/work`, { from: { own: 5, tass: 10 } });
    ok(row(solo).quintessence === 7 && r.b.sheet.quintessence === 7 && state(id).progress === 4, 'Quintessence is taken as it is spent');
    Dice.roll = rig(9);
    await j('POST', `${U(solo)}/${id}/work`, {});
    r = await j('POST', `${U(solo)}/${id}/work`, {});
    const item = gear(solo)[0];
    ok(r.b.outcome === 'complete' && r.b.crafts.length === 0 && item.name === 'Storm Rod' && item.wonder.id === `craft${id}` && row(solo).willpower === 6, 'finishing puts it on the sheet, for a point of Willpower');
    const o = W.owned({ gear: gear(solo) })[0];
    ok(o.key === `g:craft${id}` && W.stateOf(W.traits(o), undefined).q === 15 && !JSON.parse(row(solo).wonders || '[]').length, 'it works like any other Wonder, at no Background cost');
    r = await j('PUT', `/api/characters/${solo}`, { gear: [{ name: 'Rope' }] });
    ok(r.s === 200 && gear(solo).length === 2, 'saving an old gear list doesn’t lose it');
    await j('PUT', `/api/characters/${solo}`, { gear: [{ name: 'Rope' }], removed_wonder: `craft${id}` });
    ok(gear(solo).length === 1, 'taking it off the sheet does');
    sess = BOB; ok((await j('GET', U(solo))).s === 403, 'nobody else can look'); sess = MIRA;

    // A chronicle without downtime: the Storyteller approves, then the sheet rolls
    r = await j('POST', U(mira), { name: 'Lamp', design: rod }); id = r.b.id;
    ok(r.b.role === 'player' && (await j('POST', `${U(mira)}/${id}/settings`, { target: 1 })).s === 403, 'a player can’t approve their own');
    sess = ST;
    ok((await j('GET', `/api/chronicles/${plain}`)).b.members.find(m => m.id === mira).has_wonder_waiting === true, 'the chronicle’s page says one is waiting');
    r = await j('POST', `${U(mira)}/${id}/return`, { note: 'Too strong.' });
    ok(r.b.crafts[0].status === 'returned' && r.b.crafts[0].st_note === 'Too strong.', 'the Storyteller can send it back with a note');
    sess = MIRA;
    ok((await j('PUT', `${U(mira)}/${id}`, { name: 'Lamp', design: { ...rod, dots: 3 } })).b.crafts[0].status === 'proposed', 'changing it sends it again');
    sess = ST; await j('POST', `${U(mira)}/${id}/settings`, { target: 3, difficulty: 6, note: 'Fine.' });
    sess = MIRA; Dice.roll = rig(5);
    r = await j('POST', `${U(mira)}/${id}/work`, F);
    ok(r.s === 200 && r.b.crafts[0].state.step === 'energy', 'approved, it is rolled from the sheet');
    // An edit waiting for approval doesn't give the Willpower back
    await j('PUT', `/api/characters/${mira}`, { willpower: 8 });
    set(id, { step: 'investment', progress: 8 });
    r = await j('POST', `${U(mira)}/${id}/work`, {});
    const edit = db.prepare("SELECT * FROM pending_edits WHERE character_id = ? AND status = 'pending'").get(mira);
    ok(r.b.outcome === 'complete' && row(mira).willpower === 6 && JSON.parse(edit.char_snapshot).willpower === 7, 'a waiting edit to Willpower is lowered too');
    // Nor does a whole-sheet edit: it pays as well, and the Wonder stays
    db.prepare("UPDATE pending_edits SET status = 'rejected' WHERE character_id = ?").run(mira);
    r = await j('POST', U(mira), { name: 'Bell', design: rod }); id = r.b.id;
    sess = ST; await j('POST', `${U(mira)}/${id}/settings`, { target: 3 });
    set(id, { step: 'investment', progress: 8 });
    const before = row(mira).quintessence, was = gear(mira);
    const whole = Number(db.prepare("INSERT INTO pending_edits (character_id, chronicle_id, user_id, char_snapshot, diff_summary) VALUES (?,?,3,?,'[]')")
      .run(mira, plain, JSON.stringify({ name: 'Mira the Bold', quintessence: before, paradox: 0, willpower: 6, gear: JSON.stringify(was), wonder_state: row(mira).wonder_state })).lastInsertRowid);
    sess = MIRA; await j('POST', `${U(mira)}/${id}/work`, { place: 'coincidental' });
    sess = ST; r = await j('POST', `/api/chronicles/${plain}/pending-edits/${whole}/review`, { action: 'approve' });
    ok(r.s === 200 && row(mira).name === 'Mira the Bold' && row(mira).quintessence === before - 1 && row(mira).willpower === 5 && gear(mira).length === was.length + 1, 'approving an older edit doesn’t refund the work or lose the Wonder');
    sess = MIRA;
    // While a session is running the roll goes in its log, and is paid for once
    r = await j('POST', U(mira), { name: 'Drum', design: rod }); id = r.b.id;
    sess = ST; await j('POST', `${U(mira)}/${id}/settings`, { target: 3 });
    db.prepare('INSERT INTO chronicle_sessions (chronicle_id, number) VALUES (?, 1)').run(plain); set(id, { step: 'investment', progress: 0 });
    const q0 = row(mira).quintessence, w0 = row(mira).willpower_spent;
    sess = MIRA; Dice.roll = rig(2);
    r = await j('POST', `${U(mira)}/${id}/work`, { place: 'coincidental', willpower: 1 });
    const log = db.prepare('SELECT * FROM session_rolls ORDER BY id DESC').get();
    ok(r.b.logged === true && /Drum: Investment/.test(JSON.stringify(log)), 'in a session the roll is logged');
    ok(state(id).progress === 3 && row(mira).quintessence === q0 - 1 && row(mira).willpower_spent === w0 + 1 && r.b.sheet.quintessence === q0 - 1, 'and paid for once');
    db.prepare("UPDATE chronicle_sessions SET status = 'ended'").run(); Dice.roll = rig(5);
    r = await j('POST', U(weak), { name: 'Too much', design: rod }); id = r.b.id;
    sess = ST; await j('POST', `${U(weak)}/${id}/settings`, { target: 3 });
    sess = MIRA; r = await j('POST', `${U(weak)}/${id}/work`, F);
    ok(r.s === 409 && /Forces 3/.test(r.b.error), 'missing Spheres block a player');
    sess = ST; await j('POST', `${U(weak)}/${id}/settings`, { target: 3, override: true });
    sess = MIRA; ok((await j('POST', `${U(weak)}/${id}/work`, F)).s === 200, 'unless the Storyteller allows it');
    ok((await j('DELETE', `${U(weak)}/${id}`)).b.crafts.length === 0, 'a Wonder can be given up');

    // A chronicle with downtime
    sess = ST;
    const S = `/api/chronicles/${city}/setting`;
    let sid = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(city).setting_id;
    if (!sid) { sid = Number(db.prepare("INSERT INTO settings (user_id, name, calendar_now) VALUES (2, 'Chicago', '1999-10-12')").run().lastInsertRowid); db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(sid, city); }
    sess = MIRA;
    r = await j('POST', U(dora), { name: 'Storm Rod', design: rod }); id = r.b.id;
    ok(r.b.downtime && r.b.downtime.per === 2 && r.b.downtime.left === 2, 'the sheet knows it takes downtime');
    sess = ST; await j('POST', `${U(dora)}/${id}/settings`, { target: 4 });
    sess = MIRA; Dice.roll = realRoll;
    r = await j('POST', `${U(dora)}/${id}/work`, { ...F, note: 'At the forge' });
    ok(r.s === 201 && r.b.queued && state(id).progress === 0 && r.b.downtime.left === 1, 'a player’s roll becomes a downtime action');
    r = await j('POST', `${U(dora)}/${id}/work`, { step: 'energy', from: { own: 10, 'g:p1': 5 }, place: 'coincidental' });
    ok(r.s === 201 && row(dora).quintessence === 12 && r.b.crafts[0].queued.length === 2, 'the next step can be queued behind it; nothing is spent yet');
    ok((await j('POST', `${U(dora)}/${id}/work`, F)).s === 409, 'no more than the turn allows');
    const acts = db.prepare("SELECT id FROM downtime_actions WHERE character_id = ? AND status = 'submitted' ORDER BY id").all(dora).map(a => a.id);
    ok((await j('PUT', `${S}/player/actions/${acts[0]}`, { kind: 'lie_low' })).s === 400 && (await j('POST', `${S}/player/actions`, { character_id: dora, kind: 'craft' })).s === 400, 'the ordinary action form leaves these alone');
    sess = ST;
    let t = (await j('POST', `${S}/turns`, { to: '1999-10-19' })).b;
    const k1 = `a${acts[0]}@1999-10-13`, k2 = `a${acts[1]}@1999-10-13`, entry = (b, k) => b.entries.find(e => e.key === k);
    const again = (await j('GET', `${S}/turns/${t.id}`)).b;
    ok(entry(t, k1) && JSON.stringify(entry(t, k1).rolls) === JSON.stringify(entry(again, k1).rolls), 'the draft keeps its dice');
    let b = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k1, override: { successes: 0 } })).b;
    ok(/Foundation isn’t finished/.test(entry(b, k2).skipped || ''), 'if the foundation isn’t finished, the next step can’t happen');
    b = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k1, override: { successes: 4 } })).b;
    ok(entry(b, k2).rolls?.length && entry(b, k2).progress_before === 0, 'when it is, the second action carries on from there');
    b = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k2, override: { successes: 9 } })).b;
    ok(b.summary.crafts.length === 1 && /Investment 0 of 9/.test(b.summary.crafts[0].to) && /Dora: Work on a Wonder \(Storm Rod\)/.test(b.report_suggestion), 'the summary and the report name the Wonder');
    ok((await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k2, difficulty: 10 })).b.entries.find(e => e.key === k2).difficulty === 10, 'difficulty 10 is allowed here');
    const dice = x => JSON.stringify(entry(x, k2).rolls.map(y => y.dice));
    b = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k2, override: null })).b;
    const first = dice(b), rolled = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k2, reroll: true })).b;
    ok(/\d/.test(first) && dice(rolled) !== first, '“Use the dice” brings the dice back, and a re-roll changes them');
    await j('PATCH', `${S}/turns/${t.id}/entries`, { key: k2, override: { successes: 9 } });
    ok(row(dora).quintessence === 12, 'a draft spends nothing');
    ok((await j('POST', `${S}/turns/${t.id}/commit`, {})).s === 200 && row(dora).quintessence === 2 && JSON.parse(row(dora).wonder_state)['g:p1'].q === 5 && state(id).step === 'investment', 'committing pays from the mage and the Periapt');
    sess = MIRA;
    r = await j('GET', `${S}/player?character_id=${dora}`);
    ok(r.b.actions.find(a => a.id === acts[1]).result.summary.some(x => /The Energy is done/.test(x)) && r.b.crafts.some(c => c.name === 'Storm Rod'), 'the player reads what happened');
    // What changes on the sheet since is kept when the turn is undone
    db.prepare('UPDATE characters SET quintessence = 5 WHERE id = ?').run(dora);
    sess = ST;
    ok((await j('POST', `${S}/turns/${t.id}/undo`, {})).s === 200 && row(dora).quintessence === 15 && JSON.parse(row(dora).wonder_state)['g:p1'].q === 10 && state(id).step === 'foundation', 'undoing gives it back, on top of changes made since');
    // Two sittings in one turn share one supply, and a Wonder finished in a turn can be taken back
    for (const a of acts) await j('DELETE', `${S}/player/actions/${a}`);
    set(id, { step: 'investment', progress: 0, paid: false }); db.prepare('UPDATE characters SET quintessence = 1 WHERE id = ?').run(dora);
    sess = MIRA; for (let i = 0; i < 2; i++) await j('POST', `${U(dora)}/${id}/work`, { place: 'coincidental' });
    const two = db.prepare("SELECT id FROM downtime_actions WHERE character_id = ? AND status = 'submitted' ORDER BY id").all(dora).map(a => `a${a.id}@1999-10-13`);
    sess = ST; t = (await j('POST', `${S}/turns`, { to: '1999-10-19' })).b;
    b = (await j('PATCH', `${S}/turns/${t.id}/entries`, { key: two[0], override: { successes: 3 } })).b;
    ok(/you have none/.test(entry(b, two[1]).skipped || ''), 'the second can’t spend what the first did');
    await j('PATCH', `${S}/turns/${t.id}/entries`, { key: two[0], override: { successes: 9 } });
    await j('POST', `${S}/turns/${t.id}/commit`, {});
    ok(status(id) === 'complete' && gear(dora).some(g => g.wonder?.id === `craft${id}`) && row(dora).willpower === 6 && row(dora).quintessence === 0, 'a turn can finish a Wonder');
    ok((await j('GET', U(dora))).b.crafts.length === 0, 'and it leaves the list');
    ok((await j('POST', `${U(dora)}/${id}/settings`, { target: 1 })).s === 404 && (await j('DELETE', `${U(dora)}/${id}`)).s === 404 && status(id) === 'complete', 'a finished one can’t be reopened');
    await j('POST', `${S}/turns/${t.id}/undo`, {});
    ok(status(id) === 'active' && gear(dora).length === 1 && row(dora).willpower === 7 && row(dora).quintessence === 1, 'undoing takes it off the sheet and gives the Willpower back');
    // The Storyteller may roll at once; a player may once downtime is closed
    Dice.roll = rig(-1); db.prepare('UPDATE characters SET quintessence = 9 WHERE id = ?').run(dora);
    r = await j('POST', `${U(dora)}/${id}/work`, { step: 'investment' });
    ok(r.s === 200 && r.b.outcome === 'ruined' && r.b.crafts[0].status === 'ruined', 'the Storyteller can resolve a roll at the table');
    sess = MIRA; ok((await j('POST', `${U(dora)}/${id}/restart`)).b.crafts[0].state.step === 'foundation', 'a ruined Wonder can be started again');
    sess = ST; await j('PUT', `${S}/tables/options`, { actions_per_turn: 0 }); Dice.roll = rig(1);
    sess = MIRA; for (const a of db.prepare("SELECT id FROM downtime_actions WHERE character_id = ? AND status = 'submitted'").all(dora)) await j('DELETE', `${S}/player/actions/${a.id}`);
    r = await j('POST', `${U(dora)}/${id}/work`, F);
    ok(r.s === 200 && !r.b.queued && r.b.crafts[0].state.progress === 1, 'with no downtime actions to spend, it is rolled from the sheet');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed'); process.exit(fails ? 1 : 0);
});
