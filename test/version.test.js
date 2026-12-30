/* Release hygiene: every cache-busting version string must move together. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('html pages and app.js agree on one version', () => {
  const versions = new Set();
  for (const f of ['index.html', 'supervisor.html', 'mentor.html']) {
    const html = read(f);
    const found = html.match(/\?v=([\w.-]+)/g) || [];
    assert.ok(found.length >= 12, f + ' cache-busts its assets');
    for (const v of found) versions.add(v.slice(3));
    assert.ok(!/app\.js(?!\?v=)/.test(html), f + ' never loads a script without ?v=');
  }
  assert.equal(versions.size, 1, 'all ?v= values identical, got: ' + [...versions].join(', '));
  const app = read('js/app.js');
  const m = app.match(/G\.VERSION\s*=\s*'([^']+)'/);
  assert.ok(m, 'app.js declares G.VERSION');
  assert.equal(String(m[1]).replace(/^v/, ''), [...versions][0], 'G.VERSION matches the ?v= tags');
});

test('service worker VERSION follows the pages', () => {
  const sw = read('sw.js');
  const v = sw.match(/const VERSION = '([^']+)'/)[1];
  const html = read('index.html');
  const pageV = (html.match(/\?v=([\w.-]+)/) || [])[1];
  assert.equal(v, 'gx-' + pageV, 'sw.js VERSION (' + v + ') matches page ?v= (gx-' + pageV + ')');
});

test('the service worker never precaches data or config (PII policy)', () => {
  const core = (read('sw.js').match(/const CORE = \[([\s\S]*?)\];/) || [])[1];
  assert.ok(core, 'CORE list found');
  assert.ok(!/data\//.test(core), 'CORE has no data/ entry');
  assert.ok(!/'config\.json'/.test(core), 'CORE has no config.json entry');
  assert.ok(core.includes('js/boot.js') && core.includes('css/app.css'), 'the shell is precached');
});

test('CSP is declared on both pages', () => {
  for (const f of ['index.html', 'supervisor.html', 'mentor.html']) {
    const html = read(f);
    assert.match(html, /http-equiv="Content-Security-Policy"/, f + ' has a CSP meta tag');
    assert.match(html, /script-src 'self'/, f + ' CSP restricts scripts');
    assert.match(html, /js\/learn\.js\?v=/, f + ' loads the Learning Modality module');
  }
});

test('Learning Modality is in the menu of every role', () => {
  const app = read('js/app.js');
  const navBlock = app.slice(app.indexOf('var NAV = {'), app.indexOf('function route()'));
  assert.equal((navBlock.match(/\['learn','Learning Modality'/g) || []).length, 3, 'learn is in admin, supervisor and agent NAV');
  assert.match(app, /'Learning Modality': 'Learn'/, 'mobile short label exists');
});
