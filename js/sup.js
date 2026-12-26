/* sup.js - supervisor (= team leader) pages and the admin views of the same data:
 *   - Callback Input hub: Supervisor Inbound Call form, Supervisor Call dashboard, agents' 24-hour callback requests
 *   - Roster Requirement (Own team / All agents) and Adjustment forms for supervisors
 * The Google Script checks the supervisor key on every call; these screens only draw what the script returns.
 */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, F = G.F, esc = G.esc, $ = G.$, toast = G.toast;
  var isSup = function () { return G.user.role === 'supervisor'; };
  var meName = function () { return G.user.name; };
  var hubTab = '', scMonth = '', scWho = '', cbAgent = '';
  var roMode = 'own', roWho = '', roDate = '', rqTab = 'ro', redraw = null, sAdjDay = '', sAdjAg = '';
  var FIELD = 'padding:10px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)';
  var LOADING = '<div class="empty">Loading…</div>';

  function curMonth() { return G.localDay(0).slice(0, 7); }
  function parseDur(t) {
    t = String(t || '').trim(); if (!t) return null;
    var m = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(t);
    if (m) return m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
    if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 60); // a plain number = minutes
    return null;
  }
  function fmtDur(sec) {
    sec = Math.round(sec || 0); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? h + ':' + ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2) : m + ':' + ('0' + s).slice(-2);
  }
  function noKey(b) { b.innerHTML = '<div class="banner">Admin key needed.</div>'; }

  /* =============== CALLBACK INPUT hub =============== */
  function callHub() {
    var sup = isSup();
    var tabs = sup ? [['form', 'Submit Supervisor Call'], ['dash', 'Call Dashboard'], ['cb', 'Agent Callbacks']] : [['dash', 'Supervisor Call Input'], ['cb', '24 Hours Callbacks']];
    if (!tabs.some(function (t) { return t[0] === hubTab; })) hubTab = tabs[0][0];
    setTimeout(drawHub, 0);
    return '<div class="page-title"><h2>Callback Input</h2>' + (sup ? '<span class="chip p">' + esc(meName()) + '</span>' : '') + '</div>' + F.storeBanner() +
      '<div class="tabs">' + tabs.map(function (t) { return '<button class="' + (hubTab === t[0] ? 'on' : '') + '" data-hub="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="hubBox"></div>';
  }
  function drawHub() { var b = $('#hubBox'); if (!b) return; if (hubTab === 'form') drawScForm(b); else if (hubTab === 'dash') drawScDash(b); else drawCb(b); }

  /* ---- Supervisor Inbound Call form ---- */
  function drawScForm(b) {
    b.innerHTML = '<div class="card"><h3>Supervisor Inbound Call</h3><p class="sm mut">You already took this call. Just record it here. Logged in as <b>' + esc(meName()) + '</b>.</p>' +
      '<form class="f" id="scForm" novalidate>' +
      F.fld('Number', '<input id="scNum" inputmode="tel" autocomplete="off" placeholder="Customer number">', true) +
      F.fld('Employee ID', '<input id="scEid" inputmode="numeric" autocomplete="off" placeholder="Employee ID of the agent">', true) +
      '<p class="sm" id="scAuto" style="margin:-6px 0 0"></p>' +
      F.fld('TL name', '<input id="scTl" readonly placeholder="Filled automatically from the Employee ID">') +
      F.fld('Call Duration', '<input id="scDur" inputmode="numeric" autocomplete="off" placeholder="mm:ss  (for example 3:25)">', true) +
      F.fld('Service Details', '<textarea id="scDet" placeholder="What service / issue was it?"></textarea>', true) +
      '<button class="btn primary big" type="submit">Submit supervisor call</button></form></div>';
  }
  function lookupEid() {
    var e = ($('#scEid').value || '').replace(/\s+/g, ''), a = G.byEid[e], note = $('#scAuto'), tl = $('#scTl');
    if (a) { tl.value = a.tl; note.innerHTML = '✅ <b>' + esc(a.name) + '</b> · ' + esc(a.process); }
    else { tl.value = ''; note.innerHTML = e.length >= 8 ? '<span class="tag-r">This Employee ID is not in ' + esc(G.monthLabel(G.month)) + ' data.</span>' : ''; }
  }

  /* ---- Supervisor Call dashboard (admin sees all, a supervisor sees everyone's counts) ---- */
  async function drawScDash(b) {
    b.innerHTML = LOADING;
    if (!isSup() && !(await F.ensureKey())) { noKey(b); return; }
    if (!scMonth) scMonth = curMonth();
    try {
      var rows = await S.list('sc', isSup() ? { sup: true, filters: { month: scMonth } } : { admin: true, filters: { month: scMonth } });
      var me = G.norm(meName()), by = {};
      G.supNames().forEach(function (n) { by[G.norm(n)] = { name: n, rows: [] }; });
      rows.forEach(function (r) { var k = G.norm(r.sup); (by[k] = by[k] || { name: r.sup, rows: [] }).rows.push(r); });
      var list = Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return x.rows.length || G.teamOf(x.name).length; })
        .sort(function (x, y) { return y.rows.length - x.rows.length || x.name.localeCompare(y.name); });
      var secs = function (L) { return L.reduce(function (s, r) { return s + (+r.durationSec || 0); }, 0); };
      var head = '<div class="row" style="margin-bottom:10px"><label class="sm mut">Month <input type="month" id="scMonthIn" value="' + esc(scMonth) + '" style="' + FIELD + '"></label></div>';
      var sel = scWho ? by[G.norm(scWho)] : null;
      if (sel) {
        var L = sel.rows.slice().sort(function (x, y) { return String(y.callAt).localeCompare(String(x.callAt)); }), own = G.norm(sel.name) === me;
        b.innerHTML = head + '<div class="page-title"><button class="back" data-scwho="">← All supervisors</button><h3>' + esc(sel.name) + (own ? ' <span class="chip g">You</span>' : '') + '</h3></div>' +
          G.stats([['Calls', L.length], ['Total time', fmtDur(secs(L))], ['Average', L.length ? fmtDur(secs(L) / L.length) : '–']]) +
          '<div class="list">' + (L.map(function (r) {
            var canDel = !isSup() || G.norm(r.sup) === me;
            return '<div class="item"><div class="top"><div><b>' + esc(String(r.callAt || '').replace('T', ' ')) + '</b><br><span class="sm mut">Customer ' + esc(r.number) + '</span></div><span class="chip c">' + esc(r.duration) + '</span></div>' +
              '<p class="sm"><b>Employee:</b> ' + esc(r.agentName || '–') + ' (' + esc(r.eid) + ') · <b>TL:</b> ' + esc(r.tl || '–') + '</p><p>' + esc(r.details) + '</p>' +
              (canDel ? '<div class="row"><button class="btn danger sm" data-scdel="' + esc(r.id) + '">Delete</button></div>' : '') + '</div>';
          }).join('') || '<div class="empty card">No supervisor call recorded in this month.</div>') + '</div>' +
          (isSup() && !own ? '<p class="sm mut">Customer numbers of other supervisors are hidden (last 3 digits only).</p>' : '');
        return;
      }
      var mine = isSup() ? (by[me] || { rows: [] }).rows.length : null;
      b.innerHTML = head + G.stats([['Calls this month', rows.length], ['Supervisors who took calls', list.filter(function (x) { return x.rows.length; }).length + ' / ' + list.length]].concat(isSup() ? [['Your calls', '<span class="tag-g">' + mine + '</span>']] : [['Total time', fmtDur(secs(rows))]])) +
        '<p class="sm mut">Tap a supervisor to see the calls they recorded.</p>' +
        G.table([['#'], ['Supervisor'], ['Calls', 'num'], ['Total time', 'num'], ['Average', 'num']], list.map(function (x, i) {
          var L2 = x.rows; return '<tr class="clk" data-scwho="' + esc(x.name) + '"><td>' + (i + 1) + '</td><td><b>' + esc(x.name) + '</b>' + (G.norm(x.name) === me ? ' <span class="chip g">You</span>' : '') + '</td><td class="num"><b class="' + (L2.length ? 'tag-g' : 'mut') + '">' + L2.length + '</b></td><td class="num">' + (L2.length ? fmtDur(secs(L2)) : '–') + '</td><td class="num">' + (L2.length ? fmtDur(secs(L2) / L2.length) : '–') + '</td></tr>';
        })) + '<p class="sm mut">These are calls a supervisor already took and recorded. They are not callbacks.</p>';
    } catch (e) { b.innerHTML = F.errBox(e); }
  }

  /* ---- agents' 24 hours callback requests (admin: all, supervisor: own team's agents) ---- */
  async function drawCb(b) {
    b.innerHTML = LOADING;
    var sup = isSup();
    if (!sup && !(await F.ensureKey())) { noKey(b); return; }
    try {
      var rows = await S.list('cb', sup ? { sup: true } : { admin: true });
      rows.sort(function (a, c) { return String(a.due || '').localeCompare(String(c.due || '')); });
      var now = F.nowLocal(0), agents = {}; rows.forEach(function (r) { agents[r.eid] = r.agentName; });
      var vis = rows.filter(function (r) { return !cbAgent || String(r.eid) === cbAgent; });
      b.innerHTML = '<div class="chips" style="margin-bottom:10px"><select id="cbAg" style="padding:7px 10px;border-radius:99px;border:1.5px solid var(--line);background:var(--card);color:var(--ink)"><option value="">All agents</option>' + Object.keys(agents).map(function (e) { return '<option value="' + esc(e) + '"' + (e === cbAgent ? ' selected' : '') + '>' + esc(agents[e]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="stat-row"><div class="stat"><b>' + vis.length + '</b><span>Pending</span></div><div class="stat"><b class="tag-r">' + vis.filter(function (r) { return r.due && r.due < now; }).length + '</b><span>Overdue</span></div></div>' +
        '<div class="list">' + (vis.map(function (r) {
          var over = r.due && r.due < now;
          return '<div class="item ' + (over ? 'bad' : 'warn') + '"><div class="top"><div><b>' + esc(r.name || 'Customer') + '</b> · <a href="tel:' + encodeURIComponent(String(r.customer || '').replace(/\s+/g, '')) + '">📞 ' + esc(r.customer || 'no number') + '</a><br><span class="sm mut">By ' + esc(r.agentName) + ' (' + esc(r.eid) + ') · TL ' + esc(r.tl || '') + '</span></div><div>' + (over ? '<span class="chip r">Overdue</span>' : '<span class="chip c">24 Hours</span>') + '</div></div>' +
            '<p>' + esc(r.issue) + '</p><p class="sm mut">Due ' + esc(String(r.due || '').replace('T', ' ')) + (r.notes ? ' · ' + esc(r.notes) : '') + '</p><div class="row" style="margin-top:8px"><button class="btn danger sm" data-cbdel="' + esc(r.id) + '">Done - Delete</button></div></div>';
        }).join('') || '<div class="empty card">No pending callback 🎉</div>') + '</div>' +
        '<p class="sm mut">⚠️ ' + (sup ? 'You see only the callback requests of your own agents. ' : '') + 'Callbacks contain full customer numbers. Use a private deployment for this portal.</p>';
    } catch (e) { b.innerHTML = F.errBox(e); }
  }

  /* =============== ROSTER REQUIREMENT (summary shared by admin + supervisors) =============== */
  // rows = roster requirement rows of one date.  "All agents": every supervisor with how many of their agents submitted.
  function rosterBySup(rows, date, forSupervisor) {
    var sub = {}; rows.forEach(function (r) { sub[r.eid] = r; });
    var me = isSup() ? G.norm(meName()) : '';
    var names = G.supNames().filter(function (n) { return G.teamOf(n).length; });
    if (roWho && names.some(function (n) { return G.norm(n) === G.norm(roWho); })) {
      var team = G.teamOf(roWho), yes = team.filter(function (a) { return sub[a.eid]; }), no = team.filter(function (a) { return !sub[a.eid]; });
      return '<div class="card" style="margin-bottom:10px"><div class="page-title"><button class="back" data-rowho="">← All supervisors</button><h3>' + esc(roWho) + (G.norm(roWho) === me ? ' <span class="chip g">Your team</span>' : '') + '</h3></div>' +
        G.stats([['Team', team.length], ['Submitted', '<span class="tag-g">' + yes.length + '</span>'], ['Not yet', '<span class="' + (no.length ? 'tag-r' : '') + '">' + no.length + '</span>']]) +
        '<div class="list">' + (yes.map(function (a) { var r = sub[a.eid]; return '<div class="item ok"><div class="top"><div><b>' + esc(a.name) + '</b> <span class="sm mut">' + esc(a.eid) + '</span></div><span class="chip g">' + esc(r.shift) + '</span></div>' + (r.by ? '<p class="sm mut">Entered by supervisor ' + esc(r.by) + '</p>' : '') + '</div>'; }).join('') || '<div class="empty">Nobody in this team has submitted for ' + G.dlong(date) + ' yet.</div>') + '</div>' +
        (no.length ? '<p class="sm" style="margin-top:8px"><b>Not submitted:</b> ' + no.map(function (a) { return '<span class="chip r" style="margin:2px">' + esc(a.name) + '</span>'; }).join('') + '</p>' : '') +
        (G.norm(roWho) === me ? '<p class="sm mut">You can change your own team in the “Own team” tab.</p>' : (forSupervisor ? '<p class="sm mut">Read only: only the supervisor of a team can change it.</p>' : '')) + '</div>';
    }
    return '<div class="card" style="margin-bottom:10px"><h3>All agents — by supervisor</h3><p class="sm mut">How many agents of each supervisor submitted their roster requirement for ' + G.dlong(date) + '. Tap a supervisor to see who.</p>' +
      G.table([['Supervisor'], ['Team', 'num'], ['Submitted', 'num'], ['Not yet', 'num']], names.map(function (n) {
        var t = G.teamOf(n), y = t.filter(function (a) { return sub[a.eid]; }).length;
        return '<tr class="clk" data-rowho="' + esc(n) + '"><td><b>' + esc(n) + '</b>' + (G.norm(n) === me ? ' <span class="chip g">You</span>' : '') + '</td><td class="num">' + t.length + '</td><td class="num"><b class="tag-g">' + y + '</b></td><td class="num ' + (t.length - y ? 'tag-r' : '') + '">' + (t.length - y) + '</td></tr>';
      })) + '</div>';
  }

  /* =============== REQUEST page for supervisors =============== */
  function requests() {
    if (!roDate) roDate = G.localDay(1);
    setTimeout(drawRq, 0);
    return '<div class="page-title"><h2>Request</h2><span class="chip p">' + esc(meName()) + '</span></div>' + F.storeBanner() +
      '<div class="tabs"><button class="' + (rqTab === 'ro' ? 'on' : '') + '" data-srt="ro">Roster Requirement</button><button class="' + (rqTab === 'adj' ? 'on' : '') + '" data-srt="adj">Adjustment Forms</button></div><div id="srqBox"></div>';
  }
  function drawRq() { var b = $('#srqBox'); if (!b) return; if (rqTab === 'ro') drawRo(b); else drawAdj(b); }
  async function drawRo(b) {
    redraw = function () { var x = $('#srqBox'); if (x) drawRo(x); };
    b.innerHTML = LOADING;
    try {
      var rows = await S.list('ro', { sup: true, filters: { forDate: roDate } }), sub = {}; rows.forEach(function (r) { sub[r.eid] = r; });
      var top = '<div class="chips" style="margin-bottom:10px"><button class="fchip ' + (roMode === 'own' ? 'on' : '') + '" data-romode="own">Own team</button><button class="fchip ' + (roMode === 'all' ? 'on' : '') + '" data-romode="all">All agents</button>' +
        '<label class="sm mut" style="margin-left:auto">Date <input type="date" id="roDateIn" value="' + esc(roDate) + '" style="padding:7px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)"></label></div>';
      if (roMode === 'all') { b.innerHTML = top + rosterBySup(rows, roDate, true); return; }
      var team = G.teamOf(meName()), n = team.filter(function (a) { return sub[a.eid]; }).length;
      b.innerHTML = top + '<div class="card"><h3>Own team — ' + esc(meName()) + '</h3><p class="sm mut">Roster requirement for <b>' + G.dlong(roDate) + '</b>. Agents can submit it themselves; you can also enter or change it for your own team. Admin and the other supervisors can see it.</p>' +
        '<p class="sm"><span class="chip c">' + n + ' of ' + team.length + ' submitted</span></p>' +
        G.table([['Agent'], ['Roster'], ['']], team.map(function (a) {
          var r = sub[a.eid];
          return '<tr><td><b>' + esc(a.name) + '</b><br><span class="sm mut">' + esc(a.eid) + (r && r.by ? ' · entered by you' : r ? ' · by agent' : '') + '</span></td><td><select data-roeid="' + esc(a.eid) + '" style="' + FIELD + ';padding:8px">' + F.opts(F.SHIFTS, r ? r.shift : '', 'Not submitted') + '</select></td><td><button class="btn primary sm" data-rosave="' + esc(a.eid) + '">Save</button></td></tr>';
        })) + '</div>';
    } catch (e) { b.innerHTML = F.errBox(e); }
  }
  async function drawAdj(b) {
    b.innerHTML = LOADING;
    try {
      var all = await S.list('adj', { sup: true }), days = [G.localDay(0), G.localDay(-1), G.localDay(-2)];
      var vis = all.filter(function (r) { return (!sAdjDay || r.date === sAdjDay) && (!sAdjAg || (r.agentName + ' ' + r.eid).toLowerCase().indexOf(sAdjAg.toLowerCase()) >= 0); }).sort(function (x, y) { return String(y.createdAt).localeCompare(String(x.createdAt)); });
      b.innerHTML = '<p class="sm mut">Adjustment forms addressed to you or submitted by your team.</p><div class="chips" style="margin-bottom:10px"><button class="fchip ' + (!sAdjDay ? 'on' : '') + '" data-sadjd="">All</button>' + days.map(function (d, i) { return '<button class="fchip ' + (sAdjDay === d ? 'on' : '') + '" data-sadjd="' + d + '">' + ['Today', 'Today-1', 'Today-2'][i] + '</button>'; }).join('') + '</div>' +
        '<input id="sAdjAg" placeholder="Search agent name / EID" value="' + esc(sAdjAg) + '" style="' + FIELD + ';width:100%;margin-bottom:10px">' +
        G.table([['When'], ['Agent'], ['Type'], ['Shift'], ['Punch/Login/Logout'], ['Adjust']], vis.map(function (r) { return '<tr><td class="nowrap">' + esc(r.dateLabel) + '<br><span class="sm mut">' + G.dshort(r.date) + '</span></td><td><b>' + esc(r.agentName) + '</b><br><span class="sm mut">' + esc(r.eid) + '</span></td><td>' + esc(r.adjType) + '</td><td>' + esc(r.shift) + '</td><td class="sm">In ' + esc(r.punchIn || '–') + ' / ' + esc(r.loginTime || '–') + '<br>Out ' + esc(r.punchOut || '–') + ' / ' + esc(r.logoutTime || '–') + '</td><td class="nowrap">' + esc(r.fromTime) + '→' + esc(r.toTime) + '<br><b>' + esc(r.minutes) + ' min</b></td></tr>'; }));
      var ia = $('#sAdjAg'); if (ia) ia.oninput = function () { sAdjAg = this.value; clearTimeout(ia._t); ia._t = setTimeout(function () { drawAdj($('#srqBox')); }, 400); };
    } catch (e) { b.innerHTML = F.errBox(e); }
  }

  /* =============== events =============== */
  document.addEventListener('click', async function (e) {
    var t = e.target, el;
    if (!G.user) return;
    if ((el = t.closest('[data-hub]'))) { hubTab = el.dataset.hub; scWho = ''; G.renderView(); return; }
    if ((el = t.closest('[data-scwho]'))) { scWho = el.dataset.scwho; drawScDash($('#hubBox')); return; }
    if ((el = t.closest('[data-scdel]'))) {
      if (!confirm('Delete this supervisor call record?')) return;
      try { await S.del('sc', el.dataset.scdel); toast('Deleted', 'ok'); drawScDash($('#hubBox')); } catch (er) { toast(er.message, 'err'); } return;
    }
    if ((el = t.closest('[data-cbdel]'))) {
      if (!confirm('Mark as done and delete this callback?')) return;
      try { await S.del('cb', el.dataset.cbdel); toast('Deleted', 'ok'); drawCb($('#hubBox')); } catch (er) { toast(er.message, 'err'); } return;
    }
    if ((el = t.closest('[data-srt]'))) { rqTab = el.dataset.srt; roWho = ''; G.renderView(); return; }
    if ((el = t.closest('[data-romode]'))) { roMode = el.dataset.romode; roWho = ''; drawRo($('#srqBox')); return; }
    if ((el = t.closest('[data-rowho]'))) { roWho = el.dataset.rowho; if (redraw) redraw(); return; }
    if ((el = t.closest('[data-sadjd]'))) { sAdjDay = el.dataset.sadjd; drawAdj($('#srqBox')); return; }
    if ((el = t.closest('[data-rosave]'))) {
      var eid = el.dataset.rosave, a = G.byEid[eid], sel = document.querySelector('[data-roeid="' + eid + '"]');
      if (!a || !sel.value) { toast('Choose a roster first', 'err'); return; }
      if (G.norm(a.tl) !== G.norm(meName())) { toast('You can change only your own team', 'err'); return; }
      el.disabled = true;
      try { var r = await S.add('ro', { eid: a.eid, agentName: a.name, tl: a.tl, process: a.process, forDate: roDate, shift: sel.value }); toast((r.updated ? 'Updated ' : 'Saved ') + a.name, 'ok'); drawRo($('#srqBox')); }
      catch (er) { toast(er.message, 'err'); el.disabled = false; } return;
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!G.user) return;
    if (t.id === 'scMonthIn') { scMonth = t.value || curMonth(); drawScDash($('#hubBox')); }
    if (t.id === 'cbAg') { cbAgent = t.value; drawCb($('#hubBox')); }
    if (t.id === 'roDateIn') { roDate = t.value || G.localDay(1); drawRo($('#srqBox')); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'scEid') lookupEid(); });
  document.addEventListener('submit', async function (e) {
    var f = e.target; if (f.id !== 'scForm' || !G.user) return;
    e.preventDefault();
    if (!F.validate(f, ['scNum', 'scEid', 'scDur', 'scDet'])) return;
    var sec = parseDur($('#scDur').value); if (!sec || sec <= 0) { toast('Call Duration: write it like 3:25 (minutes:seconds)', 'err'); return; }
    var eid = $('#scEid').value.replace(/\s+/g, ''); if (!/^\d+$/.test(eid)) { toast('Employee ID: digits only', 'err'); return; }
    var a = G.byEid[eid];
    if (!a && !confirm('This Employee ID is not in the ' + G.monthLabel(G.month) + ' data, so the TL name is empty. Save anyway?')) return;
    var b = f.querySelector('button[type=submit]'); b.disabled = true;
    try {
      await S.add('sc', { number: $('#scNum').value.trim(), eid: eid, agentName: a ? a.name : '', tl: a ? a.tl : '', duration: $('#scDur').value.trim(), durationSec: sec, details: $('#scDet').value.trim(), callAt: F.nowLocal(0) });
      toast('Supervisor call saved ✔', 'ok'); f.reset(); $('#scAuto').innerHTML = '';
    } catch (er) { toast(er.message, 'err'); }
    b.disabled = false;
  });

  // admin Requests page + supervisor pages share this
  var adminRequests = G.pages.requests;
  G.pages.requests = function (arg) { return isSup() ? requests() : adminRequests(arg); };
  G.sup = { callHub: callHub, rosterBySup: rosterBySup, setRedraw: function (fn) { redraw = fn; }, fmtDur: fmtDur };
})();
