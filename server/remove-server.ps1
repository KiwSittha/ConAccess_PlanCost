# remove-server.ps1 — เลิกใช้เครื่องนี้เป็นเครื่องกลาง (กลับไปใช้ได้เฉพาะเครื่องนี้)
. (Join-Path $PSScriptRoot 'server-common.ps1')
Get-ServerProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path -LiteralPath $StartupLink) { Remove-Item -LiteralPath $StartupLink -Force }
Set-EnvValues @{ HOST = '127.0.0.1' }
Write-Host 'หยุด API, ยกเลิกเปิดเองตอนล็อกอิน, ตั้ง HOST=127.0.0.1 แล้ว (รหัสผ่านใน .env ยังอยู่)' -ForegroundColor Green
Write-Host 'ลบกฎ Firewall — กด Yes ในหน้าต่างที่ Windows ถาม'
try {
  Start-Process -FilePath 'netsh.exe' -ArgumentList "advfirewall firewall delete rule name=`"$RuleName`"" -Verb RunAs -Wait -WindowStyle Hidden
  Write-Host 'ลบกฎ Firewall แล้ว' -ForegroundColor Green
} catch { Write-Host 'ข้ามการลบกฎ Firewall' -ForegroundColor Yellow }
