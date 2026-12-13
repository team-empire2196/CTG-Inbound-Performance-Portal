/* store.js - shared storage layer for forms.
 * If config.json (or the admin setup panel) has a Google Apps Script URL -> shared storage (Google Sheet).
 * Otherwise -> "this device only" (localStorage) and the app shows a clear banner.
 */
(function () {
  'use strict';
  var KINDS = { cb: 'callbacks', ob: 'observations', ro: 'roster_requirements', adj: 'adjustments' };
  var cfg = { backendUrl: '' };
  var LS = 'gx_local_';

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function url() { return (lsGet('gx_backend_url', '') || cfg.backendUrl || '').trim(); }
  function connected() { return !!url(); }
  function adminKey() { try { return sessionStorage.getItem('gx_adminkey') || ''; } catch (e) { return ''; } }
  function setAdminKey(k) { try { sessionStorage.setItem('gx_adminkey', k); } catch (e) {} }

  function friendly(e, status) {
    var m = String(e && e.message || e);
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Failed to fetch. Check: (1) the Web app access is set to "Anyone", (2) the link ends with /exec, (3) internet is on.';
    if (/Unknown kind|Unknown action/i.test(m)) return m + ' - your Google Script is an old version. Open Apps Script > Deploy > Manage deployments > Edit > Version: New version > Deploy.';
    return m;
  }

  async function call(body) {
    var res;
    try {
      res = await fetch(url(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
    } catch (e) { throw new Error(friendly(e)); }
    var txt = await res.text(), j;
    try { j = JSON.parse(txt); } catch (e) { throw new Error('The backend did not answer with JSON. Is the link the /exec link of a Web app deployment?'); }
    if (!j.ok) throw new Error(friendly(new Error(j.error || 'Unknown error')));
    return j;
  }

  /* ---- local fallback ---- */
  function localAll(kind) { return lsGet(LS + kind, []); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function upsertKey(kind, d) {
    if (kind === 'ob') return [d.eid, d.option, d.itemKey, d.month].join('|');
    if (kind === 'ro') return [d.eid, d.forDate].join('|');
    return null;
  }

  async function add(kind, data) {
    if (connected()) return call({ action: 'add', kind: kind, data: data });
    var rows = localAll(kind), now = new Date().toISOString(), uk = upsertKey(kind, data);
    if (uk) {
      var ex = rows.filter(function (r) { return upsertKey(kind, r) === uk; })[0];
      if (ex) { Object.assign(ex, data, { updatedAt: now }); lsSet(LS + kind, rows); return { ok: true, id: ex.id, updated: true }; }
    }
    var row = Object.assign({ id: uid(), createdAt: now, updatedAt: now }, data);
    rows.push(row); lsSet(LS + kind, rows);
    return { ok: true, id: row.id, updated: false };
  }

  // opts: {eid, filters:{month,forDate,date}, admin:true}
  async function list(kind, opts) {
    opts = opts || {};
    if (connected()) {
      var body = { action: 'list', kind: kind, filters: opts.filters || {} };
      if (opts.admin) { body.adminKey = adminKey(); if (opts.eid) body.filters.eid = opts.eid; } else body.eid = opts.eid;
      var j = await call(body); return j.rows || [];
    }
    var f = opts.filters || {};
    return localAll(kind).filter(function (r) {
      if (!opts.admin && String(r.eid) !== String(opts.eid)) return false;
      return Object.keys(f).every(function (k) { return f[k] == null || f[k] === '' || String(r[k]) === String(f[k]); });
    });
  }

  async function del(kind, id) {
    if (connected()) return call({ action: 'del', kind: kind, id: id, adminKey: adminKey() });
    var rows = localAll(kind).filter(function (r) { return r.id !== id; }); lsSet(LS + kind, rows);
    return { ok: true, deleted: id };
  }

  async function health() {
    var u = url(); if (!u) throw new Error('No backend link saved yet.');
    var res; try { res = await fetch(u, { method: 'GET', redirect: 'follow' }); } catch (e) { throw new Error(friendly(e)); }
    var j; try { j = JSON.parse(await res.text()); } catch (e) { throw new Error('The link did not answer with JSON. Use the Web app link that ends with /exec.'); }
    if (!j.ok) throw new Error(j.error || 'Backend error');
    return j;
  }

  window.GxStore = {
    KINDS: KINDS, add: add, list: list, del: del, health: health, connected: connected, url: url,
    setUrl: function (u) { lsSet('gx_backend_url', (u || '').trim()); },
    adminKey: adminKey, setAdminKey: setAdminKey,
    init: function (c) { cfg = Object.assign(cfg, c || {}); }
  };
})();
