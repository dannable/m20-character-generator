// Unit test for the goal rules (public/js/setting-engine.js) and the turn
// simulation (server/setting-turns.js). Dice are fed by hand, so every outcome
// is deterministic. Usage: node tools/setting-turns-test.js [app dir]
const path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const E = require(path.join(root, 'public/js/setting-engine.js'));
const T = require(path.join(root, 'server/setting-turns.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// Seeds: SEED_LEN dice each. All 10s always succeed; all 2s never do; a 1
// among no successes is a botch.
const L = T.SEED_LEN;
const WIN = Array(L).fill(10), FAIL = Array(L).fill(2), BOTCH = [1, ...Array(L - 1).fill(2)];
const fac = (id, o = {}) => ({ id, name: 'F' + id, tier: 2, stability: 6, exposure: 0, archived: 0,
  assets: { might: 2, wealth: 2, influence: 4, intel: 2, mystique: 1 }, methods: { force: 1, intrigue: 2, politics: 4, commerce: 0, ritual: 0, stealth: 2 }, ...o });
const goal = (id, o = {}) => ({ id, faction_id: 1, title: 'G' + id, kind: 'standard', scope: 'significant', target: 10, progress: 0,
  asset: 'influence', method: 'politics', difficulty_mod: 0, cadence_days: 7, next_roll: '', deadline: '', status: 'active',
  all_or_nothing: false, target_faction_id: null, leverage: [], participants: [], completed_on: '', ...o });
const base = (goals, factions = [fac(1)], extra = {}) => ({ factions: Object.fromEntries(factions.map(f => [f.id, f])), goals, cast: {}, relations: [], ...extra });
// Feed one seed to every entry of goal `gid` for faction `fid`
const seedAll = (b, from, to, fid, seed, more = {}) => {
  const entries = {};
  for (const e of T.schedule(b.goals, from, to)) entries[e.key] = { seeds: { [fid]: seed, ...(more.seeds || {}) }, ...(more.p || {}) };
  return { entries };
};

// ── Pools ──
{
  const f = fac(1);
  let p = E.pool(f, goal(1), {});
  ok(p.dice === 8 && p.difficulty === 6, 'Influence 4 + Politics 4 = 8 dice at difficulty 6');
  p = E.pool(f, goal(1, { leverage: [{ cast_id: 7, bonus: 2 }, { cast_id: 8, bonus: 1 }] }), { cast: { 7: { name: 'Prince', status: 'active' }, 8: { name: 'Rosa', status: 'dead' } } });
  ok(p.dice === 10 && p.parts.some(x => x.label === 'Rosa (dead)' && x.n === 0), 'leverage: +2 for a fitting NPC, nothing from a dead one');
  ok(E.pool({ ...f, stability: 3 }, goal(1), {}).dice === 6, 'Stability 3 or less: -2 dice');
  p = E.pool(f, goal(1, { method: 'commerce' }), {});
  ok(p.dice === 4 && p.difficulty === 7, 'Method 0: the Asset alone at +1 difficulty');
  p = E.pool(f, goal(1), { target: fac(2, { tier: 5 }), relation: 0 });
  ok(p.difficulty === 9, 'acting against a bigger faction: +1 per Tier (capped at 9)');
  ok(E.pool({ ...f, exposure: 7 }, goal(1), {}).difficulty === 7 && E.pool({ ...f, exposure: 7 }, goal(1, { method: 'stealth' }), {}).difficulty === 6, 'Exposure 7+: +1 difficulty except Stealth');
  ok(E.pool(f, goal(1), { target: fac(2), relation: 2 }).difficulty === 5 && E.pool(f, goal(1), { target: fac(2), relation: -2 }).difficulty === 7, 'Politics: good relations -1, bad +1');
  ok(E.pool(f, goal(1, { difficulty_mod: -3 }), {}).difficulty === 3, 'difficulty floors at 3');
  ok(E.pool({ ...f, assets: { ...f.assets, influence: 1 }, stability: 0 }, goal(1, { method: 'ritual' }), {}).dice === 1, 'a pool never drops below one die');
  ok(E.scopeAllowed('grand', [2]) === false && E.scopeAllowed('grand', [2, 3]) === true && E.scopeAllowed('epochal', [3]) === false, 'scope ceilings; allies can lift them');
}

// ── Schedule ──
{
  const s = T.schedule([goal(1, { next_roll: '1999-10-19' }), goal(2, { cadence_days: 14, deadline: '1999-11-01' }), goal(3, { status: 'paused' })], '1999-10-12', '1999-11-12');
  ok(s.filter(e => e.goal_id === 1).map(e => e.date).join() === '1999-10-19,1999-10-26,1999-11-02,1999-11-09', 'weekly goal rolls four times in a month');
  ok(s.filter(e => e.goal_id === 2 && e.type === 'roll').map(e => e.date).join() === '1999-10-26,1999-11-09', 'no next_roll: first roll one cadence after the start');
  ok(s.some(e => e.goal_id === 2 && e.type === 'deadline' && e.date === '1999-11-01'), 'deadline inside the window is scheduled');
  ok(!s.some(e => e.goal_id === 3), 'paused goals do not roll');
  ok(s.every((e, i) => !i || s[i - 1].date <= e.date), 'entries are in date order');
  const late = T.schedule([goal(1, { next_roll: '1999-09-01' })], '1999-10-12', '1999-10-20');
  ok(late.map(e => e.date).join() === '1999-10-13,1999-10-20', 'missed rolls (date moved without rolling) are skipped along the cadence');
  const tie = T.schedule([goal(5, { next_roll: '1999-10-19', deadline: '1999-10-19' }), goal(4, { next_roll: '1999-10-19' })], '1999-10-12', '1999-10-19');
  ok(tie.map(e => e.type + e.goal_id).join() === 'roll4,roll5,deadline5', 'same day: rolls (by goal) before deadlines');
}

const FROM = '1999-10-12', TO = '1999-11-09';   // four weekly rolls: 19, 26, 2, 9
// ── Simulation ──
{
  let b = base([goal(1, { next_roll: '1999-10-19' })]);
  let r = T.simulate(b, FROM, TO, seedAll(b, FROM, TO, 1, WIN));
  ok(r.entries[0].successes === 8 && r.entries[1].progress_after === 10 && r.state.goals[1].status === 'complete', 'all successes: 8 then complete at 10/10');
  ok(r.state.goals[1].completed_on === '1999-10-26', 'completed_on is the roll date');
  ok(r.entries[2].skipped && r.entries[3].skipped, 'later rolls are skipped once complete');
  ok(b.goals[0].progress === 0 && b.factions[1].assets.influence === 4, 'simulation never mutates the base state');

  r = T.simulate(b, FROM, TO, seedAll(b, FROM, TO, 1, FAIL));
  ok(r.entries.every(e => e.outcome === 'failure') && r.state.goals[1].progress === 0, 'all failures: no progress');

  // Botch on an ordinary goal: Asset dot lost, progress kept, Exposure +1; the next roll is smaller
  b = base([goal(1, { next_roll: '1999-10-19', progress: 3 })]);
  const p = { entries: {} };
  p.entries['1@1999-10-19'] = { seeds: { 1: BOTCH } };
  p.entries['1@1999-10-26'] = { seeds: { 1: WIN } };
  r = T.simulate(b, FROM, '1999-10-26', p);
  ok(r.entries[0].outcome === 'botch' && r.state.factions[1].exposure === 1, 'botch: Exposure +1');
  ok(r.entries[0].progress_after === 3, 'botch on an ordinary goal keeps progress');
  ok(r.entries[1].rolls[0].dice.length === 7 && r.state.factions[1].assets.influence === 3, 'the lost Influence dot shrinks the next roll (7 dice)');
  // Force is loud, Commerce quiet
  b = base([goal(1, { next_roll: '1999-10-19', method: 'force', asset: 'might' })]);
  ok(T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } }).state.factions[1].exposure === 2, 'Force botch: Exposure +2');
  b = base([goal(1, { next_roll: '1999-10-19', method: 'commerce', asset: 'wealth' })]);
  ok(T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } }).state.factions[1].exposure === 0, 'Commerce botch: no Exposure');
  // Asset never below 1
  b = base([goal(1, { next_roll: '1999-10-19', asset: 'mystique', method: 'stealth' })]);
  ok(T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } }).state.factions[1].assets.mystique === 1, 'an Asset never drops below 1');

  // All or nothing
  b = base([goal(1, { next_roll: '1999-10-19', progress: 7, all_or_nothing: true })]);
  r = T.simulate(b, FROM, TO, { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } });
  ok(r.state.goals[1].progress === 0 && r.state.goals[1].status === 'failed' && r.state.factions[1].assets.influence === 3, 'all or nothing: a botch wipes progress, fails the goal, still costs the dot');
  ok(r.entries.slice(1).every(e => e.skipped), '... and nothing more is rolled');

  // Deadline
  b = base([goal(1, { next_roll: '1999-10-19', deadline: '1999-10-27' })]);
  r = T.simulate(b, FROM, TO, seedAll(b, FROM, TO, 1, FAIL));
  const dl = r.entries.find(e => e.type === 'deadline');
  ok(dl.outcome === 'missed' && r.state.goals[1].status === 'failed' && r.state.factions[1].stability === 5, 'missed deadline: goal fails, Stability -1');
  r = T.simulate(b, FROM, TO, seedAll(b, FROM, TO, 1, WIN));
  ok(r.entries.find(e => e.type === 'deadline').skipped, 'a goal completed before its deadline skips the deadline check');

  // Kinds
  const kindRun = (o, f = {}) => { const bb = base([goal(1, { next_roll: '1999-10-19', target: 5, ...o })], [fac(1, f)]); return T.simulate(bb, FROM, '1999-10-19', seedAll(bb, FROM, '1999-10-19', 1, WIN)).state.factions[1]; };
  ok(kindRun({ kind: 'rebuild', asset: 'influence' }, { assets: { ...fac(1).assets, influence: 3 } }).assets.influence === 4, 'Rebuild wins back an Asset dot');
  ok(kindRun({ kind: 'expand', asset: 'influence' }).assets.influence === 5, 'Expand raises the Asset');
  ok(kindRun({ kind: 'expand', asset: 'influence' }, { assets: { ...fac(1).assets, influence: 5 } }).assets.influence === 5, '... but never above 5');
  ok(kindRun({ kind: 'lie_low', method: 'stealth', asset: 'intel', target: 4 }, { exposure: 5 }).exposure === 2, 'Lie low: Exposure -3');
  ok(kindRun({ kind: 'consolidate' }, { stability: 2 }).stability === 4, 'Consolidate: Stability +2');
  ok(kindRun({ kind: 'consolidate' }, { stability: 6, tier: 2 }).stability === 6, '... capped at 4 + Tier');

  // Spending Stability (an automatic success that a 1 cannot cancel)
  b = base([goal(1, { next_roll: '1999-10-19' })]);
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH }, spend: true } } });
  ok(r.entries[0].outcome === 'success' && r.entries[0].successes === 1 && r.state.factions[1].stability === 5, 'spending Stability turns a botch into one success and costs a point');
  b = base([goal(1, { next_roll: '1999-10-19' })], [fac(1, { stability: 0 })]);
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: FAIL }, spend: true } } });
  ok(r.entries[0].successes === 0 && r.entries[0].flags.some(f => /No Stability/.test(f)), 'cannot spend Stability you do not have');

  // Teamwork: successes add; one participant's botch ruins the shared roll
  b = base([goal(1, { next_roll: '1999-10-19', participants: [2], target: 30 })], [fac(1), fac(2)]);
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: WIN, 2: WIN } } } });
  ok(r.entries[0].rolls.length === 2 && r.entries[0].successes === 16, 'teamwork: two factions pool their successes');
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: WIN, 2: BOTCH } } } });
  ok(r.entries[0].outcome === 'botch' && r.entries[0].successes === 0 && r.state.factions[2].assets.influence === 3 && r.state.factions[1].assets.influence === 4,
    'teamwork botch: the shared roll is ruined and only the botching ally loses a dot');
  ok(r.entries[0].rolls[1].parts.every(p2 => !/Prince/.test(p2.label)), 'allies do not get the lead\'s NPC leverage');

  // Overrides, exclusions, determinism
  b = base([goal(1, { next_roll: '1999-10-19' })]);
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: FAIL }, override: { successes: 4, botch: false } } } });
  ok(r.entries[0].successes === 4 && r.state.goals[1].progress === 4, 'Storyteller override sets the successes');
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: WIN }, override: { successes: 0, botch: true } } } });
  ok(r.entries[0].outcome === 'botch' && r.state.factions[1].assets.influence === 3, 'override can force a botch');
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH }, included: false } } });
  ok(!r.entries[0].included && r.state.factions[1].assets.influence === 4, 'an excluded roll changes nothing');
  b = base([goal(1, { next_roll: '1999-10-19', target: 100 })]);   // never completes, so all four roll
  const first = T.simulate(b, FROM, TO, {});
  ok(Object.keys(first.seeds).length === 4, 'missing dice are rolled and returned for the caller to keep');
  const again = T.simulate(b, FROM, TO, { entries: Object.fromEntries(Object.entries(first.seeds).map(([k, v]) => [k, { seeds: v }])) });
  ok(JSON.stringify(again.entries) === JSON.stringify(first.entries), 'the same dice replay to exactly the same turn');

  // Flags
  b = base([goal(1, { next_roll: '1999-10-19', method: 'force', asset: 'might' })], [fac(1, { exposure: 6 })]);
  r = T.simulate(b, FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } });
  ok(r.entries[0].flags.some(f => /Exposure reached 7/.test(f)), 'crossing Exposure 7 is flagged');
  b = base([goal(1, { next_roll: '1999-10-19', deadline: '1999-10-19' })], [fac(1, { stability: 1 })]);
  r = T.simulate(b, FROM, '1999-10-19', seedAll(b, FROM, '1999-10-19', 1, FAIL));
  ok(r.entries.some(e => e.flags.some(f => /fractured/.test(f))), 'Stability reaching 0 is flagged');
  b = base([goal(1, { next_roll: '1999-10-19' })], [fac(1, { archived: 1 })]);
  ok(/archived/.test(T.simulate(b, FROM, '1999-10-19', {}).entries[0].skipped || ''), 'an archived faction\'s goals are skipped');

  // Summary and next rolls
  b = base([goal(1, { next_roll: '1999-10-19' }), goal(2, { next_roll: '1999-10-21', cadence_days: 30 })]);
  r = T.simulate(b, FROM, TO, seedAll(b, FROM, TO, 1, WIN));
  const sum = T.summarise(b, r.state);
  ok(sum.goals.length === 2 && sum.goals[0].status === 'complete', 'summary lists changed goals');
  const nx = T.nextRolls(b.goals, FROM, TO);
  ok(nx[1] === '1999-11-16' && nx[2] === '1999-11-20', 'next roll is one cadence after the last scheduled roll');
}


