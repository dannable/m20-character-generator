// Test for the baseline encyclopedia (WORLDS-PLAN-2026-12-07, phase 2): the
// entries built from the site's data, search with words, tags and facets, the
// "rotes this character can cast" filter, entries with related links, and
// book text shown only to Awakened and admin accounts. The book text here is
// a made-up placeholder; real book text never goes into the repository.
// Usage: node tools/codex-test.js <app dir>
const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-test-'));
process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const C = require(path.join(root, 'server/codex.js'));

// ── The entries ──
const { list, byId, version } = C.entries();
ok(list.length > 2500, `about 2,700 entries are built (${list.length})`);
ok(/^[0-9a-f]{12}$/.test(version), 'they carry a version');
ok(new Set(list.map(e => e.id)).size === list.length, 'every id is unique');
const need = { attribute: 9, ability: 90, background: 30, sphere: 9, merit: 100, flaw: 100, rote: 900, wonder: 400, faction: 400, archetype: 30 };
for (const [t, n] of Object.entries(need)) ok(list.filter(e => e.type === t).length >= n, `at least ${n} ${t} entries`);
const avatar = byId.get('background:avatar');
ok(avatar && avatar.refs[0]?.book === 'M20' && avatar.levels.length >= 5 && avatar.tags.includes('book:m20'), 'Avatar has its M20 page, its levels and a book tag');
const forces = byId.get('sphere:forces');
ok(forces && forces.levels.length === 5 && forces.tags.includes('sphere:forces'), 'Forces has its five ranks');
const akashic = list.find(e => e.type === 'faction' && e.title === 'Akashic Brotherhood' && e.tags.includes('kind:tradition'));
ok(akashic && akashic.tags.includes('affinity:mind'), 'Traditions are tagged with their affinity Spheres');
const clan = list.find(e => e.type === 'faction' && e.line === 'vampire' && e.related.length);
ok(!!clan, 'sourcebook factions link to their parents, allies and enemies');
ok(list.every(e => !('_rel' in e) && !('_tpl' in e)), 'no build scaffolding leaks into entries');
const rote = list.find(e => e.type === 'rote' && e.sphere_req?.length);
ok(rote && rote.related.some(id => id.startsWith('sphere:')), 'rotes link to their Spheres');

// The faction rules (server/faction-rules.js): every rated thing has its entry,
// its numbers are the turn engine's, and its links lead somewhere
const E = require(path.join(root, 'public/js/setting-engine.js'));
const rules = list.filter(e => e.type === 'rule');
const ruleIds = ['tier', 'stability', 'exposure', 'standing-with-the-pcs', 'relations', ...E.ASSETS, ...E.METHODS, ...Object.keys(E.KINDS).filter(k => k !== 'standard').map(k => k.replace('_', '-')),
  'goal-scope', 'dice-pool', 'difficulty', 'consequences', 'botch', 'complication', 'windfall', 'triumph', 'setback', 'schism', 'places', 'turns', 'downtime-actions'];
