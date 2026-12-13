// End-to-end test for saving the Web map as a PNG or a PDF
// (WEB-PLAN-2026-12-04.md, step 7c): the toolbar button and its dialog, a PNG
// download that really holds the map, the copy's contents (names, portraits
// embedded, no on-screen-only parts, title and key), filters and the
// "what's on screen" choice, parchment colours without changing the page's
// theme, printing from a hidden frame, and the player's read-only map.
// Starts the real server on a throwaway database and drives it in Chromium.
// Usage: node tools/setting-web-export-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 24000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-web-export-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-web-export', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-wx-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  // The SVG the export would make, from the page
  const copy = (p, opt = {}) => p.evaluate(async o => (await SettingUI._webExportSVG(o)), opt);
  try {
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-wx-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const P = `/api/chronicles/${chron.id}/setting`;
    const cam = (await p.api('POST', `${P}/factions`, { name: 'Council of Nine Mystic Traditions', line: 'mage' })).b.id;
    const sab = (await p.api('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire' })).b.id;
    const lod = (await p.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam })).b.id;
    await p.api('POST', `${P}/links`, { a: { kind: 'cast', id: lod }, b: { kind: 'faction', id: sab }, type: 'enemy', label: 'Old grudge' });
    await p.api('POST', `${P}/links`, { a: { kind: 'faction', id: cam }, b: { kind: 'faction', id: sab }, type: 'ally', hidden: true, label: 'Secret pact' });
    await p.api('PUT', `${P}/portraits/cast/${lod}`, { data: PNG });
    const sid = (await p.api('GET', '/api/living-settings')).b[0].id;

    await p.goto(`${base}/settings/${sid}?tab=web`); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(500);
    await p.click('#web-more');
    ok(await p.isVisible('#web-save-img'), 'the map toolbar has Save image… (under More)');

    // ── The dialog ──
    await p.click('#web-save-img'); await p.waitForSelector('#wx-png');
    ok(await p.isChecked('#wx-png') && await p.isChecked('#wx-all') && await p.isChecked('#wx-screen') && await p.isChecked('#wx-key'), 'it starts at PNG, the whole map, screen colours, with the key');
    ok(/Storyteller-only links are included/.test(await p.textContent('.modal-box')), 'it warns the Storyteller that secret links show if they are on the map');
    await p.check('#wx-pdf');
    ok(await p.isChecked('#wx-light'), 'choosing PDF suggests parchment colours');
    await p.check('#wx-screen'); await p.check('#wx-png'); await p.check('#wx-pdf');
    ok(await p.isChecked('#wx-screen'), 'colours chosen by hand stay chosen');
    await p.check('#wx-png');
    await p.shot('dialog');

    // ── PNG download ──
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#modal-confirm')]);
    const file = path.join(dataDir, 'map.png'); await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.copyFileSync(file, path.join(shots, 'exported-map.png')); }
    const pw = buf.readUInt32BE(16), ph = buf.readUInt32BE(20);
    ok(dl.suggestedFilename() === 'chicago-by-night-web.png' && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'Save downloads a PNG named after the city');
    const svgInfo = await copy(p, { key: true });
    ok(Math.abs(pw - svgInfo.w * 2) <= 2 && Math.abs(ph - svgInfo.h * 2) <= 2, `the image is drawn at twice the map's size (${pw}×${ph})`);
    // The image holds the map, not a blank page
    const colours = await p.evaluate(async b64 => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data, seen = new Set();
      for (let i = 0; i < d.length; i += 4 * 37) seen.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3);
      return seen.size;
    }, buf.toString('base64'));
    ok(colours > 40, `the PNG shows the map (${colours} colours)`);
    ok(!(await p.isVisible('.modal-box')), 'the dialog closes');

    // ── The copy ──
    const svg = svgInfo.svg;
    ok(['Council of Nine', 'Sabbat', 'Lodin', 'Old grudge', 'Secret pact'].every(t => svg.includes(t)), 'the copy has every node and link label');
    ok(svg.includes('>Chicago by Night<'), 'the title names the city');
    ok(/Conflict/.test(svg) && /Bonds/.test(svg) && /Membership and holdings/.test(svg) && /Storyteller only/.test(svg), 'the key names the kinds of tie on the map');
    ok(/<image[^>]*href="data:image\/png;base64,/.test(svg), 'the portrait is embedded');
    ok(!/web-edge-hit|class="|<title>|tabindex/.test(svg), 'no classes, click targets or tooltips are left in the copy');
    ok(/style="[^"]*fill:/.test(svg) && /stroke-dasharray:/.test(svg), 'colours and dashes are written onto the elements');
    const noKey = await copy(p, { key: false });
    ok(!noKey.svg.includes('>Chicago by Night<') && noKey.h < svgInfo.h, 'without the key there is no title band');

    // Selection is not drawn, and stays selected on screen
    await p.click('[data-node^="cast"] .web-card'); await p.waitForTimeout(150);
    await p.shot('panel-open');
    const tb = await p.evaluate(() => { const t = document.querySelector('.web-toolbar'), b = [...t.children].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }); return Math.max(...b) - Math.min(...b); });
    ok(tb < 6, `the toolbar stays on one row with the panel open at 1440px (${Math.round(tb)}px apart)`);
    const selCopy = await copy(p);
    ok(await p.$('#web-nodes .web-node.is-sel') && !/is-sel/.test(selCopy.svg), 'the selected node is drawn plain, and stays selected on the map');

    // Hover and focus outlines are not drawn either
    await p.hover('[data-node="faction:2"] .web-card'); await p.waitForTimeout(100);
    const cards = await p.evaluate(async () => {
      const o = await SettingUI._webExportSVG({ key: false });
      const d = new DOMParser().parseFromString(o.svg, 'image/svg+xml'), map = [...d.documentElement.children].find(e => e.tagName === 'svg');
      const by = t => [...map.children[2].children].find(g => g.textContent.includes(t))?.querySelector('rect').getAttribute('style').match(/stroke:([^;]+)/)[1];
      return { Sabbat: by('Sabbat'), Council: by('Council') };
    });
    const hoverOnScreen = await p.evaluate(() => getComputedStyle(document.querySelector('[data-node="faction:2"] .web-card')).stroke);
    ok(cards.Sabbat && cards.Sabbat === cards.Council && cards.Sabbat !== hoverOnScreen, `the hovered card is drawn plain (${cards.Sabbat}, on screen ${hoverOnScreen})`);
    await p.mouse.move(5, 5);

    // Parchment colours, without touching the page
    const theme0 = await p.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const light = await copy(p, { light: true });
    if (shots) {
      const [ld] = await Promise.all([p.waitForEvent('download'), p.evaluate(async () => SettingUI._webSavePNG(await SettingUI._webExportSVG({ light: true })))]);
      await ld.saveAs(path.join(shots, 'exported-map-light.png'));
    }
    ok(light.bg !== svgInfo.bg && await p.evaluate(() => document.documentElement.getAttribute('data-theme')) === theme0, `parchment uses other colours (${svgInfo.bg} → ${light.bg}) and the page keeps its theme`);

    // Filters are kept
    await p.click('#web-filter-btn'); await p.click('[data-fkind="faction"]'); await p.waitForTimeout(200);
    const onlyF = await copy(p);
    ok(onlyF.svg.includes('Sabbat') && !onlyF.svg.includes('>Lodin<'), 'filters are kept: only factions');
    await p.click('[data-fkind="faction"]'); await p.waitForTimeout(150);

    // What's on screen
    await p.click('#web-zoom-in'); await p.click('#web-zoom-in'); await p.waitForTimeout(150);
    const view = await copy(p, { area: 'view', key: false });
    const vb = view.svg.match(/<svg x="[^"]*" y="0" width="([\d.]+)" height="([\d.]+)" viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/);
    const scr = await p.evaluate(() => { const r = document.querySelector('#web-svg').getBoundingClientRect(); return { w: r.width, h: r.height, k: SettingUI._web.scale }; });
    ok(vb && Math.abs(+vb[5] - scr.w / scr.k) < 1 && Math.abs(+vb[6] - scr.h / scr.k) < 1, "what's on screen covers exactly the visible part of the map");

    // ── PDF: printed from a hidden frame ──
    await p.click('#web-more'); await p.click('#web-save-img'); await p.waitForSelector('#wx-pdf');
    await p.check('#wx-pdf');
    await p.click('#modal-confirm');
    await p.waitForSelector('#web-print-frame', { state: 'attached', timeout: 8000 });
    const frame = await p.evaluate(() => { const d = document.querySelector('#web-print-frame').contentDocument; return { svg: d.querySelectorAll('svg').length, text: d.body.textContent, page: d.querySelector('style').textContent }; });
    ok(frame.svg >= 1 && /Council of Nine/.test(frame.text) && /size: landscape/.test(frame.page) && /print-color-adjust: exact/.test(frame.page), 'PDF prints the map as vector art on a landscape page');
    await p.waitForTimeout(300);
    ok(!(await p.isVisible('.modal-box')), 'the dialog closes after printing');

    // ── The player's own map: only what they know ──
    {
      const pl = await page({ width: 1280, height: 900 }, 'player');
      await pl.goto(base + '/');
      ok((await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' })).s === 201, 'player signs up');
      const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code })).b.id;
      const S = `/api/living-settings/${sid}/setting`;
      await p.api('PUT', `${S}/reveals`, { kind: 'faction', id: sab, everyone: 1 });
      await p.api('PUT', `${S}/reveals`, { kind: 'cast', id: lod, everyone: 1 });
      await pl.goto(base + '/'); await pl.waitForTimeout(800);
      await pl.evaluate(([c, m]) => { SettingPlayer._tab = 'web'; return SettingPlayer.open(c, m); }, [chron.id, mira]);
      await pl.waitForSelector('#sp-web-host .web-node');
      ok(await pl.isVisible('#web-save-img'), "player: their map has Save image… too");
      await pl.click('#web-save-img'); await pl.waitForSelector('#wx-png');
      ok(!/Storyteller-only/.test(await pl.textContent('.modal-box')), 'player: no warning about Storyteller-only links');
      await pl.evaluate(() => { SettingUI._webSavePNG = async o => { window.__wx = o; }; });
      await pl.click('#modal-confirm'); await pl.waitForFunction(() => window.__wx);
      const ps = await pl.evaluate(() => window.__wx.svg);
      ok(ps.includes('Sabbat') && ps.includes('Lodin') && ps.includes('Old grudge') && !ps.includes('Council') && !ps.includes('Secret pact'), "player: the image holds only what they know");
      ok(/as Mira knows it/.test(ps), "player: the title says whose map it is");
    }

    console.log(errors.length ? errors.join('\n') : 'no page errors');
    ok(!errors.length, 'no page errors');
  } catch (e) { fails++; console.log('FAIL exception', e.stack); console.log(out.slice(-2000)); }
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
