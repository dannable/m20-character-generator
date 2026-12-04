// Living setting, phase 3: the faction goal rules (SETTING-PLAN-2026-12-01.md
// §2.5, §3, §4.1). Pure functions shared by the server (turn simulation) and
// the browser (the goal editor's live pool preview), so the two never disagree.
(function (root) {
  const ASSETS  = ['might', 'wealth', 'influence', 'intel', 'mystique'];
  const METHODS = ['force', 'intrigue', 'politics', 'commerce', 'ritual', 'stealth'];

  // Scope sets the target successes; the Storyteller may override the target.
  const SCOPES = {
    minor:       { label: 'Minor',       target: 5,  span: 'a week or two', minTier: 1 },
    significant: { label: 'Significant', target: 10, span: 'a month',       minTier: 1 },
    major:       { label: 'Major',       target: 15, span: 'a season',      minTier: 1 },
    grand:       { label: 'Grand',       target: 25, span: 'a year',        minTier: 3 },
    epochal:     { label: 'Epochal',     target: 40, span: 'years',         minTier: 4 },
  };
  const SCOPE_ORDER = ['minor', 'significant', 'major', 'grand', 'epochal'];

  // What completing a goal does beyond its own story hooks
  const KINDS = {
    standard:    { label: 'Goal',        note: 'Completing it fires its own hooks.' },
    rebuild:     { label: 'Rebuild',     note: 'Wins back one dot of the Asset rolled (after a botch cost one).' },
    expand:      { label: 'Expand',      note: 'Raises the Asset rolled by one dot. Major scope or larger.', minScope: 'major' },
    lie_low:     { label: 'Lie low',     note: 'Lowers Exposure by 3. Rolled with Stealth.', method: 'stealth' },
    consolidate: { label: 'Consolidate', note: 'Restores 2 Stability.' },
    seize:       { label: 'Seize',       note: 'Takes control of the target place. While it runs, the place is contested and its holder gets no dice from it.', needsPlace: true },
  };
  const LIE_LOW_EXPOSURE = 3, CONSOLIDATE_STABILITY = 2;

  const STATUSES = ['active', 'paused', 'complete', 'failed', 'abandoned'];
  const BASE_DIFFICULTY = 6, MIN_DIFFICULTY = 3, MAX_DIFFICULTY = 9;
  const MAX_LEVERAGE = 2, MAX_PARTICIPANTS = 3;
  const MAX_HOLDINGS_BONUS = 2;

  // ── Places (phase 6) ──
  // Who is contesting a place: the Storyteller's list plus every faction with
  // an active Seize goal on it. The holder never contests its own place.
  function contestedBy(place, goals = []) {
    const ids = new Set(place.contested || []);
    for (const g of goals) if (g.kind === 'seize' && g.status === 'active' && g.target_place_id === place.id) ids.add(g.faction_id);
    ids.delete(place.controller_id);
    return [...ids];
  }
  // The places a faction holds that feed an Asset: held and uncontested.
  // A place rated 4 or 5 is worth two dice, any other one; at most +2 in all.
  function holdings(fid, places = [], goals = []) {
    return places.filter(p => p.controller_id === fid && p.asset && !contestedBy(p, goals).length)
      .map(p => ({ id: p.id, name: p.name, asset: p.asset, dice: p.rating >= 4 ? 2 : 1 }));
  }

  const maxStability = tier => 4 + Math.max(1, Math.min(5, tier | 0 || 1));
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // The dice pool and difficulty for one faction rolling one goal, with every
  // term listed so the Storyteller can see why.
  //   f        the rolling faction { tier, assets, methods, stability, exposure }
  //   goal     { asset, method, difficulty_mod, leverage: [{cast_id, bonus}] }
  //   ctx      { cast: id -> {name, status}, target: faction|null, relation: -3..3, lead: bool }
  // Leverage (NPCs) only counts for the lead faction.
  function pool(f, goal, ctx = {}) {
    const parts = [], dparts = [];
    const a = f.assets?.[goal.asset] ?? 1, m = f.methods?.[goal.method] ?? 0;
    parts.push({ label: cap(goal.asset), n: a });
    if (m > 0) parts.push({ label: cap(goal.method), n: m });
    if (ctx.lead !== false) {
      for (const l of goal.leverage || []) {
        const k = ctx.cast?.[l.cast_id];
        if (!k) continue;
        const usable = k.status === 'active';
        parts.push({ label: k.name + (usable ? '' : ` (${k.status})`), n: usable ? (l.bonus === 2 ? 2 : 1) : 0 });
      }
    }
    const held = (ctx.holdings || []).filter(h => h.asset === goal.asset);
    if (held.length) parts.push({ label: 'Holds ' + held.map(h => h.name).join(', '), n: Math.min(MAX_HOLDINGS_BONUS, held.reduce((s, h) => s + h.dice, 0)), holdings: true });
    if ((f.stability ?? 10) <= 3) parts.push({ label: 'Low Stability', n: -2 });
    const dice = Math.max(1, parts.reduce((s, p) => s + p.n, 0));

    dparts.push({ label: 'Base', n: BASE_DIFFICULTY });
    if (m === 0) dparts.push({ label: `No ${cap(goal.method)} (Asset alone)`, n: 1 });
    if (goal.difficulty_mod) dparts.push({ label: 'Storyteller', n: goal.difficulty_mod });
    const t = ctx.target;
    if (t && (t.tier || 1) > (f.tier || 1)) dparts.push({ label: `${t.name || 'Target'} is bigger`, n: (t.tier || 1) - (f.tier || 1) });
    if ((f.exposure || 0) >= 7 && goal.method !== 'stealth') dparts.push({ label: 'High Exposure', n: 1 });
    if (t && goal.method === 'politics' && ctx.relation >= 2) dparts.push({ label: 'Good relations', n: -1 });
    if (t && goal.method === 'politics' && ctx.relation <= -2) dparts.push({ label: 'Bad relations', n: 1 });
    const raw = dparts.reduce((s, p) => s + p.n, 0);
    return { dice, parts, difficulty: clamp(raw, MIN_DIFFICULTY, MAX_DIFFICULTY), dparts };
  }
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';

  // Scope ceiling: Grand needs Tier 3, Epochal Tier 4; allies can pool to reach it
  function scopeAllowed(scope, tiers) {
    const need = SCOPES[scope]?.minTier || 1;
    return Math.max(1, ...tiers) >= need;
  }

  // What a botch costs (plan §4.1; Commerce is quiet, Force is loud)
  function botchExposure(method) { return method === 'commerce' ? 0 : method === 'force' ? 2 : 1; }

  const api = {
    ASSETS, METHODS, SCOPES, SCOPE_ORDER, KINDS, STATUSES, LIE_LOW_EXPOSURE, CONSOLIDATE_STABILITY,
    BASE_DIFFICULTY, MIN_DIFFICULTY, MAX_DIFFICULTY, MAX_LEVERAGE, MAX_PARTICIPANTS, MAX_HOLDINGS_BONUS,
    maxStability, pool, scopeAllowed, botchExposure, contestedBy, holdings,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
