// Prism of Focus rules: how tenets that disagree about a Practice are settled,
// and when tenets stop limiting Arete.
// Usage: node tools/prism-rules-test.js [app dir]
const path = require('path');
const P = require(path.join(path.resolve(process.argv[2] || path.join(__dirname, '..', 'app')), 'public/js/data-prism.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const preset = id => P.presetById(id).tenets, by = (tenets, p) => P.association(tenets, p, false);

// Every practice of every book paradigm follows the majority of its three tenets
let cells = 0, wrong = 0; const splits = { associated: 0, limited: 0, neutral: 0 };
for (const pr of P.PARADIGM_PRESETS) for (const p of P.PRACTICES) {
  const n = P.associationTally(pr.tenets, p.id), got = by(pr.tenets, p.id); cells++;
  if (got !== (n.for > n.against ? 'associated' : n.against > n.for ? 'limited' : 'neutral')) wrong++;
  if (n.for && n.against) splits[got]++;
}
ok(!wrong && cells === 43 * 31, `the majority decides in all ${cells} cases`);
ok(splits.associated === 10 && splits.limited === 10 && splits.neutral === 140, `where a book paradigm's tenets disagree: 10 associated, 10 limited, 140 even (${Object.values(splits)})`);

// Cases the book prints (pp. 20-30), by paradigm name
const named = n => P.PARADIGM_PRESETS.find(x => x.name.replace(/’/g, "'").startsWith(n)).tenets;
ok(by(named('Aliens Make Us'), 'dominion') === 'associated', 'two tenets for Dominion and one against: Associated, as printed');
ok(by(named('Divine Order'), 'reality_hacking') === 'associated' && by(named('Ancestor Veneration'), 'god_bonding') === 'associated', 'and the same for Reality Hacking and God-Bonding');
ok(by(named('A Holographic Reality'), 'bardism') === 'limited', 'one for Bardism and two against: Limited, as printed');
ok(by(named('A Mechanistic Cosmos'), 'crazy_wisdom') === 'neutral', 'one each: neutral');

// The player's report: plenty of support, one tenet against
const t = { metaphysical: 'rational_universe', personal: 'greater_understanding', ascension: 'full_knowledge', social_role: 'i_illuminate', openness: 'open_paradigm' };
const n = P.associationTally(t, 'hypertech');
ok(n.for === 4 && n.against === 1 && by(t, 'hypertech') === 'associated', `four tenets for Hypertech and one against is Associated (${n.for} to ${n.against})`);
ok(P.association({ metaphysical: 'fall_from_grace', ascension: 'annihilation_is_freedom' }, 'medicine_work', true) === 'associated', 'a faction’s own Practice is always Associated');
ok(by({}, 'alchemy') === 'neutral' && by({ metaphysical: 'nonsense' }, 'alchemy') === 'neutral', 'no tenets, or unknown ones: neutral');

// Arete (p. 15; the example mage with five tenets goes on to Arete 6)
const cap = k => P.areteCap(Object.fromEntries(Object.entries({ ...t, epistemology: 'mystical_insights' }).slice(0, k)));
ok([3, 4].every(k => cap(k) === k), 'three or four tenets cap Arete at three or four');
ok(cap(5) === 10 && cap(6) === 10, 'five tenets lift the limit');

// Rotes (p. 32): cost, points and dice
const dots = (raw, sp) => P.roteDots({ spheres_raw: raw }, sp);
ok(dots('Life 3, Matter 3, Prime 2') === 8, 'the book’s example: Life 3, Matter 3, Prime 2 costs 8');
ok(dots('Forces 3, Prime 2, optional Mind 4') === 5 && dots('Matter 2 optional Mind 2') === 2, 'optional Spheres are free');
ok(dots('Spirit 3 or Correspondence 2') === 2 && dots('Spirit 3 or Correspondence 2', { spirit: 3 }) === 3, 'a choice of Spheres: the one you can cast, else the cheapest');
ok(dots('Forces 4, Prime 2 OR Correspondence 2, Forces 2') === 4 && dots('3 Life, 3 Mind, and 3-4 Time; possibly just 3 Life') === 9 && dots('Dimensional Science 3, Data 1') === 4, 'other ways of writing them');
const seed = require(path.join(path.resolve(process.argv[2] || path.join(__dirname, '..', 'app')), 'server/rotes-seed.json'));
const plain = seed.filter(r => !/\bOR\b|possibly|substitute|often with|and\/or/.test(r.spheres_raw));
const stored = r => JSON.parse(r.spheres_parsed || '[]').filter(x => x.required).reduce((s, x) => s + Math.min(...x.alternatives.map(a => a.min)), 0);
const off = plain.filter(r => dots(r.spheres_raw) !== stored(r));
ok(seed.every(r => dots(r.spheres_raw) > 0) && off.length <= plain.length * 0.02, `the Grimoire’s rotes are all readable, and agree with their stored Spheres (${plain.length - off.length} of ${plain.length})`);
ok(P.roteCost({ spheres_raw: 'Life 3, Mind 2', taught: true }) === 3 && P.roteCost({ spheres_raw: 'Life 3', dots: 6 }) === 6, 'half cost rounds up; a number set by hand wins');
const mage = { spheres: {}, freebie_spent: { 'Rote points': 2 }, xp_log: [{ type: 'spend', trait_group: 'rote_points', cost: 1 }, { type: 'award', amount: 5 }], rotes: [{ spheres_raw: 'Life 3, Matter 3, Prime 2' }, { spheres_raw: 'Mind 2', taught: true }],
  intelligence: 3, knowledges: { esoterica: 2 }, practice_ratings: { alchemy: 2 } };
const rp = P.rotePoints(mage);
ok(rp.total === 6 + 8 + 3 && rp.used === 9 && rp.left === 8, `6 to start, 4 a freebie, 3 an XP (${rp.used} of ${rp.total})`);
ok(P.rotePoints(mage, { rotePoints: 0 }).total === 11, 'a chronicle can set the starting points, even to none');
const rr = { spheres_raw: 'Matter 3', practice: 'alchemy', attribute: 'intelligence', ability: 'esoterica' };
ok(P.rotePool(mage, rr).dice === 5 && P.rotePool(mage, { ability: 'esoterica' }) === null, 'a rote rolls Attribute + Ability');
ok(/Needs Alchemy 3 \(have 2\)/.test(P.roteProblems(mage, rr).join()) && !P.roteProblems(mage, { ...rr, spheres_raw: 'Matter 2' }).length && P.roteProblems(mage, { ...rr, spheres_raw: 'Matter 2', ability: 'brawl' }).length === 1, 'the Practice must be high enough, and the Ability one of its own');
console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
