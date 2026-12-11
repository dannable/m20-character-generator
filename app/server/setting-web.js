// The Web (WEB-PLAN-2026-12-04.md): typed links between any two nodes of a
// setting, threads (the abstract nodes: a plot, a secret, a prophecy) and saved
// map positions. Pure rules and sanitising; the routes check ids against the
// database.
//
// Nodes are the setting's own records, addressed as { kind, id }:
//   faction, cast, place, thread  rows of this setting
//   pc                            a player character in one of its chronicles
// The faction-to-faction standing (setting_relations, −3..+3) stays where it is:
// the turn engine reads and writes it. Links are the story on top of that.

const Astro = require('../public/js/setting-astro');
const LIMITS = { label: 60, notes: 5000, name: 120, text: 20000, tag: 30, tags: 12, links: 3000, layout: 2000, steps: 30, step: 200 };

const NODE_KINDS = ['faction', 'cast', 'place', 'thread', 'pc'];
// Cabals have a place on the map but no links of their own: their ties come from membership
const LAYOUT_KINDS = [...NODE_KINDS, 'cabal'];

// dir: the usual direction for a new link of this type ('both' or 'forward').
// from/to read "A <from> B" one way, "B <to> A" the other.
const LINK_TYPES = {
  ally:       { label: 'Ally',        dir: 'both',    from: 'is allied with',      to: 'is allied with' },
  enemy:      { label: 'Enemy',       dir: 'both',    from: 'is the enemy of',     to: 'is the enemy of' },
  rival:      { label: 'Rival',       dir: 'both',    from: 'rivals',              to: 'rivals' },
  leads:      { label: 'Leads',       dir: 'forward', from: 'leads',               to: 'answers to' },
  member:     { label: 'Member of',   dir: 'forward', from: 'belongs to',          to: 'counts among its own' },
  lineage:    { label: 'Sire / childe', dir: 'forward', from: 'is the sire of',    to: 'is the childe of' },
  mentor:     { label: 'Mentor',      dir: 'forward', from: 'mentors',             to: 'learns from' },
  blood_bond: { label: 'Blood bond',  dir: 'forward', from: 'is bound to',         to: 'holds a bond over' },
  boon:       { label: 'Owes a boon', dir: 'forward', from: 'owes a boon to',      to: 'is owed a boon by' },
  family:     { label: 'Family',      dir: 'both',    from: 'is family to',        to: 'is family to' },
  romance:    { label: 'Romance',     dir: 'both',    from: 'loves',               to: 'loves' },
  secret:     { label: 'Secret',      dir: 'forward', from: 'hides something from', to: 'is kept in the dark by' },
  haunts:     { label: 'Haunts',      dir: 'forward', from: 'haunts',              to: 'is haunted by' },
  involved:   { label: 'Involved in', dir: 'forward', from: 'is caught up in',     to: 'involves' },
  neutral:    { label: 'Knows',       dir: 'both',    from: 'knows',               to: 'knows' },
  pursues:    { label: 'Pursues',     dir: 'forward', from: 'is pursuing',         to: 'is pursued by' },
};
const DIRECTIONS = ['both', 'forward'];
const THREAD_KINDS = ['plot', 'quest', 'secret', 'mystery', 'prophecy', 'threat', 'rumour'];
const THREAD_STATUS = ['open', 'dormant', 'resolved'];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};
const text = (v, max) => String(v ?? '').slice(0, max);
const id = v => int(v, 1, 2 ** 31, 0) || null;

// Tags: short, lower-case, unique, at most twelve
function sanitizeTags(raw) {
  let a = raw;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = a.split(','); } }
  if (!Array.isArray(a)) return [];
  const out = [];
  for (const t of a) {
    const s = String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, LIMITS.tag);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= LIMITS.tags) break;
  }
  return out;
}
const tagsOut = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

// A node reference { kind, id } or null
function sanitizeNode(raw, kinds = NODE_KINDS) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = kinds.includes(raw.kind) ? raw.kind : null;
  const nid = id(raw.id);
  return kind && nid ? { kind, id: nid } : null;
}
const sameNode = (a, b) => a.kind === b.kind && a.id === b.id;

