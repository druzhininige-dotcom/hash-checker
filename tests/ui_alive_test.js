// Проверка, что экран не замирает: во время расчёта файла 60 МБ страница отвечает
// на запросы и показывает процент. Запуск: node tests/ui_alive_test.js [html] [МБ]
const { killByProfile } = require('./cleanup');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const TARGET = process.argv[2] || path.resolve(__dirname, '..', 'index.html');
const SIZE_MB = Number(process.argv[3] || 60);
const PAGE = 'file:///' + encodeURI(path.resolve(TARGET).replace(/\\/g, '/'));
const PORT = 9600 + Math.floor(Math.random() * 300);
const PROF = path.join(os.tmpdir(), 'hashcheck-alive-' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const tmpFile = path.join(os.tmpdir(), 'hashcheck-alive-' + Date.now() + '.bin');
  fs.writeFileSync(tmpFile, crypto.randomBytes(SIZE_MB * 1024 * 1024));

  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=412,880',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROF, PAGE], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json(); target = l.find(t => t.type === 'page' && t.url.startsWith('file:')); if (target) break; } catch (e) {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const w = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (method, params) => new Promise(res => { const i = ++id; w.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async e => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result.result.value;

  // ждём, пока страница реально загрузится (Chrome под нагрузкой стартует медленно)
  let readyOk = false;
  for (let i = 0; i < 80; i++) {
    const r = await evalJs("document.readyState === 'complete' && !!document.getElementById('status') && !!document.getElementById('file')");
    if (r === true) { readyOk = true; break; }
    await sleep(250);
  }
  if (!readyOk) { console.log(JSON.stringify({ verdict: 'СТРАНИЦА НЕ ЗАГРУЗИЛАСЬ' })); killByProfile(path.basename(PROF)); process.exit(4); }
  await evalJs("document.querySelector('.tabs button[data-tab=\"file\"]').click()");
  const doc = await send('DOM.getDocument', { depth: 1 });
  const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
  await send('DOM.setFileInputFiles', { files: [tmpFile], nodeId: q.result.nodeId });

  const progress = new Set();
  let maxLag = 0, probes = 0, t0 = Date.now(), lastSt = '';
  for (let i = 0; i < 600; i++) {
    const p0 = Date.now();
    const st = await evalJs("document.getElementById('status').textContent + '|' + document.getElementById('val-sha256').textContent.slice(0,8)");
    const lag = Date.now() - p0;
    if (lag > maxLag) maxLag = lag;
    probes++; lastSt = st;
    const status = String(st).split('|')[0];
    if (/%/.test(status)) progress.add(status);
    if (String(st).split('|')[1] !== '—') break;
    await sleep(60);
  }
  const ms = Date.now() - t0;
  const done = String(lastSt).split('|')[1] !== '—' && String(lastSt).split('|')[1] !== 'undefined';
  const ok = done && maxLag < 400 && progress.size > 0;
  console.log(JSON.stringify({ size_mb: SIZE_MB, ms, видны_проценты: progress.size, пример: [...progress].slice(0, 3),
    макс_задержка_ответа_мс: maxLag, запросов: probes, расчёт_дошёл: done, verdict: ok ? 'ОК' : 'ДЕФЕКТ' }));
  fs.unlinkSync(tmpFile);
  ws.close(); killByProfile(path.basename(PROF));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(3); });
