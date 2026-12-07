'use strict';
// Starter cities (WEB-PLAN-2026-12-04.md, step 7d): small ready-made webs to
// begin a setting from. Each is original: its people, places and plots are
// invented here, set in whatever city the Storyteller names. Factions come
// from the sourcebook templates (public/data/setting-templates.json), so they
// carry the books' notes; a few local factions sit under them.
//
// A starter is written with keys, not ids. build() turns it into the setting
// file format of step 7a, and it is applied with the same code and checks as
// an imported file (setting-transfer.js), into an empty setting.
const fs = require('fs');
const path = require('path');

let templates = null;
const tpl = id => {
  if (!templates) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'setting-templates.json'), 'utf8'));
    templates = new Map(d.factions.map(f => [f.id, f]));
  }
  return templates.get(id) || null;
};

const STARTERS = [
  // ── Vampire: a Prince near the end ─────────────────────────────────────────
  {
    id: 'princes-last-winter', title: 'The Prince’s last winter', lines: ['vampire', 'hunter', 'mortal'],
    blurb: 'An old Camarilla Prince is tired of ruling, and everyone can smell it. The Anarchs hold the docks, a Sabbat pack waits in the suburbs, and an inquisitor has started counting the missing.',
    description: 'The Camarilla has held the city for ninety years under one Prince. This winter he stopped coming to Elysium. His Seneschal is already acting like his heir, his Sheriff is not sure whom she serves, and the Anarch baron of the docks thinks the city is finally ready to change hands. Outside the city limits a Sabbat pack is listening for weakness, and a priest of the Society of Leopold has a list of names.',
    factions: [
      { key: 'cam', template: 'camarilla', tier: 3, notes: 'The court is loyal to the office, not the man. Whoever looks most like the next Prince will get the votes.' },
      { key: 'anarch', template: 'anarch-movement', tier: 2, notes: 'Holds the docks and the bars along the river. Strong enough to bargain, not yet strong enough to rule.' },
      { key: 'sabbat', template: 'sabbat', tier: 2, notes: 'One pack, the Ashen Choir, camped in a closed church outside the city. Sent to test the walls, not to take them.' },
      { key: 'leopold', template: 'society-of-leopold', tier: 1, notes: 'One priest and two lay helpers. They know what they are looking for, and they are getting close.' },
      { key: 'police', template: 'city-police', tier: 2, notes: 'The captain of the Ninth Precinct has been paid for decades without knowing by whom.' },
    ],
    cast: [
      { key: 'vance', name: 'Aurelio Vance', faction: 'cam', line: 'vampire', role: 'Prince (Ventrue)', leader: true, disposition: 0,
        public_text: 'Courtly, soft-spoken, rarely seen. Gives audiences from behind a screen.', notes: 'He wants to meet the sun. He has not told anyone, but his Seneschal has guessed.' },
      { key: 'rook', name: 'Ilse Rook', faction: 'cam', line: 'vampire', role: 'Seneschal (Tremere)', disposition: -1,
        public_text: 'Runs the court in all but name. Polite, precise, never in a hurry.', notes: 'Is quietly gathering the votes of the Primogen. Wants the Prince to go before anyone else is ready.' },
      { key: 'holt', name: 'Maren Holt', faction: 'cam', line: 'vampire', role: 'Sheriff (Brujah)', disposition: 1,
        public_text: 'Former Anarch who came over thirty years ago. Fair, hard, tired.', notes: 'Owes her place to the Prince personally. If he goes, she is the first thing the new regime cleans up.' },
      { key: 'okafor', name: 'Teodor Okafor', faction: 'anarch', line: 'vampire', role: 'Baron of the docks (Brujah)', leader: true, disposition: 1,
        public_text: 'Loud, generous, keeps an open door at the Lantern bar.', notes: 'Has a deal half-made with the Seneschal: the docks recognised as a Barony in return for his support.' },
      { key: 'wren', name: 'Calla Wren', faction: 'cam', line: 'vampire', role: 'Harpy (Toreador)', disposition: 0,
        public_text: 'Keeps the court’s ledger of boons and slights, and enjoys it.', notes: 'Secretly Okafor’s lover. If it came out, it would end her at court.' },
      { key: 'ash', name: 'Brother Ash', faction: 'sabbat', line: 'vampire', role: 'Priest of the Ashen Choir (Lasombra antitribu)', leader: true, disposition: -3,
        public_text: 'Nobody has seen his face clearly.', notes: 'Waiting for the court to split. Has a contact inside it, though not the one anyone would guess.' },
      { key: 'quill', name: 'Father Tomas Quill', faction: 'leopold', line: 'hunter', role: 'Inquisitor', leader: true, disposition: -2,
        public_text: 'A parish priest new to St. Brendan’s, interested in the old missing-persons files.', notes: 'Has matched three disappearances to the Lantern bar. Next he will look at who owns it.' },
      { key: 'imari', name: 'Captain Rosa Imari', faction: 'police', line: 'mortal', role: 'Captain, Ninth Precinct', leader: true, disposition: 0,
        public_text: 'Career cop. Her precinct’s numbers are always good.', notes: 'A ghoul of the Prince for twelve years. Without his blood she has a month, perhaps less.' },
    ],
    places: [
      { key: 'opera', name: 'The Merriweather Opera House', kind: 'Elysium', line: 'vampire', holder: 'cam', rating: 3, description: 'Gilded, half-restored, closed to the public on Thursdays.' },
      { key: 'lantern', name: 'The Lantern', kind: 'Bar and Rack', line: 'vampire', holder: 'anarch', contested: ['cam'], rating: 2, description: 'A dock bar with a back room nobody from the court is invited into.' },
      { key: 'tower', name: 'Vance Building', kind: 'Haven', line: 'vampire', holder: 'cam', rating: 4, description: 'A 1920s office tower. The top three floors have no windows any more.' },
      { key: 'church', name: 'St. Agatha’s (closed)', kind: 'Church', line: 'vampire', holder: 'sabbat', rating: 1, description: 'A shuttered church past the city line. Lights in the crypt at night.' },
      { key: 'ninth', name: 'Ninth Precinct', kind: 'Police station', line: 'mortal', holder: 'police', rating: 2, description: 'Covers the docks and the old downtown.' },
    ],
    threads: [
      { key: 'succession', name: 'Who will be Prince?', kind: 'plot', description: 'Rook has the Primogen, Okafor has the streets, Holt has the law. Each needs the others or a reason to remove them.', public_text: 'The Prince has not been seen at Elysium since the first snow.' },
      { key: 'sun', name: 'The Prince wants the sun', kind: 'secret', description: 'Vance means to end himself at the solstice. Only Rook has guessed. Imari will die with his blood.' },
      { key: 'missing', name: 'The missing from the docks', kind: 'threat', description: 'Father Quill has tied three disappearances to the Lantern. A raid would expose the docks Anarchs and, through them, everyone.', public_text: 'A new priest is asking about old missing-persons cases.' },
      { key: 'bribe', name: 'The Sheriff took Sabbat money', kind: 'rumour', description: 'False. Spread by Brother Ash’s contact to split the court. Who the contact is: your call.', public_text: 'People say the Sheriff took money from the wrong side.' },
    ],
    links: [
      { a: 'vance', b: 'rook', type: 'mentor', strength: 3 },
      { a: 'rook', b: 'vance', type: 'secret', hidden: true, label: 'Knows he wants to die', strength: 4 },
      { a: 'rook', b: 'holt', type: 'rival', strength: 3 },
      { a: 'okafor', b: 'holt', type: 'enemy', label: 'She left the Movement', strength: 4 },
      { a: 'wren', b: 'okafor', type: 'romance', hidden: true, strength: 4 },
      { a: 'okafor', b: 'rook', type: 'boon', label: 'A Barony for his vote', hidden: true, strength: 3 },
      { a: 'imari', b: 'vance', type: 'blood_bond', strength: 5 },
      { a: 'holt', b: 'vance', type: 'boon', label: 'Her place at court', strength: 4 },
      { a: 'quill', b: 'missing', type: 'pursues', strength: 4 },
      { a: 'lantern', b: 'missing', type: 'involved', strength: 3 },
      { a: 'ash', b: 'bribe', type: 'involved', hidden: true, label: 'Started it', strength: 3 },
      { a: 'rook', b: 'succession', type: 'pursues', strength: 4 },
      { a: 'okafor', b: 'succession', type: 'pursues', strength: 3 },
      { a: 'vance', b: 'sun', type: 'involved', strength: 5 },
    ],
    relations: [
      ['cam', 'anarch', -1, 'An old truce over the docks, wearing thin.'],
      ['cam', 'sabbat', -3, 'Sword and Tower.'],
      ['anarch', 'sabbat', -2, 'The Choir would burn the Lantern first.'],
      ['leopold', 'anarch', -2, 'Quill’s trail leads to the docks.'],
      ['police', 'cam', 1, 'Bought, without knowing it.'],
    ],
    goals: [
      { faction: 'sabbat', title: 'Find the crack in the court', kind: 'standard', scope: 'significant', asset: 'intel', method: 'intrigue', target_faction: 'cam' },
      { faction: 'anarch', title: 'Make the docks a Barony', kind: 'standard', scope: 'major', asset: 'influence', method: 'politics', target_faction: 'cam' },
      { faction: 'leopold', title: 'Raid the Lantern', kind: 'standard', scope: 'significant', asset: 'intel', method: 'stealth', target_faction: 'anarch' },
    ],
  },

  // ── Mage: a chantry and a research park ────────────────────────────────────
  {
    id: 'chantry-town', title: 'The chantry and the research park', lines: ['mage'],
    blurb: 'A small Tradition chantry has guarded a Node for a century. Now a Technocratic research park has opened on the ridge above it, a generous benefactor is funding the town library, and the Node is going quiet.',
    description: 'The Hollow Oak chantry is six mages, a garden and a well that is older than the town. For a hundred years nobody else wanted it. Then Ridgeline Research Park opened on the hill, the Node began to weaken, and a philanthropist named Felix Arden started paying for everything the town needed. Something has also begun to sing in the flooded quarry.',
    factions: [
      { key: 'council', template: 'council-of-nine', tier: 2, notes: 'The Hollow Oak chantry: mostly Verbena and Hermetic, poor in money, rich in old pacts.' },
      { key: 'tech', template: 'technocratic-union', tier: 3, notes: 'Ridgeline Research Park: a Progenitor and Iteration X construct with a New World Order liaison.' },
      { key: 'neph', template: 'nephandi', tier: 1, notes: 'One mage and a dozen grateful townspeople who do not know what they serve.' },
      { key: 'maraud', template: 'marauders', tier: 1, notes: 'One Marauder, the Laughing Bride, whose Quiet is leaking into the quarry.' },
    ],
    cast: [
      { key: 'sorell', name: 'Margit Sorell', faction: 'council', line: 'mage', role: 'Deacon of Hollow Oak (Verbena)', leader: true, disposition: 1,
        public_text: 'Runs the herb shop on Mill Street. Knows everyone’s grandmother.', notes: 'Believes the Technocracy is draining the Node on purpose. She is half right.' },
      { key: 'bram', name: 'Elias Bram', faction: 'council', line: 'mage', role: 'Chantry scholar (Order of Hermes)', disposition: 1,
        public_text: 'Teaches Latin at the high school. Lives in the library.', notes: 'Has been accepting rare books from the Arden Foundation. One of them has started answering him.' },
      { key: 'lennox', name: 'Dr. Priya Lennox', faction: 'tech', line: 'mage', role: 'Director, Ridgeline (Progenitors)', leader: true, disposition: 0,
        public_text: 'Gives the town’s science fair prizes. Pleasant, busy, sincere.', notes: 'The park’s labs do draw on the Node, as a side effect she has not been told about. She would stop it if she knew.' },
      { key: 'coyle', name: 'Agent Coyle', faction: 'tech', line: 'mage', role: 'NWO liaison', disposition: -2,
        public_text: 'A man in a grey suit who is always at council meetings.', notes: 'Knows exactly what the labs do to the Node. Wants the chantry to break first.' },
      { key: 'jun', name: 'Juniper Vey', faction: null, line: 'mage', role: 'Orphan, newly Awakened', disposition: 2,
        public_text: 'Nineteen, works the night shift at the gas station, sees things.', notes: 'Both sides would like to recruit her. The Bride already has.' },
      { key: 'arden', name: 'Felix Arden', faction: 'neph', line: 'mage', role: 'Philanthropist', leader: true, disposition: 1,
        public_text: 'Rebuilt the library, the clinic and the bandstand. Everyone loves him.', notes: 'A Nephandus. His gifts open the town, a little at a time, to something outside.' },
      { key: 'bride', name: 'The Laughing Bride', faction: 'maraud', line: 'mage', role: 'Marauder', leader: true, disposition: -1,
        public_text: 'A woman in a wedding dress seen near the quarry at dusk.', notes: 'Her wedding is always about to begin. When it does, the quarry will be somewhere else.' },
    ],
    places: [
      { key: 'node', name: 'The Hollow Oak well', kind: 'Node', line: 'mage', holder: 'council', contested: ['tech'], rating: 3, description: 'A stone well in the chantry garden. The water used to taste of iron and pine.' },
      { key: 'park', name: 'Ridgeline Research Park', kind: 'Construct', line: 'mage', holder: 'tech', rating: 4, description: 'Three glass buildings on the ridge, a security gate, a very good cafeteria.' },
      { key: 'library', name: 'Arden Memorial Library', kind: 'Library', line: 'mage', holder: 'neph', rating: 2, description: 'New wing, old stacks. The rare-book room is locked even to the librarian.' },
      { key: 'quarry', name: 'The flooded quarry', kind: 'Shallowing', line: 'mage', holder: 'maraud', rating: 2, description: 'Cold water, no bottom anyone has found. Music some nights.' },
    ],
    threads: [
      { key: 'drying', name: 'The Node is going quiet', kind: 'mystery', description: 'The labs draw on it, the Bride’s Quiet bends it, and Arden’s books are using it. Each thinks it is someone else.', public_text: 'The water in the Hollow Oak well has started to taste of nothing.' },
      { key: 'gift', name: 'Arden’s gifts', kind: 'secret', description: 'Every building Arden funds is one more doorway. The library is the last one he needs.' },
      { key: 'wedding', name: 'The Bride’s wedding', kind: 'threat', description: 'When the Bride finds a groom, the quarry and everyone near it will slip into her Quiet. She thinks Bram would do nicely.', public_text: 'Music from the quarry, louder each week.' },
      { key: 'map', name: 'Trace the ley line', kind: 'quest', description: 'Follow the Node’s ley line to learn what is drawing on it.', public_text: 'Someone needs to find out where the well’s power is going.',
        steps: [{ text: 'Survey the line from the well to the ridge', public: true }, { text: 'Get inside the park’s lower labs', public: true }, { text: 'Find the second draw, under the library', public: false }] },
    ],
    links: [
      { a: 'sorell', b: 'bram', type: 'ally', strength: 4 },
      { a: 'sorell', b: 'lennox', type: 'rival', strength: 2, label: 'Civil, in public' },
      { a: 'coyle', b: 'lennox', type: 'secret', hidden: true, label: 'Knows what the labs do', strength: 4 },
      { a: 'arden', b: 'bram', type: 'mentor', hidden: true, label: 'The books', strength: 3 },
      { a: 'bride', b: 'jun', type: 'haunts', strength: 3 },
      { a: 'bride', b: 'bram', type: 'pursues', label: 'Her chosen groom', hidden: true, strength: 3 },
      { a: 'jun', b: 'sorell', type: 'neutral', strength: 1 },
      { a: 'park', b: 'drying', type: 'involved', strength: 3 },
      { a: 'library', b: 'drying', type: 'involved', hidden: true, strength: 2 },
      { a: 'arden', b: 'gift', type: 'involved', strength: 5 },
      { a: 'bride', b: 'wedding', type: 'involved', strength: 5 },
      { a: 'sorell', b: 'map', type: 'pursues', strength: 3 },
    ],
    relations: [
      ['council', 'tech', -2, 'The park sits over their ley line.'],
      ['council', 'neph', 0, 'They do not know he is there.'],
      ['tech', 'neph', 0, 'Arden funds the park’s outreach programme.'],
      ['maraud', 'council', -1, 'The Bride’s Quiet bends their Node.'],
      ['maraud', 'tech', -2, 'The labs’ instruments scream near the quarry.'],
    ],
    goals: [
      { faction: 'tech', title: 'Secure the well for study', kind: 'seize', scope: 'major', asset: 'might', method: 'commerce', target_place: 'node' },
      { faction: 'neph', title: 'Open the library', kind: 'standard', scope: 'major', asset: 'mystique', method: 'ritual' },
      { faction: 'council', title: 'Learn who is draining the Node', kind: 'standard', scope: 'significant', asset: 'intel', method: 'ritual' },
    ],
  },

  // ── Werewolf: a caern and a mill ───────────────────────────────────────────
  {
    id: 'riven-stone', title: 'The last caern in the valley', lines: ['werewolf', 'mortal'],
    blurb: 'A small sept guards the last caern in a logging valley. The mill wants to expand onto the ridge, the county board is about to vote, and something in the old mine is calling to the sept’s youngest cub.',
    description: 'The Sept of the Riven Stone is old and shrinking: one elder, a handful of Garou, a caern in a split boulder above the river. Halvorsen Timber & Paper has run the valley’s mill for sixty years and now wants the ridge. The county board votes in spring. Under the abandoned silver mine, a Black Spiral hive has been patiently digging toward the caern.',
    factions: [
      { key: 'sept', template: 'garou-nation', tier: 2, name: 'Sept of the Riven Stone', notes: 'One elder, six Garou, a few Kinfolk families in the valley.' },
      { key: 'pentex', template: 'pentex', tier: 3, notes: 'The valley matters to Pentex only through its subsidiary.' },
      { key: 'mill', name: 'Halvorsen Timber & Paper', line: 'werewolf', kind: 'corporation', parent: 'pentex', tier: 2, assets: { might: 2, wealth: 4, influence: 3, intel: 2, mystique: 1 }, methods: { commerce: 4, politics: 3, force: 2, intrigue: 2 },
        description: 'The valley’s biggest employer for three generations. Bought by a holding company in 1987; nobody in town noticed.', notes: 'A Pentex subsidiary. The expansion would put a pulp plant on the ridge, over the caern.' },
      { key: 'bsd', template: 'black-spiral-dancers', tier: 1, notes: 'A small hive in the old silver mine. Patient.' },
      { key: 'county', template: 'city-hall', tier: 2, name: 'County board', notes: 'Five members. The mill vote is three to two either way.' },
    ],
    cast: [
      { key: 'winters', name: 'Sees-Three-Winters', faction: 'sept', line: 'werewolf', role: 'Sept elder (Uktena Theurge)', leader: true, disposition: 2,
        public_text: 'An old woman who lives above the river and sells honey.', notes: 'Knows she has perhaps two winters left. Has not chosen who will keep the caern.' },
      { key: 'wrecks', name: 'Wrecks-the-Road', faction: 'sept', line: 'werewolf', role: 'Warder (Get of Fenris Ahroun)', disposition: 1,
        public_text: 'Drives a tow truck. Has been in a lot of bar fights.', notes: 'Wants to burn the mill down. Is one bad night from doing it.' },
      { key: 'kestrel', name: 'Kestrel', faction: 'sept', line: 'werewolf', role: 'Cub (Children of Gaia)', disposition: 2,
        public_text: 'Seventeen, first Change last summer, angry at everything.', notes: 'Something under the mine has been talking to her in dreams. It knows her mother’s name.' },
      { key: 'halvorsen', name: 'Douglas Halvorsen', faction: 'mill', line: 'mortal', role: 'Chief executive', leader: true, disposition: 0,
        public_text: 'Third-generation mill boss. Coaches Little League.', notes: 'Does not know who really owns the company. Is starting to suspect.' },
      { key: 'marr', name: 'Sheila Marr', faction: 'pentex', line: 'mortal', role: 'Regional consultant', leader: true, disposition: -2,
        public_text: 'Arrived from head office in the autumn. Stays at the motel.', notes: 'Pentex’s real hand in the valley. Has a First Team on call.' },
      { key: 'teeth', name: 'Twelve-Teeth', faction: 'bsd', line: 'werewolf', role: 'Hive leader', leader: true, disposition: -3,
        public_text: '', notes: 'Was born in this valley. Was Kestrel’s mother’s packmate, once.' },
      { key: 'achterberg', name: 'Ben Achterberg', faction: 'county', line: 'mortal', role: 'County board member', disposition: 0,
        public_text: 'Hardware store owner, swing vote, honest.', notes: 'Will vote for the mill if the jobs are real. Could be shown they are not.' },
      { key: 'oduya', name: 'Lena Oduya', faction: null, line: 'mortal', role: 'Reporter, the Valley Courier', disposition: 1,
        public_text: 'Runs the local paper almost single-handed.', notes: 'Has water samples from below the mill. Has not yet had them tested.' },
    ],
    places: [
      { key: 'caern', name: 'The Riven Stone', kind: 'Caern', line: 'werewolf', holder: 'sept', contested: ['mill'], rating: 3, description: 'A split boulder on the ridge, and a spring between the halves.' },
      { key: 'millsite', name: 'Halvorsen Mill No. 2', kind: 'Mill', line: 'werewolf', holder: 'mill', rating: 3, description: 'Steam, sawdust, and a smell the river carries for miles.' },
      { key: 'mine', name: 'The Argent mine', kind: 'Hive', line: 'werewolf', holder: 'bsd', rating: 2, description: 'Closed in 1951. The gate chain is new.' },
      { key: 'court', name: 'County courthouse', kind: 'Government', line: 'mortal', holder: 'county', rating: 2, description: 'Where the board meets on the first Tuesday of the month.' },
    ],
    threads: [
      { key: 'vote', name: 'The ridge vote', kind: 'quest', description: 'The county board votes on the mill’s expansion in spring. Three votes either way decide whether the caern survives the year.', public_text: 'The county board will vote on the mill’s expansion onto the ridge.',
        steps: [{ text: 'Find out how each board member will vote', public: true }, { text: 'Get Oduya’s water samples tested', public: true }, { text: 'Learn who owns the holding company', public: false }] },
      { key: 'river', name: 'Poison in the river', kind: 'secret', description: 'The mill has been dumping into the river for years. Oduya’s samples prove it, if anyone tests them.' },
      { key: 'calling', name: 'The voice under the mine', kind: 'threat', description: 'Twelve-Teeth is calling Kestrel down. If she goes, the hive learns the caern’s ways.', public_text: 'The cub has been having nightmares.' },
    ],
    links: [
      { a: 'winters', b: 'kestrel', type: 'mentor', strength: 3 },
      { a: 'wrecks', b: 'halvorsen', type: 'enemy', strength: 4 },
      { a: 'marr', b: 'halvorsen', type: 'leads', hidden: true, label: 'His real boss', strength: 4 },
      { a: 'teeth', b: 'kestrel', type: 'haunts', hidden: true, label: 'Calls her down', strength: 4 },
      { a: 'teeth', b: 'kestrel', type: 'family', hidden: true, label: 'Her mother’s packmate', strength: 2 },
      { a: 'halvorsen', b: 'achterberg', type: 'neutral', label: 'Same Rotary club', strength: 2 },
      { a: 'oduya', b: 'river', type: 'involved', strength: 3 },
      { a: 'millsite', b: 'river', type: 'involved', hidden: true, strength: 4 },
      { a: 'winters', b: 'vote', type: 'pursues', strength: 3 },
      { a: 'marr', b: 'vote', type: 'pursues', strength: 4 },
      { a: 'teeth', b: 'calling', type: 'involved', strength: 5 },
      { a: 'kestrel', b: 'calling', type: 'involved', strength: 4 },
    ],
    relations: [
      ['sept', 'mill', -2, 'The expansion would cover the caern.'],
      ['sept', 'pentex', -3, 'The Wyrm’s own.'],
      ['sept', 'bsd', -3, 'Old blood, old hate.'],
      ['pentex', 'bsd', 1, 'Useful to each other, without saying so.'],
      ['mill', 'county', 1, 'The biggest employer gets a hearing.'],
    ],
    goals: [
      { faction: 'mill', title: 'Win the ridge vote', kind: 'standard', scope: 'major', asset: 'influence', method: 'politics', target_faction: 'county' },
      { faction: 'bsd', title: 'Dig through to the caern', kind: 'standard', scope: 'grand', asset: 'might', method: 'stealth', target_faction: 'sept' },
      { faction: 'sept', title: 'Choose the next keeper', kind: 'consolidate', scope: 'significant', asset: 'mystique', method: 'ritual' },
    ],
  },

  // ── Crossover: a crossroads city ───────────────────────────────────────────
  {
    id: 'crossroads', title: 'Crossroads', lines: ['vampire', 'mage', 'werewolf', 'hunter', 'mortal'],
    blurb: 'A small rust-belt city where everyone’s territory overlaps. A Camarilla outpost, a Garou sept, a lone chantry and a hunter cell share six square miles and one unspoken truce, and the truce has just been broken.',
    description: 'Too small for anyone to rule, too strategic for anyone to leave: a rail junction city where the interstate crosses the river. For twenty years a handshake truce has kept vampires, Garou and mages out of each other’s way. Last week a Garou Kinfolk was found drained in the rail yard, and every side is sure who did it.',
    factions: [
      { key: 'cam', template: 'camarilla', tier: 1, name: 'Camarilla outpost', notes: 'A Prince in name, four vampires in fact.' },
      { key: 'sept', template: 'garou-nation', tier: 2, name: 'Sept of the Iron Bridge', notes: 'The strongest side in the city, and the angriest this week.' },
      { key: 'council', template: 'council-of-nine', tier: 1, notes: 'Two mages and a bookshop. Honest brokers of the truce.' },
      { key: 'cell', template: 'independent-hunter-cell', tier: 1, notes: 'Three people who saw something in the rail yard and will not let it go.' },
      { key: 'crew', template: 'organized-crime-syndicate', tier: 2, name: 'The Ferrante crew', notes: 'Runs the yard, the trucks and the card games. Pays everyone.' },
    ],
    cast: [
      { key: 'dunmore', name: 'Hal Dunmore', faction: 'cam', line: 'vampire', role: 'Prince (Ventrue)', leader: true, disposition: 0,
        public_text: 'Owns the hotel by the station. Keeps very late hours.', notes: 'Did not order the killing. Is not sure none of his three did.' },
      { key: 'pike', name: 'Lucy Pike', faction: 'cam', line: 'vampire', role: 'Neonate (Gangrel)', disposition: 1,
        public_text: 'Works nights at the rail yard.', notes: 'She found the body. She also fed in the yard that night, from someone else.' },
      { key: 'ironjaw', name: 'Ironjaw', faction: 'sept', line: 'werewolf', role: 'Sept leader (Shadow Lord Ahroun)', leader: true, disposition: -1,
        public_text: 'Runs the scrapyard under the bridge.', notes: 'Wants a war he can win. This is the excuse he has waited for.' },
      { key: 'moss', name: 'Abigail Moss', faction: 'council', line: 'mage', role: 'Bookseller (Celestial Chorus)', leader: true, disposition: 2,
        public_text: 'Hosts the truce meetings in her shop’s back room.', notes: 'Has a way to see what happened in the yard, at a price she does not want to pay.' },
      { key: 'reyes', name: 'Danny Reyes', faction: 'cell', line: 'hunter', role: 'Rail worker, newly Imbued', leader: true, disposition: 1,
        public_text: 'Quiet, careful, has started carrying a road flare everywhere.', notes: 'Saw the killer. It was not a vampire.' },
      { key: 'ferrante', name: 'Nico Ferrante', faction: 'crew', line: 'mortal', role: 'Boss', leader: true, disposition: 0,
        public_text: 'Third generation. Gives to every church in town.', notes: 'Ghoul to nobody, pays all sides. Hired the killer for a mortal reason, and got more than he paid for.' },
    ],
    places: [
      { key: 'yard', name: 'The rail yard', kind: 'Rail yard', line: 'mortal', holder: 'crew', contested: ['sept', 'cam'], rating: 2, description: 'Where the body was found. Sodium lights and a lot of shadows.' },
      { key: 'shop', name: 'Moss & Daughter, Books', kind: 'Sanctum', line: 'mage', holder: 'council', rating: 2, description: 'Neutral ground. Tea, old maps and a back room with five chairs.' },
      { key: 'bridge', name: 'The Iron Bridge', kind: 'Caern', line: 'werewolf', holder: 'sept', rating: 2, description: 'An 1890s rail bridge. The caern is in the stone pier under it.' },
      { key: 'hotel', name: 'Station Hotel', kind: 'Elysium', line: 'vampire', holder: 'cam', rating: 2, description: 'Faded grandeur and a bar that never closes.' },
    ],
    threads: [
      { key: 'killing', name: 'The killing in the yard', kind: 'mystery', description: 'A Garou Kinfolk drained and left in the yard. Ferrante hired a killer who was not human; the draining was staged to start a war.', public_text: 'A man was found dead in the rail yard, drained of blood.' },
      { key: 'truce', name: 'The handshake truce', kind: 'plot', description: 'Twenty years of peace, held together by Moss and habit. Ironjaw wants it gone by the new moon.', public_text: 'The city’s supernatural powers keep an old, unwritten truce.' },
    ],
    links: [
      { a: 'ironjaw', b: 'dunmore', type: 'enemy', strength: 4 },
      { a: 'moss', b: 'dunmore', type: 'neutral', label: 'Truce partners', strength: 2 },
      { a: 'moss', b: 'ironjaw', type: 'neutral', label: 'Truce partners', strength: 2 },
      { a: 'pike', b: 'killing', type: 'involved', hidden: true, label: 'Found the body', strength: 3 },
      { a: 'reyes', b: 'killing', type: 'involved', label: 'Witness', strength: 4 },
      { a: 'ferrante', b: 'killing', type: 'involved', hidden: true, label: 'Hired the killer', strength: 5 },
      { a: 'ferrante', b: 'dunmore', type: 'boon', label: 'Hotel debts', strength: 2 },
      { a: 'ironjaw', b: 'truce', type: 'pursues', label: 'To end it', strength: 4 },
      { a: 'moss', b: 'truce', type: 'involved', strength: 4 },
    ],
    relations: [
      ['cam', 'sept', -2, 'The truce is all that stands between them.'],
      ['council', 'cam', 1, 'Brokers.'],
      ['council', 'sept', 1, 'Brokers.'],
      ['crew', 'cam', 1, 'Business.'],
      ['cell', 'cam', -1, 'They think they know who did it.'],
    ],
    goals: [
      { faction: 'sept', title: 'Drive the vampires out', kind: 'standard', scope: 'major', asset: 'might', method: 'force', target_faction: 'cam' },
      { faction: 'council', title: 'Find the real killer', kind: 'standard', scope: 'significant', asset: 'intel', method: 'ritual' },
    ],
  },
];

