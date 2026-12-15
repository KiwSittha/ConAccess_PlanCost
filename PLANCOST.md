# ฟอร์มใบสอบถามต้นทุน / การผลิต (PlanCost)

เปิดใช้งาน: รัน API (`npm run serve`) แล้วเปิด **http://localhost:8000/** ในเบราว์เซอร์

## ทำอะไรได้
- กรอกข้อมูลบนหน้าจอที่วาดตามชีต "หน้าแรก" ของ `PlanCost2020UI-Rev10.xlsm` (ช่องกรอก 73 ช่อง, ปุ่มเลือก 21 กลุ่ม, ช่องติ๊ก 24, dropdown 30)
- **บันทึก** ลงตาราง `T-Data` ใน Access เฉพาะช่องที่จับคู่ไว้ใน `public/plancost.mapping.js`
- **ค้นหา / โหลด** รายการเดิมด้วยเลขที่ต้นทุน
- **PDF ใบสอบถามต้นทุน / ใบสอบถามการผลิต** สร้างโดย Excel ตัวจริงจากไฟล์ต้นฉบับ จึงหน้าตาเหมือนพิมพ์จาก Excel

## สิ่งที่ต้องมีบนเครื่องที่รัน API
- Windows + Microsoft Excel (ใช้ผ่าน PowerShell / COM)
- ฟอนต์ Cordia New (มีใน Windows อยู่แล้ว) — หน้าฟอร์มใช้ฟอนต์เดียวกับไฟล์ Excel
- รัน API ด้วยผู้ใช้ที่ล็อกอินอยู่ (`npm run serve`) — Excel ทำงานผ่าน Windows Service ได้ไม่ดี
  ถ้าจำเป็นต้องรันเป็น Service ต้องสร้างโฟลเดอร์ `C:\Windows\System32\config\systemprofile\Desktop`
  (และ `C:\Windows\SysWOW64\config\systemprofile\Desktop` สำหรับ Office 32-bit) ไม่อย่างนั้น Excel จะค้าง

## ข้อจำกัด
- ช่องที่ไม่ได้จับคู่กับ T-Data (REFERENCE, ACCESSORIES, PACKING, TRANSPORT, TEST, APPROVE ฯลฯ และตัวเลือกทั้งหมด)
  ใช้ตอนพิมพ์อย่างเดียว เมื่อโหลดรายการกลับมา ช่องเหล่านี้จะกลับเป็นค่าเริ่มต้น
- สร้าง PDF ได้ทีละไฟล์ (คำขอที่มาพร้อมกันจะรอคิว) ใช้เวลาประมาณ 3–10 วินาทีต่อไฟล์
- ถ้า Excel ตรวจแล้วข้อมูลไม่ครบ (ชีต Check Err เหมือนปุ่ม Report ใน Excel) จะได้รายการที่ต้องแก้ และกด "พิมพ์ต่อไปเลย" ได้

## เมื่อแก้ไฟล์ Excel ต้นฉบับ
1. วางไฟล์ใหม่แทน `excel/PlanCost2020UI-Rev10.xlsm`
2. สร้าง spec ใหม่ (ต้องมี Python + `pip install openpyxl oletools`):
   `python tools/gen-plancost-spec.py excel/PlanCost2020UI-Rev10.xlsm excel/plancost.spec.json`
3. รัน `npm test` — เทสต์จะเตือนถ้าจำนวนช่องหรือตัวเลือกเปลี่ยน

## ไฟล์ที่เกี่ยวข้อง
| ไฟล์ | หน้าที่ |
|---|---|
| `public/plancost.html/.js/.css` | หน้าฟอร์ม |
| `public/plancost.mapping.js` | จับคู่ช่องในฟอร์ม ↔ คอลัมน์ T-Data (เพิ่มคอลัมน์ที่จะบันทึกได้ที่นี่) |
| `routes/plancost.js` | API `/api/plancost/spec`, `/api/plancost/pdf` |
| `excel/engine.js` | ตรวจค่า, คิว, เรียก Excel |
| `excel/render-pdf.ps1` | สั่ง Excel เขียนค่า คำนวณ ตรวจ Check Err และ export PDF |
| `excel/plancost.spec.json` | โครงฟอร์มที่อ่านจากไฟล์ Excel |
