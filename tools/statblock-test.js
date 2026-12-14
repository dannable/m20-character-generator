// Test for NPC stat blocks and the NPC library (NPC-VAMPIRE-PLAN-2026-12-14,
// phase 2): a stat block is an NPC (never a player's character), kept in a
// Storyteller's library or a chronicle; its JSON is cleaned and its fixed
// numbers fill the ordinary columns; templates keep ranges; NPCs copy into a
// chronicle (its Storyteller only), into a library, or as a template.
// Usage: node tools/statblock-test.js <app dir>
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


const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'statblock-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const db = require(path.join(root, 'server/db.js'));
db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('pl','p@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const st = uid('st'), pl = uid('pl');
const express = require(path.join(root, 'node_modules/express'));
const app = express(); app.use(express.json());
let sess = { userId: st, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
const as = id => { sess = { userId: id, role: 'user' }; };
const NPC = require(path.join(root, 'public/js/data-npc.js'));
const SB = require(path.join(root, 'server/statblock.js'));

// ── The catalogue ──
ok(NPC.CATEGORIES.length >= 25 && NPC.TEMPLATES.length >= 200, `the catalogue (${NPC.CATEGORIES.length} categories, ${NPC.TEMPLATES.length} templates)`);
ok(NPC.CATEGORIES.every(c => SB.MODELS.includes(c.model) && NPC.GROUPS.some(g => g.id === c.group)), 'every category has a known trait model and group');
ok(NPC.TEMPLATES.every(t => NPC.CATEGORIES.some(c => c.id === t.category) && t.page !== undefined), 'every template is in a category, with a page');
ok(new Set(NPC.TEMPLATES.map(t => t.id)).size === NPC.TEMPLATES.length, 'template ids are unique');
ok(NPC.ADVANTAGES.length === 57 && NPC.CHARMS.length >= 70, `Special Advantages (${NPC.ADVANTAGES.length}) and Charms (${NPC.CHARMS.length})`);
const bull = NPC.TEMPLATES.find(t => t.name === 'Bull');
ok(bull && bull.attrs.strength === 5 && Array.isArray(bull.health) && bull.attacks.length === 3, 'a book stat block, in numbers (the bull)');
ok(NPC.TEMPLATES.some(t => Object.values(t.attrs || {}).some(Array.isArray)), 'templates keep ranges');

// ── Cleaning ──
const clean = SB.sanitize({ model: 'dragon', attrs: { strength: 99999, dexterity: [3, 1], wits: 'x', luck: 5 },
  abilities: [['Brawl', 3], ['Athletics', 2, 'Climbing'], ['', 2], ['Hacking', [2, 4]]], pools: { rage: 6, mana: 9 },
  health: ['OK', 'OK', '-1', 'Destroyed'], attacks: ['Claw Str+1 aggravated'], charms: [{ id: 'airt-sense' }, {}],
  advantages: [{ id: 'armor', points: 3 }], notes: ['x'.repeat(900)] });
ok(clean.model === 'mortal', 'an unknown model becomes mortal');
ok(clean.attrs.strength === 100 && JSON.stringify(clean.attrs.dexterity) === '[1,3]' && clean.attrs.wits === undefined && clean.attrs.luck === undefined, 'ratings are clamped, ranges ordered, junk dropped');
ok(clean.abilities.length === 3 && clean.abilities[1][2] === 'Climbing', 'abilities keep specialties, drop blanks');
ok(clean.pools.rage === 6 && clean.pools.mana === undefined, 'only known pools');
ok(clean.charms.length === 1 && clean.advantages[0].points === 3 && clean.notes[0].length === 400, 'powers and notes are cleaned');
const cols = SB.columns(clean);
ok(cols.strength === 100 && cols.dexterity === 2 && cols.talents.brawl === 3 && cols.talents.athletics === 2, 'fixed numbers fill the columns (a range gives its midpoint)');

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const sb = { model: 'animal', category: 'animals', template: 'bull-animals', attrs: { strength: 5, dexterity: 2, stamina: 5, perception: 2, intelligence: 1, wits: 2 },
      abilities: [['Alertness', 2], ['Brawl', 2], ['Intimidation', 3]], willpower: 2, attacks: ['Gore Str+1 lethal'] };

    // ── A Storyteller's library ──
    as(st);
    const lib = await j('POST', '/api/characters', { name: 'Old Brutus', character_type: 'statblock', is_npc: 1, statblock: sb });
    ok(lib.s === 201 || lib.s === 200, `a stat block goes in the library (${lib.s})`);
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(lib.b.id);
    ok(row.is_npc === 1 && row.chronicle_id === null && row.character_type === 'statblock', '…an NPC, in no chronicle');
    ok(row.strength === 5 && row.wits === 2 && row.willpower === 2 && JSON.parse(row.talents).brawl === 2, '…with its numbers in the columns');
    ok(JSON.parse(row.statblock).attacks[0] === 'Gore Str+1 lethal' && row.build_mode === 'free', '…and its stat block kept');
    const notNpc = await j('POST', '/api/characters', { name: 'Sneaky', character_type: 'statblock', statblock: sb });
    ok(notNpc.s === 400, `a stat block that isn’t an NPC is refused (${notNpc.s})`);
    const list = await j('GET', '/api/characters');
    const mine = (Array.isArray(list.b) ? list.b : list.b.characters || []).find(c => c.id === lib.b.id);
    ok(mine && mine.sb_model === 'animal' && mine.sb_category === 'animals' && mine.is_npc === 1, 'the roster lists it with its model and category');

    // ── Editing ──
    const put = await j('PUT', '/api/characters/' + lib.b.id, { statblock: { ...sb, attrs: { ...sb.attrs, strength: 6 } } });
    ok(put.s === 200 && db.prepare('SELECT strength FROM characters WHERE id = ?').get(lib.b.id).strength === 6, `editing it moves the columns too (${put.s})`);
    const rename = await j('PUT', '/api/characters/' + lib.b.id, { name: 'Brutus' });
    ok(rename.s === 200 && JSON.parse(db.prepare('SELECT statblock FROM characters WHERE id = ?').get(lib.b.id).statblock).attrs.strength === 6, 'an edit that doesn’t touch the stat block leaves it be');

    // ── A template, and copies ──
    const tpl = await j('POST', `/api/characters/${lib.b.id}/copy`, { template: true, name: 'Angry bull' });
    ok(tpl.s === 201 && tpl.b.npc_template === 1 && tpl.b.chronicle_id === null && tpl.b.name === 'Angry bull', `saved as a template (${tpl.s})`);
    const rng = await j('PUT', '/api/characters/' + tpl.b.id, { statblock: { ...sb, attrs: { ...sb.attrs, strength: [4, 6] } } });
    const trow = db.prepare('SELECT strength, statblock FROM characters WHERE id = ?').get(tpl.b.id);
    ok(rng.s === 200 && trow.strength === 5 && JSON.stringify(JSON.parse(trow.statblock).attrs.strength) === '[4,6]', 'a template keeps its range; the column has the midpoint');

    const chron = (await j('POST', '/api/chronicles', { name: 'Night Shift' })).b;
    const into = await j('POST', `/api/characters/${lib.b.id}/copy`, { npc_chronicle_id: chron.id });
    ok(into.s === 201 && into.b.chronicle_id === chron.id && into.b.is_npc === 1 && into.b.npc_template === 0, `copied into the Storyteller’s chronicle (${into.s})`);
    ok(db.prepare('SELECT COUNT(*) n FROM characters WHERE name = ?').get('Brutus').n === 2, '…the library copy stays');
    as(pl);
    const theirs = await j('POST', `/api/characters/${lib.b.id}/copy`, {});
    ok(theirs.s === 403, `someone else can’t copy it (${theirs.s})`);
    const mine2 = (await j('POST', '/api/characters', { name: 'My cop', character_type: 'statblock', is_npc: 1, statblock: { model: 'mortal' } })).b;
    const steal = await j('POST', `/api/characters/${mine2.id}/copy`, { npc_chronicle_id: chron.id });
    ok(steal.s === 403, `a player can’t put NPCs in someone else’s chronicle (${steal.s})`);
    const pc = (await j('POST', '/api/characters', { name: 'Pat', character_type: 'awakened', is_draft: 1 })).b;
    ok((await j('POST', `/api/characters/${pc.id}/copy`, {})).s === 404, 'a player’s character is never copied this way');
    const turn = await j('PUT', `/api/characters/${pc.id}`, { character_type: 'statblock', statblock: sb });
    ok(turn.s === 400, `a player’s character can’t become a stat block (${turn.s})`);
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed'); process.exit(fails ? 1 : 0);
});
