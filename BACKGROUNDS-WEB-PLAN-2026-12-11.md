# Backgrounds on the Web — plan (2026-12-11)

## Ask
Backgrounds that bring people, groups or places put them on the setting's Web (and the world
encyclopedia), defined by the player, up to a full character sheet for an NPC; existing NPCs can be
linked at any time. Player additions are change requests. Characters without a setting get a
personal Web. Storytellers can restrict this per chronicle.

## Decisions (user, 2026-12-11)
- ST control per chronicle: **Off / Requests / Automatic** (default Requests).
- Approved items are **seen by everyone in the chronicle by default**; the player can **hide** one
  (then only they and the STs see it).
- World encyclopedia: a **public page with only the public description**; private notes stay on the Web.
- Personal Web → joining a chronicle: **offer to bring its items in as requests**; the personal Web stays.

## Model (reuse first)
- **One tie = one thing a Background points at.** `character_ties` already splits a Background's dots
  across factions/cast/places, capped at the sheet rating. Add `name`, `hidden`, `request_id`.
- **People** (Allies, Contacts, Guide, Mentor, Familiar/Companion, Patron): a `setting_cast` row.
- **Groups** (Cult, Spies, Retainers, Backup): a small `setting_factions` row (kind `retinue`) holding
  stub `setting_cast` members (`faction_id`), named "Retainer 1"… so they can be fleshed out later.
  Stub counts from the dot tables: Retainers = dots; Cult 5/10/15/20/26; Spies 2/5/8/12/12+;
  Backup 2 per dot; capped at 12 stubs (the group's notes say how many more).
- **Places** (Sanctum/Laboratory, Chantry/Construct, Base of Operations, Demesne, Node): a
  `setting_places` row. **Library, Armory/Arsenal** tie to one of the character's places.
- **Requests**: new `setting_requests` (setting, chronicle, character, user, kind, content JSON,
  status open/approved/rejected/withdrawn, decided_by/at, note, result JSON). Approval creates the
  rows, the tie, reveals (everyone, or the character if hidden) and, in a world, the encyclopedia
  page (`world_pages.subject` = `cast:<sid>:<id>` / `place:<sid>:<id>`). Approvers: chronicle STs and
  anyone with ST.maySetting. Automatic mode applies at once and notifies the STs.
- Rule: `chronicles.rules.bgWeb` = off | requests | auto.

## Phases (one PR each, against main)
1. **Requests core**: table + API, chronicle rule, tie columns; player "My Backgrounds" panel
   (people, groups with stubs, places, Library/Armory on a place, link an existing NPC/place);
   ST request queue (approve with edits / reject with a note); reveals honour `hidden`.
2. **Encyclopedia and more**: world pages on approval; fleshing out stubs (as requests); free
   additions not tied to a Background (mundane places, people) with a link type; entry points from
   the character sheet's Backgrounds and the builder.
3. **Personal Webs**: a setting owned by the player for a character with no chronicle (full
   control); on joining a chronicle, offer to send its items as requests.
4. **Full NPC sheets by players**: build a character for an NPC from the panel (an `is_npc` sheet
   owned by the player, editable by them and the chronicle's STs), linked via `setting_cast.character_id`.

## Status (2026-12-12): done
1. Requests core: #114.
2. Encyclopedia pages, naming stub members, people and places in a character's life: #115.
3. Personal Webs: #116.
4. Player-built NPC sheets: #117. Follow-up: NPC sheets are marked in the roster: #118.
