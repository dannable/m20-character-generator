// Browser test for the Chapter Outline (STORIES-PLAN-2026-12-10, phase 2):
// scenes on a time axis; dragging a card changes its time; undo; the tray of
// scenes not yet in time; drawing a branch from a decision point; editing and
// removing a link; keyboard moves; double-click to add at a time; the list
// switch; phones get the list.
// Usage: node tools/chapter-outline-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 32000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'outline-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-outline-ui-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-outline-test' }, stdio: 'pipe' });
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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return p;
  };
  // Drag with the mouse, in small steps so pointermove fires
  const drag = async (p, from, to) => {
    await p.mouse.move(from.x, from.y); await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
    await p.mouse.up();
  };
  const mid = b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-outline-test' });
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    const S = `/api/chronicles/${c.id}`;
    const story = (await st.api('POST', `${S}/stories`, { title: 'The Day From Hell' })).b.id;
    const chId = (await st.api('POST', `${S}/stories/${story}/chapters`, { title: 'Chapter 1', start_date: '1999-10-01' })).b.id;
    const a = (await st.api('POST', `${S}/chapters/${chId}/scenes`, { title: 'Grabby dude', at_date: '1999-10-01', at_time: '21:30', duration_min: 30 })).b.id;
    const b = (await st.api('POST', `${S}/chapters/${chId}/scenes`, { title: 'The Chantry burns', at_date: '1999-10-01', at_time: '23:00' })).b.id;
    const d = (await st.api('POST', `${S}/chapters/${chId}/scenes`, { title: 'Chase him?', kind: 'decision', at_date: '' })).b.id;
    const scene = async id => (await st.api('GET', `${S}/stories`)).b.stories[0].chapters[0].scenes.find(s => s.id === id);
    const links = async () => (await st.api('GET', `${S}/stories`)).b.stories[0].chapters[0].links;

    await st.goto(`${base}/chronicles/${c.id}/chapters/${chId}`); await st.waitForSelector('#ol-svg .ol-node');
    ok(await st.$$eval('#ol-nodes .ol-node', n => n.length) === 2, 'the outline: two scenes in time');
    ok(/Chase him\?/.test(await st.textContent('#ol-tray')), 'the scene with no time waits in the tray');
    ok(await st.$$eval('#ol-ruler .ol-tick-t', t => t.some(x => /\d\d:\d\d/.test(x.textContent))) && /1 Oct 1999/.test(await st.textContent('#ol-ruler')), 'the ruler shows hours and the day');
    const ax = await st.$eval(`[data-scene="${a}"]`, n => n.transform.baseVal[0].matrix.e), bx = await st.$eval(`[data-scene="${b}"]`, n => n.transform.baseVal[0].matrix.e);
    ok(bx - ax === 90 * 2, 'cards sit by time: 90 minutes apart');
    await st.shot('outline');

    // Drag a card an hour later
    const scale = await st.evaluate(() => Stories._ol.scale);
    const box = await st.locator(`[data-scene="${a}"] .ol-card`).boundingBox();
    await drag(st, { x: box.x + 40, y: box.y + 20 }, { x: box.x + 40 + 60 * 2 * scale, y: box.y + 20 });
    await st.waitForFunction(() => !document.querySelector('.ol-node.is-drag'));
    await wait(300);
    ok((await scene(a)).at_time === '22:30', 'dragging an hour to the right moves it to 22:30');
    await st.click('#ol-undo'); await wait(400);
    ok((await scene(a)).at_time === '21:30', 'undo puts it back');

    // The tray: onto the map
    const tray = mid(await st.locator(`[data-tray="${d}"]`).boundingBox());
    const bBox = await st.locator(`[data-scene="${b}"] .ol-card`).boundingBox();
    await drag(st, tray, { x: bBox.x + bBox.width / 2 - 2 * 2 * 60 * scale, y: bBox.y + bBox.height + 90 * scale });
    await st.waitForSelector(`#ol-nodes [data-scene="${d}"]`);
    const dd = await scene(d);
    ok(dd.at_date === '1999-10-01' && /^2[0-3]:\d\d$/.test(dd.at_time), `dragged from the tray, it gets a time (${dd.at_time})`);

    // A branch from the decision point
    const h = mid(await st.locator(`[data-handle="${d}"]`).boundingBox());
    const target = mid(await st.locator(`[data-scene="${b}"] .ol-card`).boundingBox());
    await drag(st, h, target);
    await st.waitForSelector('#ol-branch');
    await st.fill('#ol-branch', 'They let him go'); await st.click('#modal-confirm');
    await st.waitForSelector('#ol-labels .ol-label');
    ok(/They let him go/.test(await st.textContent('#ol-labels')) && (await links()).some(l => l.from === d && l.to === b && l.label === 'They let him go'), 'drawing from a decision point makes a labelled branch');
    // A plain link has no question
    await drag(st, mid(await st.locator(`[data-handle="${a}"]`).boundingBox()), mid(await st.locator(`[data-scene="${d}"] .ol-card`).boundingBox()));
    await st.waitForFunction(() => document.querySelectorAll('#ol-edges .ol-edge').length === 2);
    ok(true, 'a plain link is drawn straight away');
    await st.shot('branches');

    // Select the branch, relabel it, then remove it
    await st.locator('#ol-labels .ol-label').click();
    await st.waitForSelector('#ol-link-label');
    await st.fill('#ol-link-label', 'They let him run'); await st.click('#ol-link-save');
    await st.waitForFunction(() => /let him run/.test(document.querySelector('#ol-labels')?.textContent || ''));
    ok(true, 'a branch is relabelled from the panel');
    await st.locator('#ol-labels .ol-label').click(); await st.waitForSelector('#ol-link-del');
    await st.click('#ol-link-del');
    await st.waitForFunction(() => document.querySelectorAll('#ol-edges .ol-edge').length === 1);
    ok((await links()).length === 1, 'and removed');

    // Keyboard: select, then two steps right
    await st.focus(`#ol-nodes [data-scene="${b}"]`);
    await st.keyboard.press('ArrowRight'); await st.keyboard.press('ArrowRight');
    await wait(1200);
    ok((await scene(b)).at_time === '23:30', 'arrow keys move a card 15 minutes a step');
    await st.keyboard.press('Enter'); await st.waitForSelector('#ol-edit');
    ok(/The Chantry burns/.test(await st.textContent('#ol-panel h3')), 'Enter opens it in the panel');

    // Out of time: into the tray
    const aBox = await st.locator(`[data-scene="${a}"] .ol-card`).boundingBox();
    await drag(st, { x: aBox.x + 40, y: aBox.y + 20 }, mid(await st.locator('#ol-tray').boundingBox()));
    await st.waitForSelector(`#ol-tray [data-tray="${a}"]`);
    const aa = await scene(a);
    ok(!aa.at_date && !aa.at_time, 'dragged into the tray, it is out of time');

    // Double-click empty space: a new scene at that time
    const cv = await st.locator('#ol-svg').boundingBox();
    await st.mouse.dblclick(cv.x + cv.width - 60, cv.y + cv.height - 40);
    await st.waitForSelector('#sf-title');
    ok(await st.inputValue('#sf-date') === '1999-10-01' || /^1999-10-0\d$/.test(await st.inputValue('#sf-date')), 'double-click: the form starts on that day');
    ok(/^\d\d:\d\d$/.test(await st.inputValue('#sf-time')), 'and at that time');
    await st.fill('#sf-title', 'Aftermath'); await st.click('#modal-confirm');
    await st.waitForFunction(() => [...document.querySelectorAll('#ol-nodes .ol-name')].some(t => t.textContent === 'Aftermath'));
    ok(true, 'the new scene is on the map');

    // The list, and back
    await st.click('[data-chview="list"]'); await st.waitForSelector('.scene-list');
    ok(!(await st.$('#ol-svg')), 'the list view');
    await st.reload(); await st.waitForSelector('.scene-list');
    ok(true, 'the choice is remembered');
    await st.click('[data-chview="outline"]'); await st.waitForSelector('#ol-svg');

    // A chapter with no date yet
    const ch2 = (await st.api('POST', `${S}/stories/${story}/chapters`, { title: 'Chapter 2' })).b.id;
    await st.api('POST', `${S}/chapters/${ch2}/scenes`, { title: 'Later' });
    await st.goto(`${base}/chronicles/${c.id}/chapters/${ch2}`); await st.waitForSelector('#ol-start');
    await st.fill('#ol-start', '1999-10-03'); await st.click('#ol-start-save');
    await st.waitForFunction(() => document.querySelector('#ol-empty')?.hidden);
    ok(true, 'a chapter with no date asks for its start, then lays out');

    // Phone: the list, no switch
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-outline-test' });
    await ph.goto(`${base}/chronicles/${c.id}/chapters/${chId}`); await ph.waitForSelector('.scene-list');
    ok(!(await ph.$('#ol-svg')) && !(await ph.$('.ol-switch')), 'phones get the list');
    ok(await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, 'no sideways scroll');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
