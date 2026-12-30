// Проверка интерфейса в настоящем Chrome (headless) по CDP: ввод текста, хеши, сверка, скриншот.
// Запуск: node tests/ui_test.js
const { killByProfile } = require('./cleanup');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///' + encodeURI(path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/'));
const PORT = 9400 + Math.floor(Math.random() * 400); // свой порт: не столкнуться с зависшим прошлым прогоном
const PROF = path.join(os.tmpdir(), 'hashcheck-chrome-prof-' + Date.now()); // свежий профиль: без кэша и восстановленных полей
const SHOT = path.join(__dirname, 'ui_screenshot.png');

const sleep = ms => new Promise(r => setTimeout(r, ms));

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
    } catch (e) { /* ещё стартует */ }
  }
  if (!target) { console.log('НЕ СТАРТОВАЛ Chrome'); killByProfile(path.basename(PROF)); process.exit(2); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const waiters = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
  };
  await new Promise(r => ws.onopen = r);
  const send = (method, params) => new Promise(res => { const i = ++id; waiters.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result.result.value;
  };

  await sleep(700);
  const problems = [];

  // 1. Заголовок и стартовое состояние
  const title = await evalJs('document.title');
  const start = await evalJs("document.getElementById('val-md5').textContent");
  if (title.indexOf('Хеш-чекер') < 0) problems.push('заголовок: ' + title);
  if (start !== '—') problems.push('старт: должно быть «—», а ' + start);

  // 2. Текст "abc"
  await evalJs("(()=>{const t=document.getElementById('txt');t.value='abc';t.dispatchEvent(new Event('input'));return 1;})()");
  await sleep(900);
  const h = await evalJs("(()=>{const o={};['md5','sha1','sha256','sha384','sha512','crc32'].forEach(k=>o[k]=document.getElementById('val-'+k).textContent);o.st=document.getElementById('status').textContent;return o;})()");
  const want = {
    md5: '900150983cd24fb0d6963f7d28e17f72',
    sha1: 'a9993e364706816aba3e25717850c26c9cd0d89d',
    sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    sha384: 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    sha512: 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    crc32: '352441c2'
  };
  for (const k in want) if (h[k] !== want[k]) problems.push(k + ': ' + h[k] + ' != ' + want[k]);
  if (!/3 байта/.test(h.st)) problems.push('статус: ' + h.st);

  // 3. Сверка верного хеша (верхний регистр)
  await evalJs("(()=>{const c=document.getElementById('cmp');c.value='BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD';c.dispatchEvent(new Event('input'));return 1;})()");
  const okTxt = await evalJs("document.getElementById('cmpres').textContent");
  const okCls = await evalJs("document.getElementById('cmpres').className");
  const hit = await evalJs("document.getElementById('item-sha256').className");
  if (!/Совпадает: SHA-256/.test(okTxt)) problems.push('сверка верная: ' + okTxt);
  if (okCls !== 'ok' || hit.indexOf('hit') < 0) problems.push('подсветка верной сверки: ' + okCls + '/' + hit);

  // 4. Сверка неверного хеша (32 знака → MD5)
  await evalJs("(()=>{const c=document.getElementById('cmp');c.value='00000000000000000000000000000000';c.dispatchEvent(new Event('input'));return 1;})()");
  const badTxt = await evalJs("document.getElementById('cmpres').textContent");
  if (!/Не совпадает: MD5/.test(badTxt)) problems.push('сверка неверная: ' + badTxt);

  // 5. Очистка
  await evalJs("document.getElementById('btn-clear').click()");
  await sleep(200);
  const cleared = await evalJs("document.getElementById('val-md5').textContent");
  if (cleared !== '—') problems.push('очистка: ' + cleared);

  // 6. Вкладка «Файл» — подсовываем файл через DataTransfer
  const fileRes = await evalJs(`(async()=>{
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([97,98,99])], 'abc.bin'));
    const inp = document.getElementById('file');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change'));
    await new Promise(r=>setTimeout(r,1200));
    return {info: document.getElementById('fileinfo').textContent,
            md5: document.getElementById('val-md5').textContent,
            st: document.getElementById('status').textContent};
  })()`);
  if (fileRes.md5 !== want.md5) problems.push('файл: ' + JSON.stringify(fileRes));
  if (!/abc\.bin/.test(fileRes.info)) problems.push('имя файла не показано: ' + fileRes.info);

  // 7. Вкладка «Файл» видна после переключения
  await evalJs("document.querySelector('.tabs button[data-tab=\"file\"]').click()");
  const tabs = await evalJs("({text: document.getElementById('tab-text').hidden, file: document.getElementById('tab-file').hidden})");
  if (tabs.file !== false || tabs.text !== true) problems.push('вкладки: ' + JSON.stringify(tabs));

  // 8. Приводим экран в чистое состояние для скриншота: вкладка «Текст», abc, верная сверка
  await evalJs("document.querySelector('.tabs button[data-tab=\"text\"]').click()");
  await evalJs("(()=>{const t=document.getElementById('txt');t.value='abc';t.dispatchEvent(new Event('input'));return 1;})()");
  await sleep(900);
  await evalJs("(()=>{const c=document.getElementById('cmp');c.value='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';c.dispatchEvent(new Event('input'));return 1;})()");

  // скриншот
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  if (shot.result && shot.result.data) fs.writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));

  console.log(JSON.stringify({
    title, hashAbc: h, file: fileRes, shot: SHOT,
    console_errors: null, problems, verdict: problems.length ? 'ЕСТЬ ДЕФЕКТЫ' : 'ОК'
  }, null, 2));
  ws.close();
  killByProfile(path.basename(PROF)); // Chrome плодит дочерние процессы — гасим дерево
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(3); });
