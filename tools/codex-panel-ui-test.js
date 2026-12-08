// End-to-end test for the encyclopedia beside the page (WORLDS-PLAN-2026-12-07,
// phase 3): trait names on the sheet become links; on a wide screen the panel
// docks on the right and the page makes room; it resizes by its edge (and by
// keyboard) and remembers the width; Back walks the entries; Full page opens
// the Encyclopedia; Esc closes and focus returns; below 1200px it opens full
// screen; guests get no links or button.
// Usage: node tools/codex-panel-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 26000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-panel-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-codex-panel', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-panel-test' }, stdio: 'pipe' });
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
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.over = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  try {
    const p = await page({ width: 1600, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-panel-test' })).s === 200, 'signs in');
    const ch = await p.api('POST', '/api/characters', { name: 'Mira Vance', character_type: 'awakened', affiliation: 'Traditions', tradition: 'Verbena',
      attributes: { strength: 2, dexterity: 3, stamina: 2, charisma: 3, manipulation: 2, appearance: 2, perception: 3, intelligence: 3, wits: 3 },
      abilities: { alertness: 2, awareness: 3, occult: 3 }, backgrounds: { avatar: 3, allies: 1 }, spheres: { life: 3, forces: 2 }, arete: 3 });
    ok(ch.s === 200 || ch.s === 201, 'a character to look at');
    const id = ch.b.id || ch.b.character?.id;
    await p.goto(`${base}/c/${id}`);
    await p.waitForSelector('.codex-link[data-codex="attribute:strength"]', { timeout: 15000 });
    const links = await p.$$eval('.codex-link', ls => ls.map(l => l.dataset.codex));
    ok(links.includes('ability:awareness') && links.includes('sphere:life') && links.some(x => x.startsWith('background:avatar')), `trait names on the sheet are links (${links.length})`);
    ok(await p.isVisible('#nav-codex-panel'), 'the nav has the side-panel button');

    // Open from a trait name
    const mainW0 = await p.$eval('#app-main', m => m.getBoundingClientRect().right);
    await p.click('.codex-link[data-codex="sphere:life"]');
    await p.waitForSelector('#codex-panel:not([hidden]) .codex-entry-title');
    ok(/Life/.test(await p.textContent('#codex-panel .codex-entry-title')), 'clicking Life opens its entry in the panel');
    const dock = await p.evaluate(() => ({ docked: document.documentElement.classList.contains('codex-docked'),
      panel: document.getElementById('codex-panel').getBoundingClientRect(), main: document.getElementById('app-main').getBoundingClientRect() }));
    ok(dock.docked && Math.round(dock.panel.right) === 1600 && dock.main.right <= dock.panel.left + 1, 'it docks on the right and the page makes room');
    ok(mainW0 > dock.main.right || dock.main.right <= dock.panel.left, 'the page is narrower beside it');
    ok(await p.over() <= 0, 'no sideways scroll while docked');
    await p.shot('docked');

    // Walk and come back
    const roteId = (await p.api('GET', '/api/codex/search?type=rote&q=sphere:life&limit=1')).b.results[0].id;
    await p.evaluate(rid => CodexPanel.open(rid), roteId);
    await p.waitForSelector('#codex-panel [data-related]');
    const rel = await p.$('#codex-panel [data-related]');
    if (rel) {
      const t0 = await p.textContent('#codex-panel .codex-entry-title');
      await rel.click(); await p.waitForFunction(t => document.querySelector('#codex-panel .codex-entry-title')?.textContent !== t, t0);
      await p.click('#codex-panel-back'); await p.waitForFunction(t => document.querySelector('#codex-panel .codex-entry-title')?.textContent === t, t0);
      ok(true, 'related entries open in the panel and Back returns');
    } else ok(false, 'a rote lists its Spheres');
    await p.click('.codex-link[data-codex="ability:awareness"]');
    await p.waitForFunction(() => /Awareness/.test(document.querySelector('#codex-panel .codex-entry-title')?.textContent || ''));
    ok(true, 'another trait replaces the entry');

    // Resize by dragging and by keyboard
    const g = await p.$('.codex-panel-grip'); const gb = await g.boundingBox();
    await p.mouse.move(gb.x + 4, gb.y + gb.height / 2); await p.mouse.down();
    await p.mouse.move(gb.x - 200, gb.y + gb.height / 2, { steps: 6 }); await p.mouse.up();
    const w1 = await p.$eval('#codex-panel', e => e.getBoundingClientRect().width);
    ok(w1 > 600 && w1 < 680, `dragging the edge widens it (${Math.round(w1)}px)`);
    ok(await p.evaluate(() => +localStorage.getItem('m20.codexPanel.w')) === Math.round(w1), 'the width is remembered');
    await g.focus(); await p.keyboard.press('ArrowRight');
    const w2 = await p.$eval('#codex-panel', e => e.getBoundingClientRect().width);
    ok(Math.round(w1 - w2) === 24, 'arrow keys on the edge resize it too');
    await p.mouse.move(gb.x, gb.y + gb.height / 2); await p.mouse.down(); await p.mouse.move(100, gb.y, { steps: 4 }); await p.mouse.up();
    const w3 = await p.$eval('#codex-panel', e => e.getBoundingClientRect().width);
    ok(w3 <= 1000, `it never squeezes the page below 600px (${Math.round(w3)}px)`);

    // Search inside, Full page, Esc
    await p.fill('#codex-panel-q', 'acute senses');
    await p.waitForSelector('#codex-panel .codex-panel-hit');
    ok(/Acute Senses/.test(await p.textContent('#codex-panel .codex-panel-hit')), 'searching in the panel');
    await p.click('.codex-link[data-codex="sphere:forces"]').catch(() => {});
    await p.click('.codex-link[data-codex="attribute:strength"]');
    await p.waitForFunction(() => /Strength/.test(document.querySelector('#codex-panel .codex-entry-title')?.textContent || ''));
    await p.keyboard.press('Escape');
    await p.waitForSelector('#codex-panel', { state: 'hidden' });
    ok(await p.evaluate(() => document.activeElement?.dataset?.codex === 'attribute:strength' && !document.documentElement.classList.contains('codex-docked')),
      'Esc closes it, the page widens again and focus returns to the trait');
    // Reopen from nav: it remembers being open across reloads
    await p.click('#nav-codex-panel');
    await p.waitForSelector('#codex-panel:not([hidden])');
    await p.reload(); await p.waitForSelector('#codex-panel:not([hidden])', { timeout: 10000 });
    ok(true, 'it stays open across a reload');
    await p.click('#codex-panel-full');
    await p.waitForSelector('#page-encyclopedia.active');
    ok(true, 'Full page opens the Encyclopedia');
    await p.click('#nav-codex-panel');

    // Below 1200px: full screen
    const t = await page({ width: 1000, height: 800 }, 'tablet');
    await t.goto(base + '/'); await t.api('POST', '/api/auth/login', { username: 'st', password: 'pw-panel-test' });
    await t.evaluate(() => localStorage.setItem('m20.codexPanel.open', '1'));
    await t.goto(`${base}/c/${id}`); await t.waitForSelector('.codex-link[data-codex="sphere:life"]', { timeout: 15000 });
    ok(!(await t.isVisible('#codex-panel')) && !(await t.isVisible('#nav-codex-panel')), 'below 1200px it does not reopen by itself, and there is no nav button');
    await t.click('.codex-link[data-codex="sphere:life"]');
    await t.waitForSelector('#codex-panel:not([hidden]) .codex-entry-title');
    const full = await t.$eval('#codex-panel', e => { const r = e.getBoundingClientRect(); return r.left === 0 && Math.round(r.width) === innerWidth; });
    ok(full, 'it opens full screen');
    await t.click('#codex-panel-close'); await t.waitForSelector('#codex-panel', { state: 'hidden' });
    ok(true, 'Close shuts it');

    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-panel-test' });
    await ph.goto(`${base}/c/${id}`); await ph.waitForSelector('.codex-link[data-codex="sphere:life"]', { timeout: 15000 });
    await ph.tap('.codex-link[data-codex="sphere:life"]');
    await ph.waitForSelector('#codex-panel:not([hidden]) .codex-entry-title');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone');
    await ph.shot('entry');

    // Guests: no links
    const gu = await page({ width: 1400, height: 900 }, 'guest');
    await gu.goto(base + '/');
    ok(!(await gu.isVisible('#nav-codex-panel')), 'signed-out visitors get no panel button');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
