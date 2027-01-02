/* mentor_audit.gs - ADD-ON for the existing Google Apps Script (Code.gs).
 *
 * Why: the Mentor Audit screens save to the shared Google Sheet through the same Web app.
 * Visibility is enforced HERE (server side), not only in the browser:
 *   - a mentor can add audits only as themselves, and list only their own audits and target;
 *   - maStats returns per-mentor COUNTS only (never another mentor's records);
 *   - only the admin (ADMIN_KEY) can list all audits or set monthly targets.
 *
 * How to add (additive - existing sheets, columns and kinds are not changed):
 *   1. Paste this whole file into the same Apps Script project (new file, e.g. "mentor_audit").
 *   2. The doPost hook is ALREADY in Code.gs (version 2.3.1): "var ma = maAudit_(req); if (ma) return maJson_(ma);".
 *      Do not add it twice.
 *   3. Deploy > Manage deployments > Edit > Version: New version > Deploy. Keep the SAME Web app URL.
 *
 * Script properties used (already set for the portal): ADMIN_KEY, MENTOR_KEY, optional SHEET_ID.
 * The mentor list MUST match MENTORS in js/auth.js.
 */

var MA_MENTORS = ['Md.Rahat Khan', 'Farjana Akter Nela', 'Nusrat Jahan Chayon', 'Md. Kamrul Hasan Rajon', 'Habibur Rahaman Alve', 'Mahbub Talukder Rimon'];
var MA_SHEETS = { ma: 'mentor_audits', mtgt: 'mentor_targets' };
var MA_HEAD = { ma: ['id', 'createdAt', 'auditDate', 'interactionDate', 'auditor', 'eid', 'type', 'customer', 'json'],
                mtgt: ['id', 'createdAt', 'updatedAt', 'mentor', 'month', 'target', 'setBy', 'json'] };

function maJson_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function maNorm_(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function maProp_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function maSheet_(kind) {
  var ss = maProp_('SHEET_ID') ? SpreadsheetApp.openById(maProp_('SHEET_ID')) : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(MA_SHEETS[kind]);
  if (!sh) { sh = ss.insertSheet(MA_SHEETS[kind]); sh.appendRow(MA_HEAD[kind]); sh.setFrozenRows(1); }
  return sh;
}
function maRows_(kind) {
  var sh = maSheet_(kind), v = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < v.length; i++) { try { out.push(JSON.parse(v[i][MA_HEAD[kind].length - 1])); } catch (e) {} }
  return out;
}
function maIsAdmin_(body) { var k = maProp_('ADMIN_KEY'); return !!k && String(body.adminKey || '') === k; }
// a mentor is the login name + MENTOR_KEY, and the name must be on the list
function maMentor_(body) {
  var k = maProp_('MENTOR_KEY'), name = String(body.sup || '');
  if (!k || String(body.supKey || '') !== k) return '';
  for (var i = 0; i < MA_MENTORS.length; i++) if (maNorm_(MA_MENTORS[i]) === maNorm_(name)) return MA_MENTORS[i];
  return '';
}
// Supervisors who may READ all mentor Daily Task sheets and all mentor audits (view only, like the admin).
// They sign in as supervisors (name + SUPERVISOR_KEY). They can never add, change or delete audits or targets.
var MA_VIEWERS = ['Sattazit Gosh', 'Shajjadul Rhythm'];
function maViewerName_(name) {
  var n = maNorm_(name);
  for (var i = 0; i < MA_VIEWERS.length; i++) if (maNorm_(MA_VIEWERS[i]) === n) return true;
  return false;
}
function maIsViewer_(body) {
  var k = maProp_('SUPERVISOR_KEY');
  return !!k && String(body.supKey || '') === k && maViewerName_(body.sup);
}
function maMonth_(day) { return String(day || '').slice(0, 7); }

