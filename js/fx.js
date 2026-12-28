/* fx.js - live background animations (canvas, no library). Modes: net (connected nodes), bubbles, waves, streaks, rise (sparkles).
 * One animation loop for everything, ~25 fps on phones, paused when the tab is hidden, off for "reduced motion". */
(function () {
  'use strict';
  var G = window.GX || (window.GX = {}), reduce = matchMedia('(prefers-reduced-motion:reduce)').matches, list = [], last = 0, running = false;
  var small = function () { return innerWidth < 700; };
  var PAL_L = ['104,38,125', '38,194,217', '141,198,63'], PAL_D = ['255,255,255', '38,194,217', '141,198,63'];
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function init(f) {
    var n, i; f.p = [];
    if (f.mode === 'net') { n = Math.round(f.w * f.h / (small() ? 16000 : 11000)); for (i = 0; i < n; i++) f.p.push({ x: rnd(0, f.w), y: rnd(0, f.h), vx: rnd(-.3, .3), vy: rnd(-.3, .3), r: rnd(1.2, 2.6), c: i % 3 }); }
    else if (f.mode === 'bubbles') { n = small() ? 16 : 30; for (i = 0; i < n; i++) f.p.push({ x: rnd(0, f.w), y: rnd(0, f.h), r: rnd(6, 34), s: rnd(.15, .6), ph: rnd(0, 6.28), c: i % 3 }); }
    else if (f.mode === 'streaks') { n = small() ? 14 : 28; for (i = 0; i < n; i++) f.p.push({ x: rnd(0, f.w), y: rnd(-f.h, f.h), l: rnd(60, 200), s: rnd(1.2, 3.4), c: i % 3 }); }
    else if (f.mode === 'rise') { n = small() ? 45 : 90; for (i = 0; i < n; i++) f.p.push({ x: rnd(0, f.w), y: rnd(0, f.h), r: rnd(.6, 2.4), s: rnd(.3, 1.2), ph: rnd(0, 6.28), c: i % 3 }); }
  }
  function size(f) {
    var d = Math.min(devicePixelRatio || 1, 1.5), r = f.host === document.body ? { width: innerWidth, height: innerHeight } : f.host.getBoundingClientRect();
    f.w = Math.max(1, r.width); f.h = Math.max(1, r.height); f.cv.width = f.w * d; f.cv.height = f.h * d; f.ctx.setTransform(d, 0, 0, d, 0, 0); init(f);
  }
  function col(f, i, a) { return 'rgba(' + (f.dark ? PAL_D : PAL_L)[i] + ',' + a + ')'; }

  function draw(f, t) {
    var c = f.ctx, p = f.p, i, j, q, d, k = f.a == null ? 1 : f.a; c.clearRect(0, 0, f.w, f.h);
    if (f.mode === 'net') {
      var D = small() ? 95 : 130;
      for (i = 0; i < p.length; i++) {
        q = p[i]; q.x += q.vx; q.y += q.vy; if (q.x < 0 || q.x > f.w) q.vx *= -1; if (q.y < 0 || q.y > f.h) q.vy *= -1;
        for (j = i + 1; j < p.length; j++) { d = Math.hypot(q.x - p[j].x, q.y - p[j].y); if (d < D) { c.strokeStyle = col(f, 1, (1 - d / D) * .22 * k); c.lineWidth = 1; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(p[j].x, p[j].y); c.stroke(); } }
      }
      for (i = 0; i < p.length; i++) { q = p[i]; c.fillStyle = col(f, q.c, (.35 + .25 * Math.sin(t / 700 + i)) * k); c.beginPath(); c.arc(q.x, q.y, q.r, 0, 6.283); c.fill(); }
      var pu = (t / 2600) % 1, g = c.createRadialGradient(f.w * .5, f.h * .35, 0, f.w * .5, f.h * .35, f.h * (.15 + pu * .7)); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.85, col(f, 1, .0)); g.addColorStop(1, col(f, 1, .06 * (1 - pu) * k)); c.fillStyle = g; c.fillRect(0, 0, f.w, f.h);
    } else if (f.mode === 'bubbles') {
      for (i = 0; i < p.length; i++) {
        q = p[i]; q.y -= q.s; q.x += Math.sin(t / 1400 + q.ph) * .4; if (q.y < -q.r * 2) { q.y = f.h + q.r * 2; q.x = rnd(0, f.w); }
        var gr = c.createRadialGradient(q.x - q.r * .35, q.y - q.r * .35, q.r * .1, q.x, q.y, q.r); gr.addColorStop(0, col(f, 0, .20 * k)); gr.addColorStop(1, col(f, q.c, .05 * k));
        c.fillStyle = gr; c.beginPath(); c.arc(q.x, q.y, q.r, 0, 6.283); c.fill(); c.strokeStyle = col(f, q.c, .22 * k); c.lineWidth = 1; c.stroke();
      }
    } else if (f.mode === 'waves') {
      for (j = 0; j < 4; j++) {
        c.beginPath(); c.moveTo(0, f.h);
        for (i = 0; i <= f.w; i += 12) c.lineTo(i, f.h * (.62 + j * .08) + Math.sin(i / (90 + j * 40) + t / (1300 - j * 180) + j) * (16 + j * 7));
        c.lineTo(f.w, f.h); c.closePath(); var wg = c.createLinearGradient(0, f.h * .6, 0, f.h); wg.addColorStop(0, col(f, j % 3, .10 * k)); wg.addColorStop(1, col(f, (j + 1) % 3, .02 * k)); c.fillStyle = wg; c.fill();
      }
      for (i = 0; i < 18; i++) { var xx = (i * 53 + t / 30) % f.w, yy = f.h * .3 + Math.sin(t / 900 + i * 1.7) * f.h * .18; c.fillStyle = col(f, i % 3, .25 * k); c.beginPath(); c.arc(xx, yy, 1.8, 0, 6.283); c.fill(); }
    } else if (f.mode === 'streaks') {
      for (i = 0; i < p.length; i++) {
        q = p[i]; q.y += q.s; if (q.y - q.l > f.h) { q.y = -10; q.x = rnd(0, f.w); }
        var sg = c.createLinearGradient(q.x, q.y - q.l, q.x, q.y); sg.addColorStop(0, col(f, q.c, 0)); sg.addColorStop(1, col(f, q.c, .38 * k)); c.strokeStyle = sg; c.lineWidth = 1.6; c.beginPath(); c.moveTo(q.x, q.y - q.l); c.lineTo(q.x, q.y); c.stroke();
        c.fillStyle = col(f, q.c, .6 * k); c.beginPath(); c.arc(q.x, q.y, 2, 0, 6.283); c.fill();
      }
    } else if (f.mode === 'rise') {
      for (i = 0; i < p.length; i++) { q = p[i]; q.y -= q.s; q.x += Math.sin(t / 900 + q.ph) * .3; if (q.y < -4) { q.y = f.h + 4; q.x = rnd(0, f.w); } c.fillStyle = col(f, q.c, (.25 + .5 * Math.abs(Math.sin(t / 500 + q.ph))) * k); c.beginPath(); c.arc(q.x, q.y, q.r, 0, 6.283); c.fill(); }
    }
  }
  function loop(t) {
    if (!list.length || document.hidden) { running = false; return; }
    requestAnimationFrame(loop);
    if (t - last < (small() ? 40 : 22)) return; last = t;
    for (var i = list.length - 1; i >= 0; i--) {
      var f = list[i];
      if (!f.host.isConnected) { list.splice(i, 1); continue; }
      if (f.host !== document.body && (f.host.hidden || !f.host.offsetParent && getComputedStyle(f.host).position !== 'fixed')) continue;
      if (f.host === document.body) { var app = document.getElementById('app'); if (!app || app.hidden) continue; }
      if (f.host !== document.body) { var r = f.host.getBoundingClientRect(); if (Math.abs(r.width - f.w) > 2 || Math.abs(r.height - f.h) > 2) size(f); }
      draw(f, t);
    }
  }
  function kick() { if (!running && list.length && !reduce) { running = true; requestAnimationFrame(loop); } }

  /* mount(host, mode, {dark, a}) -> the fx object; host = any positioned element (canvas fills it) or document.body (fixed, behind the app) */
  function mount(host, mode, o) {
    if (reduce) return null; o = o || {};
    var cv = document.createElement('canvas'), f = { host: host, cv: cv, ctx: cv.getContext('2d'), mode: mode, dark: !!o.dark, a: o.a };
    cv.className = 'fx-cv' + (host === document.body ? ' fx-app' : ''); cv.setAttribute('aria-hidden', 'true'); host.insertBefore(cv, host.firstChild);
    size(f); list.push(f); kick(); return f;
  }
  function setMode(f, mode) { if (f && f.mode !== mode) { f.mode = mode; init(f); } }
  addEventListener('resize', function () { list.forEach(size); });
  document.addEventListener('visibilitychange', kick);

  /* page -> mode for the app background (a different motion on different pages) */
  var PG = { overview: 'net', t: 'net', tl: 'net', perf: 'bubbles', d: 'bubbles', callback: 'waves', requests: 'waves', voice: 'waves', observe: 'streaks', audit: 'streaks' }, appFx = null;
  function pgChange() { var m = PG[document.body.dataset.pg]; if (!m) return; if (!appFx) appFx = mount(document.body, m, { dark: false, a: 1 }); else setMode(appFx, m); }
  new MutationObserver(pgChange).observe(document.body, { attributes: true, attributeFilter: ['data-pg'] });
  G.fx = { mount: mount, setMode: setMode };
  // login page (dark gradient): connected nodes; mounted once
  var lg = document.querySelector('.login-bg'); if (lg && !(window.matchMedia && window.matchMedia('(max-width:600px)').matches)) mount(lg.parentNode, 'net', { dark: true, a: 2.2 });
})();
