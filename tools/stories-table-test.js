// Test for stories at the table (STORIES-PLAN-2026-12-10, phase 3): playing a
// scene in a session marks it played and current, adds a scene marker, brings
// its place, NPCs and threads into play (in the chronicle's own setting
// only), and dates a session with none; following a branch marks it taken;
// the world timeline shows stories and played scenes, to whom it should.
// Usage: node tools/stories-table-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-table-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id) VALUES (?, 'Chicago', ?)`).run(st, WID).lastInsertRowid);
const S2 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id) VALUES (?, 'Gary', ?)`).run(st, WID).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?, ?)`).run(st, S1, WID).lastInsertRowid);
db.prepare(`INSERT INTO characters (user_id, name, chronicle_id) VALUES (?, 'Pat', ?)`).run(pl, C);
const bar = Number(db.prepare(`INSERT INTO setting_places (setting_id, name) VALUES (?, 'The Blue Note')`).run(S1).lastInsertRowid);
const lodin = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name) VALUES (?, 'Lodin')`).run(S1).lastInsertRowid);
const thread = Number(db.prepare(`INSERT INTO setting_threads (setting_id, name) VALUES (?, 'Who set the fire?')`).run(S1).lastInsertRowid);
const mill = Number(db.prepare(`INSERT INTO setting_places (setting_id, name) VALUES (?, 'The Mill')`).run(S2).lastInsertRowid);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/stories.js')));
const as = id => { sess = { userId: id, role: 'user' }; };
const Timeline = require(path.join(root, 'server/timeline.js'));

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const B = `/api/chronicles/${C}`;
    as(st);
    let r = await j('POST', `${B}/stories`, { title: 'The Day From Hell', summary: 'It starts on the subway.' });
    const story = r.b.id;
    r = await j('POST', `${B}/stories/${story}/chapters`, { title: 'Chapter 1', start_date: '1999-10-01' });
    const chap = r.b.id;
    const scene = async b => (await j('POST', `${B}/chapters/${chap}/scenes`, b)).b.id;
    const A = await scene({ title: 'Grabby dude', at_date: '1999-10-01', at_time: '21:30', place_id: bar, cast_ids: [lodin], thread_ids: [thread], public_text: 'A man grabs at you.', notes: 'He is a ghoul.' });
    const D = await scene({ title: 'Chase him?', kind: 'decision', at_date: '1999-10-01', at_time: '21:50', after: A });
    const Bs = await scene({ title: 'The chase', at_date: '1999-10-01', at_time: '22:00' });
    const E = await scene({ title: 'The Chantry burns', at_date: '1999-10-02', at_time: '01:00' });
    const F = await scene({ title: 'Out to Gary', setting_id: S2, place_id: mill, at_date: '1999-10-03' });
    r = await j('POST', `${B}/chapters/${chap}/links`, { from: D, to: Bs, label: 'They chase him' });
    r = await j('POST', `${B}/chapters/${chap}/links`, { from: D, to: E, label: 'They let him go' });
    const linkOf = (t, from, to) => t.stories[0].chapters[0].links.find(l => l.from === from && l.to === to);
    const toBs = linkOf(r.b, D, Bs).id, toE = linkOf(r.b, D, E).id;
    // A story still to come, with a date
    r = await j('POST', `${B}/stories`, { title: 'Later on' });
    await j('POST', `${B}/stories/${r.b.id}/chapters`, { title: 'Someday', start_date: '1999-12-01' });

    r = await j('POST', `${B}/sessions`, { chapter_id: chap });
    const sid = r.b.id;
    ok(r.s === 201 && !r.b.ingame_start, 'a session starts, with no in-game date (the setting has no calendar)');

    // ── Playing a scene ──
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: A });
    const sc = (t, id) => t.stories.flatMap(s => s.chapters).flatMap(c => c.scenes).find(x => x.id === id);
    ok(r.s === 200 && r.b.session.scene_id === A && sc(r.b.stories, A).status === 'played' && sc(r.b.stories, A).session_id === sid, 'playing a scene: it is current and played, in this session');
    ok(r.b.notes.some(n => n.kind === 'scene' && n.title === 'Grabby dude'), 'a scene marker goes in the notes');
    const inPlay = new Set(r.b.nodes.map(n => `${n.kind}:${n.id}`));
    ok(r.b.in_play === 3 && inPlay.has(`place:${bar}`) && inPlay.has(`cast:${lodin}`) && inPlay.has(`thread:${thread}`), 'its place, NPC and thread come into play');
    ok(r.b.session.ingame_start === '1999-10-01', 'the session takes the scene’s date');
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: A });
    ok(r.b.in_play === 0 && r.b.nodes.length === 3, 'playing it again brings nothing in twice');

    // ── Branches ──
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: Bs, link_id: toE });
    ok(r.s === 400, 'a branch must lead to the scene played');
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: Bs, link_id: toBs });
    ok(r.s === 200 && linkOf(r.b.stories, D, Bs).chosen && !linkOf(r.b.stories, D, E).chosen, 'following a branch marks it taken, and only it');
    ok(sc(r.b.stories, D).status === 'played' && sc(r.b.stories, Bs).status === 'played' && sc(r.b.stories, E).status === 'sketch', 'the decision point is played too; the branch not taken is not');

    // ── Another setting ──
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: F });
    ok(r.s === 200 && r.b.in_play === 0 && r.b.elsewhere === true && !r.b.nodes.some(n => n.kind === 'place' && n.id === mill), 'a scene in another setting brings nothing into this one’s play');

    // ── Players and the timeline ──
    as(pl); r = await j('GET', `${B}/stories`);
    const pScenes = r.b.stories[0].chapters[0].scenes.map(s => s.title);
    ok(pScenes.includes('Grabby dude') && pScenes.includes('Chase him?') && !pScenes.includes('The Chantry burns'), 'players read the scenes played, not the branch not taken');
    const tp = Timeline.build(WID, 'participant');
    const ev = id => tp.events.find(e => e.id === id);
    ok(ev(`scene:${A}`)?.summary === 'A man grabs at you.' && ev(`scene:${A}`).lane === `s:${S1}` && ev(`scene:${A}`).date === '1999-10-01', 'the timeline: a played scene, with what the players learned, on its setting’s line');
    ok(ev(`scene:${F}`)?.lane === `s:${S2}`, 'a scene in another setting goes on that setting’s line');
    ok(!ev(`scene:${E}`) && !JSON.stringify(tp.events).includes('ghoul'), 'not the scene not played, nor Storyteller notes');
    const sEv = ev(`story:${story}`);
    ok(sEv && sEv.date === '1999-10-01' && sEv.end === '1999-10-03' && sEv.kind === 'story', 'the story, spanning what has been played');
    ok(!tp.events.some(e => e.title === 'Later on'), 'players don’t see stories still to come');
    const to = Timeline.build(WID, 'owner');
    const later = to.events.find(e => e.title === 'Later on');
    ok(later && later.hidden && later.date === '1999-12-01', 'approvers do, marked for Storytellers only');
    const away = Timeline.elsewhere(WID, S1, '1999-09-30', '1999-10-05');
    ok(!away.some(e => e.kind === 'scene') && away.some(e => e.id === `story:${story}`) === false, 'advancing the day lists other lines’ events, not single scenes');

    // ── Ending ──
    as(st);
    await j('POST', `${B}/sessions/${sid}/end`, {});
    r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: E });
    ok(r.s === 400, 'an ended session plays no more scenes');
    as(pl); r = await j('POST', `${B}/sessions/${sid}/play`, { scene_id: E });
    ok(r.s === 403 || r.s === 404, 'players can’t play scenes');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
