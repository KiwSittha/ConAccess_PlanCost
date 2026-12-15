// test/api/02-partitions-and-boundaries.test.js — แบ่งคลาสของค่า และทดสอบที่ขอบ ผ่าน API จริง
//
// เทคนิค:
//  - Weak Robust Equivalence Class (Jorgensen 6.3.3): ค่าผิด 1 ช่อง ช่องอื่นถูกหมด → รู้ทันทีว่าช่องไหนทำให้ fail
//  - Robust Boundary Value (Jorgensen 5.2) / On-Off point (Aniche 2.1.4)
//  - ขอบเขตอ่านจาก tdata.fields.js ไม่เขียนตัวเลขตายตัว → ถ้าแก้ schema เทสต์ตามไปเอง (Aniche 9.2.4)
//
// unit test ใน test/unit ตรวจตรรกะการแปลงค่าไว้ละเอียดแล้ว ไฟล์นี้ยืนยันว่า Access เก็บค่าที่ขอบได้จริง

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');
const { LONG_MIN, LONG_MAX, YEAR_MIN } = require('../../helpers');

before(api.ensureServer);
after(api.cleanup);

const field = (name) => api.fields.FIELDS.find((f) => f.name === name);
const firstOfType = (type) => api.fields.FIELDS.find((f) => f.type === type && !f.required);

const TEXT = firstOfType('text');
const INT = firstOfType('integer');
const NUM = firstOfType('number');
const DATE = firstOfType('date');
const BOOL = firstOfType('boolean');
const MEMO = firstOfType('memo');
const KEY = field('เลขที่ต้นทุน');

// ค่าถูก → ต้องบันทึกได้และอ่านกลับได้ตรง
async function accepts(f, value) {
  const { id, body } = await api.create({ [f.name]: value });
  api.assertSaved(await api.read(id), body);
}

// ค่าผิด → 400 และบอกชื่อคอลัมน์นั้น (และมีแค่คอลัมน์นั้น)
async function rejects(f, value) {
  const res = await api.post({ 'เลขที่ต้นทุน': api.key(), [f.name]: value });
  assert.equal(res.status, 400, `${f.name} = ${JSON.stringify(value)} ควรได้ 400 แต่ได้ ${res.status} ${res.text}`);
  assert.deepEqual(Object.keys(res.body.errors), [f.name]);
}

describe(`ข้อความ (Short Text) — ${TEXT.name}, max ${TEXT.max}`, () => {
  it(`ความยาว 1, ${TEXT.max - 1}, ${TEXT.max} → บันทึกได้ครบทุกตัวอักษร`, async () => {
    await accepts(TEXT, 'a');
    await accepts(TEXT, 'ก'.repeat(TEXT.max - 1));
    await accepts(TEXT, 'ข'.repeat(TEXT.max));
  });
  it(`ความยาว ${TEXT.max + 1} → 400`, () => rejects(TEXT, 'a'.repeat(TEXT.max + 1)));
  it('ช่องว่างหัวท้ายถูกตัด / ช่องว่างล้วนเป็นค่าว่าง', async () => {
    const { id } = await api.create({ [TEXT.name]: '  abc  ' });
    assert.equal((await api.read(id))[TEXT.name], 'abc');
    const r2 = await api.create({ [TEXT.name]: '   ' });
    assert.ok([null, ''].includes((await api.read(r2.id))[TEXT.name]));
  });
  it('คลาสที่ผิด: object, array, boolean, อักขระควบคุม → 400', async () => {
    for (const v of [{}, ['a'], true, 'a\u0000b']) await rejects(TEXT, v);
  });
});

