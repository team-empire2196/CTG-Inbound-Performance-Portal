/* blob.js - liquid-metal blob on the login page. Press / click / tap anywhere: a blob appears there,
 * follows the pointer while held, stretches and sloshes with the movement, and bursts into droplets
 * when released. Shading is environment-style (reflected sky, horizon and ground that bend with the
 * motion, contact shadow, rim darkening, sharp specular). STYLE: 'chrome' | 'jelly' | 'pearl' | 'ink'. */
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

  var N = 56, TAU = Math.PI * 2;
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

  // physics: a ring of springy points; they bulge toward the direction of travel (stretch) and ring
  // back with damping (slosh) when the pointer stops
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
      var target = b.R * scale * (1 + 0.36 * b.sp * Math.max(0, al) - 0.1 * b.sp * Math.max(0, -al) + 0.025 * Math.sin(t * 3 + i * 0.9));
      b.vel[i] = (b.vel[i] + (target - b.rad[i]) * 0.16) * 0.86;
      b.rad[i] = Math.max(0, b.rad[i] + b.vel[i]);
    }
  }

  function outlinePath(b) {
    var pts = [];
    for (var i = 0; i < N; i++) { var a = i / N * TAU; pts.push([b.x + Math.cos(a) * b.rad[i], b.y + Math.sin(a) * b.rad[i]]); }
    var n = pts.length; ctx.beginPath();
    ctx.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (var j = 0; j < n; j++) { var p = pts[j], q = pts[(j + 1) % n]; ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    ctx.closePath();
  }

  // contact shadow under the blob: a soft dark pool, squashed when the blob is moving fast
  function shadow(x, y, R, sp) {
    var sy = y + R * 0.92, rx = R * (0.95 + 0.35 * sp), ry = R * 0.2;
    ctx.save(); ctx.translate(x, sy); ctx.scale(1, ry / rx);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, 'rgba(0,0,0,.34)'); g.addColorStop(0.6, 'rgba(0,0,0,.14)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill(); ctx.restore();
  }

  // the body: reflections are laid out along the motion axis, so they bend and slide as the blob moves
  function paintBody(style, x, y, R, ang, sp, withPath) {
    ctx.save();
    withPath(); ctx.clip();
    var ax = Math.cos(ang + Math.PI / 2) * R * 1.2, ay = Math.sin(ang + Math.PI / 2) * R * 1.2, g;
    if (style === 'chrome') {
      // reflected environment: bright sky, dark horizon band, mid ground, bright bounce, dark floor
      g = ctx.createLinearGradient(x - ax, y - ay, x + ax, y + ay);
      g.addColorStop(0, '#f8fbff'); g.addColorStop(0.2, '#cfd6df'); g.addColorStop(0.4, '#5b636e');
      g.addColorStop(0.47, '#14171c'); g.addColorStop(0.53, '#2a2f37'); g.addColorStop(0.62, '#9ba4ae');
      g.addColorStop(0.74, '#ffffff'); g.addColorStop(0.86, '#6e7682'); g.addColorStop(1, '#1b1e24');
    } else if (style === 'jelly') {
      g = ctx.createLinearGradient(x - ax, y - ay, x + ax, y + ay);
      g.addColorStop(0, 'rgba(255,190,240,.85)'); g.addColorStop(0.45, 'rgba(160,70,190,.8)'); g.addColorStop(0.8, 'rgba(78,22,96,.88)'); g.addColorStop(1, 'rgba(40,10,50,.9)');
    } else if (style === 'pearl') {
      g = ctx.createLinearGradient(x - ax, y - ay, x + ax, y + ay);
      g.addColorStop(0, '#fff6fb'); g.addColorStop(0.25, '#e4d9ff'); g.addColorStop(0.45, '#cdeefe'); g.addColorStop(0.65, '#fbe3f1'); g.addColorStop(0.85, '#dff7ea'); g.addColorStop(1, '#f2e8f7');
    } else { // ink
      g = ctx.createLinearGradient(x - ax, y - ay, x + ax, y + ay);
      g.addColorStop(0, '#2c2638'); g.addColorStop(0.42, '#0d0a12'); g.addColorStop(0.5, '#23304a'); g.addColorStop(0.6, '#07050a'); g.addColorStop(1, '#16121c');
    }
    ctx.fillStyle = g; ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    // volume: darker rim (fresnel-like) and a soft light on the far side
    var rim = ctx.createRadialGradient(x, y, R * 0.45, x, y, R * 1.08);
    rim.addColorStop(0, 'rgba(0,0,0,0)'); rim.addColorStop(0.8, 'rgba(0,0,0,.12)');
    rim.addColorStop(1, style === 'pearl' ? 'rgba(120,90,140,.25)' : 'rgba(0,0,0,.5)');
    ctx.fillStyle = rim; ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    var lit = ctx.createRadialGradient(x + R * 0.45, y + R * 0.5, 0, x + R * 0.45, y + R * 0.5, R * 0.55);
    lit.addColorStop(0, style === 'ink' ? 'rgba(120,150,220,.35)' : 'rgba(255,255,255,.35)'); lit.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lit; ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    if (style === 'jelly') { // subsurface glow
      var sss = ctx.createRadialGradient(x, y, 0, x, y, R * 0.9);
      sss.addColorStop(0, 'rgba(255,200,250,.45)'); sss.addColorStop(1, 'rgba(255,200,250,0)');
      ctx.fillStyle = sss; ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    }
    if (style === 'pearl') { // iridescent sheen
      var irid = ctx.createLinearGradient(x - R, y - R * 0.6, x + R, y + R * 0.6);
      irid.addColorStop(0, 'rgba(120,220,255,.35)'); irid.addColorStop(0.5, 'rgba(255,150,220,.1)'); irid.addColorStop(1, 'rgba(160,255,200,.35)');
      ctx.fillStyle = irid; ctx.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    }
    ctx.restore();
    // specular glints (sharp, bright) and a soft secondary glint
    ctx.save();
    ctx.fillStyle = style === 'ink' ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.95)';
    ctx.shadowColor = 'rgba(255,255,255,.7)'; ctx.shadowBlur = R * 0.12;
    ctx.beginPath(); ctx.ellipse(x - R * 0.32, y - R * 0.4, R * 0.2, R * 0.11, -0.7, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(x + R * 0.38, y + R * 0.42, R * 0.1, R * 0.05, -0.7, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawBlob(b) {
    shadow(b.x, b.y, b.R * (1 - b.shrink), b.sp);
    var sp = b.sp, ang = b.ang;
    paintBody(STYLE, b.x, b.y, b.R, ang, sp, function () { outlinePath(b); });
  }
  function drawDrops() {
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i]; ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, d.life * 1.2));
      var r = Math.max(0.5, d.r * (0.6 + 0.4 * d.life));
      paintBody(STYLE, d.x, d.y, r, 0, 0, function () { ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, TAU); });
      ctx.restore();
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
