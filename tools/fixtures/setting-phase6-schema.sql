CREATE TABLE characters (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER,
    name        TEXT NOT NULL,
    player      TEXT DEFAULT '',
    chronicle   TEXT DEFAULT '',
    concept     TEXT DEFAULT '',
    affiliation TEXT DEFAULT '',
    tradition   TEXT DEFAULT '',
    faction     TEXT DEFAULT '',
    essence     TEXT DEFAULT '',
    nature      TEXT DEFAULT '',
    demeanor    TEXT DEFAULT '',

    strength    INTEGER DEFAULT 1,
    dexterity   INTEGER DEFAULT 1,
    stamina     INTEGER DEFAULT 1,

    charisma      INTEGER DEFAULT 1,
    manipulation  INTEGER DEFAULT 1,
    appearance    INTEGER DEFAULT 1,

    perception    INTEGER DEFAULT 1,
    intelligence  INTEGER DEFAULT 1,
    wits          INTEGER DEFAULT 1,

    talents       TEXT DEFAULT '{}',
    skills        TEXT DEFAULT '{}',
    knowledges    TEXT DEFAULT '{}',

    backgrounds   TEXT DEFAULT '{}',

    spheres       TEXT DEFAULT '{}',
    affinity_sphere TEXT DEFAULT '',
    affinity_sphere_2 TEXT DEFAULT '',

    arete         INTEGER DEFAULT 1,
    willpower     INTEGER DEFAULT 5,
    quintessence  INTEGER DEFAULT 0,
    paradox       INTEGER DEFAULT 0,

    paradigm      TEXT DEFAULT '',
    practice      TEXT DEFAULT '',
    instruments   TEXT DEFAULT '[]',

    freebie_spent TEXT DEFAULT '{}',
    merits        TEXT DEFAULT '{}',
    flaws         TEXT DEFAULT '{}',
    specialties   TEXT DEFAULT '{}',

    description   TEXT DEFAULT '',
    notes         TEXT DEFAULT '',

    attr_priority   TEXT DEFAULT '[]',
    ability_priority TEXT DEFAULT '[]',

    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  , customArchetypes TEXT DEFAULT '[]', custom_ability_names TEXT DEFAULT '{}', is_draft INTEGER NOT NULL DEFAULT 0, health_track TEXT DEFAULT '[]', willpower_spent INTEGER NOT NULL DEFAULT 0, health_dead INTEGER NOT NULL DEFAULT 0, merit_labels TEXT DEFAULT '{}', resonance TEXT DEFAULT '[]', rotes TEXT DEFAULT '[]', chronicle_id INTEGER REFERENCES chronicles(id) ON DELETE SET NULL, xp_earned INTEGER DEFAULT 0, xp_log TEXT DEFAULT '[]', allow_bg_xp INTEGER DEFAULT 1, creation_baselines TEXT DEFAULT NULL, wonders TEXT DEFAULT '[]', focus_mode TEXT NOT NULL DEFAULT 'core', tenets TEXT DEFAULT '{}', paradigm_preset TEXT DEFAULT '', practice_ratings TEXT DEFAULT '{}', practice_specialties TEXT DEFAULT '{}', age TEXT DEFAULT '', gender TEXT DEFAULT '', hair TEXT DEFAULT '', eyes TEXT DEFAULT '', height TEXT DEFAULT '', weight TEXT DEFAULT '', ethnicity TEXT DEFAULT '', gear TEXT DEFAULT '[]', weapons TEXT DEFAULT '[]', character_type TEXT DEFAULT 'awakened', virtues TEXT DEFAULT '{}', humanity INTEGER DEFAULT 0, numina TEXT DEFAULT '{}', numina_style TEXT DEFAULT '', numina_secondary TEXT DEFAULT '', casting_attribute TEXT DEFAULT '', affinity_path TEXT DEFAULT '', rituals TEXT DEFAULT '[]', artifacts TEXT DEFAULT '[]', nephandi_origin TEXT DEFAULT '', nephandi_prior_affiliation TEXT DEFAULT '', nephandi_prior_faction TEXT DEFAULT '', pact_rating INTEGER DEFAULT 0, build_mode TEXT DEFAULT '', build_freebies INTEGER DEFAULT 1, is_npc INTEGER NOT NULL DEFAULT 0, last_viewed_at DATETIME, pronouns TEXT DEFAULT '', motivation TEXT DEFAULT '');

CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
  , default_focus_mode TEXT NOT NULL DEFAULT 'core', nephandi_ack INTEGER NOT NULL DEFAULT 0, last_login DATETIME, login_count INTEGER NOT NULL DEFAULT 0, timezone TEXT DEFAULT 'UTC', wizard_enabled INTEGER NOT NULL DEFAULT 1, discord_id TEXT, discord_username TEXT, discord_avatar TEXT, discord_linked_at DATETIME, has_password INTEGER NOT NULL DEFAULT 1);

CREATE TABLE sessions (
    sid     TEXT PRIMARY KEY,
    sess    TEXT NOT NULL,
    expired TEXT NOT NULL
  );

CREATE TABLE share_tokens (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    token        TEXT NOT NULL UNIQUE,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE character_likes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(character_id, user_id)
  );

CREATE TABLE rotes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    chapter         TEXT NOT NULL,
    page            INTEGER NOT NULL,
    source          TEXT NOT NULL DEFAULT '',
    source_book     TEXT NOT NULL DEFAULT '',
    faction         TEXT NOT NULL DEFAULT '',
    spheres_raw     TEXT NOT NULL DEFAULT '',
    spheres_parsed  TEXT NOT NULL DEFAULT '[]',
    sphere_minimums TEXT NOT NULL DEFAULT '{}',
    description     TEXT NOT NULL DEFAULT ''
  , seed_key TEXT, truncated INTEGER NOT NULL DEFAULT 0);

CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE daily_visits (
    day     TEXT    NOT NULL,
    user_id INTEGER NOT NULL,
    role    TEXT    NOT NULL DEFAULT 'user',
    PRIMARY KEY (day, user_id)
  );

CREATE TABLE chronicles (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    name         TEXT NOT NULL,
    setting      TEXT DEFAULT '',
    year         TEXT DEFAULT '',
    themes       TEXT DEFAULT '',
    notes        TEXT DEFAULT '',
    next_session TEXT DEFAULT '',
    join_code    TEXT NOT NULL UNIQUE,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  , is_active INTEGER NOT NULL DEFAULT 1, allow_bg_xp INTEGER DEFAULT 0, rules TEXT DEFAULT '{}', calendar_now TEXT NOT NULL DEFAULT '', calendar_start TEXT NOT NULL DEFAULT '', calendar_rules TEXT NOT NULL DEFAULT '{}', setting_options TEXT NOT NULL DEFAULT '{}');

CREATE TABLE chronicle_notes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT 'Untitled Note',
    body         TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE chronicle_note_shares (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id      INTEGER NOT NULL REFERENCES chronicle_notes(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    seen_at      DATETIME,
    UNIQUE(note_id, character_id)
  );

CREATE TABLE chronicle_sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    number       INTEGER NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    recap        TEXT NOT NULL DEFAULT '',
    started_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at     DATETIME, ingame_start TEXT NOT NULL DEFAULT '', ingame_end TEXT NOT NULL DEFAULT '',
    UNIQUE(chronicle_id, number)
  );

CREATE TABLE session_notes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id       INTEGER NOT NULL REFERENCES chronicle_sessions(id) ON DELETE CASCADE,
    kind             TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','handout','scene')),
    title            TEXT NOT NULL DEFAULT '',
    body             TEXT NOT NULL DEFAULT '',
    chronicle_note_id INTEGER REFERENCES chronicle_notes(id) ON DELETE SET NULL,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE session_rolls (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id   INTEGER NOT NULL REFERENCES chronicle_sessions(id) ON DELETE CASCADE,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    source       TEXT NOT NULL DEFAULT 'web',
    label        TEXT NOT NULL DEFAULT '',
    roller_name  TEXT NOT NULL DEFAULT '',
    pool         TEXT NOT NULL DEFAULT '{}',
    pool_size    INTEGER NOT NULL DEFAULT 0,
    difficulty   INTEGER NOT NULL DEFAULT 6,
    specialty    INTEGER NOT NULL DEFAULT 0,
    willpower    INTEGER NOT NULL DEFAULT 0,
    threshold    INTEGER NOT NULL DEFAULT 0,
    hidden       INTEGER NOT NULL DEFAULT 0,
    dice         TEXT NOT NULL DEFAULT '[]',
    successes    INTEGER NOT NULL DEFAULT 0,
    ones         INTEGER NOT NULL DEFAULT 0,
    outcome      TEXT NOT NULL DEFAULT 'failure',
    wp_spent     INTEGER NOT NULL DEFAULT 0,
    voided       INTEGER NOT NULL DEFAULT 0,
    void_reason  TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE password_reset_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    token      TEXT NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0
  );

