// The Web map as a PNG image or a PDF (WEB-PLAN-2026-12-04.md, step 7c).
// Everything happens in the browser: the map's SVG is copied with its
// colours, line styles and fonts written onto each element (the copy can't
// use the page's stylesheet), portraits and fonts are embedded as data, and a
// title and key are added. A PNG is drawn on a canvas and downloaded; a PDF is
// printed from a hidden frame, where the browser offers "Save as PDF".
// Filters, search and Focus dimming are kept, so the image shows what the map
// shows. Depends on SettingUI (setting-web-ui.js) and WebModel.
Object.assign(SettingUI, {
  // Style properties copied onto each element of the copy
  _WEB_EXPORT_PROPS: ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'stroke-linecap',
    'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-decoration'],
  // Classes that only mean something on screen (selection, hover, drag targets)
  _WEB_EXPORT_TRANSIENT: ['is-sel', 'is-target', 'is-match'],

  _webExportDialog() {
    const area = this._webExportArea || 'all';
    App.showModal('Save the map', `<div class="web-export-form">
        <fieldset class="web-export-set"><legend class="form-label">As</legend>
          <label class="web-check"><input type="radio" name="wx-format" id="wx-png" value="png" checked> PNG image</label>
          <label class="web-check"><input type="radio" name="wx-format" id="wx-pdf" value="pdf"> PDF (print, then "Save as PDF")</label>
        </fieldset>
        <fieldset class="web-export-set"><legend class="form-label">What</legend>
          <label class="web-check"><input type="radio" name="wx-area" id="wx-all" value="all"${area === 'all' ? ' checked' : ''}> The whole map</label>
          <label class="web-check"><input type="radio" name="wx-area" id="wx-view" value="view"${area === 'view' ? ' checked' : ''}> What's on screen now</label>
        </fieldset>
        <fieldset class="web-export-set"><legend class="form-label">Colours</legend>
          <label class="web-check"><input type="radio" name="wx-theme" id="wx-screen" value="screen" checked> As on screen</label>
          <label class="web-check"><input type="radio" name="wx-theme" id="wx-light" value="light"> Parchment, for printing</label>
        </fieldset>
        <label class="web-check"><input type="checkbox" id="wx-key" checked> Add the city's name and a key</label>
        <p class="settings-hint">Filters, search and Focus are kept: the image shows what the map shows.${this._webRO ? '' : ' Storyteller-only links are included if they are on the map; hide them under Filters first if the image is for players.'}</p>
        <p class="transfer-who" id="wx-msg" aria-live="polite"></p>
      </div>`, null, 'Save', 'btn-primary');
    // PDF is usually printed: suggest parchment until the colours are chosen by hand
    let themeTouched = false;
    $$('[name="wx-theme"]').forEach(r => r.addEventListener('change', () => { themeTouched = true; }));
    $$('[name="wx-format"]').forEach(r => r.addEventListener('change', () => {
      if (!themeTouched) $(r.value === 'pdf' ? '#wx-light' : '#wx-screen').checked = true;
    }));
    const btn = $('#modal-confirm');
    btn.onclick = async () => {
      const opt = {
        format: $('[name="wx-format"]:checked').value, area: $('[name="wx-area"]:checked').value,
        light: $('#wx-light').checked, key: $('#wx-key').checked,
      };
      this._webExportArea = opt.area;
      btn.disabled = true; $('#wx-msg').textContent = 'Drawing the map…'; $('#wx-msg').className = 'transfer-who';
      try {
        const out = await this._webExportSVG(opt);
        if (opt.format === 'pdf') await this._webPrintSVG(out);
        else await this._webSavePNG(out);
        App.closeModal();
        toast(opt.format === 'pdf' ? 'Choose "Save as PDF" in the print dialog' : 'Map saved', 'success');
      } catch (err) {
        $('#wx-msg').textContent = err.message || 'The map could not be drawn.'; $('#wx-msg').className = 'transfer-who transfer-who-bad';
        btn.disabled = false;
      }
    };
  },

  _webExportName(ext) {
    const s = (this._d?.setting?.name || 'setting').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-') || 'setting';
    return `${s}-web.${ext}`;
  },

  // ── The copy ─────────────────────────────────────────────────────────────
  // → { svg (string), w, h, bg }
  async _webExportSVG({ area = 'all', light = false, key = true } = {}) {
    const W = this._web, svg = $('#web-svg'), vp = $('#web-vp');
    if (!svg || !vp || !this._webG?.nodes.length) throw new Error('There is nothing on the map to save.');
    const NS = 'http://www.w3.org/2000/svg';
    const root = document.documentElement, oldTheme = root.getAttribute('data-theme');
    // An inner map's border goes in too (on the city map there is none)
    const groups = [...(W.scope ? ['#web-frame'] : []), '#web-edges', '#web-labels', '#web-nodes'].map(s => $(s)).filter(Boolean);
    // Drop on-screen-only states for the moment of copying (no repaint happens in between)
    const stripped = [];
    for (const g of groups) for (const el of g.querySelectorAll(this._WEB_EXPORT_TRANSIENT.map(c => '.' + c).join(','))) {
      const had = this._WEB_EXPORT_TRANSIENT.filter(c => el.classList.contains(c));
      el.classList.remove(...had); stripped.push([el, had]);
    }
    if (light) root.setAttribute('data-theme', 'light');
    svg.classList.add('is-exporting');   // no hover or focus outlines (style.css)
    let parts, defs, colours, bounds, keyItems = [];
    try {
      const css = getComputedStyle(root), body = getComputedStyle(document.body);
      const v = n => css.getPropertyValue(n).trim();
      colours = {
        bg: v('--bg-base') || body.backgroundColor || '#111', panel: v('--bg-deep') || v('--bg-raised') || '#1a1a1a',
        text: v('--text-bright') || v('--text-mid') || '#eee', dim: v('--text-dim') || '#999', gold: v('--gold-mid') || '#c9a84c',
        border: v('--border') || '#444', heading: v('--font-heading') || 'Cinzel, serif', body: v('--font-body') || 'Crimson Text, serif',
      };
      if (!/^(#|rgb|hsl)/.test(colours.bg)) colours.bg = body.backgroundColor;
      if (key) {
        const seen = new Map();
        for (const e of this._webG.edges) {
          const k = e.src === 'link' ? e.cat : e.src;
          if (!WebModel.CATS[k]) continue;
          const el = document.querySelector(`#web-edges [data-edge="${CSS.escape(e.key)}"] .web-edge-line`); if (!el) continue;
          const prev = seen.get(k);
          if (prev && !(prev.hidden && !e.hidden)) continue;   // prefer a link that isn't Storyteller-only
          const st = getComputedStyle(el);
          seen.set(k, { c: k, label: WebModel.CATS[k], col: st.stroke, dash: k === 'structure' ? '2 4' : (e.hidden ? '' : (st.strokeDasharray !== 'none' ? st.strokeDasharray : '')), hidden: e.hidden });
        }
        keyItems = [...seen.values()];
        if (this._webG.edges.some(e => e.hidden)) keyItems.push({ c: 'hidden', label: 'Storyteller only', col: '', dash: '7 5' });
      }
      parts = groups.map(g => this._webExportCopy(g));
      defs = this._webExportCopy(svg.querySelector('defs'));
      // Bounds in map coordinates
      if (area === 'view') {
        const r = svg.getBoundingClientRect();
        bounds = { x: -W.tx / W.scale, y: -W.ty / W.scale, w: r.width / W.scale, h: r.height / W.scale };
      } else {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const g of groups) {
          for (const el of g.children) {
            if (getComputedStyle(el).display === 'none') continue;
            let b; try { b = el.getBBox(); } catch { continue; }
            if (!b.width && !b.height) continue;
            const m = el.transform?.baseVal?.consolidate?.()?.matrix;
            const ox = m ? m.e : 0, oy = m ? m.f : 0;
            x0 = Math.min(x0, b.x + ox); y0 = Math.min(y0, b.y + oy); x1 = Math.max(x1, b.x + b.width + ox); y1 = Math.max(y1, b.y + b.height + oy);
          }
        }
        if (!isFinite(x0)) throw new Error('There is nothing on the map to save.');
        const pad = 40;
        bounds = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
      }
    } finally {
      for (const [el, had] of stripped) el.classList.add(...had);
      svg.classList.remove('is-exporting');
      if (light) { if (oldTheme == null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', oldTheme); }
    }

    // Title band and key
    const s = this._d.setting || {}, TOP = key ? 74 : 0;
    const KEY_ROW = 22, perRow = Math.max(1, Math.floor(Math.max(bounds.w, 600) / 190));
    const BOTTOM = key && keyItems.length ? 24 + Math.ceil(keyItems.length / perRow) * KEY_ROW : 0;
    const w = Math.max(Math.round(bounds.w), key ? 600 : 1), h = Math.round(bounds.h) + TOP + BOTTOM;
    const ox = (w - bounds.w) / 2;   // centre a narrow map under a wider title
    const year = s.year ? String(s.year) : '';
    const today = this._d.calendar?.now && this._date ? this._date(this._d.calendar.now) : '';
    const where = W.scope ? `Inside ${this._webNodeName(W.scope)}` : '';
    const subtitle = [where, year && !today ? year : '', today, this._opts?.who ? `as ${this._opts.who} knows it` : ''].filter(Boolean).join(' · ');
    const esc = t => escHtml(String(t ?? ''));
    let head = '', foot = '';
    if (key) {
      head = `<g>
        <text x="24" y="38" style="fill:${colours.gold};font-family:${esc(colours.heading)};font-size:24px;font-weight:700;letter-spacing:.06em">${esc(s.name || 'The Web')}</text>
        ${subtitle ? `<text x="24" y="60" style="fill:${colours.dim};font-family:${esc(colours.body)};font-size:14px;font-style:italic">${esc(subtitle)}</text>` : ''}
        <line x1="24" y1="${TOP - 6}" x2="${w - 24}" y2="${TOP - 6}" style="stroke:${colours.border};stroke-width:1"/>
      </g>`;
      if (keyItems.length) {
        const y0 = TOP + bounds.h + 12;
        foot = `<g><line x1="24" y1="${y0 - 4}" x2="${w - 24}" y2="${y0 - 4}" style="stroke:${colours.border};stroke-width:1"/>
          ${keyItems.map((k, i) => {
            const col = k.col || colours.dim, d = k.dash;
            const x = 24 + (i % perRow) * 190, y = y0 + 14 + Math.floor(i / perRow) * KEY_ROW;
            return `<line x1="${x}" y1="${y}" x2="${x + 30}" y2="${y}" style="stroke:${col};stroke-width:2.4;stroke-linecap:round${d ? `;stroke-dasharray:${d}` : ''}"/>
              <text x="${x + 38}" y="${y}" dy="0.35em" style="fill:${colours.dim};font-family:${esc(colours.body)};font-size:13px">${esc(k.label)}</text>`;
          }).join('')}</g>`;
      }
    }

    const ser = new XMLSerializer();
    const inner = parts.map(p => ser.serializeToString(p)).join('');
    let out = `<svg xmlns="${NS}" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect x="0" y="0" width="${w}" height="${h}" style="fill:${colours.bg}"/>
      ${ser.serializeToString(defs)}
      ${head}
      <svg x="${ox}" y="${TOP}" width="${bounds.w}" height="${bounds.h}" viewBox="${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}" overflow="hidden">${inner}</svg>
      ${foot}
    </svg>`;
    // Portraits: the image can't fetch them itself, so embed them
    out = await this._webExportEmbedImages(out);
    return { svg: out, w, h, bg: colours.bg };
  },

  // A copy of an element and its children, with the computed styles written on
  _webExportCopy(src) {
    const copy = src.cloneNode(true);
    const a = [src, ...src.querySelectorAll('*')], b = [copy, ...copy.querySelectorAll('*')];
    const drop = [];
    for (let i = 0; i < a.length; i++) {
      const el = a[i], c = b[i];
      if (el.tagName === 'title') { drop.push(c); continue; }
      const cls = el.getAttribute?.('class') || '';
      if (/\bweb-edge-hit\b/.test(cls)) { drop.push(c); continue; }
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') { drop.push(c); continue; }
      if (el.namespaceURI !== 'http://www.w3.org/2000/svg') continue;
      const style = this._WEB_EXPORT_PROPS.map(p => {
        const val = st.getPropertyValue(p);
        return val && val !== 'normal' && !(p === 'text-decoration' && /^none/.test(val)) ? `${p}:${val}` : '';
      }).filter(Boolean).join(';');
      if (style) c.setAttribute('style', style);
      for (const att of ['class', 'tabindex', 'role', 'aria-label', 'data-node', 'data-edge', 'data-fit', 'data-wrap', 'data-full', 'data-h', 'data-custom', 'data-w', 'data-ghost']) c.removeAttribute(att);
    }
    for (const c of drop) c.remove();
    return copy;
  },

  async _webExportEmbedImages(svg) {
    const hrefs = [...new Set([...svg.matchAll(/<image[^>]*\shref="([^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('data:')))];
    for (const u of hrefs) {
      const url = u.replace(/&amp;/g, '&');
      try {
        const r = await fetch(url); if (!r.ok) throw 0;
        const data = await this._webBlobToDataURL(await r.blob());
        svg = svg.split(`href="${u}"`).join(`href="${data}"`);
      } catch { svg = svg.split(`href="${u}"`).join('href=""'); }
    }
    return svg;
  },
  _webBlobToDataURL(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
  },

  // The site's fonts as @font-face rules with the font files inlined (latin
  // only), so the image is drawn in Cinzel and Crimson Text. Cached; if the
  // fonts can't be fetched the image falls back to the system serif.
  async _webExportFontCSS() {
    if (this._webFontCSS != null) return this._webFontCSS;
    let css = '';
    try {
      const link = [...document.querySelectorAll('link[rel="stylesheet"]')].find(l => /fonts\.googleapis\.com/.test(l.href));
      if (link) {
        const src = await (await fetch(link.href)).text();
        const blocks = src.split(/(?=\/\*\s*[\w-]+\s*\*\/)/).filter(b => /^\/\*\s*latin\s*\*\//.test(b));
        for (const b of blocks) {
          const m = b.match(/url\((https:[^)]+)\)/); if (!m) continue;
          const data = await this._webBlobToDataURL(await (await fetch(m[1])).blob());
          css += b.replace(/^\/\*[^*]*\*\//, '').replace(m[1], data);
        }
      }
    } catch { css = ''; }
    return (this._webFontCSS = css);
  },

  async _webSavePNG({ svg, w, h }) {
    const fonts = await this._webExportFontCSS();
    if (fonts) svg = svg.replace('>', `><style>${fonts}</style>`);
    // About twice the map's size, within what browsers will draw on one canvas
    const scale = Math.max(0.5, Math.min(2, 8000 / Math.max(w, h), Math.sqrt(32e6 / (w * h))));
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('The map could not be drawn.')); img.src = url; });
      const cv = document.createElement('canvas');
      cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      if (!blob) throw new Error('The image is too large for this browser. Try "What\'s on screen now".');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = this._webExportName('png');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } finally { URL.revokeObjectURL(url); }
  },

  // Prints from a hidden frame: the map as vector art, on a landscape page
  async _webPrintSVG({ svg, w, h, bg }) {
    $('#web-print-frame')?.remove();
    const fr = document.createElement('iframe');
    fr.id = 'web-print-frame'; fr.title = 'Map for printing'; fr.setAttribute('aria-hidden', 'true');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(fr);
    const fontLink = [...document.querySelectorAll('link[rel="stylesheet"]')].find(l => /fonts\.googleapis\.com/.test(l.href));
    const landscape = w >= h;
    const doc = fr.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(this._webExportName('pdf').replace(/\.pdf$/, ''))}</title>
      ${fontLink ? `<link rel="stylesheet" href="${escHtml(fontLink.href)}">` : ''}
      <style>@page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 8mm; }
        html, body { margin: 0; background: ${bg}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        svg { display: block; width: 100%; height: auto; max-height: 100vh; }</style></head>
      <body>${svg}</body></html>`);
    doc.close();
    try { await Promise.race([doc.fonts?.ready, new Promise(r => setTimeout(r, 3000))]); } catch {}
    fr.contentWindow.focus();
    fr.contentWindow.print();
    // Leave the frame until the next print; removing it at once can cancel the dialog
  },
});
