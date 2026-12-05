// Test for the Obsidian export (WEB-PLAN-2026-12-04.md, step 7b): a setting
// downloads as a .zip of Markdown notes that a real unzip opens; one note per
// faction, NPC, place and thread plus an index; frontmatter; every tie a
// [[wiki-link]] to a file that exists; safe, unique filenames; player
// characters named in plain text only; portraits as attachments; the same
// access rules as the JSON export.
// Usage: node tools/setting-obsidian-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setting-obsidian-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const { zip, crc32 } = require(path.join(root, 'server/zip-store.js'));
const Obs = require(path.join(root, 'server/setting-obsidian.js'));

// Unzip with Python's zipfile (a real, independent reader) into a fresh folder
const unzip = (buf, name) => {
  const zf = path.join(tmp, name + '.zip'), out = path.join(tmp, name);
  fs.writeFileSync(zf, buf); fs.mkdirSync(out);
  execFileSync('python3', ['-I', '-m', 'zipfile', '-t', zf], { stdio: 'pipe' });
  execFileSync('python3', ['-I', '-m', 'zipfile', '-e', zf, out], { stdio: 'pipe' });
  const files = fs.readdirSync(out, { recursive: true }).map(f => f.split(path.sep).join('/')).filter(f => fs.statSync(path.join(out, f)).isFile());
  return { out, files, read: f => fs.readFileSync(path.join(out, f), 'utf8') };
};

