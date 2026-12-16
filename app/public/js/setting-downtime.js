// Living setting, phase 5: players' downtime (SETTING-PLAN-2026-12-01.md §5).
// Background ties, downtime actions, PC projects and reveal stages. Shared by
// the server (validation, turn simulation) and the browser (forms, labels).
(function (root) {
  // The kind registry: a global in the browser, a module on the server
  const Kinds = root.Kinds || (typeof require === 'function' ? require('./kinds.js') : null);
  // Backgrounds that point at someone or something in the setting
  const TIE_BACKGROUNDS = {
    allies: 'Allies', backup: 'Backup', contacts: 'Contacts', cult: 'Cult', fame: 'Fame', influence: 'Influence',
    mentor: 'Mentor', patron: 'Patron', rank: 'Rank', requisitions: 'Requisitions', resources: 'Resources',
    retainers: 'Retainers', spies: 'Spies', status: 'Status', chantry: 'Chantry / Construct', library: 'Library',
    node: 'Node', sanctum: 'Sanctum / Laboratory',
    // Backgrounds on the Web: more that bring people or places
    guide: 'Guide', familiar: 'Familiar / Companion', baseOfOperations: 'Base of Operations', demesne: 'Demesne', armory: 'Armory',
  };
  // Ties that can be rolled to work a lead (§5.2, Information)
  const INFO_BACKGROUNDS = ['contacts', 'spies', 'allies', 'mentor'];

  // What a player can do between sessions (§5.3)
  const ACTIONS = {
    lead:      { label: 'Work a lead', target: 'faction_or_goal',
      doc: 'Dig for information on a faction or one of its goals. 1 success: a rumour of what they are up to. 3: you learn what it is. 5: you can track its progress.' },
    assist:    { label: 'Assist', target: 'goal',
      doc: 'Help a faction with a goal you know about. Your successes add to its progress. A botch costs it progress.' },
    interfere: { label: 'Interfere', target: 'goal',
      doc: 'Work against a faction’s goal. Your successes take away its progress. A botch means they notice you.' },
    tend:      { label: 'Tend a tie', target: 'tie',
      doc: 'Look after an Ally, Contact or other tie. A success takes it out of danger.' },
    project:   { label: 'Work on a project', target: 'project',
      doc: 'Roll for one of your long-term projects: research, building influence, anything that takes weeks.' },
    // Submitted from the Wonder's own card (js/wonder-craft-ui.js), not the action form
    craft:     { label: 'Work on a Wonder', target: 'craft', own_form: true,
      doc: 'Spend a sitting on a Wonder you are making. Its foundation takes one roll an action. Energy and Investment go on until the step is done or a roll fails.' },
    lie_low:   { label: 'Lie low', target: null,
      doc: 'Keep your head down. No roll needed; the Storyteller decides what it protects you from.' },
  };
  const ACTION_ORDER = ['lead', 'assist', 'interfere', 'tend', 'project', 'craft', 'lie_low'];

  const PROJECT_KINDS = {
    // From before Wonders had their own steps (js/wonder-craft.js); not offered for new projects
    wonder:    { label: 'Create a Wonder', old: true, all_or_nothing: true, doc: 'A botched enchantment ruins the item and the materials (all or nothing).' },
    research:  { label: 'Research', all_or_nothing: false, doc: 'Study, investigation, a new rote or theory.' },
    influence: { label: 'Build influence', all_or_nothing: false, doc: 'Grow a Background through work: new contacts, money, standing.' },
    custom:    { label: 'Other', all_or_nothing: false, doc: 'Anything else that takes weeks of effort.' },
  };
  const PROJECT_STATUSES = ['active', 'complete', 'failed', 'abandoned'];

  // Goal reveal stages; other entities are simply revealed (stage 1)
  const STAGES = { 1: 'rumour', 2: 'known', 3: 'tracked' };
  const STAGE_LABELS = { 1: 'Rumour', 2: 'Known', 3: 'Tracked' };
  const REVEAL_KINDS = ['faction', 'cast', 'goal', 'event', 'place'];
  // Successes on a lead → the goal stage reached
  const stageFromSuccesses = n => n >= 5 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0;

  const MAX_TRAITS = 3;
  const DEFAULT_ACTIONS_PER_TURN = 2;

  const clampInt = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const str = (v, max) => String(v ?? '').slice(0, max);
  const idOrNull = v => v == null || v === '' ? null : clampInt(v, 1, 2 ** 31, null);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // The traits a character can put in a downtime pool: Attributes, Abilities,
  // Arete, Spheres and Backgrounds, as {key, label, group, value}.
  // `ch` is a raw characters row (JSON columns as strings or objects).
  const ATTRS = ['strength', 'dexterity', 'stamina', 'charisma', 'manipulation', 'appearance', 'perception', 'intelligence', 'wits'];
  const obj = v => { if (v && typeof v === 'object') return v; try { return JSON.parse(v || '{}') || {}; } catch { return {}; } };
  const titleize = k => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  function traits(ch) {
    const out = [];
    for (const k of ATTRS) out.push({ key: 'attr.' + k, label: titleize(k), group: 'Attributes', value: Number(ch[k]) || 0 });
    for (const [col, group] of [['talents', 'Talents'], ['skills', 'Skills'], ['knowledges', 'Knowledges']]) {
      for (const [k, v] of Object.entries(obj(ch[col]))) if (Number(v) > 0) out.push({ key: 'abil.' + k, label: titleize(k), group, value: Number(v) });
    }
    if (Kinds.has(ch.character_type, 'arete') && (ch.arete || 0) > 0) out.push({ key: 'arete', label: 'Arete', group: 'Magick', value: Number(ch.arete) });
    for (const [k, v] of Object.entries(obj(ch.spheres))) if (Number(v) > 0) out.push({ key: 'sphere.' + k, label: titleize(k), group: 'Magick', value: Number(v) });
    for (const [k, v] of Object.entries(obj(ch.backgrounds))) if (Number(v) > 0) out.push({ key: 'bg.' + k, label: TIE_BACKGROUNDS[k] || titleize(k), group: 'Backgrounds', value: Number(v) });
    return out;
  }
  // A pool from chosen trait keys. A tie's dots replace the full Background
  // rating when the action works through that tie.
  function pool(available, keys, tie = null) {
    const map = new Map(available.map(t => [t.key, t]));
    const parts = [];
    for (const k of (keys || []).slice(0, MAX_TRAITS)) {
      const t = map.get(k); if (!t || parts.some(p => p.key === k)) continue;
      const n = tie && k === 'bg.' + tie.background ? Math.min(t.value, tie.dots) : t.value;
      parts.push({ key: k, label: t.label + (n !== t.value ? ` (tie: ${n})` : ''), n });
    }
    return { parts, dice: Math.max(1, parts.reduce((s, p) => s + p.n, 0)) };
  }

  function sanitizeTie(body = {}, existing = null) {
    const cur = existing || {}, out = {};
    if (has(body, 'background') || !existing) {
      if (!TIE_BACKGROUNDS[body.background]) return { ok: false, error: 'Pick a Background that can be tied to someone.' };
      out.background = body.background;
    }
    if (has(body, 'dots') || !existing) out.dots = clampInt(body.dots, 1, 10, cur.dots || 1);
    for (const k of ['faction_id', 'cast_id', 'place_id']) if (has(body, k)) out[k] = idOrNull(body[k]);
    if (has(body, 'note')) out.note = str(body.note, 500);
    const pick = k => has(out, k) ? out[k] : cur[k];
    if (['faction_id', 'cast_id', 'place_id'].filter(k => pick(k)).length > 1) return { ok: false, error: 'Tie it to one faction, person or place.' };
    return { ok: true, value: out };
  }

  function sanitizeAction(body = {}, existing = null) {
    const cur = existing || {}, out = {};
    if (has(body, 'kind') || !existing) {
      if (!ACTIONS[body.kind]) return { ok: false, error: 'Pick what you are doing.' };
      if (ACTIONS[body.kind].own_form) return { ok: false, error: 'Work on a Wonder from its own card.' };
      out.kind = body.kind;
    }
    for (const k of ['faction_id', 'goal_id', 'tie_id', 'project_id']) if (has(body, k)) out[k] = idOrNull(body[k]);
    if (has(body, 'traits')) out.traits = JSON.stringify((Array.isArray(body.traits) ? body.traits : []).map(t => str(t, 60)).filter(Boolean).slice(0, MAX_TRAITS));
    if (has(body, 'note')) out.note = str(body.note, 2000);
    if (has(body, 'difficulty')) out.difficulty = clampInt(body.difficulty, 3, 9, cur.difficulty || 6);
    if (cur.kind && ACTIONS[cur.kind]?.own_form) return { ok: false, error: 'Withdraw it, and choose again from the Wonder’s card.' };
    const kind = out.kind || cur.kind, get = k => has(out, k) ? out[k] : cur[k];
    const t = ACTIONS[kind].target;
    if (t === 'goal' && !get('goal_id')) return { ok: false, error: 'Pick the goal.' };
    if (t === 'faction_or_goal' && !get('goal_id') && !get('faction_id')) return { ok: false, error: 'Pick a faction or a goal to dig into.' };
    if (t === 'tie' && !get('tie_id')) return { ok: false, error: 'Pick the tie to look after.' };
    if (t === 'project' && !get('project_id')) return { ok: false, error: 'Pick the project.' };
    const tr = has(out, 'traits') ? JSON.parse(out.traits) : (cur.traits ? JSON.parse(cur.traits) : []);
    if (t !== null && !tr.length) return { ok: false, error: 'Pick the traits you roll.' };
    return { ok: true, value: out };
  }

  // `st`: the Storyteller may also set the numbers and the status
  function sanitizeProject(body = {}, existing = null, st = false) {
    const cur = existing || {}, out = {};
    if (has(body, 'title') || !existing) {
      const t = str(body.title, 160).trim();
      if (!t) return { ok: false, error: 'A project needs a title.' };
      out.title = t;
    }
    if (has(body, 'kind') || !existing) out.kind = PROJECT_KINDS[body.kind] ? body.kind : (cur.kind || 'custom');
    if (has(body, 'description')) out.description = str(body.description, 5000);
    if (has(body, 'traits')) out.traits = JSON.stringify((Array.isArray(body.traits) ? body.traits : []).map(t => str(t, 60)).filter(Boolean).slice(0, MAX_TRAITS));
    if (!existing) out.all_or_nothing = PROJECT_KINDS[out.kind].all_or_nothing ? 1 : 0;
    if (st) {
      if (has(body, 'difficulty')) out.difficulty = clampInt(body.difficulty, 3, 9, cur.difficulty || 6);
      if (has(body, 'target')) out.target = clampInt(body.target, 1, 99, cur.target || 10);
      if (has(body, 'progress')) out.progress = clampInt(body.progress, 0, 99, cur.progress || 0);
      if (has(body, 'all_or_nothing')) out.all_or_nothing = body.all_or_nothing ? 1 : 0;
      if (has(body, 'status')) out.status = PROJECT_STATUSES.includes(body.status) ? body.status : (cur.status || 'active');
      if (has(body, 'st_note')) out.st_note = str(body.st_note, 2000);
    }
    return { ok: true, value: out };
  }

  const api = {
    TIE_BACKGROUNDS, INFO_BACKGROUNDS, ACTIONS, ACTION_ORDER, PROJECT_KINDS, PROJECT_STATUSES,
    STAGES, STAGE_LABELS, REVEAL_KINDS, MAX_TRAITS, DEFAULT_ACTIONS_PER_TURN,
    stageFromSuccesses, traits, pool, sanitizeTie, sanitizeAction, sanitizeProject,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettingDowntime = api;
})(typeof window !== 'undefined' ? window : globalThis);
