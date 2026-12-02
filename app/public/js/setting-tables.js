// Living setting, phase 4: consequence tables and structured effects
// (SETTING-PLAN-2026-12-01.md §4.1–4.3). Shared by the server (turn simulation
// draws from these) and the browser (the Tables tab and the turn review).
//
// An entry is { id, table, line, text, weight, methods, level, effects }:
//   table    one of TABLES
//   line     'any' or a game line; a faction draws from 'any' plus its own line
//   weight   1–5, how often it comes up relative to the others
//   methods  [] for any Method, or the Methods it is limited to
//   level    Exposure entries only: the threshold (4, 7 or 10) it answers
//   effects  zero or more structured effects, applied when the draw is kept
// Text may use {self}, {rival}, {member} and {goal}.
(function (root) {
  const TABLES = {
    botch:        { label: 'Botch',        when: 'Every botched roll.' },
    complication: { label: 'Complication', when: 'A failed roll (no successes), as often as the chronicle setting says.' },
    windfall:     { label: 'Windfall',     when: 'A roll with 5 or more successes, if windfalls are on.' },
    triumph:      { label: 'Triumph',      when: 'A goal reaches its target.' },
    setback:      { label: 'Setback',      when: 'A deadline passes before the goal is done.' },
    schism:       { label: 'Schism',       when: 'A faction’s Stability falls to 0.' },
    exposure:     { label: 'Exposure',     when: 'A faction’s Exposure reaches 4, 7 or 10. Drawn from that game line’s entries.' },
  };
  const TABLE_ORDER = ['botch', 'complication', 'windfall', 'triumph', 'setback', 'schism', 'exposure'];
  const LEVELS = [4, 7, 10];
  const LINES = ['any', 'mage', 'vampire', 'werewolf', 'changeling', 'wraith', 'hunter', 'mortal'];
  const ASSETS = ['might', 'wealth', 'influence', 'intel', 'mystique'];
  const METHODS = ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'];
  const CAST_STATUSES = ['compromised', 'missing', 'dead', 'defected'];

  // Who an effect lands on. 'rival' is the goal's target faction, or failing
  // that the faction on worst terms with the actor.
  const WHO = { self: 'The faction itself', rival: 'Its rival' };

  const EFFECTS = {
    stability: { label: 'Stability',        n: true, who: true, doc: 'Raise or lower Stability (0 to 4 + Tier).' },
    exposure:  { label: 'Exposure',         n: true, who: true, doc: 'Raise or lower Exposure (0 to 10). Crossing 4, 7 or 10 draws from the Exposure table.' },
    asset:     { label: 'Asset',            n: true, who: true, asset: true, doc: 'Raise or lower one Asset (1 to 5). "Rolled" means the Asset this goal uses.' },
    relation:  { label: 'Relation',         n: true, doc: 'Shift relations between the faction and its rival (−3 to +3).' },
    standing:  { label: 'Standing with PCs', n: true, doc: 'Shift the faction’s standing with the players’ group (−3 to +3).' },
    cast:      { label: 'Cast member',      status: true, doc: 'One of the faction’s active cast (or a leverage NPC on this goal) is compromised, goes missing, dies or defects to the rival.' },
    progress:  { label: 'This goal',        n: true, doc: 'Add or remove progress on this goal.' },
    rival_progress: { label: 'Rival’s goal', n: true, doc: 'Add or remove progress on the rival’s active goal (one aimed at this faction first).' },
    spawn_goal: { label: 'Counter-goal',    title: true, asset: true, method: true, doc: 'The rival starts a Minor goal against the faction once the turn is committed.' },
    event:     { label: 'Follow-up event',  days: true, title: true, doc: 'Puts an event on the calendar this many days after the roll.' },
    tie_threat: { label: 'Ties in danger',  doc: 'Every PC Background tied to the faction (or to the member hit) is marked in danger. The players see the warning; you decide whether a dot is lost.' },
    rumour:    { label: 'Rumour',           title: true, doc: 'A line for the players’ news. It is added to the turn’s suggested “word on the street”.' },
    place:     { label: 'Place',            who: true, place: true, doc: 'Lose: the faction loses a place it holds to the other side (or it falls empty). Take: it takes the goal’s target place, or one the other side holds. Contest: the other side starts contesting one of its places. PC ties to a place that changes hands are put in danger.' },
  };
  const PLACE_ACTIONS = { lose: 'loses a place', gain: 'takes a place', contest: 'is contested' };
  const EFFECT_ORDER = Object.keys(EFFECTS);
  const MAX_EFFECTS = 6;

  // ── Compact builders for the defaults ──
  const st = (n, who = 'self') => ({ type: 'stability', who, n });
  const ex = (n, who = 'self') => ({ type: 'exposure', who, n });
  const as = (n, asset = 'rolled', who = 'self') => ({ type: 'asset', who, asset, n });
  const rel = n => ({ type: 'relation', n });
  const pc = n => ({ type: 'standing', n });
  const cast = (status, pick = 'member') => ({ type: 'cast', status, pick });
  const prog = n => ({ type: 'progress', n });
  const rprog = n => ({ type: 'rival_progress', n });
  const spawn = (title, asset = 'intel', method = 'intrigue') => ({ type: 'spawn_goal', title, asset, method });
  const ev = (days, title) => ({ type: 'event', days, title });
  const threat = () => ({ type: 'tie_threat' });
  const rumour = title => ({ type: 'rumour', title });
  const place = (action, who = 'self') => ({ type: 'place', who, action });

  const D = [];
  let seq = 0;
  // add(table, line, [text, effects?, {weight, methods, level}?], ...)
  function add(table, line, ...rows) {
    for (const [text, effects = [], o = {}] of rows) {
      D.push({ id: `d:${table}:${line}:${++seq}`, table, line, text, weight: o.w || 2, methods: o.m || [], level: o.lv || 0, effects });
    }
  }

  // ── Botch ── (the Asset dot and Exposure are already lost by rule)
  add('botch', 'any',
    ['The plan is turned against {self}: {rival} learns exactly what was attempted.', [rel(-1), rprog(2)]],
    ['A trusted agent is caught in the act and talks.', [cast('compromised')], { m: ['intrigue', 'stealth'] }],
    ['Someone gets hurt who was never supposed to. The story spreads.', [ex(1), pc(-1)], { m: ['force'] }],
    ['Money vanishes into a bad deal; the paper trail points back home.', [as(-1, 'wealth')], { m: ['commerce'] }],
    ['A public falling-out: allies back away from {self} in front of everyone.', [st(-1), rel(-1)], { m: ['politics'] }],
    ['The working rebounds on the ones who cast it.', [cast('compromised'), st(-1)], { m: ['ritual'] }],
    ['Infighting over who is to blame for {goal}.', [st(-1)], { w: 3 }],
    ['{member} takes the fall and is not seen again.', [cast('missing'), threat()], { w: 1 }],
    ['The fallout reaches everyone who deals with {self}, friends of the players included.', [threat(), rumour('Something went badly wrong for {self}.')], { w: 1 }],
    ['{rival} is ready and waiting. They strike back while {self} is off balance.', [spawn('Punish {self} for its blunder', 'might', 'force')], { w: 1 }],
  );
  add('botch', 'mage',
    ['Paradox backlash leaves a mark on the neighbourhood: a Paradox spirit lingers where the working failed.', [ex(1), ev(3, 'A Paradox spirit haunts the scene of {self}’s working')], { m: ['ritual'] }],
    ['A Sleeper witnessed it and will not stop talking. The Technocracy is listening.', [ex(1)], { w: 2 }],
    ['The Node falters: its Quintessence runs thin for a season.', [as(-1, 'mystique')], { w: 1, m: ['ritual'] }],
  );
  add('botch', 'vampire',
    ['A Masquerade breach: a ghoul is photographed doing something impossible.', [ex(1), cast('compromised')]],
    ['The Prince’s court hears of it, and boons are called in to smooth it over.', [as(-1, 'influence'), st(-1)], { m: ['politics', 'intrigue'] }],
    ['Frenzy. Somebody wakes up with blood on their hands and a body to dispose of.', [ex(1)], { m: ['force'] }],
  );
  add('botch', 'werewolf',
    ['A Delirium incident: a 911 call, a mauled hunter, a missing hiker.', [ex(1), ev(2, 'Police search the woods near {self}’s territory')], { m: ['force'] }],
    ['A spirit ally is offended by the bungled rite and withdraws its favour.', [as(-1, 'mystique')], { m: ['ritual'] }],
    ['The Wyrm notices. A Pentex subsidiary starts asking about land deeds.', [spawn('Acquire the land around {self}’s caern', 'wealth', 'commerce')], { w: 1 }],
  );
  add('botch', 'hunter',
    ['A cell member’s real name ends up in the wrong hands.', [cast('compromised'), threat()]],
    ['Police find the weapons cache. Someone is answering questions downtown.', [as(-1, 'might'), ex(1)], { m: ['force'] }],
  );
  add('botch', 'mortal',
    ['A leak to the press: names, dates and a photograph.', [ex(1), as(-1, 'influence')]],
    ['An informant was working for someone else all along.', [cast('defected')], { m: ['intrigue'] }],
  );

  // ── Complication ──
  add('complication', 'any',
    ['{rival} pushes back and the effort stalls for now.', [rel(-1)], { w: 3 }],
    ['It costs more than expected.', [as(-1, 'wealth')], { w: 1, m: ['commerce'] }],
    ['A witness saw something they should not have.', [ex(1), rumour('People are talking about something strange they saw.')], { m: ['force', 'ritual'] }],
    ['A favour has to be called in to keep it on track; someone now expects repayment.', [], { w: 3 }],
    ['{member} is distracted by a crisis of their own.', [cast('compromised')], { w: 1 }],
    ['The players’ group crosses paths with the effort. How they react is up to them.', [], { w: 2 }],
    ['Internal disagreement over the plan wastes time.', [prog(-1)], { w: 2 }],
    ['{rival} takes advantage of the distraction.', [rprog(1)], { w: 2 }],
  );
  add('complication', 'mage',
    ['Coincidental magick needs more set-up than anyone planned: the right shop is closed, the right person is out of town.', [], { m: ['ritual'] }],
    ['A Technocratic sweep passes through the district. Everyone keeps their heads down for a week.', [], { w: 1 }],
  );
  add('complication', 'vampire',
    ['A rival Kindred claims the territory is theirs. The Prince will have to rule on it.', [rel(-1)]],
    ['A ghoul’s loyalty wavers without their regular blood.', [cast('compromised')], { w: 1 }],
  );
  add('complication', 'werewolf',
    ['A Gauntlet storm or an angry spirit closes the moon bridge for a time.', [], { m: ['ritual'] }],
    ['Kinfolk start asking hard questions about why they’re kept in the dark.', [st(-1)], { w: 1 }],
  );
  add('complication', 'hunter',
    ['The monster moved. The cell is watching an empty house.', [], { m: ['intrigue', 'stealth'] }],
  );
  add('complication', 'mortal',
    ['Red tape: permits, lawyers, a city inspector with a grudge.', [], { m: ['commerce', 'politics'] }],
  );

  // ── Windfall ──
  add('windfall', 'any',
    ['Things fall into place. The next steps will be easier.', [prog(1)], { w: 3 }],
    ['An unexpected ally offers help.', [rel(1)], { w: 2 }],
    ['A discovery along the way: something about {rival} worth knowing.', [rprog(-1)], { w: 2 }],
    ['The effort pays for itself and then some.', [as(1, 'wealth')], { w: 1, m: ['commerce'] }],
    ['A show of competence steadies the ranks.', [st(1)], { w: 2 }],
    ['Word of it reaches the players’ group, who are impressed.', [pc(1)], { w: 1 }],
  );

  // ── Triumph ── (the goal's own "when completed" text is shown too)
  add('triumph', 'any',
    ['Success is noticed. Factions that were wary now want to talk.', [rel(1)], { w: 2 }],
    ['The victory steadies {self}: members who doubted the leadership fall in line.', [st(1)], { w: 3 }],
    ['{rival} is humiliated and will not forget it.', [rel(-1), spawn('Avenge the loss to {self}', 'might', 'intrigue')], { w: 1 }],
    ['A celebration, a feast, a gathering. Something the players might hear about.', [ev(7, '{self} marks its success'), rumour('{self} is celebrating something.')], { w: 2 }],
    ['Success has a cost: it drew eyes.', [ex(1)], { w: 1, m: ['force', 'ritual'] }],
    ['The win opens a new opportunity. Time for a new goal.', [], { w: 2 }],
  );

  // ── Setback ── (the goal's own "if it fails" text is shown too)
  add('setback', 'any',
    ['Blame is passed around. Someone has to go.', [cast('missing')], { w: 1 }],
    ['{rival} hears of the failure and moves in.', [rprog(2)], { w: 2 }],
    ['Resources spent on the effort are simply gone.', [as(-1, 'rolled')], { w: 2 }],
    ['The failure is public. Allies reconsider.', [rel(-1)], { w: 2 }],
    ['The leadership weathers it, but quietly a new plan begins.', [], { w: 3 }],
  );

  // ── Schism ── (Stability has hit 0)
  add('schism', 'any',
    ['A faction within the faction walks out, taking members with it.', [as(-1, 'might'), st(1)], { w: 2 }],
    ['A challenge to the leadership. Until it is settled, nothing gets done.', [ev(7, 'Leadership challenge within {self}')], { w: 2 }],
    ['{member} defects to {rival} with everything they know.', [cast('defected'), rprog(2)], { w: 2 }],
    ['The faction falls back on its core: whatever else is lost, it survives.', [as(-1, 'influence'), st(2)], { w: 1 }],
    ['Outsiders smell blood. {rival} starts circling.', [spawn('Pick over the bones of {self}', 'might', 'force')], { w: 1 }],
  );
  add('schism', 'mage',
    ['The chantry splits along Tradition lines. A rival cabal leaves to found its own.', [as(-1, 'mystique'), st(1)]],
  );
  add('schism', 'vampire',
    ['A blood hunt is called on a member, or the Sabbat finds a defector. Someone dies a Final Death.', [cast('dead'), st(1)]],
  );
  add('schism', 'werewolf',
    ['A challenge for leadership of the sept: claws are bared at the moot.', [cast('compromised'), ev(1, 'Challenge at the moot of {self}')]],
  );

  // ── Exposure ── (per game line and threshold)
  const exposure = (line, l4, l7, l10) => {
    add('exposure', line, ...l4.map(r => [r[0], r[1] || [], { lv: 4, w: r[2] || 2 }]));
    add('exposure', line, ...l7.map(r => [r[0], r[1] || [], { lv: 7, w: r[2] || 2 }]));
    add('exposure', line, ...l10.map(r => [r[0], r[1] || [], { lv: 10, w: r[2] || 2 }]));
  };
  exposure('any',
    [['Rumours start to circulate. People ask questions in the wrong places.'],
     ['Someone outside the faction starts keeping notes.']],
    [['An investigation is opened: police, journalists, or a rival’s spies.', [ev(14, 'Investigation into {self} gathers pace')]],
     ['Allies distance themselves until things cool down.', [rel(-1)]]],
    [['The authorities come down hard. Raids, arrests, a front shut down.', [as(-1, 'might'), as(-1, 'wealth'), st(-1)]],
     ['Total exposure: the faction’s enemies know everything.', [spawn('Destroy {self} while it is exposed', 'might', 'force')]]]);
  exposure('mage',
    [['A Sleeper witness posts about it online. It reads like a hoax, for now.'],
     ['A Paradox spirit is drawn to the faction’s Node.', [ev(5, 'A Paradox spirit circles {self}’s chantry')]]],
    [['A Technocratic Construct opens a file. NWO Watchers are seen in the area.', [ev(10, 'NWO surveillance on {self} intensifies')]],
     ['Lingering Paradox flaws mark the faction’s mages.', [st(-1)]]],
    [['A HIT Mark strike team or Men in Black move in. The chantry is raided.', [as(-1, 'mystique'), cast('missing'), st(-1)]],
     ['Reality itself pushes back: a Paradox storm. The Node sours for a year.', [as(-2, 'mystique')]]]);
  exposure('vampire',
    [['A Masquerade breach makes the news, filed under strange crimes.'],
     ['The Harpies are talking. The faction’s status at court slips.', [rel(-1)]]],
    [['The Sheriff is asking questions on the Prince’s behalf.', [ev(7, 'The Sheriff investigates {self}')]],
     ['Hunters, the Society of Leopold or a federal task force, start sniffing around.', [spawn('Hunt the Kindred behind {self}', 'intel', 'stealth')]]],
    [['The Prince calls a blood hunt, or the Inquisition burns a haven. Someone meets Final Death.', [cast('dead'), st(-1)]],
     ['Havens are compromised. The faction scatters to new hiding places.', [as(-1, 'wealth'), as(-1, 'influence')]]]);
  exposure('werewolf',
    [['A Delirium incident: a 911 call, an urban legend about something big in the woods.'],
     ['Local Kinfolk report people asking questions in town.']],
    [['Pentex takes interest. A First Team does reconnaissance.', [spawn('Locate {self}’s caern', 'intel', 'stealth')]],
     ['The Litany has been broken. Elders of other septs demand answers.', [rel(-1), st(-1)]]],
    [['A First Team or a hunter crusade attacks the caern.', [as(-1, 'might'), cast('dead'), ev(1, 'Assault on {self}’s caern')]],
     ['The Veil fails in public: video, witnesses, a news crew. The sept must go to ground.', [as(-1, 'influence'), st(-2)]]]);
  exposure('hunter',
    [['A cell member’s neighbours notice odd comings and goings.'],
     ['Something supernatural has heard of them.']],
    [['The police connect several incidents to the same people.', [ev(10, 'Detectives close in on {self}')]],
     ['The monsters know the cell’s names.', [spawn('Silence the hunters of {self}', 'might', 'force')]]],
    [['Arrests: cell members are charged with murder or arson.', [cast('missing'), as(-1, 'might'), st(-1)]],
     ['A monster’s retaliation hits a safehouse.', [cast('dead'), as(-1, 'wealth')]]]);
  exposure('mortal',
    [['A blogger or a gossip columnist starts digging.'],
     ['An unhappy former member talks to friends.']],
    [['A newspaper investigation runs on the front page.', [as(-1, 'influence')]],
     ['The authorities subpoena records.', [ev(14, 'Grand jury hearing on {self}')]]],
    [['Indictments and seizures. The organisation is dismantled in public.', [as(-1, 'wealth'), as(-1, 'influence'), st(-2)]],
     ['Something supernatural notices and decides they are a threat.', [spawn('Remove {self} as a threat', 'mystique', 'stealth')]]]);

  // Entries added after phase 4 go below this line, so the ids of earlier
  // defaults (which chronicles store when they switch one off) never shift.
  // ── Places (phase 6): low weights, since a faction with no places skips them ──
  add('botch', 'any',
    ['{self} overreach and lose their grip on one of their holdings.', [place('lose')], { w: 1, m: ['force', 'politics'] }]);
  add('complication', 'any',
    ['{rival} sees an opening and starts working on one of {self}’s holdings.', [place('contest')], { w: 1 }]);
  add('triumph', 'any',
    ['Riding the success, {self} move in on ground that belonged to {rival}.', [place('gain'), rel(-1)], { w: 1 }]);
  add('setback', 'any',
    ['The failure costs {self} a place they held.', [place('lose')], { w: 1 }]);
  add('schism', 'any',
    ['The breakaway group walks off with one of {self}’s holdings.', [place('lose')], { w: 1 }]);

  // ── Changeling (phase 6; C20, C20 Players Guide, Book of Freeholds) ──
  add('botch', 'changeling',
    ['A Ravaging goes too far: the Dreamer is left hollow, and the family blames “those weirdos”.', [ex(2), st(-1)], { m: ['intrigue', 'ritual'] }],
    ['A sworn oath is broken by its letter. The Dreaming punishes the oathbreaker at once, and allies stop trusting {self}’s word.', [st(-2), rel(-1)], { m: ['politics', 'intrigue'] }],
    ['A crafting project botches: tools shatter, rare components are lost.', [prog(-3), as(-1, 'wealth')], { m: ['commerce'] }],
    ['Cold iron was used in the raid, and the Escheat’s Right of Life is invoked against {self}.', [ex(1), rel(-2), st(-1)], { m: ['force'] }],
    ['Rhapsody burns an artist out. The newly Banal mortal turns on {self}’s Dreamers.', [ex(2), spawn('Deal with the new Autumn Person', 'influence', 'intrigue'), threat()], { w: 1, m: ['ritual'] }],
  );
  add('complication', 'changeling',
    ['A guest invokes the Rule of Hospitality at the worst time: a stranger must be sheltered for three nights.', [st(-1)], { m: ['politics'] }],
    ['{member}’s Banality now outweighs their Glamour. They forget the plan, their liege and the meeting place.', [cast('missing'), prog(-1)]],
    ['Dream weevils infest the balefire. The harvest drops until they are rooted out.', [as(-1, 'mystique'), ev(30, '{self}’s freehold recovers from the infestation')], { w: 1, m: ['ritual'] }],
    ['A Bellerophon Foundation counsellor takes an interest in a Kinain child of the household.', [ex(1), threat()], { w: 1 }],
    ['A lost Covenant of Flame surfaces, giving {rival} a claim to the freehold.', [rel(-1), place('contest')], { w: 1, m: ['politics'] }],
  );
  add('windfall', 'changeling',
    ['A new Dreamer blossoms nearby: a composer, a kid inventor. Their Reverie fills the hearth.', [as(1, 'mystique')]],
    ['A Treasure turns up at an estate sale, its oath-history tied to a lost house.', [as(1, 'mystique'), rumour('An heirloom of the Shattering has surfaced.')], { w: 1, m: ['commerce'] }],
    ['A servant of {rival} swears the Oath of Clasped Hands with one of {self}’s own and starts passing secrets.', [as(1, 'intel')], { w: 1, m: ['intrigue'] }],
  );
  add('triumph', 'changeling',
    ['A Quest of Inspiration succeeds: the neighbourhood’s Banality eases.', [ex(-2), as(1, 'mystique')], { m: ['ritual', 'politics'] }],
    ['A new freehold is lit from a seed fire and ratified with Oaths of Demesne.', [as(1, 'mystique'), st(1)], { w: 1, m: ['ritual'] }],
    ['{rival}’s champion is beaten in a formal duel and yields ground.', [place('gain'), rel(-1)], { w: 1, m: ['force'] }],
  );
  add('setback', 'changeling',
    ['Ambient Banality around the freehold passes 8, and it loses a dot this month.', [as(-1, 'mystique'), ex(1)]],
    ['A Dauntain salts the earth: {self}’s balefire is cold for a season.', [as(-2, 'mystique'), ev(90, '{self}’s balefire rekindles')], { w: 1 }],
    ['{member} is Undone and wakes as a mortal with no memory of the court.', [cast('missing'), st(-1)], { w: 1 }],
  );
  add('schism', 'changeling',
    ['Seelie and Unseelie members split over the change of court at Samhain.', [spawn('Reconcile the courts of {self}', 'influence', 'politics'), st(1)]],
    ['Commoners accuse the sidhe of Beltaine Blade sympathies and walk out to found a motley.', [as(-1, 'might'), st(1)]],
    ['Members discover their Shadow Court cell takes orders from Thallain masters.', [cast('defected'), st(1)], { w: 1 }],
  );
  exposure('changeling',
    [['The Mists start to bite: members whose Banality outweighs their Glamour suffer lapses and blank moments.'],
     ['A favourite haunt drifts toward the Banal; cantrips there come harder.', [as(-1, 'mystique')], 1]],
    [['Autumn People take a personal interest. A Bellerophon Foundation clinic opens nearby.', [ev(14, 'Autumn People circle {self}'), threat()]],
     ['A Dauntain catches the scent of {self}’s hearth.', [spawn('Snuff out {self}’s hearth', 'mystique', 'stealth')]]],
    [['The freehold goes cold: the balefire gutters out and freeholders are left Banal and scattered.', [as(-2, 'mystique'), st(-2), place('lose')]],
     ['Several members are Undone and live on as ordinary mortals.', [cast('missing'), as(-1, 'might'), st(-1)]]]);

  // ── Wraith (phase 6; Wraith: The Oblivion 20th Anniversary) ──
  add('botch', 'wraith',
    ['An operation in the Skinlands is caught clearly on camera, and the footage spreads faster than the Fog can cover it.', [ex(3), rel(-1)], { m: ['force', 'ritual'] }],
    ['{member}’s Shadow seizes them mid-operation, endangering Fetters and insulting a Legion patrol.', [cast('compromised'), threat()]],
    ['A Fetter is destroyed in the crossfire and its wraith is dragged into a Harrowing.', [cast('missing'), st(-1), threat()], { w: 1 }],
    ['The contact was a Doppelganger, a Spectre mapping {self}’s defences.', [as(-2, 'intel'), rumour('A Spectre walks among us.')], { m: ['intrigue'] }],
    ['A failed Castigation feeds the Shadow instead of taming it.', [st(-1), as(-1, 'mystique')], { m: ['ritual'] }],
  );
  add('complication', 'wraith',
    ['A Maelstrom warning bell rings; everyone drops the plan and finds shelter.', [prog(-1), ev(1, 'A Maelstrom sweeps the Shadowlands')]],
    ['A reality-TV crew sets up in the Haunt {self} uses as a base.', [ex(1), spawn('Get rid of the ghost hunters quietly', 'mystique', 'stealth')], { w: 1 }],
    ['The local Anacreon wants a cut, an Artifact or a favour to look the other way.', [as(-1, 'wealth')], { m: ['commerce', 'politics'] }],
    ['A medium {self} relies on starts blackmailing them by threatening a Fetter.', [threat()], { w: 1 }],
    ['Two Legions’ Reapers claim the same Enfant; {rival} is happy to make it a dispute.', [prog(-1), rel(-1)], { w: 1 }],
  );
  add('windfall', 'wraith',
    ['A mass tragedy floods the Shadowlands with Enfants, and {self}’s Reapers get there first.', [as(1, 'might')]],
    ['A museum fire brings a cache of rare relics onto the market.', [as(1, 'wealth')], { m: ['commerce'] }],
    ['The Midnight Express or a Ferryman arrives at just the right moment.', [prog(2)], { w: 1 }],
  );
  add('triumph', 'wraith',
    ['{self} claims a strong Haunt, a sanctuary that will hold through the next Maelstrom.', [place('gain'), st(1)], { w: 1 }],
    ['A Spectre incursion is broken at the walls, and the Doomslayers bring back trophies.', [rel(1), as(1, 'might')], { m: ['force'] }],
    ['A member Resolves a Fetter in peace: a story of hope and a step toward Transcendence.', [st(2), rumour('Someone moved on.')], { w: 1 }],
  );
  add('setback', 'wraith',
    ['A Maelstrom tears through {self}’s ward; the weakest are swept into the Tempest.', [as(-1, 'might'), cast('missing')]],
    ['Legionnaires seize {self}’s Artifacts as too valuable for commoners.', [as(-1, 'mystique'), as(-1, 'wealth')], { w: 1 }],
    ['Mortal exorcists scour one of {self}’s sites.', [threat(), place('lose')], { w: 1 }],
  );
  add('schism', 'wraith',
    ['The faction splits over Transcendence: some want to Resolve and move on, others call it Heresy.', [spawn('Root out the Heretic splinter in {self}', 'intel', 'intrigue'), st(1)]],
    ['An amnesty offer splits the ranks: {member} takes it.', [cast('defected'), st(1)]],
    ['Some members bargain with Spectres against a common enemy; the rest refuse.', [rel(-1), st(1)], { w: 1 }],
  );
  exposure('wraith',
    [['Cold spots and “did you hear that?” moments; a medium starts getting results.'],
     ['A Centurion hears rumours and warns {self} to be careful.', [rel(-1)], 1]],
    [['A Haunt gets famous: TV crews arrive, and the Hierarchy sends evidence suppressors.', [ev(10, 'Legion constables open a case on {self}')]],
     ['Doppelgangers probe the thinned Shroud for Fetters to burn.', [threat(), spawn('Burn {self}’s Fetters', 'mystique', 'stealth')]]],
    [['An Unlidded Eye sting: members are dragged to trial, and the forges wait.', [cast('dead'), st(-2)]],
     ['The Shroud bottoms out. Spectres pour through the Nihils.', [as(-1, 'might'), place('lose'), spawn('Overrun {self}', 'might', 'force')]]]);

  const DEFAULTS = D;

  // ── Drawing ──
  // Entries a faction can draw for a trigger: its line or 'any', the Method
  // (if the entry is limited), the Exposure level (if any).
  function candidates(entries, { table, line, method, level }) {
    return entries.filter(e => e.table === table
      && (e.line === 'any' || e.line === line)
      && (!e.methods?.length || !method || e.methods.includes(method))
      && (table !== 'exposure' || !level || e.level === level));
  }
  // Weighted pick with r in [0, 1)
  function pick(list, r) {
    const total = list.reduce((s, e) => s + Math.max(1, e.weight | 0), 0);
    if (!total) return null;
    let x = r * total;
    for (const e of list) { x -= Math.max(1, e.weight | 0); if (x < 0) return e; }
    return list[list.length - 1];
  }
  function fill(text, vars) {
    return String(text || '').replace(/\{(self|rival|member|goal)\}/g, (m, k) => vars[k] || ({ self: 'the faction', rival: 'a rival', member: 'a member', goal: 'the effort' })[k]);
  }

  // ── Validation (custom entries) ──
  const clampInt = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const str = (v, max) => String(v ?? '').slice(0, max);
  function sanitizeEffect(raw) {
    if (!raw || !EFFECTS[raw.type]) return null;
    const m = EFFECTS[raw.type], e = { type: raw.type };
    if (m.who) e.who = raw.who === 'rival' ? 'rival' : 'self';
    if (m.n) { e.n = clampInt(raw.n, -5, 5, 0); if (!e.n) return null; }
    if (raw.type === 'asset') e.asset = raw.asset === 'rolled' || ASSETS.includes(raw.asset) ? raw.asset : 'rolled';
    if (raw.type === 'spawn_goal') {
      e.asset = ASSETS.includes(raw.asset) ? raw.asset : 'intel';
      e.method = METHODS.includes(raw.method) ? raw.method : 'intrigue';
    }
    if (m.status) { e.status = CAST_STATUSES.includes(raw.status) ? raw.status : 'compromised'; e.pick = raw.pick === 'leverage' ? 'leverage' : 'member'; }
    if (m.title) { e.title = str(raw.title, 160).trim(); if (!e.title) return null; }
    if (m.days) e.days = clampInt(raw.days, 0, 365, 7);
    if (m.place) e.action = PLACE_ACTIONS[raw.action] ? raw.action : 'lose';
    return e;
  }
  function sanitizeEntry(raw = {}) {
    const table = TABLES[raw.table] ? raw.table : null;
    if (!table) return { ok: false, error: 'Pick a table.' };
    const text = str(raw.text, 2000).trim();
    if (!text) return { ok: false, error: 'An entry needs some text.' };
    const line = LINES.includes(raw.line) ? raw.line : 'any';
    const methods = Array.isArray(raw.methods) ? [...new Set(raw.methods.filter(m => METHODS.includes(m)))] : [];
    const level = table === 'exposure' ? (LEVELS.includes(+raw.level) ? +raw.level : 4) : 0;
    const effects = (Array.isArray(raw.effects) ? raw.effects : []).slice(0, MAX_EFFECTS).map(sanitizeEffect).filter(Boolean);
    return { ok: true, value: { table, line, text, weight: clampInt(raw.weight, 1, 5, 2), methods, level, effects } };
  }

  function sanitizeOptions(raw = {}, base = {}) {
    const out = {
      complications: ['always', 'third', 'never'].includes(raw.complications) ? raw.complications : (base.complications || 'third'),
      windfalls: 'windfalls' in raw ? !!raw.windfalls : (base.windfalls ?? true),
      disabled: Array.isArray(raw.disabled) ? [...new Set(raw.disabled.filter(id => DEFAULTS.some(d => d.id === id)))] : (base.disabled || []),
      // Downtime actions each player may submit per turn (phase 5)
      actions_per_turn: 'actions_per_turn' in raw ? Math.max(0, Math.min(5, parseInt(raw.actions_per_turn, 10) || 0)) : (base.actions_per_turn ?? 2),
    };
    return out;
  }
  const DEFAULT_OPTIONS = { complications: 'third', windfalls: true, disabled: [], actions_per_turn: 2 };

  // Every entry in play for a chronicle: enabled defaults plus its own
  function active(custom = [], options = DEFAULT_OPTIONS) {
    const off = new Set(options.disabled || []);
    return [...DEFAULTS.filter(d => !off.has(d.id)), ...custom.map(c => ({ ...c, id: `c:${c.id}`, custom: true }))];
  }

  // One line describing an effect, for tables and the turn review
  function describeEffect(e) {
    const sign = n => (n > 0 ? '+' : '') + n;
    const who = e.who === 'rival' ? 'Rival ' : '';
    switch (e.type) {
      case 'stability': return `${who}Stability ${sign(e.n)}`;
      case 'exposure':  return `${who}Exposure ${sign(e.n)}`;
      case 'asset':     return `${who}${e.asset === 'rolled' ? 'Asset rolled' : cap(e.asset)} ${sign(e.n)}`;
      case 'relation':  return `Relation with rival ${sign(e.n)}`;
      case 'standing':  return `Standing with PCs ${sign(e.n)}`;
      case 'cast':      return `${e.pick === 'leverage' ? 'A leverage NPC' : 'A member'} is ${e.status}`;
      case 'progress':  return `This goal ${sign(e.n)} progress`;
      case 'rival_progress': return `Rival’s goal ${sign(e.n)} progress`;
      case 'spawn_goal': return `Rival starts a goal: “${e.title}”`;
      case 'event':     return `Event in ${e.days} day${e.days === 1 ? '' : 's'}: “${e.title}”`;
      case 'tie_threat': return 'PC ties to them are in danger';
      case 'rumour':    return `Rumour: “${e.title}”`;
      case 'place':     return e.action === 'contest' ? (e.who === 'rival' ? 'The faction contests one of the rival’s places' : 'The rival contests one of its places')
        : `${e.who === 'rival' ? 'Rival' : 'The faction'} ${PLACE_ACTIONS[e.action] || 'loses a place'}`;
      default: return e.type;
    }
  }
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';

  const api = {
    TABLES, TABLE_ORDER, LEVELS, LINES, CAST_STATUSES, WHO, EFFECTS, EFFECT_ORDER, MAX_EFFECTS, PLACE_ACTIONS,
    DEFAULTS, DEFAULT_OPTIONS, candidates, pick, fill, active, sanitizeEntry, sanitizeEffect, sanitizeOptions, describeEffect,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingTables = api;
})(typeof window !== 'undefined' ? window : globalThis);
