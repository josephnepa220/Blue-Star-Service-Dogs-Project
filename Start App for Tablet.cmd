@echo off
title Service Dog Companion (tablet on Wi-Fi)
cd /d "%~dp0"
echo Starting Service Dog Companion so a tablet on the same Wi-Fi can open it...
echo If Windows Firewall asks, allow access on PRIVATE networks only.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Lan
echo.
echo The app has stopped. You can close this window.
pause
