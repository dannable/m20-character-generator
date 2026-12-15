// Custom Wonders in the Grimoire: create, edit, delete, kept after a reload, and
// only their owner's. An unknown /api address answers with JSON, not the page.
// Usage: node tools/custom-wonders-ui-test.js [app dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wonders-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-custom-wonders', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const browser = await chromium.launch(); const errors = [];
  const user = async name => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; }, [m, u, b]);
    await page.goto(base + '/');
    await page.api('POST', '/api/auth/signup', { username: name, email: `${name}@example.test`, password: 'pw-test-test' });
    return page;
  };
  const grimoire = async page => {
    await page.goto(base + '/grimoire'); await page.waitForSelector('[data-tab="wonders"]');
    await page.click('[data-tab="wonders"]'); await page.waitForSelector('#gwonder-new-btn', { state: 'visible' });
  };
  const listed = page => page.$$eval('.bg-item-custom .bg-item-name', e => e.map(x => x.textContent.replace('CUSTOM', '').trim()));
  try {
    const a = await user('maker');
    await grimoire(a);
    await a.click('#gwonder-new-btn');
    await a.selectOption('#gwonder-form-top [data-wd="type"]', '');   // no particular kind: just a name, a price and a description
    await a.fill('#gwonder-form-top .gmf-f-name', 'Brass Compass'); await a.fill('#gwonder-form-top .gwonder-f-level', '4');
    await a.fill('#gwonder-form-top .gmf-f-desc', 'Points at what you lost.');
    await a.click('#gwonder-form-top .gmf-save-btn');
    await a.waitForSelector('.bg-item-custom');
    ok((await listed(a)).join() === 'Brass Compass', 'a custom Wonder saves and is listed');
    await grimoire(a);
    ok((await listed(a)).join() === 'Brass Compass', 'it is still there after a reload');
    await a.click('.wonder-edit-btn'); await a.fill('#gwonder-form .gmf-f-name', 'Silver Compass'); await a.click('#gwonder-form .gmf-save-btn');
    await a.waitForFunction(() => /Silver Compass/.test(document.querySelector('.bg-item-custom')?.textContent || ''));
    const item = (await a.api('GET', '/api/custom/wonders')).b.items[0];
    ok(item.name === 'Silver Compass' && item.level === 4 && item.description === 'Points at what you lost.', 'an edit is kept');
    ok(await a.evaluate(() => getMergedWonders().some(w => w.name === 'Silver Compass' && w._custom)), 'the character’s Wonder picker offers it');
    ok((await a.api('POST', '/api/custom/wonders', { name: '  ' })).s === 400, 'a nameless Wonder is refused');

    const b = await user('other');
    ok((await b.api('GET', '/api/custom/wonders')).b.items.length === 0, 'another player doesn’t see it');
    ok((await b.api('PUT', `/api/custom/wonders/${item.id}`, { name: 'Mine' })).s === 404 && (await b.api('DELETE', `/api/custom/wonders/${item.id}`)).s === 404, 'nor change or delete it');
    for (const m of ['GET', 'POST']) { const r = await b.api(m, '/api/no-such-thing'); ok(r.s === 404 && r.b?.error, `an unknown API address answers ${m} with a JSON 404`); }
    ok((await fetch(base + '/grimoire')).ok && /<html/i.test(await (await fetch(base + '/grimoire')).text()), 'pages still open by address');

    await a.click('.wonder-del-btn');
    await a.waitForFunction(() => !document.querySelector('.bg-item-custom'));
    ok((await a.api('GET', '/api/custom/wonders')).b.items.length === 0, 'it can be deleted');
  } catch (e) { fails++; console.log('FAIL exception', e.message.split('\n')[0]); }
  finally {
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await browser.close(); srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1200));
    console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
  }
})();
