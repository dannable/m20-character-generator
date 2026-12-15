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
      const sheetUp = page => page.waitForSelector('#page-sheet.active .char-sheet.vampire-skin', { state: 'visible' });
      await sheetUp(pl.page);
      const done = (await pl.page.api('GET', `/api/characters/${id}`)).b;
      ok(done.is_draft === 0 && done.vampire.snapshot?.disciplines?.presence === 2 && done.vampire.willpower === 4, `${label}: finished: the snapshot is taken, Willpower set`);
      ok(/0 earned · 0 spent/.test(await pl.page.textContent('.sheet-xp-tracker')), `${label}: the sheet’s XP strip counts experience`);
      await pl.page.click('#sheet-adv-btn'); await pl.page.waitForSelector('#page-advancement.vampire-skin', { state: 'visible' });
      ok(!(await pl.page.$('#btn-award-xp')) && !(await pl.page.$('#adv-vamp-age')), `${label}: a player in a chronicle doesn't award their own experience, or choose an age`);
      await pl.page.click('#btn-adv-back'); await sheetUp(pl.page);

      // The Storyteller grants experience, as to anyone, and opens the sheet
      const g = await st.page.api('POST', `/api/chronicles/${chron.id}/grant-xp`, { amount: 12, note: 'Session one', character_ids: [id] });
      ok(g.s === 200, `${label}: the Storyteller grants 12 experience`);
      await st.page.evaluate(([cid, id]) => App.viewMemberCharacter(cid, id), [chron.id, id]);
      await sheetUp(st.page);
      ok(await st.page.isVisible('.st-xp-panel') && !(await st.page.$('#sheet-adv-btn')) && await st.page.isVisible('#sheet-st-edit'), `${label}: the Storyteller’s view: the XP panel, and Edit`);

      // The player spends it on the Advancement page, and submits it
      await pl.page.reload(); await sheetUp(pl.page);
      await pl.page.click('#sheet-adv-btn'); await pl.page.waitForSelector('.adv-raise-btn[data-key="disciplines.presence"]');
      await pl.page.click('.adv-raise-btn[data-key="disciplines.presence"]');
      await pl.page.waitForFunction(() => document.querySelector('.adv-xp-num')?.textContent === '2');
      ok(true, `${label}: Presence 3 costs 10 of 12`);
      ok(await pl.page.$eval('.adv-raise-btn[data-key="virtues.courage"]', b => b.disabled), `${label}: Courage 5 (8) is more than is left`);
      await shot(pl.page, '3-advancement');
      await pl.page.click('#btn-submit-xp'); await pl.page.click('#modal-confirm');
      await pl.page.waitForSelector('.adv-submitted-mark');
      await st.page.evaluate(([cid, id]) => App.viewMemberCharacter(cid, id), [chron.id, id]);
      await st.page.waitForSelector('.st-xp-approve-btn', { state: 'visible' });
      await st.page.click('.st-xp-approve-btn');
      await st.page.waitForFunction(() => !document.querySelector('.st-xp-approve-btn'));
      ok((await st.page.api('GET', `/api/chronicles/${chron.id}/members/${id}`)).b.xp_log.some(e => e.type === 'spend' && e.approved), `${label}: the Storyteller approves it from the sheet`);

      // An edit is sent, not saved
      await pl.page.click('#btn-adv-back'); await sheetUp(pl.page);
      await pl.page.click('.sheet-edit-btn');
      await pl.page.waitForSelector('#page-free-edit.active #fv-clan', { state: 'visible' });
      ok(/Submit for Approval/.test(await pl.page.textContent('#fe-save-btn')) && !(await pl.page.$('#fe-save-status')), `${label}: in a chronicle an edit is sent for approval`);
      await pl.page.fill('#fv-sire', 'Katherine'); await pl.page.waitForTimeout(1300);
      ok(!(await pl.page.api('GET', `/api/characters/${id}`)).b.vampire.sire, `${label}: nothing is saved until it is sent`);
      await pl.page.click('#fe-save-btn');
      await pl.page.waitForSelector('.sheet-pending-edit-notice', { state: 'visible' });
      ok(await pl.page.$eval('.sheet-edit-btn', b => b.disabled), `${label}: sent to the Storyteller, and waiting`);
      await st.page.evaluate(([cid, id]) => App.viewMemberCharacter(cid, id), [chron.id, id]);
      await st.page.click('.st-pe-approve-btn'); await st.page.waitForFunction(() => /Katherine/.test(document.querySelector('.char-sheet')?.textContent || ''));
      ok(true, `${label}: approved, it is on the sheet`);
      // The Storyteller's own edit saves as they go
      await st.page.click('#sheet-st-edit'); await st.page.waitForSelector('#page-free-edit.active #fv-haven', { state: 'visible' });
      await st.page.fill('#fv-haven', 'A loft'); await st.page.click('#fe-save-btn');
      await sheetUp(st.page); await st.page.waitForFunction(() => /A loft/.test(document.querySelector('.char-sheet')?.textContent || ''));
      ok(await st.page.isVisible('.st-xp-panel'), `${label}: the Storyteller’s edit saves, and returns to their view`);

      // Stand-alone: Free Build like any kind, own experience, PDF, sharing
      await pl.page.evaluate(() => App.startNewCharacter());
      await pl.page.click('#ct-standalone');
      await pl.page.click('.char-type-card[data-char-type="vampire"]');
      await pl.page.click('.build-mode-card[data-build-mode="free"]');
      await pl.page.fill('#fbuild-name', 'Solo');
      await pl.page.click('#modal-confirm');
      await pl.page.waitForSelector('#page-free-edit.active.vampire-skin #fv-clan', { state: 'visible' });
      await pl.page.selectOption('#fv-clan', 'gangrel'); await pl.page.waitForTimeout(200);
      const pdot = async (path, n) => { const sel = `#free-edit-content [data-vdot="${path}"] .dot[data-val="${n}"]`; await pl.page.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await pl.page.click(sel); await pl.page.waitForTimeout(120); };
      await pdot('disciplines.protean', 3);
      ok((await pl.page.$$('#free-edit-content [data-vdot="disciplines.protean"] .dot.filled')).length === 3, `${label}: Free Build sets a Discipline`);
      await pl.page.click('#fe-save-btn');
      await sheetUp(pl.page);
      await pl.page.waitForFunction(() => /Protean/.test(document.querySelector('.char-sheet')?.textContent || ''));
      const soloId = await pl.page.evaluate(() => Sheet.char.id);
      await pl.page.click('#sheet-adv-btn'); await pl.page.click('#btn-award-xp');
      await pl.page.fill('#award-xp-amount', '5'); await pl.page.click('#modal-confirm');
      await pl.page.waitForFunction(() => document.querySelector('.adv-xp-num')?.textContent === '5');
      await pl.page.click('.adv-raise-btn[data-key="attrs.strength"]');
      await pl.page.waitForFunction(() => document.querySelector('.adv-xp-num')?.textContent === '1');
      await pl.page.click('#btn-adv-back'); await sheetUp(pl.page);
      ok(/5 earned · 4 spent/.test(await pl.page.textContent('.sheet-xp-tracker')), `${label}: stand-alone, it spends its own experience`);
      await pl.page.click('#sheet-more-btn');
      const [dl] = await Promise.all([pl.page.waitForEvent('download'), pl.page.click('[data-sheet-act="pdf"]')]);
      ok(/Solo - V20 Character Sheet\.pdf/.test(dl.suggestedFilename()), `${label}: a V20 PDF (${dl.suggestedFilename()})`);
      await shot(pl.page, '4-standalone');
      if (label === 'mobile') {
        const wide = await pl.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        ok(wide <= 1, `${label}: the sheet fits a phone (overflow ${wide}px)`);
      }
      const { token } = (await pl.page.api('POST', `/api/share/${soloId}`)).b;
      const guest = await ctxFor(label + ' guest', viewport);
      await guest.page.goto(`${base}/s/${token}`); await sheetUp(guest.page);
      ok(/Protean/.test(await guest.page.textContent('.char-sheet')) && !(await guest.page.$('.sheet-edit-link')), `${label}: a share link shows the vampire sheet, read only`);
      await guest.ctx.close();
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
