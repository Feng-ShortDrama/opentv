<#
.SYNOPSIS
  OpenDesign TV Local MiniMax H3 Launcher (Windows)

.DESCRIPTION
  Starts installed FreeVideo.exe or ComfyUI, waits up to 45s for port readiness,
  and auto-registers the local-minimax-h3 provider in OpenDesign TV.

  Upstream license notes:
  - FlashML-org/FreeVideo: Apache-2.0 (https://github.com/FlashML-org/FreeVideo)
  - MiniMax-H3 weights: subject to upstream MiniMax model license
#>

param(
  [ValidateSet('default', 'cn')]
  [string]$Mirror = 'default',

  [ValidateSet('auto', 'freevideo', 'comfyui')]
  [string]$Engine = 'auto',

  [int]$Port = 8188,

  [string]$InstallDir = (Join-Path $env:USERPROFILE '.opentv\local-h3')
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BaseUrl = "http://127.0.0.1:$Port"

function Write-Log([string]$Message) {
  Write-Host "[start-h3] $Message"
}

function Test-HttpEndpoint([string]$Url) {
  try {
    $resp = Invoke-WebRequest -Uri $Url -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300)
  } catch {
    return $false
  }
}

function Show-ReadyBanner([string]$Eng, [string]$Endpoint) {
  Write-Host ''
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host '  Local MiniMax H3 is ready for OpenDesign TV!' -ForegroundColor Green
  Write-Host "  Engine   : $Eng"
  Write-Host "  Endpoint : $Endpoint"
  Write-Host '  Models   : local/minimax-h3-fl2va, local/minimax-h3-ref2va'
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host ''
}

if ($Mirror -eq 'cn') {
  $env:HF_ENDPOINT = 'https://hf-mirror.com'
  Write-Log "Domestic mirror enabled: HF_ENDPOINT=$env:HF_ENDPOINT"
}

# 1. Already running?
if (Test-HttpEndpoint "$BaseUrl/system_stats") {
  $detected = if ($Engine -eq 'comfyui') { 'comfyui' } else { 'freevideo' }
  Write-Log "Local server already responding on $BaseUrl"
  & node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $BaseUrl --engine $detected
  Show-ReadyBanner $detected $BaseUrl
  exit 0
}

# 2. Start installed FreeVideo.exe or ComfyUI
$launchedEngine = 'freevideo'

$freeVideoCandidates = @(
  (Join-Path $InstallDir 'FreeVideo.exe'),
  (Join-Path $env:LOCALAPPDATA 'FreeVideo\FreeVideo.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\FreeVideo\FreeVideo.exe'),
  (Join-Path $env:USERPROFILE 'Desktop\FreeVideo.exe')
)
$freeVideoExe = $freeVideoCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

$comfyCandidates = @(
  (Join-Path $InstallDir 'ComfyUI'),
  (Join-Path $env:USERPROFILE 'ComfyUI'),
  (Join-Path $env:USERPROFILE 'Desktop\ComfyUI')
)
$comfyDir = $comfyCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($Engine -eq 'comfyui' -and $comfyDir) {
  $launchedEngine = 'comfyui'
  $py = if (Test-Path (Join-Path $comfyDir 'venv\Scripts\python.exe')) {
    Join-Path $comfyDir 'venv\Scripts\python.exe'
  } else {
    'python'
  }
  Write-Log "Starting ComfyUI from $comfyDir ..."
  $engineProcess = Start-Process -PassThru -FilePath $py -ArgumentList @('main.py', '--listen', '127.0.0.1', '--port', "$Port") -WorkingDirectory $comfyDir
} elseif ($freeVideoExe) {
  $launchedEngine = 'freevideo'
  Write-Log "Starting $freeVideoExe ..."
  $engineProcess = Start-Process -PassThru -FilePath $freeVideoExe -WorkingDirectory (Split-Path -Parent $freeVideoExe)
} else {
  Write-Log 'FreeVideo.exe not installed yet — running setup-h3.ps1 first...'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ScriptDir 'setup-h3.ps1') -Mirror $Mirror -Engine $Engine -Port $Port -InstallDir $InstallDir
  exit $LASTEXITCODE
}

# 3. Poll readiness up to 45s
Write-Log "Waiting up to 45s for $BaseUrl/system_stats ..."
$ready = $false
for ($i = 0; $i -lt 45; $i++) {
  if (Test-HttpEndpoint "$BaseUrl/system_stats") {
    $ready = $true
    break
  }
  Start-Sleep -Seconds 1
}

& node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $BaseUrl --engine $launchedEngine

if ($env:OPENTV_MANAGED_H3 -eq '1') {
  Write-Log 'OpenTV supervising engine'
  $engineProcess.WaitForExit()
  exit $engineProcess.ExitCode
}

if ($ready) {
  Show-ReadyBanner $launchedEngine $BaseUrl
  exit 0
}

Write-Log "Timed out waiting 45s for $BaseUrl. The engine may still be initializing or downloading weights."
exit 1
