# A separate PowerShell process with local fakes. No Azure login or real signing.
$ErrorActionPreference = 'Stop'
$hook = Join-Path $PSScriptRoot 'sign-windows.ps1'
$env:GITHUB_REPOSITORY = 'itscool2b/ghostADE'
$env:GITHUB_REF = 'refs/heads/main'
$env:GITHUB_EVENT_NAME = 'workflow_dispatch'
$env:GITHUB_WORKFLOW_REF = 'itscool2b/ghostADE/.github/workflows/publish.yml@refs/heads/main'
$env:RUNNER_TEMP = Join-Path $env:TEMP "Ghost test $([Guid]::NewGuid())"
$env:GITHUB_WORKSPACE = $env:RUNNER_TEMP
$env:BUNDLE_TARGET = 'x86_64-pc-windows-msvc'
$release = Join-Path $env:GITHUB_WORKSPACE "target\$env:BUNDLE_TARGET\release"
$app = Join-Path $release 'ghost.exe'
$setup = Join-Path $release 'bundle\nsis\Ghost-setup.exe'
$testUninstaller = Join-Path $env:RUNNER_TEMP 'ghost-nsis\nstAF12.tmp'
$fake = @{ signed = 0 }
$fake.status = 'Valid'
$fake.stamp = $true
$fake.publisher = 'test'

function Import-Module { param($Name, $RequiredVersion)
    if ($Name -ne 'ArtifactSigning' -or $RequiredVersion -ne '0.1.8') { throw 'Unexpected module' }
}
$fake.inspections = @()
$fake.package = 'signed'
function 7z.exe {
    if ($args.Count -ne 6 -or $args[0] -ne 'e' -or $args[1] -ne '-tNSIS' -or
        $args[2] -ne '-aou' -or $args[3] -notlike '-o*' -or
        $args[4] -ne (Get-Item -LiteralPath $setup).FullName -or $args[5] -ne 'ghost.exe') {
        throw 'Wrong NSIS extraction command'
    }
    $folder = $args[3].Substring(2)
    $fake.inspections += $folder
    $global:LASTEXITCODE = 0
    if ($fake.package -eq 'missing') { return }
    [IO.File]::WriteAllText((Join-Path $folder 'ghost.exe'), $fake.package)
}
function Invoke-ArtifactSigning {
    param($Files, $TimestampRfc3161, $FileDigest, $TimestampDigest, $CodeSigningAccountName, $CertificateProfileName)
    if ($Files -notin $fake.expectedPaths -or $TimestampRfc3161 -ne 'http://timestamp.acs.microsoft.com' -or
        $FileDigest -ne 'SHA256' -or $TimestampDigest -ne 'SHA256' -or
        $CodeSigningAccountName -ne 'ghostadesigning' -or $CertificateProfileName -ne 'ghostdesktop') {
        throw 'Wrong signing parameters'
    }
    [IO.File]::WriteAllText($Files, 'signed')
    $fake.signed++
}
function Get-AuthenticodeSignature { param($LiteralPath)
    $subject = if ($LiteralPath -like '*-setup.exe') { $fake.publisher } else { 'test' }
    $status = if ([IO.File]::ReadAllText($LiteralPath) -eq 'signed') { $fake.status } else { 'NotSigned' }
    return [pscustomobject]@{
        Status = $status
        SignerCertificate = @{ Subject = $subject }
        TimeStamperCertificate = $fake.stamp
    }
}
function Assert-GhostRejected([scriptblock]$Action, [string]$Reason) {
    try { & $Action } catch {
        if ($_.Exception.Message -match $Reason) { return }
        throw
    }
    throw "Expected rejection matching $Reason"
}
try {
    $outside = Join-Path $env:RUNNER_TEMP 'other.exe'
    $otherTemp = Join-Path $env:RUNNER_TEMP 'ghost-nsis\other.tmp'
    foreach ($path in @($app, $setup, "$setup.sig", $testUninstaller, $outside, $otherTemp)) {
        $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
        [IO.File]::WriteAllText($path, 'unsigned')
    }
    $fake.expectedPaths = @((Get-Item -LiteralPath $app).FullName, "$((Get-Item -LiteralPath $testUninstaller).FullName).exe")
    $env:GITHUB_REF = 'refs/heads/feature'
    Assert-GhostRejected { & $hook -FilePath $app } 'restricted'
    $env:GITHUB_REF = 'refs/heads/main'
    Assert-GhostRejected { & $hook -FilePath $outside } 'release directory'
    Assert-GhostRejected { & $hook -FilePath $otherTemp } 'release directory'
    Assert-GhostRejected { & $hook -FilePath "$setup.sig" } 'release directory'
    & $hook -FilePath "\\?\$app"
    & $hook -FilePath $testUninstaller
    if ([IO.File]::ReadAllText($testUninstaller) -ne 'signed') { throw 'Unsigned NSIS uninstaller' }
    # The build output has been restored. Only the installed copy should be checked.
    [IO.File]::WriteAllText($app, 'unsigned')
    [IO.File]::WriteAllText($setup, 'signed')
    & $hook -VerifyBundle
    $fake.package = 'missing'
    Assert-GhostRejected { & $hook -VerifyBundle } 'exactly one packaged'
    $fake.package = 'unsigned'
    Assert-GhostRejected { & $hook -VerifyBundle } 'NotSigned'
    $fake.package = 'signed'
    if ($fake.signed -ne 2) { throw 'Unexpected signing call count' }
    $fake.stamp = $false
    Assert-GhostRejected { & $hook -VerifyBundle } 'timestamped'
    $fake.stamp = $true
    $fake.status = 'HashMismatch'
    Assert-GhostRejected { & $hook -VerifyBundle } 'HashMismatch'
    $fake.status = 'Valid'
    $fake.publisher = 'other'
    Assert-GhostRejected { & $hook -VerifyBundle } 'same publisher'
    Write-Output 'Windows signing safeguards passed.'
} finally {
    foreach ($folder in $fake.inspections) {
        [IO.File]::Delete((Join-Path $folder 'ghost.exe'))
        [IO.Directory]::Delete($folder)
    }
    foreach ($path in @($app, $setup, "$setup.sig", $testUninstaller, "$testUninstaller.exe", $outside, $otherTemp)) {
        if ([IO.File]::Exists($path)) { [IO.File]::Delete($path) }
    }
    foreach ($directory in @('target\x86_64-pc-windows-msvc\release\bundle\nsis', 'target\x86_64-pc-windows-msvc\release\bundle', 'target\x86_64-pc-windows-msvc\release', 'target\x86_64-pc-windows-msvc', 'target', 'ghost-nsis')) {
        $dir = Join-Path $env:RUNNER_TEMP $directory
        if ([IO.Directory]::Exists($dir)) { [IO.Directory]::Delete($dir) }
    }
    [IO.Directory]::Delete($env:RUNNER_TEMP)
}
