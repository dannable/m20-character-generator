// Test for setting export and import (WEB-PLAN-2026-12-04.md, step 7a): a
// whole setting round-trips through its JSON file into a new setting owned by
// the importer, with every reference remapped, player characters reduced to
// notes, and bad or hostile files refused or cleaned.
// Usage: node tools/setting-transfer-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-transfer-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), otherId = uid('other'), miraId = uid('mira');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','XFER1',1)`).run(stId).lastInsertRowid);
const c2 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','XFER2',1)`).run(stId).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(uid('mira'), 'Mira', 'awakened', c1).lastInsertRowid);
const npc = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,1)`).run(stId, 'Goon', 'mortal', c1).lastInsertRowid);
const app = express(); app.use(express.json());
let sess = { userId: stId, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b, type = 'application/json') => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': type }, body: b ? (typeof b === 'string' ? b : JSON.stringify(b)) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})), h: r.headers }; };
    const imp = (data) => j('POST', '/api/living-settings/import', data, 'application/x-m20-setting');
    const C = `/api/chronicles/${c1}`, P = `${C}/setting`;
    // ── Build a city ──
    await j('PUT', `${P}/calendar`, { now: '1999-10-12' });
    const cam = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', tier: 4, assets: { might: 4 }, tags: ['court'], notes: 'Old money.' })).b.id;
    const tor = (await j('POST', `${P}/factions`, { name: 'Toreador', line: 'vampire', parent_id: cam })).b.id;
    const sab = (await j('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire' })).b.id;
    const lodin = (await j('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam, role: 'Prince' })).b.id;
    await j('PUT', `${P}/factions/${cam}`, { leader_cast_id: lodin });
    const ely = (await j('POST', `${P}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam, contested: [sab] })).b.id;
    const ghoul = (await j('POST', `${P}/threads`, { name: 'The missing ghoul', kind: 'quest', steps: [{ text: 'Ask around', shown: true }], deadline: '1999-10-31' })).b.id;
    const l1 = (await j('POST', `${P}/links`, { a: { kind: 'cast', id: lodin }, b: { kind: 'thread', id: ghoul }, type: 'secret', hidden: true, label: 'He knows' })).b.id;
    await j('PUT', `${P}/links/${l1}`, { strength: 5 });
    await j('POST', `${P}/links`, { a: { kind: 'pc', id: mira }, b: { kind: 'cast', id: lodin }, type: 'boon', label: 'a trivial boon' });
    await j('PUT', `${P}/relations`, { a: cam, b: sab, value: -3, note: 'War' });
    let r = await j('POST', `${P}/goals`, { faction_id: cam, title: 'Hold Elysium', kind: 'standard', scope: 'major', target_faction_id: sab, participants: [tor], leverage: [{ cast_id: lodin, bonus: 2 }], target_place_id: ely });
    ok(r.s === 201, 'a goal with leverage, allies and targets');
    await j('POST', `${P}/events`, { title: 'Masquerade ball', date: '1999-10-31', kind: 'festival', faction_id: tor });
    await j('POST', `${P}/tables/entries`, { table: 'botch', line: 'vampire', text: '{self} is seen feeding.', weight: 2 });
    await j('PUT', `${P}/layout`, { nodes: [{ kind: 'faction', id: cam, x: 120, y: -40, pinned: true }, { kind: 'pc', id: mira, x: 5, y: 5 },
      { kind: 'faction', id: tor, x: 30, y: 30, scope: `faction:${cam}` }] });
    await j('PUT', `${P}/layout`, { nodes: [{ kind: 'cast', id: lodin, home: `faction:${tor}` }] });
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    ok((await j('PUT', `${P}/portraits/cast/${lodin}`, { data: 'data:image/png;base64,' + PNG })).s === 200, 'a portrait');
    const sid = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(c1).setting_id;

    // ── Export ──
    r = await j('GET', `/api/living-settings/${sid}/export`);
    const file = r.b;
    ok(r.s === 200 && /attachment; filename="chicago\.m20-setting\.json"/.test(r.h.get('content-disposition') || ''), 'export downloads as a file');
    ok(file.format === 'm20-living-setting' && file.version === 1 && file.factions.length === 3 && file.cast.length === 1 && file.places.length === 1 && file.threads.length === 1, 'export holds the factions, NPCs, places and threads');
    ok(file.links.length === 1 && !file.links.some(l => l.a_kind === 'pc' || l.b_kind === 'pc') && !file.layout.some(n => n.kind === 'pc'), 'links and layout to player characters stay behind');
    ok(file.cast[0].pc_notes?.[0] === 'Mira owes a boon to them (a trivial boon).' || /Mira/.test((file.cast[0].pc_notes || []).join()), 'a tie to a PC becomes a note naming them');
    ok(!('portraits' in file) && !JSON.stringify(file).includes('"user_id"') && !JSON.stringify(file).includes('character_id'), 'no portraits unless asked, and no user or character ids');
    ok(file.link_history.length >= 1 && typeof file.link_history[0].change === 'object', 'link history travels');
    const withPics = (await j('GET', `/api/living-settings/${sid}/export?portraits=1`)).b;
    ok(withPics.portraits.length === 1 && withPics.portraits[0].data === PNG, 'portraits when asked');

    // ── Import, as someone else ──
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('GET', `/api/living-settings/${sid}/export`)).s === 403, 'nobody else can export it');
    r = await imp(withPics);
    ok(r.s === 201 && r.b.id !== sid && r.b.name === 'Chicago' && r.b.portraits === 1 && r.b.skipped.length === 0, 'import makes a new setting, with nothing skipped');
    const nid = r.b.id;
    ok(db.prepare('SELECT user_id FROM settings WHERE id = ?').get(nid).user_id === otherId, 'owned by the importer');
    const d = (await j('GET', `/api/living-settings/${nid}/setting`)).b;
    const F = n => d.factions.find(f => f.name === n);
    ok(F('Toreador').parent_id === F('Camarilla').id && F('Camarilla').leader_cast_id === d.cast[0].id && F('Camarilla').tier === 4 && F('Camarilla').assets.might === 4 && F('Camarilla').tags[0] === 'court', 'factions: parent, leader, tier, Assets and tags remapped');
    ok(d.cast[0].faction_id === F('Camarilla').id && /Player characters in the original setting:\n- Mira/.test(d.cast[0].notes), 'NPCs: faction remapped; the PC tie is in the notes');
    ok(d.places[0].controller_id === F('Camarilla').id && d.places[0].contested[0] === F('Sabbat').id, 'places: holder and contesters remapped');
    ok(d.threads[0].kind === 'quest' && d.threads[0].steps[0].text === 'Ask around' && d.threads[0].deadline === '1999-10-31', 'threads: steps and deadline');
    const L = d.links[0];
    ok(d.links.length === 1 && L.a.id === d.cast[0].id && L.b.id === d.threads[0].id && L.hidden && L.strength === 5 && L.label === 'He knows', 'links: both ends remapped, with their settings');
    ok(d.relations.length === 1 && d.relations[0].value === -3 && d.relations[0].note === 'War', 'standing');
    const g = d.goals[0];
    ok(g && g.faction_id === F('Camarilla').id && g.target_faction_id === F('Sabbat').id && g.participants[0] === F('Toreador').id && g.leverage[0].cast_id === d.cast[0].id && g.target_place_id === d.places[0].id, 'goals: every reference remapped');
    ok(d.events.length === 1 && d.events[0].faction_id === F('Toreador').id, 'events');
    ok(d.calendar.now === '1999-10-12' && d.tables.custom.length === 1, 'calendar and the setting’s own table entries');
    ok(d.layout.some(n => n.kind === 'faction' && n.id === F('Camarilla').id && n.x === 120 && n.pinned), 'map layout');
    ok(d.layout.some(n => n.kind === 'faction' && n.id === F('Toreador').id && n.scope === `faction:${F('Camarilla').id}`)
      && d.layout.some(n => n.kind === 'cast' && n.home === `faction:${F('Toreador').id}`), 'inner maps: positions and hand-picked maps point at the new factions');
    ok(d.portraits?.some(p => p.kind === 'cast' && p.id === d.cast[0].id) ?? (await fetch(`${host}/api/living-settings/${nid}/setting/portraits/cast/${d.cast[0].id}`)).status === 200, 'the portrait came across');
    ok(db.prepare('SELECT COUNT(*) n FROM chronicles WHERE setting_id = ?').get(nid).n === 0 && db.prepare('SELECT COUNT(*) n FROM character_ties WHERE setting_id = ?').get(nid).n === 0, 'no chronicles or PC ties come with it');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(sid).n === 3, 'the original is untouched');

    // ── Bad and hostile files ──
    ok((await j('POST', '/api/living-settings/import', withPics)).s === 415, 'import needs the file’s own content type');
    ok((await imp({ format: 'something-else', version: 1 })).s === 400, 'not a setting file');
    ok((await imp({ ...file, version: 2 })).s === 400, 'a newer version is refused');
    ok((await imp({ ...file, setting: { name: '' } })).s === 400, 'a setting needs a name');
    ok((await imp({ ...file, factions: Array.from({ length: 501 }, (_, i) => ({ id: i + 1, name: 'F' + i })) })).s === 400, 'too many factions');
    // Ids that point outside the file go nowhere; junk is cleaned or skipped
    const otherSetting = Number(db.prepare("INSERT INTO settings (user_id, name) VALUES (?, 'Private')").run(stId).lastInsertRowid);
    const theirs = Number(db.prepare("INSERT INTO setting_factions (setting_id, name) VALUES (?, 'Their faction')").run(otherSetting).lastInsertRowid);
    const evil = { ...file,
      factions: [{ id: 1, name: 'Mine', parent_id: theirs, line: 'nonsense', tier: 99 }, { id: 2, name: '' }],
      cast: [{ id: 1, name: 'Spy', faction_id: theirs, character_id: mira }],
      places: [{ id: 1, name: 'Spot', controller_id: theirs }], threads: [],
      links: [{ id: 1, a_kind: 'cast', a_id: 1, b_kind: 'faction', b_id: theirs, type: 'ally' }, { id: 2, a_kind: 'cast', a_id: 1, b_kind: 'faction', b_id: 1, type: 'not-a-type' }],
      relations: [{ faction_a: 1, faction_b: theirs, value: 3 }], goals: [{ faction_id: theirs, title: 'Steal' }], events: [], table_entries: [], link_history: [],
      layout: [{ kind: 'users', id: 1, x: 0, y: 0 }, { kind: 'faction', id: 1, x: 'NaN', y: 1 }], portraits: [{ kind: 'cast', id: 1, data: Buffer.from('<svg onload=alert(1)>').toString('base64') }] };
    r = await imp(evil);
    ok(r.s === 201, 'a messy file still imports what it can');
    const e = (await j('GET', `/api/living-settings/${r.b.id}/setting`)).b;
    ok(e.factions.length === 1 && e.factions[0].parent_id === null && e.factions[0].line === 'mortal' && e.factions[0].tier === 5, 'a faction is cleaned: no foreign parent, a real line, tier capped; a nameless one is skipped');
    ok(e.cast[0].faction_id === null && e.cast[0].character_id === null && e.places[0].controller_id === null, 'ids from outside the file are dropped');
    ok(e.links.length === 0 && e.relations.length === 0 && e.goals.length === 0 && e.layout.length === 0, 'links, standing, goals and layout that point outside are skipped');
    ok(r.b.skipped.some(x => /portrait/.test(x)) && r.b.skipped.some(x => /link/.test(x)) && r.b.skipped.some(x => /goal/.test(x)) && r.b.portraits === 0, 'what was skipped is reported, and a non-image portrait is refused');
    ok(db.prepare('SELECT name, parent_id FROM setting_factions WHERE id = ?').get(theirs).name === 'Their faction', 'the other setting is untouched');
    {
      const a1 = await imp(file), a2 = await imp(file);
      ok(a1.b.name === 'Chicago (imported 2)' && a2.b.name === 'Chicago (imported 3)', 'a second copy beside the first gets “(imported)” in its name');
    }
    ok(!db.prepare('SELECT COUNT(*) n FROM setting_goals g JOIN setting_factions f ON f.id = g.faction_id WHERE g.setting_id = ? AND f.setting_id != ?').get(r.b.id, r.b.id).n
      && !db.prepare('SELECT COUNT(*) n FROM setting_relations x JOIN setting_factions f ON f.id IN (x.faction_a, x.faction_b) WHERE x.setting_id = ? AND f.setting_id != ?').get(r.b.id, r.b.id).n,
      'nothing in the new setting points at another setting’s factions');
    sess = { userId: stId, role: 'awakened' };
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
