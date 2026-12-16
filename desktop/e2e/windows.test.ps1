# Exercise the real driver without launching an installer or touching the registry.
param([string]$Work)
$ErrorActionPreference = 'Stop'
$driver = Join-Path $PSScriptRoot 'windows.ps1'
$target = Join-Path $Work '安装 测试'
$env:LOCALAPPDATA = $env:USERPROFILE = $Work
$env:OPENTV_REQUIRE_NSIS_LOG = '1'
$staged = Join-Path $Work 'pending/setup.exe'
function Test-Path([Alias('LiteralPath')]$Path) {
  if ($Path -like 'HK*:*') { return $false }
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
