// End-to-end UI test for personal Webs (BACKGROUNDS-WEB-PLAN phase 3): a
// player with a character in no chronicle starts a Web of their own from the
// sheet, names an ally and a home (added at once), opens the full workspace;
// then joins a chronicle and brings them in as requests the Storyteller sees.
// Usage: node tools/personal-web-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-web-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-personal-web-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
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
      // ── A player with a character in no chronicle ──
      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      ok((await pl.api('POST', '/api/auth/signup', { username: `ana-${label}`, email: `ana-${label}@example.test`, password: 'pw-player' })).s === 201, `${label}: player signs up`);
      const ch = await pl.api('POST', '/api/characters', { name: 'Ana', character_type: 'awakened', is_draft: 1, backgrounds: { allies: 2, mentor: 1, avatar: 2 } });
      const ana = ch.b.id;
      ok(ch.s === 201 && !ch.b.chronicle_id, `${label}: Ana belongs to no chronicle`);
      await pl.goto(base + '/'); await pl.waitForTimeout(700);
      await pl.evaluate(id => App.viewCharacter(id), ana); await pl.waitForSelector('#btn-personal-start');
      ok(/A Web of your own/.test(await pl.textContent('.setting-player-banner')), `${label}: the sheet offers a Web of her own`);
      await pl.click('#btn-personal-start'); await pl.waitForSelector('.setting-player .sp-bg-card');
      ok(/Ana’s Web/.test(await pl.textContent('.setting-player h2')) && (await pl.$$('.setting-player .setting-tab')).length === 1, `${label}: it opens on her Backgrounds`);
      ok(/at once/.test(await pl.textContent('.sp-personal-note')), `${label}: everything she adds is made at once`);
      await pl.click('[data-new-bg="allies"]'); await pl.waitForSelector('#rq-name');
      ok(/Add to the Web/.test(await pl.textContent('#modal-confirm')), `${label}: the button says it goes straight on`);
      await pl.fill('#rq-name', 'Dana Ruiz'); await pl.fill('#rq-role', 'beat cop');
      await pl.click('#modal-confirm'); await pl.waitForTimeout(700);
      ok(/Dana Ruiz/.test(await pl.textContent('.sp-bg-card[data-bg="allies"]')) && !(await pl.$('.sp-request.open')), `${label}: Dana is her ally at once`);
      // A full sheet for Dana (phase 4)
      await pl.click('.sp-bg-card[data-bg="allies"] [data-build-sheet]'); await pl.waitForSelector('#npc-kind');
      ok((await pl.inputValue('#npc-kind')) === 'mortal', `${label}: building Dana a sheet starts from her line (mortal)`);
      await pl.click('#modal-confirm'); await pl.waitForSelector('#fe-merits-list');
      const danaSheet = await pl.evaluate(() => App.currentCharId);
      ok(!!danaSheet, `${label}: Free Build opens on Dana’s new sheet`);
      await pl.evaluate(id => SettingPlayer.openPersonal(id, null), ana); await pl.waitForSelector('[data-open-sheet]');
      ok(!(await pl.$('.sp-bg-card[data-bg="allies"] [data-build-sheet]')), `${label}: back on her Backgrounds, Dana has a Sheet button instead`);
      // The roster marks Dana's sheet as an NPC, and can show either kind alone
      await pl.evaluate(() => App.showRoster()); await pl.waitForSelector('.character-card');
      const cards = await pl.$$eval('.character-card', cs => cs.map(c => ({ name: c.querySelector('.card-name').textContent, npc: c.classList.contains('is-npc') })));
      ok(cards.some(c => /Dana Ruiz/.test(c.name) && /NPC/.test(c.name) && c.npc) && cards.some(c => /^Ana/.test(c.name) && !/NPC/.test(c.name) && !c.npc), `${label}: the roster marks Dana as an NPC, not Ana`);
      ok(await pl.isVisible('#roster-kind'), `${label}: with both kinds, the roster offers a filter`);
      await pl.selectOption('#roster-kind', 'npc'); await pl.waitForTimeout(150);
      ok((await pl.$$eval('.character-card .card-name', cs => cs.map(c => c.textContent))).every(n => /Dana Ruiz/.test(n)), `${label}: NPCs only shows Dana`);
      await pl.selectOption('#roster-kind', 'pc'); await pl.waitForTimeout(150);
      ok((await pl.$$eval('.character-card .card-name', cs => cs.map(c => c.textContent))).every(n => /^Ana/.test(n)), `${label}: characters only shows Ana`);
      await pl.selectOption('#roster-kind', '');
      await pl.shot('1b-roster');
      await pl.evaluate(id => SettingPlayer.openPersonal(id, null), ana); await pl.waitForSelector('[data-new-free="place"]');
      await pl.click('[data-new-free="place"]'); await pl.waitForSelector('#rq-link');
      await pl.fill('#rq-name', 'Flat on Halsted'); await pl.click('#modal-confirm'); await pl.waitForTimeout(700);
      ok(/Home: Flat on Halsted/.test(await pl.textContent('.sp-life')), `${label}: and her flat is home`);
      await pl.shot('1-personal-backgrounds');
      // The full workspace, and back
      await pl.click('#sp-open-ws'); await pl.waitForSelector('.setting-page');
      ok(/own Web/.test(await pl.textContent('.setting-era')) && await pl.$('#setting-personal-bgs'), `${label}: the full workspace opens, with a way back to her Backgrounds`);
      await pl.shot('2-personal-workspace');
      await pl.click('#setting-personal-bgs'); await pl.waitForSelector('.setting-player .sp-bg-card');
      await pl.evaluate(id => App.viewCharacter(id), ana); await pl.waitForSelector('#btn-personal-web');
      ok(/1 tie, 1 link/.test(await pl.textContent('.setting-player-banner')), `${label}: the sheet’s banner counts what’s on it`);

      // ── She joins a chronicle ──
      const st = await mkPage(`${label}/st`, viewport);
      await st.goto(base + '/');
      await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      const chron = (await st.api('POST', '/api/chronicles', { name: `Chicago (${label})`, year: '1999' })).b;
      const S = `/api/chronicles/${chron.id}/setting`;
      await st.api('GET', S);
      ok((await pl.api('PUT', `/api/characters/${ana}`, { join_code: chron.join_code })).s === 200, `${label}: Ana joins the chronicle`);
      await pl.evaluate(id => App.viewCharacter(id), ana); await pl.waitForSelector('#btn-bring-personal');
      ok(/2 things on Ana’s Web could come into this chronicle/.test(await pl.textContent('.setting-player-banner')), `${label}: the banner offers to bring her Web in`);
      await pl.shot('3-bring-in');
      await pl.click('#btn-bring-personal'); await pl.waitForSelector('#modal-confirm');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.setting-player .sp-bg-card');
      ok((await pl.$$('.sp-request.open')).length === 2, `${label}: both wait for the Storyteller`);
      const reqs = (await st.api('GET', `${S}/requests`)).b;
      ok(reqs.length === 2 && reqs.some(r => r.content.name === 'Dana Ruiz') && reqs.some(r => r.content.link === 'home'), `${label}: the Storyteller has both requests`);
      const dReq = reqs.find(r => r.content.name === 'Dana Ruiz');
      const dCast = (await st.api('POST', `${S}/requests/${dReq.id}/approve`, {})).b.result.cast_id;
      const sd = (await st.api('GET', S)).b;
      ok(sd.cast.find(k => k.id === dCast)?.character_id && sd.npc_sheets.some(x => x.id === sd.cast.find(k => k.id === dCast).character_id), `${label}: approved, Dana brings her sheet into the chronicle`);
      await st.goto(`${base}/settings/${sd.setting.id}`); await st.waitForSelector('.setting-page');
      await st.evaluate(id => SettingUI._editCast(id), dCast); await st.waitForSelector('#sk-open-sheet');
      await st.click('#sk-open-sheet'); await st.waitForTimeout(900);
      ok(await st.evaluate(() => document.querySelector('#page-sheet')?.classList.contains('active') && /Dana Ruiz/.test(document.querySelector('#page-sheet').textContent)),
        `${label}: the Storyteller opens Dana’s sheet from the cast`);
      await pl.evaluate(id => App.viewCharacter(id), ana); await pl.waitForSelector('.setting-player-banner');
      ok(!(await pl.$('#btn-bring-personal')), `${label}: nothing left to bring in`);
      ok((await pl.api('GET', `/api/characters/${ana}/personal-web`)).b.setting?.counts.ties === 1, `${label}: her own Web is kept`);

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
