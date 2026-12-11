// Test for stories, chapters and scenes (STORIES-PLAN-2026-12-10, phase 1):
// past sessions wrapped in a first story; arcs, stories, chapters and scenes
// made and changed by the Storyteller; the setting cascade and its checks;
// links between scenes; players see only what's been played; sessions play
// chapters, which carry on when unfinished.
// Usage: node tools/stories-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const dbPath = path.join(root, 'server/db.js');
let db = require(dbPath);

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('out','o@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), outsider = uid('out');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(st).lastInsertRowid);
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id, calendar_now) VALUES (?, 'Chicago', ?, '1999-10-01')`).run(st, WID).lastInsertRowid);
const S2 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id) VALUES (?, 'Gary', ?)`).run(outsider, WID).lastInsertRowid);
const S3 = Number(db.prepare(`INSERT INTO settings (user_id, name) VALUES (?, 'Elsewhere')`).run(outsider).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, world_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?, ?)`).run(st, S1, WID).lastInsertRowid);
db.prepare(`INSERT INTO characters (user_id, name, chronicle_id) VALUES (?, 'Pat', ?)`).run(pl, C);
const bar = Number(db.prepare(`INSERT INTO setting_places (setting_id, name) VALUES (?, 'The Blue Note')`).run(S1).lastInsertRowid);
const lodin = Number(db.prepare(`INSERT INTO setting_cast (setting_id, name) VALUES (?, 'Lodin')`).run(S1).lastInsertRowid);
const thread = Number(db.prepare(`INSERT INTO setting_threads (setting_id, name) VALUES (?, 'Who set the fire?')`).run(S1).lastInsertRowid);
const mill = Number(db.prepare(`INSERT INTO setting_places (setting_id, name) VALUES (?, 'The Mill')`).run(S2).lastInsertRowid);

// ── Past sessions wrapped in a first story ──
for (const [n, t, st_] of [[1, 'Cold open', 'ended'], [2, '', 'ended']]) {
  db.prepare(`INSERT INTO chronicle_sessions (chronicle_id, number, title, status, ingame_start) VALUES (?, ?, ?, ?, '1999-09-03')`).run(C, n, t, st_);
}
db.prepare('UPDATE chronicles SET stories_ready = 0').run();
delete require.cache[require.resolve(dbPath)];
db = require(dbPath);
const st1 = db.prepare('SELECT * FROM stories WHERE chronicle_id = ?').all(C);
const ch1 = st1.length ? db.prepare('SELECT * FROM chapters WHERE story_id = ? ORDER BY sort').all(st1[0].id) : [];
ok(st1.length === 1 && st1[0].title === 'Night Shift' && st1[0].status === 'running', 'past sessions get a first story, named for the chronicle');
ok(ch1.map(c => c.title).join('|') === 'Cold open|Session 2' && ch1.every(c => c.status === 'played' && c.start_date === '1999-09-03'), 'one played chapter per session');
ok(db.prepare('SELECT COUNT(*) n FROM chapter_sessions').get().n === 2, 'each linked to its session');
db.prepare('DELETE FROM stories WHERE chronicle_id = ?').run(C);
delete require.cache[require.resolve(dbPath)];
db = require(dbPath);
ok(db.prepare('SELECT COUNT(*) n FROM stories').get().n === 0, 'and it happens once: deleting every story doesn’t bring it back');

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/stories.js')));
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const B = `/api/chronicles/${C}`;

    // ── Building ──
    as(st);
    let r = await j('POST', `${B}/arcs`, { title: 'The Burning Year', summary: 'Fire comes to Chicago.' });
    ok(r.s === 201 && r.b.arcs[0].title === 'The Burning Year' && r.b.arcs[0].summary === 'Fire comes to Chicago.', 'a story arc');
    const arc = r.b.id;
    r = await j('POST', `${B}/stories`, { title: 'The Day From Hell', arc_id: arc, summary: 'It starts on the subway.', notes: 'The Sabbat did it.' });
    ok(r.s === 201 && r.b.stories[0].arc_id === arc && r.b.stories[0].setting === S1 && r.b.stories[0].setting_name === 'Chicago', 'a story in it, in the primary setting');
    const story = r.b.id;
    r = await j('POST', `${B}/stories`, { title: 'Side trip', setting_id: S3 });
    ok(r.s === 400, 'a setting the chronicle can’t use is refused');
    r = await j('POST', `${B}/stories`, { title: 'Steel Town job', setting_id: S2 });
    ok(r.s === 201 && r.b.stories.find(s => s.id === r.b.id).setting === S2, 'one in another of the world’s settings is fine');
    const story2 = r.b.id;
    r = await j('POST', `${B}/stories/${story}/chapters`, { title: 'Chapter 1: Subway', start_date: '1999-10-01' });
    ok(r.s === 201, 'a chapter');
    const chap = r.b.id;
    const chapOf = b => b.stories.flatMap(s => s.chapters).find(c => c.id === chap);
    r = await j('POST', `${B}/chapters/${chap}/scenes`, { title: 'Grabby dude', place_id: bar, cast_ids: [lodin], thread_ids: [thread], at_date: '1999-10-01', at_time: '21:30', duration_min: 20, public_text: 'A man grabs at you.', notes: 'He’s a ghoul.' });
    ok(r.s === 201, 'a scene, with a place, an NPC and a thread');
    const sc1 = r.b.id;
    let sc = chapOf(r.b).scenes[0];
    ok(sc.place === 'The Blue Note' && sc.cast[0].name === 'Lodin' && sc.threads[0].name === 'Who set the fire?' && sc.at_time === '21:30' && sc.setting === S1, 'it shows their names, in the story’s setting');
    r = await j('POST', `${B}/chapters/${chap}/scenes`, { title: 'Bad', place_id: mill });
    ok(r.s === 400, 'a place from another setting is refused');
    r = await j('POST', `${B}/chapters/${chap}/scenes`, { title: 'The Mill', setting_id: S2, place_id: mill, after: sc1 });
    ok(r.s === 201 && chapOf(r.b).scenes.find(x => x.id === r.b.id).setting_name === 'Gary', 'a scene can move to another setting');
    const sc2 = r.b.id;
    ok(chapOf(r.b).links.some(l => l.from === sc1 && l.to === sc2), 'added after a scene, it links on from it');
    r = await j('POST', `${B}/chapters/${chap}/scenes`, { title: 'Bad time', at_time: '25:00' });
    ok(r.s === 400, 'a time that isn’t one is refused');
    // The cascade: a chapter in Gary; its scenes start there
    r = await j('POST', `${B}/stories/${story}/chapters`, { title: 'Chapter 2: Road trip', setting_id: S2 });
    const chap2 = r.b.id;
    r = await j('POST', `${B}/chapters/${chap2}/scenes`, { title: 'Arrival', place_id: mill });
    ok(r.s === 201 && r.b.stories.flatMap(s => s.chapters).find(c => c.id === chap2).scenes[0].setting === S2, 'a chapter’s setting is where its scenes start');
    r = await j('PUT', `${B}/stories/${story}`, { setting_id: S2 });
    ok(r.b.stories.find(s => s.id === story).chapters.find(c => c.id === chap).setting === S2, 'changing the story’s setting carries down to chapters that don’t set their own');
    await j('PUT', `${B}/stories/${story}`, { setting_id: null });

    // Decision points and branches
    r = await j('POST', `${B}/chapters/${chap}/scenes`, { title: 'Chase him?', kind: 'decision' });
    const dec = r.b.id;
    r = await j('POST', `${B}/chapters/${chap}/links`, { from: dec, to: sc2, label: 'They chase him' });
    ok(r.s === 201 && chapOf(r.b).links.find(l => l.from === dec).label === 'They chase him', 'a decision’s branch has a label');
    r = await j('POST', `${B}/chapters/${chap}/links`, { from: dec, to: dec });
    ok(r.s === 400, 'a scene can’t lead to itself');
    r = await j('PUT', `${B}/scenes/${sc1}`, { status: 'played', x: 120, y: 40 });
    ok(chapOf(r.b).scenes.find(x => x.id === sc1).status === 'played' && chapOf(r.b).scenes.find(x => x.id === sc1).x === 120, 'a scene is marked played, and keeps its place on the outline');
    r = await j('DELETE', `${B}/scenes/${dec}`);
    ok(!chapOf(r.b).links.some(l => l.from === dec), 'deleting a scene takes its links');

    // ── Players ──
    as(pl);
    r = await j('GET', `${B}/stories`);
    ok(r.s === 200 && r.b.role === 'player' && r.b.stories.length === 0, 'players see nothing before anything is played');
    r = await j('POST', `${B}/stories`, { title: 'Mine' });
    ok(r.s === 403, 'and can’t change the stories');
    as(outsider); r = await j('GET', `${B}/stories`);
    ok(r.s === 403, 'outsiders see nothing');

    // ── Sessions play chapters ──
    as(st);
    r = await j('POST', `${B}/sessions`, { chapter_id: chap });
    ok(r.s === 201 && r.b.chapter?.id === chap, 'a session plays the chapter asked for');
    const sess1 = r.b.id;
    r = await j('GET', `${B}/stories`);
    ok(chapOf(r.b).status === 'playing' && r.b.stories.find(s => s.id === story).status === 'running' && r.b.arcs[0].status === 'running', 'the chapter is playing; its story and arc are running');
    as(pl); r = await j('GET', `${B}/stories`);
    const pch = r.b.stories[0]?.chapters[0];
    ok(r.b.arcs[0]?.title === 'The Burning Year' && r.b.stories[0]?.title === 'The Day From Hell' && pch?.title === 'Chapter 1: Subway', 'players now see the arc, story and chapter');
    ok(pch.scenes.length === 1 && pch.scenes[0].public_text === 'A man grabs at you.' && !JSON.stringify(r.b).includes('ghoul') && !JSON.stringify(r.b).includes('Sabbat'), 'and the played scene only, without Storyteller notes');
    ok(!r.b.stories.some(s => s.id === story2), 'not stories that haven’t started');
    as(st);
    r = await j('POST', `${B}/sessions/${sess1}/end`, { chapter_finished: false });
    ok(r.s === 200, 'the session ends with the chapter unfinished');
    r = await j('POST', `${B}/sessions`, {});
    ok(r.b.chapter?.id === chap, 'the next session carries on with it');
    const sess2 = r.b.id;
    await j('POST', `${B}/sessions/${sess2}/end`, {});
    r = await j('GET', `${B}/stories`);
    ok(chapOf(r.b).status === 'played' && chapOf(r.b).sessions.map(s => s.number).join() === '3,4', 'then it is played, over two sessions');
    r = await j('POST', `${B}/sessions`, {});
    ok(r.b.chapter?.id === chap2, 'the next session picks the next chapter waiting');
    await j('POST', `${B}/sessions/${r.b.id}/end`, {});
    r = await j('POST', `${B}/sessions`, { new_chapter: { story_id: story, title: 'Chapter 3: Hell' } });
    ok(r.b.chapter?.title === 'Chapter 3: Hell', 'or a new chapter, made on the spot');
    r = await j('GET', `${B}/sessions`);
    ok(r.b[0].chapter?.title === 'Chapter 3: Hell' && r.b[0].chapter.story === 'The Day From Hell', 'sessions list their chapter');

    // A new chronicle with no stories: its first session makes one
    const C2 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active) VALUES (?, 'Fresh', 'FRESHH', 1)`).run(st).lastInsertRowid);
    r = await j('POST', `/api/chronicles/${C2}/sessions`, {});
    ok(r.s === 201 && r.b.chapter?.story === 'Fresh' && r.b.chapter.title === 'Chapter 1', 'a chronicle with no stories gets a first story and chapter');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
