# Exercise the real driver without launching an installer or touching the registry.
param([string]$Work)
$ErrorActionPreference = 'Stop'
$driver = Join-Path $PSScriptRoot 'windows.ps1'
$target = Join-Path $Work '安装 测试'
$env:LOCALAPPDATA = $env:USERPROFILE = $Work
$env:OPENTV_REQUIRE_NSIS_LOG = '1'
$staged = Join-Path $Work 'pending/setup.exe'
function Test-Path([Alias('LiteralPath')]$Path) {
  if ($Path -like 'HK*:*') { return $Path -in $protocolKeys }
  Microsoft.PowerShell.Management\Test-Path -LiteralPath $Path
}
function Get-ItemProperty { throw 'Queried a missing registry key' }
function Get-Process {
  if ($simulateProcess) { [pscustomobject]@{ Id = 4321 } }
}
function Get-ChildItem($LiteralPath, $Filter, [switch]$Recurse, [switch]$Force, $ErrorAction) {
  if ($Filter -eq '*.lnk') { return }
  Microsoft.PowerShell.Management\Get-ChildItem -LiteralPath $LiteralPath -Filter $Filter
}
function Start-Process($FilePath, $ArgumentList, [switch]$Wait, [switch]$PassThru) {
  if (!$Wait -or !$PassThru -or $ArgumentList -cne "/S /currentuser _?=$target" -or
      (Split-Path $FilePath) -ne $env:TEMP -or (Get-Content -LiteralPath $FilePath) -ne 'stub') {
    throw 'Expected a synchronous copy with a final unquoted NSIS directory'
  }
  if ($code -eq 0) {
    Remove-Item -LiteralPath $target -Recurse
    if ($residue) {
      New-Item -ItemType Directory -Path $target | Out-Null
      Set-Content -LiteralPath (Join-Path $target 'held.dll') 'stub'
    }
    if ($marker) { Set-Content -NoNewline -LiteralPath (Join-Path $env:TEMP 'done.opentv-stage') -Value 'uninstalled' }
  }
  [pscustomobject]@{ ExitCode = $code }
}
function Assert-Failure($Run, $Pattern) {
  try { & $Run } catch {
    if ($_.Exception.Message -match $Pattern) { return }
    throw
  }
  throw "Expected $Pattern"
}
& $driver Preflight -Root $target
function Invoke-TestUninstall([int]$code, [bool]$marker) {
  New-Item -ItemType Directory -Force $target | Out-Null
  Set-Content (Join-Path $target 'Uninstall OpenTV.exe') 'stub'
  & $driver Uninstall -Root $target -Report $Work
}
Assert-Failure { Invoke-TestUninstall 7 $false } 'exit 7'
Assert-Failure { Invoke-TestUninstall 0 $false } 'did not log uninstalled'
Invoke-TestUninstall 0 $true
$rows = @(Get-Content (Join-Path $Work 'nsis.jsonl') | ConvertFrom-Json)
if ($rows.Count -ne 3 -or $rows[0].exit -ne 7 -or 'uninstalled' -notin $rows[-1].stages -or
    (Test-Path $target) -or (Test-Path $env:TEMP)) { throw 'Unexpected log or leftover install files' }

& {
  $residue = 'transient'
  function Start-Sleep($Milliseconds) {
    if ($residue -eq 'transient') { Remove-Item -LiteralPath $target -Recurse }
    Microsoft.PowerShell.Utility\Start-Sleep -Milliseconds $Milliseconds
  }
  New-Item -ItemType Directory -Path $target | Out-Null
  Assert-Failure { & $driver Preflight -Root $target } 'clean disposable Windows user'
  Invoke-TestUninstall 0 $true
  $row = Get-Content (Join-Path $Work 'nsis.jsonl') -Tail 1 | ConvertFrom-Json
  if ($row.cleanupWaitMs -lt 90 -or $row.residue.Count -or 'install-directory' -notin $row.initialResidue) {
    throw 'Expected a recorded wait for transient residue'
  }
  $residue = 'persistent'
  $simulateProcess = $true
  $protocolKeys = @('HKLM:\Software\Classes\opentv-update', 'HKLM:\Software\Classes\opentv-update-candidate')
  Assert-Failure { Invoke-TestUninstall 0 $true } 'HKLM.*opentv-update.*install-directory.*OpenTV.*4321.*held.dll'
  $raw = Get-Content (Join-Path $Work 'nsis.jsonl') -Tail 1
  $row = $raw | ConvertFrom-Json
  if ($row.cleanupWaitMs -lt 15000 -or $row.residue -notcontains 'install-directory' -or
      $row.residue -notcontains 'install-directory/held.dll' -or $raw.Contains($Work) -or $raw.Contains('安装')) {
    throw 'Expected timed out cleanup with relative residue details'
  }
  Remove-Item -LiteralPath $target -Recurse
}

