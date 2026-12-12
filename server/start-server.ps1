# AdFreeTube Heim-Server: startet Docker + Server, überwacht ihn und veröffentlicht
# die aktuelle Tunnel-Adresse in config.json (GitHub Pages), damit die App sie findet.
# Läuft dauerhaft im Hintergrund (Aufgabenplanung bei Anmeldung, siehe install-autostart.ps1).

$ErrorActionPreference = 'Continue'
# git darf im Hintergrund nie auf eine Anmeldung warten
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$ServerDir = $PSScriptRoot
$RepoDir = Split-Path $ServerDir -Parent
$ConfigFile = Join-Path $RepoDir 'config.json'
$LogFile = Join-Path $ServerDir 'server.log'
$DockerExe = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'

function Write-Log([string]$msg) {
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) { Remove-Item $LogFile -Force }
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg" | Add-Content -Path $LogFile -Encoding utf8
}

# Führt einen Befehl mit Zeitlimit aus (Docker Desktop kann hängen).
function Invoke-Timed([string]$exe, [string]$arguments, [int]$seconds = 60) {
    $out = [IO.Path]::GetTempFileName()
    $p = Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $ServerDir -NoNewWindow -PassThru `
        -RedirectStandardOutput $out -RedirectStandardError "$out.err"
    if (-not $p.WaitForExit($seconds * 1000)) {
        try { $p.Kill() } catch {}
        Write-Log "TIMEOUT: $exe $arguments"
        return $null
    }
    $text = (Get-Content $out -Raw -ErrorAction SilentlyContinue) + (Get-Content "$out.err" -Raw -ErrorAction SilentlyContinue)
    Remove-Item $out, "$out.err" -Force -ErrorAction SilentlyContinue
    if ($p.ExitCode -ne 0) { Write-Log "EXIT $($p.ExitCode): $exe $arguments :: $($text.Trim())" }
    return @{ Code = $p.ExitCode; Text = "$text" }
}

function Test-Docker { $r = Invoke-Timed 'docker' 'info' 20; return ($r -and $r.Code -eq 0) }

function Restart-DockerDesktop {
    Write-Log 'Docker Desktop wird neu gestartet'
    Get-Process 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.proxy', 'docker', 'docker-compose' -ErrorAction SilentlyContinue |
        Stop-Process -Force -ErrorAction SilentlyContinue
    wsl.exe --shutdown | Out-Null
    Start-Sleep 5
    Start-Process $DockerExe
}

function Wait-Docker {
    if (-not (Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue)) { Start-Process $DockerExe }
    for ($i = 0; $i -lt 60; $i++) {
        if (Test-Docker) { return $true }
        Start-Sleep 5
    }
    Restart-DockerDesktop
    for ($i = 0; $i -lt 60; $i++) {
        if (Test-Docker) { return $true }
        Start-Sleep 5
    }
    return $false
}

function Get-TunnelUrl {
    $r = Invoke-Timed 'docker' 'logs adfreetube-tunnel-1' 20
    if (-not $r) { return $null }
    $m = [regex]::Matches($r.Text, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($m.Count -eq 0) { return $null }
    return $m[$m.Count - 1].Value
}

function Test-Url([string]$url) {
    try {
        $res = Invoke-WebRequest -Uri "$url/health" -UseBasicParsing -TimeoutSec 15
        return ($res.StatusCode -eq 200)
    } catch { return $false }
}

function Get-PublishedUrl {
    try { return (Get-Content $ConfigFile -Raw | ConvertFrom-Json).server } catch { return '' }
}

function Publish-Url([string]$url) {
    $json = "{ `"server`": `"$url`", `"updated`": `"$(Get-Date -Format s)`" }`n"
    [IO.File]::WriteAllText($ConfigFile, $json, (New-Object Text.UTF8Encoding $false))
    Push-Location $RepoDir
    try {
        git pull --rebase --autostash -q 2>&1 | Out-Null
        git add config.json 2>&1 | Out-Null
        git commit -q -m "Server-Adresse aktualisiert" 2>&1 | Out-Null
        $out = git push -q 2>&1
        if ($LASTEXITCODE -eq 0) { Write-Log "Adresse veröffentlicht: $url" } else { Write-Log "git push fehlgeschlagen: $out" }
    } finally { Pop-Location }
}

# ------------------------------------------------------------------ Hauptablauf
Write-Log '=== Start ==='
if (-not (Wait-Docker)) { Write-Log 'Docker startet nicht – Abbruch'; exit 1 }
Invoke-Timed 'docker' 'compose up -d --build' 900 | Out-Null

$fails = 0
$dockerFails = 0
$lastDaily = (Get-Date).Date

while ($true) {
    if (-not (Test-Docker)) {
        $dockerFails++
        if ($dockerFails -ge 3) { Restart-DockerDesktop; Wait-Docker | Out-Null; Invoke-Timed 'docker' 'compose up -d' 300 | Out-Null; $dockerFails = 0 }
        Start-Sleep 30; continue
    }
    $dockerFails = 0

    $url = Get-TunnelUrl
    if ($url -and (Test-Url $url)) {
        $fails = 0
        if ($url -ne (Get-PublishedUrl)) { Publish-Url $url }
    } else {
        $fails++
        Write-Log "Server/Tunnel nicht erreichbar ($fails) $url"
        if ($fails -eq 3) { Invoke-Timed 'docker' 'compose up -d' 300 | Out-Null }
        if ($fails -ge 5) { Invoke-Timed 'docker' 'compose restart tunnel' 120 | Out-Null; $fails = 0 }
    }

    # Einmal täglich (ab 4 Uhr) Backend neu starten -> yt-dlp aktualisiert sich dabei.
    $now = Get-Date
    if ($now.Date -gt $lastDaily -and $now.Hour -ge 4) {
        Write-Log 'Täglicher Neustart (yt-dlp Update)'
        Invoke-Timed 'docker' 'compose restart backend' 300 | Out-Null
        $lastDaily = $now.Date
    }
    Start-Sleep 60
}
