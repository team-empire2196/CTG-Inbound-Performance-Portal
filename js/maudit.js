/* maudit.js - Post-OJT Mentor Audit.
 *   Mentor  : "Daily Audit Submit" (tabs: Random Call Audit / Live Call Audit) and "Audit Dashboard".
 *   Admin   : "Mentor's Audit" (tabs: Audit Details / Overall Audit Dashboard).
 * Records are stored through GxStore kinds "ma" (audits) and "mtgt" (monthly targets).
 * Pure calculations live in js/maudit-core.js. The Google Script enforces who can see what (see apps-script/mentor_audit.gs). */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, esc = G.esc, $ = G.$, toast = G.toast;
  var A = window.GxAuth, C = window.GxMAuditCore;
  var FIND = C.FINDINGS, AHT = C.AHT_REASONS;
  var COL = { g: '#16a34a', r: '#dc2626', o: '#f59e0b', b: '#2563eb', p: '#7c3aed', gr: '#94a3b8' };
  var PAGE = 25;

  function today() { return G.localDay(0); }
  function norm(s) { return C.norm(s); }
  function fmtDay(d) { if (!d) return '–'; try { return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch (e) { return d; } }
  function fmtTime(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–'; }
  function pctTxt(v) { return v == null ? '–' : Math.round(v) + '%'; }
  function growthTxt(v) { return v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(0) + '%'; }
  function errLabel(v) { return v === 'Yes' ? '<b style="color:' + COL.r + '">Yes</b>' : v === 'No' ? '<span class="mut">No</span>' : '<span class="mut">–</span>'; }
  function ahtLabel(r) { return r.type !== 'live' ? '<span class="mut">n/a</span>' : (r.aht && r.aht.v === 'Yes' ? '<b style="color:' + COL.o + '">Yes</b>' : r.aht && r.aht.v === 'No' ? '<span class="mut">No</span>' : '<span class="mut">–</span>'); }
  function reasonLabel(id) { var x = AHT.filter(function (a) { return a.id === id; })[0]; return x ? x.label : id; }
  function bar(p, color) { return '<div class="ma-bar"><i style="width:' + Math.max(0, Math.min(100, p || 0)) + '%;background:' + (color || COL.b) + '"></i></div>'; }
  function chip(txt, cls) { return '<span class="ma-chip ' + (cls || '') + '">' + esc(txt) + '</span>'; }
  function banner(kind, msg) { return '<div class="banner ' + (kind || '') + '">' + esc(msg) + '</div>'; }
  function errTxt(e) { return e && e.message ? e.message : String(e); }

  function eidOf(v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ''); }
  function agentOf(eid) { return G.byEid[eid] || null; }

  /* ================= MENTOR: Daily Audit Submit ================= */
  var MA = { last: null, tab: 'random', busy: false };

  function draftKey(type) { return 'gx_ma_draft_' + type + '_' + norm(G.user && G.user.name); }
  function loadDraft(type) { try { return JSON.parse(localStorage.getItem(draftKey(type)) || 'null'); } catch (e) { return null; } }
  function saveDraftLocal(type, v) { try { localStorage.setItem(draftKey(type), JSON.stringify(v)); return true; } catch (e) { return false; } }
  function clearDraft(type) { try { localStorage.removeItem(draftKey(type)); } catch (e) {} }

  function radio(name, val, cur, label) {
    return '<label class="ma-radio"><input type="radio" name="' + name + '" value="' + val + '"' + (cur === val ? ' checked' : '') + '> ' + label + '</label>';
  }
  function findingBlock(f, cur) {
    var c = cur[f.k] || {};
    return '<div class="ma-find" data-fid="' + f.k + '">' +
      '<div class="ma-find-h"><b>' + esc(f.label) + '</b><div class="ma-yn">' + radio('f_' + f.k, 'Yes', c.v, 'Yes') + radio('f_' + f.k, 'No', c.v, 'No') + '</div></div>' +
      '<div class="ma-field" data-show="f_' + f.k + '"><label class="sm mut">Remarks (required for Yes)</label><textarea rows="2" data-ma="r_' + f.k + '" placeholder="Explain the error">' + esc(c.r || '') + '</textarea><div class="ma-err" data-errfor="f_' + f.k + '"></div></div>' +
      '<div class="ma-err" data-errfor="f_' + f.k + '-none"></div></div>';
  }

  function formHtml(type, v) {
    var me = G.user.name, ag = agentOf(v.eid), cur = v.findings || {}, brf = v.briefing || {}, h = v.aht || {};
    var topics = (window.__maTopics || []).map(function (t) { return '<option value="' + esc(t) + '">'; }).join('');
    var h2 = '<div class="card ma-card"><h3 class="ma-sec">1. Agent information</h3>' +
      '<div class="ma-field"><label>Agent Employee ID <span class="req">*</span></label><input data-ma="eid" inputmode="numeric" autocomplete="off" value="' + esc(v.eid || '') + '" placeholder="e.g. 10234"><div class="sm" id="maEidInfo">' + (v.eid ? eidInfo(v.eid) : '') + '</div><div class="ma-err" data-errfor="eid"></div></div>' +
      '<div class="ma-field"><label>Agent Name</label><input readonly id="maAgent" value="' + esc(ag ? ag.name : '') + '"></div>' +
      '<div class="ma-field"><label>Team Leader</label><input readonly id="maTl" value="' + esc(ag ? ag.tl : '') + '"></div>' +
      '<div class="ma-field"><label>Interaction Date <span class="req">*</span></label><input type="date" data-ma="interactionDate" max="' + today() + '" value="' + esc(v.interactionDate || '') + '"><div class="ma-err" data-errfor="interactionDate"></div></div>' +
      '<div class="ma-field"><label>Audit Date</label><input readonly value="' + esc(fmtDay(today())) + '"></div>' +
      '<div class="ma-field"><label>Auditor Name (your login ID)</label><input readonly value="' + esc(me) + '"></div>' +
      '<div class="ma-field"><label>Customer Number <span class="req">*</span></label><input data-ma="customer" inputmode="numeric" autocomplete="off" value="' + esc(v.customer || '') + '" placeholder="digits only"><div class="ma-err" data-errfor="customer"></div></div>' +
      '<div class="ma-field"><label>Call Topic <span class="req">*</span></label><input data-ma="topic" list="maTopics" autocomplete="off" value="' + esc(v.topic || '') + '" placeholder="Type or pick a topic used before"><datalist id="maTopics">' + topics + '</datalist><div class="ma-err" data-errfor="topic"></div></div>' +
      '</div>';
    var h3 = '<div class="card ma-card"><h3 class="ma-sec">2. Findings</h3>' + FIND.map(function (f) { return findingBlock(f, cur); }).join('') + '</div>';
    var h4 = '<div class="card ma-card"><h3 class="ma-sec">3. Briefing</h3>' +
      '<div class="ma-yn">' + radio('briefing', 'Yes', brf.shared, 'Briefing Shared: Yes') + radio('briefing', 'No', brf.shared, 'Briefing Shared: No') + '</div>' +
      '<div class="ma-field" data-show="briefing_no"><label class="sm mut">Why was the briefing not shared? (required)</label><textarea rows="2" data-ma="r_briefing">' + esc(brf.r || '') + '</textarea><div class="ma-err" data-errfor="briefing"></div></div></div>';
    var h5 = '';
    if (type === 'live') {
      var sel = h.reasons || [];
      h5 = '<div class="card ma-card"><h3 class="ma-sec">4. High AHT call</h3>' +
        '<div class="ma-yn">' + radio('aht', 'Yes', h.v, 'High AHT Call: Yes') + radio('aht', 'No', h.v, 'High AHT Call: No') + '</div>' +
        '<div data-show="aht_yes" class="ma-field"><label>High AHT Reasons <span class="sm mut">(select one or more)</span></label>' +
        '<details class="ma-dd" open><summary>' + (sel.length ? sel.length + ' selected' : 'Choose reasons') + '</summary>' +
        AHT.map(function (r) { return '<label class="ma-check"><input type="checkbox" name="ahtr" value="' + r.id + '"' + (sel.indexOf(r.id) >= 0 ? ' checked' : '') + '> ' + esc(r.label) + '</label>'; }).join('') +
        '</details><div class="ma-err" data-errfor="aht"></div>' +
        AHT.map(function (r) {
          var on = sel.indexOf(r.id) >= 0, rem = (h.remarks || {})[r.id] || '';
          if (r.id === 'others') return '<div class="ma-field" data-show="rs_others"><label class="sm">Others — explain (required)</label><textarea rows="2" data-ma="rr_others">' + esc(h.others || rem) + '</textarea><div class="ma-err" data-errfor="ahtOthers"></div></div>';
          return '<div class="ma-field" data-show="rs_' + r.id + '"><label class="sm">Remarks: ' + esc(r.label) + ' (optional)</label><input data-ma="rr_' + r.id + '" value="' + esc(rem) + '"></div>';
        }).join('') + '</div></div>';
    }
    return h2 + h3 + h4 + h5;
  }

  function eidInfo(eid) {
    var a = agentOf(eid);
    return a ? '→ <b>' + esc(a.name) + '</b> · TL: ' + esc(a.tl) : '<span class="dt-warn">Employee ID not found</span>';
  }

  function readForm(type, root) {
    var g = function (n) { var el = root.querySelector('[name="' + n + '"]:checked'); return el ? el.value : ''; };
    var v = function (k) { var el = root.querySelector('[data-ma="' + k + '"]'); return el ? el.value : ''; };
    var out = { eid: eidOf(v('eid')), interactionDate: v('interactionDate'), customer: v('customer'), topic: v('topic'), findings: {}, briefing: { shared: g('briefing'), r: v('r_briefing') } };
    FIND.forEach(function (f) { out.findings[f.k] = { v: g('f_' + f.k), r: v('r_' + f.k) }; });
    if (type === 'live') {
      var reasons = Array.prototype.slice.call(root.querySelectorAll('input[name="ahtr"]:checked')).map(function (x) { return x.value; });
      var rem = {}; AHT.forEach(function (r) { if (r.id !== 'others' && reasons.indexOf(r.id) >= 0) rem[r.id] = v('rr_' + r.id); });
      out.aht = { v: g('aht'), reasons: reasons, others: reasons.indexOf('others') >= 0 ? v('rr_others') : '', remarks: rem };
    } else out.aht = null;
    return out;
  }

  function applyVis(type, root) {
    var g = function (n) { var el = root.querySelector('[name="' + n + '"]:checked'); return el ? el.value : ''; };
    var checked = {}; Array.prototype.slice.call(root.querySelectorAll('input[name="ahtr"]:checked')).forEach(function (x) { checked[x.value] = true; });
    var show = {};
    FIND.forEach(function (f) { show['f_' + f.k] = g('f_' + f.k) === 'Yes'; });
    show.briefing_no = g('briefing') === 'No';
    show.aht_yes = g('aht') === 'Yes';
    AHT.forEach(function (r) { show['rs_' + r.id] = !!checked[r.id] && show.aht_yes; });
    Array.prototype.slice.call(root.querySelectorAll('[data-show]')).forEach(function (el) { el.hidden = !show[el.dataset.show]; });
  }
  function showErrs(root, errs) {
    Array.prototype.slice.call(root.querySelectorAll('[data-errfor]')).forEach(function (el) { el.textContent = ''; });
    errs.forEach(function (e) {
      var key = e.field;
      var el = root.querySelector('[data-errfor="' + key + '"]');
      if (el) el.textContent = e.msg;
    });
    var box = document.getElementById('maErrBox');
    if (box) { box.hidden = !errs.length; box.innerHTML = errs.length ? '<b>Please fix ' + errs.length + ' item(s):</b><ul>' + errs.map(function (e) { return '<li>' + esc(e.msg) + '</li>'; }).join('') + '</ul>' : ''; }
  }

  function validateInput(type, v) {
    var ag = agentOf(v.eid);
    return C.validate({ type: type, eid: v.eid, eidKnown: !!ag, interactionDate: v.interactionDate, today: today(), customer: v.customer, topic: v.topic, findings: v.findings, briefing: v.briefing, aht: v.aht });
  }

  function summaryHtml(rec) {
    return '<table class="kx-t ma-sum"><tbody>' +
      '<tr><th>Audit ID</th><td><b>' + esc(rec.id) + '</b></td></tr>' +
      '<tr><th>Agent Name</th><td>' + esc(rec.agent) + '</td></tr>' +
      '<tr><th>Employee ID</th><td>' + esc(rec.eid) + '</td></tr>' +
      '<tr><th>Audit Type</th><td>' + (rec.type === 'live' ? 'Live Call Audit' : 'Random Call Audit') + '</td></tr>' +
      '<tr><th>Interaction Date</th><td>' + esc(fmtDay(rec.interactionDate)) + '</td></tr>' +
      '<tr><th>Audit Date</th><td>' + esc(fmtDay(rec.auditDate)) + '</td></tr>' +
      '<tr><th>Auditor Name</th><td>' + esc(rec.auditor) + '</td></tr>' +
      '<tr><th>Submitted</th><td>' + esc(fmtTime(rec.submittedAt)) + '</td></tr></tbody></table>';
  }

  async function submitAudit(type, v, rec) {
    // duplicate interaction warning: same agent, interaction date and customer number already audited by this mentor
    var dup = false;
    try {
      var mine = await S.list('ma', { sup: true });
      dup = mine.some(function (r) { return String(r.eid) === v.eid && r.interactionDate === v.interactionDate && String(r.customer) === v.customer; });
    } catch (e) { /* the warning is best-effort; the save itself is checked below */ }
    var msg = '<h3>Confirm submission</h3>' + (dup ? banner('', 'Possible duplicate: you already audited this agent, interaction date and customer number. Submit only if this is a different interaction.') : '') +
      summaryHtml(rec) + '<p class="sm mut">Once submitted, the record is stored with your Auditor ID and the time. Corrections are logged by the admin.</p>' +
      '<div class="ma-btns"><button class="btn ghost" id="maNo">Back to form</button><button class="btn" id="maYes">Confirm & Submit</button></div>';
    G.modal(msg, 'ma-modal');
    $('#maNo').onclick = function () { G.closeModal(); };
    $('#maYes').onclick = async function () {
      if (MA.busy) return;
      MA.busy = true; $('#maYes').disabled = true; $('#maYes').textContent = 'Submitting…';
      try {
        await S.add('ma', rec);
        G.closeModal();
        MA.last = rec; MA.lastHash = '#/mdaily/' + type; clearDraft(type);
        toast('Audit submitted · ' + rec.id, 'ok');
        G.renderView();
      } catch (e) {
        toast('Not submitted: ' + errTxt(e) + ' — your entries are still on the form.', 'err');
        $('#maYes').disabled = false; $('#maYes').textContent = 'Confirm & Submit';
      } finally { MA.busy = false; }
    };
  }

  function newRec(type, v) {
    var now = new Date().toISOString(), ag = agentOf(v.eid);
    var id = C.newAuditId(today(), Math.random().toString(36).slice(2, 7));
    var inp = { type: type, eid: v.eid, eidKnown: true, interactionDate: v.interactionDate, today: today(), customer: v.customer, topic: v.topic, findings: v.findings, briefing: v.briefing, aht: v.aht };
    var rec = C.buildRecord(inp, id, now, G.user.name);
    rec.agent = ag.name; rec.tl = ag.tl; rec.topic = String(v.topic).trim();
    return rec;
  }

  function wireMentorForm(type) {
    var root = $('#maForm'); if (!root) return;
    applyVis(type, root);
    root.addEventListener('input', function (e) {
      if (e.target.dataset.ma === 'eid') {
        var eid = eidOf(e.target.value), a = agentOf(eid);
        $('#maEidInfo').innerHTML = eid ? eidInfo(eid) : '';
        $('#maAgent').value = a ? a.name : ''; $('#maTl').value = a ? a.tl : '';
      }
    });
    root.addEventListener('change', function () { applyVis(type, root); });
    $('#maSaveDraft').onclick = function () {
      var v = readForm(type, root);
      if (!saveDraftLocal(type, v)) return toast('Could not save the draft on this device (storage full or blocked).', 'err');
      toast('Draft saved on this device', 'ok');
    };
    $('#maClear').onclick = function () {
      G.modal('<h3>Clear this form?</h3><p class="sm mut">All entries in this form and its saved draft will be removed.</p><div class="ma-btns"><button class="btn ghost" id="maNo">Cancel</button><button class="btn" id="maYes">Clear form</button></div>');
      $('#maNo').onclick = G.closeModal;
      $('#maYes').onclick = function () { clearDraft(type); G.closeModal(); G.renderView(); };
    };
    $('#maSubmit').onclick = function () {
      if (MA.busy) return;
      var v = readForm(type, root), errs = validateInput(type, v);
      showErrs(root, errs);
      if (errs.length) { toast('Please fill the highlighted fields', 'err'); var first = root.querySelector('.ma-err:not(:empty)'); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      submitAudit(type, v, newRec(type, v));
    };
  }

  G.pages.mdaily = async function (arg) {
    if (!G.user || G.user.role !== 'mentor') return '<div class="empty card">This page is not for your login.</div>';
    if (arg === 'random' || arg === 'live') MA.tab = arg;
    var type = MA.tab, h = '<div class="page-title"><h2>Daily Audit Submit</h2><span class="chip p">' + esc(G.user.name) + '</span></div>';
    h += '<div class="dt-tabs"><button class="btn sm' + (type === 'random' ? '' : ' ghost') + '" data-mat="random">Random Call Audit</button> <button class="btn sm' + (type === 'live' ? '' : ' ghost') + '" data-mat="live">Live Call Audit</button></div>';
    // the success summary is shown only on the page it was submitted from; any other visit starts clean
    if (MA.last && location.hash !== MA.lastHash) MA.last = null;
    if (MA.last) {
      var last = MA.last;
      return h + '<div class="card ma-card ma-ok"><h3>✅ Audit submitted</h3><p class="sm mut">Keep this Audit ID for reference.</p>' + summaryHtml(last) +
        '<div class="ma-btns"><button class="btn" data-maact="new">Start a new audit</button> <button class="btn ghost" data-maact="dash">View my dashboard</button></div></div>';
    }
    var draft = loadDraft(type), v = draft || { findings: {}, briefing: {}, aht: null };
    try { // suggestions: call topics this mentor used before
      var mine = await S.list('ma', { sup: true }), seen = {};
      window.__maTopics = mine.map(function (r) { return String(r.topic || '').trim(); }).filter(function (t) { return t && !seen[t] && (seen[t] = 1); }).slice(0, 200);
    } catch (e) { window.__maTopics = []; }
    var form = '<div class="card ma-card"><p class="sm mut">' + (type === 'live' ? 'Live Call Audit: the standard audit plus the High AHT section.' : 'Random Call Audit: the standard audit.') + ' Fields marked * are required. Drafts are kept on this device until you submit or clear them.</p>' +
      '<div id="maErrBox" class="banner bad" hidden></div></div>';
    h += form + '<div id="maForm">' + formHtml(type, v) + '</div>';
    h += '<div class="card ma-card ma-actions"><button class="btn ghost" id="maSaveDraft">💾 Save Draft</button> <button class="btn ghost" id="maClear">🧹 Clear Form</button> <button class="btn" id="maSubmit">✅ Submit Audit</button></div>';
    setTimeout(function () { wireMentorForm(type); }, 0);
    return h;
  };

  // mentor-side "new audit" + tabs are handled here (the form itself is wired above)
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-mat]'))) { MA.last = null; location.hash = '#/mdaily/' + el.dataset.mat; return; }
    if ((el = e.target.closest('[data-maact="new"]'))) { MA.last = null; G.renderView(); return; }
    if ((el = e.target.closest('[data-maact="dash"]'))) { MA.last = null; location.hash = '#/mdash'; return; }
  }, true);

  /* ================= MENTOR: Audit Dashboard ================= */
  var MD = { preset: '30d', from: '', to: '', gran: 'daily', open: '' };
  function presetRange(p) {
    var t = today(), y = C.addDays(t, -1);
    if (p === 'today') return [t, t];
    if (p === 'yesterday') return [y, y];
    if (p === '7d') return [C.addDays(t, -6), t];
    if (p === '30d') return [C.addDays(t, -29), t];
    if (p === 'month') return [t.slice(0, 8) + '01', t];
    return [MD.from || C.addDays(t, -29), MD.to || t];
  }
  function rangeBar(p, mode) {
    var names = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 Days'], ['30d', 'Last 30 Days'], ['month', 'This Month'], ['custom', 'Custom Range']];
    var pre = mode === 'd' ? MD : null;
    return '<div class="ma-filters">' + names.map(function (n) { return '<button class="btn sm' + (p === n[0] ? '' : ' ghost') + '" data-mdf="' + n[0] + '">' + n[1] + '</button>'; }).join('') +
      (p === 'custom' ? ' <input type="date" data-mdfrom value="' + esc(MD.from || '') + '"> <input type="date" data-mdto value="' + esc(MD.to || '') + '">' : '') + '</div>';
  }
  function kpi(label, val, sub, color) {
    return '<div class="ma-kpi" style="--kc:' + (color || COL.b) + '"><span>' + esc(label) + '</span><b>' + esc(String(val)) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
  }
  function tgtMap(list) { var m = {}; list.forEach(function (r) { if (r.month) m[r.month] = +r.target; }); return m; }

  G.pages.mdash = async function () {
    if (!G.user || G.user.role !== 'mentor') return '<div class="empty card">This page is not for your login.</div>';
    var rows, tg, peers, err = '';
    try { rows = await S.list('ma', { sup: true }); } catch (e) { return banner('bad', 'Could not load your audits: ' + errTxt(e)); }
    try { tg = tgtMap(await S.list('mtgt', { sup: true })); } catch (e) { tg = {}; err += banner('', 'Targets could not be loaded: ' + errTxt(e)); }
    try { peers = await S.maStats(); } catch (e) { peers = []; err += banner('', 'Team comparison could not be loaded: ' + errTxt(e)); }
    var t = today(), mon = C.monthOf(t), pm = C.prevMonthOf(mon), wk = C.addDays(t, -6);
    var rg = presetRange(MD.preset), from = rg[0], to = rg[1];
    var inR = rows.filter(function (r) { return r.auditDate >= from && r.auditDate <= to; });
    var cnt = function (f) { return rows.filter(f).length; };
    var today_n = cnt(function (r) { return r.auditDate === t; }), week_n = cnt(function (r) { return r.auditDate >= wk && r.auditDate <= t; }), month_n = cnt(function (r) { return C.monthOf(r.auditDate) === mon; });
    var briefed = inR.filter(function (r) { return r.briefing && r.briefing.shared === 'Yes'; }).length;
    var agents = {}; inR.forEach(function (r) { agents[r.eid] = 1; });
    var target = tg[mon] == null ? null : tg[mon];
    var h = '<div class="page-title"><h2>Audit Dashboard</h2><span class="chip p">' + esc(G.user.name) + '</span></div>' + err;
    h += '<h3 class="ma-sec">A. Personal performance overview</h3>' + rangeBar(MD.preset);
    h += '<div class="ma-kpis">' +
      kpi('Total audits (range)', inR.length, rows.length + ' all time', COL.b) +
      kpi('Random call audits', inR.filter(function (r) { return r.type !== 'live'; }).length, 'in range', COL.p) +
      kpi('Live call audits', inR.filter(function (r) { return r.type === 'live'; }).length, 'in range', COL.p) +
      kpi("Today's audits", today_n, fmtDay(t), COL.g) +
      kpi("This week's audits", week_n, 'last 7 days', COL.g) +
      kpi("This month's audits", month_n, mon, COL.g) +
      kpi('Agents audited (range)', Object.keys(agents).length, 'distinct Employee IDs', COL.b) +
      kpi('Briefing shared', inR.length ? pctTxt(C.pct(briefed, inR.length)) : '–', briefed + ' of ' + inR.length + ' audits', COL.o) +
      '</div>';
    // B. trend
    var b = C.trendBuckets(inR, from, to, MD.gran, tg);
    var max = Math.max(1, Math.max.apply(null, b.map(function (x) { return x.total; }).concat([0])));
    h += '<h3 class="ma-sec">B. Daily audit performance</h3><div class="card ma-card">' +
      '<div class="ma-filters"><button class="btn sm' + (MD.gran === 'daily' ? '' : ' ghost') + '" data-mdg="daily">Daily</button> <button class="btn sm' + (MD.gran === 'weekly' ? '' : ' ghost') + '" data-mdg="weekly">Weekly</button> <button class="btn sm' + (MD.gran === 'monthly' ? '' : ' ghost') + '" data-mdg="monthly">Monthly</button></div>' +
      (target == null ? '<p class="sm mut">No monthly target is set for ' + esc(mon) + ' yet — the admin sets it in Mentor\'s Audit → Overall Audit Dashboard. Targets are not shown until then.</p>' : '<p class="sm mut">Daily target = monthly target ÷ days in month (' + target + ' ÷ ' + C.daysIn(mon) + ').</p>') +
      (b.length ? '<div class="ma-trend">' + b.map(function (x) {
        var rnd = Math.round((x.random / max) * 100), lv = Math.round((x.live / max) * 100);
        return '<div class="ma-col" title="' + esc(x.key) + '"><div class="ma-stack"><i class="lv" style="height:' + lv + '%"></i><i class="rn" style="height:' + rnd + '%"></i></div>' +
          '<b>' + x.total + '</b><span>' + esc(MD.gran === 'monthly' ? x.key.slice(0, 7) : x.key.slice(5)) + '</span>' +
          '<small>' + (x.target == null ? '–' : pctTxt(x.achievement) + ' of ' + Math.round(x.target)) + '</small></div>';
      }).join('') + '</div><div class="ma-legend"><span><i class="rn"></i> Random</span><span><i class="lv"></i> Live</span></div>' : '<p class="sm mut">No audits in this range.</p>') +
      '</div>';
    // C. improvement tracker
    var byAgent = {}; rows.forEach(function (r) { (byAgent[r.eid] = byAgent[r.eid] || []).push(r); });
    var trk = Object.keys(byAgent).map(function (eid) {
      var list = C.sortAudits(byAgent[eid]), imp = C.improvement(list), last = list[list.length - 1];
      return { eid: eid, name: last.agent || eid, list: list, imp: imp, last: last };
    }).sort(function (x, y) { return (x.imp.status === 'deteriorated' ? 0 : 1) - (y.imp.status === 'deteriorated' ? 0 : 1) || x.name.localeCompare(y.name); });
    h += '<h3 class="ma-sec">C. Agent improvement tracker</h3><div class="card ma-card">';
    if (!trk.length) h += '<p class="sm mut">No audits yet. Improvement appears after an agent has at least two audits.</p>';
    else {
      h += '<div class="tw"><table class="kx-t"><thead><tr><th>Agent</th><th>Employee ID</th><th>Previous findings</th><th>Latest findings</th><th class="num">Audits</th><th class="num">Error reduction</th><th class="num">Improvement</th><th>Latest audit</th><th>Status</th></tr></thead><tbody>' +
        trk.map(function (x) {
          var prevL = x.list.length > 1 ? findingNames(x.list[x.list.length - 2]) : '–', lastL = findingNames(x.last);
          return '<tr class="clk" data-mdopen="' + esc(x.eid) + '"><td><b>' + esc(x.name) + '</b></td><td>' + esc(x.eid) + '</td><td class="sm">' + esc(prevL) + '</td><td class="sm">' + esc(lastL) + '</td>' +
            '<td class="num">' + x.list.length + '</td><td class="num">' + pctTxt(x.imp.reduction) + '</td><td class="num">' + (x.imp.status === 'improved' ? '▲ ' : x.imp.status === 'deteriorated' ? '▼ ' : '') + pctTxt(x.imp.reduction) + '</td><td>' + esc(fmtDay(x.imp.latestDate)) + '</td><td>' + impChip(x.imp.status) + '</td></tr>' +
            (MD.open === x.eid ? '<tr><td colspan="9">' + profileHtml(x) + '</td></tr>' : '');
        }).join('') + '</tbody></table></div><p class="sm mut">Tap an agent for the audit history. Comparison uses the latest audit against the previous one (one audit each).</p>';
    }
    h += '</div>';
    // D. peers
    h += '<h3 class="ma-sec">D. Mentor performance comparison</h3>' + peerHtml(peers, G.user.name, mon, pm);
    return h;
  };

  function findingNames(r) { var n = FIND.filter(function (f) { return r.findings && r.findings[f.k] && r.findings[f.k].v === 'Yes'; }).map(function (f) { return f.label; }); return n.length ? n.join(', ') : 'No error'; }
  function impChip(s) {
    if (s === 'improved') return chip('Improved', 'g');
    if (s === 'deteriorated') return chip('Deteriorated', 'r');
    if (s === 'nochange') return chip('No Change', 'n');
    return chip('Insufficient Data', 'o');
  }
  function profileHtml(x) {
    var pts = x.list.map(function (r) { return C.errCount(r); }), mx = Math.max(1, FIND.length);
    var W = 300, H = 60, step = pts.length > 1 ? W / (pts.length - 1) : 0;
    var path = pts.map(function (v, i) { return (i ? 'L' : 'M') + (i * step).toFixed(1) + ',' + (H - (v / mx) * (H - 8) - 4).toFixed(1); }).join(' ');
    var chart = '<svg class="ma-spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Errors per audit">' + (pts.length > 1 ? '<path d="' + path + '" fill="none" stroke="' + COL.r + '" stroke-width="2"/>' : '') +
      pts.map(function (v, i) { return '<circle cx="' + (i * step).toFixed(1) + '" cy="' + (H - (v / mx) * (H - 8) - 4).toFixed(1) + '" r="3" fill="' + COL.r + '"/>'; }).join('') + '</svg>';
    return '<div class="ma-profile"><h4>' + esc(x.name) + ' · ' + esc(x.eid) + '</h4><p class="sm mut">Errors per audit (0–5). Lower is better.</p>' + chart +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Date</th><th>Type</th><th>Findings</th><th class="num">Errors</th><th>Mentor</th></tr></thead><tbody>' +
      x.list.slice().reverse().map(function (r) { return '<tr><td>' + esc(fmtDay(r.auditDate)) + '</td><td>' + (r.type === 'live' ? 'Live' : 'Random') + '</td><td class="sm">' + esc(findingNames(r)) + '</td><td class="num">' + C.errCount(r) + '</td><td class="sm">' + esc(r.auditor) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }
  function peerHtml(peers, me, mon, pm) {
    if (!peers.length) return '<div class="card ma-card"><p class="sm mut">No audits recorded by any mentor yet.</p></div>';
    var sorted = peers.slice().sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); });
    var top = sorted[0].total || 1, all = sorted.reduce(function (s, x) { return s + x.total; }, 0);
    var idx = sorted.map(function (x) { return norm(x.name); }).indexOf(norm(me)), mine = idx >= 0 ? sorted[idx] : null;
    var h = '<div class="card ma-card"><div class="ma-kpis">' +
      kpi('My position', mine ? '#' + (idx + 1) + ' of ' + sorted.length : '–', 'by total audits', COL.b) +
      kpi('My contribution', mine && all ? pctTxt(C.pct(mine.total, all)) : '–', 'of all team audits', COL.g) +
      kpi('My growth (month)', mine ? growthTxt(mine.growth) : '–', 'vs ' + pm, mine && mine.growth < 0 ? COL.r : COL.g) +
      '</div><div class="tw"><table class="kx-t"><thead><tr><th>#</th><th>Mentor</th><th class="num">Total</th><th class="num">Random</th><th class="num">Live</th><th class="num">This month</th><th class="num">Target %</th><th>Relative</th></tr></thead><tbody>' +
      sorted.map(function (x, i) {
        var me_ = norm(x.name) === norm(me);
        return '<tr' + (me_ ? ' class="ma-me"' : '') + '><td>' + (i + 1) + '</td><td><b>' + esc(x.name) + '</b>' + (me_ ? ' ' + chip('you', 'p') : '') + '</td><td class="num">' + x.total + '</td><td class="num">' + x.random + '</td><td class="num">' + x.live + '</td><td class="num">' + x.month + '</td><td class="num">' + pctTxt(x.achievement) + '</td><td style="min-width:120px">' + bar(C.pct(x.total, top), me_ ? COL.p : COL.b) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="sm mut">Only counts are shown for other mentors. Target % uses the monthly target set by the admin for ' + esc(mon) + '.</p></div>';
    return h;
  }

  /* ================= ADMIN: Mentor's Audit ================= */
  var AD = { tab: 'det', mentor: '', q: '', agent: '', eid: '', tl: '', type: '', err: '', aFrom: '', aTo: '', iFrom: '', iTo: '', aht: '', brf: '', sort: 'auditDate', dir: -1, page: 1, open: '', dMentor: '', dFrom: '', dTo: '', threshold: 3, revealed: {} };
  // Customer number: masked in the table by default (last 4 digits visible); the admin clicks to reveal one record's number.
  function maskCust(n) { var s = String(n == null ? '' : n); return s.length > 4 ? '\u2022\u2022\u2022\u2022' + s.slice(-4) : s; }

  // admin reads with the admin key; the two view-only supervisors read with their own name + key (server enforces)
  function readAs(kind) { return (G.isMentorViewer && G.isMentorViewer()) ? S.list(kind, { sup: true }) : S.list(kind, { admin: true }); }
  function adminRows() { return readAs('ma'); }
  function ensureKey(fn) { return G.F.ensureKey().then(function (ok) { return ok ? fn() : null; }); }

  function filterAudits(rows) {
    var q = norm(AD.q);
    return rows.filter(function (r) {
      if (AD.mentor && norm(r.auditor) !== norm(AD.mentor)) return false;
      if (AD.agent && norm(r.agent).indexOf(norm(AD.agent)) < 0) return false;
      if (AD.eid && String(r.eid).indexOf(eidOf(AD.eid)) !== 0) return false;
      if (AD.tl && norm(r.tl) !== norm(AD.tl)) return false;
      if (AD.type && r.type !== AD.type) return false;
      if (AD.err) { var f = (r.findings || {})[AD.err]; if (!f || f.v !== 'Yes') return false; }
      if (AD.aFrom && r.auditDate < AD.aFrom) return false;
      if (AD.aTo && r.auditDate > AD.aTo) return false;
      if (AD.iFrom && r.interactionDate < AD.iFrom) return false;
      if (AD.iTo && r.interactionDate > AD.iTo) return false;
      if (AD.aht) {
        if (AD.aht === 'na' && r.type === 'live') return false;
        if (AD.aht === 'yes' && !(r.aht && r.aht.v === 'Yes')) return false;
        if (AD.aht === 'no' && !(r.aht && r.aht.v === 'No')) return false;
      }
      if (AD.brf && (r.briefing || {}).shared !== AD.brf) return false;
      if (q) {
        var hay = norm([r.id, r.agent, r.eid, r.customer, r.topic, r.auditor, r.tl].join(' '));
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  var SORTERS = {
    id: function (r) { return r.id; }, auditDate: function (r) { return r.auditDate; }, interactionDate: function (r) { return r.interactionDate; },
    auditor: function (r) { return norm(r.auditor); }, agent: function (r) { return norm(r.agent); }, eid: function (r) { return String(r.eid); },
    tl: function (r) { return norm(r.tl); }, customer: function (r) { return String(r.customer); }, topic: function (r) { return norm(r.topic); },
    type: function (r) { return r.type; }, aht: function (r) { return r.aht && r.aht.v === 'Yes' ? 1 : 0; }, briefing: function (r) { return (r.briefing || {}).shared; },
    submittedAt: function (r) { return r.submittedAt || ''; }, errors: function (r) { return C.errCount(r); }
  };
  function sortRows(list) {
    var f = SORTERS[AD.sort] || SORTERS.auditDate, d = AD.dir;
    return list.slice().sort(function (a, b) { var x = f(a), y = f(b); return x < y ? -d : x > y ? d : 0; });
  }
  function csvCell(v) { var s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function auditCsv(list) {
    var head = ['Audit ID', 'Audit Type', 'Audit Date', 'Interaction Date', 'Auditor Name', 'Auditor ID', 'Agent Name', 'Employee ID', 'Team Leader', 'Customer Number', 'Call Topic'];
    FIND.forEach(function (f) { head.push(f.label, f.label + ' Remarks'); });
    head.push('Briefing Shared', 'Briefing Remarks', 'High AHT Call', 'High AHT Reasons', 'High AHT Remarks', 'Submitted At');
    var lines = [head.map(csvCell).join(',')];
    list.forEach(function (r) {
      var row = [r.id, r.type === 'live' ? 'Live Call Audit' : 'Random Call Audit', r.auditDate, r.interactionDate, r.auditor, r.auditorId || r.auditor, r.agent, r.eid, r.tl, r.customer, r.topic];
      FIND.forEach(function (f) { var x = (r.findings || {})[f.k] || {}; row.push(x.v || '', x.r || ''); });
      row.push((r.briefing || {}).shared || '', (r.briefing || {}).r || '');
      var h = r.aht || {};
      row.push(r.type === 'live' ? (h.v || '') : 'n/a', (h.reasons || []).map(reasonLabel).join('; '), Object.keys(h.remarks || {}).map(function (k) { return reasonLabel(k) + ': ' + h.remarks[k]; }).join('; '), r.submittedAt || '');
      lines.push(row.map(csvCell).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }
  function downloadFile(name, text, mime) {
    var blob = new Blob([text], { type: mime }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function printReport(list) {
    var w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to print the report', 'err');
    var rowsHtml = list.map(function (r) {
      return '<tr><td>' + esc(r.id) + '</td><td>' + esc(r.auditDate) + '</td><td>' + esc(r.interactionDate) + '</td><td>' + esc(r.auditor) + '</td><td>' + esc(r.agent) + '</td><td>' + esc(r.eid) + '</td><td>' + esc(r.tl) + '</td><td>' + esc(r.customer) + '</td><td>' + esc(r.topic) + '</td><td>' + (r.type === 'live' ? 'Live' : 'Random') + '</td>' +
        FIND.map(function (f) { return '<td>' + esc((r.findings || {})[f.k] ? r.findings[f.k].v : '') + '</td>'; }).join('') +
        '<td>' + esc((r.briefing || {}).shared || '') + '</td><td>' + (r.type === 'live' ? esc((r.aht || {}).v || '') : 'n/a') + '</td><td>' + esc(fmtTime(r.submittedAt)) + '</td></tr>';
    }).join('');
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Mentor Audit Report</title><style>body{font-family:Arial,sans-serif;font-size:11px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 4px;text-align:left}h2{font-size:16px}</style></head><body>' +
      '<h2>Mentor Audit Report</h2><p>Generated ' + esc(new Date().toLocaleString('en-GB')) + ' · ' + list.length + ' audit(s)</p><table><thead><tr><th>Audit ID</th><th>Audit date</th><th>Interaction</th><th>Auditor</th><th>Agent</th><th>Emp ID</th><th>TL</th><th>Customer</th><th>Topic</th><th>Type</th>' +
      FIND.map(function (f) { return '<th>' + esc(f.label) + '</th>'; }).join('') + '<th>Briefing</th><th>High AHT</th><th>Submitted</th></tr></thead><tbody>' + rowsHtml + '</tbody></table><script>window.onload=function(){window.print();}<\/script></body></html>');
    w.document.close();
  }
  function auditDetail(r) {
    var f = FIND.map(function (x) {
      var it = (r.findings || {})[x.k] || {};
      return '<tr><td>' + esc(x.label) + '</td><td>' + errLabel(it.v) + '</td><td>' + (it.r ? esc(it.r) : '<span class="mut">–</span>') + '</td></tr>';
    }).join('');
    var h = r.aht || {};
    var aht = r.type !== 'live' ? '<p class="sm mut">Random call audit — High AHT section not applicable.</p>' :
      '<h4>High AHT Call: ' + esc(h.v || '–') + '</h4>' + (h.reasons && h.reasons.length ? '<ul>' + h.reasons.map(function (id) { return '<li><b>' + esc(reasonLabel(id)) + '</b>' + (id === 'others' && h.others ? ': ' + esc(h.others) : '') + (h.remarks && h.remarks[id] ? '<div class="sm">Remarks: ' + esc(h.remarks[id]) + '</div>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="sm mut">No reasons selected.</p>');
    return '<h3>Audit ' + esc(r.id) + '</h3>' +
      '<table class="kx-t ma-sum"><tbody>' +
      '<tr><th>Audit type</th><td>' + (r.type === 'live' ? 'Live Call Audit' : 'Random Call Audit') + '</td></tr>' +
      '<tr><th>Audit date</th><td>' + esc(fmtDay(r.auditDate)) + '</td></tr>' +
      '<tr><th>Interaction date</th><td>' + esc(fmtDay(r.interactionDate)) + '</td></tr>' +
      '<tr><th>Auditor</th><td>' + esc(r.auditor) + ' <span class="sm mut">(ID: ' + esc(r.auditorId || r.auditor) + ')</span></td></tr>' +
      '<tr><th>Agent</th><td>' + esc(r.agent) + ' · ' + esc(String(r.eid)) + '</td></tr>' +
      '<tr><th>Team Leader</th><td>' + esc(r.tl) + '</td></tr>' +
      '<tr><th>Customer number</th><td><b>' + esc(r.customer) + '</b></td></tr>' +
      '<tr><th>Call topic</th><td>' + esc(r.topic) + '</td></tr>' +
      '<tr><th>Submitted</th><td>' + esc(fmtTime(r.submittedAt)) + '</td></tr></tbody></table>' +
      '<h4>Findings</h4><div class="tw"><table class="kx-t"><thead><tr><th>Finding</th><th>Result</th><th>Remarks</th></tr></thead><tbody>' + f + '</tbody></table></div>' +
      '<h4>Briefing</h4><p>Shared: <b>' + esc((r.briefing || {}).shared || '–') + '</b>' + ((r.briefing || {}).r ? ' — ' + esc(r.briefing.r) : '') + '</p>' + aht +
      '<p class="sm mut">Audit trail: no edits have been made to this record.</p>';
  }

  function detailsTab(rows) {
    var mentors = A.MENTORS.slice(), tls = {}; rows.forEach(function (r) { if (r.tl) tls[r.tl] = 1; });
    var sel = function (id, val, opts) { return '<select id="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (val === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var list = filterAudits(rows), sorted = sortRows(list), pages = Math.max(1, Math.ceil(sorted.length / PAGE));
    if (AD.page > pages) AD.page = pages;
    var pageRows = sorted.slice((AD.page - 1) * PAGE, AD.page * PAGE);
    var h = '<div class="card ma-card"><div class="ma-filters ma-grid">' +
      '<label>Mentor ' + sel('adM', AD.mentor, [['', 'All Mentors']].concat(mentors.map(function (m) { return [m, m]; }))) + '</label>' +
      '<label>Search <input id="adQ" value="' + esc(AD.q) + '" placeholder="ID, agent, customer, topic"></label>' +
      '<label>Agent name <input id="adAg" value="' + esc(AD.agent) + '"></label>' +
      '<label>Employee ID <input id="adEid" inputmode="numeric" value="' + esc(AD.eid) + '"></label>' +
      '<label>Team Leader ' + sel('adTl', AD.tl, [['', 'All TLs']].concat(Object.keys(tls).sort().map(function (t) { return [t, t]; }))) + '</label>' +
      '<label>Audit type ' + sel('adT', AD.type, [['', 'All'], ['random', 'Random'], ['live', 'Live']]) + '</label>' +
      '<label>Error type ' + sel('adE', AD.err, [['', 'Any / all'], ['ce', 'CE Error'], ['emp', 'Empathy Error'], ['rtc', 'RTC Error'], ['csat', 'CSAT Error'], ['nfcr', 'NFCR Call']]) + '</label>' +
      '<label>High AHT ' + sel('adH', AD.aht, [['', 'All'], ['yes', 'Yes'], ['no', 'No'], ['na', 'Random (n/a)']]) + '</label>' +
      '<label>Briefing ' + sel('adB', AD.brf, [['', 'All'], ['Yes', 'Shared'], ['No', 'Not shared']]) + '</label>' +
      '<label>Audit date from <input type="date" id="adAf" value="' + esc(AD.aFrom) + '"></label><label>to <input type="date" id="adAt" value="' + esc(AD.aTo) + '"></label>' +
      '<label>Interaction from <input type="date" id="adIf" value="' + esc(AD.iFrom) + '"></label><label>to <input type="date" id="adIt" value="' + esc(AD.iTo) + '"></label>' +
      '</div><div class="ma-btns"><button class="btn ghost sm" data-madact="reset">Reset filters</button> <button class="btn sm" data-madact="csv">⬇ Export CSV</button> <button class="btn sm" data-madact="xls">⬇ Export Excel (.csv)</button> <button class="btn sm ghost" data-madact="print">🖨 Print report</button></div>' +
      '<p class="sm mut">' + sorted.length + ' audit(s) match · page ' + AD.page + ' of ' + pages + ' · Click a column header to sort · click an Audit ID for full details</p></div>';
    var th = function (key, label, cls) { return '<th class="' + (cls || '') + ' sortable" data-maso="' + key + '">' + label + (AD.sort === key ? (AD.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; };
    h += '<div class="tw ma-table"><table class="kx-t"><thead><tr>' +
      th('id', 'Audit ID') + th('auditDate', 'Audit Date') + th('interactionDate', 'Interaction Date') + th('auditor', 'Auditor Name') + th('agent', 'Agent Name') + th('eid', 'Emp ID') + th('tl', 'Team Leader') +
      th('customer', 'Customer No.') + th('topic', 'Call Topic') + th('type', 'Audit Type') +
      FIND.map(function (f) { return '<th>' + esc(f.label) + '</th>'; }).join('') +
      th('aht', 'High AHT') + th('briefing', 'Briefing') + th('submittedAt', 'Submitted') + '</tr></thead><tbody>' +
      (pageRows.length ? pageRows.map(function (r) {
        return '<tr><td><a href="#" data-maopen="' + esc(r.id) + '"><b>' + esc(r.id) + '</b></a></td><td>' + esc(fmtDay(r.auditDate)) + '</td><td>' + esc(fmtDay(r.interactionDate)) + '</td><td>' + esc(r.auditor) + '</td><td>' + esc(r.agent) + '</td><td>' + esc(String(r.eid)) + '</td><td class="sm">' + esc(r.tl) + '</td><td class="nowrap">' + (AD.revealed[r.id] ? esc(r.customer) : '<span title="Masked">' + esc(maskCust(r.customer)) + '</span> <button class="btn ghost sm" data-macust="' + esc(r.id) + '">Show</button>') + '</td><td class="sm">' + esc(r.topic) + '</td><td>' + (r.type === 'live' ? 'Live' : 'Random') + '</td>' +
          FIND.map(function (f) { return '<td>' + errLabel((r.findings || {})[f.k] && r.findings[f.k].v) + '</td>'; }).join('') +
          '<td>' + ahtLabel(r) + '</td><td>' + ((r.briefing || {}).shared === 'Yes' ? chip('Shared', 'g') : (r.briefing || {}).shared === 'No' ? chip('Not shared', 'o') : '–') + '</td><td class="sm nowrap">' + esc(fmtTime(r.submittedAt)) + '</td></tr>';
      }).join('') : '<tr><td colspan="' + (10 + FIND.length + 3) + '"><span class="mut">No audits match these filters.</span></td></tr>') +
      '</tbody></table></div>';
    h += '<div class="ma-btns"><button class="btn sm ghost" data-madpg="-1"' + (AD.page <= 1 ? ' disabled' : '') + '>← Prev</button> <button class="btn sm ghost" data-madpg="1"' + (AD.page >= pages ? ' disabled' : '') + '>Next →</button></div>';
    return { html: h, list: sorted };
  }

  function donut(parts) {
    var total = parts.reduce(function (s, p) { return s + p.value; }, 0), R = 42, C2 = 2 * Math.PI * R, off = 0;
    if (!total) return '<svg viewBox="0 0 120 120" class="ma-donut"><circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#e2e8f0" stroke-width="16"/><text x="60" y="64" text-anchor="middle" font-size="12">0</text></svg>';
    var segs = parts.filter(function (p) { return p.value > 0; }).map(function (p) {
      var len = (p.value / total) * C2, s = '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="' + p.color + '" stroke-width="16" stroke-dasharray="' + len.toFixed(2) + ' ' + (C2 - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 60 60)"/>';
      off += len; return s;
    }).join('');
    return '<svg viewBox="0 0 120 120" class="ma-donut" role="img" aria-label="Error distribution">' + segs + '<text x="60" y="64" text-anchor="middle" font-size="13" font-weight="700">' + total + '</text></svg>';
  }

  function overallTab(rows, targets) {
    var t = today(), mon = C.monthOf(t), pm = C.prevMonthOf(mon);
    var mf = AD.dMentor ? rows.filter(function (r) { return norm(r.auditor) === norm(AD.dMentor); }) : rows;
    var rg = AD.dFrom || AD.dTo ? [AD.dFrom || '0000-00-00', AD.dTo || '9999-12-31'] : [mon + '-01', t];
    var inR = mf.filter(function (r) { return r.auditDate >= rg[0] && r.auditDate <= rg[1]; });
    var monthRows = mf.filter(function (r) { return C.monthOf(r.auditDate) === mon; });
    var prevRows = mf.filter(function (r) { return C.monthOf(r.auditDate) === pm; });
    var sum = C.mentorSummary(mf, t, targetsOf(targets, mon));
    var summ = {}; sum.forEach(function (m) { summ[norm(m.name)] = m; });
    var tgtSum = 0, doneSum = 0; A.MENTORS.forEach(function (m) { var tv = targets[norm(m) + '|' + mon]; if (tv != null) { tgtSum += tv; doneSum += (summ[norm(m)] || {}).month || 0; } });
    var findingsTotal = inR.reduce(function (s, r) { return s + C.errCount(r); }, 0);
    var activeN = Object.keys(inR.reduce(function (o, r) { o[norm(r.auditor)] = 1; return o; }, {})).length;
    var h = '<div class="card ma-card"><div class="ma-filters ma-grid"><label>Mentor <select id="adDM"><option value="">All Mentors</option>' + A.MENTORS.map(function (m) { return '<option' + (norm(AD.dMentor) === norm(m) ? ' selected' : '') + ' value="' + esc(m) + '">' + esc(m) + '</option>'; }).join('') + '</select></label>' +
      '<label>From <input type="date" id="adDF" value="' + esc(AD.dFrom) + '"></label><label>To <input type="date" id="adDT" value="' + esc(AD.dTo) + '"></label>' +
      '<label>Recurring error threshold (consecutive audits) <input type="number" min="2" max="20" id="adTh" value="' + AD.threshold + '"></label></div>' +
      '<p class="sm mut">Filters apply to the whole dashboard. Empty dates = this month. Month-over-month and targets always use calendar months.</p></div>';
    h += '<h3 class="ma-sec">A. Overall KPI</h3><div class="ma-kpis">' +
      kpi('Total mentors', A.MENTORS.length, 'on the mentor list', COL.b) +
      kpi('Active mentors', activeN, 'audited in the range', COL.g) +
      kpi('Total audits', inR.length, 'in the range', COL.b) +
      kpi("Today's audits", rows.filter(function (r) { return r.auditDate === t && (!AD.dMentor || norm(r.auditor) === norm(AD.dMentor)); }).length, fmtDay(t), COL.g) +
      kpi('Monthly audits', monthRows.length, mon, COL.g) +
      kpi('Random call audits', inR.filter(function (r) { return r.type !== 'live'; }).length, 'in the range', COL.p) +
      kpi('Live call audits', inR.filter(function (r) { return r.type === 'live'; }).length, 'in the range', COL.p) +
      kpi('Agents audited', new Set(inR.map(function (r) { return String(r.eid); })).size, 'distinct Employee IDs', COL.b) +
      kpi('Target achievement', tgtSum ? pctTxt(C.pct(doneSum, tgtSum)) : '–', tgtSum ? doneSum + ' of ' + tgtSum + ' (' + mon + ')' : 'no targets set', COL.o) +
      kpi('Findings identified', findingsTotal, 'Yes answers (not unique agents)', COL.r) +
      '</div>';
    // B. mentor-wise
    var top = sum.filter(function (m) { return m.total > 0; })[0], maxT = Math.max(1, sum.reduce(function (s, m) { return Math.max(s, m.total); }, 0));
    h += '<h3 class="ma-sec">B. Mentor-wise performance</h3><div class="card ma-card"><div class="tw"><table class="kx-t"><thead><tr><th>Mentor</th><th class="num">Total</th><th class="num">Random</th><th class="num">Live</th><th class="num">Monthly target</th><th class="num">Achievement</th><th class="num">Prev. month</th><th class="num">This month</th><th class="num">Growth</th><th>Comparison</th><th>Set target (' + mon + ')</th></tr></thead><tbody>' +
      A.MENTORS.map(function (m) {
        var s = summ[norm(m)] || { total: 0, random: 0, live: 0, month: 0, prevMonth: 0, growth: null, achievement: null, target: null };
        var tv = targets[norm(m) + '|' + mon];
        var badges = (top && norm(top.name) === norm(m) ? ' ' + chip('Top', 'g') : '') + (tv != null && s.achievement != null && s.achievement < 100 ? ' ' + chip('Below target', 'r') : '');
        return '<tr><td><b>' + esc(m) + '</b>' + badges + '</td><td class="num">' + s.total + '</td><td class="num">' + s.random + '</td><td class="num">' + s.live + '</td><td class="num">' + (tv == null ? '<span class="mut">not set</span>' : tv) + '</td>' +
          '<td class="num">' + pctTxt(s.achievement) + bar(s.achievement || 0, s.achievement != null && s.achievement < 100 ? COL.r : COL.g) + '</td><td class="num">' + s.prevMonth + '</td><td class="num">' + s.month + '</td><td class="num">' + growthTxt(s.growth) + '</td>' +
          '<td style="min-width:110px">' + bar(C.pct(s.total, maxT), COL.b) + '</td>' +
          '<td><span class="ma-tgt"><input type="number" min="0" max="10000" value="' + (tv == null ? '' : tv) + '" data-matgt="' + esc(m) + '" aria-label="Monthly target for ' + esc(m) + '"><button class="btn sm" data-madact="tgt" data-mentor="' + esc(m) + '">Save</button></span></td></tr>';
      }).join('') + '</tbody></table></div><p class="sm mut">Top = most audits in the range. Below target = achievement under 100 % for this month. Achievement = completed ÷ target × 100.</p></div>';
    // C. error analysis
    var counts = FIND.map(function (f) { return { label: f.label, key: f.k, value: inR.filter(function (r) { return (r.findings || {})[f.k] && r.findings[f.k].v === 'Yes'; }).length }; });
    var uniq = FIND.map(function (f) { var s = {}; inR.forEach(function (r) { if ((r.findings || {})[f.k] && r.findings[f.k].v === 'Yes') s[r.eid] = 1; }); return Object.keys(s).length; });
    var COLS = [COL.r, COL.o, COL.b, COL.p, '#0d9488'];
    h += '<h3 class="ma-sec">C. Error analysis</h3><div class="card ma-card"><div class="ma-two">' + donut(counts.map(function (c, i) { return { value: c.value, color: COLS[i] }; })) +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Finding</th><th class="num">Findings (Yes)</th><th class="num">Unique agents</th><th class="num">Previous month</th><th class="num">This month</th><th class="num">Change</th></tr></thead><tbody>' +
      FIND.map(function (f, i) {
        var pmC = prevRows.filter(function (r) { return (r.findings || {})[f.k] && r.findings[f.k].v === 'Yes'; }).length, cmC = monthRows.filter(function (r) { return (r.findings || {})[f.k] && r.findings[f.k].v === 'Yes'; }).length;
        return '<tr><td><span class="ma-dot" style="background:' + COLS[i] + '"></span>' + esc(f.label) + '</td><td class="num">' + counts[i].value + '</td><td class="num">' + uniq[i] + '</td><td class="num">' + pmC + '</td><td class="num">' + cmC + '</td><td class="num">' + growthTxt(growth0(cmC, pmC)) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    h += '<h4>Mentor-wise error trend</h4><div class="tw"><table class="kx-t"><thead><tr><th>Mentor</th>' + FIND.map(function (f) { return '<th class="num">' + esc(f.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      A.MENTORS.map(function (m) { return '<tr><td>' + esc(m) + '</td>' + FIND.map(function (f) { return '<td class="num">' + inR.filter(function (r) { return norm(r.auditor) === norm(m) && (r.findings || {})[f.k] && r.findings[f.k].v === 'Yes'; }).length + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    var tlMap = {}; inR.forEach(function (r) { var k = r.tl || '—'; tlMap[k] = tlMap[k] || { n: 0, audits: 0 }; tlMap[k].audits++; tlMap[k].n += C.errCount(r); });
    h += '<h4>Team Leader-wise error trend</h4><div class="tw"><table class="kx-t"><thead><tr><th>Team Leader</th><th class="num">Audits</th><th class="num">Findings (Yes)</th><th class="num">Findings per audit</th></tr></thead><tbody>' +
      (Object.keys(tlMap).length ? Object.keys(tlMap).sort(function (a, b) { return tlMap[b].n - tlMap[a].n; }).map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="num">' + tlMap[k].audits + '</td><td class="num">' + tlMap[k].n + '</td><td class="num">' + (tlMap[k].audits ? (tlMap[k].n / tlMap[k].audits).toFixed(2) : '–') + '</td></tr>'; }).join('') : '<tr><td colspan="4" class="mut">No audits in the range.</td></tr>') + '</tbody></table></div>';
    var rec = C.recurring(inR, AD.threshold);
    h += '<h4>Agent-wise recurring errors (same finding in ' + AD.threshold + '+ consecutive audits)</h4>' +
      (rec.length ? '<div class="tw"><table class="kx-t"><thead><tr><th>Agent</th><th>Employee ID</th><th>Finding</th><th class="num">Consecutive</th><th>Flag</th></tr></thead><tbody>' + rec.slice(0, 100).map(function (x) { return '<tr><td>' + esc(x.agent) + '</td><td>' + esc(String(x.eid)) + '</td><td>' + esc(x.label) + '</td><td class="num">' + x.run + '</td><td>' + chip('Coaching needed', 'o') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="sm mut">No agent has hit the threshold in this range.</p>');
    h += '</div>';
    // D. High AHT
    var live = inR.filter(function (r) { return r.type === 'live'; }), ahtYes = live.filter(function (r) { return r.aht && r.aht.v === 'Yes'; });
    var reasonCount = AHT.map(function (a) { return { id: a.id, label: a.label, n: ahtYes.filter(function (r) { return (r.aht.reasons || []).indexOf(a.id) >= 0; }).length }; });
    var totalSel = reasonCount.reduce(function (s, x) { return s + x.n; }, 0);
    h += '<h3 class="ma-sec">D. High AHT analysis</h3><div class="card ma-card"><p class="sm">Live audits: <b>' + live.length + '</b> · High AHT calls: <b>' + ahtYes.length + '</b> (' + pctTxt(C.pct(ahtYes.length, live.length)) + ')</p>' +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Reason</th><th class="num">Count</th><th class="num">Share of reasons</th><th>Distribution</th></tr></thead><tbody>' +
      reasonCount.map(function (x) { var p = C.pct(x.n, totalSel); return '<tr><td>' + esc(x.label) + '</td><td class="num">' + x.n + '</td><td class="num">' + pctTxt(p) + '</td><td style="min-width:140px">' + bar(p || 0, COL.o) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h4>Mentor-wise High AHT reporting</h4><div class="tw"><table class="kx-t"><thead><tr><th>Mentor</th><th class="num">Live audits</th><th class="num">High AHT</th><th class="num">Rate</th></tr></thead><tbody>' +
      A.MENTORS.map(function (m) { var l = live.filter(function (r) { return norm(r.auditor) === norm(m); }), y = l.filter(function (r) { return r.aht && r.aht.v === 'Yes'; }).length; return '<tr><td>' + esc(m) + '</td><td class="num">' + l.length + '</td><td class="num">' + y + '</td><td class="num">' + pctTxt(C.pct(y, l.length)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    var ag = {}; ahtYes.forEach(function (r) { ag[r.eid] = ag[r.eid] || { name: r.agent, n: 0 }; ag[r.eid].n++; });
    var rep = Object.keys(ag).filter(function (k) { return ag[k].n >= 2; }).sort(function (a, b) { return ag[b].n - ag[a].n; });
    h += '<h4>Agent-wise recurring High AHT (2+ calls)</h4>' + (rep.length ? '<ul class="ma-list">' + rep.map(function (k) { return '<li><b>' + esc(ag[k].name) + '</b> · ' + esc(k) + ' — ' + ag[k].n + ' High AHT calls</li>'; }).join('') + '</ul>' : '<p class="sm mut">No agent has 2 or more High AHT calls in this range.</p>') + '</div>';
    // E. briefing
    var shared = inR.filter(function (r) { return (r.briefing || {}).shared === 'Yes'; }).length, notS = inR.filter(function (r) { return (r.briefing || {}).shared === 'No'; }).length;
    h += '<h3 class="ma-sec">E. Briefing compliance</h3><div class="card ma-card"><div class="ma-kpis">' +
      kpi('Briefings shared', shared, 'in the range', COL.g) + kpi('Not shared', notS, 'in the range', COL.r) + kpi('Compliance', pctTxt(C.pct(shared, shared + notS)), 'shared ÷ (shared + not shared)', COL.b) + '</div>' +
      '<div class="tw"><table class="kx-t"><thead><tr><th>Mentor</th><th class="num">Shared</th><th class="num">Not shared</th><th class="num">Compliance</th></tr></thead><tbody>' +
      A.MENTORS.map(function (m) { var l = inR.filter(function (r) { return norm(r.auditor) === norm(m); }), s1 = l.filter(function (r) { return (r.briefing || {}).shared === 'Yes'; }).length, n1 = l.length - s1; return '<tr><td>' + esc(m) + '</td><td class="num">' + s1 + '</td><td class="num">' + n1 + '</td><td class="num">' + pctTxt(C.pct(s1, l.length)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    var ab = {}; inR.forEach(function (r) { var k = String(r.eid); ab[k] = ab[k] || { name: r.agent, s: 0, n: 0 }; ab[k].n++; if ((r.briefing || {}).shared === 'Yes') ab[k].s++; });
    var abk = Object.keys(ab).sort(function (a, b) { return (ab[a].n - ab[a].s) - (ab[b].n - ab[b].s) || ab[b].n - ab[a].n; }).slice(0, 50);
    h += '<h4>Agent-wise briefing history (most not-shared first, top 50)</h4><div class="tw"><table class="kx-t"><thead><tr><th>Agent</th><th>Employee ID</th><th class="num">Audits</th><th class="num">Shared</th><th class="num">Not shared</th></tr></thead><tbody>' +
      (abk.length ? abk.map(function (k) { return '<tr><td>' + esc(ab[k].name) + '</td><td>' + esc(k) + '</td><td class="num">' + ab[k].n + '</td><td class="num">' + ab[k].s + '</td><td class="num">' + (ab[k].n - ab[k].s) + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="mut">No audits in the range.</td></tr>') + '</tbody></table></div></div>';
    return h;
  }
  function growth0(c, p) { return C.growth(c, p); }
  function targetsOf(targets, mon) { var o = {}; Object.keys(targets).forEach(function (k) { var p = k.split('|'); if (p[1] === mon) o[p[0]] = targets[k]; }); return o; }

  G.pages.maudit = async function (arg) {
    var viewer = !!(G.isMentorViewer && G.isMentorViewer()); // two supervisors: view only
    document.body.classList.toggle('ma-viewer', viewer);
    if (!viewer && (!G.user || G.user.role !== 'admin')) return '<div class="empty card">Only the admin can open Mentor\'s Audit.</div>';
    if (arg === 'dash' || arg === 'det') AD.tab = arg;
    var h = '<div class="page-title"><h2>Mentor\'s Audit</h2><span class="chip p">' + (AD.tab === 'dash' ? 'Overall Audit Dashboard' : 'Audit Details') + '</span></div>';
    h += '<div class="dt-tabs"><button class="btn sm' + (AD.tab === 'det' ? '' : ' ghost') + '" data-madtab="det">Audit Details</button> <button class="btn sm' + (AD.tab === 'dash' ? '' : ' ghost') + '" data-madtab="dash">Overall Audit Dashboard</button></div>';
    var ok = viewer || await G.F.ensureKey();
    if (!ok) return h + '<div class="banner">Admin key needed to read the mentor audits.</div>';
    var rows, targets = {};
    try { rows = await adminRows(); } catch (e) { return h + banner('bad', errTxt(e)); }
    try { (await readAs('mtgt')).forEach(function (r) { targets[norm(r.mentor) + '|' + r.month] = +r.target; }); } catch (e) { h += banner('', 'Targets could not be loaded: ' + errTxt(e)); }
    if (AD.tab === 'dash') return h + overallTab(rows, targets);
    var d = detailsTab(rows);
    return h + d.html;
  };

  /* ================= MENTOR: My Audit (details for agent briefing) ================= */
  var MYA = { reveal: {} };
  function myMask(n) { var s = String(n == null ? '' : n); return s.length > 4 ? '\u2022\u2022\u2022\u2022' + s.slice(-4) : s; }
  G.pages.myaudit = async function () {
    if (!G.user || G.user.role !== 'mentor') return '<div class="empty card">This page is not for your login.</div>';
    var rows;
    try { rows = await S.list('ma', { sup: true }); } catch (e) { return banner('bad', 'Could not load your audits: ' + errTxt(e)); }
    var me = norm(G.user.name);
    rows = rows.filter(function (r) { return norm(r.auditor) === me; }).sort(function (a, b) {
      return String(b.interactionDate || '').localeCompare(String(a.interactionDate || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    var h = '<div class="page-title"><h2>My Audit</h2><span class="chip p">' + esc(G.user.name) + '</span><span class="chip c">' + rows.length + ' audits</span></div>';
    h += '<p class="sm mut">Use these details to brief each agent. Only findings marked Yes need action. The Customer Number is hidden; tap Show to see it.</p>';
    if (!rows.length) return h + '<div class="empty card">No audits yet.</div>';
    rows.slice(0, 200).forEach(function (r) { h += myAuditCard(r); });
    return h;
  };
  function myAuditCard(r) {
    var f = r.findings || {}, cid = String(r.id || ''), shown = !!MYA.reveal[cid];
    var errs = FIND.filter(function (x) { return f[x.k] && f[x.k].v === 'Yes'; });
    var list = errs.length ? errs.map(function (x) { return '<li><b>' + esc(x.label) + '</b>' + (f[x.k].r ? ': ' + esc(f[x.k].r) : '') + '</li>'; }).join('') : '<li class="mut">No errors found</li>';
    var brf = r.briefing || {};
    var brfTxt = brf.shared === 'No' ? '<b style="color:' + COL.r + '">Not shared</b>' + (brf.r ? ' · ' + esc(brf.r) : '') : (brf.shared === 'Yes' ? 'Shared' : '–');
    var ah = r.aht || {};
    var aht = (r.type === 'live' && ah.v === 'Yes') ? '<div class="sm">High AHT: ' + esc((ah.reasons || []).map(reasonLabel).join(', ') || '–') + (ah.others ? ' · ' + esc(ah.others) : '') + '</div>' : '';
    return '<div class="card ma-brief"><div class="ma-brief-h"><b>' + esc(r.agent || '–') + '</b> <span class="sm mut">' + esc(r.eid || '') + ' · TL ' + esc(r.tl || '–') + '</span></div>' +
      '<div class="sm mut">' + esc(r.topic || '–') + ' · ' + (r.type === 'live' ? 'Live call' : 'Random call') + '</div>' +
      '<div class="sm">Interaction ' + esc(fmtDay(r.interactionDate)) + ' · Audited ' + esc(fmtDay(r.auditDate)) + ' · Customer ' + (r.customer ? (shown ? esc(r.customer) : esc(myMask(r.customer))) : '–') +
      (r.customer ? ' <button class="btn sm ghost" data-mycust="' + esc(cid) + '">' + (shown ? 'Hide' : 'Show') + '</button>' : '') + '</div>' +
      '<ul class="ma-brief-l">' + list + '</ul><div class="sm">Briefing: ' + brfTxt + '</div>' + aht +
      '<div class="sm mut">Audit ID ' + esc(cid) + '</div></div>';
  }

  /* ---- admin events ---- */
  function parseThreshold(v) { var n = parseInt(v, 10); return isNaN(n) ? 3 : Math.max(2, Math.min(20, n)); }
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-madtab]'))) { location.hash = '#/maudit/' + el.dataset.madtab; return; }
    if ((el = e.target.closest('[data-mycust]'))) { var mk = el.dataset.mycust; MYA.reveal[mk] = !MYA.reveal[mk]; G.renderView(); return; }
    if ((el = e.target.closest('[data-mdf]'))) {
      MD.preset = el.dataset.mdf; if (MD.preset !== 'custom') { MD.from = ''; MD.to = ''; } G.renderView(); return;
    }
    if ((el = e.target.closest('[data-mdg]'))) { MD.gran = el.dataset.mdg; G.renderView(); return; }
    if ((el = e.target.closest('[data-mdopen]'))) { var k = el.dataset.mdopen; MD.open = MD.open === k ? '' : k; G.renderView(); return; }
    if ((el = e.target.closest('[data-maso]'))) { var key = el.dataset.maso; if (AD.sort === key) AD.dir = -AD.dir; else { AD.sort = key; AD.dir = key === 'id' || key === 'agent' || key === 'auditor' ? 1 : -1; } G.renderView(); return; }
    if ((el = e.target.closest('[data-madpg]'))) { AD.page = Math.max(1, AD.page + (+el.dataset.madpg)); G.renderView(); return; }
    if ((el = e.target.closest('[data-macust]'))) { var cid = el.dataset.macust; AD.revealed[cid] = !AD.revealed[cid]; G.renderView(); return; }
    if ((el = e.target.closest('[data-maopen]'))) {
      e.preventDefault();
      readAs('ma').then(function (rows) {
        var r = rows.filter(function (x) { return x.id === el.dataset.maopen; })[0];
        if (!r) return toast('Audit not found', 'err');
        G.modal(auditDetail(r), 'ma-modal');
      }).catch(function (err) { toast(errTxt(err), 'err'); });
      return;
    }
    if ((el = e.target.closest('[data-madact]'))) {
      var act = el.dataset.madact;
      if (act === 'reset') { AD.mentor = AD.q = AD.agent = AD.eid = AD.tl = AD.type = AD.err = AD.aFrom = AD.aTo = AD.iFrom = AD.iTo = AD.aht = AD.brf = ''; AD.page = 1; G.renderView(); return; }
      if (act === 'csv' || act === 'xls' || act === 'print') {
        readAs('ma').then(function (rows) {
          var list = sortRows(filterAudits(rows));
          if (!list.length) return toast('Nothing to export for these filters', 'err');
          if (act === 'print') return printReport(list);
          downloadFile('mentor-audits-' + today() + '.csv', auditCsv(list), 'text/csv;charset=utf-8');
        }).catch(function (err) { toast(errTxt(err), 'err'); });
        return;
      }
      if (act === 'tgt') {
        var mentor = el.dataset.mentor, inp = document.querySelector('[data-matgt="' + mentor.replace(/"/g, '') + '"]'), v = inp ? parseInt(inp.value, 10) : NaN;
        if (isNaN(v) || v < 0) return toast('Type a whole number target (0 or more)', 'err');
        S.add('mtgt', { mentor: mentor, month: C.monthOf(today()), target: v, setBy: 'admin', updatedAt: new Date().toISOString() }).then(function () {
          toast('Target saved for ' + mentor, 'ok'); G.renderView();
        }).catch(function (err) { toast('Target not saved: ' + errTxt(err), 'err'); });
        return;
      }
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('[data-mdfrom]')) { MD.from = t.value; MD.preset = 'custom'; G.renderView(); return; }
    if (t.matches('[data-mdto]')) { MD.to = t.value; MD.preset = 'custom'; G.renderView(); return; }
    if (t.id === 'adDM') { AD.dMentor = t.value; G.renderView(); return; }
    if (t.id === 'adDF') { AD.dFrom = t.value; G.renderView(); return; }
    if (t.id === 'adDT') { AD.dTo = t.value; G.renderView(); return; }
    if (t.id === 'adTh') { AD.threshold = parseThreshold(t.value); G.renderView(); return; }
    var map = { adM: 'mentor', adTl: 'tl', adT: 'type', adE: 'err', adH: 'aht', adB: 'brf', adAf: 'aFrom', adAt: 'aTo', adIf: 'iFrom', adIt: 'iTo', adAg: 'agent', adEid: 'eid', adQ: 'q' };
    if (map[t.id]) { AD[map[t.id]] = t.value; AD.page = 1; G.renderView(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.target.id === 'adQ' || e.target.id === 'adAg' || e.target.id === 'adEid')) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  // mentor topic suggestions: the topics this mentor used before
  var _renderMentorTopics = null;
  window.GxMAudit = { MA: MA, AD: AD, filterAudits: filterAudits, auditCsv: auditCsv };
})();
