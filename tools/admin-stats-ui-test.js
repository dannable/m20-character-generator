// End-to-end UI test for the admin page (2026-12-13): the Overview shows
// Worlds and Settings cards (city settings apart from personal Webs), and the
// user list marks users who connected Discord with its icon, named in the
// tooltip and the Manage dialog.
// Usage: node tools/admin-stats-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-stats-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-admin-stats-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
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
    // Two players, one with Discord connected (written straight into the test's own database)
    const pre = await mkPage('setup', { width: 1280, height: 950 });
    await pre.goto(base + '/');
    for (const n of ['dana', 'eli']) await pre.api('POST', '/api/auth/signup', { username: n, email: `${n}@example.test`, password: 'pw-player' }).then(() => pre.api('POST', '/api/auth/logout'));
    const { DatabaseSync } = require('node:sqlite');
    const file = fs.readdirSync(dataDir).find(f => f.endsWith('.db') && /character/.test(f)) || 'characters.db';
    const sq = new DatabaseSync(path.join(dataDir, file));
    sq.prepare(`UPDATE users SET discord_id = '1234567890', discord_username = 'dana_the_mage' WHERE username = 'dana'`).run();
    sq.close();
    await pre.context().close();

    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const st = await mkPage(`${label}/st`, viewport);
      await st.goto(base + '/');
      await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      if (label === 'desktop') {
        const w = await st.api('POST', '/api/worlds', { name: 'Great White North' });
        ok(w.s === 201 || w.s === 200, 'a world is made');
        await st.api('POST', '/api/chronicles', { name: 'Mystic Toronto', new_setting: { name: 'Toronto', year: '2000' } });
        await st.api('POST', '/api/living-settings', { name: 'Montreal' });
      }
      const stats = (await st.api('GET', '/api/admin/stats')).b;
      ok(stats.totals.worlds === 1 && stats.worlds.active === 1 && stats.totals.settings === 2 && stats.settings.in_play === 1,
        `${label}: the stats count worlds and settings (${stats.totals.worlds} worlds, ${stats.totals.settings} settings, ${stats.settings?.in_play} in play)`);
      await st.goto(base + '/admin'); await st.waitForSelector('.admin-stat-card');
      const cards = await st.$$eval('.admin-stat-card', cs => cs.map(c => c.textContent.replace(/\s+/g, ' ').trim()));
      const wc = cards.find(c => /Worlds/.test(c)), sc = cards.find(c => /Settings/.test(c));
      ok(wc && /^1 Worlds/.test(wc) && /1 active/.test(wc), `${label}: a Worlds card (${wc})`);
      ok(sc && /^2 Settings/.test(sc) && /1 in play/.test(sc), `${label}: a Settings card (${sc})`);
      await st.shot('1-overview');

      await st.evaluate(() => App.showAdminUsers()); await st.waitForSelector('#admin-tbody tr');
      const rows = await st.$$eval('#admin-tbody tr', rs => rs.map(r => ({ text: r.textContent, icon: r.querySelector('.admin-discord')?.getAttribute('aria-label') || '' })));
      const dana = rows.find(r => /dana@example/.test(r.text)), eli = rows.find(r => /eli@example/.test(r.text));
      ok(dana?.icon === 'Discord connected: dana_the_mage', `${label}: Dana’s row has the Discord icon, named (${dana?.icon})`);
      ok(eli && !eli.icon, `${label}: Eli’s doesn’t`);
      ok(!(await st.content()).includes('1234567890'), `${label}: the Discord id itself isn’t sent`);
      await st.shot('2-users');
      const id = (await st.api('GET', '/api/admin/users')).b.users.find(u => u.username === 'dana').id;
      await st.evaluate(id => App.manageUser(id), id); await st.waitForSelector('.admin-manage-meta');
      ok(/Discord: dana_the_mage/.test(await st.textContent('.admin-manage-meta')), `${label}: Manage names the Discord account`);
      await st.keyboard.press('Escape');
      const over = await st.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(over <= 1 || label === 'mobile', `${label}: no horizontal scroll (${over}px)`);
      await st.context().close();
    }
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
