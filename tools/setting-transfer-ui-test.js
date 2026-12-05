// End-to-end test for setting export and import (WEB-PLAN-2026-12-04.md,
// step 7a): export a setting from its page, import the file from the main
// page as a new setting, and check a bad file is refused, on desktop and phone;
// and (step 7b) the dialog's choice of an Obsidian vault, which downloads a zip.
// Starts the real server on a throwaway database.
// Usage: node tools/setting-transfer-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 23000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-transfer-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-transfer', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-xfer-test' }, stdio: 'pipe' });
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
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-xfer-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const P = `/api/chronicles/${chron.id}/setting`;
    const cam = (await p.api('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire' })).b.id;
    const sab = (await p.api('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire' })).b.id;
    const lod = (await p.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam })).b.id;
    await p.api('POST', `${P}/links`, { a: { kind: 'cast', id: lod }, b: { kind: 'faction', id: sab }, type: 'enemy' });
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await p.api('PUT', `${P}/portraits/cast/${lod}`, { data: PNG });
    const sid = (await p.api('GET', '/api/living-settings')).b[0].id;

    // ── Export from the setting page ──
    await p.goto(`${base}/settings/${sid}`); await p.waitForSelector('#setting-export');
    await p.click('#setting-export'); await p.waitForSelector('#ex-pics');
    ok(/Player characters, chronicles/.test(await p.textContent('.modal-box')) && /Include the 1 portrait/.test(await p.textContent('.modal-box')), 'the Export dialog says what travels and offers the portrait');
    await p.shot('export-dialog');
    await p.check('#ex-pics');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#modal-confirm')]);
    const file = path.join(dataDir, 'export.json'); await dl.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(dl.suggestedFilename() === 'chicago-by-night.m20-setting.json' && data.factions.length === 2 && data.portraits.length === 1, 'Download saves the setting with its portrait');
    ok(!(await p.$('.modal-box:not([hidden])')) || !(await p.isVisible('.modal-box')), 'the dialog closes');

    // ── Export as an Obsidian vault (step 7b) ──
    await p.click('#setting-export'); await p.waitForSelector('#ex-format-obsidian');
    ok(await p.isChecked('#ex-format-json') && !(await p.isChecked('#ex-format-obsidian')) && /Setting file \(JSON, can be imported\)/.test(await p.textContent('.modal-box'))
      && /Obsidian vault \(\.zip of Markdown notes\)/.test(await p.textContent('.modal-box')), 'the dialog offers both formats, the setting file first');
    ok(!(await p.isVisible('.setting-export-about[data-for="obsidian"]')), 'only the chosen format is explained');
    await p.check('#ex-format-obsidian');
    ok(await p.isVisible('.setting-export-about[data-for="obsidian"]') && !(await p.isVisible('.setting-export-about[data-for="json"]')), 'choosing Obsidian says what the vault is');
    await p.shot('export-obsidian');
    await p.check('#ex-pics');
    const [dz] = await Promise.all([p.waitForEvent('download'), p.click('#modal-confirm')]);
    const zf = path.join(dataDir, 'vault.zip'); await dz.saveAs(zf);
    const zbuf = fs.readFileSync(zf);
    ok(dz.suggestedFilename() === 'chicago-by-night.obsidian.zip' && zbuf.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])), 'Download saves a zip');
    const list = require('child_process').execFileSync('python3', ['-I', '-m', 'zipfile', '-l', zf], { encoding: 'utf8' });
    ok(/Chicago by Night\/Chicago by Night\.md/.test(list) && /Factions\/Camarilla\.md/.test(list) && /NPCs\/Lodin\.md/.test(list) && /Attachments\/Lodin\.png/.test(list), 'the zip holds the index, notes and portrait');
    await p.waitForTimeout(100);
    await p.click('#setting-export'); await p.waitForSelector('#ex-format-json');
    ok(await p.isChecked('#ex-format-json'), 'the dialog opens on the setting file again');
    await p.click('.modal-box .modal-close');

    // ── Import on the main page ──
    await p.goto(base + '/'); await p.waitForSelector('#btn-import-setting');
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btn-import-setting')]);
    await chooser.setFiles(file);
    await p.waitForFunction(() => /\/settings\/\d+/.test(location.pathname)); await p.waitForSelector('#setting-title');
    const newSid = +p.url().match(/settings\/(\d+)/)[1];
    ok(newSid !== sid && /Chicago/.test(await p.textContent('#setting-title')), 'Import opens the new copy');
    const copy = (await p.api('GET', `/api/living-settings/${newSid}/setting`)).b;
    ok(copy.factions.length === 2 && copy.cast.length === 1 && copy.links.length === 1 && copy.portraits.length === 1 && copy.chronicles.length === 0, 'the copy has the factions, NPC, link and portrait, and no chronicle');
    ok((await p.api('GET', '/api/living-settings')).b.length === 2, 'both settings are listed');

    // A file with something that doesn't fit: imported, with a list of what was left out
    const messy = { ...data, links: [...data.links, { id: 999, a_kind: 'cast', a_id: 12345, b_kind: 'faction', b_id: 1, type: 'ally' }] };
    const messyFile = path.join(dataDir, 'messy.json'); fs.writeFileSync(messyFile, JSON.stringify(messy));
    await p.goto(base + '/'); await p.waitForSelector('#btn-import-setting');
    let [ch2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btn-import-setting')]);
    await ch2.setFiles(messyFile); await p.waitForSelector('.setting-import-skipped');
    ok(/1 thing was left out/.test(await p.textContent('.modal-box')) && /link: an end is missing/.test(await p.textContent('.setting-import-skipped')), 'a messy file says what was left out');
    await p.shot('import-skipped');
    await p.click('#modal-confirm'); await p.waitForSelector('#setting-title');
    ok(/\/settings\/\d+/.test(new URL(p.url()).pathname), 'Open it goes to the new setting');

    // Not a setting file: refused, nothing made
    const junk = path.join(dataDir, 'junk.json'); fs.writeFileSync(junk, '{"hello": "world"}');
    await p.goto(base + '/'); await p.waitForSelector('#btn-import-setting');
    [ch2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btn-import-setting')]);
    await ch2.setFiles(junk); await p.waitForSelector('.toast, #toast-container :is(.toast,div)');
    await p.waitForTimeout(300);
    ok(/not a setting exported from this site/.test(await p.evaluate(() => document.body.innerText)) && (await p.api('GET', '/api/living-settings')).b.length === 3, 'a file that isn’t a setting is refused');
    ok(await p.over() <= 0, 'desktop: nothing scrolls sideways');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-xfer-test' });
    await ph.goto(base + '/'); await ph.waitForSelector('#btn-import-setting');
    ok(await ph.isVisible('#btn-import-setting') && await ph.over() <= 0, 'phone: Import sits on the main page without overflow');
    await ph.shot('dashboard');
    await ph.goto(`${base}/settings/${sid}`); await ph.waitForSelector('#setting-export');
    ok(await ph.isVisible('#setting-export') && await ph.over() <= 0, 'phone: Export is in the setting header without overflow');
    await ph.click('#setting-export'); await ph.waitForSelector('#ex-pics');
    const box = await ph.$eval('.modal-box', b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    ok(box, 'phone: the Export dialog fits');
    await ph.shot('export-dialog');
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
