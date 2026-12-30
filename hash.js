/* Ядро хешей: MD5, SHA-1, SHA-256, CRC32 — чистый JS; SHA-384/512 — WebCrypto.
   Работает и в браузере (window.HashTool), и в Node (require) для тестов. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HashTool = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (typeof input === 'string') return new TextEncoder().encode(input);
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    throw new TypeError('toBytes: неподдерживаемый тип');
  }

  function hex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }

  /* ---------- CRC32 ---------- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    bytes = toBytes(bytes);
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function crc32Hex(bytes) {
    var h = crc32(bytes).toString(16);
    while (h.length < 8) h = '0' + h;
    return h;
  }

  /* ---------- MD5 ---------- */
  var MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  var MD5_K = (function () {
    var k = new Uint32Array(64);
    for (var i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    return k;
  })();

  function md5(bytes) {
    bytes = toBytes(bytes);
    var len = bytes.length;
    var padLen = (((len + 8) >> 6) + 1) << 6;
    var buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[len] = 0x80;
    var bitsLo = (len << 3) >>> 0;
    var bitsHi = Math.floor(len / 536870912) >>> 0;
    var dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, bitsLo, true);
    dv.setUint32(padLen - 4, bitsHi, true);

    var a0 = 0x67452301, b0 = 0xEFCDAB89, c0 = 0x98BADCFE, d0 = 0x10325476;
    var M = new Uint32Array(16);
    for (var off = 0; off < padLen; off += 64) {
      for (var j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
      var A = a0, B = b0, C = c0, D = d0;
      for (var i = 0; i < 64; i++) {
        var F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        B = (B + ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i])))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    var out = new Uint8Array(16);
    var odv = new DataView(out.buffer);
    odv.setUint32(0, a0, true); odv.setUint32(4, b0, true);
    odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
    return out;
  }

  /* ---------- SHA-1 ---------- */
  function sha1(bytes) {
    bytes = toBytes(bytes);
    var len = bytes.length;
    var padLen = (((len + 8) >> 6) + 1) << 6;
    var buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[len] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 4, (len << 3) >>> 0, false);
    dv.setUint32(padLen - 8, Math.floor(len / 536870912) >>> 0, false);

    var h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    var w = new Uint32Array(80);
    for (var off = 0; off < padLen; off += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 80; i++) {
        var x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
        w[i] = ((x << 1) | (x >>> 31)) >>> 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4;
      for (i = 0; i < 80; i++) {
        var f, k;
        if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
        else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
        else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; k = 0xCA62C1D6; }
        var t = ((((a << 5) | (a >>> 27)) >>> 0) + (f >>> 0) + e + k + w[i]) >>> 0;
        e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    var out = new Uint8Array(20);
    var odv = new DataView(out.buffer);
    odv.setUint32(0, h0, false); odv.setUint32(4, h1, false); odv.setUint32(8, h2, false);
    odv.setUint32(12, h3, false); odv.setUint32(16, h4, false);
    return out;
  }

  /* ---------- SHA-256 ---------- */
  var K256 = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

  function sha256(bytes) {
    bytes = toBytes(bytes);
    var len = bytes.length;
    var padLen = (((len + 8) >> 6) + 1) << 6;
    var buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[len] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 4, (len << 3) >>> 0, false);
    dv.setUint32(padLen - 8, Math.floor(len / 536870912) >>> 0, false);

    var H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var w = new Uint32Array(64);
    for (var off = 0; off < padLen; off += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 64; i++) {
        var s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        var s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + (s0 >>> 0) + w[i - 7] + (s1 >>> 0)) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        var S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    var odv = new DataView(out.buffer);
    for (var k = 0; k < 8; k++) odv.setUint32(k * 4, H[k], false);
    return out;
  }

  /* ---------- SHA-384 / SHA-512 через WebCrypto ---------- */
  function hasSubtle() {
    return typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function';
  }

  async function subtle(algo, bytes) {
    if (!hasSubtle()) throw new Error('WebCrypto недоступен: откройте страницу по https или в приложении');
    var b = toBytes(bytes);
    var copy = new Uint8Array(b.length);
    copy.set(b);
    return new Uint8Array(await crypto.subtle.digest(algo, copy));
  }

  async function sha384(bytes) { return subtle('SHA-384', bytes); }
  async function sha512(bytes) { return subtle('SHA-512', bytes); }
  async function sha384Hex(bytes) { return hex(await sha384(bytes)); }
  async function sha512Hex(bytes) { return hex(await sha512(bytes)); }

  // Все хеши разом: возвращает {md5, sha1, sha256, sha384, sha512, crc32}
  async function all(bytes) {
    bytes = toBytes(bytes);
    var res = {
      md5: hex(md5(bytes)),
      sha1: hex(sha1(bytes)),
      sha256: hex(sha256(bytes)),
      crc32: crc32Hex(bytes),
      sha384: '',
      sha512: ''
    };
    try {
      res.sha384 = await sha384Hex(bytes);
      res.sha512 = await sha512Hex(bytes);
    } catch (e) {
      res.error = String(e && e.message || e);
    }
    return res;
  }

  /* ---------- Потоковый расчёт: файл читается кусками, память не растёт ----------
     Нужен для больших файлов: на 200 МБ разовый расчёт замораживает вкладку на десятки
     секунд. Здесь считаются MD5, SHA-1, SHA-256 и CRC32 (17 МБ/с в Node). SHA-384/512
     остаются за WebCrypto: он в 50 раз быстрее BigInt-варианта, но требует весь буфер. */

  function makeMd5() {
    var H = new Uint32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476]);
    var M = new Uint32Array(16), tail = new Uint8Array(64), tailLen = 0, total = 0;
    function proc(dv, off) {
      for (var j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
      var A = H[0], B = H[1], C = H[2], D = H[3];
      for (var i = 0; i < 64; i++) {
        var F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        B = (B + ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i])))) >>> 0;
      }
      H[0] = (H[0] + A) >>> 0; H[1] = (H[1] + B) >>> 0;
      H[2] = (H[2] + C) >>> 0; H[3] = (H[3] + D) >>> 0;
    }
    return {
      update: function (chunk) {
        var i = 0, n = chunk.length;
        total += n;
        if (tailLen) {
          var take = Math.min(64 - tailLen, n);
          tail.set(chunk.subarray(0, take), tailLen);
          tailLen += take; i = take;
          if (tailLen === 64) { proc(new DataView(tail.buffer), 0); tailLen = 0; }
        }
        var dv = new DataView(chunk.buffer, chunk.byteOffset, n);
        for (; i + 64 <= n; i += 64) proc(dv, i);
        if (i < n) { tail.set(chunk.subarray(i), 0); tailLen = n - i; }
      },
      finish: function () {
        var pad = new Uint8Array(64);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        var pdv = new DataView(pad.buffer);
        if (tailLen >= 56) { proc(pdv, 0); pad = new Uint8Array(64); pdv = new DataView(pad.buffer); }
        pdv.setUint32(56, (total << 3) >>> 0, true);
        pdv.setUint32(60, Math.floor(total / 536870912) >>> 0, true);
        proc(pdv, 0);
        var out = new Uint8Array(16), odv = new DataView(out.buffer);
        for (var k = 0; k < 4; k++) odv.setUint32(k * 4, H[k], true);
        return out;
      }
    };
  }

  function makeSha1() {
    var H = new Uint32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0]);
    var w = new Uint32Array(80), tail = new Uint8Array(64), tailLen = 0, total = 0;
    function proc(dv, off) {
      var i;
      for (i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 80; i++) {
        var x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
        w[i] = ((x << 1) | (x >>> 31)) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4];
      for (i = 0; i < 80; i++) {
        var f, k;
        if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
        else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
        else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; k = 0xCA62C1D6; }
        var t = ((((a << 5) | (a >>> 27)) >>> 0) + (f >>> 0) + e + k + w[i]) >>> 0;
        e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0; H[4] = (H[4] + e) >>> 0;
    }
    return {
      update: function (chunk) {
        var i = 0, n = chunk.length;
        total += n;
        if (tailLen) {
          var take = Math.min(64 - tailLen, n);
          tail.set(chunk.subarray(0, take), tailLen);
          tailLen += take; i = take;
          if (tailLen === 64) { proc(new DataView(tail.buffer), 0); tailLen = 0; }
        }
        var dv = new DataView(chunk.buffer, chunk.byteOffset, n);
        for (; i + 64 <= n; i += 64) proc(dv, i);
        if (i < n) { tail.set(chunk.subarray(i), 0); tailLen = n - i; }
      },
      finish: function () {
        var pad = new Uint8Array(64);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        var pdv = new DataView(pad.buffer);
        if (tailLen >= 56) { proc(pdv, 0); pad = new Uint8Array(64); pdv = new DataView(pad.buffer); }
        pdv.setUint32(56, Math.floor(total / 536870912) >>> 0, false);
        pdv.setUint32(60, (total << 3) >>> 0, false);
        proc(pdv, 0);
        var out = new Uint8Array(20), odv = new DataView(out.buffer);
        for (var k = 0; k < 5; k++) odv.setUint32(k * 4, H[k], false);
        return out;
      }
    };
  }

  function makeSha256() {
    var H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    var w = new Uint32Array(64), tail = new Uint8Array(64), tailLen = 0, total = 0;
    function proc(dv, off) {
      var i;
      for (i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 64; i++) {
        var s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        var s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + (s0 >>> 0) + w[i - 7] + (s1 >>> 0)) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        var S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return {
      update: function (chunk) {
        var i = 0, n = chunk.length;
        total += n;
        if (tailLen) {
          var take = Math.min(64 - tailLen, n);
          tail.set(chunk.subarray(0, take), tailLen);
          tailLen += take; i = take;
          if (tailLen === 64) { proc(new DataView(tail.buffer), 0); tailLen = 0; }
        }
        var dv = new DataView(chunk.buffer, chunk.byteOffset, n);
        for (; i + 64 <= n; i += 64) proc(dv, i);
        if (i < n) { tail.set(chunk.subarray(i), 0); tailLen = n - i; }
      },
      finish: function () {
        var pad = new Uint8Array(64);
        pad.set(tail.subarray(0, tailLen));
        pad[tailLen] = 0x80;
        var pdv = new DataView(pad.buffer);
        if (tailLen >= 56) { proc(pdv, 0); pad = new Uint8Array(64); pdv = new DataView(pad.buffer); }
        pdv.setUint32(56, Math.floor(total / 536870912) >>> 0, false);
        pdv.setUint32(60, (total << 3) >>> 0, false);
        proc(pdv, 0);
        var out = new Uint8Array(32), odv = new DataView(out.buffer);
        for (var k = 0; k < 8; k++) odv.setUint32(k * 4, H[k], false);
        return out;
      }
    };
  }

  // Потоковый расчёт MD5, SHA-1, SHA-256 и CRC32: update(кусок), затем digest().
  function makeStream() {
    var m5 = makeMd5(), s1 = makeSha1(), s256 = makeSha256();
    var crc = 0xFFFFFFFF;
    return {
      update: function (chunk) {
        chunk = toBytes(chunk);
        m5.update(chunk); s1.update(chunk); s256.update(chunk);
        for (var i = 0; i < chunk.length; i++) crc = CRC_TABLE[(crc ^ chunk[i]) & 0xFF] ^ (crc >>> 8);
      },
      digest: function () {
        var c32 = (crc ^ 0xFFFFFFFF) >>> 0, ch = c32.toString(16);
        while (ch.length < 8) ch = '0' + ch;
        return {
          md5: hex(m5.finish()), sha1: hex(s1.finish()), sha256: hex(s256.finish()), crc32: ch
        };
      }
    };
  }

  return {
    stream: makeStream, hasSubtle: hasSubtle,
    md5: md5, md5Hex: function (b) { return hex(md5(b)); },
    sha1: sha1, sha1Hex: function (b) { return hex(sha1(b)); },
    sha256: sha256, sha256Hex: function (b) { return hex(sha256(b)); },
    sha384Hex: sha384Hex, sha512Hex: sha512Hex,
    crc32: crc32, crc32Hex: crc32Hex,
    all: all, hex: hex, toBytes: toBytes
  };
});
