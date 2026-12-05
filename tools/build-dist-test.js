// The Docker build minifies the files listed in app/scripts/build-dist.js and
// fails if one is missing. Check every listed file still exists, so deleting or
// renaming a front-end file breaks this test rather than the deploy.
// Usage: node tools/build-dist-test.js [app dir]
const fs = require('fs'); const path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'app'));
const src = fs.readFileSync(path.join(root, 'scripts/build-dist.js'), 'utf8');
const m = /const FILES = (\[[^\]]*\]);/.exec(src);
let fails = 0; const ok = (c, msg) => { if (!c) fails++; console.log(c ? 'PASS' : 'FAIL', msg); };
ok(!!m, 'build-dist.js has a FILES list');
const files = m ? JSON.parse(m[1].replace(/'/g, '"')) : [];
for (const rel of files) ok(fs.existsSync(path.join(root, 'public', rel)), `listed file exists: ${rel}`);
console.log(fails ? `${fails} FAILED` : 'All passed');
process.exit(fails ? 1 : 0);
