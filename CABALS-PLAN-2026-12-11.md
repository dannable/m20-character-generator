# Cabals, the chronicle map and linked story notes (2026-12-11)

Asked 2026-12-11, after the stories work (STORIES-PLAN-2026-12-10, #105–#107):

> We also need to add a layer of organization called the "cabal" which is a
> group of Mage PCs. A cabal exists inside a world and gets brought into
> chronicles and stories. The cabal should automatically populate in the web,
> with all of the characters within it automatically set to "ally".
>
> Also, when sketching out a story, we shouldn't use the same web/map as the
> setting. The chronicle map should be its own thing. Story notes should be
> able to link to factions, npcs, and other elements in the text. editing the
> text should offer autocomplete for those wiki elements.

## Decisions

- **On the Web** a cabal is its own node (like a faction). Its members belong
  to it and are automatically allied with each other. Those ties come from
  membership: they can't be edited or deleted on the map, only by changing
  who is in the cabal.
- **Storytellers only** manage cabals: the world's approvers and owners make
  and change them; a chronicle's Storytellers (and the world's approvers)
  bring them into the chronicle. Players read them.
- **The chronicle map** is a filtered view of the setting's Web: what the
  chronicle and its stories use, with its own layout. Edits still change the
  setting.
- **Story notes** link with `[[`: autocomplete offers the chronicle's map
  elements (factions, NPCs, places, threads, player characters, cabals) and
  the world's encyclopedia entries; a link opens what it names.

## Phases (one PR each, against main)

1. **Cabals.** Tables, a world's cabals (world page), a chronicle's cabals
   (chronicle page), stories follow cabals, cabal nodes on the Web.
2. **The chronicle map.** `/chronicles/:id/map`: the setting's Web filtered
   to the chronicle's player characters and cabals and what its stories'
   scenes use (places, NPCs, threads, and the factions they belong to), with
   positions of its own.
3. **Linked notes.** `[[` autocomplete in story, chapter and scene text, and
   the links rendered and followed where the text is shown.

## As built

**Phase 1** (`feat/cabals`):
- Tables `cabals` (world_id, name, description for players, notes for
  Storytellers), `cabal_members`, `chronicle_cabals`, `story_cabals`.
- `server/cabals.js`, `server/routes/cabals.js` under `/api`:
  `/worlds/:wid/cabals` (GET for world members; POST, PUT, DELETE for
  approvers and owners) and `/chronicles/:id/cabals` (GET for the
  chronicle's Storytellers and players; PUT `{ cabal_ids }` for its
  Storytellers and the world's approvers). Members must be player characters
  in the world's chronicles. Taking a cabal out of a chronicle takes it out
  of the chronicle's stories; deleting one also clears its map position.
- Stories take `cabal_ids` (cabals of their chronicle); the stories tree and
  the players' story so far carry them, and the chronicle's cabals.
- The Web: `players.cabals` on the setting payload (cabals brought into a
  chronicle played in the setting, and any with a member here), and on the
  players' Web their own cabals. `WebModel` makes a `cabal` node, a
  membership tie from each member and a `cabal-ally` tie (Bonds colour)
  between each pair of members. Cabals can be placed (layout accepts the
  kind) but not linked by hand (links still refuse it); no link handle,
  their own panel.
- Client: `js/cabals-ui.js` (world section, chronicle block, cabal form,
  the Web panel); story form "Follows"; world log lines.
- Tests: `tools/cabals-test.js`, `tools/cabals-ui-test.js`.

**Phase 2** (`feat/chronicle-map`):
- Tables `chronicle_map_nodes` (a node brought in, `shown = 1`, or left
  out, `shown = 0`) and `chronicle_map_layout` (its own positions), both per
  chronicle and setting.
- `server/chronicle-map.js`, `server/routes/chronicle-map.js`:
  `GET /api/chronicles/:id/map[?setting=]`, `PUT …/map/:sid/nodes`,
  `PUT …/map/:sid/layout`. Storytellers and admins only. The settings offered
  are the chronicle's own and any its scenes use.
- What shows: the places, NPCs and threads its scenes use (a scene's setting
  cascades from chapter, story, chronicle), its player characters (on its own
  setting) and cabals, the factions those NPCs and places belong to, plus
  what is brought in, less what is left out. Each node says why it is there.
- Client `js/chronicle-map.js`: `/chronicles/:id/map`, a mode of the setting
  Web (`SettingUI._chron`): a subset graph, one level, its own layout URL, no
  See-as or checklist; the panel lists ties off the map to bring in, and
  what is left off. Opened from the stories list, story and chapter pages
  (that story's or chapter's setting) and the chronicle page.
- Tests: `tools/chronicle-map-test.js`, `tools/chronicle-map-ui-test.js`.

**Phase 3** (`feat/note-links`):
- Syntax: `[[@kind:id|Name]]` links to a node of the chronicle's settings
  (faction, cast, place, thread, pc, cabal; the `@` keeps them apart from
  encyclopedia ids, since `faction` and `place` are encyclopedia types too);
  `[[entry-id|Title]]` or `[[Title]]` links to an encyclopedia page (the
  chronicle's world's, or the books').
- `GET /api/chronicles/:id/link-targets` (Storytellers): every node of the
  chronicle's settings (its own, those its scenes use, its world's), its
  player characters and cabals, and its world.
- Client `js/note-links.js`: `NoteLinks.html()` shows text with its links as
  buttons (players see map links as plain names), `plain()` reads labels
  (the session recap; the server timeline does the same), `attach()` gives a
  textarea the `[[` suggestions (an ARIA combobox: arrows, Enter or Tab, Esc
  closes the list without closing the dialog). A map link opens the chronicle
  map with the node selected, or the whole setting's Web for a node off it;
  an encyclopedia link opens the page.
- Used in every story, arc, chapter and scene form, and wherever that text is
  shown (stories pages, the chapter outline's panel, the session's scene,
  the players' story so far).
- Tests: `tools/note-links-ui-test.js`; `tools/chronicle-map-test.js` covers
  the link targets.
