'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// load the pure core the same way the browser does (it attaches itself to window)
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'maudit-core.js'), 'utf8'), sandbox);
const C = sandbox.window.GxMAuditCore;

const okFind = () => ({ ce: { v: 'No' }, emp: { v: 'No' }, rtc: { v: 'No' }, csat: { v: 'No' }, nfcr: { v: 'No' } });
const base = (over) => Object.assign({
  type: 'random', eid: '1001', eidKnown: true, interactionDate: '2026-12-20', today: '2026-12-26',
  customer: '01712345678', topic: 'Roaming', findings: okFind(), briefing: { shared: 'Yes', r: '' }, aht: null
}, over);

test('valid random audit passes', () => {
  assert.deepEqual(C.validate(base()), []);
});

test('Yes on a finding needs remarks; No does not', () => {
  const f = okFind(); f.emp = { v: 'Yes', r: '' };
  const e = C.validate(base({ findings: f }));
  assert.ok(e.some(x => x.field === 'f_emp'), 'Empathy Yes without remarks is rejected');
  f.emp = { v: 'Yes', r: 'Did not apologise' };
  assert.deepEqual(C.validate(base({ findings: f })), []);
});

test('every finding must be answered', () => {
  const f = okFind(); delete f.rtc;
  assert.ok(C.validate(base({ findings: f })).some(x => x.field === 'f_rtc'));
});

test('briefing No needs remarks', () => {
  assert.ok(C.validate(base({ briefing: { shared: 'No', r: '' } })).some(x => x.field === 'briefing'));
  assert.deepEqual(C.validate(base({ briefing: { shared: 'No', r: 'Agent was on leave' } })), []);
});

test('interaction date: required, valid, not in the future', () => {
  assert.ok(C.validate(base({ interactionDate: '' })).some(x => x.field === 'interactionDate'));
  assert.ok(C.validate(base({ interactionDate: '2026-02-30' })).some(x => x.field === 'interactionDate'));
  assert.ok(C.validate(base({ interactionDate: '2026-12-27' })).some(x => x.field === 'interactionDate'));
});

test('customer number: digits only, 4-20', () => {
  assert.ok(C.validate(base({ customer: '' })).some(x => x.field === 'customer'));
  assert.ok(C.validate(base({ customer: '01a' })).some(x => x.field === 'customer'));
  assert.deepEqual(C.validate(base({ customer: '0171 234 5678' })), []);
});

test('unknown Employee ID is rejected', () => {
  assert.ok(C.validate(base({ eidKnown: false })).some(x => x.field === 'eid'));
});

test('live audit: High AHT Yes needs a reason; Others needs text', () => {
  const live = { v: 'Yes', reasons: [], others: '', remarks: {} };
  assert.ok(C.validate(base({ type: 'live', aht: live })).some(x => x.field === 'aht'));
  live.reasons = ['others'];
  assert.ok(C.validate(base({ type: 'live', aht: live })).some(x => x.field === 'ahtOthers'));
  live.others = 'Customer system was slow';
  assert.deepEqual(C.validate(base({ type: 'live', aht: live })), []);
});

test('live audit: High AHT No needs nothing more', () => {
  assert.deepEqual(C.validate(base({ type: 'live', aht: { v: 'No' } })), []);
});

test('random audit ignores the High AHT section', () => {
  assert.deepEqual(C.validate(base({ type: 'random', aht: null })), []);
});

test('buildRecord keeps remarks only where Yes / No needs them', () => {
  const f = okFind(); f.ce = { v: 'Yes', r: '  wrong disposition ' }; f.nfcr = { v: 'No', r: 'stale text' };
  const inp = base({ findings: f, briefing: { shared: 'No', r: 'leave' }, type: 'live', aht: { v: 'Yes', reasons: ['tool', 'others'], others: 'x', remarks: { tool: 'slow login' } } });
  const rec = C.buildRecord(inp, 'AUD-20261226-ABCDE', '2026-12-26T10:00:00.000Z', 'Farjana Akter Nela');
  assert.equal(rec.findings.ce.r, 'wrong disposition');
  assert.equal(rec.findings.nfcr.r, '');
  assert.equal(rec.briefing.r, 'leave');
  assert.deepEqual(rec.aht.reasons, ['tool', 'others']);
  assert.equal(rec.aht.remarks.tool, 'slow login');
  assert.equal(rec.auditor, 'Farjana Akter Nela');
  assert.equal(rec.auditDate, '2026-12-26');
});

test('Audit ID format', () => {
  assert.match(C.newAuditId('2026-12-26', 'ab'), /^AUD-20261226-AB000$/);
});

test('percentages: zero or missing denominators give null', () => {
  assert.equal(C.pct(75, 100), 75);
  assert.equal(C.pct(5, 0), null);
  assert.equal(C.growth(10, 0), null);
  assert.equal(C.growth(15, 10), 50);
  assert.equal(C.growth(5, 10), -50);
});