// POST body: { a: node, b: node, type, direction?, strength?, label?, hidden?, notes?, tags? }
// PUT is partial. The ends never move to other nodes; { swap: true } turns the link around.
function sanitizeLink(body = {}, existing = null) {
  const out = {};
  if (!existing) {
    const a = sanitizeNode(body.a), b = sanitizeNode(body.b);
    if (!a || !b) return { ok: false, error: 'A link needs two ends.' };
    if (sameNode(a, b)) return { ok: false, error: 'A link needs two different ends.' };
    Object.assign(out, { a_kind: a.kind, a_id: a.id, b_kind: b.kind, b_id: b.id });
  }
  const cur = existing || {};
  if (has(body, 'type') || !existing) {
    if (!has(LINK_TYPES, body.type)) return { ok: false, error: 'Unknown kind of link.' };
    out.type = body.type;
  }
  const type = out.type ?? cur.type;
  if (has(body, 'direction')) out.direction = DIRECTIONS.includes(body.direction) ? body.direction : (cur.direction || LINK_TYPES[type].dir);
  else if (!existing) out.direction = LINK_TYPES[type].dir;
  if (has(body, 'strength') || !existing) out.strength = int(body.strength, 1, 5, cur.strength || 3);
  if (has(body, 'label')) out.label = text(body.label, LIMITS.label).trim();
  if (has(body, 'notes')) out.notes = text(body.notes, LIMITS.notes);
  if (has(body, 'hidden')) out.hidden = body.hidden ? 1 : 0;
  if (has(body, 'tags')) out.tags = JSON.stringify(sanitizeTags(body.tags));
  // swap: turn a one-way link around (B → A) without losing its history
  if (existing && body.swap) Object.assign(out, { a_kind: cur.b_kind, a_id: cur.b_id, b_kind: cur.a_kind, b_id: cur.a_id });
  return { ok: true, value: out };
}
const linkOut = r => ({
  id: r.id, a: { kind: r.a_kind, id: r.a_id }, b: { kind: r.b_kind, id: r.b_id },
  type: r.type, direction: r.direction, strength: r.strength, label: r.label || '', hidden: !!r.hidden,
  notes: r.notes || '', tags: tagsOut(r.tags), created_at: r.created_at, updated_at: r.updated_at,
});

// The fields whose changes go in a link's history
const HISTORY_FIELDS = ['type', 'direction', 'strength', 'label', 'hidden'];
function linkChange(before, after) {
  const d = {};
  if (before && after.a_kind !== undefined && (after.a_kind !== before.a_kind || after.a_id !== before.a_id)) d.reversed = { from: false, to: true };
  for (const k of HISTORY_FIELDS) {
    const b = before ? before[k] : undefined, a = after[k];
    if (a !== undefined && a !== b) d[k] = { from: b ?? null, to: a };
  }
  return Object.keys(d).length ? d : null;
}
const historyOut = r => { let change = {}; try { change = JSON.parse(r.change || '{}'); } catch {}
  return { id: r.id, link_id: r.link_id, date: r.date || '', turn_id: r.turn_id, action: r.action, change, note: r.note || '', created_at: r.created_at }; };

function sanitizeThread(body = {}, existing = null) {
  const cur = existing || {};
  const out = {};
  if (has(body, 'name') || !existing) {
    const name = text(body.name, LIMITS.name).trim();
    if (!name) return { ok: false, error: 'A thread needs a name.' };
    out.name = name;
  }
  if (has(body, 'kind') || !existing) out.kind = THREAD_KINDS.includes(body.kind) ? body.kind : (cur.kind || 'plot');
  if (has(body, 'status') || !existing) out.status = THREAD_STATUS.includes(body.status) ? body.status : (cur.status || 'open');
  for (const k of ['description', 'public_text', 'notes']) if (has(body, k)) out[k] = text(body[k], LIMITS.text);
  if (has(body, 'tags')) out.tags = JSON.stringify(sanitizeTags(body.tags));
  // Quests (WEB-PLAN step 6c): a checklist of steps, and an in-game deadline.
  // Players see only the steps (and the deadline) marked as shown.
  if (has(body, 'steps')) {
    if (!Array.isArray(body.steps)) return { ok: false, error: 'Steps must be a list.' };
    if (body.steps.length > LIMITS.steps) return { ok: false, error: `At most ${LIMITS.steps} steps.` };
    out.steps = JSON.stringify(body.steps.map(st => ({ text: text(st?.text, LIMITS.step).trim(), done: !!st?.done, shown: !!st?.shown })).filter(st => st.text));
  }
  if (has(body, 'deadline')) {
    const d = body.deadline === '' || body.deadline == null ? '' : String(body.deadline).trim();
    if (d && !Astro.isValidISO(d)) return { ok: false, error: 'That is not a real date.' };
    out.deadline = d;
  }
  if (has(body, 'deadline_shown')) out.deadline_shown = body.deadline_shown ? 1 : 0;
  return { ok: true, value: out };
}
const stepsOut = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const threadOut = r => ({ ...r, tags: tagsOut(r.tags), steps: stepsOut(r.steps), deadline: r.deadline || '', deadline_shown: !!r.deadline_shown });

