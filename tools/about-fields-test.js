const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
// Usage: node tools/about-fields-test.js <app/public> [screenshot dir]
const pub = path.resolve(process.argv[2]), shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { let f = path.join(pub, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(pub, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
const user = { id: 2, username: 'p', email: 't@x', role: 'awakened', is_active: 1, timezone: 'UTC', default_focus_mode: 'core' };
const char = { id: 9, user_id: 2, name: 'Mira', player: '', chronicle: '', concept: 'Seeker', affiliation: 'Traditions', tradition: 'Verbena', faction: '', essence: 'Dynamic', nature: 'Architect', demeanor: 'Pedagogue', strength: 2, dexterity: 2, stamina: 2, charisma: 2, manipulation: 2, appearance: 2, perception: 2, intelligence: 2, wits: 2, talents: {}, skills: {}, knowledges: {}, backgrounds: {}, spheres: { life: 2 }, affinity_sphere: 'life', arete: 2, willpower: 5, quintessence: 0, paradox: 0, paradigm: '', practice: '', instruments: [], freebie_spent: {}, merits: {}, flaws: {}, specialties: {}, description: 'Tall.', notes: '', attr_priority: [], ability_priority: [], is_draft: 0, chronicle_id: null, character_type: 'awakened', resonance: [], rotes: [], wonders: [], xp_earned: 0, xp_log: [], custom_ability_names: {}, merit_labels: {}, gender: 'woman', pronouns: 'she/her', motivation: 'To heal the land.' };
const api = { '/api/auth/me': user, '/api/custom/merits-flaws': { items: [] }, '/api/custom/rotes': { items: [] }, '/api/custom/backgrounds': { items: [] }, '/api/custom/wonders': { items: [] }, '/api/chronicles/custom/member-content': { chronicles: [] }, '/api/characters/recent': [], '/api/characters/attention-summary': [], '/api/chronicles': [], '/api/characters': [char], '/api/characters/9': char, '/api/characters/9/storyteller-notes': [], '/api/wizard': { enabled: false, messages: [] }, '/api/auth/providers': { discord: false } };
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|net::|404/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  let posted = null, proposed = null, puts = [];
  await page.route('**/api/**', route => { const k = new URL(route.request().url()).pathname, m = route.request().method();
    if (m === 'POST' && k === '/api/characters') { posted = JSON.parse(route.request().postData()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ...posted, id: 5 }) }); }
    if (m === 'POST' && k.endsWith('/edit-request')) { proposed = JSON.parse(route.request().postData()).proposed; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, applied: true }) }); }
    if (m === 'PUT') { puts.push(JSON.parse(route.request().postData())); return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
    if (m === 'POST') return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = api[k] ?? null; if (body === null) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForTimeout(800);
  const emblem = () => page.$eval('.creator-content', e => ({ has: e.classList.contains('has-emblem'), v: e.style.getPropertyValue('--emblem') }));
  // Start a character of a type: the build-mode dialog (Guided is preselected)
  // comes first, and leaving a creator with changes asks "Leave without saving?".
  const newChar = async t => {
    await page.evaluate(() => App.startNewCharacter({ standalone: true })); await page.waitForTimeout(250);
    if (await page.$('#cr-leave-discard:visible')) { await page.click('#cr-leave-discard'); await page.waitForTimeout(250); }
    await page.click(`.char-type-card[data-char-type="${t}"]`); await page.click('#modal-confirm'); await page.waitForTimeout(500);
  };
  const leaveTo = async fn => {
    await page.evaluate(fn); await page.waitForTimeout(250);
    if (await page.$('#cr-leave-discard:visible')) await page.click('#cr-leave-discard');
    await page.waitForTimeout(600);
  };
  const ABOUT = ['f-gender', 'f-pronouns', 'f-motivation', 'f-description'];

  // Awakened, step I: the "about" block, and the Tradition emblem behind the page
  await newChar('awakened');
  ok(JSON.stringify(await page.$$eval('.about-block input, .about-block textarea', xs => xs.map(x => x.id))) === JSON.stringify(ABOUT), 'awakened: gender, pronouns, motivation and description on step I');
  ok(!(await emblem()).has, 'awakened: no emblem before choosing a Tradition');
  await page.click('.tradition-card[data-tradition="Order of Hermes"]'); await page.waitForTimeout(400);
  let e = await emblem(); ok(e.has && /order-of-hermes/.test(e.v), 'Order of Hermes shows its emblem');
  await page.click('.affil-tab[data-affil="Technocracy"]'); await page.click('.tradition-card[data-tradition="Iteration X"]'); await page.waitForTimeout(400);
  e = await emblem(); ok(e.has && /iteration-x/.test(e.v), 'Iteration X shows its emblem');
  await page.click('.affil-tab[data-affil="Disparates"]'); await page.click('.tradition-card[data-tradition="Hollow Ones"]'); await page.waitForTimeout(400);
  e = await emblem(); ok(e.has && /hollow-ones/.test(e.v), 'a Disparate Craft shows its emblem');
  await page.click('.affil-tab[data-affil="Traditions"]'); await page.click('.tradition-card[data-tradition="Order of Hermes"]'); await page.waitForTimeout(400);
  if (shots) {
    await page.screenshot({ path: path.join(shots, 'emb-top.png') });
    await page.evaluate(() => window.scrollTo(0, 700)); await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, 'emb-scrolled.png') });
    await page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'light'); window.scrollTo(0, 0); }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(shots, 'emb-light.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  }
  await page.fill('#f-gender', 'nonbinary'); await page.fill('#f-pronouns', 'they/them'); await page.fill('#f-motivation', 'Find the lost library.'); await page.fill('#f-description', 'Ink-stained hands.');
  ok(await page.$$eval('#pronoun-options option', xs => xs.length) >= 5, 'pronouns field offers suggestions');
  ok(await page.evaluate(() => JSON.stringify([Creator.char.gender, Creator.char.pronouns, Creator.char.motivation, Creator.char.description])) === JSON.stringify(['nonbinary', 'they/them', 'Find the lost library.', 'Ink-stained hands.']), 'awakened: the four fields reach the character');
  let notesStep = -1; for (let i = 1; i < 9 && notesStep < 0; i++) { await page.evaluate(n => { Creator.step = n; Creator.renderStep(); }, i); await page.waitForTimeout(150); if (await page.$('#f-notes')) notesStep = i; }
  ok(notesStep > 0 && await page.$('#f-description') === null, 'the final step keeps Notes, and Description is no longer there');

  // Mortal and Sorcerer get the same block, no emblem until an affiliation
  for (const t of ['mortal', 'sorcerer']) {
    await newChar(t);
    ok(JSON.stringify(await page.$$eval('.about-block input, .about-block textarea', xs => xs.map(x => x.id))) === JSON.stringify(ABOUT), `${t}: the same about block`);
    ok(await page.$('#f-mortal-motivation') === null && !(await emblem()).has, `${t}: no old motivation box, no emblem`);
    await page.fill('#f-motivation', 'Because someone has to.'); await page.fill('#f-pronouns', 'he/him');
    ok(await page.evaluate(() => Creator.char.motivation === 'Because someone has to.' && Creator.char.pronouns === 'he/him'), `${t}: fields reach the character`);
  }
  await page.selectOption('#f-sorc-affiliation', 'ancient_order_of_the_aeon_rites'); await page.waitForTimeout(400);
  ok((await emblem()).has, 'sorcerer: an affiliation brings its emblem');

  // The sheet shows and saves them
  await leaveTo(() => App.viewCharacter(9));
  const bio = await page.$$eval('.sheet-bio-input', xs => Object.fromEntries(xs.map(x => [x.dataset.bioKey, x.value])));
  ok(bio.gender === 'woman' && bio.pronouns === 'she/her', 'sheet shows gender and pronouns');
  ok(await page.$eval('#sheet-motiv-input', x => x.value) === 'To heal the land.', 'sheet shows the motivation');
  await page.fill('#sheet-motiv-input', 'To heal the land, slowly.'); await page.click('#sheet-desc-input'); await page.waitForTimeout(500);
  ok(puts.find(p => 'motivation' in p)?.motivation === 'To heal the land, slowly.', 'editing the motivation on the sheet saves it');
  await page.fill('.sheet-bio-input[data-bio-key="pronouns"]', 'she/they'); await page.keyboard.press('Tab'); await page.waitForTimeout(400);
  ok(puts.find(p => 'pronouns' in p)?.pronouns === 'she/they', 'editing pronouns on the sheet saves them');

  // Free Edit carries them too
  await leaveTo(() => App.editCharacter(9));
  const fe = await page.$$eval('[data-fe-field="gender"],[data-fe-field="pronouns"],[data-fe-field="motivation"]', xs => xs.map(x => x.dataset.feField));
  ok(['gender', 'pronouns', 'motivation'].every(k => fe.includes(k)), 'Free Edit has gender, pronouns and motivation');
  await page.fill('[data-fe-field="motivation"]', 'FE motive'); await page.click('#fe-save-btn'); await page.waitForTimeout(600);
  ok(proposed?.motivation === 'FE motive', 'Free Edit saves the motivation');
  const md = await page.evaluate(() => Obsidian._charMd(Sheet.char || {}, ''));
  ok(/pronouns: "/.test(md) && /## Motivation/.test(md), 'the Obsidian note has pronouns and a Motivation section');
  ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
