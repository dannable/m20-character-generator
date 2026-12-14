// Browser test for cabals (CABALS-PLAN-2026-12-11, phase 1): the world page's
// Cabals section (make one, with a member); the chronicle page's Cabals block
// (bring it in); a story follows it; the setting's Web shows it as a node with
// its member; a player reads it; phones don't scroll sideways.
// Usage: node tools/cabals-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 34000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabals-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-cabals-ui-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-cabals-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await wait(200); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label, mobile = false) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', isMobile: mobile, hasTouch: mobile });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.over = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return p;
  };
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-cabals-test' });
    const w = (await st.api('POST', '/api/worlds', { name: 'Windy City' })).b;
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    ok((await st.api('PUT', `/api/worlds/chronicle/${c.id}`, { world_id: w.id })).s === 200, 'the chronicle is in a world');
    const sid = (await st.api('GET', `/api/chronicles/${c.id}`)).b.setting_id;
    // A player joins with a mage
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/'); await pl.api('POST', '/api/auth/signup', { username: 'pat', email: 'p@example.test', password: 'pw-player-1' });
    const ch = (await pl.api('POST', '/api/characters', { name: 'Pat', character_type: 'awakened' })).b;
    const full = (await pl.api('GET', `/api/characters/${ch.id}`)).b;
    ok((await pl.api('PUT', `/api/characters/${ch.id}`, { ...full, join_code: c.join_code })).s < 300, 'a player’s mage joins');

    // ── The world page ──
    await st.goto(`${base}/worlds/${w.id}`); await st.waitForSelector('#cabal-new');
    await st.click('#cabal-new'); await st.waitForSelector('#cf-name');
    await st.fill('#cf-name', 'Lantern Society');
    await st.check(`input[name="cf-member"][value="${ch.id}"]`);
    await st.fill('#cf-desc', 'Seekers of lost light.'); await st.fill('#cf-notes', 'Pat is being watched.');
    await st.click('#modal-confirm'); await st.waitForSelector('.cabal-card');
    ok(/Lantern Society/.test(await st.textContent('.cabal-card')) && /Pat/.test(await st.textContent('.cabal-card .cabal-members')), 'the world page: a new cabal, with its member');
    await st.shot('world');

    // ── The chronicle page ──
    await st.goto(`${base}/chronicles/${c.id}`); await st.waitForSelector('#cabal-bring');
    await st.selectOption('#cabal-bring', { label: 'Lantern Society (Pat)' });
    await st.waitForSelector('.cabal-mini li');
    ok(/Lantern Society/.test(await st.textContent('#chron-cabals')) && /Pat/.test(await st.textContent('#chron-cabals')), 'the chronicle page: the cabal brought in');

    // ── A story follows it ──
    await st.goto(`${base}/chronicles/${c.id}/stories`); await st.waitForSelector('#story-add');
    await st.click('#story-add'); await st.waitForSelector('input[name="sf-cabal"]');
    ok(await st.isChecked('input[name="sf-cabal"]'), 'a new story follows the chronicle’s only cabal by default');
    await st.fill('#sf-title', 'The Day From Hell'); await st.click('#modal-confirm');
    await st.waitForSelector('#chapter-add');
    ok(/follows Lantern Society/.test(await st.textContent('.story-kicker')), 'the story page says whom it follows');

    // ── The Web ──
    await st.evaluate(id => SettingUI.open(id, { tab: 'web' }), sid);
    await st.waitForSelector('#web-svg [data-node^="cabal:"]');
    const cabKey = await st.$eval('#web-svg [data-node^="cabal:"]', n => n.dataset.node);
    ok(await st.$$eval('#web-edges .web-edge', (e, k) => e.some(x => x.dataset.edge.startsWith('M:cabal:')), cabKey), 'the Web: the cabal is a node, its member tied to it');
    await st.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), cabKey);
    await st.waitForSelector('#web-panel h3');
    const panel = await st.textContent('#web-panel');
    ok(/Lantern Society/.test(panel) && /Members/.test(panel) && /Pat/.test(panel) && !(await st.$('#web-panel #web-node-link')), 'its panel: the members, and no hand-made links');
    ok(!(await st.$('#web-temp [data-handle]')), 'no link handle on a cabal');
    await st.shot('web');

    // ── The player ──
    await pl.goto(`${base}/chronicles/${c.id}/stories`); await pl.waitForSelector('.story-cabal');
    const so = await pl.textContent('.stories-page');
    ok(/Lantern Society: Pat/.test(so) && /Seekers of lost light/.test(so) && !/watched/.test(so), 'the player reads the chronicle’s cabal, without Storyteller notes');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-cabals-test' });
    await ph.goto(`${base}/worlds/${w.id}`); await ph.waitForSelector('.cabal-card');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone: world');
    await ph.goto(`${base}/chronicles/${c.id}`); await ph.waitForSelector('.cabal-mini');
    ok(await ph.over() <= 0, 'nor on the chronicle page');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
