#!/usr/bin/env node
// Extracts rulebook text for encyclopedia (codex) entries from plain-text dumps of the books
// (pdftotext output, plain or -layout) and writes it to a JSON file outside the repo.
//
//   node tools/import-book-text.js <sources dir> <out.json>
//   e.g. node tools/import-book-text.js /opt/M20/sources-txt /opt/M20/data/book-text.json
//
// The book text is copyrighted and must never be written inside the (public) repo.
// For each entry ref { book, page, to? } whose book has a text file, the entry's heading (title or
// an aka) is looked for on the printed page (+-2, or the to-range); the text runs from the heading
// to the next sibling heading or a structural boundary, capped at ~8,000 characters. Precision over
// recall: when no confident heading is found, the entry is skipped.
'use strict';
const fs = require('fs');
const path = require('path');

const CAP = 8000;
// Books searched whole, by unique heading, for entries whose cited pages don't hold them.
// (codex.BOOKS wins if it defines the same key.)
const FALLBACK_BOOKS = { BoS: { title: 'M20 Book of Secrets', file: 'M20 Book of Secrets' } };
const FALLBACKS = [
  { key: 'BoS', types: ['merit', 'flaw'] },        // "Acute Senses (1 or 3 pt. Merit)" - cost required
  { key: 'BoS', types: ['ability'], tag: 'secondary' },
];
const SLACK = 2; // pages either side of the cited page

