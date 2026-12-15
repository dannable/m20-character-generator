// The baseline encyclopedia (WORLDS-PLAN-2026-12-07, phase 2): every trait,
// ability, Background, Sphere, merit and flaw, rote, wonder, faction and the
// rest, built once from the data the site already has, with tags and book
// references.
//
// An entry:
//   { id: 'background:avatar', type, title, line, group, tags: [..],
//     summary, text, stats: [[label, value]], levels: [{ label, text }],
//     refs: [{ book, page }], related: [ids], sphere_req? }
//
// `summary` and `text` are the site's own words and are shown to everyone.
// Book text, imported on the server by tools/import-book-text.js into
// DATA_DIR/book-text.json, is added by the API for Awakened and admin
// accounts only (see routes/codex.js). The repository is public: book text
// never goes into it.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const FactionRules = require('./faction-rules');
const WonderCodex = require('./wonder-codex');
const PrismCodex = require('./prism-codex');

const PUBLIC = path.join(__dirname, '..', 'public');

// Books the references point at. `file` is the name of its text in
// sources-txt/ (for the importer), when we have it.
const BOOKS = {
  M20:   { title: 'Mage: The Ascension 20th Anniversary Edition', file: 'Mage 20th Anniversary Edition' },
  BotF:  { title: 'M20 Book of the Fallen', file: 'M20 Book of the Fallen' },
  BoS:   { title: 'M20 Book of Secrets', file: 'M20 Book of Secrets' },
  TR:    { title: 'M20 Technocracy Reloaded', file: 'M20 Technocracy Reloaded' },
  PoF:   { title: 'Prism of Focus' },
  Sorc:  { title: 'M20 Sorcerer' },
  HH2:   { title: 'V20 The Hunters Hunted II', file: 'V20 - The Hunters Hunted II' },
  V20:   { title: 'Vampire: The Masquerade 20th Anniversary Edition', file: 'V20 - Core Rulebook' },
  LotC:  { title: 'V20 Lore of the Clans', file: 'V20 - Lore of the Clans' },
  LotB:  { title: 'V20 Lore of the Bloodlines', file: 'V20 - Lore of the Bloodlines' },
  AU:    { title: 'V20 Anarchs Unbound', file: 'V20 - Anarchs Unbound' },
  OPP:   { title: 'V20 Of Predators and Prey', file: 'V20 - of Predators and Prey' },
  W20:   { title: 'Werewolf: The Apocalypse 20th Anniversary Edition', file: 'W20 - Core Rulebook' },
  BotW:  { title: 'W20 Book of the Wyrm', file: 'W20 - Book of the Wyrm' },
  RAW:   { title: 'W20 Rage Across the World', file: 'W20 - Rage Across the World' },
  PEIH:  { title: 'W20 Pentex Employee Indoctrination Handbook', file: 'W20 - Pentex Employee Indoctrination Handbook' },
  Wr20:  { title: 'Wraith: The Oblivion 20th Anniversary Edition', file: 'Wr20 - Corebook - Rules' },
  C20:   { title: 'Changeling: The Dreaming 20th Anniversary Edition', file: 'Changeling the Dreaming 20th Anniversary' },
  C20PG: { title: 'C20 Players Guide', file: 'Changeling the Dreaming 20th Anniversary Players Guide' },
  BoFh:  { title: 'C20 Book of Freeholds', file: 'Changeling the Dreaming 20th Anniversary - Book of Freeholds' },
};
// How the setting templates abbreviate them
const TEMPLATE_BOOK = {
  'M20': 'M20', 'BotF': 'BotF', 'TR': 'TR', 'HH2': 'HH2', 'V20': 'V20', 'LotC': 'LotC', 'LotB': 'LotB',
  'Anarchs Unbound': 'AU', 'Of Predators and Prey': 'OPP', 'W20': 'W20', 'Book of the Wyrm': 'BotW', 'RAW': 'RAW',
  'Wr20': 'Wr20', 'C20': 'C20', 'C20 PG': 'C20PG', 'BoF': 'BoFh', 'PEIH': 'PEIH', 'M20 Sorcerer': 'Sorc',
};

