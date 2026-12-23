/* audit.js - Admin "Audit Data": Dashboard / CE / Non CE / RTC Accuracy (missing) / Service Delivery.
 * Everything is read from the monthly dashboard.json that is already loaded (no extra network call).
 */
(function () {
  'use strict';
  var G = window.GX, esc = G.esc, $ = G.$;
  var TABS = [['dash', 'Dashboard'], ['ce', 'CE'], ['nce', 'Non CE'], ['rtc', 'RTC Accuracy'], ['sd', 'Service Delivery'], ['dkb', 'DKB Absent']];
  var tab = 'dash', drillTL = '', fTL = '', q = '', limit = 30, sdValidOnly = false;
  var PAGE = 30;

  function scope() { return G.agentsFor(G.proc); }
  var party = '';
  function calls(a) { var c = a.q.calls; return party ? c.filter(function (x) { return x.ap === party; }) : c; }
  function isValid(s) { return /^valid$/i.test(s.v); }
  function counts(a) {
    var c = calls(a);
    return {
      n: party ? c.length : (a.q.n || c.length),
      ce: c.filter(function (x) { return x.ce; }).length,
      nce: c.filter(function (x) { return x.nce; }).length,
      rtc: c.filter(function (x) { return x.rtc === 'F'; }).length,
      sd: a.sd.filter(isValid).length, sdAll: a.sd.length
    };
  }
  function addC(t, c) { ['n', 'ce', 'nce', 'rtc', 'sd', 'sdAll'].forEach(function (k) { t[k] = (t[k] || 0) + c[k]; }); return t; }
  function nz(v, cls) { return '<b class="' + (v ? cls : 'mut') + '">' + v + '</b>'; }
  function cells(c) { return '<td class="num">' + c.n + '</td><td class="num">' + nz(c.ce, 'tag-r') + '</td><td class="num">' + nz(c.nce, 'tag-y') + '</td><td class="num">' + nz(c.rtc, 'tag-r') + '</td><td class="num">' + nz(c.sd, 'tag-r') + '</td>'; }
  var HEAD = [['Calls', 'num'], ['CE', 'num'], ['NCE', 'num'], ['RTC', 'num'], ['SD', 'num']];
  var LEGEND = '<p class="sm mut">Calls = audited calls · CE = critical error · NCE = Non CE · RTC = RTC missing · SD = valid service-delivery complaints.</p>';

  function rtcOnly(c) { return Object.assign({}, c, { fp: (c.fp || []).filter(function (f) { return /^7\./.test(f[0]); }), ci: [], ni: [] }); }
  function sdItem(s, a) {
    var v = isValid(s);
    return '<div class="item ' + (v ? 'bad' : 'ok') + '"><div class="top"><div>' + (a ? '<b>' + esc(a.name) + '</b> <span class="mut sm">' + esc(a.eid) + ' · TL ' + esc(a.tl) + '</span><br>' : '') + '<b>' + esc(s.t) + '</b> <span class="mut sm">Customer ' + esc(s.no) + ' · ' + esc(s.d) + '</span></div><span class="chip ' + (v ? 'r' : 'g') + '">' + esc(s.v) + '</span></div>' +
      '<p class="sm"><b>Topic:</b> ' + esc(s.tp) + '</p>' + (s.fl ? '<p class="sm"><b>Front-liner comment:</b> ' + esc(s.fl) + '</p>' : '') + (s.mg ? '<p class="sm"><b>Complaint mgt. comment:</b> ' + esc(s.mg) + '</p>' : '') + (s.fi ? '<p class="sm"><b>Incident findings:</b> ' + esc(s.fi) + '</p>' : '') + '</div>';
  }
  // the list of detailed items for one agent and one tab
  function itemsOf(a, k, who) {
    if (k === 'ce') return calls(a).filter(function (c) { return c.ce; }).map(function (c) { return G.callItem(c, a, who); });
    if (k === 'nce') return calls(a).filter(function (c) { return c.nce; }).map(function (c) { return G.callItem(c, a, who); });
    if (k === 'rtc') return calls(a).filter(function (c) { return c.rtc === 'F'; }).map(function (c) { return G.callItem(rtcOnly(c), a, who); });
    return a.sd.filter(function (s) { return !sdValidOnly || isValid(s); }).map(function (s) { return sdItem(s, who ? a : null); });
  }
  function countFor(a, k) { var c = counts(a); return k === 'ce' ? c.ce : k === 'nce' ? c.nce : k === 'rtc' ? c.rtc : c.sd; }

  /* ---------- Dashboard tab ---------- */
  function dash() {
    var L = scope(), by = {};
    L.forEach(function (a) { (by[a.tl] = by[a.tl] || []).push(a); });
    var tot = {}; L.forEach(function (a) { addC(tot, counts(a)); });
    var h = G.stats([['Audited calls', tot.n || 0], ['CE calls', '<span class="tag-r">' + (tot.ce || 0) + '</span>'], ['Non CE calls', '<span class="tag-y">' + (tot.nce || 0) + '</span>'], ['RTC missing', '<span class="tag-r">' + (tot.rtc || 0) + '</span>'], ['SD valid', '<span class="tag-r">' + (tot.sd || 0) + '</span>']]);
    var scopeL = L;
    if (drillTL && by[drillTL]) {
      scopeL = by[drillTL];
      var t2 = {}; scopeL.forEach(function (a) { addC(t2, counts(a)); });
      h = '<div class="page-title"><button class="back" data-autl="">← All Team Leaders</button><h3>' + esc(drillTL) + '</h3><span class="chip">' + scopeL.length + ' agents</span></div>' +
        G.table([['Agent']].concat(HEAD), scopeL.slice().sort(function (x, y) { var a = counts(x), b = counts(y); return (b.ce + b.nce + b.rtc + b.sd) - (a.ce + a.nce + a.rtc + a.sd) || x.name.localeCompare(y.name); }).map(function (a) {
          return '<tr>' + '<td>' + G.agentLink(a) + '</td>' + cells(counts(a)) + '</tr>';
        }).concat(['<tr class="tot"><td><b>Total</b></td>' + cells(t2) + '</tr>'])) + LEGEND;
    } else {
      drillTL = '';
      var tls = Object.keys(by).sort(function (x, y) { var a = tlSum(by[x]), b = tlSum(by[y]); return b.ce - a.ce || x.localeCompare(y); });
      h += '<h3 style="margin:14px 0 6px">Team Leader wise counts</h3><p class="sm mut">Tap a Team Leader to see the agent-wise counts.</p>' +
        G.table([['Team Leader']].concat(HEAD), tls.map(function (tl) {
          return '<tr class="clk" data-autl="' + esc(tl) + '"><td><b>' + esc(tl) + '</b><br><span class="sm mut">' + by[tl].length + ' agents</span></td>' + cells(tlSum(by[tl])) + '</tr>';
        }).concat(['<tr class="tot"><td><b>Total</b><br><span class="sm mut">' + L.length + ' agents</span></td>' + cells(tot) + '</tr>'])) + LEGEND;
    }
    h += tops(scopeL, drillTL);
    return h;
  }
  function tlSum(list) { var t = {}; list.forEach(function (a) { addC(t, counts(a)); }); t.ce = t.ce || 0; return t; }

  function top(L, k, title, unit, empty) {
    var r = L.map(function (a) { return [a, countFor(a, k)]; }).filter(function (x) { return x[1] > 0; })
      .sort(function (x, y) { return y[1] - x[1] || x[0].name.localeCompare(y[0].name); }).slice(0, 5);
    return '<div class="card" style="margin-bottom:10px"><h3>' + esc(title) + '</h3>' + (r.length ? r.map(function (x, i) {
      var a = x[0];
      return '<details class="au-d"><summary><span class="au-rk">' + (i + 1) + '</span><span class="au-nm"><b>' + esc(a.name) + '</b><br><span class="sm mut">' + esc(a.eid) + ' · TL ' + esc(a.tl) + '</span></span><span class="chip r">' + x[1] + ' ' + esc(unit) + '</span></summary>' +
        '<div class="list" style="margin-top:8px">' + itemsOf(a, k, false).join('') + '</div><p class="sm" style="margin:6px 0 0"><a href="#/perf" data-open-agent="' + esc(a.eid) + '">Open full performance →</a></p></details>';
    }).join('') : '<div class="empty">' + esc(empty) + '</div>') + '</div>';
  }
  function tops(L, tl) {
    var sd0 = sdValidOnly; sdValidOnly = true;
    var h = '<h3 style="margin:18px 0 6px">Top agents' + (tl ? ' — ' + esc(tl) + ' team' : '') + '</h3><p class="sm mut">Top 5 by count. Tap a name to see the detailed calls / tickets.</p>' +
      top(L, 'ce', 'Top CE (critical error calls)', 'CE', 'No CE call') + top(L, 'nce', 'Top Non CE', 'Non CE', 'No Non CE call') +
      top(L, 'sd', 'Top Service Delivery (valid complaints) holder', 'valid SD', 'No valid service-delivery complaint') + top(L, 'rtc', 'Top RTC-missing agent', 'RTC missing', 'No RTC missing');
    sdValidOnly = sd0; return h;
  }

  /* ---------- list tabs ---------- */
  function listTab(k) {
    var L = scope(), tls = Object.keys(L.reduce(function (m, a) { m[a.tl] = 1; return m; }, {})).sort();
    if (fTL && tls.indexOf(fTL) < 0) fTL = '';
    var ql = q.trim().toLowerCase(), rows = [];
    L.forEach(function (a) {
      if (fTL && a.tl !== fTL) return;
      var items = itemsOf(a, k, true); if (!items.length) return;
      if (ql) {
        var hay = (a.name + ' ' + a.eid + ' ' + a.tl).toLowerCase();
        if (hay.indexOf(ql) < 0) {
          // also match a call / ticket id
          var ids = k === 'sd' ? a.sd.map(function (s) { return s.t; }) : calls(a).map(function (c) { return c.id; });
          if (!ids.some(function (i) { return String(i).toLowerCase().indexOf(ql) >= 0; })) return;
        }
      }
      items.forEach(function (it) { rows.push(it); });
    });
    var shown = rows.slice(0, limit);
    var title = { ce: 'CE calls', nce: 'Non CE calls', rtc: 'RTC missing calls', sd: 'Service Delivery complaints' }[k];
    var h = '<div class="au-filter"><select id="auTL"><option value="">All Team Leaders</option>' + tls.map(function (t) { return '<option' + (t === fTL ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>' +
      '<input id="auQ" type="search" placeholder="Search agent, EID, call / ticket id" value="' + esc(q) + '"></div>' +
      (k === 'sd' ? '<div class="chips" style="margin-bottom:10px"><button class="fchip ' + (!sdValidOnly ? 'on' : '') + '" data-ausd="0">All complaints</button><button class="fchip ' + (sdValidOnly ? 'on' : '') + '" data-ausd="1">Valid only</button></div>' : '') +
      '<p class="sm"><b>' + rows.length + '</b> ' + esc(title) + (fTL ? ' · ' + esc(fTL) : '') + '</p><div class="list">' + (shown.join('') || '<div class="empty card">Nothing found 🎉</div>') + '</div>';
    if (rows.length > shown.length) h += '<div style="text-align:center;margin:12px 0"><button class="btn" data-aumore="1">Show more (' + (rows.length - shown.length) + ' left)</button></div>';
    return h;
  }


  /* ---------- DKB Absent list: one row per agent per day (like the Excel), filters + click-to-sort ---------- */
  var DK = { tl: '', sk: '', st: 'Absent', dt: '', sh: '', q: '', by: 'date', dir: 1 };
  function dkRows() {
    var rows = [];
    scope().forEach(function (a) {
      var byDay = {}; a.at.forEach(function (r) { byDay[r.d] = r; });
      a.dk.forEach(function (x) {
        var rec = byDay[x[0]] || {}, status = x[1] === 'A' ? 'Absent' : 'Present';
        rows.push({ name: a.name, eid: a.eid, date: x[0], tl: a.tl, shift: rec.ro || '–', skill: rec.sk || a.process, status: status, cat: x[2] || '' });
      });
    });
    return rows;
  }
  function uniq(rows, k) { var m = {}; rows.forEach(function (r) { if (r[k]) m[r[k]] = 1; }); return Object.keys(m).sort(); }
  function dkFiltered(all) {
    var ql = DK.q.trim().toLowerCase();
    var r = all.filter(function (x) {
      return (!DK.tl || x.tl === DK.tl) && (!DK.sk || x.skill === DK.sk) && (!DK.st || x.status === DK.st) && (!DK.dt || x.date === DK.dt) && (!DK.sh || x.shift === DK.sh) &&
        (!ql || (x.name + ' ' + x.eid + ' ' + x.tl).toLowerCase().indexOf(ql) >= 0);
    });
    var k = DK.by, d = DK.dir;
    r.sort(function (x, y) { var a = x[k], b = y[k]; var c = a < b ? -1 : a > b ? 1 : 0; return c ? c * d : (x.date < y.date ? -1 : x.date > y.date ? 1 : x.name.localeCompare(y.name)); });
    return r;
  }
  function dkTab() {
    var all = dkRows(), rows = dkFiltered(all), shown = rows.slice(0, limit * 3);
    function sel(id, label, key, cur) { return '<select id="' + id + '"><option value="">' + label + '</option>' + uniq(all, key).map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>'; }
    var cols = [['name', 'Agent'], ['eid', 'EID'], ['date', 'Date'], ['tl', 'Team Leader'], ['shift', 'Shift'], ['skill', 'Skill'], ['status', 'DKB Status']];
    var h = '<div class="au-filter dk-f">' + sel('dkTL', 'All Team Leaders', 'tl', DK.tl) + sel('dkSk', 'All skills', 'skill', DK.sk) +
      '<select id="dkSt"><option value="">Absent + Present</option><option' + (DK.st === 'Absent' ? ' selected' : '') + '>Absent</option><option' + (DK.st === 'Present' ? ' selected' : '') + '>Present</option></select>' +
      sel('dkDt', 'All dates', 'date', DK.dt) + sel('dkSh', 'All shifts', 'shift', DK.sh) +
      '<input id="dkQ" type="search" placeholder="Search agent, EID, Team Leader" value="' + esc(DK.q) + '"></div>' +
      '<p class="sm"><b>' + rows.length + '</b> record(s)' + (DK.st ? ' · ' + DK.st : '') + ' · <b>' + new Set(rows.map(function (r) { return r.eid; })).size + '</b> agent(s) <button class="btn sm ghost" data-dkcsv="1" style="float:right">⬇ CSV (Excel)</button></p>' +
      '<div class="tw"><table class="dk-t"><thead><tr>' + cols.map(function (c) { return '<th data-dksort="' + c[0] + '" style="cursor:pointer;white-space:nowrap">' + c[1] + (DK.by === c[0] ? (DK.dir > 0 ? ' ▲' : ' ▼') : ' <span class="mut">⇅</span>') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (shown.length ? shown.map(function (r) { return '<tr class="clk" data-open-agent="' + esc(r.eid) + '"><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.eid) + '</td><td>' + esc(r.date) + '</td><td>' + esc(r.tl) + '</td><td>' + esc(r.shift) + '</td><td>' + esc(r.skill) + (r.cat ? '<br><span class="sm mut">' + esc(r.cat) + '</span>' : '') + '</td><td><span class="chip ' + (r.status === 'Absent' ? 'r' : 'g') + '">' + r.status + '</span></td></tr>'; }).join('') : '<tr><td colspan="7" class="empty">Nothing found</td></tr>') + '</tbody></table></div>';
    if (rows.length > shown.length) h += '<div style="text-align:center;margin:12px 0"><button class="btn" data-aumore="1">Show more (' + (rows.length - shown.length) + ' left)</button></div>';
    return h;
  }
  function dkCsv() {
    var rows = dkFiltered(dkRows()), q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var t = 'Agent,EID,Date,Team Leader,Shift,Skill,Category,DKB Status\n' + rows.map(function (r) { return [r.name, r.eid, r.date, r.tl, r.shift, r.skill, r.cat, r.status].map(q).join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv' })); a.download = 'DKB-' + (DK.st || 'all') + '-' + G.month + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- page ---------- */
  function draw() {
    var b = $('#auBox'); if (!b) return;
    b.innerHTML = tab === 'dash' ? dash() : tab === 'dkb' ? dkTab() : listTab(tab);
    var pb = $('#auParty'); if (pb) pb.innerHTML = tab === 'dkb' ? '' : '<label class="sm mut">Audit by</label><select id="auParty2"><option value=""' + (!party ? ' selected' : '') + '>All Audit</option><option value="GP"' + (party === 'GP' ? ' selected' : '') + '>GP Audit</option><option value="Genex"' + (party === 'Genex' ? ' selected' : '') + '>Genex Audit</option></select>' + (party && tab === 'sd' ? '<span class="sm mut">Service Delivery complaints are not split by auditor.</span>' : '') + (party ? '<span class="chip p">' + party + ' audited calls only</span>' : '');
    $('#auTabs').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x.dataset.aut === tab); });
  }
  G.pages.audit = function () {
    if (G.user.role !== 'admin') return '<div class="empty card">Audit Data is for the admin only.</div>';
    setTimeout(draw, 0);
    return '<div class="page-title"><h2>Audit Data</h2><span class="chip p">' + (G.proc === 'All' ? 'Premium + Mass' : G.proc) + '</span><span class="chip c">' + esc(G.monthLabel(G.month)) + '</span></div>' +
      '<div class="au-party" id="auParty"></div><div class="tabs" id="auTabs">' + TABS.map(function (t) { return '<button data-aut="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div><div id="auBox"></div>';
  };

  document.addEventListener('click', function (e) {
    if (!G.user || G.user.role !== 'admin') return;
    var el;
    if ((el = e.target.closest('[data-aut]'))) { tab = el.dataset.aut; limit = PAGE; if (tab !== 'dash') drillTL = ''; draw(); window.scrollTo(0, 0); return; }
    if ((el = e.target.closest('[data-autl]')) && !e.target.closest('[data-open-agent]')) { drillTL = el.dataset.autl; draw(); window.scrollTo(0, 0); return; }
    if ((el = e.target.closest('[data-dksort]'))) { var kk = el.dataset.dksort; if (DK.by === kk) DK.dir *= -1; else { DK.by = kk; DK.dir = 1; } draw(); return; }
    if (e.target.closest('[data-dkcsv]')) { dkCsv(); return; }
    if ((el = e.target.closest('[data-aumore]'))) { limit += PAGE; draw(); return; }
    if ((el = e.target.closest('[data-ausd]'))) { sdValidOnly = el.dataset.ausd === '1'; limit = PAGE; draw(); return; }
  });
  document.addEventListener('change', function (e) { if (e.target.id === 'auParty2') { party = e.target.value; limit = PAGE; draw(); return; } var dm = { dkTL: 'tl', dkSk: 'sk', dkSt: 'st', dkDt: 'dt', dkSh: 'sh' }[e.target.id]; if (dm) { DK[dm] = e.target.value; limit = PAGE; draw(); return; } if (e.target.id === 'auTL') { fTL = e.target.value; limit = PAGE; draw(); } });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'auQ' && e.target.id !== 'dkQ') return;
    var t = e.target, isDk = t.id === 'dkQ'; if (isDk) DK.q = t.value; else q = t.value; limit = PAGE; clearTimeout(t._t);
    t._t = setTimeout(function () { draw(); var n = $(isDk ? '#dkQ' : '#auQ'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300);
  });
})();
