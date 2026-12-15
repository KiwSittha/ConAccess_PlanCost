// test/api/08-plancost.test.js — API ของฟอร์ม PlanCost
//
// การสร้าง PDF ใช้ Excel ตัวจริง ต้องรัน API บน Windows ที่มี Excel
// ถ้าไม่มี Excel (API ตอบ 501) เทสต์ที่ต้องได้ PDF จริงจะถูกข้าม (skip) แต่เทสต์ตรวจค่าที่ส่งมายังรันได้

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../support/api');

const URL = api.BASE.replace(/\/t-data$/, '/plancost');
before(api.ensureServer);

async function call(method, path, body) {
  const res = await fetch(URL + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: res.status, headers: res.headers, buf, json };
}

// นับหน้าของ PDF แบบหยาบ (ถ้าไฟล์บีบอัดโครงสร้างไว้ จะคืน null)
function pageCount(buf) {
  const m = buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g);
  return m ? m.length : null;
}

describe('GET /api/plancost/spec', () => {
  it('ได้โครงฟอร์มครบ', async () => {
    const r = await call('GET', '/spec');
    assert.equal(r.status, 200);
    assert.equal(r.json.inputs.length, 83);
    assert.equal(r.json.controls.length, 104);
  });
});

describe('POST /api/plancost/pdf — ตรวจค่าก่อนถึง Excel', () => {
  it('report ผิด → 400', async () => {
    const r = await call('POST', '/pdf', { report: 'invoice' });
    assert.equal(r.status, 400);
    assert.ok(r.json.errors.report);
  });
  it('ช่อง/ตัวเลือกที่ไม่มีในฟอร์ม → 400 พร้อมบอกชื่อ', async () => {
    const r = await call('POST', '/pdf', { report: 'cost', inputs: { Z1: 'x' }, controls: { 'Setup!F46': 99, 'Loss!A1': 1 } });
    assert.equal(r.status, 400);
    assert.deepEqual(Object.keys(r.json.errors).sort(), ['Loss!A1', 'Setup!F46', 'Z1'].sort());
  });
  it('JSON เสีย → 400', async () => {
    const res = await fetch(URL + '/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(res.status, 400);
  });
});

describe('POST /api/plancost/pdf — สร้าง PDF ด้วย Excel', () => {
  const sample = {
    inputs: { N2: `${api.RUN}-PDF`, E8: 'ทดสอบ', K8: 'ลูกค้าทดสอบ', F10: 'เจ้าของ', K10: 'BID-TEST', D21: '1000', K21: '22000', N21: '400/230' },
    controls: { 'Setup!F46': 1 },
  };

  for (const report of ['cost', 'production']) {
    it(`${report}: force → ได้ PDF ${report === 'cost' ? 'ใบสอบถามราคาต้นทุน' : 'ใบสอบถามการผลิต'} 2 หน้า`, async (t) => {
      const r = await call('POST', '/pdf', { report, ...sample, force: true });
      if (r.status === 501) return t.skip('API ไม่ได้รันบน Windows ที่มี Excel');
      assert.equal(r.status, 200, r.buf.toString('utf8').slice(0, 300));
      assert.equal(r.headers.get('content-type'), 'application/pdf');
      assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-');
      assert.match(decodeURIComponent(r.headers.get('content-disposition')), new RegExp(`${api.RUN}-PDF\\.pdf`));
      const pages = pageCount(r.buf);
      if (pages !== null && !r.buf.includes('plancost fake engine')) assert.equal(pages, 2);
    });
  }

  it('ไม่ force: ได้ PDF หรือ 422 พร้อมรายการที่ Excel ตรวจว่ายังไม่ครบ', async (t) => {
    const r = await call('POST', '/pdf', { report: 'cost', ...sample });
    if (r.status === 501) return t.skip('API ไม่ได้รันบน Windows ที่มี Excel');
    assert.ok([200, 422].includes(r.status), `ได้ ${r.status}`);
    if (r.status === 422) {
      assert.ok(Array.isArray(r.json.checks) && r.json.checks.length > 0);
      for (const c of r.json.checks) assert.equal(typeof c.title, 'string');
    }
  });

  it('ขอ PDF พร้อมกัน 3 ไฟล์ → ได้ครบทุกไฟล์ (Excel ทำทีละงาน ไม่ชนกัน)', async (t) => {
    const rs = await Promise.all([1, 2, 3].map(() => call('POST', '/pdf', { report: 'cost', ...sample, force: true })));
    if (rs[0].status === 501) return t.skip('API ไม่ได้รันบน Windows ที่มี Excel');
    for (const r of rs) {
      assert.equal(r.status, 200);
      assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-');
    }
  });
});

describe('/api/plancost/excel — ปุ่มเปิด/ปิด Excel ค้างไว้', () => {
  const sample = { inputs: { N2: `${api.RUN}-WARM`, D21: '1000', K21: '22000' }, controls: { 'Setup!F46': 1 } };
  it('GET ได้สถานะ', async () => {
    const r = await call('GET', '/excel');
    assert.equal(r.status, 200);
    assert.equal(typeof r.json.on, 'boolean');
    assert.equal(typeof r.json.state, 'string');
  });

  it('POST ค่าผิด → 400', async () => {
    for (const body of [{}, { on: 'yes' }, { on: 1 }]) {
      const r = await call('POST', '/excel', body);
      assert.equal(r.status, 400);
    }
  });

  it('เปิด → สร้าง PDF ต่อกัน 3 ไฟล์ + พร้อมกัน 2 ไฟล์ → ปิด', async (t) => {
    const before = (await call('GET', '/excel')).json;
    const on = await call('POST', '/excel', { on: true });
    if (on.status === 501) return t.skip('API ไม่ได้รันบน Windows ที่มี Excel');
    try {
      assert.equal(on.status, 200, JSON.stringify(on.json));
      assert.equal(on.json.on, true);
      for (let i = 0; i < 3; i++) {
        const r = await call('POST', '/pdf', { report: i % 2 ? 'production' : 'cost', ...sample, force: true });
        assert.equal(r.status, 200, r.buf.toString('utf8').slice(0, 300));
        assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-');
      }
      const rs = await Promise.all([1, 2].map(() => call('POST', '/pdf', { report: 'cost', ...sample, force: true })));
      for (const r of rs) assert.equal(r.status, 200);
      const st = (await call('GET', '/excel')).json;
      assert.equal(st.on, true);
    } finally {
      if (!before.on) {
        const off = await call('POST', '/excel', { on: false });
        assert.equal(off.json.on, false);
      }
    }
  });
});
