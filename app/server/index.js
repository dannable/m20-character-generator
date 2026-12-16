const express       = require('express');
const session       = require('express-session');
const path          = require('path');
const db            = require('./db');
const SQLiteStore   = require('./session-store');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Startup security checks ───────────────────────────────────────────────────
const DEFAULT_SECRET = 'mage-ascension-secret-change-me';
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === DEFAULT_SECRET) {
  console.error('\n  ⚠️  SECURITY WARNING: SESSION_SECRET is not set or uses the default value.');
  console.error('      All session tokens can be forged. Set a strong random secret in production.\n');
}

// ── Trust reverse proxy (nginx) — required for correct IP in rate limiting ────
app.set('trust proxy', 1);

// The Discord interactions endpoint must verify a signature over the exact bytes
// Discord sent, so keep the raw body for that one route.
app.use(express.json({ limit: '2mb', verify: (req, res, buf) => {
  if (req.originalUrl.startsWith('/api/discord/interactions')) req.rawBody = buf;
} }));

// ── Sessions ─────────────────────────────────────────────────────────────────
app.use(session({
  store:  new SQLiteStore(db),
  secret: process.env.SESSION_SECRET || DEFAULT_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    // secure: true sends cookies only over HTTPS. Enable when behind an HTTPS proxy.
    secure:   process.env.SESSION_SECURE === 'true',
    // maxAge is NOT set here — default is a session cookie (expires on browser close).
    // The login route sets maxAge to 30 days when "stay signed in" is requested.
    sameSite: 'lax',
  },
}));

// ── Daily visit tracking ──────────────────────────────────────────────────────
// Records each signed-in user once per UTC day (table daily_visits, see db.js).
// The in-memory set means a single INSERT per user per day rather than a write
// on every API call; it is rebuilt harmlessly after a restart.
const recordVisit = db.prepare(`INSERT OR IGNORE INTO daily_visits (day, user_id, role) VALUES (?, ?, ?)`);
const seenToday   = new Set();
let   seenDay     = '';
app.use((req, res, next) => {
  const uid = req.session && req.session.userId;
  if (uid && req.path.startsWith('/api/')) {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== seenDay) { seenDay = day; seenToday.clear(); }
    if (!seenToday.has(uid)) {
      seenToday.add(uid);
      try { recordVisit.run(day, uid, req.session.role || 'user'); }
      catch (e) { console.error('visit tracking:', e.message); }
    }
  }
  next();
});

// ── Auth middleware ───────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Authentication required' });
  next();
}

// ── Static files ──────────────────────────────────────────────────────────────
// dist/ holds minified copies written by scripts/build-dist.js at image build
// time; each is served only while its source in public/ is unchanged (README,
// "Minified assets"). Absent in local development.
app.use(require('./dist-static')(path.join(__dirname, '..', 'public'), path.join(__dirname, '..', 'dist')));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',       require('./routes/discord'));
app.use('/api/discord',    require('./routes/discord-interactions'));
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/admin',      require('./routes/admin'));
app.use('/api/wizard',     require('./routes/wizard'));
// A character's personal Web, and the player routes on it (before the
// character routes, which would otherwise claim /:id/...)
app.use('/api/characters', requireAuth, require('./routes/personal-web'));
app.use('/api/characters', requireAuth, require('./routes/setting-players'));
app.use('/api/characters', requireAuth, require('./routes/wonder-crafts'));
app.use('/api/characters', requireAuth, require('./routes/characters'));
app.use('/api/chronicles', requireAuth, require('./routes/chronicles'));
app.use('/api/chronicles', requireAuth, require('./routes/sessions'));
app.use('/api/chronicles', requireAuth, require('./routes/stories'));
app.use('/api/chronicles', requireAuth, require('./routes/chronicle-map'));
app.use(['/api/worlds/:wid/cabals', '/api/chronicles/:id/cabals'], requireAuth);   // only these: a bare /api mount would close the public share links
app.use('/api', require('./routes/cabals'));
app.use('/api/chronicles', requireAuth, require('./routes/chronicle-discord'));
// Player routes first: they live under /:id/setting/player, which the
// Storyteller's workspace mount would otherwise claim
app.use('/api/chronicles', requireAuth, require('./routes/setting-players'));
app.use('/api/chronicles', requireAuth, require('./routes/living-settings').chronicleRouter);
app.use('/api/living-settings', requireAuth, require('./routes/living-settings').settingsRouter);
app.use('/api/settings',  requireAuth, require('./routes/settings'));
app.use('/api/transfers', requireAuth, require('./routes/transfers'));
app.use('/api/worlds',    requireAuth, require('./routes/worlds'));
app.use('/api/codex',     requireAuth, require('./routes/codex'));
app.use('/api/wiki',      requireAuth, require('./routes/wiki'));
app.use('/api/feedback',  requireAuth, require('./routes/feedback'));
app.use('/api/export',     require('./routes/export'));
app.use('/api/share',      require('./routes/share'));
const rotesRouter = require('./routes/rotes');
app.use('/api', rotesRouter);
app.use('/api/custom', requireAuth, require('./routes/custom_content'));

// Health check (no auth)
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'M20 Character Generator' }));

// An unknown API address says so, instead of answering with the page below
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Global error handler
app.use((err, req, res, _next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

// Build the encyclopedia now, so the first request for it doesn't stall others
try { require('./codex').entries(); } catch (err) { console.error('Encyclopedia build failed:', err); }
// Chronicles already in a world: copy their own merits, flaws and so on into its encyclopedia once
try { const n = require('./world-rules').backfill(); if (n) console.log(`Copied ${n} chronicle(s)' custom content into their worlds' encyclopedias`); } catch (err) { console.error('World import failed:', err); }

app.listen(PORT, '0.0.0.0', () => {
  console.log(`M20 Character Generator running on port ${PORT}`);
});
