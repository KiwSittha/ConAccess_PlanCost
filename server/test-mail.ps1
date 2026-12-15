# test-mail.ps1 — ลองส่งอีเมลผ่าน Outlook (ไว้เช็กก่อนใช้ try-tunnel)
. (Join-Path $PSScriptRoot 'server-common.ps1')
$to = (Read-EnvFile)['NOTIFY_EMAILS']
if (-not $to) { Write-Host 'ยังไม่มีรายชื่อผู้รับ'; $to = Edit-NotifyEmails } else { Write-Host "ส่งถึง: $($to -replace ',', ', ')  (แก้รายชื่อได้ที่ mail-list.bat)" }
if (-not $to) { return }
$url = 'https://ตัวอย่าง-ทดสอบ.trycloudflare.com'
$r = Send-PlanCostMail $to 'PlanCost: ทดสอบการแจ้งเตือน (ไม่ต้องทำอะไร)' (TunnelMailHtml $url)
if ($r.ok) { Write-Host "✓ $($r.message)" -ForegroundColor Green } else { Write-Host "✗ $($r.message)" -ForegroundColor Yellow }
