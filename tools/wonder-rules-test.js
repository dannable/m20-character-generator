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

// ── Owned, and in play ──
const mage = { character_type: 'awakened', arete: 3, quintessence: 10, paradox: 4, wonders: [{ name: 'Lamp' }, { name: 'Lamp' }, { name: '' }],
  gear: [{ name: 'Rope' }, { name: 'Ring', wonder: { id: 'r1', custom: { design: { type: 'talisman', arete: 3, effects: [fx({ forces: 3 })] } } } }] };
ok(W.owned(mage).map(o => o.key).join() === 'b:Lamp,b:Lamp#2,g:r1', 'bought and found Wonders are both owned, and ordinary gear isn’t one');
const T = (o, cat, st) => W.traits(o, cat, st), design = d => T({ custom: { design: d } });
const ring = T(W.owned(mage)[2]);
ok(ring.rolls === 'own' && ring.pool === 3 && ring.holds === 15 && ring.rank === 3 && ring.fixed, 'a design says what it rolls and holds');
const lamp = T({}, { type: 'Unknown', arete: 2, quintessence: 12, background_cost: 5 });
ok(lamp.rolls === 'own' && lamp.pool === 2 && lamp.holds === 12 && lamp.rank === 2 && !lamp.fixed, 'a book Wonder uses its printed Arete and Quintessence');
const vague = T({}, { type: 'Unknown', arete: { min: 2, max: 5 }, quintessence: { text: '10 or 15' } });
ok(vague.pool === null && vague.unsure.join() === 'Arete 2–5,Quintessence 10 or 15' && /Arete first/.test(W.unusable({ ...vague, rolls: 'own' }, W.stateOf(vague), mage)), 'a range is left for the player to settle');
ok(T({}, { arete: { min: 2, max: 5 } }, { set: { arete: 4 } }).holds === 20, 'and once settled it holds 5 for each point');
ok(T({}, { type: 'Black Book' }).type === 'grimoire' && T({}, { type: 'Periapt', background_cost: 5 }).holds === 10 && T({}, null).rolls === null, 'a Black Book is a Grimoire, a Periapt holds 5 a dot, and an unknown one nothing');
ok(T({ custom: { design: { type: 'talisman', arete: 2 } } }, null, { set: { arete: 9 } }).pool === 2, 'a design can’t be overruled from the sheet');
const fresh = W.stateOf(ring);
ok(fresh.q === 15 && fresh.p === 0 && !fresh.broken && W.stateOf(design({ type: 'gadget', arete: 2 })).uses === 10, 'a new Wonder is full, and a batch has ten');
const per = design({ type: 'periapt', dots: 2 });
ok(W.stateOf(per, { p: 4, q: 10 }).q === 6, 'Paradox takes up room in a Periapt');
ok(W.stateOf(ring, { p: 4, q: 15 }).q === 15 && W.soaks(ring) && !W.soaks(per), 'but not in a Talisman, which can take its user’s');

ok(['coincidental', 'vulgar', 'witnessed'].map(x => W.paradoxOf(x, 'success', 4)).join() === '0,1,1' && ['coincidental', 'vulgar', 'witnessed'].map(x => W.paradoxOf(x, 'botch', 4)).join() === '4,5,10' && W.paradoxOf('witnessed', 'failure', 4) === 0, 'Paradox follows the chart: the book’s rank 4 botches make 4, 5 and 10');
let u = W.afterUse(ring, fresh, mage, { situation: 'vulgar', outcome: 'success', rank: 3, by: 'wonder', spend: 1 });
ok(u.state.q === 14 && u.state.p === 1 && u.paradox === 4, 'a use spends a charge, and the Wonder takes the Paradox');
u = W.afterUse(ring, { ...fresh, q: 16 }, { ...mage, quintessence: 14, paradox: 5 }, { situation: 'vulgar', outcome: 'botch', rank: 3, by: 'user', spend: 0 });
ok(u.state.p === 0 && u.paradox === 9 && u.quintessence === 11, 'or its user does, which pushes Quintessence off their wheel');
u = W.afterUse(ring, { ...fresh, p: 15 }, mage, { situation: 'vulgar', outcome: 'success', rank: 3 });
ok(u.state.broken && W.unusable(ring, u.state, mage), 'one point past what it holds destroys it');
ok(!W.afterUse(ring, { ...fresh, p: 14 }, mage, { situation: 'vulgar', outcome: 'success', rank: 3 }).state.broken, 'exactly full does not');
u = W.afterUse(ring, fresh, { character_type: 'mortal' }, { situation: 'vulgar', outcome: 'success', rank: 3, by: 'user' });
ok(u.state.p === 1 && u.paradox === 0, 'a Sleeper gets no choice: the Wonder takes it');
const charm = design({ type: 'charm', arete: 2, effects: [fx({ forces: 3 })] });
u = W.afterUse(charm, W.stateOf(charm, { uses: 1 }), mage, { situation: 'vulgar', outcome: 'success', rank: 3, by: 'wonder' });
ok(u.state.uses === 0 && u.paradox === 5 && /None/.test(W.unusable(charm, u.state, mage)), 'a Charm is used up, and can’t absorb Paradox');
const art = design({ type: 'artifact', effects: [fx({ mind: 2 })] });
ok(W.unusable(art, W.stateOf(art), mage) === '' && /Awakened/.test(W.unusable(art, W.stateOf(art), { character_type: 'sorcerer' })), 'an Artifact works only for the Awakened');
const clean = W.cleanStates({ 'b:Lamp': { q: -4, p: '7', uses: 5000, evil: 1, notes: 'x'.repeat(5000), set: { type: 'constructor', arete: 99, holds: '' } }, __proto__: { q: 1 }, junk: { q: 1 }, 'g:1': 4 });
ok(Object.keys(clean).join() === 'b:Lamp' && JSON.stringify({ ...clean['b:Lamp'], notes: 0 }) === '{"q":0,"p":7,"uses":999,"notes":0,"set":{"arete":10}}' && clean['b:Lamp'].notes.length === 1000 && JSON.stringify(W.cleanStates([1])) === '{}', 'what is stored is cleaned');
console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
