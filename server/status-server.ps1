# status-server.ps1 — ดูว่า API เปิดอยู่ไหม และเครื่องอื่นเข้าที่อยู่ไหน
. (Join-Path $PSScriptRoot 'server-common.ps1')
$e = Read-EnvFile; $port = Get-Port
Write-Host "HOST=$($e['HOST'])  PORT=$port  รหัสผ่าน: $(if ($e['API_PASSWORD']) { 'ตั้งแล้ว' } else { 'ยังไม่ตั้ง' })"
Write-Host "API: $(if (Test-Listening $port) { 'เปิดอยู่' } else { 'ไม่ได้เปิด' })"
Write-Host "เปิดเองตอนล็อกอิน: $(if (Test-Path -LiteralPath $StartupLink) { 'ใช่' } else { 'ไม่' })"
if ($e['HOST'] -eq '0.0.0.0') { Write-Host 'เครื่องอื่นเข้าที่:'; Get-LanUrls $port | ForEach-Object { Write-Host "   $_" } }
