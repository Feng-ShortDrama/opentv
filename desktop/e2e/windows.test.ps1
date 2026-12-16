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
function Get-Process {}
function Get-ChildItem($LiteralPath, $Filter, [switch]$Recurse, $ErrorAction) {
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

function Get-CimInstance { [pscustomobject]@{ ExecutablePath = $running } }
$running = $staged
Assert-Failure { & $driver VerifyUpdate -Root $target -Installer $staged } 'still running'
$running = Join-Path $Work 'unrelated/setup.exe'
Assert-Failure { & $driver VerifyUpdate -Root $target -Installer $staged } 'incomplete resources'

# Simulate a clean user install, a switch to all users, then uninstall.
$scheme = if ($env:OPENTV_API_ENV -eq 'test' -or $env:OPENTV_UPDATE_CHANNEL -eq 'test') { 'opentv-update-candidate' } else { 'opentv-update' }
$userKey = "HKCU:\Software\Classes\$scheme"
$machineKey = "HKLM:\Software\Classes\$scheme"
$expected = '"' + (Join-Path $target 'OpenTV.exe') + '" -- "%1"'
function Get-ItemPropertyValue($LiteralPath, $Name) {
  if ($LiteralPath -in $protocolKeys -and $Name -eq 'URL Protocol') { return '' }
  throw 'Unknown protocol registration'
}
function Get-Item($LiteralPath) {
  if ($LiteralPath -notin @($protocolKeys | ForEach-Object { "$_\shell\open\command" })) { throw 'Unknown command key' }
  $key = [pscustomobject]@{ Command = $command }
  $key | Add-Member ScriptMethod GetValue { param($name) if ($name -eq '') { return $this.Command } }
  return $key
}
$command = $expected
$protocolKeys = @($userKey)
& $driver VerifyProtocol -Root $target -Scope HKCU
$command = '"' + (Join-Path $Work 'old/OpenTV.exe') + '" -- "%1"'
Assert-Failure { & $driver VerifyProtocol -Root $target } 'Wrong update protocol command in HKCU'
$command = $expected
$protocolKeys = @($userKey, $machineKey)
Assert-Failure { & $driver VerifyProtocol -Root $target } 'Stale update protocol in HKLM'
Assert-Failure { & $driver VerifyProtocol -Root $target -Scope HKLM } 'Stale update protocol in HKCU'
$protocolKeys = @($machineKey)
& $driver VerifyProtocol -Root $target -Scope HKLM
$command = $expected + ' --extra'
Assert-Failure { & $driver VerifyProtocol -Root $target -Scope HKLM } 'Wrong update protocol command'
Assert-Failure { & $driver Preflight -Root $target } 'Expected a clean disposable Windows user'
$protocolKeys = @()
& $driver Preflight -Root $target
