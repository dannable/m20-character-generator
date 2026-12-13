// End-to-end UI test for the workspace's navigation and the Web's tools
// (2026-12-12): the sidebar stays on the left on every tab (the Web's views
// under Web) and folds away; Back and Forward walk through tabs and editors
// without leaving the setting; right-click on the map opens a menu for what is
// under the pointer; Clear… empties parts of the Web.
// Usage: node tools/web-nav-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-nav-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-web-nav-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-web-nav' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[0139]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    page.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return page;
  };
  // A small city: three factions, two NPCs, two places, a standing and a tie
  const seed = async (p, name) => {
    const s = (await p.api('POST', '/api/living-settings', { name, year: '1999' })).b, S = `/api/living-settings/${s.id}/setting`;
    const cam = (await p.api('POST', `${S}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect' })).b;
    const sab = (await p.api('POST', `${S}/factions`, { name: 'Sabbat', line: 'vampire', kind: 'sect' })).b;
    await p.api('POST', `${S}/factions`, { name: 'Verbena chantry', line: 'mage' });
    const lodin = (await p.api('POST', `${S}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince' })).b;
    const ella = (await p.api('POST', `${S}/cast`, { name: 'Ella', line: 'vampire' })).b;
    await p.api('POST', `${S}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam.id });
    await p.api('POST', `${S}/places`, { name: 'The docks', line: 'mortal' });
    await p.api('PUT', `${S}/relations`, { a: cam.id, b: sab.id, value: -3, note: 'The Jyhad.' });
    await p.api('POST', `${S}/links`, { a: { kind: 'cast', id: lodin.id }, b: { kind: 'cast', id: ella.id }, type: 'rival' });
    await p.api('POST', `${S}/goals`, { faction_id: cam.id, title: 'Hold the city', asset: 'influence', method: 'politics' });
    return { s, S, cam, lodin };
  };
  const counts = async (p, S) => { const d = (await p.api('GET', S)).b; return { f: d.factions.length, c: d.cast.length, p: d.places.length, r: d.relations.length, l: d.links.length, g: d.goals.length }; };
  try {
    // ── Desktop ──
    const p = await mkPage('desktop', { width: 1440, height: 950 });
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-nav' })).s === 200, 'ST signs in');
    const { s, S, cam, lodin } = await seed(p, 'Chicago');
    await p.goto(`${base}/settings/${s.id}?tab=web`); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(300);

    // The sidebar stays put
    const navX = () => p.$eval('#setting-nav', el => Math.round(el.getBoundingClientRect().left));
    const x0 = await navX();
    ok(await p.$eval('#setting-nav', el => getComputedStyle(el).flexDirection === 'column') && await p.isVisible('#setting-nav .setting-subtab[data-tab="factions"]'),
      'the Web keeps the sidebar on the left, its views under Web');
    ok(!(await p.isVisible('.web-modes')), '…so there is no second bar above the map');
    await p.shot('1-web-sidebar');
    await p.click('#setting-nav [data-tab="goals"]'); await p.waitForSelector('#btn-goal-new');
    ok(await navX() === x0, `switching to Goals doesn't move the sidebar (${x0} → ${await navX()})`);
    await p.click('#setting-nav [data-tab="web"]'); await p.waitForSelector('#web-nodes .web-node');

    // It folds away, and remembers
    const svgW = () => p.$eval('#web-svg', el => Math.round(el.getBoundingClientRect().width));
    const w0 = await svgW();
    await p.click('#setting-nav-toggle'); await p.waitForTimeout(200);
    const w1 = await svgW();
    ok(await p.$eval('.setting-shell', el => el.classList.contains('nav-hidden')) && !(await p.isVisible('#setting-nav-list')) && w1 > w0 + 100,
      `Hide folds the sidebar; the map gets wider (${w0} → ${w1}px)`);
    ok(await p.isVisible('.web-modes') && await p.getAttribute('#setting-nav-toggle', 'aria-expanded') === 'false', '…the Web’s views move to a bar above the map, and the toggle says it is folded');
    await p.shot('2-web-folded');
    await p.reload(); await p.waitForSelector('#web-nodes .web-node');
    ok(await p.$eval('.setting-shell', el => el.classList.contains('nav-hidden')), 'it stays folded after a reload');
    await p.click('#setting-nav-toggle'); await p.waitForTimeout(150);
    ok(await p.isVisible('#setting-nav-list'), 'and unfolds again');

    // Back and Forward walk through the workspace
    const mark = () => p.evaluate(() => { SettingUI._d.__mark = 1; });
    const same = () => p.evaluate(() => SettingUI._d.__mark === 1);
    await mark();
    await p.click('#setting-nav .setting-subtab[data-tab="factions"]'); await p.waitForSelector('.setting-tab.active[data-tab="factions"]');
    await p.click('#setting-nav [data-tab="goals"]'); await p.waitForSelector('#btn-goal-new');
    await p.evaluate(id => SettingUI._editFaction(id), cam.id); await p.waitForSelector('#sf-name');
    ok(new URL(p.url()).search.includes(`edit=faction:${cam.id}`), 'a faction’s editor has its own address');
    await p.goBack(); await p.waitForSelector('#btn-goal-new');
    ok(new URL(p.url()).searchParams.get('tab') === 'goals' && !(await p.$('#sf-name')), 'Back from the editor: Goals');
    await p.goBack(); await p.waitForSelector('.setting-tab.active[data-tab="factions"]');
    ok(new URL(p.url()).searchParams.get('tab') === 'factions', 'Back again: Factions');
    await p.goBack(); await p.waitForSelector('#web-nodes .web-node');
    ok(new URL(p.url()).searchParams.get('tab') === 'web' && new URL(p.url()).pathname === `/settings/${s.id}`, 'Back again: the map, still in the setting');
    ok(await same(), '…all without reloading the setting');
    await p.goForward(); await p.waitForSelector('.setting-tab.active[data-tab="factions"]');
    ok(new URL(p.url()).searchParams.get('tab') === 'factions', 'Forward: Factions');
    await p.goForward(); await p.goForward(); await p.waitForSelector('#sf-name');
    ok(/Camarilla/.test(await p.inputValue('#sf-name')), 'Forward twice: the faction’s editor');
    await p.click('#sf-cancel'); await p.waitForSelector('#btn-goal-new');
    ok(new URL(p.url()).searchParams.get('tab') === 'goals', 'Cancel leaves the editor the way Back would');
    await p.goBack(); await p.waitForSelector('.setting-tab.active[data-tab="factions"]');
    ok(true, '…so Back after it goes on to Factions, not into the editor again');
    // A bookmarked editor opens straight into it
    await p.goto(`${base}/settings/${s.id}?tab=factions&edit=faction:${cam.id}`); await p.waitForSelector('#sf-name');
    ok(/Camarilla/.test(await p.inputValue('#sf-name')), 'an editor’s address opens it');
    await p.click('#setting-back'); await p.waitForSelector('.setting-tab.active[data-tab="factions"]');
    ok(!new URL(p.url()).search.includes('edit='), '…and its Back button returns to the list');

    // Right-click on the map
    await p.goto(`${base}/settings/${s.id}?tab=web`); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(300);
    const node = `[data-node="cast:${lodin.id}"] .web-card`;
    await p.click(node, { button: 'right' }); await p.waitForSelector('#web-ctx');
    const items = await p.$$eval('#web-ctx [role="menuitem"]', b => b.map(x => x.textContent));
    ok(items.includes('Edit details…') && items.includes('Link to…') && items.includes('Delete NPC…'), `right-click an NPC: its actions (${items.join(' / ')})`);
    ok(await p.evaluate(() => document.activeElement?.closest('#web-ctx') !== null), '…with the first one focused, for the keyboard');
    await p.shot('3-context-node');
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    ok(!(await p.$('#web-ctx')), 'Escape closes it');
    await p.click(node, { button: 'right' }); await p.waitForSelector('#web-ctx');
    await p.click('#web-ctx >> text=Link to…'); await p.waitForTimeout(200);
    ok(!(await p.$('#web-ctx')) && /Link/.test(await p.textContent('#web-panel')), '“Link to…” opens the link form');
    const svg = await p.$eval('#web-svg', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const empty = await p.evaluate(({ x, y, w, h }) => {
      for (let i = 0; i < 400; i++) { const px = x + 20 + Math.random() * (w - 40), py = y + 20 + Math.random() * (h - 80);
        const el = document.elementFromPoint(px, py); if (el && el.id === 'web-svg') return { x: px, y: py }; }
      return null;
    }, svg);
    await p.mouse.click(empty.x, empty.y, { button: 'right' }); await p.waitForSelector('#web-ctx');
    const blank = await p.$$eval('#web-ctx [role="menuitem"]', b => b.map(x => x.textContent));
    ok(blank.includes('Add NPC here'), `right-click empty map: add things there (${blank.join(' / ')})`);
    ok(blank.includes('Clear…') && blank.includes('Fit to screen'), '…and Fit and Clear…');
    await p.click('#web-ctx >> text=/^Add place here$/i'); await p.waitForSelector('#wa-name');
    ok(true, '“Add place here” opens the Add form');
    await p.keyboard.press('Escape');

    // Clear…
    let c0 = await counts(p, S);
    await p.click('#web-more'); await p.click('#web-clear'); await p.waitForSelector('[data-clear="places"]');
    ok(await p.isDisabled('#modal-confirm'), 'Clear starts with nothing ticked, and its button off');
    await p.check('[data-clear="places"]');
    ok(await p.$eval('#wc-all', el => el.indeterminate), 'one ticked: Everything is half-ticked');
    await p.shot('4-clear');
    await p.click('#modal-confirm'); await p.waitForTimeout(500);
    let c1 = await counts(p, S);
    ok(c1.p === 0 && c1.f === c0.f && c1.c === c0.c && c1.l === c0.l, `Places cleared; the rest stays (${JSON.stringify(c1)})`);
    await p.click('#web-more'); await p.click('#web-clear'); await p.waitForSelector('[data-clear="relations"]');
    await p.check('[data-clear="relations"]'); await p.click('#modal-confirm'); await p.waitForTimeout(500);
    c1 = await counts(p, S);
    ok(c1.r === 0 && c1.l === 0 && c1.f === c0.f && c1.c === c0.c, `Relationships cleared: standings and ties gone, factions and NPCs kept (${JSON.stringify(c1)})`);
    await p.click('#web-more'); await p.click('#web-clear'); await p.waitForSelector('[data-clear="factions"]');
    await p.check('[data-clear="factions"]'); await p.click('#modal-confirm'); await p.waitForTimeout(500);
    c1 = await counts(p, S);
    ok(c1.f === 0 && c1.g === 0 && c1.c === c0.c, `Factions cleared, with their goals; NPCs kept (${JSON.stringify(c1)})`);
    // Everything, from the right-click menu
    await p.mouse.click(empty.x, empty.y, { button: 'right' }); await p.waitForSelector('#web-ctx');
    await p.click('#web-ctx >> text=Clear…'); await p.waitForSelector('#wc-all');
    await p.check('#wc-all');
    ok(await p.$$eval('[data-clear]', b => b.every(x => x.checked)), 'Everything ticks every part');
    await p.click('#modal-confirm'); await p.waitForTimeout(500);
    c1 = await counts(p, S);
    ok(Object.values(c1).every(v => v === 0), `Everything cleared (${JSON.stringify(c1)})`);
    ok((await p.api('POST', `${S}/clear`, { what: ['calendar'] })).s === 400, 'the server only clears the Web’s parts');

    // ── Phone ──
    const ph = await mkPage('phone', { width: 390, height: 844 });
    await ph.goto(base + '/');
    await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-nav' });
    const t = await seed(ph, 'Toronto');
    await ph.goto(`${base}/settings/${t.s.id}?tab=web`); await ph.waitForSelector('.setting-ws');
    ok(!(await ph.isVisible('#setting-nav-toggle')) && !(await ph.isVisible('#setting-nav .setting-subtab')), 'phone: no sidebar to fold; the tabs are one row');
    await ph.click('.web-modes [data-tab="cast"]'); await ph.waitForSelector('.setting-cast-row');
    await ph.click('#setting-nav [data-tab="goals"]:visible'); await ph.waitForSelector('#btn-goal-new');
    await ph.goBack(); await ph.waitForSelector('.setting-cast-row');
    ok(new URL(ph.url()).searchParams.get('tab') === 'cast', 'phone: Back returns to Cast');
    const over = await ph.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(over <= 1, `phone: no horizontal scroll (${over}px)`);
    await ph.shot('5-phone');
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
