// Tests for tools/import-book-text.js on SYNTHETIC book text (no rulebook text in the repo).
// Usage: node tools/import-book-text-test.js
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const fs = require('fs');
const I = require('./import-book-text.js');

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };

// ---- a fake book: 8 PDF pages, printed page = PDF page + 10, running footer with the page number ----
const FOOTER = 'The Fake Book of Testing';
const filler = n => Array.from({ length: n }, (_, k) => `Filler sentence number ${k} keeps this page looking like ordinary prose text.`).join('\n');
const pages = [];
const page = (printed, body) => pages.push(body + '\n' + printed + '\n\n' + FOOTER + '\n');
page(11, 'Front Matter Heading\n' + filler(6));
page(12, 'Chapter Two: Things\n' + filler(4) + '\nThe chapter closes here with a short line.');
page(13, [
  'Merits',
  'These are the merits of the fake book, and they are listed here in order.',
  '',
  'Iron Lungs (2 pt. Physical Merit)',
  'You can hold your breath for a remark-',
  'ably long time, far longer than any ordinary person could manage to.',
  'Divers envy you.',
  'Underwater, add two dice to your rolls whenever breathing matters at all.',
  '',
  'Glass Jaw (1 pt. Physical Flaw)',
  'One good punch and you are out cold, no matter how tough you look to others.',
  'Strangers notice it.',
].join('\n'));
page(14, [
  'Name',
  '',
  'Cost',
  '',
  'Iron Lungs',
  '',
  '2',
  '',
  'Glass Jaw',
  '',
  '1',
  '',
  'Allies',
  'Friends who help you out when the chips are down, in exchange for favors later.',
  'X',
  'No friends at all.',
  '•',
  'One loyal friend who will answer the',
  'phone at night.',
  '••',
  'Two friends, or one with real influence.',
  '',
  'Contacts',
  'People who know things and will tell you about them, for a price of course.',
].join('\n'));
page(15, filler(8));
page(16, filler(8));
page(17, 'A Very Distinctive Heading\n' + 'A long multi-word title may sit up to eight pages from its citation when it is unique.\n' + filler(3));
page(18, 'Faraway\n' + 'This heading sits five pages after the page the entry cites, so it must be ignored.\n' + filler(3));
const BOOK = pages.join('\f');

const book = I.parseBook(BOOK);
ok(book.pages === 8, 'splits pages on form feeds');
ok(book.byPrinted.get(13) === 2 && book.byPrinted.get(18) === 7, 'detects the printed-page offset from page-number lines');
ok(book.lines.filter(l => l.t === FOOTER).every(l => l.hdr), 'flags the running footer as a header line');
ok(!book.lines.some(l => l.t === '13' && !l.hdr), 'page-number lines are not text');

const entries = [
  { id: 'merit:iron-lungs', type: 'merit', title: 'Iron Lungs', refs: [{ book: 'FAKE', page: 13 }] },
  { id: 'flaw:glass-jaw', type: 'flaw', title: 'Glass Jaw', refs: [{ book: 'FAKE', page: 12 }] },
  { id: 'background:allies', type: 'background', title: 'Allies', refs: [{ book: 'FAKE', page: 14 }] },
  { id: 'background:contacts', type: 'background', title: 'Contacts', refs: [{ book: 'FAKE', page: 14 }] },
  { id: 'background:far', type: 'background', title: 'Faraway', refs: [{ book: 'FAKE', page: 13 }] },
  { id: 'background:distinct', type: 'background', title: 'A Very Distinctive Heading', refs: [{ book: 'FAKE', page: 11 }] },
  { id: 'background:missing', type: 'background', title: 'Nowhere To Be Found', refs: [{ book: 'FAKE', page: 14 }] },
  { id: 'background:oldbook', type: 'background', title: 'Allies', refs: [{ book: 'Some Old Book Title', page: 3 }] },
  { id: 'background:nofile', type: 'background', title: 'Allies', refs: [{ book: 'NOFILE', page: 3 }] },
];
const { entries: out, stats } = I.extractEntries(entries, { FAKE: book, NOFILE: null });
const st = id => (stats.find(s => s.e.id === id) || {}).status;

