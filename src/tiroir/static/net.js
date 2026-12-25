/* Parler au serveur : demandes, nouvel essai après une coupure, et direct (les changements arrivent sans recharger).
   app.js branche load (relire le mur), lost et found (perdu, retrouvé) et tient rev, la version du mur affichée. */
(function () {
  'use strict';
  var net = window.ndsNet = { rev: '', load: null, lost: null, found: null };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin',
      headers: { 'X-Tiroir': '1', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) }).catch(function (e) { e.offline = true; throw e; }).then(function (r) {
      if (r.status === 401) { location.href = '/'; throw new Error('auth'); }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok) return j;
        var e = new Error(j.error || 'http ' + r.status); e.status = r.status; e.data = j; throw e;
      });
    });
  }
  /* coupure réseau ou serveur qui redémarre : on garde la modification et on réessaie, elle n'est jamais perdue en route */
  var RETRY = 3000;
  function passing(e) { return e.offline || e.status === 429 || e.status === 502 || e.status === 503 || e.status === 504 || (e.status >= 520 && e.status <= 530); } /* 52x, 530 : Cloudflare ne joint plus le serveur */
  function insist(fn) {
    return fn().catch(function (e) {
      if (e.message === 'auth' || !passing(e)) throw e;
      net.lost();
      return new Promise(function (ok) { setTimeout(ok, RETRY); }).then(function () { return insist(fn); });
    });
  }

  /* direct : une demande reste ouverte sur le serveur, qui répond dès que quelque chose change (toi ailleurs, un invité, un agent).
     Rien quand l'onglet est caché ; si le serveur ne peut pas faire attendre, on recharge toutes les 10 s. */
  var liveNo = 0, liveStop = null;
  function pause(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function live() {
    var no = ++liveNo;
    if (liveStop) liveStop.abort();
    if (document.hidden) return;
    liveStop = window.AbortController ? new AbortController() : null;
    (function turn() {
      if (no !== liveNo) return;
      if (!net.rev) { net.load().then(function () { return pause(net.rev ? 0 : 1000); }).then(turn); return; }
      fetch('/api/wait?rev=' + encodeURIComponent(net.rev), { credentials: 'same-origin', signal: liveStop ? liveStop.signal : undefined }).then(function (r) {
        if (r.status === 401) { location.href = '/'; throw new Error('auth'); }
        if (!r.ok) return pause(10000).then(function () { net.rev = ''; });
        return r.json().then(function (j) {
          net.found();
          if (j.rev !== net.rev) return pause(150).then(net.load).then(function () { if (j.rev !== net.rev) return pause(400); });
        });
      }).catch(function () {
        if (no !== liveNo) return;
        net.lost(); net.rev = '';
        return pause(4000);
      }).then(turn);
    })();
  }
  net.api = api; net.insist = insist; net.live = live;
})();
