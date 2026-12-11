// Test for the mage faction templates (tools/setting-src/mage-factions.json):
// the Traditions hold their own factions, the Sorcerer affiliations are there
// under one umbrella, the tree is sound (parents exist, no loops, no duplicate
// names), merged duplicates still resolve by their old ids, the committed file
// matches a fresh build; and in the browser, a faction added from a sourcebook
// goes inside its nearest ancestor and takes in sub-factions added before it.
// Usage: node tools/faction-templates-test.js [app dir]
const path = require('path'); const fs = require('fs'); const os = require('os'); const { spawn } = require('child_process');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const T = JSON.parse(fs.readFileSync(path.join(root, 'public/data/setting-templates.json'), 'utf8'));
const by = new Map(T.factions.map(f => [f.id, f]));
const kids = id => T.factions.filter(f => f.parent === id);

// ── The data ──
const trads = kids('council-of-nine').filter(f => f.kind === 'tradition');
ok(trads.length === 9, `nine Traditions under the Council (${trads.length})`);
for (const t of trads) ok(kids(t.id).length >= 2, `${t.name} holds its own factions (${kids(t.id).map(k => k.name).join(', ')})`);
ok(kids('order-of-hermes').filter(f => f.kind === 'house').length === 13, 'the Order of Hermes holds its thirteen Houses');
const sorc = kids('sorcerer-affiliations');
// Lore of the Traditions: every Tradition cites it, and its new groups are in
for (const t of trads) ok(/LotT p/.test(t.page), `${t.name} cites Lore of the Traditions (${t.page})`);
ok(by.get('akashic-wulong')?.parent === 'akashic-brotherhood' && by.get('new-horizon-council')?.parent === 'council-of-nine' && by.get('spirit-smiths')?.parent === 'ghost-wheel-society' && !by.has('acharne'),
  'LotT’s changes are in (Akashic Wūlóng, the New Horizon Council, the Spirit Smiths inside the Ghost Wheel, no Acharne)');
// The other sides: every Methodology, cell, Craft and Nephandic group has its own detail
const under = id => { const out = []; for (const k of kids(id)) out.push(k, ...under(k.id)); return out; };
for (const root of ['technocratic-union', 'disparate-alliance', 'nephandi', 'marauders']) {
  const thin = under(root).filter(f => !f.local_presence || !f.roles.length || f.goal_ideas_inherited);
  ok(!thin.length, `everything under ${by.get(root).name} has local presence, roles and goals of its own${thin.length ? ': ' + thin.map(f => f.id).join(', ') : ''}`);
}
ok(by.get('navalon')?.parent === 'disparate-alliance' && kids('progenitors').length >= 10 && kids('marauders').length >= 3, 'TR, BotF and BoS groups are in (Progenitor divisions, Marauder groups; Navalon with the Disparates)');
ok(by.get('house-shaea')?.summary && !/only its name/.test(by.get('house-shaea').summary), 'House Shaea is described');
ok(by.get('sorcerer-affiliations')?.line === 'mage' && sorc.length >= 18, `the Sorcerer affiliations sit under one umbrella (${sorc.length})`);
ok(by.get('thalhun')?.parent === 'the-star-council', 'the Thal’hun sit inside the Star Council');
ok(by.get('tradition-acolytes')?.parent === 'council-of-nine' && by.get('extraordinary-citizens')?.parent === 'technocratic-union' && by.get('disparate-hedge-crafts')?.parent === 'disparate-alliance',
  'hedge magicians of the Traditions, the Technocracy and the Disparate Alliance sit inside them');
ok(by.get('project-twilight-sorcerers')?.parent === 'project-twilight', 'Project Twilight’s sorcerers sit inside Project Twilight');
ok(kids('technocratic-union').some(f => f.id === 'iteration-x') && kids('iteration-x').length >= 3 && kids('nephandi').length >= 10, 'Conventions and Nephandi groups are nested too');
ok(T.factions.every(f => !f.parent || by.has(f.parent)), 'every parent exists');
const loops = T.factions.filter(f => { const seen = new Set(); for (let x = f; x?.parent; x = by.get(x.parent)) { if (seen.has(x.id)) return true; seen.add(x.id); } return false; });
ok(!loops.length, 'no loops');
const names = new Map();
for (const f of T.factions) { const k = f.line + ':' + f.name.toLowerCase().replace(/[^a-z0-9]/g, ''); names.set(k, [...(names.get(k) || []), f.id]); }
const dups = [...names.values()].filter(v => v.length > 1);
ok(!dups.length, `no faction twice in a line${dups.length ? ': ' + JSON.stringify(dups) : ''}`);
ok(by.get('pipers')?.former_ids?.includes('the-pipers') && by.get('gods-hammer')?.former_ids?.includes('hammer-security-response') && !by.has('the-pipers'), 'merged duplicates keep their old ids');
ok(T.factions.filter(f => f.slice === 'mage-factions').every(f => f.summary && f.page && f.local_presence), 'every new template has a summary, a page and a local presence');
const { build } = require(path.join(__dirname, 'build_setting_data.js'));
const fresh = build(); fresh.built = T.built;
ok(JSON.stringify(fresh) === JSON.stringify(T), 'the committed templates match a fresh build of tools/setting-src');

