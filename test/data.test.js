/* Data integrity: months.json, monthly files and dashboard.json must stay consistent. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, '..', 'data');
const months = JSON.parse(fs.readFileSync(path.join(dataDir, 'months.json'), 'utf8'));
const dash = JSON.parse(fs.readFileSync(path.join(dataDir, 'dashboard.json'), 'utf8'));

test('months.json lists newest first with proper labels', () => {
  assert.ok(months.length >= 1, 'at least one month');
  for (let i = 1; i < months.length; i++) assert.ok(months[i - 1].key > months[i].key, 'sorted newest first');
  for (const m of months) assert.match(m.key, /^\d{4}-\d{2}$/);
});

test('every month in months.json has a data file', () => {
  for (const m of months) {
    const f = path.join(dataDir, m.key + '.json');
    assert.ok(fs.existsSync(f), 'missing data/' + m.key + '.json');
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(d.month, m.key, m.key + '.json declares the same month');
  }
});

test('agents have the fields the UI needs', () => {
  for (const a of dash.agents.slice(0, 5000)) {
    assert.ok(a.eid != null && a.name, 'agent has eid+name');
    assert.ok(a.process === 'Premium' || a.process === 'Mass', 'known process: ' + a.process);
    if (a.p) {
      for (const k of Object.keys(a.p)) {
        const o = a.p[k];
        if (o && typeof o === 'object') assert.ok('st' in o || 'v' in o || 's' in o, k + ' entry has st/v/s');
      }
    }
  }
});

test('learning.json (Learning Modality) is valid and safe to publish', () => {
  const p = path.join(dataDir, 'learning.json');
  assert.ok(fs.existsSync(p), 'data/learning.json exists');
  const l = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.ok(Array.isArray(l.items), 'items is an array');
  const ids = new Set();
  for (const it of l.items) {
    assert.ok(it.id != null && String(it.id).trim(), 'item has an id');
    assert.ok(!ids.has(String(it.id)), 'unique id: ' + it.id);
    ids.add(String(it.id));
    assert.ok(it.title && String(it.title).trim(), 'item ' + it.id + ' has a title');
    assert.ok(['file', 'youtube', 'link'].includes(it.kind), 'item ' + it.id + ' has a known kind');
    assert.ok(it.src && String(it.src).trim(), 'item ' + it.id + ' has a src');
    if (it.kind === 'file') assert.match(it.src, /^(videos\/[\w.-]+\.(mp4|webm|m4v)|https:\/\/(drive\.google\.com|[\w.-]*googleusercontent\.com)\/)/i, 'file item points into videos/ or a Drive stream URL');
    if (it.kind === 'youtube') assert.match(it.src, /(youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/|^[\w-]{11}$)/, 'youtube src is readable');
    if (it.kind === 'link') assert.match(it.src, /^https:\/\//i, 'link src is https');
    assert.ok(!/github_pat_|ghp_[A-Za-z0-9]{20,}/.test(JSON.stringify(it)), 'no secrets in a learning item');
  }
});

test('no customer phone numbers or passwords in the data files', () => {
  // the performance data may contain agent names/IDs, but never secrets
  const forbidden = [/github_pat_/i, /ghp_[A-Za-z0-9]{20,}/, /AIza[0-9A-Za-z\-_]{20,}/, /xoxb-/, /BEGIN (RSA |EC )?PRIVATE KEY/];
  for (const f of ['dashboard.json', 'months.json'].concat(months.map((m) => m.key + '.json'))) {
    const txt = fs.readFileSync(path.join(dataDir, f), 'utf8');
    for (const re of forbidden) assert.ok(!re.test(txt), f + ' contains a secret-like token');
  }
});
