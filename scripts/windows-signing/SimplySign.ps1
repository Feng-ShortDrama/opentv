# Adapted from jay0lee/certum-cloud-code-sign (Apache-2.0, see LICENSE)
# a3324503499c49090869856eeeecfe95fb613d87. Rewritten for PowerShell 7,
# with a pinned MSI, foreground checks and strict certificate selection.
$ErrorActionPreference = 'Stop'
$desktopPath = "$env:ProgramFiles\Certum\SimplySign Desktop\SimplySignDesktop.exe"

function Install-SimplySign {
    $version = '9.4.4.92'
    $sha256 = '8ec420fc27798b86078b7bd02fe7152097e1b3005bab51820eaca8e57df84da3'
    $uri = "https://files.certum.eu/software/SimplySignDesktop/Windows/$version/SimplySignDesktop-$version-64-bit-en.msi"
    $msi = Join-Path $env:RUNNER_TEMP 'SimplySignDesktop.msi'
    Invoke-WebRequest -Uri $uri -OutFile $msi -MaximumRetryCount 2
    if ((Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash -ne $sha256) {
        throw 'SimplySign Desktop MSI SHA-256 mismatch.'
    }
    $install = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -PassThru
    if ($install.ExitCode -notin 0, 3010 -or !(Test-Path -LiteralPath $desktopPath -PathType Leaf)) {
        throw "SimplySign Desktop installation failed (exit $($install.ExitCode))."
    }
}

# RFC 6238 with a 30-second period and six digits. No external process or file.
function Get-CertumCode([string]$Secret, [string]$Algorithm, [long]$Seconds) {
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    $normalized = ($Secret -replace '[\s-]', '').TrimEnd('=').ToUpperInvariant()
    if (!$normalized -or $normalized -cmatch '[^A-Z2-7]') { throw 'Invalid Certum Base32 secret.' }
    $key = [byte[]]::new([Math]::Floor($normalized.Length * 5 / 8))
    $bits = $buffer = $index = 0
    foreach ($character in $normalized.ToCharArray()) {
        $buffer = ($buffer -shl 5) -bor $alphabet.IndexOf($character)
        $bits += 5
        if ($bits -ge 8) {
            $bits -= 8
            $key[$index++] = $buffer -shr $bits
            $buffer = $buffer -band ((1 -shl $bits) - 1)
        }
    }
    try {
        if (!$key.Length -or $bits -ge 5 -or $buffer) { throw 'Invalid Certum Base32 padding.' }
        $counter = [BitConverter]::GetBytes([long][Math]::Floor($Seconds / 30))
        if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($counter) }
        $hash = switch ($Algorithm.Replace('-', '')) {
            SHA1   { [Security.Cryptography.HMACSHA1]::HashData($key, $counter) }
            SHA256 { [Security.Cryptography.HMACSHA256]::HashData($key, $counter) }
            SHA512 { [Security.Cryptography.HMACSHA512]::HashData($key, $counter) }
            default { throw 'Unsupported CERTUM_TOTP_ALGORITHM.' }
        }
        $offset = $hash[-1] -band 15
        $number = $hash[$offset] -band 127
        foreach ($i in 1..3) { $number = ($number -shl 8) -bor $hash[$offset + $i] }
        return ($number % 1000000).ToString('D6')
    } finally {
        [Array]::Clear($key)
    }
}

function Connect-SimplySign {
    $username = $env:CERTUM_USERNAME
    $secret = $env:CERTUM_TOTP_SECRET
    # Never let SimplySign or its children inherit either credential.
    $env:CERTUM_USERNAME = $env:CERTUM_TOTP_SECRET = $null
    if ([string]::IsNullOrWhiteSpace($username) -or [string]::IsNullOrWhiteSpace($secret)) {
        throw 'sign=true requires CERTUM_USERNAME and CERTUM_TOTP_SECRET in windows-signing.'
    }
    $tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
        Sort-Object FullName -Descending | Select-Object -First 1
    if (!$tool) { throw 'Windows SDK x64 SignTool not found.' }
    $existing = @(Get-ChildItem Cert:\CurrentUser\My | ForEach-Object Thumbprint)
    Add-Type -Name LoginWindow -Namespace Certum -MemberDefinition @'
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        public static extern System.IntPtr GetForegroundWindow();
'@
    # First start launches the tray process. A second opens the sign-in window.
    Start-Process $desktopPath
    Start-Sleep -Seconds 3
    Start-Process $desktopPath
    $shell = New-Object -ComObject WScript.Shell
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Seconds 1
        $window = Get-Process -Name SimplySignDesktop -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $desktopPath -and $_.MainWindowHandle -ne 0 } |
            Select-Object -First 1
        if ($window -and $shell.AppActivate($window.Id)) { break }
    }
    function Send-LoginKeys([string]$Keys) {
        Start-Sleep -Milliseconds 250
        if (!$window -or $window.HasExited -or [Certum.LoginWindow]::GetForegroundWindow() -ne $window.MainWindowHandle) {
            throw 'SimplySign login window is not in the foreground.'
        }
        try { $shell.SendKeys($Keys) } catch { throw 'Cannot enter SimplySign credentials.' }
    }
    Send-LoginKeys '^a'
    Send-LoginKeys ($username -replace '([+^%~(){}\[\]])', '{$1}')
    Send-LoginKeys '{TAB}'
    Send-LoginKeys '^a'
    $remaining = 30 - ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() % 30)
    if ($remaining -lt 15) { Start-Sleep -Seconds ($remaining + 1) }
    $code = Get-CertumCode $secret $env:CERTUM_TOTP_ALGORITHM ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
    Send-LoginKeys $code
    Send-LoginKeys '{ENTER}'

    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Seconds 2
        $certs = @(Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object {
            $_.Thumbprint -notin $existing -and $_.HasPrivateKey -and $_.Issuer -like '*Certum*' -and
            $_.NotBefore -le (Get-Date) -and $_.NotAfter -gt (Get-Date)
        })
        if ($certs.Count -gt 1) { throw 'Multiple Certum code signing certificates found.' }
        if ($certs.Count -eq 1) {
            "cert-thumbprint=$($certs[0].Thumbprint)" >> $env:GITHUB_OUTPUT
            "signtool-path=$($tool.FullName)" >> $env:GITHUB_OUTPUT
            return
        }
    }
    throw 'SimplySign login failed or no valid Certum code signing certificate appeared within 60 seconds.'
}

function Disconnect-SimplySign {
    $processes = Get-Process -Name SimplySignDesktop -ErrorAction SilentlyContinue
    foreach ($process in $processes) { [void]$process.CloseMainWindow() }
    Start-Sleep -Seconds 1
    Get-Process -Name SimplySignDesktop -ErrorAction SilentlyContinue | Stop-Process -Force
    if ($env:CERTUM_CERT_THUMBPRINT -match '^[a-f0-9]{40}$') {
        Get-ChildItem Cert:\CurrentUser\My |
            Where-Object { $_.Thumbprint -eq $env:CERTUM_CERT_THUMBPRINT } | Remove-Item -Force
    }
}
