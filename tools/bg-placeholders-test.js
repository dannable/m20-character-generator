// Test for Background placeholders (2026-12-13): a character in a chronicle
// whose Backgrounds bring people, groups or places gets blank placeholders on
// the setting's Web for the dots not yet placed ("Bill's ally", "Bill's
// Sanctum", "Bill's Retainers" with faceless members). They are named like a
// group's stubs; something real takes their dots; one taken away isn't made
// again; new dots make new ones; Off, drafts and NPCs get none.
// Usage: node tools/bg-placeholders-test.js <app dir>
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-ph-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.exec('PRAGMA foreign_keys = ON');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl');
const WID = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Great White North', 'TORONTOX', ?)`).run(st).lastInsertRowid);
const S1 = Number(db.prepare(`INSERT INTO settings (user_id, name, world_id) VALUES (?, 'Toronto', ?)`).run(st, WID).lastInsertRowid);
const C = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id) VALUES (?, 'Mystic Toronto', 'MYSTO', 1, ?)`).run(st, S1).lastInsertRowid);
const C2 = Number(db.prepare(`INSERT INTO chronicles (user_id, name, join_code, is_active, setting_id, rules) VALUES (?, 'Quiet Toronto', 'QUIET', 1, ?, '{"bgWeb":"off"}')`).run(st, S1).lastInsertRowid);
const pc = (name, bgs, extra = {}) => Number(db.prepare(`INSERT INTO characters (user_id, name, chronicle_id, character_type, backgrounds, is_draft, is_npc) VALUES (?, ?, ?, 'mage', ?, ?, ?)`)
  .run(extra.user ?? pl, name, 'chron' in extra ? extra.chron : C, JSON.stringify(bgs), extra.draft ? 1 : 0, extra.npc ? 1 : 0).lastInsertRowid);
const bill = pc('Bill', { avatar: 2, allies: 1, sanctum: 2, retainers: 2, library: 1, resources: 3 });
const loft = Number(db.prepare(`INSERT INTO setting_places (setting_id, name, line, kind) VALUES (?, 'The Loft', 'mage', 'Sanctum')`).run(S1).lastInsertRowid);
db.prepare(`INSERT INTO setting_reveals (setting_id, entity_kind, entity_id, character_id, stage) VALUES (?, 'place', ?, NULL, 1)`).run(S1, loft);

const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
const as = id => { sess = { userId: id, role: 'user' }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const P = `/api/chronicles/${C}/setting/player`, STB = `/api/living-settings/${S1}/setting`;
    const view = async ch => { as(pl); return (await j('GET', `${P}?character_id=${ch}`)).b; };
    const cast = name => db.prepare('SELECT * FROM setting_cast WHERE setting_id = ? AND name = ?').get(S1, name);

    // ── Bill opens his Backgrounds ──
    let v = await view(bill);
    const ally = v.mine.find(m => m.name === 'Bill’s ally'), sanc = v.mine.find(m => m.name === 'Bill’s Sanctum'), ret = v.mine.find(m => m.name === 'Bill’s Retainers');
    ok(ally && ally.kind === 'cast' && ally.stub && ally.placeholder, 'a blank ally: “Bill’s ally”, waiting to be named');
    ok(sanc && sanc.kind === 'place' && sanc.place_kind === 'Sanctum' && sanc.line === 'mage' && sanc.placeholder, 'a blank Sanctum, a mage place');
    ok(ret && ret.group && ret.placeholder && v.mine.filter(m => m.group_id === ret.id && m.stub).length === 2, 'a blank household with two faceless Retainers');
    ok(!v.mine.some(m => /Library|Resources/.test(m.name)), 'Library and Resources make no placeholder');
    const tie = bg => v.ties.find(t => t.background === bg);
    ok(tie('allies')?.dots === 1 && tie('sanctum')?.dots === 2 && tie('retainers')?.dots === 2, 'each takes the Background’s dots');
    ok(!db.prepare("SELECT 1 FROM world_pages WHERE world_id = ? AND subject LIKE 'cast:%' OR subject LIKE 'place:%'").get(WID), 'no encyclopedia pages for blanks');
    ok(db.prepare("SELECT COUNT(*) n FROM setting_requests WHERE character_id = ? AND status = 'approved' AND auto = 1").get(bill).n === 3, 'each is recorded as an automatic addition');
    v = await view(bill);
    ok(v.mine.filter(m => m.placeholder).length === 3 + 0 && v.ties.length === 3, 'opening it again makes nothing new');
    as(st);
    let w = (await j('GET', STB)).b;
    ok(w.cast.some(k => k.name === 'Bill’s ally') && w.places.some(p => p.name === 'Bill’s Sanctum') && w.factions.some(f => f.name === 'Bill’s Retainers'), 'the Storyteller sees them on the Web');

    // ── Naming one ──
    as(pl);
    let r = await j('POST', `${P}/requests`, { character_id: bill, target: ally.key, name: 'Rosa Diaz', role: 'paramedic', public_text: 'Drives the night shift.' });
    ok(r.s === 201 && r.b.status === 'open' && r.b.content.stub, 'naming the ally goes to the Storyteller');
    as(st);
    r = await j('POST', `${STB}/requests/${r.b.id}/approve`, {});
    ok(r.s === 200 && cast('Rosa Diaz')?.id === ally.id, 'approved: the placeholder is Rosa Diaz now');
    ok(!!db.prepare('SELECT 1 FROM world_pages WHERE world_id = ? AND subject = ?').get(WID, `cast:${S1}:${ally.id}`), '…with her encyclopedia page');
    v = await view(bill);
    ok(!v.mine.find(m => m.id === ally.id).placeholder && !v.mine.find(m => m.id === ally.id).stub, '…and no longer a placeholder');

    // ── Something real takes a placeholder's dots ──
    r = await j('POST', `${P}/ties`, { character_id: bill, background: 'sanctum', dots: 2, place_id: loft, shown: true });
    ok(r.s === 201, 'tying the Sanctum to a place Bill knows is allowed, though the placeholder holds the dots');
    ok(!db.prepare('SELECT 1 FROM setting_places WHERE id = ?').get(sanc.id), '…and the blank Sanctum gives way');
    v = await view(bill);
    ok(!v.mine.some(m => m.key === sanc.key) && v.ties.filter(t => t.background === 'sanctum').length === 1, 'only the real Sanctum is left');
    r = await j('POST', `${P}/requests`, { character_id: bill, background: 'retainers', dots: 1, name: 'Mrs. Holloway' });
    ok(r.s === 400 && /people/.test(r.b.error) || r.s === 201, 'asking for a retainer by name is allowed too');
    // (retainers are a group: a new household of one)
    const rq = r.b.id;
    as(st); await j('POST', `${STB}/requests/${rq}/approve`, {}); as(pl);
    v = await view(bill);
    const retTie = v.ties.find(t => t.background === 'retainers' && t.faction_id === ret.id);
    ok(retTie?.dots === 1, 'approved: the blank household gives up one dot to make room');
    ok(v.ties.filter(t => t.background === 'retainers').reduce((a, t) => a + t.dots, 0) === 2, '…the sheet’s two dots are never overspent');

    // ── Taking one away; new dots ──
    r = await j('DELETE', `${P}/ties/${retTie.id}`);
    ok(r.s === 200 && r.b.placeholder && !db.prepare('SELECT 1 FROM setting_factions WHERE id = ?').get(ret.id), 'untying a placeholder takes it off the Web, members and all');
    v = await view(bill);
    ok(!v.mine.some(m => /Bill’s Retainers/.test(m.name)), 'and it is not made again');
    db.prepare('UPDATE characters SET backgrounds = ? WHERE id = ?').run(JSON.stringify({ avatar: 2, allies: 2, sanctum: 2, retainers: 2, library: 1, resources: 3 }), bill);
    v = await view(bill);
    ok(v.mine.filter(m => m.name === 'Bill’s ally' && m.placeholder).length === 1 && v.ties.filter(t => t.background === 'allies').map(t => t.dots).sort().join() === '1,1',
      'a second dot of Allies (XP) makes one new blank ally');

    // ── Who gets none ──
    const draft = pc('Dee', { allies: 2 }, { draft: true }), npc = pc('Nell', { allies: 2 }, { npc: true }), quiet = pc('Quin', { allies: 2 }, { chron: C2 });
    as(st); w = (await j('GET', STB)).b;
    ok(!w.cast.some(k => /^(Dee|Nell|Quin)’s/.test(k.name)), 'drafts, NPC sheets and a chronicle set to Off get none');
    const carl = pc('Carl', { mentor: 1 });
    w = (await j('GET', STB)).b;
    ok(w.cast.some(k => k.name === 'Carl’s mentor'), 'the Storyteller opening the setting makes them for characters no one has opened yet');

    // ── Joining the chronicle makes them, and says so ──
    as(pl);
    const eve = pc('Eve', { contacts: 2 }, { chron: null });
    r = await j('PUT', `/api/characters/${eve}`, { join_code: 'MYSTO' });
    ok(r.s === 200 && r.b.chronicle_id === C && r.b._bg_placeholders === 1 && !!cast('Eve’s contact'), 'a stand-alone character joining with Contacts gets a blank contact, and is told how many');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
