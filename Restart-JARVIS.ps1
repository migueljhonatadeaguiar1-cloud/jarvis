# Reinicia o JARVIS CORE para ele carregar arquivos novos. Rode depois de copiar uma atualização.
$name = 'JARVIS CORE'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
$daemon = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'Run-JARVIS-Daemon' }
if ($daemon) { Write-Host 'Daemon ativo: o CORE reinicia sozinho em ~5 segundos com o código novo.' }
elseif (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Start-ScheduledTask -TaskName $name; Write-Host 'Tarefa JARVIS CORE iniciada.' }
else { Write-Host 'Autostart não instalado. Rode .\Install-JARVIS-Autostart.ps1' }
