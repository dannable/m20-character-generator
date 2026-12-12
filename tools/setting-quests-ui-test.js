// End-to-end test for quests (WEB-PLAN-2026-12-04.md, step 6c): start a
// quest, add steps, tick them, set a deadline, add who is pursuing it, see it
// on the calendar and the map, and what the player sees, on desktop and phone.
// Starts the real server on a throwaway database.
// Usage: node tools/setting-quests-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 23000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-quests-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-quests', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-quest-test' }, stdio: 'pipe' });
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
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-quest-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const C = `/api/chronicles/${chron.id}`, P = `${C}/setting`;
    await p.api('PUT', `${P}/calendar`, { now: '1999-10-12' });
    const cam = (await p.api('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect' })).b;
    await p.api('POST', `${P}/threads`, { name: 'Strange lights', kind: 'rumour' });
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code })).b.id;
    const sid = (await p.api('GET', '/api/living-settings')).b[0].id;

    // ── The Quests view ──
    await p.goto(`${base}/settings/${sid}?tab=threads`); await p.waitForSelector('#quest-new');
    ok(await p.$eval('#setting-nav .setting-subtab[data-tab="threads"]', b => b.classList.contains('active') && /Quests/.test(b.textContent)), 'Quests sits under Web in the sidebar');
    ok(/No quests yet/.test(await p.textContent('.setting-body, #setting-body')) && /Strange lights/.test(await p.textContent('.quest-more')), 'other threads are listed apart, not as quests');
    p.removeAllListeners('dialog'); p.on('dialog', d => d.accept('Find the missing ghoul'));
    await p.click('#quest-new'); await p.waitForSelector('.quest-card');
    const card = '.quest-card';
    ok(/Find the missing ghoul/.test(await p.textContent(card)) && await p.$eval(`${card} .quest-edit`, d => d.open), 'a new quest opens ready for steps');
    for (const s of ['Ask at the docks', 'Learn who took her', 'Confront the Prince']) {
      await p.fill(`${card} [data-step-new]`, s); await p.press(`${card} [data-step-new]`, 'Enter'); await p.waitForTimeout(350);
    }
    ok(await p.$$eval(`${card} .quest-steps li`, l => l.length) === 3, 'add three steps with Enter');
    await p.check(`${card} [data-step-done="0"]`); await p.waitForTimeout(350);
    await p.check(`${card} [data-step-shown="0"]`); await p.waitForTimeout(350);
    await p.check(`${card} [data-step-shown="1"]`); await p.waitForTimeout(350);
    ok(/1 of 3 steps/.test(await p.textContent(`${card} .quest-meta`)) && await p.$eval(`${card} .quest-bar span`, s => s.style.width) === '33%', 'tick one: 1 of 3, with a progress bar');
    await p.fill(`${card} [data-deadline]`, '1999-10-31'); await p.dispatchEvent(`${card} [data-deadline]`, 'change'); await p.waitForTimeout(350);
    ok(/Due 31 Oct 1999 \(19 days\)/.test(await p.textContent(`${card} .quest-due`)), 'a deadline counts down from the in-game date');
    await p.selectOption(`${card} [data-pursue]`, `pc:${mira}`); await p.waitForTimeout(400);
    await p.selectOption(`${card} [data-pursue]`, `faction:${cam.id}`); await p.waitForTimeout(400);
    ok(/Mira/.test(await p.textContent(`${card} .quest-pursuers`)) && /Camarilla/.test(await p.textContent(`${card} .quest-pursuers`)), 'Mira and the Camarilla pursue it');
    const d = (await p.api('GET', `/api/living-settings/${sid}/setting`)).b, q = d.threads.find(t => t.kind === 'quest');
    ok(q.steps.length === 3 && q.steps[0].done && q.steps[0].shown && q.steps[1].shown && !q.steps[2].shown && d.links.filter(l => l.type === 'pursues').length === 2, 'it is all saved');
    await p.shot('1-quests');
    // Calendar
    await p.click('.setting-shell > .setting-tabs [data-tab="calendar"]'); await p.waitForSelector('.setting-cal-grid');
    ok(/Find the missing ghoul/.test(await p.$eval('[data-day="1999-10-31"]', el => el.textContent)), 'the deadline is on the calendar');
    await p.click('[data-day="1999-10-31"]'); await p.waitForSelector(`.setting-cal-item[data-quest="${q.id}"]`);
    await p.click(`.setting-cal-item[data-quest="${q.id}"]`); await p.waitForSelector(`#quest-${q.id}`);
    ok(true, 'and opens the quest');
    // The map
    await p.click(`#quest-${q.id} [data-web-node]`); await p.waitForSelector('#web-panel .quest-summary');
    ok(/1 of 3 steps/.test(await p.textContent('#web-panel .quest-summary')) && /is pursued by/.test(await p.textContent('#web-panel')), 'the thread’s panel sums up the quest and lists who pursues it');
    await p.click('#web-panel [data-quests-open]'); await p.waitForSelector(`#quest-${q.id} .quest-edit[open]`);
    ok(true, 'Edit in Quests goes back to it');

    // ── The player ──
    await p.api('PUT', `${P}/reveals`, { kind: 'thread', id: q.id, everyone: 1 });
    await pl.goto(`${base}/chronicles/${chron.id}/setting?char=${mira}`); await pl.waitForSelector('.sp-quests');
    const pt = await pl.textContent('.sp-quests');
    ok(/Find the missing ghoul/.test(pt) && /You are on it/.test(pt) && /Ask at the docks/.test(pt) && /Learn who took her/.test(pt) && !/Confront the Prince/.test(pt), 'player: the quest with only the shown steps, and that Mira is on it');
    ok(!/Due/.test(pt), 'player: no deadline until it is shown');
    await p.check(`#quest-${q.id} [data-deadline-shown]`); await p.waitForTimeout(400);
    await pl.reload(); await pl.waitForSelector('.sp-quests');
    ok(/Due 31 Oct 1999/.test(await pl.textContent('.sp-quests')), 'player: the deadline once shown');
    await pl.shot('2-quests');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.context().addCookies(await p.context().cookies());
    await ph.goto(`${base}/settings/${sid}?tab=threads`); await ph.waitForSelector('.quest-card');
    await ph.click('.quest-card .quest-edit > summary').catch(() => {});
    ok((await ph.over()) <= 1, 'phone: the Quests view fits, with no sideways scroll');
    ok(await ph.$eval('.web-modes', bar => { const a = bar.querySelector('.active').getBoundingClientRect(), r = bar.getBoundingClientRect(); return a.left >= r.left - 1 && a.right <= r.right + 1; }), 'phone: the list bar scrolls to show Quests');
    await ph.shot('3-quests');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
