# Worlds of Darkness and the Encyclopedia — plan, 2026-12-07

## What was asked

1. **Worlds of Darkness**: groups of settings, chronicles, NPCs and player
   characters that span several users. Joined with a join link, or
   automatically when a player's character joins a chronicle in the world.
2. **The Grimoire rebuilt as an encyclopedia**: a tag-based database of every
   trait, ability, Background, Sphere, merit and flaw, rote and wonder, with the
   books' details and page references, openable beside any page on desktop.
3. **A wiki per world**: each world has its own copy of the encyclopedia that
   its members can change, with git-style history. Roles: participant, editor,
   approver, owner (several owners allowed). Editors' changes wait for an
   approver; approvers change things directly; every change is logged.

## Decisions (asked and answered)

| Question | Decision |
|---|---|
| What do world roles reach? | Everything in the world: the wiki, and its settings and NPCs. |
| Who sees Storyteller-only content (setting secrets, hidden wiki pages and sections)? | Approvers and owners. Editors propose public-facing changes. |
| Player characters | Stay with their player and their chronicle's Storytellers. World roles do not reach them. |
| Existing chronicles | Opt-in. Nothing moves until a Storyteller makes a world and brings chronicles in. |
| How many worlds can a thing be in? | One. A character's world is its chronicle's. A user can be in many worlds. |
| Automatic roles | World creator: owner. A chronicle's Storytellers: approver. Players joining by chronicle or link: participant. Automatic joins never lower a role. |
| Rules from the wiki | Merits and flaws, rotes, Backgrounds and wonders: a world's edits feed the creator and Advancement for characters in that world, replacing chronicle-level custom content (copied in when a chronicle joins). Everything else is text. |
| Book text | Full text where available, shown only to Awakened and admin accounts. Rotes and wonders keep showing their descriptions to everyone, as the Grimoire does now. |
| Where book text comes from | The PDFs and `sources-txt/` on the server (both gitignored). The GitHub repo is public, so book text is never committed: a committed script imports it into the database on the server. |

## Roles

| | Participant | Editor | Approver | Owner |
|---|---|---|---|---|
| Read the wiki (not hidden parts) | ✓ | ✓ | ✓ | ✓ |
| Hidden wiki pages and sections | | | ✓ | ✓ |
| Propose wiki changes and new pages | | ✓ | ✓ | ✓ |
| Edit the wiki directly, approve or reject proposals | | | ✓ | ✓ |
| Settings and NPCs: what is revealed to their character | ✓ | ✓ | ✓ | ✓ |
| Propose changes to public-facing setting text | | ✓ | ✓ | ✓ |
| See and edit every setting and NPC in the world | | | ✓ | ✓ |
| Bring chronicles and settings in | | | ✓ | ✓ |
| Members, roles, join link, archive, delete | | | | ✓ |

## Phases (one PR each, against main)

1. **Worlds core** — tables (`worlds`, `world_members`, `world_log`,
   `chronicles.world_id`, `settings.world_id`), roles and their limits (a world
   always has an owner; you cannot leave while you run a chronicle in it), join
   links (on, off, replace), the world page, Worlds on the main page, moving
   chronicles and settings in and out (a chronicle's setting follows unless
   another chronicle outside the world plays in it), automatic memberships.
2. **Baseline encyclopedia** — entries built from the site's data (Attributes,
   Abilities, Backgrounds, Spheres, merits and flaws, rotes, wonders,
   Traditions and Conventions, archetypes, Essences, paradigms, practices,
   instruments, numina, Virtues, sourcebook factions, Fallen lore) with tags,
   stats, references and links; book text imported on the server and gated to
   Awakened and admin; search with tag filters and facets; replaces the
   Grimoire (keeping "rotes this character can cast").
3. **Split-screen panel** — the encyclopedia beside any page on desktop,
   resizable and remembered; trait names in the creator and sheet open their
   entry; full screen with Back below about 1200px.
4. **World wiki** — copy-on-write pages (unchanged pages follow the baseline;
   changed ones flag later baseline changes with a diff), revisions with
   parents, diffs, revert, proposals and the approval queue (three-way diff when
   the page moved on), hidden pages and sections, Markdown with `[[links]]`,
   new pages of any type, everything in the world's change log.
   *As built:* hidden "sections" are one Storytellers-only section per page
   (a separate field) rather than markers inside the text, so an editor, who
   never sees it, can propose changes without wiping it; approving keeps it.
   Stale proposals show what changed on the page meanwhile, and "Edit, then
   approve" lets the approver combine the two.
5. **Rules from the wiki** — world merits and flaws, rotes, Backgrounds and
   wonders feed the creator, Advancement and sheet; chronicle custom content is
   copied in when a chronicle joins. Characters keep what they already paid.
   *As built:* a changed book merit or flaw overrides its cost, category and
   text, and a changed Background its maximum; deleted ones are no longer
   offered (characters who have one keep it); the world's new merits, flaws,
   Backgrounds, rotes and wonders are offered like the book's. Hidden pages
   and open proposals never feed the rules. The stats the app reads are Cost,
   Category, Maximum, Background cost and Spheres; a new page of those kinds
   starts with them. Copied-in content keeps the ids characters already hold;
   one named like an existing page or book entry points at that instead.
   While a chronicle is in a world its own content steps aside (it comes back
   if the chronicle leaves); anything new added to it is copied in. Changes to
   book rotes and wonders show in the encyclopedia only.
6. **Settings under world roles** — approvers and owners see and edit every
   setting and NPC in the world; editors propose public-facing changes;
   setting changes in the change log.
   *As built:* approvers and owners open every setting in the world (the
   same access a chronicle's Storytellers have) and every NPC sheet in its
   chronicles, listed on the world page; player characters stay with their
   players. Editors get each setting's "what players know" page: the
   factions, NPCs and places some player has been told about, with their
   public text only. They propose changes to a name or what players know,
   or a new faction, NPC or place; these wait in Needs approval with the wiki
   proposals, and approving writes them into the setting (Storyteller notes
   untouched). Setting work goes in the change log, one line per person,
   setting and half hour, seen by approvers and up; proposals and approvals
   are seen by editors and up. Participants see none of it, and the "waiting"
   count leaves out what a role cannot open.

## Phase 1 notes

- Routes: `/api/worlds` (list, create), `/api/worlds/join/:code` (preview,
  join), `/api/worlds/:id` (page; owners edit), `/:id/join-code`, `/:id/join`,
  `/:id/members/:uid` (role, remove or leave), `/:id/archived`, `DELETE /:id`,
  `/api/worlds/mine/targets`, `PUT /api/worlds/chronicle/:cid`,
  `PUT /api/worlds/setting/:sid`. New chronicles and settings can start in a
  world (`world_id`, approvers and owners).
- Hooks: a character joining a chronicle (create or join code) calls
  `Worlds.onCharacterJoined` and the response carries `_joined_world`;
  accepting a Storyteller place or a chronicle hand-over makes the recipient an
  approver.
- Deleting a world keeps its chronicles and settings, outside any world.
- Tests: `tools/worlds-test.js` (server), `tools/worlds-ui-test.js` (browser,
  desktop and phone).
