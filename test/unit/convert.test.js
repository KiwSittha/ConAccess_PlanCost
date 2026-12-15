// test/unit/convert.test.js — ทดสอบการตรวจและแปลงค่าแต่ละชนิดคอลัมน์ (ไม่ต้องเปิด API / ไม่แตะฐานข้อมูล)
//
// เทคนิคที่ใช้:
//  - Equivalence Class แบบ Weak Robust (Jorgensen 6.3.3): ค่าถูก 1 ค่าต่อคลาส + ค่าผิด 1 ค่าต่อคลาส
//  - Boundary Value แบบ Robust (Jorgensen 5.2): min-, min, min+, nom, max-, max, max+
//  - On/Off point (Aniche 2.1.4)
//  - Special value: วันที่ที่ไม่มีจริง, ปีอธิกสุรทิน (Jorgensen 5.4 / NextDate)

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { convert, LONG_MIN, LONG_MAX, YEAR_MIN } = require('../../helpers');

const ok = (v, f) => {
  const r = convert(v, f);
  assert.equal(r.error, undefined, `${JSON.stringify(v)} ควรผ่าน แต่ได้ error: ${r.error}`);
  return r.value;
};
const bad = (v, f) => {
  const r = convert(v, f);
  assert.ok(r.error, `${JSON.stringify(v)} ควรถูกปฏิเสธ แต่ได้ค่า ${JSON.stringify(r.value)}`);
};
const localParts = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];

describe('ทุกชนิด: ค่าว่างและค่าที่ไม่ใช่ค่าเดี่ยว', () => {
  const types = ['text', 'memo', 'integer', 'number', 'date', 'boolean'];
  for (const type of types) {
    const f = { type, max: 10 };
    it(`${type}: ไม่ได้ส่งมา (undefined) → null`, () => assert.equal(ok(undefined, f), null));
    it(`${type}: null / "" → ${type === 'boolean' ? 'false' : 'null'}`, () => {
      assert.equal(ok(null, f), type === 'boolean' ? false : null);
      assert.equal(ok('', f), type === 'boolean' ? false : null);
    });
    it(`${type}: object / array → ปฏิเสธ`, () => {
      bad({}, f);
      bad([], f);
      bad([1], f);
      bad({ a: 1 }, f);
    });
  }
});

describe('text (Short Text, max = 15)', () => {
  const f = { type: 'text', max: 15 };
  it('BVA ความยาว: 1, 14, 15 ผ่าน / 16 ไม่ผ่าน', () => {
    assert.equal(ok('a', f), 'a');
    assert.equal(ok('a'.repeat(14), f), 'a'.repeat(14));
    assert.equal(ok('a'.repeat(15), f), 'a'.repeat(15));
    bad('a'.repeat(16), f);
  });
  it('ตัดช่องว่างหัวท้าย และนับความยาวหลังตัด', () => {
    assert.equal(ok('  abc  ', f), 'abc');
    assert.equal(ok(' ' + 'a'.repeat(15) + ' ', f), 'a'.repeat(15));
  });
  it('ช่องว่างล้วน → null', () => assert.equal(ok('   ', f), null));
  it('ตัวเลข → แปลงเป็นข้อความ', () => assert.equal(ok(100, f), '100'));
  it('boolean → ปฏิเสธ', () => bad(true, f));
  it('อักขระควบคุม (\\u0000, \\u001F) → ปฏิเสธ / tab และขึ้นบรรทัด → ผ่าน', () => {
    bad('a\u0000b', f);
    bad('a\u001Fb', f);
    assert.equal(ok('a\tb', f), 'a\tb');
    assert.equal(ok('a\nb', f), 'a\nb');
  });
  it('ภาษาไทยที่มีสระ/วรรณยุกต์ซ้อน นับตามจำนวนตัวอักษร', () => {
    assert.equal(ok('ที่ผู้ตรวจ', f), 'ที่ผู้ตรวจ');
  });
});

describe('memo (Long Text)', () => {
  const f = { type: 'memo' };
  it('ไม่จำกัดความยาว', () => assert.equal(ok('ก'.repeat(10000), f).length, 10000));
  it('ไม่ตัดช่องว่างหัวท้าย (อาจตั้งใจเว้นวรรค)', () => assert.equal(ok('  ย่อหน้า', f), '  ย่อหน้า'));
  it('ช่องว่างล้วน → null', () => assert.equal(ok('   ', f), null));
});

describe('integer (Long Integer)', () => {
  const f = { type: 'integer' };
  it('BVA แบบ robust ที่ขอบ Long', () => {
    bad(LONG_MIN - 1, f);
    assert.equal(ok(LONG_MIN, f), LONG_MIN);
    assert.equal(ok(LONG_MIN + 1, f), LONG_MIN + 1);
    assert.equal(ok(0, f), 0);
    assert.equal(ok(LONG_MAX - 1, f), LONG_MAX - 1);
    assert.equal(ok(LONG_MAX, f), LONG_MAX);
    bad(LONG_MAX + 1, f);
  });
  it('ทศนิยม → ปฏิเสธ (on/off point ที่ 1 กับ 1.5)', () => {
    assert.equal(ok(1, f), 1);
    bad(1.5, f);
    bad('1.5', f);
  });
  it('ข้อความที่เป็นตัวเลข → แปลงให้ (รวมช่องว่างหัวท้าย)', () => {
    assert.equal(ok('42', f), 42);
    assert.equal(ok(' -7 ', f), -7);
  });
  it('คลาสที่ไม่ใช่ตัวเลข → ปฏิเสธ', () => {
    for (const v of ['abc', '1,000', '0x10', '1 2', 'NaN', 'Infinity', true, false]) bad(v, f);
  });
});

