. "$PSScriptRoot/SimplySign.ps1"

# Compare a generated Base32 input with an independent HMAC of the decoded bytes.
# Each eight-character group decodes to the same five bytes.
$key = [byte[]](@(0, 68, 50, 20, 199) * 4)
$inputText = ('abcdefgh' * 4)
foreach ($algorithm in 'SHA-1', 'SHA-256', 'SHA-512') {
    $hmac = New-Object ("System.Security.Cryptography.HMAC" + $algorithm.Replace('-', ''))
    $hmac.Key = $key
    $digest = $hmac.ComputeHash([byte[]]@(0, 0, 0, 0, 0, 0, 0, 1))
    $hmac.Dispose()
    $offset = $digest[-1] -band 15
    [Array]::Reverse($digest, $offset, 4)
    $expected = ([BitConverter]::ToInt32($digest, $offset) -band 0x7fffffff) % 1000000
    if ((Get-CertumCode $inputText $algorithm 59) -cne $expected.ToString('D6')) {
        throw "TOTP self-test failed for $algorithm."
    }
}

$env:CERTUM_USERNAME = $env:CERTUM_TOTP_SECRET = $null
try {
    Connect-SimplySign
    throw 'Expected missing credentials to fail.'
} catch {
    if ($_.Exception.Message -notlike 'sign=true requires*') { throw }
}
