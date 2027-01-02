/* app.js - core: data loading, shell, router, Overview, My Performance and all detail views. */
(function () {
  'use strict';
  var G = window.GX = { db: null, user: null, cfg: {}, proc: 'All', sel: null, tlSel: '', months: [], month: null, pages: {} };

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
  var lastFocus = null;
  function modal(html, cls) {
    var m = $('#modal');
    lastFocus = document.activeElement;
    m.innerHTML = '<div class="sheet ' + (cls || '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    m.hidden = false;
    m.onclick = function (e) { if (e.target === m) closeModal(); };
    document.addEventListener('keydown', trapKeys);
    var f = m.querySelector('input, select, textarea, button');
    if (f) setTimeout(function () { try { f.focus(); } catch (e) {} }, 30);
    return m;
  }
  function trapKeys(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key !== 'Tab') return;
    var m = $('#modal'); if (!m || m.hidden) return;
    var f = $$('input, select, textarea, button, a[href]', m).filter(function (el) {
      return !el.disabled && (el.offsetParent !== null || el === document.activeElement);
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function closeModal() {
    var m = $('#modal'); m.hidden = true; m.innerHTML = '';
    document.removeEventListener('keydown', trapKeys);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
    lastFocus = null;
  }
  function countUp(el, to, dec, suffix) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || isNaN(to)) { el.textContent = to.toFixed(dec) + (suffix || ''); return; }
    var t0 = performance.now(), D = 600;
    (function step(t) { var p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = (to * e).toFixed(dec) + (suffix || ''); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  var STC = { g: 'Full', y: 'Partial', r: 'Zero', n: 'No data' };

  /* ---------- data ---------- */
  var FETCH_TIMEOUT = 15000; // ms - a hung request must never leave the user on a blank screen
  function httpErr(u, status) { var e = new Error(u + ' -> HTTP ' + status); e.retriable = status >= 500; return e; }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  async function fetchJson(u, opts) {
    opts = opts || {};
    var tries = opts.retries == null ? 2 : opts.retries, to = opts.timeout || FETCH_TIMEOUT;
    var url = u + (u.indexOf('?') < 0 ? '?v=' : '&v=') + Date.now(), err;
    for (var i = 0; i < tries; i++) {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, to) : null;
      try {
        var r = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
        if (!r.ok) throw httpErr(u, r.status);
        return await r.json();
      } catch (e) {
        err = e;
        if (e.retriable == null) e.retriable = !/HTTP \d+/.test(String(e.message));
        if (!e.retriable || i + 1 >= tries) break;
        await sleep(400 * (i + 1));
      } finally { if (timer) clearTimeout(timer); }
    }
    throw err;
  }
  function useDb(db, months) {
    // a broken/partial data file must degrade, not blank the app with a TypeError
    db = (db && typeof db === 'object') ? db : {};
    if (!Array.isArray(db.agents)) db.agents = [];
    if (!db.processes || typeof db.processes !== 'object') db.processes = {};
    G.db = db; G.month = db.month || '';
    if (months) G.months = months;
    G.byEid = {}; db.agents.forEach(function (a) { if (a && a.eid != null) G.byEid[a.eid] = a; });
    var pr = db.processes || {}, first = Object.keys(pr)[0];
    G.params = (first && pr[first].meta && pr[first].meta.params) ? pr[first].meta.params : [];
    G.pmeta = {}; G.params.forEach(function (p) { G.pmeta[p.k] = p; });
    if (G.sel && !G.byEid[G.sel]) G.sel = null;
  }
  var loadSeq = 0; // rapid month switching: ignore the answer of a request that is no longer the newest one
  /* parsed month cache (memory only, 5 min TTL): switching back to a month you just viewed is instant
   * instead of re-fetching + re-parsing ~2 MB of JSON; anything older is fetched fresh again. */
  var MONTH_TTL = 5 * 60 * 1000;
  var monthCache = {};
  function loadMonth(key) {
    var seq = ++loadSeq;
    var url = 'data/' + (key ? key + '.json' : 'dashboard.json');
    var hit = monthCache[url];
    if (hit && Date.now() - hit.at < MONTH_TTL) {
      if (seq !== loadSeq) return Promise.resolve(false);
      useDb(hit.db);
      return Promise.resolve(true);
    }
    return fetchJson(url).then(function (db) {
      if (seq !== loadSeq) return false;
      monthCache[url] = { at: Date.now(), db: db };
      useDb(db);
      return true;
    });
  }
  // a supervisor only ever sees his/her own team (screen scoping; the data files themselves are the same for everyone)
  function isSup() { return G.user && G.user.role === 'supervisor'; }
  function scoped() { return G.user && G.user.role !== 'admin'; }
  // supervisor: own team (own name); agent: the team of his/her own Team Leader; admin: everything
  function scopeTl() { if (!G.user || G.user.role === 'admin') return null; if (G.user.role === 'supervisor') return G.user.name; var me = G.byEid[G.user.eid]; return me ? me.tl : '__none__'; }
  function mine(a) { var t = scopeTl(); return !t || norm(a.tl) === norm(t); }
  function myTl() { if (!G.user) return ''; var a = G.db.agents.filter(mine)[0]; return a ? a.tl : (G.user.role === 'supervisor' ? G.user.name : ''); }
  function agentsFor(proc) { return G.db.agents.filter(function (a) { return mine(a) && (!proc || proc === 'All' || a.process === proc); }); }
  function monthLabel(k) { var m = G.months.filter(function (x) { return x.key === k; })[0]; return m ? m.label : k; }
  function cur() {
    if (!G.user) return null;
    // agents are always limited to their OWN data - G.sel cannot make them see anyone else
    if (G.user.role === 'agent') return G.byEid[G.user.eid] || null;
    var a = G.sel ? G.byEid[G.sel] : null;
    return a && mine(a) ? a : null;
  }
  function isOjt(a) { return /ojt/i.test(a.section || ''); }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  // the floor supervisors (= team leaders) of this site; the portal also adds every TL found in the data
  var SUPERVISORS = ['Md Ariful Mowla Neloy', 'Mohammad Sabbir Hossain', 'Mohammad Imam Hossain', 'Nusrat Jahan Tamanna', 'Sattazit Gosh', 'Shajjadul Rhythm', 'Fahad Hridoy', 'Sanjida Islam Tinny', 'Antar Das'];
  function supNames() { var seen = {}, out = []; SUPERVISORS.concat(G.db ? G.db.agents.map(function (a) { return a.tl; }) : []).forEach(function (n) { var k = norm(n); if (k && !seen[k]) { seen[k] = 1; out.push(n); } }); return out.sort(); }
  function tlList(proc) { var m = {}; agentsFor(proc).forEach(function (a) { if (a.tl) m[a.tl] = (m[a.tl] || 0) + 1; }); return Object.keys(m).sort().map(function (t) { return { tl: t, n: m[t] }; }); }
  function teamOf(name) { return G.db.agents.filter(function (a) { return norm(a.tl) === norm(name); }); }
  var enc = encodeURIComponent;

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
    var d = a ? lastDataDate(k, a) : '';
    return '<button class="mcard st-' + (o.st || 'n') + '" data-go="' + goto + '"><span class="lb">' + esc(m.label) + '</span><span class="vl">' + fval(k, o, a) + '</span>' +
      '<span class="tg">' + (ftarget(k, o) || '&nbsp;') + '</span><span class="pt"><span>' + fpts(o) + '</span><span class="chip">' + STC[o.st || 'n'] + '</span></span>' +
      (d ? '<span class="sm mut" style="font-size:11px">📅 till ' + dshort(d) + '</span>' : '') + '</button>';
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
    admin: [['overview', 'Overview', 'M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-5H4z'], ['perf', 'My Performance', 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0'], ['callback', 'Callback Input', 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z'], ['observe', 'Observation', 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z'], ['requests', 'Requests', 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5'], ['audit', 'Audit Data', 'M9 3h6l1 2h3v16H5V5h3zM9 12l2 2 4-4'], ['voice', 'Employee Voice', 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5'], ['tlkpi','Supervisor KPI','M4 19V9m6 10V5m6 14v-7m5 7H3'], ['agkpi','Agent KPI','M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0M17 5l2 2 3-3'], ['learn','Learning Modality','M12 2a10 10 0 100 20 10 10 0 000-20zm-2 5l7 5-7 5V7z'], ['dtask', 'Daily Task', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h4'], ['maudit', "Mentor's Audit", 'M9 3h6l1 2h3v16H5V5h3zM9 12l2 2 4-4']],
    supervisor: [['perf', 'My Performance', 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0'], ['overview', 'Dashboard', 'M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-5H4z'], ['callback', 'Callback Input', 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z'], ['observe', 'Observation', 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z'], ['requests', 'Request', 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5'], ['tlkpi','Supervisor KPI','M4 19V9m6 10V5m6 14v-7m5 7H3'], ['agkpi','Agent KPI','M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0M17 5l2 2 3-3'], ['learn','Learning Modality','M12 2a10 10 0 100 20 10 10 0 000-20zm-2 5l7 5-7 5V7z'], ['dtl', 'Team Leader Task', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h4']],
    agent: [['perf', 'My Performance', 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0'], ['callback', 'Callback Input', 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z'], ['observe', 'Observation', 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z'], ['require', 'Requirement', 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5'], ['voice', 'Employee Voice', 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5'], ['agkpi','My KPI','M12 12a4 4 0 100-8 4 4 0 000 8zm-7 9a7 7 0 0114 0M17 5l2 2 3-3'], ['learn','Learning Modality','M12 2a10 10 0 100 20 10 10 0 000-20zm-2 5l7 5-7 5V7z']],
    mentor: [['dmt', 'Mentor Daily Task', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h4'], ['mdaily', 'Daily Audit Submit', 'M9 3h6l1 2h3v16H5V5h3zM9 12l2 2 4-4'], ['mdash', 'Audit Dashboard', 'M4 19V9m6 10V5m6 14v-7m5 7H3'], ['myaudit', 'My Audit', 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5']]

  };
  // Password page (js/pwd.js): every role can change its own password; admin also resets others (admin-only section)
  Object.keys(NAV).forEach(function (r) { NAV[r].push(['pwd', 'Password', 'M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z']); });
  function route() {
    var h = (location.hash || '').replace(/^#\/?/, ''), p = h.split('/');
    return { id: p[0] || '', arg: p.slice(1).join('/') };
  }
  function go(h) { if (location.hash === h) renderView(); else location.hash = h; }
  // an unknown/corrupt role falls back to the most restricted navigation (least privilege)
  // Two supervisors get the admin's Mentor Task and Mentor's Audit pages in VIEW-ONLY mode.
  // The Google Script (MA_VIEWERS in mentor_audit.gs) enforces this too; this list only shows the menu.
  var MENTOR_VIEWERS = ['Sattazit Gosh', 'Shajjadul Rhythm'];
  var VIEWER_NAV = [['dtask', 'Mentors Daily Task', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h4'], ['maudit', 'Mentors Audit', 'M9 3h6l1 2h3v16H5V5h3zM9 12l2 2 4-4']];
  function normName(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function isMentorViewer() { var u = G.user; return !!(u && u.role === 'supervisor' && MENTOR_VIEWERS.some(function (n) { return normName(n) === normName(u.name); })); }
  function navOf(role) { return (role === 'supervisor' && isMentorViewer()) ? NAV.supervisor.concat(VIEWER_NAV) : NAV[role]; }
  G.isMentorViewer = isMentorViewer;
  function roleOf() { return (G.user && G.user.role && NAV[G.user.role]) ? G.user.role : 'agent'; }
  function homeId() { var r = roleOf(); return r === 'admin' ? 'overview' : r === 'mentor' ? 'dmt' : 'perf'; }
  function allowed(id) {
    // team-wide pages ('t' = metric per team, 'tl' = one team) are for supervisor/admin only - agents must
    // never see other agents' names or numbers, not even through a hand-typed URL
    if (id === 'd') return true; if (id === 't') return roleOf() !== 'agent'; if (id === 'tl') return roleOf() !== 'agent';
    return navOf(roleOf()).some(function (n) { return n[0] === id; });
  }
  // may the current user open this agent's full performance? (agents: only themselves)
  function canOpen(eid) {
    if (!G.user) return false;
    if (G.user.role === 'agent') return String(eid) === String(G.user.eid);
    var a = G.byEid[eid]; return !!(a && mine(a));
  }
  var progTimer;
  function progress() {
    var b = $('.topbar'); if (!b) return; clearTimeout(progTimer);
    b.style.opacity = 1; b.style.width = '70%'; progTimer = setTimeout(function () { b.style.width = '100%'; setTimeout(function () { b.style.opacity = 0; b.style.width = '0'; }, 250); }, 120);
  }

  /* ---------- shell ---------- */
  function buildShell() {
    var role = roleOf(), admin = role === 'admin', app = $('#app');
    var SHORT = { 'My Performance': 'Perform', 'Callback Input': 'Callback', 'Observation': 'Observe', 'Employee Voice': 'Voice', 'Dashboard': 'Dashboard', 'Requirement': 'Roster', 'Audit Data': 'Audit', 'Supervisor KPI': 'TL KPI', 'Agent KPI': 'Ag KPI', 'Learning Modality': 'Learn', 'Daily Audit Submit': 'Submit', 'Audit Dashboard': 'Dash', "Mentor's Audit": 'Mentor Audit', 'My Audit': 'My Audit', 'Mentors Daily Task': 'Mentor Task', 'Mentors Audit': 'Mentor Audit' };
    var navHtml = navOf(role).map(function (n, i) { return '<a href="#/' + n[0] + '" data-nav="' + n[0] + '" aria-label="' + n[1] + '" style="--i:' + i + '"><svg viewBox="0 0 24 24"><path d="' + n[2] + '"/></svg><span class="sh">' + (SHORT[n[1]] || n[1]) + '</span><span class="fl">' + n[1] + '</span></a>'; }).join('') + '<div class="nav-ver">Genex CTG &middot; ' + (G.VERSION || '') + '</div>';
    app.innerHTML =
      '<div class="topbar"></div><header class="hd"><div class="hd-r1">' +
      '<button class="icon-btn logout" id="btnLogout" title="Log out"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg><span class="lbl">Logout</span></button>' +
      '<button class="hd-home" id="btnHome" title="Home" aria-label="Home"><img class="hd-logo" src="assets/genex-logo-white.png" alt="Genex"></button><div class="hd-title"><b>CTG Performance</b>Genex PLC</div><span class="grow"></span>' +
      '<button class="icon-btn" id="btnBack" title="Back" aria-label="Back"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<button class="icon-btn" id="btnRefresh" title="Refresh" aria-label="Refresh"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/></svg></button>' +
      '<button class="icon-btn" id="btnTheme" title="Light / dark"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>' +
      (admin ? '<button class="icon-btn" id="btnUpdate" title="Update Data (upload the two Excel files)">⇪<span class="lg-only">&nbsp;Update Data</span></button>' : '') +
      '<button class="icon-btn apk-btn" data-apk title="Download the Android app (APK)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14"/></svg><span class="lbl">APK</span></button>' +
      '</div><div class="hd-r2"><select id="selMonth" aria-label="Month"></select>' +
      (admin ? '<div class="seg" id="segProc"><button data-p="All">All</button><button data-p="Premium">Premium</button><button data-p="Mass">Mass</button></div>' +
        '' : '<span class="chip" style="background:rgba(255,255,255,.18);color:#fff" id="chipProc"></span>') +
      '</div>' + (admin ? '<div class="hd-r2 hd-r3"><select id="selTL" aria-label="Team Leader"></select><select id="selAgent" aria-label="Agent"></select></div>' : '') + '</header><main class="view" id="view"></main><nav class="nav" id="nav">' + navHtml + '</nav><button class="nav-tg" id="navTg" aria-label="Menu" aria-expanded="false" title="Show / hide menu"><i></i><i></i><i></i></button>';
    (function () {
      var NS = 'gx_nav_open', tg = $('#navTg'), mq = window.matchMedia ? window.matchMedia('(max-width:899px)') : { matches: false };
      function setNav(o, save) { document.body.classList.toggle('nav-open', !!o); tg.setAttribute('aria-expanded', o ? 'true' : 'false'); if (save) { try { localStorage.setItem(NS, o ? '1' : '0'); } catch (e) {} } }
      var st = null; try { st = localStorage.getItem(NS); } catch (e) {}
      setNav(st === '1', false);
      tg.onclick = function () { setNav(!document.body.classList.contains('nav-open'), true); };
      $('#nav').addEventListener('click', function (e) { if (e.target.closest('a') && mq.matches) setNav(false, true); });
      document.addEventListener('click', function (e) { if (mq.matches && document.body.classList.contains('nav-open') && !e.target.closest('#nav') && !e.target.closest('#navTg')) setNav(false, true); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setNav(false, true); });
    })();
    $('#btnLogout').onclick = function () { GxAuth.clear(); location.hash = ''; location.reload(); };
    var home = NAV[G.user.role][0][0];
    $('#btnHome').onclick = function () { if (location.hash === '#/' + home) { window.scrollTo({ top: 0, behavior: 'smooth' }); G.renderView(); } else location.hash = '#/' + home; };
    $('#btnBack').onclick = function () { if (history.length > 1 && location.hash && location.hash !== '#/' + home) history.back(); else location.hash = '#/' + home; };
    $('#btnRefresh').onclick = function () { $('#btnRefresh').classList.add('spin'); setTimeout(function () { location.reload(); }, 250); };
    $('#btnTheme').onclick = function () { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); };
    if (admin) {
      $('#btnUpdate').onclick = function () { GX.pages.updater && GX.pages.updater(); };
      $$('#segProc button').forEach(function (b) { b.onclick = function () { G.proc = b.dataset.p; if (G.tlSel && !tlList(G.proc).some(function (x) { return x.tl === G.tlSel; })) { G.tlSel = ''; G.sel = null; } syncHeader(); if (['tl', 'perf', 'd'].indexOf(route().id) >= 0 && !G.tlSel) go('#/overview'); else renderView(); }; });
      $('#selTL').onchange = function () {
        G.tlSel = this.value; G.sel = null; syncHeader();
        go(G.tlSel ? '#/tl/' + enc(G.tlSel) : '#/overview');
      };
      $('#selAgent').onchange = function () {
        var v = this.value;
        if (v === '*') { G.sel = null; go('#/tl/' + enc(G.tlSel)); return; }
        if (!v) { G.sel = null; syncHeader(); return; }
        G.sel = v; G.tlSel = G.byEid[v].tl; syncHeader(); go('#/perf');
      };
    } else if (G.user.role === 'supervisor') { $('#chipProc').textContent = 'Supervisor · ' + G.user.name; }
    else { var me = G.byEid[G.user.eid]; $('#chipProc').textContent = me ? me.process + ' · ' + me.tl : ''; }
    $('#selMonth').innerHTML = G.months.map(function (m) { return '<option value="' + m.key + '"' + (m.key === G.month ? ' selected' : '') + '>' + esc(m.label) + '</option>'; }).join('');
    $('#selMonth').onchange = async function () { try { await loadMonth(this.value); syncHeader(); renderView(); } catch (e) { toast('Could not load that month: ' + e.message, 'err'); } };
    syncHeader();
  }
  function syncHeader() {
    if (G.user.role !== 'admin') return;
    $$('#segProc button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === G.proc); });
    var tls = tlList(G.proc), ts = $('#selTL'), as = $('#selAgent'); if (!ts) return;
    if (G.sel && !G.byEid[G.sel]) G.sel = null;
    ts.innerHTML = '<option value="">Team Leader…</option>' + tls.map(function (x) { return '<option value="' + esc(x.tl) + '"' + (x.tl === G.tlSel ? ' selected' : '') + '>' + esc(x.tl) + ' (' + x.n + ')</option>'; }).join('');
    var list = (G.tlSel ? agentsFor(G.proc).filter(function (x) { return x.tl === G.tlSel; }) : agentsFor(G.proc));
    as.innerHTML = (G.tlSel ? '<option value="*">All agents of this TL (' + list.length + ')</option>' : '<option value="">Agent…</option>') +
      list.map(function (x) { return '<option value="' + x.eid + '"' + (x.eid === G.sel ? ' selected' : '') + '>' + esc(x.name) + ' · ' + x.eid + '</option>'; }).join('');
    as.value = G.sel || (G.tlSel ? '*' : '');
  }
  function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('gx_theme', t); } catch (e) {} var m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#1a1222' : '#68267D'; }
  function setActiveNav(id) { $$('#nav a').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === id || (id === 'd' && a.dataset.nav === 'perf') || ((id === 't' || id === 'tl') && a.dataset.nav === 'overview')); }); }
  /* ---- per-metric "data updated till" ---- */
  // the last date on which THIS metric actually has data for this agent
  // (dkb -> a.dk days, audits -> q.calls dates, aht/csat -> tracker days, breaks -> break rows, everything else -> attendance days)
  function lastDataDate(k, a) {
    var ds = [], i, r;
    var max = function (arr) { arr.sort(); return arr.length ? arr[arr.length - 1] : ''; };
    if (k === 'dkb' && Array.isArray(a.dk)) { for (i = 0; i < a.dk.length; i++) if (a.dk[i] && a.dk[i][0]) ds.push(String(a.dk[i][0]).slice(0, 10)); return max(ds); }
    if ((k === 'ce' || k === 'emp' || k === 'fcr' || k === 'esc' || k === 'rtc') && a.q && Array.isArray(a.q.calls)) { for (i = 0; i < a.q.calls.length; i++) if (a.q.calls[i] && a.q.calls[i].d) ds.push(String(a.q.calls[i].d).slice(0, 10)); return max(ds); }
    if (k === 'aht' && a.ah && Array.isArray(a.ah.days)) { for (i = 0; i < a.ah.days.length; i++) { r = a.ah.days[i]; if (r && r[0] && typeof r[3] === 'number') ds.push(String(r[0]).slice(0, 10)); } return max(ds); }
    if (k === 'csat' && a.cf && Array.isArray(a.cf.days)) { for (i = 0; i < a.cf.days.length; i++) { r = a.cf.days[i]; if (r && r[0]) ds.push(String(r[0]).slice(0, 10)); } return max(ds); }
    if (k === 'sd' && Array.isArray(a.sd)) { for (i = 0; i < a.sd.length; i++) if (a.sd[i] && a.sd[i].d) ds.push(String(a.sd[i].d).slice(0, 10)); return max(ds); }
    if (k === 'brk' && Array.isArray(a.at)) { for (i = 0; i < a.at.length; i++) { r = a.at[i]; if (r && r.d && (r.tb > 0 || r.ob > 0)) ds.push(String(r.d).slice(0, 10)); } if (ds.length) return max(ds); }
    if (k === 'lag' && Array.isArray(a.at)) { for (i = 0; i < a.at.length; i++) { r = a.at[i]; if (r && r.d && r.tr > 0) ds.push(String(r.d).slice(0, 10)); } if (ds.length) return max(ds); }
    // everything else (adh, lhc, quiz, kpi/final, …): the agent's overall last data day
    if (Array.isArray(a.at)) for (i = 0; i < a.at.length; i++) if (a.at[i] && a.at[i].d) ds.push(String(a.at[i].d).slice(0, 10));
    if (Array.isArray(a.dk)) for (i = 0; i < a.dk.length; i++) if (a.dk[i] && a.dk[i][0]) ds.push(String(a.dk[i][0]).slice(0, 10));
    if (a.ah && Array.isArray(a.ah.days)) for (i = 0; i < a.ah.days.length; i++) if (a.ah.days[i] && a.ah.days[i][0]) ds.push(String(a.ah.days[i][0]).slice(0, 10));
    if (a.cf && Array.isArray(a.cf.days)) for (i = 0; i < a.cf.days.length; i++) if (a.cf.days[i] && a.cf.days[i][0]) ds.push(String(a.cf.days[i][0]).slice(0, 10));
    if (a.q && Array.isArray(a.q.calls)) for (i = 0; i < a.q.calls.length; i++) if (a.q.calls[i] && a.q.calls[i].d) ds.push(String(a.q.calls[i].d).slice(0, 10));
    if (Array.isArray(a.sd)) for (i = 0; i < a.sd.length; i++) if (a.sd[i] && a.sd[i].d) ds.push(String(a.sd[i].d).slice(0, 10));
    return max(ds);
  }
  // the same, maximum across a list of agents (team "All agents" pages)
  function teamTill(k, L) { var best = ''; (L || []).forEach(function (a) { var d = lastDataDate(k, a); if (d > best) best = d; }); return best; }
  function tillLine(dateIso, label, suffix) {
    if (!dateIso) return '';
    var dt = new Date(String(dateIso).length === 10 ? dateIso + 'T00:00:00' : dateIso);
    var txt = isNaN(dt) ? esc(String(dateIso)) : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return '<p class="sm mut" style="margin:0 0 10px">📅 ' + (label ? esc(label) + ' ' : '') + 'data updated till <b>' + txt + '</b>' + (suffix ? ' · ' + esc(suffix) : '') + '</p>';
  }
  // top-of-page note: the freshest data day across everyone (NOT the file's upload time)
  function updatedNote() {
    var best = teamTill('kpi', (G.db && G.db.agents) || []);
    if (!best) {
      var iso = G.db && G.db.updatedAt, dt = iso ? new Date(iso) : null;
      if (dt && !isNaN(dt)) return tillLine(dt.toISOString().slice(0, 10), '', monthLabel(G.month));
      return '';
    }
    return tillLine(best, '', monthLabel(G.month));
  }
  function renderView() {
    var r = route();
    if (!allowed(r.id)) { location.replace('#/' + homeId()); return; }
    var v = $('#view'); if (!v) return;
    document.body.dataset.pg = r.id; progress(); setActiveNav(r.id); window.scrollTo(0, 0);
    var html;
    try {
      if (r.id === 'overview') html = isSup() ? pageTL('') : pageOverview();
      else if (r.id === 'perf') html = perfPage();
      else if (r.id === 'd') html = pageDetail(r.arg);
      else if (r.id === 't') html = pageTeam(r.arg);
      else if (r.id === 'tl') html = pageTL(r.arg);
      else if (GX.pages[r.id]) html = GX.pages[r.id](r.arg);
      else html = '<div class="empty">Page not found</div>';
    } catch (e) { console.error(e); html = '<div class="banner bad">Something went wrong while drawing this page: ' + esc(e.message) + '</div>'; }
    // detail and team pages show their OWN metric-specific "data updated till" line
    var note = (r.id === 'd' || r.id === 't') ? '' : updatedNote();
    if (html && typeof html.then === 'function') { v.innerHTML = '<div class="empty">Loading…</div>'; html.then(function (h2) { if (route().id === r.id) { v.innerHTML = '<div class="view-in">' + note + h2 + '</div>'; afterRender(v); } }).catch(function (e) { v.innerHTML = '<div class="banner bad">' + esc(e.message) + '</div>'; }); return; }
    v.innerHTML = '<div class="view-in">' + note + html + '</div>'; afterRender(v);
  }
  function afterRender(v) {
    $$('[data-count]', v).forEach(function (el) { countUp(el, parseFloat(el.dataset.count), parseInt(el.dataset.dec || '0', 10), el.dataset.suf || ''); });
    if (GX.after) GX.after(v);
  }
  document.addEventListener('change', function (e) {
    if (e.target.id === 'perfSel') { var v = e.target.value; if (v === '*') { G.sel = null; G.teamAll = true; } else { G.teamAll = false; G.sel = v === (G.user.eid || '#') ? null : v; } renderView(); return; }
    if (e.target.id === 'radTL' && window.__gxRad) { var b = document.getElementById('radBox'); if (b) b.innerHTML = window.__gxRad(e.target.value); } });
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
    var t = e.target.closest('[data-toggle]'); if (t) { var x = document.getElementById(t.dataset.toggle); if (x) x.hidden = !x.hidden; return; }
    var tb = e.target.closest('[data-teamlist]'); if (tb) { G.sel = null; G.teamAll = false; renderView(); return; }
    var od = e.target.closest('[data-open-detail]');
    if (od && canOpen(od.dataset.eid)) { G.sel = od.dataset.eid; G.teamAll = false; if (G.user.role === 'admin' && G.byEid[G.sel]) G.tlSel = G.byEid[G.sel].tl; syncHeader(); go('#/d/' + od.dataset.openDetail); return; }
    var pk = e.target.closest('[data-open-agent]'); if (pk && !canOpen(pk.dataset.openAgent)) return;
    if (pk) { G.sel = pk.dataset.openAgent; G.teamAll = false; if (G.user.role === 'admin' && G.byEid[G.sel]) G.tlSel = G.byEid[G.sel].tl; syncHeader(); go('#/perf'); }
  });

  /* ---------- OVERVIEW (admin) ---------- */
  // the metric cards; tl = '' for the whole site, or a team leader name (then a card opens that TL's agents directly)
  function ovCards(L, tl) {
    var reg = L.filter(function (a) { return !isOjt(a); }), avgFinal = mean(reg, function (a) { return a.final; }), cats = catCounts(L), suf = tl ? '/' + enc(tl) : '';
    var h = '<div class="grid">';
    h += card('Final Score (average)', '<span data-count="' + (avgFinal || 0) + '" data-dec="2">0</span>', 'Regular agents · A+/A/B/C/D: ' + ['A+', 'A', 'B', 'C', 'D'].map(function (c) { return (cats[c] || 0); }).join(' / '), teamSt(avgFinal, 3.5), '#/t/final' + suf, '<span>Max 3.5+</span><span class="chip">Matrix</span>');
    G.params.forEach(function (p) {
      var v = teamVal(p.k, L), s = mean(L, function (a) { return a.p[p.k] ? a.p[p.k].s : null; }), st = teamSt(s, p.max), first = L.filter(function (a) { return a.p[p.k] && (a.p[p.k].t != null || a.p[p.k].tt); })[0];
      var o = { v: v, s: s, m: p.max, st: st, t: first && first.p[p.k].t, tt: first && first.p[p.k].tt };
      h += card(p.label + ' · team', v == null ? '–' : (p.k === 'sd' ? v + '<small> valid complaints</small>' : fval(p.k, o)), ftarget(p.k, o), st, '#/t/' + p.k + suf, '<span>' + (s == null ? '–' : n2(s) + ' of ' + n2(p.max) + ' pts avg') + '</span><span class="chip">' + STC[st] + '</span>');
    });
    var lg = mean(L, lagSec); h += card('Lag (avg / agent)', lg == null ? '–' : fh(Math.round(lg)), 'Target ready − system ready', 'n', '#/t/lag' + suf, '<span>Total ' + fh(sum(L, function (a) { return lagSec(a) || 0; })) + '</span>');
    var rt = sum(L, function (a) { return a.q.rp; }) / Math.max(1, sum(L, function (a) { return a.q.rp + a.q.rf; }));
    h += card('RTC Accuracy', pct(rt), sum(L, function (a) { return a.q.rf; }) + ' RTC fail call(s)', rt >= 0.95 ? 'g' : rt >= 0.85 ? 'y' : 'r', '#/t/rtc' + suf);
    var ob = L.filter(function (a) { return ebSec(a) > 0; });
    h += card('Overbreak', ob.length + '<small> agents</small>', ob.length ? 'Avg extra ' + fh(Math.round(sum(ob, ebSec) / ob.length)) : 'Nobody over target', ob.length ? 'y' : 'g', '#/t/brk' + suf);
    var dk = teamVal('dkb', L), absN = sum(L, function (a) { return a.dk.filter(function (x) { return x[1] === 'A'; }).length; });
    h += card('Team DKB attendance', pct(dk), absN + ' absent record(s) · as of ' + dshort((G.db.processes.Premium || G.db.processes.Mass || { meta: { asOf: {} } }).meta.asOf.dkb), teamSt(dk, 1), '#/t/dkb' + suf);
    return h + '</div>';
  }
  function tlStatsOf(L) {
    var reg = L.filter(function (a) { return !isOjt(a); }), c = catCounts(L);
    return { n: L.length, avg: mean(reg, function (a) { return a.final; }), c: c, ojt: L.length - reg.length, ac: (c['A+'] || 0) + (c.A || 0) + (c.B || 0) + (c.C || 0), d: c.D || 0 };
  }
  // Team leader ranking: members, average final, and how many are in A+ / A / B / C (= "A to C") and D
  function tlRanking(all) {
    var by = {}; all.forEach(function (a) { (by[a.tl] = by[a.tl] || []).push(a); });
    var rows = Object.keys(by).map(function (tl) { var st = tlStatsOf(by[tl]); st.tl = tl; st.proc = by[tl][0].process; return st; })
      .sort(function (x, y) { return (y.avg == null ? -9 : y.avg) - (x.avg == null ? -9 : x.avg); });
    return '<div class="sp"></div><div class="card"><h3>🏁 Team Leader ranking</h3><p class="sm mut">Ranked by the average final score of regular agents. <b>A–C</b> = how many agents are in A+, A, B or C together. OJT agents (different scale) are only counted in Members. Tap a team leader to open the team.</p>' +
      table([['#'], ['Team Leader'], ['Members', 'num'], ['Avg', 'num'], ['A–C', 'num']],
        rows.map(function (r, i) { return '<tr class="clk" data-go="#/tl/' + enc(r.tl) + '"><td>' + (i + 1) + '</td><td><b>' + esc(r.tl) + '</b><br><span class="sm mut">' + r.proc + (r.ojt ? ' · ' + r.ojt + ' OJT' : '') + '</span><br><span class="sm">A+ <b>' + (r.c['A+'] || 0) + '</b> · A <b>' + (r.c.A || 0) + '</b> · B <b>' + (r.c.B || 0) + '</b> · C <b>' + (r.c.C || 0) + '</b> · D <b class="' + (r.d ? 'tag-r' : '') + '">' + r.d + '</b></span></td><td class="num">' + r.n + '</td><td class="num"><b>' + n2(r.avg) + '</b></td><td class="num"><b class="tag-g">' + r.ac + '</b></td></tr>'; })) + '</div>';
  }

  // small "how many failed" line under CE / Empathy / Escalation / DKB cells of the Team Leader table
  function failCounts(k, L) {
    if (k === 'ce') return [sum(L, function (a) { return a.q.ce; }), 'CE call', 'CE calls'];
    if (k === 'emp') return [sum(L, function (a) { return a.q.calls.filter(function (c) { return c.ef > 0; }).length; }), 'call with empathy missing', 'calls with empathy missing'];
    if (k === 'esc') return [sum(L, function (a) { return a.es.i; }), 'wrong ticket', 'wrong tickets'];
    if (k === 'dkb') return [sum(L, function (a) { return a.dk.filter(function (x) { return x[1] === 'A'; }).length; }), 'DKB absent day', 'DKB absent days'];
    return null;
  }
  function failLine(k, L) { var f = failCounts(k, L); if (!f) return ''; return '<br><span class="sm ' + (f[0] ? 'tag-r' : 'mut') + '">' + f[0] + ' ' + (f[0] === 1 ? f[1] : f[2]) + '</span>'; }
  function tlGroups(all) { var by = {}; all.forEach(function (a) { (by[a.tl] = by[a.tl] || []).push(a); }); return Object.keys(by).sort(function (x, y) { var a = tlStatsOf(by[x]).avg, b = tlStatsOf(by[y]).avg; return (b == null ? -9 : b) - (a == null ? -9 : a); }).map(function (t) { return { tl: t, L: by[t], st: tlStatsOf(by[t]) }; }); }
  function achv(L, p) { var v = mean(L, function (a) { return a.p[p.k] && a.p[p.k].s != null && p.max ? Math.max(0, Math.min(1, a.p[p.k].s / p.max)) : null; }); return v; }
  function shortLbl(p) { var m = /\(([^)]+)\)/.exec(p.label); return m && m[1].length <= 8 ? m[1] : p.label.replace(/\(.*\)/, '').trim(); }
  function heatCol(v) { if (v == null) return 'background:var(--nbg)'; var h = Math.round(v * 120); return 'background:hsl(' + h + ',62%,' + (document.documentElement.dataset.theme === 'dark' ? '30%' : '82%') + ')'; }

  // --- analysis charts for the admin / manager: compare every Team Leader at a glance ---
  function chartBars(G2) {
    var mx = Math.max.apply(null, G2.map(function (g) { return g.st.avg || 0; }).concat([0.01])), tot = mean(G2.reduce(function (r, g) { return r.concat(g.L.filter(function (a) { return !isOjt(a); })); }, []), function (a) { return a.final; });
    return '<div class="card glass ch"><h3>🏁 Average final score by Team Leader</h3><p class="sm mut">Regular agents only. The line is the all-team average (' + n2(tot) + ').</p><div class="hb">' + G2.map(function (g) {
      var w = (g.st.avg || 0) / mx * 100, cls = g.st.avg != null && tot != null && g.st.avg >= tot ? 'up' : 'dn';
      return '<div class="hb-r" data-go="#/tl/' + enc(g.tl) + '"><span class="hb-n">' + esc(g.tl) + '</span><span class="hb-t"><i class="' + cls + '" style="width:' + w.toFixed(1) + '%"></i><u style="left:' + ((tot || 0) / mx * 100).toFixed(1) + '%"></u></span><b>' + n2(g.st.avg) + '</b></div>';
    }).join('') + '</div></div>';
  }
  function chartCats(G2) {
    var cs = ['A+', 'A', 'B', 'C', 'D'];
    return '<div class="card glass ch"><h3>🎯 Category mix of every Team Leader</h3><p class="sm mut">Share of regular agents in each category.</p><div class="hb">' + G2.map(function (g) {
      var c = g.st.c, t = cs.reduce(function (x, k) { return x + (c[k] || 0); }, 0) || 1;
      return '<div class="hb-r" data-go="#/tl/' + enc(g.tl) + '"><span class="hb-n">' + esc(g.tl) + '</span><span class="hb-t stk">' + cs.map(function (k) { var n = c[k] || 0; return n ? '<i style="width:' + (n / t * 100).toFixed(1) + '%;background:' + CAT_COL[k] + '" title="' + k + ': ' + n + '"><s>' + n + '</s></i>' : ''; }).join('') + '</span></div>';
    }).join('') + '</div><div class="lg">' + cs.map(function (k) { return '<span><i style="background:' + CAT_COL[k] + '"></i>' + k + '</span>'; }).join('') + '</div></div>';
  }
  function chartProblems(G2) {
    var KS = [['ce', 'CE calls', '#d4424e'], ['emp', 'Empathy-miss calls', '#e0a100'], ['esc', 'Wrong escalations', '#7d3a94'], ['dkb', 'DKB absent days', '#26c2d9']];
    var mxs = {}; KS.forEach(function (k) { mxs[k[0]] = Math.max.apply(null, G2.map(function (g) { return failCounts(k[0], g.L)[0] / g.L.length; }).concat([0.001])); });
    return '<div class="card glass ch"><h3>⚠️ Problems per agent</h3><p class="sm mut">Average count per agent in the team (hover / long-press for the team total). Shorter bar = better.</p><div class="pb">' + G2.map(function (g) {
      return '<div class="pb-r" data-go="#/tl/' + enc(g.tl) + '"><b>' + esc(g.tl) + '</b><div>' + KS.map(function (k) { var f = failCounts(k[0], g.L), per = f[0] / g.L.length; return '<span class="pb-b" title="' + k[1] + ': ' + f[0] + ' total"><i style="width:' + Math.max(per ? 3 : 0, per / mxs[k[0]] * 100).toFixed(1) + '%;background:' + k[2] + '"></i><em>' + per.toFixed(1) + '</em></span>'; }).join('') + '</div></div>';
    }).join('') + '</div><div class="lg">' + KS.map(function (k) { return '<span><i style="background:' + k[2] + '"></i>' + k[1] + '</span>'; }).join('') + '</div></div>';
  }
  function radarSvg(L, all) {
    var ps = G.params, n = ps.length, R = 92, cx = 130, cy = 120;
    function pt(i, v) { var a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; }
    function poly(list, col, fill) { var d = ps.map(function (p, i) { var v = achv(list, p); return pt(i, v == null ? 0 : v).map(function (x) { return x.toFixed(1); }).join(','); }).join(' '); return '<polygon points="' + d + '" fill="' + fill + '" stroke="' + col + '" stroke-width="2" stroke-linejoin="round"/>'; }
    var grid = [0.25, 0.5, 0.75, 1].map(function (r) { return '<polygon points="' + ps.map(function (p, i) { return pt(i, r).map(function (x) { return x.toFixed(1); }).join(','); }).join(' ') + '" fill="none" stroke="var(--line)" stroke-width="1"/>'; }).join('');
    var axes = ps.map(function (p, i) { var e = pt(i, 1), l = pt(i, 1.16); return '<line x1="' + cx + '" y1="' + cy + '" x2="' + e[0].toFixed(1) + '" y2="' + e[1].toFixed(1) + '" stroke="var(--line)"/><text x="' + l[0].toFixed(1) + '" y="' + (l[1] + 3).toFixed(1) + '" text-anchor="middle" font-size="8.5" fill="var(--mut)">' + esc(shortLbl(p)) + '</text>'; }).join('');
    return '<svg viewBox="-24 0 308 240" class="radar" role="img" aria-label="KPI radar">' + grid + axes + poly(all, '#8a8d91', 'rgba(138,141,145,.18)') + (L ? poly(L, '#68267d', 'rgba(104,38,125,.28)') : '') + '</svg>';
  }
  function chartRadar(G2, all) {
    return '<div class="card glass ch"><h3>🕸️ Team Leader vs all-team KPI profile</h3><p class="sm mut">Pick a Team Leader. Purple = that team, grey = all teams. Further out = closer to the maximum points.</p><select id="radTL" class="rad-sel">' + G2.map(function (g) { return '<option>' + esc(g.tl) + '</option>'; }).join('') + '</select><div id="radBox" class="rad-box">' + radarSvg(G2[0].L, all) + '</div><div class="lg"><span><i style="background:#68267d"></i>Team Leader</span><span><i style="background:#8a8d91"></i>All teams</span></div></div>';
  }
  function tlAnalysis(L) {
    var G2 = tlGroups(L); if (G2.length < 2) return '';
    window.__gxRad = function (tl) { var g = G2.filter(function (x) { return x.tl === tl; })[0]; return g ? radarSvg(g.L, L) : ''; };
    return '<div class="sp"></div><h3 class="sec-h">📊 Team Leader analysis</h3><div class="grid c2 ch-grid">' + chartBars(G2) + chartCats(G2) + chartProblems(G2) + chartRadar(G2, L) + '</div><div id="gxAllTl"></div>';
  }

  // every Team Leader x every KPI: team value (small) and average points (bold); scroll sideways on a phone
  function tlKpiTable(all) {
    var by = {}; all.forEach(function (a) { (by[a.tl] = by[a.tl] || []).push(a); });
    var names = Object.keys(by).sort(function (x, y) { var a = tlStatsOf(by[x]).avg, b = tlStatsOf(by[y]).avg; return (b == null ? -9 : b) - (a == null ? -9 : a); });
    var head = '<th>Team Leader</th>' + G.params.map(function (p) { var m = /\(([^)]+)\)/.exec(p.label), sh = m && m[1].length <= 8 ? m[1] : p.label.replace(/\(.*\)/, '').trim(); return '<th class="num" title="' + esc(p.label) + '">' + esc(sh) + '</th>'; }).join('');
    var rows = names.map(function (tl) {
      var L = by[tl], cells = G.params.map(function (p) {
        var v = teamVal(p.k, L), sc = mean(L, function (a) { return a.p[p.k] ? a.p[p.k].s : null; }), c = teamSt(sc, p.max);
        var txt = v == null ? '–' : (p.k === 'sd' ? String(v) : fval(p.k, { v: v, s: sc, m: p.max }));
        return '<td class="num kc kc-' + c + '" data-go="#/t/' + p.k + '/' + enc(tl) + '" style="cursor:pointer"><b>' + txt + '</b>' + failLine(p.k, L) + '</td>';
      }).join('');
      return '<tr><td data-go="#/tl/' + enc(tl) + '" style="cursor:pointer"><b>' + esc(tl) + '</b><br><span class="sm mut">' + by[tl][0].process + ' · ' + L.length + ' agents</span></td>' + cells + '</tr>';
    });
    return '<div class="sp"></div><div class="card"><h3>📋 All Team Leaders · all KPI</h3><p class="sm mut">Team average of every KPI. Green = good, red = weak. Tap a number to see that KPI for every agent of the Team Leader, then an agent for the details. Tap a Team Leader name to open the team.</p><div class="tw tlk"><table><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div></div>';
  }

  /* ---------- pie (donut) charts: plain SVG, no library ---------- */
  var CAT_COL = { 'A+': '#8dc63f', 'A': '#26c2d9', 'B': '#7d3a94', 'C': '#e0a100', 'D': '#d4424e' };
  function donut(title, items, centerLabel) {
    var tot = items.reduce(function (s, i) { return s + i.v; }, 0), off = 25, segs = '', leg = '';
    items.forEach(function (i) {
      var pc = tot ? i.v / tot * 100 : 0;
      if (i.v > 0) { segs += '<circle class="pie-seg" r="15.9155" cx="21" cy="21" fill="none" stroke="' + i.c + '" stroke-width="7" stroke-dasharray="' + pc.toFixed(3) + ' ' + (100 - pc).toFixed(3) + '" stroke-dashoffset="' + off.toFixed(3) + '"><title>' + esc(i.l) + ': ' + i.v + '</title></circle>'; off -= pc; }
      leg += '<li><i style="background:' + i.c + '"></i><span>' + esc(i.l) + '</span><b>' + i.v + '</b><em>' + (tot ? Math.round(i.v / tot * 100) : 0) + '%</em></li>';
    });
    return '<div class="card glass pie-card"><h3>' + esc(title) + '</h3><div class="pie-row"><svg class="pie" viewBox="0 0 42 42" role="img" aria-label="' + esc(title) + '"><circle r="15.9155" cx="21" cy="21" fill="none" stroke="rgba(125,58,148,.12)" stroke-width="7"/><g>' + segs + '</g>' +
      '<text x="21" y="21.2" text-anchor="middle" class="pie-n">' + tot + '</text><text x="21" y="26.2" text-anchor="middle" class="pie-s">' + esc(centerLabel || 'total') + '</text></svg><ul class="pie-leg">' + leg + '</ul></div></div>';
  }
  function pies(L, byTl) {
    var reg = L.filter(function (a) { return !isOjt(a) && a.cat; }), cnt = {}, h = '';
    ['A+', 'A', 'B', 'C', 'D'].forEach(function (c) { cnt[c] = 0; }); reg.forEach(function (a) { if (cnt[a.cat] != null) cnt[a.cat]++; });
    h += donut('Category split (regular agents)', ['A+', 'A', 'B', 'C', 'D'].map(function (c) { return { l: c, v: cnt[c], c: CAT_COL[c] }; }), 'agents');
    var pal = ['#68267d', '#26c2d9', '#8dc63f', '#e0a100', '#d4424e', '#0e8fa3', '#7d3a94', '#8a8d91'], items;
    if (!byTl) { var m = {}; L.forEach(function (a) { m[a.tl] = (m[a.tl] || 0) + 1; }); items = Object.keys(m).sort().map(function (t, i) { return { l: t, v: m[t], c: pal[i % pal.length] }; }); h += donut('Agents per Team Leader', items, 'agents'); }
    else { var ok = 0, d = 0, nd = 0, oj = 0; L.forEach(function (a) { if (isOjt(a)) oj++; else if (a.noDuty || a.final == null) nd++; else if (a.cat === 'D') d++; else ok++; }); h += donut('Team mix', [{ l: 'A to C', v: ok, c: '#1f9d6b' }, { l: 'D', v: d, c: '#d4424e' }, { l: 'OJT', v: oj, c: '#26c2d9' }, { l: 'No score', v: nd, c: '#8a8d91' }], 'agents'); }
    return '<div class="pies">' + h + '</div>';
  }

  function pageOverview() {
    var L = agentsFor(G.proc), reg = L.filter(function (a) { return !isOjt(a); });
    var best = reg.filter(function (a) { return a.final != null; }).sort(function (a, b) { return b.final - a.final; });
    var h = '<div class="page-title"><h2>Team Overview</h2><span class="chip p">' + (G.proc === 'All' ? 'Premium + Mass' : G.proc) + '</span><span class="chip">' + L.length + ' agents</span><span class="chip c">' + esc(monthLabel(G.month)) + '</span></div>';
    h += dataNote() + '<p class="sm mut">Tap any card to see the Team Leaders’ score for it, then a Team Leader to see the agents, then an agent for the full performance.</p>';
    h += pies(L, false) + ovCards(L, '') + tlKpiTable(L) + tlAnalysis(L);
    setTimeout(function () { if (G.allTlKpiFill) G.allTlKpiFill(); }, 0);
    h += '<div class="sp"></div><div class="card"><h3>🏆 Top 5 leaderboard <button class="btn sm ghost" data-go="#/t/final" style="float:right">By team leader</button></h3><div class="list">' +
      best.slice(0, 5).map(function (a, i) { return '<button class="pitem" data-open-agent="' + a.eid + '"><b style="width:22px;color:var(--p6)">' + (i + 1) + '</b>' + av(a, 'sm') + '<span class="t"><b>' + esc(a.name) + '</b><span class="sm mut">' + a.eid + ' · TL ' + esc(a.tl) + ' · ' + a.process + '</span></span><span class="chip g">' + n2(a.final) + ' · ' + esc(a.cat) + '</span></button>'; }).join('') + '</div></div>';
    h += tlRanking(L);
    return h;
  }
  // one team leader's page: numbers, cards (each card opens that TL's agents) and the agent ranking
  function pageTL(tlEnc) {
    var tl = isSup() ? myTl() : decodeURIComponent(tlEnc || ''), L = G.db.agents.filter(function (a) { return a.tl === tl && mine(a); });
    if (!L.length) return '<div class="empty card">No agents found for this team leader in ' + esc(monthLabel(G.month)) + '.</div>';
    var st = tlStatsOf(L), ranked = L.slice().sort(function (a, b) { return (b.final == null ? -9 : b.final) - (a.final == null ? -9 : a.final); });
    var h = '<div class="page-title">' + back('#/overview') + '<h2>' + (isSup() ? 'My Team Dashboard · ' : '') + esc(tl) + '</h2><span class="chip p">' + esc(L[0].process) + '</span><span class="chip c">' + esc(monthLabel(G.month)) + '</span></div>';
    if (isSup()) h = h.replace(back('#/overview'), '');
    h += stats([['Members', st.n], ['Avg final', n2(st.avg)], ['In A–C', '<span class="tag-g">' + st.ac + '</span>'], ['In D', '<span class="' + (st.d ? 'tag-r' : '') + '">' + st.d + '</span>'], ['OJT', st.ojt]]);
    h += '<p class="sm mut">A+ ' + (st.c['A+'] || 0) + ' · A ' + (st.c.A || 0) + ' · B ' + (st.c.B || 0) + ' · C ' + (st.c.C || 0) + ' · D ' + st.d + ' (regular agents)</p>';
    h += pies(L, true) + ovCards(L, tl);
    h += '<div class="sp"></div><div class="card"><h3>Agents of ' + esc(tl) + '</h3><div class="list">' + ranked.map(function (a, i) {
      return '<button class="pitem" data-open-agent="' + a.eid + '"><b style="width:22px;color:var(--p6)">' + (i + 1) + '</b>' + av(a, 'sm') + '<span class="t"><b>' + esc(a.name) + '</b><span class="sm mut">' + a.eid + (isOjt(a) ? ' · OJT' : '') + (a.rw ? ' · from raw sheets' : '') + '</span></span><span class="chip ' + (a.final == null ? '' : 'g') + '">' + (a.final == null ? (a.noDuty ? 'No duty' : '–') : n2(a.final) + ' · ' + esc(a.cat)) + '</span></button>';
    }).join('') + '</div></div>';
    return h;
  }
  function dataNote() {
    var P = G.db.processes, notes = [];
    Object.keys(P).forEach(function (k) { var a = P[k].meta.asOf || {}; notes.push(k + ': attendance till ' + dshort(a.attendance) + ', DKB till ' + dshort(a.dkb)); });
    return '<div class="banner info sm">ℹ️ Data as per your Excel (' + esc(notes.join(' · ')) + '). Updated ' + esc(String(G.db.updatedAt || '').slice(0, 16).replace('T', ' ')) + '.</div>';
  }

  /* ---------- MY PERFORMANCE ---------- */
  function needAgent() {
    return '<div class="empty card"><h3>Choose an agent</h3><p>Pick a <b>Team Leader</b> in the first box at the top, then an <b>Agent</b> in the second box, to open a person’s performance.</p><button class="btn primary" onclick="document.getElementById(\'selTL\').focus()">Choose Team Leader</button></div>';
  }
  // supervisor "My Performance": every KPI of every agent of the own team; tap a row for that agent's full page
  function teamKpi() {
    var L = agentsFor(G.proc), tl = myTl();
    if (!L.length) return '<div class="empty card">No agents of your team in ' + esc(monthLabel(G.month)) + '.</div>';
    var st = tlStatsOf(L), ranked = L.slice().sort(function (a, b) { return (b.final == null ? -9 : b.final) - (a.final == null ? -9 : a.final); });
    var h = '<div class="hero">' + '<div class="avatar lg">' + esc(initials(tl)) + '</div><div class="who"><h2>' + esc(tl) + '</h2><div class="meta">Team Leader · ' + st.n + ' agents · ' + esc(L[0].process) + '<br>' + esc(monthLabel(G.month)) + '</div></div><div class="score">' + (st.avg == null ? '<b>–</b>' : '<b data-count="' + st.avg + '" data-dec="2">0</b>') + '<span>Team avg final</span></div></div>';
    h += '<p class="sm mut">Tap a card to see every agent of your team for that item, then an agent for the full page.</p>' + ovCards(L, tl);
    h += '<div class="sp"></div><div class="card"><h3>Agents of ' + esc(tl) + '</h3><div class="list">' + ranked.map(function (a, i) {
      return '<button class="pitem" data-open-agent="' + a.eid + '"><b style="width:22px;color:var(--p6)">' + (i + 1) + '</b>' + av(a, 'sm') + '<span class="t"><b>' + esc(a.name) + '</b><span class="sm mut">' + a.eid + (isOjt(a) ? ' · OJT' : '') + '</span></span><span class="chip ' + (a.final == null ? '' : 'g') + '">' + (a.final == null ? (a.noDuty ? 'No duty' : '–') : n2(a.final) + ' · ' + esc(a.cat)) + '</span></button>';
    }).join('') + '</div></div>';
    return h;
  }
  // Team Leader: a drop-down with every member of the team + "All agents"; pick a name to open that member's whole performance.
  // Agent: no list at all - agents can only ever see their own performance.
  function perfPage() {
    var role = G.user.role; if (role === 'admin') return pagePerf();
    if (role === 'agent') {
      var meA = G.byEid[G.user.eid] || { eid: G.user.eid, name: '' };
      var myBar = '<div class="perfbar"><span class="sm mut">My performance · ' + esc(monthLabel(G.month)) + '</span><select id="perfSel" aria-label="Team member"><option value="' + esc(G.user.eid) + '" selected>Me · ' + esc(meA.name || '') + '</option></select></div>';
      G.teamAll = false; G.sel = null;
      return myBar + pagePerf();
    }
    var team = G.db.agents.filter(mine).sort(function (a, b) { return a.name.localeCompare(b.name); }), meEid = '', c = cur();
    var val = c ? c.eid : '*';
    var opts = '<option value="*">All agents (' + team.length + ')</option>' +
      team.map(function (a) { return '<option value="' + a.eid + '">' + esc(a.name) + ' · ' + a.eid + (isOjt(a) ? ' · OJT' : '') + '</option>'; }).join('');
    var bar = '<div class="perfbar"><span class="sm mut">My team</span><select id="perfSel" aria-label="Team member">' + opts.replace('value="' + val + '"', 'value="' + val + '" selected') + '</select></div>';
    return bar + (c ? '<button class="back" data-teamlist="1">← My team</button>' + pagePerf() : teamKpi());
  }
  function pagePerf() {
    var a = cur(); if (!a) return needAgent();
    var h = '';
    if (G.user.role === 'agent' && a.eid === G.user.eid && GX.rosterReminder) h += GX.rosterReminder(a);
    h += '<div class="hero">' + av(a, 'lg') + '<div class="who"><h2>' + esc(a.name) + '</h2><div class="meta">EID ' + a.eid + ' · TL ' + esc(a.tl) + ' · ' + a.process + (isOjt(a) ? ' · OJT' : '') + '<br>' + esc(monthLabel(G.month)) + '</div></div><div class="score">' + (a.final == null ? '<b>–</b>' : '<b data-count="' + a.final + '" data-dec="2">0</b>') + '<span>Final · ' + esc(a.cat || '–') + '</span></div></div>';
    if (a.rawFix && a.rawFix.length) h += '<div class="banner info sm">🧮 <b>Calculated from the raw sheets:</b> ' + a.rawFix.map(function (f) { return ({ sd: 'Service delivery', fcr: 'FCR', dkb: 'DKB', ce: 'Critical Error', emp: 'Empathy', esc: 'Escalation accuracy' })[f.k]; }).join(', ') + ' (the KPI sheet had no data or a different value). Score, total, final and category were re-calculated with the KPI sheet rules.</div>';
    if (a.rw) h += '<div class="banner ' + (a.noDuty ? '' : 'info') + ' sm"><div>' + (a.noDuty ? '🛌 <b>No roster duty</b> in the data period (Dayoff / Withdraw / NTR only), so no score is calculated.<br>' : (a.partial ? '⚠️ <b>Partial score</b> — some items had no data.<br>' : '')) + 'This person is <b>not in the KPI sheet</b>; every number comes from the raw sheets, scored with the same formulas as the KPI sheet.' + ((a.rwNote || []).length > 1 ? '<ul class="rwn">' + (a.rwNote || []).slice(1).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') + '</div></div>';
    h += '<div class="grid">';
    G.params.forEach(function (p) { if (a.p[p.k]) h += pcard(p.k, a.p[p.k], '#/d/' + (p.k === 'lhc' ? 'lag' : p.k), a); });
    h += card('RTC accuracy', rtcPct(a) == null ? '–' : pct(rtcPct(a)), a.q.rf + ' fail · ' + a.q.rp + ' pass' + (lastDataDate('rtc', a) ? ' · 📅 till ' + dshort(lastDataDate('rtc', a)) : ''), rtcPct(a) == null ? 'n' : a.q.rf ? 'r' : 'g', '#/d/rtc');
    var lag = lagSec(a); h += card('Lag', lag == null ? '–' : fh(lag), 'Target ready − system ready' + (lastDataDate('lag', a) ? ' · 📅 till ' + dshort(lastDataDate('lag', a)) : ''), lag ? 'y' : 'g', '#/d/lag');
    h += card('Overbreak', ebSec(a) ? fh(ebSec(a)) : 'None', (a.ort && a.ort.eb ? esc(a.ort.eb) : '&nbsp;') + (lastDataDate('brk', a) ? ' · 📅 till ' + dshort(lastDataDate('brk', a)) : ''), ebSec(a) ? 'r' : 'g', '#/d/brk');
    h += card('KPI breakdown', '📊', 'All points in one table' + (lastDataDate('kpi', a) ? ' · 📅 till ' + dshort(lastDataDate('kpi', a)) : ''), 'n', '#/d/kpi');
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
    // supervisor/admin: jump from one agent's metric to the same metric for ALL agents of the team
    var teamMap = { kpi: 'final', lhc: 'lag', brk: 'brk' }, tk = teamMap[k] || k;
    var allBtn = G.user.role !== 'agent' ? '<a class="btn sm" style="white-space:nowrap" href="#/t/' + enc(tk) + '">👥 All agents</a>' : '';
    var h = '<div class="page-title">' + back() + '<h2>' + esc(T[k] || k) + '</h2><span class="chip p">' + esc(a.name) + '</span>' + allBtn + '</div>', p = a.p;
    h += tillLine(lastDataDate(k, a));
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
  var TITLES = { final: 'Final score', lag: 'Lag', rtc: 'RTC accuracy', brk: 'Break / overbreak' };
  function metricTitle(k) { var m = G.pmeta[k]; return TITLES[k] || (m && m.label) || k; }
  // one row per team leader for a metric (the "overall score" of each TL)
  function tlMetric(k, L) {
    var m = G.pmeta[k] || {};
    if (k === 'final') { var avg = mean(L.filter(function (a) { return !isOjt(a); }), function (a) { return a.final; }), c = catCounts(L); return { val: n2(avg), rank: avg == null ? -99 : avg, st: teamSt(avg, 3.5), sub: ['A+', 'A', 'B', 'C', 'D'].map(function (x) { return c[x] || 0; }).join(' / ') + ' (A+/A/B/C/D)' }; }
    if (k === 'lag') { var lg = mean(L, lagSec); return { val: lg == null ? '–' : fh(Math.round(lg)), rank: lg == null ? -1e9 : -lg, st: 'n', sub: 'Total ' + fh(sum(L, function (a) { return lagSec(a) || 0; })) }; }
    if (k === 'rtc') { var tt = sum(L, function (a) { return a.q.rp + a.q.rf; }), ac = tt ? sum(L, function (a) { return a.q.rp; }) / tt : null; return { val: pct(ac), rank: ac == null ? -1 : ac, st: ac == null ? 'n' : ac >= 0.95 ? 'g' : ac >= 0.85 ? 'y' : 'r', sub: sum(L, function (a) { return a.q.rf; }) + ' fail call(s)' }; }
    if (k === 'brk') { var ob = L.filter(function (a) { return ebSec(a) > 0; }); return { val: ob.length + '<small> agents</small>', rank: -ob.length, st: ob.length ? 'y' : 'g', sub: ob.length ? 'Avg extra ' + fh(Math.round(sum(ob, ebSec) / ob.length)) : 'Nobody over target' }; }
    var v = teamVal(k, L), s = mean(L, function (a) { return a.p[k] ? a.p[k].s : null; }), o = { v: v, unit: m.unit };
    var shown = v == null ? '–' : k === 'sd' ? v + '<small> valid</small>' : m.unit === 'pct' ? pct(v) : m.unit === 'sec' ? Math.round(v) + '<small> s</small>' : n2(v);
    return { val: shown, rank: s == null ? -1 : s / (m.max || 1), st: teamSt(s, m.max), sub: s == null ? '–' : n2(s) + ' of ' + n2(m.max) + ' pts avg' };
  }
  function pageTeam(arg) {
    var p = String(arg || '').split('/'), k = p[0], tl = p[1] ? decodeURIComponent(p[1]) : '', all = agentsFor(G.proc);
    if (scoped()) tl = myTl();
    if (tl) return pageTeamAgents(k, all.filter(function (a) { return a.tl === tl; }), tl);
    var by = {}; all.forEach(function (a) { (by[a.tl] = by[a.tl] || []).push(a); });
    var rows = Object.keys(by).map(function (t) { var r = tlMetric(k, by[t]); r.tl = t; r.n = by[t].length; r.proc = by[t][0].process; return r; }).sort(function (x, y) { return y.rank - x.rank; });
    return '<div class="page-title">' + back('#/overview') + '<h2>' + esc(metricTitle(k)) + ' · by Team Leader</h2><span class="chip p">' + (G.proc === 'All' ? 'Premium + Mass' : G.proc) + '</span></div>' +
      tillLine(teamTill(k, all)) +
      '<p class="sm mut">Ranked best first. Tap a Team Leader to see that team’s agents, then an agent for the full performance.</p>' +
      table([['#'], ['Team Leader'], ['Agents', 'num'], ['Score', 'num'], ['Detail'], ['Status']], rows.map(function (r, i) {
        return '<tr class="clk" data-go="#/t/' + k + '/' + enc(r.tl) + '"><td>' + (i + 1) + '</td><td><b>' + esc(r.tl) + '</b><br><span class="sm mut">' + r.proc + '</span></td><td class="num">' + r.n + '</td><td class="num"><b>' + r.val + '</b></td><td class="sm">' + esc(r.sub) + '</td><td><span class="chip ' + (r.st === 'n' ? '' : r.st) + '">' + STC[r.st] + '</span></td></tr>';
      }));
  }
  function pageTeamAgents(k, L, tl) {
    var m = G.pmeta[k], h = '<div class="page-title">' + back(isSup() ? '#/overview' : scoped() ? '#/perf' : '#/t/' + k) + '<h2>' + esc(metricTitle(k)) + ' · ' + esc(tl) + '</h2><span class="chip p">' + L.length + ' agents</span></div>';
    h += tillLine(teamTill(k, L));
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
      var o = a.p[k]; return '<tr class="clk" data-open-detail="' + (k === 'lhc' ? 'lag' : k) + '" data-eid="' + a.eid + '"><td>' + agentLink(a) + '</td><td class="num">' + fval(k, o, a) + '</td><td class="num">' + (ftarget(k, o) || '–') + '</td><td class="num">' + n2(o.s) + ' / ' + n2(o.m) + '</td><td><span class="chip ' + (o.st || '') + '">' + STC[o.st || 'n'] + '</span></td></tr>';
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
  G.VERSION = 'v61';
  Object.assign(G, { myTl: myTl, isOjt: isOjt, teamOf: teamOf, $: $, $$: $$, esc: esc, pct: pct, n2: n2, toast: toast, modal: modal, closeModal: closeModal, go: go, cur: cur, agentsFor: agentsFor, localDay: localDay, dshort: dshort, dlong: dlong, av: av, initials: initials, monthLabel: monthLabel,
    renderView: renderView, buildShell: buildShell, loadMonth: loadMonth, useDb: useDb, setTheme: setTheme, isOjt: isOjt, table: table, fetchJson: fetchJson, route: route, homeId: homeId, countUp: countUp,
    norm: norm, supNames: supNames, tlList: tlList, teamOf: teamOf, SUPERVISORS: SUPERVISORS, enc: enc, callItem: callItem, agentLink: agentLink, stats: stats, back: back, sum: sum, mean: mean, validSd: validSd, lagSec: lagSec, ebSec: ebSec, rtcPct: rtcPct, fh: fh, syncHeader: syncHeader });
})();

/* ---------- v52: searchable dropdowns (admin + supervisor) ----------
 * Every long dropdown (Team Leader, Agent, team member, KPI agent, etc.) gets a search box above it.
 * Type part of a name or an Employee ID (or any text in the option) to filter; pick a row to set the
 * original <select>, which keeps its own change handler. Native select stays in the DOM (hidden). */
(function () {
  'use strict';
  var ALWAYS = { selTL: 1, selAgent: 1 };   // admin header boxes
  var MIN_OPTS = 8;                          // other selects need at least this many options
  var MAX_SHOWN = 80;
  function roleOK() { var u = window.GX && GX.user; return !!(u && (u.role === 'admin' || u.role === 'supervisor')); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function eligible(sel) {
    if (sel.hasAttribute('data-sx-on') || sel.multiple || sel.hasAttribute('data-nosearch')) return false;
    if (sel.id === 'selMonth' || sel.closest('form,td,th')) return false;
    if (ALWAYS[sel.id]) return true;
    return sel.options.length >= MIN_OPTS;
  }
  function selText(sel) { var o = sel.options[sel.selectedIndex]; return o && o.value !== '' ? o.text : ''; }

  function enhance(sel) {
    var wrap = document.createElement('div'); wrap.className = 'sx';
    var label = sel.getAttribute('aria-label') || 'list';
    var input = document.createElement('input');
    input.type = 'search'; input.autocomplete = 'off'; input.spellcheck = false;
    input.placeholder = 'Search ' + label.toLowerCase() + ' (name or ID)…';
    input.setAttribute('aria-label', 'Search ' + label);
    var ul = document.createElement('ul'); ul.className = 'sx-list'; ul.setAttribute('role', 'listbox');
    wrap.appendChild(input); wrap.appendChild(ul);
    sel.parentNode.insertBefore(wrap, sel);
    sel.setAttribute('data-sx-on', '1');
    sel._sx = { input: input, ul: ul, wrap: wrap, act: -1, idx: [] };

    function close() { ul.classList.remove('open'); sel._sx.act = -1; }
    function render(q) {
      var qq = norm(q), html = '', n = 0, idx = [];
      for (var i = 0; i < sel.options.length; i++) {
        var o = sel.options[i];
        if (o.value === '') continue;
        if (qq && norm(o.text + ' ' + o.value).indexOf(qq) < 0) continue;
        if (n >= MAX_SHOWN) break;
        idx.push(i);
        html += '<li role="option" data-i="' + idx.length + '">' + esc(o.text) + '</li>';
        n++;
      }
      sel._sx.idx = idx;
      ul.innerHTML = html || '<li class="sx-none">No match</li>';
      sel._sx.act = -1;
      ul.classList.add('open');
    }
    function pick(k) {
      var i = sel._sx.idx[k];
      if (i == null) return;
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      close();
      input.value = selText(sel);
      input.blur();
    }
    function mark(k) {
      var lis = ul.querySelectorAll('li[data-i]');
      for (var j = 0; j < lis.length; j++) lis[j].classList.toggle('on', j === k);
      if (lis[k] && lis[k].scrollIntoView) lis[k].scrollIntoView({ block: 'nearest' });
      sel._sx.act = k;
    }
    input.addEventListener('focus', function () { input.select(); render(''); });
    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('blur', function () { setTimeout(function () { close(); input.value = selText(sel); }, 150); });
    input.addEventListener('keydown', function (e) {
      var n = sel._sx.idx.length, a = sel._sx.act;
      if (e.key === 'ArrowDown') { e.preventDefault(); mark(n ? (a + 1) % n : -1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mark(n ? (a <= 0 ? n - 1 : a - 1) : -1); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(a >= 0 ? a : 0); }
      else if (e.key === 'Escape') { close(); input.value = selText(sel); input.blur(); }
    });
    ul.addEventListener('mousedown', function (e) {
      var li = e.target.closest('li[data-i]'); if (!li) return;
      e.preventDefault(); pick(+li.getAttribute('data-i') - 1);
    });
  }

  function refresh() {
    var sels = document.querySelectorAll('select[data-sx-on]');
    for (var i = 0; i < sels.length; i++) {
      var s = sels[i], x = s._sx;
      if (!x || !x.wrap.parentNode) continue;
      if (document.activeElement !== x.input) x.input.value = selText(s);
    }
  }
  function scan() {
    if (!roleOK()) return;
    var all = document.querySelectorAll('select');
    for (var i = 0; i < all.length; i++) if (eligible(all[i])) enhance(all[i]);
    refresh();
  }

  var pending = false;
  function queue() {
    if (pending) return;
    pending = true;
    (window.requestAnimationFrame || setTimeout)(function () { pending = false; scan(); });
  }
  function start() {
    queue();
    if (window.MutationObserver) new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('change', queue, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
