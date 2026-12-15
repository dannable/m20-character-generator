// End-to-end test for the Web's inner maps (setting-web-levels.js): sub-factions
// fold into their parent's card, with their people and places; the faction's
// own people stay outside. Double-click (or "Go inside") zooms in; the trail
// and Esc come back out. Ties that cross a map's edge show as ghosts inside
// and as one gathered line outside. Adding inside puts things on that map, and
// any node can be moved to another map by hand. Positions are kept per map.
// Starts the real server on a throwaway database and drives it in Chromium.
// Usage: node tools/setting-web-levels-ui-test.js [app dir] [screenshot dir]
const { chromium } = require('playwright');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const PORT = 24000 + Math.floor(Math.random() * 1000);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-levels-'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// The setting's tab bar sticks to the top and can cover a node that is "in view": centre it first.
// Centred, a double-click's first click also moves the map (the panel opens), as it can for a person.
// The layout varies between runs and may leave a node past the map's edge: press Fit, as a person would.
const node = async (p, act, sel) => {
  const out = await p.$eval(sel, e => { const r = e.getBoundingClientRect(), m = document.getElementById('web-svg').getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; return x < m.left + 5 || x > m.right - 5 || y < m.top + 5 || y > m.bottom - 5; });
  if (out) { await p.click('#web-fit'); await p.waitForTimeout(500); }
  await p.$eval(sel, e => e.scrollIntoView({ block: 'center' })); await p[act](sel);
};

