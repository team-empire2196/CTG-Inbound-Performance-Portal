/* updater.js - admin "Update Data": two Excel files (Premium + Mass) -> decrypt -> build -> publish to GitHub.
 * Everything happens inside the browser. The Excel password is never stored. The GitHub token is stored only
 * ENCRYPTED (AES-GCM, key from the Excel password via PBKDF2) on this device.
 */
(function () {
  'use strict';
  var G = window.GX, esc = G.esc, $ = G.$, toast = G.toast;
  var KEY = 'gx_gh';
  function lsGet() { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (e) { return {}; } }
  function lsSet(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  var te = new TextEncoder(), td = new TextDecoder();
  function b64e(u8) { var s = ''; for (var i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
  function b64d(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function kdf(pw, salt) {
    var k = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 150000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function sealToken(tok, pw) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), key = await kdf(pw, salt);
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, te.encode(tok)));
    return { s: b64e(salt), i: b64e(iv), c: b64e(ct) };
  }
  async function openToken(box, pw) {
    try { var key = await kdf(pw, b64d(box.s)); return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(box.i) }, key, b64d(box.c))); } catch (e) { return null; }
  }
  function monthLabel(k) { return new Date(k + '-15T00:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }

  /* ---- GitHub contents API ---- */
  async function gh(path, method, body, tok) {
    var r = await fetch('https://api.github.com' + path, { method: method, headers: { 'Authorization': 'Bearer ' + tok, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404 && method === 'GET') return null;
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error('GitHub says: ' + (j.message || r.status) + (r.status === 401 ? ' (token is wrong or expired)' : r.status === 403 ? ' (token needs "Contents: Read and write" permission for this repo)' : r.status === 404 ? ' (check owner / repo name)' : ''));
    return j;
  }
  async function putFile(c, path, text, msg, log) {
    var enc = '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + '/contents/' + path.split('/').map(encodeURIComponent).join('/');
    // fetch the current sha, then publish; if someone committed in between (409), re-fetch once and retry
    for (var attempt = 0; attempt < 2; attempt++) {
      var cur = await gh(enc + '?ref=' + encodeURIComponent(c.branch), 'GET', null, c.tok);
      try {
        await gh(enc, 'PUT', { message: msg, content: b64e(te.encode(text)), branch: c.branch, sha: cur && cur.sha }, c.tok);
        log('✔ published ' + path + ' (' + Math.round(text.length / 1024) + ' KB)');
        return;
      } catch (e) {
        if (attempt === 0 && /409|concurrent|does not match/i.test(String(e.message))) { log('… file changed on GitHub meanwhile, retrying ' + path); continue; }
        throw e;
      }
    }
  }

  function open() {
    var c = lsGet();
    G.modal('<h3>Update Data <button class="btn sm" id="upClose">Close</button></h3>' +
      '<p class="sm mut">Choose the two KPI Excel files (you can upload just one — the other one stays as it is). Everything is processed inside your browser.</p>' +
      '<div class="f">' +
      '<label>Premium Excel (.xlsx)<input type="file" id="upPrem" accept=".xlsx"></label>' +
      '<label>Mass Excel (.xlsx)<input type="file" id="upMass" accept=".xlsx"></label>' +
      '<label>Excel password<input type="password" id="upPw" autocomplete="off" placeholder="Password of the Excel files"></label>' +
      '<details class="card"><summary>GitHub publishing' + (c.owner ? ' · ' + esc(c.owner + '/' + c.repo) : ' · not set') + '</summary><div class="f" style="margin-top:10px">' +
      '<div class="f2"><label>Owner (GitHub user)<input id="ghOwner" value="' + esc(c.owner || '') + '" placeholder="your-github-name"></label><label>Repository<input id="ghRepo" value="' + esc(c.repo || '') + '" placeholder="genex-portal"></label></div>' +
      '<div class="f2"><label>Branch<input id="ghBranch" value="' + esc(c.branch || 'main') + '"></label><label>Data folder in repo<input id="ghDir" value="' + esc(c.dir || 'data') + '"></label></div>' +
      '<label>GitHub token ' + (c.tok ? '<span class="chip g">saved (encrypted)</span>' : '') + '<input id="ghTok" type="password" autocomplete="off" placeholder="' + (c.tok ? 'leave empty to use the saved one' : 'github_pat_…  (asked only the first time)') + '"></label>' +
      '<p class="hint sm mut">If GitHub is not set, you get the JSON files to download and upload yourself.</p></div></details>' +
      '<button class="btn primary big" id="upGo">Update everything</button><div class="log" id="upLog" hidden></div><div id="upOut"></div></div>', 'wide');
    $('#upClose').onclick = G.closeModal; $('#upGo').onclick = run;
  }

  async function run() {
    var logEl = $('#upLog'), out = $('#upOut'), go = $('#upGo'); logEl.hidden = false; logEl.textContent = ''; out.innerHTML = '';
    function log(m) { logEl.textContent += m + '\n'; logEl.scrollTop = logEl.scrollHeight; }
    var fP = $('#upPrem').files[0], fM = $('#upMass').files[0], pw = $('#upPw').value;
    if (!fP && !fM) { toast('Choose at least one Excel file', 'err'); return; }
    if (!pw) { toast('Type the Excel password', 'err'); return; }
    go.disabled = true;
    try {
      var dash = null;
      try { dash = await G.fetchJson('data/dashboard.json'); } catch (e) { log('(no existing data file found, starting fresh)'); }
      var months = {}, builtList = [];
      for (var job of [['Premium', fP], ['Mass', fM]]) {
        if (!job[1]) continue;
        log('\n== ' + job[0] + ': ' + job[1].name + ' (' + (job[1].size / 1048576).toFixed(1) + ' MB)');
        log('Unlocking the file…');
        var bytes = await GxDecrypt.decryptOffice(new Uint8Array(await job[1].arrayBuffer()), pw, null);
        log('Reading sheets…');
        var wb = await GxXlsx.open(bytes); bytes = null;
        var skipEids = {}, known = ((dash && dash.agents) || []).slice(); builtList.forEach(function (b) { known = known.concat(b.agents); });
        var skipNames = {}; known.forEach(function (a) { if (!a.rw && a.process !== job[0]) { skipEids[a.eid] = 1; skipNames[String(a.name).toLowerCase().replace(/\s+/g, ' ').trim()] = 1; } });
        var built = await GxBuild.buildProcess(wb, { process: job[0], fileName: job[1].name, skipEids: skipEids, skipNames: skipNames, log: log });
        log(GxBuild.verificationText(built));
        builtList.push(built); months[built.month] = 1;
      }
      var mk = Object.keys(months); if (mk.length > 1) throw new Error('The two files are for different months (' + mk.join(' and ') + '). Months are never mixed - upload files of the same month.');
      builtList.forEach(function (b) { dash = GxBuild.mergeDashboard(dash, b); });
      var json = JSON.stringify(dash), month = dash.month;
      var mjson; try { var ex = await G.fetchJson('data/months.json'); } catch (e) { ex = []; }
      var ml = ex.filter(function (m) { return m.key !== month; }); ml.push({ key: month, label: monthLabel(month) }); ml.sort(function (a, b) { return a.key < b.key ? 1 : -1; });
      mjson = JSON.stringify(ml);
      // publish
      var c = lsGet(), owner = $('#ghOwner').value.trim(), repo = $('#ghRepo').value.trim(), branch = $('#ghBranch').value.trim() || 'main', dir = $('#ghDir').value.trim().replace(/^\/+|\/+$/g, ''), tokIn = $('#ghTok').value.trim();
      var published = false;
      var tok = null;
      if (owner && repo) {
        tok = tokIn || (c.tok ? await openToken(c.tok, pw) : null);
        if (!tok) throw new Error(c.tok ? 'The saved GitHub token could not be opened with this password. Type the token again.' : 'Type your GitHub token (asked only the first time).');
        log('\nPublishing to GitHub ' + owner + '/' + repo + ' (' + branch + ')…');
        var cfg = { owner: owner, repo: repo, branch: branch, tok: tok }, base = dir ? dir + '/' : '', msg = 'Update performance data ' + month;
        await putFile(cfg, base + 'dashboard.json', json, msg, log);
        await putFile(cfg, base + month + '.json', json, msg, log);
        await putFile(cfg, base + 'months.json', mjson, msg, log);
        lsSet({ owner: owner, repo: repo, branch: branch, dir: dir, tok: tokIn ? await sealToken(tokIn, pw) : c.tok });
        published = true;
      }
      G.useDb(dash, ml);
      out.innerHTML = '<div class="banner info" style="margin-top:12px">✅ Data is ready for <b>' + esc(monthLabel(month)) + '</b> (' + dash.agents.length + ' agents).' + (published ? ' Published to GitHub. GitHub Pages needs 1–2 minutes; then press Ctrl+F5 (or pull to refresh) on other devices.' : ' GitHub is not set: download the 3 files below and upload them into the <b>data</b> folder of your repository.') + '</div>' +
        (published ? '' : '<div class="row" style="margin-top:8px">' + [['dashboard.json', json], [month + '.json', json], ['months.json', mjson]].map(function (f) { return '<a class="btn" download="' + f[0] + '" href="' + URL.createObjectURL(new Blob([f[1]], { type: 'application/json' })) + '">⬇ ' + f[0] + '</a>'; }).join('') + '</div>');
      G.renderView();
    } catch (e) {
      log('\nERROR: ' + (e.code === 'WRONG_PASSWORD' ? 'Wrong Excel password.' : e.message));
      out.innerHTML = '<div class="banner bad" style="margin-top:12px">' + esc(e.code === 'WRONG_PASSWORD' ? 'Wrong Excel password. Nothing was changed.' : e.message) + '</div>';
    } finally {
      // wipe secrets from the DOM and memory on every path (success, error, cancel)
      tok = null; pw = '';
      ['#upPw', '#ghTok', '#upPrem', '#upMass'].forEach(function (sel) { var el = $(sel); if (el) el.value = ''; });
      go.disabled = false;
    }
  }
  G.pages.updater = open;
})();