// ---------- text helpers ----------
function norm(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[’‘`´]/g, "'").replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
const isDotLine = t => /^[•●X✕\s]+$/.test(t) && /[•●]|^X$/.test(t);
const COST_RE = /\(\s*(?:[0-9][0-9\s,–—\-+to or]*)\s*(?:pt|point)s?\.?\s[^)]*?\b(Merit|Flaw)s?\b[^)]*\)/i;
const LABEL_RE = /^[A-Z][A-Za-z’']*(?: [A-Za-z’']+){0,2}:\s/; // "Possessed By: ...", "System: ..."
// a line ending in one of these words may well continue with a capitalised name
const CONTINUES = /(?:^|\s)(the|a|an|of|and|or|nor|in|into|to|for|by|with|from|as|at|on|onto|upon|than|called|named|known|between|among|his|her|their|its|our|your|my|this|that|these|those|both|either|neither|about|against|via|like|unlike|toward|towards|under|over|beyond|within|without|through|across|whose|every|each|some|any|no|all|new|old|great|young|elder|ancient|so-called|vs)$/i;
const TERMINAL = /[.!?:”"’)…]$/;

// ---------- page parsing ----------
// Page-number candidates on a raw (untrimmed) line: a bare number, or a number at either end of a
// footer separated from the running title by a wide gap (as -layout output gives).
function pageNumberOf(raw) {
  const t = raw.trim();
  let m = /^(\d{1,4})$/.exec(t);
  if (m) return +m[1];
  if (t.length > 120) return null;
  m = /^(\d{1,4})\s{3,}[A-Za-z][^.]{0,90}$/.exec(t) || /^[A-Za-z][^.]{0,90}?\s{3,}(\d{1,4})$/.exec(t);
  return m ? +m[1] : null;
}

function looksLayout(text) {
  const lines = text.split('\n').filter(l => l.trim().length > 30);
  if (!lines.length) return false;
  const wide = lines.filter(l => /\S {4,}\S/.test(l.trim())).length;
  return wide / lines.length > 0.2;
}

// Split one -layout page into reading order: left column, then right column. Lines that run across
// the gutter (titles, footers) stay whole, in the left stream. Returns { text, indent } records.
function splitColumns(rawLines) {
  const lines = rawLines.map(l => l.replace(/\t/g, '    ').replace(/\s+$/, ''));
  const W = lines.reduce((m, l) => Math.max(m, l.length), 0);
  const nonEmpty = lines.filter(l => l.trim()).length;
  const rec = (l) => ({ text: l.trim(), indent: l.length - l.trimStart().length });
  if (W < 70 || nonEmpty < 4) return dedent(lines.map(rec));
  const cov = new Array(W + 1).fill(0);
  for (const l of lines) for (let x = 0; x < l.length; x++) if (l[x] !== ' ' && (l[x + 1] === undefined || l[x + 1] !== ' ' || l[x - 1] !== ' ')) cov[x]++;
  let g = -1, best = Infinity;
  const lo = Math.floor(W * 0.3), hi = Math.ceil(W * 0.7), mid = W / 2;
  for (let x = lo; x <= hi; x++) {
    if (cov[x] < best || (cov[x] === best && Math.abs(x - mid) < Math.abs(g - mid))) { best = cov[x]; g = x; }
  }
  // the gutter must be nearly empty and both sides must carry text
  const leftN = lines.filter(l => l.slice(0, g).trim()).length, rightN = lines.filter(l => l.slice(g).trim()).length;
  if (best > Math.max(2, nonEmpty * 0.12) || leftN < 3 || rightN < 3) return dedent(lines.map(rec));
  const left = [], right = [];
  for (const l of lines) {
    if (l[g] && l[g] !== ' ' && l[g - 1] && l[g - 1] !== ' ') { left.push(l); right.push(''); continue; }
    left.push(l.slice(0, g)); right.push(l.slice(g));
  }
  return dedent(left.map(rec)).concat([{ text: '', indent: 0 }], dedent(right.map(rec)));
}
function dedent(recs) {
  const ind = recs.filter(r => r.text).map(r => r.indent);
  const base = ind.length ? Math.min(...ind) : 0;
  return recs.map(r => ({ text: r.text.replace(/ {2,}/g, ' '), indent: r.text ? r.indent - base : 0 }));
}

// Parse a whole book into a flat line list with page indexes, printed page numbers and
// running-header flags.
function parseBook(text) {
  const rawPages = String(text).replace(/\r/g, '').split('\f');
  if (rawPages.length > 1 && !rawPages[rawPages.length - 1].trim()) rawPages.pop();
  const layout = looksLayout(text);
  // 1. printed page numbers: most common (number - index) offset in a window around each page
  const cands = rawPages.map((p, i) => {
    const out = new Set();
    for (const raw of p.split('\n')) { const n = pageNumberOf(raw); if (n != null && n > 0) out.add(n - i); }
    return [...out];
  });
  const printed = rawPages.map((_, i) => {
    const h = new Map();
    for (let j = Math.max(0, i - 15); j <= Math.min(rawPages.length - 1, i + 15); j++)
      for (const o of cands[j]) h.set(o, (h.get(o) || 0) + (j === i ? 1.5 : 1));
    let best = null, bv = 0;
    for (const [o, v] of h) if (v > bv) { bv = v; best = o; }
    return best == null || bv < 3 ? null : i + best;
  });
  // fill gaps (pages without a usable window) from the nearest known page
  for (let i = 0; i < printed.length; i++) if (printed[i] == null) {
    let k = 1;
    while (k < printed.length) {
      if (i - k >= 0 && printed[i - k] != null) { printed[i] = printed[i - k] + k; break; }
      if (i + k < printed.length && printed[i + k] != null) { printed[i] = printed[i + k] - k; break; }
      k++;
    }
  }
  // 2. footer keys: lines with letters that recur across pages (digits wildcarded)
  const keyOf = t => t.replace(/\s+/g, ' ').replace(/\d+/g, '#').trim();
  const keyPages = new Map();
  rawPages.forEach(p => {
    const seen = new Set(p.split('\n').map(l => keyOf(l.trim())).filter(k => k && /[A-Za-z]/.test(k) && k.length <= 120));
    for (const k of seen) keyPages.set(k, (keyPages.get(k) || 0) + 1);
  });
  const minRecur = Math.max(3, Math.round(rawPages.length * 0.01));
  const frequent = k => (keyPages.get(k) || 0) >= minRecur;
  // 3. lines in reading order
  const lines = [], pageStart = [];
  rawPages.forEach((p, i) => {
    pageStart.push(lines.length);
    let raws = p.split('\n');
    const pn = printed[i];
    // drop footers carrying the page number (whole raw line), and bare page numbers
    const isPn = raw => { const n = pageNumberOf(raw); return n != null && pn != null && n === pn; };
    raws = raws.filter(raw => !(isPn(raw) && (/^\d+$/.test(raw.trim()) || frequent(keyOf(raw.trim())))));
    const recs = layout ? splitColumns(raws) : raws.map(r => ({ text: r.trim().replace(/\s{2,}/g, ' '), indent: 0 }));
    // header zone: first/last 3 non-empty lines of the page
    const ne = recs.map((r, k) => r.text ? k : -1).filter(k => k >= 0);
    const zone = new Set(ne.slice(0, 3).concat(ne.slice(-3)));
    if (layout) { // in column layouts the running title may sit at the top/bottom of either column
      const mid = recs.findIndex((r, k) => k > 0 && !r.text && recs.slice(k + 1).some(x => x.text) && k > recs.length / 2 - 1);
      if (mid > 0) { const ne2 = ne.filter(k => k > mid); for (const k of ne2.slice(0, 2).concat(ne.filter(k => k < mid).slice(-2))) zone.add(k); }
    }
    recs.forEach((r, k) => {
      const kp = keyPages.get(keyOf(r.text)) || 0;
      const hdr = !!r.text && r.text.length <= 90 && ((zone.has(k) && kp >= minRecur) || (kp >= Math.max(8, rawPages.length * 0.08) && r.text.length >= 12));
      const num = /^\d{1,4}$/.test(r.text) && pn != null && +r.text === pn;
      lines.push({ t: r.text, indent: r.indent, page: i, hdr: hdr || num });
    });
  });
  const byPrinted = new Map();
  printed.forEach((p, i) => { if (p != null && !byPrinted.has(p)) byPrinted.set(p, i); });
  return { lines, pageStart, printed, byPrinted, pages: rawPages.length, layout };
}

// ---------- headings ----------
function variantsOf(entry) {
  const out = new Set();
  const add = s => { s = String(s || '').trim(); if (norm(s).length >= 3) out.add(s); };
  for (const name of [entry.title].concat(entry.aka || [])) {
    if (!name) continue;
    add(name);
    if (/^\d{1,2}[.:]\s+\S/.test(name)) add(name.replace(/^\d{1,2}[.:]\s+/, '')); // "1. Malice"
    const noParen = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    if (noParen !== name) add(noParen);
    for (const m of name.matchAll(/\(([^)]*)\)/g)) if (norm(m[1]).length >= 4) add(m[1]);
    if (/\s\/\s|\//.test(noParen)) for (const part of noParen.split('/')) if (norm(part).length >= 4) add(part);
    if (/^the\s/i.test(noParen)) add(noParen.replace(/^the\s+/i, ''));
    const colon = /^([^:]{3,}):\s+(.{4,})$/.exec(noParen); // "SEAI: Society of Enlightened Altruistic Ideologies"
    if (colon) { add(colon[1]); add(colon[2]); }
  }
  return [...out];
}
function variantRegex(v) {
  const toks = norm(v).split(' ').filter(Boolean).map(t => t.split('').join("['’]?"));
  // optional leading "The", the name, then optionally a parenthetical (cost, aka) or a short ": subtitle"
  // optional "Level 3:" / "9:" numbering, optional leading "The", the name, an optional "/ Other Name",
  // then optionally a parenthetical (cost, aka), a short ": subtitle" or ", the Epithet"
  return new RegExp('^(?:(?:level|rank|step)\\s+\\d+\\s*[:.–—-]\\s*|\\d{1,2}\\s*[:.]\\s*)?(?:the\\s+)?' + toks.join('[^a-z0-9]+') +
    '(?:\\s*\\*)?(?:\\s*/\\s*[A-Z][^()/:]{0,30})?(\\s*\\([^)]*\\)?|\\s*[:–—]\\s*[^.]{0,60}|,\\s*the\\s[^.]{0,40})?\\s*$', 'i');
}
function makeMatcher(entry) {
  const res = variantsOf(entry).map(variantRegex);
  return t => {
    if (!t || t.length > 110) return null;
    t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); // "Naïve" heading vs "Naive" title
    if (!/^["“]?[A-Z0-9]/.test(t)) return null;
    for (const re of res) {
      const m = re.exec(t);
      if (!m) continue;
      // a ": Subtitle", "– Subtitle" or ", the Epithet" must itself read as a heading, not as prose
      const sub = (m[1] || '').trim();
      const rest = sub.replace(/^[:–—,]\s*/, '');
      if (/^[:–—,]/.test(sub) && rest && !isTitleCase(rest)) {
        // "Black Furies: The Black Furies hail from..." - a run-in heading opening a paragraph
        if (/^:/.test(sub) && /^[A-Z“"]/.test(rest)) return { cost: null, runin: true };
        continue;
      }
      if (/^\(/.test(sub) && !COST_RE.test(sub)) { // "(a.k.a. the Akashayana)", "(Sahajiya)" - not "(and we'll come back...)"
        const inner = sub.replace(/^\(\s*|\)$/g, '').replace(/^(a\.?k\.?a\.?|aka|also known as|or|the)\s+/i, '');
        if (inner && (inner.length > 45 || !isTitleCase(inner.replace(/^the\s+/i, '')))) continue;
      }
      const c = COST_RE.exec(t);
      return { cost: c ? c[0].toLowerCase() : null };
    }
    return null;
  };
}
// a heading is followed by prose (or a level list), not by more table cells
function bodyFollows(book, i) {
  let seen = 0, short = 0;
  for (let k = i + 1; k < book.lines.length && seen < 8; k++) {
    const L = book.lines[k];
    if (!L.t || L.hdr) continue;
    seen++;
    if (L.t.length >= 38 && /[a-z]/.test(L.t)) return true;
    if (++short >= 5) return false;
  }
  return false;
}
// Find heading lines for an entry within [pFrom, pTo] page indexes (inclusive), two-line headings too.
function findHeadings(book, match, pFrom, pTo) {
  const out = [];
  const a = book.pageStart[Math.max(0, pFrom)], b = pTo + 1 < book.pageStart.length ? book.pageStart[pTo + 1] : book.lines.length;
  for (let i = a; i < b; i++) {
    const L = book.lines[i];
    if (!L.t || L.hdr) continue;
    let m = match(L.t), span = 1;
    if (!m && L.t.length <= 40) {
      let j = i + 1;
      while (j < b && !book.lines[j].t) j++;
      if (j < b && book.lines[j].t.length <= 50) {
        const joined = /[-/]$/.test(L.t) ? L.t + book.lines[j].t : L.t + ' ' + book.lines[j].t;
        m = match(joined); span = j - i + 1;
      }
    }
    if (m && !m.cost) { // a cost on its own line under the name: "Name" / "(3 pt. Merit)"
      let j = i + span;
      while (j < book.lines.length && !book.lines[j].t) j++;
      const c = j < book.lines.length && /^\(/.test(book.lines[j].t) && COST_RE.exec(book.lines[j].t);
      if (c) { m.cost = c[0].toLowerCase(); span = j - i + 1; }
    }
    if (m && m.runin) { // must open a paragraph
      let p = i - 1;
      while (p >= 0 && book.lines[p].hdr) p--;
      if (span !== 1 || (p >= 0 && book.lines[p].t && !TERMINAL.test(book.lines[p].t))) m = null;
    }
    if (m && (m.runin || bodyFollows(book, i + span - 1))) out.push({ line: i, span, page: L.page, cost: m.cost, runin: !!m.runin });
  }
  return out;
}

// Types whose entries are short blocks without sub-headings: any heading-like line ends them.
const SHORT_TYPES = new Set(['merit', 'flaw', 'ability', 'background', 'archetype', 'attribute', 'essence', 'practice', 'paradigm', 'pact', 'instrument', 'origin']);
const SMALL_WORDS = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'in', 'on', 'to', 'for', 'at', 'by', 'with', 'from', 'vs', 'as', 'is']);
function isTitleCase(t) {
  if (/[,;]/.test(t)) return false;
  const words = t.replace(/[^A-Za-z0-9’'\s-]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 8 && words.some(w => /^[A-Z0-9]/.test(w)) && words.every(w => SMALL_WORDS.has(w.toLowerCase()) || /^[A-Z0-9]/.test(w));
}
function looksLikeHeading(t, prev) {
  if (!t || t.length > 45 || isDotLine(t) || !/^[A-Z]/.test(t) || !/[A-Za-z0-9)?!]$/.test(t) || /[,;:]/.test(t) || /^[•●]/.test(t)) return false;
  if (prev && !TERMINAL.test(prev)) return false;
  const words = t.replace(/[^A-Za-z’'\s-]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 6) return false;
  return words.every(w => SMALL_WORDS.has(w.toLowerCase()) || /^[A-Z]/.test(w));
}

// A heading whose paragraph opens by naming it ("Earth Guides" / "The Earth Guides preserve...") is
// a sibling group's entry, not a sub-section of the current one.
function namesItself(book, i) {
  let j = i + 1;
  while (j < book.lines.length && (!book.lines[j].t || book.lines[j].hdr)) j++;
  if (j >= book.lines.length) return false;
  const h = norm(book.lines[i].t).replace(/^the /, ''), next = norm(book.lines[j].t).replace(/^the /, '');
  return h.length >= 4 && next.startsWith(h + ' ');
}

function mentions(text, name) {
  const toks = norm(name).split(' ').filter(Boolean);
  if (!toks.length) return 0;
  const re = new RegExp('(^|[^a-z0-9])' + toks.join('[^a-z0-9]+') + '(?=$|[^a-z0-9])', 'g');
  return (norm(text).match(re) || []).length;
}
// (siblings: entries of the same type whose headings sit on the same or a neighbouring page)
function aboutSibling(body, entry, siblings) {
  const head = body.slice(0, 3000);
  if (variantsOf(entry).some(v => mentions(head, v) > 0)) return false;
  return siblings.some(o => o.title !== entry.title && variantsOf(o).some(v => norm(v).length >= 4 && mentions(head, v) >= 2));
}

// ---------- text assembly ----------
const KEEP_HYPHEN = /(?:^|\s)(self|non|well|half|all|ex|quasi|anti|semi|pseudo|neo|post|cyber|techno|ultra|multi|inter|counter|over|under|blood|god|world|spirit|life|one|two|three|four|five)-$/i;
function joinLines(lines) {
  // lines: [{t, indent}] in order; returns cleaned paragraphs text
  // drop table debris: runs of >= 5 short cell-like lines
  const L = lines.filter(x => x.t);
  const drop = new Set();
  for (let i = 0; i < L.length;) {
    let j = i;
    while (j < L.length && L[j].t.length <= 26 && !isDotLine(L[j].t) && !/[.!?]$/.test(L[j].t)) j++;
    if (j - i >= 5) for (let k = i; k < j; k++) drop.add(k);
    i = j > i ? j : i + 1;
  }
  const kept = L.filter((_, k) => !drop.has(k) || k === 0);
  const widths = kept.map(x => x.t.length).filter(n => n >= 30).sort((a, b) => a - b);
  const width = widths.length ? widths[Math.floor(widths.length * 0.75)] : 60;
  const paras = [];
  // dot-level tables ("•••" then its text) come out of pdftotext with the labels on their own lines,
  // sometimes a line early or late; queue labels and hand them to the next sentence-start
  let cur = '', prev = null, labeled = false;
  const queue = [];
  const flush = () => { if (cur.trim()) paras.push(cur.trim()); cur = ''; labeled = false; };
  const dotCount = l => (l.match(/[•●]/g) || []).length;
  kept.forEach((x, k) => {
    let t = x.t;
    if (k === 0) { cur = t; flush(); prev = null; return; } // the heading is its own paragraph
    if (isDotLine(t)) {
      const dots = t.replace(/\s+/g, ' ').trim();
      if (cur && !labeled && !queue.length && prev && !TERMINAL.test(prev.t) && !/^[•●X]/.test(cur)) { cur = dots + ' ' + cur; labeled = true; return; }
      // "Poor: ..." printed before its dots
      if (cur && !labeled && !queue.length && /^[A-Z][a-z]+:\s/.test(cur) && !/^(System|Roll|Difficulty|Example|Note|Cost|Duration)s?:/.test(cur)) { cur = dots + ' ' + cur; labeled = true; flush(); prev = null; return; }
      flush(); queue.push(dots); prev = null;
      return;
    }
    if (queue.length && (!cur || (prev && TERMINAL.test(prev.t)))) { flush(); cur = queue.shift() + ' ' + t; labeled = true; prev = x; return; }
    let newPara = false;
    if (!prev) newPara = true;
    else if (/^[•●]/.test(t) || LABEL_RE.test(t)) newPara = true;
    else if (/^[a-z]/.test(t)) newPara = false; // a lower-case start continues the sentence
    else if (x.indent >= 2 && TERMINAL.test(prev.t)) newPara = true;
    else if (TERMINAL.test(prev.t) && !/…$/.test(prev.t) && prev.t.length < width * 0.8) newPara = true;
    else if (COST_RE.test(t)) newPara = true;
    if (newPara) { flush(); cur = t; }
    else if (/[A-Za-z]-$/.test(cur) && /^[a-z]/.test(t)) cur = KEEP_HYPHEN.test(cur) ? cur + t : cur.slice(0, -1) + t;
    else if (/[A-Za-z]-$/.test(cur) && /^[A-Z]/.test(t)) cur += t; // 'High-' + 'Stakes'
    else cur += (cur ? ' ' : '') + t;
    prev = x;
  });
  flush();
  // labels left over after their texts ("•••" / "••••" printed below the table): give them, in order,
  // to the unlabelled paragraphs that follow the last labelled level - only if the levels count on
  if (queue.length) {
    let last = -1;
    for (let k = paras.length - 1; k >= 0; k--) if (/^(?:[•●]+\s?)+\s/.test(paras[k]) || /^X\s/.test(paras[k])) { last = k; break; }
    const prevDots = last >= 0 ? dotCount(paras[last].split(/\s(?=[^•●\s])/)[0]) : -1;
    if (last >= 0 && dotCount(queue[0]) === prevDots + 1) {
      for (let k = last + 1; k < paras.length && queue.length; k++) paras[k] = queue.shift() + ' ' + paras[k];
    }
  }
  while (queue.length) paras.push(queue.shift());
  return paras.join('\n\n');
}

function extractEntries(entries, books, opts = {}) {
  // books: { KEY: parsedBook | null }
  const cap = opts.cap || CAP;
  const fallbacks = (opts.fallbacks || []).map(fb => ({ key: fb.key, applies: e => fb.types.includes(e.type) && (!fb.tag || (e.tags || []).includes(fb.tag)) }));
  const result = {}, stats = [];
  const titleSets = {}; // type -> Set of normalized titles/akas (boundary markers)
  for (const e of entries) {
    const s = titleSets[e.type] || (titleSets[e.type] = new Set());
    for (const v of variantsOf(e)) { s.add(norm(v)); s.add(norm(v).replace(/^the /, '')); }
  }
  // pass 1: locate headings near the cited page
  const found = []; // { entry, key, book, start, span, endPage, toRange, cited, at }
  const misses = [];
  const hitOf = (e, r, book, h, p0, toIdx) => ({ entry: e, key: r.book, book, start: h.line, span: h.span, runin: h.runin,
    endPage: Math.max(toIdx, h.page), toRange: toIdx > p0, cited: +r.page, at: book.printed[h.page] });
  const costFilter = (e, hs) => {
    if (e.type !== 'merit' && e.type !== 'flaw') return hs;
    return hs.filter(h => h.cost && h.cost.includes(e.type)); // merits and flaws always carry a cost
  };
  for (const e of entries) {
    const refs = (e.refs || []).filter(r => books[r.book] !== undefined);
    if (!refs.length) {
      if (fallbacks.some(fb => fb.applies(e) && books[fb.key])) misses.push({ e, status: 'no-usable-ref', match: makeMatcher(e) });
      else stats.push({ e, status: 'no-usable-ref' });
      continue;
    }
    let status = null, hit = null;
    const match = makeMatcher(e);
    for (const r of refs) {
      const book = books[r.book];
      if (!book) { status = status || 'book-text-missing'; continue; }
      const p0 = book.byPrinted.get(+r.page);
      if (p0 == null) { status = status || 'page-not-in-text'; continue; }
      const toIdx = r.to && book.byPrinted.get(+r.to) != null ? book.byPrinted.get(+r.to) : p0;
      let hs = costFilter(e, findHeadings(book, match, p0 - SLACK, toIdx + SLACK));
      if (!hs.length && (e.type === 'merit' || e.type === 'flaw')) {
        // the cited page may be wrong: accept a unique "Name (N pt. Merit)" heading anywhere in the book
        const all = findHeadings(book, match, 0, book.pages - 1).filter(h => h.cost && h.cost.includes(e.type));
        if (all.length === 1) hs = all;
        else if (all.length > 1) { status = status || 'ambiguous'; continue; }
      }
      if (!hs.length) { status = status || 'heading-not-found'; continue; }
      const dist = h => (h.page < p0 ? p0 - h.page : h.page > toIdx ? h.page - toIdx + 0.5 : 0);
      // run-in headings ("Name: Text...") only count on the cited page(s), and only when no real heading is there
      if (hs.some(h => !h.runin)) hs = hs.filter(h => !h.runin);
      else hs = hs.filter(h => dist(h) === 0);
      if (!hs.length) { status = status || 'heading-not-found'; continue; }
      hs.sort((a, b) => dist(a) - dist(b) || a.line - b.line);
      hit = hitOf(e, r, book, hs[0], p0, toIdx);
      break;
    }
    if (hit) found.push(hit); else misses.push({ e, status: status || 'heading-not-found', match });
  }
  // pass 1b: where the cited pages drift (refs a few pages off in a run of entries), use the shift
  // seen on found neighbours of the same book and type, and accept only a unique heading.
  for (let round = 0; round < 4; round++) {
    let progress = false;
    for (const m of misses) {
      if (m.done || m.status !== 'heading-not-found') continue;
      for (const r of m.e.refs || []) {
        const book = books[r.book];
        if (!book) continue;
        const near = found.filter(f => f.key === r.book && f.entry.type === m.e.type && Math.abs(f.cited - r.page) <= 12);
        if (near.length < 2) continue;
        const shifts = near.map(f => f.at - f.cited);
        const lo = book.byPrinted.get(+r.page + Math.min(...shifts) - 1), hi = book.byPrinted.get(+(r.to || r.page) + Math.max(...shifts) + 1);
        if (lo == null || hi == null || hi - lo > 14) continue;
        const hs = costFilter(m.e, findHeadings(book, m.match, lo, hi));
        if (hs.length !== 1) { if (hs.length > 1) m.status = 'ambiguous'; continue; }
        found.push(Object.assign(hitOf(m.e, r, book, hs[0], hs[0].page, hs[0].page), { how: 'neighbour-shift' }));
        m.done = progress = true;
        break;
      }
    }
    if (!progress) break;
  }
  // pass 1c: distinctive multi-word titles may sit up to 8 pages from the cited page; accept a unique heading
  for (const m of misses) {
    if (m.done || m.status !== 'heading-not-found') continue;
    if (!variantsOf(m.e).some(v => norm(v).split(' ').length >= 3 && norm(v).length >= 12)) continue;
    const strict = makeMatcher({ title: m.e.title.replace(/\s*\([^)]*\)\s*$/, ''), aka: [] });
    if (norm(m.e.title.replace(/\s*\([^)]*\)\s*$/, '')).split(' ').length < 3) continue;
    for (const r of m.e.refs || []) {
      const book = books[r.book];
      const p0 = book && book.byPrinted.get(+r.page);
      if (p0 == null) continue;
      const toIdx = r.to && book.byPrinted.get(+r.to) != null ? book.byPrinted.get(+r.to) : p0;
      const hs = costFilter(m.e, findHeadings(book, strict, p0 - 8, toIdx + 8));
      if (hs.length !== 1) continue;
      found.push(Object.assign(hitOf(m.e, r, book, hs[0], hs[0].page, hs[0].page), { how: 'wide' }));
      m.done = true;
      break;
    }
  }
  // pass 1d: fallback books searched whole by a unique heading (the entry's own page refs are ignored)
  for (const fb of fallbacks) {
    const book = books[fb.key];
    if (!book) continue;
    for (const m of misses) {
      if (m.done || !fb.applies(m.e)) continue;
      let hs = findHeadings(book, m.match, 0, book.pages - 1);
      if (m.e.type === 'merit' || m.e.type === 'flaw') hs = costFilter(m.e, hs);
      if (hs.length > 1) { if (m.status !== 'no-usable-ref') m.status = 'ambiguous'; continue; }
      if (!hs.length) continue;
      found.push(Object.assign(hitOf(m.e, { book: fb.key, page: book.printed[hs[0].page] }, book, hs[0], hs[0].page, hs[0].page), { how: 'fallback' }));
      m.done = true;
    }
  }
  for (const m of misses) if (!m.done) stats.push({ e: m.e, status: m.status });
  // pass 2: boundaries and text
  const startsByBook = new Map();
  for (const f of found) {
    if (!startsByBook.has(f.key)) startsByBook.set(f.key, new Set());
    startsByBook.get(f.key).add(f.start);
  }
  for (const f of found) {
    const { book, entry } = f;
    const starts = startsByBook.get(f.key);
    const own = new Set(variantsOf(entry).map(v => norm(v).replace(/^the /, '')));
    const siblings = titleSets[entry.type];
    // two headings stacked ("Fame" / "Generation" / Fame's text): what follows belongs to the first
    let pj = f.start - 1;
    while (pj >= 0 && (!book.lines[pj].t || book.lines[pj].hdr)) pj--;
    if (pj >= 0 && starts.has(pj) && book.lines[pj].page === book.lines[f.start].page && book.lines[pj].t.length <= 60) {
      const pn = norm(book.lines[pj].t.replace(/\s*\([^)]*\)\s*$/, '')).replace(/^the /, '');
      if (siblings.has(pn) && !own.has(pn)) { stats.push({ e: entry, status: 'garbled-order' }); continue; }
    }
    const extraPages = entry.type === 'faction' || entry.type === 'sphere' ? 3 : 1;
    const lastPage = Math.min(book.pages - 1, f.endPage + (f.toRange ? 0 : extraPages));
    const out = [];
    let chars = 0, i = f.start, prevText = '', gap = false, labelPara = false, cutShort = false;
    for (let k = 0; k < f.span; k++) { const L = book.lines[i + k]; if (L.t) out.push({ t: L.t, indent: 0 }); }
    // a heading that wraps onto a lower-case continuation ("Malfeans: Hunters" / "of the World's End")
    for (let j = f.start + f.span; !f.runin && j < book.lines.length && j < f.start + f.span + 3; j++) {
      const L = book.lines[j];
      if (!L.t) continue;
      const dangling = /(\s(of|the|and|in|to|for|from|on|at|their|his|her|its|a|an)|\s?[–—:-])$/i.test(out[out.length - 1].t);
      if (L.t.length <= 40 && (/^(of|the|and|in|to|for|from|on|at)\s/.test(L.t) || dangling) && isTitleCase('X ' + L.t) && !/[.!?]$/.test(L.t)) { out.push({ t: L.t }); f.span = j - f.start + 1; }
      break;
    }
    const headingText = out.map(x => x.t).join(' ');
    const capsHeading = /[A-Z]{3}/.test(headingText) && headingText === headingText.toUpperCase();
    out.length = 0; out.push({ t: headingText, indent: 0 });
    if (f.runin) { const c = headingText.indexOf(':'); out.splice(0, 1, { t: headingText.slice(0, c).trim(), indent: 0 }, { t: headingText.slice(c + 1).trim(), indent: 0 }); }
    for (i = f.start + f.span; i < book.lines.length; i++) {
      const L = book.lines[i];
      if (L.page > lastPage) break;
      if (L.page !== book.lines[i - 1].page) gap = true;
      if (!L.t || L.hdr) { gap = true; continue; }
      // a column or page jump in mid-sentence that resumes with a capitalised line: the extraction
      // order has wandered into other text (sidebars, the next column); stop rather than splice
      if (gap && prevText && /(?:^|\s)[a-z][a-z’'-]*,?$/.test(prevText) && !CONTINUES.test(prevText) && /^[A-Z][a-z]/.test(L.t) && !/^I\b/.test(L.t)) {
        // a table dropped into the column (short cells) and then the sentence resumes: skip the table
        let j = i;
        while (j < book.lines.length && j - i < 250 && (!book.lines[j].t || book.lines[j].hdr || book.lines[j].t.length <= 30) && !/^[a-z]/.test(book.lines[j].t)) j++;
        if (j < book.lines.length && j > i && /^[a-z]/.test(book.lines[j].t) && book.lines[j].page <= lastPage) { i = j - 1; continue; }
        if (process.env.BOOKTEXT_DEBUG) console.error('jump-stop', entry.id, JSON.stringify(prevText.slice(-30)), '|', JSON.stringify(L.t.slice(0, 40)));
        cutShort = true;
        break;
      }
      const afterGap = gap;
      gap = false;
      if (starts.has(i)) break; // another entry's heading
      if (f.runin && /^[A-Za-z][\w ’'-]{1,30}:\s/.test(L.t) && TERMINAL.test(prevText || '.')) break; // next glossary term
      if (/^[A-Z]/.test(L.t) && L.t.length <= 60) {
        const n = norm(L.t.replace(/\s*\([^)]*\)\s*$/, '')).replace(/^the /, '');
        if (siblings.has(n) && !own.has(n) && bodyFollows(book, i)) break;
        const ri = /^([^:]{3,40}):\s+[A-Z“"]/.exec(L.t); // a sibling's run-in heading
        if (ri && TERMINAL.test(prevText || '.') && siblings.has(norm(ri[1]).replace(/^the /, '')) && !own.has(norm(ri[1]).replace(/^the /, ''))) break;
        if ((entry.type === 'merit' || entry.type === 'flaw') && COST_RE.test(L.t)) break;
        if (SHORT_TYPES.has(entry.type) && looksLikeHeading(L.t, labelPara && afterGap ? '.' : prevText) && bodyFollows(book, i)) break;
        if (looksLikeHeading(L.t, prevText) && namesItself(book, i)) break; // "Rat Finks" / "Rat Finks trade in..."
        if (capsHeading && /[A-Z]{3}/.test(L.t) && L.t === L.t.toUpperCase() && L.t.length <= 50 && TERMINAL.test(prevText || '.') && bodyFollows(book, i)) break; // "THE CORSAIRS" ... "THE TRANSHUMANISTS"
        if (/^(Chapter|Appendix)\s+[A-Z0-9][\w]*\s*:/.test(L.t) || /^(Chapter|Appendix)\s+[A-Z0-9]\w*$/.test(L.t)) break;
      }
      out.push({ t: L.t, indent: L.indent });
      prevText = L.t;
      if (LABEL_RE.test(L.t)) labelPara = true; else if (TERMINAL.test(L.t)) labelPara = false;
      chars += L.t.length + 1;
      if (chars > cap * 1.3) { cutShort = true; break; }
    }
    let text = joinLines(out).replace(/(\n\n[•●X\s]*)+$/, '');
    if (f.runin) text = text.split('\n\n').slice(0, 2).join('\n\n'); // a run-in entry is one paragraph
    if (text.length > cap) {
      const cut = text.lastIndexOf('\n\n', cap);
      text = cut > cap * 0.6 ? text.slice(0, cut) : text.slice(0, text.lastIndexOf(' ', cap)) + ' …';
    }
    // a trailing sub-heading belongs to what follows; a trailing hyphen to a word cut short
    const lastBreak = text.lastIndexOf('\n\n');
    if (lastBreak > 0 && text.length - lastBreak < 70 && !/[.!:”"’)…]$/.test(text) && !LABEL_RE.test(text.slice(lastBreak + 2))) text = text.slice(0, lastBreak);
    text = text.replace(/\s*-$/, '');
    if ((cutShort || text.length >= cap - 200) && !/[.!?:”"’)…]$/.test(text)) text += ' …'; // stopped mid-sentence
    const body = text.slice(text.indexOf('\n\n') + 2);
    // body opening mid-sentence: pdftotext's reading order put another column's text under the heading
    if (/^[(\[“"]?[a-z]/.test(body)) { stats.push({ e: entry, status: 'garbled-order' }); continue; }
    // a body that never names its entry but keeps naming a sibling is that sibling's text
    const nearby = found.filter(o => o !== f && o.key === f.key && o.entry.type === entry.type &&
      Math.abs(book.lines[o.start].page - book.lines[f.start].page) <= 1).map(o => o.entry);
    if (aboutSibling(body, entry, nearby)) { stats.push({ e: entry, status: 'garbled-order' }); continue; }
    if (text.indexOf('\n\n') < 0 || body.length < 40) { stats.push({ e: entry, status: 'too-short' }); continue; }
    const page = book.printed[book.lines[f.start].page];
    result[entry.id] = { book: f.key, page, text };
    stats.push({ e: entry, status: 'found', book: f.key, how: f.how || 'near' });
  }
  return { entries: result, stats };
}

// ---------- loading ----------
function loadBooks(srcDir, BOOKS, log = () => {}) {
  const books = {};
  for (const [key, b] of Object.entries(BOOKS)) {
    if (!b.file) continue;
    const txt = path.join(srcDir, b.file + '.txt'), pdf = path.join(srcDir, b.file + '.pdf');
    let text = null;
    if (fs.existsSync(txt)) text = fs.readFileSync(txt, 'utf8');
    else if (fs.existsSync(pdf)) {
      try { text = require('child_process').execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', pdf, '-'], { maxBuffer: 1 << 28 }).toString('utf8'); }
      catch (err) { log(`  ${key}: pdftotext failed (${err.message.split('\n')[0]})`); }
    }
    books[key] = text ? parseBook(text) : null;
    if (!text) log(`  ${key}: no text for "${b.file}"`);
  }
  return books;
}

function report(stats, usableBooks = new Set()) {
  const rows = new Map();
  const bump = (k, s) => {
    if (!rows.has(k)) rows.set(k, { usable: 0, found: 0, skip: {} });
    const r = rows.get(k);
    if (s.status === 'no-usable-ref') return;
    r.usable++;
    if (s.status === 'found') r.found++; else r.skip[s.status] = (r.skip[s.status] || 0) + 1;
  };
  for (const s of stats) {
    bump('type ' + s.e.type, s);
    const bk = s.book || ((s.e.refs || []).find(r => usableBooks.has(r.book)) || {}).book || '-';
    if (s.status !== 'no-usable-ref') bump('book ' + bk, s);
  }
  const lines = [];
  for (const [k, r] of [...rows].sort()) {
    if (!r.usable) continue;
    const skips = Object.entries(r.skip).map(([a, b]) => `${a} ${b}`).join(', ');
    lines.push(`${k.padEnd(20)} usable ${String(r.usable).padStart(4)}  found ${String(r.found).padStart(4)}  skipped ${String(r.usable - r.found).padStart(4)}${skips ? '  (' + skips + ')' : ''}`);
  }
  const tot = stats.filter(s => s.status !== 'no-usable-ref');
  lines.push(`TOTAL                usable ${tot.length}  found ${tot.filter(s => s.status === 'found').length}  (entries without a usable ref: ${stats.length - tot.length})`);
  return lines.join('\n');
}

function main(argv) {
  const [srcDir, outFile] = argv;
  if (!srcDir || !outFile) { console.error('usage: node tools/import-book-text.js <sources dir> <out.json>'); return 2; }
  const repo = path.resolve(__dirname, '..');
  const outAbs = path.resolve(outFile);
  // the repo is public: inside it, only the gitignored data/ dir may hold book text
  const inRepo = outAbs === repo || outAbs.startsWith(repo + path.sep);
  if (inRepo && !outAbs.startsWith(path.join(repo, 'data') + path.sep)) { console.error('Refusing to write book text inside the repository (outside data/): ' + outAbs); return 2; }
  const codex = require(path.join(repo, 'app/server/codex.js'));
  const { list, version } = codex.entries();
  console.log(`Loading books from ${srcDir}`);
  const books = loadBooks(srcDir, Object.assign({}, FALLBACK_BOOKS, codex.BOOKS), console.log);
  const { entries, stats } = extractEntries(list, books, { fallbacks: FALLBACKS });
  const out = { version: 1, built: new Date().toISOString(), codex_version: version, entries };
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  const tmp = outAbs + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out));
  fs.renameSync(tmp, outAbs);
  console.log(report(stats, new Set(Object.keys(books))));
  console.log(`Wrote ${Object.keys(entries).length} entries to ${outAbs}`);
  return 0;
}

module.exports = { FALLBACKS, FALLBACK_BOOKS, norm, parseBook, splitColumns, variantsOf, makeMatcher, findHeadings, joinLines, extractEntries, loadBooks, report, pageNumberOf };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
