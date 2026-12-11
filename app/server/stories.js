// Stories, chapters and scenes (STORIES-PLAN-2026-12-10).
//
// M20 core p. 384: a chronicle is made of stories (alone, or grouped in story
// arcs); a story of chapters; a chapter of scenes. A chapter is usually one
// session; a session plays a chapter, and an unfinished one carries on into
// the next. A setting set at any level is where the levels below start; NULL
// means "the level above's", and a story's is the chronicle's primary setting.
const db = require('./db');
const Prep = require('./session-prep');
const Cabals = require('./cabals');
const ST = require('./storytellers');
const { sanitizeDate } = require('./setting');

const ARC_STATUS = ['planned', 'running', 'finished'];
const STORY_STATUS = ['planned', 'running', 'finished'];
const CHAPTER_STATUS = ['sketch', 'ready', 'playing', 'played'];
const SCENE_STATUS = ['sketch', 'planned', 'played', 'skipped'];
const SCENE_KINDS = ['scene', 'decision', 'downtime'];

const ids = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.map(Number).filter(n => n > 0) : []; } catch { return []; } };
const txt = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').slice(0, max);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ── Reading ──
const arcRow = (cid, id) => db.prepare('SELECT * FROM story_arcs WHERE id = ? AND chronicle_id = ?').get(id, cid);
const storyRow = (cid, id) => db.prepare('SELECT * FROM stories WHERE id = ? AND chronicle_id = ?').get(id, cid);
const chapterRow = (cid, id) => db.prepare(`SELECT ch.*, s.chronicle_id, s.setting_id AS story_setting FROM chapters ch JOIN stories s ON s.id = ch.story_id
  WHERE ch.id = ? AND s.chronicle_id = ?`).get(id, cid);
const sceneRow = (cid, id) => db.prepare(`SELECT sc.*, ch.story_id, ch.setting_id AS chapter_setting, s.setting_id AS story_setting FROM scenes sc
  JOIN chapters ch ON ch.id = sc.chapter_id JOIN stories s ON s.id = ch.story_id WHERE sc.id = ? AND s.chronicle_id = ?`).get(id, cid);

// The settings a chronicle's stories may use: its primary setting, the
// settings of its world, and any the user may open
function settingsFor(c, userId) {
  const rows = db.prepare(`SELECT id, name, user_id, world_id, calendar_now FROM settings WHERE id = ? OR (world_id IS NOT NULL AND world_id = ?) OR user_id = ?
    ORDER BY name COLLATE NOCASE`).all(c.setting_id || 0, c.world_id || 0, userId);
  return rows.filter(s => s.id === c.setting_id || (c.world_id && s.world_id === c.world_id) || ST.maySetting(s, userId))
    .map(s => ({ id: s.id, name: s.name, primary: s.id === c.setting_id, now: s.calendar_now || '' }));
}
const mayUseSetting = (c, userId, sid) => settingsFor(c, userId).some(s => s.id === sid);

// Names of what scenes refer to, per setting
function nodeNames(settingIds) {
  const out = new Map();
  for (const sid of settingIds) {
    const pick = t => new Map(db.prepare(`SELECT id, name FROM ${t} WHERE setting_id = ?`).all(sid).map(r => [r.id, r.name]));
    out.set(sid, { place: pick('setting_places'), cast: pick('setting_cast'), thread: pick('setting_threads') });
  }
  return out;
}

