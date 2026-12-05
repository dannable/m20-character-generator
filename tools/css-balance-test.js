// Checks the stylesheets are well formed: every { has its }, every /* its */,
// and nothing but whitespace sits between rules. A merge once dropped the
// closing brace of a phone-only @media block, which quietly limited every
// rule after it to phones.
// Usage: node tools/css-balance-test.js <app dir>
const path = require('path'); const fs = require('fs');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', m); };
const dir = path.join(root, 'public/css');
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.css'))) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8');
  const opens = (s.match(/\/\*/g) || []).length, closes = (s.match(/\*\//g) || []).length;
  ok(opens === closes, `${f}: comments are closed (${opens} open, ${closes} close)`);
  // Strip comments and strings, then walk the braces
  const css = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  let depth = 0, low = 0, line = 1, bad = 0;
  for (const ch of css) { if (ch === '\n') line++; if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth < low) { low = depth; bad = line; } } }
  ok(depth === 0 && low === 0, `${f}: braces balance${depth || low ? ` (depth ${depth} at the end${bad ? `, below zero near line ${bad}` : ''})` : ''}`);
  // Stray text between rules (a lost comment opener leaves prose behind)
  const top = []; let d = 0, buf = '';
  for (const ch of css) {
    if (ch === '{') { if (d === 0) { top.push(buf); buf = ''; } d++; }
    else if (ch === '}') { d--; if (d === 0) buf = ''; }
    else if (d === 0) buf += ch;
  }
  const stray = top.filter(sel => /\s{2,}[A-Z][a-z]+ [a-z]+ [a-z]+/.test(sel) && !/[.#:\[@]/.test(sel.trim().split('\n').pop() || '')).length;
  ok(!stray, `${f}: no stray text between rules`);
}
console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
process.exit(fails ? 1 : 0);
