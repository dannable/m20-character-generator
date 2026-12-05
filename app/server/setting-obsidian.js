'use strict';
// Export a setting as an Obsidian vault: a .zip of Markdown notes, one per
// faction, NPC, place and thread, with an index note for the city
// (WEB-PLAN-2026-12-04.md, step 7b). It works from what the JSON export
// gathers (setting-transfer.js), so the two always carry the same things.
//
// Every tie becomes a [[wiki-link]]: story links, faction standing and the
// structural ties (leader, member of, part of, holds, contested by). Player
// characters are not notes; ties to them are named in plain text. The
// Storyteller's own notes come along, under their own heading.
//
// Filenames are made safe for Obsidian, Windows and macOS, and unique across
// the whole vault (case-insensitively), so a [[link]] by name never lands on
// the wrong note; links always use the real filename.
const Transfer = require('./setting-transfer');
const Web = require('./setting-web');
const { zip } = require('./zip-store');

const KINDS = {
  faction: { folder: 'Factions', label: 'Faction', tag: 'faction' },
  cast:    { folder: 'NPCs',     label: 'NPC',     tag: 'npc' },
  place:   { folder: 'Places',   label: 'Place',   tag: 'place' },
  thread:  { folder: 'Threads',  label: 'Thread',  tag: 'thread' },
};
const ATTACHMENTS = 'Attachments';
const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const NAME_MAX = 100;

// ── Text helpers ─────────────────────────────────────────────────────────────
const one = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const block = s => String(s ?? '').replace(/\r\n?/g, '\n').trim();
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const signed = v => (v > 0 ? '+' + v : v < 0 ? '−' + Math.abs(v) : '0');

