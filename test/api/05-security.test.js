// test/api/05-security.test.js — ความปลอดภัยของ API
//
// เทคนิค: Security testing (Mohan บทที่ 7 — STRIDE / OWASP) + Robust equivalence class ของช่องทางรับข้อมูลทุกช่อง
//   ช่องทางที่ผู้ใช้ส่งข้อมูลเข้ามาได้: ค่าใน body, ชื่อ field ใน body, id ใน URL, limit ใน query
//   ทุกช่องทางต้องไม่ถูกตีความเป็นคำสั่ง SQL และ error ต้องไม่บอกรายละเอียดภายในระบบ

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

const INJECTIONS = [
  "' OR '1'='1",
  "'; DELETE FROM [T-Data]; --",
  "x' UNION SELECT * FROM MSysObjects --",
  '1; DROP TABLE [T-Data]',
  "') OR ('a'='a",
];

describe('SQL injection ผ่านค่าใน body', () => {
  for (const payload of INJECTIONS) {
    it(`ข้อความ: ${payload}`, async () => {
      const { id } = await api.create({ Remark: payload, KVA: payload.slice(0, 15) });
      const row = await api.read(id);
      assert.equal(row.Remark, payload, 'ต้องเก็บเป็นข้อความธรรมดา');
    });
  }

  it("เลขที่ต้นทุน = ' OR '1'='1 ต้องไม่ \"ซ้ำ\" กับแถวอื่น (ถ้าหลุดเข้า WHERE จะได้ 409)", async () => {
    await api.create(); // มีแถวอื่นอยู่แล้วแน่นอน
    const res = await api.post({ 'เลขที่ต้นทุน': `${api.RUN}' OR '1'='1`.slice(0, 25) });
    assert.equal(res.status, 201, res.text);
  });

  it('injection ในช่องตัวเลข / วันที่ → 400 (ไม่ถึง SQL)', async () => {
    const num = await api.post({ 'เลขที่ต้นทุน': api.key(), 'แก้ไขครั้งที่': '1 OR 1=1' });
    assert.equal(num.status, 400);
    const date = await api.post({ 'เลขที่ต้นทุน': api.key(), 'ADATE-Cost': "2026-12-08# OR #1=1" });
    assert.equal(date.status, 400);
  });

  it('หลังยิง injection ทั้งหมด ตารางยังอยู่และข้อมูลเดิมยังอ่านได้', async () => {
    const { id } = await api.create({ KVA: 'still-here' });
    for (const p of INJECTIONS) await api.post({ 'เลขที่ต้นทุน': api.key(), Remark: p });
    assert.equal((await api.read(id)).KVA, 'still-here');
    assert.equal((await api.get('?limit=1')).status, 200);
  });
});

describe('SQL injection ผ่านชื่อ field, id และ limit', () => {
  it('ชื่อ field เป็นคำสั่ง SQL → 400 field ไม่รู้จัก', async () => {
    const res = await api.post({ 'เลขที่ต้นทุน': api.key(), 'KVA] = 1; DELETE FROM [T-Data]; --': 'x' });
    assert.equal(res.status, 400);
    assert.equal(res.body['ไม่รู้จักfield'].length, 1);
  });
  it('id เป็นคำสั่ง SQL → 400', async () => {
    for (const id of ['1 OR 1=1', "1'; DELETE FROM [T-Data]; --", '1)']) {
      assert.equal((await api.get(`/${encodeURIComponent(id)}`)).status, 400, id);
      if (await api.canDelete()) assert.equal((await api.del(encodeURIComponent(id))).status, 400, id);
    }
  });
  it('limit เป็นคำสั่ง SQL → 400', async () => {
    assert.equal((await api.get(`?limit=${encodeURIComponent('1 * FROM MSysObjects; --')}`)).status, 400);
  });
});

describe('Mass assignment และ prototype pollution', () => {
  it('POST ส่ง ID มาเอง → 400 (ห้ามกำหนด AutoNumber เอง)', async () => {
    const res = await api.post({ 'เลขที่ต้นทุน': api.key(), ID: 1 });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body['ไม่รู้จักfield'], ['ID']);
  });
  it('body มี __proto__ / constructor → 400 และ API ยังทำงานปกติ', async () => {
    const raw = `{"เลขที่ต้นทุน":"${api.key()}","__proto__":{"isAdmin":true},"constructor":{"prototype":{"x":1}}}`;
    const res = await api.request('POST', '', { raw, headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 400);
    await api.create();
  });
});

describe('รูปแบบคำขอผิดปกติ', () => {
  it('body ใหญ่เกิน 1 MB → 413 (ไม่ใช่ 500)', async () => {
    const res = await api.post({ 'เลขที่ต้นทุน': api.key(), Remark: 'x'.repeat(1.2 * 1024 * 1024) });
    assert.equal(res.status, 413);
    api.assertNoLeak(res);
  });
  it('Content-Type ไม่ใช่ JSON → 400 (ไม่ถือว่า body ว่างแล้วบันทึก)', async () => {
    const res = await api.request('POST', '', {
      raw: JSON.stringify({ 'เลขที่ต้นทุน': api.key() }),
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(res.status, 400);
  });
  it('JSON เสีย → 400 และไม่หลุด stack trace', async () => {
    const res = await api.request('POST', '', { raw: '{bad json', headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 400);
    api.assertNoLeak(res);
  });
  it('error ทุกแบบ (400/404/409) ไม่หลุดคำสั่ง SQL หรือ path ของไฟล์', async () => {
    const { body } = await api.create();
    const responses = [
      await api.post({ 'เลขที่ต้นทุน': body['เลขที่ต้นทุน'] }),
      await api.post({ 'แก้ไขครั้งที่': 'x' }),
      await api.get('/999999999'),
      await api.get('/abc'),
      await api.put(999999999, { KVA: '1' }),
    ];
    for (const res of responses) api.assertNoLeak(res);
  });
});
