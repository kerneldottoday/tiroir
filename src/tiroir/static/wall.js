/* Le mur : zoom, déplacement, gestes (souris, doigts) et petite carte. app.js garde les notes ; le mur les lit et prévient
   par « env » (note touchée, déplacée, double-clic dans le vide…). */
(function () {
  'use strict';
  var NOTE_W = 232, NOTE_H = 150, MINK = 0.15, MAXK = 2.5;
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  window.ndsWall = function (env) {
  var board = env.board, world = env.world, mini = env.mini, view = { x: 40, y: 40, k: 1 }, anim = 0;
  var $ = function (id) { return document.getElementById(id); };
  /* ---------- vue : zoom, déplacement ---------- */
  function applyView() {
    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.k + ')';
    var g = 24 * view.k;
    board.style.backgroundSize = g + 'px ' + g + 'px';
    board.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
    $('zLab').textContent = Math.round(view.k * 100) + '%';
    drawMini();
    clearTimeout(applyView.t);
    var key = 'tiroir-view:' + env.place();
    applyView.t = setTimeout(function () { try { localStorage.setItem(key, JSON.stringify(view)); } catch (e) {} }, 400);
  }
  function zoomAt(cx, cy, f) {
    var r = board.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
    var k = clamp(view.k * f, MINK, MAXK);
    view.x = px - (px - view.x) * (k / view.k); view.y = py - (py - view.y) * (k / view.k); view.k = k;
    applyView();
  }
  function animateTo(t, ms) {
    cancelAnimationFrame(anim);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !ms) { view = t; applyView(); return; }
    var s = { x: view.x, y: view.y, k: view.k }, t0 = performance.now();
    (function step(now) {
      var p = clamp((now - t0) / ms, 0, 1), e = 1 - Math.pow(1 - p, 3);
      view = { x: s.x + (t.x - s.x) * e, y: s.y + (t.y - s.y) * e, k: s.k + (t.k - s.k) * e };
      applyView();
      if (p < 1) anim = requestAnimationFrame(step);
    })(t0);
  }
  function focusNote(id) {
    var n = env.notes.get(id); if (!n) return;
    var r = board.getBoundingClientRect(), k = clamp(Math.max(view.k, 0.9), MINK, 1.4);
    animateTo({ x: r.width / 2 - (n.x + NOTE_W / 2) * k, y: r.height / 2 - (n.y + NOTE_H / 2) * k, k: k }, 320);
  }
  function bounds() {
    var vis = env.visible();
    if (!vis.length) return null;
    var a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    vis.forEach(function (n) { a = Math.min(a, n.x); b = Math.min(b, n.y); c = Math.max(c, n.x + NOTE_W); d = Math.max(d, n.y + NOTE_H); });
    return { x0: a, y0: b, x1: c, y1: d };
  }
  function fitAll(anim_) {
    var bb = bounds(), r = board.getBoundingClientRect();
    if (!bb) { animateTo({ x: 40, y: 40, k: 1 }, anim_ === false ? 0 : 300); return; }
    var pad = 70, w = bb.x1 - bb.x0, h = bb.y1 - bb.y0;
    var k = clamp(Math.min((r.width - pad * 2) / w, (r.height - pad * 2) / h), MINK, 1.2);
    animateTo({ x: r.width / 2 - (bb.x0 + w / 2) * k, y: r.height / 2 - (bb.y0 + h / 2) * k, k: k }, anim_ === false ? 0 : 300);
  }
  function worldPoint(cx, cy) { var r = board.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; }

  /* ---------- gestes ---------- */
  var ptrs = new Map(), drag = null, pinch = null, dragId = null;
  board.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.hint')) return;
    cancelAnimationFrame(anim);
    try { board.setPointerCapture(e.pointerId); } catch (x) {}
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      var p = Array.from(ptrs.values());
      pinch = { d0: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1, k0: view.k,
                mid: { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }, w: null };
      pinch.w = worldPoint(pinch.mid.x, pinch.mid.y);
      if (dragId) { env.els.get(dragId) && env.els.get(dragId).classList.remove('drag'); dragId = null; }
      drag = null; return;
    }
    var noteEl = e.target.closest('.note');
    if (noteEl && !env.readOnly()) {
      var id = noteEl.dataset.id, n = env.notes.get(id);
      drag = { type: 'note', id: id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
    } else if (noteEl) {
      drag = { type: 'tap', id: noteEl.dataset.id, sx: e.clientX, sy: e.clientY, moved: false };
    } else {
      drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    }
  });
  board.addEventListener('pointermove', function (e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) {
      var p = Array.from(ptrs.values());
      var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
      var mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2, r = board.getBoundingClientRect();
      var k = clamp(pinch.k0 * d / pinch.d0, MINK, MAXK);
      view.k = k; view.x = mx - r.left - pinch.w.x * k; view.y = my - r.top - pinch.w.y * k;
      applyView(); return;
    }
    if (!drag) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      if (drag.type === 'note') { dragId = drag.id; var el = env.els.get(drag.id); el.classList.add('drag'); var n0 = env.notes.get(drag.id); n0.z = env.topZ(); el.style.zIndex = n0.z; }
      if (drag.type === 'pan') board.classList.add('panning');
    }
    if (!drag.moved) return;
    if (drag.type === 'note') {
      var n = env.notes.get(drag.id);
      n.x = Math.round(drag.ox + dx / view.k); n.y = Math.round(drag.oy + dy / view.k);
      var el2 = env.els.get(drag.id); el2.style.left = n.x + 'px'; el2.style.top = n.y + 'px';
      drawMini(); env.dragged();
    } else if (drag.type === 'pan') {
      view.x = drag.vx + dx; view.y = drag.vy + dy; applyView();
    }
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (pinch) { if (ptrs.size < 2) pinch = null; drag = null; return; }
    var d = drag; drag = null;
    board.classList.remove('panning');
    if (!d) return;
    if (d.type === 'note') {
      var el = env.els.get(d.id); el && el.classList.remove('drag'); dragId = null;
      if (d.moved) { var n = env.notes.get(d.id); if (n) env.moved(d.id, n); }
      else if (e.type === 'pointerup') env.tap(d.id);
    } else if (d.type === 'tap') {
      if (!d.moved && e.type === 'pointerup') env.tap(d.id);
    } else if (d.type === 'pan' && !d.moved && e.type === 'pointerup') {
      env.blank();
    }
  }
  board.addEventListener('pointerup', endPtr);
  board.addEventListener('pointercancel', endPtr);
  board.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016)));
  }, { passive: false });
  board.addEventListener('dblclick', function (e) {
    if (e.target.closest('.note') || e.target.closest('.hint')) return;
    var p = worldPoint(e.clientX, e.clientY);
    env.create(p.x - NOTE_W / 2, p.y - 30);
  });

  /* ---------- carte ---------- */
  function drawMini() {
    var c = mini, r = c.getBoundingClientRect(); if (!r.width) return;
    var dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    var g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    var cs = getComputedStyle(document.documentElement), css = function (v) { return cs.getPropertyValue(v).trim() || '#888'; };
    var br = board.getBoundingClientRect();
    var vx0 = -view.x / view.k, vy0 = -view.y / view.k, vw = br.width / view.k, vh = br.height / view.k;
    var bb = bounds() || { x0: vx0, y0: vy0, x1: vx0 + vw, y1: vy0 + vh };
    var x0 = Math.min(bb.x0, vx0) - 40, y0 = Math.min(bb.y0, vy0) - 40, x1 = Math.max(bb.x1, vx0 + vw) + 40, y1 = Math.max(bb.y1, vy0 + vh) + 40;
    var s = Math.min(r.width / (x1 - x0), r.height / (y1 - y0));
    var ox = (r.width - (x1 - x0) * s) / 2, oy = (r.height - (y1 - y0) * s) / 2;
    mini._m = { x0: x0, y0: y0, s: s, ox: ox, oy: oy };
    var colors = { todo: css('--accent'), doing: css('--warn'), done: css('--ok'), info: css('--t3') };
    env.visible().forEach(function (n) {
      g.fillStyle = colors[n.status]; g.globalAlpha = n.id === env.selected() ? 1 : 0.8;
      g.fillRect(ox + (n.x - x0) * s, oy + (n.y - y0) * s, Math.max(4, NOTE_W * s), Math.max(3, NOTE_H * s * 0.8));
    });
    g.globalAlpha = 1; g.strokeStyle = css('--disp'); g.lineWidth = 1;
    g.strokeRect(ox + (vx0 - x0) * s + .5, oy + (vy0 - y0) * s + .5, vw * s, vh * s);
  }
  function miniGo(e) {
    var m = mini._m; if (!m) return;
    var r = mini.getBoundingClientRect();
    var wx = (e.clientX - r.left - m.ox) / m.s + m.x0, wy = (e.clientY - r.top - m.oy) / m.s + m.y0;
    var br = board.getBoundingClientRect();
    view.x = br.width / 2 - wx * view.k; view.y = br.height / 2 - wy * view.k; applyView();
  }
  var miniDown = false;
  mini.addEventListener('pointerdown', function (e) { miniDown = true; mini.setPointerCapture(e.pointerId); miniGo(e); });
  mini.addEventListener('pointermove', function (e) { if (miniDown) miniGo(e); });
  mini.addEventListener('pointerup', function () { miniDown = false; });
  /* vue gardée dans ce navigateur pour chaque mur ; false s'il n'y en a pas */
  function restoreView(sv) {
    if (!sv || !isFinite(sv.x) || !isFinite(sv.y) || !isFinite(sv.k)) return false;
    view = { x: sv.x, y: sv.y, k: clamp(sv.k, MINK, MAXK) }; applyView();
    return true;
  }
  function center() { var r = board.getBoundingClientRect(); return worldPoint(r.left + r.width / 2, r.top + r.height / 2); }
  $('btnFit').addEventListener('click', function () { fitAll(); });
  $('zIn').addEventListener('click', function () { var r = board.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); });
  $('zOut').addEventListener('click', function () { var r = board.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); });
  $('z1').addEventListener('click', function () { var r = board.getBoundingClientRect(), c = center(); animateTo({ x: r.width / 2 - c.x, y: r.height / 2 - c.y, k: 1 }, 220); });
  return { apply: applyView, fit: fitAll, focus: focusNote, draw: drawMini, center: center, restore: restoreView,
           dragging: function () { return dragId; }, width: NOTE_W };
  };
})();
