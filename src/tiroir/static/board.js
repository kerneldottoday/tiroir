/* Le mur en mémoire, partagé par les fichiers de la page (window.ndsBoard) : l'état (notes, intercalaires, tiroirs, ce qui est
   ouvert, tes droits) et les questions qu'on lui pose. Rien ici ne touche l'écran ni le serveur.
   saving.js enregistre · drawers.js tient les tiroirs · app.js dessine et navigue · hub.js ouvre tout ça aux autres vues. */
(function () {
  'use strict';
  var B = window.ndsBoard = {};
  B.STATUS = {
    todo:  { label: T('À faire'),  order: 0 },
    doing: { label: T('En cours'), order: 1 },
    info:  { label: T('Info'),     order: 2 },
    done:  { label: T('Fait'),     order: 3 }
  };

  B.notes = new Map(); B.els = new Map(); B.folders = new Map(); B.projects = new Map();
  B.curProject = ''; /* tiroir ouvert (projet) : ses intercalaires sont les dossiers dont folder.project === curProject */
  B.cur = 'all'; B.editingF = null; /* cur : 'all' (tous), 'none' (sans dossier), 'trash' (corbeille) ou id d'un dossier */
  B.me = { role: 'view', folders: null, label: '' }; /* droits de la session (GET /api/me) ; le serveur les impose de toute façon */
  function isAdmin() { return B.me.role === 'admin'; }
  function canWrite() { return B.me.role === 'admin' || B.me.role === 'edit'; }
  B.sel = null; B.filter = 'all'; B.query = '';
  B.readOnly = false; B.online = false; B.savedView = false; B.fitted = false; B.maxZ = 1;

  /* ---------- utilitaires ---------- */
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function str(v, d) { return typeof v === 'string' ? v : d; }
  function pad(n) { return String(n || 0).padStart(3, '0'); }
  function clean(id, d) {
    var st = B.STATUS[d.status] ? d.status : 'info';
    return { id: id, title: str(d.title, ''), body: str(d.body, ''), status: st, tag: str(d.tag, ''),
             x: num(d.x, 0), y: num(d.y, 0), z: num(d.z, 1), n: num(d.n, 0), createdAt: num(d.createdAt, 0), updatedAt: num(d.updatedAt, 0), src: str(d.src, ''),
             folder: str(d.folder, ''), deletedAt: num(d.deletedAt, 0), trashedWith: str(d.trashedWith, ''),
             ask: d.ask === true, answer: str(d.answer, ''),
             offer: d.offer === true, by: str(d.by, ''), takenAt: num(d.takenAt, 0), textAt: num(d.textAt, 0),
             links: Array.isArray(d.links) ? d.links.filter(function (x) { return typeof x === 'string'; }) : [],
             replies: Array.isArray(d.replies) ? d.replies : [] };
  }
  function liveFolder(fid) { var f = B.folders.get(fid); return !!f && !f.deletedAt; }
  function folderOf(n) { return liveFolder(n.folder) ? n.folder : ''; }
  function visible(n) {
    if (B.cur === 'trash') return !!n.deletedAt;
    if (n.deletedAt) return false;
    return B.cur === 'all' || (B.cur === 'none' ? !folderOf(n) : n.folder === B.cur);
  }
  function visibleNotes() { return Array.from(B.notes.values()).filter(visible); }
  function folderName(id) { var f = B.folders.get(id); return f ? f.name : ''; }
  function curLabel() {
    if (B.cur === 'all') return T('Tous les projets');
    if (B.cur === 'none') return T('Sans dossier');
    if (B.cur === 'trash') return T('Corbeille');
    var p = B.projects.get((B.folders.get(B.cur) || {}).project);
    return (p ? p.name + ' / ' : '') + folderName(B.cur);
  }

  /* ---------- données (ton serveur : /api/notes, protégé par mot de passe) ---------- */
  B.inited = false; B.busy = 0; B.loading = false;

  /* ---------- dossiers : le tiroir d'accueil (home.js) les affiche, le mur en montre un ---------- */
  /* dossiers vivants (hors corbeille), archivés compris, dans l'ordre du tiroir */
  function sortedFolders() {
    return Array.from(B.folders.values()).filter(function (f) { return !f.deletedAt; })
      .sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name, 'fr'); });
  }
  /* intercalaires jetés un par un ; ceux partis avec leur tiroir sont listés avec le tiroir */
  function trashedFolders() {
    return Array.from(B.folders.values()).filter(function (f) { var p = B.projects.get(f.trashedWith); return f.deletedAt && !(p && p.deletedAt); });
  }
  function trashedProjects() { return Array.from(B.projects.values()).filter(function (p) { return p.deletedAt; }); }
  function folderCount(fid) {
    var c = 0;
    B.notes.forEach(function (n) {
      if (fid === 'trash') { if (n.deletedAt) c++; return; }
      if (!n.deletedAt && (fid === 'all' || (fid === 'none' ? !folderOf(n) : n.folder === fid))) c++;
    });
    return c;
  }
  B.SLEEP = 30 * 86400000;
  B.hubCb = null; B.hubSubs = [];
  function cleanName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40); }
  function newId(prefix) { return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function sortedProjects() {
    return Array.from(B.projects.values()).filter(function (p) { return !p.deletedAt; })
      .sort(function (a, b) { return a.order - b.order || a.name.localeCompare(b.name, 'fr'); });
  }
  function liveProject(pid) { var p = B.projects.get(pid); return !!p && !p.deletedAt; }
  function projectFolders(pid) { return sortedFolders().filter(function (f) { return f.project === pid; }); }
  function firstTab(pid) { var f = projectFolders(pid).filter(function (x) { return !x.archived; })[0]; return f ? f.id : ''; }
  function projectCount(pid) {
    var ids = new Set(projectFolders(pid).map(function (f) { return f.id; }));
    var c = 0; B.notes.forEach(function (n) { if (!n.deletedAt && ids.has(n.folder)) c++; });
    return c;
  }
  /* intercalaires dont le tiroir n'existe pas (ou plus) : ils restent visibles dans un tiroir « sans tiroir » */
  function orphanCount() {
    return sortedFolders().filter(function (f) { return !liveProject(f.project); }).length;
  }

  /* ---------- navigation : meuble (cabinet) -> tiroir d'un projet (home) -> mur d'un intercalaire (wall),
     avec l'historique du navigateur : #/ , #/p/<projet> , #/f/<dossier> ---------- */
  B.ORPHANS = '-'; /* tiroir virtuel des intercalaires sans projet connu */
  function projectOf(fid) {
    var f = B.folders.get(fid);
    if (!f) return '';
    return liveProject(f.project) ? f.project : B.ORPHANS;
  }
  function inCurrent(f) { return B.curProject === B.ORPHANS ? !liveProject(f.project) : f.project === B.curProject; }
  Object.assign(B, {
    isAdmin: isAdmin, canWrite: canWrite, hash: hash, num: num, str: str, pad: pad, clean: clean, liveFolder: liveFolder,
    folderOf: folderOf, visible: visible, visibleNotes: visibleNotes, folderName: folderName, curLabel: curLabel,
    sortedFolders: sortedFolders, trashedFolders: trashedFolders, trashedProjects: trashedProjects, folderCount: folderCount,
    cleanName: cleanName, newId: newId, sortedProjects: sortedProjects, liveProject: liveProject,
    projectFolders: projectFolders, firstTab: firstTab, projectCount: projectCount, orphanCount: orphanCount,
    projectOf: projectOf, inCurrent: inCurrent
  });
})();
