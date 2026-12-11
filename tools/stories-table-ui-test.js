// Browser test for stories at the table (STORIES-PLAN-2026-12-10, phase 3):
// the session screen's Chapter section lists the chapter's scenes; playing one
// brings its place and NPC into play and adds a scene marker; a decision
// point offers its branches by label; the recap is written from the scenes
// played (by button, or when ending with an empty recap); the outline shows
// the branch taken; a phone has no sideways scroll.
// Usage: node tools/stories-table-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 33000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-table-ui-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-table-test' }, stdio: 'pipe' });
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
  try {
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-table-test' });
    const c = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', new_setting: { name: 'Chicago', year: '1999' } })).b;
    const S = `/api/chronicles/${c.id}`, P = `${S}/setting`;
    const bar = (await st.api('POST', `${P}/places`, { name: 'The Blue Note' })).b;
    const lodin = (await st.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire' })).b;
    const id = x => x.id ?? x.place?.id ?? x.cast?.id;
    const story = (await st.api('POST', `${S}/stories`, { title: 'The Day From Hell' })).b.id;
    const chap = (await st.api('POST', `${S}/stories/${story}/chapters`, { title: 'Chapter 1', start_date: '1999-10-01' })).b.id;
    const add = async b => (await st.api('POST', `${S}/chapters/${chap}/scenes`, b)).b.id;
    const A = await add({ title: 'Grabby dude', at_date: '1999-10-01', at_time: '21:30', place_id: id(bar), cast_ids: [id(lodin)], public_text: 'A man grabs at you on the subway.', notes: 'He is a ghoul.' });
    const D = await add({ title: 'Chase him?', kind: 'decision', at_date: '1999-10-01', at_time: '21:50', after: A });
    const Bs = await add({ title: 'The chase', at_date: '1999-10-01', at_time: '22:00', public_text: 'Through the tunnels.' });
    const E = await add({ title: 'The Chantry burns', at_date: '1999-10-02', at_time: '01:00' });
    await st.api('POST', `${S}/chapters/${chap}/links`, { from: D, to: Bs, label: 'They chase him' });
    await st.api('POST', `${S}/chapters/${chap}/links`, { from: D, to: E, label: 'They let him go' });
    const sess = (await st.api('POST', `${S}/sessions`, { chapter_id: chap })).b;

    await st.goto(`${base}/chronicles/${c.id}/sessions/${sess.id}`); await st.waitForSelector('.session-story');
    ok((await st.$$eval('.session-track-item', b => b.map(x => x.querySelector('.session-track-t').textContent))).join('|') === 'Grabby dude|Chase him?|The chase|The Chantry burns', 'the chapter’s scenes, in the order they happen');
    ok(/Grabby dude/.test(await st.textContent('#session-scene h4')) && !!(await st.$('#session-scene [data-play]')), 'the first scene to play is shown, ready to play');
    await st.click('#session-scene [data-play]');
    await st.waitForSelector('.session-track-item.is-now');
    ok(/Now playing/.test(await st.textContent('#session-scene')), 'playing it: now playing');
    ok(/The Blue Note/.test(await st.textContent('.session-inplay')) && /Lodin/.test(await st.textContent('.session-inplay')), 'its place and NPC are in play');
    ok(await st.$$eval('.session-note-scene .session-note-title', i => i.some(x => x.value === 'Grabby dude')), 'a scene marker is in the notes');
    ok(await st.inputValue('#session-ingame-start') !== '', 'the session has an in-game date');
    // Next: the decision point, then its branches
    await st.click('#session-scene [data-play]');
    await st.waitForFunction(() => /Chase him/.test(document.querySelector('#session-scene h4')?.textContent || ''));
    const branches = await st.$$eval('#session-scene [data-play]', b => b.map(x => x.textContent.trim()));
    ok(branches.join('|') === 'They chase him → The chase|They let him go → The Chantry burns' && /What do they choose/.test(await st.textContent('#session-scene')), 'a decision point offers its branches by label');
    await st.shot('decision');
    await st.click('#session-scene [data-play][data-link]');
    await st.waitForFunction(() => /The chase/.test(document.querySelector('#session-scene h4')?.textContent || ''));
    ok(true, 'choosing a branch plays where it leads');
    // A scene picked from the track
    await st.click(`[data-track="${E}"]`);
    ok(/Play this scene/.test(await st.textContent('#session-scene')), 'any scene can be picked from the track');
    await st.click(`[data-track="${Bs}"]`);

    // The recap
    await st.click('#session-recap-scenes');
    const recap = await st.inputValue('#session-recap');
    ok(/Grabby dude: A man grabs at you on the subway\./.test(recap) && /The chase: Through the tunnels\./.test(recap) && /Chase him\?/.test(recap) && !/Chantry burns/.test(recap) && !/ghoul/.test(recap), 'the recap is written from the scenes played, players’ text only');
    await st.click('#session-recap-scenes'); await wait(200);
    ok(await st.inputValue('#session-recap') === recap, 'and not twice');
    await st.fill('#session-recap', ''); await wait(1200);
    await st.click('#session-end'); await st.waitForSelector('#end-recap-scenes');
    ok(await st.isChecked('#end-recap-scenes'), 'ending with an empty recap offers the scenes played');
    await st.click('#modal-confirm'); await st.waitForSelector('.chronicle-detail-body');
    const ended = (await st.api('GET', `${S}/sessions/${sess.id}`)).b.session;
    ok(/Grabby dude: A man grabs/.test(ended.recap), 'and writes it');

    // The outline shows the path taken
    await st.goto(`${base}/chronicles/${c.id}/chapters/${chap}`); await st.waitForSelector('#ol-edges .ol-edge');
    ok(await st.$$eval('#ol-edges .ol-edge.is-chosen', e => e.length) === 2 && await st.$$eval('#ol-labels .ol-label.is-chosen', e => e.map(x => x.textContent).join()) === 'They chase him', 'the outline marks the path taken: the link followed and the branch chosen');
    await st.shot('outline');

    // Phone
    const sess2 = (await st.api('POST', `${S}/sessions`, { chapter_id: chap })).b;
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-table-test' });
    await ph.goto(`${base}/chronicles/${c.id}/sessions/${sess2.id}`); await ph.waitForSelector('.session-story');
    ok(await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, 'no sideways scroll on a phone');
    await ph.shot('session');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
