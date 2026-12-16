// Making a Wonder, step by step, from the Book of Secrets (pp. 151–161).
// Shared by the sheet (js/wonder-craft-ui.js), the server (server/wonder-crafts.js)
// and downtime turns (server/setting-turns.js). Pure: nothing here saves anything.
//
// A craft's state is plain data:
//   { step, progress, paid, foundation: { target, difficulty }, investment, choices: { step: … } }
// `paid` means this attempt's Quintessence or Tass is already in. `investment`
// is a target, kept only for a Trinket, where the Storyteller sets it.
//
// A maker is what matters of the character:
//   { name, arete, spheres, quintessence, paradox, willpower, willpower_spent,
//     traits: [{ key, label, value }], vessels: [{ key, name, q }] }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./wonder-rules.js'));
  else root.WonderCraft = factory(root.WonderRules);
})(typeof self !== 'undefined' ? self : this, function (W) {
  'use strict';
  const STEPS = { foundation: 'Foundation', energy: 'Energy', investment: 'Investment' };
  // Each choice's label and what it does to the difficulty
  const MATERIALS = { poor: ['Poor', 1], good: ['Good', 0], best: ['The best', -1] };
  const TIME = { rush: ['Rushed', 2], normal: ['The usual', 0], extra: ['Extra', -1] };
  const RESONANCE = { opposed: ['Opposed', 2], conflicting: ['Conflicting', 1], neutral: ['Neutral', 0], suitable: ['Suitable', -1], appropriate: ['Appropriate', -2] };
  const PURIFY = ['None', 'Simple', 'Extensive', 'Elaborate'];
  const PLACES = { vulgar: ['Vulgar, unseen', 4], coincidental: ['Coincidental, as in a Sanctum', 3], witnessed: ['Vulgar, seen by Sleepers', 5] };
  // Where the Energy comes from besides oneself and one's Periapts, and the Prime it takes
  const SOURCES = { tass: ['Tass', 3], objects: ['Drawn from objects', 4], living: ['Drawn from living things', 5] };
  const MAX_ROLLS = 30;   // in one sitting

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return v != null && v !== '' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const pick = (o, v, d) => typeof v === 'string' && has(o, v) ? v : d;
  const highest = c => Math.max(0, ...Object.values(c.spheres));
  const some = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  // The steps this kind of Wonder goes through
  function steps(design) {
    const c = W.compute(design);
    return c ? ['foundation', ...(c.energy ? ['energy'] : []), 'investment'] : [];
  }
  // What to offer for the numbers the Storyteller sets
  function suggest(design) {
    const c = W.compute(design);
    return { target: c.foundation || 5 * c.dots, difficulty: 6, investment: c.investment == null ? 2 * Math.max(1, highest(c)) : null };
  }
  function settings(design, raw = {}) {
    const c = W.compute(design), s = suggest(design);
    return { foundation: { target: int(raw.target, c.foundation || 1, 99, s.target), difficulty: int(raw.difficulty, 3, 10, s.difficulty) },
      investment: c.investment == null ? int(raw.investment, 1, 99, s.investment) : null };
  }
  const fresh = (design, raw) => ({ step: 'foundation', progress: 0, paid: false, choices: {}, ...settings(design, raw) });
  function target(design, state, step = state.step) {
    const c = W.compute(design);
    return step === 'foundation' ? state.foundation.target : step === 'energy' ? c.energy.successes : c.investment == null ? state.investment : c.investment;
  }

  // The choices one step takes, whatever a browser sends
  function choices(step, raw) {
    const r = raw && typeof raw === 'object' ? raw : {}, out = { step, willpower: int(r.willpower, 0, MAX_ROLLS, 0) };
    if (step === 'foundation') return { ...out, traits: (Array.isArray(r.traits) ? r.traits : []).map(String).filter(Boolean).slice(0, 2).map(t => t.slice(0, 60)),
      materials: pick(MATERIALS, r.materials, 'good'), time: pick(TIME, r.time, 'normal'), research: !!r.research };
    out.place = pick(PLACES, r.place, 'vulgar');
    if (step === 'energy') {
      out.from = {};
      const from = r.from && typeof r.from === 'object' && !Array.isArray(r.from) ? r.from : {};
      for (const [k, v] of Object.entries(from).slice(0, 40)) if (k === 'own' || has(SOURCES, k) || /^[bg]:/.test(k) && k.length < 221) { const n = int(v, 0, 99, 0); if (n) out.from[k] = n; }
    } else { out.resonance = pick(RESONANCE, r.resonance, 'neutral'); out.purify = int(r.purify, 0, 3, 0); out.mixed = !!r.mixed; }
    return out;
  }

  // The difficulty, and how it was reached. Modifiers stop at 3 either way.
  function difficulty(design, state, ch) {
    const c = W.compute(design), parts = [];
    let base, mods = [];
    if (ch.step === 'foundation') {
      base = state.foundation.difficulty; parts.push(`base ${base}`);
      mods = [['materials', MATERIALS[ch.materials][1]], ['time', TIME[ch.time][1]], ['research', ch.research ? -2 : 0]];
    } else {
      base = highest(c) + PLACES[ch.place][1]; parts.push(`highest Sphere ${highest(c)}, +${PLACES[ch.place][1]} ${ch.place}`);
      if (ch.step === 'investment') mods = [['Resonance', RESONANCE[ch.resonance][1]], ['purification', -ch.purify]];
    }
    const sum = mods.reduce((n, m) => n + m[1], 0), capped = Math.max(-3, Math.min(3, sum));
    for (const [k, n] of mods) if (n) parts.push(`${n > 0 ? '+' : '−'}${Math.abs(n)} ${k}`);
    if (capped !== sum) parts.push('held to 3');
    return { total: Math.max(3, Math.min(10, base + capped)), parts };
  }

  function pool(maker, ch) {
    if (ch.step !== 'foundation') return { parts: [{ key: 'arete', label: 'Arete', n: maker.arete }], dice: Math.max(0, Number(maker.arete) || 0) };
    const parts = ch.traits.map(k => (maker.traits || []).find(t => t.key === k)).filter(Boolean).map(t => ({ key: t.key, label: t.label, n: t.value }));
    return { parts, dice: parts.reduce((n, p) => n + p.n, 0) };
  }

  const willpowerLeft = m => Math.max(0, (Number(m.willpower) || 0) - (Number(m.willpower_spent) || 0));
  // The Prime it takes to use a source. A Charm made with fitting energy needs only Prime 2.
  const primeFor = (design, source) => has(SOURCES, source) && source !== 'tass' ? SOURCES[source][1] : Math.min(3, W.compute(design).spheres.prime || 3);

  // Why these choices can't be worked on, or ''. `paid` is whether this step's
  // Quintessence or Tass is already in.
  function problem({ design, state, maker, choices: ch, override = false, paid = state.paid && state.step === ch.step }) {
    const c = W.compute(design);
    if (!c) return 'It has no design to work from.';
    if (!steps(design).includes(ch.step)) return `A ${c.label} has no ${STEPS[ch.step]} step.`;
    if (!override) {
      const short = W.lacks(design, maker);
      if (short.length) return `${maker.name || 'Its maker'} needs ${short.map(x => x.text).join(', ')}.`;
    }
    if (ch.step === 'foundation') {
      const kinds = ch.traits.map(k => k.split('.')[0]);
      if (kinds.filter(k => k === 'attr').length !== 1 || kinds.filter(k => k === 'abil').length !== 1 || pool(maker, ch).parts.length !== 2) return 'Choose an Attribute and an Ability to roll.';
    } else if (!pool(maker, ch).dice) return 'It takes Arete to do this.';
    if (ch.willpower > willpowerLeft(maker)) return `There is only ${willpowerLeft(maker)} Willpower to spend.`;
    if (ch.step === 'energy' && !paid) {
      const cost = c.energy.quintessence, sum = Object.values(ch.from).reduce((n, v) => n + v, 0);
      if (sum !== cost) return `It takes exactly ${cost} Quintessence. You have put in ${sum}.`;
      for (const [k, n] of Object.entries(ch.from)) {
        const v = k === 'own' ? { name: maker.name || 'Its maker', q: Number(maker.quintessence) || 0 } : (maker.vessels || []).find(x => x.key === k);
        if (!has(SOURCES, k)) { if (!v) return 'That Periapt is gone.'; if (n > v.q) return `${v.name} has only ${v.q} Quintessence.`; }
        const need = primeFor(design, k), prime = Number((maker.spheres || {}).prime) || 0;
        if (!override && prime < need) return `${has(SOURCES, k) ? SOURCES[k][0] : 'That'}: it takes Prime ${need} (has ${prime}).`;
      }
    }
    if (ch.step === 'investment') {
      if (c.willpower && (Number(maker.willpower) || 0) <= c.willpower) return `It takes ${c.willpower} permanent Willpower, and you must keep at least 1.`;
      if (c.personal && !(Number(maker.quintessence) > 0)) return 'Each successful roll takes 1 of your own Quintessence, and you have none.';
    }
    return '';
  }

  // Paradox for its maker, on the same wheel as their Quintessence
  function takeParadox(m, n, says) {
    if (!n) return;
    m.paradox = Math.min(20, (Number(m.paradox) || 0) + n); m.quintessence = Math.min(Number(m.quintessence) || 0, 20 - m.paradox);
    says.push(`You took ${n} Paradox.`);
  }

  // Work on the current step. Foundation is one roll. Energy and Investment go
  // on, an hour a roll, until the step is done or a roll fails; `once` stops
  // after one. `roll` is dice.js’s; `fixed` ({ successes, botch }) is a result
  // the Storyteller set instead. Returns { error } and touches nothing, or the
  // new state, the maker as they are now, and what happened.
  function work({ design, state, maker, choices: raw, override = false, roll, once = false, difficulty: set = null, fixed = null, maxRolls = MAX_ROLLS }) {
    const ch = choices(state.step, raw), c = W.compute(design);
    if (raw && raw.step && raw.step !== state.step) {
      const all = steps(design);
      return { error: all.indexOf(raw.step) < all.indexOf(state.step) ? `The ${STEPS[raw.step]} was already done.` : `The ${STEPS[state.step]} isn’t finished yet.` };
    }
    const no = problem({ design, state, maker, choices: ch, override });
    if (no) return { error: no };
    const s = { ...state, choices: { ...state.choices, [ch.step]: ch } }, m = { ...maker, vessels: (maker.vessels || []).map(v => ({ ...v })) };
    const D = difficulty(design, s, ch), diff = set || D.total, P = pool(m, ch), need = target(design, s), step = s.step, before = s.progress;
    const says = [], rolls = [], sphere = highest(c);
    let status = 'active', outcome = 'failure', total = 0, wp = 0, own = 0;

    if (step === 'energy' && !s.paid) {
      for (const [k, n] of Object.entries(ch.from)) {
        if (k === 'own') m.quintessence -= n;
        else if (!has(SOURCES, k)) m.vessels.find(v => v.key === k).q -= n;
      }
      says.push(`${c.energy.quintessence} Quintessence went in.`); s.paid = true;
    }
    if (step === 'investment' && c.tass && !s.paid) { says.push(`${c.tass} Tass went in.`); s.paid = true; s.mixed = ch.mixed; }

    const most = fixed || once || step === 'foundation' ? 1 : Math.max(1, maxRolls);
    while (rolls.length < most) {
      const spend = !fixed && wp < ch.willpower && willpowerLeft(m) > 0;
      const r = fixed ? { pool: P.dice, difficulty: diff, dice: [], successes: fixed.botch ? 0 : int(fixed.successes, 0, 99, 0), outcome: fixed.botch ? 'botch' : int(fixed.successes, 0, 99, 0) ? 'success' : 'failure' }
        : roll({ pool: P.dice, difficulty: diff, willpower: spend });
      rolls.push(r); outcome = r.outcome;
      if (spend) { wp += 1; m.willpower_spent = (Number(m.willpower_spent) || 0) + 1; }
      if (outcome !== 'success') break;
      total += r.successes; s.progress = Math.min(need, s.progress + r.successes);
      if (step === 'investment' && c.personal) { m.quintessence -= 1; own += 1; }
      if (s.progress >= need) break;
      if (step === 'investment' && c.personal && m.quintessence < 1) { says.push('You are out of Quintessence for now.'); break; }
    }
    if (rolls.length > 1) says.push(`${rolls.length} rolls, with successes of ${rolls.map(r => r.outcome === 'botch' ? 'a botch' : r.successes).join(', ')}.`.replace(', a botch', ', then a botch'));
    if (wp) says.push(`You spent ${wp} Willpower.`);
    if (own) says.push(`It took ${own} of your own Quintessence.`);

    const after = s.progress, loses = c.energy ? 'The Quintessence is lost.' : c.tass ? 'The Tass is lost.' : '';
    if (outcome === 'botch') {
      s.progress = 0;
      if (step === 'foundation') says.push('The materials are ruined. The foundation starts over.');
      else if (step === 'energy') { s.paid = false; says.push(loses); }
      else { status = 'ruined'; s.paid = false; says.push(`The object is destroyed.${loses ? ' ' + loses : ''}`); }
      if (step !== 'foundation') takeParadox(m, W.paradoxOf(ch.place, 'botch', sphere), says);
    } else if (outcome === 'failure') {
      if (step === 'foundation') says.push('No progress this time.');
      else if (step === 'energy') says.push('It won’t take any more for now. What is in stays in.');
      else { s.progress = 0; s.paid = false; s.step = c.energy ? 'energy' : 'investment'; says.push(`The attempt fails. ${loses ? loses + ' ' : ''}The object is unharmed.`); }
    } else if (after >= need) {
      if (step !== 'foundation') takeParadox(m, W.paradoxOf(ch.place, 'success', sphere), says);
      if (step === 'investment') {
        status = 'complete';
        if (c.willpower) { m.willpower -= c.willpower; m.willpower_spent = Math.min(Number(m.willpower_spent) || 0, m.willpower); says.push(`You gave up ${c.willpower} permanent Willpower.`); }
        says.push('It is finished.');
      } else {
        const all = steps(design); s.step = all[all.indexOf(step) + 1]; s.progress = 0; s.paid = false;
        says.push(`The ${STEPS[step]} is done.`);
      }
    }
    return { state: s, status, maker: m, step, before, after, target: need, difficulty: diff, parts: D.parts, pool: P, rolls, successes: total, outcome, says };
  }

  // The finished Wonder: a gear item for the sheet, and how it starts in play
  function product({ id, name, description, design, state, maker }) {
    const c = W.compute(design), d = { ...c.design }, t = W.TYPES[c.type], arete = Math.max(1, Number(maker.arete) || 1);
    if (t.arete === 'maker') d.arete = Math.min(d.arete || arete, arete);
    if (state.mixed) d.flaws = [...d.flaws, { name: 'Made of mixed Tass', points: 1 }].slice(0, W.LIMITS.traits);
    const wonder = { id, custom: { design: d, description } };
    if (t.batch) wonder.made = c.batchOf * arete;
    // A new vessel holds the Tass it was made from; anything else is full
    return { item: { name, description, wonder }, play: t.batch ? { uses: wonder.made } : c.tass ? { q: Math.min(c.tass, c.holds), p: 0 } : null };
  }

  return { STEPS, MATERIALS, TIME, RESONANCE, PURIFY, PLACES, SOURCES, MAX_ROLLS, steps, suggest, settings, fresh, target, choices, difficulty, pool, primeFor, willpowerLeft, problem, work, product };
});