ok(ruleIds.every(k => byId.has('rule:' + k)), `every faction track, Asset, Method, goal kind and consequence has an entry (missing: ${ruleIds.filter(k => !byId.has('rule:' + k)).join(', ') || 'none'})`);
ok([...E.ASSETS, 'tier'].every(k => byId.get('rule:' + k).levels.length === 5) && E.METHODS.every(k => byId.get('rule:' + k).levels.length === 6), 'Assets and Tier say what each dot means, Methods from 0 to 5');
ok(rules.every(e => e.summary && e.text && e.related.length), 'each has a summary, an explanation and related entries');
const FR = require(path.join(root, 'server/faction-rules.js')).entries();
ok(FR.every(e => byId.has('rule:' + e.key) && e.rel.every(id => byId.has(id))), 'every related link leads to an entry');
const setUi = fs.readdirSync(path.join(root, 'public/js')).filter(f => f.startsWith('setting-')).map(f => fs.readFileSync(path.join(root, 'public/js', f), 'utf8')).join('\n');
const linked = [...setUi.matchAll(/_rule\('([a-z-]+)'/g)].map(m => m[1]);
ok(linked.length > 20 && linked.every(k => byId.has('rule:' + k)), `the setting screens link only to entries that exist (${linked.length} links)`);

// The Prism of Focus rules (server/prism-codex.js), and Tenets and Practices that name each other
const FC = require(path.join(root, 'server/prism-codex.js')).entries();
ok(FC.length >= 10 && FC.every(e => byId.has('focus:' + e.key) && e.summary && e.text && e.rel.length && e.rel.every(id => byId.has(id))), `the focus rules have entries, and their links lead somewhere (${FC.length})`);
const rational = byId.get('tenet:rational-universe');
ok(rational && rational.stats.some(([k, v]) => k === 'Associated Practices' && /Hypertech/.test(v)) && rational.stats.some(([k, v]) => k === 'Limited Practices' && v), 'a Tenet lists the Practices it favours and limits');
ok(list.filter(e => e.type === 'tenet').every(e => e.related.filter(id => id.startsWith('practice:')).length >= 5), 'and links to them');
const hyper = byId.get('practice:prism-hypertech');
ok(hyper && hyper.stats.some(([k, v]) => k === 'Favoured by' && /Rational Universe/.test(v)) && hyper.related.includes('specialty:' + list.find(e => e.type === 'specialty' && e.stats.some(([k, v]) => k === 'Practice' && v === 'Hypertech')).id.slice(10)), 'a Practice lists its Tenets and links its specialties');
const focusUi = ['prism-ui.js', 'rotes-ui.js'].map(f => fs.readFileSync(path.join(root, 'public/js', f), 'utf8')).join('\n');
const focusLinks = [...focusUi.matchAll(/(?:PrismUI|this)\.term\('([a-z-]+)'/g)].map(m => m[1]);
ok(focusLinks.length >= 2 && focusLinks.every(k => byId.has('focus:' + k)), `the focus screens link only to entries that exist (${focusLinks.length} links)`);

// Fake book text for one entry (a placeholder, not book text)
fs.writeFileSync(path.join(tmp, 'book-text.json'), JSON.stringify({ version: 1, entries: { 'background:avatar': { book: 'M20', page: 303, text: 'PLACEHOLDER TEXT FOR THE TEST.\n\nSecond paragraph.' },
  'merit:lucky': { book: 'BoS', page: 71, text: 'Lucky (3 pt. Merit)\n\nPLACEHOLDER BODY.' } } }));

const app = express();
let sess = { userId: 1, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/codex', require(path.join(root, 'server/routes/codex.js')));
const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const get = async u => { const r = await fetch(host + u); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    let r = await get('/api/codex/meta');
    ok(r.s === 200 && r.b.types.some(t => t.id === 'rote' && t.count > 900) && r.b.book_text === false, 'meta lists the types; a plain account cannot read book text');
    r = await get('/api/codex/search?q=avatar');
    ok(r.b.results[0]?.title.startsWith('Avatar'), 'a title match comes first');
    r = await get('/api/codex/search?type=merit&limit=5');
    ok(r.b.total > 100 && r.b.results.length === 5 && r.b.results.every(x => x.type === 'merit'), 'type narrows and limit pages');
    ok(r.b.facets.type.flaw > 100, 'the type facet still counts the other types');
    r = await get('/api/codex/search?q=sphere:forces&type=rote');
    ok(r.b.total > 50 && r.b.tags.includes('sphere:forces'), 'key:value words in the search are tags');
    const all = r.b.total;
    r = await get('/api/codex/search?q=sphere:forces&type=rote&tags=book:m20');
    ok(r.b.total < all, 'tags narrow further');
    r = await get('/api/codex/search?line=vampire&type=faction');
    ok(r.b.total > 50 && r.b.results.every(x => x.line === 'vampire'), 'game line narrows');
    // Castable
    r = await get('/api/codex/search?type=rote&limit=200&can=' + encodeURIComponent(JSON.stringify({ forces: 1 })));
    const few = r.b.total;
    r = await get('/api/codex/search?type=rote&limit=200&can=' + encodeURIComponent(JSON.stringify({ forces: 3, prime: 2, correspondence: 2 })));
    ok(few > 0 && r.b.total > few, `more Spheres, more castable rotes (${few} → ${r.b.total})`);
    const C2 = require(path.join(root, 'server/routes/codex.js'));
    const sample = list.filter(e => e.type === 'rote' && e.sphere_req?.length).slice(0, 200);
    ok(sample.every(e => C2.castable(e, { correspondence: 5, entropy: 5, forces: 5, life: 5, matter: 5, mind: 5, prime: 5, spirit: 5, time: 5 })), 'with every Sphere at 5, every rote is castable');
    ok(!C2.castable(sample[0], {}), 'with no Spheres, none are');
    r = await get('/api/codex/search?type=rote&limit=200&offset=800');
    const tail = r.b.results.map(x => x.title);
    r = await get('/api/codex/search?type=rote&limit=40');
    ok(r.b.results.every(x => !/nephand/i.test(x.group || '')), 'Nephandi rotes are not on the first page');
    // Entries and book text
    r = await get('/api/codex/entry/background:avatar');
    ok(r.s === 200 && r.b.type_label === 'Background' && r.b.refs[0].title.startsWith('Mage'), 'an entry names its book in full');
    ok(r.b.book_text && r.b.book_text.locked && !r.b.book_text.text, 'a plain account gets no book text');
    sess = { userId: 2, role: 'awakened' };
    r = await get('/api/codex/entry/background:avatar');
    ok(r.b.book_text?.text?.startsWith('PLACEHOLDER') && r.b.book_text.page === 303, 'an Awakened account reads the book text');
    sess = { userId: 3, role: 'admin' };
    r = await get('/api/codex/meta');
    ok(r.b.book_text === true, 'admins can read book text');
    r = await get('/api/codex/entry/sphere:forces');
    ok(r.b.book_text === null && !('sphere_req' in r.b), 'entries without book text say so; internals stay out');
    r = await get(`/api/codex/entry/${encodeURIComponent(rote.id)}`);
    ok(r.b.related.some(x => x.type === 'sphere'), 'related entries come with their titles');
    r = await get('/api/codex/entry/merit:lucky');
    ok(r.b.book_text?.text === 'PLACEHOLDER BODY.', 'the repeated heading is dropped from the book text');
    ok(r.b.refs[0]?.book === 'BoS' && r.b.refs[0].page === 71 && /Book of Secrets/.test(r.b.refs[0].title), 'where the text was found is added to the references');
    sess = { userId: 1, role: 'user' };
    r = await get('/api/codex/entry/merit:lucky');
    ok(r.b.refs[0]?.book === 'BoS' && r.b.book_text.locked, 'everyone sees the citation, not the text');
    r = await get('/api/codex/entry/nope:nothing');
    ok(r.s === 404, 'unknown entries are 404');
    ok(tail.length > 0, 'deep pages work');
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
