# Run after disconnecting SimplySign. Verify the files NSIS actually installs,
# including the uninstaller that electron-builder deletes from the build tree.
$ErrorActionPreference = 'Stop'
function Test-SignedFile([string]$Path) {
    & $env:CERTUM_SIGNTOOL_PATH verify /pa /all /tw $Path
    if ($LASTEXITCODE -ne 0) { throw "SignTool verification failed for $Path" }
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or
        $signature.SignerCertificate.Thumbprint -ne $env:CERTUM_CERT_THUMBPRINT) {
        throw "Missing timestamp or unexpected Authenticode signer for $Path"
    }
}

$installer = @(Get-ChildItem -File desktop/release/*-setup.exe)
if ($installer.Count -ne 1) { throw 'Expected exactly one NSIS installer.' }
Test-SignedFile $installer[0].FullName

$root = Join-Path $env:RUNNER_TEMP 'OpenTV-install'
$install = Start-Process $installer[0].FullName -ArgumentList "/S /currentuser /D=$root" -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "NSIS installation failed (exit $($install.ExitCode))." }
foreach ($file in 'OpenTV.exe', 'Uninstall OpenTV.exe', 'resources/app-server/media/ffmpeg.exe',
                  'resources/app-server/media/ffprobe.exe', 'resources/app-server/connector/vela.exe') {
    if (!(Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) { throw "Missing installed $file" }
}
Get-ChildItem -LiteralPath $root -File -Recurse -Force |
    Where-Object { $_.Extension -in '.exe', '.dll' } |
    ForEach-Object { Test-SignedFile $_.FullName }
