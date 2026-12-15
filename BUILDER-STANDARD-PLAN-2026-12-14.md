# One standard for every full-sheet builder

December 14, 2026. After the vampire player characters (#133) the Vampire builder looked and worked
differently from the Mage one. Every full-sheet builder should share one layout and one way of working,
so Werewolf, Changeling and Wraith can plug in later without a layout of their own.

## The standard (the Mage creator's)

- **Creating:** the creator page. A sidebar lists the numbered steps (I, II, III…) with the freebie box
  under it, or a stepper with an "n / N" counter on a phone. Each step has a "Step N · Title" header, a quote, and an instruction box
  with page references. A bar fixed at the bottom has Back and Next, with Finalize once everything is
  done. A "what's missing" summary appears on Next, and a checklist on the last step. Finalizing goes
  through the summary dialog.
- **Priorities:** you drag Primary, Secondary and Tertiary into order, for both Attributes and Abilities.
- **Saving:** drafts save themselves to the server as you go. A new character waits for a name first.
  A copy kept on the device and a restore offer cover what didn't reach the server.
- **The sheet:** the sheet page with its toolbar (Edit, Export PDF, Share Sheet, Delete), the XP strip,
  the header block and the section bands.
- **Free Build:** the Free Build page.
- **Themes:** a kind's own look is a skin over the same layout, the way the Fallen's is.

## User decisions (2026-12-14)

- Every builder uses the drag-to-rank priorities. The vampire builder loses its automatic best order.
- Vampire NPCs use the same builder as vampire player characters, plus their Experience step.
- Saving as you go, on the server, is the standard for every builder, the Mage creator included.

## Phases (one PR each, off main)

1. **Saving as you go in the creator** (Mage, Mortal, Sorcerer, the Fallen). Merged as #134.
   - The Save Draft button goes. The bar shows the draft's state instead: Saves once named,
     Unsaved changes, Saving…, ✓ Draft saved, or Not saved · Retry. Finalize takes that place once
     everything is done.
   - Leaving saves a named draft on the way out, without asking. A nameless new character still asks.
2. **Vampire creation in the creator frame.** Merged as #135. As built: `js/vampire-creator.js` follows the Sorcerer's
   pattern (the creator calls in for the kind's steps, freebies and what's missing) rather than a
   general adapter object; Werewolf and the rest can follow it the same way.
   - The creator gets a kind adapter: steps, the default character, renderers, freebies, what's missing,
     saving and finalizing.
   - Vampire supplies its steps: Concept & Clan, Attributes, Abilities, Advantages, Finishing Touches
     (freebies, Merits and Flaws, Humanity and Willpower).
   - An NPC's experience is spent after Finalize, on the vampire page, until phase 3 moves it into the
     shared advancement flow.
   - New Character asks Guided or Free Build for a vampire as for any kind; vampire Free Build stays on
     the vampire page until phase 3.
   - It uses the creator's sidebar, step headers, bottom bar, freebie box, drag-to-rank priorities and
     finalize dialog, with the vampire theme as a skin.
3. **The vampire sheet, Free Build and spending experience.**
   - The vampire sheet moves onto the sheet page, with the shared toolbar, XP strip and header.
   - Spending experience uses the same advancement flow.
   - Free Build moves onto the Free Build page, which saves itself the same way, except changes that
     need the Storyteller's approval: those are sent explicitly.
   - The one-page vampire editor retires.

   As built: `js/vampire-sheet.js` supplies a vampire's parts of the Sheet, Advancement and Free Edit
   pages, and `js/vampire-ui.js` keeps only the V20 catalogue and shared controls.
   - A vampire's experience is in the same log as everyone's (award, raise, undo, submit, finalize, the
     Storyteller's review), priced on the server at V20 p. 124 costs. Vampires made before the log are
     moved into it once, at start-up.
   - An NPC's age is chosen in Advancement, and brings its experience up to what V20 suggests.
   - Free Edit saves itself for every kind when nobody has to approve the change (a stand-alone
     character, a Storyteller's NPC, a Storyteller editing a sheet in their chronicle). "Undo changes"
     puts back how the page opened. A player in a chronicle still submits.
   - NPC sheets of every kind go back to their chronicle or the library, and can be copied to a
     chronicle or saved as a template from the sheet's menu.
