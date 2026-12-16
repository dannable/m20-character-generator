const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'characters.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── Characters table ─────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS characters (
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
  );

  CREATE TRIGGER IF NOT EXISTS update_characters_updated_at
    AFTER UPDATE ON characters
    FOR EACH ROW
    BEGIN
      UPDATE characters SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;
`);

// ── Users table ──────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── Sessions table ───────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    sid     TEXT PRIMARY KEY,
    sess    TEXT NOT NULL,
    expired TEXT NOT NULL
  );
`);

// ── Share tokens table ────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS share_tokens (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    token        TEXT NOT NULL UNIQUE,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── Character likes table ─────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS character_likes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(character_id, user_id)
  );
`);

// ── Rotes table ──────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS rotes (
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
  );
`);

// ── Rotes seed sync (non-destructive) ─────────────────────────────────────────
// Characters store their rotes as { id, name, spheres_raw } (app.js addRote), so the
// rotes table must never be dropped and re-created: ids would shift. Instead every
// seed record carries a stable seed_key (written by tools/clean_rotes.py) and rows
// are matched by it and updated in place; new seed records are inserted; rows not
// in the seed are kept. The sync only runs when the sha256 of rotes-seed.json
// differs from the one stored in app_meta, so ordinary start-ups do no work.
const crypto = require('crypto');
const rotesDataPath = path.join(__dirname, 'rotes-seed.json');

// Additive schema upgrades for older installs (the former DROP TABLE path is gone)
try { db.exec(`ALTER TABLE rotes ADD COLUMN source_book TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE rotes ADD COLUMN faction TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE rotes ADD COLUMN seed_key TEXT`); } catch {}
try { db.exec(`ALTER TABLE rotes ADD COLUMN truncated INTEGER NOT NULL DEFAULT 0`); } catch {}
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_rotes_seed_key ON rotes(seed_key)`);
db.exec(`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

// ── Daily visits ─────────────────────────────────────────────────────────────
// One row per signed-in user per UTC day, written by the middleware in index.js.
// Drives the "active users" cards and chart on the admin overview. Rows are tiny
// and never pruned (≈ a few hundred per month).
db.exec(`
  CREATE TABLE IF NOT EXISTS daily_visits (
    day     TEXT    NOT NULL,
    user_id INTEGER NOT NULL,
    role    TEXT    NOT NULL DEFAULT 'user',
    PRIMARY KEY (day, user_id)
  )
`);
db.prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('visits_since', date('now'))`).run();

// Must match seed_key() in tools/clean_rotes.py: sha1("name|page|source[|n]")[:16]
function roteSeedKey(name, page, source, n = 0) {
  const base = `${name}|${page}|${source}` + (n ? `|${n}` : '');
  return crypto.createHash('sha1').update(base, 'utf8').digest('hex').slice(0, 16);
}

function syncRotesFromSeed() {
  if (!fs.existsSync(rotesDataPath)) return;
  const seedText = fs.readFileSync(rotesDataPath, 'utf8');
  const seedHash = crypto.createHash('sha256').update(seedText).digest('hex');
  const stored = db.prepare(`SELECT value FROM app_meta WHERE key = 'rotes_seed_hash'`).get();
  if (stored && stored.value === seedHash) return;

  const seed = JSON.parse(seedText);
  const asJson = v => (typeof v === 'string' ? v : JSON.stringify(v));
  const toRow = r => ({
    name: r.name, chapter: r.chapter, page: r.page,
    source: r.source || '', source_book: r.source_book || '', faction: r.faction || '',
    spheres_raw: r.spheres_raw || '',
    spheres_parsed:  r.spheres_parsed  == null ? '[]' : asJson(r.spheres_parsed),
    sphere_minimums: r.sphere_minimums == null ? '{}' : asJson(r.sphere_minimums),
    description: r.description || '',
    truncated: r.truncated ? 1 : 0,
    seed_key: r.seed_key || roteSeedKey(r.name, r.page, r.source || ''),
  });

  const backfill = db.prepare(`UPDATE rotes SET seed_key = ? WHERE id = ?`);
  const update = db.prepare(`
    UPDATE rotes SET name = @name, chapter = @chapter, page = @page, source = @source,
      source_book = @source_book, faction = @faction, spheres_raw = @spheres_raw,
      spheres_parsed = @spheres_parsed, sphere_minimums = @sphere_minimums,
      description = @description, truncated = @truncated
    WHERE seed_key = @seed_key`);
  const insert = db.prepare(`
    INSERT INTO rotes (name, chapter, page, source, source_book, faction, spheres_raw,
      spheres_parsed, sphere_minimums, description, truncated, seed_key)
    VALUES (@name, @chapter, @page, @source, @source_book, @faction, @spheres_raw,
      @spheres_parsed, @sphere_minimums, @description, @truncated, @seed_key)`);

  const stats = { backfilled: 0, updated: 0, inserted: 0, orphans: 0 };
  db.transaction(() => {
    // 1. Rows seeded before seed_key existed get their key from the same
    //    (name, page, source) formula the cleanup script applied to the raw seed,
    //    so a row and its cleaned seed record meet on the key even if the name changed.
    const taken = new Set(db.prepare(`SELECT seed_key FROM rotes WHERE seed_key IS NOT NULL`).all().map(r => r.seed_key));
    const seen = new Map();
    for (const row of db.prepare(`SELECT id, name, page, source FROM rotes WHERE seed_key IS NULL ORDER BY id`).all()) {
      const base = `${row.name}|${row.page}|${row.source}`;
      const n = seen.get(base) || 0; seen.set(base, n + 1);
      const key = roteSeedKey(row.name, row.page, row.source, n);
      if (taken.has(key)) continue;            // leave keyless rather than collide
      backfill.run(key, row.id); taken.add(key); stats.backfilled++;
    }
    // 2. Upsert by seed_key; ids never change
    for (const r of seed) {
      const row = toRow(r);
      if (taken.has(row.seed_key)) { update.run(row); stats.updated++; }
      else { insert.run(row); taken.add(row.seed_key); stats.inserted++; }
    }
    stats.orphans = db.prepare(`SELECT COUNT(*) AS c FROM rotes WHERE seed_key IS NULL`).get().c;
    db.prepare(`INSERT INTO app_meta (key, value) VALUES ('rotes_seed_hash', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(seedHash);
  })();
  console.log(`  ★ Rotes seed synced (${seed.length} records): ${stats.updated} updated, ` +
              `${stats.inserted} inserted, ${stats.backfilled} legacy rows keyed, ` +
              `${stats.orphans} rows not in seed kept`);
}
syncRotesFromSeed();

// ── Chronicles table ──────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS chronicles (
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
  );

  CREATE TRIGGER IF NOT EXISTS update_chronicles_updated_at
    AFTER UPDATE ON chronicles
    FOR EACH ROW
    BEGIN
      UPDATE chronicles SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;
`);

// ── Safe migrations for older installs ───────────────────────────────────────
['merits', 'flaws', 'specialties'].forEach(col => {
  try { db.exec(`ALTER TABLE characters ADD COLUMN ${col} TEXT DEFAULT '{}'`); } catch {}
});
try { db.exec(`ALTER TABLE characters ADD COLUMN user_id INTEGER`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN customArchetypes TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN custom_ability_names TEXT DEFAULT '{}'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN health_track TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN willpower_spent INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN health_dead INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN merit_labels TEXT DEFAULT '{}'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN resonance TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN rotes TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN chronicle_id INTEGER REFERENCES chronicles(id) ON DELETE SET NULL`); } catch {}

// ── Safe migration: is_active on chronicles ───────────────────────────────────
try { db.exec(`ALTER TABLE chronicles ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1`); } catch {}

// ── XP tracking ───────────────────────────────────────────────────────────────
try { db.exec(`ALTER TABLE characters ADD COLUMN xp_earned INTEGER DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN xp_log TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN allow_bg_xp INTEGER DEFAULT 1`); } catch {}
// Chronicle-level background XP toggle (ST controls whether members can spend XP on backgrounds)
try { db.exec(`ALTER TABLE chronicles ADD COLUMN allow_bg_xp INTEGER DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE chronicles ADD COLUMN rules TEXT DEFAULT '{}'`); } catch {}
// Snapshot of creation-time trait baselines; once saved, freebie costs are pinned
// to these values so XP spending never retroactively increases the freebie total.
try { db.exec(`ALTER TABLE characters ADD COLUMN creation_baselines TEXT DEFAULT NULL`); } catch {}
// Wonders: array of { level, name } objects for the multi-instance Wonder background
try { db.exec(`ALTER TABLE characters ADD COLUMN wonders TEXT DEFAULT '[]'`); } catch {}