// The whole structure, as the Storyteller sees it
function tree(c, userId) {
  const arcs = db.prepare('SELECT * FROM story_arcs WHERE chronicle_id = ? ORDER BY sort, id').all(c.id);
  const stories = db.prepare('SELECT * FROM stories WHERE chronicle_id = ? ORDER BY sort, id').all(c.id);
  const sids = stories.map(s => s.id);
  const chapters = sids.length ? db.prepare(`SELECT * FROM chapters WHERE story_id IN (${sids.map(() => '?').join(',')}) ORDER BY sort, id`).all(...sids) : [];
  const cids = chapters.map(ch => ch.id);
  const q = cids.map(() => '?').join(',');
  const scenes = cids.length ? db.prepare(`SELECT * FROM scenes WHERE chapter_id IN (${q}) ORDER BY sort, id`).all(...cids) : [];
  const links = cids.length ? db.prepare(`SELECT * FROM scene_links WHERE chapter_id IN (${q}) ORDER BY id`).all(...cids) : [];
  const played = cids.length ? db.prepare(`SELECT cs.chapter_id, s.id, s.number, s.title, s.status FROM chapter_sessions cs JOIN chronicle_sessions s ON s.id = cs.session_id
    WHERE cs.chapter_id IN (${q}) ORDER BY s.number`).all(...cids) : [];
  const settings = settingsFor(c, userId);
  const setName = new Map(settings.map(s => [s.id, s.name]));
  for (const s of db.prepare('SELECT id, name FROM settings WHERE id IN (SELECT setting_id FROM stories WHERE chronicle_id = ? UNION SELECT setting_id FROM chapters WHERE story_id IN (SELECT id FROM stories WHERE chronicle_id = ?))').all(c.id, c.id)) {
    if (!setName.has(s.id)) setName.set(s.id, s.name);
  }
  const eff = new Map();
  const effStory = s => s.setting_id || c.setting_id || null;
  const storyById = new Map(stories.map(s => [s.id, s]));
  const effChapter = ch => ch.setting_id || effStory(storyById.get(ch.story_id));
  const chapterById = new Map(chapters.map(ch => [ch.id, ch]));
  for (const sc of scenes) eff.set(sc.id, sc.setting_id || effChapter(chapterById.get(sc.chapter_id)));
  const names = nodeNames([...new Set([...eff.values()].filter(Boolean))]);
  const sceneOut = sc => {
    const sid = eff.get(sc.id), n = names.get(sid);
    return { id: sc.id, chapter_id: sc.chapter_id, title: sc.title, kind: sc.kind, status: sc.status,
      setting_id: sc.setting_id, setting: sid, setting_name: setName.get(sid) || '',
      place_id: sc.place_id, place: sc.place_id ? (n?.place.get(sc.place_id) || null) : null,
      cast: ids(sc.cast_ids).map(id => ({ id, name: n?.cast.get(id) || null })),
      threads: ids(sc.thread_ids).map(id => ({ id, name: n?.thread.get(id) || null })),
      public_text: sc.public_text, notes: sc.notes, at_date: sc.at_date, at_time: sc.at_time, duration_min: sc.duration_min,
      x: sc.x, y: sc.y, sort: sc.sort, session_id: sc.session_id ?? null };
  };
  const chapterOut = ch => ({ id: ch.id, story_id: ch.story_id, title: ch.title, summary: ch.summary, notes: ch.notes, status: ch.status,
    setting_id: ch.setting_id, setting: effChapter(ch), setting_name: setName.get(effChapter(ch)) || '', start_date: ch.start_date, sort: ch.sort,
    sessions: played.filter(p => p.chapter_id === ch.id).map(p => ({ id: p.id, number: p.number, title: p.title, status: p.status })),
    scenes: scenes.filter(sc => sc.chapter_id === ch.id).map(sceneOut),
    links: links.filter(l => l.chapter_id === ch.id).map(l => ({ id: l.id, from: l.from_scene, to: l.to_scene, label: l.label, chosen: !!l.chosen })) });
  const storyOut = s => ({ id: s.id, arc_id: s.arc_id, title: s.title, summary: s.summary, notes: s.notes, status: s.status,
    setting_id: s.setting_id, setting: effStory(s), setting_name: setName.get(effStory(s)) || '', sort: s.sort,
    cabals: Cabals.ofStory(s.id),
    chapters: chapters.filter(ch => ch.story_id === s.id).map(chapterOut) });
  return {
    chronicle: { id: c.id, name: c.name, setting_id: c.setting_id, setting_name: setName.get(c.setting_id) || '', world_id: c.world_id || null,
      cabals: Cabals.ofChronicle(c.id).map(x => ({ id: x.id, name: x.name })) },
    arcs: arcs.map(a => ({ id: a.id, title: a.title, summary: a.summary, notes: a.notes, status: a.status, sort: a.sort })),
    stories: stories.map(storyOut), settings,
  };
}

