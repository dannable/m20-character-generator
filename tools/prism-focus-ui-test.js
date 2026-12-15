// Browser test: what the Prism of Focus screens say when tenets disagree about a
// Practice, and the free Practice dot that raising Arete gives.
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
  ok(!errors.length, 'no page errors ' + errors.join('; '));
  await browser.close(); server.close(); console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);
})();
