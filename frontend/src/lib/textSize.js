// lib/textSize.js — ขนาดตัวอักษรของโปรแกรม (ผู้ใช้เลือกเองที่แถบเมนูซ้าย · จำไว้ในเบราว์เซอร์เครื่องนี้)
//
// ขยายทั้งหน้าด้วย CSS zoom (ตัวอักษร ช่องกรอก ปุ่ม ขยายเท่ากันหมด ไม่เบียดกัน)
// ความสูงเต็มจอ (100vh) ถูกขยายตามด้วย → ส่วนที่ใช้ 100vh หารด้วย --ui-zoom (ดู App.jsx, ui.jsx, Login.jsx)
export const TEXT_SIZES = [
  { id: 's', label: 'เล็ก', zoom: 0.9 },
  { id: 'm', label: 'ปกติ', zoom: 1 },
  { id: 'l', label: 'ใหญ่', zoom: 1.15 },
  { id: 'xl', label: 'ใหญ่มาก', zoom: 1.3 },
];
const KEY = 'plancost.textSize';
const find = (id) => TEXT_SIZES.find((s) => s.id === id) || TEXT_SIZES[1];

export function savedTextSize() {
  try { return find(localStorage.getItem(KEY)).id; } catch { return 'm'; }
}

// ใช้ขนาดนี้กับหน้าเว็บ (และจำไว้ถ้า remember)
export function applyTextSize(id, remember = true) {
  const s = find(id);
  const root = document.documentElement;
  root.style.zoom = s.zoom === 1 ? '' : String(s.zoom);
  root.style.setProperty('--ui-zoom', String(s.zoom));
  if (remember) { try { localStorage.setItem(KEY, s.id); } catch { /* เก็บไม่ได้ก็ใช้ได้เฉพาะรอบนี้ */ } }
  return s.id;
}
