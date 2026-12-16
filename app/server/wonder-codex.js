// Encyclopedia entries for Wonders: each type, and how they are priced, used
// and made. Rules from the Book of Secrets (pp. 139–161), in our own words;
// the numbers come from js/wonder-rules.js, which the designer uses.
'use strict';
const W = require('../public/js/wonder-rules.js');
const C = require('../public/js/wonder-craft.js');
const BOS = 'M20 Book of Secrets';
const paras = (...p) => p.filter(Boolean).join('\n\n');
const id = k => `crafting:${k}`;
const sealText = d => W.spheresText(W.sealing(W.sanitize(d)));

const ABOUT = {
  talisman: 'The classic magic item: a flying carpet, an enchanted blade, a door to somewhere else. It carries its own Arete, so it casts its Effects itself, for anyone who believes in it and knows how to use it. The strongest tend to have a will of their own.',
  device: 'The same thing built from technology: powered armour, an impossible engine. It carries its own Arete, which technomancers call Enlightenment. Using one often takes a suitable Ability, and sometimes a roll.',
  artifact: 'An object that does one thing, reliably. It has no Arete of its own: an Awakened user rolls theirs, and one success is enough. In a Sleeper’s hands it is only an object.',
  invention: 'A technological Artifact. One function, rolled with its Enlightened user’s Arete, and little use to anybody else.',
  charm: 'A spell held in a candle, a sweet or a bullet until it is set off. It uses the Arete of the mage who made it. Whoever uses it takes any Paradox; a Charm can’t absorb it.',
  gadget: 'A technological Charm: a grenade, an injection, a single dose. It works in the same way, and is priced in the same batches.',
  fetish: 'An object with a spirit inside. Its user persuades the spirit, usually with Willpower against its Gnosis, and then rolls that Gnosis for the effect. Spirits have tempers, and one bound against its will makes a poor servant.',
  periapt: 'A vessel for Quintessence. Its owner draws on it by touch, with a turn of concentration. It can fill with Paradox instead: casting vulgar magick from it adds a point each time, and leaves less room for Quintessence. It refills beside a Node, at its dots in points a day, or with Prime 3.',
  matrix: 'A technological Periapt: a power cell or a reactor. Anything built to take one can draw on it without the turn of concentration.',
  grimoire: 'A book that teaches. A week’s study for each of its dots can make an Ability or Sphere cheaper to raise, or open the way to more Arete, up to the book’s own dots. The reader must share its author’s focus.',
  principia: 'A technological Grimoire: a textbook, a paper, a codebase. It can be copied where a Grimoire can’t.',
  primer: 'A text that can wake a Sleeper. An unusually bright and devoted reader may gain a first dot of Arete from it. Mages get nothing from one.',
  relic: 'An Effect bound into a living thing: a blessed child, a grafted arm, a made creature. Its body carries permanent Paradox for what was done to it, and it can have its own opinions.',
  trinket: 'Something simple made better than it should be: cloth that stops bullets, glass that doesn’t break. It has no Arete, makes no Paradox and needs no roll. Once broken, it is gone.',
};

