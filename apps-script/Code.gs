/**
 * Genex PLC CTG - Team Performance Portal
 * Shared storage backend (Google Apps Script web app, bound to a Google Sheet).   Version 2.3.1
 *
 * 2.3.1 = 2.3.0 + the Mentor Audit hook (see mentor_audit.gs in this folder). Nothing else changed.
 *
 * SCRIPT PROPERTIES to set (Apps Script > Project Settings > Script properties):
 *   ADMIN_KEY       - the admin's secret (type it once in the portal admin setup).
 *   SUPERVISOR_KEY  - the shared supervisor password (the portal sends it after a supervisor logs in).
 *   MENTOR_KEY      - the shared MENTOR password (the same password the six mentors type to log in). NEW in 2.3
 *   SHEET_ID        - only if the script is NOT created from inside the Google Sheet.
 *
 * KINDS (one sheet tab each, created automatically; new columns are added to old tabs automatically):
 *   cb  -> callbacks             24-hour callback requests typed by agents
 *   sc  -> supervisor_calls      supervisor inbound calls typed by supervisors (NEW)
 *   ob  -> observations          (upsert on eid + option + itemKey + month)
 *   ro  -> roster_requirements   (upsert on eid + forDate)
 *   adj -> adjustments
 *   ev  -> employee_voice        EMPLOYEE VOICE feedback / concerns (NEW in 2.1)
 *   tk  -> tl_kpi_manual         hand-typed Team Leader KPI items: attrition, ACR, AWT, quiz, productivity (NEW in 2.2; upsert on tl + month)
 *   dt  -> daily_tasks           DAILY TASK sheets, one per person per day (NEW in 2.3; upsert on type + name + date)
 *   ma / mtgt / maStats          MENTOR AUDIT (added in mentor_audit.gs; sheets mentor_audits and mentor_targets)
 *
 * PROTOCOL: POST with Content-Type text/plain (no CORS preflight), body = JSON
 *   {action:'add'|'list'|'del', kind, data, eid, adminKey, supKey, sup, filters, id}
 *   sup = the supervisor's display name (= the TL name in the data), supKey = SUPERVISOR_KEY.
 *   Mentors send sup = their mentor name and supKey = MENTOR_KEY (only for kind dt).
 * Response is always JSON: {ok:true,...} or {ok:false,error:'...'}.
 *
 * WHO CAN DO WHAT (checked here on the server, not only in the portal screens)
 *   kind | add                                        | list                                              | delete
 *   -----+--------------------------------------------+---------------------------------------------------+---------------------------
 *   cb   | anyone (always saved as a 24h callback)     | admin: all. supervisor: only rows of their own    | admin, or the supervisor
 *        |                                            | team (TL). agents: never.                         | of that team
 *   sc   | supervisors only (not admin, not agents).  | admin: all. supervisor: all rows, but customer    | admin, or the supervisor
 *        | The supervisor name is taken from the key  | numbers of OTHER supervisors are masked here      | who owns the row
 *        | request, whatever the data says.           | (last 3 digits only). agents: never.              |
 *   ro   | agent: own row (eid). supervisor: only for | agent: own rows. admin: all. supervisor: all      | admin only
 *        | an agent of their own team (data.tl).      | rows (read-only for other teams).                 |
 *   adj  | anyone (agent form)                        | agent: own. admin: all. supervisor: rows addressed | admin only
 *        |                                            | to them or from their own team.                   |
 *   ob   | anyone (agent form)                        | agent: own. admin: all. supervisor: own team.     | admin only
 *   ev   | anyone (agents; may be anonymous - then no    | ADMIN ONLY (agents and supervisors never)         | admin only
 *        | id/name is stored)                         |                                                   |
 *   tk   | admin, or the supervisor for their OWN row   | admin: all. supervisor: only own row               | admin only
 *        | (data.tl = supervisor name)                  | agents: never                                     |
 *   dt   | TL (SUPERVISOR_KEY) writes only type 'tl'   | admin: all. TL / mentor: only their OWN sheet      | admin only
 *        | mentor (MENTOR_KEY) writes only type        | (name = the name they log in with). agents: never. |
 *        | 'mentor'. Only their own name. Admin: never.|                                                   |
 *   An invalid key is always an error (never silently treated as "agent"). If a key property is not set,
 *   the matching calls are refused with a clear message.
 *
 * Cells are written as plain text (number format "@"), text is cut to 1500 chars, and risky leading
 * characters (= + - @) are defused so nothing is ever a formula.
 */

var VERSION = '2.3.1';
var MAX_TEXT = 1500;
var MAX_ROWS = 20000; // flood guard for anonymous adds
var MAX_JSON = 45000; // Daily Task cell limit (Google Sheets cell max is 50,000 characters)

var CB_TYPE = '24h'; // the only callback type now (the old "supervisor callback" option was removed)
var OB_OPTIONS = ['CE Observation', 'Empathy Fail Call Observation', 'Invalid Complaint Observation', 'DKB Absent Observation'];
var SHIFTS = ['07:00-16:00', '08:00-17:00', '09:00-17:00', '12:00-21:00', '14:00-23:00', '15:00-23:00',
  '16:00-23:00', '17:00-23:00', '18:00-00:00', 'Night (21:00-07:00)', 'DayOff'];
