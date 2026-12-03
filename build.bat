@echo off
call npm --prefix "%~dp0ui" run build
if %errorlevel% neq 0 exit /b %errorlevel%
set CARGO_TARGET_DIR=%LOCALAPPDATA%\mc-launcher-target
cargo build --release
if %errorlevel% neq 0 exit /b %errorlevel%
copy /Y "%CARGO_TARGET_DIR%\release\skyline-launcher.exe" "%~dp0skyline-launcher.exe"
copy /Y "%CARGO_TARGET_DIR%\release\WebView2Loader.dll" "%~dp0WebView2Loader.dll"
echo Built: %~dp0skyline-launcher.exe
