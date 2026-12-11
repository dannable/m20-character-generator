// Browser test for stories, chapters and scenes (STORIES-PLAN-2026-12-10,
// phase 1): from the chronicle page the Storyteller makes an arc, a story,
// a chapter and scenes (with a place, NPCs, a time, a decision point and a
// branch); starting a session picks the chapter; ending it can carry the
// chapter on; a player reads the story so far; it works on a phone.
// Usage: node tools/stories-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 31000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-stories-ui-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-stories-test' }, stdio: 'pipe' });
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
    p.save = async () => { await p.click('#modal-confirm'); await p.waitForFunction(() => document.querySelector('#modal-overlay')?.style.display === 'none'); };
    return p;
  };
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-stories-test' })).s === 200, 'the Storyteller signs in');
    await st.evaluate(() => localStorage.setItem('chapterView', 'list'));   // the outline has its own test
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    const sid = (await st.api('GET', `/api/chronicles/${c.id}`)).b.setting_id;
    const P = `/api/chronicles/${c.id}/setting`;
    await st.api('POST', `${P}/places`, { name: 'The Blue Note' });
    await st.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire' });
    await st.api('POST', `${P}/threads`, { name: 'Who set the fire?' });

    // ── Building ──
    await st.goto(`${base}/chronicles/${c.id}`); await st.waitForSelector('#btn-open-stories');
    await st.click('#btn-open-stories'); await st.waitForSelector('#story-add-arc');
    ok(st.url().endsWith(`/chronicles/${c.id}/stories`) && /Primary setting: Chicago/.test(await st.textContent('.stories-page')), 'the stories page, showing the primary setting');
    await st.click('#story-add-arc'); await st.waitForSelector('#sf-title');
    await st.fill('#sf-title', 'The Burning Year'); await st.fill('#sf-summary', 'Fire comes to Chicago.');
    await st.save(); await st.waitForSelector('[data-add-in-arc]');
    await st.click('[data-add-in-arc]'); await st.waitForSelector('#sf-title');
    ok(await st.$eval('#sf-arc', s => s.selectedOptions[0].textContent) === 'The Burning Year', 'a story added in an arc starts in it');
    await st.fill('#sf-title', 'The Day From Hell'); await st.fill('#sf-summary', 'It starts on the subway.'); await st.fill('#sf-notes', 'The Sabbat did it.');
    await st.click('#modal-confirm'); await st.waitForSelector('#chapter-add');
    ok(/Story arc: The Burning Year/.test(await st.textContent('.story-kicker')) && /in Chicago/.test(await st.textContent('.story-kicker')), 'the story page: its arc and setting');
    await st.click('#chapter-add'); await st.waitForSelector('#sf-title');
    ok(await st.inputValue('#sf-title') === 'Chapter 1', 'a new chapter is numbered');
    await st.fill('#sf-date', '1999-10-01');
    await st.click('#modal-confirm'); await st.waitForSelector('#scene-add');
    ok(st.url().includes('/chapters/'), 'the chapter page has its own address');
    await st.click('#scene-add'); await st.waitForSelector('#sf-place');
    await st.fill('#sf-title', 'Grabby dude');
    await st.selectOption('#sf-place', { label: 'The Blue Note' });
    await st.check('input[name="sf-cast"]'); await st.check('input[name="sf-thread"]');
    await st.fill('#sf-time', '21:30'); await st.fill('#sf-len', '20');
    await st.fill('#sf-summary', 'A man grabs at you on the subway.'); await st.fill('#sf-notes', 'He is a ghoul.');
    await st.save(); await st.waitForSelector('.scene-card');
    const card = await st.textContent('.scene-card');
    ok(/Grabby dude/.test(card) && /The Blue Note/.test(card) && /Lodin/.test(card) && /Who set the fire/.test(card) && /1 Oct 1999, 21:30 · 20 min/.test(card), 'a scene: where, who, which thread, when');
    await st.click('[data-scene-after]'); await st.waitForSelector('#sf-title');
    await st.fill('#sf-title', 'The Chantry House burns'); await st.fill('#sf-time', '23:00');
    await st.save(); await st.waitForFunction(() => document.querySelectorAll('.scene-card').length === 2);
    ok(/Leads to: The Chantry House burns/.test(await st.textContent('.scene-card')), '“Next scene” links on from the one before');
    await st.click('#scene-add-decision'); await st.waitForSelector('#sf-title');
    ok(await st.inputValue('#sf-kind') === 'decision', 'a decision point');
    await st.fill('#sf-title', 'Chase him?');
    await st.save(); await st.waitForFunction(() => document.querySelectorAll('.scene-card').length === 3);
    await st.click('.scene-decision [data-scene-edit]'); await st.waitForSelector('#sf-link-to');
    await st.selectOption('#sf-link-to', { label: 'The Chantry House burns' }); await st.fill('#sf-link-label', 'They let him go');
    await st.click('#sf-link-add'); await st.waitForSelector('[data-unlink]');
    await st.evaluate(() => App.closeModal());
    await st.waitForFunction(() => /Branches: The Chantry House burns/.test(document.querySelector('.scene-decision')?.textContent || ''));
    const decText = await st.textContent('.scene-decision');
    ok(/They let him go/.test(decText), 'its branch, labelled with the choice' + (/They let him go/.test(decText) ? '' : ` [${decText.replace(/\s+/g, ' ')}]`));
    await st.click('.scene-card [data-scene-played]'); await st.waitForSelector('.scene-status-played');
    ok(true, 'a scene is marked played');
    await st.shot('chapter');

    // ── Sessions play chapters ──
    await st.goto(`${base}/chronicles/${c.id}`); await st.waitForSelector('#session-chapter');
    ok(await st.waitForFunction(() => /Chapter 1 \(The Day From Hell\)/.test(document.querySelector('#session-chapter')?.selectedOptions[0]?.textContent || ''), null, { timeout: 8000 }).then(() => true, () => false), 'starting a session offers the chapter waiting');
    await st.click('#btn-start-session'); await st.waitForSelector('.session-chapter');
    ok(/Plays Chapter 1/.test(await st.textContent('.session-chapter')), 'the session screen shows the chapter it plays');
    await st.click('#session-end'); await st.waitForSelector('input[name="end-chapter"]');
    await st.check('input[name="end-chapter"][value="more"]');
    await st.click('#modal-confirm'); await st.waitForSelector('#session-chapter');
    ok(/^Carry on: Chapter 1/.test(await st.$eval('#session-chapter', s => s.selectedOptions[0].textContent)), 'carried on, it is offered again next time');
    ok(/Chapter 1/.test(await st.textContent('.session-past')), 'past sessions show their chapter');

    // ── A player ──
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/'); await pl.api('POST', '/api/auth/signup', { username: 'pat', email: 'p@example.test', password: 'pw-player-1' });
    const ch = (await pl.api('POST', '/api/characters', { name: 'Pat', character_type: 'mortal' })).b;
    const full = (await pl.api('GET', `/api/characters/${ch.id}`)).b;
    ok((await pl.api('PUT', `/api/characters/${ch.id}`, { ...full, join_code: c.join_code })).s < 300, 'a player joins');
    await pl.goto(`${base}/chronicles/${c.id}/stories`); await pl.waitForSelector('.stories-page h2');
    const read = await pl.textContent('.stories-page');
    ok(/the story so far/.test(read) && /The Burning Year/.test(read) && /The Day From Hell/.test(read) && /Grabby dude/.test(read) && /grabs at you/.test(read), 'the player reads what has been played');
    ok(!/Chantry House burns/.test(read) && !/ghoul/.test(read) && !/Sabbat/.test(read) && !/Chase him/.test(read), 'not scenes still to come, nor Storyteller notes');
    await pl.shot('so-far');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-stories-test' });
    const chapId = (await ph.api('GET', `/api/chronicles/${c.id}/stories`)).b.stories[0].chapters[0].id;
    await ph.goto(`${base}/chronicles/${c.id}/chapters/${chapId}`); await ph.waitForSelector('.scene-card');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone');
    await ph.click('.scene-card [data-scene-edit]'); await ph.waitForSelector('#sf-place');
    ok(await ph.over() <= 0, 'nor in the scene form');
    await ph.shot('chapter');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
