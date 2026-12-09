// Browser test for the world timeline (TIMELINE-PLAN-2026-12-08): the
// world page opens it; lines, events and each setting's today show; zoom,
// drag and filters work; choosing an event opens its entry beside the page;
// an automatic event offers "Write an entry", which ties the new entry to it;
// "Add an event" makes an Event entry with a date; the list view; players
// don't see hidden events; advancing days shows what happened elsewhere in
// the world; a phone gets the list with no sideways scroll.
// Usage: node tools/world-timeline-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 30000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-timeline-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-world-timeline-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-wtl-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await wait(200); }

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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-wtl-test' })).s === 200, 'the Storyteller signs in');
    const w = (await st.api('POST', '/api/worlds', { name: 'Windy City' })).b;
    const c1 = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', world_id: w.id, new_setting: { name: 'Chicago', year: '1999' } })).b;
    const c2 = (await st.api('POST', '/api/chronicles', { name: 'Steel Town', year: '1999', world_id: w.id, new_setting: { name: 'Gary', year: '1999' } })).b;
    const s1 = (await st.api('GET', `/api/chronicles/${c1.id}`)).b.setting_id, s2 = (await st.api('GET', `/api/chronicles/${c2.id}`)).b.setting_id;
    const P1 = `/api/living-settings/${s1}/setting`, P2 = `/api/living-settings/${s2}/setting`;
    await st.api('PUT', `${P1}/calendar`, { now: '1999-10-01' });
    await st.api('PUT', `${P2}/calendar`, { now: '1999-12-01' });
    const cam = (await st.api('POST', `${P1}/factions`, { name: 'Camarilla', line: 'vampire' })).b;
    const lodin = (await st.api('POST', `${P1}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince', public_text: 'Old money.' })).b;
    ok((await st.api('PUT', `${P1}/cast/${lodin.id}`, { status: 'dead' })).s === 200, 'Lodin dies on 1 October');
    await st.api('POST', `${P2}/events`, { date: '1999-10-05', title: 'Mill closes' });
    const W = `/api/wiki/${w.id}`;
    const fire = (await st.api('POST', `${W}/pages`, { content: { type: 'event', title: 'The Great Chicago Fire', summary: 'The city burns.', when: { date: '1871-10-08', end: '1871-10-10' } } })).b.id;
    await st.api('POST', `${W}/pages`, { content: { type: 'event', title: 'Secret pact', when: { date: '1999-09-15', sid: s1 } }, hidden: true });
    const code = (await st.api('GET', `/api/worlds/${w.id}`)).b.join_code;

    // ── The timeline ──
    await st.goto(`${base}/worlds/${w.id}`); await st.waitForSelector('#world-timeline');
    await st.click('#world-timeline'); await st.waitForSelector('.tl-lane');
    ok(st.url().endsWith(`/worlds/${w.id}/timeline`), 'the timeline has its own address');
    const lanes = await st.$$eval('.tl-lane-label', x => x.map(e => e.textContent));
    ok(/The world/.test(lanes[0]) && lanes.some(l => /Chicago/.test(l) && /today 1 Oct 1999/.test(l)) && lanes.some(l => /Gary/.test(l) && /today 1 Dec 1999/.test(l)), 'lines for the world and each setting, each with its own today');
    ok(await st.$$eval('.tl-now', x => x.length) === 2, 'each setting’s today is marked');
    ok(!!(await st.$('.tl-ev[aria-label^="The Great Chicago Fire"]')), 'a world event shows');
    await st.shot('all');
    // Zoom in on 1999
    await st.selectOption('#tl-jump', { index: 1 });
    await st.waitForSelector('.tl-ev[aria-label^="Lodin dies"]');
    ok(!!(await st.$('.tl-ev[aria-label^="Secret pact"]')) && !!(await st.$('.tl-ev[aria-label^="Night Shift begins"]')), 'going to Chicago’s today shows its events');
    const v0 = await st.evaluate(() => ({ ...Timeline.view }));
    await st.click('[data-zoom="2"]');
    const v1 = await st.evaluate(() => ({ ...Timeline.view }));
    ok(Math.abs(v1.ppd / v0.ppd - 2) < 0.01, 'zoom in doubles the scale');
    const box = await st.$eval('#tl-chart', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
    await st.mouse.move(box.x + 300, box.y + 12); await st.mouse.down(); await st.mouse.move(box.x + 500, box.y + 12, { steps: 5 }); await st.mouse.up();
    const v2 = await st.evaluate(() => ({ ...Timeline.view }));
    ok(v2.start < v1.start, 'dragging right moves back in time');
    await st.keyboard.press('Escape');
    await st.focus('#tl-chart'); await st.keyboard.press('+');
    ok((await st.evaluate(() => Timeline.view.ppd)) > v2.ppd, 'the keyboard zooms too');
    await st.selectOption('#tl-jump', { index: 1 });
    // Filters
    await st.click('[data-kind="death"]');
    ok(!(await st.$('.tl-ev[aria-label^="Lodin dies"]')), 'turning Deaths off hides the death');
    await st.click('[data-kind="death"]');
    await st.click(`[data-lane="s:${s2}"]`);
    ok(!(await st.$$eval('.tl-lane-label', x => x.some(e => /Gary/.test(e.textContent)))), 'turning a line off hides it');
    await st.click(`[data-lane="s:${s2}"]`);

    // ── Choosing an event ──
    await st.click('.tl-ev[aria-label^="Lodin dies"]'); await st.waitForSelector('#tl-card:not([hidden]) .tl-card-title');
    ok(/Lodin dies/.test(await st.textContent('.tl-card-title')) && /1 October 1999/.test(await st.textContent('.tl-card-date')), 'the card shows the event and its date');
    ok(!!(await st.$('#tl-write')) && !(await st.$('#tl-open')), 'with no entry about Lodin yet, it offers to write one');
    await st.shot('card');
    await st.click('#tl-write'); await st.waitForSelector('#wiki-form');
    ok(await st.inputValue('#wiki-title') === 'Lodin' && await st.inputValue('#wiki-type') === 'person', 'the new entry starts as a Person called Lodin');
    await st.fill('#wiki-body', 'Prince of Chicago until his death.');
    await st.click('#wiki-form button[type="submit"]'); await st.waitForSelector('.codex-entry-title:has-text("Lodin")');
    await st.goto(`${base}/worlds/${w.id}/timeline`); await st.waitForSelector('.tl-lane');
    await st.selectOption('#tl-jump', { index: 1 });
    await st.click('.tl-ev[aria-label^="Lodin dies"]'); await st.waitForSelector('#tl-open');
    ok(true, 'the death now opens Lodin’s entry');
    await st.click('#tl-open'); await st.waitForSelector('#codex-panel:not([hidden]) .codex-entry-title');
    ok(/Lodin/.test(await st.textContent('#codex-panel .codex-entry-title')) && !!(await st.$('.tl-chart')), 'the entry opens beside the timeline');
    await st.shot('entry');
    await st.evaluate(() => CodexPanel.close());

    // ── Adding an event ──
    await st.click('#tl-add'); await st.waitForSelector('#wiki-when:not([hidden])');
    ok(await st.inputValue('#wiki-type') === 'event', 'Add an event starts an Event entry with a date');
    await st.fill('#wiki-title', 'Eclipse over the lake');
    await st.click('#wiki-form button[type="submit"]');
    await wait(300);
    ok(/needs a date/.test(await st.evaluate(() => document.querySelector('.toast')?.textContent || '')), 'it needs a date');
    await st.fill('#wiki-when-date', '1999-10-12');
    await st.selectOption('#wiki-when-sid', { label: 'Chicago' });
    await st.click('#wiki-form button[type="submit"]'); await st.waitForSelector('.codex-when');
    ok(/12 October 1999/.test(await st.textContent('.codex-when')), 'the entry shows its date');
    await st.goto(`${base}/worlds/${w.id}/timeline`); await st.waitForSelector('.tl-lane');
    await st.click('[data-mode="list"]'); await st.waitForSelector('.tl-year');
    const years = await st.$$eval('.tl-year', x => x.map(e => e.textContent));
    ok(years[0] === '1871' && years.includes('1999'), 'the list groups events by year, in order');
    ok(await st.$$eval('.tl-li-title', x => x.some(e => /Eclipse over the lake/.test(e.textContent))), 'the new event is listed');
    await st.click('.tl-li-title:has-text("The Great Chicago Fire")'); await st.waitForSelector('#tl-open');
    await st.click('#tl-open'); await st.waitForSelector('#codex-panel:not([hidden]) .codex-when');
    ok(/8 October 1871 – 10 October 1871/.test(await st.textContent('#codex-panel .codex-when')), 'an event entry shows its span');
    await st.evaluate(() => CodexPanel.close());

    // ── Advancing days ──
    await st.evaluate(sid => SettingUI.open(sid), s1);
    await st.waitForSelector('[data-tab="turns"]'); await st.click('[data-tab="turns"]');
    await st.waitForSelector('[data-adv="d7"]'); await st.click('[data-adv="d7"]');
    await st.waitForSelector('.setting-elsewhere');
    const el = await st.textContent('.setting-elsewhere');
    ok(/Mill closes/.test(el) && /Gary/.test(el), 'advancing Chicago a week shows what happened in Gary in those days');
    ok(!/Eclipse/.test(el), 'but not Chicago’s own events');
    await st.shot('turn');

    // ── A player ──
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/'); await pl.api('POST', '/api/auth/signup', { username: 'pat', email: 'p@example.test', password: 'pw-player-1' });
    await pl.api('POST', `/api/worlds/join/${code}`);
    await pl.goto(`${base}/worlds/${w.id}/timeline`); await pl.waitForSelector('.tl-lane');
    await pl.click('[data-mode="list"]'); await pl.waitForSelector('.tl-year');
    const seen = await pl.$$eval('.tl-li-title', x => x.map(e => e.textContent).join('|'));
    ok(/Great Chicago Fire/.test(seen) && !/Secret pact/.test(seen) && !/Lodin dies/.test(seen), 'a player sees public events, not hidden ones or unrevealed deaths');
    ok(!(await pl.$('#tl-add')), 'and cannot add events');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-wtl-test' });
    await ph.goto(`${base}/worlds/${w.id}/timeline`); await ph.waitForSelector('.tl-year');
    ok(true, 'a phone opens on the list');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone');
    await ph.shot('list');
    await ph.click('[data-mode="chart"]'); await ph.waitForSelector('.tl-lane');
    ok(await ph.over() <= 0, 'nor in the timeline view');
    await ph.shot('chart');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
