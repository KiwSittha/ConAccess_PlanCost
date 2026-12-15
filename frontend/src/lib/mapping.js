// ค่าคงที่และฟังก์ชันที่ใช้ร่วมกันทั้งโปรแกรม
// M = การจับคู่ช่องกับคอลัมน์ใน Access (../public/plancost.mapping.js โหลดเป็น <script> ใน app/index.html)
export const M = window.PlanCostMapping;

// Hz เป็น dropdown 50 / 60 ที่ผูกกับช่อง F21 (ไม่ใช่ตัวเลือกใน Excel)
export const HZ = { link: 'Setup!HZ', input: 'F21', options: ['50', '60'] };
export const DATE_HINT = 'ปี พ.ศ. 2 หลัก เช่น 15/10/68';
export const DATE_PH = 'วว/ดด/ปป';

// ช่อง/ตัวเลือกที่บันทึกลง Access (ขอบซ้ายสีน้ำเงิน)
export const DB_INPUTS = new Set([
  ...M.FIELDS.map((f) => f.input),
  ...M.SHARED.flatMap((s) => s.inputs),
  ...M.TEXT_CHOICES.filter((c) => c.other).map((c) => c.other.input),
  ...M.PAINT.parts.map((p) => p.input), M.PAINT.other,
]);
export const DB_LINKS = new Set([
  ...M.CONTROLS.map((c) => c.link), ...M.TEXT_CHOICES.map((c) => c.link), ...M.CHECK_BOOL.map((c) => c.link),
  ...M.CHECK_TEXT.map((c) => c.link), M.WITNESS.has, M.WITNESS.how, M.PAINT.kind, M.PAINT.std, ...M.PAINT.parts.map((p) => p.link),
  HZ.link,
]);

export const yes = (v) => v === true || v === 1 || v === -1 || v === '1';

// แสดงค่าในตารางเทียบ: asBool = คอลัมน์ Yes/No
export const fmtCell = (v, asBool) => {
  if (asBool) return yes(v) ? '✔ ติ๊ก' : '✘ ไม่ติ๊ก';
  if (v === null || v === undefined || v === '') return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return M.formatDate(String(v));
  return String(v);
};

// เทียบค่า (Access เก็บ Yes/No เป็น -1/0, วันที่มีเวลาต่อท้าย)
export function sameValue(oldV, newV) {
  if (typeof newV === 'boolean') return yes(oldV) === newV;
  if (newV === null) return oldV === null || oldV === undefined || String(oldV).trim() === '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(newV))) return String(oldV || '').slice(0, 10) === newV;
  if (typeof newV === 'number') return Number(oldV) === newV;
  return String(oldV ?? '').trim() === String(newV).trim();
}

// หัวข้อในชีต Check Err → หมวดในฟอร์ม
export const CHECK_SECTION = {
  SELLER: 'sec-0', REFERENCE: 'sec-1', 'TECHNICAL DATA': 'sec-2', GUARANTEED: 'sec-3', ACCESSORIES: 'sec-4',
  OTHER: 'sec-5', TEST: 'sec-6', PACKING: 'sec-7', TRANSPORT: 'sec-8', ETC: 'sec-9', APPROVE: 'sec-11',
};

export const REPORTS = {
  cost: { title: 'ใบสอบถามราคาต้นทุน', sheet: 'ชีต ต้นทุน · 2 หน้า' },
  production: { title: 'ใบสอบถามการผลิต', sheet: 'ชีต ใบสอบถามการผลิต · 2 หน้า' },
};
