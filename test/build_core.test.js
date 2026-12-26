/* Scoring tests: the slab rules in js/core/build_core.js mkScorer must reproduce the
 * points stored in data/dashboard.json, and the final/category formula must match.
 * Exceptions are documented below (they come from buildProcess raw-sheet bonuses, not the slab). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const Build = require(path.join(__dirname, '..', 'js', 'core', 'build_core.js'));
const dash = require(path.join(__dirname, '..', 'data', 'dashboard.json'));

function scorerFor(proc) {
  const m = dash.processes[proc] && dash.processes[proc].meta && dash.processes[proc].meta.scorer;
  assert.ok(m, 'process ' + proc + ' must have a meta.scorer');
  return Build.mkScorer(m);
}

test('dashboard has the expected shape', () => {
  assert.ok(dash.agents.length > 100, 'agents exist (' + dash.agents.length + ')');
  assert.ok(/^\d{4}-\d{2}$/.test(dash.month), 'dash.month is YYYY-MM: ' + dash.month);
  for (const proc of Object.keys(dash.processes)) {
    const sc = dash.processes[proc].meta.scorer;
    assert.ok(Array.isArray(sc.slab) && sc.slab.length >= 5, proc + ': 5 slab rows');
    assert.ok(Array.isArray(sc.cats) && sc.cats.length >= 4, proc + ': categories');
    for (let i = 1; i < 4; i++) assert.ok(sc.cats[i].t < sc.cats[i - 1].t, proc + ': category thresholds descend');
    for (const k of Object.keys(sc.spec)) {
      assert.ok(typeof sc.spec[k].kpi === 'number', proc + ': spec.' + k + '.kpi is an index');
    }
  }
});

test('agent EIDs are unique per month', () => {
  const seen = new Set();
  for (const a of dash.agents) {
    const key = a.process + ':' + a.eid;
    assert.ok(!seen.has(key), 'duplicate agent ' + key);
    seen.add(key);
  }
});

test('stored KPI points match the slab scorer (regular, non-raw agents)', () => {
  // buildProcess applies two documented raw-sheet adjustments that the plain slab does not model:
  //  - dkb with no audit score (v == null): bonus/penalty taken from the DKB raw sheet
  //  - agents whose section is an OJT/raw section are scored with different rules
  let checked = 0, mismatches = [];
  for (const a of dash.agents) {
    if (/ojt/i.test(a.section || '') || /raw/i.test(a.section || '')) continue;
    const sc = scorerFor(a.process);
    const vals = {};
    for (const k of Object.keys(a.p || {})) vals[k] = a.p[k] == null || a.p[k].v == null ? null : a.p[k].v;
    for (const k of Object.keys(sc.pts)) {
      const s = (a.p[k] || {}).s;
      if (s == null) continue;
      if (k === 'dkb' && vals.dkb == null) continue; // raw-sheet adjustment, see above
      checked++;
      const c = sc.pts[k](vals[k]) || 0;
      if (Math.abs(c - s) > 1e-6) mismatches.push(a.eid + ':' + k + ' stored ' + s + ' computed ' + c);
    }
  }
  assert.ok(checked > 1500, 'checked a meaningful number of scores (' + checked + ')');
  assert.deepEqual(mismatches, [], 'all stored points recomputed from the slab');
});

test('final score = total x (1 + bonus) and category follows thresholds', () => {
  let checked = 0;
  for (const a of dash.agents) {
    if (/ojt/i.test(a.section || '') || /raw/i.test(a.section || '')) continue;
    if (a.scorable === false || a.final == null || a.total == null) continue;
    const sc = scorerFor(a.process);
    const pp = {};
    for (const k of Object.keys(sc.pts)) pp[k] = (a.p[k] || {}).s == null ? 0 : (a.p[k] || {}).s;
    const total = pp.ce + pp.emp + pp.fcr + pp.sd + pp.adh + pp.lhc + pp.aht + pp.csat + pp.brk;
    const bonus = pp.dkb + pp.quiz + pp.esc;
    const fin = Math.round(total * (1 + bonus) * 100) / 100;
    assert.ok(Math.abs(fin - a.final) <= 0.02, a.eid + ' final: stored ' + a.final + ' vs recomputed ' + fin);
    const sc2 = scorerFor(a.process);
    const cat = sc2.cat ? sc2.cat(fin) : null;
    if (cat && a.cat) assert.equal(cat, a.cat, a.eid + ' category');
    checked++;
    if (checked > 60) break; // formula check does not need every row
  }
  assert.ok(checked > 20, 'checked ' + checked + ' finals');
});

test('fmtHMS formats seconds like the portal', () => {
  assert.equal(Build.fmtHMS(3661), '1:01:01');
  assert.equal(Build.fmtHMS(59), '0:00:59');
  assert.equal(Build.fmtHMS(0), '0:00:00');
});

test('mergeDashboard merges same-month builds and starts fresh on a new month', () => {
  const mk = (month, agents) => ({ month, agents, meta: { builtAt: month + '-01T00:00:00Z' }, verification: { checks: {} } });
  // same month: a Premium build then a Mass build keep both processes' agents
  const prem = mk('2026-02', [{ eid: '1', name: 'A' }]); prem.process = 'Premium';
  const mass = mk('2026-02', [{ eid: '1', name: 'A' }, { eid: '2', name: 'B' }]); mass.process = 'Mass';
  let merged = Build.mergeDashboard(Build.mergeDashboard(null, prem), mass);
  assert.equal(merged.month, '2026-02');
  // a Mass rebuild replaces only Mass agents; the Premium agent stays
  assert.equal(merged.agents.length, 3);
  assert.equal(merged.agents.filter((a) => a.process === 'Premium').length, 1);
  assert.equal(merged.agents.filter((a) => a.process === 'Mass').length, 2);
  assert.ok(merged.processes.Premium && merged.processes.Mass);
  // new month: old agents are dropped (the portal shows one month at a time)
  const nextMonth = mk('2026-03', [{ eid: '9', name: 'C' }]); nextMonth.process = 'Premium';
  merged = Build.mergeDashboard(merged, nextMonth);
  assert.equal(merged.month, '2026-03');
  assert.equal(merged.agents.length, 1);
  assert.equal(merged.agents[0].eid, '9');
});
