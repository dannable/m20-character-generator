// End-to-end test for UX pass 4C: Advancement rows on phones, the Free Edit
// section jump list and identity dropdowns, and the Grimoire (opened from a
// sheet, paginated, Nephandi rotes last, one-row filters on desktop).
// Usage: node tools/freeedit-grimoire-ui-test.js [app dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here)
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'freeedit-grimoire-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-4c-ui', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-4c-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await wait(200); }

  const browser = await chromium.launch();
  const errors = [];
  let state;
  const page = async (viewport, label, mobile = false) => {
    const ctx = await browser.newContext({ viewport, storageState: state, hasTouch: mobile, isMobile: mobile });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.active = () => p.evaluate(() => document.querySelector('.page.active')?.id);
    p.noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    return p;
  };
  try {
    const desk = await page({ width: 1280, height: 800 }, 'desk');
    await desk.goto(base + '/');
    ok((await desk.api('POST', '/api/auth/login', { username: 'st', password: 'pw-4c-test' })).s === 200, 'signs in');
    state = await desk.context().storageState();

    const mage = (await desk.api('POST', '/api/characters', {
      name: 'Mira Vance', character_type: 'awakened', is_draft: 0,
      affiliation: 'Traditions', tradition: 'Verbena', essence: 'Pattern', affinity_sphere: 'Forces ',
      strength: 2, dexterity: 3, stamina: 2, charisma: 2, manipulation: 2, appearance: 2, perception: 3, intelligence: 2, wits: 3,
      talents: { alertness: 2 }, skills: {}, knowledges: { occult: 3 },
      spheres: { forces: 3, prime: 2, life: 1 }, arete: 3, willpower: 6,
    })).b;
    ok(!!mage.id, 'a Mage to work with');
    ok((await desk.api('POST', `/api/characters/${mage.id}/xp/award`, { amount: 60, note: 'test' })).s === 200, 'XP awarded');
    const fallen = (await desk.api('POST', '/api/characters', {
      name: 'Saul Crane', character_type: 'awakened', is_draft: 0, affiliation: 'Nephandi', tradition: 'Infernalists',
      spheres: { entropy: 3, mind: 2 }, arete: 3, willpower: 5,
    })).b;
    ok(!!fallen.id, 'a Fallen character to compare');

    // ── 1. Advancement rows on a phone ──
    const ph = await page({ width: 390, height: 844 }, 'phone', true);
    await ph.goto(`${base}/c/${mage.id}/advance`); await ph.waitForSelector('.adv-dot-row'); await wait(400);
    const adv = await ph.evaluate(() => {
      const bad = [];
      const rows = [...document.querySelectorAll('.adv-dot-row')];
      const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      for (const r of rows) {
        const rb = r.getBoundingClientRect();
        const parts = [...r.children].filter(e => e.offsetParent && getComputedStyle(e).display !== 'none').map(e => ({ cls: e.className, b: e.getBoundingClientRect() }));
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i].b;
          if (p.left < rb.left - 1 || p.right > rb.right + 1) bad.push(`${r.textContent.trim().slice(0, 20)}: ${parts[i].cls} leaves the row`);
          for (let j = i + 1; j < parts.length; j++) if (hit(p, parts[j].b)) bad.push(`${r.textContent.trim().slice(0, 20)}: ${parts[i].cls} overlaps ${parts[j].cls}`);
        }
        // the name has its own line; the dots and the Raise button share the next
        const name = r.querySelector('.adv-trait-name').getBoundingClientRect();
        const dots = r.querySelector('.dots').getBoundingClientRect();
        const btn = r.querySelector('.adv-raise-btn');
        if (dots.top < name.bottom - 1) bad.push(`${r.textContent.trim().slice(0, 20)}: dots beside the name`);
        if (btn) { const bb = btn.getBoundingClientRect(); if (bb.top > dots.bottom || bb.bottom < dots.top) bad.push(`${r.textContent.trim().slice(0, 20)}: Raise not level with the dots`); }
      }
      return { n: rows.length, bad };
    });
    ok(adv.n > 20, `Advancement has trait rows (${adv.n})`);
    ok(!adv.bad.length, `phone Advancement rows: no overlap, nothing outside the row${adv.bad.length ? ' — ' + adv.bad.slice(0, 4).join('; ') : ''}`);
    ok(await ph.noSideScroll(), 'no sideways scroll on phone Advancement');
    await desk.goto(`${base}/c/${mage.id}/advance`); await desk.waitForSelector('.adv-dot-row');
    ok(await desk.evaluate(() => getComputedStyle(document.querySelector('.adv-dot-row')).display === 'flex'), 'desktop Advancement rows keep their flex layout');

    // ── 2. Free Edit: jump list + dropdowns ──
    await desk.goto(`${base}/c/${mage.id}/edit`); await desk.waitForSelector('#fe-jump .fe-jump-link'); await wait(300);
    const labels = await desk.$$eval('#fe-jump .fe-jump-link', bs => bs.map(b => b.textContent.trim()));
    ok(['Identity', 'Attributes', 'Abilities', 'Spheres', 'Merits & Flaws'].every(l => labels.includes(l)), `jump list names the sections (${labels.join(', ')})`);
    ok(await desk.$eval('#fe-jump', n => getComputedStyle(n).position === 'sticky'), 'the jump list is sticky');
    await desk.click('#fe-jump .fe-jump-link[data-target="fe-sec-spheres"]'); await wait(1200);
    const j = await desk.evaluate(() => ({
      top: document.getElementById('fe-sec-spheres').getBoundingClientRect().top,
      stick: parseInt(getComputedStyle(document.getElementById('page-free-edit')).getPropertyValue('--fe-stick-top'), 10),
      active: document.querySelector('.fe-jump-link.active')?.dataset.target,
      current: document.querySelector('.fe-jump-link[aria-current]')?.dataset.target,
    }));
    ok(j.top >= j.stick - 2 && j.top < j.stick + 80, `Spheres jumps to just under the sticky bars (top ${Math.round(j.top)}, bars ${j.stick})`);
    ok(j.active === 'fe-sec-spheres' && j.current === 'fe-sec-spheres', 'the current section is highlighted');
    await desk.evaluate(() => window.scrollTo(0, 0)); await wait(400);
    ok(await desk.$eval('.fe-jump-link.active', b => b.dataset.target) !== 'fe-sec-spheres', 'the highlight follows the scroll');
    ok(await desk.$eval('#free-edit-toolbar', t => t.getBoundingClientRect().top >= document.getElementById('app-header').getBoundingClientRect().bottom - 1), 'the toolbar sits under the app header, not beneath it');

    const sel = await desk.evaluate(() => {
      const box = document.querySelector('[data-fe-choice="essence"] .fe-choice-custom');
      return {
        aff: document.getElementById('fe-choice-affiliation').value,
        trad: document.getElementById('fe-choice-tradition').value,
        ess: document.getElementById('fe-choice-essence').value,
        essBox: { hidden: box.hidden, v: box.value },
        aSph: document.getElementById('fe-choice-affinity_sphere').value,
      };
    });
    ok(sel.aff === 'Traditions' && sel.trad === 'Verbena', 'Affiliation and Tradition open on their dropdown entries');
    ok(sel.aSph === 'forces', 'an Affinity Sphere stored as "Forces " still selects Forces');
    ok(sel.ess === '__custom__' && !sel.essBox.hidden && sel.essBox.v === 'Pattern', 'a value outside the list (Essence "Pattern") opens on Custom… with its text');
    await desk.selectOption('#fe-choice-affinity_sphere', 'life');
    await desk.selectOption('#fe-choice-tradition', '__custom__');
    ok(await desk.evaluate(() => document.activeElement?.matches('[data-fe-choice="tradition"] .fe-choice-custom')), 'Custom… reveals and focuses the text box');
    await desk.fill('[data-fe-choice="tradition"] .fe-choice-custom', 'Order of the Rose');
    await desk.click('#fe-save-btn'); await wait(1500);
    let saved = (await desk.api('GET', `/api/characters/${mage.id}`)).b;
    ok(saved.affinity_sphere === 'life' && saved.tradition === 'Order of the Rose' && saved.essence === 'Pattern' && saved.affiliation === 'Traditions',
      `dropdown and Custom… values save, untouched custom values survive (${saved.affinity_sphere}, ${saved.tradition}, ${saved.essence})`);
    await desk.goto(`${base}/c/${mage.id}/edit`); await desk.waitForSelector('#fe-choice-tradition');
    await desk.selectOption('#fe-choice-affiliation', 'Technocracy'); await wait(300);
    const conv = await desk.$$eval('#fe-choice-tradition option', os => os.map(o => o.value));
    ok(conv.includes('Iteration X') && !conv.includes('Verbena'), 'changing Affiliation swaps the Tradition list for Conventions');
    ok(await desk.$eval('#fe-choice-tradition', s => s.value) === '__custom__', 'a custom Tradition is kept across the swap');
    await desk.selectOption('#fe-choice-tradition', 'Iteration X');
    await desk.click('#fe-save-btn'); await wait(1500);
    saved = (await desk.api('GET', `/api/characters/${mage.id}`)).b;
    ok(saved.affiliation === 'Technocracy' && saved.tradition === 'Iteration X', 'the Convention picked after the swap saves');
    // put her back for the Grimoire checks
    await desk.api('PUT', `/api/characters/${mage.id}`, { affiliation: 'Traditions', tradition: 'Verbena' });

    await ph.goto(`${base}/c/${mage.id}/edit`); await ph.waitForSelector('#fe-jump .fe-jump-link'); await wait(300);
    const strip = await ph.$eval('#fe-jump .fe-jump-list', l => ({ dir: getComputedStyle(l).flexDirection, scrolls: l.scrollWidth > l.clientWidth }));
    ok(strip.dir === 'row' && strip.scrolls, 'on a phone the jump list is a horizontal strip');
    await ph.click('#fe-jump .fe-jump-link[data-target="fe-sec-abilities"]'); await wait(1200);
    const pj = await ph.evaluate(() => ({ top: document.getElementById('fe-sec-abilities').getBoundingClientRect().top, nav: document.getElementById('fe-jump').getBoundingClientRect().bottom }));
    ok(pj.top >= pj.nav - 2 && pj.top < pj.nav + 60, 'phone jump lands the section under the strip');
    ok(await ph.noSideScroll(), 'no sideways scroll on phone Free Edit');

    // ── 3. Grimoire ──
    await desk.goto(`${base}/c/${mage.id}`); await desk.waitForSelector('.sheet-grimoire-link');
    await desk.click('.sheet-grimoire-link'); await desk.waitForSelector('tr.grimoire-row'); await wait(500);
    const g = await desk.evaluate(() => ({
      page: document.querySelector('.page.active')?.id,
      banner: document.getElementById('grimoire-char-banner')?.textContent || '',
      castable: document.getElementById('grimoire-castable')?.checked,
      rows: document.querySelectorAll('tr.grimoire-row').length,
      notCastable: document.querySelectorAll('tr.grimoire-row.not-castable').length,
      spheres: Grimoire.state.charSpheres,
      total: Grimoire.state.total,
    }));
    ok(g.page === 'page-grimoire', 'Open in Grimoire opens the Grimoire');
    ok(/Mira Vance/.test(g.banner) && /Forces/.test(g.banner) && /Prime/.test(g.banner), "the banner names the character and her Spheres");
    ok(g.castable && g.spheres && g.spheres.forces === 3 && g.spheres.prime === 2, "the character's Spheres are the filter (castable only)");
    ok(g.rows > 0 && g.rows <= 30 && g.notCastable === 0, `only rotes she can cast, one page at a time (${g.rows} of ${g.total})`);
    await desk.click('#grimoire-char-toggle'); await wait(1200);
    const all = await desk.evaluate(() => ({ total: Grimoire.state.total, rows: document.querySelectorAll('tr.grimoire-row').length }));
    ok(all.total > g.total && all.rows === 30, `Show all rotes lifts the filter, still 30 a page (${all.total})`);

    await desk.goto(`${base}/grimoire`); await desk.waitForSelector('tr.grimoire-row'); await wait(400);
    const p1 = await desk.evaluate(() => ({ rows: document.querySelectorAll('tr.grimoire-row').length, pages: Grimoire.state.pages,
      factions: [...document.querySelectorAll('.grimoire-faction')].map(e => e.textContent), pager: !!document.querySelector('.grimoire-pagination .grimoire-page-btn') }));
    ok(p1.rows === 30 && p1.pages > 10 && p1.pager, `30 rows a page with page controls (${p1.pages} pages)`);
    ok(!p1.factions.includes('Nephandi'), 'no Nephandi rotes on the first page');
    await desk.evaluate(() => Grimoire.setPage(Grimoire.state.pages)); await wait(1200);
    const last = await desk.$$eval('.grimoire-faction', es => es.map(e => e.textContent));
    ok(last.length && last[last.length - 1] === 'Nephandi', 'Nephandi rotes sort last');
    await desk.evaluate(() => Grimoire.setPage(2)); await wait(900);
    ok(await desk.evaluate(() => document.querySelector('.grimoire-page-btn.active')?.textContent === '2'), 'page 2 is marked current');
    await desk.selectOption('#grimoire-page-size', '50'); await wait(1200);
    ok(await desk.$$eval('tr.grimoire-row', r => r.length) === 50, 'the page-size select switches to 50 rows');
    await desk.selectOption('#grimoire-page-size', '30'); await wait(1000);
    const fb = await desk.evaluate(() => {
      const kids = [...document.querySelector('.grimoire-filter-bar').children].filter(e => e.offsetParent);
      const tops = kids.map(k => k.getBoundingClientRect()); const mid = r => (r.top + r.bottom) / 2;
      return { n: kids.length, spread: Math.max(...tops.map(mid)) - Math.min(...tops.map(mid)) };
    });
    ok(fb.n >= 5 && fb.spread < 6, `filters fit on one row at 1280px (${fb.n} controls)`);

    await desk.goto(`${base}/c/${fallen.id}`); await desk.waitForSelector('.sheet-grimoire-link');
    await desk.click('.sheet-grimoire-link'); await desk.waitForSelector('#grimoire-char-toggle');
    await desk.click('#grimoire-char-toggle'); await wait(1200);
    const ff = await desk.$$eval('.grimoire-faction', es => es.map(e => e.textContent));
    ok(ff[0] === 'Nephandi', 'for one of the Fallen the Nephandi rotes are not pushed last');

    await ph.goto(`${base}/grimoire`); await ph.waitForSelector('tr.grimoire-row'); await wait(300);
    ok(await ph.$eval('#grimoire-filter-drawer', d => getComputedStyle(d).display === 'none'), 'phone filters start folded');
    await ph.click('#grimoire-filter-toggle');
    ok(await ph.$eval('#grimoire-filter-drawer', d => getComputedStyle(d).display !== 'none'), 'the phone filter toggle opens them');
    ok(await ph.$$eval('tr.grimoire-row', r => r.length) === 30, 'phone Grimoire is paginated too');
    ok(await ph.noSideScroll(), 'no sideways scroll on the phone Grimoire');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out.slice(-2000));
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
