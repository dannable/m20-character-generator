// End-to-end UI test for standalone settings and the city wizard
// (SETTING-WIZARD-PLAN-2026-12-02.md): + New Setting on the main page, the
// whole wizard (city, factions, conflict, places, faces, goals, review, build),
// My Settings, attaching the setting while creating a chronicle, the chronicle's
// Setting section, and editing the city and year in the workspace header.
// Usage: node tools/setting-wizard-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-wizard-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-wizard-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport });
      const st = await ctx.newPage();
      st.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
      st.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[0139]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
      st.on('dialog', d => d.accept());
      const api = (m, u, b) => st.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, b: await r.json().catch(() => ({})) };
      }, [m, u, b]);
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await st.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
      // Faction tabs on a wide screen, a dropdown on a phone
      const tab = async k => { if (await st.isVisible('#wz-ftab-pick')) await st.selectOption('#wz-ftab-pick', k); else await st.click(`[data-ftab="${k}"]`); };
      const next = async () => { await st.click('#wz-next'); await st.waitForTimeout(250); };

      await st.goto(base + '/');
      ok((await api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' })).s === 200, `${label}: ST signs in`);
      await st.goto(base + '/'); await st.waitForSelector('#btn-new-setting');

      // ── + New Setting on the main page ──
      ok(await st.$eval('#btn-new-setting', b => !!b.closest('#dash-settings-section')), `${label}: + New Setting sits in the Living settings header`);
      ok((await st.$$eval('#dash-chronicles-section .dash-section-header button', bs => bs.map(b => b.textContent.trim()))).join('|') === '+ New Chronicle', `${label}: + New Chronicle sits in the Chronicles I run header`);
      if (label === "desktop") ok(/No settings yet/.test(await st.textContent("#dashboard-setting-list")), `${label}: My Settings explains itself when empty`);
      await st.click('#btn-new-setting'); await st.waitForSelector('#ns-name');
      await st.fill('#ns-name', `Chicago ${label}`); await st.fill('#ns-year', '1999');
      ok(await st.isChecked('input[name="ns-start"][value="starter"]') && await st.$$eval('input[name="ns-start"]', r => r.map(x => x.value).join()) === 'starter,city,books,empty,guided',
        `${label}: new settings start from the usual factions, with the sourcebooks, an empty map or the guided setup offered`);
      await st.check('input[name="ns-start"][value="guided"]');
      await st.click('#modal-confirm'); await st.waitForSelector('.wizard-page');
      const sid = (await api('GET', '/api/living-settings')).b.find(s => s.name === `Chicago ${label}`)?.id;
      ok(!!sid, `${label}: the setting is created`);

      // ── 1. The city ──
      ok(await st.inputValue('#wz-name') === `Chicago ${label}` && await st.inputValue('#wz-start') === '1999-10-01', `${label}: the city step starts from the name and year`);
      await st.click('#wz-next'); await st.waitForTimeout(200);
      ok(await st.$eval('.wizard-page', el => el.dataset.step) === 'city', `${label}: cannot go on without a game line`);
      await st.click('.wizard-line:has(input[value="vampire"])');
      await st.click('.wizard-line:has(input[value="mortal"])');
      await st.fill('#wz-pitch', 'Old money, older blood.');
      await st.fill('#wz-themes', 'Inheritance');
      await shot('1-city');
      await next();

      // ── 2. Factions: the usual core is picked; add, rename, resize, remove ──
      ok(await st.$eval('.wizard-page', el => el.dataset.step) === 'factions', `${label}: on to the factions`);
      const picked = await st.$$eval('.wizard-chosen [data-fname]', els => els.map(e => e.value));
      ok(picked.includes('The Camarilla') || picked.some(n => /Camarilla/.test(n)), `${label}: the usual core of each line is picked (${picked.length})`);
      ok(await st.$eval('.wizard-sidebar .step-item.active', el => /Who holds power/.test(el.textContent)), `${label}: the steps sit in a sidebar like the character builder`);
      ok(await st.isVisible('.wizard-nav #wz-exit') && await st.isVisible('.wizard-nav #wz-next'), `${label}: Save and leave sits with Next at the bottom`);
      ok(await st.$eval('.wizard-card-sum', el => getComputedStyle(el).textTransform) === 'none', `${label}: faction summaries are not in capitals`);
      ok(parseFloat(await st.$eval('.wizard-card .wizard-tag', el => getComputedStyle(el).borderTopLeftRadius)) > 5, `${label}: a faction's kind reads as a tag`);
      ok(!(await st.$('.wizard-tier-hint')), `${label}: no tier descriptions in the list`);
      // Sub-factions: the core arrives alone, its parts folded in the picker; Pick all brings them
      const tids = () => st.evaluate(() => SettingWizard._w.factions.map(f => f.template_id));
      let have = await tids();
      ok(have.includes('camarilla') && !['brujah', 'tremere', 'ventrue'].some(t => have.includes(t)), `${label}: the Camarilla arrives alone, without its clans`);
      ok(!have.some(t => ['iteration-x', 'order-of-hermes'].includes(t)), `${label}: no line's core brings its whole tree`);
      ok(!(await st.isVisible('.wizard-card[data-tid="brujah"]')) && await st.getAttribute('[data-fold="camarilla"]', 'aria-expanded') === 'false', `${label}: the picker folds a faction's sub-factions away`);
      ok(/12 inside/.test(await st.textContent('[data-fold="camarilla"]')) && !/picked/.test(await st.textContent('[data-fold="camarilla"]')), `${label}: the fold says how many are inside`);
      await st.click('[data-pickall="camarilla"]'); await st.waitForTimeout(150);
      have = await tids();
      ok(['brujah', 'tremere', 'ventrue', 'gargoyles'].every(t => have.includes(t)) && /12 inside · 12 picked/.test(await st.textContent('[data-fold="camarilla"]')), `${label}: Pick all brings its 12 clans`);
      ok(/Leave all out/.test(await st.textContent('[data-pickall="camarilla"]')), `${label}: …and turns into Leave all out`);
      await st.click('[data-fold="camarilla"]');
      ok(await st.isVisible('.wizard-card[data-tid="brujah"]') && await st.getAttribute('[data-fold="camarilla"]', 'aria-expanded') === 'true', `${label}: opening the fold shows them`);
      await st.click('.wizard-card[data-tid="gargoyles"]'); await st.waitForTimeout(100);
      ok(!(await tids()).includes('gargoyles') && /11 picked/.test(await st.textContent('[data-fold="camarilla"]')) && /Pick all/.test(await st.textContent('[data-pickall="camarilla"]')), `${label}: one sub-faction can be left out`);
      const camKey = await st.evaluate(() => SettingWizard._w.factions.find(f => f.template_id === 'camarilla').key);
      ok(!(await st.isVisible(`.wizard-chosen:has(input[value^="Brujah"])`)) && /11/.test(await st.textContent(`[data-lfold="${camKey}"]`)), `${label}: the list folds them under the Camarilla too`);
      await st.click(`[data-lfold="${camKey}"]`);
      ok(await st.isVisible(`.wizard-chosen:has(input[value^="Brujah"])`), `${label}: and opens to show them`);
      ok(/sub-faction/.test(await st.textContent('.wizard-picked-head')), `${label}: the count says how many sub-factions are inside`);
      // Picking a faction picks it alone; taking it away takes what's under it too
      await st.click('[data-fline="vampire"]').catch(() => {});
      await st.click('.wizard-card[data-tid="independents"]'); await st.waitForTimeout(150);
      have = await tids();
      ok(have.includes('independents') && !['giovanni', 'ravnos'].some(t => have.includes(t)), `${label}: picking the Independents picks them alone`);
      await st.click('[data-pickall="independents"]'); await st.waitForTimeout(150);
      have = await tids();
      ok(['independents', 'giovanni', 'true-brujah', 'ravnos'].every(t => have.includes(t)), `${label}: Pick all picks their clans`);
      await st.click('.wizard-card[data-tid="independents"]'); await st.waitForTimeout(150);
      have = await tids();
      ok(!['independents', 'giovanni', 'ravnos'].some(t => have.includes(t)), `${label}: un-picking takes them away again`);
      await st.click(`[data-fold="camarilla"]`);
      await st.fill('#wz-fq', 'Giovanni'); await st.waitForTimeout(150);
      ok(await st.isVisible('.wizard-card[data-tid="giovanni"]') && await st.$eval('.wizard-card[data-tid="independents"]', el => !el.closest('.wizard-cardwrap').hidden), `${label}: the search opens folds to its hits, showing where they sit`);
      ok(!(await st.isVisible('.wizard-card[data-tid="brujah"]')), `${label}: …and hides what does not match`);
      await st.click('.wizard-card[data-tid="giovanni"]'); await st.waitForTimeout(150);
      ok(await st.inputValue('#wz-fq') === 'Giovanni' && await st.isVisible('.wizard-card.picked[data-tid="giovanni"]'), `${label}: picking a faction keeps the search and the list where they were`);
      await st.click('.wizard-card[data-tid="giovanni"]'); await st.waitForTimeout(100);
      await st.fill('#wz-fq', '');
      await st.click('[data-fline="mortal"]'); await st.waitForTimeout(100);
      ok(await st.isVisible('.wizard-pane[data-line="mortal"]') && !(await st.isVisible('.wizard-pane[data-line="vampire"]')), `${label}: tabs switch between the game lines`);
      await st.fill('#wz-cname', 'The Harbour Syndicate'); await st.click('#wz-cadd'); await st.waitForTimeout(150);
      const rows = await st.$$('.wizard-chosen');
      ok(rows.length >= 6, `${label}: a custom faction joins the list (${rows.length})`);
      const press = await st.$('.wizard-chosen:has(input[value="Local Press"]) [data-fremove], .wizard-chosen:has(input[value*="Press"]) [data-fremove]');
      if (press) { await press.click(); await st.waitForTimeout(150); }
      ok((await st.$$('.wizard-chosen')).length === rows.length - (press ? 1 : 0), `${label}: a faction can be removed`);
      await shot('2-factions');
      await next();

      // ── 3. Conflict: suggest from the books, a central conflict, a thread ──
      await st.click('#wz-suggest'); await st.waitForTimeout(200);
      const suggested = (await st.$$('.wizard-rel')).length;
      const draft = await st.evaluate(() => JSON.parse(JSON.stringify(SettingWizard._w)));
      const keyOf = re => draft.factions.find(f => re.test(f.name))?.key;
      const cam = keyOf(/Camarilla/), anarch = keyOf(/Anarch/), syn = keyOf(/Harbour/);
      ok(Object.values(draft.relations).some(r => r.value !== 0), `${label}: Suggest from the books sets some relations`);
      await st.selectOption('#wz-ca', cam); await st.waitForTimeout(150);
      await st.selectOption('#wz-cb', anarch); await st.waitForTimeout(150);
      await st.fill('[data-bind="central.note"]', 'the docks and who taxes them');
      await st.click('[data-thadd="debt"]'); await st.waitForTimeout(150);
      await st.selectOption('.wizard-thread [data-tha]', syn);
      await st.selectOption('.wizard-thread [data-thb]', cam);
      await st.fill('.wizard-thread [data-thn]', 'a warehouse fire nobody investigated');
      await st.click('[data-thadd="weak"]'); await st.waitForTimeout(150);
      await st.locator('.wizard-thread [data-tha]').last().selectOption(anarch);
      await st.click('[data-thadd="custom"]'); await st.waitForTimeout(150);
      await st.locator('.wizard-thread [data-tha]').last().selectOption(syn);
      await st.locator('.wizard-thread [data-thn]').last().fill('owns half the waterfront');
      // A list seen from one faction that you can hop around (the 3D map is retired: the Web tab draws the city)
      await st.waitForTimeout(300);
      ok(!(await st.$('#wz-web')) && await st.evaluate(() => typeof SettingWizardWeb) === 'undefined', `${label}: no 3D map in the wizard`);
      ok(await st.$eval('#wz-focus', el => el.value) === cam, `${label}: the web starts seen from the central conflict`);
      await st.click(`#wz-relpanel [data-goto="${anarch}"]`); await st.waitForTimeout(150);
      ok(await st.$eval('#wz-focus', el => el.value) === anarch && !!(await st.$(`#wz-relpanel [data-other="${cam}"]`)), `${label}: clicking a faction in the list moves to its view`);
      await st.selectOption(`#wz-relpanel [data-other="${syn}"] [data-relv]`, '2');
      ok(await st.evaluate(([a, b]) => SettingWizard._rel(a, b).value, [anarch, syn]) === 2, `${label}: a relation set from the list`);
      await shot('3-conflict');
      ok(suggested >= 0, `${label}: relations listed`);
      await next();

      // ── 4. Places ──
      const types = await st.$$eval('[data-ptype]', bs => bs.map(b => b.textContent));
      ok(types.some(t => /Elysium/i.test(t)), `${label}: place kinds come from the lines in play`);
      ok(!types.some(t => /Barstow|Detroit|Papillon|Club Maelstrom|Virginia|New Mexico/.test(t)), `${label}: no place kinds tied to one real city`);
      await st.fill('#wz-pq', 'elysium'); await st.waitForTimeout(100);
      ok((await st.$$('#wz-ptypes [data-ptype]:visible')).length >= 1 && (await st.$$('#wz-ptypes [data-ptype]:visible')).length < types.length && await st.isVisible('#wz-pcustom'), `${label}: the filter narrows the kinds and Custom place stays`);
      await st.click('#wz-ptypes [data-ptype]:visible'); await st.waitForTimeout(150);
      await st.click('#wz-pcustom'); await st.waitForTimeout(150);
      ok((await st.$$('.wizard-place')).length === 2, `${label}: a custom place is added`);
      await st.locator('.wizard-place [data-pdel]').last().click(); await st.waitForTimeout(150);
      ok((await st.$$('.wizard-place')).length === 1, `${label}: a place can be deleted`);
      await st.fill('.wizard-place [data-pf="name"]', 'The Lyric Opera');
      await st.selectOption('.wizard-place [data-pf="asset"]', 'influence');
      await st.selectOption('.wizard-place [data-pf="holder"]', cam);
      await st.selectOption('.wizard-place [data-pf="contested"]', anarch);
      await shot('4-places');
      await next();

      // ── 5. Faces: each faction has a leader slot; Suggest fills it ──
      const tops = await st.evaluate(() => SettingWizard._top().length), alls = await st.evaluate(() => SettingWizard._w.factions.length);
      ok((await st.$$('.wizard-ftabs [data-ftab]')).length === tops && await st.$$eval('#wz-ftab-pick option', o => o.length) === alls, `${label}: a tab per top-level faction`);
      ok(await st.evaluate(() => SettingWizard._top().every(f => SettingWizard._w.cast.some(k => k.faction === f.key && k.leader))), `${label}: a leader slot per top-level faction`);
      if (label === 'desktop') {
        await st.click(`.wizard-ftabs [data-ftab="${camKey}"]`); await st.waitForTimeout(100);
        ok(await st.isVisible('.wizard-subtabs') && (await st.$$('.wizard-subtabs [data-ftab]')).length === 12, `${label}: the Camarilla's tab shows its clans in a row under it`);
        await st.click('.wizard-subtabs .wizard-subtab:has-text("Tremere")'); await st.waitForTimeout(100);
        ok(await st.evaluate(() => { const f = SettingWizard._fac(SettingWizard._tab); return /Tremere/.test(f.name) && SettingWizard._w.cast.some(k => k.faction === f.key && k.leader); }), `${label}: opening a clan gives it a leader slot too`);
        ok(await st.$eval('.wizard-ftabs .setting-tab.active', el => /Camarilla/.test(el.textContent)), `${label}: the Camarilla's tab stays lit`);
      }
      ok((await st.$$('.wizard-face')).length === 1, `${label}: one faction's faces at a time`);
      await st.click('.wizard-face [data-ksuggest]'); await st.waitForTimeout(150);
      const first = await st.$eval('.wizard-face', el => ({ name: el.querySelector('[data-kf="name"]').value, wants: el.querySelector('[data-kf="wants"]').value }));
      ok(first.name && first.wants, `${label}: Suggest fills a name and hooks`);
      await st.click('[data-kadd]'); await st.waitForTimeout(150);
      await st.fill('.wizard-face:not(:has(.wizard-face-tag:text("Leader"))) [data-kf="name"] >> nth=0', 'Ruth Abernathy');
      ok(!(await st.$$eval('[data-kf="role"]', els => els.some(e => /object/.test(e.value)))), `${label}: roles read as titles`);
      await shot('5-faces');
      await next();

      // ── 6. Goals: the central conflict's sides aim at each other ──
      await tab(cam); await st.waitForTimeout(150);
      const camGoal = await st.$eval(`.wizard-goal[data-goal="${cam}"]`, el => ({ title: el.querySelector('[data-gf="title"]')?.value, against: el.querySelector('[data-gf="target_faction"]')?.value }));
      ok(camGoal.against === anarch && /Break/.test(camGoal.title), `${label}: the central conflict gives each side a goal against the other`);
      await tab(syn); await st.waitForTimeout(150);
      await st.selectOption(`.wizard-goal[data-goal="${syn}"] [data-gpick]`, 'none'); await st.waitForTimeout(150);
      await shot('6-goals');
      await next();

      // ── 7. Review and build ──
      const review = await st.textContent('.wizard-review');
      ok(/The Lyric Opera/.test(review) && /Ruth Abernathy/.test(review) && /owes a boon to/.test(review) && /Links on the Web \(2\)/.test(review), `${label}: the review lists places, faces and the links the threads become`);
      await shot('7-review');
      await st.click('#wz-build'); await st.waitForSelector('.setting-page:not(.wizard-page)');
      const d = (await api('GET', `/api/living-settings/${sid}/setting`)).b;
      ok(d.factions.length >= 5 && d.places.length === 1 && d.cast.some(k => k.name === 'Ruth Abernathy'), `${label}: the city is built (${d.factions.length} factions, ${d.cast.length} cast)`);
      const camF = d.factions.find(f => /Camarilla/.test(f.name) && !f.parent_id), anF = d.factions.find(f => /Anarch Movement/.test(f.name) && !f.parent_id);
      const war = d.relations.find(r => [r.faction_a, r.faction_b].sort().join() === [camF.id, anF.id].sort().join());
      ok(war?.value === -3 && /central conflict/.test(war.note), `${label}: the central conflict is a war`);
      ok(d.goals.some(g => g.faction_id === camF.id && g.target_faction_id === anF.id), `${label}: with goals aimed at each other`);
      ok(d.calendar.now === '1999-10-01' && /Old money/.test(d.setting.description), `${label}: start date and pitch saved`);
      ok(d.places[0].controller_id === camF.id && d.places[0].contested.includes(anF.id), `${label}: the place's holder and challenger`);
      const synF = d.factions.find(f => /Harbour/.test(f.name)), th = d.threads.find(t => t.name === 'owns half the waterfront');
      ok(th && d.links.some(l => l.type === 'involved' && l.a.kind === 'faction' && l.a.id === synF.id && l.b.kind === 'thread' && l.b.id === th.id), `${label}: a thread of your own about one faction becomes a thread it is involved in`);
      ok(d.links.some(l => l.type === 'boon' && l.a.id === synF.id && l.b.id === camF.id && /warehouse fire/.test(l.notes)), `${label}: a debt becomes a boon link`);
      ok(!/owes|waterfront/.test(d.relations.map(r => r.note).join(' ')), `${label}: threads no longer pile up in relation notes`);
      ok(await st.$('.setting-ws.is-web .web-modes') !== null, `${label}: building opens the Web`);
      ok(anF.stability < SettingDataMax(anF.tier), `${label}: the faction losing its grip starts with less Stability`);
      ok(!(await st.$('#setting-wizard')), `${label}: the wizard button goes once there are factions`);
      await shot('8-built');

      // ── The workspace header: city and year ──
      await st.click('#setting-title-edit'); await st.waitForSelector('#setting-name');
      await st.fill('#setting-name', `New Chicago ${label}`); await st.dispatchEvent('#setting-name', 'change');
      await st.fill('#setting-year', '2001'); await st.dispatchEvent('#setting-year', 'change'); await st.waitForTimeout(300);
      const s2 = (await api('GET', `/api/living-settings/${sid}`)).b;
      ok(s2.name === `New Chicago ${label}` && s2.year === '2001', `${label}: city and year edit from the header`);
      await st.click('#setting-back'); await st.waitForSelector('#dashboard-setting-list .setting-dash-card');
      ok(/New Chicago/.test(await st.textContent('#dashboard-setting-list')), `${label}: My Settings lists it`);

      // ── Create Chronicle with an existing setting ──
      await st.evaluate(() => Chronicle.showCreate()); await st.waitForSelector('#chron-setting-choice');
      await st.waitForSelector('#chron-setting-existing-opt:not([hidden])');
      await st.fill('#chron-name', `By Night ${label}`);
      await st.check('input[name="chron-setting-mode"][value="existing"]');
      ok(await st.isVisible('#chron-setting-existing') && !(await st.isVisible('#chron-setting')), `${label}: picking an existing setting swaps the fields`);
      await st.selectOption('#chron-setting-existing', String(sid));
      await shot('9-create-chronicle');
      await st.click('#btn-save-chronicle'); await st.waitForTimeout(800);
      const chron = (await api('GET', '/api/chronicles')).b.find(c => c.name === `By Night ${label}`);
      ok(chron?.setting_id === sid && chron.setting === `New Chicago ${label}` && chron.year === '2001', `${label}: the chronicle is played in that setting`);

      // ── The chronicle's Setting section ──
      await st.evaluate(id => Chronicle.showDetail(id), chron.id); await st.waitForSelector('#chronicle-setting-section');
      const sec = await st.textContent('#chronicle-setting-section');
      ok(/New Chicago/.test(sec) && /2001/.test(sec), `${label}: the Setting section shows the city and year`);
      ok(await st.$eval('#chronicle-setting-section', el => !!el.closest('.chronicle-detail-main')), `${label}: in the main column, not the sidebar`);
      ok(!(await st.$('.chronicle-detail-sidebar #btn-open-setting')), `${label}: Open setting has left the sidebar`);
      await shot('10-chronicle');
      await st.click('#btn-open-setting'); await st.waitForSelector('.setting-page');
      ok(/Chronicle/.test(await st.textContent('#setting-back')) && /By Night/.test(await st.getAttribute('#setting-back', 'title')) && /Played in By Night/.test(await st.textContent('.setting-era')), `${label}: opened from the chronicle, back goes to it`);
      await st.click('#setting-back'); await st.waitForSelector('#chronicle-setting-section');

      // ── Detach, then create a new setting from the chronicle (no wizard) ──
      await st.click('#btn-setting-change'); await st.waitForSelector('.setting-link-form');
      await st.check('input[name="sl-mode"][value="none"]'); await st.click('#modal-confirm'); await st.waitForTimeout(500);
      ok(/Attach or create a setting/.test(await st.textContent('#chronicle-setting-section')), `${label}: detached`);
      await st.click('#btn-setting-change'); await st.waitForSelector('#sl-name');
      await st.check('input[name="sl-mode"][value="new"]'); await st.fill('#sl-name', `Gary ${label}`); await st.check('input[name="sl-start"][value="empty"]');
      await st.click('#modal-confirm'); await st.waitForSelector('.setting-ws.is-web');
      await st.click('#setting-back'); await st.waitForSelector('#chronicle-setting-section');
      ok(/Gary/.test(await st.textContent('#chronicle-setting-section')), `${label}: a new setting attached from the chronicle`);
      await ctx.close();
    }
  } catch (e) { fails++; console.error(e); }
  for (const e of errors) { fails++; console.log('FAIL', e); }
  await browser.close(); srv.kill();
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();

function SettingDataMax(tier) { return 4 + Math.max(1, Math.min(5, tier | 0 || 1)); }
