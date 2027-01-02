/* boot.js - start-up: config, theme, login screen, welcome screen, service worker. */
(function () {
  'use strict';
  var G = window.GX, $ = G.$, esc = G.esc, toast = G.toast;
  var QUOTES = [
    ['Quality is not an act, it is a habit.', 'গুণমান কোনো একদিনের কাজ নয়, এটি একটি অভ্যাস।'],
    ['Every call is a chance to make someone’s day better.', 'প্রতিটি কল একজনের দিন সুন্দর করার সুযোগ।'],
    ['Small improvements every day lead to big results.', 'প্রতিদিনের ছোট উন্নতিই বড় সাফল্য আনে।'],
    ['Great teams are built on trust and consistency.', 'বিশ্বাস আর ধারাবাহিকতাই দারুণ টিম গড়ে।'],
    ['Listen first, then solve.', 'আগে শোনো, তারপর সমাধান করো।']
  ];
  function greeting() {
    var h = new Date().getHours();
    return h < 5 ? ['Good night', 'শুভ রাত্রি'] : h < 12 ? ['Good morning', 'শুভ সকাল'] : h < 17 ? ['Good afternoon', 'শুভ অপরাহ্ণ'] : h < 20 ? ['Good evening', 'শুভ সন্ধ্যা'] : ['Good evening', 'শুভ রাত্রি'];
  }
  function show(id) { ['login', 'welcome'].forEach(function (x) { $('#' + x).hidden = x !== id; }); $('#app').hidden = id !== 'app'; }

  /* ---- welcome photos: assets/photos/<EID>_<n>.jpg. Value = width/height of photo 1, 2, 3 ... ---- */
  var PHOTOS = {"20307666":[1.0],"20308242":[0.676],"20308468":[0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75,0.75],"20308582":[1.0],"20308668":[1.0],"20308880":[1.0],"20308894":[1.0],"20308896":[1.0],"20308978":[1.0],"20309123":[0.562],"20309286":[1.113],"20309402":[1.0],"20309403":[1.0],"20309628":[1.0],"20309669":[1.0],"20309676":[0.75],"20309748":[1.0],"20309751":[1.0],"20309752":[1.0],"20309865":[1.0],"20309940":[1.0]};
  // each login shows the next photo in number order (remembered on this device)
  function nextPhoto(eid) {
    var L = PHOTOS[eid]; if (!L) return null;
    var k = 'gx_photo_' + eid, i = 0;
    try { i = (parseInt(localStorage.getItem(k), 10) || 0) % L.length; localStorage.setItem(k, String(i + 1)); } catch (e) { }
    return { src: 'assets/photos/' + eid + '_' + (i + 1) + '.jpg?v=55', r: L[i] };
  }

  /* ---- 3 second welcome. Three looks: agent / executive (CTG Genex) / creator (Niloy) ---- */
  function letters(str, t0) {
    var i = 0;
    return String(str).split(/\s+/).map(function (w) {
      return '<span class="wd">' + w.split('').map(function (c) { return '<span class="ch" style="animation-delay:' + (t0 + (i++) * 0.035).toFixed(3) + 's">' + esc(c) + '</span>'; }).join('') + '</span>';
    }).join(' ');
  }
  function sparks(cv) {
    var ctx = cv.getContext('2d'), W = cv.width = cv.offsetWidth * 1, H = cv.height = cv.offsetHeight * 1, P = [], st = [], t0 = performance.now(), COL = ['#26c2d9', '#8dc63f', '#ffffff', '#ffd666', '#c58be0'], bursts = [0.25, 1.15, 1.9];
    for (var i = 0; i < 70; i++) st.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.6 + .4, ph: Math.random() * 6.28 });
    function burst(cx, cy) { for (var k = 0; k < 90; k++) { var an = Math.random() * 6.283, sp = Math.random() * 7 + 2; P.push({ x: cx, y: cy, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - 1.5, life: 1, c: COL[k % COL.length], r: Math.random() * 2.6 + 1 }); } }
    var fired = {}, raf;
    (function frame(now) {
      var t = (now - t0) / 1000; ctx.clearRect(0, 0, W, H);
      st.forEach(function (s) { ctx.globalAlpha = .35 + .35 * Math.sin(t * 3 + s.ph); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill(); });
      bursts.forEach(function (b, i) { if (t >= b && !fired[i]) { fired[i] = 1; burst(W * (i === 0 ? .5 : i === 1 ? .22 : .78), H * (i === 0 ? .36 : .3)); } });
      P.forEach(function (p) { p.x += p.vx; p.y += p.vy; p.vy += .12; p.vx *= .985; p.life -= .014; ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); });
      P = P.filter(function (p) { return p.life > 0; });
      if (t < 3.4) raf = requestAnimationFrame(frame);
    })(t0);
    return function () { cancelAnimationFrame(raf); };
  }
  function welcome(user, done) {
    var el = $('#welcome'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var a = user.role === 'agent' ? G.byEid[user.eid] : null, kind = a ? 'agent' : user.role === 'supervisor' ? 'sup' : (user.style === 'creator' ? 'creator' : 'exec');
    var g = greeting(), L = G.db.agents, reg = L.filter(function (x) { return !G.isOjt(x) && x.final != null; });
    var avg = reg.length ? reg.reduce(function (s, x) { return s + x.final; }, 0) / reg.length : 0, mon = G.monthLabel(G.db.month).split(' ')[0];
    function stat(l, v) { return '<div><b>' + esc(v) + '</b><span>' + esc(l) + '</span></div>'; }
    var cn = G.cfg.creditName || 'Md Ariful Mowla Neloy', cr = G.cfg.creditRole || 'Senior Executive';
    var ph = kind === 'agent' ? nextPhoto(user.eid) : null;
    var html = '<div class="w-fx" aria-hidden="true">' + (kind === 'creator' ? '<canvas></canvas><i class="w-flare"></i>' : '<i class="w-ring"></i><i class="w-ring"></i><i class="w-ring"></i>') + '</div><div class="w-box">';
    if (kind === 'agent') {
      html += '<img class="w-logo" src="assets/genex-logo-white.png" alt="Genex">' +
        (ph ? '<div class="wp-stage"><i class="wp-halo"></i><i class="wp-ring"></i><div class="wp-fig wp-agent" style="--r:' + ph.r + '"><img src="' + ph.src + '" alt="' + esc(a.name) + '"><i class="wp-shine"></i></div></div>'
          : '<div class="w-ava"><b>' + esc(G.initials(a.name)) + '</b></div>') + '<div class="w-eyebrow">Welcome to</div>' +
        '<h2 class="w-name">' + letters(a.name, .55) + '</h2><p class="w-greet">' + esc(g[0]) + ' · ' + esc(g[1]) + '</p>' +
        '<div class="w-stats">' + stat('Final score', G.n2(a.final)) + stat('Category', a.cat || '–') + stat('Month', mon) + '</div>';
    } else if (kind === 'sup') {
      var team = L.filter(function (x) { return G.norm(x.tl) === G.norm(user.name); }), tr = team.filter(function (x) { return !G.isOjt(x) && x.final != null; });
      var tavg = tr.length ? tr.reduce(function (s, x) { return s + x.final; }, 0) / tr.length : null;
      html += '<img class="w-logo" src="assets/genex-logo-white.png" alt="Genex"><div class="w-ava"><b>' + esc(G.initials(user.name)) + '</b></div><div class="w-eyebrow">Welcome to</div>' +
        '<h2 class="w-name">' + letters(user.name, .55) + '</h2><div class="w-role">Supervisor · CTG Operations</div><p class="w-greet">' + esc(g[0]) + ' · ' + esc(g[1]) + '</p>' +
        '<div class="w-stats">' + stat('Team members', team.length) + stat('Team avg final', G.n2(tavg)) + stat('Month', mon) + '</div>';
    } else if (kind === 'exec' && user.photo) {
      html += '<img class="w-logo" src="assets/genex-logo-white.png" alt="Genex"><div class="wp-stage"><i class="wp-halo"></i><i class="wp-ring"></i><div class="wp-fig"><img src="' + esc(user.photo) + '" alt="' + esc(user.name) + '"><i class="wp-shine"></i></div></div>' +
        '<div class="w-eyebrow">Welcome</div><h2 class="w-name">' + letters(user.name, .9) + '</h2><div class="w-role">' + esc(user.title) + '</div><p class="w-greet">' + esc(g[0]) + ' · ' + esc(g[1]) + ' — Genex PLC · CTG Operations</p>';
    } else if (kind === 'exec') {
      html += '<img class="w-logo" src="assets/genex-logo-white.png" alt="Genex"><div class="w-line"></div><div class="w-eyebrow">Welcome</div>' +
        '<h2 class="w-name">' + letters(user.name, .55) + '</h2><div class="w-role">' + esc(user.title) + '</div><p class="w-greet">' + esc(g[0]) + ' · ' + esc(g[1]) + ' — Genex PLC · CTG Operations</p>' +
        '<div class="w-stats">' + stat('Agents', L.length) + stat('Avg final', G.n2(avg)) + stat('Month', mon) + '</div>';
    } else {
      html += '<div class="w-crown">♛</div><div class="w-hello">Hello Creator</div><div class="w-ava"><b>' + esc(G.initials(user.name)) + '</b></div>' +
        '<h2 class="w-name">' + letters(user.name, .7) + '</h2><div class="w-role">★ Creator of this portal ★</div><p class="w-greet">' + esc(g[0]) + ' · ' + esc(g[1]) + '</p>' +
        '<div class="w-stats">' + stat('Agents', L.length) + stat('Avg final', G.n2(avg)) + stat('Month', mon) + '</div>';
    }
    // agents and supervisors: 5 seconds + the "This Portal Made By" credit; the two admin logins: 3 seconds, no credit
    var credit = kind === 'agent' || kind === 'sup' || user.role === 'mentor', secs = credit ? 7 : (user.photo ? 4 : 3);
    var solo = kind === 'agent' && user.eid === '20308468' && ph;
    if (solo) {
      credit = false; secs = 7;
      html = '<div class="w-box"><div class="wp-stage"><i class="wp-halo"></i><div class="wp-fig wp-agent" style="--r:' + ph.r + '"><img src="' + ph.src + '" alt="Farjana"><i class="wp-shine"></i></div></div>' +
        '<h2 class="w-name">' + letters('Hiiii !! Farjana,', .5) + '</h2><p class="w-hi">Have a Good Day.</p><p class="w-hi">Welcome to Genex Inbound Portal.</p>';
    }
    html += '</div>' + (credit ? '<div class="w-credit"><em>This Portal Made By</em><b>' + esc(cn) + '</b><span>' + esc(cr) + '</span></div>' : '') + '<div class="w-bar"><i style="animation-duration:' + secs + 's"></i></div>';
    el.className = 'welcome w-' + (kind === 'sup' ? 'agent' : kind) + ((kind === 'exec' && user.photo) || ph ? ' w-photo' : ''); el.innerHTML = html; if (solo) el.classList.add('w-solo'); show('welcome');
    var fxw = G.fx ? G.fx.mount(el, 'rise', { dark: true }) : null;
    var stop = kind === 'creator' && !reduce ? sparks($('canvas:not(.fx-cv)', el)) : null, finished = false, timer;
    function fin() { if (finished) return; finished = true; clearTimeout(timer); el.classList.add('out'); setTimeout(function () { if (stop) stop(); el.innerHTML = ''; done(); }, reduce ? 0 : 380); }
    el.onclick = fin; timer = setTimeout(fin, secs * 1000);
  }

  function enter(user, withWelcome) {
    G.user = user;
    if (user.role === 'supervisor') {
      var okSup = G.supNames().filter(function (n) { return G.norm(n) === G.norm(user.name); })[0];
      if (!okSup) { GxAuth.clear(); G.user = null; show('login'); showErr('This supervisor name is not in the data.'); return; }
      GxStore.setSupervisor(okSup, user.key); user.name = okSup;
    }
    if (user.role === 'mentor') {
      var okM = GxAuth.MENTORS.filter(function (n) { return G.norm(n) === G.norm(user.name); })[0];
      if (!okM) { GxAuth.clear(); G.user = null; show('login'); showErr('This name is not on the mentor list.'); return; }
      GxStore.setSupervisor(okM, user.key); user.name = okM;
    }
    if (user.role === 'agent' && !G.byEid[user.eid]) { GxAuth.clear(); G.user = null; show('login'); showErr('This Employee ID is not in the ' + G.monthLabel(G.db.month) + ' data.'); return; }
    var start = function () { show('app'); G.buildShell(); if (!location.hash || location.hash === '#') location.hash = '#/' + G.homeId(); else G.renderView(); };
    if (withWelcome) welcome(user, start); else start();
  }
  function showErr(m) { var e = $('#lgErr'); e.textContent = m; e.hidden = !m; }

  var SUPMODE = document.body.dataset.mode === 'supervisor';
  async function boot() {
    try { var th = localStorage.getItem('gx_theme'); G.setTheme(th || 'light'); } catch (e) { G.setTheme('light'); }
    // config, month list and the (large) month data do not depend on each other: fetch them in parallel
    var cfgP = G.fetchJson('config.json').catch(function () { return {}; });
    var monthsP = G.fetchJson('data/months.json').catch(function () { return []; });
    var dataP = G.loadMonth();
    dataP.catch(function () {});
    G.cfg = await cfgP;
    GxStore.init(G.cfg);
    try {
      G.months = await monthsP;
      await dataP;
      if (!G.months.length) G.months = [{ key: G.db.month, label: G.db.month }];
    } catch (e) {
      show('login'); showErr('Data could not be loaded (' + e.message + '). Upload data/dashboard.json first.'); return;
    }
    var s = GxAuth.load(); if (s) { enter(s, false); } else show('login');
    if (GxAuth.needsRotation && GxAuth.needsRotation()) console.warn('[portal] Some login records still use the legacy unsalted SHA-256 format. Run scripts/make_hash.js and paste the new lines into js/auth.js (see README).');
    $('#lgShow').onclick = function () { var p = $('#lgPass'); p.type = p.type === 'password' ? 'text' : 'password'; this.textContent = p.type === 'password' ? 'Show' : 'Hide'; };
    $('#loginForm').onsubmit = async function (ev) {
      ev.preventDefault(); showErr('');
      if (!GxAuth.ready()) { showErr('This page must be opened over HTTPS (or on localhost) to sign in - the browser blocks the password check on insecure origins.'); return; }
      var wait = GxAuth.loginGate();
      if (wait) { showErr('Too many failed attempts. Please try again in ' + wait + ' s.'); return; }
      var u = $('#lgUser').value, p = $('#lgPass').value, btn = this.querySelector('button[type=submit]'); btn.disabled = true;
      var pageMode = document.body.dataset.mode;
      var r = pageMode === 'mentor' ? await GxAuth.loginMentor(u, p) : pageMode === 'supervisor' ? await GxAuth.loginSupervisor(u, p, G.supNames()) : await GxAuth.login(u, p); btn.disabled = false;
      if (!r) {
        var n = GxAuth.loginFail(), left = Math.max(0, 5 - n);
        var isSup = !SUPMODE && G.supNames().some(function (x) { return G.norm(x) === G.norm(u); });
        var msg = isSup ? 'Supervisors: please use the Supervisor Login page (link below).' : document.body.dataset.mode === 'mentor' ? 'Wrong mentor name or password. Type your name as it is in the mentor list.' : SUPMODE ? 'Wrong supervisor name or password. Type your name as it is in the team list.' : 'Wrong ID or password. Please try again.';
        if (!isSup && n >= 1 && left > 0) msg += ' (' + left + ' attempt' + (left === 1 ? '' : 's') + ' left before a short lockout)';
        showErr(msg); return;
      }
      GxAuth.loginOk(); if (r.mustChange && window.GxPwd) { await GxPwd.forceChange(r, p); r.mustChange = false; } GxAuth.save(r); $('#lgPass').value = ''; location.hash = ''; enter(r, true);
    };
    // keep the session alive while the user is active (idle timeout is enforced by GxAuth.load)
    var lastTouch = 0;
    ['click', 'keydown', 'touchstart', 'pointerdown'].forEach(function (ev) {
      document.addEventListener(ev, function () { var n = Date.now(); if (n - lastTouch > 60000) { lastTouch = n; GxAuth.touch(); } }, { passive: true });
    });
    // expire the session even when the user does nothing
    setInterval(function () {
      if (G.user && !GxAuth.load()) { GxAuth.clear(); G.user = null; toast('Session expired - please sign in again', 'err'); setTimeout(function () { location.hash = ''; location.reload(); }, 1200); }
    }, 60000);
    window.addEventListener('hashchange', function () { if (G.user) G.renderView(); });
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      // ask the browser to re-check sw.js on every load, and reload once when a NEW worker takes
      // control - so phones never stay stuck on an old cached app version after an update
      navigator.serviceWorker.register('sw.js').then(function (reg) { try { reg.update(); } catch (e) {} }).catch(function () {});
      // reload only when an UPDATED worker replaces one that was already running (never on a first visit),
      // and at most once per 10 minutes, so a storage quirk on a phone can never cause a reload loop
      var hadController = !!navigator.serviceWorker.controller, reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (reloaded || !hadController) return;
        reloaded = true;
        try {
          var last = +(localStorage.getItem('gx_sw_reload_at') || 0);
          if (Date.now() - last > 600000) { localStorage.setItem('gx_sw_reload_at', String(Date.now())); location.reload(); }
        } catch (e) {}
      });
    }
  }
  boot();
})();
