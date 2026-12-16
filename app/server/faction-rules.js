// Encyclopedia entries for the faction rules: Tier, Stability, Exposure, the
// five Assets, the six Methods, and the goals, rolls, consequences, places and
// downtime that use them. These are the site's own rules, not a book's.
//
// Numbers and lists come from the modules the turn engine itself uses, so an
// entry can't say one thing while a turn does another. The prose is here.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const E = require('../public/js/setting-engine');
const T = require('../public/js/setting-tables');
const D = require('../public/js/setting-downtime');
const { EXPOSURE_THRESHOLDS, WINDFALL_AT } = require('./setting-turns');

const DOTS = ['•', '••', '•••', '••••', '•••••'];
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
const marks = list(EXPOSURE_THRESHOLDS.map(String)).replace(' and ', ' or ');
const paras = (...p) => p.filter(Boolean).join('\n\n');

// data-setting.js declares a browser global
function settingData() {
  const ctx = {}; vm.createContext(ctx);
  const file = path.join(__dirname, '..', 'public', 'js', 'data-setting.js');
  vm.runInContext(fs.readFileSync(file, 'utf8') + ';this.S = SettingData;', ctx, { filename: 'data-setting.js' });
  return ctx.S;
}

const rule = id => id.includes(':') ? id : `rule:${id}`;

