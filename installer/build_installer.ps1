$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $Root "dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$LauncherExe = Join-Path $Root "skyline-launcher.exe"
$WebViewDll = Join-Path $Root "WebView2Loader.dll"
if (-not (Test-Path $LauncherExe)) { throw "Missing $LauncherExe" }
if (-not (Test-Path $WebViewDll)) { throw "Missing $WebViewDll" }

$TargetDir = Join-Path $env:LOCALAPPDATA "mc-launcher-target"
$env:CARGO_TARGET_DIR = $TargetDir

$PayloadZip = Join-Path $DistDir "payload.zip"
if (-not (Test-Path $PayloadZip)) {
    # Ensure placeholder exists for first-pass build.rs rerun check when building uninstaller
    python -c "import zipfile; zipfile.ZipFile(r'$PayloadZip', 'w').close()"
}

Write-Host "Building skyline-uninstall (release)..."
Push-Location $PSScriptRoot
try {
    cargo build --release --bin skyline-uninstall
} finally {
    Pop-Location
}
$UninstallExe = Join-Path $TargetDir "release\skyline-uninstall.exe"
if (-not (Test-Path $UninstallExe)) { throw "Built uninstaller not found at $UninstallExe" }

Write-Host "Compressing payload -> $PayloadZip ..."
python -c "import zipfile, pathlib; root = pathlib.Path(r'$Root'); out = pathlib.Path(r'$PayloadZip'); zf = zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9); zf.write(root/'skyline-launcher.exe', 'skyline-launcher.exe'); zf.write(root/'WebView2Loader.dll', 'WebView2Loader.dll'); zf.write(pathlib.Path(r'$UninstallExe'), 'skyline-uninstall.exe'); zf.close(); print(f'Payload size: {out.stat().st_size / (1024*1024):.2f} MB')"

Write-Host "Building skyline-installer (release)..."
Push-Location $PSScriptRoot
try {
    cargo build --release --bin skyline-installer
} finally {
    Pop-Location
}

$Built = Join-Path $TargetDir "release\skyline-installer.exe"
if (-not (Test-Path $Built)) { throw "Built installer not found at $Built" }

$FinalSetup = Join-Path $DistDir "SkylineLauncher-Setup-0.5.0.exe"
Copy-Item -Force $Built $FinalSetup
$SizeMb = [math]::Round((Get-Item $FinalSetup).Length / 1MB, 2)
Write-Host "Created installer: $FinalSetup ($SizeMb MB)"
