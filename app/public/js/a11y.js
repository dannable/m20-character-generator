// Keyboard and screen-reader support for the hand-built controls: dot ratings,
// the health and willpower tracks, the Quintessence/Paradox steppers and the
// creator's step list.
//
// Additive by design: nothing here renders anything. A MutationObserver watches
// the page, and whenever controls appear or change it adds roles, labels and
// tab stops to them. Keys are turned into clicks on the existing elements, so
// every rule (points, caps, minimums, saving) stays in the click handlers.
//
//   Dot group (editable)  role=slider, one tab stop, Arrow keys / Home / End
//   Dot group (read-only) role=img, "Strength 3 of 5", no tab stop
//   Willpower spent       role=slider over the spent boxes
//   Health box            role=button, "Hurt, −1, bashing"; Enter/Space
//   Damage type buttons   aria-pressed
//   Creator steps         role=button, aria-current="step", "incomplete" for screen readers
'use strict';

const A11y = {
  GROUPS: '.dots, .sheet-resonance-dots, .resonance-dots-wrap, .g-sphere-dots',
  // Dots carry one of these when a click handler reads them
  CLICKABLE_DOT: '[data-val], [data-res-dot], [data-v]',
  _labels: new WeakMap(),
  _observer: null,
  _queued: false,

  init() {
    if (this._observer || !document.body) return;
    this._observer = new MutationObserver(() => this._queue());
    this._observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', e => this._onKey(e));
    this.scan();
  },

  // ── Upgrade pass ─────────────────────────────────────────────────────────────
  // At most once per frame: hover previews and live counters toggle classes often
  _queue() {
    if (this._queued) return;
    this._queued = true;
    const run = () => { if (this._queued) { this._queued = false; this.scan(); } };
    requestAnimationFrame(run);
    setTimeout(run, 100); // rAF does not fire in background tabs
  },

  scan(root = document) {
    root.querySelectorAll(this.GROUPS).forEach(g => this._dotGroup(g));
    root.querySelectorAll('.wp-track-grid').forEach(g => this._willpower(g));
    root.querySelectorAll('.health-track').forEach(t => this._health(t));
    root.querySelectorAll('.health-dmg-selector').forEach(s => this._dmgSelector(s));
    root.querySelectorAll('.qp-wheel-box').forEach(b => this._wheel(b));
    root.querySelectorAll('#step-list .step-item').forEach(li => this._step(li));
  },

  _set(el, name, value) {
    if (value === null || value === undefined) { if (el.hasAttribute(name)) el.removeAttribute(name); }
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
  },

  _dotGroup(g) {
    if (g.closest('.wp-track-grid')) return;
    const dots = this._items(g);
    if (!dots.length) return;
    const max = dots.length;
    const now = dots.filter(d => d.classList.contains('filled')).length;
    // Rendered with its own role (the setting editor's dots): only name it
    if (g.hasAttribute('role') && !g.dataset.a11y) {
      if (!g.hasAttribute('aria-label')) this._set(g, 'aria-label', this._labelFor(g));
      return;
    }
    const label = this._labelFor(g);
    const editable = !g.classList.contains('readonly')
      && dots.some(d => d.matches(this.CLICKABLE_DOT))
      && !dots.some(d => d.classList.contains('readonly'));
    if (editable) {
      this._set(g, 'data-a11y', 'slider');
      this._set(g, 'role', 'slider');
      this._set(g, 'tabindex', '0');
      this._set(g, 'aria-label', label);
      this._set(g, 'aria-valuemin', '0');
      this._set(g, 'aria-valuemax', max);
      this._set(g, 'aria-valuenow', now);
      this._set(g, 'aria-valuetext', `${now} of ${max}`);
    } else {
      this._set(g, 'data-a11y', 'img');
      this._set(g, 'role', 'img');
      this._set(g, 'tabindex', null);
      this._set(g, 'aria-label', `${label} ${now} of ${max}`);
      ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'].forEach(a => this._set(g, a, null));
    }
  },

  // Permanent Willpower is shown read-only beside the spent boxes, which work
  // like a dot track (click the last spent box to un-spend it).
  _willpower(g) {
    const boxes = [...g.querySelectorAll('.wp-spent-box')];
    if (!boxes.length) return;
    const rating = g.querySelectorAll('.dot.filled').length;
    const spent = boxes.filter(b => b.classList.contains('spent')).length;
    g.querySelectorAll('.dot').forEach(d => this._set(d, 'aria-hidden', 'true'));
    if (boxes.some(b => b.classList.contains('wp-readonly'))) {
      this._set(g, 'data-a11y', 'img');
      this._set(g, 'role', 'img');
      this._set(g, 'tabindex', null);
      this._set(g, 'aria-label', `Willpower ${rating}, ${spent} spent`);
      return;
    }
    this._set(g, 'data-a11y', 'slider');
    this._set(g, 'role', 'slider');
    this._set(g, 'tabindex', '0');
    this._set(g, 'aria-label', `Willpower spent (rating ${rating})`);
    this._set(g, 'aria-valuemin', '0');
    this._set(g, 'aria-valuemax', rating);
    this._set(g, 'aria-valuenow', spent);
    this._set(g, 'aria-valuetext', `${spent} of ${rating} spent`);
  },

  _health(track) {
    const editable = !!track.closest('.sheet-health-section')?.querySelector('.health-dmg-selector');
    this._set(track, 'role', 'group');
    this._set(track, 'aria-label', 'Health');
    track.querySelectorAll('.health-row').forEach(row => {
      const box = row.querySelector('.health-box');
      if (!box) return;
      const name = row.querySelector('.health-level-name')?.textContent.trim() || 'Health level';
      const pen = row.querySelector('.health-penalty')?.textContent.trim();
      const state = (box.className.match(/\bdmg-(\w+)/) || [])[1] || 'empty';
      this._set(box, 'aria-label', `${name}${pen ? ', ' + pen : ''}, ${state}`);
      this._set(box, 'role', editable ? 'button' : 'img');
      this._set(box, 'tabindex', editable ? '0' : null);
      if (editable) this._set(box, 'data-a11y', 'button');
    });
  },

  _dmgSelector(sel) {
    this._set(sel, 'role', 'group');
    this._set(sel, 'aria-label', 'Damage type');
    sel.querySelectorAll('.dmg-type-btn').forEach(b => {
      this._set(b, 'type', 'button');
      this._set(b, 'aria-pressed', b.classList.contains('active') ? 'true' : 'false');
    });
  },

  _wheel(box) {
    const names = { 'btn-q-minus': 'Decrease Quintessence', 'btn-q-plus': 'Increase Quintessence',
      'btn-p-minus': 'Decrease Paradox', 'btn-p-plus': 'Increase Paradox', 'inp-q': 'Quintessence', 'inp-p': 'Paradox' };
    for (const [id, label] of Object.entries(names)) {
      const el = box.querySelector('#' + id);
      if (el) this._set(el, 'aria-label', label);
    }
    box.querySelectorAll('.qp-btn').forEach(b => this._set(b, 'type', 'button'));
    const svg = box.querySelector('.wheel-svg');
    if (svg) {
      const q = svg.querySelectorAll('.wheel-dot.filled').length;
      const p = svg.querySelectorAll('.wheel-dot.paradox').length;
      const total = svg.querySelectorAll('.wheel-dot').length;
      this._set(svg, 'role', 'img');
      this._set(svg, 'aria-label', `Quintessence ${q}, Paradox ${p}, on a wheel of ${total}`);
    }
  },

  _step(li) {
    this._set(li, 'data-a11y', 'button');
    this._set(li, 'role', 'button');
    this._set(li, 'tabindex', '0');
    this._set(li, 'aria-current', li.classList.contains('active') ? 'step' : null);
    let sr = li.querySelector(':scope > .sr-only[data-a11y-state]');
    const text = li.classList.contains('step-incomplete') ? ' (incomplete)' : '';
    if (!sr && !text) return;
    if (!sr) {
      sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.dataset.a11yState = '';
      sr.dataset.noGlitch = ''; // the Nephandi skin must not scale hidden text
      li.appendChild(sr);
    }
    if (sr.textContent !== text) sr.textContent = text;
  },

  // ── Names for dot groups ─────────────────────────────────────────────────────
  _labelFor(g) {
    if (g.dataset.a11yLabel) return g.dataset.a11yLabel;
    // Resonance rows are named by their (editable) description
    const res = g.closest('.resonance-item, .sheet-resonance-item, .fe-res-row');
    if (res) {
      const inp = res.querySelector('input[type="text"]');
      const name = inp ? inp.value.trim() : (res.querySelector('.sheet-resonance-name')?.textContent.trim() || '');
      const idx = parseInt(res.dataset.resIdx, 10);
      return name && name !== '—' ? `Resonance: ${name}` : `Resonance${isNaN(idx) ? '' : ' ' + (idx + 1)}`;
    }
    if (this._labels.has(g)) return this._labels.get(g);
    // Cards and rows with a dedicated name element
    const named = g.closest('.sphere-card, .g-sphere-row, .gcr-sphere-row')
      ?.querySelector('.sphere-name, .g-sphere-name, .gcr-sphere-name');
    let label = named ? this._firstText(named) : '';
    // The nearest text before the dots, walking out a few levels: the row's label
    for (let node = g, depth = 0; node && depth < 4 && !label; node = node.parentElement, depth++) {
      for (let sib = node.previousElementSibling; sib && !label; sib = sib.previousElementSibling) {
        label = this._firstText(sib);
      }
    }
    label = label || g.getAttribute('title') || 'Rating';
    this._labels.set(g, label);
    return label;
  },

  _firstText(el) {
    if (el.matches('input, select, textarea, button, datalist, script, style, .sr-only, [aria-hidden="true"]')) return '';
    const skip = 'button, select, option, datalist, .info-tip, .sr-only, .fb-cost-hint, [aria-hidden="true"], .dots';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent.replace(/\s+/g, ' ').trim();
      if (!t || n.parentElement.closest(skip)) continue;
      // Drop decoration such as the affinity star, and a trailing colon
      const clean = t.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[:\s]+$/, '');
      if (clean) return clean.slice(0, 60);
    }
    return '';
  },

  // ── Keys ─────────────────────────────────────────────────────────────────────
  _onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target;
    if (!(el instanceof Element)) return;
    const kind = el.dataset.a11y;
    if (kind === 'button' && (e.key === 'Enter' || e.key === ' ')) {
      // The wizard's step items have their own key handler
      if (el.closest('.wizard-step-list')) return;
      e.preventDefault();
      el.click();
      return;
    }
    if (kind !== 'slider') return;
    const items = this._items(el);
    const cur = items.filter(i => this._filled(i)).length;
    const max = el.classList.contains('wp-track-grid')
      ? items.filter(i => !i.classList.contains('wp-inactive')).length : items.length;
    let target;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp':   target = cur + 1; break;
      case 'ArrowLeft':  case 'ArrowDown': target = cur - 1; break;
      case 'Home': target = 0; break;
      case 'End':  target = max; break;
      default: return;
    }
    e.preventDefault();
    target = Math.max(0, Math.min(max, target));
    if (target !== cur) this._setValue(el, target);
  },

  _items(g) {
    return g.classList.contains('wp-track-grid')
      ? [...g.querySelectorAll('.wp-spent-box')]
      : [...g.children].filter(d => d.classList.contains('dot') || d.classList.contains('g-dot'));
  },
  _filled(i) { return i.classList.contains(i.classList.contains('wp-spent-box') ? 'spent' : 'filled'); },

  // Every dot handler follows the same rule: clicking dot N sets the value to N,
  // and clicking the top filled dot steps down by one. Going to 0 from above 1
  // therefore takes two clicks on the first dot. Handlers may re-render the
  // whole section, so the group is looked up again (by position) after each click.
  _setValue(g, target) {
    const all = () => [...document.querySelectorAll('[data-a11y="slider"]')];
    const pos = all().indexOf(g);
    const clickTo = grp => {
      const items = this._items(grp);
      const cur = items.filter(i => this._filled(i)).length;
      if (target === cur) return false;
      const idx = target > 0 ? target - 1 : 0;
      items[idx]?.click();
      return true;
    };
    const current = () => {
      if (g.isConnected) return g;
      this.scan();
      return all()[pos] || null;
    };
    clickTo(g);
    if (target === 0) {
      const again = current();
      if (again) clickTo(again);
    }
    const refocus = () => {
      this.scan();
      const now = current();
      if (now && (!document.activeElement || document.activeElement === document.body)) now.focus();
    };
    refocus();
    setTimeout(refocus, 60); // handlers that re-render after an await
  },
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => A11y.init());
else A11y.init();
