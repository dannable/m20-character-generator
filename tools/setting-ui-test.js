// End-to-end UI test for the living setting, phase 1. Starts the real server on
// a throwaway database, signs in, and drives the setting workspace in Chromium.
// Usage: node tools/setting-ui-test.js [app dir] [screenshot dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
// Factions, Cast, Places and Relations are views of the Web tab (step 5): open it first
const goTab = async (p, t) => {
  if (['factions', 'cast', 'places', 'threads', 'relations'].includes(t) && !(await p.$(`.web-modes .setting-tab[data-tab="${t}"]`))) {
    await p.click('.setting-shell > .setting-tabs .setting-tab[data-tab="web"]'); await p.waitForSelector('.web-modes', { state: 'attached' });
  }
  await p.click(`.setting-shell .setting-tab[data-tab="${t}"]:visible`);
};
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
      // Expected: the app probes /api/auth/me before signing in (401), and the
      // test deliberately tries to move the date while a turn waits (409)
      page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 401|status of 409/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
      page.on('dialog', d => d.accept());
      const api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, b: await r.json().catch(() => ({})) };
      }, [m, u, b]);
      // On phones the advance buttons sit in the Today bar's Advance… menu
      const adv = async k => { if (await page.isVisible('#setting-adv-toggle')) await page.click('#setting-adv-toggle'); await page.click(`[data-adv="${k}"]`); };
      const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };

      await page.goto(base + '/');
      const login = await api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' });
      ok(login.s === 200, `${label}: sign in`);
      const chron = await api('POST', '/api/chronicles', { name: `Chicago by Night (${label})`, new_setting: { name: 'Chicago', year: '1999' } });
      ok(chron.s === 201 || chron.s === 200, `${label}: create chronicle`);
      const cid = chron.b.id;
      await page.goto(base + '/'); await page.waitForTimeout(700);
      await page.evaluate(id => Chronicle.showDetail(id), cid); await page.waitForTimeout(600);
      ok(!!(await page.$('#btn-open-setting')), `${label}: Open setting in the chronicle's Setting section`);
      await page.click('#btn-open-setting'); await page.waitForSelector('.setting-page');
      ok((await page.textContent('#setting-year-text')) === '1999' && (await page.textContent('#setting-name-text')) === 'Chicago', `${label}: the header shows the city and year`);
      ok(await page.$('.setting-ws.is-web #web-checklist') !== null, `${label}: a new setting opens on the Web, with the City checklist`);
      await goTab(page, 'factions');
      ok(!!(await page.$('.setting-empty')), `${label}: empty state`);
      await shot('1-empty');

      // From a sourcebook: the Camarilla, then Clan Tremere (auto-linked under it)
      for (const [q, name] of [['camarilla', 'Camarilla'], ['tremere', 'Tremere']]) /* q is both the search text and the template id */ {
        if (await page.$('.setting-editor')) { await page.click('#setting-back'); await page.waitForSelector('#btn-faction-template'); }
        await page.click('#btn-faction-template'); await page.waitForSelector('.wizard-pane:not([hidden]) .wizard-card');
        await page.fill('#tpl-q', q); await page.waitForTimeout(150);
        await page.click(`.wizard-card[data-tid="${q}"]`);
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
      // A rules term opens its encyclopedia entry beside the editor, which keeps its edits
      await page.click('.setting-trackrow [data-codex="rule:exposure"]');
      await page.waitForFunction(() => /Exposure/.test(document.querySelector('.codex-panel .codex-entry-title')?.textContent || ''));
      ok(/Masquerade/.test(await page.textContent('#codex-panel-body')), `${label}: Exposure opens its rules entry`);
      await shot('3b-rule-entry');
      await page.click('#codex-panel-close');
      ok(!!(await page.$('.setting-editor')), `${label}: the editor is still open`);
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
      await goTab(page, 'factions');
      await page.click(`.setting-faction-row[data-fid="${cam.id}"]`); await page.waitForSelector('#sf-leader');
      const lodin = (await api('GET', `/api/chronicles/${cid}/setting`)).b.cast.find(k => k.name === 'Lodin');
      ok(lodin && lodin.faction_id === cam.id, `${label}: cast member created in the faction`);
      await page.selectOption('#sf-leader', String(lodin.id));
      await page.click('#sf-save'); await page.waitForTimeout(500);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.factions.find(f => f.id === cam.id).leader_cast_id === lodin.id, `${label}: leader saved`);

      // Cast tab
      await goTab(page, 'cast'); await page.waitForSelector('.setting-cast-row');
      ok((await page.$$('.setting-cast-row')).length === 1, `${label}: cast tab lists the Prince`);
      await shot('5-cast');

      // Relations: set Camarilla <-> Tremere to +2 via the matrix
      // (on phones, the "seen from" list in place of the matrix)
      await goTab(page, 'relations'); await page.waitForSelector('.setting-mx-cell', { state: 'attached' });
      if (label === 'mobile') {
        ok(!(await page.isVisible('.setting-mx')), `${label}: no matrix on a phone`);
        await page.selectOption('#rel-seen [data-relv]', '2'); await page.waitForTimeout(400);
        await page.fill('#rel-seen [data-reln]', 'The Tremere are the Prince\'s favourites.'); await page.dispatchEvent('#rel-seen [data-reln]', 'change'); await page.waitForTimeout(500);
      } else {
        await page.click('.setting-mx-cell'); await page.waitForSelector('#sr-value');
        await page.selectOption('#sr-value', '2'); await page.fill('#sr-note', 'The Tremere are the Prince\'s favourites.');
        await page.click('#modal-confirm'); await page.waitForTimeout(500);
      }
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
      // (Since phase 3 an advance is a turn to review; with no goals it is empty)
      await adv('d7'); await page.waitForSelector('#turn-commit');
      await page.click('#turn-commit'); await page.waitForTimeout(500);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.calendar.now === '1999-10-19', `${label}: +1 week advances today`);
      await page.click('.setting-tab[data-tab="calendar"]'); await page.waitForSelector('.setting-today-date');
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
      ok((await page.textContent('#chronicle-setting-section .setting-card-date')).includes('1999'), `${label}: the chronicle's Setting section shows the in-game date`);
      await page.click('#btn-open-setting'); await page.waitForSelector('.setting-page');
      await page.click('.setting-tab[data-tab="calendar"]'); await page.waitForSelector('.setting-cal-grid');
      ok(!!(await page.$('.setting-cal-day[data-day="1999-10-19"] .chip-session, .setting-cal-day[data-day="1999-10-19"] .setting-cal-dots')), `${label}: the session appears on the calendar`);
      await shot('9-calendar-with-session');

      // ── Goals and turns (phase 3) ── today is 1999-10-19
      await page.click('.setting-tab[data-tab="goals"]'); await page.waitForSelector('#btn-goal-new');
      await page.click('#btn-goal-new'); await page.waitForSelector('#sg-title');
      await page.selectOption('#sg-faction', String(trem.id)); await page.waitForSelector('#sg-idea');
      await page.selectOption('#sg-idea', '0'); await page.waitForTimeout(150);
      ok((await page.inputValue('#sg-title')).length > 0, `${label}: a sourcebook idea fills the goal`);
      ok(/dice/.test(await page.textContent('#sg-pool')), `${label}: live pool preview`);
      await page.fill('#sg-title', 'Secure the Primogen seat');
      await page.selectOption('#sg-scope', 'significant'); await page.waitForTimeout(100);
      await page.selectOption('#sg-asset', 'mystique'); await page.selectOption('#sg-method', 'ritual');
      await page.fill('#sg-deadline', '1999-12-31');
      await page.fill('#sg-target', '40'); await page.dispatchEvent('#sg-target', 'change');   // big enough that all four rolls stay live
      await shot('10-goal-editor');
      await page.click('#sg-save'); await page.waitForSelector('.setting-goal-card');
      let goals = (await api('GET', `/api/chronicles/${cid}/setting`)).b.goals;
      ok(goals.length === 1 && goals[0].next_roll === '1999-10-26' && goals[0].target === 40 && goals[0].faction_id === trem.id, `${label}: goal saved, first roll a week out`);
      ok(!!(await page.$('.setting-goal-card .setting-bar')), `${label}: a 40-success goal shows a progress bar (clocks stop at 12)`);
      await shot('11-goals');

      // Advance a month: a draft turn with four weekly rolls
      await adv('m1'); await page.waitForSelector('.setting-turn');
      let entries = await page.$$('.setting-entry');
      ok(entries.length === 4, `${label}: advancing a month drafts four rolls (${entries.length})`);
      ok((await page.$$('.setting-entry .setting-dice i')).length > 0, `${label}: dice are shown`);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.calendar.now === '1999-10-19', `${label}: nothing changes until commit`);
      const keys = await page.$$eval('[data-act="reroll"]', bs => bs.map(b => b.dataset.k));
      // Set the first result, re-roll the second, leave out the third, spend Stability on the fourth
      await page.fill(`[data-act="ov-succ"][data-k="${keys[0]}"]`, '3'); await page.dispatchEvent(`[data-act="ov-succ"][data-k="${keys[0]}"]`, 'change'); await page.waitForTimeout(400);
      ok(/0 → 3/.test(await page.textContent('.setting-entry')), `${label}: overriding a result updates its progress`);
      await page.click(`[data-act="reroll"][data-k="${keys[1]}"]`); await page.waitForTimeout(400);
      await page.uncheck(`[data-act="included"][data-k="${keys[2]}"]`); await page.waitForTimeout(400);
      ok((await page.$$('.setting-entry.excluded')).length === 1, `${label}: a roll can be left out`);
      await page.check(`[data-act="spend"][data-k="${keys[3]}"]`); await page.waitForTimeout(400);
      ok(/Stability spent/.test(await page.textContent('.setting-turn')), `${label}: Stability can be spent on a roll`);
      ok((await page.inputValue('#turn-report')).length > 0, `${label}: a report is suggested`);
      await page.fill('#turn-report', 'The Tremere lean on the Prince.');
      await shot('12-turn-review');
      // While the draft waits, the date cannot move and the today bar points at it
      ok(!!(await page.$('.setting-today [data-review-turn]')), `${label}: today bar points at the waiting turn`);
      ok((await api('PUT', `/api/chronicles/${cid}/setting/calendar`, { now: '1999-10-25' })).s === 409, `${label}: the date is locked while a turn waits`);
      const expected = (await api('GET', `/api/chronicles/${cid}/setting/turns/${(await api('GET', `/api/chronicles/${cid}/setting`)).b.turns[0].id}`)).b.summary.goals[0];
      await page.click('#turn-commit'); await page.waitForTimeout(600);
      let d2 = (await api('GET', `/api/chronicles/${cid}/setting`)).b;
      ok(d2.calendar.now === '1999-11-19', `${label}: commit moves the date a month`);
      ok(expected && d2.goals[0].progress === expected.to, `${label}: committed progress matches the review (${expected && expected.to})`);
      ok(d2.turns[0].status === 'committed' && d2.turns[0].report === 'The Tremere lean on the Prince.', `${label}: report saved with the turn`);
      ok(!!(await page.$('#turn-undo')), `${label}: the latest turn offers undo`);
      await shot('13-turn-committed');
      await page.click('#turn-undo'); await page.waitForSelector('#modal-confirm'); await page.click('#modal-confirm'); await page.waitForTimeout(600);
      d2 = (await api('GET', `/api/chronicles/${cid}/setting`)).b;
      ok(d2.calendar.now === '1999-10-19' && d2.goals[0].progress === 0 && d2.goals[0].next_roll === '1999-10-26', `${label}: undo restores the date and the goal`);
      // A draft can be discarded
      await adv('d7'); await page.waitForSelector('#turn-discard');
      await page.click('#turn-discard'); await page.waitForSelector('#modal-confirm'); await page.click('#modal-confirm'); await page.waitForTimeout(500);
      ok(!(await api('GET', `/api/chronicles/${cid}/setting`)).b.turns.some(t => t.status === 'draft'), `${label}: discard a draft`);
      // The deadline shows on the calendar
      await page.click('.setting-tab[data-tab="calendar"]'); await page.waitForSelector('.setting-cal-grid');
      for (let i = 0; i < 2; i++) { await page.click('#cal-next'); await page.waitForTimeout(100); }
      ok((await page.getAttribute('.setting-cal-day[data-day="1999-12-31"]', 'aria-label')).includes('item'), `${label}: the goal deadline is on the calendar`);
      await page.click('.setting-cal-day[data-day="1999-12-31"]'); await page.waitForTimeout(100);
      await page.click('.setting-cal-item[data-gid]'); await page.waitForSelector('#sg-title');
      ok((await page.inputValue('#sg-title')) === 'Secure the Primogen seat', `${label}: clicking the deadline opens the goal`);
      await page.click('#sg-cancel'); await page.waitForTimeout(150);

      // ── Consequence tables (phase 4) ── today is 1999-10-19 again
      await page.click('.setting-tab[data-tab="tables"]'); await page.waitForSelector('.setting-tables');
      ok((await page.$$('.setting-table-entry')).length > 80 && !(await page.$('details.setting-table-group[open]')), `${label}: the default tables are listed, collapsed`);
      await page.click('details.setting-table-group[data-table="schism"] > summary'); await page.waitForTimeout(100);
      ok(!!(await page.$('details.setting-table-group[data-table="schism"][open]')), `${label}: a table opens`);
      await page.selectOption('#tb-f-table', 'exposure'); await page.waitForTimeout(150);
      await page.selectOption('#tb-f-line', 'vampire'); await page.waitForTimeout(150);
      const vexp = await page.$$eval('.setting-table-entry', els => els.length);
      ok(vexp >= 6 && vexp < 20, `${label}: filter by table and line (${vexp})`);
      const firstDefault = await page.getAttribute('[data-default]', 'data-default');
      await page.uncheck(`[data-default="${firstDefault}"]`); await page.waitForTimeout(400);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.tables.options.disabled.includes(firstDefault), `${label}: a default entry can be taken out of play`);
      ok(!!(await page.$(`.setting-table-entry.disabled[data-eid="${firstDefault}"]`)), `${label}: switched-off entries are dimmed`);
      await page.selectOption('#tb-f-table', ''); await page.waitForTimeout(150);
      await page.selectOption('#tb-f-line', ''); await page.waitForTimeout(150);
      await page.selectOption('#tb-compl', 'always'); await page.waitForTimeout(400);
      ok((await api('GET', `/api/chronicles/${cid}/setting`)).b.tables.options.complications === 'always', `${label}: complication frequency saved`);
      await page.click('#tb-new'); await page.waitForSelector('#te-text');
      await page.selectOption('#te-table', 'botch');
      await page.fill('#te-text', 'Word of {self}’s blunder reaches the Harpies.');
      await page.check('.te-method[value="ritual"]');
      await page.click('#te-add-effect'); await page.click('#te-add-effect');
      let rows = await page.$$('#te-effects .setting-effect-row');
      await (await rows[0].$('[data-f="type"]')).selectOption('standing'); await page.waitForTimeout(100);
      rows = await page.$$('#te-effects .setting-effect-row');
      await (await rows[0].$('[data-f="n"]')).fill('-1');
      await (await rows[1].$('[data-f="type"]')).selectOption('event'); await page.waitForTimeout(100);
      rows = await page.$$('#te-effects .setting-effect-row');
      ok(!!(await rows[1].$('[data-f="days"]')) && !!(await rows[1].$('[data-f="title"]')), `${label}: changing an effect’s type changes its fields`);
      await (await rows[1].$('[data-f="days"]')).fill('2');
      await (await rows[1].$('[data-f="title"]')).fill('Fallout for {self}');
      await shot('14-table-entry');
      await page.click('#modal-confirm'); await page.waitForTimeout(600);
      const custom = (await api('GET', `/api/chronicles/${cid}/setting`)).b.tables.custom;
      ok(custom.length === 1 && custom[0].effects.map(e => e.type).join() === 'standing,event' && custom[0].methods.join() === 'ritual', `${label}: a custom entry is saved with its effects`);
      ok(!!(await page.$(`.setting-table-entry[data-eid="c:${custom[0].id}"]`)), `${label}: the new entry is listed`);
      await shot('15-tables');

      // A botch in review: draw, choose, ignore, write your own
      await page.click('.setting-tab[data-tab="goals"]'); await page.waitForSelector('#btn-goal-new');
      await adv('d7'); await page.waitForSelector('.setting-turn');
      await page.check('[data-act="ov-botch"]'); await page.waitForSelector('.setting-consequence.table-botch');
      ok(/Botch/.test(await page.textContent('.setting-consequence')), `${label}: a botch draws a consequence`);
      await page.click('[data-act="draw-choose"]'); await page.waitForSelector('.setting-choose-item');
      await page.click(`.setting-choose-item[data-eid="c:${custom[0].id}"]`); await page.waitForTimeout(500);
      let cq = await page.textContent('.setting-consequence');
      ok(/blunder reaches the Harpies/.test(cq) && /Chosen by the Storyteller/.test(cq), `${label}: choose another entry`);
      ok(/Standing with the players/.test(await page.textContent('.setting-summary')) && /On the calendar/.test(await page.textContent('.setting-summary')), `${label}: the summary shows what the consequence changes`);
      await page.check('[data-act="draw-off"]'); await page.waitForTimeout(400);
      ok(!!(await page.$('.setting-consequence.off')), `${label}: a consequence can be ignored`);
      await page.uncheck('[data-act="draw-off"]'); await page.waitForTimeout(400);
      await page.click('[data-act="draw-write"]'); await page.waitForSelector('#cq-text');
      await page.fill('#cq-text', 'The Regent is furious.'); await page.click('#modal-confirm'); await page.waitForTimeout(500);
      cq = await page.textContent('.setting-consequence');
      ok(/The Regent is furious/.test(cq) && /Written by the Storyteller/.test(cq), `${label}: write your own`);
      await page.click('[data-act="draw-choose"]'); await page.waitForSelector('.setting-choose-item');
      await page.click(`.setting-choose-item[data-eid="c:${custom[0].id}"]`); await page.waitForTimeout(500);
      await shot('16-consequence');
      ok(/Botch: Word of/.test(await page.inputValue('#turn-report')), `${label}: the suggested report includes the consequence`);
      await page.click('#turn-commit'); await page.waitForTimeout(700);
      const d4 = (await api('GET', `/api/chronicles/${cid}/setting`)).b;
      ok(d4.factions.find(f => f.id === trem.id).pc_standing === -1 && d4.events.some(e => /^Fallout for/.test(e.title) && e.date === '1999-10-28'), `${label}: commit applies the consequence`);

      // No horizontal page scroll (the matrix scrolls inside its own box)
      for (const tab of ['factions', 'goals', 'cast', 'relations', 'calendar', 'turns', 'journal', 'players', 'tables', 'reference']) {
        await goTab(page, tab); await page.waitForTimeout(150);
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
