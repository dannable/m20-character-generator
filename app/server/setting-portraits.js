// Portraits on the Web's nodes (WEB-PLAN-2026-12-04.md, step 2). The
// Storyteller uploads one small image per node. The browser resizes it first;
// the server accepts only JPEG, PNG or WebP of at most MAX_BYTES, checked by
// the file's own bytes, never by what the client claims. Files live under
// DATA_DIR/portraits/s<setting>/<kind>-<id>.<ext>; setting_portraits records
// which nodes have one and a version for cache-busting.
const fs   = require('fs');
const path = require('path');
const db   = require('./db');

const MAX_BYTES = 200 * 1024;
const KINDS = ['faction', 'cast', 'place', 'thread', 'pc'];
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const ROOT = path.join(process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data'), 'portraits');

db.exec(`
  CREATE TABLE IF NOT EXISTS setting_portraits (
    setting_id  INTEGER NOT NULL REFERENCES settings(id) ON DELETE CASCADE,
    node_kind   TEXT NOT NULL,
    node_id     INTEGER NOT NULL,
    ext         TEXT NOT NULL,
    v           INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (setting_id, node_kind, node_id)
  );
`);

// What the bytes say the file is: 'jpg', 'png', 'webp' or null
function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// "data:image/webp;base64,…" or bare base64 → { ok, buf, ext } | { ok: false, error }
function decode(data) {
  const s = String(data || '');
  const m = /^(?:data:image\/[a-z+]+;base64,)?([A-Za-z0-9+/=\s]+)$/.exec(s);
  if (!m) return { ok: false, error: 'Send the picture as a base64 image.' };
  if (m[1].length > Math.ceil(MAX_BYTES * 4 / 3) + 16) return { ok: false, error: 'That picture is too big (200 KB at most).' };
  const buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64');
  if (!buf.length || buf.length > MAX_BYTES) return { ok: false, error: 'That picture is too big (200 KB at most).' };
  const ext = sniff(buf);
  if (!ext) return { ok: false, error: 'Use a JPEG, PNG or WebP picture.' };
  return { ok: true, buf, ext };
}

const dir = sid => path.join(ROOT, 's' + Number(sid));
const file = (sid, kind, id, ext) => path.join(dir(sid), `${kind}-${Number(id)}.${ext}`);
const get = (sid, kind, id) => db.prepare('SELECT * FROM setting_portraits WHERE setting_id = ? AND node_kind = ? AND node_id = ?').get(sid, kind, id);
const list = sid => db.prepare('SELECT node_kind kind, node_id id, v FROM setting_portraits WHERE setting_id = ?').all(sid);

function save(sid, kind, id, buf, ext) {
  fs.mkdirSync(dir(sid), { recursive: true });
  const old = get(sid, kind, id);
  if (old && old.ext !== ext) { try { fs.unlinkSync(file(sid, kind, id, old.ext)); } catch {} }
  fs.writeFileSync(file(sid, kind, id, ext), buf);
  db.prepare(`INSERT INTO setting_portraits (setting_id, node_kind, node_id, ext, v) VALUES (?, ?, ?, ?, 1)
              ON CONFLICT(setting_id, node_kind, node_id) DO UPDATE SET ext = excluded.ext, v = v + 1`).run(sid, kind, id, ext);
  return get(sid, kind, id);
}
function remove(sid, kind, id) {
  const p = get(sid, kind, id);
  if (!p) return false;
  try { fs.unlinkSync(file(sid, kind, id, p.ext)); } catch {}
  db.prepare('DELETE FROM setting_portraits WHERE setting_id = ? AND node_kind = ? AND node_id = ?').run(sid, kind, id);
  return true;
}
// A whole setting's pictures (when the setting itself is deleted)
function removeAll(sid) {
  try { fs.rmSync(dir(sid), { recursive: true, force: true }); } catch {}
}
// Send a portrait: { path, type } or null
function read(sid, kind, id) {
  const p = get(sid, kind, id);
  if (!p) return null;
  const f = file(sid, kind, id, p.ext);
  return fs.existsSync(f) ? { path: f, type: TYPES[p.ext] } : null;
}

module.exports = { MAX_BYTES, KINDS, sniff, decode, save, remove, removeAll, read, list, get };
