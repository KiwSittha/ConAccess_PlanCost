# mail-list.ps1 — แก้รายชื่อผู้รับอีเมลแจ้งที่อยู่ tunnel (NOTIFY_EMAILS ใน .env)
. (Join-Path $PSScriptRoot 'server-common.ps1')
Write-Host 'รายชื่อผู้รับอีเมลแจ้งที่อยู่ใหม่ของ PlanCost' -ForegroundColor Cyan
$list = Edit-NotifyEmails
if ($list -and (([string](Read-Host 'ส่งอีเมลทดสอบให้ทุกคนตอนนี้เลยไหม (Y/N)')).Trim() -match '^[Yy]')) {
  $r = Send-PlanCostMail $list 'PlanCost: ทดสอบการแจ้งเตือน (ไม่ต้องทำอะไร)' (TunnelMailHtml 'https://ตัวอย่าง-ทดสอบ.trycloudflare.com')
  if ($r.ok) { Write-Host "✓ $($r.message)" -ForegroundColor Green } else { Write-Host "✗ $($r.message)" -ForegroundColor Yellow }
}
