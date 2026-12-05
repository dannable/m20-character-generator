// End-to-end test for random NPCs and places (WEB-PLAN-2026-12-04.md, step 6e):
// roll from the Web's ＋ Add menu, roll again, edit, add, and check what was
// saved; the names heritage is remembered; the same on a phone.
// Starts the real server on a throwaway database.
// Usage: node tools/setting-generators-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 25000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-gen-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-generators', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-gen-test' }, stdio: 'pipe' });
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
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-gen-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const P = `/api/chronicles/${chron.id}/setting`;
    const cam = (await p.api('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect' })).b;
    await p.api('POST', `${P}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam.id });
    const sid = (await p.api('GET', '/api/living-settings')).b[0].id;
    const S = `/api/living-settings/${sid}/setting`;

    // ── Random NPC from the ＋ Add menu ──
    await p.goto(`${base}/settings/${sid}?tab=web`); await p.waitForSelector('#web-nodes .web-node');
    await p.click('#web-add'); await p.click('[data-add="cast"][data-random]');
    await p.waitForFunction(() => document.querySelector('#wa-name')?.value);
    const v = sel => p.inputValue(sel);
    ok(await v('#wa-role') && await v('#wa-faction') === String(cam.id) && await v('#wa-text1') && await v('#wa-text2'), 'Random NPC fills the name, role, faction, manner and notes');
    ok(await p.$eval('#wa-more', d => d.open) && (await p.textContent('#wa-roll')) === 'Roll again', 'the text opens, and the button offers another roll');
    ok(await p.evaluate(() => document.activeElement?.id === 'wa-roll'), 'focus is on Roll again');
    const first = await v('#wa-name'); let changed = false;
    for (let i = 0; i < 5 && !changed; i++) { await p.click('#wa-roll'); changed = (await v('#wa-name')) !== first; }
    ok(changed, 'Roll again gives someone else');
    ok((await p.api('GET', S)).b.cast.length === 0, 'nothing is saved until Add');
    await p.fill('#wa-name', 'Edited Name'); await p.fill('#wa-role', 'Keeper of the keys');
    const notes = await v('#wa-text2'), manner = await v('#wa-text1');
    await p.click('#wa-save'); await p.waitForFunction(() => /Edited Name/.test(document.querySelector('#web-panel')?.textContent || ''));
    const k = (await p.api('GET', S)).b.cast.find(c => c.name === 'Edited Name');
    ok(k && k.role === 'Keeper of the keys' && k.faction_id === cam.id && k.notes === notes && k.public_text === manner && k.line === 'vampire', 'Add saves what was rolled and edited');

    // ── Names heritage ──
    await p.click('#web-add'); await p.click('[data-add="cast"]:not([data-random])'); await p.waitForSelector('#wa-roll');
    ok(!(await v('#wa-name')), 'plain ＋ NPC stays empty until you roll');
    await p.selectOption('#wa-heritage', 'japanese');
    await p.click('#wa-roll'); await p.waitForFunction(() => document.querySelector('#wa-name')?.value);
    const jp = await p.evaluate(n => SettingGen.NAMES.japanese.sur.some(s => n.endsWith(' ' + s)), await v('#wa-name'));
    ok(jp, 'a chosen heritage gives its names');
    await p.click('#wa-cancel');
    await p.click('#web-add'); await p.click('[data-add="cast"][data-random]'); await p.waitForFunction(() => document.querySelector('#wa-name')?.value);
    ok(await v('#wa-heritage') === 'japanese', 'the heritage is remembered');
    await p.click('#wa-cancel');

    // ── Random place ──
    await p.click('#web-add'); await p.click('[data-add="place"][data-random]');
    await p.waitForFunction(() => document.querySelector('#wa-name')?.value && document.querySelector('#wa-sub')?.value);
    ok(await v('#wa-text1') && /^An? /.test(await v('#wa-text1')) && await v('#wa-text2'), 'Random place fills a kind, a description and some trouble');
    const place = { name: await v('#wa-name'), kind: await v('#wa-sub'), holder: await v('#wa-holder'), desc: await v('#wa-text1') };
    await p.shot('1-random-place');
    await p.click('#wa-save');
    let pl = null;
    for (let i = 0; i < 40 && !pl; i++) { pl = (await p.api('GET', S)).b.places.find(x => x.name === place.name); if (!pl) await p.waitForTimeout(150); }
    ok(pl && pl.kind === place.kind && pl.description === place.desc && String(pl.controller_id || '') === place.holder, 'Add saves the place, with who holds it');
    // A place added by hand can now be given a holder too
    await p.click('#web-add'); await p.click('[data-add="place"]:not([data-random])'); await p.waitForSelector('#wa-holder');
    await p.fill('#wa-name', 'The Velvet Room'); await p.selectOption('#wa-holder', String(cam.id)); await p.click('#wa-save'); await p.waitForFunction(() => /The Velvet Room/.test(document.querySelector('#web-panel')?.textContent || ''));
    ok((await p.api('GET', S)).b.places.find(x => x.name === 'The Velvet Room')?.controller_id === cam.id, 'Held by works for any new place');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.context().addCookies(await p.context().cookies());
    await ph.goto(`${base}/settings/${sid}?tab=web`); await ph.waitForSelector('#web-ph-add');
    await ph.click('#web-ph-add'); await ph.waitForSelector('#wa-kind');
    await ph.selectOption('#wa-kind', 'cast'); await ph.waitForSelector('#wa-roll');
    await ph.click('#wa-roll'); await ph.waitForFunction(() => document.querySelector('#wa-name')?.value);
    ok(!!(await ph.inputValue('#wa-role')) && (await ph.over()) <= 1, 'phone: roll an NPC in the Add sheet, with no sideways scroll');
    await ph.shot('2-random-npc');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
