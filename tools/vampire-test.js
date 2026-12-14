// Test for V20 vampires (NPC-VAMPIRE-PLAN-2026-12-14, phase 4): the creation
// and experience arithmetic (js/vampire-rules.js), the server's cleaning of a
// vampire's traits (server/vampire.js), and the routes: a vampire is an NPC
// for now, its traits are mirrored into the shared columns, and a chronicle's
// Storyteller reads its vampires and stat blocks with their JSON parsed.
// Usage: node tools/vampire-test.js <app dir>
const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vampire-test-'));
process.env.DATA_DIR = tmp;
const R = require(path.join(root, 'public/js/vampire-rules.js'));
const S = require(path.join(root, 'server/vampire.js'));

// ── The rules ──
const v = R.blank('brujah');
ok(v.attrs.strength === 1 && v.virtues.courage === 1 && 'potence' in v.disciplines, 'a blank Brujah: Attributes at 1, starting Virtues, its Clan Disciplines');
ok(R.blank('nosferatu').attrs.appearance === 0 && R.noAppearance({ clan: 'nosferatu' }), 'a Nosferatu’s Appearance is 0');
Object.assign(v.attrs, { strength: 4, dexterity: 3, stamina: 3, charisma: 3, manipulation: 2, appearance: 2, perception: 2, intelligence: 2, wits: 2 });
let c = R.creation(v);
ok(c.sections.attributes.groups.physical.free === 7 && c.sections.attributes.groups.social.free === 5 && c.sections.attributes.freebies === 0, 'Attributes: the most-spent group takes the 7');
v.attrs.wits = 4;
c = R.creation(v);
ok(c.sections.attributes.freebies === 5, `one dot over costs 5 freebies (${c.sections.attributes.freebies})`);
v.abilities = { brawl: 3, alertness: 2, athletics: 3, intimidation: 3, streetwise: 2, melee: 3, firearms: 2, drive: 2, stealth: 2, academics: 2, politics: 2, occult: 1, investigation: 4 };
c = R.creation(v);
ok(c.sections.abilities.above3 === 1 && c.sections.abilities.freebies === 2 * (3 + 1), `a fourth dot is always a freebie, and so is a dot past the allotment (${c.sections.abilities.freebies})`);
v.disciplines = { celerity: 1, potence: 2, presence: 0, dominate: 1 };
c = R.creation(v);
ok(c.sections.disciplines.freebies === 7, 'three Clan Discipline dots are free; an out-of-clan dot costs 7');
ok(R.creation({ ...v, clan: 'caitiff', disciplines: { dominate: 2, auspex: 1 } }).sections.disciplines.freebies === 0, 'a Caitiff’s three dots can be any Disciplines');
v.backgrounds = { generation: 3, herd: 3 };
ok(R.generation(v) === 10 && R.blood(v).max === 13 && R.blood(v).perTurn === 1, 'Generation 3 makes a 10th-generation vampire with 13 blood');
ok(R.generation({ ...v, generation: 6 }) === 6 && R.blood({ ...v, generation: 6 }).maxTrait === 7, 'a set Generation wins over the Background');
v.virtues = { conscience: 3, self_control: 3, courage: 5 };
c = R.creation(v);
ok(c.sections.backgrounds.freebies === 1 && c.sections.virtues.freebies === 2, 'Backgrounds over 5 cost 1 a dot; Virtues over 7 cost 2');
ok(R.derived(v).morality === 6 && R.derived(v).willpower === 5, 'Humanity is Conscience + Self-Control; Willpower is Courage');
const path_ = { ...v, morality: 'path_of_caine', virtues: { conviction: 4, instinct: 4, courage: 3 } };
ok(R.morality(path_).virtues.join() === 'conviction,instinct,courage' && R.derived(path_).morality === 5, 'a Path uses its own Virtues, and starts at 5 at most');
ok(R.creation({ ...v, merits: ['acute-sense'], flaws: ['deep-sleeper'] }).freebies.bonus >= 1, 'Flaws give freebies back');
v.snapshot = JSON.parse(JSON.stringify(v));
v.disciplines.potence = 4; v.attrs.strength = 5; v.abilities.science = 1;
const xp = R.xpSince(v);
ok(xp.total === 2 * 5 + 3 * 5 + 4 * 4 + 3, `experience at p. 124 costs (${xp.total}: ${xp.rows.map(r => r.label + ' ' + r.cost).join(', ')})`);
ok(R.xpBetween({ disciplines: {} }, { clan: 'brujah', disciplines: { dominate: 2 } }).total === 10 + 7, 'a new out-of-clan Discipline: 10, then current × 7');
ok(R.ageOf(300).id === 'elder' && R.ageOf(10).id === 'neonate', 'the V20 age bands');