var DATE_LABELS = ['Today', 'Today-1', 'Today-2'];
var ADJ_TYPES = ['Only Login Adjustment', 'Only Logout Adjustment', 'Only Lag Adjustment',
  'Login Adherence + Lag Adjustment', 'Logout Adjustment + Lag Adjustment'];
var LOGIN_TYPES = ['Only Login Adjustment', 'Login Adherence + Lag Adjustment'];
var LOGOUT_TYPES = ['Only Logout Adjustment', 'Logout Adjustment + Lag Adjustment'];
var EV_SUPERVISORS = ['Mohammad Sabbir Hossain', 'Mohammad Imam Hossain', 'Sanjida Islam Tinny', 'Fahad Hridoy',
  'Nusrat Jahan Tamanna', 'Antar Das', 'Md Ariful Mowla Neloy', 'Sattazit Gosh', 'Shajjadul Rhythm'];
var EV_YNM = ['Yes', 'No', 'Maybe'];
var EV_SEVERITY = ['Low (general suggestion or feedback)', 'Medium (requires attention)', 'High (requires prompt intervention)', 'Critical (immediate attention required)'];
var EV_AREAS = ['Team Leader', 'Quality Assurance', 'Training', 'RTM'];
var SUPERVISORS = ['Md Ariful Mowla Neloy', 'Mohammad Sabbir Hossain', 'Mohammad Imam Hossain', 'Nusrat Jahan Tamanna', 'Sattazit Gosh',
  'Shajjadul Rhythm', 'Fahad Hridoy', 'Sanjida Islam Tinny', 'Antar Das'];
// The six mentors allowed to use the Mentor Task sheet (names are compared ignoring case and extra spaces)
var MENTORS = ['Md.Rahat Khan', 'Farjana Akter Nela', 'Nusrat Jahan Chayon', 'Md. Kamrul Hasan Rajon', 'Habibur Rahaman Alve', 'Mahbub Talukder Rimon'];

// Kind configuration. "columns" is the exact header row of the sheet tab.
// New columns are always appended at the END so older sheets keep their data in the right place.
var KINDS = {
  cb: {
    sheet: 'callbacks',
    agentList: false, // agents can never list callbacks
    columns: ['id', 'createdAt', 'updatedAt', 'cbType', 'customer', 'name', 'issue', 'due', 'supervisor', 'notes', 'eid', 'agentName', 'tl'],
    numeric: [],
    upsertKeys: null,
    validate: validateCb_
  },
  sc: {
    sheet: 'supervisor_calls',
    agentList: false,
    columns: ['id', 'createdAt', 'updatedAt', 'sup', 'number', 'eid', 'agentName', 'tl', 'duration', 'durationSec', 'details', 'callAt', 'month'],
    numeric: ['durationSec'],
    upsertKeys: null,
    validate: validateSc_
  },
  ob: {
    sheet: 'observations',
    agentList: true,
    columns: ['id', 'createdAt', 'updatedAt', 'option', 'itemKey', 'itemSummary', 'month', 'eid', 'agentName', 'observation', 'tl'],
    numeric: [],
    upsertKeys: ['eid', 'option', 'itemKey', 'month'],
    validate: validateOb_
  },
  ro: {
    sheet: 'roster_requirements',
    agentList: true,
    columns: ['id', 'createdAt', 'updatedAt', 'eid', 'agentName', 'forDate', 'shift', 'tl', 'by', 'process'],
    numeric: [],
    upsertKeys: ['eid', 'forDate'],
    validate: validateRo_
  },
  adj: {
    sheet: 'adjustments',
    agentList: true,
    columns: ['id', 'createdAt', 'updatedAt', 'eid', 'agentName', 'date', 'dateLabel', 'shift', 'adjType', 'punchIn', 'loginTime',
      'punchOut', 'logoutTime', 'minutes', 'fromTime', 'toTime', 'supervisor', 'tl'],
    numeric: ['minutes'],
    upsertKeys: null,
    validate: validateAdj_
  },
  ev: {
    sheet: 'employee_voice',
    agentList: false, // agents can never list; supervisors are refused in actionList_ (admin only)
    columns: ['id', 'createdAt', 'updatedAt', 'anonymous', 'eid', 'name', 'supervisor', 'tlSat', 'equalOpp', 'severity', 'specific',
      'feedback', 'areas', 'areaDetail', 'reported', 'reportedTo', 'expected', 'envSat', 'recommend', 'contactMe', 'policies',
      'demotivates', 'orgRec', 'comments', 'declaration'],
    numeric: ['tlSat', 'envSat', 'orgRec'],
    upsertKeys: null,
    validate: validateEv_
  },
  tk: {
    sheet: 'tl_kpi_manual',
    agentList: false,
    columns: ['id', 'createdAt', 'updatedAt', 'tl', 'month', 'attr', 'acr', 'awt', 'quiz', 'prod', 'by'],
    numeric: [],
    upsertKeys: ['tl', 'month'],
    validate: validateTk_
  },
  dt: {
    sheet: 'daily_tasks',
    agentList: false, // Daily Task has its own rules (see handleDt_)
    columns: ['id', 'createdAt', 'updatedAt', 'type', 'name', 'date', 'rows', 'val', 'breaks', 'submittedAt'],
    numeric: [],
    upsertKeys: null, // matched by type + name + date in dtAdd_
    validate: validateDt_
  }
};

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  return out_({
    ok: true, service: 'genex-portal', version: VERSION, kinds: Object.keys(KINDS),
    adminKeySet: !!props.getProperty('ADMIN_KEY'), supervisorKeySet: !!props.getProperty('SUPERVISOR_KEY'),
    mentorKeySet: !!props.getProperty('MENTOR_KEY')
  });
}

