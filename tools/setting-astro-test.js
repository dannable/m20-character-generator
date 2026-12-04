// Unit test for app/public/js/setting-astro.js (calendar astronomy and observances).
// Usage: node tools/setting-astro-test.js [app dir]
const path = require('path');
const A = require(path.join(path.resolve(process.argv[2] || path.join(__dirname, '..', 'app')), 'public/js/setting-astro.js'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
// Minutes between a computed 'YYYY-MM-DD HH:MM' and an expected one
const mins = (a, b) => Math.abs(new Date(a.replace(' ', 'T') + 'Z') - new Date(b.replace(' ', 'T') + 'Z')) / 60000;
const phase = (from, to, key, off = 0) => A.moonPhases(from, to, off).find(e => e.key === key);

// Meeus, Astronomical Algorithms, worked examples (times in TD, within ~1 min of UT then)
ok(mins(phase('1977-02-01', '1977-02-28', 'new').utc, '1977-02-18 03:37') <= 1, 'Meeus ex. 49.a: new moon 1977-02-18 03:37');
ok(mins(A.seasons(1962).find(s => s.key === 'june').utc, '1962-06-21 21:25') <= 1, 'Meeus ex. 27.a: June solstice 1962-06-21 21:25');

// Published UT times; the 1-2 minute difference is Delta T, which the module ignores
for (const [from, to, key, exp] of [
  ['2024-01-20', '2024-01-30', 'full', '2024-01-25 17:54'],
  ['2024-04-01', '2024-04-15', 'new', '2024-04-08 18:21'],   // the total solar eclipse
  ['1999-12-15', '1999-12-31', 'full', '1999-12-22 17:31'],   // the solstice full moon
  ['2024-01-10', '2024-01-20', 'first', '2024-01-18 03:52'],
  ['2024-01-01', '2024-01-08', 'last', '2024-01-04 03:30'],
]) ok(mins(phase(from, to, key).utc, exp) <= 3, `${key} moon ${exp} UT`);
for (const [y, i, exp] of [[2024, 0, '2024-03-20 03:06'], [2024, 1, '2024-06-20 20:51'], [1999, 3, '1999-12-22 07:44']]) {
  ok(mins(A.seasons(y)[i].utc, exp) <= 3, `${A.seasons(y)[i].name} ${exp} UT`);
}

// Local day depends on the city's offset: a 03:30 UT phase is the previous evening in Chicago
ok(phase('2024-01-01', '2024-01-08', 'last').date === '2024-01-04', 'last quarter is 4 Jan in UTC');
ok(phase('2024-01-01', '2024-01-08', 'last', -6).date === '2024-01-03', '... and 3 Jan in Chicago (UTC-6)');

// Every day gets a phase; principal days are flagged; W20 auspice moons line up
const md = A.moonDays('2024-01-01', '2024-01-31');
ok(Object.keys(md).length === 31, 'moonDays covers every day of January 2024');
ok(md['2024-01-25'].key === 'full' && md['2024-01-25'].event && md['2024-01-25'].auspice.auspice === 'Ahroun', 'full moon day is Ahroun\'s');
ok(md['2024-01-11'].key === 'new' && md['2024-01-11'].auspice.auspice === 'Ragabash', 'new moon day is Ragabash\'s');
ok(md['2024-01-14'].key === 'waxing-crescent' && md['2024-01-14'].auspice.auspice === 'Theurge', 'waxing crescent is Theurge\'s');
ok(md['2024-01-18'].auspice.auspice === 'Philodox' && md['2024-01-21'].auspice.auspice === 'Galliard', 'half moon Philodox, gibbous Galliard');
const fulls = A.moonPhases('2023-01-01', '2023-12-31').filter(e => e.key === 'full');
ok(fulls.length === 13, '2023 had 13 full moons (two in August)');

// Calendar arithmetic
ok(A.isValidISO('2000-02-29') && !A.isValidISO('1900-02-29') && !A.isValidISO('1999-13-01'), 'Gregorian leap years');
ok(A.addMonths('1999-01-31', 1) === '1999-02-28' && A.addDays('1999-12-31', 1) === '2000-01-01', 'month and year rollover');
ok(A.diffDays('1999-10-12', '1999-11-12') === 31, 'diffDays');
// Regression: day/month overflow used to be applied in the year 2000 and then
// have its year forced back, so 1 Jan 2024 - 10 days came out as 22 Dec 2024
ok(A.addDays('2024-01-01', -10) === '2023-12-22' && A.addMonths('2024-01-15', -1) === '2023-12-15', 'stepping back across a year');
ok(A.addMonths('1999-11-30', 3) === '2000-02-29' && A.daysInMonth(1999, 14) === 29, 'stepping forward across a year (into a leap February)');
ok(A.toISO(45, 3, 15) === '0045-03-15', 'years 0-99 are not read as 19xx');
ok(A.easter(2024) === '2024-03-31' && A.easter(1999) === '1999-04-04' && A.easter(2025) === '2025-04-20' && A.easter(1818) === '1818-03-22', 'Easter (incl. the earliest possible, 1818)');
ok(A.nthWeekday(1999, 10, 2, 1) === '1999-10-05' && A.nthWeekday(2027, 1, 5, -1) === '2027-01-29', 'nth and last weekday');

// Observances
const obs = A.observances('1999-10-01', '1999-11-05', ['kindred', 'church', 'garou', 'sabbats']);
const has = (d, id) => obs.some(o => o.date === d && o.id === id);
ok(has('1999-10-05', 'ventrue-board') && has('1999-11-02', 'ventrue-board'), 'Ventrue Board on the first Tuesday (LotC p. 253)');
ok(has('1999-10-31', 'toreador-ball') && has('1999-10-31', 'samhain') && has('1999-10-31', 'halloween'), 'Halloween, Samhain and the Grand Ball');
ok(has('1999-10-24', 'garou-moot'), 'sept moot on the full moon');
ok(obs.every(o => o.date >= '1999-10-01' && o.date <= '1999-11-05'), 'observances stay inside the range');
ok(A.observances('1999-06-01', '1999-06-30', ['garou']).some(o => o.id === 'garou-hunt' && o.date === '1999-06-21'), 'the Great Hunt on the 1999 June solstice');
ok(A.observances('1999-01-01', '1999-12-31', []).length === 0, 'no packs, no observances');
ok(A.moonPhases('1230-01-01', '1230-01-31').some(e => e.key === 'full'), 'works for a Dark Ages chronicle (1230)');

console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