// ── Prism of Focus (Charles Siegel, Storytellers Vault) ───────────────────────
// focus_mode: 'core' (M20 freeform Paradigm/Practice/Instruments, the default and
// what every pre-existing row becomes) or 'prism' (Tenets + rated Practices).
// The legacy paradigm / practice columns are still written in prism mode as a
// human-readable projection so sheets, exports and diffs keep working.
try { db.exec(`ALTER TABLE characters ADD COLUMN focus_mode TEXT NOT NULL DEFAULT 'core'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN affinity_sphere_2 TEXT DEFAULT ''`); } catch {}
// { metaphysical, personal, ascension, social_role?, epistemology?, openness?, afterlife? } → PRISM.TENETS ids
try { db.exec(`ALTER TABLE characters ADD COLUMN tenets TEXT DEFAULT '{}'`); } catch {}
// PRISM.PARADIGM_PRESETS id when the tenets were filled from a book paradigm, else ''
try { db.exec(`ALTER TABLE characters ADD COLUMN paradigm_preset TEXT DEFAULT ''`); } catch {}
// { practiceId: 0..5 } — keys are PRISM.PRACTICES ids
try { db.exec(`ALTER TABLE characters ADD COLUMN practice_ratings TEXT DEFAULT '{}'`); } catch {}
// { basePracticeId: specialtyId } — which PRISM.SPECIALTIES entry replaces which base practice
try { db.exec(`ALTER TABLE characters ADD COLUMN practice_specialties TEXT DEFAULT '{}'`); } catch {}
// Per-user default for the Step 0 picker when a chronicle does not force a mode
try { db.exec(`ALTER TABLE users ADD COLUMN default_focus_mode TEXT NOT NULL DEFAULT 'core'`); } catch {}

// Physical description fields
try { db.exec(`ALTER TABLE characters ADD COLUMN age TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN gender TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN hair TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN eyes TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN height TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN weight TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN ethnicity TEXT DEFAULT ''`); } catch {}

// Gear & combat: arrays of free-form item objects
try { db.exec(`ALTER TABLE characters ADD COLUMN gear TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN weapons TEXT DEFAULT '[]'`); } catch {}

// ── Character type & Mortal/Hunter-specific traits ───────────────────────────
// character_type: 'awakened' (Mage, default for all existing rows) | 'mortal' (Hunters Hunted)
// Future values may include 'vampire', 'werewolf', etc.
try { db.exec(`ALTER TABLE characters ADD COLUMN character_type TEXT DEFAULT 'awakened'`); } catch {}
// Virtues (mortal only): { conscience, self_control, courage } — auto-1 each
try { db.exec(`ALTER TABLE characters ADD COLUMN virtues TEXT DEFAULT '{}'`); } catch {}
// Humanity (mortal only): derived from Conscience + Self-Control, persisted for fast read
try { db.exec(`ALTER TABLE characters ADD COLUMN humanity INTEGER DEFAULT 0`); } catch {}
// Numina (mortal only): { pathId: rating } map — Hunters Hunted II psychic powers
try { db.exec(`ALTER TABLE characters ADD COLUMN numina TEXT DEFAULT '{}'`); } catch {}
// Sorcerer (M20 Sorcerer) — see server/sorcerer.js
try { db.exec(`ALTER TABLE characters ADD COLUMN numina_style TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN numina_secondary TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN casting_attribute TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN affinity_path TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN rituals TEXT DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN artifacts TEXT DEFAULT '[]'`); } catch {}

// ── Nephandi (M20 Book of the Fallen) — see server/nephandi.js ───────────────
// Nephandi are ordinary Awakened mages: character_type stays 'awakened' and the
// Fallen path is a fourth `affiliation` value, 'Nephandi', with the sect held in
// the existing `tradition` column. Only these four extras are needed.
// nephandi_origin: '' | 'barabbi' | 'caul_born' | 'widderslainte' (BotF pp. 55-58)
try { db.exec(`ALTER TABLE characters ADD COLUMN nephandi_origin TEXT DEFAULT ''`); } catch {}
// Barabbi only — the faction they Fell from, which still grants their affinity Sphere
try { db.exec(`ALTER TABLE characters ADD COLUMN nephandi_prior_affiliation TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN nephandi_prior_faction TEXT DEFAULT ''`); } catch {}
// Infernal Pact rating 0-10 (BotF p. 121, optional rule). Grants an equal number
// of freebie points, which may never be spent on Arete or Spheres.
try { db.exec(`ALTER TABLE characters ADD COLUMN pact_rating INTEGER DEFAULT 0`); } catch {}

// Nephandic content carries the book's own warnings, so it is shown only after
// the user acknowledges them once (0 = not yet acknowledged).
try { db.exec(`ALTER TABLE users ADD COLUMN nephandi_ack INTEGER NOT NULL DEFAULT 0`); } catch {}

// ── Free Build ────────────────────────────────────────────────────────────────
// A build mode, not a character type: a Free Build character is still awakened,
// mortal or sorcerer, and still carries an affiliation. What the mode changes is
// that no creation budget, cap or validation applies, and the sheet is priced in
// XP instead (see public/js/build-xp.js and server/freebuild.js).
//   build_mode      '' = built through the normal creator, 'free' = Free Build
//   build_freebies  1 = the 15 freebie points are in play, 0 = XP from the first dot
try { db.exec(`ALTER TABLE characters ADD COLUMN build_mode TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN build_freebies INTEGER DEFAULT 1`); } catch {}
// A Storyteller's own cast, owned by them and belonging to one chronicle.
// Set only by the server, and only for that chronicle's ST — see routes/characters.js.
try { db.exec(`ALTER TABLE characters ADD COLUMN is_npc INTEGER NOT NULL DEFAULT 0`); } catch {}
// NPC stat blocks (NPC-VAMPIRE-PLAN-2026-12-14, phase 2; see server/statblock.js):
//   statblock      JSON: the trait model of a character_type 'statblock' NPC
//   npc_template   1 = a Storyteller's reusable template (may hold ranges)
try { db.exec(`ALTER TABLE characters ADD COLUMN statblock TEXT`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN npc_template INTEGER NOT NULL DEFAULT 0`); } catch {}
// V20 vampires (phase 4; see server/vampire.js): the traits of a character_type 'vampire' row
try { db.exec(`ALTER TABLE characters ADD COLUMN vampire TEXT`); } catch {}

// ── Chronicle notes tables ────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_notes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT 'Untitled Note',
    body         TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TRIGGER IF NOT EXISTS update_chronicle_notes_updated_at
    AFTER UPDATE ON chronicle_notes
    FOR EACH ROW
    BEGIN
      UPDATE chronicle_notes SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;

  CREATE TABLE IF NOT EXISTS chronicle_note_shares (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id      INTEGER NOT NULL REFERENCES chronicle_notes(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    seen_at      DATETIME,
    UNIQUE(note_id, character_id)
  );
`);

// ── Chronicle sessions (session mode) ────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    number       INTEGER NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    recap        TEXT NOT NULL DEFAULT '',
    started_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at     DATETIME,
    UNIQUE(chronicle_id, number)
  );
  -- At most one active session per chronicle
  CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_session
    ON chronicle_sessions(chronicle_id) WHERE status = 'active';

  CREATE TABLE IF NOT EXISTS session_notes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id       INTEGER NOT NULL REFERENCES chronicle_sessions(id) ON DELETE CASCADE,
    kind             TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','handout','scene')),
    title            TEXT NOT NULL DEFAULT '',
    body             TEXT NOT NULL DEFAULT '',
    chronicle_note_id INTEGER REFERENCES chronicle_notes(id) ON DELETE SET NULL,
    created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── Session rolls (session mode Phase 2) ─────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS session_rolls (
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
  CREATE INDEX IF NOT EXISTS idx_session_rolls_session ON session_rolls(session_id, id);
`);

// ── Discord link for chronicles (session mode Phase 3) ────────────────────────
['discord_guild_id', 'discord_guild_name', 'discord_channel_id', 'discord_channel_name',
 'discord_link_code', 'discord_link_expires', 'discord_error'].forEach(col => {
  try { db.exec(`ALTER TABLE chronicles ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`); } catch {}
});

// ── User login tracking migrations ───────────────────────────────────────────
try { db.exec(`ALTER TABLE users ADD COLUMN last_login DATETIME`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN login_count INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN timezone TEXT DEFAULT 'UTC'`); } catch {}