// What players see: what has been played. Titles and players' summaries of
// arcs, stories and chapters that have begun, and the scenes played.
function playerTree(c) {
  const full = tree(c, 0);
  const chapters = s => s.chapters.filter(ch => ch.status === 'playing' || ch.status === 'played').map(ch => ({
    id: ch.id, title: ch.title, summary: ch.summary, status: ch.status, sessions: ch.sessions.map(x => ({ number: x.number, title: x.title })),
    scenes: ch.scenes.filter(sc => sc.status === 'played').map(sc => ({ id: sc.id, title: sc.title, kind: sc.kind, public_text: sc.public_text, at_date: sc.at_date, at_time: sc.at_time })),
  }));
  const stories = full.stories.map(s => ({ id: s.id, arc_id: s.arc_id, title: s.title, summary: s.summary, status: s.status, cabals: s.cabals, chapters: chapters(s) }))
    .filter(s => s.chapters.length);
  const arcIds = new Set(stories.map(s => s.arc_id).filter(Boolean));
  return {
    chronicle: { id: c.id, name: c.name, world_id: c.world_id || null,
      cabals: Cabals.ofChronicle(c.id).map(x => Cabals.out(x)).map(x => ({ id: x.id, name: x.name, description: x.description,
        members: x.members.filter(m => m.chronicle_id === c.id).map(m => m.name) })) },
    arcs: full.arcs.filter(a => arcIds.has(a.id)).map(a => ({ id: a.id, title: a.title, summary: a.summary, status: a.status })),
    stories,
  };
}

// ── Checking input ──
function pickSetting(b, c, userId) {
  if (!has(b, 'setting_id')) return { skip: true };
  if (b.setting_id === null || b.setting_id === '' || b.setting_id === 0) return { value: null };
  const sid = parseInt(b.setting_id, 10);
  if (!mayUseSetting(c, userId, sid)) return { error: 'That setting is not one this chronicle can use.' };
  return { value: sid };
}
function clean(kind, b, prev, c, userId) {
  const out = {};
  if (has(b, 'title') || !prev) {
    const t = txt(b.title, 160).trim();
    if (!t) return { error: 'It needs a title.' };
    out.title = t;
  }
  for (const [k, max] of [['summary', 8000], ['notes', 20000], ['public_text', 8000]]) {
    if (has(b, k) && (k !== 'public_text' || kind === 'scene') && (k !== 'summary' || kind !== 'scene')) out[k] = txt(b[k], max).trim();
  }
  const statuses = { arc: ARC_STATUS, story: STORY_STATUS, chapter: CHAPTER_STATUS, scene: SCENE_STATUS }[kind];
  if (has(b, 'status')) { if (!statuses.includes(b.status)) return { error: 'Unknown status.' }; out.status = b.status; }
  if (has(b, 'sort')) out.sort = parseInt(b.sort, 10) || 0;
  if (kind !== 'arc') {
    const s = pickSetting(b, c, userId);
    if (s.error) return s;
    if (!s.skip) out.setting_id = s.value;
  }
  if (kind === 'story' && has(b, 'arc_id')) {
    if (b.arc_id === null || b.arc_id === '' || b.arc_id === 0) out.arc_id = null;
    else { const a = arcRow(c.id, parseInt(b.arc_id, 10)); if (!a) return { error: 'No such story arc.' }; out.arc_id = a.id; }
  }
  if (kind === 'chapter' && has(b, 'start_date')) {
    const d = sanitizeDate(b.start_date); if (d === undefined) return { error: 'That is not a real date.' }; out.start_date = d;
  }
  if (kind === 'scene') {
    if (has(b, 'kind')) { if (!SCENE_KINDS.includes(b.kind)) return { error: 'Unknown kind of scene.' }; out.kind = b.kind; }
    if (has(b, 'at_date')) { const d = sanitizeDate(b.at_date); if (d === undefined) return { error: 'That is not a real date.' }; out.at_date = d; }
    if (has(b, 'at_time')) {
      const t = String(b.at_time || '').trim();
      if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return { error: 'Give the time as HH:MM, e.g. 21:30.' };
      out.at_time = t;
    }
    if (has(b, 'duration_min')) out.duration_min = Math.max(0, Math.min(60 * 24 * 60, parseInt(b.duration_min, 10) || 0));
    for (const k of ['x', 'y']) if (has(b, k)) out[k] = b[k] === null ? null : Number.isFinite(+b[k]) ? Math.round(+b[k]) : null;
  }
  return { value: out };
}