// A filename Obsidian, Windows and macOS all accept (without its extension)
function safeName(name) {
  let s = String(name ?? '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|#^[\]]/g, '-')     // path separators, Windows' reserved, Obsidian's link syntax
    .replace(/\s+/g, ' ').trim()
    .replace(/^[.\s]+/, '');                 // a leading dot hides the note in Obsidian
  s = Array.from(s).slice(0, NAME_MAX).join('').replace(/[.\s]+$/, '');  // Windows drops trailing dots and spaces
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s += '_';
  return s || 'Untitled';
}

// YAML frontmatter; empty values are left out. A value is a string, number,
// boolean or a list of strings.
function frontmatter(obj) {
  const q = v => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(String(v)));
  const lines = ['---'];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (Array.isArray(v)) { lines.push(`${k}:`); for (const x of v) lines.push(`  - ${q(x)}`); }
    else lines.push(`${k}: ${q(v)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

// Obsidian tags: letters, digits, _ - and /; not only digits
function tagify(t) {
  const s = one(t).replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_\-/]/gu, '');
  return s && !/^[\d/_-]+$/.test(s) ? s : '';
}

// ── The vault ────────────────────────────────────────────────────────────────
// data: what Transfer.exportSetting returns. Returns [{ name, data }] with
// paths inside the vault's own folder.
function buildVault(data) {
  const st = data.setting || {};
  const files = [];
  const taken = new Set();
  const claim = (want, qualifier) => {
    const base = safeName(want);
    const tries = [base, ...(qualifier ? [`${base} (${qualifier})`] : [])];
    for (const t of tries) if (!taken.has(t.toLowerCase())) { taken.add(t.toLowerCase()); return t; }
    const stem = tries[tries.length - 1].replace(/\)$/, '');
    for (let n = 2; ; n++) {
      const t = qualifier ? `${stem} ${n})` : `${base} (${n})`;
      if (!taken.has(t.toLowerCase())) { taken.add(t.toLowerCase()); return t; }
    }
  };

  const root = safeName(st.name || 'Setting');
  const indexBase = claim(st.name || 'Setting');

  // Every node gets its note's filename first, so links can point at it
  const nodes = { faction: new Map(), cast: new Map(), place: new Map(), thread: new Map() };
  const lists = { faction: data.factions || [], cast: data.cast || [], place: data.places || [], thread: data.threads || [] };
  for (const kind of Object.keys(KINDS)) {
    for (const r of lists[kind]) nodes[kind].set(Number(r.id), { kind, row: r, base: claim(r.name, KINDS[kind].label) });
  }
  const node = (kind, id) => (id == null ? null : nodes[kind]?.get(Number(id)) || null);
  // [[Filename|Name]], or [[Filename]] when they are the same
  const link = n => {
    if (!n) return '';
    const shown = one(n.row.name).replace(/[[\]|]/g, '') || n.base;
    return shown === n.base ? `[[${n.base}]]` : `[[${n.base}|${shown}]]`;
  };
  const linkTo = (kind, id) => link(node(kind, id));
  const byName = arr => [...arr].sort((a, b) => one(a.row.name).localeCompare(one(b.row.name)));

  // Portraits, as files beside the notes
  const portrait = new Map();   // 'kind:id' → attachment filename
  for (const p of data.portraits || []) {
    const n = node(p.kind, p.id), ext = IMAGE_EXT[p.type];
    if (!n || !ext || typeof p.data !== 'string') continue;
    const fname = `${n.base}.${ext}`;
    files.push({ name: `${root}/${ATTACHMENTS}/${fname}`, data: Buffer.from(p.data, 'base64') });
    portrait.set(p.kind + ':' + p.id, fname);
  }

  // Story links, by the node at each end
  const linksOf = new Map();
  for (const l of data.links || []) {
    const a = node(l.a_kind, l.a_id), b = node(l.b_kind, l.b_id);
    if (!a || !b) continue;
    for (const [me, other, side] of [[a, b, 'a'], [b, a, 'b']]) {
      const k = me.kind + ':' + me.row.id;
      if (!linksOf.has(k)) linksOf.set(k, []);
      linksOf.get(k).push({ l, other, side });
    }
  }
  const linkLines = (kind, id) => (linksOf.get(kind + ':' + id) || []).map(({ l, other, side }) => {
    const t = Web.LINK_TYPES[l.type] || { label: cap(l.type), from: l.type, to: l.type };
    const both = l.direction === 'both';
    const verb = both || side === 'a' ? t.from : t.to;
    const arrow = both ? '↔' : side === 'a' ? '→' : '←';
    const bits = [both ? 'both ways' : 'one way', `strength ${l.strength ?? 3}/5`];
    if (l.label) bits.push(`“${one(l.label)}”`);
    if (l.hidden) bits.push('Storyteller only');
    const tags = (l.tags || []).map(tagify).filter(Boolean);
    if (tags.length) bits.push(tags.map(x => '#' + x).join(' '));
    let s = `- **${t.label}** ${arrow} ${verb} ${link(other)} (${bits.join(' · ')})`;
    const notes = block(l.notes);
    if (notes) s += '\n' + notes.split('\n').map(x => '    ' + x).join('\n');
    return s;
  });

  // Factions' standing with each other
  const standing = new Map();
  for (const r of data.relations || []) {
    for (const [me, other] of [[r.faction_a, r.faction_b], [r.faction_b, r.faction_a]]) {
      if (!node('faction', me) || !node('faction', other)) continue;
      if (!standing.has(Number(me))) standing.set(Number(me), []);
      standing.get(Number(me)).push({ other: node('faction', other), value: Number(r.value) || 0, note: one(r.note) });
    }
  }

  const goals = data.goals || [];
  const events = (data.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const now = st.calendar_now || '';
  const isoDay = /^-?\d{4,}-\d\d-\d\d$/;
  const upcoming = events.filter(e => (e.repeat && e.repeat !== 'none') || !now || !isoDay.test(now) || !isoDay.test(e.date || '')
    || String(e.end_date || e.date) >= now);
  const eventLine = (e, withFaction) => {
    const when = e.end_date && e.end_date !== e.date ? `${e.date} to ${e.end_date}` : e.date;
    const rep = e.repeat === 'monthly' ? ' (every month)' : e.repeat === 'yearly' ? ' (every year)' : '';
    const who = withFaction && node('faction', e.faction_id) ? ` — ${linkTo('faction', e.faction_id)}` : '';
    return `- ${when}${rep}: **${one(e.title)}**${e.kind && e.kind !== 'event' ? ` (${e.kind})` : ''}${who}`;
  };
  const goalLine = (g, withFaction) => {
    const bits = [`${g.progress ?? 0}/${g.target ?? 0}`, g.status || 'active'];
    if (g.scope) bits.push(g.scope);
    if (g.deadline) bits.push(`by ${g.deadline}`);
    let s = `- ${withFaction ? linkTo('faction', g.faction_id) + ': ' : ''}**${one(g.title)}** (${bits.join(', ')})`;
    const against = [g.target_faction_id && linkTo('faction', g.target_faction_id), g.target_place_id && linkTo('place', g.target_place_id)].filter(Boolean);
    if (against.length) s += ` — aimed at ${against.join(' and ')}`;
    const allies = (g.participants || []).map(x => linkTo('faction', x)).filter(Boolean);
    if (allies.length) s += `; with ${allies.join(', ')}`;
    const lev = (g.leverage || []).map(x => linkTo('cast', x?.cast_id)).filter(Boolean);
    if (lev.length) s += `; leverage: ${lev.join(', ')}`;
    const desc = block(g.description);
    if (desc) s += '\n' + desc.split('\n').map(x => '    ' + x).join('\n');
    return s;
  };

  const section = (title, body) => {
    if (Array.isArray(body)) body = body.filter(Boolean).join('\n');
    body = block(body);
    return body ? `## ${title}\n\n${body}` : '';
  };
  const scoreList = o => Object.entries(o || {}).filter(([, v]) => v != null && v !== '' && v !== 0).map(([k, v]) => `${cap(k.replace(/_/g, ' '))} ${v}`).join(' · ');

  // One note
  const note = (n, meta, structure, extra = []) => {
    const r = n.row, K = KINDS[n.kind];
    const tags = [`m20/${K.tag}`, ...(r.line ? [`m20/${r.line}`] : []), ...(r.tags || []).map(tagify).filter(Boolean)];
    const fm = frontmatter({ kind: K.tag, ...meta, tags: [...new Set(tags)], aliases: one(r.name) && one(r.name) !== n.base ? [one(r.name)] : [] });
    const pic = portrait.get(n.kind + ':' + r.id);
    const parts = [fm, `# ${one(r.name) || n.base}`];
    if (pic) parts.push(`![[${ATTACHMENTS}/${pic}|240]]`);
    parts.push(
      section('Description', r.description),
      section('What players know', r.public_text),
      ...extra.filter(x => x && x.before).map(x => x.text),
      section('Ties', structure),
      section('Standing', n.kind === 'faction' ? (standing.get(Number(r.id)) || []).sort((a, b) => b.value - a.value)
        .map(s => `- ${link(s.other)}: ${signed(s.value)}${s.note ? ` — ${s.note}` : ''}`) : []),
      section('Story links', linkLines(n.kind, r.id)),
      ...extra.filter(x => x && !x.before).map(x => x.text),
      section('Player characters', (r.pc_notes || []).map(x => `- ${one(x)}`)),
      section('Storyteller notes', r.notes),
      `---\nBack to [[${indexBase}]]`,
    );
    files.push({ name: `${root}/${K.folder}/${n.base}.md`, data: parts.filter(Boolean).join('\n\n') + '\n' });
  };

  for (const n of nodes.faction.values()) {
    const f = n.row, id = Number(f.id);
    const children = byName([...nodes.faction.values()].filter(x => Number(x.row.parent_id) === id));
    const members = byName([...nodes.cast.values()].filter(x => Number(x.row.faction_id) === id));
    const holds = byName([...nodes.place.values()].filter(x => Number(x.row.controller_id) === id));
    const contests = byName([...nodes.place.values()].filter(x => (x.row.contested || []).map(Number).includes(id)));
    const ownGoals = goals.filter(g => Number(g.faction_id) === id);
    const ownEvents = upcoming.filter(e => Number(e.faction_id) === id);
    note(n, {
      game_line: f.line, type: f.kind, tier: f.tier, stability: f.stability, exposure: f.exposure, pc_standing: f.pc_standing,
      part_of: linkTo('faction', f.parent_id), leader: linkTo('cast', f.leader_cast_id), archived: f.archived ? true : null,
    }, [
      node('faction', f.parent_id) && `- Part of: ${linkTo('faction', f.parent_id)}`,
      children.length && `- Sub-factions: ${children.map(link).join(', ')}`,
      node('cast', f.leader_cast_id) && `- Leader: ${linkTo('cast', f.leader_cast_id)}`,
      members.length && `- Members: ${members.map(link).join(', ')}`,
      holds.length && `- Holds: ${holds.map(link).join(', ')}`,
      contests.length && `- Contests: ${contests.map(link).join(', ')}`,
    ], [
      { before: true, text: section('Assets and methods', [scoreList(f.assets) && `- Assets: ${scoreList(f.assets)}`, scoreList(f.methods) && `- Methods: ${scoreList(f.methods)}`]) },
      { text: section('Goals', ownGoals.map(g => goalLine(g, false))) },
      { text: section('Upcoming events', ownEvents.map(e => eventLine(e, false))) },
    ]);
  }
  for (const n of nodes.cast.values()) {
    const k = n.row;
    const leads = byName([...nodes.faction.values()].filter(x => Number(x.row.leader_cast_id) === Number(k.id)));
    note(n, { game_line: k.line, role: one(k.role), status: k.status, disposition: k.disposition, faction: linkTo('faction', k.faction_id) }, [
      node('faction', k.faction_id) && `- Member of: ${linkTo('faction', k.faction_id)}`,
      leads.length && `- Leads: ${leads.map(link).join(', ')}`,
    ], [{ text: section('Stats', k.stats) }]);
  }
  for (const n of nodes.place.values()) {
    const p = n.row;
    const contested = (p.contested || []).map(x => node('faction', x)).filter(Boolean);
    note(n, { game_line: p.line, type: p.kind, rating: p.rating, asset: p.asset, held_by: linkTo('faction', p.controller_id) }, [
      node('faction', p.controller_id) && `- Held by: ${linkTo('faction', p.controller_id)}`,
      contested.length && `- Contested by: ${contested.map(link).join(', ')}`,
    ]);
  }
  for (const n of nodes.thread.values()) {
    const t = n.row;
    note(n, { type: t.kind, status: t.status, deadline: t.deadline }, [], [
      { before: true, text: section('Steps', [
        ...(t.steps || []).map(s => `- [${s.done ? 'x' : ' '}] ${one(s.text)}${s.shown ? ' *(players see this)*' : ''}`),
        t.deadline && `\nDeadline: ${t.deadline}${t.deadline_shown ? ' (players see it)' : ''}`,
      ]) },
    ]);
  }

  // The index note for the city
  const index = [
    frontmatter({ kind: 'setting', year: st.year, date_in_game: now, exported: data.exported_at, tags: ['m20/setting'],
      aliases: one(st.name) && one(st.name) !== indexBase ? [one(st.name)] : [] }),
    `# ${one(st.name) || indexBase}${st.year ? ` (${one(st.year)})` : ''}`,
    now ? `*In the story it is ${now}.*` : '',
    section('Description', st.description),
    ...Object.entries(KINDS).map(([kind, K]) => section(K.folder,
      byName([...nodes[kind].values()]).map(n => `- ${link(n)}${n.kind === 'faction' && n.row.archived ? ' (archived)' : ''}`))),
    section('Goals', goals.map(g => goalLine(g, true))),
    section('Upcoming events', upcoming.slice(0, 200).map(e => eventLine(e, true))),
  ];
  files.unshift({ name: `${root}/${indexBase}.md`, data: index.filter(Boolean).join('\n\n') + '\n' });
  return { root, index: indexBase, files };
}

// The whole setting as a zip: { filename, buffer }
function exportVault(sid, { portraits = false } = {}) {
  const data = Transfer.exportSetting(sid, { portraits });
  const vault = buildVault(data);
  const slug = String(data.setting?.name || 'setting').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'setting';
  return { filename: `${slug}.obsidian.zip`, buffer: zip(vault.files), vault };
}

module.exports = { safeName, frontmatter, tagify, buildVault, exportVault };