CREATE TABLE pending_edits (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id   INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    chronicle_id   INTEGER REFERENCES chronicles(id) ON DELETE CASCADE,
    user_id        INTEGER NOT NULL,
    char_snapshot  TEXT NOT NULL,
    diff_summary   TEXT NOT NULL DEFAULT '[]',
    reason         TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'pending',
    submitted_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_at    DATETIME,
    reviewer_id    INTEGER,
    reviewer_note  TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE custom_merits_flaws (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK(kind IN ('merit','flaw')),
    name        TEXT NOT NULL,
    cost        TEXT NOT NULL DEFAULT '1',
    category    TEXT NOT NULL DEFAULT 'Social',
    description TEXT NOT NULL DEFAULT '',
    repeatable  INTEGER NOT NULL DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE custom_rotes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    spheres     TEXT NOT NULL DEFAULT '{}',
    description TEXT NOT NULL DEFAULT '',
    source      TEXT NOT NULL DEFAULT '',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE custom_backgrounds (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_dots    INTEGER NOT NULL DEFAULT 5,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE custom_wonders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    level       INTEGER NOT NULL DEFAULT 1,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE chronicle_custom_merits_flaws (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK(kind IN ('merit','flaw')),
    name         TEXT NOT NULL,
    cost         TEXT NOT NULL DEFAULT '1',
    category     TEXT NOT NULL DEFAULT 'Social',
    description  TEXT NOT NULL DEFAULT '',
    repeatable   INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE chronicle_custom_rotes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    spheres      TEXT NOT NULL DEFAULT '{}',
    description  TEXT NOT NULL DEFAULT '',
    source       TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE chronicle_custom_backgrounds (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    max_dots     INTEGER NOT NULL DEFAULT 5,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE chronicle_custom_wonders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    level        INTEGER NOT NULL DEFAULT 1,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE wizard_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    text       TEXT    NOT NULL,
    enabled    INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  , category TEXT NOT NULL DEFAULT 'general');

CREATE TABLE setting_factions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id   INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    line           TEXT NOT NULL DEFAULT 'mortal',
    kind           TEXT NOT NULL DEFAULT '',
    template_id    TEXT NOT NULL DEFAULT '',
    parent_id      INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    tier           INTEGER NOT NULL DEFAULT 1,
    assets         TEXT NOT NULL DEFAULT '{}',
    methods        TEXT NOT NULL DEFAULT '{}',
    stability      INTEGER NOT NULL DEFAULT 5,
    exposure       INTEGER NOT NULL DEFAULT 0,
    pc_standing    INTEGER NOT NULL DEFAULT 0,
    leader_cast_id INTEGER,
    description    TEXT NOT NULL DEFAULT '',
    public_text    TEXT NOT NULL DEFAULT '',
    notes          TEXT NOT NULL DEFAULT '',
    archived       INTEGER NOT NULL DEFAULT 0,
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_cast (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
    name         TEXT NOT NULL,
    line         TEXT NOT NULL DEFAULT 'mortal',
    role         TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'active',
    disposition  INTEGER NOT NULL DEFAULT 0,
    stats        TEXT NOT NULL DEFAULT '',
    public_text  TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_relations (
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    faction_a    INTEGER NOT NULL REFERENCES setting_factions(id) ON DELETE CASCADE,
    faction_b    INTEGER NOT NULL REFERENCES setting_factions(id) ON DELETE CASCADE,
    value        INTEGER NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (faction_a, faction_b),
    CHECK (faction_a < faction_b)
  );

CREATE TABLE setting_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    end_date     TEXT NOT NULL DEFAULT '',
    repeat       TEXT NOT NULL DEFAULT 'none' CHECK (repeat IN ('none','monthly','yearly')),
    kind         TEXT NOT NULL DEFAULT 'event',
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    public_text  TEXT NOT NULL DEFAULT '',
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_goals (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id      INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    faction_id        INTEGER NOT NULL REFERENCES setting_factions(id) ON DELETE CASCADE,
    title             TEXT NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    public_text       TEXT NOT NULL DEFAULT '',
    kind              TEXT NOT NULL DEFAULT 'standard',
    scope             TEXT NOT NULL DEFAULT 'minor',
    target            INTEGER NOT NULL DEFAULT 5,
    progress          INTEGER NOT NULL DEFAULT 0,
    asset             TEXT NOT NULL DEFAULT 'influence',
    method            TEXT NOT NULL DEFAULT 'politics',
    difficulty_mod    INTEGER NOT NULL DEFAULT 0,
    cadence_days      INTEGER NOT NULL DEFAULT 7,
    next_roll         TEXT NOT NULL DEFAULT '',
    deadline          TEXT NOT NULL DEFAULT '',
    status            TEXT NOT NULL DEFAULT 'active',
    all_or_nothing    INTEGER NOT NULL DEFAULT 0,
    target_faction_id INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    leverage          TEXT NOT NULL DEFAULT '[]',
    participants      TEXT NOT NULL DEFAULT '[]',
    on_complete       TEXT NOT NULL DEFAULT '',
    on_fail           TEXT NOT NULL DEFAULT '',
    completed_on      TEXT NOT NULL DEFAULT '',
    created_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at        DATETIME DEFAULT CURRENT_TIMESTAMP
  , target_place_id INTEGER REFERENCES setting_places(id) ON DELETE SET NULL);

CREATE TABLE setting_turns (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    from_date    TEXT NOT NULL,
    to_date      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','committed','undone')),
    params       TEXT NOT NULL DEFAULT '{}',
    results      TEXT NOT NULL DEFAULT '{}',
    snapshot     TEXT NOT NULL DEFAULT '{}',
    report       TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    committed_at DATETIME
  , public_note TEXT NOT NULL DEFAULT '');

CREATE TABLE setting_rolls (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    turn_id      INTEGER NOT NULL REFERENCES setting_turns(id) ON DELETE CASCADE,
    goal_id      INTEGER REFERENCES setting_goals(id) ON DELETE SET NULL,
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    date         TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'roll',
    pool         INTEGER NOT NULL DEFAULT 0,
    difficulty   INTEGER NOT NULL DEFAULT 6,
    dice         TEXT NOT NULL DEFAULT '[]',
    successes    INTEGER NOT NULL DEFAULT 0,
    outcome      TEXT NOT NULL DEFAULT '',
    detail       TEXT NOT NULL DEFAULT '{}',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_table_entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    table_key    TEXT NOT NULL,
    line         TEXT NOT NULL DEFAULT 'any',
    text         TEXT NOT NULL,
    weight       INTEGER NOT NULL DEFAULT 2,
    methods      TEXT NOT NULL DEFAULT '[]',
    level        INTEGER NOT NULL DEFAULT 0,
    effects      TEXT NOT NULL DEFAULT '[]',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_reveals (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event','place')),
    entity_id    INTEGER NOT NULL,
    character_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
    stage        INTEGER NOT NULL DEFAULT 1,
    revealed_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE character_ties (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    background   TEXT NOT NULL,
    dots         INTEGER NOT NULL DEFAULT 1,
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    cast_id      INTEGER REFERENCES setting_cast(id) ON DELETE SET NULL,
    note         TEXT NOT NULL DEFAULT '',
    threatened   INTEGER NOT NULL DEFAULT 0,
    threat_note  TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  , place_id INTEGER REFERENCES setting_places(id) ON DELETE SET NULL);

CREATE TABLE pc_projects (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id   INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    character_id   INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    title          TEXT NOT NULL,
    kind           TEXT NOT NULL DEFAULT 'custom',
    description    TEXT NOT NULL DEFAULT '',
    traits         TEXT NOT NULL DEFAULT '[]',
    difficulty     INTEGER NOT NULL DEFAULT 6,
    target         INTEGER NOT NULL DEFAULT 10,
    progress       INTEGER NOT NULL DEFAULT 0,
    all_or_nothing INTEGER NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'active',
    st_note        TEXT NOT NULL DEFAULT '',
    created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE downtime_actions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL,
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    goal_id      INTEGER REFERENCES setting_goals(id) ON DELETE SET NULL,
    tie_id       INTEGER REFERENCES character_ties(id) ON DELETE SET NULL,
    project_id   INTEGER REFERENCES pc_projects(id) ON DELETE SET NULL,
    traits       TEXT NOT NULL DEFAULT '[]',
    difficulty   INTEGER NOT NULL DEFAULT 6,
    note         TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','resolved','rejected')),
    turn_id      INTEGER REFERENCES setting_turns(id) ON DELETE SET NULL,
    result       TEXT NOT NULL DEFAULT '{}',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE setting_places (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id  INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    line          TEXT NOT NULL DEFAULT 'mortal',
    kind          TEXT NOT NULL DEFAULT '',
    rating        INTEGER NOT NULL DEFAULT 1,
    asset         TEXT NOT NULL DEFAULT '',
    controller_id INTEGER REFERENCES setting_factions(id) ON DELETE SET NULL,
    contested     TEXT NOT NULL DEFAULT '[]',
    description   TEXT NOT NULL DEFAULT '',
    public_text   TEXT NOT NULL DEFAULT '',
    notes         TEXT NOT NULL DEFAULT '',
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE UNIQUE INDEX idx_rotes_seed_key ON rotes(seed_key);

CREATE UNIQUE INDEX idx_one_active_session
    ON chronicle_sessions(chronicle_id) WHERE status = 'active';

CREATE INDEX idx_session_rolls_session ON session_rolls(session_id, id);

CREATE INDEX idx_cmf_user ON custom_merits_flaws(user_id);

CREATE INDEX idx_cr_user ON custom_rotes(user_id);

CREATE INDEX idx_cbg_user ON custom_backgrounds(user_id);

CREATE INDEX idx_cw_user ON custom_wonders(user_id);

CREATE INDEX idx_ccmf_chron ON chronicle_custom_merits_flaws(chronicle_id);

CREATE INDEX idx_ccr_chron ON chronicle_custom_rotes(chronicle_id);

CREATE INDEX idx_ccbg_chron ON chronicle_custom_backgrounds(chronicle_id);

CREATE INDEX idx_ccw_chron ON chronicle_custom_wonders(chronicle_id);

CREATE UNIQUE INDEX idx_users_discord_id ON users(discord_id) WHERE discord_id IS NOT NULL;

CREATE INDEX idx_setting_factions_chronicle ON setting_factions(chronicle_id);

CREATE INDEX idx_setting_cast_chronicle ON setting_cast(chronicle_id);

CREATE INDEX idx_setting_relations_chronicle ON setting_relations(chronicle_id);

CREATE INDEX idx_setting_events_chronicle ON setting_events(chronicle_id, date);

CREATE INDEX idx_setting_goals_chronicle ON setting_goals(chronicle_id);

CREATE UNIQUE INDEX idx_one_draft_turn ON setting_turns(chronicle_id) WHERE status = 'draft';

CREATE INDEX idx_setting_rolls_goal ON setting_rolls(goal_id, date);

CREATE INDEX idx_setting_table_entries_chronicle ON setting_table_entries(chronicle_id);

CREATE UNIQUE INDEX idx_setting_reveal_one ON setting_reveals(entity_kind, entity_id, IFNULL(character_id, 0));

CREATE INDEX idx_setting_reveals_chronicle ON setting_reveals(chronicle_id);

CREATE INDEX idx_character_ties_chronicle ON character_ties(chronicle_id);

CREATE INDEX idx_pc_projects_chronicle ON pc_projects(chronicle_id);

CREATE INDEX idx_downtime_actions_chronicle ON downtime_actions(chronicle_id, status);

CREATE INDEX idx_setting_places_chronicle ON setting_places(chronicle_id);

CREATE TRIGGER update_characters_updated_at
    AFTER UPDATE ON characters
    FOR EACH ROW
    BEGIN
      UPDATE characters SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;

CREATE TRIGGER update_chronicles_updated_at
    AFTER UPDATE ON chronicles
    FOR EACH ROW
    BEGIN
      UPDATE chronicles SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;

CREATE TRIGGER update_chronicle_notes_updated_at
    AFTER UPDATE ON chronicle_notes
    FOR EACH ROW
    BEGIN
      UPDATE chronicle_notes SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;
