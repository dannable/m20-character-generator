// End-to-end test for the character creator flow (UX pass 2026-12, phase 4A):
// Next shows what's missing, Finalize waits for everything and reports the
// server's own refusal, drafts that save themselves to the server (a new one
// once it has a name), the leave guard + local copy/restore, a nameless draft
// saved on leaving, the phone "3 / 7" counter, list search, and step titles
// whose number matches the sidebar.
// Usage: node tools/creator-flow-ui-test.js [app dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'creator-flow-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-creator-flow', ADMIN_USERNAME: 'cf', ADMIN_EMAIL: 'cf@example.test', ADMIN_PASSWORD: 'pw-creator-flow' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label) => {
    const ctx = await browser.newContext({ viewport });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.active = () => p.evaluate(() => document.querySelector('.page.active')?.id);
    p.step = () => p.evaluate(() => Creator.step);
    p.title = () => p.evaluate(() => document.querySelector('#step-content .step-title')?.textContent.trim());
    return p;
  };
  const signIn = async p => {
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'cf', password: 'pw-creator-flow' })).s === 200, 'signs in');
    await p.goto(base + '/'); await p.waitForTimeout(1000);
    await p.evaluate(() => localStorage.clear());
  };
  const startNew = async (p, type) => { await p.evaluate(t => App.newCharacterOfType(t), type); await p.waitForSelector('#page-creator.active'); await p.waitForTimeout(300); };

  try {
    const d = await page({ width: 1280, height: 800 }, 'desktop');
    await signIn(d);

    // ── 1. Next shows what's missing ──
    await startNew(d, 'awakened');
    ok(await d.title() === 'Step I · Concept & Identity', 'Mage step title carries the sidebar number');
    await d.click('#btn-next'); await d.waitForTimeout(400);
    ok(await d.step() === 0, 'Next on an incomplete step stays put');
    ok(await d.isVisible('#creator-alerts .cr-missing'), 'a what-is-missing summary appears');
    const missingTxt = await d.textContent('#creator-alerts .cr-missing');
    ok(/Enter a name/.test(missingTxt) && /Choose an Essence/.test(missingTxt), 'it lists the missing items');
    ok(await d.evaluate(() => document.activeElement?.classList.contains('cr-missing')), 'the summary takes focus');
    const top = await d.evaluate(() => document.querySelector('#creator-alerts .cr-missing').getBoundingClientRect().top);
    ok(top >= 0 && top < 800, 'the summary is scrolled into view');
    await d.click('#creator-alerts .cr-missing-continue'); await d.waitForTimeout(400);
    ok(await d.step() === 1, 'Continue anyway goes on');
    ok(!(await d.isVisible('#creator-alerts .cr-missing')), 'the summary does not follow to the next step');
    ok(await d.title() === 'Step II · Attributes', 'step II title');
    await d.click('#btn-next'); await d.waitForTimeout(300);
    ok(/Attribute points left in Physical/.test(await d.textContent('#creator-alerts')), 'attribute shortfall is named per category');
    await d.click('#btn-next'); await d.waitForTimeout(400);
    ok(await d.step() === 2, 'a second Next continues anyway');

    // ── 5. Search: backgrounds, instruments, archetypes ──
    await d.evaluate(() => Creator.goToStep(3)); await d.waitForTimeout(300);
    ok(await d.title() === 'Step IV · Advantages', 'step IV title matches the sidebar label');
    const bgAll = await d.$$eval('#bg-rows .attr-row', r => r.length);
    await d.fill('#step-content .cr-search-input', 'mentor'); await d.waitForTimeout(150);
    const bgShown = await d.$$eval('#bg-rows .attr-row', r => r.filter(x => x.offsetParent).length);
    ok(bgAll > 5 && bgShown >= 1 && bgShown < bgAll, `background search filters (${bgShown} of ${bgAll})`);
    ok(/of/.test(await d.textContent('#step-content .cr-search-count')), 'the search shows a match count');
    await d.click('#bg-rows .attr-row:not(.cr-search-hidden) .dot[data-val="2"]'); await d.waitForTimeout(300);
    ok(await d.inputValue('#step-content .cr-search-input') === 'mentor', 'the query survives a dot click');
    await d.fill('#step-content .cr-search-input', 'zzzqqq'); await d.waitForTimeout(150);
    ok(await d.isVisible('#step-content .cr-search-empty'), 'no matches says so');
    await d.press('#step-content .cr-search-input', 'Escape');
    ok(await d.$$eval('#bg-rows .attr-row', r => r.every(x => x.offsetParent)), 'Escape clears the search');

    await d.evaluate(() => { Creator.char.focus_mode = 'core'; Creator.goToStep(4); }); await d.waitForTimeout(300);
    const instAll = await d.$$eval('#instrument-list .instrument-item', r => r.length);
    await d.fill('#step-content .cr-search-input', 'blood'); await d.waitForTimeout(150);
    const instShown = await d.$$eval('#instrument-list .instrument-item', r => r.filter(x => x.offsetParent).length);
    ok(instAll > 10 && instShown >= 1 && instShown < instAll, `instrument search filters (${instShown} of ${instAll})`);

    await d.evaluate(() => Creator.goToStep(0)); await d.waitForTimeout(300);
    const archAll = await d.$$eval('#archetype-grid > *', r => r.length);
    await d.fill('#step-content .cr-search-input', 'visionary'); await d.waitForTimeout(150);
    const archShown = await d.$$eval('#archetype-grid > *', r => r.filter(x => x.offsetParent).length);
    ok(archAll > 10 && archShown >= 1 && archShown < archAll, `archetype search filters (${archShown} of ${archAll})`);

    // ── 3. Saving as you go: local copy, nameless leave guard, server autosave, restore ──
    ok(await d.evaluate(() => Creator.isDirty()), 'edits make the creator dirty');
    await d.waitForTimeout(500);
    const keys = await d.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('chantry-creator-autosave-')));
    ok(keys.some(k => /new-awakened$/.test(k)), 'the new character is kept locally');
    ok(/Saves once named/.test(await d.textContent('#cr-save-status')), 'a new character waits for a name before saving');
    ok(await d.isHidden('#btn-save'), 'there is no Save Draft button: Finalize only appears once everything is done');
    await d.click('#nav-dashboard'); await d.waitForTimeout(800);
    ok(await d.active() === 'page-creator' && await d.textContent('#modal-title') === 'Leave without saving?', 'leaving a nameless character asks first');
    await d.click('#modal-overlay .modal-footer .btn-ghost'); await d.waitForTimeout(300);
    ok(await d.active() === 'page-creator', 'Stay stays');
    // Save draft and leave, without a name
    ok(!(await d.evaluate(() => Creator.char.name)), 'no name yet');
    await d.click('#nav-dashboard'); await d.waitForTimeout(600);
    const saveResp = d.waitForResponse(r => r.url().endsWith('/api/characters') && r.request().method() === 'POST');
    await d.click('#modal-confirm');
    const saved = await (await saveResp).json();
    ok(saved.id && saved.name === 'Unnamed character' && saved.is_draft, 'Save draft and leave saves without a name (placeholder name)');
    await d.waitForTimeout(800);
    ok(await d.active() === 'page-dashboard', 'and leaves');
    ok(await d.evaluate(() => !Object.keys(localStorage).some(k => k.startsWith('chantry-creator-autosave-'))), 'saving clears the local copy');

    // reopen: a draft saves itself
    await d.evaluate(id => App.editCharacter(id), saved.id); await d.waitForSelector('#page-creator.active'); await d.waitForTimeout(400);
    ok(await d.inputValue('#f-name') === '', 'the placeholder name shows blank in the creator');
    const put = d.waitForResponse(r => r.url().endsWith(`/api/characters/${saved.id}`) && r.request().method() === 'PUT', { timeout: 5000 });
    await d.fill('#f-name', 'Zed Saved'); await d.press('#f-name', 'Tab');
    ok((await put).ok(), 'a change saves itself to the server');
    await d.waitForTimeout(300);
    ok(!(await d.evaluate(() => Creator.isDirty())) && /Draft saved/.test(await d.textContent('#cr-save-status')), 'the status says it is saved');
    ok((await d.api('GET', `/api/characters/${saved.id}`)).b.name === 'Zed Saved', 'the server has the change');
    ok(new RegExp(`/c/${saved.id}/build`).test(await d.evaluate(() => location.pathname)), 'the address names the draft');
    await d.click('#nav-dashboard'); await d.waitForTimeout(800);
    ok(await d.active() === 'page-dashboard', 'a saved draft leaves without asking');

    // the server refuses: the status says so, leaving keeps a copy, reopening offers it
    await d.evaluate(id => App.editCharacter(id), saved.id); await d.waitForSelector('#page-creator.active'); await d.waitForTimeout(400);
    await d.route(`**/api/characters/${saved.id}`, route => route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The Chantry is closed' }) })
      : route.continue());
    await d.fill('#f-name', 'Zed Restored'); await d.press('#f-name', 'Tab'); await d.waitForTimeout(2200);
    ok(/Not saved/.test(await d.textContent('#cr-save-status')) && await d.evaluate(() => Creator.isDirty()), 'a refused save shows Not saved, and stays dirty');
    ok(/Chantry is closed/.test(await d.getAttribute('#cr-save-status .cr-save-retry', 'title')), 'with the server\'s reason');
    await d.click('#nav-dashboard'); await d.waitForTimeout(1200);
    ok(await d.active() === 'page-dashboard', 'leaving does not ask: it tries once more and goes');
    await d.unroute(`**/api/characters/${saved.id}`);
    await d.evaluate(id => App.editCharacter(id), saved.id); await d.waitForSelector('#page-creator.active'); await d.waitForTimeout(400);
    ok(await d.isVisible('#creator-alerts .cr-restore'), 'reopening offers the unsaved copy');
    await d.click('#creator-alerts .cr-restore-yes'); await d.waitForTimeout(300);
    ok(await d.inputValue('#f-name') === 'Zed Restored', 'Restore brings the edits back');
    // beforeunload is armed while dirty
    const prevented = await d.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    ok(prevented, 'the browser is asked to warn before unloading');
    await d.waitForTimeout(1500);
    ok((await d.api('GET', `/api/characters/${saved.id}`)).b.name === 'Zed Restored' && !(await d.evaluate(() => Creator.isDirty())), 'and the restored edits save themselves');
    await d.fill('#f-name', 'Zed Late'); await d.press('#f-name', 'Tab');

    // a named new character saves itself the first time too
    const n = await page({ width: 1280, height: 800 }, 'named');
    await signIn(n);
    await startNew(n, 'sorcerer');
    const post = n.waitForResponse(r => r.url().endsWith('/api/characters') && r.request().method() === 'POST', { timeout: 5000 });
    await n.fill('#f-name', 'Nadia'); await n.press('#f-name', 'Tab');
    const made = await (await post).json();
    ok(made.id && made.name === 'Nadia' && made.is_draft === 1, 'naming a new character saves it as a draft');
    await n.waitForTimeout(400);
    ok(await n.evaluate(id => Creator.editId === id, made.id), 'and the creator goes on with that draft');
    await n.evaluate(() => Creator.goToStep(1)); await n.waitForTimeout(300);
    await n.click('#step-content .dot[data-val="3"]'); await n.waitForTimeout(2000);
    const list = (await n.api('GET', '/api/characters')).b;
    ok(Array.isArray(list) && list.filter(c => c.name === 'Nadia').length === 1, 'later saves update it, not a second copy');
    await n.context().close();

    // ── 2. Finalize: lists everything missing, disabled, server error shown ──
    await d.waitForTimeout(1600);
    await d.evaluate(() => Creator.goToStep(Creator._steps().length - 1)); await d.waitForTimeout(400);
    ok(await d.title() === 'Step VII · Finishing Touches', 'step VII title');
    ok(await d.isDisabled('#btn-next'), 'Finalize is disabled while items are missing');
    const fin = await d.textContent('#creator-alerts .cr-finalize-list');
    ok(/Step II · Attributes/.test(fin) && /Step VI · Spheres/.test(fin) && /Choose an Essence/.test(fin), 'the finalize checklist covers every step');
    await d.click('#creator-alerts [data-goto-step="5"]'); await d.waitForTimeout(300);
    ok(await d.step() === 5, 'the checklist links to the step');
    await d.evaluate(() => { Creator.getStepIncomplete = () => []; Creator.goToStep(Creator._steps().length - 1); }); await d.waitForTimeout(400);
    ok(!(await d.isDisabled('#btn-next')), 'Finalize enables once nothing is missing');
    await d.route('**/api/characters/*', route => route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The moon is in the wrong house' }) })
      : route.continue());
    await d.click('#btn-next'); await d.waitForSelector('.fin-overlay');
    await d.click('.fin-confirm-btn'); await d.waitForTimeout(600);
    ok(await d.isVisible('.fin-error') && /moon is in the wrong house/.test(await d.textContent('.fin-error')), 'a refused finalize shows the server\'s reason');
    ok(await d.active() === 'page-creator' && await d.evaluate(() => Creator.char.is_draft === 1), 'the character stays a draft');
    await d.click('.fin-cancel-btn');
    await d.unroute('**/api/characters/*');

    // ── 7. Titles for Mortal and Sorcerer ──
    await d.evaluate(() => { Creator._markClean(); });
    await startNew(d, 'mortal');
    await d.evaluate(() => Creator.goToStep(3)); await d.waitForTimeout(300);
    ok(await d.title() === 'Step IV · Advantages & Virtues', 'mortal step IV title');
    ok(await d.isVisible('#step-content .cr-search-input'), 'mortal backgrounds have a search');
    await d.evaluate(() => Creator.goToStep(4)); await d.waitForTimeout(300);
    ok(await d.title() === 'Step V · Finishing Touches', 'mortal step V title');
    ok(await d.$$eval('#step-content details.fb-details', e => e.length) >= 7 && await d.isVisible('#f-notes') && /Character Summary/.test(await d.textContent('#step-content')), 'mortal Finishing has the Mage structure (sections, notes, summary)');
    await d.evaluate(() => { Creator._markClean(); });
    await startNew(d, 'sorcerer');
    await d.evaluate(() => Creator.goToStep(3)); await d.waitForTimeout(300);
    ok(await d.title() === 'Step IV · Backgrounds', 'sorcerer step IV title');
    await d.evaluate(() => Creator.goToStep(5)); await d.waitForTimeout(300);
    ok(await d.title() === 'Step VI · Finishing Touches' && await d.isVisible('#f-notes') && /Character Summary/.test(await d.textContent('#step-content')), 'sorcerer Finishing has notes and summary');
    await d.evaluate(() => { Creator._markClean(); });

    // ── 4. Phone progress counter ──
    const m = await page({ width: 390, height: 844 }, 'phone');
    await signIn(m);
    await startNew(m, 'awakened');
    ok(await m.isVisible('#step-progress') && (await m.textContent('#step-progress')).replace(/\s/g, '') === '1/7', 'phone stepper shows 1 / 7');
    await m.click('#btn-next'); await m.waitForTimeout(400);
    const box = await m.evaluate(() => { const r = document.querySelector('#creator-alerts .cr-missing').getBoundingClientRect(); return { top: r.top, h: innerHeight }; });
    ok(box.top >= 0 && box.top < box.h, 'phone: the summary is in view');
    await m.click('#creator-alerts .cr-missing-continue'); await m.waitForTimeout(400);
    ok((await m.textContent('#step-progress')).replace(/\s/g, '') === '2/7', 'phone stepper counts on (2 / 7)');
    const counterRight = await m.evaluate(() => { const r = document.getElementById('step-progress').getBoundingClientRect(); return r.right <= innerWidth && r.width > 0; });
    ok(counterRight, 'the counter fits on the bar');
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll in the creator');
    const desk = await d.evaluate(() => getComputedStyle(document.getElementById('step-progress')).display);
    ok(desk === 'none', 'the counter is phone-only');
  } catch (e) {
    fails++; console.log('FAIL exception', e);
  } finally {
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log(fails ? `\n${fails} failure(s)` : '\nall passed');
    if (fails && process.env.DEBUG) console.log(out);
    process.exit(fails ? 1 : 0);
  }
})();
