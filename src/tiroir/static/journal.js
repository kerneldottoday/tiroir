/* Le journal (admin) : qui a fait quoi, le plus récent en haut. Il ne garde que des numéros ; les titres viennent des notes présentes. */
(function () {
  'use strict';
  var hub = window.ndsHub, link = document.getElementById('cJournal');
  if (!hub || !link) return;
  var root = null, list = null, x = null;
  var DID = { create: T('a créé'), edit: T('a modifié'), move: T('a rangé'), done: T('a terminé'), answer: T('a répondu à'), link: T('a relié'),
              trash: T('a jeté'), restore: T('a restauré'), purge: T('a effacé'), take: T('a pris'), reply: T('a écrit dans'), report: T('a rendu compte de') };
  var KIND = { notes: T('une note'), folders: T('un intercalaire'), projects: T('un tiroir'), cabinets: T('un meuble'), invites: T('un lien de partage') };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function build() {
    root = el('div', 'j-root'); root.hidden = true;
    root.appendChild(el('div', 'sh-back')).addEventListener('click', close);
    var panel = el('div', 'sh-panel');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'jTitle');
    var head = el('div', 'sh-head'), h = el('h2', '', T('journal')); h.id = 'jTitle';
    x = el('button', 'h-link', T('fermer')); x.type = 'button'; x.addEventListener('click', close);
    head.appendChild(h); head.appendChild(x); panel.appendChild(head);
    list = el('div', 'j-list'); panel.appendChild(list);
    root.appendChild(panel); document.body.appendChild(root);
  }
  function row(e) {
    var r = el('div', 'j-row'), name = hub.name(e.kind, e.id);
    r.appendChild(el('span', 'j-at', hub.date(e.at)));
    var t = el('span', 'j-what');
    t.appendChild(el('b', '', e.who === 'admin' ? T('tu') : String(e.who || '?')));
    t.appendChild(document.createTextNode(' ' + (e.who === 'admin' ? String(DID[e.do] || e.do).replace(/^a /, 'as ') : DID[e.do] || e.do) + ' '));
    if (e.kind === 'notes' && name) {
      var b = el('button', 'j-go', name); b.type = 'button';
      b.addEventListener('click', function () { close(); hub.openNote(e.id); });
      t.appendChild(b);
    } else t.appendChild(document.createTextNode(name || KIND[e.kind] || e.kind));
    r.appendChild(t);
    return r;
  }
  function open() {
    if (hub.role() !== 'admin') return;
    if (!root) build();
    list.textContent = ''; root.hidden = false; x.focus();
    fetch('/api/journal', { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (j) {
        list.textContent = '';
        (j.journal || []).forEach(function (e) { list.appendChild(row(e)); });
        if (!list.children.length) list.appendChild(el('p', 'sh-empty', T('Rien pour l’instant')));
      }).catch(function () { list.textContent = T('Impossible de charger le journal.'); });
  }
  function close() { if (root && !root.hidden) { root.hidden = true; link.focus(); } }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root && !root.hidden) { e.stopPropagation(); close(); } }, true);
  link.addEventListener('click', open);
})();
