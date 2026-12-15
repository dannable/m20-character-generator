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

  return { STAT_KEYS, catalogue, SPHERES, SPHERE_NAMES, TYPES, ORDER, BANDS, ENERGY, LIMITS, sanitize, compute, warnings, lacks, sealing, spheresText, toStats, fromStats };
});