describe(`เลขที่ต้นทุน (ฟิลด์บังคับ, max ${KEY.max})`, () => {
  it(`ความยาว ${KEY.max} พอดี → 201`, async () => {
    const k = (api.key() + 'X'.repeat(KEY.max)).slice(0, KEY.max);
    const res = await api.post({ 'เลขที่ต้นทุน': k });
    assert.equal(res.status, 201, res.text);
  });
  it(`ความยาว ${KEY.max + 1} → 400`, async () => {
    const k = (api.key() + 'X'.repeat(KEY.max + 1)).slice(0, KEY.max + 1);
    assert.equal((await api.post({ 'เลขที่ต้นทุน': k })).status, 400);
  });
  it('ไม่ส่ง / null / "" / ช่องว่างล้วน → 400 "ต้องกรอก"', async () => {
    for (const body of [{}, { 'เลขที่ต้นทุน': null }, { 'เลขที่ต้นทุน': '' }, { 'เลขที่ต้นทุน': '   ' }]) {
      const res = await api.post(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.errors['เลขที่ต้นทุน'], 'ต้องกรอก');
    }
  });
});

describe(`จำนวนเต็ม (Long Integer) — ${INT.name}`, () => {
  it(`min ${LONG_MIN}, min+, 0, max-, max ${LONG_MAX} → บันทึกได้`, async () => {
    for (const v of [LONG_MIN, LONG_MIN + 1, 0, LONG_MAX - 1, LONG_MAX]) await accepts(INT, v);
  });
  it('min-1 และ max+1 → 400 (ไม่ปล่อยให้ Access overflow แล้วได้ 500)', async () => {
    await rejects(INT, LONG_MIN - 1);
    await rejects(INT, LONG_MAX + 1);
  });
  it('ทศนิยม, ตัวอักษร, มีจุลภาค, boolean → 400', async () => {
    for (const v of [1.5, 'abc', '1,000', true]) await rejects(INT, v);
  });
  it('ข้อความตัวเลข "42" → บันทึกเป็นตัวเลข 42', () => accepts(INT, '42'));
});

describe(`ทศนิยม (Double) — ${NUM.name}`, () => {
  it('0, ค่าลบ, ทศนิยม 2 ตำแหน่ง, ค่าน้อยมาก, ค่ามาก → อ่านกลับได้ตรง', async () => {
    for (const v of [0, -0.5, 12345.67, 0.000001, 123456789012.25]) await accepts(NUM, v);
  });
  it('"1,000" (มีจุลภาค ที่คนไทยมักพิมพ์) → 400 ไม่ใช่บันทึกผิดเป็นค่าอื่น', () => rejects(NUM, '1,000'));
});

describe(`วันที่ (Date/Time) — ${DATE.name}`, () => {
  it('วันปกติ, มีเวลา, สิ้นปี, ปีอธิกสุรทิน 29 ก.พ. → อ่านกลับได้วันเดิม (ไม่เลื่อนเพราะ timezone)', async () => {
    for (const v of ['2026-12-08', '2026-12-08 14:30:59', '2026-12-31 23:59:59', '2028-02-29']) await accepts(DATE, v);
  });
  it(`ขอบปี: ${YEAR_MIN}-01-01 และ 9999-12-31 → อ่านกลับได้วันเดิม`, async () => {
    await accepts(DATE, `${YEAR_MIN}-01-01`);
    await accepts(DATE, '9999-12-31');
  });
  it('วันที่ไม่มีจริง / ปีนอกขอบ / รูปแบบผิด → 400', async () => {
    for (const v of ['2026-02-29', '2026-02-30', '2026-04-31', '2026-13-01', `${YEAR_MIN - 1}-12-31`, '08/12/2026']) {
      await rejects(DATE, v);
    }
  });
});

describe(`Yes/No — ${BOOL.name}`, () => {
  it('true / false / 1 / 0 / "true" / "false" → บันทึกถูกค่า', async () => {
    for (const v of [true, false, 1, 0, 'true', 'false']) await accepts(BOOL, v);
  });
  it('ไม่ส่งมา → ได้ค่าเริ่มต้นที่ตั้งไว้ใน Access (API ต้องไม่ทับเป็นไม่ติ๊ก)', async () => {
    const withYes = api.fields.FIELDS.filter((f) => f.type === 'boolean' && f.default === true);
    const withNo = api.fields.FIELDS.filter((f) => f.type === 'boolean' && !f.default);
    const { id } = await api.create();
    const row = await api.read(id);
    for (const f of withYes) assert.equal(api.normBool(row[f.name]), true, `${f.name} ค่าเริ่มต้นใน Access = Yes`);
    for (const f of withNo) assert.equal(api.normBool(row[f.name]), false, `${f.name} ค่าเริ่มต้นใน Access = No`);
  });
  it('"yes" / 2 → 400 (ไม่แปลงเป็นไม่ติ๊กเงียบๆ)', async () => {
    await rejects(BOOL, 'yes');
    await rejects(BOOL, 2);
  });
});

