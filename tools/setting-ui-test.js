// End-to-end UI test for the living setting, phase 1. Starts the real server on
// a throwaway database, signs in, and drives the setting workspace in Chromium.
// Usage: node tools/setting-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 18000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const page = await browser.newPage({ viewport });
      page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
      // The app probes /api/auth/me before signing in; that 401 is expected
      page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 401/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
      page.on('dialog', d => d.accept());
      const api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, b: await r.json().catch(() => ({})) };
      }, [m, u, b]);
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };

      await page.goto(base + '/');
      const login = await api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      ok(login.s === 200, `${label}: sign in`);
      const chron = await api('POST', '/api/chronicles', { name: `Chicago by Night (${label})`, year: '1999', setting: 'Chicago' });
      ok(chron.s === 201 || chron.s === 200, `${label}: create chronicle`);
      const cid = chron.b.id;
      await page.goto(base + '/'); await page.waitForTimeout(700);
      await page.evaluate(id => Chronicle.showDetail(id), cid); await page.waitForTimeout(600);
      ok(!!(await page.$('#btn-open-setting')), `${label}: setting card on the chronicle page`);
      await page.click('#btn-open-setting'); await page.waitForSelector('.setting-page');
      ok((await page.textContent('.setting-era')).includes('1999'), `${label}: era shows the chronicle year`);
      ok(!!(await page.$('.setting-empty')), `${label}: empty state`);
      await shot('1-empty');

      // From a sourcebook: the Camarilla, then Clan Tremere (auto-linked under it)
      for (const [q, name] of [['camarilla', 'Camarilla'], ['tremere', 'Tremere']]) /* q is both the search text and the template id */ {
        if (await page.$('.setting-editor')) { await page.click('#setting-back'); await page.waitForSelector('#btn-faction-template'); }
        await page.click('#btn-faction-template'); await page.waitForSelector('.setting-tpl-row');
        await page.fill('#tpl-q', q); await page.waitForTimeout(150);
        await page.click(`.setting-tpl-row[data-tid="${q}"]`);
        await page.waitForSelector('#tpl-preview .setting-ref');
        if (name === 'Camarilla') await shot('2-template-picker');
        await page.click('#modal-confirm'); await page.waitForSelector('.setting-editor');
      }
      const d1 = (await api('GET', `/api/chronicles/${cid}/setting`)).b;
      const cam = d1.factions.find(f => f.template_id === 'camarilla'), trem = d1.factions.find(f => f.template_id === 'tremere');
      ok(cam && trem, `${label}: two factions created from templates`);
      ok(trem && cam && trem.parent_id === cam.id, `${label}: Tremere auto-linked under the Camarilla`);
      ok(!!(await page.$('.setting-editor-side .setting-ref')), `${label}: editor shows the sourcebook reference`);
      await shot('3-editor');

      // Edit the Tremere: raise Might (template 2) to 4, read the Asset doc, save
      await page.click('.setting-dots[data-name="assets.might"] .dot[data-v="4"]');
      await page.click('.setting-trait-label[data-doc="assets:mystique"]');
      ok(!(await page.$eval('#sf-doc', e => e.hidden)), `${label}: Asset documentation opens`);
      await page.fill('#sf-notes', 'The regent is hiding something.');
      await page.click('#sf-save'); await page.waitForTimeout(500);
      const t2 = (await api('GET', `/api/chronicles/${cid}/setting`)).b.factions.find(f => f.id === trem.id);
      ok(t2.assets.might === 4 && t2.notes.includes('regent'), `${label}: editor save persists dots and notes`);

      // Cast: add the Prince from the Camarilla's editor, then make them leader
      await page.click('#setting-back'); await page.waitForSelector('.setting-faction-row');
      ok((await page.$$('.setting-faction-row')).length === 2, `${label}: list shows both factions`);
      await shot('4-faction-list');
      await page.click(`.setting-faction-row[data-fid="${cam.id}"]`); await page.waitForSelector('#sf-add-cast');
      await page.click('#sf-add-cast'); await page.waitForSelector('#sk-name');
      const roleOpts = await page.$$eval('#sk-roles option', os => os.map(o => o.value));
      ok(roleOpts.some(r => /Prince/i.test(r)), `${label}: role suggestions come from the template (${roleOpts.length})`);
      await page.fill('#sk-name', 'Lodin'); await page.fill('#sk-role', 'Prince');
      await page.click('#modal-confirm'); await page.waitForTimeout(500);
      await page.click('.setting-tab[data-tab="factions"]');
      await page.click(`.setting-faction-row[data-fid="${cam.id}"]`); await page.waitForSelector('#sf-leader');
      const lodin = (await api('GET', `/api/chronicles/${cid}/setting`)).b.cast.find(k => k.name === 'Lodin');
      ok(lodin && lodin.faction_id === cam.id, `${label}: cast member created in the faction`);
      await page.selectOption('#sf-leader', String(lodin.id));
      await page.click('#sf-save'); await page.waitForTimeout(500);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.factions.find(f => f.id === cam.id).leader_cast_id === lodin.id, `${label}: leader saved`);

      // Cast tab
      await page.click('.setting-tab[data-tab="cast"]'); await page.waitForSelector('.setting-cast-row');
      ok((await page.$$('.setting-cast-row')).length === 1, `${label}: cast tab lists the Prince`);
      await shot('5-cast');

      // Relations: set Camarilla <-> Tremere to +2 via the matrix
      await page.click('.setting-tab[data-tab="relations"]'); await page.waitForSelector('.setting-mx-cell');
      await page.click('.setting-mx-cell'); await page.waitForSelector('#sr-value');
      await page.selectOption('#sr-value', '2'); await page.fill('#sr-note', 'The Tremere are the Prince\'s favourites.');
      await page.click('#modal-confirm'); await page.waitForTimeout(500);
      const rels = (await api('GET', `/api/chronicles/${cid}/setting`)).b.relations;
      ok(rels.length === 1 && rels[0].value === 2, `${label}: relation saved from the matrix`);
      ok(!!(await page.$('.setting-rel-row')), `${label}: notable relations list`);
      await shot('6-relations');

      // Reference tab
      await page.click('.setting-tab[data-tab="reference"]');
      ok((await page.$$('.setting-reference .setting-doc')).length === 11, `${label}: reference documents 5 Assets and 6 Methods`);
      await shot('7-reference');

      // ── Calendar (phase 2) ──
      await page.click('.setting-tab[data-tab="calendar"]'); await page.waitForSelector('.setting-cal-grid');
      ok(!!(await page.$('.setting-today-unset')), `${label}: calendar starts unset`);
      await page.click('#cal-set-today'); await page.waitForSelector('#cal-today-input');
      ok((await page.inputValue('#cal-today-input')) === '1999-01-01', `${label}: date dialog defaults to the chronicle year`);
      await page.fill('#cal-today-input', '1999-10-12'); await page.click('#modal-confirm'); await page.waitForSelector('.setting-today-date');
      let cal = (await api('GET', `/api/chronicles/${cid}/setting`)).b.calendar;
      ok(cal.now === '1999-10-12' && cal.start === '1999-10-12', `${label}: today set (and the start with it)`);
      ok((await page.textContent('.setting-cal-title')).includes('1999'), `${label}: grid jumps to October 1999`);
      await page.click('#cal-settings'); await page.waitForSelector('.cal-pack');
      for (const pk of ['garou', 'kindred']) await page.check(`.cal-pack[value="${pk}"]`);
      await page.selectOption('#cal-offset', '-6'); await page.click('#modal-confirm'); await page.waitForTimeout(400);
      cal = (await api('GET', `/api/chronicles/${cid}/setting`)).b.calendar;
      ok(cal.rules.packs.includes('garou') && cal.rules.utc_offset === -6, `${label}: calendar settings saved`);
      ok((await page.getAttribute('.setting-cal-day[data-day="1999-10-05"]', 'aria-label')).includes('item'), `${label}: Ventrue Board shows on the first Tuesday`);
      await page.click('.setting-cal-day[data-day="1999-10-24"]'); await page.waitForTimeout(150);
      const panel = await page.textContent('#cal-day-panel');
      ok(/Full moon/.test(panel) && /Ahroun/.test(panel) && /Sept moot/.test(panel), `${label}: full-moon day shows the moon, auspice and moot`);
      await shot('8-calendar');
      // A monthly event from the day panel
      await page.click('#cal-day-add'); await page.waitForSelector('#se-title');
      ok((await page.inputValue('#se-date')) === '1999-10-24', `${label}: new event takes the selected day`);
      await page.fill('#se-title', 'Elysium at the Lyric'); await page.selectOption('#se-repeat', 'monthly');
      await page.selectOption('#se-faction', String(cam.id)); await page.click('#modal-confirm'); await page.waitForTimeout(500);
      const evs = (await api('GET', `/api/chronicles/${cid}/setting`)).b.events;
      ok(evs.length === 1 && evs[0].repeat === 'monthly' && evs[0].faction_id === cam.id, `${label}: repeating event saved`);
      await page.click('#cal-next'); await page.waitForTimeout(150);
      ok((await page.getAttribute('.setting-cal-day[data-day="1999-11-24"]', 'aria-label')).includes('item'), `${label}: the event repeats next month`);
      ok(/Elysium/.test(await page.textContent('.setting-cal-side')), `${label}: agenda lists the event`);
      await page.click('#cal-goto-today'); await page.waitForTimeout(150);
      // Advance a week
      await page.click('[data-adv="d7"]'); await page.waitForTimeout(400);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.calendar.now === '1999-10-19', `${label}: +1 week advances today`);
      ok((await page.textContent('.setting-today-date')).includes('19'), `${label}: today bar updates`);
      // A session opens on the in-game date and shows it
      const sess = await api('POST', `/api/chronicles/${cid}/sessions`, { title: 'Night one' });
      ok(sess.b.ingame_start === '1999-10-19', `${label}: session opens on the in-game date`);
      await page.evaluate(([id, sid]) => SessionUI.open({ id, name: 'x', is_active: 1 }, sid), [cid, sess.b.id]);
      await page.waitForSelector('#session-ingame-start');
      ok((await page.inputValue('#session-ingame-start')) === '1999-10-19', `${label}: session screen shows its in-game date`);
      await page.fill('#session-ingame-end', '1999-10-20'); await page.dispatchEvent('#session-ingame-end', 'change'); await page.waitForTimeout(400);
      ok((await api('GET', `/api/chronicles/${cid}/sessions/${sess.b.id}`)).b.session.ingame_end === '1999-10-20', `${label}: session end date saved`);
      await api('POST', `/api/chronicles/${cid}/sessions/${sess.b.id}/end`, {});
      await page.evaluate(id => Chronicle.showDetail(id), cid); await page.waitForSelector('#btn-open-setting');
      ok((await page.textContent('.setting-card')).includes('1999'), `${label}: chronicle card shows the in-game date`);
      await page.click('#btn-open-setting'); await page.waitForSelector('.setting-page');
      await page.click('.setting-tab[data-tab="calendar"]'); await page.waitForSelector('.setting-cal-grid');
      ok(!!(await page.$('.setting-cal-day[data-day="1999-10-19"] .chip-session, .setting-cal-day[data-day="1999-10-19"] .setting-cal-dots')), `${label}: the session appears on the calendar`);
      await shot('9-calendar-with-session');

      // No horizontal page scroll (the matrix scrolls inside its own box)
      for (const tab of ['factions', 'cast', 'relations', 'calendar', 'reference']) {
        await page.click(`.setting-tab[data-tab="${tab}"]`); await page.waitForTimeout(150);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        ok(over <= 1, `${label}: no horizontal page scroll on ${tab} (${over}px)`);
      }
      await page.close();
    }
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
