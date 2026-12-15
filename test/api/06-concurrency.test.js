// test/api/06-concurrency.test.js — หลายคนใช้งานพร้อมกัน
//
// เทคนิค: Multiple-user flows / race conditions (Mohan บทที่ 2 และ 5)
//   - สองคนบันทึกเลขเดียวกันพร้อมกัน ต้องได้แถวเดียว
//   - สองคนแก้คนละช่องของแถวเดียวกันพร้อมกัน ต้องไม่ทับกัน (lost update)
//   - แก้กับลบพร้อมกัน ต้องไม่ล่ม และผลสุดท้ายสอดคล้องกัน
//   - อ่านระหว่างมีคนเขียน ต้องไม่ error

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

const statuses = (rs) => rs.map((r) => r.status);
const count = (rs, s) => rs.filter((r) => r.status === s).length;

describe('บันทึกพร้อมกัน', () => {
  it('เลขที่ต้นทุนเดียวกัน 10 คำขอพร้อมกัน → 201 หนึ่งครั้ง, 409 เก้าครั้ง, ในตารางมีแถวเดียว', async () => {
    const k = api.key();
    const rs = await Promise.all(Array.from({ length: 10 }, () => api.post({ 'เลขที่ต้นทุน': k })));
    assert.equal(count(rs, 201), 1, `สถานะ: ${statuses(rs)}`);
    assert.equal(count(rs, 409), 9, `สถานะ: ${statuses(rs)}`);
    const winner = rs.find((r) => r.status === 201).body.id;
    for (const r of rs.filter((x) => x.status === 409)) assert.equal(r.body.id, winner, '409 ต้องชี้ไปที่แถวที่บันทึกได้');
    assert.equal((await api.read(winner))['เลขที่ต้นทุน'], k);
    // ตรวจซ้ำอีกครั้ง: ส่งเลขเดิมหลังจากทุกคำขอจบแล้ว ต้องชี้มาที่แถวเดียวกัน
    const again = await api.post({ 'เลขที่ต้นทุน': k });
    assert.equal(again.status, 409);
    assert.equal(again.body.id, winner);
  });

  it('เลขต่างกัน 20 คำขอพร้อมกัน → บันทึกได้ครบ 20 และได้ id ไม่ซ้ำกัน', async () => {
    const rs = await Promise.all(Array.from({ length: 20 }, () => api.post({ 'เลขที่ต้นทุน': api.key() })));
    assert.equal(count(rs, 201), 20, `สถานะ: ${statuses(rs)}`);
    assert.equal(new Set(rs.map((r) => r.body.id)).size, 20, 'id ซ้ำกัน — @@IDENTITY อาจได้ของคำขออื่น');
  });

  it('id ที่ได้จาก POST ตรงกับแถวที่บันทึกจริง (ไม่สลับกันเมื่อพร้อมกัน)', async () => {
    const keys = Array.from({ length: 10 }, () => api.key());
    const rs = await Promise.all(keys.map((k) => api.post({ 'เลขที่ต้นทุน': k })));
    for (let i = 0; i < keys.length; i++) {
      assert.equal((await api.read(rs[i].body.id))['เลขที่ต้นทุน'], keys[i]);
    }
  });
});

describe('แก้ไข / ลบ พร้อมกัน', () => {
  it('lost update: สองคำขอแก้คนละช่องพร้อมกัน → ได้ทั้งสองค่า', async () => {
    const { id } = await api.create({ KVA: '0', PH: '0' });
    const rs = await Promise.all([api.put(id, { KVA: '111' }), api.put(id, { PH: '222' })]);
    assert.deepEqual(statuses(rs), [200, 200]);
    const row = await api.read(id);
    assert.equal(row.KVA, '111');
    assert.equal(row.PH, '222');
  });

  it('สองแถวเปลี่ยนเป็นเลขที่ต้นทุนเดียวกันพร้อมกัน → สำเร็จได้แค่แถวเดียว', async () => {
    const a = await api.create();
    const b = await api.create();
    const k = api.key();
    const rs = await Promise.all([api.put(a.id, { 'เลขที่ต้นทุน': k }), api.put(b.id, { 'เลขที่ต้นทุน': k })]);
    assert.deepEqual(statuses(rs).sort(), [200, 409]);
  });

  it('แก้กับลบแถวเดียวกันพร้อมกัน → ไม่มี 500 และสุดท้ายแถวถูกลบ', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const { id } = await api.create();
    const rs = await Promise.all([api.put(id, { KVA: '1' }), api.del(id), api.put(id, { PH: '2' })]);
    for (const r of rs) assert.ok([200, 404].includes(r.status), `ได้ ${r.status} ${r.text}`);
    assert.equal((await api.get(`/${id}`)).status, 404);
  });

  it('ลบแถวเดียวกันพร้อมกัน 5 คำขอ → 200 หนึ่งครั้ง, 404 สี่ครั้ง', async (t) => {
    if (!(await api.canDelete())) return t.skip(api.NO_DELETE);
    const { id } = await api.create();
    const rs = await Promise.all(Array.from({ length: 5 }, () => api.del(id)));
    assert.equal(count(rs, 200), 1, `สถานะ: ${statuses(rs)}`);
    assert.equal(count(rs, 404), 4);
  });
});

describe('อ่านระหว่างเขียน', () => {
  it('ยิงอ่าน 20 + เขียน 10 ปนกัน → อ่านได้ 200 ทุกครั้ง เขียนได้ 201 ทุกครั้ง', async () => {
    const jobs = [];
    for (let i = 0; i < 30; i++) {
      jobs.push(i % 3 === 0 ? api.post({ 'เลขที่ต้นทุน': api.key() }) : api.get('?limit=10'));
    }
    const rs = await Promise.all(jobs);
    rs.forEach((r, i) => assert.equal(r.status, i % 3 === 0 ? 201 : 200, `คำขอที่ ${i}: ${r.status} ${r.text}`));
  });
});
