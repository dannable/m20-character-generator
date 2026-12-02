# Standalone settings and the city wizard (2026-12-02)

Follows SETTING-PLAN-2026-12-01.md (phases 1–6, all merged).

## 1. What changes

A setting (the city: factions, cast, places, calendar, goals, turns, tables)
stops belonging to one chronicle and becomes its own record. A chronicle points
at the setting it is played in.

- **Main page:** a **+ New Setting** button next to **+ New Chronicle**, and a
  **My Settings** list with each setting's city, year, in-game date and the
  chronicles played in it.
- **Chronicle view:** a **Setting** section in the main column replaces the
  sidebar card and the old Setting/Year rows. It shows the city and year with
  **Open setting**, and lets the Storyteller attach an existing setting, create a
  new one, or detach.
- **Setting workspace:** the header has editable **City** and **Year** fields.
  It can be opened from the main page or from a chronicle.
- **Create Chronicle:** the Setting/Year text boxes become a choice: no setting
  yet, use one of my settings, or create a new one (city and year), with an
  option to start the wizard straight after.

## 2. Data model

- New `settings` table: `user_id`, `name` (the city), `year`, `description`,
  and the fields that used to sit on `chronicles`: `calendar_now`,
  `calendar_start`, `calendar_rules`, `setting_options`. Plus `wizard` (the
  wizard's saved draft, JSON).
- `chronicles.setting_id` → `settings(id)`, ON DELETE SET NULL.
- Every living-setting table is re-keyed from `chronicle_id` to `setting_id`:
  factions, cast, relations, events, goals, turns, rolls, table entries,
  places, reveals, ties, projects and downtime actions.
- **One setting, many chronicles.** A setting can be attached to several
  chronicles (a new troupe in the same city, or a sequel chronicle). Its player
  characters are the non-NPC characters of every chronicle attached to it, and
  its NPC sheets and sessions come from those chronicles too. A chronicle has at
  most one setting.
- `chronicles.setting` and `chronicles.year` stay, and are kept in step with the
  attached setting's name and year, so the chronicle cards, exports and every
  other place that shows them keep working.
- **Migration (once, on startup):** every chronicle with any living-setting data
  (or an in-game date, or table options) gets a setting named after its
  Setting text (or the chronicle name), with its year, calendar and options.
  Each table is rebuilt with `setting_id` in place of `chronicle_id`, with
  foreign keys switched off for the rebuild. Rows for chronicles that no longer
  exist are dropped.

## 3. API

- `/api/living-settings`: list (mine, or all for an admin), create, and per
  setting `GET/PUT/DELETE /:sid` for the details.
- `/api/living-settings/:sid/setting/...`: everything that was under
  `/api/chronicles/:id/setting/...`.
- `/api/chronicles/:id/setting/...` still works: it resolves the chronicle's
  setting, creating one if the chronicle has none, so older clients and the
  existing tests keep working.
- `PUT /api/chronicles/:id/setting-link { setting_id | null }` attaches or
  detaches. Only the Storyteller who owns both may attach.
- The player routes stay on the chronicle (`/api/chronicles/:id/my-setting`
  and friends) and answer from the chronicle's setting.
- Deleting a setting is refused while a chronicle is attached to it.

## 4. The city wizard

A guided build for a new (empty) setting. Each step saves the draft to the
setting, so the Storyteller can leave and come back. Nothing is written to the
setting's tables until the last step.

1. **The city.** City name, year, the in-game start date, which game lines are
   in play, and a one-line pitch and themes (kept in the setting description).
2. **Who holds power.** For each game line in play, the sourcebook factions,
   with a few suggested as the usual core (the Traditions and Technocracy for
   Mage, the Camarilla and Anarchs for Vampire, and so on). Pick them, set each
   one's size (Tier, within the sourcebook's range), and add your own.
   A nudge if there are fewer than four or more than ten.
3. **Conflict and allegiance.** Relations between the chosen factions:
   - **Suggest from the books** fills them from the templates' allies and
     enemies, and from parent factions (members of one umbrella get along).
   - Each pair can be set from Hostile to Allied with a short note on why.
   - **The central conflict:** pick two factions whose struggle drives the city.
     It becomes a Hostile relation, and each side gets an opposing goal.
   - **Prompts** for the less obvious threads: who owes whom, who is secretly
     working with whom, who wants out.
4. **Places.** Suggested place types for the lines in play. Name a few, pick a
   holder for each, and mark any that are contested.
5. **Faces.** For each faction, sketch a leader and up to two notables: a name,
   a role (from the template's titles and roles), and one line each of *wants*,
   *fears* and *secret*. **Suggest** fills a role and random hooks, which you
   can edit. They become cast members, to flesh out later.
6. **What they want.** One starting goal per faction, picked from its
   sourcebook goal ideas or written by hand, with a first roll date.
7. **Review.** A summary of everything that will be created. **Build the city**
   writes it all in one transaction and opens the setting.

The wizard only adds. It can be started from a new setting, from the empty state
of a setting with no factions, or from Create Chronicle.

## 5. Tests

- `tools/setting-standalone-test.js`: the migration from a phase 6 database
  (a chronicle's data ends up on its new setting, nothing lost), settings CRUD,
  attach and detach, the chronicle compatibility routes, one setting shared by
  two chronicles (players from both), and permissions.
- `tools/setting-wizard-test.js`: the wizard build endpoint (validation, all of
  it created in one go, nothing on failure).
- A Playwright walk: New Setting from the main page, run the wizard, attach it
  while creating a chronicle, open it from the chronicle's Setting section, and
  edit the city and year.
- Every existing setting test still passes, unchanged where possible.
