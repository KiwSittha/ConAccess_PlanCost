# log-server.ps1 — แสดง log ของ PlanCost API แบบสด (เปิดด้วย log-server.bat)
# อ่านจาก logs\plancost-YYYY-MM-DD.log · ขึ้นวันใหม่ก็ตามไปไฟล์ใหม่เอง · ปิดหน้าต่างนี้ได้ API ยังทำงานต่อ
param([int]$Tail = 40)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { $Host.UI.RawUI.WindowTitle = 'PlanCost API - log' } catch {}
$logs = Join-Path (Split-Path $PSScriptRoot -Parent) 'logs'

function Show([string]$line) {
  if ($line -match '\[ERROR\]') { Write-Host $line -ForegroundColor Red }
  elseif ($line -match '\[WARN\]') { Write-Host $line -ForegroundColor Yellow }
  elseif ($line -match '=====') { Write-Host $line -ForegroundColor Cyan }
  else { Write-Host $line }
}

Write-Host "log ของ PlanCost API ($logs) — ปิดหน้าต่างนี้ได้ API ยังทำงานต่อ" -ForegroundColor DarkGray
Write-Host 'สีเหลือง = WARN (ควรดู), สีแดง = ERROR (มีปัญหา)' -ForegroundColor DarkGray
$file = $null; $pos = 0; $buf = ''; $waiting = $false
while ($true) {
  $today = Join-Path $logs ('plancost-{0}.log' -f (Get-Date -Format 'yyyy-MM-dd'))
  if ($today -ne $file -and (Test-Path -LiteralPath $today)) {
    $isFirst = ($null -eq $file)
    $file = $today; $buf = ''; $waiting = $false
    if ($isFirst) {
      Get-Content -LiteralPath $file -Tail $Tail -Encoding UTF8 | ForEach-Object { Show $_ }
      $pos = (Get-Item -LiteralPath $file).Length
    } else {
      Write-Host "----- วันใหม่: $file -----" -ForegroundColor DarkGray
      $pos = 0
    }
  }
  if ($file -and (Test-Path -LiteralPath $file)) {
    $len = (Get-Item -LiteralPath $file).Length
    if ($len -lt $pos) { $pos = 0 }
    if ($len -gt $pos) {
      $fs = [System.IO.File]::Open($file, 'Open', 'Read', 'ReadWrite')
      try {
        [void]$fs.Seek($pos, 'Begin')
        $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
        $buf += $sr.ReadToEnd()
        $pos = $fs.Position
      } finally { $fs.Dispose() }
      $parts = $buf -split "`n"
      $buf = $parts[-1]
      if ($parts.Count -gt 1) { foreach ($l in $parts[0..($parts.Count - 2)]) { Show $l.TrimEnd("`r") } }
    }
  } elseif (-not $file -and -not $waiting) {
    Write-Host 'ยังไม่มี log ของวันนี้ (API ยังไม่ได้เปิด?) — รออยู่ พอ API เปิดจะแสดงเอง' -ForegroundColor DarkGray
    $waiting = $true
  }
  Start-Sleep -Milliseconds 500
}