function entries() {
  const out = [];
  const add = (key, title, group, page, o) => out.push({ type: 'crafting', key, title, line: 'mage', group, tags: ['wonders', ...(o.tags || [])], aka: o.aka || [],
    summary: o.summary, text: o.text, stats: o.stats || [], levels: o.levels || [], refs: [{ book: BOS, page: String(page) }], rel: (o.rel || []).map(id) });

  add('wonders', 'Wonders', 'Overview', 139, { aka: ['Magic items', 'Wonder types'],
    summary: 'Objects that hold magick of their own: what kinds there are, and how they are rated.',
    text: paras('A Wonder is an object, a text or even a creature with Sphere Effects built in. The kinds differ in whose Arete they use, how often they work, and what it takes to make one.',
      'Mystic and technological Wonders follow the same rules under different names: a Device is a Talisman, a Gadget is a Charm. A mage whose beliefs have no room for a Wonder usually can’t use it.'),
    levels: W.ORDER.map(t => ({ label: W.TYPES[t].label, text: W.TYPES[t].hint })), rel: ['price', 'crafting', 'using', 'features-and-flaws'] });
  for (const t of W.ORDER) {
    const T = W.TYPES[t], seal = sealText({ type: t });
    const pair = T.tech || W.ORDER.find(x => W.TYPES[x].tech === t);
    add(t, `${T.label} (kind of Wonder)`, 'Kinds of Wonder', T.page, { aka: [T.label], summary: T.hint, text: paras(ABOUT[t]),
      stats: [['Rolls', { own: 'Its own Arete', user: 'Its user’s Arete', maker: 'Its maker’s Arete', gnosis: 'Its spirit’s Gnosis', none: 'Nothing' }[T.arete]],
        ['Made with', t === 'fetish' ? `Spirit 4, or Prime 4 if the spirit is willing` : t === 'charm' || t === 'gadget' ? 'Prime 2 with fitting energy, Prime 3 with any, or Life 3 and Prime 4 for a living one; and its Effect’s Spheres'
          : t === 'trinket' ? 'Its Effect’s Spheres, or Prime 2 to consecrate it' : T.noEffects ? 'Prime 3, with Matter 5 for an object or Life 5 for a living thing' : t === 'grimoire' ? 'Prime 4 and Mind 3 (Mind 2 for an author with Art or Expression 4)' : `${seal.replace(/, (?=[^,]*$)/, ' and ')}${t === 'primer' ? '' : ', and its Effects’ Spheres'}`],
        ...(T.holds ? [['Holds', T.holds === 'arete' ? '5 Quintessence per point of Arete' : '5 Quintessence per dot']] : []),
        ...(T.willpower ? [['Willpower', `${T.willpower} permanent, from its maker`]] : []),
        ...(T.tass ? [['Tass', `${T.tass} points, all of one kind`]] : []),
        ...(T.batch ? [['Batch', 'Ten at half price when bought; up to twice the maker’s Arete when made']] : []),
        ...(T.single ? [['Effects', 'One']] : [])],
      rel: ['wonders', ...(pair ? [pair] : []), 'price', 'crafting'] });
  }
  add('price', 'What a Wonder costs', 'Owning', 151, { aka: ['Wonder price', 'Wonder cost', 'Wonder rating'],
    summary: 'A Wonder is rated in dots and priced in points. One you make yourself costs no points.',
    text: paras('Its dots follow its strongest Effect: a rank 4 Effect makes a four-dot Wonder. It can have up to one power for each dot.',
      'The points are what a character pays in freebies or experience to be given one. The designer asks two points a dot, one for each point of Arete above its dots, and the points of its features, less its flaws. Flaws can’t bring it below two points, unless it is a Charm, Gadget or Trinket.',
      'A Trinket costs as many points as its highest Sphere. Ten Charms or Gadgets cost half the price of a lasting Wonder.',
      'The book’s table puts higher ratings a little above two points a dot, so a Storyteller may set the price by hand.'),
    levels: [1, 2, 3, 4, 5].map(n => ({ label: '•'.repeat(n), text: `${W.BANDS[n][0]} to ${W.BANDS[n][1]} points.` })), rel: ['wonders', 'features-and-flaws', 'crafting'] });
  add('using', 'Using a Wonder', 'Owning', 149, { aka: ['Activating a Wonder', 'Wonder Paradox'],
    summary: 'Most Wonders roll Arete against difficulty 7, spend their own Quintessence, and can soak up Paradox until they break.',
    text: paras('Roll the Wonder’s Arete, or whichever Arete its kind uses, against difficulty 7. Each point of its Quintessence is a charge.',
      'Before using it, its owner chooses who takes any Paradox: themselves, or the Wonder. It can hold as many points as its Quintessence rating. One more and it is destroyed. A Sleeper doesn’t get the choice: the Wonder takes it.',
      'Wonders often make the impossible look reasonable, so a vulgar Effect may pass for coincidence. One that can’t be put down or switched off may carry permanent Paradox.'),
    levels: [{ label: 'Success', text: 'A coincidental Effect makes no Paradox. A vulgar one makes 1 point.' }, { label: 'Botch', text: 'Coincidental: 1 point for each dot of its highest Sphere. Vulgar: 1 more than that. Vulgar with Sleeper witnesses: twice that.' }],
    rel: ['wonders', 'recharging', 'periapt', 'talisman', 'fetish'] });
  add('recharging', 'Recharging a Wonder', 'Owning', 149, { aka: ['Wonder Quintessence', 'Recharging a Periapt'],
    summary: 'Put Quintessence back with Prime 3, from a Periapt, or by leaving a Periapt beside a Node.',
    text: paras('A mage with Prime 3 can move Quintessence into a Wonder from Tass, a Node or themselves. Prime 4 draws it out of objects, and Prime 5 out of living things. Without Prime, a Periapt or Matrix can supply it.',
      'A Periapt also refills by itself within a few feet of a Node or a large store of Tass, at its dots in points a day.',
      'Paradox in a Periapt takes up room. It fades by a point a month, or a point a week in a living one, and Prime 5 can undo it sooner. If the Periapt breaks first, its owner takes all of it at once.'),
    rel: ['using', 'periapt', 'matrix', 'wonders'] });
  add('features-and-flaws', 'Features and flaws of Wonders', 'Owning', 157, { aka: ['Wonder features', 'Wonder flaws'],
    summary: 'Small blessings and curses that come with a Wonder, worth one to three points.',
    text: paras('A feature adds its points to the price. A flaw takes them off. They are there for the story more than for dice, and they belong to whoever holds the Wonder.',
      `The book suggests no more than ${W.LIMITS.features} features, only one of them worth three points. Making a Wonder with a feature takes three more successes, and five more Quintessence for each of its points.`,
      'A Storyteller may add some in secret. Those don’t change the price.'),
    levels: [{ label: '1 point', text: 'Minor: an extra die to notice things, a one-dot Background; or it only works at night.' }, { label: '2 points', text: 'Useful or troublesome: it comes when called, or gives a small Merit; or it wants blood, or won’t be thrown away.' }, { label: '3 points', text: 'Powerful or dreadful: it senses danger, or gives a large Merit; or it ages its owner, or demands a life.' }],
    rel: ['price', 'crafting', 'wonders'] });
  add('crafting', 'Making a Wonder', 'Making', 151, { aka: ['Crafting Wonders', 'Wonder crafting', 'Enchanting'],
    summary: 'Build the object, charge it with Quintessence, then invest it with magick.',
    text: paras('The maker needs every Sphere in the Wonder’s Effects, and those that bind its kind. Their Arete must be at least the Wonder’s. They should have a dot in the Abilities involved for each of its dots, and preferably three or more. They work within their own focus.',
      'A Wonder you make costs no experience and no Background points.',
      'Afterwards, anyone with the traits to have made it can usually repair it, if the materials can be had.'),
    levels: [{ label: 'One', text: 'Foundation: make the object.' }, { label: 'Two', text: 'Energy: fill it with Quintessence.' }, { label: 'Three', text: 'Investment: cast its Effects into it, and seal them.' }], rel: ['making-here', 'foundation', 'energy', 'investment', 'wonders', 'price'] });
  add('foundation', 'Foundation', 'Making', 153, { aka: ['Step one: Foundation'], summary: 'Step one: an extended Attribute + Ability roll to make the object itself.',
    text: paras('The Storyteller sets the successes: a handful for something simple, dozens for something complicated. Good materials matter. At four dots and up, nothing but the finest may do.',
      'Modifiers can’t change the difficulty by more than 3 in total. A Primer always takes at least 30 successes.'),
    stats: [['Poor materials', '+1'], ['Best materials', '−1'], ['Rushed', '+2'], ['Extra time', '−1'], ['Extensive research', '−2']], rel: ['crafting', 'energy', 'primer'] });
  add('energy', 'Energy', 'Making', 154, { aka: ['Step two: Energy', 'Charging a Wonder'], summary: 'Step two: an Arete roll with Prime to fill the object with Quintessence.',
    text: paras('It takes three successes and five points of Quintessence for each dot. Arete above its dots and features add five more for each of their points.',
      'Prime 3 draws the energy from Tass or from yourself, Prime 4 from objects and Prime 5 from living things. The source is used up.',
      'Fetishes, Periapts and Matrices skip this step: a spirit powers the first, and the others are made of Tass.'), rel: ['crafting', 'foundation', 'investment'] });
  add('investment', 'Investment', 'Making', 155, { aka: ['Step three: Investment', 'Quickening', 'Purification'], summary: 'Step three: an extended Arete roll, an hour at a time, to make it a Wonder.',
    text: paras('It takes three successes for each dot, and three more for each feature and each point of Arete above its dots. The difficulty is the highest Sphere involved plus 3 if coincidental, plus 4 if vulgar and plus 5 in front of Sleepers. It is usually vulgar, so mages work in a Sanctum.',
      'Talismans and Devices take a point of the maker’s own Quintessence for each successful roll.',
      'A failed roll ends the attempt and loses the Quintessence. A botch destroys the object too.',
      'Modifiers can’t change the difficulty by more than 3 in total. Purifying the work first is optional, and takes Prime 2.'),
    stats: [['Resonance: appropriate', '−2'], ['Resonance: suitable', '−1'], ['Resonance: conflicting', '+1'], ['Resonance: opposed', '+2'], ['Purification', '−1 simple, −2 extensive, −3 elaborate']], rel: ['crafting', 'energy', 'features-and-flaws'] });
  add('making-here', 'Wonders in the making', 'Making', 151, { aka: ['Work on a Wonder', 'Make a Wonder', 'Crafting downtime'],
    summary: 'How this site runs the making of a Wonder: the design, the approval, the rolls and what they cost.',
    text: paras('Start from “Make a Wonder” on the character sheet, with a new design or one you have saved. In a chronicle, your Storyteller approves the design and sets the successes for its foundation, or sends it back with a note. Without a chronicle, you set them yourself.',
      'If you lack a Sphere or the Arete, you can’t work on it unless the Storyteller allows it. Low Abilities only bring a warning.',
      `In a chronicle with downtime actions, each piece of work takes one. An action is one roll for the foundation. For Energy and Investment it is one sitting: you roll hour by hour until the step is done or a roll fails, up to ${C.MAX_ROLLS} rolls. Willpower spent in a sitting doesn’t come back before it ends. Otherwise you roll from the sheet, one roll at a time.`,
      'Quintessence, Willpower and Paradox come off or go on the sheet as the rolls happen. For a downtime action that is when the Storyteller commits the turn, and undoing the turn gives them back. Tass isn’t tracked, so take it off your own list.',
      'When the last step is done, the Wonder is on the sheet and free. It is full of Quintessence, except that a Periapt holds the Tass it was made from. A batch of Charms has twice its maker’s Arete in uses.',
      'Some details are this site’s own, because the book leaves them open. A failed Energy roll ends the sitting and keeps what is done; a botch loses the energy. A botch on the foundation ruins the materials and starts it over. Vulgar work makes its Paradox once, when a step is finished or botched. The permanent Willpower is taken at the very end, and has to leave the maker at least 1. A Trinket’s Investment is twice its highest Sphere unless the Storyteller changes it.'),
    rel: ['crafting', 'foundation', 'energy', 'investment'] });
  return out;
}

module.exports = { entries };
