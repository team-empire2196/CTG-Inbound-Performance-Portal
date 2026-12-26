/* auth.js - client-side login. HONEST NOTE: this is a screen gate, NOT real security.
 * All data sits in a public JSON file; anyone who knows the file address can read it.
 * Only SHA-256 hashes are stored here (never the plain passwords).
 * Change passwords with:  node scripts/make_hash.js ...  and paste the printed line here.
 * Supervisors (= team leaders) log in on supervisor.html with their NAME + one common password.
 */
(function () {
  'use strict';
  var ADMINS = [
    { user: 'rakib hossain', hash: '77d265294b996ee30ee7f6efc8438772e38af6bcb56f20da6c79bee14389a2e3', name: 'Md Rakib Hossain', title: 'Operation Manager', style: 'exec', photo: 'assets/rakib-hossain.jpg' },
    { user: 'niloy', hash: '334dc3472b4c678986f9245ee974f6ba11483a41dcfe8d0ee4e6f6a38c69e2c3', name: 'Md Ariful Mowla Neloy', title: 'Creator', style: 'creator' },
  ];
  var AGENT_COMMON = '5f6c47e66e844c711fc8b14048a8e741cfec318dd3b4acaa09f4c0ee8e5889a5'; // hash of 'agent:' + common password
  var SUP_COMMON = '71adecbaed8aac223a6c07e4dde768430e73f95b2a79b1d8d987dfda6fb87f8f'; // hash of 'sup:' + common supervisor password
  var AGENT_OWN = {
    // '20309743': '<hash of eid:password>',   (an agent with an own password can no longer use the common one)
  };
  var normUser = function (s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); };
  async function sha(s) {
    var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }
  // returns {role:'admin', user, name} | {role:'agent', eid} | null   (supervisors: see loginSupervisor)
  async function login(user, pass, hasAgent) {
    var u = normUser(user), p = String(pass || '');
    if (!u || !p) return null;
    var h = await sha(u + ':' + p), i;
    for (i = 0; i < ADMINS.length; i++) if (ADMINS[i].user === u && ADMINS[i].hash === h) return { role: 'admin', user: u, name: ADMINS[i].name, title: ADMINS[i].title, style: ADMINS[i].style, photo: ADMINS[i].photo };
    var eid = u.replace(/\s+/g, '');
    if (/^\d+$/.test(eid)) {
      var own = AGENT_OWN[eid];
      var ok = own ? own === await sha(eid + ':' + p) : AGENT_COMMON === await sha('agent:' + p);
      if (ok) return { role: 'agent', eid: eid };
    }
    return null;
  }
  // supervisor login: name must be one of the team leaders (names = list from the data) + the common supervisor password
  // returns {role:'supervisor', name, key} | null     (key = the typed password, sent to the Google Script as supKey)
  async function loginSupervisor(user, pass, names) {
    var u = normUser(user), p = String(pass || '');
    if (!u || !p) return null;
    var hit = (names || []).filter(function (n) { return normUser(n) === u; })[0];
    if (!hit || SUP_COMMON !== await sha('sup:' + p)) return null;
    return { role: 'supervisor', name: hit, key: p };
  }
  var SKEY = 'gx_session';
  function save(s) { try { sessionStorage.setItem(SKEY, JSON.stringify(s)); } catch (e) {} }
  function load() { try { var s = JSON.parse(sessionStorage.getItem(SKEY) || 'null'); if (s && s.role === 'admin' && !ADMINS.some(function (x) { return x.user === s.user; })) { sessionStorage.removeItem(SKEY); return null; } return s; } catch (e) { return null; } }
  function clear() { try { sessionStorage.removeItem(SKEY); sessionStorage.removeItem('gx_adminkey'); } catch (e) {} }
  window.GxAuth = { login: login, loginSupervisor: loginSupervisor, normUser: normUser, save: save, load: load, clear: clear, sha: sha };
})();