// ── Password reset tokens ─────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    token      TEXT NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0
  );
`);

// ── View tracking ─────────────────────────────────────────────────────────────
try { db.exec(`ALTER TABLE characters ADD COLUMN last_viewed_at DATETIME`); } catch {}

// ── Pending character edit requests ──────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS pending_edits (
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
  )
`);

// ── User-defined custom merits & flaws ───────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_merits_flaws (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK(kind IN ('merit','flaw')),
    name        TEXT NOT NULL,
    cost        TEXT NOT NULL DEFAULT '1',
    category    TEXT NOT NULL DEFAULT 'Social',
    description TEXT NOT NULL DEFAULT '',
    repeatable  INTEGER NOT NULL DEFAULT 0,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_cmf_user ON custom_merits_flaws(user_id)`);

// ── User-defined custom rotes ─────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_rotes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    spheres     TEXT NOT NULL DEFAULT '{}',
    description TEXT NOT NULL DEFAULT '',
    source      TEXT NOT NULL DEFAULT '',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_cr_user ON custom_rotes(user_id)`);

// ── User-defined custom backgrounds ──────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_backgrounds (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_dots    INTEGER NOT NULL DEFAULT 5,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_cbg_user ON custom_backgrounds(user_id)`);

// ── User-defined custom wonders ──────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_wonders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    level       INTEGER NOT NULL DEFAULT 1,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_cw_user ON custom_wonders(user_id)`);

// ── Chronicle-level custom content ───────────────────────────────────────────
// Created by Storytellers; visible to all chronicle members in the Grimoire.
db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_custom_merits_flaws (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK(kind IN ('merit','flaw')),
    name         TEXT NOT NULL,
    cost         TEXT NOT NULL DEFAULT '1',
    category     TEXT NOT NULL DEFAULT 'Social',
    description  TEXT NOT NULL DEFAULT '',
    repeatable   INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_ccmf_chron ON chronicle_custom_merits_flaws(chronicle_id)`);

db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_custom_rotes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    spheres      TEXT NOT NULL DEFAULT '{}',
    description  TEXT NOT NULL DEFAULT '',
    source       TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_ccr_chron ON chronicle_custom_rotes(chronicle_id)`);

db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_custom_backgrounds (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    max_dots     INTEGER NOT NULL DEFAULT 5,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_ccbg_chron ON chronicle_custom_backgrounds(chronicle_id)`);

db.exec(`
  CREATE TABLE IF NOT EXISTS chronicle_custom_wonders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    level        INTEGER NOT NULL DEFAULT 1,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_ccw_chron ON chronicle_custom_wonders(chronicle_id)`);

// ── Purge orphaned guest accounts on startup ─────────────────────────────────
// Guest sessions are session-cookies that die when the browser closes, but the
// DB rows persist until the server restarts. Clean them up now.
try {
  const guestIds = db.prepare(`SELECT id FROM users WHERE role = 'guest'`).all().map(r => r.id);
  if (guestIds.length) {
    const placeholders = guestIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM characters WHERE user_id IN (${placeholders})`).run(...guestIds);
    db.prepare(`DELETE FROM users WHERE role = 'guest'`).run();
    console.log(`  ✓ Purged ${guestIds.length} orphaned guest account(s) from previous session(s).`);
  }
} catch (e) {
  console.error('Guest purge error:', e);
}

// ── Seed admin user ──────────────────────────────────────────────────────────
const adminUsername = process.env.ADMIN_USERNAME || 'admin';
const adminEmail    = process.env.ADMIN_EMAIL    || 'admin@localhost';
const adminPassword = process.env.ADMIN_PASSWORD || '';
const isProduction  = process.env.NODE_ENV === 'production';

// Only runs when no admin row exists yet; existing rows are never touched.
const existingAdmin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get();
if (!existingAdmin) {
  const usingDefault = !adminPassword || adminPassword === 'admin';
  if (usingDefault && isProduction) {
    console.error('\n  ✖ No admin account exists and ADMIN_PASSWORD is unset (or the default "admin").');
    console.error('    Refusing to seed an admin with a default password in production.');
    console.error('    Set ADMIN_PASSWORD in the environment and restart to create the admin account.\n');
  } else {
    const hash = bcrypt.hashSync(usingDefault ? 'admin' : adminPassword, 12);
    db.prepare(`INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'admin')`)
      .run(adminUsername, adminEmail, hash);
    console.log(`\n  ★ Admin account created — username: ${adminUsername}`);
    if (usingDefault) {
      console.error('  ⚠️  SECURITY WARNING: Admin account is using the default password "admin" (development only).');
      console.error('      Set ADMIN_PASSWORD environment variable before exposing this to the internet.\n');
    } else {
      console.log('      Change the admin password after first login.\n');
    }
  }
}

// ── Wizard Darrell easter egg ────────────────────────────────────────────────
// Per-user on/off switch, plus the speech-balloon messages (admin-editable).
try { db.exec(`ALTER TABLE users ADD COLUMN wizard_enabled INTEGER NOT NULL DEFAULT 1`); } catch {}
db.exec(`
  CREATE TABLE IF NOT EXISTS wizard_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    text       TEXT    NOT NULL,
    enabled    INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT);
`);
// Which mode a line belongs to:
//   'general'   — said in both modes (the default, and what every pre-existing row becomes)
//   'corrupted' — only while a Nephandi creator or sheet is on screen
//   'pure'      — never while one is. See the <picture> swap in index.html.
try { db.exec(`ALTER TABLE wizard_messages ADD COLUMN category TEXT NOT NULL DEFAULT 'general'`); } catch {}

// Seed the shipped messages once. After that the admin owns the list, even if it is emptied.
if (!db.prepare(`SELECT 1 FROM app_meta WHERE key = 'wizard_seeded'`).get()) {
  const seed = require('./wizard-defaults.json');
  const ins = db.prepare(`INSERT INTO wizard_messages (text, sort_order) VALUES (?, ?)`);
  db.transaction(() => { seed.forEach((t, i) => ins.run(t, i + 1)); db.prepare(`INSERT INTO app_meta (key, value) VALUES ('wizard_seeded', '1')`).run(); })();
}
// The corrupted lines ship under their own key, so installations that were
// seeded before categories existed still get them. Deleting them sticks: the
// key stays set, exactly like 'wizard_seeded'.
if (!db.prepare(`SELECT 1 FROM app_meta WHERE key = 'wizard_corrupted_seeded'`).get()) {
  const seed = require('./wizard-corrupted-defaults.json');
  const base = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS n FROM wizard_messages`).get().n;
  const ins = db.prepare(`INSERT INTO wizard_messages (text, sort_order, category) VALUES (?, ?, 'corrupted')`);
  db.transaction(() => {
    seed.forEach((t, i) => ins.run(t, base + i + 1));
    db.prepare(`INSERT INTO app_meta (key, value) VALUES ('wizard_corrupted_seeded', '1')`).run();
  })();
}

// ── Discord sign-in ───────────────────────────────────────────────────────────
// discord_id is Discord's immutable snowflake (the key for sign-in and the later bot integration);
// username/avatar are cached for display. has_password = 0 for accounts created through Discord.
try { db.exec(`ALTER TABLE users ADD COLUMN discord_id TEXT`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN discord_username TEXT`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN discord_avatar TEXT`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN discord_linked_at DATETIME`); } catch {}
try { db.exec(`ALTER TABLE users ADD COLUMN has_password INTEGER NOT NULL DEFAULT 1`); } catch {}
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord_id ON users(discord_id) WHERE discord_id IS NOT NULL`);

// ── About-your-character fields (Step I) ─────────────────────────────────────
// gender and description already exist; pronouns and motivation are new. Mortal and Sorcerer
// Step I used to keep their motivation text in notes, so move it across once.
try { db.exec(`ALTER TABLE characters ADD COLUMN pronouns TEXT DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN motivation TEXT DEFAULT ''`); } catch {}
if (!db.prepare(`SELECT 1 FROM app_meta WHERE key = 'motivation_migrated'`).get()) {
  db.prepare(`UPDATE characters SET motivation = notes, notes = ''
              WHERE character_type IN ('mortal','sorcerer') AND COALESCE(motivation,'') = '' AND COALESCE(notes,'') != ''`).run();
  db.prepare(`INSERT INTO app_meta (key, value) VALUES ('motivation_migrated', '1')`).run();
}

// ── Standalone settings (SETTING-WIZARD-PLAN-2026-12-02.md) ─────────────────
// A setting (the city) is its own record; a chronicle points at the one it is
// played in, and one setting may serve several chronicles. Every living-setting
// table below is keyed by setting_id. calendar_* and setting_options used to sit
// on chronicles. wizard is the city wizard's saved draft.
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    year            TEXT NOT NULL DEFAULT '',
    description     TEXT NOT NULL DEFAULT '',
    calendar_now    TEXT NOT NULL DEFAULT '',
    calendar_start  TEXT NOT NULL DEFAULT '',
    calendar_rules  TEXT NOT NULL DEFAULT '{}',
    setting_options TEXT NOT NULL DEFAULT '{}',
    wizard          TEXT NOT NULL DEFAULT '',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_settings_user ON settings(user_id);
`);
try { db.exec(`ALTER TABLE chronicles ADD COLUMN setting_id INTEGER REFERENCES settings(id) ON DELETE SET NULL`); } catch {}
// An archived setting is folded away on the main page; nothing else changes
try { db.exec(`ALTER TABLE settings ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`); } catch {}

