/* ═══════════════════════════════════════════════════════════════════════════
   VampireRules — V20 creation and experience arithmetic
   (NPC-VAMPIRE-PLAN-2026-12-14, phase 4). Shared by the browser and the
   server, like build-xp.js. Reads the V20 catalogue (js/data-vampire.js).

   A vampire's traits live in one object (the `vampire` column):
     { clan, sect, sire, concept, nature, demeanor, generation?,
       attrs: { strength: 3, … }, abilities: { alertness: 2, … },
       specialties: { alertness: 'Noises' }, disciplines: { potence: 2 },
       primary: { thaumaturgy: 'path-of-blood' }, paths: [{ discipline, id, rating }],
       rituals: [{ discipline, id }], elder: { auspex: ['Clairvoyance'] },
       backgrounds: { herd: 2 }, virtues: { conscience: 3, self_control: 2, courage: 4 },
       morality: 'humanity' | a Path id, morality_rating, willpower,
       merits: [id], flaws: [id], mode: 'guided' | 'free',
       age, snapshot: { …the traits when creation ended } }

   creation(v) prices a build the way V20 creation does (pp. 82–86): the free
   dots of each step, in the priority order ranked in the creator
   (v.priorities; failing that, the best order is found), then freebie
   points. nextDot(v, key) prices the next dot of one trait at the experience
   costs (p. 124): the Advancement page and the server both use it, and what is
   spent is in the character's experience log, as for every kind.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./data-vampire.js'));
  else root.VampireRules = factory(null, root);
})(typeof self !== 'undefined' ? self : this, function (data, root) {
  'use strict';
  // (a top-level const in the browser is a global name, not a property of window)
  // eslint-disable-next-line no-undef
  const V = () => data || (typeof V20 !== 'undefined' ? V20 : root && root.V20);

  const ATTRS = {
    physical: ['strength', 'dexterity', 'stamina'],
    social: ['charisma', 'manipulation', 'appearance'],
    mental: ['perception', 'intelligence', 'wits'],
  };
  const ATTR_LIST = [].concat(ATTRS.physical, ATTRS.social, ATTRS.mental);
  const CATS = ['talent', 'skill', 'knowledge'];
  const BLOOD_MAGIC = ['thaumaturgy', 'necromancy', 'assamite-sorcery', 'koldunic-sorcery'];
  // Clans whose Appearance is 0 and can't be raised (p. 84)
  const NO_APPEARANCE = ['nosferatu', 'nosferatu-antitribu', 'samedi'];
  const n = x => (typeof x === 'number' && isFinite(x) ? x : 0);
  const sum = o => Object.values(o || {}).reduce((s, x) => s + n(x), 0);

  function clan(v) { return (V().CLANS || []).find(c => c.id === (v && v.clan)) || null; }
  function isCaitiff(v) { const c = clan(v); return !!c && (c.kind === 'caitiff' || c.id === 'panders'); }
  function noAppearance(v) { return NO_APPEARANCE.indexOf(v && v.clan) >= 0; }
  function clanDisciplines(v) { const c = clan(v); return c ? (c.disciplines || []).slice() : []; }
  function inClan(v, d) { return isCaitiff(v) || clanDisciplines(v).indexOf(d) >= 0; }

  // ── Generation and blood ───────────────────────────────────────────────────
  // The Generation Background lowers it from 13th, unless it's set outright
  function generation(v) {
    if (v && Number.isInteger(v.generation) && v.generation >= 3 && v.generation <= 15) return v.generation;
    return 13 - Math.min(5, n(v && v.backgrounds && v.backgrounds.generation));
  }
  function generationRow(g) {
    const t = V().CREATION.generation.table;
    return t.find(r => r.generation === g) || t[t.length - 1];
  }
  function blood(v) {
    const r = generationRow(generation(v));
    return { max: r.blood_pool_max || null, perTurn: r.blood_per_turn || null, maxTrait: r.max_trait };
  }

  // ── Humanity or a Path ─────────────────────────────────────────────────────
  // Which Virtues it uses: [conscience|conviction, self_control|instinct, courage]
  function morality(v) {
    const id = (v && v.morality) || 'humanity';
    const p = id === 'humanity' ? V().HUMANITY : (V().PATHS || []).find(x => x.id === id);
    const vs = ((p && p.virtues) || ['conscience', 'self_control']).map(x => String(x).replace(/s$/, '').replace(/-/g, '_'));
    return { id: p ? id : 'humanity', name: p ? p.name : 'Humanity', virtues: [vs[0] || 'conscience', vs[1] || 'self_control', 'courage'], path: !!p && id !== 'humanity' };
  }
  function virtueStart(name) { return name === 'conviction' || name === 'instinct' ? 0 : 1; }
  // Humanity/Path and Willpower from the Virtues, before freebies (p. 86, p. 315)
  function derived(v) {
    const m = morality(v), vt = (v && v.virtues) || {};
    const fromVirtues = n(vt[m.virtues[0]]) + n(vt[m.virtues[1]]);
    return { morality: m.path ? Math.min(5, fromVirtues) : fromVirtues, willpower: n(vt.courage) };
  }

  // ── Creation (guided): free dots, then freebie points ──────────────────────
  // Spread the dots of three groups over the allotments so as few as possible
  // overflow into freebies: biggest group gets the biggest allotment.
  function bestOrder(dots, allot) {
    const keys = Object.keys(dots).sort((a, b) => dots[b] - dots[a]);
    const out = {};
    keys.forEach((k, i) => { out[k] = { dots: dots[k], free: allot[i], over: Math.max(0, dots[k] - allot[i]) }; });
    return out;
  }
  // The ranking chosen in the creator (v.priorities), when there is one: the
  // first-ranked group gets the first allotment, and so on.
  function ranked(dots, allot, order) {
    const keys = Object.keys(dots);
    if (!Array.isArray(order) || order.length !== keys.length || !keys.every(k => order.indexOf(k) >= 0)) return bestOrder(dots, allot);
    const out = {};
    order.forEach((k, i) => { out[k] = { dots: dots[k], free: allot[i], over: Math.max(0, dots[k] - allot[i]) }; });
    return out;
  }
  function abilityCat(id) { const a = (V().ABILITIES || []).find(x => x.id === id); return a ? a.category : null; }
  function merit(id) { return (V().MERITS_FLAWS || []).find(m => m.id === id) || null; }

  function creation(v) {
    v = v || {};
    const C = V().CREATION, F = C.freebie_points.costs_per_dot;
    const out = { sections: {}, freebies: {} };
    // Attributes: 1 free dot each, then 7/5/3
    const attrDots = {};
    for (const [cat, list] of Object.entries(ATTRS)) {
      attrDots[cat] = list.reduce((s, a) => s + (a === 'appearance' && noAppearance(v) ? 0 : Math.max(0, n(v.attrs && v.attrs[a]) - 1)), 0);
    }
    const pri = v.priorities || {};
    const attrs = ranked(attrDots, C.attributes.priorities, pri.attributes);
    const attrOver = Object.values(attrs).reduce((s, x) => s + x.over, 0);
    out.sections.attributes = { groups: attrs, free: 15, spent: sum(attrDots), freebies: attrOver * F.attribute };
    // Abilities: 13/9/5, none above 3 before freebies
    const within = { talent: 0, skill: 0, knowledge: 0 }; let above = 0;
    for (const [id, r] of Object.entries(v.abilities || {})) {
      const cat = abilityCat(id); if (!cat) continue;
      within[cat] += Math.min(3, n(r)); above += Math.max(0, n(r) - 3);
    }
    const abil = ranked(within, C.abilities.priorities, pri.abilities);
    const abilOver = Object.values(abil).reduce((s, x) => s + x.over, 0) + above;
    out.sections.abilities = { groups: abil, above3: above, free: 27, spent: sum(within) + above, freebies: abilOver * F.ability };
    // Disciplines: 3 dots in Clan Disciplines (any for Caitiff); secondary blood-magic paths priced like Discipline dots
    let discTotal = 0, discInClan = 0;
    for (const [d, r] of Object.entries(v.disciplines || {})) { discTotal += n(r); if (inClan(v, d)) discInClan += n(r); }
    const pathDots = (v.paths || []).reduce((s, p) => s + n(p.rating), 0);
    const freeDisc = Math.min(3, discInClan);
    out.sections.disciplines = { free: 3, spent: discTotal, inClan: discInClan, secondaryPaths: pathDots,
      freebies: (discTotal - freeDisc + pathDots) * F.discipline };
    // Backgrounds: 5
    const bg = sum(v.backgrounds);
    out.sections.backgrounds = { free: 5, spent: bg, freebies: Math.max(0, bg - 5) * F.background };
    // Virtues: 7 above their starting dots
    const m = morality(v);
    const vDots = m.virtues.reduce((s, k) => s + Math.max(0, n(v.virtues && v.virtues[k]) - virtueStart(k)), 0);
    out.sections.virtues = { free: 7, spent: vDots, freebies: Math.max(0, vDots - 7) * F.virtue };
    // Humanity/Path and Willpower above what the Virtues give
    const d = derived(v);
    const mor = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    const wp = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    out.sections.morality = { base: d.morality, rating: mor, freebies: Math.max(0, mor - d.morality) * F.humanity_or_path };
    out.sections.willpower = { base: d.willpower, rating: wp, freebies: Math.max(0, wp - d.willpower) * F.willpower };
    // Merits cost, Flaws give back (up to 7)
    const meritPts = (v.merits || []).reduce((s, id) => s + n((merit(id) || {}).cost), 0);
    const flawPts = (v.flaws || []).reduce((s, id) => s + n((merit(id) || {}).cost), 0);
    const flawBonus = Math.min(C.freebie_points.flaws_max_bonus, flawPts);
    out.sections.merits = { merits: meritPts, flaws: flawPts, flawBonus, freebies: meritPts };
    const spent = Object.values(out.sections).reduce((s, x) => s + (x.freebies || 0), 0);
    out.freebies = { base: C.freebie_points.base, bonus: flawBonus, available: C.freebie_points.base + flawBonus, spent, left: C.freebie_points.base + flawBonus - spent };
    return out;
  }

  // ── Experience: what was raised since creation ended ───────────────────────
  // Cost of raising one trait from a to b with "new" and "current × k" pricing
  function raise(a, b, k, fresh) {
    let c = 0;
    for (let r = a; r < b; r++) c += r === 0 ? (fresh == null ? k : fresh) : r * k;
    return c;
  }
  function discMult(v, d) { return isCaitiff(v) ? 6 : inClan(v, d) ? 5 : 7; }
  function xpBetween(from, to, v) {
    from = from || {}; to = to || {};
    const rows = [];
    const add = (label, cost) => { if (cost > 0) rows.push({ label, cost }); };
    for (const a of ATTR_LIST) add(a, raise(n((from.attrs || {})[a]), n((to.attrs || {})[a]), 4));
    for (const id of Object.keys(to.abilities || {})) add(id, raise(n((from.abilities || {})[id]), n(to.abilities[id]), 2, 3));
    for (const d of Object.keys(to.disciplines || {})) add(d, raise(n((from.disciplines || {})[d]), n(to.disciplines[d]), discMult(v || to, d), 10));
    for (const p of to.paths || []) {
      const was = (from.paths || []).find(x => x.discipline === p.discipline && x.id === p.id);
      add(p.id, raise(n(was && was.rating), n(p.rating), 4, 7));
    }
    const m = morality(to);
    for (const k of m.virtues) add(k, raise(n((from.virtues || {})[k]), n((to.virtues || {})[k]), 2));
    const fm = Number.isInteger(from.morality_rating) ? from.morality_rating : derived(from).morality;
    const tm = Number.isInteger(to.morality_rating) ? to.morality_rating : derived(to).morality;
    add(m.name, raise(fm, tm, 2));
    const fw = Number.isInteger(from.willpower) ? from.willpower : derived(from).willpower;
    const tw = Number.isInteger(to.willpower) ? to.willpower : derived(to).willpower;
    add('willpower', raise(fw, tw, 1));
    return { total: rows.reduce((s, r) => s + r.cost, 0), rows };
  }
  // Once created (a snapshot taken), Willpower and Humanity stop following the
  // Virtues: raising Courage with experience doesn't raise Willpower (p. 124).
  // Sets them on the snapshot and the sheet where they were still derived.
  function pin(v) {
    if (!v || !v.snapshot) return v;
    const fix = (x, base) => {
      const d = derived(x);
      if (!Number.isInteger(x.willpower)) x.willpower = base ? base.willpower : d.willpower;
      if (!Number.isInteger(x.morality_rating)) x.morality_rating = base ? base.morality_rating : d.morality;
    };
    fix(v.snapshot); fix(v, v.snapshot);
    return v;
  }
  // ── One dot of experience (the Advancement page, and the server behind it) ──
  // A trait is named by a key: attrs.strength, abilities.brawl,
  // disciplines.potence, paths.thaumaturgy.path-of-blood, virtues.courage,
  // morality, willpower. Returns { key, from, to, cost, max, atMax }, or null
  // when there is no such trait to raise on this vampire.
  function current(v, key) {
    const p = String(key || '').split('.'), d = derived(v);
    if (p[0] === 'willpower' && p.length === 1) return Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    if (p[0] === 'morality' && p.length === 1) return Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    if (p[0] === 'paths') return n(((v.paths || []).find(x => x.discipline === p[1] && x.id === p[2]) || {}).rating);
    return n((v[p[0]] || {})[p[1]]);
  }
  function nextDot(v, key) {
    const p = String(key || '').split('.'), kind = p[0], id = p[1];
    if (p.length !== (kind === 'paths' ? 3 : kind === 'willpower' || kind === 'morality' ? 1 : 2)) return null;
    const top = Math.max(5, blood(v).maxTrait), cur = current(v, key);
    let max, k, fresh = null;
    if (kind === 'attrs') {
      if (ATTR_LIST.indexOf(id) < 0 || (id === 'appearance' && noAppearance(v))) return null;
      max = top; k = 4;
    } else if (kind === 'abilities') {
      if (!abilityCat(id)) return null;
      max = top; k = 2; fresh = 3;
    } else if (kind === 'disciplines') {
      if (!(V().DISCIPLINES || []).some(x => x.id === id)) return null;
      max = top; k = discMult(v, id); fresh = 10;
    } else if (kind === 'paths') {
      const bm = (V().BLOOD_MAGIC || []).find(x => x.id === id);
      if (!bm || !bm.paths.some(x => x.id === p[2]) || (v.primary || {})[id] === p[2] || !n((v.disciplines || {})[id])) return null;
      max = 5; k = 4; fresh = 7;
    } else if (kind === 'virtues') {
      if (morality(v).virtues.indexOf(id) < 0) return null;
      max = 5; k = 2;
    } else if (kind === 'morality') { max = 10; k = 2; }
    else if (kind === 'willpower') { max = 10; k = 1; }
    else return null;
    const atMax = cur >= max;
    return { key, from: cur, to: cur + 1, max, atMax, cost: atMax ? null : raise(cur, cur + 1, k, fresh) };
  }
  // Sets a trait by the same key; 0 takes away what was learned with experience
  function setTrait(v, key, val) {
    const p = String(key).split('.');
    if (p[0] === 'willpower') v.willpower = val;
    else if (p[0] === 'morality') v.morality_rating = val;
    else if (p[0] === 'paths') {
      v.paths = (v.paths || []).slice();
      const i = v.paths.findIndex(x => x.discipline === p[1] && x.id === p[2]);
      if (val <= 0) { if (i >= 0) v.paths.splice(i, 1); }
      else if (i >= 0) v.paths[i] = Object.assign({}, v.paths[i], { rating: val });
      else v.paths.push({ discipline: p[1], id: p[2], rating: val });
    } else {
      const o = v[p[0]] = Object.assign({}, v[p[0]]);
      if (val <= 0 && (p[0] === 'abilities' || (p[0] === 'disciplines' && clanDisciplines(v).indexOf(p[1]) < 0))) delete o[p[1]];
      else o[p[1]] = val;
    }
    return v;
  }
  function xpSince(v) { return v && v.snapshot ? xpBetween(v.snapshot, v, v) : { total: 0, rows: [] }; }

  // The age bands V20 suggests for older characters (p. 79)
  function ages() { return V().CREATION.assumptions.age_categories_xp.categories; }
  function ageOf(xp) {
    const a = ages(); let hit = a[0];
    for (const x of a) if (xp >= x.xp_min) hit = x;
    return hit;
  }

  // ── Mirrors for the shared columns (dice rolls, initiative, the library) ───
  function columns(v) {
    const out = {};
    for (const a of ATTR_LIST) out[a] = n(v.attrs && v.attrs[a]);
    const cols = { talents: {}, skills: {}, knowledges: {} };
    for (const [id, r] of Object.entries(v.abilities || {})) {
      const cat = abilityCat(id); if (cat && n(r) > 0) cols[cat + 's'][id] = n(r);
    }
    Object.assign(out, cols);
    out.backgrounds = Object.assign({}, v.backgrounds || {});
    const d = derived(v);
    out.willpower = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
    out.humanity = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
    out.virtues = Object.assign({}, v.virtues || {});
    out.concept = v.concept || '';
    out.nature = v.nature || '';
    out.demeanor = v.demeanor || '';
    out.specialties = Object.assign({}, v.specialties || {});
    return out;
  }

  // A fresh vampire: every Attribute at 1, the starting Virtues, Humanity
  function blank(clanId) {
    const v = { clan: clanId || '', attrs: {}, abilities: {}, specialties: {}, disciplines: {}, primary: {}, paths: [], rituals: [], elder: {},
      backgrounds: {}, virtues: { conscience: 1, self_control: 1, courage: 1 }, morality: 'humanity', merits: [], flaws: [], mode: 'guided' };
    for (const a of ATTR_LIST) v.attrs[a] = a === 'appearance' && NO_APPEARANCE.indexOf(clanId) >= 0 ? 0 : 1;
    for (const d of clanDisciplines(v)) v.disciplines[d] = 0;
    return v;
  }

  return {
    ATTRS, ATTR_LIST, CATS, BLOOD_MAGIC, NO_APPEARANCE,
    clan, isCaitiff, noAppearance, clanDisciplines, inClan, abilityCat, merit,
    generation, generationRow, blood, morality, virtueStart, derived,
    creation, xpBetween, xpSince, nextDot, setTrait, current, pin, ages, ageOf, columns, blank,
  };
});
