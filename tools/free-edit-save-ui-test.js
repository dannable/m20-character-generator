// Free Edit saves itself (builder standard, phase 3): a character nobody has to
// approve is saved as you type; only changed fields are sent; leaving keeps the
// last change; failures are shown and retried; Undo changes restores the sheet.
// Usage: node tools/free-edit-save-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'free-edit-save-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-free-edit-save', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const ctxFor = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of (40[01349]|500)/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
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
      const { ctx, page } = await ctxFor(label, viewport);
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
      await page.api('POST', '/api/auth/signup', { username: `pl_${label}`, email: `pl_${label}@example.test`, password: 'pw-pl-test' });
      const made = await page.api('POST', '/api/characters', { name: 'Iris', character_type: 'awakened', concept: 'Cartographer', affiliation: 'Traditions', tradition: 'Verbena', is_draft: 0 });
      const id = made.b.id;
      await page.goto(base + '/'); await ready(page);
      const get = async () => (await page.api('GET', `/api/characters/${id}`)).b;
      const status = t => page.waitForFunction(t => document.querySelector('#fe-save-status')?.textContent.includes(t), t, { timeout: 8000 });
      const sent = []; page.on('request', r => { if (/edit-request$/.test(r.url())) sent.push(JSON.parse(r.postData()).proposed); });
      const open = async () => { await page.evaluate(id => App.editCharacter(id), id); await page.waitForSelector('#page-free-edit.active [data-fe-field="concept"]', { state: 'visible' }); };
      const concept = v => page.fill('[data-fe-field="concept"]', v);

      await open(); await page.waitForTimeout(1200);
      ok(sent.length === 0, `${label}: opening the page saves nothing`);
      await concept('Thief'); await status('Unsaved'); await status('✓ Saved');
      ok((await get()).concept === 'Thief', `${label}: a mage’s edit saves by itself`);
      ok(sent.length === 1 && Object.keys(sent[0]).sort().join() === 'concept,name', `${label}: only what changed is sent (${Object.keys(sent[0] || {})})`);
      const bar = await page.$eval('#fe-save-btn', e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === t; });
      ok(bar, `${label}: Done is in reach`);
      await shot('1-saved');

      // Leaving at once keeps the last change
      await concept('Navigator'); await page.click('#fe-save-btn');
      await page.waitForSelector('#page-sheet.active .char-sheet', { state: 'visible' });
      ok(/Navigator/.test(await page.textContent('.char-sheet')) && (await get()).concept === 'Navigator', `${label}: Done waits for the last change`);
      await open(); await concept('Pilot'); await page.evaluate(() => App.showDashboard());
      await page.waitForTimeout(900);
      ok((await get()).concept === 'Pilot', `${label}: leaving another way saves too`);

      // A save that fails says so, and can be retried
      await open();
      await page.route('**/edit-request', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"disk full"}' }));
      await concept('Lost'); await status('Not saved');
      await page.click('#fe-save-btn'); await page.waitForTimeout(400);
      ok(await page.isVisible('#page-free-edit') && (await page.inputValue('[data-fe-field="concept"]')) === 'Lost', `${label}: a failed save keeps the page and what was typed`);
      await page.unroute('**/edit-request');
      await page.click('.cr-save-retry'); await status('✓ Saved');
      ok((await get()).concept === 'Lost', `${label}: Retry saves it`);

      // One field of a pair: Free Build stays Free Build when only its freebies switch changes
      const fb = (await page.api('POST', '/api/characters', { name: 'Free', character_type: 'awakened', build_mode: 'free', build_freebies: 1, is_draft: 0 })).b;
      await page.api('POST', `/api/characters/${fb.id}/edit-request`, { proposed: { name: 'Free', build_freebies: 0 } });
      const fb2 = (await page.api('GET', `/api/characters/${fb.id}`)).b;
      ok(fb2.build_mode === 'free' && fb2.build_freebies === 0, `${label}: a partial save keeps the build mode (${fb2.build_mode}, ${fb2.build_freebies})`);

      // No blank names; Undo changes goes back to how the page opened
      await page.fill('[data-fe-field="name"]', ''); await status('Saves once named'); await page.waitForTimeout(1100);
      ok((await get()).name === 'Iris', `${label}: a blank name isn't saved`);
      await page.click('#fe-undo-btn'); await status('✓ Saved'); await page.waitForTimeout(300);
      const b = await get();
      ok(b.name === 'Iris' && b.concept === 'Pilot' && await page.isDisabled('#fe-undo-btn'), `${label}: Undo changes puts back how it was (${b.concept})`);
      if (label === 'mobile') ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, `${label}: fits a phone`);
      await ctx.close();
    }
  } catch (e) { fails++; console.log('FAIL exception', e.message.split('\n')[0], e.stack.split('\n').find(l => /free-edit-save-ui-test.js:/.test(l))); }
  finally {
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''}`);
    await browser.close(); srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1500));
    console.log(fails ? `${fails} failed` : 'All passed');
    process.exit(fails ? 1 : 0);
  }
})();
