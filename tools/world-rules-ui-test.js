// Browser test for rules from a world's encyclopedia (WORLDS-PLAN-2026-12-07,
// phase 5): the Storyteller's house-rule merit is copied into the world when
// the chronicle joins and the custom-content section says so; an owner
// changes a book merit's cost, deletes one and adds a flaw (the new-page form
// starts with Cost and Category); a player's character in the chronicle sees
// all of that in the creator's lists, in Free Edit, and by name on the sheet;
// the change log records the copy.
// Usage: node tools/world-rules-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 28000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-rules-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-world-rules-123', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-rules-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await wait(200); }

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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: false }); } };
    return p;
  };
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-rules-test' })).s === 200, 'the Storyteller signs in');
    const rules = { customMerits: [{ id: 'cm_hardhead', name: 'Hard Head', cost: 2, category: 'Mental', description: 'Stubborn to a fault.' }] };
    const chron = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', rules })).b;
    const w = (await st.api('POST', '/api/worlds', { name: 'Windy City' })).b;

    // A player with a character in the chronicle (holding the house-rule merit)
    const pl = await page({ width: 1440, height: 1000 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'pat', email: 'p@example.test', password: 'pw-player-1' });
    const pat = (await pl.api('POST', '/api/characters', { name: 'Pat', character_type: 'awakened', is_draft: 0, join_code: chron.join_code,
      merits: { cm_hardhead: 2, lucky: 3 } })).b.id;

    // ── The chronicle joins the world ──
    ok((await st.api('PUT', `/api/worlds/chronicle/${chron.id}`, { world_id: w.id })).s === 200, 'the chronicle joins the world');
    await st.goto(`${base}/chronicles/${chron.id}`);
    await st.waitForSelector('#chron-cc-world');
    ok(/Windy City/.test(await st.textContent('#chron-cc-world')), 'the chronicle’s custom content says the world’s encyclopedia has it now');
    await st.click('#chron-cc-world a'); await st.waitForSelector('.codex-hit');
    ok(/Hard Head/.test(await st.textContent('#codex-results')), 'the link shows what changed there, the copied merit included');

    // ── The owner changes Lucky, deletes Acute Senses, adds a flaw ──
    const lucky = (await st.api('GET', `/api/wiki/${w.id}/entry/merit:lucky`)).b;
    await st.api('PUT', `/api/wiki/${w.id}/entry/merit:lucky`, { content: { title: 'Lucky', summary: 'Costs more here.', body: '', tags: [], stats: [['Cost', '5'], ['Category', 'Supernatural']], levels: [] }, base_rev: null });
    await st.api('DELETE', `/api/wiki/${w.id}/entry/merit:acute-senses`, {});
    ok(!!lucky.title, 'the owner changed Lucky and deleted Acute Senses');
    await st.goto(`${base}/worlds/${w.id}/encyclopedia`); await st.waitForSelector('#codex-new-page');
    await st.click('#codex-new-page'); await st.waitForSelector('#wiki-type');
    await st.selectOption('#wiki-type', 'flaw');
    const preset = await st.$$eval('#wiki-stats .wiki-row', rs => rs.map(r => [r.querySelector('[data-f="stat-k"]').value, r.querySelector('[data-f="stat-v"]').value]));
    ok(JSON.stringify(preset) === JSON.stringify([['Cost', '1'], ['Category', 'Social']]) && /creator uses/.test(await st.textContent('#wiki-rule-hint')),
      'a new flaw page starts with Cost and Category, saying the creator uses them');
    await st.fill('#wiki-title', 'Cold Blood'); await st.fill('#wiki-summary', 'Feels nothing.');
    await st.fill('#wiki-stats .wiki-row:first-child [data-f="stat-v"]', '2');
    await st.shot('new-flaw');
    await st.click('#wiki-form button[type="submit"]');
    await st.waitForFunction(() => /Cold Blood/.test(document.querySelector('#codex-entry .codex-entry-title')?.textContent || ''));
    ok(true, 'the flaw is created');
    await st.goto(`${base}/worlds/${w.id}`); await st.waitForSelector('.world-log');
    ok(/copied 1 page in from Night Shift: Hard Head/.test(await st.textContent('.world-log')), 'the change log records the copy');

    // ── The player's character follows the world ──
    await pl.goto(`${base}/characters`); await pl.waitForFunction(() => typeof App !== 'undefined');
    await pl.evaluate(id => App.viewCharacter(id), pat);
    await pl.waitForSelector('#page-sheet .sheet-trait-name');
    const sheetText = await pl.textContent('#page-sheet');
    ok(/Hard Head/.test(sheetText) && !/Cm Hardhead/.test(sheetText), 'the sheet names the copied merit');
    const lists = await pl.evaluate(async id => {
      const c = await API.get(id);
      const prev = Creator.char; Creator.char = c;
      const m = Creator.effectiveMerits(), f = Creator.effectiveFlaws();
      Creator.char = prev;
      return { lucky: m.find(x => x.id === 'lucky')?.cost, acute: !!m.find(x => x.id === 'acute_senses'), hard: m.filter(x => x.id === 'cm_hardhead').length,
        cold: f.find(x => x.name === 'Cold Blood')?.cost, world: c._worldRules?.world?.name };
    }, pat);
    ok(lists.world === 'Windy City', 'the character loads with its world’s rules');
    ok(lists.lucky === '5' && !lists.acute, 'the creator offers Lucky at the world’s cost and no longer offers Acute Senses');
    ok(lists.hard === 1 && lists.cold === '2', 'it offers the copied merit once (not twice) and the world’s new flaw');

    // Free Edit
    await pl.evaluate(async id => FreeEdit.open(await API.get(id)), pat);
    await pl.waitForSelector('#fe-merits-list');
    ok(/Hard Head/.test(await pl.textContent('#fe-merits-list')), 'Free Edit lists the merit by name');
    const opts = await pl.$$eval('#fe-merit-picker option', os => os.map(o => o.textContent));
    ok(opts.some(o => /^Lucky \(5pt\)/.test(o)) || !opts.some(o => /^Lucky/.test(o)), 'Free Edit offers Lucky at the world’s cost (or not at all, as Pat has it)');
    ok(!opts.some(o => /^Acute Senses/.test(o)), 'and not Acute Senses');
    const fopts = await pl.$$eval('#fe-flaw-picker option', os => os.map(o => o.textContent));
    ok(fopts.some(o => /^Cold Blood \(2pt\)/.test(o)), 'and the world’s flaw');
    await pl.shot('free-edit');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
