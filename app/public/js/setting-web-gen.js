// The Web, step 6e (WEB-PLAN-2026-12-04.md): random NPCs and places in the
// Web's ＋ Add panel. "Roll" fills the form from SettingGen (names for the
// setting's year and the heritage chosen, a role for the game line, a manner,
// a hook tied to the city's factions and places); everything stays editable
// and nothing is saved until Add. Roll again as often as you like.
// Depends on globals from app.js ($, escHtml, toast) and on SettingUI,
// SettingGen, SettingData and SettingWizard.
Object.assign(SettingUI, {
  _genHeritage() { try { return localStorage.getItem('m20.gen.heritage') || 'mixed'; } catch { return 'mixed'; } },
  _genYear() { return (this._d.calendar?.now || '').slice(0, 4) || this._d.setting?.year || ''; },
  _genBarHTML(k) {
    const h = this._genHeritage();
    return `<div class="web-gen-bar">
      <label class="web-gen-names">Names<select class="form-input" id="wa-heritage" aria-label="Where the names come from">
        <option value="mixed"${h === 'mixed' ? ' selected' : ''}>Any heritage</option>
        ${SettingGen.HERITAGES.map(x => `<option value="${x}"${h === x ? ' selected' : ''}>${escHtml(SettingGen.NAMES[x].label)}</option>`).join('')}
      </select></label>
      <button class="btn-secondary btn-sm" id="wa-roll" type="button">${k === 'cast' ? 'Roll a random NPC' : 'Roll a random place'}</button>
    </div>`;
  },
  _genTextHTML(k) {
    const [a, b] = k === 'cast' ? ['What players notice', 'Storyteller notes'] : ['Description', 'Storyteller notes'];
    return `<details class="web-gen-more" id="wa-more"><summary>${a} and notes</summary>
      <label class="setting-block">${a}<textarea class="form-input" id="wa-text1" rows="2" maxlength="2000"></textarea></label>
      <label class="setting-block">${b} <small class="setting-hint">Only you see these</small><textarea class="form-input" id="wa-text2" rows="2" maxlength="2000"></textarea></label>
    </details>`;
  },
  _genTextBody(k) {
    if (k !== 'cast' && k !== 'place') return {};
    const t1 = $('#wa-text1')?.value.trim() || '', t2 = $('#wa-text2')?.value.trim() || '', out = {};
    if (t1) out[k === 'cast' ? 'public_text' : 'description'] = t1;
    if (t2) out.notes = t2;
    return out;
  },
  async _genRoll() {
    const k = this._web.panel?.kind; if (k !== 'cast' && k !== 'place') return;
    const line = $('#wa-line')?.value || 'mortal', heritage = $('#wa-heritage')?.value || 'mixed', year = this._genYear();
    const factions = this._d.factions.filter(f => !f.archived);
    let r;
    if (k === 'cast') r = SettingGen.npc({ line, factions, places: this._d.places || [], year, heritage });
    else {
      let types = [];
      try { types = (await SettingData.loadTemplates()).place_types; } catch { /* mortal kinds only */ }
      r = SettingGen.place({ line, factions, types, skip: typeof SettingWizard !== 'undefined' ? SettingWizard.PLACE_SKIP : null, year, heritage });
    }
    if (this._web.panel?.kind !== k || !$('#wa-name')) return;   // the panel changed while the templates loaded
    $('#wa-name').value = r.name;
    if (k === 'cast') { $('#wa-role').value = r.role; $('#wa-faction').value = r.faction_id ? String(r.faction_id) : ''; $('#wa-text1').value = r.public_text; }
    else { $('#wa-sub').value = r.kind; $('#wa-holder').value = r.controller_id ? String(r.controller_id) : ''; $('#wa-text1').value = r.description; }
    $('#wa-text2').value = r.notes;
    $('#wa-more').open = true;
    $('#wa-roll').textContent = 'Roll again';
    this._webAddKeep();
    $('#wa-roll').focus();
  },
  _genWire() {
    $('#wa-roll')?.addEventListener('click', () => this._genRoll());
    $('#wa-heritage')?.addEventListener('change', e => { try { localStorage.setItem('m20.gen.heritage', e.target.value); } catch {} });
  },
});
