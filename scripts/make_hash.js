#!/usr/bin/env node
/* Credential helper for the client-side login gate.
 * Prints ready-to-paste lines for js/auth.js. Nothing here is "security" against someone
 * who can edit the repo - it only avoids storing plain-text passwords in Git.
 *
 *   node scripts/make_hash.js --admin "rakib hossain" "New Password"
 *   node scripts/make_hash.js --agent-common "New Common Agent Password"
 *   node scripts/make_hash.js --supervisor-common "New Common Supervisor Password"
 *   node scripts/make_hash.js --agent 20309743 "Own Agent Password"
 *
 * Options:  --iters N   (default 210000, keep in sync with js/auth.js KDF_ITERS)
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
let iters = 210000;
const iIdx = args.indexOf('--iters');
if (iIdx >= 0) { iters = parseInt(args[iIdx + 1], 10) || iters; args.splice(iIdx, 2); }

const mode = args[0];
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function die(msg) { console.error('Error: ' + msg + '\n\nRun with --help for usage.'); process.exit(1); }

function help() {
  console.log(`Usage:
  node scripts/make_hash.js --admin "user name" "password"        -> ADMINS entry (preimage: "user:password")
  node scripts/make_hash.js --agent-common "password"             -> AGENT_COMMON (preimage: "agent:password")
  node scripts/make_hash.js --supervisor-common "password"        -> SUP_COMMON (preimage: "sup:password")
  node scripts/make_hash.js --mentor-common "password"           -> MENTOR_COMMON (preimage: "mentor:password")
  node scripts/make_hash.js --agent <eid> "password"              -> AGENT_OWN entry (preimage: "eid:password")

Options:
  --iters N   PBKDF2 iterations (default 210000; keep in sync with KDF_ITERS in js/auth.js)

Paste the printed line into js/auth.js, then reload the portal with Ctrl+F5.`);
}

function cred(preimage) {
  const salt = crypto.randomBytes(16);
  const h = crypto.pbkdf2Sync(preimage, salt, iters, 32, 'sha256');
  return { s: b64url(salt), i: iters, h: h.toString('hex') };
}

function line(name, obj) {
  return name + ': ' + JSON.stringify(obj, null, 0).replace(/^{/, '{\n    ').replace(/}$/g, '\n  }').replace(/, "/g, ',\n    "');
}

const password = args[2] !== undefined ? args[2] : args[1];
switch (mode) {
  case '--help':
  case '-h':
    help(); break;
  case '--admin': {
    const user = args[1];
    if (!user || !password) die('usage: --admin "user name" "password"');
    const c = cred(String(user).toLowerCase().replace(/\s+/g, ' ').trim() + ':' + password);
    console.log('# In js/auth.js, update the matching ADMINS row (keep the other fields):\n' +
      '// { user: ' + JSON.stringify(String(user).toLowerCase().trim()) + ', cred: { s: "' + c.s + '", i: ' + c.i + ', h: "' + c.h + '" }, name: "...", title: "...", photo: "..." }');
    break;
  }
  case '--agent-common': {
    if (!password) die('usage: --agent-common "password"');
    const c = cred('agent:' + password);
    console.log('# In js/auth.js, replace AGENT_COMMON with:\nconst AGENT_COMMON = { cred: { s: "' + c.s + '", i: ' + c.i + ', h: "' + c.h + '" } };');
    break;
  }
  case '--supervisor-common': {
    if (!password) die('usage: --supervisor-common "password"');
    const c = cred('sup:' + password);
    console.log('# In js/auth.js, replace SUP_COMMON with:\nconst SUP_COMMON = { cred: { s: "' + c.s + '", i: ' + c.i + ', h: "' + c.h + '" } };');
    break;
  }
  case '--mentor-common': {
    if (!password) die('usage: --mentor-common "password"');
    const c = cred('mentor:' + password);
    console.log('# In js/auth.js, replace MENTOR_COMMON with:\nconst MENTOR_COMMON = { cred: { s: "' + c.s + '", i: ' + c.i + ', h: "' + c.h + '" } };');
    break;
  }
  case '--agent': {
    const eid = args[1];
    if (!eid || !/^\d+$/.test(eid) || !password) die('usage: --agent <numeric eid> "password"');
    const c = cred(eid + ':' + password);
    console.log('# In js/auth.js, add inside AGENT_OWN (this agent can then no longer use the common password):\n  ' + JSON.stringify(eid) + ': { s: "' + c.s + '", i: ' + c.i + ', h: "' + c.h + '" },');
    break;
  }
  default:
    help();
    process.exit(mode ? 1 : 0);
}

/* keep js/auth.js KDF_ITERS in sync when --iters is used */
try {
  const authPath = path.join(__dirname, '..', 'js', 'auth.js');
  const src = fs.readFileSync(authPath, 'utf8');
  const m = src.match(/var KDF_ITERS = (\d+)/);
  if (m && parseInt(m[1], 10) !== iters && process.env.CHECK_ITERS !== '0') {
    console.error('Note: js/auth.js KDF_ITERS is ' + m[1] + ' but you hashed with ' + iters +
      '. The record stores its own iteration count, so logins still work - but prefer keeping both equal.');
  }
} catch (e) { /* the script can be run from a copy of the repo */ }
