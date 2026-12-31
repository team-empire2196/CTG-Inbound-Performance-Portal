/* maudit-core.js - PURE calculations for the Mentor Audit module (no DOM, no network).
 * Used by js/maudit.js (screens) and test/maudit.test.js (node).
 * Every number on the Mentor Audit screens is computed here from real audit records. */
(function (root) {
  'use strict';

  var FINDINGS = [
    { k: 'ce', label: 'CE Error' }, { k: 'emp', label: 'Empathy Error' }, { k: 'rtc', label: 'RTC Error' },
    { k: 'csat', label: 'CSAT Error' }, { k: 'nfcr', label: 'NFCR Call' }
  ];
  var AHT_REASONS = [
    { id: 'intent', label: 'এজেন্ট ইচ্ছে করে কলটা লং করেছে' },
    { id: 'knowledge', label: 'সার্ভিস মডালিটি নলেজ গ্যাপ' },
    { id: 'tool', label: 'টুল এক্সেস করতে অনেক সময় নিয়েছে' },
    { id: 'support', label: 'যথাসময়ে সাপোর্ট পায়নি' },
    { id: 'others', label: 'Others' }
  ];
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function isDay(s) {
    if (!DAY_RE.test(String(s || ''))) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function monthOf(s) { return String(s || '').slice(0, 7); }
  function prevMonthOf(m) {
    var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1;
    if (mo === 0) { y -= 1; mo = 12; }
    return y + '-' + ('0' + mo).slice(-2);
  }
  // percentage helpers: a zero or missing denominator gives null (shown as "–"), never Infinity/NaN
  function pct(part, whole) { return whole > 0 ? (part / whole) * 100 : null; }
  function growth(cur, prev) { return prev > 0 ? ((cur - prev) / prev) * 100 : null; }

  // Yes = one recorded finding (not a unique agent)
  function errCount(r) {
    var f = (r && r.findings) || {};
    return FINDINGS.filter(function (x) { return f[x.k] && f[x.k].v === 'Yes'; }).length;
  }

  /* ---- validation of a submission (server-side rules are mirrored in the Apps Script) ----
   * inp = { type, eid, eidKnown, interactionDate, today, customer, topic, findings, briefing, aht }
   * returns [] when valid, otherwise [{field, msg}] */
  function validate(inp) {
    var e = [], f = inp.findings || {}, b = inp.briefing || {}, h = inp.aht || {};
    function bad(field, msg) { e.push({ field: field, msg: msg }); }
    if (inp.type !== 'random' && inp.type !== 'live') bad('type', 'Audit type is missing');
    if (!String(inp.eid || '').trim()) bad('eid', 'Agent Employee ID is required');
    else if (!inp.eidKnown) bad('eid', 'Employee ID not found in the agent data');
    if (!isDay(inp.interactionDate)) bad('interactionDate', 'Interaction date is required');
    else if (inp.today && inp.interactionDate > inp.today) bad('interactionDate', 'Interaction date cannot be in the future');
    var cust = String(inp.customer || '').replace(/\s+/g, '');
    if (!cust) bad('customer', 'Customer number is required');
    else if (!/^\d{4,20}$/.test(cust)) bad('customer', 'Customer number must be 4–20 digits');
    if (!String(inp.topic || '').trim()) bad('topic', 'Call topic is required');
    FINDINGS.forEach(function (x) {
      var it = f[x.k] || {};
      if (it.v !== 'Yes' && it.v !== 'No') bad('f_' + x.k, x.label + ': choose Yes or No');
      else if (it.v === 'Yes' && !String(it.r || '').trim()) bad('f_' + x.k, x.label + ': remarks are required when Yes');
    });
    if (b.shared !== 'Yes' && b.shared !== 'No') bad('briefing', 'Briefing shared: choose Yes or No');
    else if (b.shared === 'No' && !String(b.r || '').trim()) bad('briefing', 'Briefing not shared: remarks are required');
    if (inp.type === 'live') {
      if (h.v !== 'Yes' && h.v !== 'No') bad('aht', 'High AHT call: choose Yes or No');
      else if (h.v === 'Yes') {
        var reasons = h.reasons || [];
        if (!reasons.length) bad('aht', 'High AHT: select at least one reason');
        if (reasons.indexOf('others') >= 0 && !String(h.others || '').trim()) bad('ahtOthers', 'High AHT: explain "Others"');
        reasons.forEach(function (id) {
          if (AHT_REASONS.some(function (r) { return r.id === id; })) return;
          bad('aht', 'Unknown High AHT reason: ' + id);
        });
      }
    }
    return e;
  }

  /* ---- a stored record (what goes to the sheet) ---- */
  function buildRecord(inp, id, now, auditor) {
    var rec = {
      id: id, type: inp.type, auditor: auditor, auditorId: auditor,
      eid: String(inp.eid).trim(), agent: inp.agent || '', tl: inp.tl || '',
      interactionDate: inp.interactionDate, auditDate: inp.today,
      customer: String(inp.customer).replace(/\s+/g, ''), topic: String(inp.topic).trim(),
      findings: {}, briefing: { shared: inp.briefing.shared, r: inp.briefing.shared === 'No' ? String(inp.briefing.r).trim() : '' },
      aht: null, createdAt: now, submittedAt: now
    };
    FINDINGS.forEach(function (x) {
      var it = inp.findings[x.k];
      rec.findings[x.k] = { v: it.v, r: it.v === 'Yes' ? String(it.r).trim() : '' };
    });
    if (inp.type === 'live') {
      var h = inp.aht, reasons = h.v === 'Yes' ? (h.reasons || []).slice() : [];
      rec.aht = { v: h.v, reasons: reasons, others: reasons.indexOf('others') >= 0 ? String(h.others).trim() : '', remarks: {} };
      if (h.v === 'Yes') reasons.forEach(function (id) { var t = String((h.remarks || {})[id] || '').trim(); if (t) rec.aht.remarks[id] = t; });
    }
    return rec;
  }

  // a stable, readable Audit ID: AUD-YYYYMMDD-XXXXX (random part avoids clashes; checked against existing IDs by the caller)
  function newAuditId(day, rnd) {
    var s = String(day || '').replace(/-/g, '');
    var r = (rnd || Math.random().toString(36).slice(2, 7)).toUpperCase().padEnd(5, '0').slice(0, 5);
    return 'AUD-' + s + '-' + r;
  }

  function sortAudits(rows) {
    return rows.slice().sort(function (a, b) {
      var x = (a.auditDate || '') + (a.submittedAt || ''), y = (b.auditDate || '') + (b.submittedAt || '');
      return x < y ? -1 : x > y ? 1 : 0;
    });
  }

  /* ---- mentor summary: one row per mentor, counts only (safe to show to other mentors) ---- */
  function mentorSummary(rows, today, targets) {
    var month = monthOf(today), pm = prevMonthOf(month), weekFrom = addDays(today, -6);
    var by = {};
    rows.forEach(function (r) {
      var k = norm(r.auditor); if (!k) return;
      var m = by[k] = by[k] || { name: r.auditor, total: 0, random: 0, live: 0, today: 0, week: 0, month: 0, prevMonth: 0, agents: {}, findings: 0 };
      m.total++; if (r.type === 'live') m.live++; else m.random++;
      var d = r.auditDate || '';
      if (d === today) m.today++;
      if (d >= weekFrom && d <= today) m.week++;
      if (monthOf(d) === month) m.month++;
      if (monthOf(d) === pm) m.prevMonth++;
      m.agents[r.eid] = true;
      m.findings += errCount(r);
    });
    return Object.keys(by).map(function (k) {
      var m = by[k], t = targets && targets[k];
      m.agentCount = Object.keys(m.agents).length; delete m.agents;
      m.target = t == null ? null : t;
      m.achievement = pct(m.month, m.target);
      m.growth = growth(m.month, m.prevMonth);
      return m;
    }).sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); });
  }

  /* ---- agent improvement: compare the latest audit with the previous one (one audit each = equal sample) ---- */
  function improvement(rows) {
    var list = sortAudits(rows);
    if (list.length < 2) return { status: 'insufficient', audits: list.length, prevErr: null, latErr: null, reduction: null, latestDate: list.length ? list[list.length - 1].auditDate : '' };
    var prev = list[list.length - 2], last = list[list.length - 1];
    var pe = errCount(prev), le = errCount(last);
    var status = le < pe ? 'improved' : le === pe ? 'nochange' : 'deteriorated';
    return { status: status, audits: list.length, prevErr: pe, latErr: le, reduction: pct(pe - le, pe), latestDate: last.auditDate };
  }

  /* ---- recurring error: the same finding Yes in N consecutive audits of one agent ---- */
  function recurring(rows, threshold) {
    var n = +threshold || 3, out = [];
    var byAgent = {};
    rows.forEach(function (r) { (byAgent[r.eid] = byAgent[r.eid] || []).push(r); });
    Object.keys(byAgent).forEach(function (eid) {
      var list = sortAudits(byAgent[eid]);
      FINDINGS.forEach(function (x) {
        var run = 0, best = 0;
        list.forEach(function (r) {
          var yes = r.findings && r.findings[x.k] && r.findings[x.k].v === 'Yes';
          run = yes ? run + 1 : 0; if (run > best) best = run;
        });
        if (best >= n) out.push({ eid: eid, agent: (list[0] || {}).agent || '', finding: x.k, label: x.label, run: best });
      });
    });
    return out.sort(function (a, b) { return b.run - a.run || a.eid.localeCompare(b.eid); });
  }

  /* ---- trend: buckets between two days (daily / weekly = Monday-start / monthly) ----
   * monthTargets = { 'YYYY-MM': n } from the admin. Daily target = monthly target / days in that month;
   * weekly/range buckets = sum of the daily targets of their days. Missing target -> null. */
  function daysIn(m) { var y = +m.slice(0, 4), mo = +m.slice(5, 7); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }
  function bucketKey(day, gran) {
    if (gran === 'monthly') return monthOf(day);
    if (gran === 'weekly') { var d = new Date(day + 'T00:00:00Z'), w = (d.getUTCDay() + 6) % 7; return addDays(day, -w); }
    return day;
  }
  function trendBuckets(rows, from, to, gran, monthTargets) {
    var out = {}, order = [];
    for (var d = from; d <= to; d = addDays(d, 1)) {
      var k = bucketKey(d, gran);
      if (!out[k]) { out[k] = { key: k, total: 0, random: 0, live: 0, target: 0, hasTarget: true, days: 0 }; order.push(k); }
      out[k].days++;
      var m = monthOf(d), mt = monthTargets && monthTargets[m];
      if (mt == null) out[k].hasTarget = false; else out[k].target += mt / daysIn(m);
    }
    rows.forEach(function (r) {
      var k = bucketKey(r.auditDate || '', gran);
      if (!out[k]) return;
      out[k].total++; if (r.type === 'live') out[k].live++; else out[k].random++;
    });
    return order.map(function (k) {
      var b = out[k];
      b.target = b.hasTarget ? Math.round(b.target * 10) / 10 : null;
      b.achievement = b.target == null ? null : pct(b.total, b.target);
      return b;
    });
  }

  root.GxMAuditCore = {
    FINDINGS: FINDINGS, AHT_REASONS: AHT_REASONS,
    norm: norm, isDay: isDay, addDays: addDays, monthOf: monthOf, prevMonthOf: prevMonthOf,
    pct: pct, growth: growth, errCount: errCount, validate: validate, buildRecord: buildRecord,
    newAuditId: newAuditId, sortAudits: sortAudits, mentorSummary: mentorSummary,
    improvement: improvement, recurring: recurring, trendBuckets: trendBuckets, daysIn: daysIn
  };
})(typeof window !== 'undefined' ? window : globalThis);
