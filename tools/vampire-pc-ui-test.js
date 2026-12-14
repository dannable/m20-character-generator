// End-to-end UI test for vampire player characters (NPC-VAMPIRE-PLAN-2026-12-14,
// phase 5): the Storyteller allows them in a chronicle's rules; a player picks
// Vampire in New Character with the join code, chooses Guided, creates it in
// the Mage creator's frame (builder standard phase 2), finalizes, and from then
// on spends earned experience, which
// goes to the Storyteller for approval; a stand-alone vampire spends its own,
// and has a PDF sheet. The page wears the vampire theme. Desktop and phone.
// Usage: node tools/vampire-pc-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vampire-pc-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-vampire-pc-ui', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const ctxFor = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    await page.goto(base + '/');
    return { ctx, page };
  };
  const ready = page => page.waitForFunction(() => typeof Chronicle !== 'undefined' && App.currentUser);
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const shot = async (page, n) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
      const dot = (page, p, n) => page.click(`[data-dot="${p}"][data-val="${n}"]`);
      const cdot = async (page, p, n) => {
        const sel = `#step-content [data-vdot="${p}"] .dot[data-val="${n}"]`;
        await page.$eval(sel, e => e.scrollIntoView({ block: 'center' }));
        await page.click(sel); await page.waitForTimeout(120);
      };

      // The Storyteller: a chronicle, and the rule switched on in its form
      const st = await ctxFor(label + ' st', viewport);
      await st.page.api('POST', '/api/auth/signup', { username: `st_${label}`, email: `st_${label}@example.test`, password: 'pw-st-test' });
      const chron = (await st.page.api('POST', '/api/chronicles', { name: `Night ${label}` })).b;
      await st.page.goto(base + '/'); await ready(st.page);
      await st.page.evaluate(id => Chronicle.showDetail(id), chron.id);
      await st.page.click('#btn-edit-chronicle');
      await st.page.evaluate(() => { document.getElementById('chron-rules-details').open = true; });
      ok(!(await st.page.isChecked('#vp-st-allow')), `${label}: vampire player characters are off by default`);
      await st.page.check('#vp-st-allow');
      await st.page.click('#btn-save-chronicle');
      await st.page.waitForFunction(() => !document.getElementById('vp-st-allow'));
      const rules = (await st.page.api('GET', `/api/chronicles/${chron.id}`)).b.rules;
      ok(rules?.vampire?.allowVampires === true, `${label}: the Storyteller allows them`);

      // The player: New Character → joining → Vampire
      const pl = await ctxFor(label + ' pl', viewport);
      await pl.page.api('POST', '/api/auth/signup', { username: `pl_${label}`, email: `pl_${label}@example.test`, password: 'pw-pl-test' });
      await pl.page.goto(base + '/'); await ready(pl.page);
      await pl.page.evaluate(() => App.startNewCharacter());
      await pl.page.fill('#ct-join-code', chron.join_code);
      await pl.page.click('#ct-join-go');
      await pl.page.waitForSelector('.char-type-card[data-char-type="vampire"]', { state: 'visible' });
      await shot(pl.page, '1-picker');
      await pl.page.click('.char-type-card[data-char-type="vampire"]');
      await pl.page.waitForSelector('.build-mode-card[data-build-mode="guided"]', { state: 'visible' });
      ok(/a Vampire/.test(await pl.page.textContent('#modal-body')) && /five-step creator/.test(await pl.page.textContent('#modal-body')), `${label}: asked how to build it, like any kind`);
      await pl.page.click('#modal-confirm');
      await pl.page.waitForSelector('#page-creator.active');
      const steps = await pl.page.$$eval('#step-list .step-label', e => e.map(x => x.textContent.trim()));
      ok(steps.length === 5 && !steps.some(s => /Experience/.test(s)), `${label}: five steps in the sidebar, no experience step (${steps.join(', ')})`);
      ok(await pl.page.isVisible('.chron-welcome-overlay'), `${label}: the chronicle's rules are shown first, as for any kind`);
      await pl.page.click('.chron-welcome-overlay .chron-welcome-ok, .chron-welcome-overlay .chron-welcome-close');
      ok(/Night/.test(await pl.page.textContent('#step-content')), `${label}: the new vampire is for the chronicle`);
      const made = pl.page.waitForResponse(r => r.url().endsWith('/api/characters') && r.request().method() === 'POST', { timeout: 8000 });
      await pl.page.fill('#f-name', 'Annabelle'); await pl.page.press('#f-name', 'Tab');
      const id = (await (await made).json()).id;
      await pl.page.click('[data-vclan="toreador"]'); await pl.page.waitForTimeout(200);
      ok(await pl.page.$eval('#page-creator', e => e.classList.contains('vampire-skin') && getComputedStyle(e).getPropertyValue('--clan-accent').trim() === '#c23b6e'), `${label}: the creator wears the vampire skin with the Toreador accent`);
      await pl.page.fill('#vc-concept', 'Gallery owner');
      await pl.page.click('[data-vnd="nature"][data-id="architect"]'); await pl.page.waitForTimeout(150);
      await pl.page.click('[data-vnd="demeanor"][data-id="architect"]'); await pl.page.waitForTimeout(1600);
      const draft = (await pl.page.api('GET', `/api/characters/${id}`)).b;
      ok(draft.is_draft === 1 && draft.chronicle_id === chron.id && !draft.is_npc && draft.vampire.clan === 'toreador', `${label}: a draft in the chronicle, saved as it goes`);
      await pl.page.evaluate(() => Creator.goToStep(1)); await pl.page.waitForTimeout(300);
      await pl.page.evaluate(() => Creator._swapPriority('attr_priority', 'Social', 'Physical'));
      for (const [a, n] of [['charisma', 4], ['manipulation', 3], ['appearance', 3], ['strength', 3], ['dexterity', 3], ['stamina', 2], ['perception', 3], ['wits', 2]]) await cdot(pl.page, 'attrs.' + a, n);
      await pl.page.evaluate(() => Creator.goToStep(2)); await pl.page.waitForTimeout(300);
      for (const [a, n] of [['empathy', 3], ['expression', 3], ['subterfuge', 3], ['awareness', 2], ['alertness', 2], ['etiquette', 3], ['performance', 3], ['drive', 1], ['stealth', 2], ['academics', 2], ['investigation', 2], ['computer', 1]]) await cdot(pl.page, 'abilities.' + a, n);
      await pl.page.evaluate(() => Creator.goToStep(3)); await pl.page.waitForTimeout(300);
      await cdot(pl.page, 'disciplines.presence', 2); await cdot(pl.page, 'disciplines.auspex', 1);
      await cdot(pl.page, 'backgrounds.resources', 3); await cdot(pl.page, 'backgrounds.generation', 2);
      await cdot(pl.page, 'virtues.conscience', 3); await cdot(pl.page, 'virtues.self_control', 3); await cdot(pl.page, 'virtues.courage', 4);
      await shot(pl.page, '2-creating');
      await pl.page.evaluate(() => Creator.goToStep(4)); await pl.page.waitForTimeout(400);
      ok(/Every step is complete/.test(await pl.page.textContent('#creator-alerts')), `${label}: every step is complete (${(await pl.page.textContent('#creator-alerts')).replace(/\s+/g, ' ').slice(0, 160)})`);
      await pl.page.click('#btn-next');
      await pl.page.waitForSelector('.fin-confirm-btn', { state: 'visible' });
      await pl.page.click('.fin-confirm-btn');
      await pl.page.waitForSelector('.vp-sheet', { state: 'visible' });
      const done = (await pl.page.api('GET', `/api/characters/${id}`)).b;
      ok(done.is_draft === 0 && done.vampire.snapshot?.disciplines?.presence === 2 && done.vampire.willpower === 4, `${label}: finished: the snapshot is taken, Willpower set`);
      ok(/Experience: 0 earned, 0 spent/.test(await pl.page.textContent('.vp-sheet')), `${label}: the sheet counts experience`);
      ok(!(await pl.page.$('#vp-award')), `${label}: a player in a chronicle doesn't award their own experience`);

      // The Storyteller grants experience from the vampire's page
      await st.page.evaluate(([cid, id]) => App.viewMemberCharacter(cid, id), [chron.id, id]);
      await st.page.waitForSelector('#vp-award', { state: 'visible' });
      await st.page.click('#vp-award');
      await st.page.fill('#vp-award-n', '12');
      await st.page.click('#modal-confirm');
      await st.page.waitForFunction(() => /12 earned/.test(document.querySelector('.vp-sheet')?.textContent || ''));
      ok(true, `${label}: the Storyteller grants 12 experience`);

      // The player spends it: the editor is locked where it should be, and sends
      await pl.page.reload(); await pl.page.waitForSelector('.vp-sheet', { state: 'visible' });
      await pl.page.click('#vp-edit');
      await pl.page.waitForSelector('#vp-send', { state: 'visible' });
      ok(/Spending experience/.test(await pl.page.textContent('.vp-mode')) && !(await pl.page.$('.vp-steps')) && !(await pl.page.$('#vp-switch-mode')), `${label}: spending experience, on one page`);
      ok(await pl.page.$eval('[data-select="clan"]', s => s.disabled) && await pl.page.$eval('[data-dot="backgrounds.resources"]', b => b.disabled) && !(await pl.page.$('[data-add-mf="merit"]')), `${label}: clan, Backgrounds and Merits are set`);
      await dot(pl.page, 'disciplines.presence', 3);
      const meter = (await pl.page.textContent('#vp-meter')).replace(/\s+/g, ' ');
      ok(/Experience\s*10 of 12/.test(meter), `${label}: Presence 3 costs 10 (${meter.match(/Experience[^A-Z]*/)?.[0]})`);
      await dot(pl.page, 'virtues.courage', 5);
      ok(/Experience\s*18 of 12/.test((await pl.page.textContent('#vp-meter')).replace(/\s+/g, ' ')), `${label}: Courage 5 costs 8 more, and Willpower doesn't follow it`);
      await pl.page.click('#vp-send');
      await pl.page.waitForTimeout(400);
      ok(await pl.page.isVisible('#vp-send'), `${label}: more than earned isn't sent`);
      await dot(pl.page, 'virtues.courage', 5);   // back down to 4
      await pl.page.click('#vp-send');
      await pl.page.waitForSelector('.vp-pending', { state: 'visible' });
      await shot(pl.page, '3-sent');
      ok(/waiting for approval/.test(await pl.page.textContent('.vp-pending')) && await pl.page.$eval('#vp-edit', b => b.disabled), `${label}: sent to the Storyteller, and waiting`);
      const pe = await st.page.api('GET', `/api/chronicles/${chron.id}/pending-edits`);
      ok(pe.s !== 200 || JSON.stringify(pe.b).includes(String(id)), `${label}: the Storyteller has it to review`);

      // Stand-alone: Free Build allowed, own experience, PDF
      await pl.page.evaluate(() => App.startNewCharacter());
      await pl.page.click('#ct-standalone');
      await pl.page.click('.char-type-card[data-char-type="vampire"]');
      await pl.page.click('.build-mode-card[data-build-mode="free"]');
      await pl.page.fill('#fbuild-name', 'Solo');
      await pl.page.click('#modal-confirm');
      await pl.page.waitForSelector('#vp-finish', { state: 'visible' });
      await pl.page.selectOption('[data-select="clan"]', 'gangrel'); await pl.page.waitForTimeout(200);
      await dot(pl.page, 'disciplines.protean', 3);
      await pl.page.click('#vp-finish'); await pl.page.click('#modal-confirm');
      await pl.page.waitForSelector('#vp-award', { state: 'visible' });
      await pl.page.click('#vp-award'); await pl.page.fill('#vp-award-n', '5'); await pl.page.click('#modal-confirm');
      await pl.page.waitForFunction(() => /5 earned/.test(document.querySelector('.vp-sheet')?.textContent || ''));
      await pl.page.click('#vp-edit');
      await dot(pl.page, 'attrs.strength', 2);
      await pl.page.waitForFunction(() => document.querySelector('#vp-saved')?.textContent === 'Saved', null, { timeout: 8000 });
      await pl.page.click('#vp-done');
      await pl.page.waitForSelector('.vp-sheet', { state: 'visible' });
      ok(/5 earned, 4 spent, 1 to spend/.test(await pl.page.textContent('.vp-sheet')), `${label}: stand-alone, it saves directly against its own experience`);
      const [dl] = await Promise.all([pl.page.waitForEvent('download'), pl.page.click('#vp-pdf')]);
      ok(/Solo - V20 Character Sheet\.pdf/.test(dl.suggestedFilename()), `${label}: a V20 PDF (${dl.suggestedFilename()})`);
      await shot(pl.page, '4-standalone');
      if (label === 'mobile') {
        const wide = await pl.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: the sheet fits a phone (overflow ${wide}px)`);
      }
      // The dashboard shows it as a vampire
      await pl.page.evaluate(() => App.showDashboard());
      await pl.page.waitForSelector('.dash-compact-tile', { state: 'visible' });
      ok(/Vampire · Gangrel/.test(await pl.page.textContent('#dash-recent-chars')), `${label}: the dashboard names the clan`);
      await st.ctx.close(); await pl.ctx.close();
    }
  } catch (e) { fails++; console.log('FAIL exception', e.message.split('\n')[0], e.stack.split('\n').find(l => /vampire-pc-ui-test.js:/.test(l))); }
  finally {
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1500));
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
})();
