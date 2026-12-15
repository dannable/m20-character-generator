/* ═══════════════════════════════════════════════════════════════════════════
   SHARED CHARACTER VALIDATOR
   Runs in the browser (sidebar issues, Prism checks) and on the server
   (routes/characters.js, routes/chronicles.js) so a chronicle's rules are
   checked the same way in both places.

   CharValidator.validate(char, rules, opts) → { errors: [], warnings: [] }
     char   plain character object (JSON columns already parsed)
     rules  chronicle rules object ({} when unlinked)
     opts   { creation: bool }  creation-time checks (trait caps) only apply
                                while the character is a draft or being finalized
   Each item: { code, field, message, step }   step = wizard step index (0-6)
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    const path = require('path');
    module.exports = factory(require(path.join(__dirname, 'data.js')), require(path.join(__dirname, 'data-prism.js')), require(path.join(__dirname, 'data-sorcerer.js')), require(path.join(__dirname, 'data-fallen.js')), require(path.join(__dirname, 'kinds.js')), require(path.join(__dirname, 'vampire-rules.js')));
  } else {
    // M20 / PRISM / SORCERER / FALLEN are top-level consts from the data files (shared script scope, not window properties)
    root.CharValidator = factory(M20, PRISM, typeof SORCERER !== 'undefined' ? SORCERER : null, typeof FALLEN !== 'undefined' ? FALLEN : null, root.Kinds);
  }
})(typeof self !== 'undefined' ? self : this, function (M20, PRISM, SORCERER, FALLEN, Kinds, VRules) {
  'use strict';

  const ABILITY_NAME = {};
  ['TALENTS','SKILLS','KNOWLEDGES','SECONDARY_TALENTS','SECONDARY_SKILLS','SECONDARY_KNOWLEDGES']
    .forEach(k => (M20[k] || []).forEach(a => { ABILITY_NAME[a.id] = a.name; }));
  const FACTION_LABEL = { Traditions: 'The Traditions', Technocracy: 'Technocratic Union', Disparates: 'Disparate Crafts', Nephandi: 'The Fallen' };
  const MAXDOT_DEFAULTS = { attributes: 5, talents: 5, skills: 5, knowledges: 5, backgrounds: 5, spheres: 3, arete: 3, willpower: 10 };
  const ATTRS = ['strength','dexterity','stamina','charisma','manipulation','appearance','perception','intelligence','wits'];

  const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  const num = v => (typeof v === 'number' ? v : parseInt(v, 10)) || 0;
  const mfSum = v => Array.isArray(v) ? v.reduce((a, b) => a + num(b), 0) : num(v);

  function normalizeAllowedFactions(raw) {
    if (!raw) return null;
    if (Array.isArray(raw)) { if (!raw.length) return null; const o = {}; raw.forEach(f => { o[f] = []; }); return o; }
    if (typeof raw === 'object' && !Object.keys(raw).length) return null;
    return raw;
  }

  function factionChecks(c, rules, out) {
    const norm = normalizeAllowedFactions(rules.allowedFactions);
    if (!norm || !Kinds.has(c.character_type, 'faction')) return;
    const aff = c.affiliation || '';
    if (aff && !(aff in norm)) {
      out.errors.push({ code: 'faction', field: 'affiliation', step: 0, message: `${FACTION_LABEL[aff] || aff} is not allowed in this Chronicle` });
      return;
    }
    const list = aff ? norm[aff] : null;
    if (c.tradition && Array.isArray(list) && list.length && !list.includes(c.tradition)) {
      out.errors.push({ code: 'subfaction', field: 'tradition', step: 0, message: `${c.tradition} is not allowed in this Chronicle` });
    }
  }

  function capChecks(c, rules, out) {
    if (c.character_type === 'mortal') return;
    const md = { ...MAXDOT_DEFAULTS, ...obj(rules.maxDots) };
    ATTRS.forEach(a => { if (num(c[a]) > md.attributes) out.errors.push({ code: 'cap', field: a, step: 1, message: `${a[0].toUpperCase() + a.slice(1)} ${c[a]} exceeds the cap of ${md.attributes}` }); });
    [['talents', md.talents, 2], ['skills', md.skills, 2], ['knowledges', md.knowledges, 2]].forEach(([key, cap, step]) => {
      Object.entries(obj(c[key])).forEach(([id, v]) => { if (num(v) > cap) out.errors.push({ code: 'cap', field: `${key}.${id}`, step, message: `${ABILITY_NAME[id] || id} ${v} exceeds the cap of ${cap}` }); });
    });
    Object.entries(obj(c.backgrounds)).forEach(([id, v]) => { if (num(v) > md.backgrounds) out.errors.push({ code: 'cap', field: `backgrounds.${id}`, step: 3, message: `Background ${id} ${v} exceeds the cap of ${md.backgrounds}` }); });
    if (c.character_type !== 'sorcerer') {
    Object.entries(obj(c.spheres)).forEach(([id, v]) => { if (num(v) > md.spheres) out.errors.push({ code: 'cap', field: `spheres.${id}`, step: 5, message: `${id[0].toUpperCase() + id.slice(1)} ${v} exceeds the Sphere cap of ${md.spheres}` }); });
    if (num(c.arete) > md.arete) out.errors.push({ code: 'cap', field: 'arete', step: 5, message: `Arete ${c.arete} exceeds the cap of ${md.arete}` });
    }
    if (num(c.willpower) > md.willpower) out.errors.push({ code: 'cap', field: 'willpower', step: 6, message: `Willpower ${c.willpower} exceeds the cap of ${md.willpower}` });
    const meritCap = rules.meritCap === undefined ? 7 : rules.meritCap;
    const merits = Object.values(obj(c.merits)).reduce((s, v) => s + mfSum(v), 0);
    if (meritCap !== null && merits > meritCap) {
      const msg = `Merits total ${merits} exceeds the cap of ${meritCap}`;
      // Book of the Fallen p. 117: Nephandic Merits and Flaws "can exceed the usual
      // limits on such Traits." The cap is therefore advisory for the Fallen unless
      // the chronicle turns it back on via rules.nephandi.enforceTraitLimits.
      const mode = c.affiliation === 'Nephandi'
        ? (obj(rules.nephandi).enforceTraitLimits || 'off') : 'block';
      if (mode === 'block') out.errors.push({ code: 'cap', field: 'merits', step: 3, message: msg });
      else if (mode === 'warn') out.warnings.push({ code: 'cap', field: 'merits', step: 3, message: `${msg} — allowed for the Fallen (BotF p. 117)` });
    }
  }

  // ── Nephandi (M20 Book of the Fallen) ──────────────────────────────────────
  // A Nephandus is an 'awakened' character whose affiliation is 'Nephandi'; the
  // sect lives in `tradition`. See server/nephandi.js.
  // Free Build drops every creation budget and cap, which is a decision about
  // how a sheet is BUILT. Whether such a character may join a particular
  // Chronicle is a different decision, and it stays with the Storyteller:
  // rules.allowFreeBuild === false turns them away at the door. Absent (the
  // default) means allowed, so existing chronicles are unaffected.
  // A Storyteller's own NPCs are exempt — they made them on purpose.
  function freeBuildChecks(c, rules, out) {
    if (c.build_mode !== 'free' || c.is_npc) return;
    if (rules.allowFreeBuild === false) {
      out.errors.push({ code: 'free_build_barred', field: 'build_mode', step: 0,
        message: 'This Chronicle does not accept Free Build characters' });
    }
  }

  function nephandiChecks(c, rules, out, opts) {
    const r = obj(rules.nephandi);
    const isNeph = c.affiliation === 'Nephandi';

    if (!isNeph) {
      // Nephandic Traits on a character who has not Fallen. Widderslainte is the
      // exception the book allows (p. 120: "may be taken by a character who has
      // not Fallen…yet").
      const stray = [...Object.keys(obj(c.merits)), ...Object.keys(obj(c.flaws))]
        .filter(id => /^(neph|inv)_/.test(id) && id !== 'neph_widderslainte');
      if (stray.length) out.warnings.push({ code: 'nephandi_trait', field: 'merits', step: 3, message: `${stray.length} Nephandic Trait${stray.length !== 1 ? 's' : ''} on a character who is not Fallen` });
      if (num(c.pact_rating) > 0) out.warnings.push({ code: 'pact_orphan', field: 'pact_rating', step: 0, message: 'Infernal Pact rating set on a character who is not Fallen' });
      return;
    }

    if (r.allowNephandi === false) {
      out.errors.push({ code: 'nephandi_barred', field: 'affiliation', step: 0, message: 'The Fallen are not allowed in this Chronicle' });
    }
    if (!FALLEN) return;      // catalogue absent (older cached bundle) — skip the rest

    // Under Free Build the "you have not filled this in yet" errors are
    // themselves a restriction, so they go; the Chronicle's own bars stay.
    const freeBuild = c.build_mode === 'free';
    const sect = FALLEN.sectByName(c.tradition);
    if (!c.tradition) { if (!freeBuild) out.errors.push({ code: 'sect', field: 'tradition', step: 0, message: 'Choose a Nephandic sect' }); }
    else if (!sect) { if (!freeBuild) out.errors.push({ code: 'sect', field: 'tradition', step: 0, message: `${c.tradition} is not a Nephandic sect` }); }
    else if (Array.isArray(r.allowedSects) && r.allowedSects.length && !r.allowedSects.includes(sect.id)) {
      out.errors.push({ code: 'sect_barred', field: 'tradition', step: 0, message: `${sect.name} is not allowed in this Chronicle` });
    }

    const origin = c.nephandi_origin || '';
    if (!origin) { if (!freeBuild) out.errors.push({ code: 'origin', field: 'nephandi_origin', step: 0, message: 'Choose how the character Fell: Barabbi, Caul-Born or Widderslainte' }); }
    else if (!FALLEN.originById(origin)) { if (!freeBuild) out.errors.push({ code: 'origin', field: 'nephandi_origin', step: 0, message: `${origin} is not a Nephandic origin` }); }
    else if (Array.isArray(r.allowedOrigins) && r.allowedOrigins.length && !r.allowedOrigins.includes(origin)) {
      out.errors.push({ code: 'origin_barred', field: 'nephandi_origin', step: 0, message: `${FALLEN.originById(origin).name} is not allowed in this Chronicle` });
    }

    // Barabbi keep the faction they betrayed; the other two origins never had one.
    if (origin === 'barabbi') {
      if (!c.nephandi_prior_faction && !freeBuild) out.errors.push({ code: 'prior_faction', field: 'nephandi_prior_faction', step: 0, message: 'A Barabbus needs the Tradition, Convention or Craft they Fell from' });
    } else if (origin && c.nephandi_prior_faction && !freeBuild) {
      out.errors.push({ code: 'prior_faction', field: 'nephandi_prior_faction', step: 0, message: `Only Barabbi have a prior faction; ${FALLEN.originById(origin)?.name || origin} does not` });
    }

    // Infernal Pacts: optional, and off unless the chronicle enables them.
    const pact = num(c.pact_rating);
    if (pact > 0) {
      if (r.allowPacts !== true) {
        out.errors.push({ code: 'pact_barred', field: 'pact_rating', step: 6, message: 'Infernal Pacts are an optional rule this Chronicle has not enabled (BotF p. 120)' });
      } else {
        const max = r.maxPactRating === undefined ? 10 : num(r.maxPactRating);
        if (pact > max) out.errors.push({ code: 'pact_cap', field: 'pact_rating', step: 6, message: `Infernal Pact ${pact} exceeds this Chronicle's limit of ${max}` });
      }
    }
    if (opts && opts.creation && pact > 0) {
      out.warnings.push({ code: 'pact_points', field: 'pact_rating', step: 6, message: `Pact grants ${pact} freebie point${pact !== 1 ? 's' : ''}, which may not be spent on Arete or Spheres (BotF p. 121)` });
    }
  }

  // ── Prism of Focus ─────────────────────────────────────────────────────────
  function prismRules(rules) { return obj(rules.prism); }
  function tenetsFor(rules, catId) {
    const r = prismRules(rules);
    const allow = r.allowedTenets && Array.isArray(r.allowedTenets[catId]) ? new Set(r.allowedTenets[catId]) : null;
    return PRISM.TENETS.filter(t => t.category === catId).filter(t => !allow || allow.has(t.id));
  }
  function allowedPractices(rules) {
    const r = prismRules(rules);
    const allow = Array.isArray(r.allowedPractices) ? new Set(r.allowedPractices) : null;
    return PRISM.PRACTICES.filter(p => !allow || allow.has(p.id));
  }
  function specialtiesFor(rules, baseId) {
    const r = prismRules(rules);
    const allow = Array.isArray(r.allowedSpecialties) ? new Set(r.allowedSpecialties) : null;
    return PRISM.SPECIALTIES.filter(s => s.base === baseId).filter(s => !allow || allow.has(s.id)).filter(s => !(s.corrupted && r.hideCorrupted));
  }
  function factionSpecialty(c) { return c.tradition ? (PRISM.SPECIALTIES.find(s => s.faction === c.tradition) || null) : null; }

  function prismChecks(c, rules, out) {
    if (!Kinds.has(c.character_type, 'prism')) return;
    const mode = c.focus_mode === 'prism' ? 'prism' : 'core';
    const forced = rules.focusMode === 'core' || rules.focusMode === 'prism' ? rules.focusMode : null;
    if (forced && forced !== mode) out.errors.push({ code: 'focus_mode', field: 'focus_mode', step: 0, message: `This Chronicle requires the ${forced === 'prism' ? 'Prism of Focus' : 'M20 Core'} focus system` });
    if (mode !== 'prism') return;
    const tenets = obj(c.tenets), ratings = obj(c.practice_ratings), specs = obj(c.practice_specialties);
    const r = prismRules(rules);
    PRISM.TENET_CATEGORIES.filter(k => k.required).forEach(k => {
      if (!tenets[k.id]) out.errors.push({ code: 'tenet_required', field: `tenets.${k.id}`, step: 4, message: `${k.name} tenet not chosen` });
    });
    Object.entries(tenets).forEach(([cat, id]) => {
      if (!tenetsFor(rules, cat).some(t => t.id === id)) out.errors.push({ code: 'tenet_allowed', field: `tenets.${cat}`, step: 4, message: `${PRISM.tenetById(id)?.name || id} is not allowed in this Chronicle` });
    });
    const nT = Object.values(tenets).filter(Boolean).length;
    const cap = PRISM.areteCap(tenets);
    if (num(c.arete) > cap) out.errors.push({ code: 'arete_tenets', field: 'arete', step: 4, message: `Arete ${c.arete} exceeds tenet count (${nT})` });
    const rated = Object.keys(ratings).filter(id => num(ratings[id]) > 0);
    if (!rated.length) out.errors.push({ code: 'practice_required', field: 'practice_ratings', step: 4, message: 'No practice rated' });
    const allowed = new Set(allowedPractices(rules).map(p => p.id));
    const hard = r.enforceAbilityRequirement !== false;
    rated.forEach(id => {
      const p = PRISM.practiceById(id); if (!p) { out.errors.push({ code: 'practice_unknown', field: `practice_ratings.${id}`, step: 4, message: `Unknown practice ${id}` }); return; }
      if (!allowed.has(id)) out.errors.push({ code: 'practice_allowed', field: `practice_ratings.${id}`, step: 4, message: `${p.name} is not allowed in this Chronicle` });
      const spec = specs[id];
      if (spec && !specialtiesFor(rules, id).some(s => s.id === spec)) out.errors.push({ code: 'specialty_allowed', field: `practice_specialties.${id}`, step: 4, message: `${PRISM.specialtyById(spec)?.name || spec} is not allowed in this Chronicle` });
      const have = PRISM.associatedAbilityDots(c, id), need = num(ratings[id]) * PRISM.COSTS.abilityDotsPerPracticeDot;
      if (have < need) (hard ? out.errors : out.warnings).push({ code: 'ability_req', field: `practice_ratings.${id}`, step: 4, message: `${p.name} ${ratings[id]} needs ${need} Associated Ability dots (have ${have})` });
    });
    if (r.requireFactionSpecialty) {
      const fs = factionSpecialty(c);
      if (fs && num(ratings[fs.base]) > 0 && specs[fs.base] !== fs.id) out.errors.push({ code: 'faction_specialty', field: `practice_specialties.${fs.base}`, step: 4, message: `${fs.faction} characters must take ${fs.name}` });
    }
    const rp = PRISM.rotePoints(c, r);
    if (rp.left < 0) out.warnings.push({ code: 'rote_points', field: 'rotes', step: 6, message: `Rotes cost ${rp.used} points and you have ${rp.total}` });
    PRISM.REMOVED_SECONDARY_ABILITIES.forEach(id => {
      if (obj(c.skills)[id] !== undefined || obj(c.talents)[id] !== undefined) out.errors.push({ code: 'removed_ability', field: id, step: 2, message: `${ABILITY_NAME[id] || id} is replaced by a Practice in Prism mode` });
    });
  }

  // ── Sorcerer (M20 Sorcerer) ────────────────────────────────────────────────
  // Steps: 0 concept, 3 backgrounds, 4 numina, 5 finishing (Sorcerer wizard indices)
  function sorcererChecks(c, rules, out, o) {
    if (c.character_type !== 'sorcerer' || !SORCERER) return;
    const r = obj(rules.sorcerer);
    const numina = obj(c.numina), rituals = Array.isArray(c.rituals) ? c.rituals : [], artifacts = Array.isArray(c.artifacts) ? c.artifacts : [];
    const rating = id => { const n = numina[id]; return n ? (typeof n === 'number' ? n : num(n.rating)) : 0; };
    const ids = Object.keys(numina).filter(id => rating(id) > 0);
    const pathIds = ids.filter(id => SORCERER.isPath(id) || (numina[id] && numina[id].kind === 'hedge'));
    const phenIds = ids.filter(id => SORCERER.isPhenomenon(id) || (numina[id] && numina[id].kind === 'psychic'));
    const abilityRating = ab => { for (const k of ['talents','skills','knowledges']) { const m = obj(c[k]); if (m[ab] !== undefined) return num(m[ab]); } return 0; };
    const enforce = r.enforceFavored || 'block';
    const favoredBucket = enforce === 'block' ? out.errors : out.warnings;

    if (r.allowSorcerers === false) out.errors.push({ code: 'sorcerer_allowed', field: 'character_type', step: 0, message: 'This Chronicle does not allow Sorcerer characters' });
    const aff = c.affiliation ? SORCERER.affiliationById(c.affiliation) : null;
    if (c.affiliation && !aff) out.warnings.push({ code: 'affiliation_unknown', field: 'affiliation', step: 0, message: `Unknown Affiliation “${c.affiliation}”` });
    if (aff && Array.isArray(r.allowedAffiliations) && aff.kind === 'affiliation' && !r.allowedAffiliations.includes(aff.id)) out.errors.push({ code: 'affiliation_allowed', field: 'affiliation', step: 0, message: `${aff.name} is not allowed in this Chronicle` });

    // Styles
    const styles = [c.numina_style, c.numina_secondary].filter(Boolean);
    if (!c.numina_style) out.errors.push({ code: 'style_required', field: 'numina_style', step: 4, message: 'Numina style not chosen' });
    if (pathIds.length && phenIds.length && !r.allowBothStyles && !(styles.includes('hedge') && styles.includes('psychic'))) out.errors.push({ code: 'style_mixed', field: 'numina', step: 4, message: 'Hedge magic Paths and Psychic Phenomena cannot be mixed without a second Numina style (21 XP)' });
    if (o.creation && c.numina_secondary && !r.allowBothStyles) out.errors.push({ code: 'style_secondary_creation', field: 'numina_secondary', step: 4, message: 'A second Numina style cannot be taken at creation' });
    if (pathIds.length && !styles.includes('hedge') && !r.allowBothStyles) out.errors.push({ code: 'style_paths', field: 'numina', step: 4, message: 'Hedge magic Paths need the hedge magic style' });
    if (phenIds.length && !styles.includes('psychic') && !r.allowBothStyles) out.errors.push({ code: 'style_phenomena', field: 'numina', step: 4, message: 'Psychic Phenomena need the psychic style' });

    // Creation budget
    if (o.creation) {
      const free = num(SORCERER.CREATION.numinaDots) + num(r.bonusNuminaDots);
      const total = ids.reduce((s, id) => s + rating(id), 0);
      if (total < free && ids.length) out.warnings.push({ code: 'numina_unspent', field: 'numina', step: 4, message: `${free - total} Numina dot${free - total !== 1 ? 's' : ''} unspent` });
    }

    // Hedge magic
    if (pathIds.length || c.numina_style === 'hedge') {
      if (!c.casting_attribute) out.errors.push({ code: 'casting_required', field: 'casting_attribute', step: 4, message: 'Casting Attribute not chosen' });
      else if (aff && aff.kind === 'affiliation' && aff.favoredAttributes.length && !aff.favoredAttributes.includes(c.casting_attribute) && enforce !== 'off')
        favoredBucket.push({ code: 'casting_favored', field: 'casting_attribute', step: 4, message: `${aff.name} sorcerers cast with ${aff.favoredAttributes.map(a => a[0].toUpperCase() + a.slice(1)).join(' or ')}, not ${c.casting_attribute[0].toUpperCase() + c.casting_attribute.slice(1)}` });
      if (!c.affinity_path) out.errors.push({ code: 'affinity_required', field: 'affinity_path', step: 4, message: 'Affinity Path not chosen' });
      else {
        if (aff && aff.kind === 'affiliation' && aff.favoredPathIds.length && !aff.favoredPathIds.some(x => x.id === c.affinity_path) && enforce !== 'off')
          favoredBucket.push({ code: 'affinity_favored', field: 'affinity_path', step: 4, message: `${(SORCERER.pathById(c.affinity_path) || {}).name || c.affinity_path} is not one of ${aff.name}'s favored Paths` });
        if (!pathIds.includes(c.affinity_path)) out.warnings.push({ code: 'affinity_unlearned', field: 'affinity_path', step: 4, message: `Affinity Path ${(SORCERER.pathById(c.affinity_path) || {}).name || c.affinity_path} has no rating yet` });
      }
      pathIds.forEach(id => {
        const p = SORCERER.pathById(id); const n = obj(numina[id]); const name = p ? p.name : (n.custom_name || id);
        if (p && Array.isArray(r.allowedPaths) && !r.allowedPaths.includes(id)) out.errors.push({ code: 'path_allowed', field: `numina.${id}`, step: 4, message: `${name} is not allowed in this Chronicle` });
        if (!n.practice) out.warnings.push({ code: 'path_practice', field: `numina.${id}`, step: 4, message: `${name}: Practice not chosen` });
        if (!n.ability) out.errors.push({ code: 'path_ability', field: `numina.${id}`, step: 4, message: `${name}: Path Ability not chosen` });
        else if (rating(id) > abilityRating(n.ability)) out.errors.push({ code: 'path_ability_cap', field: `numina.${id}`, step: 4, message: `${name} ${rating(id)} exceeds its Path Ability (${n.ability} ${abilityRating(n.ability)})` });
        const chk = SORCERER.checkRituals(c, id, rating(id), { creation: false });
        chk.errors.forEach(m => out.errors.push({ code: 'ritual_chain', field: `rituals.${id}`, step: 4, message: m }));
      });
      rituals.forEach(rt => { if (!numina[rt.path] || rating(rt.path) <= 0) out.errors.push({ code: 'ritual_path', field: 'rituals', step: 4, message: `Ritual “${rt.name}” belongs to a Path the character does not have` }); });
    }
    // Psychic
    if (phenIds.length) {
      const cap = SORCERER.psychicCap(c.willpower);
      phenIds.forEach(id => {
        const p = SORCERER.phenomenonById(id); const name = p ? p.name : id;
        if (p && Array.isArray(r.allowedPhenomena) && !r.allowedPhenomena.includes(id)) out.errors.push({ code: 'phenomenon_allowed', field: `numina.${id}`, step: 4, message: `${name} is not allowed in this Chronicle` });
        if (rating(id) > cap) out.errors.push({ code: 'phenomenon_cap', field: `numina.${id}`, step: 4, message: `${name} ${rating(id)} exceeds the Willpower cap (${cap})` });
      });
      if (phenIds.includes('anti_psychic') && phenIds.length > 1) out.errors.push({ code: 'anti_psychic', field: 'numina.anti_psychic', step: 4, message: 'Anti-Psychics cannot develop other Phenomena' });
    }
    // Artifacts
    const artDots = num(obj(c.backgrounds).artifact), artSum = artifacts.reduce((s, a) => s + num(a.rating), 0);
    if (artSum > artDots) out.errors.push({ code: 'artifact_dots', field: 'artifacts', step: 3, message: `Artifact ratings (${artSum}) exceed the Artifact Background (${artDots})` });
    else if (artDots && artSum < artDots) out.warnings.push({ code: 'artifact_unassigned', field: 'artifacts', step: 3, message: `${artDots - artSum} Artifact dot${artDots - artSum !== 1 ? 's' : ''} not assigned to an item` });
    // Merits restricted to the book
    if (r.restrictMerits) {
      const bookIds = new Set(SORCERER.MERITS_FLAWS.map(m => m.id));
      [...Object.keys(obj(c.merits)), ...Object.keys(obj(c.flaws))].forEach(id => { if (!bookIds.has(id) && !/^ucmf_|^custom/.test(id)) out.errors.push({ code: 'merit_book', field: `merits.${id}`, step: 5, message: `${id} is not in the Sorcerer book's Merits and Flaws (restricted by this Chronicle)` }); });
    }
  }

  // ── V20 vampires (NPC-VAMPIRE-PLAN phase 5) ──
  // A chronicle takes vampire player characters only when its Storyteller
  // allows them (rules.vampire.allowVampires; off by default). opts.chronicle
  // says the character is in one: a stand-alone vampire is always fine.
  // Guided creation must stay within its freebie points; Free Build is barred
  // where the chronicle bars Free Build. NPCs are never checked.
  function vampireChecks(c, rules, out, opts) {
    if (c.is_npc) return out;
    const v = obj(c.vampire);
    if (opts.chronicle && !(obj(rules.vampire).allowVampires === true)) {
      out.errors.push({ code: 'vampire_barred', field: 'character_type', step: 0, message: 'This Chronicle does not allow vampire player characters' });
    }
    if (v.mode === 'free' && rules.allowFreeBuild === false) {
      out.errors.push({ code: 'free_build_barred', field: 'build_mode', step: 0, message: 'This Chronicle does not accept Free Build characters' });
    }
    // The catalogue loads lazily in the browser; the server always has it
    const VR = VRules || (typeof VampireRules !== 'undefined' ? VampireRules : null);
    if (opts.creation && v.mode !== 'free' && VR && (typeof V20 !== 'undefined' || typeof module !== 'undefined')) {
      try {
        const left = VR.creation(v.snapshot || v).freebies.left;
        if (left < 0) out.errors.push({ code: 'vampire_freebies', field: 'vampire', step: 4, message: `${-left} freebie point${left === -1 ? '' : 's'} over the 15 (and what Flaws give back)` });
      } catch { /* an unreadable sheet is the sanitiser's problem */ }
    }
    return out;
  }

  function validate(char, rules, opts) {
    const c = char || {}, r = obj(rules), o = opts || {};
    const out = { errors: [], warnings: [] };
    if (c.character_type === 'vampire') return vampireChecks(c, r, out, o);
    // A kind the rules don't cover (an NPC stat block) is never checked
    if (Kinds && !Kinds.ruled(c.character_type)) return out;
    // Free Build is exempt from the budgets and the caps — that is the mode —
    // but not from the Chronicle's own admission rules. Those run either way.
    const freeBuild = c.build_mode === 'free';
    factionChecks(c, r, out);
    freeBuildChecks(c, r, out);
    if (o.creation && !freeBuild) capChecks(c, r, out);
    prismChecks(c, r, out);
    sorcererChecks(c, r, out, o);
    nephandiChecks(c, r, out, o);
    return out;
  }

  return { validate,
    freeBuildChecks: (c, r) => { const out = { errors: [], warnings: [] }; freeBuildChecks(c, obj(r), out); return out; },
    prismChecks: (c, r) => { const out = { errors: [], warnings: [] }; prismChecks(c, obj(r), out); return out; },
    sorcererChecks: (c, r, o) => { const out = { errors: [], warnings: [] }; sorcererChecks(c, obj(r), out, o || {}); return out; },
    nephandiChecks: (c, r, o) => { const out = { errors: [], warnings: [] }; nephandiChecks(c, obj(r), out, o || {}); return out; },
    vampireChecks: (c, r, o) => vampireChecks(c || {}, obj(r), { errors: [], warnings: [] }, o || {}),
    normalizeAllowedFactions };
});
