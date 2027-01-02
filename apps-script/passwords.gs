/* passwords.gs - password store for the portal (Google Sheet tab `passwords`).
 *
 * ADDITIVE: adds one sheet (`passwords`) and the actions pwd_salt, pwd_login, pwd_change, pwd_reset.
 * Nothing existing is renamed or deleted. Code.gs doPost calls pwdRoute_(req) before handle_().
 *
 * How it works (the password itself never reaches the sheet or the server):
 *   1. The browser derives h = PBKDF2-SHA256(salt, pre + password)  (or SHA-256 for legacy rows).
 *   2. The server stores verifier = SHA-256('v1:' + h). A sheet leak therefore cannot be used to log in.
 *   3. pwd_salt returns alg / s / i / pre for the row, so the browser can derive h.
 *   4. pwd_login / pwd_change compare the sent h with the stored verifier.
 *
 * Rows (column `key`):
 *   admin:<username>   agent:<EID>   sup:<team leader name, lower case>   mentor:<mentor name, lower case>
 *   common:agent  common:sup  common:mentor   (shared password, used when the person has no own row)
 * Columns: key | role | alg | s | i | pre | h | mustChange | updated
 *
 * Seed: run seedPasswords_() ONCE from the Apps Script editor. It copies the current hashes from js/auth.js,
 * so every current password keeps working. It does nothing if the rows already exist.
 */

var PW_SHEET = 'passwords';
var PW_HEADERS = ['key', 'role', 'alg', 's', 'i', 'pre', 'h', 'mustChange', 'updated'];
var PW_ROLES = { admin: 1, agent: 1, sup: 1, mentor: 1 };

// Route for pwd_* actions. Returns null for everything else so the other actions are unaffected.
function pwdRoute_(req) {
  var a = clean_(req.action);
  if (a.indexOf('pwd_') !== 0) return null;
  try {
    if (a === 'pwd_salt') return pwdSalt_(req);
    if (a === 'pwd_login') return pwdLogin_(req);
    if (a === 'pwd_change') return pwdChange_(req);
    if (a === 'pwd_reset') return pwdReset_(req);
    return fail_('Unknown password action');
  } catch (e) {
    return fail_('Password server error: ' + (e && e.message ? e.message : String(e)));
  }
}

function pwdSheet_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(PW_SHEET);
  if (!sh) {
    sh = ss.insertSheet(PW_SHEET);
    sh.getRange(1, 1, 1, PW_HEADERS.length).setValues([PW_HEADERS]);
    sh.setFrozenRows(1);
  }
  return sh;
}

// All rows as objects, plus the sheet row number (1-based, header = 1).
function pwdRows_() {
  var rows = pwdReadRows_();
  if (rows.length === 0) { seedPasswords_(); rows = pwdReadRows_(); } // first use: seed automatically, no manual Run needed
  return rows;
}

function pwdReadRows_() {
  var sh = pwdSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, PW_HEADERS.length).getValues();
  return vals.map(function (r, idx) {
    var o = {};
    PW_HEADERS.forEach(function (h, j) { o[h] = r[j]; });
    o._row = idx + 2;
    return o;
  });
}

function pwdFind_(rows, key) {
  for (var i = 0; i < rows.length; i++) if (String(rows[i].key) === key) return rows[i];
  return null;
}

// own row if it exists, otherwise the common row of the role. Returns null when neither exists.
function pwdResolve_(rows, key, role) {
  return pwdFind_(rows, key) || pwdFind_(rows, 'common:' + role);
}

function pwdHex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length < 2 ? '0' + v : v; }).join('');
}

function pwdVerifier_(h) {
  return pwdHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'v1:' + String(h)));
}

function pwdKeyOk_(key, role) {
  if (!PW_ROLES[role]) return false;
  if (!key || key.length > 200) return false;
  if (key.indexOf(role + ':') !== 0) return false;
  if (role === 'agent' && !/^agent:\d+$/.test(key)) return false;
  return true;
}

function pwdHexOk_(h) {
  return /^[0-9a-f]{40,128}$/.test(String(h || ''));
}

function pwdSalt_(req) {
  var key = clean_(req.key), role = clean_(req.role);
  if (!pwdKeyOk_(key, role)) return fail_('Unknown account');
  var row = pwdResolve_(pwdRows_(), key, role);
  if (!row) return fail_('Unknown account');
  return { ok: true, alg: String(row.alg), s: String(row.s || ''), i: Number(row.i) || 0, pre: String(row.pre) };
}

