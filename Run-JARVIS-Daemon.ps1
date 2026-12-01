# Mantém o JARVIS CORE rodando 24h: reinicia sozinho se o Node cair. Não abre navegador.
$ErrorActionPreference = 'Continue'
$project = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $project
$logDir = Join-Path $env:LOCALAPPDATA 'JARVIS\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'core.log'
if ((Test-Path $log) -and ((Get-Item $log).Length -gt 5MB)) { Move-Item $log "$log.old" -Force }
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
while ($true) {
  "[$(Get-Date -Format s)] iniciando JARVIS CORE" | Add-Content $log
  & $node 'server.js' *>> $log
  "[$(Get-Date -Format s)] CORE encerrou (código $LASTEXITCODE); reiniciando em 5s" | Add-Content $log
  Start-Sleep -Seconds 5
}
