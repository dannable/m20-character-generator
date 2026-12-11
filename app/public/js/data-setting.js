// Living setting reference data (SETTING-PLAN-2026-12-01.md, phase 1).
// Game-line registry, Tier, and the Asset and Method documentation. The 409
// faction templates live in data/setting-templates.json (built by
// tools/build_setting_data.js) and are fetched on first use, not bundled.
const SettingData = {
  LINES: {
    mage:     { label: 'Mage',     exposure: 'Paradox / Consensus', glyph: '✶' },
    vampire:  { label: 'Vampire',  exposure: 'Masquerade',          glyph: '♱' },
    werewolf: { label: 'Werewolf', exposure: 'Veil / Delirium',     glyph: '☾' },
    changeling: { label: 'Changeling', exposure: 'Banality',        glyph: '❦' },
    wraith:   { label: 'Wraith',   exposure: 'Shroud',              glyph: '☠' },
    hunter:   { label: 'Hunter',   exposure: 'Notoriety',           glyph: '✠' },
    mortal:   { label: 'Mortal',   exposure: 'Scandal',             glyph: '◆' },
  },
  LINE_ORDER: ['mage', 'vampire', 'werewolf', 'changeling', 'wraith', 'hunter', 'mortal'],

  CAST_STATUS: {
    active:      { label: 'Active' },
    missing:     { label: 'Missing' },
    compromised: { label: 'Compromised' },
    dead:        { label: 'Dead' },
  },

  // -3..+3, after Blades in the Dark's faction status
  RELATION: { '-3': 'At war', '-2': 'Hostile', '-1': 'Wary', '0': 'Neutral', '1': 'Cordial', '2': 'Friendly', '3': 'Allied' },
  STANDING: { '-3': 'Sworn enemies', '-2': 'Hostile', '-1': 'Suspicious', '0': 'Unknown or neutral', '1': 'Well-disposed', '2': 'Friends', '3': 'Allies' },

  TIER: {
    summary: 'Tier is scale, not competence. A Tier 1 Verbena coven can have Mystique 4; it is still only five witches.',
    levels: [
      'A handful: one cabal, coterie, pack or cell',
      'A local group: tens of members and associates (a sept, a chantry, an Anarch gang)',
      'A city power (the Camarilla court, a Technocratic Construct, a Pentex regional office)',
      'A regional power with real backing',
      'A global power present in full force',
    ],
    effects: [
      'Scope ceiling: Grand goals need Tier 3, Epochal goals need Tier 4 (allies can pool to reach higher).',
      'Opposition: +1 difficulty for each Tier the target has above the actor (maximum 9).',
      'Resilience: maximum Stability is 4 + Tier.',
    ],
  },
  maxStability: tier => 4 + Math.max(1, Math.min(5, tier | 0 || 1)),

  ASSET_ORDER: ['might', 'wealth', 'influence', 'intel', 'mystique'],
  ASSETS: {
    might: {
      label: 'Might', short: 'Muscle: fighters, firepower, numbers willing to hurt people.',
      levels: ['A few people who can handle themselves', 'A dozen armed and willing, or a pack of Garou',
        'A small private army: ghoul enforcers, a sept’s warriors, a Sabbat war party',
        'Paramilitary force: a First Team on call, a Technocratic strike team, the Black Hand',
        'Overwhelming: HIT Marks, an Enforcers division, a crusade'],
      lines: { mage: 'Akashic martial artists, Ecstatic cultists in a frenzy, Enforcers, HIT Marks.',
        vampire: 'Ghouls, the Sheriff and Scourge, Brujah rabbles, war ghouls and szlachta.',
        werewolf: 'The warriors themselves; fomori and First Teams are their match.',
        hunter: 'Armed cells, militarised hunters, SWAT and the National Guard.' },
      tables: 'Botch and complication: violence leaves bodies, and bodies raise Exposure.',
    },
    wealth: {
      label: 'Wealth', short: 'Money, property, supply lines — the Resources Background, scaled up to an organisation.',
      levels: ['Scraping by; members pay out of pocket', 'A small business or a well-off patron',
        'Several businesses and properties', 'Millions: real estate, holding companies, foundations',
        'Corporate wealth: the Syndicate, Pentex, the Giovanni'],
      lines: { mage: 'The Syndicate, Golden Bull fronts, Hermetic fortunes, Node and Tass income.',
        vampire: 'Ventrue boards and Giovanni banking; Herd and Resources pooled behind an Anchor.',
        werewolf: 'Usually low, through Kinfolk. Pentex is the counterweight at 5.',
        hunter: 'Arcanum endowments, organised crime, government budgets.' },
      tables: 'Windfall and setback; Commerce botches rarely raise Exposure.',
    },
    influence: {
      label: 'Influence', short: 'Hold over mortal institutions: police, courts, press, city hall, church, unions.',
      levels: ['A few friendly clerks or a beat cop', 'A precinct, a newsroom desk, a parish',
        'A city department, a council seat, a newspaper', 'City hall and the press together',
        'The city runs their way by default, reaching state or federal level'],
      lines: { mage: 'The NWO and Syndicate (Media Control, Financiers); Ecstatics in the nightlife scene.',
        vampire: 'The coin of the Camarilla: Ventrue, Toreador, Primogen deals.',
        werewolf: 'Rare: Glass Walkers and Kinfolk in local government.',
        hunter: 'The police, the DA, the FBI field office, the diocese.' },
      tables: 'Complication: favours called in, scandals, rival institutions pushing back.',
    },
    intel: {
      label: 'Intel', short: 'Spies, informants, archives and surveillance: knowing things first.',
      levels: ['Rumours and gossip', 'A few reliable informants', 'A network across the city, like the Nosferatu',
        'Surveillance, records and wiretaps', 'The Panopticon, an NSA chaoscope, the Web of Knives'],
      lines: { mage: 'Virtual Adepts, NWO Watchers, Hermetic libraries, the Panopticon.',
        vampire: 'Nosferatu warrens, Malkavian whispers, Harpies.',
        werewolf: 'Truthcatchers, spirit allies, Uktena lore-keepers, Glass Walker hackers.',
        hunter: 'Investigation itself (HH2’s police investigation roll is the model).' },
      tables: 'Also the defence against Intrigue and Stealth, and the pool that uncovers rivals’ goals.',
    },
    mystique: {
      label: 'Mystique', short: 'Supernatural power: magick, Disciplines, Gifts, rites, spirits, relics, sacred sites.',
      levels: ['A few minor practitioners or talismans', 'Several adepts, or a minor Node or caern',
        'True masters, a significant Node, caern or chantry library',
        'An archmage, a terrible elder, a level 4–5 caern, a Horizon Realm',
        'Legendary: a Methuselah’s favour, a Celestine’s attention, a Nephandic Labyrinth'],
      lines: { mage: 'Arete and the Spheres, Nodes, Tass, Wonders, Chantry pools (M20 p. 309).',
        vampire: 'Age and Generation, Thaumaturgy, Necromancy, Vicissitude.',
        werewolf: 'Gifts, rites, fetishes, caern level, totem strength.',
        hunter: 'True Faith, Numina, Arcanum lore, relics. Usually 1–2.' },
      tables: 'Each game line’s Exposure table: Paradox, a Masquerade breach, the Delirium.',
    },
  },
  ASSET_NOTE: 'Every Asset is rated at least 1. A botch costs a dot of the Asset rolled; the faction wins it back with a Rebuild goal. A completed Major or larger Expand goal can raise one.',

  METHOD_ORDER: ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'],
  METHOD_LEVELS: ['Not how they operate (roll the Asset alone at +1 difficulty)', 'Crude; they can if they must',
    'Competent', 'Professional; a habit of theirs', 'Expert; a signature approach', 'Defining; what they are known for'],
  METHODS: {
    force:    { label: 'Force',    short: 'Open violence, raids, intimidation, breaking things.',
      notes: 'Fastest: a Force goal can roll twice as often. Loud: a botch or complication adds +1 Exposure.',
      signature: 'Garou septs, the Sabbat, Brujah rabbles, Marauders, Enforcers, First Teams.' },
    intrigue: { label: 'Intrigue', short: 'Blackmail, infiltration, manipulation, playing others off against each other.',
      notes: 'Opposed by the target’s Intel. A botch risks exposing the faction’s agents.',
      signature: 'The Camarilla, Ventrue and Lasombra, the NWO, barabbi, the Nephandi.' },
    politics: { label: 'Politics', short: 'Negotiation, alliances, favours, law, prestation, status.',
      notes: 'Relation +2 or better with the target: −1 difficulty; −2 or worse: +1. Successes can buy relation shifts.',
      signature: 'The Camarilla court, sept moots, the Council of Nine, Anarch barons.' },
    commerce: { label: 'Commerce', short: 'Buying, owning, out-spending, contracts, supply.',
      notes: 'Usually paired with Wealth. Slow but quiet: a botch never raises Exposure by itself.',
      signature: 'The Syndicate, Pentex, the Giovanni, the Ventrue, organised crime.' },
    ritual:   { label: 'Ritual',   short: 'Magick, blood sorcery, rites, Umbral work, summoning.',
      notes: 'Usually paired with Mystique and usually all-or-nothing (a botched ritual ruins the work, M20 p. 538). A botch draws from the Exposure table.',
      signature: 'The Order of Hermes, the Tremere, Theurges and Uktena, Verbena, Nephandic cults.' },
    stealth:  { label: 'Stealth',  short: 'Covering tracks, hiding, quiet action, misdirection.',
      notes: 'The only Method that can lower Exposure (Lie Low goals). Opposed by the observer’s Intel.',
      signature: 'The Nosferatu, the Assamites, Virtual Adepts, hunter cells, Black Spiral infiltrators.' },
  },

  // ── Templates (lazy) ───────────────────────────────────────────────────────
  _templates: null, _loading: null,
  loadTemplates() {
    if (this._templates) return Promise.resolve(this._templates);
    if (!this._loading) {
      this._loading = fetch('/data/setting-templates.json?v=3')
        .then(r => { if (!r.ok) throw new Error('Could not load faction templates'); return r.json(); })
        .then(d => { this._templates = d; return d; })
        .catch(e => { this._loading = null; throw e; });
    }
    return this._loading;
  },
  // By id, or by an id it had before two templates were merged (former_ids)
  template(id) { return id ? this._templates?.factions.find(f => f.id === id) || this._templates?.factions.find(f => (f.former_ids || []).includes(id)) || null : null; },
  // Its ancestors' template ids, nearest first
  ancestors(id) {
    const out = [];
    for (let t = this.template(id), i = 0; t?.parent && i < 20; t = this.template(t.parent), i++) out.push(t.parent);
    return out;
  },
};
