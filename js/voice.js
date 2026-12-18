/* voice.js - EMPLOYEE VOICE: feedback / concerns / suggestions (the old Google Form, now a menu).
 * Agents and admins can submit (agents' name + ID are filled in automatically, or they can tick "anonymous").
 * Only the ADMIN can read the answers (tab "Responses"). Saved to the Google Sheet tab "employee_voice". */
(function () {
  'use strict';
  var G = window.GX, S = window.GxStore, esc = G.esc, $ = G.$, toast = G.toast, F = G.F;
  function formUrl() { return (G.cfg && G.cfg.voiceFormUrl) || 'https://forms.gle/2TCAytryY2np4Bv48'; }
  var SUPS = ['Mohammad Sabbir Hossain', 'Md Zahidul Islam Siam', 'Mohammad Imam Hossain', 'Sanjida Islam Tinny', 'Fahad Hridoy', 'Nusrat Jahan Tamanna', 'Antar Das', 'Md Ariful Islam Niloy', 'Sattazit Gosh', 'Shajjadul Rhythm', 'Faria Sharmin Etu'];
  var SEV = [['Low (general suggestion or feedback)', 'Low', 'g'], ['Medium (requires attention)', 'Medium', 'y'], ['High (requires prompt intervention)', 'High', 'o'], ['Critical (immediate attention required)', 'Critical', 'r']];
  var AREAS = ['Team Leader', 'Quality Assurance', 'Training', 'RTM'];
  var tab = 'form', sevFilter = '', rows = null, done = false, err = '';

  function radios(name, items, req) {
    return '<div class="ev-opts" data-name="' + name + '">' + items.map(function (x) {
      var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x;
      return '<label class="ev-pill"><input type="radio" name="' + name + '" value="' + esc(v) + '"><span>' + esc(l) + '</span></label>';
    }).join('') + '</div>';
  }
  function scale(name, lo, hi) {
    return '<div class="ev-scale" data-name="' + name + '">' + (lo ? '<small>' + esc(lo) + '</small>' : '') + [1, 2, 3, 4, 5].map(function (n) {
      return '<label class="ev-dot"><input type="radio" name="' + name + '" value="' + n + '"><span>' + n + '</span></label>';
    }).join('') + (hi ? '<small>' + esc(hi) + '</small>' : '') + '</div>';
  }
  function q(no, text, inner, req, id) {
    return '<div class="ev-q" data-q="' + (id || '') + '"><div class="ev-t"><b>' + no + '.</b> ' + esc(text) + (req ? ' <span class="req">*</span>' : '') + '</div>' + inner + '</div>';
  }
  function me() { return G.user.role === 'agent' ? (G.db.agents.filter(function (a) { return a.eid === G.user.eid; })[0] || { eid: G.user.eid, name: '' }) : { eid: '', name: '' }; }

  function formHtml() {
    var a = me(), isAg = G.user.role === 'agent';
    var h = '<div class="card glass ev-intro"><h3>📢 Employee Voice</h3><p>Your voice matters! A better workplace begins with listening to our employees. Share your workplace experience, highlight concerns, give ideas and recommendations, ask for Management support, or submit feedback <b>anonymously</b> if you prefer.</p>' +
      '<p class="sm mut">All submissions are handled with appropriate confidentiality and reviewed by the concerned team. <b>Together, let’s build a better workplace!</b></p>' +
      '<a class="btn sm ghost" href="' + esc(formUrl()) + '" target="_blank" rel="noopener">Open the original Google Form ↗</a></div>';
    h += F.storeBanner();
    if (done) { done = false; h += '<div class="banner info">✅ Thank you! Your feedback was submitted.</div>'; }
    h += '<form id="evForm" class="card ev-form" novalidate>';
    h += '<label class="ev-anon"><input type="checkbox" id="evAnon"> <span><b>Submit anonymously</b><br><small>Your Employee ID and name will not be saved.</small></span></label>';
    h += '<div id="evId">' +
      q(1, 'Employee ID', '<input id="evEid" inputmode="numeric" value="' + esc(a.eid) + '"' + (isAg ? ' readonly' : '') + ' placeholder="2030…">', true, 'eid') +
      q(2, 'Full Name', '<input id="evName" value="' + esc(a.name) + '"' + (isAg && a.name ? ' readonly' : '') + ' placeholder="Your full name">', true, 'name') + '</div>';
    h += q(3, 'Supervisor Name', '<select id="evSup">' + F.opts(SUPS, a.tl, 'Choose…') + '<option>Other</option></select><input id="evSupOther" hidden placeholder="Type the supervisor’s name">', true, 'supervisor');
    h += q(4, 'How satisfied were you with your team leader?', scale('tlSat', 'Not very', 'Very much'), true, 'tlSat');
    h += q(5, 'Do you feel you have equal opportunities for learning and career development?', radios('equalOpp', ['Yes', 'No', 'Maybe']), true, 'equalOpp');
    h += q(6, 'How would you classify your concern?', radios('severity', SEV), true, 'severity');
    h += q(7, 'Is this concern related to a specific individual, team, or department?', radios('specific', ['Yes', 'No', 'Maybe']), true, 'specific');
    h += q(8, 'Please describe your feedback, concern, or complaint in detail.', '<textarea id="evFeedback" rows="5" maxlength="1400" placeholder="Write here…"></textarea>', true, 'feedback');
    h += q(9, 'Which area or individual is involved?', '<div class="ev-opts" id="evAreas">' + AREAS.map(function (x) { return '<label class="ev-pill"><input type="checkbox" value="' + esc(x) + '"><span>' + esc(x) + '</span></label>'; }).join('') + '</div><input id="evAreaDetail" placeholder="Name of the person (optional)">', true, 'areas');
    h += q(10, 'Have you previously reported this concern to anyone?', radios('reported', ['Yes', 'No', 'Maybe']), true, 'reported');
    h += q(11, 'If yes, whom did you approach and what was the outcome?', '<textarea id="evReportedTo" rows="2" maxlength="800"></textarea>', false);
    h += q(12, 'What action or support do you expect from Management?', '<textarea id="evExpected" rows="3" maxlength="1000"></textarea>', true, 'expected');
    h += q(13, 'How satisfied are you with the current workplace environment?', scale('envSat', 'Not very', 'Very much'), true, 'envSat');
    h += q(14, 'Do you have any recommendations to improve our workplace?', '<textarea id="evRecommend" rows="3" maxlength="1000"></textarea>', false);
    h += '<div id="evContact">' + q(15, 'Would you like Management to contact you regarding this submission?', radios('contactMe', ['Yes', 'No']), true, 'contactMe') + '</div>';
    h += q(16, 'Are you satisfied with the organization’s policies and practices?', radios('policies', ['Yes', 'No', 'Maybe']), true, 'policies');
    h += q(17, 'Is there anything that discourages or demotivates you at work?', '<textarea id="evDemo" rows="3" maxlength="1000"></textarea>', false);
    h += q(18, 'Would you recommend this organization as a good place to work?', scale('orgRec', 'Not at all', 'Definitely'), true, 'orgRec');
    h += q(19, 'Any additional comments / requests?', '<textarea id="evComments" rows="3" maxlength="1000"></textarea>', false);
    h += '<label class="ev-anon" data-q="declaration"><input type="checkbox" id="evDecl"> <span><b>Declaration</b> <span class="req">*</span><br><small>I confirm that the information is accurate to the best of my knowledge, and I understand the organization will review this submission appropriately.</small></span></label>';
    h += '<div id="evErr"></div><button class="btn primary block" type="submit" id="evSubmit">Submit feedback</button></form>';
    return h;
  }

  function val(name) { var e = document.querySelector('#evForm input[name="' + name + '"]:checked'); return e ? e.value : ''; }
  function collect() {
    var anon = $('#evAnon').checked, sup = $('#evSup').value === 'Other' ? $('#evSupOther').value.trim() : $('#evSup').value;
    return {
      anonymous: anon ? 'Yes' : 'No', eid: anon ? '' : $('#evEid').value.trim(), name: anon ? '' : $('#evName').value.trim(), supervisor: sup,
      tlSat: val('tlSat'), equalOpp: val('equalOpp'), severity: val('severity'), specific: val('specific'), feedback: $('#evFeedback').value.trim(),
      areas: Array.prototype.map.call(document.querySelectorAll('#evAreas input:checked'), function (x) { return x.value; }), areaDetail: $('#evAreaDetail').value.trim(),
      reported: val('reported'), reportedTo: $('#evReportedTo').value.trim(), expected: $('#evExpected').value.trim(), envSat: val('envSat'),
      recommend: $('#evRecommend').value.trim(), contactMe: anon ? 'No (anonymous)' : val('contactMe'), policies: val('policies'),
      demotivates: $('#evDemo').value.trim(), orgRec: val('orgRec'), comments: $('#evComments').value.trim(), declaration: $('#evDecl').checked ? 'Yes' : ''
    };
  }
  function check(d) {
    var miss = [];
    function need(ok, id) { var el = document.querySelector('[data-q="' + id + '"]'); if (el) el.classList.toggle('bad', !ok); if (!ok) miss.push(id); }
    if (d.anonymous !== 'Yes') { need(!!d.eid, 'eid'); need(!!d.name, 'name'); need(!!d.contactMe, 'contactMe'); }
    need(!!d.supervisor, 'supervisor'); need(!!d.tlSat, 'tlSat'); need(!!d.equalOpp, 'equalOpp'); need(!!d.severity, 'severity'); need(!!d.specific, 'specific');
    need(!!d.feedback, 'feedback'); need(d.areas.length > 0, 'areas'); need(!!d.reported, 'reported'); need(!!d.expected, 'expected'); need(!!d.envSat, 'envSat');
    need(!!d.policies, 'policies'); need(!!d.orgRec, 'orgRec'); need(!!d.declaration, 'declaration');
    return miss;
  }
  async function submit() {
    var d = collect(), miss = check(d), box = $('#evErr');
    if (miss.length) { box.innerHTML = '<div class="banner bad">Please fill the highlighted questions.</div>'; var f = document.querySelector('.ev-q.bad,.ev-anon.bad'); if (f) f.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    box.innerHTML = ''; var b = $('#evSubmit'); b.disabled = true; b.textContent = 'Sending…';
    try { var r = await S.add('ev', d); if (r && r.ok === false) throw new Error(r.error); done = true; G.renderView(); window.scrollTo(0, 0); }
    catch (e) { b.disabled = false; b.textContent = 'Submit feedback'; box.innerHTML = F.errBox(e); }
  }

  /* ---------- admin: responses ---------- */
  function sevOf(r) { return SEV.filter(function (s) { return s[0] === r.severity; })[0] || ['', r.severity || '–', 'n']; }
  function dt(s) { return String(s || '').slice(0, 16).replace('T', ' '); }
  function respHtml() {
    var h = F.storeBanner();
    if (rows === null) return h + '<div class="empty">Loading…</div>';
    if (rows.error) return h + F.errBox(rows.error);
    var L = rows.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var cnt = {}; SEV.forEach(function (s) { cnt[s[0]] = 0; }); L.forEach(function (r) { if (cnt[r.severity] != null) cnt[r.severity]++; });
    var avg = function (k) { var v = L.map(function (r) { return Number(r[k]); }).filter(function (x) { return x >= 1; }); return v.length ? (v.reduce(function (a, b) { return a + b; }, 0) / v.length).toFixed(2) : '–'; };
    h += '<div class="stat-row"><div class="stat"><b>' + L.length + '</b><span>Responses</span></div><div class="stat"><b>' + avg('tlSat') + '</b><span>Avg TL satisfaction</span></div><div class="stat"><b>' + avg('envSat') + '</b><span>Avg workplace</span></div><div class="stat"><b>' + avg('orgRec') + '</b><span>Avg recommend</span></div></div>';
    h += '<div class="chips ev-chips"><button class="chip ' + (!sevFilter ? 'p' : '') + '" data-evsev="">All ' + L.length + '</button>' + SEV.map(function (s) { return '<button class="chip ' + (sevFilter === s[0] ? 'p' : '') + '" data-evsev="' + esc(s[0]) + '">' + s[1] + ' ' + cnt[s[0]] + '</button>'; }).join('') + '</div>';
    var V = L.filter(function (r) { return !sevFilter || r.severity === sevFilter; });
    if (!V.length) return h + '<div class="empty card">No responses yet.</div>';
    h += V.map(function (r) {
      var s = sevOf(r), who = r.anonymous === 'Yes' ? '🕶️ Anonymous' : esc(r.name) + ' <span class="mut sm">' + esc(r.eid) + '</span>';
      function row(k, v) { return v ? '<p class="ev-r"><span>' + esc(k) + '</span>' + esc(v) + '</p>' : ''; }
      return '<details class="card glass ev-card sev-' + s[2] + '"' + (s[2] === 'r' ? ' open' : '') + '><summary><span class="chip sev-' + s[2] + '">' + esc(s[1]) + '</span> <b>' + who + '</b> <span class="mut sm">→ ' + esc(r.supervisor) + ' · ' + esc(r.areas) + ' · ' + dt(r.createdAt) + '</span></summary>' +
        row('Feedback / concern', r.feedback) + row('Area / individual', r.areas + (r.areaDetail ? ' — ' + r.areaDetail : '')) + row('Expected from Management', r.expected) +
        row('Specific individual/team/dept?', r.specific) + row('Reported before?', r.reported + (r.reportedTo ? ' — ' + r.reportedTo : '')) +
        row('Satisfaction: team leader / workplace / recommend (1-5)', r.tlSat + ' / ' + r.envSat + ' / ' + r.orgRec) + row('Equal opportunities', r.equalOpp) + row('Policies satisfied', r.policies) +
        row('Demotivates', r.demotivates) + row('Recommendations', r.recommend) + row('Comments', r.comments) + row('Contact the employee?', r.contactMe) +
        '<p style="text-align:right"><button class="btn sm danger" data-evdel="' + esc(r.id) + '">Delete</button></p></details>';
    }).join('');
    return h;
  }
  async function load() {
    if (!(await F.ensureKey())) { rows = { error: 'Admin key needed.' }; redraw(); return; }
    try { rows = await S.list('ev', { admin: true }); } catch (e) { rows = { error: e.message || String(e) }; }
    redraw();
  }
  function redraw() { var b = $('#evBox'); if (b && tab === 'resp') b.innerHTML = respHtml(); }

  G.pages.voice = function () {
    var admin = G.user.role === 'admin';
    var h = '<div class="page-title"><h2>Employee Voice</h2></div>';
    if (admin) h += '<div class="tabs"><button class="' + (tab === 'form' ? 'on' : '') + '" data-evtab="form">Submit feedback</button><button class="' + (tab === 'resp' ? 'on' : '') + '" data-evtab="resp">Responses</button></div>';
    else tab = 'form';
    if (tab === 'resp' && admin) { h += '<div id="evBox">' + respHtml() + '</div>'; setTimeout(load, 0); }
    else h += '<div id="evBox">' + formHtml() + '</div>';
    return h;
  };

  document.addEventListener('click', async function (e) {
    var el;
    if ((el = e.target.closest('[data-evtab]'))) { tab = el.dataset.evtab; if (tab === 'resp') rows = null; G.renderView(); return; }
    if ((el = e.target.closest('[data-evsev]'))) { sevFilter = el.dataset.evsev; redraw(); return; }
    if ((el = e.target.closest('[data-evdel]'))) {
      if (!confirm('Delete this response permanently?')) return;
      try { await S.del('ev', el.dataset.evdel); toast('Deleted'); load(); } catch (x) { toast(x.message || 'Failed', 'err'); } return;
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'evSup') { var o = $('#evSupOther'); o.hidden = e.target.value !== 'Other'; if (!o.hidden) o.focus(); }
    if (e.target.id === 'evAnon') { var a = e.target.checked; $('#evId').hidden = a; $('#evContact').hidden = a; }
  });
  document.addEventListener('submit', function (e) { if (e.target.id === 'evForm') { e.preventDefault(); submit(); } });
})();
