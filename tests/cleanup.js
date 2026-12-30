// Закрывает только свои headless-экземпляры Chrome: ищет процессы, у которых в командной
// строке есть метка профиля (hashcheck-...). Чужой Chrome пользователя не трогает.
// taskkill по PID недостаточно: дочерние процессы остаются жить и копятся сотнями.
const { execFileSync } = require('child_process');

function killByProfile(marker) {
  try {
    execFileSync('powershell', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*" + marker + "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"],
      { stdio: 'ignore', timeout: 60000 });
  } catch (e) { /* процесс уже умер — это нормально */ }
}

module.exports = { killByProfile };
