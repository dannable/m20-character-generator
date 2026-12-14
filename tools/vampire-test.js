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
{ // Ranked in the creator (builder standard, phase 2): the ranking decides, not the dots
  const ranked = R.creation({ ...v, priorities: { attributes: ['mental', 'social', 'physical'] } }).sections.attributes.groups;
  ok(ranked.mental.free === 7 && ranked.physical.free === 3 && ranked.physical.over === 4, `a ranking puts Mental first even with fewer dots (Physical over by ${ranked.physical.over})`);
  const bad = R.creation({ ...v, priorities: { attributes: ['mental', 'mental', 'physical'] } }).sections.attributes.groups;
  ok(bad.physical.free === 7, 'a malformed ranking falls back to the best order');
  const clean = S.sanitize({ ...v, priorities: { attributes: ['social', 'mental', 'physical'], abilities: ['knowledge', 'talent', 'skill'], junk: 1 } });
  ok(JSON.stringify(clean.priorities) === JSON.stringify({ attributes: ['social', 'mental', 'physical'], abilities: ['knowledge', 'talent', 'skill'] }), 'the server keeps a valid ranking');
  ok(!S.sanitize({ ...v, priorities: { attributes: ['x', 'y', 'z'] } }).priorities, 'and drops a bad one');
}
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
app.use('/api/export', require(path.join(root, 'server/routes/export.js')));
const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const chron = (await j('POST', '/api/chronicles', { name: 'Chicago by Night' })).b;
    const body = { name: 'Lodin', character_type: 'vampire', vampire: { ...R.blank('ventrue'), attrs: { ...R.blank('ventrue').attrs, strength: 2, wits: 3 }, abilities: { leadership: 4, firearms: 2 },
      backgrounds: { generation: 4 }, virtues: { conscience: 2, self_control: 4, courage: 3 }, sect: 'camarilla', nature: 'architect' } };
    let r = await j('POST', '/api/characters', body);
    ok(r.s === 201, `a stand-alone vampire player character (${r.s})`);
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

    // ── Players' vampires (phase 5) ──
    const pcBody = { name: 'Annabelle', character_type: 'vampire', is_draft: 1, vampire: { ...R.blank('brujah'), sect: 'anarch' } };
    r = await j('POST', '/api/characters', { ...pcBody, join_code: chron.join_code });
    ok(r.s === 400 && /allow vampire player characters/.test(r.b.error || ''), `a chronicle refuses a vampire until its Storyteller allows them (${r.s})`);
    sess = { userId: ST, role: 'user' };
    r = await j('PUT', `/api/chronicles/${chron.id}`, { rules: { vampire: { allowVampires: 'yes' } } });
    const stored = (await j('GET', `/api/chronicles/${chron.id}`)).b.rules;
    ok(r.s === 200 && stored?.vampire?.allowVampires === false, 'the rule stores only a true boolean');
    await j('PUT', `/api/chronicles/${chron.id}`, { rules: { vampire: { allowVampires: true } } });
    sess = { userId: PL, role: 'user' };
    r = await j('POST', '/api/characters', { ...pcBody, join_code: chron.join_code });
    ok(r.s === 201 && r.b.chronicle_id === chron.id && r.b.is_draft === 1, `allowed, it joins as a draft (${r.s} ${r.b.error || ''})`);
    const pcId = r.b.id;
    let pv = r.b.vampire;
    pv.disciplines = { celerity: 1, potence: 1, presence: 1 }; pv.backgrounds = { generation: 1, contacts: 2, resources: 2 };
    pv.snapshot = JSON.parse(JSON.stringify(pv));
    r = await j('PUT', `/api/characters/${pcId}`, { vampire: pv, is_draft: 0 });
    ok(r.s === 200 && r.b.is_draft === 0 && r.b.vampire?.snapshot?.disciplines?.potence === 1, `finishing creation writes directly and keeps the snapshot (${r.s})`);
    ok(!('xp_granted' in r.b.vampire), 'a player’s sheet grants itself no experience');
    pv = r.b.vampire;
    r = await j('PUT', `/api/characters/${pcId}`, { vampire: { ...pv, disciplines: { ...pv.disciplines, potence: 2 } } });
    ok(r.s === 400 && /costs 5 experience.*earned 0/.test(r.b.error || ''), `raising a trait needs earned experience (${r.s} ${r.b.error || ''})`);
    r = await j('POST', `/api/characters/${pcId}/xp/award`, { amount: 20 });
    ok(r.s === 403, 'a player can’t award their own experience in a chronicle');
    sess = { userId: ST, role: 'user' };
    r = await j('POST', `/api/chronicles/${chron.id}/grant-xp`, { amount: 20, note: 'Session one', character_ids: [pcId] });
    ok(r.s === 200 && db.prepare('SELECT xp_earned FROM characters WHERE id = ?').get(pcId).xp_earned === 20, `the Storyteller grants it (${r.s})`);
    sess = { userId: PL, role: 'user' };
    r = await j('PUT', `/api/characters/${pcId}`, { vampire: { ...pv, clan: 'toreador', backgrounds: { resources: 5 }, disciplines: { ...pv.disciplines, potence: 2 } } });
    ok(r.s === 200 && r.b.pending_edit_queued, `in a chronicle the raise goes to the Storyteller (${r.s} ${r.b.error || ''})`);
    const pe = db.prepare('SELECT char_snapshot FROM pending_edits WHERE character_id = ?').get(pcId);
    const prop = JSON.parse(JSON.parse(pe.char_snapshot).vampire);
    ok(prop.disciplines.potence === 2 && prop.clan === 'brujah' && prop.backgrounds.resources === 2, 'what it proposes keeps the clan and Backgrounds as created');
    // Stand-alone: the owner keeps their own experience, and the sheet saves directly
    r = await j('POST', '/api/characters', { ...pcBody, name: 'Solo' });
    const solo = r.b.id; let sv = r.b.vampire; sv.snapshot = JSON.parse(JSON.stringify(sv));
    r = await j('PUT', `/api/characters/${solo}`, { vampire: sv, is_draft: 0 }); sv = r.b.vampire;
    r = await j('POST', `/api/characters/${solo}/xp/award`, { amount: 12 });
    ok(r.s === 200 && r.b.xp_earned === 12, 'a stand-alone player adds their own experience');
    r = await j('PUT', `/api/characters/${solo}`, { vampire: { ...sv, attrs: { ...sv.attrs, strength: 2 }, abilities: { brawl: 1 }, virtues: { ...sv.virtues, courage: 2 } } });
    ok(r.s === 200 && r.b.strength === 2 && r.b.vampire.abilities.brawl === 1, `Strength 2 (4), a new Ability (3) and Courage 2 (2) fit 12 (${r.s} ${r.b.error || ''})`);
    r = await j('PUT', `/api/characters/${solo}`, { vampire: { ...r.b.vampire, attrs: { ...r.b.vampire.attrs, dexterity: 2 } } });
    ok(r.s === 400, 'one more Attribute dot (4) is more than earned');
    r = await j('GET', '/api/characters/attention-summary');
    ok((Array.isArray(r.b) ? r.b : []).some(x => x.id === solo && x.xp_remaining === 3), `the dashboard counts what is left to spend (${JSON.stringify(r.b)})`);
    r = await fetch(host + `/api/export/pdf/${solo}`);
    const pdf = Buffer.from(await r.arrayBuffer());
    ok(r.status === 200 && /V20 Character Sheet/.test(r.headers.get('content-disposition') || '') && pdf.slice(0, 5).toString() === '%PDF-', `a V20 PDF sheet (${r.status}, ${pdf.length} bytes)`);
    // The validator: the rule, and guided creation's freebies
    const CV = require(path.join(root, 'public/js/validate-character.js'));
    const over = { ...R.blank('brujah'), attrs: { ...R.blank('brujah').attrs, strength: 5, dexterity: 5, stamina: 5, charisma: 5, wits: 5 } };
    let res = CV.validate({ character_type: 'vampire', vampire: over }, {}, { creation: true, chronicle: true });
    ok(res.errors.some(e => e.code === 'vampire_barred') && res.errors.some(e => e.code === 'vampire_freebies'), 'barred where not allowed; freebies over in guided creation');
    res = CV.validate({ character_type: 'vampire', vampire: { ...over, mode: 'free' } }, { vampire: { allowVampires: true }, allowFreeBuild: false }, { creation: true, chronicle: true });
    ok(res.errors.length === 1 && res.errors[0].code === 'free_build_barred', 'Free Build has no budget, but a chronicle may bar it');
    ok(CV.validate({ character_type: 'vampire', vampire: over }, {}, { creation: true }).errors.every(e => e.code !== 'vampire_barred'), 'stand-alone is never barred');
  } catch (e) { fails++; console.log('FAIL exception', e.stack); }
  finally {
    srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
});