function pwdLogin_(req) {
  var key = clean_(req.key), role = clean_(req.role);
  if (!pwdKeyOk_(key, role) || !pwdHexOk_(req.h)) return fail_('Wrong key or name');
  var row = pwdResolve_(pwdRows_(), key, role);
  if (!row || !safeEqual_(String(row.h), pwdVerifier_(req.h))) return fail_('Wrong key or name');
  return { ok: true, mustChange: String(row.mustChange).toUpperCase() === 'TRUE' };
}

// user changes their own password: old password must match, then the own row is written
function pwdChange_(req) {
  var key = clean_(req.key), role = clean_(req.role);
  if (!pwdKeyOk_(key, role) || !pwdHexOk_(req.h) || !pwdHexOk_(req.nh)) return fail_('Bad request');
  var rows = pwdRows_();
  var row = pwdResolve_(rows, key, role);
  if (!row || !safeEqual_(String(row.h), pwdVerifier_(req.h))) return fail_('Current password is wrong');
  pwdWrite_(rows, key, role, { alg: 'pbkdf2', s: clean_(req.s), i: Number(req.i) || 210000, pre: key + ':', h: pwdVerifier_(req.nh), mustChange: false });
  return { ok: true };
}

// admin resets someone's password to a temporary one (admin never sees the real password)
function pwdReset_(req) {
  var denied = checkAdmin_(req);
  if (denied) return fail_(denied);
  var key = clean_(req.key), role = clean_(req.role);
  if (!pwdKeyOk_(key, role) || !pwdHexOk_(req.nh)) return fail_('Bad request');
  pwdWrite_(pwdRows_(), key, role, { alg: 'pbkdf2', s: clean_(req.s), i: Number(req.i) || 210000, pre: key + ':', h: pwdVerifier_(req.nh), mustChange: true });
  return { ok: true };
}

// upsert the own row for key
function pwdWrite_(rows, key, role, v) {
  var sh = pwdSheet_();
  var row = pwdFind_(rows, key);
  var vals = [key, role, v.alg, v.s, v.i, v.pre, v.h, v.mustChange ? 'TRUE' : 'FALSE', new Date()];
  if (row) sh.getRange(row._row, 1, 1, PW_HEADERS.length).setValues([vals]);
  else sh.appendRow(vals);
}

// ONE-TIME seed from js/auth.js (current hashes). Runs automatically on first use when the sheet has no rows,
// and can also be run from the editor. Skips rows that already exist.
function seedPasswords_() {
  var sh = pwdSheet_();
  var have = {};
  pwdReadRows_().forEach(function (r) { have[String(r.key)] = true; });
  var seeds = [
    // legacy unsalted SHA-256 of 'niloy:' + password (admin)
    { key: 'admin:niloy', role: 'admin', alg: 'sha', s: '', i: 0, pre: 'niloy:', legacy: '334dc3472b4c678986f9245ee974f6ba11483a41dcfe8d0ee4e6f6a38c69e2c3' },
    // legacy unsalted SHA-256 of 'rakib hossain:' + password (admin)
    { key: 'admin:rakib hossain', role: 'admin', alg: 'sha', s: '', i: 0, pre: 'rakib hossain:', legacy: '77d265294b996ee30ee7f6efc8438772e38af6bcb56f20da6c79bee14389a2e3' },
    // shared agent password: legacy sha256('agent:' + password)
    { key: 'common:agent', role: 'agent', alg: 'sha', s: '', i: 0, pre: 'agent:', legacy: '5f6c47e66e844c711fc8b14048a8e741cfec318dd3b4acaa09f4c0ee8e5889a5' },
    // shared supervisor password: legacy sha256('sup:' + password)
    { key: 'common:sup', role: 'sup', alg: 'sha', s: '', i: 0, pre: 'sup:', legacy: '71adecbaed8aac223a6c07e4dde768430e73f95b2a79b1d8d987dfda6fb87f8f' },
    // shared mentor password: PBKDF2 of 'mentor:' + password (already derived in auth.js)
    { key: 'common:mentor', role: 'mentor', alg: 'pbkdf2', s: '9DyRDzeub2fJyLYSXRnw9Q', i: 210000, pre: 'mentor:', legacy: '20194f355a82c6d937002ee20bd3e3ca865eda0c8edf1fec2dc93dfd72880505' }
  ];
  var added = 0;
  seeds.forEach(function (x) {
    if (have[x.key]) return;
    sh.appendRow([x.key, x.role, x.alg, x.s, x.i, x.pre, pwdVerifier_(x.legacy), 'FALSE', new Date()]);
    added++;
  });
  Logger.log('seedPasswords_: added ' + added + ' row(s)');
}