// ── Cleaning ──
const dirty = { clan: 'nope', attrs: { strength: 99, bogus: 3 }, abilities: { brawl: 3, flying: 5 }, disciplines: { potence: 2, made_up: 3 },
  primary: { thaumaturgy: 'path-of-blood', necromancy: 'not-a-path' }, paths: [{ discipline: 'thaumaturgy', id: 'path-of-blood', rating: 2 }, { discipline: 'thaumaturgy', id: 'elemental-mastery', rating: 9 }],
  rituals: [{ discipline: 'thaumaturgy', id: 'bind-the-accusing-tongue' }, { discipline: 'thaumaturgy', id: 'bind-the-accusing-tongue' }, { discipline: 'x', id: 'y' }],
  merits: ['acute-sense', 'deep-sleeper', 'nope'], flaws: ['deep-sleeper', 'acute-sense'], virtues: { conscience: 9, wisdom: 2 }, morality: 'path_of_nowhere',
  elder: { auspex: ['Clairvoyance', 'Not a power'] }, generation: 1, notes: '<script>', mode: 'weird', snapshot: { attrs: { strength: 2 }, snapshot: { deep: 1 } } };
const clean = S.sanitize(dirty);
ok(clean.clan === '' && clean.attrs.strength === 10 && !('bogus' in clean.attrs) && clean.attrs.wits === 1, 'unknown clan dropped; ratings clamped; missing Attributes at 1');
ok(clean.abilities.brawl === 3 && !('flying' in clean.abilities) && !('made_up' in clean.disciplines), 'unknown Abilities and Disciplines dropped');
ok(clean.primary.thaumaturgy === 'path-of-blood' && !clean.primary.necromancy, 'a primary path must be one of its Discipline’s');
ok(clean.paths.length === 1 && clean.paths[0].id === 'elemental-mastery' && clean.paths[0].rating === 5, 'a secondary path is not the primary, and stops at 5');
ok(clean.rituals.length === 1, 'rituals: known, once each');
ok(clean.merits.join() === 'acute-sense' && clean.flaws.join() === 'deep-sleeper', 'Merits and Flaws in the right lists');
ok(clean.virtues.conscience === 5 && !('wisdom' in clean.virtues) && clean.morality === 'humanity', 'Virtues stop at 5; an unknown Path is Humanity');
ok(clean.generation === 3 && clean.mode === 'guided' && !('notes' in clean), 'Generation 3 at least; the mode is guided or free; unknown fields go');
ok(!('elder' in clean) || (clean.elder.auspex || []).every(n => n !== 'Not a power'), 'elder powers must be the Discipline’s');
ok(clean.snapshot && !clean.snapshot.snapshot, 'a snapshot is cleaned and holds no snapshot of its own');

