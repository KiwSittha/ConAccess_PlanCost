# render-pdf.ps1 — เขียนค่าลงสำเนาไฟล์ PlanCost .xlsm แล้วให้ Excel export รายงานเป็น PDF
#
# เรียกจาก excel/engine.js เท่านั้น:  powershell -NoProfile -ExecutionPolicy Bypass -File render-pdf.ps1 -Job job.json
#
# job.json = {
#   workbook: สำเนาไฟล์ .xlsm (ไฟล์ชั่วคราว ไม่ใช่ต้นฉบับ),
#   output:   ไฟล์ PDF ที่จะสร้าง,
#   result:   ไฟล์ JSON ที่สคริปต์เขียนผลลัพธ์กลับ,
#   sheet:    ชีตรายงาน ("ต้นทุน" หรือ "ใบสอบถามการผลิต"), from/to: หน้าที่พิมพ์ (1–2 เหมือนปุ่มพิมพ์ใน Excel),
#   writes:   [{ sheet, cell, kind: text|number|bool|formula|empty, value }],
#   checks:   [{ title, ok, msg }]  เซลล์ในชีต "Check Err" ที่ Excel ใช้ตรวจความครบถ้วน,
#   force:    true = พิมพ์แม้ Check Err ไม่ผ่าน
#   manualCalc: true = ปิดการคำนวณอัตโนมัติระหว่างเขียนค่า (คำนวณทั้งไฟล์ครั้งเดียวตอนท้าย — เร็วกว่า ผลเหมือนเดิม)
# }
# ผลลัพธ์มี timings = เวลาแต่ละขั้น (ms) ไว้ดูว่าขั้นไหนช้า

param([Parameter(Mandatory = $true)][string]$Job)

$ErrorActionPreference = 'Stop'
# ใช้ชื่อ $cfg (ไม่ใช่ $job) เพราะ PowerShell ไม่แยกตัวพิมพ์ใหญ่เล็ก: $job คือตัวเดียวกับ [string]$Job
# ถ้าใช้ชื่อเดิม ข้อมูลทั้งหมดจะถูกแปลงเป็นข้อความ และทุกค่าใน job จะว่าง
$cfg = Get-Content -LiteralPath $Job -Raw -Encoding UTF8 | ConvertFrom-Json

# ค่า TRUE/FALSE จากเซลล์ (รองรับทั้ง boolean, ตัวเลข และข้อความ "TRUE")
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

function Write-Result($obj) {
  $json = $obj | ConvertTo-Json -Depth 6 -Compress
  [System.IO.File]::WriteAllText($cfg.result, $json, ([System.Text.UTF8Encoding]::new($false)))
}

$excel = $null
$wb = $null
$excelPid = 0
$timings = [ordered]@{}
$sw = [System.Diagnostics.Stopwatch]::StartNew()
function Mark($name) { $script:timings[$name] = [int]$script:sw.ElapsedMilliseconds; $script:sw.Restart() }
try {
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $excel.ScreenUpdating = $false
  $excel.EnableEvents = $false
  $excel.AutomationSecurity = 3   # ปิด macro ทั้งหมดในไฟล์ที่เปิด (ไม่ต้องใช้ macro เพราะสูตรคำนวณเองได้)

  # หา Process ID ของ Excel ตัวนี้ไว้ปิดทิ้งถ้าค้าง (ถ้าหาไม่ได้ก็ทำงานต่อได้)
  try {
    Add-Type -Namespace Win32 -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);' -ErrorAction SilentlyContinue
    [void][Win32.Native]::GetWindowThreadProcessId([IntPtr]$excel.Hwnd, [ref]$excelPid)
  } catch { $excelPid = 0 }

  Mark 'excelStart'
  # เปิดแบบอ่านอย่างเดียว (ไม่บันทึกไฟล์อยู่แล้ว) — UpdateLinks=0
  $wb = $excel.Workbooks.Open($cfg.workbook, 0, $true)
  Mark 'open'
  if ($cfg.manualCalc) { $excel.Calculation = -4135 }   # xlCalculationManual

  foreach ($w in $cfg.writes) {
    $rng = $wb.Worksheets.Item($w.sheet).Range($w.cell)
    switch ($w.kind) {
      'formula' { $rng.Formula = [string]$w.value }
      'number'  { $rng.Value2 = [double]$w.value }
      'bool'    { $rng.Value2 = [bool]$w.value }
      'text'    { $rng.Value2 = "'" + [string]$w.value }   # ' นำหน้า = เก็บเป็นข้อความ เหมือนพิมพ์ '15/10/68 ใน Excel
      'empty'   {
        # ช่องที่ merge ไว้ต้องล้างทั้งช่อง ถ้าล้างแค่เซลล์แรก Excel จะ error "We can't do that to a merged cell"
        if ($rng.MergeCells) { [void]$rng.MergeArea.ClearContents() } else { [void]$rng.ClearContents() }
      }
      default   { throw "unknown write kind: $($w.kind)" }
    }
  }

  Mark 'write'
  $excel.CalculateFull()
  Mark 'calc'

  # ตรวจความครบถ้วนแบบเดียวกับปุ่ม Report ใน Excel (ชีต Check Err)
  $errors = @()
  $ce = $wb.Worksheets.Item('Check Err')
  if (-not (Test-True $ce.Range('S4').Value2)) {
    foreach ($c in $cfg.checks) {
      if (-not (Test-True $ce.Range($c.ok).Value2)) {
        $errors += @{ title = $c.title; message = [string]$ce.Range($c.msg).Text }
      }
    }
  }
  Mark 'check'
  if ($errors.Count -gt 0 -and -not $cfg.force) {
    Write-Result @{ ok = $false; errors = $errors; timings = $timings }
  } else {
    $ws = $wb.Worksheets.Item($cfg.sheet)
    # Type=0 (PDF), Quality=0 (Standard), IncludeDocProperties, IgnorePrintAreas=False, From, To
    if ($cfg.center) { Center-Page $ws ([double]$(if ($cfg.scale) { $cfg.scale } else { 100 })) ([double]$cfg.baseZoom) ([int]$cfg.breakRow) ([bool]$cfg.fitWidth) ([string]$cfg.printArea) }
    $ws.ExportAsFixedFormat(0, $cfg.output, 0, $true, $false, [int]$cfg.from, [int]$cfg.to, $false)
    Mark 'export'
    Write-Result @{ ok = $true; warnings = $errors; timings = $timings }
  }
}
catch {
  Write-Result @{ ok = $false; fatal = $_.Exception.Message }
  exit 1
}
finally {
  if ($wb) { try { $wb.Close($false) } catch {} ; try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) } catch {} }
  if ($excel) { try { $excel.Quit() } catch {} ; try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) } catch {} }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  if ($excelPid -gt 0) {
    Start-Sleep -Milliseconds 300
    Get-Process -Id $excelPid -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  }
}
