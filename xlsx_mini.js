/* xlsx_mini.js - tiny, fast .xlsx reader (browser + Node). Reads only the sheets you ask for,
 * so a huge unused sheet (e.g. 1,000,000 raw rows) never costs memory.
 * Values: numbers, strings, booleans, null.
 *  - date cells   -> 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM:SS'
 *  - time cells   -> 'H:MM:SS' (hours may be > 23, e.g. '26:00:00')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../vendor/jszip.min.js'));
  else root.GxXlsx = factory(root.JSZip);
})(typeof self !== 'undefined' ? self : this, function (JSZip) {
  'use strict';

  function unesc(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (m, g) {
      if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[g];
    });
  }
  function colIndex(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n - 1; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function serialToDate(serial) { // returns [y,m,d,H,M,S]
    var days = Math.floor(serial + 1e-9), secs = Math.round((serial - days) * 86400);
    if (secs >= 86400) { days += 1; secs -= 86400; }
    var ms = Date.UTC(1899, 11, 30) + days * 86400000, d = new Date(ms);
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60];
  }
  function fmtDate(serial, withTime) {
    var p = serialToDate(serial), s = p[0] + '-' + pad2(p[1]) + '-' + pad2(p[2]);
    if (withTime || p[3] || p[4] || p[5]) s += ' ' + pad2(p[3]) + ':' + pad2(p[4]) + ':' + pad2(p[5]);
    return s;
  }
  function fmtTime(serial) {
    var total = Math.round(serial * 86400), neg = total < 0; if (neg) total = -total;
    var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return (neg ? '-' : '') + h + ':' + pad2(m) + ':' + pad2(s);
  }

  var BUILTIN = { 14: 'd', 15: 'd', 16: 'd', 17: 'd', 18: 't', 19: 't', 20: 't', 21: 't', 22: 'd', 45: 't', 46: 't', 47: 't' };
  function classifyFormat(code) {
    var c = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?!h|m|s)[^\]]*\]/gi, '');
    if (/[yd]/i.test(c)) return 'd';
    if (/h|s|\[m/i.test(c)) return 't';
    return null;
  }

  async function open(data) {
    var zip = await JSZip.loadAsync(data);
    var text = async function (p) { var f = zip.file(p); return f ? f.async('string') : null; };
    var wbXml = await text('xl/workbook.xml');
    if (!wbXml) throw new Error('This is not a valid .xlsx file.');
    var relsXml = (await text('xl/_rels/workbook.xml.rels')) || '';
    var rels = {};
    relsXml.replace(/<Relationship\b[^>]*>/g, function (t) {
      var id = /Id="([^"]*)"/.exec(t), tg = /Target="([^"]*)"/.exec(t);
      if (id && tg) rels[id[1]] = tg[1];
    });
    var sheets = [];
    wbXml.replace(/<sheet\b[^>]*>/g, function (t) {
      var nm = /name="([^"]*)"/.exec(t), rid = /r:id="([^"]*)"/.exec(t), st = /state="([^"]*)"/.exec(t);
      if (!nm || !rid) return;
      var tg = rels[rid[1]] || ''; tg = tg.replace(/^\//, ''); if (tg.indexOf('xl/') !== 0) tg = 'xl/' + tg;
      sheets.push({ name: unesc(nm[1]), path: tg, hidden: !!(st && st[1] !== 'visible') });
    });
    var is1904 = /date1904="(1|true)"/.test(wbXml);
    // shared strings
    var sst = [];
    var sstXml = await text('xl/sharedStrings.xml');
    if (sstXml) {
      var re = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
      while ((m = re.exec(sstXml))) {
        var inner = m[1], out = '', r2 = /<t\b[^>]*>([\s\S]*?)<\/t>/g, mm;
        // ignore phonetic runs
        inner = inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
        while ((mm = r2.exec(inner))) out += mm[1];
        sst.push(unesc(out));
      }
    }
    // styles -> date/time class per xf index
    var xfClass = [];
    var stXml = await text('xl/styles.xml');
    if (stXml) {
      var custom = {};
      stXml.replace(/<numFmt\b[^>]*>/g, function (t) {
        var id = /numFmtId="(\d+)"/.exec(t), fc = /formatCode="([^"]*)"/.exec(t);
        if (id && fc) custom[id[1]] = unesc(fc[1]);
      });
      var cx = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stXml);
      if (cx) cx[1].replace(/<xf\b[^>]*?(?:\/>|>)/g, function (t) {
        var id = /numFmtId="(\d+)"/.exec(t); var n = id ? parseInt(id[1], 10) : 0;
        xfClass.push(custom[n] ? classifyFormat(custom[n]) : (BUILTIN[n] || null));
        return '';
      });
    }

    async function readSheet(name, opts) {
      opts = opts || {};
      var sh = sheets.filter(function (s) { return s.name === name; })[0];
      if (!sh) throw new Error('Sheet not found: ' + name);
      var xml = await text(sh.path);
      var rows = [], maxCol = 0;
      var cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, m2;
      var maxRow = opts.maxRows || Infinity;
      while ((m2 = cre.exec(xml))) {
        var a = m2[1], body = m2[2];
        if (body === undefined) continue; // empty styled cell
        var rm = /\br="([A-Z]+)(\d+)"/.exec(a); if (!rm) continue;
        var ri = parseInt(rm[2], 10) - 1; if (ri >= maxRow) break;
        var ci = colIndex(rm[1]);
        var tm = /\bt="([^"]*)"/.exec(a), t = tm ? tm[1] : 'n';
        var sm = /\bs="(\d+)"/.exec(a);
        var val = null;
        if (t === 'inlineStr') {
          var tt = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body); val = tt ? unesc(tt[1]) : '';
        } else {
          var vm = /<v>([\s\S]*?)<\/v>/.exec(body); if (!vm) continue;
          var v = vm[1];
          if (t === 's') val = sst[parseInt(v, 10)];
          else if (t === 'str') val = unesc(v);
          else if (t === 'b') val = v === '1';
          else if (t === 'e') val = null;
          else {
            var num = parseFloat(v);
            val = num;
            var cls = sm ? xfClass[parseInt(sm[1], 10)] : null;
            if (cls && isFinite(num)) {
              var ser = is1904 ? num + 1462 : num;
              if (cls === 'd') val = fmtDate(ser, false);
              else val = fmtTime(num);
            }
          }
        }
        var row = rows[ri]; if (!row) row = rows[ri] = [];
        row[ci] = val; if (ci > maxCol) maxCol = ci;
      }
      for (var i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
      return rows;
    }
    /* scanSheet: STREAMING reader for very big sheets (e.g. 1,000,000 raw rows). The sheet is decompressed in small
     * chunks and handed to onRow(rowNumber, cells) one row at a time, so memory stays small.
     *   opts.cols       zero-based column indexes to decode (others are skipped = faster). Default: all.
     *   opts.onProgress called with 0..100 now and then.
     * onRow may return false to stop early. */
    function scanSheet(name, onRow, opts) {
      opts = opts || {};
      var sh = sheets.filter(function (s) { return s.name === name; })[0];
      if (!sh) return Promise.reject(new Error('Sheet not found: ' + name));
      var f = zip.file(sh.path);
      if (!f || !f.internalStream) return Promise.reject(new Error('Streaming is not available in this browser build.'));
      var want = null;
      if (opts.cols) { want = {}; opts.cols.forEach(function (c) { want[c] = 1; }); }
      return new Promise(function (resolve, reject) {
        var buf = '', stopped = false, lastPct = -1;
        var rre = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
        var cre2 = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        function handle(xml) {
          rre.lastIndex = 0; var rm;
          while (!stopped && (rm = rre.exec(xml))) {
            if (rm[1] === undefined) continue;
            var rn = null, cells = [], cm;
            cre2.lastIndex = 0;
            while ((cm = cre2.exec(rm[1]))) {
              var a = cm[1], body = cm[2]; if (body === undefined) continue;
              var ref = /\br="([A-Z]+)(\d+)"/.exec(a); if (!ref) continue;
              var ci = colIndex(ref[1]); if (rn == null) rn = parseInt(ref[2], 10);
              if (want && !want[ci]) continue;
              var tm = /\bt="([^"]*)"/.exec(a), t = tm ? tm[1] : 'n', sm = /\bs="(\d+)"/.exec(a), val = null;
              if (t === 'inlineStr') { var tt = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body); val = tt ? unesc(tt[1]) : ''; }
              else {
                var vm = /<v>([\s\S]*?)<\/v>/.exec(body); if (!vm) continue; var v = vm[1];
                if (t === 's') val = sst[parseInt(v, 10)]; else if (t === 'str') val = unesc(v); else if (t === 'b') val = v === '1'; else if (t === 'e') val = null;
                else { var nn = parseFloat(v); val = nn; var cls = sm ? xfClass[parseInt(sm[1], 10)] : null; if (cls && isFinite(nn)) { var ser = is1904 ? nn + 1462 : nn; val = cls === 'd' ? fmtDate(ser, false) : fmtTime(nn); } }
              }
              cells[ci] = val;
            }
            if (rn == null) { var rr0 = /\br="(\d+)"/.exec(rm[0]); rn = rr0 ? parseInt(rr0[1], 10) : 0; }
            if (onRow(rn, cells) === false) { stopped = true; }
          }
        }
        var st = f.internalStream('string');
        st.on('data', function (chunk, meta) {
          if (stopped) return;
          buf += chunk;
          var i = buf.lastIndexOf('</row>');
          if (i >= 0) { var part = buf.slice(0, i + 6); buf = buf.slice(i + 6); handle(part); }
          if (stopped) { st.pause(); resolve(); return; }
          if (opts.onProgress && meta && meta.percent != null) { var pc = Math.floor(meta.percent / 10) * 10; if (pc !== lastPct) { lastPct = pc; opts.onProgress(pc); } }
        }).on('error', function (e) { reject(e); }).on('end', function () { if (!stopped) { handle(buf); } resolve(); }).resume();
      });
    }
    return { sheets: sheets, sheetNames: sheets.map(function (s) { return s.name; }), readSheet: readSheet, scanSheet: scanSheet };
  }

  return { open: open, fmtDate: fmtDate, fmtTime: fmtTime };
});
