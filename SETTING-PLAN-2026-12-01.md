# Living Setting: Factions, Downtime and Calendar — Plan (2026-12-01)

A Storyteller tool, scoped to one chronicle, for running the city as a living
place. Factions from any World of Darkness line pursue goals over in-game
time. The ST advances the calendar, the app rolls each faction's extended
actions, and successes, failures and botches produce consequences that feed
the next session. Player characters connect to it through their Backgrounds.

Inspiration: Blades in the Dark (faction clocks, tiers, heat, downtime) and
Ironsworn: Sundered Isles (faction progress tracks, relationships, "pay the
price"). The dice are M20's own, using `app/server/dice.js` unchanged.

**Decided (2026-12-01):** Asset + Method pools, with every Asset and Method
documented in the app (§3.1). A botch costs a dot of the Asset used, and
goals can be flagged "all or nothing" (§4.1). Players get their own setting
section showing what the ST has **Revealed**, and they submit downtime
actions there (§5). NPCs start lightweight (§2.3). Sourcebook findings are
in `tools/setting-src/*.json`.

---

## 1. What exists today and what we build on

| Existing piece | Where | How the setting uses it |
|---|---|---|
| Chronicles (ST-owned, join codes, `rules` JSON) | `db.js:248`, `routes/chronicles.js` | Every setting table hangs off `chronicle_id`; ST permission uses the existing `requireChronST` |
| Storyteller NPCs (`characters.is_npc`) | `routes/characters.js:361` | Full M20 sheets stay as they are. A new lightweight **Cast** entry can link to one |
| Sessions (`chronicle_sessions`, live SSE, `session_rolls`) | `routes/sessions.js` | Sessions gain an in-game date range; downtime turns sit *between* sessions |
| Dice engine (`roll({pool, difficulty, specialty, willpower, threshold, rng})`) | `server/dice.js` | Every faction roll. The `rng` parameter lets tests run deterministically |
| Chronicle notes and per-character note shares | `chronicle_notes`, `chronicle_note_shares` | Turn reports and "word on the street" handouts are published as shared notes |
| Backgrounds, stored as bare ratings (`{"allies":2,"contacts":1}`) | `characters.backgrounds` | New **ties** table records *who* or *what* each dot points at |
| Chronicle-scoped custom content pattern | `chronicle_custom_*` tables | The same pattern holds custom faction templates and consequence tables |

Constraints from the codebase: the frontend is vanilla JS with no build step,
`app.js` is already 16k lines, and new modules must be added to both
`index.html` and the `FILES` array in `scripts/build-dist.js`. Tests follow
the `tools/*-test.js` pattern.

---

## 2. Core concepts

### 2.1 Factions

A faction is any organised group with an agenda: a Tradition chantry, a
Technocratic construct, a Camarilla court, an Anarch gang, a Garou sept, a
Kithain freehold, a Hierarchy legion, a Fallen cult, a Society of Leopold
cell, a police precinct, a corporation.

Fields:
- `name`, `splat` (game line), `type` (from that line's list, e.g.
  *Camarilla*, *Sabbat*, *Anarch*, *Independent*), `subtype` (clan, tribe,
  Convention or Tradition), sigil or emblem, description, notes.
- **Tier 1–5**: scale, not competence. It sets the largest goal a faction
  can take on, adds difficulty when a smaller faction acts against a bigger
  one, and sets the maximum Stability (see `tools/reports/setting-assets-methods.md`).
- **Assets and Methods** (the dice pools; §3).
- **Stability 0–10**: internal cohesion, a damage track. Lost on failed goals
  and dead leaders, regained by consolidating. At 0 the faction fractures
  (a consequence table fires).
- **Exposure 0–10**: how visible it is to the wrong eyes. Each game line
  names it differently: *Paradox/Consensus* (Mage), *Masquerade* (Vampire),
  *Veil/Delirium* (Werewolf), *Banality* (Changeling), *Shroud* (Wraith).
  Thresholds at 4, 7 and 10 trigger events such as
  Technocracy sweeps, hunter attention or Prince's justice.
- **Visibility to players**: `hidden` / `rumoured` / `known`.
- **Leader** (a Cast entry) and members (§2.3).

### 2.2 Relations

A disposition from −3 to +3 for each pair of factions (Blades: war … allied),
plus each faction's standing with the **players' cabal**. Consequences
shift these numbers. A relation of −3 lets the ST auto-create opposing goals.
Shown as a matrix, with an optional relationship graph later.

### 2.3 Cast (setting NPCs)

The current NPC feature builds full M20 sheets, which can't represent a
Ventrue primogen or a Get of Fenris Ahroun. Cast entries are deliberately
lightweight:

- name, splat, faction, role or title (Prince, Sept Alpha, Primogen,
  Deacon), status (`active` / `missing` / `compromised` / `dead`),
  disposition toward the PCs, freeform stat block, notes, portrait.
- optional `character_id` linking to a full M20 NPC sheet.
- **Leverage**: a leader or specialist assigned to a goal adds +1 or +2 dice
  when their role suits the Method. If they die or go missing, the goal and
  the faction's Stability take the hit. NPC fates matter mechanically.
- **Later:** full NPC sheets built from each game line's own rules (V20,
  W20 and so on). The `stats` field and `character_id` link leave room for
  this, so nothing in phase 1 has to change when it arrives.

