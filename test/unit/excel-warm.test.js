// test/unit/excel-warm.test.js — ปุ่มเปิด/ปิด Excel ค้างไว้ (excel/warm.js + engine) ด้วยตัวจำลอง worker
// Excel จริงทดสอบด้วย tools\bench-warm.bat บนเครื่องที่มี Excel

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.PLANCOST_ENGINE = 'excel';
process.env.PLANCOST_WORKER_CMD = JSON.stringify([process.execPath, path.join(__dirname, '..', 'support', 'fake-excel-worker.js')]);
process.env.FAKE_WORKER_DIE_ON = '3';
const engine = require('../../excel/engine');

const payload = { report: 'cost', inputs: { N2: 'WARM-1', D21: '1000' }, controls: {}, force: true };

describe('Excel เปิดค้างไว้', () => {
  after(() => engine.setExcelOn(false));

  it('เริ่มต้นปิดอยู่', () => {
    const s = engine.excelStatus();
    assert.equal(s.on, false);
    assert.equal(s.state, 'off');
  });

  it('กดเปิด → พร้อม แล้วสร้าง PDF ผ่าน Excel ตัวที่เปิดค้าง', async () => {
    const s = await engine.setExcelOn(true);
    assert.equal(s.on, true);
    assert.equal(s.state, 'ready');
    assert.equal(s.pid, 4242);
    const r = await engine.render(payload);
    assert.equal(r.ok, true);
    assert.match(r.pdf.toString(), /% warm 1/);
    assert.equal(r.timings.warm, true);
    const r2 = await engine.render(payload); // ต่อกันทันที (worker ยังเปิดไฟล์ใหม่อยู่ก็ได้)
    assert.match(r2.pdf.toString(), /% warm 2/);
    assert.equal(engine.excelStatus().jobs, 2);
  });

  it('กดเปิดซ้ำ = ไม่เปิดตัวใหม่', async () => {
    const s = await engine.setExcelOn(true);
    assert.equal(s.jobs, 2);
  });

  it('Excel ที่เปิดค้างหายไป → สถานะกลับเป็นปิด และงานนั้นไปใช้แบบเดิม', async () => {
    // งานที่ 3 ตัวจำลองปิดตัวเอง → engine ลองแบบเดิม (บนเครื่องนี้ไม่มี powershell จึง error แต่ไม่ใช่ error ของ worker)
    await assert.rejects(engine.render(payload), (err) => !err.workerDied);
    const s = engine.excelStatus();
    assert.equal(s.on, false);
    assert.match(s.error || '', /Excel หายไป/);
  });

  it('เปิดใหม่ได้ แล้วกดปิด', async () => {
    process.env.FAKE_WORKER_DIE_ON = '0';
    assert.equal((await engine.setExcelOn(true)).state, 'ready');
    const s = await engine.setExcelOn(false);
    assert.equal(s.on, false);
    assert.equal(s.state, 'off');
    assert.equal(s.error, null);
  });
});

describe('engine จำลอง (fake) / เครื่องไม่มี Excel', () => {
  it('fake: เปิด/ปิดได้ (จำสถานะอย่างเดียว)', async () => {
    process.env.PLANCOST_ENGINE = 'fake';
    assert.equal((await engine.setExcelOn(true)).state, 'ready');
    const r = await engine.render(payload);
    assert.equal(r.ok, true);
    assert.equal((await engine.setExcelOn(false)).on, false);
  });
  it('none: เปิดไม่ได้', async () => {
    process.env.PLANCOST_ENGINE = 'none';
    await assert.rejects(engine.setExcelOn(true), (err) => err.unavailable === true);
    assert.equal(engine.excelStatus().engine, 'none');
    process.env.PLANCOST_ENGINE = 'excel';
  });
});
