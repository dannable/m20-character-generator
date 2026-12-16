// Wonder construction, from the Book of Secrets (pp. 139–161). Shared by the
// browser (js/wonder-designer.js) and the server (server/routes, codex).
// A design is plain data:
//   { type, dots, effects: [{ name, spheres: { forces: 2 } }], arete, gnosis,
//     willing, living, mode, skilled, batches, points,
//     features: [{ name, points }], flaws: [{ name, points }] }
// Everything else (price, Quintessence, successes, Spheres) is worked out here
// and never stored. `points` is set only when somebody overrides the price.
// Where the book disagrees with itself see WONDERS-PLAN-2026-12-15.md.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WonderRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SPHERES = ['correspondence', 'entropy', 'forces', 'life', 'matter', 'mind', 'prime', 'spirit', 'time'];
  const SPHERE_NAMES = Object.fromEntries(SPHERES.map(s => [s, s[0].toUpperCase() + s.slice(1)]));

  // arete     own (set in the design), user (whoever wields it), maker, gnosis, none
  // energy    whether step two, charging it with Quintessence, is needed
  // holds     Quintessence held per point: of Arete, or of dots
  // single    only one Effect
  // lesser    used up or replaceable: flaws may take it below two points
  // willpower permanent Willpower the maker gives up
  const TYPES = {
    talisman:  { label: 'Talisman', tech: 'device', arete: 'own', energy: true, holds: 'arete', willpower: 1, personal: true, page: 148,
      hint: 'A self-powered mystic item. Anyone who knows how may use it.' },
    device:    { label: 'Device', arete: 'own', energy: true, holds: 'arete', willpower: 1, personal: true, page: 141,
      hint: 'A technological Talisman. Its user must understand it.' },
    artifact:  { label: 'Artifact', tech: 'invention', arete: 'user', energy: true, single: true, page: 140,
      hint: 'One reliable Effect, rolled with its user’s Arete. Awakened users only.' },
    invention: { label: 'Invention', arete: 'user', energy: true, single: true, page: 144,
      hint: 'A technological Artifact, for the Enlightened only.' },
    charm:     { label: 'Charm', tech: 'gadget', arete: 'maker', energy: true, single: true, lesser: true, batch: true, page: 140,
      hint: 'One Effect, used once. Priced in batches of ten.' },
    gadget:    { label: 'Gadget', arete: 'maker', energy: true, single: true, lesser: true, batch: true, page: 143,
      hint: 'A technological Charm, priced in batches of ten.' },
    fetish:    { label: 'Fetish', arete: 'gnosis', energy: false, page: 142,
      hint: 'Holds a spirit, and works by that spirit’s Gnosis.' },
    periapt:   { label: 'Periapt', tech: 'matrix', arete: 'none', energy: false, holds: 'dots', tass: 10, noEffects: true, page: 145,
      hint: 'Stores Quintessence: five points a dot.' },
    matrix:    { label: 'Matrix', arete: 'none', energy: false, holds: 'dots', tass: 10, noEffects: true, page: 144,
      hint: 'A technological Periapt.' },
    grimoire:  { label: 'Grimoire', tech: 'principia', arete: 'none', energy: true, willpower: 1, book: true, page: 143,
      hint: 'Teaches an Ability, a Sphere or Arete to a reader who shares its focus.' },
    principia: { label: 'Principia', arete: 'none', energy: true, willpower: 1, book: true, page: 146,
      hint: 'A technological Grimoire.' },
    primer:    { label: 'Primer', arete: 'none', energy: true, willpower: 2, minArete: 5, foundation: 30, page: 146,
      hint: 'A work that can Awaken the right reader.' },
    relic:     { label: 'Relic', arete: 'user', energy: true, willpower: 1, living: true, page: 147,
      hint: 'A living being or body part that carries an Effect.' },
    trinket:   { label: 'Trinket', arete: 'none', energy: false, single: true, lesser: true, page: 149,
      hint: 'One simple, lasting improvement. No Arete, no Paradox, and anyone may use it.' },
  };
  const ORDER = ['talisman', 'device', 'artifact', 'invention', 'charm', 'gadget', 'fetish', 'periapt', 'matrix', 'grimoire', 'principia', 'primer', 'relic', 'trinket'];
  const BANDS = [null, [1, 3], [4, 6], [7, 9], [10, 12], [13, 15]];
  const ENERGY = { matching: 'Fitting energy (Prime 2)', any: 'Any energy (Prime 3)' };
  const LIMITS = { effects: 8, traits: 6, maxPoints: 30, features: 3, bigFeatures: 1 };

  const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const str = (v, n) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';
  const list = a => Array.isArray(a) ? a : [];
  const spheresOf = o => {
    const out = {};
    if (o && typeof o === 'object') for (const s of SPHERES) { const n = int(o[s], 0, 5, 0); if (n) out[s] = n; }
    return out;
  };
  const merge = (...all) => { const out = {}; for (const o of all) for (const [k, v] of Object.entries(o)) out[k] = Math.max(out[k] || 0, v); return out; };

  // A clean design, or null when there is none to speak of
  function sanitize(d) {
    if (!d || typeof d !== 'object' || !Object.prototype.hasOwnProperty.call(TYPES, d.type)) return null;
    const t = TYPES[d.type], out = { type: d.type };
    const traits = a => list(a).slice(0, LIMITS.traits).map(x => ({ name: str(x && x.name, 120), points: int(x && x.points, 1, 3, 1) })).filter(x => x.name);
    out.effects = t.noEffects ? [] : list(d.effects).slice(0, LIMITS.effects)
      .map(e => ({ name: str(e && e.name, 200), spheres: spheresOf(e && e.spheres) })).filter(e => e.name || Object.keys(e.spheres).length);
    out.features = traits(d.features); out.flaws = traits(d.flaws);
    if (d.dots != null && d.dots !== '') out.dots = int(d.dots, 1, 5, 1);
    if (t.arete === 'own' || t.arete === 'maker') { if (d.arete != null && d.arete !== '') out.arete = int(d.arete, 1, 10, 1); }
    if (t.arete === 'gnosis') { out.gnosis = int(d.gnosis, 1, 10, 1); out.willing = !!d.willing; }
    if (t.batch) out.mode = d.mode === 'any' ? 'any' : 'matching';
    if (t.batch || t.noEffects) out.living = !!d.living;
    if (d.type === 'grimoire') out.skilled = !!d.skilled;
    if (t.book) out.benefits = int(d.benefits, 1, 6, 1);
    if (d.points != null && d.points !== '') out.points = int(d.points, 1, LIMITS.maxPoints, 1);
    return out;
  }

  const effectSpheres = d => merge(...d.effects.map(e => e.spheres));
  const rank = o => Math.max(0, ...Object.values(o));

  // The Spheres that bind it, besides those in its Effects
  function sealing(d) {
    switch (d.type) {
      case 'charm': case 'gadget': return d.living ? { prime: 4, life: 3 } : { prime: d.mode === 'any' ? 3 : 2 };
      case 'fetish': return d.willing ? { prime: 4 } : { spirit: 4 };
      case 'periapt': case 'matrix': return { prime: 3, [d.living ? 'life' : 'matter']: 5 };
      case 'grimoire': return { prime: 4, mind: d.skilled ? 2 : 3 };
      case 'principia': return { prime: 4, mind: 3 };
      case 'primer': return { prime: 4, mind: 3, spirit: 3 };
      case 'relic': return { life: 5, prime: 5 };
      case 'trinket': return Object.keys(effectSpheres(d)).length ? {} : { prime: 2 };
      default: return { prime: 4 };
    }
  }

  // Everything that follows from a design
  function compute(design) {
    const d = sanitize(design);
    if (!d) return null;
    const t = TYPES[d.type], fx = effectSpheres(d), seal = sealing(d), spheres = merge(fx, seal);
    const suggested = Math.max(1, Math.min(5, rank(fx) || (d.type === 'trinket' ? 2 : 1)));   // as strong as its strongest Effect
    const dots = d.dots || suggested;
    const arete = t.arete === 'own' ? d.arete || dots : t.arete === 'maker' ? d.arete || null : null;
    const extraArete = t.arete === 'own' ? Math.max(0, arete - dots) : 0;
    const extraBenefits = t.book ? d.benefits - 1 : 0;
    const sum = a => a.reduce((n, x) => n + x.points, 0);
    const features = sum(d.features), flaws = sum(d.flaws);

    const whole = (d.type === 'trinket' ? Math.max(1, rank(fx) || 2) : 2 * dots) + extraArete + extraBenefits + features;
    const worth = t.batch ? Math.ceil(whole / 2) : whole;
    const price = Math.max(t.lesser ? 1 : 2, worth - flaws);

    const needsEnergy = t.energy || (d.type === 'trinket' && !!spheres.prime);
    const top = rank(spheres);
    return {
      design: d, type: d.type, label: t.label, dots, suggested, band: BANDS[dots], spheres, seal, effects: fx,
      arete, areteFrom: t.arete, gnosis: d.gnosis || null,
      holds: t.holds === 'arete' ? 5 * arete : t.holds === 'dots' ? 5 * dots : 0,
      price, points: d.points || price, per: t.batch ? 10 : 1,
      // Step one is the Storyteller's, except a Primer's
      foundation: t.foundation || null,
      energy: needsEnergy ? { successes: 3 * dots, quintessence: 5 * dots + 5 * (extraArete + features) } : null,
      tass: t.tass || 0,
      // A Trinket asks for twice what its Effect would: the Storyteller's number
      investment: d.type === 'trinket' ? null : 3 * dots + 3 * (extraArete + extraBenefits + d.features.length),
      personal: !!t.personal, willpower: t.willpower || 0, minArete: Math.max(t.minArete || 1, t.arete === 'own' || t.arete === 'maker' ? arete || 1 : 1),
      difficulty: { coincidental: Math.min(10, top + 3), vulgar: Math.min(10, top + 4), witnessed: Math.min(10, top + 5) },
      paradox: t.living ? dots : 0,
      batchOf: t.batch ? 2 : 0,   // made at once, for each dot of the maker's Arete
    };
  }

  // What breaks or stretches the rules, whoever makes it. Never stops a save.
  function warnings(design) {
    const c = compute(design);
    if (!c) return [];
    const d = c.design, t = TYPES[d.type], out = [];
    if (!t.noEffects && !t.book && d.type !== 'primer' && !d.effects.some(e => Object.keys(e.spheres).length) && d.type !== 'trinket' && d.type !== 'fetish') out.push('It has no Effect with Spheres yet.');
    if (t.single && d.effects.length > 1) out.push(`${/^[AI]/.test(t.label) ? 'An' : 'A'} ${t.label} has only one Effect.`);
    else if (!t.single && d.effects.length > c.dots) out.push(`A ${c.dots}-dot Wonder has at most ${c.dots} ${c.dots === 1 ? 'power' : 'powers'}.`);
    if (!t.noEffects && rank(c.effects) > c.dots && d.type !== 'trinket') out.push(`Its strongest Effect is rank ${rank(c.effects)}, so it should be ${rank(c.effects)} dots.`);
    if (d.features.length > LIMITS.features) out.push(`More than ${LIMITS.features} features is more than the book suggests.`);
    if (d.features.filter(f => f.points === 3).length > LIMITS.bigFeatures) out.push('Only one 3-point feature is suggested.');
    if (d.type === 'fetish' && !d.willing && !d.flaws.length) out.push('An unwilling spirit makes an unreliable Fetish, with several flaws.');
    if (d.points && d.points !== c.price) out.push(`The rules price it at ${c.price}.`);
    return out;
  }

  // What a maker lacks. Spheres and Arete block; the rest is advice.
  function lacks(design, char) {
    const c = compute(design), out = [];
    if (!c || !char) return out;
    const sp = char.spheres || {}, arete = Number(char.arete) || 0;
    for (const s of SPHERES) if (c.spheres[s] > (Number(sp[s]) || 0)) out.push({ kind: 'sphere', key: s, need: c.spheres[s], have: Number(sp[s]) || 0, text: `${SPHERE_NAMES[s]} ${c.spheres[s]} (has ${Number(sp[s]) || 0})` });
    if (arete < c.minArete) out.push({ kind: 'arete', key: 'arete', need: c.minArete, have: arete, text: `Arete ${c.minArete} (has ${arete})` });
    return out;
  }

  // ── As lines on an encyclopedia page, and back ──
  const spheresText = o => SPHERES.filter(s => o[s]).map(s => `${SPHERE_NAMES[s]} ${o[s]}`).join(', ');
  function toStats(design) {
    const c = compute(design);
    if (!c) return [];
    const d = c.design, rows = [['Background cost', String(c.points)], ['Type', c.label], ['Rating', String(c.dots)]];
    const traits = (k, a) => a.forEach(x => rows.push([k, `${x.name} (${x.points})`]));
    if (c.arete) rows.push(['Arete', String(c.arete)]);
    if (c.gnosis) rows.push(['Gnosis', String(c.gnosis)], ['Spirit', d.willing ? 'Willing' : 'Unwilling']);
    if (c.holds) rows.push(['Quintessence', String(c.holds)]);
    if (d.living) rows.push(['Living', 'Yes']);
    if (d.mode === 'any') rows.push(['Energy', 'Any']);
    if (d.skilled) rows.push(['Author', 'Skilled']);
    if (d.benefits > 1) rows.push(['Benefits', String(d.benefits)]);
    for (const e of d.effects) rows.push(['Effect', [e.name, spheresText(e.spheres) && `[${spheresText(e.spheres)}]`].filter(Boolean).join(' ')]);
    traits('Feature', d.features); traits('Flaw', d.flaws);
    return rows;
  }
  function fromStats(rows) {
    const all = k => list(rows).filter(x => String(x[0]).trim().toLowerCase() === k).map(x => String(x[1]).replace(/\s+/g, ' ').trim());
    const get = k => all(k)[0] || '';
    const type = ORDER.find(t => TYPES[t].label.toLowerCase() === get('type').toLowerCase());
    if (!type) return null;
    const traits = k => all(k).map(x => { const m = x.match(/^(.*?)\s*(?:\((\d)\))?$/); return { name: m[1], points: m[2] || 1 }; });
    const d = { type, dots: get('rating'), arete: get('arete'), gnosis: get('gnosis'), willing: /^willing/i.test(get('spirit')),
      living: /^yes/i.test(get('living')), mode: /^any/i.test(get('energy')) ? 'any' : 'matching', skilled: /^skilled/i.test(get('author')), benefits: get('benefits'),
      effects: all('effect').map(x => {
        const m = x.match(/^(.*?)\s*(?:\[([^\]]*)\])?$/), sp = {};
        for (const p of (m[2] || '').split(',')) { const q = p.trim().match(/^([a-z]+)\s+(\d)$/i); if (q) sp[q[1].toLowerCase()] = q[2]; }
        return { name: Object.keys(sp).length ? m[1] : x, spheres: sp };
      }), features: traits('feature'), flaws: traits('flaw') };
    const c = compute(d), cost = int(get('background cost'), 1, LIMITS.maxPoints, 0);
    if (c && cost && cost !== c.price) d.points = cost;
    return sanitize(d);
  }

  // The lines a design owns on a page; any others there are somebody's own
  const STAT_KEYS = ['background cost', 'type', 'rating', 'arete', 'gnosis', 'spirit', 'quintessence', 'living', 'energy', 'author', 'benefits', 'effect', 'feature', 'flaw'];
  // What the lists and pickers show, in the shape of data/wonders.json
  function catalogue(design) {
    const c = compute(design), s = v => v ? String(v) : '';
    return c ? { type: c.label, arete: s(c.arete), quintessence: s(c.holds), gnosis: s(c.gnosis) } : { arete: '', quintessence: '', gnosis: '' };
  }

  // ── Owned Wonders, as they are used in play (pp. 141–150) ──
  // A character owns Wonders two ways: bought with the Background (char.wonders)
  // or found, given or made (a char.gear item with a `wonder` mark). What changes
  // in play is kept apart from both, in char.wonder_state[key]:
  //   { q, p, uses, broken, notes, set: { type, arete, holds, uses } }
  // `set` fills in what a book Wonder doesn't say. A design needs none.
  const BATCH = 10, SITUATIONS = { coincidental: 'Coincidental', vulgar: 'Vulgar', witnessed: 'Vulgar, seen by Sleepers' };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  function owned(char) {
    const out = [], seen = {};
    list(char && char.wonders).forEach((w, i) => {
      if (!w || !w.name) return;
      const n = seen[w.name] = (seen[w.name] || 0) + 1;
      out.push({ key: `b:${w.name}${n > 1 ? `#${n}` : ''}`, from: 'background', index: i, name: w.name, entry: w, custom: w.custom || null });
    });
    list(char && char.gear).forEach((g, i) => { if (g && g.wonder && g.wonder.id) out.push({ key: `g:${g.wonder.id}`, from: 'gear', index: i, name: g.name || 'Wonder', entry: g, custom: g.wonder.custom || null }); });
    return out;
  }

  // What it can do. `cat` is its catalogue entry (data/wonders.json, or a custom one).
  const printed = v => typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? +v : null;
  const printedText = v => v && typeof v === 'object' ? String(v.text != null ? v.text : `${v.min}–${v.max}`) : '';
  const typeOf = label => { const l = String(label || '').toLowerCase(); return l === 'black book' ? 'grimoire' : ORDER.find(t => TYPES[t].label.toLowerCase() === l) || null; };
  function traits(o, cat, state) {
    const design = sanitize((o.custom && o.custom.design) || (!o.custom && cat && cat.design)), set = !design && state && state.set || {};
    if (design) {
      const c = compute(design), t = TYPES[c.type];
      return { type: c.type, label: c.label, fixed: true, rolls: t.arete, pool: t.arete === 'gnosis' ? c.gnosis : c.arete || null, holds: c.holds, vessel: !!t.noEffects,
        uses: t.batch ? int(o.entry && o.entry.wonder && o.entry.wonder.made, 1, 99, BATCH) : 0, rank: rank(c.effects) || c.dots, permanent: c.paradox, effects: design.effects, features: design.features, flaws: design.flaws, unsure: [] };
    }
    const c = cat || {}, type = set.type || typeOf(c.type), t = TYPES[type] || {}, unsure = [];
    const pick = (k, label) => { if (set[k] != null) return set[k]; const n = printed(c[k === 'holds' ? 'quintessence' : k]); if (n == null) { const x = printedText(c[k === 'holds' ? 'quintessence' : k]); if (x) unsure.push(`${label} ${x}`); } return n; };
    const arete = pick('arete', 'Arete'), gnosis = printed(c.gnosis);
    const rolls = t.arete === 'gnosis' || (!type && gnosis) ? 'gnosis' : arete ? (t.arete === 'maker' ? 'maker' : 'own') : t.arete || null;
    let holds = pick('holds', 'Quintessence');
    if (set.arete != null) unsure.length = 0;   // five a point, once its Arete is settled
    if (t.batch || rolls === 'gnosis') holds = holds || 0;
    const cost = printed(c.background_cost), dots = cost ? Math.max(1, Math.min(5, Math.ceil(cost / 3))) : 1;
    if (holds == null) holds = t.noEffects ? 5 * dots : rolls === 'own' && arete ? 5 * arete : 0;
    return { type, label: type ? TYPES[type].label : c.type && c.type !== 'Unknown' ? c.type : 'Wonder', fixed: false, rolls, pool: rolls === 'gnosis' ? set.arete || gnosis : arete, holds, vessel: !!t.noEffects,
      uses: set.uses != null ? set.uses : t.batch ? BATCH : 0, rank: dots, permanent: 0, effects: [], features: [], flaws: [], unsure };
  }

  // A new Wonder is full, clean and whole
  function stateOf(t, raw) {
    const s = raw && typeof raw === 'object' ? raw : {}, p = int(s.p, 0, t.holds, 0);
    return { q: int(s.q, 0, t.vessel ? t.holds - p : t.holds, t.holds), p, uses: int(s.uses, 0, t.uses, t.uses), broken: !!s.broken, notes: typeof s.notes === 'string' ? s.notes : '', set: s.set && typeof s.set === 'object' ? s.set : {} };
  }
  const soaks = t => t.holds > 0 && !t.vessel && !t.uses;   // can take Paradox for its user

  // Paradox from an Effect: none or one on a success, more on a botch
  function paradoxOf(situation, outcome, sphereRank) {
    if (outcome === 'botch') return { coincidental: sphereRank, vulgar: 1 + sphereRank, witnessed: 2 + 2 * sphereRank }[situation] || 0;
    return outcome === 'success' && situation !== 'coincidental' ? 1 : 0;
  }

  // Why it can't be used now, or ''
  function unusable(t, s, char) {
    if (s.broken) return 'It is destroyed.';
    if (t.uses && !s.uses) return 'None are left.';
    if (t.rolls === 'user' && (!char || !isAwakened(char))) return 'Only an Awakened user can make it work.';
    if (t.vessel || t.rolls === 'none') return '';
    if (!t.rolls) return 'Nothing is known of what it rolls.';
    return (t.rolls === 'user' ? char.arete : t.pool) ? '' : t.rolls === 'gnosis' ? 'Set its Gnosis first.' : 'Set its Arete first.';
  }
  const isAwakened = c => !c.character_type || c.character_type === 'awakened';

  // After a roll. Returns the Wonder's new state, its user's wheel, and what happened.
  function afterUse(t, state, char, { situation = 'coincidental', outcome, rank: r = 1, by = 'wonder', spend = 0 }) {
    const s = { ...state }, mage = isAwakened(char), says = [];
    let q = Number(char.quintessence) || 0, p = Number(char.paradox) || 0;
    if (t.uses) { s.uses -= 1; says.push(s.uses ? `${s.uses} left.` : 'That was the last one.'); }
    if (spend) { s.q -= spend; says.push(`It spent ${spend} Quintessence.`); }
    const gain = paradoxOf(situation, outcome, r);
    if (gain && soaks(t) && (by === 'wonder' || !mage)) {
      s.p += gain;
      if (s.p > t.holds) { s.p = t.holds; s.broken = true; says.push(`It took ${gain} Paradox, more than it can hold, and is destroyed.`); }
      else says.push(`It took ${gain} Paradox.`);
    } else if (gain && mage) { p = Math.min(20, p + gain); q = Math.min(q, 20 - p); says.push(`You took ${gain} Paradox.`); }
    else if (gain) says.push(`It made ${gain} Paradox, which is its user’s problem.`);
    return { state: s, quintessence: q, paradox: p, gain, says };
  }

  // Fit to store, whatever a browser sends
  function cleanStates(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw).slice(0, 80)) {
      if (!/^[bg]:/.test(k) || k.length > 220 || !v || typeof v !== 'object') continue;
      const s = {};
      for (const f of ['q', 'p', 'uses']) if (v[f] != null) { const n = int(v[f], 0, 999, null); if (n != null) s[f] = n; }
      if (v.broken) s.broken = true;
      if (typeof v.notes === 'string' && v.notes.trim()) s.notes = v.notes.slice(0, 1000);
      if (v.set && typeof v.set === 'object') {
        const set = {};
        if (typeof v.set.type === 'string' && has(TYPES, v.set.type)) set.type = v.set.type;
        for (const [f, hi] of [['arete', 10], ['holds', 200], ['uses', 100]]) if (v.set[f] != null && v.set[f] !== '') { const n = int(v.set[f], 0, hi, null); if (n != null) set[f] = n; }
        if (Object.keys(set).length) s.set = set;
      }
      out[k] = s;
    }
    return out;
  }

  return { SITUATIONS, owned, traits, stateOf, soaks, paradoxOf, unusable, isAwakened, afterUse, cleanStates,
    STAT_KEYS, catalogue, SPHERES, SPHERE_NAMES, TYPES, ORDER, BANDS, ENERGY, LIMITS, sanitize, compute, warnings, lacks, sealing, spheresText, toStats, fromStats };
});