### 2.4 Places (phase 6)

Districts and sites with a type in each game line's terms: Node, Chantry,
Construct, Elysium, Haven, Caern, Freehold, Haunt, Reliquary. Each has a
controlling faction and any contesting factions. Goals can target a place,
and completing them can transfer control. This is Blades' turf.

### 2.5 Goals (extended actions)

A faction's project, run as an M20 extended action.

- title, description, faction, optional target faction or place, and
  **visibility** (secret / rumoured / known).
- **Scope**, which sets the target number of successes (the ST can edit it):

  | Scope | Target | Typical span | Sundered Isles equivalent |
  |---|---|---|---|
  | Minor | 5 | a week or two | Troublesome |
  | Significant | 10 | a month | Dangerous |
  | Major | 15 | a season | Formidable |
  | Grand | 25 | a year | Extreme |
  | Epochal | 40 | years | Epic |

- **Pool**: Asset + Method + Leverage, ± modifiers. **Difficulty**: 6 by
  default, adjusted by opposition (§3.3).
- **Cadence**: roll every N in-game days (default 7). **Deadline**: an
  in-game date, optional.
- **Progress**: accumulated successes, shown as a Blades-style clock (up to
  12 segments) or as a bar above that.
- **Hooks**: free text for "when completed: …" and "if it fails: …", plus
  structured effects (§4.3).
- **Cooperation**: allied factions can join a goal. M20 teamwork rules
  (Ch. 8) pool their successes, and one participant's botch ruins the
  shared roll.
- Status: `active` / `complete` / `failed` / `abandoned` / `paused`.

---

## 3. Faction dice pools

### 3.1 Proposed model: Asset + Method

This mirrors Attribute + Ability, so it reads naturally to WoD players.

**Assets** (1–5, what the faction *has*):
- **Might**: muscle, combat power, numbers.
- **Wealth**: money, property, supply.
- **Influence**: hold over mortal institutions (police, press, city hall).
- **Intel**: spies, secrets, surveillance.
- **Mystique**: supernatural power (Spheres and Arcana, Disciplines, Gifts,
  Arts, Arcanoi, Lore).

**Methods** (0–5, how it *acts*):
- **Force**: open violence, raids, intimidation.
- **Intrigue**: blackmail, infiltration, deception.
- **Politics**: diplomacy, alliances, favours, law.
- **Commerce**: buying, owning, out-spending.
- **Ritual**: magick, blood sorcery, rites, Umbral work.
- **Stealth**: covering tracks, hiding, quiet action.

**Documentation (decided).** Every Asset and Method has an in-app entry,
shown as a tooltip and in a reference panel. Each entry gives:

- a definition;
- what each rating from 1 to 5 looks like, in the style of the Background
  dot descriptions in `data.js`;
- how it reads in each game line (e.g. Mystique is the Arts for Mage, the
  Disciplines and blood magic for Vampire, Gifts, rites and fetishes for
  Werewolf);
- how a faction gains or loses dots;
- which consequence tables it tends to draw from.

The text lives in `data-setting.js` beside the templates. The draft is
`tools/reports/setting-assets-methods.md`.

There is no pool cap tied to Tier. An earlier draft capped Asset + Method at
Tier × 3, but 62 of the 327 factions drawn from the sourcebooks broke it.
They were exactly the small, specialised groups that should break it, like
a Verbena coven or a Tremere chantry. Tier limits *scale* instead. Templates
(§6) preset sensible values. A Camarilla court might be
Influence 4 / Intel 3 / Might 3 with Politics 4 / Intrigue 4, while a Garou
sept might be Might 5 / Mystique 4 / Influence 1 with Force 4 / Ritual 3.

**Why not Blades' single Tier pool?** It is quick but flat: every faction
rolls the same dice whatever it attempts. Asset + Method makes *how* a
faction pursues a goal matter, and that also decides which consequence table
fits (loud Force raises Exposure; Intrigue risks exposing agents).

### 3.2 Roll

`roll({ pool, difficulty, specialty, willpower, threshold })` from
`dice.js`. A faction may "spend Stability" like Willpower: one automatic
success for one Stability point, mirroring M20's advice to spend Willpower
on high-stakes extended rolls.

### 3.3 Modifiers

- Acting against a bigger faction: difficulty +1 for each Tier the target has above the actor (up to 9).
  Alternatively, a resisted roll in which the opposing faction rolls its
  defensive pool and subtracts its successes (M20 resisted actions).
