// A world's timeline (TIMELINE-PLAN-2026-12-08).
//
// Two sources: Event entries in the world's encyclopedia (a date in
// content.when), and events read from what the app already keeps: chronicles
// beginning and ending, sessions, deaths, faction goals completed or failed,
// one-off calendar events in a setting. Nothing here is stored; the timeline
// is built on each request.
//
// Who sees what: approvers and owners everything. Everyone else sees entries
// that aren't hidden, and automatic events only when what they concern is
// public (a chronicle, its sessions, a player character's death) or has been
// revealed to some player (a setting's NPC, goal or calendar event). Stories
// show to everyone once some of them has been played, spanning what has been
// played; approvers also see stories still to come, spanning what is planned.
// Played scenes show with their players' text only.
const db = require('./db');
const W = require('./wiki');
const Worlds = require('./worlds');
const Stories = require('./stories');
// [[target|Label]] in story text reads as its label here
const plainLinks = s => String(s || '').replace(/\[\[([^\]|]{1,120})(?:\|([^\]]{1,120}))?\]\]/g, (m, t, l) => (l || t).trim());

const KINDS = {
  event:     'Events',
  chronicle: 'Chronicles',
  session:   'Sessions',
  death:     'Deaths',
  faction:   'Faction moves',
  calendar:  'Setting calendar',
  story:     'Stories',
  scene:     'Scenes played',
};

const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

// Lines: the world, each setting, each chronicle without a setting
function lanes(wid) {
  const settings = db.prepare('SELECT id, name, year, calendar_now, calendar_start, archived FROM settings WHERE world_id = ? ORDER BY name COLLATE NOCASE').all(wid);
  const chrons = db.prepare('SELECT id, name, setting_id, is_active FROM chronicles WHERE world_id = ? ORDER BY name COLLATE NOCASE').all(wid);
  const out = [{ id: 'world', label: 'The world', kind: 'world', chronicles: [], now: '' }];
  for (const s of settings) {
    out.push({ id: `s:${s.id}`, sid: s.id, label: s.name, kind: 'setting', now: s.calendar_now || '', archived: !!s.archived,
      chronicles: chrons.filter(c => c.setting_id === s.id).map(c => c.name) });
  }
  // A chronicle whose setting is in another world (or none) gets its own line
  const here = new Set(settings.map(s => s.id));
  for (const c of chrons.filter(c => !c.setting_id || !here.has(c.setting_id))) {
    out.push({ id: `c:${c.id}`, cid: c.id, label: c.name, kind: 'chronicle', now: '', chronicles: [c.name] });
  }
  return { lanes: out, settings, chrons, laneOfChron: c => (c.setting_id && here.has(c.setting_id) ? `s:${c.setting_id}` : `c:${c.id}`) };
}

// Pages about things (subject -> page id), as this role may see them
function subjects(wid, secrets) {
  const rows = db.prepare(`SELECT page_id, subject, hidden FROM world_pages WHERE world_id = ? AND subject IS NOT NULL AND deleted = 0`).all(wid);
  return new Map(rows.filter(r => secrets || !r.hidden).map(r => [r.subject, r.page_id]));
}