function doPost(e) {
  var req;
  try {
    req = parseBody_(e);
  } catch (err) {
    return out_(fail_(err && err.message ? err.message : 'Bad JSON'));
  }
  var result;
  try {
    // Mentor Audit (mentor_audit.gs). Returns null for every non-mentor-audit request, so the existing kinds are unaffected.
    var ma = maAudit_(req);
    if (ma) return maJson_(ma);
    // Password actions (passwords.gs). Returns null for every non-pwd_ request.
    var pw = pwdRoute_(req);
    if (pw) return out_(pw);
    result = handle_(req);
  } catch (err2) {
    result = fail_('Server error: ' + (err2 && err2.message ? err2.message : String(err2)));
  }
  return out_(result);
}

function parseBody_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (raw === undefined || raw === null || String(raw).trim() === '') throw new Error('Empty request');
  var obj;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    throw new Error('Bad JSON');
  }
  if (obj === null || typeof obj !== 'object' || Object.prototype.toString.call(obj) === '[object Array]') {
    throw new Error('Request must be a JSON object');
  }
  return obj;
}

function handle_(req) {
  var action = clean_(req.action);
  var kind = clean_(req.kind || (req.filters && req.filters.kind));
  if (action !== 'add' && action !== 'list' && action !== 'del') return fail_('Unknown action: ' + action);
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) return fail_('Unknown kind: ' + kind);
  var cfg = KINDS[kind];
  if (kind === 'dt') return handleDt_(req, action, cfg); // Daily Task: own key rules
  if (action === 'add') return actionAdd_(req, kind, cfg);
  if (action === 'list') return actionList_(req, kind, cfg);
  return actionDel_(req, kind, cfg);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function actionAdd_(req, kind, cfg) {
  if (!req.data || typeof req.data !== 'object') return fail_('Missing data');

  // Who is writing? Only supervisor writes are authenticated (sc always, ro when a supKey is sent).
  // Everybody else (agents) adds without a key, exactly as before.
  var ctx = { role: 'agent', sup: '' };
  if (kind === 'sc' && !given_(req.supKey)) return fail_('Supervisor key needed (only supervisors can add supervisor calls)');
  if (kind === 'tk') {
    var wt = whoIs_(req);
    if (wt.error) return fail_(wt.error);
    if (wt.role === 'agent') return fail_('Admin or supervisor key needed (Team Leader KPI inputs)');
    ctx = { role: wt.role, sup: wt.sup };
  } else if (kind === 'sc' || (kind === 'ro' && given_(req.supKey))) {
    var es = checkSupervisor_(req);
    if (es) return fail_(es);
    ctx = { role: 'sup', sup: clean_(req.sup) };
  }

  var v = cfg.validate(req.data, ctx);
  if (v.error) return fail_(v.error);
  var row = v.row;

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = getSheet_(cfg);
    var now = new Date().toISOString();
    var all = readRows_(sh, cfg);

    if (cfg.upsertKeys) {
      for (var i = 0; i < all.length; i++) {
        var same = true;
        for (var k = 0; k < cfg.upsertKeys.length; k++) {
          var key = cfg.upsertKeys[k];
          if (String(all[i].obj[key]) !== String(row[key])) { same = false; break; }
        }
        if (same) {
          row.id = all[i].obj.id;
          row.createdAt = all[i].obj.createdAt;
          row.updatedAt = now;
          writeRow_(sh, cfg, all[i].rowNumber, row);
          return { ok: true, id: row.id, updated: true };
        }
      }
    }

    if (all.length >= MAX_ROWS) return fail_('Sheet is full');
    row.id = newId_();
    row.createdAt = now;
    row.updatedAt = now;
    writeRow_(sh, cfg, sh.getLastRow() + 1, row);
    return { ok: true, id: row.id, updated: false };
  } finally {
    lock.releaseLock();
  }
}

function actionList_(req, kind, cfg) {
  var who = whoIs_(req);
  if (who.error) return fail_(who.error);
  var eid = clean_(req.eid);
  if (kind === 'ev' && who.role !== 'admin') return fail_('Admin key needed (Employee Voice is for the admin only)');

  if (who.role === 'agent') {
    if (!cfg.agentList) return fail_('Admin or supervisor key needed');
    if (!eid) return fail_('Admin key or eid required');
  }

  var filters = (req.filters && typeof req.filters === 'object') ? req.filters : {};
  var wanted = {};
  var names = ['eid', 'month', 'forDate', 'date', 'sup', 'tl'];
  for (var n = 0; n < names.length; n++) {
    var val = clean_(filters[names[n]]);
    if (val && cfg.columns.indexOf(names[n]) >= 0) wanted[names[n]] = val;
  }
  if (who.role === 'agent') wanted.eid = eid; // agents are always pinned to their own rows

  var sh = getSheet_(cfg);
  var all = readRows_(sh, cfg);
  var rows = [];
  for (var i = 0; i < all.length; i++) {
    var ok = true;
    for (var f in wanted) {
      if (Object.prototype.hasOwnProperty.call(wanted, f) && String(all[i].obj[f]) !== wanted[f]) { ok = false; break; }
    }
    if (!ok) continue;
    var shown = visibleTo_(kind, who, all[i].obj);
    if (shown) rows.push(shown);
  }
  return { ok: true, kind: kind, count: rows.length, rows: rows };
}

