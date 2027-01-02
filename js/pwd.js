/* pwd.js - password management (self-change for every role, admin reset, forced change after a reset).
 * The password is hashed IN THE BROWSER (PBKDF2-SHA256, same scheme as auth.js). Only digests travel to the
 * Google Script (apps-script/passwords.gs), and the sheet stores a verifier of the digest, never the password.
 * Admin reset: the admin generates a temporary password, gives it to the user, and never sees the user's real one.
 */
(function () {
  'use strict';
  var G = window.GX || (window.GX = {}), esc = G.esc, $ = G.$;
  var KDF = 210000;
  var te = new TextEncoder();

  function hex(u8) { return Array.prototype.map.call(u8, function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  function b64u(u8) {
    var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(s) {
    var b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function newSalt() { var u = new Uint8Array(16); crypto.getRandomValues(u); return b64u(u); }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  // same derivation as auth.js: legacy rows = SHA-256(pre + password); others = PBKDF2-SHA256(salt, pre + password)
  async function derive(alg, s, i, pre, pass) {
    var pre_pass = String(pre) + String(pass);
    if (alg === 'sha') return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(pre_pass))));
    var key = await crypto.subtle.importKey('raw', te.encode(pre_pass), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64u(s), iterations: Number(i) || KDF, hash: 'SHA-256' }, key, 256);
    return hex(new Uint8Array(bits));
  }

  function backendUrl() {
    var ls = ''; try { ls = localStorage.getItem('gx_backend_url') || ''; } catch (e) {}
    return (ls || (G.cfg && G.cfg.backendUrl) || '').trim();
  }
  async function post(body) {
    var res;
    try {
      res = await fetch(backendUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
    } catch (e) { return { ok: false, error: 'Network error. Check the connection and try again.' }; }
    try { return await res.json(); } catch (e) { return { ok: false, error: 'Bad response from the server' }; }
  }

  // key + role as the server knows them
  function keyOf(role, name) {
    if (role === 'agent') return 'agent:' + String(name).replace(/\s+/g, '');
    if (role === 'sup') return 'sup:' + norm(name);
    if (role === 'mentor') return 'mentor:' + norm(name);
    return 'admin:' + norm(name);
  }
  function ident(user) {
    if (user.role === 'agent') return { role: 'agent', name: user.eid };
    if (user.role === 'supervisor') return { role: 'sup', name: user.name };
    if (user.role === 'mentor') return { role: 'mentor', name: user.name };
    return { role: 'admin', name: user.user };
  }

  // used by auth.js at login (SERVER_PWD). Returns {mustChange} when the password is right, otherwise null.
  async function verify(role, key, pass) {
    var s = await post({ action: 'pwd_salt', key: key, role: role });
    if (!s || !s.ok) return null;
    var h = await derive(s.alg, s.s, s.i, s.pre, pass);
    var v = await post({ action: 'pwd_login', key: key, role: role, h: h });
    return v && v.ok ? { mustChange: !!v.mustChange } : null;
  }

  // user changes their own password
  async function changeOwn(user, oldPass, newPass) {
    var id = ident(user), key = keyOf(id.role, id.name);
    var s = await post({ action: 'pwd_salt', key: key, role: id.role });
    if (!s || !s.ok) return { ok: false, error: 'Your account was not found' };
    var h = await derive(s.alg, s.s, s.i, s.pre, oldPass);
    var salt = newSalt();
    var nh = await derive('pbkdf2', salt, KDF, key + ':', newPass);
    return post({ action: 'pwd_change', key: key, role: id.role, h: h, s: salt, i: KDF, nh: nh });
  }

  // admin: set a temporary password for someone. Returns the temp password (shown once to the admin).
  async function adminReset(role, name, adminKey) {
    var key = keyOf(role, name);
    var temp = tempPassword();
    var salt = newSalt();
    var nh = await derive('pbkdf2', salt, KDF, key + ':', temp);
    var r = await post({ action: 'pwd_reset', key: key, role: role, adminKey: adminKey, s: salt, i: KDF, nh: nh });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Reset failed' };
    return { ok: true, temp: temp };
  }

  function tempPassword() {
    var chars = 'abcdefghjkmnpqrstuvwxyz23456789', u = new Uint8Array(10), out = '';
    crypto.getRandomValues(u);
    for (var i = 0; i < u.length; i++) out += chars[u[i] % chars.length];
    return out;
  }

  function validNew(p, old) {
    if (p.length < 8) return 'New password must be at least 8 characters';
    if (p === old) return 'New password must be different from the current one';
    return '';
  }

  /* ---- UI ---- */
  function field(id, label, extra) {
    return '<label>' + esc(label) + '<input id="' + id + '" type="password" autocomplete="new-password" ' + (extra || '') + '></label>';
  }

  G.pages.pwd = function () {
    var u = G.user || {};
    var admin = u.role === 'admin';
    var html = '<div class="card"><h3>Change my password</h3>' +
      '<p class="sm mut">Use at least 8 characters. Your new password is stored only as a hash.</p>' +
      '<form class="f" id="pwdSelfForm">' + field('pwdOld', 'Current password') + field('pwdNew', 'New password') + field('pwdNew2', 'Confirm new password') +
      '<div class="row"><button class="btn primary" type="submit">Change password</button></div><div id="pwdSelfMsg" class="sm"></div></form></div>';
    if (admin) {
      html += '<div class="card" style="margin-top:12px"><h3>Reset a user\'s password</h3>' +
        '<p class="sm mut">Creates a temporary password. The user must change it at next login. You cannot see the user\'s real password.</p>' +
        '<form class="f" id="pwdResetForm"><label>Role<select id="pwdRRole"><option value="agent">Agent</option><option value="sup">Team Leader (supervisor)</option><option value="mentor">Mentor</option><option value="admin">Admin</option></select></label>' +
        '<label>Agent EID / name<input id="pwdRName" placeholder="e.g. 20309743 or team leader name" autocomplete="off"></label>' +
        '<div class="row"><button class="btn primary" type="submit">Generate temporary password</button></div><div id="pwdResetMsg" class="sm"></div></form></div>';
    }
    return html;
  };

  function msg(id, text, bad) {
    var el = document.getElementById(id); if (!el) return;
    el.innerHTML = text ? '<div class="banner ' + (bad ? 'bad' : 'ok') + ' sm">' + esc(text) + '</div>' : '';
  }

  document.addEventListener('submit', async function (ev) {
    var f = ev.target;
    if (f.id === 'pwdSelfForm') {
      ev.preventDefault();
      var o = $('#pwdOld').value, n = $('#pwdNew').value, n2 = $('#pwdNew2').value;
      var bad = validNew(n, o);
      if (!bad && n !== n2) bad = 'The two new passwords do not match';
      if (bad) return msg('pwdSelfMsg', bad, true);
      msg('pwdSelfMsg', 'Saving…', false);
      var r = await changeOwn(G.user, o, n);
      if (r && r.ok) { $('#pwdOld').value = $('#pwdNew').value = $('#pwdNew2').value = ''; msg('pwdSelfMsg', 'Password changed.', false); }
      else msg('pwdSelfMsg', (r && r.error) || 'Could not change the password', true);
      return;
    }
    if (f.id === 'pwdResetForm') {
      ev.preventDefault();
      var role = $('#pwdRRole').value, name = $('#pwdRName').value.trim();
      if (!name) return msg('pwdResetMsg', 'Type the EID or name', true);
      var ak = ''; try { ak = sessionStorage.getItem('gx_adminkey') || ''; } catch (e) {}
      if (!ak) return msg('pwdResetMsg', 'Admin key is needed. Log in again and enter the admin key.', true);
      msg('pwdResetMsg', 'Working…', false);
      var rr = await adminReset(role, name, ak);
      if (rr.ok) msg('pwdResetMsg', 'Temporary password for ' + name + ': ' + rr.temp + '  (give it to the user. It will not be shown again.)', false);
      else msg('pwdResetMsg', rr.error, true);
    }
  });

  // after an admin reset the user must choose a new password before entering. Called from boot.js login.
  async function forceChange(r, oldPass) {
    var id = ident(r), key = keyOf(id.role, id.name);
    return new Promise(function (resolve) {
      var ov = document.createElement('div');
      ov.className = 'pwd-force';
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px';
      ov.innerHTML = '<form class="card f" style="max-width:360px;width:100%"><h3>Set a new password</h3>' +
        '<p class="sm mut">Your password was reset. Choose a new one to continue.</p>' +
        field('pwdF1', 'New password') + field('pwdF2', 'Confirm new password') +
        '<div class="row"><button class="btn primary" type="submit">Save and continue</button></div><div id="pwdFMsg" class="sm"></div></form>';
      document.body.appendChild(ov);
      ov.querySelector('form').onsubmit = async function (ev) {
        ev.preventDefault();
        var a = ov.querySelector('#pwdF1').value, b = ov.querySelector('#pwdF2').value;
        var bad = validNew(a, oldPass); if (!bad && a !== b) bad = 'The two passwords do not match';
        if (bad) { ov.querySelector('#pwdFMsg').innerHTML = '<div class="banner bad sm">' + esc(bad) + '</div>'; return; }
        var salt = newSalt();
        var s = await post({ action: 'pwd_salt', key: key, role: id.role });
        if (!s || !s.ok) { ov.querySelector('#pwdFMsg').innerHTML = '<div class="banner bad sm">Account not found</div>'; return; }
        var h = await derive(s.alg, s.s, s.i, s.pre, oldPass);
        var nh = await derive('pbkdf2', salt, KDF, key + ':', a);
        var res = await post({ action: 'pwd_change', key: key, role: id.role, h: h, s: salt, i: KDF, nh: nh });
        if (res && res.ok) { ov.remove(); resolve(true); }
        else ov.querySelector('#pwdFMsg').innerHTML = '<div class="banner bad sm">' + esc((res && res.error) || 'Could not save') + '</div>';
      };
    });
  }

  window.GxPwd = { verify: verify, changeOwn: changeOwn, adminReset: adminReset, forceChange: forceChange, derive: derive };
})();
