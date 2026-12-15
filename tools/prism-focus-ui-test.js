// Browser test: what the Prism of Focus screens say when tenets disagree about a
// Practice, the free Practice dot that raising Arete gives, and rotes with their
// points, on the sheet and in the builder.
// Usage: node tools/prism-focus-ui-test.js <app dir> [screenshot dir]
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const pub = path.join(path.resolve(process.argv[2]), 'public');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { let f = path.join(pub, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(pub, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
const user = { id: 2, username: 'p', email: 't@x', role: 'awakened', is_active: 1, timezone: 'UTC', default_focus_mode: 'core' };
const char0 = { id: 9, user_id: 2, name: 'Mira', player: '', chronicle: '', concept: 'Seeker', affiliation: 'Traditions', tradition: 'Verbena', faction: '', essence: 'Dynamic', nature: 'Architect', demeanor: 'Pedagogue', strength: 2, dexterity: 2, stamina: 2, charisma: 2, manipulation: 2, appearance: 2, perception: 2, intelligence: 2, wits: 2, talents: {}, skills: {}, knowledges: {}, backgrounds: {}, spheres: { life: 2 }, affinity_sphere: 'life', arete: 2, willpower: 5, quintessence: 0, paradox: 0, paradigm: '', practice: '', instruments: [], freebie_spent: {}, merits: {}, flaws: {}, specialties: {}, description: 'Tall.', notes: '', attr_priority: [], ability_priority: [], is_draft: 0, chronicle_id: null, character_type: 'awakened', resonance: [], rotes: [], wonders: [], xp_earned: 0, xp_log: [], custom_ability_names: {}, merit_labels: {}, gender: 'woman', pronouns: 'she/her', motivation: 'To heal the land.' };
const api = { '/api/auth/me': user, '/api/custom/merits-flaws': { items: [] }, '/api/custom/rotes': { items: [] }, '/api/custom/backgrounds': { items: [] }, '/api/custom/wonders': { items: [] }, '/api/chronicles/custom/member-content': { chronicles: [] }, '/api/characters/recent': [], '/api/characters/attention-summary': [], '/api/chronicles': [], '/api/characters': [], '/api/characters/9/storyteller-notes': [], '/api/wizard': { enabled: false, messages: [] }, '/api/auth/providers': { discord: false } };
const char = { ...char0, name: 'Prismatic', focus_mode: 'prism', tenets: { metaphysical: 'rational_universe', personal: 'i_am_special', ascension: 'full_knowledge' }, practice_ratings: { alchemy: 1 }, practice_specialties: {}, paradigm_preset: 'x', arete: 3, talents: {}, skills: { crafts: 2, science: 2 }, knowledges: { medicine: 2, esoterica: 1 }, xp_earned: 40, xp_log: [{ type: 'award', amount: 40, note: '', date: '2026-01-01' }] };
api['/api/characters/9'] = char; api['/api/characters'] = [char];
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const shots = process.argv[3];
// Four tenets favour Hypertech and one (Openness) is against it
Object.assign(char, { tenets: { metaphysical: 'rational_universe', personal: 'greater_understanding', ascension: 'full_knowledge', social_role: 'i_illuminate', openness: 'open_paradigm' },
  practice_ratings: { hypertech: 2, alchemy: 1, faith: 1 }, paradigm_preset: '', arete: 4, skills: { crafts: 3, science: 3, technology: 3 },
  xp_log: [{ type: 'award', amount: 40, note: '', date: '2026-01-01' }, { type: 'spend', trait_group: 'arete', trait_col: null, trait_key: 'arete', trait_label: 'Arete', from: 3, to: 4, cost: 24, date: '2026-01-02' }] });
api['/api/rotes'] = { rotes: [{ id: 7, name: 'Mend', spheres_raw: 'Life 2', spheres_parsed: [{ required: true, alternatives: [{ sphere: 'Life', min: 2 }] }], source: 'Test' }, { id: 8, name: 'Beyond', spheres_raw: 'Mind 5', spheres_parsed: [{ required: true, alternatives: [{ sphere: 'Mind', min: 5 }] }] }] };
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  const spends = []; const cur = JSON.parse(JSON.stringify(char));
  await page.route('**/api/**', route => { const k = new URL(route.request().url()).pathname, m = route.request().method();
    const send = (s, b) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (m === 'POST' && k.endsWith('/xp/spend')) { const b = JSON.parse(route.request().postData()); spends.push(b); cur.xp_log.push({ type: 'spend', ...b, date: '2026-01-03' }); return send(200, { ok: true, xp_log: cur.xp_log }); }
    return k in api ? send(200, api[k]) : send(404, {}); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForTimeout(800);

  // The focus step, drawn into a bare page
  await page.evaluate(c => { const d = document.createElement('div'); d.id = 'probe'; d.style.cssText = 'position:relative;z-index:9999;background:#111;padding:1rem'; d.innerHTML = PrismUI.renderFocusSection(c); document.body.prepend(d); }, char);
  const row = id => page.$eval(`#probe .prism-practice-row[data-practice="${id}"]`, r => ({ badge: r.querySelector('.prism-badge').textContent, split: r.querySelector('.prism-split')?.textContent || '' }));
  const h = await row('hypertech'), a = await row('alchemy');
  ok(h.badge === 'Associated −1' && h.split === '4 of your tenets favour it and 1 limits it.', `four for and one against reads Associated (${h.badge}; ${h.split})`);
  ok(a.badge === 'Associated −1' && !a.split, 'no tally when nothing disagrees');
  ok(/nothing limits your Arete/.test(await page.$eval('#probe .prism-arete-note', e => e.textContent)), 'five tenets: Arete is not limited');
  if (shots) { const el = await page.$('#probe .prism-practice-list'); await el.screenshot({ path: path.join(shots, 'prism-practices.png') }); }
  await page.evaluate(() => document.getElementById('probe').remove());

  // Advancement: Arete has just gone from 3 to 4
  await page.evaluate(c => Advancement.show(c), char); await page.waitForTimeout(400);
  ok(/^1 free Practice dot\b/.test(await page.$eval('.prism-free-dots', e => e.textContent)), 'a free Practice dot is waiting');
  ok(await page.$eval('#adv-prism .adv-raise-btn[data-key="hypertech"]', b => b.dataset.cost === '0' && !b.disabled && /Free/.test(b.closest('.adv-trait-row').textContent)), 'raising a Practice is free');
  ok(await page.$$eval('#adv-prism .adv-dot-row', rs => rs.some(r => r.querySelector('.adv-block-note')) && rs.every(r => { const t = document.createRange(); t.selectNodeContents(r.querySelector('.adv-trait-name')); return t.getBoundingClientRect().right <= r.querySelector('.dots').getBoundingClientRect().left; })), 'a blocked Practice keeps its name clear of its dots');
  if (shots) { await page.addStyleTag({ content: 'header,.site-header,#site-header{display:none!important}' }); const el = await page.$('#adv-prism'); await el.screenshot({ path: path.join(shots, 'prism-advance.png') }); }
  await page.click('#adv-prism .adv-raise-btn[data-key="hypertech"]'); await page.waitForTimeout(300);
  ok(spends.length === 1 && spends[0].cost === 0 && spends[0].to === 3, 'it spends no XP');
  ok(!(await page.$('.prism-free-dots')) && await page.$eval('#adv-prism .adv-raise-btn[data-key="hypertech"]', b => b.dataset.cost === '3'), 'the next dot costs XP again');
  const buys = await page.$('.prism-adv-rote-buy'); await buys.click(); await page.waitForTimeout(300);
  ok(spends[1]?.trait_group === 'rote_points' && spends[1].cost === 1 && /Rote points: 0 of 9 used/.test(await page.$eval('.prism-adv-rotes', e => e.textContent)), 'rote points are bought for 1 XP');

  // ── The sheet's rotes ──
  await page.evaluate(c => { const d = document.createElement('div'); d.id = 'probe'; d.style.cssText = 'position:fixed;inset:0;overflow:auto;z-index:99999;background:#111;padding:1rem;width:420px'; document.body.prepend(d);
    window.RC = { ...c, intelligence: 3, spheres: { life: 3, prime: 2 }, rotes: [{ id: 5, name: 'Old friend', spheres_raw: 'Life 3, Prime 2' }], xp_log: [], freebie_spent: {} }; window.saves = 0;
    d.innerHTML = `<div id="sheet-rotes-list">${RotesUI.listHTML(RC)}</div>${RotesUI.pickerHTML(RC)}`; RotesUI.attach(d, RC, () => { window.saves++; }); }, char);
  const text = s => page.$eval(s, e => e.textContent.replace(/\s+/g, ' ').trim());
  ok(/Rote points: 5 of 6 used/.test(await text('#probe .rote-tally')) && /5 points/.test(await text('#probe .rote-prism')), 'an existing rote is priced from its Spheres');
  await page.click('#probe #btn-add-rote'); await page.waitForTimeout(400);
  ok((await page.$$('#probe .sheet-rote-result-item')).length === 1 && /2 points/.test(await text('#probe .sheet-rote-result-item')), 'the picker shows what can be cast, and its cost');
  await page.click('#probe .sheet-rote-result-item'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => RC.rotes.length === 2 && RC.rotes[1].id === 7 && saves === 1) && !!(await page.$('#probe .rote-tally.over')) && /1 too many/.test(await text('#probe .rote-tally')), 'going over is allowed, and shown');
  await page.click('#probe .rote-edit-btn[data-rote-id="5"]');
  await page.selectOption('#probe [data-f="practice"]', 'hypertech'); await page.selectOption('#probe [data-f="attribute"]', 'intelligence'); await page.selectOption('#probe [data-f="ability"]', 'science');
  ok(/5 points · Hypertech · Intelligence \+ Science: 6 dice/.test(await text('#probe .rote-prism')) && /Needs Hypertech 3 \(have 2\)/.test(await text('#probe .rote-problem')), 'a rote has its Practice and its dice: ' + await text('#probe .rote-prism'));
  await page.check('#probe [data-f="taught"]');
  ok(/Rote points: 5 of 6 used$/.test(await text('#probe .rote-tally')) && /Mentor, Library or Grimoire rated 4/.test(await text('#probe .rote-hint')), 'half cost from a teacher');
  if (shots) await page.screenshot({ path: path.join(shots, 'rotes-sheet.png'), clip: { x: 0, y: 0, width: 450, height: 760 } });
  await page.selectOption('#probe [data-f="practice"]', 'faith');
  ok(await page.evaluate(() => RC.rotes[0].practice === 'faith' && !RC.rotes[0].ability), 'a new Practice drops an Ability it doesn’t use');
  await page.click('#probe .rote-remove-btn[data-rote-id="7"]');
  ok(await page.evaluate(() => RC.rotes.length === 1), 'a rote can be removed');
  ok(await page.evaluate(() => { const h = RotesUI.listHTML(RC, true), k = RotesUI.listHTML({ ...RC, focus_mode: 'core' }); return !/<button|<select/.test(h) && /Faith/.test(h) && !/rote-prism|rote-tally/.test(k); }), 'a shared sheet is read-only, and a core mage sees none of it');
  await page.evaluate(() => document.getElementById('probe').remove());

  // ── The builder ──
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'probe'; d.style.cssText = 'position:fixed;inset:0;overflow:auto;z-index:99999;background:#111;padding:1rem'; document.body.prepend(d);
    RC.rotes = []; window.CR = { char: RC, updateFreebieDisplay() { window.saves++; }, updateSectionCost: Creator.updateSectionCost }; d.innerHTML = RotesUI.builderHTML(RC); d.querySelector('details').open = true; RotesUI.attachBuilder(d, CR); });
  await page.click('#probe [data-buy="1"]'); await page.click('#probe [data-buy="1"]');
  ok(await page.evaluate(() => RC.freebie_spent['Rote points'] === 2) && /0 of 14 used/.test(await text('#probe .rote-tally')) && /2 pts spent/.test(await text('#fb-cost-rotes')), 'two freebies buy eight points');
  if (shots) await page.screenshot({ path: path.join(shots, 'rotes-builder.png'), clip: { x: 0, y: 0, width: 1280, height: 420 } });
  ok(await page.evaluate(() => { const c = { ...defaultProbe(), focus_mode: 'prism' }; function defaultProbe() { return { ...RC }; } Creator.char = c; Creator.charType = 'awakened'; return Creator.calcFreebieBreakdown().some(l => l.label === 'Rote points' && l.cost === 2); }), 'the freebie bank counts them');
  ok(await page.evaluate(() => { PrismUI.convert(RC, 'core'); return !RC.freebie_spent['Rote points']; }), 'switching to the core rules gives them back');
  await page.evaluate(() => document.getElementById('probe').remove());

  // The real pages: the builder's last step, then the sheet
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForTimeout(600);
  await page.evaluate(() => App.newCharacterOfType('awakened')); await page.waitForTimeout(600);
  await page.evaluate(c => { Object.assign(Creator.char, JSON.parse(JSON.stringify(c)), { id: undefined, spheres: { life: 3 }, rotes: [], xp_log: [] }); Creator.editId = null; Creator.step = 6; Creator.renderStep(); }, char); await page.waitForTimeout(400);
  ok(!!(await page.$('#fb-rotes')), 'the builder has Rotes in its last step');
  await page.click('#fb-rotes > summary'); await page.click('#fb-rotes [data-buy="1"]');
  const left = await page.$eval('#fb-remaining', e => +e.textContent); await page.click('#fb-rotes [data-buy="-1"]');
  ok(await page.$eval('#fb-remaining', e => +e.textContent) === left + 1, 'its freebie bank moves with them');
  await page.click('#fb-rotes #btn-add-rote'); await page.waitForTimeout(400); await page.click('#fb-rotes .sheet-rote-result-item'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => Creator.char.rotes.length === 1), 'a rote can be chosen there');
  if (shots) { const el = await page.$('#fb-rotes'); await el.screenshot({ path: path.join(shots, 'rotes-builder-real.png') }); }
  cur.rotes = [{ id: 5, name: 'Old friend', spheres_raw: 'Life 3, Prime 2', practice: 'hypertech', attribute: 'intelligence', ability: 'science' }]; cur.spheres = { life: 3, prime: 2 }; api['/api/characters/9'] = cur;
  await page.evaluate(() => { Creator._dirty = false; return App.viewCharacter(9); }); await page.waitForTimeout(800);
  ok(/Hypertech · Intelligence \+ Science/.test(await text('#sheet-rotes-band .rote-prism')), 'the sheet shows the rote’s Practice and dice');
  const put = page.waitForRequest(r => r.method() === 'PUT' && /characters\/9$/.test(r.url()));
  await page.click('#sheet-rotes-band .rote-edit-btn'); await page.selectOption('#sheet-rotes-band [data-f="attribute"]', 'wits');
  ok(JSON.parse((await put).postData()).rotes[0].attribute === 'wits', 'and saves changes to it');
  if (shots) { const el = await page.$('#sheet-rotes-band'); await el.screenshot({ path: path.join(shots, 'rotes-sheet-real.png') }); }
  for (const type of ['sorcerer', 'mortal']) {
    api['/api/characters/9'] = { ...char0, name: `A ${type}`, character_type: type, numina: {}, virtues: {} };
    await page.evaluate(() => App.viewCharacter(9)); await page.waitForTimeout(600);
    ok(await page.evaluate(() => !document.querySelector('#sheet-rotes-band') && /^A /.test(Sheet.char.name) && !!document.querySelector('#page-sheet.active')), `a ${type}’s sheet, which has no rotes, still opens`);
  }
  ok(!errors.length, 'no page errors ' + errors.join('; '));
  await browser.close(); server.close(); console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
})();
