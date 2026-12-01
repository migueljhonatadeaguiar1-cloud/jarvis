# Diagnóstico da ponte PC <-> ESP32. Rode: .\Check-JARVIS-Node.ps1
$project = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $project
function Ok($m){ Write-Host "[OK]   $m" -ForegroundColor Green }
function Bad($m){ Write-Host "[FALHA] $m" -ForegroundColor Red }
$env1 = Get-Content .env -ErrorAction SilentlyContinue
$url = ($env1 | Where-Object { $_ -match '^\s*JARVIS_NODE_WS_URL\s*=' }) -replace '^[^=]+=\s*',''
$tok = ($env1 | Where-Object { $_ -match '^\s*JARVIS_NODE_TOKEN\s*=' }) -replace '^[^=]+=\s*',''
if ($url) { Ok "JARVIS_NODE_WS_URL = $url" } else { Bad 'JARVIS_NODE_WS_URL ausente no .env' }
if ($tok.Length -ge 32) { Ok "JARVIS_NODE_TOKEN com $($tok.Length) caracteres" } else { Bad 'JARVIS_NODE_TOKEN ausente ou curto' }
if (Test-Path node_modules\ws) { Ok 'dependência ws instalada' } else { Bad 'rode: npm install' }
$core = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' }
if ($core) { Ok "JARVIS CORE rodando (PID $($core.ProcessId))" } else { Bad 'JARVIS CORE NÃO está rodando. Rode .\Install-JARVIS-Autostart.ps1 (ou .\Start-JARVIS.ps1 para testar)' }
if ($url -match '^ws://([^:/]+):?(\d*)') {
  $h = $Matches[1]; $port = if ($Matches[2]) { [int]$Matches[2] } else { 81 }
  if (Test-Connection $h -Count 1 -Quiet) { Ok "ping em $h" } else { Bad "sem ping em $h (ESP32 desligada, outro IP ou outra rede?)" }
  $t = Test-NetConnection $h -Port $port -WarningAction SilentlyContinue
  if ($t.TcpTestSucceeded) { Ok "porta $port da ESP32 aberta" } else { Bad "porta $port da ESP32 inacessível" }
}
$log = Join-Path $env:LOCALAPPDATA 'JARVIS\logs\core.log'
if (Test-Path $log) { Write-Host "`n--- últimas linhas de $log ---"; Get-Content $log -Tail 15 } else { Write-Host "`n(sem log em $log: o autostart nunca rodou)" }
