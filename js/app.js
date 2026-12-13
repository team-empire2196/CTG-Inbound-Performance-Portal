/* app.js - core: data loading, shell, router, Overview, My Performance and all detail views. */
(function () {
  'use strict';
  var G = window.GX = { db: null, user: null, cfg: {}, proc: 'All', sel: null, months: [], month: null, pages: {} };

  /* ---------- helpers ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pct(v, d) { return v == null || isNaN(v) ? '–' : (v * 100).toFixed(d == null ? 1 : d) + '%'; }
  function n2(v, d) { return v == null || isNaN(v) ? '–' : String(+(+v).toFixed(d == null ? 2 : d)); }
  function hms(s) { var m = /^(\d+):(\d{2}):(\d{2})$/.exec(String(s || '')); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null; }
  function fh(sec) { return sec == null ? '–' : GxBuild.fmtHMS(sec); }
  function dshort(d) { if (!d) return ''; var p = String(d).slice(0, 10).split('-'); var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; return p.length === 3 ? (+p[2]) + ' ' + M[+p[1] - 1] : d; }
  function dlong(d) { if (!d) return ''; var dt = new Date(d + 'T00:00:00'); return isNaN(dt) ? d : dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function initials(n) { var p = String(n || '?').replace(/[^A-Za-z\u0980-\u09FF ]/g, '').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
  function av(a, cls) { return '<div class="avatar ' + (cls || '') + '">' + esc(initials(a.name)) + '</div>'; }
  function toast(msg, kind) { var t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg; $('#toasts').appendChild(t); setTimeout(function () { t.remove(); }, kind === 'err' ? 6000 : 3000); }
  function localDay(offset) { var d = new Date(); d.setDate(d.getDate() + (offset || 0)); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function modal(html, cls) {
    var m = $('#modal'); m.innerHTML = '<div class="sheet ' + (cls || '') + '" role="dialog">' + html + '</div>'; m.hidden = false;
    m.onclick = function (e) { if (e.target === m) closeModal(); };
    return m;
  }
  function closeModal() { var m = $('#modal'); m.hidden = true; m.innerHTML = ''; }
  function countUp(el, to, dec, suffix) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || isNaN(to)) { el.textContent = to.toFixed(dec) + (suffix || ''); return; }
    var t0 = performance.now(), D = 600;
    (function step(t) { var p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = (to * e).toFixed(dec) + (suffix || ''); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  var STC = { g: 'Full', y: 'Partial', r: 'Zero', n: 'No data' };

  /* ---------- data ---------- */
  async function fetchJson(u) { var r = await fetch(u + (u.indexOf('?') < 0 ? '?v=' : '&v=') + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(u + ' -> HTTP ' + r.status); return r.json(); }
  function useDb(db, months) {
    G.db = db; G.month = db.month;
    if (months) G.months = months;
    G.byEid = {}; db.agents.forEach(function (a) { G.byEid[a.eid] = a; });
    var pr = db.processes || {}, first = Object.keys(pr)[0];
    G.params = first ? pr[first].meta.params : [];
    G.pmeta = {}; G.params.forEach(function (p) { G.pmeta[p.k] = p; });
    if (G.sel && !G.byEid[G.sel]) G.sel = null;
  }
  async function loadMonth(key) { useDb(await fetchJson('data/' + (key ? key + '.json' : 'dashboard.json'))); }
  function agentsFor(proc) { return G.db.agents.filter(function (a) { return !proc || proc === 'All' || a.process === proc; }); }
  function monthLabel(k) { var m = G.months.filter(function (x) { return x.key === k; })[0]; return m ? m.label : k; }
  function cur() { return G.user.role === 'agent' ? G.byEid[G.user.eid] : (G.sel ? G.byEid[G.sel] : null); }
  function isOjt(a) { return /ojt/i.test(a.section || ''); }

  /* ---------- value formatting ---------- */
  function validSd(a) { return a.sd.filter(function (x) { return /^valid$/i.test(x.v); }).length; }
  function fval(k, o, a) {
    if (!o) return '–';
    if (k === 'sd' && a) return validSd(a) + '<small> valid</small>';
    if (o.v == null) return o.vt ? esc(o.vt) : '–';
    var m = G.pmeta[k] || {};
    if (m.unit === 'pct') return pct(o.v);
    if (m.unit === 'sec') return Math.round(o.v) + '<small> s</small>';
    return n2(o.v, 2);
  }
  var FIXTGT = { brk: '≤ 100% of target', dkb: '≥ 95%', quiz: '≥ 95%' };
  function ftarget(k, o) {
    var m = G.pmeta[k] || {}, cmp = m.better === 'lower' ? '≤ ' : '≥ ';
    if (o.tt) return 'Target ' + esc(o.tt) + ' h';
    if (o.t != null) return 'Target ' + cmp + (m.unit === 'pct' ? pct(o.t, 1) : m.unit === 'sec' ? Math.round(o.t) + ' s' : n2(o.t));
    return FIXTGT[k] || '';
  }
  function fpts(o, m) { return o.s == null ? '–' : n2(o.s) + ' of ' + n2(o.m != null ? o.m : m) + ' pts'; }
  function pcard(k, o, goto, a) {
    var m = G.pmeta[k] || { label: k };
    return '<button class="mcard st-' + (o.st || 'n') + '" data-go="' + goto + '"><span class="lb">' + esc(m.label) + '</span><span class="vl">' + fval(k, o, a) + '</span>' +
      '<span class="tg">' + (ftarget(k, o) || '&nbsp;') + '</span><span class="pt"><span>' + fpts(o) + '</span><span class="chip">' + STC[o.st || 'n'] + '</span></span></button>';
  }
  function card(label, value, sub, st, goto, foot) {
    return '<button class="mcard st-' + (st || 'n') + '" data-go="' + goto + '"><span class="lb">' + esc(label) + '</span><span class="vl">' + value + '</span><span class="tg">' + (sub || '&nbsp;') + '</span>' +
      (foot ? '<span class="pt">' + foot + '</span>' : '') + '</button>';
  }

  /* ---------- team maths ---------- */
  function sum(list, f) { return list.reduce(function (s, a) { return s + (f(a) || 0); }, 0); }
  function mean(list, f) { var v = list.map(f).filter(function (x) { return x != null && !isNaN(x); }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; }
  function teamVal(k, L) {
    if (k === 'ce') { var n = sum(L, function (a) { return a.q.n; }); return n ? sum(L, function (a) { return a.q.ce; }) / n : null; }
    if (k === 'emp') { var e = sum(L, function (a) { return a.q.ep + a.q.ef; }); return e ? sum(L, function (a) { return a.q.ep; }) / e : null; }
    if (k === 'esc') { var t = sum(L, function (a) { return a.es.v + a.es.i; }); return t ? sum(L, function (a) { return a.es.v; }) / t : null; }
    if (k === 'fcr') { var c = sum(L, function (a) { return a.fc ? a.fc.calls : 0; }); return c ? sum(L, function (a) { return a.fc ? a.fc.fcr : 0; }) / c : null; }
    if (k === 'dkb') { var d = sum(L, function (a) { return a.dk.length; }); return d ? sum(L, function (a) { return a.dk.filter(function (x) { return x[1] === 'P'; }).length; }) / d : null; }
    if (k === 'sd') return sum(L, validSd);
    return mean(L, function (a) { return a.p[k] ? a.p[k].v : null; });
  }
  function teamSt(avg, max) { if (avg == null || !max) return 'n'; var r = avg / max; return r >= 0.75 ? 'g' : r <= 0.25 ? 'r' : 'y'; }
  function lagSec(a) { return a.ort && a.ort.lag ? hms(a.ort.lag) : null; }
  function rtcPct(a) { var t = a.q.rp + a.q.rf; return t ? a.q.rp / t : null; }
  function ebSec(a) { return a.ort && a.ort.eb && /^\d+:/.test(a.ort.eb) ? hms(a.ort.eb) : 0; }
  function catCounts(L) { var c = {}; L.forEach(function (a) { if (!isOjt(a) && a.cat) c[a.cat] = (c[a.cat] || 0) + 1; }); return c; }

  /* ---------- router ---------- */
  var NAV = {
    admin: [['overview', 'Overview', 'M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-5H4z'], ['perf', 'My Performance', 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0'], ['callback', 'Callback Input', 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z'], ['observe', 'Observation', 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z'], ['requests', 'Requests', 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5']],
    agent: [['perf', 'My Performance', 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0'], ['callback', 'Callback Input', 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z'], ['observe', 'Observation', 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z'], ['require', 'Requirement', 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5']]
  };
  function route() {
    var h = (location.hash || '').replace(/^#\/?/, ''), p = h.split('/');
    return { id: p[0] || '', arg: p.slice(1).join('/') };
  }
  function go(h) { if (location.hash === h) renderView(); else location.hash = h; }
  function homeId() { return G.user.role === 'admin' ? 'overview' : 'perf'; }
  function allowed(id) {
    if (id === 'd') return true; if (id === 't') return G.user.role === 'admin';
    return NAV[G.user.role].some(function (n) { return n[0] === id; });
  }
  var progTimer;
  function progress() {
    var b = $('.topbar'); if (!b) return; clearTimeout(progTimer);
    b.style.opacity = 1; b.style.width = '70%'; progTimer = setTimeout(function () { b.style.width = '100%'; setTimeout(function () { b.style.opacity = 0; b.style.width = '0'; }, 250); }, 120);
  }

  /* ---------- shell ---------- */
  function buildShell() {
    var admin = G.user.role === 'admin', app = $('#app');
    var navHtml = NAV[G.user.role].map(function (n) { return '<a href="#/' + n[0] + '" data-nav="' + n[0] + '"><svg viewBox="0 0 24 24"><path d="' + n[2] + '"/></svg><span>' + n[1] + '</span></a>'; }).join('');
    app.innerHTML =
      '<div class="topbar"></div><header class="hd"><div class="hd-r1">' +
      '<button class="icon-btn logout" id="btnLogout" title="Log out"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>Logout</button>' +
      '<img class="hd-logo" src="assets/genex-logo-white.png" alt="Genex"><div class="hd-title"><b>CTG Performance</b>Genex PLC</div><span class="grow"></span>' +
      '<button class="icon-btn" id="btnTheme" title="Light / dark"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>' +
      (admin ? '<button class="icon-btn" id="btnUpdate" title="Update Data (upload the two Excel files)">⇪<span class="lg-only">&nbsp;Update Data</span></button>' : '') +
      '</div><div class="hd-r2"><select id="selMonth" aria-label="Month"></select>' +
      (admin ? '<div class="seg" id="segProc"><button data-p="All">All</button><button data-p="Premium">Premium</button><button data-p="Mass">Mass</button></div>' +
        '<button class="picker-btn" id="btnPick"><span id="pickLbl">Choose agent…</span></button>' : '<span class="chip" style="background:rgba(255,255,255,.18);color:#fff" id="chipProc"></span>') +
      '</div></header><main class="view" id="view"></main><nav class="nav" id="nav">' + navHtml + '</nav>';
    $('#btnLogout').onclick = function () { GxAuth.clear(); location.hash = ''; location.reload(); };
    $('#btnTheme').onclick = function () { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); };
    if (admin) {
      $('#btnUpdate').onclick = function () { GX.pages.updater && GX.pages.updater(); };
      $('#btnPick').onclick = openPicker;
      $$('#segProc button').forEach(function (b) { b.onclick = function () { G.proc = b.dataset.p; syncHeader(); renderView(); }; });
    } else { var me = G.byEid[G.user.eid]; $('#chipProc').textContent = me ? me.process + ' · ' + me.tl : ''; }
    $('#selMonth').innerHTML = G.months.map(function (m) { return '<option value="' + m.key + '"' + (m.key === G.month ? ' selected' : '') + '>' + esc(m.label) + '</option>'; }).join('');
    $('#selMonth').onchange = async function () { try { await loadMonth(this.value); syncHeader(); renderView(); } catch (e) { toast('Could not load that month: ' + e.message, 'err'); } };
    syncHeader();
  }
  function syncHeader() {
    if (G.user.role !== 'admin') return;
    $$('#segProc button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === G.proc); });
    var a = G.sel ? G.byEid[G.sel] : null;
    $('#pickLbl').textContent = a ? a.name + ' · ' + a.eid : 'Choose agent…';
  }
  function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('gx_theme', t); } catch (e) {} var m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#1a1222' : '#68267D'; }
  function openPicker() {
    var all = agentsFor(G.proc);
    modal('<h3>Choose agent <button class="btn sm" id="pkClose">Close</button></h3><input id="pkQ" type="search" placeholder="Search name, Employee ID or TL" style="width:100%;padding:11px 12px;border:1.5px solid var(--line);border-radius:10px;font-size:16px;background:var(--soft);color:var(--ink)" autocomplete="off"><div class="plist" id="pkList"></div>');
    var q = $('#pkQ'), list = $('#pkList');
    function draw() {
      var s = q.value.trim().toLowerCase();
      var r = all.filter(function (a) { return !s || (a.name + ' ' + a.eid + ' ' + a.tl).toLowerCase().indexOf(s) >= 0; }).slice(0, 80);
      list.innerHTML = r.map(function (a) { return '<button class="pitem" data-eid="' + a.eid + '">' + av(a, 'sm') + '<span class="t"><b>' + esc(a.name) + '</b><span class="sm mut">' + a.eid + ' · TL ' + esc(a.tl) + '</span></span><span class="chip p">' + a.process + '</span></button>'; }).join('') || '<div class="empty">No agent found</div>';
    }
    q.oninput = draw; draw(); $('#pkClose').onclick = closeModal;
    list.onclick = function (e) {
      var b = e.target.closest('.pitem'); if (!b) return;
      G.sel = b.dataset.eid; closeModal(); syncHeader();
      var id = route().id; if (id === 'overview' || id === 't') go('#/perf'); else renderView();
    };
  }

  function setActiveNav(id) { $$('#nav a').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === id || (id === 'd' && a.dataset.nav === 'perf') || (id === 't' && a.dataset.nav === 'overview')); }); }
  function renderView() {
    var r = route();
    if (!allowed(r.id)) { location.replace('#/' + homeId()); return; }
    var v = $('#view'); if (!v) return;
    progress(); setActiveNav(r.id); window.scrollTo(0, 0);
    var html;
    try {
      if (r.id === 'overview') html = pageOverview();
      else if (r.id === 'perf') html = pagePerf();
      else if (r.id === 'd') html = pageDetail(r.arg);
      else if (r.id === 't') html = pageTeam(r.arg);
      else if (GX.pages[r.id]) html = GX.pages[r.id](r.arg);
      else html = '<div class="empty">Page not found</div>';
    } catch (e) { console.error(e); html = '<div class="banner bad">Something went wrong while drawing this page: ' + esc(e.message) + '</div>'; }
    if (html && typeof html.then === 'function') { v.innerHTML = '<div class="empty">Loading…</div>'; html.then(function (h2) { if (route().id === r.id) { v.innerHTML = '<div class="view-in">' + h2 + '</div>'; afterRender(v); } }).catch(function (e) { v.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; }); return; }
    v.innerHTML = '<div class="view-in">' + html + '</div>'; afterRender(v);
  }
  function afterRender(v) {
    $$('[data-count]', v).forEach(function (el) { countUp(el, parseFloat(el.dataset.count), parseInt(el.dataset.dec || '0', 10), el.dataset.suf || ''); });
    if (GX.after) GX.after(v);
  }
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
    var t = e.target.closest('[data-toggle]'); if (t) { var x = document.getElementById(t.dataset.toggle); if (x) x.hidden = !x.hidden; return; }
    var pk = e.target.closest('[data-open-agent]'); if (pk) { G.sel = pk.dataset.openAgent; syncHeader(); go('#/perf'); }
  });

  /* ---------- OVERVIEW (admin) ---------- */
  function pageOverview() {
    var L = agentsFor(G.proc), reg = L.filter(function (a) { return !isOjt(a); });
    var avgFinal = mean(reg, function (a) { return a.final; });
    var cats = catCounts(L), best = reg.filter(function (a) { return a.final != null; }).sort(function (a, b) { return b.final - a.final; });
    var h = '<div class="page-title"><h2>Team Overview</h2><span class="chip p">' + (G.proc === 'All' ? 'Premium + Mass' : G.proc) + '</span><span class="chip">' + L.length + ' agents</span><span class="chip c">' + esc(monthLabel(G.month)) + '</span></div>';
    h += dataNote();
    h += '<div class="grid">';
    h += card('Final Score (average)', '<span data-count="' + (avgFinal || 0) + '" data-dec="2">0</span>', 'Regular agents · A+/A/B/C/D: ' + ['A+', 'A', 'B', 'C', 'D'].map(function (c) { return (cats[c] || 0); }).join(' / '), teamSt(avgFinal, 3.5), '#/t/final', '<span>Max 3.5+</span><span class="chip">Matrix</span>');
    G.params.forEach(function (p) {
      var v = teamVal(p.k, L), s = mean(L, function (a) { return a.p[p.k] ? a.p[p.k].s : null; }), st = teamSt(s, p.max), first = L.filter(function (a) { return a.p[p.k] && (a.p[p.k].t != null || a.p[p.k].tt); })[0];
      var o = { v: v, s: s, m: p.max, st: st, t: first && first.p[p.k].t, tt: first && first.p[p.k].tt };
      var html = card(p.label + ' · team', v == null ? '–' : (p.k === 'sd' ? v + '<small> valid complaints</small>' : fval(p.k, o)), ftarget(p.k, o), st, '#/t/' + p.k, '<span>' + (s == null ? '–' : n2(s) + ' of ' + n2(p.max) + ' pts avg') + '</span><span class="chip">' + STC[st] + '</span>');
      h += html;
    });
    var lg = mean(L, lagSec); h += card('Lag (avg / agent)', lg == null ? '–' : fh(Math.round(lg)), 'Target ready − system ready', 'n', '#/t/lag', '<span>Total ' + fh(sum(L, function (a) { return lagSec(a) || 0; })) + '</span>');
    var rt = sum(L, function (a) { return a.q.rp; }) / Math.max(1, sum(L, function (a) { return a.q.rp + a.q.rf; }));
    h += card('RTC Accuracy', pct(rt), sum(L, function (a) { return a.q.rf; }) + ' RTC fail call(s)', rt >= 0.95 ? 'g' : rt >= 0.85 ? 'y' : 'r', '#/t/rtc');
    var ob = L.filter(function (a) { return ebSec(a) > 0; });
    h += card('Overbreak', ob.length + '<small> agents</small>', ob.length ? 'Avg extra ' + fh(Math.round(sum(ob, ebSec) / ob.length)) : 'Nobody over target', ob.length ? 'y' : 'g', '#/t/brk');
    var ncePct = sum(L, function (a) { return a.q.nce; }) / Math.max(1, sum(L, function (a) { return a.q.n; }));
    h += card('Non-CE (NCE) calls', sum(L, function (a) { return a.q.nce; }) + '<small> calls</small>', 'NCE rate ' + pct(ncePct) + ' of audited', 'n', '#/t/ce');
    var dk = teamVal('dkb', L), absN = sum(L, function (a) { return a.dk.filter(function (x) { return x[1] === 'A'; }).length; });
    h += card('Team DKB attendance', pct(dk), absN + ' absent record(s) · as of ' + dshort((G.db.processes.Premium || G.db.processes.Mass || { meta: { asOf: {} } }).meta.asOf.dkb), teamSt(dk, 1), '#/t/dkb');
    h += '</div>';
    h += '<div class="sp"></div><div class="card"><h3>🏆 Top 5 leaderboard <button class="btn sm ghost" data-go="#/t/final" style="float:right">View all</button></h3><div class="list">' +
      best.slice(0, 5).map(function (a, i) { return '<button class="pitem" data-open-agent="' + a.eid + '"><b style="width:22px;color:var(--p6)">' + (i + 1) + '</b>' + av(a, 'sm') + '<span class="t"><b>' + esc(a.name) + '</b><span class="sm mut">' + a.eid + ' · TL ' + esc(a.tl) + ' · ' + a.process + '</span></span><span class="chip g">' + n2(a.final) + ' · ' + esc(a.cat) + '</span></button>'; }).join('') + '</div></div>';
    return h;
  }
  function dataNote() {
    var P = G.db.processes, notes = [];
    Object.keys(P).forEach(function (k) { var a = P[k].meta.asOf || {}; notes.push(k + ': attendance till ' + dshort(a.attendance) + ', DKB till ' + dshort(a.dkb)); });
    return '<div class="banner info sm">ℹ️ Data as per your Excel (' + esc(notes.join(' · ')) + '). Updated ' + esc(String(G.db.updatedAt || '').slice(0, 16).replace('T', ' ')) + '.</div>';
  }

  /* ---------- MY PERFORMANCE ---------- */
  function needAgent() {
    return '<div class="empty card"><h3>Choose an agent</h3><p>Tap the box at the top (Choose agent…) to open a person’s performance.</p><button class="btn primary" onclick="document.getElementById(\'btnPick\').click()">Choose agent</button></div>';
  }
  function pagePerf() {
    var a = cur(); if (!a) return needAgent();
    var h = '';
    if (G.user.role === 'agent' && GX.rosterReminder) h += GX.rosterReminder(a);
    h += '<div class="hero">' + av(a, 'lg') + '<div class="who"><h2>' + esc(a.name) + '</h2><div class="meta">EID ' + a.eid + ' · TL ' + esc(a.tl) + ' · ' + a.process + (isOjt(a) ? ' · OJT' : '') + '<br>' + esc(monthLabel(G.month)) + '</div></div><div class="score"><b data-count="' + (a.final || 0) + '" data-dec="2">0</b><span>Final · ' + esc(a.cat || '–') + '</span></div></div>';
    h += '<div class="grid">';
    G.params.forEach(function (p) { if (a.p[p.k]) h += pcard(p.k, a.p[p.k], '#/d/' + (p.k === 'lhc' ? 'lag' : p.k), a); });
    var ce = a.q.n ? a.q.nce / a.q.n : null;
    h += card('Non-CE (NCE)', a.q.nce + '<small> calls</small>', a.q.n ? pct(ce) + ' of ' + a.q.n + ' audited' : 'No audit yet', a.q.nce ? 'y' : 'g', '#/d/ce');
    h += card('RTC accuracy', rtcPct(a) == null ? '–' : pct(rtcPct(a)), a.q.rf + ' fail · ' + a.q.rp + ' pass', rtcPct(a) == null ? 'n' : a.q.rf ? 'r' : 'g', '#/d/rtc');
    var lag = lagSec(a); h += card('Lag', lag == null ? '–' : fh(lag), 'Target ready − system ready', lag ? 'y' : 'g', '#/d/lag');
    h += card('Overbreak', ebSec(a) ? fh(ebSec(a)) : 'None', a.ort && a.ort.eb ? esc(a.ort.eb) : '&nbsp;', ebSec(a) ? 'r' : 'g', '#/d/brk');
    h += card('KPI breakdown', '📊', 'All points in one table', 'n', '#/d/kpi');
    h += '</div>';
    return h;
  }

  /* ---------- DETAIL (one agent) ---------- */
  function back(to) { return '<button class="back" data-go="' + (to || '#/perf') + '">← Back</button>'; }
  function stats(items) { return '<div class="stat-row">' + items.map(function (i) { return '<div class="stat"><b>' + i[1] + '</b><span>' + esc(i[0]) + '</span></div>'; }).join('') + '</div>'; }
  function table(head, rows, cls) { return '<div class="tw"><table><thead><tr>' + head.map(function (x) { return '<th class="' + (x[1] || '') + '">' + esc(x[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="empty">Nothing to show</td></tr>') + '</tbody></table></div>'; }
  function chipSt(s) { return '<span class="chip ' + (s === 1 ? 'g' : s === 0.5 ? 'y' : s === 0 ? 'r' : '') + '">' + (s === 1 ? 'Full' : s === 0.5 ? 'Half' : s === 0 ? 'Zero' : '–') + '</span>'; }
  function callItem(c, a, who) {
    var rs = (c.ci || []).concat(c.ni || []);
    var kind = c.ce ? '<span class="chip r">CE</span>' : c.nce ? '<span class="chip y">NCE</span>' : '';
    return '<div class="item ' + (c.ce ? 'bad' : 'warn') + '"><div class="top"><div>' + (who ? '<b>' + esc(a.name) + '</b> <span class="mut sm">' + a.eid + '</span><br>' : '') + '<b>Call ' + esc(c.no) + '</b> <span class="mut sm">ID ' + esc(c.id) + ' · ' + dshort(c.d) + '</span></div><div>' + kind + (c.tp ? ' <span class="chip p">' + esc(c.tp) + '</span>' : '') + '</div></div>' +
      (c.ci || []).map(function (x) { return '<p><b class="tag-r">CE:</b> ' + esc(x) + '</p>'; }).join('') + (c.ni || []).map(function (x) { return '<p><b class="tag-y">Non CE:</b> ' + esc(x) + '</p>'; }).join('') +
      (c.fp || []).map(function (f) { return '<p class="sm"><b>✗ ' + esc(f[0]) + '</b>' + (f[1] ? ' — ' + esc(f[1]) : '') + '</p>'; }).join('') + '</div>';
  }
  function pageDetail(k) {
    var a = cur(); if (!a) return needAgent();
    var T = { ce: 'Critical & Non-Critical Errors', emp: 'Empathy', rtc: 'RTC accuracy', adh: 'Schedule adherence', dkb: 'DKB attendance', lag: 'Login hour compliance & Lag', brk: 'Break & overbreak', csat: 'CSAT / CFS', aht: 'AHT', fcr: 'First Call Resolution', esc: 'Escalation accuracy', sd: 'Service delivery complaints', quiz: 'Quiz score', kpi: 'KPI breakdown' };
    var h = '<div class="page-title">' + back() + '<h2>' + esc(T[k] || k) + '</h2><span class="chip p">' + esc(a.name) + '</span></div>', p = a.p;
    var P = p[k]; if (P) h += '<div class="grid c2 d2" style="margin-bottom:12px">' + pcard(k, P, '#/d/' + k, a).replace('data-go', 'data-x') + '</div>';
    var fn = DET[k]; h += fn ? fn(a) : '<div class="empty">No detail for this metric.</div>';
    return h;
  }
  var DET = {
    ce: function (a) {
      var q = a.q, ce = q.calls.filter(function (c) { return c.ce; }), nce = q.calls.filter(function (c) { return c.nce; });
      return stats([['Audited calls', q.n], ['CE calls', q.ce], ['CE %', q.n ? pct(q.ce / q.n) : '–'], ['NCE calls', q.nce], ['NCE %', q.n ? pct(q.nce / q.n) : '–']]) +
        '<h3 style="margin:6px 0">Critical Error (CE) calls</h3><div class="list">' + (ce.map(function (c) { return callItem(c, a); }).join('') || '<div class="empty card">No CE call 🎉</div>') + '</div>' +
        '<h3 style="margin:16px 0 6px">Non-CE (NCE) calls</h3><div class="list">' + (nce.map(function (c) { return callItem(c, a); }).join('') || '<div class="empty card">No NCE call</div>') + '</div>' + auditNote();
    },
    emp: function (a) {
      var q = a.q, f = q.calls.filter(function (c) { return c.ef > 0; });
      return stats([['Audited calls', q.n], ['Empathy passed', q.ep], ['Empathy failed', q.ef], ['Empathy %', (q.ep + q.ef) ? pct(q.ep / (q.ep + q.ef)) : '–']]) +
        '<h3 style="margin:6px 0">Calls with a failed empathy parameter</h3><div class="list">' + (f.map(function (c) { return callItem(Object.assign({}, c, { fp: (c.fp || []).filter(function (x) { return /^1\./.test(x[0]); }) }), a); }).join('') || '<div class="empty card">No failed empathy call</div>') + '</div>' + auditNote();
    },
    rtc: function (a) {
      var q = a.q, f = q.calls.filter(function (c) { return c.rtc === 'F'; });
      return stats([['RTC pass', q.rp], ['RTC fail', q.rf], ['RTC accuracy', rtcPct(a) == null ? '–' : pct(rtcPct(a))]]) +
        '<div class="list">' + (f.map(function (c) { return callItem(Object.assign({}, c, { fp: (c.fp || []).filter(function (x) { return /^7\./.test(x[0]); }) }), a); }).join('') || '<div class="empty card">No failed RTC call</div>') + '</div>';
    },
    adh: function (a) {
      var rows = a.at.map(function (r) { return attRow(r); });
      var sumS = a.at.filter(function (r) { return r.rc > 0 || (r.rc == null && r.st != null); });
      return stats([['Roster days', sumS.length], ['Adherence', a.p.adh ? pct(a.p.adh.v) : '–'], ['Full days', a.at.filter(function (r) { return r.st === 1; }).length], ['Half days', a.at.filter(function (r) { return r.st === 0.5; }).length], ['Zero days', a.at.filter(function (r) { return r.st === 0 && r.rc > 0; }).length]]) +
        table([['Date'], ['Shift'], ['Required login'], ['Login'], ['Logout'], ['Login diff'], ['Logout diff'], ['Login/Logout status']], rows) +
        '<p class="sm mut">Attendance data available till ' + dshort(a.at.length ? a.at[a.at.length - 1].d : '') + '. “Diff” = actual time minus the roster time (facts only, no tolerance rule applied).</p>';
    },
    dkb: function (a) {
      var ab = a.dk.filter(function (x) { return x[1] === 'A'; }), pr = a.dk.length - ab.length;
      return stats([['Present', pr], ['Absent', '<button class="btn sm" data-toggle="absList" style="min-height:28px">' + ab.length + ' ▾</button>'], ['DKB %', a.dk.length ? pct(pr / a.dk.length) : '–']]) +
        '<div id="absList" class="card" hidden style="margin-bottom:10px"><h3>Absent dates</h3>' + (ab.length ? ab.map(function (x) { return '<span class="chip r" style="margin:2px">' + dlong(x[0]) + '</span>'; }).join('') : 'No absent date') + '</div>' +
        '<div class="card"><h3>Day by day</h3><div class="chips">' + a.dk.map(function (x) { return '<span class="chip ' + (x[1] === 'P' ? 'g' : 'r') + '" style="padding:5px 10px">' + dshort(x[0]) + ' · ' + (x[1] === 'P' ? 'Present' : 'Absent') + '</span>'; }).join('') + '</div></div>' +
        (a.p.dkb && a.dk.length && a.p.dkb.v != null && Math.abs(a.p.dkb.v - pr / a.dk.length) > 0.001 ? '<div class="banner sm" style="margin-top:10px">⚠️ The KPI sheet shows ' + pct(a.p.dkb.v) + ' for this person (it looks up DKB by NAME, and another agent has the same name). The day list above is by Employee ID.</div>' : '');
    },
    lag: function (a) {
      var rows = a.at.filter(function (r) { return r.tr > 0; }).map(function (r) {
        return '<tr><td>' + dlong(r.d) + '</td><td>' + esc(r.ro) + '</td><td class="num">' + fh(r.tr) + '</td><td class="num">' + (r.sr != null ? fh(r.sr) : '–') + '</td><td class="num"><b class="' + (r.lag ? 'tag-r' : 'tag-g') + '">' + (r.lag != null ? fh(r.lag) : '–') + '</b></td></tr>';
      });
      var o = a.ort || {}, x = (a.p.lhc && a.p.lhc.x) || {};
      return stats([['Compliance', a.p.lhc ? pct(a.p.lhc.v) : '–'], ['Target hours', o.tr || (a.p.lhc && a.p.lhc.tt) || '–'], ['Ready hours', o.rt || x['Ready Hour'] || '–'], ['Lag (month)', o.lag || x.Lag || '–']]) +
        table([['Date'], ['Shift'], ['Target ready', 'num'], ['System ready', 'num'], ['Lag', 'num']], rows) + '<p class="sm mut">Lag = Target Ready − System Ready for each roster day.</p>';
    },
    brk: function (a) {
      var rows = a.at.filter(function (r) { return r.tb > 0; }).map(function (r) {
        return '<tr><td>' + dlong(r.d) + '</td><td class="num">' + fh(r.tb) + '</td><td class="num">' + (r.bt != null ? fh(r.bt) : '–') + '</td><td class="num"><b class="' + (r.ob ? 'tag-r' : 'tag-g') + '">' + (r.ob ? '+' + fh(r.ob) : 'OK') + '</b></td></tr>';
      });
      var o = a.ort || {};
      return stats([['Break vs target', a.p.brk ? pct(a.p.brk.v) : '–'], ['Target break', o.tb || '–'], ['Break taken', o.bt || '–'], ['Extra break', o.eb || '–']]) +
        table([['Date'], ['Target break', 'num'], ['Break time', 'num'], ['Over target', 'num']], rows) + '<p class="sm mut">Overbreak = Break Time − Target Break per day.</p>';
    },
    csat: function (a) {
      var c = a.cf; if (!c) return '<div class="empty card">No CFS data for this agent.</div>';
      return stats([['CSAT', c.m[0]], ['DSAT', c.m[1]], ['CFS score', pct(c.m[2])]]) + '<div class="card"><h3>Daily CFS score</h3>' + bars(c.days.map(function (d) { return [dshort(d[0]).split(' ')[0], d[3], pct(d[3], 0)]; }), 1, [0.9, 0.8]) + '</div><div class="sp"></div>' +
        table([['Date'], ['CSAT', 'num'], ['DSAT', 'num'], ['Score', 'num']], c.days.map(function (d) { return '<tr><td>' + dlong(d[0]) + '</td><td class="num">' + d[1] + '</td><td class="num">' + d[2] + '</td><td class="num">' + pct(d[3]) + '</td></tr>'; }));
    },
    aht: function (a) {
      var c = a.ah; if (!c) return '<div class="empty card">No AHT tracker data.</div>';
      var nums = c.days.filter(function (d) { return typeof d[3] === 'number'; });
      return stats([['Monthly AHT', typeof c.m[2] === 'number' ? Math.round(c.m[2]) + ' s' : c.m[2]], ['Staff time', c.m[0]], ['AUX', c.m[1]]]) + '<div class="card"><h3>Daily AHT (seconds)</h3>' + bars(nums.map(function (d) { return [dshort(d[0]).split(' ')[0], d[3], Math.round(d[3])]; }), null, null, true) + '</div><div class="sp"></div>' +
        table([['Date'], ['Staff time', 'num'], ['AUX', 'num'], ['AHT (s)', 'num']], c.days.map(function (d) { return '<tr><td>' + dlong(d[0]) + '</td><td class="num">' + esc(d[1]) + '</td><td class="num">' + esc(d[2]) + '</td><td class="num">' + (typeof d[3] === 'number' ? Math.round(d[3]) : esc(d[3])) + '</td></tr>'; }));
    },
    fcr: function (a) { var f = a.fc; return f ? stats([['Calls', f.calls], ['FCR calls', f.fcr], ['Not FCR', f.nfcr], ['FCR %', pct(f.pct)]]) : '<div class="empty card">No FCR data.</div>'; },
    esc: function (a) {
      var e = a.es, inv = e.inv.map(function (t) { return '<div class="item bad"><div class="top"><div><b>' + esc(t.t) + '</b> <span class="mut sm">' + esc(t.no) + ' · ' + esc(t.d) + '</span></div><span class="chip r">Invalid</span></div><p class="sm">' + esc(t.c) + ' › ' + esc(t.s) + '</p>' + (t.cm ? '<p class="sm"><b>Front-line comments:</b> ' + esc(t.cm) + '</p>' : '') + '</div>'; });
      return stats([['Valid', e.v], ['Invalid', e.i], ['Accuracy', (e.v + e.i) ? pct(e.v / (e.v + e.i)) : '–']]) + '<h3 style="margin:6px 0">Invalid tickets</h3><div class="list">' + (inv.join('') || '<div class="empty card">No invalid ticket</div>') + '</div>';
    },
    sd: function (a) {
      return stats([['Complaints (all)', a.sd.length], ['Valid', a.sd.filter(function (s) { return /^valid$/i.test(s.v); }).length]]) + '<div class="list">' + (a.sd.map(function (s) {
        return '<div class="item ' + (/^valid$/i.test(s.v) ? 'bad' : 'ok') + '"><div class="top"><div><b>' + esc(s.t) + '</b> <span class="mut sm">Customer ' + esc(s.no) + ' · ' + esc(s.d) + '</span></div><span class="chip ' + (/^valid$/i.test(s.v) ? 'r' : 'g') + '">' + esc(s.v) + '</span></div>' +
          '<p class="sm"><b>Topic:</b> ' + esc(s.tp) + ' · <b>TL:</b> ' + esc(s.tl) + ' · <b>Tenure:</b> ' + esc(s.ten) + '</p>' + (s.fl ? '<p class="sm"><b>Front-liner comment:</b> ' + esc(s.fl) + '</p>' : '') + (s.mg ? '<p class="sm"><b>Complaint mgt. comment:</b> ' + esc(s.mg) + '</p>' : '') + (s.fi ? '<p class="sm"><b>Incident findings:</b> ' + esc(s.fi) + '</p>' : '') + '</div>';
      }).join('') || '<div class="empty card">No service-delivery complaint 🎉</div>') + '</div>';
    },
    quiz: function (a) { return a.p.quiz ? stats([['Quiz score', pct(a.p.quiz.v)], ['Points', fpts(a.p.quiz)]]) : ''; },
    kpi: function (a) {
      var rows = G.params.filter(function (p) { return a.p[p.k]; }).map(function (p) {
        var o = a.p[p.k]; return '<tr class="clk" data-go="#/d/' + (p.k === 'lhc' ? 'lag' : p.k) + '"><td>' + esc(p.label) + '</td><td class="num">' + fval(p.k, o) + '</td><td class="num">' + (ftarget(p.k, o) || '–') + '</td><td class="num">' + n2(o.s) + '</td><td class="num">' + n2(o.m) + '</td><td><span class="chip ' + (o.st || '') + '">' + STC[o.st || 'n'] + '</span></td></tr>';
      });
      return table([['KPI'], ['Value', 'num'], ['Target', 'num'], ['Points', 'num'], ['Max', 'num'], ['Status']], rows) +
        '<div class="card" style="margin-top:12px"><dl class="kv"><dt>Total score</dt><dd>' + n2(a.total) + ' of ' + n2(a.scorable) + '</dd><dt>Final score</dt><dd>' + n2(a.final, 3) + '</dd><dt>Category</dt><dd>' + esc(a.cat) + '</dd></dl><p class="sm mut">' + (isOjt(a) ? 'OJT: Final = Total ÷ Scorable.' : 'Final = Total × (1 + Escalation + DKB + Quiz points), exactly as in your KPI sheet.') + '</p></div>';
    }
  };
  function auditNote() { var m = (G.db.processes.Premium || G.db.processes.Mass).meta.asOf; return '<p class="sm mut">Quality: ' + esc(m.quality || '') + '. Customer numbers are masked (last 3 digits only).</p>'; }
  function bars(items, max, th, low) {
    if (!items.length) return '<div class="empty">No daily data</div>';
    var mx = max || Math.max.apply(null, items.map(function (i) { return i[1]; })) * 1.1 || 1;
    return '<div class="bars">' + items.map(function (i) {
      var cls = th ? (i[1] >= th[0] ? 'hi' : i[1] >= th[1] ? 'mid' : 'low') : '';
      return '<div class="b" title="' + esc(i[0]) + '"><em>' + esc(i[2]) + '</em><i class="' + cls + '" style="height:' + Math.max(3, Math.round(i[1] / mx * 78)) + 'px"></i>' + esc(i[0]) + '</div>';
    }).join('') + '</div>';
  }
  function tmin(s) { // 'YYYY-MM-DD HH:MM:SS' -> minutes since midnight of day d
    return function (d) { if (!s) return null; var m = /^(\d{4}-\d\d-\d\d) (\d\d):(\d\d)/.exec(s); if (!m) return null; var dd = Math.round((new Date(m[1] + 'T00:00:00Z') - new Date(d + 'T00:00:00Z')) / 864e5); return dd * 1440 + (+m[2]) * 60 + (+m[3]); };
  }
  function attRow(r) {
    var m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(r.ro || ''), start = null, end = null, req = '–';
    if (m) { start = (+m[1]) * 60 + (+m[2]); end = (+m[3]) * 60 + (+m[4]); if (end <= start) end += 1440; req = m[1] + ':' + m[2] + ' – ' + m[3] + ':' + m[4]; }
    var li = tmin(r.li)(r.d), lo = tmin(r.lo)(r.d);
    function diff(x, ref, early) { if (x == null || ref == null) return '–'; var d = Math.round(x - ref); if (d === 0) return '<span class="tag-g">on time</span>'; var bad = early ? d < 0 : d > 0; return '<span class="' + (bad ? 'tag-r' : 'tag-g') + '">' + (d > 0 ? '+' : '') + d + ' min</span>'; }
    function tm(s) { var x = /(\d\d:\d\d)/.exec(s || ''); return x ? x[1] : '–'; }
    var off = !m;
    return '<tr' + (off ? ' style="opacity:.6"' : '') + '><td>' + dlong(r.d) + '</td><td>' + esc(r.ro || '–') + '</td><td>' + req + '</td><td>' + tm(r.li) + '</td><td>' + tm(r.lo) + '</td><td>' + (off ? '–' : diff(li, start, false)) + '</td><td>' + (off ? '–' : diff(lo, end, true)) + '</td><td>' + (off ? '–' : chipSt(r.st)) + '</td></tr>';
  }

  /* ---------- TEAM breakdown (admin) ---------- */
  function agentLink(a) { return '<a href="#/perf" data-open-agent="' + a.eid + '"><b>' + esc(a.name) + '</b></a><br><span class="sm mut">' + a.eid + ' · ' + esc(a.tl) + (G.proc === 'All' ? ' · ' + a.process : '') + '</span>'; }
  function pageTeam(k) {
    var L = agentsFor(G.proc), titles = { final: 'Final score — all agents', lag: 'Lag', rtc: 'RTC accuracy', brk: 'Break / overbreak' };
    var m = G.pmeta[k], h = '<div class="page-title">' + back('#/overview') + '<h2>' + esc(titles[k] || (m && m.label) || k) + ' · whole team</h2><span class="chip p">' + (G.proc === 'All' ? 'Premium + Mass' : G.proc) + '</span></div>';
    if (k === 'final') {
      var cols = G.params.filter(function (p) { return L.some(function (a) { return a.p[p.k]; }); });
      var rows = L.slice().sort(function (a, b) { return (b.final == null ? -9 : b.final) - (a.final == null ? -9 : a.final); }).map(function (a, i) {
        return '<tr class="clk" data-open-agent="' + a.eid + '"><td>' + (i + 1) + '</td><td>' + agentLink(a) + '</td><td class="num"><b>' + n2(a.final) + '</b></td><td>' + esc(a.cat) + (isOjt(a) ? ' <span class="chip">OJT</span>' : '') + '</td>' + cols.map(function (p) { var o = a.p[p.k]; return '<td class="num ' + (o ? 'tag-' + o.st : '') + '">' + (o && o.s != null ? n2(o.s) : '–') + '</td>'; }).join('') + '</tr>';
      });
      return h + '<p class="sm mut">Every KPI as points earned. Green = full marks, yellow = partial, red = zero. OJT agents are scored on a different formula (Total ÷ Scorable).</p>' + table([['#'], ['Agent'], ['Final', 'num'], ['Cat']].concat(cols.map(function (p) { return [p.label.replace(/ \(.*/, ''), 'num']; })), rows);
    }
    if (k === 'lag') {
      var lr = L.filter(function (a) { return lagSec(a) > 0; }).sort(function (a, b) { return lagSec(b) - lagSec(a); });
      return h + table([['Agent'], ['Lag (month)', 'num'], ['Days with lag']], lr.map(function (a) { var ds = a.at.filter(function (r) { return r.lag > 0; }); return '<tr><td>' + agentLink(a) + '</td><td class="num"><b class="tag-r">' + fh(lagSec(a)) + '</b></td><td>' + ds.map(function (r) { return '<span class="chip y" style="margin:1px">' + dshort(r.d) + ' · ' + fh(r.lag) + '</span>'; }).join('') + '</td></tr>'; }));
    }
    if (k === 'brk') {
      var br = L.filter(function (a) { return a.at.some(function (r) { return r.ob > 0; }); });
      return h + stats([['Agents with overbreak', br.length]]) + table([['Agent'], ['Extra break', 'num'], ['Days over break']], br.map(function (a) { return '<tr><td>' + agentLink(a) + '</td><td class="num"><b class="tag-r">' + esc((a.ort && a.ort.eb) || '') + '</b></td><td>' + a.at.filter(function (r) { return r.ob > 0; }).map(function (r) { return '<span class="chip r" style="margin:1px">' + dshort(r.d) + ' · +' + fh(r.ob) + '</span>'; }).join('') + '</td></tr>'; }));
    }
    if (k === 'rtc') {
      var calls = []; L.forEach(function (a) { a.q.calls.forEach(function (c) { if (c.rtc === 'F') calls.push([a, c]); }); });
      return h + stats([['RTC accuracy', pct(sum(L, function (a) { return a.q.rp; }) / Math.max(1, sum(L, function (a) { return a.q.rp + a.q.rf; })))], ['RTC fail calls', calls.length]]) + '<div class="list">' + (calls.map(function (x) { return callItem(Object.assign({}, x[1], { fp: (x[1].fp || []).filter(function (f) { return /^7\./.test(f[0]); }) }), x[0], true); }).join('') || '<div class="empty card">No RTC failure</div>') + '</div>';
    }
    // parameter based pages
    var rows2 = L.filter(function (a) { return a.p[k]; }).sort(function (a, b) { return (a.p[k].s == null ? 9 : a.p[k].s) - (b.p[k].s == null ? 9 : b.p[k].s); }).map(function (a) {
      var o = a.p[k]; return '<tr class="clk" data-open-agent="' + a.eid + '"><td>' + agentLink(a) + '</td><td class="num">' + fval(k, o, a) + '</td><td class="num">' + (ftarget(k, o) || '–') + '</td><td class="num">' + n2(o.s) + ' / ' + n2(o.m) + '</td><td><span class="chip ' + (o.st || '') + '">' + STC[o.st || 'n'] + '</span></td></tr>';
    });
    h += stats([['Team value', (function () { var v = teamVal(k, L); return v == null ? '–' : (m.unit === 'pct' ? pct(v) : m.unit === 'sec' ? Math.round(v) + ' s' : n2(v)); })()], ['Agents', rows2.length], ['Full marks', L.filter(function (a) { return a.p[k] && a.p[k].st === 'g'; }).length], ['Zero', L.filter(function (a) { return a.p[k] && a.p[k].st === 'r'; }).length]]);
    h += table([['Agent'], ['Value', 'num'], ['Target', 'num'], ['Points', 'num'], ['Status']], rows2);
    if (k === 'ce') {
      var ce = [], nce = []; L.forEach(function (a) { a.q.calls.forEach(function (c) { if (c.ce) ce.push([a, c]); if (c.nce) nce.push([a, c]); }); });
      h += '<h3 style="margin:16px 0 6px">All CE calls (' + ce.length + ')</h3><div class="list">' + (ce.map(function (x) { return callItem(x[1], x[0], true); }).join('') || '<div class="empty card">None</div>') + '</div>' +
        '<h3 style="margin:16px 0 6px">All NCE calls (' + nce.length + ')</h3><div class="list">' + (nce.map(function (x) { return callItem(x[1], x[0], true); }).join('') || '<div class="empty card">None</div>') + '</div>';
    } else if (k === 'emp') {
      var em = []; L.forEach(function (a) { a.q.calls.forEach(function (c) { if (c.ef > 0) em.push([a, c]); }); });
      h += '<h3 style="margin:16px 0 6px">Calls with failed empathy (' + em.length + ')</h3><div class="list">' + em.map(function (x) { return callItem(Object.assign({}, x[1], { fp: (x[1].fp || []).filter(function (f) { return /^1\./.test(f[0]); }) }), x[0], true); }).join('') + '</div>';
    } else if (k === 'dkb') {
      var byD = {}; L.forEach(function (a) { a.dk.forEach(function (x) { if (x[1] === 'A') (byD[x[0]] = byD[x[0]] || []).push(a); }); });
      h += '<h3 style="margin:16px 0 6px">Who was absent on which date</h3>' + table([['Date'], ['Absent', 'num'], ['Agents']], Object.keys(byD).sort().map(function (d) { return '<tr><td>' + dlong(d) + '</td><td class="num"><b>' + byD[d].length + '</b></td><td>' + byD[d].map(function (a) { return '<span class="chip r" style="margin:1px;cursor:pointer" data-open-agent="' + a.eid + '">' + esc(a.name) + '</span>'; }).join('') + '</td></tr>'; }));
    } else if (k === 'adh') {
      var bad = []; L.forEach(function (a) { a.at.forEach(function (r) { if (r.rc > 0 && r.st !== 1) bad.push([a, r]); }); });
      h += '<h3 style="margin:16px 0 6px">Days without full adherence (' + bad.length + ')</h3>' + table([['Date'], ['Agent'], ['Shift'], ['Status']], bad.sort(function (x, y) { return x[1].d < y[1].d ? -1 : 1; }).map(function (x) { return '<tr><td>' + dlong(x[1].d) + '</td><td>' + agentLink(x[0]) + '</td><td>' + esc(x[1].ro) + '</td><td>' + chipSt(x[1].st) + '</td></tr>'; }));
    } else if (k === 'esc') {
      var iv = []; L.forEach(function (a) { a.es.inv.forEach(function (t) { iv.push([a, t]); }); });
      h += '<h3 style="margin:16px 0 6px">All invalid tickets (' + iv.length + ')</h3><div class="list">' + iv.map(function (x) { var t = x[1]; return '<div class="item bad"><div class="top"><div><b>' + esc(t.t) + '</b> <span class="mut sm">' + esc(t.no) + ' · ' + esc(t.d) + '</span><br>' + agentLink(x[0]) + '</div><span class="chip r">Invalid</span></div><p class="sm">' + esc(t.c) + ' › ' + esc(t.s) + '</p>' + (t.cm ? '<p class="sm">' + esc(t.cm) + '</p>' : '') + '</div>'; }).join('') + '</div>';
    } else if (k === 'sd') {
      var sd = []; L.forEach(function (a) { a.sd.forEach(function (s) { sd.push([a, s]); }); });
      h += '<h3 style="margin:16px 0 6px">All complaints (' + sd.length + ')</h3><div class="list">' + sd.map(function (x) { var s = x[1]; return '<div class="item ' + (/^valid$/i.test(s.v) ? 'bad' : 'ok') + '"><div class="top"><div><b>' + esc(s.t) + '</b> <span class="mut sm">' + esc(s.d) + '</span><br>' + agentLink(x[0]) + '</div><span class="chip ' + (/^valid$/i.test(s.v) ? 'r' : 'g') + '">' + esc(s.v) + '</span></div><p class="sm"><b>' + esc(s.tp) + '</b></p>' + (s.fi ? '<p class="sm">' + esc(s.fi) + '</p>' : '') + '</div>'; }).join('') + '</div>';
    }
    return h;
  }

  /* ---------- exports for other files ---------- */
  Object.assign(G, { $: $, $$: $$, esc: esc, pct: pct, n2: n2, toast: toast, modal: modal, closeModal: closeModal, go: go, cur: cur, agentsFor: agentsFor, localDay: localDay, dshort: dshort, dlong: dlong, av: av, initials: initials, monthLabel: monthLabel,
    renderView: renderView, buildShell: buildShell, loadMonth: loadMonth, useDb: useDb, setTheme: setTheme, isOjt: isOjt, table: table, fetchJson: fetchJson, route: route, homeId: homeId, countUp: countUp });
})();
