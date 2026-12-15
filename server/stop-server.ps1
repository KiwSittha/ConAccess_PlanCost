# stop-server.ps1 — หยุด API ชั่วคราว (ล็อกอินครั้งหน้าจะเปิดเองอีก)
. (Join-Path $PSScriptRoot 'server-common.ps1')
$list = @(Get-ServerProcesses)
$list | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if ($list.Count) { Write-Host "หยุด API แล้ว ($($list.Count) process)" -ForegroundColor Green } else { Write-Host 'API ไม่ได้เปิดอยู่' }
