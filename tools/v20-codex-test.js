// Test for V20 in the encyclopedia (NPC-VAMPIRE-PLAN-2026-12-14, phase 3): the
// clans, Disciplines with their powers, blood magic, Humanity and the Paths,
// Backgrounds, Merits and Flaws, sects and titles built from js/data-vampire.js;
// shared traits gain a V20 citation; everything links up; and book text, as for
// M20, only for Awakened and admin accounts. The book text here is a made-up
// placeholder; real book text never goes into the repository.
// Usage: node tools/v20-codex-test.js <app dir>
const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v20-codex-test-'));
process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const C = require(path.join(root, 'server/codex.js'));
const V20 = require(path.join(root, 'public/js/data-vampire.js'));

// ── The data file ──
ok(V20.CLANS.filter(c => c.kind === 'clan').length === 13 && V20.CLANS.some(c => c.kind === 'caitiff'), 'the thirteen clans and the Caitiff');
ok(V20.CLANS.filter(c => c.kind === 'bloodline').length >= 15 && V20.CLANS.filter(c => c.kind === 'variant').length >= 20, 'bloodlines and variants');
ok(V20.DISCIPLINES.length >= 30 && V20.DISCIPLINES.find(d => d.id === 'animalism').levels.length >= 5, 'Disciplines with their powers');
ok(!/pdftotext|extraction|stub only/i.test(JSON.stringify(V20)), 'no notes about how the data was gathered');

// ── The entries ──
const { list, byId } = C.entries();
ok(new Set(list.map(e => e.id)).size === list.length, 'every id is still unique');
const count = t => list.filter(e => e.type === t && e.line === 'vampire').length;
for (const [t, n] of Object.entries({ clan: 59, discipline: 30, bloodpath: 20, ritual: 60, morality: 13, sect: 7, title: 15, derangement: 10, term: 20 })) ok(count(t) >= n, `at least ${n} ${t} entries (${count(t)})`);
ok(list.filter(e => (e.type === 'merit' || e.type === 'flaw') && e.line === 'vampire').length >= 150, 'V20 Merits and Flaws');
ok(list.filter(e => e.type === 'background' && e.line === 'vampire').length === 14, 'the V20 Backgrounds, apart from the M20 ones');

const brujah = byId.get('clan:brujah');
ok(brujah && brujah.refs[0]?.book === 'V20' && brujah.tags.includes('book:v20') && brujah.group === 'Clans', 'Brujah cites V20');
ok(brujah.stats.some(s => s[0] === 'Disciplines' && /Celerity/.test(s[1]) && /Presence/.test(s[1])) && brujah.stats.some(s => s[0] === 'Weakness'), 'with its Disciplines and weakness');
ok(brujah.related.includes('discipline:celerity') && byId.get('discipline:celerity').related.includes('clan:brujah'), 'clans and Disciplines link both ways');
ok(brujah.related.some(id => id.startsWith('faction:tpl-')), 'and the clan links to its faction in the setting templates');
const anim = byId.get('discipline:animalism');
ok(anim.levels.length >= 5 && /Feral Whispers/.test(anim.levels[0].label) && /System:/.test(anim.levels[0].text), 'each power is a level, with its system');
const thaum = byId.get('discipline:thaumaturgy');
ok(thaum.related.some(id => id.startsWith('bloodpath:thaumaturgy-')) && /How it works/.test(thaum.text), 'Thaumaturgy explains itself and lists its paths');
ok(list.some(e => e.type === 'ritual' && e.related.includes('discipline:necromancy')), 'Necromancy rituals link back');
const hum = byId.get('morality:humanity');
ok(hum && hum.stats.some(s => s[0] === 'Virtues' && s[1] === 'Conscience, Self-Control'), 'Humanity names its Virtues');
ok(list.filter(e => e.type === 'morality').every(e => !/Self Control/.test(JSON.stringify(e.stats))), 'Virtue names keep their hyphen');
ok(byId.get('sect:camarilla').related.includes('clan:ventrue'), 'sects link to their clans');
ok(byId.get('ability:alertness').refs.some(r => r.book === 'V20') && byId.get('ability:alertness').refs[0].book === 'M20', 'a shared Ability keeps its M20 page and gains V20');
const consc = byId.get('virtue:conscience');
ok(consc.line === 'all' && consc.tags.includes('line:all') && consc.refs.some(r => r.book === 'V20'), 'shared Virtues belong to all lines');
ok(list.every(e => !('_rel' in e)), 'no build scaffolding leaks into entries');
ok(list.every(e => e.related.every(id => byId.has(id))), 'every related link resolves');

// Fake book text (a placeholder, not book text)
fs.writeFileSync(path.join(tmp, 'book-text.json'), JSON.stringify({ version: 1, entries: {
  'clan:brujah': { book: 'V20', page: 50, text: 'Brujah\n\nPLACEHOLDER TEXT FOR THE TEST.' } } }));

const app = express();
let sess = { userId: 1, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/codex', require(path.join(root, 'server/routes/codex.js')));
const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const get = async u => { const r = await fetch(host + u); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    let r = await get('/api/codex/meta');
    ok(['clan', 'discipline', 'bloodpath', 'ritual', 'morality', 'sect'].every(t => r.b.types.some(x => x.id === t && x.group === 'Kindred')), 'the facet list has a Kindred group');
    r = await get('/api/codex/search?line=vampire&type=clan&limit=100');
    ok(r.b.total === 59 && r.b.results.every(x => x.line === 'vampire'), 'the vampire line lists the clans');
    r = await get('/api/codex/search?q=feral%20whispers');
    ok(r.b.results[0]?.id === 'discipline:animalism', 'a power finds its Discipline');
    r = await get('/api/codex/search?q=brujah&type=clan');
    ok(r.b.results[0]?.id === 'clan:brujah', 'a clan by name');
    r = await get('/api/codex/entry/clan:brujah');
    ok(r.s === 200 && r.b.type_label === 'Clan' && r.b.refs[0].title.startsWith('Vampire: The Masquerade'), 'the entry names V20 in full');
    ok(r.b.book_text?.locked && !r.b.book_text.text, 'a plain account gets no book text');
    sess = { userId: 2, role: 'awakened' };
    r = await get('/api/codex/entry/clan:brujah');
    ok(r.b.book_text?.text?.includes('PLACEHOLDER') && r.b.book_text.page === 50, 'an Awakened account reads it');
    sess = { userId: 3, role: 'admin' };
    r = await get('/api/codex/entry/clan:brujah');
    ok(r.b.book_text?.text?.includes('PLACEHOLDER'), 'so does an admin');
    sess = { userId: 4, role: 'guest' };
    r = await get('/api/codex/entry/clan:brujah');
    ok(!r.b.book_text?.text, 'a guest does not');
    r = await get('/api/codex/titles');
    if (r.s === 200) {
      const items = r.b.items || r.b;
      ok(Array.isArray(items) && items.some(x => x[0] === 'discipline:dominate') && items.some(x => x[0] === 'clan:tremere'), 'clans and Disciplines can be linked with [[ ]]');
    }
  } catch (e) { fails++; console.log('FAIL exception', e.stack); }
  finally {
    srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
});