describe('number (Double)', () => {
  const f = { type: 'number' };
  it('ค่าถูก: 0, ลบ, ทศนิยม, เลขยกกำลัง, ข้อความตัวเลข', () => {
    assert.equal(ok(0, f), 0);
    assert.equal(ok(-0.5, f), -0.5);
    assert.equal(ok(12345.67, f), 12345.67);
    assert.equal(ok('1e3', f), 1000);
    assert.equal(ok('.5', f), 0.5);
    assert.equal(ok(' 12.5 ', f), 12.5);
  });
  it('ค่าผิด: มีจุลภาค, ฐาน 16, Infinity, boolean', () => {
    for (const v of ['1,000', '0x10', '1e309', 'Infinity', '12a', true]) bad(v, f);
  });
});

describe('boolean (Yes/No)', () => {
  const f = { type: 'boolean' };
  it('ค่าที่หมายถึง true', () => {
    for (const v of [true, 1, -1, '1', '-1', 'true', ' true ']) assert.equal(ok(v, f), true, JSON.stringify(v));
  });
  it('ค่าที่หมายถึง false', () => {
    for (const v of [false, 0, '0', 'false']) assert.equal(ok(v, f), false, JSON.stringify(v));
  });
  it('ค่าอื่น → ปฏิเสธ (ไม่แปลงเป็น false เงียบๆ)', () => {
    for (const v of ['yes', 'no', 'True', '2', 2, 0.5, 'x']) bad(v, f);
  });
});

describe('date (Date/Time)', () => {
  const f = { type: 'date' };
  it('รูปแบบที่รับ: YYYY-MM-DD, YYYY-MM-DDTHH:MM, YYYY-MM-DD HH:MM:SS', () => {
    assert.deepEqual(localParts(ok('2026-12-08', f)), [2026, 12, 8, 0, 0, 0]);
    assert.deepEqual(localParts(ok('2026-12-08T14:30', f)), [2026, 12, 8, 14, 30, 0]);
    assert.deepEqual(localParts(ok('2026-12-08 23:59:59', f)), [2026, 12, 8, 23, 59, 59]);
  });
  it('รูปแบบที่ไม่รับ', () => {
    for (const v of ['08/12/2026', '2026-12-8', '2026/12/08', '2026-12-08Z', '2026-12-08T14', 20261208, true]) bad(v, f);
  });
  it('ปีอธิกสุรทิน (special value)', () => {
    assert.deepEqual(localParts(ok('2028-02-29', f)).slice(0, 3), [2028, 2, 29]);
    assert.deepEqual(localParts(ok('2000-02-29', f)).slice(0, 3), [2000, 2, 29]); // หาร 400 ลงตัว
    bad('2026-02-29', f);
    bad('1900-02-29', f); // หาร 100 ลงตัวแต่ไม่ลงตัว 400
  });
  it('วันที่ไม่มีจริงต้องไม่ถูกเลื่อนไปวันอื่นเงียบๆ', () => {
    for (const v of ['2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32']) bad(v, f);
  });
  it('BVA ของเวลา: 23:59:59 ผ่าน / 24:00, 23:60, 23:59:60 ไม่ผ่าน', () => {
    ok('2026-12-31 23:59:59', f);
    bad('2026-12-31 24:00', f);
    bad('2026-12-31 23:60', f);
    bad('2026-12-31 23:59:60', f);
  });
  it(`BVA ของปี (${YEAR_MIN}–9999): ${YEAR_MIN - 1}-12-31 ไม่ผ่าน / ${YEAR_MIN}-01-01 ผ่าน / 9999-12-31 ผ่าน / ปี 2 หลักไม่ผ่าน`, () => {
    bad(`${YEAR_MIN - 1}-12-31`, f);
    assert.deepEqual(localParts(ok(`${YEAR_MIN}-01-01`, f)).slice(0, 3), [YEAR_MIN, 1, 1]);
    assert.deepEqual(localParts(ok('9999-12-31', f)).slice(0, 3), [9999, 12, 31]);
    bad('0099-12-31', f);
  });
});

describe('text ที่มีค่าที่อนุญาตจำกัด (oneOf = Validation Rule "W" Or "C")', () => {
  const f = { type: 'text', max: 2, oneOf: ['W', 'C'] };
  it('W, C → ผ่าน / w, c (ตัวเล็ก) → เก็บเป็นตัวใหญ่', () => {
    assert.equal(ok('W', f), 'W');
    assert.equal(ok('C', f), 'C');
    assert.equal(ok('w', f), 'W');
    assert.equal(ok(' c ', f), 'C');
  });
  it('ค่าอื่น → ปฏิเสธ พร้อมบอกค่าที่ใช้ได้', () => {
    for (const v of ['X', 'WC', 'ว', '1']) bad(v, f);
    assert.match(convert('X', f).error, /W หรือ C/);
  });
  it('ค่าว่าง → null (Validation Rule ของ Access ยอมให้ว่าง)', () => assert.equal(ok('', f), null));
});
