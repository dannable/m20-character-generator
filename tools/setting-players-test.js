// Server test for the living setting, phase 5: reveals, the player view
// (allow-listed), ties, downtime actions, projects, and their part in turns.
// Usage: node tools/setting-players-test.js <app dir>
const Module = require('module'); const path = require('path'); const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
process.env.DB_PATH = ':memory:'; process.env.DATA_DIR = require('os').tmpdir() + '/setting-players-' + Date.now();
require('fs').mkdirSync(process.env.DATA_DIR, { recursive: true });
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('adm','a@x.co','x','admin'),('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('bob','b@x.co','x','awakened'),('out','o@x.co','x','awakened')`).run();
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active,calendar_now,rules) VALUES (2,'Chicago','AAAAA',1,'1999-10-12','{"bgWeb":"off"}')`).run().lastInsertRowid);
const mk = (uid, name, o = {}) => Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc,wits,manipulation,backgrounds,talents)
  VALUES (?,?,?,?,?,?,?,?,?)`).run(uid, name, 'awakened', c1, o.npc || 0, 3, 4, JSON.stringify(o.bg || {}), '{"subterfuge":3}').lastInsertRowid);
const mira = mk(3, 'Mira', { bg: { contacts: 3, allies: 1, avatar: 2 } }), bert = mk(4, 'Bert', { bg: { contacts: 1 } }), npc = mk(2, 'Prince', { npc: 1 });