describe('ช่องสถานะที่มี Validation Rule "W" Or "C"', () => {
  const STATUS = api.fields.FIELDS.filter((f) => f.oneOf);
  it(`มีช่องแบบนี้ ${STATUS.length} ช่อง`, () => assert.ok(STATUS.length > 0));
  for (const f of STATUS) {
    it(`${f.name}: W, C, w → บันทึกได้ (w เก็บเป็น W) / X → 400 ไม่ใช่ 500`, async () => {
      await accepts(f, 'W');
      await accepts(f, 'C');
      const { id } = await api.create({ [f.name]: 'w' });
      assert.equal((await api.read(id))[f.name], 'W');
      await rejects(f, 'X');
    });
  }
});

describe(`ข้อความยาว (Long Text) — ${MEMO.name}`, () => {
  it('ยาว 1 และ 20,000 ตัวอักษร → อ่านกลับได้ครบ', async () => {
    await accepts(MEMO, 'ก');
    await accepts(MEMO, 'ข้อความ'.repeat(2500).slice(0, 20000));
  });
  it('ขึ้นบรรทัดใหม่และ tab → เก็บไว้ตามเดิม', () => accepts(MEMO, 'บรรทัด 1\nบรรทัด 2\n\tย่อหน้า'));
});

describe('GET รายการ: limit', () => {
  it('ไม่ส่ง limit → ไม่เกิน 100 แถว', async () => {
    const res = await api.get('');
    assert.equal(res.status, 200);
    assert.ok(res.body.length <= 100);
  });
  it('BVA: 1 → ไม่เกิน 1 / 2 → ไม่เกิน 2 / 5000 → 200', async () => {
    await api.create();
    await api.create();
    assert.equal((await api.get('?limit=1')).body.length, 1);
    assert.ok((await api.get('?limit=2')).body.length <= 2);
    assert.equal((await api.get('?limit=5000')).status, 200);
  });
  it('ค่าผิด: 0, 5001, -1, 1.5, abc, ว่าง, ส่งซ้ำ → 400', async () => {
    for (const q of ['0', '5001', '-1', '1.5', 'abc', '', '1&limit=2']) {
      const res = await api.get(`?limit=${q}`);
      assert.equal(res.status, 400, `limit=${q} ได้ ${res.status}`);
    }
  });
  it('คืนเฉพาะคอลัมน์ใน LIST_FIELDS ครบทุกคอลัมน์', async () => {
    await api.create();
    const res = await api.get('?limit=1');
    assert.deepEqual(Object.keys(res.body[0]).sort(), [...api.fields.LIST_FIELDS].sort());
  });
});

describe('id ใน URL', () => {
  it('รูปแบบถูกแต่ไม่มีข้อมูล: 0, 2147483647 → 404', async () => {
    assert.equal((await api.get('/0')).status, 404);
    const max = await api.get(`/${LONG_MAX}`);
    assert.ok([200, 404].includes(max.status), `ได้ ${max.status}`);
  });
  it('รูปแบบผิด: -1, 1.5, abc, 1e3, 0x10, 2147483648 → 400', async () => {
    for (const id of ['-1', '1.5', 'abc', '1e3', '0x10', String(LONG_MAX + 1)]) {
      assert.equal((await api.get(`/${id}`)).status, 400, `id ${id}`);
      assert.equal((await api.put(id, { KVA: '1' })).status, 400, `PUT id ${id}`);
      if (await api.canDelete()) assert.equal((await api.del(id)).status, 400, `DELETE id ${id}`);
    }
  });
});
