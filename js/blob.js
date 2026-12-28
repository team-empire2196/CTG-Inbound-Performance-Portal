/* blob.js - liquid-metal blob on the login page. Press / click / tap anywhere: a blob appears there,
 * follows the pointer while held, stretches and sloshes with the movement, and bursts into droplets
 * when released. STYLE: 'chrome' | 'jelly' | 'pearl' | 'ink'. Pure canvas, never blocks the form. */
(function () {
  'use strict';
  var STYLE = 'chrome';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cv = document.createElement('canvas');
  cv.id = 'blobCv'; cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60';
  document.body.appendChild(cv);
  var ctx = cv.getContext('2d'), dpr = 1, W = 0, H = 0;
  function size() { dpr = Math.min(2, window.devicePixelRatio || 1); W = window.innerWidth; H = window.innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  size(); window.addEventListener('resize', size);

  var N = 40, TAU = Math.PI * 2;
  var blob = null, drops = [], raf = 0;

  function loginOpen() { var l = document.getElementById('login'); return !!l && !l.hidden; }
  function newBlob(x, y) {
    var R = Math.min(46, Math.max(28, W * 0.085)), b = { x: x, y: y, tx: x, ty: y, vx: 0, vy: 0, R: R, rad: [], vel: [], sp: 0, ang: 0, pressed: true, shrink: 0, bulge: 1, seed: Math.random() * 100 };
    for (var i = 0; i < N; i++) { b.rad.push(R); b.vel.push(0); }
    return b;
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function down(e) {
    if (!loginOpen()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    blob = newBlob(e.clientX, e.clientY); kick();
  }
  function move(e) { if (blob && blob.pressed) { blob.tx = e.clientX; blob.ty = e.clientY; } }
  function up() { if (!blob || !blob.pressed) return; blob.pressed = false; burst(blob); }

  function burst(b) {
    var n = 14 + Math.floor(Math.random() * 6);
    for (var k = 0; k < n; k++) {
      var a = Math.random() * TAU, s = 2 + Math.random() * 5, r = b.R * (0.07 + Math.random() * 0.12);
      drops.push({ x: b.x + Math.cos(a) * b.R * 0.6, y: b.y + Math.sin(a) * b.R * 0.6, vx: Math.cos(a) * s + b.vx * 0.6, vy: Math.sin(a) * s + b.vy * 0.6 - 1.2, r: r, life: 1, dec: 0.016 + Math.random() * 0.014 });
    }
    b.bulge = 1.25;
  }

  // physics: the blob chases the pointer with a spring; its outline is a ring of springy points that
  // bulge toward the direction of travel, so it stretches on the move and sloshes back when it stops
  function step(b) {
    var dx = b.tx - b.x, dy = b.ty - b.y;
    b.vx = (b.vx + dx * 0.09) * 0.78; b.vy = (b.vy + dy * 0.09) * 0.78;
    b.x += b.vx; b.y += b.vy;
    var sp = Math.hypot(b.vx, b.vy);
    if (sp > 0.4) b.ang = Math.atan2(b.vy, b.vx);
    b.sp += (Math.min(1, sp / 12) - b.sp) * 0.2;
    if (!b.pressed) b.shrink = Math.min(1, b.shrink + 0.075);
    if (b.bulge > 1) b.bulge = Math.max(1, b.bulge - 0.04);
    var t = performance.now() / 1000 + b.seed, scale = (1 - b.shrink) * b.bulge;
    for (var i = 0; i < N; i++) {
      var a = i / N * TAU, al = Math.cos(a - b.ang);
      var target = b.R * scale * (1 + 0.42 * b.sp * Math.max(0, al) - 0.12 * b.sp * Math.max(0, -al) + 0.04 * Math.sin(t * 3 + i * 0.9));
      b.vel[i] = (b.vel[i] + (target - b.rad[i]) * 0.16) * 0.86;
      b.rad[i] = Math.max(0, b.rad[i] + b.vel[i]);
    }
  }

  function fillFor(style, x, y, R) {
    var g;
    if (style === 'jelly') {
      g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R * 1.1);
      g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(0.35, 'rgba(199,120,230,.8)'); g.addColorStop(0.75, 'rgba(104,38,125,.75)'); g.addColorStop(1, 'rgba(58,18,73,.85)');
    } else if (style === 'pearl') {
      g = ctx.createRadialGradient(x - R * 0.25, y - R * 0.3, R * 0.05, x, y, R * 1.05);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#f6eefb'); g.addColorStop(0.75, '#d8ecf7'); g.addColorStop(1, '#f7e3ef');
    } else if (style === 'ink') {
      g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.35, R * 0.05, x, y, R * 1.05);
      g.addColorStop(0, '#3b3146'); g.addColorStop(0.5, '#120a1a'); g.addColorStop(1, '#030206');
    } else { // chrome
      g = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.18, '#8e96a0'); g.addColorStop(0.38, '#2a2e35'); g.addColorStop(0.5, '#c9d0d8'); g.addColorStop(0.66, '#f4f6f8'); g.addColorStop(0.82, '#6b727c'); g.addColorStop(1, '#1d2026');
    }
    return g;
  }
  function outline(pts) {
    var n = pts.length; ctx.beginPath();
    var m0x = (pts[n - 1][0] + pts[0][0]) / 2, m0y = (pts[n - 1][1] + pts[0][1]) / 2; ctx.moveTo(m0x, m0y);
    for (var i = 0; i < n; i++) { var p = pts[i], q = pts[(i + 1) % n]; ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    ctx.closePath();
  }
  function drawBlob(b) {
    var pts = [];
    for (var i = 0; i < N; i++) { var a = i / N * TAU; pts.push([b.x + Math.cos(a) * b.rad[i], b.y + Math.sin(a) * b.rad[i]]); }
    outline(pts);
    ctx.save();
    if (STYLE === 'jelly') { ctx.shadowColor = 'rgba(104,38,125,.5)'; ctx.shadowBlur = 18; }
    ctx.fillStyle = fillFor(STYLE, b.x, b.y, b.R); ctx.fill();
    ctx.restore();
    // highlights per style
    ctx.save();
    if (STYLE === 'pearl') {
      var gi = ctx.createLinearGradient(b.x - b.R, b.y, b.x + b.R, b.y);
      gi.addColorStop(0, 'rgba(120,220,255,.55)'); gi.addColorStop(0.5, 'rgba(255,150,220,.55)'); gi.addColorStop(1, 'rgba(160,255,200,.55)');
      ctx.strokeStyle = gi; ctx.lineWidth = 2; ctx.stroke();
    }
    if (STYLE === 'chrome') { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(b.x - b.R * 0.3, b.y - b.R * 0.35, b.R * 0.22, b.R * 0.12, -0.6, 0, TAU); ctx.fill(); }
    else { ctx.fillStyle = STYLE === 'ink' ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.ellipse(b.x - b.R * 0.3, b.y - b.R * 0.35, b.R * 0.2, b.R * 0.11, -0.6, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function drawDrops() {
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i]; ctx.save(); ctx.globalAlpha = Math.max(0, d.life);
      ctx.beginPath(); ctx.arc(d.x, d.y, Math.max(0.5, d.r * (0.6 + 0.4 * d.life)), 0, TAU);
      ctx.fillStyle = fillFor(STYLE, d.x, d.y, d.r); ctx.fill(); ctx.restore();
    }
  }
  function updateDrops() {
    for (var i = drops.length - 1; i >= 0; i--) {
      var d = drops[i]; d.vy += 0.25; d.x += d.vx; d.y += d.vy; d.vx *= 0.985; d.life -= d.dec;
      if (d.life <= 0 || d.y > H + 20) drops.splice(i, 1);
    }
  }
  function frame() {
    ctx.clearRect(0, 0, W, H);
    if (blob) {
      step(blob); drawBlob(blob);
      if (!blob.pressed && blob.shrink >= 1) blob = null;
    }
    updateDrops(); drawDrops();
    raf = (blob || drops.length) ? requestAnimationFrame(frame) : 0;
    if (!raf) ctx.clearRect(0, 0, W, H);
  }

  window.addEventListener('pointerdown', down, { passive: true });
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up, { passive: true });
  window.addEventListener('pointercancel', up, { passive: true });
})();
