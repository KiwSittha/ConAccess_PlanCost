@echo off
chcp 65001 >nul
cd /d "%~dp0.."
if not exist logs mkdir logs
powershell -NoProfile -ExecutionPolicy Bypass -Command ". '%~dp0server-common.ps1'; if (Test-Listening (Get-Port)) { exit 1 } else { exit 0 }"
if errorlevel 1 exit /b 0
node start-api.js >> logs\server.log 2>&1
