// Browser test for the chronicle map (CABALS-PLAN-2026-12-11, phase 2): from
// the stories page, the map shows what the scenes use (and the NPC's faction),
// not the rest of the setting; a node's panel says why it is here; bring one
// in, leave one out and put it back; add a node on it; it keeps its own
// layout; "The whole setting" shows everything; phones don't scroll sideways.
// Usage: node tools/chronicle-map-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 35000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chron-map-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-chron-map-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-chron-map' }, stdio: 'pipe' });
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
  const nodes = p => p.$$eval('#web-nodes .web-node', ns => ns.map(n => n.dataset.node));
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-chron-map' });
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    const S = `/api/chronicles/${c.id}`, P = `${S}/setting`;
    const id = x => x.id ?? x.place?.id ?? x.cast?.id ?? x.faction?.id;
    const court = id((await st.api('POST', `${P}/factions`, { name: 'The Prince’s Court', line: 'vampire' })).b);
    const tremere = id((await st.api('POST', `${P}/factions`, { name: 'Chantry of Five', line: 'vampire' })).b);
    const bar = id((await st.api('POST', `${P}/places`, { name: 'The Blue Note' })).b);
    const lodin = id((await st.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: court })).b);
    const helena = id((await st.api('POST', `${P}/cast`, { name: 'Helena', line: 'vampire' })).b);
    ok(court && tremere && bar && lodin && helena, 'a setting with two factions, a place and two NPCs');
    const story = (await st.api('POST', `${S}/stories`, { title: 'The Day From Hell' })).b.id;
    const chap = (await st.api('POST', `${S}/stories/${story}/chapters`, { title: 'Chapter 1' })).b.id;
    await st.api('POST', `${S}/chapters/${chap}/scenes`, { title: 'Grabby dude', place_id: bar, cast_ids: [lodin] });

    // ── From the stories page ──
    await st.goto(`${base}/chronicles/${c.id}/stories`); await st.waitForSelector('[data-chron-map]');
    await st.click('[data-chron-map]');
    await st.waitForSelector('.chron-map-page #web-nodes .web-node');
    await wait(1200);
    ok(/\/chronicles\/\d+\/map$/.test(st.url()), 'the chronicle map has its own address');
    let on = await nodes(st);
    ok(on.includes(`place:${bar}`) && on.includes(`cast:${lodin}`) && on.includes(`faction:${court}`), 'it shows the scene’s place and NPC, and the NPC’s faction');
    ok(!on.includes(`faction:${tremere}`) && !on.includes(`cast:${helena}`), 'not the rest of the setting');
    ok(!(await st.$('.setting-tabs')) && /Night Shift in Chicago/.test(await st.textContent('.chron-map-page .setting-top')), 'its own page: no setting tabs, and it says whose map it is');

    // A node's panel
    await st.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), `cast:${lodin}`);
    await st.waitForSelector('.chron-node');
    ok(/Grabby dude/.test(await st.textContent('.chron-why')), 'a node says which scene puts it here');
    await st.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), `faction:${court}`);
    await st.waitForSelector('.chron-node');
    ok(/Tied to Lodin/.test(await st.textContent('.chron-why')), 'a faction says which of its people brought it');
    await st.shot('panel');

    // Bring in, leave off, put back
    await st.evaluate(() => SettingUI._webSelect(null));
    await st.waitForSelector('#chron-bring');
    await st.selectOption('#chron-bring', `faction:${tremere}`);
    await st.waitForFunction(k => [...document.querySelectorAll('#web-nodes .web-node')].some(n => n.dataset.node === k), `faction:${tremere}`);
    ok(true, 'bring a faction in from the setting');
    await st.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), `place:${bar}`);
    await st.click(`[data-chron-hide="place:${bar}"]`);
    await st.waitForFunction(k => ![...document.querySelectorAll('#web-nodes .web-node')].some(n => n.dataset.node === k), `place:${bar}`);
    await st.waitForSelector(`[data-chron-reset="place:${bar}"]`);
    ok(true, 'leave the place off; it is listed as left off');
    await st.click(`[data-chron-reset="place:${bar}"]`);
    await st.waitForFunction(k => [...document.querySelectorAll('#web-nodes .web-node')].some(n => n.dataset.node === k), `place:${bar}`);
    ok(true, 'and put it back');

    // Add a node on the chronicle map: it joins the setting and shows here
    await st.click('#web-add'); await st.click('[data-add="cast"]:not([data-random])');
    await st.waitForSelector('#wa-name'); await st.fill('#wa-name', 'Ghoul Driver'); await st.click('#wa-save');
    await st.waitForFunction(() => [...document.querySelectorAll('#web-nodes .web-node')].some(n => /Ghoul Driver/.test(n.textContent)));
    ok(true, 'a node added on the chronicle map shows on it');

    // Its own layout
    await wait(1200);
    const m = (await st.api('GET', `${S}/map`)).b;
    ok(m.layout.length >= 4, `the chronicle map saved its own positions (${m.layout.length})`);
    const setLayout = (await st.api('GET', `/api/living-settings/${c.setting_id}/setting`)).b.layout || [];
    ok(setLayout.length === 0, 'the setting’s own Web layout is untouched');

    // The whole setting
    await st.click('#chron-map-whole');
    await st.waitForSelector('.setting-tabs #web-nodes .web-node, .setting-shell #web-nodes .web-node');
    await wait(800);
    on = await nodes(st);
    ok(on.includes(`cast:${helena}`) && on.includes(`faction:${tremere}`) && on.some(k => k.startsWith('cast:')), 'the whole setting shows everything');
    ok(/\/settings\/\d+/.test(st.url()), 'at the setting’s own address');
    await st.goBack(); await st.waitForSelector('.chron-map-page #web-nodes .web-node');
    ok(!(await nodes(st)).includes(`cast:${helena}`), 'Back returns to the chronicle map');
    await st.shot('map');

    // From the chronicle page
    await st.goto(`${base}/chronicles/${c.id}`); await st.waitForSelector('#btn-open-chron-map');
    await st.click('#btn-open-chron-map'); await st.waitForSelector('.chron-map-page');
    ok(true, 'the chronicle page opens it too');

    // A phone
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-chron-map' });
    await ph.goto(`${base}/chronicles/${c.id}/map`); await ph.waitForSelector('.chron-map-page');
    await wait(800);
    ok(await ph.over() <= 0, 'no sideways scroll on a phone');
    ok(/Lodin/.test(await ph.textContent('.chron-map-page')) && !/Helena/.test(await ph.textContent('.chron-map-page')), 'the phone list shows the chronicle’s nodes only');
    await ph.shot('map');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
