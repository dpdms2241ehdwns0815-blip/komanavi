<#
.SYNOPSIS
    Build standalone Windows executable `KomaNaviCrawler.exe` using PyInstaller.

.DESCRIPTION
    1. Checks Python 3.11+ availability.
    2. Creates/reuses isolated virtual environment `desktop_crawler\.venv` and installs `requirements_desktop.txt`.
    3. Converts `assets\icon-only.png` into multi-resolution `desktop_crawler\assets\app_icon.ico` (16..256px).
    4. Runs PyInstaller (`--onedir` by default, or `--onefile` with `-OneFile`) with `--noconsole`,
       bundling `customtkinter`, `playwright`, `google.genai`, `scripts/`, and `desktop_crawler/assets/`.
    5. Optional `-IncludeEnv`: copies workspace `.env` into the built dist folder as `studio_seed.env`
       so another Windows PC launches with ZERO manual first-time key entry (auto-encrypted into DPAPI).
    6. Optional `-BundleBrowser`: installs Playwright Chromium into `<dist>\browsers\` for offline portability.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File desktop_crawler\build_exe.ps1
    powershell -ExecutionPolicy Bypass -File desktop_crawler\build_exe.ps1 -IncludeEnv
    powershell -ExecutionPolicy Bypass -File desktop_crawler\build_exe.ps1 -IncludeEnv -BundleBrowser
#>

param(
    [switch]$OneFile,
    [switch]$BundleBrowser,
    [switch]$IncludeEnv,
    [switch]$SkipVenvInstall,
    [string]$DistRoot = "dist"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
Set-Location $RepoRoot

Write-Host "=== KomaNavi Crawler Studio — Windows EXE Builder ===" -ForegroundColor Cyan
Write-Host "RepoRoot: $RepoRoot"

# 1. Verify Python 3.11+
$PyCmd = Get-Command python -ErrorAction Stop
$PyVer = & $PyCmd.Source -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}'); raise SystemExit(0 if sys.version_info >= (3, 11) else 1)"
if ($LASTEXITCODE -ne 0) {
    throw "Python 3.11+ is required (found: $PyVer)"
}
Write-Host "[1/6] Python verified: $PyVer" -ForegroundColor Green

# 2. Setup desktop_crawler\.venv
$VenvDir = Join-Path $ScriptDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "[2/6] Creating build virtual environment at $VenvDir ..."
    & $PyCmd.Source -m venv $VenvDir
    if ($LASTEXITCODE -ne 0) { throw "Failed to create venv at $VenvDir" }
} else {
    Write-Host "[2/6] Reusing existing build venv: $VenvDir" -ForegroundColor Green
}

if (-not $SkipVenvInstall) {
    Write-Host "[3/6] Installing desktop packaging dependencies (requirements_desktop.txt)..."
    & $VenvPython -m pip install --upgrade pip --quiet
    & $VenvPython -m pip install -r (Join-Path $ScriptDir "requirements_desktop.txt") --quiet
    if ($LASTEXITCODE -ne 0) { throw "pip install failed for requirements_desktop.txt" }
} else {
    Write-Host "[3/6] Skipping pip install (-SkipVenvInstall)" -ForegroundColor Yellow
}

# 3. Convert assets\icon-only.png -> desktop_crawler\assets\app_icon.ico
$SrcIcon = Join-Path $RepoRoot "assets\icon-only.png"
$AssetsOutDir = Join-Path $ScriptDir "assets"
$OutIco = Join-Path $AssetsOutDir "app_icon.ico"
New-Item -ItemType Directory -Force -Path $AssetsOutDir | Out-Null

if (Test-Path $SrcIcon) {
    Write-Host "[4/6] Generating multi-resolution icon ($OutIco)..."
    $IconScript = @"
from PIL import Image
img = Image.open(r'$SrcIcon').convert('RGBA')
img.save(r'$OutIco', format='ICO', sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
print('ICON_OK', r'$OutIco')
"@
    & $VenvPython -c $IconScript
    if ($LASTEXITCODE -ne 0) { throw "Icon conversion failed" }
} else {
    Write-Warning "Icon source not found at $SrcIcon; continuing without custom icon."
}

# 4. Run PyInstaller
Write-Host "[5/6] Running PyInstaller build (OneFile=$($OneFile.IsPresent))..."
$ModeFlag = if ($OneFile) { "--onefile" } else { "--onedir" }

$DistRootPath = if ([System.IO.Path]::IsPathRooted($DistRoot)) { $DistRoot } else { Join-Path $RepoRoot $DistRoot }

$PyInstallerArgs = @(
    "-m", "PyInstaller",
    $ModeFlag,
    "--noconsole",
    "--noconfirm",
    "--clean",
    "--distpath", $DistRootPath,
    "--name", "KomaNaviCrawler",
    "--collect-all", "customtkinter",
    "--collect-all", "playwright",
    "--collect-submodules", "google.genai",
    "--hidden-import", "desktop_crawler._frozen_imports",
    "--add-data", "scripts;scripts",
    "--add-data", "desktop_crawler\assets;assets",
    "--exclude-module", "desktop_crawler.tests"
)
foreach ($SeedDataFile in @("data\blocked_univs.json", "data\studio_thresholds.json", "data\selector_overrides.json")) {
    $FullSeedData = Join-Path $RepoRoot $SeedDataFile
    if (Test-Path $FullSeedData) {
        $PyInstallerArgs += @("--add-data", "$SeedDataFile;seed_data")
    }
}
if (Test-Path $OutIco) {
    $PyInstallerArgs += @("--icon", $OutIco)
}
$PyInstallerArgs += "desktop_crawler\main.py"

& $VenvPython @PyInstallerArgs
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller build failed with exit code $LASTEXITCODE"
}

$DistTargetDir = if ($OneFile) { $DistRootPath } else { Join-Path $DistRootPath "KomaNaviCrawler" }
$BuiltExe = Join-Path $DistTargetDir "KomaNaviCrawler.exe"
if (-not (Test-Path $BuiltExe)) {
    throw "Expected executable not found at $BuiltExe"
}

# 5. Optional -IncludeEnv (zero-typing portability for other Windows PCs)
if ($IncludeEnv) {
    $EnvSrc = Join-Path $RepoRoot ".env"
    if (-not (Test-Path $EnvSrc)) {
        $EnvSrc = Join-Path $RepoRoot ".env.local"
    }
    if (Test-Path $EnvSrc) {
        $SeedDest = Join-Path $DistTargetDir "studio_seed.env"
        Copy-Item -Path $EnvSrc -Destination $SeedDest -Force
        Write-Host "[OPT] Seeded $SeedDest for zero-typing portability on other Windows PCs (NEVER commit dist/ to git!)." -ForegroundColor Yellow
    } else {
        Write-Warning "-IncludeEnv was specified, but neither .env nor .env.local exists in $RepoRoot"
    }
}

# 6. Optional -BundleBrowser (bundle Playwright Chromium inside dist\KomaNaviCrawler\browsers)
if ($BundleBrowser) {
    $BrowsersDir = Join-Path $DistTargetDir "browsers"
    New-Item -ItemType Directory -Force -Path $BrowsersDir | Out-Null
    Write-Host "[OPT] Bundling Playwright Chromium into $BrowsersDir ..."
    $env:PLAYWRIGHT_BROWSERS_PATH = $BrowsersDir
    & $VenvPython -m playwright install chromium
    if ($LASTEXITCODE -ne 0) { throw "Failed to bundle Playwright Chromium" }
}

$ExeInfo = Get-Item $BuiltExe
Write-Host "[6/6] Build succeeded!" -ForegroundColor Green
Write-Host ("  EXE Path : {0} ({1:N2} MB)" -f $ExeInfo.FullName, ($ExeInfo.Length / 1MB))
Write-Host "  Dist Dir : $DistTargetDir"
