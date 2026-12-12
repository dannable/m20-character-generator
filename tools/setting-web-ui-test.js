// End-to-end test for the Web tab (WEB-PLAN-2026-12-04.md, steps 2–4): the map
// draws every node and tie, drag from the ＋ handle to link, edit a link and see
// its history, undo and redo, add a node by double-click, threads, tags,
// portraits, filters, focus and search, keyboard selection, the panel as an
// overlay on narrower screens, positions that survive a reload, phones, and
// the player's read-only web with the Storyteller's "See as player…".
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
    ok(await p.$eval('.setting-ws', el => el.classList.contains('is-web')) && await p.$eval('.setting-shell > .setting-tabs', el => getComputedStyle(el).flexDirection === 'column'),
      'the Web tab is full width, with the sidebar kept on the left');
    ok(await p.isVisible('#web-panel') && /The web/.test(await p.textContent('#web-panel')), 'the panel starts with the overview and key');
    ok((await p.$$eval('#web-nodes .web-node', ns => ns.every(n => n.getAttribute('tabindex') === '0' && /tie/.test(n.getAttribute('aria-label'))))), 'nodes are focusable and named for screen readers');
    // Long names end inside their cards, cut to the room the card has
    const fit = await p.evaluate(() => {
      const node = document.querySelector('#web-nodes .web-kind-faction'), nm = node.querySelector('.web-name'), sub = node.querySelector('.web-sub');
      for (const [t, v] of [[nm, 'Council of Nine Mystic Traditions of the Western Reaches'], [sub, 'sect of the very long kind · active and growing']]) { t.textContent = v; delete t.dataset.full; }
      SettingUI._webFitCache = new Map(); SettingUI._webFitText(node.parentNode, [node]);
      const card = node.querySelector('.web-card').getBoundingClientRect();
      const inside = [...document.querySelectorAll('#web-nodes .web-node')].every(n => { const c = n.querySelector('.web-card').getBoundingClientRect();
        return [...n.querySelectorAll('.web-name, .web-sub')].every(t => { const r = t.getBoundingClientRect(); return r.right <= c.right - 4 && r.top >= c.top && r.bottom <= c.bottom; }); });
      return { inside, name: [...nm.querySelectorAll('tspan')].map(t => t.textContent).join(' / '), lines: nm.querySelectorAll('tspan').length,
        right: nm.getBoundingClientRect().right, card: card.right, title: !!node.querySelector('title') };
    });
    ok(fit.inside && fit.lines === 2 && /^Council of Nine.* \/ .*…$/.test(fit.name) && fit.right <= fit.card - 4 && fit.title,
      `a long name wraps onto two lines inside its card and only then is cut, with the full name on hover (${fit.name})`);

    // ── Step 5: the City checklist and the list views ──
    ok(await p.$eval('#web-checklist', el => el.open) && /1 of 8/.test(await p.textContent('#web-checklist summary')), 'the City checklist opens on the overview, counting what is done');
    ok(await p.$$eval('#web-checklist .web-check-item.is-done', l => l.length) === 1 && /Three or more factions/.test(await p.textContent('#web-checklist .is-done')), 'three factions ticks the first item');
    await p.click('#web-checklist button:has-text("＋ Thread")'); await p.waitForSelector('#wa-kind');
    ok(await p.$eval('#wa-kind', el => el.value) === 'thread', 'a checklist button opens the matching form');
    await p.click('#web-panel-close'); await p.waitForTimeout(150);
    ok(await p.$$eval('#setting-nav .setting-subtab', b => b.map(x => x.dataset.tab).join()) === 'factions,cast,places,threads,relations' && !(await p.isVisible('.web-modes')),
      'Factions, Cast, Places, Quests and Relations sit under Web in the sidebar (no bar above the map)');
    await p.click('#setting-nav .setting-subtab[data-tab="cast"]'); await p.waitForSelector('.setting-cast-row');
    ok(await p.$eval('.setting-shell > .setting-tabs [data-tab="web"]', b => b.classList.contains('active')) && !(await p.$('.setting-ws.is-web')) && await p.$eval('#setting-nav [data-tab="cast"]', b => b.classList.contains('active')),
      'Cast is a list view of the Web: the Web tab stays lit');
    ok(await p.$$eval('.setting-shell > .setting-tabs .setting-tab:not(.setting-subtab)', b => b.map(x => x.dataset.tab).join()) === 'web,goals,calendar,turns,journal,players,tables,reference', 'the tabs are Web, Goals, Calendar, Turns, Journal, Players, Tables and Reference');
    await p.click('#setting-nav [data-tab="web"]'); await p.waitForSelector('#web-nodes .web-node');
    await p.click('#web-checklist summary'); await p.waitForTimeout(100);
    await p.reload(); await p.waitForSelector('#web-checklist');
    ok(!(await p.$eval('#web-checklist', el => el.open)), 'folding the checklist is remembered');
    await p.click('#web-checklist summary'); await p.waitForTimeout(100);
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
    await p.click('#web-fit'); await p.waitForTimeout(400);   // both ends in view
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
    ok(await p.$eval(`#web-labels [data-edge="L:${lid}"]`, el => el.getAttribute('data-edge') !== null), 'the link has a clickable label on the map');
    await p.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), LK);
    await p.click(`#web-panel [data-edit-edge="L:${lid}"]`); await p.waitForSelector('#wl-history li');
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
    // Open the standing from the Camarilla's panel (a click on the line itself can land on a card)
    await p.waitForTimeout(300);
    await p.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), CK);
    await p.click(`#web-panel [data-edit-edge="S:${Math.min(cam.id, sab.id)}:${Math.max(cam.id, sab.id)}"]`); await p.waitForSelector('#web-standing');
    ok(await p.$eval(`[data-edge="S:${Math.min(cam.id, sab.id)}:${Math.max(cam.id, sab.id)}"]`, el => el.classList.contains('is-sel')), 'the standing line is highlighted while it is edited');
    await p.selectOption('#web-standing', '-2'); await p.click('#web-standing-save'); await p.waitForTimeout(500);
    ok((await p.api('GET', S)).b.relations[0].value === -2, 'edit a faction standing from the map');

    // ── Add by double-click; threads; tags ──
    const box = await p.$eval('#web-svg', el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height - 40 }; });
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

    // ── Resize a card from its bottom-right corner ──
    await p.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), VK); await p.waitForTimeout(100);
    await p.evaluate(k => SettingUI._webCenterOn(k), VK); await p.waitForTimeout(400);   // its corner in view, clear of the panel
    // Sizes in map units (the zoom changes on a reload); x, y on screen
    const card = () => p.evaluate(k => { const el = document.querySelector(`[data-node="${k}"] .web-card`), r = el.getBoundingClientRect(), s = SettingUI._web.scale;
      return { w: r.width / s, h: r.height / s, x: r.x, y: r.y, sw: r.width, sh: r.height }; }, VK);
    const c0 = await card(), grip = await p.$eval('[data-resize] .web-resize-hit', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    ok(Math.abs(grip.x - (c0.x + c0.sw)) < 16 && Math.abs(grip.y - (c0.y + c0.sh)) < 16, 'a selected card shows a resize grip at its bottom-right corner');
    // A long name, then drag the card narrower and taller: the name wraps onto more lines
    await p.evaluate(k => { const t = document.querySelector(`[data-node="${k}"] .web-name`); t.dataset.full = 'Verbena chantry of the Seven Oaks by the Lake'; SettingUI._webFitCache = new Map(); SettingUI._webRedrawNode(k); }, VK);
    await p.mouse.move(grip.x, grip.y); await p.mouse.down();
    await p.mouse.move(grip.x - 50, grip.y + 60, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(900);
    const c1 = await card();
    ok(c1.w < c0.w - 30 && c1.h > c0.h + 40 && Math.abs(c1.x - c0.x) < 2 && Math.abs(c1.y - c0.y) < 2, `dragging the grip resizes the card from its top-left corner (${Math.round(c0.w)}×${Math.round(c0.h)} → ${Math.round(c1.w)}×${Math.round(c1.h)})`);
    const lay = (await p.api('GET', S)).b.layout.find(n => n.kind === 'faction' && n.id === chantry.id);
    ok(lay.w > 0 && lay.h > 0, `the new size is saved (${lay.w}×${lay.h})`);
    await p.reload(); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(300);
    const c2 = await card();
    ok(Math.abs(c2.w - c1.w) < 2 && Math.abs(c2.h - c1.h) < 2, 'the size survives a reload');
    const fits = await p.evaluate(k => { const g = document.querySelector(`[data-node="${k}"]`), c = g.querySelector('.web-card').getBoundingClientRect();
      return [...g.querySelectorAll('.web-name, .web-sub')].every(t => { const r = t.getBoundingClientRect(); return r.right <= c.right && r.bottom <= c.bottom && r.top >= c.top; }); }, VK);
    ok(fits, 'the text is laid out to the new size and stays inside the card');
    await p.evaluate(k => SettingUI._webSelect({ type: 'node', key: k }), VK); await p.waitForSelector('#web-node-size');
    await p.click('#web-node-size'); await p.waitForTimeout(900);
    const c3 = await card(), lay2 = (await p.api('GET', S)).b.layout.find(n => n.kind === 'faction' && n.id === chantry.id);
    ok(Math.abs(c3.w - c0.w) < 2 && lay2.w === 0 && !(await p.$('#web-node-size')), 'Usual size puts it back');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(400);
    ok(Math.abs((await card()).w - c1.w) < 2, 'Ctrl+Z undoes a resize');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(400);

    // ── Removing ties: standing and membership go, and Ctrl+Z puts them back ──
    await p.evaluate(() => SettingUI._webSelect({ type: 'edge', key: SettingUI._webAll.edges.find(e => e.src === 'standing').key })); await p.waitForSelector('#web-standing-del');
    const stand0 = (await p.api('GET', S)).b.relations[0].value;
    await p.click('#web-standing-del'); await p.waitForTimeout(600);
    ok(!(await p.api('GET', S)).b.relations.length, 'Remove standing clears it');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(600);
    ok((await p.api('GET', S)).b.relations[0]?.value === stand0, '…and Ctrl+Z puts it back');
    await p.evaluate(id => SettingUI._webSelect({ type: 'edge', key: 'M:hold:' + id }), ely.id); await p.waitForSelector('#web-struct-del');
    await p.keyboard.press('Delete'); await p.waitForTimeout(600);
    ok((await p.api('GET', S)).b.places.find(x => x.id === ely.id).controller_id === null, 'the Delete key removes a selected holding tie');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(600);
    ok((await p.api('GET', S)).b.places.find(x => x.id === ely.id).controller_id === cam.id, '…and Ctrl+Z puts it back');

    // ── Deleting nodes: a warning first, and it can't be undone ──
    await p.evaluate(() => { const t = SettingUI._d.threads[0]; SettingUI._webSelect({ type: 'node', key: 'thread:' + t.id }); });
    await p.click('#web-node-del'); await p.waitForSelector('#modal-overlay[style*="flex"]');
    ok(/cannot be undone/i.test(await p.textContent('#modal-body')) && /link/.test(await p.textContent('#modal-body')) && /Delete thread/.test(await p.textContent('#modal-confirm')),
      'Delete thread asks first, says its links go too and that it cannot be undone');
    await p.click('.modal-footer .btn-ghost'); await p.waitForTimeout(200);
    ok((await p.api('GET', S)).b.threads.length === 1, 'Cancel keeps it');
    await p.click('#web-node-del'); await p.waitForSelector('#modal-overlay[style*="flex"]');
    await p.click('#modal-confirm'); await p.waitForTimeout(700);
    d = (await p.api('GET', S)).b;
    ok(!d.threads.length && !d.links.some(l => l.a.kind === 'thread' || l.b.kind === 'thread'), 'delete a thread and its links');
    const spare = (await p.api('POST', `${S}/places`, { name: 'Spare warehouse', line: 'mortal' })).b;
    await p.reload(); await p.waitForSelector('#web-nodes .web-node');
    await p.evaluate(id => SettingUI._webSelect({ type: 'node', key: 'place:' + id }), spare.id); await p.waitForSelector('#web-node-del');
    await p.keyboard.press('Delete'); await p.waitForSelector('#modal-overlay[style*="flex"]');
    ok(/Spare warehouse/.test(await p.textContent('#modal-body')), 'the Delete key on a selected node asks first');
    await p.click('#modal-confirm'); await p.waitForTimeout(700);
    ok(!(await p.api('GET', S)).b.places.some(x => x.id === spare.id) && !(await p.$(`[data-node="place:${spare.id}"]`)), 'the place is deleted and leaves the map');

    // ── Phones: a list, one node in a ring, forms in a bottom sheet ──
    {
      const ph = await page({ width: 390, height: 844 }, 'phone');
      const h3 = () => ph.textContent('.web-ph-node h3');
      await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-test' });
      await ph.goto(`${base}/settings/${s.id}?tab=web`); await ph.waitForSelector('.web-ph-row');
      ok(!(await ph.$('#web-svg')) && (await ph.$$('.web-ph-row')).length === 6, 'phone: a list of every node instead of the map');
      await ph.fill('#web-q', 'lod'); await ph.waitForTimeout(150);
      ok((await ph.$$('.web-ph-row')).length === 1 && await ph.$eval('#web-q', el => document.activeElement === el), 'phone: the search narrows the list as you type');
      await ph.click('.web-ph-row'); await ph.waitForSelector('.web-ring');
      ok(/Lodin/.test(await h3()), 'phone: tapping a row shows that node');
      const spots = await ph.$$eval('.web-ring-node', els => els.map(e => e.dataset.goto));
      ok(spots.includes(CK) && spots.includes(EK) && spots.length === 2, `phone: its ties sit in a ring around it (${spots.join(', ')})`);
      ok(!!(await ph.$('.web-ring-center image')), 'phone: the portrait sits in the middle');
      ok(await ph.$$eval('.web-ring-node', els => els.every(e => e.getAttribute('tabindex') === '0' && /:/.test(e.getAttribute('aria-label')))), 'phone: ring nodes are focusable and say how they are tied');
      await ph.click(`.web-ring-node[data-goto="${CK}"]`); await ph.waitForTimeout(150);
      ok(/Camarilla/.test(await h3()) && /Lodin/.test(await ph.textContent('#web-ph-back')), 'phone: tapping a tie moves the ring there; ‹ Back names where you came from');
      await ph.focus(`.web-ring-node[data-goto="${SK}"]`); await ph.keyboard.press('Enter'); await ph.waitForTimeout(150);
      ok(/Sabbat/.test(await h3()), 'phone: Enter on a ring node moves too');
      await ph.click('#web-ph-back'); await ph.waitForTimeout(150);
      ok(/Camarilla/.test(await h3()), 'phone: ‹ Back goes back');
      await ph.click('.web-ph-node [data-edit-edge^="S:"]'); await ph.waitForSelector('#web-standing');
      ok(await ph.isVisible('#web-sheet') && !!(await ph.$('.web-ring')), 'phone: editing a tie opens a bottom sheet over the ring');
      await ph.mouse.click(30, 30); await ph.waitForTimeout(150);
      ok(!(await ph.isVisible('#web-sheet')) && /Camarilla/.test(await h3()), 'phone: tapping outside the sheet goes back to the node');
      await ph.click('#web-node-link'); await ph.waitForSelector('#wl-b');
      await ph.selectOption('#wl-b', `place:${ely.id}`); await ph.selectOption('#wl-type', 'secret'); await ph.click('#wl-save'); await ph.waitForTimeout(700);
      ok((await ph.api('GET', S)).b.links.some(l => l.type === 'secret' && l.a.id === cam.id && l.b.kind === 'place'), 'phone: add a link from the sheet');
      ok(!(await ph.isVisible('#web-sheet')) && /Camarilla/.test(await h3()), 'phone: …then land back on the node');
      await ph.click('#web-ph-add'); await ph.waitForSelector('#wa-name');
      ok(await ph.$eval('#wa-kind', el => el.value) === 'cast', 'phone: ＋ Add on a faction suggests an NPC');
      await ph.fill('#wa-name', 'Annabelle'); await ph.click('#wa-save'); await ph.waitForTimeout(700);
      ok(/Annabelle/.test(await h3()), 'phone: the new node opens in the ring');
      ok((await ph.over()) <= 1, 'phone: no sideways scroll');
      await ph.click('#web-ph-all'); await ph.waitForTimeout(150);
      await ph.fill('#web-q', ''); await ph.waitForTimeout(150);
      ok((await ph.$$('.web-ph-row')).length === 7, 'phone: ☰ All goes back to the whole list');
      await ph.setViewportSize({ width: 1024, height: 768 });
      ok(!!(await ph.waitForSelector('#web-svg', { timeout: 5000 }).catch(() => null)), 'turning the phone sideways switches to the map');
    }

    // ── Narrower screens: the panel slides over the map ──
    for (const [w, hgt] of [[1024, 768], [768, 1024]]) {
      const t = await page({ width: w, height: hgt }, `${w}`);
      await t.goto(base + '/'); await t.api('POST', '/api/auth/login', { username: 'st', password: 'pw-web-test' });
      await t.goto(`${base}/settings/${s.id}?tab=web`); await t.waitForSelector('#web-nodes .web-node'); await t.waitForTimeout(300);
      ok(!(await t.$eval('#web-panel', el => el.getBoundingClientRect().left < innerWidth && getComputedStyle(el).visibility === 'visible')), `${w}px: no panel until something is selected`);
      await t.click(`[data-node="${CK}"] .web-card`); await t.waitForTimeout(350);   // waits until the card stops moving
      ok(await t.$eval('#web-panel', el => getComputedStyle(el).visibility === 'visible' && el.getBoundingClientRect().right <= innerWidth + 1), `${w}px: selecting slides the panel in`);
      await t.click('#web-panel-close'); await t.waitForTimeout(300);
      ok(await t.$eval('#web-panel', el => getComputedStyle(el).visibility === 'hidden'), `${w}px: ✕ closes it`);
      ok((await t.over()) <= 1, `${w}px: no sideways scroll`);
    }
    // ── Step 4: the player's web and "See as player…" ──
    {
      const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999', setting_id: s.id })).b;
      const pl = await page({ width: 1280, height: 900 }, 'player');
      await pl.goto(base + '/');
      ok((await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' })).s === 201, 'player signs up');
      const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code })).b.id;
      const L1 = (await p.api('POST', `${S}/links`, { a: { kind: 'cast', id: lodin.id }, b: { kind: 'pc', id: mira }, type: 'boon', hidden: true })).b.id;
      const L2 = (await p.api('POST', `${S}/links`, { a: { kind: 'cast', id: lodin.id }, b: { kind: 'cast', id: ella.id }, type: 'lineage' })).b.id;
      await p.api('PUT', `${S}/reveals`, { kind: 'cast', id: lodin.id, everyone: 1 });
      await p.goto(`${base}/settings/${s.id}?tab=web`); await p.waitForSelector('#web-nodes .web-node');
      await p.evaluate(id => SettingUI._webOpenLink(id), L1); await p.waitForSelector('#web-panel .setting-reveal[data-kind="link"]');
      ok(/Lodin\s*→\s*Mira/.test(await p.textContent('#web-panel .web-panel-sub')), 'an open link names both its ends');
      await p.selectOption(`#web-panel [data-rv-pc="${mira}"]`, '1'); await p.waitForTimeout(500);
      ok((await p.api('GET', S)).b.players.reveals.some(r => r.kind === 'link' && r.entity_id === L1 && r.character_id === mira), 'ST: reveal a Storyteller-only link to one player from its panel');
      await p.evaluate(() => SettingUI._webSelect(null));
      await p.selectOption('#web-seeas', String(mira)); await p.waitForSelector('#web-view-host .web-node');
      const seen = await p.$$eval('#web-view-host .web-node', ns => ns.map(n => n.dataset.node).sort());
      ok(seen.join() === [`cast:${lodin.id}`, `pc:${mira}`].sort().join(), `See as player: only what Mira knows (${seen.join(', ')})`);
      ok(!!(await p.$(`#web-view-host [data-edge="L:${L1}"]`)) && !(await p.$(`[data-edge="L:${L2}"]`)), 'See as player: the revealed link shows; a link to someone unknown does not');
      ok(!(await p.$('#web-add')) && !(await p.$('#web-undo')) && /Mira/.test(await p.textContent('.web-asbar')), 'See as player: a banner and no editing tools');
      const q0 = await at(p, `cast:${lodin.id}`); await p.mouse.click(q0.x, q0.y); await p.waitForTimeout(200);
      ok(!(await p.$('.web-handle')) && !(await p.$('#web-panel .setting-reveal')) && /owes a boon to/.test(await p.textContent('#web-panel')), 'See as player: the panel reads the ties, nothing to change');
      await p.click('#web-asback'); await p.waitForSelector('#web-add');
      ok((await p.$$('#web-nodes .web-node')).length > seen.length, '← Back to the full web');
      // The player's own page
      const open = () => pl.evaluate(([c, m]) => { SettingPlayer._tab = 'web'; return SettingPlayer.open(c, m); }, [chron.id, mira]);
      await pl.goto(base + '/'); await pl.waitForTimeout(800);   // the app picks up the new session
      await open(); await pl.waitForSelector('#sp-web-host .web-node');
      const mine = await pl.$$eval('#sp-web-host .web-node', ns => ns.map(n => n.dataset.node).sort());
      ok(mine.join() === seen.join(), 'player: The Web tab shows the same map');
      ok(!(await pl.$('#web-add')) && !(await pl.$('#web-undo')) && !(await pl.$('#web-seeas')), 'player: no editing tools');
      const a = await at(pl, `cast:${lodin.id}`);
      await pl.mouse.move(a.x, a.y); await pl.mouse.down(); await pl.mouse.move(a.x + 60, a.y + 90, { steps: 6 }); await pl.mouse.up(); await pl.waitForTimeout(900);
      const before = await pl.evaluate(k => { const q = SettingPlayer._view._web.pos.get(k); return [Math.round(q.x), Math.round(q.y)]; }, `cast:${lodin.id}`);
      await pl.reload(); await pl.waitForSelector('.setting-player'); await pl.waitForTimeout(400);
      await open(); await pl.waitForTimeout(400);
      await pl.waitForSelector('#sp-web-host .web-node');
      const after = await pl.evaluate(k => { const q = SettingPlayer._view._web.pos.get(k); return [Math.round(q.x), Math.round(q.y)]; }, `cast:${lodin.id}`);
      ok(before.join() === after.join(), `player: a node moved stays put in this browser (${before} / ${after})`);
      ok((await pl.over()) <= 1, 'player: no sideways scroll');
      await pl.setViewportSize({ width: 390, height: 844 }); await pl.waitForSelector('.web-ph-row');
      ok((await pl.$$('.web-ph-row')).length === 2 && !(await pl.$('#web-ph-add')), 'player phone: the list of what they know, no ＋ Add');
      await pl.click(`.web-ph-row[data-goto="cast:${lodin.id}"]`); await pl.waitForSelector('.web-ring');
      ok(/owes a boon to/.test(await pl.textContent('.web-ph-node')) && (await pl.over()) <= 1, 'player phone: the ring and its ties');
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