function actionDel_(req, kind, cfg) {
  var who;
  if (kind === 'cb' || kind === 'sc') {
    who = whoIs_(req);
    if (who.error) return fail_(who.error);
    if (who.role === 'agent') return fail_('Admin or supervisor key needed');
  } else {
    var err = checkAdmin_(req);
    if (err) return fail_(err);
    who = { role: 'admin' };
  }
  var id = clean_(req.id);
  if (!id) return fail_('Missing field: id');

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = getSheet_(cfg);
    var all = readRows_(sh, cfg);
    for (var i = 0; i < all.length; i++) {
      if (String(all[i].obj.id) === id) {
        if (who.role === 'sup') {
          var mine = kind === 'cb' ? norm_(all[i].obj.tl) === norm_(who.sup) : norm_(all[i].obj.sup) === norm_(who.sup);
          if (!mine) return fail_('Not allowed: this row belongs to another ' + (kind === 'cb' ? 'team' : 'supervisor'));
        }
        sh.deleteRow(all[i].rowNumber);
        return { ok: true, deleted: id };
      }
    }
    return fail_('Not found');
  } finally {
    lock.releaseLock();
  }
}

// What may this caller see of one row? Returns the row, a masked copy, or null (hidden).
function visibleTo_(kind, who, obj) {
  if (who.role !== 'sup') return obj; // admin sees everything; agents are already pinned to their eid
  var me = norm_(who.sup);
  if (kind === 'cb' || kind === 'ob' || kind === 'tk') return norm_(obj.tl) === me ? obj : null;
  if (kind === 'adj') return (norm_(obj.supervisor) === me || norm_(obj.tl) === me) ? obj : null;
  if (kind === 'sc') {
    if (norm_(obj.sup) === me) return obj;
    var copy = {};
    for (var key in obj) { if (Object.prototype.hasOwnProperty.call(obj, key)) copy[key] = obj[key]; }
    copy.number = maskNumber_(obj.number); // masked HERE, so other supervisors never receive the full number
    return copy;
  }
  return obj; // ro: every supervisor can read every team (the right to change it is checked on add)
}

// ---------------------------------------------------------------------------
// DAILY TASK (kind dt) - NEW in 2.3
//   TL sheet    : type 'tl'     - written with SUPERVISOR_KEY + the TL's own name
//   Mentor sheet: type 'mentor' - written with MENTOR_KEY + one of the six mentor names
//   Admin       : adminKey -> reads every sheet, can delete rows, cannot write
//   One sheet per person per day. The server enforces "own sheet only" for TL and mentor.
// ---------------------------------------------------------------------------

function handleDt_(req, action, cfg) {
  var who = dtWho_(req);
  if (who.error) return fail_(who.error);
  if (action === 'add') return dtAdd_(req, who, cfg);
  if (action === 'list') return dtList_(req, who, cfg);
  return actionDel_(req, 'dt', cfg); // delete: admin key only (checked inside actionDel_)
}

// Who is calling Daily Task? {role:'admin'} | {role:'tl', name} | {role:'mentor', name} | {error}
// The same password may be both MENTOR_KEY and SUPERVISOR_KEY (e.g. 0000), so the decision uses the NAME first:
// a mentor name with the mentor key is a mentor; anything else with the supervisor key is a team leader.
function dtWho_(req) {
  if (given_(req.adminKey)) {
    var ea = checkAdmin_(req);
    return ea ? { error: ea } : { role: 'admin', name: '' };
  }
  if (!given_(req.supKey)) return { error: 'Key needed (Daily Task)' };
  var name = clean_(req.sup);
  if (!name) return { error: 'Name required (Daily Task)' };
  var props = PropertiesService.getScriptProperties();
  var given = String(req.supKey);
  var menKey = props.getProperty('MENTOR_KEY');
  var supKey = props.getProperty('SUPERVISOR_KEY');
  if (menKey && isMentorName_(name) && safeEqual_(given, String(menKey))) return { role: 'mentor', name: name };
  if (supKey && safeEqual_(given, String(supKey))) return { role: 'tl', name: name };
  if (menKey && safeEqual_(given, String(menKey))) return { error: 'This name is not on the mentor list' };
  return { error: 'Wrong key (Daily Task). Check MENTOR_KEY / SUPERVISOR_KEY in Script properties' };
}

function isMentorName_(name) {
  var n = norm_(name);
  for (var i = 0; i < MENTORS.length; i++) { if (norm_(MENTORS[i]) === n) return true; }
  return false;
}

