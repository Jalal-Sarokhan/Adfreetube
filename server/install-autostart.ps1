# Richtet den AdFreeTube-Server so ein, dass er bei jeder Windows-Anmeldung startet.
# Einmal ausführen:  powershell -ExecutionPolicy Bypass -File install-autostart.ps1

$script = Join-Path $PSScriptRoot 'start-server.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'AdFreeTube Server' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

# Der PC darf am Netzteil nicht schlafen, sonst ist der Server weg (Bildschirm darf aus).
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Start-ScheduledTask -TaskName 'AdFreeTube Server'
Write-Host 'AdFreeTube Server: Autostart eingerichtet und gestartet.'
