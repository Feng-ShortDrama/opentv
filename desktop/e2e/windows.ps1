param(
  [ValidateSet('Preflight','VerifyProtocol','Install','Overwrite','Verify','VerifyUpdate','Uninstall','Window','Close')]
  [string]$Action, [string]$Root, [string]$Installer, [string]$Report, [int]$Sidecar,
  [ValidateSet('HKCU','HKLM')][string]$Scope = 'HKCU'
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $Root 'OpenTV.exe'
$uninstaller = Join-Path $Root 'Uninstall OpenTV.exe'
# UUID.v5(appId, electron-builder's NSIS namespace)
$appId = 'io.opentv.desktop'
$schemes = 'opendesign-tv', 'opentv-update'
$key = 'Software\3d1622a2-7a0f-5bac-b20c-f582dcad5040'
$names = '^(OpenTV|OpenDesign TV)( \(\d+\))?$'
if ($env:OPENTV_API_ENV -eq 'test' -or $env:OPENTV_UPDATE_CHANNEL -eq 'test') {
  $appId = 'io.opentv.desktop.candidate'
  $schemes = 'opendesign-tv-candidate', 'opentv-update-candidate'
  $key = 'Software\2ab22c32-2d01-5c91-b44c-95da1bdf6c17'
  $names = '^(OpenTV|OpenDesign TV|OpenDesign TV Candidate)( \(\d+\))?$'
}
function Get-Installs {
  foreach ($hive in 'HKCU:', 'HKLM:') {
    $parent = "$hive\Software\Microsoft\Windows\CurrentVersion\Uninstall"
    if (!(Test-Path -LiteralPath $parent)) { continue }
    Get-ItemProperty "$parent\*" |
      Where-Object { $_.DisplayName -match $names -or $_.UninstallString -like '*\Uninstall OpenTV.exe*' }
  }
}
function Get-Links([string]$Folder) {
  Get-ChildItem -LiteralPath ([Environment]::GetFolderPath($Folder)) -Filter '*.lnk' -Recurse |
    Where-Object { $_.BaseName -match $names }
}
if ($Action -eq 'VerifyProtocol') {
  $expected = '"' + $exe + '" -- "%1"'
  $other = if ($Scope -eq 'HKCU') { 'HKLM' } else { 'HKCU' }
  foreach ($scheme in $schemes) {
    if (Test-Path -LiteralPath "${other}:\Software\Classes\$scheme") {
      throw "Stale $scheme protocol in $other"
    }
    $base = "${Scope}:\Software\Classes\$scheme"
    if ((Get-ItemPropertyValue -LiteralPath $base -Name 'URL Protocol') -ne '' -or
        (Get-Item -LiteralPath "$base\shell\open\command").GetValue('') -ne $expected) {
      throw "Wrong $scheme protocol command in $Scope"
    }
    if ((Get-Item -LiteralPath "Registry::HKEY_CLASSES_ROOT\$scheme\shell\open\command").GetValue('') -ne $expected) {
      throw "Wrong $scheme protocol command in HKCR"
    }
  }
  return
}
function Assert-Clean {
  foreach ($scheme in $schemes) {
    if ((Test-Path "HKCU:\Software\Classes\$scheme") -or (Test-Path "HKLM:\Software\Classes\$scheme")) {
      throw "Expected a clean disposable Windows user, found $scheme"
    }
  }
  if ((Get-Installs) -or (Test-Path "HKCU:\$key") -or (Test-Path "HKLM:\$key") -or
      (Get-Links DesktopDirectory) -or (Get-Links Programs) -or (Test-Path $Root) -or
      (Get-Process OpenTV -ErrorAction SilentlyContinue)) { throw 'Expected a clean disposable Windows user' }
}
function Assert-Installed {
  $entries = @(Get-Installs)
  if ($entries.Count -ne 1 -or !$entries[0].UninstallString.StartsWith('"' + $uninstaller + '"') -or
      (Get-ItemPropertyValue "HKCU:\$key" InstallLocation) -ne $Root -or !(Test-Path $exe) -or
      !(Test-Path $uninstaller)) { throw 'Wrong install location, files or uninstall entry count' }
  # WScript.Shell can replace non-ANSI characters in TargetPath with question marks.
  # Read the Unicode target through the Shell Link automation interface.
  $shell = New-Object -ComObject Shell.Application
  foreach ($folder in 'DesktopDirectory', 'Programs') {
    $links = @(Get-Links $folder)
    if ($links.Count -ne 1) { throw "Expected one shortcut in $folder, found $($links.Count)" }
    $item = $shell.NameSpace($links[0].DirectoryName).ParseName($links[0].Name)
    $target = $item.GetLink.Path
    if ($target -ne $exe) { throw "Wrong shortcut in $folder, expected '$exe', got '$target'" }
  }
  # Get-StartApps depends on an interactive shell and a refreshed Start cache.
  if (Get-Command Get-StartApps -ErrorAction SilentlyContinue) {
    $apps = @(Get-StartApps | Where-Object { $_.Name -match $names })
    if ($apps.Count -gt 0 -and ($apps.Count -ne 1 -or $apps[0].AppID -ne $appId)) {
      throw 'Unexpected Start AppUserModelID'
    }
    if (!$apps.Count) { Write-Warning 'Get-StartApps has not indexed the shortcut' }
  }
}
if ($Action -eq 'Preflight') { Assert-Clean; return }
if ($Action -eq 'VerifyUpdate') {
  # ProductVersion can change before NSIS finishes extracting and registering.
  if (!$Installer) { throw 'Missing staged update path' }
  if (Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $Installer }) {
    throw 'Staged installer is still running'
  }
  foreach ($file in 'app.asar', 'app-server/server/index.mjs', 'app-server/media/ffmpeg.exe') {
    if (!(Test-Path -LiteralPath (Join-Path $Root "resources/$file"))) { throw 'Update has incomplete resources' }
  }
}
if ($Action -in 'Verify','VerifyUpdate') { Assert-Installed; return }
if ($Action -in 'Window','Close') {
  $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$Sidecar").ParentProcessId
  $app = Get-Process -Id $parentId
  if ($app.Path -ne $exe -or !$app.MainWindowHandle.ToInt64()) { throw 'Expected relaunched main window' }
  if ($Action -eq 'Close' -and !$app.CloseMainWindow()) { throw 'Close failed' }
  return
}