// Hand-placed positions for each starter's map (card centres, in map units),
// so a new city opens laid out by faction rather than in a tangle. Arranged so
// no card overlaps another and no tie runs through a card that is not one of
// its ends. They are ordinary positions: Tidy or a drag moves them as usual.
const LAYOUTS = {
  'princes-last-winter': {
    ninth: [0, 0], tower: [250, 0], opera: [500, 0], wren: [750, 0], lantern: [1200, 0],
    police: [0, 140], cam: [500, 140], anarch: [1150, 140], missing: [1460, 140],
    quill: [1460, 230],
    imari: [0, 280], vance: [330, 280], rook: [730, 280],
    okafor: [1150, 330],
    sun: [230, 420], leopold: [1460, 420],
    holt: [500, 440], succession: [1150, 440],
    ash: [470, 580], sabbat: [770, 580],
    bribe: [470, 720], church: [770, 720],
  },
  'chantry-town': {
    map: [0, 0], node: [450, 0], park: [1300, 0],
    council: [200, 150], tech: [900, 150],
    lennox: [650, 200],
    coyle: [1100, 300],
    sorell: [0, 350], bram: [350, 350],
    drying: [800, 400],
    arden: [300, 450],
    gift: [0, 500],
    library: [0, 600], bride: [700, 600], maraud: [950, 600], quarry: [1200, 600],
    neph: [150, 700],
    jun: [450, 750], wedding: [950, 750],
  },
  'riven-stone': {
    millsite: [900, 0],
    caern: [200, 50], vote: [600, 50],
    marr: [1050, 100],
    winters: [0, 150], mill: [750, 150],
    pentex: [1300, 200],
    sept: [250, 250],
    wrecks: [500, 300],
    halvorsen: [800, 350],
    kestrel: [200, 500], achterberg: [800, 500], county: [1200, 500], court: [1450, 500],
    calling: [200, 650], teeth: [500, 650], river: [1050, 650], oduya: [1350, 650],
    bsd: [750, 700],
    mine: [750, 800],
  },
  crossroads: {
    hotel: [0, 0], council: [650, 0], shop: [950, 0], bridge: [1300, 0],
    moss: [650, 150],
    cam: [150, 200], sept: [1250, 200],
    dunmore: [450, 250], ironjaw: [1000, 250],
    pike: [0, 300],
    truce: [600, 350],
    killing: [650, 450],
    ferrante: [350, 600], reyes: [1000, 600],
    crew: [250, 750], yard: [650, 750],
    cell: [950, 800],
  },
};
for (const s of STARTERS) s.layout = LAYOUTS[s.id] || null;

