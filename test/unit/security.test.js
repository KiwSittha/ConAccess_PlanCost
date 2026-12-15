// test/unit/security.test.js — กันช่องโหว่ที่เจอจากการทดสอบเจาะระบบ (14 ธ.ค. 2569) ไม่ให้กลับมาอีก
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plancost-sec-'));
process.env.USERS_FILE = path.join(DIR, 'users.json');
process.env.API_PASSWORD = 'รหัส-ทดสอบ';
const { convert } = require('../../helpers');
const auth = require('../../auth');
const users = require('../../users');

const req = (over = {}) => ({ socket: { remoteAddress: '10.9.8.7' }, headers: {}, path: '/api/t-data', originalUrl: '/api/t-data', ...over });
function run(r) {
  const out = { status: 200, nexted: false, headers: {} };
  const res = {
    set: (k, v) => { if (typeof k === 'object') Object.assign(out.headers, k); else out.headers[k] = v; return res; },
    status: (s) => { out.status = s; return res; }, type: () => res, send: () => res,
    json: (b) => { out.body = b; return res; },
    redirect: (s, u) => { out.status = s; out.location = u; return res; },
  };
  auth.guard(r, res, () => { out.nexted = true; });
  return out;
}
const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`, 'utf8').toString('base64')}`;

describe('ReDoS: ตรวจตัวเลขต้องไม่ช้าเมื่อเจอข้อความยาว', () => {
  it('ตัวเลข 1 ล้านตัว + ตัวอักษร → error ภายใน 50ms (แบบเดิมใช้หลายสิบนาที)', () => {
    for (const type of ['integer', 'number']) {
      const t = performance.now();
      const r = convert('1'.repeat(1_000_000) + 'x', { type });
      assert.ok(r.error);
      assert.ok(performance.now() - t < 50, `${type} ใช้ ${performance.now() - t}ms`);
    }
  });
  it('ตัวเลขยาวเกิน 40 ตัว → ต้องเป็นตัวเลข (ไม่ส่งต่อให้ regex)', () => {
    assert.ok(convert('1'.repeat(41), { type: 'number' }).error);
  });
  it('รูปแบบตัวเลขที่รับได้ยังเหมือนเดิม', () => {
    for (const [v, n] of [['42', 42], ['-1.5', -1.5], ['+2', 2], ['1e3', 1000], ['.5', 0.5], ['1.', 1], ['2.5E-3', 0.0025]]) {
      assert.deepEqual(convert(v, { type: 'number' }), { value: n }, v);
    }
    for (const v of ['1.2.3', '.', 'abc', '1,000', '1e', '--1']) assert.ok(convert(v, { type: 'number' }).error, v);
  });
});

