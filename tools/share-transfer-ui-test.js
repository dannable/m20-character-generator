// End-to-end test for share IDs, offers and troupe Storytellers: the share ID
// on the Account page and on a chronicle a player joins; giving a character to
// another player by share ID (checked before sending, accepted on their main
// page); inviting a second Storyteller who then runs the chronicle; removing
// them. Desktop and phone. Starts the real server on a throwaway database.
// Usage: node tools/share-transfer-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 23000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'share-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-share', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-share-test' }, stdio: 'pipe' });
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
    const p = await page({ width: 1440, height: 1000 }, 'st');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-share-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Troupe Saga', year: '1999' })).b;
    const pl = await page({ width: 1280, height: 900 }, 'mira');
    await pl.goto(base + '/');
    const mira = (await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' })).b;
    const pc = (await pl.api('POST', '/api/characters', { name: 'Mira Vance', character_type: 'awakened', is_draft: 0, join_code: chron.join_code })).b.id;
    const co = await page({ width: 1280, height: 900 }, 'cost');
    await co.goto(base + '/');
    const cost = (await co.api('POST', '/api/auth/signup', { username: 'cost', email: 'cost@example.test', password: 'pw-cost' })).b;
    ok(/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(mira.share_id || '') && /^[0-9A-F]{4}-[0-9A-F]{4}$/.test(cost.share_id || ''), 'new accounts get a share ID');

    // ── The Account page shows it, with Copy ──
    await co.goto(base + '/account'); await co.waitForSelector('.share-id-code');
    ok((await co.textContent('.share-id-code')).trim() === cost.share_id && await co.isVisible('[data-copy-share]'), 'the Account page shows the share ID with Copy');
    await co.shot('account');

    // ── A player sees theirs on a chronicle they joined ──
    await pl.goto(base + '/'); await pl.waitForSelector('#dashboard-playing-list .chronicle-card');
    ok((await pl.textContent('#dashboard-playing-list')).includes(mira.share_id), 'a joined chronicle’s card shows the player’s share ID');

    // ── Giving a character away ──
    await pl.goto(`${base}/c/${pc}`); await pl.waitForSelector('#sheet-more-btn');
    await pl.click('#sheet-more-btn'); await pl.click('[data-sheet-act="give"]');
    await pl.waitForSelector('#transfer-to');
    ok(await pl.$eval('#modal-confirm', b => b.disabled), 'Send is off until a real share ID is typed');
    await pl.fill('#transfer-to', '0000-0000'); await pl.waitForTimeout(400);
    ok(/No one has that share ID/.test(await pl.textContent('#transfer-who')) && await pl.$eval('#modal-confirm', b => b.disabled), 'an unknown ID says so');
    await pl.fill('#transfer-to', cost.share_id.toLowerCase()); await pl.waitForSelector('.transfer-who-ok');
    ok(/That is cost/.test(await pl.textContent('#transfer-who')) && await pl.$eval('#modal-confirm', b => !b.disabled), 'a real one names its owner before sending');
    await pl.shot('give-dialog');
    await pl.click('#modal-confirm'); await pl.waitForTimeout(500);
    ok((await pl.api('GET', `/api/characters/${pc}`)).s === 200, 'it is still mira’s until accepted');
    await pl.click('#sheet-more-btn'); await pl.click('[data-sheet-act="give"]'); await pl.waitForTimeout(300);
    ok(/is offered to/.test(await pl.textContent('#modal-body')) && /Cancel the offer/.test(await pl.textContent('#modal-confirm')), 'opening it again shows the open offer, with Cancel');
    await pl.click('.modal-footer .btn-ghost');

    await co.goto(base + '/'); await co.waitForSelector('#dash-offers:not([hidden]) .dash-offer');
    ok(/mira/.test(await co.textContent('#dash-offers')) && /Mira Vance/.test(await co.textContent('#dash-offers')), 'the recipient sees the offer on their main page');
    await co.shot('offer');
    await co.click('[data-offer-act="accept"]'); await co.waitForTimeout(900);
    ok((await co.api('GET', `/api/characters/${pc}`)).s === 200 && (await pl.api('GET', `/api/characters/${pc}`)).s === 403, 'accepting makes it theirs');
    ok(await co.$eval('#dash-offers', el => el.hidden), 'and the offer is gone');

    // ── Inviting a second Storyteller ──
    await p.goto(`${base}/chronicles/${chron.id}`); await p.waitForSelector('#chronicle-storytellers');
    ok(/Owner/.test(await p.textContent('#chronicle-storytellers')) && (await p.textContent('#chronicle-member-list')).includes(cost.share_id), 'the chronicle lists its Storytellers, and members show their player’s share ID');
    await p.click('#chron-st-invite'); await p.waitForSelector('#transfer-to');
    await p.fill('#transfer-to', cost.share_id); await p.waitForSelector('.transfer-who-ok');
    await p.click('#modal-confirm'); await p.waitForSelector('[data-offer-cancel]');
    ok(/Invited cost/.test(await p.textContent('#chron-st-pending')), 'the open invite shows, with Cancel');
    await p.shot('storytellers');
    await co.goto(base + '/'); await co.waitForSelector('.dash-offer');
    ok(/invites you to run/.test(await co.textContent('#dash-offers')), 'the invite reaches them');
    await co.click('[data-offer-act="accept"]'); await co.waitForTimeout(900);
    ok(/Troupe Saga/.test(await co.textContent('#dashboard-chronicle-list')) && /with st/.test(await co.textContent('#dashboard-chronicle-list')), 'they now run it, listed with the other Storyteller');
    await co.goto(`${base}/chronicles/${chron.id}`); await co.waitForSelector('#chronicle-storytellers');
    ok(await co.isVisible('#btn-grant-xp') && /cost \(you\)/.test(await co.textContent('#chronicle-storytellers')), 'they get the Storyteller’s page');

    // ── Removing a Storyteller ──
    await p.goto(`${base}/chronicles/${chron.id}`); await p.waitForSelector('[data-st-remove]');
    const costRow = await p.$$eval('.chron-st-row', rows => rows.findIndex(r => r.textContent.includes('cost')));
    await (await p.$$('[data-st-remove]'))[costRow].click(); await p.waitForTimeout(200);
    await p.click('#modal-confirm'); await p.waitForTimeout(800);
    ok(!/cost/.test(await p.textContent('#chronicle-storytellers')) && (await co.api('GET', `/api/chronicles/${chron.id}`)).s === 403, 'removing them takes their access away');
    ok(await p.over() <= 0, 'desktop: nothing scrolls sideways');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-share-test' });
    await ph.goto(`${base}/chronicles/${chron.id}`); await ph.waitForSelector('#chronicle-storytellers');
    ok(await ph.over() <= 0, 'phone: the chronicle page fits');
    await ph.goto(base + '/account'); await ph.waitForSelector('.share-id-code');
    ok(await ph.over() <= 0, 'phone: the Account page fits');
    await ph.shot('account');
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
