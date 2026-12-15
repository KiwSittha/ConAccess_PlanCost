# excel-worker.ps1 — เปิด Excel ค้างไว้ให้สร้าง PDF เร็วขึ้น (ปุ่ม "เปิด Excel ค้างไว้" ในโปรแกรม)
#
# เรียกจาก excel/warm.js เท่านั้น:
#   powershell -NoProfile -ExecutionPolicy Bypass -File excel-worker.ps1 -Template <ไฟล์ .xlsm ต้นฉบับ> -WorkDir <โฟลเดอร์ชั่วคราว>
#
# ทำงานอย่างไร:
#   - เปิด Excel หนึ่งตัว (ซ่อนไว้) แล้วเปิดสำเนาไฟล์ .xlsm รอไว้ล่วงหน้า → พิมพ์ READY
#   - รับงานทางบรรทัด stdin: path ของ job.json (รูปแบบเดียวกับ render-pdf.ps1) → เขียนค่า คำนวณ ตรวจ export
#     → เขียนผลลง result → พิมพ์ DONE → ปิดสำเนาไฟล์นั้นทิ้ง (ไม่บันทึก) แล้วเปิดสำเนาใหม่รองานถัดไป → READY
#     ทุกงานจึงได้ไฟล์สะอาดเหมือนเปิดใหม่ทุกครั้ง ผล PDF เหมือนเดิม แค่ไม่ต้องรอเปิด Excel/ไฟล์
#   - ได้บรรทัด quit หรือ stdin ปิด (โปรแกรม API ปิด) → ปิด Excel แล้วออก
#
# ส่วนเขียนค่า/ตรวจ/export ต้องทำเหมือน render-pdf.ps1 — ถ้าแก้ที่หนึ่งให้แก้อีกที่ด้วย

param(
  [Parameter(Mandatory = $true)][string]$Template,
  [Parameter(Mandatory = $true)][string]$WorkDir
)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Say($msg) { [Console]::Out.WriteLine($msg); [Console]::Out.Flush() }

