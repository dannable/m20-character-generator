// At the table (STORIES-PLAN-2026-12-10, phase 3): the session screen's
// Chapter section. The chapter's scenes in order, the one being played, and
// what can come next: a decision point's branches, by their labels. Playing a
// scene marks it played, puts a scene marker in the notes and brings its
// place, NPCs and threads into play. The scenes' players' text can write the
// recap. Extends SessionUI (session-ui.js); depends on globals from app.js
// ($, $$, escHtml, toast, App) and on Stories (stories-ui.js).
Object.assign(SessionUI, {
  async _loadStory() {
    this._story = null; this._storySel = null;
    if (!this._data.session.chapter) return;
    try { this._story = await this._api('GET', `/api/chronicles/${this._c.id}/stories`); } catch { /* the section just stays away */ }
  },
  _storyChapter() {
    const id = this._data.session.chapter?.id;
    if (!this._story || !id) return null;
    for (const s of this._story.stories) { const ch = s.chapters.find(c => c.id === id); if (ch) return { ch, story: s }; }
    return null;
  },
  // Scenes in the order they happen: by time, then the ones with none, as sorted
  _storyOrder(ch) {
    const key = sc => sc.at_date ? `${sc.at_date.startsWith('-') ? '0' : '1'}${sc.at_date.replace(/^-/, '').padStart(8, '0')} ${sc.at_time || '00:00'}` : '';
    const dated = ch.scenes.filter(sc => sc.at_date).sort((a, b) => key(a).localeCompare(key(b)) || a.sort - b.sort);
    return [...dated, ...ch.scenes.filter(sc => !sc.at_date)];
  },
  // What can follow a scene: its links, else the next unplayed scene in order
  _storyNext(ch, sc) {
    const out = ch.links.filter(l => l.from === sc.id).map(l => ({ link: l, sc: ch.scenes.find(x => x.id === l.to) })).filter(x => x.sc);
    if (out.length) return out;
    const order = this._storyOrder(ch), i = order.findIndex(x => x.id === sc.id);
    const next = order.slice(i + 1).find(x => x.status !== 'played' && x.status !== 'skipped');
    return next ? [{ link: null, sc: next }] : [];
  },
  // The scenes played in this session
  _storyPlayedHere() {
    const f = this._storyChapter(); if (!this._story) return [];
    const all = this._story.stories.flatMap(s => s.chapters).flatMap(c => c.scenes).filter(sc => sc.session_id === this._sid && sc.status === 'played');
    return f ? [...this._storyOrder(f.ch).filter(sc => all.includes(sc)), ...all.filter(sc => sc.chapter_id !== f.ch.id)] : all;
  },
  _storyRecapText(existing = '') {
    return this._storyPlayedHere().filter(sc => !existing.includes(sc.title))
      .map(sc => sc.public_text ? `${sc.title}: ${NoteLinks.plain(sc.public_text)}` : sc.title).join('\n\n');
  },

  _storyHTML() {
    const f = this._storyChapter(); if (!f) return '';
    const { ch, story } = f, s = this._data.session, ended = s.status === 'ended';
    const order = this._storyOrder(ch), now = ch.scenes.find(sc => sc.id === s.scene_id) || null;
    const sel = ch.scenes.find(sc => sc.id === this._storySel) || now || order.find(sc => sc.status !== 'played' && sc.status !== 'skipped') || order[0];
    const K = Stories.KIND_ICON;
    const track = order.map(sc => `<li><button type="button" class="session-track-item scene-${sc.kind} track-${sc.status}${sc === now ? ' is-now' : ''}${sc === sel ? ' is-sel' : ''}"
        data-track="${sc.id}" aria-pressed="${sc === sel}" aria-label="${escHtml(`${sc.title}, ${Stories.STATUS[sc.status]}${sc === now ? ', now playing' : ''}`)}">
        <span aria-hidden="true">${K[sc.kind]}</span> <span class="session-track-t">${escHtml(sc.title)}</span>
        ${sc.at_time || sc.at_date ? `<span class="session-track-when">${escHtml(sc.at_time || Wiki.dateText(sc.at_date, { short: true }))}</span>` : ''}</button></li>`).join('');
    return `<section class="session-story" aria-labelledby="session-story-h">
      <div class="session-inplay-head">
        <h3 class="session-inplay-h" id="session-story-h">${escHtml(ch.title)} <span class="form-hint">${escHtml(story.title)}</span></h3>
        <button class="btn-ghost btn-sm" id="session-story-outline">Open the outline</button>
      </div>
      ${order.length ? `<ol class="session-track" aria-label="The chapter’s scenes">${track}</ol>${sel ? this._storySceneHTML(ch, sel, now, ended) : ''}`
        : '<p class="setting-hint">This chapter has no scenes yet. Sketch them in the outline, or just play: scene markers in the notes still work.</p>'}
    </section>`;
  },
  _storySceneHTML(ch, sc, now, ended) {
    const isNow = sc === now;
    const next = isNow ? this._storyNext(ch, sc) : [];
    // Reached from the scene now playing by one of its links?
    const via = now && !isNow ? ch.links.find(l => l.from === now.id && l.to === sc.id) : null;
    const when = Stories._when(sc);
    return `<div class="session-scene${isNow ? ' is-now' : ''}" id="session-scene">
      <div class="session-scene-head">
        <span class="form-hint">${isNow ? 'Now playing' : sc.status === 'played' ? 'Played' : Stories.KIND[sc.kind]}</span>
        <h4>${escHtml(sc.title)}</h4>${when ? `<span class="scene-when">${escHtml(when)}</span>` : ''}</div>
      <div class="scene-meta">${sc.place ? `<span>📍 ${escHtml(sc.place)}</span>` : ''}
        ${sc.cast.length ? `<span>NPCs: ${sc.cast.map(k => escHtml(k.name || '?')).join(', ')}</span>` : ''}
        ${sc.threads.length ? `<span>Threads: ${sc.threads.map(t => escHtml(t.name || '?')).join(', ')}</span>` : ''}
        ${sc.setting && sc.setting !== this._data.setting_id ? `<span>in ${escHtml(sc.setting_name)}</span>` : ''}</div>
      ${sc.public_text ? `<p class="scene-text"><span class="form-hint">Players learn:</span> ${NoteLinks.html(sc.public_text, this._c.id, { world: this._story?.chronicle?.world_id })}</p>` : ''}
      ${sc.notes ? `<details class="story-notes"${isNow ? ' open' : ''}><summary>Storyteller notes</summary><p>${NoteLinks.html(sc.notes, this._c.id, { world: this._story?.chronicle?.world_id })}</p></details>` : ''}
      ${ended ? '' : isNow ? (next.length ? `<div class="session-next" role="group" aria-label="What next?"><span class="form-hint">${sc.kind === 'decision' ? 'What do they choose?' : 'Next:'}</span>
          ${next.map(x => `<button class="btn-secondary btn-sm" data-play="${x.sc.id}"${x.link ? ` data-link="${x.link.id}"` : ''}>${x.link?.label ? `${escHtml(x.link.label)} → ` : ''}${escHtml(x.sc.title)}</button>`).join('')}</div>`
          : '<p class="form-hint">Nothing follows this scene in the outline.</p>')
        : `<div class="session-next"><button class="btn-primary btn-sm" data-play="${sc.id}"${via ? ` data-link="${via.id}"` : ''}>${sc.status === 'played' ? 'Play it again now' : 'Play this scene'}</button></div>`}
    </div>`;
  },
  _wireStory() {
    const redraw = () => { const el = $('.session-story'); if (el) { el.outerHTML = this._storyHTML(); this._wireStory(); } };
    $('#session-story-outline')?.addEventListener('click', () => { this._live?.close(); Stories.openChapter(this._c.id, this._data.session.chapter.id); });
    $$('[data-track]').forEach(b => b.addEventListener('click', () => {
      this._storySel = +b.dataset.track; redraw();
      $(`[data-track="${this._storySel}"]`)?.focus();
    }));
    $$('[data-play]').forEach(b => b.addEventListener('click', () => this._storyPlay(+b.dataset.play, b.dataset.link ? +b.dataset.link : null)));
  },
  async _storyPlay(sceneId, linkId) {
    try {
      const r = await this._api('POST', `${this._base()}/${this._sid}/play`, { scene_id: sceneId, link_id: linkId });
      this._story = { ...this._story, ...r.stories, role: 'st' };
      this._data.session = { ...this._data.session, ...r.session };
      this._data.notes = r.notes; this._data.nodes = r.nodes;
      this._storySel = null;
      // Redraw what changed, keeping the live log and the roll panel
      const story = $('.session-story'); if (story) { story.outerHTML = this._storyHTML(); this._wireStory(); }
      const inplay = $('.session-inplay'); if (inplay) { inplay.outerHTML = this._inPlayHTML(); this._wireInPlay(); }
      const notes = $('#session-notes');
      if (notes) { notes.innerHTML = this._data.notes.map(n => this._noteHTML(n)).join(''); $$('#session-notes .session-note').forEach(el => this._wireNote(el)); }
      const start = $('#session-ingame-start'); if (start && !start.value) start.value = this._data.session.ingame_start || '';
      const title = this._story.stories.flatMap(s => s.chapters).flatMap(c => c.scenes).find(sc => sc.id === sceneId)?.title || 'The scene';
      toast(`${title}: now playing.${r.in_play ? ` ${r.in_play} brought into play.` : ''}${r.elsewhere ? ' Its place and NPCs are in another setting, so they were not brought in.' : ''}`);
      $('#session-scene h4')?.setAttribute('tabindex', '-1'); $('#session-scene h4')?.focus({ preventScroll: true });
    } catch (err) { toast(err.message, 'error'); }
  },
  // The recap's "From the scenes played" button
  _wireStoryRecap() {
    $('#session-recap-scenes')?.addEventListener('click', () => {
      const box = $('#session-recap'), add = this._storyRecapText(box.value);
      if (!add) return toast(this._storyPlayedHere().length ? 'The recap already names every scene played.' : 'No scenes have been played in this session yet.');
      box.value = box.value.trim() ? `${box.value.trim()}\n\n${add}` : add;
      box.dispatchEvent(new Event('input'));
      box.focus();
    });
  },
});