const lungs = out['merit:iron-lungs'];
ok(lungs && lungs.book === 'FAKE' && lungs.page === 13, 'finds a merit heading with its cost on the cited page');
ok(lungs && lungs.text.startsWith('Iron Lungs (2 pt. Physical Merit)\n\nYou can hold'), 'text starts at the heading, heading on its own paragraph');
ok(lungs && lungs.text.includes('remarkably long time'), 'joins a hyphenated line break');
ok(lungs && /long time, far longer than any ordinary person could manage to\. Divers envy you\./.test(lungs.text), 'unwraps wrapped lines into one paragraph');
ok(lungs && !lungs.text.includes('Glass Jaw') && !lungs.text.includes('punch'), 'stops before the next merit/flaw heading');

const jaw = out['flaw:glass-jaw'];
ok(jaw && jaw.page === 13 && jaw.text.startsWith('Glass Jaw (1 pt. Physical Flaw)'), 'finds a heading one page from the cited page');
ok(jaw && !jaw.text.includes(FOOTER) && !/\b13\b/.test(jaw.text), 'drops the running footer and page number');
ok(jaw && !jaw.text.includes('Name') && !/Iron Lungs/.test(jaw.text), 'drops table debris (runs of short cells)');

const allies = out['background:allies'];
ok(allies && allies.page === 14 && allies.text.startsWith('Allies\n\nFriends who help'), 'background found; the table cell copy of a title is not taken as its heading');
ok(allies && allies.text.includes('X No friends at all.') && allies.text.includes('• One loyal friend who will answer the phone at night.') && allies.text.includes('•• Two friends'), 'dot levels keep their labels and wrapped text');
ok(allies && !allies.text.includes('Contacts') && !allies.text.includes('price'), 'stops at the next sibling entry heading');
ok(out['background:contacts'] && out['background:contacts'].text.startsWith('Contacts'), 'the sibling is found too');

ok(!out['background:far'] && st('background:far') === 'heading-not-found', 'a one-word heading more than 2 pages from the cited page is skipped');
ok(out['background:distinct'] && out['background:distinct'].page === 17, 'a unique multi-word heading up to 8 pages away is accepted');
ok(!out['background:missing'] && st('background:missing') === 'heading-not-found', 'a title that is nowhere near is skipped');
ok(!out['background:oldbook'] && st('background:oldbook') === 'no-usable-ref', 'refs to books outside BOOKS are not usable');
ok(st('background:nofile') === 'book-text-missing', 'a book with no text file is reported');

const rep = I.report(stats, new Set(['FAKE', 'NOFILE']));
ok(/type background\s+usable\s+6\s+found\s+3/.test(rep) && /heading-not-found 2/.test(rep), 'report counts usable/found/skipped per type with reasons');
ok(/book FAKE/.test(rep) && /TOTAL/.test(rep), 'report has per-book rows and a total');

// ---- fallback book: searched whole by unique heading, the entry's own page refs ignored ----
const sp = [];
const spage = (printed, body) => sp.push(body + '\n' + printed + '\n\nSecrets of the Fake\n');
spage(30, filler(6));
spage(31, 'Lucky Streak (3 pt. Merit)\nFortune favors you more than anyone has any right to expect from it.\nRe-roll one failed roll per story.\n\nTwice Told (1 pt. Merit)\nThis heading appears twice in the book, so it is ambiguous and must be skipped.');
spage(32, 'Naïve Heart (1 pt. Flaw)\nYou believe the best of everyone, which is lovely until it is not, of course.\n\nTwice Told (1 pt. Merit)\nThe second copy of the ambiguous heading, with a body of its own text too.');
spage(33, 'Haggling\nYou can talk a merchant down to half price, and they will thank you for it after.\n' + filler(3));
spage(34, filler(6));
const SEC = I.parseBook(sp.join('\f'));
const fbEntries = [
  { id: 'merit:lucky-streak', type: 'merit', title: 'Lucky Streak', refs: [{ book: 'FAKE', page: 13 }] },
  { id: 'flaw:naive-heart', type: 'flaw', title: 'Naive Heart', refs: [{ book: 'NOFILE', page: 99 }] },
  { id: 'merit:twice-told', type: 'merit', title: 'Twice Told', refs: [{ book: 'FAKE', page: 13 }] },
  { id: 'ability:haggling', type: 'ability', title: 'Haggling', tags: ['secondary'], refs: [{ book: 'FAKE', page: 14 }] },
  { id: 'ability:haggling-primary', type: 'ability', title: 'Haggling', tags: [], refs: [{ book: 'FAKE', page: 14 }] },
];
const fb = I.extractEntries(fbEntries, { FAKE: book, NOFILE: null, SEC },
  { fallbacks: [{ key: 'SEC', types: ['merit', 'flaw'] }, { key: 'SEC', types: ['ability'], tag: 'secondary' }] });