function dtAdd_(req, who, cfg) {
  if (who.role === 'admin') return fail_('Admin cannot write Daily Task sheets (view only)');
  var d = req.data;
  if (!d || typeof d !== 'object') return fail_('Missing data');
  var type = who.role === 'mentor' ? 'mentor' : 'tl';
  if (clean_(d.type) !== type) return fail_('This login can save only its own type of Daily Task sheet');
  if (norm_(d.name) !== norm_(who.name)) return fail_('You can save only your own Daily Task sheet');
  var date = clean_(d.date);
  if (!isDate_(date)) return fail_('Invalid date (use YYYY-MM-DD)');
  var rowsJson = jsonField_(d.rows, {});
  var valJson = jsonField_(d.val, {});
  var brkJson = jsonField_(d.breaks, []);
  if (rowsJson === null || valJson === null || brkJson === null) return fail_('Daily Task data is too large or invalid');

  var row = {
    type: type, name: clean_(d.name), date: date,
    rows: rowsJson, val: valJson, breaks: brkJson,
    submittedAt: isoOrBlank_(d.submittedAt)
  };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = getSheet_(cfg);
    var all = readRows_(sh, cfg);
    var now = new Date().toISOString();
    for (var i = 0; i < all.length; i++) {
      var o = all[i].obj;
      if (o.type === type && norm_(o.name) === norm_(row.name) && String(o.date) === date) {
        row.id = o.id;
        row.createdAt = o.createdAt;
        row.updatedAt = now;
        writeRow_(sh, cfg, all[i].rowNumber, row);
        return { ok: true, id: row.id, updated: true };
      }
    }
    if (all.length >= MAX_ROWS) return fail_('Sheet is full');
    row.id = newId_();
    row.createdAt = now;
    row.updatedAt = now;
    writeRow_(sh, cfg, sh.getLastRow() + 1, row);
    return { ok: true, id: row.id, updated: false };
  } finally {
    lock.releaseLock();
  }
}

// TL / mentor: only their own sheets (same type as their login). Admin: all sheets.
function dtList_(req, who, cfg) {
  var f = (req.filters && typeof req.filters === 'object') ? req.filters : {};
  var date = clean_(f.date);
  var type = clean_(f.type);
  var mineType = who.role === 'mentor' ? 'mentor' : 'tl';
  var me = norm_(who.name);
  // MA_VIEWERS (mentor_audit.gs): these supervisors may read every MENTOR sheet, view only
  var viewer = who.role === 'tl' && maViewerName_(who.name);
  var sh = getSheet_(cfg);
  var all = readRows_(sh, cfg);
  var rows = [];
  for (var i = 0; i < all.length; i++) {
    var o = all[i].obj;
    if (viewer && o.type === 'mentor') { /* read-only view of mentor sheets */ }
    else if (who.role !== 'admin' && (o.type !== mineType || norm_(o.name) !== me)) continue;
    if (date && String(o.date) !== date) continue;
    if (type && String(o.type) !== type) continue;
    rows.push(dtOut_(o));
  }
  return { ok: true, kind: 'dt', count: rows.length, rows: rows };
}

function dtOut_(o) {
  var r = {};
  for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; }
  r.rows = parseJson_(o.rows, {});
  r.val = parseJson_(o.val, {});
  r.breaks = parseJson_(o.breaks, []);
  return r;
}

function validateDt_() {
  return err_('Daily Task uses its own handler');
}

// JSON text for one Daily Task cell (null when too big). Objects/arrays only; anything else becomes the empty value.
function jsonField_(v, empty) {
  var val = (v === undefined || v === null) ? empty : v;
  var s;
  try { s = JSON.stringify(val); } catch (e) { return null; }
  if (s === undefined) s = JSON.stringify(empty);
  return s.length <= MAX_JSON ? s : null;
}

function parseJson_(s, fallback) {
  try {
    var v = JSON.parse(String(s === undefined || s === null ? '' : s));
    return (v === null || v === undefined) ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function isoOrBlank_(v) {
  var s = clean_(v);
  return /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(s) ? s : '';
}

// ---------------------------------------------------------------------------
// Validators (return {row:{...}} or {error:'...'})
// ---------------------------------------------------------------------------

function validateCb_(d) {
  var r = {
    cbType: CB_TYPE, customer: clean_(d.customer), name: clean_(d.name), issue: clean_(d.issue),
    due: clean_(d.due), supervisor: clean_(d.supervisor), notes: clean_(d.notes),
    eid: clean_(d.eid), agentName: clean_(d.agentName), tl: clean_(d.tl)
  };
  if (!r.issue) return err_('Missing field: issue');
  if (r.due && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(r.due)) return err_('Invalid due (use YYYY-MM-DDTHH:mm)');
  if (r.eid && !isEid_(r.eid)) return err_('Invalid eid');
  return { row: r };
}

// Supervisor inbound call (the supervisor already took the call and is only recording it)
function validateSc_(d, ctx) {
  var r = {
    sup: ctx.sup, number: clean_(d.number), eid: clean_(d.eid), agentName: clean_(d.agentName), tl: clean_(d.tl),
    duration: clean_(d.duration), durationSec: '', details: clean_(d.details), callAt: clean_(d.callAt), month: ''
  };
  if (!r.sup) return err_('Missing field: sup');
  if (!r.number) return err_('Missing field: number');
  if (r.number.length > 40 || r.number.replace(/\D/g, '').length < 3) return err_('Invalid number');
  if (!r.eid) return err_('Missing field: eid');
  if (!isEid_(r.eid)) return err_('Invalid eid');
  if (!r.duration) return err_('Missing field: duration');
  if (!r.details) return err_('Missing field: details');
  var rawSec = d.durationSec;
  if (rawSec !== undefined && rawSec !== null && String(rawSec).trim() !== '') {
    var secs = Number(rawSec);
    if (!isFinite(secs) || secs < 0 || secs > 86400) return err_('Invalid durationSec (0-86400)');
    r.durationSec = String(Math.round(secs));
  }
  // callAt = the local date-time the client sends. Missing -> now in Bangladesh time (UTC+6), written without an offset.
  if (!r.callAt) r.callAt = new Date(Date.now() + 6 * 3600 * 1000).toISOString().substring(0, 19);
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(r.callAt)) return err_('Invalid callAt (use YYYY-MM-DDTHH:mm)');
  r.month = r.callAt.substring(0, 7); // the month the supervisor sees on the wall clock
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) return err_('Invalid callAt (month)');
  return { row: r };
}

