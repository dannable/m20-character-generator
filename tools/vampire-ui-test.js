// End-to-end UI test for V20 vampire NPCs (NPC-VAMPIRE-PLAN-2026-12-14,
// phase 4; builder standard phase 2): the NPC builder offers a vampire; guided
// creation is the Mage creator's frame (sidebar steps, ranked priorities, the
// freebie box, saving as you go, Finalize), then the vampire page takes
// experience for an older vampire and shows a sheet with Disciplines, blood
// magic, Humanity, blood pool and clan weakness. Free Build sets Generation
// outright. Opens again from the chronicle. Desktop and phone.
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
      const view = async (n, sel) => { if (!shots) return; for (const t of ['dark', 'light']) { await page.evaluate(([t, sel]) => { App.applyTheme(t); const e = sel && document.querySelector(sel); if (e) e.scrollIntoView({ block: 'start' }); else scrollTo(0, 0); }, [t, sel]); await page.waitForTimeout(350); await page.screenshot({ path: path.join(shots, `${label}-${n}-${t}.png`) }); } await page.evaluate(() => App.applyTheme('dark')); };
      const saved = () => page.waitForFunction(() => document.querySelector('#vp-saved')?.textContent === 'Saved', null, { timeout: 8000 });
      const dot = (p, n) => page.click(`[data-dot="${p}"][data-val="${n}"]`);
      // The creator's dots: centred first, clear of the phone's bottom bar
      const cdot = async (p, n) => {
        const sel = `#step-content [data-vdot="${p}"] .dot[data-val="${n}"]`;
        await page.$eval(sel, e => e.scrollIntoView({ block: 'center' }));
        await page.click(sel); await page.waitForTimeout(120);
      };
      const next = async () => { await page.evaluate(() => { Creator._missingFor = Creator.step; Creator.nextStep(); }); await page.waitForTimeout(300); };
      const fb = () => page.evaluate(() => +document.getElementById('freebie-display').textContent);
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
      const made = page.waitForResponse(r => r.url().endsWith('/api/characters') && r.request().method() === 'POST', { timeout: 8000 });
      await page.click('#modal-confirm');
      await page.waitForSelector('#page-creator.active');
      ok(await page.$eval('#page-creator', e => e.classList.contains('vampire-skin')), `${label}: guided creation is the creator, in the vampire skin`);
      const steps = await page.$$eval('#step-list .step-label', e => e.map(x => x.textContent.trim()));
      ok(steps.join('|') === 'Concept & Clan|Attributes|Abilities|Advantages|Finishing Touches', `${label}: five V20 steps in the sidebar (${steps.join(', ')})`);
      ok(await page.textContent('#step-content .step-title') === 'Step I · Concept & Clan', `${label}: the Mage creator's step header`);
      ok(await page.inputValue('#f-name') === 'Helena' && await page.$eval('[data-vclan="tremere"]', e => e.classList.contains('selected')), `${label}: the name and clan from the dialog`);
      const draft0 = await (await made).json();
      const id = draft0.id;
      ok(id && draft0.is_draft === 1 && draft0.is_npc === 1 && draft0.character_type === 'vampire', `${label}: the named NPC saved itself as a draft`);
      ok(/Thaumaturgy/.test(await page.textContent('.vc-clan-note')), `${label}: the clan's Disciplines are named`);
      await page.fill('#vc-concept', 'Regent of the chantry');
      await page.selectOption('#vc-sect', 'camarilla');
      await page.click('[data-vnd="nature"][data-id="architect"]'); await page.waitForTimeout(150);
      await page.click('[data-vnd="demeanor"][data-id="autocrat"]'); await page.waitForTimeout(150);
      await shot('1-concept');

      // Attributes: Mental ranked primary
      await next();
      ok(await page.textContent('#step-content .step-title') === 'Step II · Attributes', `${label}: Next goes to step II`);
      await page.evaluate(() => Creator._swapPriority('attr_priority', 'Mental', 'Physical'));
      for (const [a, n] of [['intelligence', 4], ['wits', 3], ['perception', 3], ['charisma', 3], ['manipulation', 3], ['appearance', 2], ['strength', 2], ['dexterity', 2], ['stamina', 2]]) await cdot('attrs.' + a, n);
      const groups = await page.$$eval('#step-content .mortal-attr-group', e => e.map(x => x.querySelector('.mortal-attr-group-header').textContent.replace(/\s+/g, ' ').trim()));
      ok(/Mental 0/.test(groups[2]) && /Social 0/.test(groups[1]) && /Physical 0/.test(groups[0]), `${label}: Mental ranked primary takes 7, Social 5, Physical 3 (${groups.join(' | ')})`);
      ok(await page.isVisible('[data-vspec="intelligence"]'), `${label}: a specialty at 4 dots`);
      await page.fill('[data-vspec="intelligence"]', 'Occult lore');
      await shot('2-attributes');

      // Abilities, then Advantages: Thaumaturgy with a primary path and a ritual
      await next();
      // Knowledges, Talents, Skills: where her dots go
      await page.evaluate(() => { Creator._swapPriority('ability_priority', 'Knowledges', 'Talents'); Creator._swapPriority('ability_priority', 'Skills', 'Talents'); });
      for (const [a, n] of [['occult', 3], ['academics', 3], ['investigation', 2], ['law', 2], ['science', 1], ['politics', 2], ['awareness', 3], ['alertness', 2], ['subterfuge', 2], ['empathy', 2], ['etiquette', 2], ['stealth', 2], ['drive', 1]]) await cdot('abilities.' + a, n);
      ok((await page.$$('[data-vdot="abilities.occult"] .dot')).length === 5, `${label}: Abilities run to 5 dots`);
      await next();
      await cdot('disciplines.thaumaturgy', 2);
      await cdot('disciplines.auspex', 1);
      await page.selectOption('[data-primary="thaumaturgy"]', 'path-of-blood');
      await page.waitForSelector('[data-add-rit="thaumaturgy"]');
      await page.selectOption('[data-add-rit="thaumaturgy"]', 'bind-the-accusing-tongue');
      await page.waitForSelector('.vp-rituals .vp-chip');
      await cdot('backgrounds.generation', 2); await cdot('backgrounds.resources', 3);
      await cdot('virtues.conscience', 3); await cdot('virtues.self_control', 4); await cdot('virtues.courage', 3);
      ok(/now 11th/.test(await page.textContent('#step-content')), `${label}: Generation 2 makes her 11th generation`);
      ok(await fb() === 15, `${label}: nothing over the free dots yet (15 left)`);
      ok(await page.$eval('#step-list .step-item[data-step="3"]', e => !e.classList.contains('step-incomplete')), `${label}: the Advantages step is complete`);
      await shot('3-advantages');
      if (label === 'mobile') {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: guided creation fits a phone (overflow ${wide}px)`);
      }

      // Finishing Touches: a Merit and a Flaw, a fifth Willpower
      await next();
      await page.evaluate(() => document.querySelectorAll('#step-content details.fb-details').forEach(d => { d.open = true; }));
      await page.selectOption('[data-add-mf="merit"]', 'acute-sense'); await page.waitForTimeout(150);
      await page.evaluate(() => document.querySelectorAll('#step-content details.fb-details').forEach(d => { d.open = true; }));
      await page.selectOption('[data-add-mf="flaw"]', 'deep-sleeper'); await page.waitForTimeout(150);
      await cdot('willpower', 5);
      ok(await fb() === 13 && /16/.test(await page.textContent('#fb-bank')), `${label}: a Merit costs, a Flaw gives back, Willpower over Courage costs (13 of 16 left)`);
      await page.waitForFunction(() => /Draft saved/.test(document.getElementById('cr-save-status')?.textContent || ''), null, { timeout: 8000 });
      const mid = (await api('GET', `/api/characters/${id}`)).b;
      ok(mid.vampire.willpower === 5 && mid.vampire.priorities?.attributes?.[0] === 'mental', `${label}: it saved as it went, with the ranking`);

      // Finalize: the Mage creator's dialog
      await page.click('#btn-next');
      await page.waitForSelector('.fin-overlay');
      ok(/Freebie Points Summary/.test(await page.textContent('.fin-overlay')) && /Willpower/.test(await page.textContent('.fin-overlay')), `${label}: the Finalize dialog lists the freebies`);
      await page.click('.fin-confirm-btn');
      // The sheet page every character has, in the vampire skin
      await page.waitForSelector('#page-sheet.active .char-sheet.vampire-skin', { state: 'visible' });
      const sheetText = async () => (await page.textContent('.char-sheet')).replace(/\s+/g, ' ');
      let sheet = await sheetText();
      ok(/Helena/.test(sheet) && /Tremere/.test(sheet) && /11th/.test(sheet) && !/Spheres|Arete|Paradox|Rotes/.test(sheet), `${label}: the shared sheet, with a vampire’s header and nothing of a mage’s`);
      ok((await page.$$eval('.char-sheet .sheet-band-title', e => e.map(x => x.textContent.trim().split('✎')[0].trim()))).slice(0, 4).join() === 'Attributes,Abilities,Disciplines,Advantages', `${label}: the Mage sheet’s bands, Disciplines where Spheres are`);
      ok(/Back to Chronicle/.test(await page.textContent('#sheet-toolbar-left')) && await page.isVisible('#sheet-adv-btn') && await page.isVisible('.sheet-edit-btn'), `${label}: the shared toolbar: Advancement, Edit, and back to the chronicle`);

      // Advancement: an ancilla; Thaumaturgy 3 costs 10
      await page.click('#sheet-adv-btn');
      await page.waitForSelector('#page-advancement.vampire-skin #adv-vamp-age', { state: 'visible' });
      await page.click('.vp-age:has(input[value="ancilla"])');
      await page.waitForFunction(() => +document.querySelector('.adv-xp-num')?.textContent > 75);
      ok(true, `${label}: choosing Ancilla gives experience to spend`);
      const raise = key => page.click(`.adv-raise-btn[data-key="${key}"]`);
      const before = +(await page.textContent('.adv-xp-num'));
      await raise('disciplines.thaumaturgy');
      await page.waitForSelector('.adv-log-spend');
      ok(before - +(await page.textContent('.adv-xp-num')) === 10 && /Thaumaturgy/.test(await page.textContent('#adv-log-list')), `${label}: a third Clan Discipline dot costs 10, and is in the history`);
      ok(!/Thaumaturgy Clan/.test(await page.textContent('#adv-log-list')), `${label}: the history names the trait alone`);
      await raise('virtues.courage'); await page.waitForFunction(() => document.querySelectorAll('.adv-log-spend').length === 2);
      await page.click('.adv-log-spend .adv-undo-btn'); await page.waitForFunction(() => document.querySelectorAll('.adv-log-spend').length === 1);
      ok(await page.isVisible('#btn-finalize-xp') && !(await page.$('#btn-submit-xp')), `${label}: an undo works, and the Storyteller finalizes their own NPC’s experience`);
      await page.selectOption('.adv-vamp-learn[aria-label="Learn a path"]', 'paths.thaumaturgy.elemental-mastery');
      await page.waitForFunction(() => /Elemental Mastery/.test(document.querySelector('#adv-log-list')?.textContent || ''));
      await shot('4-experience');
      if (label === 'mobile') ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, `${label}: Advancement fits a phone`);
      await page.click('#btn-adv-back');
      await page.waitForSelector('#page-sheet.active .char-sheet', { state: 'visible' });

      // Free Edit saves as you go
      await page.click('.sheet-edit-btn');
      await page.waitForSelector('#page-free-edit.active.vampire-skin #fv-haven', { state: 'visible' });
      const feSaved = async () => { await page.waitForTimeout(150); await page.waitForFunction(() => /^✓ Saved$/.test(document.querySelector('#fe-save-status')?.textContent.trim() || ''), null, { timeout: 8000 }); };
      await page.fill('#fv-haven', 'The chantry on Wacker Drive');
      await feSaved();
      ok((await api('GET', `/api/characters/${id}`)).b.vampire.haven === 'The chantry on Wacker Drive', `${label}: an edit saves by itself`);
      ok(!(await page.$('#fb-xp-meter')) && await page.$eval('#fe-disciplines [data-vdot="disciplines.thaumaturgy"]', e => e.querySelectorAll('.dot.filled').length) === 3, `${label}: the Discipline raised with experience is there`);
      await page.click('#fe-save-btn');
      await page.waitForSelector('#page-sheet.active .char-sheet', { state: 'visible' });
      await page.waitForFunction(() => /Wacker Drive/.test(document.querySelector('.char-sheet')?.textContent || ''));
      sheet = await sheetText();
      ok(/Thaumaturgy/.test(sheet) && /Path of Blood/.test(sheet) && /Bind the Accusing Tongue/.test(sheet) && /Elemental Mastery/.test(sheet), `${label}: Disciplines with the primary path, the new path and the ritual`);
      ok(/Humanity/.test(sheet) && /Blood Pool/.test(sheet) && /Clan Weakness/.test(sheet) && /Occult lore/.test(sheet) && /Ancilla/.test(sheet), `${label}: Humanity, blood, weakness, age and specialties`);
      await shot('5-sheet'); await view('v-sheet'); await view('v-advantages', '.vs-discs');
      const saved1 = (await api('GET', `/api/characters/${id}`)).b;
      ok(saved1.vampire.disciplines.thaumaturgy === 3 && saved1.vampire.snapshot.disciplines.thaumaturgy === 2 && saved1.intelligence === 4 && saved1.chronicle_id === chron.id,
        `${label}: saved, with its creation snapshot, mirrored, in the chronicle`);
      await page.click('.char-sheet [data-codex="discipline:thaumaturgy"]');
      await page.waitForSelector('#codex-panel .codex-entry-title', { state: 'visible' });
      ok(/Thaumaturgy/.test(await page.textContent('#codex-panel .codex-entry-title')), `${label}: a Discipline opens its encyclopedia entry`);
      await page.evaluate(() => CodexPanel.close());
      // Health and Willpower are tracked on the sheet, like a mage's
      await page.click('#page-sheet .wp-spent-box[data-idx="0"]'); await page.waitForTimeout(500);
      ok((await api('GET', `/api/characters/${id}`)).b.willpower_spent === 1, `${label}: spent Willpower is tracked on the sheet`);
      // A reload stays on it
      await page.reload(); await page.waitForSelector('#page-sheet.active .char-sheet.vampire-skin', { state: 'visible' });
      ok(/Helena/.test(await sheetText()), `${label}: its address opens the same sheet`);

      // Back to the chronicle; it opens again, editable
      await page.click('.sheet-back-btn');
      await page.waitForSelector('#chronicle-npc-list', { state: 'visible' });
      await page.click(`#chronicle-npc-list [data-char-id="${id}"]`);
      await page.waitForSelector('#page-sheet.active .char-sheet.vampire-skin', { state: 'visible' });
      ok(/Path of Blood/.test(await sheetText()) && await page.isVisible('.sheet-edit-btn'), `${label}: the chronicle opens the same sheet`);
      await page.click('#sheet-more-btn');
      ok(await page.isVisible('[data-sheet-act="npc-copy"]') && await page.isVisible('[data-sheet-act="npc-template"]'), `${label}: copy to a chronicle and save as a template are in the menu`);
      await page.keyboard.press('Escape');
      const md = await page.evaluate(() => Obsidian._charMd(Sheet.char, null));
      ok(/clan: "Tremere"/.test(md) && /Thaumaturgy ●●●/.test(md) && !/Arete|undefined/.test(md), `${label}: the Obsidian note is a vampire’s`);

      // Free Build: Generation set outright, no budgets, on the Free Edit page
      await page.goto(base + '/npcs');
      await page.click('#npc-lib-new'); await page.click('[data-npc-start="vampire"]');
      await page.fill('#vp-new-name', 'Old Man'); await page.selectOption('#vp-new-clan', 'nosferatu');
      await page.check('input[name="vp-mode"][value="free"]');
      await page.click('#modal-confirm');
      await page.waitForSelector('#page-free-edit.active.vampire-skin [data-gen]', { state: 'visible' });
      const feDot = async (path, n) => { const sel = `#free-edit-content [data-vdot="${path}"] .dot[data-val="${n}"]`; await page.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await page.click(sel); await page.waitForTimeout(120); };
      ok(await page.isVisible('#fe-jump') && /Against V20 creation/.test(await page.textContent('#fb-xp-meter')), `${label}: Free Build is Free Edit, with its section list and a running count`);
      ok(await page.$eval('[data-vdot="attrs.appearance"]', b => b.classList.contains('readonly')), `${label}: a Nosferatu's Appearance can't be raised`);
      await page.selectOption('[data-gen]', '6');
      ok((await page.$$('[data-vdot="attrs.strength"] .dot')).length === 7, `${label}: 6th Generation lets traits reach 7`);
      await feDot('disciplines.obfuscate', 7);
      await page.waitForSelector('[data-elder="obfuscate"]');
      await page.check('[data-elder="obfuscate"] >> nth=0');
      await feSaved();
      await shot('6-free'); await view('v-free', '#fe-disciplines');
      if (label === 'mobile') {
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: Free Edit fits a phone (overflow ${wide}px)`);
      }
      // A jump lands below everything that sticks
      await page.click('.fe-jump-link[data-target="fe-merits"], .fe-jump-link:has-text("Merits")'); await page.waitForTimeout(900);
      const gap = await page.evaluate(() => { const t = document.querySelector('.fe-jump-link.active')?.dataset.target, s = document.getElementById(t).getBoundingClientRect(); const e = document.elementFromPoint(s.x + s.width / 2, s.y + 12); return { t, in: !!e?.closest('#' + t) }; });
      ok(gap.in && /merit|mf/i.test(gap.t), `${label}: jumping to a section shows its heading`);
      // Undo changes: back to how the page opened
      await page.click('#fe-undo-btn'); await feSaved();
      ok((await page.$$('[data-vdot="attrs.strength"] .dot')).length === 5, `${label}: Undo changes puts it back`);
      await page.selectOption('[data-gen]', '6'); await feDot('disciplines.obfuscate', 7); await feSaved();
      await page.click('#fe-save-btn');
      await page.waitForSelector('#page-sheet.active .char-sheet', { state: 'visible' });
      ok(/6th/.test(await sheetText()) && /Blood Pool\s*30/.test(await sheetText()), `${label}: a 6th-generation sheet with 30 blood`);
      ok(/Back to NPCs/.test(await page.textContent('#sheet-toolbar-left')), `${label}: a library NPC goes back to the library`);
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
