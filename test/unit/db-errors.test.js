// test/unit/db-errors.test.js — แปลง error ของ Access เป็นคำตอบ HTTP (Decision table, Jorgensen บทที่ 7)
//
//  error จาก Access                     สถานะ  เปิด connection ใหม่
//  ไฟล์/ตารางถูกล็อก (เช่น Design View)    503    ใช่
//  connection หลุด (SQLSTATE 08xxx)      503    ใช่
//  ผิด Validation Rule                    400    ไม่
//  ซ้ำ (Unique Index, SQLSTATE 23000)     409    ไม่
//  อื่นๆ                                  500    ไม่

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { classify } = require('../../db-errors');

const odbc = (...errors) => Object.assign(new Error('odbc'), { odbcErrors: errors });

describe('classify — error จาก Access', () => {
  it('รหัส -3810 ที่เจอจริงตอนเปิด Design View → 503 และเปิด connection ใหม่', () => {
    const r = classify(odbc({
      state: 'HY000',
      code: -3810,
      message: '[Microsoft][ODBC Microsoft Access Driver] The database has been placed in a state by an unknown user that prevents it from being opened or locked.',
    }));
    assert.equal(r.status, 503);
    assert.equal(r.resetConnection, true);
  });

  it('รหัส -1302 ที่เจอจริงตอนเปิดตาราง T-Data ใน Design View → 503 และเปิด connection ใหม่', () => {
    const r = classify(odbc({
      state: 'HY000',
      code: -1302,
      message: "[Microsoft][ODBC Microsoft Access Driver] The table 'T-Data' is already opened exclusively by another user, or it is already open through the user interface and cannot be manipulated programmatically.",
    }));
    assert.equal(r.status, 503);
    assert.equal(r.resetConnection, true);
  });

  it('รหัสล็อกอื่นๆ ของ Access → 503', () => {
    for (const code of [-3008, -3009, -3045, -3051, -3211, -3218, -3260, -3262, -3734]) {
      assert.equal(classify(odbc({ state: 'HY000', code, message: 'x' })).status, 503, `รหัส ${code}`);
    }
  });

  it('ข้อความบอกว่าถูกล็อก แม้รหัสไม่รู้จัก → 503', () => {
    assert.equal(classify(odbc({ state: 'HY000', code: -1, message: "Could not update; currently locked." })).status, 503);
  });

  it('connection หลุด (08S01) → 503 และเปิด connection ใหม่', () => {
    const r = classify(odbc({ state: '08S01', code: 0, message: 'Communication link failure' }));
    assert.equal(r.status, 503);
    assert.equal(r.resetConnection, true);
  });

  it('Validation Rule (รหัส -3317 หรือข้อความ Validation Text ภาษาไทย) → 400', () => {
    assert.equal(classify(odbc({ state: 'HY000', code: -3317, message: 'x' })).status, 400);
    assert.equal(classify(odbc({ state: 'HY000', code: 0, message: 'ป้อนข้อมูลเฉพาะค่า W = สถานะทำงาน' })).status, 400);
  });

  it('ข้อมูลซ้ำ (23000) → 409 และไม่ต้องเปิด connection ใหม่', () => {
    const r = classify(odbc({ state: '23000', code: -1605, message: 'duplicate values' }));
    assert.equal(r.status, 409);
    assert.ok(!r.resetConnection);
  });

  it('error อื่น / ไม่ใช่ error ของ ODBC → 500 และข้อความไม่หลุดรายละเอียด', () => {
    for (const err of [odbc({ state: '42000', code: -3100, message: 'Syntax error in SELECT' }), new Error('x'), undefined]) {
      const r = classify(err);
      assert.equal(r.status, 500);
      assert.doesNotMatch(JSON.stringify(r.body), /SELECT|ODBC/);
    }
  });
});