function Get-CimInstance { [pscustomobject]@{ ExecutablePath = $running } }
$running = $staged
Assert-Failure { & $driver VerifyUpdate -Root $target -Installer $staged } 'still running'
$running = Join-Path $Work 'unrelated/setup.exe'
Assert-Failure { & $driver VerifyUpdate -Root $target -Installer $staged } 'incomplete resources'

# Simulate a clean user install, a switch to all users, then uninstall.
$installedCommand = '"' + (Join-Path $target 'OpenTV.exe') + '" -- "%1"'
function Get-ItemPropertyValue($LiteralPath, $Name) {
  if ($LiteralPath -in $protocolKeys -and $Name -eq 'URL Protocol') { return '' }
  throw 'Unknown protocol registration'
}
function Get-Item($LiteralPath) {
  if ($LiteralPath -notin @($protocolKeys | ForEach-Object { "$_\shell\open\command" })) { throw "Unknown command key $LiteralPath" }
  $key = [pscustomobject]@{ Command = $installedCommand }
  if ($LiteralPath -eq "$oldKey\shell\open\command") { $key.Command = '"' + (Join-Path $Work 'old/OpenTV.exe') + '" -- "%1"' }
  if ($LiteralPath -in @($modified | ForEach-Object { "$_\shell\open\command" })) { $key.Command += ' --extra' }
  $key | Add-Member ScriptMethod GetValue { param($name) if ($name -eq '') { return $this.Command } }
  return $key
}
$env:OPENTV_API_ENV = 'prod'
foreach ($suffix in '', '-candidate') {
  $env:OPENTV_UPDATE_CHANNEL = if ($suffix) { 'test' } else { 'stable' }
  $names = "opendesign-tv$suffix", "opentv-update$suffix"
  $user = $names | ForEach-Object { "HKCU:\Software\Classes\$_" }
  $machine = $names | ForEach-Object { "HKLM:\Software\Classes\$_" }
  $merged = $names | ForEach-Object { "Registry::HKEY_CLASSES_ROOT\$_" }
  $protocolKeys = $user + $merged
  & $driver VerifyProtocol -Root $target -Scope HKCU
  $protocolKeys = $machine + $merged
  & $driver VerifyProtocol -Root $target -Scope HKLM
  foreach ($i in 0, 1) {
    $protocolKeys = $user + $merged
    $oldKey = $user[$i]
    Assert-Failure { & $driver VerifyProtocol -Root $target } "Wrong $($names[$i]) protocol command in HKCU"
    $oldKey = $null
    $protocolKeys = $user + $merged + $machine[$i]
    Assert-Failure { & $driver VerifyProtocol -Root $target } "Stale $($names[$i]) protocol in HKLM"
    $protocolKeys = $machine + $merged + $user[$i]
    Assert-Failure { & $driver VerifyProtocol -Root $target -Scope HKLM } "Stale $($names[$i]) protocol in HKCU"
    $protocolKeys = $machine + $merged
    $modified = $machine[$i]
    Assert-Failure { & $driver VerifyProtocol -Root $target -Scope HKLM } "Wrong $($names[$i]) protocol command in HKLM"
    $modified = $merged[$i]
    Assert-Failure { & $driver VerifyProtocol -Root $target -Scope HKLM } "Wrong $($names[$i]) protocol command in HKCR"
    $modified = $null
    # Exercise the migration verifier with one modified command. Keep the
    # clean-scope check above strict even for an otherwise valid override.
    & {
      . $driver VerifyProtocol -Root $target -Scope HKLM
      $protocolKeys = $machine + $merged + $user[$i]
      $modified = $user[$i], $merged[$i]
      $keep = @{ $schemes[$i] = $installedCommand + ' --extra' }
      Assert-Protocols $exe HKLM $keep
      $modified = $user[$i]
      Assert-Failure { Assert-Protocols $exe HKLM $keep } 'protocol command in HKCR'
      $modified = $null
      Assert-Failure { Assert-Protocols $exe HKLM $keep } 'Changed .* protocol in HKCU'
    }
    $protocolKeys = @($machine[$i])
    Assert-Failure { & $driver Preflight -Root $target } 'Expected a clean disposable Windows user'
  }
  $protocolKeys = @()
  & $driver Preflight -Root $target
}
