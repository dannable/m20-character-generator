// Rules from a world's encyclopedia (WORLDS-PLAN-2026-12-07, phase 5).
// The server sends a character's world rules with the character
// (char._worldRules); these helpers lay them over the book's lists.
//   changed — the world's version of a book entry (cost, category, maximum…)
//   removed — book entries the world deleted (kept if the character has one)
//   added   — the world's own merits, flaws, Backgrounds and wonders
//   aliases — ids characters hold from a chronicle's content that merged
//             into another page
const WorldRules = {
  _merge(x, ch, kind) {
    const out = { ...x, name: ch.name || x.name, description: ch.description || x.description, _world: true };
    if (kind === 'merit' || kind === 'flaw') {
      if (ch.cost) out.cost = ch.cost;
      if (ch.category) out.category = ch.category;
    }
    if (kind === 'background' && ch.max) out.max = ch.max;
    if (kind === 'wonder' && ch.level) out.background_cost = String(ch.level);
    return out;
  },
  _shape(a, kind, wr) {
    const from = wr.world?.name || 'This world';
    if (kind === 'merit' || kind === 'flaw') return { id: a.id, name: a.name, cost: a.cost || 1, category: a.category || 'Social',
      description: a.description || '', repeatable: !!a.repeatable, custom: true, _world: true, _source: from };
    if (kind === 'background') return { id: a.id, name: a.name, description: a.description || '', max: a.max || 5, doubleCost: false, custom: true, _world: true };
    if (kind === 'wonder') return { name: a.name, source_book: from, source_page: '', background_cost: String(a.level || 1),
      arete: '', quintessence: '', gnosis: '', description: a.description || '', _custom: true, _customSource: from };
    return { ...a };
  },

  // The book's list with the world laid over it. owned: the character's
  // { id: cost } for this kind, so removed entries they hold stay listed.
  apply(list, kind, wr, owned) {
    const r = wr && wr[kind];
    if (!r) return list;
    const key = kind === 'wonder' ? (x => x.name) : (x => x.id);
    const removed = new Set(r.removed || []);
    const has = id => owned && owned[id] !== undefined && owned[id] !== 0;
    const out = [];
    for (const x of list) {
      const k = key(x);
      if (removed.has(k) && !has(x.id)) continue;
      const ch = r.changed && r.changed[k];
      out.push(ch ? this._merge(x, ch, kind) : x);
    }
    for (const a of r.added || []) out.push(this._shape(a, kind, wr));
    if (owned && wr.aliases) {
      for (const [old, id] of Object.entries(wr.aliases)) {
        if (!has(old) || out.some(x => x.id === old)) continue;
        const t = out.find(x => x.id === id);
        if (t) out.push({ ...t, id: old });
      }
    }
    return out;
  },

  // A merit's or flaw's name for the sheet, from wherever it was defined
  name(char, kind, id) {
    const wr = char && char._worldRules;
    const r = wr && wr[kind];
    const alias = wr?.aliases?.[id];
    if (r) {
      const hit = (r.added || []).find(a => a.id === id || a.id === alias) || (r.changed || {})[id] || (alias && (r.changed || {})[alias]);
      if (hit) return hit.name;
    }
    const rules = char && char._chronicleRules;
    const custom = [...((rules && (kind === 'merit' ? rules.customMerits : rules.customFlaws)) || [])].find(m => m.id === id);
    if (custom && custom.name) return custom.name;
    const book = (kind === 'merit' ? M20.MERITS : M20.FLAWS).find(m => m.id === (alias || id));
    if (book) return book.name;
    return id.replace(/^w_(merit|flaw)_/, '').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  },
};