function validateOb_(d) {
  var r = {
    option: clean_(d.option), itemKey: clean_(d.itemKey), itemSummary: clean_(d.itemSummary), month: clean_(d.month),
    eid: clean_(d.eid), agentName: clean_(d.agentName), observation: clean_(d.observation), tl: clean_(d.tl)
  };
  if (!r.eid) return err_('Missing field: eid');
  if (!isEid_(r.eid)) return err_('Invalid eid');
  if (OB_OPTIONS.indexOf(r.option) < 0) return err_('Invalid option');
  if (!r.itemKey) return err_('Missing field: itemKey');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) return err_('Invalid month (use YYYY-MM)');
  if (!r.observation) return err_('Missing field: observation');
  return { row: r };
}

function validateRo_(d, ctx) {
  var r = {
    eid: clean_(d.eid), agentName: clean_(d.agentName), forDate: clean_(d.forDate), shift: clean_(d.shift),
    tl: clean_(d.tl), by: '', process: clean_(d.process)
  };
  if (!r.eid) return err_('Missing field: eid');
  if (!isEid_(r.eid)) return err_('Invalid eid');
  if (!isDate_(r.forDate)) return err_('Invalid forDate (use YYYY-MM-DD)');
  if (SHIFTS.indexOf(r.shift) < 0) return err_('Invalid shift');
  if (ctx && ctx.role === 'sup') {
    // a supervisor may enter / change requirements only for an agent of their own team
    if (!r.tl || norm_(r.tl) !== norm_(ctx.sup)) return err_('Supervisors can change only their own team');
    r.by = ctx.sup;
  }
  return { row: r };
}

// TEAM LEADER KPI manual inputs: a number or blank for attrition %, ACR %, AWT; quiz % ; productivity = Yes / No / blank
function validateTk_(d, ctx) {
  var r = { tl: clean_(d.tl), month: clean_(d.month), attr: clean_(d.attr), acr: clean_(d.acr), awt: clean_(d.awt), quiz: clean_(d.quiz), prod: clean_(d.prod), by: '' };
  if (!r.tl) return err_('Missing field: tl');
  if (!/^\d{4}-\d{2}$/.test(r.month)) return err_('Invalid month (use YYYY-MM)');
  var nums = ['attr', 'acr', 'awt', 'quiz'];
  for (var i = 0; i < nums.length; i++) {
    var v = r[nums[i]];
    if (v !== '' && (!/^-?\d+(\.\d+)?$/.test(v) || Number(v) < 0 || Number(v) > 100000)) return err_('Invalid number: ' + nums[i]);
  }
  if (r.prod !== '' && r.prod !== 'Yes' && r.prod !== 'No') return err_('Invalid productivity (Yes / No)');
  if (ctx && ctx.role === 'sup') {
    if (norm_(r.tl) !== norm_(ctx.sup)) return err_('Supervisors can change only their own KPI');
    r.by = ctx.sup;
  } else r.by = 'admin';
  return { row: r };
}

