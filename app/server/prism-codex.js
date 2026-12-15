// Encyclopedia entries for the Prism of Focus rules, in our own words. The
// numbers come from js/data-prism.js, which the builder and the sheet use.
'use strict';
const P = require('../public/js/data-prism.js');
const BOOK = 'PoF';
const C = P.COSTS, R = C.rotes;
const paras = (...p) => p.filter(Boolean).join('\n\n');
const id = k => `focus:${k}`;
const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];

function entries() {
  const out = [];
  const add = (key, title, page, o) => out.push({ type: 'focus', key, title, line: 'mage', group: o.group || 'Focus', tags: ['prism-of-focus'], aka: o.aka || [],
    summary: o.summary, text: o.text, stats: o.stats || [], levels: o.levels || [], refs: [{ book: BOOK, page, ...(o.to ? { to: o.to } : {}) }], rel: (o.rel || []).map(id) });

  add('prism-of-focus', 'Prism of Focus', 9, { aka: ['Prism', 'Prism mode'],
    summary: 'A different way to build a mage’s focus: a Paradigm made of Tenets, and Practices with ratings.',
    text: paras('In the core rules a Paradigm is a description and a Practice is something you have or don’t. Here a Paradigm is a set of beliefs, called Tenets, and each Practice is rated from 0 to 5.',
      'The two work on each other. What a mage believes makes some Practices easier for them and others harder.',
      'A chronicle can require this system, rule it out, or leave it to each player.'),
    rel: ['tenets', 'associated-and-limited', 'practice-ratings', 'rotes'] });

  add('tenets', 'Tenets', 15, { aka: ['Tenet rules', 'Paradigm Tenets'],
    summary: 'The beliefs a Paradigm is made of. Each answers one question about how the world works.',
    text: paras(`A mage needs ${words[C.minTenets]}: one Metaphysical, one Personal and one Ascension Tenet. Four more questions are optional, with at most one Tenet for each.`,
      'Taking a Tenet is free at any time, and often follows a Seeking. Changing your mind is not free: replacing or removing one costs experience equal to the number of Tenets you hold.',
      `Arete can be no higher than your number of Tenets until you hold ${words[C.areteUncappedAtTenets]}. After that, nothing limits it.`),
    stats: [['Adding one', 'Free'], ['Replacing or removing one', 'XP equal to your number of Tenets'], ['Arete limit', `Your number of Tenets, until you hold ${words[C.areteUncappedAtTenets]}`]],
    levels: P.TENET_CATEGORIES.map(c => ({ label: `${c.name}${c.required ? '' : ' (optional)'}`, text: c.question })), rel: ['associated-and-limited', 'prism-of-focus', 'heights-of-power'] });

  add('associated-and-limited', 'Associated and Limited Practices', 15, { aka: ['Associated Practice', 'Limited Practice', 'Associated', 'Limited'],
    summary: 'A Practice that suits your beliefs is at −1 difficulty. One that clashes with them is at +1.',
    text: paras('Every Tenet names the Practices it favours and the ones it works against. If your Tenets only favour a Practice, it is Associated for you. If they only work against it, it is Limited.',
      'When they disagree, the larger side wins. An even split cancels out and gives no modifier. The modifier is never more than 1, however many Tenets agree.',
      'The book only spells out the case of one Tenet against one. The majority rule is how its own example Paradigms come out.',
      'Your own faction’s specialized Practice is always Associated for you.'),
    stats: [['Associated', '−1 difficulty'], ['Limited', '+1 difficulty'], ['Even split', 'No modifier']], rel: ['tenets', 'practice-ratings', 'specialized-practices'] });

  add('practice-ratings', 'Practice ratings', 31, { aka: ['Practice dots', 'Rated Practices', 'Practice rating'],
    summary: 'How well a mage knows a Practice. It limits the rank of the effects they can work through it.',
    text: paras('A Practice can be used for effects up to its own rating. Three dots of Alchemy will carry a rank 3 effect, but not a rank 4 one, whatever your Spheres.',
      `Each dot of Arete up to five brings a free Practice dot, at creation and whenever Arete rises later. Each dot also needs ${words[C.abilityDotsPerPracticeDot]} dots among the Practice’s Associated Abilities.`,
      'A Practice may be rated above your Arete. You know the theory, but can’t use all of it yet.'),
    stats: [['Range', '0 to 5, or higher for an Archmage'], ['Extra dot at creation', `${C.practice.freebie} freebie`], ['New Practice', `${C.practice.xpNew} XP`], ['Raising one', 'XP equal to its current rating']],
    rel: ['associated-and-limited', 'specialized-practices', 'corrupted-practices', 'rotes', 'rituals'] });

  add('specialized-practices', 'Specialized Practices', 32, { to: 33, aka: ['Faction specialty', 'Specialized Practice'],
    summary: 'A faction’s own refined version of a common Practice, with an extra benefit.',
    text: paras('Most Traditions, Conventions and Crafts have one, and normally teach it only to their own. It has the base Practice’s benefit and penalty, and adds a benefit of its own.',
      'For rituals, Sanctums and Reality Zones it counts as its base Practice. Its user can also learn the base Practice’s rotes, but gets no extra benefit from them.',
      'For a member of its faction it is always Associated.'), rel: ['practice-ratings', 'associated-and-limited', 'corrupted-practices'] });

  add('corrupted-practices', 'Corrupted Practices', 33, { aka: ['Corrupted Practice'],
    summary: 'The Left-Handed version of a Practice. It offers a benefit, asks a price, and slowly takes over.',
    text: paras('The Nephandi use them most, but anyone can be tempted.',
      'After each use, roll the Practice’s rating against a difficulty of 3 plus the highest Sphere used. If it fails, you gain a dot of corrupted Resonance for that Practice.',
      'When that Resonance reaches the Practice’s rating, the corrupted version replaces the clean one. To undo it, you must learn the Practice again from nothing, up to the rating of the corrupted one.'),
    stats: [['Roll to resist', 'Practice rating, difficulty 3 + highest Sphere used']], rel: ['practice-ratings', 'specialized-practices'] });

  add('rotes', 'Rotes and rote points', 32, { aka: ['Rote points', 'Rote cost', 'Buying rotes'],
    summary: 'An effect practised until it comes out the same every time. It rolls an Attribute and an Ability instead of Arete.',
    text: paras('A rote belongs to one of your Practices, which must be rated high enough for the effect: at least the highest Sphere in it. You also fix how it is done, with which instruments.',
      'Choose an Attribute that fits, and one of that Practice’s Associated Abilities. You roll those two together for the rote, in place of Arete.',
      'A rote costs one point for each of its Sphere dots. Life 3, Matter 3 and Prime 2 comes to 8. It costs half if you learn it from a Mentor, Library or Grimoire rated at least one higher than its highest Sphere. Here, half a point rounds up.'),
    stats: [['Starting points', `${R.creationPoints}, unless the chronicle says otherwise`], ['With freebies', `${R.perFreebie} points each`], ['With experience', `${R.pointsPerXp} points for 1 XP`], ['Roll', 'Attribute + Ability']],
    rel: ['practice-ratings', 'rituals'] });

  add('sanctums-and-reality-zones', 'Sanctums and Reality Zones', 31, { to: 32, aka: ['Reality Zone', 'Sanctum Practices'],
    summary: 'Places where some Practices pass for coincidence, and others are vulgar.',
    text: paras('Each dot of the Sanctum Background gives the place a dot in some Practice. It is stocked for that Practice up to that rating, and effects that stay inside and use it are always coincidental.',
      'Each dot can also set the place against a different Practice. Subtract that rating from 6: effects of that rank or more, worked through that Practice, are vulgar there.',
      'A Reality Zone works in the same way on a larger scale. It rates Practices from −5 to 5. A positive rating makes effects up to that rank coincidental. A negative one makes the higher ranks vulgar.'),
    levels: [1, 2, 3, 4, 5].map(n => ({ label: `−${n}`, text: n === 1 ? 'Rank 5 effects are vulgar.' : `Effects of rank ${6 - n} and up are vulgar.` })), rel: ['practice-ratings', 'specialized-practices'] });

  add('rituals', 'Group rituals', 32, { aka: ['Ritual Master', 'Ritual roles'],
    summary: 'Mages who share a Practice can work together, under one Ritual Master.',
    text: paras('The group picks a Practice and a Ritual Master, usually whoever is best at it. The most successes the ritual can gather is the Master’s rating in the Practice times their Willpower.',
      'Someone with no dots in the Practice can still help by doing as they are told. They add one success to the total.',
      'Someone who has the Practice can supply a Sphere the ritual needs, if their rating is high enough for it. They also roll their own Arete, up to their rating in the Practice, and may spend Willpower and Quintessence.'),
    stats: [['Most successes', 'Master’s Practice × Willpower'], ['Helper without the Practice', '1 success'], ['Helper with it', 'Rolls Arete, up to their Practice rating']], rel: ['practice-ratings', 'rotes'] });

  add('heights-of-power', 'The Heights of Power', 127, { to: 129, group: 'Arete 6 and above', aka: ['Archmage', 'Exemplar', 'Oracle', 'Archmages'],
    summary: 'At Arete 6 a mage takes one of three paths, and can’t change it in this lifetime.',
    text: paras('This takes the place of the core rules for doing without instruments.',
      'A mage’s Ascension Tenet usually points to the path they take.'),
    levels: [
      { label: 'Archmage', text: 'Masters their focus and stays bound to it. Spheres can reach 6, and Practices can pass 5 up to the mage’s Arete. With the sixth dot of a Practice, one minor effect stops being vulgar for them, and they gain a dot of Resonance.' },
      { label: 'Exemplar', text: 'Gives themselves to one Sphere, which can reach 10. Every other Sphere is limited to 10 minus that rating, and to 5 at most. Lesser effects of that Sphere alone stop needing a focus. They lose social dice with ordinary people as it rises.' },
      { label: 'Oracle', text: 'Outgrows their focus. Effects whose Spheres are below their Arete minus 5 need no Practice, and they count as having every Practice at Arete minus 5. No Sphere can reach 6. Only this path leads to Ascension.' },
    ], rel: ['archmasteries', 'tenets', 'practice-ratings'] });

  add('archmasteries', 'Archmasteries', 129, { group: 'Arete 6 and above', aka: ['Archmastery', 'Archspheres'],
    summary: 'What a Sphere above 5 gives: ways to break magick’s usual limits.',
    text: paras('Each dot above 5 in a Sphere brings one. It applies whenever that Sphere is the main one in an effect. An Archmage can have one for each Sphere, an Exemplar several for theirs, and an Oracle none.'),
    levels: [['Area of Effect', 'Everyone in an area is a target; the size of the area sets the successes.'], ['Counter-Counterspell', 'Countering or unweaving the magick takes twice the successes.'],
      ['Doublecast', 'Two effects with the Sphere at once.'], ['Easier Conjunctions', 'The other Spheres needed are halved, rounded down.'], ['Efficient Quintessence', 'Quintessence and Tass costs are halved, and can fall to nothing.'],
      ['Extreme Specialization', 'Two dice for each dot of Arete when the specialty applies, in place of its usual bonus.'], ['Larger Dicepools', 'Rotes also add Arete to their dice.'],
      ['Paradox Magnet', 'For a scene, Paradox others gain with the Sphere falls on you.'], ['Permanence', 'Spend a permanent dot of Willpower to make an effect last.'],
      ['Shade Access', 'Roll Arete to step into the Sphere’s Shade Realm.'], ['Universal Specialization', 'The specialty applies to every effect with the Sphere.']].map(([label, text]) => ({ label, text })), rel: ['heights-of-power', 'rotes'] });
  return out;
}

module.exports = { entries };
