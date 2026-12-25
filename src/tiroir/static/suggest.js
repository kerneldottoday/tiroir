/* Dans quel tiroir ranger cette note ? Celui dont le nom est dans le titre, sinon celui qui contient la note la plus ressemblante.
   Les mots rares comptent plus que les mots courants. Pas sûr = pas de suggestion : une mauvaise coûte plus qu'une absente. */
(function () {
  'use strict';
  var hub = window.ndsHub, bags = new Map();
  var MIN = 0.18, LEAD = 1.6; /* ressemblance minimale, et avance sur le deuxième tiroir */

  function flat(s) { return ' ' + window.ndsText.fold(s).replace(/[^a-z0-9]+/g, ' ').trim() + ' '; }
  /* mots d'une note, gardés tant que son texte ne change pas */
  function words(n) {
    var text = n.title + ' ' + n.body, had = bags.get(n.id);
    if (!had || had.text !== text) {
      had = { text: text, set: new Set(flat(text).split(' ').filter(function (w) { return w.length > 4; })) };
      bags.set(n.id, had);
    }
    return had.set;
  }

  window.ndsSuggest = function (note, drawers) {
    var filed = [], seen = new Map(), total = 1, mine = words(note);
    function count(set) { set.forEach(function (w) { seen.set(w, (seen.get(w) || 0) + 1); }); }
    count(mine);
    drawers.forEach(function (d) {
      hub.inDrawer(d.id).forEach(function (o) {
        if (o.id === note.id) return;
        var set = words(o); filed.push({ d: d, set: set }); count(set); total++;
      });
    });
    function weight(w) { var x = Math.log(total / seen.get(w)); return x * x; }
    function size(set) { var s = 0; set.forEach(function (w) { s += weight(w); }); return Math.sqrt(s) || 1; }
    var near = new Map(), own = size(mine);
    filed.forEach(function (f) {
      var s = 0;
      mine.forEach(function (w) { if (f.set.has(w)) s += weight(w); });
      near.set(f.d, Math.max(near.get(f.d) || 0, s / (own * size(f.set))));
    });
    var title = flat(note.title), text = flat(note.body), best = null, top = 0, second = 0;
    drawers.forEach(function (d) {
      var name = flat(d.name), score = near.get(d) || 0;
      if (name.length > 3) score += title.indexOf(name) >= 0 ? 1 : text.indexOf(name) >= 0 ? 0.1 : 0;
      if (score > top) { second = top; top = score; best = d; } else if (score > second) second = score;
    });
    return top >= MIN && top >= second * LEAD ? best : null;
  };
})();
