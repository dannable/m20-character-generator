// Living setting, phase 3: downtime turns (SETTING-PLAN-2026-12-01.md §7.1).
// Pure functions: no database, no Express.
//
// A draft turn is never a frozen list of results. It stores only the
// Storyteller's choices for each scheduled roll (pre-rolled dice, overrides,
// exclusions, Stability spent), and simulate() replays the whole window in date
// order from the current state every time. So a botch that costs Wealth on the
// 5th shrinks the Wealth pool rolled on the 12th, a re-roll ripples forward, and
// editing a goal while a draft is open never leaves the draft stale.
const crypto = require('crypto');
const Dice   = require('./dice');
const E      = require('../public/js/setting-engine');
const Astro  = require('../public/js/setting-astro');
const Tables = require('../public/js/setting-tables');
const Downtime = require('../public/js/setting-downtime');
const Craft  = require('../public/js/wonder-craft.js');

const SEED_LEN = 40;                 // dice pre-rolled per participant per roll
const CRAFT_SEED = 300;              // a sitting at a Wonder rolls many times
const MAX_WINDOW_DAYS = 366;
const MAX_ENTRIES = 1000;
const EXPOSURE_THRESHOLDS = [4, 7, 10];
const WINDFALL_AT = 5;                // successes on one roll that draw a windfall
const MAX_DRAWS = 12;                 // consequences per entry (thresholds can chain)

const d10 = () => crypto.randomInt(1, 11);
const newSeed = (rng = d10, length = SEED_LEN) => Array.from({ length }, rng);
const clone = o => JSON.parse(JSON.stringify(o));

