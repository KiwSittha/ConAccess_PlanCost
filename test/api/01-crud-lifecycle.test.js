// test/api/01-crud-lifecycle.test.js — วงจรชีวิตของข้อมูลหนึ่งแถว
//
// เทคนิค: State transition (Mohan บทที่ 2 / Jorgensen บทที่ 4 finite state machine)
//
//   [ไม่มีอยู่] --POST--> [มีอยู่] --PUT--> [มีอยู่] --DELETE--> [ถูกลบ]
//        ^                                                        |
//        +-------------------- POST เลขเดิมได้อีก ------------------+
//
// ทุก transition ทดสอบทั้งทางที่ทำได้ และทางที่ต้องถูกปฏิเสธ (เช่น PUT/DELETE แถวที่ถูกลบแล้ว)

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

describe('วงจรชีวิตของแถว (state transition)', () => {
  it('ไม่มีอยู่ → POST → มีอยู่: ได้ 201 และ id เป็นจำนวนเต็มบวก', async () => {
    const res = await api.post({ 'เลขที่ต้นทุน': api.key() });
    assert.equal(res.status, 201);
    assert.ok(Number.isInteger(res.body.id) && res.body.id > 0, `id = ${res.body.id}`);
    assert.deepEqual(Object.keys(res.body), ['id']);
  });

  it('มีอยู่ → GET: ได้ข้อมูลที่บันทึกไว้ และ ID ตรงกับที่ POST คืนมา', async () => {
    const { id, body } = await api.create({ KVA: '100', PH: '3' });
    const row = await api.read(id);
    assert.equal(row.ID, id);
    api.assertSaved(row, body);
  });

  it('มีอยู่ → PUT → มีอยู่: ค่าที่แก้เปลี่ยน ค่าอื่นไม่เปลี่ยน', async () => {
    const { id, body } = await api.create({ KVA: '100', PH: '3', Remark: 'ก่อนแก้' });
    const res = await api.put(id, { Remark: 'หลังแก้' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { updated: id });
    const row = await api.read(id);
    api.assertSaved(row, { ...body, Remark: 'หลังแก้' });
  });

  it('PUT ซ้ำด้วยค่าเดิม (idempotent) → 200 ทั้งสองครั้ง ผลเหมือนกัน', async () => {
    const { id } = await api.create();
    assert.equal((await api.put(id, { KVA: '50' })).status, 200);
    assert.equal((await api.put(id, { KVA: '50' })).status, 200);
    assert.equal((await api.read(id)).KVA, '50');
  });

  it('มีอยู่ → DELETE → ถูกลบ: 200 แล้ว GET ได้ 404', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const { id } = await api.create();
    const res = await api.del(id);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { deleted: id });
    assert.equal((await api.get(`/${id}`)).status, 404);
  });

  it('ถูกลบ → PUT / DELETE ซ้ำ: 404 (ไม่ทำแถวกลับมา)', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const { id } = await api.create();
    await api.del(id);
    assert.equal((await api.put(id, { KVA: '1' })).status, 404);
    assert.equal((await api.del(id)).status, 404);
    assert.equal((await api.get(`/${id}`)).status, 404);
  });

  it('ถูกลบ → POST เลขที่ต้นทุนเดิม: 201 ได้ id ใหม่', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const { id, body } = await api.create();
    await api.del(id);
    const again = await api.post({ 'เลขที่ต้นทุน': body['เลขที่ต้นทุน'] });
    assert.equal(again.status, 201);
    assert.notEqual(again.body.id, id);
  });

  it('repeat flow (Mohan บทที่ 2): สร้าง-แก้-(ลบ) 5 รอบติดกันได้ผลถูกทุกรอบ', async () => {
    const deletable = await api.canDelete();
    for (let i = 0; i < 5; i++) {
      const { id } = await api.create({ 'แก้ไขครั้งที่': i });
      assert.equal((await api.put(id, { 'แก้ไขครั้งที่': i + 1 })).status, 200);
      assert.equal(Number((await api.read(id))['แก้ไขครั้งที่']), i + 1);
      if (deletable) assert.equal((await api.del(id)).status, 200);
    }
  });
});
