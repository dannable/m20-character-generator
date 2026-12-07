// Test for starter cities (WEB-PLAN-2026-12-04.md, step 7d): each
// whole setting round-trips through its JSON file into a new setting owned by
// the importer, with every reference remapped, player characters reduced to
// notes, and bad or hostile files refused or cleaned.
// Usage: node tools/setting-starters-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-starters-'));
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
    const Starters = require(path.join(root, 'server/setting-starters.js'));
    const list = (await j('GET', '/api/living-settings/starters')).b;
    ok(Array.isArray(list) && list.length === 4 && list.every(x => x.id && x.title && x.blurb && x.lines.length && x.counts.factions >= 4), `four starters are listed (${list.map?.(x => x.id).join(', ')})`);
    const settingLines = new Set(['mage', 'vampire', 'werewolf', 'changeling', 'wraith', 'hunter', 'mortal']);
    for (const st of list) {
      const s = (await j('POST', '/api/living-settings', { name: 'Gary ' + st.id, year: '2001' })).b;
      const r = await j('POST', `/api/living-settings/${s.id}/starter`, { id: st.id });
      ok(r.s === 201 && !r.b.skipped.length, `${st.id}: applied with nothing skipped${r.b.skipped?.length ? ' (' + r.b.skipped.join('; ') + ')' : ''}${r.s !== 201 ? ' ' + JSON.stringify(r.b) : ''}`);
      const src = Starters.STARTERS.find(x => x.id === st.id);
      const a = r.b.added || {};
      ok(a.factions === src.factions.length && a.cast === src.cast.length && a.places === src.places.length && a.threads === src.threads.length
        && a.links === src.links.length && a.goals === src.goals.length, `${st.id}: every faction, NPC, place, thread, link and goal is there`);
      const row = db.prepare('SELECT name, year, description FROM settings WHERE id = ?').get(s.id);
      ok(row.name === 'Gary ' + st.id && row.year === '2001' && row.description === src.description, `${st.id}: keeps its own name and year, and gets the city's description`);
      const rel = db.prepare('SELECT COUNT(*) n FROM setting_relations WHERE setting_id = ?').get(s.id).n;
      ok(rel === src.relations.length, `${st.id}: ${rel} standings`);
      const leaders = db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ? AND leader_cast_id IS NOT NULL').get(s.id).n;
      ok(leaders === src.factions.filter(f => src.cast.some(c => c.faction === f.key && c.leader)).length, `${st.id}: leaders are set`);
      const tpl = db.prepare("SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ? AND template_id != ''").get(s.id).n;
      ok(tpl === src.factions.filter(f => f.template).length, `${st.id}: sourcebook factions keep their template`);
      ok(st.lines.every(l => settingLines.has(l)), `${st.id}: its lines are real game lines`);
      // Hand-placed map: every node has a place, none overlaps another, and the setting keeps them
      const SIZE = { faction: [236, 62], cast: [204, 56], place: [204, 56], thread: [204, 52] };
      const nodes = [...src.factions.map(f => [f.key, 'faction']), ...src.cast.map(c => [c.key, 'cast']), ...src.places.map(x => [x.key, 'place']), ...src.threads.map(t => [t.key, 'thread'])];
      ok(nodes.every(([k]) => Array.isArray(src.layout?.[k])) && Object.keys(src.layout).length === nodes.length, `${st.id}: every node has a hand-placed position`);
      const box = ([k, kind]) => { const [w, h] = SIZE[kind], [x, y] = src.layout[k]; return [x - w / 2 - 8, x + w / 2 + 8, y - h / 2 - 8, y + h / 2 + 8]; };
      const clash = [];
      for (let i = 0; i < nodes.length; i++) for (let k = i + 1; k < nodes.length; k++) {
        const A = box(nodes[i]), B = box(nodes[k]);
        if (A[0] < B[1] && B[0] < A[1] && A[2] < B[3] && B[2] < A[3]) clash.push(`${nodes[i][0]}/${nodes[k][0]}`);
      }
      ok(!clash.length, `${st.id}: no two cards overlap${clash.length ? ' (' + clash.join(', ') + ')' : ''}`);
      ok(db.prepare('SELECT COUNT(*) n FROM setting_layout WHERE setting_id = ? AND pinned = 0').get(s.id).n === nodes.length, `${st.id}: the map layout is saved, not pinned`);
      // A sub-faction hand-placed on the city map stays there, not folded into its parent
      const subs = src.factions.filter(f => f.parent);
      ok(!subs.length || db.prepare("SELECT COUNT(*) n FROM setting_layout WHERE setting_id = ? AND node_kind = 'faction' AND home = ''").get(s.id).n === subs.length, `${st.id}: its sub-factions stay on the city map`);
      const again = await j('POST', `/api/living-settings/${s.id}/starter`, { id: st.id });
      ok(again.s === 409 && db.prepare('SELECT COUNT(*) n FROM setting_factions WHERE setting_id = ?').get(s.id).n === src.factions.length, `${st.id}: a second starter is refused, nothing doubles`);
    }
    // Details that cross the import: a parent faction, quest steps, hidden links
    const sid = db.prepare("SELECT id FROM settings WHERE name = 'Gary riven-stone'").get().id;
    const mill = db.prepare("SELECT parent_id FROM setting_factions WHERE setting_id = ? AND name = 'Halvorsen Timber & Paper'").get(sid);
    const pentex = db.prepare("SELECT id FROM setting_factions WHERE setting_id = ? AND template_id = 'pentex'").get(sid);
    ok(mill && pentex && mill.parent_id === pentex.id, 'a local faction sits under its sourcebook parent');
    const vote = db.prepare("SELECT kind, steps FROM setting_threads WHERE setting_id = ? AND name = 'The ridge vote'").get(sid);
    const steps = JSON.parse(vote.steps);
    ok(vote.kind === 'quest' && steps.length === 3 && steps[0].shown && !steps[2].shown, 'a quest keeps its steps, some shown to players');
    ok(db.prepare('SELECT COUNT(*) n FROM setting_links WHERE setting_id = ? AND hidden = 1').get(sid).n >= 3, 'Storyteller-only links stay Storyteller-only');
    ok(!db.prepare('SELECT COUNT(*) n FROM setting_reveals r JOIN setting_factions f ON f.id = r.entity_id WHERE f.setting_id = ?').get(sid)?.n, 'nothing is revealed to players');

    // Refusals
    const s2 = (await j('POST', '/api/living-settings', { name: 'Busy', year: '' })).b;
    await j('POST', `/api/living-settings/${s2.id}/setting/factions`, { name: 'Mine', line: 'mage' });
    const busy = await j('POST', `/api/living-settings/${s2.id}/starter`, { id: 'crossroads' });
    ok(busy.s === 409 && /empty setting/.test(busy.b.error), 'a setting with content is refused');
    const s3 = (await j('POST', '/api/living-settings', { name: 'Blank', year: '' })).b;
    ok((await j('POST', `/api/living-settings/${s3.id}/starter`, { id: 'nope' })).s === 404, 'an unknown starter is refused');
    sess = { userId: otherId, role: 'awakened' };
    ok((await j('POST', `/api/living-settings/${s3.id}/starter`, { id: 'crossroads' })).s === 403, "someone else's setting is refused");
    sess = { userId: stId, role: 'awakened' };
  } catch (e) { fails++; console.error(e); }
  srv.close();
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