(async () => {
  const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dataDir,
    SESSION_SECRET: 'test-secret-for-levels', ADMIN_USERNAME: 'st', ADMIN_EMAIL: 'st@example.test', ADMIN_PASSWORD: 'pw-levels' }, stdio: 'pipe' });
  let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

  const browser = await chromium.launch();
  const errors = [];
  const page = async (viewport, label, motion = 'reduce') => {
    const ctx = await browser.newContext({ viewport, reducedMotion: motion });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${label} pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|net::ERR|status of 40[01349]/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
    p.on('dialog', d => d.accept());
    p.api = (m, u, b) => p.evaluate(async ([m, u, b]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { s: r.status, b: await r.json().catch(() => ({})) };
    }, [m, u, b]);
    p.shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); } };
    return p;
  };
  const keys = p => p.$$eval('#web-nodes .web-node', xs => xs.map(x => x.dataset.node));
  const scope = p => p.evaluate(() => SettingUI._web.scope);
  const panelH = p => p.$eval('#web-panel h3', h => h.textContent.trim()).catch(() => '');
  try {
    const p = await page({ width: 1440, height: 1000 }, 'desktop');
    await p.goto(base + '/');
    ok((await p.api('POST', '/api/auth/login', { username: 'st', password: 'pw-levels' })).s === 200, 'ST signs in');
    const s = (await p.api('POST', '/api/living-settings', { name: 'Chicago', year: '1999' })).b;
    const S = `/api/living-settings/${s.id}/setting`;
    const fac = async (name, extra = {}) => (await p.api('POST', `${S}/factions`, { name, line: 'vampire', ...extra })).b;
    const cam = await fac('Camarilla', { kind: 'sect' }), anarch = await fac('Anarch Movement', { kind: 'sect' });
    const tremere = await fac('Tremere', { kind: 'clan', parent_id: cam.id }), ventrue = await fac('Ventrue', { kind: 'clan', parent_id: cam.id });
    const house = await fac('House Goratrix', { kind: 'house', parent_id: tremere.id });
    const npc = async (name, faction_id, role) => (await p.api('POST', `${S}/cast`, { name, line: 'vampire', faction_id, role })).b;
    const prince = await npc('Aurelio Vance', cam.id, 'Prince'), ilse = await npc('Ilse Rook', tremere.id, 'Regent');
    const okafor = await npc('Teodor Okafor', anarch.id, 'Baron'), deep = await npc('Magda Voss', house.id, 'Seeker');
    const chantry = (await p.api('POST', `${S}/places`, { name: 'The Chantry', line: 'vampire', controller_id: tremere.id })).b;
    await p.api('PUT', `${S}/relations`, { a: tremere.id, b: ventrue.id, value: -2, note: 'Old grudge.' });
    const rival = (await p.api('POST', `${S}/links`, { a: { kind: 'cast', id: ilse.id }, b: { kind: 'cast', id: okafor.id }, type: 'rival', strength: 3 })).b;
    const C = k => 'faction:' + k.id, N = k => 'cast:' + k.id;

    // ── The city map: only top-level factions and the people who belong there ──
    await p.goto(`${base}/settings/${s.id}?tab=web`); await p.waitForSelector('#web-nodes .web-node'); await p.waitForTimeout(500);
    let ks = await keys(p);
    ok([C(cam), C(anarch), N(prince), N(okafor)].every(k => ks.includes(k)), 'city map: the Camarilla, the Anarchs, the Prince and the Baron');
    ok(![C(tremere), C(ventrue), C(house), N(ilse), N(deep), 'place:' + chantry.id].some(k => ks.includes(k)), 'city map: the clans, their people and places are folded inside');
    ok(/▣\s*4/.test(await p.textContent(`[data-node="${C(cam)}"] .web-inner-badge`)), "the Camarilla's card says 4 inside");
    const via = await p.$$eval('#web-labels .web-label.is-via', xs => xs.map(x => x.textContent.trim()));
    ok(via.some(t => /Ilse Rook/.test(t) && /Rival/.test(t)), 'the rivalry from inside is drawn to the Camarilla card, naming Ilse Rook');
    ok(!(await p.$('#web-crumbs')), 'no trail on the city map');
    await p.shot('city');

    // ── Into the Camarilla by double-click ──
    await node(p, 'dblclick', `[data-node="${C(cam)}"] .web-card`); await p.waitForTimeout(500);
    ok(await scope(p) === C(cam), 'double-clicking the card goes inside');
    ks = await keys(p);
    ok([C(tremere), C(ventrue), N(ilse), 'place:' + chantry.id].every(k => ks.includes(k)) && !ks.includes(N(prince)), "inside: the clans, Ilse and the Chantry; the Prince is not");
    ok(ks.includes('G:' + N(okafor)) && /Anarch Movement|city/i.test(await p.textContent(`[data-node="G:${N(okafor)}"]`)), 'the Baron is a ghost at the edge, saying where he lives');
    ok(/Chicago/.test(await p.textContent('#web-crumbs')) && /Camarilla/.test(await p.textContent('#web-crumbs .web-crumb-here')), 'the trail reads Chicago › Camarilla');
    ok(!!(await p.$('#web-frame .web-frame-box')) && /Inside Camarilla/.test(await p.textContent('#web-frame')), 'a frame marks the Camarilla\'s border');
    ok(!!(await p.$(`#web-edges [data-edge="S:${Math.min(tremere.id, ventrue.id)}:${Math.max(tremere.id, ventrue.id)}"]`)), 'Tremere and Ventrue standing is drawn inside: the inner politics');
    ok(await p.$eval(`#web-edges [data-edge="L:${rival.id}"]`, e => e.classList.contains('is-out')), 'the rivalry runs from Ilse out to the ghost');
    ok(/Inside Camarilla/.test(await panelH(p)), 'the panel says where you are');
    ok(/▣\s*2/.test(await p.textContent(`[data-node="${C(tremere)}"] .web-inner-badge`)), 'Tremere has its own inner map (2 inside)');
    await p.shot('inside-camarilla');

    // ── Deeper, then out by the trail ──
    await node(p, 'dblclick', `[data-node="${C(tremere)}"] .web-card`); await p.waitForTimeout(500);
    ok(await scope(p) === C(tremere) && (await keys(p)).includes(C(house)) && (await keys(p)).includes(N(deep)), 'inside Tremere: House Goratrix and its seeker Magda, at the same level as its card');
    ok((await p.$$eval('#web-crumbs li', xs => xs.length)) === 3, 'the trail is three deep');
    await p.click('#web-crumbs [data-go-scope=""]:not(.web-crumb-up)'); await p.waitForTimeout(500);
    ok(await scope(p) === '', 'the trail goes straight back to the city');

    // ── A ghost takes you to it; Esc comes back out ──
    await node(p, 'click', `[data-node="${C(cam)}"] .web-card`); await p.waitForTimeout(200);
    await p.click('#web-panel [data-go-scope]'); await p.waitForTimeout(500);
    ok(await scope(p) === C(cam), '"Go inside" in the panel goes in');
    await node(p, 'click', `[data-node="G:${N(okafor)}"] .web-card`); await p.waitForTimeout(600);
    ok(await scope(p) === '' && await panelH(p) === 'Teodor Okafor', 'clicking the ghost goes out to the Baron and selects him');
    await node(p, 'dblclick', `[data-node="${C(cam)}"] .web-card`); await p.waitForTimeout(500);
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    ok(await scope(p) === '' && await panelH(p) === 'Camarilla', 'Esc steps out, back to the Camarilla card');

    // ── A gathered line lists its ties and shows one where it is ──
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);   // nothing selected, so no resize grip over the label
    // Click a part of the label nothing covers (a card can overlap its middle when the map is narrow)
    const viaAt = await p.$eval('#web-labels .web-label.is-via', el => { const r = el.getBoundingClientRect();
      for (let i = 0; i < 200; i++) { const x = r.left + 2 + Math.random() * (r.width - 4), y = r.top + 2 + Math.random() * (r.height - 4);
        if (el.contains(document.elementFromPoint(x, y))) return { x, y }; } return null; });
    ok(!!viaAt, 'the gathered line’s label can be reached');
    await p.mouse.click(viaAt.x, viaAt.y); await p.waitForTimeout(250);
    ok(/from inside/.test(await panelH(p)) && /Ilse Rook \(Camarilla\) rivals Teodor Okafor/.test(await p.textContent('#web-panel')), 'the gathered line lists "Ilse Rook (Camarilla) rivals Teodor Okafor"');
    await p.click('#web-panel [data-via-go]'); await p.waitForTimeout(600);
    ok(await scope(p) === C(cam) && /Link/.test(await panelH(p)), '"Show" goes inside and opens the link');

    // ── Adding inside ──
    await p.click('#web-panel-close').catch(() => {});
    await p.click('#web-add'); await p.click('#web-add-menu [data-add="faction"]');
    ok(/sub-faction of/.test(await p.textContent('#web-panel')), 'adding a faction inside says it becomes a sub-faction');
    await p.fill('#wa-name', 'Toreador'); await p.click('#wa-save'); await p.waitForTimeout(700);
    let d = (await p.api('GET', `${S}`)).b;
    const tor = d.factions.find(f => f.name === 'Toreador');
    ok(tor?.parent_id === cam.id && (await keys(p)).includes('faction:' + tor.id), 'the Toreador are a sub-faction of the Camarilla, on its map');
    await p.click('#web-add'); await p.click('#web-add-menu [data-add="cast"]');
    ok(await p.$eval('#wa-faction', s => s.value) === String(cam.id), 'a new NPC inside defaults to the Camarilla');
    await p.fill('#wa-name', 'Sheriff Holt'); await p.click('#wa-save'); await p.waitForTimeout(700);
    d = (await p.api('GET', `${S}`)).b;
    const holt = d.cast.find(k => k.name === 'Sheriff Holt');
    ok((await keys(p)).includes('cast:' + holt.id), 'the new NPC stays on the inner map, though she belongs to the Camarilla itself');

    // ── Shows on: move the Prince inside by hand, and back ──
    await p.click('#web-crumbs .web-crumb-up'); await p.waitForTimeout(500);
    ok(!(await keys(p)).includes('cast:' + holt.id), 'Sheriff Holt is not on the city map');
    await node(p, 'click', `[data-node="${N(prince)}"] .web-card`); await p.waitForTimeout(200);
    await p.selectOption('#web-shows-on', C(cam)); await p.waitForTimeout(800);
    ok(!(await keys(p)).includes(N(prince)), 'the Prince moved inside leaves the city map');
    await node(p, 'dblclick', `[data-node="${C(cam)}"] .web-card`); await p.waitForTimeout(600);
    ok((await keys(p)).includes(N(prince)), 'and is on the Camarilla\'s map');
    await node(p, 'click', `[data-node="${N(prince)}"] .web-card`); await p.waitForTimeout(200);
    await p.selectOption('#web-shows-on', 'auto'); await p.waitForTimeout(800);
    ok(!(await keys(p)).includes(N(prince)), '"with its faction" puts him back outside');

    // ── Positions are kept per map ──
    await p.waitForTimeout(900);
    const lay = (await p.api('GET', `${S}`)).b.layout;
    const row = k => lay.find(l => `${l.kind}:${l.id}` === k);
    ok(row(N(ilse))?.scope === C(cam) && row(C(cam))?.scope === '', 'saved positions say which map they belong to');
    ok(row(N(prince))?.home === null || row(N(prince))?.home === undefined, 'the Prince is back to automatic');

    // ── Moving: the zoom runs and lands ──
    const m = await page({ width: 1280, height: 900 }, 'motion', 'no-preference');
    await m.goto(base + '/'); await m.api('POST', '/api/auth/login', { username: 'st', password: 'pw-levels' });
    await m.goto(`${base}/settings/${s.id}?tab=web`); await m.waitForSelector('#web-nodes .web-node'); await m.waitForTimeout(600);
    await m.dblclick(`[data-node="${C(cam)}"] .web-card`); await m.waitForTimeout(150);
    const mid = await m.evaluate(() => document.getElementById('web-vp')?.style.opacity);
    await m.waitForTimeout(900);
    ok(mid !== '' && await scope(m) === C(cam) && await m.evaluate(() => document.getElementById('web-vp').style.opacity) === '', 'with motion: it fades through the zoom and lands inside');
    await m.shot('inside');

    // ── The image of an inner map ──
    const dl = await m.evaluate(async () => (await SettingUI._webExportSVG({ area: 'all', light: false, key: true })).svg);
    ok(/Inside Camarilla/.test(dl) && /web-frame|Inside Camarilla/.test(dl), 'saving an image inside says which map it is');

    // ── Phones still work ──
    const ph = await page({ width: 390, height: 844 }, 'phone');
    await ph.goto(base + '/'); await ph.api('POST', '/api/auth/login', { username: 'st', password: 'pw-levels' });
    await ph.goto(`${base}/settings/${s.id}?tab=web`); await ph.waitForTimeout(900);
    ok(!!(await ph.$('#web-phone')), 'phone: the list opens');
    ok(await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, 'phone: nothing scrolls sideways');
    const tree = await ph.$$eval('#web-ph-list .web-ph-group:first-child li', xs => xs.map(x => [x.querySelector('.web-ph-name').textContent.trim(), +(x.style.getPropertyValue('--depth') || 0)]));
    const at_ = n => tree.findIndex(([t]) => t.startsWith(n)), dp = n => tree[at_(n)]?.[1];
    ok(at_('Tremere') > at_('Camarilla') && dp('Tremere') === 1 && dp('House Goratrix') === 2 && dp('Camarilla') === 0, 'phone: the factions list nests the clans under the Camarilla, the house under Tremere');
    await ph.click(`[data-goto="${C(cam)}"]`); await ph.waitForTimeout(400);
    ok(/Inside/.test(await ph.textContent('#web-ph-main')) && !!(await ph.$(`#web-ph-main .web-inside-list [data-goto="${C(tremere)}"]`)), "phone: the Camarilla's details list what is inside it");
    await ph.click(`#web-ph-main .web-inside-list [data-goto="${C(tremere)}"]`); await ph.waitForTimeout(400);
    ok(/Tremere/.test(await ph.textContent('#web-ph-main h3')), 'phone: tapping one goes to it');
    await ph.shot('tremere');
  } catch (e) { errors.push(String(e.stack || e)); }
  await browser.close(); srv.kill();
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  if (fails && process.env.DEBUG) console.log(out);
  console.log(fails ? `${fails} FAILED` : 'All passed');
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
