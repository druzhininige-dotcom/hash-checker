// Прогон ядра: считает хеши для набора входов и пишет JSON (сверяется с hashlib в verify_hashes.py)
const path = require('path');
const H = require(path.join(__dirname, '..', 'hash.js'));

const inputs = [
  '',
  'abc',
  'Привет, мир',
  'a'.repeat(55),
  'a'.repeat(56),
  'a'.repeat(64),
  'a'.repeat(1000),
  'The quick brown fox jumps over the lazy dog',
  '0123456789'.repeat(1000),
  'ё'.repeat(777)
];

(async () => {
  const out = [];
  for (const s of inputs) {
    const b = new TextEncoder().encode(s);
    const r = await H.all(b);
    out.push({
      input: s.length > 40 ? s.slice(0, 20) + '…(' + s.length + ')' : s,
      lenBytes: b.length,
      md5: r.md5, sha1: r.sha1, sha256: r.sha256,
      sha384: r.sha384, sha512: r.sha512, crc32: r.crc32
    });
  }
  // отдельная проверка на бинарных данных (0..255)
  const bin = new Uint8Array(256);
  for (let i = 0; i < 256; i++) bin[i] = i;
  const rb = await H.all(bin);
  out.push({ input: 'bytes 0..255', lenBytes: 256, md5: rb.md5, sha1: rb.sha1, sha256: rb.sha256, sha384: rb.sha384, sha512: rb.sha512, crc32: rb.crc32 });
  console.log(JSON.stringify(out));
})().catch(e => { console.error('FAIL', e); process.exit(1); });
