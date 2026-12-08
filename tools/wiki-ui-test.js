// End-to-end test for a world's own encyclopedia (WORLDS-PLAN-2026-12-07,
// phase 4): an owner edits a page with a Storytellers-only section; an editor
// proposes a change and a new page; the owner reviews the diff and approves
// (once straight, once after editing); history and restore; a participant
// reads without edit buttons or secrets; the world page links and change log;
// switching back to the books; the side panel follows the world; phones.
// Usage: node tools/wiki-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 27000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-wiki-ui-123', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-wiki-test' }, stdio: 'pipe' });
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
    p.entry = async (title) => { await p.waitForFunction(t => (document.querySelector('#codex-entry .codex-entry-title')?.textContent || '').includes(t), title); };
    return p;
  };
  try {
    // Owner
    const st = await page({ width: 1500, height: 1000 }, 'owner');
    await st.goto(base + '/');
    ok((await st.api('POST', '/api/auth/login', { username: 'st', password: 'pw-wiki-test' })).s === 200, 'owner signs in');
    const w = (await st.api('POST', '/api/worlds', { name: 'Windy City' })).b;
    const code = (await st.api('GET', `/api/worlds/${w.id}`)).b.join_code;
    // Editor and participant join
    const ed = await page({ width: 1500, height: 1000 }, 'editor');
    await ed.goto(base + '/');
    await ed.api('POST', '/api/auth/signup', { username: 'eddie', email: 'e@example.test', password: 'pw-editor-1' });
    await ed.api('POST', `/api/worlds/join/${code}`);
    const pa = await page({ width: 1500, height: 1000 }, 'player');
    await pa.goto(base + '/');
    await pa.api('POST', '/api/auth/signup', { username: 'pat', email: 'p@example.test', password: 'pw-player-1' });
    await pa.api('POST', `/api/worlds/join/${code}`);
    const members = (await st.api('GET', `/api/worlds/${w.id}`)).b.members;
    const eddie = members.find(m => m.username === 'eddie');
    ok((await st.api('PUT', `/api/worlds/${w.id}/members/${eddie.user_id}`, { role: 'editor' })).s === 200, 'eddie becomes an editor');

    // ── Owner edits Lucky ──
    await st.goto(`${base}/worlds/${w.id}`);
    await st.waitForSelector('#world-codex');
    await st.click('#world-codex');
    await st.waitForSelector('.codex-hit');
    ok(/Windy City: Encyclopedia/.test(await st.textContent('.codex-title')) && st.url().endsWith(`/worlds/${w.id}/encyclopedia`), 'the world page opens its encyclopedia');
    ok(await st.$eval('#codex-world', s => s.selectedOptions[0].textContent) === 'Windy City', 'the switcher shows the world');
    await st.fill('#codex-q', 'lucky'); await st.waitForFunction(() => /^Lucky$/.test(document.querySelector('.codex-hit-title')?.textContent || ''));
    await st.click('.codex-hit'); await st.entry('Lucky');
    ok(/As in the books/.test(await st.textContent('.wiki-banner')), 'an untouched page says it follows the books');
    await st.click('[data-wiki="edit"]');
    await st.waitForSelector('#wiki-form');
    await st.fill('#wiki-summary', 'House rule: once per chapter, not per story.');
    await st.fill('#wiki-secret', 'The Prince is secretly Lucky too.');
    await st.fill('#wiki-msg', 'House rule');
    await st.click('#wiki-form button[type="submit"]');
    await st.waitForSelector('.wiki-banner.is-changed');
    ok(/Changed in this world/.test(await st.textContent('.wiki-banner')) && /House rule: once per chapter/.test(await st.textContent('.codex-summary')), 'saving changes the page at once');
    ok(/secretly Lucky/.test(await st.textContent('.codex-secret')), 'the owner sees the Storytellers-only section');
    await st.shot('edited');

    // ── Editor proposes ──
    await ed.goto(`${base}/worlds/${w.id}/encyclopedia/merit%3Alucky`);
    await ed.entry('Lucky');
    ok(!(await ed.$('.codex-secret')) && !/secretly/.test(await ed.textContent('#codex-entry')), 'the editor does not see the secret');
    ok(/Propose a change/.test(await ed.textContent('[data-wiki="edit"]')), 'the editor’s button says Propose');
    await ed.click('[data-wiki="edit"]'); await ed.waitForSelector('#wiki-form');
    ok(!(await ed.$('#wiki-secret')) && /approver will look/.test(await ed.textContent('#wiki-form')), 'the editor’s form has no secret field and says it will wait');
    await ed.fill('#wiki-summary', 'House rule: once per chapter.');
    await ed.fill('#wiki-msg', 'Shorter');
    await ed.click('#wiki-form button[type="submit"]');
    await ed.waitForSelector('.wiki-waiting');
    ok(/1 change waiting/.test(await ed.textContent('.wiki-waiting')) && /not per story/.test(await ed.textContent('.codex-summary')), 'the page waits, unchanged, with the proposal noted');
    // a new page
    await ed.click('#codex-new-page'); await ed.waitForSelector('#wiki-type');
    await ed.fill('#wiki-title', 'House Rules'); await ed.fill('#wiki-body', 'We use **these**:\n\n- Lucky once per chapter\n- See [[Lucky]]');
    await ed.click('#wiki-form button[type="submit"]');
    await ed.waitForFunction(() => /approval/i.test(document.querySelector('#codex-approvals')?.textContent || '') && document.querySelector('#codex-approvals .codex-badge')?.textContent === '2');
    ok(true, 'the new page waits too; Needs approval counts 2');

    // ── Owner reviews ──
    await st.goto(`${base}/worlds/${w.id}`); await st.waitForSelector('#world-approvals');
    ok(/2/.test(await st.textContent('#world-approvals')), 'the world page says 2 changes need approval');
    await st.click('#world-approvals'); await st.waitForSelector('.wiki-queue-item');
    ok((await st.$$('.wiki-queue-item')).length === 2 && st.url().endsWith(`/worlds/${w.id}/approvals`), 'Needs approval lists both');
    await st.click('.wiki-queue-item:has-text("Lucky")'); await st.waitForSelector('.wiki-diff');
    const dif = await st.evaluate(() => ({ add: [...document.querySelectorAll('.wiki-add')].map(x => x.textContent), del: [...document.querySelectorAll('.wiki-del')].map(x => x.textContent) }));
    ok(dif.add.some(x => /once per chapter\.$/.test(x)) && dif.del.some(x => /not per story/.test(x)), 'the diff shows the line removed and added');
    ok(!dif.del.some(x => /secretly/.test(x)), 'the Storytellers-only section is not shown as removed (approving keeps it)');
    await st.shot('proposal');
    await st.click('[data-act="approve"]'); await st.entry('Lucky');
    ok(/once per chapter\.$/.test((await st.textContent('.codex-summary')).trim()) && /secretly Lucky/.test(await st.textContent('.codex-secret')), 'approved: the change is in, the secret kept');
    await st.click('#codex-approvals'); await st.waitForSelector('.wiki-queue-item');
    await st.click('.wiki-queue-item'); await st.waitForSelector('[data-act="edit"]');
    await st.click('[data-act="edit"]'); await st.waitForSelector('#wiki-form');
    await st.fill('#wiki-title', 'Table Rules');
    await st.click('#wiki-form button[type="submit"]'); await st.entry('Table Rules');
    ok(/Added in this world/.test(await st.textContent('.wiki-banner')) && await st.$eval('.codex-text ul li strong, .codex-text strong', e => !!e), 'edit-then-approve makes the page, with its markdown');
    await st.click('.codex-text [data-wikilink="Lucky"]'); await st.entry('Lucky');
    ok(true, 'a [[link]] opens the page it names');

    // ── History and restore ──
    await st.click('[data-wiki="history"]'); await st.waitForSelector('.wiki-history li');
    ok((await st.$$('.wiki-history li')).length === 2 && /eddie/.test(await st.textContent('.wiki-history')), 'history lists both changes, crediting eddie');
    await st.click('.wiki-history li:last-child [data-rev]'); await st.waitForSelector('.wiki-diff');
    ok(/compared with the book/.test(await st.textContent('#codex-entry')), 'the first change is compared with the book');
    await st.click('#wiki-rev-back'); await st.waitForSelector('[data-restore]');
    await st.click('[data-restore]'); await st.entry('Lucky');
    ok(/not per story/.test(await st.textContent('.codex-summary')), 'restoring brings the earlier wording back');

    // ── Participant ──
    await pa.goto(`${base}/worlds/${w.id}/encyclopedia/merit%3Alucky`); await pa.entry('Lucky');
    ok(!(await pa.$('[data-wiki="edit"]')) && !(await pa.$('.codex-secret')) && /not per story/.test(await pa.textContent('.codex-summary')), 'a participant reads this world’s version, with no edit buttons or secrets');
    await pa.goto(`${base}/worlds/${w.id}`); await pa.waitForSelector('.world-log');
    const logText = await pa.textContent('.world-log');
    ok(/approved eddie’s change to Lucky/.test(logText) && /restored an earlier version of Lucky/.test(logText), 'the change log tells the story');
    await pa.click('.world-log-page'); await pa.waitForSelector('#codex-entry .codex-entry-title');
    ok(true, 'its page names link into the encyclopedia');

    // ── Back to the books; the side panel follows the world ──
    await st.selectOption('#codex-world', '');
    await st.waitForFunction(() => document.querySelector('.codex-title')?.textContent === 'Encyclopedia');
    const book = await st.api('GET', '/api/codex/entry/merit:lucky');
    await st.goto(`${base}/encyclopedia/merit%3Alucky`); await st.entry('Lucky');
    ok(!(await st.$('.wiki-banner')) && (await st.textContent('.codex-summary')).trim() === book.b.summary.trim(), 'switching to the books shows the book’s Lucky');
    await st.goto(`${base}/worlds/${w.id}/encyclopedia`); await st.waitForSelector('.codex-hit');
    await st.click('#nav-codex-panel'); await st.waitForSelector('#codex-panel:not([hidden])');
    ok(await st.textContent('.codex-panel-title') === 'Windy City', 'the side panel reads the chosen world');
    await st.fill('#codex-panel-q', 'table rules');
    ok(await st.waitForFunction(() => /Table Rules/.test(document.querySelector('.codex-panel-hit')?.textContent || ''), null, { timeout: 8000 }).then(() => true, () => false), 'and finds its pages');
    await st.click('#codex-panel-close');

    // ── Phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'eddie', password: 'pw-editor-1' });
    await ph.goto(`${base}/worlds/${w.id}/encyclopedia/merit%3Alucky`); await ph.entry('Lucky');
    ok(await ph.over() <= 0, 'no sideways scroll on a phone entry');
    await ph.click('[data-wiki="edit"]'); await ph.waitForSelector('#wiki-form');
    ok(await ph.over() <= 0, 'or in the phone form');
    await ph.shot('form');

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  if (fails && out) console.log(out.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
