# Rode UMA vez. Depois disso o JARVIS CORE sobe sozinho quando você entra no Windows, oculto, 24h.
#   .\Install-JARVIS-Autostart.ps1              instala
#   .\Install-JARVIS-Autostart.ps1 -Remove      remove
#   .\Install-JARVIS-Autostart.ps1 -KeepAwake   também impede o PC de suspender na tomada
param([switch]$Remove, [switch]$KeepAwake)
$ErrorActionPreference = 'Stop'
$name = 'JARVIS CORE'
$project = Split-Path -Parent $MyInvocation.MyCommand.Path
if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'Run-JARVIS-Daemon' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Write-Host 'Autostart removido.'; exit 0
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 20+ não encontrado.' }
if (-not (Test-Path (Join-Path $project '.env'))) { Copy-Item (Join-Path $project '.env.example') (Join-Path $project '.env') }
if (-not (Test-Path (Join-Path $project 'node_modules\ws'))) { Push-Location $project; npm install --omit=dev; Pop-Location }
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$project\Launch-JARVIS-Hidden.vbs`"" -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
if ($KeepAwake) { powercfg /change standby-timeout-ac 0; powercfg /change hibernate-timeout-ac 0; Write-Host 'Suspensão desativada na tomada.' }
Start-ScheduledTask -TaskName $name
Write-Host "JARVIS CORE instalado e iniciado em segundo plano. Log: $env:LOCALAPPDATA\JARVIS\logs\core.log"