// A scene's place, NPCs and threads must be in its setting
function checkRefs(b, settingId, out) {
  const inS = (table, id) => settingId && db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND setting_id = ?`).get(id, settingId);
  if (has(b, 'place_id')) {
    if (!b.place_id) out.place_id = null;
    else { const id = parseInt(b.place_id, 10); if (!inS('setting_places', id)) return 'That place is not in the scene’s setting.'; out.place_id = id; }
  }
  for (const [k, table, label] of [['cast_ids', 'setting_cast', 'NPC'], ['thread_ids', 'setting_threads', 'thread']]) {
    if (!has(b, k)) continue;
    const list = [...new Set((Array.isArray(b[k]) ? b[k] : []).map(Number).filter(n => n > 0))].slice(0, 40);
    if (list.some(id => !inS(table, id))) return `That ${label} is not in the scene’s setting.`;
    out[k] = JSON.stringify(list);
  }
  return '';
}

const effectiveScene = (c, sc, chapterSetting, storySetting) => sc.setting_id || chapterSetting || storySetting || c.setting_id || null;

// ── Sessions play chapters ──
// Which chapter a new session plays: the one asked for, a new one, the one
// in progress, or the next one waiting. With no stories yet, a first story
// and chapter are made.
function chapterForSession(c, body = {}) {
  if (body.chapter_id) {
    const ch = chapterRow(c.id, parseInt(body.chapter_id, 10));
    if (!ch) return { error: 'No such chapter in this chronicle.' };
    return { id: ch.id };
  }
  const newChapter = (storyId, title) => {
    const n = db.prepare('SELECT COUNT(*) n, COALESCE(MAX(sort), -1) m FROM chapters WHERE story_id = ?').get(storyId);
    return Number(db.prepare(`INSERT INTO chapters (story_id, title, status, sort) VALUES (?, ?, 'sketch', ?)`).run(storyId, title || `Chapter ${n.n + 1}`, n.m + 1).lastInsertRowid);
  };
  if (body.new_chapter) {
    let storyId = parseInt(body.new_chapter.story_id, 10);
    if (storyId && !storyRow(c.id, storyId)) return { error: 'No such story in this chronicle.' };
    if (!storyId) storyId = latestStory(c) || firstStory(c);
    return { id: newChapter(storyId, txt(body.new_chapter.title, 160).trim()) };
  }
  const playing = db.prepare(`SELECT ch.id FROM chapters ch JOIN stories s ON s.id = ch.story_id WHERE s.chronicle_id = ? AND ch.status = 'playing'
    ORDER BY s.sort, s.id, ch.sort, ch.id LIMIT 1`).get(c.id);
  if (playing) return { id: playing.id };
  const next = db.prepare(`SELECT ch.id FROM chapters ch JOIN stories s ON s.id = ch.story_id WHERE s.chronicle_id = ? AND ch.status IN ('sketch','ready')
    AND s.status != 'finished' ORDER BY (s.status = 'running') DESC, s.sort, s.id, ch.sort, ch.id LIMIT 1`).get(c.id);
  if (next) return { id: next.id };
  return { id: newChapter(latestStory(c) || firstStory(c)) };
}
const latestStory = c => db.prepare(`SELECT id FROM stories WHERE chronicle_id = ? AND status != 'finished' ORDER BY (status = 'running') DESC, sort, id LIMIT 1`).get(c.id)?.id;
const firstStory = c => Number(db.prepare(`INSERT INTO stories (chronicle_id, title, status) VALUES (?, ?, 'running')`).run(c.id, c.name || 'The story').lastInsertRowid);

// Mark a chapter (and its story and arc) as being played in a session
function startChapter(c, chapterId, sessionId) {
  db.prepare('INSERT OR IGNORE INTO chapter_sessions (chapter_id, session_id) VALUES (?, ?)').run(chapterId, sessionId);
  db.prepare(`UPDATE chapters SET status = 'playing' WHERE id = ?`).run(chapterId);
  const ch = db.prepare('SELECT story_id FROM chapters WHERE id = ?').get(chapterId);
  db.prepare(`UPDATE stories SET status = 'running' WHERE id = ? AND status = 'planned'`).run(ch.story_id);
  const arc = db.prepare('SELECT arc_id FROM stories WHERE id = ?').get(ch.story_id)?.arc_id;
  if (arc) db.prepare(`UPDATE story_arcs SET status = 'running' WHERE id = ? AND status = 'planned'`).run(arc);
}

// When a session ends its chapter is played, unless it is to carry on
function endChapter(sessionId, finished) {
  for (const r of db.prepare('SELECT chapter_id FROM chapter_sessions WHERE session_id = ?').all(sessionId)) {
    if (finished) db.prepare(`UPDATE chapters SET status = 'played' WHERE id = ? AND status = 'playing'`).run(r.chapter_id);
  }
}

// A scene is played in a session (phase 3): it becomes the session's current
// scene and is marked played; the branch followed to it is marked taken; a
// scene marker goes in the session's notes; its place, NPCs and threads come
// into play when it is in the chronicle's own setting; and a session with no
// in-game date yet takes the scene's. Returns { error } or what was done.
function playScene(c, s, sceneId, linkId = null) {
  const row = sceneRow(c.id, sceneId);
  if (!row) return { error: 'Scene not found.' };
  let link = null;
  if (linkId) {
    link = db.prepare('SELECT * FROM scene_links WHERE id = ? AND to_scene = ?').get(linkId, row.id);
    if (!link) return { error: 'That branch does not lead to this scene.' };
  }
  const sc = tree(c, 0).stories.flatMap(x => x.chapters).flatMap(ch => ch.scenes).find(x => x.id === row.id);
  let inPlay = 0;
  const here = !!c.setting_id && sc.setting === c.setting_id;
  db.transaction(() => {
    if (link) {
      db.prepare('UPDATE scene_links SET chosen = 1 WHERE id = ?').run(link.id);
      db.prepare(`UPDATE scenes SET status = 'played', session_id = IFNULL(session_id, ?) WHERE id = ? AND status != 'played'`).run(s.id, link.from_scene);
    }
    db.prepare(`UPDATE scenes SET status = 'played', session_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(s.id, row.id);
    db.prepare('UPDATE chronicle_sessions SET scene_id = ? WHERE id = ?').run(row.id, s.id);
    if (!s.ingame_start && row.at_date) db.prepare('UPDATE chronicle_sessions SET ingame_start = ? WHERE id = ?').run(row.at_date, s.id);
    // A scene from another chapter brings that chapter into the session too
    if (!db.prepare('SELECT 1 FROM chapter_sessions WHERE chapter_id = ? AND session_id = ?').get(row.chapter_id, s.id)) startChapter(c, row.chapter_id, s.id);
    db.prepare(`INSERT INTO session_notes (session_id, kind, title, body) VALUES (?, 'scene', ?, '')`).run(s.id, row.title.slice(0, 200));
    if (here) {
      const want = [...(sc.place_id ? [['place', sc.place_id]] : []), ...sc.cast.map(k => ['cast', k.id]), ...sc.threads.map(t => ['thread', t.id])];
      const had = new Set(Prep.list(c.id, s.id, c.setting_id).map(n => `${n.kind}:${n.id}`));
      for (const [kind, id] of want) {
        if (had.has(`${kind}:${id}`)) continue;
        if (!Prep.set(c.id, s.id, c.setting_id, { kind, id, on: true })) inPlay++;
      }
    }
  })();
  return { scene_id: row.id, in_play: inPlay, elsewhere: !here && !!(sc.place_id || sc.cast.length || sc.threads.length) };
}

const sessionChapter = sessionId => db.prepare(`SELECT ch.id, ch.title, ch.status, s.id AS story_id, s.title AS story FROM chapter_sessions cs
  JOIN chapters ch ON ch.id = cs.chapter_id JOIN stories s ON s.id = ch.story_id WHERE cs.session_id = ? ORDER BY ch.id DESC LIMIT 1`).get(sessionId) || null;

module.exports = { playScene, ARC_STATUS, STORY_STATUS, CHAPTER_STATUS, SCENE_STATUS, SCENE_KINDS, tree, playerTree, settingsFor, clean, checkRefs,
  arcRow, storyRow, chapterRow, sceneRow, effectiveScene, chapterForSession, startChapter, endChapter, sessionChapter, nodeNames };
