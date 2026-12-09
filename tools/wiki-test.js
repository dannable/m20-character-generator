// Test for each world's own encyclopedia (WORLDS-PLAN-2026-12-07, phase 4):
// reading pages that follow the baseline; approvers editing directly with
// conflict detection; editors' proposals (edit, create, delete) waiting for
// an approver, who can edit-then-approve or reject; withdrawing; history and
// revert; Storytellers-only sections and hidden pages kept from participants
// and editors (and kept intact through editors' changes); the book changing
// under a world's page; search over a world's pages; the change log.
// Usage: node tools/wiki-test.js <app dir>
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
class Shim { constructor(f) { this.d = new DatabaseSync(f); }
  prepare(sql) { const st = this.d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }
  exec(s) { this.d.exec(s); } pragma(s) { try { this.d.exec('PRAGMA ' + s); } catch {} }
  transaction(fn) { return (...a) => { this.d.exec('BEGIN'); try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } }; } }
const orig = Module._load; Module._load = function (req, ...r) { if (req === 'better-sqlite3') return Shim; return orig.call(this, req, ...r); };
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-test-'));
process.env.DB_PATH = path.join(tmp, 'characters.db'); process.env.DATA_DIR = tmp;
const express = require(path.join(root, 'node_modules/express'));
const db = require(path.join(root, 'server/db.js'));
const C = require(path.join(root, 'server/codex.js'));

db.prepare(`INSERT INTO users (username,email,password_hash,role) VALUES ('own','o@x.co','x','user'),('apr','a@x.co','x','user'),('edi','e@x.co','x','user'),('par','p@x.co','x','user'),('out','x@x.co','x','user')`).run();
const uid = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
const own = uid('own'), apr = uid('apr'), edi = uid('edi'), par = uid('par'), out = uid('out');
const W = Number(db.prepare(`INSERT INTO worlds (name, join_code, created_by) VALUES ('Windy City', 'ABCDEFGH', ?)`).run(own).lastInsertRowid);
for (const [u, r] of [[own, 'owner'], [apr, 'approver'], [edi, 'editor'], [par, 'participant']])
  db.prepare('INSERT INTO world_members (world_id, user_id, role, via) VALUES (?, ?, ?, ?)').run(W, u, r, 'test');

const app = express(); app.use(express.json());
let sess = { userId: own, role: 'user' }; app.use((req, res, n) => { req.session = sess; n(); });
app.use('/api/wiki', require(path.join(root, 'server/routes/wiki.js')));
const as = (id, role = 'user') => { sess = { userId: id, role }; };

