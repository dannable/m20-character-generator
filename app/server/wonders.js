// Custom Wonders as they are stored (a player's own, and a chronicle's): a name,
// a description, a price in points (`level`), and a design (js/wonder-rules.js)
// when it was made with one. A design sets the price.
'use strict';
const W = require('../public/js/wonder-rules.js');

// [name, description, level, design JSON or null], or null without a name
function fields(body) {
  const { name, description, level, design } = body || {};
  if (typeof name !== 'string' || !name.trim()) return null;
  const d = W.sanitize(design);
  return [name.trim().slice(0, 80), String(description || '').trim().slice(0, 1000),
    d ? W.compute(d).points : Math.min(Math.max(parseInt(level, 10) || 1, 1), W.LIMITS.maxPoints), d ? JSON.stringify(d) : null];
}
const designOf = row => { try { return W.sanitize(JSON.parse(row.design || 'null')); } catch { return null; } };
const out = row => row && { ...row, design: designOf(row) };
// The lines its encyclopedia page gets
const stats = row => { const d = designOf(row); return d ? W.toStats(d) : [['Background cost', row.level]]; };

module.exports = { fields, out, stats };
