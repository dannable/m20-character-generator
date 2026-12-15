// End-to-end test for deleting chronicles and settings: a Delete button on
// their cards and pages, a warning that it cannot be undone, the name typed to
// confirm, and what is kept (player characters, a chronicle's setting). A
// setting still played in a chronicle can't be deleted. Desktop and phone.
// Starts the real server on a throwaway database.
// Usage: node tools/delete-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 23000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'delete-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-delete', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-del-test' }, stdio: 'pipe' });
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
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-del-test' })).s === 200, 'ST signs in');
    const doomed = (await p.api('POST', '/api/chronicles', { name: 'Doomed Saga', year: '1999' })).b;
    const kept = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: doomed.join_code })).b.id;
    await p.api('GET', `/api/chronicles/${doomed.id}/setting`);   // makes its setting
    await p.api('GET', `/api/chronicles/${kept.id}/setting`);
    const lone = (await p.api('POST', '/api/living-settings', { name: 'Lonely City', year: '1920' })).b;
    const modalOpen = () => p.$eval('#modal-overlay', el => el.style.display === 'flex');
    const pick = async (pg, card, act) => {
      await pg.click(`${card} .card-menu-btn`);
      await pg.waitForSelector(`${card} .card-menu-list:not([hidden])`);
      await pg.click(`${card} [data-card-act="${act}"]`);
    };
    const chron = id => `[data-chronicle-id="${id}"]`, sett = id => `.setting-dash-card[data-sid="${id}"]`;

    // ── The ⋯ menu: small, bottom right, no loud Delete on the card ──
    await p.goto(base + '/'); await p.waitForSelector(`${chron(doomed.id)} .card-menu-btn`);
    ok(!(await p.$('.chronicle-card .btn-danger')), 'no red Delete button on the cards');
    ok(await p.$eval(chron(doomed.id), card => {
      const b = card.querySelector('.card-menu-btn').getBoundingClientRect(), r = card.getBoundingClientRect();
      return r.right - b.right < 16 && r.bottom - b.bottom < 16;
    }), 'the ⋯ button sits in the card’s bottom-right corner');
    await p.click(`${chron(doomed.id)} .card-menu-btn`);
    ok(await p.isVisible(`${chron(doomed.id)} [data-card-act="archive"]`) && await p.isVisible(`${chron(doomed.id)} [data-card-act="delete"]`)
      && !(await p.$('#btn-delete-chronicle')), 'it opens Archive and Delete without opening the chronicle');
    await p.shot('card-menu');
    await p.keyboard.press('Escape');
    ok(await p.$eval(`${chron(doomed.id)} .card-menu-list`, m => m.hidden) && await p.evaluate(() => document.activeElement?.classList.contains('card-menu-btn')), 'Escape closes it and returns focus');

    // ── Archive and unarchive a chronicle ──
    await pick(p, chron(doomed.id), 'archive'); await p.waitForTimeout(600);
    ok(await p.$eval(chron(doomed.id), c => !!c.closest('details') && c.classList.contains('chronicle-card-inactive')), 'an archived chronicle moves into Archived chronicles');
    ok((await pl.api('GET', `/api/characters/${mira}`)).b.chronicle_id === doomed.id, 'archiving keeps its members');
    ok((await pl.api('GET', `/api/chronicles/join/${doomed.join_code}`)).s === 404, 'its join code is off');
    await p.click('.inactive-chronicles-summary');
    await pick(p, chron(doomed.id), 'unarchive'); await p.waitForTimeout(600);
    ok(await p.$eval(chron(doomed.id), c => !c.closest('details')), 'unarchive brings it back');

    // ── Archive and unarchive a setting ──
    await pick(p, sett(lone.id), 'archive'); await p.waitForTimeout(600);
    ok(await p.$eval(sett(lone.id), c => !!c.closest('details')) && (await p.api('GET', `/api/living-settings/${lone.id}`)).b.archived === true, 'an archived setting folds into Archived settings');
    await p.click('#dashboard-setting-list .inactive-chronicles-summary');
    await pick(p, sett(lone.id), 'unarchive'); await p.waitForTimeout(600);
    ok(await p.$eval(sett(lone.id), c => !c.closest('details')), 'and comes back');

    // ── A chronicle, from its card ──
    await p.goto(base + '/'); await p.waitForSelector(chron(doomed.id));
    await pick(p, chron(doomed.id), 'delete'); await p.waitForSelector('#modal-delete-name-input');
    const body = await p.textContent('#modal-body');
    ok(/cannot be undone/i.test(body) && /Doomed Saga/.test(body) && /1 player character/.test(body) && /setting is kept/.test(body), 'the chronicle dialog warns it cannot be undone and says what stays');
    ok(await p.$eval('#modal-confirm', b => b.disabled && /Delete chronicle/.test(b.textContent) && b.classList.contains('btn-danger')), 'Delete is red and off until the name is typed');
    await p.shot('chronicle-dialog');
    await p.fill('#modal-delete-name-input', 'Doomed'); 
    ok(await p.$eval('#modal-confirm', b => b.disabled), 'a wrong name keeps it off');
    await p.click('.modal-footer .btn-ghost');
    ok(!(await modalOpen()) && (await p.api('GET', `/api/chronicles/${doomed.id}`)).s === 200, 'Cancel deletes nothing');
    ok(new URL(p.url()).pathname === '/' && !(await p.$('#btn-delete-chronicle')), 'clicking Delete on the card did not open the chronicle');
    await pick(p, chron(doomed.id), 'delete'); await p.waitForSelector('#modal-delete-name-input');
    await p.fill('#modal-delete-name-input', 'Doomed Saga');
    ok(await p.$eval('#modal-confirm', b => !b.disabled), 'the right name turns it on');
    await p.press('#modal-delete-name-input', 'Enter'); await p.waitForTimeout(800);
    ok((await p.api('GET', `/api/chronicles/${doomed.id}`)).s === 404, 'the chronicle is deleted');
    ok(!(await p.$(chron(doomed.id))) && await p.$(chron(kept.id)), 'its card goes; the others stay');
    const ch = (await pl.api('GET', `/api/characters/${mira}`)).b;
    ok(ch.id === mira && !ch.chronicle_id, 'the player’s character is kept, out of the chronicle');
    const sets = (await p.api('GET', '/api/living-settings')).b;
    ok(sets.some(x => x.name === 'Doomed Saga'), 'its setting is kept');

    // ── A setting a chronicle plays in can't go ──
    const keptSid = sets.find(x => x.chronicles.some(c => c.id === kept.id)).id;
    await p.goto(`${base}/settings/${keptSid}`); await p.waitForSelector('#setting-delete');
    await p.click('#setting-delete'); await p.waitForTimeout(200);
    ok(/in use/.test(await p.textContent('#modal-title')) && /Chicago by Night/.test(await p.textContent('#modal-body')) && !(await p.$('#modal-delete-name-input')), 'a setting in use says to detach it first, with nothing to confirm');
    await p.click('#modal-confirm'); await p.waitForTimeout(200);
    ok(!(await modalOpen()) && (await p.api('GET', `/api/living-settings/${keptSid}`)).s === 200, 'and is not deleted');

    // ── A setting, from its card ──
    await p.goto(base + '/'); await p.waitForSelector(sett(lone.id));
    await pick(p, sett(lone.id), 'delete'); await p.waitForSelector('#modal-delete-name-input');
    ok(/cannot be undone/i.test(await p.textContent('#modal-body')) && !!(await p.$('#delete-export-first')) && new URL(p.url()).pathname === '/', 'the setting dialog warns and offers to export first, without opening the setting');
    await p.shot('setting-dialog');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#delete-export-first')]);
    ok(/lonely-city/.test(dl.suggestedFilename()) && await modalOpen(), 'export first downloads it and leaves the dialog open');
    await p.fill('#modal-delete-name-input', 'Lonely City'); await p.click('#modal-confirm'); await p.waitForTimeout(800);
    ok((await p.api('GET', `/api/living-settings/${lone.id}`)).s === 404 && !(await p.$(sett(lone.id))), 'the setting is deleted and its card goes');

    // ── A setting with a city in it, from its own page, typed key by key ──
    const city = (await p.api('POST', '/api/living-settings', { name: 'Toronto', year: '1999' })).b;
    await p.api('POST', `/api/living-settings/${city.id}/starter`, { id: 'crossroads' });
    await p.goto(`${base}/settings/${city.id}`); await p.waitForSelector('#setting-delete'); await p.waitForTimeout(500);
    await p.click('#setting-delete'); await p.waitForSelector('#modal-delete-name-input');
    const btnOff = () => p.$eval('#modal-confirm', b => b.disabled);
    ok(await btnOff() && await p.evaluate(() => document.activeElement?.id) === 'modal-delete-name-input', 'setting page: the button starts off, and the name box has focus');
    await p.keyboard.type('Toron', { delay: 20 });
    ok(await btnOff() && /not a match/i.test(await p.textContent('#modal-delete-name-state')), 'part of the name: still off, and it says so');
    await p.fill('#modal-delete-name-input', ''); await p.keyboard.type('  toronto ', { delay: 20 }); await p.waitForTimeout(150);   // it is checked just after each key
    ok(!(await btnOff()) && /matches/i.test(await p.textContent('#modal-delete-name-state')), 'the name in lower case, with stray spaces, turns the button on');
    await p.keyboard.press('Enter'); await p.waitForTimeout(900);
    ok((await p.api('GET', `/api/living-settings/${city.id}`)).s === 404 && new URL(p.url()).pathname === '/', 'Enter deletes it and goes back to the main page');

    // ── A chronicle (still active) from its own page ──
    await p.goto(`${base}/chronicles/${kept.id}`); await p.waitForSelector('#btn-delete-chronicle');
    await p.click('#btn-delete-chronicle'); await p.waitForSelector('#modal-delete-name-input');
    await p.fill('#modal-delete-name-input', 'Chicago by Night'); await p.click('#modal-confirm'); await p.waitForTimeout(900);
    ok((await p.api('GET', `/api/chronicles/${kept.id}`)).s === 404 && /Living settings/i.test(await p.textContent('body')), 'an active chronicle can be deleted from its page, back to the main page');
    ok(await p.over() <= 0, 'desktop: nothing scrolls sideways');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-del-test' });
    await ph.api('POST', '/api/chronicles', { name: 'Phone Saga', year: '2001' });
    await ph.goto(base + '/'); await ph.waitForSelector('[data-chronicle-id] .card-menu-btn'); await ph.waitForSelector('.setting-dash-card .card-menu-btn');
    ok(await ph.$eval('[data-chronicle-id] .card-menu-btn', b => b.getBoundingClientRect().width >= 44) && await ph.over() <= 0, 'phone: a 44px ⋯ button on the cards, without overflow');
    await pick(ph, '[data-chronicle-id]', 'delete'); await ph.waitForSelector('#modal-delete-name-input');
    ok(await ph.$eval('.modal-box', b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'phone: the dialog fits');
    await ph.shot('chronicle-dialog');
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
