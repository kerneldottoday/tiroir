/* Tiroirs (projets) et intercalaires (dossiers) : créer, renommer, déplacer, archiver, jeter, restaurer. Admin seulement ;
   le serveur vérifie de toute façon. */
(function () {
  'use strict';
  var B = window.ndsBoard;
  var $ = function (id) { return document.getElementById(id); };
  var api = window.ndsNet.api;
  function saveFolder(fid, data) {
    var body = { name: data.name, order: data.order };
    if (data.project !== undefined) body.project = data.project;
    return B.enqueue(fid, function () { return api(data._new ? 'PUT' : 'PATCH', '/api/folders/' + fid, body); }, data.project);
  }
  /* nouvel intercalaire, dans le tiroir ouvert (ou dans « project » si précisé) */
  function createFolder(name, project) {
    name = B.cleanName(name);
    if (!name) return null;
    var pid = project === undefined ? B.curProject : project;
    var order = 0; B.folders.forEach(function (f) { if (f.project === pid) order = Math.max(order, f.order + 1); });
    var fid = B.newId('f');
    B.folders.set(fid, { id: fid, name: name, order: order, project: pid });
    saveFolder(fid, { name: name, order: order, project: pid, _new: true });
    B.renderAll();
    return fid;
  }

  /* ---------- projets : les tiroirs du meuble (cabinet.js) ---------- */
  var DEFAULT_TABS = [T('général'), 'docs', T('idées')]; B.INBOX = 'parrivees';
  function saveProject(pid, data, isNew) {
    return B.enqueue(pid, function () { return api(isNew ? 'PUT' : 'PATCH', '/api/projects/' + pid, data); }, data.cabinet && 'c:' + data.cabinet);
  }
  function createProject(name, cabinet) {
    name = B.cleanName(name);
    if (!name || !B.isAdmin()) return null;
    var order = 0; B.projects.forEach(function (p) { if (p.order < 1e5) order = Math.max(order, p.order + 1); });
    var pid = B.newId('p');
    B.projects.set(pid, { id: pid, name: name, order: order, cabinet: cabinet || '' });
    saveProject(pid, { name: name, order: order, cabinet: cabinet || '' }, true);
    DEFAULT_TABS.forEach(function (t) { createFolder(t, pid); });
    return pid;
  }
  /* nouvel ordre des tiroirs (ids dans l'ordre voulu) : on renumérote et on n'envoie que ce qui change */
  function reorderProjects(ids) {
    if (!B.isAdmin()) return;
    ids.forEach(function (pid, i) {
      var p = B.projects.get(pid);
      if (!p || p.deletedAt || p.order === i) return;
      B.projects.set(pid, Object.assign({}, p, { order: i }));
      saveProject(pid, { order: i });
    });
    if (B.hubCb) B.hubCb();
  }
  function renameProject(pid, name) {
    var p = B.projects.get(pid); name = B.cleanName(name);
    if (!p || !name || !B.isAdmin() || name === p.name) return;
    B.projects.set(pid, Object.assign({}, p, { name: name }));
    saveProject(pid, { name: name });
    if (B.hubCb) B.hubCb();
  }
  /* archives : le tiroir quitte le meuble pour l'étagère du dessous (contenu intact) ; silent = sans message (retour par glisser) */
  function archiveProject(pid, on, silent) {
    var p = B.projects.get(pid);
    if (!p || p.deletedAt || !B.isAdmin() || pid === B.INBOX || !!p.archived === on) return;
    B.projects.set(pid, Object.assign({}, p, { archived: on }));
    saveProject(pid, { archived: on });
    if (B.hubCb) B.hubCb();
    if (!silent) B.toast(T(on ? 'tiroir « {name} » rangé aux archives' : 'tiroir « {name} » remis dans le meuble', { name: p.name }), T('Annuler'), function () { archiveProject(pid, !on, true); });
  }
  /* un tiroir part à la corbeille d'un coup, avec ses intercalaires et leurs notes (restaurables ensemble 30 jours) */
  function deleteProject(pid) {
    var p = B.projects.get(pid);
    if (!p || p.deletedAt || !B.isAdmin() || pid === B.INBOX) return false;
    var now = Date.now(), gone = new Set();
    B.projects.set(pid, Object.assign({}, p, { deletedAt: now }));
    B.folders.forEach(function (f) {
      if (f.project === pid && !f.deletedAt) { gone.add(f.id); B.folders.set(f.id, Object.assign({}, f, { deletedAt: now, trashedWith: pid })); }
    });
    B.notes.forEach(function (n) { if (gone.has(n.folder) && !n.deletedAt) { n.deletedAt = now; n.trashedWith = n.folder; } });
    B.enqueue(pid, function () { return api('DELETE', '/api/projects/' + pid); });
    B.renderAll();
    B.toast(T('tiroir « {name} » mis à la corbeille', { name: p.name }), T('Annuler'), function () { restoreProject(pid); });
    return true;
  }
  function restoreProject(pid) {
    var p = B.projects.get(pid);
    if (!p || !B.isAdmin()) return;
    var back = new Set();
    B.projects.set(pid, Object.assign({}, p, { deletedAt: 0 }));
    B.folders.forEach(function (f) {
      if (f.trashedWith === pid) { back.add(f.id); B.folders.set(f.id, Object.assign({}, f, { deletedAt: 0, trashedWith: '' })); }
    });
    B.notes.forEach(function (n) { if (back.has(n.trashedWith)) { n.deletedAt = 0; n.trashedWith = ''; } });
    B.enqueue(pid, function () { return api('PATCH', '/api/projects/' + pid, { restore: true }); });
    B.renderAll();
  }
  function purgeProject(pid) {
    var p = B.projects.get(pid);
    if (!p || !p.deletedAt || !B.isAdmin()) return;
    var gone = new Set();
    B.folders.forEach(function (f) { if (f.project === pid && f.deletedAt) gone.add(f.id); });
    gone.forEach(function (fid) { B.folders.delete(fid); });
    Array.from(B.notes.values()).forEach(function (n) { if (gone.has(n.trashedWith)) B.notes.delete(n.id); });
    B.projects.delete(pid);
    B.enqueue(pid, function () { return api('DELETE', '/api/projects/' + pid + '?purge=1'); });
    B.renderAll();
    B.toast(T('tiroir « {name} » effacé définitivement', { name: p.name }));
  }
  function renameCurrent() {
    var f = B.folders.get(B.cur); if (!f) return;
    var fid = B.cur, w = $('where');
    B.editingF = fid;
    var inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 40; inp.value = f.name; inp.className = 'frename';
    inp.setAttribute('aria-label', T('Nouveau nom du dossier'));
    w.textContent = ''; w.appendChild(inp); inp.focus(); inp.select();
    var done = false;
    function finish(save) {
      if (done) return; done = true; B.editingF = null;
      var v = B.cleanName(inp.value);
      if (save && v && v !== f.name) { B.folders.set(fid, Object.assign({}, f, { name: v })); saveFolder(fid, { name: v, order: f.order }); }
      B.renderAll();
    }
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', function () { finish(true); });
  }
  function armDeleteCurrent(btn) {
    var fid = B.cur;
    if (!B.liveFolder(fid)) return;
    if (btn.classList.contains('armed')) {
      btn.classList.remove('armed'); btn.textContent = T('Supprimer');
      B.goHome();
      trashFolder(fid);
      return;
    }
    btn.classList.add('armed'); btn.textContent = T('Sûr ? (corbeille)');
    setTimeout(function () { btn.classList.remove('armed'); btn.textContent = T('Supprimer'); }, 3000);
  }
  /* corbeille d'un dossier entier : il part avec ses notes, restaurables ensemble pendant 30 jours */
  function trashFolder(fid) {
    var f = B.folders.get(fid);
    if (!f || f.deletedAt || !B.isAdmin()) return;
    var now = Date.now();
    B.folders.set(fid, Object.assign({}, f, { deletedAt: now }));
    B.notes.forEach(function (n) { if (n.folder === fid && !n.deletedAt) { n.deletedAt = now; n.trashedWith = fid; } });
    B.enqueue(fid, function () { return api('DELETE', '/api/folders/' + fid); });
    B.renderAll();
    B.toast(T('« {name} » mis à la corbeille', { name: f.name }), T('Annuler'), function () { restoreFolder(fid); });
  }
  function restoreFolder(fid) {
    var f = B.folders.get(fid);
    if (!f || !B.isAdmin()) return;
    B.folders.set(fid, Object.assign({}, f, { deletedAt: 0, trashedWith: '' }));
    var p = B.projects.get(f.project);
    if (p && p.deletedAt) B.projects.set(p.id, Object.assign({}, p, { deletedAt: 0 })); /* son tiroir revient avec lui */
    B.notes.forEach(function (n) { if (n.trashedWith === fid) { n.deletedAt = 0; n.trashedWith = ''; } });
    B.enqueue(fid, function () { return api('PATCH', '/api/folders/' + fid, { restore: true }); });
    B.renderAll();
  }
  function purgeFolder(fid) {
    var f = B.folders.get(fid);
    if (!f || !f.deletedAt || !B.isAdmin()) return;
    B.folders.delete(fid);
    Array.from(B.notes.values()).forEach(function (n) { if (n.trashedWith === fid) B.notes.delete(n.id); });
    B.enqueue(fid, function () { return api('DELETE', '/api/folders/' + fid + '?purge=1'); });
    B.renderAll();
    B.toast(T('« {name} » effacé définitivement', { name: f.name }));
  }
  function archiveFolder(fid, on, silent) {
    var f = B.folders.get(fid);
    if (!f || !B.isAdmin() || f.archived === on) return;
    B.folders.set(fid, Object.assign({}, f, { archived: on }));
    B.enqueue(fid, function () { return api('PATCH', '/api/folders/' + fid, { archived: on }); });
    B.renderAll();
    if (!silent) B.toast(T(on ? '« {name} » rangé dans les archives' : '« {name} » sorti des archives', { name: f.name }), T('Annuler'), function () { archiveFolder(fid, !on, true); });
  }
  /* déplacer un dossier avant un autre (ou à la fin) : on renumérote l'ordre et on n'envoie que ce qui change */
  function moveFolder(fid, beforeId) {
    if (!B.isAdmin() || !B.liveFolder(fid) || fid === beforeId) return;
    var pid = B.folders.get(fid).project;
    var list = B.sortedFolders().filter(function (f) { return f.id !== fid && f.project === pid; });
    var at = beforeId ? list.findIndex(function (f) { return f.id === beforeId; }) : -1;
    list.splice(at < 0 ? list.length : at, 0, B.folders.get(fid));
    list.forEach(function (f, i) {
      if (f.order === i) return;
      B.folders.set(f.id, Object.assign({}, f, { order: i }));
      B.enqueue(f.id, function () { return api('PATCH', '/api/folders/' + f.id, { order: i }); });
    });
    B.renderAll();
  }
  /* corbeille : tiroirs entiers puis intercalaires seuls, chacun restaurable ou effaçable (double clic de sécurité) */
  function trashRow(box, name, restore, purge) {
    var row = document.createElement('div'); row.className = 'tf-row';
    var nm = document.createElement('span'); nm.className = 'tf-name'; nm.textContent = name;
    var rs = document.createElement('button'); rs.type = 'button'; rs.className = 'mini-btn'; rs.textContent = T('Restaurer');
    rs.addEventListener('click', restore);
    var del = document.createElement('button'); del.type = 'button'; del.className = 'mini-btn danger'; del.textContent = T('Effacer');
    del.addEventListener('click', function () {
      if (del.classList.contains('armed')) { purge(); return; }
      del.classList.add('armed'); del.textContent = T('Sûr ?');
      setTimeout(function () { del.classList.remove('armed'); del.textContent = T('Effacer'); }, 3000);
    });
    row.appendChild(nm); row.appendChild(rs); row.appendChild(del); box.appendChild(row);
  }
  function trashHead(box, text) {
    var h = document.createElement('div'); h.className = 'lab'; h.textContent = text; box.appendChild(h);
  }
  function renderTrashFolders() {
    var box = $('trashFolders');
    var show = B.cur === 'trash' && B.isAdmin();
    var plist = show ? B.trashedProjects() : [], flist = show ? B.trashedFolders() : [];
    box.hidden = !plist.length && !flist.length;
    box.textContent = '';
    if (plist.length) {
      trashHead(box, T('Tiroirs dans la corbeille'));
      plist.forEach(function (p) { trashRow(box, p.name, function () { restoreProject(p.id); }, function () { purgeProject(p.id); }); });
    }
    if (flist.length) {
      trashHead(box, T('Intercalaires dans la corbeille'));
      flist.forEach(function (f) { trashRow(box, f.name, function () { restoreFolder(f.id); }, function () { purgeFolder(f.id); }); });
    }
  }
  function fillFolderSelect(val) {
    var s = $('fFolder'); s.textContent = '';
    if (!B.me.folders) { var o = document.createElement('option'); o.value = ''; o.textContent = T('Sans dossier'); s.appendChild(o); }
    /* intercalaires groupés par tiroir : on peut ranger une note dans n'importe quel projet */
    var groups = B.sortedProjects().map(function (p) { return { name: p.name, list: B.projectFolders(p.id) }; });
    var orphans = B.sortedFolders().filter(function (f) { return !B.liveProject(f.project); });
    if (orphans.length) groups.push({ name: T('sans tiroir'), list: orphans });
    groups.forEach(function (g) {
      if (!g.list.length) return;
      var og = document.createElement('optgroup'); og.label = g.name;
      g.list.forEach(function (f) { var op = document.createElement('option'); op.value = f.id; op.textContent = f.name; og.appendChild(op); });
      s.appendChild(og);
    });
    s.value = val;
  }
  Object.assign(B, {
    createFolder: createFolder, saveProject: saveProject, createProject: createProject, reorderProjects: reorderProjects,
    renameProject: renameProject, archiveProject: archiveProject, deleteProject: deleteProject, renameCurrent: renameCurrent,
    armDeleteCurrent: armDeleteCurrent, trashFolder: trashFolder, archiveFolder: archiveFolder, moveFolder: moveFolder,
    renderTrashFolders: renderTrashFolders, fillFolderSelect: fillFolderSelect
  });
})();