// Every roll and deadline due in (from, to], in the order they resolve:
// by date, rolls before deadlines on the same day, then by goal id.
// Roll dates at or before `from` were skipped (the date was moved without
// rolling), so the schedule catches up along the cadence without rolling them.
// Players' downtime actions (phase 5) resolve on the first day of the turn,
// before any faction rolls that day: the PCs acted between sessions.
const TYPE_ORDER = { action: 0, roll: 1, deadline: 2 };
function schedule(goals, from, to, actions = []) {
  const out = [];
  const first = Astro.addDays(from, 1);
  if (first <= to) for (const a of actions) out.push({ key: `a${a.id}@${first}`, type: 'action', action_id: a.id, goal_id: 0, date: first });
  for (const g of goals) {
    if (g.status !== 'active') continue;
    const cad = Math.max(1, g.cadence_days | 0 || 7);
    let d = g.next_roll || Astro.addDays(from, cad);
    while (d <= from) d = Astro.addDays(d, cad);
    for (; d <= to && out.length < MAX_ENTRIES; d = Astro.addDays(d, cad)) {
      out.push({ key: `${g.id}@${d}`, type: 'roll', goal_id: g.id, date: d });
    }
    if (g.deadline && g.deadline > from && g.deadline <= to) {
      out.push({ key: `${g.id}!${g.deadline}`, type: 'deadline', goal_id: g.id, date: g.deadline });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.goal_id - b.goal_id || (a.action_id || 0) - (b.action_id || 0));
}

// base: { factions: {id: faction}, goals: [goal], cast: {id: {name, status, faction_id}},
//         relations: [{faction_a, faction_b, value}], tables?: [entry], options?: {complications, windfalls} }
// params: { entries: { key: { seeds: {factionId: [d10...]}, override: {successes, botch}, included, spend, note,
//                             draws: { slot: { r: [x, y, z], pick, custom, off, force, cast } } } } }
// Returns { entries, state, seeds, draws }. `seeds` and `draws` hold dice and
// random numbers generated for entries that had none (the caller persists them
// so the draft is stable). Without base.tables no consequences are drawn.
function simulate(base, from, to, params = {}, rng = d10) {
  const st = {
    factions: clone(base.factions), goals: Object.fromEntries(base.goals.map(g => [g.id, clone(g)])),
    cast: clone(base.cast || {}), rel: {}, spawned: [], events: [],
    projects: clone(base.projects || {}), ties: clone(base.ties || {}), reveals: [], rumours: [],
    places: clone(base.places || {}), crafts: clone(base.crafts || {}), makers: clone(base.makers || {}), made: [],
  };
  const actionsById = Object.fromEntries((base.actions || []).map(a => [a.id, a]));
  // The goal stage a character already knows: their own reveal or everyone's
  const known = {};
  for (const r of base.reveals || []) {
    const k = `${r.entity_kind}:${r.entity_id}`;
    (known[k] ||= {})[r.character_id || 0] = Math.max(r.stage, known[k]?.[r.character_id || 0] || 0);
  }
  const knownStage = (kind, id, cid) => Math.max(known[`${kind}:${id}`]?.[0] || 0, known[`${kind}:${id}`]?.[cid] || 0);
  for (const r of base.relations || []) st.rel[`${r.faction_a}:${r.faction_b}`] = r.value;
  const relKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const rel = (a, b) => (a && b && a !== b) ? (st.rel[relKey(a, b)] || 0) : 0;
  const options = { complications: 'third', windfalls: true, ...(base.options || {}) };
  const tables = base.tables || null;
  const P = params.entries || {};
  const seeds = {}, draws = {};
  const entries = [];
  // A float in [0, 1) from three d10s, so tests can feed it by hand
  const rf = () => ((rng() - 1) * 100 + (rng() - 1) * 10 + (rng() - 1)) / 1000;

  for (const ev of schedule(base.goals, from, to, base.actions || [])) {
    const p = P[ev.key] || {};
    const act = ev.type === 'action' ? actionsById[ev.action_id] : null;
    const g = act ? (act.goal_id ? st.goals[act.goal_id] || null : null) : st.goals[ev.goal_id];
    const lead = g ? st.factions[g.faction_id] : null;
    const entry = act ? {
      key: ev.key, type: 'action', date: ev.date, action_id: act.id, kind: act.kind,
      character_id: act.character_id, character_name: act.character_name, label: act.label || '',
      goal_id: g?.id || null, goal_title: g?.title || '',
      faction_id: g?.faction_id || act.faction_id || null, faction_name: (lead || st.factions[act.faction_id])?.name || '',
      included: p.included !== false, note: p.note || '', override: p.override || null,
      difficulty: p.difficulty || act.difficulty || 6, effects: [], flags: [], consequences: [],
    } : {
      key: ev.key, type: ev.type, date: ev.date, goal_id: g.id, goal_title: g.title,
      faction_id: g.faction_id, faction_name: lead?.name || '?',
      included: p.included !== false, note: p.note || '', spend: !!p.spend, override: p.override || null,
      effects: [], flags: [], consequences: [],
    };
    const triggers = [];
    // Every state change goes through fx(), so it is shown and can be summarised
    const fx = (kind, id, field, to_, label, sink = entry.effects) => {
      const obj = kind === 'faction' ? st.factions[id] : kind === 'goal' ? st.goals[id] : kind === 'cast' ? st.cast[id]
        : kind === 'project' ? st.projects[id] : kind === 'tie' ? st.ties[id] : kind === 'place' ? st.places[id] : null;
      let from_;
      if (kind === 'relation') { from_ = st.rel[id] || 0; if (from_ === to_) return null; st.rel[id] = to_; }
      else {
        if (!obj) return null;
        from_ = field.includes('.') ? obj[field.split('.')[0]][field.split('.')[1]] : obj[field];
        if (from_ === to_ || (Array.isArray(to_) && JSON.stringify(from_) === JSON.stringify(to_))) return null;
        if (field.includes('.')) obj[field.split('.')[0]][field.split('.')[1]] = to_; else obj[field] = to_;
      }
      const ch = { kind, id, field, from: from_, to: to_, label };
      sink.push(ch);
      if (kind === 'faction' && field === 'exposure') {
        for (const t of EXPOSURE_THRESHOLDS) if (from_ < t && to_ >= t) {
          entry.flags.push(`${obj.name}: Exposure reached ${t}`);
          triggers.push({ slot: `exposure:${id}:${t}`, table: 'exposure', level: t, faction_id: +id });
        }
      }
      if (kind === 'faction' && field === 'stability' && to_ === 0 && from_ > 0) {
        entry.flags.push(`${obj.name} has fractured (Stability 0)`);
        triggers.push({ slot: `schism:${id}`, table: 'schism', faction_id: +id });
      }
      return ch;
    };

    // Raise what a character knows about something (never lowers it)
    const reveal = (kind, id, cid, stage, label) => {
      if (stage <= knownStage(kind, id, cid)) return;
      (known[`${kind}:${id}`] ||= {})[cid] = stage;
      const prev = st.reveals.find(r => r.entity_kind === kind && r.entity_id === id && r.character_id === cid);
      if (prev) prev.stage = stage; else st.reveals.push({ entity_kind: kind, entity_id: id, character_id: cid, stage });
      entry.effects.push({ kind: 'reveal', entity_kind: kind, id, stage, label });
    };

    if (act) {
      if (!entry.included) { entries.push(entry); continue; }
      const primary = resolveAction(act, entry, g, lead, p, { st, fx, reveal, rng, seeds, ev, rel });
      if (tables && g) drawAll(primary);
      entries.push(entry);
      continue;
    }
    if (g.status !== 'active') { entry.skipped = `Goal already ${g.status}`; entries.push(entry); continue; }
    if (!entry.included) { entries.push(entry); continue; }

    const primary = [];
    if (ev.type === 'deadline') {
      entry.progress_before = entry.progress_after = g.progress;
      if (g.progress < g.target) {
        entry.outcome = 'missed';
        fx('goal', g.id, 'status', 'failed', 'Deadline passed: goal failed');
        if (lead) fx('faction', lead.id, 'stability', Math.max(0, lead.stability - 1), 'Failed goal costs Stability');
        primary.push({ slot: 'setback', table: 'setback', faction_id: g.faction_id, hook: g.on_fail || '' });
      } else entry.outcome = 'met';
    } else {
      // ── A roll ──
      const target = goalTarget(st, g);
      const holdings = fid => E.holdings(fid, Object.values(st.places), Object.values(st.goals));
      const rollers = [lead, ...(g.participants || []).map(id => st.factions[id])].filter(f => f && !f.archived);
      if (!lead || lead.archived) { entry.skipped = lead ? `${lead.name} is archived` : 'The faction is gone'; entries.push(entry); continue; }
      const leadPool = E.pool(lead, g, { cast: st.cast, target, relation: rel(lead.id, target?.id), lead: true, holdings: holdings(lead.id) });
      entry.difficulty = leadPool.difficulty; entry.dparts = leadPool.dparts;
      const canSpend = entry.spend && lead.stability > 0;
      if (entry.spend && !canSpend) entry.flags.push('No Stability left to spend');
      entry.rolls = rollers.map((f, i) => {
        const pr = i === 0 ? leadPool : E.pool(f, g, { cast: st.cast, target, relation: rel(f.id, target?.id), lead: false, holdings: holdings(f.id) });
        let seed = p.seeds?.[f.id];
        if (!Array.isArray(seed) || seed.length < SEED_LEN) { seed = newSeed(rng); (seeds[ev.key] ||= {})[f.id] = seed; }
        let k = 0;
        const r = Dice.roll({ pool: pr.dice, difficulty: leadPool.difficulty, willpower: i === 0 && canSpend, rng: () => seed[k++] });
        return { faction_id: f.id, faction_name: f.name, parts: pr.parts, dice: r.dice, successes: r.successes, outcome: r.outcome };
      });
      let total = entry.rolls.reduce((s, r) => s + r.successes, 0);
      let botchers = entry.rolls.filter(r => r.outcome === 'botch').map(r => r.faction_id);
      // M20 teamwork (p. 391): one participant's botch ruins the shared roll
      if (botchers.length) total = 0;
      if (entry.override) {
        total = Math.max(0, Math.min(99, entry.override.successes | 0));
        botchers = entry.override.botch ? [lead.id] : [];
        if (entry.override.botch) total = 0;
      }
      entry.successes = total;
      entry.outcome = botchers.length ? 'botch' : total > 0 ? 'success' : 'failure';
      entry.progress_before = g.progress;
      if (canSpend) fx('faction', lead.id, 'stability', lead.stability - 1, 'Spent Stability for an automatic success');

      if (entry.outcome === 'botch') {
        for (const id of botchers) {
          const f = st.factions[id];
          fx('faction', id, `assets.${g.asset}`, Math.max(1, f.assets[g.asset] - 1), `Botch costs a dot of ${E.ASSETS.includes(g.asset) ? g.asset : 'the Asset'}`);
          const ex = E.botchExposure(g.method);
          if (ex) fx('faction', id, 'exposure', Math.min(10, f.exposure + ex), 'Botch draws attention');
        }
        if (g.all_or_nothing) {
          fx('goal', g.id, 'progress', 0, 'All or nothing: the work is ruined');
          fx('goal', g.id, 'status', 'failed', 'All or nothing: the goal fails');
        }
        primary.push({ slot: 'botch', table: 'botch', faction_id: lead.id });
      } else if (total > 0) {
        fx('goal', g.id, 'progress', Math.min(g.target, g.progress + total), `+${total} progress`);
        if (total >= WINDFALL_AT && options.windfalls) primary.push({ slot: 'windfall', table: 'windfall', faction_id: lead.id });
        if (g.progress >= g.target) primary.push(...complete(g, lead, ev.date, fx, st, rel));
      } else {
        primary.push({ slot: 'complication', table: 'complication', faction_id: lead.id, chance: options.complications });
      }
    }

    // ── Consequences: the result's own table, then any thresholds crossed on the way ──
    function drawAll(primary) {
      const queue = [...primary, ...triggers.splice(0)];
      const seen = new Set();
      while (queue.length && entry.consequences.length < MAX_DRAWS) {
        const t = queue.shift();
        if (seen.has(t.slot)) continue;
        seen.add(t.slot);
        const d = p.draws?.[t.slot] || {};
        let r = d.r;
        if (!Array.isArray(r) || r.length < 3) { r = [rf(), rf(), rf()]; (draws[ev.key] ||= {})[t.slot] = r; }
        entry.consequences.push(drawOne(t, d, r, { g, ev, st, fx, rel, tables, entry }));
        queue.push(...triggers.splice(0));
      }
    }
    if (tables) drawAll(primary);
    entry.progress_after = g.progress;
    entries.push(entry);
  }
  return { entries, state: st, seeds, draws };
}

// One player's downtime action (§5.3). Returns consequence triggers (a goal
// the players helped finish draws its Triumph).
function resolveAction(a, entry, g, lead, p, { st, fx, reveal, rng, seeds, ev, rel }) {
  const D = Downtime.ACTIONS[a.kind];
  const primary = [];
  if (a.kind === 'craft') { resolveCraft(a, entry, p, { st, rng, seeds, ev }); return primary; }
  if (a.kind === 'lie_low') { entry.outcome = 'noted'; return primary; }
  if (D.target === 'goal' && (!g || g.status !== 'active')) { entry.skipped = g ? `The goal is already ${g.status}` : 'The goal is gone'; return primary; }

  let seed = p.seeds?.pc;
  if (!Array.isArray(seed) || seed.length < SEED_LEN) { seed = newSeed(rng); (seeds[ev.key] ||= {}).pc = seed; }
  let k = 0;
  const r = Dice.roll({ pool: a.pool.dice, difficulty: entry.difficulty, rng: () => seed[k++] });
  entry.rolls = [{ character_id: a.character_id, name: a.character_name, parts: a.pool.parts, dice: r.dice, successes: r.successes, outcome: r.outcome }];
  let s = r.successes, botch = r.outcome === 'botch';
  if (entry.override) { s = entry.override.botch ? 0 : Math.max(0, Math.min(99, entry.override.successes | 0)); botch = !!entry.override.botch; }
  entry.successes = s;
  entry.outcome = botch ? 'botch' : s > 0 ? 'success' : 'failure';
  const noticed = f => f && fx('faction', f.id, 'pc_standing', Math.max(-3, (f.pc_standing || 0) - 1), `${f.name} noticed ${a.character_name}`);

  switch (a.kind) {
    case 'assist':
    case 'interfere': {
      entry.progress_before = g.progress;
      const sign = a.kind === 'assist' ? 1 : -1;
      if (botch) {
        if (a.kind === 'assist') fx('goal', g.id, 'progress', Math.max(0, g.progress - 1), 'The help backfires');
        else noticed(lead);
      } else if (s > 0) {
        fx('goal', g.id, 'progress', Math.max(0, Math.min(g.target, g.progress + sign * s)), `${a.character_name}: ${sign > 0 ? '+' : '−'}${s} progress`);
        if (g.progress >= g.target && g.status === 'active') primary.push(...complete(g, lead, ev.date, fx, st, rel));
      }
      entry.progress_after = g.progress;
      break;
    }
    case 'lead': {
      const f = st.factions[g ? g.faction_id : a.faction_id];
      if (botch) { noticed(f); break; }
      const stage = Downtime.stageFromSuccesses(s);
      if (!stage) break;
      if (f) reveal('faction', f.id, a.character_id, 1, `${a.character_name} learns of ${f.name}`);
      const goals = g ? [g] : Object.values(st.goals).filter(x => x.faction_id === a.faction_id && x.status === 'active');
      if (!goals.length) entry.flags.push(`${f?.name || 'They'} have no active goals to uncover`);
      for (const x of goals) reveal('goal', x.id, a.character_id, stage, `${a.character_name}: ${x.title} (${Downtime.STAGE_LABELS[stage]})`);
      break;
    }
    case 'tend': {
      const t = st.ties[a.tie_id];
      if (!t) { entry.flags.push('That tie is gone'); break; }
      if (s > 0 && !botch) fx('tie', t.id, 'threatened', 0, `${a.character_name}’s ${Downtime.TIE_BACKGROUNDS[t.background] || t.background} is safe again`);
      break;
    }
    case 'project': {
      const pr = st.projects[a.project_id];
      if (!pr || pr.status !== 'active') { entry.flags.push(pr ? `The project is already ${pr.status}` : 'The project is gone'); break; }
      entry.progress_before = pr.progress;
      if (botch) {
        if (pr.all_or_nothing) {
          fx('project', pr.id, 'progress', 0, 'All or nothing: the work is ruined');
          fx('project', pr.id, 'status', 'failed', 'All or nothing: the project fails');
        } else entry.flags.push('A setback: no progress this time');
      } else if (s > 0) {
        fx('project', pr.id, 'progress', Math.min(pr.target, pr.progress + s), `+${s} progress on ${pr.title}`);
        if (pr.progress >= pr.target) fx('project', pr.id, 'status', 'complete', `${pr.title} is complete`);
      }
      entry.progress_after = pr.progress;
      entry.project_target = pr.target;
      break;
    }
  }
  return primary;
}

// A sitting at a Wonder in the making (js/wonder-craft.js). Nothing is taken from
// the character here: st.makers holds what they would have left, so a second
// sitting in the same turn can't spend it twice, and committing pays the bill.
function resolveCraft(a, entry, p, { st, rng, seeds, ev }) {
  const c = st.crafts[a.craft_id], maker = st.makers[a.character_id];
  if (!c || !maker || c.status !== 'active') { entry.skipped = c && c.status === 'ruined' ? 'The Wonder was destroyed' : c && c.status === 'complete' ? 'The Wonder is already finished' : 'The Wonder is no longer in the making'; return; }
  entry.craft_id = c.id; entry.craft_name = c.name;
  let seed = p.seeds?.craft;
  if (!Array.isArray(seed) || seed.length < CRAFT_SEED) { seed = newSeed(rng, CRAFT_SEED); (seeds[ev.key] ||= {}).craft = seed; }
  let k = 0;
  const r = Craft.work({ design: c.design, state: c.state, maker, choices: a.opts, override: c.override, difficulty: p.difficulty || null, fixed: entry.override,
    maxRolls: Math.floor(CRAFT_SEED / Math.max(10, Craft.pool(maker, Craft.choices(c.state.step, a.opts)).dice)), roll: o => Dice.roll({ ...o, rng: () => seed[k++] }) });
  if (r.error) { entry.skipped = r.error.replace(/\.$/, ''); return; }
  entry.difficulty = r.difficulty; entry.dparts = r.parts; entry.craft_step = Craft.STEPS[r.step];
  entry.rolls = r.rolls.map(x => ({ character_id: a.character_id, name: a.character_name, parts: r.pool.parts, dice: x.dice, successes: x.successes, outcome: x.outcome }));
  entry.successes = r.successes; entry.outcome = r.outcome; entry.says = r.says;
  entry.progress_before = r.before; entry.progress_after = r.after; entry.project_target = r.target;
  entry.effects.push(...r.says.map(label => ({ kind: 'craft', id: c.id, label: label.replace(/\.$/, '') })));
  c.state = r.state; c.status = r.status; st.makers[a.character_id] = r.maker;
  if (r.status === 'complete') st.made.push({ character_id: a.character_id, craft_id: c.id, state: r.state, maker: r.maker });
}

// Who a goal is aimed at: its target faction, or failing that whoever holds
// its target place (unless that is the faction itself)
function goalTarget(st, g) {
  if (g.target_faction_id) return st.factions[g.target_faction_id] || null;
  const pl = g.target_place_id ? st.places[g.target_place_id] : null;
  return pl && pl.controller_id && pl.controller_id !== g.faction_id ? st.factions[pl.controller_id] || null : null;
}

// A place changes hands: the new holder stops contesting it, and every PC tie
// to the place is put in danger
function transferPlace(pl, toId, label, { st, fx, sink }) {
  fx('place', pl.id, 'controller_id', toId, label, sink);
  if (toId && (pl.contested || []).includes(toId)) fx('place', pl.id, 'contested', pl.contested.filter(x => x !== toId), `${pl.name} is no longer contested by the new holder`, sink);
  for (const t of Object.values(st.ties)) {
    if (t.place_id === pl.id && !t.threatened) fx('tie', t.id, 'threatened', 1, `${t.character_name}’s ${Downtime.TIE_BACKGROUNDS[t.background] || t.background} (${pl.name}) is in danger`, sink);
  }
}

// The faction on worst terms with `fid` (relation below 0), ties broken by r
function worstRival(st, rel, fid, r) {
  const others = Object.values(st.factions).filter(f => f.id !== fid && !f.archived).map(f => ({ f, v: rel(fid, f.id) })).filter(x => x.v < 0);
  if (!others.length) return null;
  const min = Math.min(...others.map(x => x.v));
  const worst = others.filter(x => x.v === min).sort((a, b) => a.f.id - b.f.id);
  return worst[Math.floor(r * worst.length)].f;
}

// Draw (or take the Storyteller's choice) for one trigger and apply its effects
function drawOne(t, d, r, { g, ev, st, fx, rel, tables, entry }) {
  const self = st.factions[t.faction_id];
  const isLead = t.faction_id === g.faction_id;
  const c = { slot: t.slot, table: t.table, level: t.level || 0, faction_id: t.faction_id, faction_name: self?.name || '?',
    hook: t.hook || '', entry_id: null, text: '', effects: [], off: !!d.off, custom: false, none: false, chance: t.chance || null };
  if (!self) { c.none = true; c.reason = 'The faction is gone'; return c; }

  // A complication only comes up as often as the chronicle says, unless forced
  if (t.table === 'complication' && !d.force && !d.pick && !d.custom) {
    const hit = t.chance === 'always' || (t.chance === 'third' && r[0] < 1 / 3);
    if (!hit) { c.none = true; c.reason = t.chance === 'never' ? 'Complications are off for this chronicle' : 'No complication this time (1 in 3)'; return c; }
  }

  // Who is involved
  const target = isLead ? goalTarget(st, g) : null;
  const rival = target && !target.archived ? target : worstRival(st, rel, self.id, r[2]);
  const castPool = (pickKind) => {
    const ids = pickKind === 'leverage' && isLead ? (g.leverage || []).map(l => l.cast_id) : Object.keys(st.cast).map(Number).filter(id => st.cast[id].faction_id === self.id);
    return ids.filter(id => st.cast[id] && st.cast[id].status === 'active').sort((a, b) => a - b);
  };

  let entryDef = null;
  if (d.custom) { c.custom = true; c.text = String(d.custom).slice(0, 2000); }
  else {
    entryDef = d.pick ? tables.find(e => e.id === d.pick && e.table === t.table) : null;
    if (!entryDef) entryDef = Tables.pick(Tables.candidates(tables, { table: t.table, line: self.line, method: isLead ? g.method : null, level: t.level }), r[1]);
    if (!entryDef) { c.none = true; c.reason = 'No entries in this table'; return c; }
    c.entry_id = entryDef.id; c.picked = !!d.pick && d.pick === entryDef.id;
  }

  // The cast member named in the text and hit by any cast effect
  const castEff = entryDef?.effects.find(e => e.type === 'cast');
  const pool = castPool(castEff?.pick || 'member');
  const member = d.cast && pool.includes(+d.cast) ? +d.cast : pool.length ? pool[Math.floor(r[2] * pool.length)] : null;
  c.cast_options = castEff ? pool.map(id => ({ id, name: st.cast[id].name })) : [];
  c.cast_id = castEff ? member : null;
  const vars = { self: self.name, rival: rival?.name, member: member ? st.cast[member].name : null, goal: g.title };
  if (entryDef) c.text = Tables.fill(entryDef.text, vars);
  c.rival_id = rival?.id || null; c.rival_name = rival?.name || null;

  const effects = entryDef ? entryDef.effects : [];
  // Force is loud: a complication costs Exposure on top of whatever the table says
  const rules = t.table === 'complication' && isLead && g.method === 'force' ? [{ type: 'exposure', who: 'self', n: 1, rule: true }] : [];
  for (const e of [...rules, ...effects]) {
    const out = { desc: e.rule ? 'Force is loud: Exposure +1' : Tables.describeEffect({ ...e, title: e.title ? Tables.fill(e.title, vars) : e.title }), changes: [], skipped: null };
    c.effects.push(out);
    if (c.off) { out.skipped = 'Ignored'; continue; }
    out.skipped = applyEffect(e, { self, rival, member, g, isLead, ev, st, fx, rel, vars, sink: out.changes, c, r });
  }
  return c;
}

// Apply one structured effect. Returns null, or why it could not apply.
function applyEffect(e, { self, rival, member, g, isLead, ev, st, fx, rel, vars, sink, r = [0, 0, 0] }) {
  const who = e.who === 'rival' ? rival : self;
  if ((e.who === 'rival' || ['relation', 'rival_progress', 'spawn_goal'].includes(e.type) || (e.type === 'place' && e.action === 'contest')) && !rival) return 'No rival (set a target or a hostile relation)';
  switch (e.type) {
    case 'stability': fx('faction', who.id, 'stability', Math.max(0, Math.min(E.maxStability(who.tier), who.stability + e.n)), 'Consequence', sink); return null;
    case 'exposure':  fx('faction', who.id, 'exposure', Math.max(0, Math.min(10, who.exposure + e.n)), 'Consequence', sink); return null;
    case 'asset': {
      const a = e.asset === 'rolled' ? g.asset : e.asset;
      if (!E.ASSETS.includes(a)) return 'Unknown Asset';
      fx('faction', who.id, `assets.${a}`, Math.max(1, Math.min(5, (who.assets[a] ?? 1) + e.n)), 'Consequence', sink); return null;
    }
    case 'relation': {
      const k = self.id < rival.id ? `${self.id}:${rival.id}` : `${rival.id}:${self.id}`;
      fx('relation', k, 'value', Math.max(-3, Math.min(3, rel(self.id, rival.id) + e.n)), `${self.name} and ${rival.name}`, sink); return null;
    }
    case 'standing': fx('faction', self.id, 'pc_standing', Math.max(-3, Math.min(3, (self.pc_standing || 0) + e.n)), 'Standing with the players', sink); return null;
    case 'cast': {
      if (!member) return e.pick === 'leverage' ? 'No active leverage NPC on this goal' : 'No active cast in this faction';
      if (e.status === 'defected') {
        if (!rival) return 'No rival to defect to';
        fx('cast', member, 'faction_id', rival.id, `Defects to ${rival.name}`, sink); return null;
      }
      fx('cast', member, 'status', e.status, st.cast[member].name, sink); return null;
    }
    case 'progress': {
      if (!isLead) return 'Not this faction’s goal';
      if (g.status !== 'active') return 'The goal is already settled';
      // A consequence never finishes a goal by itself: the next roll does
      fx('goal', g.id, 'progress', Math.max(0, Math.min(g.target - 1, g.progress + e.n)), 'Consequence', sink); return null;
    }
    case 'rival_progress': {
      const rg = Object.values(st.goals).filter(x => x.faction_id === rival.id && x.status === 'active')
        .sort((a, b) => (b.target_faction_id === self.id) - (a.target_faction_id === self.id) || a.id - b.id)[0];
      if (!rg) return `${rival.name} has no active goal`;
      fx('goal', rg.id, 'progress', Math.max(0, Math.min(rg.target - 1, rg.progress + e.n)), `${rival.name}: ${rg.title}`, sink); return null;
    }
    case 'spawn_goal': {
      const sg = { faction_id: rival.id, target_faction_id: self.id, title: Tables.fill(e.title, vars), asset: e.asset, method: e.method, scope: 'minor', from_key: ev.key };
      st.spawned.push(sg); sink.push({ kind: 'spawn', label: `${rival.name}: ${sg.title}` }); return null;
    }
    case 'event': {
      const ev2 = { date: Astro.addDays(ev.date, e.days | 0), title: Tables.fill(e.title, vars), faction_id: self.id };
      st.events.push(ev2); sink.push({ kind: 'event', label: `${ev2.date}: ${ev2.title}` }); return null;
    }
    case 'tie_threat': {
      const hit = Object.values(st.ties).filter(t => !t.threatened && (t.faction_id === self.id || (member && t.cast_id === member)));
      if (!hit.length) return 'No PC ties to them';
      for (const t of hit) fx('tie', t.id, 'threatened', 1, `${t.character_name}’s ${Downtime.TIE_BACKGROUNDS[t.background] || t.background}`, sink);
      return null;
    }
    case 'rumour': {
      const text = Tables.fill(e.title, vars);
      st.rumours.push(text); sink.push({ kind: 'rumour', label: text }); return null;
    }
    case 'place': {
      // `who` is the faction the effect is about; `other` is the other side
      const other = who === self ? rival : self;
      const places = Object.values(st.places).sort((a, b) => a.id - b.id);
      const tp = isLead && g.target_place_id ? st.places[g.target_place_id] : null;
      const choose = list => list.length ? list[Math.floor(r[0] * list.length)] : null;
      if (e.action === 'gain') {
        const pl = tp && tp.controller_id !== who.id ? tp
          : other ? choose(places.filter(p => p.controller_id === other.id)) : null;
        if (!pl) return other ? `${other.name} holds no places` : 'No place to take (no target place and no rival)';
        transferPlace(pl, who.id, `${who.name} takes ${pl.name}`, { st, fx, sink }); return null;
      }
      const held = places.filter(p => p.controller_id === who.id);
      if (!held.length) return `${who.name} holds no places`;
      if (e.action === 'contest') {
        const open = held.filter(p => !(p.contested || []).includes(other.id));
        const pl = (tp && open.includes(tp)) ? tp : choose(open);
        if (!pl) return `${other.name} already contests everything ${who.name} holds`;
        fx('place', pl.id, 'contested', [...(pl.contested || []), other.id], `${other.name} contests ${pl.name}`, sink); return null;
      }
      const pl = (tp && held.includes(tp)) ? tp : choose(held);
      transferPlace(pl, other ? other.id : null, other ? `${pl.name} falls to ${other.name}` : `${who.name} loses ${pl.name}; nobody holds it now`, { st, fx, sink });
      return null;
    }
  }
  return 'Unknown effect';
}

function complete(g, lead, date, fx, st, rel) {
  fx('goal', g.id, 'status', 'complete', 'Goal complete');
  fx('goal', g.id, 'completed_on', date, 'Completed on');
  if (!lead) return [];
  if (g.kind === 'seize' && st) {
    const pl = st.places[g.target_place_id];
    if (pl && pl.controller_id !== lead.id) {
      const prev = pl.controller_id ? st.factions[pl.controller_id] : null;
      transferPlace(pl, lead.id, `${lead.name} takes ${pl.name}`, { st, fx });
      if (prev) {
        fx('faction', prev.id, 'stability', Math.max(0, prev.stability - 1), `${prev.name} lost ${pl.name}`);
        const k = lead.id < prev.id ? `${lead.id}:${prev.id}` : `${prev.id}:${lead.id}`;
        fx('relation', k, 'value', Math.max(-3, rel(lead.id, prev.id) - 1), `${lead.name} and ${prev.name}`);
      }
    }
  }
  if ((g.kind === 'rebuild' || g.kind === 'expand') && E.ASSETS.includes(g.asset)) {
    fx('faction', lead.id, `assets.${g.asset}`, Math.min(5, lead.assets[g.asset] + 1), `${E.KINDS[g.kind].label}: +1 ${g.asset}`);
  } else if (g.kind === 'lie_low') {
    fx('faction', lead.id, 'exposure', Math.max(0, lead.exposure - E.LIE_LOW_EXPOSURE), 'Lying low: Exposure falls');
  } else if (g.kind === 'consolidate') {
    fx('faction', lead.id, 'stability', Math.min(E.maxStability(lead.tier), lead.stability + E.CONSOLIDATE_STABILITY), 'Consolidated: Stability restored');
  }
  return [{ slot: 'triumph', table: 'triumph', faction_id: lead.id, hook: g.on_complete || '' }];
}

// Net change per faction and goal across a simulated turn, for the review footer
function summarise(base, state) {
  const factions = [], goals = [], cast = [], relations = [];
  for (const [id, f] of Object.entries(state.factions)) {
    const b = base.factions[id]; const ch = [];
    for (const a of E.ASSETS) if (b.assets[a] !== f.assets[a]) ch.push({ field: a, from: b.assets[a], to: f.assets[a] });
    for (const k of ['stability', 'exposure', 'pc_standing']) if ((b[k] || 0) !== (f[k] || 0)) ch.push({ field: k, from: b[k] || 0, to: f[k] || 0 });
    if (ch.length) factions.push({ id: +id, name: f.name, changes: ch });
  }
  for (const g of base.goals) {
    const s = state.goals[g.id];
    if (s.progress !== g.progress || s.status !== g.status) goals.push({ id: g.id, title: g.title, faction_id: g.faction_id, from: g.progress, to: s.progress, target: g.target, status_from: g.status, status: s.status });
  }
  for (const [id, k] of Object.entries(state.cast || {})) {
    const b = base.cast[id];
    if (b && (b.status !== k.status || b.faction_id !== k.faction_id)) cast.push({ id: +id, name: k.name, status_from: b.status, status: k.status, faction_from: b.faction_id, faction_id: k.faction_id });
  }
  const before = {};
  for (const r of base.relations || []) before[`${r.faction_a}:${r.faction_b}`] = r.value;
  for (const [k, v] of Object.entries(state.rel || {})) {
    if ((before[k] || 0) !== v) { const [a, b] = k.split(':').map(Number); relations.push({ faction_a: a, faction_b: b, from: before[k] || 0, to: v }); }
  }
  const projects = [], ties = [];
  for (const [id, pr] of Object.entries(state.projects || {})) {
    const b = base.projects[id];
    if (b && (b.progress !== pr.progress || b.status !== pr.status)) projects.push({ id: +id, title: pr.title, character_name: pr.character_name, from: b.progress, to: pr.progress, target: pr.target, status_from: b.status, status: pr.status });
  }
  for (const [id, t] of Object.entries(state.ties || {})) {
    const b = base.ties[id];
    if (b && !!b.threatened !== !!t.threatened) ties.push({ id: +id, character_name: t.character_name, background: t.background, threatened: !!t.threatened });
  }
  const crafts = [];
  for (const [id, c] of Object.entries(state.crafts || {})) {
    const b = base.crafts[id];
    if (b && (b.status !== c.status || JSON.stringify(b.state) !== JSON.stringify(c.state))) crafts.push({ id: +id, name: c.name, character_name: c.character_name, status: c.status,
      from: `${Craft.STEPS[b.state.step]} ${b.state.progress}`, to: `${Craft.STEPS[c.state.step]} ${c.state.progress} of ${Craft.target(c.design, c.state)}` });
  }
  const places = [];
  for (const [id, pl] of Object.entries(state.places || {})) {
    const b = base.places[id];
    if (b && (b.controller_id !== pl.controller_id || JSON.stringify(b.contested || []) !== JSON.stringify(pl.contested || []))) {
      places.push({ id: +id, name: pl.name, controller_from: b.controller_id, controller_id: pl.controller_id, contested_from: b.contested || [], contested: pl.contested || [] });
    }
  }
  return { factions, goals, cast, relations, spawned: state.spawned || [], events: state.events || [],
    projects, crafts, ties, reveals: state.reveals || [], rumours: state.rumours || [], places };
}

// The next roll date for each goal after a committed window: the roll after the
// last one scheduled in it (rolled, excluded or skipped alike: that time passed).
function nextRolls(goals, from, to) {
  const out = {};
  for (const ev of schedule(goals, from, to)) {
    if (ev.type !== 'roll') continue;
    const g = goals.find(x => x.id === ev.goal_id);
    out[g.id] = Astro.addDays(ev.date, Math.max(1, g.cadence_days | 0 || 7));
  }
  return out;
}

module.exports = { goalTarget, SEED_LEN, MAX_WINDOW_DAYS, MAX_ENTRIES, EXPOSURE_THRESHOLDS, WINDFALL_AT, MAX_DRAWS, schedule, simulate, summarise, nextRolls, newSeed };
