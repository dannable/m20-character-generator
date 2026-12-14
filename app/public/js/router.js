// Real URLs for the single-page app (UX pass 2026-12, phase 2).
//
// Every page used to live at "/", so a refresh always landed on the dashboard
// and nothing could be bookmarked. App.showPage() now pushes a path built by
// Router.pathFor(); the views that share #page-chronicle (chronicle, session,
// setting, wizard, the player's views) call Router.set() to name themselves.
// On load and on back/forward, Router.go() turns a path back into a view.
//
//   /                              dashboard
//   /characters                    my characters (roster)
//   /new                           pick a character type
//   /c/:id                         sheet
//   /c/:id/advance                 XP advancement
//   /c/:id/edit                    free edit
//   /c/:id/build[?step=n]          the creator, editing a draft
//   /chronicles/new                new chronicle
//   /chronicles/:id                chronicle
//   /chronicles/:id/sessions/:sid  a session (Storyteller)
//   /chronicles/:id/play           the running session (player)
//   /chronicles/:id/setting?char=  the setting, as a player sees it
//   /characters/:id/web            a character's own Web (their Backgrounds)
//   /chronicles/:id/map?setting=   the chronicle map (Storyteller)
//   /settings/:id[?tab=&edit=]     living setting workspace (edit=faction:12 or goal:3);
//                                  its tabs and editors are history steps
//   /settings/:id/wizard           the city wizard
//   /worlds/:id                    a world
//   /worlds/:id/encyclopedia[/<entry id>]  its own encyclopedia
//   /worlds/:id/approvals          its changes waiting for approval
//   /worlds/:id/timeline           its timeline
//   /worlds/join/:code             a world's join link
//   /encyclopedia[/<entry id>]     the encyclopedia
//   /npcs                          the Storyteller's NPC library
//   /npc/:id                       one NPC stat block
//   /account  /admin  /about  /grimoire
//   /s/:token                      shared sheet (handled before login)
const Router = {
  pathFor(state) {
    const id = state.charId;
    switch (state.page) {
      case 'dashboard':  return '/';
      case 'roster':     return '/characters';
      case 'char-type':  return '/new';
      case 'sheet':      return id ? `/c/${id}` : null;
      case 'advancement': return id ? `/c/${id}/advance` : null;
      case 'free-edit':  return id ? `/c/${id}/edit` : null;
      case 'creator':    return id ? `/c/${id}/build${state.step ? `?step=${state.step}` : ''}` : `/new${state.step ? `?step=${state.step}` : ''}`;
      case 'settings':   return '/account';
      case 'admin':      return '/admin';
      case 'about':      return '/about';
      case 'grimoire':   return '/grimoire';
      case 'encyclopedia': return '/encyclopedia';
      case 'npcs':       return '/npcs';
      case 'npc':        return id ? `/npc/${id}` : '/npcs';
      case 'vampire':    return id ? `/c/${id}` : '/npcs';
      default:           return null;   // 'chronicle' views name themselves via set()
    }
  },

  // A view inside #page-chronicle names the history entry showPage() just made.
  set(path, state = {}) {
    if (App._popping) return;
    const full = { page: 'chronicle', ...state };
    if (location.pathname + location.search !== path || JSON.stringify(history.state) !== JSON.stringify(full)) {
      history.replaceState(full, '', path);
    }
  },

  // A step within a view (a workspace tab, an editor): a new history entry, so
  // the browser's Back returns to the step before rather than leaving the view.
  // replace: rename the current step instead (an editor saved and reopened).
  push(path, state = {}, replace = false) {
    if (App._popping) return;
    const full = { page: 'chronicle', ...state, wsStep: true };
    if (replace || (location.pathname + location.search === path && !full.editor && !history.state?.editor)) history.replaceState(full, '', path);
    else history.pushState(full, '', path);
  },

  // Turn a path into a view. Returns false if the path is not ours.
  async go(path) {
    const u = new URL(path, location.origin);
    const p = u.pathname.replace(/\/+$/, '') || '/';
    const q = u.searchParams;
    let m;
    if (p === '/')               return App.showDashboard(), true;
    if (p === '/characters')     return App.showRoster(), true;
    if (p === '/new')            return App.startNewCharacter(), true;
    if (p === '/account')        return Settings.show(), true;
    if (p === '/admin')          return App.currentUser?.role === 'admin' ? App.showAdmin() : App.showDashboard(), true;
    if (p === '/about')          return App.showAbout(), true;
    if (p === '/grimoire')       return App.showGrimoire(), true;
    if (p === '/encyclopedia')   return App.showEncyclopedia({ world: 0 }), true;
    if (p === '/npcs')           return NpcUI.showLibrary(), true;
    if ((m = p.match(/^\/npc\/(\d+)$/))) return await NpcUI.open(+m[1]), true;
    if ((m = p.match(/^\/encyclopedia\/(.+)$/))) return App.showEncyclopedia({ entry: decodeURIComponent(m[1]), world: 0 }), true;
    if ((m = p.match(/^\/c\/(\d+)$/)))         return await App.viewCharacter(+m[1]), true;
    if ((m = p.match(/^\/c\/(\d+)\/advance$/))) return await App.openAdvancement(+m[1]), true;
    if ((m = p.match(/^\/c\/(\d+)\/edit$/)))    return await App.editCharacter(+m[1]), true;
    if ((m = p.match(/^\/c\/(\d+)\/build$/))) {
      await App.editCharacter(+m[1]);
      const step = +q.get('step');
      if (step && $('#page-creator')?.classList.contains('active') && Creator.step !== step) { Creator.step = step; Creator.renderStep(); }
      return true;
    }
    if ((m = p.match(/^\/worlds\/join\/([A-Za-z0-9]+)$/))) { await App.showDashboard(); Worlds.showJoin(m[1]); return true; }
    if ((m = p.match(/^\/worlds\/(\d+)$/)))   return await Worlds.open(+m[1]), true;
    if ((m = p.match(/^\/worlds\/(\d+)\/encyclopedia(?:\/(.+))?$/))) return App.showEncyclopedia({ world: +m[1], entry: m[2] ? decodeURIComponent(m[2]) : null }), true;
    if ((m = p.match(/^\/worlds\/(\d+)\/approvals$/))) return App.showEncyclopedia({ world: +m[1], view: 'approvals' }), true;
    if ((m = p.match(/^\/worlds\/(\d+)\/settings\/(\d+)$/))) return await Worlds.publicFace(+m[1], +m[2]), true;
    if ((m = p.match(/^\/worlds\/(\d+)\/timeline$/))) return await Timeline.open(+m[1]), true;
    if (p === '/chronicles/new')                return Chronicle.showCreate(), true;
    if ((m = p.match(/^\/chronicles\/(\d+)$/)))  return await Chronicle.showDetail(+m[1]), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/sessions\/(\d+)$/))) {
      try {
        const r = await fetch(`/api/chronicles/${m[1]}`);
        if (!r.ok) throw new Error();
        await SessionUI.open(await r.json(), +m[2]);
      } catch { await Chronicle.showDetail(+m[1]); }
      return true;
    }
    if ((m = p.match(/^\/chronicles\/(\d+)\/play$/)))    return await SessionUI.openPlayer(+m[1]), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/stories$/)))  return await Stories.open(+m[1]), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/map$/)))  return await SettingUI.openChronicleMap(+m[1], { setting: +q.get('setting') || null }), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/stories\/(\d+)$/))) return await Stories.openStory(+m[1], +m[2]), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/chapters\/(\d+)$/))) return await Stories.openChapter(+m[1], +m[2]), true;
    if ((m = p.match(/^\/chronicles\/(\d+)\/setting$/))) return await SettingPlayer.open(+m[1], +q.get('char') || null), true;
    if ((m = p.match(/^\/characters\/(\d+)\/web$/))) return await SettingPlayer.openPersonal(+m[1], () => App.viewCharacter(+m[1])), true;
    if ((m = p.match(/^\/settings\/(\d+)$/)))         return SettingUI.popState(path) || await SettingUI.open(+m[1], { from: null, tab: q.get('tab') || undefined, edit: q.get('edit') || '' }), true;
    if ((m = p.match(/^\/settings\/(\d+)\/wizard$/))) return await SettingWizard.open(+m[1]), true;
    return false;
  },
};
