# Executa o JARVIS CORE em segundo plano, sem abrir navegador nem janela, e o reinicia se cair.
# Normalmente voce nao chama este arquivo: o Install-JARVIS-Autostart.ps1 agenda ele para iniciar com o Windows.
$ErrorActionPreference = 'Continue'
$project = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $project
$logDir = Join-Path $project 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'core.log'
$err = Join-Path $logDir 'core.err.log'

function Write-Log($msg) { Add-Content -Path $log -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) }

if (-not (Test-Path '.env')) { if (Test-Path '.env.example') { Copy-Item '.env.example' '.env' } }
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { Write-Log 'Node.js 20+ nao encontrado. Instale o Node.js e reinicie.'; exit 1 }
$node = $nodeCmd.Source

# Evita duas copias ao mesmo tempo (mutex por usuario).
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\JARVIS_CORE_RUNNER', [ref]$createdNew)
if (-not $createdNew) { exit 0 }

Write-Log 'Supervisor do JARVIS CORE iniciado.'
while ($true) {
  foreach ($f in @($log, $err)) { if ((Test-Path $f) -and ((Get-Item $f).Length -gt 5MB)) { Move-Item $f ($f + '.old') -Force } }
  Write-Log 'Iniciando server.js'
  $p = Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $project -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDir 'core.out.log') -RedirectStandardError $err -PassThru -Wait
  Write-Log ("server.js encerrou (codigo {0}). Reiniciando em 5 s." -f $p.ExitCode)
  Start-Sleep -Seconds 5
}