# จัดหน้ากระดาษตอน export PDF (แก้เฉพาะสำเนาไฟล์ที่ใช้พิมพ์ ไฟล์แม่แบบไม่ถูกแก้)
#   - ในแม่แบบขอบซ้ายกว้าง ~2 ซม. แต่ขอบขวา/ล่างแทบเป็น 0 → ตารางชิดขวา และพิมพ์จริงเส้นขอบตกกระดาษ
#   - และบรรทัดท้ายหน้า 1 (EN-F-033 ... 1/2) ตกไปหน้า 2
#   - ทำให้: ตารางกลางหน้า, ขอบทุกด้านอย่างน้อย 0.5 ซม., ย่อตาราง $scalePct % ของขนาดเดิม, ขึ้นหน้า 2 ที่ breakRow
#   - fitWidth: ชีตที่แม่แบบตั้งเป็น % ตายตัว (ใบการผลิต) เปลี่ยนเป็น "พอดีความกว้าง 1 หน้า" แบบใบต้นทุน
#     ตารางทั้งสองใบจะกว้างเท่ากันบนกระดาษ · printArea: กำหนดช่วงพิมพ์ ไม่ให้คอลัมน์ว่างด้านขวาทำให้ตารางถูกย่อ
function Center-Page($sheet, $scalePct, $baseZoom, $breakRow, $fitWidth, $printArea) {
  $ps = $sheet.PageSetup
  if ($printArea) { $ps.PrintArea = $printArea }
  $minMargin = 14.2                   # ขอบอย่างน้อย 0.5 ซม. ทุกด้าน (เครื่องพิมพ์ส่วนใหญ่พิมพ์ชิดกว่านี้ไม่ได้ เส้นขอบจะหาย)
  $f = [Math]::Min(1.0, [Math]::Max(0.6, [double]$scalePct / 100))

  $pageW = 595.3                      # A4 (แม่แบบใช้ A4 ทั้งสองชีต)
  $zoom = $ps.Zoom
  if ($fitWidth -and -not ($zoom -is [bool])) {
    $ps.Zoom = $false                 # ปิด % → ใช้แบบพอดีหน้า (ตั้ง FitToPagesWide/Tall ด้านล่าง)
    $zoom = $false
  }
  $lr = [double]$ps.LeftMargin + [double]$ps.RightMargin
  if ($zoom -is [bool]) {
    # ชีตแบบ "พอดีความกว้าง 1 หน้า" (ใบต้นทุน): Excel ไม่ยอมเปลี่ยนเป็น % → ย่อด้วยการเพิ่มขอบซ้าย-ขวาให้เท่ากัน
    # ความกว้างที่พิมพ์ได้แคบลงตาม $f แล้ว Excel ย่อตารางให้พอดีเอง
    $half = [Math]::Max($minMargin, ($lr + ($pageW - $lr) * (1 - $f)) / 2)
    $ps.LeftMargin = $half
    $ps.RightMargin = $half
    $ps.FitToPagesWide = 1
    $ps.FitToPagesTall = $false
  } else {
    # ชีตแบบกำหนด % (ใบการผลิต): ย่อ % ตรงๆ แล้วแบ่งขอบซ้าย-ขวาเท่ากัน
    $half = [Math]::Max($minMargin, $lr / 2)
    $ps.LeftMargin = $half
    $ps.RightMargin = $half
    $ps.Zoom = [int][Math]::Max(10, [Math]::Round([double]$zoom * $f))
  }
  if ([double]$ps.TopMargin -lt $minMargin) { $ps.TopMargin = $minMargin }
  if ([double]$ps.BottomMargin -lt $minMargin) { $ps.BottomMargin = $minMargin }
  $ps.CenterHorizontally = $true

  # ขึ้นหน้าใหม่ที่แถวที่กำหนด (หลังบรรทัดท้ายหน้า 1 เช่น "EN-F-033 ... 1/2") ไม่ให้บรรทัดท้ายหน้าตกไปหน้า 2
  if ($breakRow -gt 0) {
    try {
      $sheet.ResetAllPageBreaks()
      [void]$sheet.HPageBreaks.Add($sheet.Range("A$breakRow"))
    } catch {}
  }
}

function Test-True($v) {
  if ($v -is [bool]) { return $v }
  if ($v -is [double]) { return $v -ne 0 }
  return ([string]$v).Trim().ToUpper() -eq 'TRUE'
}

$excel = $null
$wb = $null
$wbPath = $null
$excelPid = 0
$seq = 0
$openMs = 0

# เปิดสำเนาไฟล์ใหม่รองานถัดไป
function Open-Next {
  $script:seq++
  $script:wbPath = Join-Path $WorkDir ("next-{0}.xlsm" -f $script:seq)
  Copy-Item -LiteralPath $Template -Destination $script:wbPath -Force
  $t = [System.Diagnostics.Stopwatch]::StartNew()
  $script:wb = $script:excel.Workbooks.Open($script:wbPath, 0, $true)
  $script:excel.Calculation = -4135   # xlCalculationManual (คำนวณทั้งไฟล์ครั้งเดียวตอนท้ายงาน)
  $script:openMs = [int]$t.ElapsedMilliseconds
}

function Close-Current {
  if ($script:wb) {
    try { $script:wb.Close($false) } catch {}
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($script:wb) } catch {}
    $script:wb = $null
  }
  if ($script:wbPath) { Remove-Item -LiteralPath $script:wbPath -Force -ErrorAction SilentlyContinue; $script:wbPath = $null }
}

