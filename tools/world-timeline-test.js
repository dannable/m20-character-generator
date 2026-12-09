// Test for the world timeline (TIMELINE-PLAN-2026-12-08): in-game dates;
// Event entries with dates and lines; automatic events (chronicles, sessions,
// deaths dated by trigger, goals, calendar events); who sees what; entries
// tied to what automatic events concern; editors propose events; the turn
// review lists what happened elsewhere in the world in its days.
// Usage: node tools/world-timeline-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'world-timeline-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const W = require(path.join(root, 'server/wiki.js'));

// ── Dates ──
ok(W.cleanDate('1692') === '1692' && W.cleanDate('1692-3') === '1692-03' && W.cleanDate('1999-10-31') === '1999-10-31', 'dates tidy to YYYY, YYYY-MM, YYYY-MM-DD');
ok(W.cleanDate('-44-03-15') === '-0044-03-15' && W.cleanDate('1999-02-29') === '' && W.cleanDate('2000-02-29') === '2000-02-29' && W.cleanDate('soon') === '', 'before the common era, leap years, nonsense');
ok(W.dayNumber(1970, 1, 1) === 0 && W.dayNumber(2000, 3, 1) - W.dayNumber(2000, 2, 28) === 2, 'day numbers count days');
const yr = W.dateRange('1999'), mo = W.dateRange('1999-02');
ok(yr[1] - yr[0] === 364 && mo[1] - mo[0] === 27, 'a year and a month cover their days');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('st2','t@x.co','x','user'),('edi','e@x.co','x','user'),('par','p@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), st2 = uid('st2'), edi = uid('edi'), par = uid('par');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
for (const [u, r] of [[st, 'owner'], [st2, 'approver'], [edi, 'editor'], [par, 'participant']]) db.prepare('INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, ?, ?)').run(WID, u, r, 'test');
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name, year, world_id, calendar_now, calendar_start) VALUES (?, 'Chicago', '1999', ?, '1999-10-01', '1999-09-01')`).run(st, WID).lastInsertRowid);
const S2 = Number(db.prepare(`INSERT INTO settings (user_id, name, year, world_id, calendar_now, calendar_start) VALUES (?, 'Gary', '1999', ?, '1999-12-01', '1999-11-01')`).run(st2, WID).lastInsertRowid);
const C1 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?, ?)`).run(st, S1, WID).lastInsertRowid);
const C2 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Steel Town', 'STEELT', 1, ?, ?)`).run(st2, S2, WID).lastInsertRowid);
db.prepare(`INSERT INTO chronicle_sessions (chronicle_id, number, title, status, ingame_start, ingame_end) VALUES (?, 1, 'Cold open', 'ended', '1999-09-03', '1999-09-04')`).run(C1);
const fac = Number(db.prepare(`INSERT INTO setting_factions (setting_id, name) VALUES (?, 'Camarilla')`).run(S1).lastInsertRowid);
const lodin = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name, role, faction_id) VALUES (?, 'Lodin', 'Prince', ?)`).run(S1, fac).lastInsertRowid);
const ghost = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name) VALUES (?, 'Unknown Ghoul')`).run(S1).lastInsertRowid);
const goal = Number(db.prepare(`INSERT INTO setting_goals (setting_id, faction_id, title, public_text) VALUES (?, ?, 'Take the docks', 'The docks change hands.')`).run(S1, fac).lastInsertRowid);
const sev = Number(db.prepare(`INSERT INTO setting_events (setting_id, date, title, body, public_text) VALUES (?, '1999-10-15', 'The Elysium burns', 'Arson by the Sabbat.', 'A fire downtown.')`).run(S1).lastInsertRowid);
db.prepare(`INSERT INTO setting_events (setting_id, date, title, repeat) VALUES (?, '1999-01-01', 'Monthly court', 'monthly')`).run(S1);
// Gary: an event in its own (later) days
db.prepare(`INSERT INTO setting_events (setting_id, date, title) VALUES (?, '1999-10-10', 'Mill closes')`).run(S2);
const pc = Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id) VALUES (?, 'Pat', ?)`).run(par, C1).lastInsertRowid);

// Deaths through the triggers, dated by the setting's today
db.prepare(`UPDATE setting_cast SET status = 'dead' WHERE id IN (?, ?)`).run(lodin, ghost);
ok(db.prepare('SELECT died_on FROM setting_cast WHERE id = ?').get(lodin).died_on === '1999-10-01', 'an NPC set to dead takes the setting’s date');
db.prepare(`UPDATE characters SET health_dead = 1 WHERE id = ?`).run(pc);
ok(db.prepare('SELECT died_on FROM characters WHERE id = ?').get(pc).died_on === '1999-10-01', 'so does a character sheet marked dead');
db.prepare(`UPDATE setting_cast SET status = 'active' WHERE id = ?`).run(ghost);
ok(db.prepare('SELECT died_on FROM setting_cast WHERE id = ?').get(ghost).died_on === '', 'bringing someone back clears it');
db.prepare(`UPDATE setting_goals SET status = 'complete', completed_on = '1999-09-20' WHERE id = ?`).run(goal);
db.prepare(`INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id) VALUES (?, 'goal', ?, NULL)`).run(S1, goal);

const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
const LS = require(path.join(root, 'server/routes/living-settings.js'));
app.use('/api/living-settings', LS.settingsRouter);
app.use('/api/wiki', require(path.join(root, 'server/routes/wiki.js')));
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const T = `/api/wiki/${WID}/timeline`;

    // ── Entries ──
    as(st);
    let r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'The Great Chicago Fire', summary: 'Mrs O’Leary’s cow.', when: { date: '1871-10-08', end: '1871-10-10' } } });
    ok(r.s === 200 && r.b.applied, 'an owner adds an Event entry');
    const fire = r.b.id;
    r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'Lodin’s secret pact', when: { date: '1999-09', sid: S1 } }, hidden: true });
    const pact = r.b.id;
    r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'Bad', when: { date: '1999-13-01' } } });
    ok(r.s === 400, 'a date that is no date is refused');
    r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'Backwards', when: { date: '1999-10-01', end: '1999-09-01' } } });
    ok(r.s === 400, 'so is an end before the start');
    r = await j('GET', `/api/wiki/${WID}/entry/${encodeURIComponent(fire)}`);
    ok(r.b.when?.date === '1871-10-08', 'the entry keeps its date');
    // A person entry about Lodin, tied to him
    r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'person', title: 'Lodin', summary: 'Prince of Chicago.', subject: `cast:${S1}:${lodin}` } });
    const lodinPage = r.b.id;

    r = await j('GET', T);
    ok(r.s === 200, 'the owner reads the timeline');
    const ev = id => r.b.events.find(e => e.id === id);
    const lanes = r.b.lanes.map(l => l.id);
    ok(lanes[0] === 'world' && lanes.includes(`s:${S1}`) && lanes.includes(`s:${S2}`), 'lines: the world, then each setting');
    ok(r.b.lanes.find(l => l.id === `s:${S1}`).now === '1999-10-01' && r.b.lanes.find(l => l.id === `s:${S2}`).now === '1999-12-01', 'each setting keeps its own today');
    ok(ev(`p:${fire}`)?.lane === 'world' && ev(`p:${fire}`).end === '1871-10-10', 'a world-wide Event sits on the world line');
    ok(ev(`p:${pact}`)?.lane === `s:${S1}` && ev(`p:${pact}`).hidden, 'an Event with a setting sits on its line');
    ok(ev(`chron:${C1}:begin`)?.date === '1999-09-03', 'a chronicle begins with its first session');
    ok(ev(`chron:${C2}:begin`)?.date === '1999-11-01', 'or its setting’s start');
    ok(ev(`sess:${C1}:1`)?.end === '1999-09-04' && /Cold open/.test(ev(`sess:${C1}:1`).title), 'sessions, with their days');
    ok(ev(`cast:${lodin}:death`)?.date === '1999-10-01' && ev(`cast:${lodin}:death`).page === lodinPage, 'an NPC’s death, opening his entry');
    ok(ev(`char:${pc}:death`)?.kind === 'death', 'a player character’s death');
    ok(ev(`goal:${goal}`)?.title === 'Camarilla achieves: Take the docks' && ev(`goal:${goal}`).faction === 'Camarilla', 'a goal achieved');
    ok(ev(`sev:${sev}`)?.summary === 'Arson by the Sabbat.', 'a calendar event, with Storyteller notes for Storytellers');
    ok(!r.b.events.some(e => e.title === 'Monthly court'), 'repeating calendar events stay in the calendar');
    ok(r.b.factions.includes('Camarilla'), 'factions to filter by');
    const fromIdx = r.b.events.findIndex(e => e.id === `p:${fire}`);
    ok(fromIdx === 0, 'in date order');

    // ── Participants ──
    as(par); r = await j('GET', T);
    const ids = r.b.events.map(e => e.id);
    ok(ids.includes(`p:${fire}`) && !ids.includes(`p:${pact}`), 'participants see public entries, not hidden ones');
    ok(!ids.includes(`cast:${lodin}:death`) && !ids.includes(`sev:${sev}`), 'nor deaths or calendar events nobody was told about');
    ok(ids.includes(`goal:${goal}`) && ids.includes(`char:${pc}:death`) && ids.includes(`chron:${C1}:begin`), 'but revealed goals, player deaths and chronicles');
    ok(r.b.events.find(e => e.id === `goal:${goal}`).summary === 'The docks change hands.', 'with what players know of them');
    db.prepare(`INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id) VALUES (?, 'event', ?, ?), (?, 'cast', ?, ?)`).run(S1, sev, pc, S1, lodin, pc);
    r = await j('GET', T);
    const sevP = r.b.events.find(e => e.id === `sev:${sev}`);
    ok(sevP && sevP.summary === 'A fire downtown.' && r.b.events.some(e => e.id === `cast:${lodin}:death`), 'once revealed they show, with the public text only');
    ok(!r.b.events.some(e => !e.date), 'no undated events for players');

    // ── Editors propose events ──
    as(edi);
    r = await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'The Blue Note opens', when: { date: '1999-10-20', sid: S1 } } });
    ok(r.s === 200 && !r.b.applied, 'an editor proposes an event');
    const prop = r.b.proposal;
    r = await j('GET', T);
    ok(!r.b.events.some(e => e.title === 'The Blue Note opens'), 'which waits');
    as(st2); r = await j('POST', `/api/wiki/${WID}/proposals/${prop}/approve`, {});
    ok(r.s === 200, 'an approver approves it');
    r = await j('GET', T);
    ok(r.b.events.find(e => e.title === 'The Blue Note opens')?.lane === `s:${S1}`, 'and it is on the timeline');

    // ── Undated deaths, for Storytellers ──
    db.prepare(`INSERT INTO setting_cast (setting_id, name, status, died_on) VALUES (?, 'Old Ghost', 'dead', '')`).run(S1);
    db.prepare(`UPDATE setting_cast SET died_on = '' WHERE name = 'Old Ghost'`).run();
    r = await j('GET', T);
    ok(r.b.events.some(e => e.title === 'Old Ghost dies' && !e.date), 'deaths without a date are listed for Storytellers');

    // ── Advancing days ──
    as(st);
    r = await j('POST', `/api/living-settings/${S1}/setting/turns`, { to: '1999-10-25' });
    ok(r.s === 201, 'Chicago drafts a turn to 25 October');
    r = await j('GET', `/api/living-settings/${S1}/setting/turns/${r.b.id}`);
    const we = r.b.world_events || [];
    ok(we.some(e => e.title === 'Mill closes' && e.line === 'Gary'), 'the turn shows what happened in Gary in those days');
    ok(!we.some(e => e.lane === `s:${S1}`), 'not Chicago’s own events');
    ok(!we.some(e => e.title === 'The Great Chicago Fire'), 'nor anything outside the window');
    await j('POST', `/api/wiki/${WID}/pages`, { content: { type: 'event', title: 'Eclipse', when: { date: '1999-10-12' } } });
    const draft = db.prepare(`SELECT id FROM setting_turns WHERE setting_id = ? AND status = 'draft'`).get(S1).id;
    r = await j('GET', `/api/living-settings/${S1}/setting/turns/${draft}`);
    ok(r.b.world_events.some(e => e.title === 'Eclipse' && e.lane === 'world'), 'and world-wide events');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
