// End-to-end UI test for the living setting, phase 6: the Places tab, the place
// editor, a Seize goal with holdings in the pool preview, the turn review
// showing the place change hands, a player seeing and tying to a place, and the
// Changeling and Wraith lines in the faction template picker.
// Usage: node tools/setting-places-ui-test.js [app dir] [screenshot dir]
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
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-places-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-places-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[0139]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    page.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return page;
  };
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 950 }], ['mobile', { width: 390, height: 844 }]]) {
      const st = await mkPage(`${label}/st`, viewport);
      await st.goto(base + '/');
      ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' })).s === 200, `${label}: ST signs in`);
      const chron = (await st.api('POST', '/api/chronicles', { name: `Chicago (${label})`, year: '1999' })).b;
      const cid = chron.id, S = `/api/chronicles/${cid}/setting`;
      await st.api('PUT', `${S}/calendar`, { now: '1999-10-12' });
      const chantry = (await st.api('POST', `${S}/factions`, { name: 'Verbena chantry', line: 'mage', tier: 2, assets: { mystique: 3, might: 2 }, methods: { ritual: 3, force: 2 }, public_text: 'Witches.' })).b.id;
      const nwo = (await st.api('POST', `${S}/factions`, { name: 'New World Order', line: 'mage', tier: 2, assets: { might: 3 }, methods: { force: 3 } })).b.id;

      // A player with a Node
      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      await pl.api('POST', '/api/auth/signup', { username: `mira-${label}`, email: `mira-${label}@example.test`, password: 'pw-player' });
      const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code, wits: 3, backgrounds: { node: 3 } })).b.id;

      // ── Places tab: empty state, then a new place through the editor ──
      await st.goto(base + '/'); await st.waitForTimeout(700);
      await st.evaluate(id => Chronicle.showDetail(id), cid); await st.waitForSelector('#btn-open-setting');
      await st.click('#btn-open-setting'); await st.waitForSelector('.setting-page');
      await goTab(st, 'places'); await st.waitForSelector('#btn-place-new');
      ok(/No places yet/.test(await st.textContent('#setting-body')), `${label}: Places tab explains itself when empty`);
      await st.click('#btn-place-new'); await st.waitForSelector('#spl-name');
      await st.fill('#spl-name', 'The Grove');
      await st.selectOption('#spl-holder', String(chantry));
      await st.waitForTimeout(100);
      ok(await st.$eval(`.spl-c[value="${chantry}"]`, el => el.disabled), `${label}: the holder cannot also contest it`);
      await st.fill('#spl-kind', 'Node'); await st.dispatchEvent('#spl-kind', 'input');
      ok((await st.$$eval('#spl-kinds option', os => os.map(o => o.value))).includes('Node'), `${label}: kind suggestions come from the sourcebooks`);
      await st.selectOption('#spl-rating', '4');
      await st.selectOption('#spl-asset', 'mystique');
      await st.fill('#spl-public', 'An old oak in Lincoln Park.');
      await st.shot('1-place-editor');
      await st.click('#modal-confirm'); await st.waitForSelector('.setting-place-row');
      const grove = (await st.api('GET', S)).b.places[0];
      ok(grove && grove.controller_id === chantry && grove.rating === 4 && grove.asset === 'mystique', `${label}: place saved`);
      ok(/Verbena chantry/.test(await st.textContent('.setting-place-group .chronicle-info-label')), `${label}: listed under its holder`);

      // Holdings show in the faction editor and the goal pool
      await goTab(st, 'factions'); await st.waitForSelector(`.setting-faction-row[data-fid="${chantry}"]`);
      await st.click(`.setting-faction-row[data-fid="${chantry}"]`); await st.waitForSelector('.setting-side-place');
      ok(/\+2 Mystique/.test(await st.textContent('.setting-side-place')), `${label}: the faction editor shows the holding and its dice`);
      await st.evaluate(id => SettingUI._editGoal(null, id), chantry); await st.waitForSelector('#sg-pool');
      await st.selectOption('#sg-asset', 'mystique'); await st.selectOption('#sg-method', 'ritual'); await st.waitForTimeout(100);
      ok(/Holds The Grove/.test(await st.textContent('#sg-pool')), `${label}: the goal pool counts the holding`);

      // ── A Seize goal from the place editor ──
      await goTab(st, 'places'); await st.waitForSelector('.setting-place-row');
      await st.click('.setting-place-row'); await st.waitForSelector('#spl-seize');
      await st.click('#spl-seize'); await st.waitForSelector('#sg-kind');
      await st.selectOption('#sg-faction', String(nwo)); await st.waitForSelector('#sg-place');
      ok(await st.$eval('#sg-kind', el => el.value) === 'seize' && await st.$eval('#sg-place', el => el.value) === String(grove.id), `${label}: Seize goal starts aimed at the place`);
      ok(/Might 3 \+ Force 3 = 6 dice, difficulty 6/.test(await st.textContent('#sg-pool')), `${label}: pool preview renders (no holdings for the NWO)`);
      await st.shot('2-seize-goal');
      await st.click('#sg-save'); await st.waitForSelector('.setting-goal-card');
      const seize = (await st.api('GET', S)).b.goals.find(g => g.kind === 'seize');
      ok(seize && seize.faction_id === nwo && seize.target_place_id === grove.id, `${label}: Seize goal saved`);
      ok(/The Grove/.test(await st.textContent('.setting-goal-card')), `${label}: the goal card names the place`);
      await goTab(st, 'places'); await st.waitForSelector('.setting-place-row.contested');
      ok(/Being seized by New World Order/.test(await st.textContent('.setting-place-row')), `${label}: the place shows it is being seized`);

      // ── The player sees the place and ties their Node to it ──
      await st.api('PUT', `${S}/reveals`, { kind: 'place', id: grove.id, everyone: 1 });
      await st.api('PUT', `${S}/reveals`, { kind: 'faction', id: chantry, everyone: 1 });
      await pl.goto(base + '/'); await pl.waitForTimeout(700);
      await pl.evaluate(id => App.viewCharacter(id), mira); await pl.waitForSelector('#btn-open-setting-player');
      await pl.click('#btn-open-setting-player'); await pl.waitForSelector('.setting-player .sp-card');
      const city = await pl.textContent('.setting-player');
      ok(/Places/.test(city) && /The Grove/.test(city) && /Held by Verbena chantry/.test(city) && /old oak/.test(city), `${label}: The City lists the place and its known holder`);
      await pl.shot('3-city');
      await pl.click('.setting-player .setting-tab[data-tab="downtime"]'); await pl.waitForTimeout(300);
      await pl.evaluate(() => SettingPlayer._editTie(null)); await pl.waitForSelector('#st-target');
      ok((await pl.$$eval('#st-target optgroup', gs => gs.map(g => g.label))).includes('Places'), `${label}: a tie can point at a place`);
      await pl.selectOption('#st-target', 'p' + grove.id); await pl.fill('#st-dots', '2');
      await pl.click('#modal-confirm'); await pl.waitForTimeout(600);
      const tie = (await st.api('GET', S)).b.players.ties.find(t => t.character_id === mira);
      ok(tie && tie.place_id === grove.id && tie.dots === 2, `${label}: Node tied to the Grove`);

      // ── A turn: the NWO completes the Seize ──
      await st.api('PUT', `${S}/goals/${seize.id}`, { progress: 4 });
      const turn = (await st.api('POST', `${S}/turns`, { to: '1999-10-19' })).b;
      const key = turn.entries.find(e => e.goal_id === seize.id && e.type === 'roll').key;
      await st.api('PATCH', `${S}/turns/${turn.id}/entries`, { key, override: { successes: 3 } });
      await st.evaluate(async id => { await SettingUI._reload(); SettingUI._tab = 'turns'; await SettingUI._openTurn(id); }, turn.id); await st.waitForSelector('.setting-entry');
      const review = await st.textContent('#setting-body');
      ok(/New World Order takes The Grove/.test(review), `${label}: the review shows the place changing hands`);
      ok(/The Grove<\/strong>: now held by New World Order|The Grove: now held by New World Order/.test(review.replace(/\s+/g, ' ')) || /now held by New World Order/.test(review), `${label}: the commit summary lists it`);
      ok(/Mira’s Node \(The Grove\)/.test(review), `${label}: the tie to it is put in danger`);
      await st.shot('4-review');
      await st.click('#turn-commit');
      await st.waitForTimeout(800);
      const after = (await st.api('GET', S)).b.places[0];
      ok(after.controller_id === nwo, `${label}: committed: the NWO holds the Grove`);

      // ── New game lines in the template picker ──
      await goTab(st, 'factions'); await st.waitForTimeout(200);
      const lines = await st.evaluate(() => SettingData.LINE_ORDER);
      ok(lines.includes('changeling') && lines.includes('wraith') && !lines.includes('demon'), `${label}: Changeling and Wraith lines, no Demon`);
      const tpl = await st.evaluate(async () => { const d = await SettingData.loadTemplates(); return { c: d.factions.filter(f => f.line === 'changeling').length, w: d.factions.filter(f => f.line === 'wraith').length, pt: d.place_types.filter(p => p.line === 'changeling' || p.line === 'wraith').length }; });
      ok(tpl.c > 0 && tpl.w > 0 && tpl.pt > 0, `${label}: Changeling and Wraith faction templates and place types load (${tpl.c}, ${tpl.w}, ${tpl.pt})`);
      await st.shot('5-factions');
      await st.context().close(); await pl.context().close();
    }
  } catch (e) { fails++; console.error(e); }
  for (const e of errors) { fails++; console.log('FAIL', e); }
  await browser.close();
  srv.kill();
  if (fails) console.log(out.split('\n').slice(-30).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
