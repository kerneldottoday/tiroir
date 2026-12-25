/* Texte d'une note sur le mur : lignes « - [ ] » = cases à cocher (cliquables sur la carte), adresses http(s) = liens,
   **gras**, `code` et blocs ``` : les signes disparaissent à l'écran, le texte enregistré ne change pas.
   Tout est construit avec des nœuds DOM (jamais innerHTML) : le texte d'une note, y compris celui d'un agent, reste du texte.
   Dans la fiche, « + case » ajoute une ligne à cocher. */
(function () {
  'use strict';
  var CHECK = /^(\s*[-*]\s\[)( |x|X)(\]\s?)(.*)$/;
  var HEAD = /^\s{0,3}#{1,6}\s+(?=\S)/;
  var URL = /https?:\/\/[^\s<>"'`]+/g;

  function linkify(parent, text) {
    var last = 0, m;
    URL.lastIndex = 0;
    while ((m = URL.exec(text))) {
      var url = m[0].replace(/[.,;:!?)\]]+$/, '');
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.href = url; a.textContent = url.replace(/^https?:\/\//, '');
      a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
      parent.appendChild(a);
      last = m.index + url.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  /* découpe une ligne : visit(genre, texte), genre = '' | 'code' | 'strong'. Un signe sans son jumeau reste tel quel. */
  function spans(text, visit) {
    var from = 0, i = 0, end, n;
    function cut(kind, inner, next) {
      if (i > from) visit('', text.slice(from, i));
      visit(kind, inner);
      from = i = next;
    }
    while (i < text.length) {
      if (text[i] === '`') {
        n = 1;
        while (text[i + n] === '`') n++;
        end = text.indexOf(text.substr(i, n), i + n);
        if (end > 0) cut('code', text.slice(i + n, end), end + n); else i += n;
      } else if (text[i] === '*' && text[i + 1] === '*') {
        end = text.indexOf('**', i + 2);
        /* « 2**3 » ou « a ** b » ne sont pas du gras */
        var opens = !/[\p{L}\p{N}*]/u.test(text[i - 1] || ' ') && /[^\s*]/.test(text[i + 2] || ' ');
        if (opens && end > 0 && /\S/.test(text[end - 1])) cut('strong', text.slice(i + 2, end), end + 2); else i += 2;
      } else i++;
    }
    if (from < text.length) visit('', text.slice(from));
  }
  function inline(parent, text) {
    spans(text, function (kind, part) {
      var to = kind ? parent.appendChild(document.createElement(kind)) : parent;
      if (kind === 'strong') inline(to, part); else linkify(to, part);
    });
  }
  /* la ligne sans ses signes, pour un extrait */
  function plain(text) {
    var out = '';
    spans(String(text || ''), function (kind, part) { out += kind === 'strong' ? plain(part) : part; });
    return out;
  }

  /* pour chaque ligne : 0 = texte, 1 = dans un bloc ```, 2 = la ligne ``` elle-même (cachée) ; un bloc jamais fermé reste du texte */
  var FENCE = /^\s*```[^`]*$/;
  function fences(lines) {
    var kind = lines.map(function () { return 0; }), open = -1;
    lines.forEach(function (ln, i) {
      if (!FENCE.test(ln)) return;
      if (open < 0) { open = i; return; }
      for (var k = open + 1; k < i; k++) kind[k] = 1;
      kind[open] = kind[i] = 2; open = -1;
    });
    return kind;
  }

  /* les agents coupent leurs phrases : un gras ouvert sur une ligne et fermé sur la suivante est fermé puis rouvert, à l'écran seulement */
  function bolds(text) { var n = 0; spans(text, function (kind) { if (kind === 'strong') n++; }); return n; }
  function joinBold(lines, kind) {
    var out = lines.slice();
    for (var i = 0; i + 1 < out.length; i++) {
      var a = out[i].replace(/\s+$/, ''), b = out[i + 1];
      if (kind[i] || kind[i + 1] || a.indexOf('**') < 0 || b.indexOf('**') < 0 || CHECK.test(b) || HEAD.test(b)) continue;
      var again = b.replace(/\S/, '**$&');
      if (bolds(a + '**') > bolds(a) && bolds(again) > bolds(b)) { out[i] = a + '**'; out[i + 1] = again; }
    }
    return out;
  }

  /* « fait / total » des cases d'un texte (0, 0 s'il n'y en a pas) */
  function progress(text) {
    var done = 0, total = 0;
    var lines = String(text || '').split('\n'), kind = fences(lines);
    lines.forEach(function (ln, i) {
      var m = !kind[i] && CHECK.exec(ln);
      if (m) { total++; if (m[2] !== ' ') done++; }
    });
    return [done, total];
  }

  /* remplit `box` avec le texte ; onChange(nouveauTexte) quand une case est cochée (null = lecture seule) ;
     max = lignes affichées (une carte du mur n'en montre que le début, inutile d'en construire mille) */
  function body(box, text, onChange, max) {
    box.textContent = '';
    var lines = String(text || '').split('\n'), kind = fences(lines);
    joinBold(lines, kind).slice(0, max || lines.length).forEach(function (ln, i) {
      if (kind[i] === 2) return;
      var row = document.createElement('div');
      if (kind[i]) {
        row.className = 'nl cd';
        linkify(row, ln || ' ');
        box.appendChild(row);
        return;
      }
      var m = CHECK.exec(ln);
      if (!m) {
        var head = HEAD.test(ln);
        row.className = head ? 'nl hd' : 'nl';
        inline(row, (head ? ln.replace(HEAD, '') : ln) || ' ');
        box.appendChild(row);
        return;
      }
      row.className = 'ck' + (m[2] !== ' ' ? ' done' : '');
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = m[2] !== ' '; cb.disabled = !onChange;
      cb.setAttribute('aria-label', plain(m[4]));
      cb.addEventListener('change', function () {
        var next = lines.slice();
        next[i] = lines[i].replace(CHECK, function (all, a, b, c, d) { return a + (cb.checked ? 'x' : ' ') + c + d; });
        onChange(next.join('\n'));
      });
      var span = document.createElement('span');
      inline(span, m[4]);
      row.appendChild(cb); row.appendChild(span);
      box.appendChild(row);
    });
  }

  /* un clic sur une case ou un lien ne doit pas saisir la carte pour la déplacer */
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('.note .nb input, .note .nb a')) e.stopPropagation();
  }, true);

  /* fiche : « + case » insère une ligne à cocher là où est le curseur */
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('fCheck'), ta = document.getElementById('fBody');
    if (!btn || !ta) return;
    btn.addEventListener('click', function () {
      if (ta.disabled) return;
      var at = ta.selectionStart || ta.value.length, before = ta.value.slice(0, at);
      var add = (before && !before.endsWith('\n') ? '\n' : '') + '- [ ] ';
      ta.value = before + add + ta.value.slice(at);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = at + add.length;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  /* « Réseau » et « reseau » se valent ; une note répond si elle contient tous les mots, dans n'importe quel ordre */
  function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function finder(q) {
    var want = fold(q).split(/\s+/).filter(Boolean);
    var f = function (n) { var all = fold(n.title + ' ' + n.body + ' ' + n.tag); return want.every(function (w) { return all.indexOf(w) >= 0; }); };
    f.empty = !want.length; f.words = want;
    return f;
  }
  window.ndsText = { fold: fold, finder: finder, body: body, plain: plain, progress: progress };
})();
