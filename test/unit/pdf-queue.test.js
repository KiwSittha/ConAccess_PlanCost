// test/unit/pdf-queue.test.js — คิวสร้าง PDF (หลายคนกดพร้อมกัน)
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.PLANCOST_ENGINE = 'excel';
process.env.PLANCOST_WARM = 'auto';
process.env.PLANCOST_WORKER_CMD = JSON.stringify([process.execPath, path.join(__dirname, '..', 'support', 'fake-excel-worker.js')]);
process.env.FAKE_WORKER_DIE_ON = '0';
process.env.FAKE_WORKER_DELAY_MS = '250';
const engine = require('../../excel/engine');
const payload = { report: 'cost', inputs: { N2: 'Q-1' }, controls: {}, force: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('คิว PDF', () => {
  after(() => engine.setExcelOn(false));

  it('ticket ที่ไม่มีในคิว → found: false', () => {
    assert.equal(engine.queueStatus('nope-0000').found, false);
  });

  it('3 คนกดพร้อมกัน: ลำดับ 0 (กำลังสร้าง), 1, 2 แล้วเลื่อนขึ้นจนหมด', async () => {
    await engine.setExcelOn(true);
    const jobs = ['aaaa1111', 'bbbb2222', 'cccc3333'].map((t, i) => engine.render(payload, { ticket: t, user: `u${i}` }));
    await sleep(50);
    const pos = ['aaaa1111', 'bbbb2222', 'cccc3333'].map((t) => engine.queueStatus(t));
    assert.deepEqual(pos.map((q) => q.position), [0, 1, 2]);
    assert.equal(pos[0].phase, 'rendering');
    assert.equal(pos[2].length, 3);
    assert.ok(pos[2].waitMs >= pos[1].waitMs);
    assert.equal(engine.excelStatus().queue, 3);
    await jobs[0];
    await sleep(20);
    assert.equal(engine.queueStatus('aaaa1111').found, false);
    assert.equal(engine.queueStatus('cccc3333').position, 1);
    await Promise.all(jobs);
    assert.equal(engine.excelStatus().queue, 0);
  });

  it('งานที่ผิด (ค่าไม่ถูกต้อง) ไม่ค้างในคิว', async () => {
    await assert.rejects(engine.render({ report: 'nope' }, { ticket: 'dddd4444' }));
    assert.equal(engine.queueStatus('dddd4444').found, false);
  });
});
