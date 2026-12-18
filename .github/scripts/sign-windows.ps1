# Tauri calls this hook on the app and NSIS binaries before generating updater signatures.
[CmdletBinding(DefaultParameterSetName = 'Sign')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Sign')][string]$FilePath,
    [Parameter(Mandatory, ParameterSetName = 'Verify')][switch]$VerifyBundle
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_REPOSITORY -cne 'itscool2b/ghostADE' -or
    $env:GITHUB_REF -cne 'refs/heads/main' -or
    $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
    $env:GITHUB_WORKFLOW_REF -cne 'itscool2b/ghostADE/.github/workflows/publish.yml@refs/heads/main' -or
    $env:BUNDLE_TARGET -notin @('x86_64-pc-windows-msvc', 'aarch64-pc-windows-msvc')) {
    throw 'Windows signing is restricted to the manual Publish workflow on main.'
}

function Confirm-GhostSignature([string]$Path) {
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate -or !$signature.TimeStamperCertificate) {
        throw "Missing or invalid timestamped Authenticode signature on $Path ($($signature.Status))."
    }
    return $signature.SignerCertificate.Subject
}

# Resolve both sides of the check alike. Windows can expose the same folder through an 8.3 alias.
$release = (Get-Item -LiteralPath (Join-Path $env:GITHUB_WORKSPACE "target\$env:BUNDLE_TARGET\release")).FullName
if ($VerifyBundle) {
    $installers = @(Get-ChildItem -LiteralPath (Join-Path $release 'bundle\nsis') -File -Filter '*-setup.exe')
    if ($installers.Count -ne 1) { throw 'Expected exactly one NSIS installer.' }
    $appPublisher = Confirm-GhostSignature (Join-Path $release 'ghost.exe')
    $installerPublisher = Confirm-GhostSignature $installers[0].FullName
    if (!$appPublisher -or $appPublisher -cne $installerPublisher) {
        throw 'App and installer must have the same publisher.'
    }
    return
}

# No updater key is needed in the signing provider. Use only the azure/login CLI session.
Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
$file = Get-Item -LiteralPath ($FilePath -replace '^\\\\\?\\(?=[a-zA-Z]:\\)', '')
$nsisTemp = (Get-Item -LiteralPath (Join-Path $env:RUNNER_TEMP 'ghost-nsis')).FullName
$uninstaller = $file.DirectoryName -eq $nsisTemp -and $file.Name -match '^nst[0-9a-f]{1,4}\.tmp$'
$binary = $file.Extension -in @('.exe', '.dll') -and
    $file.FullName.StartsWith("$release\", [StringComparison]::OrdinalIgnoreCase)
if ((!$binary -and !$uninstaller) -or $file.FullName.Contains(',') -or
    ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq [IO.FileAttributes]::ReparsePoint) {
    throw 'Expected one Windows binary in the release directory.'
}
$path = $file.FullName
if ($uninstaller) {
    # NSIS reads the signed bytes back from its .tmp file. Use .exe for the signing tools.
    $path = "$path.exe"
    [IO.File]::Copy($file.FullName, $path)
}
Import-Module ArtifactSigning -RequiredVersion 0.1.8
$options = @{
    Endpoint = 'https://eus.codesigning.azure.net/'
    CodeSigningAccountName = 'ghostadesigning'
    CertificateProfileName = 'ghostdesktop'
    Files = $path
    FileDigest = 'SHA256'
    TimestampRfc3161 = 'http://timestamp.acs.microsoft.com'
    TimestampDigest = 'SHA256'
    ExcludeEnvironmentCredential = $true
    ExcludeWorkloadIdentityCredential = $true
    ExcludeManagedIdentityCredential = $true
    ExcludeSharedTokenCacheCredential = $true
    ExcludeVisualStudioCredential = $true
    ExcludeVisualStudioCodeCredential = $true
    ExcludeAzurePowerShellCredential = $true
    ExcludeAzureDeveloperCliCredential = $true
    ExcludeInteractiveBrowserCredential = $true
    ExcludeAzureCliCredential = $false
}
Invoke-ArtifactSigning @options
$null = Confirm-GhostSignature $path
if ($uninstaller) {
    [IO.File]::Copy($path, $file.FullName, $true)
    [IO.File]::Delete($path)
}
