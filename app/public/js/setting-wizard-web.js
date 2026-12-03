// The city wizard's web of factions (step 3): a small 3D map drawn on a
// canvas, no library. Factions are points in space, laid out so allies pull
// together and enemies push apart; green lines are alliances, red ones feuds.
// Drag to turn it; click a faction (or pick one in the list beside it) and the
// map swings round to face it and brings its ties to the front.
//
//   const web = SettingWizardWeb.mount(canvas, { nodes(), rel(a, b), focus(), onPick(key) });
//   web.focus(key); web.relayout(); web.stop();
const SettingWizardWeb = {
  mount(canvas, src) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { focus() {}, relayout() {}, stop() {} };
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let R = [1, 0, 0, 0, 1, 0, 0, 0, 1];   // rotation, row-major 3x3
    let pos = new Map(), nodes = [], drawn = [];
    let raf = 0, alive = true, dirty = true, spin = !still, aiming = null, hover = null;
    let W = 0, H = 0, dpr = 1;

    // ── Maths ──
    const mul = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; };
    const apply = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
    const axisAngle = (ax, a) => {
      const [x, y, z] = ax, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
      return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
    };
    const turn = (ax, a) => { R = mul(axisAngle(ax, a), R); dirty = true; };

    // ── Layout: start on a sphere, then let the ties settle it ──
    const layout = () => {
      nodes = src.nodes();
      const n = nodes.length, P = nodes.map((nd, i) => {
        const old = pos.get(nd.key); if (old) return [...old];
        const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
        return [Math.cos(th) * r, y, Math.sin(th) * r];
      });
      for (let it = 0; it < 220; it++) {
        const F = P.map(() => [0, 0, 0]), cool = 0.06 * (1 - it / 240);
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const d = [P[j][0] - P[i][0], P[j][1] - P[i][1], P[j][2] - P[i][2]];
          const L = Math.hypot(...d) || 0.01, u = d.map(x => x / L);
          const v = src.rel(nodes[i].key, nodes[j].key);
          let f = -0.5 / (L * L);                         // everyone keeps some room
          if (v > 0) f += (L - (1.05 - v * 0.15)) * 0.25 * v; // allies draw close
          if (v < 0) f += (L - (1.6 - v * 0.12)) * 0.12 * -v; // enemies keep their distance
          for (let k = 0; k < 3; k++) { F[i][k] += u[k] * f; F[j][k] -= u[k] * f; }
        }
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) P[i][k] += Math.max(-0.2, Math.min(0.2, F[i][k] - P[i][k] * 0.02)) * cool * 10;
      }
      // Centre it and fit it in a unit ball
      const c = [0, 1, 2].map(k => P.reduce((s, p) => s + p[k], 0) / (n || 1));
      P.forEach(p => { for (let k = 0; k < 3; k++) p[k] -= c[k]; });
      // Fit most of it to the ball and pull loners in, so a stray faction
      // with no ties does not shrink everyone else to a knot
      const radii = P.map(p => Math.hypot(...p)).sort((a, b) => a - b);
      const m = Math.max(0.001, radii[Math.floor((radii.length - 1) * 0.8)] || 1);
      pos = new Map(nodes.map((nd, i) => {
        if (n === 1) return [nd.key, [0, 0, 0]];
        const q = P[i].map(x => x / m), r = Math.hypot(...q);
        return [nd.key, r > 1.05 ? q.map(x => x * (1.05 + Math.tanh(r - 1.05) * 0.15) / r) : q];
      }));
      dirty = true;
    };

    // ── Drawing ──
    const css = name => getComputedStyle(canvas).getPropertyValue(name).trim();
    const lineColour = {};
    const colourOf = line => {
      if (!lineColour[line]) {
        const probe = document.createElement('span'); probe.className = `setting-line-${line}`; probe.style.display = 'none';
        canvas.parentNode.appendChild(probe); lineColour[line] = getComputedStyle(probe).color || '#c9a84c'; probe.remove();
      }
      return lineColour[line];
    };
    const resize = () => {
      const r = canvas.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); dirty = true;
    };
    const project = p => {
      const v = apply(R, p), cam = 3.4, s = Math.min(W * 0.8, H) * 0.44 * (cam / (cam - v[2]));
      return { x: W / 2 + v[0] * s, y: H / 2 - v[1] * s, z: v[2], s: cam / (cam - v[2]) };
    };
    const draw = () => {
      const focus = src.focus(), ally = css('--wz-ally') || '#7fa86a', foe = css('--wz-foe') || '#c0392b';
      const text = css('--text-mid') || '#ccc', gold = css('--gold-bright') || '#e8c46a';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const pr = new Map(nodes.map(nd => [nd.key, project(pos.get(nd.key) || [0, 0, 0])]));
      // Ties: the focused faction's in full, the rest faint
      const edges = [];
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const v = src.rel(nodes[i].key, nodes[j].key); if (!v) continue;
        const a = pr.get(nodes[i].key), b = pr.get(nodes[j].key), mine = focus && (nodes[i].key === focus || nodes[j].key === focus);
        edges.push({ a, b, v, mine, z: (a.z + b.z) / 2 });
      }
      edges.sort((x, y) => (x.mine - y.mine) || (x.z - y.z));
      for (const e of edges) {
        const depth = 0.55 + 0.45 * ((e.z + 1) / 2);
        ctx.globalAlpha = (focus && !e.mine ? 0.16 : 0.85) * depth;
        ctx.strokeStyle = e.v > 0 ? ally : foe;
        ctx.lineWidth = (e.mine ? 1.2 : 0.8) + Math.abs(e.v) * (e.mine ? 1.1 : 0.5);
        ctx.setLineDash(Math.abs(e.v) === 1 ? [5, 4] : []);
        ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
      }
      ctx.setLineDash([]);
      // Factions, back to front
      const ties = new Set(focus ? nodes.filter(nd => nd.key !== focus && src.rel(focus, nd.key)).map(nd => nd.key) : []);
      drawn = nodes.map(nd => ({ nd, p: pr.get(nd.key) })).sort((x, y) => x.p.z - y.p.z);
      ctx.font = `${Math.round(12)}px ${css('--font-ui') || 'sans-serif'}`; ctx.textBaseline = 'middle';
      for (const d of drawn) {
        const { nd, p } = d, me = nd.key === focus, lit = !focus || me || ties.has(nd.key) || nd.key === hover;
        const r = (4 + (nd.tier || 2) * 1.6) * p.s; d.r = Math.max(r, 9);
        ctx.globalAlpha = (lit ? 1 : 0.35) * (0.5 + 0.5 * ((p.z + 1) / 2));
        ctx.fillStyle = colourOf(nd.line);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        if (me || nd.key === hover) { ctx.strokeStyle = gold; ctx.lineWidth = me ? 2.5 : 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2); ctx.stroke(); }
        // Every faction is named; the ones out of the picture more faintly
        const label = nd.name.length > 30 ? nd.name.slice(0, 29) + '…' : nd.name;
        ctx.globalAlpha = (lit ? 1 : 0.45) * (0.55 + 0.45 * ((p.z + 1) / 2));
        ctx.fillStyle = me ? gold : text;
        ctx.font = `${me ? '600 ' : ''}${Math.round((W < 480 ? 10 : 11) + 2 * p.s)}px ${css('--font-ui') || 'sans-serif'}`;
        const tw = ctx.measureText(label).width;
        let x = p.x + r + 6, align = 'left';
        if (x + tw > W - 4) { if (p.x - r - 6 - tw >= 4) { x = p.x - r - 6; align = 'right'; } else x = Math.max(4, W - 4 - tw); }
        ctx.textAlign = align;
        ctx.fillText(label, x, p.y);
      }
      ctx.globalAlpha = 1;
    };

    // ── Motion ──
    const tick = () => {
      if (!alive) return;
      if (!canvas.isConnected) { alive = false; return; }
      if (aiming) {
        const v = apply(R, pos.get(aiming) || [0, 0, 1]), L = Math.hypot(...v);
        if (L < 1e-3) aiming = null;
        else {
          // Swing the focused faction round to the front, a little up and left so its label shows
          const goal = [-0.15, 0.1, 1], gl = Math.hypot(...goal), g = goal.map(x => x / gl), u = v.map(x => x / L);
          const ax = [u[1] * g[2] - u[2] * g[1], u[2] * g[0] - u[0] * g[2], u[0] * g[1] - u[1] * g[0]], s = Math.hypot(...ax);
          const ang = Math.atan2(s, u[0] * g[0] + u[1] * g[1] + u[2] * g[2]);
          if (ang < 0.004 || s < 1e-6) aiming = null; else turn(ax.map(x => x / s), still ? ang : ang * 0.14);
        }
      } else if (spin && !dragging) turn([0, 1, 0], 0.0025);
      if (dirty) { draw(); dirty = false; }
      raf = requestAnimationFrame(tick);
    };

    // ── Input ──
    let dragging = false, moved = 0, last = null;
    const at = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    // The frontmost faction under the pointer (drawn is sorted back to front)
    const hit = pt => { let best = null; for (const d of drawn) if (Math.hypot(d.p.x - pt.x, d.p.y - pt.y) <= (d.r || 9) + 6) best = d; return best?.nd.key || null; };
    canvas.addEventListener('pointerdown', e => { dragging = true; moved = 0; last = at(e); canvas.setPointerCapture?.(e.pointerId); spin = false; });
    canvas.addEventListener('pointermove', e => {
      const pt = at(e);
      if (dragging && last) {
        const dx = pt.x - last.x, dy = pt.y - last.y; moved += Math.abs(dx) + Math.abs(dy); last = pt;
        if (moved > 3) { aiming = null; turn([0, 1, 0], dx * 0.01); turn([1, 0, 0], dy * 0.01); }
      } else {
        const h = hit(pt); if (h !== hover) { hover = h; canvas.style.cursor = h ? 'pointer' : 'grab'; dirty = true; }
      }
    });
    const up = e => {
      if (!dragging) return; dragging = false;
      if (moved <= 5) { const k = hit(at(e)); if (k) src.onPick(k); }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', () => { dragging = false; });
    canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; dirty = true; } });
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    resize(); layout();
    if (src.focus()) aiming = src.focus();
    raf = requestAnimationFrame(tick);

    return {
      focus(key) { aiming = key; spin = false; dirty = true; },
      relayout() { layout(); },
      stop() { alive = false; cancelAnimationFrame(raf); ro?.disconnect(); },
    };
  },
};
if (typeof module !== 'undefined') module.exports = SettingWizardWeb;