- Relation of +2 or more with the target: −1 difficulty for Politics.
- Exposure of 7 or more: +1 difficulty on everything except Stealth.
- Stability of 3 or less: −2 dice.
- PC interference or aid (§5.3): ± successes or dice.
- ST override on any roll, always.

---

## 4. Outcomes and consequences

### 4.1 What each roll result does

| Roll result | Mechanical result | Table drawn |
|---|---|---|
| Botch | The faction loses **1 dot of the Asset it rolled**, and progress is kept. On an **all-or-nothing** goal, progress is wiped and the goal fails (M20 as written, p. 389). Exposure +1 | **Botch** table, always |
| Failure | No progress | **Complication** table: ST setting of always, 1 in 3, or never |
| 1–2 successes | Progress | none |
| 3–4 successes | Progress | none |
| 5+ successes | Progress | **Windfall** table, optional |
| Target reached | Goal completes, its hooks fire | **Triumph** table plus the goal's own "when completed" text |
| Deadline passes short of target | Goal fails, Stability −1 | **Setback** table plus the goal's own "if it fails" text |
| Stability reaches 0 | Faction fractures | **Schism** table |
| Exposure reaches 4, 7 or 10 | Attention escalates | **Exposure** table for that game line |

**Botches in detail (decided).**

- *Ordinary goals.* A botch costs the faction one dot of the Asset used in
  the roll, down to a minimum of 1. The dot does not come back on its own.
  The faction has to win it back with a **Rebuild** goal (Minor scope, using
  that Asset), so the loss stays on the board and becomes a story of its own.
- *All-or-nothing goals.* A checkbox on the goal. A botch wipes every
  accumulated success and the goal ends as **failed**, which is M20's rule
  for extended actions. Use it for work that can't be half-done, such as a
  ritual, an assassination or a summoning. It also costs the Asset dot.
- *Player projects.* The same checkbox applies to PC long-term projects.
  **Creating a Wonder** defaults to all-or-nothing: a botched enchantment
  ruins the item and the materials. Other crafting, such as fetishes or
  Thaumaturgical rituals, gets the same default where its book says a botch
  ruins the work.

### 4.2 Consequence tables