// PUT /layout body: { nodes: [{ kind, id, x, y, pinned? }] } — positions on the map
// How small and large a card on the Web can be made (pixels at 100%)
const SIZE_LIMITS = { w: [150, 520], h: [50, 240] };
// A map: '' is the city, 'faction:<id>' a faction's inner map
const SCOPE_RE = /^(faction:[1-9]\d{0,9})?$/;
function sanitizeLayout(body = {}) {
  const list = Array.isArray(body.nodes) ? body.nodes : null;
  if (!list) return { ok: false, error: 'Send the nodes to place.' };
  if (list.length > LIMITS.layout) return { ok: false, error: `At most ${LIMITS.layout} nodes at a time.` };
  const out = [], seen = new Set();
  for (const n of list) {
    const node = sanitizeNode(n, LAYOUT_KINDS);
    const x = Number(n?.x), y = Number(n?.y);
    if (!node) continue;
    const k = node.kind + ':' + node.id;
    // Only where it shows (no position): { kind, id, home }
    if (n.x === undefined && n.y === undefined && Object.prototype.hasOwnProperty.call(n, 'home')) {
      const home = n.home === null ? null : (typeof n.home === 'string' && SCOPE_RE.test(n.home) ? n.home : undefined);
      if (home === undefined || seen.has(k)) continue;
      seen.add(k); out.push({ ...node, homeOnly: true, homeSet: true, home });
      continue;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (seen.has(k)) continue;
    seen.add(k);
    const clamp = v => Math.max(-1e5, Math.min(1e5, Math.round(v * 10) / 10));
    // A size is optional: left out, the card keeps the size it has; 0 goes back to the kind's own
    const size = (v, lo, hi) => (v === undefined || v === null ? null : Number(v) === 0 ? 0 : Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : null);
    // scope: which map the position is on (left out: unchanged). home: '' the
    // city, 'faction:<id>' inside a faction, null back to automatic, left out unchanged
    const scope = n.scope === undefined || n.scope === null ? null : (typeof n.scope === 'string' && SCOPE_RE.test(n.scope) ? n.scope : undefined);
    if (scope === undefined) continue;
    const homeSet = Object.prototype.hasOwnProperty.call(n || {}, 'home');
    const home = homeSet && n.home !== null ? (typeof n.home === 'string' && SCOPE_RE.test(n.home) ? n.home : undefined) : null;
    if (home === undefined) continue;
    out.push({ ...node, x: clamp(x), y: clamp(y), pinned: n.pinned ? 1 : 0, w: size(n.w, SIZE_LIMITS.w[0], SIZE_LIMITS.w[1]), h: size(n.h, SIZE_LIMITS.h[0], SIZE_LIMITS.h[1]), scope, homeSet, home });
  }
  return { ok: true, value: out };
}

module.exports = {
  LIMITS, SIZE_LIMITS, NODE_KINDS, LINK_TYPES, DIRECTIONS, THREAD_KINDS, THREAD_STATUS,
  sanitizeTags, tagsOut, sanitizeNode, sameNode, sanitizeLink, linkOut, linkChange, historyOut,
  sanitizeThread, threadOut, stepsOut, sanitizeLayout, SCOPE_RE,
};
