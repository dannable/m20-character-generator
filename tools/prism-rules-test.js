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
console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
