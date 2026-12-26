/* scripts/make_hash.js must print PBKDF2 credentials that verify against the
 * exact preimages js/auth.js uses (user:pw / agent:pw / sup:pw / eid:pw). */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const path = require('path');

const script = path.join(__dirname, '..', 'scripts', 'make_hash.js');
const b64urlToBuf = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function run(...args) {
  return execFileSync(process.execPath, [script].concat(args), { encoding: 'utf8' });
}
function parseCred(out) {
  const m = out.match(/s: "([^"]+)",\s*i: (\d+),\s*h: "([0-9a-f]{64})"/);
  assert.ok(m, 'script output contains a cred: ' + out.slice(0, 200));
  return { s: m[1], i: +m[2], h: m[3] };
}
function verify(cred, preimage) {
  const h = crypto.pbkdf2Sync(preimage, b64urlToBuf(cred.s), cred.i, 32, 'sha256').toString('hex');
  return h === cred.h;
}

test('agent-common hash verifies with the agent: preimage', () => {
  const out = run('--agent-common', 'test-password-1');
  assert.ok(verify(parseCred(out), 'agent:test-password-1'), 'verifies');
  assert.ok(!verify(parseCred(out), 'sup:test-password-1'), 'wrong preimage fails');
});

test('supervisor-common hash verifies with the sup: preimage', () => {
  const out = run('--supervisor-common', 'test-password-2');
  assert.ok(verify(parseCred(out), 'sup:test-password-2'), 'verifies');
});

test('admin hash verifies with the user: preimage', () => {
  const out = run('--admin', 'Test Admin', 'test-password-3');
  assert.ok(verify(parseCred(out), 'test admin:test-password-3'), 'user name is normalized like the portal does');
});

test('agent-own hash verifies with the eid: preimage and rejects non-numeric ids', () => {
  const out = run('--agent', '20309743', 'test-password-4');
  assert.ok(verify(parseCred(out), '20309743:test-password-4'), 'verifies');
  assert.throws(() => run('--agent', 'not-a-number', 'pw'), /Error/);
});

test('--iters is honoured and stored in the record', () => {
  const out = run('--agent-common', 'pw5', '--iters', '1000');
  const c = parseCred(out);
  assert.equal(c.i, 1000);
  assert.ok(verify(c, 'agent:pw5'));
});
