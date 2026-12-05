// The Web (WEB-PLAN-2026-12-04.md, step 2): the graph behind the map. Pure
// functions: build nodes and edges from the setting payload, filter them, and
// lay them out with a small force simulation. No DOM; runs in Node for tests.
const WebModel = {
  // Mirrors server/setting-web.js LINK_TYPES; cat picks the colour
  TYPES: {
    ally:       { label: 'Ally',          cat: 'alliance',  from: 'is allied with',       to: 'is allied with' },
    enemy:      { label: 'Enemy',         cat: 'hostile',   from: 'is the enemy of',      to: 'is the enemy of' },
    rival:      { label: 'Rival',         cat: 'hostile',   from: 'rivals',               to: 'rivals' },
    leads:      { label: 'Leads',         cat: 'hierarchy', from: 'leads',                to: 'answers to' },
    member:     { label: 'Member of',     cat: 'hierarchy', from: 'belongs to',           to: 'counts among its own' },
    lineage:    { label: 'Sire / childe', cat: 'blood',     from: 'is the sire of',       to: 'is the childe of' },
    mentor:     { label: 'Mentor',        cat: 'alliance',  from: 'mentors',              to: 'learns from' },
    blood_bond: { label: 'Blood bond',    cat: 'blood',     from: 'is bound to',          to: 'holds a bond over' },
    boon:       { label: 'Owes a boon',   cat: 'blood',     from: 'owes a boon to',       to: 'is owed a boon by' },
    family:     { label: 'Family',        cat: 'alliance',  from: 'is family to',         to: 'is family to' },
    romance:    { label: 'Romance',       cat: 'alliance',  from: 'loves',                to: 'loves' },
    secret:     { label: 'Secret',        cat: 'secret',    from: 'hides something from', to: 'is kept in the dark by' },
    haunts:     { label: 'Haunts',        cat: 'secret',    from: 'haunts',               to: 'is haunted by' },
    involved:   { label: 'Involved in',   cat: 'secret',    from: 'is caught up in',      to: 'involves' },
    neutral:    { label: 'Knows',         cat: 'neutral',   from: 'knows',                to: 'knows' },
    pursues:    { label: 'Pursues',       cat: 'neutral',   from: 'is pursuing',          to: 'is pursued by' },
  },
  TYPE_GROUPS: [
    ['Bonds', ['ally', 'family', 'romance', 'mentor', 'neutral']],
    ['Conflict', ['enemy', 'rival']],
    ['Order', ['leads', 'member']],
    ['Blood and debt', ['lineage', 'blood_bond', 'boon']],
    ['Hidden things', ['secret', 'haunts', 'involved']],
    ['Quests', ['pursues']],
  ],
  CATS: {
    alliance:  'Bonds',
    hostile:   'Conflict',
    hierarchy: 'Order',
    blood:     'Blood and debt',
    secret:    'Hidden things',
    neutral:   'Acquaintance',
    standing:  'Faction standing',
    structure: 'Membership and holdings',
  },
  KINDS: { faction: 'Faction', cast: 'NPC', place: 'Place', thread: 'Thread', pc: 'Player character' },
  THREAD_KINDS: { plot: 'Plot', quest: 'Quest', secret: 'Secret', mystery: 'Mystery', prophecy: 'Prophecy', threat: 'Threat', rumour: 'Rumour' },
  THREAD_STATUS: { open: 'Open', dormant: 'Dormant', resolved: 'Resolved' },
  SIZE: { faction: [236, 62], cast: [204, 56], place: [204, 56], thread: [204, 52], pc: [204, 56] },
  // A card's size: the one the Storyteller dragged it to (kept with its position), else its kind's
  sizeOf(n, p) { return p && p.w > 0 && p.h > 0 ? [p.w, p.h] : this.SIZE[n.kind]; },

  key: (kind, id) => kind + ':' + id,
  parseKey(k) { const i = k.indexOf(':'); return { kind: k.slice(0, i), id: +k.slice(i + 1) }; },

  // ── Nodes and edges from the payload ──────────────────────────────────────
  build(d) {
    const K = this.key, nodes = [], edges = [];
    const tagsOf = x => Array.isArray(x.tags) ? x.tags : [];
    for (const f of d.factions || []) nodes.push({ key: K('faction', f.id), kind: 'faction', id: f.id, name: f.name, sub: f.kind || 'Faction', line: f.line, tags: tagsOf(f), gone: !!f.archived, status: f.archived ? 'archived' : '' });
    for (const k of d.cast || []) nodes.push({ key: K('cast', k.id), kind: 'cast', id: k.id, name: k.name, sub: k.role || 'NPC', line: k.line, tags: tagsOf(k), gone: k.status === 'dead', status: k.status === 'active' ? '' : k.status });
    for (const p of d.places || []) nodes.push({ key: K('place', p.id), kind: 'place', id: p.id, name: p.name, sub: p.kind || 'Place', line: p.line, tags: tagsOf(p), gone: false, status: '' });
    for (const t of d.threads || []) nodes.push({ key: K('thread', t.id), kind: 'thread', id: t.id, name: t.name, sub: this.THREAD_KINDS[t.kind] || 'Thread', line: '', tags: tagsOf(t), gone: t.status === 'resolved', status: t.status === 'open' ? '' : t.status });
    for (const p of d.players?.pcs || []) nodes.push({ key: K('pc', p.id), kind: 'pc', id: p.id, name: p.name, sub: 'Player character', line: '', tags: [], gone: false, status: '' });
    const have = new Set(nodes.map(n => n.key));
    const add = e => { if (have.has(e.a) && have.has(e.b) && e.a !== e.b) edges.push(e); };

    for (const l of d.links || []) {
      const t = this.TYPES[l.type] || this.TYPES.neutral;
      add({ key: 'L:' + l.id, src: 'link', a: K(l.a.kind, l.a.id), b: K(l.b.kind, l.b.id), cat: t.cat, type: l.type,
        directed: l.direction === 'forward', strength: l.strength, hidden: !!l.hidden, label: l.label || t.label, ref: l });
    }
    for (const r of d.relations || []) {
      if (!r.value) continue;
      add({ key: `S:${r.faction_a}:${r.faction_b}`, src: 'standing', a: K('faction', r.faction_a), b: K('faction', r.faction_b), cat: 'standing',
        directed: false, strength: Math.abs(r.value), value: r.value, hidden: false, label: (r.value > 0 ? '+' : '') + r.value, ref: r });
    }
    // Structure from the records' own fields
    const leaders = new Set();
    for (const f of d.factions || []) {
      if (f.leader_cast_id) { leaders.add(f.leader_cast_id + ':' + f.id); add({ key: `M:lead:${f.id}`, src: 'structure', a: K('cast', f.leader_cast_id), b: K('faction', f.id), cat: 'structure', type: 'leads', directed: true, strength: 2, hidden: false, label: 'Leads', ref: { owner: K('faction', f.id), field: 'leader' } }); }
      if (f.parent_id) add({ key: `M:parent:${f.id}`, src: 'structure', a: K('faction', f.id), b: K('faction', f.parent_id), cat: 'structure', type: 'member', directed: true, strength: 2, hidden: false, label: 'Part of', ref: { owner: K('faction', f.id), field: 'parent' } });
    }
    for (const k of d.cast || []) {
      if (k.faction_id && !leaders.has(k.id + ':' + k.faction_id)) add({ key: `M:cast:${k.id}`, src: 'structure', a: K('cast', k.id), b: K('faction', k.faction_id), cat: 'structure', type: 'member', directed: true, strength: 1, hidden: false, label: 'Member', ref: { owner: K('cast', k.id), field: 'faction' } });
    }
    for (const p of d.places || []) {
      if (p.controller_id) add({ key: `M:hold:${p.id}`, src: 'structure', a: K('faction', p.controller_id), b: K('place', p.id), cat: 'structure', type: 'holds', directed: true, strength: 2, hidden: false, label: 'Holds', ref: { owner: K('place', p.id), field: 'holder' } });
      for (const fid of p.contested || []) add({ key: `M:contest:${p.id}:${fid}`, src: 'structure', a: K('faction', fid), b: K('place', p.id), cat: 'hostile', type: 'contests', directed: true, strength: 1, hidden: false, label: 'Contests', ref: { owner: K('place', p.id), field: 'contested' } });
    }
    for (const t of d.players?.ties || []) {
      const target = t.cast_id ? K('cast', t.cast_id) : t.faction_id ? K('faction', t.faction_id) : t.place_id ? K('place', t.place_id) : null;
      if (target) add({ key: `M:tie:${t.id}`, src: 'structure', a: K('pc', t.character_id), b: target, cat: 'structure', type: 'tie', directed: true,
        strength: t.dots || 1, hidden: false, label: `${this._bgName(t.background)} ${'•'.repeat(Math.min(5, t.dots || 1))}`, ref: { owner: K('pc', t.character_id), field: 'tie' } });
    }
    return { nodes, edges, byKey: new Map(nodes.map(n => [n.key, n])) };
  },
  _bgName(b) { return String(b || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()); },

  // ── Filters ───────────────────────────────────────────────────────────────
  // f: { lines: [], kinds: [], show: { links, standing, structure, hidden, gone }, tags: [], q }
  // Lines filter only nodes that have a line (threads and PCs always pass).
  defaultFilter() { return { lines: [], kinds: [], tags: [], q: '', show: { links: true, standing: true, structure: true, hidden: true, gone: true } }; },
  filter(g, f) {
    const q = (f.q || '').trim().toLowerCase();
    const nodes = g.nodes.filter(n =>
      (!f.lines?.length || !n.line || f.lines.includes(n.line)) &&
      (!f.kinds?.length || f.kinds.includes(n.kind)) &&
      (f.show?.gone !== false || !n.gone) &&
      (!f.tags?.length || n.tags.some(t => f.tags.includes(t))));
    const keep = new Set(nodes.map(n => n.key));
    const edges = g.edges.filter(e => keep.has(e.a) && keep.has(e.b) &&
      (e.src !== 'link' || f.show?.links !== false) && (e.src !== 'standing' || f.show?.standing !== false) &&
      (e.src !== 'structure' || f.show?.structure !== false) && (!e.hidden || f.show?.hidden !== false));
    const match = q ? new Set(nodes.filter(n => (n.name + ' ' + n.sub + ' ' + n.tags.join(' ')).toLowerCase().includes(q)).map(n => n.key)) : null;
    return { nodes, edges, byKey: g.byKey, match };
  },
  neighbours(g, key) {
    const s = new Set([key]);
    for (const e of g.edges) { if (e.a === key) s.add(e.b); if (e.b === key) s.add(e.a); }
    return s;
  },
  // The edges touching a node, each with the other end and how it reads from here
  tiesOf(g, key) {
    const out = [];
    for (const e of g.edges) {
      if (e.a !== key && e.b !== key) continue;
      const other = e.a === key ? e.b : e.a, outward = e.a === key;
      out.push({ edge: e, other: g.byKey.get(other), phrase: this.phrase(e, outward) });
    }
    const order = { link: 0, standing: 1, structure: 2 };
    return out.sort((x, y) => order[x.edge.src] - order[y.edge.src] || (y.edge.strength - x.edge.strength) || x.other.name.localeCompare(y.other.name));
  },
  phrase(e, outward) {
    if (e.src === 'standing') return (e.value > 0 ? 'on good terms with' : 'at odds with');
    if (e.src === 'structure') {
      const P = { leads: ['leads', 'is led by'], member: ['belongs to', 'counts among its own'], holds: ['holds', 'is held by'], contests: ['contests', 'is contested by'], tie: ['has a Background tie to', 'is tied to'] }[e.type] || ['is linked to', 'is linked to'];
      return outward ? P[0] : P[1];
    }
    const t = this.TYPES[e.type] || this.TYPES.neutral;
    return !e.directed || outward ? t.from : t.to;
  },

  // ── Layout ────────────────────────────────────────────────────────────────
  // pos: Map key → { x, y, vx, vy, pinned }. Seed new nodes next to a placed
  // neighbour, or on a ring by kind; returns how many were new.
  seed(g, pos, rand = Math.random) {
    let added = 0;
    const ring = { faction: 0, place: 1, cast: 2, thread: 3, pc: 4 };
    g.nodes.forEach((n, i) => {
      if (pos.has(n.key)) return;
      added++;
      const nb = g.edges.find(e => (e.a === n.key && pos.has(e.b)) || (e.b === n.key && pos.has(e.a)));
      if (nb) {
        const p = pos.get(nb.a === n.key ? nb.b : nb.a), ang = rand() * Math.PI * 2;
        pos.set(n.key, { x: p.x + Math.cos(ang) * 170, y: p.y + Math.sin(ang) * 120, vx: 0, vy: 0, pinned: false });
      } else {
        const r = 260 + (ring[n.kind] || 0) * 140, ang = (i / Math.max(1, g.nodes.length)) * Math.PI * 2 + rand() * 0.3;
        pos.set(n.key, { x: Math.cos(ang) * r, y: Math.sin(ang) * r * 0.7, vx: 0, vy: 0, pinned: false });
      }
    });
    return added;
  },
  // One step of the simulation. Returns the total movement (stop when small).
  // Pinned nodes stay put but still push and pull the others.
  tick(g, pos, alpha = 1) {
    const ns = g.nodes.map(n => ({ n, p: pos.get(n.key) })).filter(x => x.p);
    const REP = 15000, SPRING = 0.025, GRAV = 0.006;
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i].p;
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j].p;
        let dx = a.x - b.x, dy = (a.y - b.y) * 1.6;   // cards are wide: push harder vertically
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = (i - j) || 1; dy = 1; d2 = 2; }
        if (d2 > 640000) continue;                      // ignore far-apart pairs
        const f = REP / d2, d = Math.sqrt(d2);
        a.vx += f * dx / d; a.vy += f * dy / d; b.vx -= f * dx / d; b.vy -= f * dy / d;
      }
    }
    for (const e of g.edges) {
      const a = pos.get(e.a), b = pos.get(e.b);
      if (!a || !b) continue;
      const rest = e.src === 'structure' ? 150 : e.src === 'standing' ? 270 : 200;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const k = (e.src === 'standing' && e.value < 0 ? 0.3 : 1) * SPRING * (d - rest);
      a.vx += k * dx / d; a.vy += k * dy / d; b.vx -= k * dx / d; b.vy -= k * dy / d;
    }
    // Cards must not overlap: push overlapping pairs apart along the shorter axis
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i].p, [wa, ha] = this.sizeOf(ns[i].n, a);
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j].p, [wb, hb] = this.sizeOf(ns[j].n, b);
        const ox = (wa + wb) / 2 + 16 - Math.abs(a.x - b.x), oy = (ha + hb) / 2 + 14 - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        const sx = a.x < b.x ? -1 : 1, sy = a.y < b.y ? -1 : 1, wA = b.pinned ? 1 : a.pinned ? 0 : 0.5;
        if (ox / (wa + wb) < oy / (ha + hb)) { a.vx += sx * ox * wA * 0.5; b.vx -= sx * ox * (1 - wA) * 0.5; }
        else { a.vy += sy * oy * wA * 0.5; b.vy -= sy * oy * (1 - wA) * 0.5; }
      }
    }
    let moved = 0;
    for (const { p } of ns) {
      if (p.pinned) { p.vx = p.vy = 0; continue; }
      p.vx -= p.x * GRAV; p.vy -= p.y * GRAV;
      const cap = 40;
      p.vx = Math.max(-cap, Math.min(cap, p.vx)) * alpha; p.vy = Math.max(-cap, Math.min(cap, p.vy)) * alpha;
      p.x += p.vx; p.y += p.vy;
      moved += Math.abs(p.vx) + Math.abs(p.vy);
      p.vx *= 0.55; p.vy *= 0.55;
    }
    return moved;
  },
  // Run to rest without animation (tests, and very large maps)
  settle(g, pos, max = 400) {
    let i = 0;
    for (; i < max; i++) if (this.tick(g, pos, 1 - i / (max * 1.25)) < 0.5 * g.nodes.length) break;
    this.separate(g, pos);
    return Math.min(max, i + 1);
  },
  // Move overlapping cards straight apart (after the simulation has cooled)
  separate(g, pos, rounds = 30) {
    const ns = g.nodes.map(n => ({ p: pos.get(n.key), n })).filter(x => x.p).map(x => ({ p: x.p, s: this.sizeOf(x.n, x.p) }));
    for (let r = 0; r < rounds; r++) {
      let any = false;
      for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i], b = ns[j];
        const ox = (a.s[0] + b.s[0]) / 2 + 14 - Math.abs(a.p.x - b.p.x), oy = (a.s[1] + b.s[1]) / 2 + 12 - Math.abs(a.p.y - b.p.y);
        if (ox <= 0 || oy <= 0) continue;
        any = true;
        const wa = a.p.pinned ? (b.p.pinned ? 0.5 : 0) : b.p.pinned ? 1 : 0.5;
        if (ox / (a.s[0] + b.s[0]) < oy / (a.s[1] + b.s[1])) { const d = a.p.x < b.p.x ? -ox : ox; a.p.x += d * wa; b.p.x -= d * (1 - wa); }
        else { const d = a.p.y < b.p.y ? -oy : oy; a.p.y += d * wa; b.p.y -= d * (1 - wa); }
      }
      if (!any) return r;
    }
    return rounds;
  },
  // The box around the given nodes
  bounds(g, pos) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of g.nodes) {
      const p = pos.get(n.key); if (!p) continue;
      const [w, h] = this.sizeOf(n, p);
      x0 = Math.min(x0, p.x - w / 2); x1 = Math.max(x1, p.x + w / 2); y0 = Math.min(y0, p.y - h / 2); y1 = Math.max(y1, p.y + h / 2);
    }
    return x0 === Infinity ? { x0: -200, y0: -150, x1: 200, y1: 150 } : { x0, y0, x1, y1 };
  },
  // Where the line from (cx,cy) toward (tx,ty) leaves a w×h box centred on (cx,cy)
  clip(cx, cy, tx, ty, w, h) {
    const dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const s = Math.min(dx ? (w / 2 + 4) / Math.abs(dx) : Infinity, dy ? (h / 2 + 4) / Math.abs(dy) : Infinity);
    return { x: cx + dx * Math.min(1, s), y: cy + dy * Math.min(1, s) };
  },
};
if (typeof module !== 'undefined') module.exports = WebModel;