// The list shown when starting a setting
function list() {
  return STARTERS.map(s => ({ id: s.id, title: s.title, lines: s.lines, blurb: s.blurb,
    counts: { factions: s.factions.length, cast: s.cast.length, places: s.places.length, threads: s.threads.length, links: s.links.length } }));
}

// A starter as a setting file (setting-transfer.js format), named for the city
function build(id, { name = '', year = '' } = {}) {
  const s = STARTERS.find(x => x.id === id); if (!s) return null;
  const ids = new Map(); let next = 1;
  const id_ = k => { if (k == null) return null; if (!ids.has(k)) ids.set(k, next++); return ids.get(k); };
  const kindOf = new Map([
    ...s.factions.map(f => [f.key, 'faction']), ...s.cast.map(c => [c.key, 'cast']),
    ...s.places.map(p => [p.key, 'place']), ...s.threads.map(t => [t.key, 'thread'])]);
  const factions = s.factions.map(f => {
    const t = f.template ? tpl(f.template) : null;
    return {
      id: id_(f.key), name: f.name || t?.name || f.key, line: f.line || t?.line || 'mortal', kind: f.kind || t?.kind || '',
      template_id: t ? t.id : '', tier: f.tier || t?.tier_range?.[0] || 1,
      assets: f.assets || t?.assets || {}, methods: f.methods || t?.methods || {},
      description: f.description || t?.summary || '', notes: f.notes || '',
      parent_id: f.parent ? id_(f.parent) : null,
      leader_cast_id: (() => { const l = s.cast.find(c => c.faction === f.key && c.leader); return l ? id_(l.key) : null; })(),
    };
  });
  return {
    format: 'm20-living-setting', version: 1,
    setting: { name: name || s.title, year, description: s.description },
    factions,
    cast: s.cast.map(c => ({ id: id_(c.key), name: c.name, line: c.line, role: c.role || '', status: 'active', disposition: c.disposition || 0,
      faction_id: c.faction ? id_(c.faction) : null, public_text: c.public_text || '', notes: c.notes || '' })),
    places: s.places.map(p => ({ id: id_(p.key), name: p.name, kind: p.kind || '', line: p.line, rating: p.rating || 1,
      controller_id: p.holder ? id_(p.holder) : null, contested: (p.contested || []).map(id_), description: p.description || '' })),
    threads: s.threads.map(t => ({ id: id_(t.key), name: t.name, kind: t.kind, status: 'open', description: t.description || '',
      public_text: t.public_text || '', notes: t.notes || '', ...(t.steps ? { steps: t.steps.map(x => ({ text: x.text, done: false, shown: !!x.public })) } : {}) })),
    links: s.links.map((l, i) => ({ id: 10000 + i, a_kind: kindOf.get(l.a), a_id: id_(l.a), b_kind: kindOf.get(l.b), b_id: id_(l.b),
      type: l.type, strength: l.strength || 3, label: l.label || '', hidden: l.hidden ? 1 : 0 })),
    relations: s.relations.map(([a, b, value, note]) => ({ faction_a: id_(a), faction_b: id_(b), value, note: note || '' })),
    goals: (s.goals || []).map(g => ({ faction_id: id_(g.faction), title: g.title, kind: g.kind || 'standard', scope: g.scope || 'significant',
      asset: g.asset, method: g.method, status: 'active', target_faction_id: g.target_faction ? id_(g.target_faction) : null,
      target_place_id: g.target_place ? id_(g.target_place) : null })),
    // Hand-placed on the city map: a sub-faction placed there (Riven Stone's mill) stays
    // there, not inside its parent, and its people and places follow it
    layout: Object.entries(s.layout || {}).filter(([k]) => kindOf.has(k)).map(([k, [x, y]]) => ({ kind: kindOf.get(k), id: id_(k), x, y, pinned: 0,
      ...(kindOf.get(k) === 'faction' && s.factions.find(f => f.key === k)?.parent ? { home: '' } : {}) })),
  };
}

module.exports = { STARTERS, list, build };
