# Tests install.ps1 and `specter update` on Windows against release folders served over
# HTTP, the way the release workflow does before publishing. Runs with no Node on PATH and
# a fresh profile folder.
#
# Usage: scripts/test-install.ps1 <release url> <older release url> <expected version>
param(
  [Parameter(Mandatory)][string]$Release,
  [Parameter(Mandatory)][string]$Older,
  [Parameter(Mandatory)][string]$Version
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$want = $Version.TrimStart('v')

$work = Join-Path ([IO.Path]::GetTempPath()) ("specter-test-" + [Guid]::NewGuid().ToString('N'))
$profileDir = Join-Path $work 'home'
$local = Join-Path $work 'local'
New-Item -ItemType Directory -Force -Path (Join-Path $profileDir '.claude'), $local | Out-Null
$installDir = Join-Path $local 'Programs\specter'
$bin = Join-Path $installDir 'specter.exe'

# Children see a fresh profile and no Node on PATH.
$pwsh = (Get-Command pwsh).Source
$winps = (Get-Command powershell).Source
$env:USERPROFILE = $profileDir
$env:HOMEDRIVE = Split-Path -Qualifier $profileDir
$env:HOMEPATH = Split-Path -NoQualifier $profileDir
$env:LOCALAPPDATA = $local
$env:Path = (($env:Path -split ';') | Where-Object { $_ -and -not (Test-Path (Join-Path $_ 'node.exe')) }) -join ';'

function Pass($m) { Write-Host "ok   $m" }
function Fail($m) { Write-Host "FAIL $m"; exit 1 }
function VersionOf { (& $bin --version --json | ConvertFrom-Json).version }

# The one-line install, with the script fetched from the release like a user would.
function InstallFrom($url, $shell = $pwsh) {
  $env:SPECTER_DOWNLOAD_URL = $url
  & $shell -NoProfile -Command "irm '$Release/install.ps1' | iex"
  Remove-Item Env:SPECTER_DOWNLOAD_URL
}

# A copy of the release whose SHA256SUMS doesn't match the binary.
$asset = 'specter-windows-x64.exe'
$bad = Join-Path $work 'bad'
New-Item -ItemType Directory -Force -Path $bad | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri "$Release/$asset" -OutFile (Join-Path $bad $asset)
Set-Content -Path (Join-Path $bad 'SHA256SUMS') -Value ("0" * 64 + "  $asset")
$server = Start-Process -PassThru -WindowStyle Hidden -FilePath (Get-Command python).Source `
  -ArgumentList '-m', 'http.server', '8799', '--bind', '127.0.0.1', '--directory', $bad
Start-Sleep -Seconds 3
$badUrl = 'http://127.0.0.1:8799'

try {
  InstallFrom $badUrl
  if (Test-Path $bin) { Fail 'install.ps1 installed a binary with a bad checksum' }
  Pass 'install.ps1 refuses a bad checksum'

  # Windows PowerShell 5.1, which most people's irm | iex runs in.
  InstallFrom $Older $winps
  $older = VersionOf
  if ($older -eq $want) { Fail "the older build reports $want too" }
  Pass "install.ps1 installs $older (Windows PowerShell)"

  InstallFrom $Release
  if ((VersionOf) -ne $want) { Fail "re-running install.ps1 left $(VersionOf)" }
  Pass "re-running install.ps1 upgrades $older to $want in place"

  if (-not (Test-Path (Join-Path $profileDir '.claude\skills\make-plan\SKILL.md'))) { Fail "the skills weren't installed" }
  Pass 'the skills are installed for Claude Code'
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User') -split ';'
  if (@($userPath | Where-Object { $_ -ieq $installDir }).Count -ne 1) { Fail 'the user PATH has the install folder not exactly once' }
  Pass 'the install folder is on the user PATH once'

  InstallFrom $Older | Out-Null
  $env:SPECTER_DOWNLOAD_URL = $Release
  & $bin update
  if ($LASTEXITCODE -ne 0) { Fail 'specter update' }
  if ((VersionOf) -ne $want) { Fail "specter update left $(VersionOf)" }
  Pass "specter update upgrades $older to $want in place (the running exe is renamed aside)"

  $again = & $bin update --json | ConvertFrom-Json
  if ($again.status -ne 'unchanged') { Fail 'a second update changed something' }
  Pass 'specter update again finds nothing newer'

  $env:SPECTER_DOWNLOAD_URL = $badUrl
  & $bin update
  if ($LASTEXITCODE -eq 0) { Fail 'specter update accepted a bad checksum' }
  if ((VersionOf) -ne $want) { Fail 'a refused update changed the binary' }
  Pass 'specter update refuses a bad checksum'
  Write-Host 'Install tests passed.'
} finally {
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
  Remove-Item Env:SPECTER_DOWNLOAD_URL -ErrorAction SilentlyContinue
}