function Run-Job($jobFile) {
  $cfg = Get-Content -LiteralPath $jobFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $timings = [ordered]@{ excelStart = 0; open = 0 }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    if (-not $script:wb) { Open-Next }
    $timings['open'] = 0   # เปิดรอไว้ก่อนแล้ว
    $timings['preOpen'] = $script:openMs
    $sw.Restart()
    $wb = $script:wb
    foreach ($w in $cfg.writes) {
      $rng = $wb.Worksheets.Item($w.sheet).Range($w.cell)
      switch ($w.kind) {
        'formula' { $rng.Formula = [string]$w.value }
        'number'  { $rng.Value2 = [double]$w.value }
        'bool'    { $rng.Value2 = [bool]$w.value }
        'text'    { $rng.Value2 = "'" + [string]$w.value }
        'empty'   { if ($rng.MergeCells) { [void]$rng.MergeArea.ClearContents() } else { [void]$rng.ClearContents() } }
        default   { throw "unknown write kind: $($w.kind)" }
      }
    }
    $timings['write'] = [int]$sw.ElapsedMilliseconds; $sw.Restart()
    $script:excel.CalculateFull()
    $timings['calc'] = [int]$sw.ElapsedMilliseconds; $sw.Restart()

    $errors = @()
    $ce = $wb.Worksheets.Item('Check Err')
    if (-not (Test-True $ce.Range('S4').Value2)) {
      foreach ($c in $cfg.checks) {
        if (-not (Test-True $ce.Range($c.ok).Value2)) {
          $errors += @{ title = $c.title; message = [string]$ce.Range($c.msg).Text }
        }
      }
    }
    $timings['check'] = [int]$sw.ElapsedMilliseconds; $sw.Restart()
    if ($errors.Count -gt 0 -and -not $cfg.force) {
      $res = @{ ok = $false; errors = $errors; timings = $timings; warm = $true }
    } else {
      $ws = $wb.Worksheets.Item($cfg.sheet)
      if ($cfg.center) { Center-Page $ws ([double]$(if ($cfg.scale) { $cfg.scale } else { 100 })) ([double]$cfg.baseZoom) ([int]$cfg.breakRow) ([bool]$cfg.fitWidth) ([string]$cfg.printArea) }
      $ws.ExportAsFixedFormat(0, $cfg.output, 0, $true, $false, [int]$cfg.from, [int]$cfg.to, $false)
      $timings['export'] = [int]$sw.ElapsedMilliseconds
      $res = @{ ok = $true; warnings = $errors; timings = $timings; warm = $true }
    }
  } catch {
    $res = @{ ok = $false; fatal = $_.Exception.Message; warm = $true }
  }
  $json = $res | ConvertTo-Json -Depth 6 -Compress
  [System.IO.File]::WriteAllText($cfg.result, $json, ([System.Text.UTF8Encoding]::new($false)))
}

try {
  New-Item -ItemType Directory -Path $WorkDir -Force | Out-Null
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $excel.ScreenUpdating = $false
  $excel.EnableEvents = $false
  $excel.AutomationSecurity = 3
  # กันไม่ให้ไฟล์ Excel ที่ผู้ใช้ดับเบิลคลิกเปิด ไปเปิดใน Excel ตัวที่ซ่อนอยู่นี้ (ตอนปิดตั้งกลับเป็นปกติ)
  try { $excel.IgnoreRemoteRequests = $true } catch {}
  try {
    Add-Type -Namespace Win32 -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);' -ErrorAction SilentlyContinue
    [void][Win32.Native]::GetWindowThreadProcessId([IntPtr]$excel.Hwnd, [ref]$excelPid)
  } catch { $excelPid = 0 }

  Open-Next
  Say "READY $excelPid"

  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }          # API ปิด
    $line = $line.Trim()
    if ($line -eq '') { continue }
    if ($line -eq 'quit') { break }
    if ($line -eq 'ping') { Say "PONG"; continue }
    Run-Job $line
    Say "DONE"
    Close-Current
    try { Open-Next; Say "READY $excelPid" }
    catch { [Console]::Error.WriteLine("เปิดไฟล์รองานถัดไปไม่ได้: $($_.Exception.Message)"); break }
  }
}
catch {
  [Console]::Error.WriteLine("Excel worker: $($_.Exception.Message)")
  $code = 1
}
finally {
  Close-Current
  if ($excel) {
    try { $excel.IgnoreRemoteRequests = $false } catch {}
    try { $excel.Quit() } catch {}
    try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) } catch {}
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  if ($excelPid -gt 0) {
    Start-Sleep -Milliseconds 300
    Get-Process -Id $excelPid -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
}
if ($code) { exit $code }
