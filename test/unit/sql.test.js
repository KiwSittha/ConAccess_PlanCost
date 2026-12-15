// test/unit/sql.test.js — ทดสอบการสร้างคำสั่ง SQL (ไม่แตะฐานข้อมูล)
//
// เทคนิคที่ใช้:
//  - Structural testing / branch coverage (Aniche บทที่ 3): ให้ทุกทางแยกใน formatSql และ toSqlLiteral ถูกเรียก
//  - SQL testing guideline ของ Tuya et al. ที่ Aniche 9.2.1 ยกมา: NULL ต้องใช้ IS NULL (three-valued logic)

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { toSqlLiteral, formatSql } = require('../../sql');
const { readBody, buildInsert, buildUpdate, buildWhere } = require('../../helpers');

describe('toSqlLiteral', () => {
  it('null / undefined → NULL', () => {
    assert.equal(toSqlLiteral(null), 'NULL');
    assert.equal(toSqlLiteral(undefined), 'NULL');
  });
  it('ตัวเลข → ตัวเลขตรงๆ / NaN และ Infinity → error', () => {
    assert.equal(toSqlLiteral(-12.5), '-12.5');
    assert.throws(() => toSqlLiteral(NaN));
    assert.throws(() => toSqlLiteral(Infinity));
  });
  it('boolean → -1 / 0 ตามแบบ Access', () => {
    assert.equal(toSqlLiteral(true), '-1');
    assert.equal(toSqlLiteral(false), '0');
  });
  it('วันที่ → #YYYY-MM-DD HH:MM:SS# รวมปีที่มีไม่ถึง 4 หลัก', () => {
    assert.equal(toSqlLiteral(new Date(2026, 11, 8, 9, 5, 3)), '#2026-12-08 09:05:03#');
    const y100 = new Date(2000, 0, 1);
    y100.setFullYear(100);
    assert.equal(toSqlLiteral(y100), '#0100-01-01 00:00:00#');
    assert.throws(() => toSqlLiteral(new Date('invalid')));
  });
  it("ข้อความ → ครอบ ' และเปลี่ยน ' ข้างในเป็น ''", () => {
    assert.equal(toSqlLiteral("O'Brien"), "'O''Brien'");
    assert.equal(toSqlLiteral("'; DROP TABLE [T-Data]; --"), "'''; DROP TABLE [T-Data]; --'");
    assert.equal(toSqlLiteral('ไม่มี'), "'ไม่มี'");
  });
});

describe('formatSql', () => {
  it('แทน ? ตามลำดับ', () => {
    assert.equal(formatSql('A = ? AND B = ?', [1, 'x']), "A = 1 AND B = 'x'");
  });
  it('ไม่แทน ? ที่อยู่ใน [ชื่อคอลัมน์], \'ข้อความ\' หรือ "ข้อความ" ของตัวคำสั่ง', () => {
    assert.equal(formatSql("SELECT [a?] FROM T WHERE x = '?' AND y = \"?\" AND z = ?", [5]),
      "SELECT [a?] FROM T WHERE x = '?' AND y = \"?\" AND z = 5");
  });
  it('ค่าที่ใส่เข้าไปมี ? อยู่ข้างใน ต้องไม่ถูกแทนซ้ำ', () => {
    assert.equal(formatSql('A = ? AND B = ?', ['?', 2]), "A = '?' AND B = 2");
  });
  it('จำนวน ? กับจำนวนค่าไม่เท่ากัน → error ทั้งสองทาง', () => {
    assert.throws(() => formatSql('A = ? AND B = ?', [1]));
    assert.throws(() => formatSql('A = ?', [1, 2]));
  });
  it('ไม่มี ? และไม่มีค่า → คืนคำสั่งเดิม', () => {
    assert.equal(formatSql('SELECT 1', []), 'SELECT 1');
  });
});

describe('readBody', () => {
  const F = [
    { name: 'K', type: 'text', max: 5, required: true },
    { name: 'N', type: 'integer' },
    { name: 'B', type: 'boolean' },
  ];
  it('body ไม่ใช่ object (array, ข้อความ, ตัวเลข) → error ที่ body', () => {
    for (const b of [[], ['K'], 'x', 5]) assert.ok(readBody(F, b).errors.body, JSON.stringify(b));
  });
  it('ไม่ได้ส่ง body เลย → เหมือน {} (ฟิลด์บังคับขาด)', () => {
    assert.equal(readBody(F, undefined).errors.K, 'ต้องกรอก');
  });
  it('บอก field ที่ไม่รู้จัก รวมถึงชื่อแปลกๆ อย่าง __proto__', () => {
    const body = JSON.parse('{"K":"a","x":1,"__proto__":{"polluted":1}}');
    assert.deepEqual(readBody(F, body).unknown.sort(), ['__proto__', 'x']);
    assert.equal({}.polluted, undefined);
  });
  it('partial = true (PUT) อ่านเฉพาะ field ที่ส่งมา', () => {
    assert.deepEqual(readBody(F, { N: '3' }, true).data, { N: 3 });
  });
  it('partial = true: ล้างค่าฟิลด์บังคับ → error', () => {
    assert.equal(readBody(F, { K: '' }, true).errors.K, 'ต้องกรอก');
  });
  it('รายงาน error เฉพาะ field ที่ผิด ไม่ใส่ field ที่ถูก (ไม่มี error ปลอม — Jorgensen 5.7)', () => {
    const r = readBody(F, { K: 'abcdef', N: 1, B: true });
    assert.deepEqual(Object.keys(r.errors), ['K']);
  });
});

describe('buildInsert / buildUpdate / buildWhere', () => {
  it('INSERT ข้ามคอลัมน์ที่เป็น null (ให้ Access ใช้ค่าเริ่มต้น)', () => {
    const r = buildInsert('[T]', { a: 1, b: null, c: 'x' });
    assert.equal(r.sql, 'INSERT INTO [T] ([a], [c]) VALUES (?, ?)');
    assert.deepEqual(r.params, [1, 'x']);
  });
  it('UPDATE ใส่ id ไว้ท้ายสุด', () => {
    const r = buildUpdate('[T]', 'ID', 7, { a: 1, b: null });
    assert.equal(r.sql, 'UPDATE [T] SET [a] = ?, [b] = ? WHERE [ID] = ?');
    assert.deepEqual(r.params, [1, null, 7]);
  });
  it('WHERE ใช้ IS NULL กับค่าว่าง (= NULL ใน SQL ไม่มีวันเป็นจริง)', () => {
    const r = buildWhere({ a: 'x', b: null }, ['a', 'b']);
    assert.equal(r.where, '[a] = ? AND [b] IS NULL');
    assert.deepEqual(r.params, ['x']);
  });
});
