$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $Root "dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$LauncherExe = Join-Path $Root "skyline-launcher.exe"
$WebViewDll = Join-Path $Root "WebView2Loader.dll"
if (-not (Test-Path $LauncherExe)) { throw "Missing $LauncherExe" }
if (-not (Test-Path $WebViewDll)) { throw "Missing $WebViewDll" }

$PayloadZip = Join-Path $DistDir "payload.zip"
Write-Host "Compressing payload -> $PayloadZip ..."
python -c "import zipfile, pathlib; root = pathlib.Path(r'$Root'); out = pathlib.Path(r'$PayloadZip'); zf = zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9); zf.write(root/'skyline-launcher.exe', 'skyline-launcher.exe'); zf.write(root/'WebView2Loader.dll', 'WebView2Loader.dll'); zf.close(); print(f'Payload size: {out.stat().st_size / (1024*1024):.2f} MB')"

$TargetDir = Join-Path $env:LOCALAPPDATA "mc-launcher-target"
$env:CARGO_TARGET_DIR = $TargetDir

Write-Host "Building skyline-installer (release)..."
Push-Location $PSScriptRoot
try {
    cargo build --release
} finally {
    Pop-Location
}

$Built = Join-Path $TargetDir "release\skyline-installer.exe"
if (-not (Test-Path $Built)) { throw "Built installer not found at $Built" }

$FinalSetup = Join-Path $DistDir "SkylineLauncher-Setup-0.3.1.exe"
Copy-Item -Force $Built $FinalSetup
$SizeMb = [math]::Round((Get-Item $FinalSetup).Length / 1MB, 2)
Write-Host "Created installer: $FinalSetup ($SizeMb MB)"
