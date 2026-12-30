// Проверка потокового расчёта MD5/SHA-1/SHA-256/CRC32 (H.stream) против Node crypto-эталонов.
// Входные куски режутся разными размерами — так проверяются стыки блоков и хвосты.
// Запуск: node tests/test_stream.js   (код 0 — все значения совпали)
const crypto = require('crypto');
const H = require('../hash.js');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8); return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0'); };
const ref = (buf) => ({
  md5: crypto.createHash('md5').update(buf).digest('hex'),
  sha1: crypto.createHash('sha1').update(buf).digest('hex'),
  sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  sha384: crypto.createHash('sha384').update(buf).digest('hex'),
  sha512: crypto.createHash('sha512').update(buf).digest('hex'),
  crc32: crc32(buf)
});

const t0 = Date.now();
const sizes = [0, 1, 2, 3, 54, 55, 56, 57, 63, 64, 65, 110, 111, 112, 113, 127, 128, 129, 255, 256, 1000, 4096, 65537];
const chunkPlans = [[1], [7], [13], [63], [64], [65], [127], [128], [129], [1000], [0, 1, 0, 5, 64, 0, 300]];
let ok = 0, bad = [];
for (const n of sizes) {
  const buf = crypto.randomBytes(n);
  const want = ref(buf);
  for (const plan of chunkPlans) {
    const s = H.stream();
    let off = 0, pi = 0;
    while (off < n) {
      const step = plan[pi++ % plan.length] || 1;
      s.update(buf.subarray(off, Math.min(n, off + step)));
      off += step;
    }
    const got = s.digest();
    for (const k of ['md5', 'sha1', 'sha256', 'crc32']) {
      if (got[k] !== want[k]) bad.push(`len=${n} plan=${plan} ${k}: ${got[k]} != ${want[k]}`);
      else ok++;
    }
  }
}
// произвольная нарезка на 3 МБ
const big = crypto.randomBytes(3 * 1024 * 1024);
const wantBig = ref(big);
const s = H.stream();
let off = 0;
while (off < big.length) { const step = 1 + Math.floor(Math.random() * 300000); s.update(big.subarray(off, Math.min(big.length, off + step))); off += step; }
const gotBig = s.digest();
for (const k of ['md5', 'sha1', 'sha256', 'crc32']) {
  if (gotBig[k] !== wantBig[k]) bad.push(`3МБ ${k}: ${gotBig[k]} != ${wantBig[k]}`); else ok++;
}
// совпадение потокового и разового расчёта (H.all) на 1 МБ
(async () => {
  const one = new Uint8Array(crypto.randomBytes(1024 * 1024));
  const a = await H.all(one);
  const st = H.stream(); st.update(one); const b = st.digest();
  for (const k of ['md5', 'sha1', 'sha256', 'crc32']) {
    if (a[k] !== b[k]) bad.push(`all vs stream ${k}`); else ok++;
  }
  console.log(JSON.stringify({ совпало: ok, ошибок: bad.length, мс_загрузки_ядра: Date.now() - t0, первые_ошибки: bad.slice(0, 5) }));
  process.exit(bad.length ? 1 : 0);
})();
