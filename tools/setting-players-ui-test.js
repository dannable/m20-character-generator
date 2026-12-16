// End-to-end UI test for the living setting, phase 5: the Storyteller reveals
// things, a player opens the Setting page from their sheet, ties a Background,
// starts a project and submits downtime, and the Storyteller resolves it.
// Usage: node tools/setting-players-ui-test.js [app dir] [screenshot dir]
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-players-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-setting-players-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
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
      // ── The Storyteller sets the scene ──
      const st = await mkPage(`${label}/st`, viewport);
      await st.goto(base + '/');
      ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-setting-test' })).s === 200, `${label}: ST signs in`);
      const chron = (await st.api('POST', '/api/chronicles', { name: `Chicago (${label})`, year: '1999' })).b;
      const cid = chron.id, S = `/api/chronicles/${cid}/setting`;
      await st.api('PUT', `${S}/calendar`, { now: '1999-10-12' });
      const cam = (await st.api('POST', `${S}/factions`, { name: 'Camarilla', line: 'vampire', tier: 3, public_text: 'The Prince’s court.', notes: 'SECRET-NOTE' })).b.id;
      const rosa = (await st.api('POST', `${S}/cast`, { name: 'Rosa Diaz', role: 'Reporter', faction_id: cam, public_text: 'Writes for the Herald.', stats: 'SECRET-STATS' })).b.id;
      const goal = (await st.api('POST', `${S}/goals`, { title: 'Seize the docks', faction_id: cam, public_text: 'Trucks at the docks at night.', description: 'SECRET-PLAN', scope: 'minor' })).b.id;
      await st.api('POST', `${S}/events`, { title: 'Elysium', date: '1999-10-20', public_text: 'All Kindred are welcome.' });

      // ── A player joins with a character ──
      const pl = await mkPage(`${label}/player`, viewport);
      await pl.goto(base + '/');
      ok((await pl.api('POST', '/api/auth/signup', { username: `mira-${label}`, email: `mira-${label}@example.test`, password: 'pw-player' })).s === 201, `${label}: player signs up`);
      const ch = await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code,
        wits: 3, manipulation: 4, talents: { subterfuge: 3 }, backgrounds: { contacts: 3, avatar: 2, retainers: 2 } });
      ok(ch.s === 201 && ch.b.chronicle_id === cid, `${label}: character joins the chronicle`);
      const mira = ch.b.id;

      // ST reveals the faction and Rosa through the editors
      await st.goto(base + '/'); await st.waitForTimeout(700);
      await st.evaluate(id => Chronicle.showDetail(id), cid); await st.waitForSelector('#btn-open-setting');
      await st.click('#btn-open-setting'); await st.waitForSelector('.setting-page');
      await goTab(st, 'factions');
      await st.click(`.setting-faction-row[data-fid="${cam}"]`); await st.waitForSelector('.setting-reveal[data-kind="faction"]');
      ok((await st.$$('.setting-reveal[data-kind="faction"] select')).length === 2, `${label}: reveal control lists Everyone and the PC`);
      await st.selectOption('.setting-reveal[data-kind="faction"] [data-rv-all]', '1'); await st.waitForTimeout(400);
      await st.shot('1-reveal');
      await st.click('#setting-back'); await st.waitForSelector('.setting-tab[data-tab="cast"]:visible');
      await goTab(st, 'cast'); await st.waitForTimeout(200);
      await st.evaluate(id => SettingUI._editCast(id), rosa); await st.waitForSelector('.setting-reveal[data-kind="cast"]');
      await st.selectOption(`.setting-reveal[data-kind="cast"] [data-rv-pc="${mira}"]`, '1'); await st.waitForTimeout(400);
      await st.evaluate(() => App.closeModal());
      await st.api('PUT', `${S}/reveals`, { kind: 'goal', id: goal, everyone: 1 });
      const ev = (await st.api('GET', S)).b.events[0].id;
      await st.api('PUT', `${S}/reveals`, { kind: 'event', id: ev, everyone: 1 });
      const rv = (await st.api('GET', S)).b.players.reveals;
      ok(rv.length === 4 && rv.some(r => r.kind === 'cast' && r.character_id === mira), `${label}: reveals saved from the editors`);

      // ── The player's Setting page ──
      await pl.goto(base + '/'); await pl.waitForTimeout(700);
      await pl.evaluate(id => App.viewCharacter(id), mira); await pl.waitForSelector('#btn-open-setting-player');
      ok(/The Setting/.test(await pl.textContent('.setting-player-banner')), `${label}: banner on the player’s sheet`);
      ok(/Contacts and Retainers aren’t on the Web yet/.test(await pl.textContent('.setting-player-banner')) && await pl.$('#btn-name-backgrounds'), `${label}: the banner asks the player to name their Backgrounds`);
      await pl.click('#btn-open-setting-player'); await pl.waitForSelector('.setting-player .sp-card');
      const city = await pl.textContent('.setting-player');
      ok(/Camarilla/.test(city) && /Rosa Diaz/.test(city) && /Trucks at the docks/.test(city), `${label}: The City shows what was revealed`);
      ok(!/SECRET/.test(await pl.content()) && !/Seize the docks/.test(city), `${label}: no secrets, and a rumour has no title`);
      await pl.shot('2-city');
      await pl.click('.setting-player .setting-tab[data-tab="calendar"]'); await pl.waitForSelector('.sp-events');
      ok(/Elysium/.test(await pl.textContent('.sp-events')), `${label}: calendar shows revealed events`);

      // Tie Contacts to Rosa, in the Backgrounds tab
      await pl.click('.setting-player .setting-tab[data-tab="backgrounds"]'); await pl.waitForSelector('#sp-add-tie');
      await pl.click('#sp-add-tie'); await pl.waitForSelector('#st-target');
      await pl.fill('#st-dots', '2'); await pl.selectOption('#st-target', `k${rosa}`); await pl.fill('#st-note', 'Rosa and her editor');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-tie');
      ok(/Rosa Diaz/.test(await pl.textContent('.sp-tie')), `${label}: tie a Background to Rosa`);
      // Name a new Contact with the last dot: a request to the Storyteller
      ok(/1 free/.test(await pl.textContent('.sp-bg-card[data-bg="contacts"]')), `${label}: one Contacts dot is free`);
      await pl.click('[data-new-bg="contacts"]'); await pl.waitForSelector('#rq-name');
      await pl.fill('#rq-name', 'Officer Lee'); await pl.fill('#rq-role', 'desk sergeant'); await pl.fill('#rq-notes', 'Lee owes Mira a favour.');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-request.open');
      ok(/Officer Lee/.test(await pl.textContent('.sp-request.open')) && /Waiting for the Storyteller/.test(await pl.textContent('.sp-request.open')), `${label}: the new Contact waits for the Storyteller`);
      ok(/Backgrounds \(1\)/.test(await pl.textContent('.setting-tab[data-tab="backgrounds"]')) && !(await pl.$('[data-new-bg="contacts"]')), `${label}: the tab counts it; no dots left to ask with`);
      await pl.shot('2b-backgrounds');
      // Start a project (Wonders have their own steps: wonder-craft-ui-test.js)
      await pl.click('.setting-player .setting-tab[data-tab="downtime"]'); await pl.waitForSelector('#sp-add-project');
      await pl.click('#sp-add-project'); await pl.waitForSelector('#pj-title');
      await pl.fill('#pj-title', 'Ring of Warding');
      await pl.selectOption('.sp-trait[data-i="0"]', 'attr.wits'); await pl.selectOption('.sp-trait[data-i="1"]', 'abil.subterfuge');
      ok(/6 dice/.test(await pl.textContent('#sp-pool')), `${label}: the dice pool adds up`);
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-project');
      ok(/Ring of Warding/.test(await pl.textContent('.sp-project')) && !/all or nothing/.test(await pl.textContent('.sp-project')), `${label}: a project starts out as ordinary work`);
      // Two actions: work a lead on the rumour, then the project
      await pl.click('#sp-add-action'); await pl.waitForSelector('#sa-kind');
      await pl.selectOption('#sa-target', `g${goal}`);
      await pl.selectOption('.sp-trait[data-i="0"]', 'attr.wits'); await pl.selectOption('.sp-trait[data-i="1"]', 'bg.contacts');
      await pl.fill('#sa-note', 'Ask Rosa what the trucks carry.');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-action');
      await pl.click('#sp-add-action'); await pl.waitForSelector('#sa-kind');
      await pl.selectOption('#sa-kind', 'project'); await pl.waitForTimeout(100);
      ok((await pl.inputValue('.sp-trait[data-i="0"]')) === 'attr.wits', `${label}: a project action pre-fills the project’s traits`);
      await pl.click('#modal-confirm'); await pl.waitForTimeout(500);
      ok((await pl.$$('.sp-action')).length === 2 && !(await pl.$('#sp-add-action')), `${label}: two actions submitted; the limit hides the button`);
      await pl.shot('3-downtime');

      // ── The Storyteller resolves the turn ──
      await st.evaluate(() => SettingUI.open(SettingUI._c, 'players')); await st.waitForSelector('.setting-pc');
      ok((await st.$$('.setting-pc .setting-pc-row')).length >= 3 && /Ring of Warding/.test(await st.textContent('.setting-pc')), `${label}: the Players tab lists actions, ties and projects`);
      ok(/Officer Lee/.test(await st.textContent('.setting-requests')) && /Lee owes Mira/.test(await st.textContent('.setting-requests')), `${label}: the request waits in the Players tab, private notes and all`);
      await st.shot('4-players-tab');
      await st.click('[data-req-approve]'); await st.waitForSelector('#rr-name');
      await st.fill('#rr-name', 'Sgt. Lee'); await st.fill('#rr-note', 'Made him a sergeant.');
      await st.click('#modal-confirm'); await st.waitForTimeout(700);
      const lee = (await st.api('GET', S)).b.cast.find(k => k.name === 'Sgt. Lee');
      ok(lee && lee.role === 'desk sergeant' && !(await st.$('[data-req-approve]')), `${label}: approved with an edit: Sgt. Lee joins the cast`);
      const proj = (await st.api('GET', S)).b.players.projects[0];
      await st.api('PUT', `${S}/player/projects/${proj.id}`, { target: 3 });
      const t = (await st.api('POST', `${S}/turns`, { to: '1999-10-19' })).b;
      const acts = t.entries.filter(e => e.type === 'action');
      for (const e of acts) await st.api('PATCH', `${S}/turns/${t.id}/entries`, { key: e.key, override: { successes: 3 } });
      await st.evaluate(() => SettingUI.open(SettingUI._c, 'turns')); await st.waitForSelector('.setting-entry.entry-action');
      ok((await st.$$('.setting-entry.entry-action')).length === 2, `${label}: player actions appear in the review`);
      await st.fill('#turn-public', 'Strange cargo moves through the docks.');
      await st.shot('5-review');
      await st.click('#turn-commit'); await st.waitForTimeout(800);
      ok((await st.api('GET', S)).b.calendar.now === '1999-10-19', `${label}: turn committed`);

      // ── The player sees the results ──
      await pl.evaluate(() => SettingPlayer.open(SettingPlayer._cid, SettingPlayer._charId)); await pl.waitForSelector('.setting-player');
      await pl.click('.setting-player .setting-tab[data-tab="downtime"]'); await pl.waitForSelector('.sp-action.done');
      const res = await pl.textContent('.setting-player');
      ok(/3 successes/.test(res) && /complete/.test(res), `${label}: results and the finished Wonder`);
      await pl.click('.setting-player .setting-tab[data-tab="city"]'); await pl.waitForTimeout(200);
      ok(/Seize the docks/.test(await pl.textContent('.setting-player')), `${label}: the lead revealed the goal’s title`);
      await pl.click('.setting-player .setting-tab[data-tab="news"]'); await pl.waitForSelector('.sp-news');
      ok(/Strange cargo/.test(await pl.textContent('.sp-news')), `${label}: news from the turn`);
      await pl.shot('6-news');
      await pl.click('.setting-player .setting-tab[data-tab="backgrounds"]'); await pl.waitForSelector('.sp-bg-card');
      ok(/Sgt\. Lee/.test(await pl.textContent('.sp-bg-card[data-bg="contacts"]')) && !(await pl.$('.sp-request.open')), `${label}: Mira’s Contacts now include Sgt. Lee`);
      // Retainers: a household with two faceless members; Mira names one
      await pl.click('[data-new-bg="retainers"]'); await pl.waitForSelector('#rq-name');
      ok(/2 members to name later/.test(await pl.textContent('#rq-group')), `${label}: the form says how many members the group will have`);
      await pl.fill('#rq-name', 'The Household'); await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-request.open');
      const reqs = (await st.api('GET', `${S}/requests`)).b;
      await st.api('POST', `${S}/requests/${reqs.find(r => r.content.name === 'The Household').id}/approve`, {});
      await pl.evaluate(() => SettingPlayer.open(SettingPlayer._cid, SettingPlayer._charId, null, 'backgrounds')); await pl.waitForSelector('.sp-members');
      ok(/2 members/.test(await pl.textContent('.sp-members summary')) && (await pl.$$('.sp-members li.stub')).length === 2, `${label}: the household’s two retainers wait to be named`);
      await pl.click('.sp-members li.stub [data-mine]'); await pl.waitForSelector('#rm-name');
      await pl.fill('#rm-name', 'Mrs. Holloway'); await pl.fill('#rm-role', 'housekeeper');
      await pl.click('#modal-confirm'); await pl.waitForTimeout(600);
      ok(/Change waiting/.test(await pl.textContent('.sp-members')), `${label}: the name waits for the Storyteller`);
      const nameReq = (await st.api('GET', `${S}/requests`)).b.find(r => r.kind === 'edit' && r.status === 'open');
      await st.api('POST', `${S}/requests/${nameReq.id}/approve`, {});
      await pl.evaluate(() => SettingPlayer.open(SettingPlayer._cid, SettingPlayer._charId, null, 'backgrounds')); await pl.waitForSelector('.sp-members');
      ok(/Mrs\. Holloway/.test(await pl.textContent('.sp-members')) && (await pl.$$('.sp-members li.stub')).length === 1, `${label}: Retainer 1 is now Mrs. Holloway`);
      // Someone in her life: Rosa, as a friend
      await pl.click('[data-new-link]'); await pl.waitForSelector('#lk-target');
      await pl.selectOption('#lk-target', `cast:${rosa}`); await pl.selectOption('#lk-kind', 'friend');
      await pl.click('#modal-confirm'); await pl.waitForSelector('.sp-link');
      ok(/Friend: Rosa Diaz/.test(await pl.textContent('.sp-link')), `${label}: Mira links Rosa as a friend`);
      await pl.click('[data-new-free="place"]'); await pl.waitForSelector('#rq-link');
      await pl.fill('#rq-name', 'Mira’s flat'); await pl.click('#modal-confirm'); await pl.waitForTimeout(600);
      ok(/Mira’s flat/.test(await pl.textContent('.sp-life')) && /Waiting for the Storyteller/.test(await pl.textContent('.sp-life')), `${label}: her flat waits for the Storyteller`);
      await pl.shot('7-backgrounds-more');
      await st.evaluate(() => SettingUI.open(SettingUI._c, 'players')); await st.waitForSelector('.setting-requests');
      ok(/Mira’s home/.test(await st.textContent('.setting-requests')), `${label}: the Storyteller sees “Mira’s home”`);
      await st.click('[data-req-approve]'); await st.waitForSelector('#rr-name');
      ok(/Not a Background/.test(await st.textContent('.modal-box')), `${label}: the review says it is not a Background`);
      await st.click('#modal-confirm'); await st.waitForTimeout(700);
      ok((await st.api('GET', S)).b.places.some(p => p.name === 'Mira’s flat'), `${label}: approved: her flat is on the Web`);
      // A tie in danger shows on the sheet banner
      const tie = (await st.api('GET', S)).b.players.ties.find(x => x.cast_id === rosa);
      await st.api('PUT', `${S}/player/ties/${tie.id}`, { threatened: 1, threat_note: 'Rosa has gone quiet.' });
      await pl.evaluate(id => App.viewCharacter(id), mira); await pl.waitForSelector('#btn-open-setting-player');
      ok(/1 tie in danger/.test(await pl.textContent('.setting-player-banner')), `${label}: the banner warns of a tie in danger`);

      for (const [p, who] of [[pl, 'player'], [st, 'ST']]) {
        const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        ok(over <= 1, `${label}: no horizontal scroll for the ${who} (${over}px)`);
      }
      await pl.evaluate(() => SettingPlayer.open(SettingPlayer._cid, SettingPlayer._charId)); await pl.waitForSelector('.setting-player');
      for (const tab of ['city', 'backgrounds', 'news', 'calendar', 'downtime']) {
        await pl.click(`.setting-player .setting-tab[data-tab="${tab}"]`); await pl.waitForTimeout(150);
        const over = await pl.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        ok(over <= 1, `${label}: no horizontal scroll on the player’s ${tab} (${over}px)`);
      }
      await st.context().close(); await pl.context().close();
    }
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
