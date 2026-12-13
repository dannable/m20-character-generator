// End-to-end test for keyboard and screen-reader support (UX pass, phase 4D):
// dot ratings as sliders (one tab stop, Arrow keys / Home / End, read-only
// groups as images), the creator's step list (buttons, aria-current, a hidden
// "incomplete"), and the sheet's tracks (health boxes, damage type, spent
// Willpower, the Quintessence steppers). Mouse clicks must behave as before.
// Usage: node tools/a11y-controls-ui-test.js [app dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-controls-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-a11y-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-a11y-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    const api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    const focused = () => p.evaluate(() => {
      const a = document.activeElement;
      return { label: a?.getAttribute('aria-label'), role: a?.getAttribute('role'), now: a?.getAttribute('aria-valuenow'),
        cls: a?.className?.baseVal ?? a?.className, step: a?.dataset?.step, text: a?.textContent?.trim() };
    });
    const press = async k => { await p.keyboard.press(k); await p.waitForTimeout(120); };

    await p.goto(base + '/');
    ok((await api('POST', '/api/auth/login', { username: 'st', password: 'pw-a11y-test' })).s === 200, 'signs in');

    // ── Creator: the step list ──
    await p.goto(base + '/new'); await p.waitForSelector('#ct-standalone', { state: 'visible' }); await p.click('#ct-standalone');
    await p.waitForSelector('.char-type-card[data-char-type="awakened"]', { state: 'visible' });
    await p.click('.char-type-card[data-char-type="awakened"]'); await p.waitForTimeout(400);
    await p.click('#modal-confirm'); await p.waitForTimeout(1000);
    const steps = await p.$$eval('#step-list .step-item', l => l.map(li => ({ role: li.getAttribute('role'), tab: li.tabIndex,
      cur: li.getAttribute('aria-current'), sr: li.querySelector('.sr-only')?.textContent || '' })));
    ok(steps.length >= 5 && steps.every(s => s.role === 'button' && s.tab === 0), 'every step is a focusable button');
    ok(steps[0].cur === 'step' && steps.slice(1).every(s => !s.cur), 'the current step carries aria-current="step"');
    ok(steps.slice(1, -1).every(s => s.sr === ' (incomplete)'), 'incomplete steps say so to screen readers');
    const srBox = await p.$eval('#step-list .step-item[data-step="1"] .sr-only', el => { const r = el.getBoundingClientRect(); return r.width <= 1 && r.height <= 1; });
    ok(srBox, '"incomplete" is visually hidden');
    const snap = await p.locator('#step-list').ariaSnapshot();
    ok(/button "II Attributes \(incomplete\)"/.test(snap), 'the accessibility tree names the step and its state');

    await p.focus('#step-list .step-item[data-step="0"]');
    await press('Tab');
    ok((await focused()).step === '1', 'Tab moves from one step to the next');
    await press('Enter'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => Creator.step) === 1, 'Enter on a step opens it');
    ok(await p.getAttribute('#step-list .step-item[data-step="1"]', 'aria-current') === 'step', 'aria-current follows the step');

    // ── Creator: attribute dots ──
    const str = '.attr-row[data-attr-id="strength"] .dots';
    const strAttrs = await p.$eval(str, g => ({ role: g.getAttribute('role'), label: g.getAttribute('aria-label'), tab: g.tabIndex,
      now: g.getAttribute('aria-valuenow'), max: g.getAttribute('aria-valuemax'), text: g.getAttribute('aria-valuetext'),
      dotTab: [...g.querySelectorAll('.dot')].some(d => d.tabIndex >= 0) }));
    ok(strAttrs.role === 'slider' && strAttrs.label === 'Strength' && strAttrs.tab === 0 && !strAttrs.dotTab, 'Strength is one slider tab stop');
    ok(strAttrs.now === '1' && strAttrs.max === '5' && strAttrs.text === '1 of 5', 'the slider reports "1 of 5"');
    ok(/slider "Strength"/.test(await p.locator('.attr-row[data-attr-id="strength"]').ariaSnapshot()), 'the accessibility tree has a Strength slider');
    const pts = () => p.$eval('.attr-block .attr-block-points .pts', e => +e.textContent);
    const pts0 = await pts();
    await p.focus(str);
    await press('ArrowRight');
    ok(await p.evaluate(() => Creator.char.strength) === 2, 'ArrowRight raises Strength');
    ok(await pts() === pts0 - 1, 'the points counter updates');
    let f = await focused();
    ok(f.label === 'Strength' && f.now === '2', 'focus stays on the slider and it reports the new value');
    await press('ArrowUp'); await press('End');
    ok(await p.evaluate(() => Creator.char.strength) === 5, 'End goes to the top');
    await press('ArrowLeft');
    ok(await p.evaluate(() => Creator.char.strength) === 4, 'ArrowLeft lowers it');
    await press('Home');
    ok(await p.evaluate(() => Creator.char.strength) === 1, 'Home goes to the minimum (Attributes stop at 1)');
    await press('ArrowDown');
    ok(await p.evaluate(() => Creator.char.strength) === 1, 'and never below it');
    await press('Tab');
    f = await focused();
    ok(f.role === 'slider' && f.label === 'Dexterity', 'Tab goes on to the next trait, not the next dot');

    // Mouse is unchanged: click sets, clicking the top dot steps down
    await p.click('.attr-row[data-attr-id="dexterity"] .dot[data-val="3"]'); await p.waitForTimeout(150);
    ok(await p.evaluate(() => Creator.char.dexterity) === 3, 'a click on the third dot sets 3');
    await p.click('.attr-row[data-attr-id="dexterity"] .dot[data-val="3"]'); await p.waitForTimeout(150);
    ok(await p.evaluate(() => Creator.char.dexterity) === 2, 'clicking the top dot steps down');
    ok(await p.getAttribute('.attr-row[data-attr-id="dexterity"] .dots', 'aria-valuenow') === '2', 'mouse changes reach aria-valuenow');

    // ── Creator: abilities can go to zero (two clicks under the hood) ──
    await p.focus('#step-list .step-item[data-step="2"]'); await press('Enter'); await p.waitForTimeout(300);
    const alert = '.attr-row[data-ability="alertness"] .dots';
    await p.focus(alert);
    await press('ArrowRight'); await press('ArrowRight');
    ok(await p.evaluate(() => Creator.char.talents.alertness) === 2, 'Alertness raised to 2 by keyboard');
    await press('Home');
    ok(await p.evaluate(() => Creator.char.talents.alertness || 0) === 0, 'Home clears it to 0');
    ok((await focused()).label === 'Alertness', 'focus is kept');

    // ── Sheet: tracks and read-only dots ──
    const ch = (await api('POST', '/api/characters', { name: 'Keyboard Kate', character_type: 'awakened', is_draft: 0,
      strength: 3, willpower: 5, quintessence: 2, paradox: 1 })).b;
    ok(!!ch.id, 'a finished character to view');
    await p.goto(`${base}/c/${ch.id}`); await p.waitForTimeout(1500);
    const roStr = await p.$$eval('#page-sheet .dots[role="img"]', l => l.map(g => g.getAttribute('aria-label')));
    ok(roStr.includes('Strength 3 of 5'), 'read-only Strength is an image named "Strength 3 of 5"');
    ok(await p.$$eval('#page-sheet .dots.readonly', l => l.every(g => !g.hasAttribute('tabindex'))), 'read-only dots are not tab stops');

    // Damage type
    const pressed = () => p.$$eval('.dmg-type-btn', l => l.map(b => b.getAttribute('aria-pressed')));
    ok((await pressed()).join() === 'true,false,false,false', 'Bashing starts pressed');
    await p.focus('.dmg-type-btn[data-dmg="lethal"]'); await press('Space');
    ok((await pressed()).join() === 'false,true,false,false', 'Space picks Lethal and aria-pressed follows');
    // Health boxes
    const hb = '.health-box[data-slot="0"]';
    ok(await p.getAttribute(hb, 'role') === 'button' && await p.getAttribute(hb, 'tabindex') === '0', 'health boxes are buttons');
    ok(await p.getAttribute('.health-box[data-slot="1"]', 'aria-label') === 'Hurt, −1, empty', 'a box is named "Hurt, −1, empty"');
    await p.focus(hb); await press('Enter');
    ok(await p.$eval(hb, b => b.classList.contains('dmg-lethal')), 'Enter on a box takes a level of Lethal');
    ok(await p.getAttribute(hb, 'aria-label') === 'Bruised, lethal', 'its name now says lethal');
    await press('Space');
    ok(await p.$eval('.health-box[data-slot="1"]', b => b.classList.contains('dmg-lethal')), 'Space takes another');
    // Spent Willpower
    const wp = '.wp-track-grid';
    ok(await p.getAttribute(wp, 'role') === 'slider' && await p.getAttribute(wp, 'aria-valuemax') === '5', 'spent Willpower is a slider up to the rating');
    await p.focus(wp); await press('ArrowRight'); await press('ArrowRight');
    ok(await p.$$eval('.wp-spent-box.spent', l => l.length) === 2, 'ArrowRight spends Willpower');
    ok(await p.getAttribute(wp, 'aria-valuetext') === '2 of 5 spent', 'and it reads "2 of 5 spent"');
    await press('Home');
    ok(await p.$$eval('.wp-spent-box.spent', l => l.length) === 0, 'Home recovers it all');
    await press('End');
    ok(await p.$$eval('.wp-spent-box.spent', l => l.length) === 5, 'End spends to the rating');
    // Quintessence / Paradox
    ok(await p.getAttribute('#btn-q-plus', 'aria-label') === 'Increase Quintessence' && await p.getAttribute('#btn-p-minus', 'aria-label') === 'Decrease Paradox', 'the ± buttons are named');
    ok(await p.getAttribute('#inp-q', 'aria-label') === 'Quintessence', 'the Quintessence field is named');
    const q0 = +(await p.inputValue('#inp-q'));
    await p.focus('#btn-q-plus'); await press('Enter'); await p.waitForTimeout(150);
    ok(+(await p.inputValue('#inp-q')) === q0 + 1, 'Enter on + gains Quintessence');
    ok(new RegExp(`Quintessence ${q0 + 1}, Paradox`).test(await p.getAttribute('#sheet-qp-wheel', 'aria-label')), 'the wheel is described');
    await p.waitForTimeout(600);

    // ── Free Edit: dots are sliders there too ──
    await p.goto(`${base}/c/${ch.id}/edit`); await p.waitForTimeout(1500);
    const feStr = '.fe-dots[data-fe-field="strength"]';
    ok(await p.getAttribute(feStr, 'role') === 'slider' && await p.getAttribute(feStr, 'aria-label') === 'Strength', 'Free Edit Strength is a slider');
    await p.focus(feStr); await press('ArrowRight');
    ok(await p.evaluate(() => FreeEdit.char.strength) === 4, 'ArrowRight raises it in Free Edit');

    // ── Grimoire filter: the grid re-renders on each change; focus must survive ──
    await p.goto(`${base}/grimoire`); await p.waitForTimeout(1500);
    const gs = '.g-sphere-row .g-sphere-dots[role="slider"]';
    if (await p.$(gs)) {
      const lbl = await p.getAttribute(gs, 'aria-label');
      await p.focus(gs); await press('ArrowRight'); await p.waitForTimeout(150);
      f = await focused();
      const rating = await p.evaluate(l => Grimoire.state.sphereFilters[l]?.rating || 0, lbl);
      // (The filter's own click handler is stacked once per search on main, so the
      // value it lands on can vary; what matters here is focus and a truthful value.)
      ok(f.label === lbl && f.role === 'slider', `focus stays on the ${lbl} filter through the grid re-render`);
      ok(f.now === String(rating), 'and the slider reports the filter actually applied');
    } else ok(false, 'Grimoire sphere filter dots are sliders');

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  } catch (e) {
    fails++; console.log('FAIL exception:', e.message);
  } finally {
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails && process.env.DEBUG) console.log(out);
    console.log(fails ? `${fails} failure(s)` : 'all passed');
    process.exit(fails ? 1 : 0);
  }
})();
