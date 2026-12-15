// A V20 vampire's character sheet as a PDF (NPC-VAMPIRE-PLAN phase 5).
// Drawn with pdf-lib in the vampire theme's print form: black and oxblood
// rules on white, dots for ratings. Pages continue as the sheet needs them.
// Called from routes/export.js for character_type 'vampire'.
'use strict';
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const V20 = require('../public/js/data-vampire.js');
const Rules = require('../public/js/vampire-rules.js');

const OX = rgb(0.48, 0.06, 0.09), INK = rgb(0.08, 0.06, 0.06), DIM = rgb(0.38, 0.33, 0.3), RULE = rgb(0.72, 0.64, 0.6);
const W = 612, H = 792, M = 40;

// WinAnsi only: the standard fonts can't encode the rest
function clean(s) {
  return String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/…/g, '...')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '');
}
const cap = s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, x => x.toUpperCase()).replace('Self Control', 'Self-Control');
const find = (list, id) => (V20[list] || []).find(x => x.id === id) || null;
const nameOf = (list, id) => (find(list, id) || {}).name || cap(id);

async function buildVampirePDF(c) {
  const v = (c.vampire && typeof c.vampire === 'object') ? c.vampire : (() => { try { return JSON.parse(c.vampire || '{}'); } catch { return {}; } })();
  const doc = await PDFDocument.create();
  const fR = await doc.embedFont(StandardFonts.TimesRoman), fB = await doc.embedFont(StandardFonts.TimesRomanBold);
  const fI = await doc.embedFont(StandardFonts.TimesRomanItalic), fS = await doc.embedFont(StandardFonts.Helvetica);
  let page, y;
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const need = h => { if (y - h < M) newPage(); };
  const text = (s, x, yy, { f = fR, size = 10, color = INK } = {}) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const width = (s, f, size) => f.widthOfTextAtSize(clean(s), size);
  const wrap = (s, maxW, f, size) => {
    const out = [];
    for (const para of clean(s).split('\n')) {
      let cur = '';
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const t = cur ? cur + ' ' + w : w;
        if (f.widthOfTextAtSize(t, size) > maxW && cur) { out.push(cur); cur = w; } else cur = t;
      }
      if (cur) out.push(cur);
    }
    return out;
  };
  const dots = (x, yy, val, max = 5, r = 3.2) => {
    for (let i = 0; i < max; i++) {
      page.drawCircle({ x: x + i * (r * 2 + 2.4) + r, y: yy + r - 0.5, size: r, borderColor: INK, borderWidth: 0.7, color: i < val ? OX : undefined });
    }
    return max * (r * 2 + 2.4);
  };
  const band = title => {
    need(64); y -= 8;
    title = title.toUpperCase();
    const tw = width(title, fB, 12.5), cx = W / 2;
    page.drawLine({ start: { x: M, y: y - 4 }, end: { x: cx - tw / 2 - 10, y: y - 4 }, thickness: 0.8, color: OX });
    page.drawLine({ start: { x: cx + tw / 2 + 10, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.8, color: OX });
    text(title, cx - tw / 2, y - 8, { f: fB, size: 12.5, color: OX });
    y -= 24;
  };
  // Columns of rated traits: [[heading, [[label, val, spec]]], …]
  const columns = (cols, max = 5) => {
    const cw = (W - 2 * M - (cols.length - 1) * 18) / cols.length;
    const rows = Math.max(...cols.map(c => c[1].length), 1) + 1;
    need(rows * 14 + 4);
    const top = y;
    cols.forEach(([head, list], k) => {
      const x = M + k * (cw + 18); let yy = top;
      text(head, x, yy, { f: fB, size: 10.5 }); yy -= 14;
      if (!list.length) { text('None', x, yy, { f: fI, size: 9.5, color: DIM }); yy -= 14; }
      for (const [label, val, spec, m] of list) {
        const dm = Math.max(m || max, val || 0), dw = dm * 8.8;
        let l = clean(label); const room = cw - dw - 6;
        let s = spec ? ` (${spec})` : '';
        while (width(l + s, fR, 9.5) > room && s.length > 4) s = s.slice(0, -4) + '...)';
        while (width(l + s, fR, 9.5) > room && l.length > 4) l = l.slice(0, -2);
        text(l, x, yy, { size: 9.5 });
        if (s) text(s, x + width(l, fR, 9.5), yy, { f: fI, size: 8.5, color: DIM });
        dots(x + cw - dw, yy, val || 0, dm);
        yy -= 14;
      }
    });
    y = top - rows * 14 - 2;
  };
  const para = (label, s, size = 9.5) => {
    if (!s) return;
    const lines = wrap(s, W - 2 * M, fR, size);
    need(14 + Math.min(lines.length, 6) * (size + 3));
    if (label) { text(label, M, y, { f: fB, size: 10.5 }); y -= 13; }
    for (const l of lines) { need(size + 3); text(l, M, y, { size }); y -= size + 3; }
    y -= 4;
  };

  newPage();
  // Header
  const clan = Rules.clan(v), b = Rules.blood(v), m = Rules.morality(v), d = Rules.derived(v);
  page.drawRectangle({ x: 0, y: H - 74, width: W, height: 74, color: rgb(0.06, 0.04, 0.05) });
  page.drawRectangle({ x: 0, y: H - 78, width: W, height: 4, color: OX });
  text(c.name || 'Unnamed', M, H - 42, { f: fB, size: 24, color: rgb(0.94, 0.9, 0.82) });
  const sub = [clan ? clan.name : 'No clan', `${Rules.generation(v)}th Generation`, v.sect ? nameOf('SECTS', v.sect) : ''].filter(Boolean).join('  ·  ');
  text(sub.replace(/·/g, '-'), M, H - 62, { f: fI, size: 11, color: rgb(0.86, 0.74, 0.43) });
  text('Vampire: The Masquerade 20th Anniversary', W - M - width('Vampire: The Masquerade 20th Anniversary', fS, 8), H - 20, { f: fS, size: 8, color: rgb(0.7, 0.62, 0.55) });
  y = H - 98;
  // Identity
  const id = [['Player', c.player || ''], ['Chronicle', c.chronicle || ''], ['Concept', v.concept], ['Nature', v.nature && nameOf('ARCHETYPES', v.nature)],
    ['Demeanor', v.demeanor && nameOf('ARCHETYPES', v.demeanor)], ['Sire', v.sire], ['Haven', v.haven && v.haven.split('\n')[0]]].filter(r => r[1]);
  const iw = (W - 2 * M) / 3;
  id.forEach(([k, val], i) => {
    const x = M + (i % 3) * iw, yy = y - Math.floor(i / 3) * 14;
    text(k + ':', x, yy, { f: fB, size: 9.5 });
    let s = clean(val); while (width(s, fR, 9.5) > iw - 58 && s.length > 4) s = s.slice(0, -4) + '...';
    text(s, x + 54, yy, { size: 9.5 });
  });
  y -= Math.ceil(id.length / 3) * 14 + 2;

  const maxT = Math.max(5, b.maxTrait || 5);
  band('Attributes');
  columns([['Physical', Rules.ATTRS.physical], ['Social', Rules.ATTRS.social], ['Mental', Rules.ATTRS.mental]]
    .map(([h, list]) => [h, list.map(a => [cap(a), (v.attrs || {})[a] || 0, (v.specialties || {})[a], maxT])]), maxT);
  band('Abilities');
  columns([['Talents', 'talent'], ['Skills', 'skill'], ['Knowledges', 'knowledge']].map(([h, cat]) =>
    [h, V20.ABILITIES.filter(a => a.category === cat && ((v.abilities || {})[a.id] || 0) > 0).map(a => [a.name, v.abilities[a.id], (v.specialties || {})[a.id], maxT])]), maxT);
  band('Advantages');
  const discs = Object.entries(v.disciplines || {}).filter(([, r]) => r > 0);
  columns([
    ['Disciplines', discs.map(([id, r]) => [nameOf('DISCIPLINES', id), r, '', maxT])],
    ['Backgrounds', Object.entries(v.backgrounds || {}).filter(([, r]) => r > 0).map(([id, r]) => [nameOf('BACKGROUNDS', id), r])],
    ['Virtues', m.virtues.map(k => [cap(k), (v.virtues || {})[k] || 0])],
  ], 5);
  // Powers, paths and rituals
  const powerLines = [];
  for (const [id, r] of discs) {
    const disc = find('DISCIPLINES', id); if (!disc) continue;
    const pw = (disc.levels || []).filter(l => l.level <= Math.min(r, 5) || (l.level > 5 && ((v.elder || {})[id] || []).includes(l.name))).map(l => `${l.level} ${l.name}`);
    if (pw.length) powerLines.push(`${disc.name}: ${pw.join(', ')}`);
    const bm = (V20.BLOOD_MAGIC || []).find(x => x.id === id);
    if (bm) {
      const prim = (v.primary || {})[id] && bm.paths.find(p => p.id === v.primary[id]);
      const sec = (v.paths || []).filter(p => p.discipline === id).map(p => { const x = bm.paths.find(q => q.id === p.id); return x ? `${x.name} ${p.rating}` : ''; }).filter(Boolean);
      const rit = (v.rituals || []).filter(x => x.discipline === id).map(x => (bm.rituals.find(q => q.id === x.id) || {}).name).filter(Boolean);
      if (prim || sec.length) powerLines.push(`${bm.name} paths: ${[prim ? `${prim.name} ${Math.min(5, r)} (primary)` : '', ...sec].filter(Boolean).join(', ')}`);
      if (rit.length) powerLines.push(`${bm.name} rituals: ${rit.join(', ')}`);
    }
  }
  if (powerLines.length) { y -= 2; for (const l of powerLines) para('', l, 9); }

  // Morality, Willpower, blood, health
  need(78); y -= 6;
  const mor = Number.isInteger(v.morality_rating) ? v.morality_rating : d.morality;
  const wp = Number.isInteger(v.willpower) ? v.willpower : d.willpower;
  const q = (W - 2 * M) / 4, top = y;
  text(m.name, M, top, { f: fB, size: 10.5 }); dots(M, top - 16, mor, 10, 3);
  const bearing = (m.id === 'humanity' ? V20.HUMANITY : find('PATHS', m.id) || {}).bearing;
  if (bearing) text(`Bearing: ${bearing.name}`, M, top - 30, { f: fI, size: 8.5, color: DIM });
  text('Willpower', M + q, top, { f: fB, size: 10.5 }); dots(M + q, top - 16, wp, 10, 3);
  for (let i = 0; i < 10; i++) page.drawRectangle({ x: M + q + i * 8.4, y: top - 32, width: 6.4, height: 6.4, borderColor: INK, borderWidth: 0.6 });
  text('Blood Pool', M + 2 * q, top, { f: fB, size: 10.5 });
  const pool = b.max || 10, per = Math.min(pool, 50);
  for (let i = 0; i < per; i++) page.drawRectangle({ x: M + 2 * q + (i % 10) * 8.4, y: top - 16 - Math.floor(i / 10) * 8.4, width: 6.4, height: 6.4, borderColor: OX, borderWidth: 0.6 });
  text(`${b.max ?? '-'} max${b.perTurn ? `, ${b.perTurn}/turn` : ''}`, M + 2 * q, top - 22 - Math.ceil(per / 10) * 8.4, { f: fI, size: 8.5, color: DIM });
  text('Health', M + 3 * q, top, { f: fB, size: 10.5 });
  ['Bruised', 'Hurt -1', 'Injured -1', 'Wounded -2', 'Mauled -2', 'Crippled -5', 'Incapacitated'].forEach((h, i) => {
    const yy = top - 13 - i * 10.5;
    text(h, M + 3 * q, yy, { size: 8.5 });
    page.drawRectangle({ x: W - M - 8, y: yy - 1, width: 7, height: 7, borderColor: INK, borderWidth: 0.6 });
  });
  y = top - 13 - 7 * 10.5 - 6;

  // Merits, Flaws, weakness, notes
  const mf = ids => (ids || []).map(id => Rules.merit(id)).filter(Boolean).map(x => `${x.name} (${x.cost})`).join(', ');
  if ((v.merits || []).length || (v.flaws || []).length) {
    band('Merits and Flaws');
    para('Merits', mf(v.merits) || 'None');
    para('Flaws', mf(v.flaws) || 'None');
  }
  if (clan && clan.weakness) { band('Clan Weakness'); para('', [clan.weakness.summary, clan.weakness.effect].filter(Boolean).join(' ')); }
  const notes = [['Image', v.image], ['Roleplaying notes', v.roleplaying], ['History', v.history], ['Haven', v.haven], ['Equipment', v.equipment]].filter(r => r[1]);
  if (notes.length) { band('Notes'); for (const [k, s] of notes) para(k, s); }
  // Experience
  const log = Array.isArray(c.xp_log) ? c.xp_log : (() => { try { return JSON.parse(c.xp_log || '[]') || []; } catch { return []; } })();
  const xp = log.filter(e => e.type === 'spend').reduce((s, e) => s + (e.cost || 0), 0), earned = Number(c.xp_earned) || 0;
  if (!c.is_npc || xp) { need(20); y -= 4; text(c.is_npc ? `Experience since creation: ${xp}` : `Experience: ${earned} earned, ${xp} spent, ${earned - xp} unspent`, M, y, { f: fI, size: 9, color: DIM }); y -= 14; }

  // Footer on every page
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 26 }, end: { x: W - M, y: 26 }, thickness: 0.5, color: RULE });
    p.drawText(clean(`${c.name || ''} - V20 character sheet`), { x: M, y: 15, size: 7.5, font: fS, color: DIM });
    const pn = `${i + 1} / ${pages.length}`;
    p.drawText(pn, { x: W - M - fS.widthOfTextAtSize(pn, 7.5), y: 15, size: 7.5, font: fS, color: DIM });
  });
  return doc.save();
}

module.exports = { buildVampirePDF };