// EMPLOYEE VOICE (anonymous allowed: then eid and name are NOT stored, whatever the browser sends)
function validateEv_(d) {
  var anon = clean_(d.anonymous) === 'Yes';
  var areas = d.areas;
  if (Object.prototype.toString.call(areas) === '[object Array]') {
    var seen = [];
    for (var a = 0; a < areas.length; a++) { var x = clean_(areas[a]); if (EV_AREAS.indexOf(x) >= 0 && seen.indexOf(x) < 0) seen.push(x); }
    areas = seen.join(', ');
  } else { areas = ''; }
  var r = {
    anonymous: anon ? 'Yes' : 'No', eid: anon ? '' : clean_(d.eid), name: anon ? '' : clean_(d.name),
    supervisor: clean_(d.supervisor), tlSat: clean_(d.tlSat), equalOpp: clean_(d.equalOpp), severity: clean_(d.severity),
    specific: clean_(d.specific), feedback: clean_(d.feedback), areas: areas, areaDetail: clean_(d.areaDetail),
    reported: clean_(d.reported), reportedTo: clean_(d.reportedTo), expected: clean_(d.expected), envSat: clean_(d.envSat),
    recommend: clean_(d.recommend), contactMe: anon ? 'No (anonymous)' : clean_(d.contactMe), policies: clean_(d.policies),
    demotivates: clean_(d.demotivates), orgRec: clean_(d.orgRec), comments: clean_(d.comments), declaration: clean_(d.declaration)
  };
  if (!anon) {
    if (!r.eid) return err_('Missing field: eid');
    if (!isEid_(r.eid)) return err_('Invalid eid');
    if (!r.name) return err_('Missing field: name');
    if (r.contactMe !== 'Yes' && r.contactMe !== 'No') return err_('Invalid contactMe');
  }
  if (!r.supervisor || r.supervisor.length > 80) return err_('Missing field: supervisor');
  var scales = ['tlSat', 'envSat', 'orgRec'];
  for (var i = 0; i < scales.length; i++) {
    if (['1', '2', '3', '4', '5'].indexOf(r[scales[i]]) < 0) return err_('Invalid ' + scales[i] + ' (1 to 5)');
  }
  var ynm = ['equalOpp', 'specific', 'reported', 'policies'];
  for (var j = 0; j < ynm.length; j++) { if (EV_YNM.indexOf(r[ynm[j]]) < 0) return err_('Invalid ' + ynm[j]); }
  if (EV_SEVERITY.indexOf(r.severity) < 0) return err_('Invalid severity');
  if (!r.feedback) return err_('Missing field: feedback');
  if (!r.areas) return err_('Missing field: areas');
  if (!r.expected) return err_('Missing field: expected');
  if (r.declaration !== 'Yes') return err_('The declaration must be accepted');
  return { row: r };
}

function validateAdj_(d) {
  var r = {
    eid: clean_(d.eid), agentName: clean_(d.agentName), date: clean_(d.date), dateLabel: clean_(d.dateLabel),
    shift: clean_(d.shift), adjType: clean_(d.adjType), punchIn: clean_(d.punchIn), loginTime: clean_(d.loginTime),
    punchOut: clean_(d.punchOut), logoutTime: clean_(d.logoutTime), minutes: '',
    fromTime: clean_(d.fromTime), toTime: clean_(d.toTime), supervisor: clean_(d.supervisor), tl: clean_(d.tl)
  };
  if (!r.eid) return err_('Missing field: eid');
  if (!isEid_(r.eid)) return err_('Invalid eid');
  if (!isDate_(r.date)) return err_('Invalid date (use YYYY-MM-DD)');
  if (DATE_LABELS.indexOf(r.dateLabel) < 0) return err_('Invalid dateLabel');
  if (ADJ_TYPES.indexOf(r.adjType) < 0) return err_('Invalid adjType');
  if (SUPERVISORS.indexOf(r.supervisor) < 0) return err_('Invalid supervisor');

  var needLogin = LOGIN_TYPES.indexOf(r.adjType) >= 0;
  var needLogout = LOGOUT_TYPES.indexOf(r.adjType) >= 0;
  if (needLogin && !r.punchIn) return err_('Missing field: punchIn');
  if (needLogin && !r.loginTime) return err_('Missing field: loginTime');
  if (needLogout && !r.punchOut) return err_('Missing field: punchOut');
  if (needLogout && !r.logoutTime) return err_('Missing field: logoutTime');
  if (!r.fromTime) return err_('Missing field: fromTime');
  if (!r.toTime) return err_('Missing field: toTime');

  var timeFields = ['punchIn', 'loginTime', 'punchOut', 'logoutTime', 'fromTime', 'toTime'];
  for (var i = 0; i < timeFields.length; i++) {
    var tv = r[timeFields[i]];
    if (tv && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(tv)) return err_('Invalid ' + timeFields[i] + ' (use HH:mm)');
  }

  var rawMin = d.minutes;
  if (rawMin === undefined || rawMin === null || String(rawMin).trim() === '') return err_('Missing field: minutes');
  var mins = Number(rawMin);
  if (!isFinite(mins) || mins < 0 || mins > 1440) return err_('Invalid minutes (0-1440)');
  r.minutes = String(Math.round(mins * 100) / 100);
  return { row: r };
}

// ---------------------------------------------------------------------------
// Sheet helpers
// ---------------------------------------------------------------------------

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
  }
  if (!ss) throw new Error('No spreadsheet found. Create the script from the Sheet (Extensions > Apps Script) or set Script property SHEET_ID');
  return ss;
}

function getSheet_(cfg) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(cfg.sheet);
  if (!sh) {
    try {
      sh = ss.insertSheet(cfg.sheet);
    } catch (e) {
      sh = ss.getSheetByName(cfg.sheet); // another request created it first
      if (!sh) throw e;
    }
  }
  var n = cfg.columns.length;
  var head = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, n).getValues()[0] : [];
  if (String(head[0]) !== cfg.columns[0]) {
    var hr = sh.getRange(1, 1, 1, n);
    hr.setNumberFormat('@');
    hr.setValues([cfg.columns]);
    hr.setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    // an older tab: add the header of every NEW column (existing data and headers are never touched)
    for (var c = 0; c < n; c++) {
      if (head[c] === '' || head[c] === null || head[c] === undefined) {
        var cell = sh.getRange(1, c + 1, 1, 1);
        cell.setNumberFormat('@');
        cell.setValues([[cfg.columns[c]]]);
        cell.setFontWeight('bold');
      }
    }
  }
  return sh;
}

