# NPC builder and V20 vampires — plan (2026-12-14)

Sources: *M20 Gods & Monsters* (G&M), *M20* Appendix I "Allies and Antagonists" (p. 618+),
*V20 Core Rulebook*. Data is extracted into paraphrased summaries with page references; book
text reaches the encyclopedia only through `tools/import-book-text.js` → `data/book-text.json`
(gitignored), shown to Awakened and admin accounts only. Nothing from the books is committed
beyond names, numbers and page references.

## What the sources give us

- **G&M** goes from ordinary people outward to gods, and every chapter uses a different *trait
  model*. Six stat-block shapes cover everything:
  mortal · powered mortal / Night-Folk · mage · material creature (construct, Bygone, familiar) ·
  animal / swarm · spirit — plus two prose-only "patron" profiles (totems, Loa) and memophores.
- **Values can be ranges** ("Dexterity 2–3", "Essence 20–40"), so templates store ranges and an
  NPC made from one picks numbers.
- **Creation toolkit** (G&M ch. 5): point-buy budgets for companions (Attributes 6/4/3, Abilities
  11/7/4, Backgrounds 5, Willpower 3; 15/21/25 freebies), nine creature types, 57 Special
  Advantages with costs, Charms priced by Essence.
- **App I** adds Technocratic operatives, sample mages, Marauders, Nephandi, Naturae, elementals,
  Pattern Spiders, memophores and Sendings.
- **No power ladder in the books** ("typical / elite / legendary"): we derive tiers from their
  numbers (companion freebie levels, age bands, spirit ranks, memophore Category, blood tiers)
  and label them as the site's own.
- **V20**: 13 clans + Caitiff, 17 bloodlines, 28 variants; 32 Disciplines (249 powers incl.
  elder levels); Thaumaturgy (13 paths, 45 rituals), Necromancy (8 paths, 27 rituals), Assamite
  and Koldunic sorcery; 163 Merits/Flaws; 14 Backgrounds; 33 Abilities; 42 Archetypes; Humanity
  and 12 Paths of Enlightenment; generation table; freebie and XP costs.

## The code today

No registry of character kinds: ~40 hard-coded `character_type` checks, and anything unknown
is treated (and saved) as a mage. NPCs are ordinary characters with `is_npc`, built in Free
Build for one of four kinds; setting cast members otherwise carry free-text stats.

## Phases (one PR each, off main)

1. **Kind registry.** One shared `KINDS` table (client + server) describing each kind: label,
   creator steps, trait panels, XP/freebie rules, sheet sections, skin, chronicle permission.
   Existing kinds move onto it with no visible change; unknown kinds stop turning into mages.
2. **NPC builder (G&M + App I).**
   - Flow: what is it (trait model) → category → template / creature type (+ stackable roles
     and packages) → power level → traits (ranges allowed, derived values auto-filled) →
     powers (Special Advantages, Charms, Night-Folk powers, Spheres) → Merits/Flaws → attacks,
     health track, notes → finalize.
   - Quick mode (a ready template, adjusted) and Point-buy mode (G&M companion rules).
   - A compact stat-block view for settings, scenes and initiative; a cast member's sheet
     feeds initiative (Dex + Wits) instead of the flat 4.
   - Encyclopedia entries for Special Advantages, Charms, creature types and categories.
3. **V20 in the encyclopedia.** `data-vampire.js` with clans, Disciplines and powers, blood
   magic paths and rituals, Paths of Enlightenment, Merits/Flaws, Backgrounds, Archetypes,
   sects and terms, all `line: 'vampire'`; importer support; gated like M20.
4. **Vampire NPCs.** A vampire trait model in the NPC builder: G&M's "as a mage sees them"
   quick blocks, and full V20 builds (guided and Free Build) with clan, generation, blood pool,
   Disciplines, Virtues, Humanity/Path.
5. **Vampire player characters.** A "Vampire" card in New Character, guided V20 creation and
   Free Build, sheet, advancement and XP, PDF, rules checks, a chronicle permission, and a
   vampire theme (oxblood, black and tarnished gold, with a clan accent).

Werewolf, Changeling and Wraith slot in later as new kinds and trait models.

