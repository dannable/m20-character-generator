// Export a setting to a file, and import one as a new setting
// (WEB-PLAN-2026-12-04.md, step 7a), or export it as an Obsidian vault (step
// 7b). The server does the work; this is the Export dialog on the setting page
// and the Import button on the main page.
// Depends on globals from app.js ($, escHtml, toast, App) and on SettingUI.
Object.assign(SettingUI, {
  MAX_IMPORT_BYTES: 40 * 1024 * 1024,

  showExport() {
    const nPics = (this._d?.portraits || []).length;
    this._modal('Export the setting', `<div class="setting-link-form setting-export-form">
      <p class="setting-hint">Saves the whole city: factions, NPCs, places, threads, ties, standing, goals, the calendar, your own table entries and the map layout.</p>
      <fieldset class="chron-setting-choice setting-export-choice">
        <legend class="form-label">Format</legend>
        <label class="setting-radio"><input type="radio" name="ex-format" id="ex-format-json" value="json" checked> Setting file (JSON, can be imported)</label>
        <p class="setting-hint setting-export-about" data-for="json">Import it on this site to make a copy, or send it to another Storyteller.</p>
        <label class="setting-radio"><input type="radio" name="ex-format" id="ex-format-obsidian" value="obsidian"> Obsidian vault (.zip of Markdown notes)</label>
        <p class="setting-hint setting-export-about" data-for="obsidian" hidden>Unzip it and open the folder as a vault in Obsidian: one linked note per faction, NPC, place and thread, with an index for the city. Your Storyteller notes are included, so keep it to yourself. It can’t be imported back.</p>
      </fieldset>
      <p class="setting-hint">Player characters, chronicles, which players have learned what, and the turn history stay here. Ties to player characters are kept as notes that name them.</p>
      ${nPics ? `<label class="setting-check"><input type="checkbox" id="ex-pics"> Include the ${nPics} portrait${nPics === 1 ? '' : 's'} <small class="setting-hint">(makes the file larger)</small></label>` : ''}
    </div>`, () => {
      const obsidian = $('#ex-format-obsidian')?.checked;
      const q = [obsidian ? 'format=obsidian' : '', $('#ex-pics')?.checked ? 'portraits=1' : ''].filter(Boolean).join('&');
      const a = document.createElement('a');
      a.href = `/api/living-settings/${this._c.id}/export${q ? '?' + q : ''}`;
      a.download = '';
      document.body.appendChild(a); a.click(); a.remove();
      App.closeModal();
      toast(obsidian ? 'Downloading the Obsidian vault' : 'Downloading the setting file', 'success');
      return false;
    }, 'Download', 'btn-primary', 'min(560px, 100% - 24px)');
    // Say what the chosen format is for
    document.querySelectorAll('input[name="ex-format"]').forEach(r => r.addEventListener('change', () => {
      document.querySelectorAll('.setting-export-about').forEach(p => { p.hidden = p.dataset.for !== r.value; });
    }));
  },

  // Pick a file, send it, open the new setting
  pickImport() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', () => { const f = input.files?.[0]; if (f) this._importFile(f); });
    input.click();
  },
  async _importFile(file) {
    if (file.size > this.MAX_IMPORT_BYTES) { toast('That file is too big to be a setting (40 MB at most).', 'error'); return; }
    let data;
    try { data = JSON.parse(await file.text()); } catch { toast('That file is not a setting file.', 'error'); return; }
    if (data?.format !== 'm20-living-setting') { toast('That file is not a setting exported from this site.', 'error'); return; }
    toast('Importing…');
    try {
      const r = await fetch('/api/living-settings/import', { method: 'POST', headers: { 'Content-Type': 'application/x-m20-setting' }, body: JSON.stringify(data) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error || 'The import failed.');
      const skipped = b.skipped || [];
      if (skipped.length) {
        this._modal('Imported, with some things left out', `<div class="setting-link-form">
          <p><strong>${escHtml(b.name)}</strong> is ready. ${skipped.length} thing${skipped.length === 1 ? ' was' : 's were'} left out because ${skipped.length === 1 ? 'it' : 'they'} didn’t fit:</p>
          <ul class="setting-import-skipped">${skipped.slice(0, 30).map(s => `<li>${escHtml(s)}</li>`).join('')}${skipped.length > 30 ? `<li>…and ${skipped.length - 30} more</li>` : ''}</ul>
        </div>`, () => { App.closeModal(); this.open(b.id, { tab: 'web' }); return false; }, 'Open it', 'btn-primary', 'min(560px, 100% - 24px)');
      } else {
        toast(`Imported ${b.name}`, 'success');
        this.open(b.id, { tab: 'web' });
      }
    } catch (err) { toast(err.message, 'error'); }
  },
});
