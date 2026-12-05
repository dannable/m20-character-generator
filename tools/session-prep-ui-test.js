// End-to-end test for session prep (WEB-PLAN-2026-12-04.md, step 6a): bring
// nodes into the next session from the Web, see them ready on the chronicle's
// Session card, start the session and find them as cards in the In play strip
// with their ties, bring more in, reveal one to the players, on desktop and
// on a phone. Starts the real server on a throwaway database.
// Usage: node tools/session-prep-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 22000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-prep-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-session-prep', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-prep-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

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
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-prep-test' })).s === 200, 'ST signs in');
    const chron = (await p.api('POST', '/api/chronicles', { name: 'Chicago by Night', year: '1999' })).b;
    const C = `/api/chronicles/${chron.id}`, P = `${C}/setting`;
    await p.api('PUT', `${P}/calendar`, { now: '1999-10-12' });
    const cam = (await p.api('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', kind: 'sect', description: 'The Prince’s court.', notes: 'Lodin is losing his grip.' })).b;
    const sab = (await p.api('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire', kind: 'sect' })).b;
    const lodin = (await p.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince' })).b;
    const ely = (await p.api('POST', `${P}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam.id })).b;
    const plot = (await p.api('POST', `${P}/threads`, { name: 'The missing ghoul', description: 'Nobody has seen her since the fire.' })).b;
    await p.api('POST', `${P}/links`, { a: { kind: 'cast', id: lodin.id }, b: { kind: 'thread', id: plot.id }, type: 'secret', hidden: true });
    const sid = (await p.api('GET', C)).b.setting_id || (await p.api('GET', `/api/living-settings`)).b[0].id;

    // A player
    const pl = await page({ width: 1280, height: 900 }, 'player');
    await pl.goto(base + '/');
    await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' });
    const mira = (await pl.api('POST', '/api/characters', { name: 'Mira', character_type: 'awakened', is_draft: 1, join_code: chron.join_code })).b.id;
    await p.api('POST', `${P}/links`, { a: { kind: 'cast', id: lodin.id }, b: { kind: 'pc', id: mira }, type: 'boon' });

    // ── Prepare on the Web ──
    await p.goto(`${base}/settings/${sid}?tab=web`); await p.waitForSelector('#web-nodes .web-node');
    ok(/Pick a node and press/.test(await p.textContent('#web-panel')), 'the overview explains how to prepare the next session');
    for (const key of [`cast:${lodin.id}`, `thread:${plot.id}`]) {
      await p.click(`[data-node="${key}"] .web-card`); await p.waitForSelector('[data-prep]');
      ok(await p.getAttribute('[data-prep]', 'aria-pressed') === 'false', `${key}: not in the next session yet`);
      await p.click('[data-prep]'); await p.waitForSelector('[data-prep][aria-pressed="true"]');
    }
    ok(/✓ Next session/.test(await p.textContent('[data-prep]')), 'the button shows it is in the next session');
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    ok(await p.$$eval('.web-prep-list li', l => l.length) === 2 && /Lodin/.test(await p.textContent('.web-prep-list')), 'the overview lists the next session');
    await p.check('#web-prep-only'); await p.waitForTimeout(100);
    ok(await p.$eval(`[data-node="faction:${sab.id}"]`, el => el.classList.contains('is-dim')) && !(await p.$eval(`[data-node="cast:${lodin.id}"]`, el => el.classList.contains('is-dim'))),
      'Light only these dims everything else');
    await p.shot('1-web');
    await p.uncheck('#web-prep-only');

    // ── The chronicle's Session card ──
    await p.evaluate(id => Chronicle.showDetail(id), chron.id); await p.waitForSelector('.session-prep-card');
    ok(/2 ready for the next session/.test(await p.textContent('.session-prep-card')), 'the Session card says what is ready');
    await p.click('#btn-start-session'); await p.waitForSelector('.session-inplay-card');
    ok(await p.$$eval('.session-inplay-card', c => c.map(x => x.dataset.key).sort().join()) === [`cast:${lodin.id}`, `thread:${plot.id}`].sort().join(), 'the session starts with them in play');
    const lodinCard = `.session-inplay-card[data-key="cast:${lodin.id}"]`;
    const txt = await p.textContent(lodinCard);
    ok(/Prince/.test(txt) && /The missing ghoul/.test(txt) && /Mira/.test(txt) && /secret/.test(txt), 'a card shows the role and the ties to what is in play and to the PCs');

    // Bring the Camarilla in during the session; its notes come along
    await p.selectOption('#session-inplay-add', `faction:${cam.id}`); await p.waitForSelector(`.session-inplay-card[data-key="faction:${cam.id}"]`);
    ok(/The Prince’s court/.test(await p.textContent(`.session-inplay-card[data-key="faction:${cam.id}"]`)) && /Lodin is losing/.test(await p.$eval(`.session-inplay-card[data-key="faction:${cam.id}"] details`, d => d.textContent)),
      'bring in a faction from the setting: its description, and its notes folded away');
    ok(await p.$eval(lodinCard, el => /Camarilla/.test(el.textContent)), 'Lodin’s card now shows his tie to the Camarilla');
    await p.shot('2-session');

    // Reveal Lodin
    await p.click(`${lodinCard} [data-reveal]`); await p.waitForSelector(`${lodinCard} .session-inplay-known`);
    const d = (await p.api('GET', `/api/living-settings/${sid}/setting`)).b;
    ok(d.players.reveals.some(r => r.kind === 'cast' && r.entity_id === lodin.id && r.character_id === mira), 'Players learned this reveals him to Mira');
    // Take the thread out
    await p.click(`.session-inplay-card[data-key="thread:${plot.id}"] [data-out]`); await p.waitForTimeout(300);
    ok(!(await p.$(`.session-inplay-card[data-key="thread:${plot.id}"]`)), 'take something out of play');
    ok((await p.over()) <= 1, '1440px: no sideways scroll');

    // ── The journal (step 6b) ──
    await p.fill('#session-recap', 'Lodin summoned the coterie to Elysium.\n\nThe Camarilla closed ranks.'); await p.waitForTimeout(1100);
    ok(!(await p.isChecked('#session-recap-shared')), 'a recap starts private');
    await pl.goto(`${base}/chronicles/${chron.id}/setting?char=${mira}`); await pl.waitForSelector('.setting-player .setting-tab[data-tab="journal"]');
    await pl.click('.setting-player .setting-tab[data-tab="journal"]');
    ok(/Nothing in the journal yet/.test(await pl.textContent('.setting-body')), 'player: nothing in the journal before it is shared');
    await p.check('#session-recap-shared'); await p.waitForTimeout(500);
    ok((await p.api('GET', `${C}/sessions`)).b[0].recap_shared === 1, 'Share with the players saves');
    await pl.reload(); await pl.waitForSelector('.setting-player .setting-tab[data-tab="journal"]');
    await pl.click('.setting-player .setting-tab[data-tab="journal"]'); await pl.waitForSelector('.journal-entry');
    const pj = await pl.textContent('.journal-entry');
    ok(/Session 1/.test(pj) && /closed ranks/.test(pj) && (await pl.$$eval('.journal-entry .journal-chip', c => c.map(x => x.textContent.trim()).join())) === 'Lodin',
      'player: the shared recap, featuring only what Mira knows (Lodin, not the Camarilla)');
    ok(await pl.$$eval('.journal-entry .journal-recap p', ps => ps.length) === 2, 'player: paragraphs are kept');
    await pl.shot('4-journal');
    await pl.click('.setting-player .setting-tab[data-tab="web"]'); await pl.waitForSelector(`[data-node="cast:${lodin.id}"] .web-card`);
    await pl.click(`[data-node="cast:${lodin.id}"] .web-card`); await pl.waitForTimeout(200);
    ok(/In sessions/.test(await pl.textContent('#web-panel')) && /summoned the coterie/.test(await pl.textContent('#web-panel')), 'player: Lodin’s panel lists the session');

    await p.goto(`${base}/settings/${sid}?tab=journal`); await p.waitForSelector('.journal-entry');
    const sj = await p.textContent('.journal-entry');
    ok(/Shared with players/.test(sj) && (await p.$$eval('.journal-entry .journal-chip', c => c.map(x => x.dataset.webNode).sort().join())) === [`cast:${lodin.id}`, `faction:${cam.id}`].sort().join(),
      'ST: the Journal tab lists the session, its recap and what was in play');
    ok(await p.$eval('.setting-shell > .setting-tabs [data-tab="journal"]', b => b.classList.contains('active')), 'ST: Journal sits under Time');
    await p.shot('5-journal');
    await p.click(`.journal-chip[data-web-node="cast:${lodin.id}"]`); await p.waitForSelector('#web-panel .journal-node-list');
    ok(/Lodin/.test(await p.textContent('#web-panel h3')) && /Session 1/.test(await p.textContent('#web-panel .journal-node-list')), 'ST: a chip opens the node on the Web, which lists its sessions');
    await p.click('#web-panel [data-open-session]'); await p.waitForSelector('.session-inplay');
    ok(/Session 1/.test(await p.textContent('.session-page h2')), 'ST: and a session opens from there');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.context().addCookies(await p.context().cookies());
    await ph.goto(`${base}/chronicles/${chron.id}`); await ph.waitForSelector('#btn-open-session');
    await ph.click('#btn-open-session'); await ph.waitForSelector('.session-inplay-card');
    ok(await ph.$$eval('.session-inplay-card', c => c.length) === 2 && (await ph.over()) <= 1, 'phone: the cards stack, with no sideways scroll');
    const w = await ph.$eval('.session-inplay-card', el => el.getBoundingClientRect().width);
    ok(w > 260, `phone: a card takes the width (${Math.round(w)}px)`);
    await ph.shot('3-session');
    await ph.goto(`${base}/settings/${sid}?tab=web`); await ph.waitForSelector('.web-ph-row');
    await ph.click(`.web-ph-row[data-goto="faction:${sab.id}"]`); await ph.waitForSelector('[data-prep]');
    await ph.click('[data-prep]'); await ph.waitForSelector('[data-prep][aria-pressed="true"]');
    ok((await ph.api('GET', `${C}/sessions/next/nodes`)).b.some(n => n.kind === 'faction' && n.id === sab.id), 'phone: bring the Sabbat into the next session from its ring');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
