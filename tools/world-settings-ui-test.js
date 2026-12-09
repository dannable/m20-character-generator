// Browser test for settings under world roles (WORLDS-PLAN-2026-12-07,
// phase 6): an editor opens a setting's public face from the world page,
// proposes a change to an NPC and a new place; an approver (who doesn't run
// the chronicle) sees them in Needs approval, approves, opens the setting
// itself and an NPC sheet from the world page; the change log tells it; the
// public face works on a phone.
// Usage: node tools/world-settings-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 29000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-settings-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-world-settings-1', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-wset-test' }, stdio: 'pipe' });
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
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  try {
    // The Storyteller: a chronicle with a setting, in a world
    const st = await page({ width: 1440, height: 1000 }, 'st');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-wset-test' })).s === 200, 'the Storyteller signs in');
    const w = (await st.api('POST', '/api/worlds', { name: 'Windy City' })).b;
    const chron = (await st.api('POST', '/api/chronicles', { name: 'Night Shift', year: '1999', world_id: w.id, new_setting: { name: 'Chicago', year: '1999' } })).b;
    const P = `/api/chronicles/${chron.id}/setting`;
    const cam = (await st.api('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', public_text: 'The Prince’s court.', notes: 'Lodin is losing his grip.' })).b;
    const lodin = (await st.api('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam.id, role: 'Prince', public_text: 'Old money.', notes: 'Secretly broke.' })).b;
    await st.api('POST', `${P}/factions`, { name: 'The Hidden Hand', public_text: 'Nobody knows.' });
    const sid = (await st.api('GET', `/api/chronicles/${chron.id}`)).b.setting_id;
    const npc = (await st.api('POST', '/api/characters', { name: 'Lodin (sheet)', character_type: 'mortal', is_npc: true, npc_chronicle_id: chron.id })).b;
    const code = (await st.api('GET', `/api/worlds/${w.id}`)).b.join_code;
    // Reveal the Camarilla and Lodin to everyone
    for (const [kind, id] of [['faction', cam.id], ['cast', lodin.id]]) await st.api('PUT', `${P}/reveals`, { kind, id, everyone: 1 });

    // Editor and approver join
    const ed = await page({ width: 1440, height: 1000 }, 'editor');
    await ed.goto(base + '/'); await ed.api('POST', '/api/auth/signup', { username: 'eddie', email: 'e@example.test', password: 'pw-editor-1' }); await ed.api('POST', `/api/worlds/join/${code}`);
    const ap = await page({ width: 1440, height: 1000 }, 'approver');
    await ap.goto(base + '/'); await ap.api('POST', '/api/auth/signup', { username: 'abby', email: 'a@example.test', password: 'pw-approver-1' }); await ap.api('POST', `/api/worlds/join/${code}`);
    const mem = (await st.api('GET', `/api/worlds/${w.id}`)).b.members;
    await st.api('PUT', `/api/worlds/${w.id}/members/${mem.find(m => m.username === 'eddie').user_id}`, { role: 'editor' });
    await st.api('PUT', `/api/worlds/${w.id}/members/${mem.find(m => m.username === 'abby').user_id}`, { role: 'approver' });

    // ── The editor ──
    await ed.goto(`${base}/worlds/${w.id}`); await ed.waitForSelector(`[data-public-setting="${sid}"]`);
    ok(!(await ed.$(`[data-open-setting="${sid}"]`)) && /propose changes/.test(await ed.textContent('section[aria-labelledby="world-set-h"]')), 'an editor cannot open the setting, but may see what players know');
    await ed.click(`[data-public-setting="${sid}"]`); await ed.waitForSelector('.pf-page');
    const face = await ed.textContent('.pf-page');
    ok(/Camarilla/.test(face) && /Lodin/.test(face) && /Old money/.test(face), 'the public face lists what players have been told');
    ok(!/Hidden Hand/.test(face) && !/Secretly broke/.test(face) && !/losing his grip/.test(face), 'and nothing else');
    ok(ed.url().endsWith(`/worlds/${w.id}/settings/${sid}`), 'it has its own address');
    await ed.shot('public-face');
    await ed.click(`.pf-item[data-kind="cast"][data-id="${lodin.id}"] [data-pf-edit]`); await ed.waitForSelector('#pf-name');
    await ed.fill('#pf-name', 'Prince Lodin'); await ed.fill('#pf-text', 'Old money, older grudges.'); await ed.fill('#pf-msg', 'Session 3');
    await ed.click('#modal-confirm');
    await ed.waitForSelector(`.pf-item[data-kind="cast"][data-id="${lodin.id}"] .wiki-note`);
    ok(true, 'the proposal is sent, and the NPC shows a change waiting');
    await ed.click('[data-pf-new="place"]'); await ed.waitForSelector('#pf-name');
    await ed.fill('#pf-name', 'The Blue Note'); await ed.fill('#pf-text', 'A jazz bar.');
    await ed.click('#modal-confirm'); await wait(400);
    ok((await ed.api('GET', `/api/wiki/${w.id}/proposals`)).b.proposals.length === 2, 'a new place is proposed too');

    // ── The approver ──
    await ap.goto(`${base}/worlds/${w.id}`); await ap.waitForSelector('#world-approvals');
    ok(/2/.test(await ap.textContent('#world-approvals')), 'the approver sees two changes waiting');
    ok(!!(await ap.$(`[data-open-setting="${sid}"]`)) && !!(await ap.$(`[data-open-npc="${npc.id}"]`)), 'and can open the setting and its NPC sheet');
    await ap.click('#world-approvals'); await ap.waitForSelector('.wiki-queue-item');
    await ap.click('.wiki-queue-item:has-text("Prince Lodin")'); await ap.waitForSelector('.wiki-diff');
    const diff = await ap.evaluate(() => ({ add: [...document.querySelectorAll('.wiki-add')].map(x => x.textContent), del: [...document.querySelectorAll('.wiki-del')].map(x => x.textContent) }));
    ok(diff.add.some(x => /Name: Prince Lodin/.test(x)) && diff.del.some(x => /Name: Lodin/.test(x)) && diff.add.some(x => /older grudges/.test(x)), 'the change shows name and what players know, before and after');
    ok(!(await ap.$('[data-act="edit"]')), 'setting changes are approved or turned down as they are');
    await ap.shot('proposal');
    await ap.click('[data-act="approve"]'); await ap.waitForSelector('.wiki-queue-item');
    ok((await ap.$$('.wiki-queue-item')).length === 1, 'approved; one left');
    const row = (await st.api('GET', `${P}`)).b.cast.find(c => c.id === lodin.id);
    ok(row.name === 'Prince Lodin' && row.public_text === 'Old money, older grudges.' && row.notes === 'Secretly broke.', 'the setting has the change, its notes untouched');

    // The approver opens the setting and the NPC sheet
    await ap.goto(`${base}/worlds/${w.id}`); await ap.waitForSelector(`[data-open-setting="${sid}"]`);
    await ap.click(`[data-open-setting="${sid}"]`);
    await ap.waitForFunction(() => /Chicago/.test(document.querySelector('#page-chronicle')?.textContent || document.body.textContent) && location.pathname.startsWith('/settings/'));
    ok(true, 'the approver opens the setting itself');
    await ap.goto(`${base}/worlds/${w.id}`); await ap.waitForSelector(`[data-open-npc="${npc.id}"]`);
    await ap.click(`[data-open-npc="${npc.id}"]`); await ap.waitForSelector('#page-sheet .sheet-trait-name');
    ok(/Lodin \(sheet\)/.test(await ap.textContent('#page-sheet')), 'and the NPC sheet');

    // ── Change log ──
    await st.goto(`${base}/worlds/${w.id}`); await st.waitForSelector('.world-log');
    const log = await st.textContent('.world-log');
    ok(/eddie proposed a change to Prince Lodin in Chicago/.test(log) && /abby approved eddie’s change to Prince Lodin in Chicago/.test(log), 'the change log tells it');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'eddie', password: 'pw-editor-1' });
    await ph.goto(`${base}/worlds/${w.id}/settings/${sid}`); await ph.waitForSelector('.pf-item');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone');
    await ph.shot('public-face');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