// ── The browser ──
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP browser part (no playwright)'); return done(); }
  const PORT = 37000 + Math.floor(Math.random() * 1000);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'faction-tpl-'));
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-faction-templates', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-faction-tpl' }, stdio: 'pipe' });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await wait(200); }
  const browser = await chromium.launch();
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 950 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    const api = (m, u, b) => page.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    await page.goto(base + '/');
    await api('POST', '/api/auth/login', { username: 'st', password: 'pw-faction-tpl' });
    const c = (await api('POST', '/api/chronicles', { name: 'Ascension', new_setting: { name: 'Boston', year: '2024' } })).b;
    const sid = (await api('GET', `/api/chronicles/${c.id}`)).b.setting_info?.id;
    ok(!!sid, 'the chronicle has a setting');
    await page.goto(base + '/'); await wait(700);
    await page.evaluate(id => SettingUI.open(id, { tab: 'factions' }), sid);
    await page.waitForSelector('.setting-page');
    const addTpl = async (tid, withParts) => {
      await page.evaluate(() => SettingUI._templatePicker({ lines: ['mage'] }));
      await page.waitForSelector('.wizard-pane:not([hidden]) .wizard-card');
      await page.fill('#tpl-q', by.get(tid).name.split(' (')[0]); await wait(200);
      await page.click(`.wizard-card[data-tid="${tid}"]`);
      await page.waitForSelector('#tpl-preview .setting-ref');
      if (withParts) await page.check('#tpl-with');
      await page.click('#modal-confirm');
      await page.waitForFunction(() => !document.querySelector('#modal-overlay') || getComputedStyle(document.querySelector('#modal-overlay')).display === 'none');
      await wait(600);
      return (await api('GET', `/api/living-settings/${sid}/setting`)).b.factions;
    };
    const get = (fs, t) => fs.find(f => f.template_id === t);
    let f = await addTpl('house-flambeau');
    ok(get(f, 'house-flambeau') && !get(f, 'house-flambeau').parent_id, 'House Flambeau alone stands on its own');
    f = await addTpl('council-of-nine');
    ok(get(f, 'house-flambeau').parent_id === get(f, 'council-of-nine').id, 'adding the Council takes Flambeau inside it');
    f = await addTpl('order-of-hermes');
    ok(get(f, 'order-of-hermes').parent_id === get(f, 'council-of-nine').id, 'the Order goes inside the Council');
    ok(get(f, 'house-flambeau').parent_id === get(f, 'order-of-hermes').id, 'and Flambeau moves inside the Order');
    f = await addTpl('ancient-order-of-the-aeon-rites');
    ok(get(f, 'ancient-order-of-the-aeon-rites') && !get(f, 'ancient-order-of-the-aeon-rites').parent_id, 'a Sorcerer affiliation can be added');
    f = await addTpl('sorcerer-affiliations');
    ok(get(f, 'ancient-order-of-the-aeon-rites').parent_id === get(f, 'sorcerer-affiliations').id, 'and goes inside the Sorcerer umbrella when that comes');
    // The picker folds its tree, and can bring a faction's parts with it
    await page.evaluate(() => SettingUI._templatePicker({ lines: ['mage'] }));
    await page.waitForSelector('.wizard-pane:not([hidden]) .wizard-card');
    ok(!(await page.isVisible('.wizard-card[data-tid="house-tytalus"]')) && await page.isVisible('[data-fold="council-of-nine"]'), 'the sourcebook picker folds sub-factions away');
    await page.click('[data-fold="council-of-nine"]');
    ok(await page.isVisible('.wizard-card[data-tid="order-of-hermes"]') && !(await page.isVisible('.wizard-card[data-tid="house-tytalus"]')), 'opening a fold shows one level');
    await page.click('.wizard-card[data-tid="akashic-brotherhood"]');
    ok(/Also add the 7 factions inside it/.test(await page.textContent('label.setting-tpl-with')), 'the preview offers the factions inside it');
    await page.click('.wizard-card[data-tid="order-of-hermes"]');
    ok(/not yet in the city/.test(await page.textContent('label.setting-tpl-with')), '…counting only those not yet in the city');
    await page.evaluate(() => App.closeModal()); await wait(300);
    f = await addTpl('akashic-brotherhood', true);
    const ak = get(f, 'akashic-brotherhood'), sects = f.filter(x => by.get(x.template_id)?.parent === 'akashic-brotherhood');
    ok(ak?.parent_id === get(f, 'council-of-nine').id && sects.length === 7 && sects.every(x => x.parent_id === ak.id), `“Also add” brings the 7 Akashic sects inside it (${sects.length})`);
    // The wizard nests by the nearest picked ancestor too
    const wk = await page.evaluate(() => {
      const w = SettingWizard._w; SettingWizard._w = { factions: [{ key: 'a', template_id: 'council-of-nine' }, { key: 'b', template_id: 'house-tytalus' }] };
      const k = SettingWizard._parentKey(SettingWizard._w.factions[1]); SettingWizard._w = w; return k;
    });
    ok(wk === 'a', 'the city wizard puts a House inside the Council when the Order isn’t picked');
    ok(await page.evaluate(() => SettingData.template('the-pipers')?.id) === 'pipers', 'an old template id still finds its template');
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fails++; console.log('FAIL threw', e.message); }
  await browser.close(); srv.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  done();
})();
function done() { console.log(fails ? `${fails} FAILED` : 'All passed'); process.exit(fails ? 1 : 0); }
