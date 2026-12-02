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

const SEED_LEN = 40;                 // dice pre-rolled per participant per roll
const MAX_WINDOW_DAYS = 366;
const MAX_ENTRIES = 1000;
const EXPOSURE_THRESHOLDS = [4, 7, 10];

const d10 = () => crypto.randomInt(1, 11);
const newSeed = (rng = d10) => Array.from({ length: SEED_LEN }, rng);
const clone = o => JSON.parse(JSON.stringify(o));

// Every roll and deadline due in (from, to], in the order they resolve:
// by date, rolls before deadlines on the same day, then by goal id.
// Roll dates at or before `from` were skipped (the date was moved without
// rolling), so the schedule catches up along the cadence without rolling them.
function schedule(goals, from, to) {
  const out = [];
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
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'roll' ? -1 : 1) || a.goal_id - b.goal_id);
}

// base: { factions: {id: faction}, goals: [goal], cast: {id: {name, status}}, relations: [{faction_a, faction_b, value}] }
// params: { entries: { key: { seeds: {factionId: [d10...]}, override: {successes, botch}, included, spend, note } } }
// Returns { entries, state, seeds } where `seeds` holds dice generated for
// entries that had none (the caller persists them so the draft is stable).
function simulate(base, from, to, params = {}, rng = d10) {
  const st = { factions: clone(base.factions), goals: Object.fromEntries(base.goals.map(g => [g.id, clone(g)])) };
  const rel = (a, b) => {
    if (!a || !b) return 0;
    const [x, y] = a < b ? [a, b] : [b, a];
    return (base.relations || []).find(r => r.faction_a === x && r.faction_b === y)?.value || 0;
  };
  const P = params.entries || {};
  const seeds = {};
  const entries = [];

  for (const ev of schedule(base.goals, from, to)) {
    const g = st.goals[ev.goal_id];
    const p = P[ev.key] || {};
    const lead = st.factions[g.faction_id];
    const entry = {
      key: ev.key, type: ev.type, date: ev.date, goal_id: g.id, goal_title: g.title,
      faction_id: g.faction_id, faction_name: lead?.name || '?',
      included: p.included !== false, note: p.note || '', spend: !!p.spend, override: p.override || null,
      effects: [], flags: [],
    };
    // Every state change goes through fx(), so it is shown and can be summarised
    const fx = (kind, id, field, to_, label) => {
      const obj = kind === 'faction' ? st.factions[id] : st.goals[id];
      if (!obj) return;
      const from_ = field.includes('.') ? obj[field.split('.')[0]][field.split('.')[1]] : obj[field];
      if (from_ === to_) return;
      if (field.includes('.')) obj[field.split('.')[0]][field.split('.')[1]] = to_; else obj[field] = to_;
      entry.effects.push({ kind, id, field, from: from_, to: to_, label });
      if (kind === 'faction' && field === 'exposure') {
        for (const t of EXPOSURE_THRESHOLDS) if (from_ < t && to_ >= t) entry.flags.push(`${obj.name}: Exposure reached ${t}`);
      }
      if (kind === 'faction' && field === 'stability' && to_ === 0 && from_ > 0) entry.flags.push(`${obj.name} has fractured (Stability 0)`);
    };

    if (g.status !== 'active') { entry.skipped = `Goal already ${g.status}`; entries.push(entry); continue; }
    if (!entry.included) { entries.push(entry); continue; }

    if (ev.type === 'deadline') {
      entry.progress_before = entry.progress_after = g.progress;
      if (g.progress < g.target) {
        entry.outcome = 'missed';
        fx('goal', g.id, 'status', 'failed', 'Deadline passed: goal failed');
        if (lead) fx('faction', lead.id, 'stability', Math.max(0, lead.stability - 1), 'Failed goal costs Stability');
      } else entry.outcome = 'met';
      entries.push(entry);
      continue;
    }

    // ── A roll ──
    const target = g.target_faction_id ? st.factions[g.target_faction_id] : null;
    const rollers = [lead, ...(g.participants || []).map(id => st.factions[id])].filter(f => f && !f.archived);
    if (!lead || lead.archived) { entry.skipped = lead ? `${lead.name} is archived` : 'The faction is gone'; entries.push(entry); continue; }
    const leadPool = E.pool(lead, g, { cast: base.cast, target, relation: rel(lead.id, target?.id), lead: true });
    entry.difficulty = leadPool.difficulty; entry.dparts = leadPool.dparts;
    const canSpend = entry.spend && lead.stability > 0;
    if (entry.spend && !canSpend) entry.flags.push('No Stability left to spend');
    entry.rolls = rollers.map((f, i) => {
      const pr = i === 0 ? leadPool : E.pool(f, g, { cast: base.cast, target, relation: rel(f.id, target?.id), lead: false });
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
    } else if (total > 0) {
      fx('goal', g.id, 'progress', Math.min(g.target, g.progress + total), `+${total} progress`);
      if (g.progress >= g.target) complete(g, lead, ev.date, fx);
    }
    entry.progress_after = g.progress;
    entries.push(entry);
  }
  return { entries, state: st, seeds };
}

function complete(g, lead, date, fx) {
  fx('goal', g.id, 'status', 'complete', 'Goal complete');
  fx('goal', g.id, 'completed_on', date, 'Completed on');
  if (!lead) return;
  if ((g.kind === 'rebuild' || g.kind === 'expand') && E.ASSETS.includes(g.asset)) {
    fx('faction', lead.id, `assets.${g.asset}`, Math.min(5, lead.assets[g.asset] + 1), `${E.KINDS[g.kind].label}: +1 ${g.asset}`);
  } else if (g.kind === 'lie_low') {
    fx('faction', lead.id, 'exposure', Math.max(0, lead.exposure - E.LIE_LOW_EXPOSURE), 'Lying low: Exposure falls');
  } else if (g.kind === 'consolidate') {
    fx('faction', lead.id, 'stability', Math.min(E.maxStability(lead.tier), lead.stability + E.CONSOLIDATE_STABILITY), 'Consolidated: Stability restored');
  }
}

// Net change per faction and goal across a simulated turn, for the review footer
function summarise(base, state) {
  const factions = [], goals = [];
  for (const [id, f] of Object.entries(state.factions)) {
    const b = base.factions[id]; const ch = [];
    for (const a of E.ASSETS) if (b.assets[a] !== f.assets[a]) ch.push({ field: a, from: b.assets[a], to: f.assets[a] });
    for (const k of ['stability', 'exposure']) if (b[k] !== f[k]) ch.push({ field: k, from: b[k], to: f[k] });
    if (ch.length) factions.push({ id: +id, name: f.name, changes: ch });
  }
  for (const g of base.goals) {
    const s = state.goals[g.id];
    if (s.progress !== g.progress || s.status !== g.status) goals.push({ id: g.id, title: g.title, faction_id: g.faction_id, from: g.progress, to: s.progress, target: g.target, status_from: g.status, status: s.status });
  }
  return { factions, goals };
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

module.exports = { SEED_LEN, MAX_WINDOW_DAYS, MAX_ENTRIES, EXPOSURE_THRESHOLDS, schedule, simulate, summarise, nextRolls, newSeed };
