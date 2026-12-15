// test/support/random.js — สุ่มข้อมูลแบบกำหนด seed ได้ สำหรับ property-based testing (Aniche บทที่ 5)
//
// ใช้ seed เดิมจะได้ข้อมูลชุดเดิมทุกครั้ง → เทสต์ที่ fail รันซ้ำได้ (เทสต์ต้องไม่ flaky, Aniche 10.1.4)
// รันซ้ำด้วย seed เดิม:  set TEST_SEED=12345 && npm run test:api

const { YEAR_MIN } = require('../../helpers');

const SEED = Number(process.env.TEST_SEED) || Math.floor(Math.random() * 2 ** 31);

// mulberry32: ตัวสุ่มเล็กๆ ที่กำหนด seed ได้
function rng(seed = SEED) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (arr) => arr[int(0, arr.length - 1)];
  const bool = () => next() < 0.5;
  return { next, int, pick, bool };
}

// อักขระที่มักทำให้ระบบพัง: ภาษาไทย (มีสระ/วรรณยุกต์ซ้อน), เครื่องหมายคำพูด, ตัวอักษรพิเศษของ SQL และ Access
const ALPHABET = [
  ...'abcXYZ0129',
  ...'กขคฮเแโใไะาำิีึืุู่้๊๋์ั็',
  "'", '"', '[', ']', '?', '#', '%', '*', '_', ';', '-', '(', ')', ',', '.', '/', '\\', '&', '<', '>', ' ',
];

function text(r, minLen, maxLen) {
  const len = r.int(minLen, maxLen);
  let s = '';
  for (let i = 0; i < len; i++) s += r.pick(ALPHABET);
  // ช่องว่างหัวท้ายจะถูกตัดทิ้งโดย API → สร้างให้ไม่มีตั้งแต่แรก จะได้เทียบตรงๆ ได้
  s = s.trim();
  return s.length ? s : 'x';
}

// ค่าที่ถูกต้องแบบสุ่มของแต่ละชนิดคอลัมน์ (เอียงไปทางค่าขอบ เพราะบั๊กชอบอยู่ที่ขอบ — Jorgensen บทที่ 5)
function valueFor(r, field) {
  switch (field.type) {
    case 'boolean':
      return r.bool();
    case 'integer':
      return r.pick([-2147483648, -1, 0, 1, 2147483647, r.int(-100000, 100000), r.int(-2147483648, 2147483647)]);
    case 'number':
      return r.pick([0, -0.5, 1e-6, 123456.78, Math.round((r.next() * 2e6 - 1e6) * 100) / 100]);
    case 'date': {
      const p = (n, w = 2) => String(n).padStart(w, '0');
      const y = r.pick([YEAR_MIN, YEAR_MIN + 1, 2000, 2026, 9999, r.int(1950, 2100)]);
      const mo = r.int(1, 12);
      const maxDay = mo === 2 ? (isLeap(y) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
      const d = r.int(1, maxDay);
      return r.bool()
        ? `${p(y, 4)}-${p(mo)}-${p(d)}`
        : `${p(y, 4)}-${p(mo)}-${p(d)} ${p(r.int(0, 23))}:${p(r.int(0, 59))}:${p(r.int(0, 59))}`;
    }
    case 'memo':
      return text(r, 1, r.pick([10, 300, 3000]));
    default: // text
      if (field.oneOf) {
        const v = r.pick(field.oneOf);
        return r.bool() ? v : v.toLowerCase();
      }
      return text(r, 1, field.max || 50);
  }
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

module.exports = { SEED, rng, valueFor, text, isLeap };
