// Wonders on the sheet: cards, rolling one, its Paradox, recharging, a running
// session's log, who may do it, and what a viewer sees.
// Usage: node tools/wonder-sheet-ui-test.js [app dir]   SHOTS=<dir> also saves screenshots
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 20000 + Math.floor(Math.random() * 1000), SHOTS = process.env.SHOTS;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wonder-sheet-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-wonder-sheets', ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'pw-admin-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const browser = await chromium.launch(); const errors = [];
  const user = async (name, viewport = { width: 1280, height: 900 }) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; }, [m, u, b]);
    await page.goto(base + '/');
    await page.api('POST', '/api/auth/signup', { username: name, email: `${name}@example.test`, password: 'pw-test-test' });
    await page.goto(base + '/');
    return page;
  };
  const open = async (page, id) => { await page.evaluate(id => App.viewCharacter(id), id); await page.waitForSelector('#page-sheet.active .char-sheet'); await page.waitForFunction(() => _wondersData !== null); await page.waitForTimeout(250); };
  const card = name => `.wcard[aria-label="${name}"]`;
  const text = (page, name) => page.$eval(card(name), e => e.innerText.replace(/\s+/g, ' '));
  const shot = async (page, n, sel = '#sheet-wonders-band') => { if (SHOTS) await page.locator(sel).screenshot({ path: path.join(SHOTS, `${n}.png`) }); };
  const saved = async (page, id) => { await page.evaluate(() => WondersUI._saving); return (await page.api('GET', `/api/characters/${id}`)).b; };
  try {
    const a = await user('keeper');
    const talisman = { type: 'talisman', dots: 3, arete: 3, effects: [{ name: 'Calls lightning', spheres: { forces: 3, prime: 2 } }, { name: 'Hums near a storm', spheres: { forces: 1 } }], features: [{ name: 'Comes when called', points: 2 }], flaws: [{ name: 'Only at night', points: 1 }] };
    const periapt = { type: 'periapt', dots: 2 };
    for (const [name, design] of [['Storm Rod', talisman], ['River Stone', periapt], ['Candle of Sleep', { type: 'charm', arete: 2, effects: [{ name: 'Sends to sleep', spheres: { mind: 2 } }] }]])
      ok((await a.api('POST', '/api/custom/wonders', { name, description: `About the ${name}.`, design })).s < 300, `made ${name}`);
    await a.goto(base + '/');   // the pickers read the Wonders once
    const made = (await a.api('POST', '/api/characters', { name: 'Ada', character_type: 'awakened', arete: 3, quintessence: 6, paradox: 1, spheres: { forces: 2, prime: 1 },
      wonders: [{ name: 'Storm Rod', background_cost: 8, custom: { design: talisman, description: 'A copper rod.' } }, { name: '3-Dim Sonographic Sense Factory', background_cost: 5 }],
      gear: [{ name: 'Rope', description: 'Fifty feet' }, { name: 'Bafflejack', description: 'From a friend' }] })).b;
    const id = made.id;
    await open(a, id);
    ok((await a.$$('.wcard')).length === 2, 'each bought Wonder has a card');
    let t = await text(a, 'Storm Rod');
    ok(/Talisman · Arete 3 · 8 points/.test(t) && /Calls lightning Forces 3, Prime 2/.test(t) && /15 of 15/.test(t) && /Comes when called \(2\)/.test(t) && /Only at night \(1\)/.test(t), 'its card has its kind, Arete, Effects, features and flaws, and it starts full');
    ok(/Arete 3/.test(await text(a, '3-Dim Sonographic Sense Factory')), 'a book Wonder uses the printed Arete');
    ok(await a.$eval('.sheet-gear-list', e => e.querySelectorAll('.sheet-gear-item').length) === 2, 'ordinary gear stays in Gear');

    // Use it, with the Wonder taking the Paradox
    await a.click(`${card('Storm Rod')} [data-w-open="use"]`);
    ok(await a.$eval(`${card('Storm Rod')} form`, f => f.contains(document.activeElement)), 'the form takes the focus');
    await shot(a, 'use-form');
    const roll = (n, b) => a.api('POST', `/api/characters/${id}/wonders/use`, { key: n, ...b });
    await a.selectOption(`${card('Storm Rod')} [name="situation"]`, 'vulgar'); await a.selectOption(`${card('Storm Rod')} [name="difficulty"]`, '3');
    await a.click(`${card('Storm Rod')} form [type="submit"]`);
    await a.waitForSelector(`${card('Storm Rod')} .die`);
    let c = await saved(a, id), st = c.wonder_state['b:Storm Rod'];
    ok((await a.$$(`${card('Storm Rod')} .die`)).length === 3 && st.q === 14 && c.paradox === 1, 'a roll is three dice and one Quintessence, and leaves the mage’s Paradox alone');
    t = await text(a, 'Storm Rod'); ok(new RegExp(`14 of 15`).test(t) && new RegExp(`Paradox.*${st.p} of 15`).test(t) && /It spent 1 Quintessence/.test(t), 'the card says what happened');
    await shot(a, 'rolled');
    // The server has the last word
    ok((await roll('b:Nothing', {})).s === 404 && (await roll('b:Storm Rod', { spend: 40 })).s === 409, 'a Wonder that isn’t there, or a charge it hasn’t got, is refused');
    let mine = 0; for (let i = 0; i < 12; i++) { const r = (await roll('b:Storm Rod', { situation: 'vulgar', by: 'user', difficulty: 2, spend: 0 })).b; if (r.result.outcome === 'success') mine++; else if (r.result.outcome === 'botch') mine += 4; }
    c = await saved(a, id); ok(c.paradox === Math.min(20, 1 + mine) && c.wonder_state['b:Storm Rod'].p === st.p, 'Paradox sent to the mage goes on the mage’s wheel');
    await a.api('PUT', `/api/characters/${id}`, { paradox: 1, quintessence: 6, wonder_state: { 'b:Storm Rod': { q: 2, p: 15 } } });
    for (let i = 0, r; i < 30; i++) { r = await roll('b:Storm Rod', { situation: 'witnessed', difficulty: 2 }); if (r.s === 409) break; }
    c = await saved(a, id); ok(c.wonder_state['b:Storm Rod'].broken === true, 'past its limit it is destroyed, and won’t roll again');
    await open(a, id); t = await text(a, 'Storm Rod'); ok(/Destroyed/.test(t) && !(await a.$(`${card('Storm Rod')} [data-w-open="use"]`)), 'the card says so');
    await a.click(`${card('Storm Rod')} [data-w-open="details"]`); await a.uncheck(`${card('Storm Rod')} [name="broken"]`); await a.fill(`${card('Storm Rod')} [name="notes"]`, 'Mended by Ilse'); await a.click(`${card('Storm Rod')} form [type="submit"]`);
    ok(/Mended by Ilse/.test(await text(a, 'Storm Rod')) && !(await saved(a, id)).wonder_state['b:Storm Rod'].broken, 'it can be put right, with a note');

    // Steps and recharging
    await a.click(`${card('Storm Rod')} [data-w-step="p"][data-d="-1"]`);
    ok((await saved(a, id)).wonder_state['b:Storm Rod'].p === 14 && await a.evaluate(() => document.activeElement.dataset.wStep === 'p'), 'the steppers save, and keep the focus');
    await a.click(`${card('Storm Rod')} [data-w-open="recharge"]`);
    ok(/has Prime 1/.test(await text(a, 'Storm Rod')), 'recharging says it takes Prime 3');
    await a.fill(`${card('Storm Rod')} [name="n"]`, '9'); await a.click(`${card('Storm Rod')} form [type="submit"]`);
    ok(/only 6 to take/.test(await text(a, 'Storm Rod')), 'it can’t take more than the mage has');
    await a.fill(`${card('Storm Rod')} [name="n"]`, '4'); await a.click(`${card('Storm Rod')} form [type="submit"]`);
    c = await saved(a, id); ok(c.quintessence === 2 && c.wonder_state['b:Storm Rod'].q === 6 && await a.inputValue('#inp-q') === '2', 'the mage’s own Quintessence moves into it');

    // Adding found ones
    for (const n of ['River Stone', 'Candle of Sleep']) { await a.click('#sheet-wonder-add'); await a.fill('.gear-wonder-search', n); await a.click('.gear-wonder-results .wonder-result-item'); await a.waitForSelector(card(n)); }
    c = await saved(a, id); ok(c.gear.length === 4 && c.gear[2].wonder.custom.design.type === 'periapt' && !c.wonders[2], 'a found Wonder costs no Background, and keeps its design');
    await a.click(`${card('River Stone')} [data-w-open="draw"]`); await a.fill(`${card('River Stone')} [name="n"]`, '3'); await a.check(`${card('River Stone')} [name="vulgar"]`); await a.click(`${card('River Stone')} form [type="submit"]`);
    ok(/Quintessence − 7 of 9/.test(await text(a, 'River Stone')), 'drawing on a Periapt for a vulgar Effect leaves Paradox in it, and less room');
    await a.click(`${card('Storm Rod')} [data-w-open="recharge"]`); await a.selectOption(`${card('Storm Rod')} [name="from"]`, { label: 'River Stone (7)' }); await a.fill(`${card('Storm Rod')} [name="n"]`, '5'); await a.click(`${card('Storm Rod')} form [type="submit"]`);
    ok(/2 of 9/.test(await text(a, 'River Stone')) && /11 of 15/.test(await text(a, 'Storm Rod')), 'a Periapt recharges another Wonder');
    await a.click(`${card('Candle of Sleep')} [data-w-open="use"]`); await a.click(`${card('Candle of Sleep')} form [type="submit"]`); await a.waitForSelector(`${card('Candle of Sleep')} .die`);
    ok(/9 of 10/.test(await text(a, 'Candle of Sleep')), 'a Charm uses one up');
    await a.click('.sheet-gear-wonder'); await a.waitForSelector(card('Bafflejack'));
    ok(await a.$eval('.sheet-gear-list', e => e.querySelectorAll('.sheet-gear-item').length) === 1 && /Arete 2–5/.test(await text(a, 'Bafflejack')), 'a Wonder kept as gear moves over, and says what the book leaves open');
    await a.click(`${card('Bafflejack')} [data-w-open="details"]`); await a.fill(`${card('Bafflejack')} [name="arete"]`, '4'); await shot(a, 'details'); await a.click(`${card('Bafflejack')} form [type="submit"]`);
    ok(/Arete 4/.test(await text(a, 'Bafflejack')) && /20 of 20/.test(await text(a, 'Bafflejack')), 'settling its Arete makes it usable, and full');
    await shot(a, 'cards');
    // The gear below still edits the right rows
    await a.fill('.sheet-gear-name-input', 'Silk rope'); await a.press('.sheet-gear-name-input', 'Tab'); await a.waitForTimeout(250);
    c = await saved(a, id); ok(c.gear[0].name === 'Silk rope' && c.gear.length === 4 && c.gear[1].wonder, 'gear still edits its own row');
    await a.click(`${card('Candle of Sleep')} [data-w-remove]`); c = await saved(a, id);
    ok(c.gear.length === 3 && Object.keys(c.wonder_state).filter(k => k[0] === 'g').every(k => c.gear.some(g => g.wonder && `g:${g.wonder.id}` === k)) && !(await a.$(card('Candle of Sleep'))), 'a found one can be removed');

    // In the builder, a designed Wonder keeps its design
    ok(await a.evaluate(() => { const e = getMergedWonders().find(w => w.name === 'Storm Rod'); return WondersUI.snapshot(e).design.type === 'talisman' && WondersUI.snapshot(getMergedWonders()[0]) === null; }), 'the builder stores a design with it');

    // A chronicle with a session running: logged, and still the player's own to do
    const st2 = await user('teller');
    const chron = (await st2.api('POST', '/api/chronicles', { name: 'The Long Night' })).b, cid = chron.id ?? chron.chronicle?.id;
    const code = (await st2.api('GET', `/api/chronicles/${cid}`)).b.join_code;
    await a.api('PUT', `/api/characters/${id}`, { join_code: code });
    await st2.api('POST', `/api/chronicles/${cid}/sessions`, {});   // starts it
    const live = (await st2.api('GET', `/api/chronicles/${cid}/session`)).b;
    ok(!!live.session, 'a session is running');
    const r = await roll('b:Storm Rod', { situation: 'coincidental', spend: 1 });
    const log = (await st2.api('GET', `/api/chronicles/${cid}/session`)).b.rolls;
    ok(r.s === 200 && r.b.logged && log.length === 1 && log[0].roller_name === 'Ada' && log[0].label === 'Storm Rod' && log[0].pool.items[0].label === 'Storm Rod: Arete' && log[0].dice.length === 3, 'the roll is in the session’s log');
    const put = await a.api('PUT', `/api/characters/${id}`, { wonder_state: { 'b:Storm Rod': { q: 9 } } });
    ok(put.s === 200 && !put.b.pending_edit_queued && put.b.wonder_state['b:Storm Rod'].q === 9, 'keeping track of it needs no approval');
    ok((await st2.api('POST', `/api/characters/${id}/wonders/use`, { key: 'b:Storm Rod' })).s === 200, 'its Storyteller may roll it too');
    const other = await user('stranger'); ok((await other.api('POST', `/api/characters/${id}/wonders/use`, { key: 'b:Storm Rod' })).s === 403, 'a stranger may not');

    // Shared, to somebody signed out
    const token = (await a.api('POST', `/api/share/${id}`)).b.token;
    const v = (await fetch(`${base}/api/share/${token}`)).ok && await (await browser.newContext()).newPage(); v.on('pageerror', e => errors.push(e.message));
    await v.goto(`${base}/s/${token}`); await v.waitForSelector('.wcard', { timeout: 8000 });
    ok((await v.$$('.wcard')).length === 4 && !(await v.$('.wcard button')) && !(await v.$('#sheet-wonder-add')) && /of 15/.test(await v.$eval(card('Storm Rod'), e => e.innerText)), 'a shared sheet shows the cards, with nothing to press');

    // Other kinds of character
    for (const type of ['mortal', 'sorcerer', 'vampire']) {
      const m = (await a.api('POST', '/api/characters', { name: `A ${type}`, character_type: type, gear: type === 'vampire' ? [] : [{ name: 'Rod', wonder: { id: 'q', custom: { design: talisman } } }], ...(type === 'vampire' ? { is_npc: true } : {}) })).b;
      if (!m?.id) { ok(false, `${type}: ${JSON.stringify(m).slice(0, 90)}`); continue; }
      await open(a, m.id);
      if (type === 'vampire') { ok(!(await a.$('#sheet-wonders-band')), 'a vampire’s sheet has no Wonders band'); continue; }
      await a.click(`${card('Rod')} [data-w-open="use"]`);
      ok(!(await a.$(`${card('Rod')} [name="by"]`)), `a ${type} can use one, with no say over its Paradox`);
    }

    // On a phone
    await a.setViewportSize({ width: 390, height: 844 }); await open(a, id);
    await a.click(`${card('Storm Rod')} [data-w-open="use"]`);
    ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing runs off the side of a phone');
    await shot(a, 'phone');
  } catch (e) { fails++; console.log('FAIL exception', e.message.split('\n').slice(0, 3).join(' ')); }
  finally {
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await browser.close(); srv.kill(); fs.rmSync(dataDir, { recursive: true, force: true });
    if (fails) console.log(out.slice(-1200));
    console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
  }
})();
