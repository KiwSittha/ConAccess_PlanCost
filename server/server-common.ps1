# server-common.ps1 — ใช้ร่วมกันโดยสคริปต์ในโฟลเดอร์ server
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$Root = Split-Path -Parent $PSScriptRoot           # โฟลเดอร์ BackendAccess
$EnvFile = Join-Path $Root '.env'
$StartupFolder = [Environment]::GetFolderPath('Startup')
$StartupLink = if ($StartupFolder) { Join-Path $StartupFolder 'PlanCost API.lnk' } else { '' }
$RuleName = 'PlanCost API'

function Read-EnvFile {
  $map = [ordered]@{}
  if (Test-Path -LiteralPath $EnvFile) {
    foreach ($line in [System.IO.File]::ReadAllLines($EnvFile, [System.Text.Encoding]::UTF8)) {
      if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
        $v = $Matches[2].Trim()
        if ($v.Length -ge 2 -and (($v[0] -eq "'" -and $v[-1] -eq "'") -or ($v[0] -eq '"' -and $v[-1] -eq '"'))) { $v = $v.Substring(1, $v.Length - 2) }
        $map[$Matches[1]] = $v
      }
    }
  }
  return $map
}

# แก้/เพิ่มค่าใน .env โดยไม่แตะบรรทัดอื่น (เขียน UTF-8 ไม่มี BOM)
function Set-EnvValues([hashtable]$values) {
  $lines = New-Object System.Collections.Generic.List[string]
  if (Test-Path -LiteralPath $EnvFile) { $lines.AddRange([string[]][System.IO.File]::ReadAllLines($EnvFile, [System.Text.Encoding]::UTF8)) }
  foreach ($k in $values.Keys) {
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match "^\s*$k\s*=") { $lines[$i] = "$k=$($values[$k])"; $found = $true }
    }
    if (-not $found) { $lines.Add("$k=$($values[$k])") }
  }
  [System.IO.File]::WriteAllLines($EnvFile, $lines, [System.Text.UTF8Encoding]::new($false))
}

# ใส่เครื่องหมายคำพูดให้ค่าที่มีอักขระพิเศษ (dotenv ตัดข้อความหลัง # ถ้าไม่ใส่)
function Quote-EnvValue([string]$v) {
  if ($v -notmatch "'") { return "'$v'" }
  return '"' + $v + '"'
}

function Get-Port { $p = (Read-EnvFile)['PORT']; if ($p -match '^\d+$') { [int]$p } else { 8000 } }

function Get-ServerProcesses {
  # server.js ของโฟลเดอร์นี้ (start-api.js เปิดด้วย path เต็ม) + process แม่ที่เป็น start-api.js
  $all = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'")
  $srv = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Root) -and $_.CommandLine -match 'server\.js' })
  $parents = @($all | Where-Object { $p = $_; $_.CommandLine -match 'start-api\.js' -and ($srv | Where-Object { $_.ParentProcessId -eq $p.ProcessId }) })
  return @($parents) + @($srv)
}

function Test-Listening([int]$port) {
  try { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop) } catch { return $false }
}

function Get-LanUrls([int]$port) {
  Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
    ForEach-Object { "http://$($_.IPAddress):$port/" }
}

# ส่งอีเมลผ่าน Outlook ที่ลงในเครื่องนี้ (ใช้บัญชีที่ล็อกอิน Outlook อยู่ ไม่ต้องเก็บรหัสผ่านอีเมล)
# ใช้ได้กับ Outlook แบบคลาสสิก (Microsoft 365 / Office 2016+) — "Outlook ใหม่" (new Outlook) สั่งจากสคริปต์ไม่ได้
# คืน @{ ok = $true/$false; message = '...' }
function Send-PlanCostMail([string]$to, [string]$subject, [string]$html) {
  $list = ($to -split '[,;\s]+' | Where-Object { $_ -match '^[^@\s]+@[^@\s]+\.[^@\s]+$' })
  if (-not $list) { return @{ ok = $false; message = 'ไม่มีอีเมลผู้รับที่ถูกต้อง' } }
  $wasRunning = [bool](Get-Process OUTLOOK -ErrorAction SilentlyContinue)
  try { $ol = New-Object -ComObject Outlook.Application }
  catch { return @{ ok = $false; message = 'เปิด Outlook ไม่ได้ (ต้องเป็น Outlook แบบคลาสสิกที่ตั้งบัญชีอีเมลไว้แล้ว)' } }
  try {
    $m = $ol.CreateItem(0)
    $m.To = ($list -join ';')
    $m.Subject = $subject
    $m.HTMLBody = $html
    $m.Send()
    try { $ol.Session.SendAndReceive($false) } catch {}
    # Outlook ไม่ได้เปิดอยู่ก่อน → รอให้ส่งออกจาก Outbox ก่อนปล่อย ไม่อย่างนั้นอีเมลค้างจนเปิด Outlook ครั้งหน้า
    if (-not $wasRunning) {
      $outbox = $ol.Session.GetDefaultFolder(4)
      for ($i = 0; $i -lt 30 -and $outbox.Items.Count -gt 0; $i++) { Start-Sleep -Seconds 1 }
    }
    return @{ ok = $true; message = "ส่งถึง $($list -join ', ')" }
  } catch {
    return @{ ok = $false; message = "ส่งไม่สำเร็จ: $($_.Exception.Message)" }
  } finally {
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($ol) } catch {}
  }
}

