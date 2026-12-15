# หน้าจอ PlanCost (React + Tailwind)

ซอร์สของหน้าจอโปรแกรม (`/app/`) และหน้าเข้าสู่ระบบ (`/login.html`) — build แล้วได้ไฟล์ธรรมดาใน `public/`
ที่ API (`server.js`) และโปรแกรม `PlanCost.exe` เสิร์ฟอยู่ ใช้งานจริงไม่ต้องรัน Vite

## ใช้ครั้งแรก

```
cd frontend
npm install
```

## แก้หน้าจอแล้ว build

```
npm run build
```

เขียนลง `public/app/index.html`, `public/login.html` และ `public/app/assets/*` (ลบ assets ของรอบก่อนให้เอง)
ไฟล์อื่นใน `public/` (ฟอนต์, `plancost.mapping.js`, `logo.jpeg`) ไม่ถูกแตะ
หลัง build ถ้าจะแจกโปรแกรม `.exe` ใหม่ ให้สร้างที่ `desktop/` (`npm run dist`) เพราะ `.exe` รวมโฟลเดอร์ `public/` ไว้ในตัว

## ดูระหว่างแก้ (hot reload)

เปิด API ไว้ก่อน (`npm start` ที่โฟลเดอร์หลัก) แล้ว

```
npm run dev
```

เปิด http://localhost:5173/app/ — คำขอ `/api` ส่งต่อไปที่ `http://localhost:8000` (เปลี่ยนได้ด้วย `PLANCOST_API`)

## โครงสร้าง

| ไฟล์ | ทำอะไร |
| --- | --- |
| `src/app/App.jsx` | state ของฟอร์ม, เปลี่ยนหน้า (#list #new #form #pdfs), สถานะ Access / Excel |
| `src/app/ListView.jsx` | หน้ารายการ: ค้นหา กรอง ดับเบิลคลิก/Enter เพื่อเปิด |
| `src/app/FormView.jsx` | หน้าฟอร์ม: แถบบน, เมนูหมวด, ผลตรวจ Check Err |
| `src/app/ReviewDialog.jsx` | ตรวจสอบก่อนบันทึก (ชนิดข้อมูล, เลขที่ซ้ำ, มีคนแก้ก่อน, ตารางค่าเดิม/ใหม่) |
| `src/app/PdfDialog.jsx` | สร้าง PDF + คิว + บันทึก/เปิด/พิมพ์ |
| `src/form/sections.jsx` | ฟอร์ม 12 หมวด — ทุกช่องผูกเซลล์ใน Excel (`c="E8"`, `l="Setup!F17"`, `v={1}`) |
| `src/form/fields.jsx` | ชิ้นส่วนฟอร์ม (`In`, `Sel`, `Radio`, `Check`, `T`, `Group` …) |
| `src/lib/mapping.js` | ค่าคงที่และช่องที่บันทึกลง Access (อ่านจาก `public/plancost.mapping.js`) |
| `src/login/Login.jsx` | หน้าเข้าสู่ระบบ |
| `src/index.css` | Tailwind + สี/ฟอนต์ของ PlanCost (`bg-accent`, `text-muted`, `border-line` …) |

ใน `sections.jsx` ให้เขียนเซลล์เป็นข้อความตรง ๆ เสมอ (ไม่ใช่ `c={ตัวแปร}`) — `test/unit/app-form.test.js`
อ่านไฟล์นี้ตรวจว่าทุกช่องมีในไฟล์ Excel และทุกช่องที่บันทึกลง Access อยู่ในฟอร์ม

หน้าจอรุ่นเดิม (HTML/JS ล้วน) เก็บไว้ที่ `legacy-ui/` เผื่อต้องย้อนกลับ
