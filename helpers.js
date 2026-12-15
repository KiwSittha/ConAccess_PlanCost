// helpers.js — ตัวช่วยสร้าง SQL จากรายชื่อคอลัมน์ (ใช้ได้กับทุกตาราง ไม่ต้องแก้)

const col = (name) => `[${name}]`;

// ขอบเขตของชนิดข้อมูลใน Access
const LONG_MIN = -2147483648; // Long Integer
const LONG_MAX = 2147483647;
// Access รับปี 100–9999 แต่ทดสอบกับไฟล์จริงแล้ว วันที่ก่อนปี 1900 อ่านกลับผ่าน ODBC ได้วันผิด
// (บันทึก 0100-01-01 อ่านได้ 0098-11-26) จึงรับเฉพาะปี 1900 ขึ้นไป
const YEAR_MIN = 1900;
const YEAR_MAX = 9999;

const TRUE_VALUES = [true, 1, -1, '1', '-1', 'true'];
const FALSE_VALUES = [false, 0, '0', 'false'];
// เขียนแบบไม่มีตัวซ้ำซ้อนกัน — แบบเดิม (\d+\.?\d*) ย้อนตรวจแบบ n² เมื่อเจอข้อความยาว
// (ตัวเลข 80,000 ตัวทำให้ทั้ง API ค้าง 17 วินาที) จึงจำกัดความยาวไว้ด้วย
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const NUMERIC_MAX_LEN = 40;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // ยกเว้น tab และขึ้นบรรทัดใหม่
const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

// แปลงค่าจาก JSON ให้ตรงกับชนิดคอลัมน์ใน Access
// คืนค่า { value } หรือ { error }
function convert(value, field) {
  if (value === undefined) return { value: null }; // ไม่ได้ส่งมา
  if (value !== null && typeof value === 'object') {
    return { error: 'ต้องเป็นค่าเดี่ยว ไม่ใช่ object หรือ array' };
  }
  // ตัดช่องว่างหัวท้าย (ยกเว้นช่อง memo ที่อาจตั้งใจเว้นวรรค)
  if (typeof value === 'string' && field.type !== 'memo') value = value.trim();
  if (value === null || value === '' || (field.type === 'memo' && String(value).trim() === '')) {
    // ช่องติ๊ก (Yes/No) ใน Access เป็นค่าว่างไม่ได้ ส่งค่าว่างมาถือว่าไม่ติ๊ก
    return { value: field.type === 'boolean' ? false : null };
  }

  switch (field.type) {
    case 'boolean':
      if (TRUE_VALUES.includes(value)) return { value: true };
      if (FALSE_VALUES.includes(value)) return { value: false };
      return { error: 'ต้องเป็น true หรือ false' };

    case 'integer':
    case 'number': {
      if (typeof value === 'boolean') return { error: 'ต้องเป็นตัวเลข' };
      if (typeof value === 'string' && (value.length > NUMERIC_MAX_LEN || !NUMERIC_TEXT.test(value))) return { error: 'ต้องเป็นตัวเลข' };
      const n = Number(value);
      if (!Number.isFinite(n)) return { error: 'ต้องเป็นตัวเลข' };
      if (field.type === 'integer') {
        if (!Number.isInteger(n)) return { error: 'ต้องเป็นจำนวนเต็ม' };
        if (n < LONG_MIN || n > LONG_MAX) return { error: `ต้องอยู่ระหว่าง ${LONG_MIN} ถึง ${LONG_MAX}` };
      }
      return { value: n };
    }

    case 'date': {
      // รับ "2026-12-08" หรือ "2026-12-08T14:30" หรือ "2026-12-08 14:30:59" (เวลาเครื่อง)
      const m = typeof value === 'string' && value.match(DATE_TEXT);
      if (!m) return { error: 'รูปแบบวันที่ต้องเป็น YYYY-MM-DD' };
      const [y, mo, d, h = 0, mi = 0, s = 0] = m.slice(1).map((x) => (x === undefined ? 0 : Number(x)));
      if (y < YEAR_MIN || y > YEAR_MAX) return { error: `ปีต้องอยู่ระหว่าง ${YEAR_MIN} ถึง ${YEAR_MAX}` };
      const date = new Date(2000, 0, 1, h, mi, s);
      date.setFullYear(y, mo - 1, d); // setFullYear ไม่แปลงปี 0–99 เป็น 1900–1999
      // ถ้าวันที่ไม่มีจริง (เช่น 30 ก.พ.) Date จะเลื่อนไปวันอื่น → ตรวจว่าค่ายังตรงกับที่ส่งมา
      const same = date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d &&
        date.getHours() === h && date.getMinutes() === mi && date.getSeconds() === s;
      if (!same) return { error: 'ไม่มีวันที่หรือเวลานี้จริง' };
      return { value: date };
    }

    default: { // text, memo
      if (typeof value === 'boolean') return { error: 'ต้องเป็นข้อความ' };
      const str = String(value);
      if (CONTROL_CHARS.test(str)) return { error: 'มีอักขระควบคุมที่ไม่อนุญาต' };
      if (field.oneOf) {
        // Access เทียบแบบไม่สนตัวพิมพ์ใหญ่เล็ก → รับ w/c แล้วเก็บเป็นตัวพิมพ์ใหญ่ตามที่กำหนด
        const match = field.oneOf.find((v) => v.toLowerCase() === str.toLowerCase());
        if (!match) return { error: `ต้องเป็น ${field.oneOf.join(' หรือ ')}` };
        return { value: match };
      }
      if (field.type === 'text' && field.max && str.length > field.max) {
        return { error: `ยาวเกิน ${field.max} ตัวอักษร` };
      }
      return { value: str };
    }
  }
}