test('mentor summary counts by type, today, week, month and previous month', () => {
  const rows = [
    { auditor: 'Md.Rahat Khan', type: 'random', auditDate: '2026-12-26', eid: '1', findings: {} },
    { auditor: 'Md.Rahat Khan', type: 'live', auditDate: '2026-12-21', eid: '1', findings: {} },
    { auditor: 'Md.Rahat Khan', type: 'random', auditDate: '2026-12-02', eid: '2', findings: {} },
    { auditor: 'Md.Rahat Khan', type: 'random', auditDate: '2026-11-15', eid: '3', findings: {} },
    { auditor: 'Farjana Akter Nela', type: 'live', auditDate: '2026-12-26', eid: '4', findings: { ce: { v: 'Yes' } } }
  ];
  const s = C.mentorSummary(rows, '2026-12-26', { 'md.rahat khan': 10 });
  assert.equal(s[0].name, 'Md.Rahat Khan');
  assert.equal(s[0].total, 4);
  assert.equal(s[0].random, 3);
  assert.equal(s[0].live, 1);
  assert.equal(s[0].today, 1);
  assert.equal(s[0].week, 2, 'Dec 21 and Dec 26 are inside the last 7 days');
  assert.equal(s[0].month, 3);
  assert.equal(s[0].prevMonth, 1);
  assert.equal(s[0].agentCount, 3);
  assert.equal(s[0].target, 10);
  assert.equal(s[0].achievement, 30);
  assert.equal(s[0].growth, 200);
  assert.equal(s[1].target, null, 'no target set -> null, not a made-up number');
  assert.equal(s[1].achievement, null);
  assert.equal(s[1].findings, 1);
});

test('improvement: needs two audits, then compares latest with previous', () => {
  const a = { eid: '9', auditDate: '2026-12-01', submittedAt: 'a', findings: { ce: { v: 'Yes' }, emp: { v: 'Yes' } } };
  const b = { eid: '9', auditDate: '2026-12-10', submittedAt: 'b', findings: { ce: { v: 'Yes' } } };
  const c = { eid: '9', auditDate: '2026-12-20', submittedAt: 'c', findings: {} };
  assert.equal(C.improvement([a]).status, 'insufficient');
  assert.equal(C.improvement([a, b]).status, 'improved');
  assert.equal(C.improvement([a, b]).reduction, 50);
  assert.equal(C.improvement([a, b, c]).status, 'improved');
  const d = { eid: '9', auditDate: '2026-12-25', submittedAt: 'd', findings: { ce: { v: 'Yes' } } };
  assert.equal(C.improvement([c, d]).status, 'deteriorated');
  assert.equal(C.improvement([c, d]).reduction, null);
  const same = [{ eid: '9', auditDate: '2026-12-01', submittedAt: 'a', findings: {} }, { eid: '9', auditDate: '2026-12-02', submittedAt: 'b', findings: {} }];
  assert.equal(C.improvement(same).status, 'nochange');
  assert.equal(C.improvement(same).reduction, null, 'no previous error -> no reduction %');
});

test('recurring: same finding in N consecutive audits is flagged', () => {
  const y = { v: 'Yes' }, n = { v: 'No' };
  const rows = [1, 2, 3].map(i => ({ eid: '7', agent: 'Test', auditDate: '2026-12-0' + i, submittedAt: 'x' + i, findings: { ce: y, emp: i === 2 ? n : y } }));
  const flags = C.recurring(rows, 3);
  assert.equal(flags.length, 1, 'only CE reaches 3 in a row');
  assert.equal(flags[0].finding, 'ce');
  assert.equal(flags[0].run, 3);
  assert.equal(C.recurring(rows, 4).length, 0, 'threshold is configurable');
});

test('trend buckets: daily, weekly (Mon start), monthly; targets from the admin only', () => {
  const rows = [
    { auditDate: '2026-12-21', type: 'random' }, // Monday
    { auditDate: '2026-12-26', type: 'live' }, // Saturday, same week
    { auditDate: '2026-12-28', type: 'random' }  // next Monday
  ];
  const daily = C.trendBuckets(rows, '2026-12-21', '2026-12-28', 'daily', {});
  assert.equal(daily.length, 8);
  assert.equal(daily[0].total, 1);
  assert.equal(daily[0].target, null, 'no target set -> null');
  const weekly = C.trendBuckets(rows, '2026-12-21', '2026-12-28', 'weekly', { '2026-12': 31 });
  assert.equal(weekly.length, 2);
  assert.equal(weekly[0].key, '2026-12-21');
  assert.equal(weekly[0].total, 2);
  assert.equal(weekly[0].live, 1);
  assert.equal(weekly[0].target, 7); // 7 days x (31 / 31)
  assert.equal(weekly[0].achievement, (2 / 7) * 100);
  const monthly = C.trendBuckets(rows, '2026-12-01', '2026-12-31', 'monthly', { '2026-12': 100 });
  assert.equal(monthly[0].total, 3);
  assert.equal(monthly[0].target, 100);
  assert.equal(monthly[0].achievement, 3);
});
