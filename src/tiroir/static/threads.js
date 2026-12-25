/* Fils entre les notes : un trait souple relie deux notes du même mur. « + relier à une note » dans la fiche, puis on touche
   l'autre note. Les notes reliées, même sur un autre mur, sont listées dans la fiche (work.js). */
(function () {
  'use strict';
  var hub = window.ndsHub, world = document.getElementById('world');
  if (!hub || !world) return;
  var NS = 'http://www.w3.org/2000/svg', from = '', asked = false;
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 't-svg'); svg.setAttribute('aria-hidden', 'true');
  world.insertBefore(svg, world.firstChild);

  function pin(id) {
    var n = hub.note(id), el = hub.card(id);
    return n && el ? { x: n.x + el.offsetWidth / 2, y: n.y } : null;
  }
  function paint() {
    asked = false;
    svg.textContent = '';
    world.querySelectorAll('.note.tied').forEach(function (el) { el.classList.remove('tied'); });
    world.querySelectorAll('.note').forEach(function (card) {
      var n = hub.note(card.dataset.id);
      (n ? n.links : []).forEach(function (other) {
        var a = pin(n.id), b = pin(other);
        if (!a || !b) return;
        var sag = Math.min(90, 18 + Math.hypot(b.x - a.x, b.y - a.y) * 0.12);
        var p = document.createElementNS(NS, 'path');
        p.setAttribute('d', 'M' + a.x + ' ' + a.y + ' Q' + (a.x + b.x) / 2 + ' ' + ((a.y + b.y) / 2 + sag) + ' ' + b.x + ' ' + b.y);
        svg.appendChild(p);
        card.classList.add('tied'); hub.card(other).classList.add('tied');
      });
    });
  }
  function draw() { if (!asked) { asked = true; requestAnimationFrame(paint); } }
  function start(id) {
    from = id; document.body.classList.add('tying');
    hub._toast(T('touche l’autre note à relier'), T('Annuler'), cancel);
  }
  function cancel() {
    var was = !!from;
    from = ''; document.body.classList.remove('tying');
    if (was) document.getElementById('toast').classList.remove('show');
    return was;
  }
  /* une note vient d'être touchée : true si c'était pour la relier */
  function tap(id) {
    var a = from;
    if (!a) return false;
    if (a !== id) { cancel(); hub.tie(a, id, true); }
    return true;
  }
  window.ndsThreads = { draw: draw, start: start, cancel: cancel, tap: tap };
  draw();
})();
