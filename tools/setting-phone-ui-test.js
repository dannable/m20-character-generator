// End-to-end test for the living setting workspace on phones (UX pass, 5A):
// the compact header (city and year with ✎, one-line Today bar with an
// Advance… menu), the "seen from" relations list in place of the matrix, the
// editors' sticky action bar, and the sourcebook card picker's defaults.
// Starts the real server on a throwaway database and drives it in Chromium.
// Usage: node tools/setting-phone-ui-test.js [app dir]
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
const PORT = 20000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-phone-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-phone-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-phone-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label) => {
    const ctx = await browser.newContext({ viewport });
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
  try {
    const ph = await page({ width: 390, height: 844 }, 'phone');
    await ph.goto(base + '/');
    ok((await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-phone-test' })).s === 200, 'ST signs in');

    // A setting with four factions in two game lines, a date and one relation
    const s = (await ph.api('POST', '/api/living-settings', { name: 'Chicago', year: '1999' })).b;
    ok(!!s.id, 'create a setting');
    const S = `/api/living-settings/${s.id}/setting`;
    await ph.goto(base + '/'); await ph.waitForTimeout(600);
    await ph.evaluate(() => SettingData.loadTemplates());
    const fromTpl = id => ph.evaluate(([id, S]) => {
      const t = SettingData.template(id);
      return fetch(S + '/factions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: t.name, line: t.line, kind: t.kind, template_id: t.id, tier: t.tier_range[0], assets: t.assets, methods: t.methods, description: t.summary }) }).then(r => r.json());
    }, [id, S]);
    const cam = await fromTpl('camarilla'), sab = await fromTpl('sabbat'), con = await fromTpl('council-of-nine'), tech = await fromTpl('technocratic-union');
    ok([cam, sab, con, tech].every(f => f.id), 'four sourcebook factions');
    await ph.api('PUT', `${S}/relations`, { a: cam.id, b: sab.id, value: -3, note: 'The Jyhad.' });
    ok((await ph.api('PUT', `${S}/calendar`, { now: '1999-10-12' })).s === 200, 'set the date');

    // ── Header ──
    await ph.evaluate(id => SettingUI.open(id, 'factions'), s.id); await ph.waitForSelector('.setting-faction-row');
    const top = await ph.evaluate(() => Math.round(document.querySelector('.setting-main').getBoundingClientRect().top + scrollY));
    // (284: the sans labels of 2026-12-14 sit a pixel taller than Cinzel did)
    ok(top <= 284, `phone: content starts near the top (${top}px)`);
    ok(/Home/.test(await ph.textContent('#setting-back')), 'phone: back says Home when not opened from a chronicle');
    ok(!(await ph.$('#setting-name')) && (await ph.textContent('#setting-name-text')) === 'Chicago', 'phone: the city is text, not an input');

    // City ✎: edit inline, Enter saves
    await ph.click('#setting-title-edit'); await ph.waitForSelector('#setting-name');
    await ph.fill('#setting-name', 'Chicago by Night'); await ph.press('#setting-name', 'Enter');
    await ph.waitForSelector('#setting-name-text'); await ph.waitForTimeout(300);
    ok((await ph.api('GET', `/api/living-settings/${s.id}`)).b.name === 'Chicago by Night', 'phone: ✎ edits and saves the city');
    ok((await ph.textContent('#setting-name-text')) === 'Chicago by Night', 'phone: the header shows the new name');
    await ph.click('#setting-title-edit'); await ph.waitForSelector('#setting-year');
    await ph.fill('#setting-year', '2000'); await ph.click('#setting-title-done'); await ph.waitForSelector('#setting-year-text');
    ok((await ph.api('GET', `/api/living-settings/${s.id}`)).b.year === '2000' && (await ph.textContent('#setting-year-text')) === '2000', 'phone: ✎ edits the year, Done closes');

    // Today bar: one line, Advance… menu
    const bar = await ph.$eval('.setting-today', el => el.getBoundingClientRect().height);
    ok(bar <= 60, `phone: the Today bar is one line (${Math.round(bar)}px)`);
    ok(!(await ph.isVisible('[data-adv="d1"]')), 'phone: the advance buttons start folded away');
    await ph.click('#setting-adv-toggle');
    ok(await ph.getAttribute('#setting-adv-toggle', 'aria-expanded') === 'true' && await ph.isVisible('[data-adv="d7"]') && await ph.isVisible('#cal-set-today'), 'phone: Advance… opens the menu');
    await ph.keyboard.press('Escape');
    ok(!(await ph.isVisible('[data-adv="d7"]')), 'phone: Escape closes it');
    await ph.click('#setting-adv-toggle'); await ph.click('[data-adv="d1"]'); await ph.waitForSelector('#turn-commit');
    ok(!!(await ph.$('.setting-today [data-review-turn]')) && await ph.isVisible('.setting-today [data-review-turn]'), 'phone: a waiting turn shows Review turn in the bar');
    await ph.click('#turn-commit'); await ph.waitForTimeout(600);
    ok((await ph.api('GET', S)).b.calendar.now === '1999-10-13', 'phone: +1 day from the menu advances the date');
    await ph.click('#setting-adv-toggle'); await ph.click('#cal-set-today'); await ph.waitForSelector('#cal-today-input');
    ok(true, 'phone: Set date… opens the date dialog'); await ph.evaluate(() => App.closeModal());

    // ── Relations: the "seen from" list ──
    await goTab(ph, 'relations'); await ph.waitForSelector('#rel-seen');
    ok(!(await ph.isVisible('.setting-mx')) && await ph.isVisible('#rel-seen'), 'phone: the list replaces the matrix');
    const focus0 = +(await ph.inputValue('#rel-focus'));
    ok((await ph.$$('#rel-seen .wizard-rel')).length === 3, 'phone: every other faction is listed');
    ok(await ph.over() <= 1, 'phone: relations do not scroll sideways');
    const target = [cam, sab, con, tech].find(f => f.id !== focus0 && f.id !== (focus0 === cam.id ? sab.id : cam.id));
    await ph.click(`#rel-seen [data-goto="${target.id}"]`); await ph.waitForTimeout(150);
    ok(+(await ph.inputValue('#rel-focus')) === target.id, 'phone: tapping a name switches the view to it');
    const other = (await ph.getAttribute('#rel-seen .wizard-rel:last-child', 'data-other'));
    await ph.selectOption(`#rel-seen .wizard-rel[data-other="${other}"] [data-relv]`, '2'); await ph.waitForTimeout(500);
    let rels = (await ph.api('GET', S)).b.relations;
    const key = [target.id, +other].sort((a, b) => a - b);
    ok(rels.some(r => r.faction_a === key[0] && r.faction_b === key[1] && r.value === 2), 'phone: a score set in the list is saved');
    await ph.fill(`#rel-seen .wizard-rel[data-other="${other}"] [data-reln]`, 'Old allies.');
    await ph.press(`#rel-seen .wizard-rel[data-other="${other}"] [data-reln]`, 'Tab'); await ph.waitForTimeout(500);
    rels = (await ph.api('GET', S)).b.relations;
    ok(rels.some(r => r.faction_a === key[0] && r.faction_b === key[1] && r.note === 'Old allies.' && r.value === 2), 'phone: the note is saved with the score');
    ok(/Old allies/.test(await ph.textContent('#rel-notable')), 'phone: the notable list follows');

    // ── Editors: sticky Save / Cancel / Delete ──
    await goTab(ph, 'factions'); await ph.click(`.setting-faction-row[data-fid="${cam.id}"]`); await ph.waitForSelector('#sf-save');
    const pos = await ph.$eval('.setting-editor-bar', el => getComputedStyle(el).position);
    ok(pos === 'sticky', 'phone: the editor bar is sticky');
    const inView = async () => ph.$eval('.setting-editor-bar', el => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0; });
    ok(await inView(), 'phone: the bar is on screen at the top of the editor');
    await ph.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2)); await ph.waitForTimeout(100);
    ok(await inView(), 'phone: …and halfway down');
    const btns = await ph.$$eval('.setting-editor-bar > button', bs => bs.map(b => b.id + ':' + b.className));
    ok(btns.length === 3 && /sf-save/.test(btns[0]) && /sf-cancel/.test(btns[1]) && /sf-delete:.*btn-danger/.test(btns[2]), `phone: Save, Cancel, then Delete in red (${btns.join(', ')})`);
    ok(await ph.$eval('.setting-ref-details', d => !d.open), 'phone: the sourcebook reference is folded away');
    ok(await ph.over() <= 1, 'phone: the editor does not scroll sideways');
    await ph.click('#sf-cancel'); await ph.waitForSelector('.setting-faction-row');

    // Cast modal: Delete sits in the footer, and leaves with the modal
    const k = (await ph.api('POST', `${S}/cast`, { name: 'Prince Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince' })).b;
    await ph.evaluate(id => SettingUI._reload().then(() => SettingUI._editCast(id)), k.id); await ph.waitForSelector('#sk-name');
    ok(await ph.$eval('#sk-delete', b => !!b.closest('.modal-footer') && b.classList.contains('btn-danger')), 'phone: the cast modal has Delete in its footer');
    await ph.evaluate(() => App.closeModal()); await ph.waitForTimeout(50);
    ok(!(await ph.$('.modal-footer .setting-modal-delete')), 'phone: Delete leaves with the modal');

    // ── Sourcebook picker: tabs for the lines in play ──
    const chips = await ph.$$eval('.setting-chip[data-line]', bs => bs.map(b => b.dataset.line));
    ok(chips.join() === ',mage,vampire', `phone: only lines with factions get a filter chip (${chips.join()})`);
    await ph.click('#btn-faction-template'); await ph.waitForSelector('.wizard-pane:not([hidden]) .wizard-card');
    const tabs = await ph.$$eval('[data-tline]', bs => bs.map(b => b.dataset.tline + (b.classList.contains('active') ? '*' : '')));
    ok(tabs.join() === 'mage*,vampire', `phone: the picker opens on the lines in play (${tabs.join()})`);
    ok(await ph.$eval('.wizard-card[data-tid="council-of-nine"]', c => /in the city/.test(c.textContent)), 'phone: factions already in the city are marked');
    await ph.click('#tpl-more'); await ph.waitForTimeout(100);
    ok((await ph.$$('[data-tline]')).length > 2, 'phone: More lines… shows the rest');
    await ph.fill('#tpl-q', 'tremere'); await ph.waitForTimeout(150);
    await ph.click('.wizard-card[data-tid="tremere"]'); await ph.waitForSelector('#tpl-preview .setting-ref');
    ok(await ph.$eval('.wizard-card[data-tid="tremere"]', c => c.classList.contains('picked')), 'phone: the picked card is marked');
    ok(await ph.$eval('.setting-tpl-left', e => getComputedStyle(e).display === 'none') && await ph.isVisible('#tpl-back'),
      'phone: the preview takes the list\'s place, with a way back');
    ok(await ph.evaluate(() => document.activeElement?.id === 'tpl-back'), 'phone: focus moves to the way back');
    await ph.click('#tpl-back'); await ph.waitForTimeout(100);
    ok(await ph.isVisible('.wizard-card[data-tid="tremere"]') && !(await ph.isVisible('#tpl-preview')), 'phone: back shows the list again, at the picked card');
    ok(await ph.$eval('.wizard-card[data-tid="tremere"]', c => { const r = c.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.activeElement === c; }),
      'phone: the picked card is on screen and focused');
    ok(!(await ph.$eval('#modal-confirm', b => b.disabled)), 'phone: the pick is kept after going back');
    await ph.click('#modal-confirm'); await ph.waitForSelector('#sf-save');
    ok((await ph.api('GET', S)).b.factions.some(f => f.template_id === 'tremere'), 'phone: Add faction creates it and opens the editor');
    await ph.click('#sf-cancel'); await ph.waitForSelector('.setting-faction-row');

    // ── No sideways scroll on any tab, phone to desktop, both themes ──
    const sizes = [[390, 844], [768, 1024], [1280, 800], [1920, 1080]];
    for (const [w, h] of sizes) {
      const p = w === 390 ? ph : await page({ width: w, height: h }, `${w}`);
      if (p !== ph) { await p.goto(base + '/'); await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-phone-test' }); }
      await p.goto(`${base}/settings/${s.id}?tab=factions`); await p.waitForSelector('.setting-faction-row');
      if (w === 768) {
        const m = await p.evaluate(() => {
          const h = s => document.querySelector(s).getBoundingClientRect();
          const tabs = [...document.querySelectorAll('.setting-shell > .setting-tabs .setting-tab')].filter(t => t.getClientRects().length).map(t => Math.round(t.getBoundingClientRect().top));
          return { today: Math.round(h('.setting-today').height), rows: new Set(tabs).size, panel: Math.round(h('.setting-shell > :not(.setting-tabs)').top + scrollY) };
        });
        ok(m.today <= 70 && m.rows === 1 && m.panel < 420, `768px: compact setting header (Today ${m.today}px, ${m.rows} tab row(s), content at ${m.panel}px)`);
      }
      for (const theme of ['dark', 'light']) {
        await p.evaluate(t => App.applyTheme(t), theme);
        const bad = [];
        for (const tab of ['web', 'factions', 'goals', 'cast', 'places', 'threads', 'relations', 'calendar', 'turns', 'journal', 'players', 'tables', 'reference']) {
          await goTab(p, tab); await p.waitForTimeout(120);
          const o = await p.over(); if (o > 1) bad.push(`${tab} ${o}px`);
        }
        ok(!bad.length, `${w}px ${theme}: no sideways scroll on any tab${bad.length ? ' (' + bad.join(', ') + ')' : ''}`);
      }
      if (w >= 1280) {
        await goTab(p, 'relations');
        ok(await p.isVisible('.setting-mx') && !(await p.isVisible('#rel-seen')), `${w}px: the matrix stays on wide screens`);
        ok(await p.isVisible('[data-adv="d7"]') && !(await p.isVisible('#setting-adv-toggle')), `${w}px: the advance buttons sit in the Today bar`);
      }
    }
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
