// Calendar astronomy and observances for the living setting (phase 2).
// Pure functions; loaded by the browser as a script and by tests via require().
//
// Moon phases: Jean Meeus, Astronomical Algorithms (2nd ed.), ch. 49, with the
// main periodic terms. Equinoxes and solstices: ch. 27, with the periodic terms.
// Both are good to minutes for the years 1000-3000, which is far finer than the
// calendar needs: a phase is assigned to the local day it falls on.
// Dates are proleptic Gregorian. Times are treated as UT (Delta T, about a minute
// today, is ignored).
(function (root) {
  const RAD = Math.PI / 180;
  const sin = d => Math.sin(d * RAD), cos = d => Math.cos(d * RAD);
  const MIN_YEAR = 1000, MAX_YEAR = 3000;

  // ── Date helpers (all on 'YYYY-MM-DD' strings and UTC Date objects) ────────
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  // A UTC Date for year/month/day. setUTCFullYear(y, m, d) normalises overflow
  // (day 0, month 13) and, unlike Date.UTC, does not read years 0-99 as 19xx.
  function utc(y, m, d) { const dt = new Date(0); dt.setUTCFullYear(y, m - 1, d); return dt; }
  function parseISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = utc(y, mo, d);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y, m: mo, d };
  }
  const isValidISO = s => !!parseISO(s);
  function toISO(y, m, d) {
    const dt = utc(y, m, d);
    return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }
  function addDays(iso, n) { const p = parseISO(iso); return toISO(p.y, p.m, p.d + n); }
  function addMonths(iso, n) {
    const p = parseISO(iso);
    const last = daysInMonth(p.y, p.m + n);
    return toISO(p.y, p.m + n, Math.min(p.d, last));
  }
  function daysInMonth(y, m) { return utc(y, m + 1, 0).getUTCDate(); }
  function dayOfWeek(iso) { const p = parseISO(iso); return utc(p.y, p.m, p.d).getUTCDay(); }
  function diffDays(a, b) {
    const t = iso => { const p = parseISO(iso); return utc(p.y, p.m, p.d).getTime(); };
    return Math.round((t(b) - t(a)) / 86400000);
  }

  // Julian Ephemeris Day -> local calendar date for a UTC offset in hours
  function jdToISO(jd, utcOffset = 0) {
    const ms = (jd - 2440587.5) * 86400000 + utcOffset * 3600000;
    const dt = new Date(ms);
    return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }
  function jdToUTCString(jd) {
    const dt = new Date((jd - 2440587.5) * 86400000);
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }

  // ── Moon phases (Meeus ch. 49) ─────────────────────────────────────────────
  // q: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter
  function phaseJDE(k, q) {
    k = Math.floor(k) + q;
    const T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.000000150 * T3 + 0.00000000073 * T4;
    const E = 1 - 0.002516 * T - 0.0000074 * T2;
    const M  = 2.5534 + 29.10535670 * k - 0.0000014 * T2 - 0.00000011 * T3;
    const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4;
    const F  = 160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4;
    const O  = 124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3;
    let c;
    if (q === 0 || q === 0.5) {
      const nw = q === 0;
      c = (nw ? -0.40720 : -0.40614) * sin(Mp)
        + (nw ? 0.17241 : 0.17302) * E * sin(M)
        + (nw ? 0.01608 : 0.01614) * sin(2 * Mp)
        + (nw ? 0.01039 : 0.01043) * sin(2 * F)
        + (nw ? 0.00739 : 0.00734) * E * sin(Mp - M)
        - (nw ? 0.00514 : 0.00515) * E * sin(Mp + M)
        + (nw ? 0.00208 : 0.00209) * E * E * sin(2 * M)
        - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F)
        + 0.00056 * E * sin(2 * Mp + M) - 0.00042 * sin(3 * Mp)
        + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
        - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(O)
        - 0.00007 * sin(Mp + 2 * M) + 0.00004 * sin(2 * Mp - 2 * F)
        + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
        + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F)
        + 0.00003 * sin(Mp - M + 2 * F) - 0.00002 * sin(Mp - M - 2 * F)
        - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
    } else {
      c = -0.62801 * sin(Mp) + 0.17172 * E * sin(M) - 0.01183 * E * sin(Mp + M)
        + 0.00862 * sin(2 * Mp) + 0.00804 * sin(2 * F) + 0.00454 * E * sin(Mp - M)
        + 0.00204 * E * E * sin(2 * M) - 0.00180 * sin(Mp - 2 * F) - 0.00070 * sin(Mp + 2 * F)
        - 0.00040 * sin(3 * Mp) - 0.00034 * E * sin(2 * Mp - M) + 0.00032 * E * sin(M + 2 * F)
        + 0.00032 * E * sin(M - 2 * F) - 0.00028 * E * E * sin(Mp + 2 * M)
        + 0.00027 * E * sin(2 * Mp + M) - 0.00017 * sin(O) - 0.00005 * sin(Mp - M - 2 * F)
        + 0.00004 * sin(2 * Mp + 2 * F) - 0.00004 * sin(Mp + M + 2 * F) + 0.00004 * sin(Mp - 2 * M)
        + 0.00003 * sin(Mp + M - 2 * F) + 0.00003 * sin(3 * M) + 0.00002 * sin(2 * Mp - 2 * F)
        + 0.00002 * sin(Mp - M + 2 * F) - 0.00002 * sin(3 * Mp + M);
      const W = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(Mp) - 0.00002 * cos(Mp - M)
        + 0.00002 * cos(Mp + M) + 0.00002 * cos(2 * F);
      c += q === 0.25 ? W : -W;
    }
    // Planetary arguments (small, but cheap)
    const A = [299.77 + 0.107408 * k - 0.009173 * T2, 251.88 + 0.016321 * k, 251.83 + 26.651886 * k,
      349.42 + 36.412478 * k, 84.66 + 18.206239 * k, 141.74 + 53.303771 * k, 207.14 + 2.453732 * k,
      154.84 + 7.306860 * k, 34.52 + 27.261239 * k, 207.19 + 0.121824 * k, 291.34 + 1.844379 * k,
      161.72 + 24.198154 * k, 239.56 + 25.513099 * k, 331.55 + 3.592518 * k];
    const AC = [325, 165, 164, 126, 110, 62, 60, 56, 47, 42, 40, 37, 35, 23];
    let pa = 0; for (let i = 0; i < 14; i++) pa += AC[i] * sin(A[i]);
    return jde + c + pa * 0.000001;
  }

  const PHASES = [
    { q: 0,    key: 'new',   name: 'New moon' },
    { q: 0.25, key: 'first', name: 'First quarter' },
    { q: 0.5,  key: 'full',  name: 'Full moon' },
    { q: 0.75, key: 'last',  name: 'Last quarter' },
  ];

  // All principal phases between two ISO dates (inclusive), as local dates
  function moonPhases(fromISO, toISO_, utcOffset = 0) {
    const a = parseISO(fromISO), b = parseISO(toISO_);
    if (!a || !b) return [];
    const kStart = Math.floor((a.y + (a.m - 1) / 12 - 2000) * 12.3685) - 1;
    const kEnd = Math.ceil((b.y + b.m / 12 - 2000) * 12.3685) + 1;
    const out = [];
    for (let k = kStart; k <= kEnd; k++) {
      for (const p of PHASES) {
        const jde = phaseJDE(k, p.q);
        const date = jdToISO(jde, utcOffset);
        if (date >= fromISO && date <= toISO_) out.push({ date, key: p.key, name: p.name, jde, utc: jdToUTCString(jde) });
      }
    }
    return out.sort((x, y) => x.jde - y.jde);
  }

  // The moon on every day of a range: the eight-phase name, a glyph, the W20
  // auspice moon (new, crescent, half, gibbous, full) and the principal phase
  // event if one falls that day.
  const GLYPH = { new: '🌑', 'waxing-crescent': '🌒', first: '🌓', 'waxing-gibbous': '🌔', full: '🌕', 'waning-gibbous': '🌖', last: '🌗', 'waning-crescent': '🌘' };
  const EIGHT = { new: 'New moon', 'waxing-crescent': 'Waxing crescent', first: 'First quarter', 'waxing-gibbous': 'Waxing gibbous',
    full: 'Full moon', 'waning-gibbous': 'Waning gibbous', last: 'Last quarter', 'waning-crescent': 'Waning crescent' };
  // W20 p. 145: the auspice moons and the Garou born under each
  const AUSPICE = {
    new: { moon: 'New', auspice: 'Ragabash' }, crescent: { moon: 'Crescent', auspice: 'Theurge' },
    half: { moon: 'Half', auspice: 'Philodox' }, gibbous: { moon: 'Gibbous', auspice: 'Galliard' },
    full: { moon: 'Full', auspice: 'Ahroun' },
  };
  function moonDays(fromISO, toISO_, utcOffset = 0) {
    const events = moonPhases(addDays(fromISO, -10), addDays(toISO_, 10), utcOffset);
    const byDate = Object.fromEntries(events.map(e => [e.date, e]));
    const out = {};
    let prev = null;
    for (const e of events) {
      if (prev) {
        // Days strictly between two principal phases take the intermediate phase
        const mid = { new: 'waxing-crescent', first: 'waxing-gibbous', full: 'waning-gibbous', last: 'waning-crescent' }[prev.key];
        for (let d = addDays(prev.date, 1); d < e.date; d = addDays(d, 1)) {
          if (d >= fromISO && d <= toISO_) out[d] = mid;
        }
      }
      if (e.date >= fromISO && e.date <= toISO_) out[e.date] = e.key;
      prev = e;
    }
    const auspiceFor = k => AUSPICE[{ new: 'new', 'waxing-crescent': 'crescent', 'waning-crescent': 'crescent', first: 'half', last: 'half',
      'waxing-gibbous': 'gibbous', 'waning-gibbous': 'gibbous', full: 'full' }[k]];
    for (const d of Object.keys(out)) {
      const k = out[d];
      out[d] = { key: k, name: EIGHT[k], glyph: GLYPH[k], auspice: auspiceFor(k), event: byDate[d] || null };
    }
    return out;
  }

  // ── Equinoxes and solstices (Meeus ch. 27) ─────────────────────────────────
  const SEASON_TERMS = [
    [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
    [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
    [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
    [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
    [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
    [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
  ];
  const SEASONS = [
    { key: 'march',     name: 'March equinox',     c: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057] },
    { key: 'june',      name: 'June solstice',     c: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030] },
    { key: 'september', name: 'September equinox', c: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078] },
    { key: 'december',  name: 'December solstice', c: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032] },
  ];
  function seasonJDE(year, i) {
    const Y = (year - 2000) / 1000, c = SEASONS[i].c;
    const jde0 = c[0] + c[1] * Y + c[2] * Y * Y + c[3] * Y ** 3 + c[4] * Y ** 4;
    const T = (jde0 - 2451545.0) / 36525;
    const W = 35999.373 * T - 2.47;
    const dl = 1 + 0.0334 * cos(W) + 0.0007 * cos(2 * W);
    let S = 0; for (const [a, b, cc] of SEASON_TERMS) S += a * cos(b + cc * T);
    return jde0 + 0.00001 * S / dl;
  }
  function seasons(year, utcOffset = 0) {
    return SEASONS.map((s, i) => { const jde = seasonJDE(year, i); return { key: s.key, name: s.name, date: jdToISO(jde, utcOffset), jde, utc: jdToUTCString(jde) }; });
  }

  // Western (Gregorian) Easter Sunday: the anonymous Gregorian algorithm
  function easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return toISO(year, month, day);
  }
  // nth weekday (0 = Sunday) of a month; n = -1 for the last
  function nthWeekday(year, month, weekday, n) {
    if (n > 0) {
      const first = dayOfWeek(toISO(year, month, 1));
      const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
      return day <= daysInMonth(year, month) ? toISO(year, month, day) : null;
    }
    const lastDay = daysInMonth(year, month), lastDow = dayOfWeek(toISO(year, month, lastDay));
    return toISO(year, month, lastDay - ((lastDow - weekday + 7) % 7));
  }

  // ── Observance packs ───────────────────────────────────────────────────────
  // Rules: { fixed: [month, day] } | { season: 'march'|'june'|'september'|'december' }
  // | { moon: 'full'|'new' } | { nth: [weekday, n] } (every month) | { easter: offsetDays }
  const OBSERVANCES = {
    seasons: { label: 'Equinoxes and solstices', items: [
      { id: 'eq-march', title: 'March equinox', rule: { season: 'march' } },
      { id: 'sol-june', title: 'June solstice', rule: { season: 'june' } },
      { id: 'eq-sept', title: 'September equinox', rule: { season: 'september' } },
      { id: 'sol-dec', title: 'December solstice', rule: { season: 'december' } },
    ] },
    moon: { label: 'Full and new moons', items: [
      { id: 'moon-full', title: 'Full moon', rule: { moon: 'full' } },
      { id: 'moon-new', title: 'New moon', rule: { moon: 'new' } },
    ] },
    sabbats: { label: 'Verbena sabbats (Mage)', line: 'mage', items: [
      { id: 'imbolc', title: 'Imbolc', rule: { fixed: [2, 2] }, page: 'M20 p. 162' },
      { id: 'beltane', title: 'Beltane', rule: { fixed: [5, 1] }, page: 'M20 p. 162' },
      { id: 'lammas', title: 'Lammas', rule: { fixed: [8, 1] }, page: 'M20 p. 162' },
      { id: 'samhain', title: 'Samhain', rule: { fixed: [10, 31] }, page: 'M20 p. 162' },
      { id: 'sabbat-spring', title: 'Spring equinox sabbat', rule: { season: 'march' }, page: 'M20 p. 162' },
      { id: 'sabbat-summer', title: 'Midsummer sabbat', rule: { season: 'june' }, page: 'M20 p. 162' },
      { id: 'sabbat-autumn', title: 'Autumn equinox sabbat', rule: { season: 'september' }, page: 'M20 p. 162' },
      { id: 'sabbat-winter', title: 'Midwinter sabbat', rule: { season: 'december' }, page: 'M20 p. 162' },
    ] },
    garou: { label: 'Garou moots and seasonal rites (Werewolf)', line: 'werewolf', items: [
      { id: 'garou-moot', title: 'Sept moot (usual night)', rule: { moon: 'full' }, page: 'W20 p. 56',
        note: 'Most septs hold their moot at the full moon; it must be held at least monthly.' },
      { id: 'garou-winter', title: 'Rite of the Winter Winds', rule: { season: 'december' }, page: 'W20 p. 218' },
      { id: 'garou-spring', title: 'Rite of Reawakening', rule: { season: 'march' }, page: 'W20 p. 218' },
      { id: 'garou-hunt', title: 'The Great Hunt', rule: { season: 'june' }, page: 'W20 pp. 218-219' },
      { id: 'garou-vigil', title: 'The Long Vigil', rule: { season: 'september' }, page: 'W20 pp. 219-220' },
    ] },
    kindred: { label: 'Kindred gatherings (Vampire)', line: 'vampire', items: [
      { id: 'ventrue-board', title: 'Ventrue Board meeting', rule: { nth: [2, 1] }, page: 'LotC p. 253' },
      { id: 'toreador-ball', title: 'Toreador Grand Ball', rule: { fixed: [10, 31] }, page: 'LotC p. 197',
        note: 'Held in one city per continent each year; hosting it is a prize.' },
      { id: 'la-libertad', title: 'La Libertad (Anarch)', rule: { fixed: [5, 5] }, page: 'Anarchs Unbound p. 8',
        note: 'Cinco de Mayo in most of California; elsewhere, the anniversary of the local revolution.' },
    ] },
    church: { label: 'Church and civic holidays', items: [
      { id: 'new-year', title: 'New Year’s Day', rule: { fixed: [1, 1] } },
      { id: 'ash-wed', title: 'Ash Wednesday', rule: { easter: -46 } },
      { id: 'good-friday', title: 'Good Friday', rule: { easter: -2 } },
      { id: 'easter', title: 'Easter Sunday', rule: { easter: 0 } },
      { id: 'pentecost', title: 'Pentecost', rule: { easter: 49 } },
      { id: 'halloween', title: 'Halloween', rule: { fixed: [10, 31] } },
      { id: 'all-saints', title: 'All Saints’ Day', rule: { fixed: [11, 1] } },
      { id: 'all-souls', title: 'All Souls’ Day', rule: { fixed: [11, 2] } },
      { id: 'christmas', title: 'Christmas Day', rule: { fixed: [12, 25] } },
    ] },
  };
  const DEFAULT_PACKS = ['seasons', 'moon'];

  // Every observance from the chosen packs that falls in [from, to]
  function observances(fromISO, toISO_, packs = DEFAULT_PACKS, utcOffset = 0) {
    const a = parseISO(fromISO), b = parseISO(toISO_);
    if (!a || !b) return [];
    const out = [];
    const inRange = d => d && d >= fromISO && d <= toISO_;
    const years = []; for (let y = a.y; y <= b.y; y++) if (y >= MIN_YEAR && y <= MAX_YEAR) years.push(y);
    const seasonCache = {}, moonCache = {};
    const seasonDate = (y, key) => (seasonCache[y] ||= seasons(y, utcOffset)).find(s => s.key === key);
    const moonEvents = key => (moonCache[key] ||= (a.y >= MIN_YEAR && b.y <= MAX_YEAR ? moonPhases(fromISO, toISO_, utcOffset) : []).filter(e => e.key === key));
    for (const pk of packs) {
      const pack = OBSERVANCES[pk]; if (!pack) continue;
      for (const it of pack.items) {
        const push = (date, extra = {}) => { if (inRange(date)) out.push({ date, id: it.id, title: it.title, pack: pk, page: it.page || '', note: it.note || '', ...extra }); };
        const r = it.rule;
        if (r.moon) { moonEvents(r.moon).forEach(e => push(e.date, { utc: e.utc })); continue; }
        for (let y = a.y; y <= b.y; y++) {
          if (r.fixed) push(toISO(y, r.fixed[0], r.fixed[1]));
          else if (r.easter !== undefined) push(addDays(easter(y), r.easter));
          else if (r.season && years.includes(y)) { const s = seasonDate(y, r.season); push(s.date, { utc: s.utc }); }
          else if (r.nth) for (let m = 1; m <= 12; m++) push(nthWeekday(y, m, r.nth[0], r.nth[1]));
        }
      }
    }
    return out.sort((x, y) => x.date.localeCompare(y.date) || x.title.localeCompare(y.title));
  }

  const api = {
    MIN_YEAR, MAX_YEAR, PHASES, AUSPICE, OBSERVANCES, DEFAULT_PACKS,
    parseISO, isValidISO, toISO, addDays, addMonths, daysInMonth, dayOfWeek, diffDays,
    phaseJDE, moonPhases, moonDays, seasons, easter, nthWeekday, observances, jdToISO,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingAstro = api;
})(typeof window !== 'undefined' ? window : globalThis);
