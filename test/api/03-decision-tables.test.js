// test/api/03-decision-tables.test.js — ตารางการตัดสินใจของ POST / PUT / DELETE
//
// เทคนิค: Decision table (Jorgensen บทที่ 7, Mohan บทที่ 2)
//   แต่ละ "กฎ" (rule) = เงื่อนไขชุดหนึ่ง → ผลลัพธ์ที่ต้องได้ 1 อย่าง ทำเป็นตารางแล้ววนทดสอบ (parameterized, Aniche 2.4.10)
//   รวมกฎแบบหลายความผิดพร้อมกัน (multiple-fault, Jorgensen 6.3.2) เพื่อยืนยันลำดับการตรวจ
//
// ตาราง POST
//   เงื่อนไข                    R1  R2  R3  R4  R5  R6  R7  R8  R9
//   C1 body เป็น JSON object     F   T   T   T   T   T   T   T   T
//   C2 ชื่อ field ถูกทั้งหมด       -   F   T   T   T   T   F   T   F
//   C3 ค่าทุกช่องถูกชนิด/ขอบเขต    -   T   F   T   T   T   F   F   T
//   C4 มีเลขที่ต้นทุน              -   T   T   F   T   T   T   T   F
//   C5 เลขที่ต้นทุนซ้ำกับที่มีอยู่    -   F   F   -   T   F   F   T   -
//   ผล                          400 400 400 400 409 201 400 400 400
//                                                         (R8: ตรวจค่าก่อนเช็กซ้ำ → 400 ไม่ใช่ 409)

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

describe('ตารางการตัดสินใจ: POST', () => {
  let existingKey;
  let existingId;
  before(async () => {
    const r = await api.create();
    existingKey = r.body['เลขที่ต้นทุน'];
    existingId = r.id;
  });

  const rules = [
    {
      rule: 'R1 body ไม่ใช่ JSON object (array)',
      send: () => api.post([{ 'เลขที่ต้นทุน': api.key() }]),
      status: 400, errors: ['body'], unknown: [],
    },
    {
      rule: 'R1b body ไม่ใช่ JSON เลย',
      send: () => api.request('POST', '', { raw: '{"เลขที่ต้นทุน": ', headers: { 'Content-Type': 'application/json' } }),
      status: 400,
    },
    {
      rule: 'R2 มีชื่อ field ที่ไม่รู้จัก (kva ตัวเล็ก)',
      send: () => api.post({ 'เลขที่ต้นทุน': api.key(), kva: '100' }),
      status: 400, errors: [], unknown: ['kva'],
    },
    {
      rule: 'R3 ค่าผิดชนิด (KVA ยาวเกิน)',
      send: () => api.post({ 'เลขที่ต้นทุน': api.key(), KVA: 'x'.repeat(16) }),
      status: 400, errors: ['KVA'], unknown: [],
    },
    {
      rule: 'R4 ไม่มีเลขที่ต้นทุน',
      send: () => api.post({ KVA: '100' }),
      status: 400, errors: ['เลขที่ต้นทุน'], unknown: [],
    },
    {
      rule: 'R5 ถูกทั้งหมด แต่เลขที่ต้นทุนซ้ำ',
      send: () => api.post({ 'เลขที่ต้นทุน': existingKey, KVA: '100' }),
      status: 409, duplicateOf: () => existingId,
    },
    {
      rule: 'R6 ถูกทั้งหมด ไม่ซ้ำ',
      send: () => api.post({ 'เลขที่ต้นทุน': api.key(), KVA: '100' }),
      status: 201,
    },
    {
      rule: 'R7 field ไม่รู้จัก + ค่าผิด พร้อมกัน → รายงานทั้งสองอย่าง',
      send: () => api.post({ 'เลขที่ต้นทุน': api.key(), kva: '1', 'แก้ไขครั้งที่': 'abc' }),
      status: 400, errors: ['แก้ไขครั้งที่'], unknown: ['kva'],
    },
    {
      rule: 'R8 ค่าผิด + เลขซ้ำ → 400 (ตรวจค่าก่อน ไม่ใช่ 409)',
      send: () => api.post({ 'เลขที่ต้นทุน': existingKey, KVA: 'x'.repeat(16) }),
      status: 400, errors: ['KVA'], unknown: [],
    },
    {
      rule: 'R9 ไม่มีเลขที่ต้นทุน + field ไม่รู้จัก',
      send: () => api.post({ foo: 1 }),
      status: 400, errors: ['เลขที่ต้นทุน'], unknown: ['foo'],
    },
  ];

  for (const r of rules) {
    it(r.rule, async () => {
      const res = await r.send();
      assert.equal(res.status, r.status, res.text);
      api.assertNoLeak(res);
      if (r.errors) assert.deepEqual(Object.keys(res.body.errors).sort(), [...r.errors].sort(), 'ช่องที่ถูกรายงานว่าผิด');
      if (r.unknown) assert.deepEqual([...res.body['ไม่รู้จักfield']].sort(), [...r.unknown].sort(), 'field ที่ไม่รู้จัก');
      if (r.duplicateOf) assert.equal(res.body.id, r.duplicateOf());
      if (r.status === 201) assert.ok(Number.isInteger(res.body.id));
      if (r.status !== 201) assert.ok(res.body && typeof res.body.error === 'string', 'ต้องมีข้อความ error');
    });
  }

  it('กฎที่ไม่ผ่าน (400/409) ต้องไม่บันทึกอะไรลงตาราง', async () => {
    const k = api.key();
    await api.post({ 'เลขที่ต้นทุน': k, KVA: 'x'.repeat(16) });
    await api.post({ 'เลขที่ต้นทุน': k, kva: '1' });
    const ok = await api.post({ 'เลขที่ต้นทุน': k });
    assert.equal(ok.status, 201, 'ถ้าคำขอที่ผิดก่อนหน้าแอบบันทึกไปแล้ว ตรงนี้จะได้ 409');
  });
});

