/* kpix.js - KPI pages with "what-if" (draft) scoring.
 *   Supervisor KPI (tlkpi): the KPI of a Team Leader, calculated from the raw-sheet data of his team + a few hand-typed items.
 *   Agent KPI      (agkpi): the KPI of one agent with the KPI-sheet scoring rules; every value can be changed to see the effect.
 * Draft values are never saved. Only the 5 hand-typed Team Leader items (attrition, ACR, AWT, quiz, productivity) can be saved
 * (kind "tk"), by the admin or by that Team Leader himself.  Nothing here is invented: the bands are the two "KPI (Proposed)" grids. */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, esc = G.esc, $ = G.$, $$ = G.$$, toast = G.toast;

  /* ---------- helpers ---------- */
  function r2(x) { return Math.round(x * 100) / 100; }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function mean(a) { a = a.filter(function (x) { return x != null && isFinite(x); }); return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function f1(x) { return x == null ? '–' : (Math.round(x * 100) / 100).toString(); }
  function isOjt(a) { return /ojt/i.test(a.section || ''); }
  // grade grid (both Payment Grids): from, grade, achievement, incentive %, amount (TL), amount (agent)
  var GRID = [[3.5, 'A+', 88, 100, 3000, 10], [2.99, 'A', 75, 75, 2250, 8], [2.48, 'B', 62, 50, 1500, 5], [1.97, 'C', 49, 25, 750, 3], [0, 'D', 0, 0, 0, 0]];
  function gradeOf(f) { f = r2(f); for (var i = 0; i < GRID.length; i++) if (f >= GRID[i][0]) return GRID[i]; return GRID[GRID.length - 1]; }
  var GC = { 'A+': '#8dc63f', A: '#26c2d9', B: '#68267d', C: '#e0a100', D: '#d4424e' };

  /* ---------- Team Leader model ---------- */
  var CATS_AC = ['A+', 'A', 'B', 'C'];
  function teamOf(tl) { return G.db.agents.filter(function (a) { return norm(a.tl) === norm(tl); }); }
  function procOf(L) { var m = {}; L.forEach(function (a) { m[a.process] = (m[a.process] || 0) + 1; }); return Object.keys(m).sort(function (x, y) { return m[y] - m[x]; })[0] || 'Mass'; }
  function pv(a, k) { return a.p && a.p[k] && a.p[k].v != null && isFinite(a.p[k].v) ? a.p[k].v : null; }
  // values calculated from the raw-sheet data (agent-wise value, then the average of the team)
  // Supervisor KPI qualification: an agent is NOT qualified with fewer than 15 duty (roster) days or 2+ absent days.
  // Only the TL KPI A+ to C % uses this rule; Agent KPI and the other A–C views are unchanged.
  function qualifiedAgent(a) {
    var duty = a.roster != null ? +a.roster : (a.dk || []).length;
    var absent = a.absent != null ? +a.absent : (a.dk || []).filter(function (x) { return x && x[1] === 'A'; }).length;
    return duty >= 15 && absent < 2;
  }
  function tlAuto(tl) {
    var L = teamOf(tl), proc = procOf(L), meta = (G.db.processes[proc] || {}).meta || {};
    // A+ to C % is calculated only on QUALIFIED agents: an agent is not qualified if the duty (roster) days are
    // below 15 or the absent days are 2 or more. Not-qualified agents are left out of both the count and the base.
    var Q = L.filter(qualifiedAgent), nq = L.length - Q.length;
    var ac = Q.filter(function (a) { return a.final != null && CATS_AC.indexOf(a.cat) >= 0; }).length;
    function pm(k, mul) { var xs = L.map(function (a) { var v = pv(a, k); return v == null ? null : v * mul; }); return { v: mean(xs), n: xs.filter(function (x) { return x != null; }).length }; }
    var sh = L.map(function (a) { var o = a.ort || {}; return o.pl == null && o.un == null ? null : ((o.pl || 0) + (o.un || 0)) * 100; });
    var TO = (G.db.tlOrt || {})[tl] || null;
    var sup = (meta.supSd || []).filter(function (x) { return norm(x.tl) === norm(tl) && /^valid$/i.test(x.v); });
    return {
      proc: proc, L: L, N: L.length, sup: sup,
      act: { v: Q.length ? ac / Q.length * 100 : null, n: Q.length, note: ac + ' of ' + Q.length + ' qualified agents are in A+ to C' + (nq ? ' · ' + nq + ' not qualified (under 15 duty days or 2+ absent) left out' : '') },
      csat: pm('csat', 100), fcr: pm('fcr', 100), aht: pm('aht', 1), adh: TO && TO.adh != null ? { v: TO.adh * 100, n: L.length, note: 'from the ORT report (TL wise)' } : pm('adh', 100), ce: pm('ce', 100), dkb: pm('dkb', 100),
      shr: TO && TO.pl != null ? { v: ((TO.pl || 0) + (TO.un || 0)) * 100, n: L.length, note: 'from the ORT report (TL wise)' } : { v: mean(sh), n: sh.filter(function (x) { return x != null; }).length },
      supc: { v: sup.length, n: 1 }
    };
  }
  function tlItems(proc) {
    var mass = proc === 'Mass';
    function lad(list, hi) { return function (v) { v = r2(v); for (var i = 0; i < list.length; i++) if (hi ? v >= list[i][0] : v <= list[i][0]) return list[i][1]; return 0; }; }
    return [
      { k: 'act', label: '% of Active Agent (Under A+ to C)', w: 50, unit: 'pct', better: 'higher', max: 2, auto: 1, tgt: '≥85 · ≥80 · ≥75 · ≥70 %', fn: lad([[85, 2], [80, 1.5], [75, 1], [70, 0.5]], 1) },
      { k: 'attr', label: 'Attrition %', w: 5, unit: 'pct', better: 'lower', max: 0.2, manual: 1, tgt: '0 · <5 · <6 · <7 %', fn: function (v) { v = r2(v); return v <= 0 ? 0.2 : v < 5 ? 0.15 : v < 6 ? 0.1 : v < 7 ? 0.05 : 0; } },
      { k: 'acr', label: 'Monthly answered call ratio (ACR)', w: 5, unit: 'pct', better: 'higher', max: 0.2, manual: 1, tgt: '≥99 %', fn: lad([[99, 0.2]], 1) },
      { k: 'awt', label: 'AWT', w: 5, unit: 'num', better: 'lower', max: 0.2, manual: 1, tgt: '≤3', fn: lad([[3, 0.2]], 0) },
      { k: 'csat', label: 'CSAT', w: 15, unit: 'pct', better: 'higher', max: 0.6, auto: 1, tgt: mass ? '≥90 · ≥89.5 · ≥89 · ≥88.5 %' : '≥92.5 · ≥92 · ≥91.5 · ≥91 %', fn: lad(mass ? [[90, 0.6], [89.5, 0.4], [89, 0.3], [88.5, 0.2]] : [[92.5, 0.6], [92, 0.4], [91.5, 0.3], [91, 0.2]], 1) },
      { k: 'shr', label: 'Shrinkage (planned + unplanned)', w: 5, unit: 'pct', better: 'lower', max: 0.2, auto: 1, tgt: '≤30 · ≤31 · ≤32 · ≤33 %', fn: lad([[30, 0.2], [31, 0.15], [32, 0.1], [33, 0.05]], 0) },
      { k: 'fcr', label: 'FCR', w: 5, unit: 'pct', better: 'higher', max: 0.2, auto: 1, tgt: '≥93 · ≥92 · ≥91.5 · ≥91 %', fn: lad([[93, 0.2], [92, 0.15], [91.5, 0.1], [91, 0.05]], 1) },
      { k: 'aht', label: 'AHT (sec)', w: 10, unit: 'num', better: 'lower', max: 0.4, auto: 1, tgt: mass ? '≤160 · ≤165 · ≤170 · ≤175' : '≤180 · ≤185 · ≤190 · ≤195', fn: lad(mass ? [[160, 0.4], [165, 0.3], [170, 0.2], [175, 0.1]] : [[180, 0.4], [185, 0.3], [190, 0.2], [195, 0.1]], 0) }
    ];
  }
  function tlBonus(proc) {
    var mass = proc === 'Mass', ceT = mass ? 2 : 1.5;
    return [
      { k: 'adh', label: 'Schedule Adherence (TL wise, ORT report)', unit: 'pct', better: 'higher', max: 0, auto: 1, tgt: '<90 % → −10 %', fn: function (v) { return r2(v) < 90 ? -0.1 : 0; } },
      { k: 'ce', label: 'CE (team average)', unit: 'pct', better: 'lower', max: 0.1, auto: 1, tgt: (mass ? 'Mass <2 %' : 'Premium <1.5 %') + ' → +10 %', fn: function (v) { return r2(v) < ceT ? 0.1 : 0; } },
      { k: 'dkb', label: 'DKB Attendance (team average)', unit: 'pct', better: 'higher', max: 0.1, auto: 1, tgt: '≥90 % → +10 %', fn: function (v) { return r2(v) >= 90 ? 0.1 : 0; } },
      { k: 'quiz', label: 'Supervisor knowledge check (QUIZ)', unit: 'pct', better: 'higher', max: 0.1, manual: 1, tgt: '≥90 % → +10 %', fn: function (v) { return r2(v) >= 90 ? 0.1 : 0; } },
      { k: 'prod', label: 'Productivity Reports (Manager review)', unit: 'yn', better: 'higher', max: 0.1, manual: 1, tgt: 'Yes → +10 %', fn: function (v) { return v === 'Yes' || v === 1 ? 0.1 : 0; } },
      { k: 'supc', label: 'Valid Complaint Against Supervisor', unit: 'count', better: 'lower', max: 0, auto: 1, tgt: '0 → none · ≥1 → −10 %', fn: function (v) { return v >= 1 ? -0.1 : 0; } }
    ];
  }
  var MANUAL = ['attr', 'acr', 'awt', 'quiz', 'prod'];
  function calcTL(items, bonus, vals) {
    var rows = [], base = 0, net = 0;
    items.forEach(function (it) { var v = vals[it.k], p = v == null || v === '' ? 0 : it.fn(+v); base += p; rows.push({ it: it, v: v, p: p }); });
    bonus.forEach(function (it) { var v = vals[it.k], e = v == null || v === '' ? 0 : it.fn(it.unit === 'yn' ? v : +v); net += e; rows.push({ it: it, v: v, p: e, bonus: 1 }); });
    base = r3(base);
    var fin = r2(Math.min(4, base * (1 + net)));
    return { rows: rows, base: base, net: r2(net), final: fin, grade: gradeOf(fin) };
  }
  // the smallest change of one item that gives a better score, and what it would add to the final score
  function nextLevel(it, vals, calc0) {
    var cur = it.fn(vals[it.k] == null || vals[it.k] === '' ? (it.unit === 'yn' ? 'No' : (it.better === 'higher' ? -1e9 : 1e9)) : (it.unit === 'yn' ? vals[it.k] : +vals[it.k]));
    if (cur >= it.max - 1e-9 && it.max > 0 || (it.max === 0 && cur >= 0 && it.k !== 'supc' && it.k !== 'adh')) return null;
    if (it.unit === 'yn') { if (cur >= it.max) return null; return { to: 'Yes', v: 'Yes' }; }
    var up = it.better === 'higher', step = it.unit === 'count' ? 1 : (it.k === 'aht' || it.k === 'awt' ? (it.k === 'aht' ? 1 : 0.1) : 0.1), lo = 0, hi = it.unit === 'pct' ? 100 : (it.k === 'aht' ? 1000 : 20);
    var v0 = vals[it.k] == null || vals[it.k] === '' ? (up ? lo : hi) : +vals[it.k];
    for (var i = 0, x = v0; i < 3000; i++) {
      x = r2(x + (up ? step : -step)); if (x > hi || x < lo) return null;
      if (it.fn(x) > cur + 1e-9) return { to: (up ? '≥ ' : '≤ ') + x + (it.unit === 'pct' ? ' %' : ''), v: x };
    }
    return null;
  }

  /* ---------- Agent model (the KPI sheet's own rules, exported by the build) ---------- */
  /* The slab interpretation (cell/ladder/pts) comes from js/core/build_core.js mkScorer (loaded before
   * this file) so the what-if model can never drift from the sheet rules; the local copy below is only
   * a fallback. kpix keeps its own calc() on top of those pts (bonus %, final, category). */
  function mkScorer(sc) {
    var S1 = sc.slab, SP = sc.spec;
    function cell(i, c) { var v = (S1[i] || [])[c]; return typeof v === 'number' ? v : null; }
    function ladder(k, v, thrOff, ptsOff, le, elseRow) {
      var kc = SP[k].kpi;
      if (typeof v === 'number') for (var i = 0; i < 4; i++) { var t = cell(i, kc - thrOff); if (t != null && (le ? v <= t : v >= t)) return cell(i, kc - ptsOff); }
      return elseRow < 0 ? 0 : cell(elseRow, kc - ptsOff);
    }
    var pts = (window.GxBuild && window.GxBuild.mkScorer) ? window.GxBuild.mkScorer(sc).pts : {
      ce: function (v) { return typeof v === 'number' && v < 0.01 ? 0.8 : cell(4, SP.ce.kpi); },
      emp: function (v) { return ladder('emp', v, 1, 0, false, 4); },
      fcr: function (v) { return typeof v === 'number' ? ladder('fcr', v, 1, 0, false, -1) : cell(4, SP.fcr.kpi); },
      esc: function (v) { return typeof v === 'number' ? (v >= cell(0, SP.esc.kpi - 1) ? cell(0, SP.esc.kpi) : 0) : cell(4, SP.esc.kpi); },
      sd: function (v) { return v === cell(0, SP.sd.kpi - 1) ? cell(0, SP.sd.kpi) : cell(1, SP.sd.kpi); },
      adh: function (v) { return ladder('adh', v, 1, 0, false, 4); },
      lhc: function (v) { return ladder('lhc', v, 3, 2, false, 4); },
      aht: function (v) { return ladder('aht', v, 1, 0, true, 4); },
      csat: function (v) { return ladder('csat', v, 1, 0, false, 4); },
      brk: function (v) { return typeof v === 'number' && v <= 1 ? 0.2 : 0; },
      dkb: function (v) { return typeof v !== 'number' ? 0 : v >= 0.95 ? cell(0, SP.dkb.kpi) : v >= 0.85 ? 0 : cell(2, SP.dkb.kpi); },
      quiz: function (v) { return typeof v !== 'number' ? 0 : v >= 0.95 ? 0.05 : v > 0.90 ? 0 : cell(2, SP.quiz.kpi); }
    };
    var cats = sc.cats || [];
    return {
      pts: pts,
      calc: function (vals) {
        var pp = {}; Object.keys(pts).forEach(function (k) { pp[k] = pts[k](vals[k]) || 0; });
        var total = r3(pp.ce + pp.emp + pp.fcr + pp.sd + pp.adh + pp.lhc + pp.aht + pp.csat + pp.brk), bonus = pp.dkb + pp.quiz + pp.esc;
        var fin = r2(total * (1 + bonus)), cat = '';
        for (var i = 0; i < Math.min(4, cats.length); i++) if (fin >= cats[i].t) { cat = cats[i].c; break; }
        if (!cat && cats.length) cat = cats[cats.length - 1].c;
        return { pp: pp, total: total, bonus: bonus, final: fin, cat: cat };
      }
    };
  }
  var scorers = {};
  function scorerOf(proc) { var m = (G.db.processes[proc] || {}).meta; if (!m || !m.scorer) return null; return scorers[proc] || (scorers[proc] = mkScorer(m.scorer)); }
  function agentVals(a) { var v = {}; Object.keys(a.p || {}).forEach(function (k) { var o = a.p[k]; v[k] = o.v == null ? null : o.v; }); return v; }
  function agentNext(sc, k, vals, m) {
    var cur = sc.pts[k](vals[k]) || 0, up = m.better === 'higher', unit = m.unit, step = unit === 'pct' ? 0.001 : unit === 'sec' ? 1 : 1, lim = unit === 'pct' ? 1.2 : unit === 'sec' ? 1000 : 10;
    if (k === 'brk' || k === 'sd' && cur >= m.max - 1e-9) return null;
    if (cur >= m.max - 1e-9) return null;
    var x = vals[k] == null ? (up ? 0 : lim) : vals[k];
    for (var i = 0; i < 4000; i++) {
      x = Math.round((x + (up ? step : -step)) * 10000) / 10000; if (x > lim || x < 0) return null;
      if ((sc.pts[k](x) || 0) > cur + 1e-9) return { v: x, to: (up ? '≥ ' : '≤ ') + (unit === 'pct' ? r2(x * 100) + ' %' : unit === 'sec' ? Math.round(x) + ' s' : x) };
    }
    return null;
  }

  /* ---------- state + saved manual values ---------- */
  var K = { tl: '', eid: '', tlF: '', draftTL: {}, draftAg: {}, tk: null, cur: null };
  function monthKey() { return G.db.month; }
  async function loadTk() {
    try {
      var rows = G.user.role === 'admin' ? await S.list('tk', { admin: true, filters: { month: monthKey() } }) : await S.list('tk', { sup: true, filters: { month: monthKey() } });
      var m = {}; rows.forEach(function (r) { var k = norm(r.tl); if (!m[k] || String(r.updatedAt) >= String(m[k].updatedAt)) m[k] = r; });
      K.tk = m;
    } catch (e) { K.tk = K.tk || {}; K.tkErr = e.message || String(e); }
  }
  function saved(tl) { return (K.tk && K.tk[norm(tl)]) || {}; }
  function allTLs() { var m = {}; G.db.agents.forEach(function (a) { if (a.tl) m[a.tl] = 1; }); return Object.keys(m).sort(); }
  function myTl() { var a = G.db.agents.filter(function (x) { return norm(x.tl) === norm(G.user.name); })[0]; return a ? a.tl : G.user.name; }
  function canSaveTL(tl) { return G.user.role === 'admin' || (G.user.role === 'supervisor' && norm(tl) === norm(myTl())); }

  function tlVals(tl, auto, sv, draft) {
    var v = {
      act: auto.act.v, csat: auto.csat.v, shr: auto.shr.v, fcr: auto.fcr.v, aht: auto.aht.v, adh: auto.adh.v, ce: auto.ce.v, dkb: auto.dkb.v, supc: auto.supc.v,
      attr: sv.attr === undefined || sv.attr === '' ? null : +sv.attr, acr: sv.acr === undefined || sv.acr === '' ? null : +sv.acr, awt: sv.awt === undefined || sv.awt === '' ? null : +sv.awt,
      quiz: sv.quiz === undefined || sv.quiz === '' ? null : +sv.quiz, prod: sv.prod === 'Yes' || sv.prod === 'No' ? sv.prod : null
    };
    var d = {}; Object.keys(v).forEach(function (k) { d[k] = v[k]; });
    Object.keys(draft || {}).forEach(function (k) { var x = draft[k]; d[k] = x === '' ? null : (k === 'prod' ? x : +x); });
    return { official: v, draft: d };
  }

  /* ---------- shared UI pieces ---------- */
  function deltaTxt(a, b) { var d = r2(b - a); return d === 0 ? '<span class="kx-d0">no change</span>' : '<span class="' + (d > 0 ? 'kx-up' : 'kx-dn') + '">' + (d > 0 ? '▲ +' : '▼ ') + d + '</span>'; }
  function gradeChip(g) { return '<span class="kx-gr" style="background:' + GC[g[1]] + '">' + g[1] + '</span>'; }
  function summaryCard(title, c, amtIdx, cls) {
    var g = c.grade, pctw = Math.min(100, c.final / 4 * 100);
    return '<div class="card kx-sum ' + (cls || '') + '"><div class="sm mut">' + title + '</div><div class="kx-big" data-k="' + (cls || 'o') + '-final">' + c.final.toFixed(2) + '<small> / 4.00</small></div>' +
      '<div class="kx-bar"><i style="width:' + pctw.toFixed(1) + '%;background:' + GC[g[1]] + '"></i></div>' +
      '<div class="kx-line">' + gradeChip(g) + '<span>Grade ' + g[1] + ' · incentive <b>' + g[3] + '%</b> · amount <b>' + g[amtIdx] + '</b></span></div>' +
      '<div class="sm mut">Base ' + (c.base != null ? c.base.toFixed(2) : c.total.toFixed(2)) + ' · bonus / penalty ' + ((c.net != null ? c.net : c.bonus) >= 0 ? '+' : '') + Math.round((c.net != null ? c.net : c.bonus) * 100) + '%</div></div>';
  }

  /* ---------- Supervisor (Team Leader) KPI page ---------- */
  function tlTable(tl, auto, calcO, calcD, vals) {
    var items = tlItems(auto.proc), bonus = tlBonus(auto.proc), dr = K.draftTL[norm(tl)] || {};
    function noteFor(k) {
      var n = auto[k] && auto[k].n;
      if (k === 'act' || (auto[k] && auto[k].note)) return auto[k].note;
      if (k === 'supc') return auto.sup.length ? 'Ticket(s): ' + auto.sup.map(function (x) { return esc(x.t) + (x.d ? ' (' + esc(x.d) + ')' : ''); }).join(', ') : 'No valid complaint against ' + esc(tl) + ' in the Service Delivery sheet';
      return auto[k] ? 'average of ' + n + ' of ' + auto.N + ' agents' : '';
    }
    function inputCell(it, v, draftV) {
      var cur = draftV == null || draftV === '' ? '' : draftV;
      if (it.unit === 'yn') return '<select data-kx="' + it.k + '"><option value="">' + (v ? esc(String(v)) + ' (saved)' : '–') + '</option><option' + (cur === 'Yes' ? ' selected' : '') + '>Yes</option><option' + (cur === 'No' ? ' selected' : '') + '>No</option></select>';
      return '<input type="number" inputmode="decimal" step="any" min="0" data-kx="' + it.k + '" value="' + esc(String(cur)) + '" placeholder="' + (v == null ? 'type' : f1(v)) + '">';
    }
    function row(r, idx) {
      var it = r.it, v = vals.official[it.k], dv = vals.draft[it.k], d = calcD.rows[idx], nl = nextLevel(it, vals.draft, calcD), gain = '';
      if (nl) { var t = {}; Object.keys(vals.draft).forEach(function (k) { t[k] = vals.draft[k]; }); t[it.k] = nl.v; var g2 = calcTL(items, bonus, t).final; gain = '<div class="kx-nl">Next: <b>' + esc(String(nl.to)) + '</b> → <span class="kx-up">+' + r2(g2 - calcD.final) + '</span></div>'; }
      else gain = '<div class="kx-nl mut">' + (d.p >= (it.max || 0) && it.max ? 'Best level ✔' : '') + '</div>';
      var shown = it.unit === 'yn' ? (v || '–') : (v == null ? '<span class="mut">No data</span>' : (it.unit === 'pct' ? f1(v) + ' %' : f1(v)));
      var ptsTxt = r.bonus ? (d.p === 0 ? '0 %' : (d.p > 0 ? '+' : '') + Math.round(d.p * 100) + ' %') : d.p.toFixed(2) + (it.max ? ' <small>/ ' + it.max + '</small>' : '');
      return '<tr class="' + (it.manual ? 'kx-man' : '') + '"><td><b>' + esc(it.label) + '</b>' + (it.w ? ' <span class="sm mut">' + it.w + '%</span>' : '') + (it.manual ? ' <span class="chip p">typed</span>' : '') + '<div class="sm mut">' + esc(it.tgt) + '</div><div class="sm mut">' + noteFor(it.k) + '</div></td>' +
        '<td class="num">' + shown + '</td><td class="num">' + inputCell(it, v, dr[it.k]) + '</td><td class="num kx-pts" data-pts="' + it.k + '"><b>' + ptsTxt + '</b></td><td class="kx-nlc" data-nl="' + it.k + '">' + gain + '</td></tr>';
    }
    var rows = calcD.rows, h = '<div class="tw"><table class="kx-t kx-it"><thead><tr><th>Parameter</th><th class="num">Actual</th><th class="num">What-if</th><th class="num">Points</th><th>To improve</th></tr></thead><tbody>';
    h += '<tr class="kx-sec"><td colspan="5">KPI parameters (points; max 4.00)</td></tr>';
    for (var i = 0; i < items.length; i++) h += row(rows[i], i);
    h += '<tr class="kx-sec"><td colspan="5">Bonus / penalty (calculated on the overall KPI score, total never above 4.00 = 100 %)</td></tr>';
    for (var j = items.length; j < rows.length; j++) h += row(rows[j], j);
    return h + '</tbody></table></div>';
  }
  /* ---------- ALL options (read-only full detail; the what-if editing stays on the single pages) ---------- */
  var ALL = '__all__';
  function tlStaticHtml(tl) {
    var auto = tlAuto(tl); if (!auto.N) return '';
    var items = tlItems(auto.proc), bonus = tlBonus(auto.proc), vals = tlVals(tl, auto, saved(tl), {}), c = calcTL(items, bonus, vals.official);
    var rows = '', sec = 0;
    c.rows.forEach(function (r) {
      var it = r.it, v = r.v;
      if (r.bonus && !sec) { sec = 1; rows += '<tr class="kx-sec"><td colspan="3">Bonus / penalty</td></tr>'; }
      var act = it.unit === 'yn' ? (v || '–') : (v == null ? '<span class="mut">No data</span>' : (it.unit === 'pct' ? f1(v) + ' %' : f1(v)));
      var pts = r.bonus ? (r.p === 0 ? '0 %' : (r.p > 0 ? '+' : '') + Math.round(r.p * 100) + ' %') : r.p.toFixed(2) + (it.max ? ' <small>/ ' + it.max + '</small>' : '');
      rows += '<tr><td><b>' + esc(it.label) + '</b><div class="sm mut">' + esc(it.tgt) + '</div></td><td class="num">' + act + '</td><td class="num"><b>' + pts + '</b></td></tr>';
    });
    return '<div class="card" style="margin-bottom:14px"><div class="kx-bar-h"><h3>' + esc(tl) + ' <span class="sm mut">' + esc(auto.proc) + ' · ' + auto.N + ' agents</span></h3><div>' + gradeChip(c.grade) + ' <b>' + c.final.toFixed(2) + '</b> / 4.00 · incentive ' + c.grade[3] + '% · amount ' + c.grade[4] + '</div></div>' +
      '<div class="sm mut">Base ' + c.base.toFixed(2) + ' · bonus / penalty ' + (c.net >= 0 ? '+' : '') + Math.round(c.net * 100) + '%</div>' +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Parameter</th><th class="num">Actual</th><th class="num">Points</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }
  function allTlFullHtml(tls) {
    return '<div class="sp"></div><h3 class="sec-h">Every supervisor · full KPI detail</h3>' + tls.map(tlStaticHtml).join('');
  }
  function agentStaticHtml(a) {
    var sc = scorerOf(a.process);
    var head = '<div class="kx-bar-h"><h3>' + esc(a.name) + ' <span class="sm mut">EID ' + esc(a.eid) + ' · TL ' + esc(a.tl) + ' · ' + esc(a.process) + '</span></h3>';
    if (isOjt(a) || !sc || a.total == null) return '<div class="card" style="margin-bottom:14px">' + head + '<span class="sm mut">' + (isOjt(a) ? 'OJT agent (different formula)' : 'No score (no duty / no data)') + '</span></div></div>';
    var base = agentVals(a), cO = sc.calc(base);
    var rows = AG_ORDER.filter(function (k) { return a.p[k] && G.pmeta[k]; }).map(function (k) {
      var m = G.pmeta[k], o = a.p[k], isB = ['dkb', 'quiz', 'esc'].indexOf(k) >= 0, p = cO.pp[k] || 0;
      var shown = k === 'sd' ? base.sd + ' valid' : (o.v == null ? '<span class="mut">' + esc(o.vt || 'No data') + '</span>' : m.unit === 'pct' ? G.pct(o.v) : m.unit === 'sec' ? Math.round(o.v) + ' s' : String(o.v));
      var pts = isB ? (p > 0 ? '+' : '') + Math.round(p * 100) + ' %' : p.toFixed(2);
      return '<tr><td><b>' + esc(m.label) + '</b>' + (isB ? ' <span class="chip p">bonus %</span>' : '') + '</td><td class="num">' + shown + '</td><td class="num"><b>' + pts + '</b></td></tr>';
    }).join('');
    return '<div class="card" style="margin-bottom:14px">' + head + '<b>' + cO.final.toFixed(2) + '</b> · ' + esc(cO.cat) + '</div></div>' +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Parameter</th><th class="num">Actual</th><th class="num">Points</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }
  function allAgentsHtml(list) {
    var L = list.slice().sort(function (x, y) { return x.name.localeCompare(y.name); });
    return '<div class="sp"></div><h3 class="sec-h">All agents · full KPI detail (' + L.length + ')</h3><p class="sm mut">Official values, read-only. Pick one agent in the list above to change values (what-if).</p>' + L.map(function (a) { return '<div style="margin-bottom:14px">' + agentStaticHtml(a).replace(/<div class="card" style="margin-bottom:14px">/, '<div class="card">') + '</div>'; }).join('');
  }
  function tlPageHtml(tl) {
    var auto = tlAuto(tl); if (!auto.N) return '<div class="empty card">No agents found for ' + esc(tl) + ' in this month.</div>';
    var sv = saved(tl), dr = K.draftTL[norm(tl)] || {}, items = tlItems(auto.proc), bonus = tlBonus(auto.proc), vals = tlVals(tl, auto, sv, dr);
    var cO = calcTL(items, bonus, vals.official), cD = calcTL(items, bonus, vals.draft), isDraft = Object.keys(dr).some(function (k) { return dr[k] !== '' && dr[k] != null; });
    K.cur = { tl: tl, auto: auto };
    var h = '<div class="hero"><span class="avatar lg">' + esc(G.initials(tl)) + '</span><div class="who"><h2>' + esc(tl) + '</h2><div class="meta">Team Leader KPI · ' + esc(auto.proc) + ' · ' + auto.N + ' agents<br>' + esc(G.monthLabel(G.db.month)) + '</div></div><div class="score"><b>' + cO.final.toFixed(2) + '</b><span>Official · ' + cO.grade[1] + '</span></div></div>';
    h += '<div class="banner info sm"><div>Type a number in the <b>What-if</b> column to see how the KPI changes (nothing is saved). The 5 <b>typed</b> items (attrition, ACR, AWT, quiz, productivity) have no data in the sheets: type them and press <b>Save typed values</b> to make them official. Everything else is calculated from the raw sheets (agent-wise values, then the team average).' + (K.tkErr ? '<br><span style="color:var(--bad)">Saved values could not be loaded: ' + esc(K.tkErr) + '</span>' : '') + '</div></div>';
    h += '<div class="grid c2 kx-cards" id="kxCards">' + summaryCard('Official KPI' + (S.connected() ? '' : ' (this device only)'), cO, 4, 'o') + summaryCard('What-if KPI ' + (isDraft ? '' : '(change a value below)'), cD, 4, 'd') + '</div>';
    h += '<div id="kxDelta" class="kx-delta">' + deltaLine(cO, cD) + '</div>';
    h += '<div class="card"><div class="kx-bar-h"><h3>Items</h3><div>' + (canSaveTL(tl) ? '<button class="btn sm" data-kxsave="1">💾 Save typed values</button> ' : '') + '<button class="btn sm ghost" data-kxreset="1">↺ Reset what-if</button></div></div><div id="kxTbl">' + tlTable(tl, auto, cO, cD, vals) + '</div></div>';
    h += payGrid(cD.grade[1], 4);
    return h;
  }
  function deltaLine(cO, cD) { return 'What-if vs official: ' + deltaTxt(cO.final, cD.final) + ' · grade ' + cO.grade[1] + ' → <b>' + cD.grade[1] + '</b> · incentive ' + cO.grade[3] + '% → <b>' + cD.grade[3] + '%</b>'; }
  function payGrid(cur, idx) {
    return '<div class="card"><h3>Payment grid</h3><div class="tw"><table class="kx-t kx-pg"><thead><tr><th>Grade</th><th class="num">Score from</th><th class="num">Achievement</th><th class="num">Incentive</th><th class="num">Amount</th></tr></thead><tbody>' + GRID.map(function (g) {
      return '<tr class="' + (g[1] === cur ? 'kx-cur' : '') + '"><td>' + gradeChip(g) + '</td><td class="num">' + g[0] + '</td><td class="num">' + (g[2] ? '≥ ' + g[2] + '%' : '< 49%') + '</td><td class="num">' + g[3] + '%</td><td class="num">' + g[idx] + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';
  }
  function tlLive() {
    var c = K.cur; if (!c) return; var tl = c.tl, auto = c.auto, sv = saved(tl), dr = K.draftTL[norm(tl)] || {}, items = tlItems(auto.proc), bonus = tlBonus(auto.proc), vals = tlVals(tl, auto, sv, dr);
    var cO = calcTL(items, bonus, vals.official), cD = calcTL(items, bonus, vals.draft);
    var cards = $('#kxCards'); if (cards) cards.innerHTML = summaryCard('Official KPI' + (S.connected() ? '' : ' (this device only)'), cO, 4, 'o') + summaryCard('What-if KPI', cD, 4, 'd');
    var d = $('#kxDelta'); if (d) d.innerHTML = deltaLine(cO, cD);
    cD.rows.forEach(function (r, i) {
      var it = r.it, cell = $('[data-pts="' + it.k + '"]'); if (!cell) return;
      cell.innerHTML = '<b>' + (r.bonus ? (r.p === 0 ? '0 %' : (r.p > 0 ? '+' : '') + Math.round(r.p * 100) + ' %') : r.p.toFixed(2) + (it.max ? ' <small>/ ' + it.max + '</small>' : '')) + '</b>';
      var nl = nextLevel(it, vals.draft, cD), n = $('[data-nl="' + it.k + '"]');
      if (n) { if (nl) { var t = {}; Object.keys(vals.draft).forEach(function (k) { t[k] = vals.draft[k]; }); t[it.k] = nl.v; n.innerHTML = '<div class="kx-nl">Next: <b>' + esc(String(nl.to)) + '</b> → <span class="kx-up">+' + r2(calcTL(items, bonus, t).final - cD.final) + '</span></div>'; } else n.innerHTML = '<div class="kx-nl mut">' + (r.p >= (it.max || 0) && it.max ? 'Best level ✔' : '') + '</div>'; }
    });
    var pg = $('#kxPay'); void pg;
  }
  async function saveTL() {
    var c = K.cur; if (!c) return; var tl = c.tl, sv = saved(tl), dr = K.draftTL[norm(tl)] || {}, data = { tl: tl, month: monthKey() };
    MANUAL.forEach(function (k) { var x = dr[k] !== undefined && dr[k] !== '' ? dr[k] : (sv[k] === undefined ? '' : sv[k]); data[k] = String(x == null ? '' : x); });
    try { await S.add('tk', data); toast('Saved'); MANUAL.forEach(function (k) { delete dr[k]; }); await loadTk(); G.renderView(); } catch (e) { toast(e.message || 'Could not save', 'err'); }
  }

  G.pages.tlkpi = async function (arg) {
    var role = G.user.role, tls = allTLs();
    if (role === 'supervisor') K.tl = myTl();
    else { var want = decodeURIComponent(arg || ''); if (want === ALL) K.tl = ALL; else if (want && tls.some(function (t) { return t === want; })) K.tl = want; else if (!want) K.tl = ALL; if (!K.tl || (K.tl !== ALL && tls.indexOf(K.tl) < 0)) K.tl = ALL; }
    await loadTk();
    var h = '<div class="page-title"><h2>Supervisor KPI</h2></div>';
    if (role === 'admin') {
      h += '<div class="au-filter"><select id="kxTL"><option value="' + ALL + '"' + (K.tl === ALL ? ' selected' : '') + '>All supervisors</option>' + tls.map(function (t) { return '<option' + (t === K.tl ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div>';
      if (K.tl === ALL) { K.cur = null; return h + allTlTable(tls) + allTlFullHtml(tls); }
    }
    h += tlPageHtml(K.tl);
    if (role === 'admin') h += allTlTable(tls);
    return h;
  };
  function allTlTable(tls) {
    var rows = tls.map(function (tl) {
      var a = tlAuto(tl); if (!a.N) return null; var c = calcTL(tlItems(a.proc), tlBonus(a.proc), tlVals(tl, a, saved(tl), {}).official);
      return { tl: tl, proc: a.proc, n: a.N, c: c };
    }).filter(Boolean).sort(function (x, y) { return y.c.final - x.c.final; });
    return '<div class="sp"></div><div class="card"><h3>All Team Leaders · official KPI</h3><p class="sm mut">With the saved typed values. Tap a name to open.</p><div class="tw"><table class="kx-t"><thead><tr><th>Team Leader</th><th class="num">Base</th><th class="num">Bonus/penalty</th><th class="num">Final</th><th>Grade</th><th class="num">Incentive</th><th class="num">Amount</th></tr></thead><tbody>' + rows.map(function (r) {
      return '<tr class="clk" data-go="#/tlkpi/' + encodeURIComponent(r.tl) + '"><td><b>' + esc(r.tl) + '</b><div class="sm mut">' + esc(r.proc) + ' · ' + r.n + ' agents</div></td><td class="num">' + r.c.base.toFixed(2) + '</td><td class="num">' + (r.c.net >= 0 ? '+' : '') + Math.round(r.c.net * 100) + '%</td><td class="num"><b>' + r.c.final.toFixed(2) + '</b></td><td>' + gradeChip(r.c.grade) + '</td><td class="num">' + r.c.grade[3] + '%</td><td class="num">' + r.c.grade[4] + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';
  }

  /* ---------- Agent KPI page (admin / supervisor / the agent himself) ---------- */
  function agentChoices() {
    var role = G.user.role, L = G.db.agents;
    if (role === 'agent') return L.filter(function (a) { return a.eid === G.user.eid; });
    if (role === 'supervisor') return L.filter(function (a) { return norm(a.tl) === norm(myTl()); });
    return L.filter(function (a) { return !K.tlF || a.tl === K.tlF; });
  }
  function agentHtml(a) {
    if (!a) return '<div class="empty card">No agent selected.</div>';
    var sc = scorerOf(a.process), role = G.user.role;
    var h = '<div class="hero">' + G.av(a, 'lg') + '<div class="who"><h2>' + esc(a.name) + '</h2><div class="meta">EID ' + esc(a.eid) + ' · TL ' + esc(a.tl) + ' · ' + esc(a.process) + '<br>' + esc(G.monthLabel(G.db.month)) + '</div></div><div class="score"><b>' + (a.final == null ? '–' : a.final.toFixed(2)) + '</b><span>Official · ' + esc(a.cat || '') + '</span></div></div>';
    if (isOjt(a) || !sc || a.total == null) return h + '<div class="banner info">' + (isOjt(a) ? 'OJT agents are scored with a different formula, so the what-if calculator is not available for them.' : 'This agent has no score yet (no duty or no data), so there is nothing to simulate.') + '</div>';
    K.curAg = a;
    var base = agentVals(a), dr = K.draftAg[a.eid] || {}, vals = {};
    Object.keys(base).forEach(function (k) { vals[k] = base[k]; });
    var cO = sc.calc(base);
    h += '<div class="banner info sm"><div>Change a value in the <b>What-if</b> column to see the new points, final score and category. Nothing is saved. ' + (cO.final !== a.final ? '<br><b>Note:</b> the calculator gives ' + cO.final.toFixed(2) + ' for the official values (sheet: ' + (a.final == null ? '–' : a.final.toFixed(2)) + ').' : '') + '</div></div>';
    h += '<div id="kxAgCards"></div><div id="kxAgDelta" class="kx-delta"></div><div class="card"><div class="kx-bar-h"><h3>KPI items</h3><button class="btn sm ghost" data-kxreset="ag">↺ Reset what-if</button></div><div class="tw"><table class="kx-t kx-it"><thead><tr><th>Parameter</th><th class="num">Actual</th><th class="num">What-if</th><th class="num">Points</th><th>To improve</th></tr></thead><tbody id="kxAgBody"></tbody></table></div></div>';
    h += '<div id="kxAgPay"></div>';
    setTimeout(agentLive, 0);
    return h;
  }
  var AG_ORDER = ['ce', 'emp', 'fcr', 'sd', 'adh', 'lhc', 'aht', 'csat', 'brk', 'dkb', 'quiz', 'esc'];
  function toDisp(m, v) { return v == null ? '' : m.unit === 'pct' ? r2(v * 100) : m.unit === 'sec' ? Math.round(v) : v; }
  function fromDisp(m, s) { if (s === '' || s == null) return null; var x = +s; return m.unit === 'pct' ? x / 100 : x; }
  function agentLive(keepFocus) {
    var a = K.curAg; if (!a) return; var sc = scorerOf(a.process), base = agentVals(a), dr = K.draftAg[a.eid] || {}, vals = {};
    Object.keys(base).forEach(function (k) { vals[k] = Object.prototype.hasOwnProperty.call(dr, k) ? dr[k] : base[k]; });
    var cO = sc.calc(base), cD = sc.calc(vals);
    var cards = $('#kxAgCards'); if (cards) cards.innerHTML = '<div class="grid c2 kx-cards">' + summaryCard('Official KPI', { final: cO.final, grade: gradeOf(cO.final), total: cO.total, bonus: cO.bonus }, 5, 'o') + summaryCard('What-if KPI', { final: cD.final, grade: gradeOf(cD.final), total: cD.total, bonus: cD.bonus }, 5, 'd') + '</div>';
    var d = $('#kxAgDelta'); if (d) d.innerHTML = 'What-if vs official: ' + deltaTxt(cO.final, cD.final) + ' · category ' + esc(cO.cat) + ' → <b>' + esc(cD.cat) + '</b>';
    var body = $('#kxAgBody'); if (!body) return;
    var focusK = keepFocus && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.kxa : null;
    if (!body.children.length) {
      body.innerHTML = AG_ORDER.filter(function (k) { return a.p[k] && G.pmeta[k]; }).map(function (k) {
        var m = G.pmeta[k], o = a.p[k], isB = ['dkb', 'quiz', 'esc'].indexOf(k) >= 0;
        var shown = k === 'sd' ? vals.sd + ' valid' : (o.v == null ? '<span class="mut">' + esc(o.vt || 'No data') + '</span>' : m.unit === 'pct' ? G.pct(o.v) : m.unit === 'sec' ? Math.round(o.v) + ' s' : String(o.v));
        var tg = o.t != null ? (m.better === 'lower' ? '≤ ' : '≥ ') + (m.unit === 'pct' ? r2(o.t * 100) + ' %' : o.t) : '';
        return '<tr><td><b>' + esc(m.label) + '</b>' + (isB ? ' <span class="chip p">bonus %</span>' : '') + '<div class="sm mut">' + esc(tg) + '</div></td><td class="num">' + shown + '</td><td class="num"><input type="number" inputmode="decimal" step="any" min="0" data-kxa="' + k + '" value="' + esc(String(Object.prototype.hasOwnProperty.call(dr, k) ? toDisp(m, dr[k]) : '')) + '" placeholder="' + (k === 'sd' ? String(base.sd) : o.v == null ? 'type' : String(toDisp(m, o.v))) + (m.unit === 'pct' ? ' %' : '') + '"></td><td class="num kx-pts" data-agp="' + k + '"></td><td class="kx-nlc" data-agn="' + k + '"></td></tr>';
      }).join('');
    }
    AG_ORDER.forEach(function (k) {
      var pc = $('[data-agp="' + k + '"]'); if (!pc) return; var m = G.pmeta[k], p = sc.pts[k](vals[k]) || 0, isB = ['dkb', 'quiz', 'esc'].indexOf(k) >= 0;
      pc.innerHTML = '<b>' + (isB ? (p === 0 ? '0 %' : (p > 0 ? '+' : '') + Math.round(p * 100) + ' %') : p.toFixed(2) + ' <small>/ ' + m.max + '</small>') + '</b>';
      var nl = agentNext(sc, k, vals, m), n = $('[data-agn="' + k + '"]');
      if (n) { if (nl) { var t = {}; Object.keys(vals).forEach(function (x) { t[x] = vals[x]; }); t[k] = nl.v; n.innerHTML = '<div class="kx-nl">Next: <b>' + esc(nl.to) + '</b> → <span class="kx-up">+' + r2(sc.calc(t).final - cD.final) + '</span></div>'; } else n.innerHTML = '<div class="kx-nl mut">' + (p >= m.max - 1e-9 ? 'Best level ✔' : '') + '</div>'; }
    });
    var pg = $('#kxAgPay'); if (pg) pg.innerHTML = payGrid(gradeOf(cD.final)[1], 5);
    void focusK;
  }
  G.pages.agkpi = function (arg) {
    var role = G.user.role, list;
    if (role === 'admin' && !K.tlF && !K.tlFInit) { K.tlFInit = 1; K.tlF = ''; }
    list = agentChoices();
    var want = decodeURIComponent(arg || '');
    if (want === ALL && role !== 'agent') K.eid = ALL; else if (want && list.some(function (a) { return a.eid === want; })) K.eid = want;
    else if (!want && role === 'admin') K.eid = ALL;
    if (!K.eid || (K.eid !== ALL && !list.some(function (a) { return a.eid === K.eid; }))) K.eid = (role === 'admin') ? ALL : (list[0] ? list[0].eid : '');
    var a = G.byEid[K.eid], h = '<div class="page-title"><h2>' + (role === 'agent' ? 'My KPI' : 'Agent KPI') + '</h2></div>';
    if (role !== 'agent') {
      h += '<div class="au-filter">';
      if (role === 'admin') h += '<select id="kxTLF"><option value="">All Supervisors</option>' + allTLs().map(function (t) { return '<option' + (t === K.tlF ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>';
      h += '<select id="kxAg"><option value="' + ALL + '"' + (K.eid === ALL ? ' selected' : '') + '>All agents</option>' + list.slice().sort(function (x, y) { return x.name.localeCompare(y.name); }).map(function (x) { return '<option value="' + esc(x.eid) + '"' + (x.eid === K.eid ? ' selected' : '') + '>' + esc(x.name) + ' · ' + esc(x.eid) + '</option>'; }).join('') + '</select></div>';
    }
    if (K.eid === ALL) { K.curAg = null; return h + allAgentsHtml(list); }
    return h + agentHtml(a);
  };

  /* ---------- events ---------- */
  document.addEventListener('input', function (e) {
    var t = e.target, k = t.dataset && t.dataset.kx, ka = t.dataset && t.dataset.kxa;
    if (k && K.cur) { var key = norm(K.cur.tl), dr = K.draftTL[key] = K.draftTL[key] || {}; if (t.value === '') delete dr[k]; else dr[k] = t.value; tlLive(); }
    if (ka && K.curAg) { var m = G.pmeta[ka], dr2 = K.draftAg[K.curAg.eid] = K.draftAg[K.curAg.eid] || {}; if (t.value === '') delete dr2[ka]; else dr2[ka] = fromDisp(m, t.value); agentLive(true); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target, k = t.dataset && t.dataset.kx;
    if (k && t.tagName === 'SELECT' && K.cur) { var key = norm(K.cur.tl), dr = K.draftTL[key] = K.draftTL[key] || {}; if (t.value === '') delete dr[k]; else dr[k] = t.value; tlLive(); }
    if (t.id === 'kxTL') { K.tl = t.value; location.hash = '#/tlkpi/' + encodeURIComponent(t.value); }
    if (t.id === 'kxTLF') { K.tlF = t.value; K.eid = ''; G.renderView(); }
    if (t.id === 'kxAg') { K.eid = t.value; location.hash = '#/agkpi/' + t.value; }
  });
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-kxsave]'))) { saveTL(); return; }
    if ((el = e.target.closest('[data-kxreset]'))) {
      if (el.dataset.kxreset === 'ag') { if (K.curAg) delete K.draftAg[K.curAg.eid]; } else if (K.cur) delete K.draftTL[norm(K.cur.tl)];
      G.renderView();
    }
  });
  // Admin Team Overview: fills the 'All Team Leaders' KPI table (same numbers as the Supervisor KPI page)
  G.allTlKpiFill = async function () {
    await loadTk();
    var el = document.getElementById('gxAllTl'); if (el) el.innerHTML = allTlTable(allTLs());
  };
  G.kx = { tlAuto: tlAuto, tlItems: tlItems, tlBonus: tlBonus, calcTL: calcTL, tlVals: tlVals, mkScorer: mkScorer, scorerOf: scorerOf, agentVals: agentVals, gradeOf: gradeOf, saved: saved, loadTk: loadTk, nextLevel: nextLevel };
})();
