# try-tunnel.ps1 — ลองเปิด PlanCost ให้คนนอกออฟฟิศเข้าผ่าน Cloudflare Quick Tunnel (ไม่ต้องมีโดเมน)
# ได้ที่อยู่ https://xxxx.trycloudflare.com (สุ่มใหม่ทุกครั้ง) · ใช้ทดลองเท่านั้น ปิดหน้าต่างนี้ = ปิดทางเข้า
. (Join-Path $PSScriptRoot 'server-common.ps1')
$ErrorActionPreference = 'Continue'

Write-Host ''
Write-Host '=== ลองเปิด PlanCost ผ่าน Cloudflare Quick Tunnel ===' -ForegroundColor Cyan
Write-Host 'คนที่อยู่ที่อื่นเปิดได้จากเบราว์เซอร์ ระหว่างที่หน้าต่างนี้เปิดอยู่'
Write-Host ''

# 1) หา cloudflared
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) {
  foreach ($c in @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")) {
    if ($c -and (Test-Path -LiteralPath $c)) { $cf = $c; break }
  }
}
if (-not $cf) {
  Write-Host 'ยังไม่มีโปรแกรม cloudflared ในเครื่องนี้' -ForegroundColor Yellow
  $ans = Read-Host 'ติดตั้งด้วย winget ตอนนี้เลยไหม (Y/N)'
  if ($ans -match '^[Yy]') {
    winget install --id Cloudflare.cloudflared -e --accept-package-agreements --accept-source-agreements
    Write-Host ''
    Write-Host 'ติดตั้งเสร็จแล้ว ปิดหน้าต่างนี้แล้วดับเบิลคลิก try-tunnel.bat ใหม่อีกครั้ง' -ForegroundColor Green
  } else {
    Write-Host 'ติดตั้งเองได้จาก https://developers.cloudflare.com/tunnel/downloads/ แล้วรันไฟล์นี้ใหม่'
  }
  return
}
$verText = (& $cf --version 2>&1 | Out-String)
$ver = if ($verText -match '(\d{4})\.(\d+)\.(\d+)') { [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])" } else { [version]'0.0.0' }
Write-Host "cloudflared: $ver"

