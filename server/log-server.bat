@echo off
chcp 65001 >nul
rem ดู log ของ PlanCost API แบบสด (ปิดหน้าต่างนี้ได้ API ยังทำงานต่อ)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0log-server.ps1"
