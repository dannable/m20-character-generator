// End-to-end UI test for the creator's "?" badges (2026-12-13): hovering
// shows one summary (no second, native tooltip), in a readable font and not in
// small caps; clicking opens the trait's encyclopedia entry in the side panel;
// on a phone the first tap shows the summary and the second opens the entry.
// Usage: node tools/tip-popups-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tip-popups-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-tip-popups-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-setting-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const mkPage = async (label, viewport) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    page.on('dialog', d => d.accept());
    page.api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    page.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${label}-${n}.png`), fullPage: true }); } };
    return page;
  };
  try {
    for (const [label, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) {
      const st = await mkPage(`${label}/st`, viewport);
      if (label === 'mobile') await st.context().close();
      const ctx = label === 'mobile' ? await browser.newContext({ viewport, hasTouch: true, isMobile: true }) : null;
      const p = ctx ? await ctx.newPage() : st;
      if (ctx) { p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`)); p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } }; }
      await p.goto(base + '/');
      await p.evaluate(() => fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'st', password: 'pw-setting-test' }) }));
      await p.reload(); await p.waitForFunction(() => typeof App !== 'undefined' && !!App.currentUser && typeof CodexPanel !== 'undefined' && !!CodexPanel._titles, null, { timeout: 15000 });
      await p.evaluate(() => App.newCharacterOfType('awakened'));
      await p.waitForTimeout(300);

      // ── Step II: an attribute's "?" ──
      await p.evaluate(() => Creator.goToStep(Creator._steps().findIndex(s => s.id === 'attributes')));
      const tip = '.attr-row .attr-name .info-tip';
      await p.waitForSelector(tip);
      const font = await p.$eval(tip, t => { const a = getComputedStyle(t, '::after'), n = getComputedStyle(t.parentElement); return { caps: a.fontVariantCaps, tt: a.textTransform, fam: a.fontFamily, nameFam: n.fontFamily, nameCaps: n.fontVariantCaps }; });
      ok(font.caps === 'normal' && font.tt === 'none' && /Source Sans/.test(font.fam), `${label}: the summary isn’t in small caps, in a plain sans (${font.fam.split(',')[0]})`);
      ok(/Source Sans/.test(font.nameFam) && font.nameCaps === 'normal', `${label}: so is the trait name`);
      if (label === 'desktop') {
        await p.hover(tip); await p.waitForTimeout(150);
        ok(await p.$eval(tip, t => getComputedStyle(t, '::after').display === 'block' && !t.title && !t.closest('[title]')), `${label}: hovering shows the summary, with no second (native) tooltip`);
        ok(await p.$eval(tip, t => t.classList.contains('has-entry') && /full entry/.test(getComputedStyle(t, '::after').content)), `${label}: it says a click opens the full entry`);
        const under = await p.$$eval('.attr-row .attr-name .info-tip', ts => { const i = ts.findIndex(t => t.matches(':hover')), z = t => +getComputedStyle(t).zIndex || 0; return i >= 0 && ts.every((t, j) => j === i || z(t) < z(ts[i])); });
        ok(under, `${label}: the open summary covers the other "?" badges`);
        await p.shot('1-hover');
        const name = await p.$eval(tip, t => CodexPanel._ownText(t.parentElement));
        await p.click(tip);
        await p.waitForSelector('.codex-panel:not([hidden]) .codex-entry-title', { timeout: 8000 });
        const title = await p.textContent('.codex-entry-title');
        ok(title.trim().toLowerCase().startsWith(name.toLowerCase()), `${label}: clicking opens its encyclopedia entry (${name} → ${title.trim()})`);
        await p.shot('2-entry');
        await p.evaluate(() => CodexPanel.close());
      } else {
        await p.tap(tip); await p.waitForTimeout(200);
        ok(await p.$eval(tip, t => t.classList.contains('open')) && !(await p.isVisible('.codex-panel .codex-entry-title')), `${label}: the first tap shows the summary`);
        await p.shot('1-tap');
        await p.tap(tip);
        await p.waitForSelector('.codex-panel:not([hidden]) .codex-entry-title', { timeout: 8000 });
        ok(true, `${label}: the second tap opens the entry`);
        await p.evaluate(() => CodexPanel.close());
      }

      // ── Step VII: a merit's "?" ──
      await p.evaluate(() => Creator.goToStep(Creator._steps().findIndex(s => s.id === 'finishing')));
      await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      await p.waitForSelector('#fb-merits .mf-card .mf-info-tip');
      const mt = await p.$$eval('#fb-merits .mf-card .mf-info-tip', ts => ts.map((t, i) => ({ i, title: t.getAttribute('title') })).slice(0, 3));
      ok(mt.every(t => !t.title), `${label}: merits’ “?” has no native tooltip`);
      const target = await p.evaluate(() => {
        const t = [...document.querySelectorAll('#fb-merits .mf-card .mf-info-tip')].find(x => TapToggle.entryFor(x));
        if (!t) return null; t.id = 'tip-under-test'; return CodexPanel._ownText(t.closest('.mf-card').querySelector('.mf-card-name'));
      });
      ok(!!target, `${label}: merits have entries to open (${target})`);
      if (target) {
        const before = await p.$$eval('#fb-merits .mf-card.mf-active', cs => cs.length);
        // to mid-screen: at the top edge a sticky category header covers it
        await p.waitForTimeout(600);   // let the step change's smooth scroll finish first
        await p.waitForFunction(() => {
          const t = document.getElementById('tip-under-test'); let r = t.getBoundingClientRect();
          if (r.top > 120 && r.bottom < innerHeight - 120) return true;
          window.scrollTo({ top: scrollY + r.top - innerHeight / 2, behavior: 'instant' });
          r = t.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 120;
        }, null, { timeout: 8000, polling: 200 });
        if (label === 'mobile') {
          // Tap where it is on screen (Playwright's own tap re-scrolls it under the fixed header)
          const at = await p.evaluate(() => { const r = document.getElementById('tip-under-test').getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return { x, y, top: document.elementFromPoint(x, y)?.id, what: document.elementFromPoint(x, y)?.className }; });
          ok(at.top === 'tip-under-test', `${label}: the merit’s “?” isn’t covered on screen (${at.top || at.what || 'nothing'} on top)`);
          await p.touchscreen.tap(at.x, at.y); await p.waitForTimeout(200); await p.touchscreen.tap(at.x, at.y);
        } else await p.click('#tip-under-test');
        await p.waitForSelector('.codex-panel:not([hidden]) .codex-entry-title', { timeout: 8000 });
        ok((await p.textContent('.codex-entry-title')).toLowerCase().includes(target.toLowerCase()), `${label}: clicking a merit’s “?” opens its entry`);
        ok((await p.$$eval('#fb-merits .mf-card.mf-active', cs => cs.length)) === before, `${label}: …without taking the merit`);
        ok(!(await p.isVisible('#modal-overlay[style*="flex"]')), `${label}: …and no dialog on top`);
        await p.shot('3-merit-entry');
      }
      await (ctx || st.context()).close();
    }
  } catch (e) { fails++; console.error(e); }
  ok(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (fails) console.log(out.split('\n').slice(-15).join('\n'));
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