// ── Routes ──
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const bcrypt = require(path.join(root, 'node_modules/bcryptjs'));
const mk = (u, role = 'user') => db.prepare(`INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)`).run(u, u + '@example.test', bcrypt.hashSync('x', 4), role).lastInsertRowid;
const ST = mk('st'), PL = mk('pl');
const app = express(); app.use(express.json({ limit: '2mb' }));
let sess = { userId: ST, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/characters', require(path.join(root, 'server/routes/characters.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const chron = (await j('POST', '/api/chronicles', { name: 'Chicago by Night' })).b;
    const body = { name: 'Lodin', character_type: 'vampire', vampire: { ...R.blank('ventrue'), attrs: { ...R.blank('ventrue').attrs, strength: 2, wits: 3 }, abilities: { leadership: 4, firearms: 2 },
      backgrounds: { generation: 4 }, virtues: { conscience: 2, self_control: 4, courage: 3 }, sect: 'camarilla', nature: 'architect' } };
    let r = await j('POST', '/api/characters', body);
    ok(r.s === 400 && /NPC/.test(r.b.error || ''), `a vampire player character is refused for now (${r.s})`);
    r = await j('POST', '/api/characters', { ...body, is_npc: 1, npc_chronicle_id: chron.id });
    ok(r.s === 201 || r.s === 200, `a vampire NPC in a chronicle (${r.s})`);
    const id = r.b.id;
    r = await j('GET', `/api/characters/${id}`);
    const ch = r.b;
    ok(ch.character_type === 'vampire' && ch.vampire?.clan === 'ventrue' && ch.vampire.sect === 'camarilla', 'its traits come back as JSON');
    ok(ch.strength === 2 && ch.wits === 3 && ch.talents.leadership === 4 && ch.skills.firearms === 2 && ch.willpower === 3 && ch.humanity === 6 && ch.nature === 'architect',
      'Attributes, Abilities, Willpower, Humanity and Nature are mirrored for rolls');
    r = await j('PUT', `/api/characters/${id}`, { vampire: { ...ch.vampire, disciplines: { dominate: 3, fortitude: 1, presence: 0 }, willpower: 6 } });
    ok(r.s === 200, 'a write');
    r = await j('GET', `/api/characters/${id}`);
    ok(r.b.vampire.disciplines.dominate === 3 && r.b.willpower === 6, 'updates the traits and the mirror');
    r = await j('PUT', `/api/characters/${id}`, { notes: 'A Prince.' });
    ok(r.s === 200 && (await j('GET', `/api/characters/${id}`)).b.vampire.disciplines.dominate === 3, 'a write that doesn’t touch the traits leaves them alone');
    r = await j('PUT', `/api/characters/${id}`, { character_type: 'awakened' });
    const asMage = (await j('GET', `/api/characters/${id}`)).b;
    ok(r.s !== 200 || asMage.character_type !== 'awakened' || !asMage.vampire, 'a vampire turned into a mage doesn’t keep its vampire traits');
    if (asMage.character_type === 'awakened') await j('PUT', `/api/characters/${id}`, { character_type: 'vampire', vampire: ch.vampire });
    // The chronicle's member route parses it (and stat blocks)
    const sb = (await j('POST', '/api/characters', { name: 'Ghoul', character_type: 'statblock', is_npc: 1, npc_chronicle_id: chron.id, statblock: { model: 'mortal', attrs: { strength: 3 } } })).b;
    r = await j('GET', `/api/chronicles/${chron.id}/members/${id}`);
    ok(r.s === 200 && typeof r.b.vampire === 'object' && r.b.vampire?.clan === 'ventrue', 'the chronicle’s view of a vampire has its traits parsed');
    r = await j('GET', `/api/chronicles/${chron.id}/members/${sb.id}`);
    ok(r.s === 200 && typeof r.b.statblock === 'object' && r.b.statblock?.attrs?.strength === 3, 'and a stat block’s');
    // The library and copies
    r = await j('POST', '/api/characters', { ...body, name: 'Library Lick', is_npc: 1 });
    ok(r.s === 201 || r.s === 200, 'a library vampire');
    const lib = r.b.id;
    r = await j('POST', `/api/characters/${lib}/copy`, { npc_chronicle_id: chron.id });
    ok(r.s === 201 && r.b.vampire?.clan === 'ventrue' && r.b.chronicle_id === chron.id, 'copied into a chronicle with its traits');
    r = await j('GET', '/api/characters');
    const rows = Array.isArray(r.b) ? r.b : r.b.characters;
    ok(rows.some(x => x.id === lib && x.vp_clan === 'ventrue'), 'the list names a vampire’s clan');
    sess = { userId: PL, role: 'user' };
    r = await j('GET', `/api/characters/${id}`);
    ok(r.s === 403 || r.s === 404, `a player can’t open the Storyteller’s vampire (${r.s})`);
  } catch (e) { fails++; console.log('FAIL exception', e.stack); }
  finally {
    srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
});
