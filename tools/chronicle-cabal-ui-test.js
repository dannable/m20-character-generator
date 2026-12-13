// End-to-end UI test for a chronicle's own cabal (2026-12-13): the
// Storyteller ticks "Start a cabal" when creating a chronicle (outside any
// world); a player's character made with the join code is in it; the
// chronicle page marks it as the one new characters join and edits it there;
// the setting's Web shows it.
// Usage: node tools/chronicle-cabal-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chron-cabal-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-chron-cabal-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[0139]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    page.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return page;
  };
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const st = await mkPage(`${label}/st`, viewport);
      await st.goto(base + '/');
      await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      await st.reload(); await st.waitForFunction(() => !!App.currentUser);
      await st.evaluate(() => Chronicle.showCreate()); await st.waitForSelector('#chron-setting-choice');
      await st.fill('#chron-name', `Mystic Toronto ${label}`);
      await st.fill('#chron-setting', 'Toronto');
      ok(!(await st.isVisible('#chron-cabal-name')), `${label}: the cabal’s name waits for the box`);
      await st.check('#chron-cabal-on');
      ok(await st.isVisible('#chron-cabal-name'), `${label}: ticking “Start a cabal” asks for its name`);
      await st.click('#btn-save-chronicle'); await st.waitForTimeout(300);
      ok(!(await st.api('GET', '/api/chronicles')).b.some(c => c.name === `Mystic Toronto ${label}`), `${label}: it needs a name first`);
      await st.fill('#chron-cabal-name', 'The Lantern Society');
      await st.shot('1-create');
      await st.click('#btn-save-chronicle'); await st.waitForTimeout(900);
      const chron = (await st.api('GET', '/api/chronicles')).b.find(c => c.name === `Mystic Toronto ${label}`);
      ok(!!chron?.setting_id, `${label}: the chronicle is made with its setting`);

      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      await pl.api('POST', '/api/auth/signup', { username: `bill-${label}`, email: `bill-${label}@example.test`, password: 'pw-player' });
      const ch = (await pl.api('POST', '/api/characters', { name: 'Bill', character_type: 'awakened', join_code: chron.join_code, is_draft: 1 })).b;
      ok(ch.chronicle_id === chron.id, `${label}: Bill is made in the chronicle`);

      await st.evaluate(id => Chronicle.showDetail(id), chron.id); await st.waitForSelector('#chron-cabals .cabal-mini li');
      const block = await st.textContent('#chron-cabals');
      ok(/The Lantern Society/.test(block) && /New characters join/.test(block) && /Bill/.test(block), `${label}: the chronicle page shows the cabal, Bill in it, the one new characters join`);
      await st.locator('#chron-cabals').scrollIntoViewIfNeeded();
      await st.shot('2-chronicle');
      await st.click('#chron-cabals [data-cabal-edit]'); await st.waitForSelector('#cf-name');
      ok(await st.isChecked('#cf-auto') && await st.isChecked('input[name="cf-member"]'), `${label}: editing it shows Bill and the join box`);
      await st.fill('#cf-desc', 'Keepers of the flame.');
      await st.click('#modal-confirm'); await st.waitForTimeout(500);
      const d = (await st.api('GET', `/api/chronicles/${chron.id}/cabals`)).b;
      ok(d.cabals[0].description === 'Keepers of the flame.' && d.auto_cabal_id === d.cabals[0].id, `${label}: saved from the chronicle page`);

      await st.goto(`${base}/settings/${chron.setting_id}?tab=web`); await st.waitForSelector('.setting-ws'); await st.waitForTimeout(800);
      const names = label === 'desktop' ? await st.$$eval('#web-nodes .web-node', ns => ns.map(n => (n.getAttribute('aria-label') || '') + ' ' + n.textContent).join(' | '))
        : await st.textContent('#chronicle-content');
      ok(/The Lantern Society/.test(names), `${label}: the setting’s Web shows the cabal`);
      await st.shot('3-web');

      const over = await st.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(over <= 1, `${label}: no horizontal scroll (${over}px)`);
      await st.context().close(); await pl.context().close();
    }
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
