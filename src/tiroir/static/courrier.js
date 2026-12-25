/* Le courrier : ce que les agents ont laissé, une note à la fois. On la range dans un tiroir (1 à 9, 0, ou Entrée pour le tiroir
   suggéré), on y répond, on la marque faite, on la jette ou on la garde pour plus tard. Z annule la dernière action.
   Les dormantes passent dans le même écran : tes notes à faire ou en cours que rien n'a touchées depuis 30 jours (G = garder). */
(function () {
  'use strict';
  var hub = window.ndsHub, link = document.getElementById('cMail'), sleepLink = document.getElementById('cSleep');
  if (!hub || !link) return;
  var root = null, ui = {}, cur = '', later = new Set(), undo = [], done = 0, lastFocus = null, moving = false;
  var sleeping = false, hint = null; /* sleeping : on trie les dormantes ; hint : tiroir suggéré pour la note affichée */
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(cls, text, key, fn) {
    var b = el('button', cls); b.type = 'button';
    b.appendChild(el('span', '', text));
    if (key) b.appendChild(el('kbd', '', key));
    b.addEventListener('click', fn);
    return b;
  }
  /* tiroirs dans l'ordre où on les voit : meuble par meuble */
  function places() {
    var rank = {};
    (window.ndsMeubles ? window.ndsMeubles.list() : []).forEach(function (c, i) { rank[c.id] = i; });
    return hub.drawers().map(function (d, i) { return { d: d, c: rank[d.cabinet] || 0, i: i }; })
      .sort(function (a, b) { return a.c - b.c || a.i - b.i; }).map(function (x) { return x.d; });
  }
  function queue() { return (sleeping ? hub.asleep() : hub.mail()).filter(function (n) { return !later.has(n.id); }); }

  /* tiroir suggéré : son nom est dans la note, ou ses notes partagent avec elle des mots que les autres tiroirs n'ont pas */
  function words(n) {
    return new Set(window.ndsText.fold(n.title + ' ' + n.body).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 4; }));
  }
  function suggest(n) {
    var list = places(), text = ' ' + window.ndsText.fold(n.title + ' ' + n.body).replace(/[^a-z0-9]+/g, ' ') + ' ', seen = {}, mine = words(n);
    var bags = list.map(function (d) {
      var bag = new Set();
      hub.inDrawer(d.id).forEach(function (o) { if (o.id !== n.id) words(o).forEach(function (w) { if (mine.has(w)) bag.add(w); }); });
      bag.forEach(function (w) { seen[w] = (seen[w] || 0) + 1; });
      return bag;
    });
    var best = null, top = 0, second = 0;
    list.forEach(function (d, i) {
      var name = window.ndsText.fold(d.name).replace(/[^a-z0-9]+/g, ' ').trim(), score = 0;
      if (name.length > 1 && text.indexOf(' ' + name + ' ') >= 0) score += 8;
      bags[i].forEach(function (w) { if (seen[w] === 1) score += 1; });
      if (score > top) { second = top; top = score; best = d; } else if (score > second) second = score;
    });
    return top >= 3 && top >= second * 1.5 ? best : null; /* pas sûr = pas de suggestion */
  }

  function build() {
    root = el('div', 'm-root'); root.hidden = true;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', T('Courrier'));
    var top = el('header', 'm-top');
    ui.name = el('div', 'h-brand'); top.appendChild(ui.name);
    ui.count = el('span', 'm-count'); ui.count.setAttribute('aria-live', 'polite'); top.appendChild(ui.count);
    ui.undo = button('h-link', T('annuler'), 'Z', back); top.appendChild(ui.undo);
    top.appendChild(button('h-link', T('fermer'), 'Échap', close));
    ui.card = el('article', 'm-card'); ui.card.tabIndex = -1;
    ui.ask = el('div', 'm-ask');
    ui.text = el('textarea'); ui.text.maxLength = 4000; ui.text.setAttribute('aria-label', T('❓ Ta réponse à l’agent')); ui.text.placeholder = T('Ta réponse');
    ui.text.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); ui.card.focus(); show(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); reply(); }
    });
    ui.ask.appendChild(ui.text); ui.ask.appendChild(button('btn primary', T('Répondre'), 'Ctrl ↵', reply));
    ui.acts = el('div', 'm-acts');
    ui.acts.appendChild(button('btn', T('fait'), 'F', finish));
    ui.keep = button('btn', T('garder'), 'G', keep); ui.acts.appendChild(ui.keep);
    ui.acts.appendChild(button('btn', T('plus tard'), '→', skip));
    ui.acts.appendChild(button('btn', T('ouvrir'), 'O', openIt));
    ui.trash = button('btn', T('jeter'), 'Suppr', toss); ui.acts.appendChild(ui.trash);
    ui.side = el('nav', 'm-side'); ui.side.setAttribute('aria-label', T('Ranger dans un tiroir'));
    var main = el('div', 'm-main'); main.appendChild(ui.card); main.appendChild(ui.ask);
    var body = el('div', 'm-body'); body.appendChild(main); body.appendChild(ui.acts); body.appendChild(ui.side);
    root.appendChild(top); root.appendChild(body);
    document.body.appendChild(root);
  }

  /* ---------- affichage ---------- */
  function show() {
    var q = queue(), n = q.find(function (x) { return x.id === cur; }) || q[0];
    var fresh = !n || n.id !== cur;
    cur = n ? n.id : '';
    ui.count.textContent = n ? T('{n} à trier', { n: q.length }) : '';
    ui.undo.hidden = !undo.length;
    root.classList.toggle('empty', !n);
    if (!n) { showEmpty(); return; }
    var wait = n.ask && !n.answer;
    ui.card.textContent = '';
    var head = el('div', 'm-head');
    head.appendChild(el('span', '', (wait ? '❓ ' : '') + (sleeping ? hub.place(n) : n.by || n.tag || hub.place(n)).toLowerCase()));
    head.appendChild(el('span', '', sleeping ? T('sans changement depuis {n} jours', { n: Math.floor((Date.now() - (n.updatedAt || n.createdAt)) / 86400000) }) : hub.date(n.createdAt)));
    ui.card.appendChild(head);
    ui.card.appendChild(el('h2', '', n.title || T('Sans titre')));
    var txt = el('div', 'm-text'); window.ndsText.body(txt, n.body, null); ui.card.appendChild(txt);
    if (n.replies.length) {
      var last = n.replies[n.replies.length - 1], said = el('div', 'm-said');
      said.appendChild(el('span', 'w-who', String(last.who || '?'))); said.appendChild(el('div', 'w-txt', last.text)); ui.card.appendChild(said);
    }
    ui.ask.hidden = !wait;
    ui.trash.hidden = hub.role() !== 'admin';
    ui.keep.hidden = !sleeping;
    if (fresh) hint = sleeping ? null : suggest(n);
    if (fresh) { ui.text.value = ''; ui.card.scrollTop = 0; }
    showDrawers();
    if (fresh && (document.activeElement === ui.text || !root.contains(document.activeElement))) ui.card.focus();
  }
  function showEmpty() {
    ui.card.textContent = '';
    ui.card.appendChild(el('h2', '', T(later.size ? 'le reste attend plus tard' : sleeping ? 'rien ne dort' : 'tout est rangé')));
    if (done) ui.card.appendChild(el('p', 'm-text', T(done === 1 ? '{n} note triée' : '{n} notes triées', { n: done })));
    ui.ask.hidden = true; ui.side.textContent = '';
    if (later.size) ui.card.appendChild(button('btn', T('les revoir'), '', function () { later.clear(); show(); }));
    ui.card.focus();
  }
  function showDrawers() {
    ui.side.textContent = '';
    ui.side.appendChild(el('div', 'lab', T('ranger dans')));
    if (hint) {
      var b = button('m-plate m-hint', hint.name, T('Entrée'), function () { if (hint) file(hint); });
      b.setAttribute('aria-label', T('suggéré') + ' : ' + hint.name); ui.side.appendChild(b);
    }
    places().forEach(function (d, i) {
      ui.side.appendChild(button('m-plate', d.name, i < 10 ? String((i + 1) % 10) : '', function () { file(d); }));
    });
  }

  /* ---------- actions : la carte part, puis la suivante arrive ---------- */
  function leave(way, act) {
    if (!cur || moving) return;
    var id = cur;
    function next() { moving = false; ui.card.classList.remove('go-side', 'go-down'); cur = ''; act(id); show(); }
    if (calm.matches) { next(); return; }
    moving = true;
    ui.card.classList.add(way);
    setTimeout(next, 170);
  }
  function remember(id, keys) {
    var n = hub.note(id), prev = {};
    keys.forEach(function (k) { prev[k] = n[k]; });
    undo.push({ id: id, prev: prev }); done++;
  }
  function file(d) { leave('go-side', function (id) { remember(id, ['folder', 'x', 'y', 'updatedAt']); hub.file(id, d.id); if (sleeping) awake(id); if (waits(id)) later.add(id); }); }
  function waits(id) { var n = hub.note(id); return !!n && !n.deletedAt && n.ask && !n.answer; }
  /* tu écris une réponse et la question vient d'être réglée ailleurs : la carte reste, ta phrase ne part pas vers la suivante */
  function held() { return document.activeElement === ui.text && !waits(cur); }
  function finish() { leave('go-side', function (id) { remember(id, ['status', 'updatedAt']); hub.patch(id, { status: 'done' }); }); }
  /* garder : la note reste telle quelle et ne revient pas ici avant 30 jours */
  function awake(id) { hub.patch(id, { updatedAt: Date.now() }); }
  function keep() { if (sleeping) leave('go-side', function (id) { remember(id, ['updatedAt']); awake(id); }); }
  function skip() { leave('go-down', function (id) { later.add(id); undo.push({ id: id, later: true }); }); }
  function toss() {
    if (hub.role() !== 'admin') return;
    leave('go-down', function (id) { undo.push({ id: id, trash: true }); done++; hub.trashNote(id); document.getElementById('toast').classList.remove('show'); });
  }
  function reply() {
    var v = ui.text.value.trim(), n = hub.note(cur);
    if (cur && !waits(cur)) { hub._toast(T('cette question est déjà réglée')); return; }
    if (!v || !n) return;
    ui.card.focus();
    leave('go-side', function (id) { done++; hub.patch(id, { answer: v, status: n.by ? 'doing' : 'done' }); });
  }
  function back() {
    if (moving) return;
    var u = undo.pop();
    if (!u) return;
    later.delete(u.id);
    if (u.trash) hub.restoreNote(u.id); else if (u.prev) hub.patch(u.id, u.prev);
    if (!u.later) done--;
    cur = u.id; show();
  }
  function openIt() { var id = cur; if (!id) return; close(); hub.openNote(id); }

  function open(asleep) {
    if (!hub.canWrite()) return;
    if (!root) build();
    sleeping = asleep === true;
    ui.name.textContent = T(sleeping ? 'dormantes' : 'courrier');
    root.setAttribute('aria-label', T(sleeping ? 'Notes dormantes' : 'Courrier'));
    lastFocus = document.activeElement;
    later.clear(); undo = []; done = 0; cur = '';
    root.hidden = false; show(); ui.card.focus();
  }
  function close() {
    if (!root || root.hidden) return;
    root.hidden = true; cur = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function onKey(e) {
    var tag = (e.target && e.target.tagName) || '';
    if (!root || root.hidden) {
      var free = hub.mode() === 'cabinet' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && document.getElementById('share').hidden && !document.querySelector('.k-root.show, .j-root:not([hidden])');
      if (free && !link.hidden && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); open(); }
      if (free && !sleepLink.hidden && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); open(true); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var digit = /^(Digit|Numpad)([0-9])$/.exec(e.code || ''); /* la touche, pas le caractère : sur un clavier français « 1 » donne « & » */
    var k = e.key.toLowerCase(), act = null;
    if (k === 'escape') act = close;
    else if (digit) { var d = places()[(Number(digit[2]) + 9) % 10]; act = function () { if (d) file(d); }; }
    else if (k === 'enter') { if (hint && !(e.target.closest && e.target.closest('button, a'))) act = function () { file(hint); }; }
    else if (k === 'f') act = finish;
    else if (k === 'g') act = keep;
    else if (k === 'arrowright') act = skip;
    else if (k === 'o') act = openIt;
    else if (k === 'z') act = back;
    else if (k === 'r') act = function () { if (!ui.ask.hidden) ui.text.focus(); };
    else if (k === 'delete') act = toss;
    if (k === 'tab') { trap(e); e.stopImmediatePropagation(); return; }
    e.stopImmediatePropagation(); /* le meuble et le mur derrière n'entendent rien */
    if (act) { e.preventDefault(); act(); }
  }
  function trap(e) {
    var f = Array.from(root.querySelectorAll('button, textarea, a[href]')).filter(function (x) { return x.offsetParent; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ui.card)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  window.addEventListener('keydown', function (e) { if (root && !root.hidden && e.target === ui.text) return; onKey(e); }, true);
  link.addEventListener('click', function () { open(); });
  sleepLink.addEventListener('click', function () { open(true); });
  hub.subscribe(function () {
    var n = hub.canWrite() ? hub.mail().length : 0;
    link.hidden = !n;
    document.getElementById('cMailN').textContent = String(n);
    var z = hub.canWrite() ? hub.asleep().length : 0;
    sleepLink.hidden = !z;
    document.getElementById('cSleepN').textContent = String(z);
    if (root && !root.hidden && !moving && !held()) show();
  });
  window.ndsMail = { open: open };
})();
