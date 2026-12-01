# Remove o inicio automatico do JARVIS CORE e encerra o processo em segundo plano.
$ErrorActionPreference = 'SilentlyContinue'
Stop-ScheduledTask -TaskName 'JARVIS CORE'
Unregister-ScheduledTask -TaskName 'JARVIS CORE' -Confirm:$false
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'Run-JARVIS-Core' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Host 'JARVIS CORE removido do inicio automatico.'
