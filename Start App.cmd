@echo off
title Service Dog Companion
cd /d "%~dp0"
echo Starting Service Dog Companion...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
echo.
echo The app has stopped. You can close this window.
pause
