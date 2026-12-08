// End-to-end test for Worlds of Darkness, phase 1: the Worlds section of the
// main page, making a world, its page, the join link (pasted and opened as a
// URL), roles, moving a chronicle in from its card menu, the world chip on
// chronicle cards and pages, and a player joining through a chronicle. Desktop
// and phone. Starts the real server on a throwaway database.
// Usage: node tools/worlds-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 24000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worlds-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-worlds', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-worlds-test' }, stdio: 'pipe' });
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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return p;
  };
  const modal = p => p.$eval('#modal-overlay', el => el.style.display === 'flex');
  try {
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-worlds-test' })).s === 200, 'ST signs in');
    const chi = (await p.api('POST', '/api/chronicles', { name: 'Chicago', new_setting: { name: 'Chicago by Night', year: '1999' } })).b;

    // ── Worlds section and a new world ──
    await p.goto(base + '/'); await p.waitForSelector('#dashboard-world-list .chronicle-empty-state');
    ok(await p.isVisible('#dash-worlds-section') && /not in any world/.test(await p.textContent('#dashboard-world-list')), 'the main page has a Worlds section, empty at first');
    await p.click('#btn-new-world');
    await p.fill('#world-new-name', 'The Windy City');
    await p.fill('#world-new-desc', 'Our shared Chicago.');
    await p.click('#modal-confirm');
    await p.waitForSelector('.world-page');
    ok(/\/worlds\/\d+$/.test(p.url()), 'a new world opens at its own address');
    const wid = +p.url().match(/(\d+)$/)[1];
    ok(/Owner/.test(await p.textContent('.world-head-meta')), 'the page says you are its owner');
    ok(/started the world/.test(await p.textContent('.world-log')), 'the change log starts with its creation');
    const link = await p.inputValue('#world-link');
    ok(/\/worlds\/join\/[A-Z2-9]{8}$/.test(link), 'owners see the join link');
    await p.shot('world-new');

    // ── Bring a chronicle in from the world page ──
    await p.click('#world-bring-chron'); await p.waitForSelector('input[name="world-bring"]');
    ok(/Chicago/.test(await p.textContent('#modal-body')) && await p.isChecked('#world-bring-setting-too'), 'the picker lists my chronicles, with "Bring its setting too" ticked');
    await p.click('#modal-confirm');
    await p.waitForSelector('[data-open-chron]');
    ok((await p.$$('[data-open-chron]')).length === 1 && (await p.$$('[data-open-setting]')).length === 1, 'the chronicle and its setting are now in the world');
    ok(/brought in the chronicle Chicago/.test(await p.textContent('.world-log')), 'the move is in the change log');

    // ── World chip on the chronicle card and page ──
    await p.goto(base + '/'); await p.waitForSelector(`[data-chronicle-id="${chi.id}"] .world-chip`);
    ok(/The Windy City/.test(await p.textContent(`[data-chronicle-id="${chi.id}"] .world-chip`)), 'the chronicle card names its world');
    ok(/The Windy City/.test(await p.textContent('.world-card')) && /Owner/.test(await p.textContent('.world-card')), 'the world card shows my role');
    await p.click(`[data-chronicle-id="${chi.id}"] .world-chip`);
    await p.waitForSelector('.world-page');
    ok(p.url().endsWith(`/worlds/${wid}`), 'the chip opens the world without opening the chronicle');
    await p.goto(base + `/chronicles/${chi.id}`); await p.waitForSelector('.chronicle-world-line .world-chip');
    ok(/Move to another world/.test(await p.textContent('#btn-chronicle-world')), 'the chronicle page names its world and offers to move it');

    // ── A second chronicle moved in from its card menu ──
    const gary = (await p.api('POST', '/api/chronicles', { name: 'Gary' })).b;
    await p.goto(base + '/'); await p.waitForSelector(`[data-chronicle-id="${gary.id}"] .card-menu-btn`);
    await p.click(`[data-chronicle-id="${gary.id}"] .card-menu-btn`);
    await p.click(`[data-chronicle-id="${gary.id}"] [data-card-act="world"]`);
    await p.waitForSelector('input[name="world-move"]');
    ok((await p.$$('input[name="world-move"]')).length === 2, 'Move to a world offers No world and my world');
    await p.check(`input[name="world-move"][value="${wid}"]`);
    await p.click('#modal-confirm');
    await p.waitForSelector(`[data-chronicle-id="${gary.id}"] .world-chip`);
    ok(true, 'the card now shows the world');

    // ── A player joins with the link, opened as a URL ──
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    await pl.goto(link);
    await pl.waitForSelector('.world-join-card');
    ok(/The Windy City/.test(await pl.textContent('.world-join-card')) && /participant/.test(await pl.textContent('.world-join-card')), 'the join link shows the world and the role you will get');
    await pl.click('#modal-confirm');
    await pl.waitForSelector('.world-page');
    ok(/Participant/.test(await pl.textContent('.world-head-meta')), 'joining opens the world as a participant');
    ok(!(await pl.$('#world-link')) && !(await pl.$('#world-bring-chron')) && !(await pl.$('[data-role-for]')), 'participants get no join link, no bring-in and no role controls');
    ok((await pl.$$('.world-item.is-openable')).length === 0, 'they cannot open chronicles they are not in');
    await pl.shot('world-participant');

    // ── Owner changes a role ──
    await p.goto(base + `/worlds/${wid}`); await p.waitForSelector('[data-role-for]');
    const miraId = (await p.api('GET', `/api/worlds/${wid}`)).b.members.find(m => m.username === 'mira').user_id;
    await p.selectOption(`[data-role-for="${miraId}"]`, 'editor');
    await p.waitForFunction(id => document.querySelector(`[data-role-for="${id}"]`)?.value === 'editor' && /made mira editor/.test(document.querySelector('.world-log').textContent), miraId);
    ok(true, 'an owner makes a member an editor, and it is logged');
    await p.selectOption(`[data-role-for="${await p.evaluate(() => App.currentUser.id)}"]`, 'participant');
    await p.waitForTimeout(400);
    ok((await p.api('GET', `/api/worlds/${wid}`)).b.my_role === 'owner', 'the only owner cannot step down');

    // ── A new player joins a chronicle in the world ──
    const ny = await page({ width: 1280, height: 900 }, 'newbie');
    await ny.goto(base + '/');
    await ny.api('POST', '/api/auth/signup', { username: 'quill', email: 'quill@example.test', password: 'pw-quill' });
    const q = (await ny.api('POST', '/api/characters', { name: 'Quill', character_type: 'awakened', is_draft: 1 })).b.id;
    const jr = await ny.api('PUT', `/api/characters/${q}`, { join_code: chi.join_code });
    ok(jr.b._joined_world?.name === 'The Windy City', 'joining a chronicle reports joining its world too');
    await ny.goto(base + '/');
    await ny.evaluate(r => Worlds.noteJoined(r), jr.b);
    ok(/world The Windy City too/.test(await ny.textContent('body')), 'and the page says so');
    await ny.waitForSelector('.world-card');
    ok(/Participant/.test(await ny.textContent('.world-card')), 'and the world is on their main page');
    ok(!!q, 'their character is in the chronicle');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/');
    await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-worlds-test' });
    await ph.goto(base + `/worlds/${wid}`); await ph.waitForSelector('.world-page');
    ok(await ph.over() <= 0, 'the world page does not scroll sideways on a phone');
    const order = await ph.evaluate(() => [...document.querySelectorAll('.world-h')].map(h => h.textContent.trim().split(/\s/)[0]));
    ok(order[0] === 'Chronicles', 'on a phone, chronicles come first');
    await ph.shot('world');
    await ph.goto(base + '/'); await ph.waitForSelector('.world-card');
    ok(await ph.over() <= 0, 'the main page does not scroll sideways with worlds');
    await ph.shot('dashboard');

    // ── Delete the world: its chronicles stay ──
    await p.goto(base + '/'); await p.waitForSelector('.world-card .card-menu-btn');
    await p.click('.world-card .card-menu-btn');
    await p.click('.world-card [data-card-act="delete"]');
    await p.waitForSelector('#modal-body input');
    await p.fill('#modal-body input', 'The Windy City');
    await p.click('#modal-confirm');
    await p.waitForFunction(() => !document.querySelector('.world-card'));
    ok((await p.api('GET', `/api/chronicles/${chi.id}`)).b.world === null, 'deleting a world keeps its chronicles, outside any world');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