function entries() {
  const S = settingData();
  const out = [];
  const add = (key, title, group, o) => out.push({ type: 'rule', key, title, line: 'all', group, tags: ['faction-rules', ...(o.tags || [])],
    aka: o.aka || [], summary: o.summary, text: o.text || '', stats: o.stats || [], levels: o.levels || [], rel: (o.rel || []).map(rule) });
  const asset = k => S.ASSETS[k].label, method = k => S.METHODS[k].label;
  const lineName = l => S.LINES[l]?.label || l;
  const tableStats = t => [['Drawn when', T.TABLES[t].when]];
  const maxNow = S.TIER.levels.map((_, i) => ({ label: `Tier ${i + 1}`, text: `Maximum Stability ${E.maxStability(i + 1)}.` }));

  // ── Overview ──
  add('faction-rules', 'Faction rules', 'Overview', { aka: ['Faction status', 'Faction sheet', 'Living setting'],
    summary: 'How the factions of a setting are rated, and how they pursue their goals between sessions.',
    text: paras(
      'A faction is described by three tracks and two sets of traits. Tier is how big it is. Stability is how well it holds together. Exposure is how much attention it has drawn. Its five Assets say what it has, and its six Methods say how it acts.',
      'Factions pursue goals. At each interval a goal rolls one Asset plus one Method against difficulty 6, and the successes add up until the goal reaches its target. The Camarilla leaning on City Hall is Influence + Politics. The Camarilla making a journalist disappear is Might + Stealth.',
      'When the Storyteller runs a turn, every roll and deadline in that stretch of time is resolved in date order. Good and bad results draw from the consequence tables, which change the factions in turn.'),
    stats: [['Tracks', 'Tier (1–5), Stability (0 to 4 + Tier), Exposure (0–10), Standing with the PCs (−3 to +3)'],
      ['Assets (1–5)', list(S.ASSET_ORDER.map(asset))], ['Methods (0–5)', list(S.METHOD_ORDER.map(method))]],
    rel: ['tier', 'stability', 'exposure', 'assets', 'methods', 'faction-goals', 'dice-pool', 'consequences', 'turns'] });

  // ── Tracks ──
  add('tier', 'Tier', 'Tracks', { aka: ['Faction Tier'],
    summary: 'How big a faction is, from a handful of people to a global power.',
    text: paras(S.TIER.summary,
      'Tier matters in three places. It caps how ambitious a goal can be, it makes a larger target harder to act against, and it sets how much Stability the faction can have.',
      'Acting against a larger faction adds 1 to the difficulty for every Tier it has above yours. A smaller target gives no bonus.'),
    stats: [['Range', '1 to 5'],
      ['Goal scope', `${E.SCOPES.grand.label} goals need Tier ${E.SCOPES.grand.minTier}, ${E.SCOPES.epochal.label} goals Tier ${E.SCOPES.epochal.minTier}; an ally of that size counts`],
      ['Opposition', `+1 difficulty per Tier the target has above the actor (maximum difficulty ${E.MAX_DIFFICULTY})`], ['Maximum Stability', '4 + Tier']],
    levels: S.TIER.levels.map((t, i) => ({ label: DOTS[i], text: t })),
    rel: ['stability', 'goal-scope', 'difficulty', 'allies', 'faction-rules'] });

  add('stability', 'Stability', 'Tracks', { aka: ['Faction Stability', 'Fractured'],
    summary: 'How well a faction holds together: its cohesion, morale and loyalty.',
    text: paras(
      'A faction at full Stability trusts its leaders. A faction that is running low is full of rivalries, desertions and second thoughts.',
      'At 3 or less, every roll the faction makes loses two dice. At 0 it fractures, and a Schism is drawn.',
      'The Storyteller can spend a point of the lead faction’s Stability on a roll, as a character spends Willpower: it adds one automatic success that a 1 cannot cancel.'),
    stats: [['Range', '0 to 4 + Tier'],
      ['Lost by', 'missing a deadline (1), losing a place to a Seize goal (1), spending it on a roll (1), and some consequences'],
      ['Restored by', `a Consolidate goal (${E.CONSOLIDATE_STABILITY}), and some consequences`],
      ['At 3 or less', '−2 dice on every roll'], ['At 0', 'The faction fractures: draw a Schism']],
    levels: maxNow, rel: ['tier', 'consolidate', 'schism', 'dice-pool', 'deadline'] });

  add('exposure', 'Exposure', 'Tracks', { aka: ['Faction Exposure'],
    summary: 'How much unwanted attention a faction has drawn, from 0 to 10. Each game line has its own name for the danger.',
    text: paras(
      'Exposure rises when a faction is loud or unlucky. What it threatens depends on who they are: a chantry risks Paradox and Sleeper disbelief, a vampire court a Masquerade breach, a sept the Veil.',
      `Each time Exposure climbs to ${marks}, the faction draws from its own game line’s Exposure table. If it falls and climbs back past the mark, it draws again.`,
      'At 7 or more the heat is on: every roll is at +1 difficulty, except rolls that use Stealth.'),
    stats: [['Range', '0 to 10'],
      ['A botch adds', S.METHOD_ORDER.map(m => `${method(m)} ${E.botchExposure(m)}`).join(', ')],
      ['Also raised by', 'a complication on a Force goal (1), and some consequences'],
      ['Lowered by', `a Lie Low goal (${E.LIE_LOW_EXPOSURE}), and some consequences`],
      ['At 7 or more', '+1 difficulty on everything but Stealth'], ['Draws a consequence at', list(EXPOSURE_THRESHOLDS.map(String))]],
    levels: S.LINE_ORDER.map(l => ({ label: lineName(l), text: `${S.LINES[l].exposure}.` })),
    rel: ['exposure-table', 'lie-low', 'stealth', 'force', 'botch', 'difficulty'] });

  add('standing-with-the-pcs', 'Standing with the PCs', 'Tracks', { aka: ['Standing', 'PC standing', 'Disposition'],
    summary: 'How a faction feels about the players’ group, from −3 to +3.',
    text: paras('Standing is a faction’s opinion of the characters as a group. A single member of its cast can feel differently: each one has their own attitude toward the PCs.',
      'It falls by 1 when a botched downtime action gets a character noticed. Consequences can move it either way, and the Storyteller can set it at any time. It adds no dice; it tells you how a meeting is likely to start.'),
    stats: [['Range', '−3 to +3']],
    levels: [3, 2, 1, 0, -1, -2, -3].map(n => ({ label: signed(n), text: `${S.STANDING[n]}.` })),
    rel: ['relations', 'downtime-actions', 'faction-rules'] });

  add('relations', 'Relations', 'Tracks', { aka: ['Faction relations', 'Rival'],
    summary: 'How two factions stand with each other, from −3 (at war) to +3 (allied).',
    text: paras('A relation belongs to both factions equally, and 0 is neutral.',
      'It changes rolls that use Politics against that faction: good relations (+2 or better) make them easier by 1, bad ones (−2 or worse) harder by 1.',
      'Relations also decide who a faction’s rival is when a consequence needs one. The rival is whoever the goal is aimed at, or else the faction on the worst terms with it. A faction with no target and no one below 0 has no rival.',
      'Taking a place from another faction with a Seize goal costs 1 point of relation with it.'),
    stats: [['Range', '−3 to +3'], ['Politics at +2 or better', '−1 difficulty'], ['Politics at −2 or worse', '+1 difficulty']],
    levels: [3, 2, 1, 0, -1, -2, -3].map(n => ({ label: signed(n), text: `${S.RELATION[n]}.` })),
    rel: ['politics', 'standing-with-the-pcs', 'seize', 'consequences'] });

  // ── Assets ──
  add('assets', 'Assets', 'Assets', { aka: ['Asset', 'Faction Assets'],
    summary: 'What a faction has to bring to bear. Each of the five is rated 1 to 5.',
    text: paras('A goal rolls one Asset plus one Method. The Asset is what the faction is using; the Method is how it goes about it. Any Asset can go with any Method: Wealth + Intrigue is a bribe, Wealth + Force is hired muscle.',
      'A botch costs a dot of the Asset that was rolled, though never the last one. A Rebuild goal wins a dot back, and an Expand goal raises an Asset by one.',
      'Holding a place that feeds an Asset adds dice to the goals that roll it.'),
    stats: [['Range', '1 to 5'], ['Lost by', 'a botch (1 dot of the Asset rolled), and some consequences'], ['Raised by', 'Rebuild and Expand goals (1 dot), and some consequences']],
    levels: S.ASSET_ORDER.map(k => ({ label: asset(k), text: S.ASSETS[k].short })),
    rel: [...S.ASSET_ORDER, 'methods', 'rebuild', 'expand', 'places', 'dice-pool'] });

  const ASSET_TEXT = {
    might: paras('Roll Might when the goal depends on people who can fight, whether or not anyone throws a punch. Might + Force is an assault. Might + Politics is a show of strength at the negotiating table, and Might + Stealth is a quiet killing.'),
    wealth: paras('Roll Wealth when money or property does the work. Wealth + Commerce buys the building, Wealth + Politics funds the campaign and Wealth + Intrigue pays for someone’s silence.'),
    influence: paras('Roll Influence when a mortal institution has to act, or look away. Influence + Politics leans on City Hall, Influence + Stealth buries a police report, and Influence + Intrigue turns a newspaper on a rival.',
      'This is the faction’s hold over institutions. It isn’t a character’s Influence Background, though a character’s can be tied to the faction that provides it.'),
    intel: paras('Roll Intel when the goal is to find something out, or turns on knowing it first. Intel + Stealth is surveillance, Intel + Intrigue is a double agent, and Intel + Ritual is scrying.'),
    mystique: paras('Roll Mystique when the supernatural itself does the work. Mystique + Ritual is the great working, Mystique + Force is magick used as a weapon, and Mystique + Politics is a pact with a spirit court.',
      'It measures what the faction as a whole can call on. One archmage in a small cabal can be a high Mystique on a low Tier.'),
  };
  for (const k of S.ASSET_ORDER) {
    const a = S.ASSETS[k];
    add(k, a.label, 'Assets', { tags: ['category:asset'], summary: a.short, text: ASSET_TEXT[k],
      stats: Object.entries(a.lines).map(([l, t]) => [lineName(l), t]),
      levels: a.levels.map((t, i) => ({ label: DOTS[i], text: t })),
      rel: ['assets', ...S.ASSET_ORDER.filter(x => x !== k), ...({ might: ['force'], wealth: ['commerce'], influence: ['politics'], intel: ['intrigue', 'stealth'], mystique: ['ritual'] }[k])] });
  }

  // ── Methods ──
  add('methods', 'Methods', 'Methods', { aka: ['Method', 'Faction Methods'],
    summary: 'How a faction goes about things. Each of the six is rated 0 to 5.',
    text: paras('A goal rolls one Asset plus one Method. A Method at 0 isn’t how the faction works: it can still try, but it rolls the Asset alone, at +1 difficulty.',
      'Some Methods change the rules. Force is fast and loud, Commerce is quiet even when it fails, Politics depends on relations, and Stealth is the way to bring Exposure down.'),
    stats: [['Range', '0 to 5'], ['Exposure from a botch', S.METHOD_ORDER.map(m => `${method(m)} ${E.botchExposure(m)}`).join(', ')]],
    levels: S.METHOD_LEVELS.map((t, i) => ({ label: i ? DOTS[i - 1] : '0', text: `${t}.` })),
    rel: [...S.METHOD_ORDER, 'assets', 'dice-pool', 'difficulty'] });

  const METHOD_TEXT = {
    force: paras('Force is fast. Goals that use it are usually given half the normal time between rolls.',
      'It is also loud. A botch adds 2 Exposure instead of 1, and a complication adds 1 on top of whatever else it does.'),
    intrigue: paras('Intrigue works through people who don’t know they are being used, or wish they weren’t. When it goes wrong, the danger is usually to the faction’s own agents: a botch can leave one compromised.'),
    politics: paras('Politics is the open game of favours and status. It is the only Method that cares how the two sides already feel about each other: relations of +2 or better with the target lower the difficulty by 1, and −2 or worse raise it by 1.'),
    commerce: paras('Commerce is slow and quiet. A botch costs a dot of the Asset as usual, but adds no Exposure by itself.'),
    ritual: paras('Ritual covers supernatural work done with preparation: great workings, blood sorcery, rites and summonings. It is usually paired with Mystique.',
      'A large working is usually all or nothing: one botch ruins the whole of it.'),
    stealth: paras('Stealth is the Method for going unnoticed. A Lie Low goal is always rolled with it, and it is the one Method that ignores the extra difficulty of high Exposure, so a faction in trouble can still go to ground.'),
  };
  for (const k of S.METHOD_ORDER) {
    const m = S.METHODS[k], ex = E.botchExposure(k);
    add(k, m.label, 'Methods', { tags: ['category:method'], summary: m.short, text: METHOD_TEXT[k],
      stats: [['Known for it', m.signature], ['Exposure from a botch', ex ? `+${ex}` : 'None']],
      levels: S.METHOD_LEVELS.map((t, i) => ({ label: i ? DOTS[i - 1] : '0', text: `${t}.` })),
      rel: ['methods', ...S.METHOD_ORDER.filter(x => x !== k), ...({ force: ['might', 'exposure', 'complication'], intrigue: ['intel', 'cast'], politics: ['influence', 'relations'],
        commerce: ['wealth'], ritual: ['mystique', 'all-or-nothing'], stealth: ['intel', 'lie-low', 'exposure'] }[k])] });
  }

  // ── Goals ──
  add('faction-goals', 'Goals', 'Goals', { aka: ['Goal', 'Faction goals', 'Progress', 'Goal clock'],
    summary: 'What a faction is trying to do. Its rolls add up until the goal reaches its target.',
    text: paras('Every goal has an Asset, a Method, a target number of successes and an interval between rolls. Each roll’s successes are added to its progress, and it is complete when progress reaches the target.',
      'A goal can be aimed at another faction or at a place, which then counts as the opposition. Up to three allies can roll along with it, and up to two of the cast can lend a hand.',
      'Completing a goal draws a Triumph. Missing its deadline fails it.'),
    stats: [['Scope', 'Sets the target number of successes'], ['Rolls every', 'Any number of days; a week is usual'], ['Kinds', list(Object.values(E.KINDS).slice(1).map(k => k.label))]],
    rel: ['goal-scope', 'rebuild', 'expand', 'lie-low', 'consolidate', 'seize', 'deadline', 'all-or-nothing', 'allies', 'leverage', 'dice-pool', 'turns', 'reveal-stages'] });

  add('goal-scope', 'Scope', 'Goals', { aka: ['Goal scope', ...E.SCOPE_ORDER.map(k => `${E.SCOPES[k].label} goal`)],
    summary: 'How ambitious a goal is. It sets how many successes the goal needs.',
    text: paras('The time given for each scope is a guide to how long a goal usually takes, not a limit. The Storyteller can change the target of any goal.',
      `${E.SCOPES.grand.label} and ${E.SCOPES.epochal.label} goals need a faction of a certain Tier. A smaller faction can attempt one if an ally rolling with it is big enough.`),
    levels: E.SCOPE_ORDER.map(k => { const s = E.SCOPES[k]; return { label: s.label, text: `${s.target} successes, about ${s.span}.${s.minTier > 1 ? ` Needs Tier ${s.minTier}.` : ''}` }; }),
    rel: ['faction-goals', 'tier', 'allies', 'expand'] });

  const KIND_TEXT = {
    rebuild: ['Win back what a botch cost.', 'A completed Rebuild goal raises the Asset it rolls by one dot, up to 5. It can be of any scope. It is meant for recovering a lost dot; to grow past where the faction started, use Expand.', ['assets', 'botch', 'expand']],
    expand: ['Grow stronger than before.', 'A completed Expand goal raises the Asset it rolls by one dot, up to 5. Growth takes time: an Expand goal must be of Major scope or larger.', ['assets', 'goal-scope', 'rebuild']],
    lie_low: ['Go quiet until the heat dies down.', `A completed Lie Low goal lowers Exposure by ${E.LIE_LOW_EXPOSURE}. It always uses Stealth, so the extra difficulty of high Exposure doesn’t apply. Players have a downtime action of the same name, which protects a character rather than a faction.`, ['exposure', 'stealth', 'downtime-actions']],
    consolidate: ['Pull the faction back together.', `A completed Consolidate goal restores ${E.CONSOLIDATE_STABILITY} Stability, up to the faction’s maximum.`, ['stability', 'schism']],
    seize: ['Take a place.', 'A Seize goal is aimed at a place, and whoever holds that place is the opposition. While the goal is active the place is contested, so its holder gets no dice from it.\n\nOn success the place changes hands. The faction that lost it also loses 1 Stability, and relations between the two worsen by 1. Any player character’s Background tied to the place is put in danger.', ['places', 'contested', 'relations', 'stability', 'background-ties']],
  };
  for (const [k, [summary, text, rel]] of Object.entries(KIND_TEXT)) {
    add(k.replace('_', '-'), { lie_low: 'Lie Low' }[k] || E.KINDS[k].label, 'Goals', { aka: [`${E.KINDS[k].label} goal`], tags: ['category:goal-kind'], summary, text, rel: ['faction-goals', ...rel],
      stats: [['Minimum scope', E.KINDS[k].minScope ? E.SCOPES[E.KINDS[k].minScope].label : ''], ['Method', E.KINDS[k].method ? method(E.KINDS[k].method) : ''], ['Needs', E.KINDS[k].needsPlace ? 'A target place' : '']] });
  }

  add('deadline', 'Deadline', 'Goals', { summary: 'The date a goal has to be finished by. Not every goal has one.',
    text: paras('If the day comes and the goal hasn’t reached its target, the goal fails, the faction loses 1 Stability and a Setback is drawn. A roll due on the same day is made first, so it can still finish in time.'),
    rel: ['faction-goals', 'stability', 'setback'] });
  add('all-or-nothing', 'All or nothing', 'Goals', { summary: 'A goal that can’t be half-done. One botch ends it.',
    text: paras('A botch on an all-or-nothing goal wipes out its progress and the goal fails, on top of the usual cost of a botch. It suits rituals, assassinations and anything else that either happens or doesn’t.',
      'The idea comes from extended rolls in M20 (p. 389). A player’s project can work the same way, if the Storyteller makes it so.'),
    rel: ['faction-goals', 'botch', 'ritual', 'downtime-actions'] });

  // ── Rolls ──
  add('dice-pool', 'Faction dice pool', 'Rolls', { aka: ['Asset + Method', 'Pool', 'Best pool'],
    summary: 'A faction rolls an Asset plus a Method, with a few more dice from people and places.',
    text: paras('Successes are counted as usual: each die that meets the difficulty is a success, and each 1 takes one away. However bad things are, a faction always rolls at least one die.',
      'A roll with successes adds them to the goal. A roll with none may bring a complication. A botch costs the faction. The Storyteller can always set a result aside and decide it instead.'),
    stats: [['Asset', '1 to 5 dice'], ['Method', '0 to 5 dice'], ['NPCs lending a hand', `+1 or +2 each, up to ${E.MAX_LEVERAGE} of them`],
      ['Places held', `+1 each, +2 for one rated 4 or 5; at most +${E.MAX_HOLDINGS_BONUS} in all`], ['Stability 3 or less', '−2 dice'], ['Stability spent', '+1 automatic success']],
    rel: ['difficulty', 'assets', 'methods', 'leverage', 'places', 'stability', 'allies', 'botch'] });

  add('difficulty', 'Faction difficulty', 'Rolls', { aka: ['Goal difficulty', 'Opposition'],
    summary: `Faction rolls start at difficulty ${E.BASE_DIFFICULTY} and shift with the size of the opposition and the faction’s own troubles.`,
    text: paras('Everything that applies is added together, and the total is kept between 3 and 9. Allies roll against the lead faction’s difficulty.'),
    stats: [['Base', String(E.BASE_DIFFICULTY)], ['Method at 0', '+1'], ['Bigger target', '+1 for each Tier it has above the actor'], ['Exposure 7 or more', '+1, except with Stealth'],
      ['Politics, relations +2 or better', '−1'], ['Politics, relations −2 or worse', '+1'], ['Storyteller’s adjustment', '−3 to +3'], ['Limits', `${E.MIN_DIFFICULTY} to ${E.MAX_DIFFICULTY}`]],
    rel: ['dice-pool', 'tier', 'exposure', 'relations', 'methods'] });

  add('allies', 'Allied factions', 'Rolls', { aka: ['Allies rolling with them', 'Faction teamwork'],
    summary: `Up to ${E.MAX_PARTICIPANTS} other factions can roll along with the one leading a goal.`,
    text: paras('Each ally rolls its own pool with the same Asset and Method, and all the successes are added together. But one faction’s botch ruins the roll for everyone: no successes are counted, and each faction that botched pays for it. This follows M20’s teamwork rule (p. 391).',
      'Places count for whoever holds them, while NPCs lending a hand count only for the lead faction. An ally’s Tier can also open up a scope the lead faction is too small for.',
      'This isn’t the Allies Background, which is about a single character’s friends.'),
    rel: ['dice-pool', 'goal-scope', 'botch', 'tier', 'leverage'] });

  add('leverage', 'NPCs lending a hand', 'Rolls', { aka: ['Leverage', 'Leverage NPC'],
    summary: 'Cast members assigned to a goal, each adding a die or two.',
    text: paras(`Up to ${E.MAX_LEVERAGE} of the setting’s cast can be assigned to a goal. Each adds one die, or two if the work fits their role, such as the sheriff on a manhunt. They needn’t belong to the faction.`,
      'An NPC who is compromised, missing or dead adds nothing. Being involved carries a risk, as some consequences strike the NPCs on the goal.'),
    rel: ['cast', 'dice-pool', 'faction-goals'] });

  add('cast', 'Cast and their status', 'People and places', { aka: ['Cast', 'Cast member'],
    summary: 'The people of a setting: who they work for, and what state they are in.',
    text: paras('Each member of the cast can belong to a faction, and one of them can be its leader. Only an active member can lend dice to a goal.',
      'Consequences can change someone’s status, or have them defect to a rival faction.'),
    levels: [{ label: S.CAST_STATUS.active.label, text: 'At work and able to help with goals.' }, { label: S.CAST_STATUS.compromised.label, text: 'Exposed, blackmailed or turned. Can’t be relied on.' },
      { label: S.CAST_STATUS.missing.label, text: 'Nobody knows where they are, or nobody is saying.' }, { label: S.CAST_STATUS.dead.label, text: 'Gone, as far as anyone knows.' }],
    rel: ['leverage', 'consequences', 'background-ties'] });

  // ── Consequences ──
  add('consequences', 'Consequences', 'Consequences', { aka: ['Consequence tables', 'Tables'],
    summary: 'What happens besides progress: a story prompt, usually with effects on the factions involved.',
    text: paras('Certain results draw an entry from a table. An entry is drawn at random from those that suit the faction’s game line and the Method it used. Each is a line of story plus effects, such as a lost Asset dot, a new rival goal, a rumour for the players or an event on the calendar.',
      'One consequence can set off another: an entry that pushes Exposure over a threshold draws from the Exposure table as well.',
      'Nothing is final until the Storyteller commits the turn. Until then any draw can be redrawn, chosen by hand, rewritten or ignored, and a setting can have its own entries.'),
    levels: T.TABLE_ORDER.map(k => ({ label: T.TABLES[k].label, text: T.TABLES[k].when })),
    rel: ['botch', 'complication', 'windfall', 'triumph', 'setback', 'schism', 'exposure-table', 'turns'] });
  add('botch', 'Faction botch', 'Consequences', { aka: ['Botch (faction)'], summary: 'No die succeeds and at least one comes up 1. It costs the faction.',
    text: paras('The faction loses a dot of the Asset it rolled, though never its last, and gains Exposure depending on the Method: 2 for Force, none for Commerce and 1 for the rest. Then a Botch entry is drawn.',
      'On an all-or-nothing goal, the goal itself is also lost. When allies are rolling together, a single botch cancels everyone’s successes. Spending Stability on a roll prevents one.'),
    stats: [...tableStats('botch'), ['Asset rolled', '−1 dot (minimum 1)'], ['Exposure', S.METHOD_ORDER.map(m => `${method(m)} +${E.botchExposure(m)}`).join(', ').replace('+0', 'none')]],
    rel: ['consequences', 'assets', 'exposure', 'rebuild', 'all-or-nothing', 'allies'] });
  add('complication', 'Complication', 'Consequences', { summary: 'A roll without a success can make things worse, not just slower.',
    text: paras('How often a failed roll brings a complication is set for the chronicle: always, one time in three (the usual setting), or never. On a Force goal, a complication also adds 1 Exposure.'),
    stats: tableStats('complication'), rel: ['consequences', 'force', 'exposure'] });
  add('windfall', 'Windfall', 'Consequences', { summary: 'A roll so good that it brings something extra.',
    text: paras(`A roll with ${WINDFALL_AT} or more successes draws a windfall on top of its progress. Successes from allies count toward it. Windfalls can be turned off for a chronicle.`),
    stats: tableStats('windfall'), rel: ['consequences', 'allies', 'triumph'] });
  add('triumph', 'Triumph', 'Consequences', { summary: 'What follows when a faction gets what it wanted.',
    text: paras('A completed goal draws a Triumph, along with whatever the goal itself does and the Storyteller’s own note of what happens when it succeeds. A goal the players help to finish draws one too.'),
    stats: tableStats('triumph'), rel: ['consequences', 'faction-goals', 'setback'] });
  add('setback', 'Setback', 'Consequences', { summary: 'What follows when a faction runs out of time.',
    text: paras('A goal that misses its deadline fails, costs the faction 1 Stability and draws a Setback.'), stats: tableStats('setback'), rel: ['consequences', 'deadline', 'stability'] });
  add('schism', 'Schism', 'Consequences', { aka: ['Fracture'], summary: 'What follows when a faction falls apart.',
    text: paras('When Stability reaches 0 the faction fractures and a Schism is drawn. The faction isn’t removed: it carries on at 0, with two fewer dice on every roll, until a Consolidate goal or the Storyteller mends it.'),
    stats: tableStats('schism'), rel: ['consequences', 'stability', 'consolidate'] });
  add('exposure-table', 'Exposure consequences', 'Consequences', { aka: ['Exposure table'], summary: 'The world notices. Each game line has entries of its own, and they get worse as Exposure climbs.',
    text: paras(`A faction draws one when its Exposure reaches ${marks}. The entries answer to that level and to the faction’s game line, so a chantry meets Paradox and the Technocracy where a vampire court meets hunters and the Prince.`),
    stats: tableStats('exposure'), rel: ['consequences', 'exposure', 'lie-low'] });

  // ── People and places ──
  add('places', 'Places and holdings', 'People and places', { aka: ['Holdings', 'Holding a place', 'Feeds'],
    summary: 'The ground factions fight over: Nodes, Elysiums, caerns, freeholds, haunts and precinct houses.',
    text: paras('A place is rated 1 to 5 and can feed one Asset. The faction that holds it gets extra dice on any goal that rolls that Asset, as long as nobody is contesting it.',
      'A place can change hands through a Seize goal or a consequence, and a player character’s Backgrounds can be tied to one.'),
    stats: [['Rated 1 to 3', '+1 die'], ['Rated 4 or 5', '+2 dice'], ['Limit', `At most +${E.MAX_HOLDINGS_BONUS} on one roll`], ['While contested', 'No dice']],
    rel: ['contested', 'seize', 'assets', 'dice-pool', 'background-ties'] });
  add('contested', 'Contested', 'People and places', { aka: ['Contested place', 'Contesting a place'], summary: 'A place whose hold is in dispute. It gives its holder no dice.',
    text: paras('A place is contested while any faction has an active Seize goal on it, or while the Storyteller or a consequence marks it so.'), rel: ['places', 'seize'] });
  add('background-ties', 'Background ties', 'People and places', { aka: ['Ties', 'Tie', 'In danger', 'Threatened tie'],
    summary: 'A character’s Background, linked to the faction, person or place in the setting that provides it.',
    text: paras('An Ally might be a member of the cast and a Node a place on the map. When something happens to them, the tie is marked as in danger and the player is warned.',
      'Being in danger costs nothing yet; the Storyteller decides whether a dot is lost. The Tend a Tie downtime action makes it safe again.'),
    stats: [['Backgrounds that can be tied', list(Object.values(D.TIE_BACKGROUNDS))]], rel: ['downtime-actions', 'places', 'cast', 'seize'] });

  // ── Time and players ──
  add('turns', 'Faction turns', 'Turns and downtime', { aka: ['Turn', 'Downtime turn', 'Advance time'],
    summary: 'Moving the calendar forward, and finding out what every faction did in that time.',
    text: paras('A turn covers the days between the setting’s date and a later one. Players’ downtime actions are resolved first. Then every goal’s rolls and deadlines happen in date order, so a loss on the 5th is felt on the 12th.',
      'A turn starts as a draft that only the Storyteller sees. They can re-roll, set results, leave rolls out and change consequences, and the rest of the turn is worked out again to match. Committing it makes the changes real.'),
    rel: ['faction-goals', 'consequences', 'downtime-actions', 'faction-rules'] });
  add('downtime-actions', 'Downtime actions', 'Turns and downtime', { aka: ['Downtime', ...D.ACTION_ORDER.map(k => `${D.ACTIONS[k].label} (downtime)`)],
    summary: 'What a player character does between sessions. They are resolved at the start of the next turn.',
    text: paras(`A character chooses an action and up to ${D.MAX_TRAITS} traits to roll. The difficulty is 6 unless the Storyteller changes it. How many actions each player gets per turn is set for the chronicle; ${D.DEFAULT_ACTIONS_PER_TURN} is usual.`,
      'Working through a tie uses the dots of that tie instead of the whole Background.',
      'Work on a Wonder is submitted from the Wonder’s own card, on the character sheet or the Downtime tab. Its step decides what is rolled and how hard it is.'),
    levels: D.ACTION_ORDER.map(k => ({ label: D.ACTIONS[k].label, text: D.ACTIONS[k].doc })),
    rel: ['crafting:making-here', 'reveal-stages', 'background-ties', 'turns', 'faction-goals', 'standing-with-the-pcs'] });
  add('reveal-stages', 'What players know', 'Turns and downtime', { aka: ['Reveal stages', 'Rumour', 'Known', 'Tracked'],
    summary: 'A faction’s goal is hidden until it is revealed, and then in three stages.',
    text: paras('Work a Lead uncovers a goal by its successes: 1 for a rumour, 3 to know it, 5 to track it. The Storyteller can also reveal anything, to one character or to everyone.',
      'Players never see a faction’s Tier, Stability, Exposure, Assets or Methods, or the Storyteller’s notes. They see its cast and places only once those are revealed.'),
    levels: [{ label: 'Rumour', text: 'A hint in the Storyteller’s own words.' }, { label: 'Known', text: 'What the goal is.' }, { label: 'Tracked', text: 'What it is, and how far along.' }],
    rel: ['downtime-actions', 'faction-goals'] });
  return out;
}

module.exports = { entries };