// Databases from before this change keyed every living-setting table by
// chronicle_id. Give each chronicle that has any setting data its own setting,
// then rebuild each table with setting_id in place of chronicle_id. Runs once:
// afterwards no table has a chronicle_id column.
{
  const TABLES = ['setting_factions', 'setting_cast', 'setting_relations', 'setting_events', 'setting_goals',
    'setting_turns', 'setting_rolls', 'setting_table_entries', 'setting_reveals', 'character_ties',
    'pc_projects', 'downtime_actions', 'setting_places'];
  const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  const legacy = TABLES.filter(t => cols(t).includes('chronicle_id'));
  if (legacy.length) {
    const chronCols = cols('chronicles');
    db.transaction(() => {
      const ids = new Set();
      for (const t of legacy) for (const r of db.prepare(`SELECT DISTINCT chronicle_id id FROM ${t}`).all()) ids.add(r.id);
      if (chronCols.includes('calendar_now')) {
        for (const r of db.prepare(`SELECT id FROM chronicles WHERE calendar_now != '' OR setting_options NOT IN ('', '{}')`).all()) ids.add(r.id);
      }
      for (const id of ids) {
        const c = db.prepare('SELECT * FROM chronicles WHERE id = ?').get(id);
        if (!c || c.setting_id) continue;
        const sid = db.prepare(`INSERT INTO settings (user_id, name, year, calendar_now, calendar_start, calendar_rules, setting_options)
                                VALUES (?, ?, ?, ?, ?, ?, ?)`).run(c.user_id, (c.setting || '').trim() || c.name, c.year || '',
          c.calendar_now || '', c.calendar_start || '', c.calendar_rules || '{}', c.setting_options || '{}').lastInsertRowid;
        db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(sid, id);
      }
    })();
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        for (const t of legacy) {
          const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t).sql;
          const re = /chronicle_id(\s+)INTEGER NOT NULL(?: REFERENCES chronicles\(id\)(?: ON DELETE CASCADE)?)?/;
          if (!re.test(sql)) throw new Error(`unexpected chronicle_id definition in ${t}`);
          db.exec(sql.replace(/CREATE TABLE\s+"?\w+"?/, `CREATE TABLE ${t}__s`)
                     .replace(re, 'setting_id$1INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE'));
          const old = cols(t);
          db.exec(`INSERT INTO ${t}__s (${old.map(c => c === 'chronicle_id' ? 'setting_id' : c).join(', ')})
                   SELECT ${old.map(c => c === 'chronicle_id' ? '(SELECT setting_id FROM chronicles WHERE id = o.chronicle_id)' : 'o.' + c).join(', ')}
                   FROM ${t} o WHERE o.chronicle_id IN (SELECT id FROM chronicles WHERE setting_id IS NOT NULL)`);
          db.exec(`DROP TABLE ${t}`);
          db.exec(`ALTER TABLE ${t}__s RENAME TO ${t}`);
        }
      })();
      console.log(`  ✓ Moved the living setting onto standalone settings (${legacy.length} tables)`);
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

// ── Living setting, phase 1: factions, cast, relations ──────────────────────
// See SETTING-PLAN-2026-12-01.md. Everything here is the Storyteller's; players
// see none of it until the reveal system (phase 5) exposes public_text.
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_factions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_factions_setting ON setting_factions(setting_id);

  CREATE TABLE IF NOT EXISTS setting_cast (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_cast_setting ON setting_cast(setting_id);

  -- One row per unordered pair of factions, stored with faction_a < faction_b.
  -- A faction's standing with the players' group is setting_factions.pc_standing.
  CREATE TABLE IF NOT EXISTS setting_relations (
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    faction_a    INTEGER NOT NULL REFERENCES setting_factions(id) ON DELETE CASCADE,
    faction_b    INTEGER NOT NULL REFERENCES setting_factions(id) ON DELETE CASCADE,
    value        INTEGER NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (faction_a, faction_b),
    CHECK (faction_a < faction_b)
  );
  CREATE INDEX IF NOT EXISTS idx_setting_relations_setting ON setting_relations(setting_id);
`);

// ── Living setting, phase 2: the calendar ───────────────────────────────────
// calendar_now is the chronicle's in-game "today" (YYYY-MM-DD, proleptic
// Gregorian); empty until the Storyteller sets it. calendar_rules holds the
// observance packs shown and the city's UTC offset (for which local day a moon
// phase falls on). Sessions record the in-game dates they covered.
try { db.exec(`ALTER TABLE chronicles ADD COLUMN calendar_now TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE chronicles ADD COLUMN calendar_start TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE chronicles ADD COLUMN calendar_rules TEXT NOT NULL DEFAULT '{}'`); } catch {}
try { db.exec(`ALTER TABLE chronicle_sessions ADD COLUMN ingame_start TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE chronicle_sessions ADD COLUMN ingame_end TEXT NOT NULL DEFAULT ''`); } catch {}
// The session journal (WEB-PLAN step 6b): a recap can be shared with the players
try { db.exec(`ALTER TABLE chronicle_sessions ADD COLUMN recap_shared INTEGER NOT NULL DEFAULT 0`); } catch {}
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_events_setting ON setting_events(setting_id, date);
`);

