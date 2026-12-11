# Stories, chapters and scenes — plan, 2026-12-10

## What was asked

Keep a chronicle's setting as its **Primary Setting**, and add the story
structure M20 describes under "Turns, Scenes, and Stories" (core p. 384):
a chronicle is made of **stories**, individual or grouped into **story
arcs**; a story is made of **chapters**; a chapter is a series of related
**scenes**; a scene takes place somewhere, with NPCs and the like. A story
can move between settings.

From the book (paraphrased): a *scene* is one self-contained sequence of
events, minutes to hours; a *chapter* is a series of related scenes with a
beginning, middle and end, usually one game session plus some downtime; a
*story* is a series of chapters rising to a climax; a *story arc* is a set
of stories sharing a theme, object, character or situation; the
*chronicle* is the whole saga of one cast. *Downtime* lies between.

## Decisions (asked and answered)

- **Chapters and sessions.** Chapters are sketched ahead and changed on the
  fly. A chapter is meant to last one session, but an unfinished chapter
  carries into the next. So a session plays a chapter (usually one; a
  chapter can span sessions).
- **A Chapter Outline editor**, visual like the setting's Web map: scenes
  as cards, linked to each other, with **branches and decision points**,
  and a **time component** so the Storyteller spreads scenes over the
  chapter's in-game time.
- **Settings cascade.** A story, a chapter and a scene can each have a
  setting; each level starts with its parent's (the story with the
  chronicle's Primary Setting) and can be changed.
- **Players see what's been played:** arc, story and chapter titles and
  each played scene with its players' summary. Planned scenes, Storyteller
  notes and future chapters stay hidden.
- **Existing sessions** are wrapped in a first story per chronicle, one
  chapter per past session.

## The model

- `story_arcs` (chronicle, title, summary, notes, status, order)
- `stories` (chronicle, arc or none, title, summary for players, notes,
  setting or none = the chronicle's primary, status: planned / running /
  finished, order)
- `chapters` (story, title, summary, notes, setting or none = the story's,
  status: sketch / ready / playing / played, start date, order)
- `chapter_sessions` (chapter, session): which sessions played a chapter
- `scenes` (chapter, title, kind: scene / decision / downtime, status:
  sketch / planned / played / skipped, setting or none = the chapter's,
  place, NPCs, threads, players' summary, Storyteller notes, in-game date
  and time, length, map position, order)
- `scene_links` (from scene, to scene, label): the outline's arrows; a
  decision's arrows are its branches, labelled with the choice.

Effective setting: scene → chapter → story → chronicle's primary setting,
the first one set. A scene's place and NPCs come from its effective
setting.

## Phases (one PR each, against main)

1. **Structure.** Tables, the first-story migration, the API, and a
   Stories page for each chronicle (`/chronicles/:id/stories`): arcs and
   stories, a story's chapters, a chapter's scenes as a list with a scene
   editor (place, NPCs, threads, date and time, players' summary,
   Storyteller notes, setting). Starting a session asks which chapter it
   plays (the one in progress, the next one, or a new one); ending it can
   leave the chapter open to continue. Players get a read-only story so far.
2. **Chapter Outline editor.** A map of the chapter's scenes: drag cards,
   draw arrows, decision points with labelled branches, and a time ruler
   along the top so a scene's position is its in-game time (unscheduled
   scenes wait in a tray). Zoom and pan like the Web; a list on phones.
3. **At the table and on the timeline.** The session screen shows the
   chapter outline with the current scene; marking a scene played brings
   its place and NPCs into play, and choosing a branch follows it. Scene
   summaries feed the session journal. Stories and played scenes go on the
   world timeline.

## As built

**Phase 1** (`feat/stories`):
- Tables in `server/db.js`; the first-story migration runs once per
  chronicle (`chronicles.stories_ready`). A chronicle with no stories gets
  a first story and chapter when its first session starts.
- `server/stories.js` (the tree, the players' tree, checks, which chapter
  a session plays) and `server/routes/stories.js` under
  `/api/chronicles/:id/` (`stories`, `arcs`, `chapters`, `scenes`,
  `links`, and `stories/setting/:sid` for the scene pickers). Settings a
  chronicle's stories may use: its primary setting, its world's settings,
  and any the Storyteller may open.
- Sessions: `POST /sessions` takes `chapter_id` or `new_chapter`;
  otherwise the chapter in progress, else the next waiting, else a new one.
  `POST /sessions/:sid/end` takes `chapter_finished: false` to carry the
  chapter on. Session replies carry `chapter`.
- Client: `js/stories-ui.js`; a Stories block on the chronicle page; the
  session card's "Plays" choice; the session screen names its chapter; End
  session asks whether the chapter is finished.
- Links between scenes are managed in the scene form for now; the outline
  editor (phase 2) draws them.
- Tests: `tools/stories-test.js`, `tools/stories-ui-test.js`.

**Phase 2** (`feat/chapter-outline`):
- `js/chapter-outline.js` extends `Stories`. The chapter page has an
  Outline / List switch (remembered in `localStorage.chapterView`); phones
  (under 760px) always get the list.
- Time runs left to right at 2px a minute (zoomable): day 0 is the
  chapter's start date, else its earliest scene's date, else the setting's
  current date; with none, the outline asks for the chapter's start.
  `scenes.y` is the card's height on the map; cards never placed by hand
  take the first free lane. A scene's length shows as a bar under its card.
- Dragging a card sideways sets `at_date`/`at_time` (15-minute snap);
  dropping it on the tray clears them. Tray scenes are dragged onto the
  map to give them a time. Undo covers moves.
- Links are drawn from a card's handle; from a decision point, the link
  asks for its branch label. The side panel edits a scene's status, adds
  the next scene just after it, takes it out of time or deletes it; for a
  link, relabels or removes it.
- Keyboard: Tab to a card, Enter selects, arrows move it (15 minutes,
  Shift an hour; up and down a lane), Delete deletes, Ctrl+Z undoes.
- Tests: `tools/chapter-outline-ui-test.js`.

**Phase 3** (`feat/stories-table`):
- `scenes.session_id` (the session a scene was played in),
  `scene_links.chosen` (a branch taken) and `chronicle_sessions.scene_id`
  (the scene being played).
- `POST /api/chronicles/:id/sessions/:sid/play { scene_id, link_id? }`
  (`Stories.playScene`): the scene becomes current and played; a link
  followed is marked taken and its source played; a scene marker goes in
  the notes; the scene's place, NPCs and threads come into play through
  session prep, only when the scene is in the chronicle's own setting; a
  session with no in-game start takes the scene's date. A scene of another
  chapter brings that chapter into the session.
- `js/session-story-ui.js`: the session screen's Chapter section (scenes in
  time order, the one now playing, "What next?" with a decision point's
  branches by label), "＋ From the scenes played" on the recap, and End
  session offering to write an empty recap from the scenes played.
- The outline draws taken links in green.
- World timeline: `story` events span a story's dates (for everyone once
  something is played, spanning what was played; approvers also see
  stories to come, marked Storytellers only) and `scene` events for played
  scenes with a date, with their players' text. Events carry the chronicle
  and story so the card opens them. The advance-day review leaves single
  scenes out, like sessions.
- Tests: `tools/stories-table-test.js`, `tools/stories-table-ui-test.js`.
