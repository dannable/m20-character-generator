// End-to-end UI test for Background placeholders (2026-12-13): a player's
// character joins a chronicle with Allies, a Sanctum and Retainers; blank
// placeholders appear on the Web; finishing offers to name them; the
// Backgrounds tab marks them "Not named yet" with Name…; naming one goes to the
// Storyteller, who sees the blanks on the map.
// Usage: node tools/bg-placeholders-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-ph-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-bg-ph-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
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
      const chron = (await st.api('POST', '/api/chronicles', { name: `Mystic Toronto (${label})`, year: '1999' })).b;
      const S = `/api/chronicles/${chron.id}/setting`;
      const sid = (await st.api('GET', S)).b.setting.id;

      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      ok((await pl.api('POST', '/api/auth/signup', { username: `bill-${label}`, email: `bill-${label}@example.test`, password: 'pw-player' })).s === 201, `${label}: player signs up`);
      const ch = (await pl.api('POST', '/api/characters', { name: 'Bill', character_type: 'awakened', is_draft: 1, backgrounds: { avatar: 2, allies: 1, sanctum: 2, retainers: 2 } })).b;
      const r = await pl.api('PUT', `/api/characters/${ch.id}`, { join_code: chron.join_code });
      ok(r.s === 200 && r.b.chronicle_id === chron.id, `${label}: Bill joins the chronicle`);
      const fin = await pl.api('PUT', `/api/characters/${ch.id}`, { is_draft: 0 });
      ok(fin.b._bg_placeholders === 3, `${label}: finishing Bill makes three placeholders (${fin.b._bg_placeholders})`);

      // The creator's offer, as it appears after finishing
      await pl.reload(); await pl.waitForFunction(() => !!App.currentUser);
      await pl.evaluate(c => { App.viewCharacter(c.id).then(() => Creator._offerNaming(c)); }, fin.b);
      await pl.waitForSelector('#modal-confirm:has-text("Name them now")');
      ok(/3 blank placeholders/.test(await pl.textContent('#modal-body')), `${label}: finishing offers to name the three blanks`);
      await pl.shot('1-offer');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-bg-card[data-bg="allies"]');
      const card = await pl.textContent('.sp-bg-card[data-bg="allies"]');
      ok(/Bill’s ally/.test(card) && /Not named yet/.test(card), `${label}: the Backgrounds tab shows Bill’s ally, not named yet`);
      ok(/Bill’s Sanctum/.test(await pl.textContent('.sp-bg-card[data-bg="sanctum"]')) && /2 members/.test(await pl.textContent('.sp-bg-card[data-bg="retainers"]')), `${label}: and the Sanctum and the household of two`);
      ok(/all in use/.test(card), `${label}: the placeholder holds the dots`);
      await pl.shot('2-backgrounds');
      await pl.click('.sp-bg-card[data-bg="allies"] [data-mine]'); await pl.waitForSelector('#rm-name');
      ok((await pl.inputValue('#rm-name')) === '' && /Name Bill’s ally/.test(await pl.textContent('#modal-title')), `${label}: Name… starts blank`);
      await pl.fill('#rm-name', 'Rosa Diaz'); await pl.fill('#rm-role', 'paramedic');
      await pl.click('#modal-confirm'); await pl.waitForTimeout(500);
      ok(/Change waiting/.test(await pl.textContent('.sp-bg-card[data-bg="allies"]')), `${label}: naming her goes to the Storyteller`);
      const reqs = (await st.api('GET', `${S}/requests`)).b.filter(x => x.status === 'open');
      ok(reqs.length === 1 && reqs[0].content.name === 'Rosa Diaz', `${label}: the Storyteller has the request`);

      await st.goto(`${base}/settings/${sid}?tab=web`); await st.waitForSelector('.setting-ws'); await st.waitForTimeout(800);
      // The map on a desktop; the list on a phone
      const names = label === 'desktop' ? await st.$$eval('#web-nodes .web-node', ns => ns.map(n => n.getAttribute('aria-label') || '').join(' | '))
        : await st.textContent('#chronicle-content');
      ok(/Bill’s ally/.test(names) && /Bill’s Sanctum/.test(names) && /Bill’s Retainers/.test(names), `${label}: the Storyteller sees the blanks on the Web`);
      await st.shot('3-web');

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
