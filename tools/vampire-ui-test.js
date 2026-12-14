// End-to-end UI test for V20 vampire NPCs (NPC-VAMPIRE-PLAN-2026-12-14,
// phase 4): the NPC builder offers a vampire; guided creation walks the V20
// steps with the free dots and freebies counted (best priority found), saves
// as it goes, takes experience for an older vampire, and ends on a sheet with
// Disciplines, blood magic, Humanity, blood pool and clan weakness. Free Build
// sets Generation outright. Opens again from the chronicle. Desktop and phone.
// Usage: node tools/vampire-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vampire-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-vampire-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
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
      const api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, b: await r.json().catch(() => ({})) };
      }, [m, u, b]);
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
      const saved = () => page.waitForFunction(() => document.querySelector('#vp-saved')?.textContent === 'Saved', null, { timeout: 8000 });
      const dot = (p, n) => page.click(`[data-dot="${p}"][data-val="${n}"]`);
      await page.goto(base + '/');
      await api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      const chron = (await api('POST', '/api/chronicles', { name: `Chicago ${label}` })).b;

      // The chronicle's + Create NPC → Vampire
      await page.goto(base + '/'); await page.waitForFunction(() => typeof Chronicle !== 'undefined' && App.currentUser);
      await page.evaluate(id => Chronicle.showDetail(id), chron.id);
      await page.click('#btn-create-npc');
      await page.click('[data-npc-start="vampire"]');
      await page.waitForSelector('#vp-new-clan', { state: 'visible' });
      await page.fill('#vp-new-name', 'Helena');
      await page.selectOption('#vp-new-clan', 'tremere');
      await page.click('#modal-confirm');
      await page.waitForSelector('.vp-steps', { state: 'visible' });
      const id = +new URL(page.url()).pathname.split('/').pop();
      ok(/^\/c\/\d+$/.test(new URL(page.url()).pathname), `${label}: guided creation opens at the vampire's address (${new URL(page.url()).pathname})`);
      ok((await page.$$('.vp-step')).length === 7 && /Concept/.test(await page.textContent('.vp-step.active')), `${label}: seven V20 steps, on Concept`);
      ok(/Thaumaturgy/.test(await page.textContent('.vp-clan-note')), `${label}: the clan's Disciplines are named`);
      await page.fill('[data-text="concept"]', 'Regent of the chantry');
      await page.selectOption('[data-select="sect"]', 'camarilla');
      await page.selectOption('[data-select="nature"]', 'architect');
      await shot('1-concept');

      // Attributes: mental gets the most, and so is primary
      await page.click('.vp-step-nav .btn-primary');
      await page.waitForSelector('[data-dot="attrs.intelligence"]');
      for (const [a, n] of [['intelligence', 4], ['wits', 3], ['perception', 3], ['charisma', 3], ['manipulation', 3], ['appearance', 2], ['dexterity', 2], ['stamina', 2]]) await dot('attrs.' + a, n);
      const alloc = await page.$$eval('.vp-alloc', e => e.map(x => x.textContent));
      ok(alloc.join('|') === '2/3|5/5|7/7', `${label}: the most-spent group counts as primary (${alloc.join(' ')})`);
      ok(await page.isVisible('[data-spec="intelligence"]'), `${label}: a specialty at 4 dots`);
      await page.fill('[data-spec="intelligence"]', 'Occult lore');
      await shot('2-attributes');

      // Abilities, then Advantages: Thaumaturgy with a primary path and a ritual
      await page.click('.vp-step-nav .btn-primary');
      for (const [a, n] of [['occult', 3], ['academics', 3], ['investigation', 2], ['awareness', 3], ['alertness', 2], ['subterfuge', 2], ['etiquette', 2]]) await dot('abilities.' + a, n);
      ok(await page.$eval('[data-dot="abilities.occult"][data-val="4"]', b => !!b) && (await page.$$('[data-dot="abilities.occult"]')).length === 5, `${label}: Abilities run to 5 dots`);
      await page.click('.vp-step-nav .btn-primary');
      await dot('disciplines.thaumaturgy', 2);
      await dot('disciplines.auspex', 1);
      await page.selectOption('[data-primary="thaumaturgy"]', 'path-of-blood');
      await page.waitForSelector('[data-add-rit="thaumaturgy"]');
      await page.selectOption('[data-add-rit="thaumaturgy"]', 'bind-the-accusing-tongue');
      await page.waitForSelector('.vp-rituals .vp-chip');
      await dot('backgrounds.generation', 2); await dot('backgrounds.resources', 3);
      await dot('virtues.conscience', 3); await dot('virtues.self_control', 4); await dot('virtues.courage', 3);
      const meter = await page.textContent('#vp-meter');
      ok(/11th Generation/.test(meter) && /Blood 12/.test(meter), `${label}: Generation 2 makes her 11th generation with 12 blood (${meter.match(/\d+th Generation/)?.[0]})`);
      ok(/Freebies\s*0 of 15/.test(meter.replace(/\s+/g, ' ')), `${label}: nothing over the free dots yet`);
      await shot('3-advantages');
      if (label === 'mobile') {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: guided creation fits a phone (overflow ${wide}px)`);
      }

      // Freebies: a Merit and a Flaw, a fifth Willpower
      await page.click('.vp-step-nav .btn-primary');
      await page.selectOption('[data-add-mf="merit"]', 'acute-sense');
      await page.selectOption('[data-add-mf="flaw"]', 'deep-sleeper');
      await dot('willpower', 5);
      const m2 = (await page.textContent('#vp-meter')).replace(/\s+/g, ' ');
      ok(/Freebies\s*3 of 16/.test(m2), `${label}: a Merit costs, a Flaw gives back, Willpower over Courage costs (${m2.match(/Freebies\s*[^A-Z]*/)?.[0]})`);

      // Experience: an ancilla; creation done; Thaumaturgy 3 costs 10
      await page.click('.vp-step-nav .btn-primary');
      await page.click('.vp-age:has(input[value="ancilla"])');
      ok(+(await page.inputValue('[data-xp]')) > 75, `${label}: an ancilla gets experience to spend`);
      await page.click('#vp-snap');
      await page.click('.vp-step[data-step="advantages"]');
      await dot('disciplines.thaumaturgy', 3);
      const m3 = (await page.textContent('#vp-meter')).replace(/\s+/g, ' ');
      ok(/Experience\s*10 of \d+/.test(m3) && /Freebies\s*3 of 16/.test(m3), `${label}: after creation, a third Clan Discipline dot costs 10 XP and no freebies`);
      await saved();
      await shot('4-experience');

      // Finish: the sheet
      await page.click('.vp-step[data-step="details"]');
      await page.fill('[data-text="haven"]', 'The chantry on Wacker Drive');
      await page.click('#vp-finish');
      await page.waitForSelector('.vp-sheet', { state: 'visible' });
      const sheet = await page.textContent('.vp-sheet');
      ok(/Helena/.test(sheet) && /Tremere/.test(sheet) && /11th Generation/.test(sheet) && /Ancilla/.test(sheet), `${label}: the sheet's header`);
      ok(/Thaumaturgy/.test(sheet) && /Path of Blood/.test(sheet) && /Bind the Accusing Tongue/.test(sheet), `${label}: Disciplines with the primary path and ritual`);
      ok(/Humanity/.test(sheet) && /Blood Pool/.test(sheet) && /Clan weakness/.test(sheet) && /Occult lore/.test(sheet), `${label}: Humanity, blood, weakness and specialties`);
      await shot('5-sheet');
      const saved1 = (await api('GET', `/api/characters/${id}`)).b;
      ok(saved1.vampire.disciplines.thaumaturgy === 3 && saved1.vampire.snapshot.disciplines.thaumaturgy === 2 && saved1.intelligence === 4 && saved1.chronicle_id === chron.id,
        `${label}: saved, with its creation snapshot, mirrored, in the chronicle`);
      await page.click('.vp-sheet [data-codex="discipline:thaumaturgy"]');
      await page.waitForSelector('#codex-panel .codex-entry-title', { state: 'visible' });
      ok(/Thaumaturgy/.test(await page.textContent('#codex-panel .codex-entry-title')), `${label}: a Discipline opens its encyclopedia entry`);
      await page.evaluate(() => CodexPanel.close());

      // Back to the chronicle; it opens again as a vampire
      await page.click('#vp-back');
      await page.waitForSelector('#chronicle-npc-list', { state: 'visible' });
      await page.click(`#chronicle-npc-list [data-char-id="${id}"]`);
      await page.waitForSelector('.vp-sheet', { state: 'visible' });
      ok(/Helena/.test(await page.textContent('.vp-name')) && /Path of Blood/.test(await page.textContent('.vp-sheet')), `${label}: the chronicle opens it with its traits`);

      // Free Build: Generation set outright, no budgets
      await page.goto(base + '/npcs');
      await page.click('#npc-lib-new'); await page.click('[data-npc-start="vampire"]');
      await page.fill('#vp-new-name', 'Old Man'); await page.selectOption('#vp-new-clan', 'nosferatu');
      await page.check('input[name="vp-mode"][value="free"]');
      await page.click('#modal-confirm');
      await page.waitForSelector('[data-gen]', { state: 'visible' });
      ok(!(await page.$('.vp-steps')) && await page.isVisible('[data-dot="disciplines.obfuscate"]') && await page.isVisible('[data-dot="willpower"]'), `${label}: Free Build shows every section on one page`);
      ok(await page.$eval('[data-dot="attrs.appearance"]', b => b.disabled), `${label}: a Nosferatu's Appearance can't be raised`);
      await page.selectOption('[data-gen]', '6');
      ok((await page.$$('[data-dot="attrs.strength"]')).length === 7, `${label}: 6th Generation lets traits reach 7`);
      await dot('disciplines.obfuscate', 7);
      await page.waitForSelector('[data-elder="obfuscate"]');
      await page.check('[data-elder="obfuscate"] >> nth=0');
      await saved();
      await shot('6-free');
      if (label === 'mobile') {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: the editor fits a phone (overflow ${wide}px)`);
      }
      await page.click('#vp-done');
      await page.waitForSelector('.vp-sheet', { state: 'visible' });
      ok(/6th Generation/.test(await page.textContent('.vp-sub')) && /Blood Pool\s*30/.test((await page.textContent('.vp-sheet')).replace(/\s+/g, ' ')), `${label}: a 6th-generation sheet with 30 blood`);
      if (label === 'mobile') {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: the sheet fits a phone (overflow ${wide}px)`);
      }
      await shot('7-free-sheet');
      await page.goto(base + '/npcs');
      await page.waitForSelector('.npc-lib-row', { state: 'visible' });
      ok(/Vampire · Nosferatu/.test(await page.textContent('.npc-lib-list')), `${label}: the library names it a Nosferatu vampire`);
      await ctx.close();
    }
  } catch (e) { fails++; console.log('FAIL exception', e.message); }
  finally {
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1500));
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
})();
