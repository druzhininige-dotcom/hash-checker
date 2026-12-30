// Расширенная проверка приложения в настоящем Chrome (headless, CDP).
// Сценарии как у пользователя: текст, юникод, быстрый ввод, файл с диска, сверка строкой
// «хеш  имя_файла», сверка неверного, сверка без расчёта, очистка, копирование, 1 МБ текста.
// Запуск: node tests/ui_test_full.js [путь к html]
const { killByProfile } = require('./cleanup');
const { spawn, spawnSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TARGET = process.argv[2] || path.resolve(__dirname, '..', 'index.html');
const PAGE = 'file:///' + encodeURI(path.resolve(TARGET).replace(/\\/g, '/'));
const PORT = 9500 + Math.floor(Math.random() * 400);
const PROF = path.join(os.tmpdir(), 'hashcheck-full-' + Date.now());
const SHOT = path.join(__dirname, 'ui_full_screenshot.png');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const notes = [];
const check = (cond, msg) => { if (!cond) problems.push(msg); };

// CRC32 в Node для эталона
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8); return ((c ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0'); };
const hashes = (buf) => ({
  md5: crypto.createHash('md5').update(buf).digest('hex'), sha1: crypto.createHash('sha1').update(buf).digest('hex'),
  sha256: crypto.createHash('sha256').update(buf).digest('hex'), sha384: crypto.createHash('sha384').update(buf).digest('hex'),
  sha512: crypto.createHash('sha512').update(buf).digest('hex'), crc32: crc32(buf)
});

(async () => {
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--window-size=412,880',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROF, PAGE], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
      target = list.find(t => t.type === 'page' && t.url.startsWith('file:'));
      if (target) break;
    } catch (e) {}
  }
  if (!target) { console.log('НЕ СТАРТОВАЛ Chrome'); killByProfile(path.basename(PROF)); process.exit(2); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const waiters = new Map(); const exceptions = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
  };
  await new Promise(r => ws.onopen = r);
  const send = (method, params) => new Promise(res => { const i = ++id; waiters.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result.result.value;
  };
  const setText = async (s) => evalJs(`(()=>{const t=document.getElementById('txt');t.value=${JSON.stringify(s)};t.dispatchEvent(new Event('input'));return 1;})()`);
  const setCmp = async (s) => evalJs(`(()=>{const c=document.getElementById('cmp');c.value=${JSON.stringify(s)};c.dispatchEvent(new Event('input'));return 1;})()`);
  const readAll = async () => evalJs(`(()=>{const o={};['md5','sha1','sha256','sha384','sha512','crc32'].forEach(k=>o[k]=document.getElementById('val-'+k).textContent);o.status=document.getElementById('status').textContent;o.cmp=document.getElementById('cmpres').textContent;o.cmpCls=document.getElementById('cmpres').className;return o;})()`);

  await send('Runtime.enable');
  // ждём, пока страница реально загрузится (Chrome под нагрузкой стартует медленно)
  let readyOk = false;
  for (let i = 0; i < 80; i++) {
    const r = await evalJs("document.readyState === 'complete' && !!document.getElementById('status') && !!document.getElementById('file')");
    if (r === true) { readyOk = true; break; }
    await sleep(250);
  }
  if (!readyOk) { console.log(JSON.stringify({ verdict: 'СТРАНИЦА НЕ ЗАГРУЗИЛАСЬ' })); killByProfile(path.basename(PROF)); process.exit(4); }


  // 1. Старт
  let s = await readAll();
  for (const k of ['md5', 'sha1', 'sha256', 'sha384', 'sha512', 'crc32']) check(s[k] === '—', `старт ${k}: ${s[k]}`);
  check(s.status === '', 'старт: статус не пуст: ' + s.status);
  check((await evalJs('document.title')).indexOf('Хеш-чекер') >= 0, 'заголовок');

  // 2. Текст abc — все шесть против Node crypto
  await setText('abc'); await sleep(700);
  s = await readAll();
  const wantAbc = hashes(Buffer.from('abc', 'utf8'));
  for (const k in wantAbc) check(s[k] === wantAbc[k], `abc ${k}: ${s[k]} != ${wantAbc[k]}`);
  check(/3 байта/.test(s.status), 'статус abc: ' + s.status);

  // 3. Сверка строкой «хеш  имя_файла» (как выдают md5sum / Total Commander)
  await setCmp(wantAbc.sha256 + '  abc.txt');
  s = await readAll();
  check(/Совпадает: SHA-256/.test(s.cmp) && s.cmpCls === 'ok', 'сверка строкой с именем файла: ' + s.cmp);
  const hit = await evalJs("document.getElementById('item-sha256').className");
  check(/hit/.test(hit), 'подсветка при сверке строкой: ' + hit);

  // 4. Юникод
  await setText('Привет, мир'); await sleep(700);
  s = await readAll();
  const wantRu = hashes(Buffer.from('Привет, мир', 'utf8'));
  for (const k in wantRu) check(s[k] === wantRu[k], `юникод ${k}: ${s[k]} != ${wantRu[k]}`);
  check(/20 байт/.test(s.status), 'статус юникода: ' + s.status);

  // 5. Быстрый ввод: «a», затем сразу «abc» — результат должен быть для abc
  await evalJs("(()=>{const t=document.getElementById('txt');t.value='a';t.dispatchEvent(new Event('input'));t.value='abc';t.dispatchEvent(new Event('input'));return 1;})()");
  await sleep(900);
  s = await readAll();
  check(s.sha256 === wantAbc.sha256, 'быстрый ввод: ожидался abc, получено ' + s.sha256);

  // 6. Неверная сверка (32 знака → MD5)
  await setCmp('0'.repeat(32));
  s = await readAll();
  check(/Не совпадает: MD5/.test(s.cmp) && s.cmpCls === 'bad', 'неверная сверка: ' + s.cmp);
  // неверная сверка неверной длины
  await setCmp('ab12');
  s = await readAll();
  check(s.cmp === '', 'слишком короткий ввод не должен считаться хешем: ' + s.cmp);

  // 7. Сверка, когда ещё ничего не посчитано
  await evalJs("document.getElementById('btn-clear').click()"); await sleep(300);
  s = await readAll();
  check(s.md5 === '—', 'очистка: ' + s.md5);
  await setCmp(wantAbc.sha256);
  s = await readAll();
  check(/Сначала введите/.test(s.cmp) && s.cmpCls === '', 'сверка без расчёта: ' + s.cmp + '/' + s.cmpCls);

  // 8. Сверка SHA-384 (96 знаков)
  await setText('abc'); await sleep(700);
  await setCmp(wantAbc.sha384.toUpperCase());
  s = await readAll();
  check(/Совпадает: SHA-384/.test(s.cmp), 'сверка SHA-384: ' + s.cmp);

  // 9. Копирование
  await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await evalJs("document.querySelector('button.copy[data-k=\"md5\"]').click()");
  await sleep(400);
  const copied = await evalJs("navigator.clipboard.readText().then(t=>t).catch(e=>'ERR:'+e.message)");
  check(copied === wantAbc.md5, 'копирование: в буфере ' + String(copied).slice(0, 50));
  const btnTxt = await evalJs("document.querySelector('button.copy[data-k=\"md5\"]').textContent");
  notes.push('кнопка копирования после нажатия: ' + btnTxt);

  // 10. Файл с диска (2 МБ случайных байт) через настоящий input[type=file]
  const tmpFile = path.join(os.tmpdir(), 'hashcheck-sample-' + Date.now() + '.bin');
  const buf = crypto.randomBytes(2 * 1024 * 1024);
  fs.writeFileSync(tmpFile, buf);
  const wantFile = hashes(buf);
  await evalJs("document.querySelector('.tabs button[data-tab=\"file\"]').click()");
  const doc = await send('DOM.getDocument', { depth: 1 });
  const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
  await send('DOM.setFileInputFiles', { files: [tmpFile], nodeId: q.result.nodeId });
  await sleep(2500);
  s = await readAll();
  for (const k in wantFile) check(s[k] === wantFile[k], `файл ${k}: ${s[k]} != ${wantFile[k]}`);
  const info = await evalJs("document.getElementById('fileinfo').textContent");
  check(info.indexOf(path.basename(tmpFile)) >= 0 && /2[.,]00 МБ/.test(info), 'fileinfo: ' + info);
  check(/2097152 байт/.test(s.status), 'статус файла: ' + s.status);
  // сверка файла строкой с именем
  await setCmp(wantFile.md5.toUpperCase() + '  ' + path.basename(tmpFile));
  s = await readAll();
  check(/Совпадает: MD5/.test(s.cmp), 'сверка файла: ' + s.cmp);
  fs.unlinkSync(tmpFile);

  // 11. Большой текст 1 МБ — скорость и правильность
  const big = 'a'.repeat(1024 * 1024);
  const wantBig = hashes(Buffer.from(big, 'utf8'));
  await evalJs("document.querySelector('.tabs button[data-tab=\"text\"]').click()");
  const t0 = Date.now();
  await setText(big);
  let got = null;
  for (let i = 0; i < 60; i++) { await sleep(250); got = await readAll(); if (got.sha256 === wantBig.sha256) break; }
  const dtMs = Date.now() - t0;
  check(got.sha256 === wantBig.sha256, '1 МБ sha256: ' + got.sha256);
  check(got.md5 === wantBig.md5 && got.crc32 === wantBig.crc32, '1 МБ md5/crc32');
  check(/1048576 байт/.test(got.status), 'статус 1 МБ: ' + got.status);
  notes.push('1 МБ текста посчитан за ' + dtMs + ' мс');

  // 12. Скриншот финального состояния (текст abc, верная сверка)
  await setText('abc'); await sleep(700);
  await setCmp(wantAbc.sha256);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  if (shot.result && shot.result.data) fs.writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));

  check(exceptions.length === 0, 'исключения в консоли: ' + exceptions.join(' | '));

  console.log(JSON.stringify({ target: TARGET, notes, problems, exceptions, verdict: problems.length ? 'ЕСТЬ ДЕФЕКТЫ' : 'ОК', shot: SHOT }, null, 2));
  ws.close();
  killByProfile(path.basename(PROF));
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(3); });
