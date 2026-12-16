<#
.SYNOPSIS
  OpenDesign TV Local MiniMax H3 Setup Script (Windows)

.DESCRIPTION
  Detects NVIDIA GPU & existing FreeVideo / ComfyUI server on Windows,
  downloads FlashML-org/FreeVideo when absent, launches it, and auto-registers
  the local-minimax-h3 provider in OpenDesign TV's config.

  Upstream license notes:
  - FlashML-org/FreeVideo: Apache-2.0 (https://github.com/FlashML-org/FreeVideo)
  - MiniMax-H3 weights: subject to upstream MiniMax model license

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/local-h3/setup-h3.ps1 -Mirror cn
#>

param(
  [ValidateSet('default', 'cn')]
  [string]$Mirror = 'default',

  [ValidateSet('auto', 'freevideo', 'comfyui')]
  [string]$Engine = 'auto',

  [int]$Port = 8188,

  [string]$InstallDir = (Join-Path $env:USERPROFILE '.opentv\local-h3'),

  [string]$OfflineDir = ''
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Write-Log([string]$Message) {
  Write-Host "[setup-h3] $Message"
}

function Test-HttpEndpoint([string]$Url) {
  try {
    $resp = Invoke-WebRequest -Uri $Url -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300)
  } catch {
    return $false
  }
}

if ($Mirror -eq 'cn') {
  $env:HF_ENDPOINT = 'https://hf-mirror.com'
  Write-Log "Domestic mirror enabled: HF_ENDPOINT=$env:HF_ENDPOINT"
  Write-Log 'Tip (CN): FreeVideo also supports ModelScope (https://modelscope.cn) and Quark offline packs via -OfflineDir <path>.'
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

# 1. Detect NVIDIA GPU via nvidia-smi
$nvidiaInfo = $null
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
  try {
    $rawGpu = & nvidia-smi --query-gpu=name,memory.total,compute_cap --format=csv,noheader,nounits 2>$null
    if ($rawGpu) {
      $firstLine = ($rawGpu -split "`r?`n" | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
      $parts = $firstLine -split ','
      if ($parts.Length -ge 2) {
        $gpuName = $parts[0].Trim()
        $vramGb = [math]::Round(([double]$parts[1].Trim()) / 1024.0, 1)
        $cap = if ($parts.Length -ge 3) { $parts[2].Trim() } else { 'unknown' }
        $nvidiaInfo = @{ Name = $gpuName; VramGb = $vramGb; Cap = $cap }
        Write-Log "Detected NVIDIA GPU: $gpuName ($vramGb GB VRAM, Compute $cap)"
        if ($vramGb -lt 8) {
          Write-Log 'Note: <8 GB VRAM detected. Local MiniMax H3 recommends >=8 GB VRAM (RTX 30xx+). Cloud minimax/h3-developer ($0.015/s) is always available in OpenDesign TV.'
        }
      }
    }
  } catch {
    Write-Log 'Could not parse nvidia-smi output; continuing...'
  }
} else {
  Write-Log 'nvidia-smi not found. If you do not have an NVIDIA GPU, consider cloud minimax/h3-developer ($0.015/s) in OpenDesign TV.'
}

# 2. Run doctor-h3.mjs if Node is available
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw 'Node.js (v20+) is required to register local MiniMax H3 with OpenDesign TV.'
}

& node (Join-Path $ScriptDir 'doctor-h3.mjs') --port $Port --install-dir $InstallDir

# 3. Check if ComfyUI / FreeVideo is already running on 127.0.0.1:$Port
$baseUrl = "http://127.0.0.1:$Port"
if (Test-HttpEndpoint "$baseUrl/system_stats") {
  $detectedEngine = if ($Engine -eq 'comfyui') { 'comfyui' } else { 'freevideo' }
  Write-Log "Detected already-running server at $baseUrl — reusing without redundant downloads."
  & node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $baseUrl --engine $detectedEngine
  Write-Log 'OpenDesign TV is now connected to your running local MiniMax H3 server!'
  exit 0
}

if ($Engine -eq 'comfyui') {
  Write-Log "Registering ComfyUI endpoint $baseUrl in OpenDesign TV..."
  & node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $baseUrl --engine comfyui
  Write-Log "Start ComfyUI on port $Port and click Re-scan in OpenDesign TV Settings."
  exit 0
}

# 4. Locate or download FreeVideo.exe
$candidates = @(
  (Join-Path $InstallDir 'FreeVideo.exe'),
  (Join-Path $env:LOCALAPPDATA 'FreeVideo\FreeVideo.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\FreeVideo\FreeVideo.exe'),
  (Join-Path $env:USERPROFILE 'Desktop\FreeVideo.exe')
)

$freeVideoExe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($freeVideoExe) {
  Write-Log "Found existing FreeVideo.exe at $freeVideoExe — skipping download."
} else {
  $freeVideoExe = Join-Path $InstallDir 'FreeVideo.exe'
  $downloadUrl = 'https://github.com/FlashML-org/FreeVideo/releases/latest/download/FreeVideo.exe'
  Write-Log "Downloading FreeVideo.exe from $downloadUrl ..."
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $downloadUrl -OutFile $freeVideoExe -UseBasicParsing
    Write-Log "Downloaded FreeVideo.exe to $freeVideoExe"
  } catch {
    if (Test-Path $freeVideoExe) { Remove-Item -Force $freeVideoExe }
    Write-Log "Download failed: $($_.Exception.Message)"
    if ($Mirror -eq 'cn') {
      Write-Log 'CN fallback: download FreeVideo.exe from ModelScope / Quark pack and place it at:'
      Write-Log "  $freeVideoExe"
    } else {
      Write-Log 'Download manually from https://github.com/FlashML-org/FreeVideo/releases and place FreeVideo.exe in:'
      Write-Log "  $InstallDir"
    }
    & node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $baseUrl --engine freevideo
    exit 1
  }
}

# 5. Optional offline weights directory link
if ($OfflineDir -ne '') {
  if (-not (Test-Path $OfflineDir)) {
    throw "OfflineDir does not exist: $OfflineDir"
  }
  $env:FREEVIDEO_MODELS_DIR = $OfflineDir
  Write-Log "Using offline weights directory: $OfflineDir"
}

# 6. Launch FreeVideo.exe and register with OpenTV
Write-Log "Launching $freeVideoExe ..."
$engineProcess = Start-Process -PassThru -FilePath $freeVideoExe -WorkingDirectory (Split-Path -Parent $freeVideoExe)

Write-Log "Waiting up to 30s for $baseUrl/system_stats ..."
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  if (Test-HttpEndpoint "$baseUrl/system_stats") {
    $ready = $true
    break
  }
  Start-Sleep -Seconds 1
}

& node (Join-Path $ScriptDir 'register-h3.mjs') --base-url $baseUrl --engine freevideo

if ($env:OPENTV_MANAGED_H3 -eq '1') {
  Write-Log 'OpenTV supervising engine'
  $engineProcess.WaitForExit()
  exit $engineProcess.ExitCode
}

if ($ready) {
  Write-Host ''
  Write-Host '============================================================' -ForegroundColor Green
  Write-Host '  Local MiniMax H3 is ready for OpenDesign TV!' -ForegroundColor Green
  Write-Host "  Endpoint : $baseUrl"
  Write-Host '============================================================' -ForegroundColor Green
} else {
  Write-Log 'FreeVideo launched and registered in OpenDesign TV. Finish initial weight download inside FreeVideo if prompted.'
}
