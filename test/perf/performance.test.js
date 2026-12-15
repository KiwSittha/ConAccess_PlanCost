// test/perf/performance.test.js — วัดความเร็ว (แยกจากเทสต์ปกติเพราะช้าและผลขึ้นกับเครื่อง — Aniche 10.1.1)
//
// เทคนิค: Performance testing (Mohan บทที่ 8)
//   KPI ที่วัด: response time (ค่ากลาง / p95), throughput (คำขอต่อวินาที), error rate
//   ประเภท: load test (โหลดตามคาด), stress test แบบเบา (เพิ่มโหลดทีละขั้น), soak test แบบสั้น (ยิงต่อเนื่องดูว่าช้าลงไหม)
//
// เกณฑ์ปรับได้ผ่าน environment variable เช่น
//   set PERF_P95_MS=800 && npm run test:perf

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

before(api.ensureServer);
after(api.cleanup);

const P95_LIMIT = Number(process.env.PERF_P95_MS) || 1000; // ms
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const report = (label, ms) =>
  console.log(`   ${label}: กลาง ${pct(ms, 50).toFixed(0)} ms | p95 ${pct(ms, 95).toFixed(0)} ms | สูงสุด ${Math.max(...ms).toFixed(0)} ms`);

describe('load test', () => {
  it(`อ่านรายการ 50 ครั้งต่อเนื่อง → p95 ไม่เกิน ${P95_LIMIT} ms`, async () => {
    const ms = [];
    for (let i = 0; i < 50; i++) {
      const r = await api.get('?limit=100');
      assert.equal(r.status, 200);
      ms.push(r.ms);
    }
    report('GET รายการ', ms);
    assert.ok(pct(ms, 95) <= P95_LIMIT, `p95 = ${pct(ms, 95).toFixed(0)} ms`);
  });

  it(`บันทึก 50 แถวพร้อมกัน → error 0% และแต่ละคำขอรอไม่เกิน ${P95_LIMIT * 5} ms`, async () => {
    const started = performance.now();
    const rs = await Promise.all(Array.from({ length: 50 }, () => api.post({ 'เลขที่ต้นทุน': api.key(), KVA: '100' })));
    const sec = (performance.now() - started) / 1000;
    const ms = rs.map((r) => r.ms);
    report('POST พร้อมกัน', ms);
    console.log(`   throughput: ${(50 / sec).toFixed(1)} คำขอ/วินาที`);
    assert.equal(rs.filter((r) => r.status !== 201).length, 0);
    assert.ok(Math.max(...ms) <= P95_LIMIT * 5, `คำขอที่ช้าที่สุดรอ ${Math.max(...ms).toFixed(0)} ms`);
  });
});

describe('stress test แบบเบา', () => {
  it('เพิ่มคำขอพร้อมกันทีละขั้น 10 → 25 → 50 → 100 → ไม่มี error ทุกขั้น', async () => {
    for (const n of [10, 25, 50, 100]) {
      const rs = await Promise.all(Array.from({ length: n }, () => api.get('?limit=10')));
      const errors = rs.filter((r) => r.status !== 200).length;
      report(`GET พร้อมกัน ${n}`, rs.map((r) => r.ms));
      assert.equal(errors, 0, `${n} คำขอพร้อมกัน: error ${errors}`);
    }
  });
});

describe('soak test แบบสั้น', () => {
  it('ยิง 300 คำขอต่อเนื่อง → ช่วงท้ายต้องไม่ช้ากว่าช่วงแรกเกิน 3 เท่า (ดูหน่วยความจำรั่ว / connection ค้าง)', async () => {
    const ms = [];
    for (let i = 0; i < 300; i++) {
      const r = i % 5 === 0 ? await api.post({ 'เลขที่ต้นทุน': api.key() }) : await api.get('?limit=20');
      assert.ok(r.status < 500, `คำขอที่ ${i}: ${r.status}`);
      ms.push(r.ms);
    }
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const first = avg(ms.slice(0, 30));
    const last = avg(ms.slice(-30));
    console.log(`   เฉลี่ย 30 คำขอแรก ${first.toFixed(0)} ms | 30 คำขอสุดท้าย ${last.toFixed(0)} ms`);
    assert.ok(last <= Math.max(first * 3, 50), `ช้าลงจาก ${first.toFixed(0)} เป็น ${last.toFixed(0)} ms`);
  });
});
