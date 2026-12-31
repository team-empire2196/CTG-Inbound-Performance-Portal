/* store.js - shared storage layer for forms.
 * If config.json (or the admin setup panel) has a Google Apps Script URL -> shared storage (Google Sheet).
 * Otherwise -> "this device only" (localStorage) and the app shows a clear banner.
 */
(function () {
  'use strict';
  var KINDS = { cb: 'callbacks', sc: 'supervisor_calls', ob: 'observations', ro: 'roster_requirements', adj: 'adjustments', ev: 'employee_voice', tk: 'tl_kpi_manual', dt: 'daily_tasks', ma: 'mentor_audits', mtgt: 'mentor_targets' };
  var me = { sup: '', key: '' }; // the logged-in supervisor (set by boot.js): name + the SUPERVISOR_KEY typed at login
  var cfg = { backendUrl: '' };
  var LS = 'gx_local_';

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  // localStorage can be full (or blocked); callers show the error - never fail silently
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) {
      var full = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
      throw new Error(full
        ? 'This device\'s local storage is full. Old entries on this device can no longer be saved - use a backend link (Setup panel) or clear old site data.'
        : 'Could not save on this device (' + (e && e.name || 'storage error') + '). Private/incognito mode or blocked storage can cause this - entries will not persist.');
    }
  }

  function url() { return (lsGet('gx_backend_url', '') || cfg.backendUrl || '').trim(); }
  function connected() { return !!url(); }
  function adminKey() { try { return sessionStorage.getItem('gx_adminkey') || ''; } catch (e) { return ''; } }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function maskNum(n) { var s = String(n || ''); return s.length <= 3 ? s : '••••••' + s.slice(-3); }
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
    // a proxy or wrong link can answer 401/403/404/500 with HTML - check the status before parsing
    if (!res.ok) throw new Error('The backend answered HTTP ' + res.status + (res.status === 401 || res.status === 403 ? ' (access denied - the Web app access must be "Anyone")' : res.status === 404 ? ' (link not found - use the /exec link of the current deployment)' : ' (server error - try again or redeploy the script)'));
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
    if (kind === 'tk') return [norm(d.tl), d.month].join('|');
    if (kind === 'dt') return [d.type, norm(d.name), d.date].join('|'); // one daily-task sheet per person per day
    if (kind === 'mtgt') return [norm(d.mentor), d.month].join('|'); // one monthly target per mentor per month
    return null;
  }

  // supervisors identify themselves with supKey + sup on every call (the Google Script checks them)
  function who(body) { if (me.sup) { body.supKey = me.key; body.sup = me.sup; } return body; }

  async function add(kind, data) {
    if (connected()) { var ab = who({ action: 'add', kind: kind, data: data }); if ((kind === 'tk' || kind === 'mtgt') && !me.sup) ab.adminKey = adminKey(); return call(ab); }
    var rows = localAll(kind), now = new Date().toISOString(), uk = upsertKey(kind, data);
    if (uk) {
      var ex = rows.filter(function (r) { return upsertKey(kind, r) === uk; })[0];
      if (ex) { Object.assign(ex, data, { updatedAt: now }); lsSet(LS + kind, rows); return { ok: true, id: ex.id, updated: true }; }
    }
    var row = Object.assign({ id: uid(), createdAt: now, updatedAt: now }, data);
    rows.push(row); lsSet(LS + kind, rows);
    return { ok: true, id: row.id, updated: false };
  }

  // opts: {eid, filters:{month,forDate,date,sup,tl}, admin:true}  or  {sup:true} (the logged-in supervisor)  or {eid} (an agent: own rows)
  async function list(kind, opts) {
    opts = opts || {};
    if (connected()) {
      var body = { action: 'list', kind: kind, filters: opts.filters || {} };
      if (opts.admin) { body.adminKey = adminKey(); if (opts.eid) body.filters.eid = opts.eid; } else if (opts.sup) who(body); else body.eid = opts.eid;
      var j = await call(body); return j.rows || [];
    }
    // local fallback (this device only) with the same visibility rules as the Google Script
    var f = opts.filters || {};
    return localAll(kind).filter(function (r) {
      if (opts.sup) {
        if (kind === 'cb' || kind === 'ob' || kind === 'tk') { if (norm(r.tl) !== norm(me.sup)) return false; }
        else if (kind === 'adj') { if (norm(r.supervisor) !== norm(me.sup) && norm(r.tl) !== norm(me.sup)) return false; }
        else if (kind === 'dt') { if (norm(r.name) !== norm(me.sup)) return false; } // a TL or mentor sees only their own sheet
        else if (kind === 'ma' || kind === 'mtgt') { if (norm(kind === 'ma' ? r.auditor : r.mentor) !== norm(me.sup)) return false; } // a mentor sees only their own audits and target
      } else if (!opts.admin && String(r.eid) !== String(opts.eid)) return false;
      return Object.keys(f).every(function (k) { return f[k] == null || f[k] === '' || String(r[k]) === String(f[k]); });
    }).map(function (r) { return (opts.sup && kind === 'sc' && norm(r.sup) !== norm(me.sup)) ? Object.assign({}, r, { number: maskNum(r.number) }) : r; });
  }

  // counts only, for the mentor comparison: the Google Script returns per-mentor numbers, never other mentors' records
  async function maStats() {
    if (connected()) { var j = await call(who({ action: 'maStats' })); return j.stats || []; }
    var rows = localAll('ma');
    var today = new Date().toISOString().slice(0, 10);
    return window.GxMAuditCore.mentorSummary(rows, today, targetsLocal());
  }
  function targetsLocal() { var t = {}; localAll('mtgt').forEach(function (r) { if (r.month === new Date().toISOString().slice(0, 7)) t[norm(r.mentor)] = +r.target; }); return t; }

  async function del(kind, id) {
    if (connected()) return call(who({ action: 'del', kind: kind, id: id, adminKey: me.sup ? '' : adminKey() }));
    var rows = localAll(kind).filter(function (r) { return r.id !== id; }); lsSet(LS + kind, rows);
    return { ok: true, deleted: id };
  }

  async function health() {
    var u = url(); if (!u) throw new Error('No backend link saved yet.');
    var res; try { res = await fetch(u, { method: 'GET', redirect: 'follow' }); } catch (e) { throw new Error(friendly(e)); }
    if (!res.ok) throw new Error('The backend answered HTTP ' + res.status + ' - use the /exec link of the current deployment.');
    var j; try { j = JSON.parse(await res.text()); } catch (e) { throw new Error('The link did not answer with JSON. Use the Web app link that ends with /exec.'); }
    if (!j.ok) throw new Error(j.error || 'Backend error');
    return j;
  }

  window.GxStore = {
    KINDS: KINDS, add: add, list: list, del: del, maStats: maStats, health: health, connected: connected, url: url,
    setUrl: function (u) { lsSet('gx_backend_url', (u || '').trim()); },
    adminKey: adminKey, setAdminKey: setAdminKey,
    setSupervisor: function (name, key) { me.sup = name || ''; me.key = key || ''; },
    init: function (c) { cfg = Object.assign(cfg, c || {}); }
  };
})();
