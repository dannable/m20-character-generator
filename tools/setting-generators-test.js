// Test for the random NPC and place generators (WEB-PLAN-2026-12-04.md,
// step 6e): names follow the heritage and the setting's year, roles and place
// kinds follow the game line, hooks name the city's own factions and places,
// nothing anachronistic or left unfilled, and it all stays off the network.
// Usage: node tools/setting-generators-test.js <app dir>
const path = require('path'); const fs = require('fs');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const G = require(path.join(root, 'public/js/setting-generators.js'));
const types = JSON.parse(fs.readFileSync(path.join(root, 'public/data/setting-templates.json'), 'utf8')).place_types;
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const factions = [{ id: 1, name: 'Camarilla', line: 'vampire' }, { id: 2, name: 'Anarch Movement', line: 'vampire' },
  { id: 3, name: 'Order of Hermes', line: 'mage' }, { id: 4, name: 'Old Guard', line: 'vampire', archived: 1 }];
const places = [{ id: 7, name: 'Elysium' }, { id: 8, name: 'The Rack' }];
const rng = G.seeded(20261204);
const many = (n, f) => Array.from({ length: n }, f);

// Heritage and era
const irish = many(200, () => G.personName(rng, { heritage: 'irish', year: '1999' }));
const N = G.NAMES.irish, firsts = new Set([...N.old.m, ...N.old.f, ...N.new.m, ...N.new.f]);
ok(irish.every(p => [...firsts].some(f => p.name.startsWith(f + ' ')) && N.sur.some(x => p.name.endsWith(' ' + x))), 'a chosen heritage gives its own first names and surnames');
const oldOf = (list, h) => list.filter(p => [...G.NAMES[h].old.m, ...G.NAMES[h].old.f].includes(p.name.split(' ')[0])).length / list.length;
const y1920 = many(400, () => G.personName(rng, { heritage: 'anglo', year: '1920' })), y2020 = many(400, () => G.personName(rng, { heritage: 'anglo', year: '2020' }));
ok(oldOf(y1920, 'anglo') > 0.85 && oldOf(y2020, 'anglo') < 0.35, `the year leans the names (1920: ${Math.round(oldOf(y1920, 'anglo') * 100)}% old, 2020: ${Math.round(oldOf(y2020, 'anglo') * 100)}% old)`);
const mixed = new Set(many(300, () => G.personName(rng, { year: '1999' }).heritage));
ok(mixed.size >= 12, `"Any heritage" draws widely (${mixed.size} heritages in 300)`);

// NPCs
const vamps = many(300, () => G.npc({ line: 'vampire', factions, places, year: '1999', rng }));
ok(vamps.every(n => G.ROLES.vampire.includes(n.role) && n.line === 'vampire'), 'NPC roles come from the line');
ok(vamps.every(n => n.faction_id === 1 || n.faction_id === 2), 'an NPC ties to a faction of its line, never an archived one');
ok(vamps.every(n => n.name && n.public_text && n.notes && !/[{}]/.test(n.notes + n.public_text)), 'every NPC has a name, a manner and a hook, with nothing left unfilled');
ok(vamps.some(n => /Camarilla|Anarch Movement/.test(n.notes)) && vamps.some(n => /Elysium|The Rack/.test(n.notes)), 'hooks name the city’s own factions and places');
const lone = many(200, () => G.npc({ line: 'mage', factions: [], places: [], rng }));
ok(lone.every(n => n.faction_id === null && !/[{}]/.test(n.notes)), 'with no factions or places, hooks still read');
ok(many(50, () => G.npc({ line: 'nonsense', rng })).every(n => n.line === 'mortal' && G.ROLES.mortal.includes(n.role)), 'an unknown line falls back to mortals');
const old = many(400, () => G.npc({ line: 'werewolf', year: '1925', rng }));
ok(!old.some(n => G.SINCE[n.role] > 1925), 'no roles from after the setting’s year');

// Places
const ps = many(300, () => G.place({ line: 'vampire', factions, types, year: '1999', rng }));
const vtypes = new Set(G.placeTypes(types, 'vampire').map(t => t.name));
ok(ps.every(p => vtypes.has(p.kind) || G.MORTAL_KINDS.includes(p.kind)), 'place kinds come from the line’s sourcebook types (or ordinary buildings)');
ok(ps.filter(p => vtypes.has(p.kind)).length > 180, 'mostly the line’s own kinds');
ok(!ps.some(p => /district|Suburb|patrolled|Domain|no-man/i.test(p.kind)), 'no whole districts or territories as a place');
ok(!ps.some(p => /\(/.test(p.kind)), 'no bracketed examples in the kind');
ok(ps.every(p => p.controller_id === null || p.controller_id === 1 || p.controller_id === 2), 'a holder, if any, is a live faction of the line');
ok(ps.every(p => /^An? /.test(p.description) && p.description.endsWith('.') && p.notes && p.name), 'each has a name, a description and some trouble');
const skip = new Set(['elysium']);
ok(!many(300, () => G.place({ line: 'vampire', types, skip, rng })).some(p => p.kind === 'Elysium'), 'kinds the wizard skips are skipped here too');
const p1925 = many(400, () => G.place({ line: 'mortal', types, year: '1925', rng }));
ok(!p1925.some(p => G.SINCE[p.kind] > 1925 || Object.keys(G.SINCE).some(w => G.SINCE[w] > 1925 && p.description.includes(w))), 'no strip malls or expressways in 1925');

// Seeded: the same seed gives the same results
const a = G.npc({ line: 'mage', factions, places, rng: G.seeded(5) }), b = G.npc({ line: 'mage', factions, places, rng: G.seeded(5) });
ok(JSON.stringify(a) === JSON.stringify(b), 'a seeded generator repeats');

// No network: the module makes no requests
const src = fs.readFileSync(path.join(root, 'public/js/setting-generators.js'), 'utf8') + fs.readFileSync(path.join(root, 'public/js/setting-web-gen.js'), 'utf8');
ok(!/fetch\(|XMLHttpRequest|https?:\/\//.test(src.replace(/loadTemplates\(\)/g, '')), 'no external services');

console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
