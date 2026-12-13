/* auth.js - client-side login. HONEST NOTE: this is a screen gate, NOT real security.
 * All data sits in a public JSON file; anyone who knows the file address can read it.
 * Only SHA-256 hashes are stored here (never the plain passwords).
 * Change passwords with:  node scripts/make_hash.js ...  and paste the printed line here.
 * Team leaders have NO login on purpose.
 */
(function () {
  'use strict';
  var ADMINS = [
    { user: 'ctg genex', hash: '8abc245b1865d64cfb194b6a951d69f0b6b0184d769f9431f0b9834707089fb5', name: 'Md Rakib Hossain', title: 'Operation Manager', style: 'exec' },
    { user: 'niloy', hash: '334dc3472b4c678986f9245ee974f6ba11483a41dcfe8d0ee4e6f6a38c69e2c3', name: 'Md Ariful Mowla Neloy', title: 'Creator', style: 'creator' },
  ];
  var AGENT_COMMON = '5f6c47e66e844c711fc8b14048a8e741cfec318dd3b4acaa09f4c0ee8e5889a5'; // hash of 'agent:' + common password
  var AGENT_OWN = {
    // '20309743': '<hash of eid:password>',   (an agent with an own password can no longer use the common one)
  };
  var normUser = function (s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); };
  async function sha(s) {
    var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }
  // returns {role:'admin', user, name} | {role:'agent', eid} | null
  async function login(user, pass, hasAgent) {
    var u = normUser(user), p = String(pass || '');
    if (!u || !p) return null;
    var h = await sha(u + ':' + p), i;
    for (i = 0; i < ADMINS.length; i++) if (ADMINS[i].user === u && ADMINS[i].hash === h) return { role: 'admin', user: u, name: ADMINS[i].name, title: ADMINS[i].title, style: ADMINS[i].style };
    var eid = u.replace(/\s+/g, '');
    if (/^\d+$/.test(eid)) {
      var own = AGENT_OWN[eid];
      var ok = own ? own === await sha(eid + ':' + p) : AGENT_COMMON === await sha('agent:' + p);
      if (ok) return { role: 'agent', eid: eid };
    }
    return null;
  }
  var SKEY = 'gx_session';
  function save(s) { try { sessionStorage.setItem(SKEY, JSON.stringify(s)); } catch (e) {} }
  function load() { try { return JSON.parse(sessionStorage.getItem(SKEY) || 'null'); } catch (e) { return null; } }
  function clear() { try { sessionStorage.removeItem(SKEY); sessionStorage.removeItem('gx_adminkey'); } catch (e) {} }
  window.GxAuth = { login: login, save: save, load: load, clear: clear, sha: sha };
})();