# 2) ต้องมีรหัสผ่าน (คนจากอินเทอร์เน็ตต้องใส่รหัสเสมอ): ผู้ใช้รายคน (users.bat) หรือรหัสกลาง
$e = Read-EnvFile
$userCount = 0
$usersFile = Join-Path $Root 'users.json'
if (Test-Path -LiteralPath $usersFile) {
  try { $userCount = @((Get-Content -LiteralPath $usersFile -Raw -Encoding UTF8 | ConvertFrom-Json).users | Where-Object { -not $_.disabled }).Count } catch {}
}
if ($userCount -gt 0) { Write-Host "ผู้ใช้รายคน: $userCount คน (เพิ่ม/ลบได้ที่ users.bat)" -ForegroundColor Green }
elseif (-not $e['API_PASSWORD']) {
  Write-Host 'ยังไม่มีผู้ใช้และยังไม่ได้ตั้งรหัสกลาง — ต้องมีอย่างใดอย่างหนึ่งก่อนเปิดให้คนนอกเข้า' -ForegroundColor Yellow
  Write-Host '  แนะนำ: ปิดหน้าต่างนี้ แล้วเพิ่มผู้ใช้ทีละคนที่ users.bat (รู้ว่าใครแก้อะไร)'
  Write-Host '  หรือ: ตั้งรหัสกลางตอนนี้ (ทุกคนใช้รหัสเดียวกัน)'
  if ((Read-Host 'ตั้งรหัสกลางตอนนี้เลยไหม (Y/N)') -notmatch '^[Yy]') { return }
  while ($true) {
    $p1 = [System.Net.NetworkCredential]::new('', (Read-Host 'ตั้งรหัสผ่าน (อย่างน้อย 6 ตัว)' -AsSecureString)).Password
    if ($p1.Length -lt 6) { Write-Host 'สั้นเกินไป' -ForegroundColor Yellow; continue }
    if ($p1.Contains("'") -and $p1.Contains('"')) { Write-Host "ใช้ ' และ `" พร้อมกันไม่ได้" -ForegroundColor Yellow; continue }
    $p2 = [System.Net.NetworkCredential]::new('', (Read-Host 'พิมพ์อีกครั้ง' -AsSecureString)).Password
    if ($p1 -ne $p2) { Write-Host 'ไม่ตรงกัน' -ForegroundColor Yellow; continue }
    break
  }
  Set-EnvValues @{ API_PASSWORD = (Quote-EnvValue $p1) }
  Write-Host 'บันทึกรหัสผ่านลง .env แล้ว' -ForegroundColor Green
}

# 3) เปิด API ใหม่ (ให้ใช้รหัสผ่านและโค้ดล่าสุด)
$port = Get-Port
Get-ServerProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800
Start-Process -FilePath "$env:WINDIR\System32\wscript.exe" -ArgumentList "`"$(Join-Path $PSScriptRoot 'start-server.vbs')`""
$ok = $false
for ($i = 0; $i -lt 30; $i++) { Start-Sleep -Seconds 1; if (Test-Listening $port) { $ok = $true; break } }
if (-not $ok) { Write-Host 'เปิด API ไม่สำเร็จ ดู logs\server.log' -ForegroundColor Red; return }
Write-Host "API พร้อมที่ http://localhost:$port" -ForegroundColor Green

# 4) จำกัดอีเมลที่เข้าได้ (ไม่บังคับ)
Write-Host ''
Write-Host 'จำกัดให้เข้าได้เฉพาะอีเมลที่กำหนดไหม? คนที่เข้าจะต้องใส่อีเมล แล้วใส่รหัสที่ส่งไปทางอีเมลก่อน'
Write-Host '  ** ถ้าจะให้ใช้ผ่านโปรแกรม PlanCost.exe ให้กด Enter ข้ามไป — โปรแกรมผ่านด่านอีเมลไม่ได้ (ใช้ได้เฉพาะเบราว์เซอร์) **' -ForegroundColor Yellow
Write-Host '  พิมพ์อีเมล คั่นด้วยจุลภาค เช่น  somchai@gmail.com,suda@ekarat.co.th'
Write-Host '  หรือทั้งโดเมน เช่น  *@ekarat.co.th'
Write-Host '  กด Enter เฉยๆ = ไม่จำกัด (ยังต้องใส่รหัสผ่าน PlanCost)'
$mails = (Read-Host 'อีเมล').Trim()
# --protocol http2 = ส่งผ่าน TCP แทน UDP (QUIC) — บน Windows บางเครื่อง QUIC เจอ error
#   "wsasendto: ... lacked sufficient buffer space or because a queue was full" แล้วทางเข้าหลุดๆ ต่อๆ
$cfArgs = @('tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', "http://localhost:$port")
if ($mails) {
  if ($ver -lt [version]'2026.9.2') {
    Write-Host "cloudflared รุ่นนี้ ($ver) ยังจำกัดอีเมลไม่ได้ ต้องรุ่น 2026.9.2 ขึ้นไป — อัปเดตด้วย: winget upgrade Cloudflare.cloudflared" -ForegroundColor Yellow
    Write-Host 'ครั้งนี้เปิดแบบไม่จำกัดอีเมล (ยังต้องใส่รหัสผ่าน PlanCost)'
  } else {
    $cfArgs += @('--allowed-mail', ($mails -replace '\s', ''))
  }
}

# 5) แจ้งที่อยู่ใหม่ทางอีเมล (Outlook ในเครื่องนี้) — ตั้งผู้รับไว้ใน .env: NOTIFY_EMAILS=a@x.com,b@y.com
$notify = [string](Read-EnvFile)['NOTIFY_EMAILS']
Write-Host ''
if ($notify) {
  Write-Host "จะส่งอีเมลบอกที่อยู่ใหม่ (ผ่าน Outlook) ไปที่: $($notify -replace ',', ', ')"
  if (([string](Read-Host 'กด Enter = ส่งตามนี้ · พิมพ์ e = แก้รายชื่อผู้รับ')).Trim() -ieq 'e') { $notify = Edit-NotifyEmails }
} else {
  Write-Host 'ส่งอีเมลบอกที่อยู่ใหม่ให้คนที่ใช้งานอัตโนมัติไหม? (ใช้ Outlook ในเครื่องนี้ส่ง)'
  Write-Host '  ไม่ต้องการส่ง: พิมพ์ h เลย · แก้รายชื่อทีหลังได้ที่ server\mail-list.bat'
  $notify = Edit-NotifyEmails
}
$script:mailed = $false

Write-Host ''
Write-Host 'กำลังเปิดทางเข้า... มองหาบรรทัดที่มี  https://....trycloudflare.com  แล้วส่งที่อยู่นั้นให้คนที่จะใช้' -ForegroundColor Cyan
Write-Host '  ใช้กับ PlanCost.exe: เปิดโปรแกรม → วางที่อยู่นี้ในช่อง "ที่อยู่เครื่องกลาง" (ถ้าที่อยู่เปลี่ยน: เมนู ไฟล์ → ตั้งค่าเครื่องกลาง)' -ForegroundColor Cyan
Write-Host 'ปิดหน้าต่างนี้ (หรือกด Ctrl+C) = ปิดทางเข้าทันที · ที่อยู่จะเปลี่ยนทุกครั้งที่เปิดใหม่' -ForegroundColor Cyan
Write-Host ''
& $cf @cfArgs 2>&1 | ForEach-Object {
  $line = "$_"
  if ($line -match '(https://[a-z0-9-]+\.trycloudflare\.com)') {
    Write-Host ''
    $tunnelUrl = $Matches[1]
    Write-Host "   ที่อยู่สำหรับส่งให้คนอื่น:  $tunnelUrl" -ForegroundColor Green
    try { Set-Clipboard -Value $tunnelUrl; Write-Host '   (คัดลอกไว้ในคลิปบอร์ดแล้ว กด Ctrl+V วางได้เลย)' } catch {}
    try { New-Item -ItemType Directory -Force (Join-Path $Root 'logs') | Out-Null; [System.IO.File]::WriteAllText((Join-Path $Root 'logs\tunnel-url.txt'), $tunnelUrl) } catch {}
    if ($notify -and -not $script:mailed) {
      $script:mailed = $true
      Write-Host '   กำลังส่งอีเมลผ่าน Outlook...'
      $r = Send-PlanCostMail $notify 'PlanCost: ที่อยู่ใหม่สำหรับเข้าใช้งาน' (TunnelMailHtml $tunnelUrl)
      if ($r.ok) { Write-Host "   ✓ ส่งอีเมลแล้ว — $($r.message)" -ForegroundColor Green }
      else { Write-Host "   ✗ ส่งอีเมลไม่ได้ — $($r.message) (ส่งที่อยู่ให้เองจากคลิปบอร์ด)" -ForegroundColor Yellow }
    }
    Write-Host ''
  } elseif ($line -match 'ERR|error') { Write-Host $line -ForegroundColor Yellow }
}