## Decisions (2026-12-14)

- **NPC home:** chronicle NPCs as now, plus a personal NPC library per Storyteller (own sheets
  and reusable templates) that can be copied into any chronicle.
- **Ranges:** templates keep ranges; an NPC made from one gets fixed numbers (midpoint by
  default, adjustable, or rolled), with the range shown as a hint.
- **Vampire PCs:** a chronicle rule "Allow vampire player characters", off by default;
  stand-alone characters can always be vampires.

## Phase 2 design: the NPC builder

**Two kinds of NPC.** The books print NPCs as *stat blocks*, not full character sheets, so
the builder makes stat blocks for anything from a cop to an Umbrood Lord. Storytellers who
want a full sheet for an NPC (a rival mage, later a vampire) still get one: "Full sheet" opens
the guided creator or Free Build for any kind, as today.

**A stat block** is a character row with `character_type = 'statblock'` (an NPC-only kind in
the registry) and a `statblock` JSON column holding its trait model:

- `model`: mortal · powered · mage · material · animal · spirit · patron · memophore
- `category`, `template` (where it came from), `tier`
- Attributes (all nine, or the animal six), Abilities, Backgrounds, Willpower — in the usual
  columns, so dice rolls, initiative and the Web read them like any sheet
- pools: Rage, Gnosis, Essence, blood, Arete; Spheres; Category (memophores)
- health track (custom labels and final box), armor/soak, attacks (name, pool, damage type)
- powers: Special Advantages (with level/cost), Charms, Night-Folk powers, free-text powers
- patron fields (manifestations, associations, brood, bans), equipment, image, roleplaying
  notes, Focus line for mages
- `ranges` for templates only (trait → [min, max])

**Templates.** ~180 book stat blocks reduced to numbers ship as read-only templates
(`data-npc.js`, with page references and our own one-line summaries). A Storyteller's own
templates are stat blocks with `npc_template = 1`. Making an NPC from a template takes the
midpoint of each range (adjustable, or rolled), keeping the range as a hint.

**Power levels.** The books have no tier ladder; the builder offers the ones they imply:
companion freebies (acolyte 15, consor 21, familiar 25, G&M point-buy), spirit ranks (Gaffling
→ Incarna), memophore Category, Arete bands. Point-buy mode tracks the G&M budgets and costs.

**Library.** "NPCs" page: my NPCs (stat blocks and full sheets not in a chronicle), my
templates, and the book templates; "Copy to chronicle…" duplicates one into a chronicle's NPCs.
Chronicle "+ Create NPC" opens the same builder.

**Uses.** Compact stat-block view on the sheet page, in setting cast cards and in scenes;
initiative uses the NPC's Dexterity + Wits; Special Advantages and Charms get encyclopedia
entries (summaries + page refs; book text gated as usual).

## Phase 5 design: vampire player characters

**Choosing one.** A "Vampire" card in New Character. In a chronicle it shows only when the
Storyteller ticks "Allow vampire player characters" (rules.vampire.allowVampires, off by
default); stand-alone characters can always be vampires. The server refuses a vampire joining a
chronicle that doesn't allow them (its Storytellers and admins aren't refused), and the shared
validator reports it for existing members.

**Creating.** The same editor as vampire NPCs, as a draft: guided (six steps; no experience step,
since a player's experience is earned) or Free Build where the chronicle accepts it. Guided
creation must stay within its freebies. "Finish creation" takes the creation snapshot and ends
the draft; from then Willpower and Humanity no longer follow the Virtues.

**Advancing.** Raises cost p. 124 experience, counted from the snapshot and checked on the
server against xp_earned. Clan, Generation, Backgrounds, Merits and Flaws, the Path and the
primary blood-magic path are locked for the player (the Storyteller may change anything). In a
chronicle the player's changes go to the Storyteller as one pending edit; the Storyteller grants
experience from the vampire's page (grant-xp). A stand-alone player adds their own.

**Sheet, PDF, theme.** A V20 PDF sheet (server/vampire-pdf.js). The page wears the vampire
theme in both light and dark: oxblood, black and tarnished gold, blood-red dots, and the clan's
accent on stripes and rules only (never text).
