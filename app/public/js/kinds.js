/* ═══════════════════════════════════════════════════════════════════════════
   KINDS — the kinds of character the site can build, in one place
   (NPC-VAMPIRE-PLAN-2026-12-14, phase 1). Shared by the browser and the
   server, the same way build-xp.js is.

   Two vocabularies live here:
   - a character's `character_type`, stored on the row: awakened, mortal,
     sorcerer, vampire (werewolf and the other lines will join), plus statblock;
   - a creation PATH, which is what New Character and the NPC dialogs offer.
     Most paths are a type; 'nephandi' is an awakened character whose
     affiliation is Nephandi (see server/nephandi.js).

   Code asks this table what a kind HAS (`has(type, 'spheres')`) rather than
   listing the kinds that don't, so a new kind isn't treated as a mage just
   because nobody thought to exclude it.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.Kinds = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Character types ────────────────────────────────────────────────────────
  // label      what to call one, in a list
  // article    "Creating an Awakened mage"
  // hint       the traits that set it apart, for pickers
  // steps      the Creator's step list (Creator[steps])
  // ref        the book pages the guided creator follows
  // webLine    the Web/setting line its Background places belong to
  // traits     what it has: spheres, arete, resonance, quintessence (mage
  //            magick), faction (Traditions/Conventions), prism (Prism of
  //            Focus), numina, virtues, humanity
  // npcOnly    made only as an NPC, never offered in New Character
  // rules      false: the Mage creation rules engine leaves it alone
  // editor     its sheet and Free Build are its own page (not the Sheet or Free
  //            Edit); guided creation is the Creator's, like every kind with steps
  const TYPES = {
    awakened: {
      label: 'Awakened', article: 'an Awakened mage', hint: 'Spheres, Arete, Resonance',
      steps: 'STEPS_AWAKENED', ref: 'M20 p. 254–260', webLine: 'mage',
      traits: ['spheres', 'arete', 'resonance', 'quintessence', 'faction', 'prism'],
    },
    mortal: {
      label: 'Mortal', article: 'a Mortal', hint: 'Virtues, Humanity, Numina',
      steps: 'STEPS_MORTAL', ref: 'Hunters Hunted II p. 35', webLine: 'mortal',
      traits: ['virtues', 'humanity', 'numina'],
    },
    sorcerer: {
      label: 'Sorcerer', article: 'a Sorcerer', hint: 'Linear Paths and rituals',
      steps: 'STEPS_SORCERER', ref: 'M20 Sorcerer p. 103–105', webLine: 'mage',
      traits: ['numina', 'paths'],
    },
    // An NPC in the books' own stat-block format (Gods & Monsters, M20
    // Appendix I): see server/statblock.js and js/npc-ui.js
    statblock: {
      label: 'Stat block', article: 'an NPC stat block', hint: 'Any creature, in the books’ stat-block format',
      steps: null, ref: 'M20 Gods & Monsters · M20 pp. 618–641', webLine: 'mortal',
      traits: [], npcOnly: true, rules: false,
    },
    // A V20 vampire: its traits are in the `vampire` column (server/vampire.js,
    // js/vampire-rules.js, js/vampire-ui.js). NPCs only until phase 5.
    vampire: {
      label: 'Vampire', article: 'a Vampire', hint: 'Clan, Disciplines, blood and the Beast',
      steps: 'STEPS_VAMPIRE', ref: 'V20 pp. 79–86', webLine: 'vampire',
      traits: ['blood', 'disciplines'], rules: false, editor: 'vampire',
    },
  };
  const DEFAULT_TYPE = 'awakened';

  // ── Creation paths (New Character, NPC dialogs) ────────────────────────────
  // type       the character_type it makes
  // seed       fields it starts with
  // gate       a content acknowledgement to ask for first
  // allowed    whether a chronicle's rules let players make one
  // ref        overrides the type's book pages
  const PATHS = {
    awakened: { type: 'awakened' },
    nephandi: {
      type: 'awakened', seed: { affiliation: 'Nephandi' },
      label: 'The Fallen', article: 'one of the Fallen', hint: 'An Awakened Nephandus',
      gate: 'nephandi', ref: 'M20 p. 254–260 · Book of the Fallen pp. 55–60, 115–150',
      allowed: rules => rules?.nephandi?.allowNephandi !== false,
    },
    mortal:   { type: 'mortal' },
    sorcerer: { type: 'sorcerer', allowed: rules => rules?.sorcerer?.allowSorcerers !== false },
    // Off unless the chronicle's Storyteller turns it on
    vampire:  { type: 'vampire', allowed: rules => rules?.vampire?.allowVampires === true },
  };
  // The order pickers list them in
  const PATH_ORDER = ['awakened', 'nephandi', 'mortal', 'sorcerer', 'vampire'];

  function isType(t) { return Object.prototype.hasOwnProperty.call(TYPES, t); }
  // A stored type, or the default for rows from before character_type existed
  function typeOf(t) { return isType(t) ? t : DEFAULT_TYPE; }
  function type(t) { return Object.assign({ id: typeOf(t) }, TYPES[typeOf(t)]); }
  function has(t, trait) { return TYPES[typeOf(t)].traits.indexOf(trait) >= 0; }
  function npcOnly(t) { return !!TYPES[typeOf(t)].npcOnly; }
  // Whether the creation rules apply at all
  function ruled(t) { return TYPES[typeOf(t)].rules !== false; }
  // Built in its own editor ('vampire'), or null for the Creator and Free Edit
  function editor(t) { return TYPES[typeOf(t)].editor || null; }

  function isPath(p) { return Object.prototype.hasOwnProperty.call(PATHS, p); }
  // A path with its type's fields filled in where it doesn't override them
  function path(p) {
    if (!isPath(p)) return null;
    const own = PATHS[p], base = TYPES[own.type];
    return {
      id: p, type: own.type, seed: own.seed || {}, gate: own.gate || null,
      label: own.label || base.label, article: own.article || base.article,
      hint: own.hint || base.hint, ref: own.ref || base.ref, editor: base.editor || null,
    };
  }
  // Every path; { sheet: true } just those built in the Creator or Free Edit
  function paths(opts) { const all = PATH_ORDER.map(path); return opts && opts.sheet ? all.filter(p => !p.editor) : all; }
  // Whether a chronicle's rules let a player make one (Storytellers' NPCs aren't asked)
  function allowed(p, rules) {
    if (!isPath(p)) return false;
    const f = PATHS[p].allowed;
    return !rules || !f || f(rules);
  }

  return {
    TYPES: Object.keys(TYPES), DEFAULT_TYPE: DEFAULT_TYPE,
    isType: isType, typeOf: typeOf, type: type, has: has, npcOnly: npcOnly, ruled: ruled, editor: editor,
    isPath: isPath, path: path, paths: paths, allowed: allowed,
  };
});
