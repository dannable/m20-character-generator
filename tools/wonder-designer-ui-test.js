// The Wonder designer in the Grimoire, a chronicle's custom content and a world's
// encyclopedia page: live sums, what a character lacks, saving, editing, old entries.
// Usage: node tools/wonder-designer-ui-test.js [app dir]   SHOTS=<dir> also saves screenshots
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'designer-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-wonder-designer', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const browser = await chromium.launch(); const errors = []; let page;
  const shot = async (n, sel) => { if (process.env.SHOTS) await (sel ? page.locator(sel) : page).screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); };
  try {
    page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    const api = (m, u, b) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; }, [m, u, b]);
    await page.goto(base + '/');
    await api('POST', '/api/auth/signup', { username: 'maker', email: 'maker@example.test', password: 'pw-test-test' });
    const ch = (await api('POST', '/api/characters', { name: 'Ada Vance', character_type: 'awakened', arete: 3, spheres: { forces: 3, prime: 2 } })).b;
    const chid = ch.id || ch.character?.id;
    for (const n of ['Bo', 'Cy', 'Di', 'Ed']) await api('POST', '/api/characters', { name: n, character_type: 'awakened' });
    await api('POST', '/api/custom/wonders', { name: 'Old Lamp', level: 12, description: 'From before.' });

    // ── The Grimoire ──
    const grimoire = async () => { await page.goto(base + '/grimoire'); await page.waitForSelector('[data-tab="wonders"]'); await page.click('[data-tab="wonders"]'); await page.waitForSelector('#gwonder-new-btn'); };
    const F = '#gwonder-form-top', sum = () => page.innerText(`${F} [data-wd-sum]`);
    await grimoire();
    await page.click('#gwonder-new-btn');
    await page.fill(`${F} [data-wd-top="name"]`, 'Storm Rod');
    ok(await page.$eval(`${F} [data-wd="type"]`, e => e.value) === 'talisman' && /It has no Effect/.test(await sum()), 'a new Wonder starts as a Talisman, and says what is missing');
    await page.click(`${F} [data-wd-add="effects"]`);
    ok(await page.evaluate(() => document.activeElement.dataset.k === 'name' && document.activeElement.dataset.wdList === 'effects'), 'a new effect’s name takes the focus');
    await page.keyboard.type('Calls lightning');
    await page.selectOption(`${F} [data-wd-addsphere]`, 'forces'); await page.selectOption(`${F} [data-wd-sphere="forces"]`, '3');
    ok(/^6\s*points/.test(await sum()) && /Forces 3, Prime 4/.test(await sum()) && /Holds\s+15 Quintessence/.test(await sum()), 'price, Spheres and capacity follow the effect');
    await page.fill(`${F} [data-wd="arete"]`, '4');
    ok(/^7\s*points/.test(await sum()) && /12 successes/.test(await sum()) && /20 Quintessence/.test(await sum()), 'more Arete than dots costs more, at once');
    await page.click(`${F} [data-wd-add="features"]`); await page.keyboard.type('Comes when called');
    await page.selectOption(`${F} [data-wd-list="features"][data-k="points"]`, '2');
    ok(/^9\s*points/.test(await sum()) && /15 successes/.test(await sum()), 'so does a feature');
    await page.waitForFunction(f => document.querySelectorAll(`${f} [data-wd-char] option`).length > 5, F);
    await page.selectOption(`${F} [data-wd-char]`, String(chid));
    await page.waitForSelector(`${F} .wd-lacks`);
    ok(/Ada Vance needs Prime 4 \(has 2\), Arete 4 \(has 3\)/.test(await page.innerText(`${F} .wd-lacks`)), 'it says what a character lacks to make it');
    ok(await page.$eval(`${F} [data-wd-top="name"]`, e => e.value) === 'Storm Rod' && await page.$eval(`${F} [data-wd-list="effects"]`, e => e.value) === 'Calls lightning', 'nothing typed is lost on the way');
    await shot('designer', F);
    await page.emulateMedia({ colorScheme: 'light' }); await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await shot('designer-light', F);
    await page.setViewportSize({ width: 390, height: 900 }); await shot('designer-phone', F);
    ok(await page.evaluate(f => { const e = document.querySelector(f); return e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }, F), 'it fits a phone');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await page.setViewportSize({ width: 1280, height: 1000 });
    await page.click(`${F} [data-wd-save]`);
    await page.waitForFunction(() => /Storm Rod/.test([...document.querySelectorAll('.bg-item-custom')].map(x => x.textContent).join()));
    let item = (await api('GET', '/api/custom/wonders')).b.items.find(x => x.name === 'Storm Rod');
    ok(item.level === 9 && item.design.type === 'talisman' && item.design.effects[0].spheres.forces === 3, 'it saves with its design, at the price worked out');
    const row = page.locator('.bg-item-custom', { hasText: 'Storm Rod' });
    ok(/9 pts[\s\S]*Talisman · Arete 4 · Holds 20/.test(await row.innerText()), 'the list shows its kind, Arete and Quintessence');
    await row.locator('summary').click(); ok(/Calls lightning Forces 3/.test(await row.innerText()), 'and its effects when opened');
    ok(await row.evaluate(r => r.querySelector('.bg-item-body').getBoundingClientRect().top >= r.querySelector('summary').getBoundingClientRect().bottom - 1), 'below its name'); await shot('designer-listed');
    ok(await page.evaluate(() => { const w = getMergedWonders().find(x => x.name === 'Storm Rod'); return w.background_cost === '9' && w.arete === '4' && w.quintessence === '20'; }), 'the character’s Wonder picker has them too');
    await row.locator('.wonder-edit-btn').click();
    ok(await page.$eval('#gwonder-form [data-wd="arete"]', e => e.value) === '4' && await page.$eval('#gwonder-form [data-wd-sphere="forces"]', e => e.value) === '3', 'editing brings the design back');
    await page.selectOption('#gwonder-form [data-wd="type"]', 'periapt');
    ok(/Matter 5/.test(await page.innerText('#gwonder-form [data-wd-sum]')) && !await page.$('#gwonder-form [data-wd-add="effects"]'), 'a Periapt has other needs, and no effects');
    await page.selectOption('#gwonder-form [data-wd="type"]', 'talisman');
    ok(await page.$eval('#gwonder-form [data-wd-list="effects"]', e => e.value) === 'Calls lightning', 'trying another kind loses nothing');
    await page.fill('#gwonder-form [data-wd="points"]', '11'); await page.click('#gwonder-form [data-wd-save]');
    await page.waitForFunction(() => /11 pts/.test(document.querySelector('.bg-items-list')?.textContent || ''));
    item = (await api('GET', '/api/custom/wonders')).b.items.find(x => x.name === 'Storm Rod');
    ok(item.level === 11 && item.design.points === 11, 'a price set by hand is kept');
    await page.click('#gwonder-new-btn'); await page.click(`${F} [data-wd-save]`);
    ok(/name/.test(await page.innerText(`${F} .wd-error`)), 'a nameless Wonder isn’t sent'); await page.click(`${F} [data-wd-cancel]`);
    ok(!await page.isVisible(F), 'Cancel closes the form');

    // An entry from before the designer
    const old = page.locator('.bg-item-custom', { hasText: 'Old Lamp' }); await old.locator('.wonder-edit-btn').click();
    ok(await page.$eval('#gwonder-form [data-wd="type"]', e => e.value) === '' && await page.$eval('#gwonder-form [data-wd-top="level"]', e => e.value) === '12', 'an older Wonder keeps its simple form');
    await page.fill('#gwonder-form [data-wd-top="level"]', '3'); await page.click('#gwonder-form [data-wd-save]');
    await page.waitForFunction(() => !document.querySelector('#gwonder-form .wd'));
    item = (await api('GET', '/api/custom/wonders')).b.items.find(x => x.name === 'Old Lamp');
    ok(item.level === 3 && item.design === null && item.description === 'From before.', 'and saves as one');

    // ── A chronicle's own ──
    const cid = (await api('POST', '/api/chronicles', { name: 'Night Shift' })).b; const id = cid.id || cid.chronicle?.id;
    const design = { type: 'fetish', dots: 2, gnosis: 5, willing: true, effects: [{ name: 'Hides its bearer', spheres: {} }], flaws: [{ name: 'Wants songs', points: 1 }] };
    const made = await api('POST', `/api/chronicles/${id}/custom/wonders`, { name: 'Crow Mask', design });
    ok(made.s === 201 && made.b.item.level === 3 && made.b.item.design.gnosis === 5, 'a chronicle’s Wonder takes a design');
    await page.goto(base + `/chronicles/${id}`); await page.waitForSelector('.chron-cc-edit-btn[data-type="wonder"]', { state: 'attached' });
    await page.evaluate(() => { for (let e = document.querySelector('.chron-cc-edit-btn[data-type="wonder"]'); e; e = e.parentElement) { if (e.tagName === 'DETAILS') e.open = true; if (e.style?.display === 'none') e.style.display = ''; } document.querySelector('.chron-cc-edit-btn[data-type="wonder"]').click(); });
    ok(await page.$eval('#chron-cc-wonders-form [data-wd="gnosis"]', e => e.value) === '5', 'the chronicle page edits it in the same form');
    await page.evaluate(() => { const g = document.querySelector('#chron-cc-wonders-form [data-wd="gnosis"]'); g.value = '6'; g.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chron-cc-wonders-form [data-wd-save]').click(); });
    await page.waitForFunction(() => /Gnosis 6/.test(document.querySelector('.chron-cc-item[data-type="wonder"]')?.textContent || ''));
    ok((await api('GET', `/api/chronicles/${id}/custom/wonders`)).b.items[0].design.gnosis === 6, 'and saves it');

    // ── The encyclopedia ──
    const e = await api('GET', '/api/codex/entry/crafting:investment');
    ok(e.s === 200 && e.b.type === 'crafting', 'the crafting rules have encyclopedia entries');
    await grimoire(); await page.click('#gwonder-new-btn'); await page.click(`${F} [data-codex="crafting:crafting"]`);
    await page.waitForFunction(() => /Making a Wonder/.test(document.body.innerText)); ok(true, 'the form’s terms open them'); await shot('designer-codex');

    // ── A world's encyclopedia ──
    await api('POST', '/api/characters', { name: 'Fay', character_type: 'awakened', join_code: cid.join_code });
    const w = (await api('POST', '/api/worlds', { name: 'Windy City' })).b;
    ok((await api('PUT', `/api/worlds/chronicle/${id}`, { world_id: w.id })).s === 200, 'the chronicle joins a world');
    await page.goto(base + `/chronicles/${id}`); await page.waitForSelector('#chron-cc-world a');
    await page.click('#chron-cc-world a'); await page.waitForSelector('#codex-new-page'); await page.click('#codex-new-page');
    await page.waitForSelector('#wiki-type'); await page.selectOption('#wiki-type', 'wonder');
    await page.fill('#wiki-title', 'Glass Key'); await page.click('#wiki-design');
    const D = '#wiki-designer';
    ok(!await page.$(`${D} [data-wd-top="name"]`), 'on a world page the designer leaves the name to the page');
    await page.selectOption(`${D} [data-wd="type"]`, 'artifact'); await page.click(`${D} [data-wd-add="effects"]`);
    await page.keyboard.type('Opens any door'); await page.keyboard.press('Enter');
    ok(await page.$('#wiki-form') !== null && await page.isVisible(D), 'Enter in the designer doesn’t save the page');
    await page.selectOption(`${D} [data-wd-addsphere]`, 'matter'); await page.selectOption(`${D} [data-wd-sphere="matter"]`, '3');
    const spill = await page.evaluate(d => { const b = document.querySelector(d).getBoundingClientRect(); return [...document.querySelectorAll(`${d} input, ${d} select, ${d} button`)].map(x => [x, x.getBoundingClientRect()]).filter(([, r]) => r.right > b.right + 1).map(([x, r]) => `${x.className} ${JSON.stringify(x.dataset)} ${Math.round(r.width)} wide, ${Math.round(r.right - b.right)} over ${Math.round(b.width)}`); }, D);
    ok(!spill.length, 'nothing spills out of a narrow page' + (spill.length ? ': ' + spill.join(' | ') : '')); await shot('designer-wiki');
    await page.click(`${D} [data-wd-save]`);
    const lines = await page.$$eval('#wiki-stats .wiki-row', r => r.map(x => [...x.querySelectorAll('input')].map(i => i.value).join('=')));
    ok(lines.join('|') === 'Background cost=6|Type=Artifact|Rating=3|Effect=Opens any door [Matter 3]', `it fills in the page’s lines (${lines.join('|')})`);
    await page.click('#wiki-design'); ok(await page.$eval(`${D} [data-wd-sphere="matter"]`, e => e.value) === '3', 'and reads them back'); await page.click(`${D} [data-wd-cancel]`);
    await page.click('#wiki-form button[type="submit"]'); await page.waitForFunction(() => /Glass Key/.test(document.querySelector('.codex-entry-title')?.textContent || '') && !document.querySelector('#wiki-form'));
    const cc = JSON.stringify(await page.evaluate(async () => { _invalidateChronicleCustom(); await _loadChronicleCustom(); return _getChronicleCustom(); }));
    const both = JSON.parse(cc).flatMap(c => c.wonders || []);
    ok(both.find(x => x.name === 'Glass Key')?.design?.type === 'artifact' && both.find(x => x.name === 'Crow Mask')?.design?.gnosis === 6, 'characters in the world get both designs');
  } catch (e) { fails++; console.log('FAIL exception', e.message.split('\n').slice(0, 3).join(' ')); if (page) await page.screenshot({ path: path.join(process.env.SHOTS || dataDir, 'fail.png') }).catch(() => {}); }
  finally {
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await browser.close(); srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1200));
    console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
  }
})();