- **Defaults** ship as data in `app/public/js/data-setting.js`: one generic
  set plus per-game-line entries (Mage: *Paradox backlash leaves a mark on
  the neighbourhood*; Vampire: *a Masquerade breach makes the news*;
  Werewolf: *Delirium incident, a 911 call, a missing hiker*; Changeling:
  *a freehold's glamour gutters*; Wraith: *a Fetter is destroyed*).
- Each entry is weighted, and can be filtered by Method (a Force botch draws
  from different entries than an Intrigue botch).
- The ST can add entries for each chronicle (a `chronicle_custom_*`-style
  table) and turn individual defaults off.
- The app rolls a result. The ST can accept it, re-roll it, pick another
  entry, or write their own.

### 4.3 Structured effects

Each table entry carries a narrative prompt plus zero or more effects the
app can apply when the ST accepts it:

- `stability ±n`, `exposure ±n`, `asset ±1` (e.g. Wealth −1)
- `relation(target, ±n)`, which can target the PCs' cabal
- `cast(member, status)`: a member is compromised, killed, goes missing or
  defects (to a named faction)
- `goal_progress(±n)` on this goal or a rival's
- `spawn_goal(template)`: a rival notices and starts a counter-goal
- `place_control(place, faction)`
- `tie_threat`: every PC Background tied to this faction or member is
  endangered (§5.2)
- `calendar_event(+days, title)`: schedules a follow-up event
- `rumour(text, visibility)`: adds an item to the player-facing news

---

## 5. Background ties and players

### 5.1 Ties

New `character_ties` table: `character_id`, `background` (allies,
contacts, mentor, retainers, influence, spies, resources, rank, fame,
chantry, node, sanctum, cult …), `dots` (part of that Background's rating),
and the target, which is one of a Cast entry, a faction or a place, plus a
note. Example: Contacts 3 split as 2 dots into the police (faction) and
1 dot into "Rosa at the Daily Herald" (Cast).

The character sheet's Background section gains a **"Who / where?"** affordance
for these Backgrounds. Validation stops the tied dots exceeding the
Background's rating.

### 5.2 What ties do

- **Information.** Each downtime turn, a PC with Contacts, Spies or Allies
  tied to a faction can roll those dots (difficulty 6). Successes reveal
  that faction's goals: 1 = a rumour, 3 = title and rough progress,
  5 = everything. This is how hidden goals reach the players.
- **Danger.** `tie_threat` consequences warn the player that their Ally,
  Contact or Mentor is in trouble. The ST decides whether the Background
  dot is actually lost, and the app offers that as a one-click
  `pending_edits`-style change.
- **Leverage.** Influence, Resources or Allies tied to a faction can be
  committed to help or hinder a faction goal (§5.3).

### 5.3 Player downtime actions (phase 5)

Between sessions players submit a few actions (number set per chronicle,
default 2), resolved in the next turn:

- **Work a lead**: gather intel on a faction or goal (Contacts, Spies,
  Investigation).
- **Interfere**: subtract successes from a faction goal, rolled as a PC
  extended action.
- **Assist**: add successes to an allied faction's goal.
- **Lie low**: reduce the cabal's own Exposure.
- **Tend**: protect or repair a threatened tie.
- **Long-term project**: the PCs' own goal clock, using the same engine as
  faction goals.

Players roll with their own pools and the existing dice code. The ST
approves or adjusts each action during turn review.

### 5.4 What players see: Revealed (decided)

Every faction, Cast entry, goal, place and calendar event starts **hidden**.
The ST marks it **Revealed**, either to the whole chronicle or to specific
characters, using the same pattern as `chronicle_note_shares`. Players only
ever see a **limited view**:

- Each entity has a player-facing `public_text` kept separate from the ST's
  notes. Revealing an entity never exposes the notes, stats, Tier, Assets,
  members or hidden relations.
- Goals reveal in steps: **rumour** (a vague line of text) → **known**
  (title and description) → **tracked** (the progress clock too). Tie
  information rolls (§5.2) can move a goal up these steps on their own,
  with the ST confirming the change during turn review.
- Revealing an NPC shows name, role, faction (if that is also revealed) and
  public text.

The server builds the player response from an allow-list of fields, so
nothing slips out by accident. Tests check this.

The player **Setting** section in each chronicle has four parts:

1. **The City**: revealed factions (sigil, name, public text, the
   character's own standing), revealed NPCs and places, and goals at
   whatever step they have reached.
2. **News**: the word-on-the-street feed from committed turns.
3. **Calendar**: today's in-game date, moon phase, and revealed events.
4. **Downtime**: the character's ties (§5.1); a form for this turn's actions
   (§5.3); their long-term projects (Wonder crafting, research, building
   Influence) with progress clocks; and a history of resolved actions with
   their results.

---

## 6. Game-line registry

A data-driven registry in `data-setting.js` means adding a game line is
data work, not code:

```js
SPLATS = {
  mage:      { label:'Mage', exposure:'Paradox / Consensus', types:[Traditions, Technocracy, Disparates, Nephandi, Marauders, Orphans],
               leaderTitles:[...], placeTypes:['Chantry','Construct','Node','Sanctum'], templates:[...], tables:{...} },
  vampire:   { exposure:'Masquerade', types:[Camarilla, Sabbat, Anarch, Independent (Giovanni, Setite, Assamite, Ravnos…)], placeTypes:['Elysium','Haven','Domain'] ... },
  werewolf:  { exposure:'Veil / Delirium', types:[Sept (by tribe), Black Spiral Dancers, Pentex & First Teams, Fera], placeTypes:['Caern','Bawn'] ... },
  changeling:{ exposure:'Banality', types:[Seelie Court, Unseelie Court, Shadow Court, Commoner household, Dauntain] ... },
  wraith:    { exposure:'Shroud', types:[Hierarchy legion, Renegades, Heretics, Spectres, Guilds] ... },
  hunter:    { types:[Society of Leopold, Arcanum, Imbued cell, Project Twilight] },
  mortal:    { types:[Police, Press, City government, Corporation, Organised crime, Church] },
}
```

**Sourcebook data (ingested 2026-12-01).** `tools/setting-src/*.json` holds
327 faction templates from 14 books:

| Game line | Factions |
|---|---|
| Mage | 104 |
| Vampire | 68 |
| Werewolf | 101 |
| Hunters and mortals | 54 |

The same files hold about 230 consequence entries, about 165 rules with
page citations, 99 Background ties, 112 downtime actions and 65 calendar
items.

Phase 1 adds a build step, `tools/build_setting_data.js`, that merges these
files into `data-setting.js`. Where two files define the same faction, the
more specialised book wins:

- Technocracy Reloaded and Book of the Fallen over the M20 core for the
  Conventions and the Nephandi;
- Book of the Wyrm over W20 for the Black Spiral Dancers;
- the Anarchs file over the clans file for the Red Question.

Methodologies with no goal ideas inherit their Convention's. The faction
stats are interpretations, since none of the books give stats for factions.
Each file's `open_questions` lists those judgement calls for review.

Each faction template supplies default Tier, Assets, Methods, a leader
title, and 3–5 goal ideas.

Mage factions reuse the Tradition, Convention and Craft lists already in
`data.js` and `data-fallen.js`, and the Nephandi sigil work.

---

## 7. Calendar and time

- Chronicle columns: `calendar_start`, `calendar_now` (both ISO dates on the
  Gregorian calendar), and a `calendar_rules` JSON (default cadence, turn
  length, whether failures draw a table, the botch rule).
- `chronicle_sessions` gains `ingame_start` and `ingame_end`, so each
  session knows when in the story it took place. The current date carries
  forward by default.
- `setting_events` table: date, title, body, kind (`session`, `downtime`,
  `deadline`, `faction`, `festival`, `custom`), visibility, and optional
  links to a faction or goal.
- **Exposure escalation** uses what the books provide. Mage uses Technocracy
  Reloaded's escalation rules: a 1–10 visibility rating (the Damian Scale,
  TR pp. 39–40) and six threat levels, each with the force the Technocracy
  authorises. Every game line uses HH2's investigation thresholds: at
  5 successes the police phone, at 10 they visit, at 25 they get a search
  warrant (pp. 114–115). The 4/7/10 thresholds trigger the response ladder
  in `hunters-mortals.json` (`exposure_responses`).
- **Computed overlays**, not stored: **moon phase** for every date (which
  matters for Garou auspices and many rites), solstices, equinoxes and
  traditional festival days (Samhain, Beltane and so on), and goal deadlines.
- Views: month grid (default), agenda list, and a compact "next 30 days" strip
  on the setting dashboard.

### 7.1 Advance Time: a downtime turn

1. The ST presses **Advance Time** and chooses +1 day, +1 week, +1 month, or a
   specific date.
2. The server finds everything due in that window: each active goal rolls
   once per cadence boundary crossed (a month at a 7-day cadence is 4 rolls,
   in date order), plus deadlines, scheduled events, player downtime actions,
   and tie-information rolls.
3. The results become a **draft turn**, saved and not yet applied. The ST
   reviews each roll and drawn consequence and can re-roll, override, accept
   effects, add notes, or pull a goal out of the turn.
4. **Commit** applies progress and effects, writes the roll log, advances
   `calendar_now`, adds calendar entries, and produces a turn report: a
   private ST summary plus an optional player-facing "word on the street"
   note, shared through the existing `chronicle_note_shares`.
5. Turns can be undone only while they are the latest committed turn. Each
   one stores the effects it applied, so it can be reversed.

---

## 8. Data model

New tables, all `ON DELETE CASCADE` from `chronicles`:

```
setting_factions        id, chronicle_id, name, splat, type, subtype, tier, assets JSON, methods JSON,
                        stability, exposure, visibility, leader_cast_id, sigil, description, notes, archived
setting_relations       chronicle_id, faction_a, faction_b (NULL = the PCs' cabal), value -3..3, note
setting_cast            id, chronicle_id, faction_id, character_id NULL, name, splat, role, status,
                        disposition, stats TEXT, notes, visibility, portrait
setting_places          id, chronicle_id, name, kind, controller_id, contested JSON, description, visibility
setting_goals           id, chronicle_id, faction_id, title, description, scope, target, progress,
                        asset, method, difficulty, cadence_days, next_roll_date, deadline, status,
                        visibility, leverage_cast_ids JSON, target_faction_id, target_place_id,
                        on_complete TEXT, on_fail TEXT, all_or_nothing, participants JSON, public_text,
                        reveal_stage hidden|rumour|known|tracked, rebuild_of_asset NULL
setting_rolls           id, goal_id, turn_id, ingame_date, pool, difficulty, dice JSON, successes, outcome,
                        consequence JSON, overridden   (an audit log, like session_rolls)
setting_turns           id, chronicle_id, from_date, to_date, status draft|committed|undone,
                        payload JSON, applied_effects JSON, report TEXT, public_note_id
setting_tables          id, chronicle_id, table_key, splat, entry JSON, weight, enabled   (custom and overridden entries)
setting_events          id, chronicle_id, date, title, body, kind, visibility, faction_id, goal_id
setting_reveals         id, chronicle_id, entity_kind, entity_id, character_id NULL (NULL = all members),
                        stage, revealed_at   (one row per reveal; mirrors chronicle_note_shares)
pc_projects             id, chronicle_id, character_id, title, kind (wonder|research|influence|custom),
                        pool JSON, difficulty, target, progress, cadence_days, all_or_nothing, status
character_ties          id, character_id, chronicle_id, background, dots, cast_id|faction_id|place_id, note
downtime_actions        id, chronicle_id, character_id, turn_id NULL, kind, target refs, pool JSON,
                        status submitted|resolved|rejected, result JSON
```

Every setting entity (faction, cast, place, event) also gets a `public_text`
column: the player-facing description, kept apart from the ST's `notes`.

Plus columns on existing tables: `chronicles.calendar_start/calendar_now/calendar_rules`
and `chronicle_sessions.ingame_start/ingame_end`.

**Server modules:**
- `server/setting.js`: pure rules functions (pool calculation, the due-roll
  scheduler, outcome classification, table drawing, applying and reversing
  effects), with injectable `rng` in the style of `dice.js`.
- `routes/setting.js`: CRUD and the turn endpoints, mounted under
  `/api/chronicles/:id/setting/...`.

**Client modules:**
- `js/data-setting.js`: the game-line registry, templates and default tables.
- `js/setting-ui.js`: the ST views.
- `js/setting-player.js`: the player-facing "The City" view.

All three are kept out of `app.js`.

---

## 9. Screens

ST: chronicle detail → **Setting** button, which opens a workspace with tabs:

1. **Overview**: today's in-game date and moon, an **Advance Time** button,
   active goal clocks sorted by deadline, recent turn reports, and the next
   30 days.
2. **Factions**: cards by game line (sigil, tier, Stability and Exposure
   pips, active goals). Opening one shows the full editor, members,
   relations and history.
3. **Cast**: a filterable list (by faction, game line, status) with a link
   to a full M20 sheet where one exists.
4. **Goals**: every clock, with a create-goal flow (pick the faction, an idea
   from its template, scope, Asset + Method with a live pool preview).
5. **Calendar**: month grid and agenda.
6. **Turns**: the draft-review screen and the history log.
7. **Tables**: consequence tables, defaults and custom.
8. **Relations**: the matrix (a graph later).

Player: chronicle → **The City** (§5.4), plus a **Downtime** panel to submit
actions.

---

## 10. Phases

Each phase is shippable as its own PR.

**Phase 1 status (2026-12-01): built** on `feat/living-setting`.
- **Server:** the `setting_factions`, `setting_cast` and `setting_relations`
  tables; `server/setting.js` for input sanitising; and
  `routes/setting.js`, which is for the ST and admins only.
- **Client:** `js/data-setting.js` holds the game-line registry and the
  Asset and Method documentation. `js/setting-ui.js` has the Factions, Cast,
  Relations and Reference tabs, the template picker and the faction editor.
- **Era:** the chronicle's `year` field. Templates whose sect depends on the
  era (the Gangrel and the Brujah) carry an era note and their alternative
  parent sects.
- **Tests:** `tools/setting-test.js` (API) and `tools/setting-ui-test.js`
  (end to end, at desktop and phone widths).
- **Deferred to later phases:** `public_text` is stored but not yet shown to
  players (phase 5), and `place_types` are built into the template file but
  not used yet (phase 6).

**Phase 2 status (2026-12-01): built** on `feat/setting-calendar`.
- **Server:** the chronicle columns `calendar_now`, `calendar_start` and
  `calendar_rules`, which hold the observance packs and the city's UTC
  offset; the session columns `ingame_start` and `ingame_end`; and the
  `setting_events` table, whose events can repeat monthly or yearly.
  Sessions open and close on the in-game date.
- **Astronomy:** `js/setting-astro.js`, shared by the server and the browser.
  It computes moon phases (Meeus ch. 49), equinoxes and solstices (ch. 27),
  Easter, and the observance packs: Verbena sabbats, Garou moots and
  seasonal rites, Kindred gatherings, and church and civic holidays, each
  with page references. Days follow the city's time zone. The results are
  checked against Meeus's worked examples and published dates, to within
  ΔT.
- **Client:** `js/setting-calendar.js` adds the today bar (+1 day, week or
  month), the Calendar tab (month grid with the moon and W20 auspice, a day
  panel, and the next 30 days), calendar settings and the event editor.
  The session screen shows its in-game dates.
- **Not yet:** moving the date doesn't roll anything. Phase 3 hooks faction
  goals into Advance Time.

**Phase 3 status (2026-12-01): built** on `feat/setting-goals`.
- **Server:** the `setting_goals`, `setting_turns` and `setting_rolls`
  tables. Each chronicle can have only one draft turn at a time.
  `server/setting-turns.js` handles scheduling, simulation, the summary and
  next roll dates. `js/setting-engine.js` holds the pool and difficulty
  rules, shared with the browser.
- **Draft turns:** a draft is re-simulated from the current state on every
  view and edit. It stores only the dice rolled in advance for each roll,
  plus the ST's overrides, exclusions, Stability spends and notes. A botch
  therefore shrinks the rolls after it, and editing a goal while a draft is
  open is picked up straight away. Commit writes progress, Assets,
  Stability, Exposure, the next roll dates, the roll log and the date.
  Undo (latest turn only) restores a snapshot of every row the turn
  changed.
- **Rules as built (§4.1):**
  - A botch costs a dot of the Asset rolled (never below 1) and adds
    Exposure: +1 normally, +2 for Force, none for Commerce.
  - On an all-or-nothing goal, a botch also wipes progress and fails the
    goal.
  - Missing a deadline fails the goal and costs 1 Stability.
  - Spending Stability adds an automatic success that a 1 can't cancel.
  - Teamwork pools successes, but one botch ruins the shared roll.
  - Completing a goal can have an extra effect, set by its kind: Rebuild
    and Expand add +1 to the Asset rolled, Lie low lowers Exposure by 3,
    and Consolidate restores 2 Stability.
  - Exposure reaching 4, 7 or 10, and Stability reaching 0, are flagged in
    the turn. Phase 4 attaches consequence tables to these flags.
- **Client:** `js/setting-goals.js` adds the Goals tab (progress clocks,
  live pools), the goal editor (starting from a sourcebook idea, NPC
  leverage, allies, all or nothing) and the Turns tab (draft review with
  dice, effects and per-roll controls; the report; commit or discard;
  history; undo). Advance Time now creates a draft turn, and "Just move
  the date" skips the rolls in between. Goal deadlines appear on the
  calendar.
- **Not yet:** consequence tables and their structured effects (phase 4).
  Force goals rolling twice as often is a suggestion in the editor, not a
  rule.

**Phase 4 status (2026-12-01): built** on `feat/setting-consequences`.
- **Tables:** `js/setting-tables.js` is shared by the server and the browser. It
  holds about 100 default entries across the seven tables (Botch, Complication,
  Windfall, Triumph, Setback, Schism, Exposure). Each table has generic
  entries, plus entries for Mage, Vampire, Werewolf, Hunter and Mortal. The
  Exposure table has entries for each line at levels 4, 7 and 10. Entries are
  weighted and can be limited to certain Methods. The plan put them in
  `data-setting.js`, but that file is browser-only, so they moved here.
- **Storage:** the `setting_table_entries` table holds a chronicle's own
  entries. The `chronicles.setting_options` column holds which defaults are
  switched off, how often complications come up (always, 1 in 3 or never) and
  whether windfalls are on.
- **When a table is drawn:**
  - every botch draws from Botch;
  - a failed roll draws a Complication at the chronicle's rate;
  - 5 or more successes draw a Windfall, if windfalls are on;
  - completing a goal draws a Triumph, shown with the goal's own "when
    completed" text;
  - a missed deadline draws a Setback, shown with its "if it fails" text;
  - Exposure crossing 4, 7 or 10 draws from that line's Exposure table, and
    Stability reaching 0 draws a Schism. These triggers can chain (a botch
    pushes Exposure past 4, which can lead to a Schism), up to 12 draws per
    roll.
  - On top of whatever the table says, a Force complication adds +1
    Exposure.
- **Effects (§4.3) built:**
  - Stability, Exposure and Asset changes, aimed at the faction itself or
    its rival;
  - relation with the rival, and standing with the PCs;
  - a cast member (or a leverage NPC) becomes compromised, missing or dead,
    or defects to the rival;
  - progress on this goal or on the rival's goal (never enough to finish it
    by itself);
  - a counter-goal for the rival, created on commit;
  - a follow-up calendar event.
- **The rival** is the goal's target. If there is none, it is the faction on
  the worst terms with the one drawing (below Neutral); with no rival at all,
  rival effects are skipped and the review shows why.
- **Deferred:** `tie_threat` and `rumour` (phase 5) and `place_control`
  (phase 6).
- **Determinism:** each draw stores three random numbers in the draft. That
  covers whether a complication happens, which entry comes up and which
  member is hit, so replays give the same result. Consequence effects change
  the state of the simulation, so a compromised leverage NPC stops adding
  dice to later rolls.
- **Review:** for each consequence the Storyteller can draw again, choose an
  entry, write their own (text only), pick which member is hit, or ignore
  it. A complication that didn't come up can be drawn anyway.
- **Commit and undo:** commit also writes cast, relations and PC standing,
  inserts the new goals and events, and logs the consequences with the rolls.
  Undo restores all of it and deletes the goals and events the turn created.
- **Tables tab:** collapsible tables with filters by table and game line;
  switching defaults on and off; editing the chronicle's own entries,
  including their effects; the complication and windfall settings; and the
  effect reference.

**Phase 5 status (2026-12-01): built** on `feat/setting-players`.
- **Reveals:** `setting_reveals` holds what each character (or everyone) has
  been shown: factions, cast, events, and goals in three stages (rumour: the
  player-facing text only; known: the title too; tracked: the clock as well).
  Every editor has a "Players know" control. A character sees the higher of
  their own stage and everyone's.
- **The player view** (`server/setting-players.js`) is built from an
  allow-list: no Storyteller notes, descriptions, stats, Assets or hidden
  faction membership ever reach a player. Players reach it from a banner on
  their own sheet (`js/setting-player.js`): The City, News, Calendar and
  Downtime. The Storyteller can open any character's view as a preview.
- **Ties:** `character_ties` links dots of a Background (Allies, Contacts,
  Resources, Mentor, Node and so on; `js/setting-downtime.js`) to a revealed
  faction or person. Tied dots can't exceed the rating. The `tie_threat`
  effect puts ties to the faction or the hit NPC in danger; the Storyteller
  can also mark one by hand. Losing dots shrinks the tie and lowers the
  Background through a pending edit, so it goes through the usual review.
- **Downtime actions** (`downtime_actions`): work a lead, assist, interfere,
  tend a tie, work on a project, lie low. Each rolls up to three of the
  character's traits (a tied Background counts only its tied dots) at a
  difficulty the Storyteller sets. Actions per turn is a chronicle option
  (default 2). They resolve on the first day of the next turn, before the
  factions roll, and appear in the review, where the Storyteller approves,
  re-rolls, sets the result, or rejects with a note the player sees.
  - Assist and interfere move a known goal's progress (an assist can finish
    it and draw a Triumph). A botched assist costs 1 progress; a botched
    interference costs standing with the faction.
  - A lead reveals by successes: 1 a rumour, 3 known, 5 tracked. It never
    lowers what is already known.
