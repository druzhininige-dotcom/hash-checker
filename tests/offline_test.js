// Проверка офлайн-режима (service worker): по локальному http серверу страница
// ставится в кэш, сервер гасится, страница перезагружается и должна работать.
// Запуск: node tests/offline_test.js
const { killByProfile } = require('./cleanup');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ROOT = path.resolve(__dirname, '..');
const PY = process.env.HERMES_PY || 'python';
const PORT = 9700 + Math.floor(Math.random() * 200);
const WPORT = 9800 + Math.floor(Math.random() * 200);
const PROF = path.join(os.tmpdir(), 'hashcheck-offline-' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const check = (c, m) => { if (!c) problems.push(m); };

(async () => {
  fs.writeFileSync(path.join(ROOT, 'sw.js'), fs.readFileSync(path.join(ROOT, 'sw.js')));  // файл должен существовать
  const srv = spawn(PY, ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  // 1. ждём, что сервер реально отвечает
  let up = false;
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/index.html');
      const ok = r.ok;
      await r.text();   // тело дочитываем: иначе undici в Node 24 падает на закрытии сокета
      if (ok) { up = true; break; }
    } catch (e) {}
  }
  if (!up) { console.log(JSON.stringify({ verdict: 'СЕРВЕР НЕ ПОДНЯЛСЯ', port: PORT })); spawnSync('taskkill', ['/F', '/T', '/PID', String(srv.pid)]); process.exit(2); }

  // 2. запускаем Chrome (одна повторная попытка: под нагрузкой он иногда не успевает открыть порт)
  let chrome = null, target = null;
  for (let attempt = 0; attempt < 2 && !target; attempt++) {
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=412,880',
      '--remote-debugging-port=' + WPORT, '--user-data-dir=' + PROF + '-' + attempt,
      'http://127.0.0.1:' + PORT + '/index.html'], { stdio: 'ignore' });
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      try { const l = await (await fetch('http://127.0.0.1:' + WPORT + '/json')).json(); target = l.find(t => t.type === 'page' && t.url.includes('127.0.0.1:' + PORT)); if (target) break; } catch (e) {}
    }
    if (!target) killByProfile(path.basename(PROF));
  }
  if (!target) { console.log(JSON.stringify({ verdict: 'Chrome не открыл отладочный порт', port: WPORT })); spawnSync('taskkill', ['/F', '/T', '/PID', String(srv.pid)]); process.exit(2); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const w = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } };
  await new Promise(r => ws.onopen = r);
  const send = (method, params) => new Promise(res => { const i = ++id; w.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (e, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', { expression: e, awaitPromise, returnByValue: true });
    return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? 'EXC' : undefined);
  };

  // service worker готов и кэш заполнен
  let sw = null;
  for (let i = 0; i < 40; i++) {
    sw = await evalJs(`(async()=>{ try { const r = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500))]); const k = await caches.keys(); const c = k.length ? await (await caches.open(k[0])).keys() : []; return JSON.stringify({scope: !!r.active, caches: k, files: c.map(x => x.url.split('/').pop())}); } catch(e) { return 'ERR:'+e.message; } })()`);
    if (sw && sv(sw)) break;
    await sleep(500);
  }
  function sv(s){ try { const j = JSON.parse(s); return j.files && j.files.length >= 3; } catch(e) { return false; } }
  const swObj = JSON.parse(sw);
  check(swObj.scope === true, 'service worker не активен');
  check(swObj.caches.includes('hashcheck-v1'), 'кэш hashcheck-v1 не найден: ' + JSON.stringify(swObj.caches));
  check(swObj.files.some(f => f === 'index.html') && swObj.files.some(f => f === 'hash.js'), 'в кэше нет index.html/hash.js: ' + JSON.stringify(swObj.files));

  // гасим сервер и перезагружаем страницу
  srv.kill();
  spawnSync('taskkill', ['/F', '/T', '/PID', String(srv.pid)]);
  await sleep(800);
  await send('Page.reload', { ignoreCache: false });
  await sleep(2500);
  const title = await evalJs('document.title');
  await evalJs("(()=>{const t=document.getElementById('txt'); if(!t) return 0; t.value='abc'; t.dispatchEvent(new Event('input')); return 1;})()", false);
  await sleep(900);
  const sha = await evalJs("(document.getElementById('val-sha256')||{}).textContent");
  check(String(title).indexOf('Хеш-чекер') >= 0, 'офлайн: страница не открылась, title=' + title);
  check(sha === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'офлайн: расчёт не работает, sha256=' + sha);

  console.log(JSON.stringify({ sw: swObj, офлайн_заголовок: title, офлайн_sha256_abc: sha, problems, verdict: problems.length ? 'ЕСТЬ ДЕФЕКТЫ' : 'ОК' }, null, 2));
  ws.close();
  killByProfile(path.basename(PROF));
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(3); });