describe('กันเดารหัสผ่าน header Authorization', () => {
  beforeEach(() => { auth._test.resetAttempts(); try { fs.rmSync(process.env.USERS_FILE); } catch {} users.add('somchai', 'Correct-Pass-1'); });

  it('Basic ผิด 10 ครั้ง → ครั้งต่อไปได้ 429 แม้รหัสถูก (ไม่ตรวจรหัสระหว่างล็อก)', () => {
    for (let i = 0; i < 10; i++) assert.equal(run(req({ headers: { authorization: basic('somchai', 'x' + i) } })).status, 401);
    const locked = run(req({ headers: { authorization: basic('somchai', 'Correct-Pass-1') } }));
    assert.equal(locked.status, 429);
    assert.equal(locked.nexted, false);
    assert.ok(locked.headers['Retry-After']);
  });
  it('Bearer ผิด 10 ครั้ง → 429', () => {
    for (let i = 0; i < 10; i++) run(req({ headers: { authorization: 'Bearer x' + i } }));
    assert.equal(run(req({ headers: { authorization: 'Bearer รหัส-ทดสอบ' } })).status, 429);
  });
  it('ล็อกเฉพาะ IP ที่เดารหัส เครื่องอื่นยังเข้าได้', () => {
    for (let i = 0; i < 10; i++) run(req({ headers: { authorization: 'Bearer x' + i } }));
    assert.equal(run(req({ socket: { remoteAddress: '10.9.8.6' }, headers: { authorization: basic('somchai', 'Correct-Pass-1') } })).nexted, true);
  });
  it('รหัสถูกไม่นับเป็นครั้งที่ผิด', () => {
    for (let i = 0; i < 20; i++) assert.equal(run(req({ headers: { authorization: basic('somchai', 'Correct-Pass-1') } })).nexted, true);
  });
  it('ผ่าน Tunnel นับตาม IP จริงใน cf-connecting-ip', () => {
    const t = (ip, h) => req({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': ip, 'cf-ray': 'r', authorization: h } });
    for (let i = 0; i < 10; i++) run(t('1.1.1.1', 'Bearer x' + i));
    assert.equal(run(t('1.1.1.1', 'Bearer รหัส-ทดสอบ')).status, 429);
    assert.equal(run(t('2.2.2.2', 'Bearer รหัส-ทดสอบ')).nexted, true);
  });
});

describe('เวลาตอบไม่บอกว่าชื่อผู้ใช้มีจริงไหม', () => {
  it('ชื่อที่ไม่มีใช้เวลาใกล้เคียงชื่อที่มี (ทั้งคู่คำนวณ scrypt)', () => {
    try { fs.rmSync(process.env.USERS_FILE); } catch {}
    users.add('somchai', 'Correct-Pass-1');
    const time = (fn) => { const t = performance.now(); for (let i = 0; i < 5; i++) fn(i); return performance.now() - t; };
    const real = time((i) => users.verify('somchai', 'wrong' + i));
    const fake = time((i) => users.verify('nobody' + i, 'wrong' + i));
    assert.ok(fake > real * 0.5, `ไม่มีจริง ${fake.toFixed(0)}ms vs มีจริง ${real.toFixed(0)}ms`);
  });
});

describe('cookie / path แปลกๆ', () => {
  it('cookie มี % เสีย → 401 ไม่ใช่ error', () => {
    assert.equal(run(req({ headers: { cookie: 'plancost_auth=%E0%A4%A' } })).status, 401);
  });
  it('ใช้ /app/assets/%2e%2e/ หรือ ..%2f เลี่ยงรหัสไม่ได้', () => {
    for (const p of ['/app/assets/%2e%2e/index.html', '/app/assets/..%2findex.html', '/app/fonts/%2E%2E/%2e%2e/plancost.html']) {
      assert.equal(run(req({ path: p, originalUrl: p })).nexted, false, p);
    }
    assert.equal(run(req({ path: '/app/assets/app-x.js', originalUrl: '/app/assets/app-x.js' })).nexted, true);
  });
});

describe('คิว PDF มีขีดจำกัด', () => {
  const engine = require('../../excel/engine');
  const job = { report: 'cost', force: true };
  beforeEach(() => { process.env.PLANCOST_ENGINE = 'fake'; });

  it('งานต่อคนเกิน 3 → busy, เครื่องกลาง (client ว่าง) ไม่จำกัด', async () => {
    const res = await Promise.allSettled(Array.from({ length: 5 }, () => engine.render(job, { client: 'ip:1.2.3.4' })));
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 3);
    assert.ok(res.filter((r) => r.status === 'rejected').every((r) => r.reason.busy));
    const local = await Promise.allSettled(Array.from({ length: 6 }, () => engine.render(job, { client: '' })));
    assert.equal(local.filter((r) => r.status === 'fulfilled').length, 6);
  });
  it('ทั้งระบบเกิน 20 งาน → busy', async () => {
    const res = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => engine.render(job, { client: 'u:' + i })));
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 20);
  });
  it('งานเสร็จแล้วคิวว่าง สั่งใหม่ได้', async () => {
    await Promise.all(Array.from({ length: 3 }, () => engine.render(job, { client: 'ip:9.9.9.9' })));
    assert.ok(await engine.render(job, { client: 'ip:9.9.9.9' }));
  });
});
