// Backgrounds on the Web (BACKGROUNDS-WEB-PLAN): which Backgrounds bring
// people, groups or places into a setting, and what each one makes. Shared by
// the server (requests are checked against it) and the client (the forms).
(function () {
  // shape: person = one NPC; group = a small faction with stub members;
  // place = a location; feature = kept at one of the character's places
  const BACKGROUNDS = {
    allies:           { shape: 'person', label: 'Allies',            who: 'an ally',      hint: 'a beat cop who owes you, a fixer at the docks' },
    contacts:         { shape: 'person', label: 'Contacts',          who: 'a contact',    hint: 'a hospital clerk, a bartender who hears everything' },
    guide:            { shape: 'person', label: 'Guide',             who: 'your guide',   hint: 'a spirit who walks between worlds with you' },
    mentor:           { shape: 'person', label: 'Mentor',            who: 'your mentor',  hint: 'the master who Awakened you' },
    familiar:         { shape: 'person', label: 'Familiar / Companion', who: 'your familiar', hint: 'a cat that is not entirely a cat' },
    patron:           { shape: 'person', label: 'Patron',            who: 'your patron',  hint: 'someone powerful who favours you, for reasons of their own' },
    cult:             { shape: 'group',  label: 'Cult',      member: 'Cultist',  sizes: [5, 10, 15, 20, 26], hint: 'the Order of the Silver Key' },
    spies:            { shape: 'group',  label: 'Spies',     member: 'Spy',      sizes: [2, 5, 8, 12, 20, 40, 100, 200, 500, 1000], hint: 'your eyes in City Hall' },
    retainers:        { shape: 'group',  label: 'Retainers', member: 'Retainer', perDot: 1, hint: 'your household' },
    backup:           { shape: 'group',  label: 'Backup',    member: 'Agent',    perDot: 2, hint: 'your assigned field team' },
    sanctum:          { shape: 'place',  label: 'Sanctum / Laboratory', kind: 'Sanctum', hint: 'the loft above the bookshop' },
    chantry:          { shape: 'place',  label: 'Chantry / Construct',  kind: 'Chantry', hint: 'the old observatory' },
    baseOfOperations: { shape: 'place',  label: 'Base of Operations',   kind: 'Base of Operations', hint: 'a warehouse by the rail yard' },
    demesne:          { shape: 'place',  label: 'Demesne',              kind: 'Demesne', hint: 'the garden in your dreams' },
    node:             { shape: 'place',  label: 'Node',                 kind: 'Node', hint: 'the spring under the old oak' },
    library:          { shape: 'feature', label: 'Library' },
    armory:           { shape: 'feature', label: 'Armory' },
  };
  // Groups get at most this many named stubs; the rest are counted in the notes
  const MAX_STUBS = 12;
  const MODES = ['off', 'requests', 'auto'];
  const MODE_LABELS = { off: 'Off', requests: 'Requests (I approve each one)', auto: 'Automatic (added at once; I am told)' };

  const def = bg => BACKGROUNDS[bg] || null;
  // How many members a group Background of this many dots holds
  function groupSize(bg, dots) {
    const d = def(bg); if (!d || d.shape !== 'group') return 0;
    dots = Math.max(1, Math.min(10, Number(dots) || 1));
    return d.perDot ? d.perDot * dots : d.sizes[Math.min(d.sizes.length, dots) - 1];
  }
  const stubCount = (bg, dots) => Math.min(MAX_STUBS, groupSize(bg, dots));
  // A chronicle's setting for this: absent means Requests
  const mode = rules => (rules && MODES.includes(rules.bgWeb) ? rules.bgWeb : 'requests');

  const api = { BACKGROUNDS, MAX_STUBS, MODES, MODE_LABELS, def, groupSize, stubCount, mode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.BgWeb = api;
})();
