// End-to-end UI test for the NPC builder (NPC-VAMPIRE-PLAN-2026-12-14, phase 2):
// a chronicle's "+ Create NPC" offers a stat block or a full sheet; a stat block
// starts from a category and one of the books' templates (midpoint of its
// ranges), opens in the editor, saves, and shows in the chronicle. The library
// at /npcs holds NPCs outside any chronicle and templates that keep ranges;
// "Copy to chronicle…" makes the chronicle its own copy. Desktop and phone.
// Usage: node tools/npc-builder-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'npc-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-npc-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport });
      const page = await ctx.newPage();
      page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[1349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
      page.on('dialog', d => d.accept());
      const api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, b: await r.json().catch(() => ({})) };
      }, [m, u, b]);
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
      await page.goto(base + '/');
      await api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      const chron = (await api('POST', '/api/chronicles', { name: `Night Shift ${label}` })).b;
      ok(!!chron.id, `${label}: a chronicle`);

      // The chronicle's + Create NPC → stat block → Animals → a small snake
      await page.goto(base + '/'); await page.waitForFunction(() => typeof Chronicle !== 'undefined' && App.currentUser);
      await page.evaluate(id => Chronicle.showDetail(id), chron.id);
      await page.click('#btn-create-npc');
      await page.waitForSelector('[data-npc-start="statblock"]', { state: 'visible' });
      ok(await page.isVisible('[data-npc-start="sheet"]'), `${label}: + Create NPC offers a stat block or a full sheet`);
      await shot('1-start');
      await page.click('[data-npc-start="statblock"]');
      await page.waitForSelector('.npc-cat-card[data-cat="animals"]', { state: 'visible' });
      const cats = await page.$$eval('.npc-cat-card', cs => cs.length);
      ok(cats >= 25, `${label}: the categories, grouped (${cats})`);
      await shot('2-categories');
      await page.click('.npc-cat-card[data-cat="animals"]');
      await page.waitForSelector('.npc-tpl-search', { state: 'visible' });
      await page.fill('.npc-tpl-search', 'copperhead');
      const shown = await page.$$eval('.npc-tpl-row', rs => rs.filter(r => !r.hidden).map(r => r.querySelector('.npc-tpl-name').textContent));
      ok(shown.length === 1 && /Snake, Small/.test(shown[0]), `${label}: searching the templates (${shown.join(' | ')})`);
      await shot('3-templates');
      await page.click('.npc-tpl-row:not([hidden])');
      await page.waitForSelector('#npc-new-name', { state: 'visible' });
      ok(/Snake, Small/.test(await page.inputValue('#npc-new-name')), `${label}: a named example keeps its name`);
      await page.fill('#npc-new-name', 'Slither');
      await page.click('#modal-confirm');
      await page.waitForSelector('#npc-editor', { state: 'visible' });
      ok(/^\/npc\/\d+$/.test(new URL(page.url()).pathname), `${label}: the new NPC has its own address (${new URL(page.url()).pathname})`);
      const block = await page.textContent('.npc-block');
      ok(/Slither/.test(block) && /Dexterity 3/.test(block) && /Stealth 4/.test(block) && /Squished/.test(block), `${label}: the stat block shows the template's traits`);
      ok(/Gods & Monsters p\. 107/.test(block), `${label}: and where it came from`);
      await shot('4-editor');

      // Edit: a better Dexterity, an ability, a Special Advantage; the preview follows
      await page.fill('[data-path="attrs.dexterity"]', '4');
      await page.click('#npc-add-ab');
      const last = await page.$$('[data-ab][data-k="0"]');
      await last[last.length - 1].fill('Intimidation');
      const lastN = await page.$$('[data-ab][data-k="1"]');
      await lastN[lastN.length - 1].fill('2');
      await page.selectOption('[data-add="advantages"]', 'alacrity');
      await page.waitForSelector('.npc-pick-row');
      await page.fill('[data-path="attrs.strength"]', 'x');
      ok(/Dexterity 4/.test(await page.textContent('.npc-block')) && /Intimidation 2/.test(await page.textContent('.npc-block')), `${label}: the preview follows the editor`);
      await page.click('#npc-save');
      ok(/Ratings are numbers/.test(await page.textContent('#toast-container').catch(() => '')) || await page.isVisible('#npc-editor'), `${label}: a bad rating is refused`);
      await page.fill('[data-path="attrs.strength"]', '1');
      await page.click('#npc-save');
      await page.waitForSelector('#npc-edit', { state: 'visible' });
      const id = +new URL(page.url()).pathname.split('/').pop();
      const saved = (await api('GET', `/api/characters/${id}`)).b;
      ok(saved.character_type === 'statblock' && saved.is_npc && saved.chronicle_id === chron.id, `${label}: saved as a stat block NPC of the chronicle`);
      ok(saved.statblock.attrs.dexterity === 4 && saved.dexterity === 4 && saved.statblock.advantages?.[0]?.id === 'alacrity'
        && saved.statblock.abilities.some(a => a[0] === 'Intimidation' && a[1] === 2), `${label}: with the edits, and the Dexterity mirrored for rolls`);
      await shot('5-view');

      // Back in the chronicle, it's in the NPC list, and opens as a stat block
      await page.click('#npc-back');
      await page.waitForSelector('#chronicle-npc-list', { state: 'visible' });
      ok(/Slither/.test(await page.textContent('#chronicle-npc-list')), `${label}: the chronicle lists it`);
      await page.click(`#chronicle-npc-list [data-char-id="${id}"]`).catch(async () => page.click(`#chronicle-npc-list :text("Slither")`));
      await page.waitForSelector('.npc-block', { state: 'visible' });
      ok(/Slither/.test(await page.textContent('.npc-block-name')), `${label}: and opens it as a stat block`);

      // The library: a template that keeps its ranges
      await page.goto(base + '/npcs');
      await page.waitForSelector('#npc-lib-new', { state: 'visible' });
      await page.click('#npc-lib-new');
      await page.click('[data-npc-start="statblock"]');
      await page.click('.npc-cat-card[data-cat="masses"]');
      await page.waitForSelector('.npc-tpl-row', { state: 'visible' });
      const ranged = await page.$$eval('.npc-tpl-row', rs => rs.findIndex(r => /ranges/.test(r.textContent)));
      ok(ranged > 0, `${label}: some templates give ranges`);
      await (await page.$$('.npc-tpl-row'))[ranged].click();
      await page.waitForSelector('input[name="npc-ranges"][value="keep"]');
      await page.fill('#npc-new-name', 'Cop on the beat');
      await page.check('input[name="npc-ranges"][value="keep"]');
      await page.click('#modal-confirm');
      await page.waitForSelector('#npc-editor', { state: 'visible' });
      const tid = +new URL(page.url()).pathname.split('/').pop();
      const tpl = (await api('GET', `/api/characters/${tid}`)).b;
      ok(tpl.npc_template === 1 && !tpl.chronicle_id && Object.values(tpl.statblock.attrs).some(Array.isArray), `${label}: a template keeps the ranges, in the library`);
      await page.click('#npc-cancel');

      // Make an NPC from it: fixed numbers, in the library; then copy it to the chronicle
      await page.goto(base + '/npcs');
      await page.click('[data-tab="templates"]');
      await page.waitForSelector(`[data-from="${tid}"]`, { state: 'visible' });
      await shot('6-templates');
      await page.click(`[data-from="${tid}"]`);
      await page.fill('#npc-new-name', `Officer Daley ${label}`);
      await page.click('#modal-confirm');
      await page.waitForSelector('#npc-editor', { state: 'visible' });
      const did = +new URL(page.url()).pathname.split('/').pop();
      const daley = (await api('GET', `/api/characters/${did}`)).b;
      ok(!daley.npc_template && !daley.chronicle_id && Object.values(daley.statblock.attrs).every(v => typeof v === 'number'), `${label}: an NPC from it has fixed numbers`);
      ok(await page.isVisible('.npc-hint'), `${label}: with the book's range as a hint`);
      await page.click('#npc-cancel');
      await page.goto(base + '/npcs');
      await page.waitForSelector(`[data-copy="${did}"]`, { state: 'visible' });
      await shot('7-library');
      await page.click(`[data-copy="${did}"]`);
      await page.selectOption('#npc-copy-to', String(chron.id));
      await page.click('#modal-confirm');
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#modal-overlay')).display === 'none');
      const det = (await api('GET', `/api/chronicles/${chron.id}`)).b;
      const npcs = (det.members || []).filter(n => n.is_npc).map(n => n.name);
      ok(npcs.includes(`Officer Daley ${label}`) && npcs.includes('Slither'), `${label}: the copy is in the chronicle (${npcs.join(', ')})`);
      const lib = (await api('GET', '/api/characters')).b;
      const libRows = (Array.isArray(lib) ? lib : lib.characters).filter(c => c.name === `Officer Daley ${label}`);
      ok(libRows.length === 2 && libRows.some(c => !c.chronicle_id), `${label}: and the library keeps its own`);

      // Phone: nothing wider than the screen
      if (label === 'mobile') {
        await page.goto(base + `/npc/${id}`); await page.waitForSelector('#npc-edit', { state: 'visible' });
        await page.click('#npc-edit'); await page.waitForSelector('#npc-editor');
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: the editor fits a phone (overflow ${wide}px)`);
        await shot('8-phone-editor');
      }
      await ctx.close();
    }
  } catch (e) { fails++; console.log('FAIL exception', e.message); }
  finally {
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) { console.log(out.slice(-1500)); }
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
})();
