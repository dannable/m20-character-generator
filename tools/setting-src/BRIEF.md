# Brief for sourcebook ingestion agents (Living Setting feature)

Read /opt/M20/SETTING-PLAN-2026-12-01.md first (sections 2-6) for the feature being built:
a chronicle "living setting" where factions from World of Darkness game lines pursue goals as
M20 extended actions, rolled on a calendar by the Storyteller, with consequence tables.

The books are pre-extracted to text in /opt/M20/sources-txt/<book name>.txt (page breaks are \f
form feeds; printed page numbers usually appear near them). Use grep -n / sed -n ranges; do not
try to read whole books at once. Do not re-run pdftotext.

## Faction stat model (decided)
Pool = Asset + Method (+ NPC leverage), capped at Tier x 3. Tier 1-5 = overall scale
(1 = a gang/a single coterie or pack, 3 = a city-level power, 5 = a global power's full local
presence).
Assets (1-5, what the faction HAS): might (muscle, combat power, numbers), wealth (money,
property, supply), influence (hold over mortal institutions), intel (spies, secrets,
surveillance), mystique (supernatural power: Spheres, Disciplines, Gifts, rites).
Methods (0-5, HOW it acts): force, intrigue, politics, commerce, ritual, stealth.
Each faction also has Stability 0-10 (cohesion) and Exposure 0-10 (the game line's
"secrecy" pressure: Paradox/Consensus, Masquerade, Veil/Delirium...).

Consequence effect vocabulary (use these keys in "effects"):
stability(+/-n), exposure(+/-n), asset(name,+/-n), relation(target,+/-n) where target may be
"pcs", cast(role,status) with status compromised|dead|missing|defects, goal_progress(+/-n),
spawn_goal(short title), place_control(place kind), tie_threat, calendar_event(+days,title),
rumour(text).

## Output
Write ONE JSON file: /opt/M20/tools/setting-src/<your-slice>.json with this shape (omit empty
keys; arrays may be long — be thorough, this seeds the app's data):

{
  "slice": "<your-slice>", "line": "mage|vampire|werewolf|hunter|mortal",
  "sources": [{"book": "...", "notes": "which chapters/pages you used"}],
  "exposure": {"name": "...", "summary": "...", "rises_when": ["..."],
               "escalation": [{"level": "low|mid|high|max", "what_happens": "..."}], "page": "..."},
  "factions": [{
     "id": "kebab-id", "name": "...", "kind": "sect|tradition|convention|tribe|clan|bloodline|
       camp|org|cell|division|...", "parent": "id or null",
     "summary": "2-4 sentences, paraphrased",
     "local_presence": "what this faction looks like inside ONE city (who, how many, where)",
     "leader_titles": ["..."], "roles": [{"title": "...", "what": "..."}],
     "tier_range": [min, max],
     "assets": {"might":n,"wealth":n,"influence":n,"intel":n,"mystique":n},
     "methods": {"force":n,"intrigue":n,"politics":n,"commerce":n,"ritual":n,"stealth":n},
     "stat_rationale": "one line: why these numbers, citing the book's depiction",
     "goal_ideas": [{"title": "...", "scope": "minor|significant|major|grand|epochal",
                     "asset": "...", "method": "...", "description": "1-2 sentences"}],
     "allies": ["ids/names"], "enemies": ["ids/names"],
     "signature_consequences": [{"table": "botch|complication|windfall|triumph|setback|schism",
                     "text": "...", "effects": ["..."]}],
     "page": "book p. N"
  }],
  "place_types": [{"id": "...", "name": "...", "summary": "...", "page": "..."}],
  "consequences": {"botch": [...], "complication": [...], "windfall": [...], "triumph": [...],
                   "setback": [...], "schism": [...]},
     // each entry: {"text": "...", "methods": ["force", ...] or [], "effects": [...], "page": "..."}
  "rules": [{"topic": "...", "summary": "precise mechanics: pools, difficulties, successes,
            timeframes", "page": "..."}],
  "background_ties": [{"background": "...", "points_at": "what a dot represents",
            "setting_use": "how it could tie to a faction/NPC/place, gather info or be endangered",
            "page": "..."}],
  "downtime_actions": [{"name": "...", "pool": "Attribute + Ability etc.", "difficulty": "...",
            "target": "successes / interval", "all_or_nothing": true|false,
            "summary": "...", "page": "..."}],
  "calendar": [{"what": "festival/moon/holy day/recurring event", "when": "...",
            "relevance": "...", "page": "..."}],
  "open_questions": ["things the Storyteller should decide"]
}

## Rules for the content
- PARAPHRASE. No verbatim passages; quotes of at most ~12 words, only where a term of art needs it.
- Cite pages as printed book pages ("V20 p. 123") wherever you can find them.
- Ground stats and consequences in what the books actually depict; flag inventions in "open_questions".
- Mechanics in "rules" must be accurate to the text (pools, difficulties, timeframes). These
  matter most: extended and teamwork actions, Backgrounds that point at people/institutions
  (Allies, Contacts, Influence, Retainers, Herd, Status, Kinfolk, Mentor, Spies...), and anything
  that is effectively a downtime project (crafting Wonders/fetishes/talens, ghouling, creating
  childer, building Influence, rites, research).
- When done, reply with a SHORT summary (under 200 words): counts of factions/entries, the most
  useful mechanics found, and anything surprising or missing. Do not paste the JSON back.
