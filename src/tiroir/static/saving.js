/* Enregistrer les notes : une file par note, un nouvel essai après une coupure, et jamais de texte écrasé (deux versions = deux notes). */
(function () {
  'use strict';
  var B = window.ndsBoard;
  var $ = function (id) { return document.getElementById(id); };
  var net = window.ndsNet;
  var api = window.ndsNet.api;
  var patches = new Map(), timers = new Map(), queues = new Map();
  /* after : ce qui doit être enregistré avant (le tiroir d'un nouvel intercalaire, le meuble d'un nouveau tiroir) ; sinon le
     serveur reçoit un intercalaire dont il ne connaît pas le tiroir et le range dans « divers » */
  function enqueue(id, fn, after) {
    B.busy++;
    var p = Promise.all([queues.get(id), after ? queues.get(after) : null]).then(function () { return net.insist(fn); }).then(function () { B.online = true; B.setSync(); })
      .catch(function (e) { if (e.message !== 'auth') B.toast(T('refusé par le serveur : {m}', { m: e.message })); net.rev = ''; })
      .then(function () { B.busy--; });
    queues.set(id, p);
    return p;
  }
  /* version du texte d'où part ce qui est écrit ici (textAt) : si la note a changé ailleurs entre-temps, le serveur
     refuse au lieu d'écraser, et ta version devient une note à côté */
  var base = new Map(), splits = new Map(); /* splits : nombre de conflits par note ; un texte écrit avant le dernier est déjà dans la copie */
  function sendPatch(id, patch) {
    var texty = patch.title !== undefined || patch.body !== undefined;
    var split = splits.get(id) || 0;
    return enqueue(id, function () {
      if (texty && split !== (splits.get(id) || 0)) { patch = textless(patch); texty = false; }
      if (!Object.keys(patch).length) return Promise.resolve();
      return api('PATCH', '/api/notes/' + id, texty ? Object.assign({}, patch, { textAt: base.get(id) || 0 }) : patch).then(function (r) {
        var n = B.notes.get(id);
        if (texty && n && typeof r.textAt === 'number') { n.textAt = r.textAt; base.set(id, r.textAt); }
      }, function (e) {
        if (e.status === 409 && e.data && e.data.error === 'conflict') { keepBoth(id, patch, e.data); return; }
        throw e;
      });
    });
  }
  function textless(patch) {
    var rest = Object.assign({}, patch); delete rest.title; delete rest.body;
    return rest;
  }
  function keepBoth(id, patch, other) {
    var n = B.notes.get(id); if (!n) return;
    var mine = { title: n.title, body: n.body }; /* tout ce qui est tapé ici est déjà dans n, même ce qui n'est pas parti */
    var rest = textless(Object.assign({}, patch, patches.get(id)));
    splits.set(id, (splits.get(id) || 0) + 1);
    clearTimeout(timers.get(id)); timers.delete(id); patches.delete(id);
    n.title = B.str(other.title, ''); n.body = B.str(other.body, ''); n.textAt = B.num(other.textAt, 0); base.set(id, n.textAt);
    var top = 0; B.notes.forEach(function (v) { top = Math.max(top, v.n); });
    var cid = B.newId('n'), now = Date.now();
    var copy = Object.assign({}, n, { id: cid, title: (mine.title + ' (2)').slice(0, 90), body: mine.body, x: n.x + 28, y: n.y + 28, z: ++B.maxZ, n: top + 1,
      createdAt: now, updatedAt: now, src: '', ask: false, answer: '', offer: false, by: '', links: [], replies: [], textAt: 0 });
    B.notes.set(cid, copy); base.set(cid, 0);
    enqueue(cid, function () { return api('PUT', '/api/notes/' + cid, { title: copy.title, body: copy.body, status: copy.status, folder: copy.folder, tag: copy.tag, x: copy.x, y: copy.y, z: copy.z, n: copy.n, createdAt: now, updatedAt: now }); });
    if (B.sel === id) B.sel = cid; /* tu continues à écrire dans ta version */
    if (Object.keys(rest).length) sendPatch(id, rest);
    B.renderAll(); B.syncSel(true);
    B.toast(T('cette note a changé ailleurs : ta version est à côté'));
  }
  function persist(id, patch) {
    var n = B.notes.get(id);
    if (!n) return;
    if (patch.title !== undefined || patch.body !== undefined || patch.status !== undefined || patch.tag !== undefined) patch.updatedAt = patch.updatedAt || Date.now();
    Object.keys(patch).forEach(function (k) { n[k] = patch[k]; });
    B.updateCard(id); B.renderList(); B.wall.draw();
    sendPatch(id, patch);
  }
  function queuePatch(id, patch) {
    var cur = patches.get(id) || {};
    Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
    patches.set(id, cur);
    var n = B.notes.get(id);
    if (n) { Object.keys(patch).forEach(function (k) { n[k] = patch[k]; }); B.updateCard(id); B.renderList(); }
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(function () { flush(id); }, 600));
  }
  function flush(id) {
    clearTimeout(timers.get(id)); timers.delete(id);
    var p = patches.get(id); if (!p) return;
    patches.delete(id); persist(id, p);
  }
  function createNote(x, y) {
    if (!B.canWrite() || B.cur === 'trash') return;
    var n = 0; B.notes.forEach(function (v) { n = Math.max(n, v.n); });
    var id = 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    var now = Date.now();
    var note = { id: id, title: T('Nouvelle note'), body: '', status: 'todo', tag: '', src: '', x: Math.round(x), y: Math.round(y), z: ++B.maxZ, n: n + 1, createdAt: now, updatedAt: now, links: [], replies: [], ask: false, answer: '', offer: false, by: '', textAt: 0,
                 folder: B.liveFolder(B.cur) ? B.cur : (B.me.folders ? ((B.sortedFolders()[0] || {}).id || '') : '') };
    B.notes.set(id, note);
    enqueue(id, function () { var d = Object.assign({}, note); delete d.id; return api('PUT', '/api/notes/' + id, d); }, note.folder);
    B.renderAll(); B.select(id, false);
    $('fTitle').focus(); $('fTitle').select();
  }
  /* supprimer = corbeille (30 jours) avec « Annuler » ; depuis la corbeille = effacement définitif. Admin seulement. */
  function deleteNote(id) {
    var n = B.notes.get(id);
    if (!n || !B.isAdmin()) return;
    flush(id);
    var purge = !!n.deletedAt;
    if (purge) B.notes.delete(id); else n.deletedAt = Date.now();
    if (B.sel === id) B.sel = null;
    B.renderAll(); B.syncSel();
    enqueue(id, function () { return api('DELETE', '/api/notes/' + id + (purge ? '?purge=1' : '')); });
    if (purge) B.toast('Note effacée définitivement');
    else B.toast('Note mise à la corbeille', T('Annuler'), function () { restoreNote(id); });
  }
  function restoreNote(id) {
    var n = B.notes.get(id);
    if (!n || !B.isAdmin()) return;
    n.deletedAt = 0;
    if (B.sel === id && !B.visible(n)) B.sel = null;
    B.renderAll(); B.syncSel();
    enqueue(id, function () { return api('PATCH', '/api/notes/' + id, { restore: true }); });
  }
  Object.assign(B, {
    patches: patches, enqueue: enqueue, base: base, persist: persist, queuePatch: queuePatch, flush: flush,
    createNote: createNote, deleteNote: deleteNote, restoreNote: restoreNote
  });
})();
