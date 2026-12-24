/* decrypt.js - decrypt a password protected .xlsx (Office "Agile" encryption, AES + SHA-512/256/1).
 * Works in the browser and in Node 18+ (uses WebCrypto). Needs the CFB library (vendor/cfb.min.js).
 * The password is only used in memory. It is never stored anywhere.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../vendor/cfb.min.js'), globalThis.crypto);
  else root.GxDecrypt = factory(root.CFB, root.crypto);
})(typeof self !== 'undefined' ? self : this, function (CFB, crypto) {
  'use strict';
  var subtle = crypto.subtle;
  var HASHES = { SHA512: 'SHA-512', SHA384: 'SHA-384', SHA256: 'SHA-256', SHA1: 'SHA-1' };

  function b64(s) {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function concat() {
    var n = 0, i;
    for (i = 0; i < arguments.length; i++) n += arguments[i].length;
    var out = new Uint8Array(n), o = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], o); o += arguments[i].length; }
    return out;
  }
  function le32(n) { return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]); }
  function utf16le(s) {
    var out = new Uint8Array(s.length * 2);
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); out[2 * i] = c & 255; out[2 * i + 1] = c >> 8; }
    return out;
  }
  function attr(tag, name) {
    var m = new RegExp('\\b' + name + '="([^"]*)"').exec(tag);
    return m ? m[1] : null;
  }
  function fit(buf, n, pad) { // truncate or pad to n bytes
    if (buf.length === n) return buf;
    if (buf.length > n) return buf.slice(0, n);
    var out = new Uint8Array(n); out.fill(pad); out.set(buf); return out;
  }
  async function digest(alg, data) { return new Uint8Array(await subtle.digest(alg, data)); }

  // AES-CBC decrypt WITHOUT padding (WebCrypto always strips PKCS7, so we append a valid padding block).
  async function aesCbcNoPad(keyBytes, iv, data) {
    var key = await subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['decrypt', 'encrypt']);
    var last = data.slice(data.length - 16);
    var pad = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: last }, key, new Uint8Array(0))); // 16 bytes
    var plain = await subtle.decrypt({ name: 'AES-CBC', iv: iv }, key, concat(data, pad));
    return new Uint8Array(plain);
  }

  function isZip(u8) { return u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b; }
  function isOle(u8) { return u8.length > 8 && u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0; }

  /** @returns {Promise<Uint8Array>} the plain .xlsx (zip) bytes */
  async function decryptOffice(input, password, onProgress) {
    var u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (isZip(u8)) return u8; // not encrypted
    if (!isOle(u8)) throw new Error('This file is not an Excel (.xlsx) file.');
    var cfb = CFB.read(u8, { type: 'array' });
    var infoE = CFB.find(cfb, '/EncryptionInfo'), pkgE = CFB.find(cfb, '/EncryptedPackage');
    if (!infoE || !pkgE) throw new Error('This file is not a password protected .xlsx (no EncryptionInfo).');
    var info = new Uint8Array(infoE.content);
    var verMajor = info[0] | (info[1] << 8), verMinor = info[2] | (info[3] << 8);
    if (!(verMajor === 4 && verMinor === 4)) throw new Error('Unsupported encryption type (' + verMajor + '.' + verMinor + '). Please save the Excel again with a normal password.');
    var xml = new TextDecoder('utf-8').decode(info.slice(8));
    var kd = /<keyData\b[^>]*>/.exec(xml), ek = /<p:encryptedKey\b[^>]*>/.exec(xml) || /<encryptedKey\b[^>]*>/.exec(xml);
    if (!kd || !ek) throw new Error('Cannot read the encryption header of this file.');
    kd = kd[0]; ek = ek[0];
    if ((attr(kd, 'cipherAlgorithm') || '') !== 'AES' || (attr(kd, 'cipherChaining') || '') !== 'ChainingModeCBC') throw new Error('Unsupported cipher in this file.');
    var dataHash = HASHES[attr(kd, 'hashAlgorithm')], keyHash = HASHES[attr(ek, 'hashAlgorithm')];
    if (!dataHash || !keyHash) throw new Error('Unsupported hash algorithm in this file.');
    var blockSize = parseInt(attr(kd, 'blockSize'), 10) || 16;
    var keyBits = parseInt(attr(ek, 'keyBits'), 10) || 256;
    var spin = parseInt(attr(ek, 'spinCount'), 10) || 100000;
    var dataSalt = b64(attr(kd, 'saltValue')), keySalt = b64(attr(ek, 'saltValue'));
    var encKeyVal = b64(attr(ek, 'encryptedKeyValue'));
    var encVerIn = b64(attr(ek, 'encryptedVerifierHashInput')), encVerVal = b64(attr(ek, 'encryptedVerifierHashValue'));

    // 1) password -> iterated hash
    var h = await digest(keyHash, concat(keySalt, utf16le(password)));
    for (var i = 0; i < spin; i++) {
      h = await digest(keyHash, concat(le32(i), h));
      if (onProgress && (i % 20000 === 0)) onProgress(i / spin);
    }
    async function derive(block) { return fit(await digest(keyHash, concat(h, block)), keyBits / 8, 0x36); }
    var iv = fit(keySalt, blockSize, 0);
    // 2) check the password (verifier)
    var kIn = await derive(new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]));
    var kVal = await derive(new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]));
    var verIn = await aesCbcNoPad(kIn, iv, encVerIn);
    var verHashExpected = (await aesCbcNoPad(kVal, iv, encVerVal));
    var verHash = await digest(keyHash, verIn.slice(0, parseInt(attr(ek, 'saltSize'), 10) || 16));
    for (var j = 0; j < verHash.length; j++) if (verHash[j] !== verHashExpected[j]) { var e = new Error('WRONG_PASSWORD'); e.code = 'WRONG_PASSWORD'; throw e; }
    // 3) intermediate key
    var kKey = await derive(new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]));
    var secret = (await aesCbcNoPad(kKey, iv, encKeyVal)).slice(0, keyBits / 8);
    // 4) decrypt the package in 4096 byte segments
    var pkg = new Uint8Array(pkgE.content);
    var total = pkg[0] + pkg[1] * 256 + pkg[2] * 65536 + pkg[3] * 16777216 + (pkg[4] + pkg[5] * 256) * 4294967296;
    var body = pkg.subarray(8);
    var out = new Uint8Array(Math.ceil(body.length / 4096) * 4096), seg = 0;
    var key = await subtle.importKey('raw', secret, { name: 'AES-CBC' }, false, ['decrypt', 'encrypt']);
    for (var off = 0; off < body.length; off += 4096, seg++) {
      var chunk = body.subarray(off, Math.min(off + 4096, body.length));
      var len16 = Math.ceil(chunk.length / 16) * 16;
      var c = new Uint8Array(len16); c.set(chunk);
      var iv2 = fit(await digest(dataHash, concat(dataSalt, le32(seg))), blockSize, 0x36);
      var last = c.slice(c.length - 16);
      var padBlk = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: last }, key, new Uint8Array(0)));
      var plain = new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv: iv2 }, key, concat(c, padBlk)));
      out.set(plain, off);
      if (onProgress && seg % 400 === 0) onProgress(1 + off / body.length);
    }
    return out.slice(0, total);
  }

  return { decryptOffice: decryptOffice, isZip: isZip };
});