# ถามอีเมลผู้รับทีละคน · พิมพ์ h เมื่อพอ · คืนรายชื่อคั่นด้วยจุลภาค ('' = ไม่มีผู้รับ)
function Read-EmailList([string[]]$start = @()) {
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($e in $start) { if ($e -and -not ($list | Where-Object { $_ -ieq $e })) { $list.Add($e) } }
  if ($list.Count) { Write-Host "  มีอยู่แล้ว $($list.Count) คน: $($list -join ', ')" }
  Write-Host '  พิมพ์อีเมลทีละคนแล้วกด Enter · พิมพ์ h เมื่อพอแล้ว' -ForegroundColor Cyan
  Write-Host '  เอาคนออก: พิมพ์ - ตามด้วยอีเมล เช่น -somchai@ekarat.co.th · ล้างทั้งหมด: พิมพ์ -all'
  while ($true) {
    $s = ([string](Read-Host "  อีเมลคนที่ $($list.Count + 1) (h = พอ)")).Trim()
    if ($s -ieq 'h') { break }
    if (-not $s) { continue }
    if ($s -ieq '-all') { $list.Clear(); Write-Host '    ล้างรายชื่อแล้ว'; continue }
    if ($s.StartsWith('-')) {
      $x = $s.Substring(1).Trim()
      $hit = @($list | Where-Object { $_ -ieq $x })
      if ($hit.Count) { [void]$list.Remove($hit[0]); Write-Host "    - เอา $x ออกแล้ว" } else { Write-Host "    ไม่มี $x ในรายชื่อ" -ForegroundColor Yellow }
      continue
    }
    foreach ($e in ($s -split '[,;\s]+' | Where-Object { $_ })) {
      if ($e -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { Write-Host "    '$e' ไม่ใช่อีเมล ลองพิมพ์ใหม่" -ForegroundColor Yellow; continue }
      if ($list | Where-Object { $_ -ieq $e }) { Write-Host "    $e มีในรายชื่อแล้ว"; continue }
      $list.Add($e); Write-Host "    + $e" -ForegroundColor Green
    }
  }
  if ($list.Count) { Write-Host "  ผู้รับ $($list.Count) คน: $($list -join ', ')" -ForegroundColor Green } else { Write-Host '  ไม่มีผู้รับ (ไม่ส่งอีเมล)' }
  return ($list -join ',')
}

# แก้รายชื่อผู้รับอีเมลแจ้งที่อยู่ (NOTIFY_EMAILS ใน .env) แล้วบันทึก · คืนรายชื่อใหม่
function Edit-NotifyEmails {
  $cur = [string](Read-EnvFile)['NOTIFY_EMAILS']
  $new = Read-EmailList @($cur -split '[,;\s]+' | Where-Object { $_ })
  Set-EnvValues @{ NOTIFY_EMAILS = $new }
  if ($new) { Write-Host '  บันทึกไว้ใน .env แล้ว ครั้งหน้าส่งให้เองไม่ต้องถาม' -ForegroundColor Green }
  return $new
}

function TunnelMailHtml([string]$url) {
  $when = Get-Date -Format 'dd/MM/yyyy HH:mm'
  return @"
<div style="font-family:'Leelawadee UI',Tahoma,sans-serif;font-size:14px;color:#1F2933">
<p><b>PlanCost: ที่อยู่สำหรับเข้าใช้งานจากนอกออฟฟิศเปลี่ยนแล้ว</b> ($when)</p>
<p style="font-size:16px"><a href="$url">$url</a></p>
<p><b>ใช้กับโปรแกรม PlanCost.exe:</b> เมนู <b>ไฟล์ → ตั้งค่าเครื่องกลาง…</b> → วางที่อยู่ข้างบน → ทดสอบการเชื่อมต่อ → บันทึกและเข้าใช้<br>
<b>ใช้กับเบราว์เซอร์:</b> คลิกลิงก์ข้างบน แล้วใส่ชื่อผู้ใช้/รหัสผ่าน</p>
<p style="color:#616E7C;font-size:12px">ส่งอัตโนมัติจากเครื่องกลาง PlanCost · ที่อยู่นี้ใช้ได้จนกว่าเครื่องกลางจะเปิดทางเข้าใหม่</p>
</div>
"@
}