$dir = Join-Path (Split-Path $Root) ('临时 files ' + [guid]::NewGuid().ToString('N').Substring(0,8))
$log = Join-Path $Report 'nsis.jsonl'
$drive = (Get-Item -LiteralPath (Split-Path $Root)).PSDrive.Name
$record = [ordered]@{ action = $Action; writable = $false; freeBytes = (Get-PSDrive -Name $drive).Free }
$created = $null
try {
  $created = New-Item -ItemType Directory -Path $dir
  $env:TEMP = $env:TMP = $dir
  $env:OPENTV_NSIS_DIAGNOSTICS = '1'
  Set-Content -LiteralPath (Join-Path $dir 'probe') -Value 'ok'
  $record.writable = $true
  $argsLine = '/S /currentuser'
  if ($Action -eq 'Install') { $argsLine += " /D=$Root" } # /D must be last and unquoted.
  if ($Action -eq 'Uninstall') {
    # Run the copy directly so we wait for the real exit status, not the self-copy stub.
    $Installer = Join-Path $dir 'Uninstall OpenTV.exe'
    Copy-Item -LiteralPath $uninstaller -Destination $Installer
    $argsLine += " _?=$Root" # NSIS consumes the entire unquoted remainder.
  }
  $process = Start-Process -FilePath $Installer -ArgumentList $argsLine -Wait -PassThru
  $record.exit = $process.ExitCode
  if ($record.exit -ne 0) { throw "NSIS $Action failed with exit $($record.exit)" }
  if ($Action -eq 'Uninstall') {
    $record.updaterCache = Test-Path (Join-Path $env:LOCALAPPDATA '@opentvdesktop-updater\installer.exe')
    $record.pending = Test-Path (Join-Path $env:LOCALAPPDATA '@opentvdesktop-updater\pending')
    $record.launcher = Test-Path (Join-Path $env:USERPROFILE '.opentv\run-mcp.mjs')
    $codex = Join-Path $env:USERPROFILE '.codex\config.toml'
    $record.codexReference = (Test-Path $codex) -and [bool](Select-String -LiteralPath $codex -Pattern 'mcp_servers\.opentv' -Quiet -ErrorAction SilentlyContinue)
    Assert-Clean
  } else { Assert-Installed }
} finally {
  $record.stages = @(Get-ChildItem -LiteralPath $dir -Filter '*.opentv-stage' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime | ForEach-Object { Get-Content -Raw -LiteralPath $_.FullName } |
    Where-Object { $_ -match '^(install-init|installed|uninstall-init|uninstalled)$' })
  $record | ConvertTo-Json -Compress | Add-Content -LiteralPath $log
  if ($created) { Remove-Item -LiteralPath $dir -Recurse -Force }
}
if ($env:OPENTV_REQUIRE_NSIS_LOG -eq '1') {
  $expected = if ($Action -eq 'Uninstall') { 'uninstalled' } else { 'installed' }
  if ($expected -notin $record.stages) { throw "NSIS did not log $expected" }
}
