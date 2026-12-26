#!/usr/bin/env node
/* Build data/*.json from the encrypted KPI Excel files WITHOUT a browser
 * (same pipeline as the admin "Update Data" page: decrypt -> xlsx -> buildProcess -> mergeDashboard).
 *
 *   node scripts/build_data.js --premium "Premium Nov 2026.xlsx" --mass "Mass Nov 2026.xlsx" --password "…" [--out data] [--month-file 2026-11]
 *
 * The files are read from disk, never uploaded. The password is passed via the shell or
 * (recommended) the GX_XLSX_PASSWORD environment variable; it is not written anywhere.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const Build = require(path.join(root, 'js', 'core', 'build_core.js'));
const Decrypt = require(path.join(root, 'js', 'core', 'decrypt.js'));
const Xlsx = require(path.join(root, 'js', 'core', 'xlsx_mini.js'));

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name) => process.argv.includes('--' + name);

if (has('help') || process.argv.length <= 2) {
  console.log('Usage: node scripts/build_data.js [--premium file.xlsx] [--mass file.xlsx] --password "…" [--out data] [--month-file 2026-11] [--dry-run]');
  console.log('  At least one of --premium / --mass is required. Prefer GX_XLSX_PASSWORD over --password in shells that keep history.');
  process.exit(process.argv.length <= 2 ? 0 : 1);
}

const premium = arg('premium');
const mass = arg('mass');
const password = process.env.GX_XLSX_PASSWORD || arg('password');
const outDir = arg('out') || 'data';
const monthFile = arg('month-file');
const dry = has('dry-run');

if (!premium && !mass) { console.error('Error: give at least one of --premium or --mass.'); process.exit(1); }
if (!password) { console.error('Error: no Excel password. Use --password "…" or the GX_XLSX_PASSWORD environment variable.'); process.exit(1); }

const log = (m) => console.log(m);

(async () => {
  const dashPath = path.join(root, outDir, 'dashboard.json');
  let dash = null;
  try { dash = JSON.parse(fs.readFileSync(dashPath, 'utf8')); log('existing dashboard.json: ' + dash.agents.length + ' agents, month ' + dash.month); }
  catch (e) { log('(no existing ' + outDir + '/dashboard.json, starting fresh)'); }

  const months = {};
  const builtList = [];
  for (const job of [['Premium', premium], ['Mass', mass]]) {
    if (!job[1]) continue;
    const file = path.resolve(process.cwd(), job[1]);
    const bytes = new Uint8Array(fs.readFileSync(file));
    log('\n== ' + job[0] + ': ' + path.basename(file) + ' (' + (bytes.length / 1048576).toFixed(1) + ' MB)');
    log('Unlocking the file…');
    const plain = await Decrypt.decryptOffice(bytes, password, null);
    log('Reading sheets…');
    const wb = await Xlsx.open(plain);
    const known = ((dash && dash.agents) || []).slice();
    builtList.forEach((b) => { known.push.apply(known, b.agents); });
    const skipEids = {}, skipNames = {};
    known.forEach((a) => { if (!a.rw && a.process !== job[0]) { skipEids[a.eid] = 1; skipNames[String(a.name).toLowerCase().replace(/\s+/g, ' ').trim()] = 1; } });
    const built = await Build.buildProcess(wb, { process: job[0], fileName: path.basename(file), skipEids: skipEids, skipNames: skipNames, log: log });
    log(Build.verificationText(built));
    builtList.push(built);
    months[built.month] = 1;
  }

  const mk = Object.keys(months);
  if (mk.length > 1) { console.error('Error: the two files are for different months (' + mk.join(' and ') + '). Months are never mixed.'); process.exit(1); }
  builtList.forEach((b) => { dash = Build.mergeDashboard(dash, b); });
  if (!dash) { console.error('Error: nothing to build.'); process.exit(1); }
  const month = monthFile || dash.month;

  const monthsPath = path.join(root, outDir, 'months.json');
  let ml = [];
  try { ml = JSON.parse(fs.readFileSync(monthsPath, 'utf8')); } catch (e) { /* first run */ }
  ml = ml.filter((m) => m.key !== month);
  const label = new Date(month + '-15T00:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  ml.push({ key: month, label: label });
  ml.sort((a, b) => (a.key < b.key ? 1 : -1));

  log('\n== result: ' + dash.agents.length + ' agents for ' + label);
  if (dry) { log('dry-run: nothing written.'); return; }

  fs.mkdirSync(path.join(root, outDir), { recursive: true });
  const json = JSON.stringify(dash);
  fs.writeFileSync(dashPath, json);
  fs.writeFileSync(path.join(root, outDir, month + '.json'), json);
  fs.writeFileSync(monthsPath, JSON.stringify(ml));
  log('✔ wrote ' + outDir + '/dashboard.json (' + Math.round(json.length / 1024) + ' KB)');
  log('✔ wrote ' + outDir + '/' + month + '.json');
  log('✔ wrote ' + outDir + '/months.json (' + ml.length + ' months)');
  log('\nNow commit and push - GitHub Pages redeploys automatically.');
})().catch((e) => { console.error('ERROR: ' + (e && e.code === 'WRONG_PASSWORD' ? 'Wrong Excel password.' : (e && e.stack || e))); process.exit(1); });