- **Projects** (`pc_projects`): Wonders (all or nothing: a botch ruins the
  work and fails the project), research, influence, other. The Storyteller
  sets target and difficulty.
- **Word on the street:** a public note on each turn, suggested from any
  `rumour` effects drawn, shown in the players' News.
- **Commit and undo** cover actions, projects, ties and reveals.

**Phase 6 status (2026-12-02): built** on `feat/setting-places`.
- **Places:** `setting_places` holds a name, game line, kind, rating (1–5),
  the Asset it feeds, its holder and the factions contesting it. Goals gain
  `target_place_id`, ties gain `place_id`, and reveals accept places (the old
  `setting_reveals` CHECK is rebuilt once on startup).
- **Rules (`SettingEngine.contestedBy`, `holdings`):**
  - A place is contested by the Storyteller's list plus every faction with
    an active Seize goal on it.
  - A faction gets +1 die (+2 for a place rated 4 or 5) on goals using the
    Asset a place feeds, for each place it holds uncontested; at most +2.
  - **Seize** goals need a target place. Whoever holds it is the goal's
    target for difficulty and the rival in consequences. On completion the
    place changes hands, the old holder loses 1 Stability and relations
    drop by 1.
  - The `place` effect (lose, take, contest) is built, with low-weight
    default entries on five tables. Any change of hands puts PC ties to
    that place in danger.
  - Commit and undo cover holders and contested lists.