// ── The zip writer on its own ──
ok(crc32(Buffer.from('123456789')) === 0xcbf43926, 'CRC-32 check value');
{
  const z = unzip(zip([{ name: 'Café/ünïcode note.md', data: 'héllo' }, { name: 'empty.txt', data: '' }, { name: 'bin.dat', data: Buffer.from([0, 255, 1]) }]), 'unit');
  ok(z.files.sort().join() === ['Café/ünïcode note.md', 'bin.dat', 'empty.txt'].sort().join() && z.read('Café/ünïcode note.md') === 'héllo'
    && fs.readFileSync(path.join(z.out, 'bin.dat')).equals(Buffer.from([0, 255, 1])), 'zip: UTF-8 names, empty and binary files round-trip');
  let hasUnzip = true; try { execFileSync('unzip', ['-v'], { stdio: 'pipe' }); } catch { hasUnzip = false; }
  if (hasUnzip) {
    const zf = path.join(tmp, 'unit.zip');
    ok(/No errors detected/.test(execFileSync('unzip', ['-t', zf], { encoding: 'utf8' })), 'zip: unzip -t finds no errors');
  }
}
ok(Obs.safeName('a/b\\c:d*e?f"g<h>i|j#k^l[m]n') === 'a-b-c-d-e-f-g-h-i-j-k-l-m-n' && Obs.safeName('  .hidden. ') === 'hidden' && Obs.safeName('CON') === 'CON_'
  && Obs.safeName('') === 'Untitled' && Obs.safeName('x'.repeat(300)).length === 100, 'safe filenames');

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','awakened'),('mira','m@x.co','x','awakened'),('other','o@x.co','x','awakened')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const stId = uid('st'), otherId = uid('other');
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','OBS01',1)`).run(stId).lastInsertRowid);
const mira = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(uid('mira'), 'Mira Vance', 'awakened', c1).lastInsertRowid);
const app = express(); app.use(express.json());
let sess = { userId: stId, role: 'awakened' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/setting-players.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const get = async u => { const r = await fetch(host + u); return { s: r.status, h: r.headers, buf: Buffer.from(await r.arrayBuffer()) }; };
    const C = `/api/chronicles/${c1}`, P = `${C}/setting`;
    // ── Build a city ──
    await j('PUT', `${P}/calendar`, { now: '1999-10-12' });
    const cam = (await j('POST', `${P}/factions`, { name: 'Camarilla', line: 'vampire', tier: 4, assets: { might: 4 }, tags: ['court house', '1999'], notes: 'Old money, older grudges.' })).b.id;
    const tor = (await j('POST', `${P}/factions`, { name: 'Toreador', line: 'vampire', parent_id: cam })).b.id;
    const sab = (await j('POST', `${P}/factions`, { name: 'Sabbat', line: 'vampire' })).b.id;
    const lodin1 = (await j('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: tor, role: 'Harpy' })).b.id;
    const lodin2 = (await j('POST', `${P}/cast`, { name: 'Lodin', line: 'vampire', faction_id: cam, role: 'Prince', notes: 'Secretly afraid of the dark.' })).b.id;
    const AWK = 'Ms. Q: "The/Hand" <x>|?*#^[y]';
    const awk = (await j('POST', `${P}/cast`, { name: AWK, line: 'mortal' })).b.id;
    await j('PUT', `${P}/factions/${cam}`, { leader_cast_id: lodin2 });
    const ely = (await j('POST', `${P}/places`, { name: 'Elysium', line: 'vampire', controller_id: cam, contested: [sab] })).b.id;
    await j('POST', `${P}/places`, { name: 'Camarilla', line: 'vampire' });   // same name as a faction
    await j('POST', `${P}/places`, { name: 'CON', line: 'mortal' });
    const ghoul = (await j('POST', `${P}/threads`, { name: 'The missing ghoul', kind: 'quest', steps: [{ text: 'Ask around', shown: true }, { text: 'Find the body', done: true }], deadline: '1999-10-31' })).b.id;
    const l1 = (await j('POST', `${P}/links`, { a: { kind: 'cast', id: lodin2 }, b: { kind: 'thread', id: ghoul }, type: 'secret', hidden: true, label: 'He knows' })).b.id;
    await j('PUT', `${P}/links/${l1}`, { strength: 5, notes: 'He paid the ghoul to vanish.' });
    await j('POST', `${P}/links`, { a: { kind: 'cast', id: awk }, b: { kind: 'faction', id: sab }, type: 'enemy' });
    await j('POST', `${P}/links`, { a: { kind: 'pc', id: mira }, b: { kind: 'cast', id: lodin2 }, type: 'boon', label: 'a trivial boon' });
    await j('PUT', `${P}/relations`, { a: cam, b: sab, value: -3, note: 'War' });
    let r = await j('POST', `${P}/goals`, { faction_id: cam, title: 'Hold Elysium', kind: 'standard', scope: 'major', target_faction_id: sab, participants: [tor], leverage: [{ cast_id: lodin2, bonus: 2 }], target_place_id: ely });
    ok(r.s === 201, 'a goal');
    await j('POST', `${P}/events`, { title: 'Masquerade ball', date: '1999-10-31', kind: 'festival', faction_id: tor });
    await j('POST', `${P}/events`, { title: 'Old feast', date: '1999-01-01' });
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    ok((await j('PUT', `${P}/portraits/cast/${lodin2}`, { data: 'data:image/png;base64,' + PNG })).s === 200, 'a portrait');
    const sid = db.prepare('SELECT setting_id FROM chronicles WHERE id = ?').get(c1).setting_id;
    await j('PUT', `/api/living-settings/${sid}`, { year: '1999', description: 'The Windy City, by night.' });

    // ── Export ──
    let res = await get(`/api/living-settings/${sid}/export?format=obsidian&portraits=1`);
    ok(res.s === 200 && res.h.get('content-type') === 'application/zip' && /attachment; filename="chicago\.obsidian\.zip"/.test(res.h.get('content-disposition') || ''), 'the vault downloads as a zip');
    ok(res.buf.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])), 'it is a zip file');
    const z = unzip(res.buf, 'vault');
    const notes = z.files.filter(f => f.endsWith('.md'));
    const inFolder = d => notes.filter(f => f.startsWith(`Chicago/${d}/`));
    ok(z.files.every(f => f.startsWith('Chicago/')), 'everything sits in one vault folder named after the city');
    ok(z.files.includes('Chicago/Chicago.md'), 'an index note for the city');
    ok(inFolder('Factions').length === 3 && inFolder('NPCs').length === 3 && inFolder('Places').length === 3 && inFolder('Threads').length === 1 && notes.length === 11,
      'one note per faction, NPC, place and thread, in their folders');
    ok(z.files.includes('Chicago/NPCs/Lodin.md') && z.files.includes('Chicago/NPCs/Lodin (NPC).md'), 'two NPCs with one name both get a note');
    ok(z.files.includes('Chicago/Factions/Camarilla.md') && z.files.includes('Chicago/Places/Camarilla (Place).md'), 'a place named like a faction gets its own filename');
    ok(z.files.includes('Chicago/Places/CON_.md'), 'a name Windows reserves is changed');
    const awkFile = inFolder('NPCs').find(f => f.includes('Ms. Q'));
    ok(awkFile && !/[\\:*?"<>|#^[\]]/.test(awkFile.replace(/^Chicago\/NPCs\//, '')), 'awkward characters are stripped from filenames: ' + awkFile);
    ok(!z.files.some(f => /mira/i.test(f)) && !notes.some(f => /\[\[[^\]]*Mira/.test(z.read(f))), 'player characters are not notes and are never linked');

    // Every [[link]] and ![[embed]] points at a file in the vault
    const byBase = new Set(z.files.map(f => path.posix.basename(f).replace(/\.md$/, '').toLowerCase()));
    const byPath = new Set(z.files.map(f => f.replace(/^Chicago\//, '').replace(/\.md$/, '').toLowerCase()));
    const broken = [];
    let nLinks = 0;
    for (const f of notes) for (const m of z.read(f).matchAll(/!?\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
      nLinks++;
      const t = m[1].trim().toLowerCase();
      if (!byBase.has(t) && !byPath.has(t)) broken.push(`${f} → ${m[1]}`);
    }
    ok(nLinks > 30 && !broken.length, `every wiki-link resolves (${nLinks} links)${broken.length ? ': ' + broken.join('; ') : ''}`);
    ok(notes.every(f => /^---\nkind: "(setting|faction|npc|place|thread)"\n[\s\S]*?\n---\n/.test(z.read(f))), 'every note starts with YAML frontmatter and its kind');

    const cm = z.read('Chicago/Factions/Camarilla.md');
    ok(/game_line: "vampire"/.test(cm) && /tier: 4/.test(cm) && /  - "m20\/faction"/.test(cm) && /  - "court-house"/.test(cm) && !/  - "1999"/.test(cm), 'faction frontmatter: line, tier, tags (made Obsidian-safe)');
    ok(/leader: "\[\[Lodin \(NPC\)\|Lodin\]\]"/.test(cm), 'the leader property links to the right Lodin');
    ok(/## Ties[\s\S]*- Sub-factions: \[\[Toreador\]\][\s\S]*- Leader: \[\[Lodin \(NPC\)\|Lodin\]\][\s\S]*- Members: \[\[Lodin \(NPC\)\|Lodin\]\][\s\S]*- Holds: \[\[Elysium\]\]/.test(cm),
      'faction ties: sub-factions, leader, members, holdings');
    ok(/## Standing\n\n- \[\[Sabbat\]\]: −3 — War/.test(cm), 'standing as a list with its value and note');
    ok(/## Goals\n\n- \*\*Hold Elysium\*\* \(0\/\d+, active, major\) — aimed at \[\[Sabbat\]\] and \[\[Elysium\]\]; with \[\[Toreador\]\]; leverage: \[\[Lodin \(NPC\)\|Lodin\]\]/.test(cm), 'the faction’s goals with their links');
    ok(/## Storyteller notes\n\nOld money, older grudges\./.test(cm) && /- Assets: Might 4/.test(cm), 'Storyteller notes under their own heading; Assets');
    ok(/Back to \[\[Chicago\]\]/.test(cm), 'notes link back to the index');
    ok(/- Part of: \[\[Camarilla\]\]/.test(z.read('Chicago/Factions/Toreador.md')) && /Masquerade ball/.test(z.read('Chicago/Factions/Toreador.md')), 'part of its parent faction; its own events');

    const lo = z.read('Chicago/NPCs/Lodin (NPC).md');
    ok(/role: "Prince"/.test(lo) && /faction: "\[\[Camarilla\]\]"/.test(lo) && /aliases:\n  - "Lodin"/.test(lo), 'NPC frontmatter: role, faction link, alias');
    ok(/- Member of: \[\[Camarilla\]\]/.test(lo) && /- Leads: \[\[Camarilla\]\]/.test(lo), 'NPC ties: member of, leads');
    ok(/- \*\*Secret\*\* → hides something from \[\[The missing ghoul\]\] \(one way · strength 5\/5 · “He knows” · Storyteller only\)\n    He paid the ghoul to vanish\./.test(lo), 'a story link with its type, direction, strength, label, Storyteller-only flag and notes');
    ok(/## Player characters\n\n- Mira Vance owes a boon to them \(a trivial boon\)\./.test(lo), 'a tie to a player character is named in plain text');
    ok(/## Storyteller notes\n\nSecretly afraid of the dark\./.test(lo), 'NPC Storyteller notes');
    ok(/!\[\[Attachments\/Lodin \(NPC\)\.png\|240\]\]/.test(lo) && fs.readFileSync(path.join(z.out, 'Chicago/Attachments/Lodin (NPC).png')).equals(Buffer.from(PNG, 'base64')), 'the portrait is a file in Attachments, embedded in the note');
    ok(/- Member of: \[\[Toreador\]\]/.test(z.read('Chicago/NPCs/Lodin.md')) && !/Leads/.test(z.read('Chicago/NPCs/Lodin.md')), 'the other Lodin keeps his own ties');
    ok(/- \*\*Enemy\*\* ↔ is the enemy of \[\[Sabbat\]\]/.test(z.read(awkFile)) && /# Ms\. Q: "The\/Hand" <x>\|\?\*#\^\[y\]/.test(z.read(awkFile)), 'the awkward NPC keeps her full name in the note');
    ok(/- \*\*Enemy\*\* ↔ is the enemy of \[\[Ms\. Q- -The-Hand- -x-------y-\|Ms\. Q: "The\/Hand" <x>\?\*#\^y\]\]/.test(z.read('Chicago/Factions/Sabbat.md')), 'links to her use the safe filename and her name');

    const el = z.read('Chicago/Places/Elysium.md');
    ok(/held_by: "\[\[Camarilla\]\]"/.test(el) && /- Held by: \[\[Camarilla\]\]/.test(el) && /- Contested by: \[\[Sabbat\]\]/.test(el), 'place ties: held by the faction (not the place of the same name), contested by');
    const th = z.read('Chicago/Threads/The missing ghoul.md');
    ok(/type: "quest"/.test(th) && /status: "open"/.test(th) && /- \[ \] Ask around \*\(players see this\)\*/.test(th) && /- \[x\] Find the body/.test(th), 'thread: type, status and steps as checkboxes');
    ok(/- \*\*Secret\*\* ← is kept in the dark by \[\[Lodin \(NPC\)\|Lodin\]\]/.test(th), 'the far end of a one-way link reads the other way');

    const ix = z.read('Chicago/Chicago.md');
    ok(/^---\nkind: "setting"\nyear: "1999"\ndate_in_game: "1999-10-12"/.test(ix) && /# Chicago \(1999\)/.test(ix) && /The Windy City, by night\./.test(ix), 'index: name, year, date and description');
    const linked = new Set([...ix.matchAll(/\[\[([^\]|]+)/g)].map(m => m[1]));
    ok(notes.filter(f => f !== 'Chicago/Chicago.md').every(f => linked.has(path.posix.basename(f, '.md'))), 'the index links to every note');
    ok(/## Goals\n\n- \[\[Camarilla\]\]: \*\*Hold Elysium\*\*/.test(ix), 'index lists the goals');
    ok(/## Upcoming events\n\n- 1999-10-31: \*\*Masquerade ball\*\* \(festival\) — \[\[Toreador\]\]/.test(ix) && !/Old feast/.test(ix), 'index lists upcoming events, not past ones');

    // Without portraits: no attachments
    res = await get(`/api/living-settings/${sid}/export?format=obsidian`);
    const z2 = unzip(res.buf, 'vault2');
    ok(res.s === 200 && !z2.files.some(f => f.includes('Attachments')) && !/!\[\[/.test(z2.read('Chicago/NPCs/Lodin (NPC).md')), 'no portraits unless asked');
    // The JSON export is unchanged
    res = await get(`/api/living-settings/${sid}/export`);
    ok(res.s === 200 && /application\/json/.test(res.h.get('content-type')) && JSON.parse(res.buf.toString()).format === 'm20-living-setting', 'the JSON export still works as before');

    // ── Access ──
    sess = { userId: otherId, role: 'awakened' };
    ok((await get(`/api/living-settings/${sid}/export?format=obsidian`)).s === 403, 'nobody else can export the vault');
    ok((await get(`/api/living-settings/999999/export?format=obsidian`)).s === 404, 'a setting that does not exist');
    sess = { userId: otherId, role: 'guest' };
    ok((await get(`/api/living-settings/${sid}/export?format=obsidian`)).s === 403, 'guests cannot');
    sess = { userId: stId, role: 'awakened' };
  } catch (e) { fails++; console.error(e); }
  srv.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
});