// Returns [{rowNumber, obj}] for every data row.
function readRows_(sh, cfg) {
  var last = sh.getLastRow();
  var out = [];
  if (last < 2) return out;
  var values = sh.getRange(2, 1, last - 1, cfg.columns.length).getValues();
  for (var i = 0; i < values.length; i++) {
    if (values[i][0] === '' || values[i][0] === null) continue; // no id -> ignore stray rows
    var obj = {};
    for (var c = 0; c < cfg.columns.length; c++) {
      obj[cfg.columns[c]] = fromCell_(cfg, cfg.columns[c], values[i][c]);
    }
    out.push({ rowNumber: i + 2, obj: obj });
  }
  return out;
}

function writeRow_(sh, cfg, rowNumber, row) {
  var cells = [];
  for (var c = 0; c < cfg.columns.length; c++) {
    cells.push(toCell_(row[cfg.columns[c]]));
  }
  var rg = sh.getRange(rowNumber, 1, 1, cfg.columns.length);
  rg.setNumberFormat('@'); // plain text: nothing typed by a user can become a formula/number/date
  rg.setValues([cells]);
}

// Text going into a cell: defuse leading = + - @ (unless it is a plain phone/number) with an apostrophe.
function toCell_(v) {
  var s = (v === undefined || v === null) ? '' : String(v);
  if (/^'*[=+\-@\t\r]/.test(s) && !/^[+\-]?[\d\s().\-]+$/.test(s)) s = "'" + s;
  return s;
}

// Reverse of toCell_.
function fromCell_(cfg, col, v) {
  if (Object.prototype.toString.call(v) === '[object Date]') v = v.toISOString();
  if (typeof v === 'string') {
    if (/^'+[=+\-@\t\r]/.test(v)) v = v.slice(1);
    if (cfg.numeric.indexOf(col) >= 0 && v !== '' && isFinite(Number(v))) return Number(v);
    return v;
  }
  if (v === null || v === undefined) return '';
  return v;
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

// Text sanitiser: primitives only, control characters removed, trimmed, cut to MAX_TEXT.
function clean_(v) {
  if (v === undefined || v === null) return '';
  var t = typeof v;
  if (t !== 'string' && t !== 'number' && t !== 'boolean') return '';
  var s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > MAX_TEXT) s = s.substring(0, MAX_TEXT);
  return s;
}

// Names are compared ignoring case and extra spaces.
function norm_(v) {
  return clean_(v).toLowerCase().replace(/\s+/g, ' ').trim();
}

function given_(v) {
  return v !== undefined && v !== null && String(v) !== '';
}

// Customer number -> only the last 3 digits stay visible.
function maskNumber_(v) {
  var d = String(v === undefined || v === null ? '' : v).replace(/\D/g, '');
  return d.length >= 4 ? '\u2022\u2022\u2022\u2022\u2022\u2022' + d.slice(-3) : (d ? '\u2022\u2022\u2022' : '');
}

function isEid_(s) {
  return /^[A-Za-z0-9._-]{1,40}$/.test(s);
}

function isDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  var dim = [31, ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= dim[mo - 1];
}

// Returns an error string, or null when the request carries a valid admin key.
function checkAdmin_(req) {
  var key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!key) return 'ADMIN_KEY is not set (Apps Script > Project Settings > Script properties)';
  var given = (req.adminKey === undefined || req.adminKey === null) ? '' : String(req.adminKey);
  if (!given) return 'Admin key required';
  if (!safeEqual_(given, String(key))) return 'Wrong admin key';
  return null;
}

// Returns an error string, or null when the request carries the supervisor key AND a supervisor name.
function checkSupervisor_(req) {
  var key = PropertiesService.getScriptProperties().getProperty('SUPERVISOR_KEY');
  if (!key) return 'SUPERVISOR_KEY is not set in Script properties';
  var given = (req.supKey === undefined || req.supKey === null) ? '' : String(req.supKey);
  if (!given) return 'Supervisor key required';
  if (!safeEqual_(given, String(key))) return 'Wrong supervisor key';
  if (!clean_(req.sup)) return 'Supervisor name required';
  return null;
}

// Who is calling? {error} (a key was sent but is wrong / not configured) or {role:'admin'|'sup'|'agent', sup}.
// A key that is sent must always be valid - it is never silently ignored.
function whoIs_(req) {
  if (given_(req.adminKey)) {
    var ea = checkAdmin_(req);
    return ea ? { error: ea } : { role: 'admin', sup: '' };
  }
  if (given_(req.supKey)) {
    var es = checkSupervisor_(req);
    return es ? { error: es } : { role: 'sup', sup: clean_(req.sup) };
  }
  return { role: 'agent', sup: '' };
}

function safeEqual_(a, b) {
  var diff = a.length ^ b.length;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function newId_() {
  return Date.now().toString(36) + '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 10);
}

function err_(msg) {
  return { error: msg };
}

function fail_(msg) {
  return { ok: false, error: msg };
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