// อ่าน body ตามรายชื่อคอลัมน์ พร้อมตรวจค่า
// partial = true ใช้ตอนแก้ไข: แปลงเฉพาะ field ที่ส่งมา
function readBody(fields, body = {}, partial = false) {
  if (body === undefined || body === null) body = {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { data: {}, errors: { body: 'ต้องเป็น JSON object' }, unknown: [] };
  }

  const data = {};
  const errors = {};

  for (const f of fields) {
    const sent = Object.prototype.hasOwnProperty.call(body, f.name);
    if (partial && !sent) continue;

    const { value, error } = convert(sent ? body[f.name] : undefined, f);
    if (error) errors[f.name] = error;
    else if (f.required && (value === null || value === '')) errors[f.name] = 'ต้องกรอก';
    else data[f.name] = value;
  }

  // field ที่ส่งมาแต่ไม่มีในตาราง (มักเกิดจากพิมพ์ชื่อผิด)
  const known = new Set(fields.map((f) => f.name));
  const unknown = Object.keys(body).filter((k) => !known.has(k));

  return { data, errors, unknown };
}

// สร้างคำสั่ง SQL — ชื่อคอลัมน์มาจากไฟล์ fields เท่านั้น ค่าจากผู้ใช้ไปอยู่ใน params
// ตอนเพิ่ม ใส่เฉพาะคอลัมน์ที่มีค่า คอลัมน์ที่ไม่ได้ส่งจะได้ใช้ค่าเริ่มต้น (Default Value) ของ Access
function buildInsert(table, data) {
  const cols = Object.keys(data).filter((c) => data[c] !== null && data[c] !== undefined);
  return {
    sql: `INSERT INTO ${table} (${cols.map(col).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    params: cols.map((c) => data[c]),
  };
}

function buildUpdate(table, idField, id, data) {
  const cols = Object.keys(data);
  return {
    sql: `UPDATE ${table} SET ${cols.map((c) => `${col(c)} = ?`).join(', ')} WHERE ${col(idField)} = ?`,
    params: [...Object.values(data), id],
  };
}

// เงื่อนไขเช็กข้อมูลซ้ำ (รองรับค่าว่างด้วย IS NULL)
function buildWhere(data, names) {
  const parts = [];
  const params = [];
  for (const n of names) {
    if (data[n] === null || data[n] === undefined) {
      parts.push(`${col(n)} IS NULL`);
    } else {
      parts.push(`${col(n)} = ?`);
      params.push(data[n]);
    }
  }
  return { where: parts.join(' AND '), params };
}

module.exports = { col, convert, readBody, buildInsert, buildUpdate, buildWhere, LONG_MIN, LONG_MAX, YEAR_MIN, YEAR_MAX };
