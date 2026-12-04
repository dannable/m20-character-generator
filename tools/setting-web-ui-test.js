// End-to-end test for the Web tab (WEB-PLAN-2026-12-04.md, step 2): the map
// draws every node and tie, drag from the ＋ handle to link, edit a link and see
// its history, undo and redo, add a node by double-click, threads, tags,
// portraits, filters, focus and search, keyboard selection, the panel as an
// overlay on narrower screens, and positions that survive a reload.
// Starts the real server on a throwaway database and drives it in Chromium.
// Usage: node tools/setting-web-ui-test.js [app dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 21000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-web-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
// A 1×1 PNG and a file that only claims to be one
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-web-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-web-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.over = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    return p;
  };
  // The centre of a node on screen
  const at = (p, key) => p.evaluate(k => { const r = document.querySelector(`[data-node="${k}"] .web-card`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, key);
  try {
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-test' })).s === 200, 'ST signs in');
    const s = (await p.api('POST', '/api/living-settings', { name: 'Chicago', year: '1999' })).b;
    const S = `/api/living-settings/${s.id}/setting`;
    await p.api('PUT', `${S}/calendar`, { now: '1999-10-12' });
    const cam = (await p.api('POST', `${S}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect' })).b;
    const sab = (await p.api('POST', `${S}/factions`, { name: 'Sabbat', line: 'vampire', kind: 'sect' })).b;
    const chantry = (await p.api('POST', `${S}/factions`, { name: 'Verbena chantry', line: 'mage' })).b;
    const lodin = (await p.api('POST', `${S}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince' })).b;
    await p.api('PUT', `${S}/factions/${cam.id}`, { leader_cast_id: lodin.id });
    const ella = (await p.api('POST', `${S}/cast`, { name: 'Ella', line: 'vampire', faction_id: cam.id })).b;
    const ely = (await p.api('POST', `${S}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam.id, contested: [sab.id] })).b;
    await p.api('PUT', `${S}/relations`, { a: cam.id, b: sab.id, value: -3, note: 'The Jyhad.' });

    // ── The map ──
    await p.goto(`${base}/settings/${s.id}?tab=web`); await p.waitForSelector('#web-nodes .web-node');
    await p.waitForTimeout(400);
    const counts = await p.evaluate(() => ({ n: document.querySelectorAll('#web-nodes .web-node').length, e: document.querySelectorAll('#web-edges .web-edge').length,
      lead: !!document.querySelector('[data-edge="M:lead:' + SettingUI._d.factions.find(f => f.name === 'Camarilla').id + '"]'),
      standing: document.querySelector('.web-src-standing')?.classList.contains('is-neg') }));
    ok(counts.n === 6, `every faction, NPC and place is a node (${counts.n})`);
    ok(counts.e === 5 && counts.lead && counts.standing, `ties: leads, member, holds, contests and the hostile standing (${counts.e})`);
    ok(await p.$eval('.setting-ws', el => el.classList.contains('is-web')) && await p.$eval('.setting-shell > .setting-tabs', el => getComputedStyle(el).flexDirection === 'row'),
      'the Web tab is full width with the tabs in one row');
    ok(await p.isVisible('#web-panel') && /The web/.test(await p.textContent('#web-panel')), 'the panel starts with the overview and key');
    ok((await p.$$eval('#web-nodes .web-node', ns => ns.every(n => n.getAttribute('tabindex') === '0' && /tie/.test(n.getAttribute('aria-label'))))), 'nodes are focusable and named for screen readers');
    const overlaps = await p.evaluate(() => { const W = SettingUI._web, ns = SettingUI._webG.nodes; let c = 0;
      for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const a = W.pos.get(ns[i].key), b = W.pos.get(ns[j].key), [wa, ha] = WebModel.SIZE[ns[i].kind], [wb, hb] = WebModel.SIZE[ns[j].kind];
        if (Math.abs(a.x - b.x) < (wa + wb) / 2 && Math.abs(a.y - b.y) < (ha + hb) / 2) c++; } return c; });
    ok(overlaps === 0, `no two cards overlap after the layout (${overlaps})`);
    await p.waitForTimeout(900);
    ok((await p.api('GET', S)).b.layout.length === 6, 'the layout is saved');

    // ── Select, focus, keyboard ──
    const LK = `cast:${lodin.id}`, EK = `cast:${ella.id}`, CK = `faction:${cam.id}`, SK = `faction:${sab.id}`, VK = `faction:${chantry.id}`;
    let c = await at(p, LK); await p.mouse.click(c.x, c.y); await p.waitForSelector('#web-node-link');
    ok(/Lodin/.test(await p.textContent('#web-panel h3')) && /leads/.test(await p.textContent('#web-panel')), 'click a node: its panel lists its ties');
    ok(await p.$eval(`[data-node="${VK}"]`, el => el.classList.contains('is-dim')) && !(await p.$eval(`[data-node="${CK}"]`, el => el.classList.contains('is-dim'))), 'focus dims what is not tied to it');
    await p.click(`#web-panel [data-goto="${CK}"]`); await p.waitForTimeout(200);
    ok(/Camarilla/.test(await p.textContent('#web-panel h3')), 'a name in the ties list moves to that node');
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    ok(/The web/.test(await p.textContent('#web-panel h3')), 'Escape clears the selection');
    await p.focus(`[data-node="${SK}"]`); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    ok(/Sabbat/.test(await p.textContent('#web-panel h3')), 'Enter on a focused node selects it');

    // ── Draw a link with the handle ──
    c = await at(p, LK); await p.mouse.click(c.x, c.y); await p.waitForSelector('[data-handle]');
    const h = await p.$eval('[data-handle] circle', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const e = await at(p, EK);
    await p.mouse.move(h.x, h.y); await p.mouse.down(); await p.mouse.move((h.x + e.x) / 2, (h.y + e.y) / 2, { steps: 4 }); await p.mouse.move(e.x, e.y, { steps: 4 });
    ok(await p.$eval(`[data-node="${EK}"]`, el => el.classList.contains('is-target')), 'dragging from the handle highlights the target');
    await p.mouse.up(); await p.waitForSelector('#wl-type');
    ok(/New link/.test(await p.textContent('#web-panel h3')), 'dropping on a node opens a new link between them');
    await p.selectOption('#wl-type', 'lineage');
    ok(await p.$eval('[name="wl-dir"][value="forward"]', r => r.checked) && /Lodin is the sire of Ella/.test(await p.textContent('#wl-reads')), 'sire/childe defaults to one way and reads aloud');
    await p.click('#web-panel .setting-dots .dot[data-v="5"]');
    await p.fill('#wl-label', 'Embraced in 1871');
    await p.check('#wl-hidden');
    await p.click('#wl-save'); await p.waitForTimeout(500);
    let d = (await p.api('GET', S)).b;
    const link = d.links[0];
    ok(d.links.length === 1 && link.type === 'lineage' && link.direction === 'forward' && link.strength === 5 && link.hidden && link.label === 'Embraced in 1871', 'the link is saved with everything set');
    ok(await p.$eval(`[data-edge="L:${link.id}"]`, el => el.classList.contains('is-hidden')) && /Embraced/.test(await p.textContent('#web-labels')), 'drawn dashed (Storyteller only) with its label');

    // ── Undo and redo ──
    await p.click('#web-undo'); await p.waitForTimeout(600);
    ok((await p.api('GET', S)).b.links.length === 0, 'undo removes the new link');
    await p.click('#web-redo'); await p.waitForTimeout(600);
    d = (await p.api('GET', S)).b;
    ok(d.links.length === 1 && d.links[0].label === 'Embraced in 1871', 'redo puts it back');
    const lid = d.links[0].id;

    // ── Edit a link; history ──
    await p.click(`#web-labels [data-edge="L:${lid}"]`, { force: true }); await p.waitForSelector('#wl-history li');
    ok(/Link/.test(await p.textContent('#web-panel h3')) && await p.isVisible('#wl-delete'), 'click a link: its editor');
    await p.click('#web-panel .setting-dots .dot[data-v="2"]');
    await p.fill('#wl-hnote', 'She fled the city.');
    await p.click('#wl-save'); await p.waitForTimeout(700);
    const hist = await p.textContent('#wl-history');
    ok(/strength: 5 → 2/.test(hist) && /She fled the city/.test(hist) && /1999-10-12/.test(hist), 'the history shows the change, the note and the in-game date');
    await p.click('#wl-swap'); await p.waitForTimeout(500);
    d = (await p.api('GET', S)).b;
    ok(d.links[0].a.id === ella.id && d.links[0].b.id === lodin.id, 'Turn it around swaps the ends');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(700);
    ok((await p.api('GET', S)).b.links[0].strength === 5, 'Ctrl+Z undoes the strength change');

    // ── Standing ──
    await p.click(`[data-edge="S:${Math.min(cam.id, sab.id)}:${Math.max(cam.id, sab.id)}"] .web-edge-hit`, { force: true }); await p.waitForSelector('#web-standing');
    await p.selectOption('#web-standing', '-2'); await p.click('#web-standing-save'); await p.waitForTimeout(500);
    ok((await p.api('GET', S)).b.relations[0].value === -2, 'edit a faction standing from the map');

    // ── Add by double-click; threads; tags ──
    const box = await p.$eval('#web-svg', el => { const r = el.getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height - 40 }; });
    await p.mouse.dblclick(box.x, box.y); await p.waitForSelector('#wa-name');
    await p.selectOption('#wa-kind', 'thread'); await p.waitForSelector('#wa-tkind');
    await p.fill('#wa-name', 'The missing Methuselah'); await p.selectOption('#wa-tkind', 'mystery');
    await p.click('#wa-save'); await p.waitForTimeout(700);
    d = (await p.api('GET', S)).b;
    const th = d.threads.find(t => t.name === 'The missing Methuselah');
    ok(th && th.kind === 'mystery', 'double-click empty space: add a thread there');
    ok(d.layout.some(n => n.kind === 'thread' && n.id === th.id && n.pinned), '…pinned where you clicked');
    ok(/The missing Methuselah/.test(await p.textContent('#web-panel h3')), 'the new node is selected');
    await p.fill('#web-tag-in', 'Endgame'); await p.press('#web-tag-in', 'Enter'); await p.waitForTimeout(500);
    ok((await p.api('GET', S)).b.threads[0].tags.join() === 'endgame', 'tag a node from the panel');
    await p.selectOption('#web-thread-status', 'dormant'); await p.waitForTimeout(500);
    ok((await p.api('GET', S)).b.threads[0].status === 'dormant', 'set a thread’s status');
    await p.click('#web-node-link'); await p.selectOption('#wl-b', CK); await p.selectOption('#wl-type', 'involved'); await p.click('#wl-save'); await p.waitForTimeout(600);
    ok((await p.api('GET', S)).b.links.some(l => l.a.kind === 'thread' && l.b.id === cam.id && l.type === 'involved'), '＋ Link to… picks the other end from a list');

    // ── Portraits ──
    const bad = await p.api('PUT', `${S}/portraits/cast/${lodin.id}`, { data: Buffer.from('<svg onload=alert(1)>').toString('base64') });
    ok(bad.s === 400, 'a file that is not JPEG, PNG or WebP is refused');
    ok((await p.api('PUT', `${S}/portraits/cast/${lodin.id}`, { data: 'A'.repeat(300000) })).s === 400, 'a file over 200 KB is refused');
    ok((await p.api('PUT', `${S}/portraits/cast/999999`, { data: PNG })).s === 404, 'only nodes in this setting take portraits');
    const pr = await p.api('PUT', `${S}/portraits/cast/${lodin.id}`, { data: 'data:image/png;base64,' + PNG });
    ok(pr.s === 200 && pr.b.v === 1, 'a PNG is accepted');
    const img = await p.evaluate(async u => { const r = await fetch(u); return { s: r.status, t: r.headers.get('content-type'), n: r.headers.get('x-content-type-options') }; }, `${S}/portraits/cast/${lodin.id}`);
    ok(img.s === 200 && img.t === 'image/png' && img.n === 'nosniff', 'served as an image, no sniffing');
    await p.evaluate(() => SettingUI._reload().then(() => SettingUI._render())); await p.waitForTimeout(300);
    ok(!!(await p.$(`[data-node="${LK}"] image`)), 'the portrait shows on the map');
    await p.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), LK); await p.waitForSelector('#web-pic', { state: 'attached', timeout: 5000 });
    await p.setInputFiles('#web-pic', { name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
    await p.waitForTimeout(900);
    ok(((await p.api('GET', S)).b.portraits.find(x => x.kind === 'cast' && x.id === lodin.id) || {}).v === 2, 'upload from the panel: resized in the browser and saved');

    // ── Filters and search ──
    await p.click('#web-filter-btn'); await p.waitForSelector('[data-fline="mage"]');
    await p.click('[data-fline="mage"]'); await p.waitForTimeout(200);
    ok((await p.$$('#web-nodes .web-node')).length === 2, 'filter by line: the mage faction and the thread (threads have no line)');
    await p.click('#web-filter-clear'); await p.waitForTimeout(200);
    await p.fill('#web-q', 'elys'); await p.waitForTimeout(300);
    ok(await p.$eval(`[data-node="place:${ely.id}"]`, el => el.classList.contains('is-match')) && await p.$eval(`[data-node="${SK}"]`, el => el.classList.contains('is-dim')), 'search highlights matches and dims the rest');
    await p.press('#web-q', 'Enter'); await p.waitForTimeout(300);
    ok(/Elysium/.test(await p.textContent('#web-panel h3')), 'Enter in the search selects the first match');
    await p.fill('#web-q', ''); await p.waitForTimeout(200);

    // ── Move a node; it stays after a reload ──
    await p.keyboard.press('Escape'); await p.click('#web-fit'); await p.waitForTimeout(200);
    c = await at(p, VK);
    await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 60, c.y + 40, { steps: 5 }); await p.mouse.up();
    await p.waitForTimeout(900);
    const moved = (await p.api('GET', S)).b.layout.find(n => n.kind === 'faction' && n.id === chantry.id);
    ok(moved && moved.pinned, 'a dragged node is pinned and saved');
    await p.reload(); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(300);
    const after = await p.evaluate(k => { const q = SettingUI._web.pos.get(k); return [Math.round(q.x), Math.round(q.y)]; }, VK);
    ok(after[0] === Math.round(moved.x) && after[1] === Math.round(moved.y), 'positions survive a reload');

    // ── Deleting from the panel ──
    await p.evaluate(() => { const t = SettingUI._d.threads[0]; SettingUI._webSelect({ type: 'node', key: 'thread:' + t.id }); });
    await p.click('#web-thread-del'); await p.waitForTimeout(600);
    d = (await p.api('GET', S)).b;
    ok(!d.threads.length && !d.links.some(l => l.a.kind === 'thread'), 'delete a thread and its links');

    // ── Narrower screens: the panel slides over the map ──
    for (const [w, hgt] of [[1024, 768], [768, 1024]]) {
      const t = await page({ width: w, height: hgt }, `${w}`);
      await t.goto(base + '/'); await t.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-test' });
      await t.goto(`${base}/settings/${s.id}?tab=web`); await t.waitForSelector('#web-nodes .web-node'); await t.waitForTimeout(300);
      ok(!(await t.$eval('#web-panel', el => el.getBoundingClientRect().left < innerWidth && getComputedStyle(el).visibility === 'visible')), `${w}px: no panel until something is selected`);
      const q = await at(t, CK); await t.mouse.click(q.x, q.y); await t.waitForTimeout(350);
      ok(await t.$eval('#web-panel', el => getComputedStyle(el).visibility === 'visible' && el.getBoundingClientRect().right <= innerWidth + 1), `${w}px: selecting slides the panel in`);
      await t.click('#web-panel-close'); await t.waitForTimeout(300);
      ok(await t.$eval('#web-panel', el => getComputedStyle(el).visibility === 'hidden'), `${w}px: ✕ closes it`);
      ok((await t.over()) <= 1, `${w}px: no sideways scroll`);
    }
    for (const theme of ['dark', 'light']) {
      await p.evaluate(t => App.applyTheme(t), theme); await p.waitForTimeout(100);
      ok((await p.over()) <= 1, `1440px ${theme}: no sideways scroll`);
    }
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
