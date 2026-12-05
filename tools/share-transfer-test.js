// Test for share IDs, transfer offers and troupe Storytellers: every user has
// a share ID; characters and Storyteller places move only when the recipient
// accepts; extra Storytellers get the owner's rights (chronicle, sessions,
// setting); removing the owner promotes another; a handed-over chronicle takes
// its setting unless another of the sender's chronicles uses it.
// Usage: node tools/share-transfer-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'share-transfer-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('st','s@x.co','x','user'),('mira','m@x.co','x','user'),('cost','c@x.co','x','user'),('guesty','g@x.co','x','guest')`).run();
const U = n => db.prepare('SELECT * FROM users WHERE username = ?').get(n);
const st = U('st'), mira = U('mira'), cost = U('cost'), guest = U('guesty');
const fmt = v => v.slice(0, 4) + '-' + v.slice(4);
const c1 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Chicago','SHR01',1)`).run(st.id).lastInsertRowid);
const c2 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Gary','SHR02',1)`).run(st.id).lastInsertRowid);
const c3 = Number(db.prepare(`INSERT INTO chronicles (user_id,name,join_code,is_active) VALUES (?,'Aurora','SHR03',1)`).run(st.id).lastInsertRowid);
const sA = Number(db.prepare(`INSERT INTO settings (user_id,name,year) VALUES (?,'Chicago','1999')`).run(st.id).lastInsertRowid);
const sB = Number(db.prepare(`INSERT INTO settings (user_id,name,year) VALUES (?,'Gary','1999')`).run(st.id).lastInsertRowid);
db.prepare('UPDATE chronicles SET setting_id = ? WHERE id IN (?, ?)').run(sA, c1, c2);   // Chicago and Gary share sA
db.prepare('UPDATE chronicles SET setting_id = ? WHERE id = ?').run(sB, c3);
const pc = Number(db.prepare(`INSERT INTO characters (user_id,name,character_type,chronicle_id,is_npc) VALUES (?,?,?,?,0)`).run(mira.id, 'Mira', 'awakened', c1).lastInsertRowid);

