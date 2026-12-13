/* forms.js - Callback Input, Observation, Requirement (roster + adjustment), Requests, backend setup. */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, esc = G.esc, $ = G.$, $$ = G.$$, toast = G.toast;
  var SHIFTS = ['07:00-16:00', '08:00-17:00', '09:00-17:00', '12:00-21:00', '14:00-23:00', '15:00-23:00', '16:00-23:00', '17:00-23:00', '18:00-00:00', 'Night (21:00-07:00)', 'DayOff'];
  var SUPERVISORS = ['Md Ariful Islam Niloy', 'Mohammad Imam Hossain', 'Nusrat Jahan Tamanna', 'Sattazit Gosh', 'Shajjadul Rhythm', 'Fahad Hridoy', 'Sanjida Islam Tinny', 'Antar Das'];
  var ADJ_TYPES = ['Only Login Adjustment', 'Only Logout Adjustment', 'Only Lag Adjustment', 'Login Adherence + Lag Adjustment', 'Logout Adjustment + Lag Adjustment'];
  var OBS = ['CE Observation', 'Empathy Fail Call Observation', 'Invalid Complaint Observation', 'DKB Absent Observation'];

  function opts(list, sel, ph) { return (ph ? '<option value="">' + esc(ph) + '</option>' : '') + list.map(function (x) { return '<option' + (x === sel ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join(''); }
  function fld(label, inner, req, id) { return '<label data-f="' + (id || '') + '">' + esc(label) + (req ? ' <span class="req">*</span>' : '') + inner + '</label>'; }
  function storeBanner() {
    if (S.connected()) return '';
    return '<div class="banner info sm">💾 Saved on <b>this device only</b> — the shared Google Sheet is not connected yet.' + (G.user.role === 'admin' ? ' <button class="btn sm" data-act="setup">Connect</button>' : ' Ask your admin to connect it.') + '</div>';
  }
  function ensureKey() {
    return new Promise(function (res) {
      if (!S.connected() || S.adminKey()) return res(true);
      G.modal('<h3>Admin key</h3><p class="sm mut">Type the ADMIN_KEY you saved in the Google Script (Project settings → Script properties). It is kept only until you log out.</p><form class="f" id="akForm"><input id="akIn" type="password" placeholder="ADMIN_KEY" autocomplete="off"><div class="row"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="akNo">Cancel</button></div></form>');
      $('#akForm').onsubmit = function (e) { e.preventDefault(); var v = $('#akIn').value.trim(); if (!v) return; S.setAdminKey(v); G.closeModal(); res(true); };
      $('#akNo').onclick = function () { G.closeModal(); res(false); };
      setTimeout(function () { var i = $('#akIn'); if (i) i.focus(); }, 50);
    });
  }
  function errBox(e) { return '<div class="banner bad">' + esc(e.message || e) + (/Wrong admin key|Admin key/.test(e.message || '') ? ' <button class="btn sm" data-act="rekey">Enter key again</button>' : '') + '</div>'; }
  function nowLocal(plusH) { var d = new Date(Date.now() + (plusH || 0) * 3600e3); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function validate(root, ids) {
    var bad = 0; ids.forEach(function (id) { var el = $('#' + id, root), wrap = el && el.closest('label'); var empty = !el || !String(el.value).trim(); if (wrap) wrap.classList.toggle('bad', empty); if (empty) bad++; });
    if (bad) toast('Please fill the highlighted fields', 'err'); return !bad;
  }
  function stampAgent(a) { return { eid: a.eid, agentName: a.name, tl: a.tl }; }

  /* =============== CALLBACK =============== */
  var cbType = '24h', cbFilter = 'all', cbAgent = '';
  G.pages.callback = function () {
    var admin = G.user.role === 'admin';
    var h = '<div class="page-title"><h2>Pending Callback Input</h2></div>' + storeBanner();
    if (admin) { setTimeout(loadCbList, 0); return h + '<div id="cbAdmin"><div class="empty">Loading…</div></div>'; }
    var a = G.cur();
    return h + '<div class="card"><div class="chips" id="cbChips" style="margin-bottom:12px"><button class="fchip ' + (cbType === '24h' ? 'on' : '') + '" data-cbt="24h">24 Hours Callback</button><button class="fchip ' + (cbType === 'supervisor' ? 'on' : '') + '" data-cbt="supervisor">Supervisor Callback</button></div>' +
      '<form class="f" id="cbForm" novalidate>' +
      fld('Customer number', '<input id="cbNum" inputmode="tel" placeholder="01XXXXXXXXX">') + fld('Customer name', '<input id="cbName" placeholder="Name">') +
      fld('Issue', '<textarea id="cbIssue" placeholder="What does the customer need?"></textarea>', true) +
      fld('Due date & time', '<input id="cbDue" type="datetime-local" value="' + nowLocal(24) + '">') +
      '<div id="cbSup" ' + (cbType === 'supervisor' ? '' : 'hidden') + '>' + fld('Supervisor name', '<select id="cbSupSel">' + opts(SUPERVISORS, '', 'Choose supervisor') + '</select>', true) + '</div>' +
      fld('Notes', '<textarea id="cbNotes" placeholder="Optional"></textarea>') +
      '<button class="btn primary big" type="submit">Submit callback</button></form><p class="sm mut">You can submit new callbacks here. The list is only visible to admins.</p></div>';
  };
  async function loadCbList() {
    var box = $('#cbAdmin'); if (!box) return;
    if (!(await ensureKey())) { box.innerHTML = '<div class="banner">Admin key needed to see callbacks.</div>'; return; }
    try {
      var rows = await S.list('cb', { admin: true });
      rows.sort(function (a, b) { return String(a.due || '').localeCompare(String(b.due || '')); });
      var now = nowLocal(0), agents = {}; rows.forEach(function (r) { agents[r.eid] = r.agentName; });
      var vis = rows.filter(function (r) { return (cbFilter === 'all' || (cbFilter === '24h' && r.cbType === '24h') || (cbFilter === 'supervisor' && r.cbType === 'supervisor')) && (!cbAgent || String(r.eid) === cbAgent); });
      box.innerHTML = '<div class="chips" style="margin-bottom:10px">' + [['all', 'All'], ['24h', '24 Hours'], ['supervisor', 'Supervisor']].map(function (f) { return '<button class="fchip ' + (cbFilter === f[0] ? 'on' : '') + '" data-cbf="' + f[0] + '">' + f[1] + '</button>'; }).join('') +
        '<select id="cbAg" style="padding:7px 10px;border-radius:99px;border:1.5px solid var(--line);background:var(--card);color:var(--ink)"><option value="">All agents</option>' + Object.keys(agents).map(function (e) { return '<option value="' + e + '"' + (e === cbAgent ? ' selected' : '') + '>' + esc(agents[e]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="stat-row"><div class="stat"><b>' + vis.length + '</b><span>Pending</span></div><div class="stat"><b class="tag-r">' + vis.filter(function (r) { return r.due && r.due < now; }).length + '</b><span>Overdue</span></div></div>' +
        '<div class="list">' + (vis.map(function (r) {
          var over = r.due && r.due < now;
          return '<div class="item ' + (over ? 'bad' : 'warn') + '"><div class="top"><div><b>' + esc(r.name || 'Customer') + '</b> · <a href="tel:' + esc(r.customer) + '">📞 ' + esc(r.customer || 'no number') + '</a><br><span class="sm mut">By ' + esc(r.agentName) + ' (' + esc(r.eid) + ') · TL ' + esc(r.tl || '') + '</span></div><div><span class="chip ' + (r.cbType === 'supervisor' ? 'p' : 'c') + '">' + (r.cbType === 'supervisor' ? 'Supervisor' : '24 Hours') + '</span> ' + (over ? '<span class="chip r">Overdue</span>' : '') + '</div></div>' +
            '<p>' + esc(r.issue) + '</p><p class="sm mut">Due ' + esc(String(r.due || '').replace('T', ' ')) + (r.supervisor ? ' · Supervisor: ' + esc(r.supervisor) : '') + (r.notes ? ' · ' + esc(r.notes) : '') + '</p><div class="row" style="margin-top:8px"><button class="btn danger sm" data-cbdel="' + esc(r.id) + '">Done - Delete</button></div></div>';
        }).join('') || '<div class="empty card">No pending callback 🎉</div>') + '</div><p class="sm mut">⚠️ Callbacks contain full customer numbers. Use a private deployment for this portal.</p>';
    } catch (e) { box.innerHTML = errBox(e); }
  }

  /* =============== OBSERVATION =============== */
  var obOption = OBS[0], obDrill = '';
  function itemsFor(a, option) {
    if (option === OBS[0]) return a.q.calls.filter(function (c) { return c.ce; }).map(function (c) { return { key: c.id, title: 'CE call ' + c.no + ' · ' + G.dshort(c.d), body: (c.ci || []).join(' | ') || c.cm || '' }; });
    if (option === OBS[1]) return a.q.calls.filter(function (c) { return c.ef > 0; }).map(function (c) { return { key: c.id, title: 'Call ' + c.no + ' · ' + G.dshort(c.d), body: (c.fp || []).filter(function (f) { return /^1\./.test(f[0]); }).map(function (f) { return f[0] + (f[1] ? ' — ' + f[1] : ''); }).join(' | ') }; });
    if (option === OBS[2]) return a.es.inv.map(function (t) { return { key: t.t, title: 'Ticket ' + t.t + ' · ' + t.d, body: t.c + ' › ' + t.s + (t.cm ? ' — ' + t.cm : '') }; });
    return a.dk.filter(function (x) { return x[1] === 'A'; }).map(function (x) { return { key: x[0], title: 'Absent on ' + G.dlong(x[0]), body: 'DKB absent' }; });
  }
  G.pages.observe = function () {
    var admin = G.user.role === 'admin', a = G.cur();
    var h = '<div class="page-title"><h2>Agent Observation</h2></div>' + storeBanner() +
      '<div class="chips" style="margin-bottom:12px">' + OBS.map(function (o) { return '<button class="fchip ' + (o === obOption ? 'on' : '') + '" data-obo="' + esc(o) + '">' + esc(o.replace(' Observation', '')) + '</button>'; }).join('') + '</div>';
    if (admin) { setTimeout(loadObAdmin, 0); return h + '<div id="obBox"><div class="empty">Loading…</div></div>'; }
    setTimeout(function () { loadObAgent(a); }, 0);
    return h + '<div id="obBox"><div class="empty">Loading…</div></div>';
  };
  async function loadObAgent(a) {
    var box = $('#obBox'); if (!box) return;
    var items = itemsFor(a, obOption), month = G.db.month, mine = {};
    try { (await S.list('ob', { eid: a.eid, filters: { month: month } })).forEach(function (r) { if (r.option === obOption) mine[r.itemKey] = r; }); } catch (e) { box.innerHTML = errBox(e); return; }
    box.innerHTML = '<p class="sm mut">Only your own ' + esc(obOption.toLowerCase().replace(' observation', '')) + ' items for ' + esc(G.monthLabel(month)) + ' are listed. Write what you learned and press Submit. You can edit and submit again.</p><div class="list">' +
      (items.map(function (it, i) {
        var r = mine[it.key];
        return '<div class="item ' + (r ? 'ok' : 'warn') + '" data-ikey="' + esc(it.key) + '"><div class="top"><b>' + esc(it.title) + '</b><span class="chip ' + (r ? 'g' : 'y') + '">' + (r ? 'Submitted' : 'Pending') + '</span></div><p class="sm">' + esc(it.body) + '</p>' +
          '<div class="f" style="margin-top:8px"><textarea data-ob="' + i + '" placeholder="Your observation / what you will improve">' + esc(r ? r.observation : '') + '</textarea><button class="btn primary sm" data-obsub="' + i + '">Submit</button></div></div>';
      }).join('') || '<div class="empty card">Nothing to observe here for this month 🎉</div>') + '</div>';
    box._items = items;
  }
  async function loadObAdmin() {
    var box = $('#obBox'); if (!box) return;
    if (!(await ensureKey())) { box.innerHTML = '<div class="banner">Admin key needed.</div>'; return; }
    try {
      var month = G.db.month, rows = await S.list('ob', { admin: true, filters: { month: month } });
      var done = {}; rows.forEach(function (r) { if (r.option === obOption) done[r.eid + '|' + r.itemKey] = r; });
      var cov = G.agentsFor(G.proc).map(function (a) { var its = itemsFor(a, obOption); return { a: a, items: its, obs: its.filter(function (i) { return done[a.eid + '|' + i.key]; }).length }; }).filter(function (c) { return c.items.length; });
      var tot = cov.reduce(function (s, c) { return s + c.items.length; }, 0), ob = cov.reduce(function (s, c) { return s + c.obs; }, 0);
      var h = '<div class="stat-row"><div class="stat"><b>' + tot + '</b><span>Items</span></div><div class="stat"><b class="tag-g">' + ob + '</b><span>Observed</span></div><div class="stat"><b class="tag-r">' + (tot - ob) + '</b><span>Pending</span></div></div>';
      if (obDrill && G.byEid[obDrill]) {
        var d = G.byEid[obDrill];
        h += '<div class="page-title"><button class="back" data-obdrill="">← Coverage</button><h3>' + esc(d.name) + ' <span class="mut sm">' + d.eid + '</span></h3></div><div class="list">' + (itemsFor(d, obOption).map(function (it) { var r = done[d.eid + '|' + it.key]; return '<div class="item ' + (r ? 'ok' : 'warn') + '"><div class="top"><b>' + esc(it.title) + '</b><span class="chip ' + (r ? 'g' : 'y') + '">' + (r ? 'Observed' : 'Pending') + '</span></div><p class="sm">' + esc(it.body) + '</p>' + (r ? '<p><b>Observation:</b> ' + esc(r.observation) + '</p>' : '') + '</div>'; }).join('') || '<div class="empty card">No items</div>') + '</div>';
      } else {
        h += G.table([['Agent'], ['Items', 'num'], ['Observed', 'num'], ['Pending', 'num']], cov.sort(function (x, y) { return (y.items.length - y.obs) - (x.items.length - x.obs); }).map(function (c) { return '<tr class="clk" data-obdrill="' + c.a.eid + '"><td><b>' + esc(c.a.name) + '</b><br><span class="sm mut">' + c.a.eid + ' · ' + esc(c.a.tl) + '</span></td><td class="num">' + c.items.length + '</td><td class="num tag-g">' + c.obs + '</td><td class="num ' + (c.items.length - c.obs ? 'tag-r' : '') + '">' + (c.items.length - c.obs) + '</td></tr>'; }));
      }
      box.innerHTML = h;
    } catch (e) { box.innerHTML = errBox(e); }
  }

  /* =============== REQUIREMENT (agents) =============== */
  var reqTile = '';
  G.pages.require = function () {
    var h = '<div class="page-title"><h2>Requirement</h2></div>' + storeBanner() + '<div class="tiles">' +
      '<button class="tile ' + (reqTile === 'ro' ? 'on' : '') + '" data-tile="ro"><h3>Next Day Roster Requirement</h3><span class="mut sm">আগামীকালের রোস্টার রিকোয়ারমেন্ট</span></button>' +
      '<button class="tile b2 ' + (reqTile === 'adj' ? 'on' : '') + '" data-tile="adj"><h3>Lag &amp; Adherence Adjustment</h3><span class="mut sm">Login / logout / lag adjustment form</span></button></div><div class="sp"></div><div id="reqBox"></div>';
    setTimeout(function () { if (reqTile) drawTile(); }, 0);
    return h;
  };
  function drawTile() { var b = $('#reqBox'); if (!b) return; if (reqTile === 'ro') drawRoster(b); else if (reqTile === 'adj') drawAdj(b); }
  function drawRoster(b) {
    var a = G.cur(), tmr = G.localDay(1);
    b.innerHTML = '<div class="card"><h2 style="color:var(--p6)">আগামীকালের রোস্টার রিকোয়ারমেন্ট</h2><p class="mut">তোমার আগামীকাল রোস্টার রিকোয়ারমেন্ট সাবমিট করো</p><p class="sm"><span class="chip c">Date: ' + G.dlong(tmr) + '</span></p>' +
      '<form class="f" id="roForm" novalidate>' + fld('Roster', '<select id="roShift">' + opts(SHIFTS, '', 'Choose your shift') + '</select>', true) + '<button class="btn primary big" type="submit">Submit</button></form></div><div class="sp"></div><div class="card"><h3>Recent history</h3><div id="roHist" class="list"><div class="empty">Loading…</div></div></div>';
    loadRoHist(a, tmr);
  }
  async function loadRoHist(a, tmr) {
    var box = $('#roHist'); if (!box) return;
    try {
      var rows = (await S.list('ro', { eid: a.eid })).sort(function (x, y) { return String(y.forDate).localeCompare(String(x.forDate)); }).slice(0, 7);
      var cur = rows.filter(function (r) { return r.forDate === tmr; })[0]; if (cur && $('#roShift')) $('#roShift').value = cur.shift;
      box.innerHTML = rows.map(function (r) { return '<div class="item ok"><div class="top"><b>' + G.dlong(r.forDate) + '</b><span class="chip g">' + esc(r.shift) + '</span></div></div>'; }).join('') || '<div class="empty">No submission yet</div>';
    } catch (e) { box.innerHTML = errBox(e); }
  }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function drawAdj(b) {
    var a = G.cur(), days = [0, -1, -2].map(function (o) { return { v: G.localDay(o), l: ['Today', 'Today-1', 'Today-2'][-o] }; });
    b.innerHTML = '<div class="card"><h2 style="color:var(--p6)">Lag &amp; Adherence Adjustment</h2><form class="f" id="adjForm" novalidate>' +
      fld('Date', '<select id="adDate">' + days.map(function (d) { return '<option value="' + d.v + '" data-l="' + d.l + '">' + d.l + ' (' + G.dshort(d.v) + ')</option>'; }).join('') + '</select>', true) +
      '<div class="f2">' + fld('Employee ID', '<input id="adEid" readonly value="' + esc(a.eid) + '">') + fld('Name', '<input id="adName" readonly value="' + esc(a.name) + '">') + '</div>' +
      fld('Which shift you did', '<select id="adShift">' + opts(SHIFTS, '', 'Choose shift') + '</select>', true) +
      fld('What kind of Adjustment you Needed', '<select id="adType">' + opts(ADJ_TYPES, '', 'Choose type') + '</select>', true) +
      '<div class="f2">' + fld('Your Punch In Time', '<input id="adPunchIn" type="time">', false, 'in') + fld('Your Login Time', '<input id="adLogin" type="time">', false, 'in') + fld('Your Punch Out Time', '<input id="adPunchOut" type="time">', false, 'out') + fld('Your Logout Time', '<input id="adLogout" type="time">', false, 'out') + '</div>' +
      '<div class="f2">' + fld('কোন টাইম থেকে (From time)', '<input id="adFrom" type="time">', true) + fld('কোন টাইম পর্যন্ত (End time)', '<input id="adTo" type="time">', true) + '</div>' +
      fld('কতটুকু এডজাস্টমেন্ট লাগবে / How much adjustment needed (minutes)', '<input id="adMin" type="number" min="0" inputmode="numeric" placeholder="auto from the two times">', true) +
      '<p class="hint" style="margin:-6px 0 0;font-size:12px" class="mut">কোন টাইম থেকে কোন টাইম পর্যন্ত এডজাস্টমেন্ট লাগবে / From which time to which time adjustment needed</p>' +
      fld('Floor Supervisor Name', '<select id="adSup">' + opts(SUPERVISORS, '', 'Choose supervisor') + '</select>', true) +
      '<button class="btn primary big" type="submit">Submit adjustment</button></form></div><div class="sp"></div><div class="card"><h3>My recent submissions</h3><div id="adHist" class="list"><div class="empty">Loading…</div></div></div>';
    prefillAdj(); markAdjReq(); loadAdjHist(a);
  }
  function adjNeeds() { var t = ($('#adType') || {}).value || ''; return { login: /Login/.test(t), logout: /Logout/.test(t) }; }
  function markAdjReq() {
    var n = adjNeeds(); [['adPunchIn', n.login], ['adLogin', n.login], ['adPunchOut', n.logout], ['adLogout', n.logout]].forEach(function (x) {
      var l = $('#' + x[0]).closest('label'), lab = l.firstChild; l.classList.remove('bad');
      var base = lab.textContent.replace(' *', ''); lab.textContent = base + (x[1] ? ' *' : '');
    });
  }
  function prefillAdj() {
    var a = G.cur(), d = $('#adDate').value, rec = a.at.filter(function (r) { return r.d === d; })[0];
    function tm(s) { var x = /(\d\d:\d\d)/.exec(s || ''); return x ? x[1] : ''; }
    if (rec) {
      var m = /^(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(rec.ro || ''); if (m) { var v = m[1] + ':' + m[2] + '-' + m[3] + ':' + m[4]; var sel = $('#adShift'); if (!Array.prototype.some.call(sel.options, function (o) { return o.value === v; })) sel.insertAdjacentHTML('beforeend', '<option>' + v + '</option>'); sel.value = v; }
      $('#adLogin').value = tm(rec.li); $('#adLogout').value = tm(rec.lo);
    }
  }
  function calcMin() { var f = toMin($('#adFrom').value), t = toMin($('#adTo').value); if (f != null && t != null) $('#adMin').value = ((t - f) + 1440) % 1440; }
  async function loadAdjHist(a) {
    var box = $('#adHist'); if (!box) return;
    try {
      var rows = (await S.list('adj', { eid: a.eid })).sort(function (x, y) { return String(y.createdAt).localeCompare(String(x.createdAt)); }).slice(0, 8);
      box.innerHTML = rows.map(function (r) { return '<div class="item"><div class="top"><b>' + esc(r.dateLabel) + ' · ' + G.dshort(r.date) + '</b><span class="chip p">' + esc(r.adjType) + '</span></div><p class="sm">' + esc(r.fromTime) + ' → ' + esc(r.toTime) + ' (' + esc(r.minutes) + ' min) · Supervisor ' + esc(r.supervisor) + '</p></div>'; }).join('') || '<div class="empty">No submission yet</div>';
    } catch (e) { box.innerHTML = errBox(e); }
  }

  /* reminder on My Performance until tomorrow's roster is submitted (no popup) */
  G.rosterReminder = function (a) { return '<div id="roBanner" data-eid="' + a.eid + '"></div>'; };
  var prevAfter = G.after;
  G.after = function (v) {
    if (prevAfter) prevAfter(v);
    var rb = $('#roBanner', v); if (!rb) return;
    S.list('ro', { eid: rb.dataset.eid, filters: { forDate: G.localDay(1) } }).then(function (rows) {
      if (!rows.length && $('#roBanner')) $('#roBanner').innerHTML = '<div class="banner">⏰ আগামীকালের রোস্টার রিকোয়ারমেন্ট এখনো সাবমিট করা হয়নি। <button class="btn sm primary" data-go="#/require" data-tile-go="ro">Submit now</button></div>';
    }).catch(function () {});
  };

  /* =============== REQUESTS (admin) =============== */
  var rqTab = 'ro', rqDate = '', adjDay = '', adjSup = '', adjAg = '';
  G.pages.requests = function () {
    if (!rqDate) rqDate = G.localDay(1);
    var h = '<div class="page-title"><h2>Requests</h2></div>' + storeBanner() + '<div class="tabs"><button class="' + (rqTab === 'ro' ? 'on' : '') + '" data-rqt="ro">Roster Requirements</button><button class="' + (rqTab === 'adj' ? 'on' : '') + '" data-rqt="adj">Adjustment Forms</button></div><div id="rqBox"><div class="empty">Loading…</div></div>';
    setTimeout(loadRequests, 0); return h;
  };
  async function loadRequests() {
    var box = $('#rqBox'); if (!box) return;
    if (!(await ensureKey())) { box.innerHTML = '<div class="banner">Admin key needed.</div>'; return; }
    try {
      if (rqTab === 'ro') {
        var rows = await S.list('ro', { admin: true, filters: { forDate: rqDate } }), L = G.agentsFor(G.proc), by = {};
        var inScope = {}; L.forEach(function (a) { inScope[a.eid] = a; });
        rows = rows.filter(function (r) { return inScope[r.eid]; }); rows.forEach(function (r) { (by[r.shift] = by[r.shift] || []).push(r); });
        var sub = {}; rows.forEach(function (r) { sub[r.eid] = 1; });
        var miss = L.filter(function (a) { return !sub[a.eid]; });
        box.innerHTML = '<div class="row" style="margin-bottom:10px"><label class="sm mut">Date <input type="date" id="rqDate" value="' + rqDate + '" style="padding:8px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)"></label><span class="chip c">' + rows.length + ' submitted</span><span class="chip r">' + miss.length + ' not submitted</span></div>' +
          '<div class="grid">' + SHIFTS.map(function (s) { return '<div class="mcard" style="cursor:default"><span class="lb">' + esc(s) + '</span><span class="vl">' + (by[s] || []).length + '</span></div>'; }).join('') + '</div><div class="sp"></div>' +
          SHIFTS.filter(function (s) { return by[s]; }).map(function (s) { return '<div class="card" style="margin-bottom:10px"><h3>' + esc(s) + ' <span class="chip p">' + by[s].length + '</span></h3>' + by[s].map(function (r) { return '<span class="chip" style="margin:2px">' + esc(r.agentName) + ' · ' + esc(r.eid) + '</span>'; }).join('') + '</div>'; }).join('') +
          '<div class="card"><h3>Not submitted yet (' + miss.length + ')</h3>' + (miss.map(function (a) { return '<span class="chip r" style="margin:2px">' + esc(a.name) + ' · ' + a.eid + '</span>'; }).join('') || 'Everyone has submitted 🎉') + '</div>';
      } else {
        var all = await S.list('adj', { admin: true }), days = [G.localDay(0), G.localDay(-1), G.localDay(-2)];
        var vis = all.filter(function (r) { return (!adjDay || r.date === adjDay) && (!adjSup || r.supervisor === adjSup) && (!adjAg || (r.agentName + ' ' + r.eid).toLowerCase().indexOf(adjAg.toLowerCase()) >= 0); }).sort(function (x, y) { return String(y.createdAt).localeCompare(String(x.createdAt)); });
        box.innerHTML = '<div class="chips" style="margin-bottom:10px"><button class="fchip ' + (!adjDay ? 'on' : '') + '" data-adjd="">All</button>' + days.map(function (d, i) { return '<button class="fchip ' + (adjDay === d ? 'on' : '') + '" data-adjd="' + d + '">' + ['Today', 'Today-1', 'Today-2'][i] + '</button>'; }).join('') + '</div>' +
          '<div class="f2" style="margin-bottom:10px"><select id="adjSup" style="padding:10px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)">' + opts(SUPERVISORS, adjSup, 'All supervisors') + '</select><input id="adjAg" placeholder="Search agent name / EID" value="' + esc(adjAg) + '" style="padding:10px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink)"></div>' +
          G.table([['When'], ['Agent'], ['Type'], ['Shift'], ['Punch/Login/Logout'], ['Adjust'], ['Supervisor']], vis.map(function (r) { return '<tr><td class="nowrap">' + esc(r.dateLabel) + '<br><span class="sm mut">' + G.dshort(r.date) + '</span></td><td><b>' + esc(r.agentName) + '</b><br><span class="sm mut">' + esc(r.eid) + '</span></td><td>' + esc(r.adjType) + '</td><td>' + esc(r.shift) + '</td><td class="sm">In ' + esc(r.punchIn || '–') + ' / ' + esc(r.loginTime || '–') + '<br>Out ' + esc(r.punchOut || '–') + ' / ' + esc(r.logoutTime || '–') + '</td><td class="nowrap">' + esc(r.fromTime) + '→' + esc(r.toTime) + '<br><b>' + esc(r.minutes) + ' min</b></td><td>' + esc(r.supervisor) + '</td></tr>'; }));
        var ia = $('#adjAg'); if (ia) ia.oninput = function () { adjAg = this.value; clearTimeout(ia._t); ia._t = setTimeout(loadRequests, 400); };
      }
    } catch (e) { box.innerHTML = errBox(e); }
  }

  /* =============== SETUP (admin) =============== */
  function openSetup() {
    G.modal('<h3>Shared storage (Google Sheet) <button class="btn sm" id="suClose">Close</button></h3><p class="sm mut">Paste the Web app link of your Google Script (it ends with <b>/exec</b>). Leave it empty to keep saving on this device only.</p>' +
      '<div class="f"><label>Web app link<input id="suUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(S.url()) + '"></label><div class="row"><button class="btn primary" id="suSave">Save</button><button class="btn" id="suTest">Test connection</button></div><div id="suOut"></div>' +
      '<label>Admin key (for this session)<input id="suKey" type="password" placeholder="ADMIN_KEY" autocomplete="off"></label><button class="btn" id="suKeySave">Save key</button></div>');
    $('#suClose').onclick = G.closeModal;
    $('#suSave').onclick = function () { S.setUrl($('#suUrl').value); toast('Saved', 'ok'); };
    $('#suKeySave').onclick = function () { S.setAdminKey($('#suKey').value.trim()); toast('Admin key kept until logout', 'ok'); };
    $('#suTest').onclick = async function () {
      S.setUrl($('#suUrl').value); var o = $('#suOut'); o.innerHTML = '<div class="banner info sm">Testing…</div>';
      try { var j = await S.health(); o.innerHTML = '<div class="banner info sm">✅ Connected. ' + esc(j.service || '') + ' v' + esc(j.version || '') + (j.adminKeySet === false ? ' — <b>ADMIN_KEY is not set yet</b> in Script properties.' : '') + '</div>'; }
      catch (e) { o.innerHTML = '<div class="banner bad sm">' + esc(e.message) + '</div>'; }
    };
  }
  G.openSetup = openSetup;

  /* =============== one delegated handler for all form actions =============== */
  document.addEventListener('click', async function (e) {
    var t = e.target, el;
    if ((el = t.closest('[data-cbt]'))) { cbType = el.dataset.cbt; G.renderView(); return; }
    if ((el = t.closest('[data-cbf]'))) { cbFilter = el.dataset.cbf; loadCbList(); return; }
    if ((el = t.closest('[data-cbdel]'))) {
      if (!confirm('Mark as done and delete this callback?')) return;
      try { await S.del('cb', el.dataset.cbdel); toast('Deleted', 'ok'); loadCbList(); } catch (er) { toast(er.message, 'err'); } return;
    }
    if ((el = t.closest('[data-obo]'))) { obOption = el.dataset.obo; obDrill = ''; G.renderView(); return; }
    if ((el = t.closest('[data-obdrill]'))) { obDrill = el.dataset.obdrill; loadObAdmin(); return; }
    if ((el = t.closest('[data-obsub]'))) {
      var box = $('#obBox'), it = box._items[+el.dataset.obsub], ta = $('[data-ob="' + el.dataset.obsub + '"]'), a = G.cur();
      if (!ta.value.trim()) { ta.closest('.f').classList.add('bad'); toast('Write your observation first', 'err'); return; }
      el.disabled = true;
      try { var r = await S.add('ob', { eid: a.eid, agentName: a.name, option: obOption, itemKey: it.key, itemSummary: it.title, month: G.db.month, observation: ta.value.trim() }); toast(r.updated ? 'Observation updated' : 'Observation submitted', 'ok'); loadObAgent(a); }
      catch (er) { toast(er.message, 'err'); el.disabled = false; } return;
    }
    if ((el = t.closest('[data-tile]'))) { reqTile = el.dataset.tile; G.renderView(); return; }
    if ((el = t.closest('[data-tile-go]'))) { reqTile = el.dataset.tileGo; return; }
    if ((el = t.closest('[data-rqt]'))) { rqTab = el.dataset.rqt; G.renderView(); return; }
    if ((el = t.closest('[data-adjd]'))) { adjDay = el.dataset.adjd; loadRequests(); return; }
    if (t.closest('[data-act="setup"]')) { openSetup(); return; }
    if (t.closest('[data-act="rekey"]')) { S.setAdminKey(''); await ensureKey(); G.renderView(); return; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'rqDate') { rqDate = t.value; loadRequests(); }
    if (t.id === 'adjSup') { adjSup = t.value; loadRequests(); }
    if (t.id === 'cbAg') { cbAgent = t.value; loadCbList(); }
    if (t.id === 'adType') markAdjReq();
    if (t.id === 'adDate') prefillAdj();
    if (t.id === 'adFrom' || t.id === 'adTo') calcMin();
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'adFrom' || e.target.id === 'adTo') calcMin(); });
  document.addEventListener('submit', async function (e) {
    var f = e.target; if (!f.id || !G.user) return; var a = G.cur();
    if (f.id === 'cbForm') {
      e.preventDefault();
      if (!validate(f, ['cbIssue'].concat(cbType === 'supervisor' ? ['cbSupSel'] : []))) return;
      var b = f.querySelector('button[type=submit]'); b.disabled = true;
      try { await S.add('cb', Object.assign(stampAgent(a), { cbType: cbType, customer: $('#cbNum').value.trim(), name: $('#cbName').value.trim(), issue: $('#cbIssue').value.trim(), due: $('#cbDue').value, supervisor: cbType === 'supervisor' ? $('#cbSupSel').value : '', notes: $('#cbNotes').value.trim() })); toast('Callback submitted ✔', 'ok'); f.reset(); $('#cbDue').value = nowLocal(24); }
      catch (er) { toast(er.message, 'err'); } b.disabled = false;
    } else if (f.id === 'roForm') {
      e.preventDefault(); if (!validate(f, ['roShift'])) return;
      try { var r = await S.add('ro', { eid: a.eid, agentName: a.name, forDate: G.localDay(1), shift: $('#roShift').value }); toast(r.updated ? 'Roster requirement updated ✔' : 'Roster requirement submitted ✔', 'ok'); loadRoHist(a, G.localDay(1)); }
      catch (er) { toast(er.message, 'err'); }
    } else if (f.id === 'adjForm') {
      e.preventDefault(); var n = adjNeeds();
      var need = ['adDate', 'adShift', 'adType', 'adFrom', 'adTo', 'adMin', 'adSup'].concat(n.login ? ['adPunchIn', 'adLogin'] : [], n.logout ? ['adPunchOut', 'adLogout'] : []);
      if (!validate(f, need)) return;
      var sel = $('#adDate'), lab = sel.options[sel.selectedIndex].dataset.l;
      try { await S.add('adj', { eid: a.eid, agentName: a.name, date: sel.value, dateLabel: lab, shift: $('#adShift').value, adjType: $('#adType').value, punchIn: n.login ? $('#adPunchIn').value : '', loginTime: n.login ? $('#adLogin').value : '', punchOut: n.logout ? $('#adPunchOut').value : '', logoutTime: n.logout ? $('#adLogout').value : '', minutes: +$('#adMin').value, fromTime: $('#adFrom').value, toTime: $('#adTo').value, supervisor: $('#adSup').value }); toast('Adjustment submitted ✔', 'ok'); drawAdj($('#reqBox')); }
      catch (er) { toast(er.message, 'err'); }
    }
  });
})();
