# World timeline — plan, 2026-12-08

## What was asked

A timeline for each world of darkness: a record of major events (chronicles,
character and NPC deaths, faction activity and the like). Storytellers add
events; others are tracked automatically. The view is visual and
interactive: filter by line, zoom, scroll, and click an event to open its
encyclopedia entry. Chronicles move through time at their own pace, and when
a Storyteller advances days in a setting, the events that matter are shown.

## Decisions (asked and answered)

- **Events are entries.** An event a Storyteller adds is an encyclopedia
  entry of a new kind, *Event*, with a date. It gets the wiki's history,
  editors' proposals and approval for free. Automatic events open the entry
  about what they concern (the NPC, the chronicle, the faction), and offer
  to write one when there is none.
- **Players see public events.** Storytellers (approvers and owners) mark an
  event entry as hidden from players with the wiki's existing "hide the whole
  page" switch. Automatic events show to participants and editors only when
  what they concern has been revealed to some player (an NPC, a goal, a
  calendar event) or is public anyway (a chronicle, its sessions, a player
  character's death). Approvers and owners see everything.
- **On advancing days**, the Storyteller sees what happened *elsewhere* in
  the window: other settings' events and world-wide events. The setting's
  own events are already in its calendar and turn review.

## How it works

- **Dates** are in-game, proleptic Gregorian: `YYYY`, `YYYY-MM` or
  `YYYY-MM-DD` (a leading `-` for years before the common era). A year or a
  month spans that period; an event can also have an end date.
- **Lines** (rows): the world as a whole, then one per setting (its
  chronicles named under it); a chronicle with no setting gets its own.
  Each setting's "today" is marked on its row: chronicles keep their own
  pace.
- **Kinds** (filterable): events (entries), chronicles, sessions, deaths,
  faction moves (goals completed or failed), setting calendar events.
  Events that name a faction can be filtered by faction too.
- **Automatic events**, read from what the app already keeps:
  - a chronicle begins (its first session's in-game date, or its setting's
    start) and, once archived, ends (its last session);
  - sessions, from the in-game dates they covered;
  - deaths: a setting NPC set to *dead*, a character sheet marked dead.
    The date is the setting's in-game today when it happened (recorded by
    a database trigger, so every path counts); deaths from before this
    change have no date and are listed as undated;
  - faction goals completed or failed (their completion date);
  - one-off calendar events in a setting (repeating ones stay in the
    calendar).
- **Entries**: an Event entry carries `when: { date, end, sid }` (`sid` =
  the setting's line, or none for the world). Any entry can carry a
  `subject` (e.g. `cast:3:12`) tying it to what an automatic event concerns;
  the timeline opens that entry, and "Write an entry" starts one with the
  subject filled in.
- **The view** (`/worlds/:id/timeline`): a time axis that adapts from
  centuries to days; drag or scroll to move, wheel / pinch / buttons to zoom,
  arrow keys and +/− from the keyboard. Each event is a button; choosing one
  shows a card with its date, line and summary, and opens its entry in the
  encyclopedia beside the page. A list view gives the same events in date
  order (and is what a screen reader or a narrow phone gets first).
  Approvers add events; editors propose them.
- **Advancing days**: the turn review lists the world's events in the turn's
  window from other lines and the world line.

## As built

One PR: `feat/world-timeline`.

- Server: `server/timeline.js` builds the timeline per request (`build`)
  and the turn review's list (`elsewhere`); `GET /api/wiki/:wid/timeline`.
  Dates: `cleanDate`, `dateRange`, `dayNumber` in `server/wiki.js`. New
  entry kinds Event, Person and Place. `setting_cast.died_on` and
  `characters.died_on` are kept by triggers; `world_pages.subject` by the
  wiki's commit.
- Draft turns (create, open, change) carry `world_events` when the setting
  is in a world; the turn review shows them as "Elsewhere in the world".
- Client: `js/timeline-ui.js` (route `/worlds/:id/timeline`, a Timeline
  button on the world page). The encyclopedia editor gets a When section
  (shown for Events, or any entry with a date) and starts new entries from
  the timeline with the subject filled in; entries show their dates.
- Sessions are on the timeline but not in the turn review (they are the
  table's record, not the world's events).
- Tests: `tools/world-timeline-test.js`, `tools/world-timeline-ui-test.js`.
