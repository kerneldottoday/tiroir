/* La page : charger le mur, dessiner les cartes, la liste et la fiche, naviguer (meuble -> tiroir -> mur), clavier. */
(function () {
  'use strict';
  var B = window.ndsBoard;
  Object.assign(B, {
    fmtDate: fmtDate, setSync: setSync, toast: toast, updateCard: updateCard, renderAll: renderAll, renderList: renderList,
    select: select, syncSel: syncSel, mode: mode, openFolder: openFolder, openProject: openProject, goCabinet: goCabinet,
    goHome: goHome, logout: logout
  });
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), board = $('board'), world = $('world'), rowsEl = $('rows'), chipsEl = $('chips'), mini = $('mini');

  B.wall = window.ndsWall({
    board: board, world: world, mini: mini, notes: B.notes, els: B.els, visible: B.visibleNotes,
    place: function () { return B.cur; }, selected: function () { return B.sel; }, readOnly: function () { return B.readOnly; },
    topZ: function () { return ++B.maxZ; },
    tap: function (id) { if (!window.ndsThreads || !window.ndsThreads.tap(id)) select(id, false); },
    blank: function () { deselect(); }, create: B.createNote,
    moved: function (id, n) { B.persist(id, { x: n.x, y: n.y, z: n.z }); },
    dragged: function () { drawThreads(); }
  });
  function drawThreads() { if (window.ndsThreads) window.ndsThreads.draw(); }
  function fmtDate(t) { try { return new Date(t).toLocaleString(window.tiroirLang === 'en' ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function setSync() {
    var s = $('sync'), t = $('syncTxt');
    s.className = B.online ? 'on' : '';
    t.textContent = B.online ? T('En ligne') : (B.inited ? T('Hors ligne') : T('Connexion'));
  }
  var net = window.ndsNet, api = net.api;
  var toastT = 0;
  function toast(msg, action, fn) {
    var el = $('toast'); el.textContent = '';
    var s = document.createElement('span'); s.textContent = msg; el.appendChild(s);
    if (action) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = action;
      b.addEventListener('click', function () { fn(); el.classList.remove('show'); });
      el.appendChild(b);
    }
    el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove('show'); }, 6000);
  }
  function onNotes(list, flist, plist) {
    if (B.busy > 0 || B.patches.size > 0) return false; /* ce qui est écrit ici part d'abord */
    if (B.editingF === null) {
      B.folders = new Map();
      flist.forEach(function (f) {
        if (f && typeof f.id === 'string') B.folders.set(f.id, { id: f.id, name: B.str(f.name, '?'), order: B.num(f.order, 0),
                                                              archived: f.archived === true, deletedAt: B.num(f.deletedAt, 0),
                                                              project: B.str(f.project, ''), trashedWith: B.str(f.trashedWith, '') });
      });
      B.projects = new Map();
      plist.forEach(function (p) {
        if (p && typeof p.id === 'string') B.projects.set(p.id, { id: p.id, name: B.str(p.name, '?'), order: B.num(p.order, 0), archived: p.archived === true,
                                                                deletedAt: B.num(p.deletedAt, 0), cabinet: B.str(p.cabinet, '') });
      });
      if (mode() === 'wall' && B.cur !== 'all' && B.cur !== 'none' && B.cur !== 'trash' && !B.liveFolder(B.cur)) goHome();
    }
    var seen = new Set();
    list.forEach(function (d) {
      if (!d || typeof d.id !== 'string') return;
      seen.add(d.id);
      if (B.wall.dragging() === d.id) return;
      B.notes.set(d.id, B.clean(d.id, d));
      B.base.set(d.id, B.num(d.textAt, 0));
    });
    Array.from(B.notes.keys()).forEach(function (id) { if (!seen.has(id)) B.notes.delete(id); });
    B.online = true; B.maxZ = 1; B.notes.forEach(function (v) { B.maxZ = Math.max(B.maxZ, v.z); });
    if (B.sel && (!B.notes.has(B.sel) || !B.visible(B.notes.get(B.sel)))) B.sel = null;
    renderAll(); syncSel(true);
    if (!B.fitted && B.notes.size) { B.fitted = true; if (!B.savedView) B.wall.fit(false); }
    renderFolders();
    setSync();
    return true;
  }
  function load() {
    if (B.loading || B.wall.dragging()) return Promise.resolve();
    B.loading = true;
    return fetch('/api/notes', { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { location.href = '/'; throw new Error('auth'); }
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (j) { if (window.ndsMeubles) window.ndsMeubles.load(j.cabinets || []); if (onNotes(j.notes || [], j.folders || [], j.projects || [])) net.rev = B.str(j.rev, ''); })
      .catch(function () { B.online = false; setSync(); })
      .then(function () { B.loading = false; B.inited = true; setSync(); });
  }
  /* sans réponse on redemande : une demande ratée ne doit pas te faire passer pour un invité */
  function loadMe() {
    return net.insist(function () { return api('GET', '/api/me');
    }).then(function (j) {
      B.me = { role: j.role === 'admin' || j.role === 'edit' ? j.role : 'view', folders: Array.isArray(j.folders) ? j.folders : null, label: B.str(j.label, '') };
    }).catch(function () {});
  }
  function applyRole() {
    B.readOnly = !B.canWrite();
    document.body.dataset.role = B.me.role;
    var b = $('roleBadge');
    b.hidden = B.isAdmin();
    b.textContent = B.me.role === 'edit' ? T('Invité · édition') : T('Invité · lecture');
  }
  net.lost = function () { B.online = false; setSync(); };
  function initApi() {
    net.load = load;
    net.found = function () { if (!B.online && !B.busy) { B.online = true; setSync(); } };
    load().then(net.live);
    document.addEventListener('visibilitychange', function () { if (document.hidden) net.live(); else load().then(net.live); });
  }

  /* ---------- rendu du mur ---------- */
  function cardEl(id) {
    var el = document.createElement('div');
    el.className = 'note'; el.dataset.id = id;
    el.innerHTML = '<div class="pin"></div><div class="nh"><span></span><i class="sdot"></i></div><div class="nt"></div><div class="nb"></div>';
    world.appendChild(el); B.els.set(id, el);
    return el;
  }
  function updateCard(id) {
    var n = B.notes.get(id); if (!n) return;
    if (!B.visible(n)) { var old = B.els.get(id); if (old) { old.remove(); B.els.delete(id); } return; }
    var el = B.els.get(id) || cardEl(id);
    el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; el.style.zIndex = n.z;
    el.style.setProperty('--rot', (((B.hash(id) % 5) - 2) * 0.5) + 'deg');
    var fl = B.folderName(B.folderOf(n)) || n.tag;
    var pg = window.ndsText ? window.ndsText.progress(n.body) : [0, 0];
    el.children[1].children[0].textContent = B.pad(n.n) + (fl ? ' · ' + fl : '') + (pg[1] ? ' · ' + pg[0] + '/' + pg[1] : '') + (n.by ? ' · ↳ ' + n.by : n.offer && n.status !== 'done' ? ' · ↳ ' + T('agents') : '');
    el.classList.toggle('ask', n.ask && !n.answer); /* question d'un agent qui attend ta réponse */
    el.children[1].children[1].className = 'sdot s-' + n.status;
    el.children[2].textContent = n.title || T('Sans titre');
    if (window.ndsText) window.ndsText.body(el.children[3], n.body, B.readOnly || n.deletedAt ? null : function (txt) {
      B.persist(id, { body: txt }); if (B.sel === id) $('fBody').value = txt;
    }, 40);
    else el.children[3].textContent = n.body;
    el.children[3].style.display = n.body ? '' : 'none';
    el.classList.toggle('sel', B.sel === id);
  }
  function renderAll() {
    B.els.forEach(function (el, id) { if (!B.notes.has(id)) { el.remove(); B.els.delete(id); } });
    B.notes.forEach(function (_, id) { updateCard(id); });
    $('empty').classList.toggle('hide', B.els.size > 0);
    renderList(); B.wall.draw(); updateCount(); renderFolders(); drawThreads();
  }
  function updateCount() {
    var c = { todo: 0, doing: 0, done: 0, info: 0 }, vis = B.visibleNotes();
    vis.forEach(function (n) { c[n.status]++; });
    if (B.editingF === null) $('where').textContent = B.curLabel();
  }

  /* ---------- liste ---------- */
  function renderList() {
    var vis = B.visibleNotes();
    var counts = { all: vis.length, todo: 0, doing: 0, info: 0, done: 0 };
    vis.forEach(function (n) { counts[n.status]++; });
    chipsEl.textContent = '';
    ['all', 'todo', 'doing', 'info', 'done'].forEach(function (k) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'chip';
      b.setAttribute('aria-pressed', B.filter === k ? 'true' : 'false');
      b.textContent = (k === 'all' ? T('Tout') : B.STATUS[k].label) + ' ' + counts[k];
      b.addEventListener('click', function () { B.filter = k; renderList(); });
      chipsEl.appendChild(b);
    });
    var hit = window.ndsText ? window.ndsText.finder(B.query) : { empty: true };
    var arr = vis.filter(function (n) {
      if (B.filter !== 'all' && n.status !== B.filter) return false;
      return hit.empty || hit(n);
    }).sort(function (a, b) { return B.STATUS[a.status].order - B.STATUS[b.status].order || b.updatedAt - a.updatedAt; });
    rowsEl.textContent = '';
    arr.forEach(function (n) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'row';
      b.setAttribute('aria-current', B.sel === n.id ? 'true' : 'false');
      var mk = document.createElement('span'); mk.className = 'mk'; mk.textContent = '▶';
      var mid = document.createElement('span');
      var t = document.createElement('span'); t.className = 'rt'; t.textContent = (n.ask && !n.answer ? '❓ ' : '') + (n.title || T('Sans titre'));
      var fl = B.folderName(B.folderOf(n)) || n.tag;
      var s = document.createElement('span'); s.className = 'rs'; s.textContent = B.pad(n.n) + (fl ? ' · ' + fl : '') + ' · ' + B.STATUS[n.status].label;
      mid.appendChild(t); mid.appendChild(s);
      var d = document.createElement('span'); d.className = 'sdot s-' + n.status;
      b.appendChild(mk); b.appendChild(mid); b.appendChild(d);
      b.addEventListener('click', function () { select(n.id, true); $('list').classList.remove('open'); });
      rowsEl.appendChild(b);
    });
    if (!arr.length) { var e = document.createElement('div'); e.className = 'lab'; e.style.padding = '16px 8px'; e.textContent = vis.length ? T('Aucun résultat') : T('Rien pour l’instant'); rowsEl.appendChild(e); }
  }

  /* ---------- sélection et fiche ---------- */
  function select(id, focus) {
    if (B.sel && B.sel !== id) B.flush(B.sel);
    B.sel = id; syncSel(); renderList();
    var n = B.notes.get(id);
    if (n) { n.z = ++B.maxZ; B.persist(id, { z: n.z }); }
    if (focus) B.wall.focus(id);
  }
  function deselect() { if (B.sel) B.flush(B.sel); B.sel = null; syncSel(); renderList(); }
  /* un champ où tu écris suit aussi les changements faits ailleurs, sans déplacer le curseur */
  function refill(field, text) {
    if (field.value === text) return;
    var a = field.selectionStart, b = field.selectionEnd, focused = document.activeElement === field;
    field.value = text;
    if (focused) field.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length));
  }
  function syncSel(fromSnap) {
    B.els.forEach(function (el, id) { el.classList.toggle('sel', id === B.sel); });
    app.classList.toggle('has-sel', !!B.sel);
    var n = B.sel && B.notes.get(B.sel);
    if (!n) return;
    $('fid').textContent = B.pad(n.n);
    var editing = fromSnap && document.getElementById('fiche').contains(document.activeElement);
    if (!editing) {
      B.fillFolderSelect(B.folderOf(n)); $('fTitle').value = n.title; $('fBody').value = n.body; $('fAnswer').value = n.answer;
      if (!B.busy && !B.patches.has(B.sel)) B.base.set(B.sel, n.textAt);
    } else { refill($('fTitle'), n.title); refill($('fBody'), n.body); }
    $('fAsk').hidden = !n.ask;
    $('fAnswered').textContent = n.answer ? T('réponse envoyée à {a}', { a: n.tag.toLowerCase() }) : '';
    $('fMeta').textContent = T('Modifiée le {d}', { d: fmtDate(n.updatedAt || n.createdAt) }) + (n.src ? ' · ' + T('Source : {s}', { s: n.src }) : '');
    Array.from($('seg').children).forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.s === n.status ? 'true' : 'false'); });
    var trash = !!n.deletedAt, ro = B.readOnly || trash;
    ['fTitle', 'fBody', 'fFolder', 'fAnswer', 'fAnswerBtn'].forEach(function (i) { $(i).disabled = ro; });
    Array.from($('seg').children).forEach(function (b) { b.disabled = ro; });
    $('fRestore').hidden = !(trash && B.isAdmin());
    $('fCenter').hidden = trash;
    if (window.ndsWork) window.ndsWork.sync(n, ro);
    resetDel();
  }
  function buildSeg() {
    var seg = $('seg');
    Object.keys(B.STATUS).forEach(function (k) {
      var b = document.createElement('button'); b.type = 'button'; b.dataset.s = k;
      var d = document.createElement('i'); d.className = 'sdot s-' + k;
      var t = document.createElement('span'); t.textContent = B.STATUS[k].label;
      b.appendChild(d); b.appendChild(t);
      b.addEventListener('click', function () { var n = B.sel && B.notes.get(B.sel); if (n && !B.readOnly && !n.deletedAt) { B.persist(B.sel, { status: k }); syncSel(); } });
      seg.appendChild(b);
    });
  }
  var delTimer = 0;
  function resetDel() {
    clearTimeout(delTimer);
    var b = $('fDel'), n = B.sel && B.notes.get(B.sel);
    b.classList.remove('armed'); b.textContent = n && n.deletedAt ? T('Effacer définitivement') : T('Supprimer');
  }
  function renderFolders() {
    $('fActs').hidden = !(B.liveFolder(B.cur) && B.isAdmin());
    B.renderTrashFolders();
    if (B.hubCb) B.hubCb();
  }
  function switchFolder(fid) {
    if (B.sel) deselect();
    B.cur = fid;
    var sv = null;
    try { sv = JSON.parse(localStorage.getItem('tiroir-view:' + fid) || 'null'); } catch (e) {}
    renderAll();
    if (!B.wall.restore(sv)) B.wall.fit(false);
  }
  function mode() { return document.body.dataset.mode || 'cabinet'; }
  function setMode(m) {
    if (m !== 'wall' && B.sel) deselect();
    document.body.dataset.mode = m;
    if (m === 'wall') requestAnimationFrame(function () { B.wall.draw(); });
    if (B.hubCb) B.hubCb();
  }
  function route() {
    var m = /^#\/(all|none|trash|f\/([A-Za-z0-9_-]{1,40})|p\/([A-Za-z0-9_-]{1,40}))$/.exec(location.hash);
    if (!m || (m[1] === 'trash' && !B.isAdmin())) { B.curProject = ''; setMode('cabinet'); return; }
    if (m[3]) { B.curProject = m[3]; setMode('home'); return; }
    if (m[2]) B.curProject = B.projectOf(m[2]) || B.curProject;
    setMode('wall');
    switchFolder(m[2] || m[1]);
  }
  function go(h) {
    if (location.hash !== h && !(h === '' && !location.hash)) history.pushState(null, '', h || location.pathname + location.search);
    route();
  }
  function openFolder(fid) { go(fid === 'all' || fid === 'none' || fid === 'trash' ? '#/' + fid : '#/f/' + fid); }
  function openProject(pid) { go('#/p/' + pid); }
  function goCabinet() { go(''); }
  /* « ← » depuis un mur : on revient au tiroir de son projet ; depuis « tout » / « corbeille » : au meuble */
  function goHome() {
    var pid = B.liveFolder(B.cur) ? B.projectOf(B.cur) : '';
    if (pid) openProject(pid); else goCabinet();
  }
  function logout() {
    fetch('/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Tiroir': '1' } }).then(function () { location.href = '/'; });
  }
  window.addEventListener('popstate', route);

  /* ---------- commandes ---------- */
  $('btnNew').addEventListener('click', function () { var p = B.wall.center(); B.createNote(p.x - B.wall.width / 2, p.y - 60); });
  $('btnList').addEventListener('click', function () { $('list').classList.toggle('open'); });
  $('q').addEventListener('input', function (e) { B.query = e.target.value; renderList(); });
  $('fClose').addEventListener('click', deselect);
  $('fCenter').addEventListener('click', function () { if (B.sel) B.wall.focus(B.sel); });
  $('fFolder').addEventListener('change', function (e) {
    if (!B.sel) return;
    var id = B.sel; B.flush(id);
    B.persist(id, { folder: e.target.value });
    if (!B.visible(B.notes.get(id))) deselect();
    renderAll();
  });
  $('fTitle').addEventListener('input', function (e) { if (B.sel) B.queuePatch(B.sel, { title: e.target.value }); });
  $('fBody').addEventListener('input', function (e) { if (B.sel) B.queuePatch(B.sel, { body: e.target.value }); });
  ['fTitle', 'fBody'].forEach(function (i) { $(i).addEventListener('blur', function () { if (B.sel && B.patches.has(B.sel)) B.flush(B.sel); }); });
  $('fRestore').addEventListener('click', function () { if (B.sel) B.restoreNote(B.sel); });
  /* répondre à la question d'un agent : la réponse est écrite pour lui sur le serveur, la note passe à « fait » */
  $('fAnswerBtn').addEventListener('click', function () {
    var n = B.sel && B.notes.get(B.sel), v = $('fAnswer').value.trim();
    if (!n || !v || B.readOnly) return;
    B.flush(B.sel); B.persist(B.sel, { answer: v, status: n.by ? 'doing' : 'done' }); syncSel(); /* un agent au travail continue */
    toast(T('réponse envoyée à {a}', { a: n.tag.toLowerCase() }));
  });
  $('fDel').addEventListener('click', function () {
    var b = $('fDel');
    if (b.classList.contains('armed')) { if (B.sel) B.deleteNote(B.sel); resetDel(); return; }
    b.classList.add('armed'); b.textContent = T('Confirmer ?');
    delTimer = setTimeout(resetDel, 3000);
  });
  document.addEventListener('keydown', function (e) {
    if (mode() !== 'wall') return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'f' || e.key === 'F') B.wall.fit();
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); $('btnNew').click(); }
    else if (e.key === 'Escape') { if (window.ndsThreads && window.ndsThreads.cancel()) return; deselect(); $('list').classList.remove('open'); }
    else if (e.key === '/') { e.preventDefault(); $('q').focus(); }
  });
  window.addEventListener('resize', function () { B.wall.draw(); });
  window.addEventListener('beforeunload', function (e) { if (B.sel) B.flush(B.sel); if (B.busy > 0 && !B.online) e.preventDefault(); });
  try { var mq = window.matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', B.wall.draw); } catch (e) {}
  try { new MutationObserver(B.wall.draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch (e) {}

  /* ---------- démarrage ---------- */
  buildSeg();
  try { B.savedView = B.wall.restore(JSON.parse(localStorage.getItem('tiroir-view:' + B.cur) || localStorage.getItem('tiroir-view') || 'null')); } catch (e) {}
  B.wall.apply(); renderAll(); setSync();
  $('btnOut').addEventListener('click', logout);
  $('btnHome').addEventListener('click', goHome);
  $('fRen').addEventListener('click', B.renameCurrent);
  $('fDelF').addEventListener('click', function (e) { B.armDeleteCurrent(e.currentTarget); });
  loadMe().then(function () { applyRole(); route(); initApi(); });
})();