// What each type is called, plural, and its group in the facet list
const TYPES = {
  attribute:   { label: 'Attribute', plural: 'Attributes', group: 'Traits' },
  ability:     { label: 'Ability', plural: 'Abilities', group: 'Traits' },
  background:  { label: 'Background', plural: 'Backgrounds', group: 'Traits' },
  sphere:      { label: 'Sphere', plural: 'Spheres', group: 'Magick' },
  virtue:      { label: 'Virtue', plural: 'Virtues', group: 'Traits' },
  merit:       { label: 'Merit', plural: 'Merits', group: 'Merits & Flaws' },
  flaw:        { label: 'Flaw', plural: 'Flaws', group: 'Merits & Flaws' },
  archetype:   { label: 'Archetype', plural: 'Archetypes', group: 'Character' },
  essence:     { label: 'Essence', plural: 'Essences', group: 'Character' },
  faction:     { label: 'Faction', plural: 'Factions', group: 'Factions' },
  rule:        { label: 'Faction rule', plural: 'Faction rules', group: 'Factions' },
  paradigm:    { label: 'Paradigm', plural: 'Paradigms', group: 'Magick' },
  practice:    { label: 'Practice', plural: 'Practices', group: 'Magick' },
  instrument:  { label: 'Instrument', plural: 'Instruments', group: 'Magick' },
  tenet:       { label: 'Tenet', plural: 'Tenets', group: 'Magick' },
  specialty:   { label: 'Practice specialty', plural: 'Practice specialties', group: 'Magick' },
  focus:       { label: 'Focus rule', plural: 'Focus rules', group: 'Magick' },
  rote:        { label: 'Rote', plural: 'Rotes', group: 'Magick' },
  wonder:      { label: 'Wonder', plural: 'Wonders', group: 'Magick' },
  crafting:    { label: 'Wonder rule', plural: 'Wonder rules', group: 'Magick' },
  numina:      { label: 'Numina', plural: 'Numina', group: 'Sorcery' },
  path:        { label: 'Path', plural: 'Paths', group: 'Sorcery' },
  phenomenon:  { label: 'Psychic Phenomenon', plural: 'Psychic Phenomena', group: 'Sorcery' },
  artifact:    { label: 'Artifact', plural: 'Artifacts', group: 'Sorcery' },
  qlipha:      { label: 'Qlipha', plural: 'Qlippoth', group: 'The Fallen' },
  clan:        { label: 'Clan', plural: 'Clans and bloodlines', group: 'Kindred' },
  discipline:  { label: 'Discipline', plural: 'Disciplines', group: 'Kindred' },
  bloodpath:   { label: 'Blood magic path', plural: 'Blood magic paths', group: 'Kindred' },
  ritual:      { label: 'Ritual', plural: 'Rituals', group: 'Kindred' },
  morality:    { label: 'Path of Enlightenment', plural: 'Humanity and the Paths', group: 'Kindred' },
  sect:        { label: 'Sect', plural: 'Sects', group: 'Kindred' },
  title:       { label: 'Title', plural: 'Titles', group: 'Kindred' },
  derangement: { label: 'Derangement', plural: 'Derangements', group: 'Character' },
  term:        { label: 'Term', plural: 'Terms', group: 'Lore' },
  heresy:      { label: 'Heresy', plural: 'Heresies', group: 'The Fallen' },
  origin:      { label: 'Origin', plural: 'Origins', group: 'The Fallen' },
  pact:        { label: 'Pact level', plural: 'Pact levels', group: 'The Fallen' },
  article:     { label: 'Article', plural: 'Articles', group: 'Lore' },
  event:       { label: 'Event', plural: 'Events', group: 'Lore' },
  person:      { label: 'Person', plural: 'People', group: 'Lore' },
  place:       { label: 'Place', plural: 'Places', group: 'Lore' },
};

const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'x';
const tag = (k, v) => `${k}:${slug(v)}`;
const j = v => (Array.isArray(v) ? v.map(x => (typeof x === 'object' ? (x.name || JSON.stringify(x)) : x)).join(', ') : (v == null ? '' : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join('; ') : String(v)));
const clean = v => (v == null ? '' : String(v).trim());
const DOTS = ['•', '••', '•••', '••••', '•••••', '••••••', '•••••••', '••••••••', '•••••••••', '••••••••••'];

// Load the browser data files (they declare globals)
function loadBrowserData() {
  const ctx = {}; vm.createContext(ctx);
  for (const [f, g] of [['data.js', 'M20'], ['data-prism.js', 'PRISM'], ['data-sorcerer.js', 'SORCERER'], ['data-fallen.js', 'FALLEN'], ['data-vampire.js', 'V20']]) {
    vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'js', f), 'utf8') + `;this.${g} = ${g};`, ctx, { filename: f });
  }
  return ctx;
}
const readJSON = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));

