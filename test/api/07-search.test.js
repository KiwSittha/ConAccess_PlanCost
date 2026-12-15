// test/api/07-search.test.js — ค้นหาด้วยเลขที่ต้นทุน: GET /api/t-data?q=
// เทคนิค: Equivalence class ของคำค้น + ตัวอักษรพิเศษของ LIKE (% _ [) ต้องถูกค้นแบบตัวอักษรธรรมดา

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

const keys = (rows) => rows.map((r) => r['เลขที่ต้นทุน']);

describe('ค้นหาเลขที่ต้นทุน (?q=)', () => {
  let base;
  before(async () => {
    base = api.key(); // ไม่ซ้ำกับข้อมูลจริง
    for (const suffix of ['A', 'B', '%', '_', '[']) await api.create({ 'เลขที่ต้นทุน': `${base}${suffix}` });
  });

  it('เจอทุกแถวที่มีคำค้นอยู่ เรียงจากแถวล่าสุด', async () => {
    const res = await api.get(`?q=${encodeURIComponent(base)}&limit=50`);
    assert.equal(res.status, 200);
    assert.deepEqual(keys(res.body), [`${base}[`, `${base}_`, `${base}%`, `${base}B`, `${base}A`]);
  });

  it('ไม่สนตัวพิมพ์ใหญ่เล็ก', async () => {
    const res = await api.get(`?q=${encodeURIComponent(base.toLowerCase())}&limit=50`);
    assert.equal(res.body.length, 5);
  });

  it('% _ [ ในคำค้น = ตัวอักษรธรรมดา ไม่ใช่ wildcard', async () => {
    for (const ch of ['%', '_', '[']) {
      const res = await api.get(`?q=${encodeURIComponent(base + ch)}&limit=50`);
      assert.deepEqual(keys(res.body), [base + ch], `ค้น "${ch}"`);
    }
  });

  it('ไม่เจอ → [] / limit ใช้ได้กับการค้น', async () => {
    assert.deepEqual((await api.get(`?q=${encodeURIComponent(base + 'ZZZ')}`)).body, []);
    assert.equal((await api.get(`?q=${encodeURIComponent(base)}&limit=2`)).body.length, 2);
  });

  it('คืนเฉพาะคอลัมน์ในรายการ เหมือน GET ปกติ', async () => {
    const res = await api.get(`?q=${encodeURIComponent(base)}&limit=1`);
    assert.deepEqual(Object.keys(res.body[0]).sort(), [...api.fields.LIST_FIELDS].sort());
  });

  it('คำค้นว่าง / ช่องว่างล้วน / ยาวเกิน 50 / ส่งซ้ำ → 400', async () => {
    for (const q of ['', '%20%20', 'x'.repeat(51)]) assert.equal((await api.get(`?q=${q}`)).status, 400, `q=${q}`);
    assert.equal((await api.get('?q=a&q=b')).status, 400);
  });

  it("injection ในคำค้น → ค้นแบบข้อความธรรมดา (ไม่คืนทุกแถว)", async () => {
    const res = await api.get(`?q=${encodeURIComponent(`${base}' OR '1'='1`)}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  });
});

describe('GET /api/t-data?recent=1&hasno=1 — เฉพาะแถวที่มีเลขที่ต้นทุน', () => {
  it('ทุกแถวมีเลขที่ และเรียงจาก ID ล่าสุด', async () => {
    const res = await api.get('?recent=1&hasno=1&limit=300');
    assert.equal(res.status, 200);
    for (const r of res.body) assert.ok(String(r['เลขที่ต้นทุน'] ?? '').trim(), `ID ${r.ID} ไม่มีเลขที่`);
    const ids = res.body.map((r) => r.ID);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  });
});