// ตาราง PUT
//   เงื่อนไข                        R1  R2  R3  R4  R5  R6  R7  R8  R9
//   C1 id รูปแบบถูก                  F   T   T   T   T   T   T   T   T
//   C2 มี field ที่รู้จักอย่างน้อย 1     -   F   T   T   T   T   T   T   T
//   C3 ชื่อ/ค่าทุกช่องถูก               -   -   F   T   T   T   T   T   T
//   C4 แถวนี้มีอยู่                     -   -   -   F   T   T   T   T   T
//   C5 แก้เลขที่ต้นทุน                  -   -   -   -   F   T   T   T   T
//   C6 เลขใหม่ซ้ำกับแถวอื่น              -   -   -   -   -   T   F   F   -
//   C7 เลขใหม่ = เลขเดิมของตัวเอง        -   -   -   -   -   -   T   F   -
//   ผล                              400 400 400 404 200 409 200 200 400(ล้างค่าฟิลด์บังคับ)
describe('ตารางการตัดสินใจ: PUT', () => {
  let a;
  let b;
  before(async () => {
    a = await api.create({ KVA: '10' });
    b = await api.create({ KVA: '20' });
  });

  it('R1 id ผิดรูปแบบ → 400', async () => assert.equal((await api.put('abc', { KVA: '1' })).status, 400));
  it('R2 body ว่าง {} → 400', async () => assert.equal((await api.put(a.id, {})).status, 400));
  it('R2b ไม่ส่ง body → 400', async () => assert.equal((await api.request('PUT', `/${a.id}`)).status, 400));
  it('R3 ค่าผิด → 400 และข้อมูลเดิมไม่เปลี่ยน', async () => {
    assert.equal((await api.put(a.id, { KVA: 'x'.repeat(16) })).status, 400);
    assert.equal((await api.read(a.id)).KVA, '10');
  });
  it('R3b ส่ง ID ใน body (พยายามเปลี่ยน id) → 400', async () => {
    assert.equal((await api.put(a.id, { ID: 999999 })).status, 400);
  });
  it('R4 แถวไม่มีอยู่ → 404', async () => assert.equal((await api.put(999999999, { KVA: '1' })).status, 404));
  it('R5 แก้ช่องอื่น ไม่แตะเลขที่ต้นทุน → 200', async () => {
    assert.equal((await api.put(a.id, { PH: '1' })).status, 200);
  });
  it('R6 เปลี่ยนเลขที่ต้นทุนให้ซ้ำแถวอื่น → 409 และไม่เปลี่ยน', async () => {
    const res = await api.put(a.id, { 'เลขที่ต้นทุน': b.body['เลขที่ต้นทุน'] });
    assert.equal(res.status, 409);
    assert.equal(res.body.id, b.id);
    assert.equal((await api.read(a.id))['เลขที่ต้นทุน'], a.body['เลขที่ต้นทุน']);
  });
  it('R7 ส่งเลขที่ต้นทุนเดิมของตัวเอง → 200 (ไม่นับว่าซ้ำกับตัวเอง)', async () => {
    assert.equal((await api.put(a.id, { 'เลขที่ต้นทุน': a.body['เลขที่ต้นทุน'] })).status, 200);
  });
  it('R8 เปลี่ยนเป็นเลขใหม่ที่ไม่ซ้ำ → 200 และเปลี่ยนจริง', async () => {
    const c = await api.create();
    const k = api.key();
    assert.equal((await api.put(c.id, { 'เลขที่ต้นทุน': k })).status, 200);
    assert.equal((await api.read(c.id))['เลขที่ต้นทุน'], k);
  });
  it('R9 ล้างค่าเลขที่ต้นทุน ("" หรือ null) → 400', async () => {
    assert.equal((await api.put(a.id, { 'เลขที่ต้นทุน': '' })).status, 400);
    assert.equal((await api.put(a.id, { 'เลขที่ต้นทุน': null })).status, 400);
  });
  it('ล้างค่าช่องที่ไม่บังคับ (null) → 200 และกลายเป็นค่าว่าง', async () => {
    assert.equal((await api.put(a.id, { Remark: 'x' })).status, 200);
    assert.equal((await api.put(a.id, { Remark: null })).status, 200);
    assert.ok([null, ''].includes((await api.read(a.id)).Remark));
  });
});

// ตาราง DELETE
//   C1 id รูปแบบถูก   F   T   T
//   C2 แถวมีอยู่       -   F   T
//   ผล             400 404 200
describe('ตารางการตัดสินใจ: DELETE', () => {
  it('R1 id ผิดรูปแบบ → 400', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    assert.equal((await api.del('1.5')).status, 400);
  });
  it('R2 แถวไม่มีอยู่ → 404', async () => assert.equal((await api.del(999999999)).status, 404));
  it('R3 แถวมีอยู่ → 200 และลบเฉพาะแถวนั้น', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const x = await api.create();
    const y = await api.create();
    assert.equal((await api.del(x.id)).status, 200);
    assert.equal((await api.get(`/${x.id}`)).status, 404);
    assert.equal((await api.get(`/${y.id}`)).status, 200, 'แถวอื่นต้องไม่ถูกลบไปด้วย');
  });
});