// "M20 p. 152", 152, "HH II p. 72" → refs
function pageRef(book, page) {
  if (page == null || page === '') return [];
  if (typeof page === 'number') return [{ book, page }];
  const m = String(page).match(/(\d+)(?:\s*[-–]\s*(\d+))?/);
  return m ? [{ book, page: +m[1], ...(m[2] ? { to: +m[2] } : {}) }] : [];
}
// "BotF pp. 55-56; TR p. 49" → refs
function templateRefs(s) {
  return String(s || '').split(/;\s*/).map(part => {
    const m = part.match(/^(.*?)\s*pp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
    if (!m) return null;
    const book = TEMPLATE_BOOK[m[1].replace(/\s*Appendix.*$/, '').trim()] || null;
    return book ? { book, page: +m[2], ...(m[3] ? { to: +m[3] } : {}) } : null;
  }).filter(Boolean);
}

function build() {
  const { M20, PRISM, SORCERER, FALLEN, V20 } = loadBrowserData();
  const out = [];
  const ids = new Set();
  const add = (e) => {
    let id = `${e.type}:${slug(e.key || e.title)}`;
    for (let n = 2; ids.has(id); n++) id = `${e.type}:${slug(e.key || e.title)}-${n}`;
    ids.add(id);
    const t = new Set([`type:${e.type}`, ...(e.line ? [tag('line', e.line)] : []), ...(e.tags || [])]);
    (e.refs || []).forEach(r => t.add(tag('book', r.book)));
    const entry = {
      id, src: e.key || null, type: e.type, title: clean(e.title), line: e.line || null, group: e.group || null,
      tags: [...t], summary: clean(e.summary), text: clean(e.text),
      stats: (e.stats || []).filter(s => s && clean(s[1]) !== ''),
      levels: (e.levels || []).filter(l => l && clean(l.text)),
      refs: e.refs || [], related: [],
    };
    if (e.aka?.length) entry.aka = e.aka;
    if (e.sphere_req) entry.sphere_req = e.sphere_req;
    if (e.rel) entry._rel = e.rel;
    out.push(entry);
    return entry;
  };
  const lvl = (arr, labelFn = i => DOTS[i]) => (arr || []).map((t, i) => ({ label: labelFn(i), text: t }));

  // ── Attributes ──
  for (const [cat, list] of Object.entries(M20.ATTRIBUTES || {})) {
    for (const a of list) add({ type: 'attribute', key: a.id, title: a.name, line: 'all', group: cat[0].toUpperCase() + cat.slice(1),
      tags: [tag('category', cat)], summary: a.description, refs: pageRef('M20', a.page),
      stats: [['Specialties', j(a.specialties)]], levels: lvl(a.levels) });
  }
  // ── Abilities ──
  for (const [kind, list, secondary] of [['talent', M20.TALENTS], ['skill', M20.SKILLS], ['knowledge', M20.KNOWLEDGES],
    ['talent', M20.SECONDARY_TALENTS, true], ['skill', M20.SECONDARY_SKILLS, true], ['knowledge', M20.SECONDARY_KNOWLEDGES, true]]) {
    for (const a of list || []) add({ type: 'ability', key: a.id, title: a.name, line: 'all',
      group: (secondary ? 'Secondary ' : '') + kind[0].toUpperCase() + kind.slice(1) + 's',
      tags: [tag('category', kind), ...(secondary ? ['secondary'] : [])], summary: a.description, refs: pageRef('M20', a.page),
      stats: [['Specialties', j(a.specialties)]], levels: lvl(a.levels) });
  }
  // ── Backgrounds ──
  for (const b of M20.BACKGROUNDS || []) add({ type: 'background', key: b.id, title: b.name, line: 'mage', summary: b.description,
    refs: pageRef('M20', b.page), stats: [['Maximum', b.max]], levels: lvl(b.levels),
    tags: (M20.BACKGROUNDS_MORTAL_IDS || []).includes(b.id) ? ['mortal-ok'] : [] });
  // ── Spheres ──
  for (const s of M20.SPHERES || []) add({ type: 'sphere', key: s.id, title: s.name, line: 'mage', summary: s.description,
    aka: s.altName ? [s.altName.replace(/\s*\(.*\)$/, '')] : [], refs: pageRef('M20', s.page), tags: [tag('sphere', s.id)],
    stats: [['Also called', s.altName], ['Specialties', j(s.specialties)]],
    levels: (s.ranks || []).map(r => ({ label: `${DOTS[r.rank - 1]} ${r.name}`, text: r.description })) });
  // ── Virtues ──
  for (const v of M20.VIRTUES || []) add({ type: 'virtue', key: v.id, title: v.name, line: 'mortal', summary: v.description });
  // ── Merits and flaws ──
  for (const [type, list, book, extra] of [['merit', M20.MERITS, 'M20'], ['flaw', M20.FLAWS, 'M20'],
    ['merit', FALLEN.MERITS, 'BotF', ['nephandi']], ['flaw', FALLEN.FLAWS, 'BotF', ['nephandi']], ['merit', FALLEN.INVESTMENTS, 'BotF', ['nephandi', 'investment']]]) {
    for (const m of list || []) add({ type, key: m.id, title: m.name, line: 'mage', group: m.category,
      tags: [tag('category', m.category), tag('cost', m.cost), ...(extra || [])], summary: m.description,
      refs: pageRef(book, m.page), stats: [['Cost', m.cost], ['Category', m.category]] });
  }
  for (const m of SORCERER.MERITS_FLAWS || []) add({ type: m.kind === 'flaw' ? 'flaw' : 'merit', key: `sorc-${m.id}`, title: m.name,
    line: 'sorcerer', tags: ['sorcerer', tag('cost', m.cost)], text: m.text, refs: pageRef('Sorc', m.page), stats: [['Cost', m.cost]] });
  // ── Character ──
  for (const a of M20.ARCHETYPES || []) add({ type: 'archetype', title: a.name, line: 'all', summary: a.description,
    refs: pageRef('M20', a.page), stats: [['Regain Willpower', a.willpower]] });
  for (const e of M20.ESSENCES || []) add({ type: 'essence', title: e.name, line: 'mage', summary: e.description, refs: pageRef('M20', e.page) });
  for (const e of FALLEN.ESSENCES || []) add({ type: 'essence', key: `fallen-${e.id}`, title: e.name, line: 'mage', tags: ['nephandi'],
    summary: e.description, refs: pageRef('BotF', e.page), stats: [['Corrupts', e.m20Essence]] });
  // ── Mage factions from the core book ──
  for (const [list, kind, grp] of [[M20.TRADITIONS, 'tradition', 'Council of Nine Mystic Traditions'], [M20.TECHNOCRACY, 'convention', 'Technocratic Union'], [M20.DISPARATES, 'disparate', 'Disparate Alliance']]) {
    for (const f of list || []) add({ type: 'faction', key: `m20-${f.name}`, title: f.name, line: 'mage', group: grp,
      tags: [tag('kind', kind)].concat((f.affinitySpheres || []).map(s => tag('affinity', s))),
      summary: f.description, refs: pageRef('M20', f.page),
      stats: [['Affinity Spheres', j(f.affinitySpheres)], ['Paradigm', f.paradigm]] });
  }
  for (const s of FALLEN.SECTS || []) add({ type: 'faction', key: `fallen-${s.id}`, title: s.name, line: 'mage', group: s.group,
    tags: ['nephandi', tag('kind', 'sect')], summary: s.subtitle, text: s.description, refs: pageRef('BotF', s.page) });
  // ── Magick ──
  for (const p of M20.PARADIGMS || []) add({ type: 'paradigm', key: p.id, title: p.name, line: 'mage', summary: p.desc, refs: pageRef('M20', p.page) });
  for (const p of FALLEN.PARADIGMS || []) add({ type: 'paradigm', key: `fallen-${p.id}`, title: p.name, line: 'mage', tags: ['nephandi'], summary: p.description, refs: pageRef('BotF', p.page) });
  for (const p of M20.PRACTICES || []) add({ type: 'practice', key: p.id, title: p.name, line: 'mage', summary: p.desc, refs: pageRef('M20', p.page),
    stats: [['Abilities', j(p.abilities)], ['Instruments', j(p.instruments)]],
    rel: (p.paradigms || []).map(id => `paradigm:${slug(id)}`) });
  for (const p of FALLEN.PRACTICES || []) add({ type: 'practice', key: `fallen-${p.id}`, title: p.name, line: 'mage', tags: ['nephandi'], summary: p.description, refs: pageRef('BotF', p.page) });
  // Tenets and Practices name each other, so each entry lists and links both ways
  const practiceId = id => `practice:${slug(`prism-${id}`)}`, tenetId = id => `tenet:${slug(id)}`, specId = id => `specialty:${slug(id)}`;
  const pName = id => PRISM.PRACTICES.find(p => p.id === id)?.name, tName = id => PRISM.TENETS.find(t => t.id === id)?.name;
  const tenetsWith = (k, id) => PRISM.TENETS.filter(t => t[k].includes(id));
  for (const p of PRISM.PRACTICES || []) add({ type: 'practice', key: `prism-${p.id}`, title: p.name, line: 'mage', tags: ['prism-of-focus'],
    text: p.desc, refs: [...pageRef('PoF', p.page), ...pageRef('M20', p.m20Page)],
    stats: [['Abilities', j(p.abilities)], ['Instruments', j(p.instruments)], ['Resonance', p.resonance], ['Benefit', p.benefit], ['Penalty', p.penalty],
      ['Favoured by', j(tenetsWith('associated', p.id).map(t => t.name))], ['Limited by', j(tenetsWith('limited', p.id).map(t => t.name))]],
    rel: ['focus:practice-ratings', ...PRISM.SPECIALTIES.filter(s => s.base === p.id).map(s => specId(s.id)), ...tenetsWith('associated', p.id).map(t => tenetId(t.id))] });
  for (const s of PRISM.SPECIALTIES || []) add({ type: 'specialty', key: s.id, title: s.name, line: 'mage', tags: ['prism-of-focus', ...(s.corrupted ? ['corrupted'] : [])],
    text: s.desc, refs: pageRef('PoF', s.page), stats: [['Practice', pName(s.base)], ['Faction', s.faction], ['Benefit', s.benefit], ['Price', s.price]],
    rel: [practiceId(s.base), s.corrupted ? 'focus:corrupted-practices' : 'focus:specialized-practices'] });
  for (const t of PRISM.TENETS || []) add({ type: 'tenet', key: t.id, title: t.name, line: 'mage', group: t.category, tags: ['prism-of-focus', tag('category', t.category)],
    text: t.desc, refs: pageRef('PoF', t.page),
    stats: [['Question', PRISM.TENET_CATEGORIES.find(c => c.id === t.category)?.question], ['Associated Practices', j(t.associated.map(pName))], ['Limited Practices', j(t.limited.map(pName))]],
    rel: ['focus:associated-and-limited', 'focus:tenets', ...t.associated.map(practiceId), ...t.limited.map(practiceId)] });
  for (const p of PRISM.PARADIGM_PRESETS || []) add({ type: 'paradigm', key: `prism-${p.id}`, title: p.name, line: 'mage', tags: ['prism-of-focus'], text: p.desc, refs: pageRef('PoF', p.page),
    stats: [...PRISM.TENET_CATEGORIES.filter(c => p.tenets[c.id]).map(c => [`${c.name} Tenet`, tName(p.tenets[c.id])]),
      ...[['Associated Practices', 'associated'], ['Limited Practices', 'limited']].map(([label, k]) => [label, j(PRISM.PRACTICES.filter(x => PRISM.association(p.tenets, x.id) === k).map(x => x.name))])],
    rel: ['focus:tenets', ...Object.values(p.tenets).map(tenetId)] });
  for (const i of M20.INSTRUMENTS || []) add({ type: 'instrument', title: i, line: 'mage' });
  for (const i of FALLEN.INSTRUMENTS || []) add({ type: 'instrument', key: `fallen-${i.id}`, title: i.name, line: 'mage', tags: ['nephandi'], summary: i.description, refs: pageRef('BotF', i.page) });
  // ── Sorcery ──
  for (const n of M20.NUMINA || []) add({ type: 'numina', key: n.id, title: n.name, line: 'sorcerer', group: n.class, tags: [tag('class', n.class)],
    summary: n.description, stats: [['System', n.system]], levels: lvl(n.levels),
    refs: /HH II/.test(String(n.page)) ? [] : pageRef('M20', n.page) });
  for (const p of SORCERER.PATHS || []) add({ type: 'path', key: p.id, title: p.name, line: 'sorcerer', tags: ['sorcerer'], text: p.description,
    stats: [['System', p.system]], levels: lvl(p.levels), refs: pageRef('Sorc', p.page) });
  for (const p of SORCERER.PHENOMENA || []) add({ type: 'phenomenon', key: p.id, title: p.name, line: 'sorcerer', tags: ['sorcerer'], text: p.description,
    stats: [['System', p.system]], levels: lvl(p.levels), refs: pageRef('Sorc', p.page) });
  for (const a of SORCERER.AFFILIATIONS || []) add({ type: 'faction', key: `sorc-${a.id}`, title: a.name, line: 'sorcerer', group: 'Sorcerer affiliations',
    tags: ['sorcerer', tag('kind', a.kind || 'affiliation')], text: a.description, refs: pageRef('Sorc', a.page),
    stats: [['Favoured Attributes', j(a.favoredAttributes)], ['Favoured Paths', j(a.favoredPaths)]] });
  for (const a of SORCERER.ARTIFACTS || []) add({ type: 'artifact', key: a.id, title: a.name, line: 'sorcerer', tags: ['sorcerer', tag('rating', a.rating)],
    text: a.text, refs: pageRef('Sorc', a.page), stats: [['Rating', a.rating]] });
  // ── The Fallen ──
  for (const o of FALLEN.ORIGINS || []) add({ type: 'origin', key: o.id, title: o.name, line: 'mage', tags: ['nephandi'], summary: o.summary, refs: pageRef('BotF', o.page) });
  for (const q of FALLEN.QLIPPOTH || []) add({ type: 'qlipha', key: q.id, title: q.name, line: 'mage', tags: ['nephandi'], summary: q.title, text: q.description,
    refs: pageRef('BotF', q.page), stats: [['Rank', q.rank]] });
  for (const h of FALLEN.HERESIES || []) add({ type: 'heresy', key: h.id, title: h.name, line: 'mage', tags: ['nephandi'], summary: h.description, refs: pageRef('BotF', h.page) });
  for (const p of FALLEN.PACT_LEVELS || []) add({ type: 'pact', key: `pact-${p.level}`, title: `${p.level}. ${p.name}`, line: 'mage', tags: ['nephandi'],
    summary: p.text, refs: pageRef('BotF', p.page), stats: [['Freebies', p.freebies]] });

  // ── Rotes (the seed the rotes table is built from) ──
  const rotes = readJSON(__dirname, 'rotes-seed.json');
  for (const r of rotes) {
    let mins = {}, parsed = [], sources = [];
    try { mins = JSON.parse(r.sphere_minimums || '{}'); } catch {}
    try { parsed = JSON.parse(r.spheres_parsed || '[]'); } catch {}
    try { sources = JSON.parse(String(r.sources || '[]').replace(/'/g, '"').replace(/\bNone\b/g, 'null')); } catch { sources = []; }
    const refs = sources.filter(s => s && s.book).map(s => ({ book: s.book, page: s.page || null }));
    if (!refs.length && r.source_book) refs.push({ book: r.source_book, page: +r.page || null });
    add({ type: 'rote', key: r.seed_key || r.name, title: r.name, line: 'mage', group: r.chapter,
      tags: [...Object.keys(mins).map(s => tag('sphere', s)), ...(r.faction ? [tag('faction', r.faction)] : []), ...(r.chapter ? [tag('chapter', r.chapter)] : [])],
      text: r.description, refs,
      stats: [['Spheres', r.spheres_raw], ['Faction', r.faction], ['Chapter', r.chapter]],
      sphere_req: parsed });
  }
  // ── Wonders ──
  const wonders = readJSON(PUBLIC, 'data', 'wonders.json');
  for (const w of wonders) add({ type: 'wonder', title: w.name, line: 'mage', group: w.type && w.type !== 'Unknown' ? w.type : null,
    tags: [...(w.type && w.type !== 'Unknown' ? [tag('kind', w.type)] : []), ...(w.background_cost ? [tag('rating', w.background_cost)] : [])],
    text: w.description, refs: w.source_book ? [{ book: w.source_book, page: w.source_page || null }] : [],
    stats: [['Background cost', w.background_cost], ['Arete', w.arete], ['Quintessence', w.quintessence], ['Gnosis', w.gnosis], ['Note', w.note]] });
  // ── Sourcebook factions of every line ──
  const tpl = readJSON(PUBLIC, 'data', 'setting-templates.json');
  const facIds = new Map();
  for (const f of tpl.factions) {
    const e = add({ type: 'faction', key: `tpl-${f.id}`, title: f.name, line: f.line, group: f.kind,
      tags: [tag('kind', f.kind), ...(f.parent ? [] : ['top-level'])], summary: f.summary,
      stats: [['Locally', f.local_presence], ['Leaders', (f.leader_titles || []).join(', ')], ['Roles', j(f.roles)]],
      refs: templateRefs(f.page) });
    facIds.set(f.id, e);
    e._tpl = f;
  }
  for (const e of facIds.values()) {
    const f = e._tpl; delete e._tpl;
    const rel = [];
    if (f.parent && facIds.has(f.parent)) { rel.push(facIds.get(f.parent).id); e.stats.unshift(['Part of', facIds.get(f.parent).title]); }
    for (const k of [...(f.allies || []), ...(f.enemies || [])]) if (facIds.has(k)) rel.push(facIds.get(k).id);
    for (const c of tpl.factions.filter(x => x.parent === f.id)) rel.push(facIds.get(c.id).id);
    e._rel = rel;
  }

  addVampire(V20, add, out, lvl, facIds);
  // ── How the setting's factions are rated and act (server/faction-rules.js) ──
  for (const e of FactionRules.entries()) add(e);
  // ── How Wonders are priced and made (server/wonder-codex.js) ──
  for (const e of WonderCodex.entries()) add(e);
  // ── How Prism of Focus works (server/prism-codex.js) ──
  for (const e of PrismCodex.entries()) add(e);

  // ── Related: explicit links, then same-type neighbours sharing a tag ──
  const byId = new Map(out.map(e => [e.id, e]));
  for (const e of out) {
    const rel = (e._rel || []).filter(id => byId.has(id) && id !== e.id);
    delete e._rel;
    e.related = [...new Set(rel)].slice(0, 30);
  }
  // Rotes name Spheres; Spheres list nothing back (too many), but rotes link to their Spheres
  for (const e of out.filter(x => x.type === 'rote')) {
    for (const t of e.tags.filter(t => t.startsWith('sphere:'))) {
      const s = byId.get(`sphere:${t.slice(7)}`); if (s && !e.related.includes(s.id)) e.related.push(s.id);
    }
  }
  return out;
}

// ── Vampire: The Masquerade 20th Anniversary (js/data-vampire.js) ──
// Traits the lines share (Abilities, Archetypes, Virtues) gain a V20 reference
// on the existing entry; the rest are entries of their own on the vampire line.
function addVampire(V20, add, out, lvl, facIds) {
  if (!V20) return;
  const V = 'vampire';
  const ref = p => pageRef('V20', p);
  const byTitle = (type, title) => out.find(e => e.type === type && slug(e.title) === slug(title));
  const alsoIn = (e, page) => { for (const r of ref(page)) if (!e.refs.some(x => x.book === r.book)) { e.refs.push(r); e.tags.push(tag('book', r.book)); } };
  const cap = s => String(s || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, x => x.toUpperCase());
  const discName = new Map((V20.DISCIPLINES || []).map(d => [d.id, d.name]));
  const clanName = new Map((V20.CLANS || []).map(c => [c.id, c.name]));
  const para = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n\n');

  for (const a of V20.ABILITIES || []) {
    const e = byTitle('ability', a.name);
    if (e) alsoIn(e, a.page);
    else add({ type: 'ability', key: `v20-${a.id}`, title: a.name, line: V, group: cap(a.category) + 's', tags: [tag('category', a.category)],
      summary: a.summary, refs: ref(a.page), stats: [['Specialties', j(a.specialties)], ['Possessed by', j(a.possessed_by)]] });
  }
  for (const a of V20.ARCHETYPES || []) {
    const e = byTitle('archetype', a.name);
    if (e) alsoIn(e, a.page);
    else add({ type: 'archetype', key: `v20-${a.id}`, title: a.name, line: V, summary: a.summary, refs: ref(a.page), stats: [['Regain Willpower', a.willpower_regain]] });
  }
  for (const v of V20.VIRTUES || []) {
    const e = byTitle('virtue', v.name);
    if (e) { alsoIn(e, v.page); if (e.line !== 'all') { e.tags = e.tags.map(t => t === tag('line', e.line) ? tag('line', 'all') : t); e.line = 'all'; } }
    else add({ type: 'virtue', key: `v20-${v.id}`, title: v.name, line: V, summary: v.summary, refs: ref(v.page),
      stats: [['Replaces', cap(v.replaces)]], levels: lvl(v.levels) });
  }
  for (const b of V20.BACKGROUNDS || []) add({ type: 'background', key: `v20-${b.id}`, title: b.name, line: V, summary: b.summary, refs: ref(b.page),
    tags: b.poolable ? ['poolable'] : [], stats: [['Can be pooled', b.poolable ? 'Yes' : '']],
    levels: (b.levels || []).map((l, i) => ({ label: DOTS[(l.dots || i + 1) - 1], text: l.description || l.text || '' })) });
  for (const m of V20.MERITS_FLAWS || []) add({ type: m.kind === 'flaw' ? 'flaw' : 'merit', key: `v20-${m.id}`, title: m.name, line: V, group: m.category,
    tags: [tag('category', m.category), tag('cost', m.cost)], summary: m.summary, refs: ref(m.page), stats: [['Cost', m.cost], ['Category', m.category]] });

  // Disciplines, each power a level
  const discIds = new Map();
  for (const d of V20.DISCIPLINES || []) {
    const e = add({ type: 'discipline', key: d.id, title: d.name, line: V, summary: d.summary, text: d.note, refs: ref(d.page),
      stats: [['Clans', j((d.clans || []).map(c => clanName.get(slug(c)) || cap(c)))]],
      levels: (d.levels || []).map(l => ({ label: `${l.level ? DOTS[Math.min(l.level, 10) - 1] + ' ' : ''}${l.name}`,
        text: [l.summary, l.system ? `System: ${l.system}` : ''].filter(Boolean).join(' ') })) });
    discIds.set(d.id, e);
  }
  // Clans, bloodlines and variants
  const KIND = { clan: 'Clans', caitiff: 'Clans', bloodline: 'Bloodlines', variant: 'Antitribu and variants' };
  const clanIds = new Map();
  for (const c of V20.CLANS || []) {
    const e = add({ type: 'clan', key: c.id, title: c.name, line: V, group: KIND[c.kind] || 'Clans', aka: c.nicknames || [],
      tags: [tag('kind', c.kind), ...(c.sects || []).map(s => tag('sect', s))],
      summary: c.summary,
      text: para([['Appearance', c.appearance], ['Haven', c.haven], ['Background', c.background], ['Character creation', c.creation], ['Organization', c.organization], ['Note', c.note]]),
      refs: ref(c.page),
      stats: [['Sects', j(c.sects)], ['Disciplines', j((c.disciplines || []).map(d => discName.get(d) || cap(d)))],
        ['Weakness', c.weakness?.summary], ['In play', c.weakness?.effect]],
      rel: (c.disciplines || []).filter(d => discIds.has(d)).map(d => discIds.get(d).id) });
    clanIds.set(c.id, e);
  }
  // Clan ↔ Discipline, clan ↔ its faction in the setting templates
  for (const [id, d] of discIds) {
    const src = (V20.DISCIPLINES.find(x => x.id === id).clans || []).map(c => clanIds.get(slug(c))).filter(Boolean);
    d._rel = [...(d._rel || []), ...src.map(c => c.id)];
  }
  const facs = [...(facIds?.values() || [])].filter(f => f.line === V);
  for (const c of clanIds.values()) {
    const f = facs.find(x => slug(x.title.replace(/\s*\(.*\)$/, '')) === slug(c.title) || slug(x.title).startsWith(slug(c.title) + '-'));
    if (f) { c._rel = [...(c._rel || []), f.id]; f._rel = [...(f._rel || []), c.id]; }
  }
  // Blood magic: Thaumaturgy, Necromancy, Assamite and Koldunic Sorcery
  for (const bm of V20.BLOOD_MAGIC || []) {
    const parent = discIds.get(bm.id);
    const kids = [];
    for (const p of bm.paths || []) kids.push(add({ type: 'bloodpath', key: `${bm.id}-${p.id}`, title: p.name, line: V, group: bm.name, tags: [tag('magic', bm.id)],
      summary: p.summary, refs: ref(p.page),
      levels: (p.levels || []).map(l => ({ label: `${l.level ? DOTS[Math.min(l.level, 10) - 1] + ' ' : ''}${l.name}`, text: [l.summary, l.system ? `System: ${l.system}` : ''].filter(Boolean).join(' ') })),
      rel: parent ? [parent.id] : [] }));
    for (const r of bm.rituals || []) kids.push(add({ type: 'ritual', key: `${bm.id}-${r.id}`, title: r.name, line: V, group: bm.name,
      tags: [tag('magic', bm.id), ...(r.level ? [tag('level', r.level)] : [])], summary: r.summary, refs: ref(r.page),
      stats: [['Level', r.level], ['System', r.system]], rel: parent ? [parent.id] : [] }));
    if (parent) {
      const rules = bm.rules || {};
      if (!parent.text) parent.text = clean(para([['How it works', rules.summary], ['The roll', rules.roll], ['Rituals', bm.note]]));
      parent._rel = [...(parent._rel || []), ...kids.filter(k => k.type === 'bloodpath').map(k => k.id)];
    }
  }
  // Humanity and the Paths of Enlightenment
  const VIRTUE = new Map((V20.VIRTUES || []).map(v => [slug(v.id), v.name]));
  const virtueName = id => VIRTUE.get(slug(id)) || (slug(id) === 'instincts' ? VIRTUE.get('instinct') : null) || cap(id);
  const H = V20.HUMANITY;
  if (H) add({ type: 'morality', key: 'humanity', title: H.name, line: V, summary: H.summary, refs: ref(H.page),
    stats: [['Virtues', j((H.virtues || []).map(virtueName))], ['Bearing', H.bearing ? `${H.bearing.name} (${H.bearing.affects})` : ''],
      ['Hierarchy of Sins', (H.hierarchy_of_sins || []).map(s => typeof s === 'object' ? `${s.rating ?? s.level}: ${s.sin || s.text}` : s).join(' · ')]],
    levels: (H.levels || []).map(l => ({ label: String(l.rating ?? ''), text: [l.label, l.summary || l.text].filter(Boolean).join(': ') })) });
  for (const p of V20.PATHS || []) add({ type: 'morality', key: p.id, title: p.name, line: V, aka: p.nickname ? [p.nickname] : [],
    summary: p.summary, text: p.note, refs: ref(p.page),
    stats: [['Followers', p.nickname], ['Virtues', j((p.virtues || []).map(virtueName))], ['Bearing', p.bearing ? `${p.bearing.name} (${p.bearing.affects})` : ''],
      ['Ethics', j(p.ethics)], ['Typical followers', p.typical_followers],
      ['Hierarchy of Sins', (p.hierarchy_of_sins || []).map(s => typeof s === 'object' ? `${s.rating ?? s.level}: ${s.sin || s.text}` : s).join(' · ')]] });
  // Sects, titles, derangements, terms and ages
  for (const s of V20.SECTS || []) {
    const e = add({ type: 'sect', key: s.id, title: s.name, line: V, aka: s.aka || [], summary: s.summary, text: s.note, refs: [...ref(s.page), ...(s.overview_page ? ref(s.overview_page) : [])],
      stats: [['Strongholds', j(s.strongholds)], ['Clans', j((s.member_clans || []).map(c => clanIds.get(c)?.title || cap(c)))]],
      rel: (s.member_clans || []).filter(c => clanIds.has(c)).map(c => clanIds.get(c).id) });
    const f = facs.find(x => slug(x.title).startsWith(slug(s.name.replace(/^The /, ''))) || slug(x.title).startsWith(slug(s.name)));
    if (f) { e._rel.push(f.id); f._rel = [...(f._rel || []), e.id]; }
  }
  for (const t of V20.TITLES || []) add({ type: 'title', key: t.id, title: t.name, line: V, group: t.sect ? cap(t.sect) : null, tags: t.sect ? [tag('sect', t.sect)] : [],
    summary: t.summary, refs: ref(t.page) });
  for (const d of V20.DERANGEMENTS || []) add({ type: 'derangement', key: `v20-${d.id}`, title: d.name, line: V, summary: d.summary, refs: ref(d.page) });
  for (const t of [...(V20.TERMS || []), ...(V20.AGES || [])]) add({ type: 'term', key: `v20-${t.id}`, title: t.name, line: V, summary: t.summary, refs: ref(t.page) });
}

let cache = null;
function entries() {
  if (!cache) {
    const list = build();
    const version = crypto.createHash('sha1').update(JSON.stringify(list)).digest('hex').slice(0, 12);
    cache = { list, byId: new Map(list.map(e => [e.id, e])), version };
  }
  return cache;
}

module.exports = { BOOKS, TYPES, entries, slug, build };
