// Server test for the living setting, phase 1 (factions, cast, relations).
// Usage: node tools/setting-test.js <app dir>
const Module = require('module'); const path = require('path'); const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
process.env.DB_PATH = ':memory:'; process.env.DATA_DIR = require('os').tmpdir() + '/setting-' + Date.now();
require('fs').mkdirSync(process.env.DATA_DIR, { recursive: true });
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const S = require(path.join(root, 'server/setting.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// ── Pure rules ──────────────────────────────────────────────────────────────
{
  let r = S.sanitizeFaction({ name: '  ', tier: 3 });
  ok(!r.ok, 'faction needs a name');
  r = S.sanitizeFaction({ name: 'Camarilla', line: 'vampire', tier: 9, assets: { might: 7, wealth: 0, bogus: 3 }, methods: { force: -2, politics: 4 } });
  ok(r.ok && r.value.tier === 5, 'tier clamps to 5');
  const a = JSON.parse(r.value.assets), m = JSON.parse(r.value.methods);
  ok(a.might === 5 && a.wealth === 1 && a.intel === 1 && !('bogus' in a), 'assets clamp to 1-5 and drop unknown keys');
  ok(m.force === 0 && m.politics === 4 && m.stealth === 0, 'methods clamp to 0-5');
  ok(r.value.stability === 9, 'new faction starts at full Stability (4 + Tier)');
  r = S.sanitizeFaction({ name: 'X', line: 'demon' });
  ok(r.value.line === 'mortal', 'unknown line falls back to mortal');
  const existing = { name: 'Old', line: 'mage', tier: 4, stability: 8, assets: '{"might":3}', methods: '{"ritual":4}' };
  r = S.sanitizeFaction({ tier: 1 }, existing);
  ok(r.ok && r.value.stability === 5 && !('name' in r.value), 'lowering tier re-clamps Stability, partial update leaves name');
  r = S.sanitizeFaction({ assets: { wealth: 4 } }, existing);
  ok(JSON.parse(r.value.assets).might === 3 && JSON.parse(r.value.assets).wealth === 4, 'partial asset update keeps the others');
  ok(S.relationKey(7, 3).join() === '3,7' && S.relationKey(3, 3) === null, 'relation key orders the pair and refuses self');
  ok(S.sanitizeCast({ name: 'Rosa', status: 'zombie', disposition: 8 }).value.status === 'active', 'unknown cast status falls back to active');
}

// ── Routes ──────────────────────────────────────────────────────────────────
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('adm','a@x.co','x','admin'),('st','s@x.co','x','awakened'),('bob','b@x.co','x','awakened')`).run();
const chron = (uid, code, active = 1) => db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,?,?,?)`).run(uid, 'C' + code, code, active).lastInsertRowid;
const c1 = chron(2, 'AAAAA'), c2 = chron(2, 'BBBBB', 0), c3 = chron(3, 'CCCCC');
const mk = (uid, name, chronId, npc = 0) => db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,?)`)
  .run(uid, name, 'awakened', chronId, npc).lastInsertRowid;
const pc = mk(3, 'Mira', c1), npcSheet = mk(2, 'Prince Vale', c1, 1), foreignNpc = mk(3, 'Elsewhere', c3, 1);

const app = express(); app.use(express.json());
let sess = { userId: 2, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const srv = app.listen(0, async () => {
  try {
    const base = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${c1}/setting`;

    // permissions
    sess = { userId: 3, role: 'awakened' };
    ok((await j('GET', P)).s === 403, 'player cannot read the setting');
    ok((await j('POST', `${P}/factions`, { name: 'Sneaky' })).s === 403, 'player cannot create a faction');
    sess = { userId: 2, role: 'awakened' };
    ok((await j('GET', `/api/chronicles/${c3}/setting`)).s === 403, 'ST of another chronicle is refused');
    ok((await j('GET', `/api/chronicles/999/setting`)).s === 404, 'missing chronicle 404');
    ok((await j('POST', `/api/chronicles/${c2}/setting/factions`, { name: 'X' })).s === 400, 'inactive chronicle is read-only');
    ok((await j('GET', `/api/chronicles/${c2}/setting`)).s === 200, 'inactive chronicle can still be read');

    // factions
    let r = await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect', template_id: 'camarilla', tier: 3,
      assets: { influence: 4, intel: 3, might: 3 }, methods: { politics: 4, intrigue: 4 }, public_text: 'The court.' });
    ok(r.s === 201 && r.b.assets.influence === 4 && r.b.methods.politics === 4 && r.b.stability === 7, 'create faction from a template');
    const cam = r.b.id;
    r = await j('POST', `${P}/factions`, { name: 'Clan Tremere', line: 'vampire', parent_id: cam, tier: 1, assets: { mystique: 4 }, methods: { ritual: 4 } });
    ok(r.s === 201 && r.b.parent_id === cam, 'child faction under the Camarilla'); const trem = r.b.id;
    const other = (await j('POST', `/api/chronicles/${c2}/setting/factions`, { name: 'x' })).b; // refused (inactive)
    ok(!other.id, 'no faction was created in the inactive chronicle');
    sess = { userId: 3, role: 'awakened' };
    const theirs = (await j('POST', `/api/chronicles/${c3}/setting/factions`, { name: 'Their sept', line: 'werewolf' })).b.id;
    sess = { userId: 2, role: 'awakened' };
    ok((await j('POST', `${P}/factions`, { name: 'Bad', parent_id: theirs })).s === 400, 'parent from another chronicle refused');
    ok((await j('PUT', `${P}/factions/${cam}`, { parent_id: trem })).s === 400, 'parent loop refused');
    ok((await j('PUT', `${P}/factions/${cam}`, { parent_id: cam })).s === 400, 'self-parent refused');
    ok((await j('PUT', `/api/chronicles/${c1}/setting/factions/${theirs}`, { name: 'Mine now' })).s === 404, 'cannot edit another chronicle\'s faction through this one');
    r = await j('PUT', `${P}/factions/${cam}`, { exposure: 12, pc_standing: -5, notes: 'Secret' });
    ok(r.s === 200 && r.b.exposure === 10 && r.b.pc_standing === -3 && r.b.name === 'Camarilla' && r.b.tier === 3, 'partial update clamps and keeps the rest');

    // cast
    r = await j('POST', `${P}/cast`, { name: 'Prince Vale', line: 'vampire', faction_id: cam, role: 'Prince', character_id: npcSheet });
    ok(r.s === 201 && r.b.character_id === npcSheet && r.b.status === 'active', 'cast member linked to an NPC sheet'); const vale = r.b.id;
    ok((await j('POST', `${P}/cast`, { name: 'Mira copy', character_id: pc })).s === 400, 'a PC cannot be linked as cast');
    ok((await j('POST', `${P}/cast`, { name: 'Far', character_id: foreignNpc })).s === 400, 'another chronicle\'s NPC cannot be linked');
    ok((await j('POST', `${P}/cast`, { name: 'Lost', faction_id: theirs })).s === 400, 'cast faction must be in this chronicle');
    r = await j('PUT', `${P}/factions/${cam}`, { leader_cast_id: vale });
    ok(r.s === 200 && r.b.leader_cast_id === vale, 'set faction leader');
    r = await j('PUT', `${P}/cast/${vale}`, { status: 'dead' });
    ok(r.s === 200 && r.b.status === 'dead' && r.b.role === 'Prince', 'mark cast dead, role kept');

    // relations
    r = await j('PUT', `${P}/relations`, { a: trem, b: cam, value: 2, note: 'Loyal, mostly' });
    ok(r.s === 200 && r.b.faction_a === Math.min(cam, trem) && r.b.value === 2, 'set relation (pair normalised)');
    r = await j('PUT', `${P}/relations`, { a: cam, b: trem, value: -9 });
    ok(r.b.value === -3, 'relation clamps to -3 and upserts');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_relations').get().n === 1, 'one row per pair');
    ok((await j('PUT', `${P}/relations`, { a: cam, b: theirs, value: 1 })).s === 400, 'relation across chronicles refused');
    ok((await j('PUT', `${P}/relations`, { a: cam, b: cam, value: 1 })).s === 400, 'self relation refused');

    // full payload
    r = await j('GET', P);
    ok(r.s === 200 && r.b.factions.length === 2 && r.b.cast.length === 1 && r.b.relations.length === 1, 'payload has factions, cast, relations');
    ok(r.b.npc_sheets.length === 1 && r.b.npc_sheets[0].id === npcSheet, 'payload lists only this chronicle\'s NPC sheets');
    ok(typeof r.b.factions[0].assets === 'object', 'assets come back parsed');

    // admin
    sess = { userId: 1, role: 'admin' };
    ok((await j('GET', P)).s === 200, 'admin can read any setting');
    sess = { userId: 2, role: 'awakened' };

    // ── calendar (phase 2) ──
    r = await j('GET', P);
    ok(r.b.calendar.now === '' && r.b.calendar.rules.packs.join() === 'seasons,moon' && r.b.calendar.rules.utc_offset === 0, 'calendar starts unset with default packs');
    ok((await j('PUT', `${P}/calendar`, { now: '1999-02-29' })).s === 400, 'impossible date refused');
    r = await j('PUT', `${P}/calendar`, { now: '1999-10-12', rules: { packs: ['garou', 'kindred', 'nonsense'], utc_offset: -6 } });
    ok(r.s === 200 && r.b.now === '1999-10-12' && r.b.start === '1999-10-12', 'first date set also becomes the start');
    ok(r.b.rules.packs.join() === 'garou,kindred' && r.b.rules.utc_offset === -6, 'rules sanitised (unknown pack dropped)');
    r = await j('PUT', `${P}/calendar`, { now: '1999-10-19' });
    ok(r.b.now === '1999-10-19' && r.b.start === '1999-10-12' && r.b.rules.utc_offset === -6, 'advancing keeps the start and the rules');
    r = await j('PUT', `${P}/calendar`, { rules: { packs: [] } });
    ok(r.b.rules.packs.length === 0 && r.b.rules.utc_offset === -6, 'packs can be emptied without losing the offset');
    sess = { userId: 3, role: 'awakened' };
    ok((await j('PUT', `${P}/calendar`, { now: '2000-01-01' })).s === 403, 'player cannot move the calendar');
    sess = { userId: 2, role: 'awakened' };
    ok((await j('PUT', `/api/chronicles/${c2}/setting/calendar`, { now: '2000-01-01' })).s === 400, 'inactive chronicle calendar is read-only');

    // events
    ok((await j('POST', `${P}/events`, { title: 'Elysium', date: 'soon' })).s === 400, 'event needs a real date');
    ok((await j('POST', `${P}/events`, { title: '', date: '1999-10-20' })).s === 400, 'event needs a title');
    ok((await j('POST', `${P}/events`, { title: 'X', date: '1999-10-20', end_date: '1999-10-19' })).s === 400, 'event cannot end before it starts');
    r = await j('POST', `${P}/events`, { title: 'Elysium at the opera', date: '1999-10-23', repeat: 'monthly', kind: 'faction', faction_id: trem, body: 'Harpies' });
    ok(r.s === 201 && r.b.repeat === 'monthly' && r.b.faction_id === trem, 'create a repeating faction event'); const ev = r.b.id;
    ok((await j('POST', `${P}/events`, { title: 'X', date: '1999-10-20', faction_id: theirs })).s === 400, 'event faction must be in this chronicle');
    r = await j('PUT', `${P}/events/${ev}`, { end_date: '1999-10-24', repeat: 'fortnightly' });
    ok(r.s === 200 && r.b.end_date === '1999-10-24' && r.b.repeat === 'monthly' && r.b.title === 'Elysium at the opera', 'partial event update; bad repeat ignored');
    ok((await j('PUT', `${P}/events/${ev}`, { date: '1999-10-30' })).s === 400, 'moving the start past the end is refused');
    r = await j('GET', P);
    ok(r.b.events.length === 1, 'payload has events');

    // sessions carry in-game dates
    let se = await j('POST', `/api/chronicles/${c1}/sessions`, { title: 'Night one' });
    ok(se.s === 201 && se.b.ingame_start === '1999-10-19', 'a session opens on the in-game today');
    await j('PUT', `${P}/calendar`, { now: '1999-10-21' });
    se = await j('POST', `/api/chronicles/${c1}/sessions/${se.b.id}/end`, {});
    ok(se.b.ingame_end === '1999-10-21', 'it closes on the in-game today');
    ok((await j('PATCH', `/api/chronicles/${c1}/sessions/${se.b.id}`, { ingame_end: '1999-10-01' })).s === 400, 'session cannot end before it starts in game time');
    ok((await j('PATCH', `/api/chronicles/${c1}/sessions/${se.b.id}`, { ingame_start: 'nope' })).s === 400, 'session date must be real');
    r = await j('PATCH', `/api/chronicles/${c1}/sessions/${se.b.id}`, { ingame_start: '1999-10-18', ingame_end: '' });
    ok(r.s === 200 && r.b.ingame_start === '1999-10-18' && r.b.ingame_end === '', 'session dates editable and clearable');
    ok((await j('GET', P)).b.sessions.length === 1, 'payload lists sessions with their dates');

    ok((await j('DELETE', `${P}/events/${ev}`)).s === 200 && !db.prepare('SELECT 1 FROM setting_events WHERE id = ?').get(ev), 'delete event');

    // ── goals and turns (phase 3) ── today is 1999-10-21; Tremere is Tier 1, the Camarilla Tier 3
    ok((await j('POST', `${P}/goals`, { title: 'No faction' })).s === 400, 'goal needs a faction');
    ok((await j('POST', `${P}/goals`, { title: 'Big', faction_id: trem, scope: 'grand' })).s === 400, 'Tier 1 cannot take a Grand goal alone');
    r = await j('POST', `${P}/goals`, { title: 'Big', faction_id: trem, scope: 'grand', participants: [cam] });
    ok(r.s === 201 && r.b.target === 25 && r.b.participants[0] === cam, 'a Tier 3 ally lifts the scope ceiling');
    ok((await j('DELETE', `${P}/goals/${r.b.id}`)).s === 200, 'delete goal');
    ok((await j('POST', `${P}/goals`, { title: 'Grow', faction_id: trem, kind: 'expand', scope: 'minor' })).s === 400, 'Expand must be Major or larger');
    ok((await j('POST', `${P}/goals`, { title: 'Self', faction_id: trem, target_faction_id: trem })).s === 400, 'a faction cannot target itself');
    ok((await j('POST', `${P}/goals`, { title: 'Self ally', faction_id: trem, participants: [trem] })).s === 400, 'a faction cannot be its own ally');
    ok((await j('POST', `${P}/goals`, { title: 'Far', faction_id: trem, target_faction_id: theirs })).s === 400, 'target must be in this chronicle');
    ok((await j('POST', `${P}/goals`, { title: 'Crowd', faction_id: trem, leverage: [{ cast_id: 1 }, { cast_id: 2 }, { cast_id: 3 }] })).s === 400, 'at most two NPCs lend a hand');
    r = await j('POST', `${P}/goals`, { title: 'Quiet', faction_id: trem, kind: 'lie_low', method: 'force' });
    ok(r.s === 201 && r.b.method === 'stealth', 'Lie low is always Stealth'); await j('DELETE', `${P}/goals/${r.b.id}`);
    r = await j('POST', `${P}/goals`, { title: 'Secure the Primogen seat', faction_id: trem, target_faction_id: cam, scope: 'significant', asset: 'mystique', method: 'ritual', cadence_days: 7, deadline: '1999-12-01' });
    ok(r.s === 201 && r.b.next_roll === '1999-10-28' && r.b.target === 10 && r.b.progress === 0, 'goal created; first roll one cadence from today');
    const g1 = r.b.id;
    r = await j('PUT', `${P}/goals/${g1}`, { cadence_days: 3 });
    ok(r.b.next_roll === '1999-10-24', 'changing the cadence reschedules the next roll');
    await j('PUT', `${P}/goals/${g1}`, { cadence_days: 7 });

    // turns
    ok((await j('POST', `${P}/turns`, { to: '1999-10-21' })).s === 400, 'a turn must move time forward');
    ok((await j('POST', `${P}/turns`, { to: '2001-01-01' })).s === 400, 'a turn covers at most a year');
    sess = { userId: 3, role: 'awakened' };
    ok((await j('POST', `${P}/turns`, { to: '1999-11-04' })).s === 403, 'player cannot advance time');
    sess = { userId: 2, role: 'awakened' };
    r = await j('POST', `${P}/turns`, { to: '1999-11-04' });
    ok(r.s === 201 && r.b.status === 'draft' && r.b.entries.length === 2 && r.b.entries[0].date === '1999-10-28', 'draft turn rolls the weekly goal twice');
    const tid = r.b.id, firstDice = JSON.stringify(r.b.entries.map(e => e.rolls[0].dice));
    ok(JSON.stringify((await j('GET', `${P}/turns/${tid}`)).b.entries.map(e => e.rolls[0].dice)) === firstDice, 'the draft keeps its dice between views');
    ok(typeof (await j('GET', `${P}/turns/${tid}`)).b.report_suggestion === 'string', 'draft comes with a suggested report');
    ok((await j('POST', `${P}/turns`, { to: '1999-11-10' })).s === 409, 'only one draft at a time');
    ok((await j('PUT', `${P}/calendar`, { now: '1999-11-01' })).s === 409, 'the date cannot move while a draft waits');
    ok((await j('PUT', `${P}/calendar`, { rules: { packs: ['moon'] } })).s === 200, '... but calendar settings can change');
    ok((await j('PATCH', `${P}/turns/${tid}/entries`, { key: 'nonsense', reroll: true })).s === 400, 'unknown entry refused');
    const ek1 = '' + g1 + '@1999-10-28', ek2 = '' + g1 + '@1999-11-04';
    const p1 = JSON.parse(db.prepare('SELECT params FROM setting_turns WHERE id = ?').get(tid).params).entries[ek1].seeds;
    r = await j('PATCH', `${P}/turns/${tid}/entries`, { key: ek1, reroll: true });
    const p2 = JSON.parse(db.prepare('SELECT params FROM setting_turns WHERE id = ?').get(tid).params).entries[ek1].seeds;
    ok(r.s === 200 && JSON.stringify(p1) !== JSON.stringify(p2), 're-roll replaces the dice');
    r = await j('PATCH', `${P}/turns/${tid}/entries`, { key: ek1, override: { successes: 4, botch: false } });
    ok(r.b.entries[0].successes === 4 && r.b.entries[0].progress_after === 4, 'override sets successes');
    r = await j('PATCH', `${P}/turns/${tid}/entries`, { key: ek2, override: { successes: 3 } });
    ok(r.b.entries[1].progress_before === 4 && r.b.entries[1].progress_after === 7, 'later rolls build on earlier ones');
    r = await j('PATCH', `${P}/turns/${tid}/entries`, { key: ek2, note: 'The regent calls in a favour.' });
    ok(r.b.entries[1].note === 'The regent calls in a favour.', 'notes kept');
    // Editing the goal while the draft is open is reflected at once
    await j('PUT', `${P}/goals/${g1}`, { target: 6 });
    r = await j('GET', `${P}/turns/${tid}`);
    ok(r.b.entries[1].progress_after === 6 && r.b.summary.goals[0].status === 'complete', 'the draft re-simulates from current goals');
    await j('PUT', `${P}/goals/${g1}`, { target: 10 });
    sess = { userId: 3, role: 'awakened' };
    ok((await j('POST', `${P}/turns/${tid}/commit`, {})).s === 403, 'player cannot commit');
    sess = { userId: 2, role: 'awakened' };
    r = await j('POST', `${P}/turns/${tid}/commit`, { report: 'Quiet fortnight.' });
    ok(r.s === 200 && r.b.status === 'committed' && r.b.report === 'Quiet fortnight.', 'commit');
    let gnow = db.prepare('SELECT * FROM setting_goals WHERE id = ?').get(g1);
    ok(gnow.progress === 7 && gnow.next_roll === '1999-11-11', 'commit writes progress and the next roll');
    ok(db.prepare('SELECT s.calendar_now FROM settings s JOIN chronicles c ON c.setting_id = s.id WHERE c.id = ?').get(c1).calendar_now === '1999-11-04', 'commit advances the calendar');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_rolls WHERE turn_id = ?').get(tid).n === 2, 'rolls logged');
    ok((await j('POST', `${P}/turns/${tid}/commit`, {})).s === 409, 'cannot commit twice');
    ok((await j('PATCH', `${P}/turns/${tid}/entries`, { key: ek1, reroll: true })).s === 409, 'committed turns are read-only');
    ok((await j('DELETE', `${P}/turns/${tid}`)).s === 409, 'committed turns cannot be discarded');
    r = await j('GET', P);
    ok(r.b.turns[0].id === tid && r.b.goals.some(g => g.id === g1), 'payload has goals and turn history');

    // A second turn, discarded, then another committed: only the latest undoes
    r = await j('POST', `${P}/turns`, { to: '1999-11-05' });
    ok((await j('DELETE', `${P}/turns/${r.b.id}`)).s === 200 && !db.prepare("SELECT 1 FROM setting_turns WHERE status = 'draft'").get(), 'discard a draft');
    const t2 = (await j('POST', `${P}/turns`, { to: '1999-11-11' })).b.id;
    await j('PATCH', `${P}/turns/${t2}/entries`, { key: '' + g1 + '@1999-11-11', override: { successes: 0, botch: true } });
    r = await j('POST', `${P}/turns/${t2}/commit`, {});
    ok(r.s === 200 && db.prepare('SELECT assets FROM setting_factions WHERE id = ?').get(trem).assets.includes('"mystique":3'), 'a committed botch costs the Asset dot');
    ok((await j('POST', `${P}/turns/${tid}/undo`, {})).s === 409, 'only the latest turn can be undone');
    r = await j('POST', `${P}/turns/${t2}/undo`, {});
    ok(r.s === 200 && r.b.calendar_now === '1999-11-04', 'undo the latest turn');
    ok(db.prepare('SELECT assets FROM setting_factions WHERE id = ?').get(trem).assets.includes('"mystique":4')
      && db.prepare('SELECT next_roll FROM setting_goals WHERE id = ?').get(g1).next_roll === '1999-11-11'
      && db.prepare('SELECT COUNT(*) n FROM setting_rolls WHERE turn_id = ?').get(t2).n === 0, 'undo restores the Asset, the schedule and the roll log');
    ok((await j('POST', `${P}/turns/${t2}/undo`, {})).s === 409, 'cannot undo twice');
    ok((await j('POST', `${P}/turns/${tid}/undo`, {})).s === 200 && db.prepare('SELECT progress FROM setting_goals WHERE id = ?').get(g1).progress === 0, 'then the turn before it can be undone too');

    // ── consequence tables (phase 4) ── today is back to 1999-10-21
    r = await j('GET', P);
    ok(Array.isArray(r.b.tables.custom) && r.b.tables.options.complications === 'third' && r.b.tables.options.windfalls === true, 'payload has custom tables and options');
    ok((await j('POST', `${P}/tables/entries`, { table: 'botch' })).s === 400, 'an entry needs text');
    r = await j('POST', `${P}/tables/entries`, { table: 'botch', text: '{rival} hears of {self}’s failure.', weight: 3, methods: ['ritual'],
      effects: [{ type: 'relation', n: -1 }, { type: 'standing', n: -1 }, { type: 'event', days: 2, title: 'Fallout for {self}' }, { type: 'spawn_goal', title: 'Punish {self}', asset: 'might', method: 'force' }, { type: 'bogus' }] });
    ok(r.s === 201 && r.b.effects.length === 4 && r.b.methods[0] === 'ritual', 'custom entry created, bad effects dropped');
    const ce = r.b.id;
    r = await j('PUT', `${P}/tables/entries/${ce}`, { weight: 5 });
    ok(r.b.weight === 5 && r.b.text.startsWith('{rival}'), 'custom entry updated in part');
    ok((await j('PUT', `${P}/tables/options`, { complications: 'always', windfalls: false })).b.complications === 'always', 'options saved');
    const T4 = require(path.join(root, 'public/js/setting-tables.js'));
    const did = T4.DEFAULTS[0].id;
    ok((await j('PUT', `${P}/tables/options`, { default_id: did, enabled: false })).b.disabled.includes(did), 'a default entry can be switched off');
    ok(!(await j('PUT', `${P}/tables/options`, { default_id: did, enabled: true })).b.disabled.includes(did), 'and on again');
    ok((await j('PUT', `${P}/tables/options`, { default_id: 'nope', enabled: false })).s === 400, 'unknown default refused');
    sess = { userId: 3, role: 'awakened' };
    ok((await j('POST', `${P}/tables/entries`, { table: 'botch', text: 'x' })).s === 403, 'player cannot edit tables');
    sess = { userId: 2, role: 'awakened' };

    const relBefore = db.prepare('SELECT value FROM setting_relations WHERE faction_a = ? AND faction_b = ?').get(Math.min(trem, cam), Math.max(trem, cam))?.value || 0;
    const standBefore = db.prepare('SELECT pc_standing FROM setting_factions WHERE id = ?').get(trem).pc_standing;
    const t3 = (await j('POST', `${P}/turns`, { to: '1999-10-28' })).b.id;
    const k3 = `${g1}@1999-10-28`;
    r = await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, override: { successes: 0, botch: true } });
    ok(r.b.entries[0].consequences.some(c => c.slot === 'botch'), 'a botch in a draft draws a consequence');
    ok((await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, draw: { slot: 'nonsense' } })).s === 400, 'unknown consequence slot refused');
    ok((await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, draw: { slot: 'botch', pick: 'c:99999' } })).s === 400, 'picking an entry not in play is refused');
    r = await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, draw: { slot: 'botch', pick: `c:${ce}` } });
    let cq = r.b.entries[0].consequences.find(c => c.slot === 'botch');
    ok(cq.entry_id === `c:${ce}` && cq.text === 'Camarilla hears of Clan Tremere’s failure.' && cq.effects.length === 4, 'the Storyteller picks an entry; the text names both sides');
    ok(/Botch: Camarilla hears/.test(r.b.report_suggestion), 'the report mentions the consequence');
    const keep = JSON.parse(db.prepare('SELECT params FROM setting_turns WHERE id = ?').get(t3).params).entries[k3].draws.botch;
    ok(Array.isArray(keep.r) && keep.pick === `c:${ce}`, 'the draft keeps its draw');
    r = await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, draw: { slot: 'botch', off: true } });
    ok(r.b.entries[0].consequences.find(c => c.slot === 'botch').effects.every(e => e.skipped === 'Ignored'), 'a consequence can be ignored');
    await j('PATCH', `${P}/turns/${t3}/entries`, { key: k3, draw: { slot: 'botch', off: false } });
    r = await j('POST', `${P}/turns/${t3}/commit`, {});
    ok(r.s === 200, 'commit a turn with consequences');
    const relAfter = db.prepare('SELECT value FROM setting_relations WHERE faction_a = ? AND faction_b = ?').get(Math.min(trem, cam), Math.max(trem, cam))?.value;
    ok(relAfter === Math.max(-3, relBefore - 1), 'commit shifts the relation');
    ok(db.prepare('SELECT pc_standing FROM setting_factions WHERE id = ?').get(trem).pc_standing === Math.max(-3, standBefore - 1), 'commit shifts standing with the players');
    const spawned = db.prepare("SELECT * FROM setting_goals WHERE title = 'Punish Clan Tremere'").get();
    ok(spawned && spawned.faction_id === cam && spawned.target_faction_id === trem && spawned.scope === 'minor' && spawned.next_roll === '1999-11-04', 'commit starts the rival’s counter-goal');
    ok(db.prepare("SELECT date FROM setting_events WHERE title = 'Fallout for Clan Tremere'").get()?.date === '1999-10-30', 'commit puts the follow-up on the calendar');
    ok(JSON.parse(db.prepare('SELECT detail FROM setting_rolls WHERE turn_id = ?').get(t3).detail).consequences.length >= 1, 'the roll log keeps the consequences');
    r = await j('POST', `${P}/turns/${t3}/undo`, {});
    ok(r.s === 200 && (db.prepare('SELECT value FROM setting_relations WHERE faction_a = ? AND faction_b = ?').get(Math.min(trem, cam), Math.max(trem, cam))?.value || 0) === relBefore
      && db.prepare('SELECT pc_standing FROM setting_factions WHERE id = ?').get(trem).pc_standing === standBefore
      && !db.prepare("SELECT 1 FROM setting_goals WHERE title = 'Punish Clan Tremere'").get()
      && !db.prepare("SELECT 1 FROM setting_events WHERE title = 'Fallout for Clan Tremere'").get(), 'undo reverses relations, standing, new goals and events');
    ok((await j('DELETE', `${P}/tables/entries/${ce}`)).s === 200 && !(await j('GET', P)).b.tables.custom.length, 'delete a custom entry');
    ok((await j('POST', `/api/chronicles/${c2}/setting/turns`, { to: '2000-01-01' })).s === 400, 'inactive chronicle cannot advance');
    await j('POST', `${P}/events`, { title: 'Moot', date: '1999-10-24', faction_id: trem });

    // deletes
    ok((await j('PUT', `${P}/relations`, { a: cam, b: trem, value: 0, note: '' })).s === 200
      && db.prepare('SELECT COUNT(*) n FROM setting_relations').get().n === 0, 'neutral relation with no note is cleared');
    await j('PUT', `${P}/relations`, { a: cam, b: trem, value: 1 });
    ok((await j('DELETE', `${P}/cast/${vale}`)).s === 200, 'delete cast');
    ok(db.prepare('SELECT leader_cast_id FROM setting_factions WHERE id = ?').get(cam).leader_cast_id === null, 'deleting the leader clears leader_cast_id');
    const k2 = (await j('POST', `${P}/cast`, { name: 'Sheriff', faction_id: cam })).b.id;
    ok((await j('DELETE', `${P}/factions/${cam}`)).s === 200, 'delete faction');
    ok(db.prepare('SELECT parent_id FROM setting_factions WHERE id = ?').get(trem).parent_id === null, 'child faction survives, unparented');
    ok(db.prepare('SELECT faction_id FROM setting_cast WHERE id = ?').get(k2).faction_id === null, 'cast survives, unattached');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_relations').get().n === 0, 'relations cascade with the faction');
    // The setting outlives the chronicle; deleting the setting takes everything in it
    const sid1 = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(c1).setting_id;
    db.prepare('DELETE FROM chronicles WHERE id = ?').run(c1);
    ok(db.prepare('SELECT COUNT(*) n FROM setting_cast WHERE setting_id = ?').get(sid1).n > 0, 'deleting the chronicle keeps its setting');
    db.prepare('DELETE FROM settings WHERE id = ?').run(sid1);
    ok(db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(sid1).n === 0
      && db.prepare('SELECT COUNT(*) n FROM setting_cast WHERE setting_id = ?').get(sid1).n === 0
      && db.prepare('SELECT COUNT(*) n FROM setting_events WHERE setting_id = ?').get(sid1).n === 0, 'deleting the setting deletes its factions, cast and events');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
