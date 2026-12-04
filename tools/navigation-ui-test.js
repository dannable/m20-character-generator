// End-to-end test for the navigation pass (UX-PASS-PLAN-2026-12-04.md, phase 2):
// real URLs (load, back/forward, refresh), the dashboard's "Chronicles I play
// in" and "Chronicles I run", joining with a code, the Account page, and the
// My Characters search.
// Usage: node tools/navigation-ui-test.js [app dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navigation-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-navigation-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-nav-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label) => {
    const ctx = await browser.newContext({ viewport });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.on('response', r => { if (r.status() === 404 && process.env.DEBUG404) console.log('404', label, r.url()); });
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.active = () => p.evaluate(() => document.querySelector('.page.active')?.id);
    return p;
  };
  try {
    // ── Storyteller: a chronicle with a running session ──
    const st = await page({ width: 1280, height: 900 }, 'st');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-nav-test' })).s === 200, 'ST signs in');
    const chron = (await st.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    ok(!!chron.join_code, 'the chronicle has a join code');

    // ── Player: signs up, makes a character, joins with the code from the dashboard ──
    const pl = await page({ width: 390, height: 844 }, 'player');
    await pl.goto(base + '/');
    ok((await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' })).s === 201, 'player signs up');
    const mira = (await pl.api('POST', '/api/characters', { name: 'Mira Vance', character_type: 'awakened', is_draft: 0 })).b;
    ok(!!mira.id, 'player has a character');
    await pl.goto(base + '/'); await pl.waitForSelector('#dash-playing-section');
    ok(/not in anyone else's chronicle/i.test(await pl.textContent('#dashboard-playing-list')), 'Chronicles I play in explains itself when empty');
    await pl.click('#btn-join-chronicle'); await pl.waitForSelector('#join-code');
    ok(await pl.waitForFunction(() => document.activeElement?.id === 'join-code', null, { timeout: 3000 }).then(() => true, () => false), 'the join dialog puts focus on the code');
    ok(await pl.isDisabled('#modal-confirm'), 'Join waits for a valid code');
    await pl.fill('#join-code', 'zzzzz'); await pl.waitForTimeout(700);
    ok(/No open chronicle/.test(await pl.textContent('#join-found')), 'an unknown code says so');
    await pl.fill('#join-code', chron.join_code.toLowerCase()); await pl.waitForTimeout(700);
    ok((await pl.textContent('#join-found')).includes('Chicago by Night'), 'a known code names the chronicle (typed in lower case)');
    await pl.click('#modal-confirm'); await pl.waitForTimeout(1200);
    const playing = (await pl.api('GET', '/api/chronicles/playing')).b;
    ok(playing.length === 1 && playing[0].my_characters[0].name === 'Mira Vance', 'the character joined the chronicle');
    ok((await pl.textContent('#dashboard-playing-list')).includes('Chicago by Night'), 'the dashboard lists the chronicle under Chronicles I play in');

    // ST starts a session; both dashboards show it
    const s = (await st.api('POST', `/api/chronicles/${chron.id}/sessions`, { title: 'Elysium' })).b;
    ok(!!s.id, 'ST starts a session');
    await st.goto(base + '/'); await st.waitForSelector('.chronicle-card');
    ok(/Session 1 live/.test(await st.textContent('#dashboard-chronicle-list')), 'the ST card shows the running session');
    await pl.goto(base + '/'); await pl.waitForSelector('.chronicle-card-playing');
    ok(/Join session 1/.test(await pl.textContent('#dashboard-playing-list')), 'the player card offers Join session');
    await pl.click('.chronicle-card-playing .btn-primary'); await pl.waitForTimeout(1200);
    ok(new URL(pl.url()).pathname === `/chronicles/${chron.id}/play`, 'joining the session gives it a URL');
    await pl.reload(); await pl.waitForTimeout(1500);
    ok(await pl.active() === 'page-chronicle' && new URL(pl.url()).pathname === `/chronicles/${chron.id}/play`, 'refresh stays in the session');

    // ── URLs: direct load, back/forward, refresh ──
    for (const [u, pageId] of [[`/c/${mira.id}`, 'page-sheet'], ['/characters', 'page-roster'], ['/account', 'page-settings'], ['/grimoire', 'page-grimoire'], ['/about', 'page-about'], ['/new', 'page-char-type']]) {
      await pl.goto(base + u); await pl.waitForTimeout(1300);
      ok(await pl.active() === pageId && new URL(pl.url()).pathname === u, `${u} loads ${pageId}`);
    }
    await st.goto(base + `/chronicles/${chron.id}`); await st.waitForTimeout(1300);
    ok(await st.active() === 'page-chronicle' && /Chicago by Night/.test(await st.textContent('#chronicle-content')), 'a chronicle URL loads the chronicle');
    await st.click('#btn-open-session'); await st.waitForTimeout(1300);
    ok(new URL(st.url()).pathname === `/chronicles/${chron.id}/sessions/${s.id}`, 'the session has its own URL');
    await st.goBack(); await st.waitForTimeout(1300);
    ok(new URL(st.url()).pathname === `/chronicles/${chron.id}` && /Chicago by Night/.test(await st.textContent('#chronicle-content')), 'Back returns to the chronicle');
    await st.goForward(); await st.waitForTimeout(1300);
    ok(new URL(st.url()).pathname === `/chronicles/${chron.id}/sessions/${s.id}`, 'Forward returns to the session');
    await st.reload(); await st.waitForTimeout(1500);
    ok(new URL(st.url()).pathname === `/chronicles/${chron.id}/sessions/${s.id}` && await st.active() === 'page-chronicle', 'refresh stays on the session');
    await st.goto(base + '/no/such/page'); await st.waitForTimeout(1300);
    ok(await st.active() === 'page-dashboard', 'an unknown URL falls back to the dashboard');

    // ── Chronicle page on a phone (phase 5) ──
    await st.setViewportSize({ width: 390, height: 844 });
    await st.goto(base + `/chronicles/${chron.id}`); await st.waitForSelector('#session-card');
    ok(await st.evaluate(() => { const s = document.getElementById('session-card').getBoundingClientRect().top;
      const m = document.querySelector('.chronicle-detail-main').getBoundingClientRect().top; return s < m; }), 'phone: the Session card comes first');
    ok(await st.evaluate(() => [...document.querySelectorAll('.chronicle-member-row')].every(r => {
      const t = r.querySelector('.chron-xp-track')?.getBoundingClientRect(), a = r.querySelector('.chronicle-member-actions').getBoundingClientRect();
      return !t || t.top >= a.bottom - 1 || t.right <= a.left; })), 'phone: the XP track does not run under the member menu');
    ok(await st.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: no sideways scroll on the chronicle page');
    await st.click('#btn-grant-xp'); await st.waitForSelector('#grant-xp-amount');
    ok(await st.$eval('#modal-confirm', b => b.classList.contains('btn-primary') && !b.classList.contains('btn-danger')), 'Grant XP confirms with a gold button, not a red one');
    await st.keyboard.press('Escape');
    await st.setViewportSize({ width: 1280, height: 900 });

    // Signed out on a deep link: sign in, land where the link pointed
    const anon = await page({ width: 1280, height: 900 }, 'anon');
    await anon.goto(base + `/chronicles/${chron.id}`); await anon.waitForTimeout(1000);
    ok(await anon.active() === 'page-auth', 'a deep link asks a signed-out visitor to sign in');
    ok(await anon.isVisible('.auth-intro-list'), 'the sign-in page says what the Chantry is (desktop)');
    await anon.fill('#login-username', 'st'); await anon.fill('#login-password', 'pw-nav-test');
    await anon.click('#form-login button[type="submit"]'); await anon.waitForTimeout(1500);
    ok(await anon.active() === 'page-chronicle' && new URL(anon.url()).pathname === `/chronicles/${chron.id}`, 'after signing in, the deep link opens');

    // ── Account page and the header ──
    await pl.goto(base + '/account'); await pl.waitForTimeout(1300);
    ok((await pl.textContent('#settings-content h2')).trim() === 'Account', 'the account page is called Account');
    await pl.click('[data-theme-opt="light"]');
    ok(await pl.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'Appearance switches to Parchment');
    await pl.click('[data-theme-opt="dark"]');
    const tab = await page({ width: 768, height: 1024 }, 'tablet');
    await tab.goto(base + '/'); await tab.api('POST', '/api/auth/login', { username: 'st', password: 'pw-nav-test' });
    await tab.goto(base + '/'); await tab.waitForSelector('#dash-chronicles-section');
    ok(await tab.$eval('#app-header', h => h.offsetHeight) < 110, 'the tablet header stays on one row');
    ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a tablet dashboard');

    // ── My Characters search ──
    await pl.api('POST', '/api/characters', { name: 'Brother Ash', character_type: 'awakened', is_draft: 0, concept: 'Hermit' });
    await pl.goto(base + '/characters'); await pl.waitForSelector('#roster-q');
    ok((await pl.textContent('.page-header .section-title')).trim() === 'My Characters', 'the roster is called My Characters');
    await pl.fill('#roster-q', 'hermit'); await pl.waitForTimeout(200);
    ok((await pl.$$('#roster-grid .character-card')).length === 1 && /1 of 2/.test(await pl.textContent('#roster-count')), 'search narrows the roster');
    await pl.fill('#roster-q', ''); await pl.selectOption('#roster-chron', String(chron.id)); await pl.waitForTimeout(200);
    ok((await pl.$$('#roster-grid .character-card')).length === 1, 'the chronicle filter narrows the roster');
    ok(await pl.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone roster');

    // ── Dialog accessibility ──
    await pl.evaluate(() => App.showModal('Test', '<p>Body</p>', () => {}, 'OK'));
    ok(await pl.$eval('.modal-box', b => b.getAttribute('role') === 'dialog' && b.getAttribute('aria-modal') === 'true'), 'the modal is a dialog');
    await pl.keyboard.press('Escape');
    ok(await pl.$eval('#modal-overlay', o => o.style.display) === 'none', 'Escape closes the dialog');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
