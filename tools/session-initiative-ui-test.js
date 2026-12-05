// End-to-end test for the initiative tracker (WEB-PLAN-2026-12-04.md, step 6d):
// add the player characters, an NPC from the setting and an extra, roll,
// step through turns and rounds, take damage, hold, reload, on desktop and on
// a phone. Starts the real server on a throwaway database.
// Usage: node tools/session-initiative-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 24000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-init-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-initiative', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-init-test' }, stdio: 'pipe' });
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
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-init-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const C = `/api/chronicles/${chron.id}`, P = `${C}/setting`;
    const lodin = (await p.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', role: 'Prince' })).b;
    await p.api('POST', `${P}/cast`, { name: 'Annabelle', line: 'vampire' });
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code })).b.id;
    await pl.api('POST', '/api/auth/signup', { username: 'jo', email: 'jo@example.test', password: 'pw-player' }).catch(() => {});

    const started = (await p.api('POST', `${C}/sessions`, {})).b;
    await p.goto(`${base}/chronicles/${chron.id}/sessions/${started.id}`); await p.waitForSelector('#session-init');
    ok(await p.$eval('#session-init details', d => !d.open) && /No fight under way/.test(await p.textContent('#session-init summary')), 'a new session’s tracker starts folded');
    await p.click('#session-init summary');
    ok(/Add who is in the fight/.test(await p.textContent('#session-init')), 'opened, it explains itself');
    const sess = (await p.api('GET', `${C}/sessions`)).b[0];
    const chars = (await p.api('GET', `${C}/sessions/${sess.id}`)).b.characters;
    const rating = (() => { const c = chars.find(c => c.id === mira), t = k => c.traits.find(x => x.key === 'attr.' + k)?.value || 0; return t('dexterity') + t('wits'); })();

    // ── Add ──
    await p.click('#init-add-pcs'); await p.waitForSelector(`.session-init-row[data-key="pc:${mira}"]`);
    ok(await p.inputValue(`.session-init-row[data-key="pc:${mira}"] [data-init-base]`) === String(rating), 'a player character comes in with Dexterity + Wits from the sheet');
    ok(!(await p.$('#init-add-pcs')), 'once everyone is in, the button goes');
    await p.selectOption('#init-add-npc', `cast:${lodin.id}`); await p.waitForSelector(`.session-init-row[data-key="cast:${lodin.id}"]`);
    ok(await p.evaluate(() => document.activeElement?.matches('[data-init-base]')), 'an NPC comes in with its rating ready to set');
    await p.fill(`.session-init-row[data-key="cast:${lodin.id}"] [data-init-base]`, '7'); await p.press(`.session-init-row[data-key="cast:${lodin.id}"] [data-init-base]`, 'Tab');
    await p.fill('#init-add-other [name="name"]', 'Ghoul thug'); await p.fill('#init-add-other [name="base"]', '3'); await p.press('#init-add-other [name="name"]', 'Enter');
    await p.waitForFunction(() => document.querySelectorAll('.session-init-row').length === 3);
    ok(true, 'someone else comes in by name and rating');

    // ── Roll and step ──
    await p.click('#init-roll'); await p.waitForSelector('#init-next');
    const totals = await p.$$eval('.session-init-total', t => t.map(x => +x.textContent));
    ok(totals.every(n => n >= 1) && totals.every((n, i) => i === 0 || totals[i - 1] >= n), 'everyone rolls; highest first');
    const first = await p.$eval('.session-init-row.is-now', r => r.dataset.key);
    await p.waitForTimeout(400);
    const firstName = (await p.api('GET', `${C}/sessions/${started.id}`)).b.initiative.entries.find(e => e.key === first).name;
    ok(await p.$eval('.session-init-row:nth-child(1)', r => r.classList.contains('is-now')) && (await p.textContent('.session-init-round')).includes(`Round 1 · ${firstName} acts`), 'round 1: the top of the order acts');
    await p.click('#init-next');
    ok(await p.$eval('.session-init-row:nth-child(1)', r => r.classList.contains('is-acted')) && await p.$eval('.session-init-row:nth-child(2)', r => r.classList.contains('is-now')), 'Next turn: the first has acted, the second acts');
    ok(await p.evaluate(() => document.activeElement?.id === 'init-next'), 'focus stays on Next turn');
    // The third holds: the turn skips them
    await p.check('.session-init-row:nth-child(3) [data-init-held]');
    await p.click('#init-next');
    ok(!(await p.$('.session-init-row.is-now')), 'with the third holding, everyone else has acted');
    // Damage on an extra
    const thug = '.session-init-row[data-key^="x:"]';
    for (let i = 0; i < 4; i++) { await p.click(`${thug} [data-init-dmg="1"]`); }
    ok(/Wounded \(-2\)/.test(await p.textContent(`${thug} .session-init-level`)), 'damage steps down the health levels with their penalty');
    await p.fill(`${thug} [data-init-note]`, 'Splitting: two attacks'); await p.waitForTimeout(400);
    const spill = await p.$$eval('.session-init-row', rows => rows.flatMap(r => { const R = r.getBoundingClientRect(); return [...r.children].filter(c => { const b = c.getBoundingClientRect(); return b.right > R.right + 0.5 || b.left < R.left - 0.5; }).map(c => `${c.className} ${Math.round(c.getBoundingClientRect().right - R.right)}px`); }));
    ok(!spill.length, `desktop: everything stays inside its row${spill.length ? ': ' + spill.join(', ') : ''}`);
    await p.shot('1-tracker');

    // ── Next round, and a reload ──
    await p.click('#init-round');
    ok(/Round 2/.test(await p.textContent('.session-init-round')) && await p.$$eval('.session-init-row.is-acted, .session-init-row.is-held', r => r.length) === 0 && !!(await p.$('.session-init-row.is-now')), 'Next round: everyone rolls again and nobody has acted');
    await p.waitForTimeout(400);
    const saved = (await p.api('GET', `${C}/sessions/${sess.id}`)).b.initiative;
    ok(saved.round === 2 && saved.entries.length === 3 && saved.entries.find(e => e.key.startsWith('x:')).damage === 4 && saved.entries.find(e => e.key.startsWith('x:')).note === 'Splitting: two attacks', 'it is saved on the session');
    await p.reload(); await p.waitForSelector('.session-init-row');
    ok(/Round 2/.test(await p.textContent('.session-init-round')) && await p.$$eval('.session-init-row', r => r.length) === 3, 'a reload keeps the fight');
    for (let i = 0; i < 3; i++) await p.click(`${thug} [data-init-dmg="1"]`);
    ok(await p.$eval(thug, r => r.classList.contains('is-out')) && await p.$eval('.session-init-row:last-child', r => r.dataset.key.startsWith('x:')), 'incapacitated: out of the order, at the bottom');
    await p.click(`${thug} [data-init-del]`);
    ok(await p.$$eval('.session-init-row', r => r.length) === 2, 'take someone out of the fight');
    // The player never sees it
    const pv = await pl.api('GET', `${C}/session`);
    ok(!JSON.stringify(pv.b).includes('Lodin'), 'the player’s session carries nothing from the tracker');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.context().addCookies(await p.context().cookies());
    await ph.goto(`${base}/chronicles/${chron.id}/sessions/${sess.id}`); await ph.waitForSelector('.session-init-row');
    ok((await ph.over()) <= 1, 'phone: the tracker fits, with no sideways scroll');
    const narrow = await ph.$$eval('.session-init-row button, .session-init-row input[type="number"]', els => els.filter(e => e.getBoundingClientRect().height < 30).length);
    ok(narrow === 0, 'phone: its buttons and inputs are big enough to tap');
    await ph.shot('2-tracker');
    await p.click('#init-clear'); await p.waitForTimeout(400);
    ok((await p.api('GET', `${C}/sessions/${sess.id}`)).b.initiative.entries.length === 0, 'End the fight clears it');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
