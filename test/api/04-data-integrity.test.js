// test/api/04-data-integrity.test.js — ข้อมูลที่บันทึกต้องอ่านกลับได้ตรงทุกตัวอักษร
//
// เทคนิค:
//  - Property-based testing (Aniche บทที่ 5): สุ่มข้อมูลที่ถูกต้องหลายชุด แล้วยืนยัน "คุณสมบัติ" ที่ต้องจริงเสมอ
//      P1  บันทึกแล้วอ่านกลับ ต้องได้ค่าเดิม (round-trip)
//      P2  แก้ไขบางช่อง ช่องที่ไม่ได้แก้ต้องไม่เปลี่ยน
//  - Database testing (Mohan บทที่ 5): ชื่อที่มี ' เช่น D'arcy, ตัวอักษรพิเศษของ SQL, ภาษาไทยที่มีสระซ้อน
//  - Full-record test: กรอกครบทุกคอลัมน์ทั้ง 237 ช่อง → จับได้ถ้า tdata.fields.js ไม่ตรงกับตารางจริง
//
// ถ้าเทสต์ไหนในไฟล์นี้ fail จะพิมพ์ seed ไว้ → รันซ้ำด้วย seed เดิมได้ข้อมูลชุดเดิม

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');
const { SEED, rng, valueFor } = require('../support/random');

before(api.ensureServer);
after(api.cleanup);

const FIELDS = api.fields.FIELDS.filter((f) => !f.required);
const RUNS = Number(process.env.PBT_RUNS) || 25;
const withSeed = (msg) => `${msg}\n   (รันซ้ำด้วย: set TEST_SEED=${SEED} && npm run test:api)`;

function randomRecord(r, count) {
  const body = { 'เลขที่ต้นทุน': api.key() };
  for (let i = 0; i < count; i++) {
    const f = r.pick(FIELDS);
    body[f.name] = valueFor(r, f);
  }
  return body;
}

describe('property-based: round-trip', () => {
  it(`P1 สุ่ม ${RUNS} แถว (แถวละ 1–20 ช่อง ทุกชนิด) → อ่านกลับได้ตรงทุกช่อง`, async () => {
    const r = rng(SEED);
    for (let i = 0; i < RUNS; i++) {
      const body = randomRecord(r, r.int(1, 20));
      const res = await api.post(body);
      assert.equal(res.status, 201, withSeed(`รอบที่ ${i + 1}: POST ได้ ${res.status} ${res.text}\n   ข้อมูล: ${JSON.stringify(body)}`));
      try {
        api.assertSaved(await api.read(res.body.id), body);
      } catch (err) {
        err.message = withSeed(`รอบที่ ${i + 1}: ${err.message}`);
        throw err;
      }
    }
  });

  it(`P2 สุ่มแก้ไขบางช่อง ${RUNS} ครั้ง → ช่องที่แก้เปลี่ยน ช่องอื่นเหมือนเดิม`, async () => {
    const r = rng(SEED + 1);
    for (let i = 0; i < RUNS; i++) {
      const original = randomRecord(r, r.int(5, 15));
      const res = await api.post(original);
      assert.equal(res.status, 201, withSeed(res.text));
      const before = await api.read(res.body.id);

      const patch = {};
      for (let j = r.int(1, 5); j > 0; j--) {
        const f = r.pick(FIELDS);
        patch[f.name] = valueFor(r, f);
      }
      const upd = await api.put(res.body.id, patch);
      assert.equal(upd.status, 200, withSeed(`PUT ได้ ${upd.status} ${upd.text}\n   แก้: ${JSON.stringify(patch)}`));

      const after = await api.read(res.body.id);
      try {
        api.assertSaved(after, patch);
        for (const f of api.fields.FIELDS) {
          if (f.name in patch) continue;
          assert.deepEqual(api.actual(f, after[f.name]), api.actual(f, before[f.name]), `ช่อง "${f.name}" ไม่ได้แก้แต่ค่าเปลี่ยน`);
        }
      } catch (err) {
        err.message = withSeed(`รอบที่ ${i + 1}: ${err.message}`);
        throw err;
      }
    }
  });
});

describe('ตัวอักษรที่มักทำให้ระบบพัง (Mohan บทที่ 5)', () => {
  const samples = {
    "เครื่องหมาย ' (ชื่อ D'arcy)": "Bob D'arcy",
    'เครื่องหมาย " และ \'\' ติดกัน': `a''b"c""d`,
    'ตัวอักษรพิเศษของ SQL / Access': '[x] ? # % * _ ; -- /* */',
    'ภาษาไทยที่มีสระ/วรรณยุกต์ซ้อน': 'ผู้ที่ตั้งใจ ก๊๋',
    'tag HTML (เก็บตามเดิม หน้าเว็บต้อง escape เอง)': '<script>alert(1)</script>',
    'เครื่องหมาย \\ และ /': 'C:\\Test\\a/b',
  };
  for (const [name, value] of Object.entries(samples)) {
    it(name, async () => {
      const { id } = await api.create({ Remark: value });
      assert.equal((await api.read(id)).Remark, value);
    });
  }

  it('อีโมจิในช่อง Long Text (ตรวจว่า Access/driver รองรับ Unicode นอก BMP)', async () => {
    const memo = api.fields.FIELDS.find((f) => f.type === 'memo');
    const { id } = await api.create({ [memo.name]: 'ok 👍 🇹🇭' });
    assert.equal((await api.read(id))[memo.name], 'ok 👍 🇹🇭');
  });
});

describe('กรอกครบทุกคอลัมน์ (ตรวจว่า tdata.fields.js ตรงกับตารางจริง)', () => {
  it(`บันทึกค่าในทั้ง ${api.fields.FIELDS.length} คอลัมน์พร้อมกัน → อ่านกลับได้ตรงทุกช่อง`, async () => {
    const body = { 'เลขที่ต้นทุน': api.key() };
    for (const f of FIELDS) {
      body[f.name] = {
        text: f.oneOf ? f.oneOf[0] : 'ก'.repeat(Math.min(f.max || 1, 3)),
        memo: `บันทึก ${f.name}`,
        integer: 7,
        number: 1.25,
        date: '2026-12-08 10:11:12',
        boolean: true,
      }[f.type];
    }
    const res = await api.post(body);
    assert.equal(res.status, 201, res.text);
    const row = await api.read(res.body.id);
    api.assertSaved(row, body);
    const missing = api.fields.FIELDS.map((f) => f.name).filter((n) => !(n in row));
    assert.deepEqual(missing, [], 'คอลัมน์ที่มีใน tdata.fields.js แต่ไม่มีในตารางจริง');
  });
});
