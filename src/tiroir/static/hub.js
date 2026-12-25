/* La porte d'entrée des autres vues (meuble, tiroir ouvert, recherche, courrier, partage, fils, journal) : window.ndsHub. */
(function () {
  'use strict';
  var B = window.ndsBoard;
  var api = window.ndsNet.api;
  window.ndsHub = {
    folders: function () {
      return B.sortedFolders().filter(B.inCurrent).map(function (f) { return { id: f.id, name: f.name, count: B.folderCount(f.id), archived: !!f.archived }; });
    },
    projects: function () {
      var list = B.sortedProjects().map(function (p) { return { id: p.id, name: p.name, count: B.projectCount(p.id), tabs: B.projectFolders(p.id).length, archived: !!p.archived, cabinet: p.cabinet }; });
      if (B.orphanCount()) list.push({ id: B.ORPHANS, name: T('sans tiroir'), count: 0, tabs: B.orphanCount(), virtual: true });
      return list;
    },
    project: function () {
      if (B.curProject === B.ORPHANS) return { id: B.ORPHANS, name: T('sans tiroir'), virtual: true };
      var p = B.projects.get(B.curProject);
      return p && !p.deletedAt ? { id: p.id, name: p.name } : null;
    },
    openProject: B.openProject,
    cabinet: B.goCabinet,
    createProject: B.createProject,
    renameProject: B.renameProject,
    reorderProjects: B.reorderProjects,
    deleteProject: B.deleteProject,
    archiveProject: B.archiveProject,
    /* meubles (meubles.js) : un tiroir change de meuble ; outils partagés pour enregistrer et prévenir */
    moveProjectTo: function (pid, cid) {
      var p = B.projects.get(pid);
      if (!p || !B.isAdmin() || p.cabinet === cid) return;
      B.projects.set(pid, Object.assign({}, p, { cabinet: cid }));
      B.saveProject(pid, { cabinet: cid });
      if (B.hubCb) B.hubCb();
    },
    _save: function (key, method, path, data) { return B.enqueue(key, function () { return api(method, path, data); }); },
    _toast: B.toast,
    _changed: function () { if (B.hubCb) B.hubCb(); },
    _newId: B.newId,
    /* façade d'un tiroir : à faire, questions d'agents en attente, notes arrivées depuis ta dernière visite */
    stats: function (pid, since) {
      var ids = new Set(B.projectFolders(pid).map(function (f) { return f.id; })), r = { todo: 0, ask: 0, fresh: 0 };
      B.notes.forEach(function (n) {
        if (n.deletedAt || !ids.has(n.folder)) return;
        if (n.status === 'todo') r.todo++;
        if (n.ask && !n.answer) r.ask++;
        if (n.src && n.createdAt > (since || 0)) r.fresh++;
      });
      return r;
    },
    /* recherche partout (Ctrl+K) et ouverture d'une note trouvée */
    search: function (q) {
      var hit = window.ndsText.finder(q);
      if (hit.empty) return [];
      return Array.from(B.notes.values()).filter(function (n) {
        return !n.deletedAt && hit(n);
      }).sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 30).map(function (n) {
        var f = B.folders.get(n.folder), p = f && B.projects.get(f.project);
        return { id: n.id, title: n.title || T('Sans titre'), status: n.status, ask: n.ask && !n.answer,
                 path: (p ? p.name + ' / ' : '') + (f ? f.name : T('Sans dossier')), body: n.body };
      });
    },
    /* partage : tous les intercalaires vivants, classés par tiroir (quel que soit le tiroir ouvert) */
    allTabs: function () {
      return B.sortedProjects().map(function (p) {
        return { id: p.id, name: p.name, cabinet: p.cabinet, tabs: B.projectFolders(p.id).map(function (f) { return { id: f.id, name: f.name }; }) };
      }).filter(function (g) { return g.tabs.length; });
    },
    openNote: function (id) {
      var n = B.notes.get(id);
      if (!n) return;
      B.openFolder(B.liveFolder(n.folder) ? n.folder : 'all');
      setTimeout(function () { B.select(id, true); }, 60);
    },
    /* courrier, fils, travail des agents, journal (courrier.js, threads.js, work.js, journal.js) */
    canWrite: B.canWrite,
    note: function (id) { return B.notes.get(id); },
    selected: function () { return B.sel; },
    card: function (id) { return B.els.get(id); },
    place: function (n) {
      var f = B.folders.get(n.folder), p = f && B.projects.get(f.project);
      return (p ? p.name + ' / ' : '') + (f ? f.name : T('Sans dossier'));
    },
    name: function (kind, id) {
      var x = kind === 'notes' ? B.notes.get(id) : kind === 'folders' ? B.folders.get(id) : kind === 'projects' ? B.projects.get(id) : null;
      return x ? x.title || x.name || '' : '';
    },
    date: B.fmtDate,
    patch: function (id, p) { B.flush(id); B.persist(id, p); B.renderAll(); B.syncSel(); },
    trashNote: B.deleteNote,
    restoreNote: B.restoreNote,
    /* message dans la conversation d'une note : pas de nouvel essai automatique, il pourrait partir deux fois */
    say: function (id, text) {
      return api('POST', '/api/notes/' + id + '/reply', { text: text }).then(function (r) {
        B.notes.set(id, B.clean(id, r.note)); B.renderAll(); B.syncSel(true);
      });
    },
    tie: function (a, b, on) {
      var x = B.notes.get(a), y = B.notes.get(b); if (!x || !y || a === b) return;
      x.links = x.links.filter(function (k) { return k !== b; }); y.links = y.links.filter(function (k) { return k !== a; });
      if (on) x.links = x.links.concat(b);
      B.enqueue(a, function () { return api('PATCH', '/api/notes/' + a, on ? { link: b } : { unlink: b }); });
      B.renderAll(); B.syncSel(true);
    },
    tied: function (id) {
      var n = B.notes.get(id); if (!n) return [];
      var out = n.links.slice();
      B.notes.forEach(function (o) { if (o.links.indexOf(id) >= 0 && out.indexOf(o.id) < 0) out.push(o.id); });
      return out.filter(function (k) { var o = B.notes.get(k); return o && !o.deletedAt; });
    },
    /* le courrier : questions sans réponse, puis notes des arrivées pas encore faites, les plus anciennes d'abord */
    mail: function () {
      var tabs = new Set(B.projectFolders(B.INBOX).map(function (f) { return f.id; }));
      var live = Array.from(B.notes.values()).filter(function (n) { return !n.deletedAt && n.status !== 'done'; })
        .sort(function (a, b) { return a.createdAt - b.createdAt; });
      var asked = live.filter(function (n) { return n.ask && !n.answer; });
      return asked.concat(live.filter(function (n) { return tabs.has(n.folder) && !(n.ask && !n.answer); }));
    },
    /* les dormantes : à faire ou en cours, sans changement depuis 30 jours, hors courrier et hors travail d'un agent */
    asleep: function () {
      var mail = new Set(this.mail().map(function (n) { return n.id; })), limit = Date.now() - B.SLEEP;
      return Array.from(B.notes.values()).filter(function (n) {
        return !n.deletedAt && (n.status === 'todo' || n.status === 'doing') && !n.by && !n.offer && (n.updatedAt || n.createdAt) < limit && !mail.has(n.id);
      }).sort(function (a, b) { return a.updatedAt - b.updatedAt; });
    },
    inDrawer: function (pid) {
      var ids = new Set(B.projectFolders(pid).map(function (f) { return f.id; }));
      return Array.from(B.notes.values()).filter(function (n) { return !n.deletedAt && ids.has(n.folder); });
    },
    drawers: function () {
      return B.sortedProjects().filter(function (p) { return p.id !== B.INBOX && !p.archived && B.firstTab(p.id); }).map(function (p) { return { id: p.id, name: p.name, cabinet: p.cabinet }; });
    },
    file: function (id, pid) {
      var tab = B.firstTab(pid); if (!tab) return;
      var here = B.folderCount(tab);
      this.patch(id, { folder: tab, x: 40 + (here % 4) * 270, y: 40 + Math.floor(here / 4) * 230 });
    },
    trashFolder: B.trashFolder,
    archiveFolder: B.archiveFolder,
    moveFolder: B.moveFolder,
    total: function () { return B.folderCount('all'); },
    trash: function () { return B.folderCount('trash'); },
    trashAny: function () { return B.folderCount('trash') + B.trashedProjects().length + B.trashedFolders().length; },
    role: function () { return B.me.role; },
    label: function () { return B.me.label; },
    none: function () { return B.folderCount('none'); },
    ready: function () { return B.inited; },
    mode: B.mode,
    open: B.openFolder,
    create: function (name) { return B.createFolder(name, B.curProject === B.ORPHANS ? '' : B.curProject); },
    logout: B.logout,
    /* plusieurs vues écoutent le hub (tiroir, meuble) */
    subscribe: function (cb) {
      B.hubSubs.push(cb);
      B.hubCb = function () { B.hubSubs.forEach(function (f) { f(); }); };
      cb();
    }
  };
})();
