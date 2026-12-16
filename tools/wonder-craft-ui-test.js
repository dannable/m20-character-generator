// Making a Wonder on the site: from the sheet, with a Storyteller's approval,
// and as downtime. The rules and the turn are in wonder-craft-test.js.
// Usage: node tools/wonder-craft-ui-test.js [app dir]   SHOTS=<dir> also saves screenshots
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 21000 + Math.floor(Math.random() * 1000), SHOTS = process.env.SHOTS;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wonder-craft-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-wonder-crafts', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const browser = await chromium.launch(); const errors = [];
  const user = async (name, viewport = { width: 1280, height: 950 }) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; }, [m, u, b]);
    await page.goto(base + '/');
    await page.api('POST', '/api/auth/signup', { username: name, email: `${name}@example.test`, password: 'pw-test-test' });
    await page.goto(base + '/');
    return page;
  };
  const open = async (page, id) => { await page.evaluate(id => App.viewCharacter(id), id); await page.waitForSelector('#page-sheet.active .char-sheet'); await page.waitForFunction(() => document.querySelector('#sheet-crafts')?._wc?.view); await page.waitForTimeout(150); };
  const shot = async (page, n, sel = '#sheet-wonders-band') => { if (SHOTS) await page.locator(sel).first().screenshot({ path: path.join(SHOTS, `${n}.png`) }); };
  const text = (page, sel) => page.$eval(sel, e => e.innerText.replace(/\s+/g, ' '));
  const card = '.wc-card';
  const mage = (o = {}) => ({ name: 'Ada', character_type: 'awakened', dexterity: 3, arete: 3, quintessence: 12, willpower: 10, spheres: { forces: 1, prime: 4 }, skills: { crafts: 3, drive: 1 }, gear: [], ...o });
  const spark = { type: 'talisman', dots: 1, arete: 1, effects: [{ name: 'Throws sparks', spheres: { forces: 1 } }] };
  try {
    // ── Alone: design, begin, build, charge, invest ──
    const a = await user('maker');
    const ada = (await a.api('POST', '/api/characters', mage())).b.id;
    await open(a, ada);
    ok(await a.$eval('#sheet-wonders-band', b => b.classList.contains('sheet-band-collapsed')), 'with nothing made the band stays small');
    await a.click('#sheet-wonder-make');
    await a.waitForSelector('.wc-new [data-wd-top="name"]');
    await a.fill('.wc-new [data-wd-top="name"]', 'Spark Wand');
    await a.click('.wc-new [data-wd-add="effects"]'); await a.fill('.wc-new [data-wd-list="effects"]', 'Throws sparks');
    await a.selectOption('.wc-new [data-wd-addsphere]', 'forces');
    await shot(a, '1-design');
    await a.click('.wc-new [data-wd-save]');
    await a.waitForSelector(`${card} [data-wc-form="settings"]`);
    ok(await a.$eval('[name="target"]', e => e.value) === '5', 'it suggests five foundation successes for one dot');
    await shot(a, '2-begin');
    await a.fill('[name="target"]', '1'); await a.click(`${card} [type="submit"]`);
    await a.waitForSelector('.wc-step.is-now');
    ok(/Foundation.*0 of 1.*Energy.*0 of 3.*Investment.*0 of 3/.test(await text(a, '.wc-steps')), 'the card shows its three steps');
    ok(/Prime 4/.test(await text(a, card)) && /5 Quintessence/.test(await text(a, card)), 'and what it takes');
    await a.click(`${card} [data-wc-open="work"]`);
    ok(/6 dice at difficulty 6/.test(await text(a, '[data-wc-sum]')), 'the foundation rolls an Attribute and an Ability');
    ok(await a.$eval(`${card} form`, f => f.contains(document.activeElement)), 'the form takes the focus');
    await a.selectOption('[name="materials"]', 'best'); await a.selectOption('[name="abil"]', 'abil.drive');
    ok(/4 dice at difficulty 5 \(base 6; −1 materials\)/.test(await text(a, '[data-wc-sum]')), 'the sum follows the choices');
    await a.selectOption('[name="abil"]', 'abil.crafts'); await shot(a, '3-foundation');
    await a.check('[name="willpower"]'); await a.click(`${card} [type="submit"]`);
    await a.waitForSelector('.wcard-result .die');
    let c = (await a.api('GET', `/api/characters/${ada}`)).b;
    ok(c.willpower_spent === 1 && await a.$$eval('.wp-spent-box.spent', e => e.length) === 1, 'Willpower spent shows on the sheet');
    ok(/Energy/.test(await text(a, '.wc-step.is-now')), 'and the foundation is done');
    await a.click(`${card} [data-wc-open="work"]`);
    ok(await a.$eval('[name="from:tass"]', e => e.value) === '5', 'the Quintessence is put down to Tass to begin with');
    await a.fill('[name="from:own"]', '3');
    ok(/8 of 5 Quintessence/.test(await text(a, '[data-wc-sum]')), 'it counts what is put in');
    await a.click(`${card} [type="submit"]`); await a.waitForSelector('.wcard-error:not([hidden])');
    ok(/exactly 5/.test(await text(a, '.wcard-error')), 'and says when that isn’t right');
    await a.fill('[name="from:tass"]', '2'); await shot(a, '4-energy');
    for (let i = 0; i < 12; i++) {
      const at = await a.$eval('.wc-step.is-now .wc-step-name', e => e.textContent).catch(() => ''); if (!at) break;
      if (!await a.$(`${card} [data-wc-form="work"]`)) await a.click(`${card} [data-wc-open="work"]`);
      if (/Investment/.test(at) && i < 11 && SHOTS && !fs.existsSync(path.join(SHOTS, '5-investment.png'))) await shot(a, '5-investment');
      if (await a.$('[name="willpower"]')) await a.check('[name="willpower"]');
      await Promise.all([a.waitForResponse(r => /\/work$/.test(r.url())), a.click(`${card} [type="submit"]`)]); await a.waitForTimeout(80);
    }
    c = (await a.api('GET', `/api/characters/${ada}`)).b;
    ok(c.gear.length === 1 && c.gear[0].name === 'Spark Wand' && c.willpower === 9 && c.quintessence < 9, 'the Wonder is made, and has been paid for');
    ok(!await a.$(card) && /Talisman · Arete 1/.test(await text(a, '.wcard[aria-label="Spark Wand"]')) && await a.$$eval('.wp-track-grid .dot.filled', e => e.length) === 9, 'its card takes the place of the work, and the Willpower dot is gone');
    await shot(a, '6-done');

    // ── A chronicle: the Storyteller approves on the sheet ──
    const st = await user('teller');
    const ch = (await st.api('POST', '/api/chronicles', { name: 'Chicago' })).b;
    const cid = ch.id, code = ch.join_code || (await st.api('GET', `/api/chronicles/${cid}`)).b.join_code;
    const bea = (await a.api('POST', '/api/characters', mage({ name: 'Bea', join_code: code, _join_code: code, spheres: { forces: 1, prime: 3 } }))).b.id;
    if (!(await a.api('GET', `/api/characters/${bea}`)).b.chronicle_id) await a.api('PUT', `/api/characters/${bea}`, { join_code: code });
    await a.goto(base + '/'); await open(a, bea);
    ok((await a.api('POST', `/api/characters/${bea}/wonder-crafts`, { name: 'Spark Wand', description: 'Hazel.', design: spark })).s === 201, 'a player proposes one');
    await open(a, bea);
    ok(/With your Storyteller/.test(await text(a, card)) && /You need Prime 4 \(you have 3\)/.test(await text(a, card)) && !await a.$(`${card} [data-wc-open="work"]`), 'the player waits, and sees what they lack');
    await st.goto(`${base}/chronicles/${cid}`); await st.waitForSelector('.chronicle-member-row');
    ok(/Wonder ●/.test(await text(st, '.chronicle-member-row')), 'the chronicle’s page marks who is waiting');
    const asST = async () => { await st.evaluate(([c, i]) => App.viewMemberCharacter(c, i), [cid, bea]); await st.waitForFunction(() => document.querySelector('#sheet-crafts')?._wc?.view); await st.waitForTimeout(150); };
    await asST();
    ok(/Needs your approval/.test(await text(st, card)) && !await st.$('#sheet-wonder-make'), 'the Storyteller sees it on the player’s sheet');
    await st.click(`${card} [data-wc-open="settings"]`); await shot(st, '7-approve');
    await st.click(`${card} [data-wc-open="return"]`); await st.fill('[name="note"]', 'Use oak.'); await st.click(`${card} [type="submit"]`);
    await st.waitForFunction(() => /Sent back/.test(document.querySelector('.wc-card')?.innerText || ''));
    await open(a, bea);
    ok(/Sent back/.test(await text(a, card)) && /Storyteller: Use oak\./.test(await text(a, card)), 'sent back, with why');
    await a.click(`${card} [data-wc-open="design"]`); await a.waitForSelector(`${card} [data-wd-top="name"]`);
    await a.fill(`${card} [data-wd-top="name"]`, 'Oak Wand'); await a.click(`${card} [data-wd-save]`);
    await a.waitForFunction(() => /With your Storyteller/.test(document.querySelector('.wc-card')?.innerText || ''));
    await asST(); await st.click(`${card} [data-wc-open="settings"]`); await st.fill('[name="target"]', '1'); await st.check('[name="override"]');
    await st.click(`${card} [type="submit"]`); await st.waitForSelector(`${card} .wc-step.is-now`);
    await open(a, bea);
    ok(/Oak Wand/.test(await text(a, card)) && /The Storyteller allows it/.test(await text(a, card)) && !!await a.$(`${card} [data-wc-open="work"]`), 'approved without Prime 4, it can begin');

    // ── The same Wonder once the chronicle has a setting with downtime ──
    const set = (await st.api('POST', '/api/living-settings', { name: 'Chicago', calendar_now: '1999-10-12' })).b, sid = set.id || set.setting?.id;
    await st.api('PUT', `/api/chronicles/${cid}/setting-link`, { setting_id: sid });
    await open(a, bea);
    ok((await a.api('GET', `/api/characters/${bea}/wonder-crafts`)).b.downtime?.left === 2, 'now it takes downtime');
    await a.click(`${card} [data-wc-open="work"]`);
    ok(/Spend a downtime action/i.test(await text(a, `${card} form`)) && /One action is one roll/.test(await text(a, '[data-wc-sum]')), 'the form says an action is spent');
    await a.click(`${card} [type="submit"]`); await a.waitForFunction(() => /Next turn: Foundation/.test(document.querySelector('.wc-card')?.innerText || ''));
    await a.click(`${card} [data-wc-open="work"]`);
    ok(await a.$eval('[name="step"]', e => e.value) === 'energy' && /hour a roll/.test(await text(a, '[data-wc-sum]')), 'a second action carries on with the next step');
    await shot(a, '8-downtime');
    await a.evaluate(([c, i]) => SettingPlayer.open(c, i, null, 'downtime'), [cid, bea]); await a.waitForSelector(`#sp-crafts ${card}`);
    ok(/Work on a Wonder: Oak Wand, Foundation/.test(await text(a, '.sp-action')) && !await a.$('.sp-action [data-edit-action]'), 'the Downtime tab lists it');
    await a.click(`#sp-crafts ${card} [data-wc-open="work"]`); await a.click(`#sp-crafts ${card} [type="submit"]`);
    await a.waitForFunction(() => document.querySelectorAll('.sp-action').length === 2);
    ok(!await a.$(`#sp-crafts ${card} [data-wc-open="work"]`), 'and adds to it, until the turn’s actions are gone');
    await shot(a, '9-downtime-tab', '.setting-body');
    await a.click('#sp-add-project'); await a.waitForSelector('#pj-kind');
    ok(!/Wonder/.test(await a.$eval('#pj-kind', e => e.innerText)), 'ordinary projects no longer offer Wonders');
    await a.click('.modal-footer .btn-ghost');

    await st.evaluate(sid => SettingUI.open(sid, { tab: 'players' }), sid); await st.waitForSelector(`[data-crafts-of] ${card}`, { timeout: 5000 });
    ok(/Oak Wand, Foundation/.test(await text(st, '.setting-pc')) && /Waiting for the next turn/.test(await text(st, '[data-crafts-of]')), 'the Storyteller’s Players tab shows the work and the action');
    await shot(st, '10-players', '.setting-pc');
    const S = `/api/living-settings/${sid}/setting`;
    if (!(await st.api('GET', S)).b.calendar.now) await st.api('PUT', `${S}/calendar`, { now: '1999-10-12' });
    const turn = await st.api('POST', `${S}/turns`, { to: '1999-10-19' });
    const k = turn.b.entries?.filter(e => e.kind === 'craft').map(e => e.key) || [];
    await st.api('PATCH', `${S}/turns/${turn.b.id}/entries`, { key: k[0], override: { successes: 1 } });
    await st.evaluate(sid => SettingUI.open(sid, { tab: 'turns' }), sid); await st.waitForTimeout(500);
    const rev = await st.$('.entry-action') ? null : await st.$('[data-open-turn], #turn-review, [data-turn]'); if (rev) { await rev.click(); await st.waitForTimeout(400); }
    ok(/Oak Wand, Energy/.test(await st.$$eval('.entry-action', e => e.map(x => x.innerText).join(' '))), 'the turn’s review names the Wonder and the step');
    await shot(st, '11-review', '.setting-entry.entry-action');

    // ── A phone ──
    const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, storageState: await a.context().storageState() });
    const p = await ph.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(base + '/');
    const cyd = (await a.api('POST', '/api/characters', mage({ name: 'Cyd' }))).b.id, w = (await a.api('POST', `/api/characters/${cyd}/wonder-crafts`, { name: 'Spark Wand', design: spark })).b.id;
    await a.api('POST', `/api/characters/${cyd}/wonder-crafts/${w}/settings`, { target: 3 });
    await open(p, cyd); await p.click(`${card} [data-wc-open="work"]`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.wc-card button')].every(b => b.offsetHeight >= 43)), 'on a phone it fits, with buttons big enough to press');
    await shot(p, '12-phone', card);
    await p.click(`${card} [data-wc-act="abandon"]`).catch(() => {}); await p.waitForTimeout(100);
    ok(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`);
  } catch (e) { fails++; console.error(e); if (errors.length) console.error(errors); }
  await browser.close(); srv.kill();
  if (fails) console.log(out.split('\n').filter(l => /Error|error/.test(l)).slice(0, 5).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed'); process.exit(fails ? 1 : 0);
})();