// ── Consequences (phase 4) ──
{
  const Tb = require(path.join(root, 'public/js/setting-tables.js'));
  ok(Tb.DEFAULTS.length > 80 && Tb.DEFAULTS.every(d => Tb.sanitizeEntry(d).ok && d.effects.every(e => Tb.sanitizeEffect(e))), `every default entry is valid (${Tb.DEFAULTS.length})`);
  ok(Tb.TABLE_ORDER.every(t => Tb.DEFAULTS.some(d => d.table === t && d.line === 'any')), 'every table has generic entries');
  for (const line of ['mage', 'vampire', 'werewolf', 'hunter', 'mortal']) {
    ok(Tb.LEVELS.every(lv => Tb.candidates(Tb.DEFAULTS, { table: 'exposure', line, level: lv }).some(e => e.line === line)), `${line}: Exposure entries at 4, 7 and 10`);
  }
  const forceBotch = Tb.candidates(Tb.DEFAULTS, { table: 'botch', line: 'vampire', method: 'force' });
  ok(forceBotch.every(e => !e.methods.length || e.methods.includes('force')) && forceBotch.some(e => e.line === 'vampire') && !forceBotch.some(e => e.line === 'mage'), 'candidates filter by line and Method');
  ok(Tb.pick([{ weight: 1, id: 'a' }, { weight: 3, id: 'b' }], 0.2).id === 'a' && Tb.pick([{ weight: 1, id: 'a' }, { weight: 3, id: 'b' }], 0.3).id === 'b', 'weighted pick');
  ok(Tb.fill('{self} vs {rival}: {member}', { self: 'A', rival: null }) === 'A vs a rival: a member', 'text placeholders fall back gracefully');
  ok(!Tb.sanitizeEntry({ table: 'nope', text: 'x' }).ok && !Tb.sanitizeEntry({ table: 'botch', text: ' ' }).ok, 'entries need a table and text');
  const se = Tb.sanitizeEntry({ table: 'exposure', text: 'x', level: 9, weight: 99, methods: ['force', 'magic'], effects: [{ type: 'asset', n: -9, asset: 'gold' }, { type: 'bogus' }, { type: 'stability', n: 0 }] });
  ok(se.ok && se.value.level === 4 && se.value.weight === 5 && se.value.methods.join() === 'force' && se.value.effects.length === 1 && se.value.effects[0].n === -5 && se.value.effects[0].asset === 'rolled', 'entry sanitising clamps and drops bad effects');
  ok(Tb.sanitizeOptions({ complications: 'x', disabled: ['nope', Tb.DEFAULTS[0].id] }).complications === 'third' && Tb.sanitizeOptions({ disabled: ['nope', Tb.DEFAULTS[0].id] }).disabled.length === 1, 'options sanitise');
  ok(Tb.active([{ id: 5, table: 'botch', line: 'any', text: 'x', weight: 1, methods: [], level: 0, effects: [] }], { disabled: [Tb.DEFAULTS[0].id] }).length === Tb.DEFAULTS.length, 'active: defaults minus disabled plus custom');

  const E1 = (table, effects, o = {}) => ({ id: o.id || `t:${table}`, table, line: o.line || 'any', text: o.text || `${table} for {self} against {rival} via {member}`, weight: 1, methods: o.m || [], level: o.lv || 0, effects });
  const D = '1999-10-19', K = '1@1999-10-19';
  const one = (g, facs, tables, p = {}, extra = {}) => {
    const b = base([goal(1, { next_roll: D, ...g })], facs, { tables, ...extra });
    return { b, r: T.simulate(b, FROM, D, { entries: { [K]: p } }) };
  };
  let { b, r } = one({}, [fac(1)], [E1('botch', [{ type: 'stability', who: 'self', n: -2 }])], { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0, 0] } } });
  let c = r.entries[0].consequences[0];
  ok(c && c.table === 'botch' && c.text.startsWith('botch for F1') && r.state.factions[1].stability === 4, 'a botch draws from the Botch table and applies its effects');
  ok(r.entries[0].effects.length >= 1 && c.effects[0].changes[0].to === 4, 'consequence changes are listed on the consequence, rule changes on the entry');
  ({ r } = one({}, [fac(1)], [E1('botch', [])], { seeds: { 1: BOTCH } }));
  ok(Array.isArray(r.draws[K]?.botch) && r.draws[K].botch.length === 3, 'a new draw returns its random numbers for the draft to keep');
  ({ r } = one({}, [fac(1)], null, { seeds: { 1: BOTCH } }));
  ok(r.entries[0].consequences.length === 0, 'without tables nothing is drawn (phase 3 behaviour)');

  // Complications: 1 in 3 by default
  const cx = [E1('complication', [{ type: 'stability', n: -1 }])];
  ({ r } = one({}, [fac(1)], cx, { seeds: { 1: FAIL }, draws: { complication: { r: [0.5, 0, 0] } } }));
  ok(r.entries[0].consequences[0].none && r.state.factions[1].stability === 6, 'failure: no complication when the 1-in-3 misses');
  ({ r } = one({}, [fac(1)], cx, { seeds: { 1: FAIL }, draws: { complication: { r: [0.2, 0, 0] } } }));
  ok(!r.entries[0].consequences[0].none && r.state.factions[1].stability === 5, 'failure: a complication when the 1-in-3 hits');
  ({ r } = one({}, [fac(1)], cx, { seeds: { 1: FAIL }, draws: { complication: { r: [0.5, 0, 0], force: true } } }));
  ok(!r.entries[0].consequences[0].none, 'the Storyteller can draw a complication anyway');
  ({ r } = one({}, [fac(1)], cx, { seeds: { 1: FAIL }, draws: { complication: { r: [0, 0, 0] } } }, { options: { complications: 'never' } }));
  ok(r.entries[0].consequences[0].none, 'complications can be switched off');
  ({ r } = one({}, [fac(1)], cx, { seeds: { 1: FAIL }, draws: { complication: { r: [0.9, 0, 0] } } }, { options: { complications: 'always' } }));
  ok(!r.entries[0].consequences[0].none, 'or set to always');
  ({ r } = one({ method: 'force', asset: 'might' }, [fac(1)], [E1('complication', [])], { seeds: { 1: FAIL }, draws: { complication: { r: [0, 0, 0] } } }));
  ok(r.state.factions[1].exposure === 1, 'a Force complication adds Exposure');

  // Windfall, triumph, setback
  ({ r } = one({}, [fac(1)], [E1('windfall', [{ type: 'standing', n: 1 }])], { seeds: { 1: WIN } }));
  ok(r.entries[0].consequences.some(k => k.table === 'windfall') && r.state.factions[1].pc_standing === 1, '5+ successes: a windfall (standing with the PCs +1)');
  ({ r } = one({}, [fac(1)], [E1('windfall', [])], { seeds: { 1: WIN } }, { options: { windfalls: false } }));
  ok(!r.entries[0].consequences.length, 'windfalls can be switched off');
  ({ r } = one({ target: 3, on_complete: 'The seat is theirs.' }, [fac(1)], [E1('triumph', [])], { seeds: { 1: WIN } }));
  c = r.entries[0].consequences.find(k => k.table === 'triumph');
  ok(c && c.hook === 'The seat is theirs.', 'completing a goal draws a Triumph with the goal’s own hook');
  ({ r } = one({ next_roll: '1999-11-01', deadline: D, on_fail: 'They lose face.' }, [fac(1)], [E1('setback', [])]));
  c = T.simulate(base([goal(1, { next_roll: '1999-11-01', deadline: D, on_fail: 'They lose face.' })], [fac(1)], { tables: [E1('setback', [])] }), FROM, D, {}).entries[0].consequences[0];
  ok(c && c.table === 'setback' && c.hook === 'They lose face.', 'a missed deadline draws a Setback with the goal’s own hook');

  // Thresholds chain: a botch's consequence pushes Exposure past 4, which draws from the Exposure table
  ({ r } = one({ method: 'commerce', asset: 'wealth' }, [fac(1, { exposure: 3, line: 'vampire' })],
    [E1('botch', [{ type: 'exposure', n: 1 }]), E1('exposure', [{ type: 'stability', n: -6 }], { lv: 4, line: 'vampire' }), E1('exposure', [], { id: 'mage4', lv: 4, line: 'mage' }), E1('schism', [], { text: 'split' })],
    { seeds: { 1: BOTCH } }));
  const ks = r.entries[0].consequences.map(k => k.slot);
  ok(ks.join() === 'botch,exposure:1:4,schism:1', `thresholds chain: botch → Exposure 4 → Schism (${ks})`);
  ok(r.entries[0].consequences[1].entry_id !== 'mage4', 'Exposure draws from the faction’s own line');

  // Rivals, cast and goals
  const cast = { 7: { id: 7, name: 'Rosa', status: 'active', faction_id: 1 }, 8: { id: 8, name: 'Ilse', status: 'active', faction_id: 2 } };
  ({ r } = one({}, [fac(1), fac(2)], [E1('botch', [{ type: 'relation', n: -1 }])], { seeds: { 1: BOTCH } }, { cast }));
  ok(/No rival/.test(r.entries[0].consequences[0].effects[0].skipped), 'no target and no hostile faction: rival effects are skipped');
  ({ r } = one({}, [fac(1), fac(2), fac(3)], [E1('botch', [{ type: 'relation', n: -1 }])], { seeds: { 1: BOTCH } }, { cast, relations: [{ faction_a: 1, faction_b: 3, value: -2 }] }));
  ok(r.entries[0].consequences[0].rival_id === 3 && r.state.rel['1:3'] === -3, 'the rival falls back to the most hostile faction');
  ({ b, r } = one({ target_faction_id: 2 }, [fac(1), fac(2)], [E1('botch', [{ type: 'relation', n: -2 }, { type: 'cast', status: 'defected', pick: 'member' }])], { seeds: { 1: BOTCH } }, { cast }));
  c = r.entries[0].consequences[0];
  ok(c.rival_id === 2 && r.state.rel['1:2'] === -2 && c.text === 'botch for F1 against F2 via Rosa', 'the goal’s target is the rival; text names the member');
  ok(r.state.cast[7].faction_id === 2 && r.state.cast[7].status === 'active', 'a defecting member joins the rival');
  const sum2 = T.summarise(b, r.state);
  ok(sum2.cast.length === 1 && sum2.relations.length === 1 && sum2.relations[0].to === -2, 'summary lists cast and relation changes');
  ({ r } = one({}, [fac(1)], [E1('botch', [{ type: 'cast', status: 'dead' }])], { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0, 0], cast: 9 } } }, { cast: { ...cast, 9: { id: 9, name: 'Max', status: 'active', faction_id: 1 } } }));
  ok(r.state.cast[9].status === 'dead' && r.state.cast[7].status === 'active', 'the Storyteller can choose which member is hit');
  ({ r } = one({ leverage: [{ cast_id: 7, bonus: 1 }] }, [fac(1)], [E1('botch', [{ type: 'cast', status: 'compromised', pick: 'leverage' }])], { seeds: { 1: BOTCH } }, { cast }));
  ok(r.state.cast[7].status === 'compromised', 'a leverage NPC can be compromised');
  // …and a compromised leverage NPC no longer adds dice to later rolls
  {
    const bb = base([goal(1, { next_roll: D, leverage: [{ cast_id: 7, bonus: 2 }] })], [fac(1)], { cast, tables: [E1('botch', [{ type: 'cast', status: 'compromised', pick: 'leverage' }])] });
    const rr = T.simulate(bb, FROM, '1999-10-26', { entries: { [K]: { seeds: { 1: BOTCH } } } });
    ok(rr.entries[1].rolls[0].parts.some(x => /Rosa \(compromised\)/.test(x.label) && x.n === 0), 'cast changes ripple into later pools');
  }
  ({ r } = one({ progress: 3 }, [fac(1)], [E1('windfall', [{ type: 'progress', n: 5 }])], { override: { successes: 5 } }));
  ok(r.state.goals[1].progress === 9 && r.state.goals[1].status === 'active', 'a progress effect never completes a goal by itself');
  {
    const bb = base([goal(1, { next_roll: D, target_faction_id: 2 }), goal(2, { faction_id: 2, next_roll: '1999-12-01', progress: 1 })], [fac(1), fac(2)],
      { tables: [E1('botch', [{ type: 'rival_progress', n: 2 }, { type: 'spawn_goal', title: 'Punish {self}', asset: 'might', method: 'force' }, { type: 'event', days: 3, title: 'Fallout for {self}' }])] });
    const rr = T.simulate(bb, FROM, D, { entries: { [K]: { seeds: { 1: BOTCH } } } });
    ok(rr.state.goals[2].progress === 3, 'the rival’s goal gains progress');
    ok(rr.state.spawned.length === 1 && rr.state.spawned[0].faction_id === 2 && rr.state.spawned[0].target_faction_id === 1 && rr.state.spawned[0].title === 'Punish F1', 'a counter-goal is queued for the rival');
    ok(rr.state.events.length === 1 && rr.state.events[0].date === '1999-10-22' && rr.state.events[0].title === 'Fallout for F1', 'a follow-up event is queued');
    const rr2 = T.simulate(bb, FROM, D, { entries: { [K]: { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0, 0], off: true } } } } });
    ok(!rr2.state.spawned.length && rr2.state.goals[2].progress === 1 && rr2.entries[0].consequences[0].effects.every(e => e.skipped === 'Ignored'), 'an ignored consequence changes nothing');
    const rr3 = T.simulate(bb, FROM, D, { entries: { [K]: { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0, 0], custom: 'Something else entirely.' } } } } });
    ok(rr3.entries[0].consequences[0].custom && rr3.entries[0].consequences[0].text === 'Something else entirely.' && !rr3.state.spawned.length, 'the Storyteller can write their own (text only)');
  }
  {
    const tbl = [E1('botch', [], { id: 'a', text: 'A' }), E1('botch', [], { id: 'b', text: 'B' })];
    const bb = base([goal(1, { next_roll: D })], [fac(1)], { tables: tbl });
    const pa = T.simulate(bb, FROM, D, { entries: { [K]: { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0.1, 0] } } } } }).entries[0].consequences[0];
    const pb = T.simulate(bb, FROM, D, { entries: { [K]: { seeds: { 1: BOTCH }, draws: { botch: { r: [0, 0.1, 0], pick: 'b' } } } } }).entries[0].consequences[0];
    ok(pa.entry_id === 'a' && pb.entry_id === 'b' && pb.picked, 'the same numbers draw the same entry; the Storyteller can pick another');
  }
}


