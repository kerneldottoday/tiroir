/* Dans la fiche d'une note : la confier aux agents, la conversation (toi, tes invités, tes agents) et les notes reliées. */
(function () {
  'use strict';
  var hub = window.ndsHub;
  if (!hub) return;
  var $ = function (id) { return document.getElementById(id); };
  var cur = '', sending = false;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function talk(n) {
    var box = $('wList'); box.textContent = '';
    n.replies.forEach(function (r) {
      var mine = r.who === hub.label() || (r.who === 'admin' && hub.role() === 'admin');
      var row = el('div', 'w-msg' + (mine ? ' mine' : ''));
      row.appendChild(el('span', 'w-who', (mine ? T('toi') : String(r.who || '?')) + ' · ' + hub.date(r.at)));
      var txt = el('div', 'w-txt'); window.ndsText.body(txt, r.text, null); row.appendChild(txt);
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }
  function ties(n, ro) {
    var box = $('wTies'); box.textContent = '';
    hub.tied(n.id).forEach(function (id) {
      var o = hub.note(id), row = el('div', 'w-tie');
      var go = el('button', 'w-go', o.title || T('Sans titre')); go.type = 'button'; go.title = hub.place(o);
      go.addEventListener('click', function () { hub.openNote(id); });
      row.appendChild(go);
      if (!ro) {
        var cut = el('button', 'mini-btn', T('couper')); cut.type = 'button';
        cut.setAttribute('aria-label', T('Couper le fil vers {t}', { t: o.title }));
        cut.addEventListener('click', function () { hub.tie(n.id, id, false); });
        row.appendChild(cut);
      }
      box.appendChild(row);
    });
  }
  /* même règle que le serveur (tasks.py) : pris, mais plus un mot depuis un jour, et ce n'est pas toi qu'il attend */
  function silent(n) {
    if (n.status !== 'doing' || !n.by || (n.ask && !n.answer)) return false;
    var last = n.replies.reduce(function (m, r) { return Math.max(m, r.at || 0); }, n.takenAt);
    return Date.now() - last > 86400000;
  }
  function sync(n, ro) {
    if (cur !== n.id) $('wText').value = '';
    cur = n.id;
    talk(n); ties(n, ro);
    $('wTalk').hidden = !(n.replies.length || n.by || n.offer || n.ask);
    $('wOffer').checked = n.offer; $('wOffer').disabled = ro || hub.role() !== 'admin';
    $('wOfferTxt').textContent = !n.by ? T('confier aux agents') : T(n.status === 'done' ? 'confiée aux agents, faite par {a}' : silent(n) ? 'confiée aux agents : {a} ne répond plus, un autre peut la prendre' : 'confiée aux agents, prise par {a}', { a: n.by });
    ['wText', 'wSend', 'wTie'].forEach(function (i) { $(i).disabled = ro; });
  }
  function send() {
    var text = $('wText').value.trim(), id = cur;
    if (!text || !id || sending) return;
    sending = true;
    hub.say(id, text).then(function () { if (cur === id) $('wText').value = ''; }, function (e) { hub._toast(T('message pas envoyé : {m}', { m: e.message })); })
      .then(function () { sending = false; });
  }
  $('wSend').addEventListener('click', send);
  $('wText').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $('wOffer').addEventListener('change', function (e) {
    var n = hub.note(cur); if (!n) return;
    /* une note déjà faite ou en cours redevient « à faire » quand tu la confies : sinon aucun agent ne peut la prendre */
    hub.patch(cur, e.target.checked && !n.by ? { offer: true, status: 'todo' } : { offer: e.target.checked });
  });
  $('wTie').addEventListener('click', function () { if (cur) window.ndsThreads.start(cur); });
  window.ndsWork = { sync: sync };
})();
