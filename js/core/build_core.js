/* build_core.js - turns ONE KPI workbook (Premium or Mass) into portal data.
 * One single code path is used by the browser updater AND by the command line script, so both always give the
 * exact same JSON. Sheets are found by NAME (with aliases) and columns by HEADER TEXT, never by fixed position.
 * Nothing is invented: every number comes from your sheets, and key numbers are re-computed from the raw
 * sheets and compared with your KPI sheet (see "verification").
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GxBuild = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- small helpers ---------- */
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function nameKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string') { var t = v.trim(); if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(t)) return null; var n = parseFloat(t); return t.slice(-1) === '%' ? n / 100 : n; }
    return null;
  }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function eidOf(v) { var s = str(v); if (/^\d+(\.0+)?$/.test(s)) return s.replace(/\.0+$/, ''); return null; }
  function hms(v) { // 'H:MM:SS' -> seconds
    if (typeof v === 'number') return Math.round(v);
    var m = /^(-?)(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(str(v)); if (!m) return null;
    var s = (+m[2]) * 3600 + (+m[3]) * 60 + (+(m[4] || 0)); return m[1] ? -s : s;
  }
  function fmtHMS(sec) { if (sec == null) return ''; var neg = sec < 0; sec = Math.abs(Math.round(sec)); var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return (neg ? '-' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function round(n, d) { if (n == null) return null; var f = Math.pow(10, d == null ? 6 : d); return Math.round(n * f) / f; }
  function isoDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(s)); return m ? m[1] + '-' + m[2] + '-' + m[3] : null; }
  function cut(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  // mask a phone-like number: keep only the last 3 digits
  function maskNum(s) { var d = str(s).replace(/\D/g, ''); return d.length >= 4 ? '••••••' + d.slice(-3) : (d ? '•••' : ''); }
  function maskText(t) {
    return str(t).replace(/(\+?\d[\d \-]{6,}\d)/g, function (m) { var d = m.replace(/\D/g, ''); return d.length >= 8 ? '••••••' + d.slice(-3) : m; });
  }
  function stripGps(t) {
    return t
      .replace(/\b(?:lat(?:itude)?|long(?:itude)?|lng|gps(?:\s*location)?)\s*(?:and|\/|&)?\s*(?:lat(?:itude)?|long(?:itude)?|lng)?\s*[:=\-]?\s*-?\d{1,3}\.\d+(?:\s*[,;\/]\s*-?\d{1,3}\.\d+)?/gi, '[GPS removed]')
      .replace(/-?\d{1,2}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}/g, '[GPS removed]');
  }
  function cleanText(t, n) { return cut(maskText(stripGps(str(t).replace(/\r/g, ''))), n || 700); }

  function findSheet(wb, aliases, required, label) {
    var names = wb.sheetNames, want = aliases.map(norm), i, j;
    for (i = 0; i < want.length; i++) for (j = 0; j < names.length; j++) if (norm(names[j]) === want[i]) return names[j];
    for (i = 0; i < want.length; i++) for (j = 0; j < names.length; j++) if (norm(names[j]).indexOf(want[i]) === 0) return names[j];
    if (required) throw new Error('Sheet not found: "' + (label || aliases[0]) + '" (looked for: ' + aliases.join(' / ') + '). Sheets in this file: ' + names.join(', '));
    return null;
  }
  // locate columns by header text. spec = {key:[aliases], ...}. opt = keys that may be missing. nth = {key:2} to pick the 2nd match
  function cols(row, spec, opt, sheetLabel, nth) {
    var out = {}, miss = [];
    Object.keys(spec).forEach(function (k) {
      var want = spec[k].map(norm), hits = [];
      for (var i = 0; i < row.length; i++) { var h = norm(row[i]); if (h && want.indexOf(h) >= 0) hits.push(i); }
      var pick = hits[(nth && nth[k] ? nth[k] : 1) - 1];
      if (pick == null && nth && nth[k] && hits.length) pick = hits[hits.length - 1];
      if (pick == null) { if (!opt || opt.indexOf(k) < 0) miss.push(spec[k][0]); out[k] = -1; } else out[k] = pick;
    });
    if (miss.length) throw new Error('Sheet "' + sheetLabel + '": column "' + miss.join('", "') + '" not found. Please check the header text (aliases are supported, see build_core.js).');
    return out;
  }
  function findHeaderRow(rows, spec, maxScan) {
    var need = Object.keys(spec).map(function (k) { return spec[k].map(norm); });
    for (var r = 0; r < Math.min(rows.length, maxScan || 20); r++) {
      var hs = (rows[r] || []).map(norm), ok = true;
      for (var n = 0; n < need.length && ok; n++) ok = need[n].some(function (a) { return hs.indexOf(a) >= 0; });
      if (ok) return r;
    }
    return -1;
  }

  /* ---------- KPI parameter catalogue (matched by the group title in the KPI sheet) ---------- */
  var PARAMS = [
    { k: 'ce', re: /critical error/, label: 'Critical Error (CE)', unit: 'pct', better: 'lower' },
    { k: 'emp', re: /empathy/, label: 'Empathy', unit: 'pct', better: 'higher' },
    { k: 'fcr', re: /first call/, label: 'First Call Resolution (FCR)', unit: 'pct', better: 'higher' },
    { k: 'esc', re: /escalation/, label: 'Escalation Accuracy', unit: 'pct', better: 'higher', bonus: true },
    { k: 'sd', re: /service delivery/, label: 'Service Delivery (valid complaints)', unit: 'count', better: 'lower' },
    { k: 'adh', re: /schedule adherence/, label: 'Schedule Adherence', unit: 'pct', better: 'higher' },
    { k: 'lhc', re: /login hour/, label: 'Login Hour Compliance', unit: 'pct', better: 'higher' },
    { k: 'aht', re: /^aht/, label: 'AHT (sec)', unit: 'sec', better: 'lower' },
    { k: 'csat', re: /csat|cfs/, label: 'CSAT / CFS', unit: 'pct', better: 'higher' },
    { k: 'brk', re: /break/, label: 'Break (vs target)', unit: 'pct', better: 'lower' },
    { k: 'dkb', re: /dkb/, label: 'DKB Attendance', unit: 'pct', better: 'higher', bonus: true },
    { k: 'quiz', re: /quiz/, label: 'Quiz Score', unit: 'pct', better: 'higher', bonus: true }
  ];
  var TAIL = [
    { k: 'scorable', re: /scor(e)?able/ }, { k: 'total', re: /^total( score)?$/ },
    { k: 'final', re: /final score|^age$/ }, { k: 'cat', re: /^category$/ }
  ];

  function parseKpi(rows, label, warn) {
    var sections = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || [];
      if (norm(r[0]) === 'id' && norm(r[1]) === 'name') sections.push({ hdr: i, grp: i - 1 });
    }
    if (!sections.length) throw new Error('Sheet "' + label + '": header row with "ID" and "Name" not found.');
    var agents = [], params = null;
    sections.forEach(function (sec, si) {
      var hdr = rows[sec.hdr], grp = rows[sec.grp] || [];
      var secName = str(grp[0]).replace(/\s+/g, ' ') || ('Section ' + (si + 1));
      // slab rows (the 5 non-empty rows above the group row, not agent rows)
      var slab = [], k = sec.grp - 1;
      while (k >= 0 && slab.length < 5) {
        var rr = rows[k] || [];
        if (eidOf(rr[0])) break;
        if (rr.some(function (v) { return v != null && v !== ''; })) slab.unshift(rr);
        k--;
      }
      // group spans
      var labels = [];
      for (var c = 3; c < grp.length; c++) {
        var t = norm(grp[c]); if (!t || t.indexOf('valid complaint against') === 0) continue;
        var key = null;
        for (var p = 0; p < PARAMS.length && !key; p++) if (PARAMS[p].re.test(t)) key = PARAMS[p].k;
        for (var q = 0; q < TAIL.length && !key; q++) if (TAIL[q].re.test(t)) key = TAIL[q].k;
        if (key) labels.push({ idx: c, key: key });
      }
      var spans = [];
      labels.forEach(function (l, i2) {
        var end = (i2 + 1 < labels.length ? labels[i2 + 1].idx : hdr.length) - 1;
        var last = spans[spans.length - 1];
        if (last && last.key === l.key) last.end = end; else spans.push({ key: l.key, start: l.idx, end: end });
      });
      var spec = {};
      var tailIdx = {};
      spans.forEach(function (s) {
        var tail = TAIL.filter(function (t2) { return t2.k === s.key; })[0];
        if (tail) { tailIdx[s.key] = s.start; return; }
        var cs = []; for (var c2 = s.start; c2 <= s.end; c2++) if (norm(hdr[c2])) cs.push(c2);
        var kpi = cs[cs.length - 1], target = null, value = null, extra = [];
        cs.forEach(function (c3) { if (target == null && /^target/.test(norm(hdr[c3]))) target = c3; });
        if (s.key === 'lhc') cs.forEach(function (c3) { if (/compliance/.test(norm(hdr[c3]))) value = c3; });
        else if (s.key === 'brk') cs.forEach(function (c3) { if (value == null && norm(hdr[c3]) === 'break') value = c3; });
        else if (s.key === 'dkb' || s.key === 'quiz') value = cs[0];
        else cs.forEach(function (c3) { if (value == null && c3 !== target && c3 !== kpi) value = c3; });
        if (value == null) value = cs[0];
        cs.forEach(function (c3) { if (c3 !== target && c3 !== value && c3 !== kpi) extra.push(c3); });
        var vals = [];
        [kpi, kpi - 2].forEach(function (sc) { if (!vals.length) slab.forEach(function (sr) { var n = num(sr[sc]); if (n != null) vals.push(n); }); });
        spec[s.key] = {
          kpi: kpi, target: target, value: value, extra: extra.map(function (e) { return { i: e, label: str(hdr[e]) }; }),
          max: vals.length ? Math.max.apply(null, vals) : null, min: vals.length ? Math.min.apply(null, vals.concat([0])) : 0
        };
      });
      if (!params) params = { cat: PARAMS, slab: {} };
      PARAMS.forEach(function (p) { if (spec[p.k] && !params.slab[p.k]) params.slab[p.k] = { max: spec[p.k].max, min: spec[p.k].min }; });
      var missing = PARAMS.filter(function (p) { return !spec[p.k]; }).map(function (p) { return p.label; });
      if (missing.length) warn('KPI section "' + secName + '": columns not found for ' + missing.join(', '));
      // agents of this section
      for (var r2 = sec.hdr + 1; r2 < rows.length; r2++) {
        var row = rows[r2] || [], id = eidOf(row[0]);
        if (!id) break;
        var ag = { eid: id, name: str(row[1]), tl: str(row[2]), section: secName, roster: row[3], present: row[4], absent: row[5], p: {} };
        PARAMS.forEach(function (pm) {
          var sp = spec[pm.k]; if (!sp) return;
          var raw = row[sp.value], v = num(raw), score = num(row[sp.kpi]);
          var o = { v: round(v), s: round(score) };
          if (v == null && str(raw) !== '') o.vt = str(raw);
          if (sp.target != null) { var tv = num(row[sp.target]); if (tv != null) o.t = round(tv); else if (str(row[sp.target]) !== '') o.tt = str(row[sp.target]); }
          if (sp.extra.length) { o.x = {}; sp.extra.forEach(function (e) { var ev = row[e.i]; if (ev != null && ev !== '') o.x[e.label] = typeof ev === 'number' ? round(ev) : ev; }); }
          o.m = sp.max;
          if (score == null) o.st = 'n';
          else if (sp.max != null && score >= sp.max - 1e-9) o.st = 'g';
          else if (score <= sp.min + 1e-9) o.st = 'r';
          else o.st = 'y';
          ag.p[pm.k] = o;
        });
        ag.scorable = round(num(row[tailIdx.scorable])); ag.total = round(num(row[tailIdx.total]));
        ag.final = round(num(row[tailIdx.final])); ag.cat = str(row[tailIdx.cat]);
        agents.push(ag);
      }
    });
    return { agents: agents, params: params };
  }

  /* ---------- day-wise trackers ---------- */
  function parseDayTracker(rows, label, kind) {
    var hdrR = findHeaderRow(rows, { id: ['ID'] }, 8);
    if (hdrR < 0) throw new Error('Sheet "' + label + '": header row with "ID" not found.');
    var hdr = rows[hdrR], dateRow = rows[hdrR - 1] || [];
    var dates = [];
    for (var c = 0; c < dateRow.length; c++) { var d = isoDay(dateRow[c]); if (d && /^\d{4}-/.test(str(dateRow[c]))) dates.push({ c: c, d: d }); }
    return { hdr: hdr, hdrR: hdrR, dates: dates };
  }

  /* ---------- main ---------- */
  async function buildProcess(wb, opt) {
    opt = opt || {};
    var log = opt.log || function () {}, warnings = [];
    function warn(m) { warnings.push(m); log('WARN ' + m); }
    var T0 = Date.now();
    var rr, rw, r, row, id;

    /* KPI */
    var kpiName = findSheet(wb, ['KPI', 'KPI Premium', 'KPI Mass'], true, 'KPI');
    log('Reading KPI sheet "' + kpiName + '"');
    var kpi = parseKpi(await wb.readSheet(kpiName), kpiName, warn);
    var agents = kpi.agents, byEid = {}, byName = {};
    agents.forEach(function (a) { byEid[a.eid] = a; var k = nameKey(a.name); (byName[k] = byName[k] || []).push(a); });
    var fileProcess = opt.process || (/premium/i.test(kpiName) ? 'Premium' : /mass/i.test(kpiName) ? 'Mass' : null);

    /* CFS day-wise tracker (also gives EID <-> Genex/VDI id) */
    var gx2eid = {};
    var cfsName = findSheet(wb, ['Day Wise CFS Tracker', 'CFS Tracker'], true, 'Day Wise CFS Tracker');
    var cfsRows = await wb.readSheet(cfsName);
    var cfsT = parseDayTracker(cfsRows, cfsName), ch = cfsT.hdr;
    var cc = cols(ch, { id: ['ID'], vdi: ['Agent VDI, CSP & CRM ID', 'Agent VDI', 'VDI ID', 'Genex ID'] }, [], cfsName);
    var monthVotes = {};
    cfsT.dates.forEach(function (d) { var m = d.d.slice(0, 7); monthVotes[m] = (monthVotes[m] || 0) + 1; });
    var month = Object.keys(monthVotes).sort(function (a, b) { return monthVotes[b] - monthVotes[a]; })[0] || null;
    var csatSummaryCol = ch.map(norm).indexOf('csat');
    for (var r = cfsT.hdrR + 1; r < cfsRows.length; r++) {
      var row = cfsRows[r] || [], id = eidOf(row[cc.id]); if (!id) continue;
      var vdi = nameKey(row[cc.vdi]); if (vdi) gx2eid[vdi] = id;
      var ag = byEid[id]; if (!ag) continue;
      ag.genex = str(row[cc.vdi]);
      var days = [];
      cfsT.dates.forEach(function (d) {
        var cs = num(row[d.c]), ds = num(row[d.c + 1]), sc = num(row[d.c + 2]);
        if ((cs || 0) + (ds || 0) > 0) days.push([d.d, cs || 0, ds || 0, round(sc, 4)]);
      });
      ag.cf = { m: [num(row[csatSummaryCol]) || 0, num(row[csatSummaryCol + 1]) || 0, round(num(row[csatSummaryCol + 2]), 6)], days: days };
    }

    /* AHT day-wise tracker */
    var ahtName = findSheet(wb, ['Day Wise AHT Tracker', 'AHT Tracker'], false);
    if (ahtName) {
      var ahtRows = await wb.readSheet(ahtName), ahtT = parseDayTracker(ahtRows, ahtName);
      var ac = cols(ahtT.hdr, { id: ['ID'] }, [], ahtName);
      var mCol = ahtT.hdr.map(norm).indexOf('staff time');
      for (r = ahtT.hdrR + 1; r < ahtRows.length; r++) {
        row = ahtRows[r] || []; id = eidOf(row[ac.id]); var ag2 = byEid[id]; if (!ag2) continue;
        var ad = [];
        ahtT.dates.forEach(function (d) {
          var st = row[d.c], ax = row[d.c + 1], at = row[d.c + 2];
          if (at === 'Day Off' || (hms(st) === 0 && hms(ax) === 0)) return;
          if (num(at) == null && !str(st)) return;
          ad.push([d.d, str(st), str(ax), num(at) == null ? str(at) : round(num(at), 2)]);
        });
        ag2.ah = { m: [str(row[mCol]), str(row[mCol + 1]), num(row[mCol + 2]) == null ? str(row[mCol + 2]) : round(num(row[mCol + 2]), 2)], days: ad };
      }
    } else warn('Sheet "Day Wise AHT Tracker" not found - AHT day list skipped.');

    /* QLT summary blocks (used for FCR + verification) */
    var qltName = findSheet(wb, ['QLT & DKB & Quiz & FCR & Comp', 'Quality & DKB & Quiz Report', 'QLT DKB Quiz FCR'], false);
    var qlt = { ce: {}, dkb: {}, quiz: {}, esc: {}, fcr: {}, asOf: {} };
    if (qltName) {
      var qr = await wb.readSheet(qltName), hr = findHeaderRow(qr, { a: ['Agent Name'] }, 10);
      if (hr >= 0) {
        var h = qr[hr], titles = qr[hr - 1] || [];
        var starts = []; h.forEach(function (v, i) { if (norm(v) === 'agent name') starts.push(i); });
        var kinds = ['ce', 'dkb', 'quiz', 'esc'];
        starts.forEach(function (s, bi) {
          var kind = kinds[bi]; if (!kind) return;
          qlt.asOf[kind] = str(titles[s]);
          for (var rr = hr + 1; rr < qr.length; rr++) {
            var rw = qr[rr] || [], nm = nameKey(rw[s]); if (!nm) continue;
            if (qlt[kind][nm]) continue; // VLOOKUP = first match
            if (kind === 'ce') qlt.ce[nm] = { audit: num(rw[s + 1]), pass: num(rw[s + 2]), fail: num(rw[s + 3]), ce: num(rw[s + 4]), emp: num(rw[s + 5]) };
            if (kind === 'dkb') qlt.dkb[nm] = { absent: num(rw[s + 1]) || 0, present: num(rw[s + 2]) || 0, pct: num(rw[s + 4]) };
            if (kind === 'quiz') qlt.quiz[nm] = { avg: num(rw[s + 1]) };
            if (kind === 'esc') qlt.esc[nm] = { invalid: num(rw[s + 1]) || 0, valid: num(rw[s + 2]) || 0, acc: num(rw[s + 4]) };
          }
        });
      }
      var fr = findHeaderRow(qr, { f: ['FCR Count'] }, 10);
      if (fr >= 0) {
        var fh = qr[fr].map(norm);
        var fcols = { id: fh.indexOf('id'), calls: fh.indexOf('calls count'), fcr: fh.indexOf('fcr count'), nf: fh.indexOf('nfcr count'), pct: fh.indexOf('fcr') };
        for (rr = fr + 1; rr < qr.length; rr++) {
          rw = qr[rr] || []; var fe = eidOf(rw[fcols.id]); if (!fe || !byEid[fe]) continue;
          byEid[fe].fc = { calls: num(rw[fcols.calls]) || 0, fcr: num(rw[fcols.fcr]) || 0, nfcr: num(rw[fcols.nf]) || 0, pct: round(num(rw[fcols.pct]), 6) };
        }
      }
      if (hr < 0) warn('Sheet "' + qltName + '": header row with "Agent Name" not found.');
    } else warn('QLT / DKB / Quiz / FCR summary sheet not found - FCR details and cross checks skipped.');

    // some KPI rows (OJT section) hold a COUNT in the FCR column instead of a %: show the FCR % from the FCR block, keep points as in the sheet
    var fcrOdd = 0;
    agents.forEach(function (a) {
      var f = a.p.fcr; if (!f || f.v == null || f.v <= 1.0000001) return;
      f.raw = f.v; fcrOdd++;
      f.v = a.fc && a.fc.calls ? round(a.fc.fcr / a.fc.calls) : null; if (f.v == null) f.vt = 'No data';
    });
    if (fcrOdd) warn(fcrOdd + ' agent(s): the FCR column of the KPI sheet holds a count (e.g. ' + agents.filter(function (a) { return a.p.fcr && a.p.fcr.raw != null; })[0].p.fcr.raw + ') instead of a %. The portal shows the FCR % from the FCR block; KPI points are taken from the sheet unchanged.');

    /* ORT Raw (per agent lag / break summary) */
    var ortName = findSheet(wb, ['ORT Raw'], false);
    if (ortName) {
      var or = await wb.readSheet(ortName), oh = findHeaderRow(or, { id: ['ID'], n: ['Name'] }, 5);
      if (oh >= 0) {
        var oc = cols(or[oh], { id: ['ID'], tr: ['Target Ready'], rt: ['Ready Time'], lag: ['Lag Time'], lc: ['Login Compliance%', 'Login Compliance'], tb: ['Target Break'], bt: ['Break Time'], eb: ['Extra Break'], ba: ['Break Achievement%', 'Break Achievement'], adh: ['Adherence%', 'Adherence'], aht: ['AHT'] }, ['tr', 'rt', 'lag', 'lc', 'tb', 'bt', 'eb', 'ba', 'adh', 'aht'], ortName);
        for (r = oh + 1; r < or.length; r++) {
          row = or[r] || []; var oid = eidOf(row[oc.id]); if (!oid || !byEid[oid]) continue;
          var ort = {};
          ['tr', 'rt', 'lag', 'tb', 'bt', 'eb'].forEach(function (k) { if (oc[k] >= 0 && str(row[oc[k]]) !== '') ort[k] = str(row[oc[k]]); });
          ['lc', 'ba', 'adh', 'aht'].forEach(function (k) { if (oc[k] >= 0 && num(row[oc[k]]) != null) ort[k] = round(num(row[oc[k]])); });
          byEid[oid].ort = ort;
        }
      }
    }

    /* Attendance raw -> day list, schedule adherence, lag, overbreak */
    var attName = findSheet(wb, ['Schedule Attendance Raw', 'Attendance Raw'], true, 'Attendance Raw');
    log('Reading attendance');
    var ar = await wb.readSheet(attName), ah = findHeaderRow(ar, { id: ['ID'], date: ['Date'], roster: ['Roster'] }, 5);
    if (ah < 0) throw new Error('Sheet "' + attName + '": header row with ID / Date / Roster not found.');
    var atc = cols(ar[ah], {
      id: ['ID'], date: ['Date'], skill: ['Skill'], roster: ['Roster'], tb: ['Target Break'], srt: ['System Ready Time'], tr: ['Target Ready'],
      login: ['Login Time'], logout: ['Logout Time'], st: ['LoginLogout Status', 'Login Logout Status'], bt: ['Break Time'], rc: ['Roster Count']
    }, ['skill', 'tb', 'srt', 'tr', 'login', 'logout', 'bt', 'rc'], attName);
    agents.forEach(function (a) { a.at = []; });
    var skillVotes = {}, lastAtt = null;
    for (r = ah + 1; r < ar.length; r++) {
      row = ar[r] || []; id = eidOf(row[atc.id]); var a3 = byEid[id]; if (!a3) continue;
      var day = isoDay(row[atc.date]); if (!day) continue;
      var roster = str(row[atc.roster]); if (!roster && atc.st >= 0 && row[atc.st] == null) continue;
      if (atc.skill >= 0 && row[atc.skill]) skillVotes[row[atc.skill]] = (skillVotes[row[atc.skill]] || 0) + 1;
      var st = atc.st >= 0 ? num(row[atc.st]) : null;
      var tr = atc.tr >= 0 ? hms(row[atc.tr]) : null, sr = atc.srt >= 0 ? hms(row[atc.srt]) : null;
      var tb = atc.tb >= 0 ? hms(row[atc.tb]) : null, bt = atc.bt >= 0 ? hms(row[atc.bt]) : null;
      var rec = { d: day, ro: roster, st: st, li: atc.login >= 0 && row[atc.login] ? str(row[atc.login]) : '', lo: atc.logout >= 0 && row[atc.logout] ? str(row[atc.logout]) : '' };
      if (tr != null) rec.tr = tr; if (sr != null) rec.sr = sr;
      if (tr != null && sr != null && tr > 0) rec.lag = Math.max(0, tr - sr);
      if (tb != null) rec.tb = tb; if (bt != null) rec.bt = bt;
      if (tb != null && bt != null && tb > 0 && bt > tb) rec.ob = bt - tb;
      rec.rc = atc.rc >= 0 ? num(row[atc.rc]) : null;
      a3.at.push(rec);
      if (st != null && (!lastAtt || day > lastAtt)) lastAtt = day;
    }
    agents.forEach(function (a) { a.at.sort(function (x, y) { return x.d < y.d ? -1 : 1; }); });
    var skillTop = Object.keys(skillVotes).sort(function (a, b) { return skillVotes[b] - skillVotes[a]; })[0];
    var processName = fileProcess || skillTop || 'Process';

    /* DKB raw */
    var dkbName = findSheet(wb, ['DKB Attendance Raw', 'dkb attedance raw', 'DKB Raw'], false);
    var lastDkb = null;
    agents.forEach(function (a) { a.dk = []; });
    if (dkbName) {
      var dr = await wb.readSheet(dkbName), dh = findHeaderRow(dr, { id: ['ID'], date: ['Date'], status: ['Status'] }, 5);
      if (dh < 0) throw new Error('Sheet "' + dkbName + '": header row with ID / Date / Status not found.');
      var dc = cols(dr[dh], { id: ['ID'], date: ['Date'], status: ['Status'], tl: ['TL', 'Team Leader'] }, ['tl'], dkbName);
      for (r = dh + 1; r < dr.length; r++) {
        row = dr[r] || []; id = eidOf(row[dc.id]); var a4 = byEid[id]; if (!a4) continue;
        var dd = isoDay(row[dc.date]), ss = norm(row[dc.status]); if (!dd) continue;
        var code = ss === 'present' ? 'P' : ss === 'absent' ? 'A' : null; if (!code) continue;
        a4.dk.push([dd, code]); if (!lastDkb || dd > lastDkb) lastDkb = dd;
      }
      agents.forEach(function (a) { a.dk.sort(function (x, y) { return x[0] < y[0] ? -1 : 1; }); });
    } else warn('DKB attendance sheet not found.');

    /* map Genex id -> EID using names (for agents that are not in the CFS tracker) */
    function learn(gx, name) {
      var g = nameKey(gx); if (!g || gx2eid[g]) return;
      var cand = byName[nameKey(name)]; if (cand && cand.length === 1) { gx2eid[g] = cand[0].eid; if (!cand[0].genex) cand[0].genex = str(gx); }
    }

    /* Quality raw */
    var qName = findSheet(wb, ['CE & NCE & RTC Raw', 'Quality Raw'], true, 'Quality Raw');
    log('Reading quality');
    var qrw = await wb.readSheet(qName), qh = findHeaderRow(qrw, { call: ['Call ID String', 'Call ID'], vdi: ['VDI ID', 'Evaluatee NT Login'] }, 5);
    if (qh < 0) throw new Error('Sheet "' + qName + '": header row with "Call ID String" and "VDI ID" not found.');
    var qhd = qrw[qh];
    var qc = cols(qhd, {
      call: ['Call ID String', 'Call ID'], ani: ['ANI'], vdi: ['VDI ID', 'Evaluatee NT Login'], nt: ['Evaluatee NT Login'], agent: ['Agent Name'], tl: ['Team Leader', 'TL Name', 'TL'],
      start: ['Local Start Time'], ce: ['Critical Error'], rtc: ['RTC'], ep: ['Total Emp Parameter Pass Count'], ef: ['Total Emp Parameter Fail Count'],
      rtcp: ['RTC Pass'], rtcf: ['RTC Fail'], remarks: ['Error Remarks'], topic: ['Topic'], comments: ['Audit Comments'], eval: ['Eval Date'], skill: ['Skill']
    }, ['ani', 'nt', 'agent', 'tl', 'start', 'rtc', 'rtcp', 'rtcf', 'remarks', 'topic', 'comments', 'eval', 'skill'], qName);
    // parameter triples:  "1.1 Warm Greetings"  -> value, (value), comment
    var paramCols = [];
    qhd.forEach(function (hv, i) { var t = str(hv); if (/^\d+\.[1-9]\d*\s/.test(t) && !/^6\./.test(t) && !/^9\./.test(t)) paramCols.push({ i: i, name: t.replace(/\s+/g, ' ') }); });
    agents.forEach(function (a) { a.q = { n: 0, ce: 0, nce: 0, ep: 0, ef: 0, rp: 0, rf: 0, calls: [] }; });
    var qSeen = 0;
    for (r = qh + 1; r < qrw.length; r++) {
      row = qrw[r] || []; var vdiId = str(row[qc.vdi]); if (!vdiId || !str(row[qc.call])) continue;
      if (qc.nt >= 0) learn(row[qc.nt], row[qc.agent >= 0 ? qc.agent : 0]); learn(row[qc.vdi], qc.agent >= 0 ? row[qc.agent] : '');
      var eid = gx2eid[nameKey(vdiId)] || (qc.nt >= 0 ? gx2eid[nameKey(row[qc.nt])] : null);
      var a5 = eid ? byEid[eid] : null; if (!a5) continue;
      qSeen++;
      var isCE = norm(row[qc.ce]) === 'fail';
      var remarks = str(row[qc.remarks]).replace(/\r/g, '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      var ceItems = [], nceItems = [];
      remarks.forEach(function (ln) {
        var m1 = /^non\s*ce\s*:\s*(.*)$/i.exec(ln), m2 = /^ce\s*:\s*(.*)$/i.exec(ln);
        if (m1) nceItems.push(cleanText(m1[1], 500)); else if (m2) ceItems.push(cleanText(m2[1], 500));
      });
      var isNCE = nceItems.length > 0;
      var epv = num(row[qc.ep]) || 0, efv = num(row[qc.ef]) || 0;
      var rtcPass = qc.rtcp >= 0 ? num(row[qc.rtcp]) || 0 : 0, rtcFail = qc.rtcf >= 0 ? num(row[qc.rtcf]) || 0 : 0;
      var failed = [];
      paramCols.forEach(function (pc) {
        if (norm(row[pc.i]) === 'fail') failed.push([pc.name, cleanText(row[pc.i + 2] || row[pc.i + 1] || '', 500)]);
      });
      var q = a5.q; q.n++; if (isCE) q.ce++; if (isNCE) q.nce++; q.ep += epv; q.ef += efv; q.rp += rtcPass; q.rf += rtcFail;
      var call = { id: str(row[qc.call]), no: maskNum(qc.ani >= 0 ? row[qc.ani] : ''), d: qc.start >= 0 ? isoDay(row[qc.start]) : null };
      if (isCE) call.ce = 1; if (isNCE) call.nce = 1;
      call.ep = epv; call.ef = efv;
      if (qc.rtc >= 0 && str(row[qc.rtc])) call.rtc = norm(row[qc.rtc]) === 'fail' ? 'F' : norm(row[qc.rtc]) === 'pass' ? 'P' : str(row[qc.rtc]);
      if (ceItems.length) call.ci = ceItems; if (nceItems.length) call.ni = nceItems;
      if (failed.length) call.fp = failed;
      if (qc.topic >= 0 && str(row[qc.topic])) call.tp = cleanText(row[qc.topic], 200);
      if (qc.comments >= 0 && str(row[qc.comments])) call.cm = cleanText(row[qc.comments], 600);
      q.calls.push(call);
    }
    agents.forEach(function (a) { a.q.calls.sort(function (x, y) { return (x.d || '') < (y.d || '') ? -1 : 1; }); });

    /* Escalation raw */
    var eName = findSheet(wb, ['Escalation Accuracy Raw', 'Escalation Raw'], true, 'Escalation Accuracy Raw');
    var er = await wb.readSheet(eName), eh = findHeaderRow(er, { acc: ['EscalationAccuracy', 'Escalation Accuracy'], by: ['TicketCreatedBy', 'Ticket Created By'] }, 5);
    if (eh < 0) throw new Error('Sheet "' + eName + '": header row with "EscalationAccuracy" and "TicketCreatedBy" not found.');
    var ehd = er[eh];
    var ec = cols(ehd, { tid: ['TicketId', 'Ticket Id'], msisdn: ['MSISDN'], cat: ['Category'], sub: ['SubCategory', 'Sub Category'], created: ['TicketCreatedDate', 'Ticket Created Date'], by: ['TicketCreatedBy', 'Ticket Created By'], csa: ['CSA Name'], acc: ['EscalationAccuracy', 'Escalation Accuracy'], cmt: ['FrontLineComments', 'Frontline Comments', 'Front Line Comments'] }, ['msisdn', 'csa', 'cat', 'sub', 'created', 'cmt'], eName);
    if (ec.msisdn < 0) { // older workbooks: phone column was titled "TicketId" a second time
      var tids = []; ehd.forEach(function (v, i) { if (norm(v) === 'ticketid') tids.push(i); });
      if (tids.length >= 2) ec.msisdn = tids[1]; else warn('Escalation sheet: no MSISDN column found - phone numbers left blank.');
    }
    agents.forEach(function (a) { a.es = { v: 0, i: 0, inv: [] }; });
    for (r = eh + 1; r < er.length; r++) {
      row = er[r] || []; var acc = norm(row[ec.acc]); if (acc !== 'valid' && acc !== 'invalid') continue;
      learn(row[ec.by], ec.csa >= 0 ? row[ec.csa] : '');
      var ee = gx2eid[nameKey(row[ec.by])], a6 = ee ? byEid[ee] : null; if (!a6) continue;
      if (acc === 'valid') a6.es.v++; else {
        a6.es.i++;
        a6.es.inv.push({ t: str(row[ec.tid]), no: ec.msisdn >= 0 ? maskNum(row[ec.msisdn]) : '', c: ec.cat >= 0 ? str(row[ec.cat]) : '', s: ec.sub >= 0 ? str(row[ec.sub]) : '', d: ec.created >= 0 ? str(row[ec.created]).slice(0, 16) : '', by: str(row[ec.by]), a: 'Invalid', cm: ec.cmt >= 0 ? cleanText(row[ec.cmt], 600) : '' });
      }
    }

    /* Service delivery raw */
    var sdName = findSheet(wb, ['Service Delivery Raw', 'Service Delivery'], false);
    agents.forEach(function (a) { a.sd = []; });
    if (sdName) {
      var sr2 = await wb.readSheet(sdName), sh = findHeaderRow(sr2, { id: ['ID'], v: ['Complaint Validation (Valid/Invalid)', 'Complaint Validation'] }, 5);
      if (sh >= 0) {
        var sc = cols(sr2[sh], {
          sts: ['STS ticket'], cust: ['Customer Number'], rec: ['Complaint received date'], fl: ["Frontliner's Comment", 'Frontliner Comment'], mg: ["Complaint mgt. agent's comment", 'Complaint mgt agent comment'],
          id: ['ID'], tl: ['TL name', 'TL'], ten: ['Tenure'], find: ['Incident Findings from line function'], val: ['Complaint Validation (Valid/Invalid)', 'Complaint Validation'], topic: ['Topic'], inc: ['Incident date']
        }, ['sts', 'cust', 'rec', 'fl', 'mg', 'tl', 'ten', 'find', 'topic', 'inc'], sdName);
        for (r = sh + 1; r < sr2.length; r++) {
          row = sr2[r] || []; var ids = str(row[sc.id]).split(/[,;\/\s]+/).filter(Boolean); if (!ids.length) continue;
          var rec2 = { t: sc.sts >= 0 ? str(row[sc.sts]) : '', no: sc.cust >= 0 ? maskNum(row[sc.cust]) : '', d: sc.rec >= 0 ? str(row[sc.rec]).slice(0, 16) : '', fl: sc.fl >= 0 ? cleanText(row[sc.fl], 900) : '', mg: sc.mg >= 0 ? cleanText(row[sc.mg], 900) : '', tl: sc.tl >= 0 ? str(row[sc.tl]) : '', ten: sc.ten >= 0 ? str(row[sc.ten]) : '', fi: sc.find >= 0 ? cleanText(row[sc.find], 900) : '', v: str(row[sc.val]), tp: sc.topic >= 0 ? str(row[sc.topic]) : '' };
          ids.forEach(function (x) { if (byEid[x]) byEid[x].sd.push(rec2); });
        }
      }
    }

    /* ---------- cross checks against the KPI sheet ---------- */
    var checks = {};
    function chk(name, label) { return checks[name] || (checks[name] = { label: label, compared: 0, mismatches: 0, skipped: 0, samples: [] }); }
    function cmp(name, label, a, kv, mine, tol) {
      var c = chk(name, label);
      if (kv == null || mine == null) { c.skipped++; return; }
      c.compared++;
      if (Math.abs(kv - mine) > (tol == null ? 1e-6 : tol)) { c.mismatches++; if (c.samples.length < 6) c.samples.push(a.eid + ' ' + a.name + ': KPI sheet ' + round(kv, 6) + ' vs recomputed ' + round(mine, 6)); }
    }
    agents.forEach(function (a) {
      var q = a.q, p = a.p;
      if (p.ce) cmp('ce', 'Critical Error % (CE calls / audited calls)', a, p.ce.v, q.n ? q.ce / q.n : null);
      if (p.emp) cmp('emp', 'Empathy % (passed / all empathy parameters)', a, p.emp.v, (q.ep + q.ef) ? q.ep / (q.ep + q.ef) : null);
      if (p.esc) cmp('esc', 'Escalation accuracy (valid / all)', a, p.esc.v, (a.es.v + a.es.i) ? a.es.v / (a.es.v + a.es.i) : null);
      if (p.fcr && a.fc) cmp('fcr', 'FCR % (FCR calls / calls)', a, p.fcr.v, a.fc.calls ? a.fc.fcr / a.fc.calls : null);
      if (p.csat && a.cf) cmp('csat', 'CSAT / CFS score (CFS tracker)', a, p.csat.v, a.cf.m[2]);
      if (p.aht && a.ah && typeof a.ah.m[2] === 'number') cmp('aht', 'AHT (AHT tracker)', a, p.aht.v, a.ah.m[2], 0.01);
      if (p.adh) {
        var rd = a.at.filter(function (x) { return x.rc != null ? x.rc > 0 : (x.ro && !/^(dayoff|ntr|withdraw)/i.test(x.ro)); });
        cmp('adh', 'Schedule adherence (sum of login/logout state / roster days)', a, p.adh.v, rd.length ? rd.reduce(function (s, x) { return s + (x.st || 0); }, 0) / rd.length : null);
      }
      if (p.dkb) {
        var pr = a.dk.filter(function (x) { return x[1] === 'P'; }).length, ab = a.dk.length - pr;
        cmp('dkb', 'DKB attendance % (present / (present + absent))', a, p.dkb.v, a.dk.length ? pr / a.dk.length : null);
      }
      if (p.lhc && a.ort && a.ort.lc != null) cmp('lhc', 'Login hour compliance % (ORT Raw)', a, p.lhc.v, a.ort.lc);
      if (p.brk && a.ort && a.ort.ba != null) cmp('brk', 'Break vs target % (ORT Raw)', a, p.brk.v, a.ort.ba);
      // final score = total x (1 + escalation + dkb + quiz points)  (the formula used in your KPI sheet)
      if (/ojt/i.test(a.section)) { if (a.total != null && a.final != null && a.scorable) cmp('final_ojt', 'OJT final score = total / scorable', a, a.final, a.total / a.scorable, 1e-6); }
      else if (a.total != null && a.final != null && p.esc && p.dkb && p.quiz && p.esc.s != null && p.dkb.s != null && p.quiz.s != null)
        cmp('final', 'Final score = total x (1 + escalation + DKB + quiz points)', a, a.final, a.total * (1 + p.esc.s + p.dkb.s + p.quiz.s), 1e-6);
    });
    // CE% of the audit summary sheet (name keyed) must equal the KPI sheet
    agents.forEach(function (a) {
      var s = qlt.ce[nameKey(a.name)]; if (!s || !a.p.ce) return;
      cmp('ce_summary', 'CE % audit summary sheet vs KPI sheet', a, a.p.ce.v, s.ce);
    });
    // escalation valid/invalid vs summary sheet
    var esum = chk('esc_counts', 'Escalation valid + invalid counts vs summary sheet');
    agents.forEach(function (a) {
      var s = qlt.esc[nameKey(a.name)]; if (!s) { esum.skipped++; return; }
      esum.compared++; if (s.valid !== a.es.v || s.invalid !== a.es.i) { esum.mismatches++; if (esum.samples.length < 6) esum.samples.push(a.eid + ' ' + a.name + ': summary ' + s.valid + '/' + s.invalid + ' vs raw ' + a.es.v + '/' + a.es.i); }
    });

    var asOf = { attendance: lastAtt, dkb: lastDkb, quality: qlt.asOf.ce || '', escalation: qlt.asOf.esc || '' };
    log('Done: ' + agents.length + ' agents in ' + (Date.now() - T0) + ' ms');
    return {
      process: processName,
      month: month,
      meta: { file: opt.fileName || '', kpiSheet: kpiName, agents: agents.length, asOf: asOf, params: PARAMS.map(function (p) { return { k: p.k, label: p.label, unit: p.unit, better: p.better, bonus: !!p.bonus, max: kpi.params.slab[p.k] ? kpi.params.slab[p.k].max : null }; }), builtAt: opt.now || new Date().toISOString() },
      agents: agents,
      verification: { checks: checks, warnings: warnings, qualityRowsJoined: qSeen }
    };
  }

  /* put one process into the dashboard object (the other process is kept) */
  function mergeDashboard(existing, built, team) {
    var d = existing && existing.month === built.month ? existing : { version: 2, team: team || 'Genex PLC - CTG', month: built.month, processes: {}, agents: [] };
    d.agents = d.agents.filter(function (a) { return a.process !== built.process; });
    built.agents.forEach(function (a) { a.process = built.process; d.agents.push(a); });
    d.processes[built.process] = { meta: built.meta, verification: built.verification };
    d.agents.sort(function (a, b) { return a.process < b.process ? -1 : a.process > b.process ? 1 : a.eid < b.eid ? -1 : 1; });
    d.updatedAt = built.meta.builtAt;
    return d;
  }

  function verificationText(built) {
    var out = [], v = built.verification;
    out.push('=== Verification: ' + built.process + ' (' + built.agents.length + ' agents, month ' + built.month + ') ===');
    Object.keys(v.checks).forEach(function (k) {
      var c = v.checks[k];
      out.push((c.mismatches ? 'DIFF ' : 'OK   ') + c.label + ' : compared ' + c.compared + ', mismatches ' + c.mismatches + (c.skipped ? ', skipped ' + c.skipped : ''));
      c.samples.forEach(function (s) { out.push('        - ' + s); });
    });
    v.warnings.forEach(function (w) { out.push('WARN ' + w); });
    return out.join('\n');
  }

  return { buildProcess: buildProcess, mergeDashboard: mergeDashboard, verificationText: verificationText, fmtHMS: fmtHMS, _t: { norm: norm, maskNum: maskNum, maskText: maskText, stripGps: stripGps } };
});