const app = express(); app.use(express.json());
let sess = { userId: st.id, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/chronicles', require(path.join(root, 'server/routes/chronicles.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/sessions.js')));
app.use('/api/chronicles', require(path.join(root, 'server/routes/living-settings.js')).chronicleRouter);
app.use('/api/living-settings', require(path.join(root, 'server/routes/living-settings.js')).settingsRouter);
app.use('/api/settings', require(path.join(root, 'server/routes/settings.js')));
app.use('/api/transfers', require(path.join(root, 'server/routes/transfers.js')));
const as = u => { sess = { userId: u.id, role: u.role }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const offer = (kind, item_id, to) => j('POST', '/api/transfers', { kind, item_id, to });

    // ── Share IDs ──
    const ids = db.prepare('SELECT share_id FROM users').all().map(r => r.share_id);
    ok(ids.every(v => /^[0-9A-F]{8}$/.test(v)) && new Set(ids).size === ids.length, 'every user has a unique 8-digit share ID');
    db.prepare(`INSERT INTO users (username,email,password_hash) VALUES ('late','l@x.co','x')`).run();
    ok(/^[0-9A-F]{8}$/.test(U('late').share_id), 'a new account gets one too');
    as(mira); const acct = await j('GET', '/api/settings');
    ok(acct.b.share_id === fmt(mira.share_id), 'the account page shows it as ABCD-1234');
    const look = await j('GET', `/api/transfers/lookup/${mira.share_id.toLowerCase()}`);
    ok(look.s === 200 && look.b.username === 'mira', 'a share ID looks up its owner, in any case and with or without the dash');
    ok((await j('GET', `/api/transfers/lookup/${guest.share_id}`)).s === 404 && (await j('GET', '/api/transfers/lookup/ZZZZ')).s === 404, 'guests and nonsense are not found');

    // ── Giving a character away ──
    as(st);
    ok((await offer('character', pc, fmt(cost.share_id))).s === 403, 'only the player can hand on their character');
    as(mira);
    ok((await offer('character', pc, mira.share_id)).s === 400, 'not to yourself');
    ok((await offer('character', pc, '0000-0000')).s === 404 && (await offer('character', pc, guest.share_id)).s === 404, 'not to an unknown ID or a guest');
    const o1 = await offer('character', pc, fmt(cost.share_id));
    ok(o1.s === 201 && o1.b.to.username === 'cost' && o1.b.item_name === 'Mira', 'an offer is sent by share ID');
    ok((await offer('character', pc, fmt(st.share_id))).s === 409, 'one open offer per character');
    ok(db.prepare('SELECT user_id FROM characters WHERE id = ?').get(pc).user_id === mira.id, 'nothing moves before it is accepted');
    as(cost); let mine = await j('GET', '/api/transfers');
    ok(mine.b.incoming.length === 1 && mine.b.incoming[0].from.username === 'mira' && mine.b.incoming[0].from.share_id === fmt(mira.share_id), 'the recipient sees who it is from');
    ok((await j('POST', `/api/transfers/${o1.b.id}/decline`)).s === 200 && !(await j('GET', '/api/transfers')).b.incoming.length, 'they can decline it');
    as(mira); const o2 = await offer('character', pc, cost.share_id);
    ok((await j('DELETE', `/api/transfers/${o2.b.id}`)).s === 200, 'the sender can cancel');
    const o3 = await offer('character', pc, cost.share_id);
    as(st); ok((await j('POST', `/api/transfers/${o3.b.id}/accept`)).s === 404, 'only the recipient can accept');
    as(cost); const acc = await j('POST', `/api/transfers/${o3.b.id}/accept`);
    const moved = db.prepare('SELECT user_id, chronicle_id FROM characters WHERE id = ?').get(pc);
    ok(acc.s === 200 && moved.user_id === cost.id && moved.chronicle_id === c1, 'on accepting, the character is theirs and stays in its chronicle');

    // ── Inviting a second Storyteller ──
    as(mira); ok((await offer('storyteller', c1, cost.share_id)).s === 403, 'a player cannot invite Storytellers');
    as(st);
    const inv = await offer('storyteller', c1, fmt(cost.share_id));
    as(cost); ok((await j('GET', `/api/chronicles/${c1}`)).s === 403, 'before accepting, no access');
    ok((await j('POST', `/api/transfers/${inv.b.id}/accept`)).s === 200, 'they accept the invite');
    const det = await j('GET', `/api/chronicles/${c1}`);
    ok(det.s === 200 && det.b.is_st === true && det.b.storytellers.map(u => u.username).join() === 'st,cost' && det.b.storytellers[0].owner, 'the co-Storyteller opens it; the owner is listed first');
    ok(det.b.members[0].owner_share_id === fmt(cost.share_id), 'members show their player’s share ID');
    ok((await j('GET', '/api/chronicles')).b.some(c => c.id === c1) && !(await j('GET', '/api/chronicles/playing')).b.some(c => c.id === c1), 'it is listed with the chronicles they run, not ones they play in');
    ok((await j('GET', `/api/chronicles/${c1}/sessions`)).s === 200, 'they can run its sessions');
    ok((await j('GET', `/api/chronicles/${c1}/setting`)).s === 200, 'and work in its setting');
    const sets = (await j('GET', '/api/living-settings')).b;
    ok(sets.some(s => s.id === sA && s.mine === false) && !sets.some(s => s.id === sB), 'its setting is on their list as shared; others are not');
    ok((await j('PUT', `/api/living-settings/${sA}`, { description: 'Edited by the troupe' })).s === 200, 'and they can edit it');
    ok((await offer('storyteller', c1, st.share_id)).s === 409, 'not someone who already runs it');
    // Equal rights: the co-Storyteller removes the owner, who is replaced
    const rm = await j('DELETE', `/api/chronicles/${c1}/storytellers/${st.id}`);
    ok(rm.s === 200 && db.prepare('SELECT user_id FROM chronicles WHERE id = ?').get(c1).user_id === cost.id && rm.b.storytellers.length === 1, 'removing the owner makes the other Storyteller the owner');
    ok((await j('DELETE', `/api/chronicles/${c1}/storytellers/${cost.id}`)).s === 400, 'the last Storyteller cannot be removed');
    db.prepare('UPDATE chronicles SET user_id = ? WHERE id = ?').run(st.id, c1);   // back to the start

    // ── Handing a chronicle over ──
    as(st);
    const h1 = await offer('chronicle', c1, mira.share_id);   // sA is shared with Gary: it stays
    as(mira); ok((await j('POST', `/api/transfers/${h1.b.id}/accept`)).s === 200, 'the hand-over is accepted');
    ok(db.prepare('SELECT user_id FROM chronicles WHERE id = ?').get(c1).user_id === mira.id && !db.prepare('SELECT 1 FROM chronicle_storytellers WHERE chronicle_id = ? AND user_id = ?').get(c1, st.id), 'the chronicle is theirs and the sender is out');
    ok(db.prepare('SELECT user_id FROM settings WHERE id = ?').get(sA).user_id === st.id, 'a setting another of the sender’s chronicles uses stays with the sender');
    ok((await j('GET', `/api/chronicles/${c1}/setting`)).s === 200, 'the new owner still works in it through the chronicle');
    as(st);
    const h2 = await offer('chronicle', c3, mira.share_id);   // sB only serves Aurora: it goes too
    as(mira); const a2 = await j('POST', `/api/transfers/${h2.b.id}/accept`);
    ok(a2.b.setting_moved && db.prepare('SELECT user_id FROM settings WHERE id = ?').get(sB).user_id === mira.id, 'a setting only that chronicle uses goes with it');

    // ── Offers lapse with what they offer ──
    as(st); const gone = await offer('storyteller', c2, cost.share_id);
    ok(gone.s === 201, 'an invite to Gary');
    db.prepare('DELETE FROM chronicles WHERE id = ?').run(c2);
    ok(!db.prepare('SELECT 1 FROM transfer_offers WHERE id = ?').get(gone.b.id), 'deleting the chronicle withdraws it');
    as(guest); ok((await j('GET', '/api/transfers')).s === 403, 'guests have no transfers');
  } catch (e) { console.error(e); fails++; }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