// ── Living setting, phase 3: goals and downtime turns ───────────────────────
// A goal is a faction's M20 extended action. A turn advances the calendar and
// rolls every goal due in that window: drafted, reviewed by the Storyteller,
// then committed (and undoable while it is the latest). setting_rolls is the
// log of committed rolls.
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_goals (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id    INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  );
  CREATE INDEX IF NOT EXISTS idx_setting_goals_setting ON setting_goals(setting_id);

  CREATE TABLE IF NOT EXISTS setting_turns (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    from_date    TEXT NOT NULL,
    to_date      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','committed','undone')),
    params       TEXT NOT NULL DEFAULT '{}',
    results      TEXT NOT NULL DEFAULT '{}',
    snapshot     TEXT NOT NULL DEFAULT '{}',
    report       TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    committed_at DATETIME
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_one_draft_turn ON setting_turns(setting_id) WHERE status = 'draft';

  CREATE TABLE IF NOT EXISTS setting_rolls (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_rolls_goal ON setting_rolls(goal_id, date);
`);

// ── Living setting, phase 4: consequence tables ─────────────────────────────
// The default tables ship in public/js/setting-tables.js. A chronicle adds its
// own entries here; setting_options holds which defaults are switched off and
// how often complications and windfalls come up.
try { db.exec(`ALTER TABLE chronicles ADD COLUMN setting_options TEXT NOT NULL DEFAULT '{}'`); } catch {}
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_table_entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_table_entries_setting ON setting_table_entries(setting_id);
`);

// ── Living setting, phase 5: players ────────────────────────────────────────
// Reveals say what each character (character_id NULL: everyone) has learned;
// goals reveal in stages (rumour, known, tracked). Ties attach Background dots
// to a faction or cast member. Downtime actions and PC projects are resolved
// in the next turn. public_note is the turn's "word on the street".
try { db.exec(`ALTER TABLE setting_turns ADD COLUMN public_note TEXT NOT NULL DEFAULT ''`); } catch {}
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_reveals (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event','place')),
    entity_id    INTEGER NOT NULL,
    character_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
    stage        INTEGER NOT NULL DEFAULT 1,
    revealed_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_setting_reveal_one ON setting_reveals(entity_kind, entity_id, IFNULL(character_id, 0));
  CREATE INDEX IF NOT EXISTS idx_setting_reveals_setting ON setting_reveals(setting_id);

  CREATE TABLE IF NOT EXISTS character_ties (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  );
  CREATE INDEX IF NOT EXISTS idx_character_ties_setting ON character_ties(setting_id);

  CREATE TABLE IF NOT EXISTS pc_projects (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_pc_projects_setting ON pc_projects(setting_id);

  CREATE TABLE IF NOT EXISTS downtime_actions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_downtime_actions_setting ON downtime_actions(setting_id, status);
`);

// ── Living setting, phase 6: places ─────────────────────────────────────────
// Districts and sites (a Node, an Elysium, a caern, a freehold, a Haunt) held
// by a faction and contested by others. Holding an uncontested place adds dice
// to the holder's goals that use the Asset it feeds; a Seize goal takes one.
// contested is a JSON array of faction ids the Storyteller has marked as
// contesting it (active Seize goals count as well, without being stored).
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_places (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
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
  CREATE INDEX IF NOT EXISTS idx_setting_places_setting ON setting_places(setting_id);
`);
try { db.exec(`ALTER TABLE setting_goals ADD COLUMN target_place_id INTEGER REFERENCES setting_places(id) ON DELETE SET NULL`); } catch {}
try { db.exec(`ALTER TABLE character_ties ADD COLUMN place_id INTEGER REFERENCES setting_places(id) ON DELETE SET NULL`); } catch {}
// Databases from phase 5 have a CHECK on setting_reveals.entity_kind without
// 'place'. SQLite cannot alter a CHECK, so rebuild the table once.
{
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'setting_reveals'").get();
  if (row && !row.sql.includes("'place'")) {
    try { db.transaction(() => {
      db.exec(`
        CREATE TABLE setting_reveals_v6 (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
          entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event','place')),
          entity_id    INTEGER NOT NULL,
          character_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
          stage        INTEGER NOT NULL DEFAULT 1,
          revealed_at  DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO setting_reveals_v6 (id, setting_id, entity_kind, entity_id, character_id, stage, revealed_at)
          SELECT id, setting_id, entity_kind, entity_id, character_id, stage, revealed_at FROM setting_reveals
          WHERE setting_id IN (SELECT id FROM settings) AND (character_id IS NULL OR character_id IN (SELECT id FROM characters));
        DROP TABLE setting_reveals;
        ALTER TABLE setting_reveals_v6 RENAME TO setting_reveals;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_setting_reveal_one ON setting_reveals(entity_kind, entity_id, IFNULL(character_id, 0));
        CREATE INDEX IF NOT EXISTS idx_setting_reveals_setting ON setting_reveals(setting_id);
      `);
    })(); } catch (err) {
      // Never block startup over this: only revealing places to players fails
      console.error('  ✗ Could not upgrade setting_reveals for places:', err.message);
    }
  }
}

// ── The Web: links, threads and map positions (WEB-PLAN-2026-12-04.md) ─────
// A link joins any two nodes of a setting ({kind, id}: faction, cast, place,
// thread or pc). Nodes live in different tables, so the ends are not foreign
// keys: triggers below remove a node's links and position when it is deleted,
// and the API drops any link whose end has gone (a PC who left the chronicle).
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_threads (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'plot',
    status       TEXT NOT NULL DEFAULT 'open',
    description  TEXT NOT NULL DEFAULT '',
    public_text  TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_setting_threads_setting ON setting_threads(setting_id);

  CREATE TABLE IF NOT EXISTS setting_links (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    a_kind       TEXT NOT NULL CHECK (a_kind IN ('faction','cast','place','thread','pc')),
    a_id         INTEGER NOT NULL,
    b_kind       TEXT NOT NULL CHECK (b_kind IN ('faction','cast','place','thread','pc')),
    b_id         INTEGER NOT NULL,
    type         TEXT NOT NULL,
    direction    TEXT NOT NULL DEFAULT 'both' CHECK (direction IN ('both','forward')),
    strength     INTEGER NOT NULL DEFAULT 3,
    label        TEXT NOT NULL DEFAULT '',
    hidden       INTEGER NOT NULL DEFAULT 0,
    notes        TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_setting_links_setting ON setting_links(setting_id);
  CREATE INDEX IF NOT EXISTS idx_setting_links_a ON setting_links(a_kind, a_id);
  CREATE INDEX IF NOT EXISTS idx_setting_links_b ON setting_links(b_kind, b_id);

  -- Each change to a link's kind, direction, strength, label or secrecy, stamped
  -- with the in-game date (and the turn, when a turn made it)
  CREATE TABLE IF NOT EXISTS setting_link_history (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    link_id      INTEGER NOT NULL REFERENCES setting_links(id) ON DELETE CASCADE,
    date         TEXT NOT NULL DEFAULT '',
    turn_id      INTEGER REFERENCES setting_turns(id) ON DELETE SET NULL,
    action       TEXT NOT NULL DEFAULT 'changed',
    change       TEXT NOT NULL DEFAULT '{}',
    note         TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_setting_link_history_link ON setting_link_history(link_id);

  CREATE TABLE IF NOT EXISTS setting_layout (
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    node_kind    TEXT NOT NULL,
    node_id      INTEGER NOT NULL,
    x            REAL NOT NULL DEFAULT 0,
    y            REAL NOT NULL DEFAULT 0,
    pinned       INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (setting_id, node_kind, node_id)
  );
`);
for (const t of ['setting_factions', 'setting_cast', 'setting_places']) {
  try { db.exec(`ALTER TABLE ${t} ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'`); } catch {}
}
// A deleted node takes its links and its place on the map with it
for (const [kind, table] of [['faction', 'setting_factions'], ['cast', 'setting_cast'], ['place', 'setting_places'], ['thread', 'setting_threads'], ['pc', 'characters']]) {
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_web_drop_${kind} AFTER DELETE ON ${table} BEGIN
      DELETE FROM setting_links WHERE (a_kind = '${kind}' AND a_id = OLD.id) OR (b_kind = '${kind}' AND b_id = OLD.id);
      DELETE FROM setting_layout WHERE node_kind = '${kind}' AND node_id = OLD.id;
    END;`);
}
// Quests on threads (WEB-PLAN step 6c): steps, and an in-game deadline
try { db.exec(`ALTER TABLE setting_threads ADD COLUMN steps TEXT NOT NULL DEFAULT '[]'`); } catch {}
try { db.exec(`ALTER TABLE setting_threads ADD COLUMN deadline TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE setting_threads ADD COLUMN deadline_shown INTEGER NOT NULL DEFAULT 0`); } catch {}
// Card sizes on the Web: 0 is the kind's own size
try { db.exec(`ALTER TABLE setting_layout ADD COLUMN w REAL NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE setting_layout ADD COLUMN h REAL NOT NULL DEFAULT 0`); } catch {}
// Inner maps (a faction's own map, zoomed into from its card). scope: the map a
// saved position belongs to ('' the city, 'faction:<id>' inside that faction);
// home: where the Storyteller put the node by hand (NULL: with its faction).
try { db.exec(`ALTER TABLE setting_layout ADD COLUMN scope TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE setting_layout ADD COLUMN home TEXT`); } catch {}
// Initiative tracker (WEB-PLAN step 6d): one per session, as JSON
try { db.exec(`ALTER TABLE chronicle_sessions ADD COLUMN initiative TEXT NOT NULL DEFAULT ''`); } catch {}

// Session prep (WEB-PLAN step 6a): the Web's nodes a chronicle's session
// brings into play. session_id NULL is the list for the next session; starting
// a session moves it onto that session, and past sessions keep theirs.
db.exec(`
  CREATE TABLE IF NOT EXISTS session_nodes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    session_id   INTEGER REFERENCES chronicle_sessions(id) ON DELETE CASCADE,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    node_kind    TEXT NOT NULL CHECK (node_kind IN ('faction','cast','place','thread')),
    node_id      INTEGER NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    revealed     INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_session_nodes_one ON session_nodes(chronicle_id, IFNULL(session_id, 0), node_kind, node_id);
  CREATE INDEX IF NOT EXISTS idx_session_nodes_node ON session_nodes(node_kind, node_id);
`);
for (const [kind, table] of [['faction', 'setting_factions'], ['cast', 'setting_cast'], ['place', 'setting_places'], ['thread', 'setting_threads']]) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS trg_session_node_drop_${kind} AFTER DELETE ON ${table} BEGIN
    DELETE FROM session_nodes WHERE node_kind = '${kind}' AND node_id = OLD.id;
  END;`);
}

// Threads and links can be revealed to players too: widen the reveals CHECK
// (SQLite cannot alter one, so rebuild the table once, as for places)
{
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'setting_reveals'").get();
  if (row && !row.sql.includes("'link'")) {
    try { db.transaction(() => {
      db.exec(`
        CREATE TABLE setting_reveals_web (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          setting_id INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
          entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('faction','cast','goal','event','place','thread','link')),
          entity_id    INTEGER NOT NULL,
          character_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
          stage        INTEGER NOT NULL DEFAULT 1,
          revealed_at  DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO setting_reveals_web (id, setting_id, entity_kind, entity_id, character_id, stage, revealed_at)
          SELECT id, setting_id, entity_kind, entity_id, character_id, stage, revealed_at FROM setting_reveals
          WHERE setting_id IN (SELECT id FROM settings) AND (character_id IS NULL OR character_id IN (SELECT id FROM characters));
        DROP TABLE setting_reveals;
        ALTER TABLE setting_reveals_web RENAME TO setting_reveals;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_setting_reveal_one ON setting_reveals(entity_kind, entity_id, IFNULL(character_id, 0));
        CREATE INDEX IF NOT EXISTS idx_setting_reveals_setting ON setting_reveals(setting_id);
      `);
    })(); console.log('  ✓ Threads and links can now be revealed to players'); } catch (err) {
      // Never block startup over this: only revealing threads and links fails
      console.error('  ✗ Could not upgrade setting_reveals for the Web:', err.message);
    }
  }
}
// A thread's or link's reveals go with it
db.exec(`
  CREATE TRIGGER IF NOT EXISTS trg_web_unreveal_thread AFTER DELETE ON setting_threads BEGIN
    DELETE FROM setting_reveals WHERE entity_kind = 'thread' AND entity_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS trg_web_unreveal_link AFTER DELETE ON setting_links BEGIN
    DELETE FROM setting_reveals WHERE entity_kind = 'link' AND entity_id = OLD.id;
  END;
`);

// ── Share IDs, transfers and troupe Storytellers ─────────────────────────────
// A share ID (8 hex digits, shown ABCD-1234) is how people address each other
// for transfers, so nobody has to give out their username.
try { db.exec(`ALTER TABLE users ADD COLUMN share_id TEXT`); } catch {}
db.exec(`UPDATE users SET share_id = upper(hex(randomblob(4))) WHERE share_id IS NULL OR share_id = ''`);
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_share_id ON users(share_id);
  CREATE TRIGGER IF NOT EXISTS trg_users_share_id AFTER INSERT ON users WHEN NEW.share_id IS NULL BEGIN
    UPDATE users SET share_id = upper(hex(randomblob(4))) WHERE id = NEW.id;
  END;
  -- Extra Storytellers of a chronicle (the owner is chronicles.user_id)
  CREATE TABLE IF NOT EXISTS chronicle_storytellers (
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (chronicle_id, user_id)
  );
  -- Offers waiting for the recipient: a character, a Storyteller's place, an invite
  CREATE TABLE IF NOT EXISTS transfer_offers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT NOT NULL CHECK (kind IN ('character', 'chronicle', 'storyteller')),
    item_id    INTEGER NOT NULL,
    from_user  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_transfer_offers_to ON transfer_offers(to_user);
  CREATE INDEX IF NOT EXISTS idx_transfer_offers_from ON transfer_offers(from_user);
  CREATE TRIGGER IF NOT EXISTS trg_offers_character_gone AFTER DELETE ON characters BEGIN
    DELETE FROM transfer_offers WHERE kind = 'character' AND item_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS trg_offers_chronicle_gone AFTER DELETE ON chronicles BEGIN
    DELETE FROM transfer_offers WHERE kind IN ('chronicle', 'storyteller') AND item_id = OLD.id;
  END;
`);

// ── Worlds of Darkness ───────────────────────────────────────────────────────
// A world groups chronicles and settings that span users, with its own members
// and roles (participant < editor < approver < owner). Chronicles and settings
// belong to at most one world; a character's world is its chronicle's.
db.exec(`
  CREATE TABLE IF NOT EXISTS worlds (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    join_code    TEXT,
    join_enabled INTEGER NOT NULL DEFAULT 1,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_worlds_join_code ON worlds(join_code);
  CREATE TABLE IF NOT EXISTS world_members (
    world_id  INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role      TEXT NOT NULL CHECK (role IN ('participant', 'editor', 'approver', 'owner')),
    via       TEXT NOT NULL DEFAULT 'added',
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (world_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_world_members_user ON world_members(user_id);
  -- What happened in a world, newest last: joins, roles, things moved in or out
  CREATE TABLE IF NOT EXISTS world_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id  INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action    TEXT NOT NULL,
    detail    TEXT NOT NULL DEFAULT '{}',
    at        DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_world_log_world ON world_log(world_id, id);

  -- Each world's encyclopedia (WORLDS-PLAN-2026-12-07, phase 4). A world keeps
  -- only the pages it has changed or added; the rest follow the baseline.
  -- page_id is the baseline entry id ('merit:lucky') or a new one
  -- ('article:house-rules'). head_rev is the current revision; deleted pages
  -- hide the baseline entry in this world.
  CREATE TABLE IF NOT EXISTS world_pages (
    world_id   INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    page_id    TEXT NOT NULL,
    head_rev   INTEGER,
    deleted    INTEGER NOT NULL DEFAULT 0,
    hidden     INTEGER NOT NULL DEFAULT 0,
    title      TEXT NOT NULL DEFAULT '',
    type       TEXT NOT NULL DEFAULT 'article',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (world_id, page_id)
  );
  -- Every change, git style: content is the whole page after the change;
  -- base_snapshot is the baseline entry as it stood then, so a later change
  -- in the books can be shown and taken.
  CREATE TABLE IF NOT EXISTS world_revisions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id      INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    page_id       TEXT NOT NULL,
    parent_id     INTEGER,
    author_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind          TEXT NOT NULL DEFAULT 'edit',
    message       TEXT NOT NULL DEFAULT '',
    content       TEXT NOT NULL DEFAULT '{}',
    base_hash     TEXT,
    base_snapshot TEXT,
    proposal_id   INTEGER,
    at            DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_world_rev_page ON world_revisions(world_id, page_id, id);
  -- Editors' changes wait here until an approver decides.
  CREATE TABLE IF NOT EXISTS world_proposals (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id    INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    page_id     TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'edit',
    base_rev    INTEGER,
    author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    message     TEXT NOT NULL DEFAULT '',
    content     TEXT NOT NULL DEFAULT '{}',
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected', 'withdrawn')),
    decided_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at  DATETIME,
    note        TEXT NOT NULL DEFAULT '',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_world_prop_open ON world_proposals(world_id, status, id);
`);
try { db.exec(`ALTER TABLE chronicles ADD COLUMN world_id INTEGER REFERENCES worlds(id) ON DELETE SET NULL`); } catch {}
try { db.exec(`ALTER TABLE settings ADD COLUMN world_id INTEGER REFERENCES worlds(id) ON DELETE SET NULL`); } catch {}
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_chronicles_world ON chronicles(world_id);
  CREATE INDEX IF NOT EXISTS idx_settings_world ON settings(world_id);
`);
// Worlds phase 5: the id a character keeps for a merit, flaw or Background
// that came in from a chronicle's own rules, so it still matches once the
// world's page takes over; and which chronicles have been copied in.
try { db.exec(`ALTER TABLE world_pages ADD COLUMN rule_id TEXT`); } catch {}
db.exec(`
  CREATE TABLE IF NOT EXISTS world_rule_aliases (
    world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    rule_id  TEXT NOT NULL,
    page_id  TEXT NOT NULL,
    PRIMARY KEY (world_id, rule_id)
  );
  CREATE TABLE IF NOT EXISTS world_imports (
    world_id     INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    at           DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (world_id, chronicle_id)
  );
`);

// ── World timeline (TIMELINE-PLAN-2026-12-08) ───────────────────────────────
// A death's in-game date is the setting's "today" when it happened. Triggers
// record it whatever path made the change (sheet, setting editor, turn,
// import); bringing someone back clears it.
try { db.exec(`ALTER TABLE setting_cast ADD COLUMN died_on TEXT NOT NULL DEFAULT ''`); } catch {}
try { db.exec(`ALTER TABLE characters ADD COLUMN died_on TEXT NOT NULL DEFAULT ''`); } catch {}
// An encyclopedia page can be about something in a setting or chronicle
// ("cast:3:12", "chronicle:4"); the timeline opens it from that thing's events
try { db.exec(`ALTER TABLE world_pages ADD COLUMN subject TEXT`); } catch {}
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_world_pages_subject ON world_pages(world_id, subject);
  CREATE TRIGGER IF NOT EXISTS trg_cast_died AFTER UPDATE OF status ON setting_cast
    WHEN NEW.status = 'dead' AND OLD.status != 'dead'
    BEGIN UPDATE setting_cast SET died_on = COALESCE((SELECT calendar_now FROM settings WHERE id = NEW.setting_id), '') WHERE id = NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_cast_revived AFTER UPDATE OF status ON setting_cast
    WHEN NEW.status != 'dead' AND OLD.status = 'dead'
    BEGIN UPDATE setting_cast SET died_on = '' WHERE id = NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_cast_born_dead AFTER INSERT ON setting_cast
    WHEN NEW.status = 'dead' AND NEW.died_on = ''
    BEGIN UPDATE setting_cast SET died_on = COALESCE((SELECT calendar_now FROM settings WHERE id = NEW.setting_id), '') WHERE id = NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_char_died AFTER UPDATE OF health_dead ON characters
    WHEN NEW.health_dead = 1 AND OLD.health_dead = 0
    BEGIN UPDATE characters SET died_on = COALESCE((SELECT s.calendar_now FROM chronicles c JOIN settings s ON s.id = c.setting_id WHERE c.id = NEW.chronicle_id), '') WHERE id = NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_char_revived AFTER UPDATE OF health_dead ON characters
    WHEN NEW.health_dead = 0 AND OLD.health_dead = 1
    BEGIN UPDATE characters SET died_on = '' WHERE id = NEW.id; END;
`);

// ── Stories, chapters and scenes (STORIES-PLAN-2026-12-10) ──────────────────
// M20 core p. 384: a chronicle is stories (alone or in story arcs); a story
// is chapters; a chapter is scenes and usually one session. setting_id NULL
// at any level means "the level above's" (a story's: the chronicle's primary
// setting). A session plays a chapter; an unfinished chapter carries on.
db.exec(`
  CREATE TABLE IF NOT EXISTS story_arcs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','running','finished')),
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_story_arcs_chron ON story_arcs(chronicle_id);
  CREATE TABLE IF NOT EXISTS stories (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    arc_id       INTEGER REFERENCES story_arcs(id) ON DELETE SET NULL,
    title        TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    setting_id   INTEGER REFERENCES settings(id) ON DELETE SET NULL,
    status       TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','running','finished')),
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_stories_chron ON stories(chronicle_id);
  CREATE TABLE IF NOT EXISTS chapters (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id     INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    setting_id   INTEGER REFERENCES settings(id) ON DELETE SET NULL,
    status       TEXT NOT NULL DEFAULT 'sketch' CHECK (status IN ('sketch','ready','playing','played')),
    start_date   TEXT NOT NULL DEFAULT '',
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_chapters_story ON chapters(story_id);
  CREATE TABLE IF NOT EXISTS chapter_sessions (
    chapter_id   INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    session_id   INTEGER NOT NULL REFERENCES chronicle_sessions(id) ON DELETE CASCADE,
    PRIMARY KEY (chapter_id, session_id)
  );
  CREATE INDEX IF NOT EXISTS idx_chapter_sessions_session ON chapter_sessions(session_id);
  CREATE TABLE IF NOT EXISTS scenes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chapter_id   INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'scene' CHECK (kind IN ('scene','decision','downtime')),
    status       TEXT NOT NULL DEFAULT 'sketch' CHECK (status IN ('sketch','planned','played','skipped')),
    setting_id   INTEGER REFERENCES settings(id) ON DELETE SET NULL,
    place_id     INTEGER REFERENCES setting_places(id) ON DELETE SET NULL,
    cast_ids     TEXT NOT NULL DEFAULT '[]',
    thread_ids   TEXT NOT NULL DEFAULT '[]',
    public_text  TEXT NOT NULL DEFAULT '',
    notes        TEXT NOT NULL DEFAULT '',
    at_date      TEXT NOT NULL DEFAULT '',
    at_time      TEXT NOT NULL DEFAULT '',
    duration_min INTEGER NOT NULL DEFAULT 0,
    x            REAL,
    y            REAL,
    sort         INTEGER NOT NULL DEFAULT 0,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_scenes_chapter ON scenes(chapter_id);
  CREATE TABLE IF NOT EXISTS scene_links (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    chapter_id   INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    from_scene   INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    to_scene     INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    label        TEXT NOT NULL DEFAULT '',
    UNIQUE (from_scene, to_scene)
  );
  CREATE INDEX IF NOT EXISTS idx_scene_links_chapter ON scene_links(chapter_id);
`);

// Chronicles that already have sessions get a first story holding them, one
// chapter per session. Once per chronicle (stories_ready marks it done).
try { db.exec(`ALTER TABLE chronicles ADD COLUMN stories_ready INTEGER NOT NULL DEFAULT 0`); } catch {}
// At the table (phase 3): the session a scene was played in, the branches
// taken, and the scene a session is on now
try { db.exec(`ALTER TABLE scenes ADD COLUMN session_id INTEGER REFERENCES chronicle_sessions(id) ON DELETE SET NULL`); } catch {}
try { db.exec(`ALTER TABLE scene_links ADD COLUMN chosen INTEGER NOT NULL DEFAULT 0`); } catch {}
try { db.exec(`ALTER TABLE chronicle_sessions ADD COLUMN scene_id INTEGER`); } catch {}
// Cabals (CABALS-PLAN-2026-12-11): groups of player characters in a world,
// brought into chronicles and followed by stories
db.exec(`
  CREATE TABLE IF NOT EXISTS cabals (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id    INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    notes       TEXT NOT NULL DEFAULT '',
    created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_cabals_world ON cabals(world_id);
  CREATE TABLE IF NOT EXISTS cabal_members (
    cabal_id     INTEGER NOT NULL REFERENCES cabals(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    PRIMARY KEY (cabal_id, character_id)
  );
  CREATE TABLE IF NOT EXISTS chronicle_cabals (
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    cabal_id     INTEGER NOT NULL REFERENCES cabals(id) ON DELETE CASCADE,
    PRIMARY KEY (chronicle_id, cabal_id)
  );
  CREATE TABLE IF NOT EXISTS story_cabals (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    cabal_id INTEGER NOT NULL REFERENCES cabals(id) ON DELETE CASCADE,
    PRIMARY KEY (story_id, cabal_id)
  );
  -- The chronicle map (CABALS-PLAN-2026-12-11, phase 2): a chronicle's own view
  -- of a setting's Web. Nodes its stories use show by themselves; shown = 1
  -- brings another in, shown = 0 leaves one out. Positions are its own.
  CREATE TABLE IF NOT EXISTS chronicle_map_nodes (
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    node_kind    TEXT NOT NULL,
    node_id      INTEGER NOT NULL,
    shown        INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (chronicle_id, setting_id, node_kind, node_id)
  );
  CREATE TABLE IF NOT EXISTS chronicle_map_layout (
    chronicle_id INTEGER NOT NULL REFERENCES chronicles(id) ON DELETE CASCADE,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    node_kind    TEXT NOT NULL,
    node_id      INTEGER NOT NULL,
    x            REAL NOT NULL DEFAULT 0,
    y            REAL NOT NULL DEFAULT 0,
    pinned       INTEGER NOT NULL DEFAULT 0,
    w            INTEGER NOT NULL DEFAULT 0,
    h            INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (chronicle_id, setting_id, node_kind, node_id)
  );
`);
// A chronicle's own cabal (2026-12-13): cabals may belong to a chronicle
// (chronicle_id) instead of only a world, so a chronicle outside any world can
// have one; world_id follows the chronicle in and out of worlds. A chronicle's
// pc_cabal_id is the cabal its new player characters join.
{
  const cabalCols = db.prepare('PRAGMA table_info(cabals)').all();
  if (!cabalCols.some(c => c.name === 'chronicle_id')) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`CREATE TABLE cabals__c (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          world_id     INTEGER REFERENCES worlds(id) ON DELETE CASCADE,
          chronicle_id INTEGER REFERENCES chronicles(id) ON DELETE CASCADE,
          name         TEXT NOT NULL,
          description  TEXT NOT NULL DEFAULT '',
          notes        TEXT NOT NULL DEFAULT '',
          created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        db.exec(`INSERT INTO cabals__c (id, world_id, name, description, notes, created_by, created_at, updated_at)
          SELECT id, world_id, name, description, notes, created_by, created_at, updated_at FROM cabals`);
        db.exec('DROP TABLE cabals');
        db.exec('ALTER TABLE cabals__c RENAME TO cabals');
        db.exec('CREATE INDEX IF NOT EXISTS idx_cabals_world ON cabals(world_id)');
        db.exec('CREATE INDEX IF NOT EXISTS idx_cabals_chronicle ON cabals(chronicle_id)');
      })();
    } finally { db.pragma('foreign_keys = ON'); }
  }
}
try { db.exec(`ALTER TABLE chronicles ADD COLUMN pc_cabal_id INTEGER REFERENCES cabals(id) ON DELETE SET NULL`); } catch {}
{
  const todo = db.prepare(`SELECT c.id, c.name, c.is_active FROM chronicles c WHERE c.stories_ready = 0 AND EXISTS (SELECT 1 FROM chronicle_sessions s WHERE s.chronicle_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM stories t WHERE t.chronicle_id = c.id)`).all();
  if (todo.length) {
    db.transaction(() => {
      for (const c of todo) {
        const sessions = db.prepare('SELECT id, number, title, status, ingame_start FROM chronicle_sessions WHERE chronicle_id = ? ORDER BY number').all(c.id);
        const sid = db.prepare(`INSERT INTO stories (chronicle_id, title, status) VALUES (?, ?, ?)`)
          .run(c.id, c.name || 'The story so far', c.is_active ? 'running' : 'finished').lastInsertRowid;
        sessions.forEach((s, i) => {
          const ch = db.prepare(`INSERT INTO chapters (story_id, title, status, start_date, sort) VALUES (?, ?, ?, ?, ?)`)
            .run(sid, s.title ? `${s.title}` : `Session ${s.number}`, s.status === 'active' ? 'playing' : 'played', s.ingame_start || '', i).lastInsertRowid;
          db.prepare('INSERT INTO chapter_sessions (chapter_id, session_id) VALUES (?, ?)').run(ch, s.id);
        });
      }
    })();
  }
  db.exec('UPDATE chronicles SET stories_ready = 1 WHERE stories_ready = 0');
}

// ── Backgrounds on the Web (BACKGROUNDS-WEB-PLAN) ──
// A player asks for a new person, group or place their Background brings; the
// Storyteller approves (or the chronicle adds it at once). `content` is the
// asked-for thing; `result` the ids made on approval.
db.exec(`
  CREATE TABLE IF NOT EXISTS setting_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    chronicle_id INTEGER REFERENCES chronicles(id) ON DELETE CASCADE,
    character_id INTEGER REFERENCES characters(id) ON DELETE CASCADE,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind         TEXT NOT NULL,
    content      TEXT NOT NULL DEFAULT '{}',
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected', 'withdrawn')),
    auto         INTEGER NOT NULL DEFAULT 0,
    decided_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at   DATETIME,
    note         TEXT NOT NULL DEFAULT '',
    result       TEXT NOT NULL DEFAULT '{}',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_setting_requests_setting ON setting_requests(setting_id, status);
  CREATE INDEX IF NOT EXISTS idx_setting_requests_char ON setting_requests(character_id);
  -- Background placeholders (2026-12-13): how many dots of each Background a
  -- character had when its blank placeholders were last made in a setting, so
  -- a placeholder the player takes away isn't made again
  CREATE TABLE IF NOT EXISTS character_bg_sync (
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    synced       TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (character_id, setting_id)
  );
`);
// A tie other players may see on their Web (made by Backgrounds on the Web and
// not hidden). Older ties stay private to their character.
try { db.exec('ALTER TABLE character_ties ADD COLUMN shown INTEGER NOT NULL DEFAULT 0'); } catch {}
// A personal Web: a setting a player owns for one character who plays in no
// chronicle's setting (BACKGROUNDS-WEB-PLAN phase 3)
try { db.exec('ALTER TABLE settings ADD COLUMN character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL'); } catch {}
// People and places in a character's life that aren't a Background (a friend,
// a rival, home): no dots, just how they're connected. Drawn on the Web.
db.exec(`
  CREATE TABLE IF NOT EXISTS character_links (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    setting_id   INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL DEFAULT 'knows',
    cast_id      INTEGER REFERENCES setting_cast(id) ON DELETE CASCADE,
    place_id     INTEGER REFERENCES setting_places(id) ON DELETE CASCADE,
    faction_id   INTEGER REFERENCES setting_factions(id) ON DELETE CASCADE,
    note         TEXT NOT NULL DEFAULT '',
    shown        INTEGER NOT NULL DEFAULT 1,
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_character_links_char ON character_links(character_id, setting_id);
`);

// What changes in play about a character's Wonders (js/wonder-rules.js)
try { db.exec(`ALTER TABLE characters ADD COLUMN wonder_state TEXT DEFAULT '{}'`); } catch {}
// A Wonder made with the designer keeps its design (server/wonders.js)
for (const t of ['custom_wonders', 'chronicle_custom_wonders']) { try { db.exec(`ALTER TABLE ${t} ADD COLUMN design TEXT`); } catch {} }

// Wonders in the making (server/wonder-crafts.js). They belong to the character,
// not to a setting: most characters craft with no setting at all.
db.exec(`
  CREATE TABLE IF NOT EXISTS wonder_crafts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    design       TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'proposed',
    state        TEXT NOT NULL DEFAULT '{}',
    override     INTEGER NOT NULL DEFAULT 0,
    st_note      TEXT NOT NULL DEFAULT '',
    created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_wonder_crafts_char ON wonder_crafts(character_id, status);
`);
// A downtime action can work on one, with the choices for that step
try { db.exec(`ALTER TABLE downtime_actions ADD COLUMN craft_id INTEGER REFERENCES wonder_crafts(id) ON DELETE SET NULL`); } catch {}
try { db.exec(`ALTER TABLE downtime_actions ADD COLUMN opts TEXT NOT NULL DEFAULT '{}'`); } catch {}

// Vampires' experience moved into the shared log (builder standard, phase 3)
require('./vampire').migrateLedger(db);

module.exports = db;
