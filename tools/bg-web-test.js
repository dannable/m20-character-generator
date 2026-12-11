// Test for Backgrounds on the Web (BACKGROUNDS-WEB-PLAN, phase 1): a player
// asks for the people, groups and places their Backgrounds bring; the
// Storyteller approves (with edits) or rejects; approval makes the setting
// rows, the tie and the reveals (everyone, or only the character when hidden);
// dots are never over-spent; Library sits at a place; the chronicle's rule
// turns it off or makes it automatic.
// Usage: node tools/bg-web-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-web-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user'),('pl2','q@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl'), pl2 = uid('pl2');
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name) VALUES (?, 'Chicago')`).run(st).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id) VALUES (?, 'Night Shift', 'NIGHTS', 1, ?)`).run(st, S1).lastInsertRowid);
const pc = (u, name, bgs) => Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, character_type, backgrounds) VALUES (?, ?, ?, 'mage', ?)`).run(u, name, C, JSON.stringify(bgs)).lastInsertRowid);
const pat = pc(pl, 'Pat', { allies: 3, cult: 2, sanctum: 2, library: 2, contacts: 1 }), quinn = pc(pl2, 'Quinn', { allies: 1 });

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const as = id => { sess = { userId: id, role: 'user' }; };
const rule = m => db.prepare('UPDATE chronicles SET rules = ? WHERE id = ?').run(JSON.stringify(m ? { bgWeb: m } : {}), C);

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${C}/setting/player`, STB = `/api/living-settings/${S1}/setting`;
    const view = async (who, ch) => { as(who); return (await j('GET', `${P}?character_id=${ch}`)).b; };

    // ── Asking ──
    as(pl);
    let r = await j('POST', `${P}/requests`, { character_id: pat, background: 'allies', dots: 2, name: 'Officer Dana', role: 'beat cop', public_text: 'Works the 12th.', notes: 'Owes Pat her life.' });
    ok(r.s === 201 && r.b.status === 'open' && r.b.kind === 'person' && r.b.content.dots === 2, 'a player asks for an ally (2 dots)');
    const dana = r.b.id;
    let v = await view(pl, pat);
    ok(v.bg_web === 'requests' && v.requests.some(x => x.id === dana && x.status === 'open'), 'the player sees it waiting; the chronicle is on Requests by default');
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'allies', dots: 2, name: 'Someone else' });
    ok(r.s === 400 && /already tied or asked for/.test(r.b.error), 'dots waiting in a request are taken (3 Allies, 2 asked for)');
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'resources', dots: 1, name: 'Money' });
    ok(r.s === 400, 'only Backgrounds that bring someone or somewhere can be asked for');
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'allies', dots: 1, name: '' });
    ok(r.s === 400, 'it needs a name');
    as(pl2);
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'allies', dots: 1, name: 'Not mine' });
    ok(r.s === 403, 'nobody asks for another player’s character');
    as(pl);
    r = await j('PUT', `${P}/requests/${dana}`, { notes: 'Owes Pat her life. Knows about magic.' });
    ok(r.s === 200 && /Knows about magic/.test(r.b.content.notes), 'the player can edit a request while it waits');

    // ── Approving ──
    as(st);
    r = await j('GET', `${STB}`);
    ok(r.b.players.requests.some(x => x.id === dana && x.character_name === 'Pat'), 'the Storyteller sees the request in the Players data');
    r = await j('POST', `${STB}/requests/${dana}/approve`, { edits: { name: 'Sgt. Dana Ruiz' }, note: 'Promoted her.' });
    ok(r.s === 200 && r.b.status === 'approved' && r.b.result.cast_id && r.b.result.tie_id, 'the Storyteller approves, renaming her');
    const danaCast = db.prepare('SELECT * FROM setting_cast WHERE id = ?').get(r.b.result.cast_id);
    ok(danaCast?.name === 'Sgt. Dana Ruiz' && danaCast.role === 'beat cop' && /Knows about magic/.test(danaCast.notes) && danaCast.public_text === 'Works the 12th.', 'she joins the cast with her role, public face and private notes');
    const danaTie = db.prepare('SELECT * FROM character_ties WHERE id = ?').get(r.b.result.tie_id);
    ok(danaTie.background === 'allies' && danaTie.dots === 2 && danaTie.cast_id === danaCast.id && danaTie.shown === 1, 'Pat’s Allies are tied to her (2 dots), shown');
    r = await j('POST', `${STB}/requests/${dana}/approve`, {});
    ok(r.s === 409, 'a decided request can’t be approved twice');
    v = await view(pl2, quinn);
    ok(v.cast.some(k => k.name === 'Sgt. Dana Ruiz') && !JSON.stringify(v).includes('Knows about magic'), 'another player sees her, but not the private notes');
    ok(v.web.players.ties.some(t => t.character_id === pat && t.cast_id === danaCast.id), '…and Pat’s tie to her on the Web');
    v = await view(pl, pat);
    ok(v.requests.some(x => x.id === dana && x.status === 'approved' && x.note === 'Promoted her.'), 'Pat sees it approved, with the Storyteller’s note');

    // ── A group, hidden ──
    as(pl);
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'cult', dots: 2, name: 'The Silver Key', hidden: true });
    ok(r.s === 201 && r.b.kind === 'group', 'a player asks for their Cult, hidden');
    as(st);
    r = await j('POST', `${STB}/requests/${r.b.id}/approve`, {});
    const cult = db.prepare('SELECT * FROM setting_factions WHERE id = ?').get(r.b.result.faction_id);
    const stubs = db.prepare('SELECT * FROM setting_cast WHERE faction_id = ? ORDER BY id').all(cult.id);
    ok(cult.kind === 'Cult' && stubs.length === 10 && stubs[0].name === 'Cultist 1' && stubs[9].name === 'Cultist 10', 'it becomes a Cult with 10 named stubs (Cult 2)');
    v = await view(pl2, quinn);
    ok(!v.factions.some(f => f.name === 'The Silver Key') && !v.cast.some(k => k.name === 'Cultist 1'), 'hidden: other players don’t see it');
    v = await view(pl, pat);
    ok(v.factions.some(f => f.name === 'The Silver Key') && v.cast.filter(k => k.faction_id === cult.id).length === 10, 'Pat does');

    // ── A place, and a Library kept there ──
    as(pl);
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'sanctum', dots: 2, name: 'The Loft' });
    as(st);
    r = await j('POST', `${STB}/requests/${r.b.id}/approve`, {});
    const loft = db.prepare('SELECT * FROM setting_places WHERE id = ?').get(r.b.result.place_id);
    ok(loft.kind === 'Sanctum' && loft.rating === 2, 'a Sanctum becomes a place (rating 2)');
    as(pl);
    r = await j('POST', `${P}/ties`, { character_id: pat, background: 'library', dots: 2, place_id: loft.id, shown: true });
    ok(r.s === 201 && r.b.place_id === loft.id, 'the Library is kept at the Loft');
    r = await j('POST', `${P}/ties`, { character_id: pat, background: 'allies', dots: 1, cast_id: danaCast.id });
    ok(r.s === 201, 'one more Ally dot can tie to someone known');
    r = await j('POST', `${P}/ties`, { character_id: pat, background: 'allies', dots: 1, cast_id: danaCast.id });
    ok(r.s === 400, 'but no more than the sheet has');

    // ── Hiding later ──
    r = await j('PUT', `${P}/ties/${danaTie.id}`, { shown: false });
    ok(r.s === 200 && r.b.shown === false, 'Pat hides Dana after all');
    v = await view(pl2, quinn);
    ok(!v.cast.some(k => k.name === 'Sgt. Dana Ruiz'), 'then the other player no longer sees her');
    as(pl);
    await j('PUT', `${P}/ties/${danaTie.id}`, { shown: true });
    v = await view(pl2, quinn);
    ok(v.cast.some(k => k.name === 'Sgt. Dana Ruiz'), 'and sees her again when shown');

    // ── Rejecting, withdrawing ──
    as(pl);
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'contacts', dots: 1, name: 'The Mayor' });
    as(st);
    r = await j('POST', `${STB}/requests/${r.b.id}/reject`, { note: 'Too big for one dot.' });
    ok(r.s === 200 && r.b.status === 'rejected', 'the Storyteller rejects one');
    v = await view(pl, pat);
    ok(v.requests.some(x => x.status === 'rejected' && x.note === 'Too big for one dot.'), 'the player sees why');
    as(pl);
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'contacts', dots: 1, name: 'A city clerk' });
    const clerk = r.b.id;
    r = await j('DELETE', `${P}/requests/${clerk}`);
    ok(r.s === 200 && db.prepare('SELECT status FROM setting_requests WHERE id = ?').get(clerk).status === 'withdrawn', 'a player can withdraw a request');

    // ── The chronicle's rule ──
    rule('off');
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'contacts', dots: 1, name: 'A clerk' });
    ok(r.s === 403, 'Off: players can’t ask');
    rule('auto');
    r = await j('POST', `${P}/requests`, { character_id: pat, background: 'contacts', dots: 1, name: 'A clerk' });
    ok(r.s === 201 && r.b.status === 'approved' && r.b.auto && db.prepare('SELECT 1 FROM setting_cast WHERE name = ?').get('A clerk'), 'Automatic: it is made at once, marked automatic');
    rule(null);
    as(st);
    r = await j('GET', `${STB}/requests`);
    ok(r.s === 200 && r.b.some(x => x.auto && x.content.name === 'A clerk'), 'the Storyteller sees what was added automatically');
    as(pl2);
    r = await j('GET', `${STB}/requests`);
    ok(r.s === 403 || r.s === 404, 'players can’t open the Storyteller’s list');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed'); process.exit(fails ? 1 : 0);
});
