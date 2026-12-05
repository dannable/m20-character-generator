// End-to-end test for the sheet pass (UX-PASS-PLAN-2026-12-04.md, part 4B):
// the toolbar (Back | Advancement | Edit | Share | ⋯ menu) and its keyboard
// handling, empty optional sections collapsed behind "＋ Add" (and still saving
// in place), the read-only shared view, the print stylesheet, and the PDF
// printing secondary abilities by name.
// Usage: node tools/sheet-ux-ui-test.js [app dir]
// (needs playwright; NODE_PATH=/path/to/node_modules if it is not installed here;
//  the PDF check uses pdftotext when it is on the PATH)
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const PORT = 19000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-ux-ui-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-sheet-ux', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-sheet-test' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const contexts = [];
  const page = async (viewport, label, opts = {}) => {
    const ctx = opts.ctx || await browser.newContext({ viewport, hasTouch: viewport.width < 800 });
    if (!opts.ctx) contexts.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.dismiss());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    return p;
  };
  const focused = p => p.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.trim());

  try {
    const pl = await page({ width: 1280, height: 800 }, 'player');
    await pl.goto(base + '/');
    ok((await pl.api('POST', '/api/auth/signup', { username: 'mira', email: 'mira@example.test', password: 'pw-player' })).s === 201, 'player signs up');
    const mira = (await pl.api('POST', '/api/characters', {
      name: 'Mira Vance', character_type: 'awakened', is_draft: 0, affiliation: 'Traditions', tradition: 'Verbena',
      talents: { alertness: 2, animalKinship: 2 }, skills: { crafts: 1 }, knowledges: { occult: 2 },
      resonance: [{ description: '', flavor: '', rating: 1 }],
    })).b;
    ok(!!mira.id, 'player has a character');
    const mortal = (await pl.api('POST', '/api/characters', { name: 'Gus Hale', character_type: 'mortal', is_draft: 0 })).b;

    // ── Toolbar ──
    await pl.goto(`${base}/c/${mira.id}`); await pl.waitForSelector('#sheet-adv-btn');
    const order = await pl.$$eval('.sheet-toolbar button:not([role="menuitem"])', bs => bs.filter(b => b.offsetParent).map(b => b.textContent.replace(/\s+/g, ' ').trim()));
    ok(/Back/.test(order[0]) && /^Advancement XP 0$/.test(order[1]) && order[2] === 'Edit' && order[3] === 'Share' && /More|⋯/.test(order[4]),
      `toolbar reads Back | Advancement (XP n) | Edit | Share | ⋯ (${order.join(' | ')})`);
    ok(await pl.$eval('#sheet-adv-btn', b => b.classList.contains('btn-primary')), 'Advancement is the primary (gold) button');
    const more = '#sheet-more-btn';
    ok(await pl.getAttribute(more, 'aria-haspopup') === 'menu' && await pl.getAttribute(more, 'aria-expanded') === 'false', 'the ⋯ button is a closed menu button');
    ok(await pl.isHidden('#sheet-more-menu'), 'the menu starts hidden');
    await pl.focus(more); await pl.keyboard.press('Enter');
    ok(await pl.getAttribute(more, 'aria-expanded') === 'true', 'Enter opens the menu');
    ok(await focused(pl) === 'Download PDF sheet', 'focus moves to the first item, "Download PDF sheet"');
    const items = await pl.$$eval('#sheet-more-menu [role="menuitem"]', xs => xs.filter(x => x.offsetParent).map(x => x.textContent.trim()));
    ok(JSON.stringify(items) === JSON.stringify(['Download PDF sheet', 'Export to Obsidian', 'Print', 'Give to another player…', 'Delete character']), `menu items in order (${items.join(', ')})`);
    ok(await pl.$eval('#sheet-more-menu [data-sheet-act="delete"]', d => d.classList.contains('sheet-menu-danger') && !!d.previousElementSibling?.matches('[role="separator"]')),
      'Delete sits apart at the bottom, marked as destructive');
    await pl.keyboard.press('ArrowDown');
    ok(await focused(pl) === 'Export to Obsidian', 'ArrowDown moves through the items');
    await pl.keyboard.press('End');
    ok(await focused(pl) === 'Delete character', 'End jumps to the last item');
    await pl.keyboard.press('Escape');
    ok(await pl.isHidden('#sheet-more-menu') && await focused(pl) === 'sheet-more-btn', 'Escape closes the menu and returns focus to the button');
    await pl.click(more); await pl.click('#sheet-more-menu [data-sheet-act="delete"]'); await pl.waitForTimeout(200);
    ok(await pl.isVisible('#modal-overlay'), 'Delete from the menu asks for confirmation');
    await pl.keyboard.press('Escape'); await pl.waitForTimeout(100);
    await pl.click(more); await pl.mouse.click(5, 400);
    ok(await pl.isHidden('#sheet-more-menu'), 'a click outside closes the menu');

    // ── Empty optional sections ──
    const collapsed = sel => pl.$eval(sel, b => b.classList.contains('sheet-band-collapsed'));
    ok(await collapsed('.sheet-description-band') && await collapsed('.sheet-combat-band') && await collapsed('.sheet-gear-band'),
      'empty Description, Combat and Gear collapse to one line');
    ok(!(await pl.isVisible('#sheet-motiv-input')) && !(await pl.isVisible('#sheet-desc-input')) && !(await pl.isVisible('.sheet-bio-input')),
      'empty description fields are hidden');
    ok(!(await pl.$('.sheet-resonance-item')), 'a blank stored resonance row is not shown as an empty input');
    const bandH = await pl.$eval('.sheet-combat-band', b => b.getBoundingClientRect().height);
    ok(bandH < 60, `a collapsed band is a single line (${Math.round(bandH)}px)`);

    await pl.click('.sheet-description-band [data-sheet-reveal]');
    ok(await pl.isVisible('#sheet-motiv-input') && await focused(pl) === 'sheet-bio-age', '＋ Add reveals the fields and focuses the first');
    await pl.fill('#sheet-motiv-input', 'To mend what was broken.');
    await pl.fill('#sheet-bio-pronouns', 'she/her'); await pl.press('#sheet-bio-pronouns', 'Tab');
    await pl.click('#sheet-desc-input'); await pl.waitForTimeout(400);

    await pl.click('#sheet-combat-add'); await pl.waitForTimeout(200);
    ok(await focused(pl) !== null && await pl.isVisible('.sheet-combat-input[data-key="name"]'), '＋ Add Weapon opens a row');
    await pl.fill('.sheet-combat-input[data-key="name"]', 'Silver knife'); await pl.press('.sheet-combat-input[data-key="name"]', 'Tab');
    await pl.click('#sheet-gear-add'); await pl.waitForTimeout(200);
    await pl.fill('.sheet-gear-name-input', 'Herb pouch'); await pl.press('.sheet-gear-name-input', 'Tab');
    await pl.click('#sheet-add-resonance'); await pl.waitForTimeout(200);
    await pl.fill('.sheet-res-name-input', 'Verdant'); await pl.waitForTimeout(900);

    const saved = (await pl.api('GET', `/api/characters/${mira.id}`)).b;
    ok(saved.motivation === 'To mend what was broken.', 'Motivation saves in place');
    ok(saved.pronouns === 'she/her', 'a bio field saves in place');
    ok(Array.isArray(saved.weapons) && saved.weapons[0]?.name === 'Silver knife', 'a weapon saves in place');
    ok(Array.isArray(saved.gear) && saved.gear[0]?.name === 'Herb pouch', 'a gear item saves in place');
    ok(Array.isArray(saved.resonance) && saved.resonance.length === 1 && saved.resonance[0].description === 'Verdant', 'a resonance saves in place (no blank row left over)');

    await pl.reload(); await pl.waitForSelector('#sheet-adv-btn');
    ok(!(await collapsed('.sheet-description-band')) && await pl.inputValue('#sheet-motiv-input') === 'To mend what was broken.', 'after reload the filled Description shows');
    ok(await pl.isVisible('#sheet-bio-pronouns') && !(await pl.isVisible('#sheet-bio-hair')), 'filled bio fields show, empty ones stay hidden');
    ok(await pl.isVisible('.sheet-description-band [data-sheet-reveal]'), 'a partly filled band still offers ＋ Add');
    ok(!(await collapsed('.sheet-combat-band')) && !(await collapsed('.sheet-gear-band')), 'Combat and Gear open once they have entries');

    // ── Print ──
    await pl.emulateMedia({ media: 'print' });
    const pr = await pl.evaluate(() => {
      const vis = s => [...document.querySelectorAll(s)].some(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
      const bg = getComputedStyle(document.body).backgroundColor;
      const filled = document.querySelector('.dot.filled'), empty = document.querySelector('.dot:not(.filled)');
      return { header: vis('#app-header'), toolbar: vis('.sheet-toolbar'), buttons: vis('#page-sheet button'),
        emptyInputs: vis('#sheet-bio-hair'), bg, sheet: vis('.char-sheet'),
        dotFill: getComputedStyle(filled).backgroundColor, dotEmpty: getComputedStyle(empty).backgroundColor, dotBorder: getComputedStyle(empty).borderTopColor,
        motiv: document.querySelector('#sheet-motiv-input + .sheet-print-text')?.textContent,
        bandBreak: getComputedStyle(document.querySelector('.sheet-band')).breakInside };
    });
    ok(!pr.header && !pr.toolbar && !pr.buttons, 'print hides the header, toolbar and buttons');
    ok(!pr.emptyInputs, 'print hides empty fields');
    ok(pr.sheet && /rgb\(255, 255, 255\)|rgba\(0, 0, 0, 0\)/.test(pr.bg), `print is on white (${pr.bg})`);
    ok(pr.dotFill === 'rgb(0, 0, 0)' && pr.dotEmpty === 'rgb(255, 255, 255)' && pr.dotBorder === 'rgb(0, 0, 0)', 'print dots: black filled, hollow empty');
    ok(pr.motiv === 'To mend what was broken.', 'long text prints as text, not a clipped box');
    ok(pr.bandBreak === 'avoid', 'sections avoid page breaks inside');
    await pl.emulateMedia({ media: 'screen' });

    // ── The PDF prints secondary abilities by name ──
    const cookie = (await pl.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ');
    const pdfRes = await fetch(`${base}/api/export/pdf/${mira.id}`, { headers: { cookie } });
    ok(pdfRes.ok && /pdf/.test(pdfRes.headers.get('content-type') || ''), 'the PDF downloads');
    let hasPdftotext = true; try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch { hasPdftotext = false; }
    if (hasPdftotext && pdfRes.ok) {
      const f = path.join(dataDir, 'sheet.pdf'); fs.writeFileSync(f, Buffer.from(await pdfRes.arrayBuffer()));
      const text = execFileSync('pdftotext', ['-layout', f, '-']).toString();
      ok(/Animal Kinship/.test(text) && !/animalKinship/.test(text), 'the PDF says "Animal Kinship", not "animalKinship"');
    } else console.log('SKIP pdftotext not available');

    // ── Mortal: same toolbar ──
    await pl.goto(`${base}/c/${mortal.id}`); await pl.waitForSelector('#sheet-adv-btn');
    ok(await pl.isVisible('#sheet-more-btn') && await pl.$eval('.sheet-combat-band', b => b.classList.contains('sheet-band-collapsed')), 'a mortal sheet has the same toolbar and collapsed sections');

    // ── Shared (read-only) view ──
    const token = (await pl.api('POST', `/api/share/${mira.id}`)).b.token;
    const anon = await page({ width: 1280, height: 800 }, 'anon');
    await anon.goto(`${base}/s/${token}`); await anon.waitForSelector('.char-sheet');
    const sharedBtns = await anon.$$eval('.sheet-toolbar button', bs => bs.filter(b => b.offsetParent).map(b => b.textContent.replace(/\s+/g, ' ').trim()));
    ok(!(await anon.$('#sheet-adv-btn')) && !(await anon.$('#sheet-more-btn')) && sharedBtns.some(t => /Print/.test(t)),
      `the shared view shows only what applies (${sharedBtns.join(' | ')})`);
    ok(!(await anon.$('.sheet-band-add')) && !(await anon.$('.sheet-description-band input')), 'the shared view has no Add buttons or inputs');
    ok((await anon.textContent('.sheet-description-band')).includes('To mend what was broken.'), 'the shared view shows filled text');
    ok(!(await anon.$('.sheet-combat-band')) || (await anon.textContent('.sheet-combat-band')).includes('Silver knife'), 'shared Combat shows its entries');

    // ── Phones and tablets ──
    for (const vp of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
      const ph = await page(vp, `w${vp.width}`, { ctx: await browser.newContext({ viewport: vp, hasTouch: true, storageState: await pl.context().storageState() }) });
      contexts.push(ph.context());
      await ph.goto(`${base}/c/${mira.id}`); await ph.waitForSelector('#sheet-adv-btn');
      ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${vp.width}px`);
      const tb = await ph.$eval('.sheet-toolbar', t => { const r = t.getBoundingClientRect(); return { h: r.height, sticky: getComputedStyle(t).position }; });
      if (vp.width < 600) {
        ok(tb.sticky === 'sticky' && tb.h < 70, `the phone toolbar is one compact sticky bar (${Math.round(tb.h)}px)`);
        await ph.evaluate(() => window.scrollTo(0, 1500)); await ph.waitForTimeout(150);
        ok(await ph.$eval('.sheet-toolbar', t => t.getBoundingClientRect().top >= 0 && t.getBoundingClientRect().top < 120), 'it stays in view when scrolled');
        await ph.click('#sheet-more-btn');
        ok(await ph.isVisible('#sheet-more-menu [data-sheet-act="share"]'), 'Share moves into the ⋯ menu on a phone');
        const tooSmall = await ph.$$eval('.sheet-toolbar button, #sheet-more-menu [role="menuitem"]', bs => bs.filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).length);
        ok(tooSmall === 0, 'toolbar and menu targets are at least 44px on touch');
      }
    }
  } catch (e) { errors.push(String(e.stack || e)); }
  for (const c of contexts) await c.close().catch(() => {});
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
})();
