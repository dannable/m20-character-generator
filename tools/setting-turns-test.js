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

console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