const app = express(); app.use(express.json());
let sess = { userId: 2, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const ST = { userId: 2, role: 'awakened' }, MIRA = { userId: 3, role: 'awakened' }, BOB = { userId: 4, role: 'awakened' }, OUT = { userId: 5, role: 'awakened' };

const srv = app.listen(0, async () => {
  try {
    const base = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${c1}/setting`, PL = `${P}/player`;

    // ── The Storyteller builds a little setting ──
    sess = ST;
    const cam = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', tier: 3, public_text: 'The court of the Prince.', notes: 'SECRET: the Prince is a Malkavian.', description: 'ST description' })).b.id;
    const sab = (await j('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire', tier: 2, public_text: 'Monsters.', notes: 'SECRET sabbat' })).b.id;
    const rosa = (await j('POST', `${P}/cast`, { name: 'Rosa', role: 'Reporter', faction_id: sab, public_text: 'Writes for the Herald.', notes: 'SECRET: a ghoul', stats: 'Str 2' })).b.id;
    const g1 = (await j('POST', `${P}/goals`, { title: 'Seize the docks', faction_id: cam, public_text: 'Something is happening at the docks.', description: 'SECRET plan', scope: 'minor' })).b.id;
    const g2 = (await j('POST', `${P}/goals`, { title: 'Hidden scheme', faction_id: sab, public_text: 'Whispers', scope: 'minor' })).b.id;
    const ev = (await j('POST', `${P}/events`, { title: 'Elysium', date: '1999-10-20', public_text: 'All are welcome.', body: 'SECRET body' })).b.id;

    // ── Permissions ──
    sess = OUT;
    ok((await j('GET', PL)).s === 403, 'someone outside the chronicle cannot see the player view');
    sess = MIRA;
    ok((await j('GET', P)).s === 403, 'a player cannot read the Storyteller’s setting');
    ok((await j('PUT', `${P}/reveals`, { kind: 'faction', id: cam, everyone: 1 })).s === 403, 'a player cannot reveal things');
    let r = await j('GET', PL);
    ok(r.s === 200 && r.b.character.id === mira && r.b.factions.length === 0 && r.b.goals.length === 0 && r.b.events.length === 0, 'a player sees nothing until it is revealed');
    ok((await j('GET', `${PL}?character_id=${bert}`)).s === 404, 'a player cannot open someone else’s character');
    ok((await j('GET', `${PL}?character_id=${npc}`)).s === 404, 'NPC sheets have no player view');

    // ── Reveals ──
    sess = ST;
    ok((await j('PUT', `${P}/reveals`, { kind: 'faction', id: 99999, everyone: 1 })).s === 404, 'reveal: unknown entity 404');
    ok((await j('PUT', `${P}/reveals`, { kind: 'faction', id: cam, characters: { [npc]: 1 } })).s === 400, 'reveal only to player characters');
    r = await j('PUT', `${P}/reveals`, { kind: 'faction', id: cam, everyone: 3 });
    ok(r.s === 200 && r.b.length === 1 && r.b[0].stage === 1 && r.b[0].character_id === null, 'reveal a faction to everyone (non-goals cap at stage 1)');
    await j('PUT', `${P}/reveals`, { kind: 'cast', id: rosa, characters: { [mira]: 1 } });
    await j('PUT', `${P}/reveals`, { kind: 'goal', id: g1, everyone: 1, characters: { [mira]: 3 } });
    await j('PUT', `${P}/reveals`, { kind: 'event', id: ev, everyone: 1 });
    ok((await j('GET', P)).b.players.reveals.length === 5, 'the Storyteller’s payload lists reveals');

    sess = MIRA;
    r = await j('GET', PL);
    const f0 = r.b.factions[0];
    ok(r.b.factions.length === 1 && JSON.stringify(Object.keys(f0).sort()) === JSON.stringify(['id', 'kind', 'line', 'name', 'public_text', 'standing']), 'a revealed faction carries only the allowed fields');
    ok(!JSON.stringify(r.b).includes('SECRET'), 'no Storyteller notes, descriptions or stats reach the player');
    const k0 = r.b.cast[0];
    ok(r.b.cast.length === 1 && k0.faction_id === null && JSON.stringify(Object.keys(k0).sort()) === JSON.stringify(['faction_id', 'id', 'name', 'public_text', 'role']), 'a revealed NPC; their hidden faction is not named');
    const gg = r.b.goals[0];
    ok(gg.stage === 'tracked' && gg.title === 'Seize the docks' && gg.progress === 0 && gg.target === 5 && gg.faction_id === cam, 'a character-specific reveal beats the general one (tracked)');
    ok(r.b.events.length === 1 && r.b.events[0].public_text === 'All are welcome.' && !('body' in r.b.events[0]), 'revealed events show their public text only');
    ok(r.b.calendar.now === '1999-10-12' && r.b.traits.some(t => t.key === 'bg.contacts') && r.b.backgrounds.contacts === 3 && !('avatar' in r.b.backgrounds), 'calendar, traits and tie-able Backgrounds');
    sess = BOB;
    r = await j('GET', PL);
    ok(r.b.cast.length === 0 && r.b.goals[0].stage === 'rumour' && !('title' in r.b.goals[0]) && r.b.goals[0].text === 'Something is happening at the docks.', 'another player sees only what was revealed to them: a rumour has no title');

    // ── Ties ──
    sess = MIRA;
    ok((await j('POST', `${PL}/ties`, { character_id: bert, background: 'contacts', dots: 1 })).s === 403, 'cannot tie someone else’s Backgrounds');
    ok((await j('POST', `${PL}/ties`, { character_id: mira, background: 'avatar', dots: 1 })).s === 400, 'Avatar cannot be tied');
    ok((await j('POST', `${PL}/ties`, { character_id: mira, background: 'contacts', dots: 4 })).s === 400, 'cannot tie more dots than the rating');
    ok((await j('POST', `${PL}/ties`, { character_id: mira, background: 'contacts', dots: 1, faction_id: sab })).s === 400, 'cannot tie to a faction you do not know');
    r = await j('POST', `${PL}/ties`, { character_id: mira, background: 'contacts', dots: 2, faction_id: cam, note: 'Two ghouls at court' });
    ok(r.s === 201 && r.b.dots === 2 && r.b.faction_id === cam, 'tie 2 dots of Contacts to the Camarilla');
    const tie1 = r.b.id;
    r = await j('POST', `${PL}/ties`, { character_id: mira, background: 'contacts', dots: 1, cast_id: rosa });
    ok(r.s === 201, 'tie the third dot to Rosa');
    const tie2 = r.b.id;
    ok((await j('POST', `${PL}/ties`, { character_id: mira, background: 'contacts', dots: 1 })).s === 400, 'all dots of Contacts are tied');
    ok((await j('PUT', `${PL}/ties/${tie1}`, { dots: 3 })).s === 400, 'changing dots respects the rating');
    r = await j('PUT', `${PL}/ties/${tie2}`, { faction_id: cam });
    ok(r.s === 200 && r.b.faction_id === cam && r.b.cast_id === null, 'retarget a tie');
    ok((await j('PUT', `${PL}/ties/${tie2}`, { threatened: 1 })).b.threatened === false, 'players cannot set a threat themselves');
    sess = BOB;
    ok((await j('PUT', `${PL}/ties/${tie1}`, { note: 'mine now' })).s === 403, 'another player cannot edit the tie');
    sess = MIRA;
    ok((await j('DELETE', `${PL}/ties/${tie2}`)).s === 200, 'delete a tie');

    // ── Projects ──
    r = await j('POST', `${PL}/projects`, { character_id: mira, title: 'Ring of Warding', kind: 'wonder', traits: ['attr.wits', 'abil.subterfuge'], target: 99 });
    ok(r.s === 201 && r.b.all_or_nothing && r.b.target === 10, 'a player starts a Wonder: all or nothing, the Storyteller sets the target');
    const proj = r.b.id;
    ok((await j('POST', `${PL}/projects`, { character_id: mira, title: 'Bad', traits: ['sphere.prime'] })).s === 400, 'a project rolls only traits the character has');
    sess = ST;
    r = await j('PUT', `${PL}/projects/${proj}`, { target: 4, difficulty: 7 });
    ok(r.b.target === 4 && r.b.difficulty === 7, 'the Storyteller sets target and difficulty');

    // ── Downtime actions ──
    sess = MIRA;
    ok((await j('POST', `${PL}/actions`, { character_id: mira, kind: 'assist', goal_id: g2, traits: ['attr.wits'] })).s === 400, 'cannot act on a goal you do not know about');
    sess = BOB;
    ok((await j('POST', `${PL}/actions`, { character_id: bert, kind: 'interfere', goal_id: g1, traits: ['attr.wits'] })).s === 400, 'a rumour is not enough to interfere: work a lead first');
    sess = MIRA;
    ok((await j('POST', `${PL}/actions`, { character_id: mira, kind: 'lead', faction_id: cam, traits: ['sphere.mind'] })).s === 400, 'actions roll only traits the character has');
    r = await j('POST', `${PL}/actions`, { character_id: mira, kind: 'interfere', goal_id: g1, traits: ['attr.manipulation', 'abil.subterfuge'], difficulty: 3, note: 'Tip off the harbour master' });
    ok(r.s === 201 && r.b.difficulty === 6 && r.b.status === 'submitted', 'submit an action (players cannot set the difficulty)');
    const a1 = r.b.id;
    r = await j('POST', `${PL}/actions`, { character_id: mira, kind: 'project', project_id: proj, traits: ['attr.wits', 'abil.subterfuge'] });
    const a2 = r.b.id;
    ok(r.s === 201, 'a second action works on the project');
    ok((await j('POST', `${PL}/actions`, { character_id: mira, kind: 'lie_low' })).s === 400, 'two actions per turn by default');
    ok((await j('DELETE', `${PL}/projects/${proj}`)).s === 409, 'a project with an action pending cannot be deleted');
    sess = BOB;
    ok((await j('PUT', `${PL}/actions/${a1}`, { note: 'x' })).s === 403, 'another player cannot change it');
    r = await j('POST', `${PL}/actions`, { character_id: bert, kind: 'lead', goal_id: g1, traits: ['attr.wits', 'bg.contacts'] });
    ok(r.s === 201, 'a lead on a rumoured goal is allowed');
    const a3 = r.b.id;
    sess = ST;
    ok((await j('PUT', `${P}/tables/options`, { actions_per_turn: 3 })).b.actions_per_turn === 3, 'the Storyteller sets actions per turn');
    ok((await j('GET', P)).b.players.actions.filter(a => a.status === 'submitted').length === 3, 'the Storyteller sees submitted actions');

    // ── A turn resolves them ──
    const t = (await j('POST', `${P}/turns`, { to: '1999-10-19' })).b;
    const acts = t.entries.filter(e => e.type === 'action');
    ok(acts.length === 3 && acts.every(e => e.date === '1999-10-13'), 'the draft resolves all three actions on the first day');
    const k1 = `a${a1}@1999-10-13`, k2 = `a${a2}@1999-10-13`, k3 = `a${a3}@1999-10-13`;
    r = await j('PATCH', `${P}/turns/${t.id}/entries`, { key: k1, difficulty: 8 });
    ok(r.b.entries.find(e => e.key === k1).difficulty === 8, 'the Storyteller adjusts an action’s difficulty');
    await j('PATCH', `${P}/turns/${t.id}/entries`, { key: k2, override: { successes: 4 } });
    await j('PATCH', `${P}/turns/${t.id}/entries`, { key: k3, override: { successes: 3 } });
    r = await j('PATCH', `${P}/turns/${t.id}/entries`, { key: k1, included: false, note: 'The harbour master is in the Prince’s pocket.' });
    ok(/Bert: Work a lead/.test(r.b.report_suggestion), 'the report lists the players’ actions');
    sess = MIRA;
    ok((await j('PATCH', `${P}/turns/${t.id}/entries`, { key: k1, included: true })).s === 403, 'players cannot touch the draft');
    sess = ST;
    r = await j('POST', `${P}/turns/${t.id}/commit`, { report: 'r', public_note: 'The docks are busy at night.' });
    ok(r.s === 200 && r.b.public_note === 'The docks are busy at night.', 'commit with a word on the street');
    const row = id => db.prepare('SELECT * FROM downtime_actions WHERE id = ?').get(id);
    ok(row(a1).status === 'rejected' && JSON.parse(row(a1).result).note.startsWith('The harbour master'), 'a left-out action is rejected, with the Storyteller’s note');
    ok(row(a2).status === 'resolved' && db.prepare('SELECT progress, status FROM pc_projects WHERE id = ?').get(proj).status === 'complete', 'the project roll completes the Wonder');
    ok(db.prepare("SELECT stage FROM setting_reveals WHERE entity_kind = 'goal' AND entity_id = ? AND character_id = ?").get(g1, bert)?.stage === 2, 'Bert’s lead raises the goal to Known for him');

    sess = MIRA;
    r = await j('GET', PL);
    const mine = Object.fromEntries(r.b.actions.map(a => [a.id, a]));
    ok(mine[a2].result.summary.some(x => /4 of 4/.test(x)) && mine[a1].result.outcome === 'rejected', 'the player sees their results');
    ok(r.b.news.length === 1 && r.b.news[0].text === 'The docks are busy at night.' && r.b.news[0].date === '1999-10-19', 'the player sees the news');
    ok(r.b.projects[0].status === 'complete', 'and their finished project');
    ok((await j('PUT', `${PL}/actions/${a2}`, { note: 'x' })).s === 409, 'resolved actions are final');
    sess = BOB;
    r = await j('GET', PL);
    ok(r.b.goals.find(g => g.id === g1).title === 'Seize the docks' && !('progress' in r.b.goals.find(g => g.id === g1)), 'Bert now knows the goal (Known: title, no clock)');

    // Undo puts it all back
    sess = ST;
    ok((await j('POST', `${P}/turns/${t.id}/undo`, {})).s === 200, 'undo the turn');
    ok(row(a1).status === 'submitted' && row(a2).status === 'submitted' && row(a1).difficulty === 6
      && db.prepare('SELECT status FROM pc_projects WHERE id = ?').get(proj).status === 'active'
      && !db.prepare("SELECT 1 FROM setting_reveals WHERE entity_kind = 'goal' AND entity_id = ? AND character_id = ?").get(g1, bert), 'undo reopens actions, the project and the reveal');
    sess = MIRA;
    ok((await j('GET', PL)).b.news.length === 0, 'and the news is gone');
    ok((await j('DELETE', `${PL}/actions/${a1}`)).s === 200, 'withdraw a pending action');

    // ── Ties in danger ──
    sess = ST;
    r = await j('PUT', `${PL}/ties/${tie1}`, { threatened: 1, threat_note: 'The Sheriff is asking about them.' });
    ok(r.b.threatened === true, 'the Storyteller marks a tie in danger');
    r = await j('POST', `${P}/ties/${tie1}/lose`, { dots: 1 });
    ok(r.s === 200 && r.b.before === 3 && r.b.after === 2, 'losing a dot');
    const pe = db.prepare("SELECT * FROM pending_edits WHERE character_id = ? AND status = 'pending'").get(mira);
    ok(pe && JSON.parse(pe.char_snapshot).backgrounds.contacts === 2 && JSON.parse(pe.diff_summary)[0].after === 2, 'goes to the pending-edit review with the new rating');
    ok(db.prepare('SELECT dots, threatened FROM character_ties WHERE id = ?').get(tie1).dots === 1, 'and shrinks the tie');
    ok((await j('POST', `${P}/ties/${tie1}/lose`, {})).s === 409, 'one pending edit at a time');

    // A tie to something hidden again keeps the name back
    await j('PUT', `${P}/reveals`, { kind: 'faction', id: cam });
    sess = MIRA;
    r = await j('GET', PL);
    ok(r.b.factions.length === 0 && r.b.ties[0].hidden_target && r.b.ties[0].faction_id === null && r.b.ties[0].target_name === null, 'hiding a faction again hides it from ties too');
    sess = ST;
    await j('DELETE', `${P}/factions/${sab}`);
    ok(!db.prepare("SELECT 1 FROM setting_reveals WHERE entity_kind = 'faction' AND entity_id = ?").get(sab), 'deleting a faction removes its reveals');
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