/* returns an object to send back, or null if the action is not a mentor-audit action */
function maAudit_(body) {
  var a = body.action;
  if (a !== 'add' && a !== 'list' && a !== 'maStats' && a !== 'del') return null;
  if (a === 'add' && body.kind !== 'ma' && body.kind !== 'mtgt') return null;
  if (a === 'list' && body.kind !== 'ma' && body.kind !== 'mtgt') return null;
  if (a === 'maStats') return maStats_(body);
  if (a === 'del') return null; // deletes stay on the existing handler (admin only)
  var admin = maIsAdmin_(body), viewer = !admin && maIsViewer_(body), me = (admin || viewer) ? '' : maMentor_(body);
  if (!admin && !viewer && !me) return { ok: false, error: 'Wrong key or name - access denied' };

  if (a === 'list') {
    var rows = maRows_(body.kind), reader = admin || viewer;
    if (body.kind === 'ma') {
      if (!reader) rows = rows.filter(function (r) { return maNorm_(r.auditor) === maNorm_(me); });
    } else if (!reader) rows = rows.filter(function (r) { return maNorm_(r.mentor) === maNorm_(me); });
    var f = body.filters || {};
    if (f.eid) rows = rows.filter(function (r) { return String(r.eid) === String(f.eid); });
    return { ok: true, rows: rows };
  }

  // add (viewers are read-only)
  if (viewer) return { ok: false, error: 'View only: this login cannot add or change audits or targets' };
  if (body.kind === 'ma') {
    if (admin) return { ok: false, error: 'Admin cannot submit audits; mentors submit them' };
    var d = body.data || {};
    if (maNorm_(d.auditor) !== maNorm_(me)) return { ok: false, error: 'Auditor must be the logged-in mentor' };
    if (!d.id || !/^AUD-\d{8}-[A-Z0-9]{5}$/.test(d.id)) return { ok: false, error: 'Bad Audit ID' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.interactionDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.auditDate || ''))) return { ok: false, error: 'Dates are required' };
    if (!/^\d{4,20}$/.test(String(d.customer || ''))) return { ok: false, error: 'Customer number must be 4-20 digits' };
    if (['random', 'live'].indexOf(d.type) < 0) return { ok: false, error: 'Audit type is missing' };
    var fnd = d.findings || {}, keys = ['ce', 'emp', 'rtc', 'csat', 'nfcr'];
    for (var i = 0; i < keys.length; i++) {
      var it = fnd[keys[i]] || {};
      if (it.v !== 'Yes' && it.v !== 'No') return { ok: false, error: 'Every finding needs Yes or No' };
      if (it.v === 'Yes' && !String(it.r || '').trim()) return { ok: false, error: 'Remarks are required for a Yes finding' };
    }
    if (d.briefing && d.briefing.shared === 'No' && !String(d.briefing.r || '').trim()) return { ok: false, error: 'Briefing remarks are required' };
    if (d.type === 'live' && d.aht && d.aht.v === 'Yes' && (!d.aht.reasons || !d.aht.reasons.length)) return { ok: false, error: 'Select a High AHT reason' };
    if (d.type === 'live' && d.aht && (d.aht.reasons || []).indexOf('others') >= 0 && !String(d.aht.others || '').trim()) return { ok: false, error: 'Explain "Others"' };
    var sh = maSheet_('ma'), all = maRows_('ma');
    if (all.some(function (r) { return r.id === d.id; })) return { ok: false, error: 'Audit ID already exists' };
    d.submittedAt = d.submittedAt || new Date().toISOString();
    sh.appendRow([d.id, d.createdAt || d.submittedAt, d.auditDate, d.interactionDate, d.auditor, String(d.eid), d.type, String(d.customer), JSON.stringify(d)]);
    return { ok: true, id: d.id };
  }
  if (body.kind === 'mtgt') {
    if (!admin) return { ok: false, error: 'Only the admin can set targets' };
    var t = body.data || {}, month = String(t.month || ''), target = parseInt(t.target, 10);
    if (!/^\d{4}-\d{2}$/.test(month) || isNaN(target) || target < 0) return { ok: false, error: 'Month and a target of 0 or more are required' };
    var tsh = maSheet_('mtgt'), v = tsh.getDataRange().getValues(), now = new Date().toISOString();
    for (var j = 1; j < v.length; j++) {
      if (maNorm_(v[j][3]) === maNorm_(t.mentor) && String(v[j][4]) === month) {
        var rec = { id: v[j][0], createdAt: v[j][1], updatedAt: now, mentor: t.mentor, month: month, target: target, setBy: 'admin' };
        tsh.getRange(j + 1, 1, 1, MA_HEAD.mtgt.length).setValues([[rec.id, rec.createdAt, now, rec.mentor, month, target, 'admin', JSON.stringify(rec)]]);
        return { ok: true, id: rec.id, updated: true };
      }
    }
    var id = 'TGT-' + Utilities.getUuid().slice(0, 8);
    var nr = { id: id, createdAt: now, updatedAt: now, mentor: t.mentor, month: month, target: target, setBy: 'admin' };
    tsh.appendRow([id, now, now, t.mentor, month, target, 'admin', JSON.stringify(nr)]);
    return { ok: true, id: id, updated: false };
  }
  return null;
}

/* counts only - safe for every mentor to see */
function maStats_(body) {
  if (!maMentor_(body) && !maIsAdmin_(body)) return { ok: false, error: 'Wrong key or name - access denied' };
  var rows = maRows_('ma'), tg = maRows_('mtgt');
  var t = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd'), mon = t.slice(0, 7);
  var pm = (function () { var y = +mon.slice(0, 4), m = +mon.slice(5, 7) - 1; if (!m) { y--; m = 12; } return y + '-' + ('0' + m).slice(-2); })();
  var wk = (function () { var d = new Date(t + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 6); return d.toISOString().slice(0, 10); })();
  var by = {};
  rows.forEach(function (r) {
    var k = maNorm_(r.auditor); if (!k) return;
    var m = by[k] = by[k] || { name: r.auditor, total: 0, random: 0, live: 0, today: 0, week: 0, month: 0, prevMonth: 0, target: null };
    m.total++; if (r.type === 'live') m.live++; else m.random++;
    var d = r.auditDate || '';
    if (d === t) m.today++;
    if (d >= wk && d <= t) m.week++;
    if (d.slice(0, 7) === mon) m.month++;
    if (d.slice(0, 7) === pm) m.prevMonth++;
  });
  tg.forEach(function (x) { if (x.month === mon && by[maNorm_(x.mentor)]) by[maNorm_(x.mentor)].target = +x.target; });
  var stats = Object.keys(by).map(function (k) {
    var m = by[k];
    m.achievement = m.target > 0 ? (m.month / m.target) * 100 : null;
    m.growth = m.prevMonth > 0 ? ((m.month - m.prevMonth) / m.prevMonth) * 100 : null;
    return m;
  });
  return { ok: true, stats: stats };
}
