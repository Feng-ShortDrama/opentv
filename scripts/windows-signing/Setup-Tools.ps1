$ErrorActionPreference = 'Stop'
$uri = 'https://github.com/Le-Syl21/ssign/releases/download/v0.1.12/ssign-windows-x86_64.zip'
$sha256 = '3f0b435fc705d3ab9009633abb7ea08f8975decafcf36d704c0f0a12efc461e7'
$archive = Join-Path $env:RUNNER_TEMP 'ssign.zip'
$tools = Join-Path $env:RUNNER_TEMP 'opentv-signing-tools'
Invoke-WebRequest -Uri $uri -OutFile $archive -MaximumRetryCount 2
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) {
    throw 'ssign release ZIP failed SHA-256 verification.'
}
Expand-Archive -LiteralPath $archive -DestinationPath $tools
$ssign = Join-Path $tools 'ssign.exe'
& $ssign --version
if ($LASTEXITCODE -ne 0) { throw 'Cannot run ssign.' }

$verifier = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object FullName -Descending | Select-Object -First 1
if (!$verifier) { throw 'Windows SDK x64 SignTool not found.' }
"ssign=$ssign" >> $env:GITHUB_OUTPUT
"signtool=$($verifier.FullName)" >> $env:GITHUB_OUTPUT
