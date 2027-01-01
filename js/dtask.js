/* dtask.js - Daily Task.
 *   Mentor Daily Task (role "mentor"): 6 scored items + Break In / Break Out log.
 *   Team Leader Task (role "supervisor"): 13 items (the last one is the Super Task).
 *   Admin "Daily Task": two tabs (Team Leader Task / Mentor Task) with each person's % done for the chosen day.
 * Each person keeps ONE sheet per day (saved to the shared store as kind "dt", upserted on type + name + date).
 * A TL or mentor sees only their own sheet; the admin sees all. Scoring rules are in the ITEMS tables below. */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, esc = G.esc, $ = G.$, toast = G.toast;
  var A = window.GxAuth;
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function today() { return G.localDay(0); }
  function nowIso() { return new Date().toISOString(); }
  function hm(iso) { return iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '–'; }
  function dayLabel(d) { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return d; } }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; }

  var HYG = ['Agent dresscode', 'Sitting position', 'Call disconnection monitoring', 'Ready / Not Ready identify', 'OB call to own number', 'Floor round-up in each 30 minutes'];

  // ---- mentor items: scored = counts toward the mentor % (the break log is shown but not scored) ----
  var MENTOR_ITEMS = [
    { id: 'aud', no: 1, label: 'Daily Call Audit Count', type: 'count', target: 15, scored: true },
    { id: 'brf', no: 2, label: 'After-call audit problematic agent briefing', type: 'rows', target: 10, scored: true },
    { id: 'ref', no: 3, label: 'Agent refresher session for modality', type: 'rows', target: 5, scored: true, topic: 'Modality topic' },
    { id: 'cev', no: 4, label: 'Agent CE & Empathy session', type: 'rows', target: 5, scored: true },
    { id: 'esc', no: 5, label: 'Agent Invalid Escalation session', type: 'rows', target: 5, scored: true },
    { id: 'brk', no: 6, label: 'Break In & Break Out', type: 'break', scored: false },
    { id: 'lcl', no: 7, label: 'Live Call Listening with agent briefing', type: 'rows', target: 10, scored: true }
  ];
  // ---- team leader items: the last one (super) gives 100 % when "Yes" ----
  var TL_ITEMS = [
    { id: 'aud', no: 1, label: 'Audited call (CE & Empathy fail) listening with briefing', type: 'rows', min: 5 },
    { id: 'live', no: 2, label: 'Live call listening with instant briefing', type: 'rows', min: 10 },
    { id: 'nfcr', no: 3, label: 'NFCR call briefing (only query, based on daily report)', type: 'rows', min: 1 },
    { id: 'cerep', no: 4, label: 'CE call report briefing with documentation (as per last quality report)', type: 'rows', min: 1, file: true },
    { id: 'invc', no: 5, label: 'Invalid complaint submission agent briefing (Day -1, count as per report)', type: 'rows', min: 1 },
    { id: 'rtm', no: 6, label: 'RTM timing (RTM in time − RTM out time)', type: 'rtm' },
    { id: 'roster', no: 7, label: 'Roster work', type: 'yn' },
    { id: 'ort', no: 8, label: 'ORT check (own team only)', type: 'yn' },
    { id: 'hyg', no: 9, label: 'Floor hygiene check', type: 'hyg' },
    { id: 'dkb', no: 10, label: 'DKB attendance', type: 'yn' },
    { id: 'att', no: 11, label: 'Attendance report', type: 'shift' },
    { id: 'aht', no: 12, label: 'High AHT call briefing', type: 'yn' },
    { id: 'super', no: 13, label: '[Super Task] ORT consideration reporting (Yes = 100 % productivity)', type: 'super' }
  ];
  function itemsOf(type) { return type === 'mentor' ? MENTOR_ITEMS : TL_ITEMS; }
  function scoredOf(type) { return itemsOf(type).filter(function (x) { return type === 'mentor' ? x.scored : x.id !== 'super'; }); }

  function newDoc(type, name, date) { return { type: type, name: name, date: date, rows: {}, val: {}, breaks: [], submittedAt: '', updatedAt: '' }; }
  function normalize(r) {
    var d = Object.assign(newDoc(r.type, r.name, r.date), r);
    d.rows = d.rows || {}; d.val = d.val || {}; d.breaks = d.breaks || [];
    return d;
  }

  /* ---------- scoring ---------- */
  function ratio(it, d) {
    var v = d.val[it.id];
    switch (it.type) {
      case 'count': return Math.min(1, (+v || 0) / it.target);
      case 'rows': return Math.min(1, (d.rows[it.id] || []).length / (it.target || it.min || 1));
      case 'yn': case 'super': return v === 'Yes' ? 1 : 0;
      case 'shift': return v ? 1 : 0;
      case 'rtm': return v && v.in && v.out ? 1 : 0;
      case 'hyg': return HYG.filter(function (_, i) { return (v || [])[i] === 'Yes'; }).length / HYG.length;
      default: return 0;
    }
  }
  function pctOf(type, d) {
    if (type === 'tl' && d.val.super === 'Yes') return 100;
    var L = scoredOf(type); if (!L.length) return 0;
    return Math.round(100 * L.reduce(function (s, it) { return s + ratio(it, d); }, 0) / L.length);
  }
  function doneCount(type, d) { return scoredOf(type).filter(function (it) { return ratio(it, d) >= 1; }).length; }
  function breakStats(d) { var b = d.breaks || []; return { taken: b.length, back: b.filter(function (x) { return x.out; }).length, on: b.some(function (x) { return !x.out; }) }; }
  function statusOf(d) { return !d ? 'Not started' : d.submittedAt ? 'Submitted' : 'In progress'; }

  /* ---------- own sheet (mentor / team leader) ---------- */
  var cur = null, saveChain = Promise.resolve();
  function keyOf(type, name, date) { return [type, norm(name), date].join('|'); }
  async function loadOwn(type, name) {
    var date = today(), k = keyOf(type, name, date);
    if (cur && cur.key === k) return cur.doc;
    var rows = await S.list('dt', { sup: true, filters: { date: date, type: type } });
    var mine = rows.filter(function (r) { return r.type === type && norm(r.name) === norm(name); })[0];
    cur = { key: k, doc: mine ? normalize(mine) : newDoc(type, name, date) };
    return cur.doc;
  }
  function setStatus(msg, bad) { var el = $('#dtStatus'); if (el) { el.textContent = msg; el.className = 'sm ' + (bad ? 'dt-warn' : 'mut'); } }
  function persist() {
    var d = cur.doc; d.updatedAt = nowIso();
    var payload = JSON.parse(JSON.stringify(d));
    setStatus('Saving…');
    saveChain = saveChain.then(function () { return S.add('dt', payload); })
      .then(function () { setStatus('Saved automatically · ' + hm(payload.updatedAt)); })
      .catch(function (e) { setStatus('Not saved: ' + (e && e.message || 'error'), true); toast('Could not save: ' + (e && e.message || 'error'), 'err'); });
    return saveChain;
  }
  // re-draw the page but keep the scroll position
  function refresh() { var y = window.scrollY; G.renderView(); setTimeout(function () { window.scrollTo(0, y); }, 60); }

  /* ---------- UI pieces ---------- */
  function bar(p) { return '<div class="dt-bar"><i style="width:' + Math.min(100, p) + '%"></i></div>'; }
  function progressCard(p, doneTxt, extra) {
    return '<div class="card"><div class="kx-bar-h"><h3>Daily task done</h3><b style="font-size:22px;color:var(--p6)">' + p + '%</b></div>' + bar(p) +
      '<p class="sm mut">' + esc(doneTxt) + (extra ? ' · ' + extra : '') + '</p><p class="sm mut" id="dtStatus">Saved automatically</p></div>';
  }
  function rowsHtml(it, d) {
    var L = d.rows[it.id] || [];
    if (!L.length) return '<p class="sm mut">Nothing added yet.</p>';
    return '<ul class="dt-list">' + L.map(function (r, i) {
      return '<li><span><b>' + esc(r.name || '') + '</b> <span class="sm mut">' + esc(String(r.eid)) + ' · TL ' + esc(r.tl || '') + '</span>' +
        (r.note ? '<div class="sm">' + esc(r.note) + '</div>' : '') + (r.file ? '<div class="sm mut">📎 ' + esc(r.file.name) + '</div>' : '') + '</span>' +
        '<button class="btn sm ghost" data-dtact="delrow" data-dtid="' + it.id + '" data-dtidx="' + i + '" aria-label="Remove">×</button></li>';
    }).join('') + '</ul>';
  }
  function itemCard(type, it, d) {
    var r = ratio(it, d), head = '<div class="kx-bar-h"><h3>' + it.no + '. ' + esc(it.label) + '</h3>' +
      (it.target ? '<span class="chip">target ' + it.target + '</span>' : it.min ? '<span class="chip">min ' + it.min + '</span>' : '') + '</div>';
    var body = '';
    if (it.type === 'count') {
      body = '<div class="dt-row"><label class="sm mut">Count done today <input type="number" min="0" max="999" value="' + esc(String(d.val[it.id] == null ? '' : d.val[it.id])) + '" data-dtcount="' + it.id + '" style="max-width:120px"></label></div>';
    } else if (it.type === 'rows') {
      body = '<div class="dt-row"><input type="text" inputmode="numeric" placeholder="Employee ID" data-dteid="' + it.id + '" data-dtkind="' + type + '" autocomplete="off">' +
        (it.topic ? '<input type="text" placeholder="' + esc(it.topic) + '" data-dtnote="' + it.id + '">' : '') +
        (it.file ? '<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" data-dtfile="' + it.id + '">' : '') +
        '<button class="btn sm" data-dtact="addrow" data-dtid="' + it.id + '" data-dtkind="' + type + '">Add</button></div>' +
        '<div class="sm dt-lk" id="dtlk_' + it.id + '"></div>' + rowsHtml(it, d);
    } else if (it.type === 'yn' || it.type === 'super') {
      body = ynButtons(it.id, d.val[it.id], ['Yes', 'No']);
    } else if (it.type === 'shift') {
      body = ynButtons(it.id, d.val[it.id], ['Morning', 'Evening', 'Night']);
    } else if (it.type === 'rtm') {
      var v = d.val.rtm || {}, diff = (toMin(v.in) != null && toMin(v.out) != null) ? toMin(v.in) - toMin(v.out) : null;
      body = '<div class="dt-row"><label class="sm mut">RTM in <input type="time" value="' + esc(v.in || '') + '" data-dtrtm="in"></label>' +
        '<label class="sm mut">RTM out <input type="time" value="' + esc(v.out || '') + '" data-dtrtm="out"></label></div>' +
        '<p class="sm">RTM in − RTM out: <b>' + (diff == null ? '–' : diff + ' min') + '</b></p>';
    } else if (it.type === 'hyg') {
      var hv = d.val.hyg || [];
      body = HYG.map(function (h, i) { return '<div class="dt-hyg"><span>' + esc(h) + '</span>' + ynButtons('hyg', hv[i], ['Yes', 'No'], i) + '</div>'; }).join('');
    }
    var note = it.type === 'super' ? '<p class="sm mut">If the Super Task is Yes, the whole daily task counts as 100 %.</p>' : '';
    return '<div class="card dt-item' + (r >= 1 ? ' dt-done' : '') + '">' + head + bar(Math.round(r * 100)) + note + body + '</div>';
  }
  function ynButtons(id, cur, opts, idx) {
    return '<div class="dt-yn">' + opts.map(function (o) {
      return '<button class="' + (cur === o ? 'on' : '') + '" data-dtact="' + (id === 'hyg' ? 'hyg' : opts.length === 2 && opts[0] === 'Yes' ? 'yn' : 'shift') + '" data-dtid="' + id + '" data-dtv="' + o + '"' + (idx != null ? ' data-dtidx="' + idx + '"' : '') + '>' + o + '</button>';
    }).join('') + '</div>';
  }
  function breakCard(d) {
    var open = d.breaks.filter(function (b) { return !b.out; })[0], st = breakStats(d);
    var list = d.breaks.length ? '<ul class="dt-list">' + d.breaks.map(function (b) { return '<li><span>' + hm(b.in) + ' → ' + (b.out ? hm(b.out) + ' (back on floor)' : '<b>on break</b>') + '</span></li>'; }).join('') + '</ul>' : '<p class="sm mut">No break yet today.</p>';
    return '<div class="card dt-item"><div class="kx-bar-h"><h3>6. Break In & Break Out</h3><span class="chip">' + st.taken + ' taken · ' + st.back + ' back</span></div>' +
      '<p class="sm mut">Press <b>Break In</b> when you go to break and <b>Break Out</b> when you are back on the floor. Your admin can see these times.</p>' +
      '<button class="btn dt-big' + (open ? ' ok' : '') + '" data-dtact="brk">' + (open ? '✅ Break Out (back on floor)' : '☕ Break In') + '</button>' +
      (open ? '<p class="sm">On break since <b>' + hm(open.in) + '</b></p>' : '') + list + '</div>';
  }
  function submitCard(d) {
    return '<div class="card"><button class="btn" data-dtact="submit">✅ Mark today as submitted</button>' +
      '<p class="sm mut">' + (d.submittedAt ? 'Submitted at ' + hm(d.submittedAt) + ' — you can still change values; the admin sees the latest.' : 'Your admin sees the progress as you save. Press this when the day is complete.') + '</p></div>';
  }

  /* ---------- own pages ---------- */
  function ownPage(type, title) {
    return async function () {
      var me = G.user || {};
      if (type === 'mentor' ? me.role !== 'mentor' : me.role !== 'supervisor') return '<div class="empty card">This page is not for your login.</div>';
      var d;
      try { d = await loadOwn(type, me.name); } catch (e) { return '<div class="banner bad">Could not load today\'s sheet: ' + esc(e.message) + '</div>'; }
      var p = pctOf(type, d), h = '<div class="page-title"><h2>' + esc(title) + '</h2><span class="chip p">' + esc(me.name) + '</span><span class="chip c">' + esc(dayLabel(d.date)) + '</span></div>';
      h += progressCard(p, doneCount(type, d) + ' of ' + scoredOf(type).length + ' items done');
      if (type === 'mentor') {
        h += breakCard(d);
        h += MENTOR_ITEMS.filter(function (x) { return x.type !== 'break'; }).map(function (it) { return itemCard('mentor', it, d); }).join('');
      } else {
        h += TL_ITEMS.map(function (it) { return itemCard('tl', it, d); }).join('');
      }
      return h + submitCard(d);
    };
  }
  G.pages.dmt = ownPage('mentor', 'Mentor Daily Task');
  G.pages.dtl = ownPage('tl', 'Team Leader Task');

  /* ---------- admin page ---------- */
  var ADM = { tab: 'mt', date: '', open: '' };
  function detailHtml(type, d) {
    var rows = itemsOf(type).map(function (it) {
      var v = d.val[it.id], val;
      if (it.type === 'rows') {
        var L = d.rows[it.id] || [];
        val = L.length ? '<ul class="dt-list">' + L.map(function (r) { return '<li><span><b>' + esc(r.name || '') + '</b> <span class="sm mut">' + esc(String(r.eid)) + ' · TL ' + esc(r.tl || '') + '</span>' + (r.note ? '<div class="sm">' + esc(r.note) + '</div>' : '') + (r.file ? '<div class="sm mut">📎 ' + esc(r.file.name) + '</div>' : '') + '</span></li>'; }).join('') + '</ul>' : '<span class="mut">none</span>';
        val = '<b>' + L.length + '</b>' + (it.target ? ' / ' + it.target : it.min ? ' (min ' + it.min + ')' : '') + val;
      } else if (it.type === 'count') val = '<b>' + (v == null ? '–' : v) + '</b> / ' + it.target;
      else if (it.type === 'rtm') { var r2 = v || {}, df = (toMin(r2.in) != null && toMin(r2.out) != null) ? toMin(r2.in) - toMin(r2.out) : null; val = (r2.in || '–') + ' − ' + (r2.out || '–') + (df == null ? '' : ' = <b>' + df + ' min</b>'); }
      else if (it.type === 'hyg') val = HYG.map(function (h, i) { return (((v || [])[i] === 'Yes') ? '✔' : '✖') + ' ' + esc(h); }).join('<br>');
      else if (it.type === 'break') val = breakStats(d).taken + ' taken · ' + breakStats(d).back + ' back' + (breakStats(d).on ? ' · <b>on break now</b>' : '') + (d.breaks.length ? '<ul class="dt-list">' + d.breaks.map(function (b) { return '<li>' + hm(b.in) + ' → ' + (b.out ? hm(b.out) : '<b>on break</b>') + '</li>'; }).join('') + '</ul>' : '');
      else val = v ? '<b>' + esc(String(v)) + '</b>' : '<span class="mut">no answer</span>';
      return '<tr><td>' + it.no + '. ' + esc(it.label) + '</td><td>' + val + '</td></tr>';
    }).join('');
    return '<div class="tw"><table class="kx-t"><thead><tr><th>Item</th><th>Value</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="sm mut">Last saved: ' + hm(d.updatedAt) + (d.submittedAt ? ' · submitted ' + hm(d.submittedAt) : '') + '</p>';
  }
  G.pages.dtask = async function (arg) {
    // two supervisors: view only, Mentor tab only (server returns mentor sheets only for them)
    var viewer = !!(G.isMentorViewer && G.isMentorViewer());
    if (!viewer && (!G.user || G.user.role !== 'admin')) return '<div class="empty card">Only the admin can open the Mentor Daily Task page.</div>';
    if (viewer) ADM.tab = 'mt'; else if (arg === 'tl' || arg === 'mt') ADM.tab = arg;
    if (!ADM.date) ADM.date = today();
    var tab = ADM.tab, type = tab === 'mt' ? 'mentor' : 'tl';
    var h = '<div class="page-title"><h2>Daily Task</h2><span class="chip p">' + (tab === 'mt' ? 'Mentor Task' : 'Team Leader Task') + '</span></div>';
    h += '<div class="dt-tabs">' + (viewer ? '' : '<button class="btn sm' + (tab === 'tl' ? '' : ' ghost') + '" data-dttab="tl">Team Leader Task</button> ') + '<button class="btn sm' + (tab === 'mt' ? '' : ' ghost') + '" data-dttab="mt">Mentor Task</button></div>';
    h += '<div class="au-filter"><input type="date" id="dtDate" value="' + esc(ADM.date) + '"></div>';
    if (!viewer && !(await G.F.ensureKey())) return h + '<div class="banner">Admin key needed to read the daily tasks.</div>';
    var rows;
    try { rows = await S.list('dt', viewer ? { sup: true, filters: { date: ADM.date } } : { admin: true, filters: { date: ADM.date } }); } catch (e) { return h + '<div class="banner bad">' + esc(e.message) + '</div>'; }
    var docs = {}; rows.forEach(function (r) { if (r.type === type) docs[norm(r.name)] = normalize(r); });
    var names = tab === 'mt' ? A.MENTORS.slice() : G.supNames().filter(function (n) { return G.teamOf(n).length; });
    var list = names.map(function (n) { return { name: n, d: docs[norm(n)] || null }; });
    if (tab === 'tl') list.sort(function (x, y) { return (y.d ? pctOf('tl', y.d) : -1) - (x.d ? pctOf('tl', x.d) : -1); });
    // day summary
    var submitted = list.filter(function (x) { return x.d && x.d.submittedAt; }).length, sumLine = submitted + ' of ' + list.length + ' submitted';
    if (tab === 'mt') {
      var bs = list.reduce(function (s, x) { if (!x.d) return s; var b = breakStats(x.d); s.t += b.taken; s.b += b.back; s.on += b.on ? 1 : 0; return s; }, { t: 0, b: 0, on: 0 });
      sumLine += ' · breaks taken ' + bs.t + ' · returned ' + bs.b + ' · on break now ' + bs.on;
    }
    h += '<div class="card"><h3>' + (tab === 'mt' ? 'Mentor Task' : 'Team Leader Task') + ' · ' + esc(dayLabel(ADM.date)) + '</h3><p class="sm mut">' + esc(sumLine) + '</p>';
    h += '<div class="tw"><table class="kx-t"><thead><tr><th>' + (tab === 'mt' ? 'Mentor' : 'Team Leader') + '</th>' + (tab === 'tl' ? '<th>Team</th>' : '') + '<th class="num">Done</th><th class="num">Items</th>' + (tab === 'mt' ? '<th class="num">Breaks</th>' : '<th>Super task</th>') + '<th>Status</th></tr></thead><tbody>';
    list.forEach(function (x) {
      var key = norm(x.name), p = x.d ? pctOf(type, x.d) : 0, sc = scoredOf(type).length;
      var proc = tab === 'tl' ? (G.teamOf(x.name)[0] || {}).process || '' : '';
      var third = tab === 'mt' ? (x.d ? (breakStats(x.d).taken + ' / ' + breakStats(x.d).back + ' back' + (breakStats(x.d).on ? ' · on break' : '')) : '–') : (x.d ? (x.d.val.super === 'Yes' ? 'Yes ✓' : (x.d.val.super === 'No' ? 'No' : '–')) : '–');
      h += '<tr class="clk" data-dtopen="' + esc(key) + '"><td><b>' + esc(x.name) + '</b></td>' + (tab === 'tl' ? '<td class="sm">' + esc(proc) + ' · ' + G.teamOf(x.name).length + '</td>' : '') +
        '<td class="num"><b>' + p + '%</b></td><td class="num">' + (x.d ? doneCount(type, x.d) : 0) + ' / ' + sc + '</td><td>' + third + '</td><td>' + statusOf(x.d) + '</td></tr>';
      if (ADM.open === key) h += '<tr><td colspan="6">' + (x.d ? detailHtml(type, x.d) : '<span class="mut">No sheet for this day yet.</span>') + '</td></tr>';
    });
    h += '</tbody></table></div><p class="sm mut">Tap a name to see every item.</p></div>';
    return h;
  };

  /* ---------- actions ---------- */
  function act(el) {
    var a = el.dataset.dtact, id = el.dataset.dtid, idx = el.dataset.dtidx != null ? +el.dataset.dtidx : null;
    if (!cur) return;
    var d = cur.doc;
    if (a === 'addrow') return addRow(id, el.dataset.dtkind);
    if (a === 'delrow') { (d.rows[id] || []).splice(idx, 1); return save(); }
    if (a === 'yn' || a === 'shift') { d.val[id] = el.dataset.dtv; return save(); }
    if (a === 'hyg') { d.val.hyg = d.val.hyg || []; d.val.hyg[idx] = el.dataset.dtv; return save(); }
    if (a === 'brk') {
      var open = d.breaks.filter(function (b) { return !b.out; })[0];
      if (open) open.out = nowIso(); else d.breaks.push({ in: nowIso(), out: null });
      return save();
    }
    if (a === 'submit') { d.submittedAt = nowIso(); return save(); }
  }
  function save() { persist(); refresh(); }
  function addRow(id, kind) {
    var type = kind === 'mentor' ? 'mentor' : 'tl', it = itemOf(type, id), d = cur.doc;
    var eid = (($('[data-dteid="' + id + '"]') || {}).value || '').trim().replace(/\s+/g, '');
    if (!eid) return toast('Type an Employee ID', 'err');
    var a = G.byEid[eid];
    if (!a) return toast('Employee ID ' + eid + ' is not in the data', 'err');
    if (type === 'tl' && norm(a.tl) !== norm(d.name)) return toast('This agent is not in your team', 'err');
    var note = (($('[data-dtnote="' + id + '"]') || {}).value || '').trim();
    if (it.topic && !note) return toast('Type the ' + it.topic.toLowerCase(), 'err');
    var fEl = $('[data-dtfile="' + id + '"]'), f = fEl && fEl.files && fEl.files[0];
    if (it.file && !f) return toast('Attach the file first', 'err');
    var list = d.rows[id] = d.rows[id] || [];
    if (list.some(function (r) { return String(r.eid) === eid; })) return toast('Already added', 'err');
    list.push({ eid: eid, name: a.name, tl: a.tl, note: note, file: f ? { name: f.name, size: f.size } : null, at: nowIso() });
    save();
  }
  function itemOf(type, id) { return itemsOf(type).filter(function (x) { return x.id === id; })[0]; }

  /* ---------- events ---------- */
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-dttab]'))) { location.hash = '#/dtask/' + el.dataset.dttab; return; }
    if ((el = e.target.closest('[data-dtopen]'))) { ADM.open = ADM.open === el.dataset.dtopen ? '' : el.dataset.dtopen; refresh(); return; }
    if ((el = e.target.closest('[data-dtact]'))) { act(el); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target, ds = t.dataset || {};
    if (t.id === 'dtDate') { ADM.date = t.value || today(); ADM.open = ''; refresh(); return; }
    if (ds.dtcount && cur) { var n = parseInt(t.value, 10); cur.doc.val[ds.dtcount] = isNaN(n) ? null : Math.max(0, n); return save(); }
    if (ds.dtrtm && cur) { cur.doc.val.rtm = cur.doc.val.rtm || {}; cur.doc.val.rtm[ds.dtrtm] = t.value; return save(); }
  });
  document.addEventListener('input', function (e) {
    var t = e.target, ds = t.dataset || {};
    if (!ds.dteid) return;
    var eid = (t.value || '').trim().replace(/\s+/g, ''), box = $('#dtlk_' + ds.dteid), a = eid ? G.byEid[eid] : null;
    if (!box) return;
    if (!eid) { box.innerHTML = ''; return; }
    if (!a) { box.innerHTML = '<span class="dt-warn">Employee ID not found</span>'; return; }
    var warn = ds.dtkind === 'tl' && cur && norm(a.tl) !== norm(cur.doc.name);
    box.innerHTML = '→ <b>' + esc(a.name) + '</b> · TL: ' + esc(a.tl) + (warn ? ' <span class="dt-warn">(not in your team)</span>' : '');
  });

  window.GxDailyTask = { MENTOR_ITEMS: MENTOR_ITEMS, TL_ITEMS: TL_ITEMS, pctOf: pctOf };
})();