const fst = id => (fb.stats.find(x => x.e.id === id) || {}).status;
const ls = fb.entries['merit:lucky-streak'];
ok(ls && ls.book === 'SEC' && ls.page === 31 && ls.text.startsWith('Lucky Streak (3 pt. Merit)\n\nFortune') && !ls.text.includes('Twice'), 'fallback: merit found by unique cost heading in the fallback book, with its real book and page');
ok(fb.entries['flaw:naive-heart'] && fb.entries['flaw:naive-heart'].page === 32, 'fallback: accents in the heading match, and entries without a usable ref are tried');
ok(!fb.entries['merit:twice-told'] && fst('merit:twice-told') === 'ambiguous', 'fallback: a heading found twice is skipped as ambiguous');
ok(fb.entries['ability:haggling'] && fb.entries['ability:haggling'].book === 'SEC' && !fb.entries['ability:haggling-primary'], 'fallback: abilities only when tagged secondary');
ok(I.FALLBACKS.some(f => f.key === 'BoS' && f.types.includes('merit')) && I.FALLBACK_BOOKS.BoS.file === 'M20 Book of Secrets', 'the CLI falls back to M20 Book of Secrets');

// variants and matching
ok(I.variantsOf({ title: 'Cult of Ecstasy (Sahajiya)' }).includes('Cult of Ecstasy') && I.variantsOf({ title: 'Cult of Ecstasy (Sahajiya)' }).includes('Sahajiya'), 'title variants drop/keep the parenthetical');
const m = I.makeMatcher({ title: 'Glass Walkers' });
ok(m('The Glass Walkers') && m('Glass Walkers: Children of Cockroach') && !m('Glass Walkers – who are sometimes seen as odd'), 'headings allow a "The" and a title-case subtitle, not prose');
ok(m('Glass Walkers: It may seem odd to most') && m('Glass Walkers: It may seem odd to most').runin, 'a run-in "Name: Sentence" heading is recognised as run-in');
ok(!m('glass walkers') && !m('Glass Walkers (and we will come back to this later)'), 'lower-case lines and prose parentheticals are not headings');

// -layout (two-column) pages are put back into reading order
const pad = (a, b) => a.padEnd(48) + b;
const layout = [
  pad('Left column first line of the page goes here', 'Right column first line is over here too'),
  pad('left column second line continues the text', 'right column second line continues it'),
  pad('left column third line ends this column.', 'right column third line ends that one.'),
  pad('left column fourth line pads things out', 'right column fourth line pads it as well'),
].join('\n');
const cols = I.splitColumns(layout.split('\n')).map(r => r.text).filter(Boolean);
ok(cols[0].startsWith('Left column first') && cols[3].startsWith('left column fourth') && cols[4].startsWith('Right column first'), 'splits a two-column -layout page into left then right column');

// the CLI refuses to write book text inside the repository (outside the gitignored data/)
const repoOut = path.join(__dirname, 'book-text-should-not-exist.json');
const r = spawnSync(process.execPath, [path.join(__dirname, 'import-book-text.js'), '/nonexistent', repoOut], { encoding: 'utf8' });
ok(r.status === 2 && !fs.existsSync(repoOut) && /Refusing/.test(r.stderr), 'CLI refuses an output path inside the repo');

console.log(fails ? `${fails} FAILED` : 'All passed');
process.exit(fails ? 1 : 0);