const srv = app.listen(0, async () => {
  try {
    const host = 'http://localhost:' + srv.address().port;
    const j = async (m, u, b) => { const r = await fetch(host + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) }; };
    const base = `/api/wiki/${W}`;
    const lucky = C.entries().byId.get('merit:lucky');

    // ── Reading ──
    as(out); let r = await j('GET', `${base}/meta`);
    ok(r.s === 403, 'outsiders cannot read a world’s encyclopedia');
    as(par); r = await j('GET', `${base}/meta`);
    ok(r.s === 200 && r.b.role === 'participant' && !r.b.can.propose && r.b.total > 2500, 'participants read it: the whole baseline is there');
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.s === 200 && r.b.title === lucky.title && r.b.wiki.from_book && !r.b.wiki.changed, 'an untouched page follows the book');
    r = await j('PUT', `${base}/entry/merit:lucky`, { content: { title: 'Lucky' } });
    ok(r.s === 403, 'participants cannot change pages');

    // ── An approver edits directly ──
    as(apr); r = await j('GET', `${base}/entry/merit:lucky`);
    const c0 = { title: r.b.title, summary: r.b.summary, body: r.b.text, tags: r.b.tags.filter(t => !/^(type|line):/.test(t)), stats: r.b.stats, levels: r.b.levels };
    r = await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'House rule: once per chapter.', secret: 'The Prince is secretly Lucky too.' }, message: 'House rule', base_rev: null });
    ok(r.s === 200 && r.b.applied && r.b.rev, 'an approver’s edit applies at once');
    const rev1 = r.b.rev;
    r = await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Stale' }, base_rev: null });
    ok(r.s === 409, 'an edit made from an old copy is refused (someone changed it meanwhile)');
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.summary === 'House rule: once per chapter.' && r.b.secret === 'The Prince is secretly Lucky too.' && r.b.wiki.changed && r.b.wiki.head_rev === rev1, 'the page shows the change; approvers see the Storytellers-only section');
    as(par); r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.summary === 'House rule: once per chapter.' && r.b.secret === null && !JSON.stringify(r.b).includes('secretly Lucky'), 'participants see the change but not the secret');
    as(edi); r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.secret === null && r.b.wiki.can.propose && !r.b.wiki.can.edit, 'editors cannot see secrets either, and may only propose');

    // ── An editor proposes ──
    r = await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Editor wording.', secret: 'overwrite attempt' }, message: 'Clearer', base_rev: rev1 });
    ok(r.s === 200 && !r.b.applied && r.b.proposal, 'an editor’s change becomes a proposal');
    const p1 = r.b.proposal;
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.summary === 'House rule: once per chapter.' && r.b.wiki.proposals.length === 1 && r.b.wiki.proposals[0].mine, 'the page is unchanged until approved, and shows the open proposal');
    as(par); r = await j('GET', `${base}/proposals`);
    ok(r.b.proposals.length === 1 && r.b.proposals[0].title === 'Lucky', 'everyone can see what is waiting');
    r = await j('POST', `${base}/proposals/${p1}/approve`, {});
    ok(r.s === 403, 'participants cannot approve');
    as(edi); r = await j('POST', `${base}/proposals/${p1}/approve`, {});
    ok(r.s === 403, 'editors cannot approve (even their own)');
    as(apr); r = await j('GET', `${base}/proposals/${p1}`);
    ok(r.s === 200 && r.b.content.summary === 'Editor wording.' && r.b.now.summary === 'House rule: once per chapter.' && !r.b.stale, 'the approver sees the proposal against the page as it is');
    ok(r.b.content.secret === 'The Prince is secretly Lucky too.' && !JSON.stringify(r.b).includes('overwrite attempt'), 'an editor cannot slip a secret in; the approver sees the page’s own kept');
    r = await j('POST', `${base}/proposals/${p1}/approve`, { note: 'Thanks' });
    ok(r.s === 200 && r.b.rev, 'approving applies it');
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.summary === 'Editor wording.' && r.b.secret === 'The Prince is secretly Lucky too.', 'the change is in, and the Storytellers-only section survived it');
    r = await j('POST', `${base}/proposals/${p1}/reject`, {});
    ok(r.s === 409, 'a decided proposal cannot be decided again');

    // Edit-then-approve, and stale proposals
    as(edi); r = await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Typo fixx' }, base_rev: r.b?.wiki?.head_rev });
    const p2 = r.b.proposal;
    as(apr); let cur = (await j('GET', `${base}/entry/merit:lucky`)).b;
    await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Approver changed it meanwhile.' }, base_rev: cur.wiki.head_rev });
    r = await j('GET', `${base}/proposals/${p2}`);
    ok(r.b.stale, 'a proposal made before a later change is flagged as stale');
    r = await j('POST', `${base}/proposals/${p2}/approve`, { content: { ...c0, summary: 'Typo fixed, merged by hand.' } });
    cur = (await j('GET', `${base}/entry/merit:lucky`)).b;
    ok(r.s === 200 && cur.summary === 'Typo fixed, merged by hand.', 'an approver can edit a proposal before approving it');

    // Reject and withdraw
    as(edi); const p3 = (await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Nope' }, base_rev: cur.wiki.head_rev })).b.proposal;
    const p4 = (await j('PUT', `${base}/entry/merit:lucky`, { content: { ...c0, summary: 'Never mind' }, base_rev: cur.wiki.head_rev })).b.proposal;
    as(apr); r = await j('POST', `${base}/proposals/${p4}/withdraw`, {});
    ok(r.s === 403, 'only the author can withdraw');
    r = await j('POST', `${base}/proposals/${p3}/reject`, { note: 'Keeping the old wording' });
    as(edi); r = await j('POST', `${base}/proposals/${p4}/withdraw`, {});
    ok(r.s === 200, 'the author withdraws their own');
    r = await j('GET', `${base}/proposals?status=all`);
    const st = Object.fromEntries(r.b.proposals.map(x => [x.id, x.status]));
    ok(st[p1] === 'approved' && st[p3] === 'rejected' && st[p4] === 'withdrawn', 'every decision is kept');
    ok((await j('GET', `${base}/entry/merit:lucky`)).b.summary === 'Typo fixed, merged by hand.', 'rejected and withdrawn changes never apply');

    // ── New pages ──
    r = await j('POST', `${base}/pages`, { content: { type: 'article', title: 'House Rules', body: 'We use **these**.' }, message: 'Start a house rules page' });
    ok(!r.b.applied && r.b.proposal, 'an editor’s new page is a proposal');
    const p5 = r.b.proposal;
    as(par); r = await j('GET', `${base}/entry/article:house-rules`);
    ok(r.s === 404, 'it does not exist until approved');
    as(apr); r = await j('POST', `${base}/proposals/${p5}/approve`, {});
    ok(r.b.page_id === 'article:house-rules', 'approving creates it');
    r = await j('POST', `${base}/pages`, { content: { type: 'merit', line: 'mage', title: 'Lucky', summary: 'A world-only Lucky' }, hidden: false });
    ok(r.b.applied && r.b.id === 'merit:lucky-2', 'an approver’s new page applies at once, with an id that clashes with nothing');
    r = await j('POST', `${base}/pages`, { content: { type: 'article', title: 'The Prince’s Secret', body: 'Only STs.' }, hidden: true });
    const hid = r.b.id;
    as(par); r = await j('GET', `${base}/entry/${encodeURIComponent(hid)}`);
    ok(r.s === 404, 'hidden pages do not exist for participants');
    as(edi); r = await j('GET', `${base}/search?q=prince%E2%80%99s%20secret`);
    ok(r.b.total === 0, '…or editors, even in search');
    as(own); r = await j('GET', `${base}/search?q=house%20rules`);
    ok(r.b.results[0]?.id === 'article:house-rules' && r.b.results[0].world?.created, 'search finds world pages, marked as new');
    r = await j('GET', `${base}/search?changed=1&limit=50`);
    ok(r.b.total === 4 && r.b.results.every(x => x.world), `“changed in this world” lists only this world’s pages (${r.b.total})`);
    r = await j('GET', `${base}/search?q=typo%20fixed`);
    ok(r.b.results.some(x => x.id === 'merit:lucky'), 'search reads the world’s wording, not the book’s');

    // ── Deleting, history and revert ──
    as(edi); r = await j('DELETE', `${base}/entry/article:house-rules`, { message: 'Not needed' });
    ok(!r.b.applied && r.b.proposal, 'an editor’s delete is a proposal');
    as(apr); await j('POST', `${base}/proposals/${r.b.proposal}/approve`, {});
    as(par); ok((await j('GET', `${base}/entry/article:house-rules`)).s === 404, 'approved, the page is gone for readers');
    as(apr); r = await j('DELETE', `${base}/entry/sphere:forces`, { message: 'No Forces in this world' });
    ok(r.b.applied, 'approvers delete directly, even book pages');
    r = await j('GET', `${base}/search?type=sphere`);
    ok(r.b.total === 8, 'a deleted book page drops out of this world');
    r = await j('GET', `${base}/entry/sphere:forces/history`);
    const del = r.b.revisions[0];
    ok(del.kind === 'delete' && r.b.revisions.length === 1, 'history shows the delete');
    r = await j('GET', `${base}/entry/merit:lucky/history`);
    ok(r.b.revisions.length >= 4 && r.b.revisions.some(x => x.proposal_id === p1 && x.by === 'edi'), 'history credits proposals to their author');
    const first = r.b.revisions[r.b.revisions.length - 1];
    r = await j('GET', `${base}/revision/${first.id}`);
    ok(r.b.content.summary === 'House rule: once per chapter.' && r.b.before_label === 'the book' && r.b.before.summary === lucky.summary, 'a revision shows what it changed from the book');
    as(par); r = await j('GET', `${base}/revision/${first.id}`);
    ok(r.b.content.secret === undefined, 'old revisions keep secrets from participants too');
    r = await j('POST', `${base}/entry/merit:lucky/revert`, { rev_id: first.id });
    ok(r.s === 403, 'only approvers revert');
    as(apr); r = await j('POST', `${base}/entry/merit:lucky/revert`, { rev_id: first.id });
    ok(r.s === 200 && (await j('GET', `${base}/entry/merit:lucky`)).b.summary === 'House rule: once per chapter.', 'revert brings back an old version as a new revision');

    // ── The book changes under a world's page ──
    db.prepare(`UPDATE world_revisions SET base_hash = 'old', base_snapshot = ? WHERE id = (SELECT head_rev FROM world_pages WHERE world_id = ? AND page_id = 'merit:lucky')`)
      .run(JSON.stringify({ title: 'Lucky', summary: 'What the book used to say', body: '', tags: [], stats: [], levels: [] }), W);
    require(path.join(root, 'server/wiki.js'))._cache.clear();
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.wiki.book_changed && r.b.wiki.book_changed.was.summary === 'What the book used to say' && r.b.wiki.book_changed.now.summary === lucky.summary, 'when the book moves on, the page says what changed');
    r = await j('POST', `${base}/entry/merit:lucky/book`, { take: true });
    r = await j('GET', `${base}/entry/merit:lucky`);
    ok(r.b.summary === lucky.summary && !r.b.wiki.book_changed && r.b.secret === 'The Prince is secretly Lucky too.', 'taking the book’s version keeps the Storytellers-only section');

    // ── Change log ──
    const acts = db.prepare('SELECT action FROM world_log WHERE world_id = ?').all(W).map(x => x.action);
    for (const a of ['wiki-edit', 'wiki-proposed', 'wiki-approved', 'wiki-rejected', 'wiki-withdrawn', 'wiki-created', 'wiki-deleted', 'wiki-reverted', 'wiki-took-book'])
      ok(acts.includes(a), `the change log records ${a}`);
  } catch (e) { fails++; console.log('FAIL threw', e.stack); }
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'All passed');
  process.exit(fails ? 1 : 0);
});
