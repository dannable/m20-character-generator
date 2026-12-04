# Faction Assets and Methods — reference text (draft, 2026-12-01)

This is the source text for the in-app documentation (tooltips and the
reference panel). It will live in `app/public/js/data-setting.js`. The
examples for each game line come from the sourcebook findings in
`tools/setting-src/*.json`.

A faction rolls **Asset + Method** (+ Leverage from assigned NPCs) against a
difficulty of 6 by default. The **Asset** is what the faction brings to bear;
the **Method** is how it goes about it. "The Camarilla leans on City Hall"
is Influence + Politics. "The Camarilla has a journalist disappeared" is
Might + Stealth.

---

## Tier

Tier (1–5) measures **scale**, not competence. A Tier 1 Verbena coven can
have Mystique 4. It is still only five witches.

| Tier | Scale | Examples |
|---|---|---|
| 1 | A handful: one cabal, coterie, pack or cell | an Orphan cabal, a Sabbat pack, a hunter cell, a Tremere chantry of three |
| 2 | A local group: tens of members and associates | a sept, a Tradition chantry, an Anarch gang, a Black Spiral hive |
| 3 | A city power | the Camarilla court, a Technocratic Construct, a Pentex subsidiary's regional office |
| 4 | A regional power with real backing | the Union's full regional amalgam network, the Giovanni family's local holdings |
| 5 | A global power present in full force | the Technocratic Union in a priority city, Pentex at headquarters |

What Tier does:
- **Scope ceiling.** A faction can't attempt goals above its scale without
  allies: Grand needs Tier 3, Epochal needs Tier 4. Teamwork with allied
  factions can reach higher, as M20 and V20 teamwork allow.
- **Opposition.** When one faction acts against another, difficulty rises
  by 1 for each Tier the target has above the actor, up to a maximum of 9.
- **Resilience.** Stability's maximum is 4 + Tier. Big organisations absorb
  losses that would break a small one.

(This replaces the earlier "Asset + Method ≤ Tier × 3" cap. 62 of the 327
factions drawn from the sourcebooks broke that cap, and they were exactly
the ones that should: small groups that are very good at one thing.)

---

## Assets (1–5): what the faction has

Every Asset is rated at least 1. A dot can be lost to a botch (see the plan,
§4.1) or to consequences, and won back with a **Rebuild** goal (Minor scope,
rolled with the Asset being restored). A Major or bigger goal of the
**Expand** type can raise an Asset by one dot when it completes.

### Might
Muscle: fighters, firepower, numbers willing to hurt people.

| • | Rating |
|---|---|
| 1 | A few people who can handle themselves |
| 2 | A dozen armed and willing, or a pack of Garou |
| 3 | A small private army: ghoul enforcers, a full sept's warriors, a Sabbat war party |
| 4 | Paramilitary force: a First Team on call, a Technocratic strike team, the Black Hand |
| 5 | Overwhelming force: HIT Marks, an Enforcers division, a crusade, a moot of every Ahroun |

- **Mage:** Akashic martial artists, Ecstatic cultists in a frenzy, Enforcers, HIT Marks.
- **Vampire:** ghouls, the Sheriff and the Scourge, Brujah rabbles, war ghouls and szlachta.
- **Werewolf:** the warriors themselves. Garou are Might in its purest form, and fomori and First Teams are their match.
- **Hunter:** armed cells, militarised hunters, SWAT and the National Guard.
- **Tends to draw from:** the botch and complication tables. Violence leaves bodies, and bodies raise Exposure.

### Wealth
Money, property, supply lines. It works like the Resources Background,
scaled up to an organisation.

| • | Rating |
|---|---|
| 1 | Scraping by; members fund it out of pocket |
| 2 | A small business or a well-off patron |
| 3 | Several businesses and properties |
| 4 | Millions: real estate, holding companies, foundations |
| 5 | Corporate wealth on the scale of the Syndicate, Pentex, Giovanni or the Ventrue |

- **Mage:** the Syndicate, Golden Bull fronts, Hermetic family fortunes, Tass and Node income (see the M20 Node rules).
- **Vampire:** Ventrue boards and Giovanni banking. In V20, Herd and Resources pool behind an "Anchor" Background, so damage to the Anchor drags the rest down with it.
- **Werewolf:** usually low; it comes through Kinfolk. Pentex is the counterweight at 5.
- **Hunter:** Arcanum endowments, organised crime, government budgets.

### Influence
Hold over mortal institutions: police, courts, press, city hall, church,
unions. It works like the Influence Background.

| • | Rating |
|---|---|
| 1 | A few friendly clerks or a beat cop |
| 2 | A precinct, a newsroom desk, a parish |
| 3 | A city department, a council seat, a newspaper |
| 4 | City hall and the press together |
| 5 | The city runs the faction's way by default, reaching up to state or federal level |

- **Mage:** the NWO and Syndicate (Media Control, Financiers), Cultists of Ecstasy in the nightlife scene.
- **Vampire:** the coin of the Camarilla: Ventrue, Toreador, Primogen deals.
- **Werewolf:** rare. Glass Walkers and Kinfolk in local government.
- **Hunter:** the police, the DA, the FBI field office, the diocese. Mortal-institution factions hold most of their strength here.

### Intel
Spies, informants, archives and surveillance: knowing things first.

