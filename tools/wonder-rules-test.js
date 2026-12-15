// Wonder construction rules (Book of Secrets pp. 139–161), against the book's own worked examples.
// Usage: node tools/wonder-rules-test.js [app dir]
const path = require('path');
const W = require(path.join(path.resolve(process.argv[2] || path.join(__dirname, '..', 'app')), 'public/js/wonder-rules.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const fx = (spheres, name = 'It works') => ({ name, spheres });

let c = W.compute({ type: 'talisman', arete: 5, effects: [fx({ forces: 4, prime: 4 })] });
ok(c.dots === 4 && c.holds === 25 && c.price === 9, `a Forces 4/Prime 4 Talisman with Arete 5 is 4 dots, holds 25 and costs 9 (${c.dots}, ${c.holds}, ${c.price})`);
c = W.compute({ type: 'talisman', dots: 3, arete: 5, effects: [fx({ forces: 3 })] });
ok(c.investment === 15, `three dots with Arete 5 takes 15 successes (${c.investment})`);
c = W.compute({ type: 'device', effects: [fx({ correspondence: 3, time: 3 })] });
ok(c.investment === 9 && c.energy.quintessence === 15 && c.energy.successes === 9, 'a three-dot Wonder: 9 successes, 15 Quintessence');
ok(c.spheres.prime === 4 && c.spheres.time === 3 && c.willpower === 1 && c.personal, 'a Device needs Prime 4 as well as its Effects, and a point of Willpower');
ok(c.difficulty.vulgar === 8 && c.difficulty.coincidental === 7, 'base difficulty 8, or 7 in a Sanctum');
ok(W.compute({ type: 'device', arete: 4, effects: [fx({ forces: 3 })] }).energy.quintessence === 20, 'an extra point of Arete adds 5 Quintessence');
c = W.compute({ type: 'gadget', effects: [fx({ entropy: 3, matter: 2 })] });
ok(c.price === 3 && c.per === 10, `ten three-dot Gadgets cost 3 (${c.price})`);
ok(W.compute({ type: 'trinket', effects: [fx({ life: 3 })] }).price === 3, 'a Life 3 Trinket costs 3');
c = W.compute({ type: 'periapt', dots: 3 });
ok(c.holds === 15 && c.tass === 10 && !c.energy && c.spheres.matter === 5 && c.spheres.prime === 3, 'a three-dot Periapt holds 15, and is made from 10 Tass');
ok(W.compute({ type: 'matrix', living: true }).spheres.life === 5, 'a living Matrix needs Life 5');
ok(W.compute({ type: 'fetish', gnosis: 4, willing: true }).spheres.prime === 4 && !W.compute({ type: 'fetish', willing: true }).spheres.spirit && W.compute({ type: 'fetish' }).spheres.spirit === 4, 'a willing spirit needs Prime 4, an unwilling one Spirit 4');
ok(!W.compute({ type: 'fetish' }).energy, 'a Fetish takes no Quintessence');
c = W.compute({ type: 'primer' });
ok(c.minArete === 5 && c.willpower === 2 && c.foundation === 30, 'a Primer: Arete 5, two Willpower, 30 foundation successes');
ok(W.compute({ type: 'relic', dots: 5 }).paradox === 5, 'a five-dot living Wonder carries 5 permanent Paradox');
c = W.compute({ type: 'grimoire', dots: 2, benefits: 3 });
ok(c.price === 6 && c.investment === 12 && c.spheres.mind === 3, 'each benefit of a Grimoire past the first: +1 point, +3 successes');

// Features and flaws
const flawed = { type: 'artifact', dots: 1, effects: [fx({ mind: 1 })], flaws: [{ name: 'Cursed', points: 3 }] };
ok(W.compute(flawed).price === 2, 'flaws never take a Wonder below two points');
ok(W.compute({ ...flawed, type: 'charm' }).price === 1, 'a Charm may go lower, but is never free');
c = W.compute({ type: 'artifact', effects: [fx({ mind: 2 })], features: [{ name: 'Comes when called', points: 2 }] });
ok(c.price === 6 && c.investment === 9 && c.energy.quintessence === 20, 'a feature adds its points, 3 successes, and 5 Quintessence a point');
ok(W.warnings({ type: 'artifact', effects: [fx({ mind: 1 }), fx({ time: 1 })] }).some(w => /An Artifact has only one Effect/.test(w)), 'an Artifact with two Effects is remarked on');
ok(W.warnings({ type: 'talisman', dots: 1, effects: [fx({ mind: 1 }), fx({ time: 1 })] }).some(w => /at most 1 power\b/.test(w)), 'so are more powers than dots');
ok(W.warnings({ type: 'talisman', effects: [fx({ mind: 1 })] }).length === 0, 'a sound design has no warnings');
ok(W.compute({ type: 'talisman', dots: 2, points: 7 }).points === 7, 'the price can be set by hand');

// Who can make it
const l = W.lacks({ type: 'talisman', arete: 4, effects: [fx({ forces: 3 })] }, { arete: 3, spheres: { forces: 3, prime: 2 } });
ok(l.map(x => x.key).join() === 'prime,arete' && l[0].need === 4 && l[0].have === 2, 'a maker is told which Spheres and Arete are missing');
ok(!W.lacks({ type: 'trinket', effects: [fx({ matter: 2 })] }, { arete: 1, spheres: { matter: 2 } }).length, 'and nothing when they have what it takes');

// Bad input
ok(W.sanitize({ type: 'constructor' }) === null && W.sanitize(null) === null && W.sanitize({ type: 'toaster' }) === null, 'unknown types are refused');
const s = W.sanitize({ type: 'talisman', dots: 99, arete: -3, effects: [{ name: 'x'.repeat(900), spheres: { forces: 12, cake: 4, __proto__: { prime: 5 } } }, {}], features: [{ points: 2 }], evil: 1 });
ok(s.dots === 5 && s.arete === 1 && s.effects.length === 1 && s.effects[0].spheres.forces === 5 && !('cake' in s.effects[0].spheres) && s.effects[0].name.length === 200 && !s.features.length && !('evil' in s), 'a design is cleaned');

// Encyclopedia lines
for (const d of [
  { type: 'talisman', dots: 3, arete: 4, effects: [fx({ forces: 3, prime: 2 }, 'Calls lightning'), fx({ mind: 1 }, 'Glows near lies; hums [softly] (2)'), fx({}, 'Sings [badly]')], features: [{ name: 'Comes when called', points: 2 }], flaws: [{ name: 'Only at night', points: 1 }], points: 11 },
  { type: 'fetish', dots: 2, gnosis: 5, willing: true, effects: [fx({}, 'Hides the bearer')] },
  { type: 'gadget', effects: [fx({ life: 3 })], living: true, mode: 'any' }, { type: 'grimoire', dots: 4, skilled: true, benefits: 2 }, { type: 'periapt', dots: 5, living: true },
]) ok(JSON.stringify(W.compute(W.fromStats(W.toStats(d)))) === JSON.stringify(W.compute({ ...d, dots: W.compute(d).dots })), `a ${d.type} survives the trip to an encyclopedia page and back`);
{ const big = Object.fromEntries(W.SPHERES.map(s => [s, 5])), x = 'x'.repeat(200);
  const r = W.toStats({ type: 'device', dots: 5, arete: 10, effects: Array(8).fill(fx(big, x)), features: Array(6).fill({ name: x, points: 3 }), flaws: Array(6).fill({ name: x, points: 1 }), points: 30 });
  ok(r.length <= 30 && r.every(l => l[0].length <= 60 && l[1].length <= 300) && r.every(l => W.STAT_KEYS.includes(l[0].toLowerCase())), `the largest design fits on a page (${r.length} lines)`); }
ok(W.fromStats([['Type', 'Artifact'], ['Effect', 'two\nlines [Forces 2]']]).effects[0].name === 'two lines', 'a line break on a page does no harm');
ok(W.catalogue({ type: 'talisman', arete: 3, dots: 2 }).quintessence === '15' && W.catalogue(null).arete === '', 'lists show its Arete and Quintessence');
ok(W.fromStats([['Background cost', '3']]) === null, 'a page with no type has no design');
console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
