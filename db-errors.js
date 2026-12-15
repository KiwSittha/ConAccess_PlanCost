// db-errors.js — แปลง error จาก Access/ODBC เป็นคำตอบ HTTP ที่เหมาะสม
//
// แยกไฟล์ไว้เพื่อให้ทดสอบได้โดยไม่ต้องมี Access จริง (test/unit/db-errors.test.js)

// รหัส error ของ Access ที่หมายถึง "ไฟล์/ตารางถูกล็อก หรือมีคนใช้แบบ exclusive อยู่"
// เช่น เปิดตารางใน Design View, เปิดไฟล์แบบ Open Exclusive, กำลัง Compact & Repair
const LOCK_CODES = new Set([
  -1302, // ตารางถูกเปิดแบบ exclusive หรือเปิดอยู่ใน Design View (เจอจริงในเครื่องนี้)
  -3008, // ตารางถูกเปิดแบบ exclusive โดยคนอื่น
  -3009, // ล็อกตารางไม่ได้ระหว่างเปิด
  -3045, // ไฟล์ถูกใช้อยู่
  -3051, // เปิดไฟล์ไม่ได้ (ถูกเปิด exclusive หรือไม่มีสิทธิ์)
  -3211, // ล็อกตารางไม่ได้เพราะมีคนใช้อยู่
  -3218, // อัปเดตไม่ได้ ถูกล็อกอยู่
  -3260, // อัปเดตไม่ได้ ถูกล็อกโดยผู้ใช้อื่น
  -3262, // ล็อกตารางไม่ได้
  -3734, // ฐานข้อมูลถูกตั้งสถานะที่ห้ามเปิดหรือล็อก
  -3810, // (รหัสที่เจอจริงในเครื่องนี้ ข้อความเดียวกับ -3734)
]);
const LOCK_TEXT = /locked|in use|exclusive|placed in a state|could not lock|couldn't lock/i;

// รหัส SQLSTATE กลุ่ม 08 = การเชื่อมต่อหลุด
const isConnectionLost = (e) => /^08/.test(e.state || '');

function classify(err) {
  const list = (err && err.odbcErrors) || [];
  if (list.some((e) => LOCK_CODES.has(e.code) || LOCK_TEXT.test(e.message || ''))) {
    return {
      status: 503,
      body: { error: 'ฐานข้อมูลถูกล็อกอยู่ (อาจมีคนเปิดตารางใน Design View) กรุณาลองใหม่อีกครั้ง' },
      resetConnection: true,
    };
  }
  if (list.some(isConnectionLost)) {
    return {
      status: 503,
      body: { error: 'การเชื่อมต่อฐานข้อมูลหลุด กรุณาลองใหม่อีกครั้ง' },
      resetConnection: true,
    };
  }
  if (list.some((e) => e.code === -3317 || /validation rule|ป้อนข้อมูลเฉพาะ/i.test(e.message || ''))) {
    return { status: 400, body: { error: 'ค่าไม่ผ่านกฎ Validation Rule ของตาราง Access' } };
  }
  if (list.some((e) => e.state === '23000')) {
    return { status: 409, body: { error: 'มีข้อมูลนี้อยู่แล้ว' } };
  }
  return { status: 500, body: { error: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์' } };
}

module.exports = { classify, LOCK_CODES };
