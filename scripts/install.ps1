# OceanDive one-line installer for Windows 10/11 (PowerShell)
# Installs OceanDive locally, enables Antigravity Desktop / DSH Desktop 1-click
# subscription reuse (no API key needed), with zero compilation required on Windows.
$ErrorActionPreference = "Stop"

$RepoUrl = "https://github.com/Kirakila7/dsh-oceandive.git"
$InstallDir = if ($env:OCEANDIVE_HOME) { $env:OCEANDIVE_HOME } else { Join-Path $HOME ".oceandive\app" }

Write-Host "Installing OceanDive Live for Windows..." -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js 22+ is required. Install from https://nodejs.org (or run: winget install OpenJS.NodeJS.LTS)."
  exit 1
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Error "Git is required. Install via: winget install Git.Git"
  exit 1
}

$Parent = Split-Path -Parent $InstallDir
if (-not (Test-Path $Parent)) { New-Item -ItemType Directory -Path $Parent -Force | Out-Null }

if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Host "Updating existing OceanDive installation in $InstallDir..."
  git -C $InstallDir pull --ff-only
} else {
  git clone --depth 1 $RepoUrl $InstallDir
}

Write-Host "Enabling 1-click subscription reuse for Antigravity Desktop & DSH Desktop..." -ForegroundColor Cyan
node (Join-Path $InstallDir "bin\oceandive.js") enable all

Write-Host ""
Write-Host "OceanDive Live is ready on Windows!" -ForegroundColor Green
Write-Host "  - Antigravity Desktop: Customizations -> Plugins -> OceanDive Live (reuses your subscription, 0 API key)"
Write-Host "  - DSH Desktop: Plugins -> Built-in plugin settings -> Computer use"
Write-Host "  - Launch Zero-Key Demo Studio: node `"$InstallDir\bin\oceandive.js`" demo"