function build(wid, role) {
  const all = Worlds.rank(role) >= Worlds.rank('approver');
  const L = lanes(wid);
  const sids = L.settings.map(s => s.id);
  const sidSet = new Set(sids);
  const pages = subjects(wid, all);
  const events = [];
  const push = e => {
    const page = e.page || (e.subject ? pages.get(e.subject) || null : null);
    if (!e.date || !W.dateRange(e.date)) { if (e.undated && all) events.push({ ...e, page, date: '', end: '' }); return; }
    if (e.end && !W.dateRange(e.end)) e.end = '';
    delete e.undated;
    events.push({ ...e, page, end: e.end || '' });
  };

  // ── Entries ──
  const { list } = W.effective(wid, { secrets: all });
  for (const p of list) {
    if (!p.when?.date) continue;
    const lane = p.when.sid && sidSet.has(p.when.sid) ? `s:${p.when.sid}` : 'world';
    push({ id: `p:${p.id}`, kind: 'event', lane, date: p.when.date, end: p.when.end || '', title: p.title, summary: p.summary || '',
      page: p.id, type: p.type, hidden: !!p.world?.hidden });
  }
  // Automatic events an entry already tells (same subject, and an Event) give way to it
  const told = new Set(list.filter(p => p.when?.date && p.subject).map(p => p.subject));

  // ── Reveals: what some player of each setting has been told ──
  const revealed = new Set();
  if (sids.length) {
    for (const r of db.prepare(`SELECT DISTINCT setting_id, entity_kind, entity_id FROM setting_reveals WHERE setting_id IN (${sids.map(() => '?').join(',')})`).all(...sids)) {
      revealed.add(`${r.entity_kind}:${r.setting_id}:${r.entity_id}`);
    }
  }
  const sees = key => all || revealed.has(key);
  const settingName = new Map(L.settings.map(s => [s.id, s.name]));

  // ── Chronicles and sessions ──
  for (const c of L.chrons) {
    const lane = L.laneOfChron(c);
    const sess = db.prepare(`SELECT number, title, ingame_start, ingame_end FROM chronicle_sessions WHERE chronicle_id = ? ORDER BY number`).all(c.id);
    const dated = sess.filter(s => s.ingame_start);
    const st = c.setting_id ? L.settings.find(s => s.id === c.setting_id) : null;
    const began = dated.map(s => s.ingame_start).sort()[0] || st?.calendar_start || '';
    push({ id: `chron:${c.id}:begin`, kind: 'chronicle', lane, date: began, title: `${c.name} begins`, summary: '', subject: `chronicle:${c.id}`, chronicle: c.name });
    if (!c.is_active && dated.length) {
      const ended = dated.map(s => s.ingame_end || s.ingame_start).sort().pop();
      push({ id: `chron:${c.id}:end`, kind: 'chronicle', lane, date: ended, title: `${c.name} ends`, summary: '', subject: `chronicle:${c.id}`, chronicle: c.name });
    }
    for (const s of dated) {
      push({ id: `sess:${c.id}:${s.number}`, kind: 'session', lane, date: s.ingame_start, end: s.ingame_end && s.ingame_end !== s.ingame_start ? s.ingame_end : '',
        title: `${c.name}, session ${s.number}${s.title ? `: ${s.title}` : ''}`, summary: '', subject: `chronicle:${c.id}`, chronicle: c.name });
    }
  }

  // ── Stories and the scenes played (STORIES-PLAN-2026-12-10, phase 3) ──
  for (const c of L.chrons) {
    const lane = L.laneOfChron(c);
    const laneOf = sid => (sid && sidSet.has(sid) ? `s:${sid}` : lane);
    for (const st of Stories.tree({ ...c, world_id: wid }, 0).stories) {
      const chs = st.chapters, played = chs.filter(ch => ch.status === 'playing' || ch.status === 'played');
      const playedScenes = chs.flatMap(ch => ch.scenes.filter(sc => sc.status === 'played').map(sc => ({ sc, ch })));
      const span = list => { const d = list.filter(Boolean).filter(x => W.dateRange(x)).sort((a, b) => W.dateRange(a)[0] - W.dateRange(b)[0]); return d.length ? [d[0], d[d.length - 1]] : null; };
      const shown = played.length ? span([...played.map(ch => ch.start_date), ...playedScenes.map(x => x.sc.at_date)]) : null;
      const planned = span([...chs.map(ch => ch.start_date), ...chs.flatMap(ch => ch.scenes.map(sc => sc.at_date))]);
      const range = all ? (planned || shown) : shown;
      if (range && !told.has(`story:${c.id}:${st.id}`)) {
        push({ id: `story:${st.id}`, kind: 'story', lane: laneOf(st.setting), date: range[0], end: range[1] !== range[0] ? range[1] : '', title: st.title,
          summary: plainLinks(st.summary), subject: `story:${c.id}:${st.id}`, chronicle: c.name, cid: c.id, story_id: st.id, hidden: !played.length });
      }
      for (const { sc, ch } of playedScenes) {
        if (!sc.at_date || told.has(`scene:${c.id}:${sc.id}`)) continue;
        push({ id: `scene:${sc.id}`, kind: 'scene', lane: laneOf(sc.setting), date: sc.at_date, title: sc.title, summary: plainLinks(sc.public_text),
          subject: `scene:${c.id}:${sc.id}`, chronicle: c.name, cid: c.id, story_id: st.id, chapter_id: ch.id, story: st.title });
      }
    }
  }

  // ── Deaths ──
  if (sids.length) {
    const inS = `IN (${sids.map(() => '?').join(',')})`;
    for (const k of db.prepare(`SELECT k.id, k.setting_id, k.name, k.role, k.died_on, f.name AS faction FROM setting_cast k
        LEFT JOIN setting_factions f ON f.id = k.faction_id WHERE k.setting_id ${inS} AND k.status = 'dead'`).all(...sids)) {
      if (!sees(`cast:${k.setting_id}:${k.id}`)) continue;
      push({ id: `cast:${k.id}:death`, kind: 'death', lane: `s:${k.setting_id}`, date: k.died_on, undated: true, title: `${k.name} dies`,
        summary: k.role || '', subject: `cast:${k.setting_id}:${k.id}`, faction: k.faction || '' });
    }
  }
  const chronIds = L.chrons.map(c => c.id);
  if (chronIds.length) {
    for (const ch of db.prepare(`SELECT id, name, chronicle_id, is_npc, died_on FROM characters WHERE health_dead = 1 AND chronicle_id IN (${chronIds.map(() => '?').join(',')})`).all(...chronIds)) {
      if (ch.is_npc && !all) continue;
      const c = L.chrons.find(x => x.id === ch.chronicle_id);
      push({ id: `char:${ch.id}:death`, kind: 'death', lane: L.laneOfChron(c), date: ch.died_on, undated: true, title: `${ch.name} dies`,
        summary: ch.is_npc ? `An NPC in ${c.name}` : `A player character in ${c.name}`, subject: `character:${ch.id}`, chronicle: c.name });
    }
  }

  // ── Faction goals and calendar events ──
  if (sids.length) {
    const inS = `IN (${sids.map(() => '?').join(',')})`;
    for (const g of db.prepare(`SELECT g.id, g.setting_id, g.title, g.public_text, g.status, g.completed_on, g.faction_id, f.name AS faction FROM setting_goals g
        JOIN setting_factions f ON f.id = g.faction_id WHERE g.setting_id ${inS} AND g.status IN ('complete', 'failed') AND g.completed_on != ''`).all(...sids)) {
      if (!sees(`goal:${g.setting_id}:${g.id}`)) continue;
      push({ id: `goal:${g.id}`, kind: 'faction', lane: `s:${g.setting_id}`, date: g.completed_on,
        title: `${g.faction} ${g.status === 'complete' ? 'achieves' : 'fails at'}: ${g.title}`,
        summary: g.public_text || '', subject: `faction:${g.setting_id}:${g.faction_id}`, faction: g.faction });
    }
    for (const ev of db.prepare(`SELECT e.id, e.setting_id, e.date, e.end_date, e.title, e.public_text, e.body, f.name AS faction, e.faction_id FROM setting_events e
        LEFT JOIN setting_factions f ON f.id = e.faction_id WHERE e.setting_id ${inS} AND e.repeat = 'none'`).all(...sids)) {
      if (!sees(`event:${ev.setting_id}:${ev.id}`)) continue;
      const subject = `sevent:${ev.setting_id}:${ev.id}`;
      if (told.has(subject)) continue;
      push({ id: `sev:${ev.id}`, kind: 'calendar', lane: `s:${ev.setting_id}`, date: ev.date, end: ev.end_date || '', title: ev.title,
        summary: all ? (ev.body || ev.public_text || '') : (ev.public_text || ''), subject, faction: ev.faction || '' });
    }
  }

  for (const e of events) {
    const r = e.date ? W.dateRange(e.date) : null;
    const r2 = e.end ? W.dateRange(e.end) : null;
    e.from = r ? r[0] : null; e.to = r ? (r2 ? r2[1] : r[1]) : null;
    if (e.lane.startsWith('s:')) e.setting = settingName.get(+e.lane.slice(2)) || '';
  }
  events.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity) || a.title.localeCompare(b.title));
  return {
    lanes: L.lanes.map(l => ({ ...l, now_day: l.now && W.dateRange(l.now) ? W.dateRange(l.now)[0] : null })),
    events, kinds: KINDS,
    factions: [...new Set(events.map(e => e.faction).filter(Boolean))].sort(),
  };
}

// What happened elsewhere in the world while a setting moves from one day to
// another: other settings' lines and the world line, (from, to]. For the
// Storyteller's turn review, so everything they may see.
function elsewhere(wid, sid, from, to) {
  const a = W.dateRange(from), b = W.dateRange(to);
  if (!a || !b) return [];
  const t = build(wid, 'owner');
  return t.events.filter(e => e.from !== null && e.lane !== `s:${sid}` && e.kind !== 'session' && e.kind !== 'scene'
    && e.to > a[1] && e.from <= b[1])
    .map(e => ({ id: e.id, kind: e.kind, kind_label: KINDS[e.kind], lane: e.lane, line: t.lanes.find(l => l.id === e.lane)?.label || '',
      date: e.date, end: e.end, title: e.title, summary: e.summary, page: e.page, hidden: !!e.hidden }));
}

module.exports = { build, elsewhere, KINDS };