// ── Players' downtime (phase 5) ──
{
  const Dt = require(path.join(root, 'public/js/setting-downtime.js'));
  const ch = { strength: 2, wits: 3, manipulation: 4, talents: '{"subterfuge":3}', skills: '{}', knowledges: '{"investigation":2}', backgrounds: '{"contacts":4,"avatar":2}', spheres: '{"mind":2}', arete: 3, character_type: 'awakened' };
  const av = Dt.traits(ch);
  ok(av.some(t => t.key === 'bg.contacts' && t.value === 4) && av.some(t => t.key === 'abil.subterfuge') && av.some(t => t.key === 'sphere.mind'), 'downtime traits include Backgrounds, Abilities and Spheres');
  let pl = Dt.pool(av, ['attr.manipulation', 'bg.contacts', 'bogus', 'attr.manipulation']);
  ok(pl.dice === 8 && pl.parts.length === 2, 'a pool sums chosen traits, ignoring unknown and repeated keys');
  pl = Dt.pool(av, ['attr.manipulation', 'bg.contacts'], { background: 'contacts', dots: 1 });
  ok(pl.dice === 5 && /tie: 1/.test(pl.parts[1].label), 'working through a tie rolls only its dots');
  ok(!Dt.sanitizeAction({ kind: 'assist', traits: ['attr.wits'] }).ok && !Dt.sanitizeAction({ kind: 'lead', goal_id: 3 }).ok && Dt.sanitizeAction({ kind: 'lead', faction_id: 2, traits: ['attr.wits'] }).ok && Dt.sanitizeAction({ kind: 'lie_low' }).ok, 'actions need their target and traits (lie low needs neither)');
  ok(!Dt.sanitizeTie({ background: 'avatar' }).ok && !Dt.sanitizeTie({ background: 'contacts', faction_id: 1, cast_id: 2 }).ok && Dt.sanitizeTie({ background: 'contacts', dots: 2, faction_id: 1 }).ok, 'ties: a tie-able Background, one target');
  const pr = Dt.sanitizeProject({ title: 'Ring of Warding', kind: 'wonder', target: 50, progress: 9 });
  ok(pr.ok && pr.value.all_or_nothing === 1 && !('target' in pr.value) && Dt.sanitizeProject({ target: 50 }, { kind: 'wonder' }, true).value.target === 50, 'Wonders default to all or nothing; only the Storyteller sets the numbers');
  ok([0, 1, 2, 3, 4, 5, 9].map(Dt.stageFromSuccesses).join() === '0,1,1,2,2,3,3', 'lead successes → reveal stage');

  const D1 = '1999-10-13';   // the day after FROM: actions resolve first
  const act = (id, o = {}) => ({ id, character_id: 50, character_name: 'Ada', kind: 'assist', goal_id: 1, faction_id: null, tie_id: null, project_id: null, pool: { parts: [{ label: 'Wits', n: 3 }], dice: 3 }, difficulty: 6, ...o });
  const b0 = (actions, extra = {}) => base([goal(1, { next_roll: '1999-10-19', progress: 4 }), goal(2, { faction_id: 2, next_roll: '1999-12-01', progress: 2 })], [fac(1), fac(2)], { actions, ...extra });
  const s1 = T.schedule(b0([act(9)]).goals, FROM, '1999-10-19', [act(9)]);
  ok(s1[0].type === 'action' && s1[0].date === D1 && s1[0].key === `a9@${D1}`, 'actions resolve on the first day of the turn, before rolls');
  const P = (k, p) => ({ entries: { [`a${k}@${D1}`]: p } });
  let r = T.simulate(b0([act(9)]), FROM, '1999-10-19', P(9, { seeds: { pc: WIN } }));
  ok(r.entries[0].type === 'action' && r.entries[0].successes === 3 && r.entries[0].progress_after === 7, 'assist adds successes to the goal');
  ok(r.entries[1].progress_before === 7, 'the goal rolls on from the assisted progress');
  r = T.simulate(b0([act(9, { kind: 'interfere' })]), FROM, D1, P(9, { seeds: { pc: WIN } }));
  ok(r.state.goals[1].progress === 1, 'interfere takes successes away');
  r = T.simulate(b0([act(9, { kind: 'interfere' })]), FROM, D1, P(9, { seeds: { pc: BOTCH } }));
  ok(r.entries[0].outcome === 'botch' && r.state.factions[1].pc_standing === -1, 'a botched interference is noticed');
  r = T.simulate(b0([act(9, { kind: 'assist', goal_id: 1 })], { tables: [{ id: 'tri', table: 'triumph', line: 'any', text: 'Done', weight: 1, methods: [], level: 0, effects: [] }] }), FROM, D1, P(9, { override: { successes: 9 } }));
  ok(r.state.goals[1].status === 'complete' && r.entries[0].consequences.some(c => c.table === 'triumph'), 'assisting a goal to its target completes it and draws a Triumph');
  r = T.simulate(b0([act(9, { included: false })]), FROM, D1, P(9, { included: false }));
  ok(!r.entries[0].included && r.state.goals[1].progress === 4, 'a rejected action does nothing');

  // Work a lead: reveal stages for that character only
  r = T.simulate(b0([act(9, { kind: 'lead', goal_id: null, faction_id: 2 })]), FROM, D1, P(9, { override: { successes: 3 } }));
  ok(r.state.reveals.some(x => x.entity_kind === 'faction' && x.entity_id === 2 && x.character_id === 50)
    && r.state.reveals.some(x => x.entity_kind === 'goal' && x.entity_id === 2 && x.stage === 2), 'a lead with 3 successes reveals the faction and its goals as Known');
  r = T.simulate(b0([act(9, { kind: 'lead', goal_id: 2 })], { reveals: [{ entity_kind: 'goal', entity_id: 2, character_id: null, stage: 3 }] }), FROM, D1, P(9, { override: { successes: 1 } }));
  ok(!r.state.reveals.some(x => x.entity_kind === 'goal'), 'a lead never lowers what is already known');

  // Projects
  const proj = { 7: { id: 7, character_id: 50, character_name: 'Ada', title: 'Ring', progress: 8, target: 10, status: 'active', all_or_nothing: 1 } };
  r = T.simulate(b0([act(9, { kind: 'project', goal_id: null, project_id: 7 })], { projects: proj }), FROM, D1, P(9, { seeds: { pc: WIN } }));
  ok(r.state.projects[7].progress === 10 && r.state.projects[7].status === 'complete', 'a project completes');
  r = T.simulate(b0([act(9, { kind: 'project', goal_id: null, project_id: 7 })], { projects: proj }), FROM, D1, P(9, { seeds: { pc: BOTCH } }));
  ok(r.state.projects[7].progress === 0 && r.state.projects[7].status === 'failed', 'a botched Wonder is ruined (all or nothing)');
  r = T.simulate(b0([act(9, { kind: 'project', goal_id: null, project_id: 7 })], { projects: { 7: { ...proj[7], all_or_nothing: 0 } } }), FROM, D1, P(9, { seeds: { pc: BOTCH } }));
  ok(r.state.projects[7].progress === 8 && r.state.projects[7].status === 'active', 'an ordinary project keeps its progress on a botch');
  ok(T.summarise(b0([], { projects: proj }), { ...r.state, projects: { 7: { ...proj[7], progress: 9 } } }).projects.length === 1, 'summary lists project changes');

  // Ties: threatened by a consequence, then tended
  const ties = { 3: { id: 3, character_id: 50, character_name: 'Ada', background: 'contacts', dots: 2, faction_id: 1, cast_id: null, threatened: 0 } };
  const tb = [{ id: 'th', table: 'botch', line: 'any', text: 'x', weight: 1, methods: [], level: 0, effects: [{ type: 'tie_threat' }, { type: 'rumour', title: 'Trouble at {self}' }] }];
  r = T.simulate(base([goal(1, { next_roll: '1999-10-19' })], [fac(1)], { ties, tables: tb }), FROM, '1999-10-19', { entries: { '1@1999-10-19': { seeds: { 1: BOTCH } } } });
  ok(r.state.ties[3].threatened === 1 && r.state.rumours[0] === 'Trouble at F1', 'a consequence puts ties in danger and starts a rumour');
  r = T.simulate(b0([act(9, { kind: 'tend', goal_id: null, tie_id: 3 })], { ties: { 3: { ...ties[3], threatened: 1 } } }), FROM, D1, P(9, { seeds: { pc: WIN } }));
  ok(r.state.ties[3].threatened === 0, 'tending a tie takes it out of danger');
  r = T.simulate(b0([act(9, { kind: 'lie_low', goal_id: null, pool: { parts: [], dice: 1 } })]), FROM, D1, {});
  ok(r.entries[0].outcome === 'noted' && !r.entries[0].rolls, 'lying low needs no roll');
}

console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
