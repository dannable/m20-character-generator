// End-to-end test for starter cities (WEB-PLAN-2026-12-04.md, step 7d): "A
// starter city" in the new-setting dialog shows the cities as cards (the game
// lines field steps aside), refuses to go on without a choice, and builds the
// chosen city into the new setting's Web; the same from a chronicle's "Create
// a new setting", and on a phone.
// Starts the real server on a throwaway database and drives it in Chromium.
// Usage: node tools/setting-starters-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 25000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-starters-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-starters', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-starter-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label, mobile = false) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', isMobile: mobile, hasTouch: mobile });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.over = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  try {
    for (const [label, vp, mobile] of [['desktop', { width: 1440, height: 1000 }, false], ['phone', { width: 390, height: 844 }, true]]) {
      const p = await page(vp, label, mobile);
      await p.goto(base + '/');
      if (label === 'desktop') ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-starter-test' })).s === 200, 'ST signs in');
      else await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-starter-test' });
      await p.goto(base + '/'); await p.waitForSelector('#btn-new-setting');
      await p.click('#btn-new-setting'); await p.waitForSelector('#ns-name');
      await p.fill('#ns-name', `Gary ${label}`); await p.fill('#ns-year', '2001');
      ok(!(await p.isVisible('#ns-cities')), `${label}: the cities stay hidden until "A starter city" is chosen`);
      await p.check('input[name="ns-start"][value="city"]');
      await p.waitForSelector('#ns-cities .setting-starter');
      const titles = await p.$$eval('#ns-cities .setting-starter-title', t => t.map(x => x.textContent));
      ok(titles.length === 4 && titles.includes('Crossroads') && titles.includes('The last caern in the valley'), `${label}: four starter cities are shown (${titles.join(', ')})`);
      ok(!(await p.isVisible('.setting-start-lines')), `${label}: the game lines step aside: a starter brings its own`);
      ok(/factions · .* people · .* places · .* plots/.test(await p.textContent('#ns-cities .setting-starter')), `${label}: each card says what is in it`);
      ok((await p.over()) <= 1, `${label}: no sideways scroll`);
      ok(await p.$eval('#ns-cities', b => b.previousElementSibling?.querySelector('input')?.value === 'city'), `${label}: the cities sit right under "A starter city"`);
      const vis = await p.$eval('#ns-cities .setting-starter', el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; });
      ok(vis, `${label}: the first city is in view`);
      await p.shot('dialog');
      await p.click('#modal-confirm'); await p.waitForTimeout(300);
      ok(await p.isVisible('#ns-name') && /Choose a starter city/.test(await p.textContent('body')), `${label}: Create without a city says to choose one`);
      await p.click('#ns-cities .setting-starter:has-text("Crossroads")');
      ok(await p.$eval('#ns-cities .setting-starter:has-text("Crossroads")', l => l.classList.contains('active')), `${label}: the chosen card is marked`);
      // Switching away and back keeps the list
      await p.check('input[name="ns-start"][value="empty"]');
      ok(!(await p.isVisible('#ns-cities')) && await p.isVisible('.setting-start-lines'), `${label}: another choice hides the cities and brings the lines back`);
      await p.check('input[name="ns-start"][value="city"]');
      ok(await p.isChecked('#ns-cities input[value="crossroads"]'), `${label}: and the choice is kept`);
      await p.click('#modal-confirm');
      if (label === 'desktop') {
        await p.waitForSelector('#web-nodes .web-node', { timeout: 15000 });
        await p.waitForTimeout(400);
        const n = await p.$$eval('#web-nodes .web-node', ns => ns.length);
        ok(n === 17, `${label}: the Web opens with the city on it (${n} nodes)`);
        ok(/Hal Dunmore/.test(await p.textContent('#web-nodes')) && /Started from “Crossroads”/.test(await p.textContent('body')), `${label}: the people are there, and a note says where they came from`);
        const sid0 = await p.evaluate(() => SettingUI._c.id);
        const lay = (await p.api('GET', `/api/living-settings/${sid0}/setting`)).b.layout;
        const same = await p.evaluate(rows => rows.every(r => { const q = SettingUI._web.pos.get(r.kind + ':' + r.id); return q && Math.abs(q.x - r.x) < 0.5 && Math.abs(q.y - r.y) < 0.5; }), lay);
        ok(lay.length === 17 && same, `${label}: the map opens with the hand-placed layout, not a fresh one`);
        await p.shot('web');
      } else {
        await p.waitForSelector('.web-ph-row, #web-nodes .web-node', { timeout: 15000 });
        ok(/Hal Dunmore/.test(await p.textContent('body')), `${label}: the list shows the city`);
        ok((await p.over()) <= 1, `${label}: no sideways scroll on the Web`);
        await p.shot('web');
      }
      const mine = (await p.api('GET', '/api/living-settings')).b.find(s => s.name === `Gary ${label}`);
      ok(mine && mine.year === '2001', `${label}: the setting keeps the name and year given`);

      // ── From a chronicle: Create a new setting ──
      if (label === 'desktop') {
        const chron = (await p.api('POST', '/api/chronicles', { name: 'Valley Nights', year: '1998' })).b;
        await p.goto(`${base}/chronicles/${chron.id}`); await p.waitForTimeout(800);
        await p.evaluate(id => Chronicle.showDetail(id).then(() => SettingUI._linkDialog({ id, name: 'Valley Nights', setting: '', year: '1998' })), chron.id);
        await p.waitForSelector('#sl-start', { state: 'attached' });
        if (await p.$('input[name="sl-mode"][value="new"]')) await p.check('input[name="sl-mode"][value="new"]');
        await p.fill('#sl-name', 'Harlan County'); await p.fill('#sl-year', '1998');
        await p.check('input[name="sl-start"][value="city"]'); await p.waitForSelector('#sl-cities .setting-starter');
        await p.click('#sl-cities .setting-starter:has-text("The last caern in the valley")');
        await p.click('#modal-confirm');
        await p.waitForSelector('#web-nodes .web-node', { timeout: 15000 });
        ok(/Sees-Three-Winters/.test(await p.textContent('#web-nodes')), 'chronicle: Create a new setting from a starter city opens its Web');
        const s = (await p.api('GET', '/api/living-settings')).b.find(x => x.name === 'Harlan County');
        ok(s && s.chronicles.some(c => c.id === chron.id), 'chronicle: the new setting is attached to the chronicle');
      }
    }
    console.log(errors.length ? errors.join('\n') : 'no page errors');
    ok(!errors.length, 'no page errors');
  } catch (e) { fails++; console.log('FAIL exception', e.stack); console.log(out.slice(-2000)); }
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
