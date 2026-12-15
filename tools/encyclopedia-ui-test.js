// End-to-end test for the Encyclopedia page (WORLDS-PLAN-2026-12-07, phase 2):
// the nav button, search, type and line facets, tag chips, opening an entry
// (desktop: beside the results; phone: in place of them, with Back), deep
// links, and book text only for Awakened and admin accounts. The book text is
// a made-up placeholder written into the throwaway data folder.
// Usage: node tools/encyclopedia-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 25000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'encyclopedia-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
fs.writeFileSync(path.join(dataDir, 'book-text.json'), JSON.stringify({ version: 1, entries: {
  'background:avatar': { book: 'M20', page: 303, text: 'PLACEHOLDER BOOK TEXT.\n\nA second placeholder paragraph.' } } }));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-codex', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-codex-test' }, stdio: 'pipe' });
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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: false }); } };
    return p;
  };
  const count = p => p.$eval('.codex-count', el => parseInt(el.textContent.replace(/[^0-9]/g, ''), 10));
  try {
    const p = await page({ width: 1600, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-codex-test' })).s === 200, 'admin signs in');
    await p.goto(base + '/'); await p.waitForSelector('#nav-grimoire');
    ok(/Encyclopedia/.test(await p.textContent('#nav-grimoire')), 'the nav button reads Encyclopedia');
    await p.click('#nav-grimoire');
    await p.waitForSelector('.codex-hit');
    ok(p.url().endsWith('/encyclopedia'), 'it opens /encyclopedia');
    const total = await count(p);
    ok(total > 2500, `everything is listed at first (${total})`);

    // Search
    await p.fill('#codex-q', 'avatar');
    await p.waitForFunction(() => /Avatar/.test(document.querySelector('.codex-hit-title')?.textContent || ''));
    ok(true, 'typing searches as you go, best match first');
    // Type facet
    await p.fill('#codex-q', '');
    await p.waitForFunction(t => parseInt(document.querySelector('.codex-count').textContent.replace(/[^0-9]/g, ''), 10) === t, total);
    await p.click('[data-type="merit"]');
    await p.waitForFunction(() => document.querySelector('[data-type="merit"]')?.classList.contains('is-on'));
    const merits = await count(p);
    ok(merits > 100 && merits < 300 && (await p.$$eval('.codex-type-chip', c => c.every(x => /Merit/.test(x.textContent)))), `the Merits facet shows only merits (${merits})`);
    ok(/Merits/.test(await p.textContent('.codex-active')), 'an active-filter chip appears');
    // A tag from the cloud
    const tag = await p.$('.codex-tagcloud .codex-tag');
    await tag.click();
    await p.waitForFunction(m => parseInt(document.querySelector('.codex-count').textContent.replace(/[^0-9]/g, ''), 10) < m, merits);
    ok(true, 'a tag narrows the results');
    await p.click('.codex-clear-all');
    await p.waitForFunction(t => parseInt(document.querySelector('.codex-count').textContent.replace(/[^0-9]/g, ''), 10) === t, total);
    ok(true, 'Clear all brings everything back');

    // Open an entry beside the results
    await p.fill('#codex-q', 'avatar');
    await p.waitForFunction(() => /Avatar/.test(document.querySelector('.codex-hit-title')?.textContent || ''));
    await p.click('.codex-hit');
    await p.waitForSelector('.codex-entry-title');
    ok(/Avatar/.test(await p.textContent('.codex-entry-title')) && /\/encyclopedia\/background(%3A|:)avatar$/.test(p.url()), 'an entry opens and gets its own address');
    ok(await p.isVisible('.codex-results') && await p.isVisible('.codex-entry'), 'on a wide screen it sits beside the results');
    ok(/PLACEHOLDER BOOK TEXT/.test(await p.textContent('.codex-book')), 'an admin sees the book text');
    ok(/M20 p\. 303/.test(await p.textContent('.codex-refs')), 'with its book and page');
    await p.shot('entry');
    ok(await p.over() <= 0, 'no sideways scroll at 1600px');

    // Deep link + related
    await p.goto(base + '/encyclopedia/sphere%3Aforces');
    await p.waitForSelector('.codex-entry-title');
    ok(/Forces/.test(await p.textContent('.codex-entry-title')) && (await p.$$('.codex-levels li')).length === 5, 'a deep link opens the entry, with its five ranks');
    await p.click('.codex-entry-tags .codex-tag');
    await p.waitForFunction(() => !document.querySelector('.codex-entry-title') && /Sphere/.test(document.querySelector('.codex-active')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
    ok(/Sphere/.test(await p.textContent('.codex-active')), 'clicking an entry tag searches for it');

    // A plain account: no book text
    const pl = await page({ width: 1100, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    await pl.goto(base + '/encyclopedia/background%3Aavatar');
    await pl.waitForSelector('.codex-entry-title');
    ok(!(await pl.$('.codex-book')) && !/PLACEHOLDER/.test(await pl.textContent('body')), 'a plain account sees the entry without the book text');
    ok(await pl.isVisible('#codex-back') && !(await pl.isVisible('.codex-results')), 'below 1200px the entry takes the results’ place, with Back');
    await pl.click('#codex-back');
    await pl.waitForSelector('.codex-hit');
    ok(pl.url().endsWith('/encyclopedia'), 'Back returns to the results');

    // Phone
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/');
    await ph.api('POST', '/api/auth/login', { username: 'mira', password: 'pw-player' });
    await ph.goto(base + '/encyclopedia'); await ph.waitForSelector('.codex-hit');
    ok(!(await ph.isVisible('#codex-facets')), 'phone filters start folded');
    await ph.click('#codex-filters-btn');
    ok(await ph.isVisible('#codex-facets'), 'Filters opens them');
    await ph.click('[data-type="sphere"]');
    await ph.waitForFunction(() => parseInt(document.querySelector('.codex-count').textContent.replace(/[^0-9]/g, ''), 10) === 9);
    ok(true, 'the type facet works on a phone');
    await ph.shot('list');
    await ph.click('.codex-hit');
    await ph.waitForSelector('.codex-entry-title');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone entry');
    await ph.shot('entry');

    // The old Grimoire is still reachable
    await p.goto(base + '/encyclopedia'); await p.waitForSelector('#codex-old-grimoire');
    await p.click('#codex-old-grimoire');
    await p.waitForSelector('#page-grimoire.active');
    ok(true, 'the rote finder and custom content are a click away');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
