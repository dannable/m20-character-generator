// End-to-end UI test for the new-character start (2026-12-13): New Character
// first asks stand-alone or joining a chronicle (with its join code); a bad
// code is refused; with a good one only the kinds the chronicle allows are
// offered, Free Build is skipped when it's off, and the creator starts linked
// with the factions it doesn't allow hidden. Stand-alone offers everything.
// Usage: node tools/new-char-start-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'new-char-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-new-char-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    // (404: the wrong join code is looked up on purpose)
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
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
      const chron = (await st.api('POST', '/api/chronicles', { name: `Mystic Toronto ${label}`, rules: {
        allowFreeBuild: false, allowedFactions: { Traditions: [] }, sorcerer: { allowSorcerers: false }, nephandi: { allowNephandi: false } } })).b;
      ok(!!chron.join_code, `${label}: a chronicle with no Sorcerers, no Fallen, no Free Build, Traditions only`);

      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      await pl.api('POST', '/api/auth/signup', { username: `pc-${label}`, email: `pc-${label}@example.test`, password: 'pw-player' });
      await pl.goto(base + '/new'); await pl.waitForSelector('#ct-standalone', { state: 'visible' });
      ok(await pl.isVisible('#ct-join-code') && !(await pl.isVisible('.char-type-card[data-char-type="awakened"]')), `${label}: New Character first asks stand-alone or joining`);
      await pl.shot('1-for');
      await pl.fill('#ct-join-code', 'zzzzz'); await pl.click('#ct-join-go'); await pl.waitForSelector('#ct-join-status.invalid');
      ok(/No open chronicle/.test(await pl.textContent('#ct-join-status')) && (await pl.inputValue('#ct-join-code')) === 'ZZZZZ', `${label}: a wrong code is refused (and typed in capitals)`);
      await pl.fill('#ct-join-code', chron.join_code); await pl.click('#ct-join-go');
      await pl.waitForSelector('.char-type-card[data-char-type="awakened"]', { state: 'visible' });
      const vis = await pl.$$eval('.char-type-card[data-char-type]', cs => cs.filter(c => !c.hidden && c.offsetParent).map(c => c.dataset.charType).join());
      ok(vis === 'awakened,mortal', `${label}: only the kinds the chronicle allows (${vis})`);
      const chip = await pl.textContent('.ct-for-chip');
      ok(chip.includes(`Mystic Toronto ${label}`) && /Not allowed there: Sorcerer, Vampire, The Fallen/.test(chip), `${label}: it says which chronicle, and what isn’t allowed (${chip.trim()})`);
      await pl.shot('2-kinds');
      await pl.click('#ct-for-change'); await pl.waitForSelector('#ct-standalone', { state: 'visible' });
      await pl.click('#ct-standalone'); await pl.waitForSelector('.char-type-card[data-char-type="sorcerer"]', { state: 'visible' });
      ok((await pl.$$eval('.char-type-card[data-char-type]', cs => cs.filter(c => !c.hidden).length)) === 5 && /stand-alone/.test(await pl.textContent('.ct-for-chip')), `${label}: stand-alone offers all five (a vampire too)`);
      await pl.click('#ct-for-change'); await pl.fill('#ct-join-code', chron.join_code); await pl.click('#ct-join-go');
      await pl.waitForSelector('.char-type-card[data-char-type="awakened"]', { state: 'visible' });
      await pl.click('.char-type-card[data-char-type="awakened"]');
      await pl.waitForSelector('#page-creator.active, #page-creator:not([hidden])', { timeout: 5000 }).catch(() => {});
      await pl.waitForTimeout(600);
      ok(!(await pl.isVisible('.build-mode-card')), `${label}: no Free Build choice when the chronicle turns it off`);
      if (await pl.isVisible('#modal-confirm')) { await pl.click('#modal-close, .modal-close').catch(() => {}); await pl.keyboard.press('Escape'); await pl.waitForTimeout(200); }
      ok(/Linked to/.test(await pl.textContent('#page-creator')) && (await pl.textContent('.chronicle-linked-notice')).includes(`Mystic Toronto ${label}`), `${label}: the creator starts linked to the chronicle`);
      const tabs = await pl.$$eval('.affil-tab', ts => ts.filter(t => t.offsetParent).map(t => t.dataset.affil).join());
      ok(tabs === 'Traditions', `${label}: only the Traditions are offered (${tabs})`);
      await pl.shot('3-creator');
      const over = await pl.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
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
