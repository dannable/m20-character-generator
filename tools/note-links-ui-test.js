// Browser test for links in story text (CABALS-PLAN-2026-12-11, phase 3):
// typing [[ in a story's notes offers the chronicle's map elements and
// encyclopedia pages; arrows, Enter and Esc work (Esc closes the list, not
// the dialog); a saved link shows as a button that opens the chronicle map
// (or the whole setting, for a node off it) or the encyclopedia; players see
// map links as plain names; phones don't scroll sideways.
// Usage: node tools/note-links-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 36000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-links-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-note-links-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-note-links' }, stdio: 'pipe' });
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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return p;
  };
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-note-links' });
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    const S = `/api/chronicles/${c.id}`, P = `${S}/setting`;
    const id = x => x.id ?? x.place?.id ?? x.cast?.id ?? x.faction?.id;
    const lodin = id((await st.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire' })).b);
    const bar = id((await st.api('POST', `${P}/places`, { name: 'The Blue Note' })).b);
    const story = (await st.api('POST', `${S}/stories`, { title: 'The Day From Hell' })).b.id;
    const chap = (await st.api('POST', `${S}/stories/${story}/chapters`, { title: 'One' })).b.id;
    await st.api('POST', `${S}/chapters/${chap}/scenes`, { title: 'At the bar', place_id: bar });

    // ── Typing [[ ──
    await st.goto(`${base}/chronicles/${c.id}/stories/${story}`); await st.waitForSelector('#story-edit');
    await st.click('#story-edit'); await st.waitForSelector('#sf-notes[role="combobox"]');
    ok(/Type \[\[ to link/.test(await st.textContent('#sf-links-hint')), 'the form says how to link');
    await st.click('#sf-notes'); await st.keyboard.type('Meet [[lod');
    await st.waitForSelector('.note-ac:not([hidden]) .note-ac-item');
    ok(/Lodin/.test(await st.textContent('#sf-notes ~ .note-ac')) && /NPC/.test(await st.textContent('#sf-notes ~ .note-ac')), 'typing [[lod offers Lodin, an NPC');
    ok(await st.getAttribute('#sf-notes', 'aria-expanded') === 'true' && !!(await st.getAttribute('#sf-notes', 'aria-activedescendant')), 'the list is announced (combobox, active option)');
    await st.keyboard.press('Enter');
    let v = await st.inputValue('#sf-notes');
    ok(v === `Meet [[@cast:${lodin}|Lodin]]`, `Enter puts in the link (${v})`);
    ok(await st.isHidden('#sf-notes ~ .note-ac'), 'and closes the list');
    await st.keyboard.type(' at [[blue');
    await st.waitForSelector('.note-ac:not([hidden]) .note-ac-item');
    await st.keyboard.press('Escape');
    ok(await st.isHidden('#sf-notes ~ .note-ac') && await st.isVisible('#story-form'), 'Esc closes the list, not the dialog');
    await st.keyboard.type(' n');   // reopen
    await st.keyboard.press('Backspace'); await st.keyboard.press('Backspace');
    await st.waitForSelector('.note-ac:not([hidden]) .note-ac-item');
    await st.click('#sf-notes ~ .note-ac .note-ac-item');
    v = await st.inputValue('#sf-notes');
    ok(v.endsWith(`at [[@cast:${lodin}|Lodin]]`) || v.endsWith(`at [[@place:${bar}|The Blue Note]]`), `a click picks too (${v.slice(-40)})`);
    await st.keyboard.type('. Mind his [[avatar');
    await st.waitForFunction(() => { const b = document.querySelector('#sf-notes ~ .note-ac'); return b && !b.hidden && /Avatar \/ Genius/.test(b.textContent); }, null, { timeout: 8000 });
    const opts = await st.$$eval('#sf-notes ~ .note-ac .note-ac-item', xs => xs.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    const i = opts.findIndex(t => /Avatar \/ Genius/.test(t));
    ok(i >= 0, 'encyclopedia pages are offered too');
    for (let k = 0; k < i; k++) await st.keyboard.press('ArrowDown');
    await st.keyboard.press('Tab');
    v = await st.inputValue('#sf-notes');
    ok(v.endsWith('[[background:avatar|Avatar / Genius]]'), `arrows and Tab pick an encyclopedia page (${v.slice(-45)})`);
    await st.shot('typing');
    await st.click('#modal-confirm');
    await st.waitForSelector('.story-notes .note-link', { state: 'attached' });

    // ── Following ──
    const links = await st.$$eval('.story-notes .note-link', bs => bs.map(b => b.textContent));
    ok(links.includes('Lodin') && links.includes('Avatar / Genius'), 'saved links show as links');
    await st.evaluate(() => { document.querySelector('.story-notes').open = true; });
    await st.click('.story-notes .note-link.is-map >> text=Lodin');
    await st.waitForSelector('#web-panel h3');
    await wait(500);
    ok(/Lodin/.test(await st.textContent('#web-panel h3')), 'a map link opens its node, selected');
    ok(/\/settings\/\d+/.test(st.url()), 'off the chronicle map (no scene uses him): on the whole setting');
    await st.goto(`${base}/chronicles/${c.id}/stories/${story}`); await st.waitForSelector('.story-notes');
    await st.evaluate(() => { document.querySelector('.story-notes').open = true; });
    await st.click('.story-notes .note-link >> text=Avatar / Genius');
    await st.waitForSelector('#codex-entry:not([hidden]) .codex-entry-title', { timeout: 10000 });
    ok(/\/encyclopedia/.test(st.url()) && /Avatar \/ Genius/.test(await st.textContent('#codex-entry .codex-entry-title')), 'an encyclopedia link opens its page');

    // A node on the chronicle map opens there
    await st.goto(`${base}/chronicles/${c.id}/stories/${story}`); await st.waitForSelector('#story-edit');
    await st.click('#story-edit'); await st.waitForSelector('#sf-summary');
    await st.fill('#sf-summary', `They drink at [[@place:${bar}|The Blue Note]].`);
    await st.click('#modal-confirm'); await st.waitForSelector('.story-summary .note-link');
    await st.click('.story-summary .note-link');
    await st.waitForSelector('.chron-map-page #web-panel h3');
    await wait(400);
    ok(/The Blue Note/.test(await st.textContent('#web-panel h3')), 'a node the chronicle uses opens on its chronicle map');

    // Players see names, not map links
    const html = await st.evaluate(() => NoteLinks.html('Meet [[@cast:1|Lodin]] and [[background:avatar|Avatar]] <b>', 3, { player: true }));
    ok(/<strong class="note-ref">Lodin<\/strong>/.test(html) && /data-note-link="background:avatar"/.test(html) && /&lt;b&gt;/.test(html), 'players see map links as names, encyclopedia links as links, and text stays escaped');
    ok(await st.evaluate(() => NoteLinks.plain('Meet [[@cast:1|Lodin]] at [[The Bar]].')) === 'Meet Lodin at The Bar.', 'plain text reads the labels');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-note-links' });
    await ph.goto(`${base}/chronicles/${c.id}/stories/${story}`); await ph.waitForSelector('#story-edit');
    await ph.click('#story-edit'); await ph.waitForSelector('#sf-notes');
    await ph.click('#sf-notes'); await ph.keyboard.press('End'); await ph.keyboard.type(' [[lo');
    await ph.waitForSelector('.note-ac:not([hidden]) .note-ac-item');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone, with the list open');
    await ph.shot('typing');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