| • | Rating |
|---|---|
| 1 | Rumours and gossip |
| 2 | A few reliable informants |
| 3 | A network across the city, like the Nosferatu |
| 4 | Surveillance, records and wiretaps |
| 5 | The Panopticon, an NSA chaoscope, the Assamite Web of Knives |

- **Mage:** Virtual Adepts, the NWO's Watchers, Hermetic libraries, the Panopticon.
- **Vampire:** Nosferatu warrens, Malkavian Madness Network whispers, Harpies.
- **Werewolf:** Truthcatchers, Spirit allies, Uktena lore-keepers, Glass Walker hackers.
- **Hunter:** investigation itself. The HH2 police-investigation roll can model what Intel does when it points at a faction.
- **Special use:** Intel is the defensive pool against Intrigue and Stealth. It also drives the rolls that reveal faction goals to the players.

### Mystique
Supernatural power: magick, Disciplines, Gifts, rites, spirits, relics, sacred sites.

| • | Rating |
|---|---|
| 1 | A few minor practitioners or a couple of minor talismans |
| 2 | Several adepts, or a minor Node or caern |
| 3 | True masters among them, a significant Node, caern or chantry library |
| 4 | An archmage, an elder of terrible potency, a level 4–5 caern, a Horizon Realm |
| 5 | Legendary: a Methuselah's favour, a Celestine's attention, a Nephandic Labyrinth |

- **Mage:** Arete and the Spheres, Nodes, Tass, Wonders, Chantry pools (M20 p. 309).
- **Vampire:** age and Generation, Thaumaturgy (a Tremere chantry's Research and Library traits add dice), Necromancy, Vicissitude.
- **Werewolf:** Gifts, rites, fetishes, caern level, totem strength.
- **Hunter:** True Faith, Numina, Arcanum lore, relics. Usually 1–2.
- **Tends to draw from:** each game line's Exposure table (Paradox, a Masquerade breach, the Delirium).

---

## Methods (0–5): how the faction acts

A rating of 0 means the faction doesn't work that way. It can still try,
but it rolls the Asset alone at +1 difficulty.

| • | Rating for any Method |
|---|---|
| 0 | Not how they operate |
| 1 | Crude; they can do it if they must |
| 2 | Competent |
| 3 | Professional; a habit of theirs |
| 4 | Expert; a signature approach |
| 5 | Defining; what the faction is known for |

Methods change slowly. They shift with a new leader (an NPC's role sets the
tone), through a Major goal aimed at reform, or by the ST's decision after
a schism.

### Force
Open violence, raids, intimidation, breaking things.
- Fastest Method: a Force goal can use a cadence half as long.
- **Loud.** A botch or complication adds +1 Exposure on top of the table result.
- Signature for: Garou septs, the Sabbat, Brujah rabbles, Marauders, Enforcers, First Teams.

### Intrigue
Blackmail, infiltration, manipulation, playing others off against each other.
- Opposed by the target's Intel when the target is a faction.
- A botch risks exposing the faction's agents: a `cast(compromised)` effect.
- Signature for: the Camarilla, the Ventrue and Lasombra, the NWO, barabbi, the Nephandi.

### Politics
Negotiation, alliances, favours, law, prestation, status.
- Relation +2 or better with the target gives −1 difficulty. Relation −2 or worse gives +1.
- Successes can buy `relation` shifts as well as progress.
- Signature for: the Camarilla court, Garou sept moots, the Council of Nine, the Union's Inner Circle politics, Anarch barons.

### Commerce
Buying, owning, out-spending, contracts, supply.
- Usually paired with Wealth. Slow but quiet: a botch never raises Exposure by itself.
- Signature for: the Syndicate, Pentex and its subsidiaries, the Giovanni, the Ventrue, organised crime.

### Ritual
Magick, blood sorcery, rites, Umbral work, summoning.
- Usually paired with Mystique, and usually the right Method for an
  **all-or-nothing** goal, since a botched ritual ruins the work (M20 p. 538).
- A botch draws from the game line's Exposure table: Paradox, a breach, a Bane loosed.
- Signature for: the Order of Hermes, the Tremere, Theurges and Uktena, Verbena, Nephandic cults.

### Stealth
Covering tracks, hiding, quiet action, misdirection.
- The only Method that can *lower* Exposure. **Lie Low** goals use it.
- Opposed by the observer's Intel.
- Signature for: the Nosferatu, the Assamites, Virtual Adepts, hunter cells, Black Spiral infiltrators.

---

## Leverage (from assigned NPCs)

An NPC assigned to a goal adds **+1 die**, or **+2** if their role fits the
Method (a Sheriff on a Force goal, a Harpy on Intrigue, a Master of the
Rite on Ritual). A goal can have at most two NPCs assigned. If one of them
is `dead`, `missing` or `compromised`, their dice are lost and the goal
takes a setback (−1 progress).

## Typical pools

| Pool | Dice | Reads as |
|---|---|---|
| Small but specialised (Verbena coven, Tier 1) | Mystique 4 + Ritual 4 = 8 | Formidable at magic, nothing else |
| City court (Camarilla, Tier 3) | Influence 4 + Politics 4 = 8 | The city bends to them |
| Pentex subsidiary (Tier 3) | Wealth 5 + Commerce 5 = 10 | Can buy anything |
| Hunter cell (Tier 1) | Intel 2 + Stealth 3 = 5 | Dangerous only if they stay hidden |
