// test/unit/excel-warm-auto.test.js — Excel เปิดค้าง/พักเองอัตโนมัติ (ตัวจำลอง worker แทน Excel)
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.PLANCOST_ENGINE = 'excel';
process.env.PLANCOST_WARM = 'auto';
process.env.PLANCOST_WARM_IDLE_MS = '400';
process.env.PLANCOST_WORKER_CMD = JSON.stringify([process.execPath, path.join(__dirname, '..', 'support', 'fake-excel-worker.js')]);
process.env.FAKE_WORKER_DIE_ON = '0';
const engine = require('../../excel/engine');

const payload = { report: 'cost', inputs: { N2: 'AUTO-1' }, controls: {}, force: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Excel เปิดค้างอัตโนมัติ', () => {
  after(() => engine.setExcelOn(false));

  it('เริ่มต้นพักอยู่', () => {
    const s = engine.excelStatus();
    assert.equal(s.on, false);
    assert.equal(s.mode, 'auto');
  });

  it('สร้าง PDF ใบแรก → เปิด Excel ค้างให้เอง แล้วใช้ตัวนั้นสร้าง', async () => {
    const r = await engine.render(payload);
    assert.equal(r.timings.warm, true);
    assert.equal(engine.excelStatus().on, true);
    assert.ok(engine.excelStatus().idleUntil);
  });

  it('สร้างพร้อมกันหลายใบ → ต่อคิว ใช้ Excel ตัวเดียว', async () => {
    const pid = engine.excelStatus().pid;
    const rs = await Promise.all([1, 2, 3].map(() => engine.render(payload)));
    assert.ok(rs.every((r) => r.timings.warm));
    assert.equal(engine.excelStatus().pid, pid);
  });

  it('ไม่มีใครใช้จนครบเวลา → พักเอง แล้วใบต่อไปเปิดใหม่ให้เอง', async () => {
    await sleep(800);
    assert.equal(engine.excelStatus().on, false);
    const r = await engine.render(payload);
    assert.equal(r.timings.warm, true);
    assert.equal(engine.excelStatus().on, true);
  });

  it('ระหว่างใช้งาน ตัวจับเวลาเริ่มนับใหม่ทุกใบ', async () => {
    for (let i = 0; i < 3; i++) { await sleep(250); await engine.render(payload); }
    assert.equal(engine.excelStatus().on, true); // ผ่านไป 750ms แต่ห่างกันทีละ 250ms → ยังไม่พัก
  });
});