- **Players** see revealed places (name, kind, public text, and the holder
  only if they know that faction) and can tie Backgrounds such as Node or
  Chantry to them.
- **Changeling and Wraith:** `tools/setting-src/changeling.json` (C20, the
  Players Guide and Book of Freeholds: 43 factions, 23 place types) and
  `wraith.json` (Wr20: 51 factions, 16 place types). The build has 409
  templates and 137 place types. Each line has 28 default consequence
  entries, including Banality and Shroud entries at 4, 7 and 10. New default
  entries are appended after the old ones, so the ids chronicles store to
  switch defaults off do not move.
- **Demon** is dropped: there is no 20th anniversary edition.
- **Skipped:** posting turn reports to Discord (optional; decided against).

| # | Phase | Delivers |
|---|---|---|
| 1 | **Factions and Cast** | Tables, CRUD routes, game-line registry for Mage, Vampire, Werewolf, Hunter and Mortal, templates, faction and cast UI, relations matrix |
| 2 | **Calendar** | In-game date, events, moon and festival overlays, in-game dates on sessions, calendar UI |
| 3 | **Goals and Advance Time** | Goal clocks, `setting.js` rules engine, due-roll scheduler, draft→commit turns, roll log, undo |
| 4 | **Consequences** | Default tables, structured effects, Stability and Exposure thresholds, custom tables UI |
| 5 | **Ties and players** | `character_ties` with the Background "who/where?" UI, information rolls, threats, the player "The City" view, downtime actions, word-on-the-street notes |
| 6 | **Places and more lines** | Territory and control, then Changeling and Wraith registry packs (Demon dropped: it has no 20th anniversary edition). Optional: post turn reports to Discord |

Tests for each phase go in `tools/setting-*-test.js`:
- rules engine with a seeded `rng`
- scheduler edge cases (long jumps, deadlines that fall mid-window)
- applying an effect and then reversing it
- permissions (players never receive hidden factions, goals or cast)
- a Playwright UI walk, as the existing `*-ui-test.js` files do

---

## 11. Decisions

1. Asset + Method pools, with every Asset and Method documented in the app (§3.1).
2. A botch costs a dot of the Asset rolled. Goals and projects can be marked
   "all or nothing", which follows M20's extended-action rule (§4.1).
3. Players get a Setting section showing what the ST has Revealed, plus
   downtime actions and between-game projects (§5.4).
4. NPCs are lightweight for now, with full sheets from each game line's own
   books to come later (§2.3).
