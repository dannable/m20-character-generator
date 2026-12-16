# Wonder construction: plan (2026-12-15)

Goal: design Wonders with their real traits, own and use them on the sheet, and craft them by the book.

Sources: M20 core (p. 328, the chart on p. 508, pp. 463–464, pp. 651–653) and Book of Secrets
(pp. 139–161, charts on pp. 157 and 160–161). Everything here is paraphrased.

## Where the app is today

- A custom Wonder has a name, a description and one number. The form calls it "Background Cost (1–10)",
  but the books separate **dots** (1–5) from **points** (1–15).
- 407 of the 464 book Wonders have no type (Talisman, Device, Fetish…).
- On the sheet a Wonder is a name and a cost. Its Arete, Quintessence and Paradox aren't tracked.
- Downtime has a "Create a Wonder" project: one roll toward one target. Finishing it gives the
  character nothing, and none of the rules below are checked.

## The rules

The core has a short version. The Book of Secrets has a longer, optional one that replaces it, and that is
the one the app uses.

### The crafter needs
- Every Sphere in the Wonder's Effects, plus the ones that seal its type (table below).
- Arete at least equal to the Wonder's.
- The Abilities to build the object: at least 1 dot per dot of the Wonder, ideally 3 or more.
- A method that fits their own focus.

### Three steps (Book of Secrets)

| Step | Roll | Successes | What it costs |
|---|---|---|---|
| 1. Foundation | Extended Attribute + Ability | Set by the Storyteller | Materials, time |
| 2. Energy | Arete, with Prime | 3 per dot | 5 Quintessence per dot, +5 per special property |
| 3. Investment | Extended Arete, an hour a roll | 3 per dot, +3 per extra Arete point or feature | Permanent Willpower, for some types |

- **Energy source:** Prime 3 from Tass or oneself, Prime 4 from objects, Prime 5 from living things.
- **Difficulty (steps 2 and 3):** highest Sphere +3 coincidental, +4 vulgar, +5 with witnesses.
  A Sanctum makes it coincidental.
- **Foundation modifiers:** poor materials +1, best −1, rushed +2, extra time −1, research −2.
- **Investment modifiers:** fitting Resonance −1 or −2, clashing +1 or +2, purification −1 to −3.
  Each set is limited to ±3 in total.
- **A failure in step 3** ends the attempt and loses the Quintessence. **A botch** also destroys the foundation.

In the core's short version, the crafter makes extended rolls by the invention rules, then pays
5 Quintessence per dot. Devices and Talismans cost 1 more per roll.

### By type

| Type | Seals with (besides its Effects) | Notes |
|---|---|---|
| Artifact, Invention | Prime 4 | One Effect; uses the owner's Arete; Awakened owners only |
| Talisman, Device | Prime 4 | Own Arete; 1 Willpower; 1 personal Quintessence per successful roll |
| Charm, Gadget | Prime 2 or 3 (living: Prime 4, Life 3) | One use; up to Arete × 2 at a time |
| Fetish | Spirit 4, or a willing spirit and Prime 4 | No Quintessence; uses the spirit's Gnosis |
| Periapt, Matrix | Matter 5 or Life 5, with Prime 3 | 10 matching Tass; holds 5 Quintessence per dot |
| Grimoire, Principia | Prime 4, Mind 3 (Grimoire: Mind 2 for a skilled author) | 1 Willpower; each benefit after the first: +1 cost, +3 successes |
| Primer | Prime 4, Mind 3, Spirit 3 | Arete 5; 2 Willpower; 30 foundation successes |
| Relic | Life 5, Prime 5 | 1 Willpower; living Wonders carry 1 permanent Paradox per dot |
| Trinket | Prime 2 and/or its Effect's Spheres | One simple Effect, no Arete; twice the usual successes |

### Cost, features and flaws
- Dots follow the strongest Effect's Sphere rank. One power at most per dot.
- 1 dot is 1–3 points, 2 is 4–6, 3 is 7–9, 4 is 10–12, 5 is 13–15.
- A Trinket costs its highest Sphere. Ten Charms or Gadgets cost half the usual price.
- It holds 5 Quintessence per point of Arete. It can absorb as much Paradox; past that it is destroyed.
- Features and flaws are worth 1–3 points. Suggested limits: three features, only one worth 3 points.
  Flaws can't bring it below 1 dot (2 points), except for Charms, Gadgets and Trinkets.
- **A Wonder you craft costs no experience or Background points.** Prices are for Wonders you're given.

### Where the books disagree

| Question | What I'd do |
|---|---|
| The core says 1 extra Quintessence per crafting roll, but its example works out to 5 | Use 1: the Book of Secrets agrees |
| A 4-dot Talisman with Arete 5 is priced at 9 points, but 4 dots should be 10–12 | Suggest 2 per dot plus extras, and let the price be changed |
| Step 2 reads as one roll in the text, but the chart asks for 3 successes per dot | Follow the chart |
| Some printed Wonders break the rules (a 2-dot Periapt holding 20) | Never check book Wonders, only new designs |

## Phases (one PR each, off main)

**0. Custom Wonders save.** Done with this plan: the server had no route for them.

**1. The Wonder designer.** Done (#139). Useful on its own, with no crafting.
- A shared rules module, `wonder-rules.js`: types, Spheres, costs, limits, successes, difficulty.
- One form wherever Wonders are made (Grimoire, chronicle, world encyclopedia): type, dots, Effects with
  their Spheres, Arete, Quintessence, features and flaws.
- It shows the price, Quintessence and successes as you go, and what a chosen character is missing.
- Warnings never block saving. Existing custom Wonders keep working.
- Encyclopedia entries for each type and for the crafting rules.

**2. Wonders on the sheet.** Done. Found and given Wonders are kept in `gear` with a `wonder` mark, and play state in `wonder_state`.
- Each owned Wonder gets a card: Arete, Effects, a Quintessence and Paradox track, uses left for Charms.
- Roll its Arete from the card; choose whether the Wonder or the mage takes the Paradox.
- Recharge it. A Wonder past its Paradox limit is marked destroyed.

**3. Crafting.** Done. Rules in `js/wonder-craft.js`, the work in the `wonder_crafts` table; a downtime action covers one roll of the
foundation, or one sitting at Energy or Investment.
- "Create a Wonder" starts from a design and follows the three steps, with the modifiers as choices.
- It checks the Spheres and Arete, then takes the Quintessence and Willpower as they're spent.
- Finishing puts the Wonder on the sheet at no experience cost.
- In a chronicle the Storyteller approves the design and sets the foundation's target.
- Stand-alone characters craft from their sheet.

**4. The rest.** Secret features and flaws for Storytellers, crafting together, repair and unmaking,
studying Grimoires, Technocracy facilities, and filling in the missing types of book Wonders.

## Decisions (2026-12-15)

1. **Rules:** the Book of Secrets version only. No chronicle setting, and no short version.
2. **Strictness:** missing Spheres or Arete block crafting for players, and the Storyteller can override.
   Low Abilities only warn.
3. **Rolls:** crafting rolls are downtime actions in a chronicle that uses them. Characters with no
   downtime to spend craft from their sheet.
4. **One action:** a sitting. The foundation is one roll an action; Energy and Investment go on until the
   step is done or a roll fails.
