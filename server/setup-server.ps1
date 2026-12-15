# setup-server.ps1 — ตั้งเครื่องนี้เป็นเครื่องกลางของ PlanCost (เรียกจาก setup-server.bat)
. (Join-Path $PSScriptRoot 'server-common.ps1')

Write-Host ''
Write-Host '=== ตั้งเครื่องนี้เป็นเครื่องกลาง PlanCost ===' -ForegroundColor Cyan
Write-Host 'เครื่องอื่นในเครือข่ายจะเปิด PlanCost ผ่านเครื่องนี้ได้ (ต้องใส่รหัสผ่าน)'
Write-Host ''

# 1) รหัสผ่าน
$cur = (Read-EnvFile)['API_PASSWORD']
if ($cur) { Write-Host 'มีรหัสผ่านอยู่แล้ว — กด Enter เฉยๆ เพื่อใช้รหัสเดิม หรือพิมพ์รหัสใหม่' }
while ($true) {
  $s1 = Read-Host 'ตั้งรหัสผ่าน (อย่างน้อย 6 ตัว)' -AsSecureString
  $p1 = [System.Net.NetworkCredential]::new('', $s1).Password
  if (-not $p1 -and $cur) { $pw = $cur; break }
  if ($p1.Length -lt 6) { Write-Host 'สั้นเกินไป ลองใหม่' -ForegroundColor Yellow; continue }
  if ($p1 -match '[\r\n]') { Write-Host 'ห้ามมีขึ้นบรรทัดใหม่' -ForegroundColor Yellow; continue }
  if ($p1.Contains("'") -and $p1.Contains('"')) { Write-Host "ใช้ ' และ "" พร้อมกันไม่ได้ เลือกอย่างใดอย่างหนึ่ง" -ForegroundColor Yellow; continue }
  $p2 = [System.Net.NetworkCredential]::new('', (Read-Host 'พิมพ์รหัสผ่านอีกครั้ง' -AsSecureString)).Password
  if ($p1 -ne $p2) { Write-Host 'สองครั้งไม่ตรงกัน ลองใหม่' -ForegroundColor Yellow; continue }
  $pw = $p1; break
}

# 2) เปิดให้เครื่องอื่นเข้าถึง
Set-EnvValues @{ HOST = '0.0.0.0'; API_PASSWORD = (Quote-EnvValue $pw) }
$port = Get-Port
Write-Host "[1/4] บันทึกลง .env แล้ว (HOST=0.0.0.0, PORT=$port, API_PASSWORD=****)" -ForegroundColor Green

# 3) Firewall (ต้องสิทธิ์ผู้ดูแล — Windows จะถามยืนยัน)
Write-Host "[2/4] เปิด Windows Firewall พอร์ต $port (เครือข่ายในองค์กร/ส่วนตัว) — กด Yes ในหน้าต่างที่ Windows ถาม"
$args1 = "advfirewall firewall delete rule name=`"$RuleName`""
$args2 = "advfirewall firewall add rule name=`"$RuleName`" dir=in action=allow protocol=TCP localport=$port profile=private,domain"
try {
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList "/c netsh $args1 >nul & netsh $args2" -Verb RunAs -Wait -PassThru -WindowStyle Hidden
  if ($p.ExitCode -eq 0) { Write-Host '      เปิด Firewall แล้ว' -ForegroundColor Green }
  else { Write-Host "      เปิด Firewall ไม่สำเร็จ (code $($p.ExitCode))" -ForegroundColor Yellow }
} catch {
  Write-Host '      ข้ามการเปิด Firewall (ไม่ได้กด Yes) — เครื่องอื่นอาจเข้าไม่ได้ ให้รันไฟล์นี้ใหม่ภายหลัง' -ForegroundColor Yellow
}

# 4) เปิด API เองตอนล็อกอิน Windows
$vbs = Join-Path $PSScriptRoot 'start-server.vbs'
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut($StartupLink)
$lnk.TargetPath = "$env:WINDIR\System32\wscript.exe"
$lnk.Arguments = "`"$vbs`""
$lnk.WorkingDirectory = $Root
$lnk.Description = 'เปิด PlanCost API (เครื่องกลาง)'
$lnk.Save()
Write-Host '[3/4] ตั้งให้เปิด API เองทุกครั้งที่ล็อกอิน Windows แล้ว' -ForegroundColor Green

# 5) เปิด API ใหม่ด้วยค่าใหม่
Get-ServerProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800
Start-Process -FilePath "$env:WINDIR\System32\wscript.exe" -ArgumentList "`"$vbs`""
$ok = $false
for ($i = 0; $i -lt 30; $i++) { Start-Sleep -Seconds 1; if (Test-Listening $port) { $ok = $true; break } }
if ($ok) { Write-Host '[4/4] เปิด API แล้ว' -ForegroundColor Green }
else { Write-Host "[4/4] API ยังไม่ขึ้น — ดู logs\server.log" -ForegroundColor Yellow }

Write-Host ''
Write-Host 'เครื่องอื่นเปิดเบราว์เซอร์ไปที่:' -ForegroundColor Cyan
Get-LanUrls $port | ForEach-Object { Write-Host "   $_" -ForegroundColor White }
Write-Host 'แล้วใส่รหัสผ่านที่ตั้งไว้'
Write-Host ''
Write-Host 'หมายเหตุ: เครื่องนี้ต้องเปิดไว้และล็อกอินค้างไว้ (Excel ใช้สร้าง PDF)'
Write-Host 'หยุดชั่วคราว: stop-server.bat   ·   เลิกเป็นเครื่องกลาง: remove-server.bat'
