# Install or upgrade Specter on Windows:
#
#   irm https://github.com/tbattistel/Specter/releases/latest/download/install.ps1 | iex
#
# A version can be set with SPECTER_VERSION, for example a release candidate:
#
#   $env:SPECTER_VERSION = 'v0.1.0-rc.1'; irm https://github.com/tbattistel/Specter/releases/download/v0.1.0-rc.1/install.ps1 | iex
#
# It downloads the Windows binary, checks it against the release's SHA256SUMS, puts it in
# %LOCALAPPDATA%\Programs\specter (or SPECTER_INSTALL_DIR), adds that folder to your user
# PATH if needed, and installs the skills for Claude Code, Cursor and Codex. Running it
# again upgrades.
#
# Other settings: SPECTER_DOWNLOAD_URL (a folder holding the release files, instead of
# GitHub), SPECTER_NO_MODIFY_PATH=1 (don't change your PATH), SPECTER_NO_SKILLS=1.
param([string]$Version = $env:SPECTER_VERSION)

function Install-Specter {
  param([string]$Version)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  # Windows PowerShell 5.1 may not offer TLS 1.2 by default.
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = 'tbattistel/Specter'
  if (-not $Version) { $Version = 'latest' }
  $installDir = if ($env:SPECTER_INSTALL_DIR) { $env:SPECTER_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\specter' }

  # Windows on Arm runs the x64 binary under emulation.
  $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  if ($cpu -ne 'AMD64' -and $cpu -ne 'ARM64') { throw "no Specter binary is published for Windows on $cpu." }
  $asset = 'specter-windows-x64.exe'

  if ($env:SPECTER_DOWNLOAD_URL) {
    $base = $env:SPECTER_DOWNLOAD_URL.TrimEnd('/')
  } elseif ($Version -eq 'latest') {
    $base = "https://github.com/$repo/releases/latest/download"
  } else {
    if (-not $Version.StartsWith('v')) { $Version = "v$Version" }
    $base = "https://github.com/$repo/releases/download/$Version"
  }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("specter-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "Downloading $asset from $base"
    $sumsFile = Join-Path $tmp 'SHA256SUMS'
    $exeFile = Join-Path $tmp $asset
    Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sumsFile
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $exeFile

    $expected = $null
    foreach ($line in Get-Content $sumsFile) {
      if ($line -match '^([0-9a-fA-F]{64})\s+\*?(\S+)\s*$' -and $Matches[2] -eq $asset) { $expected = $Matches[1].ToLower(); break }
    }
    if (-not $expected) { throw "SHA256SUMS has no entry for $asset." }
    $actual = (Get-FileHash -Algorithm SHA256 -Path $exeFile).Hash.ToLower()
    if ($actual -ne $expected) {
      throw "checksum mismatch for $asset (expected $expected, got $actual). Nothing was installed."
    }
    Write-Host 'Checksum OK'

    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
    $target = Join-Path $installDir 'specter.exe'
    $old = "$target.old"
    $previous = $null
    if (Test-Path $target) {
      try { $previous = & $target --version 2>$null } catch { $previous = $null }
    }
    if (Test-Path $old) { Remove-Item -Force $old -ErrorAction SilentlyContinue }
    # A running specter.exe can't be overwritten, but it can be renamed out of the way.
    if (Test-Path $target) { Move-Item -Force $target $old }
    try {
      Copy-Item -Force $exeFile $target
    } catch {
      if (Test-Path $old) { Move-Item -Force $old $target }
      throw
    }
    if (Test-Path $old) { Remove-Item -Force $old -ErrorAction SilentlyContinue }

    $current = (& $target --version)
    if ($LASTEXITCODE -ne 0) { throw "the installed binary didn't run: $target" }
    if ($previous -and $previous -ne $current) {
      Write-Host "Upgraded $previous to $current in $target"
    } else {
      Write-Host "Installed $current in $target"
    }

    # PATH: the user PATH for new terminals, and this session's.
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts = @($userPath -split ';' | Where-Object { $_ })
    if (-not ($parts | Where-Object { $_.TrimEnd('\') -ieq $installDir.TrimEnd('\') })) {
      if ($env:SPECTER_NO_MODIFY_PATH -ne '1') {
        [Environment]::SetEnvironmentVariable('Path', (@($parts) + $installDir) -join ';', 'User')
        Write-Host "Added $installDir to your user PATH. Open a new terminal to use specter."
      } else {
        Write-Host "Add $installDir to your PATH to use specter."
      }
    }
    if (-not (($env:Path -split ';') | Where-Object { $_.TrimEnd('\') -ieq $installDir.TrimEnd('\') })) {
      $env:Path = "$installDir;$env:Path"
    }

    if ($env:SPECTER_NO_SKILLS -ne '1') {
      $agentDirs = '.claude', '.cursor', '.codex' | ForEach-Object { Join-Path $HOME $_ }
      if ($agentDirs | Where-Object { Test-Path $_ }) {
        Write-Host 'Installing the skills'
        & $target install-skills
        if ($LASTEXITCODE -ne 0) { Write-Host 'note: installing the skills failed; run "specter install-skills" later.' }
      } else {
        Write-Host 'No Claude Code, Cursor or Codex found. Run "specter install-skills" after installing one.'
      }
    }
    Write-Host 'Done. Run "specter --help" to get started.'
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}

# A function, not the script body, so that a failure under `irm | iex` doesn't close the
# window: errors are reported and the shell stays open.
try {
  Install-Specter -Version $Version
} catch {
  Write-Host "specter install: $($_.Exception.Message)" -ForegroundColor Red
  # Exit with an error when run as a script file; under iex just stop.
  if ($MyInvocation.MyCommand.Path) { exit 1 }
}
